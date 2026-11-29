import { HunterRank } from '../components/system/SystemBadge';

/**
 * === AURA SYSTEM ASSETS REGISTRY ===
 * Registre centralisé et typé pour les ressources graphiques et sonores d'AURA V3.
 * Évite la dispersion des chemins codés en dur et fournit un système de repli (fallback).
 */

export type AssetCategory =
  | 'avatars'
  | 'frames'
  | 'auras'
  | 'titles'
  | 'badges'
  | 'backgrounds'
  | 'effects'
  | 'sounds'
  | 'skins'
  | 'artifacts';

export type AssetRarity = 'common' | 'rare' | 'epic' | 'legendary';

export interface BaseAssetMetadata {
  id: string;
  name: string;
  category: AssetCategory;
  path: string;
  fallbackPath: string;
  rarity: AssetRarity;
  description?: string;
  unlockedAtRank?: HunterRank;
}

/* ==========================================================================
   OBJETS COSMÉTIQUES DE LA BOUTIQUE (P1-08, décision A5)
   Un objet cosmétique est un asset du registre enrichi d'un modèle 3D (GLB), d'un emplacement
   d'équipement et de sa provenance. Aucun objet n'a d'effet sur l'XP, le niveau, le rang ou les quêtes.
   ========================================================================== */

/** Emplacements d'équipement. `themeSkin` (skin d'interface) reste hors boutique (P1-09). */
export type CosmeticSlot = 'avatarFrame' | 'title' | 'characterSkin' | 'aura' | 'artifact';

export type CosmeticCategory = 'frames' | 'titles' | 'skins' | 'auras' | 'artifacts';

/** Provenance vérifiable : licence CC0 uniquement (arbitrage A5 du 2026-11-29) ou œuvre du projet. */
export interface CosmeticSource {
  kind: 'external' | 'generated';
  origin: string;
  author: string;
  licence: 'CC0-1.0' | 'project-original';
  url?: string;
}

export interface CosmeticItemMetadata extends BaseAssetMetadata {
  category: CosmeticCategory;
  slot: CosmeticSlot;
  /** Modèle 3D GLB servi depuis public/ (path reprend la même valeur). */
  modelPath: string;
  source: CosmeticSource;
}

/** Prix en Éclats d'Aura par rareté ; null = exclusif aux quêtes (jamais achetable). */
export const COSMETIC_PRICE_BY_RARITY: Record<AssetRarity, number | null> = {
  common: 30,
  rare: 80,
  epic: 180,
  legendary: null,
};

const quaternius = (polyPizzaId: string): CosmeticSource => ({
  kind: 'external',
  origin: 'Quaternius via Poly Pizza',
  author: 'Quaternius',
  licence: 'CC0-1.0',
  url: `https://poly.pizza/m/${polyPizzaId}`,
});

const GENERATED: CosmeticSource = {
  kind: 'generated',
  origin: 'AURA (généré par script)',
  author: 'Projet AURA',
  licence: 'project-original',
};

function cosmetic(
  item: Omit<CosmeticItemMetadata, 'path' | 'modelPath'> & { file: string }
): CosmeticItemMetadata {
  const { file, ...rest } = item;
  const modelPath = `/assets/cosmetics/${item.category}/${file}`;
  return { ...rest, path: modelPath, modelPath };
}

export interface SoundAssetMetadata extends BaseAssetMetadata {
  category: 'sounds';
  volume?: number;
  synthFallbackType?: 'chime' | 'levelup' | 'click' | 'alert';
}

/* ==========================================================================
   REGISTRE DES AVATARS (Solo Leveling / Dark Fantasy)
   ========================================================================== */
export const AVATAR_REGISTRY: Record<string, BaseAssetMetadata> = {
  'avatar-shadow-monarch': {
    id: 'avatar-shadow-monarch',
    name: 'Monarque des Ombres',
    category: 'avatars',
    path: '/assets/avatars/shadow/avatar-shadow-monarch.webp',
    fallbackPath: 'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" fill="%2300E5FF"><circle cx="50" cy="50" r="45" fill="%230D1020" stroke="%2300E5FF" stroke-width="2"/><path d="M50 30a15 15 0 1 0 0 30 15 15 0 0 0 0-30zm-25 45c0-12 11-20 25-20s25 8 25 20z" fill="%2300E5FF" opacity="0.8"/></svg>',
    rarity: 'legendary',
    unlockedAtRank: 'LEGEND',
    description: "Silhouette d'ombre transcendée aux yeux incandescents cyan.",
  },
  'avatar-shadow-soldier': {
    id: 'avatar-shadow-soldier',
    name: "Soldat de l'Ombre",
    category: 'avatars',
    path: '/assets/avatars/shadow/avatar-shadow-soldier.webp',
    fallbackPath: 'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" fill="%23A855F7"><circle cx="50" cy="50" r="45" fill="%230D1020" stroke="%23A855F7" stroke-width="2"/><path d="M50 30a15 15 0 1 0 0 30 15 15 0 0 0 0-30zm-25 45c0-12 11-20 25-20s25 8 25 20z" fill="%23A855F7" opacity="0.8"/></svg>',
    rarity: 'epic',
    unlockedAtRank: 'A',
    description: "Fantassin spectral imprégné d'énergie mystique violette.",
  },
  'avatar-hunter-novice': {
    id: 'avatar-hunter-novice',
    name: 'Chasseur Éveillé',
    category: 'avatars',
    path: '/assets/avatars/hunter/avatar-hunter-novice.webp',
    fallbackPath: 'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" fill="%2338BDF8"><circle cx="50" cy="50" r="45" fill="%230D1020" stroke="%2338BDF8" stroke-width="2"/><path d="M50 30a15 15 0 1 0 0 30 15 15 0 0 0 0-30zm-25 45c0-12 11-20 25-20s25 8 25 20z" fill="%2338BDF8" opacity="0.8"/></svg>',
    rarity: 'common',
    unlockedAtRank: 'E',
    description: 'Chasseur débutant venant de franchir la première porte.',
  },
  'avatar-arcane-sage': {
    id: 'avatar-arcane-sage',
    name: 'Initié des Runes',
    category: 'avatars',
    path: '/assets/avatars/arcane/avatar-arcane-sage.webp',
    fallbackPath: 'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" fill="%23F5C451"><circle cx="50" cy="50" r="45" fill="%230D1020" stroke="%23F5C451" stroke-width="2"/><path d="M50 30a15 15 0 1 0 0 30 15 15 0 0 0 0-30zm-25 45c0-12 11-20 25-20s25 8 25 20z" fill="%23F5C451" opacity="0.8"/></svg>',
    rarity: 'rare',
    unlockedAtRank: 'B',
    description: 'Maître de la discipline et des savoirs anciens.',
  },
};

/* ==========================================================================
   CATALOGUE COSMÉTIQUE (P1-08, décision A5) — 20 objets, 5 catégories.
   Par catégorie : 1 commun, 1 rare, 1 épique (achetables) et 1 légendaire (exclusif aux quêtes).
   Rang requis à l'achat (A5, 2026-11-29) : commun E, rare C, épique B. Légendaires : un palier de rang
   distinct par catégorie (artefact C, aura B, skin A, titre S, cadre LEGEND), obtenus par accomplissement.
   fallbackPath = rendu 2D de secours (classes Tailwind) si le modèle 3D ne peut pas être affiché.
   Les ids des trois cadres antérieurs à P1-08 sont conservés.
   ========================================================================== */
export const FRAME_REGISTRY: Record<string, CosmeticItemMetadata> = {
  'frame-iron-rune': cosmetic({
    id: 'frame-iron-rune',
    name: 'Cadre de Fer Runique',
    category: 'frames',
    slot: 'avatarFrame',
    file: 'frame-iron-rune.glb',
    fallbackPath: 'border-2 border-[#94A3B8] shadow-[0_0_8px_rgba(148,163,184,0.35)]',
    rarity: 'common',
    unlockedAtRank: 'E',
    description: 'Anneau de fer forgé gravé des premières runes du Système.',
    source: GENERATED,
  }),
  'frame-neon-cyan': cosmetic({
    id: 'frame-neon-cyan',
    name: 'Cadre Néon Impérial',
    category: 'frames',
    slot: 'avatarFrame',
    file: 'frame-neon-cyan.glb',
    fallbackPath: 'border-2 border-[#00E5FF] shadow-[0_0_12px_rgba(0,229,255,0.4)]',
    rarity: 'rare',
    unlockedAtRank: 'C',
    description: 'Bordure holographique cyan étincelante.',
    source: GENERATED,
  }),
  'frame-void-purple': cosmetic({
    id: 'frame-void-purple',
    name: 'Cadre Abyssal Violet',
    category: 'frames',
    slot: 'avatarFrame',
    file: 'frame-void-purple.glb',
    fallbackPath: 'border-2 border-[#A855F7] shadow-[0_0_14px_rgba(168,85,247,0.4)]',
    rarity: 'epic',
    unlockedAtRank: 'B',
    description: "Énergie du néant encerclant l'avatar.",
    source: GENERATED,
  }),
  'frame-gold-legend': cosmetic({
    id: 'frame-gold-legend',
    name: 'Cadre du Monarque Doré',
    category: 'frames',
    slot: 'avatarFrame',
    file: 'frame-gold-legend.glb',
    fallbackPath: 'border-2 border-[#F5C451] shadow-[0_0_18px_rgba(245,196,81,0.5)]',
    rarity: 'legendary',
    unlockedAtRank: 'LEGEND',
    description: 'Distinction absolue pour les maîtres de la discipline.',
    source: GENERATED,
  }),
};

/** Titres : rendu typographique dans l'interface, emblème 3D dans l'aperçu. */
export const TITLE_REGISTRY: Record<string, CosmeticItemMetadata> = {
  'title-awakened': cosmetic({
    id: 'title-awakened',
    name: "L'Éveillé",
    category: 'titles',
    slot: 'title',
    file: 'title-awakened.glb',
    fallbackPath: 'text-[#94A3B8]',
    rarity: 'common',
    unlockedAtRank: 'E',
    description: 'Bouclier de recrue : le premier pas hors de la porte.',
    source: quaternius('srN1KGAO7f'),
  }),
  'title-gate-breaker': cosmetic({
    id: 'title-gate-breaker',
    name: 'Briseur de Portails',
    category: 'titles',
    slot: 'title',
    file: 'title-gate-breaker.glb',
    fallbackPath: 'text-[#38BDF8]',
    rarity: 'rare',
    unlockedAtRank: 'C',
    description: 'Parchemin scellé remis à ceux qui ont franchi les portails.',
    source: quaternius('MWGB9nxMIc'),
  }),
  'title-shadow-guardian': cosmetic({
    id: 'title-shadow-guardian',
    name: "Gardien de l'Ombre",
    category: 'titles',
    slot: 'title',
    file: 'title-shadow-guardian.glb',
    fallbackPath: 'text-[#A855F7]',
    rarity: 'epic',
    unlockedAtRank: 'B',
    description: 'Écu celtique doré des protecteurs du domaine des ombres.',
    source: quaternius('neNWPt8WAx'),
  }),
  'title-aura-sovereign': cosmetic({
    id: 'title-aura-sovereign',
    name: "Souverain de l'Aura",
    category: 'titles',
    slot: 'title',
    file: 'title-aura-sovereign.glb',
    fallbackPath: 'text-[#F5C451]',
    rarity: 'legendary',
    unlockedAtRank: 'S',
    description: 'Couronne réservée aux chasseurs de rang S.',
    source: quaternius('i0PZVuVlYv'),
  }),
};

/** Skins de personnage (modèles complets). */
export const SKIN_REGISTRY: Record<string, CosmeticItemMetadata> = {
  'skin-awakened-adventurer': cosmetic({
    id: 'skin-awakened-adventurer',
    name: 'Aventurier Éveillé',
    category: 'skins',
    slot: 'characterSkin',
    file: 'skin-awakened-adventurer.glb',
    fallbackPath: 'ring-2 ring-[#94A3B8]',
    rarity: 'common',
    unlockedAtRank: 'E',
    description: "Tenue de route du chasseur qui vient de s'éveiller.",
    source: quaternius('5EGWBMpuXq'),
  }),
  'skin-hooded-ranger': cosmetic({
    id: 'skin-hooded-ranger',
    name: 'Rôdeuse Encapuchonnée',
    category: 'skins',
    slot: 'characterSkin',
    file: 'skin-hooded-ranger.glb',
    fallbackPath: 'ring-2 ring-[#38BDF8]',
    rarity: 'rare',
    unlockedAtRank: 'C',
    description: 'Cape et capuche des éclaireuses de donjon.',
    source: quaternius('y9KWOVG21R'),
  }),
  'skin-fallen-king': cosmetic({
    id: 'skin-fallen-king',
    name: 'Roi Déchu',
    category: 'skins',
    slot: 'characterSkin',
    file: 'skin-fallen-king.glb',
    fallbackPath: 'ring-2 ring-[#A855F7]',
    rarity: 'epic',
    unlockedAtRank: 'B',
    description: "Souverain d'un royaume tombé, couronne et cape encore portées.",
    source: quaternius('I1gTjmuK2m'),
  }),
  'skin-shadow-assassin': cosmetic({
    id: 'skin-shadow-assassin',
    name: 'Assassin des Ombres',
    category: 'skins',
    slot: 'characterSkin',
    file: 'skin-shadow-assassin.glb',
    fallbackPath: 'ring-2 ring-[#F5C451]',
    rarity: 'legendary',
    unlockedAtRank: 'A',
    description: 'Ninja au katana, silhouette furtive née des ombres du Monarque.',
    source: quaternius('xGYmeDpfTu'),
  }),
};

/** Auras : effets 3D originaux autour du personnage. */
export const AURA_REGISTRY: Record<string, CosmeticItemMetadata> = {
  'aura-ember': cosmetic({
    id: 'aura-ember',
    name: 'Braises Éveillées',
    category: 'auras',
    slot: 'aura',
    file: 'aura-ember.glb',
    fallbackPath: 'shadow-[0_0_16px_rgba(251,146,60,0.45)]',
    rarity: 'common',
    unlockedAtRank: 'E',
    description: 'Quelques braises orangées qui tournoient autour du chasseur.',
    source: GENERATED,
  }),
  'aura-arcane-frost': cosmetic({
    id: 'aura-arcane-frost',
    name: 'Givre Arcanique',
    category: 'auras',
    slot: 'aura',
    file: 'aura-arcane-frost.glb',
    fallbackPath: 'shadow-[0_0_18px_rgba(56,189,248,0.5)]',
    rarity: 'rare',
    unlockedAtRank: 'C',
    description: 'Éclats de glace runique en orbite lente.',
    source: GENERATED,
  }),
  'aura-violet-void': cosmetic({
    id: 'aura-violet-void',
    name: 'Néant Violet',
    category: 'auras',
    slot: 'aura',
    file: 'aura-violet-void.glb',
    fallbackPath: 'shadow-[0_0_20px_rgba(168,85,247,0.55)]',
    rarity: 'epic',
    unlockedAtRank: 'B',
    description: "Anneaux d'énergie abyssale qui pulsent au rythme du cœur.",
    source: GENERATED,
  }),
  'aura-monarch': cosmetic({
    id: 'aura-monarch',
    name: 'Aura du Monarque',
    category: 'auras',
    slot: 'aura',
    file: 'aura-monarch.glb',
    fallbackPath: 'shadow-[0_0_24px_rgba(245,196,81,0.6)]',
    rarity: 'legendary',
    unlockedAtRank: 'B',
    description: 'Couronne de flammes dorées et cyan, signe du Monarque.',
    source: GENERATED,
  }),
};

/** Artefacts : objets tenus ou exposés à côté du personnage. */
export const ARTIFACT_REGISTRY: Record<string, CosmeticItemMetadata> = {
  'artifact-mana-vial': cosmetic({
    id: 'artifact-mana-vial',
    name: 'Fiole de Mana',
    category: 'artifacts',
    slot: 'artifact',
    file: 'artifact-mana-vial.glb',
    fallbackPath: 'ring-2 ring-[#94A3B8]',
    rarity: 'common',
    unlockedAtRank: 'E',
    description: "Fiole scellée d'essence bleutée, compagne des longues sessions.",
    source: quaternius('WJxYta4Z96'),
  }),
  'artifact-forbidden-grimoire': cosmetic({
    id: 'artifact-forbidden-grimoire',
    name: 'Grimoire Interdit',
    category: 'artifacts',
    slot: 'artifact',
    file: 'artifact-forbidden-grimoire.glb',
    fallbackPath: 'ring-2 ring-[#38BDF8]',
    rarity: 'rare',
    unlockedAtRank: 'C',
    description: 'Livre vivant aux pages chuchotantes.',
    source: quaternius('8b1pEj17PF'),
  }),
  'artifact-aura-crystal': cosmetic({
    id: 'artifact-aura-crystal',
    name: "Cristal d'Aura",
    category: 'artifacts',
    slot: 'artifact',
    file: 'artifact-aura-crystal.glb',
    fallbackPath: 'ring-2 ring-[#A855F7]',
    rarity: 'epic',
    unlockedAtRank: 'B',
    description: "Minerai brut chargé de l'énergie des portails.",
    source: quaternius('STixpWYaTd'),
  }),
  'artifact-shadow-claymore': cosmetic({
    id: 'artifact-shadow-claymore',
    name: "Claymore de l'Ombre",
    category: 'artifacts',
    slot: 'artifact',
    file: 'artifact-shadow-claymore.glb',
    fallbackPath: 'ring-2 ring-[#F5C451]',
    rarity: 'legendary',
    unlockedAtRank: 'C',
    description: 'Lame à deux mains forgée dans le premier donjon franchi.',
    source: quaternius('BBhN1O6TOL'),
  }),
};

/** Index unique de la boutique : assemble les registres ci-dessus, sans en créer un concurrent. */
export const COSMETIC_CATALOG: Record<string, CosmeticItemMetadata> = {
  ...FRAME_REGISTRY,
  ...TITLE_REGISTRY,
  ...SKIN_REGISTRY,
  ...AURA_REGISTRY,
  ...ARTIFACT_REGISTRY,
};

export function getCosmeticItem(id: string | undefined | null): CosmeticItemMetadata | undefined {
  if (!id) return undefined;
  return Object.prototype.hasOwnProperty.call(COSMETIC_CATALOG, id) ? COSMETIC_CATALOG[id] : undefined;
}

/** Prix en ÉA (null = non achetable). Dérivé de la rareté, jamais saisi objet par objet. */
export function getCosmeticPrice(item: CosmeticItemMetadata): number | null {
  return COSMETIC_PRICE_BY_RARITY[item.rarity];
}

/* ==========================================================================
   REGISTRE DES SONS SYSTÈME (Web Audio & Audio Files)
   ========================================================================== */
export const SOUND_REGISTRY: Record<string, SoundAssetMetadata> = {
  'snd-quest-complete': {
    id: 'snd-quest-complete',
    name: 'Validation de Quête',
    category: 'sounds',
    path: '/assets/sounds/quest-complete/quest-complete.mp3',
    fallbackPath: '',
    rarity: 'common',
    volume: 0.6,
    synthFallbackType: 'chime',
    description: "Accord cristallin ascendant confirmant l'accomplissement d'une action.",
  },
  'snd-level-up': {
    id: 'snd-level-up',
    name: 'Montée de Niveau',
    category: 'sounds',
    path: '/assets/sounds/level-up/level-up.mp3',
    fallbackPath: '',
    rarity: 'epic',
    volume: 0.8,
    synthFallbackType: 'levelup',
    description: 'Arpège héroïque avec résonance de basse.',
  },
  'snd-notification': {
    id: 'snd-notification',
    name: 'Alerte Système',
    category: 'sounds',
    path: '/assets/sounds/notifications/system-alert.mp3',
    fallbackPath: '',
    rarity: 'rare',
    volume: 0.5,
    synthFallbackType: 'alert',
    description: 'Impulsion double fréquence type interface holographique.',
  },
};

/* ==========================================================================
   FONCTIONS UTILITAIRES & SYSTEME DE REPLI
   ========================================================================== */

/**
 * Récupère le chemin d'un avatar avec son SVG de repli garanti
 */
export function getAvatarPath(avatarId?: string): string {
  if (!avatarId) return AVATAR_REGISTRY['avatar-hunter-novice'].fallbackPath;
  const asset = AVATAR_REGISTRY[avatarId];
  return asset ? asset.path : AVATAR_REGISTRY['avatar-hunter-novice'].fallbackPath;
}

/**
 * Récupère l'image de repli vectorielle inline (data-URI) d'un avatar
 */
export function getAvatarFallback(avatarId?: string): string {
  if (!avatarId) return AVATAR_REGISTRY['avatar-hunter-novice'].fallbackPath;
  const asset = AVATAR_REGISTRY[avatarId];
  return asset?.fallbackPath || AVATAR_REGISTRY['avatar-hunter-novice'].fallbackPath;
}

let sharedAudioContext: AudioContext | null = null;

/**
 * Récupère ou instancie un AudioContext partagé (singleton)
 * pour éviter les fuites de ressources et gérer la reprise d'état 'suspended'.
 */
function getSharedAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioContextClass =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  if (!AudioContextClass) return null;

  try {
    if (!sharedAudioContext || sharedAudioContext.state === 'closed') {
      sharedAudioContext = new AudioContextClass();
    }
    if (sharedAudioContext.state === 'suspended') {
      sharedAudioContext.resume().catch(() => {});
    }
    return sharedAudioContext;
  } catch {
    return null;
  }
}

/**
 * Synthétiseur Web Audio sans dépendance externe :
 * Permet de jouer des retours sonores RPG même en l'absence de fichier MP3 réel !
 */
export function playSynthesizedSound(type: 'chime' | 'levelup' | 'click' | 'alert') {
  if (typeof window === 'undefined') return;
  try {
    const ctx = getSharedAudioContext();
    if (!ctx) return;

    if (type === 'chime') {
      // Accord cristallin ascendant (523Hz -> 659Hz -> 784Hz / C5 -> E5 -> G5)
      [523.25, 659.25, 783.99].forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, ctx.currentTime + idx * 0.08);
        gain.gain.setValueAtTime(0.12, ctx.currentTime + idx * 0.08);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + idx * 0.08 + 0.35);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(ctx.currentTime + idx * 0.08);
        osc.stop(ctx.currentTime + idx * 0.08 + 0.4);
      });
    } else if (type === 'levelup') {
      // Fanfare de montée de niveau RPG (C4 -> G4 -> C5 -> E5 -> G5 majeur)
      [261.63, 392.0, 523.25, 659.25, 783.99].forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, ctx.currentTime + idx * 0.1);
        gain.gain.setValueAtTime(0.18, ctx.currentTime + idx * 0.1);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + idx * 0.1 + 0.5);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(ctx.currentTime + idx * 0.1);
        osc.stop(ctx.currentTime + idx * 0.1 + 0.55);
      });
    } else if (type === 'alert') {
      // Bip technologique double impulsion
      [880, 880].forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, ctx.currentTime + idx * 0.12);
        gain.gain.setValueAtTime(0.1, ctx.currentTime + idx * 0.12);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + idx * 0.12 + 0.08);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(ctx.currentTime + idx * 0.12);
        osc.stop(ctx.currentTime + idx * 0.12 + 0.1);
      });
    } else {
      // Clic tactile léger
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(440, ctx.currentTime);
      gain.gain.setValueAtTime(0.05, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.05);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(ctx.currentTime);
      osc.stop(ctx.currentTime + 0.06);
    }
  } catch {
    // Silencieux si l'API audio est bloquée par l'utilisateur
  }
}

/**
 * Joue un son système en tentant de charger le fichier audio,
 * avec basculement automatique et immédiat vers le synthétiseur Web Audio en cas d'absence.
 */
export function playSystemSound(soundId: string) {
  const metadata = SOUND_REGISTRY[soundId];
  if (!metadata) return;

  if (metadata.path && typeof window !== 'undefined') {
    const audio = new Audio(metadata.path);
    audio.volume = metadata.volume ?? 0.6;
    audio.play().catch(() => {
      // Repli sur le synthétiseur Web Audio si le fichier n'existe pas ou est indisponible
      if (metadata.synthFallbackType) {
        playSynthesizedSound(metadata.synthFallbackType);
      }
    });
  } else if (metadata.synthFallbackType) {
    playSynthesizedSound(metadata.synthFallbackType);
  }
}
