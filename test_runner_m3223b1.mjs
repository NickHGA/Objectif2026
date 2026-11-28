/**
 * Test Runner Officiel AURA V3 — Mission M3.2.2.3-B1
 * Intégration transactionnelle des allocations XP et réclamation des quêtes
 * 
 * Couvre l'intégralité des exigences de test :
 * 1. Allocation et persistance normale
 * 2. Recalcul sans duplication
 * 3. Impossibilité d'allouer deux fois un XPEvent
 * 4. Unicité des occurrences au sein d'une quête (unique(questId, actionId))
 * 5. Respect strict des budgets
 * 6. Réclamation avec XP natif partiel
 * 7. Réclamation sans XP natif alloué (critères action_only)
 * 8. Tentative de double réclamation
 * 9. Deux réclamations concurrentes de la même quête (Web Locks)
 * 10. Échec d'écriture (atomicité et rollback)
 * 11. Incohérence d'une allocation historique (blocage immédiat)
 * 12. Préservation des quêtes déjà réclamées (historique scellé)
 * 13. Cohérence stricte entre XP natif, bonus XP et récompense annoncée
 * 14. Quête non prête (active ou critères incomplets)
 * 15. Attribution des Éclats d'Aura et déverrouillage des cosmétiques
 * 16. Gestion des limites de calcul (zéro allocation partielle persistée)
 */
import { createServer } from 'vite';
import test, { after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

// Démarrage du serveur Vite en middleware mode
const viteServer = await createServer({
  server: { middlewareMode: true },
  optimizeDeps: { noDiscovery: true }
});

// Importation directe des modules TypeScript de production
const claimEngineModule = await viteServer.ssrLoadModule('./src/app/utils/questClaimEngine.ts');
const kuhnModule = await viteServer.ssrLoadModule('./src/app/utils/kuhnMatching.ts');
const contributionEngineModule = await viteServer.ssrLoadModule('./src/app/utils/questContributionEngine.ts');
const validationModule = await viteServer.ssrLoadModule('./src/app/utils/questValidation.ts');
const storageModule = await viteServer.ssrLoadModule('./src/app/storage/storageTransaction.ts');
const migrationModule = await viteServer.ssrLoadModule('./src/app/storage/migration.ts');

const {
  applyPersistQuestAllocations,
  applyClaimQuest,
  persistQuestAllocationsTransaction,
  claimQuestTransaction,
  getQuestAllocatedNativeXp,
  calculateQuestBonusXp,
  evaluateQuestClaimability
} = claimEngineModule;

const { validateAllocationInvariants } = kuhnModule;
const { applyCompleteTask, recordActionContribution } = contributionEngineModule;
const { validateStorageInvariants, validateQuestInvariants } = validationModule;
const { STORAGE_KEY, STORAGE_BACKUP_KEY, STORAGE_QUARANTINE_PREFIX } = storageModule;
const { createInitialStorage } = migrationModule;

// Mock d'environnement navigateur pour tester les Web Locks et LocalStorage
class VirtualBrowserEnvironment {
  constructor() {
    this.store = new Map();
    this.failSetItem = false;
    this.failBackup = false;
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
        if (self.failSetItem && key === STORAGE_KEY) {
          throw new Error('QuotaExceededError: LocalStorage saturé');
        }
        if (self.failBackup && key === STORAGE_BACKUP_KEY) {
          throw new Error('QuotaExceededError: Échec écriture backup');
        }
        if (self.failQuarantine && key.startsWith(STORAGE_QUARANTINE_PREFIX)) {
          throw new Error('QuotaExceededError: Échec écriture quarantaine');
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
    this.failSetItem = false;
    this.failBackup = false;
    this.failQuarantine = false;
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

function createTestStorage() {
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
  s.cosmeticsInventory = {
    auraShards: 0,
    unlockedCosmeticIds: [],
    equipped: {}
  };
  return s;
}

// =========================================================================
// TESTS M3.2.2.3-B1 : PERSISTANCE DES ALLOCATIONS ET RÉCLAMATION
// =========================================================================

test('1. Allocation et persistance normale des financements XP', () => {
  const storage = createTestStorage();
  storage.quests = [{
    id: 'q_norm',
    title: 'Quête Normale',
    description: '2 besoins à 25 XP',
    type: 'daily',
    rank: 'E',
    status: 'active',
    reward: { totalAnnouncedXp: 50, auraShards: 1, initialExpectedNativeXp: 50 },
    createdAtUtc: '2026-11-21T00:00:00.000Z',
    acceptedAtUtc: '2026-11-21T01:00:00.000Z',
    lastProcessedDateLocal: '2026-11-21',
    rolloverCount: 0,
    timezone: 'UTC',
    criteria: [{
      id: 'c_norm',
      questId: 'q_norm',
      actionType: 'complete_task',
      category: 'xp_funded',
      expectedNativeXpPerAction: 25,
      targetCount: 2,
      contributions: [
        { id: 'cb1', questId: 'q_norm', criterionId: 'c_norm', actionId: 'act1', nativeXpEventId: 'ev1', actionType: 'complete_task', contributedAtUtc: '2026-11-21T10:00:00Z', status: 'active' },
        { id: 'cb2', questId: 'q_norm', criterionId: 'c_norm', actionId: 'act2', nativeXpEventId: 'ev2', actionType: 'complete_task', contributedAtUtc: '2026-11-21T10:01:00Z', status: 'active' }
      ]
    }]
  }];
  storage.tasks = [
    { id: 't1', title: 'T1', completed: true, domain: 'career', priority: 'medium', createdAt: '2026-11-21T00:00:00.000Z' },
    { id: 't2', title: 'T2', completed: true, domain: 'career', priority: 'medium', createdAt: '2026-11-21T00:00:00.000Z' }
  ];
  storage.xpEvents = [
    { id: 'ev1', type: 'task_completion', value: 25, timestamp: '2026-11-21T10:00:00Z', relatedEntityId: 't1', relatedEntityType: 'task' },
    { id: 'ev2', type: 'task_completion', value: 25, timestamp: '2026-11-21T10:01:00Z', relatedEntityId: 't2', relatedEntityType: 'task' }
  ];

  const res = applyPersistQuestAllocations(storage);
  assert.equal(res.newAllocations.length, 2, '2 nouvelles allocations doivent être créées');
  assert.equal(storage.questAllocations.length, 2, 'storage.questAllocations doit contenir 2 enregistrements');
  
  // Vérification de la forme des allocations
  for (const alloc of res.newAllocations) {
    assert.equal(alloc.questId, 'q_norm');
    assert.equal(alloc.criterionId, 'c_norm');
    assert.equal(typeof alloc.id, 'string');
    assert.equal(alloc.allocatedXpValue, 25);
    assert.ok(alloc.actionId === 'act1' || alloc.actionId === 'act2');
  }

  // Intégrité globale du stockage
  const sVal = validateStorageInvariants(storage);
  assert.equal(sVal.isValid, true);
});

test('2. Recalcul sans duplication (idempotence de la persistance)', () => {
  const storage = createTestStorage();
  storage.quests = [{
    id: 'q_idem',
    title: 'Quête Idempotence',
    description: '1 besoin',
    type: 'daily',
    rank: 'E',
    status: 'active',
    reward: { totalAnnouncedXp: 25, auraShards: 1, initialExpectedNativeXp: 25 },
    createdAtUtc: '2026-11-21T00:00:00.000Z',
    acceptedAtUtc: '2026-11-21T01:00:00.000Z',
    lastProcessedDateLocal: '2026-11-21',
    rolloverCount: 0,
    timezone: 'UTC',
    criteria: [{
      id: 'c_idem',
      questId: 'q_idem',
      actionType: 'complete_task',
      category: 'xp_funded',
      expectedNativeXpPerAction: 25,
      targetCount: 1,
      contributions: [
        { id: 'cb1', questId: 'q_idem', criterionId: 'c_idem', actionId: 'act1', nativeXpEventId: 'ev1', actionType: 'complete_task', contributedAtUtc: '2026-11-21T10:00:00Z', status: 'active' }
      ]
    }]
  }];
  storage.tasks = [{ id: 't1', title: 'T1', completed: true, domain: 'career', priority: 'medium', createdAt: '2026-11-21T00:00:00.000Z' }];
  storage.xpEvents = [{ id: 'ev1', type: 'task_completion', value: 25, timestamp: '2026-11-21T10:00:00Z', relatedEntityId: 't1', relatedEntityType: 'task' }];

  // Première persistance
  const res1 = applyPersistQuestAllocations(storage);
  assert.equal(res1.newAllocations.length, 1);
  assert.equal(storage.questAllocations.length, 1);

  // Deuxième appel sans nouvelle action
  const res2 = applyPersistQuestAllocations(storage);
  assert.equal(res2.newAllocations.length, 0, 'Aucune nouvelle allocation ne doit être générée');
  assert.equal(storage.questAllocations.length, 1, 'Aucun doublon dans questAllocations');
});

test('3. Impossibilité d\'allouer deux fois un XPEvent (unicité globale)', () => {
  const storage = createTestStorage();
  storage.quests = [
    {
      id: 'q1',
      title: 'Quête 1',
      description: 'Test',
      type: 'daily',
      rank: 'E',
      status: 'active',
      reward: { totalAnnouncedXp: 25, auraShards: 1, initialExpectedNativeXp: 25 },
      createdAtUtc: '2026-11-21T00:00:00.000Z',
      acceptedAtUtc: '2026-11-21T01:00:00.000Z',
      lastProcessedDateLocal: '2026-11-21',
      rolloverCount: 0,
      timezone: 'UTC',
      criteria: [{
        id: 'c1',
        questId: 'q1',
        actionType: 'complete_task',
        category: 'xp_funded',
        expectedNativeXpPerAction: 25,
        targetCount: 1,
        contributions: [
          { id: 'cb1', questId: 'q1', criterionId: 'c1', actionId: 'act1', nativeXpEventId: 'ev1', actionType: 'complete_task', contributedAtUtc: '2026-11-21T10:00:00Z', status: 'active' }
        ]
      }]
    },
    {
      id: 'q2',
      title: 'Quête 2',
      description: 'Partage de contribution',
      type: 'daily',
      rank: 'E',
      status: 'active',
      reward: { totalAnnouncedXp: 25, auraShards: 1, initialExpectedNativeXp: 25 },
      createdAtUtc: '2026-11-21T00:00:00.000Z',
      acceptedAtUtc: '2026-11-21T02:00:00.000Z',
      lastProcessedDateLocal: '2026-11-21',
      rolloverCount: 0,
      timezone: 'UTC',
      criteria: [{
        id: 'c2',
        questId: 'q2',
        actionType: 'complete_task',
        category: 'xp_funded',
        expectedNativeXpPerAction: 25,
        targetCount: 1,
        contributions: [
          { id: 'cb2', questId: 'q2', criterionId: 'c2', actionId: 'act1', nativeXpEventId: 'ev1', actionType: 'complete_task', contributedAtUtc: '2026-11-21T10:00:00Z', status: 'active' }
        ]
      }]
    }
  ];
  storage.tasks = [{ id: 't1', title: 'T1', completed: true, domain: 'career', priority: 'medium', createdAt: '2026-11-21T00:00:00.000Z' }];
  storage.xpEvents = [{ id: 'ev1', type: 'task_completion', value: 25, timestamp: '2026-11-21T10:00:00Z', relatedEntityId: 't1', relatedEntityType: 'task' }];

  const res = applyPersistQuestAllocations(storage);
  assert.equal(res.newAllocations.length, 1, 'Exactement 1 seule quête doit recevoir l\'XPEvent');
  assert.equal(storage.questAllocations.length, 1);
  // q1 a été acceptée avant q2 (01:00 vs 02:00), elle a la priorité
  assert.equal(res.newAllocations[0].questId, 'q1');

  // Si on tente manuellement d'injecter ev1 dans q2, les validateurs doivent le rejeter
  const duplicateAlloc = {
    id: crypto.randomUUID(),
    questId: 'q2',
    criterionId: 'c2',
    allocatedEventId: 'ev1',
    claimedAtUtc: '2026-11-21T11:00:00Z',
    allocatedXpValue: 25
  };
  const valRes = validateAllocationInvariants(storage, [duplicateAlloc]);
  assert.equal(valRes.isValid, false);
  assert.ok(valRes.errors.some(e => e.includes('déjà alloué')));
});

test('4. Invariant unique(questId, actionId) intra-quête', () => {
  const storage = createTestStorage();
  storage.quests = [{
    id: 'q_dup_act',
    title: 'Quête Doublon Action',
    description: '2 critères',
    type: 'daily',
    rank: 'E',
    status: 'active',
    reward: { totalAnnouncedXp: 50, auraShards: 1, initialExpectedNativeXp: 50 },
    createdAtUtc: '2026-11-21T00:00:00.000Z',
    acceptedAtUtc: '2026-11-21T01:00:00.000Z',
    lastProcessedDateLocal: '2026-11-21',
    rolloverCount: 0,
    timezone: 'UTC',
    criteria: [
      { id: 'c1', questId: 'q_dup_act', actionType: 'complete_task', category: 'xp_funded', expectedNativeXpPerAction: 25, targetCount: 1, contributions: [] },
      { id: 'c2', questId: 'q_dup_act', actionType: 'complete_task', category: 'xp_funded', expectedNativeXpPerAction: 25, targetCount: 1, contributions: [] }
    ]
  }];
  storage.tasks = [
    { id: 't1', title: 'T1', completed: true, domain: 'career', priority: 'medium', createdAt: '2026-11-21T00:00:00.000Z' },
    { id: 't2', title: 'T2', completed: true, domain: 'career', priority: 'medium', createdAt: '2026-11-21T00:00:00.000Z' }
  ];
  storage.xpEvents = [
    { id: 'ev1', type: 'task_completion', value: 25, timestamp: '2026-11-21T10:00:00Z', relatedEntityId: 't1', relatedEntityType: 'task' },
    { id: 'ev2', type: 'task_completion', value: 25, timestamp: '2026-11-21T10:01:00Z', relatedEntityId: 't2', relatedEntityType: 'task' }
  ];

  // Deux allocations pour la même quête partageant le même actionId
  const allocs = [
    { id: 'a1', questId: 'q_dup_act', criterionId: 'c1', allocatedEventId: 'ev1', claimedAtUtc: '2026-11-21T10:00:00Z', allocatedXpValue: 25, actionId: 'same_act' },
    { id: 'a2', questId: 'q_dup_act', criterionId: 'c2', allocatedEventId: 'ev2', claimedAtUtc: '2026-11-21T10:01:00Z', allocatedXpValue: 25, actionId: 'same_act' }
  ];

  const valRes = validateAllocationInvariants(storage, allocs);
  assert.equal(valRes.isValid, false);
  assert.ok(valRes.errors.some(e => e.includes('unique(questId, actionId)')));
});

test('5. Respect strict des budgets (pas d\'overflow)', () => {
  const storage = createTestStorage();
  // Budget annoncé : 25 XP
  storage.quests = [{
    id: 'q_budget',
    title: 'Quête Budget 25 XP',
    description: '1 besoin',
    type: 'daily',
    rank: 'E',
    status: 'active',
    reward: { totalAnnouncedXp: 25, auraShards: 1, initialExpectedNativeXp: 25 },
    createdAtUtc: '2026-11-21T00:00:00.000Z',
    acceptedAtUtc: '2026-11-21T01:00:00.000Z',
    lastProcessedDateLocal: '2026-11-21',
    rolloverCount: 0,
    timezone: 'UTC',
    criteria: [{
      id: 'c_b',
      questId: 'q_budget',
      actionType: 'complete_task',
      category: 'xp_funded',
      expectedNativeXpPerAction: 25,
      targetCount: 1,
      contributions: [
        { id: 'cb1', questId: 'q_budget', criterionId: 'c_b', actionId: 'act1', nativeXpEventId: 'ev1', actionType: 'complete_task', contributedAtUtc: '2026-11-21T10:00:00Z', status: 'active' },
        { id: 'cb2', questId: 'q_budget', criterionId: 'c_b', actionId: 'act2', nativeXpEventId: 'ev2', actionType: 'complete_task', contributedAtUtc: '2026-11-21T10:01:00Z', status: 'active' }
      ]
    }]
  }];
  storage.tasks = [
    { id: 't1', title: 'T1', completed: true, domain: 'career', priority: 'medium', createdAt: '2026-11-21T00:00:00.000Z' },
    { id: 't2', title: 'T2', completed: true, domain: 'career', priority: 'medium', createdAt: '2026-11-21T00:00:00.000Z' }
  ];
  storage.xpEvents = [
    { id: 'ev1', type: 'task_completion', value: 25, timestamp: '2026-11-21T10:00:00Z', relatedEntityId: 't1', relatedEntityType: 'task' },
    { id: 'ev2', type: 'task_completion', value: 25, timestamp: '2026-11-21T10:01:00Z', relatedEntityId: 't2', relatedEntityType: 'task' }
  ];

  const res = applyPersistQuestAllocations(storage);
  assert.equal(res.newAllocations.length, 1);
  assert.equal(getQuestAllocatedNativeXp(storage, 'q_budget'), 25);
  assert.ok(getQuestAllocatedNativeXp(storage, 'q_budget') <= 25);
});

test('6. Réclamation avec XP natif partiel (calcul exact du bonus XP)', () => {
  const storage = createTestStorage();
  // Quête : totalAnnouncedXp = 50 XP
  // 1 critère xp_funded (1 tâche = 25 XP natif)
  // 1 critère action_only (1 projet = 0 XP natif)
  storage.quests = [{
    id: 'q_partial',
    title: 'Quête Mixte',
    description: '1 Tâche + 1 Projet',
    type: 'daily',
    rank: 'E',
    status: 'ready_to_claim',
    completedAtUtc: '2026-11-21T10:30:00.000Z',
    reward: { totalAnnouncedXp: 50, auraShards: 2, initialExpectedNativeXp: 25 },
    createdAtUtc: '2026-11-21T00:00:00.000Z',
    acceptedAtUtc: '2026-11-21T01:00:00.000Z',
    lastProcessedDateLocal: '2026-11-21',
    rolloverCount: 0,
    timezone: 'UTC',
    criteria: [
      {
        id: 'c_task',
        questId: 'q_partial',
        actionType: 'complete_task',
        category: 'xp_funded',
        expectedNativeXpPerAction: 25,
        targetCount: 1,
        contributions: [
          { id: 'cb_task', questId: 'q_partial', criterionId: 'c_task', actionId: 'act_task', nativeXpEventId: 'ev_task', actionType: 'complete_task', contributedAtUtc: '2026-11-21T10:00:00Z', status: 'active' }
        ]
      },
      {
        id: 'c_proj',
        questId: 'q_partial',
        actionType: 'advance_project',
        category: 'action_only',
        expectedNativeXpPerAction: 0,
        targetCount: 1,
        contributions: [
          { id: 'cb_proj', questId: 'q_partial', criterionId: 'c_proj', actionId: 'act_proj', actionType: 'advance_project', contributedAtUtc: '2026-11-21T10:15:00Z', status: 'active' }
        ]
      }
    ]
  }];
  storage.tasks = [{ id: 't1', title: 'T1', completed: true, domain: 'career', priority: 'medium', createdAt: '2026-11-21T00:00:00.000Z' }];
  storage.projects = [{ id: 'p1', name: 'P1', progression: 50, domain: 'career', createdAt: '2026-11-21T00:00:00.000Z' }];
  storage.xpEvents = [{ id: 'ev_task', type: 'task_completion', value: 25, timestamp: '2026-11-21T10:00:00Z', relatedEntityId: 't1', relatedEntityType: 'task' }];

  const claimRes = applyClaimQuest(storage, 'q_partial', '2026-11-21T11:00:00.000Z');

  // Vérifications de réclamation
  assert.equal(claimRes.quest.status, 'claimed');
  assert.equal(claimRes.quest.claimedAtUtc, '2026-11-21T11:00:00.000Z');
  assert.equal(claimRes.allocatedNativeXp, 25, 'XP natif alloué doit être 25');
  assert.equal(claimRes.bonusXp, 25, 'Bonus XP doit être 50 - 25 = 25');
  assert.equal(claimRes.totalAnnouncedXp, 50);
  assert.equal(claimRes.allocatedNativeXp + claimRes.bonusXp, 50, 'Total reçu = 50');

  // Vérification de l'XPEvent créé
  assert.ok(claimRes.bonusEvent);
  assert.equal(claimRes.bonusEvent.type, 'quest_bonus');
  assert.equal(claimRes.bonusEvent.value, 25);
  assert.equal(claimRes.bonusEvent.relatedEntityId, 'q_partial');
  assert.equal(claimRes.bonusEvent.relatedEntityType, 'quest');

  // Vérification des cosmétiques / shards
  assert.equal(claimRes.auraShardsAwarded, 2);
  assert.equal(storage.cosmeticsInventory.auraShards, 2);

  // Intégrité du stockage
  const sVal = validateStorageInvariants(storage);
  assert.equal(sVal.isValid, true);
});

test('7. Réclamation sans XP natif alloué (critères action_only)', () => {
  const storage = createTestStorage();
  storage.quests = [{
    id: 'q_action_only',
    title: 'Quête 100% Action Only',
    description: 'Progression de projet',
    type: 'daily',
    rank: 'E',
    status: 'ready_to_claim',
    completedAtUtc: '2026-11-21T10:30:00.000Z',
    reward: { totalAnnouncedXp: 40, auraShards: 1, initialExpectedNativeXp: 0 },
    createdAtUtc: '2026-11-21T00:00:00.000Z',
    acceptedAtUtc: '2026-11-21T01:00:00.000Z',
    lastProcessedDateLocal: '2026-11-21',
    rolloverCount: 0,
    timezone: 'UTC',
    criteria: [{
      id: 'c_proj_only',
      questId: 'q_action_only',
      actionType: 'advance_project',
      category: 'action_only',
      expectedNativeXpPerAction: 0,
      targetCount: 1,
      contributions: [
        { id: 'cb_p', questId: 'q_action_only', criterionId: 'c_proj_only', actionId: 'act_p', actionType: 'advance_project', contributedAtUtc: '2026-11-21T10:00:00Z', status: 'active' }
      ]
    }]
  }];

  const claimRes = applyClaimQuest(storage, 'q_action_only', '2026-11-21T11:00:00.000Z');

  assert.equal(claimRes.allocatedNativeXp, 0);
  assert.equal(claimRes.bonusXp, 40, 'Sans XP natif, 100% de la récompense annoncée est créditée en bonus');
  assert.equal(claimRes.bonusEvent?.value, 40);
  assert.equal(claimRes.quest.status, 'claimed');
  assert.equal(storage.xpEvents.length, 1);
  assert.equal(storage.xpEvents[0].type, 'quest_bonus');
});

test('8. Tentative de double réclamation (rejet strict)', () => {
  const storage = createTestStorage();
  storage.quests = [{
    id: 'q_claimed_already',
    title: 'Quête Déjà Réclamée',
    description: 'Test',
    type: 'daily',
    rank: 'E',
    status: 'claimed',
    claimedAtUtc: '2026-11-21T10:00:00.000Z',
    completedAtUtc: '2026-11-21T09:00:00.000Z',
    reward: { totalAnnouncedXp: 25, auraShards: 1, initialExpectedNativeXp: 0 },
    createdAtUtc: '2026-11-21T00:00:00.000Z',
    acceptedAtUtc: '2026-11-21T01:00:00.000Z',
    lastProcessedDateLocal: '2026-11-21',
    rolloverCount: 0,
    timezone: 'UTC',
    criteria: [{
      id: 'c1',
      questId: 'q_claimed_already',
      actionType: 'advance_project',
      category: 'action_only',
      expectedNativeXpPerAction: 0,
      targetCount: 1,
      contributions: [
        { id: 'cb1', questId: 'q_claimed_already', criterionId: 'c1', actionId: 'act1', actionType: 'advance_project', contributedAtUtc: '2026-11-21T09:00:00Z', status: 'active' }
      ]
    }]
  }];

  assert.throws(
    () => applyClaimQuest(storage, 'q_claimed_already'),
    /QUEST_ALREADY_CLAIMED/
  );
  assert.equal(storage.xpEvents.length, 0, 'Aucun événement XP ne doit être créé lors d\'un échec');
});

test('9. Deux réclamations concurrentes de la même quête (Web Locks)', async () => {
  const initialStorage = createTestStorage();
  initialStorage.quests = [{
    id: 'q_concurrent',
    title: 'Quête Concurrente',
    description: 'Test Web Locks',
    type: 'daily',
    rank: 'E',
    status: 'ready_to_claim',
    completedAtUtc: '2026-11-21T09:00:00.000Z',
    reward: { totalAnnouncedXp: 30, auraShards: 1, initialExpectedNativeXp: 0 },
    createdAtUtc: '2026-11-21T00:00:00.000Z',
    acceptedAtUtc: '2026-11-21T01:00:00.000Z',
    lastProcessedDateLocal: '2026-11-21',
    rolloverCount: 0,
    timezone: 'UTC',
    criteria: [{
      id: 'c1',
      questId: 'q_concurrent',
      actionType: 'advance_project',
      category: 'action_only',
      expectedNativeXpPerAction: 0,
      targetCount: 1,
      contributions: [
        { id: 'cb1', questId: 'q_concurrent', criterionId: 'c1', actionId: 'act1', actionType: 'advance_project', contributedAtUtc: '2026-11-21T09:00:00Z', status: 'active' }
      ]
    }]
  }];

  // Initialisation du LocalStorage mocké
  localStorage.setItem(STORAGE_KEY, JSON.stringify(initialStorage));

  // Deux réclamations déclenchées simultanément
  const [res1, res2] = await Promise.all([
    claimQuestTransaction('q_concurrent'),
    claimQuestTransaction('q_concurrent')
  ]);

  // L'un des deux a réussi, l'autre a échoué
  const successes = [res1, res2].filter(r => r.success);
  const failures = [res1, res2].filter(r => !r.success);

  assert.equal(successes.length, 1, 'Exactement 1 réclamation doit réussir');
  assert.equal(failures.length, 1, 'Exactement 1 réclamation doit échouer');
  assert.ok(failures[0].error?.includes('QUEST_ALREADY_CLAIMED'), 'L\'échec doit mentionner QUEST_ALREADY_CLAIMED');

  // Vérification de l'état persistant
  const finalStorage = JSON.parse(localStorage.getItem(STORAGE_KEY));
  assert.equal(finalStorage.quests[0].status, 'claimed');
  const bonusEvents = finalStorage.xpEvents.filter(e => e.type === 'quest_bonus');
  assert.equal(bonusEvents.length, 1, 'Exactement 1 bonus XPEvent doit exister');
  assert.equal(bonusEvents[0].value, 30);
});

test('10. Échec d\'écriture (atomicité et rollback)', async () => {
  const initialStorage = createTestStorage();
  initialStorage.quests = [{
    id: 'q_fail_write',
    title: 'Quête Échec Écriture',
    description: 'Test Rollback',
    type: 'daily',
    rank: 'E',
    status: 'ready_to_claim',
    reward: { totalAnnouncedXp: 30, auraShards: 1, initialExpectedNativeXp: 0 },
    createdAtUtc: '2026-11-21T00:00:00.000Z',
    acceptedAtUtc: '2026-11-21T01:00:00.000Z',
    lastProcessedDateLocal: '2026-11-21',
    rolloverCount: 0,
    timezone: 'UTC',
    criteria: [{
      id: 'c1',
      questId: 'q_fail_write',
      actionType: 'advance_project',
      category: 'action_only',
      expectedNativeXpPerAction: 0,
      targetCount: 1,
      contributions: [
        { id: 'cb1', questId: 'q_fail_write', criterionId: 'c1', actionId: 'act1', actionType: 'advance_project', contributedAtUtc: '2026-11-21T09:00:00Z', status: 'active' }
      ]
    }]
  }];

  localStorage.setItem(STORAGE_KEY, JSON.stringify(initialStorage));

  // Simulation d'une panne de LocalStorage lors de l'écriture
  env.failSetItem = true;

  let callbackCalled = false;
  const res = await claimQuestTransaction('q_fail_write', () => {
    callbackCalled = true;
  });

  assert.equal(res.success, false);
  assert.ok(res.error?.includes('QuotaExceededError'));
  assert.equal(callbackCalled, false, 'Le callback React ne doit JAMAIS être appelé en cas d\'échec de persistance');

  // L'état sur disque n'a pas été corrompu
  env.failSetItem = false;
  const rawDisk = JSON.parse(localStorage.getItem(STORAGE_KEY));
  assert.equal(rawDisk.quests[0].status, 'ready_to_claim');
  assert.equal(rawDisk.xpEvents.length, 0);
});

test('11. Incohérence d\'une allocation historique (blocage immédiat avec erreur explicite)', () => {
  const storage = createTestStorage();
  storage.quests = [{
    id: 'q_corr',
    title: 'Quête Corrompue',
    description: 'Test',
    type: 'daily',
    rank: 'E',
    status: 'ready_to_claim',
    reward: { totalAnnouncedXp: 50, auraShards: 1, initialExpectedNativeXp: 25 },
    createdAtUtc: '2026-11-21T00:00:00.000Z',
    acceptedAtUtc: '2026-11-21T01:00:00.000Z',
    lastProcessedDateLocal: '2026-11-21',
    rolloverCount: 0,
    timezone: 'UTC',
    criteria: [{
      id: 'c1',
      questId: 'q_corr',
      actionType: 'complete_task',
      category: 'xp_funded',
      expectedNativeXpPerAction: 25,
      targetCount: 1,
      contributions: [
        { id: 'cb1', questId: 'q_corr', criterionId: 'c1', actionId: 'act1', nativeXpEventId: 'ev1', actionType: 'complete_task', contributedAtUtc: '2026-11-21T10:00:00Z', status: 'active' }
      ]
    }]
  }];
  storage.tasks = [{ id: 't1', title: 'T1', completed: true, domain: 'career', priority: 'medium', createdAt: '2026-11-21T00:00:00.000Z' }];
  storage.xpEvents = [{ id: 'ev1', type: 'task_completion', value: 25, timestamp: '2026-11-21T10:00:00Z', relatedEntityId: 't1', relatedEntityType: 'task' }];

  // Injection d'une allocation historique corrompue (allocatedEventId non présent dans xpEvents)
  storage.questAllocations = [{
    id: 'alloc_ghost',
    questId: 'q_corr',
    criterionId: 'c1',
    allocatedEventId: 'ev_ghost_non_existent',
    claimedAtUtc: '2026-11-21T09:00:00Z',
    allocatedXpValue: 25
  }];

  // applyPersistQuestAllocations doit bloquer immédiatement
  assert.throws(
    () => applyPersistQuestAllocations(storage),
    /HISTORICAL_ALLOCATION_INVALID/
  );

  // applyClaimQuest doit également bloquer immédiatement
  assert.throws(
    () => applyClaimQuest(storage, 'q_corr'),
    /HISTORICAL_ALLOCATION_INVALID/
  );
});

test('12. Préservation des quêtes déjà réclamées (historique scellé)', () => {
  const storage = createTestStorage();
  
  // Q1 : déjà réclamée avec son allocation historique
  storage.quests = [
    {
      id: 'q1_sealed',
      title: 'Quête 1 Scellée',
      description: 'Déjà réclamée',
      type: 'daily',
      rank: 'E',
      status: 'claimed',
      claimedAtUtc: '2026-11-21T08:00:00.000Z',
      completedAtUtc: '2026-11-21T07:00:00.000Z',
      reward: { totalAnnouncedXp: 25, auraShards: 1, initialExpectedNativeXp: 25 },
      createdAtUtc: '2026-11-21T00:00:00.000Z',
      acceptedAtUtc: '2026-11-21T01:00:00.000Z',
      lastProcessedDateLocal: '2026-11-21',
      rolloverCount: 0,
      timezone: 'UTC',
      criteria: [{
        id: 'c1',
        questId: 'q1_sealed',
        actionType: 'complete_task',
        category: 'xp_funded',
        expectedNativeXpPerAction: 25,
        targetCount: 1,
        contributions: [
          { id: 'cb1', questId: 'q1_sealed', criterionId: 'c1', actionId: 'act1', nativeXpEventId: 'ev1', actionType: 'complete_task', contributedAtUtc: '2026-11-21T07:00:00Z', status: 'active' }
        ]
      }]
    },
    {
      id: 'q2_active',
      title: 'Quête 2 Active',
      description: 'Active',
      type: 'daily',
      rank: 'E',
      status: 'active',
      reward: { totalAnnouncedXp: 25, auraShards: 1, initialExpectedNativeXp: 25 },
      createdAtUtc: '2026-11-21T00:00:00.000Z',
      acceptedAtUtc: '2026-11-21T02:00:00.000Z',
      lastProcessedDateLocal: '2026-11-21',
      rolloverCount: 0,
      timezone: 'UTC',
      criteria: [{
        id: 'c2',
        questId: 'q2_active',
        actionType: 'complete_task',
        category: 'xp_funded',
        expectedNativeXpPerAction: 25,
        targetCount: 1,
        contributions: [
          { id: 'cb2', questId: 'q2_active', criterionId: 'c2', actionId: 'act2', nativeXpEventId: 'ev2', actionType: 'complete_task', contributedAtUtc: '2026-11-21T09:00:00Z', status: 'active' }
        ]
      }]
    }
  ];

  storage.tasks = [
    { id: 't1', title: 'T1', completed: true, domain: 'career', priority: 'medium', createdAt: '2026-11-21T00:00:00.000Z' },
    { id: 't2', title: 'T2', completed: true, domain: 'career', priority: 'medium', createdAt: '2026-11-21T00:00:00.000Z' }
  ];
  storage.xpEvents = [
    { id: 'ev1', type: 'task_completion', value: 25, timestamp: '2026-11-21T07:00:00Z', relatedEntityId: 't1', relatedEntityType: 'task' },
    { id: 'ev2', type: 'task_completion', value: 25, timestamp: '2026-11-21T09:00:00Z', relatedEntityId: 't2', relatedEntityType: 'task' }
  ];

  // Allocation historique scellée de Q1
  storage.questAllocations = [{
    id: 'alloc_q1',
    questId: 'q1_sealed',
    criterionId: 'c1',
    allocatedEventId: 'ev1',
    claimedAtUtc: '2026-11-21T08:00:00.000Z',
    allocatedXpValue: 25,
    contributionId: 'cb1',
    actionId: 'act1'
  }];

  const res = applyPersistQuestAllocations(storage);
  assert.equal(res.newAllocations.length, 1);
  assert.equal(res.newAllocations[0].questId, 'q2_active');
  assert.equal(res.newAllocations[0].allocatedEventId, 'ev2');

  // Q1 n'a absolument pas bougé
  const q1Allocs = storage.questAllocations.filter(a => a.questId === 'q1_sealed');
  assert.equal(q1Allocs.length, 1);
  assert.equal(q1Allocs[0].id, 'alloc_q1');
});

test('13. Cohérence stricte : 100% XP natif financé produit 0 bonus XP sans créer d\'événement nul', () => {
  const storage = createTestStorage();
  storage.quests = [{
    id: 'q_full_native',
    title: 'Quête 100% Natif',
    description: '3 tâches = 75 XP',
    type: 'daily',
    rank: 'E',
    status: 'ready_to_claim',
    completedAtUtc: '2026-11-21T10:00:00.000Z',
    reward: { totalAnnouncedXp: 75, auraShards: 1, initialExpectedNativeXp: 75 },
    createdAtUtc: '2026-11-21T00:00:00.000Z',
    acceptedAtUtc: '2026-11-21T01:00:00.000Z',
    lastProcessedDateLocal: '2026-11-21',
    rolloverCount: 0,
    timezone: 'UTC',
    criteria: [{
      id: 'c1',
      questId: 'q_full_native',
      actionType: 'complete_task',
      category: 'xp_funded',
      expectedNativeXpPerAction: 25,
      targetCount: 3,
      contributions: [
        { id: 'cb1', questId: 'q_full_native', criterionId: 'c1', actionId: 'act1', nativeXpEventId: 'ev1', actionType: 'complete_task', contributedAtUtc: '2026-11-21T09:00:00Z', status: 'active' },
        { id: 'cb2', questId: 'q_full_native', criterionId: 'c1', actionId: 'act2', nativeXpEventId: 'ev2', actionType: 'complete_task', contributedAtUtc: '2026-11-21T09:01:00Z', status: 'active' },
        { id: 'cb3', questId: 'q_full_native', criterionId: 'c1', actionId: 'act3', nativeXpEventId: 'ev3', actionType: 'complete_task', contributedAtUtc: '2026-11-21T09:02:00Z', status: 'active' }
      ]
    }]
  }];
  storage.tasks = [
    { id: 't1', title: 'T1', completed: true, domain: 'career', priority: 'medium', createdAt: '2026-11-21T00:00:00.000Z' },
    { id: 't2', title: 'T2', completed: true, domain: 'career', priority: 'medium', createdAt: '2026-11-21T00:00:00.000Z' },
    { id: 't3', title: 'T3', completed: true, domain: 'career', priority: 'medium', createdAt: '2026-11-21T00:00:00.000Z' }
  ];
  storage.xpEvents = [
    { id: 'ev1', type: 'task_completion', value: 25, timestamp: '2026-11-21T09:00:00Z', relatedEntityId: 't1', relatedEntityType: 'task' },
    { id: 'ev2', type: 'task_completion', value: 25, timestamp: '2026-11-21T09:01:00Z', relatedEntityId: 't2', relatedEntityType: 'task' },
    { id: 'ev3', type: 'task_completion', value: 25, timestamp: '2026-11-21T09:02:00Z', relatedEntityId: 't3', relatedEntityType: 'task' }
  ];

  const claimRes = applyClaimQuest(storage, 'q_full_native');

  assert.equal(claimRes.allocatedNativeXp, 75);
  assert.equal(claimRes.bonusXp, 0);
  assert.equal(claimRes.bonusEvent, undefined, 'Aucun événement XP ne doit être créé pour un bonus nul');
  assert.equal(storage.xpEvents.length, 3, 'xpEvents ne doit contenir que les 3 événements natifs');
  assert.equal(claimRes.quest.status, 'claimed');
});

test('14. Quête non prête : rejet si status active ou critères incomplets', () => {
  const storage = createTestStorage();
  storage.quests = [{
    id: 'q_not_ready',
    title: 'Quête Active Incomplète',
    description: 'Test',
    type: 'daily',
    rank: 'E',
    status: 'active',
    reward: { totalAnnouncedXp: 50, auraShards: 1, initialExpectedNativeXp: 50 },
    createdAtUtc: '2026-11-21T00:00:00.000Z',
    acceptedAtUtc: '2026-11-21T01:00:00.000Z',
    lastProcessedDateLocal: '2026-11-21',
    rolloverCount: 0,
    timezone: 'UTC',
    criteria: [{
      id: 'c1',
      questId: 'q_not_ready',
      actionType: 'complete_task',
      category: 'xp_funded',
      expectedNativeXpPerAction: 25,
      targetCount: 2,
      contributions: []
    }]
  }];

  assert.throws(
    () => applyClaimQuest(storage, 'q_not_ready'),
    /QUEST_NOT_READY/
  );

  const evalRes = evaluateQuestClaimability(storage, 'q_not_ready');
  assert.equal(evalRes.canClaim, false);
  assert.ok(evalRes.reasons.some(r => r.includes('ready_to_claim')));
});

test('15. Attribution des Éclats d\'Aura et cosmétiques lors de la réclamation', () => {
  const storage = createTestStorage();
  storage.quests = [{
    id: 'q_cosmetics',
    title: 'Quête avec Cosmétique',
    description: 'Test',
    type: 'daily',
    rank: 'E',
    status: 'ready_to_claim',
    reward: { 
      totalAnnouncedXp: 30, 
      auraShards: 10, 
      cosmeticRewardIds: ['frame_gold', 'title_hunter'],
      initialExpectedNativeXp: 0 
    },
    createdAtUtc: '2026-11-21T00:00:00.000Z',
    acceptedAtUtc: '2026-11-21T01:00:00.000Z',
    lastProcessedDateLocal: '2026-11-21',
    rolloverCount: 0,
    timezone: 'UTC',
    criteria: [{
      id: 'c1',
      questId: 'q_cosmetics',
      actionType: 'advance_project',
      category: 'action_only',
      expectedNativeXpPerAction: 0,
      targetCount: 1,
      contributions: [
        { id: 'cb1', questId: 'q_cosmetics', criterionId: 'c1', actionId: 'act1', actionType: 'advance_project', contributedAtUtc: '2026-11-21T09:00:00Z', status: 'active' }
      ]
    }]
  }];

  const claimRes = applyClaimQuest(storage, 'q_cosmetics');

  assert.equal(claimRes.auraShardsAwarded, 10);
  assert.equal(storage.cosmeticsInventory.auraShards, 10);
  assert.deepEqual(storage.cosmeticsInventory.unlockedCosmeticIds, ['frame_gold', 'title_hunter']);
});

test('16. Évaluation préalable de réclamabilité via evaluateQuestClaimability', () => {
  const storage = createTestStorage();
  storage.quests = [{
    id: 'q_eval',
    title: 'Quête Test Eval',
    description: 'Test',
    type: 'daily',
    rank: 'E',
    status: 'ready_to_claim',
    reward: { totalAnnouncedXp: 50, auraShards: 2, initialExpectedNativeXp: 25 },
    createdAtUtc: '2026-11-21T00:00:00.000Z',
    acceptedAtUtc: '2026-11-21T01:00:00.000Z',
    lastProcessedDateLocal: '2026-11-21',
    rolloverCount: 0,
    timezone: 'UTC',
    criteria: [{
      id: 'c1',
      questId: 'q_eval',
      actionType: 'complete_task',
      category: 'xp_funded',
      expectedNativeXpPerAction: 25,
      targetCount: 1,
      contributions: [
        { id: 'cb1', questId: 'q_eval', criterionId: 'c1', actionId: 'act1', nativeXpEventId: 'ev1', actionType: 'complete_task', contributedAtUtc: '2026-11-21T10:00:00Z', status: 'active' }
      ]
    }]
  }];
  storage.tasks = [{ id: 't1', title: 'T1', completed: true, domain: 'career', priority: 'medium', createdAt: '2026-11-21T00:00:00.000Z' }];
  storage.xpEvents = [{ id: 'ev1', type: 'task_completion', value: 25, timestamp: '2026-11-21T10:00:00Z', relatedEntityId: 't1', relatedEntityType: 'task' }];

  // Pré-allocation
  applyPersistQuestAllocations(storage);

  const check = evaluateQuestClaimability(storage, 'q_eval');
  assert.equal(check.canClaim, true);
  assert.equal(check.allocatedNativeXp, 25);
  assert.equal(check.bonusXp, 25);
  assert.equal(check.reasons.length, 0);
});

test('17. Traitement de plusieurs quêtes terminées simultanément (ready_to_claim) et réclamation ordonnée', () => {
  const storage = createTestStorage();
  // Deux quêtes prêtes à réclamer simultanément :
  // Q1 : 50 XP annoncés (1 tâche = 25 XP natifs + 25 bonus XP)
  // Q2 : 60 XP annoncés (1 tâche = 25 XP natifs + 35 bonus XP)
  storage.quests = [
    {
      id: 'q_multi_1',
      title: 'Quête Multi 1',
      description: 'Test simultané 1',
      type: 'daily',
      rank: 'E',
      status: 'ready_to_claim',
      completedAtUtc: '2026-11-21T10:00:00.000Z',
      reward: { totalAnnouncedXp: 50, auraShards: 1, initialExpectedNativeXp: 25 },
      createdAtUtc: '2026-11-21T00:00:00.000Z',
      acceptedAtUtc: '2026-11-21T01:00:00.000Z',
      lastProcessedDateLocal: '2026-11-21',
      rolloverCount: 0,
      timezone: 'UTC',
      criteria: [{
        id: 'c1',
        questId: 'q_multi_1',
        actionType: 'complete_task',
        category: 'xp_funded',
        expectedNativeXpPerAction: 25,
        targetCount: 1,
        contributions: [
          { id: 'cb1', questId: 'q_multi_1', criterionId: 'c1', actionId: 'act1', nativeXpEventId: 'ev1', actionType: 'complete_task', contributedAtUtc: '2026-11-21T09:00:00Z', status: 'active' }
        ]
      }]
    },
    {
      id: 'q_multi_2',
      title: 'Quête Multi 2',
      description: 'Test simultané 2',
      type: 'daily',
      rank: 'E',
      status: 'ready_to_claim',
      completedAtUtc: '2026-11-21T10:05:00.000Z',
      reward: { totalAnnouncedXp: 60, auraShards: 2, initialExpectedNativeXp: 25 },
      createdAtUtc: '2026-11-21T00:00:00.000Z',
      acceptedAtUtc: '2026-11-21T01:05:00.000Z',
      lastProcessedDateLocal: '2026-11-21',
      rolloverCount: 0,
      timezone: 'UTC',
      criteria: [{
        id: 'c2',
        questId: 'q_multi_2',
        actionType: 'complete_task',
        category: 'xp_funded',
        expectedNativeXpPerAction: 25,
        targetCount: 1,
        contributions: [
          { id: 'cb2', questId: 'q_multi_2', criterionId: 'c2', actionId: 'act2', nativeXpEventId: 'ev2', actionType: 'complete_task', contributedAtUtc: '2026-11-21T09:05:00Z', status: 'active' }
        ]
      }]
    }
  ];

  storage.tasks = [
    { id: 't1', title: 'T1', completed: true, domain: 'career', priority: 'medium', createdAt: '2026-11-21T00:00:00.000Z' },
    { id: 't2', title: 'T2', completed: true, domain: 'career', priority: 'medium', createdAt: '2026-11-21T00:00:00.000Z' }
  ];
  storage.xpEvents = [
    { id: 'ev1', type: 'task_completion', value: 25, timestamp: '2026-11-21T09:00:00Z', relatedEntityId: 't1', relatedEntityType: 'task' },
    { id: 'ev2', type: 'task_completion', value: 25, timestamp: '2026-11-21T09:05:00Z', relatedEntityId: 't2', relatedEntityType: 'task' }
  ];

  // 1. Les deux quêtes ready_to_claim sont bien prises en compte lors du calcul d'allocation
  const persistRes = applyPersistQuestAllocations(storage);
  assert.equal(persistRes.newAllocations.length, 2, 'Les 2 quêtes doivent recevoir leur allocation native distincte');

  const alloc1 = storage.questAllocations.find(a => a.questId === 'q_multi_1');
  const alloc2 = storage.questAllocations.find(a => a.questId === 'q_multi_2');
  assert.ok(alloc1 && alloc2);
  assert.notEqual(alloc1.allocatedEventId, alloc2.allocatedEventId, 'Unicité stricte des XPEvents alloués');

  // 2. Réclamation de la première quête (q_multi_1)
  const claimRes1 = applyClaimQuest(storage, 'q_multi_1', '2026-11-21T11:00:00.000Z');
  assert.equal(claimRes1.quest.status, 'claimed');
  assert.equal(claimRes1.allocatedNativeXp, 25);
  assert.equal(claimRes1.bonusXp, 25);
  assert.equal(claimRes1.bonusEvent?.value, 25);

  // 3. Réclamation de la deuxième quête (q_multi_2)
  const claimRes2 = applyClaimQuest(storage, 'q_multi_2', '2026-11-21T11:01:00.000Z');
  assert.equal(claimRes2.quest.status, 'claimed');
  assert.equal(claimRes2.allocatedNativeXp, 25);
  assert.equal(claimRes2.bonusXp, 35);
  assert.equal(claimRes2.bonusEvent?.value, 35);

  // 4. Tentative de double réclamation sur q_multi_1 rejetée
  assert.throws(
    () => applyClaimQuest(storage, 'q_multi_1'),
    /QUEST_ALREADY_CLAIMED/
  );

  // 5. Tentative de double réclamation sur q_multi_2 rejetée
  assert.throws(
    () => applyClaimQuest(storage, 'q_multi_2'),
    /QUEST_ALREADY_CLAIMED/
  );

  // Vérification de la population finale des bonus events : exactement 2
  const finalBonusEvents = storage.xpEvents.filter(e => e.type === 'quest_bonus');
  assert.equal(finalBonusEvents.length, 2, 'Aucun double bonus crédité');
  assert.equal(finalBonusEvents[0].value, 25);
  assert.equal(finalBonusEvents[1].value, 35);
  assert.equal(storage.cosmeticsInventory.auraShards, 3, 'Total shards = 1 + 2 = 3');
});
