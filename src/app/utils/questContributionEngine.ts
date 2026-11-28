import type { StorageVersioned } from '../storage/types';
import type {
  Quest,
  QuestCriterion,
  CriterionContribution,
  QuestCriterionActionType,
  QuestAllocationRecord
} from '../types/quests';
import type { XPEvent } from '../types/gamification';
import type { Domain } from '../types/domain';
import type { Session } from '../types/sessions';
import { generateActionOccurrenceId } from './actionIdentity';
import { getTodayDate, toLocalDateKey, isoToLocalDateKey } from './dateUtils';
import { isCriterionCompleted, areAllCriteriaCompleted } from './questValidation';
import { assertQuestTransition } from './questLifecycle';

// ==========================================
// 1. TYPES DU MOTEUR DE CONTRIBUTION
// ==========================================

export interface ActionContributionPayload {
  actionType: QuestCriterionActionType;
  entityId: string;
  actionId: string;
  timestampUtc?: string;
  domain?: Domain;
  durationMinutes?: number;
  nativeXpEventId?: string;
  projectProgression?: number;
}

export interface ContributionResult {
  updatedStorage: StorageVersioned;
  contributionsCreated: CriterionContribution[];
  questsCompleted: Quest[];
}

export interface RevocationResult {
  updatedStorage: StorageVersioned;
  revokedContributions: CriterionContribution[];
  questsReverted: Quest[];
  /** Allocations provisoires (quêtes non réclamées) libérées avec les contributions révoquées (D1). */
  releasedAllocations: QuestAllocationRecord[];
  /** Quêtes réclamées ou archivées auxquelles l'occurrence a contribué : laissées intactes (A1-c). */
  sealedQuestIds: string[];
}

// ==========================================
// 2. PRÉDICATS ET RÈGLES D'ÉLIGIBILITÉ
// ==========================================

/**
 * Vérifie si une action se situe dans la fenêtre temporelle d'éligibilité d'une quête acceptée.
 */
export function isActionWithinQuestWindow(quest: Quest, actionTimestampUtc: string): boolean {
  if (!quest || !actionTimestampUtc) return false;
  const actionTime = Date.parse(actionTimestampUtc);
  if (isNaN(actionTime)) return false;

  // 1. Borne inférieure : windowStartUtc ou acceptedAtUtc
  if (quest.windowStartUtc) {
    const startTime = Date.parse(quest.windowStartUtc);
    if (!isNaN(startTime) && actionTime < startTime) return false;
  } else if (quest.acceptedAtUtc) {
    const acceptTime = Date.parse(quest.acceptedAtUtc);
    if (!isNaN(acceptTime) && actionTime < acceptTime) return false;
  }

  // 2. Borne supérieure : windowEndUtc
  if (quest.windowEndUtc) {
    const endTime = Date.parse(quest.windowEndUtc);
    if (!isNaN(endTime) && actionTime > endTime) return false;
  }

  return true;
}

/**
 * Vérifie si une action remplit les contraintes configurées sur un critère.
 */
export function matchesCriterionConstraints(
  criterion: QuestCriterion,
  payload: ActionContributionPayload
): boolean {
  if (!criterion || criterion.actionType !== payload.actionType) return false;

  const constraints = criterion.constraints || {};

  // 1. Contrainte sur l'entité ciblée
  if (constraints.targetEntityId && constraints.targetEntityId !== payload.entityId) {
    return false;
  }

  // 2. Contrainte sur le domaine
  if (constraints.domain && payload.domain && constraints.domain !== payload.domain) {
    return false;
  }

  // 3. Contrainte sur la durée minimale (sessions)
  if (typeof constraints.minDurationMinutes === 'number' && constraints.minDurationMinutes > 0) {
    const actualDuration = payload.durationMinutes ?? 0;
    if (actualDuration < constraints.minDurationMinutes) {
      return false;
    }
  }

  return true;
}

// ==========================================
// 3. ENREGISTREMENT ET RÉVOCATION DES CONTRIBUTIONS
// ==========================================

/**
 * Dispatch centralisé d'une occurrence physique d'action vers les critères des quêtes acceptées.
 * 
 * Règles appliquées :
 * - Quêtes acceptées ('active') uniquement. Les propositions ('proposed') ne reçoivent RIEN.
 * - Respect strict de la fenêtre temporelle d'éligibilité.
 * - Idempotence : une même occurrence physique (actionId) ne crée pas de doublon.
 * - Un actionId ne peut pas être actif dans plus d'un critère d'une même quête.
 * - Pour les critères 'xp_funded', nativeXpEventId doit exister dans xpEvents avec value > 0.
 * - Pour les critères 'action_only', aucun XPEvent n'est requis ni créé.
 * - Si tous les critères d'une quête sont satisfaits, la quête passe à 'ready_to_claim'.
 */
export function recordActionContribution(
  storage: StorageVersioned,
  payload: ActionContributionPayload
): ContributionResult {
  const timestamp = payload.timestampUtc || new Date().toISOString();
  const contributionsCreated: CriterionContribution[] = [];
  const questsCompleted: Quest[] = [];

  if (!storage || !Array.isArray(storage.quests)) {
    return { updatedStorage: storage, contributionsCreated, questsCompleted };
  }

  // Vérification de validité de l'XPEvent natif si l'action est potentiellement xp_funded
  let validXpEventExists = false;
  if (payload.nativeXpEventId) {
    validXpEventExists = (storage.xpEvents || []).some(
      e => e.id === payload.nativeXpEventId && typeof e.value === 'number' && e.value > 0
    );
  }

  for (const quest of storage.quests) {
    // 1. Quête active (acceptée) uniquement
    if (quest.status !== 'active') {
      continue;
    }

    // 2. Vérification de la fenêtre d'éligibilité
    if (!isActionWithinQuestWindow(quest, timestamp)) {
      continue;
    }

    // 3. Invariant inter-critères : l'occurrence ne doit pas déjà être active dans cette quête
    const isOccurrenceAlreadyActiveInQuest = (quest.criteria || []).some(c =>
      (c.contributions || []).some(cb => cb.status === 'active' && cb.actionId === payload.actionId)
    );
    if (isOccurrenceAlreadyActiveInQuest) {
      continue;
    }

    // 3 bis. Recochage d'une occurrence déjà connue (A1, A1-b, P0-02) : la contribution révoquée
    // est RÉACTIVÉE (même id, même nativeXpEventId, contributedAtUtc d'origine), jamais recréée.
    // La fenêtre a été vérifiée à l'étape 2 sur la date réelle de l'occurrence (payload.timestampUtc
    // = première validation), pas sur l'heure du recochage.
    let contributedToThisQuest = false;
    let handledByReactivation = false;
    for (const crit of (quest.criteria || [])) {
      const revoked = (crit.contributions || []).find(
        cb => cb.actionId === payload.actionId && cb.status === 'revoked'
      );
      if (!revoked) continue;
      handledByReactivation = true; // l'occurrence appartient déjà à ce critère : jamais de seconde contribution
      if (isCriterionCompleted(crit)) break; // critère déjà rempli par d'autres occurrences
      if (crit.category === 'xp_funded') {
        const eventStillValid = (storage.xpEvents || []).some(
          e => e.id === revoked.nativeXpEventId && typeof e.value === 'number' && e.value > 0
        );
        if (!eventStillValid) break;
      }
      revoked.status = 'active';
      contributionsCreated.push(revoked);
      contributedToThisQuest = true;
      break;
    }

    // 4. Recherche du critère compatible dans cette quête
    if (handledByReactivation) {
      if (contributedToThisQuest && areAllCriteriaCompleted(quest)) {
        assertQuestTransition(quest.status, 'ready_to_claim', quest.id);
      quest.status = 'ready_to_claim';
        // Moment réel du passage à ready_to_claim (le recochage), pas la date d'origine de l'occurrence
        quest.completedAtUtc = new Date().toISOString();
        questsCompleted.push(quest);
      }
      continue;
    }
    for (const crit of (quest.criteria || [])) {
      // Si le critère est déjà complété, on ne le remplit pas artificiellement
      if (isCriterionCompleted(crit)) {
        continue;
      }

      if (!matchesCriterionConstraints(crit, payload)) {
        continue;
      }

      // Si le critère est xp_funded, l'événement XP natif est obligatoire et doit exister
      if (crit.category === 'xp_funded') {
        if (!payload.nativeXpEventId || !validXpEventExists) {
          continue; // Pas d'XP natif valide disponible
        }
      }

      // Vérifier si cette contribution existe déjà sous forme révoquée ou active
      const existingContribution = (crit.contributions || []).find(cb => cb.actionId === payload.actionId);
      if (existingContribution) {
        continue; // Idempotence : occurrence déjà présente
      }

      // Création de la contribution
      const newContribution: CriterionContribution = {
        id: crypto.randomUUID(),
        actionId: payload.actionId,
        nativeXpEventId: crit.category === 'xp_funded' ? payload.nativeXpEventId : undefined,
        contributedAtUtc: timestamp,
        questId: quest.id,
        criterionId: crit.id,
        status: 'active'
      };

      crit.contributions.push(newContribution);
      contributionsCreated.push(newContribution);
      contributedToThisQuest = true;
      break; // Une occurrence contribue à 1 critère au plus au sein d'une même quête
    }

    // 5. Transition d'état : passage à ready_to_claim si tous les critères sont complétés
    if (contributedToThisQuest && areAllCriteriaCompleted(quest)) {
      assertQuestTransition(quest.status, 'ready_to_claim', quest.id);
      quest.status = 'ready_to_claim';
      quest.completedAtUtc = timestamp;
      questsCompleted.push(quest);
    }
  }

  return {
    updatedStorage: storage,
    contributionsCreated,
    questsCompleted
  };
}

/**
 * Révoque de manière ciblée toutes les contributions associées à une occurrence physique.
 * 
 * Règles appliquées :
 * - L'XPEvent natif existant n'est JAMAIS supprimé.
 * - Seules les contributions avec actionId correspondant passent à status: 'revoked'.
 * - D2 (P0-02) : seules les quêtes 'active' et 'ready_to_claim' sont concernées. Une quête réclamée
 *   (ou archivée) est scellée : ses contributions et ses allocations ne sont jamais modifiées (A1-c) ;
 *   elle est seulement signalée dans sealedQuestIds pour avertir le joueur.
 * - D1 (P0-02) : dans la même mutation, les allocations provisoires rattachées aux contributions
 *   révoquées sont libérées, sinon validateAllocationInvariants bloquerait toute allocation future.
 * - Si une quête était 'ready_to_claim' et que ses critères ne sont plus tous remplis,
 *   son statut repasse à 'active' et completedAtUtc est réinitialisé.
 */
export function revokeActionContributions(
  storage: StorageVersioned,
  actionId: string
): RevocationResult {
  const revokedContributions: CriterionContribution[] = [];
  const questsReverted: Quest[] = [];
  const releasedAllocations: QuestAllocationRecord[] = [];
  const sealedQuestIds: string[] = [];

  if (!storage || !Array.isArray(storage.quests) || !actionId) {
    return { updatedStorage: storage, revokedContributions, questsReverted, releasedAllocations, sealedQuestIds };
  }

  // Quêtes scellées touchées par cette occurrence : détectées, jamais modifiées.
  for (const quest of [...storage.quests, ...(storage.archivedQuests || [])]) {
    if (!quest) continue;
    const isSealed = quest.status === 'claimed' || (storage.archivedQuests || []).includes(quest);
    if (!isSealed) continue;
    const touched = (quest.criteria || []).some(c => (c.contributions || []).some(cb => cb.actionId === actionId));
    if (touched && !sealedQuestIds.includes(quest.id)) sealedQuestIds.push(quest.id);
  }

  const revocableQuestIds = new Set<string>();
  for (const quest of storage.quests) {
    if (!quest || (quest.status !== 'active' && quest.status !== 'ready_to_claim')) {
      continue; // D2 : proposed, claimed, expired… ne sont jamais modifiées par une révocation
    }
    revocableQuestIds.add(quest.id);
    let questHadRevocation = false;

    for (const crit of (quest.criteria || [])) {
      for (const cb of (crit.contributions || [])) {
        if (cb.actionId === actionId && cb.status === 'active') {
          cb.status = 'revoked';
          revokedContributions.push(cb);
          questHadRevocation = true;
        }
      }
    }

    // Si la quête était ready_to_claim et que la révocation l'invalide : retour à active
    if (questHadRevocation && quest.status === 'ready_to_claim') {
      if (!areAllCriteriaCompleted(quest)) {
        assertQuestTransition(quest.status, 'active', quest.id);
        quest.status = 'active';
        quest.completedAtUtc = undefined;
        questsReverted.push(quest);
      }
    }
  }

  // D1 : libération des allocations provisoires liées aux contributions révoquées.
  // Filtre explicite : seule une allocation d'une quête active/ready_to_claim peut être libérée ;
  // celles des quêtes réclamées ou archivées sont intouchables.
  if (revokedContributions.length > 0 && Array.isArray(storage.questAllocations)) {
    const revokedIds = new Set(revokedContributions.map(cb => cb.id));
    const revokedKeys = new Set(revokedContributions.map(cb => `${cb.questId}::${cb.actionId}`));
    storage.questAllocations = storage.questAllocations.filter(alloc => {
      if (!alloc || !revocableQuestIds.has(alloc.questId)) return true;
      const linked =
        (alloc.contributionId !== undefined && revokedIds.has(alloc.contributionId)) ||
        (alloc.actionId !== undefined && revokedKeys.has(`${alloc.questId}::${alloc.actionId}`));
      if (linked) releasedAllocations.push(alloc);
      return !linked;
    });
  }

  return {
    updatedStorage: storage,
    revokedContributions,
    questsReverted,
    releasedAllocations,
    sealedQuestIds
  };
}

// ==========================================
// 3 ter. IDENTITÉ STABLE DES OCCURRENCES RÉCOMPENSÉES (A1, P0-02)
// ==========================================

export const habitOccurrenceKey = (habitId: string, dateKey: string) => `habit:${habitId}:${dateKey}`;
export const taskOccurrenceKey = (taskId: string) => `task:${taskId}`;

const isPositiveNativeEvent = (ev: XPEvent) =>
  !!ev && typeof ev.value === 'number' && ev.value > 0 && ev.type !== 'quest_bonus' && ev.relatedEntityType !== 'quest';

const earliest = (events: XPEvent[]): XPEvent | undefined =>
  [...events].sort((a, b) =>
    (a.timestamp || '').localeCompare(b.timestamp || '') || a.id.localeCompare(b.id)
  )[0];

/**
 * Retrouve l'XPEvent qui a déjà récompensé une occurrence (le plus ancien s'il y en a plusieurs,
 * cas des données farmées avant P0-02). Par clé d'occurrence d'abord ; pour les XPEvents antérieurs
 * sans clé, repli sur type + entité (+ date locale du timestamp pour une habitude).
 */
export function findAwardedXpEvent(
  storage: StorageVersioned,
  occurrence: { kind: 'habit'; habitId: string; dateKey: string } | { kind: 'task'; taskId: string }
): XPEvent | undefined {
  const events = (storage.xpEvents || []).filter(isPositiveNativeEvent);
  const key = occurrence.kind === 'habit'
    ? habitOccurrenceKey(occurrence.habitId, occurrence.dateKey)
    : taskOccurrenceKey(occurrence.taskId);

  const keyed = events.filter(ev => ev.occurrenceKey === key);
  if (keyed.length > 0) return earliest(keyed);

  const legacy = events.filter(ev => {
    if (ev.occurrenceKey) return false;
    if (occurrence.kind === 'habit') {
      return (ev.type === 'habit_completion' || ev.relatedEntityType === 'habit') &&
        ev.relatedEntityType !== 'task' && ev.relatedEntityType !== 'journal' &&
        ev.relatedEntityId === occurrence.habitId &&
        isoToLocalDateKey(ev.timestamp) === occurrence.dateKey;
    }
    return ev.relatedEntityId === occurrence.taskId &&
      (ev.type === 'task_completion' || ev.relatedEntityType === 'task' || !ev.relatedEntityType);
  });
  return earliest(legacy);
}

/** actionId d'une occurrence déjà enregistrée, retrouvé par les contributions qui citent son XPEvent. */
function findActionIdForXpEvent(storage: StorageVersioned, xpEventId: string): string | undefined {
  for (const quest of [...(storage.quests || []), ...(storage.archivedQuests || [])]) {
    for (const crit of (quest?.criteria || [])) {
      const cb = (crit.contributions || []).find(c => c.nativeXpEventId === xpEventId && c.actionId);
      if (cb) return cb.actionId;
    }
  }
  return undefined;
}

// ==========================================
// 4. INTÉGRATION MÉTIER DES CINQ TYPES D'ACTIONS
// ==========================================

/**
 * 1. Habitude : Validation atomique
 *
 * A1 (P0-02) : une occurrence = une habitude x une date locale. Elle ne génère qu'un XPEvent (15 XP).
 * Recocher la même occurrence réutilise son XPEvent et son actionId ; aucune XP n'est créditée.
 * A1-b : la contribution est datée de la première validation (timestamp de l'XPEvent d'origine).
 */
export function applyCompleteHabit(
  storage: StorageVersioned,
  habitId: string,
  customDate?: string
): { updatedStorage: StorageVersioned; xpEvent: XPEvent; actionId: string; alreadyRewarded: boolean } {
  const habit = storage.habits.find(h => h.id === habitId);
  const nowIso = new Date().toISOString();
  const date = customDate || toLocalDateKey(new Date(nowIso));
  const existingLogIndex = storage.habitLogs.findIndex(l => l.habitId === habitId && l.date === date);
  const existingLog = existingLogIndex >= 0 ? storage.habitLogs[existingLogIndex] : undefined;

  const awarded = findAwardedXpEvent(storage, { kind: 'habit', habitId, dateKey: date });
  let xpEvent: XPEvent;
  if (awarded) {
    xpEvent = awarded; // occurrence déjà récompensée : aucun nouvel XP
  } else {
    xpEvent = {
      id: crypto.randomUUID(),
      type: 'habit_completion',
      value: 15,
      timestamp: nowIso,
      relatedEntityId: habitId,
      relatedEntityType: 'habit',
      occurrenceKey: habitOccurrenceKey(habitId, date)
    };
    storage.xpEvents.push(xpEvent);
  }

  // Identité stable de l'occurrence : actionId conservé au décochage, ou retrouvé via ses contributions
  const actionId =
    existingLog?.lastActionId ||
    (awarded ? findActionIdForXpEvent(storage, awarded.id) : undefined) ||
    generateActionOccurrenceId('habit', habitId);

  if (existingLog) {
    existingLog.completed = true;
    existingLog.completedAt = nowIso;
    existingLog.lastActionId = actionId;
  } else {
    storage.habitLogs.push({
      id: crypto.randomUUID(),
      habitId,
      date,
      completed: true,
      completedAt: nowIso,
      lastActionId: actionId
    });
  }

  // Dispatch de la contribution, datée de la réalisation réelle de l'occurrence (A1-b)
  recordActionContribution(storage, {
    actionType: 'complete_habit',
    entityId: habitId,
    domain: habit?.domain,
    actionId,
    nativeXpEventId: xpEvent.id,
    timestampUtc: xpEvent.timestamp || nowIso
  });

  return { updatedStorage: storage, xpEvent, actionId, alreadyRewarded: !!awarded };
}

/**
 * 1. Habitude : Dévalidation atomique (révocation sans perte d'XP)
 * L'actionId est conservé pour qu'un recochage retrouve la même occurrence (A1).
 */
export function applyUncompleteHabit(
  storage: StorageVersioned,
  habitId: string,
  customDate?: string
): { updatedStorage: StorageVersioned; revokedActionId?: string; releasedAllocations: QuestAllocationRecord[]; sealedQuestIds: string[] } {
  const date = customDate || getTodayDate();
  const logIndex = storage.habitLogs.findIndex(l => l.habitId === habitId && l.date === date);

  if (logIndex >= 0) {
    const lastActionId = storage.habitLogs[logIndex].lastActionId;
    storage.habitLogs[logIndex].completed = false;
    storage.habitLogs[logIndex].completedAt = undefined;

    if (lastActionId) {
      const rev = revokeActionContributions(storage, lastActionId);
      return {
        updatedStorage: storage,
        revokedActionId: lastActionId,
        releasedAllocations: rev.releasedAllocations,
        sealedQuestIds: rev.sealedQuestIds
      };
    }
  }

  return { updatedStorage: storage, releasedAllocations: [], sealedQuestIds: [] };
}

/**
 * 2. Tâche : Validation atomique
 * A1 (P0-02) : une tâche ne rapporte ses 25 XP qu'une fois ; recocher ne crédite rien.
 */
export function applyCompleteTask(
  storage: StorageVersioned,
  taskId: string
): { updatedStorage: StorageVersioned; xpEvent: XPEvent; actionId: string; alreadyRewarded: boolean } {
  const task = storage.tasks.find(t => t.id === taskId);
  if (!task) {
    throw new Error(`TASK_NOT_FOUND: Tâche "${taskId}" introuvable`);
  }

  const nowIso = new Date().toISOString();

  const awarded = findAwardedXpEvent(storage, { kind: 'task', taskId });
  let xpEvent: XPEvent;
  if (awarded) {
    xpEvent = awarded;
  } else {
    // Événement XP natif officiel (25 XP - Type rigoureusement task_completion)
    xpEvent = {
      id: crypto.randomUUID(),
      type: 'task_completion',
      value: 25,
      timestamp: nowIso,
      relatedEntityId: taskId,
      relatedEntityType: 'task',
      occurrenceKey: taskOccurrenceKey(taskId)
    };
    storage.xpEvents.push(xpEvent);
  }

  const actionId =
    task.lastActionId ||
    (awarded ? findActionIdForXpEvent(storage, awarded.id) : undefined) ||
    generateActionOccurrenceId('task', taskId);

  task.completed = true;
  task.completedAt = nowIso;
  task.lastActionId = actionId;

  // Dispatch de la contribution, datée de la réalisation réelle de l'occurrence (A1-b)
  recordActionContribution(storage, {
    actionType: 'complete_task',
    entityId: taskId,
    domain: task.domain,
    actionId,
    nativeXpEventId: xpEvent.id,
    timestampUtc: xpEvent.timestamp || nowIso
  });

  return { updatedStorage: storage, xpEvent, actionId, alreadyRewarded: !!awarded };
}

/**
 * 2. Tâche : Dévalidation atomique (révocation sans perte d'XP)
 * L'actionId est conservé pour qu'un recochage retrouve la même occurrence (A1).
 */
export function applyUncompleteTask(
  storage: StorageVersioned,
  taskId: string
): { updatedStorage: StorageVersioned; revokedActionId?: string; releasedAllocations: QuestAllocationRecord[]; sealedQuestIds: string[] } {
  const task = storage.tasks.find(t => t.id === taskId);
  if (!task) {
    return { updatedStorage: storage, releasedAllocations: [], sealedQuestIds: [] };
  }

  const lastActionId = task.lastActionId;
  task.completed = false;
  task.completedAt = undefined;

  if (lastActionId) {
    const rev = revokeActionContributions(storage, lastActionId);
    return {
      updatedStorage: storage,
      revokedActionId: lastActionId,
      releasedAllocations: rev.releasedAllocations,
      sealedQuestIds: rev.sealedQuestIds
    };
  }

  return { updatedStorage: storage, releasedAllocations: [], sealedQuestIds: [] };
}

/**
 * 3. Journal : Création ou mise à jour atomique
 */
export function applySaveJournalEntry(
  storage: StorageVersioned,
  entryData: {
    date: string;
    mood: 'great' | 'good' | 'okay' | 'bad' | null;
    reflection: string;
  }
): { updatedStorage: StorageVersioned; xpEvent?: XPEvent; actionId?: string; isNewEntry: boolean } {
  const nowIso = new Date().toISOString();
  const existingIndex = storage.journalEntries.findIndex(j => j.date === entryData.date);

  // Si l'entrée existe déjà : mise à jour sans doublon d'XP ni contribution supplémentaire
  if (existingIndex >= 0) {
    storage.journalEntries[existingIndex].mood = entryData.mood;
    storage.journalEntries[existingIndex].reflection = entryData.reflection;
    return { updatedStorage: storage, isNewEntry: false };
  }

  // Nouvelle entrée de journal : attribution XP (20 XP) et contribution quête
  const entryId = crypto.randomUUID();
  const actionId = generateActionOccurrenceId('journal', entryId);

  const xpEvent: XPEvent = {
    id: crypto.randomUUID(),
    type: 'journal_completion',
    value: 20,
    timestamp: nowIso,
    relatedEntityId: entryId,
    relatedEntityType: 'journal'
  };
  storage.xpEvents.push(xpEvent);

  storage.journalEntries.unshift({
    id: entryId,
    date: entryData.date,
    mood: entryData.mood,
    reflection: entryData.reflection,
    accomplishments: [],
    difficulties: [],
    learnings: [],
    nextDayGoals: [],
    createdAt: nowIso,
    lastActionId: actionId
  });

  recordActionContribution(storage, {
    actionType: 'write_journal',
    entityId: entryId,
    actionId,
    nativeXpEventId: xpEvent.id,
    timestampUtc: nowIso
  });

  return { updatedStorage: storage, xpEvent, actionId, isNewEntry: true };
}

/**
 * 4. Projet : Progression atomique (action_only, 0 XP natif inventé)
 */
export function applyAdvanceProject(
  storage: StorageVersioned,
  projectId: string,
  newProgression: number
): { updatedStorage: StorageVersioned; actionId?: string; didAdvance: boolean } {
  const project = storage.projects.find(p => p.id === projectId);
  if (!project) {
    throw new Error(`PROJECT_NOT_FOUND: Projet "${projectId}" introuvable`);
  }

  const oldProgression = project.progression ?? 0;
  // Une progression ne constitue une occurrence physique que si la valeur augmente
  if (newProgression <= oldProgression) {
    project.progression = newProgression;
    return { updatedStorage: storage, didAdvance: false };
  }

  const nowIso = new Date().toISOString();
  const actionId = generateActionOccurrenceId('project', projectId);

  project.progression = newProgression;
  project.lastActionId = actionId;
  if (newProgression >= 100) {
    project.status = 'completed';
  }

  // Contribution action_only (aucun nativeXpEventId)
  recordActionContribution(storage, {
    actionType: 'advance_project',
    entityId: projectId,
    domain: project.domain,
    actionId,
    projectProgression: newProgression,
    timestampUtc: nowIso
  });

  return { updatedStorage: storage, actionId, didAdvance: true };
}

/**
 * 5. Session : Complétion atomique (action_only, 0 XP natif inventé)
 */
export function applyCompleteSession(
  storage: StorageVersioned,
  session: Session
): { updatedStorage: StorageVersioned; actionId: string } {
  const nowIso = new Date().toISOString();
  const existingSessionIndex = storage.sessions.findIndex(s => s.id === session.id);
  // P1-06 (même principe que A1) : une session = une occurrence. Réenregistrer la même session
  // réutilise son actionId ; la contribution n'est donc jamais comptée deux fois.
  const actionId =
    (existingSessionIndex >= 0 ? storage.sessions[existingSessionIndex].lastActionId : undefined) ||
    generateActionOccurrenceId('session', session.id);
  const sessionToSave: Session = {
    ...session,
    lastActionId: actionId
  };

  if (existingSessionIndex >= 0) {
    storage.sessions[existingSessionIndex] = sessionToSave;
  } else {
    storage.sessions.push(sessionToSave);
  }

  // Contribution action_only (aucun nativeXpEventId)
  recordActionContribution(storage, {
    actionType: 'complete_session',
    entityId: session.id,
    domain: session.domain,
    durationMinutes: session.duration,
    actionId,
    timestampUtc: nowIso
  });

  return { updatedStorage: storage, actionId };
}

// Re-exportation des fonctions de réclamation et de persistance des allocations
export {
  applyPersistQuestAllocations,
  applyClaimQuest,
  persistQuestAllocationsTransaction,
  claimQuestTransaction,
  getQuestAllocatedNativeXp,
  calculateQuestBonusXp,
  evaluateQuestClaimability
} from './questClaimEngine';
export type {
  PersistAllocationsResult,
  ClaimQuestResult,
  QuestClaimabilityCheck
} from './questClaimEngine';
