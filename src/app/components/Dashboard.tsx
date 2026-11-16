import { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { format } from 'date-fns';
import { fr } from 'date-fns/locale';
import {
  Flame,
  Zap,
  CheckCircle2,
  Circle,
  Plus,
  BookOpen,
  Settings,
  Target,
  FolderGit2,
  ListTodo,
  ExternalLink,
  ChevronRight,
  TrendingUp,
  History,
  Award,
  Sparkles,
} from 'lucide-react';
import { Habit, HabitLog, Task, Project, Goal, JournalEntry, XPEvent } from '../types';
import { calculateLevelInfo, DOMAIN_CONFIG } from '../utils/auraUtils';
import { getTodayDate } from '../utils/dateUtils';

interface DashboardProps {
  habits: Habit[];
  habitLogs: HabitLog[];
  tasks: Task[];
  projects: Project[];
  goals: Goal[];
  xpEvents: XPEvent[];
  todayJournal?: JournalEntry;
  onToggleHabit: (habitId: string) => void;
  onToggleTask: (taskId: string) => void;
  onAddTask: (name: string, domain: any) => void;
  onNavigate: (view: 'dashboard' | 'habits' | 'tasks' | 'projects' | 'stats' | 'calendar') => void;
  onOpenJournalModal: () => void;
  onOpenSettings: () => void;
  onOpenGoalModal: () => void;
}

export function Dashboard({
  habits,
  habitLogs,
  tasks,
  projects,
  goals,
  xpEvents,
  todayJournal,
  onToggleHabit,
  onToggleTask,
  onAddTask,
  onNavigate,
  onOpenJournalModal,
  onOpenSettings,
  onOpenGoalModal,
}: DashboardProps) {
  const today = getTodayDate();
  const levelInfo = calculateLevelInfo(xpEvents);

  // Habitudes du jour
  const todayHabitLogs = habitLogs.filter(l => l.date === today);
  const completedHabitsCount = habits.filter(h =>
    todayHabitLogs.some(l => l.habitId === h.id && l.completed)
  ).length;
  const habitCompletionRate = habits.length > 0 ? Math.round((completedHabitsCount / habits.length) * 100) : 0;

  // Tâches
  const completedTasksToday = tasks.filter(t => t.completed && t.completedAt?.startsWith(today)).length;
  const pendingTasks = tasks.filter(t => !t.completed);

  // Objectif actif
  const activeGoal = goals.find(g => g.status === 'active') || goals[0];

  // État local pour ajout rapide de tâche
  const [newTaskName, setNewTaskName] = useState('');
  const [newTaskDomain, setNewTaskDomain] = useState<any>('tech');
  const [showQuickAddTask, setShowQuickAddTask] = useState(false);

  const handleQuickAddTask = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTaskName.trim()) return;
    onAddTask(newTaskName.trim(), newTaskDomain);
    setNewTaskName('');
    setShowQuickAddTask(false);
  };

  return (
    <div className="min-h-screen bg-background text-foreground transition-colors duration-500 pb-28 sm:pb-12">
      {/* Top Header / Aura Level Bar */}
      <motion.div
        initial={{ y: -20, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        className="sticky top-0 z-30 glass-effect border-b border-border/50 bg-background/80 backdrop-blur-xl"
      >
        <div className="max-w-4xl mx-auto px-4 sm:px-8 py-4 sm:py-5">
          <div className="flex items-center justify-between">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <h1 className="text-2xl sm:text-3xl font-black tracking-tight text-foreground leading-none">
                  AURA
                </h1>
                <span className="text-[10px] sm:text-xs font-black uppercase px-2 py-0.5 rounded-full bg-primary/10 text-primary border border-primary/20">
                  Niv. {levelInfo.level}
                </span>
                <span className="hidden sm:inline text-xs font-semibold text-muted-foreground">
                  • {levelInfo.rankTitle}
                </span>
              </div>
              <p className="text-[11px] sm:text-xs font-medium text-muted-foreground">
                {format(new Date(), 'EEEE d MMMM yyyy', { locale: fr })}
              </p>
            </div>

            {/* Quick Action Buttons */}
            <div className="flex items-center gap-2">
              <button
                onClick={() => onNavigate('stats')}
                className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-muted/80 hover:bg-primary/10 hover:text-primary transition-all active:scale-95 text-xs font-bold"
                title="XP & Aura"
              >
                <Zap className="w-4 h-4 text-amber-500 fill-amber-500" />
                <span>{levelInfo.totalXP} XP</span>
              </button>

              <button
                onClick={() => onNavigate('calendar')}
                className="p-2 sm:p-2.5 rounded-xl bg-muted/80 hover:bg-secondary/10 text-foreground transition-all active:scale-95"
                title="Calendrier & Journal"
              >
                <History className="w-4 h-4 sm:w-5 sm:h-5" />
              </button>

              <button
                onClick={onOpenSettings}
                className="p-2 sm:p-2.5 rounded-xl bg-muted/80 hover:bg-accent/10 text-foreground transition-all active:scale-95"
                title="Paramètres"
              >
                <Settings className="w-4 h-4 sm:w-5 sm:h-5" />
              </button>
            </div>
          </div>

          {/* XP Progress Bar */}
          <div className="mt-4 space-y-1.5">
            <div className="flex items-center justify-between text-[11px] font-semibold text-muted-foreground">
              <span className="flex items-center gap-1 text-foreground font-bold">
                <Sparkles className="w-3.5 h-3.5 text-primary" />
                Progression Niveau {levelInfo.level + 1}
              </span>
              <span>
                {levelInfo.xpInCurrentLevel} / {levelInfo.xpNeededForNextLevel} XP ({levelInfo.progressPercent}%)
              </span>
            </div>
            <div className="h-2.5 bg-muted rounded-full overflow-hidden p-0.5 shadow-inner">
              <motion.div
                className={`h-full rounded-full bg-gradient-to-r ${levelInfo.rankColor}`}
                initial={{ width: 0 }}
                animate={{ width: `${levelInfo.progressPercent}%` }}
                transition={{ duration: 0.8, ease: 'easeOut' }}
              />
            </div>
          </div>
        </div>
      </motion.div>

      <div className="max-w-4xl mx-auto px-4 sm:px-8 py-6 space-y-8">
        {/* Résumé Métriques rapides */}
        <div className="grid grid-cols-3 gap-3 sm:gap-4">
          <div className="p-4 rounded-2xl bg-card border border-border/60 shadow-sm flex flex-col justify-between">
            <span className="text-[11px] sm:text-xs font-bold uppercase tracking-wider text-muted-foreground">
              Habitudes
            </span>
            <div className="mt-2 flex items-baseline justify-between">
              <span className="text-xl sm:text-2xl font-black text-foreground">
                {completedHabitsCount}/{habits.length}
              </span>
              <span className="text-xs font-bold text-primary">{habitCompletionRate}%</span>
            </div>
          </div>

          <div className="p-4 rounded-2xl bg-card border border-border/60 shadow-sm flex flex-col justify-between">
            <span className="text-[11px] sm:text-xs font-bold uppercase tracking-wider text-muted-foreground">
              Tâches terminées
            </span>
            <div className="mt-2 flex items-baseline justify-between">
              <span className="text-xl sm:text-2xl font-black text-foreground">
                {completedTasksToday}
              </span>
              <span className="text-xs font-semibold text-muted-foreground">
                {pendingTasks.length} restantes
              </span>
            </div>
          </div>

          <div className="p-4 rounded-2xl bg-card border border-border/60 shadow-sm flex flex-col justify-between">
            <span className="text-[11px] sm:text-xs font-bold uppercase tracking-wider text-muted-foreground">
              Projets Actifs
            </span>
            <div className="mt-2 flex items-baseline justify-between">
              <span className="text-xl sm:text-2xl font-black text-foreground">
                {projects.filter(p => p.status === 'active').length}
              </span>
              <button
                onClick={() => onNavigate('projects')}
                className="text-xs font-bold text-blue-500 hover:underline flex items-center"
              >
                Voir <ChevronRight className="w-3 h-3 ml-0.5" />
              </button>
            </div>
          </div>
        </div>

        {/* Objectif Stratégique Actif */}
        {activeGoal && (
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            className="p-5 sm:p-6 rounded-3xl bg-gradient-to-br from-primary/10 via-card to-card border border-primary/20 shadow-sm relative overflow-hidden"
          >
            <div className="flex items-start justify-between gap-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <Target className="w-4 h-4 text-primary" />
                  <span className="text-xs font-black uppercase tracking-wider text-primary">
                    Objectif en cours • {activeGoal.type === 'weekly' ? 'Hebdomadaire' : 'Stratégique'}
                  </span>
                </div>
                <h3 className="text-lg sm:text-xl font-black text-foreground">
                  {activeGoal.title}
                </h3>
                {activeGoal.description && (
                  <p className="text-xs sm:text-sm text-muted-foreground">
                    {activeGoal.description}
                  </p>
                )}
              </div>
              <button
                onClick={onOpenGoalModal}
                className="text-xs font-bold px-3 py-1.5 rounded-xl bg-primary/10 text-primary hover:bg-primary/20 transition-all shrink-0"
              >
                Gérer
              </button>
            </div>

            {/* Jalons (Milestones) */}
            {activeGoal.milestones && activeGoal.milestones.length > 0 && (
              <div className="mt-4 pt-4 border-t border-border/40 grid grid-cols-1 sm:grid-cols-2 gap-2">
                {activeGoal.milestones.map(m => (
                  <div key={m.id} className="flex items-center gap-2 text-xs">
                    {m.achieved ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                    ) : (
                      <Circle className="w-4 h-4 text-muted-foreground/60 shrink-0" />
                    )}
                    <span className={m.achieved ? 'line-through text-muted-foreground' : 'text-foreground'}>
                      {m.title}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </motion.div>
        )}

        {/* SECTION 1: HABITUDES DU JOUR */}
        <section className="space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Flame className="w-5 h-5 text-orange-500" />
              <h2 className="text-lg sm:text-xl font-black tracking-tight text-foreground">
                Habitudes du jour
              </h2>
            </div>
            <button
              onClick={() => onNavigate('habits')}
              className="text-xs font-bold text-primary hover:underline flex items-center gap-1"
            >
              Gérer les habitudes <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
            {habits.map(habit => {
              const isCompleted = todayHabitLogs.some(
                l => l.habitId === habit.id && l.completed
              );
              const domainMeta = DOMAIN_CONFIG[habit.domain] || DOMAIN_CONFIG.personal;

              return (
                <motion.div
                  key={habit.id}
                  whileHover={{ scale: 1.01 }}
                  whileTap={{ scale: 0.99 }}
                  onClick={() => onToggleHabit(habit.id)}
                  className={`cursor-pointer p-4 rounded-2xl border transition-all flex items-center justify-between gap-4 select-none ${
                    isCompleted
                      ? 'bg-emerald-500/10 border-emerald-500/30'
                      : 'bg-card border-border/70 hover:border-border'
                  }`}
                >
                  <div className="flex items-center gap-3.5 min-w-0">
                    <button
                      type="button"
                      className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 transition-transform ${
                        isCompleted
                          ? 'bg-emerald-500 text-white shadow-md'
                          : 'bg-muted text-muted-foreground hover:bg-muted/80'
                      }`}
                    >
                      {isCompleted ? (
                        <CheckCircle2 className="w-5 h-5" />
                      ) : (
                        <Circle className="w-5 h-5" />
                      )}
                    </button>

                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <h4
                          className={`text-sm font-bold truncate ${
                            isCompleted ? 'line-through text-muted-foreground' : 'text-foreground'
                          }`}
                        >
                          {habit.name}
                        </h4>
                      </div>
                      <div className="flex items-center gap-2 mt-0.5">
                        <span
                          className={`text-[10px] font-semibold px-2 py-0.5 rounded-md border ${domainMeta.bg}`}
                        >
                          {domainMeta.icon} {domainMeta.label}
                        </span>
                        <span className="text-[11px] text-muted-foreground">
                          {habit.objective} {habit.unit}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="text-right shrink-0">
                    <span
                      className={`text-xs font-black ${
                        isCompleted ? 'text-emerald-500' : 'text-muted-foreground'
                      }`}
                    >
                      {isCompleted ? '+15 XP' : '0 XP'}
                    </span>
                  </div>
                </motion.div>
              );
            })}
          </div>
        </section>

        {/* SECTION 2: TÂCHES PRIORITAIRES (TASKS) */}
        <section className="space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <ListTodo className="w-5 h-5 text-blue-500" />
              <h2 className="text-lg sm:text-xl font-black tracking-tight text-foreground">
                Tâches & Actions
              </h2>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={() => setShowQuickAddTask(!showQuickAddTask)}
                className="text-xs font-bold px-3 py-1.5 rounded-xl bg-primary text-primary-foreground hover:opacity-90 transition-all flex items-center gap-1"
              >
                <Plus className="w-3.5 h-3.5" />
                Ajouter
              </button>
              <button
                onClick={() => onNavigate('tasks')}
                className="text-xs font-bold text-muted-foreground hover:text-foreground"
              >
                Tout voir
              </button>
            </div>
          </div>

          {/* Formulaire ajout rapide */}
          <AnimatePresence>
            {showQuickAddTask && (
              <motion.form
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                exit={{ opacity: 0, height: 0 }}
                onSubmit={handleQuickAddTask}
                className="p-4 rounded-2xl bg-card border border-primary/30 shadow-md space-y-3"
              >
                <input
                  type="text"
                  placeholder="Intitulé de la tâche..."
                  value={newTaskName}
                  onChange={e => setNewTaskName(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-muted/50 border border-border text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary"
                  autoFocus
                />
                <div className="flex items-center justify-between">
                  <select
                    value={newTaskDomain}
                    onChange={e => setNewTaskDomain(e.target.value as any)}
                    className="px-3 py-1.5 rounded-xl bg-muted border border-border text-xs font-medium text-foreground focus:outline-none"
                  >
                    <option value="tech">💻 Tech & Code</option>
                    <option value="english">🌍 Anglais</option>
                    <option value="sport">⚡ Sport</option>
                    <option value="finance">📈 Finance</option>
                    <option value="university">🎓 Études</option>
                    <option value="personal">🎯 Personnel</option>
                  </select>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setShowQuickAddTask(false)}
                      className="px-3 py-1.5 rounded-xl bg-muted text-xs font-bold text-muted-foreground hover:bg-muted/80"
                    >
                      Annuler
                    </button>
                    <button
                      type="submit"
                      className="px-3 py-1.5 rounded-xl bg-primary text-primary-foreground text-xs font-bold hover:opacity-90"
                    >
                      Créer (+25 XP)
                    </button>
                  </div>
                </div>
              </motion.form>
            )}
          </AnimatePresence>

          <div className="space-y-2">
            {tasks.slice(0, 5).map(task => {
              const domainMeta = DOMAIN_CONFIG[task.domain] || DOMAIN_CONFIG.personal;
              return (
                <div
                  key={task.id}
                  onClick={() => onToggleTask(task.id)}
                  className={`cursor-pointer p-3.5 rounded-2xl border transition-all flex items-center justify-between gap-3 ${
                    task.completed
                      ? 'bg-muted/40 border-border/40 text-muted-foreground'
                      : 'bg-card border-border/70 hover:border-border text-foreground'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <button
                      type="button"
                      className={`w-5 h-5 rounded-md flex items-center justify-center shrink-0 border ${
                        task.completed
                          ? 'bg-primary border-primary text-white'
                          : 'border-muted-foreground/40 hover:border-primary'
                      }`}
                    >
                      {task.completed && <CheckCircle2 className="w-4 h-4" />}
                    </button>
                    <div className="min-w-0">
                      <p
                        className={`text-sm font-semibold truncate ${
                          task.completed ? 'line-through text-muted-foreground' : 'text-foreground'
                        }`}
                      >
                        {task.name}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <span
                      className={`text-[10px] font-semibold px-2 py-0.5 rounded-md border ${domainMeta.bg}`}
                    >
                      {domainMeta.icon} {domainMeta.label}
                    </span>
                    <span className="text-[11px] font-bold text-primary">
                      {task.completed ? 'Fait' : '+25 XP'}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* SECTION 3: PROJETS ACTIFS */}
        <section className="space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <FolderGit2 className="w-5 h-5 text-indigo-500" />
              <h2 className="text-lg sm:text-xl font-black tracking-tight text-foreground">
                Projets prioritaires
              </h2>
            </div>
            <button
              onClick={() => onNavigate('projects')}
              className="text-xs font-bold text-primary hover:underline flex items-center gap-1"
            >
              Tous les projets <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {projects.slice(0, 2).map(project => (
              <div
                key={project.id}
                className="p-5 rounded-3xl bg-card border border-border/70 shadow-sm space-y-4 flex flex-col justify-between"
              >
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="font-bold text-base text-foreground">{project.name}</h3>
                    <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-500 border border-emerald-500/20">
                      {project.status}
                    </span>
                  </div>
                  <p className="text-xs text-muted-foreground line-clamp-2">
                    {project.description}
                  </p>
                </div>

                <div className="space-y-3">
                  {/* Progress bar */}
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-xs font-bold">
                      <span className="text-muted-foreground">Progression</span>
                      <span className="text-primary">{project.progression}%</span>
                    </div>
                    <div className="h-2 bg-muted rounded-full overflow-hidden">
                      <div
                        className="h-full bg-primary rounded-full transition-all duration-500"
                        style={{ width: `${project.progression}%` }}
                      />
                    </div>
                  </div>

                  {/* Tech stack */}
                  <div className="flex flex-wrap gap-1.5">
                    {project.technologies.slice(0, 4).map(tech => (
                      <span
                        key={tech}
                        className="text-[10px] font-medium px-2 py-0.5 rounded-md bg-muted text-muted-foreground"
                      >
                        {tech}
                      </span>
                    ))}
                  </div>

                  {/* Links */}
                  {(project.githubUrl || project.deploymentUrl) && (
                    <div className="flex items-center gap-3 pt-2 text-xs font-bold">
                      {project.githubUrl && (
                        <a
                          href={project.githubUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="text-muted-foreground hover:text-foreground flex items-center gap-1"
                        >
                          GitHub <ExternalLink className="w-3 h-3" />
                        </a>
                      )}
                      {project.deploymentUrl && (
                        <a
                          href={project.deploymentUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="text-blue-500 hover:underline flex items-center gap-1"
                        >
                          Démo live <ExternalLink className="w-3 h-3" />
                        </a>
                      )}
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* SECTION 4: JOURNAL & RÉFLEXION DU JOUR */}
        <section>
          <button
            onClick={onOpenJournalModal}
            className={`w-full py-4 px-6 rounded-2xl border transition-all flex items-center justify-between gap-4 font-bold text-sm ${
              todayJournal
                ? 'bg-emerald-500/10 border-emerald-500/20 text-emerald-600 dark:text-emerald-400'
                : 'bg-card border-dashed border-border hover:border-primary/50 text-muted-foreground hover:text-foreground'
            }`}
          >
            <div className="flex items-center gap-3">
              <BookOpen className="w-5 h-5 text-primary" />
              <span>
                {todayJournal
                  ? `Journal du jour complété (${todayJournal.mood || 'bonne humeur'})`
                  : 'Rédiger le journal de bord du jour (+20 XP)'}
              </span>
            </div>
            <span className="text-xs font-black uppercase text-primary">
              {todayJournal ? 'Modifier' : 'Écrire'}
            </span>
          </button>
        </section>
      </div>
    </div>
  );
}
