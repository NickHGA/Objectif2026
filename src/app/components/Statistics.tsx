import { Badge, Habit, HabitLog, Task, XPEvent } from '../types';
import type { Quest } from '../types/quests';
import { ArrowLeft, Flame, Trophy, TrendingUp, Calendar, Target, Award, Zap, CheckCircle2, Scroll } from 'lucide-react';
import { useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { getTodayDate } from '../utils/dateUtils';
import { buildStatisticsView } from '../utils/statisticsModel';
import { getBadgeDefinition, BADGE_DEFINITIONS } from '../utils/badgeUtils';

interface StatisticsProps {
  habits: Habit[];
  habitLogs: HabitLog[];
  tasks: Task[];
  xpEvents: XPEvent[];
  quests: Quest[];
  archivedQuests: Quest[];
  badges: Badge[];
  onNavigate: (view: 'dashboard' | 'activities' | 'stats' | 'calendar' | 'settings') => void;
  /** Date du jour injectable (tests) ; jour local courant par défaut. */
  today?: string;
}

/**
 * A6 : les pénalités sont retirées de l'interface. Un badge qui en dépend n'est plus proposé comme défi ;
 * s'il a déjà été obtenu, il reste affiché (aucune donnée du joueur n'est retirée).
 */
const HIDDEN_LOCKED_BADGES = new Set<string>(['chasseur_penalites']);

const dayLabel =(dateKey: string, short: boolean): string => {
  const [y, m, d] = dateKey.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return short
    ? String(d)
    : date.toLocaleDateString('fr-FR', { timeZone: 'UTC', weekday: 'short', day: 'numeric' });
};

export function Statistics({ habits, habitLogs, tasks, xpEvents, quests, archivedQuests, badges, onNavigate, today }: StatisticsProps) {
  const [period, setPeriod] = useState<7 | 30>(7);
  const todayKey = today ?? getTodayDate();
  const view = useMemo(
    () => buildStatisticsView({ habits, habitLogs, tasks, xpEvents, quests, archivedQuests }, todayKey, period),
    [habits, habitLogs, tasks, xpEvents, quests, archivedQuests, todayKey, period]
  );
  const maxDayXp = Math.max(1, ...view.days.map(d => d.xp));

  return (
    <div className="min-h-screen bg-background text-foreground transition-colors duration-500">
      {/* Header */}
      <div className="sticky top-0 z-10 bg-background/80 backdrop-blur-sm border-b border-white/10">
        <div className="max-w-2xl mx-auto px-4 py-4">
          <div className="flex items-center gap-4">
            <button
              onClick={() => onNavigate('dashboard')}
              aria-label="Retour au tableau de bord"
              className="p-2 rounded-lg hover:bg-white/5 transition-colors"
            >
              <ArrowLeft className="w-6 h-6" />
            </button>
            <h1 className="text-xl font-bold">Statistiques</h1>
          </div>
        </div>
      </div>

      <div className="max-w-2xl mx-auto px-4 py-6 space-y-6">
        {view.isEmpty && (
          <div className="p-6 rounded-xl bg-white/5 border border-white/10 text-center">
            <Target className="w-10 h-10 text-primary mx-auto mb-3" />
            <h2 className="font-semibold mb-1">Aucune donnée pour l'instant</h2>
            <p className="text-sm text-gray-400">
              Crée une habitude ou termine une tâche : tes statistiques apparaîtront ici.
            </p>
          </div>
        )}

        {/* Séries */}
        <div className="grid grid-cols-2 gap-4">
          <div className="p-4 sm:p-6 rounded-xl bg-gradient-to-br from-orange-500/20 to-orange-500/5 border border-orange-500/20">
            <div className="flex items-center gap-2 mb-2">
              <Flame className="w-5 h-5 text-orange-400" />
              <h3 className="text-sm text-gray-400">Série actuelle</h3>
            </div>
            <p className="text-3xl font-bold text-white">{view.currentStreak}</p>
            <p className="text-xs text-gray-500 mt-1">jours actifs consécutifs</p>
          </div>

          <div className="p-4 sm:p-6 rounded-xl bg-gradient-to-br from-yellow-500/20 to-yellow-500/5 border border-yellow-500/20">
            <div className="flex items-center gap-2 mb-2">
              <Trophy className="w-5 h-5 text-yellow-400" />
              <h3 className="text-sm text-gray-400">Record</h3>
            </div>
            <p className="text-3xl font-bold text-white">{view.longestStreak}</p>
            <p className="text-xs text-gray-500 mt-1">meilleure série</p>
          </div>
        </div>

        {/* Totaux */}
        <div className="grid grid-cols-3 gap-3">
          <div className="p-4 rounded-xl bg-white/5 border border-white/10 text-center">
            <Zap className="w-5 h-5 text-primary mx-auto mb-1" />
            <p className="text-xl font-bold text-white">{view.totalXp}</p>
            <p className="text-[11px] text-gray-400">XP total</p>
          </div>
          <div className="p-4 rounded-xl bg-white/5 border border-white/10 text-center">
            <CheckCircle2 className="w-5 h-5 text-green-400 mx-auto mb-1" />
            <p className="text-xl font-bold text-white">{view.totalTasksCompleted}</p>
            <p className="text-[11px] text-gray-400">tâches terminées</p>
          </div>
          <div className="p-4 rounded-xl bg-white/5 border border-white/10 text-center">
            <Scroll className="w-5 h-5 text-accent mx-auto mb-1" />
            <p className="text-xl font-bold text-white">{view.questsClaimed}</p>
            <p className="text-[11px] text-gray-400">quêtes réclamées</p>
          </div>
        </div>

        {/* Aujourd'hui */}
        <div className="p-6 rounded-xl bg-white/5 border border-white/10">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-3">
              <Calendar className="w-6 h-6 text-primary" />
              <h3 className="font-semibold">Aujourd'hui</h3>
            </div>
            <span className="text-2xl font-bold text-white">{view.todayRate}%</span>
          </div>
          <div className="h-3 bg-white/5 rounded-full overflow-hidden">
            <div
              className="h-full bg-gradient-to-r from-primary to-accent transition-all duration-500"
              style={{ width: `${view.todayRate}%` }}
            />
          </div>
          <p className="text-sm text-gray-400 mt-2">
            {view.habitsToday} / {view.habitCount} habitudes validées
          </p>
        </div>

        {/* XP sur la période */}
        <div className="p-6 rounded-xl bg-white/5 border border-white/10">
          <div className="flex items-center justify-between gap-3 mb-6 flex-wrap">
            <div className="flex items-center gap-3">
              <TrendingUp className="w-6 h-6 text-secondary" />
              <h3 className="font-semibold">XP · {period} derniers jours</h3>
            </div>
            <div className="flex rounded-lg border border-white/10 overflow-hidden" role="group" aria-label="Période">
              {([7, 30] as const).map(p => (
                <button
                  key={p}
                  onClick={() => setPeriod(p)}
                  aria-pressed={period === p}
                  className={`px-3 py-1 text-xs font-semibold transition-colors ${
                    period === p ? 'bg-primary text-white' : 'text-gray-400 hover:bg-white/5'
                  }`}
                >
                  {p} j
                </button>
              ))}
            </div>
          </div>

          <div className={`flex items-end justify-between h-32 ${period === 30 ? 'gap-0.5' : 'gap-2'}`}>
            {view.days.map((day, index) => (
              <div
                key={day.date}
                className="flex-1 min-w-0 flex flex-col items-center gap-2"
                title={`${day.date} : ${day.xp} XP, ${day.habitsCompleted} habitude(s), ${day.tasksCompleted} tâche(s)`}
              >
                <div className="w-full flex flex-col justify-end h-24">
                  <div
                    className="w-full bg-gradient-to-t from-primary to-secondary rounded-t transition-all duration-500"
                    style={{ height: `${Math.round((day.xp / maxDayXp) * 100)}%` }}
                  />
                </div>
                <span className="text-[10px] text-gray-500 truncate">
                  {period === 30 ? (index % 5 === 4 ? dayLabel(day.date, true) : ' ') : dayLabel(day.date, false)}
                </span>
              </div>
            ))}
          </div>
          <p className="text-sm text-gray-400 mt-3">{view.periodXp} XP gagnés sur la période</p>
        </div>

        {/* Par domaine */}
        {view.domainRows.length > 0 && (
          <div className="p-6 rounded-xl bg-white/5 border border-white/10">
            <h3 className="font-semibold mb-4">Actions validées par domaine</h3>
            <div className="space-y-3">
              {view.domainRows.map(row => (
                <div key={row.domain} className="flex items-center gap-3">
                  <span className="flex-1 text-sm text-gray-300">{row.label}</span>
                  <span className="text-sm font-semibold text-white">{row.count}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Détail par habitude */}
        {view.habitRows.length > 0 && (
          <div className="p-6 rounded-xl bg-white/5 border border-white/10">
            <div className="flex items-center gap-3 mb-4">
              <Target className="w-6 h-6 text-primary" />
              <h3 className="font-semibold">Habitudes · {period} derniers jours</h3>
            </div>
            <div className="space-y-4">
              {view.habitRows.map(({ habit, completedInPeriod, totalCompleted, periodRate }) => (
                <div key={habit.id} className="p-4 rounded-lg bg-white/5 border border-white/10">
                  <div className="flex items-center justify-between gap-3 mb-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-3 h-3 rounded-full flex-shrink-0" style={{ backgroundColor: habit.color }} />
                      <div className="min-w-0">
                        <h4 className="font-semibold text-white truncate">{habit.name}</h4>
                        <p className="text-xs text-gray-400">
                          {habit.objective} {habit.unit} · {totalCompleted} validation{totalCompleted > 1 ? 's' : ''} au total
                        </p>
                      </div>
                    </div>
                    <div className="text-right flex-shrink-0">
                      <p className="text-xl font-bold text-white">{periodRate}%</p>
                      <p className="text-xs text-gray-400">{completedInPeriod} / {period} j</p>
                    </div>
                  </div>
                  <div className="h-2 bg-white/5 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-gradient-to-r from-primary to-accent transition-all duration-500"
                      style={{ width: `${periodRate}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Badges obtenus */}
        {badges.length > 0 && (
          <div className="p-6 rounded-[2rem] bg-card border border-border shadow-sm">
            <div className="flex items-center gap-3 mb-6">
              <div className="p-2 rounded-xl bg-primary/10">
                <Award className="w-6 h-6 text-primary" />
              </div>
              <h3 className="text-lg font-black tracking-tight">Badges obtenus</h3>
            </div>
            <div className="grid grid-cols-2 gap-4">
              {badges.map(badge => {
                const definition = getBadgeDefinition(badge.type);
                if (!definition) return null;
                return (
                  <motion.div
                    key={badge.id}
                    initial={{ scale: 0.9, opacity: 0 }}
                    animate={{ scale: 1, opacity: 1 }}
                    className={`p-5 rounded-3xl bg-gradient-to-br ${definition.color} border border-white/20 text-center shadow-lg`}
                  >
                    <div className="text-4xl mb-3">{definition.icon}</div>
                    <h4 className="font-black text-white text-sm mb-1 leading-tight">{definition.name}</h4>
                    <p className="text-[10px] text-white/80 leading-tight">{definition.description}</p>
                  </motion.div>
                );
              })}
            </div>
          </div>
        )}

        {/* Badges à débloquer */}
        <div className="p-6 rounded-[2rem] bg-card border border-border shadow-sm">
          <div className="flex items-center gap-3 mb-6">
            <div className="p-2 rounded-xl bg-muted">
              <Trophy className="w-6 h-6 text-muted-foreground" />
            </div>
            <div className="flex-1">
              <h3 className="text-lg font-black tracking-tight">Prochains défis</h3>
              <p className="text-xs text-muted-foreground">Continue pour tous les débloquer</p>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-4">
            {BADGE_DEFINITIONS.filter(def => !HIDDEN_LOCKED_BADGES.has(def.type) && !badges.some(b => b.type === def.type)).map(definition => (
              <div
                key={definition.type}
                className="p-5 rounded-3xl bg-muted/30 border border-border/50 text-center grayscale opacity-60"
              >
                <div className="text-4xl mb-3 opacity-40">{definition.icon}</div>
                <h4 className="font-bold text-foreground text-sm mb-1 leading-tight">{definition.name}</h4>
                <p className="text-[10px] text-muted-foreground leading-tight">{definition.description}</p>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
