/**
 * Test Runner AURA V3 — Mission P0-03
 * Date calendaire locale unique "YYYY-MM-DD" (fuseau du navigateur), sans supposer qu'un jour fait 24 h.
 *
 * Contrôle du fuseau : chaque test fixe lui-même le fuseau du processus (process.env.TZ, pris en compte
 * à chaud par Node 22 pour Date et Intl) et l'instant courant (Date simulée). Aucune variable TZ n'est
 * nécessaire au lancement : `npm test` ou `node --test test_p003_local_dates.mjs` exécutent tous les cas.
 * Chaque scénario vérifie d'abord que le fuseau demandé est effectivement actif (sinon il échoue).
 */
import { createServer } from 'vite';
import test, { after } from 'node:test';
import assert from 'node:assert/strict';

const viteServer = await createServer({
  server: { middlewareMode: true },
  optimizeDeps: { noDiscovery: true }
});

const dateUtils = await viteServer.ssrLoadModule('./src/app/utils/dateUtils.ts');
const engineModule = await viteServer.ssrLoadModule('./src/app/utils/questContributionEngine.ts');
const penaltyModule = await viteServer.ssrLoadModule('./src/app/utils/penaltyUtils.ts');
const goalModule = await viteServer.ssrLoadModule('./src/app/utils/goalUtils.ts');

const { getTodayDate, getDateRange, getDaysDifference, formatDate, toLocalDateKey, getLocalTimeZone } = dateUtils;
const { applyCompleteHabit, applyUncompleteHabit } = engineModule;
const { calculatePenalties } = penaltyModule;
const { calculateGoalProgress, createMonthlyGoal } = goalModule;

after(async () => {
  await viteServer.close();
});

const RealDate = Date;
const ORIGINAL_TZ = process.env.TZ;

/**
 * Exécute fn avec le fuseau `timeZone` et l'instant courant `nowIso` (UTC).
 * Vérifie que le fuseau est effectif avant d'exécuter fn.
 */
function withClock(timeZone, nowIso, fn) {
  const fixed = RealDate.parse(nowIso);
  class FakeDate extends RealDate {
    constructor(...args) {
      if (args.length === 0) super(fixed);
      else super(...args);
    }
    static now() {
      return fixed;
    }
  }
  process.env.TZ = timeZone;
  globalThis.Date = FakeDate;
  try {
    assert.equal(
      new Intl.DateTimeFormat().resolvedOptions().timeZone,
      timeZone,
      `le fuseau ${timeZone} n'est pas actif dans ce processus`
    );
    return fn();
  } finally {
    globalThis.Date = RealDate;
    if (ORIGINAL_TZ === undefined) delete process.env.TZ;
    else process.env.TZ = ORIGINAL_TZ;
  }
}

function assertConsecutiveKeys(keys) {
  assert.equal(new Set(keys).size, keys.length, `doublon dans ${keys.join(', ')}`);
  for (let i = 1; i < keys.length; i++) {
    const [py, pm, pd] = keys[i - 1].split('-').map(Number);
    const [cy, cm, cd] = keys[i].split('-').map(Number);
    const diff = (RealDate.UTC(cy, cm - 1, cd) - RealDate.UTC(py, pm - 1, pd)) / 86400000;
    assert.equal(diff, 1, `trou ou inversion entre ${keys[i - 1]} et ${keys[i]}`);
  }
}

function createHabitStorage() {
  return {
    version: 3,
    habits: [{ id: 'h_p003', name: 'Habitude test', domain: 'health' }],
    habitLogs: [],
    xpEvents: [],
    quests: [],
    tasks: [],
    sessions: [],
    journalEntries: [],
    projects: []
  };
}

// ---------------------------------------------------------------------------
// 1. Minuit à Paris
// ---------------------------------------------------------------------------

test('P0-03 #1 Europe/Paris 00:30 (hiver, 23:30 UTC la veille) : getTodayDate et toLocalDateKey renvoient le jour local', () => {
  withClock('Europe/Paris', '2026-11-28T23:30:00.000Z', () => {
    assert.equal(new Date().getHours(), 0, 'horloge simulée : 00 h locale attendue');
    assert.equal(getTodayDate(), '2026-11-29');
    assert.equal(toLocalDateKey(), '2026-11-29');
    assert.equal(toLocalDateKey(new Date()), '2026-11-29');
    assert.equal(toLocalDateKey(new Date('2026-11-28T23:30:00.000Z'), 'Europe/Paris'), '2026-11-29');
    assert.equal(getLocalTimeZone(), 'Europe/Paris');
  });
});

test('P0-03 #2 Europe/Paris 00:30 (été, 22:30 UTC la veille) : getTodayDate renvoie le jour local', () => {
  withClock('Europe/Paris', '2026-07-14T22:30:00.000Z', () => {
    assert.equal(new Date().getHours(), 0, 'horloge simulée : 00 h locale attendue');
    assert.equal(getTodayDate(), '2026-07-15');
    assert.equal(toLocalDateKey(new Date(), 'Europe/Paris'), '2026-07-15');
  });
});

// ---------------------------------------------------------------------------
// 2. Changements d'heure 2026 (Europe/Paris)
// ---------------------------------------------------------------------------

test('P0-03 #3 Passage à l\'heure d\'été 2026-03-29 : getDateRange(7) = 7 jours locaux consécutifs', () => {
  // 2026-04-01 00:30 CEST
  withClock('Europe/Paris', '2026-03-31T22:30:00.000Z', () => {
    const range = getDateRange(7);
    assert.deepEqual(range, [
      '2026-03-26', '2026-03-27', '2026-03-28', '2026-03-29', '2026-03-30', '2026-03-31', '2026-04-01'
    ]);
    assertConsecutiveKeys(range);
  });
  // Même semaine, vue à midi local
  withClock('Europe/Paris', '2026-04-01T10:00:00.000Z', () => {
    const range = getDateRange(7);
    assert.equal(range.length, 7);
    assert.equal(range[6], '2026-04-01');
    assertConsecutiveKeys(range);
  });
});

test('P0-03 #4 Passage à l\'heure d\'hiver 2026-10-25 : getDateRange(7) = 7 jours locaux consécutifs', () => {
  // 2026-10-28 00:30 CET
  withClock('Europe/Paris', '2026-10-27T23:30:00.000Z', () => {
    const range = getDateRange(7);
    assert.deepEqual(range, [
      '2026-10-22', '2026-10-23', '2026-10-24', '2026-10-25', '2026-10-26', '2026-10-27', '2026-10-28'
    ]);
    assertConsecutiveKeys(range);
  });
  // Le jour même du changement, à 00:30 CEST (22:30 UTC la veille)
  withClock('Europe/Paris', '2026-10-24T22:30:00.000Z', () => {
    const range = getDateRange(7);
    assert.equal(range[6], '2026-10-25');
    assertConsecutiveKeys(range);
  });
});

test('P0-03 #5 getDaysDifference compte des jours calendaires autour des changements d\'heure', () => {
  withClock('Europe/Paris', '2026-11-28T12:00:00.000Z', () => {
    assert.equal(getDaysDifference('2026-03-28', '2026-03-30'), 2);
    assert.equal(getDaysDifference('2026-03-30', '2026-03-28'), 2);
    assert.equal(getDaysDifference('2026-03-29', '2026-03-30'), 1);
    assert.equal(getDaysDifference('2026-10-24', '2026-10-26'), 2);
    assert.equal(getDaysDifference('2026-10-25', '2026-10-26'), 1);
    assert.equal(getDaysDifference('2026-10-25', '2026-10-25'), 0);
  });
  withClock('America/Los_Angeles', '2026-11-28T12:00:00.000Z', () => {
    // Changements d'heure américains : 2026-03-08 et 2026-11-01
    assert.equal(getDaysDifference('2026-03-07', '2026-03-09'), 2);
    assert.equal(getDaysDifference('2026-10-31', '2026-11-02'), 2);
  });
});

// ---------------------------------------------------------------------------
// 3. Fuseaux extrêmes : même instant, jours différents
// ---------------------------------------------------------------------------

test('P0-03 #6 Pacific/Kiritimati (UTC+14) et America/Los_Angeles : même instant -> clés locales correctes', () => {
  const instantA = new Date('2026-11-28T10:30:00.000Z');
  assert.equal(toLocalDateKey(instantA, 'Pacific/Kiritimati'), '2026-11-29');
  assert.equal(toLocalDateKey(instantA, 'America/Los_Angeles'), '2026-11-28');
  assert.equal(toLocalDateKey(instantA, 'UTC'), '2026-11-28');

  const instantB = new Date('2026-11-28T07:30:00.000Z');
  assert.equal(toLocalDateKey(instantB, 'Pacific/Kiritimati'), '2026-11-28');
  assert.equal(toLocalDateKey(instantB, 'America/Los_Angeles'), '2026-11-27');

  withClock('Pacific/Kiritimati', '2026-11-28T10:30:00.000Z', () => {
    assert.equal(getTodayDate(), '2026-11-29');
    assert.equal(getDateRange(1)[0], '2026-11-29');
  });
  withClock('America/Los_Angeles', '2026-11-28T07:30:00.000Z', () => {
    assert.equal(getTodayDate(), '2026-11-27');
    assert.equal(getDateRange(2).join(','), '2026-11-26,2026-11-27');
  });
});

// ---------------------------------------------------------------------------
// 4. formatDate
// ---------------------------------------------------------------------------

test('P0-03 #7 formatDate : « Aujourd\'hui » et « Hier » selon le jour local, libellé du bon jour', () => {
  withClock('Europe/Paris', '2026-11-28T23:30:00.000Z', () => {
    assert.equal(formatDate('2026-11-29'), 'Aujourd\'hui');
    assert.equal(formatDate('2026-11-28'), 'Hier');
  });
  withClock('America/Los_Angeles', '2026-11-28T20:00:00.000Z', () => {
    // 2026-11-10 est un mardi ; une clé lue comme minuit UTC donnerait « lundi 9 novembre » ici
    const label = formatDate('2026-11-10');
    assert.match(label, /mardi/);
    assert.match(label, /\b10\b/);
  });
});

// ---------------------------------------------------------------------------
// 5. Habitudes : date par défaut
// ---------------------------------------------------------------------------

test('P0-03 #8 applyCompleteHabit sans customDate à 00:30 heure de Paris -> habitLog daté du jour local', () => {
  withClock('Europe/Paris', '2026-11-28T23:30:00.000Z', () => {
    const storage = createHabitStorage();
    const result = applyCompleteHabit(storage, 'h_p003');
    assert.equal(storage.habitLogs.length, 1);
    assert.equal(storage.habitLogs[0].date, '2026-11-29');
    assert.equal(storage.habitLogs[0].completed, true);
    // Les instants restent en UTC ISO
    assert.equal(storage.habitLogs[0].completedAt, '2026-11-28T23:30:00.000Z');
    assert.equal(result.xpEvent.timestamp, '2026-11-28T23:30:00.000Z');

    // Le décochage sans customDate retrouve la même occurrence locale
    const undo = applyUncompleteHabit(storage, 'h_p003');
    assert.equal(undo.revokedActionId, result.actionId);
    assert.equal(storage.habitLogs[0].completed, false);
  });
});

// ---------------------------------------------------------------------------
// 6. Utilitaires calendaires convertis (pénalités, objectifs)
// ---------------------------------------------------------------------------

test('P0-03 #9 calculatePenalties : jours manqués consécutifs autour des changements d\'heure (Los Angeles, Paris)', () => {
  withClock('America/Los_Angeles', '2026-03-10T20:00:00.000Z', () => {
    const activity = { id: 'a1', createdAt: '2026-01-01T00:00:00.000Z', penaltyDays: 3, penaltyIncrease: 10 };
    const penalties = calculatePenalties([activity], [], '2026-03-10');
    assert.deepEqual(penalties.map(p => p.missedDate), ['2026-03-09', '2026-03-08', '2026-03-07']);
    assert.deepEqual(penalties.map(p => p.endDate), ['2026-03-12', '2026-03-11', '2026-03-10']);
  });
  withClock('America/Los_Angeles', '2026-11-02T20:00:00.000Z', () => {
    const activity = { id: 'a1', createdAt: '2026-01-01T00:00:00.000Z', penaltyDays: 3, penaltyIncrease: 10 };
    const penalties = calculatePenalties([activity], [], '2026-11-02');
    assert.deepEqual(penalties.map(p => p.missedDate), ['2026-11-01', '2026-10-31', '2026-10-30']);
  });
  withClock('Europe/Paris', '2026-10-26T10:00:00.000Z', () => {
    const activity = { id: 'a1', createdAt: '2026-01-01T00:00:00.000Z', penaltyDays: 3, penaltyIncrease: 10 };
    const penalties = calculatePenalties([activity], [], '2026-10-26');
    assert.deepEqual(penalties.map(p => p.missedDate), ['2026-10-25', '2026-10-24', '2026-10-23']);
    assert.deepEqual(penalties.map(p => p.endDate), ['2026-10-28', '2026-10-27', '2026-10-26']);
  });
});

test('P0-03 #10 Objectifs : période mensuelle en jours locaux, parcours sans doublon au changement d\'heure', () => {
  withClock('Europe/Paris', '2026-03-01T00:30:00.000Z', () => {
    const goal = createMonthlyGoal(80);
    assert.equal(goal.startDate, '2026-03-01');
    assert.equal(goal.endDate, '2026-03-31');

    const activity = { id: 'a1', createdAt: '2026-01-01T00:00:00.000Z' };
    const logs = [];
    for (let day = 1; day <= 31; day++) {
      logs.push({ activityId: 'a1', date: `2026-03-${String(day).padStart(2, '0')}`, completed: true });
    }
    const progress = calculateGoalProgress(goal, [activity], logs);
    assert.equal(progress.total, 31);
    assert.equal(progress.current, 31);
    assert.equal(progress.rate, 100);
  });
});
