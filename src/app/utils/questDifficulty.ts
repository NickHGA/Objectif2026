import type { StorageVersioned } from '../storage/types';
import type { Quest, QuestDifficultyState, QuestRank } from '../types/quests';
import type { HunterRank } from '../components/system/SystemBadge';
import { addDaysToDateKey, isoToLocalDateKey, toLocalDateKey } from './dateUtils';
import { getPlayerRank } from './cosmeticShop';

/**
 * Difficulté adaptative des quêtes (mission P2-01), validée le 2026-12-01.
 *
 * - Niveaux E, D, C, B uniquement. Niveau initial : rang du chasseur plafonné à B.
 * - Évaluation sur les 14 derniers jours locaux, à partir de 4 quêtes résolues :
 *   taux >= 75 % → +1 niveau ; 40 % à 74,99 % → maintien ; < 40 % → -1 niveau.
 * - Au plus un changement tous les 7 jours calendaires locaux, d'un seul niveau.
 * - Succès : quête terminée (ready_to_claim ou claimed), datée par completedAtUtc.
 * - Échec : quête acceptée puis expirée ; et, pour le calcul uniquement, quotidienne acceptée
 *   toujours en cours après 3 reports ou plus. Aucun statut ni aucune récompense n'est modifié.
 * - Ne comptent pas : propositions, refus, quêtes actives reportées moins de 3 fois, légendaires.
 * - Seules les nouvelles propositions utilisent le niveau ; une quête acceptée reste figée.
 */

export const DIFFICULTY_LEVELS: readonly QuestRank[] = ['E', 'D', 'C', 'B'];
export const DIFFICULTY_WINDOW_DAYS = 14;
export const DIFFICULTY_MIN_RESOLVED = 4;
export const DIFFICULTY_UP_RATE = 75;
export const DIFFICULTY_DOWN_RATE = 40;
export const DIFFICULTY_MIN_DAYS_BETWEEN_CHANGES = 7;
/** Reports à partir desquels une quotidienne encore en cours compte comme un échec (calcul seulement). */
export const DIFFICULTY_FAILURE_ROLLOVERS = 3;

/** Niveau initial : rang du chasseur plafonné à B. */
export function initialDifficultyFromHunterRank(rank: HunterRank): QuestRank {
  return (DIFFICULTY_LEVELS as readonly string[]).includes(rank) ? (rank as QuestRank) : 'B';
}

function isLevel(value: unknown): value is QuestRank {
  return typeof value === 'string' && (DIFFICULTY_LEVELS as readonly string[]).includes(value);
}

/** Niveau courant : état enregistré s'il est valide, sinon niveau initial (sans écriture). */
export function getCurrentDifficulty(storage: StorageVersioned): QuestRank {
  const level = storage?.questDifficulty?.level;
  return isLevel(level) ? level : initialDifficultyFromHunterRank(getPlayerRank(storage));
}

export interface DifficultyOutcomes {
  successes: number;
  failures: number;
  resolved: number;
  /** 0-100 (deux décimales), null si aucune quête résolue. */
  successRate: number | null;
}

/** Bilan des quêtes résolues sur les 14 derniers jours locaux (aujourd'hui compris). */
export function evaluateDifficultyOutcomes(
  storage: StorageVersioned,
  todayLocal: string,
  timeZone?: string
): DifficultyOutcomes {
  const from = addDaysToDateKey(todayLocal, -(DIFFICULTY_WINDOW_DAYS - 1));
  const inWindow = (day: string | null) => !!day && day >= from && day <= todayLocal;
  const seen = new Set<string>();
  let successes = 0;
  let failures = 0;

  const all: Quest[] = [...(storage?.quests || []), ...(storage?.archivedQuests || [])].filter(Boolean);
  for (const q of all) {
    if (!q?.id || seen.has(q.id) || q.legendaryTier) continue;
    seen.add(q.id);
    if (q.status === 'ready_to_claim' || q.status === 'claimed') {
      const day = isoToLocalDateKey(q.completedAtUtc ?? q.claimedAtUtc, timeZone);
      if (inWindow(day)) successes++;
    } else if (q.status === 'expired' && q.acceptedAtUtc) {
      if (inWindow(isoToLocalDateKey(q.expiredAtUtc, timeZone))) failures++;
    } else if (q.status === 'active' && q.type === 'daily' && (q.rolloverCount || 0) >= DIFFICULTY_FAILURE_ROLLOVERS) {
      failures++; // toujours en cours aujourd'hui : dans la fenêtre par définition
    }
  }

  const resolved = successes + failures;
  return {
    successes,
    failures,
    resolved,
    successRate: resolved > 0 ? Math.round((successes / resolved) * 10000) / 100 : null,
  };
}

/** Niveau visé par le bilan, sans tenir compte du délai entre deux changements. */
export function targetDifficulty(level: QuestRank, outcomes: DifficultyOutcomes): QuestRank {
  if (outcomes.resolved < DIFFICULTY_MIN_RESOLVED || outcomes.successRate === null) return level;
  const index = DIFFICULTY_LEVELS.indexOf(level);
  if (outcomes.successRate >= DIFFICULTY_UP_RATE) return DIFFICULTY_LEVELS[Math.min(index + 1, DIFFICULTY_LEVELS.length - 1)];
  if (outcomes.successRate < DIFFICULTY_DOWN_RATE) return DIFFICULTY_LEVELS[Math.max(index - 1, 0)];
  return level;
}

export interface DifficultyUpdate {
  level: QuestRank;
  changed: boolean;
  initialized: boolean;
  outcomes: DifficultyOutcomes;
}

/**
 * Initialise (si absent) puis ajuste le niveau dans le stockage reçu. Idempotent dans une même journée :
 * un second appel ne change rien (délai de 7 jours). Seul storage.questDifficulty est écrit.
 */
export function applyQuestDifficulty(
  storage: StorageVersioned,
  nowUtc: string = new Date().toISOString(),
  timeZone: string = Intl.DateTimeFormat().resolvedOptions().timeZone
): DifficultyUpdate {
  const now = Date.parse(nowUtc);
  const todayLocal = toLocalDateKey(isNaN(now) ? new Date() : new Date(now), timeZone);
  const outcomes = evaluateDifficultyOutcomes(storage, todayLocal, timeZone);

  let initialized = false;
  const current = storage.questDifficulty;
  let state: QuestDifficultyState;
  if (!current || !isLevel(current.level)) {
    const level = initialDifficultyFromHunterRank(getPlayerRank(storage));
    state = {
      level,
      history: [
        ...(Array.isArray(current?.history) ? current!.history : []),
        { atUtc: nowUtc, localDate: todayLocal, from: null, to: level, resolved: outcomes.resolved, successRate: null },
      ],
    };
    storage.questDifficulty = state;
    initialized = true;
  } else {
    state = current;
    if (!Array.isArray(state.history)) state.history = [];
  }

  const waitOver =
    !state.lastChangeLocalDate || todayLocal >= addDaysToDateKey(state.lastChangeLocalDate, DIFFICULTY_MIN_DAYS_BETWEEN_CHANGES);
  const target = targetDifficulty(state.level, outcomes);
  if (!waitOver || target === state.level) {
    return { level: state.level, changed: false, initialized, outcomes };
  }

  state.history.push({
    atUtc: nowUtc, localDate: todayLocal, from: state.level, to: target,
    resolved: outcomes.resolved, successRate: outcomes.successRate,
  });
  state.level = target;
  state.lastChangeLocalDate = todayLocal;
  return { level: target, changed: true, initialized, outcomes };
}
