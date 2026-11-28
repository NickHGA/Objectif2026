import type { StorageVersioned, StorageVersionedV2 } from './types';
import { migrateV1ToV2, migrateV2ToV3, createInitialStorage } from './migration';
import { validateStorageInvariants } from '../utils/questValidation';
import { ensureAuraLedger } from '../utils/auraLedger';

export const STORAGE_KEY = 'objectif2026-v2';
export const STORAGE_BACKUP_KEY = 'objectif2026-v2-backup';
export const STORAGE_QUARANTINE_PREFIX = 'objectif2026-v2-quarantine-';
export const DEFAULT_VERSION = 3;

/**
 * Diagnostic du dernier chargement du stockage (P0-05).
 * - ok : données saines lues telles quelles.
 * - initialized : aucun stockage, stockage initial créé (ou migration V1).
 * - migrated : stockage V2 migré en V3.
 * - degraded : structure lisible mais invariants violés ; données affichées telles quelles,
 *   rien n'est écrit (lecture seule de fait : toute mutation est refusée par la validation).
 * - restored_from_backup : stockage illisible mis en quarantaine, backup valide restauré.
 * - reset_after_quarantine : stockage illisible mis en quarantaine, aucun backup valide.
 */
export type StorageLoadStatus =
  | 'ok'
  | 'initialized'
  | 'migrated'
  | 'degraded'
  | 'restored_from_backup'
  | 'reset_after_quarantine';

export interface StorageLoadReport {
  status: StorageLoadStatus;
  issues: string[];
  quarantineKey?: string;
  checkedAtUtc: string;
}

const MAX_REPORTED_ISSUES = 20;

let lastLoadReport: StorageLoadReport = {
  status: 'ok',
  issues: [],
  checkedAtUtc: new Date(0).toISOString(),
};

function setLoadReport(status: StorageLoadStatus, issues: string[] = [], quarantineKey?: string): void {
  lastLoadReport = {
    status,
    issues: issues.slice(0, MAX_REPORTED_ISSUES),
    quarantineKey,
    checkedAtUtc: new Date().toISOString(),
  };
}

/** Rapport du dernier appel à recoverOrGetInitialStorage (copie défensive). */
export function getLastLoadReport(): StorageLoadReport {
  return { ...lastLoadReport, issues: [...lastLoadReport.issues] };
}

/**
 * Lit le snapshot brut directement sur LocalStorage.
 */
export function readRawStorageString(): string | null {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  return localStorage.getItem(STORAGE_KEY);
}

/**
 * Archive une chaîne corrompue dans un enregistrement de quarantaine horodaté.
 * Vérifie explicitement l'absence de collision de clé.
 * Préserve les archives précédentes sans écrasement.
 * Lève une exception explicite si la quarantaine est impossible (ex: quota dépassé).
 */
export function quarantineCorruptedStorage(rawContent: string): string {
  if (typeof window === 'undefined' || !window.localStorage) {
    throw new Error('QUARANTINE_UNAVAILABLE: LocalStorage indisponible');
  }

  // Génération d'une clé d'archive unique avec compteur anti-collision
  let counter = 0;
  const baseKey = `${STORAGE_QUARANTINE_PREFIX}${Date.now()}`;
  let quarantineKey = baseKey;
  while (localStorage.getItem(quarantineKey) !== null) {
    counter++;
    quarantineKey = `${baseKey}_${counter}`;
  }

  try {
    localStorage.setItem(quarantineKey, rawContent);
    return quarantineKey;
  } catch (e: any) {
    throw new Error(`QUARANTINE_FAILED: Impossible d'isoler les données (${e?.message || 'Quota dépassé'})`);
  }
}

/**
 * Sauvegarde un snapshot valide avant une opération majeure.
 * Accepte indifféremment un stockage V2 ou V3 sans cast forcé.
 */
export function backupValidStorage(data: StorageVersioned | StorageVersionedV2): boolean {
  if (typeof window === 'undefined' || !window.localStorage) return false;
  try {
    localStorage.setItem(STORAGE_BACKUP_KEY, JSON.stringify(data));
    return true;
  } catch (e) {
    console.warn('[STORAGE BACKUP] Échec de création du backup', e);
    return false;
  }
}

/**
 * Valide la structure minimale requise pour un StorageVersioned V2 (historique).
 */
export function validateV2StorageStructure(parsed: any): parsed is StorageVersionedV2 {
  if (!parsed || typeof parsed !== 'object') return false;
  if (parsed.version !== 2) return false;

  const hasArrays = Array.isArray(parsed.goals) &&
                    Array.isArray(parsed.habits) &&
                    Array.isArray(parsed.tasks) &&
                    Array.isArray(parsed.xpEvents);
  const hasSettings = parsed.settings && typeof parsed.settings === 'object';
  return Boolean(hasArrays && hasSettings);
}

/**
 * Valide la structure requise pour un StorageVersioned V3 (actuel).
 */
export function validateStorageStructure(parsed: any): parsed is StorageVersioned {
  if (!parsed || typeof parsed !== 'object') return false;
  if (parsed.version !== DEFAULT_VERSION) return false;

  // Doit posséder les collections métiers indispensables V3
  const hasArrays = Array.isArray(parsed.goals) &&
                    Array.isArray(parsed.habits) &&
                    Array.isArray(parsed.tasks) &&
                    Array.isArray(parsed.xpEvents) &&
                    Array.isArray(parsed.quests) &&
                    Array.isArray(parsed.archivedQuests) &&
                    Array.isArray(parsed.questAllocations);
  const hasSettings = parsed.settings && typeof parsed.settings === 'object';
  const hasCosmetics = parsed.cosmeticsInventory && typeof parsed.cosmeticsInventory === 'object' &&
                       typeof parsed.cosmeticsInventory.auraShards === 'number' &&
                       Array.isArray(parsed.cosmeticsInventory.unlockedCosmeticIds);
  return Boolean(hasArrays && hasSettings && hasCosmetics);
}

/**
 * Valide l'intégrité absolue d'un document de stockage V3 (structure + invariants relationnels et quêtes).
 */
export function isStorageValidV3(parsed: any): parsed is StorageVersioned {
  if (!validateStorageStructure(parsed)) return false;
  const invariantCheck = validateStorageInvariants(parsed);
  return invariantCheck.isValid;
}

/**
 * Récupère le stockage valide ou déclenche la migration V2 -> V3, la quarantaine et la restauration.
 * GARANTIE : Si la quarantaine échoue, aucune réinitialisation destructive n'est effectuée.
 */
export function recoverOrGetInitialStorage(): StorageVersioned {
  if (typeof window === 'undefined' || !window.localStorage) {
    return createInitialStorage();
  }

  const raw = readRawStorageString();

  // 1. Si aucun stockage n'existe, tenter la migration V1
  if (raw === null) {
    try {
      const v1Str = localStorage.getItem('objectif2026') || localStorage.getItem('activities');
      if (v1Str) {
        let v1Data: any = {};
        try {
          const parsedV1 = JSON.parse(v1Str);
          v1Data = Array.isArray(parsedV1) ? { activities: parsedV1 } : parsedV1;
        } catch {
          v1Data = {};
        }
        const v2 = migrateV1ToV2(v1Data);
        const v3 = migrateV2ToV3(v2);
        if (isStorageValidV3(v3)) {
          localStorage.setItem(STORAGE_KEY, JSON.stringify(v3));
          backupValidStorage(v3);
          setLoadReport('initialized', ['V1_MIGRATED: données V1 migrées en V3']);
          return v3;
        }
      }
    } catch (e) {
      console.error('Migration V1 failed', e);
    }

    const initial = createInitialStorage();
    const initIssues: string[] = [];
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(initial));
      backupValidStorage(initial);
    } catch (e: any) {
      console.warn('Initial storage write failed', e);
      initIssues.push(`INITIAL_WRITE_FAILED: ${e?.message || 'écriture impossible'}`);
    }
    setLoadReport('initialized', initIssues);
    return initial;
  }

  // 2. Tenter de parser le JSON actuel
  let parsed: any;
  let isJsonCorrupted = false;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    isJsonCorrupted = true;
  }

  // 2.1 Si le stockage est en version 2 valide -> Migration V2 vers V3 propre et typée
  if (!isJsonCorrupted && validateV2StorageStructure(parsed)) {
    try {
      backupValidStorage(parsed); // Préserve la sauvegarde de l'état V2
      const v3 = migrateV2ToV3(parsed);
      if (isStorageValidV3(v3)) {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(v3));
        backupValidStorage(v3);
        console.warn('[STORAGE MIGRATION] Migration V2 -> V3 réussie avec succès');
        setLoadReport('migrated');
        return v3;
      }
    } catch (migErr) {
      console.error('[STORAGE MIGRATION] Échec de la migration V2 -> V3', migErr);
    }
  }

  // 2.2 Structure V3 lisible mais invariants violés -> MODE DÉGRADÉ (P0-05).
  // Les données du joueur sont affichées telles quelles. Rien n'est écrit : ni la clé
  // principale, ni le backup (qui reste le dernier état valide connu), ni de quarantaine.
  // Toute mutation sera refusée par la validation d'executeStorageMutation (lecture seule),
  // sauf un import de sauvegarde valide qui remplace l'ensemble par un état sain.
  if (!isJsonCorrupted && validateStorageStructure(parsed)) {
    const invariantCheck = validateStorageInvariants(parsed);
    if (!invariantCheck.isValid) {
      console.error('[STORAGE RESILIENCE] Invariants violés : chargement en mode dégradé (lecture seule)', invariantCheck.errors);
      setLoadReport('degraded', invariantCheck.errors);
      return parsed as StorageVersioned;
    }
  }

  // 3. Gestion de la corruption JSON ou de l'invalidité structurelle
  if (isJsonCorrupted || !isStorageValidV3(parsed)) {
    console.error('[STORAGE RESILIENCE] Données corrompues ou invalides détectées dans', STORAGE_KEY);

    // Étape 1 : Quarantaine obligatoire. Si elle échoue, on BLOQUE l'écrasement.
    let quarantineKey: string;
    try {
      quarantineKey = quarantineCorruptedStorage(raw);
    } catch (quarantineErr) {
      console.error('[STORAGE RESILIENCE] BLOQUAGE : Impossible de sécuriser les données en quarantaine', quarantineErr);
      throw new Error('CRITICAL_STORAGE_ERROR: Données corrompues mais impossibles à mettre en quarantaine. Écriture bloquée pour éviter toute perte.');
    }

    // Étape 2 : Tenter la restauration depuis le backup
    const backupRaw = localStorage.getItem(STORAGE_BACKUP_KEY);
    if (backupRaw) {
      try {
        const backupParsed = JSON.parse(backupRaw);
        if (isStorageValidV3(backupParsed)) {
          console.warn('[STORAGE RESILIENCE] Restauration réussie depuis le backup V3');
          localStorage.setItem(STORAGE_KEY, backupRaw);
          setLoadReport('restored_from_backup', [], quarantineKey);
          return ensureAuraLedger(backupParsed);
        } else if (validateV2StorageStructure(backupParsed)) {
          console.warn('[STORAGE RESILIENCE] Restauration réussie depuis le backup V2 avec migration');
          const v3FromBackup = migrateV2ToV3(backupParsed);
          if (isStorageValidV3(v3FromBackup)) {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(v3FromBackup));
            backupValidStorage(v3FromBackup);
            setLoadReport('restored_from_backup', ['BACKUP_V2_MIGRATED'], quarantineKey);
            return v3FromBackup;
          }
        }
      } catch (backupErr) {
        console.error('[STORAGE RESILIENCE] Backup également corrompu', backupErr);
      }
    }

    // Étape 3 : Si aucun backup valide n'est disponible, initialiser un stockage par défaut V3
    // (L'original est en sécurité dans la quarantaine)
    const safeInitial = createInitialStorage();
    const resetIssues: string[] = [];
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(safeInitial));
      backupValidStorage(safeInitial);
    } catch (writeErr: any) {
      // P0-05 : plus de catch vide. L'original reste en quarantaine ; l'échec est journalisé et
      // remonté dans le rapport de chargement (affiché au joueur).
      console.error('[STORAGE RESILIENCE] Écriture du stockage initial impossible après quarantaine', writeErr);
      resetIssues.push(`INITIAL_WRITE_FAILED: ${writeErr?.message || 'écriture impossible'}`);
    }
    setLoadReport('reset_after_quarantine', resetIssues, quarantineKey);
    return safeInitial;
  }

  // Stockage sain : mettre à jour le backup préventif
  backupValidStorage(parsed);
  setLoadReport('ok');
  // P1-07 : ouverture du registre ÉA pour les données antérieures (en mémoire ; persistée à la
  // prochaine écriture). Déterministe et sans effet sur le solde.
  return ensureAuraLedger(parsed as StorageVersioned);
}

/**
 * Interprète la valeur reçue d'un autre onglet (événement `storage`) sans jamais faire
 * confiance à son contenu (P0-05). Retourne un stockage V3 valide à afficher, ou null :
 * - V3 valide (structure + invariants) : accepté tel quel ;
 * - V2 valide (onglet resté sur une ancienne version) : migré en mémoire, accepté si valide ;
 * - JSON corrompu, structure incomplète ou invariants violés : ignoré (null), journalisé.
 * Aucune écriture : seul l'onglet qui a écrit reste responsable du disque.
 */
export function parseCrossTabStorage(newValue: string | null): StorageVersioned | null {
  if (!newValue) return null;
  let parsed: any;
  try {
    parsed = JSON.parse(newValue);
  } catch (err) {
    console.warn('[STORAGE SYNC] Valeur inter-onglets illisible ignorée', err);
    return null;
  }
  if (isStorageValidV3(parsed)) {
    return ensureAuraLedger(parsed);
  }
  if (validateV2StorageStructure(parsed)) {
    try {
      const migrated = migrateV2ToV3(parsed);
      if (isStorageValidV3(migrated)) return migrated;
    } catch (err) {
      console.warn('[STORAGE SYNC] Migration en mémoire impossible, valeur ignorée', err);
      return null;
    }
  }
  console.warn('[STORAGE SYNC] Valeur inter-onglets invalide ignorée (structure ou invariants)');
  return null;
}

/**
 * Exécute une mutation persistante centralisée avec exclusion mutuelle (Web Locks ou fallback).
 * Propage toute erreur à l'appelant et garantit qu'aucune mise à jour React n'intervient
 * si l'écriture LocalStorage échoue ou si le résultat est invalide.
 */
export async function executeStorageMutation<T>(
  mutationFn: (freshStorage: StorageVersioned) => { next: StorageVersioned; result: T },
  onStateUpdated: (next: StorageVersioned) => void
): Promise<{ success: boolean; result?: T; error?: string }> {
  const performMutation = (currentStorage: StorageVersioned): T => {
    const { next, result } = mutationFn(currentStorage);

    // 1. Validation préalable structurelle
    if (!validateStorageStructure(next)) {
      throw new Error('MUTATION_VALIDATION_FAILED: Le résultat ne respecte pas le schéma structurel StorageVersioned');
    }

    // 2. Validation préalable des invariants relationnels, quêtes et allocations
    const invariantCheck = validateStorageInvariants(next);
    if (!invariantCheck.isValid) {
      throw new Error(`MUTATION_INVARIANT_FAILED: Invariants violés : ${invariantCheck.errors.join(' ; ')}`);
    }

    // 3. Écriture synchrone
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    backupValidStorage(next);

    // 4. Mise à jour de l'état React STRICTEMENT après le succès sur disque
    onStateUpdated(next);

    return result;
  };

  // 1. Chemin sous Web Locks API (Exclusion mutuelle matérielle inter-onglets)
  if (typeof navigator !== 'undefined' && navigator.locks && navigator.locks.request) {
    try {
      const res = await navigator.locks.request('aura_storage_lock', async () => {
        const fresh = recoverOrGetInitialStorage();
        return performMutation(fresh);
      });
      return { success: true, result: res };
    } catch (e: any) {
      console.error('[STORAGE MUTATION ERROR - LOCKS]', e);
      return { success: false, error: e?.message || 'MUTATION_FAILED' };
    }
  }

  // 2. Chemin de repli sans Web Locks
  try {
    const fresh = recoverOrGetInitialStorage();
    const res = performMutation(fresh);
    return { success: true, result: res };
  } catch (e: any) {
    console.error('[STORAGE MUTATION ERROR - FALLBACK]', e);
    return { success: false, error: e?.message || 'MUTATION_FAILED' };
  }
}
