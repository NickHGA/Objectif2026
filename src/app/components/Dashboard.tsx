import React, { useState, useMemo } from 'react';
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
  Target,
  FolderGit2,
  ListTodo,
  ExternalLink,
  ChevronRight,
  Sparkles,
  Calendar,
  Clock,
  Shield,
  Layers,
  Award,
  Settings,
} from 'lucide-react';
import { Habit, HabitLog, Task, Project, Goal, JournalEntry, XPEvent, Quest } from '../types';
import { calculateLevelInfo, calculateHunterRank, DOMAIN_CONFIG } from '../utils/auraUtils';
import { getTodayDate, getDaysDifference } from '../utils/dateUtils';
import { SystemPanel } from './system/SystemPanel';
import { SystemCard } from './system/SystemCard';
import { SystemProgress } from './system/SystemProgress';
import { SystemBadge } from './system/SystemBadge';
import { SystemButton } from './system/SystemButton';
import { cn } from './ui/utils';
import { notifyMutationFailure, notifyClaimOutcome } from '../utils/storageNotifications';
import { countLiveProposals } from '../utils/questBoardModel';

/** Issue d'une réclamation de quête (forme retournée par claimQuestTransaction). */
export interface ClaimQuestOutcome {
  success: boolean;
  error?: string;
  result?: { bonusXp?: number; auraShardsAwarded?: number; cosmeticsAwarded?: string[] };
}

export interface DashboardProps {
  habits: Habit[];
  habitLogs: HabitLog[];
  tasks: Task[];
  projects: Project[];
  goals: Goal[];
  xpEvents: XPEvent[];
  quests?: Quest[];
  todayJournal?: JournalEntry;
  onToggleHabit: (habitId: string) => void;
  onToggleTask: (taskId: string) => void;
  onAddTask: (name: string, domain: any) => void;
  onNavigate: (view: 'dashboard' | 'quests' | 'habits' | 'tasks' | 'projects' | 'stats' | 'calendar') => void;
  onOpenJournalModal: () => void;
  onOpenSettings: () => void;
  onOpenGoalModal: () => void;
  onClaimQuest?: (questId: string) => Promise<ClaimQuestOutcome>;
}

/**
 * Vérifie si un horodatage ISO correspond à la date locale d'aujourd'hui
 * (en respectant le fuseau horaire de l'utilisateur).
 */
function isTodayLocal(isoString?: string): boolean {
  if (!isoString) return false;
  try {
    const d = new Date(isoString);
    const now = new Date();
    return (
      d.getFullYear() === now.getFullYear() &&
      d.getMonth() === now.getMonth() &&
      d.getDate() === now.getDate()
    );
  } catch {
    return false;
  }
}

/**
 * Poids de tri déterministe pour les priorités d'objectifs (high > medium > low).
 */
const GOAL_PRIORITY_WEIGHT: Record<Goal['priority'], number> = {
  high: 3,
  medium: 2,
  low: 1,
};

/**
 * Configuration des libellés et badges de statut pour les projets.
 */
const PROJECT_STATUS_MAP: Record<Project['status'], { label: string; variant: 'emerald' | 'cyan' | 'purple' | 'default' }> = {
  active: { label: 'En cours', variant: 'emerald' },
  planning: { label: 'Planifié', variant: 'cyan' },
  'on-hold': { label: 'En pause', variant: 'purple' },
  completed: { label: 'Terminé', variant: 'default' },
};

export function Dashboard({
  habits,
  habitLogs,
  tasks,
  projects,
  goals,
  xpEvents,
  quests = [],
  todayJournal,
  onToggleHabit,
  onToggleTask,
  onAddTask,
  onNavigate,
  onOpenJournalModal,
  onOpenSettings,
  onOpenGoalModal,
  onClaimQuest,
}: DashboardProps) {
  const today = getTodayDate();

  // ── 0. GESTION DES QUÊTES DU SYSTÈME & RÉCLAMATION ──
  const [claimingQuestId, setClaimingQuestId] = useState<string | null>(null);

  const readyToClaimQuests = useMemo(() => {
    return (quests || []).filter(q => q.status === 'ready_to_claim');
  }, [quests]);

  const activeQuests = useMemo(() => {
    return (quests || []).filter(q => q.status === 'active');
  }, [quests]);

  // P1-05 : propositions en attente, accessibles depuis le Tableau des Quêtes
  const liveProposalsCount = useMemo(() => countLiveProposals(quests || []), [quests]);

  const handleClaim = async (questId: string) => {
    if (!onClaimQuest || claimingQuestId) return;
    setClaimingQuestId(questId);
    try {
      const outcome = await onClaimQuest(questId);
      notifyClaimOutcome(outcome, questId);
    } catch (err) {
      console.error('[QUEST CLAIM] Erreur inattendue pendant la réclamation', questId, err);
      notifyMutationFailure(err instanceof Error ? err.message : String(err));
    } finally {
      setClaimingQuestId(null);
    }
  };

  // ── 1. CALCULS XP & NIVEAU (FORMULES ORIGINALES RESPECTÉES) ──
  const levelInfo = calculateLevelInfo(xpEvents);
  const hunterRank = calculateHunterRank(levelInfo.level);

  // XP accumulé aujourd'hui (calculé sur la date locale de chaque XPEvent)
  const todayXP = useMemo(() => {
    return xpEvents
      .filter(ev => isTodayLocal(ev.timestamp))
      .reduce((acc, ev) => acc + (ev.value || 0), 0);
  }, [xpEvents]);

  // ── 2. HABITUDES & QUÊTES DU JOUR ──
  // Logique conforme à HabitManager.tsx : les habitudes quotidiennes ont frequency === 'daily'
  const todayHabitLogs = useMemo(() => {
    return habitLogs.filter(l => l.date === today);
  }, [habitLogs, today]);

  const scheduledHabitsToday = useMemo(() => {
    return habits.filter(h => h.frequency === 'daily');
  }, [habits]);

  // Habitudes affichées : toutes les quotidiennes + celles complétées exceptionnellement ce jour
  const displayedHabits = useMemo(() => {
    return habits.filter(h => {
      if (h.frequency === 'daily') return true;
      return todayHabitLogs.some(l => l.habitId === h.id && l.completed);
    });
  }, [habits, todayHabitLogs]);

  const completedScheduledHabits = useMemo(() => {
    return scheduledHabitsToday.filter(h =>
      todayHabitLogs.some(l => l.habitId === h.id && l.completed)
    );
  }, [scheduledHabitsToday, todayHabitLogs]);

  // Le dénominateur de progression respecte scrupuleusement les habitudes réellement programmées aujourd'hui
  const habitCompletionRate = scheduledHabitsToday.length > 0
    ? Math.round((completedScheduledHabits.length / scheduledHabitsToday.length) * 100)
    : 0;

  // ── 3. TÂCHES & MISSIONS EN COURS ──
  const completedTasksToday = useMemo(() => {
    return tasks.filter(t => t.completed && isTodayLocal(t.completedAt)).length;
  }, [tasks]);

  const pendingTasks = useMemo(() => {
    return tasks.filter(t => !t.completed);
  }, [tasks]);

  const displayedTasks = useMemo(() => {
    // Affiche jusqu'à 5 tâches : non terminées en premier, puis récemment terminées
    const pending = tasks.filter(t => !t.completed);
    const completed = tasks.filter(t => t.completed);
    return [...pending, ...completed].slice(0, 5);
  }, [tasks]);

  // Formulaire d'ajout rapide de tâche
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

  // ── 4. OBJECTIFS STRATÉGIQUES ──
  // Ne retenir strictement QUE les objectifs en statut 'active'
  const activeGoals = useMemo(() => {
    return goals.filter(g => g.status === 'active');
  }, [goals]);

  // Sélection déterministe parmi les objectifs actifs :
  // 1. Priorité la plus élevée (high > medium > low)
  // 2. Échéance la plus proche si définie (endDate croissante)
  // 3. undefined si aucun objectif actif (état vide garanti, aucun fallback sur des objectifs archivés/terminés)
  const primaryGoal = useMemo(() => {
    if (activeGoals.length === 0) return undefined;

    return [...activeGoals].sort((a, b) => {
      const priorityDiff = (GOAL_PRIORITY_WEIGHT[b.priority] || 2) - (GOAL_PRIORITY_WEIGHT[a.priority] || 2);
      if (priorityDiff !== 0) return priorityDiff;
      if (a.endDate && b.endDate) {
        return a.endDate.localeCompare(b.endDate);
      }
      return 0;
    })[0];
  }, [activeGoals]);

  // Calcul du taux d'avancement des jalons (milestones)
  const goalMilestonesProgress = useMemo(() => {
    if (!primaryGoal || !primaryGoal.milestones || primaryGoal.milestones.length === 0) {
      return 0;
    }
    const achieved = primaryGoal.milestones.filter(m => m.achieved).length;
    return Math.round((achieved / primaryGoal.milestones.length) * 100);
  }, [primaryGoal]);

  // ── 5. PROJETS ACTIFS (EN DÉVELOPPEMENT) ──
  // N'afficher QUE les projets en statut 'active' (aucun projet en pause, planifié ou terminé dans cette section)
  const activeProjects = useMemo(() => {
    return projects.filter(p => p.status === 'active').slice(0, 2);
  }, [projects]);

  // ── 6. TEXTES & DATES DU QUARTIER GÉNÉRAL ──
  const greeting = useMemo(() => {
    const hour = new Date().getHours();
    if (hour >= 5 && hour < 12) return 'Bonjour, Chasseur';
    if (hour >= 12 && hour < 18) return 'Bon après-midi, Chasseur';
    return 'Bonsoir, Chasseur';
  }, []);

  const formattedDate = useMemo(() => {
    const str = format(new Date(), 'EEEE d MMMM yyyy', { locale: fr });
    return str.charAt(0).toUpperCase() + str.slice(1);
  }, []);

  return (
    <div className="w-full max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6 sm:space-y-8 select-none transition-colors duration-500 font-sans">
      
      {/* ══════════════════════════════════════════════════════════════════
          SECTION A : EN-TÊTE DU QUARTIER GÉNÉRAL (HUNTER'S HQ)
         ══════════════════════════════════════════════════════════════════ */}
      <header className="relative flex flex-col md:flex-row md:items-center md:justify-between gap-4 pb-4 border-b border-border/50 min-w-0">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <span className="text-[10px] sm:text-xs font-black font-orbitron uppercase tracking-widest px-2.5 py-0.5 rounded-full bg-primary/10 text-primary border border-primary/25">
              QUARTIER GÉNÉRAL
            </span>
            <span className="flex items-center gap-1.5 text-[10px] font-bold font-orbitron text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 px-2 py-0.5 rounded-full">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
              SYSTEM ONLINE
            </span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-black font-orbitron tracking-tight text-foreground">
            {greeting}
          </h1>
          <p className="text-xs font-medium text-muted-foreground flex items-center gap-1.5">
            <Calendar className="w-3.5 h-3.5 text-primary/70 shrink-0" />
            <span>{formattedDate}</span>
          </p>
        </div>

        {/* Accès rapides discrets */}
        <div className="flex flex-wrap items-center gap-2 self-start md:self-auto min-w-0">
          <SystemButton
            variant="ghost"
            size="sm"
            onClick={() => onNavigate('stats')}
            leftIcon={<Zap className="w-3.5 h-3.5 text-amber-400" />}
            title="Consulter les statistiques d'XP"
          >
            {levelInfo.totalXP} XP
          </SystemButton>

          <SystemButton
            variant="ghost"
            size="sm"
            onClick={() => onNavigate('calendar')}
            leftIcon={<Clock className="w-3.5 h-3.5 text-primary" />}
            title="Ouvrir le calendrier & l'historique"
          >
            Historique
          </SystemButton>

          <SystemButton
            variant="ghost"
            size="sm"
            onClick={onOpenSettings}
            leftIcon={<Settings className="w-3.5 h-3.5" />}
            title="Paramètres de l'application"
          >
            Paramètres
          </SystemButton>
        </div>
      </header>

      {/* ══════════════════════════════════════════════════════════════════
          SECTION B : RÉSUMÉ DE PROGRESSION COMPACT (HUD RPG TACTIQUE)
         ══════════════════════════════════════════════════════════════════ */}
      <section aria-label="Télémétrie opérationnelle" className="space-y-3">
        {/* Barre compacte d'état de combat / discipline */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3">
          {/* 1. Rang & Niveau (compact) */}
          <div className="p-3 rounded-xl bg-card border border-border/60 shadow-xs flex items-center justify-between">
            <div className="min-w-0">
              <span className="text-[10px] font-bold font-orbitron uppercase tracking-wider text-muted-foreground block leading-tight break-words">
                Niveau Chasseur
              </span>
              <span className="text-base sm:text-lg font-black font-orbitron text-foreground">
                NIV. {levelInfo.level}
              </span>
            </div>
            <SystemBadge rank={hunterRank} size="sm">
              {hunterRank}
            </SystemBadge>
          </div>

          {/* 2. XP acquis aujourd'hui */}
          <div className="p-3 rounded-xl bg-card border border-border/60 shadow-xs flex items-center justify-between">
            <div className="min-w-0">
              <span className="text-[10px] font-bold font-orbitron uppercase tracking-wider text-muted-foreground block leading-tight break-words">
                Gain du Jour
              </span>
              <span className="text-base sm:text-lg font-black font-orbitron text-amber-400 tabular-nums">
                +{todayXP} XP
              </span>
            </div>
            <div className="p-1.5 rounded-lg bg-amber-500/10 text-amber-400 border border-amber-500/20 shrink-0">
              <Zap className="w-4 h-4" />
            </div>
          </div>

          {/* 3. Habitudes du jour */}
          <div className="p-3 rounded-xl bg-card border border-border/60 shadow-xs flex items-center justify-between">
            <div className="min-w-0">
              <span className="text-[10px] font-bold font-orbitron uppercase tracking-wider text-muted-foreground block leading-tight break-words">
                Habitudes du jour
              </span>
              <span className="text-base sm:text-lg font-black font-orbitron text-foreground tabular-nums">
                {completedScheduledHabits.length}/{scheduledHabitsToday.length}
              </span>
            </div>
            <div className="p-1.5 rounded-lg bg-orange-500/10 text-orange-400 border border-orange-500/20 shrink-0">
              <Flame className="w-4 h-4" />
            </div>
          </div>

          {/* 4. Missions en attente */}
          <div className="p-3 rounded-xl bg-card border border-border/60 shadow-xs flex items-center justify-between">
            <div className="min-w-0">
              <span className="text-[10px] font-bold font-orbitron uppercase tracking-wider text-muted-foreground block leading-tight break-words">
                Missions Actives
              </span>
              <span className="text-base sm:text-lg font-black font-orbitron text-foreground tabular-nums">
                {pendingTasks.length}
              </span>
            </div>
            <div className="p-1.5 rounded-lg bg-cyan-500/10 text-cyan-400 border border-cyan-500/20 shrink-0">
              <ListTodo className="w-4 h-4" />
            </div>
          </div>
        </div>

        {/* Rappel compact de progression XP sur mobile et tablette (lorsque le panneau droit est masqué) */}
        <div className="xl:hidden p-3 rounded-xl bg-card border border-border/50 space-y-1.5">
          <div className="flex items-center justify-between text-[11px] font-orbitron text-muted-foreground">
            <span className="font-bold text-foreground flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-primary" />
              Progression Niveau {levelInfo.level + 1}
            </span>
            <span className="tabular-nums font-mono text-[10px]">
              {levelInfo.xpInCurrentLevel} / {levelInfo.xpNeededForNextLevel} XP ({levelInfo.progressPercent}%)
            </span>
          </div>
          <SystemProgress
            value={levelInfo.xpInCurrentLevel}
            max={levelInfo.xpNeededForNextLevel}
            variant="cyan"
            size="sm"
            showValue={false}
          />
        </div>
      </section>

      {/* ══════════════════════════════════════════════════════════════════
          SECTION B.2 : QUÊTES DU SYSTÈME & RÉCOMPENSES (ALLOCATIONS XP)
         ══════════════════════════════════════════════════════════════════ */}
      {liveProposalsCount > 0 && (
        <button
          type="button"
          onClick={() => onNavigate('quests')}
          className="w-full flex items-center justify-between gap-3 rounded-2xl border border-[#00E5FF]/40 bg-[#00E5FF]/5 px-4 py-3 text-left transition-colors hover:bg-[#00E5FF]/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00E5FF]"
        >
          <span className="text-sm font-bold text-[#E2E8F0]">
            {liveProposalsCount} proposition{liveProposalsCount > 1 ? 's' : ''} de quête en attente
          </span>
          <span className="text-xs font-black uppercase tracking-widest text-[#00E5FF]">Tableau des Quêtes →</span>
        </button>
      )}

      {(readyToClaimQuests.length > 0 || activeQuests.length > 0) && (
        <SystemPanel
          variant={readyToClaimQuests.length > 0 ? 'gold' : 'purple'}
          icon={<Award className="w-4 h-4 text-amber-400" />}
          title="Quêtes du Système"
          subtitle="MISSIONS DU CHASSEUR & RÉCOMPENSES D'ALLOCATION"
          badge={
            readyToClaimQuests.length > 0
              ? `${readyToClaimQuests.length} prête(s) à réclamer`
              : `${activeQuests.length} active(s)`
          }
        >
          <div className="space-y-3">
            {/* 1. Quêtes prêtes à réclamer (mises en avant prioritaire) */}
            {readyToClaimQuests.map(quest => (
              <div
                key={quest.id}
                className="p-4 rounded-xl bg-amber-500/10 border-2 border-amber-500/50 shadow-lg shadow-amber-500/10 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4"
              >
                <div className="space-y-1.5 min-w-0">
                  <div className="flex items-center gap-2">
                    <SystemBadge rank={quest.rank} size="sm">
                      RANG {quest.rank}
                    </SystemBadge>
                    <span className="text-[10px] font-bold font-orbitron uppercase tracking-wider text-amber-400 bg-amber-500/10 border border-amber-500/30 px-2 py-0.5 rounded-full flex items-center gap-1">
                      <Sparkles className="w-3 h-3 text-amber-400 animate-pulse" />
                      ACCOMPLIE — PRÊTE À RÉCLAMER
                    </span>
                  </div>
                  <h4 className="text-sm sm:text-base font-black font-orbitron text-foreground">
                    {quest.title}
                  </h4>
                  <p className="text-xs text-muted-foreground line-clamp-2">
                    {quest.description}
                  </p>
                </div>

                <div className="flex items-center gap-3 shrink-0 self-end sm:self-center">
                  <div className="text-right">
                    <span className="text-[10px] font-bold font-orbitron text-muted-foreground uppercase block">
                      Récompense
                    </span>
                    <span className="text-sm font-black font-orbitron text-amber-400 tabular-nums">
                      +{quest.reward?.totalAnnouncedXp ?? 0} XP
                    </span>
                  </div>
                  <SystemButton
                    variant="gold"
                    size="sm"
                    loading={claimingQuestId === quest.id}
                    disabled={claimingQuestId !== null}
                    onClick={() => handleClaim(quest.id)}
                    leftIcon={<Sparkles className="w-3.5 h-3.5" />}
                  >
                    Réclamer
                  </SystemButton>
                </div>
              </div>
            ))}

            {/* 2. Quêtes actives en cours de progression */}
            {activeQuests.map(quest => (
              <div
                key={quest.id}
                className="p-3.5 rounded-xl bg-card border border-border/60 shadow-xs space-y-2.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <SystemBadge rank={quest.rank} size="sm">
                      {quest.rank}
                    </SystemBadge>
                    <h5 className="text-xs sm:text-sm font-bold text-foreground truncate">
                      {quest.title}
                    </h5>
                  </div>
                  <span className="text-xs font-black font-orbitron text-primary shrink-0 tabular-nums">
                    {quest.reward?.totalAnnouncedXp ?? 0} XP
                  </span>
                </div>

                {/* Progression des critères */}
                <div className="space-y-1.5 pt-1 border-t border-border/40">
                  {quest.criteria.map(crit => {
                    const activeCount = crit.contributions.filter(c => c.status === 'active').length;
                    const progressPercent = Math.min(100, Math.round((activeCount / crit.targetCount) * 100));
                    // P1-01 : entité ciblée supprimée -> critère inatteignable (progression acquise conservée)
                    const targetId = crit.constraints?.targetEntityId;
                    const targetPool: { id: string }[] | null =
                      crit.actionType === 'complete_habit' ? habits :
                      crit.actionType === 'complete_task' ? tasks :
                      crit.actionType === 'advance_project' ? projects : null;
                    const isUnreachable = !!targetId && !!targetPool && activeCount < crit.targetCount &&
                      !targetPool.some(e => e.id === targetId);
                    return (
                      <div key={crit.id} className="space-y-1">
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="text-muted-foreground">
                            {crit.category === 'action_only' ? '⚙️' : '⚡'} {crit.actionType} ({activeCount}/{crit.targetCount} {crit.unitLabel})
                            {isUnreachable && (
                              <span className="ml-2 font-bold text-amber-500">· cible supprimée, critère inatteignable</span>
                            )}
                          </span>
                          <span className="font-bold text-foreground tabular-nums">
                            {progressPercent}%
                          </span>
                        </div>
                        <SystemProgress
                          value={activeCount}
                          max={crit.targetCount}
                          variant={crit.category === 'action_only' ? 'cyan' : 'purple'}
                          size="sm"
                          showValue={false}
                        />
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </SystemPanel>
      )}

      {/* ══════════════════════════════════════════════════════════════════
          SECTION C : HABITUDES DU JOUR
         ══════════════════════════════════════════════════════════════════ */}
      <SystemPanel
        variant="purple"
        icon={<Flame className="w-4 h-4 text-purple-400" />}
        title="Habitudes du jour"
        subtitle="PILIERS DE DISCIPLINE & ROUTINE DU JOUR"
        badge={`${completedScheduledHabits.length}/${scheduledHabitsToday.length}`}
        action={
          <SystemButton
            variant="ghost"
            size="sm"
            onClick={() => onNavigate('habits')}
            rightIcon={<ChevronRight className="w-3.5 h-3.5" />}
          >
            Gérer
          </SystemButton>
        }
      >
        <div className="space-y-4">
          {/* Jauge globale d'accomplissement des habitudes du jour */}
          {scheduledHabitsToday.length > 0 && (
            <div className="space-y-1.5 pb-2 border-b border-border/40">
              <div className="flex items-center justify-between text-xs">
                <span className="font-bold font-orbitron text-[11px] text-muted-foreground uppercase tracking-wider">
                  Discipline Quotidienne
                </span>
                <span className="font-black font-orbitron text-xs text-primary tabular-nums">
                  {habitCompletionRate}%
                </span>
              </div>
              <SystemProgress
                value={completedScheduledHabits.length}
                max={scheduledHabitsToday.length}
                variant="purple"
                size="md"
                showValue={false}
                aria-label="Taux de complétion des habitudes du jour"
              />
            </div>
          )}

          {/* Liste des habitudes */}
          {displayedHabits.length === 0 ? (
            <div className="text-center py-8 px-4 rounded-xl border border-dashed border-border/60 bg-muted/20 space-y-2">
              <Flame className="w-8 h-8 mx-auto text-muted-foreground/40" />
              <p className="text-xs font-bold text-foreground">
                Aucune habitude programmée
              </p>
              <p className="text-[11px] text-muted-foreground">
                Définissez vos habitudes pour forger votre discipline et gagner de l'XP.
              </p>
              <SystemButton
                variant="secondary"
                size="sm"
                onClick={() => onNavigate('habits')}
                leftIcon={<Plus className="w-3.5 h-3.5" />}
                className="mt-2"
              >
                Créer une habitude
              </SystemButton>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {displayedHabits.map(habit => {
                const isCompleted = todayHabitLogs.some(
                  l => l.habitId === habit.id && l.completed
                );
                const domainMeta = DOMAIN_CONFIG[habit.domain] || DOMAIN_CONFIG.personal;

                return (
                  <SystemCard
                    key={habit.id}
                    variant={isCompleted ? 'completed' : 'interactive'}
                    accentColor="purple"
                    onClick={() => onToggleHabit(habit.id)}
                    aria-label={`Quête ${habit.name}, ${isCompleted ? 'terminée' : 'à faire'}`}
                  >
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        {/* Bouton rond d'état */}
                        <div
                          className={cn(
                            'w-7 h-7 rounded-lg flex items-center justify-center shrink-0 border transition-all',
                            isCompleted
                              ? 'bg-emerald-500 border-emerald-400 text-white shadow-xs'
                              : 'bg-muted/70 border-border text-muted-foreground'
                          )}
                        >
                          {isCompleted ? (
                            <CheckCircle2 className="w-4 h-4" />
                          ) : (
                            <Circle className="w-4 h-4 opacity-50" />
                          )}
                        </div>

                        <div className="min-w-0">
                          <h4
                            className={cn(
                              'text-xs sm:text-sm font-bold truncate transition-colors',
                              isCompleted
                                ? 'line-through text-muted-foreground'
                                : 'text-foreground'
                            )}
                          >
                            {habit.name}
                          </h4>
                          <div className="flex items-center gap-2 mt-0.5">
                            <span
                              className={cn(
                                'text-[9px] font-bold px-1.5 py-0.5 rounded border leading-none',
                                domainMeta.bg
                              )}
                            >
                              {domainMeta.icon} {domainMeta.label}
                            </span>
                            <span className="text-[10px] text-muted-foreground">
                              {habit.objective} {habit.unit}
                            </span>
                          </div>
                        </div>
                      </div>

                      {/* Récompense XP */}
                      <span
                        className={cn(
                          'text-xs font-black font-orbitron shrink-0 tabular-nums',
                          isCompleted ? 'text-emerald-400' : 'text-primary'
                        )}
                      >
                        {isCompleted ? '+15 XP' : '15 XP'}
                      </span>
                    </div>
                  </SystemCard>
                );
              })}
            </div>
          )}
        </div>
      </SystemPanel>

      {/* ══════════════════════════════════════════════════════════════════
          SECTION D : MISSIONS EN COURS (TÂCHES & ACTIONS)
         ══════════════════════════════════════════════════════════════════ */}
      <SystemPanel
        variant="cyan"
        icon={<ListTodo className="w-4 h-4 text-cyan-400" />}
        title="Missions Actives"
        subtitle="ACTIONS & OBJECTIFS OPÉRATIONNELS"
        badge={`${pendingTasks.length} active(s)`}
        action={
          <div className="flex items-center gap-1.5">
            <SystemButton
              variant="primary"
              size="sm"
              onClick={() => setShowQuickAddTask(!showQuickAddTask)}
              leftIcon={<Plus className="w-3.5 h-3.5" />}
            >
              Ajouter
            </SystemButton>
            <SystemButton
              variant="ghost"
              size="sm"
              onClick={() => onNavigate('tasks')}
              rightIcon={<ChevronRight className="w-3.5 h-3.5" />}
            >
              Toutes
            </SystemButton>
          </div>
        }
      >
        <div className="space-y-3">
          {/* Formulaire d'ajout rapide (repliable) */}
          <AnimatePresence>
            {showQuickAddTask && (
              <motion.form
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                exit={{ opacity: 0, height: 0 }}
                onSubmit={handleQuickAddTask}
                className="p-4 rounded-xl bg-card/90 border border-primary/40 shadow-lg space-y-3"
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-black font-orbitron text-primary uppercase tracking-wider">
                    Nouvelle Mission Tactique
                  </span>
                  <span className="text-[10px] font-bold text-muted-foreground font-orbitron">
                    +25 XP À L'ACCOMPLISSEMENT
                  </span>
                </div>

                <input
                  type="text"
                  placeholder="Intitulé de la mission..."
                  value={newTaskName}
                  onChange={e => setNewTaskName(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-muted/60 border border-border text-xs sm:text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                  autoFocus
                />

                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <select
                    value={newTaskDomain}
                    onChange={e => setNewTaskDomain(e.target.value as any)}
                    className="px-2.5 py-1.5 rounded-lg bg-muted border border-border text-xs font-semibold text-foreground focus:outline-none"
                  >
                    <option value="tech">💻 Tech & Code</option>
                    <option value="english">🌍 Anglais & Langues</option>
                    <option value="sport">⚡ Sport & Santé</option>
                    <option value="finance">📈 Finance & Carrière</option>
                    <option value="university">🎓 Études & Savoir</option>
                    <option value="personal">🎯 Vie Personnelle</option>
                  </select>

                  <div className="flex items-center gap-2">
                    <SystemButton
                      variant="ghost"
                      size="sm"
                      onClick={() => setShowQuickAddTask(false)}
                    >
                      Annuler
                    </SystemButton>
                    <SystemButton variant="primary" size="sm" type="submit">
                      Valider (+25 XP)
                    </SystemButton>
                  </div>
                </div>
              </motion.form>
            )}
          </AnimatePresence>

          {/* Liste des tâches */}
          {displayedTasks.length === 0 ? (
            <div className="text-center py-8 px-4 rounded-xl border border-dashed border-border/60 bg-muted/20 space-y-2">
              <CheckCircle2 className="w-8 h-8 mx-auto text-emerald-400/50" />
              <p className="text-xs font-bold text-foreground">
                Toutes les missions opérationnelles sont accomplies
              </p>
              <p className="text-[11px] text-muted-foreground">
                Aucune mission en attente. Ajoutez une tâche pour continuer à progresser.
              </p>
              <SystemButton
                variant="primary"
                size="sm"
                onClick={() => setShowQuickAddTask(true)}
                leftIcon={<Plus className="w-3.5 h-3.5" />}
                className="mt-2"
              >
                Nouvelle mission
              </SystemButton>
            </div>
          ) : (
            <div className="space-y-2">
              {displayedTasks.map(task => {
                const domainMeta = DOMAIN_CONFIG[task.domain] || DOMAIN_CONFIG.personal;
                return (
                  <SystemCard
                    key={task.id}
                    variant={task.completed ? 'completed' : 'interactive'}
                    accentColor="cyan"
                    onClick={() => onToggleTask(task.id)}
                    aria-label={`Mission ${task.name}, ${task.completed ? 'terminée' : 'en cours'}`}
                  >
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        {/* Checkbox tactique */}
                        <div
                          className={cn(
                            'w-5 h-5 rounded flex items-center justify-center shrink-0 border transition-all',
                            task.completed
                              ? 'bg-primary border-primary text-[#070912]'
                              : 'border-muted-foreground/40 hover:border-primary'
                          )}
                        >
                          {task.completed && <CheckCircle2 className="w-3.5 h-3.5" />}
                        </div>

                        <div className="min-w-0">
                          <p
                            className={cn(
                              'text-xs sm:text-sm font-semibold truncate',
                              task.completed
                                ? 'line-through text-muted-foreground'
                                : 'text-foreground'
                            )}
                          >
                            {task.name}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <span
                          className={cn(
                            'text-[9px] font-semibold px-2 py-0.5 rounded border hidden sm:inline-block',
                            domainMeta.bg
                          )}
                        >
                          {domainMeta.icon} {domainMeta.label}
                        </span>
                        <span
                          className={cn(
                            'text-[11px] font-black font-orbitron tabular-nums',
                            task.completed ? 'text-emerald-400' : 'text-primary'
                          )}
                        >
                          {task.completed ? 'Fait' : '+25 XP'}
                        </span>
                      </div>
                    </div>
                  </SystemCard>
                );
              })}
            </div>
          )}
        </div>
      </SystemPanel>

      {/* ══════════════════════════════════════════════════════════════════
          SECTION E : OBJECTIF STRATÉGIQUE (CIBLE MAJEURE)
         ══════════════════════════════════════════════════════════════════ */}
      <SystemPanel
        variant="gold"
        icon={<Target className="w-4 h-4 text-amber-400" />}
        title="Objectif Stratégique"
        subtitle="CIBLE MAJEURE DU PLAN 2026"
        badge={primaryGoal ? (primaryGoal.type === 'weekly' ? 'HEBDO' : 'STRATÉGIQUE') : undefined}
        action={
          <SystemButton
            variant="ghost"
            size="sm"
            onClick={onOpenGoalModal}
            rightIcon={<ChevronRight className="w-3.5 h-3.5" />}
          >
            {primaryGoal ? 'Gérer' : 'Définir'}
          </SystemButton>
        }
      >
        {!primaryGoal ? (
          <div className="text-center py-8 px-4 rounded-xl border border-dashed border-border/60 bg-muted/20 space-y-2">
            <Target className="w-8 h-8 mx-auto text-amber-400/50" />
            <p className="text-xs font-bold text-foreground">
              Aucun objectif stratégique actif
            </p>
            <p className="text-[11px] text-muted-foreground">
              Fixez un cap clair pour focaliser vos efforts et maximiser votre montée en puissance.
            </p>
            <SystemButton
              variant="gold"
              size="sm"
              onClick={onOpenGoalModal}
              leftIcon={<Plus className="w-3.5 h-3.5" />}
              className="mt-2"
            >
              Définir un objectif
            </SystemButton>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <span className="text-[10px] font-bold font-orbitron uppercase tracking-wider px-2 py-0.5 rounded bg-amber-500/10 text-amber-400 border border-amber-500/25">
                    Priorité {primaryGoal.priority || 'Haute'}
                  </span>
                  {primaryGoal.endDate && (
                    <span className="text-[10px] text-muted-foreground flex items-center gap-1 font-mono">
                      <Clock className="w-3 h-3 text-amber-400" />
                      Échéance : {primaryGoal.endDate}
                    </span>
                  )}
                </div>
                <h3 className="text-base sm:text-lg font-black text-foreground">
                  {primaryGoal.title}
                </h3>
                {primaryGoal.description && (
                  <p className="text-xs text-muted-foreground line-clamp-2">
                    {primaryGoal.description}
                  </p>
                )}
              </div>

              {activeGoals.length > 1 && (
                <span className="text-[10px] font-bold font-orbitron text-amber-400 self-start sm:self-auto bg-amber-500/10 border border-amber-500/20 px-2 py-0.5 rounded-full">
                  +{activeGoals.length - 1} autre(s) actif(s)
                </span>
              )}
            </div>

            {/* Progression des jalons (milestones) */}
            {primaryGoal.milestones && primaryGoal.milestones.length > 0 && (
              <div className="space-y-2 pt-2 border-t border-border/40">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold font-orbitron text-[11px] text-muted-foreground uppercase tracking-wider">
                    Jalons Tactiques ({primaryGoal.milestones.filter(m => m.achieved).length}/{primaryGoal.milestones.length})
                  </span>
                  <span className="font-black font-orbitron text-xs text-amber-400 tabular-nums">
                    {goalMilestonesProgress}%
                  </span>
                </div>
                <SystemProgress
                  value={goalMilestonesProgress}
                  max={100}
                  variant="gold"
                  size="md"
                  showValue={false}
                  aria-label="Avancement des jalons de l'objectif"
                />

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-2">
                  {primaryGoal.milestones.map(m => (
                    <div
                      key={m.id}
                      className={cn(
                        'flex items-center gap-2 p-2 rounded-lg border text-xs',
                        m.achieved
                          ? 'bg-emerald-500/10 border-emerald-500/20 text-muted-foreground'
                          : 'bg-card border-border/60 text-foreground'
                      )}
                    >
                      {m.achieved ? (
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                      ) : (
                        <Circle className="w-3.5 h-3.5 text-muted-foreground/60 shrink-0" />
                      )}
                      <span className={cn('truncate', m.achieved && 'line-through')}>
                        {m.title}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </SystemPanel>

      {/* ══════════════════════════════════════════════════════════════════
          SECTION F : PROJETS ACTIFS (PROJETS EN DÉVELOPPEMENT)
         ══════════════════════════════════════════════════════════════════ */}
      <SystemPanel
        variant="default"
        icon={<FolderGit2 className="w-4 h-4 text-indigo-400" />}
        title="Projets Prioritaires"
        subtitle="INITIATIVES & DÉVELOPPEMENTS EN COURS"
        badge={activeProjects.length > 0 ? `${activeProjects.length} actif(s)` : undefined}
        action={
          <SystemButton
            variant="ghost"
            size="sm"
            onClick={() => onNavigate('projects')}
            rightIcon={<ChevronRight className="w-3.5 h-3.5" />}
          >
            Tous les projets
          </SystemButton>
        }
      >
        {activeProjects.length === 0 ? (
          <div className="text-center py-8 px-4 rounded-xl border border-dashed border-border/60 bg-muted/20 space-y-2">
            <FolderGit2 className="w-8 h-8 mx-auto text-muted-foreground/40" />
            <p className="text-xs font-bold text-foreground">Aucun projet actif en cours</p>
            <p className="text-[11px] text-muted-foreground">
              Créez ou activez un projet pour suivre vos développements prioritaires.
            </p>
            <SystemButton
              variant="secondary"
              size="sm"
              onClick={() => onNavigate('projects')}
              leftIcon={<Plus className="w-3.5 h-3.5" />}
              className="mt-2"
            >
              Gérer les projets
            </SystemButton>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
            {activeProjects.map(project => {
              const statusMeta = PROJECT_STATUS_MAP[project.status] || PROJECT_STATUS_MAP.active;

              return (
                <div
                  key={project.id}
                  className="p-4 rounded-xl bg-card border border-border/60 shadow-xs space-y-3 flex flex-col justify-between"
                >
                  <div className="space-y-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <h4 className="font-bold text-sm text-foreground truncate">
                        {project.name}
                      </h4>
                      <SystemBadge variant={statusMeta.variant} size="sm">
                        {statusMeta.label}
                      </SystemBadge>
                    </div>
                    {project.description && (
                      <p className="text-xs text-muted-foreground line-clamp-2">
                        {project.description}
                      </p>
                    )}
                  </div>

                  <div className="space-y-2 pt-2 border-t border-border/40">
                    {/* Progression du projet */}
                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="font-semibold text-muted-foreground">Progression</span>
                        <span className="font-bold text-primary tabular-nums">
                          {project.progression}%
                        </span>
                      </div>
                      <SystemProgress
                        value={project.progression}
                        max={100}
                        variant="cyan"
                        size="sm"
                        showValue={false}
                      />
                    </div>

                    {/* Stack technique */}
                    {project.technologies && project.technologies.length > 0 && (
                      <div className="flex flex-wrap gap-1 pt-1">
                        {project.technologies.slice(0, 3).map(tech => (
                          <span
                            key={tech}
                            className="text-[9px] font-medium px-1.5 py-0.5 rounded bg-muted text-muted-foreground"
                          >
                            {tech}
                          </span>
                        ))}
                      </div>
                    )}

                    {/* Liens externes */}
                    {(project.githubUrl || project.deploymentUrl) && (
                      <div className="flex items-center gap-3 pt-1 text-[11px] font-bold">
                        {project.githubUrl && (
                          <a
                            href={project.githubUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="text-muted-foreground hover:text-foreground flex items-center gap-1 transition-colors"
                          >
                            Code <ExternalLink className="w-3 h-3" />
                          </a>
                        )}
                        {project.deploymentUrl && (
                          <a
                            href={project.deploymentUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="text-primary hover:underline flex items-center gap-1"
                          >
                            Live Demo <ExternalLink className="w-3 h-3" />
                          </a>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </SystemPanel>

      {/* ══════════════════════════════════════════════════════════════════
          SECTION G : RAPPORT DE MISSION DU JOUR (JOURNAL DE BORD)
         ══════════════════════════════════════════════════════════════════ */}
      <section aria-label="Journal de bord du Chasseur">
        <SystemCard
          variant={todayJournal ? 'completed' : 'interactive'}
          accentColor="cyan"
          onClick={onOpenJournalModal}
          className="p-4 sm:p-5"
          aria-label="Accès au journal de bord"
        >
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-3.5 min-w-0">
              <div
                className={cn(
                  'p-2.5 rounded-xl border shrink-0',
                  todayJournal
                    ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-400'
                    : 'bg-primary/10 border-primary/25 text-primary'
                )}
              >
                <BookOpen className="w-5 h-5" />
              </div>

              <div className="min-w-0">
                <span className="text-[10px] font-black font-orbitron uppercase tracking-wider text-muted-foreground block">
                  RAPPORT QUOTIDIEN DU CHASSEUR
                </span>
                <p className="text-xs sm:text-sm font-bold text-foreground break-words">
                  {todayJournal
                    ? `Rapport validé (Humeur : ${todayJournal.mood || 'Serein'})`
                    : 'Rédiger le rapport de mission du jour (+20 XP)'}
                </p>
                <p className="text-[11px] text-muted-foreground hidden sm:block">
                  {todayJournal
                    ? 'Votre réflexion quotidienne est archivée. Cliquez pour consulter ou modifier.'
                    : 'Consignez vos réflexions, leçons et ressenti pour ancrer votre progression.'}
                </p>
              </div>
            </div>

            <SystemButton
              variant={todayJournal ? 'secondary' : 'primary'}
              size="sm"
              rightIcon={<ChevronRight className="w-3.5 h-3.5" />}
              className="shrink-0"
            >
              {todayJournal ? 'Consulter' : 'Rédiger'}
            </SystemButton>
          </div>
        </SystemCard>
      </section>

    </div>
  );
}

Dashboard.displayName = 'Dashboard';
