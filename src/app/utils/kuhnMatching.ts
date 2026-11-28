import type { StorageVersioned } from '../storage/types';
import type {
  Quest,
  QuestCriterion,
  CriterionContribution,
  QuestAllocationRecord
} from '../types/quests';
import type { XPEvent } from '../types/gamification';
import { isActionWithinQuestWindow } from './questContributionEngine';
import { classifyXPEvent, isEventEligibleForCriteria } from './xpClassifier';
import { getExpectedNativeXpForAction, validateQuestCalibration } from './questValidation';

// ==========================================
// 1. TYPES DU MOTEUR D'ALLOCATION DE KUHN
// ==========================================

export interface QuestFundingNeed {
  slotId: string;                     // Identifiant canonique unique : `${questId}:${criterionId}:slot_${slotIndex}`
  questId: string;
  criterionId: string;
  slotIndex: number;                  // 0 .. (targetCount - 1)
  questAcceptedAtUtc: string;
  actionType: string;
  expectedNativeXpPerAction: number;
  constraints?: {
    targetEntityId?: string;
    domain?: string;
  };
}

export interface CandidateXPEvent {
  event: XPEvent;
  // Ensemble des clés "questId:criterionId" auxquelles cet événement a contribué de façon active
  contributedQuestCriterionKeys: Set<string>;
  // Map associée : "questId:criterionId" -> CriterionContribution
  contributionMap: Map<string, CriterionContribution>;
}

export interface CalibrationCheckResult {
  announcedRewardXp: number;
  historicalAllocatedXp: number;
  newAllocatedXp: number;
  totalAllocatedXp: number;
  isWithinLimit: boolean;
}

export type SolverStatus = 'optimal' | 'limit_reached' | 'infeasible';
export type SolverName = 'kuhn' | 'branch_and_bound';

export interface ExactSolverConfig {
  maxExploredNodes: number;
  maxTimeMs: number;
  maxProblemSize: number;
}

export const DEFAULT_EXACT_SOLVER_CONFIG: ExactSolverConfig = {
  maxExploredNodes: 50_000,
  maxTimeMs: 200,
  maxProblemSize: 400
};

export interface ExactSolverResult {
  status: SolverStatus;
  solverUsed: SolverName;
  maxMatchCount: number;
  matchU: number[];
  exploredNodes: number;
  elapsedMs: number;
  limitConfig: ExactSolverConfig;
  limitReachedReason?: 'max_nodes_exceeded' | 'max_time_exceeded' | 'max_problem_size_exceeded';
  bestAdmissibleMatchU?: number[];
  errors: string[];
}

export interface KuhnAllocationResult {
  isFullySatisfied: boolean;
  maxMatchCount: number;
  totalNeedsCount: number;
  totalCandidateEventsCount: number;
  solverUsed?: SolverName;
  solverStatus?: SolverStatus;
  exploredNodes?: number;
  elapsedMs?: number;
  limitConfig?: ExactSolverConfig;
  limitReachedReason?: string;
  // Nouvelles allocations calculées
  proposedAllocations: QuestAllocationRecord[];
  // Mapping détaillé slotId -> eventId
  slotToEventMap: Record<string, string>;
  // Mapping détaillé eventId -> slotId
  eventToSlotMap: Record<string, string>;
  // Liste ordonnée canonique des IDs d'événements alloués
  allocatedEventIds: string[];
  // Événements éligibles restés libres
  unallocatedEvents: XPEvent[];
  // Besoins restés non satisfaits
  unmatchedNeeds: QuestFundingNeed[];
  // Vérification de calibration stricte par quête
  calibrationChecks: Record<string, CalibrationCheckResult>;
  // Liste des erreurs explicites détectées
  errors: string[];
}

// ==========================================
// 2. EXTRACTION ET TRI DÉTERMINISTE DES BESOINS (ENSEMBLE U)
// ==========================================

/**
 * Extrait l'ensemble des besoins de financement des quêtes actives.
 * 
 * Règles d'ordre strictes (Section 2.4) :
 * 1. Quêtes selon leur ordre chronologique d'acceptation (acceptedAtUtc).
 * 2. En cas d'égalité, ordre lexical stable de l'identifiant de quête.
 * 3. Besoins selon l'ordre stable des critères et de leurs occurrences.
 */
export function buildQuestFundingNeeds(
  quests: Quest[],
  existingAllocations: QuestAllocationRecord[] = []
): QuestFundingNeed[] {
  if (!Array.isArray(quests)) return [];

  // 1. Filtrer les quêtes éligibles (statut active ou ready_to_claim avec calibration valide)
  const eligibleQuests = quests.filter(
    q => q && (q.status === 'active' || q.status === 'ready_to_claim') && q.acceptedAtUtc && validateQuestCalibration(q).isValid
  );

  // 2. Tri stable des quêtes (1. acceptedAtUtc, 2. quest.id)
  const sortedQuests = [...eligibleQuests].sort((a, b) => {
    const timeA = a.acceptedAtUtc!;
    const timeB = b.acceptedAtUtc!;
    if (timeA !== timeB) {
      return timeA.localeCompare(timeB);
    }
    return a.id.localeCompare(b.id);
  });

  // Map des allocations déjà persistées par critère : `${questId}:${criterionId}` -> count
  // Une allocation historique ne réduit un besoin que si elle correspond bien à une quête existante et un critère xp_funded
  const existingAllocationsCountMap = new Map<string, number>();
  for (const alloc of existingAllocations) {
    if (alloc && alloc.questId && alloc.criterionId) {
      const targetQuest = quests.find(q => q && q.id === alloc.questId);
      if (!targetQuest) continue;
      const targetCrit = (targetQuest.criteria || []).find(c => c && c.id === alloc.criterionId);
      if (!targetCrit || targetCrit.category !== 'xp_funded') continue;

      const key = `${alloc.questId}:${alloc.criterionId}`;
      existingAllocationsCountMap.set(key, (existingAllocationsCountMap.get(key) || 0) + 1);
    }
  }

  const needs: QuestFundingNeed[] = [];

  for (const quest of sortedQuests) {
    const criteria = Array.isArray(quest.criteria) ? quest.criteria : [];

    for (let cIdx = 0; cIdx < criteria.length; cIdx++) {
      const crit = criteria[cIdx];
      // Seuls les critères xp_funded génèrent des besoins de financement
      if (!crit || crit.category !== 'xp_funded') {
        continue;
      }

      const key = `${quest.id}:${crit.id}`;
      const alreadyAllocatedCount = existingAllocationsCountMap.get(key) || 0;
      const targetCount = typeof crit.targetCount === 'number' && crit.targetCount >= 1 ? crit.targetCount : 1;
      const remainingNeedsCount = Math.max(0, targetCount - alreadyAllocatedCount);

      // Création des besoins pour chaque occurrence non encore financée
      for (let slotIdx = 0; slotIdx < remainingNeedsCount; slotIdx++) {
        const slotNumber = alreadyAllocatedCount + slotIdx;
        needs.push({
          slotId: `${quest.id}:${crit.id}:slot_${slotNumber}`,
          questId: quest.id,
          criterionId: crit.id,
          slotIndex: slotNumber,
          questAcceptedAtUtc: quest.acceptedAtUtc!,
          actionType: crit.actionType,
          expectedNativeXpPerAction: getExpectedNativeXpForAction(crit.actionType),
          constraints: crit.constraints ? { ...crit.constraints } : undefined
        });
      }
    }
  }

  return needs;
}

// ==========================================
// 3. EXTRACTION ET TRI DÉTERMINISTE DES ÉVÉNEMENTS CANDIDATS (ENSEMBLE V)
// ==========================================

/**
 * Extrait et trie les XPEvents éligibles au matching.
 * 
 * Règles d'ordre strictes (Section 2.4) :
 * 1. Ordre chronologique de création (timestamp).
 * 2. Identifiant lexical en cas d'égalité.
 */
export function getCandidateXPEvents(
  storage: StorageVersioned
): CandidateXPEvent[] {
  if (!storage || !Array.isArray(storage.xpEvents)) return [];

  // 1. Liste des événements déjà alloués globalement (stricte exclusion)
  const globallyAllocatedEventIds = new Set<string>();
  for (const alloc of (storage.questAllocations || [])) {
    if (alloc && alloc.allocatedEventId) {
      globallyAllocatedEventIds.add(alloc.allocatedEventId);
    }
  }

  // 2. Indexation des contributions actives par nativeXpEventId
  // eventId -> Map<`${questId}:${criterionId}`, CriterionContribution>
  const eventContributionMap = new Map<string, Map<string, CriterionContribution>>();

  const eligibleQuests = (storage.quests || []).filter(
    q => q && (q.status === 'active' || q.status === 'ready_to_claim')
  );

  for (const quest of eligibleQuests) {
    for (const crit of (quest.criteria || [])) {
      if (crit.category !== 'xp_funded') continue;

      for (const cb of (crit.contributions || [])) {
        if (cb.status === 'active' && cb.nativeXpEventId) {
          // Vérification de la fenêtre temporelle de la quête
          if (isActionWithinQuestWindow(quest, cb.contributedAtUtc)) {
            let map = eventContributionMap.get(cb.nativeXpEventId);
            if (!map) {
              map = new Map<string, CriterionContribution>();
              eventContributionMap.set(cb.nativeXpEventId, map);
            }
            const qcKey = `${quest.id}:${crit.id}`;
            map.set(qcKey, cb);
          }
        }
      }
    }
  }

  // 3. Filtrage des événements éligibles par discriminants typés stricts
  const rawCandidates: CandidateXPEvent[] = [];

  for (const ev of storage.xpEvents) {
    if (!ev || !ev.id || !ev.timestamp) continue;

    // Règle 1 : Ne doit pas être déjà alloué globalement
    if (globallyAllocatedEventIds.has(ev.id)) continue;

    // Règle 2 : Valeur XP positive non nulle (rejet des déductions, nulls et NaNs)
    if (typeof ev.value !== 'number' || ev.value <= 0 || isNaN(ev.value)) continue;

    // Règle 3 : Exclure formellement quest_bonus par discriminants typés réels (ne jamais utiliser description)
    if (ev.type === 'quest_bonus' || ev.relatedEntityType === 'quest') continue;

    // Règle 4 : Exclure les types d'événements non natifs pour le financement de quêtes
    const isNativeActionType =
      ev.type === 'habit_completion' ||
      ev.type === 'task_completion' ||
      ev.type === 'journal_completion' ||
      ev.relatedEntityType === 'habit' ||
      ev.relatedEntityType === 'task' ||
      ev.relatedEntityType === 'journal';
    if (!isNativeActionType) continue;

    // Règle 5 : Classification certaine obligatoire (anti-ambiguïté)
    const classification = classifyXPEvent(ev, storage.tasks || []);
    if (!isEventEligibleForCriteria(classification)) continue;

    // Règle 6 : Doit correspondre à au moins une contribution active et valide
    const contributions = eventContributionMap.get(ev.id);
    if (!contributions || contributions.size === 0) continue;

    const contributedQuestCriterionKeys = new Set(contributions.keys());

    rawCandidates.push({
      event: ev,
      contributedQuestCriterionKeys,
      contributionMap: contributions
    });
  }

  // 4. Tri déterministe canonique (1. timestamp, 2. lexical id)
  rawCandidates.sort((a, b) => {
    const timeA = a.event.timestamp || '';
    const timeB = b.event.timestamp || '';
    if (timeA !== timeB) {
      return timeA.localeCompare(timeB);
    }
    return a.event.id.localeCompare(b.event.id);
  });

  return rawCandidates;
}

// ==========================================
// 4. COMPATIBILITÉ DES ARÊTES DU GRAPHE BIPARTI
// ==========================================

/**
 * Détermine si une arête légitime existe entre un événement candidat et un besoin.
 * 
 * Règle obligatoire d'identité stricte :
 * XPEvent.id → contribution.nativeXpEventId → contribution.actionId → contribution.questId → contribution.criterionId
 */
export function isXPEventCompatibleWithNeed(
  candidate: CandidateXPEvent,
  need: QuestFundingNeed,
  historicalAllocations: QuestAllocationRecord[] = []
): boolean {
  const qcKey = `${need.questId}:${need.criterionId}`;

  // 1. Chaîne d'identité stricte :
  // L'événement doit impérativement avoir produit une contribution active pour ce critère exact
  const contribution = candidate.contributionMap.get(qcKey);
  if (!contribution) {
    return false;
  }

  // Traçabilité exacte :
  // - L'XPEvent est le parent natif explicite de la contribution
  if (contribution.nativeXpEventId !== candidate.event.id) {
    return false;
  }
  // - La contribution possède une occurrence physique identifiée
  if (!contribution.actionId || typeof contribution.actionId !== 'string' || contribution.actionId.trim() === '') {
    return false;
  }
  // - La contribution vise la quête et le critère exacts du besoin
  if (contribution.questId !== need.questId) {
    return false;
  }
  if (contribution.criterionId !== need.criterionId) {
    return false;
  }
  // - La contribution doit être active (non révoquée)
  if (contribution.status !== 'active') {
    return false;
  }

  // - Invariant unique(questId, actionId) : une occurrence déjà allouée historiquement à cette quête ne peut pas être réutilisée
  if (Array.isArray(historicalAllocations) && historicalAllocations.length > 0) {
    const isActionAlreadyInQuest = historicalAllocations.some(
      a => a && a.questId === need.questId && a.actionId === contribution.actionId
    );
    if (isActionAlreadyInQuest) {
      return false;
    }
  }

  const ev = candidate.event;

  // 2. Validation métier : compatibilité de type d'action
  if (need.actionType === 'complete_habit') {
    if (ev.type !== 'habit_completion' && ev.relatedEntityType !== 'habit') {
      return false;
    }
  } else if (need.actionType === 'complete_task') {
    if (ev.type !== 'task_completion' && ev.relatedEntityType !== 'task') {
      return false;
    }
  } else if (need.actionType === 'write_journal') {
    if (ev.type !== 'journal_completion' && ev.relatedEntityType !== 'journal') {
      return false;
    }
  } else {
    // Les autres types d'actions (advance_project, complete_session) sont action_only
    return false;
  }

  // 3. Contrainte sur l'entité ciblée
  if (need.constraints?.targetEntityId) {
    if (ev.relatedEntityId !== need.constraints.targetEntityId) {
      return false;
    }
  }

  return true;
}

// ==========================================
// 5. ALGORITHME DE KUHN PUR
// ==========================================

export interface KuhnGraphInput<U, V> {
  needs: U[];
  events: V[];
  isCompatible: (event: V, need: U) => boolean;
  /** Identifiant unique d'un besoin : s'il est fourni, les identifiants vides ou dupliqués sont rejetés. */
  getNeedId?: (need: U) => string;
  /** Identifiant unique d'un événement : s'il est fourni, les identifiants vides ou dupliqués sont rejetés. */
  getEventId?: (event: V) => string;
}

export interface KuhnGraphResult {
  maxMatchCount: number;
  // matchU[uIdx] = vIdx
  matchU: number[];
  // matchV[vIdx] = uIdx
  matchV: number[];
}

/**
 * Valide les entrées du couplage avant tout calcul (garde défensive, sans effet sur l'algorithme).
 * - needs et events doivent être des tableaux, isCompatible une fonction : sinon KUHN_INVALID_INPUT.
 * - Si getNeedId / getEventId sont fournis : identifiant vide -> KUHN_INVALID_INPUT,
 *   doublon -> KUHN_DUPLICATE_NEED_ID / KUHN_DUPLICATE_EVENT_ID (un même événement ne peut
 *   jamais apparaître deux fois, ce qui empêcherait la garantie « 1 événement <= 1 besoin »).
 */
function validateKuhnInput<U, V>(input: KuhnGraphInput<U, V>): void {
  if (!input || typeof input !== 'object') {
    throw new Error('KUHN_INVALID_INPUT: entrée absente ou non-objet');
  }
  const { needs, events, isCompatible, getNeedId, getEventId } = input;
  if (!Array.isArray(needs)) {
    throw new Error('KUHN_INVALID_INPUT: needs doit être un tableau');
  }
  if (!Array.isArray(events)) {
    throw new Error('KUHN_INVALID_INPUT: events doit être un tableau');
  }
  if (typeof isCompatible !== 'function') {
    throw new Error('KUHN_INVALID_INPUT: isCompatible doit être une fonction');
  }

  const checkIds = <T>(items: T[], getId: (item: T) => string, label: string, duplicateCode: string) => {
    const seen = new Set<string>();
    for (const item of items) {
      const id = item === null || item === undefined ? undefined : getId(item);
      if (typeof id !== 'string' || id.trim() === '') {
        throw new Error(`KUHN_INVALID_INPUT: ${label} sans identifiant valide`);
      }
      if (seen.has(id)) {
        throw new Error(`${duplicateCode}: identifiant "${id}" présent plusieurs fois`);
      }
      seen.add(id);
    }
  };

  if (getNeedId !== undefined) {
    if (typeof getNeedId !== 'function') {
      throw new Error('KUHN_INVALID_INPUT: getNeedId doit être une fonction');
    }
    checkIds(needs, getNeedId, 'besoin', 'KUHN_DUPLICATE_NEED_ID');
  }
  if (getEventId !== undefined) {
    if (typeof getEventId !== 'function') {
      throw new Error('KUHN_INVALID_INPUT: getEventId doit être une fonction');
    }
    checkIds(events, getEventId, 'événement', 'KUHN_DUPLICATE_EVENT_ID');
  }
}

/**
 * Exécute l'algorithme de Kuhn pour trouver le couplage de cardinalité maximale.
 * Complexité : O(|U| * |V|), optimal et déterministe pour un ordre d'entrée donné.
 * L'ordre canonique des besoins et des événements est fixé par les appelants
 * (buildQuestFundingNeeds, getCandidateXPEvents).
 */
export function executeKuhnAlgorithm<U, V>(
  input: KuhnGraphInput<U, V>
): KuhnGraphResult {
  validateKuhnInput(input);
  const { needs, events, isCompatible } = input;
  const numU = needs.length;
  const numV = events.length;

  const matchU: number[] = new Array(numU).fill(-1);
  const matchV: number[] = new Array(numV).fill(-1);

  if (numU === 0 || numV === 0) {
    return { maxMatchCount: 0, matchU, matchV };
  }

  // Recherche de chemin augmentant par DFS
  function findAugmentingPath(uIdx: number, visitedV: boolean[]): boolean {
    const need = needs[uIdx];

    for (let vIdx = 0; vIdx < numV; vIdx++) {
      const event = events[vIdx];

      if (isCompatible(event, need)) {
        if (!visitedV[vIdx]) {
          visitedV[vIdx] = true;

          // Si le sommet v est libre OU si le sommet u actuellement couplé à v
          // peut trouver une AUTRE alternative via un chemin augmentant :
          if (matchV[vIdx] === -1 || findAugmentingPath(matchV[vIdx], visitedV)) {
            matchU[uIdx] = vIdx;
            matchV[vIdx] = uIdx;
            return true; // Augmentation réussie
          }
        }
      }
    }

    return false;
  }

  let maxMatchCount = 0;
  for (let uIdx = 0; uIdx < numU; uIdx++) {
    const visitedV: boolean[] = new Array(numV).fill(false);
    if (findAugmentingPath(uIdx, visitedV)) {
      maxMatchCount++;
    }
  }

  return {
    maxMatchCount,
    matchU,
    matchV
  };
}

export interface BranchAndBoundInput {
  needs: QuestFundingNeed[];
  candidateEvents: CandidateXPEvent[];
  existingAllocations: QuestAllocationRecord[];
  questsMap: Map<string, Quest>;
  historicalXpByQuest: Map<string, number>;
  config?: Partial<ExactSolverConfig>;
}

/**
 * Assainit et valide la configuration du solveur exact contre toute valeur nulle,
 * négative, non finie ou invalide.
 */
export function sanitizeExactSolverConfig(config?: Partial<ExactSolverConfig>): ExactSolverConfig {
  function sanitizeParam(val: unknown, fallback: number): number {
    if (typeof val !== 'number' || !Number.isFinite(val) || isNaN(val)) {
      return fallback;
    }
    return Math.max(0, Math.floor(val));
  }

  return {
    maxExploredNodes: sanitizeParam(config?.maxExploredNodes, DEFAULT_EXACT_SOLVER_CONFIG.maxExploredNodes),
    maxTimeMs: sanitizeParam(config?.maxTimeMs, DEFAULT_EXACT_SOLVER_CONFIG.maxTimeMs),
    maxProblemSize: sanitizeParam(config?.maxProblemSize, DEFAULT_EXACT_SOLVER_CONFIG.maxProblemSize)
  };
}

/**
 * Solveur exact déterministe Branch and Bound pour le couplage biparti sous contraintes
 * budgétaires par quête et contraintes d'unicité d'occurrences intra-quête.
 */
export function solveBranchAndBound(input: BranchAndBoundInput): ExactSolverResult {
  const config = sanitizeExactSolverConfig(input.config);

  const startTime = Date.now();
  const numU = input.needs.length;
  const numV = input.candidateEvents.length;

  if (numU === 0 || numV === 0) {
    return {
      status: 'optimal',
      solverUsed: 'branch_and_bound',
      maxMatchCount: 0,
      matchU: new Array(numU).fill(-1),
      exploredNodes: 0,
      elapsedMs: 0,
      limitConfig: config,
      errors: []
    };
  }

  // Vérification de la limite de taille du problème
  if (numU * numV > config.maxProblemSize) {
    return {
      status: 'limit_reached',
      solverUsed: 'branch_and_bound',
      maxMatchCount: 0,
      matchU: new Array(numU).fill(-1),
      exploredNodes: 0,
      elapsedMs: Date.now() - startTime,
      limitConfig: config,
      limitReachedReason: 'max_problem_size_exceeded',
      errors: [`Problème trop volumineux pour le solveur exact : ${numU} besoins x ${numV} événements = ${numU * numV} > ${config.maxProblemSize}`]
    };
  }

  // Matrice de compatibilité pré-calculée
  const compatibleEventsByNeed: number[][] = [];
  for (let u = 0; u < numU; u++) {
    const need = input.needs[u];
    compatibleEventsByNeed[u] = [];
    for (let v = 0; v < numV; v++) {
      const candidate = input.candidateEvents[v];
      if (isXPEventCompatibleWithNeed(candidate, need, input.existingAllocations)) {
        compatibleEventsByNeed[u].push(v);
      }
    }
  }

  // Budgets restants par quête
  const questRemainingBudget = new Map<string, number>();
  for (const [qId, quest] of input.questsMap.entries()) {
    const announced = quest.reward?.totalAnnouncedXp || 0;
    const hist = input.historicalXpByQuest.get(qId) || 0;
    questRemainingBudget.set(qId, Math.max(0, announced - hist));
  }

  // Tri déterministe des besoins selon l'heuristique MRV (Minimum Remaining Values)
  const needIndices = Array.from({ length: numU }, (_, i) => i);
  needIndices.sort((a, b) => {
    const lenA = compatibleEventsByNeed[a].length;
    const lenB = compatibleEventsByNeed[b].length;
    if (lenA !== lenB) return lenA - lenB;
    return input.needs[a].slotId.localeCompare(input.needs[b].slotId);
  });

  let exploredNodes = 0;
  let limitReached = false;
  let limitReachedReason: 'max_nodes_exceeded' | 'max_time_exceeded' | undefined;

  let bestCardinality = -1;
  let bestMatchU: number[] = new Array(numU).fill(-1);

  const currentMatchU: number[] = new Array(numU).fill(-1);
  const usedEvents = new Uint8Array(numV);
  const questAllocatedXp = new Map<string, number>();
  const questAllocatedActions = new Map<string, Set<string>>();

  for (const qId of input.questsMap.keys()) {
    questAllocatedXp.set(qId, 0);
    questAllocatedActions.set(qId, new Set<string>());
  }

  function search(depth: number, currentCard: number) {
    exploredNodes++;

    if (exploredNodes >= config.maxExploredNodes) {
      limitReached = true;
      limitReachedReason = 'max_nodes_exceeded';
      return;
    }

    if (exploredNodes === 1 || (exploredNodes & 255) === 0) {
      if (Date.now() - startTime >= config.maxTimeMs) {
        limitReached = true;
        limitReachedReason = 'max_time_exceeded';
        return;
      }
    }

    if (depth === numU) {
      if (currentCard > bestCardinality) {
        bestCardinality = currentCard;
        bestMatchU = [...currentMatchU];
      } else if (currentCard === bestCardinality) {
        // Départage déterministe
        let isBetter = false;
        for (let i = 0; i < numU; i++) {
          const evA = currentMatchU[i];
          const evB = bestMatchU[i];
          if (evA !== evB) {
            if (evA !== -1 && evB === -1) {
              isBetter = true;
            } else if (evA === -1 && evB !== -1) {
              isBetter = false;
            } else if (evA !== -1 && evB !== -1) {
              const idA = input.candidateEvents[evA].event.id;
              const idB = input.candidateEvents[evB].event.id;
              isBetter = idA.localeCompare(idB) < 0;
            }
            break;
          }
        }
        if (isBetter) {
          bestMatchU = [...currentMatchU];
        }
      }
      return;
    }

    // Élagage par borne supérieure
    const remainingNeedsCount = numU - depth;
    if (currentCard + remainingNeedsCount < bestCardinality) {
      return;
    }

    // Borne supérieure affinée
    let viableCount = 0;
    for (let d = depth; d < numU; d++) {
      const uIdx = needIndices[d];
      const need = input.needs[uIdx];
      const qBudget = questRemainingBudget.get(need.questId) || 0;
      const currentXp = questAllocatedXp.get(need.questId) || 0;
      const actionsSet = questAllocatedActions.get(need.questId)!;

      const candidates = compatibleEventsByNeed[uIdx];
      let hasViable = false;
      for (let i = 0; i < candidates.length; i++) {
        const v = candidates[i];
        if (usedEvents[v] === 0) {
          const candidate = input.candidateEvents[v];
          if (currentXp + candidate.event.value <= qBudget) {
            const qcKey = `${need.questId}:${need.criterionId}`;
            const cb = candidate.contributionMap.get(qcKey);
            const actId = cb?.actionId;
            if (!actId || !actionsSet.has(actId)) {
              hasViable = true;
              break;
            }
          }
        }
      }
      if (hasViable) viableCount++;
    }

    if (currentCard + viableCount < bestCardinality) {
      return;
    }

    const uIdx = needIndices[depth];
    const need = input.needs[uIdx];
    const qBudget = questRemainingBudget.get(need.questId) || 0;
    const currentXp = questAllocatedXp.get(need.questId) || 0;
    const actionsSet = questAllocatedActions.get(need.questId)!;
    const candidates = compatibleEventsByNeed[uIdx];

    // Branche 1 : Tenter d'affecter un événement candidat compatible viable
    for (let i = 0; i < candidates.length; i++) {
      const v = candidates[i];
      if (usedEvents[v] === 0) {
        const candidate = input.candidateEvents[v];
        if (currentXp + candidate.event.value <= qBudget) {
          const qcKey = `${need.questId}:${need.criterionId}`;
          const cb = candidate.contributionMap.get(qcKey);
          const actId = cb?.actionId;
          if (!actId || !actionsSet.has(actId)) {
            usedEvents[v] = 1;
            currentMatchU[uIdx] = v;
            questAllocatedXp.set(need.questId, currentXp + candidate.event.value);
            if (actId) actionsSet.add(actId);

            search(depth + 1, currentCard + 1);

            usedEvents[v] = 0;
            currentMatchU[uIdx] = -1;
            questAllocatedXp.set(need.questId, currentXp);
            if (actId) actionsSet.delete(actId);

            if (limitReached) return;
          }
        }
      }
    }

    // Branche 2 : Sauter le besoin courant
    currentMatchU[uIdx] = -1;
    search(depth + 1, currentCard);
  }

  search(0, 0);

  const elapsedMs = Date.now() - startTime;

  if (limitReached) {
    return {
      status: 'limit_reached',
      solverUsed: 'branch_and_bound',
      maxMatchCount: 0,
      matchU: new Array(numU).fill(-1),
      exploredNodes,
      elapsedMs,
      limitConfig: config,
      limitReachedReason,
      bestAdmissibleMatchU: bestCardinality > 0 ? bestMatchU : undefined,
      errors: [`Limite atteinte : ${limitReachedReason} (${exploredNodes} nœuds explorés, ${elapsedMs} ms)`]
    };
  }

  return {
    status: 'optimal',
    solverUsed: 'branch_and_bound',
    maxMatchCount: Math.max(0, bestCardinality),
    matchU: bestMatchU,
    exploredNodes,
    elapsedMs,
    limitConfig: config,
    errors: []
  };
}

// ==========================================
// 6. CALCUL PUR DES ALLOCATIONS XP (ORCHESTRATION HYBRIDE)
// ==========================================

/**
 * Calcule de façon pure et déterministe les allocations d'XP maximales pour l'état actuel.
 * 
 * Propriétés garanties :
 * - Unicité globale des événements alloués (0 réutilisation).
 * - Multi-quêtes autorisé en contribution mais exclusif en allocation (1 XPEvent -> 1 besoin).
 * - Routage hybride : Kuhn pour les cas non contraints (prouvés optimaux) et Branch and Bound pour les cas contraints.
 * - Maximalité mathématique prouvée.
 * - Déterminisme absolu sous tri canonique et départage lexicographique.
 * - Respect de la calibration stricte.
 * - ZÉRO mutation de stockage (fonction pure).
 */
export function computeQuestXPAllocations(
  storage: StorageVersioned,
  customAllocatedAtUtcOrConfig?: string | Partial<ExactSolverConfig>,
  maybeSolverConfig?: Partial<ExactSolverConfig>
): KuhnAllocationResult {
  let customAllocatedAtUtc: string | undefined;
  let solverConfig: Partial<ExactSolverConfig> | undefined;

  if (typeof customAllocatedAtUtcOrConfig === 'string') {
    customAllocatedAtUtc = customAllocatedAtUtcOrConfig;
    solverConfig = maybeSolverConfig;
  } else if (typeof customAllocatedAtUtcOrConfig === 'object' && customAllocatedAtUtcOrConfig !== null) {
    solverConfig = customAllocatedAtUtcOrConfig;
  } else {
    solverConfig = maybeSolverConfig;
  }

  const allocatedAtUtc = customAllocatedAtUtc || new Date().toISOString();
  const errors: string[] = [];

  // 1. Détection proactive des quêtes ayant une calibration invalide
  for (const q of (storage.quests || [])) {
    if (q && (q.status === 'active' || q.status === 'ready_to_claim')) {
      const calib = validateQuestCalibration(q);
      if (!calib.isValid) {
        errors.push(`CALIBRATION_INVALID: Quête "${q.id}" a une calibration invalide : ${calib.error}`);
      }
    }
  }

  const existingAllocations = storage.questAllocations || [];
  const needs = buildQuestFundingNeeds(storage.quests || [], existingAllocations);
  const candidateEvents = getCandidateXPEvents(storage);
  const questsMap = new Map((storage.quests || []).map(q => [q.id, q]));

  // Calcul des montants historiques par quête
  const historicalXpByQuest = new Map<string, number>();
  for (const alloc of existingAllocations) {
    historicalXpByQuest.set(
      alloc.questId,
      (historicalXpByQuest.get(alloc.questId) || 0) + (alloc.allocatedXpValue || 0)
    );
  }

  // Évaluation d'un couplage donné
  function evaluateMatching(matchU: number[]) {
    const rawAllocations: QuestAllocationRecord[] = [];
    const newXpMap = new Map<string, number>();
    const slotToEv: Record<string, string> = {};
    const evToSlot: Record<string, string> = {};
    const questAllocatedActions = new Map<string, Set<string>>();
    let hasActionCollision = false;

    for (let uIdx = 0; uIdx < needs.length; uIdx++) {
      const vIdx = matchU[uIdx];
      if (vIdx !== -1) {
        const need = needs[uIdx];
        const candidate = candidateEvents[vIdx];
        const ev = candidate.event;
        const qcKey = `${need.questId}:${need.criterionId}`;
        const cb = candidate.contributionMap.get(qcKey);

        slotToEv[need.slotId] = ev.id;
        evToSlot[ev.id] = need.slotId;

        rawAllocations.push({
          id: crypto.randomUUID(),
          questId: need.questId,
          criterionId: need.criterionId,
          allocatedEventId: ev.id,
          claimedAtUtc: allocatedAtUtc,
          allocatedXpValue: ev.value,
          contributionId: cb?.id,
          actionId: cb?.actionId
        });

        newXpMap.set(
          need.questId,
          (newXpMap.get(need.questId) || 0) + ev.value
        );

        // Vérification de collision d'actionId dans la même quête
        if (cb?.actionId) {
          let set = questAllocatedActions.get(need.questId);
          if (!set) {
            set = new Set<string>();
            questAllocatedActions.set(need.questId, set);
          }
          if (set.has(cb.actionId)) {
            hasActionCollision = true;
          }
          set.add(cb.actionId);
        }
      }
    }

    const overflowQuests = new Set<string>();
    for (const [qId, quest] of questsMap.entries()) {
      if (quest.status !== 'active' && quest.status !== 'ready_to_claim') continue;
      const announcedRewardXp = quest.reward?.totalAnnouncedXp || 0;
      const histXp = historicalXpByQuest.get(qId) || 0;
      const newXp = newXpMap.get(qId) || 0;
      if (histXp + newXp > announcedRewardXp) {
        overflowQuests.add(qId);
      }
    }

    return {
      rawAllocations,
      newXpMap,
      slotToEv,
      evToSlot,
      overflowQuests,
      hasActionCollision
    };
  }

  // 1. Exécution initiale de Kuhn (matching relaxé)
  const rawKuhn = executeKuhnAlgorithm({
    needs,
    events: candidateEvents,
    isCompatible: (candidate, need) => isXPEventCompatibleWithNeed(candidate, need, existingAllocations),
    getNeedId: need => need.slotId,
    getEventId: candidate => candidate.event.id
  });
  const rawEval = evaluateMatching(rawKuhn.matchU);

  let finalMatchU: number[];
  let solverUsed: SolverName;
  let solverStatus: SolverStatus;
  let exploredNodes = 1;
  let elapsedMs = 0;
  const limitConfig: ExactSolverConfig = {
    maxExploredNodes: solverConfig?.maxExploredNodes ?? DEFAULT_EXACT_SOLVER_CONFIG.maxExploredNodes,
    maxTimeMs: solverConfig?.maxTimeMs ?? DEFAULT_EXACT_SOLVER_CONFIG.maxTimeMs,
    maxProblemSize: solverConfig?.maxProblemSize ?? DEFAULT_EXACT_SOLVER_CONFIG.maxProblemSize
  };
  let limitReachedReason: string | undefined;

  // 2. Routage Hybride :
  // - Si le matching sans contraintes de Kuhn respecte tous les plafonds de quêtes et ne comporte aucune collision d'actionId,
  //   alors sa cardinalité est maximale sur tout le graphe relaxé, et donc mathématiquement optimale sur l'espace contraint.
  // - Dans le cas contraire (contraintes actives violées), on bascule sur le solveur exact Branch and Bound.
  if (rawEval.overflowQuests.size === 0 && !rawEval.hasActionCollision) {
    solverUsed = 'kuhn';
    solverStatus = 'optimal';
    exploredNodes = 1;
    finalMatchU = rawKuhn.matchU;
  } else {
    solverUsed = 'branch_and_bound';
    const bbResult = solveBranchAndBound({
      needs,
      candidateEvents,
      existingAllocations,
      questsMap,
      historicalXpByQuest,
      config: solverConfig
    });

    solverStatus = bbResult.status;
    exploredNodes = bbResult.exploredNodes;
    elapsedMs = bbResult.elapsedMs;
    limitReachedReason = bbResult.limitReachedReason;

    if (bbResult.status === 'optimal') {
      finalMatchU = bbResult.matchU;
    } else {
      // Limite atteinte : Ne pas prétendre à l'optimalité, ne pas persister une allocation partielle.
      finalMatchU = new Array(needs.length).fill(-1);
      errors.push(`LIMIT_REACHED: La limite de calcul du solveur exact a été atteinte (${bbResult.limitReachedReason}). Aucune allocation n'est déclarée optimale.`);
      if (bbResult.errors && bbResult.errors.length > 0) {
        errors.push(...bbResult.errors);
      }
    }
  }

  const currentEval = evaluateMatching(finalMatchU);

  // 3. Vérification finale de calibration stricte par quête
  const calibrationChecks: Record<string, CalibrationCheckResult> = {};
  const rejectedQuestIds = new Set<string>();

  for (const [questId, quest] of questsMap.entries()) {
    if (quest.status !== 'active' && quest.status !== 'ready_to_claim') continue;

    const announcedRewardXp = quest.reward?.totalAnnouncedXp || 0;
    const historicalAllocatedXp = historicalXpByQuest.get(questId) || 0;
    const newAllocatedXp = currentEval.newXpMap.get(questId) || 0;
    const totalAllocatedXp = historicalAllocatedXp + newAllocatedXp;
    const isWithinLimit = totalAllocatedXp <= announcedRewardXp;

    calibrationChecks[questId] = {
      announcedRewardXp,
      historicalAllocatedXp,
      newAllocatedXp,
      totalAllocatedXp,
      isWithinLimit
    };

    if (!isWithinLimit) {
      rejectedQuestIds.add(questId);
      errors.push(`Dépassement de calibration pour la quête "${questId}" : alloué (${totalAllocatedXp} XP) > annoncé (${announcedRewardXp} XP)`);
    }
  }

  // Rejet strict des allocations qui feraient dépasser la récompense annoncée
  const proposedAllocations: QuestAllocationRecord[] = [];
  const slotToEventMap: Record<string, string> = {};
  const eventToSlotMap: Record<string, string> = {};
  const allocatedEventIdSet = new Set<string>();
  const unmatchedNeeds: QuestFundingNeed[] = [];
  const questAllocatedActionIds = new Map<string, Set<string>>();

  for (let uIdx = 0; uIdx < needs.length; uIdx++) {
    const need = needs[uIdx];
    const vIdx = finalMatchU[uIdx];

    if (vIdx !== -1 && !rejectedQuestIds.has(need.questId)) {
      const candidate = candidateEvents[vIdx];
      const ev = candidate.event;
      const qcKey = `${need.questId}:${need.criterionId}`;
      const cb = candidate.contributionMap.get(qcKey);

      // Sécurité absolue : pas de collision d'actionId dans la même quête
      if (cb?.actionId) {
        let set = questAllocatedActionIds.get(need.questId);
        if (!set) {
          set = new Set<string>();
          questAllocatedActionIds.set(need.questId, set);
        }
        if (set.has(cb.actionId)) {
          unmatchedNeeds.push(need);
          continue;
        }
        set.add(cb.actionId);
      }

      slotToEventMap[need.slotId] = ev.id;
      eventToSlotMap[ev.id] = need.slotId;
      allocatedEventIdSet.add(ev.id);

      proposedAllocations.push({
        id: crypto.randomUUID(),
        questId: need.questId,
        criterionId: need.criterionId,
        allocatedEventId: ev.id,
        claimedAtUtc: allocatedAtUtc,
        allocatedXpValue: ev.value,
        contributionId: cb?.id,
        actionId: cb?.actionId
      });
    } else {
      unmatchedNeeds.push(need);
    }
  }

  // Événements alloués dans l'ordre canonique des candidats
  const allocatedEventIds = candidateEvents
    .filter(c => allocatedEventIdSet.has(c.event.id))
    .map(c => c.event.id);

  const unallocatedEvents = candidateEvents
    .filter(c => !allocatedEventIdSet.has(c.event.id))
    .map(c => c.event);

  const isFullySatisfied = needs.length > 0 && proposedAllocations.length === needs.length;

  return {
    isFullySatisfied,
    maxMatchCount: proposedAllocations.length,
    totalNeedsCount: needs.length,
    totalCandidateEventsCount: candidateEvents.length,
    solverUsed,
    solverStatus,
    exploredNodes,
    elapsedMs,
    limitConfig,
    limitReachedReason,
    proposedAllocations,
    slotToEventMap,
    eventToSlotMap,
    allocatedEventIds,
    unallocatedEvents,
    unmatchedNeeds,
    calibrationChecks,
    errors
  };
}

// ==========================================
// 7. VALIDATEUR DES INVARIANTS D'ALLOCATION
// ==========================================

export interface AllocationInvariantsResult {
  isValid: boolean;
  errors: string[];
}

/**
 * Valide l'intégrité relationnelle stricte d'un ensemble d'allocations par rapport au stockage.
 */
export function validateAllocationInvariants(
  storage: StorageVersioned,
  newAllocations: QuestAllocationRecord[]
): AllocationInvariantsResult {
  const errors: string[] = [];
  const existingAllocations = storage.questAllocations || [];
  const xpEventsMap = new Map((storage.xpEvents || []).map(e => [e.id, e]));
  const allQuests = [...(storage.quests || []), ...(storage.archivedQuests || [])];
  const questsMap = new Map(allQuests.map(q => [q.id, q]));

  // 1. Unicité globale des allocatedEventId et validation historique
  const seenAllocatedEventIds = new Set<string>();

  for (const alloc of existingAllocations) {
    if (!alloc || typeof alloc !== 'object') {
      errors.push('Allocation historique non-objet');
      continue;
    }
    if (!alloc.id || typeof alloc.id !== 'string') {
      errors.push('Allocation historique sans id valide');
    }
    if (!alloc.questId || typeof alloc.questId !== 'string') {
      errors.push('Allocation historique sans questId valide');
    }
    if (!alloc.criterionId || typeof alloc.criterionId !== 'string') {
      errors.push('Allocation historique sans criterionId valide');
    }
    if (typeof alloc.allocatedXpValue !== 'number' || alloc.allocatedXpValue <= 0 || isNaN(alloc.allocatedXpValue)) {
      errors.push(`Allocation historique avec allocatedXpValue invalide (${alloc.allocatedXpValue})`);
    }
    if (!alloc.allocatedEventId) {
      errors.push('Allocation historique invalide ou sans allocatedEventId');
      continue;
    }
    if (seenAllocatedEventIds.has(alloc.allocatedEventId)) {
      errors.push(`Doublon d'allocation historique détecté pour allocatedEventId "${alloc.allocatedEventId}"`);
    }
    seenAllocatedEventIds.add(alloc.allocatedEventId);

    // Vérification de la quête et du critère
    const quest = questsMap.get(alloc.questId);
    if (!quest) {
      errors.push(`Allocation historique incohérente : quête "${alloc.questId}" introuvable dans le stockage`);
    } else {
      const crit = (quest.criteria || []).find(c => c && c.id === alloc.criterionId);
      if (!crit) {
        errors.push(`Allocation historique incohérente : critère "${alloc.criterionId}" introuvable dans la quête "${alloc.questId}"`);
      } else if (crit.category === 'action_only') {
        errors.push(`Allocation historique incohérente : le critère "${alloc.criterionId}" est de catégorie "action_only" et ne peut recevoir d'XP`);
      } else if (alloc.contributionId) {
        const cb = (crit.contributions || []).find(c => c && c.id === alloc.contributionId);
        if (!cb) {
          errors.push(`Allocation historique incohérente : contributionId "${alloc.contributionId}" introuvable dans le critère "${alloc.criterionId}"`);
        } else if (cb.status !== 'active') {
          errors.push(`Allocation historique incohérente : la contribution "${alloc.contributionId}" a un statut non actif ("${cb.status}")`);
        } else if (alloc.actionId && cb.actionId !== alloc.actionId) {
          errors.push(`Allocation historique incohérente : l'actionId "${alloc.actionId}" ne correspond pas à la contribution ("${cb.actionId}")`);
        }
      }
    }

    // Vérification de l'XPEvent
    const ev = xpEventsMap.get(alloc.allocatedEventId);
    if (!ev) {
      errors.push(`Allocation historique incohérente : l'événement XP "${alloc.allocatedEventId}" n'existe pas dans storage.xpEvents`);
    } else if (typeof ev.value !== 'number' || ev.value <= 0 || isNaN(ev.value)) {
      errors.push(`Allocation historique incohérente : l'événement XP "${alloc.allocatedEventId}" a une valeur non positive (${ev.value})`);
    } else if (ev.type === 'quest_bonus' || ev.relatedEntityType === 'quest') {
      errors.push(`Allocation historique incohérente : l'événement XP "${alloc.allocatedEventId}" est un quest_bonus (strictement interdit)`);
    }
  }

  for (const alloc of newAllocations) {
    if (!alloc || typeof alloc !== 'object') {
      errors.push('Nouvelle allocation non-objet');
      continue;
    }
    if (!alloc.id || typeof alloc.id !== 'string') {
      errors.push('Nouvelle allocation sans id valide');
    }
    if (!alloc.questId || typeof alloc.questId !== 'string') {
      errors.push('Nouvelle allocation sans questId valide');
    }
    if (!alloc.criterionId || typeof alloc.criterionId !== 'string') {
      errors.push('Nouvelle allocation sans criterionId valide');
    }
    if (typeof alloc.allocatedXpValue !== 'number' || alloc.allocatedXpValue <= 0 || isNaN(alloc.allocatedXpValue)) {
      errors.push(`Nouvelle allocation avec allocatedXpValue invalide (${alloc.allocatedXpValue})`);
    }
    if (!alloc.allocatedEventId) {
      errors.push('Nouvelle allocation invalide ou sans allocatedEventId');
      continue;
    }
    if (seenAllocatedEventIds.has(alloc.allocatedEventId)) {
      errors.push(`Violation d'unicité globale : l'XPEvent "${alloc.allocatedEventId}" est déjà alloué`);
    }
    seenAllocatedEventIds.add(alloc.allocatedEventId);

    // Vérification de la quête et du critère
    const quest = questsMap.get(alloc.questId);
    if (!quest) {
      errors.push(`Nouvelle allocation invalide : quête "${alloc.questId}" introuvable dans le stockage`);
    } else {
      const crit = (quest.criteria || []).find(c => c && c.id === alloc.criterionId);
      if (!crit) {
        errors.push(`Nouvelle allocation invalide : critère "${alloc.criterionId}" introuvable dans la quête "${alloc.questId}"`);
      } else if (crit.category === 'action_only') {
        errors.push(`Nouvelle allocation invalide : le critère "${alloc.criterionId}" est de catégorie "action_only" et ne peut recevoir d'XP`);
      } else if (alloc.contributionId) {
        const cb = (crit.contributions || []).find(c => c && c.id === alloc.contributionId);
        if (!cb) {
          errors.push(`Nouvelle allocation invalide : contributionId "${alloc.contributionId}" introuvable dans le critère "${alloc.criterionId}"`);
        } else if (cb.status !== 'active') {
          errors.push(`Nouvelle allocation invalide : la contribution "${alloc.contributionId}" a un statut non actif ("${cb.status}")`);
        } else if (alloc.actionId && cb.actionId !== alloc.actionId) {
          errors.push(`Nouvelle allocation invalide : l'actionId "${alloc.actionId}" ne correspond pas à la contribution ("${cb.actionId}")`);
        }
      }
    }

    // 2. Existence et positivité dans xpEvents
    const ev = xpEventsMap.get(alloc.allocatedEventId);
    if (!ev) {
      errors.push(`L'événement XP "${alloc.allocatedEventId}" alloué n'existe pas dans storage.xpEvents`);
    } else if (typeof ev.value !== 'number' || ev.value <= 0 || isNaN(ev.value)) {
      errors.push(`L'événement XP "${alloc.allocatedEventId}" alloué a une valeur non positive (${ev.value})`);
    } else if (ev.type === 'quest_bonus' || ev.relatedEntityType === 'quest') {
      errors.push(`L'événement XP "${alloc.allocatedEventId}" alloué est un quest_bonus (strictement interdit)`);
    }
  }

  // 2 bis. Aucune allocation vers une quête refusée (A3, P1-01)
  for (const alloc of [...existingAllocations, ...newAllocations]) {
    const target = alloc && questsMap.get(alloc.questId);
    if (target && target.status === 'declined') {
      errors.push(`Allocation interdite : la quête "${alloc.questId}" est declined (refusée par le joueur)`);
    }
  }

  // 3. Respect du plafond de calibration annoncée
  const questAllocatedXpMap = new Map<string, number>();
  for (const alloc of [...existingAllocations, ...newAllocations]) {
    questAllocatedXpMap.set(
      alloc.questId,
      (questAllocatedXpMap.get(alloc.questId) || 0) + (alloc.allocatedXpValue || 0)
    );
  }

  for (const [questId, totalAllocated] of questAllocatedXpMap.entries()) {
    const quest = questsMap.get(questId);
    if (quest && quest.reward && typeof quest.reward.totalAnnouncedXp === 'number') {
      if (totalAllocated > quest.reward.totalAnnouncedXp) {
        errors.push(`Dépassement de calibration pour la quête "${questId}" : alloué (${totalAllocated} XP) > annoncé (${quest.reward.totalAnnouncedXp} XP)`);
      }
    }
  }

  // 4. Invariant d'unicité des occurrences par quête : unique(questId, actionId)
  const questActionIdsMap = new Map<string, Set<string>>();
  for (const alloc of [...existingAllocations, ...newAllocations]) {
    if (alloc && alloc.questId && alloc.actionId) {
      let set = questActionIdsMap.get(alloc.questId);
      if (!set) {
        set = new Set<string>();
        questActionIdsMap.set(alloc.questId, set);
      }
      if (set.has(alloc.actionId)) {
        errors.push(`Violation de l'invariant unique(questId, actionId) : l'occurrence "${alloc.actionId}" est allouée plus d'une fois dans la quête "${alloc.questId}"`);
      }
      set.add(alloc.actionId);
    }
  }

  // 5. Invariant de cohérence du snapshot de calibration
  for (const quest of (storage.quests || [])) {
    if (quest && quest.reward) {
      if (typeof quest.reward.initialExpectedNativeXp === 'number') {
        if (quest.reward.totalAnnouncedXp < quest.reward.initialExpectedNativeXp) {
          errors.push(`Divergence de calibration : totalAnnouncedXp (${quest.reward.totalAnnouncedXp}) < initialExpectedNativeXp (${quest.reward.initialExpectedNativeXp}) pour la quête "${quest.id}"`);
        }
      }
    }
  }

  return {
    isValid: errors.length === 0,
    errors
  };
}
