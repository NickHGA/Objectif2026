import type { StorageVersioned } from '../storage/types';
import type { HunterRank } from '../components/system/SystemBadge';
import {
  COSMETIC_CATALOG,
  getCosmeticItem,
  getCosmeticPrice,
  type CosmeticItemMetadata,
  type CosmeticSlot,
} from '../config/assets';
import { appendAuraTransaction, ensureAuraLedger } from './auraLedger';
import { calculateHunterRank, calculateLevelInfo } from './auraUtils';
import { executeStorageMutation } from '../storage/storageTransaction';
import { COSMETIC_SLOTS, validateCosmeticsInventory } from './cosmeticInvariants';

export { COSMETIC_SLOTS, validateCosmeticsInventory };

/**
 * Boutique, inventaire et équipement cosmétiques (mission P1-08a, décision A5).
 *
 * - Achat : une seule mutation ; débit `shop_purchase` dans le registre des ÉA et ajout à
 *   `unlockedCosmeticIds`. Refus explicite (erreur à code) sinon : rien n'est écrit.
 * - Équipement : uniquement un objet possédé, dans l'emplacement de sa catégorie.
 * - Un objet retiré du catalogue reste toléré dans l'inventaire et retombe sur le visuel par défaut.
 * - Aucun effet sur l'XP, le niveau, le rang ou les quêtes.
 */

export const RANK_ORDER: HunterRank[] = ['E', 'D', 'C', 'B', 'A', 'S', 'LEGEND'];

export function isRankAtLeast(rank: HunterRank, required: HunterRank | undefined): boolean {
  if (!required) return true;
  return RANK_ORDER.indexOf(rank) >= RANK_ORDER.indexOf(required);
}

export function getPlayerRank(storage: StorageVersioned): HunterRank {
  return calculateHunterRank(calculateLevelInfo(storage?.xpEvents || []).level);
}

/** Identifiant déterministe de l'écriture d'achat : un objet ne s'achète qu'une fois. */
export function shopPurchaseEntryId(itemId: string): string {
  return `shop:${itemId}`;
}

function ensureInventory(storage: StorageVersioned) {
  if (!storage.cosmeticsInventory || typeof storage.cosmeticsInventory !== 'object') {
    storage.cosmeticsInventory = { auraShards: 0, unlockedCosmeticIds: [], equipped: {} };
  }
  if (!Array.isArray(storage.cosmeticsInventory.unlockedCosmeticIds)) {
    storage.cosmeticsInventory.unlockedCosmeticIds = [];
  }
  if (!storage.cosmeticsInventory.equipped || typeof storage.cosmeticsInventory.equipped !== 'object') {
    storage.cosmeticsInventory.equipped = {};
  }
  return storage.cosmeticsInventory;
}

export function isCosmeticOwned(storage: StorageVersioned, itemId: string): boolean {
  return Boolean(storage?.cosmeticsInventory?.unlockedCosmeticIds?.includes(itemId));
}

// ==========================================
// 1. ÉTAT D'UN OBJET EN BOUTIQUE
// ==========================================

export type ShopItemStatus = 'owned' | 'quest_exclusive' | 'locked_rank' | 'insufficient_funds' | 'purchasable';

export interface ShopItemState {
  item: CosmeticItemMetadata;
  status: ShopItemStatus;
  price: number | null;
  balance: number;
  /** ÉA manquants (0 si le solde suffit ou si l'objet n'est pas achetable). */
  missing: number;
}

export function getShopItemState(storage: StorageVersioned, item: CosmeticItemMetadata): ShopItemState {
  const price = getCosmeticPrice(item);
  const balance = storage?.cosmeticsInventory?.auraShards ?? 0;
  const missing = price !== null ? Math.max(0, price - balance) : 0;
  let status: ShopItemStatus;
  if (isCosmeticOwned(storage, item.id)) status = 'owned';
  else if (price === null) status = 'quest_exclusive';
  else if (!isRankAtLeast(getPlayerRank(storage), item.unlockedAtRank)) status = 'locked_rank';
  else if (balance < price) status = 'insufficient_funds';
  else status = 'purchasable';
  return { item, status, price, balance, missing };
}

export function listShopItems(storage: StorageVersioned): ShopItemState[] {
  return Object.values(COSMETIC_CATALOG).map(item => getShopItemState(storage, item));
}

// ==========================================
// 2. ACHAT
// ==========================================

export interface PurchaseCosmeticResult {
  updatedStorage: StorageVersioned;
  itemId: string;
  price: number;
  balanceAfter: number;
}

export function applyPurchaseCosmetic(
  storage: StorageVersioned,
  itemId: string,
  customAtUtc?: string
): PurchaseCosmeticResult {
  if (!storage || typeof storage !== 'object') {
    throw new Error('SHOP_INVALID_STORAGE: Stockage invalide ou non-objet');
  }
  const item = getCosmeticItem(itemId);
  if (!item) {
    throw new Error(`SHOP_UNKNOWN_ITEM: L'objet "${itemId}" n'existe pas dans le catalogue`);
  }
  const price = getCosmeticPrice(item);
  if (price === null) {
    throw new Error(`SHOP_QUEST_EXCLUSIVE: "${item.name}" s'obtient uniquement par une quête`);
  }
  if (isCosmeticOwned(storage, itemId)) {
    throw new Error(`SHOP_ALREADY_OWNED: "${item.name}" est déjà dans l'inventaire`);
  }
  const rank = getPlayerRank(storage);
  if (!isRankAtLeast(rank, item.unlockedAtRank)) {
    throw new Error(`SHOP_RANK_REQUIRED: "${item.name}" demande le rang ${item.unlockedAtRank} (rang actuel : ${rank})`);
  }
  const balance = storage.cosmeticsInventory?.auraShards ?? 0;
  if (balance < price) {
    throw new Error(`SHOP_INSUFFICIENT_FUNDS: "${item.name}" coûte ${price} ÉA, solde ${balance} ÉA`);
  }

  ensureAuraLedger(storage);
  const inventory = ensureInventory(storage);
  appendAuraTransaction(storage, {
    id: shopPurchaseEntryId(itemId),
    type: 'shop_purchase',
    amount: -price,
    sourceId: itemId,
    atUtc: customAtUtc || new Date().toISOString(),
  });
  inventory.unlockedCosmeticIds.push(itemId);

  return { updatedStorage: storage, itemId, price, balanceAfter: inventory.auraShards };
}

export async function purchaseCosmeticTransaction(
  itemId: string,
  onStateUpdated?: (next: StorageVersioned) => void,
  customAtUtc?: string
): Promise<{ success: boolean; result?: PurchaseCosmeticResult; error?: string }> {
  return executeStorageMutation(
    fresh => {
      const result = applyPurchaseCosmetic(fresh, itemId, customAtUtc);
      return { next: result.updatedStorage, result };
    },
    onStateUpdated || (() => {})
  );
}

// ==========================================
// 3. ÉQUIPEMENT
// ==========================================

export function applyEquipCosmetic(storage: StorageVersioned, itemId: string): StorageVersioned {
  if (!storage || typeof storage !== 'object') {
    throw new Error('EQUIP_INVALID_STORAGE: Stockage invalide ou non-objet');
  }
  const item = getCosmeticItem(itemId);
  if (!item) {
    throw new Error(`EQUIP_UNKNOWN_ITEM: L'objet "${itemId}" n'existe pas dans le catalogue`);
  }
  if (!isCosmeticOwned(storage, itemId)) {
    throw new Error(`EQUIP_NOT_OWNED: "${item.name}" n'est pas dans l'inventaire`);
  }
  ensureInventory(storage).equipped[item.slot] = itemId;
  return storage;
}

export function applyUnequipCosmetic(storage: StorageVersioned, slot: CosmeticSlot): StorageVersioned {
  if (!storage || typeof storage !== 'object') {
    throw new Error('EQUIP_INVALID_STORAGE: Stockage invalide ou non-objet');
  }
  if (!COSMETIC_SLOTS.includes(slot)) {
    throw new Error(`EQUIP_UNKNOWN_SLOT: Emplacement inconnu "${slot}"`);
  }
  delete ensureInventory(storage).equipped[slot];
  return storage;
}

export async function equipCosmeticTransaction(
  itemId: string,
  onStateUpdated?: (next: StorageVersioned) => void
): Promise<{ success: boolean; result?: string; error?: string }> {
  return executeStorageMutation(
    fresh => ({ next: applyEquipCosmetic(fresh, itemId), result: itemId }),
    onStateUpdated || (() => {})
  );
}

export async function unequipCosmeticTransaction(
  slot: CosmeticSlot,
  onStateUpdated?: (next: StorageVersioned) => void
): Promise<{ success: boolean; result?: CosmeticSlot; error?: string }> {
  return executeStorageMutation(
    fresh => ({ next: applyUnequipCosmetic(fresh, slot), result: slot }),
    onStateUpdated || (() => {})
  );
}

/**
 * Objet équipé dans un emplacement, ou undefined (visuel par défaut) si rien n'est équipé
 * ou si l'objet a été retiré du catalogue.
 */
export function getEquippedCosmetic(storage: StorageVersioned, slot: CosmeticSlot): CosmeticItemMetadata | undefined {
  const item = getCosmeticItem(storage?.cosmeticsInventory?.equipped?.[slot]);
  return item && item.slot === slot ? item : undefined;
}

// ==========================================
// 4. TEMPS D'ACQUISITION
// ==========================================

export const INCOME_WINDOW_DAYS = 14;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Revenu moyen en ÉA par jour, calculé sur les récompenses de quête des 14 derniers jours. */
export function getAverageDailyAuraIncome(storage: StorageVersioned, nowUtc: string = new Date().toISOString()): number {
  const now = Date.parse(nowUtc);
  const since = now - INCOME_WINDOW_DAYS * DAY_MS;
  const earned = (storage?.auraLedger || [])
    .filter(e => e && e.type === 'quest_reward')
    .filter(e => {
      const t = Date.parse(e.atUtc);
      return t > since && t <= now;
    })
    .reduce((n, e) => n + e.amount, 0);
  return earned / INCOME_WINDOW_DAYS;
}

/** Jours estimés pour réunir les ÉA manquants ; 0 si le solde suffit ; null sans revenu récent. */
export function estimateDaysToAfford(
  storage: StorageVersioned,
  price: number,
  nowUtc: string = new Date().toISOString()
): number | null {
  const balance = storage?.cosmeticsInventory?.auraShards ?? 0;
  const missing = price - balance;
  if (missing <= 0) return 0;
  const perDay = getAverageDailyAuraIncome(storage, nowUtc);
  if (perDay <= 0) return null;
  return Math.ceil(missing / perDay);
}
