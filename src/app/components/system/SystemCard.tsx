import * as React from 'react';
import { motion, HTMLMotionProps } from 'framer-motion';
import { cn } from '../ui/utils';

export interface SystemCardProps extends Omit<HTMLMotionProps<'div'>, 'onClick'> {
  variant?: 'default' | 'interactive' | 'selected' | 'completed';
  accentColor?: 'cyan' | 'purple' | 'gold' | 'red';
  onClick?: (event: React.MouseEvent<HTMLDivElement>) => void;
  children: React.ReactNode;
  className?: string;
}

const accentGradients = {
  cyan: 'before:from-[#00E5FF]/70 before:to-transparent',
  purple: 'before:from-[#A855F7]/70 before:to-transparent',
  gold: 'before:from-[#F5C451]/80 before:to-transparent',
  red: 'before:from-[#EF4444]/70 before:to-transparent',
};

const variantStyles = {
  default: {
    container: 'bg-card/85 border-border/60 hover:border-border text-card-foreground',
    glow: '',
  },
  interactive: {
    container:
      'bg-card/90 border-border/70 hover:bg-muted/50 hover:border-primary/60 cursor-pointer select-none text-card-foreground',
    glow: 'hover:shadow-[0_0_20px_rgba(0,229,255,0.15)] dark:hover:shadow-[0_0_20px_rgba(0,229,255,0.15)]',
  },
  selected: {
    container: 'bg-muted/90 border-primary cursor-pointer select-none ring-1 ring-primary/40 text-foreground',
    glow: 'shadow-[0_0_24px_rgba(0,229,255,0.25)]',
  },
  completed: {
    container:
      'bg-emerald-500/10 border-emerald-500/30 text-muted-foreground hover:border-emerald-500/50',
    glow: 'shadow-[0_0_15px_rgba(16,185,129,0.12)]',
  },
};

export const SystemCard = React.forwardRef<HTMLDivElement, SystemCardProps>(
  (
    {
      variant = 'default',
      accentColor = 'cyan',
      onClick,
      children,
      className,
      ...props
    },
    ref
  ) => {
    const isClickable = variant === 'interactive' || variant === 'selected' || !!onClick;
    const v = variantStyles[variant] || variantStyles.default;
    const accent = accentGradients[accentColor] || accentGradients.cyan;

    const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
      props.onKeyDown?.(e);
      if (e.defaultPrevented) return;

      if (isClickable && onClick && (e.key === 'Enter' || e.key === ' ')) {
        // Empêcher le défilement de la page lors de la pression sur Espace
        if (e.key === ' ') {
          e.preventDefault();
        }
        onClick(e as unknown as React.MouseEvent<HTMLDivElement>);
      }
    };

    return (
      <motion.div
        ref={ref}
        role={isClickable ? 'button' : undefined}
        tabIndex={isClickable ? 0 : undefined}
        onClick={onClick}
        onKeyDown={isClickable ? handleKeyDown : props.onKeyDown}
        whileHover={isClickable ? { y: -2, scale: 1.006 } : undefined}
        whileTap={isClickable ? { scale: 0.99 } : undefined}
        transition={{ duration: 0.15, ease: 'easeOut' }}
        className={cn(
          'relative rounded-xl p-4 border transition-colors duration-200 overflow-hidden',
          v.container,
          v.glow,
          isClickable &&
            'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-background',
          // Ligne d'accent lumineuse latérale gauche
          'before:absolute before:left-0 before:top-2 before:bottom-2 before:w-[3px] before:rounded-r before:bg-gradient-to-b',
          accent,
          className
        )}
        {...props}
      >
        {children}
      </motion.div>
    );
  }
);

SystemCard.displayName = 'SystemCard';
