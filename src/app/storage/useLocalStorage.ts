import { useState, useEffect, useCallback } from 'react';
import { StorageVersioned } from './types';
import { migrateV1ToV2, createInitialStorage } from './migration';

const STORAGE_KEY = 'objectif2026-v2';
const DEFAULT_VERSION = 2;

export function getInitialStorage(): StorageVersioned {
  if (typeof window === 'undefined') {
    return createInitialStorage();
  }

  // 1. Essayer de charger la V2 existante
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored) {
      const parsed = JSON.parse(stored);
      if (parsed && parsed.version === DEFAULT_VERSION) {
        return parsed as StorageVersioned;
      }
    }
  } catch (e) {
    console.warn('Failed to parse V2 storage', e);
  }

  // 2. Chercher les données V1 pour migration
  try {
    const v1Str = localStorage.getItem('objectif2026') || localStorage.getItem('activities');
    if (v1Str) {
      let v1Data: any = {};
      try {
        const parsed = JSON.parse(v1Str);
        if (Array.isArray(parsed)) {
          // Si c'est juste 'activities'
          v1Data = {
            activities: parsed,
            logs: JSON.parse(localStorage.getItem('logs') || '[]'),
            notes: JSON.parse(localStorage.getItem('notes') || '[]'),
            goals: JSON.parse(localStorage.getItem('goals') || '[]'),
            badges: JSON.parse(localStorage.getItem('badges') || '[]'),
            settings: JSON.parse(localStorage.getItem('settings') || '{}'),
          };
        } else {
          v1Data = parsed;
        }
      } catch {
        v1Data = {};
      }
      const migrated = migrateV1ToV2(v1Data);
      localStorage.setItem(STORAGE_KEY, JSON.stringify(migrated));
      return migrated;
    }
  } catch (e) {
    console.error('Migration failed, using initial storage', e);
  }

  // 3. Initial par défaut
  const initial = createInitialStorage();
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(initial));
  } catch (e) {
    console.warn('Failed to write initial storage', e);
  }
  return initial;
}

export function useLocalStorage() {
  const [storage, setStorageState] = useState<StorageVersioned>(getInitialStorage);

  const setStorage = useCallback((updater: StorageVersioned | ((prev: StorageVersioned) => StorageVersioned)) => {
    setStorageState(prev => {
      const next = typeof updater === 'function' ? updater(prev) : updater;
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      } catch (e) {
        console.error('Error saving storage', e);
      }
      return next;
    });
  }, []);

  return [storage, setStorage] as const;
}
