import * as React from 'react';
import { motion, HTMLMotionProps } from 'framer-motion';
import { cn } from '../ui/utils';
import { Loader2 } from 'lucide-react';

export interface SystemButtonProps extends Omit<HTMLMotionProps<'button'>, 'children'> {
  variant?: 'primary' | 'secondary' | 'gold' | 'ghost' | 'danger';
  size?: 'sm' | 'md' | 'lg' | 'icon';
  type?: 'button' | 'submit' | 'reset';
  loading?: boolean;
  disabled?: boolean;
  leftIcon?: React.ReactNode;
  rightIcon?: React.ReactNode;
  children?: React.ReactNode;
  className?: string;
}

const variantStyles = {
  primary:
    'bg-gradient-to-r from-[#00E5FF] to-[#38BDF8] text-[#070912] font-black shadow-lg shadow-cyan-500/25 hover:shadow-cyan-500/40 border border-[#00E5FF]/60 hover:brightness-110',
  secondary:
    'bg-[#121629] text-[#F8FAFC] font-bold border border-[#A855F7]/40 hover:border-[#A855F7] hover:bg-[#191D32] hover:shadow-lg hover:shadow-purple-500/20',
  gold:
    'bg-gradient-to-r from-[#F5C451] to-[#EAB308] text-[#070912] font-black shadow-lg shadow-amber-500/30 hover:shadow-amber-500/50 border border-[#F5C451]/60 hover:brightness-110',
  ghost:
    'bg-transparent text-[#94A3B8] hover:text-[#00E5FF] hover:bg-[#121629]/70 border border-transparent hover:border-[rgba(56,189,248,0.3)]',
  danger:
    'bg-gradient-to-r from-[#EF4444] to-[#DC2626] text-white font-bold shadow-lg shadow-red-500/20 hover:shadow-red-500/35 border border-red-500/50 hover:brightness-110',
};

const sizeStyles = {
  sm: 'px-3 py-1.5 text-xs rounded-lg gap-1.5',
  md: 'px-4 py-2 text-xs rounded-xl gap-2',
  lg: 'px-6 py-3 text-sm rounded-xl gap-2.5',
  icon: 'w-9 h-9 p-0 rounded-xl justify-center',
};

export const SystemButton = React.forwardRef<HTMLButtonElement, SystemButtonProps>(
  (
    {
      variant = 'primary',
      size = 'md',
      type = 'button',
      loading = false,
      disabled = false,
      leftIcon,
      rightIcon,
      children,
      className,
      ...props
    },
    ref
  ) => {
    const isInteractive = !disabled && !loading;

    return (
      <motion.button
        ref={ref}
        type={type}
        disabled={disabled || loading}
        aria-busy={loading || undefined}
        whileHover={isInteractive ? { scale: 1.02 } : undefined}
        whileTap={isInteractive ? { scale: 0.98 } : undefined}
        transition={{ duration: 0.12, ease: 'easeOut' }}
        className={cn(
          'inline-flex items-center justify-center select-none uppercase font-orbitron tracking-wider transition-all duration-150',
          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00E5FF] focus-visible:ring-offset-2 focus-visible:ring-offset-[#070912]',
          'disabled:opacity-40 disabled:pointer-events-none disabled:shadow-none cursor-pointer',
          variantStyles[variant],
          sizeStyles[size],
          className
        )}
        {...props}
      >
        {loading ? (
          <Loader2 className="w-4 h-4 animate-spin shrink-0" />
        ) : (
          leftIcon && <span className="shrink-0">{leftIcon}</span>
        )}

        {children && <span>{children}</span>}

        {!loading && rightIcon && <span className="shrink-0">{rightIcon}</span>}
      </motion.button>
    );
  }
);

SystemButton.displayName = 'SystemButton';
