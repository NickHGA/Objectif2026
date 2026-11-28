/**
 * Mission P1-05 (2026-11-28) — Quest Board.
 * 1. Modèle d'affichage (buildQuestBoardModel) : zones, libellés en clair, montants, compte à rebours, actions possibles.
 * 2. Rendu réel du composant (react-dom/server) : ce que le joueur voit dans chaque zone.
 * 3. Parcours complet : génération -> acceptation -> progression -> réclamation -> historique.
 */
import { createServer } from 'vite';
import test, { after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import * as ReactDOMServer from 'react-dom/server';

const viteServer = await createServer({
  server: { middlewareMode: true },
  optimizeDeps: { noDiscovery: true },
  logLevel: 'error'
});

const modelModule = await viteServer.ssrLoadModule('./src/app/utils/questBoardModel.ts');
const boardModule = await viteServer.ssrLoadModule('./src/app/components/QuestBoard.tsx');
const genModule = await viteServer.ssrLoadModule('./src/app/utils/questGenerator.ts');
const lifecycle = await viteServer.ssrLoadModule('./src/app/utils/questLifecycle.ts');
const engine = await viteServer.ssrLoadModule('./src/app/utils/questContributionEngine.ts');
const claim = await viteServer.ssrLoadModule('./src/app/utils/questClaimEngine.ts');
const calendar = await viteServer.ssrLoadModule('./src/app/utils/questCalendar.ts');
const storageTx = await viteServer.ssrLoadModule('./src/app/storage/storageTransaction.ts');
const migration = await viteServer.ssrLoadModule('./src/app/storage/migration.ts');

const { buildQuestBoardModel, formatCountdown, countLiveProposals, describeCriterion } = modelModule;
const { QuestBoard } = boardModule;
const { applyQuestGeneration } = genModule;
const { acceptQuestTransaction, declineQuestTransaction } = lifecycle;
const { applyCompleteHabit, applyCompleteTask } = engine;
const { applyPersistQuestAllocations, claimQuestTransaction } = claim;
const { processQuestCalendar } = calendar;
const { STORAGE_KEY, isStorageValidV3 } = storageTx;
const { createInitialStorage } = migration;

after(async () => {
  await viteServer.close();
});

// localStorage + Web Locks simulés pour le parcours transactionnel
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

const NOW = '2026-11-20T09:00:00.000Z';

function seed() {
  const s = createInitialStorage();
  s.goals = [];
  s.habits = [{ id: 'h1', name: 'Musculation', domain: 'sport', frequency: 'daily', objective: 1, unit: 'séance', color: '#f00' }];
  s.habitLogs = [];
  s.tasks = [{ id: 't1', name: 'Rapport', domain: 'finance', completed: false }];
  s.projects = [{ id: 'p1', name: 'AURA', description: '', domain: 'tech', status: 'active', technologies: [], objectives: [], tasks: [], progression: 10, startDate: '2026-01-01', createdAt: '2026-01-01T00:00:00.000Z' }];
  s.journalEntries = [];
  s.xpEvents = [
    { id: 'ev_h', type: 'habit_completion', value: 15, timestamp: '2026-11-20T08:00:00.000Z', relatedEntityId: 'h1', relatedEntityType: 'habit' },
    { id: 'ev_b', type: 'quest_bonus', value: 10, timestamp: '2026-11-10T10:00:00.000Z', relatedEntityId: 'q_claimed', relatedEntityType: 'quest' }
  ];
  const crit = (id, actionType, target, category = 'xp_funded', targetCount = 1) =>
    ({ id, category, actionType, constraints: target ? { targetEntityId: target } : {}, targetCount, contributions: [], unitLabel: 'x' });
  const base = { description: 'desc', rank: 'E', createdAtUtc: '2026-11-20T00:00:00.000Z', lastProcessedDateLocal: '2026-11-20', rolloverCount: 0, timezone: 'UTC' };

  const active = { ...base, id: 'q_active', title: 'Quête active', type: 'daily', status: 'active', criteria: [crit('c1', 'complete_habit', 'h1', 'xp_funded', 2)],
    reward: { totalAnnouncedXp: 40, auraShards: 5, initialExpectedNativeXp: 30 }, acceptedAtUtc: '2026-11-20T07:00:00.000Z', windowStartUtc: '2026-11-20T07:00:00.000Z', rolloverCount: 2 };
  active.criteria[0].contributions.push({ id: 'cb1', actionId: 'occ_habit_h1_aaaa', nativeXpEventId: 'ev_h', contributedAtUtc: '2026-11-20T08:00:00.000Z', questId: 'q_active', criterionId: 'c1', status: 'active' });

  s.quests = [
    { ...base, id: 'q_daily', title: 'Proposition quotidienne', type: 'daily', status: 'proposed', criteria: [crit('c1', 'complete_task', 't1')], reward: { totalAnnouncedXp: 35, auraShards: 5 }, proposalExpiresAtUtc: '2026-11-20T23:00:00.000Z' },
    { ...base, id: 'q_stale', title: 'Proposition périmée', type: 'daily', status: 'proposed', criteria: [crit('c1', 'write_journal')], reward: { totalAnnouncedXp: 30, auraShards: 5 }, proposalExpiresAtUtc: '2026-11-19T23:00:00.000Z' },
    { ...base, id: 'q_main', title: 'Proposition principale', type: 'main', rank: 'D', status: 'proposed', criteria: [crit('c1', 'advance_project', 'p1', 'action_only', 3)], reward: { totalAnnouncedXp: 20, auraShards: 10 } },
    active,
    { ...base, id: 'q_ready', title: 'Quête terminée', type: 'main', rank: 'D', status: 'ready_to_claim', criteria: [crit('c1', 'advance_project', 'p1', 'action_only', 1)], reward: { totalAnnouncedXp: 20, auraShards: 10 }, acceptedAtUtc: '2026-11-19T07:00:00.000Z', windowStartUtc: '2026-11-19T07:00:00.000Z', completedAtUtc: '2026-11-20T06:00:00.000Z' },
    { ...base, id: 'q_claimed', title: 'Quête réclamée', type: 'daily', status: 'claimed', criteria: [crit('c1', 'advance_project', 'p1', 'action_only')], reward: { totalAnnouncedXp: 10, auraShards: 5 }, acceptedAtUtc: '2026-11-10T07:00:00.000Z', claimedAtUtc: '2026-11-10T10:00:00.000Z' },
    { ...base, id: 'q_declined', title: 'Quête refusée', type: 'daily', status: 'declined', criteria: [crit('c1', 'complete_habit', 'h1')], reward: { totalAnnouncedXp: 25, auraShards: 5 }, declinedAtUtc: '2026-11-18T10:00:00.000Z' }
  ];
  s.quests[5].criteria[0].contributions.push({ id: 'cbj', actionId: 'occ_project_p1_bbbb', contributedAtUtc: '2026-11-10T09:00:00.000Z', questId: 'q_claimed', criterionId: 'c1', status: 'active' });
  s.quests[4].criteria[0].contributions.push({ id: 'cbp', actionId: 'occ_project_p1_aaaa', contributedAtUtc: '2026-11-20T06:00:00.000Z', questId: 'q_ready', criterionId: 'c1', status: 'active' });
  s.archivedQuests = [
    { ...base, id: 'q_archived', title: 'Quête archivée', type: 'daily', status: 'expired', criteria: [crit('c1', 'write_journal')], reward: { totalAnnouncedXp: 30, auraShards: 5 }, expiredAtUtc: '2026-09-01T00:00:00.000Z' }
  ];
  s.questAllocations = [{ id: 'a1', questId: 'q_active', criterionId: 'c1', allocatedEventId: 'ev_h', claimedAtUtc: '2026-11-20T08:00:00.000Z', allocatedXpValue: 15, contributionId: 'cb1', actionId: 'occ_habit_h1_aaaa' }];
  return s;
}

const render = (storage, nowUtc = NOW) =>
  ReactDOMServer.renderToStaticMarkup(
    React.createElement(QuestBoard, {
      storage, nowUtc,
      onAccept: async () => ({ success: true }),
      onDecline: async () => ({ success: true }),
      onClaim: async () => ({ success: true })
    })
  );

// Extrait le HTML d'une zone (data-zone) jusqu'à la zone suivante
function zone(html, name) {
  const start = html.indexOf(`data-zone="${name}"`);
  if (start < 0) return '';
  const next = html.slice(start + 10).search(/data-zone="/);
  return next < 0 ? html.slice(start) : html.slice(start, start + 10 + next);
}

// ------------------------------------------------------------------
// 1. Modèle
// ------------------------------------------------------------------

test('P1-05 #1 Modèle : chaque quête dans la bonne zone ; proposition périmée exclue ; historique récent d\'abord, archives comprises', () => {
  assert.equal(isStorageValidV3(JSON.parse(JSON.stringify(seed()))), true, 'données de test valides');
  const m = buildQuestBoardModel(seed(), NOW);
  assert.deepEqual(m.dailyProposals.map(q => q.id), ['q_daily']);
  assert.deepEqual(m.mainProposals.map(q => q.id), ['q_main']);
  assert.deepEqual(m.active.map(q => q.id), ['q_active']);
  assert.deepEqual(m.readyToClaim.map(q => q.id), ['q_ready']);
  assert.deepEqual(m.history.map(q => q.id), ['q_declined', 'q_claimed', 'q_archived']);
  assert.equal(m.history[2].archived, true);
});

test('P1-05 #2 Critères en langage clair, avec le nom des entités', () => {
  const s = seed();
  const m = buildQuestBoardModel(s, NOW);
  assert.equal(m.active[0].criteria[0].label, 'Valider l\'habitude « Musculation »');
  assert.equal(m.active[0].criteria[0].progress, 1);
  assert.equal(m.active[0].criteria[0].target, 2);
  assert.equal(m.dailyProposals[0].criteria[0].label, 'Accomplir la tâche « Rapport »');
  assert.equal(m.mainProposals[0].criteria[0].label, 'Faire progresser le projet « AURA »');
  assert.equal(describeCriterion(s, { actionType: 'write_journal', constraints: {} }), 'Écrire ton journal');

  s.habits = [];
  const after = buildQuestBoardModel(s, NOW);
  assert.equal(after.active[0].criteria[0].unreachable, true);
  assert.match(after.active[0].criteria[0].label, /cible supprimée/);
});

test('P1-05 #3 Récompense : XP déjà gagné et bonus restant ; bonus crédité pour une quête réclamée', () => {
  const m = buildQuestBoardModel(seed(), NOW);
  const active = m.active[0];
  assert.equal(active.announcedXp, 40);
  assert.equal(active.allocatedNativeXp, 15);
  assert.equal(active.remainingBonusXp, 25);
  assert.equal(active.rolloverCount, 2);
  const claimed = m.history.find(q => q.id === 'q_claimed');
  assert.equal(claimed.creditedBonusXp, 10);
  assert.equal(claimed.remainingBonusXp, 0);
});

test('P1-05 #4 Compte à rebours jusqu\'à minuit local et actions possibles', () => {
  const m = buildQuestBoardModel(seed(), NOW);
  assert.equal(m.dailyProposals[0].expiresInMs, 14 * 3600 * 1000);
  assert.equal(formatCountdown(14 * 3600 * 1000), '14 h');
  assert.equal(formatCountdown(3 * 3600 * 1000 + 12 * 60 * 1000), '3 h 12 min');
  assert.equal(formatCountdown(45 * 60 * 1000), '45 min');
  assert.equal(formatCountdown(30 * 1000), 'moins d\'une minute');
  assert.equal(m.mainProposals[0].expiresInMs, undefined, 'une principale n\'expire pas');
  assert.equal(m.dailyProposals[0].canAccept, true);
  assert.equal(countLiveProposals(seed().quests, NOW), 2);
});

test('P1-05 #5 Limite de 2 principales : acceptation désactivée avec une raison affichée', () => {
  const s = seed();
  const extra = JSON.parse(JSON.stringify(s.quests.find(q => q.id === 'q_ready')));
  extra.id = 'q_ready2';
  extra.criteria[0].contributions[0].questId = 'q_ready2';
  s.quests.push(extra);
  const m = buildQuestBoardModel(s, NOW);
  assert.equal(m.activeMainCount, 2);
  assert.equal(m.mainProposals[0].canAccept, false);
  assert.match(m.mainProposals[0].acceptBlockedReason, /2 quêtes principales/);
});

// ------------------------------------------------------------------
// 2. Rendu réel
// ------------------------------------------------------------------

test('P1-05 #6 Rendu : quatre zones distinctes, bonnes actions dans chacune', () => {
  const html = render(seed());
  for (const z of ['ready', 'proposals', 'active', 'history']) {
    assert.ok(html.includes(`data-zone="${z}"`), `zone ${z} affichée`);
  }
  const proposals = zone(html, 'proposals');
  assert.ok(proposals.includes('Proposition quotidienne'));
  assert.ok(proposals.includes('Proposition principale'));
  assert.ok(!proposals.includes('Proposition périmée'));
  assert.ok(proposals.includes('Accepter') && proposals.includes('Refuser'));
  assert.ok(proposals.includes('Expire dans 14 h'));

  const ready = zone(html, 'ready');
  assert.ok(ready.includes('Quête terminée') && ready.includes('Réclamer'));
  assert.ok(!ready.includes('Accepter'));

  const active = zone(html, 'active');
  assert.ok(active.includes('Quête active'));
  assert.ok(active.includes('Reportée 2 fois'));
  assert.ok(active.includes('Valider l&#x27;habitude « Musculation » — 1/2'));
  assert.ok(active.includes('Bonus à la réclamation : 25 XP'));
  assert.ok(!active.includes('Réclamer') && !active.includes('Accepter'), 'aucune action sur une quête en cours');

  const history = zone(html, 'history');
  assert.ok(history.includes('Quête réclamée') && history.includes('Quête refusée') && history.includes('Quête archivée'));
  assert.ok(!history.includes('Réclamer') && !history.includes('Accepter') && !history.includes('>Refuser<'), 'historique en lecture seule');
});

test('P1-05 #7 Rendu : états vides explicites', () => {
  const s = seed();
  s.quests = [];
  s.archivedQuests = [];
  const html = render(s);
  assert.ok(html.includes('Aucune proposition pour l&#x27;instant'));
  assert.ok(html.includes('Aucune quête en cours'));
  assert.ok(html.includes('Ton historique de quêtes apparaîtra ici'));
  assert.ok(!html.includes('data-zone="ready"'), 'zone à réclamer masquée quand vide');
});

// ------------------------------------------------------------------
// 3. Parcours complet, par les mêmes fonctions que l'interface
// ------------------------------------------------------------------

test('P1-05 #8 Parcours : proposer -> accepter -> progresser -> réclamer -> historique ; refus visible', async () => {
  const s = seed();
  s.quests = [];
  s.archivedQuests = [];
  s.questAllocations = [];
  s.xpEvents = [];
  const generated = applyQuestGeneration(s, NOW, 'UTC');
  store.set(STORAGE_KEY, JSON.stringify(s));
  const daily = generated.filter(q => q.type === 'daily');
  assert.equal(daily.length, 2);

  let state = s;
  const setState = next => { state = next; };

  // Accepter la première, refuser la seconde (comme les boutons du Quest Board)
  assert.equal((await acceptQuestTransaction(daily[0].id, setState, NOW, 'UTC')).success, true);
  assert.equal((await declineQuestTransaction(daily[1].id, setState, NOW)).success, true);
  let m = buildQuestBoardModel(state, NOW);
  assert.deepEqual(m.active.map(q => q.id), [daily[0].id]);
  assert.ok(m.history.some(q => q.id === daily[1].id && q.status === 'declined'));

  // Progresser par l'action ciblée
  const target = daily[0].criteria[0];
  const live = JSON.parse(store.get(STORAGE_KEY));
  const later = '2026-11-20T10:00:00.000Z';
  const RealDate = Date;
  globalThis.Date = class extends RealDate { constructor(...a) { super(...(a.length ? a : [later])); } static now() { return RealDate.parse(later); } };
  try {
    if (target.actionType === 'complete_habit') applyCompleteHabit(live, target.constraints.targetEntityId, '2026-11-20');
    else if (target.actionType === 'complete_task') applyCompleteTask(live, target.constraints.targetEntityId);
    else throw new Error(`action inattendue ${target.actionType}`);
    applyPersistQuestAllocations(live);
  } finally {
    globalThis.Date = RealDate;
  }
  store.set(STORAGE_KEY, JSON.stringify(live));
  m = buildQuestBoardModel(live, later);
  assert.deepEqual(m.readyToClaim.map(q => q.id), [daily[0].id]);

  // Réclamer
  const res = await claimQuestTransaction(daily[0].id, setState);
  assert.equal(res.success, true, res.error);
  assert.equal(res.result.bonusXp, 10, 'bonus de rang E');
  m = buildQuestBoardModel(state, later);
  assert.equal(m.readyToClaim.length, 0);
  const done = m.history.find(q => q.id === daily[0].id);
  assert.equal(done.status, 'claimed');
  assert.equal(done.creditedBonusXp, 10);

  // Le rendu reflète le parcours
  const html = render(state, later);
  assert.ok(zone(html, 'history').includes(daily[0].title));
});

test('P1-05 #9 Une proposition expirée par le cycle quitte la zone des propositions', () => {
  const s = seed();
  processQuestCalendar(s, '2026-11-21T08:00:00.000Z', 'UTC');
  const m = buildQuestBoardModel(s, '2026-11-21T08:00:00.000Z');
  assert.equal(m.dailyProposals.length, 0);
  assert.ok(m.history.some(q => q.id === 'q_daily' && q.status === 'expired'));
  assert.deepEqual(m.mainProposals.map(q => q.id), ['q_main'], 'la principale reste proposée');
});
