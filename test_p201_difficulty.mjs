/**
 * Mission P2-01 (2026-12-01) — Difficulté adaptative des quêtes.
 * Règles validées : niveaux E-B ; initial = rang du chasseur plafonné à B ; fenêtre 14 jours ;
 * minimum 4 quêtes résolues ; >= 75 % monte, 40-74,99 % maintient, < 40 % baisse ; au plus un
 * changement tous les 7 jours, d'un niveau ; refus, propositions et reports < 3 ne comptent pas ;
 * acceptée puis expirée = échec ; quotidienne toujours en cours après 3 reports = échec (calcul seul).
 * Le niveau fixe le rang ET l'effort des nouvelles propositions ; une quête acceptée reste figée.
 */
import { createServer } from 'vite';
import test, { after } from 'node:test';
import assert from 'node:assert/strict';

const viteServer = await createServer({
  server: { middlewareMode: true },
  optimizeDeps: { noDiscovery: true },
  logLevel: 'error'
});

const diff = await viteServer.ssrLoadModule('./src/app/utils/questDifficulty.ts');
const gen = await viteServer.ssrLoadModule('./src/app/utils/questGenerator.ts');
const lifecycle = await viteServer.ssrLoadModule('./src/app/utils/questLifecycle.ts');
const engine = await viteServer.ssrLoadModule('./src/app/utils/questContributionEngine.ts');
const validation = await viteServer.ssrLoadModule('./src/app/utils/questValidation.ts');
const migration = await viteServer.ssrLoadModule('./src/app/storage/migration.ts');

const {
  initialDifficultyFromHunterRank, getCurrentDifficulty, evaluateDifficultyOutcomes, targetDifficulty, applyQuestDifficulty
} = diff;
const { generateProposals, runQuestCycle, AURA_SHARDS_BY_RANK, BONUS_XP_BY_RANK } = gen;
const { acceptQuest } = lifecycle;
const { applyCompleteHabit } = engine;
const { validateStorageInvariants, validateQuestCalibration } = validation;
const { createInitialStorage } = migration;

after(async () => { await viteServer.close(); });

const TZ = 'UTC';
const TODAY = '2026-11-20';
const NOW = `${TODAY}T09:00:00.000Z`;
const at = (date, h = '12') => `${date}T${h}:00:00.000Z`;

function emptyStorage() {
  const s = createInitialStorage();
  Object.assign(s, { goals: [], habits: [], habitLogs: [], tasks: [], projects: [], journalEntries: [], xpEvents: [], quests: [], archivedQuests: [], questAllocations: [] });
  return s;
}

/** XP de départ pour atteindre un rang de chasseur (niveau n demande n x 100 XP). */
const XP_FOR_RANK = { E: 0, D: 600, C: 2800, B: 6600, A: 15300, S: 30000 };
function withRank(s, rank) {
  if (XP_FOR_RANK[rank] > 0) {
    s.xpEvents.push({ id: `seed-${rank}`, type: 'goal_progress', value: XP_FOR_RANK[rank], timestamp: '2026-01-01T00:00:00.000Z' });
  }
  return s;
}

function quest(id, fields = {}) {
  return {
    id, title: id, description: '', type: 'daily', rank: 'E', status: 'claimed',
    criteria: [{ id: 'c1', category: 'xp_funded', actionType: 'complete_habit', constraints: {}, targetCount: 1, contributions: [], unitLabel: 'validation' }],
    reward: { totalAnnouncedXp: 25, auraShards: 5 },
    createdAtUtc: at('2026-11-01'), acceptedAtUtc: at('2026-11-01'),
    lastProcessedDateLocal: '2026-11-01', rolloverCount: 0, timezone: TZ,
    ...fields,
  };
}
const success = (id, date) => quest(id, { status: 'claimed', completedAtUtc: at(date), claimedAtUtc: at(date) });

function richStorage() {
  const s = emptyStorage();
  s.habits = ['a', 'b', 'c', 'd', 'e'].map(id => ({ id: `h_${id}`, name: `H${id}`, domain: 'sport', frequency: 'daily', objective: 1, unit: 'fois', color: '#fff' }));
  s.tasks = [
    { id: 't1', name: 'T1', domain: 'tech', completed: false },
    { id: 't2', name: 'T2', domain: 'tech', completed: false },
  ];
  s.projects = [
    { id: 'p1', name: 'AURA', description: '', domain: 'tech', status: 'active', technologies: [], objectives: [], tasks: [], progression: 40, startDate: '2026-01-01', createdAt: '2026-01-01T00:00:00.000Z' },
  ];
  return s;
}

// ------------------------------------------------------------------
// 1. Niveau initial
// ------------------------------------------------------------------

test('P2-01 #1 Niveau initial = rang du chasseur plafonné à B', () => {
  assert.deepEqual(['E', 'D', 'C', 'B', 'A', 'S', 'LEGEND'].map(initialDifficultyFromHunterRank), ['E', 'D', 'C', 'B', 'B', 'B', 'B']);
  assert.equal(getCurrentDifficulty(emptyStorage()), 'E');
  assert.equal(getCurrentDifficulty(withRank(emptyStorage(), 'C')), 'C');
  assert.equal(getCurrentDifficulty(withRank(emptyStorage(), 'S')), 'B');
  const stored = emptyStorage();
  stored.questDifficulty = { level: 'D', history: [] };
  assert.equal(getCurrentDifficulty(withRank(stored, 'S')), 'D', 'le niveau enregistré prime sur le rang');
});

// ------------------------------------------------------------------
// 2. Bilan : ce qui compte et ce qui ne compte pas
// ------------------------------------------------------------------

test('P2-01 #2 Bilan sur 14 jours : succès, échecs, exclusions', () => {
  const s = emptyStorage();
  s.quests = [
    success('ok_today', TODAY),
    success('ok_13d', '2026-11-07'),                       // 13 jours avant : dans la fenêtre
    success('ok_14d', '2026-11-06'),                       // 14 jours avant : hors fenêtre
    quest('ready', { status: 'ready_to_claim', completedAtUtc: at('2026-11-19') }),
    quest('expired_accepted', { status: 'expired', expiredAtUtc: at('2026-11-18') }),
    quest('expired_proposal', { status: 'expired', acceptedAtUtc: undefined, expiredAtUtc: at('2026-11-18') }),
    quest('declined', { status: 'declined', acceptedAtUtc: undefined, declinedAtUtc: at('2026-11-18') }),
    quest('proposed', { status: 'proposed', acceptedAtUtc: undefined }),
    quest('carried_2', { status: 'active', rolloverCount: 2 }),
    quest('carried_3', { status: 'active', rolloverCount: 3 }),
    quest('main_active', { type: 'main', status: 'active', rolloverCount: 9 }),
    success('legendary', TODAY),
  ];
  s.quests[s.quests.length - 1].legendaryTier = 'C';
  s.archivedQuests = [success('ok_today', TODAY), success('archived_ok', '2026-11-10')];

  const o = evaluateDifficultyOutcomes(s, TODAY, TZ);
  assert.equal(o.successes, 4, 'ok_today (une fois), ok_13d, ready, archived_ok');
  assert.equal(o.failures, 2, 'expired_accepted + carried_3');
  assert.equal(o.resolved, 6);
  assert.equal(o.successRate, 66.67);
});

// ------------------------------------------------------------------
// 3. Seuils
// ------------------------------------------------------------------

const outcome = (successes, failures) => {
  const resolved = successes + failures;
  return { successes, failures, resolved, successRate: resolved ? Math.round((successes / resolved) * 10000) / 100 : null };
};

test('P2-01 #3 Seuils : minimum 4 résolues, >= 75 % monte, 40-74,99 % maintient, < 40 % baisse, bornes E et B', () => {
  assert.equal(targetDifficulty('D', outcome(3, 0)), 'D', '3 résolues : pas assez');
  assert.equal(targetDifficulty('D', outcome(3, 1)), 'C', '75 % : monte');
  assert.equal(targetDifficulty('D', outcome(14, 5)), 'D', '73,68 % : maintien');
  assert.equal(targetDifficulty('D', { successes: 0, failures: 0, resolved: 10, successRate: 74.99 }), 'D', '74,99 % : maintien');
  assert.equal(targetDifficulty('D', outcome(2, 3)), 'D', '40 % : maintien');
  assert.equal(targetDifficulty('D', outcome(1, 3)), 'E', '25 % : baisse');
  assert.equal(targetDifficulty('B', outcome(10, 0)), 'B', 'plafond B');
  assert.equal(targetDifficulty('E', outcome(0, 10)), 'E', 'plancher E');
  assert.equal(targetDifficulty('E', outcome(10, 0)), 'D', 'un seul niveau à la fois');
});

// ------------------------------------------------------------------
// 4. Application : initialisation, délai de 7 jours, historique
// ------------------------------------------------------------------

test('P2-01 #4 Initialisation tracée, puis au plus un changement tous les 7 jours calendaires', () => {
  const s = withRank(emptyStorage(), 'D');
  s.quests = [1, 2, 3, 4].map(i => success(`s${i}`, '2026-11-19'));

  const first = applyQuestDifficulty(s, NOW, TZ);
  assert.equal(first.initialized, true);
  assert.equal(first.changed, true, '4/4 = 100 % : D -> C dès la première évaluation');
  assert.equal(s.questDifficulty.level, 'C');
  assert.equal(s.questDifficulty.lastChangeLocalDate, TODAY);
  assert.deepEqual(s.questDifficulty.history.map(h => [h.from, h.to]), [[null, 'D'], ['D', 'C']]);

  const again = applyQuestDifficulty(s, at(TODAY, '20'), TZ);
  assert.equal(again.changed, false, 'même jour : aucun changement');

  const day6 = applyQuestDifficulty(s, at('2026-11-26'), TZ);
  assert.equal(day6.changed, false, '6 jours après : encore bloqué');
  assert.equal(s.questDifficulty.level, 'C');

  s.quests.push(...[5, 6, 7, 8].map(i => success(`s${i}`, '2026-11-26')));
  const day7 = applyQuestDifficulty(s, at('2026-11-27'), TZ);
  assert.equal(day7.changed, true, '7 jours calendaires après : autorisé');
  assert.equal(s.questDifficulty.level, 'B');
  assert.equal(s.questDifficulty.history.length, 3);
  assert.equal(validateStorageInvariants(s).isValid, true, validateStorageInvariants(s).errors.join(' ; '));
});

test('P2-01 #5 Baisse sur échecs (reports >= 3), sans toucher aux quêtes ni aux XP', () => {
  const s = emptyStorage();
  s.questDifficulty = { level: 'C', history: [] };
  s.quests = [
    success('ok', '2026-11-19'),
    quest('f1', { status: 'active', rolloverCount: 3 }),
    quest('f2', { status: 'active', rolloverCount: 4 }),
    quest('f3', { status: 'active', rolloverCount: 5 }),
  ];
  const before = JSON.stringify({ quests: s.quests, xp: s.xpEvents });
  const res = applyQuestDifficulty(s, NOW, TZ);
  assert.equal(res.changed, true);
  assert.equal(s.questDifficulty.level, 'D', '25 % : C -> D');
  assert.equal(JSON.stringify({ quests: s.quests, xp: s.xpEvents }), before, 'quêtes et XP intacts');
});

// ------------------------------------------------------------------
// 5. Génération : rang ET effort selon le niveau
// ------------------------------------------------------------------

const dailies = ps => ps.filter(q => q.type === 'daily');
const mains = ps => ps.filter(q => q.type === 'main' && !q.legendaryTier);

test('P2-01 #6 Niveau E : quotidiennes ciblées de rang E, principale de 2 progressions (rang E)', () => {
  const s = richStorage();
  s.questDifficulty = { level: 'E', history: [] };
  const ps = generateProposals(s, NOW, TZ);
  assert.ok(dailies(ps).length > 0);
  for (const q of dailies(ps)) {
    assert.equal(q.rank, 'E');
    assert.equal(q.criteria[0].targetCount, 1);
  }
  const [main] = mains(ps);
  assert.equal(main.criteria[0].targetCount, 2);
  assert.equal(main.rank, 'E');
});

test('P2-01 #7 Niveau C : quotidiennes groupées (3 habitudes, rang C ; 2 tâches, rang D), principale 4 progressions (rang C)', () => {
  const s = richStorage();
  s.questDifficulty = { level: 'C', history: [] };
  const ps = generateProposals(s, NOW, TZ);
  const habitsQ = dailies(ps).find(q => q.criteria[0].actionType === 'complete_habit');
  const tasksQ = dailies(ps).find(q => q.criteria[0].actionType === 'complete_task');
  assert.equal(habitsQ.criteria[0].targetCount, 3);
  assert.equal(habitsQ.criteria[0].constraints.targetEntityId, undefined, "n'importe quelle habitude");
  assert.equal(habitsQ.rank, 'C');
  assert.equal(tasksQ.criteria[0].targetCount, 2, 'limité aux 2 tâches ouvertes');
  assert.equal(tasksQ.rank, 'D', "le rang reflète l'effort réel");
  for (const q of dailies(ps)) {
    assert.equal(validateQuestCalibration(q).isValid, true);
    assert.equal(q.reward.totalAnnouncedXp, validateQuestCalibration(q).expectedNativeXp + BONUS_XP_BY_RANK[q.rank]);
    assert.equal(q.reward.auraShards, AURA_SHARDS_BY_RANK[q.rank]);
  }
  const [main] = mains(ps);
  assert.equal(main.criteria[0].targetCount, 4);
  assert.equal(main.rank, 'C');
});

test('P2-01 #8 Niveau B : 4 habitudes (rang B) ; principale bornée par la progression restante', () => {
  const s = richStorage();
  s.questDifficulty = { level: 'B', history: [] };
  s.projects[0].progression = 98;
  const ps = generateProposals(s, NOW, TZ);
  const habitsQ = dailies(ps).find(q => q.criteria[0].actionType === 'complete_habit');
  assert.equal(habitsQ.criteria[0].targetCount, 4);
  assert.equal(habitsQ.rank, 'B');
  const [main] = mains(ps);
  assert.equal(main.criteria[0].targetCount, 2, '2 % restants');
  assert.equal(main.rank, 'E');
});

test('P2-01 #9 Une seule habitude : pas de quête groupée, repli sur les quotidiennes ciblées (rang E)', () => {
  const s = emptyStorage();
  s.habits = [{ id: 'h1', name: 'Solo', domain: 'sport', frequency: 'daily', objective: 1, unit: 'fois', color: '#fff' }];
  s.questDifficulty = { level: 'B', history: [] };
  const ps = dailies(generateProposals(s, NOW, TZ));
  assert.ok(ps.length > 0);
  assert.ok(ps.every(q => q.rank === 'E' && q.criteria[0].targetCount === 1));
});

// ------------------------------------------------------------------
// 6. Cycle complet, figeage et parcours réel
// ------------------------------------------------------------------

test("P2-01 #10 Cycle : le niveau est initialisé et persisté ; second passage idempotent ; quête acceptée figée", () => {
  const s = withRank(richStorage(), 'C');
  const first = runQuestCycle(s, NOW, TZ);
  assert.equal(first.difficulty.initialized, true);
  assert.equal(s.questDifficulty.level, 'C');
  assert.ok(first.changes >= 1);
  assert.equal(runQuestCycle(s, at(TODAY, '10'), TZ).changes, 0, 'idempotent');

  const accepted = s.quests.find(q => q.type === 'daily');
  acceptQuest(s, accepted.id, at(TODAY, '10'), TZ);
  const frozen = JSON.stringify({ criteria: accepted.criteria, reward: accepted.reward, rank: accepted.rank });
  s.questDifficulty = { level: 'E', lastChangeLocalDate: TODAY, history: s.questDifficulty.history };
  runQuestCycle(s, at('2026-11-21'), TZ);
  const after = s.quests.find(q => q.id === accepted.id);
  assert.equal(JSON.stringify({ criteria: after.criteria, reward: after.reward, rank: after.rank }), frozen, 'aucune modification rétroactive');
  assert.equal(validateStorageInvariants(s).isValid, true, validateStorageInvariants(s).errors.join(' ; '));
});

test('P2-01 #11 Parcours réel : « Discipline : 2 habitudes » acceptée puis terminée par 2 habitudes différentes', () => {
  const s = richStorage();
  s.habits = s.habits.slice(0, 2);
  s.questDifficulty = { level: 'D', history: [] };
  const nowUtc = new Date(Date.now() - 60_000).toISOString();
  const today = nowUtc.slice(0, 10);
  const ps = generateProposals(s, nowUtc, TZ);
  const group = ps.find(q => q.criteria[0].actionType === 'complete_habit' && !q.criteria[0].constraints.targetEntityId);
  assert.ok(group, 'quête groupée proposée');
  s.quests.push(...ps);
  acceptQuest(s, group.id, nowUtc, TZ);

  applyCompleteHabit(s, 'h_a', today);
  assert.equal(s.quests.find(q => q.id === group.id).status, 'active', '1/2');
  applyCompleteHabit(s, 'h_a', today);
  assert.equal(s.quests.find(q => q.id === group.id).status, 'active', 'recocher la même occurrence ne compte pas deux fois');
  applyCompleteHabit(s, 'h_b', today);
  assert.equal(s.quests.find(q => q.id === group.id).status, 'ready_to_claim');
  assert.equal(validateStorageInvariants(s).isValid, true, validateStorageInvariants(s).errors.join(' ; '));
});
