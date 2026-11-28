import { useState, useEffect, useCallback } from 'react';
import { StorageVersioned } from './types';
import {
  recoverOrGetInitialStorage,
  executeStorageMutation,
  getLastLoadReport,
  parseCrossTabStorage,
  STORAGE_KEY,
  type StorageLoadReport,
} from './storageTransaction';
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
  // Diagnostic du chargement initial (P0-05) : mode dégradé, restauration, quarantaine…
  const [loadReport, setLoadReport] = useState<StorageLoadReport>(getLastLoadReport);

  // Synchronisation inter-onglets via l'événement natif storage (P0-05 : valeur validée avant affichage)
  useEffect(() => {
    const handleStorageEvent = (e: StorageEvent) => {
      if (e.key !== STORAGE_KEY) return;
      const fresh = parseCrossTabStorage(e.newValue);
      if (fresh) {
        setStorageState(fresh);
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
      runStorageUpdate(
        updater,
        (nextState) => {
          setStorageState(nextState);
          // Une écriture réussie a passé la validation complète : les données sont saines.
          setLoadReport(prev =>
            prev.status === 'degraded' ? { status: 'ok', issues: [], checkedAtUtc: new Date().toISOString() } : prev
          );
        },
        notifyMutationFailure
      ),
    []
  );

  return [storage, setStorage, setStorageState, loadReport] as const;
}
