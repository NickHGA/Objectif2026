import type { StorageVersioned } from './types';
import {
  STORAGE_KEY,
  STORAGE_QUARANTINE_PREFIX,
  isStorageValidV3,
  validateStorageStructure,
  validateV2StorageStructure,
} from './storageTransaction';
import { migrateV2ToV3 } from './migration';
import { validateStorageInvariants } from '../utils/questValidation';
import { ensureAuraLedger } from '../utils/auraLedger';

/**
 * Sauvegarde manuelle du joueur (P0-05) : export et import de fichier JSON.
 * Les données d'AURA ne vivent que dans le navigateur ; ce fichier est la seule copie
 * que le joueur peut conserver ailleurs.
 */

export const BACKUP_FORMAT = 'aura-backup';
export const BACKUP_FORMAT_VERSION = 1;
export const STORAGE_PREIMPORT_PREFIX = 'objectif2026-v2-preimport-';

export interface StorageExportFile {
  format: typeof BACKUP_FORMAT;
  formatVersion: number;
  exportedAtUtc: string;
  storageKey: string;
  /** Contenu du stockage s'il est du JSON lisible (même si ses invariants sont violés). */
  data?: unknown;
  /** Contenu brut, conservé tel quel quand il n'est pas du JSON lisible. */
  rawData?: string;
}

export interface StorageImportSummary {
  version: number;
  habits: number;
  habitLogs: number;
  tasks: number;
  projects: number;
  journalEntries: number;
  xpEvents: number;
  totalXp: number;
  quests: number;
  archivedQuests: number;
  auraShards: number;
}

export type StorageImportResult =
  | { ok: true; storage: StorageVersioned; summary: StorageImportSummary; migratedFromV2: boolean }
  | { ok: false; error: string };

/**
 * Construit le fichier d'export à partir du contenu brut de la clé principale.
 * Le contenu est exporté tel quel, y compris en mode dégradé : on ne « répare » rien à l'export.
 */
export function buildStorageExport(raw: string | null, nowUtc: string = new Date().toISOString()): string {
  const file: StorageExportFile = {
    format: BACKUP_FORMAT,
    formatVersion: BACKUP_FORMAT_VERSION,
    exportedAtUtc: nowUtc,
    storageKey: STORAGE_KEY,
  };
  if (raw !== null) {
    try {
      file.data = JSON.parse(raw);
    } catch {
      // Contenu illisible : conservé intégralement en texte brut, pour ne rien perdre.
      file.rawData = raw;
    }
  }
  return JSON.stringify(file, null, 2);
}

/** Nom de fichier proposé au téléchargement : aura-sauvegarde-AAAA-MM-JJ-HHMM.json (heure locale). */
export function buildExportFileName(now: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `aura-sauvegarde-${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}.json`;
}

export function summarizeStorage(s: StorageVersioned): StorageImportSummary {
  return {
    version: s.version,
    habits: s.habits?.length ?? 0,
    habitLogs: s.habitLogs?.length ?? 0,
    tasks: s.tasks?.length ?? 0,
    projects: s.projects?.length ?? 0,
    journalEntries: s.journalEntries?.length ?? 0,
    xpEvents: s.xpEvents?.length ?? 0,
    totalXp: (s.xpEvents || []).reduce((sum, ev) => sum + (typeof ev?.value === 'number' ? ev.value : 0), 0),
    quests: s.quests?.length ?? 0,
    archivedQuests: s.archivedQuests?.length ?? 0,
    auraShards: s.cosmeticsInventory?.auraShards ?? 0,
  };
}

/**
 * Lit et valide un fichier d'import. N'écrit rien.
 * Accepte un fichier d'export AURA ou un stockage brut ; V2 est migré en V3.
 * Le résultat doit passer la validation complète (structure + invariants), comme toute écriture.
 */
export function parseStorageImport(text: string): StorageImportResult {
  if (typeof text !== 'string' || text.trim() === '') {
    return { ok: false, error: 'IMPORT_EMPTY: fichier vide' };
  }

  let parsed: any;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { ok: false, error: 'IMPORT_NOT_JSON: le fichier n\'est pas un JSON lisible' };
  }

  let candidate: any = parsed;
  if (parsed && typeof parsed === 'object' && parsed.format === BACKUP_FORMAT) {
    if (parsed.data === undefined) {
      return { ok: false, error: 'IMPORT_NO_DATA: la sauvegarde ne contient pas de données lisibles' };
    }
    candidate = parsed.data;
  }

  if (candidate && typeof candidate === 'object' && candidate.version === 3) {
    if (!validateStorageStructure(candidate)) {
      return { ok: false, error: 'IMPORT_INVALID_STRUCTURE: structure V3 incomplète' };
    }
    const inv = validateStorageInvariants(candidate);
    if (!inv.isValid) {
      return { ok: false, error: `IMPORT_INVALID_DATA: ${inv.errors.slice(0, 3).join(' ; ')}` };
    }
    ensureAuraLedger(candidate);
    return { ok: true, storage: candidate, summary: summarizeStorage(candidate), migratedFromV2: false };
  }

  if (validateV2StorageStructure(candidate)) {
    let migrated: StorageVersioned;
    try {
      migrated = migrateV2ToV3(candidate);
    } catch (err: any) {
      return { ok: false, error: `IMPORT_MIGRATION_FAILED: ${err?.message || 'migration impossible'}` };
    }
    if (!isStorageValidV3(migrated)) {
      return { ok: false, error: 'IMPORT_MIGRATION_FAILED: données V2 non valides après migration' };
    }
    return { ok: true, storage: migrated, summary: summarizeStorage(migrated), migratedFromV2: true };
  }

  return { ok: false, error: 'IMPORT_UNSUPPORTED: format ou version de sauvegarde non reconnu' };
}

/**
 * Copie le contenu courant de la clé principale sous une clé pré-import horodatée,
 * AVANT tout remplacement par un import. Lève IMPORT_BACKUP_FAILED si la copie est impossible :
 * dans ce cas l'import ne doit pas avoir lieu.
 * Retourne la clé utilisée (ou '' s'il n'y avait rien à copier).
 */
export function savePreImportCopy(nowUtc: string = new Date().toISOString()): string {
  const current = localStorage.getItem(STORAGE_KEY);
  if (current === null) return '';
  const base = `${STORAGE_PREIMPORT_PREFIX}${Date.parse(nowUtc) || Date.now()}`;
  let key = base;
  let counter = 0;
  while (localStorage.getItem(key) !== null) {
    counter++;
    key = `${base}_${counter}`;
  }
  try {
    localStorage.setItem(key, current);
  } catch (err: any) {
    throw new Error(`IMPORT_BACKUP_FAILED: copie de sécurité impossible avant import (${err?.message || 'quota'})`);
  }
  return key;
}

export interface StoredCopyInfo {
  key: string;
  sizeChars: number;
}

function listKeysWithPrefix(prefix: string): StoredCopyInfo[] {
  const result: StoredCopyInfo[] = [];
  if (typeof localStorage === 'undefined') return result;
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (key && key.startsWith(prefix)) {
      result.push({ key, sizeChars: (localStorage.getItem(key) || '').length });
    }
  }
  return result.sort((a, b) => a.key.localeCompare(b.key));
}

/** Copies mises en quarantaine (données illisibles mises de côté). Jamais purgées automatiquement. */
export function listQuarantinedStorage(): StoredCopyInfo[] {
  return listKeysWithPrefix(STORAGE_QUARANTINE_PREFIX);
}

/** Copies conservées avant chaque import. Jamais purgées automatiquement. */
export function listPreImportCopies(): StoredCopyInfo[] {
  return listKeysWithPrefix(STORAGE_PREIMPORT_PREFIX);
}
