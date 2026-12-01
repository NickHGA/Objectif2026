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
} from 'lucide-react';

export type AppView = 'dashboard' | 'quests' | 'habits' | 'tasks' | 'projects' | 'stats' | 'calendar' | 'shop';

interface AppNavigationProps {
  currentView: AppView;
  onNavigate: (view: AppView) => void;
  onOpenSettings: () => void;
  /** Profil du chasseur, accessible depuis toutes les vues (P1-09). */
  onOpenProfile?: () => void;
}

export function AppNavigation({ currentView, onNavigate, onOpenSettings, onOpenProfile }: AppNavigationProps) {
  const navItems: { id: AppView; label: string; icon: any }[] = [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { id: 'quests', label: 'Quêtes', icon: ScrollText },
    { id: 'habits', label: 'Habitudes', icon: Flame },
    { id: 'tasks', label: 'Tâches', icon: ListTodo },
    { id: 'projects', label: 'Projets', icon: FolderGit2 },
    { id: 'stats', label: 'Stats & XP', icon: TrendingUp },
    { id: 'calendar', label: 'Calendrier', icon: Calendar },
    { id: 'shop', label: 'Boutique', icon: Store },
  ];

  return (
    <>
      {/* Desktop Sub-navigation Header (désactivé au profit de DashboardSidebar) */}
      {/* Mobile Bottom Navigation Bar (< 768px) */}
      <div className="md:hidden fixed bottom-0 left-0 right-0 z-50 bg-background/90 backdrop-blur-xl border-t border-border/60 px-1 py-1.5">
        {/* P1-08d : 9 boutons ne tiennent pas sur 360 px ; la barre défile sans élargir la page (refonte prévue en P2-05) */}
        <div className="overflow-x-auto overscroll-x-contain [scrollbar-width:none]">
        <div className="flex w-max min-w-full items-center justify-around gap-1">
          {navItems.map(item => {
            const Icon = item.icon;
            const isActive = currentView === item.id;
            return (
              <button
                key={item.id}
                onClick={() => onNavigate(item.id)}
                className={`flex shrink-0 flex-col items-center justify-center p-1 rounded-xl transition-all relative ${
                  isActive ? 'text-primary font-bold' : 'text-muted-foreground'
                }`}
              >
                <Icon className={`w-4 h-4 sm:w-5 sm:h-5 ${isActive ? 'scale-110' : ''} transition-transform`} />
                <span className="text-[9px] sm:text-[10px] mt-0.5 leading-none">{item.label}</span>
                {isActive && (
                  <motion.div
                    layoutId="mobileActiveNav"
                    className="w-1 h-1 rounded-full bg-primary mt-0.5"
                  />
                )}
              </button>
            );
          })}

          {/* P1-09 : profil du chasseur (sur mobile, la colonne de profil n'est jamais affichée) */}
          {onOpenProfile && (
            <button
              type="button"
              onClick={onOpenProfile}
              className="flex shrink-0 flex-col items-center justify-center p-1 rounded-xl transition-all text-muted-foreground hover:text-foreground active:scale-95"
              aria-label="Ouvrir le profil du chasseur"
            >
              <UserRound className="w-4 h-4 sm:w-5 sm:h-5 transition-transform" />
              <span className="text-[9px] sm:text-[10px] mt-0.5 leading-none">Profil</span>
            </button>
          )}

          {/* Accès Paramètres accessible sur mobile depuis toutes les vues */}
          <button
            type="button"
            onClick={onOpenSettings}
            className="flex shrink-0 flex-col items-center justify-center p-1 rounded-xl transition-all text-muted-foreground hover:text-foreground active:scale-95"
            title="Paramètres"
            aria-label="Ouvrir les paramètres"
          >
            <Settings className="w-4 h-4 sm:w-5 sm:h-5 transition-transform" />
            <span className="text-[9px] sm:text-[10px] mt-0.5 leading-none">Réglages</span>
          </button>
        </div>
        </div>
      </div>
    </>
  );
}
