import { useState, useEffect, useCallback } from 'react';
import { StorageVersioned } from './types';
import { recoverOrGetInitialStorage, executeStorageMutation, STORAGE_KEY } from './storageTransaction';

export { STORAGE_KEY };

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
   * la validation du schéma, et la mise à jour React APPRÈS succès disque.
   */
  const setStorage = useCallback((updater: StorageVersioned | ((prev: StorageVersioned) => StorageVersioned)) => {
    executeStorageMutation(
      (freshStorage) => {
        const next = typeof updater === 'function' ? updater(freshStorage) : updater;
        return { next, result: next };
      },
      (nextState) => {
        setStorageState(nextState);
      }
    );
  }, []);

  return [storage, setStorage, setStorageState] as const;
}
