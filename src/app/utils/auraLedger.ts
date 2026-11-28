import type { StorageVersioned } from '../storage/types';
import type { AuraTransaction, AuraTransactionType } from '../types/quests';

/**
 * Registre des Éclats d'Aura (mission P1-07).
 *
 * Chaque mouvement d'ÉA est une écriture signée. Invariants (vérifiés quand le registre existe) :
 * - cosmeticsInventory.auraShards == somme des montants ;
 * - le solde courant n'est jamais négatif, écriture après écriture ;
 * - une quête ne crédite qu'une fois (sourceId unique pour 'quest_reward') ;
 * - signes cohérents : quest_reward > 0, shop_purchase < 0, migration_opening > 0.
 *
 * Compatibilité : le champ est optionnel sur le stockage V3. Les données antérieures reçoivent une
 * écriture d'ouverture égale au solde existant, à identifiant et date fixes (déterministe : deux
 * onglets produisent la même), sans modifier le solde ni changer la version du stockage.
 */

export const OPENING_ENTRY_ID = 'aura-ledger-opening';
/** Date fixe de l'écriture d'ouverture : le moment réel où le solde initial a été constitué est inconnu. */
export const OPENING_ENTRY_AT_UTC = '1970-01-01T00:00:00.000Z';

const TYPES: AuraTransactionType[] = ['quest_reward', 'shop_purchase', 'migration_opening'];

export function getAuraBalanceFromLedger(ledger: AuraTransaction[] | undefined): number {
  return (ledger || []).reduce((n, e) => n + (typeof e?.amount === 'number' ? e.amount : 0), 0);
}

/** Ouvre le registre s'il est absent. Idempotent ; ne modifie jamais un registre existant. */
export function ensureAuraLedger(storage: StorageVersioned): StorageVersioned {
  if (!storage || Array.isArray(storage.auraLedger)) return storage;
  const balance = storage.cosmeticsInventory?.auraShards ?? 0;
  storage.auraLedger = balance > 0
    ? [{ id: OPENING_ENTRY_ID, type: 'migration_opening', amount: balance, sourceId: 'opening', atUtc: OPENING_ENTRY_AT_UTC }]
    : [];
  return storage;
}

/** Ajoute une écriture et met le solde à jour dans la même opération. */
export function appendAuraTransaction(storage: StorageVersioned, entry: AuraTransaction): void {
  ensureAuraLedger(storage);
  if (!storage.cosmeticsInventory || typeof storage.cosmeticsInventory !== 'object') {
    storage.cosmeticsInventory = { auraShards: 0, unlockedCosmeticIds: [], equipped: {} };
  }
  storage.auraLedger!.push(entry);
  storage.cosmeticsInventory.auraShards = (storage.cosmeticsInventory.auraShards || 0) + entry.amount;
}

/** Erreurs d'invariants du registre ([] si le registre est absent ou cohérent). */
export function validateAuraLedger(storage: StorageVersioned): string[] {
  const errors: string[] = [];
  const ledger = storage?.auraLedger;
  if (ledger === undefined) return errors;
  if (!Array.isArray(ledger)) return ['auraLedger doit être un tableau'];

  const ids = new Set<string>();
  const rewardedQuests = new Set<string>();
  let running = 0;
  for (const e of ledger) {
    if (!e || typeof e !== 'object') { errors.push('Écriture du registre ÉA invalide'); continue; }
    if (!e.id || typeof e.id !== 'string') errors.push('Écriture du registre ÉA sans id');
    else if (ids.has(e.id)) errors.push(`Écriture du registre ÉA dupliquée : "${e.id}"`);
    else ids.add(e.id);
    if (!TYPES.includes(e.type)) errors.push(`Type d'écriture ÉA inconnu : "${e.type}"`);
    if (typeof e.amount !== 'number' || !Number.isFinite(e.amount) || !Number.isInteger(e.amount) || e.amount === 0) {
      errors.push(`Montant ÉA invalide pour "${e.id}" : ${e.amount}`);
    } else if ((e.type === 'shop_purchase') !== (e.amount < 0)) {
      errors.push(`Signe incohérent pour l'écriture ÉA "${e.id}" (${e.type}, ${e.amount})`);
    }
    if (!e.atUtc || isNaN(Date.parse(e.atUtc))) errors.push(`Date invalide pour l'écriture ÉA "${e.id}"`);
    if (e.type === 'quest_reward') {
      if (rewardedQuests.has(e.sourceId)) errors.push(`La quête "${e.sourceId}" a été créditée en ÉA plusieurs fois`);
      rewardedQuests.add(e.sourceId);
    }
    running += typeof e.amount === 'number' ? e.amount : 0;
    if (running < 0) errors.push(`Solde ÉA négatif après l'écriture "${e.id}" (${running})`);
  }

  const balance = storage.cosmeticsInventory?.auraShards ?? 0;
  if (balance !== running) {
    errors.push(`Solde ÉA (${balance}) différent de la somme du registre (${running})`);
  }
  return errors;
}
