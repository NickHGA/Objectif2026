/**
 * Mission P2-04 (2026-12-01) — Attribution des badges depuis les données V3.
 * 1. Une condition par badge (evaluateBadgeConditions), jours et heures locaux (Europe/Paris).
 * 2. Badge retiré (chasseur_penalites) jamais attribué ; aucun XPEvent créé.
 * 3. awardBadges : idempotence, badges V1 existants conservés, aucune réattribution.
 * 4. Transaction : le badge est écrit avec l'action (runStorageUpdate), jamais en double, rien si l'action échoue.
 * 5. Rendu : BadgeNotification affiche le badge obtenu.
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

const badgeModule = await viteServer.ssrLoadModule('./src/app/utils/badgeUtils.ts');
const hookModule = await viteServer.ssrLoadModule('./src/app/storage/useLocalStorage.ts');
const storageTx = await viteServer.ssrLoadModule('./src/app/storage/storageTransaction.ts');
const migration = await viteServer.ssrLoadModule('./src/app/storage/migration.ts');
const notifModule = await viteServer.ssrLoadModule('./src/app/components/BadgeNotification.tsx');
const dates = await viteServer.ssrLoadModule('./src/app/utils/dateUtils.ts');

const { evaluateBadgeConditions, awardBadges, BADGE_DEFINITIONS, RETIRED_BADGE_TYPES } = badgeModule;
const { runStorageUpdate } = hookModule;
const { STORAGE_KEY } = storageTx;
const { createInitialStorage } = migration;
const { BadgeNotification } = notifModule;
const { addDaysToDateKey } = dates;

after(async () => { await viteServer.close(); });

// Navigateur simulé : LocalStorage + Web Locks.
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
let lockTail = Promise.resolve();
Object.defineProperty(globalThis, 'navigator', {
  value: { locks: { request(_n, cb) { const run = lockTail.then(() => cb()); lockTail = run.catch(() => {}); return run; } } },
  configurable: true,
  writable: true
});
beforeEach(() => store.clear());

const TZ = 'Europe/Paris';
const TODAY = '2026-12-01'; // mardi
const NOW = '2026-12-01T10:00:00.000Z';

const habit = (id, extra = {}) => ({ id, name: `H ${id}`, domain: 'sport', frequency: 'daily', objective: 1, unit: 'fois', color: '#0f0', ...extra });
let seq = 0;
const log = (habitId, date, extra = {}) => ({ id: `l${++seq}`, habitId, date, completed: true, completedAt: `${date}T10:00:00.000Z`, ...extra });
const doneTask = (id, completedAt, extra = {}) => ({ id, name: `T ${id}`, domain: 'tech', completed: true, completedAt, ...extra });
const journal = (date) => ({ id: `j-${date}`, date, mood: 'good', accomplishments: [], difficulties: [], learnings: [], reflection: '', nextDayGoals: [], createdAt: `${date}T10:00:00.000Z` });
const goal = () => ({ id: 'g1', title: 'Objectif', description: '', domain: 'personal', priority: 'high', type: 'weekly', startDate: TODAY, endDate: TODAY, status: 'active', milestones: [], targetRate: 80 });
const days = (n, end = TODAY) => Array.from({ length: n }, (_, i) => addDaysToDateKey(end, -(n - 1 - i)));
const met = (input) => evaluateBadgeConditions(input, TODAY, TZ);

test('P2-04 : séries (aura_montante 3, streak_7, streak_30, streak_100) sur jours locaux consécutifs', () => {
  const streakOf = (n) => met({ habits: [habit('a')], habitLogs: days(n).map(d => log('a', d)) });
  assert.equal(streakOf(2).has('aura_montante'), false);
  assert.ok(streakOf(3).has('aura_montante'));
  assert.equal(streakOf(6).has('streak_7'), false);
  assert.ok(streakOf(7).has('streak_7'));
  assert.equal(streakOf(29).has('streak_30'), false);
  assert.ok(streakOf(30).has('streak_30'));
  assert.equal(streakOf(99).has('streak_100'), false);
  assert.ok(streakOf(100).has('streak_100'));
  // Un trou casse la série.
  const gap = met({ habits: [habit('a')], habitLogs: ['2026-11-27', '2026-11-28', '2026-11-30'].map(d => log('a', d)) });
  assert.equal(gap.has('aura_montante'), false);
  // Les tâches comptent au jour local de complétion : 22:30Z le 29 = 23:30 le 29 à Paris (série 28-29-30),
  // 23:30Z le 29 = 00:30 le 30 à Paris (le 29 reste vide : pas de série).
  const withMiddle = (iso) => met({ tasks: [doneTask('t1', '2026-11-28T10:00:00.000Z'), doneTask('t2', iso), doneTask('t3', '2026-11-30T10:00:00.000Z')] });
  assert.ok(withMiddle('2026-11-29T22:30:00.000Z').has('aura_montante'));
  assert.equal(withMiddle('2026-11-29T23:30:00.000Z').has('aura_montante'), false);
});

test('P2-04 : semaine et mois parfaits (toutes les habitudes quotidiennes, 7 / 30 jours jusqu\'à aujourd\'hui)', () => {
  const habits = [habit('a'), habit('b'), habit('w', { frequency: 'weekly' })];
  const full = (n) => days(n).flatMap(d => [log('a', d), log('b', d)]);
  assert.ok(met({ habits, habitLogs: full(7) }).has('perfect_week'), 'l\'habitude hebdomadaire n\'est pas exigée');
  const missing = full(7).filter(l => !(l.habitId === 'b' && l.date === '2026-11-28'));
  assert.equal(met({ habits, habitLogs: missing }).has('perfect_week'), false);
  assert.equal(met({ habits, habitLogs: full(29) }).has('perfect_month'), false);
  assert.ok(met({ habits, habitLogs: full(30) }).has('perfect_month'));
  assert.equal(met({ habits: [habit('w', { frequency: 'weekly' })], habitLogs: [] }).has('perfect_week'), false, 'sans habitude quotidienne : rien');
});

test('P2-04 : Guerrier du Dimanche (dernier samedi et dimanche parfaits) et Insubmersible (hier incomplet, aujourd\'hui parfait)', () => {
  const habits = [habit('a'), habit('b')];
  const weekend = ['2026-11-28', '2026-11-29'].flatMap(d => [log('a', d), log('b', d)]);
  assert.ok(met({ habits, habitLogs: weekend }).has('guerrier_dimanche'));
  assert.equal(met({ habits, habitLogs: weekend.slice(1) }).has('guerrier_dimanche'), false);
  // Le dimanche de référence est le dernier dimanche ≤ aujourd'hui : un dimanche 6 décembre l'utilise.
  assert.ok(evaluateBadgeConditions({ habits, habitLogs: ['2026-12-05', '2026-12-06'].flatMap(d => [log('a', d), log('b', d)]) }, '2026-12-06', TZ).has('guerrier_dimanche'));

  const today = [log('a', TODAY), log('b', TODAY)];
  assert.ok(met({ habits, habitLogs: [...today, log('a', '2026-11-30')] }).has('insubmersible'));
  assert.equal(met({ habits, habitLogs: [...today, log('a', '2026-11-30'), log('b', '2026-11-30')] }).has('insubmersible'), false, 'hier parfait');
  assert.equal(met({ habits, habitLogs: [log('a', TODAY)] }).has('insubmersible'), false, 'aujourd\'hui incomplet');
});

test('P2-04 : Centurion (100) et Titan (500) actions validées, habitudes + tâches, sans doublon d\'occurrence', () => {
  const tasks = (n) => Array.from({ length: n }, (_, i) => doneTask(`t${i}`, NOW));
  assert.equal(met({ tasks: tasks(99) }).has('activities_100'), false);
  assert.ok(met({ tasks: tasks(100) }).has('activities_100'));
  assert.ok(met({ tasks: tasks(500) }).has('activities_500'));
  // 90 tâches + 10 occurrences d'habitude (un doublon de log ignoré, un log décoché ignoré).
  const logs = days(10).map(d => log('a', d));
  const mixed = { habits: [habit('a')], tasks: tasks(90), habitLogs: [...logs, { ...logs[0], id: 'dup' }, log('a', '2026-10-01', { completed: false })] };
  assert.ok(met(mixed).has('activities_100'));
  assert.equal(met({ ...mixed, tasks: tasks(89) }).has('activities_100'), false);
  // Tâche non terminée ignorée.
  assert.equal(met({ tasks: [...tasks(99), { ...doneTask('x', NOW), completed: false }] }).has('activities_100'), false);
});

test('P2-04 : Polyvalent (5 domaines) et Spécialiste (30 validations dans un domaine)', () => {
  const domains = ['tech', 'sport', 'english', 'finance', 'university'];
  const five = domains.map((d, i) => doneTask(`t${i}`, NOW, { domain: d }));
  assert.ok(met({ tasks: five }).has('polyvalent'));
  assert.equal(met({ tasks: five.slice(1) }).has('polyvalent'), false);
  const thirty = Array.from({ length: 30 }, (_, i) => doneTask(`s${i}`, NOW, { domain: 'english' }));
  assert.ok(met({ tasks: thirty }).has('specialiste'));
  assert.equal(met({ tasks: thirty.slice(1) }).has('specialiste'), false);
  // Les habitudes comptent dans leur domaine.
  const h = habit('fin', { domain: 'finance' });
  assert.ok(met({ habits: [h], habitLogs: days(30).map(d => log('fin', d)) }).has('specialiste'));
});

test('P2-04 : Scribe (10 jours de journal) et Pleine Conscience (7 jours de suite)', () => {
  assert.equal(met({ journalEntries: days(9).map(journal) }).has('scribe'), false);
  assert.ok(met({ journalEntries: days(10).map(journal) }).has('scribe'));
  assert.ok(met({ journalEntries: days(7).map(journal) }).has('pleine_conscience'));
  assert.equal(met({ journalEntries: days(6).map(journal) }).has('pleine_conscience'), false);
  const broken = days(8).filter((_, i) => i !== 3).map(journal);
  assert.equal(met({ journalEntries: broken }).has('pleine_conscience'), false);
});

test('P2-04 : Architecte (5 habitudes) et Visionnaire (un objectif)', () => {
  assert.equal(met({ habits: ['a', 'b', 'c', 'd'].map(id => habit(id)) }).has('architecte'), false);
  assert.ok(met({ habits: ['a', 'b', 'c', 'd', 'e'].map(id => habit(id)) }).has('architecte'));
  assert.equal(met({ goals: [] }).has('visionnaire'), false);
  assert.ok(met({ goals: [goal()] }).has('visionnaire'));
});

test('P2-04 : Lève-tôt (avant 7 h) et Oiseau de nuit (23 h ou plus), à l\'heure locale', () => {
  // 05:30Z = 06:30 à Paris (hiver) ; 06:00Z = 07:00 (pas lève-tôt) ; 22:15Z = 23:15 ; 21:59Z = 22:59.
  assert.ok(met({ tasks: [doneTask('a', '2026-11-20T05:30:00.000Z')] }).has('early_bird'));
  assert.equal(met({ tasks: [doneTask('a', '2026-11-20T06:00:00.000Z')] }).has('early_bird'), false);
  assert.ok(met({ tasks: [doneTask('a', '2026-11-20T22:15:00.000Z')] }).has('night_owl'));
  assert.equal(met({ tasks: [doneTask('a', '2026-11-20T21:59:00.000Z')] }).has('night_owl'), false);
  // Été (UTC+2) : 04:30Z = 06:30 ; habitude validée.
  assert.ok(met({ habits: [habit('a')], habitLogs: [log('a', '2026-06-10', { completedAt: '2026-06-10T04:30:00.000Z' })] }).has('early_bird'));
  // Même instant 06:00Z lu en UTC : 06:00 -> lève-tôt (le fuseau est bien appliqué).
  assert.ok(evaluateBadgeConditions({ tasks: [doneTask('a', '2026-11-20T06:00:00.000Z')] }, TODAY, 'UTC').has('early_bird'));
});

test('P2-04 : Chasseur de Pénalités retiré (jamais attribué) ; données vides → aucun badge', () => {
  assert.ok(RETIRED_BADGE_TYPES.has('chasseur_penalites'));
  assert.equal(met({}).size, 0);
  // Joueur très actif : tout sauf le badge retiré.
  const habits = ['a', 'b', 'c', 'd', 'e'].map(id => habit(id));
  const all = met({ habits, habitLogs: days(100).flatMap(d => habits.map(h => log(h.id, d))), goals: [goal()] });
  assert.equal(all.has('chasseur_penalites'), false);
  // Chaque badge défini et non retiré a une condition évaluée (aucun badge mort hors retirés).
  const definedTypes = BADGE_DEFINITIONS.map(d => d.type).filter(t => !RETIRED_BADGE_TYPES.has(t));
  assert.equal(definedTypes.length, 18);
});

test('P2-04 : awardBadges idempotent, badges V1 conservés, aucune réattribution ni XP', () => {
  const v1Badge = { id: 'v1-random-id', type: 'scribe', earnedAt: '2025-03-01T08:00:00.000Z', icon: '✍️', color: 'x', description: 'V1' };
  const storage = { habits: ['a', 'b', 'c', 'd', 'e'].map(id => habit(id)), goals: [goal()], journalEntries: days(10).map(journal), badges: [v1Badge], xpEvents: [] };
  const first = awardBadges(storage, TODAY, NOW, TZ);
  assert.deepEqual(first.awarded.map(b => b.type).sort(), ['architecte', 'pleine_conscience', 'visionnaire']);
  assert.deepEqual(first.updatedStorage.badges[0], v1Badge, 'badge V1 intact (id, date, description)');
  assert.equal(first.updatedStorage.badges.filter(b => b.type === 'scribe').length, 1);
  assert.ok(first.awarded.every(b => b.earnedAt === NOW && b.id === `badge-${b.type}`));
  assert.deepEqual(first.updatedStorage.xpEvents, [], 'aucun XPEvent');
  assert.deepEqual(storage.badges, [v1Badge], 'entrée non modifiée');

  const second = awardBadges(first.updatedStorage, TODAY, '2026-12-02T10:00:00.000Z', TZ);
  assert.equal(second.awarded.length, 0);
  assert.equal(second.updatedStorage, first.updatedStorage, 'même objet si rien de nouveau');
  // Un badge possédé reste possédé même si sa condition n'est plus remplie (habitudes supprimées).
  const after = awardBadges({ ...first.updatedStorage, habits: [] }, TODAY, NOW, TZ);
  assert.equal(after.awarded.length, 0);
  assert.ok(after.updatedStorage.badges.some(b => b.type === 'architecte'));
});

test('P2-04 transaction : le badge est écrit avec l\'action déclencheuse, une seule fois', async () => {
  // Stockage initial vidé de ses données d'exemple (encore présentes : P2-05 point 8 non livré).
  const base = { ...createInitialStorage(), habitLogs: [], tasks: [], journalEntries: [], goals: [], sessions: [], badges: [] };
  base.habits = ['a', 'b', 'c', 'd'].map(id => habit(id));
  localStorage.setItem(STORAGE_KEY, JSON.stringify(base));

  const addHabitWithBadges = (id) => (prev) =>
    awardBadges({ ...prev, habits: [...prev.habits, habit(id)] }, TODAY, NOW).updatedStorage;

  let react = null;
  const res = await runStorageUpdate(addHabitWithBadges('e'), next => { react = next; });
  assert.deepEqual(res, { success: true });
  const disk = JSON.parse(localStorage.getItem(STORAGE_KEY));
  assert.equal(disk.habits.length, 5);
  assert.deepEqual(disk.badges.map(b => b.type), ['architecte']);
  assert.deepEqual(react.badges.map(b => b.type), ['architecte']);

  const res2 = await runStorageUpdate(addHabitWithBadges('f'), () => {});
  assert.equal(res2.success, true);
  assert.equal(JSON.parse(localStorage.getItem(STORAGE_KEY)).badges.length, 1, 'pas de doublon');

  // Action refusée (invariant violé) : ni l'action ni le badge ne sont écrits.
  const before = localStorage.getItem(STORAGE_KEY);
  const failing = await runStorageUpdate(
    prev => awardBadges({ ...prev, goals: [goal()], quests: [{ id: 'dup' }, { id: 'dup' }] }, TODAY, NOW).updatedStorage,
    () => {}
  );
  assert.equal(failing.success, false);
  assert.equal(localStorage.getItem(STORAGE_KEY), before);
});

test('P2-04 rendu : BadgeNotification affiche le badge obtenu', () => {
  const { awarded } = awardBadges({ goals: [goal()] }, TODAY, NOW, TZ);
  const html = ReactDOMServer.renderToStaticMarkup(React.createElement(BadgeNotification, { badge: awarded[0], onClose() {} }));
  assert.match(html, /Visionnaire/);
});
