/**
 * Mission P2-02 (2026-12-01) — Statistiques lues depuis les données V3, pénalités retirées (A6).
 * 1. Modèle pur buildStatisticsView : totaux, jours locaux, séries, dédoublonnage, habitudes supprimées.
 * 2. Rendu réel de l'écran : aucune mention de pénalité, état vide, valeurs V3 affichées.
 */
import { createServer } from 'vite';
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import * as ReactDOMServer from 'react-dom/server';

const viteServer = await createServer({
  server: { middlewareMode: true },
  optimizeDeps: { noDiscovery: true },
  logLevel: 'error'
});

const model = await viteServer.ssrLoadModule('./src/app/utils/statisticsModel.ts');
const screen = await viteServer.ssrLoadModule('./src/app/components/Statistics.tsx');
const { buildStatisticsView } = model;
const { Statistics } = screen;

after(async () => { await viteServer.close(); });

const TODAY = '2026-12-01';
// Midi UTC : même jour local pour tout fuseau entre UTC-11 et UTC+11.
const at = (date) => `${date}T12:00:00.000Z`;

const habit = (id, domain = 'sport') => ({ id, name: `H-${id}`, domain, frequency: 'daily', objective: 1, unit: 'fois', color: '#fff' });
const log = (habitId, date, completed = true) => ({ id: `${habitId}-${date}-${completed}`, habitId, date, completed });
const xp = (value, date, type = 'habit_completion') => ({ id: `xp-${value}-${date}-${Math.random()}`, type, value, timestamp: at(date) });
const empty = () => ({ habits: [], habitLogs: [], tasks: [], xpEvents: [], quests: [], archivedQuests: [] });

test('P2-02 modèle : données vides → état vide, zéros partout', () => {
  const v = buildStatisticsView(empty(), TODAY, 7);
  assert.equal(v.isEmpty, true);
  assert.equal(v.days.length, 7);
  assert.equal(v.days[6].date, TODAY);
  assert.equal(v.days[0].date, '2026-11-25');
  assert.equal(v.currentStreak, 0);
  assert.equal(v.longestStreak, 0);
  assert.equal(v.todayRate, 0);
});

test('P2-02 modèle : XP total = somme des XPEvents, XP par jour local, période 30 j', () => {
  const input = { ...empty(), xpEvents: [xp(15, TODAY), xp(25, TODAY, 'task_completion'), xp(40, '2026-11-20', 'quest_bonus'), xp(10, '2026-10-01')] };
  const v7 = buildStatisticsView(input, TODAY, 7);
  assert.equal(v7.totalXp, 90);
  assert.equal(v7.periodXp, 40);
  assert.equal(v7.days[6].xp, 40);
  const v30 = buildStatisticsView(input, TODAY, 30);
  assert.equal(v30.days.length, 30);
  assert.equal(v30.periodXp, 80);
  assert.equal(v30.isEmpty, false);
});

test('P2-02 modèle : une validation par (habitude, jour), logs décochés et habitudes supprimées ignorés', () => {
  const input = {
    ...empty(),
    habits: [habit('a'), habit('b', 'university')],
    habitLogs: [
      log('a', TODAY), log('a', TODAY), // doublon
      log('b', TODAY, false),           // décoché
      log('ghost', TODAY),              // habitude supprimée
      log('b', '2026-11-30'),
    ],
  };
  const v = buildStatisticsView(input, TODAY, 7);
  assert.equal(v.habitsToday, 1);
  assert.equal(v.habitCount, 2);
  assert.equal(v.todayRate, 50);
  assert.equal(v.totalHabitCompletions, 2);
  const rowA = v.habitRows.find(r => r.habit.id === 'a');
  assert.equal(rowA.completedInPeriod, 1);
  assert.equal(rowA.periodRate, 14);
  assert.deepEqual(v.domainRows.map(r => [r.domain, r.count]), [['university', 1], ['sport', 1]], 'égalité : ordre alphabétique des libellés (Études, Sport)');
  assert.equal(v.domainRows.find(r => r.domain === 'university').label, 'Études');
});

test('P2-02 modèle : séries sur jours actifs (habitude ou tâche), aujourd\'hui vide n\'interrompt pas la série', () => {
  const input = {
    ...empty(),
    habits: [habit('a')],
    habitLogs: [log('a', '2026-11-30'), log('a', '2026-11-29'), log('a', '2026-11-20'), log('a', '2026-11-21'), log('a', '2026-11-22'), log('a', '2026-11-23')],
    tasks: [{ id: 't1', name: 'T', domain: 'tech', completed: true, completedAt: at('2026-11-28') }],
  };
  const v = buildStatisticsView(input, TODAY, 7);
  assert.equal(v.currentStreak, 3, '28 (tâche), 29, 30 ; aujourd\'hui encore vide');
  assert.equal(v.longestStreak, 4);
  assert.equal(v.totalTasksCompleted, 1);

  const withToday = buildStatisticsView({ ...input, habitLogs: [...input.habitLogs, log('a', TODAY)] }, TODAY, 7);
  assert.equal(withToday.currentStreak, 4);

  const broken = buildStatisticsView({ ...input, tasks: [], habitLogs: [log('a', '2026-11-29')] }, TODAY, 7);
  assert.equal(broken.currentStreak, 0, 'hier vide : la série est interrompue, sans aucune sanction');
});

test('P2-02 modèle : quêtes réclamées comptées une fois (actives + archives)', () => {
  const q = (id, status) => ({ id, status });
  const v = buildStatisticsView({ ...empty(), quests: [q('1', 'claimed'), q('2', 'active'), q('3', 'declined')], archivedQuests: [q('1', 'claimed'), q('4', 'claimed'), q('5', 'expired')] }, TODAY, 7);
  assert.equal(v.questsClaimed, 2);
});

const render = (props) => ReactDOMServer.renderToStaticMarkup(
  React.createElement(Statistics, { ...empty(), badges: [], onNavigate: () => {}, today: TODAY, ...props })
);

test('P2-02 rendu : aucune pénalité affichée, état vide présent sans données', () => {
  const html = render({});
  assert.match(html, /Aucune donnée pour l&#x27;instant/);
  assert.doesNotMatch(html, /[Pp]énalit/);
});

test('P2-02 rendu : valeurs V3 affichées (XP total, habitudes du jour, quêtes, domaine)', () => {
  const html = render({
    habits: [habit('a'), habit('b')],
    habitLogs: [log('a', TODAY)],
    xpEvents: [xp(15, TODAY), xp(30, '2026-11-30', 'quest_bonus')],
    archivedQuests: [{ id: 'q', status: 'claimed' }],
  });
  assert.doesNotMatch(html, /Aucune donnée/);
  assert.doesNotMatch(html, /[Pp]énalit/);
  assert.match(html, />45</);
  assert.match(html, /1 \/ 2 habitudes validées/);
  assert.match(html, /quêtes réclamées/);
  assert.match(html, /H-a/);
  assert.match(html, /Sport/);
});
