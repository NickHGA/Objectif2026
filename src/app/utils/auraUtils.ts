import { XPEvent, Domain } from '../types';

export interface LevelInfo {
  totalXP: number;
  level: number;
  xpInCurrentLevel: number;
  xpNeededForNextLevel: number;
  progressPercent: number;
  rankTitle: string;
  rankColor: string;
}

export function calculateLevelInfo(xpEvents: XPEvent[]): LevelInfo {
  const totalXP = xpEvents.reduce((acc, ev) => acc + (ev.value || 0), 0);

  // Palier de niveau : chaque niveau demande (niveau * 100) XP
  // Niveau 1 : 100 XP
  // Niveau 2 : 200 XP (total 300)
  // Niveau 3 : 300 XP (total 600)
  let level = 1;
  let remaining = totalXP;
  let xpForNext = 100;

  while (remaining >= xpForNext) {
    remaining -= xpForNext;
    level++;
    xpForNext = level * 100;
  }

  const progressPercent = Math.min(100, Math.round((remaining / xpForNext) * 100));

  let rankTitle = "Initié de l'Aura";
  let rankColor = 'from-blue-500 to-cyan-400';

  if (level >= 25) {
    rankTitle = 'Légende Immortelle 2026';
    rankColor = 'from-amber-400 via-rose-500 to-purple-600';
  } else if (level >= 18) {
    rankTitle = "Maître Suprême de l'Aura";
    rankColor = 'from-purple-500 to-indigo-600';
  } else if (level >= 12) {
    rankTitle = 'Grand Stratège';
    rankColor = 'from-violet-500 to-pink-500';
  } else if (level >= 8) {
    rankTitle = 'Guerrier de la Constance';
    rankColor = 'from-emerald-500 to-teal-400';
  } else if (level >= 4) {
    rankTitle = 'Adepte Déterminé';
    rankColor = 'from-blue-600 to-indigo-500';
  }

  return {
    totalXP,
    level,
    xpInCurrentLevel: remaining,
    xpNeededForNextLevel: xpForNext,
    progressPercent,
    rankTitle,
    rankColor,
  };
}

export const DOMAIN_CONFIG: Record<Domain, { label: string; color: string; bg: string; icon: string }> = {
  tech: {
    label: 'Tech & Code',
    color: '#3b82f6',
    bg: 'bg-blue-500/10 text-blue-400 border-blue-500/30',
    icon: '💻',
  },
  sport: {
    label: 'Sport & Santé',
    color: '#ef4444',
    bg: 'bg-red-500/10 text-red-400 border-red-500/30',
    icon: '⚡',
  },
  english: {
    label: 'Anglais & Langues',
    color: '#8b5cf6',
    bg: 'bg-purple-500/10 text-purple-400 border-purple-500/30',
    icon: '🌍',
  },
  finance: {
    label: 'Finance & Carrière',
    color: '#10b981',
    bg: 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30',
    icon: '📈',
  },
  university: {
    label: 'Études & Savoir',
    color: '#f59e0b',
    bg: 'bg-amber-500/10 text-amber-400 border-amber-500/30',
    icon: '🎓',
  },
  personal: {
    label: 'Discipline & Vie',
    color: '#06b6d4',
    bg: 'bg-cyan-500/10 text-cyan-400 border-cyan-500/30',
    icon: '🎯',
  },
};
