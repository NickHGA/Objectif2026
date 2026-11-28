/**
 * Mission P1-04 (2026-11-28) — Générateur déterministe de propositions de quêtes.
 * Décisions : A3/A3-b (refus non reproposé dans le même cycle : jour local / semaine ISO locale),
 * A4 (2 quotidiennes par jour, 1 principale par projet actif, 2 principales actives max),
 * A7 (ÉA : E 5, D 10, C 20, B 40). Calibration vérifiée avant présentation.
 */
import { createServer } from 'vite';
import test, { after } from 'node:test';
import assert from 'node:assert/strict';

const viteServer = await createServer({
  server: { middlewareMode: true },
  optimizeDeps: { noDiscovery: true }
});

const gen = await viteServer.ssrLoadModule('./src/app/utils/questGenerator.ts');
const lifecycle = await viteServer.ssrLoadModule('./src/app/utils/questLifecycle.ts');
const validation = await viteServer.ssrLoadModule('./src/app/utils/questValidation.ts');
const storageTx = await viteServer.ssrLoadModule('./src/app/storage/storageTransaction.ts');
const migration = await viteServer.ssrLoadModule('./src/app/storage/migration.ts');

const {
  generateProposals,
  applyQuestGeneration,
  questFingerprint,
  isoWeekKey,
  nextLocalMidnightUtc,
  DAILY_PROPOSALS_PER_DAY,
  MAX_ACTIVE_MAIN_QUESTS,
  AURA_SHARDS_BY_RANK
} = gen;
const { acceptQuest, declineQuest } = lifecycle;
const { validateQuestCalibration, validateQuestInvariants, validateStorageInvariants } = validation;
const { isStorageValidV3 } = storageTx;
const { createInitialStorage } = migration;

after(async () => {
  await viteServer.close();
});

const snap = v => JSON.parse(JSON.stringify(v));
const NOW = '2026-11-20T09:00:00.000Z'; // vendredi
const TZ = 'Europe/Paris';

function emptyStorage() {
  const s = createInitialStorage();
  s.goals = [];
  s.habits = [];
  s.habitLogs = [];
  s.tasks = [];
  s.projects = [];
  s.journalEntries = [];
  s.xpEvents = [];
  s.quests = [];
  s.archivedQuests = [];
  s.questAllocations = [];
  return s;
}

function richStorage() {
  const s = emptyStorage();
  s.habits = [
    { id: 'h_sport', name: 'Musculation', domain: 'sport', frequency: 'daily', objective: 1, unit: 'séance', color: '#f00' },
    { id: 'h_eng', name: 'Anglais', domain: 'english', frequency: 'daily', objective: 20, unit: 'min', color: '#0f0' },
    { id: 'h_read', name: 'Lecture', domain: 'personal', frequency: 'daily', objective: 10, unit: 'pages', color: '#00f' }
  ];
  s.habitLogs = [
    { id: 'l1', habitId: 'h_sport', date: '2026-11-18', completed: true },
    { id: 'l2', habitId: 'h_sport', date: '2026-11-19', completed: true },
    { id: 'l3', habitId: 'h_eng', date: '2026-11-19', completed: true }
  ];
  s.tasks = [
    { id: 't_done', name: 'Déjà faite', domain: 'tech', completed: true, completedAt: '2026-11-19T10:00:00.000Z' },
    { id: 't_open', name: 'Rapport mensuel', domain: 'finance', completed: false, deadline: '2026-11-21' }
  ];
  s.projects = [
    { id: 'p_app', name: 'AURA', description: '', domain: 'tech', status: 'active', technologies: [], objectives: [], tasks: [], progression: 40, startDate: '2026-01-01', createdAt: '2026-01-01T00:00:00.000Z' },
    { id: 'p_hold', name: 'En pause', description: '', domain: 'tech', status: 'on-hold', technologies: [], objectives: [], tasks: [], progression: 10, startDate: '2026-01-01', createdAt: '2026-01-01T00:00:00.000Z' }
  ];
  return s;
}

function assertValidProposal(q, s, nowUtc = NOW, tz = TZ) {
  assert.equal(q.status, 'proposed');
  assert.ok(['daily', 'main'].includes(q.type));
  assert.ok(['E', 'D', 'C', 'B'].includes(q.rank));
  assert.equal(validateQuestCalibration(q).isValid, true, `calibration ${q.id}`);
  const inv = validateQuestInvariants(q, s.xpEvents);
  assert.equal(inv.isValid, true, inv.errors.join(' ; '));
  assert.equal(q.reward.auraShards, AURA_SHARDS_BY_RANK[q.rank], 'ÉA selon A7');
  assert.ok(q.generationCycleKey);
  for (const c of q.criteria) {
    const target = c.constraints?.targetEntityId;
    if (c.actionType === 'complete_habit') assert.ok(s.habits.some(h => h.id === target), 'habitude existante');
    if (c.actionType === 'complete_task') assert.ok(s.tasks.some(t => t.id === target && !t.completed), 'tâche ouverte');
    if (c.actionType === 'advance_project') assert.ok(s.projects.some(p => p.id === target && p.status === 'active'), 'projet actif');
  }
  if (q.type === 'daily') {
    assert.equal(q.proposalExpiresAtUtc, nextLocalMidnightUtc(nowUtc, tz));
  } else {
    assert.equal(q.proposalExpiresAtUtc, undefined, 'une principale n\'expire pas');
  }
}

// ------------------------------------------------------------------
// 1. Contrat de base
// ------------------------------------------------------------------

test('P1-04 #1 Constantes de décision : A4 et A7', () => {
  assert.equal(DAILY_PROPOSALS_PER_DAY, 2);
  assert.equal(MAX_ACTIVE_MAIN_QUESTS, 2);
  assert.deepEqual(AURA_SHARDS_BY_RANK, { E: 5, D: 10, C: 20, B: 40 });
});

test('P1-04 #2 Déterminisme : même stockage, même instant -> même sortie', () => {
  const a = generateProposals(richStorage(), NOW, TZ);
  const b = generateProposals(richStorage(), NOW, TZ);
  assert.deepEqual(a, b);
  assert.ok(a.length > 0);
});

test('P1-04 #3 Stockage riche : 2 quotidiennes valides et 1 principale pour le seul projet actif', () => {
  const s = richStorage();
  const proposals = generateProposals(s, NOW, TZ);
  const daily = proposals.filter(q => q.type === 'daily');
  const main = proposals.filter(q => q.type === 'main');
  assert.equal(daily.length, 2);
  assert.equal(main.length, 1);
  assert.equal(main[0].criteria[0].constraints.targetEntityId, 'p_app');
  for (const q of proposals) assertValidProposal(q, s);
  // Aucune proposition ne porte sur la tâche déjà faite ni sur le projet en pause
  const targets = proposals.flatMap(q => q.criteria.map(c => c.constraints?.targetEntityId));
  assert.ok(!targets.includes('t_done'));
  assert.ok(!targets.includes('p_hold'));
});

test('P1-04 #4 Diversité : les deux quotidiennes ne portent pas sur le même domaine ni le même critère', () => {
  const daily = generateProposals(richStorage(), NOW, TZ).filter(q => q.type === 'daily');
  assert.notEqual(questFingerprint(daily[0]), questFingerprint(daily[1]));
  const domainOf = q => q.criteria[0].constraints?.domain ?? q.criteria[0].constraints?.targetEntityId;
  assert.notEqual(domainOf(daily[0]), domainOf(daily[1]));
});

test('P1-04 #5 Stockage vide : au plus la proposition de journal, rien d\'irréalisable', () => {
  const s = emptyStorage();
  const proposals = generateProposals(s, NOW, TZ);
  assert.ok(proposals.length <= 1);
  for (const q of proposals) {
    assert.equal(q.criteria[0].actionType, 'write_journal');
    assertValidProposal(q, s);
  }
});

test('P1-04 #6 Journal déjà écrit aujourd\'hui : pas de proposition de journal', () => {
  const s = emptyStorage();
  s.journalEntries = [{ id: 'j1', date: '2026-11-20', mood: 'good', accomplishments: [], difficulties: [], learnings: [], reflection: '', nextDayGoals: [], createdAt: '2026-11-20T07:00:00.000Z' }];
  assert.equal(generateProposals(s, NOW, TZ).length, 0);
});

// ------------------------------------------------------------------
// 2. Doublons, cycles, refus
// ------------------------------------------------------------------

test('P1-04 #7 Pas de doublon avec une quête proposée ou active portant le même critère', () => {
  const s = richStorage();
  applyQuestGeneration(s, NOW, TZ);
  const accepted = s.quests.find(q => q.type === 'daily');
  acceptQuest(s, accepted.id, NOW, TZ);
  // Cycle suivant : la quête active (reportée) ne doit pas être reproposée
  const next = generateProposals(s, '2026-11-21T09:00:00.000Z', TZ);
  assert.ok(!next.some(q => questFingerprint(q) === questFingerprint(accepted)));
});

test('P1-04 #8 Idempotence : une seule génération par cycle ; le jour suivant en produit une nouvelle', () => {
  const s = richStorage();
  const first = applyQuestGeneration(s, NOW, TZ);
  assert.equal(first.length, 3);
  const second = applyQuestGeneration(s, '2026-11-20T20:00:00.000Z', TZ);
  assert.equal(second.length, 0, 'même jour local : rien de plus');
  assert.equal(validateStorageInvariants(s).isValid, true);
  assert.equal(isStorageValidV3(snap(s)), true);

  const nextDay = applyQuestGeneration(s, '2026-11-21T09:00:00.000Z', TZ);
  assert.equal(nextDay.filter(q => q.type === 'daily').length, 2);
  assert.equal(nextDay.filter(q => q.type === 'main').length, 0, 'la principale proposée reste en attente');
});

test('P1-04 #9 Quotidienne refusée : pas reproposée le même jour, de nouveau possible le lendemain', () => {
  const s = richStorage();
  applyQuestGeneration(s, NOW, TZ);
  const refused = s.quests.find(q => q.type === 'daily');
  declineQuest(s, refused.id, NOW);
  const fp = questFingerprint(refused);

  // Même cycle, même si on retire le repère de génération : l'empreinte refusée est exclue
  const sameDay = generateProposals(s, '2026-11-20T15:00:00.000Z', TZ, { ignoreCycleMarker: true });
  assert.ok(!sameDay.some(q => questFingerprint(q) === fp));

  const tomorrow = generateProposals(s, '2026-11-21T09:00:00.000Z', TZ);
  assert.ok(tomorrow.some(q => questFingerprint(q) === fp), 'nouveau cycle : de nouveau proposable');
});

test('P1-04 #10 Principale refusée : exclue jusqu\'au dimanche 23:59:59 local, possible le lundi 00:00 (A3-b)', () => {
  const s = richStorage();
  applyQuestGeneration(s, NOW, TZ);
  const main = s.quests.find(q => q.type === 'main');
  declineQuest(s, main.id, NOW);

  // Dimanche 22 novembre 23:59:59 à Paris = 22:59:59Z
  const sunday = generateProposals(s, '2026-11-22T22:59:59.000Z', TZ).filter(q => q.type === 'main');
  assert.equal(sunday.length, 0);
  // Lundi 23 novembre 00:00:00 à Paris = 2026-11-22T23:00:00Z
  const monday = generateProposals(s, '2026-11-22T23:00:00.000Z', TZ).filter(q => q.type === 'main');
  assert.equal(monday.length, 1);
  assert.equal(monday[0].criteria[0].constraints.targetEntityId, 'p_app');
});

test('P1-04 #11 Plafond A4 : aucune nouvelle principale avec 2 principales actives ; acceptation d\'une 3e refusée', () => {
  const s = richStorage();
  s.projects.push(
    { id: 'p2', name: 'P2', description: '', domain: 'sport', status: 'active', technologies: [], objectives: [], tasks: [], progression: 0, startDate: '2026-01-01', createdAt: '2026-01-01T00:00:00.000Z' },
    { id: 'p3', name: 'P3', description: '', domain: 'finance', status: 'active', technologies: [], objectives: [], tasks: [], progression: 0, startDate: '2026-01-01', createdAt: '2026-01-01T00:00:00.000Z' }
  );
  applyQuestGeneration(s, NOW, TZ);
  const mains = s.quests.filter(q => q.type === 'main');
  assert.equal(mains.length, 3, 'une par projet actif');
  acceptQuest(s, mains[0].id, NOW, TZ);
  acceptQuest(s, mains[1].id, NOW, TZ);
  assert.throws(() => acceptQuest(s, mains[2].id, NOW, TZ), /QUEST_MAIN_LIMIT_REACHED/);
  assert.equal(s.quests.find(q => q.id === mains[2].id).status, 'proposed', 'inchangée');

  s.projects.push({ id: 'p4', name: 'P4', description: '', domain: 'english', status: 'active', technologies: [], objectives: [], tasks: [], progression: 0, startDate: '2026-01-01', createdAt: '2026-01-01T00:00:00.000Z' });
  const later = generateProposals(s, '2026-11-30T09:00:00.000Z', TZ);
  assert.equal(later.filter(q => q.type === 'main').length, 0, 'plafond atteint : aucune principale proposée');
});

// ------------------------------------------------------------------
// 3. Calendrier : semaine ISO et minuit local
// ------------------------------------------------------------------

test('P1-04 #12 isoWeekKey : années ISO, bascule dimanche/lundi, semaines de changement d\'heure', () => {
  assert.equal(isoWeekKey('2025-12-29'), '2026-W01');
  assert.equal(isoWeekKey('2026-01-01'), '2026-W01');
  assert.equal(isoWeekKey('2026-12-28'), '2026-W53');
  assert.equal(isoWeekKey('2027-01-03'), '2026-W53');
  assert.equal(isoWeekKey('2027-01-04'), '2027-W01');
  assert.equal(isoWeekKey('2026-11-22'), '2026-W47'); // dimanche
  assert.equal(isoWeekKey('2026-11-23'), '2026-W48'); // lundi
  assert.equal(isoWeekKey('2026-03-29'), isoWeekKey('2026-03-23'), 'semaine du passage à l\'heure d\'été');
  assert.equal(isoWeekKey('2026-10-25'), isoWeekKey('2026-10-19'), 'semaine du passage à l\'heure d\'hiver');
});

test('P1-04 #13 nextLocalMidnightUtc : minuit local réel dans le fuseau donné, jours de 23 h et 25 h', () => {
  assert.equal(nextLocalMidnightUtc('2026-11-20T09:00:00.000Z', 'Europe/Paris'), '2026-11-20T23:00:00.000Z');
  assert.equal(nextLocalMidnightUtc('2026-03-28T12:00:00.000Z', 'Europe/Paris'), '2026-03-28T23:00:00.000Z');
  assert.equal(nextLocalMidnightUtc('2026-03-29T12:00:00.000Z', 'Europe/Paris'), '2026-03-29T22:00:00.000Z');
  assert.equal(nextLocalMidnightUtc('2026-10-25T12:00:00.000Z', 'Europe/Paris'), '2026-10-25T23:00:00.000Z');
  assert.equal(nextLocalMidnightUtc('2026-11-20T09:00:00.000Z', 'Pacific/Kiritimati'), '2026-11-20T10:00:00.000Z');
  assert.equal(nextLocalMidnightUtc('2026-11-20T09:00:00.000Z', 'UTC'), '2026-11-21T00:00:00.000Z');
});

// ------------------------------------------------------------------
// 4. Propriété : 300 stockages aléatoires
// ------------------------------------------------------------------

test('P1-04 #14 Propriété : 300 stockages aléatoires -> propositions toujours valides, réalisables, sans doublon', () => {
  let seed = 42;
  const rand = () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
  const pick = arr => arr[Math.floor(rand() * arr.length)];
  const domains = ['tech', 'sport', 'english', 'finance', 'university', 'personal'];
  const zones = ['Europe/Paris', 'UTC', 'America/Los_Angeles', 'Pacific/Kiritimati'];

  for (let i = 0; i < 300; i++) {
    const s = emptyStorage();
    const nh = Math.floor(rand() * 5);
    for (let h = 0; h < nh; h++) s.habits.push({ id: `h${h}`, name: `H${h}`, domain: pick(domains), frequency: 'daily', objective: 1, unit: 'x', color: '#000' });
    const nt = Math.floor(rand() * 5);
    for (let t = 0; t < nt; t++) s.tasks.push({ id: `t${t}`, name: `T${t}`, domain: pick(domains), completed: rand() < 0.4, deadline: rand() < 0.5 ? '2026-11-25' : undefined });
    const np = Math.floor(rand() * 4);
    for (let p = 0; p < np; p++) s.projects.push({ id: `p${p}`, name: `P${p}`, description: '', domain: pick(domains), status: pick(['active', 'planning', 'completed', 'on-hold']), technologies: [], objectives: [], tasks: [], progression: Math.floor(rand() * 90), startDate: '2026-01-01', createdAt: '2026-01-01T00:00:00.000Z' });
    if (rand() < 0.3) s.journalEntries.push({ id: 'j', date: '2026-11-20', mood: 'good', accomplishments: [], difficulties: [], learnings: [], reflection: '', nextDayGoals: [], createdAt: '2026-11-20T06:00:00.000Z' });
    const tz = pick(zones);
    const now = new Date(Date.parse('2026-11-20T00:00:00.000Z') + Math.floor(rand() * 86400000)).toISOString();

    const proposals = applyQuestGeneration(s, now, tz);
    const daily = proposals.filter(q => q.type === 'daily');
    assert.ok(daily.length <= DAILY_PROPOSALS_PER_DAY, `#${i} trop de quotidiennes`);
    const fps = proposals.map(questFingerprint);
    assert.equal(new Set(fps).size, fps.length, `#${i} doublon`);
    for (const q of proposals) assertValidProposal(q, s, now, tz);
    const inv = validateStorageInvariants(s);
    assert.equal(inv.isValid, true, `#${i} ${inv.errors.join(' ; ')}`);
    assert.equal(applyQuestGeneration(s, now, tz).length, 0, `#${i} idempotence`);
  }
});
