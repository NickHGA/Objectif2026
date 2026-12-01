import type { StorageVersioned } from '../storage/types';
import type { Quest, QuestCriterion, QuestRank, QuestStatus, QuestType } from '../types/quests';
import { getQuestAllocatedNativeXp, calculateQuestBonusXp } from './questClaimEngine';
import { getUnreachableCriteria, MAX_ACTIVE_MAIN_QUESTS } from './questLifecycle';
import { isLegendaryDeferred } from './legendaryQuests';
import { getCosmeticItem } from '../config/assets';
import { toLocalDateKey } from './dateUtils';
import type { LegendaryTier } from '../types/quests';

/**
 * Modèle d'affichage du Quest Board (mission P1-05). Fonction pure : tout ce que l'écran montre
 * (zones, libellés en clair, montants, compte à rebours, actions possibles) est calculé ici à partir
 * des données enregistrées, et testé sans navigateur.
 */

export interface CriterionView {
  id: string;
  label: string;
  progress: number;
  target: number;
  done: boolean;
  unreachable: boolean;
  fundsXp: boolean;
}

export interface QuestCardView {
  id: string;
  title: string;
  description: string;
  type: QuestType;
  typeLabel: string;
  rank: QuestRank;
  status: QuestStatus;
  statusLabel: string;
  archived: boolean;
  criteria: CriterionView[];
  announcedXp: number;
  auraShards: number;
  cosmeticsCount: number;
  /** Noms des objets promis (catalogue), pour les récompenses exclusives. */
  cosmeticNames: string[];
  /** P1-08f : palier de la quête légendaire. */
  legendaryTier?: LegendaryTier;
  /** P1-08f : nombre de « Plus tard » déjà utilisés. */
  deferralsCount: number;
  /** XP natif déjà alloué à la quête par tes actions. */
  allocatedNativeXp: number;
  /** Bonus restant à recevoir à la réclamation : max(0, annoncé - alloué). */
  remainingBonusXp: number;
  /** Bonus effectivement crédité (quête réclamée). */
  creditedBonusXp?: number;
  rolloverCount: number;
  /** Millisecondes avant expiration d'une proposition quotidienne. */
  expiresInMs?: number;
  canAccept: boolean;
  acceptBlockedReason?: string;
  /** Date de référence pour l'historique (réclamation, expiration, refus). */
  closedAtUtc?: string;
}

export interface QuestBoardModel {
  dailyProposals: QuestCardView[];
  mainProposals: QuestCardView[];
  /** P1-08f : légendaires proposées (celles reportées à plus tard sont masquées). */
  legendaryProposals: QuestCardView[];
  active: QuestCardView[];
  readyToClaim: QuestCardView[];
  history: QuestCardView[];
  activeMainCount: number;
}

const STATUS_LABELS: Record<QuestStatus, string> = {
  proposed: 'Proposée',
  active: 'En cours',
  ready_to_claim: 'Prête à réclamer',
  claimed: 'Réclamée',
  expired: 'Expirée',
  declined: 'Refusée',
};

function entityName(storage: StorageVersioned, c: QuestCriterion): string | undefined {
  const id = c.constraints?.targetEntityId;
  if (!id) return undefined;
  const pools: Record<string, { id: string; name?: string; title?: string }[]> = {
    complete_habit: storage.habits || [],
    complete_task: storage.tasks || [],
    advance_project: storage.projects || [],
    complete_session: storage.sessions || [],
  };
  const found = (pools[c.actionType] || []).find(e => e && e.id === id);
  return found ? (found.name ?? found.title) : undefined;
}

/** Libellé du critère en langage clair (sans compteur). */
export function describeCriterion(storage: StorageVersioned, c: QuestCriterion): string {
  const name = entityName(storage, c);
  const target = c.constraints?.targetEntityId;
  const quoted = name ? `« ${name} »` : target ? '(cible supprimée)' : '';
  switch (c.actionType) {
    case 'complete_habit':
      return target ? `Valider l'habitude ${quoted}` : 'Valider une habitude';
    case 'complete_task':
      return target ? `Accomplir la tâche ${quoted}` : 'Accomplir une tâche';
    case 'write_journal':
      return 'Écrire ton journal';
    case 'advance_project':
      return target ? `Faire progresser le projet ${quoted}` : 'Faire progresser un projet';
    case 'complete_session': {
      const min = c.constraints?.minDurationMinutes;
      return min ? `Terminer une session de focus d'au moins ${min} min` : 'Terminer une session de focus';
    }
    default:
      return c.actionType;
  }
}

function closedAt(q: Quest): string | undefined {
  if (q.status === 'claimed') return q.claimedAtUtc;
  if (q.status === 'expired') return q.expiredAtUtc ?? q.proposalExpiresAtUtc;
  if (q.status === 'declined') return q.declinedAtUtc;
  return undefined;
}

function isLiveProposal(q: Quest, now: number): boolean {
  if (q.status !== 'proposed') return false;
  if (q.legendaryTier) return !isLegendaryDeferred(q, toLocalDateKey(new Date(now)));
  if (!q.proposalExpiresAtUtc) return true;
  const exp = Date.parse(q.proposalExpiresAtUtc);
  return isNaN(exp) || now < exp;
}

function toCard(storage: StorageVersioned, q: Quest, now: number, archived: boolean, activeMainCount: number): QuestCardView {
  const unreachableIds = new Set(getUnreachableCriteria(storage, q).map(c => c.id));
  const criteria: CriterionView[] = (q.criteria || []).map(c => {
    const progress = (c.contributions || []).filter(cb => cb.status === 'active').length;
    return {
      id: c.id,
      label: describeCriterion(storage, c),
      progress: Math.min(progress, c.targetCount),
      target: c.targetCount,
      done: progress >= c.targetCount,
      unreachable: unreachableIds.has(c.id),
      fundsXp: c.category === 'xp_funded',
    };
  });

  const allocatedNativeXp = getQuestAllocatedNativeXp(storage, q.id);
  const card: QuestCardView = {
    id: q.id,
    title: q.title,
    description: q.description,
    type: q.type,
    typeLabel: q.legendaryTier ? 'Légendaire' : q.type === 'daily' ? 'Quotidienne' : 'Principale',
    rank: q.rank,
    status: q.status,
    statusLabel: STATUS_LABELS[q.status] ?? q.status,
    archived,
    criteria,
    announcedXp: q.reward?.totalAnnouncedXp ?? 0,
    auraShards: q.reward?.auraShards ?? 0,
    cosmeticsCount: q.reward?.cosmeticRewardIds?.length ?? 0,
    cosmeticNames: (q.reward?.cosmeticRewardIds || []).map(id => getCosmeticItem(id)?.name).filter((n): n is string => !!n),
    legendaryTier: q.legendaryTier,
    deferralsCount: Array.isArray(q.deferrals) ? q.deferrals.length : 0,
    allocatedNativeXp,
    remainingBonusXp: q.status === 'claimed' ? 0 : calculateQuestBonusXp(q, allocatedNativeXp),
    rolloverCount: q.rolloverCount || 0,
    canAccept: false,
    closedAtUtc: closedAt(q),
  };

  if (q.status === 'claimed') {
    card.creditedBonusXp = (storage.xpEvents || [])
      .filter(e => e && e.type === 'quest_bonus' && e.relatedEntityId === q.id)
      .reduce((n, e) => n + (e.value || 0), 0);
  }

  if (q.status === 'proposed') {
    if (q.proposalExpiresAtUtc) {
      const exp = Date.parse(q.proposalExpiresAtUtc);
      if (!isNaN(exp)) card.expiresInMs = Math.max(0, exp - now);
    }
    if (q.type === 'main' && !q.legendaryTier && activeMainCount >= MAX_ACTIVE_MAIN_QUESTS) {
      card.acceptBlockedReason = `Tu as déjà ${MAX_ACTIVE_MAIN_QUESTS} quêtes principales en cours.`;
    } else if (unreachableIds.size > 0) {
      card.acceptBlockedReason = 'La cible de cette quête a été supprimée.';
    } else {
      card.canAccept = true;
    }
  }

  return card;
}

const byClosedDesc = (a: QuestCardView, b: QuestCardView) =>
  (b.closedAtUtc || '').localeCompare(a.closedAtUtc || '') || a.id.localeCompare(b.id);

export function buildQuestBoardModel(storage: StorageVersioned, nowUtc: string = new Date().toISOString()): QuestBoardModel {
  const now = Date.parse(nowUtc);
  const quests = (storage?.quests || []).filter(Boolean);
  const archived = (storage?.archivedQuests || []).filter(Boolean);
  const activeMainCount = quests.filter(q => q.type === 'main' && !q.legendaryTier && (q.status === 'active' || q.status === 'ready_to_claim')).length;
  const card = (q: Quest, isArchived = false) => toCard(storage, q, now, isArchived, activeMainCount);

  const live = quests.filter(q => isLiveProposal(q, now));
  return {
    dailyProposals: live.filter(q => q.type === 'daily').map(q => card(q)),
    mainProposals: live.filter(q => q.type === 'main' && !q.legendaryTier).map(q => card(q)),
    legendaryProposals: live.filter(q => !!q.legendaryTier).map(q => card(q)),
    active: quests.filter(q => q.status === 'active').map(q => card(q)),
    readyToClaim: quests.filter(q => q.status === 'ready_to_claim').map(q => card(q)),
    history: [
      ...quests.filter(q => q.status === 'claimed' || q.status === 'expired' || q.status === 'declined').map(q => card(q)),
      ...archived.map(q => card(q, true)),
    ].sort(byClosedDesc),
    activeMainCount,
  };
}

/** Compte à rebours lisible : « 3 h 12 min », « 45 min », « moins d'une minute ». */
export function formatCountdown(ms: number): string {
  if (ms < 60_000) return "moins d'une minute";
  const totalMin = Math.floor(ms / 60_000);
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  if (h === 0) return `${m} min`;
  return m === 0 ? `${h} h` : `${h} h ${m} min`;
}

/** Nombre de propositions encore acceptables (pour le Dashboard). */
export function countLiveProposals(quests: Quest[], nowUtc: string = new Date().toISOString()): number {
  const now = Date.parse(nowUtc);
  return (quests || []).filter(q => q && isLiveProposal(q, now)).length;
}
