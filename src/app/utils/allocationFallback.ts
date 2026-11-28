import type { StorageVersioned } from '../storage/types';
import { applyPersistQuestAllocations } from './questClaimEngine';

export interface AllocationAttempt {
  /** Stockage à persister : avec les nouvelles allocations en cas de succès, sinon celui de l'action seule. */
  storage: StorageVersioned;
  /** Message d'erreur brut (avec son code) si l'allocation a échoué. */
  error?: string;
}

/**
 * Tente de persister les allocations de quêtes après une action du joueur, sans jamais
 * faire échouer l'action elle-même. Les règles d'allocation restent celles de
 * applyPersistQuestAllocations ; seule l'erreur est capturée et retournée à l'appelant.
 *
 * applyPersistQuestAllocations ajoute ses allocations en place dans storage.questAllocations
 * avant sa validation finale : on lui transmet une copie de ce tableau pour qu'un échec tardif
 * ne laisse aucune allocation partielle dans le stockage de l'action.
 */
export function tryPersistQuestAllocations(storage: StorageVersioned): AllocationAttempt {
  try {
    const candidate: StorageVersioned = {
      ...storage,
      questAllocations: [...(storage.questAllocations || [])],
    };
    return { storage: applyPersistQuestAllocations(candidate).updatedStorage };
  } catch (err: any) {
    const message = err instanceof Error ? err.message : String(err);
    return { storage, error: message || 'PERSIST_ALLOCATIONS_FAILED' };
  }
}
