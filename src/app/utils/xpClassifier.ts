import type { XPEvent } from '../types/gamification';
import type { Task } from '../types/tasks';

export type ClassifiedEntityType = 'habit' | 'task' | 'journal' | 'quest_bonus' | 'ambiguous';

export interface XPClassificationResult {
  entityType: ClassifiedEntityType;
  isAmbiguous: boolean;
  confidence: 'certain' | 'heuristic' | 'unknown';
  matchedEntityId?: string;
  reason: string;
}

/**
 * Classifie rigoureusement un XPEvent historique ou moderne selon les signatures réelles vérifiées.
 * 
 * Règles vérifiées dans App.tsx :
 * 1. Habitude : type: 'habit_completion', relatedEntityType: 'habit', relatedEntityId: habitId
 * 2. Tâche V3 : relatedEntityType: 'task' ou type: 'task_completion'
 * 3. Journal V3 : relatedEntityType: 'journal' ou type: 'journal_completion' avec relatedEntityId
 * 4. Bonus Quête : relatedEntityType: 'quest' ou type: 'quest_bonus' (certain mais inéligible)
 * 5. Tâche historique V2 : relatedEntityType est undefined, mais relatedEntityId correspond à une tâche existante
 *    OU relatedEntityId est présent et a été validé dans les tâches historiques.
 * 6. Tâche avec ID inconnu (tâche supprimée) : Si relatedEntityType est undefined et qu'aucun discriminant
 *    formel n'existe, elle est considérée comme AMBIGUË pour éviter toute attribution arbitraire.
 * 7. Journal V2 : type: 'habit_completion', relatedEntityType: undefined, relatedEntityId: undefined -> AMBIGU pour critères ciblés.
 */
export function classifyXPEvent(
  ev: XPEvent,
  knownTasks: Task[] = []
): XPClassificationResult {
  // 1. Bonus Quête (inviolable, ne peut jamais financer d'autres quêtes)
  if (ev.type === 'quest_bonus' || ev.relatedEntityType === 'quest') {
    return {
      entityType: 'quest_bonus',
      isAmbiguous: false,
      confidence: 'certain',
      matchedEntityId: ev.relatedEntityId,
      reason: 'Bonus de quête réclamé AURA V3'
    };
  }

  // 2. Journal formel V3 (avec identifiant d'entité)
  if (ev.relatedEntityType === 'journal' || ev.type === 'journal_completion') {
    if (ev.relatedEntityId) {
      return {
        entityType: 'journal',
        isAmbiguous: false,
        confidence: 'certain',
        matchedEntityId: ev.relatedEntityId,
        reason: 'Entrée de journal formelle V3 avec identifiant vérifié'
      };
    }
    return {
      entityType: 'ambiguous',
      isAmbiguous: true,
      confidence: 'unknown',
      reason: 'Événement de journal sans identifiant d\'entité lié - classé ambigu par précaution'
    };
  }

  // 3. Habitude formelle (signature complète)
  if (ev.relatedEntityType === 'habit') {
    return {
      entityType: 'habit',
      isAmbiguous: false,
      confidence: 'certain',
      matchedEntityId: ev.relatedEntityId,
      reason: 'Signature formelle relatedEntityType === "habit"'
    };
  }

  // 4. Tâche formelle V3
  if (ev.relatedEntityType === 'task' || (ev as any).type === 'task_completion') {
    return {
      entityType: 'task',
      isAmbiguous: false,
      confidence: 'certain',
      matchedEntityId: ev.relatedEntityId,
      reason: 'Signature formelle tâche V3'
    };
  }

  // 3. Tâche historique V2 : relatedEntityType undefined, mais relatedEntityId correspond à une tâche réelle
  if (!ev.relatedEntityType && ev.relatedEntityId) {
    const taskExists = knownTasks.some(t => t.id === ev.relatedEntityId);
    if (taskExists) {
      return {
        entityType: 'task',
        isAmbiguous: false,
        confidence: 'certain',
        matchedEntityId: ev.relatedEntityId,
        reason: 'relatedEntityId retrouvé de façon certaine dans le registre des tâches'
      };
    }

    // Si relatedEntityId n'est pas dans knownTasks (tâche supprimée) :
    // On ne devine PAS sur la seule valeur (ex: value === 25).
    // L'événement est classé AMBIGU pour le matching de quête, mais conservé pour le total XP.
    return {
      entityType: 'ambiguous',
      isAmbiguous: true,
      confidence: 'unknown',
      matchedEntityId: ev.relatedEntityId,
      reason: 'relatedEntityId non retrouvé dans les tâches actuelles (tâche supprimée ou ID externe) - classé ambigu par précaution'
    };
  }

  // 4. Événement sans entité ni identifiant (ex: Journal historique)
  return {
    entityType: 'ambiguous',
    isAmbiguous: true,
    confidence: 'unknown',
    reason: 'Aucun identifiant d\'entité disponible - classé ambigu pour critères ciblés'
  };
}

/**
 * Prédicat strict de sécurité : vérifie si un événement classé est admissible pour des critères de quête.
 * Un événement ambigu ou sans entité vérifiable est strictement inéligible au matching.
 * Cette règle n'affecte EN RIEN le calcul du total XP historique (qui somme tous les événements).
 */
export function isEventEligibleForCriteria(classification: XPClassificationResult): boolean {
  if (
    classification.isAmbiguous || 
    classification.entityType === 'ambiguous' ||
    classification.entityType === 'quest_bonus'
  ) {
    return false;
  }
  return classification.confidence === 'certain';
}
