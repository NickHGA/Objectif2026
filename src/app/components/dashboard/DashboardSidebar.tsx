import * as React from 'react';
import { motion } from 'framer-motion';
import {
  LayoutDashboard,
  Flame,
  ListTodo,
  FolderGit2,
  TrendingUp,
  Calendar,
  Settings,
  UserRound,
  Sparkles,
  ScrollText,
  Store,
} from 'lucide-react';
import { AppView } from '../AppNavigation';
import { cn } from '../ui/utils';

export interface DashboardSidebarProps {
  currentView: AppView;
  onNavigate: (view: AppView) => void;
  onOpenSettings: () => void;
  /** Ouvre le profil du chasseur depuis toutes les vues (P1-09). */
  onOpenProfile?: () => void;
  className?: string;
}

interface NavItemConfig {
  id: AppView;
  label: string;
  sublabel: string;
  icon: React.ComponentType<{ className?: string }>;
}

const NAV_ITEMS: NavItemConfig[] = [
  {
    id: 'dashboard',
    label: 'Tableau de bord',
    sublabel: 'Quartier Général',
    icon: LayoutDashboard,
  },
  {
    id: 'quests',
    label: 'Tableau des Quêtes',
    sublabel: 'Propositions & Récompenses',
    icon: ScrollText,
  },
  {
    id: 'habits',
    label: 'Quêtes du Jour',
    sublabel: 'Entraînement',
    icon: Flame,
  },
  {
    id: 'tasks',
    label: 'Tâches & Actions',
    sublabel: 'Missions en cours',
    icon: ListTodo,
  },
  {
    id: 'projects',
    label: 'Projets',
    sublabel: 'Chantiers actifs',
    icon: FolderGit2,
  },
  {
    id: 'stats',
    label: 'Codex & XP',
    sublabel: 'Statistiques & Rangs',
    icon: TrendingUp,
  },
  {
    id: 'calendar',
    label: 'Chroniques',
    sublabel: 'Journal & Historique',
    icon: Calendar,
  },
  {
    id: 'shop',
    label: "Boutique d'Aura",
    sublabel: 'Cosmétiques & Inventaire',
    icon: Store,
  },
];

export function DashboardSidebar({
  currentView,
  onNavigate,
  onOpenSettings,
  onOpenProfile,
  className,
}: DashboardSidebarProps) {
  return (
    <aside
      className={cn(
        'w-64 shrink-0 h-screen sticky top-0 hidden md:flex flex-col justify-between',
        'border-r border-border/60 bg-card/90 backdrop-blur-xl select-none p-4 z-40',
        'transition-colors duration-300',
        className
      )}
    >
      {/* ── HAUT : Logo & Statut Système ── */}
      <div className="space-y-6">
        <div className="px-2 pt-2">
          {/* Logo AURA */}
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-[#00E5FF] to-[#A855F7] p-0.5 shadow-lg shadow-cyan-500/20 shrink-0 flex items-center justify-center">
              <div className="w-full h-full bg-[#070912] rounded-[10px] flex items-center justify-center">
                <Sparkles className="w-4 h-4 text-[#00E5FF]" />
              </div>
            </div>
            <div>
              <div className="flex items-center gap-1.5">
                <span className="text-xl font-black font-orbitron tracking-widest text-foreground">
                  AURA
                </span>
                <span className="text-[10px] font-bold font-orbitron px-1.5 py-0.5 rounded bg-primary/10 text-primary border border-primary/20">
                  V3
                </span>
              </div>
              <p className="text-[10px] font-orbitron font-semibold tracking-wider text-muted-foreground uppercase">
                SYSTEM 2026
              </p>
            </div>
          </div>

          {/* Indicateur Système en ligne */}
          <div className="mt-4 flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-muted/40 border border-border/50 text-[10px] font-orbitron font-bold">
            <span className="relative flex h-2 w-2">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
              <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500" />
            </span>
            <span className="text-muted-foreground tracking-wider uppercase">
              SYSTÈME EN LIGNE
            </span>
          </div>
        </div>

        {/* ── CENTRE : Navigation principale ── */}
        <nav className="space-y-1.5" aria-label="Navigation principale">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = currentView === item.id;

            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onNavigate(item.id)}
                className={cn(
                  'w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-left transition-all duration-150 relative group',
                  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-background',
                  isActive
                    ? 'bg-primary/15 text-primary font-bold border border-primary/30 shadow-[0_0_15px_rgba(0,229,255,0.1)]'
                    : 'text-muted-foreground hover:text-foreground hover:bg-muted/50 border border-transparent'
                )}
              >
                {/* Liseré lumineux indicateur actif gauche */}
                {isActive && (
                  <motion.div
                    layoutId="sidebarActiveIndicator"
                    className="absolute left-0 top-2 bottom-2 w-1 rounded-r bg-primary shadow-[0_0_8px_rgba(0,229,255,0.6)]"
                    transition={{ duration: 0.2, ease: 'easeOut' }}
                  />
                )}

                <div
                  className={cn(
                    'p-1.5 rounded-lg transition-colors shrink-0',
                    isActive
                      ? 'bg-primary/20 text-primary'
                      : 'bg-muted/60 text-muted-foreground group-hover:text-foreground'
                  )}
                >
                  <Icon className="w-4 h-4" />
                </div>

                <div className="min-w-0 flex-1">
                  <div className="text-xs font-bold truncate leading-tight">
                    {item.label}
                  </div>
                  <div className="text-[10px] text-muted-foreground truncate leading-tight font-inter">
                    {item.sublabel}
                  </div>
                </div>
              </button>
            );
          })}
        </nav>
      </div>

      {/* ── BAS : Paramètres & Version ── */}
      <div className="pt-4 border-t border-border/50 space-y-2">
        {onOpenProfile && (
          <button
            type="button"
            onClick={onOpenProfile}
            className={cn(
              'w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-left transition-all duration-150',
              'text-muted-foreground hover:text-foreground hover:bg-muted/50 border border-transparent',
              'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-background'
            )}
          >
            <div className="p-1.5 rounded-lg bg-muted/60 text-muted-foreground shrink-0">
              <UserRound className="w-4 h-4" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-xs font-bold truncate leading-tight">Profil du chasseur</div>
              <div className="text-[10px] text-muted-foreground truncate leading-tight font-inter">
                Statut & Équipement
              </div>
            </div>
          </button>
        )}
        <button
          type="button"
          onClick={onOpenSettings}
          className={cn(
            'w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-left transition-all duration-150',
            'text-muted-foreground hover:text-foreground hover:bg-muted/50 border border-transparent',
            'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-background'
          )}
        >
          <div className="p-1.5 rounded-lg bg-muted/60 text-muted-foreground shrink-0">
            <Settings className="w-4 h-4" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-xs font-bold truncate leading-tight">Paramètres</div>
            <div className="text-[10px] text-muted-foreground truncate leading-tight font-inter">
              Thème & Préférences
            </div>
          </div>
        </button>

        <p className="text-[10px] font-mono text-muted-foreground/60 text-center tracking-wider pt-1">
          AURA SYSTEM • RPG V3
        </p>
      </div>
    </aside>
  );
}

DashboardSidebar.displayName = 'DashboardSidebar';
