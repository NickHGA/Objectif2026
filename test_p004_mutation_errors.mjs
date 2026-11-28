/**
 * Test Runner AURA V3 — Mission P0-04
 * Remontée visible des erreurs de mutation (aucune erreur avalée en silence).
 *
 * Couvre :
 * 1. describeStorageError : codes connus -> message français + sévérité ; code inconnu -> message générique
 * 2. executeStorageMutation avec invariant violé : success false, React non notifié, disque inchangé
 * 3. Quota simulé (QuotaExceededError) : success false, erreur reconnue comme quota, disque inchangé
 * 4. Double réclamation via claimQuestTransaction : 1er succès, 2e QUEST_ALREADY_CLAIMED
 * 5. runStorageUpdate (logique de setStorage) : retourne une promesse { success, error? }
 * 6. tryPersistQuestAllocations : l'action est conservée et l'erreur d'allocation est retournée
 */
import { createServer } from 'vite';
import test, { after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

const viteServer = await createServer({
  server: { middlewareMode: true },
  optimizeDeps: { noDiscovery: true }
});

const storageModule = await viteServer.ssrLoadModule('./src/app/storage/storageTransaction.ts');
const migrationModule = await viteServer.ssrLoadModule('./src/app/storage/migration.ts');
const claimEngineModule = await viteServer.ssrLoadModule('./src/app/utils/questClaimEngine.ts');
const storageErrorsModule = await viteServer.ssrLoadModule('./src/app/utils/storageErrors.ts');
const hookModule = await viteServer.ssrLoadModule('./src/app/storage/useLocalStorage.ts');
const allocationFallbackModule = await viteServer.ssrLoadModule('./src/app/utils/allocationFallback.ts');

const { STORAGE_KEY, STORAGE_BACKUP_KEY, STORAGE_QUARANTINE_PREFIX, executeStorageMutation } = storageModule;
const { createInitialStorage } = migrationModule;
const { claimQuestTransaction } = claimEngineModule;
const { describeStorageError } = storageErrorsModule;
const { tryPersistQuestAllocations } = allocationFallbackModule;
const { runStorageUpdate } = hookModule;

// Environnement navigateur simulé (LocalStorage + Web Locks), même modèle que test_runner_m3223b1.mjs
class VirtualBrowserEnvironment {
  constructor() {
    this.store = new Map();
    this.quotaOnMainKey = false;
    this.activeLocks = new Set();
    this.webLocksEnabled = true;

    const self = this;
    globalThis.window = globalThis;
    globalThis.localStorage = {
      getItem(key) {
        return self.store.has(key) ? self.store.get(key) : null;
      },
      setItem(key, value) {
        if (self.quotaOnMainKey && key === STORAGE_KEY) {
          // Forme réelle d'une DOMException Chrome : le nom porte le code, le message mentionne le quota
          const err = new Error(`Failed to execute 'setItem' on 'Storage': Setting the value of '${key}' exceeded the quota.`);
          err.name = 'QuotaExceededError';
          throw err;
        }
        self.store.set(key, String(value));
      },
      removeItem(key) {
        return self.store.delete(key);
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
    this.quotaOnMainKey = false;
    this.activeLocks.clear();
    this.webLocksEnabled = true;
  }
}

const env = new VirtualBrowserEnvironment();

after(async () => {
  await viteServer.close();
});

beforeEach(() => {
  env.reset();
});

function createValidV3Storage() {
  const s = createInitialStorage();
  s.quests = [];
  s.archivedQuests = [];
  s.questAllocations = [];
  s.journalEntries = [];
  s.xpEvents = [];
  s.habitLogs = [];
  s.tasks = [];
  s.habits = [];
  s.projects = [];
  s.cosmeticsInventory = { auraShards: 0, unlockedCosmeticIds: [], equipped: {} };
  return s;
}

function createClaimableQuest(id) {
  return {
    id,
    title: 'Quête réclamable',
    description: 'Test P0-04',
    type: 'daily',
    rank: 'E',
    status: 'ready_to_claim',
    completedAtUtc: '2026-11-21T09:00:00.000Z',
    reward: { totalAnnouncedXp: 30, auraShards: 2, initialExpectedNativeXp: 0 },
    createdAtUtc: '2026-11-21T00:00:00.000Z',
    acceptedAtUtc: '2026-11-21T01:00:00.000Z',
    lastProcessedDateLocal: '2026-11-21',
    rolloverCount: 0,
    timezone: 'UTC',
    criteria: [{
      id: 'c1',
      questId: id,
      actionType: 'advance_project',
      category: 'action_only',
      expectedNativeXpPerAction: 0,
      targetCount: 1,
      contributions: [
        { id: 'cb1', questId: id, criterionId: 'c1', actionId: 'act1', actionType: 'advance_project', contributedAtUtc: '2026-11-21T09:00:00Z', status: 'active' }
      ]
    }]
  };
}

// =========================================================================
// 1. describeStorageError
// =========================================================================

test('P0-04 #1 describeStorageError : chaque code connu produit un message français et la sévérité attendue', () => {
  const cases = [
    ['MUTATION_VALIDATION_FAILED: Le résultat ne respecte pas le schéma', 'error'],
    ['MUTATION_INVARIANT_FAILED: Invariants violés : x', 'error'],
    ['QuotaExceededError: LocalStorage saturé', 'error'],
    ["Failed to execute 'setItem' on 'Storage': Setting the value of 'k' exceeded the quota.", 'error'],
    ['QUEST_ALREADY_CLAIMED: La quête "q" a déjà été réclamée', 'warning'],
    ['QUEST_NOT_READY: statut active', 'warning'],
    ['QUEST_NOT_FOUND: introuvable', 'error'],
    ['QUEST_ALREADY_ARCHIVED: archivée', 'warning'],
    ['LIMIT_REACHED: Calcul arrêté', 'warning'],
    ['HISTORICAL_ALLOCATION_INVALID: incohérentes', 'error'],
    ['CRITICAL_STORAGE_ERROR: Données corrompues mais impossibles à mettre en quarantaine', 'error'],
  ];

  const genericMessage = describeStorageError('CODE_TOTALEMENT_INCONNU_XYZ').message;
  for (const [code, severity] of cases) {
    const d = describeStorageError(code);
    assert.equal(typeof d.title, 'string', `titre pour ${code}`);
    assert.ok(d.title.trim().length > 0, `titre non vide pour ${code}`);
    assert.ok(d.message.trim().length > 0, `message non vide pour ${code}`);
    assert.equal(d.severity, severity, `sévérité pour ${code}`);
    assert.notEqual(d.message, genericMessage, `${code} ne doit pas retomber sur le message générique`);
    assert.ok(!d.message.includes(code.split(':')[0]), `le code brut ${code.split(':')[0]} ne doit pas être affiché au joueur`);
  }
});

test('P0-04 #2 describeStorageError : code inconnu, vide ou non textuel -> message générique sans code brut', () => {
  const unknown = describeStorageError('WEIRD_FAILURE_42: détail technique');
  assert.equal(unknown.severity, 'error');
  assert.ok(unknown.message.length > 0);
  assert.ok(!unknown.message.includes('WEIRD_FAILURE_42'));
  assert.deepEqual(describeStorageError(''), unknown);
  assert.deepEqual(describeStorageError(undefined), unknown);
});

// =========================================================================
// 2. executeStorageMutation : invariant violé
// =========================================================================

test('P0-04 #3 executeStorageMutation : invariant violé -> success false, React non notifié, disque inchangé', async () => {
  const initial = createValidV3Storage();
  const initialRaw = JSON.stringify(initial);
  localStorage.setItem(STORAGE_KEY, initialRaw);
  localStorage.setItem(STORAGE_BACKUP_KEY, initialRaw);

  let reactCalled = false;
  const res = await executeStorageMutation(
    fresh => {
      const next = { ...fresh, archivedQuests: [{ id: 'dup' }, { id: 'dup' }] };
      return { next, result: null };
    },
    () => { reactCalled = true; }
  );

  assert.equal(res.success, false);
  assert.ok(res.error?.includes('MUTATION_INVARIANT_FAILED'), `erreur reçue : ${res.error}`);
  assert.equal(describeStorageError(res.error).severity, 'error');
  assert.equal(reactCalled, false, 'le callback React ne doit pas être appelé');
  assert.equal(localStorage.getItem(STORAGE_KEY), initialRaw, 'disque inchangé');
  assert.equal(localStorage.getItem(STORAGE_BACKUP_KEY), initialRaw, 'backup inchangé');
});

// =========================================================================
// 3. Quota simulé
// =========================================================================

test('P0-04 #4 Quota simulé sur un stockage V3 valide -> success false, erreur reconnue comme quota, disque inchangé', async () => {
  const initial = createValidV3Storage();
  const initialRaw = JSON.stringify(initial);
  localStorage.setItem(STORAGE_KEY, initialRaw);
  env.quotaOnMainKey = true;

  let reactCalled = false;
  const res = await executeStorageMutation(
    fresh => ({ next: { ...fresh, tasks: [{ id: 't_new', name: 'Nouvelle', domain: 'personal', completed: false }] }, result: null }),
    () => { reactCalled = true; }
  );

  assert.equal(res.success, false);
  const quotaDescription = describeStorageError(res.error);
  const quotaReference = describeStorageError('QuotaExceededError');
  assert.deepEqual(quotaDescription, quotaReference, `erreur reçue : ${res.error}`);
  assert.equal(reactCalled, false);
  env.quotaOnMainKey = false;
  assert.equal(localStorage.getItem(STORAGE_KEY), initialRaw, 'disque inchangé');
});

// =========================================================================
// 4. Double réclamation
// =========================================================================

test('P0-04 #5 Double réclamation séquentielle : 1er succès avec bonus/ÉA, 2e QUEST_ALREADY_CLAIMED sans écriture', async () => {
  const initial = createValidV3Storage();
  initial.quests = [createClaimableQuest('q_double')];
  localStorage.setItem(STORAGE_KEY, JSON.stringify(initial));

  const first = await claimQuestTransaction('q_double');
  assert.equal(first.success, true, `premier appel : ${first.error}`);
  assert.equal(first.result.bonusXp, 30);
  assert.equal(first.result.auraShardsAwarded, 2);

  const afterFirst = localStorage.getItem(STORAGE_KEY);
  let reactCalled = false;
  const second = await claimQuestTransaction('q_double', () => { reactCalled = true; });
  assert.equal(second.success, false);
  assert.ok(second.error?.includes('QUEST_ALREADY_CLAIMED'), `erreur reçue : ${second.error}`);
  assert.equal(describeStorageError(second.error).severity, 'warning');
  assert.equal(reactCalled, false);
  assert.equal(localStorage.getItem(STORAGE_KEY), afterFirst, 'aucune écriture lors du second appel');
});

// =========================================================================
// 5. runStorageUpdate (logique extraite du setStorage de useLocalStorage)
// =========================================================================

test('P0-04 #6 runStorageUpdate : retourne une promesse { success: true } et notifie React après écriture', async () => {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(createValidV3Storage()));
  let reactState = null;
  const pending = runStorageUpdate(prev => ({ ...prev, tasks: [{ id: 't1', name: 'T', domain: 'personal', completed: false }] }), next => { reactState = next; });
  assert.ok(pending instanceof Promise, 'setStorage doit retourner une promesse');
  const res = await pending;
  assert.deepEqual(res, { success: true });
  assert.equal(reactState?.tasks?.[0]?.id, 't1');
  assert.equal(JSON.parse(localStorage.getItem(STORAGE_KEY)).tasks[0].id, 't1');
});

test('P0-04 #7 runStorageUpdate : échec -> { success: false, error } sans notification React ni écriture', async () => {
  const initialRaw = JSON.stringify(createValidV3Storage());
  localStorage.setItem(STORAGE_KEY, initialRaw);
  let reactCalled = false;
  const failures = [];
  const res = await runStorageUpdate(
    prev => ({ ...prev, quests: [{ id: 'dup' }, { id: 'dup' }] }),
    () => { reactCalled = true; },
    err => failures.push(err)
  );
  assert.equal(res.success, false);
  assert.ok(res.error?.includes('MUTATION_INVARIANT_FAILED'), `erreur reçue : ${res.error}`);
  assert.deepEqual(failures, [res.error], 'le notificateur d\'échec est appelé une fois avec le code');
  assert.equal(reactCalled, false);
  assert.equal(localStorage.getItem(STORAGE_KEY), initialRaw);
});

test('P0-04 #8 runStorageUpdate : une exception levée par l\'updater est retournée, pas avalée', async () => {
  const initialRaw = JSON.stringify(createValidV3Storage());
  localStorage.setItem(STORAGE_KEY, initialRaw);
  const res = await runStorageUpdate(() => { throw new Error('UPDATER_BOOM: test'); }, () => {});
  assert.equal(res.success, false);
  assert.ok(res.error?.includes('UPDATER_BOOM'));
  assert.equal(localStorage.getItem(STORAGE_KEY), initialRaw);
});

// =========================================================================
// 6. tryPersistQuestAllocations (repli des 4 handlers d'App.tsx)
// =========================================================================

test('P0-04 #9 tryPersistQuestAllocations : allocation historique invalide -> action conservée, erreur retournée, stockage non altéré', () => {
  const storage = createValidV3Storage();
  storage.tasks = [{ id: 't1', name: 'T1', completed: true, domain: 'career' }];
  storage.xpEvents = [{ id: 'ev1', type: 'task_completion', value: 25, timestamp: '2026-11-21T10:00:00Z', relatedEntityId: 't1', relatedEntityType: 'task' }];
  storage.questAllocations = [{
    id: 'alloc_ghost', questId: 'q_x', criterionId: 'c1', allocatedEventId: 'ev_ghost', claimedAtUtc: '2026-11-21T09:00:00Z', allocatedXpValue: 25
  }];
  const before = JSON.stringify(storage);

  const res = tryPersistQuestAllocations(storage);
  assert.equal(res.storage, storage, 'le stockage de l\'action est retourné tel quel');
  assert.ok(res.error?.includes('HISTORICAL_ALLOCATION_INVALID'), `erreur reçue : ${res.error}`);
  assert.equal(JSON.stringify(storage), before, 'aucune allocation partielle ne reste dans le stockage');
});

test('P0-04 #10 tryPersistQuestAllocations : cas nominal -> pas d\'erreur, allocations du moteur conservées', () => {
  const storage = createValidV3Storage();
  const res = tryPersistQuestAllocations(storage);
  assert.equal(res.error, undefined);
  assert.ok(Array.isArray(res.storage.questAllocations));
  assert.equal(res.storage.version, 3);
});
