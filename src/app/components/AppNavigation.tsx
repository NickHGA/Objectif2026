import { motion } from 'framer-motion';
import {
  LayoutDashboard,
  Flame,
  ListTodo,
  FolderGit2,
  TrendingUp,
  Calendar,
  Settings,
} from 'lucide-react';

export type AppView = 'dashboard' | 'habits' | 'tasks' | 'projects' | 'stats' | 'calendar';

interface AppNavigationProps {
  currentView: AppView;
  onNavigate: (view: AppView) => void;
  onOpenSettings: () => void;
}

export function AppNavigation({ currentView, onNavigate, onOpenSettings }: AppNavigationProps) {
  const navItems: { id: AppView; label: string; icon: any }[] = [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { id: 'habits', label: 'Habitudes', icon: Flame },
    { id: 'tasks', label: 'Tâches', icon: ListTodo },
    { id: 'projects', label: 'Projets', icon: FolderGit2 },
    { id: 'stats', label: 'Stats & XP', icon: TrendingUp },
    { id: 'calendar', label: 'Calendrier', icon: Calendar },
  ];

  return (
    <>
      {/* Desktop Sub-navigation Header */}
      <div className="hidden sm:block border-b border-border/40 bg-card/60 backdrop-blur-md sticky top-[69px] z-20">
        <div className="max-w-4xl mx-auto px-8 flex items-center justify-between">
          <div className="flex items-center gap-1">
            {navItems.map(item => {
              const Icon = item.icon;
              const isActive = currentView === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => onNavigate(item.id)}
                  className={`relative px-4 py-3 text-xs font-bold transition-colors flex items-center gap-2 ${
                    isActive ? 'text-primary' : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  <Icon className="w-4 h-4" />
                  <span>{item.label}</span>
                  {isActive && (
                    <motion.div
                      layoutId="desktopActiveNav"
                      className="absolute bottom-0 left-0 right-0 h-0.5 bg-primary"
                    />
                  )}
                </button>
              );
            })}
          </div>

          <button
            onClick={onOpenSettings}
            className="p-2 text-muted-foreground hover:text-foreground transition-colors"
            title="Paramètres"
          >
            <Settings className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Mobile Bottom Navigation Bar */}
      <div className="sm:hidden fixed bottom-0 left-0 right-0 z-50 bg-background/90 backdrop-blur-xl border-t border-border/60 px-2 py-2">
        <div className="flex items-center justify-around">
          {navItems.map(item => {
            const Icon = item.icon;
            const isActive = currentView === item.id;
            return (
              <button
                key={item.id}
                onClick={() => onNavigate(item.id)}
                className={`flex flex-col items-center justify-center p-1.5 rounded-xl transition-all relative ${
                  isActive ? 'text-primary font-bold' : 'text-muted-foreground'
                }`}
              >
                <Icon className={`w-5 h-5 ${isActive ? 'scale-110' : ''} transition-transform`} />
                <span className="text-[10px] mt-0.5">{item.label}</span>
                {isActive && (
                  <motion.div
                    layoutId="mobileActiveNav"
                    className="w-1 h-1 rounded-full bg-primary mt-0.5"
                  />
                )}
              </button>
            );
          })}
        </div>
      </div>
    </>
  );
}
