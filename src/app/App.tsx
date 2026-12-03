import { useState, useEffect, useCallback, lazy, Suspense, type ComponentProps } from 'react';
import { MotionConfig } from 'framer-motion';
import {
  Domain,
  Goal,
  GoalType,
  Badge,
  Habit,
  HabitLog,
  Task,
  Project,
  JournalEntry,
  XPEvent,
  AppSettings,
} from './types';
import { useLocalStorage } from './storage/useLocalStorage';
import type { StorageVersioned } from './storage/types';
import { AppNavigation, AppView } from './components/AppNavigation';
import { DashboardLayout } from './components/dashboard/DashboardLayout';
import { Dashboard } from './components/Dashboard';
import { HabitManager } from './components/HabitManager';
import { TaskManager } from './components/TaskManager';
import { ProjectManager } from './components/ProjectManager';
import { BadgeNotification } from './components/BadgeNotification';
import { getTodayDate, addDaysToDateKey, isoToLocalDateKey } from './utils/dateUtils';
import { awardBadges } from './utils/badgeUtils';
import type { CalendarInput } from './utils/calendarModel';
import { applyTheme } from './utils/themeUtils';
import { calculateLevelInfo, calculateHunterRank } from './utils/auraUtils';
import { HunterProfilePanel } from './components/dashboard/HunterProfilePanel';
import { Toaster } from './components/ui/sonner';
import { toast } from 'sonner';
import { StorageStatusBanner } from './components/StorageStatusBanner';
import { tryPersistQuestAllocations } from './utils/allocationFallback';
import { notifyAllocationWarning, notifySealedQuestsUnchanged } from './utils/storageNotifications';
import { findQuestsTargetingEntity, acceptQuestTransaction, declineQuestTransaction } from './utils/questLifecycle';
import { QuestBoard } from './components/QuestBoard';
import { FocusSessionPanel } from './components/FocusSessionPanel';
import { buildEquippedProfileView } from './utils/shopModel';
import { getHunterName, renameHunterTransaction } from './utils/hunterProfile';
import { SystemModal } from './components/system/SystemModal';
import { purchaseCosmeticTransaction, equipCosmeticTransaction, unequipCosmeticTransaction } from './utils/cosmeticShop';
import type { Session } from './types/sessions';
import { useQuestCalendar } from './hooks/useQuestCalendar';
import {
  applyCompleteHabit,
  applyUncompleteHabit,
  applyCompleteTask,
  applyUncompleteTask,
  applySaveJournalEntry,
  applyAdvanceProject,
  applyCompleteSession,
  claimQuestTransaction,
} from './utils/questContributionEngine';


// P3-01 : vues secondaires et modales chargées à la demande (bundle initial allégé).
const Statistics = lazy(() => import('./components/Statistics').then(m => ({ default: m.Statistics })));
const CalendarView = lazy(() => import('./components/CalendarView').then(m => ({ default: m.CalendarView })));
const DailyNoteModal = lazy(() => import('./components/DailyNoteModal').then(m => ({ default: m.DailyNoteModal })));
const SettingsModal = lazy(() => import('./components/SettingsModal').then(m => ({ default: m.SettingsModal })));
const GoalModal = lazy(() => import('./components/GoalModal').then(m => ({ default: m.GoalModal })));
const DayDetailModal = lazy(() => import('./components/DayDetailModal').then(m => ({ default: m.DayDetailModal })));
const CosmeticShop = lazy(() => import('./components/CosmeticShop').then(m => ({ default: m.CosmeticShop })));

export default function App() {
  const [storage, setStorage, setStorageState, loadReport] = useLocalStorage();

  // P1-02 : report des quotidiennes, expiration des propositions, archivage (chargement, retour, minuit)
  useQuestCalendar(storage, setStorage, loadReport);

  // P0-05 : informer le joueur d'une restauration automatique depuis le backup (une fois, au chargement)
  useEffect(() => {
    if (loadReport.status === 'restored_from_backup') {
      toast.warning('Données restaurées', {
        description:
          'Tes données enregistrées étaient illisibles : la dernière sauvegarde valide a été restaurée. La version illisible est conservée à part.',
      });
    }
    // Volontairement exécuté une seule fois, au montage.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Données V2 natives
  const goals = storage.goals || [];
  const habits = storage.habits || [];
  const habitLogs = storage.habitLogs || [];
  const tasks = storage.tasks || [];
  const projects = storage.projects || [];
  const journalEntries = storage.journalEntries || [];
  const xpEvents = storage.xpEvents || [];
  const badges = storage.badges || [];
  const settings = storage.settings || {
    theme: 'dark-default',
    notifications: false,
    notificationTime: null,
  };

  // État de vue et modales
  const [currentView, setCurrentView] = useState<AppView>('dashboard');
  const [showJournalModal, setShowJournalModal] = useState(false);
  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const [showGoalModal, setShowGoalModal] = useState(false);
  const [showDayDetailModal, setShowDayDetailModal] = useState(false);
  const [showProfileModal, setShowProfileModal] = useState(false);
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  // P2-04 : badges obtenus, affichés un par un.
  const [badgeQueue, setBadgeQueue] = useState<Badge[]>([]);
  const closeBadgeNotification = useCallback(() => setBadgeQueue(q => q.slice(1)), []);

  // Appliquer le thème
  useEffect(() => {
    applyTheme(settings.theme);
  }, [settings.theme]);

  // Notifications périodiques
  useEffect(() => {
    if (settings.notifications && settings.notificationTime && 'Notification' in window) {
      const checkTime = () => {
        const now = new Date();
        const [hours, minutes] = settings.notificationTime!.split(':').map(Number);
        if (now.getHours() === hours && now.getMinutes() === minutes) {
          if (Notification.permission === 'granted') {
            new Notification('AURA', {
              body: "Taf fort pour booster ton aura ! N'oublie pas tes piliers de discipline. 💪",
              icon: '/icon-192.png',
            });
          }
        }
      };

      const interval = setInterval(checkTime, 60000);
      return () => clearInterval(interval);
    }
  }, [settings.notifications, settings.notificationTime]);

  // Journal du jour
  const today = getTodayDate();
  const todayJournal = journalEntries.find(j => j.date === today);

  // === HANDLERS V2 NATIVE ===

  // Repli des allocations de quêtes : l'action du joueur est enregistrée même si l'allocation
  // échoue. L'updater s'exécute dans la transaction (synchrone) : l'erreur y est seulement
  // collectée, puis journalisée et signalée après résolution de setStorage.
  type AllocationFailure = { error?: string };

  const persistAllocationsKeepingAction = (
    actionStorage: typeof storage,
    allocation: AllocationFailure
  ): typeof storage => {
    const attempt = tryPersistQuestAllocations(actionStorage);
    allocation.error = attempt.error;
    return attempt.storage;
  };

  const reportAllocationFailure = (saved: boolean, allocation: AllocationFailure, source: string) => {
    // Si la mutation a échoué, rien n'est écrit : l'erreur est déjà signalée par setStorage.
    if (!saved || !allocation.error) return;
    console.warn(`[QUEST ALLOCATION] Échec d'allocation après action (${source}), action conservée :`, allocation.error);
    notifyAllocationWarning(allocation.error);
  };

  // P2-04 : attribution des badges dans la transaction de l'action déclencheuse. `out` est vidé à chaque
  // exécution du rappel ; les badges ne sont notifiés qu'après succès disque (awardedBadgesNotify).
  const withBadges = (next: StorageVersioned, out: Badge[]): StorageVersioned => {
    const res = awardBadges(next, today, new Date().toISOString());
    out.length = 0;
    out.push(...res.awarded);
    return res.updatedStorage;
  };
  const notifyAwardedBadges = (saved: boolean, awarded: Badge[]) => {
    if (saved && awarded.length > 0) setBadgeQueue(q => [...q, ...awarded]);
  };

  // 1. Toggle Habitude du jour (+15 XP)
  const handleToggleHabit = async (habitId: string) => {
    const allocation: AllocationFailure = {};
    const awarded: Badge[] = [];
    let sealedQuestCount = 0; // A1-c : quêtes réclamées concernées par un décochage (inchangées)
    const res = await setStorage(prev => {
      const existingLog = (prev.habitLogs || []).find(l => l.habitId === habitId && l.date === today);
      const willBeCompleted = existingLog ? !existingLog.completed : true;

      const cloned: typeof prev = {
        ...prev,
        habits: (prev.habits || []).map(h => ({ ...h })),
        habitLogs: (prev.habitLogs || []).map(l => ({ ...l })),
        xpEvents: [...(prev.xpEvents || [])],
        quests: (prev.quests || []).map(q => ({
          ...q,
          criteria: q.criteria.map(c => ({
            ...c,
            contributions: [...c.contributions]
          }))
        }))
      };

      if (willBeCompleted) {
        const completedRes = applyCompleteHabit(cloned, habitId, today);
        return withBadges(persistAllocationsKeepingAction(completedRes.updatedStorage, allocation), awarded);
      } else {
        const uncompleteRes = applyUncompleteHabit(cloned, habitId, today);
        sealedQuestCount = uncompleteRes.sealedQuestIds.length;
        return uncompleteRes.updatedStorage;
      }
    });
    reportAllocationFailure(res.success, allocation, 'habitude');
    notifyAwardedBadges(res.success, awarded);
    if (res.success) notifySealedQuestsUnchanged(sealedQuestCount);
  };

  // 2. Toggle Tâche (+25 XP)
  const handleToggleTask = async (taskId: string) => {
    const allocation: AllocationFailure = {};
    const awarded: Badge[] = [];
    let sealedQuestCount = 0; // A1-c : quêtes réclamées concernées par un décochage (inchangées)
    const res = await setStorage(prev => {
      const task = (prev.tasks || []).find(t => t.id === taskId);
      if (!task) return prev;
      const willComplete = !task.completed;

      const cloned: typeof prev = {
        ...prev,
        tasks: (prev.tasks || []).map(t => ({ ...t })),
        xpEvents: [...(prev.xpEvents || [])],
        quests: (prev.quests || []).map(q => ({
          ...q,
          criteria: q.criteria.map(c => ({
            ...c,
            contributions: [...c.contributions]
          }))
        }))
      };

      if (willComplete) {
        const completedRes = applyCompleteTask(cloned, taskId);
        return withBadges(persistAllocationsKeepingAction(completedRes.updatedStorage, allocation), awarded);
      } else {
        const uncompleteRes = applyUncompleteTask(cloned, taskId);
        sealedQuestCount = uncompleteRes.sealedQuestIds.length;
        return uncompleteRes.updatedStorage;
      }
    });
    reportAllocationFailure(res.success, allocation, 'tâche');
    notifyAwardedBadges(res.success, awarded);
    if (res.success) notifySealedQuestsUnchanged(sealedQuestCount);
  };

  // 3. Ajout / Suppression Tâche
  const handleAddTask = (name: string, domain: Domain) => {
    const newTask: Task = {
      id: crypto.randomUUID(),
      name,
      domain,
      completed: false,
      deadline: today,
    };
    setStorage(prev => ({
      ...prev,
      tasks: [newTask, ...(prev.tasks || [])],
    }));
  };

  const handleCreateFullTask = (taskData: Omit<Task, 'id'>) => {
    const newTask: Task = {
      ...taskData,
      id: crypto.randomUUID(),
    };
    setStorage(prev => ({
      ...prev,
      tasks: [newTask, ...(prev.tasks || [])],
    }));
  };

  // P1-01 : supprimer une entité ciblée par une quête en cours demande confirmation.
  // Les contributions déjà enregistrées sont conservées ; le critère devient inatteignable.
  const confirmDeletionOfTargetedEntity = (entityId: string, label: string): boolean => {
    const targeting = findQuestsTargetingEntity(storage, entityId);
    if (targeting.length === 0) return true;
    const names = targeting.map(q => `« ${q.title} »`).join(", ");
    const ok = window.confirm(
      `${label} par ${targeting.length === 1 ? "la quête" : "les quêtes"} ${names}.

` +
      "En cas de suppression, la progression déjà acquise est conservée, mais ce critère ne pourra plus avancer. Supprimer quand même ?"
    );
    if (ok) {
      toast.warning("Critère de quête devenu inatteignable", {
        description: `${targeting.length} quête(s) ne pourront plus progresser sur ce critère. Leur progression actuelle est conservée.`,
      });
    }
    return ok;
  };

  const handleDeleteTask = (id: string) => {
    if (!confirmDeletionOfTargetedEntity(id, "Cette tâche est utilisée")) return;
    setStorage(prev => ({
      ...prev,
      tasks: prev.tasks.filter(t => t.id !== id),
    }));
  };

  // 4. Ajout / Suppression Habitude
  const handleAddHabit = async (habitData: Omit<Habit, 'id'>) => {
    const newHabit: Habit = {
      ...habitData,
      id: crypto.randomUUID(),
    };
    const awarded: Badge[] = [];
    const res = await setStorage(prev => withBadges({
      ...prev,
      habits: [...prev.habits, newHabit],
    }, awarded));
    notifyAwardedBadges(res.success, awarded);
  };

  const handleDeleteHabit = (id: string) => {
    if (!confirmDeletionOfTargetedEntity(id, "Cette habitude est utilisée")) return;
    setStorage(prev => ({
      ...prev,
      habits: prev.habits.filter(h => h.id !== id),
      habitLogs: prev.habitLogs.filter(l => l.habitId !== id),
    }));
  };

  // 5. Projets
  const handleAddProject = (projectData: Omit<Project, 'id' | 'createdAt'>) => {
    const newProject: Project = {
      ...projectData,
      id: crypto.randomUUID(),
      createdAt: new Date().toISOString(),
    };
    setStorage(prev => ({
      ...prev,
      projects: [newProject, ...(prev.projects || [])],
    }));
  };

  const handleUpdateProjectProgression = async (projectId: string, progression: number) => {
    const allocation: AllocationFailure = {};
    const res = await setStorage(prev => {
      const cloned: typeof prev = {
        ...prev,
        projects: prev.projects.map(p => ({ ...p })),
        quests: (prev.quests || []).map(q => ({
          ...q,
          criteria: q.criteria.map(c => ({
            ...c,
            contributions: [...c.contributions]
          }))
        }))
      };
      const advancedRes = applyAdvanceProject(cloned, projectId, progression);
      return persistAllocationsKeepingAction(advancedRes.updatedStorage, allocation);
    });
    reportAllocationFailure(res.success, allocation, 'projet');
  };

  const handleDeleteProject = (id: string) => {
    if (!confirmDeletionOfTargetedEntity(id, "Ce projet est utilisé")) return;
    setStorage(prev => ({
      ...prev,
      projects: prev.projects.filter(p => p.id !== id),
    }));
  };

  // 6. Objectifs
  const handleCreateGoal = async (type: GoalType, targetRate: number) => {
    const newGoal: Goal = {
      id: crypto.randomUUID(),
      title: type === 'weekly' ? 'Objectif de la semaine' : 'Objectif du mois',
      description: `Maintenir au moins ${targetRate}% de régularité`,
      domain: 'personal',
      priority: 'high',
      type,
      startDate: today,
      endDate: addDaysToDateKey(today, type === 'weekly' ? 7 : 30),
      status: 'active',
      milestones: [
        { id: crypto.randomUUID(), title: 'Valider 100% sur 3 jours', targetDate: today, achieved: false },
      ],
      targetRate,
    };

    const awarded: Badge[] = [];
    setShowGoalModal(false);
    const res = await setStorage(prev => withBadges({
      ...prev,
      goals: [newGoal, ...prev.goals],
    }, awarded));
    notifyAwardedBadges(res.success, awarded);
  };

  // 7. Journal du jour (+20 XP)
  const handleSaveJournal = async (mood: any, noteText: string, customDate?: string) => {
    const targetDate = customDate || today;
    const allocation: AllocationFailure = {};
    const awarded: Badge[] = [];
    const res = await setStorage(prev => {
      const cloned: typeof prev = {
        ...prev,
        journalEntries: prev.journalEntries.map(j => ({ ...j })),
        xpEvents: [...(prev.xpEvents || [])],
        quests: (prev.quests || []).map(q => ({
          ...q,
          criteria: q.criteria.map(c => ({
            ...c,
            contributions: [...c.contributions]
          }))
        }))
      };
      const savedRes = applySaveJournalEntry(cloned, { date: targetDate, mood, reflection: noteText });
      return withBadges(persistAllocationsKeepingAction(savedRes.updatedStorage, allocation), awarded);
    });
    reportAllocationFailure(res.success, allocation, 'journal');
    notifyAwardedBadges(res.success, awarded);
  };

  // 8. Sauvegarder Paramètres
  const handleSaveSettings = (newSettings: AppSettings) => {
    setStorage(prev => ({
      ...prev,
      settings: newSettings,
    }));
    applyTheme(newSettings.theme);
  };

  // 9. Réclamation de Quête Système via claimQuestTransaction (transaction atomique avec verrou)
  // P1-03 : claimQuestTransaction écrit déjà sur disque dans sa transaction. Le rappel ne doit que
  // mettre à jour l'état React (setStorageState) : passer setStorage relançait une seconde écriture
  // transactionnelle complète, qui pouvait échouer après une réclamation déjà enregistrée.
  // P1-05 : acceptation et refus depuis le Quest Board. Comme pour la réclamation, la transaction
  // écrit sur disque ; le rappel ne fait que mettre à jour l'état React.
  // P1-06 : session de focus terminée -> enregistrement transactionnel ; les quêtes complete_session
  // progressent (action_only : aucun XP natif). applyCompleteSession est idempotent par session.
  const handleCompleteSession = (session: Session) =>
    setStorage(prev => {
      applyCompleteSession(prev, session);
      return prev;
    });

  const handleAcceptQuest = (questId: string) => acceptQuestTransaction(questId, setStorageState);
  const handleDeclineQuest = (questId: string) => declineQuestTransaction(questId, setStorageState);

  // P1-08d : achat, équipement et retrait. Les transactions écrivent sur disque ; le rappel ne fait
  // que mettre à jour l'état React (même schéma que l'acceptation et la réclamation).
  const handlePurchaseCosmetic = (itemId: string) => purchaseCosmeticTransaction(itemId, setStorageState);
  const handleEquipCosmetic = (itemId: string) => equipCosmeticTransaction(itemId, setStorageState);
  const handleUnequipCosmetic = (slot: Parameters<typeof unequipCosmeticTransaction>[0]) =>
    unequipCosmeticTransaction(slot, setStorageState);

  // P1-09 : renommage du chasseur, même schéma transactionnel que la boutique.
  const handleRenameHunter = (name: string) => renameHunterTransaction(name, setStorageState);

  const handleClaimQuest = async (questId: string) => {
    return await claimQuestTransaction(questId, setStorageState);
  };

  const handleSelectDate = (date: string) => {
    setSelectedDate(date);
    setShowDayDetailModal(true);
  };

  // P2-03 : calendrier et détail du jour lisent directement les collections V3.
  const calendarData: CalendarInput = {
    habits,
    habitLogs,
    tasks,
    journalEntries,
    sessions: storage.sessions || [],
    quests: storage.quests || [],
    archivedQuests: storage.archivedQuests || [],
  };

  // P1-07 : solde et dernières écritures du registre des Éclats d'Aura pour le profil
  const auraShards = storage.cosmeticsInventory?.auraShards ?? 0;
  const questTitleById = new Map([...(storage.quests || []), ...(storage.archivedQuests || [])].map(q => [q.id, q.title] as const));
  const auraHistory = [...(storage.auraLedger || [])].reverse().slice(0, 5).map(e => ({
    id: e.id,
    amount: e.amount,
    atUtc: e.atUtc,
    label:
      e.type === 'quest_reward' ? `Quête « ${questTitleById.get(e.sourceId) ?? 'archivée'} »` :
      e.type === 'migration_opening' ? 'Solde initial' : 'Achat',
  }));

  // Calculs RPG pour la fiche du Chasseur (HunterProfilePanel)
  const levelInfo = calculateLevelInfo(xpEvents);
  const hunterRank = calculateHunterRank(levelInfo.level);
  const todayHabitLogs = habitLogs.filter(l => l.date === today);
  const completedHabitsToday = habits.filter(h =>
    todayHabitLogs.some(l => l.habitId === h.id && l.completed)
  ).length;
  const completedTasksToday = tasks.filter(
    t => t.completed && isoToLocalDateKey(t.completedAt) === today
  ).length;

  // P1-09 : mêmes données pour la colonne du tableau de bord (>= 1280 px) et le profil ouvert depuis toutes les vues.
  const hunterProfileProps: ComponentProps<typeof HunterProfilePanel> = {
    levelInfo,
    hunterRank,
    badgesCount: badges.length,
    completedHabitsToday,
    totalHabitsToday: habits.length,
    completedTasksToday,
    playerName: getHunterName(storage),
    auraShards,
    auraHistory,
    equipped: buildEquippedProfileView(storage),
    onOpenShop: () => { setShowProfileModal(false); setCurrentView('shop'); },
    onRename: handleRenameHunter,
  };

  return (
    <MotionConfig reducedMotion="user">
      <div className="bg-background min-h-screen text-foreground transition-colors duration-500 font-sans">
      {/* Navigation Mobile basse (< 768px) */}
      <AppNavigation
        currentView={currentView}
        onNavigate={setCurrentView}
        onOpenSettings={() => setShowSettingsModal(true)}
        onOpenProfile={() => setShowProfileModal(true)}
      />

      {/* P0-05 : état des données (mode lecture seule, quarantaine) */}
      <StorageStatusBanner report={loadReport} onOpenSettings={() => setShowSettingsModal(true)} />

      {/* Squelette de Layout RPG AURA V3 (Sidebar Desktop + Zone Centrale + Slot Droit) */}
      <DashboardLayout
        currentView={currentView}
        onNavigate={setCurrentView}
        onOpenSettings={() => setShowSettingsModal(true)}
        onOpenProfile={() => setShowProfileModal(true)}
        rightPanelSlot={
          currentView === 'dashboard' ? (
            <HunterProfilePanel {...hunterProfileProps} />
          ) : undefined
        }
      >
        {/* Vues de l'application */}
        <Suspense fallback={<div className="py-16 text-center text-sm text-muted-foreground" role="status">Chargement…</div>}>
        {currentView === 'dashboard' && (
          <div className="space-y-6">
          <FocusSessionPanel onComplete={handleCompleteSession} />
          <Dashboard
            habits={habits}
            habitLogs={habitLogs}
            tasks={tasks}
            projects={projects}
            goals={goals}
            xpEvents={xpEvents}
            quests={storage.quests || []}
            todayJournal={todayJournal}
            onToggleHabit={handleToggleHabit}
            onToggleTask={handleToggleTask}
            onAddTask={handleAddTask}
            onNavigate={setCurrentView}
            onOpenJournalModal={() => setShowJournalModal(true)}
            onOpenSettings={() => setShowSettingsModal(true)}
            onOpenGoalModal={() => setShowGoalModal(true)}
            onClaimQuest={handleClaimQuest}
          />
          </div>
        )}

        {currentView === 'quests' && (
          <QuestBoard
            storage={storage}
            onAccept={handleAcceptQuest}
            onDecline={handleDeclineQuest}
            onClaim={handleClaimQuest}
          />
        )}

        {currentView === 'shop' && (
          <CosmeticShop
            storage={storage}
            onPurchase={handlePurchaseCosmetic}
            onEquip={handleEquipCosmetic}
            onUnequip={handleUnequipCosmetic}
          />
        )}

        {currentView === 'habits' && (
          <HabitManager
            habits={habits}
            onAddHabit={handleAddHabit}
            onDeleteHabit={handleDeleteHabit}
            onNavigate={setCurrentView}
          />
        )}

        {currentView === 'tasks' && (
          <TaskManager
            tasks={tasks}
            onToggleTask={handleToggleTask}
            onAddTask={handleCreateFullTask}
            onDeleteTask={handleDeleteTask}
            onNavigate={setCurrentView}
          />
        )}

        {currentView === 'projects' && (
          <ProjectManager
            projects={projects}
            onAddProject={handleAddProject}
            onUpdateProjectProgression={handleUpdateProjectProgression}
            onDeleteProject={handleDeleteProject}
            onNavigate={setCurrentView}
          />
        )}

        {currentView === 'stats' && (
          <Statistics
            habits={habits}
            habitLogs={habitLogs}
            tasks={tasks}
            xpEvents={xpEvents}
            quests={storage.quests || []}
            archivedQuests={storage.archivedQuests || []}
            badges={badges}
            onNavigate={setCurrentView as any}
          />
        )}

        {currentView === 'calendar' && (
          <CalendarView
            data={calendarData}
            onNavigate={setCurrentView as any}
            onSelectDate={handleSelectDate}
          />
        )}
        </Suspense>
      </DashboardLayout>

      {/* Modales */}
      <Suspense fallback={null}>
      {showJournalModal && (
        <DailyNoteModal
          existingNote={
            todayJournal
              ? {
                  id: todayJournal.id,
                  date: todayJournal.date,
                  mood: (todayJournal.mood as any) || 'good',
                  note: todayJournal.reflection || '',
                  createdAt: todayJournal.createdAt,
                }
              : undefined
          }
          date={today}
          onSave={(mood, note) => handleSaveJournal(mood, note)}
          onClose={() => setShowJournalModal(false)}
        />
      )}

      {showSettingsModal && (
        <SettingsModal
          settings={settings}
          onSave={handleSaveSettings}
          onClose={() => setShowSettingsModal(false)}
          loadReport={loadReport}
          onImportData={(imported) => setStorage(() => imported)}
        />
      )}

      {showGoalModal && (
        <GoalModal
          onSave={handleCreateGoal}
          onClose={() => setShowGoalModal(false)}
        />
      )}

      {showDayDetailModal && selectedDate && (
        <DayDetailModal
          date={selectedDate}
          data={calendarData}
          onClose={() => setShowDayDetailModal(false)}
          onSaveNote={(date, mood, note) => handleSaveJournal(mood, note, date)}
        />
      )}
      </Suspense>

      {/* Notifications système (erreurs de mutation, réclamations) — montage unique */}
      <Toaster theme="dark" position="top-center" richColors closeButton />

      {/* P1-09 : profil du chasseur accessible depuis toutes les vues, mobile compris */}
      <SystemModal
        open={showProfileModal}
        onOpenChange={setShowProfileModal}
        title="Profil du chasseur"
        variant="cyan"
      >
        <HunterProfilePanel {...hunterProfileProps} className="max-w-none p-0" />
      </SystemModal>

      {/* Notification de badge débloqué */}
      {badgeQueue.length > 0 && (
        <BadgeNotification
          key={badgeQueue[0].id}
          badge={badgeQueue[0]}
          onClose={closeBadgeNotification}
        />
      )}
    </div>
  </MotionConfig>
);
}
