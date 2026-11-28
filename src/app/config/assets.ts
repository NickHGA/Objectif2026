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
  | 'sounds';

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
   REGISTRE DES CADRES COSMÉTIQUES (Frames)
   ========================================================================== */
export const FRAME_REGISTRY: Record<string, BaseAssetMetadata> = {
  'frame-neon-cyan': {
    id: 'frame-neon-cyan',
    name: 'Cadre Néon Impérial',
    category: 'frames',
    path: '/assets/cosmetics/frames/frame-neon-cyan.svg',
    fallbackPath: 'border-2 border-[#00E5FF] shadow-[0_0_12px_rgba(0,229,255,0.4)]',
    rarity: 'rare',
    unlockedAtRank: 'C',
    description: 'Bordure holographique cyan étincelante.',
  },
  'frame-void-purple': {
    id: 'frame-void-purple',
    name: 'Cadre Abyssal Violet',
    category: 'frames',
    path: '/assets/cosmetics/frames/frame-void-purple.svg',
    fallbackPath: 'border-2 border-[#A855F7] shadow-[0_0_14px_rgba(168,85,247,0.4)]',
    rarity: 'epic',
    unlockedAtRank: 'A',
    description: "Énergie du néant encerclant l'avatar.",
  },
  'frame-gold-legend': {
    id: 'frame-gold-legend',
    name: 'Cadre du Monarque Doré',
    category: 'frames',
    path: '/assets/cosmetics/frames/frame-gold-legend.svg',
    fallbackPath: 'border-2 border-[#F5C451] shadow-[0_0_18px_rgba(245,196,81,0.5)]',
    rarity: 'legendary',
    unlockedAtRank: 'LEGEND',
    description: 'Distinction absolue pour les maîtres de la discipline.',
  },
};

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
