import { useState, useEffect, useCallback } from 'react';
import { StorageVersioned } from './types';
import { recoverOrGetInitialStorage, executeStorageMutation, STORAGE_KEY } from './storageTransaction';
import { notifyMutationFailure } from '../utils/storageNotifications';

export { STORAGE_KEY };

export type StorageUpdater = StorageVersioned | ((prev: StorageVersioned) => StorageVersioned);

export interface SetStorageResult {
  success: boolean;
  error?: string;
}

/**
 * Logique de setStorage, extraite pour être testable sans DOM.
 * Exécute la mutation transactionnelle et retourne son issue ; en cas d'échec, rien n'est écrit,
 * React n'est pas notifié, et onFailure reçoit le message d'erreur brut (avec son code).
 */
export async function runStorageUpdate(
  updater: StorageUpdater,
  onStateUpdated: (next: StorageVersioned) => void,
  onFailure?: (error: string) => void
): Promise<SetStorageResult> {
  const res = await executeStorageMutation(
    (freshStorage) => {
      const next = typeof updater === 'function' ? updater(freshStorage) : updater;
      return { next, result: undefined };
    },
    onStateUpdated
  );

  if (res.success) {
    return { success: true };
  }

  const error = res.error || 'MUTATION_FAILED';
  onFailure?.(error);
  return { success: false, error };
}

export function useLocalStorage() {
  const [storage, setStorageState] = useState<StorageVersioned>(recoverOrGetInitialStorage);

  // Synchronisation inter-onglets via l'événement natif storage
  useEffect(() => {
    const handleStorageEvent = (e: StorageEvent) => {
      if (e.key === STORAGE_KEY && e.newValue) {
        try {
          const fresh = JSON.parse(e.newValue);
          if (fresh && fresh.version === 3) {
            setStorageState(fresh);
          }
        } catch (err) {
          console.warn('[STORAGE SYNC] Erreur lors de la synchronisation inter-onglets', err);
        }
      }
    };

    window.addEventListener('storage', handleStorageEvent);
    return () => window.removeEventListener('storage', handleStorageEvent);
  }, []);

  /**
   * Centralisation persistante transactionnelle de toutes les mutations.
   * Utilise Web Locks API si disponible, garantit la relecture directe sur disque,
   * la validation du schéma, et la mise à jour React APRÈS succès disque.
   * Retourne { success, error? } ; toute mutation refusée est signalée au joueur
   * (le code brut est journalisé en console par executeStorageMutation).
   */
  const setStorage = useCallback(
    (updater: StorageUpdater): Promise<SetStorageResult> =>
      runStorageUpdate(updater, (nextState) => setStorageState(nextState), notifyMutationFailure),
    []
  );

  return [storage, setStorage, setStorageState] as const;
}
