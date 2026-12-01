import type { StorageVersioned } from '../storage/types';
import type { LegendaryTier, Quest, QuestCriterion } from '../types/quests';
import { calculateExpectedNativeXp, validateQuestCalibration, validateQuestInvariants } from './questValidation';
import { getPlayerRank, isRankAtLeast } from './cosmeticShop';
import { toLocalDateKey } from './dateUtils';

/**
 * Quêtes légendaires (mission P1-08f), validées le 2026-12-01.
 *
 * - Une quête unique par palier de rang atteint (C, B, A, S, LEGEND), identifiant stable
 *   `quest-legendary-<palier>` : jamais dupliquée, jamais régénérée une fois créée.
 * - Débloquée uniquement par la progression réelle (rang calculé depuis les XPEvents), jamais achetée.
 * - Type 'main' : n'expire pas, ignorée par le renouvellement quotidien ; hors limite A4 des 2 principales.
 * - « Plus tard » (questLifecycle.declineQuest) : reste proposée, masquée 7 jours, même identité.
 * - Acceptée : permanente jusqu'à sa résolution ; récompense et critères figés comme toute quête.
 * - Récompenses exclusives : objets légendaires du catalogue (cadre doré réservé au palier LEGEND).
 */

export const LEGENDARY_TIERS: readonly LegendaryTier[] = ['C', 'B', 'A', 'S', 'LEGEND'];
export { LEGENDARY_DEFER_DAYS } from './questLifecycle';

type CriterionSpec = Omit<QuestCriterion, 'id' | 'contributions'>;

export interface LegendaryQuestDefinition {
  tier: LegendaryTier;
  title: string;
  description: string;
  criteria: CriterionSpec[];
  bonusXp: number;
  auraShards: number;
  cosmeticRewardIds: string[];
}

const habits = (n: number): CriterionSpec => ({
  category: 'xp_funded', actionType: 'complete_habit', constraints: {}, targetCount: n, unitLabel: 'validation',
});
const tasks = (n: number): CriterionSpec => ({
  category: 'xp_funded', actionType: 'complete_task', constraints: {}, targetCount: n, unitLabel: 'tâche',
});
const journals = (n: number): CriterionSpec => ({
  category: 'xp_funded', actionType: 'write_journal', constraints: {}, targetCount: n, unitLabel: 'entrée',
});
const projectAdvances = (n: number): CriterionSpec => ({
  category: 'action_only', actionType: 'advance_project', constraints: {}, targetCount: n, unitLabel: 'progression',
});
const sessions = (n: number): CriterionSpec => ({
  category: 'action_only', actionType: 'complete_session', constraints: {}, targetCount: n, unitLabel: 'session',
});

export const LEGENDARY_QUESTS: Record<LegendaryTier, LegendaryQuestDefinition> = {
  C: {
    tier: 'C',
    title: "Épreuve légendaire C : la Lame de l'Ombre",
    description: 'Ton éveil est confirmé. Prouve ta constance pour forger la Claymore de l\'Ombre.',
    criteria: [habits(20), tasks(5)],
    bonusXp: 150, auraShards: 100, cosmeticRewardIds: ['artifact-shadow-claymore'],
  },
  B: {
    tier: 'B',
    title: 'Épreuve légendaire B : le Souffle du Monarque',
    description: 'Les vétérans des raids portent une aura que tout le monde ressent.',
    criteria: [habits(40), tasks(10)],
    bonusXp: 300, auraShards: 200, cosmeticRewardIds: ['aura-monarch'],
  },
  A: {
    tier: 'A',
    title: "Épreuve légendaire A : l'Assassin des Ombres",
    description: "L'élite agit sur tous les fronts : habitudes, contrats et grands projets.",
    criteria: [habits(60), tasks(15), projectAdvances(5)],
    bonusXp: 500, auraShards: 300, cosmeticRewardIds: ['skin-shadow-assassin'],
  },
  S: {
    tier: 'S',
    title: "Épreuve légendaire S : le Souverain de l'Aura",
    description: 'Une discipline de rang S se lit aussi dans ta chronique.',
    criteria: [habits(80), tasks(20), journals(10)],
    bonusXp: 800, auraShards: 400, cosmeticRewardIds: ['title-aura-sovereign'],
  },
  LEGEND: {
    tier: 'LEGEND',
    title: 'Épreuve du Monarque : la Couronne Dorée',
    description: 'La dernière épreuve. Seuls les légendes portent le cadre doré.',
    criteria: [habits(100), tasks(30), journals(20), sessions(10)],
    // « Monarque des Ombres » (avatar-shadow-monarch) n'appartient pas au catalogue de la boutique
    // (COSMETIC_CATALOG) : il ne serait pas équipable, il n'est donc pas promis ici.
    bonusXp: 1200, auraShards: 500, cosmeticRewardIds: ['frame-gold-legend'],
  },
};

export function legendaryQuestId(tier: LegendaryTier): string {
  return `quest-legendary-${tier}`;
}

export function buildLegendaryQuest(
  tier: LegendaryTier,
  nowUtc: string,
  timeZone: string
): Quest {
  const def = LEGENDARY_QUESTS[tier];
  const criteria: QuestCriterion[] = def.criteria.map((c, i) => ({ id: `c${i + 1}`, contributions: [], ...c }));
  return {
    id: legendaryQuestId(tier),
    title: def.title,
    description: def.description,
    type: 'main',
    rank: 'B',
    status: 'proposed',
    criteria,
    reward: {
      totalAnnouncedXp: calculateExpectedNativeXp(criteria) + def.bonusXp,
      auraShards: def.auraShards,
      cosmeticRewardIds: [...def.cosmeticRewardIds],
    },
    createdAtUtc: nowUtc,
    lastProcessedDateLocal: toLocalDateKey(new Date(Date.parse(nowUtc)), timeZone),
    rolloverCount: 0,
    timezone: timeZone,
    generationCycleKey: `legendary:${tier}`,
    legendaryTier: tier,
  };
}

/** Une légendaire « reportée à plus tard » reste masquée tant que le jour local précède la date de retour. */
export function isLegendaryDeferred(quest: Quest, todayLocal: string): boolean {
  return !!quest.legendaryTier && !!quest.deferredUntilLocalDate && todayLocal < quest.deferredUntilLocalDate;
}

/**
 * Légendaires à proposer : paliers atteints dont la quête n'existe pas encore (active ou archivée).
 * Aucune écriture.
 */
export function generateLegendaryProposals(
  storage: StorageVersioned,
  nowUtc: string,
  timeZone: string
): Quest[] {
  const rank = getPlayerRank(storage);
  const existingIds = new Set(
    [...(storage?.quests || []), ...(storage?.archivedQuests || [])].filter(Boolean).map(q => q.id)
  );
  const out: Quest[] = [];
  for (const tier of LEGENDARY_TIERS) {
    if (!isRankAtLeast(rank, tier)) continue;
    if (existingIds.has(legendaryQuestId(tier))) continue;
    const quest = buildLegendaryQuest(tier, nowUtc, timeZone);
    if (!validateQuestCalibration(quest).isValid) continue;
    if (!validateQuestInvariants(quest, storage.xpEvents || []).isValid) continue;
    out.push(quest);
  }
  return out;
}
