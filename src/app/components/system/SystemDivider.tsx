import * as React from 'react';
import { cn } from '../ui/utils';

export type SystemDividerVariant = 'default' | 'cyan' | 'purple' | 'gold';
export type SystemDividerOrientation = 'horizontal' | 'vertical';

export interface SystemDividerProps extends React.HTMLAttributes<HTMLDivElement> {
  variant?: SystemDividerVariant;
  orientation?: SystemDividerOrientation;
  label?: React.ReactNode;
  glow?: boolean;
  className?: string;
}

const variantGradients: Record<
  SystemDividerVariant,
  {
    horizontal: string;
    vertical: string;
    glow: string;
    labelText: string;
  }
> = {
  default: {
    horizontal: 'from-transparent via-[rgba(56,189,248,0.25)] to-transparent',
    vertical: 'from-transparent via-[rgba(56,189,248,0.25)] to-transparent',
    glow: '',
    labelText: 'text-[#94A3B8]',
  },
  cyan: {
    horizontal: 'from-transparent via-[#00E5FF]/60 to-transparent',
    vertical: 'from-transparent via-[#00E5FF]/60 to-transparent',
    glow: 'shadow-[0_0_10px_rgba(0,229,255,0.35)]',
    labelText: 'text-[#00E5FF]',
  },
  purple: {
    horizontal: 'from-transparent via-[#A855F7]/60 to-transparent',
    vertical: 'from-transparent via-[#A855F7]/60 to-transparent',
    glow: 'shadow-[0_0_10px_rgba(168,85,247,0.35)]',
    labelText: 'text-[#C084FC]',
  },
  gold: {
    horizontal: 'from-transparent via-[#F5C451]/70 to-transparent',
    vertical: 'from-transparent via-[#F5C451]/70 to-transparent',
    glow: 'shadow-[0_0_12px_rgba(245,196,81,0.4)]',
    labelText: 'text-[#F5C451]',
  },
};

export const SystemDivider = React.forwardRef<HTMLDivElement, SystemDividerProps>(
  (
    {
      variant = 'default',
      orientation = 'horizontal',
      label,
      glow = false,
      className,
      ...props
    },
    ref
  ) => {
    const v = variantGradients[variant] || variantGradients.default;
    const isHorizontal = orientation === 'horizontal';

    // Séparateur vertical
    if (!isHorizontal) {
      return (
        <div
          ref={ref}
          role="separator"
          aria-orientation="vertical"
          className={cn(
            'inline-block w-[1px] self-stretch min-h-[1.5rem]',
            'bg-gradient-to-b',
            v.vertical,
            glow && v.glow,
            className
          )}
          {...props}
        />
      );
    }

    // Séparateur horizontal avec label central
    if (label) {
      return (
        <div
          ref={ref}
          role="separator"
          aria-orientation="horizontal"
          className={cn('flex items-center gap-3 w-full my-3 select-none', className)}
          {...props}
        >
          {/* Ligne gauche */}
          <div
            className={cn(
              'h-[1px] flex-1 bg-gradient-to-r from-transparent to-current opacity-40',
              v.horizontal,
              glow && v.glow
            )}
          />

          {/* Label central holographique */}
          <span
            className={cn(
              'px-2 py-0.5 text-[10px] font-orbitron uppercase tracking-widest font-semibold',
              'rounded border border-white/10 bg-[#070912]/80 shrink-0',
              v.labelText
            )}
          >
            {label}
          </span>

          {/* Ligne droite */}
          <div
            className={cn(
              'h-[1px] flex-1 bg-gradient-to-r from-current to-transparent opacity-40',
              v.horizontal,
              glow && v.glow
            )}
          />
        </div>
      );
    }

    // Séparateur horizontal simple sans label
    return (
      <div
        ref={ref}
        role="separator"
        aria-orientation="horizontal"
        className={cn(
          'w-full h-[1px] my-3',
          'bg-gradient-to-r',
          v.horizontal,
          glow && v.glow,
          className
        )}
        {...props}
      />
    );
  }
);

SystemDivider.displayName = 'SystemDivider';
