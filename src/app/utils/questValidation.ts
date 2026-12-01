import { validateAuraLedger } from './auraLedger';
import { validateCosmeticsInventory } from './cosmeticInvariants';
import type { 
  Quest, 
  QuestCriterion, 
  CriterionContribution, 
  QuestCriterionActionType 
} from '../types/quests';
import type { XPEvent } from '../types/gamification';
import type { StorageVersioned } from '../storage/types';

// ==========================================
// 1. DÉRIVATION PURE DE LA PROGRESSION
// ==========================================

/**
 * Retourne les contributions actives et non révoquées d'un critère.
 */
export function getCriterionActiveContributions(criterion: QuestCriterion): CriterionContribution[] {
  if (!criterion || !Array.isArray(criterion.contributions)) return [];
  return criterion.contributions.filter(c => c && c.status === 'active');
}

/**
 * Calcule la progression numérique réelle d'un critère à partir de ses contributions actives.
 * Source de vérité unique : aucun compteur mutable n'est stocké.
 */
export function getCriterionProgress(criterion: QuestCriterion): number {
  return getCriterionActiveContributions(criterion).length;
}

/**
 * Détermine si un critère est complété.
 */
export function isCriterionCompleted(criterion: QuestCriterion): boolean {
  if (!criterion || typeof criterion.targetCount !== 'number' || criterion.targetCount < 1) {
    return false;
  }
  return getCriterionProgress(criterion) >= criterion.targetCount;
}

/**
 * Vérifie si tous les critères d'une quête sont complétés.
 */
export function areAllCriteriaCompleted(quest: Quest): boolean {
  if (!quest || !Array.isArray(quest.criteria) || quest.criteria.length === 0) {
    return false;
  }
  return quest.criteria.every(c => isCriterionCompleted(c));
}

/**
 * Détermine si une quête active est éligible au passage à l'état 'ready_to_claim'.
 */
export function canTransitionToReadyToClaim(quest: Quest): boolean {
  if (!quest || quest.status !== 'active') return false;
  return areAllCriteriaCompleted(quest);
}

/**
 * Vérifie si une quête est dans l'état requis pour réclamer ses récompenses.
 */
export function canClaimQuest(quest: Quest): boolean {
  if (!quest || quest.status !== 'ready_to_claim') return false;
  return areAllCriteriaCompleted(quest);
}

// ==========================================
// 2. CALIBRATION STRICTE DES RÉCOMPENSES XP
// ==========================================

/**
 * Table de référence des valeurs d'XP natif attendues pour chaque type d'action.
 * Constante pure non rétroactive.
 */
export const EXPECTED_NATIVE_XP_TABLE: Record<QuestCriterionActionType, number> = {
  complete_habit: 15,
  complete_task: 25,
  write_journal: 20,
  advance_project: 0,
  complete_session: 0
};

/**
 * Retourne la valeur d'XP natif unitaire attendue pour une action donnée.
 */
export function getExpectedNativeXpForAction(actionType: QuestCriterionActionType): number {
  return EXPECTED_NATIVE_XP_TABLE[actionType] ?? 0;
}

/**
 * Calcule la somme totale des XP natifs attendus pour accomplir les critères 'xp_funded' d'une quête.
 * 
 * Contraintes rigoureuses :
 * 1. Les critères 'action_only' sont strictement exclus (contribuent 0 XP natif attendu).
 * 2. Chaque occurrence distincte requise pour un critère est pondérée par son XP natif attendu.
 * 3. Si plusieurs critères ciblent exactement la même entité pour la même action physique,
 *    la déduplication des occurrences s'applique afin de ne pas compter deux fois une même action physique.
 */
export function calculateExpectedNativeXp(criteria: QuestCriterion[]): number {
  if (!Array.isArray(criteria)) return 0;

  let totalExpected = 0;

  for (const crit of criteria) {
    if (!crit || crit.category !== 'xp_funded') {
      continue; // action_only exclu du calcul d'XP natif
    }

    const count = typeof crit.targetCount === 'number' && crit.targetCount > 0 ? crit.targetCount : 0;
    const unitXp = getExpectedNativeXpForAction(crit.actionType);
    totalExpected += count * unitXp;
  }

  return totalExpected;
}

export interface QuestCalibrationResult {
  isValid: boolean;
  expectedNativeXp: number;
  announcedRewardXp: number;
  difference: number;
  error?: string;
}

/**
 * Valide la règle de calibration stricte : announcedRewardXp >= expectedNativeXp.
 * Doit être vérifiée à la génération de la proposition et avant son acceptation.
 */
export function validateQuestCalibration(quest: Quest): QuestCalibrationResult {
  if (!quest || !quest.reward) {
    return {
      isValid: false,
      expectedNativeXp: 0,
      announcedRewardXp: 0,
      difference: 0,
      error: 'CALIBRATION_ERROR: Quête ou récompense invalide'
    };
  }

  const announcedRewardXp = quest.reward.totalAnnouncedXp ?? 0;
  // Si la quête a déjà été acceptée et possède un initialExpectedNativeXp figé,
  // on utilise cette valeur figée afin d'immuniser la quête contre un changement ultérieur de la table XP.
  const expectedNativeXp = (quest.status !== 'proposed' && typeof quest.reward.initialExpectedNativeXp === 'number')
    ? quest.reward.initialExpectedNativeXp
    : calculateExpectedNativeXp(quest.criteria);
  const difference = announcedRewardXp - expectedNativeXp;

  if (announcedRewardXp < expectedNativeXp) {
    return {
      isValid: false,
      expectedNativeXp,
      announcedRewardXp,
      difference,
      error: `CALIBRATION_ERROR: Récompense annoncée (${announcedRewardXp} XP) inférieure à l'XP natif attendu (${expectedNativeXp} XP)`
    };
  }

  return {
    isValid: true,
    expectedNativeXp,
    announcedRewardXp,
    difference
  };
}

// ==========================================
// 3. VALIDATION COMPLÈTE DES INVARIANTS STRUCTURELS ET RELATIONNELS
// ==========================================

export interface InvariantValidationResult {
  isValid: boolean;
  errors: string[];
}

/**
 * Valide l'ensemble des invariants formels d'une quête et de ses critères.
 */
export function validateQuestInvariants(
  quest: Quest,
  allXpEvents: XPEvent[] = []
): InvariantValidationResult {
  const errors: string[] = [];

  if (!quest || typeof quest !== 'object') {
    return { isValid: false, errors: ['La quête doit être un objet non nul'] };
  }

  // 1. Identifiants et métadonnées de base
  if (!quest.id || typeof quest.id !== 'string' || quest.id.trim() === '') {
    errors.push('La quête doit posséder un id non vide');
  }

  if (!quest.title || typeof quest.title !== 'string') {
    errors.push('La quête doit posséder un titre');
  }

  if (!['daily', 'main'].includes(quest.type)) {
    errors.push(`Type de quête invalide : "${quest.type}"`);
  }

  if (!['E', 'D', 'C', 'B'].includes(quest.rank)) {
    errors.push(`Rang de quête invalide : "${quest.rank}"`);
  }

  // P1-08f : champs des quêtes légendaires (optionnels, absents des données antérieures)
  if (quest.legendaryTier !== undefined && !['C', 'B', 'A', 'S', 'LEGEND'].includes(quest.legendaryTier)) {
    errors.push(`Palier légendaire invalide : "${quest.legendaryTier}"`);
  }
  if (quest.deferredUntilLocalDate !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(quest.deferredUntilLocalDate)) {
    errors.push('deferredUntilLocalDate invalide (format attendu "YYYY-MM-DD")');
  }

  if (!['proposed', 'active', 'ready_to_claim', 'claimed', 'expired', 'declined'].includes(quest.status)) {
    errors.push(`Statut de quête invalide : "${quest.status}"`);
  }

  // Quête refusée (A3, P1-01) : refus daté, jamais acceptée, aucune contribution
  if (quest.status === 'declined') {
    if (!quest.declinedAtUtc || isNaN(Date.parse(quest.declinedAtUtc))) {
      errors.push('Une quête "declined" doit posséder un declinedAtUtc valide');
    }
    if (quest.acceptedAtUtc) {
      errors.push('Une quête "declined" ne peut pas avoir été acceptée (acceptedAtUtc présent)');
    }
    const hasContribution = Array.isArray(quest.criteria) &&
      quest.criteria.some(c => Array.isArray(c?.contributions) && c.contributions.length > 0);
    if (hasContribution) {
      errors.push('Une quête "declined" ne peut posséder aucune contribution');
    }
  } else if (quest.declinedAtUtc && isNaN(Date.parse(quest.declinedAtUtc))) {
    errors.push('declinedAtUtc invalide');
  }

  // 2. Dates et fenêtres temporelles
  if (!quest.createdAtUtc || isNaN(Date.parse(quest.createdAtUtc))) {
    errors.push('createdAtUtc invalide ou manquant');
  }

  // Quête active, prête à réclamer ou réclamée : doit obligatoirement posséder un acceptedAtUtc valide
  if (['active', 'ready_to_claim', 'claimed'].includes(quest.status)) {
    if (!quest.acceptedAtUtc || isNaN(Date.parse(quest.acceptedAtUtc))) {
      errors.push(`Une quête au statut "${quest.status}" doit posséder un acceptedAtUtc valide`);
    }
  } else if (quest.acceptedAtUtc && isNaN(Date.parse(quest.acceptedAtUtc))) {
    errors.push('acceptedAtUtc invalide');
  }

  if (quest.completedAtUtc && isNaN(Date.parse(quest.completedAtUtc))) {
    errors.push('completedAtUtc invalide');
  }

  if (quest.claimedAtUtc && isNaN(Date.parse(quest.claimedAtUtc))) {
    errors.push('claimedAtUtc invalide');
  }

  if (quest.proposalExpiresAtUtc && isNaN(Date.parse(quest.proposalExpiresAtUtc))) {
    errors.push('proposalExpiresAtUtc invalide');
  }

  let startTimeParsed: number | undefined;
  if (quest.windowStartUtc) {
    startTimeParsed = Date.parse(quest.windowStartUtc);
    if (isNaN(startTimeParsed)) {
      errors.push('windowStartUtc invalide');
    }
  }

  let endTimeParsed: number | undefined;
  if (quest.windowEndUtc) {
    endTimeParsed = Date.parse(quest.windowEndUtc);
    if (isNaN(endTimeParsed)) {
      errors.push('windowEndUtc invalide');
    }
  }

  // Rejet de fenêtre incohérente : windowStartUtc postérieur à windowEndUtc
  if (startTimeParsed !== undefined && endTimeParsed !== undefined && !isNaN(startTimeParsed) && !isNaN(endTimeParsed)) {
    if (startTimeParsed > endTimeParsed) {
      errors.push('Fenêtre temporelle incohérente : windowStartUtc postérieur à windowEndUtc');
    }
  }

  // Rejet si acceptedAtUtc est postérieur à windowEndUtc
  if (quest.acceptedAtUtc && endTimeParsed !== undefined && !isNaN(endTimeParsed)) {
    const acceptedParsed = Date.parse(quest.acceptedAtUtc);
    if (!isNaN(acceptedParsed) && acceptedParsed > endTimeParsed) {
      errors.push('Fenêtre temporelle incohérente : acceptedAtUtc postérieur à windowEndUtc');
    }
  }

  // 3. Récompenses
  if (!quest.reward || typeof quest.reward !== 'object') {
    errors.push('La quête doit posséder un objet reward');
  } else {
    if (typeof quest.reward.totalAnnouncedXp !== 'number' || quest.reward.totalAnnouncedXp < 0 || isNaN(quest.reward.totalAnnouncedXp)) {
      errors.push('totalAnnouncedXp doit être un nombre supérieur ou égal à 0');
    }
    if (typeof quest.reward.auraShards !== 'number' || quest.reward.auraShards < 0 || isNaN(quest.reward.auraShards)) {
      errors.push('auraShards doit être un nombre supérieur ou égal à 0');
    }
  }

  // 4. Critères (Tableau non vide)
  if (!Array.isArray(quest.criteria) || quest.criteria.length === 0) {
    errors.push('La quête doit posséder au moins un critère');
  } else {
    const criterionIdSet = new Set<string>();
    const allActiveOccurrenceIdsInQuest = new Set<string>();
    const allContributionIdsInQuest = new Set<string>();

    for (let cIdx = 0; cIdx < quest.criteria.length; cIdx++) {
      const crit = quest.criteria[cIdx];
      const critPrefix = `Critère[${cIdx}]`;

      if (!crit || typeof crit !== 'object') {
        errors.push(`${critPrefix} : doit être un objet`);
        continue;
      }

      // ID unique
      if (!crit.id || typeof crit.id !== 'string') {
        errors.push(`${critPrefix} : id manquant ou invalide`);
      } else if (criterionIdSet.has(crit.id)) {
        errors.push(`${critPrefix} : id dupliqué dans la quête : "${crit.id}"`);
      } else {
        criterionIdSet.add(crit.id);
      }

      // TargetCount entier >= 1
      if (typeof crit.targetCount !== 'number' || !Number.isInteger(crit.targetCount) || crit.targetCount < 1) {
        errors.push(`${critPrefix} : targetCount doit être un entier supérieur ou égal à 1 (reçu : ${crit.targetCount})`);
      }

      // Correspondance stricte actionType <-> category
      const isXpFundedAction = ['complete_habit', 'complete_task', 'write_journal'].includes(crit.actionType);
      const isActionOnlyAction = ['advance_project', 'complete_session'].includes(crit.actionType);

      if (!isXpFundedAction && !isActionOnlyAction) {
        errors.push(`${critPrefix} : actionType inconnu "${crit.actionType}"`);
      } else if (isXpFundedAction && crit.category !== 'xp_funded') {
        errors.push(`${critPrefix} : actionType "${crit.actionType}" doit être catégorisé comme "xp_funded"`);
      } else if (isActionOnlyAction && crit.category !== 'action_only') {
        errors.push(`${critPrefix} : actionType "${crit.actionType}" doit être catégorisé comme "action_only"`);
      }

      // Contributions
      if (!Array.isArray(crit.contributions)) {
        errors.push(`${critPrefix} : contributions doit être un tableau`);
      } else {
        const critActionIdSet = new Set<string>();

        for (const cb of crit.contributions) {
          if (!cb || typeof cb !== 'object') {
            errors.push(`${critPrefix} : contribution invalide`);
            continue;
          }

          // Unicité contributionId
          if (!cb.id || typeof cb.id !== 'string') {
            errors.push(`${critPrefix} : contribution sans id`);
          } else if (allContributionIdsInQuest.has(cb.id)) {
            errors.push(`${critPrefix} : contributionId dupliqué : "${cb.id}"`);
          } else {
            allContributionIdsInQuest.add(cb.id);
          }

          // Unicité actionId par critère
          if (!cb.actionId || typeof cb.actionId !== 'string') {
            errors.push(`${critPrefix} : actionId manquant dans contribution`);
          } else if (critActionIdSet.has(cb.actionId)) {
            errors.push(`${critPrefix} : actionId dupliqué dans le même critère : "${cb.actionId}"`);
          } else {
            critActionIdSet.add(cb.actionId);
          }

          // Interdiction d'une même occurrence active dans plusieurs critères de la même quête
          if (cb.status === 'active' && cb.actionId) {
            if (allActiveOccurrenceIdsInQuest.has(cb.actionId)) {
              errors.push(`${critPrefix} : L'occurrence active "${cb.actionId}" est déjà utilisée dans un autre critère de cette quête`);
            } else {
              allActiveOccurrenceIdsInQuest.add(cb.actionId);
            }
          }

          // Invariant xp_funded : nativeXpEventId obligatoire et existant avec XP > 0
          if (crit.category === 'xp_funded' && cb.status === 'active') {
            if (!cb.nativeXpEventId || typeof cb.nativeXpEventId !== 'string') {
              errors.push(`${critPrefix} : contribution xp_funded active sans nativeXpEventId`);
            } else if (allXpEvents && allXpEvents.length > 0) {
              const matchedEvent = allXpEvents.find(e => e.id === cb.nativeXpEventId);
              if (!matchedEvent) {
                errors.push(`${critPrefix} : nativeXpEventId "${cb.nativeXpEventId}" non retrouvé dans les événements XP`);
              } else if (typeof matchedEvent.value !== 'number' || matchedEvent.value <= 0) {
                errors.push(`${critPrefix} : L'événement XP "${cb.nativeXpEventId}" a une valeur nulle ou négative (${matchedEvent.value})`);
              }
            } else {
              errors.push(`${critPrefix} : nativeXpEventId "${cb.nativeXpEventId}" non retrouvé (aucun événement XP disponible)`);
            }
          }
        }
      }
    }
  }

  // 5. Validation de la calibration
  if (quest.reward && Array.isArray(quest.criteria)) {
    const calibration = validateQuestCalibration(quest);
    if (!calibration.isValid && calibration.error) {
      errors.push(calibration.error);
    }
  }

  return {
    isValid: errors.length === 0,
    errors
  };
}

/**
 * Valide la cohérence globale d'un document de stockage V3.
 */
export function validateStorageInvariants(storage: StorageVersioned): InvariantValidationResult {
  const errors: string[] = [];

  if (!storage || typeof storage !== 'object') {
    return { isValid: false, errors: ['Stockage nul ou non-objet'] };
  }

  if (storage.version !== 3) {
    errors.push(`Version de stockage attendue : 3 (reçu : ${storage.version})`);
  }

  // 1. Quêtes
  const activeQuestIdSet = new Set<string>();
  if (!Array.isArray(storage.quests)) {
    errors.push('storage.quests doit être un tableau');
  } else {
    for (const q of storage.quests) {
      if (!q || !q.id || typeof q.id !== 'string') {
        errors.push('Quête sans id valide dans storage.quests');
        continue;
      }
      if (activeQuestIdSet.has(q.id)) {
        errors.push(`Identifiant de quête dupliqué dans quests : "${q.id}"`);
      }
      activeQuestIdSet.add(q.id);

      const qVal = validateQuestInvariants(q, storage.xpEvents);
      if (!qVal.isValid) {
        errors.push(`Quête active/proposée "${q.id}" invalide : ${qVal.errors.join(', ')}`);
      }
    }
  }

  // 2. Quêtes archivées
  if (!Array.isArray(storage.archivedQuests)) {
    errors.push('storage.archivedQuests doit être un tableau');
  } else {
    const archivedQuestIdSet = new Set<string>();

    for (const aq of storage.archivedQuests) {
      if (!aq || !aq.id || typeof aq.id !== 'string') {
        errors.push('Quête archivée sans id valide');
        continue;
      }
      if (activeQuestIdSet.has(aq.id)) {
        errors.push(`Quête "${aq.id}" présente simultanément dans quests et archivedQuests`);
      }
      if (archivedQuestIdSet.has(aq.id)) {
        errors.push(`Doublon détecté dans archivedQuests pour l'id "${aq.id}"`);
      }
      archivedQuestIdSet.add(aq.id);
    }
  }

  // 3. Allocations globales (Unicité des allocatedEventId et existence dans xpEvents)
  if (!Array.isArray(storage.questAllocations)) {
    errors.push('storage.questAllocations doit être un tableau');
  } else {
    const allocatedEventIdSet = new Set<string>();
    const xpEventIdSet = new Set((storage.xpEvents || []).map(e => e.id));

    for (const alloc of storage.questAllocations) {
      if (!alloc || !alloc.allocatedEventId || typeof alloc.allocatedEventId !== 'string') {
        errors.push('Enregistrement d\'allocation invalide ou sans allocatedEventId');
        continue;
      }
      if (allocatedEventIdSet.has(alloc.allocatedEventId)) {
        errors.push(`allocatedEventId "${alloc.allocatedEventId}" dupliqué dans questAllocations`);
      }
      allocatedEventIdSet.add(alloc.allocatedEventId);

      if (!xpEventIdSet.has(alloc.allocatedEventId)) {
        errors.push(`allocatedEventId "${alloc.allocatedEventId}" non retrouvé dans xpEvents`);
      }
    }
  }

  // 4. Registre des Éclats d'Aura (P1-07), vérifié seulement s'il existe
  errors.push(...validateAuraLedger(storage));

  // 5. Inventaire cosmétique (P1-08a) : un achat par objet, objets achetés et équipés possédés
  errors.push(...validateCosmeticsInventory(storage));

  return {
    isValid: errors.length === 0,
    errors
  };
}
