import * as React from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import { cn } from '../ui/utils';

export type SystemModalVariant = 'default' | 'cyan' | 'purple' | 'gold';

export interface SystemModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title?: string;
  description?: string;
  icon?: React.ReactNode;
  variant?: SystemModalVariant;
  children: React.ReactNode;
  actions?: React.ReactNode;
  closeOnOutsideClick?: boolean;
  closeOnEscape?: boolean;
  showCloseButton?: boolean;
  className?: string;
}

const variantStyles: Record<
  SystemModalVariant,
  {
    border: string;
    glow: string;
    accentText: string;
    topStrip: string;
    cornerColor: string;
    headerBorder: string;
  }
> = {
  default: {
    border: 'border-[rgba(56,189,248,0.25)]',
    glow: 'shadow-[0_0_35px_rgba(0,0,0,0.8),0_0_20px_rgba(56,189,248,0.1)]',
    accentText: 'text-[#00E5FF]',
    topStrip: 'via-[#00E5FF]/60',
    cornerColor: 'bg-[#00E5FF]',
    headerBorder: 'border-[rgba(56,189,248,0.18)]',
  },
  cyan: {
    border: 'border-[#00E5FF]/40',
    glow: 'shadow-[0_0_40px_rgba(0,0,0,0.85),0_0_30px_rgba(0,229,255,0.2)]',
    accentText: 'text-[#00E5FF]',
    topStrip: 'via-[#00E5FF]/70',
    cornerColor: 'bg-[#00E5FF]',
    headerBorder: 'border-[#00E5FF]/25',
  },
  purple: {
    border: 'border-[#A855F7]/40',
    glow: 'shadow-[0_0_40px_rgba(0,0,0,0.85),0_0_30px_rgba(168,85,247,0.2)]',
    accentText: 'text-[#C084FC]',
    topStrip: 'via-[#A855F7]/70',
    cornerColor: 'bg-[#A855F7]',
    headerBorder: 'border-[#A855F7]/25',
  },
  gold: {
    border: 'border-[#F5C451]/45',
    glow: 'shadow-[0_0_40px_rgba(0,0,0,0.85),0_0_30px_rgba(245,196,81,0.25)]',
    accentText: 'text-[#F5C451]',
    topStrip: 'via-[#F5C451]/80',
    cornerColor: 'bg-[#F5C451]',
    headerBorder: 'border-[#F5C451]/25',
  },
};

export function SystemModal({
  open,
  onOpenChange,
  title,
  description,
  icon,
  variant = 'default',
  children,
  actions,
  closeOnOutsideClick = true,
  closeOnEscape = true,
  showCloseButton = true,
  className,
}: SystemModalProps) {
  const v = variantStyles[variant] || variantStyles.default;

  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        {/* Overlay sombre avec flou d'arrière-plan */}
        <DialogPrimitive.Overlay
          className={cn(
            'fixed inset-0 z-50 bg-[#070912]/80 backdrop-blur-md',
            'data-[state=open]:animate-in data-[state=closed]:animate-out',
            'data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0',
            'duration-200'
          )}
        />

        {/* Contenu de la Modale */}
        <DialogPrimitive.Content
          // Sans description, Radix exige aria-describedby={undefined} explicite (sinon avertissement console)
          {...(description ? {} : { 'aria-describedby': undefined })}
          onEscapeKeyDown={(e) => {
            if (!closeOnEscape) {
              e.preventDefault();
            }
          }}
          onPointerDownOutside={(e) => {
            if (!closeOnOutsideClick) {
              e.preventDefault();
            }
          }}
          className={cn(
            'fixed left-[50%] top-[50%] z-50 translate-x-[-50%] translate-y-[-50%]',
            'w-full max-w-[calc(100%-2rem)] sm:max-w-lg max-h-[90vh] overflow-y-auto',
            'rounded-2xl border backdrop-blur-2xl',
            'bg-gradient-to-b from-[#121629]/98 via-[#0D1020]/98 to-[#070912]/99',
            'data-[state=open]:animate-in data-[state=closed]:animate-out',
            'data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0',
            'data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95',
            'duration-200 outline-none',
            v.border,
            v.glow,
            className
          )}
        >
          {/* Ligne néon holographique supérieure */}
          <div
            className={cn(
              'absolute top-0 left-0 right-0 h-[2px]',
              'bg-gradient-to-r from-transparent to-transparent',
              v.topStrip
            )}
          />

          {/* Repères d'angles technologiques */}
          <div
            className={cn(
              'absolute top-2 left-2 w-1.5 h-1.5 rounded-full opacity-60 pointer-events-none',
              v.cornerColor
            )}
          />
          <div
            className={cn(
              'absolute top-2 right-2 w-1.5 h-1.5 rounded-full opacity-60 pointer-events-none',
              v.cornerColor
            )}
          />

          {/* Bouton de fermeture */}
          {showCloseButton && (
            <DialogPrimitive.Close
              className={cn(
                'absolute right-4 top-4 p-1.5 rounded-lg text-[#94A3B8] transition-colors',
                'hover:text-[#F8FAFC] hover:bg-white/10',
                'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00E5FF] focus-visible:ring-offset-2 focus-visible:ring-offset-[#070912]'
              )}
              aria-label="Fermer la fenêtre"
            >
              <X className="w-4 h-4" />
            </DialogPrimitive.Close>
          )}

          {/* En-tête */}
          {(title || description || icon) && (
            <div
              className={cn(
                'px-6 py-5 border-b flex items-start gap-3 select-none pr-12',
                v.headerBorder,
                'bg-[#121629]/60'
              )}
            >
              {icon && (
                <div
                  className={cn(
                    'p-2 rounded-lg bg-[#070912]/80 border border-white/10 shrink-0 mt-0.5',
                    v.accentText
                  )}
                >
                  {icon}
                </div>
              )}
              <div className="min-w-0 flex-1">
                {title && (
                  <DialogPrimitive.Title
                    className={cn(
                      'text-base font-black tracking-wider uppercase font-orbitron truncate',
                      v.accentText
                    )}
                  >
                    {title}
                  </DialogPrimitive.Title>
                )}
                {description && (
                  <DialogPrimitive.Description className="text-xs text-[#94A3B8] font-inter mt-1 leading-relaxed">
                    {description}
                  </DialogPrimitive.Description>
                )}
              </div>
            </div>
          )}

          {/* Corps de la modale */}
          <div className="p-6 text-[#F8FAFC] text-sm leading-relaxed">{children}</div>

          {/* Pied de page / Actions */}
          {actions && (
            <div
              className={cn(
                'px-6 py-4 border-t flex items-center justify-end gap-3',
                v.headerBorder,
                'bg-[#0D1020]/80'
              )}
            >
              {actions}
            </div>
          )}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

SystemModal.displayName = 'SystemModal';
