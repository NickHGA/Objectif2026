import * as React from 'react';
import { motion } from 'framer-motion';
import { cn } from '../ui/utils';

export type SystemProgressVariant = 'cyan' | 'purple' | 'gold' | 'emerald';
export type SystemProgressSize = 'sm' | 'md' | 'lg';

export interface SystemProgressProps extends React.HTMLAttributes<HTMLDivElement> {
  value: number;
  max?: number;
  variant?: SystemProgressVariant;
  size?: SystemProgressSize;
  showValue?: boolean;
  label?: string;
  formatValue?: (value: number, max: number, percentage: number) => React.ReactNode;
  animate?: boolean;
  className?: string;
}

const variantStyles: Record<
  SystemProgressVariant,
  {
    bar: string;
    glow: string;
    text: string;
    trackBorder: string;
  }
> = {
  cyan: {
    bar: 'bg-gradient-to-r from-[#00E5FF] to-[#38BDF8]',
    glow: 'shadow-[0_0_12px_rgba(0,229,255,0.45)]',
    text: 'text-[#00E5FF]',
    trackBorder: 'border-[rgba(0,229,255,0.25)]',
  },
  purple: {
    bar: 'bg-gradient-to-r from-[#C084FC] to-[#A855F7]',
    glow: 'shadow-[0_0_12px_rgba(168,85,247,0.45)]',
    text: 'text-[#C084FC]',
    trackBorder: 'border-[rgba(168,85,247,0.25)]',
  },
  gold: {
    bar: 'bg-gradient-to-r from-[#F5C451] to-[#EAB308]',
    glow: 'shadow-[0_0_14px_rgba(245,196,81,0.5)]',
    text: 'text-[#F5C451]',
    trackBorder: 'border-[rgba(245,196,81,0.3)]',
  },
  emerald: {
    bar: 'bg-gradient-to-r from-[#34D399] to-[#10B981]',
    glow: 'shadow-[0_0_12px_rgba(16,185,129,0.45)]',
    text: 'text-[#34D399]',
    trackBorder: 'border-[rgba(16,185,129,0.25)]',
  },
};

const sizeStyles: Record<
  SystemProgressSize,
  {
    track: string;
    indicator: string;
    textSize: string;
  }
> = {
  sm: {
    track: 'h-1.5',
    indicator: 'h-1.5',
    textSize: 'text-[10px]',
  },
  md: {
    track: 'h-2.5',
    indicator: 'h-2.5',
    textSize: 'text-xs',
  },
  lg: {
    track: 'h-4',
    indicator: 'h-4',
    textSize: 'text-xs font-semibold',
  },
};

export const SystemProgress = React.forwardRef<HTMLDivElement, SystemProgressProps>(
  (
    {
      value,
      max = 100,
      variant = 'cyan',
      size = 'md',
      showValue = false,
      label,
      formatValue,
      animate = true,
      className,
      ...props
    },
    ref
  ) => {
    // Calcul sécurisé du pourcentage clampé entre 0 et 100
    const safeMax = max > 0 ? max : 100;
    const safeValue = Math.max(0, Math.min(value, safeMax));
    const percentage = Math.round((safeValue / safeMax) * 100);

    const v = variantStyles[variant] || variantStyles.cyan;
    const s = sizeStyles[size] || sizeStyles.md;

    return (
      <div ref={ref} className={cn('w-full space-y-1.5 select-none', className)} {...props}>
        {/* En-tête optionnel (label + valeur textuelle) */}
        {(label || showValue) && (
          <div className={cn('flex items-center justify-between font-orbitron', s.textSize)}>
            {label && (
              <span className="text-[#94A3B8] uppercase tracking-wider font-medium truncate">
                {label}
              </span>
            )}
            {showValue && (
              <span className={cn('font-bold ml-auto tabular-nums', v.text)}>
                {formatValue ? formatValue(safeValue, safeMax, percentage) : `${percentage}%`}
              </span>
            )}
          </div>
        )}

        {/* Piste de progression (Track) */}
        <div
          role="progressbar"
          aria-valuenow={safeValue}
          aria-valuemin={0}
          aria-valuemax={safeMax}
          aria-label={label || 'Progression'}
          aria-valuetext={`${percentage}%`}
          className={cn(
            'relative w-full rounded-full overflow-hidden border',
            'bg-[#0D1020]/90 backdrop-blur-sm',
            v.trackBorder,
            s.track
          )}
        >
          {/* Barre indicatrice */}
          {animate ? (
            <motion.div
              initial={{ width: 0 }}
              animate={{ width: `${percentage}%` }}
              transition={{ duration: 0.5, ease: 'easeOut' }}
              className={cn(
                'relative rounded-full transition-all duration-300',
                v.bar,
                v.glow,
                s.indicator
              )}
            >
              {/* Reflet holographique de brillance */}
              <div className="absolute inset-0 bg-gradient-to-t from-transparent via-white/20 to-transparent rounded-full" />
            </motion.div>
          ) : (
            <div
              style={{ width: `${percentage}%` }}
              className={cn(
                'relative rounded-full transition-all duration-300',
                v.bar,
                v.glow,
                s.indicator
              )}
            >
              <div className="absolute inset-0 bg-gradient-to-t from-transparent via-white/20 to-transparent rounded-full" />
            </div>
          )}
        </div>
      </div>
    );
  }
);

SystemProgress.displayName = 'SystemProgress';
