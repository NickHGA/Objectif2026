import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import {
  LayoutDashboard,
  Flame,
  ListTodo,
  FolderGit2,
  TrendingUp,
  Calendar,
  Settings,
  ScrollText,
  Store,
  UserRound,
  MoreHorizontal,
  X,
} from 'lucide-react';

export type AppView = 'dashboard' | 'quests' | 'habits' | 'tasks' | 'projects' | 'stats' | 'calendar' | 'shop';

interface NavItem {
  id: AppView;
  label: string;
  icon: any;
}

/**
 * P2-05 : barre mobile sans défilement. Les vues les plus utilisées restent visibles ;
 * les autres sont regroupées dans le panneau « Plus ». Aucune vue n'est retirée.
 */
export const MOBILE_PRIMARY_ITEMS: NavItem[] = [
  { id: 'dashboard', label: 'Accueil', icon: LayoutDashboard },
  { id: 'quests', label: 'Quêtes', icon: ScrollText },
  { id: 'habits', label: 'Habitudes', icon: Flame },
  { id: 'tasks', label: 'Tâches', icon: ListTodo },
];

export const MOBILE_MORE_ITEMS: NavItem[] = [
  { id: 'projects', label: 'Projets', icon: FolderGit2 },
  { id: 'stats', label: 'Stats & XP', icon: TrendingUp },
  { id: 'calendar', label: 'Calendrier', icon: Calendar },
  { id: 'shop', label: 'Boutique', icon: Store },
];

interface AppNavigationProps {
  currentView: AppView;
  onNavigate: (view: AppView) => void;
  onOpenSettings: () => void;
  /** Profil du chasseur, accessible depuis toutes les vues (P1-09). */
  onOpenProfile?: () => void;
  /** Panneau « Plus » ouvert au premier rendu (tests de rendu statique). */
  defaultMoreOpen?: boolean;
}

const barButton =
  'flex min-h-11 min-w-11 flex-1 flex-col items-center justify-center rounded-xl px-1 py-1 transition-all relative focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary';

export function AppNavigation({ currentView, onNavigate, onOpenSettings, onOpenProfile, defaultMoreOpen = false }: AppNavigationProps) {
  const [moreOpen, setMoreOpen] = useState(defaultMoreOpen);
  const moreActive = MOBILE_MORE_ITEMS.some(item => item.id === currentView);

  useEffect(() => {
    if (!moreOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMoreOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [moreOpen]);

  const go = (view: AppView) => {
    setMoreOpen(false);
    onNavigate(view);
  };

  return (
    <>
      {/* Panneau « Plus » (mobile) */}
      {moreOpen && (
        <div className="md:hidden fixed inset-0 z-50" role="dialog" aria-modal="true" aria-label="Plus de sections">
          <button
            type="button"
            className="absolute inset-0 bg-black/60"
            aria-label="Fermer le menu"
            onClick={() => setMoreOpen(false)}
          />
          <div className="absolute bottom-0 left-0 right-0 rounded-t-2xl border-t border-border/60 bg-background px-4 pt-3 pb-[calc(1rem+env(safe-area-inset-bottom))]">
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-sm font-semibold text-muted-foreground">Plus de sections</h2>
              <button
                type="button"
                onClick={() => setMoreOpen(false)}
                className="min-h-11 min-w-11 flex items-center justify-center rounded-xl text-muted-foreground hover:text-foreground"
                aria-label="Fermer le menu"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav aria-label="Autres sections" className="grid grid-cols-3 gap-2">
              {MOBILE_MORE_ITEMS.map(item => {
                const Icon = item.icon;
                const isActive = currentView === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => go(item.id)}
                    aria-current={isActive ? 'page' : undefined}
                    className={`flex min-h-16 flex-col items-center justify-center gap-1 rounded-xl border p-2 text-xs transition-colors ${
                      isActive ? 'border-primary text-primary font-bold bg-primary/10' : 'border-border/60 text-foreground hover:bg-white/5'
                    }`}
                  >
                    <Icon className="w-5 h-5" />
                    {item.label}
                  </button>
                );
              })}
              <button
                type="button"
                onClick={() => {
                  setMoreOpen(false);
                  onOpenSettings();
                }}
                className="flex min-h-16 flex-col items-center justify-center gap-1 rounded-xl border border-border/60 p-2 text-xs text-foreground hover:bg-white/5"
                aria-label="Ouvrir les paramètres"
              >
                <Settings className="w-5 h-5" />
                Réglages
              </button>
            </nav>
          </div>
        </div>
      )}

      {/* Barre mobile (< 768 px) : 6 boutons, sans défilement à 360 px */}
      <nav
        aria-label="Navigation principale"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-background/90 backdrop-blur-xl border-t border-border/60 px-1 pt-1 pb-[calc(0.25rem+env(safe-area-inset-bottom))]"
      >
        <div className="flex items-stretch justify-between gap-0.5">
          {MOBILE_PRIMARY_ITEMS.map(item => {
            const Icon = item.icon;
            const isActive = currentView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => go(item.id)}
                aria-current={isActive ? 'page' : undefined}
                className={`${barButton} ${isActive ? 'text-primary font-bold' : 'text-muted-foreground'}`}
              >
                <Icon className={`w-5 h-5 ${isActive ? 'scale-110' : ''} transition-transform`} />
                <span className="text-[10px] mt-0.5 leading-none">{item.label}</span>
                {isActive && <motion.div layoutId="mobileActiveNav" className="w-1 h-1 rounded-full bg-primary mt-0.5" />}
              </button>
            );
          })}

          {/* P1-09 : profil du chasseur (sur mobile, la colonne de profil n'est jamais affichée) */}
          {onOpenProfile && (
            <button
              type="button"
              onClick={onOpenProfile}
              className={`${barButton} text-muted-foreground hover:text-foreground active:scale-95`}
              aria-label="Ouvrir le profil du chasseur"
            >
              <UserRound className="w-5 h-5" />
              <span className="text-[10px] mt-0.5 leading-none">Profil</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setMoreOpen(open => !open)}
            aria-expanded={moreOpen}
            aria-haspopup="dialog"
            className={`${barButton} ${moreActive ? 'text-primary font-bold' : 'text-muted-foreground hover:text-foreground'}`}
          >
            <MoreHorizontal className="w-5 h-5" />
            <span className="text-[10px] mt-0.5 leading-none">Plus</span>
            {moreActive && <motion.div layoutId="mobileActiveNav" className="w-1 h-1 rounded-full bg-primary mt-0.5" />}
          </button>
        </div>
      </nav>
    </>
  );
}
