import { toast } from 'sonner';
import { describeStorageError } from './storageErrors';

/**
 * Affiche au joueur une mutation refusée (rien n'a été enregistré).
 * Le code brut est journalisé en console par executeStorageMutation / l'appelant.
 */
export function notifyMutationFailure(rawError: string | undefined): void {
  const d = describeStorageError(rawError);
  const show = d.severity === 'warning' ? toast.warning : toast.error;
  show(d.title, { description: d.message });
}

/**
 * Avertissement non bloquant : l'action du joueur est enregistrée, mais le financement
 * des quêtes n'a pas pu être recalculé (il sera retenté à la prochaine action).
 */
export function notifyAllocationWarning(rawError: string): void {
  const d = describeStorageError(rawError);
  toast.warning('Action enregistrée, quêtes non mises à jour', {
    description: `Ton action est bien sauvegardée, mais le financement XP des quêtes n'a pas pu être recalculé (${d.title.toLowerCase()}). Il sera retenté à ta prochaine action.`,
  });
}

/**
 * A1-c (P0-02) : l'action décochée avait servi à une ou plusieurs quêtes déjà réclamées.
 * Ces quêtes et leurs récompenses restent acquises, sans aucune modification.
 */
export function notifySealedQuestsUnchanged(count: number): void {
  if (count <= 0) return;
  toast.info('Quête déjà réclamée : rien n\'est retiré', {
    description:
      count === 1
        ? 'Cette action a servi à une quête déjà réclamée. La quête, son XP et ses récompenses restent acquis.'
        : `Cette action a servi à ${count} quêtes déjà réclamées. Ces quêtes, leur XP et leurs récompenses restent acquis.`,
  });
}

/** Issue d'une réclamation, telle que retournée par claimQuestTransaction. */
export interface ClaimOutcomeLike {
  success: boolean;
  error?: string;
  result?: { bonusXp?: number; auraShardsAwarded?: number; cosmeticsAwarded?: string[] };
}

/**
 * Message de fin de réclamation (P1-03, partagé par le Dashboard et le Quest Board en P1-05).
 * Succès : gains réels (bonus XP, ÉA, objets). Échec : message français du code d'erreur.
 */
export function notifyClaimOutcome(outcome: ClaimOutcomeLike, questId?: string): void {
  if (outcome.success) {
    const bonusXp = outcome.result?.bonusXp ?? 0;
    const shards = outcome.result?.auraShardsAwarded ?? 0;
    const cosmetics = outcome.result?.cosmeticsAwarded?.length ?? 0;
    const gains = [
      bonusXp > 0 ? `+${bonusXp} XP bonus` : null,
      shards > 0 ? `+${shards} ÉA` : null,
      cosmetics > 0 ? `${cosmetics} objet${cosmetics > 1 ? 's' : ''} débloqué${cosmetics > 1 ? 's' : ''}` : null,
    ].filter(Boolean).join(' · ');
    toast.success('Quête réclamée', gains ? { description: gains } : undefined);
  } else {
    console.warn('[QUEST CLAIM] Réclamation refusée', questId, outcome.error);
    notifyMutationFailure(outcome.error);
  }
}
