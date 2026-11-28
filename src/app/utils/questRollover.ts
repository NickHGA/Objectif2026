export interface RolloverQuestItem {
  id: string;
  title: string;
  type: 'daily' | 'weekly' | 'special';
  status: 'available' | 'active' | 'ready_to_claim' | 'completed' | 'expired' | 'archived';
  currentCount: number;
  targetCount: number;
  totalGuaranteedXp: number;
  auraShardsReward: number;
  proposedDateLocal: string;
  activatedDateLocal?: string;
  lastProcessedDateLocal?: string;
  deadlineUtc?: string;
  rolloverCount: number;
  timezone: string;
}

/**
 * Calcule l'écart en jours calendaires locaux entiers entre deux chaînes "YYYY-MM-DD"
 * dans un fuseau horaire IANA donné.
 * Ne suppose JAMAIS qu'un jour local correspond à 86 400 000 ms (gère les sauts DST de 23h et 25h).
 */
export function diffCalendarDays(currentDate: string, lastDate: string, timezone: string = 'UTC'): number {
  const [cy, cm, cd] = currentDate.split('-').map(Number);
  const [ly, lm, ld] = lastDate.split('-').map(Number);

  // Utiliser Date.UTC pour obtenir les jours calendaires purs indépendamment de la durée en heures
  const utcCurrent = Date.UTC(cy, cm - 1, cd);
  const utcLast = Date.UTC(ly, lm - 1, ld);

  // Si la date actuelle est antérieure à la dernière date traitée (horloge reculée), retourner 0 de façon non destructive
  if (utcCurrent < utcLast) {
    return 0;
  }

  return Math.floor((utcCurrent - utcLast) / 86400000);
}

/**
 * Exécute un rollover déterministe et idempotent sans aucune suppression de quêtes.
 */
export function processQuestRollover(
  todayLocal: string,
  quests: RolloverQuestItem[],
  currentUtcIso: string = new Date().toISOString()
): { updatedQuests: RolloverQuestItem[]; changesCount: number } {
  let changesCount = 0;

  const updatedQuests = quests.map(q => {
    // 1. Quêtes complétées : aucun report, conservation intégrale
    if (q.status === 'completed' || q.status === 'archived') {
      return q;
    }

    // 2. Quêtes quotidiennes "ready_to_claim" : progression scellée, report gelé
    if (q.type === 'daily' && q.status === 'ready_to_claim') {
      if (q.lastProcessedDateLocal !== todayLocal) {
        changesCount++;
        return {
          ...q,
          lastProcessedDateLocal: todayLocal // Mise à jour de la date sans incrémenter rolloverCount
        };
      }
      return q;
    }

    // 3. Quêtes quotidiennes actives : CARRY avec incrément exact de reports
    if (q.type === 'daily' && q.status === 'active') {
      const lastDate = q.lastProcessedDateLocal || q.activatedDateLocal || q.proposedDateLocal;
      const daysElapsed = diffCalendarDays(todayLocal, lastDate, q.timezone);

      if (daysElapsed > 0) {
        changesCount++;
        return {
          ...q,
          rolloverCount: q.rolloverCount + daysElapsed,
          lastProcessedDateLocal: todayLocal
        };
      }
      return q;
    }

    // 4. Propositions quotidiennes disponibles non acceptées : expiration à minuit
    if (q.type === 'daily' && q.status === 'available') {
      if (q.proposedDateLocal < todayLocal) {
        changesCount++;
        return {
          ...q,
          status: 'expired' as const
        };
      }
      return q;
    }

    // 5. Quêtes hebdomadaires : expiration si deadlineUtc dépassée
    if (q.type === 'weekly' && (q.status === 'active' || q.status === 'available')) {
      if (q.deadlineUtc && currentUtcIso >= q.deadlineUtc) {
        changesCount++;
        return {
          ...q,
          status: 'expired' as const
        };
      }
      return q;
    }

    return q;
  });

  return { updatedQuests, changesCount };
}
