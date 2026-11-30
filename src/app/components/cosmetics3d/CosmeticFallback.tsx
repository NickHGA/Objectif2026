import * as React from 'react';
import { Circle, Crown, Gem, Loader2, Sparkles, User } from 'lucide-react';
import type { AssetRarity, CosmeticCategory, CosmeticItemMetadata } from '../../config/assets';
import { cn } from '../ui/utils';

/**
 * Rendu 2D de secours d'un cosmétique (P1-08c) : affiché pendant le chargement de la visionneuse,
 * sans WebGL, ou si le modèle ne peut pas être chargé. Utilise `fallbackPath` du catalogue.
 */

export type FallbackReason = 'loading' | 'no-webgl' | 'error';

export const CATEGORY_ICON: Record<CosmeticCategory, React.ComponentType<{ className?: string }>> = {
  frames: Circle,
  titles: Crown,
  skins: User,
  auras: Sparkles,
  artifacts: Gem,
};

export const RARITY_COLOR: Record<AssetRarity, string> = {
  common: '#94A3B8',
  rare: '#38BDF8',
  epic: '#A855F7',
  legendary: '#F5C451',
};

const REASON_LABEL: Record<FallbackReason, string> = {
  loading: 'Chargement du modèle 3D…',
  'no-webgl': 'Aperçu 3D indisponible sur cet appareil',
  error: "Le modèle 3D n'a pas pu être chargé",
};

export interface CosmeticFallbackProps {
  item: CosmeticItemMetadata;
  reason: FallbackReason;
  className?: string;
}

export function CosmeticFallback({ item, reason, className }: CosmeticFallbackProps) {
  const Icon = CATEGORY_ICON[item.category];
  const color = RARITY_COLOR[item.rarity];
  return (
    <div
      role="img"
      aria-label={`${item.name} — ${REASON_LABEL[reason]}`}
      data-fallback-reason={reason}
      className={cn('relative flex h-full w-full flex-col items-center justify-center gap-3 overflow-hidden rounded-xl bg-[#0d1020]', className)}
    >
      <div
        className={cn('flex h-24 w-24 items-center justify-center rounded-full bg-[#121629]', item.fallbackPath)}
        style={{ color }}
      >
        {reason === 'loading'
          ? <Loader2 className="h-10 w-10 animate-spin motion-reduce:animate-none" aria-hidden="true" />
          : <Icon className="h-10 w-10" aria-hidden="true" />}
      </div>
      <p className="px-4 text-center text-xs text-slate-400">{REASON_LABEL[reason]}</p>
    </div>
  );
}

/**
 * Miniature 2D d'un cosmétique pour les grilles (P1-08d) : jamais de WebGL, un seul aperçu 3D
 * par écran (CosmeticPreview, panneau de détail).
 */
export function CosmeticThumbnail({ item, className }: { item: CosmeticItemMetadata; className?: string }) {
  const Icon = CATEGORY_ICON[item.category];
  return (
    <div
      aria-hidden="true"
      className={cn('flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-[#121629]', item.fallbackPath, className)}
      style={{ color: RARITY_COLOR[item.rarity] }}
    >
      <Icon className="h-6 w-6" />
    </div>
  );
}
