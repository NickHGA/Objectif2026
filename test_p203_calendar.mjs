/**
 * Mission P2-03 (2026-12-01) — Calendrier V3.
 * 1. Modèle pur calendarModel : chaque type d'élément au bon jour local (fuseau explicite Europe/Paris).
 * 2. Mois de mars et d'octobre 2026 (changements d'heure du 29 mars et du 25 octobre).
 * 3. Rendu réel de la vue et du détail du jour (SSR) : semaine du lundi, données V3 affichées.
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

const model = await viteServer.ssrLoadModule('./src/app/utils/calendarModel.ts');
const viewModule = await viteServer.ssrLoadModule('./src/app/components/CalendarView.tsx');
const modalModule = await viteServer.ssrLoadModule('./src/app/components/DayDetailModal.tsx');
const { buildCalendarDay, buildCalendarMonth, buildCalendarIndex, shiftMonth } = model;
const { CalendarView } = viewModule;
const { DayDetailModal } = modalModule;

after(async () => { await viteServer.close(); });

const TZ = 'Europe/Paris';
const TODAY = '2026-12-01';

const habit = (id) => ({ id, name: `Habitude ${id}`, domain: 'sport', frequency: 'daily', objective: 1, unit: 'fois', color: '#0f0' });
const task = (id, extra = {}) => ({ id, name: `Tâche ${id}`, domain: 'tech', completed: false, ...extra });
const session = (id, startTime) => ({ id, title: `Session ${id}`, domain: 'tech', type: 'practice', startTime, duration: 25 });
const journal = (id, date) => ({ id, date, mood: 'good', accomplishments: [], difficulties: [], learnings: [], reflection: `Note ${id}`, nextDayGoals: [], createdAt: `${date}T10:00:00.000Z` });
const dailyQuest = (id, acceptedAtUtc, rolloverCount = 0, extra = {}) => ({
  id, title: `Quête ${id}`, description: '', type: 'daily', rank: 'E', status: 'active', criteria: [],
  reward: { totalAnnouncedXp: 25, auraShards: 5 }, createdAtUtc: acceptedAtUtc, acceptedAtUtc,
  lastProcessedDateLocal: '2026-01-01', rolloverCount, timezone: TZ, ...extra
});
const empty = () => ({ habits: [], habitLogs: [], tasks: [], journalEntries: [], sessions: [], quests: [], archivedQuests: [] });
const datesOf = (index, pick) => [...index.values()].filter(d => pick(d).length > 0).map(d => d.date).sort();

test('P2-03 : un événement à 23:30 locale reste sur son jour local (pas le jour UTC suivant ni précédent)', () => {
  // Été (UTC+2) : 21:30Z = 23:30 à Paris le 15 juin.
  const lateSummer = '2026-06-15T21:30:00.000Z';
  // Hiver (UTC+1) : 22:30Z = 23:30 à Paris le 15 janvier.
  const lateWinter = '2026-01-15T22:30:00.000Z';
  // Juste après minuit local (00:30 le 16 juin) = 22:30Z le 15 juin en UTC : jour local 16.
  const earlyLocal = '2026-06-15T22:30:00.000Z';
  const input = {
    ...empty(),
    sessions: [session('s1', lateSummer), session('s2', lateWinter), session('s3', earlyLocal)],
    tasks: [task('t1', { deadline: '2026-06-20', completed: true, completedAt: lateSummer })],
    quests: [dailyQuest('q1', lateSummer)],
  };
  const idx = buildCalendarIndex(input, TODAY, TZ);
  assert.deepEqual(idx.get('2026-06-15').sessions.map(s => s.sessionId), ['s1']);
  assert.deepEqual(idx.get('2026-06-16').sessions.map(s => s.sessionId), ['s3']);
  assert.deepEqual(idx.get('2026-01-15').sessions.map(s => s.sessionId), ['s2']);
  assert.equal(idx.get('2026-01-16'), undefined);
  // Tâche terminée à 23:30 locale le 15, échéance le 20 : deux entrées, chacune sur son jour.
  assert.deepEqual(idx.get('2026-06-15').tasks.map(t => t.kind), ['completed']);
  assert.deepEqual(idx.get('2026-06-20').tasks.map(t => [t.kind, t.completed]), [['deadline', true]]);
  // Quête acceptée à 23:30 locale le 15.
  assert.deepEqual(idx.get('2026-06-15').quests.map(q => q.kind), ['accepted']);
  // Même instant dans un autre fuseau (UTC) : jour UTC, preuve que le fuseau est bien appliqué.
  assert.equal(buildCalendarIndex(input, TODAY, 'UTC').get('2026-06-15').sessions.length, 2);
});

test('P2-03 : mars 2026 (passage à l\'heure d\'été le 29) — grille du lundi et jours locaux', () => {
  const input = {
    ...empty(),
    sessions: [
      session('veille', '2026-03-28T22:30:00.000Z'), // 23:30 CET le 28
      session('jour', '2026-03-29T21:30:00.000Z'),   // 23:30 CEST le 29
    ],
    quests: [dailyQuest('q', '2026-03-28T20:00:00.000Z', 2)], // acceptée le 28, reportée les 29 et 30
  };
  const view = buildCalendarMonth(input, 2026, 3, TODAY, TZ);
  // 1er mars 2026 = dimanche : la grille commence le lundi 23 février.
  assert.equal(view.weeks[0][0].date, '2026-02-23');
  assert.equal(view.weeks[0][6].date, '2026-03-01');
  assert.equal(view.weeks[0][6].inMonth, true);
  assert.equal(view.weeks[0][0].inMonth, false);
  const cells = view.weeks.flat();
  assert.ok(view.weeks.every(w => w.length === 7));
  assert.equal(cells.filter(c => c.inMonth).length, 31);
  assert.equal(cells.at(-1).date, '2026-04-05'); // 31 mars = mardi → dimanche 5 avril
  // Aucun jour sauté ni doublé autour du changement d'heure.
  assert.equal(new Set(cells.map(c => c.date)).size, cells.length);
  const at = (d) => cells.find(c => c.date === d).day;
  assert.deepEqual(at('2026-03-28').sessions.map(s => s.sessionId), ['veille']);
  assert.deepEqual(at('2026-03-29').sessions.map(s => s.sessionId), ['jour']);
  assert.deepEqual(at('2026-03-28').quests.map(q => q.kind), ['accepted']);
  assert.deepEqual(at('2026-03-29').quests.map(q => [q.kind, q.rolloverIndex]), [['carried', 1]]);
  assert.deepEqual(at('2026-03-30').quests.map(q => [q.kind, q.rolloverIndex]), [['carried', 2]]);
  assert.equal(at('2026-03-31').quests.length, 0);
});

test('P2-03 : octobre 2026 (retour à l\'heure d\'hiver le 25) — grille du lundi et jours locaux', () => {
  const input = {
    ...empty(),
    sessions: [
      session('ete', '2026-10-24T21:30:00.000Z'),   // 23:30 CEST le 24
      session('hiver', '2026-10-25T22:30:00.000Z'), // 23:30 CET le 25
    ],
    journalEntries: [journal('j', '2026-10-25')],
    tasks: [task('t', { deadline: '2026-10-26' })],
  };
  const view = buildCalendarMonth(input, 2026, 10, TODAY, TZ);
  // 1er octobre 2026 = jeudi : la grille commence le lundi 28 septembre.
  assert.equal(view.weeks[0][0].date, '2026-09-28');
  assert.equal(view.weeks[0][3].date, '2026-10-01');
  const cells = view.weeks.flat();
  assert.equal(cells.filter(c => c.inMonth).length, 31);
  assert.equal(cells.at(-1).date, '2026-11-01'); // 31 octobre = samedi → dimanche 1er novembre
  assert.equal(new Set(cells.map(c => c.date)).size, cells.length);
  const at = (d) => cells.find(c => c.date === d).day;
  assert.deepEqual(at('2026-10-24').sessions.map(s => s.sessionId), ['ete']);
  assert.deepEqual(at('2026-10-25').sessions.map(s => s.sessionId), ['hiver']);
  assert.equal(at('2026-10-25').journal.length, 1);
  assert.deepEqual(at('2026-10-26').tasks.map(t => [t.kind, t.overdue]), [['deadline', true]]);
  assert.equal(at('2026-10-25').total, 2);
});

test('P2-03 : une tâche sans échéance est absente du calendrier, même terminée', () => {
  const input = {
    ...empty(),
    tasks: [
      task('sans', { completed: true, completedAt: '2026-11-10T10:00:00.000Z' }),
      task('vide', { deadline: '' }),
      task('avec', { deadline: '2026-11-12' }),
    ],
  };
  const idx = buildCalendarIndex(input, TODAY, TZ);
  const allTaskIds = [...idx.values()].flatMap(d => d.tasks.map(t => t.taskId));
  assert.deepEqual(allTaskIds, ['avec']);
  assert.equal(idx.get('2026-11-10'), undefined);
});

test('P2-03 : habitudes faites au jour du log (décochées et supprimées ignorées, sans doublon), journal, quêtes archivées', () => {
  const input = {
    ...empty(),
    habits: [habit('a'), habit('b')],
    habitLogs: [
      { id: 'l1', habitId: 'a', date: '2026-11-03', completed: true },
      { id: 'l2', habitId: 'a', date: '2026-11-03', completed: true },
      { id: 'l3', habitId: 'b', date: '2026-11-03', completed: false },
      { id: 'l4', habitId: 'supprimee', date: '2026-11-04', completed: true },
    ],
    journalEntries: [journal('j1', '2026-11-03')],
    quests: [dailyQuest('q1', '2026-11-03T08:00:00.000Z')],
    archivedQuests: [
      dailyQuest('q1', '2026-11-03T08:00:00.000Z'), // même id : compté une fois
      dailyQuest('q2', '2026-11-02T08:00:00.000Z', 1, { status: 'claimed' }),
      { ...dailyQuest('prop', '2026-11-03T08:00:00.000Z'), acceptedAtUtc: undefined, status: 'expired' }, // jamais acceptée
      { ...dailyQuest('main', '2026-11-03T08:00:00.000Z'), type: 'main' },
    ],
  };
  const day = buildCalendarDay(input, '2026-11-03', TODAY, TZ);
  assert.deepEqual(day.habits.map(h => h.habitId), ['a']);
  assert.equal(day.journal[0].reflection, 'Note j1');
  assert.deepEqual(day.quests.map(q => [q.questId, q.kind]).sort(), [['q1', 'accepted'], ['q2', 'carried']]);
  assert.equal(day.total, 4);
  assert.equal(buildCalendarDay(input, '2026-11-04', TODAY, TZ).total, 0);
  assert.deepEqual(datesOf(buildCalendarIndex(input, TODAY, TZ), d => d.quests), ['2026-11-02', '2026-11-03']);
});

test('P2-03 : navigation de mois (précédent / suivant à travers l\'année)', () => {
  assert.deepEqual(shiftMonth(2026, 1, -1), { year: 2025, month: 12 });
  assert.deepEqual(shiftMonth(2026, 12, 1), { year: 2027, month: 1 });
  assert.deepEqual(shiftMonth(2026, 3, 1), { year: 2026, month: 4 });
});

test('P2-03 rendu : vue mensuelle du lundi, jour courant marqué, pastilles et libellés par jour', () => {
  const data = { ...empty(), habits: [habit('a')], habitLogs: [{ id: 'l', habitId: 'a', date: '2026-12-01', completed: true }] };
  const html = ReactDOMServer.renderToStaticMarkup(
    React.createElement(CalendarView, { data, today: TODAY, onNavigate() {}, onSelectDate() {} })
  );
  assert.match(html, /décembre 2026/);
  const headers = [...html.matchAll(/role="columnheader"[^>]*>([^<]+)</g)].map(m => m[1]);
  assert.equal(headers.length, 7);
  assert.match(headers[0], /^lu/i);
  assert.match(headers[6], /^di/i);
  // 1er décembre 2026 = mardi : la grille commence le lundi 30 novembre.
  const firstCell = html.match(/data-date="([\d-]+)"/)[1];
  assert.equal(firstCell, '2026-11-30');
  assert.match(html, /data-date="2026-12-01" aria-label="2026-12-01 : 1 habitude\(s\)" aria-current="date"/);
  assert.equal((html.match(/aria-current="date"/g) || []).length, 1);
  assert.match(html, /Mois précédent/);
  assert.match(html, /Mois suivant/);
  assert.match(html, /Aujourd&#x27;hui|Aujourd'hui/);
  assert.doesNotMatch(html, /Raté|pénalit/i);
});

test('P2-03 rendu : détail du jour avec habitudes, tâches, journal, quêtes reportées et sessions', () => {
  const data = {
    ...empty(),
    habits: [habit('a')],
    habitLogs: [{ id: 'l', habitId: 'a', date: '2026-11-20', completed: true }],
    tasks: [task('t', { deadline: '2026-11-20' })],
    journalEntries: [journal('j', '2026-11-20')],
    quests: [dailyQuest('q', '2026-11-19T09:00:00.000Z', 1)],
    sessions: [session('s', '2026-11-20T09:00:00.000Z')],
  };
  const html = ReactDOMServer.renderToStaticMarkup(
    React.createElement(DayDetailModal, { date: '2026-11-20', data, today: TODAY, onClose() {}, onSaveNote() {} })
  );
  assert.match(html, /Habitude a/);
  assert.match(html, /Tâche t/);
  assert.match(html, /Échéance dépassée/);
  assert.match(html, /Note j/);
  assert.match(html, />Bien</);
  assert.match(html, /Quête q/);
  assert.match(html, /Reportée \(1\/1\)/);
  assert.match(html, /Session s/);
  assert.match(html, /25 min/);
});
