import * as React from 'react';
import { DashboardSidebar } from './DashboardSidebar';
import { AppView } from '../AppNavigation';
import { cn } from '../ui/utils';

export interface DashboardLayoutProps {
  currentView: AppView;
  onNavigate: (view: AppView) => void;
  onOpenSettings: () => void;
  onOpenProfile?: () => void;
  children: React.ReactNode;
  rightPanelSlot?: React.ReactNode;
  className?: string;
}

export function DashboardLayout({
  currentView,
  onNavigate,
  onOpenSettings,
  onOpenProfile,
  children,
  rightPanelSlot,
  className,
}: DashboardLayoutProps) {
  return (
    <div className={cn('min-h-screen bg-background text-foreground flex transition-colors duration-500', className)}>
      {/* ── 1. SIDEBAR GAUCHE (Desktop >= 768px) ── */}
      <DashboardSidebar
        currentView={currentView}
        onNavigate={onNavigate}
        onOpenSettings={onOpenSettings}
        onOpenProfile={onOpenProfile}
      />

      {/* ── 2. CONTENEUR CENTRAL & COLONNE DROITE ── */}
      <div className="flex-1 flex min-w-0">
        {/* Zone centrale principale (avec padding bas sur mobile pour la Bottom Nav) */}
        <main className="flex-1 min-w-0 pb-24 md:pb-8">
          {children}
        </main>

        {/* ── 3. COLONNE DROITE RÉSERVÉE (Desktop Large >= 1280px) ── */}
        {/* Réservée au futur HunterProfilePanel (M2.3). Neutre pour M2.2 */}
        {rightPanelSlot && (
          <aside className="hidden xl:block w-80 shrink-0 sticky top-0 h-screen overflow-y-auto border-l border-border/50 bg-card/40 backdrop-blur-md">
            {rightPanelSlot}
          </aside>
        )}
      </div>
    </div>
  );
}

DashboardLayout.displayName = 'DashboardLayout';
