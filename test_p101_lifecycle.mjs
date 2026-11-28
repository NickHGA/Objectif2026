/**
 * Mission P1-01 (2026-11-28) — Cycle de vie des quêtes : acceptation, refus (A3), transitions, gel de calibration.
 */
import { createServer } from 'vite';
import test, { after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

const viteServer = await createServer({
  server: { middlewareMode: true },
  optimizeDeps: { noDiscovery: true }
});

const lifecycle = await viteServer.ssrLoadModule('./src/app/utils/questLifecycle.ts');
const engine = await viteServer.ssrLoadModule('./src/app/utils/questContributionEngine.ts');
const claim = await viteServer.ssrLoadModule('./src/app/utils/questClaimEngine.ts');
const validation = await viteServer.ssrLoadModule('./src/app/utils/questValidation.ts');
const kuhn = await viteServer.ssrLoadModule('./src/app/utils/kuhnMatching.ts');
const storageTx = await viteServer.ssrLoadModule('./src/app/storage/storageTransaction.ts');
const migration = await viteServer.ssrLoadModule('./src/app/storage/migration.ts');

const {
  QUEST_TRANSITIONS,
  canTransitionQuest,
  assertQuestTransition,
  acceptQuest,
  declineQuest,
  acceptQuestTransaction,
  declineQuestTransaction,
  findQuestsTargetingEntity,
  getUnreachableCriteria
} = lifecycle;
const { applyCompleteHabit } = engine;
const { applyClaimQuest } = claim;
const { validateStorageInvariants, validateQuestCalibration } = validation;
const { validateAllocationInvariants } = kuhn;
const { STORAGE_KEY, recoverOrGetInitialStorage, getLastLoadReport, isStorageValidV3 } = storageTx;
const { createInitialStorage } = migration;

after(async () => {
  await viteServer.close();
});

// localStorage + Web Locks simulés (pour les wrappers transactionnels et le rechargement)
const store = new Map();
globalThis.window = globalThis;
globalThis.localStorage = {
  get length() { return store.size; },
  key(i) { return Array.from(store.keys())[i] ?? null; },
  getItem(k) { return store.has(k) ? store.get(k) : null; },
  setItem(k, v) { store.set(k, String(v)); },
  removeItem(k) { store.delete(k); },
  clear() { store.clear(); }
};
Object.defineProperty(globalThis, 'navigator', {
  value: { locks: { async request(_n, cb) { return await cb(); } } },
  configurable: true,
  writable: true
});
beforeEach(() => store.clear());

const NOW = '2026-11-20T10:00:00.000Z';
const STATUSES = ['proposed', 'active', 'ready_to_claim', 'claimed', 'expired', 'declined'];

function proposal(id, overrides = {}) {
  return {
    id, title: `Quête ${id}`, description: '', type: 'daily', rank: 'E', status: 'proposed',
    criteria: [{
      id: 'c1', category: 'xp_funded', actionType: 'complete_habit',
      constraints: { targetEntityId: 'h1' }, targetCount: 2, contributions: [], unitLabel: 'séance'
    }],
    reward: { totalAnnouncedXp: 40, auraShards: 5 },
    createdAtUtc: '2026-11-20T00:00:00.000Z',
    proposalExpiresAtUtc: '2026-11-20T23:00:00.000Z',
    lastProcessedDateLocal: '2026-11-20', rolloverCount: 0, timezone: 'UTC',
    ...overrides
  };
}

function storageWith(quests) {
  const s = createInitialStorage();
  s.habits = [{ id: 'h1', name: 'Sport', domain: 'sport', frequency: 'daily', objective: 1, unit: 'fois', color: '#fff' }];
  s.habitLogs = [];
  s.tasks = [{ id: 't1', name: 'Tâche', domain: 'tech', completed: false }];
  s.projects = [];
  s.goals = [];
  s.xpEvents = [];
  s.quests = quests;
  s.archivedQuests = [];
  s.questAllocations = [];
  return s;
}

const snap = v => JSON.parse(JSON.stringify(v));

// ------------------------------------------------------------------
// 1. Table de transitions
// ------------------------------------------------------------------

test('P1-01 #1 Table de transitions : exactement les transitions autorisées', () => {
  const allowed = new Set([
    'proposed>active', 'proposed>declined', 'proposed>expired',
    'active>ready_to_claim', 'ready_to_claim>active', 'ready_to_claim>claimed'
  ]);
  for (const from of STATUSES) {
    for (const to of STATUSES) {
      assert.equal(canTransitionQuest(from, to), allowed.has(`${from}>${to}`), `${from} -> ${to}`);
    }
  }
  for (const terminal of ['claimed', 'expired', 'declined']) {
    assert.deepEqual(QUEST_TRANSITIONS[terminal], [], `${terminal} est terminal`);
  }
  assert.throws(() => assertQuestTransition('claimed', 'active'), /INVALID_TRANSITION/);
});

// ------------------------------------------------------------------
// 2. Acceptation
// ------------------------------------------------------------------

test('P1-01 #2 acceptQuest : proposed -> active, calibration et fenêtre figées', () => {
  const s = storageWith([proposal('q1')]);
  acceptQuest(s, 'q1', NOW, 'Europe/Paris');
  const q = s.quests[0];

  assert.equal(q.status, 'active');
  assert.equal(q.acceptedAtUtc, NOW);
  assert.equal(q.windowStartUtc, NOW);
  assert.equal(q.reward.initialExpectedNativeXp, 30); // 2 x 15 XP
  assert.equal(q.timezone, 'Europe/Paris');
  assert.equal(q.lastProcessedDateLocal, '2026-11-20');
  assert.equal(validateStorageInvariants(s).isValid, true);
});

test('P1-01 #3 acceptQuest : double acceptation refusée, stockage inchangé', () => {
  const s = storageWith([proposal('q1')]);
  acceptQuest(s, 'q1', NOW, 'UTC');
  const before = snap(s);
  assert.throws(() => acceptQuest(s, 'q1', '2026-11-20T11:00:00.000Z', 'UTC'), /INVALID_TRANSITION/);
  assert.deepEqual(snap(s), before);
});

test('P1-01 #4 acceptQuest après proposalExpiresAtUtc : refusée, stockage inchangé', () => {
  const s = storageWith([proposal('q1')]);
  const before = snap(s);
  assert.throws(() => acceptQuest(s, 'q1', '2026-11-20T23:00:00.000Z', 'UTC'), /QUEST_PROPOSAL_EXPIRED/);
  assert.deepEqual(snap(s), before);
});

test('P1-01 #5 acceptQuest : récompense sous-calibrée refusée, stockage inchangé', () => {
  const s = storageWith([proposal('q1', { reward: { totalAnnouncedXp: 20, auraShards: 5 } })]);
  const before = snap(s);
  assert.throws(() => acceptQuest(s, 'q1', NOW, 'UTC'), /QUEST_CALIBRATION_INVALID/);
  assert.deepEqual(snap(s), before);
});

test('P1-01 #6 Calibration figée : inchangée si le barème recalculé change après acceptation', () => {
  const s = storageWith([proposal('q1')]);
  acceptQuest(s, 'q1', NOW, 'UTC');
  // Simulation d'un barème plus exigeant : le recalcul donnerait 60 XP attendus > 40 annoncés
  s.quests[0].criteria[0].targetCount = 4;
  const calib = validateQuestCalibration(s.quests[0]);
  assert.equal(calib.isValid, true);
  assert.equal(calib.expectedNativeXp, 30, 'valeur figée à l\'acceptation');
});

test('P1-01 #7 Quête introuvable : erreur explicite', () => {
  const s = storageWith([]);
  assert.throws(() => acceptQuest(s, 'absente', NOW, 'UTC'), /QUEST_NOT_FOUND/);
  assert.throws(() => declineQuest(s, 'absente', NOW), /QUEST_NOT_FOUND/);
});

// ------------------------------------------------------------------
// 3. Refus (A3)
// ------------------------------------------------------------------

test('P1-01 #8 declineQuest : proposed -> declined, rien n\'est attribué, aucun malus', () => {
  const s = storageWith([proposal('q1')]);
  const before = snap({ xp: s.xpEvents, inv: s.cosmeticsInventory, alloc: s.questAllocations });

  declineQuest(s, 'q1', NOW);
  const q = s.quests[0];

  assert.equal(q.status, 'declined');
  assert.equal(q.declinedAtUtc, NOW);
  assert.equal(q.acceptedAtUtc, undefined);
  assert.deepEqual(snap({ xp: s.xpEvents, inv: s.cosmeticsInventory, alloc: s.questAllocations }), before);
  assert.equal(s.quests.length, 1, 'trace conservée');
  assert.equal(validateStorageInvariants(s).isValid, true);
});

test('P1-01 #9 Refus impossible hors de proposed : INVALID_TRANSITION, stockage inchangé', () => {
  const s = storageWith([proposal('q1')]);
  acceptQuest(s, 'q1', NOW, 'UTC');

  const variants = {
    active: q => q,
    ready_to_claim: q => ({ ...q, status: 'ready_to_claim' }),
    claimed: q => ({ ...q, status: 'claimed', claimedAtUtc: NOW }),
    expired: () => ({ ...proposal('q1'), status: 'expired', expiredAtUtc: NOW }),
    declined: () => ({ ...proposal('q1'), status: 'declined', declinedAtUtc: NOW })
  };
  for (const [status, make] of Object.entries(variants)) {
    const t = storageWith([make(snap(s.quests[0]))]);
    const before = snap(t);
    assert.throws(() => declineQuest(t, 'q1', NOW), /INVALID_TRANSITION/, status);
    assert.deepEqual(snap(t), before, status);
  }
});

test('P1-01 #10 Quête declined : aucune contribution, non réclamable, XP et ÉA inchangés', () => {
  const s = storageWith([proposal('q1')]);
  declineQuest(s, 'q1', NOW);

  applyCompleteHabit(s, 'h1', '2026-11-20');
  assert.equal(s.quests[0].criteria[0].contributions.length, 0);
  assert.throws(() => applyClaimQuest(s, 'q1'), /QUEST_NOT_READY/);
  assert.equal(s.xpEvents.length, 1, 'seul l\'XP natif de l\'habitude');
  assert.equal(s.cosmeticsInventory.auraShards, 0);
  assert.equal(validateStorageInvariants(s).isValid, true);
});

test('P1-01 #11 Stockage contenant une quête declined : rechargé sans quarantaine ni mode dégradé', () => {
  const s = storageWith([proposal('q1')]);
  declineQuest(s, 'q1', NOW);
  store.set(STORAGE_KEY, JSON.stringify(s));

  const loaded = recoverOrGetInitialStorage();
  assert.equal(getLastLoadReport().status, 'ok');
  assert.equal(loaded.quests[0].status, 'declined');
  assert.equal(isStorageValidV3(loaded), true);
});

// ------------------------------------------------------------------
// 4. Invariants de declined
// ------------------------------------------------------------------

test('P1-01 #12 Invariants declined : declinedAtUtc requis, ni acceptation, ni contribution, ni allocation', () => {
  const ok = { ...proposal('q1'), status: 'declined', declinedAtUtc: NOW };
  assert.equal(validateStorageInvariants(storageWith([ok])).isValid, true);

  const noDate = { ...ok, declinedAtUtc: undefined };
  assert.equal(validateStorageInvariants(storageWith([noDate])).isValid, false);

  const accepted = { ...ok, acceptedAtUtc: NOW };
  assert.equal(validateStorageInvariants(storageWith([accepted])).isValid, false);

  const withContribution = snap(ok);
  withContribution.criteria[0].contributions.push({
    id: 'cb1', actionId: 'occ_habit_h1_1234', contributedAtUtc: NOW, questId: 'q1', criterionId: 'c1', status: 'revoked'
  });
  assert.equal(validateStorageInvariants(storageWith([withContribution])).isValid, false);

  const s = storageWith([ok]);
  s.xpEvents = [{ id: 'ev1', type: 'habit_completion', value: 15, timestamp: NOW, relatedEntityId: 'h1', relatedEntityType: 'habit' }];
  const res = validateAllocationInvariants(s, [{
    id: 'a1', questId: 'q1', criterionId: 'c1', allocatedEventId: 'ev1', claimedAtUtc: NOW, allocatedXpValue: 15
  }]);
  assert.equal(res.isValid, false);
  assert.ok(res.errors.some(e => e.includes('declined')), res.errors.join(' ; '));
});

// ------------------------------------------------------------------
// 5. Wrappers transactionnels
// ------------------------------------------------------------------

test('P1-01 #13 acceptQuestTransaction / declineQuestTransaction : écriture validée, erreur sans écriture', async () => {
  store.set(STORAGE_KEY, JSON.stringify(storageWith([proposal('q1'), proposal('q2')])));

  let notified = null;
  const ok = await acceptQuestTransaction('q1', next => { notified = next; }, NOW, 'UTC');
  assert.equal(ok.success, true);
  assert.equal(notified.quests.find(q => q.id === 'q1').status, 'active');
  assert.equal(JSON.parse(store.get(STORAGE_KEY)).quests.find(q => q.id === 'q1').status, 'active');

  const declined = await declineQuestTransaction('q2', () => {}, NOW);
  assert.equal(declined.success, true);
  assert.equal(JSON.parse(store.get(STORAGE_KEY)).quests.find(q => q.id === 'q2').status, 'declined');

  const before = store.get(STORAGE_KEY);
  let called = false;
  const ko = await declineQuestTransaction('q1', () => { called = true; }, NOW);
  assert.equal(ko.success, false);
  assert.match(ko.error, /INVALID_TRANSITION/);
  assert.equal(called, false);
  assert.equal(store.get(STORAGE_KEY), before);
});

// ------------------------------------------------------------------
// 6. Entités ciblées supprimées
// ------------------------------------------------------------------

test('P1-01 #14 Suppression d\'une entité ciblée : quêtes concernées détectées, critère signalé inatteignable', () => {
  const s = storageWith([proposal('q1'), proposal('q2', { criteria: [{
    id: 'c1', category: 'xp_funded', actionType: 'complete_task', constraints: { targetEntityId: 't1' },
    targetCount: 1, contributions: [], unitLabel: 'tâche'
  }], reward: { totalAnnouncedXp: 30, auraShards: 1 } })]);
  acceptQuest(s, 'q1', NOW, 'UTC');

  assert.deepEqual(findQuestsTargetingEntity(s, 'h1').map(q => q.id), ['q1']);
  assert.deepEqual(findQuestsTargetingEntity(s, 't1').map(q => q.id), ['q2']);
  assert.deepEqual(findQuestsTargetingEntity(s, 'inconnu'), []);

  s.habits = [];
  assert.deepEqual(getUnreachableCriteria(s, s.quests[0]).map(c => c.id), ['c1']);
  assert.deepEqual(getUnreachableCriteria(s, s.quests[1]), []);
});
