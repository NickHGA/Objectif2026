import type { StorageVersioned } from '../storage/types';
import type { Quest, QuestCriterion, QuestStatus } from '../types/quests';
import { calculateExpectedNativeXp } from './questValidation';
import { toLocalDateKey, addDaysToDateKey } from './dateUtils';

/** P1-08f : jours calendaires avant qu'une légendaire « reportée à plus tard » soit reproposée. */
export const LEGENDARY_DEFER_DAYS = 7;
import { executeStorageMutation } from '../storage/storageTransaction';

/**
 * Cycle de vie des quêtes (mission P1-01).
 *
 * Toutes les transitions de statut passent par cette table. La réclamation reste portée par
 * questClaimEngine.ts et la progression par questContributionEngine.ts, qui la consultent.
 * Les fonctions sont pures (elles modifient le stockage reçu) et ne touchent à rien si elles lèvent
 * une erreur : toutes les vérifications ont lieu avant la première écriture.
 */

// ==========================================
// 1. TABLE DE TRANSITIONS
// ==========================================

export const QUEST_TRANSITIONS: Readonly<Record<QuestStatus, readonly QuestStatus[]>> = {
  proposed: ['active', 'declined', 'expired'],
  active: ['ready_to_claim'],
  ready_to_claim: ['active', 'claimed'],
  claimed: [],
  expired: [],
  declined: [],
};

/** A4 : nombre maximal de quêtes principales en cours (active ou ready_to_claim). */
export const MAX_ACTIVE_MAIN_QUESTS = 2;

export function canTransitionQuest(from: QuestStatus, to: QuestStatus): boolean {
  return (QUEST_TRANSITIONS[from] || []).includes(to);
}

export function assertQuestTransition(from: QuestStatus, to: QuestStatus, questId?: string): void {
  if (!canTransitionQuest(from, to)) {
    throw new Error(
      `INVALID_TRANSITION: transition "${from}" -> "${to}" interdite${questId ? ` pour la quête "${questId}"` : ''}`
    );
  }
}

function findQuest(storage: StorageVersioned, questId: string): Quest {
  const quest = (storage.quests || []).find(q => q && q.id === questId);
  if (!quest) {
    const archived = (storage.archivedQuests || []).some(q => q && q.id === questId);
    throw new Error(
      archived
        ? `QUEST_ALREADY_ARCHIVED: la quête "${questId}" est archivée`
        : `QUEST_NOT_FOUND: la quête "${questId}" n'existe pas`
    );
  }
  return quest;
}

// ==========================================
// 2. ACCEPTATION (proposed -> active)
// ==========================================

/**
 * Le joueur accepte explicitement une proposition.
 * - proposée et non expirée (now < proposalExpiresAtUtc) ;
 * - calibration recalculée : totalAnnouncedXp >= expectedNativeXp, sinon refus ;
 * - gel à l'acceptation : initialExpectedNativeXp, acceptedAtUtc, windowStartUtc = acceptedAtUtc,
 *   fuseau, date locale de traitement. Critères et récompense ne changent plus ensuite.
 */
export function acceptQuest(
  storage: StorageVersioned,
  questId: string,
  nowUtc: string = new Date().toISOString(),
  timeZone: string = Intl.DateTimeFormat().resolvedOptions().timeZone
): Quest {
  const quest = findQuest(storage, questId);
  assertQuestTransition(quest.status, 'active', questId);

  const now = Date.parse(nowUtc);
  if (isNaN(now)) {
    throw new Error(`INVALID_DATE: horodatage d'acceptation invalide "${nowUtc}"`);
  }
  if (quest.proposalExpiresAtUtc) {
    const expiresAt = Date.parse(quest.proposalExpiresAtUtc);
    if (!isNaN(expiresAt) && now >= expiresAt) {
      throw new Error(`QUEST_PROPOSAL_EXPIRED: la proposition "${questId}" a expiré le ${quest.proposalExpiresAtUtc}`);
    }
  }

  // A4 : au plus MAX_ACTIVE_MAIN_QUESTS quêtes principales en cours (active ou ready_to_claim).
  // P1-08f : les légendaires ne comptent pas dans cette limite et n'y sont pas soumises.
  if (quest.type === 'main' && !quest.legendaryTier) {
    const activeMain = (storage.quests || []).filter(
      q => q && q.id !== quest.id && q.type === 'main' && !q.legendaryTier && (q.status === 'active' || q.status === 'ready_to_claim')
    ).length;
    if (activeMain >= MAX_ACTIVE_MAIN_QUESTS) {
      throw new Error(
        `QUEST_MAIN_LIMIT_REACHED: ${MAX_ACTIVE_MAIN_QUESTS} quêtes principales sont déjà en cours ; termine-en une avant d'en accepter une autre`
      );
    }
  }

  const expectedNativeXp = calculateExpectedNativeXp(quest.criteria);
  const announced = quest.reward?.totalAnnouncedXp ?? 0;
  if (announced < expectedNativeXp) {
    throw new Error(
      `QUEST_CALIBRATION_INVALID: récompense annoncée (${announced} XP) inférieure à l'XP natif attendu (${expectedNativeXp} XP)`
    );
  }

  // Toutes les vérifications sont passées : écriture.
  quest.status = 'active';
  quest.acceptedAtUtc = nowUtc;
  quest.windowStartUtc = nowUtc;
  quest.timezone = timeZone;
  quest.lastProcessedDateLocal = toLocalDateKey(new Date(now), timeZone);
  quest.reward = { ...quest.reward, initialExpectedNativeXp: expectedNativeXp };
  return quest;
}

// ==========================================
// 3. REFUS (proposed -> declined, décision A3)
// ==========================================

/**
 * Le joueur refuse une proposition : statut 'declined', trace conservée.
 * Aucun XP, aucun ÉA, aucun objet, aucun malus. Impossible sur une quête déjà acceptée.
 */
export function declineQuest(
  storage: StorageVersioned,
  questId: string,
  nowUtc: string = new Date().toISOString(),
  timeZone: string = Intl.DateTimeFormat().resolvedOptions().timeZone
): Quest {
  const quest = findQuest(storage, questId);
  assertQuestTransition(quest.status, 'declined', questId);
  if (isNaN(Date.parse(nowUtc))) {
    throw new Error(`INVALID_DATE: horodatage de refus invalide "${nowUtc}"`);
  }
  // P1-08f : une légendaire n'est jamais consommée par un refus. Elle reste proposée (même identité,
  // même récompense) et revient 7 jours calendaires locaux plus tard ; chaque report est tracé.
  if (quest.legendaryTier) {
    const todayLocal = toLocalDateKey(new Date(Date.parse(nowUtc)), timeZone);
    quest.deferredUntilLocalDate = addDaysToDateKey(todayLocal, LEGENDARY_DEFER_DAYS);
    quest.deferrals = [...(Array.isArray(quest.deferrals) ? quest.deferrals : []), nowUtc];
    return quest;
  }
  quest.status = 'declined';
  quest.declinedAtUtc = nowUtc;
  return quest;
}

// ==========================================
// 4. WRAPPERS TRANSACTIONNELS
// ==========================================

export async function acceptQuestTransaction(
  questId: string,
  onStateUpdated: (next: StorageVersioned) => void,
  nowUtc?: string,
  timeZone?: string
): Promise<{ success: boolean; result?: Quest; error?: string }> {
  return executeStorageMutation(
    fresh => {
      const quest = acceptQuest(fresh, questId, nowUtc, timeZone);
      return { next: fresh, result: quest };
    },
    onStateUpdated
  );
}

export async function declineQuestTransaction(
  questId: string,
  onStateUpdated: (next: StorageVersioned) => void,
  nowUtc?: string,
  timeZone?: string
): Promise<{ success: boolean; result?: Quest; error?: string }> {
  return executeStorageMutation(
    fresh => {
      const quest = declineQuest(fresh, questId, nowUtc, timeZone);
      return { next: fresh, result: quest };
    },
    onStateUpdated
  );
}

// ==========================================
// 5. ENTITÉS CIBLÉES (suppression d'habitude, tâche, projet)
// ==========================================

/** Quêtes non terminées (proposed, active, ready_to_claim) dont un critère cible cette entité. */
export function findQuestsTargetingEntity(storage: StorageVersioned, entityId: string): Quest[] {
  if (!entityId) return [];
  return (storage.quests || []).filter(q =>
    q && (q.status === 'proposed' || q.status === 'active' || q.status === 'ready_to_claim') &&
    (q.criteria || []).some(c => c?.constraints?.targetEntityId === entityId)
  );
}

const ENTITY_COLLECTION: Partial<Record<QuestCriterion['actionType'], (s: StorageVersioned) => { id: string }[]>> = {
  complete_habit: s => s.habits || [],
  complete_task: s => s.tasks || [],
  advance_project: s => s.projects || [],
  complete_session: s => s.sessions || [],
};

/**
 * Critères non remplis dont l'entité ciblée n'existe plus : ils ne pourront jamais progresser.
 * Les contributions déjà enregistrées sont conservées ; seul un signalement est produit.
 */
export function getUnreachableCriteria(storage: StorageVersioned, quest: Quest): QuestCriterion[] {
  return (quest?.criteria || []).filter(c => {
    const target = c?.constraints?.targetEntityId;
    if (!target) return false;
    const collection = ENTITY_COLLECTION[c.actionType];
    if (!collection) return false;
    const active = (c.contributions || []).filter(cb => cb.status === 'active').length;
    if (active >= c.targetCount) return false;
    return !collection(storage).some(e => e && e.id === target);
  });
}
