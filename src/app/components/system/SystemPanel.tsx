import * as React from 'react';
import { motion, HTMLMotionProps } from 'framer-motion';
import { cn } from '../ui/utils';

export interface SystemPanelProps extends HTMLMotionProps<'div'> {
  title?: string;
  subtitle?: string;
  variant?: 'cyan' | 'purple' | 'gold' | 'default';
  glow?: boolean;
  icon?: React.ReactNode;
  badge?: string;
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}

const variantStyles = {
  default: {
    border: 'border-[rgba(56,189,248,0.22)]',
    glow: 'shadow-[0_0_24px_rgba(0,229,255,0.08)]',
    accentText: 'text-[#00E5FF]',
    headerBorder: 'border-[rgba(56,189,248,0.18)]',
    cornerColor: 'bg-[#00E5FF]',
  },
  cyan: {
    border: 'border-[rgba(0,229,255,0.35)]',
    glow: 'shadow-[0_0_30px_rgba(0,229,255,0.16)]',
    accentText: 'text-[#00E5FF]',
    headerBorder: 'border-[rgba(0,229,255,0.25)]',
    cornerColor: 'bg-[#00E5FF]',
  },
  purple: {
    border: 'border-[rgba(168,85,247,0.35)]',
    glow: 'shadow-[0_0_30px_rgba(168,85,247,0.18)]',
    accentText: 'text-[#A855F7]',
    headerBorder: 'border-[rgba(168,85,247,0.25)]',
    cornerColor: 'bg-[#A855F7]',
  },
  gold: {
    border: 'border-[rgba(245,196,81,0.4)]',
    glow: 'shadow-[0_0_30px_rgba(245,196,81,0.2)]',
    accentText: 'text-[#F5C451]',
    headerBorder: 'border-[rgba(245,196,81,0.25)]',
    cornerColor: 'bg-[#F5C451]',
  },
};

export const SystemPanel = React.forwardRef<HTMLDivElement, SystemPanelProps>(
  (
    {
      title,
      subtitle,
      variant = 'default',
      glow = true,
      icon,
      badge,
      action,
      children,
      className,
      ...props
    },
    ref
  ) => {
    const v = variantStyles[variant] || variantStyles.default;

    return (
      <motion.div
        ref={ref}
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.25, ease: 'easeOut' }}
        className={cn(
          'relative rounded-2xl overflow-hidden',
          'bg-gradient-to-b from-card/95 via-card/90 to-background/95',
          'border backdrop-blur-xl',
          v.border,
          glow && v.glow,
          className
        )}
        {...props}
      >
        {/* Ligne lumineuse supérieure holographique */}
        <div
          className={cn(
            'absolute top-0 left-0 right-0 h-[2px]',
            'bg-gradient-to-r from-transparent via-[#00E5FF]/60 to-transparent',
            variant === 'purple' && 'via-[#A855F7]/60',
            variant === 'gold' && 'via-[#F5C451]/70'
          )}
        />

        {/* Repères angulaires technologiques (coins supérieurs) */}
        <div
          className={cn(
            'absolute top-2 left-2 w-1.5 h-1.5 rounded-full opacity-60',
            v.cornerColor
          )}
        />
        <div
          className={cn(
            'absolute top-2 right-2 w-1.5 h-1.5 rounded-full opacity-60',
            v.cornerColor
          )}
        />

        {/* En-tête SYSTEM optionnel */}
        {(title || icon || badge || action) && (
          <div
            className={cn(
              'px-5 py-4 border-b flex flex-wrap items-center justify-between gap-x-3 gap-y-2 select-none',
              v.headerBorder,
              'bg-card/70 backdrop-blur-md'
            )}
          >
            <div className="flex items-center gap-3 min-w-0 flex-1 basis-40">
              {icon && (
                <div
                  className={cn(
                    'p-1.5 rounded-lg bg-background/80 border border-border/50 shrink-0',
                    v.accentText
                  )}
                >
                  {icon}
                </div>
              )}
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  {title && (
                    <h3
                      className={cn(
                        'text-sm font-black tracking-wider uppercase font-orbitron break-words',
                        v.accentText
                      )}
                    >
                      {title}
                    </h3>
                  )}
                  {badge && (
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-muted/80 text-foreground border border-border/60 uppercase font-orbitron">
                      {badge}
                    </span>
                  )}
                </div>
                {subtitle && (
                  <p className="text-[11px] text-muted-foreground font-inter break-words mt-0.5">
                    {subtitle}
                  </p>
                )}
              </div>
            </div>

            {action && <div className="shrink-0 ml-auto">{action}</div>}
          </div>
        )}

        {/* Contenu principal */}
        <div className="p-5">{children}</div>
      </motion.div>
    );
  }
);

SystemPanel.displayName = 'SystemPanel';
