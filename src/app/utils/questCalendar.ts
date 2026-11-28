import type { StorageVersioned } from '../storage/types';
import type { Quest } from '../types/quests';
import { toLocalDateKey, isoToLocalDateKey } from './dateUtils';
import { diffCalendarDays } from './questRollover';
import { assertQuestTransition } from './questLifecycle';
import { executeStorageMutation } from '../storage/storageTransaction';

/**
 * Traitement calendaire des quêtes (mission P1-02).
 *
 * Fonction pure et idempotente : son résultat ne dépend que du stockage, de l'instant et du fuseau.
 * Elle est appelée au chargement, au retour de visibilité de l'onglet et à minuit local ; un timer ne
 * fait que DÉCLENCHER ce même traitement, il n'est jamais la source de vérité. Une app fermée pendant
 * plusieurs jours obtient donc le bon état au chargement suivant.
 *
 * Règles :
 * - quotidienne acceptée et inachevée ('active') : reportée à l'identique (même id, critères,
 *   contributions, récompense) ; rolloverCount += jours calendaires locaux écoulés ;
 * - quotidienne 'ready_to_claim' : ni reportée ni expirée, réclamable sans limite (A9) ;
 * - proposition quotidienne non acceptée : expire à minuit local (proposalExpiresAtUtc, sinon fin du
 *   jour local de création) ; expiredAtUtc = l'instant réel d'expiration ;
 * - quêtes principales : jamais expirées ni reportées ;
 * - archivage à +30 x 24 h UTC : claimed (claimedAtUtc), expired (expiredAtUtc), declined
 *   (declinedAtUtc) (A8). Les allocations historiques ne sont jamais modifiées ;
 * - horloge reculée : aucun effet.
 */

export const ARCHIVE_DELAY_MS = 30 * 24 * 60 * 60 * 1000;

export interface QuestCalendarReport {
  carried: string[];
  expired: string[];
  archived: string[];
  changes: number;
}

function archiveReferenceUtc(quest: Quest): string | undefined {
  if (quest.status === 'claimed') return quest.claimedAtUtc;
  if (quest.status === 'expired') return quest.expiredAtUtc;
  if (quest.status === 'declined') return quest.declinedAtUtc;
  return undefined;
}

export function processQuestCalendar(
  storage: StorageVersioned,
  nowUtc: string = new Date().toISOString(),
  timeZone: string = Intl.DateTimeFormat().resolvedOptions().timeZone
): QuestCalendarReport {
  const report: QuestCalendarReport = { carried: [], expired: [], archived: [], changes: 0 };
  const now = Date.parse(nowUtc);
  if (!storage || !Array.isArray(storage.quests) || isNaN(now)) return report;

  const todayLocal = toLocalDateKey(new Date(now), timeZone);

  // 1. Report et expiration
  for (const quest of storage.quests) {
    if (!quest || quest.type !== 'daily') continue; // les quêtes principales ne bougent jamais

    if (quest.status === 'active') {
      const last = quest.lastProcessedDateLocal;
      const elapsed = last ? diffCalendarDays(todayLocal, last) : 0;
      if (elapsed > 0) {
        quest.rolloverCount = (quest.rolloverCount || 0) + elapsed;
        quest.lastProcessedDateLocal = todayLocal;
        report.carried.push(quest.id);
        report.changes++;
      }
      continue;
    }

    if (quest.status === 'proposed') {
      let expiresAt: number | undefined;
      let expiredAtUtc: string | undefined;
      if (quest.proposalExpiresAtUtc && !isNaN(Date.parse(quest.proposalExpiresAtUtc))) {
        expiresAt = Date.parse(quest.proposalExpiresAtUtc);
        expiredAtUtc = quest.proposalExpiresAtUtc;
      } else {
        // Sans échéance enregistrée : valable jusqu'à la fin de son jour local de création
        const createdDay = isoToLocalDateKey(quest.createdAtUtc, timeZone);
        if (createdDay && createdDay < todayLocal) {
          expiresAt = now;
          expiredAtUtc = nowUtc;
        }
      }
      if (expiresAt !== undefined && now >= expiresAt && expiredAtUtc) {
        assertQuestTransition(quest.status, 'expired', quest.id);
        quest.status = 'expired';
        quest.expiredAtUtc = expiredAtUtc;
        report.expired.push(quest.id);
        report.changes++;
      }
    }
    // 'ready_to_claim' (A9), 'claimed', 'expired', 'declined' : aucun report
  }

  // 2. Archivage à +30 x 24 h (après l'expiration : une proposition expirée depuis longtemps est
  //    archivée dans la même passe)
  const remaining: Quest[] = [];
  for (const quest of storage.quests) {
    const ref = quest ? archiveReferenceUtc(quest) : undefined;
    const refTime = ref ? Date.parse(ref) : NaN;
    if (quest && !isNaN(refTime) && now >= refTime + ARCHIVE_DELAY_MS) {
      if (!Array.isArray(storage.archivedQuests)) storage.archivedQuests = [];
      storage.archivedQuests.push(quest);
      report.archived.push(quest.id);
      report.changes++;
    } else {
      remaining.push(quest);
    }
  }
  if (report.archived.length > 0) {
    storage.quests = remaining;
  }

  return report;
}

/**
 * Exécute le traitement calendaire dans une transaction (relecture disque, validation, verrou).
 */
export async function processQuestCalendarTransaction(
  onStateUpdated: (next: StorageVersioned) => void,
  nowUtc?: string,
  timeZone?: string
): Promise<{ success: boolean; result?: QuestCalendarReport; error?: string }> {
  return executeStorageMutation(
    fresh => {
      const result = processQuestCalendar(fresh, nowUtc, timeZone);
      return { next: fresh, result };
    },
    onStateUpdated
  );
}

/**
 * Délai jusqu'au prochain minuit local (fuseau du navigateur), en tenant compte des jours de 23 h
 * ou 25 h. Sert uniquement à programmer le prochain déclenchement de processQuestCalendar.
 */
export function msUntilNextLocalMidnight(now: Date = new Date()): number {
  const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 0, 0);
  return Math.max(0, next.getTime() - now.getTime());
}
