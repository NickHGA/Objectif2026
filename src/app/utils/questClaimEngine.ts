import type { StorageVersioned } from '../storage/types';
import type { Quest, QuestAllocationRecord } from '../types/quests';
import type { XPEvent } from '../types/gamification';
import { 
  computeQuestXPAllocations, 
  validateAllocationInvariants, 
  ExactSolverConfig,
  KuhnAllocationResult
} from './kuhnMatching';
import { canClaimQuest, validateQuestInvariants, validateStorageInvariants } from './questValidation';
import { executeStorageMutation } from '../storage/storageTransaction';
import { assertQuestTransition } from './questLifecycle';
import { ensureAuraLedger, appendAuraTransaction } from './auraLedger';

// ==========================================
// 1. TYPES DU MOTEUR DE RÉCLAMATION ET PERSISTANCE
// ==========================================

export interface PersistAllocationsResult {
  updatedStorage: StorageVersioned;
  newAllocations: QuestAllocationRecord[];
  allocationResult: KuhnAllocationResult;
}

export interface ClaimQuestResult {
  updatedStorage: StorageVersioned;
  quest: Quest;
  totalAnnouncedXp: number;
  allocatedNativeXp: number;
  bonusXp: number;
  bonusEvent?: XPEvent;
  auraShardsAwarded: number;
  cosmeticsAwarded: string[];
  newAllocations: QuestAllocationRecord[];
}

export interface QuestClaimabilityCheck {
  canClaim: boolean;
  quest?: Quest;
  allocatedNativeXp: number;
  bonusXp: number;
  reasons: string[];
}

// ==========================================
// 2. INSPECTION ET CALCULS DE RÉCOMPENSE
// ==========================================

/**
 * Calcule la somme totale des XP natifs historiquement alloués à une quête spécifique.
 */
export function getQuestAllocatedNativeXp(storage: StorageVersioned, questId: string): number {
  if (!storage || !Array.isArray(storage.questAllocations) || !questId) return 0;
  let total = 0;
  for (const alloc of storage.questAllocations) {
    if (alloc && alloc.questId === questId && typeof alloc.allocatedXpValue === 'number') {
      total += alloc.allocatedXpValue;
    }
  }
  return total;
}

/**
 * Calcule le bonus XP résiduel pour une quête selon la règle AURA non négociable :
 * bonusXP = max(0, totalAnnouncedXp - allocatedNativeXp)
 */
export function calculateQuestBonusXp(quest: Quest, allocatedNativeXp: number): number {
  const totalAnnouncedXp = quest?.reward?.totalAnnouncedXp ?? 0;
  return Math.max(0, totalAnnouncedXp - allocatedNativeXp);
}

/**
 * Évalue si une quête est immédiatement réclamable dans le stockage fourni.
 */
export function evaluateQuestClaimability(
  storage: StorageVersioned,
  questId: string
): QuestClaimabilityCheck {
  const reasons: string[] = [];
  if (!storage) {
    return { canClaim: false, allocatedNativeXp: 0, bonusXp: 0, reasons: ['Stockage nul ou indéfini'] };
  }

  const quest = (storage.quests || []).find(q => q && q.id === questId);
  if (!quest) {
    const isArchived = (storage.archivedQuests || []).some(q => q && q.id === questId);
    if (isArchived) {
      return { canClaim: false, allocatedNativeXp: 0, bonusXp: 0, reasons: [`La quête "${questId}" est déjà archivée`] };
    }
    return { canClaim: false, allocatedNativeXp: 0, bonusXp: 0, reasons: [`Quête "${questId}" introuvable`] };
  }

  if (quest.status === 'claimed' || quest.claimedAtUtc) {
    reasons.push(`La quête "${questId}" a déjà été réclamée le ${quest.claimedAtUtc || 'inconnu'}`);
  } else if (quest.status !== 'ready_to_claim') {
    reasons.push(`La quête "${questId}" a le statut "${quest.status}" (attendu : "ready_to_claim")`);
  }

  if (!canClaimQuest(quest)) {
    reasons.push(`Tous les critères de la quête "${questId}" ne sont pas complétés`);
  }

  const qVal = validateQuestInvariants(quest, storage.xpEvents);
  if (!qVal.isValid) {
    reasons.push(...qVal.errors);
  }

  const allocatedNativeXp = getQuestAllocatedNativeXp(storage, questId);
  const bonusXp = calculateQuestBonusXp(quest, allocatedNativeXp);

  return {
    canClaim: reasons.length === 0,
    quest,
    allocatedNativeXp,
    bonusXp,
    reasons
  };
}

// ==========================================
// 3. PERSISTANCE TRANSACTIONNELLE DES ALLOCATIONS
// ==========================================

/**
 * Persiste de manière pure les allocations d'XP admissibles calculées dans storage.questAllocations.
 * 
 * Règles strictes :
 * 1. Vérification préalable de l'intégrité de toutes les allocations historiques.
 *    Si une allocation historique est incohérente, l'opération est immédiatement bloquée.
 * 2. Exécution du solveur hybride d'allocation XP.
 * 3. Vérification de l'absence d'erreur ou d'atteinte de limite du solveur.
 * 4. Validation des nouvelles allocations avec validateAllocationInvariants.
 * 5. Ajout sans écrasement dans storage.questAllocations.
 * 6. Re-validation finale des invariants du document complet.
 */
export function applyPersistQuestAllocations(
  storage: StorageVersioned,
  customAllocatedAtUtc?: string,
  solverConfig?: Partial<ExactSolverConfig>
): PersistAllocationsResult {
  if (!storage || typeof storage !== 'object') {
    throw new Error('PERSIST_ALLOCATIONS_FAILED: Stockage invalide ou non-objet');
  }

  const allocatedAtUtc = customAllocatedAtUtc || new Date().toISOString();

  // 1. Audit préalable strict des allocations historiques existantes
  const historicalValidation = validateAllocationInvariants(storage, []);
  if (!historicalValidation.isValid) {
    throw new Error(
      `HISTORICAL_ALLOCATION_INVALID: Données d'allocations historiques incohérentes : ${historicalValidation.errors.join(' ; ')}`
    );
  }

  // 2. Calcul pur des allocations admissibles par le moteur hybride
  const allocationResult = computeQuestXPAllocations(storage, allocatedAtUtc, solverConfig);

  // 3. Rejet immédiat si le solveur signale une erreur ou une limite atteinte
  if (allocationResult.solverStatus === 'limit_reached') {
    throw new Error(
      `LIMIT_REACHED: Calcul d'allocation arrêté (${allocationResult.limitReachedReason || 'limite atteinte'}). Aucune allocation persistée.`
    );
  }

  if (allocationResult.errors && allocationResult.errors.length > 0) {
    throw new Error(
      `ALLOCATION_COMPUTATION_FAILED: Le calcul d'allocation a retourné des erreurs : ${allocationResult.errors.join(' ; ')}`
    );
  }

  // 4. Si aucune nouvelle allocation n'est proposée, retourner le stockage inchangé
  if (!allocationResult.proposedAllocations || allocationResult.proposedAllocations.length === 0) {
    return {
      updatedStorage: storage,
      newAllocations: [],
      allocationResult
    };
  }

  // 5. Validation formelle des nouvelles allocations proposées
  const newAllocValidation = validateAllocationInvariants(storage, allocationResult.proposedAllocations);
  if (!newAllocValidation.isValid) {
    throw new Error(
      `NEW_ALLOCATION_INVALID: Les nouvelles allocations violent les invariants : ${newAllocValidation.errors.join(' ; ')}`
    );
  }

  // 6. Insertion sûre dans storage.questAllocations
  if (!Array.isArray(storage.questAllocations)) {
    storage.questAllocations = [];
  }
  storage.questAllocations.push(...allocationResult.proposedAllocations);

  // 7. Validation finale de cohérence globale du stockage
  const storageValidation = validateStorageInvariants(storage);
  if (!storageValidation.isValid) {
    throw new Error(
      `STORAGE_INVARIANTS_VIOLATED: Invariants de stockage violés après allocation : ${storageValidation.errors.join(' ; ')}`
    );
  }

  return {
    updatedStorage: storage,
    newAllocations: allocationResult.proposedAllocations,
    allocationResult
  };
}

// ==========================================
// 4. RÉCLAMATION ATOMIQUE DES QUÊTES
// ==========================================

/**
 * Réclame une quête terminée ('ready_to_claim') de manière pure, atomique et scellée.
 * 
 * Séquence non négociable :
 * 1. Vérification que la quête existe et est 'ready_to_claim'.
 * 2. Vérification des invariants de la quête et complétion de tous ses critères.
 * 3. Vérification de l'intégrité de toutes les allocations historiques.
 * 4. Calcul et persistance atomique des allocations XP pour les quêtes actives/ready_to_claim.
 * 5. Calcul précis de l'XP natif alloué à la quête et du bonusXP = max(0, totalAnnouncedXp - allocatedNativeXp).
 * 6. Création de l'XPEvent 'quest_bonus' si bonusXP > 0 (valeur strictement positive requise).
 * 7. Crédit des Éclats d'Aura (auraShards) et déverrouillage des cosmétiques.
 * 8. Passage scellé de la quête au statut 'claimed' avec claimedAtUtc horodaté.
 * 9. Re-validation finale des invariants du document complet.
 */
export function applyClaimQuest(
  storage: StorageVersioned,
  questId: string,
  customClaimedAtUtc?: string,
  solverConfig?: Partial<ExactSolverConfig>
): ClaimQuestResult {
  if (!storage || typeof storage !== 'object') {
    throw new Error('CLAIM_QUEST_FAILED: Stockage invalide ou non-objet');
  }

  const claimedAtUtc = customClaimedAtUtc || new Date().toISOString();

  // 1. Recherche de la quête cible
  const quest = (storage.quests || []).find(q => q && q.id === questId);
  if (!quest) {
    const isArchived = (storage.archivedQuests || []).some(q => q && q.id === questId);
    if (isArchived) {
      throw new Error(`QUEST_ALREADY_ARCHIVED: La quête "${questId}" est déjà archivée et ne peut plus être réclamée`);
    }
    throw new Error(`QUEST_NOT_FOUND: La quête "${questId}" n'existe pas dans storage.quests`);
  }

  // 2. Vérification d'état et anti-double réclamation
  if (quest.status === 'claimed' || quest.claimedAtUtc) {
    throw new Error(
      `QUEST_ALREADY_CLAIMED: La quête "${questId}" a déjà été réclamée le ${quest.claimedAtUtc || 'inconnu'}`
    );
  }

  if (quest.status !== 'ready_to_claim') {
    throw new Error(
      `QUEST_NOT_READY: La quête "${questId}" a le statut "${quest.status}" et n'est pas prête à être réclamée (attendu: "ready_to_claim")`
    );
  }

  if (!canClaimQuest(quest)) {
    throw new Error(
      `QUEST_CRITERIA_INCOMPLETE: Tous les critères de la quête "${questId}" ne sont pas accomplis`
    );
  }

  // 3. Validation des invariants intrinsèques de la quête
  const qVal = validateQuestInvariants(quest, storage.xpEvents);
  if (!qVal.isValid) {
    throw new Error(
      `QUEST_INVARIANTS_INVALID: Invariants de la quête "${questId}" violés : ${qVal.errors.join(' ; ')}`
    );
  }

  // 4. Audit préalable de l'historique des allocations
  const histVal = validateAllocationInvariants(storage, []);
  if (!histVal.isValid) {
    throw new Error(
      `HISTORICAL_ALLOCATION_INVALID: Allocations historiques incohérentes : ${histVal.errors.join(' ; ')}`
    );
  }

  // 5. Calcul et intégration atomique des allocations XP pour synchroniser les financements
  const persistAllocRes = applyPersistQuestAllocations(storage, claimedAtUtc, solverConfig);
  const newAllocations = persistAllocRes.newAllocations;

  // 6. Calcul de l'XP natif alloué à la quête réclamée
  const totalAllocatedNativeXp = getQuestAllocatedNativeXp(storage, questId);
  const totalAnnouncedXp = quest.reward?.totalAnnouncedXp ?? 0;

  // Contrôle strict du respect du plafond annoncé
  if (totalAllocatedNativeXp > totalAnnouncedXp) {
    throw new Error(
      `BUDGET_OVERFLOW: L'XP natif alloué (${totalAllocatedNativeXp}) dépasse le budget annoncé (${totalAnnouncedXp}) pour la quête "${questId}"`
    );
  }

  // 7. Calcul du bonus XP
  const bonusXp = calculateQuestBonusXp(quest, totalAllocatedNativeXp);

  // 8. Création de l'XPEvent quest_bonus si bonusXp > 0
  let bonusEvent: XPEvent | undefined;
  if (bonusXp > 0) {
    bonusEvent = {
      id: crypto.randomUUID(),
      type: 'quest_bonus',
      value: bonusXp,
      timestamp: claimedAtUtc,
      relatedEntityId: quest.id,
      relatedEntityType: 'quest'
    };
    if (!Array.isArray(storage.xpEvents)) {
      storage.xpEvents = [];
    }
    storage.xpEvents.push(bonusEvent);
  }

  // 9. Attribution des Éclats d'Aura
  // P1-07 : crédit tracé dans le registre des Éclats d'Aura (solde = somme du registre)
  const auraShardsAwarded = quest.reward?.auraShards ?? 0;
  ensureAuraLedger(storage);
  if (auraShardsAwarded > 0) {
    appendAuraTransaction(storage, {
      id: crypto.randomUUID(),
      type: 'quest_reward',
      amount: auraShardsAwarded,
      sourceId: quest.id,
      atUtc: claimedAtUtc
    });
  }

  // 10. Déverrouillage des cosmétiques associés
  const cosmeticsAwarded: string[] = [];
  if (quest.reward?.cosmeticRewardIds && Array.isArray(quest.reward.cosmeticRewardIds)) {
    if (!storage.cosmeticsInventory || typeof storage.cosmeticsInventory !== 'object') {
      storage.cosmeticsInventory = { auraShards: 0, unlockedCosmeticIds: [], equipped: {} };
    }
    if (!Array.isArray(storage.cosmeticsInventory.unlockedCosmeticIds)) {
      storage.cosmeticsInventory.unlockedCosmeticIds = [];
    }
    for (const cosId of quest.reward.cosmeticRewardIds) {
      if (cosId && typeof cosId === 'string' && !storage.cosmeticsInventory.unlockedCosmeticIds.includes(cosId)) {
        storage.cosmeticsInventory.unlockedCosmeticIds.push(cosId);
        cosmeticsAwarded.push(cosId);
      }
    }
  }

  // 11. Scellement officiel de la quête réclamée
  assertQuestTransition(quest.status, 'claimed', quest.id);
  quest.status = 'claimed';
  quest.claimedAtUtc = claimedAtUtc;

  // 12. Validation finale des invariants du document complet
  const finalStorageVal = validateStorageInvariants(storage);
  if (!finalStorageVal.isValid) {
    throw new Error(
      `STORAGE_INVARIANTS_VIOLATED: Invariants de stockage violés après réclamation : ${finalStorageVal.errors.join(' ; ')}`
    );
  }

  return {
    updatedStorage: storage,
    quest,
    totalAnnouncedXp,
    allocatedNativeXp: totalAllocatedNativeXp,
    bonusXp,
    bonusEvent,
    auraShardsAwarded,
    cosmeticsAwarded,
    newAllocations
  };
}

// ==========================================
// 5. WRAPPERS TRANSACTIONNELS ASYNCHRONES
// ==========================================

/**
 * Exécute la persistance des allocations dans une transaction Web Locks centralisée.
 */
export async function persistQuestAllocationsTransaction(
  onStateUpdated?: (next: StorageVersioned) => void,
  customAllocatedAtUtc?: string,
  solverConfig?: Partial<ExactSolverConfig>
): Promise<{ success: boolean; result?: PersistAllocationsResult; error?: string }> {
  return executeStorageMutation(
    freshStorage => {
      const result = applyPersistQuestAllocations(freshStorage, customAllocatedAtUtc, solverConfig);
      return { next: result.updatedStorage, result };
    },
    onStateUpdated || (() => {})
  );
}

/**
 * Exécute la réclamation d'une quête dans une transaction Web Locks centralisée.
 */
export async function claimQuestTransaction(
  questId: string,
  onStateUpdated?: (next: StorageVersioned) => void,
  customClaimedAtUtc?: string,
  solverConfig?: Partial<ExactSolverConfig>
): Promise<{ success: boolean; result?: ClaimQuestResult; error?: string }> {
  return executeStorageMutation(
    freshStorage => {
      const result = applyClaimQuest(freshStorage, questId, customClaimedAtUtc, solverConfig);
      return { next: result.updatedStorage, result };
    },
    onStateUpdated || (() => {})
  );
}
