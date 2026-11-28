import type { Domain } from '../types/domain';
import type { Session } from '../types/sessions';

/**
 * Sessions de focus (mission P1-06).
 *
 * Le chronomètre repose sur des horodatages (début, pauses), jamais sur un compteur incrémenté :
 * un onglet en arrière-plan, une mise en veille ou un rechargement ne faussent pas la durée.
 * La session EN COURS est une commodité locale (clé dédiée, hors stockage principal) ; seule la
 * session TERMINÉE est enregistrée, par transaction, via applyCompleteSession.
 */

export const FOCUS_SESSION_STORAGE_KEY = 'objectif2026-v2-focus-session';
export const FOCUS_PRESETS_MINUTES = [15, 25, 50] as const;

export interface RunningFocusSession {
  id: string;
  title: string;
  domain: Domain;
  plannedMinutes: number;
  startedAtUtc: string;
  /** Instant de la pause en cours, s'il y en a une. */
  pausedAtUtc?: string;
  /** Durée cumulée des pauses terminées. */
  pausedTotalMs: number;
}

export function startFocusSession(
  input: { title: string; domain: Domain; plannedMinutes: number },
  nowUtc: string = new Date().toISOString()
): RunningFocusSession {
  return {
    id: crypto.randomUUID(),
    title: input.title.trim() || 'Session de focus',
    domain: input.domain,
    plannedMinutes: Math.max(1, Math.round(input.plannedMinutes)),
    startedAtUtc: nowUtc,
    pausedTotalMs: 0,
  };
}

export function pauseFocusSession(s: RunningFocusSession, nowUtc: string = new Date().toISOString()): RunningFocusSession {
  if (s.pausedAtUtc) return s;
  return { ...s, pausedAtUtc: nowUtc };
}

export function resumeFocusSession(s: RunningFocusSession, nowUtc: string = new Date().toISOString()): RunningFocusSession {
  if (!s.pausedAtUtc) return s;
  const pausedFor = Math.max(0, Date.parse(nowUtc) - Date.parse(s.pausedAtUtc));
  return { ...s, pausedAtUtc: undefined, pausedTotalMs: s.pausedTotalMs + pausedFor };
}

/** Temps de concentration effectif (pauses exclues), jamais négatif. */
export function getElapsedMs(s: RunningFocusSession, nowUtc: string = new Date().toISOString()): number {
  const end = s.pausedAtUtc ? Date.parse(s.pausedAtUtc) : Date.parse(nowUtc);
  return Math.max(0, end - Date.parse(s.startedAtUtc) - s.pausedTotalMs);
}

/**
 * Session terminée, prête à être enregistrée. Durée en minutes entières (secondes tronquées).
 * Lève FOCUS_SESSION_TOO_SHORT sous une minute.
 */
export function buildCompletedSession(s: RunningFocusSession, nowUtc: string = new Date().toISOString()): Session {
  const minutes = Math.floor(getElapsedMs(s, nowUtc) / 60000);
  if (minutes < 1) {
    throw new Error('FOCUS_SESSION_TOO_SHORT: une session doit durer au moins une minute pour être enregistrée');
  }
  return {
    id: s.id,
    title: s.title,
    domain: s.domain,
    type: 'practice',
    startTime: s.startedAtUtc,
    endTime: s.pausedAtUtc ?? nowUtc,
    duration: minutes,
  };
}

// ------------------------------------------------------------------
// Persistance locale de la session en cours
// ------------------------------------------------------------------

function isRunningSession(v: any): v is RunningFocusSession {
  return !!v && typeof v === 'object' &&
    typeof v.id === 'string' && typeof v.title === 'string' && typeof v.domain === 'string' &&
    typeof v.plannedMinutes === 'number' && typeof v.startedAtUtc === 'string' && !isNaN(Date.parse(v.startedAtUtc)) &&
    typeof v.pausedTotalMs === 'number' &&
    (v.pausedAtUtc === undefined || (typeof v.pausedAtUtc === 'string' && !isNaN(Date.parse(v.pausedAtUtc))));
}

export function saveRunningFocusSession(s: RunningFocusSession): void {
  try {
    localStorage.setItem(FOCUS_SESSION_STORAGE_KEY, JSON.stringify(s));
  } catch (err) {
    console.warn('[FOCUS] Session en cours non sauvegardée localement (elle sera perdue au rechargement)', err);
  }
}

export function loadRunningFocusSession(): RunningFocusSession | null {
  try {
    const raw = localStorage.getItem(FOCUS_SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (isRunningSession(parsed)) return parsed;
    console.warn('[FOCUS] Session en cours illisible, ignorée');
  } catch (err) {
    console.warn('[FOCUS] Session en cours illisible, ignorée', err);
  }
  return null;
}

export function clearRunningFocusSession(): void {
  try {
    localStorage.removeItem(FOCUS_SESSION_STORAGE_KEY);
  } catch (err) {
    console.warn('[FOCUS] Impossible d\'effacer la session en cours', err);
  }
}

/** "mm:ss" (ou "h:mm:ss" au-delà d'une heure). */
export function formatElapsed(ms: number): string {
  const total = Math.floor(ms / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}
