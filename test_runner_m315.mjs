/**
 * Runner de test d'intégration officiel AURA V3 (Mission M3.1.15)
 * Utilise Vite SSR loader pour exécuter et tester DIRECTEMENT les vrais modules TypeScript de production :
 * 1. src/app/storage/storageTransaction.ts
 * 2. src/app/utils/kuhnMatching.ts
 * 3. src/app/utils/xpClassifier.ts
 * 4. src/app/utils/questRollover.ts
 */
import { createServer } from 'vite';
import test from 'node:test';
import assert from 'node:assert/strict';

// Démarrage du serveur Vite pour le chargement SSR direct des modules TypeScript
const viteServer = await createServer({
  server: { middlewareMode: true }
});

// Importation directe des modules TypeScript de production via Vite SSR
const storageModule = await viteServer.ssrLoadModule('./src/app/storage/storageTransaction.ts');
const kuhnModule = await viteServer.ssrLoadModule('./src/app/utils/kuhnMatching.ts');
const xpModule = await viteServer.ssrLoadModule('./src/app/utils/xpClassifier.ts');
const rolloverModule = await viteServer.ssrLoadModule('./src/app/utils/questRollover.ts');

const {
  STORAGE_KEY,
  STORAGE_BACKUP_KEY,
  STORAGE_QUARANTINE_PREFIX,
  validateStorageStructure,
  quarantineCorruptedStorage,
  backupValidStorage,
  recoverOrGetInitialStorage,
  executeStorageMutation
} = storageModule;

const { executeKuhnAlgorithm } = kuhnModule;
const { classifyXPEvent } = xpModule;
const { diffCalendarDays, processQuestRollover } = rolloverModule;

// Environnement Mock de LocalStorage et Web Locks pour Node.js
class VirtualBrowserEnvironment {
  constructor() {
    this.store = new Map();
    this.failSetItem = false;
    this.failQuarantine = false;
    this.activeLocks = new Set();
    this.webLocksEnabled = true;

    const self = this;
    globalThis.window = globalThis;
    globalThis.localStorage = {
      getItem(key) {
        return self.store.get(key) || null;
      },
      setItem(key, value) {
        if (self.failSetItem) throw new Error('QuotaExceededError: LocalStorage saturé');
        if (self.failQuarantine && key.startsWith(STORAGE_QUARANTINE_PREFIX)) {
          throw new Error('QuotaExceededError: Échec écriture quarantaine');
        }
        self.store.set(key, String(value));
      },
      removeItem(key) {
        self.store.delete(key);
      },
      clear() {
        self.store.clear();
      }
    };

    Object.defineProperty(globalThis, 'navigator', {
      value: {
        locks: {
          async request(name, callback) {
            if (!self.webLocksEnabled) throw new Error('WebLocksUnavailable');
            while (self.activeLocks.has(name)) {
              await new Promise(r => setTimeout(r, 5));
            }
            self.activeLocks.add(name);
            try {
              return await callback();
            } finally {
              self.activeLocks.delete(name);
            }
          }
        }
      },
      configurable: true,
      writable: true
    });
  }

  reset() {
    this.store.clear();
    this.failSetItem = false;
    this.failQuarantine = false;
    this.activeLocks.clear();
    this.webLocksEnabled = true;
  }
}

const env = new VirtualBrowserEnvironment();

// Mission TEST-FIX (2026-11-28) : fixture passée de la version 2 à la version 3 courante.
// En V2, le scénario « quota plein » échouait dès la migration/quarantaine (CRITICAL_STORAGE_ERROR)
// avant d'atteindre l'écriture testée ; en V3, c'est bien l'écriture principale qui échoue.
const createBaseStorage = () => ({
  version: 3,
  lastMigration: '2026-11-18T00:00:00.000Z',
  goals: [],
  habits: [],
  habitLogs: [],
  tasks: [],
  skills: [],
  missions: [],
  missionAttempts: [],
  sessions: [],
  projects: [],
  journalEntries: [],
  xpEvents: [],
  badges: [],
  quests: [],
  archivedQuests: [],
  questAllocations: [],
  cosmeticsInventory: { auraShards: 0, unlockedCosmeticIds: [], equipped: {} },
  settings: { theme: 'dark-default', notifications: false, notificationTime: null }
});

// ==========================================
// 1. TESTS VÉRITABLE MODULE STORAGE TRANSACTION
// ==========================================
test('StorageTransaction (Production) : Mutation réussie notifie React et persiste sur disque', async () => {
  env.reset();
  const initial = createBaseStorage();
  env.store.set(STORAGE_KEY, JSON.stringify(initial));

  let reactNotification = null;
  const res = await executeStorageMutation(
    fresh => ({
      next: { ...fresh, tasks: [{ id: 't1', name: 'Task 1' }] },
      result: 'OK_1'
    }),
    nextState => { reactNotification = nextState; }
  );

  assert.equal(res.success, true);
  assert.equal(res.result, 'OK_1');
  assert.notEqual(reactNotification, null);
  assert.equal(reactNotification.tasks.length, 1);
  const onDisk = JSON.parse(env.store.get(STORAGE_KEY));
  assert.equal(onDisk.tasks.length, 1);
});

test('StorageTransaction (Production) : Échec d\'écriture ne notifie JAMAIS React et propage l\'erreur', async () => {
  env.reset();
  const initial = createBaseStorage();
  env.store.set(STORAGE_KEY, JSON.stringify(initial));

  let reactNotified = false;
  env.failSetItem = true; // Simuler quota plein

  const res = await executeStorageMutation(
    fresh => ({
      next: { ...fresh, tasks: [{ id: 't2' }] },
      result: 'WILL_FAIL'
    }),
    () => { reactNotified = true; }
  );

  assert.equal(res.success, false);
  assert.match(res.error, /QuotaExceededError/);
  assert.equal(reactNotified, false); // Invariant protégé : UI non altérée
  const onDisk = JSON.parse(env.store.get(STORAGE_KEY));
  assert.equal(onDisk.tasks.length, 0); // Disque intact
});

test('StorageTransaction (Production) : Concurrence Web Locks - Deux mutations simultanées sans perte', async () => {
  env.reset();
  const initial = createBaseStorage();
  env.store.set(STORAGE_KEY, JSON.stringify(initial));

  // Lancement simultané de deux mutations
  const m1 = executeStorageMutation(
    fresh => ({
      next: { ...fresh, tasks: [...fresh.tasks, { id: 't_concurrent_1', name: 'T1' }] },
      result: 'res1'
    }),
    () => {}
  );

  const m2 = executeStorageMutation(
    fresh => ({
      next: { ...fresh, tasks: [...fresh.tasks, { id: 't_concurrent_2', name: 'T2' }] },
      result: 'res2'
    }),
    () => {}
  );

  const [r1, r2] = await Promise.all([m1, m2]);
  assert.equal(r1.success, true);
  assert.equal(r2.success, true);

  // Vérifier sur disque : les deux tâches sont obligatoirement présentes !
  const onDisk = JSON.parse(env.store.get(STORAGE_KEY));
  assert.equal(onDisk.tasks.length, 2);
  assert.equal(onDisk.tasks.some(t => t.id === 't_concurrent_1'), true);
  assert.equal(onDisk.tasks.some(t => t.id === 't_concurrent_2'), true);
});

test('StorageTransaction (Production) : Relecture directe sur disque évite le stale snapshot', async () => {
  env.reset();
  const initial = createBaseStorage();
  env.store.set(STORAGE_KEY, JSON.stringify(initial));

  // Simulation d'une écriture externe d'un autre onglet directement sur disque
  const modifiedByOtherTab = {
    ...initial,
    habits: [{ id: 'h_ext', name: 'Habitude Onglet 2' }]
  };
  env.store.set(STORAGE_KEY, JSON.stringify(modifiedByOtherTab));

  // La mutation de cet onglet doit voir l'habitude 'h_ext' grâce à recoverOrGetInitialStorage
  await executeStorageMutation(
    fresh => {
      assert.equal(fresh.habits.length, 1);
      assert.equal(fresh.habits[0].id, 'h_ext');
      return {
        next: { ...fresh, tasks: [{ id: 't_local', name: 'Tâche Locale' }] },
        result: 'OK'
      };
    },
    () => {}
  );

  const finalDisk = JSON.parse(env.store.get(STORAGE_KEY));
  assert.equal(finalDisk.habits.length, 1);
  assert.equal(finalDisk.tasks.length, 1);
});

test('StorageTransaction (Production) : Quarantaine anti-collision et blocage si quarantaine impossible', () => {
  env.reset();
  env.store.set(STORAGE_KEY, '{corrupted_json_content');

  // Si failQuarantine est actif, recoverOrGetInitialStorage refuse d'écraser l'original
  env.failQuarantine = true;
  assert.throws(() => {
    recoverOrGetInitialStorage();
  }, /CRITICAL_STORAGE_ERROR/);
  assert.equal(env.store.get(STORAGE_KEY), '{corrupted_json_content');

  // Si quarantaine autorisée, les données sont archivées et backup restauré
  env.failQuarantine = false;
  const validBackup = createBaseStorage();
  validBackup.goals.push({ id: 'g_backup', title: 'Goal Sauvé' });
  env.store.set(STORAGE_BACKUP_KEY, JSON.stringify(validBackup));

  const restored = recoverOrGetInitialStorage();
  assert.equal(restored.goals[0].id, 'g_backup');
  const qKeys = Array.from(env.store.keys()).filter(k => k.startsWith(STORAGE_QUARANTINE_PREFIX));
  assert.equal(qKeys.length, 1);
  assert.equal(env.store.get(qKeys[0]), '{corrupted_json_content');
});

// ==========================================
// 2. TESTS VÉRITABLE ALGORITHME DE KUHN (KUHNMATCHING.TS)
// ==========================================
// Mission TEST-FIX (2026-11-28) : tests adaptés de executeKuhnMaxMatching ({ slots, events })
// à executeKuhnAlgorithm ({ needs, events, isCompatible, getNeedId, getEventId }).
// Résultat indexé (matchU / matchV) relu en identifiants par runKuhn. L'ordre canonique des entrées
// est fixé par les appelants de production ; invariance par permutation sur données réelles :
// test_runner_m3223a.mjs #15.
const runKuhn = ({ needs, events, isCompatible }) => {
  const res = executeKuhnAlgorithm({
    needs,
    events,
    isCompatible,
    getNeedId: n => n.slotId,
    getEventId: e => e.id
  });
  const needToEvent = {};
  res.matchU.forEach((vIdx, uIdx) => {
    if (vIdx !== -1) needToEvent[needs[uIdx].slotId] = events[vIdx].id;
  });
  return {
    ...res,
    isFullySatisfied: res.maxMatchCount === needs.length,
    needToEvent,
    allocatedEventIds: events.filter((_, vIdx) => res.matchV[vIdx] !== -1).map(e => e.id),
    unallocatedEventIds: events.filter((_, vIdx) => res.matchV[vIdx] === -1).map(e => e.id)
  };
};
const canonicalEvents = evs => [...evs].sort((a, b) =>
  a.timestamp !== b.timestamp ? a.timestamp.localeCompare(b.timestamp) : a.id.localeCompare(b.id)
);
const canonicalNeeds = ns => [...ns].sort((a, b) => a.slotId.localeCompare(b.slotId));

test('KuhnMatching (Production) : Cas classique où le glouton échoue mais Kuhn trouve le maximum', () => {
  /**
   * Si une approche gloutonne naïve traite A en premier, elle alloue E1 à A,
   * laissant B sans aucun événement compatible (couplage 1/2).
   * Kuhn recherche un chemin augmentant : B tente E1 -> A libère E1 et prend E2 -> Couplage 2/2 !
   */
  const needs = [
    { slotId: 'slot-A', criterionId: 'crit-generic', targetType: 'habit' },
    { slotId: 'slot-B', criterionId: 'crit-specific', targetType: 'habit', targetEntityId: 'habit-special' }
  ];

  const events = [
    { id: 'E1', type: 'habit_completion', value: 15, timestamp: '2026-11-18T10:00:00Z', relatedEntityId: 'habit-special', relatedEntityType: 'habit' },
    { id: 'E2', type: 'habit_completion', value: 15, timestamp: '2026-11-18T10:05:00Z', relatedEntityId: 'habit-standard', relatedEntityType: 'habit' }
  ];

  const isCompatible = (ev, need) => {
    if (need.targetEntityId) return ev.relatedEntityId === need.targetEntityId;
    return true; // Besoin générique accepte tout
  };

  const res = runKuhn({ needs, events, isCompatible });

  assert.equal(res.isFullySatisfied, true);
  assert.equal(res.maxMatchCount, 2);
  assert.equal(res.needToEvent['slot-B'], 'E1');
  assert.equal(res.needToEvent['slot-A'], 'E2');
  assert.equal(res.unallocatedEventIds.length, 0);
});

test('KuhnMatching (Production) : Déterminisme absolu après permutation des critères et événements', () => {
  const needs1 = [
    { slotId: 's1', criterionId: 'c1', targetType: 'habit' },
    { slotId: 's2', criterionId: 'c2', targetType: 'habit' }
  ];
  const needs2 = [needs1[1], needs1[0]];

  const events = [
    { id: 'ev_b', type: 'habit_completion', value: 15, timestamp: '2026-11-18T10:10:00Z' },
    { id: 'ev_a', type: 'habit_completion', value: 15, timestamp: '2026-11-18T10:00:00Z' }
  ];

  // Même entrée -> même sortie
  assert.deepEqual(
    runKuhn({ needs: needs1, events, isCompatible: () => true }),
    runKuhn({ needs: needs1, events, isCompatible: () => true })
  );

  // Permutations remises dans l'ordre canonique des appelants -> même résultat
  const r1 = runKuhn({ needs: canonicalNeeds(needs1), events: canonicalEvents(events), isCompatible: () => true });
  const r2 = runKuhn({ needs: canonicalNeeds(needs2), events: canonicalEvents([...events].reverse()), isCompatible: () => true });

  assert.equal(r1.maxMatchCount, 2);
  assert.equal(r2.maxMatchCount, 2);
  assert.deepEqual(r1.allocatedEventIds, r2.allocatedEventIds);
  assert.deepEqual(r1.needToEvent, r2.needToEvent);
  // 'ev_a' étant plus ancien que 'ev_b', il est alloué en premier de façon déterministe
  assert.equal(r1.allocatedEventIds[0], 'ev_a');
  assert.equal(r1.allocatedEventIds[1], 'ev_b');
});

test('KuhnMatching (Production) : Cas sans solution complète (isFullySatisfied = false)', () => {
  const needs = [
    { slotId: 's1', criterionId: 'c1', targetType: 'task' },
    { slotId: 's2', criterionId: 'c2', targetType: 'task' }
  ];
  // Un seul événement disponible
  const events = [
    { id: 'ev_task_1', type: 'task_completion', value: 25, timestamp: '2026-11-18T10:00:00Z' }
  ];

  const res = runKuhn({ needs, events, isCompatible: () => true });
  assert.equal(res.isFullySatisfied, false);
  assert.equal(res.maxMatchCount, 1);
  assert.equal(needs.length, 2);
  assert.equal(res.matchU.filter(v => v === -1).length, 1);
});

// ==========================================
// 3. TESTS XPCLASSIFIER & QUESTROLLOVER (MODULES PRODUCTION)
// ==========================================
test('xpClassifier (Production) : Classification stricte et isolation des ambigus', () => {
  const evHabit = { id: 'e1', relatedEntityType: 'habit', relatedEntityId: 'h1' };
  assert.equal(classifyXPEvent(evHabit, []).entityType, 'habit');

  const evTaskKnown = { id: 'e2', relatedEntityId: 't1' };
  assert.equal(classifyXPEvent(evTaskKnown, [{ id: 't1' }]).entityType, 'task');

  const evTaskDeleted = { id: 'e3', value: 25, relatedEntityId: 't_deleted' };
  const resDel = classifyXPEvent(evTaskDeleted, []);
  assert.equal(resDel.entityType, 'ambiguous');
  assert.equal(resDel.isAmbiguous, true);
});

test('questRollover (Production) : CARRY sans suppression et gel de ready_to_claim', () => {
  const quests = [
    { id: 'q1', type: 'daily', status: 'active', currentCount: 1, targetCount: 2, totalGuaranteedXp: 40, auraShardsReward: 5, lastProcessedDateLocal: '2026-11-14', rolloverCount: 0, timezone: 'UTC' },
    { id: 'q2', type: 'daily', status: 'ready_to_claim', currentCount: 2, targetCount: 2, totalGuaranteedXp: 50, auraShardsReward: 10, lastProcessedDateLocal: '2026-11-14', rolloverCount: 1, timezone: 'Europe/Paris' }
  ];

  const { updatedQuests, changesCount } = processQuestRollover('2026-11-18', quests);
  assert.equal(changesCount, 2);
  assert.equal(updatedQuests[0].rolloverCount, 4); // +4 jours
  assert.equal(updatedQuests[1].rolloverCount, 1); // gelé
});

// Fermeture propre du serveur Vite après exécution
await viteServer.close();
