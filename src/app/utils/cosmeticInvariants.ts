import type { StorageVersioned } from '../storage/types';
import type { CosmeticSlot } from '../config/assets';

/**
 * Invariants de l'inventaire cosmétique (P1-08a). Module sans dépendance au moteur de stockage,
 * pour être appelé par validateStorageInvariants sans importation circulaire.
 */

export const COSMETIC_SLOTS: CosmeticSlot[] = ['avatarFrame', 'title', 'characterSkin', 'aura', 'artifact'];

/**
 * Erreurs d'invariants de l'inventaire cosmétique ([] si cohérent). Aucune donnée antérieure à P1-08
 * ne peut les violer : `equipped` y est vide et le registre ne contient aucun achat.
 * - un achat par objet ; tout objet acheté figure dans l'inventaire ;
 * - tout objet équipé est possédé (un id retiré du catalogue reste toléré).
 */
export function validateCosmeticsInventory(storage: StorageVersioned): string[] {
  const errors: string[] = [];
  const inventory = storage?.cosmeticsInventory;
  if (!inventory || typeof inventory !== 'object') return errors;
  const owned = new Set(Array.isArray(inventory.unlockedCosmeticIds) ? inventory.unlockedCosmeticIds : []);

  const purchased = new Set<string>();
  for (const e of storage.auraLedger || []) {
    if (!e || e.type !== 'shop_purchase') continue;
    if (purchased.has(e.sourceId)) errors.push(`Objet "${e.sourceId}" acheté plusieurs fois`);
    purchased.add(e.sourceId);
    if (!owned.has(e.sourceId)) errors.push(`Objet acheté "${e.sourceId}" absent de l'inventaire`);
  }

  const equipped = inventory.equipped && typeof inventory.equipped === 'object' ? inventory.equipped : {};
  for (const slot of COSMETIC_SLOTS) {
    const id = (equipped as Record<string, string | undefined>)[slot];
    if (id && !owned.has(id)) errors.push(`Objet équipé "${id}" (${slot}) non possédé`);
  }
  return errors;
}
