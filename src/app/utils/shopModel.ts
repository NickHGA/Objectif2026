import type { StorageVersioned } from '../storage/types';
import type { HunterRank } from '../components/system/SystemBadge';
import {
  COSMETIC_CATALOG,
  getCosmeticItem,
  type AssetRarity,
  type CosmeticCategory,
  type CosmeticItemMetadata,
  type CosmeticSlot,
} from '../config/assets';
import {
  COSMETIC_SLOTS,
  estimateDaysToAfford,
  getEquippedCosmetic,
  getPlayerRank,
  getShopItemState,
  type ShopItemStatus,
} from './cosmeticShop';

/**
 * Modèle d'affichage de la Boutique et de l'Inventaire (mission P1-08d).
 * Pur : toutes les données montrées au joueur sont calculées ici (testé) ; le composant
 * CosmeticShop ne fait qu'afficher et relayer les actions vers utils/cosmeticShop.ts.
 */

export const CATEGORY_ORDER: CosmeticCategory[] = ['frames', 'titles', 'skins', 'auras', 'artifacts'];

export const CATEGORY_LABEL: Record<CosmeticCategory, string> = {
  frames: 'Cadres',
  titles: 'Titres',
  skins: 'Skins',
  auras: 'Auras',
  artifacts: 'Artefacts',
};

export const SLOT_LABEL: Record<CosmeticSlot, string> = {
  avatarFrame: 'Cadre',
  title: 'Titre',
  characterSkin: 'Skin',
  aura: 'Aura',
  artifact: 'Artefact',
};

export const RARITY_LABEL: Record<AssetRarity, string> = {
  common: 'Commun',
  rare: 'Rare',
  epic: 'Épique',
  legendary: 'Légendaire',
};

const RARITY_ORDER: AssetRarity[] = ['common', 'rare', 'epic', 'legendary'];

export type ShopFilter = 'all' | CosmeticCategory;

export interface ShopCardView {
  id: string;
  item: CosmeticItemMetadata;
  status: ShopItemStatus;
  equipped: boolean;
  price: number | null;
  /** ÉA manquants (0 si le solde suffit ou si l'objet n'est pas achetable). */
  missing: number;
  /** Jours estimés pour réunir les ÉA manquants ; null sans revenu récent ou hors objet. */
  daysToAfford: number | null;
  rarityLabel: string;
  slotLabel: string;
  /** Libellé court de l'état (carte de la grille). */
  statusLabel: string;
  /** Explication complète de l'état (panneau de détail). */
  statusDetail: string;
  canPurchase: boolean;
}

export interface InventorySlotView {
  slot: CosmeticSlot;
  slotLabel: string;
  /** Objet équipé, ou undefined (visuel par défaut, y compris objet retiré du catalogue). */
  equipped?: CosmeticItemMetadata;
  /** Objets possédés pour cet emplacement, présents au catalogue. */
  owned: ShopCardView[];
}

export interface ShopModel {
  balance: number;
  rank: HunterRank;
  cards: ShopCardView[];
  ownedCount: number;
  inventory: InventorySlotView[];
  /** Ids possédés absents du catalogue (objets retirés) : conservés, simplement non affichés. */
  unknownOwnedIds: string[];
}

function describeStatus(
  status: ShopItemStatus,
  item: CosmeticItemMetadata,
  price: number | null,
  missing: number,
  days: number | null,
  equipped: boolean
): { statusLabel: string; statusDetail: string } {
  switch (status) {
    case 'owned':
      return equipped
        ? { statusLabel: 'Équipé', statusDetail: 'Dans ton inventaire et équipé.' }
        : { statusLabel: 'Possédé', statusDetail: 'Dans ton inventaire. Tu peux l\'équiper.' };
    case 'quest_exclusive':
      return {
        statusLabel: 'Exclusif quête',
        statusDetail: `Objet légendaire : il ne s'achète pas, il s'obtient par une quête à partir du rang ${item.unlockedAtRank}.`,
      };
    case 'locked_rank':
      return {
        statusLabel: `Rang ${item.unlockedAtRank} requis`,
        statusDetail: `Atteins le rang ${item.unlockedAtRank} pour pouvoir l'acheter.`,
      };
    case 'insufficient_funds': {
      const eta =
        days === null
          ? 'Réclame des quêtes pour gagner des éclats.'
          : `Environ ${days} jour${days > 1 ? 's' : ''} au rythme de tes 14 derniers jours.`;
      return { statusLabel: `Il manque ${missing} ÉA`, statusDetail: `Il te manque ${missing} ÉA. ${eta}` };
    }
    case 'purchasable':
    default:
      return { statusLabel: `${price} ÉA`, statusDetail: `Disponible pour ${price} ÉA.` };
  }
}

export function buildShopCard(storage: StorageVersioned, item: CosmeticItemMetadata, nowUtc: string): ShopCardView {
  const state = getShopItemState(storage, item);
  const equipped = storage?.cosmeticsInventory?.equipped?.[item.slot] === item.id && state.status === 'owned';
  const daysToAfford =
    state.status === 'insufficient_funds' && state.price !== null
      ? estimateDaysToAfford(storage, state.price, nowUtc)
      : null;
  return {
    id: item.id,
    item,
    status: state.status,
    equipped,
    price: state.price,
    missing: state.missing,
    daysToAfford,
    rarityLabel: RARITY_LABEL[item.rarity],
    slotLabel: SLOT_LABEL[item.slot],
    ...describeStatus(state.status, item, state.price, state.missing, daysToAfford, equipped),
    canPurchase: state.status === 'purchasable',
  };
}

export function buildShopModel(storage: StorageVersioned, nowUtc: string = new Date().toISOString()): ShopModel {
  const cards = Object.values(COSMETIC_CATALOG)
    .map(item => buildShopCard(storage, item, nowUtc))
    .sort(
      (a, b) =>
        CATEGORY_ORDER.indexOf(a.item.category) - CATEGORY_ORDER.indexOf(b.item.category) ||
        RARITY_ORDER.indexOf(a.item.rarity) - RARITY_ORDER.indexOf(b.item.rarity)
    );
  const ownedIds: string[] = Array.isArray(storage?.cosmeticsInventory?.unlockedCosmeticIds)
    ? storage.cosmeticsInventory.unlockedCosmeticIds
    : [];
  const owned = cards.filter(c => c.status === 'owned');
  return {
    balance: storage?.cosmeticsInventory?.auraShards ?? 0,
    rank: getPlayerRank(storage),
    cards,
    ownedCount: owned.length,
    inventory: COSMETIC_SLOTS.map(slot => ({
      slot,
      slotLabel: SLOT_LABEL[slot],
      equipped: getEquippedCosmetic(storage, slot),
      owned: owned.filter(c => c.item.slot === slot),
    })),
    unknownOwnedIds: ownedIds.filter(id => !getCosmeticItem(id)),
  };
}

/**
 * Équipement affiché sur le profil du chasseur (P1-08e) : un emplacement par slot, dans l'ordre
 * de COSMETIC_SLOTS ; un objet absent ou retiré du catalogue laisse l'emplacement au visuel par défaut.
 */
export interface EquippedProfileSlot {
  slot: CosmeticSlot;
  slotLabel: string;
  item?: CosmeticItemMetadata;
}

export interface EquippedProfileView {
  slots: EquippedProfileSlot[];
  bySlot: Partial<Record<CosmeticSlot, CosmeticItemMetadata>>;
  equippedCount: number;
}

export function buildEquippedProfileView(storage: StorageVersioned): EquippedProfileView {
  const slots = COSMETIC_SLOTS.map(slot => ({ slot, slotLabel: SLOT_LABEL[slot], item: getEquippedCosmetic(storage, slot) }));
  const bySlot: Partial<Record<CosmeticSlot, CosmeticItemMetadata>> = {};
  for (const s of slots) if (s.item) bySlot[s.slot] = s.item;
  return { slots, bySlot, equippedCount: Object.keys(bySlot).length };
}

export function filterShopCards(cards: ShopCardView[], filter: ShopFilter): ShopCardView[] {
  return filter === 'all' ? cards : cards.filter(c => c.item.category === filter);
}
