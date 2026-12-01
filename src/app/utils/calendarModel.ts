/**
 * Calendrier V3 (P2-03) — modèle pur, testé par test_p203_calendar.mjs.
 *
 * Chaque élément est rangé sur son jour LOCAL (P0-03) :
 * - habitude faite : `HabitLog.date` (déjà une clé de jour locale), logs décochés ignorés ;
 * - tâche : uniquement si elle a une échéance (`deadline`, clé "YYYY-MM-DD" du champ date) ; affichée au jour
 *   de l'échéance, et au jour local de `completedAt` si elle a été terminée un autre jour. Sans échéance : absente ;
 * - journal : `JournalEntry.date` ;
 * - quête quotidienne : jour local de `acceptedAtUtc` (acceptée), puis chacun des `rolloverCount` jours suivants
 *   (reportée, n-ième report) ;
 * - session : jour local de `startTime`.
 *
 * Les instants ISO sont convertis par isoToLocalDateKey (fuseau du navigateur, ou `timeZone` pour les tests).
 * La grille mensuelle commence le lundi ; l'arithmétique se fait en jours calendaires (aucun jour supposé de 24 h).
 */
import type { Habit, HabitLog } from '../types/habits';
import type { Task } from '../types/tasks';
import type { JournalEntry } from '../types/journal';
import type { Session } from '../types/sessions';
import type { Quest } from '../types/quests';
import { addDaysToDateKey, isoToLocalDateKey } from './dateUtils';

export interface CalendarInput {
  habits?: Habit[];
  habitLogs?: HabitLog[];
  tasks?: Task[];
  journalEntries?: JournalEntry[];
  sessions?: Session[];
  quests?: Quest[];
  archivedQuests?: Quest[];
}

export interface CalendarHabitItem { habitId: string; name: string; color?: string }
export interface CalendarTaskItem {
  taskId: string;
  name: string;
  /** 'deadline' : échéance ce jour ; 'completed' : terminée ce jour (échéance un autre jour). */
  kind: 'deadline' | 'completed';
  completed: boolean;
  /** Échéance dépassée sans complétion (jour de l'échéance antérieur à aujourd'hui). */
  overdue: boolean;
  deadline: string;
}
export interface CalendarJournalItem { entryId: string; mood: JournalEntry['mood']; reflection: string }
export interface CalendarQuestItem {
  questId: string;
  title: string;
  rank: Quest['rank'];
  status: Quest['status'];
  /** 'accepted' : acceptée ce jour ; 'carried' : reportée sur ce jour (rolloverIndex-ième report). */
  kind: 'accepted' | 'carried';
  rolloverIndex: number;
  rolloverCount: number;
}
export interface CalendarSessionItem { sessionId: string; title: string; durationMinutes: number | null }

export interface CalendarDay {
  date: string;
  habits: CalendarHabitItem[];
  tasks: CalendarTaskItem[];
  journal: CalendarJournalItem[];
  quests: CalendarQuestItem[];
  sessions: CalendarSessionItem[];
  /** Nombre total d'éléments du jour. */
  total: number;
}

export interface CalendarMonthCell {
  date: string;
  /** Jour appartenant au mois affiché (sinon : jour de remplissage du mois voisin). */
  inMonth: boolean;
  isToday: boolean;
  day: CalendarDay;
}

export interface CalendarMonthView {
  year: number;
  /** 1–12 */
  month: number;
  /** Semaines de 7 jours, lundi → dimanche. */
  weeks: CalendarMonthCell[][];
}

const emptyDay = (date: string): CalendarDay => ({ date, habits: [], tasks: [], journal: [], quests: [], sessions: [], total: 0 });

const isDateKey = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v);

/** Index de toutes les entrées, par jour local. */
export function buildCalendarIndex(input: CalendarInput, todayLocal: string, timeZone?: string): Map<string, CalendarDay> {
  const index = new Map<string, CalendarDay>();
  const dayOf = (date: string) => {
    let d = index.get(date);
    if (!d) { d = emptyDay(date); index.set(date, d); }
    return d;
  };

  // Habitudes : une seule entrée par (habitude, jour) ; habitudes supprimées ignorées.
  const habitsById = new Map((input.habits || []).map(h => [h.id, h]));
  const seenHabitDays = new Set<string>();
  for (const log of input.habitLogs || []) {
    if (!log.completed || !isDateKey(log.date)) continue;
    const habit = habitsById.get(log.habitId);
    if (!habit) continue;
    const date = log.date.slice(0, 10);
    const key = `${log.habitId}|${date}`;
    if (seenHabitDays.has(key)) continue;
    seenHabitDays.add(key);
    dayOf(date).habits.push({ habitId: habit.id, name: habit.name, color: habit.color });
  }

  // Tâches : seulement celles qui ont une échéance.
  for (const task of input.tasks || []) {
    if (!isDateKey(task.deadline)) continue;
    const deadline = task.deadline.slice(0, 10);
    const completedDay = task.completed ? isoToLocalDateKey(task.completedAt, timeZone) : null;
    const base = { taskId: task.id, name: task.name, completed: !!task.completed, deadline };
    dayOf(deadline).tasks.push({ ...base, kind: 'deadline', overdue: !task.completed && deadline < todayLocal });
    if (completedDay && completedDay !== deadline) {
      dayOf(completedDay).tasks.push({ ...base, kind: 'completed', overdue: false });
    }
  }

  // Journal.
  for (const entry of input.journalEntries || []) {
    if (!isDateKey(entry.date)) continue;
    dayOf(entry.date.slice(0, 10)).journal.push({ entryId: entry.id, mood: entry.mood, reflection: entry.reflection || '' });
  }

  // Quêtes quotidiennes acceptées, et leurs reports (actives et archivées, sans doublon d'id).
  const seenQuests = new Set<string>();
  for (const q of [...(input.quests || []), ...(input.archivedQuests || [])]) {
    if (q.type !== 'daily' || seenQuests.has(q.id)) continue;
    seenQuests.add(q.id);
    const acceptedDay = isoToLocalDateKey(q.acceptedAtUtc, timeZone);
    if (!acceptedDay) continue;
    const rolloverCount = Number.isInteger(q.rolloverCount) && q.rolloverCount > 0 ? q.rolloverCount : 0;
    const base = { questId: q.id, title: q.title, rank: q.rank, status: q.status, rolloverCount };
    dayOf(acceptedDay).quests.push({ ...base, kind: 'accepted', rolloverIndex: 0 });
    for (let i = 1; i <= rolloverCount; i++) {
      dayOf(addDaysToDateKey(acceptedDay, i)).quests.push({ ...base, kind: 'carried', rolloverIndex: i });
    }
  }

  // Sessions.
  for (const s of input.sessions || []) {
    const date = isoToLocalDateKey(s.startTime, timeZone);
    if (!date) continue;
    dayOf(date).sessions.push({
      sessionId: s.id,
      title: s.title,
      durationMinutes: typeof s.duration === 'number' ? s.duration : null,
    });
  }

  for (const d of index.values()) {
    d.total = d.habits.length + d.tasks.length + d.journal.length + d.quests.length + d.sessions.length;
  }
  return index;
}

/** Détail d'un jour local. */
export function buildCalendarDay(input: CalendarInput, date: string, todayLocal: string, timeZone?: string): CalendarDay {
  return buildCalendarIndex(input, todayLocal, timeZone).get(date) ?? emptyDay(date);
}

/** Jour de la semaine d'une clé "YYYY-MM-DD", lundi = 0 … dimanche = 6. */
const mondayIndex = (dateKey: string): number => {
  const [y, m, d] = dateKey.split('-').map(Number);
  return (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7;
};

const pad = (n: number) => String(n).padStart(2, '0');

/** Mois voisin : `delta` = -1 (précédent) ou +1 (suivant). */
export function shiftMonth(year: number, month: number, delta: number): { year: number; month: number } {
  const zeroBased = year * 12 + (month - 1) + delta;
  return { year: Math.floor(zeroBased / 12), month: (zeroBased % 12) + 1 };
}

/** Grille du mois `month` (1–12), semaines lundi → dimanche, jours des mois voisins en remplissage. */
export function buildCalendarMonth(input: CalendarInput, year: number, month: number, todayLocal: string, timeZone?: string): CalendarMonthView {
  const index = buildCalendarIndex(input, todayLocal, timeZone);
  const first = `${year}-${pad(month)}-01`;
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const last = `${year}-${pad(month)}-${pad(daysInMonth)}`;
  const start = addDaysToDateKey(first, -mondayIndex(first));
  const end = addDaysToDateKey(last, 6 - mondayIndex(last));

  const weeks: CalendarMonthCell[][] = [];
  for (let date = start; date <= end; date = addDaysToDateKey(date, 1)) {
    if (mondayIndex(date) === 0) weeks.push([]);
    weeks[weeks.length - 1].push({
      date,
      inMonth: date >= first && date <= last,
      isToday: date === todayLocal,
      day: index.get(date) ?? emptyDay(date),
    });
  }
  return { year, month, weeks };
}
