/**
 * Mission P1-06 (2026-11-28) — Sessions de focus.
 * Chronomètre fondé sur des horodatages (pas sur un compteur), session en cours persistée pour survivre
 * à un rechargement, contribution unique par session aux critères complete_session (minDurationMinutes).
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

const focus = await viteServer.ssrLoadModule('./src/app/utils/focusSession.ts');
const engine = await viteServer.ssrLoadModule('./src/app/utils/questContributionEngine.ts');
const gen = await viteServer.ssrLoadModule('./src/app/utils/questGenerator.ts');
const validation = await viteServer.ssrLoadModule('./src/app/utils/questValidation.ts');
const migration = await viteServer.ssrLoadModule('./src/app/storage/migration.ts');
const panelModule = await viteServer.ssrLoadModule('./src/app/components/FocusSessionPanel.tsx');

const {
  startFocusSession,
  pauseFocusSession,
  resumeFocusSession,
  getElapsedMs,
  buildCompletedSession,
  saveRunningFocusSession,
  loadRunningFocusSession,
  clearRunningFocusSession,
  FOCUS_SESSION_STORAGE_KEY
} = focus;
const { applyCompleteSession } = engine;
const { generateProposals } = gen;
const { validateStorageInvariants } = validation;
const { createInitialStorage } = migration;

after(async () => {
  await viteServer.close();
});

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
beforeEach(() => store.clear());

const MIN = 60 * 1000;
const T0 = '2026-11-20T10:00:00.000Z';
const at = min => new Date(Date.parse(T0) + min * MIN).toISOString();

function storageWithSessionQuest(minDurationMinutes = 25) {
  const s = createInitialStorage();
  s.goals = []; s.habits = []; s.habitLogs = []; s.tasks = []; s.projects = []; s.journalEntries = [];
  s.xpEvents = []; s.sessions = []; s.archivedQuests = []; s.questAllocations = [];
  s.quests = [{
    id: 'q_focus', title: 'Concentration', description: '', type: 'daily', rank: 'E', status: 'active',
    criteria: [{ id: 'c1', category: 'action_only', actionType: 'complete_session', constraints: { minDurationMinutes }, targetCount: 1, contributions: [], unitLabel: 'session' }],
    reward: { totalAnnouncedXp: 10, auraShards: 5, initialExpectedNativeXp: 0 },
    createdAtUtc: '2026-11-20T00:00:00.000Z', acceptedAtUtc: '2026-11-20T08:00:00.000Z', windowStartUtc: '2026-11-20T08:00:00.000Z',
    lastProcessedDateLocal: '2026-11-20', rolloverCount: 0, timezone: 'UTC'
  }];
  return s;
}

// ------------------------------------------------------------------
// 1. Chronomètre par horodatages
// ------------------------------------------------------------------

test('P1-06 #1 Durée = temps écoulé moins les pauses (indépendant de tout compteur)', () => {
  let s = startFocusSession({ title: 'Deep work', domain: 'tech', plannedMinutes: 25 }, T0);
  assert.equal(getElapsedMs(s, at(10)), 10 * MIN);
  s = pauseFocusSession(s, at(10));
  assert.equal(getElapsedMs(s, at(20)), 10 * MIN, 'figé pendant la pause');
  s = resumeFocusSession(s, at(20));
  assert.equal(getElapsedMs(s, at(45)), 35 * MIN);
  // Pause/reprise répétées sans effet parasite
  assert.deepEqual(resumeFocusSession(s, at(46)), s, 'reprise sans pause : inchangé');
  const p = pauseFocusSession(s, at(50));
  assert.deepEqual(pauseFocusSession(p, at(55)), p, 'double pause : inchangé');
});

test('P1-06 #2 Onglet en arrière-plan / horloge : seul l\'instant présent compte, jamais de durée négative', () => {
  const s = startFocusSession({ title: 'x', domain: 'tech', plannedMinutes: 25 }, T0);
  assert.equal(getElapsedMs(s, at(90)), 90 * MIN, '90 min même sans aucun tick intermédiaire');
  assert.equal(getElapsedMs(s, at(-5)), 0, 'horloge reculée : 0, pas de négatif');
});

// ------------------------------------------------------------------
// 2. Persistance de la session en cours
// ------------------------------------------------------------------

test('P1-06 #3 Rechargement : la session en cours (y compris en pause) est retrouvée à l\'identique', () => {
  let s = startFocusSession({ title: 'Lecture', domain: 'personal', plannedMinutes: 50 }, T0);
  s = pauseFocusSession(s, at(12));
  saveRunningFocusSession(s);
  const reloaded = loadRunningFocusSession();
  assert.deepEqual(reloaded, s);
  assert.equal(getElapsedMs(reloaded, at(40)), 12 * MIN);
  clearRunningFocusSession();
  assert.equal(loadRunningFocusSession(), null);
});

test('P1-06 #4 Valeur persistée corrompue ou incomplète : ignorée sans erreur', () => {
  store.set(FOCUS_SESSION_STORAGE_KEY, '{corrompu');
  assert.equal(loadRunningFocusSession(), null);
  store.set(FOCUS_SESSION_STORAGE_KEY, JSON.stringify({ id: 'x' }));
  assert.equal(loadRunningFocusSession(), null);
});

// ------------------------------------------------------------------
// 3. Fin de session et contribution
// ------------------------------------------------------------------

test('P1-06 #5 Fin de session : Session enregistrable, durée en minutes entières ; moins d\'une minute refusée', () => {
  let s = startFocusSession({ title: 'Anglais', domain: 'english', plannedMinutes: 25 }, T0);
  s = pauseFocusSession(s, at(10));
  s = resumeFocusSession(s, at(15));
  const done = buildCompletedSession(s, new Date(Date.parse(at(36)) + 40 * 1000).toISOString());
  assert.equal(done.id, s.id);
  assert.equal(done.title, 'Anglais');
  assert.equal(done.domain, 'english');
  assert.equal(done.startTime, T0);
  assert.equal(done.duration, 31, '10 + 21 min, secondes tronquées');
  assert.ok(done.endTime);

  const short = startFocusSession({ title: 'x', domain: 'tech', plannedMinutes: 25 }, T0);
  assert.throws(() => buildCompletedSession(short, new Date(Date.parse(T0) + 50 * 1000).toISOString()), /FOCUS_SESSION_TOO_SHORT/);
});

test('P1-06 #6 Session de 30 min : fait progresser une quête complete_session (minimum 25 min)', () => {
  const st = storageWithSessionQuest(25);
  const s = startFocusSession({ title: 'Deep work', domain: 'tech', plannedMinutes: 25 }, at(0));
  applyCompleteSession(st, buildCompletedSession(s, at(30)));
  assert.equal(st.quests[0].criteria[0].contributions.length, 1);
  assert.equal(st.quests[0].status, 'ready_to_claim');
  assert.equal(st.sessions.length, 1);
  assert.equal(st.xpEvents.length, 0, 'action_only : aucun XP natif inventé');
  assert.equal(validateStorageInvariants(st).isValid, true);
});

test('P1-06 #7 Session de 20 min : ne compte pas pour un minimum de 25 min', () => {
  const st = storageWithSessionQuest(25);
  const s = startFocusSession({ title: 'Courte', domain: 'tech', plannedMinutes: 25 }, at(0));
  applyCompleteSession(st, buildCompletedSession(s, at(20)));
  assert.equal(st.quests[0].criteria[0].contributions.length, 0);
  assert.equal(st.quests[0].status, 'active');
  assert.equal(st.sessions.length, 1, 'la session est tout de même enregistrée');
});

test('P1-06 #8 Contribution unique : enregistrer deux fois la même session ne compte qu\'une fois', () => {
  const st = storageWithSessionQuest(25);
  st.quests[0].criteria[0].targetCount = 2;
  const s = startFocusSession({ title: 'Deep work', domain: 'tech', plannedMinutes: 25 }, at(0));
  const session = buildCompletedSession(s, at(30));
  const first = applyCompleteSession(st, session);
  const second = applyCompleteSession(st, session);
  assert.equal(second.actionId, first.actionId, 'même occurrence, même identifiant');
  assert.equal(st.quests[0].criteria[0].contributions.length, 1);
  assert.equal(st.sessions.length, 1);
  assert.equal(validateStorageInvariants(st).isValid, true);
});

// ------------------------------------------------------------------
// 4. Propositions de quêtes de focus
// ------------------------------------------------------------------

test('P1-06 #9 Générateur : propose une quête de focus seulement si le joueur en a fait récemment', () => {
  const base = createInitialStorage();
  base.goals = []; base.habits = []; base.habitLogs = []; base.tasks = []; base.projects = [];
  base.journalEntries = [{ id: 'j', date: '2026-11-20', mood: 'good', accomplishments: [], difficulties: [], learnings: [], reflection: '', nextDayGoals: [], createdAt: '2026-11-20T06:00:00.000Z' }];
  base.xpEvents = []; base.quests = []; base.archivedQuests = []; base.questAllocations = []; base.sessions = [];

  assert.equal(generateProposals(base, '2026-11-20T09:00:00.000Z', 'UTC').length, 0, 'aucune session récente : rien');

  base.sessions = [{ id: 's_old', title: 'Focus', domain: 'tech', type: 'practice', startTime: '2026-11-18T08:00:00.000Z', endTime: '2026-11-18T08:30:00.000Z', duration: 30 }];
  const proposals = generateProposals(base, '2026-11-20T09:00:00.000Z', 'UTC');
  assert.equal(proposals.length, 1);
  const c = proposals[0].criteria[0];
  assert.equal(c.actionType, 'complete_session');
  assert.equal(c.category, 'action_only');
  assert.ok(c.constraints.minDurationMinutes >= 1);
  assert.match(proposals[0].title, /focus/i);
});

// ------------------------------------------------------------------
// 5. Rendu réel du panneau
// ------------------------------------------------------------------

const renderPanel = () => ReactDOMServer.renderToStaticMarkup(
  React.createElement(panelModule.FocusSessionPanel, { onComplete: async () => ({ success: true }) })
);

test('P1-06 #10 Rendu : formulaire de lancement quand aucune session n\'est en cours', () => {
  const html = renderPanel();
  assert.ok(html.includes('Lancer la session'));
  assert.ok(html.includes('25 min') && html.includes('50 min'));
  assert.ok(!html.includes('Terminer'));
});

test('P1-06 #11 Rendu : une session en pause retrouvée au chargement affiche son temps, Reprendre et Terminer', () => {
  let s = startFocusSession({ title: 'Révisions', domain: 'university', plannedMinutes: 25 }, T0);
  s = pauseFocusSession(s, at(12));
  saveRunningFocusSession(s);
  const html = renderPanel();
  assert.ok(html.includes('Révisions'));
  assert.ok(html.includes('12:00'), 'temps figé à la pause');
  assert.ok(html.includes('Session en pause'));
  assert.ok(html.includes('Reprendre') && html.includes('Terminer') && html.includes('Abandonner'));
  assert.ok(!html.includes('Lancer la session'));
});
