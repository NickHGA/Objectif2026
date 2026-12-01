import type { StorageVersioned } from '../storage/types';
import { executeStorageMutation } from '../storage/storageTransaction';

/**
 * Nom du chasseur (mission P1-09).
 * Stocké dans `settings.playerName`, champ optionnel du stockage V3 (sans changement de version) :
 * les données existantes n'en ont pas et affichent le nom par défaut.
 */

export const DEFAULT_HUNTER_NAME = 'Chasseur';
export const HUNTER_NAME_MAX_LENGTH = 24;

/** Retire les caractères de contrôle, réduit les espaces multiples et rogne les bords. */
export function normalizeHunterName(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  // Les blancs (tabulation, retour à la ligne) deviennent des espaces avant le retrait des autres caractères de contrôle.
  return raw.replace(/\s+/g, ' ').replace(/[\u0000-\u001F\u007F]/g, '').replace(/ {2,}/g, ' ').trim();
}

/** Nom affiché : le nom enregistré s'il est valide, sinon « Chasseur ». */
export function getHunterName(storage: StorageVersioned | null | undefined): string {
  const name = normalizeHunterName(storage?.settings?.playerName);
  return name && [...name].length <= HUNTER_NAME_MAX_LENGTH ? name : DEFAULT_HUNTER_NAME;
}

/** Renomme le chasseur ; refus explicite (rien n'est écrit) si le nom est vide ou trop long. */
export function applyRenameHunter(storage: StorageVersioned, raw: string): StorageVersioned {
  if (!storage || typeof storage !== 'object') {
    throw new Error('PROFILE_INVALID_STORAGE: Stockage invalide ou non-objet');
  }
  const name = normalizeHunterName(raw);
  if (!name) {
    throw new Error('PROFILE_NAME_EMPTY: Le nom du chasseur est vide');
  }
  if ([...name].length > HUNTER_NAME_MAX_LENGTH) {
    throw new Error(`PROFILE_NAME_TOO_LONG: Le nom dépasse ${HUNTER_NAME_MAX_LENGTH} caractères`);
  }
  storage.settings = { ...storage.settings, playerName: name };
  return storage;
}

export async function renameHunterTransaction(
  raw: string,
  onStateUpdated?: (next: StorageVersioned) => void
): Promise<{ success: boolean; result?: string; error?: string }> {
  return executeStorageMutation(
    fresh => {
      const next = applyRenameHunter(fresh, raw);
      return { next, result: next.settings.playerName };
    },
    onStateUpdated || (() => {})
  );
}
