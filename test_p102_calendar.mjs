/**
 * Mission P1-02 (2026-11-28) — Report des quêtes quotidiennes, expiration des propositions, archivage.
 * Règles : report à l'identique (même id, progression, récompense, critères, contributions) ;
 * propositions quotidiennes expirées à minuit local ; quêtes principales jamais expirées ;
 * ready_to_claim réclamable sans limite (A9) ; archivage à +30 x 24 h des claimed, expired, declined (A8) ;
 * traitement idempotent, valable au prochain chargement.
 */
import { createServer } from 'vite';
import test, { after } from 'node:test';
import assert from 'node:assert/strict';

const viteServer = await createServer({
  server: { middlewareMode: true },
  optimizeDeps: { noDiscovery: true }
});

const calendar = await viteServer.ssrLoadModule('./src/app/utils/questCalendar.ts');
const claim = await viteServer.ssrLoadModule('./src/app/utils/questClaimEngine.ts');
const validation = await viteServer.ssrLoadModule('./src/app/utils/questValidation.ts');
const kuhn = await viteServer.ssrLoadModule('./src/app/utils/kuhnMatching.ts');
const storageTx = await viteServer.ssrLoadModule('./src/app/storage/storageTransaction.ts');
const migration = await viteServer.ssrLoadModule('./src/app/storage/migration.ts');

const { processQuestCalendar, msUntilNextLocalMidnight, ARCHIVE_DELAY_MS } = calendar;
const { applyClaimQuest, evaluateQuestClaimability } = claim;
const { validateStorageInvariants } = validation;
const { validateAllocationInvariants } = kuhn;
const { isStorageValidV3 } = storageTx;
const { createInitialStorage } = migration;

after(async () => {
  await viteServer.close();
});

const snap = v => JSON.parse(JSON.stringify(v));
const DAY_MS = 24 * 60 * 60 * 1000;

function storageWith(quests, extra = {}) {
  const s = createInitialStorage();
  s.habits = [{ id: 'h1', name: 'Sport', domain: 'sport', frequency: 'daily', objective: 1, unit: 'fois', color: '#fff' }];
  s.habitLogs = [];
  s.tasks = [];
  s.projects = [];
  s.goals = [];
  s.xpEvents = extra.xpEvents || [];
  s.quests = quests;
  s.archivedQuests = [];
  s.questAllocations = extra.questAllocations || [];
  return s;
}

function quest(id, overrides = {}) {
  return {
    id, title: `Quête ${id}`, description: '', type: 'daily', rank: 'E', status: 'active',
    criteria: [{
      id: 'c1', category: 'xp_funded', actionType: 'complete_habit',
      constraints: { targetEntityId: 'h1' }, targetCount: 2, contributions: [], unitLabel: 'séance'
    }],
    reward: { totalAnnouncedXp: 40, auraShards: 5, initialExpectedNativeXp: 30 },
    createdAtUtc: '2026-11-19T08:00:00.000Z',
    acceptedAtUtc: '2026-11-19T09:00:00.000Z', windowStartUtc: '2026-11-19T09:00:00.000Z',
    lastProcessedDateLocal: '2026-11-19', rolloverCount: 0, timezone: 'UTC',
    ...overrides
  };
}

function assertHealthy(s) {
  const inv = validateStorageInvariants(s);
  assert.equal(inv.isValid, true, inv.errors.join(' ; '));
  const alloc = validateAllocationInvariants(s, []);
  assert.equal(alloc.isValid, true, alloc.errors.join(' ; '));
  assert.equal(isStorageValidV3(snap(s)), true);
}

// ------------------------------------------------------------------
// 1. Report des quotidiennes acceptées
// ------------------------------------------------------------------

test('P1-02 #1 App fermée 3 jours : quotidienne active reportée à l\'identique, sans duplication', () => {
  const q = quest('d1');
  q.criteria[0].contributions.push({
    id: 'cb1', actionId: 'occ_habit_h1_aaaa', nativeXpEventId: 'ev1', contributedAtUtc: '2026-11-19T10:00:00.000Z',
    questId: 'd1', criterionId: 'c1', status: 'active'
  });
  const s = storageWith([q], {
    xpEvents: [{ id: 'ev1', type: 'habit_completion', value: 15, timestamp: '2026-11-19T10:00:00.000Z', relatedEntityId: 'h1', relatedEntityType: 'habit' }]
  });
  const before = snap(s.quests[0]);

  const report = processQuestCalendar(s, '2026-11-22T08:00:00.000Z', 'UTC');

  assert.equal(s.quests.length, 1, 'aucune duplication');
  const after = s.quests[0];
  assert.equal(after.id, 'd1');
  assert.equal(after.status, 'active');
  assert.equal(after.rolloverCount, 3);
  assert.equal(after.lastProcessedDateLocal, '2026-11-22');
  assert.deepEqual(after.criteria, before.criteria, 'critères et contributions intacts');
  assert.deepEqual(after.reward, before.reward, 'récompense intacte');
  assert.deepEqual(report.carried, ['d1']);
  assertHealthy(s);
});

test('P1-02 #2 Idempotence : deux passes au même instant -> la seconde ne change rien', () => {
  const s = storageWith([quest('d1'), quest('p1', { status: 'proposed', acceptedAtUtc: undefined, windowStartUtc: undefined, proposalExpiresAtUtc: '2026-11-20T00:00:00.000Z', reward: { totalAnnouncedXp: 40, auraShards: 5 } })]);
  processQuestCalendar(s, '2026-11-22T08:00:00.000Z', 'UTC');
  const afterFirst = snap(s);
  const second = processQuestCalendar(s, '2026-11-22T08:00:00.000Z', 'UTC');
  assert.equal(second.changes, 0);
  assert.deepEqual(snap(s), afterFirst);
});

test('P1-02 #3 Horloge reculée : aucune modification', () => {
  const s = storageWith([quest('d1', { lastProcessedDateLocal: '2026-11-25' })]);
  const before = snap(s);
  const report = processQuestCalendar(s, '2026-11-20T08:00:00.000Z', 'UTC');
  assert.equal(report.changes, 0);
  assert.deepEqual(snap(s), before);
});

test('P1-02 #4 Passage à l\'heure d\'été (Europe/Paris) : jours calendaires, pas 24 h', () => {
  const s = storageWith([quest('d1', { lastProcessedDateLocal: '2026-03-28', timezone: 'Europe/Paris' })]);
  // 2026-03-30 00:30 à Paris (CEST) = 2026-03-29T22:30Z
  processQuestCalendar(s, '2026-03-29T22:30:00.000Z', 'Europe/Paris');
  assert.equal(s.quests[0].rolloverCount, 2);
  assert.equal(s.quests[0].lastProcessedDateLocal, '2026-03-30');
});

test('P1-02 #5 Le jour local du joueur fait foi : 23:30 UTC = lendemain à Paris', () => {
  const s = storageWith([quest('d1', { lastProcessedDateLocal: '2026-11-19' })]);
  processQuestCalendar(s, '2026-11-19T23:30:00.000Z', 'Europe/Paris'); // 00:30 le 20 à Paris
  assert.equal(s.quests[0].rolloverCount, 1);
  const t = storageWith([quest('d1', { lastProcessedDateLocal: '2026-11-19' })]);
  processQuestCalendar(t, '2026-11-19T23:30:00.000Z', 'America/Los_Angeles'); // 15:30 le 19 à LA
  assert.equal(t.quests[0].rolloverCount, 0);
});

// ------------------------------------------------------------------
// 2. Expiration des propositions
// ------------------------------------------------------------------

test('P1-02 #6 Proposition quotidienne : expire à proposalExpiresAtUtc, pas avant', () => {
  const proposed = () => quest('p1', {
    status: 'proposed', acceptedAtUtc: undefined, windowStartUtc: undefined,
    reward: { totalAnnouncedXp: 40, auraShards: 5 },
    proposalExpiresAtUtc: '2026-11-19T23:00:00.000Z' // minuit à Paris
  });

  const s = storageWith([proposed()]);
  processQuestCalendar(s, '2026-11-19T22:59:59.999Z', 'Europe/Paris');
  assert.equal(s.quests[0].status, 'proposed');

  const t = storageWith([proposed()]);
  const report = processQuestCalendar(t, '2026-11-21T10:00:00.000Z', 'Europe/Paris'); // app rouverte 2 jours plus tard
  assert.equal(t.quests[0].status, 'expired');
  assert.equal(t.quests[0].expiredAtUtc, '2026-11-19T23:00:00.000Z', 'expirée à minuit local, pas à la réouverture');
  assert.deepEqual(report.expired, ['p1']);
  assertHealthy(t);
});

test('P1-02 #7 Proposition quotidienne sans échéance enregistrée : expire après son jour local de création', () => {
  const p = quest('p1', {
    status: 'proposed', acceptedAtUtc: undefined, windowStartUtc: undefined,
    reward: { totalAnnouncedXp: 40, auraShards: 5 }, createdAtUtc: '2026-11-19T08:00:00.000Z'
  });
  const s = storageWith([p]);
  processQuestCalendar(s, '2026-11-19T20:00:00.000Z', 'UTC');
  assert.equal(s.quests[0].status, 'proposed', 'même jour : encore valable');
  processQuestCalendar(s, '2026-11-20T00:00:01.000Z', 'UTC');
  assert.equal(s.quests[0].status, 'expired');
  assert.equal(s.quests[0].expiredAtUtc, '2026-11-20T00:00:01.000Z');
});

test('P1-02 #8 Quêtes principales : jamais expirées ni reportées, même après 100 jours', () => {
  const s = storageWith([
    quest('m1', { type: 'main' }),
    quest('m2', { type: 'main', status: 'proposed', acceptedAtUtc: undefined, windowStartUtc: undefined, reward: { totalAnnouncedXp: 40, auraShards: 5 } })
  ]);
  const before = snap(s);
  const report = processQuestCalendar(s, '2027-03-01T08:00:00.000Z', 'UTC');
  assert.equal(report.changes, 0);
  assert.deepEqual(snap(s), before);
});

// ------------------------------------------------------------------
// 3. ready_to_claim (A9)
// ------------------------------------------------------------------

test('P1-02 #9 Quotidienne ready_to_claim : ni reportée ni expirée après 60 jours, toujours réclamable (A9)', () => {
  const q = quest('r1', { status: 'ready_to_claim', completedAtUtc: '2026-11-19T12:00:00.000Z' });
  q.criteria[0].targetCount = 1;
  q.reward = { totalAnnouncedXp: 25, auraShards: 5, initialExpectedNativeXp: 15 };
  q.criteria[0].contributions.push({
    id: 'cb1', actionId: 'occ_habit_h1_bbbb', nativeXpEventId: 'ev1', contributedAtUtc: '2026-11-19T10:00:00.000Z',
    questId: 'r1', criterionId: 'c1', status: 'active'
  });
  const s = storageWith([q], {
    xpEvents: [{ id: 'ev1', type: 'habit_completion', value: 15, timestamp: '2026-11-19T10:00:00.000Z', relatedEntityId: 'h1', relatedEntityType: 'habit' }]
  });

  processQuestCalendar(s, '2027-01-18T08:00:00.000Z', 'UTC');
  assert.equal(s.quests[0].status, 'ready_to_claim');
  assert.equal(s.quests[0].rolloverCount, 0);
  assertHealthy(s);

  const res = applyClaimQuest(s, 'r1', '2027-01-18T08:00:00.000Z');
  assert.equal(res.quest.status, 'claimed');
  assert.equal(res.bonusXp, 10);
});

// ------------------------------------------------------------------
// 4. Archivage (30 x 24 h)
// ------------------------------------------------------------------

test('P1-02 #10 Archivage d\'une quête réclamée : 30 j - 1 ms non, 30 j exacts oui ; allocations intactes', () => {
  assert.equal(ARCHIVE_DELAY_MS, 30 * DAY_MS);
  const claimedAt = '2026-11-01T10:00:00.000Z';
  const make = () => {
    const q = quest('c1q', { status: 'claimed', claimedAtUtc: claimedAt, completedAtUtc: claimedAt });
    q.criteria[0].targetCount = 1;
    q.reward = { totalAnnouncedXp: 25, auraShards: 5, initialExpectedNativeXp: 15 };
    q.criteria[0].contributions.push({
      id: 'cb1', actionId: 'occ_habit_h1_cccc', nativeXpEventId: 'ev1', contributedAtUtc: '2026-11-01T09:00:00.000Z',
      questId: 'c1q', criterionId: 'c1', status: 'active'
    });
    return storageWith([q], {
      xpEvents: [{ id: 'ev1', type: 'habit_completion', value: 15, timestamp: '2026-11-01T09:00:00.000Z', relatedEntityId: 'h1', relatedEntityType: 'habit' }],
      questAllocations: [{ id: 'a1', questId: 'c1q', criterionId: 'c1', allocatedEventId: 'ev1', claimedAtUtc: claimedAt, allocatedXpValue: 15, contributionId: 'cb1', actionId: 'occ_habit_h1_cccc' }]
    });
  };
  const limit = Date.parse(claimedAt) + 30 * DAY_MS;

  const early = make();
  processQuestCalendar(early, new Date(limit - 1).toISOString(), 'UTC');
  assert.equal(early.quests.length, 1);
  assert.equal(early.archivedQuests.length, 0);

  const due = make();
  const allocBefore = snap(due.questAllocations);
  const questBefore = snap(due.quests[0]);
  const report = processQuestCalendar(due, new Date(limit).toISOString(), 'UTC');
  assert.equal(due.quests.length, 0);
  assert.deepEqual(due.archivedQuests, [questBefore], 'archivée à l\'identique');
  assert.deepEqual(due.questAllocations, allocBefore, 'allocations historiques intactes');
  assert.deepEqual(report.archived, ['c1q']);
  assert.match(evaluateQuestClaimability(due, 'c1q').reasons.join(' '), /archivée/);
  assertHealthy(due);
});

test('P1-02 #11 Archivage des expirées et refusées à +30 j (A8) ; actives jamais archivées', () => {
  const base = { acceptedAtUtc: undefined, windowStartUtc: undefined, reward: { totalAnnouncedXp: 40, auraShards: 5 } };
  const s = storageWith([
    quest('e1', { ...base, status: 'expired', expiredAtUtc: '2026-10-01T00:00:00.000Z' }),
    quest('x1', { ...base, status: 'declined', declinedAtUtc: '2026-10-01T00:00:00.000Z' }),
    quest('x2', { ...base, status: 'declined', declinedAtUtc: '2026-11-15T00:00:00.000Z' }),
    quest('m1', { type: 'main', acceptedAtUtc: '2026-01-01T00:00:00.000Z', windowStartUtc: '2026-01-01T00:00:00.000Z' })
  ]);
  const report = processQuestCalendar(s, '2026-11-20T00:00:00.000Z', 'UTC');
  assert.deepEqual(report.archived.sort(), ['e1', 'x1']);
  assert.deepEqual(s.quests.map(q => q.id).sort(), ['m1', 'x2']);
  assert.deepEqual(s.archivedQuests.map(q => q.id).sort(), ['e1', 'x1']);
  assertHealthy(s);
});

test('P1-02 #12 Expiration puis archivage : une proposition expirée il y a plus de 30 jours est archivée dans la même passe', () => {
  const p = quest('p1', {
    status: 'proposed', acceptedAtUtc: undefined, windowStartUtc: undefined,
    reward: { totalAnnouncedXp: 40, auraShards: 5 }, proposalExpiresAtUtc: '2026-09-01T00:00:00.000Z'
  });
  const s = storageWith([p]);
  processQuestCalendar(s, '2026-11-20T00:00:00.000Z', 'UTC');
  assert.equal(s.quests.length, 0);
  assert.equal(s.archivedQuests[0].status, 'expired');
  assert.equal(s.archivedQuests[0].expiredAtUtc, '2026-09-01T00:00:00.000Z');
  assertHealthy(s);
});

// ------------------------------------------------------------------
// 5. Déclencheur de minuit (le timer ne fait que déclencher le même traitement)
// ------------------------------------------------------------------

test('P1-02 #13 msUntilNextLocalMidnight : minuit local réel, y compris les jours de changement d\'heure', () => {
  const previous = process.env.TZ;
  process.env.TZ = 'Europe/Paris';
  try {
    // 2026-03-28 23:30 Paris (CET) -> minuit du 29 = 23:00Z : 30 min
    assert.equal(msUntilNextLocalMidnight(new Date('2026-03-28T22:30:00.000Z')), 30 * 60 * 1000);
    // 2026-03-29 12:00 Paris (CEST, journée de 23 h) -> minuit du 30 = 2026-03-29T22:00Z : 12 h
    assert.equal(msUntilNextLocalMidnight(new Date('2026-03-29T10:00:00.000Z')), 12 * 60 * 60 * 1000);
    // 2026-10-25 12:00 Paris (CET après retour à l'heure d'hiver) -> minuit du 26 = 2026-10-25T23:00Z : 12 h
    assert.equal(msUntilNextLocalMidnight(new Date('2026-10-25T11:00:00.000Z')), 12 * 60 * 60 * 1000);
  } finally {
    process.env.TZ = previous;
  }
});
