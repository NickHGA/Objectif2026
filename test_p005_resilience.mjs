/**
 * Mission P0-05 (2026-11-28) — Résilience au chargement, synchronisation inter-onglets, export/import.
 * Règle : aucun chemin de chargement ne remplace des données lisibles par un stockage vide.
 */
import { createServer } from 'vite';
import test, { after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

const viteServer = await createServer({
  server: { middlewareMode: true },
  optimizeDeps: { noDiscovery: true }
});

const storageModule = await viteServer.ssrLoadModule('./src/app/storage/storageTransaction.ts');
const backupModule = await viteServer.ssrLoadModule('./src/app/storage/storageBackup.ts');
const migrationModule = await viteServer.ssrLoadModule('./src/app/storage/migration.ts');
const dateModule = await viteServer.ssrLoadModule('./src/app/utils/dateUtils.ts');

const {
  STORAGE_KEY,
  STORAGE_BACKUP_KEY,
  STORAGE_QUARANTINE_PREFIX,
  recoverOrGetInitialStorage,
  executeStorageMutation,
  getLastLoadReport,
  parseCrossTabStorage
} = storageModule;
const {
  buildStorageExport,
  parseStorageImport,
  savePreImportCopy,
  listQuarantinedStorage,
  STORAGE_PREIMPORT_PREFIX
} = backupModule;
const { createInitialStorage, migrateV1ToV2 } = migrationModule;
const { getTodayDate, addDaysToDateKey } = dateModule;

after(async () => {
  await viteServer.close();
});

// Environnement navigateur simulé (localStorage complet : length/key, Web Locks)
class VirtualBrowser {
  constructor() {
    this.store = new Map();
    this.failKeys = new Set();
    this.failPrefixes = new Set();
    const self = this;
    globalThis.window = globalThis;
    globalThis.localStorage = {
      get length() { return self.store.size; },
      key(i) { return Array.from(self.store.keys())[i] ?? null; },
      getItem(k) { return self.store.has(k) ? self.store.get(k) : null; },
      setItem(k, v) {
        if (self.failKeys.has(k) || Array.from(self.failPrefixes).some(p => k.startsWith(p))) {
          {
            const err = new Error('Failed to execute setItem: exceeded the quota.');
            err.name = 'QuotaExceededError';
            throw err;
          }
        }
        self.store.set(k, String(v));
      },
      removeItem(k) { self.store.delete(k); },
      clear() { self.store.clear(); }
    };
    Object.defineProperty(globalThis, 'navigator', {
      value: {
        locks: {
          async request(_name, cb) { return await cb(); }
        }
      },
      configurable: true,
      writable: true
    });
  }
  reset() {
    this.store.clear();
    this.failKeys.clear();
    this.failPrefixes.clear();
  }
}
const env = new VirtualBrowser();
beforeEach(() => env.reset());

// Stockage V3 valide avec du contenu réel
function validStorage() {
  const s = createInitialStorage();
  s.habits = [{ id: 'h1', name: 'Sport', domain: 'sport', frequency: 'daily', objective: 1, unit: 'fois', color: '#fff' }];
  s.tasks = [{ id: 't1', name: 'Tâche', domain: 'tech', completed: false }];
  s.xpEvents = [{ id: 'ev1', type: 'habit_completion', value: 15, timestamp: '2026-11-20T10:00:00.000Z', relatedEntityId: 'h1', relatedEntityType: 'habit' }];
  return s;
}

// Stockage structurellement valide mais violant un invariant (quête à la fois active et archivée)
function invariantViolatingStorage() {
  const s = validStorage();
  const quest = {
    id: 'q_dup', title: 'Q', description: '', type: 'main', rank: 'E', status: 'claimed',
    criteria: [{ id: 'c1', category: 'action_only', actionType: 'advance_project', constraints: {}, targetCount: 1, contributions: [], unitLabel: 'x' }],
    reward: { totalAnnouncedXp: 10, auraShards: 0 },
    createdAtUtc: '2026-11-20T00:00:00.000Z', acceptedAtUtc: '2026-11-20T00:00:00.000Z',
    claimedAtUtc: '2026-11-21T00:00:00.000Z', lastProcessedDateLocal: '2026-11-21', rolloverCount: 0, timezone: 'UTC'
  };
  s.quests = [quest];
  s.archivedQuests = [{ ...quest }];
  return s;
}

// ------------------------------------------------------------------
// 1. Chargement en mode dégradé
// ------------------------------------------------------------------

test('P0-05 #1 Invariant violé sur structure valide -> données conservées, mode dégradé, aucune écriture', () => {
  const bad = invariantViolatingStorage();
  const raw = JSON.stringify(bad);
  env.store.set(STORAGE_KEY, raw);
  env.store.set(STORAGE_BACKUP_KEY, 'backup-precedent');

  const loaded = recoverOrGetInitialStorage();

  assert.equal(loaded.habits.length, 1, 'les habitudes du joueur sont affichées');
  assert.equal(loaded.tasks[0].id, 't1');
  assert.equal(env.store.get(STORAGE_KEY), raw, 'clé principale intacte');
  assert.equal(env.store.get(STORAGE_BACKUP_KEY), 'backup-precedent', 'backup non écrasé');
  const quarantines = Array.from(env.store.keys()).filter(k => k.startsWith(STORAGE_QUARANTINE_PREFIX));
  assert.equal(quarantines.length, 0, 'pas de quarantaine pour des données lisibles');

  const report = getLastLoadReport();
  assert.equal(report.status, 'degraded');
  assert.ok(report.issues.length > 0);
  assert.ok(report.issues.some(i => i.includes('q_dup')));
});

test('P0-05 #2 Mode dégradé = lecture seule : une mutation est refusée et le disque reste intact', async () => {
  const raw = JSON.stringify(invariantViolatingStorage());
  env.store.set(STORAGE_KEY, raw);
  let notified = false;

  const res = await executeStorageMutation(
    fresh => ({ next: { ...fresh, tasks: [] }, result: null }),
    () => { notified = true; }
  );

  assert.equal(res.success, false);
  assert.match(res.error, /MUTATION_INVARIANT_FAILED/);
  assert.equal(notified, false);
  assert.equal(env.store.get(STORAGE_KEY), raw);
});

test('P0-05 #3 JSON corrompu -> quarantaine puis restauration du backup valide (comportement conservé)', () => {
  const backup = validStorage();
  env.store.set(STORAGE_KEY, '{corrompu');
  env.store.set(STORAGE_BACKUP_KEY, JSON.stringify(backup));

  const loaded = recoverOrGetInitialStorage();

  assert.equal(loaded.habits[0].id, 'h1');
  const quarantines = Array.from(env.store.keys()).filter(k => k.startsWith(STORAGE_QUARANTINE_PREFIX));
  assert.equal(quarantines.length, 1);
  assert.equal(env.store.get(quarantines[0]), '{corrompu');
  assert.equal(getLastLoadReport().status, 'restored_from_backup');
});

test('P0-05 #4 Données saines -> statut ok', () => {
  env.store.set(STORAGE_KEY, JSON.stringify(validStorage()));
  recoverOrGetInitialStorage();
  assert.equal(getLastLoadReport().status, 'ok');
  assert.deepEqual(getLastLoadReport().issues, []);
});

test('P0-05 #5 Échec d\'écriture du stockage initial après quarantaine : erreur journalisée dans le rapport (plus de catch vide)', () => {
  env.store.set(STORAGE_KEY, '{corrompu');
  env.failKeys.add(STORAGE_BACKUP_KEY);
  env.failKeys.add(STORAGE_KEY);

  const loaded = recoverOrGetInitialStorage();

  assert.equal(loaded.version, 3);
  const report = getLastLoadReport();
  assert.equal(report.status, 'reset_after_quarantine');
  assert.ok(report.issues.some(i => /INITIAL_WRITE_FAILED/.test(i)), JSON.stringify(report.issues));
  // La quarantaine contient toujours les données d'origine
  const quarantines = Array.from(env.store.keys()).filter(k => k.startsWith(STORAGE_QUARANTINE_PREFIX));
  assert.equal(env.store.get(quarantines[0]), '{corrompu');
});

// ------------------------------------------------------------------
// 2. Synchronisation inter-onglets
// ------------------------------------------------------------------

test('P0-05 #6 Sync onglets : V3 valide acceptée, V2 valide migrée, invalide ou corrompue ignorée', () => {
  const v3 = validStorage();
  assert.equal(parseCrossTabStorage(JSON.stringify(v3)).habits[0].id, 'h1');

  const v2 = migrateV1ToV2({ activities: [{ id: 'a1', name: 'Lecture', category: 'etudes' }] });
  const fromV2 = parseCrossTabStorage(JSON.stringify(v2));
  assert.equal(fromV2.version, 3);
  assert.equal(fromV2.habits[0].id, 'a1');

  assert.equal(parseCrossTabStorage(JSON.stringify(invariantViolatingStorage())), null);
  assert.equal(parseCrossTabStorage('{corrompu'), null);
  assert.equal(parseCrossTabStorage(JSON.stringify({ version: 3 })), null);
  assert.equal(parseCrossTabStorage(null), null);
});

// ------------------------------------------------------------------
// 3. Export / import
// ------------------------------------------------------------------

test('P0-05 #7 Aller-retour export -> import identique', () => {
  const original = validStorage();
  env.store.set(STORAGE_KEY, JSON.stringify(original));

  const exported = buildStorageExport(localStorage.getItem(STORAGE_KEY), '2026-11-28T12:00:00.000Z');
  const parsedExport = JSON.parse(exported);
  assert.equal(parsedExport.format, 'aura-backup');
  assert.equal(parsedExport.exportedAtUtc, '2026-11-28T12:00:00.000Z');

  const imported = parseStorageImport(exported);
  assert.equal(imported.ok, true);
  // Comparaison au contenu tel qu'il est stocké (JSON : les champs undefined n'existent pas sur disque)
  assert.deepEqual(imported.storage, JSON.parse(JSON.stringify(original)));
  assert.equal(imported.summary.habits, 1);
  assert.equal(imported.summary.tasks, 1);
  assert.equal(imported.summary.totalXp, 15);
});

test('P0-05 #8 Export en mode dégradé ou corrompu : le contenu brut est conservé tel quel', () => {
  const bad = JSON.stringify(invariantViolatingStorage());
  const exportedBad = JSON.parse(buildStorageExport(bad, '2026-11-28T12:00:00.000Z'));
  assert.deepEqual(exportedBad.data, JSON.parse(bad));

  const exportedCorrupt = JSON.parse(buildStorageExport('{corrompu', '2026-11-28T12:00:00.000Z'));
  assert.equal(exportedCorrupt.data, undefined);
  assert.equal(exportedCorrupt.rawData, '{corrompu');
});

test('P0-05 #9 Import invalide refusé sans aucune écriture', () => {
  const before = JSON.stringify(validStorage());
  env.store.set(STORAGE_KEY, before);

  for (const text of ['pas du json', JSON.stringify({ version: 3 }), JSON.stringify(invariantViolatingStorage()), JSON.stringify({ format: 'aura-backup', rawData: '{x' }), '']) {
    const res = parseStorageImport(text);
    assert.equal(res.ok, false, `refus attendu pour ${text.slice(0, 30)}`);
    assert.match(res.error, /^IMPORT_/);
  }
  assert.equal(env.store.get(STORAGE_KEY), before);
});

test('P0-05 #10 Import d\'un fichier V2 : migré en V3 et validé', () => {
  const v2 = migrateV1ToV2({ activities: [{ id: 'a1', name: 'Lecture', category: 'etudes' }] });
  const res = parseStorageImport(JSON.stringify(v2));
  assert.equal(res.ok, true);
  assert.equal(res.storage.version, 3);
  assert.equal(res.storage.habits[0].id, 'a1');
});

test('P0-05 #11 Avant import : copie du stockage courant ; import appliqué par transaction validée', async () => {
  const current = JSON.stringify(invariantViolatingStorage()); // même en mode dégradé
  env.store.set(STORAGE_KEY, current);

  const copyKey = savePreImportCopy('2026-11-28T12:00:00.000Z');
  assert.ok(copyKey.startsWith(STORAGE_PREIMPORT_PREFIX));
  assert.equal(env.store.get(copyKey), current);

  const incoming = parseStorageImport(JSON.stringify(validStorage()));
  const res = await executeStorageMutation(() => ({ next: incoming.storage, result: null }), () => {});
  assert.equal(res.success, true);
  assert.equal(JSON.parse(env.store.get(STORAGE_KEY)).habits[0].id, 'h1');
  // La copie pré-import reste disponible
  assert.equal(env.store.get(copyKey), current);
});

test('P0-05 #12 Copie pré-import impossible (quota) -> erreur explicite, rien n\'est remplacé', () => {
  const current = JSON.stringify(validStorage());
  env.store.set(STORAGE_KEY, current);
  env.failPrefixes.add(STORAGE_PREIMPORT_PREFIX);

  assert.throws(() => savePreImportCopy('2026-11-28T12:00:00.000Z'), /IMPORT_BACKUP_FAILED/);
  assert.equal(env.store.get(STORAGE_KEY), current);
});

test('P0-05 #13 Quarantaines listées avec leur taille, sans purge', () => {
  env.store.set(`${STORAGE_QUARANTINE_PREFIX}1700000000000`, 'abc');
  env.store.set(`${STORAGE_QUARANTINE_PREFIX}1700000000001_1`, 'abcdef');
  env.store.set(STORAGE_KEY, JSON.stringify(validStorage()));

  const list = listQuarantinedStorage();
  assert.equal(list.length, 2);
  assert.equal(list.reduce((n, q) => n + q.sizeChars, 0), 9);
  assert.equal(env.store.size, 3, 'rien n\'a été supprimé');
});

// ------------------------------------------------------------------
// 4. Dates héritées de P0-03 (migration.ts)
// ------------------------------------------------------------------

test('P0-05 #14 migration.ts : dates calendaires par défaut en heure locale', () => {
  const RealDate = Date;
  const previousTz = process.env.TZ;
  process.env.TZ = 'Europe/Paris';
  // 2026-11-28 23:30 UTC = 2026-11-29 00:30 à Paris
  const fixed = RealDate.UTC(2026, 10, 28, 23, 30, 0);
  globalThis.Date = class extends RealDate {
    constructor(...args) { super(...(args.length ? args : [fixed])); }
    static now() { return fixed; }
  };
  try {
    assert.equal(new Date().getDate(), 29, 'fuseau Europe/Paris actif');
    assert.equal(getTodayDate(), '2026-11-29');

    const v2 = migrateV1ToV2({
      logs: [{ id: 'l1', activityId: 'a1', completed: true }],
      notes: [{ id: 'n1', mood: 'good', note: 'x' }],
      goals: [{ id: 'g1', title: 'But' }]
    });
    assert.equal(v2.habitLogs[0].date, '2026-11-29');
    assert.equal(v2.journalEntries[0].date, '2026-11-29');
    assert.equal(v2.goals[0].startDate, '2026-11-29');
    assert.equal(v2.goals[0].endDate, '2026-11-29');

    // P2-05 point 8 (décision du 2026-11-28) : un nouveau joueur démarre vide, sans données d'exemple
    const initial = createInitialStorage();
    for (const key of ['goals', 'habits', 'habitLogs', 'tasks', 'projects', 'journalEntries', 'xpEvents', 'badges', 'sessions', 'quests']) {
      assert.deepEqual(initial[key], [], `${key} non vide dans le stockage initial`);
    }
    assert.equal(initial.cosmeticsInventory.auraShards, 0);
    assert.equal(initial.migration.timestamp, '2026-11-28T23:30:00.000Z');
  } finally {
    globalThis.Date = RealDate;
    process.env.TZ = previousTz;
  }
});

test('P0-05 #15 Chaque refus d\'import a un message français dédié (pas le message générique)', async () => {
  const errorsModule = await viteServer.ssrLoadModule('./src/app/utils/storageErrors.ts');
  const { describeStorageError } = errorsModule;
  const generic = describeStorageError('CODE_INCONNU_XYZ');
  for (const code of ['IMPORT_EMPTY', 'IMPORT_NOT_JSON', 'IMPORT_NO_DATA', 'IMPORT_INVALID_STRUCTURE', 'IMPORT_INVALID_DATA', 'IMPORT_MIGRATION_FAILED', 'IMPORT_UNSUPPORTED', 'IMPORT_BACKUP_FAILED']) {
    const d = describeStorageError(`${code}: détail`);
    assert.notEqual(d.message, generic.message, code);
    assert.equal(d.severity, 'error', code);
    assert.ok(!d.message.includes(code), `${code} ne doit pas apparaître dans le message`);
  }
});

test('P2-05 #8 Nouveau joueur vide ; données d\'exemple d\'un joueur existant jamais retirées', () => {
  // Premier lancement : stockage vide écrit sur disque
  const first = recoverOrGetInitialStorage();
  assert.equal(getLastLoadReport().status, 'initialized');
  assert.deepEqual(first.habits, []);
  assert.deepEqual(first.projects, []);
  assert.deepEqual(JSON.parse(env.store.get(STORAGE_KEY)).tasks, []);

  // Joueur existant ayant gardé (ou adopté) les anciens éléments d'exemple : tout est conservé
  env.reset();
  const legacy = createInitialStorage();
  legacy.habits = [{ id: 'habit-1', name: 'Entraînement sportif', domain: 'sport', frequency: 'daily', objective: 45, unit: 'min', color: '#ef4444', linkedGoalIds: ['goal-1'] }];
  legacy.tasks = [{ id: 'task-1', name: "Finaliser l'interface AURA Dashboard V2", domain: 'tech', completed: false }];
  legacy.projects = [{ id: 'proj-1', name: 'Objectif 2026 (Aura Dashboard)', description: '', domain: 'tech', status: 'active', technologies: [], objectives: [], tasks: [], progression: 65, startDate: '2026-01-01', createdAt: '2026-01-01T00:00:00.000Z' }];
  legacy.goals = [{ id: 'goal-1', title: 'Discipline 2026', description: '', domain: 'personal', priority: 'high', type: 'weekly', startDate: '2026-11-01', endDate: '2026-11-08', status: 'active', milestones: [], targetRate: 85 }];
  legacy.xpEvents = [{ id: 'xp-1', type: 'streak', value: 120, timestamp: '2026-11-01T10:00:00.000Z' }];
  const raw = JSON.stringify(legacy);
  env.store.set(STORAGE_KEY, raw);
  const loaded = recoverOrGetInitialStorage();
  assert.equal(getLastLoadReport().status, 'ok');
  assert.deepEqual(loaded.habits, legacy.habits);
  assert.deepEqual(loaded.tasks, legacy.tasks);
  assert.deepEqual(loaded.projects, legacy.projects);
  assert.deepEqual(loaded.goals, legacy.goals);
  assert.deepEqual(loaded.xpEvents, legacy.xpEvents);
  assert.equal(env.store.get(STORAGE_KEY), raw, 'stockage existant réécrit au chargement');
});
