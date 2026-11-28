import * as React from 'react';
import * as TooltipPrimitive from '@radix-ui/react-tooltip';
import {
  Tooltip,
  TooltipTrigger,
  TooltipContent,
  TooltipProvider,
} from '../ui/tooltip';
import { cn } from '../ui/utils';

export type SystemTooltipVariant = 'default' | 'cyan' | 'purple' | 'gold';

export interface SystemTooltipProps {
  content: React.ReactNode;
  variant?: SystemTooltipVariant;
  side?: 'top' | 'right' | 'bottom' | 'left';
  align?: 'start' | 'center' | 'end';
  sideOffset?: number;
  delayDuration?: number;
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  children: React.ReactNode;
  className?: string;
}

const variantStyles: Record<
  SystemTooltipVariant,
  {
    content: string;
    border: string;
    glow: string;
    arrow: string;
  }
> = {
  default: {
    content: 'bg-[#0D1020]/95 text-[#F8FAFC]',
    border: 'border-[rgba(56,189,248,0.25)]',
    glow: 'shadow-[0_4px_20px_rgba(0,0,0,0.5)]',
    arrow: 'fill-[#0D1020]',
  },
  cyan: {
    content: 'bg-[#0D1020]/95 text-[#00E5FF]',
    border: 'border-[#00E5FF]/40',
    glow: 'shadow-[0_0_16px_rgba(0,229,255,0.2)]',
    arrow: 'fill-[#0D1020]',
  },
  purple: {
    content: 'bg-[#0D1020]/95 text-[#C084FC]',
    border: 'border-[#A855F7]/40',
    glow: 'shadow-[0_0_16px_rgba(168,85,247,0.2)]',
    arrow: 'fill-[#0D1020]',
  },
  gold: {
    content: 'bg-[#0D1020]/95 text-[#F5C451]',
    border: 'border-[#F5C451]/40',
    glow: 'shadow-[0_0_16px_rgba(245,196,81,0.25)]',
    arrow: 'fill-[#0D1020]',
  },
};

export function SystemTooltip({
  content,
  variant = 'default',
  side = 'top',
  align = 'center',
  sideOffset = 6,
  delayDuration = 200,
  open,
  defaultOpen,
  onOpenChange,
  children,
  className,
}: SystemTooltipProps) {
  const v = variantStyles[variant] || variantStyles.default;

  return (
    <TooltipProvider delayDuration={delayDuration}>
      <Tooltip open={open} defaultOpen={defaultOpen} onOpenChange={onOpenChange}>
        <TooltipTrigger asChild>{children}</TooltipTrigger>
        <TooltipPrimitive.Portal>
          <TooltipPrimitive.Content
            side={side}
            align={align}
            sideOffset={sideOffset}
            className={cn(
              'z-50 px-3 py-1.5 text-xs font-inter rounded-lg border backdrop-blur-md select-none',
              'data-[state=open]:animate-in data-[state=closed]:animate-out',
              'data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0',
              'data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95',
              'data-[side=bottom]:slide-in-from-top-1 data-[side=top]:slide-in-from-bottom-1',
              'data-[side=left]:slide-in-from-right-1 data-[side=right]:slide-in-from-left-1',
              v.content,
              v.border,
              v.glow,
              className
            )}
          >
            {content}
            <TooltipPrimitive.Arrow className={cn('size-2.5 rotate-45 border-b border-r', v.arrow, v.border)} />
          </TooltipPrimitive.Content>
        </TooltipPrimitive.Portal>
      </Tooltip>
    </TooltipProvider>
  );
}

SystemTooltip.displayName = 'SystemTooltip';
