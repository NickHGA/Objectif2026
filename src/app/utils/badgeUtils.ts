/**
 * Badges (P2-04) — conditions évaluées sur les collections V3 (habitudes, tâches, journal, objectifs).
 *
 * - `awardBadges` est appelé dans la transaction de l'action déclencheuse (App.tsx) : le badge est écrit
 *   avec l'action, ou pas du tout.
 * - Un type déjà possédé n'est jamais réattribué ; les badges V1 existants sont conservés tels quels.
 * - Aucun badge ne crédite d'XP (décision du 2026-12-01).
 * - `chasseur_penalites` n'est plus attribué (A6, décision du 2026-12-01) ; il reste affiché s'il est possédé.
 * - Les types de domaine (`tech_beginner`…) n'ont pas de définition : jamais attribués (hors périmètre).
 *
 * Jours locaux (P0-03). « Habitudes prévues un jour » = habitudes quotidiennes existantes.
 */
import { Badge, Goal, Habit, HabitLog, JournalEntry, Task } from '../types';
import type { BadgeType } from '../types/gamification';
import { addDaysToDateKey, isoToLocalDateKey } from './dateUtils';

export interface BadgeDefinition {
  type: Badge['type'];
  name: string;
  description: string;
  icon: string;
  color: string;
}

export const BADGE_DEFINITIONS: BadgeDefinition[] = [
  {
    type: 'streak_7',
    name: '7 jours de feu',
    description: 'Maintiens ta discipline pendant 7 jours consécutifs',
    icon: '🔥',
    color: 'from-orange-500 to-red-500',
  },
  {
    type: 'streak_30',
    name: 'Champion du mois',
    description: '30 jours de discipline sans interruption',
    icon: '👑',
    color: 'from-yellow-500 to-orange-500',
  },
  {
    type: 'streak_100',
    name: 'Légende vivante',
    description: '100 jours consécutifs - Incroyable !',
    icon: '🏆',
    color: 'from-purple-500 to-pink-500',
  },
  {
    type: 'perfect_week',
    name: 'Semaine parfaite',
    description: '100% de complétion sur une semaine',
    icon: '⭐',
    color: 'from-blue-500 to-cyan-500',
  },
  {
    type: 'perfect_month',
    name: 'Mois parfait',
    description: '100% de complétion pendant un mois entier',
    icon: '💎',
    color: 'from-indigo-500 to-purple-500',
  },
  {
    type: 'activities_100',
    name: 'Centurion',
    description: 'Complète 100 activités au total',
    icon: '💯',
    color: 'from-green-500 to-emerald-500',
  },
  {
    type: 'activities_500',
    name: 'Titan',
    description: '500 activités complétées - Impressionnant !',
    icon: '🚀',
    color: 'from-violet-500 to-fuchsia-500',
  },
  {
    type: 'early_bird',
    name: 'Lève-tôt',
    description: 'Complète une activité avant 7h du matin',
    icon: '🌅',
    color: 'from-amber-500 to-yellow-500',
  },
  {
    type: 'night_owl',
    name: 'Oiseau de nuit',
    description: 'Complète une activité après 23h',
    icon: '🦉',
    color: 'from-slate-500 to-gray-500',
  },
  {
    type: 'polyvalent',
    name: 'Polyvalent',
    description: 'Valide au moins une activité dans chaque catégorie',
    icon: '🌈',
    color: 'from-pink-500 to-rose-500',
  },
  {
    type: 'guerrier_dimanche',
    name: 'Guerrier du Dimanche',
    description: 'Complète 100% de tes activités le weekend dernier',
    icon: '⚔️',
    color: 'from-red-600 to-orange-600',
  },
  {
    type: 'specialiste',
    name: 'Spécialiste',
    description: 'Atteins 30 validations dans une seule catégorie',
    icon: '🎯',
    color: 'from-teal-500 to-blue-500',
  },
  {
    type: 'scribe',
    name: 'Scribe',
    description: 'Écris 10 notes dans ton Journal de Bord',
    icon: '✍️',
    color: 'from-yellow-600 to-amber-700',
  },
  {
    type: 'pleine_conscience',
    name: 'Pleine Conscience',
    description: 'Écris une note 7 jours de suite',
    icon: '🧘',
    color: 'from-green-400 to-teal-500',
  },
  {
    type: 'aura_montante',
    name: 'Aura Montante',
    description: 'Valide 3 jours de suite',
    icon: '✨',
    color: 'from-blue-400 to-indigo-500',
  },
  {
    type: 'insubmersible',
    name: 'Insubmersible',
    description: 'Reprends après un échec (Hier manqué, Aujourd\'hui OK)',
    icon: '⚓',
    color: 'from-blue-700 to-indigo-900',
  },
  {
    type: 'chasseur_penalites',
    name: 'Chasseur de Pénalités',
    description: 'Valide une activité avec une pénalité active',
    icon: '🎯',
    color: 'from-orange-700 to-red-800',
  },
  {
    type: 'architecte',
    name: 'Architecte',
    description: 'Crée au moins 5 activités différentes',
    icon: '🏗️',
    color: 'from-gray-600 to-slate-800',
  },
  {
    type: 'visionnaire',
    name: 'Visionnaire',
    description: 'Crée ton premier objectif hebdomadaire ou mensuel',
    icon: '🔭',
    color: 'from-purple-600 to-indigo-800',
  },
];

/** Badges dont la condition n'est plus évaluée (conservés s'ils sont déjà possédés). */
export const RETIRED_BADGE_TYPES: ReadonlySet<BadgeType> = new Set<BadgeType>(['chasseur_penalites']);

export interface BadgeInput {
  habits?: Habit[];
  habitLogs?: HabitLog[];
  tasks?: Task[];
  journalEntries?: JournalEntry[];
  goals?: Goal[];
  badges?: Badge[];
}

/** Heure locale (0–23) d'un instant ISO, dans le fuseau du navigateur ou `timeZone`. */
const localHour = (iso: string | undefined, timeZone?: string): number | null => {
  if (!iso) return null;
  const t = Date.parse(iso);
  if (isNaN(t)) return null;
  if (!timeZone) return new Date(t).getHours();
  const h = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hourCycle: 'h23', timeZone }).format(new Date(t));
  return Number(h) % 24;
};

/** Plus longue suite de jours locaux consécutifs (jusqu'à `today` inclus) parmi `dates`. */
const longestRun = (dates: Set<string>, today: string): number => {
  let best = 0;
  let run = 0;
  let previous: string | null = null;
  for (const d of [...dates].filter(d => d <= today).sort()) {
    run = previous !== null && addDaysToDateKey(previous, 1) === d ? run + 1 : 1;
    best = Math.max(best, run);
    previous = d;
  }
  return best;
};

/** Jour de la semaine d'une clé "YYYY-MM-DD" : 0 = dimanche … 6 = samedi. */
const weekday = (dateKey: string): number => {
  const [y, m, d] = dateKey.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
};

/**
 * Types de badges dont la condition est remplie par les données V3, à la date locale `today`.
 * Fonction pure ; n'inclut jamais un badge retiré.
 */
export function evaluateBadgeConditions(input: BadgeInput, today: string, timeZone?: string): Set<BadgeType> {
  const met = new Set<BadgeType>();
  const habits = input.habits ?? [];
  const habitsById = new Map(habits.map(h => [h.id, h]));
  const dailyHabitIds = habits.filter(h => h.frequency === 'daily').map(h => h.id);

  // Occurrences d'habitudes validées : une par (habitude existante, jour local).
  const doneByDate = new Map<string, Set<string>>();
  const domainCounts = new Map<string, number>();
  const completionInstants: (string | undefined)[] = [];
  let validated = 0;
  for (const log of input.habitLogs ?? []) {
    const habit = habitsById.get(log.habitId);
    if (!log.completed || !habit || typeof log.date !== 'string') continue;
    const date = log.date.slice(0, 10);
    const set = doneByDate.get(date) ?? new Set<string>();
    if (set.has(log.habitId)) continue;
    set.add(log.habitId);
    doneByDate.set(date, set);
    validated++;
    domainCounts.set(habit.domain, (domainCounts.get(habit.domain) ?? 0) + 1);
    completionInstants.push(log.completedAt);
  }

  // Tâches terminées (une occurrence par tâche).
  const activeDates = new Set<string>(doneByDate.keys());
  for (const task of input.tasks ?? []) {
    if (!task.completed) continue;
    validated++;
    domainCounts.set(task.domain, (domainCounts.get(task.domain) ?? 0) + 1);
    completionInstants.push(task.completedAt);
    const d = isoToLocalDateKey(task.completedAt, timeZone);
    if (d) activeDates.add(d);
  }

  // Séries : jours locaux consécutifs avec au moins une action validée (même définition que P2-02).
  // La plus longue série atteinte compte : un palier franchi n'est pas perdu si le badge n'a pas été évalué ce jour-là.
  const streak = longestRun(activeDates, today);
  if (streak >= 3) met.add('aura_montante');
  if (streak >= 7) met.add('streak_7');
  if (streak >= 30) met.add('streak_30');
  if (streak >= 100) met.add('streak_100');

  // Jour parfait : toutes les habitudes quotidiennes faites (au moins une habitude quotidienne).
  const perfect = (date: string) =>
    dailyHabitIds.length > 0 && dailyHabitIds.every(id => doneByDate.get(date)?.has(id));
  const perfectWindow = (days: number) => {
    for (let i = 0; i < days; i++) if (!perfect(addDaysToDateKey(today, -i))) return false;
    return true;
  };
  if (perfectWindow(7)) met.add('perfect_week');
  if (perfectWindow(30)) met.add('perfect_month');

  // Guerrier du Dimanche : samedi et dimanche du dernier week-end (dimanche ≤ aujourd'hui) parfaits.
  const lastSunday = addDaysToDateKey(today, -weekday(today));
  if (perfect(addDaysToDateKey(lastSunday, -1)) && perfect(lastSunday)) met.add('guerrier_dimanche');

  // Insubmersible : hier incomplet, aujourd'hui parfait.
  if (!perfect(addDaysToDateKey(today, -1)) && perfect(today)) met.add('insubmersible');

  // Volume d'actions validées (habitudes + tâches).
  if (validated >= 100) met.add('activities_100');
  if (validated >= 500) met.add('activities_500');

  // Domaines (habitudes + tâches validées).
  if (domainCounts.size >= 5) met.add('polyvalent');
  if ([...domainCounts.values()].some(n => n >= 30)) met.add('specialiste');

  // Journal : jours locaux distincts avec une entrée.
  const journalDates = new Set(
    (input.journalEntries ?? []).filter(j => typeof j.date === 'string').map(j => j.date.slice(0, 10))
  );
  if (journalDates.size >= 10) met.add('scribe');
  if (longestRun(journalDates, today) >= 7) met.add('pleine_conscience');

  // Construction.
  if (habits.length >= 5) met.add('architecte');
  if ((input.goals ?? []).length >= 1) met.add('visionnaire');

  // Horaires (heure locale de validation).
  const hours = completionInstants.map(i => localHour(i, timeZone)).filter((h): h is number => h !== null);
  if (hours.some(h => h < 7)) met.add('early_bird');
  if (hours.some(h => h >= 23)) met.add('night_owl');

  for (const t of RETIRED_BADGE_TYPES) met.delete(t);
  return met;
}

/**
 * Attribue les badges nouvellement obtenus. Un type déjà possédé n'est jamais réattribué.
 * Retourne le même objet `storage` si rien n'est attribué.
 */
export function awardBadges<S extends BadgeInput>(
  storage: S,
  today: string,
  nowIso: string,
  timeZone?: string
): { updatedStorage: S; awarded: Badge[] } {
  const owned = new Set((storage.badges ?? []).map(b => b.type));
  const met = evaluateBadgeConditions(storage, today, timeZone);
  const awarded: Badge[] = [];
  for (const def of BADGE_DEFINITIONS) {
    if (!met.has(def.type) || owned.has(def.type)) continue;
    owned.add(def.type);
    awarded.push({
      id: `badge-${def.type}`,
      type: def.type,
      earnedAt: nowIso,
      icon: def.icon,
      color: def.color,
      description: def.description,
    });
  }
  if (awarded.length === 0) return { updatedStorage: storage, awarded };
  return { updatedStorage: { ...storage, badges: [...(storage.badges ?? []), ...awarded] }, awarded };
}

export const getBadgeDefinition = (type: Badge['type']): BadgeDefinition | undefined => {
  return BADGE_DEFINITIONS.find(b => b.type === type);
};
