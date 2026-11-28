import type { StorageVersioned } from '../storage/types';
import type { 
  Quest, 
  QuestCriterion, 
  CriterionContribution, 
  QuestCriterionActionType 
} from '../types/quests';
import type { XPEvent } from '../types/gamification';
import type { Domain } from '../types/domain';
import type { Session } from '../types/sessions';
import { generateActionOccurrenceId } from './actionIdentity';
import { getTodayDate, toLocalDateKey } from './dateUtils';
import { isCriterionCompleted, areAllCriteriaCompleted } from './questValidation';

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

    // 4. Recherche du critère compatible dans cette quête
    let contributedToThisQuest = false;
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
 * - Si une quête était 'ready_to_claim' et que ses critères ne sont plus tous remplis,
 *   son statut repasse à 'active' et completedAtUtc est réinitialisé.
 */
export function revokeActionContributions(
  storage: StorageVersioned,
  actionId: string
): RevocationResult {
  const revokedContributions: CriterionContribution[] = [];
  const questsReverted: Quest[] = [];

  if (!storage || !Array.isArray(storage.quests) || !actionId) {
    return { updatedStorage: storage, revokedContributions, questsReverted };
  }

  for (const quest of storage.quests) {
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
        quest.status = 'active';
        quest.completedAtUtc = undefined;
        questsReverted.push(quest);
      }
    }
  }

  return {
    updatedStorage: storage,
    revokedContributions,
    questsReverted
  };
}

// ==========================================
// 4. INTÉGRATION MÉTIER DES CINQ TYPES D'ACTIONS
// ==========================================

/**
 * 1. Habitude : Validation atomique
 */
export function applyCompleteHabit(
  storage: StorageVersioned,
  habitId: string,
  customDate?: string
): { updatedStorage: StorageVersioned; xpEvent: XPEvent; actionId: string } {
  const habit = storage.habits.find(h => h.id === habitId);
  const nowIso = new Date().toISOString();
  const date = customDate || toLocalDateKey(new Date(nowIso));

  const actionId = generateActionOccurrenceId('habit', habitId);

  // Événement XP natif officiel (15 XP)
  const xpEvent: XPEvent = {
    id: crypto.randomUUID(),
    type: 'habit_completion',
    value: 15,
    timestamp: nowIso,
    relatedEntityId: habitId,
    relatedEntityType: 'habit'
  };
  storage.xpEvents.push(xpEvent);

  // Journalisation de l'habitude
  const existingLogIndex = storage.habitLogs.findIndex(l => l.habitId === habitId && l.date === date);
  if (existingLogIndex >= 0) {
    storage.habitLogs[existingLogIndex].completed = true;
    storage.habitLogs[existingLogIndex].completedAt = nowIso;
    storage.habitLogs[existingLogIndex].lastActionId = actionId;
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

  // Dispatch de la contribution
  recordActionContribution(storage, {
    actionType: 'complete_habit',
    entityId: habitId,
    domain: habit?.domain,
    actionId,
    nativeXpEventId: xpEvent.id,
    timestampUtc: nowIso
  });

  return { updatedStorage: storage, xpEvent, actionId };
}

/**
 * 1. Habitude : Dévalidation atomique (révocation sans perte d'XP)
 */
export function applyUncompleteHabit(
  storage: StorageVersioned,
  habitId: string,
  customDate?: string
): { updatedStorage: StorageVersioned; revokedActionId?: string } {
  const date = customDate || getTodayDate();
  const logIndex = storage.habitLogs.findIndex(l => l.habitId === habitId && l.date === date);

  if (logIndex >= 0) {
    const lastActionId = storage.habitLogs[logIndex].lastActionId;
    storage.habitLogs[logIndex].completed = false;
    storage.habitLogs[logIndex].completedAt = undefined;
    storage.habitLogs[logIndex].lastActionId = undefined;

    if (lastActionId) {
      revokeActionContributions(storage, lastActionId);
      return { updatedStorage: storage, revokedActionId: lastActionId };
    }
  }

  return { updatedStorage: storage };
}

/**
 * 2. Tâche : Validation atomique
 */
export function applyCompleteTask(
  storage: StorageVersioned,
  taskId: string
): { updatedStorage: StorageVersioned; xpEvent: XPEvent; actionId: string } {
  const task = storage.tasks.find(t => t.id === taskId);
  if (!task) {
    throw new Error(`TASK_NOT_FOUND: Tâche "${taskId}" introuvable`);
  }

  const nowIso = new Date().toISOString();
  const actionId = generateActionOccurrenceId('task', taskId);

  // Événement XP natif officiel (25 XP - Type rigoureusement task_completion)
  const xpEvent: XPEvent = {
    id: crypto.randomUUID(),
    type: 'task_completion',
    value: 25,
    timestamp: nowIso,
    relatedEntityId: taskId,
    relatedEntityType: 'task'
  };
  storage.xpEvents.push(xpEvent);

  task.completed = true;
  task.completedAt = nowIso;
  task.lastActionId = actionId;

  // Dispatch de la contribution
  recordActionContribution(storage, {
    actionType: 'complete_task',
    entityId: taskId,
    domain: task.domain,
    actionId,
    nativeXpEventId: xpEvent.id,
    timestampUtc: nowIso
  });

  return { updatedStorage: storage, xpEvent, actionId };
}

/**
 * 2. Tâche : Dévalidation atomique (révocation sans perte d'XP)
 */
export function applyUncompleteTask(
  storage: StorageVersioned,
  taskId: string
): { updatedStorage: StorageVersioned; revokedActionId?: string } {
  const task = storage.tasks.find(t => t.id === taskId);
  if (!task) {
    return { updatedStorage: storage };
  }

  const lastActionId = task.lastActionId;
  task.completed = false;
  task.completedAt = undefined;
  task.lastActionId = undefined;

  if (lastActionId) {
    revokeActionContributions(storage, lastActionId);
    return { updatedStorage: storage, revokedActionId: lastActionId };
  }

  return { updatedStorage: storage };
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
  const actionId = generateActionOccurrenceId('session', session.id);

  const existingSessionIndex = storage.sessions.findIndex(s => s.id === session.id);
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
