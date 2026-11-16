import { useState, useEffect } from 'react';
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
  Activity,
  DailyLog,
  DailyNote,
} from './types';
import { useLocalStorage } from './storage/useLocalStorage';
import { AppNavigation, AppView } from './components/AppNavigation';
import { Dashboard } from './components/Dashboard';
import { HabitManager } from './components/HabitManager';
import { TaskManager } from './components/TaskManager';
import { ProjectManager } from './components/ProjectManager';
import { Statistics } from './components/Statistics';
import { CalendarView } from './components/CalendarView';
import { DailyNoteModal } from './components/DailyNoteModal';
import { SettingsModal } from './components/SettingsModal';
import { GoalModal } from './components/GoalModal';
import { DayDetailModal } from './components/DayDetailModal';
import { BadgeNotification } from './components/BadgeNotification';
import { getTodayDate } from './utils/dateUtils';
import { checkNewBadges } from './utils/badgeUtils';
import { applyTheme } from './utils/themeUtils';

export default function App() {
  const [storage, setStorage] = useLocalStorage();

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
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [newBadge, setNewBadge] = useState<Badge | null>(null);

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
              icon: '/icon.png',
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

  // 1. Toggle Habitude du jour (+15 XP)
  const handleToggleHabit = (habitId: string) => {
    const existingLog = habitLogs.find(l => l.habitId === habitId && l.date === today);
    const willBeCompleted = existingLog ? !existingLog.completed : true;

    setStorage(prev => {
      let updatedLogs: HabitLog[];
      if (existingLog) {
        updatedLogs = prev.habitLogs.map(l =>
          l.id === existingLog.id
            ? {
                ...l,
                completed: willBeCompleted,
                completedAt: willBeCompleted ? new Date().toISOString() : undefined,
              }
            : l
        );
      } else {
        const newLog: HabitLog = {
          id: crypto.randomUUID(),
          habitId,
          date: today,
          completed: true,
          completedAt: new Date().toISOString(),
        };
        updatedLogs = [...prev.habitLogs, newLog];
      }

      // Si l'habitude vient d'être complétée, ajouter un XPEvent
      let updatedXpEvents = prev.xpEvents || [];
      if (willBeCompleted) {
        const newXpEvent: XPEvent = {
          id: crypto.randomUUID(),
          type: 'habit_completion',
          value: 15,
          timestamp: new Date().toISOString(),
          relatedEntityId: habitId,
          relatedEntityType: 'habit',
        };
        updatedXpEvents = [...updatedXpEvents, newXpEvent];
      }

      return {
        ...prev,
        habitLogs: updatedLogs,
        xpEvents: updatedXpEvents,
      };
    });
  };

  // 2. Toggle Tâche (+25 XP)
  const handleToggleTask = (taskId: string) => {
    setStorage(prev => {
      let earnedXp = false;
      const updatedTasks = prev.tasks.map(t => {
        if (t.id === taskId) {
          const willComplete = !t.completed;
          if (willComplete) earnedXp = true;
          return {
            ...t,
            completed: willComplete,
            completedAt: willComplete ? new Date().toISOString() : undefined,
          };
        }
        return t;
      });

      let updatedXpEvents = prev.xpEvents || [];
      if (earnedXp) {
        const newXpEvent: XPEvent = {
          id: crypto.randomUUID(),
          type: 'habit_completion',
          value: 25,
          timestamp: new Date().toISOString(),
          relatedEntityId: taskId,
        };
        updatedXpEvents = [...updatedXpEvents, newXpEvent];
      }

      return {
        ...prev,
        tasks: updatedTasks,
        xpEvents: updatedXpEvents,
      };
    });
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

  const handleDeleteTask = (id: string) => {
    setStorage(prev => ({
      ...prev,
      tasks: prev.tasks.filter(t => t.id !== id),
    }));
  };

  // 4. Ajout / Suppression Habitude
  const handleAddHabit = (habitData: Omit<Habit, 'id'>) => {
    const newHabit: Habit = {
      ...habitData,
      id: crypto.randomUUID(),
    };
    setStorage(prev => ({
      ...prev,
      habits: [...prev.habits, newHabit],
    }));
  };

  const handleDeleteHabit = (id: string) => {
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

  const handleUpdateProjectProgression = (projectId: string, progression: number) => {
    setStorage(prev => ({
      ...prev,
      projects: prev.projects.map(p =>
        p.id === projectId
          ? {
              ...p,
              progression,
              status: progression >= 100 ? 'completed' : p.status,
            }
          : p
      ),
    }));
  };

  const handleDeleteProject = (id: string) => {
    setStorage(prev => ({
      ...prev,
      projects: prev.projects.filter(p => p.id !== id),
    }));
  };

  // 6. Objectifs
  const handleCreateGoal = (type: GoalType, targetRate: number) => {
    const newGoal: Goal = {
      id: crypto.randomUUID(),
      title: type === 'weekly' ? 'Objectif de la semaine' : 'Objectif du mois',
      description: `Maintenir au moins ${targetRate}% de régularité`,
      domain: 'personal',
      priority: 'high',
      type,
      startDate: today,
      endDate: new Date(Date.now() + (type === 'weekly' ? 7 : 30) * 86400000)
        .toISOString()
        .split('T')[0],
      status: 'active',
      milestones: [
        { id: crypto.randomUUID(), title: 'Valider 100% sur 3 jours', targetDate: today, achieved: false },
      ],
      targetRate,
    };

    setStorage(prev => ({
      ...prev,
      goals: [newGoal, ...prev.goals],
    }));
    setShowGoalModal(false);
  };

  // 7. Journal du jour (+20 XP)
  const handleSaveJournal = (mood: any, noteText: string, customDate?: string) => {
    const targetDate = customDate || today;
    setStorage(prev => {
      const existing = prev.journalEntries.find(j => j.date === targetDate);
      let updatedEntries: JournalEntry[];

      if (existing) {
        updatedEntries = prev.journalEntries.map(j =>
          j.id === existing.id
            ? { ...j, mood, reflection: noteText }
            : j
        );
      } else {
        const newEntry: JournalEntry = {
          id: crypto.randomUUID(),
          date: targetDate,
          mood,
          reflection: noteText,
          accomplishments: [],
          difficulties: [],
          learnings: [],
          nextDayGoals: [],
          createdAt: new Date().toISOString(),
        };
        updatedEntries = [newEntry, ...prev.journalEntries];
      }

      // Bonus XP pour tenue du journal
      const xpEvent: XPEvent = {
        id: crypto.randomUUID(),
        type: 'habit_completion',
        value: 20,
        timestamp: new Date().toISOString(),
      };

      return {
        ...prev,
        journalEntries: updatedEntries,
        xpEvents: [...prev.xpEvents, xpEvent],
      };
    });
  };

  // 8. Sauvegarder Paramètres
  const handleSaveSettings = (newSettings: AppSettings) => {
    setStorage(prev => ({
      ...prev,
      settings: newSettings,
    }));
    applyTheme(newSettings.theme);
  };

  const handleSelectDate = (date: string) => {
    setSelectedDate(date);
    setShowDayDetailModal(true);
  };

  // Mappings de compatibilité pour les vues CalendarView et Statistics
  const mappedActivities: Activity[] = habits.map(h => ({
    id: h.id,
    name: h.name,
    type: 'time',
    value: h.objective,
    unit: h.unit,
    category: (h.domain === 'sport' ? 'sport' : h.domain === 'university' ? 'etudes' : h.domain === 'tech' ? 'projet' : 'autre') as any,
    color: h.color,
    createdAt: '2026-01-01',
  }));

  const mappedLogs: DailyLog[] = habitLogs.map(l => ({
    id: l.id,
    activityId: l.habitId,
    date: l.date,
    completed: l.completed,
    actualValue: l.actualValue,
    comment: l.comment,
    completedAt: l.completedAt,
  }));

  const mappedNotes: DailyNote[] = journalEntries.map(j => ({
    id: j.id,
    date: j.date,
    mood: (j.mood as any) || 'good',
    note: j.reflection || '',
    createdAt: j.createdAt,
  }));

  return (
    <div className="bg-background min-h-screen text-foreground transition-colors duration-500 font-sans">
      {/* Navigation moderne */}
      <AppNavigation
        currentView={currentView}
        onNavigate={setCurrentView}
        onOpenSettings={() => setShowSettingsModal(true)}
      />

      {/* Vues de l'application */}
      {currentView === 'dashboard' && (
        <Dashboard
          habits={habits}
          habitLogs={habitLogs}
          tasks={tasks}
          projects={projects}
          goals={goals}
          xpEvents={xpEvents}
          todayJournal={todayJournal}
          onToggleHabit={handleToggleHabit}
          onToggleTask={handleToggleTask}
          onAddTask={handleAddTask}
          onNavigate={setCurrentView}
          onOpenJournalModal={() => setShowJournalModal(true)}
          onOpenSettings={() => setShowSettingsModal(true)}
          onOpenGoalModal={() => setShowGoalModal(true)}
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
          activities={mappedActivities}
          logs={mappedLogs}
          badges={badges}
          goals={goals}
          onNavigate={setCurrentView as any}
          onCreateGoal={() => setShowGoalModal(true)}
        />
      )}

      {currentView === 'calendar' && (
        <CalendarView
          activities={mappedActivities}
          logs={mappedLogs}
          onNavigate={setCurrentView as any}
          onSelectDate={handleSelectDate}
        />
      )}

      {/* Modales */}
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
          activities={mappedActivities}
          logs={mappedLogs}
          notes={mappedNotes}
          onClose={() => setShowDayDetailModal(false)}
          onSaveNote={(date, mood, note) => handleSaveJournal(mood, note, date)}
        />
      )}

      {/* Notification de badge débloqué */}
      {newBadge && (
        <BadgeNotification
          badge={newBadge}
          onClose={() => setNewBadge(null)}
        />
      )}
    </div>
  );
}
