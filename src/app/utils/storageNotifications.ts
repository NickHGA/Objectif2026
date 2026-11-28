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
