import * as React from 'react';
import { cn } from '../ui/utils';

export type HunterRank = 'E' | 'D' | 'C' | 'B' | 'A' | 'S' | 'LEGEND';

export interface SystemBadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  rank?: HunterRank;
  variant?: 'cyan' | 'purple' | 'gold' | 'emerald' | 'danger' | 'outline' | 'default';
  size?: 'sm' | 'md' | 'lg';
  pulse?: boolean;
  icon?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}

const rankStyles: Record<HunterRank, string> = {
  E: 'bg-[#64748B]/15 text-[#94A3B8] border-[#64748B]/40',
  D: 'bg-[#10B981]/15 text-[#34D399] border-[#10B981]/40 shadow-[0_0_10px_rgba(16,185,129,0.15)]',
  C: 'bg-[#38BDF8]/15 text-[#38BDF8] border-[#38BDF8]/40 shadow-[0_0_10px_rgba(56,189,248,0.2)]',
  B: 'bg-[#2563EB]/20 text-[#60A5FA] border-[#2563EB]/50 shadow-[0_0_12px_rgba(37,99,235,0.25)]',
  A: 'bg-[#A855F7]/20 text-[#C084FC] border-[#A855F7]/50 shadow-[0_0_14px_rgba(168,85,247,0.3)]',
  S: 'bg-[#F5C451]/20 text-[#F5C451] border-[#F5C451]/60 shadow-[0_0_18px_rgba(245,196,81,0.4)] font-black',
  LEGEND:
    'bg-gradient-to-r from-[#F5C451]/25 via-[#EC4899]/25 to-[#A855F7]/25 text-[#F5C451] border-[#F5C451]/70 shadow-[0_0_22px_rgba(245,196,81,0.5)] font-black',
};

const variantStyles = {
  default: 'bg-[#121629] text-[#F8FAFC] border-[rgba(56,189,248,0.25)]',
  cyan: 'bg-[#00E5FF]/10 text-[#00E5FF] border-[#00E5FF]/40 shadow-[0_0_10px_rgba(0,229,255,0.2)]',
  purple: 'bg-[#A855F7]/10 text-[#C084FC] border-[#A855F7]/40 shadow-[0_0_10px_rgba(168,85,247,0.25)]',
  gold: 'bg-[#F5C451]/10 text-[#F5C451] border-[#F5C451]/40 shadow-[0_0_12px_rgba(245,196,81,0.25)]',
  emerald: 'bg-[#10B981]/10 text-[#34D399] border-[#10B981]/40 shadow-[0_0_10px_rgba(16,185,129,0.2)]',
  danger: 'bg-[#EF4444]/15 text-[#F87171] border-[#EF4444]/40 shadow-[0_0_10px_rgba(239,68,68,0.2)]',
  outline: 'bg-transparent text-[#94A3B8] border-white/20',
};

const sizeStyles = {
  sm: 'px-2 py-0.5 text-[10px] gap-1',
  md: 'px-2.5 py-1 text-xs gap-1.5',
  lg: 'px-3.5 py-1.5 text-sm gap-2',
};

export const SystemBadge = React.forwardRef<HTMLSpanElement, SystemBadgeProps>(
  (
    {
      rank,
      variant = 'default',
      size = 'md',
      pulse = false,
      icon,
      children,
      className,
      ...props
    },
    ref
  ) => {
    // Si un rang Solo Leveling est fourni, son style prime
    const styling = rank ? rankStyles[rank] : variantStyles[variant];

    return (
      <span
        ref={ref}
        className={cn(
          'inline-flex items-center justify-center font-orbitron uppercase tracking-wider',
          'rounded-md border select-none transition-all duration-200',
          styling,
          sizeStyles[size],
          pulse && 'animate-pulse',
          className
        )}
        {...props}
      >
        {icon && <span className="shrink-0">{icon}</span>}
        <span>{children}</span>
      </span>
    );
  }
);

SystemBadge.displayName = 'SystemBadge';
