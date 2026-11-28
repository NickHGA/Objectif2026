/**
 * Mission P0-02 (2026-11-28) — Une récompense par occurrence, décochage sûr.
 * Décisions : A1 (XP jamais retiré, une récompense par occurrence), A1-b (le recochage n'est pas une
 * nouvelle action : date réelle = première validation, fenêtre d'éligibilité respectée),
 * A1-c (décocher après réclamation : quête scellée intacte + avertissement).
 * Défauts : D1 (allocations orphelines bloquant le moteur), D2 (révocation dans une quête claimed).
 */
import { createServer } from 'vite';
import test, { after, afterEach } from 'node:test';
import assert from 'node:assert/strict';

const viteServer = await createServer({
  server: { middlewareMode: true },
  optimizeDeps: { noDiscovery: true }
});

const engine = await viteServer.ssrLoadModule('./src/app/utils/questContributionEngine.ts');
const claim = await viteServer.ssrLoadModule('./src/app/utils/questClaimEngine.ts');
const kuhn = await viteServer.ssrLoadModule('./src/app/utils/kuhnMatching.ts');
const validation = await viteServer.ssrLoadModule('./src/app/utils/questValidation.ts');
const storageTx = await viteServer.ssrLoadModule('./src/app/storage/storageTransaction.ts');
const migration = await viteServer.ssrLoadModule('./src/app/storage/migration.ts');

const {
  applyCompleteHabit,
  applyUncompleteHabit,
  applyCompleteTask,
  applyUncompleteTask,
  applyAdvanceProject
} = engine;
const { applyPersistQuestAllocations, applyClaimQuest } = claim;
const { validateAllocationInvariants } = kuhn;
const { validateStorageInvariants } = validation;
const { isStorageValidV3 } = storageTx;
const { createInitialStorage } = migration;

after(async () => {
  await viteServer.close();
});

// ------------------------------------------------------------------
// Horloge simulée (le moteur lit new Date())
// ------------------------------------------------------------------
const RealDate = Date;
let fakeNow = null;
globalThis.Date = class extends RealDate {
  constructor(...args) { super(...(args.length ? args : [fakeNow ?? RealDate.now()])); }
  static now() { return fakeNow ?? RealDate.now(); }
};
const at = iso => { fakeNow = RealDate.parse(iso); };
afterEach(() => { fakeNow = null; });

// ------------------------------------------------------------------
// Fixtures
// ------------------------------------------------------------------
const DAY = '2026-11-20';

function baseStorage() {
  const s = createInitialStorage();
  s.goals = [];
  s.habits = [{ id: 'h1', name: 'Sport', domain: 'sport', frequency: 'daily', objective: 1, unit: 'fois', color: '#fff' }];
  s.habitLogs = [];
  s.tasks = [{ id: 't1', name: 'Rapport', domain: 'tech', completed: false }];
  s.projects = [{
    id: 'p1', name: 'Projet', description: '', domain: 'tech', status: 'active', technologies: [], objectives: [],
    tasks: [], progression: 0, startDate: '2026-11-01', createdAt: '2026-11-01T00:00:00.000Z'
  }];
  s.journalEntries = [];
  s.xpEvents = [];
  s.quests = [];
  s.archivedQuests = [];
  s.questAllocations = [];
  return s;
}

function habitQuest(id, { targetCount = 1, acceptedAtUtc = '2026-11-20T00:00:00.000Z', windowEndUtc, xp } = {}) {
  return {
    id, title: `Quête ${id}`, description: '', type: 'daily', rank: 'E', status: 'active',
    criteria: [{
      id: 'c1', category: 'xp_funded', actionType: 'complete_habit',
      constraints: { targetEntityId: 'h1' }, targetCount, contributions: [], unitLabel: 'séance'
    }],
    reward: { totalAnnouncedXp: xp ?? 15 * targetCount + 10, auraShards: 5, initialExpectedNativeXp: 15 * targetCount },
    createdAtUtc: '2026-11-19T00:00:00.000Z', acceptedAtUtc, windowStartUtc: acceptedAtUtc,
    ...(windowEndUtc ? { windowEndUtc } : {}),
    lastProcessedDateLocal: DAY, rolloverCount: 0, timezone: 'UTC'
  };
}

function projectQuest(id) {
  return {
    id, title: `Quête ${id}`, description: '', type: 'main', rank: 'E', status: 'active',
    criteria: [{
      id: 'c1', category: 'action_only', actionType: 'advance_project',
      constraints: { targetEntityId: 'p1' }, targetCount: 1, contributions: [], unitLabel: 'étape'
    }],
    reward: { totalAnnouncedXp: 20, auraShards: 3, initialExpectedNativeXp: 0 },
    createdAtUtc: '2026-11-19T00:00:00.000Z', acceptedAtUtc: '2026-11-20T00:00:00.000Z',
    windowStartUtc: '2026-11-20T00:00:00.000Z',
    lastProcessedDateLocal: DAY, rolloverCount: 0, timezone: 'UTC'
  };
}

const totalXp = s => s.xpEvents.reduce((n, e) => n + e.value, 0);
const contributionsOf = (s, questId) =>
  [...s.quests, ...s.archivedQuests].find(q => q.id === questId).criteria.flatMap(c => c.contributions);
const snapshot = v => JSON.parse(JSON.stringify(v));

function assertHealthy(s) {
  const inv = validateStorageInvariants(s);
  assert.equal(inv.isValid, true, inv.errors.join(' ; '));
  const alloc = validateAllocationInvariants(s, []);
  assert.equal(alloc.isValid, true, alloc.errors.join(' ; '));
  assert.equal(isStorageValidV3(JSON.parse(JSON.stringify(s))), true);
}

// ------------------------------------------------------------------
// 1-3. Une récompense par occurrence
// ------------------------------------------------------------------

test('P0-02 #1 Habitude : cocher/décocher/recocher x10 le même jour -> un seul XPEvent de 15 XP', () => {
  const s = baseStorage();
  at('2026-11-20T10:00:00.000Z');
  for (let i = 0; i < 10; i++) {
    applyCompleteHabit(s, 'h1', DAY);
    applyUncompleteHabit(s, 'h1', DAY);
  }
  applyCompleteHabit(s, 'h1', DAY);

  assert.equal(s.xpEvents.length, 1);
  assert.equal(totalXp(s), 15);
  assert.equal(s.xpEvents[0].occurrenceKey, `habit:h1:${DAY}`);
  const log = s.habitLogs.find(l => l.habitId === 'h1' && l.date === DAY);
  assert.equal(log.completed, true);
  assertHealthy(s);
});

test('P0-02 #2 Habitude : un nouveau jour local -> un nouvel XPEvent', () => {
  const s = baseStorage();
  at('2026-11-20T10:00:00.000Z');
  applyCompleteHabit(s, 'h1', '2026-11-20');
  at('2026-11-21T10:00:00.000Z');
  applyCompleteHabit(s, 'h1', '2026-11-21');

  assert.equal(s.xpEvents.length, 2);
  assert.deepEqual(s.xpEvents.map(e => e.occurrenceKey).sort(), ['habit:h1:2026-11-20', 'habit:h1:2026-11-21']);
  assertHealthy(s);
});

test('P0-02 #3 Tâche : cocher/décocher/recocher x10 -> un seul XPEvent de 25 XP', () => {
  const s = baseStorage();
  at('2026-11-20T10:00:00.000Z');
  for (let i = 0; i < 10; i++) {
    applyCompleteTask(s, 't1');
    applyUncompleteTask(s, 't1');
  }
  applyCompleteTask(s, 't1');

  assert.equal(s.xpEvents.length, 1);
  assert.equal(totalXp(s), 25);
  assert.equal(s.xpEvents[0].occurrenceKey, 'task:t1');
  assert.equal(s.tasks[0].completed, true);
  assertHealthy(s);
});

// ------------------------------------------------------------------
// 4. D1 : le décochage ne bloque plus le moteur d'allocation
// ------------------------------------------------------------------

test('P0-02 #4 D1 : décocher libère l\'allocation provisoire ; allocation et réclamation d\'une autre quête réussissent', () => {
  const s = baseStorage();
  s.quests = [habitQuest('q_habit', { targetCount: 2 }), projectQuest('q_project')];

  at('2026-11-20T10:00:00.000Z');
  applyCompleteHabit(s, 'h1', DAY);
  applyPersistQuestAllocations(s);
  assert.equal(s.questAllocations.length, 1, 'allocation provisoire persistée');

  at('2026-11-20T11:00:00.000Z');
  const res = applyUncompleteHabit(s, 'h1', DAY);
  assert.equal(s.questAllocations.length, 0, 'allocation libérée');
  assert.equal(res.releasedAllocations.length, 1);
  assertHealthy(s);

  // Le moteur n'est plus bloqué
  assert.doesNotThrow(() => applyPersistQuestAllocations(s));
  applyAdvanceProject(s, 'p1', 50);
  assert.equal(s.quests.find(q => q.id === 'q_project').status, 'ready_to_claim');
  const claimed = applyClaimQuest(s, 'q_project');
  assert.equal(claimed.quest.status, 'claimed');
  assertHealthy(s);
});

// ------------------------------------------------------------------
// 5-7. D2 / A1-c : l'historique scellé est intouchable
// ------------------------------------------------------------------

function claimedHabitQuestStorage() {
  const s = baseStorage();
  s.quests = [habitQuest('q_sealed')];
  at('2026-11-20T10:00:00.000Z');
  applyCompleteHabit(s, 'h1', DAY);
  applyPersistQuestAllocations(s);
  at('2026-11-20T10:05:00.000Z');
  applyClaimQuest(s, 'q_sealed');
  assert.equal(s.quests[0].status, 'claimed');
  return s;
}

function sealedSnapshot(s, questId) {
  return snapshot({
    quest: [...s.quests, ...s.archivedQuests].find(q => q.id === questId),
    allocations: s.questAllocations.filter(a => a.questId === questId),
    xpEvents: s.xpEvents,
    cosmetics: s.cosmeticsInventory
  });
}

function mutateOccurrenceRepeatedly(s) {
  at('2026-11-20T12:00:00.000Z');
  const r1 = applyUncompleteHabit(s, 'h1', DAY);
  at('2026-11-20T13:00:00.000Z');
  applyCompleteHabit(s, 'h1', DAY);
  at('2026-11-20T14:00:00.000Z');
  const r2 = applyUncompleteHabit(s, 'h1', DAY);
  // Suppression de l'habitude, comme App.handleDeleteHabit
  s.habits = s.habits.filter(h => h.id !== 'h1');
  s.habitLogs = s.habitLogs.filter(l => l.habitId !== 'h1');
  return [r1, r2];
}

test('P0-02 #5 D2/A1-c : décocher, recocher, supprimer -> quête claimed, contributions, allocations, XP, ÉA identiques ; avertissement', () => {
  const s = claimedHabitQuestStorage();
  const before = sealedSnapshot(s, 'q_sealed');

  const [r1, r2] = mutateOccurrenceRepeatedly(s);

  assert.deepEqual(sealedSnapshot(s, 'q_sealed'), before);
  assert.deepEqual(r1.sealedQuestIds, ['q_sealed']);
  assert.deepEqual(r2.sealedQuestIds, ['q_sealed']);
  assertHealthy(s);
});

test('P0-02 #6 A1-c : même garantie quand la quête réclamée est dans archivedQuests', () => {
  const s = claimedHabitQuestStorage();
  s.archivedQuests = [s.quests[0]];
  s.quests = [];
  const before = sealedSnapshot(s, 'q_sealed');

  const [r1] = mutateOccurrenceRepeatedly(s);

  assert.deepEqual(sealedSnapshot(s, 'q_sealed'), before);
  assert.deepEqual(r1.sealedQuestIds, ['q_sealed']);
  assertHealthy(s);
});

test('P0-02 #7 Occurrence partagée : quête claimed Q1 intacte, seule la quête active Q2 change', () => {
  const s = baseStorage();
  s.quests = [habitQuest('q1'), habitQuest('q2', { targetCount: 2 })];
  at('2026-11-20T10:00:00.000Z');
  applyCompleteHabit(s, 'h1', DAY);
  applyPersistQuestAllocations(s);
  applyClaimQuest(s, 'q1');
  assert.equal(contributionsOf(s, 'q2').length, 1);
  const q1Before = sealedSnapshot(s, 'q1');
  const allocBefore = snapshot(s.questAllocations);

  at('2026-11-20T11:00:00.000Z');
  const res = applyUncompleteHabit(s, 'h1', DAY);

  assert.deepEqual(sealedSnapshot(s, 'q1'), q1Before);
  assert.deepEqual(s.questAllocations, allocBefore, 'l\'XPEvent était alloué à Q1 : allocations inchangées');
  assert.equal(contributionsOf(s, 'q2')[0].status, 'revoked');
  assert.deepEqual(res.sealedQuestIds, ['q1']);
  assertHealthy(s);
});

// ------------------------------------------------------------------
// 8-10. A1-b : la réactivation ne contourne jamais la fenêtre d'éligibilité
// ------------------------------------------------------------------

test('P0-02 #8 A1-b : validée à 8 h, quête acceptée à 9 h, décochée à 10 h, recochée à 11 h -> ne compte pas', () => {
  const s = baseStorage();
  s.quests = [habitQuest('q_late', { acceptedAtUtc: '2026-11-20T09:00:00.000Z' })];

  at('2026-11-20T08:00:00.000Z');
  applyCompleteHabit(s, 'h1', DAY);
  at('2026-11-20T10:00:00.000Z');
  applyUncompleteHabit(s, 'h1', DAY);
  at('2026-11-20T11:00:00.000Z');
  applyCompleteHabit(s, 'h1', DAY);
  applyPersistQuestAllocations(s);

  assert.equal(contributionsOf(s, 'q_late').length, 0);
  assert.equal(s.questAllocations.length, 0);
  assert.equal(s.quests[0].status, 'active');
  assert.equal(s.xpEvents.length, 1);
  assertHealthy(s);
});

test('P0-02 #9 A1-b : validée après acceptation, décochée puis recochée -> même contribution réactivée', () => {
  const s = baseStorage();
  s.quests = [habitQuest('q_ok', { acceptedAtUtc: '2026-11-20T09:00:00.000Z' })];

  at('2026-11-20T10:00:00.000Z');
  applyCompleteHabit(s, 'h1', DAY);
  const [original] = snapshot(contributionsOf(s, 'q_ok'));
  assert.equal(s.quests[0].status, 'ready_to_claim');

  at('2026-11-20T10:30:00.000Z');
  applyUncompleteHabit(s, 'h1', DAY);
  assert.equal(contributionsOf(s, 'q_ok')[0].status, 'revoked');
  assert.equal(s.quests[0].status, 'active');

  at('2026-11-20T11:00:00.000Z');
  applyCompleteHabit(s, 'h1', DAY);
  const contribs = contributionsOf(s, 'q_ok');
  assert.equal(contribs.length, 1, 'aucun doublon');
  assert.equal(contribs[0].id, original.id);
  assert.equal(contribs[0].actionId, original.actionId);
  assert.equal(contribs[0].contributedAtUtc, original.contributedAtUtc);
  assert.equal(contribs[0].nativeXpEventId, original.nativeXpEventId);
  assert.equal(contribs[0].status, 'active');
  assert.equal(s.quests[0].status, 'ready_to_claim');
  assertHealthy(s);
});

test('P0-02 #10 A1-b : fenêtre close au recochage mais occurrence d\'origine dans la fenêtre -> réactivation autorisée', () => {
  const s = baseStorage();
  s.quests = [habitQuest('q_win', { acceptedAtUtc: '2026-11-20T09:00:00.000Z', windowEndUtc: '2026-11-20T10:15:00.000Z' })];

  at('2026-11-20T10:00:00.000Z');
  applyCompleteHabit(s, 'h1', DAY);
  at('2026-11-20T10:30:00.000Z');
  applyUncompleteHabit(s, 'h1', DAY);
  at('2026-11-20T11:00:00.000Z');
  applyCompleteHabit(s, 'h1', DAY);

  const contribs = contributionsOf(s, 'q_win');
  assert.equal(contribs.length, 1);
  assert.equal(contribs[0].status, 'active');
  assertHealthy(s);
});

// ------------------------------------------------------------------
// 11. Données anciennes
// ------------------------------------------------------------------

test('P0-02 #11 Données anciennes : XPEvents sans occurrenceKey, lastActionId effacés, cycles déjà farmés', () => {
  const s = baseStorage();
  // Habitude farmée 3 fois le même jour avec l'ancien code, actuellement décochée
  s.xpEvents = [
    { id: 'old1', type: 'habit_completion', value: 15, timestamp: '2026-11-20T08:00:00.000Z', relatedEntityId: 'h1', relatedEntityType: 'habit' },
    { id: 'old2', type: 'habit_completion', value: 15, timestamp: '2026-11-20T08:01:00.000Z', relatedEntityId: 'h1', relatedEntityType: 'habit' },
    { id: 'old3', type: 'habit_completion', value: 15, timestamp: '2026-11-20T08:02:00.000Z', relatedEntityId: 'h1', relatedEntityType: 'habit' },
    { id: 'oldT', type: 'task_completion', value: 25, timestamp: '2026-11-19T08:00:00.000Z', relatedEntityId: 't1', relatedEntityType: 'task' }
  ];
  s.habitLogs = [{ id: 'log1', habitId: 'h1', date: DAY, completed: false }];
  const xpBefore = totalXp(s);
  assert.equal(isStorageValidV3(JSON.parse(JSON.stringify(s))), true, 'chargement sans quarantaine');

  at('2026-11-20T12:00:00.000Z');
  applyCompleteHabit(s, 'h1', DAY);
  applyCompleteTask(s, 't1');

  assert.equal(s.xpEvents.length, 4, 'aucun XP ajouté');
  assert.equal(totalXp(s), xpBefore, 'aucun XP retiré ni ajouté');
  assert.deepEqual(s.xpEvents.map(e => e.id), ['old1', 'old2', 'old3', 'oldT'], 'XPEvents existants intacts');
  assert.equal(s.habitLogs[0].completed, true);
  assert.ok(s.habitLogs[0].lastActionId, 'occurrence identifiée');
  assertHealthy(s);
});

test('P0-02 #12 Un XPEvent existant n\'est jamais modifié par décochage ou recochage', () => {
  const s = baseStorage();
  at('2026-11-20T10:00:00.000Z');
  applyCompleteHabit(s, 'h1', DAY);
  applyCompleteTask(s, 't1');
  const eventsBefore = snapshot(s.xpEvents);
  at('2026-11-20T11:00:00.000Z');
  applyUncompleteHabit(s, 'h1', DAY);
  applyUncompleteTask(s, 't1');
  applyCompleteHabit(s, 'h1', DAY);
  applyCompleteTask(s, 't1');
  assert.deepEqual(s.xpEvents, eventsBefore);
});
