import { Domain } from './domain';

// === 1. ENUMS ET TYPES DE QUÊTES ===
export type QuestType = 'daily' | 'main';
export type QuestRank = 'E' | 'D' | 'C' | 'B';
/**
 * Cycle de vie (P1-01). 'declined' (décision A3) : proposition refusée par le joueur,
 * uniquement depuis 'proposed', sans récompense ni malus. 'claimed', 'expired' et 'declined' sont terminaux.
 */
export type QuestStatus = 'proposed' | 'active' | 'ready_to_claim' | 'claimed' | 'expired' | 'declined';

export type QuestCriterionActionType = 
  | 'complete_habit'
  | 'complete_task'
  | 'write_journal'
  | 'advance_project'
  | 'complete_session';

export type CriterionCategory = 'xp_funded' | 'action_only';

// === 2. TRAÇABILITÉ DES OCCURRENCES ET CONTRIBUTIONS ===
export interface CriterionContribution {
  id: string;                         // UUID unique de la contribution (contributionId)
  actionId: string;                   // Clé canonique d'occurrence physique générée avec UUID d'instance (voir actionIdentity)
  nativeXpEventId?: string;           // ID exact de l'XPEvent natif associé (requis si xp_funded)
  contributedAtUtc: string;           // Horodatage ISO
  questId: string;                    // ID de la quête concernée
  criterionId: string;                // ID du critère concerné
  status: 'active' | 'revoked';       // État : 'active' ou 'revoked' (si action annulée)
}

export interface QuestCriterionConstraints {
  targetEntityId?: string;            // ID d'entité métier ciblée (habitId, taskId, etc.)
  domain?: Domain;                    // Domaine AURA ciblé
  minDurationMinutes?: number;        // Optionnel pour sessions / focus
}

export interface QuestCriterion {
  id: string;                         // Identifiant unique du critère dans la quête (ex: "crit-1")
  category: CriterionCategory;        // 'xp_funded' | 'action_only'
  actionType: QuestCriterionActionType;
  constraints: QuestCriterionConstraints;
  targetCount: number;                // Seuil entier >= 1
  contributions: CriterionContribution[]; // Source de vérité unique de progression (aucune valeur mutable dérivée)
  unitLabel: string;                  // Libellé UI (ex: "séance", "tâche", "entrée")
}

// === 3. RÉCOMPENSES ANNONCÉES ET FIGÉES ===
export interface QuestReward {
  totalAnnouncedXp: number;           // Total XP garanti (doit vérifier >= expectedNativeXp)
  auraShards: number;                 // Éclats d'Aura (ÉA)
  cosmeticRewardIds?: string[];       // Récompenses cosmétiques éventuelles
  initialExpectedNativeXp?: number;   // XP natif attendu figé à l'acceptation pour immunité aux changements de barème
}

// === 4. QUÊTE COMPLÈTE ===
export interface Quest {
  id: string;                         // UUID canonique de la quête
  title: string;
  description: string;
  type: QuestType;
  rank: QuestRank;
  status: QuestStatus;
  criteria: QuestCriterion[];         // Au moins 1 critère obligatoire
  reward: QuestReward;
  
  // Dimensions temporelles
  createdAtUtc: string;               // Moment de génération de la proposition
  proposalExpiresAtUtc?: string;      // Échéance minuit local pour propositions daily
  acceptedAtUtc?: string;             // Date d'acceptation explicite par le joueur
  completedAtUtc?: string;            // Date de passage à ready_to_claim
  claimedAtUtc?: string;              // Date de réclamation scellée
  declinedAtUtc?: string;             // Date du refus explicite par le joueur (A3)
  expiredAtUtc?: string;              // Date d'expiration d'une proposition (P1-02)
  generationCycleKey?: string;        // Cycle de génération : date locale (daily) ou semaine ISO locale (main, A3-b)
  
  // Fenêtre temporelle pour Kuhn
  windowStartUtc?: string;            // Borne inférieure (= acceptedAtUtc une fois acceptée)
  windowEndUtc?: string;              // Borne supérieure optionnelle
  
  // CARRY & Fuseaux
  lastProcessedDateLocal: string;     // Date "YYYY-MM-DD" dans le fuseau du joueur
  rolloverCount: number;              // Nombre entier de passages de minuit en cours d'activité
  carriedFromQuestId?: string;        // Traçabilité en cas de report
  timezone: string;                   // Fuseau IANA au moment de l'acceptation

  // Quêtes légendaires (P1-08f) : une par palier de rang atteint, type 'main', hors limite A4
  legendaryTier?: LegendaryTier;      // Palier du chasseur qui a débloqué la quête
  deferredUntilLocalDate?: string;    // « Plus tard » : masquée tant que le jour local est antérieur à cette date "YYYY-MM-DD"
  deferrals?: string[];               // Horodatages ISO de chaque « Plus tard » (trace conservée)
}

/** Paliers légendaires (P1-08f) : rangs du chasseur C, B, A, S, LEGEND. */
export type LegendaryTier = 'C' | 'B' | 'A' | 'S' | 'LEGEND';

// === DIFFICULTÉ ADAPTATIVE (P2-01) ===
export interface QuestDifficultyChange {
  atUtc: string;
  localDate: string;                  // Jour local du changement "YYYY-MM-DD"
  from: QuestRank | null;             // null : niveau initial (rang du chasseur plafonné à B)
  to: QuestRank;
  resolved: number;                   // Quêtes résolues sur la fenêtre d'évaluation
  successRate: number | null;         // 0-100, null pour le niveau initial
}

export interface QuestDifficultyState {
  level: QuestRank;
  /** Jour local du dernier changement par évaluation (le niveau initial n'en est pas un). */
  lastChangeLocalDate?: string;
  history: QuestDifficultyChange[];
}

// === 5. REGISTRE GLOBAL D'ALLOCATION EXCLUSIVE ===
export interface QuestAllocationRecord {
  id: string;                         // UUID de l'enregistrement d'allocation
  questId: string;                    // Quête ayant financé son bonus avec cet événement
  criterionId: string;                // Critère financé
  allocatedEventId: string;           // ID unique de l'XPEvent natif consommé (UNIQUE GLOBALEMENT)
  claimedAtUtc: string;               // Horodatage ISO de réclamation ou d'allocation
  allocatedXpValue: number;           // Valeur XP déduite
  contributionId?: string;            // ID de la contribution concernée
  actionId?: string;                  // ID de l'occurrence d'action physique
}

// === 6. INVENTAIRE COSMÉTIQUE DÉDIÉ ===
export interface UserCosmeticsInventory {
  auraShards: number;                 // Monnaie virtuelle (0 impact sur niveau ou rang)
  unlockedCosmeticIds: string[];      // Cosmétiques débloqués
  equipped: {
    avatarFrame?: string;
    title?: string;
    themeSkin?: string;               // Skin d'interface (P1-09), hors boutique
    characterSkin?: string;           // P1-08 : skin de personnage
    aura?: string;                    // P1-08 : aura
    artifact?: string;                // P1-08 : artefact
  };
}

// === 7. REGISTRE DES ÉCLATS D'AURA (P1-07) ===
export type AuraTransactionType = 'quest_reward' | 'shop_purchase' | 'migration_opening';

export interface AuraTransaction {
  id: string;                         // Identifiant unique de l'écriture
  type: AuraTransactionType;
  amount: number;                     // Montant signé : > 0 crédit, < 0 dépense
  sourceId: string;                   // Quête récompensée, objet acheté, ou "opening"
  atUtc: string;                      // Horodatage ISO
}
