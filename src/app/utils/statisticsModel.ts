/**
 * Modèle de l'écran Statistiques (P2-02), calculé uniquement depuis les données V3.
 *
 * - Sources : habitudes et leurs validations (HabitLog, clé de jour locale), tâches terminées
 *   (completedAt → jour local), XPEvents (source de vérité de l'XP), quêtes réclamées (actives + archives).
 * - Aucune pénalité (A6) : un jour sans action n'est jamais sanctionné, il interrompt seulement la série.
 * - Série : jours locaux consécutifs avec au moins une action validée (habitude ou tâche). Le jour courant
 *   encore vide n'interrompt pas la série en cours.
 * - Fonction pure : la date du jour est passée en paramètre, aucun accès au stockage.
 */
import type { Habit, HabitLog } from '../types/habits';
import type { Task } from '../types/tasks';
import type { XPEvent } from '../types/gamification';
import type { Quest } from '../types/quests';
import type { Domain } from '../types/domain';
import { addDaysToDateKey, isoToLocalDateKey } from './dateUtils';

export const STATISTICS_DOMAIN_LABELS: Record<Domain, string> = {
  tech: 'Tech',
  sport: 'Sport',
  english: 'Anglais',
  finance: 'Finance',
  university: 'Études',
  personal: 'Personnel',
};

export interface StatisticsInput {
  habits: Habit[];
  habitLogs: HabitLog[];
  tasks: Task[];
  xpEvents: XPEvent[];
  quests: Quest[];
  archivedQuests: Quest[];
}

export interface StatisticsDay {
  date: string;
  habitsCompleted: number;
  tasksCompleted: number;
  xp: number;
  /** Part des habitudes existantes validées ce jour (0-100). */
  habitRate: number;
}

export interface StatisticsHabitRow {
  habit: Habit;
  completedInPeriod: number;
  totalCompleted: number;
  /** Jours validés sur la période (0-100). */
  periodRate: number;
}

export interface StatisticsDomainRow {
  domain: Domain;
  label: string;
  count: number;
}

export interface StatisticsView {
  today: string;
  periodDays: number;
  totalXp: number;
  periodXp: number;
  habitsToday: number;
  habitCount: number;
  todayRate: number;
  totalHabitCompletions: number;
  totalTasksCompleted: number;
  questsClaimed: number;
  currentStreak: number;
  longestStreak: number;
  days: StatisticsDay[];
  habitRows: StatisticsHabitRow[];
  domainRows: StatisticsDomainRow[];
  isEmpty: boolean;
}

const pct = (part: number, total: number): number =>
  total > 0 ? Math.min(100, Math.round((part / total) * 100)) : 0;

export function buildStatisticsView(input: StatisticsInput, today: string, periodDays: number = 7): StatisticsView {
  const habits = input.habits ?? [];
  const habitIds = new Set(habits.map(h => h.id));

  // Validations d'habitudes : une occurrence par (habitude, jour local), habitudes existantes uniquement.
  const habitDaysByDate = new Map<string, Set<string>>();
  const habitDatesById = new Map<string, Set<string>>();
  for (const log of input.habitLogs ?? []) {
    if (!log.completed || !log.date || !habitIds.has(log.habitId)) continue;
    const date = log.date.slice(0, 10);
    if (!habitDaysByDate.has(date)) habitDaysByDate.set(date, new Set());
    habitDaysByDate.get(date)!.add(log.habitId);
    if (!habitDatesById.has(log.habitId)) habitDatesById.set(log.habitId, new Set());
    habitDatesById.get(log.habitId)!.add(date);
  }

  // Tâches terminées, par jour local de complétion.
  const tasksByDate = new Map<string, number>();
  let totalTasksCompleted = 0;
  const domainCounts = new Map<Domain, number>();
  for (const task of input.tasks ?? []) {
    if (!task.completed) continue;
    totalTasksCompleted++;
    domainCounts.set(task.domain, (domainCounts.get(task.domain) ?? 0) + 1);
    const date = isoToLocalDateKey(task.completedAt);
    if (date) tasksByDate.set(date, (tasksByDate.get(date) ?? 0) + 1);
  }

  // XP par jour local (XPEvents = source de vérité).
  const xpByDate = new Map<string, number>();
  let totalXp = 0;
  for (const event of input.xpEvents ?? []) {
    const value = Number.isFinite(event.value) ? event.value : 0;
    totalXp += value;
    const date = isoToLocalDateKey(event.timestamp);
    if (date) xpByDate.set(date, (xpByDate.get(date) ?? 0) + value);
  }

  const habitCount = habits.length;
  const days: StatisticsDay[] = [];
  for (let i = periodDays - 1; i >= 0; i--) {
    const date = addDaysToDateKey(today, -i);
    const habitsCompleted = habitDaysByDate.get(date)?.size ?? 0;
    days.push({
      date,
      habitsCompleted,
      tasksCompleted: tasksByDate.get(date) ?? 0,
      xp: xpByDate.get(date) ?? 0,
      habitRate: pct(habitsCompleted, habitCount),
    });
  }
  const periodStart = days[0]?.date ?? today;

  let totalHabitCompletions = 0;
  const habitRows: StatisticsHabitRow[] = habits.map(habit => {
    const dates = habitDatesById.get(habit.id) ?? new Set<string>();
    totalHabitCompletions += dates.size;
    let completedInPeriod = 0;
    dates.forEach(d => {
      if (d >= periodStart && d <= today) completedInPeriod++;
    });
    domainCounts.set(habit.domain, (domainCounts.get(habit.domain) ?? 0) + dates.size);
    return { habit, completedInPeriod, totalCompleted: dates.size, periodRate: pct(completedInPeriod, periodDays) };
  });

  const domainRows: StatisticsDomainRow[] = [...domainCounts.entries()]
    .filter(([, count]) => count > 0)
    .map(([domain, count]) => ({ domain, label: STATISTICS_DOMAIN_LABELS[domain] ?? domain, count }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));

  // Séries : jours avec au moins une action validée.
  const activeDates = new Set<string>([...habitDaysByDate.keys(), ...tasksByDate.keys()]);
  const isActive = (d: string) => activeDates.has(d);

  let currentStreak = 0;
  let cursor = isActive(today) ? today : addDaysToDateKey(today, -1);
  while (isActive(cursor) && cursor <= today) {
    currentStreak++;
    cursor = addDaysToDateKey(cursor, -1);
  }

  let longestStreak = 0;
  const sorted = [...activeDates].filter(d => d <= today).sort();
  let run = 0;
  let previous: string | null = null;
  for (const d of sorted) {
    run = previous !== null && addDaysToDateKey(previous, 1) === d ? run + 1 : 1;
    longestStreak = Math.max(longestStreak, run);
    previous = d;
  }

  const questsClaimed = new Set(
    [...(input.quests ?? []), ...(input.archivedQuests ?? [])].filter(q => q.status === 'claimed').map(q => q.id)
  ).size;

  const habitsToday = habitDaysByDate.get(today)?.size ?? 0;
  const periodXp = days.reduce((sum, d) => sum + d.xp, 0);

  return {
    today,
    periodDays,
    totalXp,
    periodXp,
    habitsToday,
    habitCount,
    todayRate: pct(habitsToday, habitCount),
    totalHabitCompletions,
    totalTasksCompleted,
    questsClaimed,
    currentStreak,
    longestStreak,
    days,
    habitRows,
    domainRows,
    isEmpty: habitCount === 0 && totalTasksCompleted === 0 && totalXp === 0,
  };
}
