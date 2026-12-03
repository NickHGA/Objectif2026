import { Badge, Habit, HabitLog, Task, XPEvent } from '../types';
import type { Quest } from '../types/quests';
import { ArrowLeft, Flame, Trophy, TrendingUp, Calendar, Target, Award, Zap, CheckCircle2, Scroll, Layers, Lock } from 'lucide-react';
import { useMemo, useState, type ReactNode } from 'react';
import { motion } from 'framer-motion';
import { getTodayDate } from '../utils/dateUtils';
import { buildStatisticsView } from '../utils/statisticsModel';
import { getBadgeDefinition, BADGE_DEFINITIONS } from '../utils/badgeUtils';
import { SystemPanel, SystemProgress } from './system';
import { cn } from './ui/utils';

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

const dayLabel = (dateKey: string, short: boolean): string => {
  const [y, m, d] = dateKey.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return short
    ? String(d)
    : date.toLocaleDateString('fr-FR', { timeZone: 'UTC', weekday: 'short' }).replace('.', '');
};

const fullDayLabel = (dateKey: string): string => {
  const [y, m, d] = dateKey.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('fr-FR', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long' });
};

type Tone = 'cyan' | 'purple' | 'gold' | 'orange' | 'emerald';

const toneStyles: Record<Tone, { icon: string; border: string; glow: string }> = {
  cyan: { icon: 'text-[#00E5FF] bg-[#00E5FF]/10 border-[#00E5FF]/30', border: 'border-[#00E5FF]/25', glow: 'from-[#00E5FF]/10' },
  purple: { icon: 'text-[#C084FC] bg-[#A855F7]/10 border-[#A855F7]/30', border: 'border-[#A855F7]/25', glow: 'from-[#A855F7]/10' },
  gold: { icon: 'text-[#F5C451] bg-[#F5C451]/10 border-[#F5C451]/30', border: 'border-[#F5C451]/25', glow: 'from-[#F5C451]/10' },
  orange: { icon: 'text-orange-400 bg-orange-500/10 border-orange-500/30', border: 'border-orange-500/25', glow: 'from-orange-500/10' },
  emerald: { icon: 'text-[#34D399] bg-emerald-500/10 border-emerald-500/30', border: 'border-emerald-500/25', glow: 'from-emerald-500/10' },
};

function StatTile({ icon, label, value, hint, tone, className }: {
  icon: ReactNode; label: string; value: number | string; hint?: string; tone: Tone; className?: string;
}) {
  const t = toneStyles[tone];
  return (
    <div className={cn('relative overflow-hidden rounded-xl border bg-gradient-to-br to-transparent bg-card/80 p-4', t.border, t.glow, className)}>
      <div className="flex items-center gap-2">
        <span className={cn('flex h-8 w-8 items-center justify-center rounded-lg border', t.icon)}>{icon}</span>
        <span className="text-[11px] font-bold uppercase tracking-wider text-[#94A3B8]">{label}</span>
      </div>
      <p className="mt-3 font-orbitron text-3xl font-black tabular-nums text-[#F8FAFC]">{value}</p>
      {hint && <p className="mt-0.5 text-xs text-[#94A3B8]">{hint}</p>}
    </div>
  );
}

export function Statistics({ habits, habitLogs, tasks, xpEvents, quests, archivedQuests, badges, onNavigate, today }: StatisticsProps) {
  const [period, setPeriod] = useState<7 | 30>(7);
  const todayKey = today ?? getTodayDate();
  const view = useMemo(
    () => buildStatisticsView({ habits, habitLogs, tasks, xpEvents, quests, archivedQuests }, todayKey, period),
    [habits, habitLogs, tasks, xpEvents, quests, archivedQuests, todayKey, period]
  );
  const maxDayXp = Math.max(1, ...view.days.map(d => d.xp));
  const maxDomain = Math.max(1, ...view.domainRows.map(r => r.count));
  const ownedBadges = badges.filter(b => getBadgeDefinition(b.type));
  const lockedBadges = BADGE_DEFINITIONS.filter(def => !HIDDEN_LOCKED_BADGES.has(def.type) && !badges.some(b => b.type === def.type));
  const totalBadges = ownedBadges.length + lockedBadges.length;

  const periodToggle = (
    <div className="flex rounded-lg border border-[#1E293B] bg-[#0D1020]/80 p-0.5" role="group" aria-label="Période">
      {([7, 30] as const).map(p => (
        <button
          key={p}
          type="button"
          onClick={() => setPeriod(p)}
          aria-pressed={period === p}
          className={cn(
            'min-w-[3rem] rounded-md px-3 py-1.5 font-orbitron text-[11px] font-bold transition-colors',
            period === p ? 'bg-[#00E5FF]/15 text-[#00E5FF] shadow-[inset_0_0_0_1px_rgba(0,229,255,0.4)]' : 'text-[#94A3B8] hover:text-[#E2E8F0]'
          )}
        >
          {p} j
        </button>
      ))}
    </div>
  );

  return (
    <div className="mx-auto max-w-5xl space-y-6 p-4 pb-24 sm:p-6 md:pb-6 text-foreground">
      {/* En-tête */}
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => onNavigate('dashboard')}
            aria-label="Retour au tableau de bord"
            className="rounded-lg p-2 text-[#94A3B8] transition-colors hover:bg-white/5 hover:text-[#F8FAFC] md:hidden"
          >
            <ArrowLeft className="h-5 w-5" />
          </button>
          <div className="space-y-1">
            <h1 className="text-2xl font-black tracking-tight text-[#F8FAFC] sm:text-3xl">Statistiques</h1>
            <p className="text-sm text-[#94A3B8]">Ta progression de chasseur, jour après jour.</p>
          </div>
        </div>
        {periodToggle}
      </header>

      {view.isEmpty && (
        <SystemPanel glow={false}>
          <div className="py-4 text-center">
            <Target className="mx-auto mb-3 h-10 w-10 text-[#00E5FF]" />
            <h2 className="mb-1 font-semibold text-[#F8FAFC]">Aucune donnée pour l'instant</h2>
            <p className="text-sm text-[#94A3B8]">
              Crée une habitude ou termine une tâche : tes statistiques apparaîtront ici.
            </p>
          </div>
        </SystemPanel>
      )}

      {/* Indicateurs clés */}
      <section aria-label="Indicateurs clés" className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <StatTile
          className="col-span-2 lg:col-span-1"
          tone="orange"
          icon={<Flame className="h-4 w-4" />}
          label="Série actuelle"
          value={view.currentStreak}
          hint="jours actifs consécutifs"
        />
        <StatTile tone="gold" icon={<Trophy className="h-4 w-4" />} label="Record" value={view.longestStreak} hint="meilleure série" />
        <StatTile tone="cyan" icon={<Zap className="h-4 w-4" />} label="XP total" value={view.totalXp} hint="depuis le début" />
        <StatTile tone="emerald" icon={<CheckCircle2 className="h-4 w-4" />} label="Tâches" value={view.totalTasksCompleted} hint="tâches terminées" />
        <StatTile tone="purple" icon={<Scroll className="h-4 w-4" />} label="Quêtes" value={view.questsClaimed} hint="quêtes réclamées" />
      </section>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        {/* XP sur la période */}
        <SystemPanel
          title={`XP · ${period} derniers jours`}
          icon={<TrendingUp className="h-4 w-4" />}
          badge={`${view.periodXp} XP`}
        >
          <div
            className={cn('relative flex h-44 items-end', period === 30 ? 'gap-[2px]' : 'gap-2 sm:gap-3')}
            role="img"
            aria-label={`XP par jour sur ${period} jours, ${view.periodXp} XP au total`}
          >
            {/* Lignes de repère discrètes */}
            <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 bottom-6 top-0 flex flex-col justify-between">
              <div className="border-t border-dashed border-white/5" />
              <div className="border-t border-dashed border-white/5" />
              <div className="border-t border-white/10" />
            </div>
            {view.days.map((day, index) => {
              const isToday = day.date === todayKey;
              const height = day.xp > 0 ? Math.max(4, Math.round((day.xp / maxDayXp) * 100)) : 0;
              const label = period === 30 ? ((view.days.length - 1 - index) % 5 === 0 ? dayLabel(day.date, true) : '') : dayLabel(day.date, false);
              return (
                <div key={day.date} className="group relative flex h-full min-w-0 flex-1 flex-col items-center">
                  <div className="relative flex w-full flex-1 flex-col justify-end pb-0">
                    {/* Infobulle */}
                    <div className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-1 hidden -translate-x-1/2 whitespace-nowrap rounded-lg border border-[#00E5FF]/30 bg-[#0D1020] px-2.5 py-1.5 text-[11px] text-[#E2E8F0] shadow-lg group-hover:block">
                      <p className="font-bold capitalize">{fullDayLabel(day.date)}</p>
                      <p><span className="font-bold tabular-nums">{day.xp}</span> XP · {day.habitsCompleted} hab. · {day.tasksCompleted} tâche{day.tasksCompleted > 1 ? 's' : ''}</p>
                    </div>
                    <div
                      className={cn(
                        'mx-auto w-full max-w-[36px] rounded-t-[4px] transition-all duration-500',
                        isToday
                          ? 'bg-gradient-to-t from-[#A855F7] to-[#C084FC] shadow-[0_0_12px_rgba(168,85,247,0.45)]'
                          : 'bg-gradient-to-t from-[#0891B2] to-[#00E5FF] group-hover:brightness-125'
                      )}
                      style={{ height: `${height}%` }}
                    />
                  </div>
                  <span className={cn('mt-2 h-4 truncate text-[10px] capitalize', isToday ? 'font-bold text-[#C084FC]' : 'text-[#64748B]')}>
                    {label}
                  </span>
                </div>
              );
            })}
          </div>
          <p className="mt-3 text-xs text-[#94A3B8]">
            <span className="font-bold text-[#E2E8F0]">{view.periodXp} XP</span> gagnés sur la période · meilleur jour : {Math.max(0, ...view.days.map(d => d.xp))} XP
          </p>
        </SystemPanel>

        <div className="space-y-6">
          {/* Aujourd'hui */}
          <SystemPanel title="Aujourd'hui" icon={<Calendar className="h-4 w-4" />} variant="cyan" glow={false}>
            <div className="mb-3 flex items-end justify-between">
              <p className="text-sm text-[#94A3B8]">
                {view.habitsToday} / {view.habitCount} habitudes validées
              </p>
              <span className="font-orbitron text-3xl font-black tabular-nums text-[#00E5FF]">{view.todayRate}%</span>
            </div>
            <SystemProgress value={view.todayRate} size="md" variant="cyan" label="Habitudes du jour" />
          </SystemPanel>

          {/* Par domaine */}
          {view.domainRows.length > 0 && (
            <SystemPanel title="Par domaine" subtitle="Actions validées" icon={<Layers className="h-4 w-4" />} variant="purple" glow={false}>
              <ul className="space-y-3">
                {view.domainRows.map(row => (
                  <li key={row.domain}>
                    <div className="mb-1 flex items-center justify-between text-sm">
                      <span className="text-[#CBD5E1]">{row.label}</span>
                      <span className="font-bold tabular-nums text-[#F8FAFC]">{row.count}</span>
                    </div>
                    <div className="h-1.5 overflow-hidden rounded-full bg-[#0D1020]">
                      <div className="h-full rounded-full bg-gradient-to-r from-[#A855F7] to-[#C084FC]" style={{ width: `${Math.round((row.count / maxDomain) * 100)}%` }} />
                    </div>
                  </li>
                ))}
              </ul>
            </SystemPanel>
          )}
        </div>
      </div>

      {/* Détail par habitude */}
      {view.habitRows.length > 0 && (
        <SystemPanel title={`Habitudes · ${period} derniers jours`} icon={<Target className="h-4 w-4" />} badge={`${view.habitRows.length}`}>
          <ul className="grid gap-3 md:grid-cols-2">
            {view.habitRows.map(({ habit, completedInPeriod, totalCompleted, periodRate }) => (
              <li key={habit.id} className="rounded-xl border border-[#1E293B] bg-[#0D1020]/60 p-4">
                <div className="mb-3 flex items-center justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="h-2.5 w-2.5 flex-shrink-0 rounded-full" style={{ backgroundColor: habit.color, boxShadow: `0 0 8px ${habit.color}` }} />
                    <div className="min-w-0">
                      <h4 className="truncate font-semibold text-[#F8FAFC]">{habit.name}</h4>
                      <p className="truncate text-xs text-[#94A3B8]">
                        {habit.objective} {habit.unit} · {totalCompleted} validation{totalCompleted > 1 ? 's' : ''} au total
                      </p>
                    </div>
                  </div>
                  <div className="flex-shrink-0 text-right">
                    <p className="font-orbitron text-lg font-black tabular-nums text-[#F8FAFC]">{periodRate}%</p>
                    <p className="text-[11px] text-[#94A3B8]">{completedInPeriod} / {period} j</p>
                  </div>
                </div>
                <SystemProgress value={periodRate} size="sm" variant={periodRate >= 75 ? 'emerald' : periodRate >= 40 ? 'cyan' : 'purple'} label={`Régularité ${habit.name}`} />
              </li>
            ))}
          </ul>
        </SystemPanel>
      )}

      {/* Badges */}
      <SystemPanel title="Badges" icon={<Award className="h-4 w-4" />} variant="gold" badge={`${ownedBadges.length} / ${totalBadges}`}>
        {ownedBadges.length > 0 && (
          <>
            <h4 className="mb-3 text-[11px] font-bold uppercase tracking-wider text-[#F5C451]">Badges obtenus</h4>
            <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
              {ownedBadges.map(badge => {
                const definition = getBadgeDefinition(badge.type)!;
                return (
                  <motion.div
                    key={badge.id}
                    initial={{ scale: 0.95, opacity: 0 }}
                    animate={{ scale: 1, opacity: 1 }}
                    className={`relative overflow-hidden rounded-xl border border-white/20 bg-gradient-to-br ${definition.color} p-4 text-center shadow-lg`}
                  >
                    <div className="mb-2 text-3xl">{definition.icon}</div>
                    <h5 className="mb-1 text-sm font-black leading-tight text-white">{definition.name}</h5>
                    <p className="text-[11px] leading-tight text-white/80">{definition.description}</p>
                  </motion.div>
                );
              })}
            </div>
          </>
        )}

        <h4 className="mb-1 text-[11px] font-bold uppercase tracking-wider text-[#94A3B8]">Prochains défis</h4>
        <p className="mb-3 text-xs text-[#64748B]">Continue pour tous les débloquer</p>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {lockedBadges.map(definition => (
            <div
              key={definition.type}
              className="relative rounded-xl border border-dashed border-[#1E293B] bg-[#0D1020]/50 p-4 text-center"
            >
              <Lock className="absolute right-2.5 top-2.5 h-3.5 w-3.5 text-[#475569]" aria-hidden="true" />
              <div className="mb-2 text-3xl opacity-40 grayscale">{definition.icon}</div>
              <h5 className="mb-1 text-sm font-bold leading-tight text-[#CBD5E1]">{definition.name}</h5>
              <p className="text-[11px] leading-tight text-[#64748B]">{definition.description}</p>
            </div>
          ))}
        </div>
      </SystemPanel>
    </div>
  );
}
