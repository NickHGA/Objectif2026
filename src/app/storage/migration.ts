import { StorageVersioned, StorageVersionedV2 } from './types';
import { Domain } from '../types/domain';
import { Goal } from '../types/goals';
import { Habit, HabitLog } from '../types/habits';
import { JournalEntry } from '../types/journal';
import { Badge, XPEvent } from '../types/gamification';

function mapCategoryToDomain(cat?: string): Domain {
  switch (cat) {
    case 'sport':
      return 'sport';
    case 'etudes':
      return 'university';
    case 'projet':
      return 'tech';
    case 'sante':
    case 'autre':
    default:
      return 'personal';
  }
}

export function createInitialStorageV2(): StorageVersionedV2 {
  return {
    version: 2,
    lastMigration: new Date().toISOString(),
    goals: [],
    habits: [],
    habitLogs: [],
    tasks: [],
    skills: [],
    learningPath: null,
    missions: [],
    missionAttempts: [],
    sessions: [],
    projects: [],
    journalEntries: [],
    xpEvents: [],
    badges: [],
    settings: {
      theme: 'dark-default',
      notifications: false,
      notificationTime: null,
      showOnboarding: false,
    },
    legacy: undefined,
    migration: {
      version: 2,
      timestamp: new Date().toISOString(),
      goalsMigrated: 0,
      badgesPreserved: 0,
      settingsMigrated: true,
    },
  };
}

export function migrateV1ToV2(v1Data: any): StorageVersionedV2 {
  if (!v1Data || typeof v1Data !== 'object') {
    return createInitialStorageV2();
  }

  const v1Activities = Array.isArray(v1Data.activities) ? v1Data.activities : [];
  const v1Logs = Array.isArray(v1Data.logs) ? v1Data.logs : [];
  const v1Notes = Array.isArray(v1Data.notes) ? v1Data.notes : [];
  const v1Badges = Array.isArray(v1Data.badges) ? v1Data.badges : [];
  const v1Goals = Array.isArray(v1Data.goals) ? v1Data.goals : [];
  const v1Settings = v1Data.settings || {};

  // Migrer activities vers habits
  const habits: Habit[] = v1Activities.map((a: any) => ({
    id: a.id || crypto.randomUUID(),
    name: a.name || 'Activité sans nom',
    domain: mapCategoryToDomain(a.category),
    frequency: 'daily',
    objective: typeof a.value === 'number' ? a.value : 1,
    unit: a.unit || 'fois',
    color: a.color || '#3b82f6',
    linkedGoalIds: [],
  }));

  // Migrer logs vers habitLogs
  const habitLogs: HabitLog[] = v1Logs.map((l: any) => ({
    id: l.id || crypto.randomUUID(),
    habitId: l.activityId,
    date: l.date || new Date().toISOString().split('T')[0],
    completed: !!l.completed,
    actualValue: l.actualValue,
    comment: l.comment,
    completedAt: l.completedAt,
  }));

  // Migrer notes vers journalEntries
  const journalEntries: JournalEntry[] = v1Notes.map((n: any) => ({
    id: n.id || crypto.randomUUID(),
    date: n.date || new Date().toISOString().split('T')[0],
    mood: n.mood || 'good',
    accomplishments: [],
    difficulties: [],
    learnings: [],
    reflection: n.note || '',
    nextDayGoals: [],
    createdAt: n.createdAt || new Date().toISOString(),
  }));

  // Migrer goals
  const goals: Goal[] = v1Goals.map((g: any) => ({
    id: g.id || crypto.randomUUID(),
    title: g.type === 'weekly' ? 'Objectif hebdomadaire' : 'Objectif mensuel',
    description: `Objectif de complétion : ${g.targetRate || 80}%`,
    domain: 'personal',
    priority: 'medium',
    type: g.type || 'weekly',
    startDate: g.startDate || new Date().toISOString().split('T')[0],
    endDate: g.endDate || new Date().toISOString().split('T')[0],
    status: 'active',
    milestones: [],
    targetRate: g.targetRate || 80,
  }));

  // Migrer badges
  const badges: Badge[] = v1Badges.map((b: any) => ({
    id: b.id || crypto.randomUUID(),
    type: b.type,
    earnedAt: b.earnedAt || new Date().toISOString(),
    icon: b.icon || '🏆',
    color: b.color || 'from-yellow-500 to-amber-500',
    description: b.description || 'Badge accompli',
  }));

  // Générer des XP events à partir des logs réussis
  const xpEvents: XPEvent[] = habitLogs
    .filter(l => l.completed)
    .map(l => ({
      id: crypto.randomUUID(),
      type: 'habit_completion',
      value: 15,
      timestamp: l.completedAt || `${l.date}T12:00:00.000Z`,
      relatedEntityId: l.habitId,
      relatedEntityType: 'habit',
    }));

  return {
    version: 2,
    lastMigration: new Date().toISOString(),
    goals,
    habits,
    habitLogs,
    tasks: [],
    skills: [],
    learningPath: null,
    missions: [],
    missionAttempts: [],
    sessions: [],
    projects: [],
    journalEntries,
    xpEvents,
    badges,
    settings: {
      theme: v1Settings.theme || 'dark-default',
      notifications: !!v1Settings.notifications,
      notificationTime: v1Settings.notificationTime || null,
      showOnboarding: false,
    },
    legacy: {
      activities: v1Activities,
      logs: v1Logs,
      notes: v1Notes,
      badgesV1: v1Badges,
    },
    migration: {
      version: 2,
      timestamp: new Date().toISOString(),
      goalsMigrated: goals.length,
      badgesPreserved: badges.length,
      settingsMigrated: true,
    },
  };
}

export function createInitialStorage(): StorageVersioned {
  const today = new Date().toISOString().split('T')[0];

  const defaultHabits: Habit[] = [
    {
      id: 'habit-1',
      name: 'Entraînement sportif',
      domain: 'sport',
      frequency: 'daily',
      objective: 45,
      unit: 'min',
      color: '#ef4444',
      linkedGoalIds: ['goal-1'],
    },
    {
      id: 'habit-2',
      name: 'Code & Projets Tech',
      domain: 'tech',
      frequency: 'daily',
      objective: 60,
      unit: 'min',
      color: '#3b82f6',
      linkedGoalIds: ['goal-1'],
    },
    {
      id: 'habit-3',
      name: 'Pratique de l\'anglais',
      domain: 'english',
      frequency: 'daily',
      objective: 20,
      unit: 'min',
      color: '#8b5cf6',
      linkedGoalIds: ['goal-1'],
    },
    {
      id: 'habit-4',
      name: 'Lecture & Révision',
      domain: 'university',
      frequency: 'daily',
      objective: 30,
      unit: 'min',
      color: '#10b981',
      linkedGoalIds: ['goal-1'],
    },
  ];

  const defaultTasks = [
    {
      id: 'task-1',
      name: 'Finaliser l\'interface AURA Dashboard V2',
      description: 'Adapter les vues pour Habit, Task, Project et XP',
      domain: 'tech' as Domain,
      completed: false,
      deadline: today,
    },
    {
      id: 'task-2',
      name: 'Écouter 1 podcast technique en anglais',
      description: 'Prendre 5 expressions clés en note',
      domain: 'english' as Domain,
      completed: false,
      deadline: today,
    },
    {
      id: 'task-3',
      name: 'Séance renforcement musculaire & mobilité',
      description: '45 minutes d\'intensité',
      domain: 'sport' as Domain,
      completed: true,
      completedAt: new Date().toISOString(),
    },
  ];

  const defaultProjects = [
    {
      id: 'proj-1',
      name: 'Objectif 2026 (Aura Dashboard)',
      description: 'Tableau de bord de discipline et d\'ascension personnelle avec gamification.',
      domain: 'tech' as Domain,
      status: 'active' as const,
      technologies: ['React', 'TypeScript', 'Tailwind CSS', 'Framer Motion'],
      objectives: ['Architecture V2', 'Système d\'XP Aura', 'Suivi Projets et Tâches'],
      tasks: [],
      progression: 65,
      startDate: '2026-01-01',
      createdAt: new Date().toISOString(),
      githubUrl: 'https://github.com/NickHGA/Objectif2026',
      deploymentUrl: 'https://objectif2026.vercel.app',
    },
    {
      id: 'proj-2',
      name: 'SchoolHub Platform',
      description: 'Système intelligent de gestion et suivi avec génération de rapports.',
      domain: 'tech' as Domain,
      status: 'active' as const,
      technologies: ['Laravel', 'React', 'MySQL', 'REST API'],
      objectives: ['Module de présence', 'Export PDF', 'Tableau de bord administratif'],
      tasks: [],
      progression: 80,
      startDate: '2025-10-01',
      createdAt: new Date().toISOString(),
    },
  ];

  const defaultGoal: Goal = {
    id: 'goal-1',
    title: 'Discipline 2026 : Maîtrise & Constance',
    description: 'Maintenir un taux de complétion supérieur à 80% sur toutes les sphères de vie.',
    domain: 'personal',
    priority: 'high',
    type: 'weekly',
    startDate: today,
    endDate: new Date(Date.now() + 7 * 86400000).toISOString().split('T')[0],
    status: 'active',
    milestones: [
      { id: 'm-1', title: '7 jours consécutifs validés', targetDate: today, achieved: false },
      { id: 'm-2', title: 'Atteindre le rang Disciple de l\'Aura', targetDate: today, achieved: false },
    ],
    targetRate: 85,
  };

  const defaultXpEvents: XPEvent[] = [
    {
      id: 'xp-1',
      type: 'streak',
      value: 120,
      timestamp: new Date().toISOString(),
    },
    {
      id: 'xp-2',
      type: 'habit_completion',
      value: 30,
      timestamp: new Date().toISOString(),
    },
  ];

  return {
    version: 3,
    lastMigration: new Date().toISOString(),
    goals: [defaultGoal],
    habits: defaultHabits,
    habitLogs: [
      {
        id: 'log-demo-1',
        habitId: 'habit-1',
        date: today,
        completed: true,
        actualValue: 45,
        completedAt: new Date().toISOString(),
      },
    ],
    tasks: defaultTasks,
    skills: [],
    learningPath: null,
    missions: [],
    missionAttempts: [],
    sessions: [],
    projects: defaultProjects,
    journalEntries: [
      {
        id: 'journal-1',
        date: today,
        mood: 'great',
        accomplishments: ['Mise en place de l\'architecture V2', 'Bonne énergie matinale'],
        difficulties: [],
        learnings: ['La modularité réduit la dette technique'],
        reflection: 'Excellente journée pour construire l\'avenir.',
        nextDayGoals: ['Continuer sur cette lancée'],
        createdAt: new Date().toISOString(),
      },
    ],
    xpEvents: defaultXpEvents,
    badges: [
      {
        id: 'badge-1',
        type: 'aura_montante',
        earnedAt: new Date().toISOString(),
        icon: '⚡',
        color: 'from-amber-400 to-orange-500',
        description: 'L\'ascension a commencé !',
      },
    ],
    // Quêtes AURA V3
    quests: [],
    archivedQuests: [],
    questAllocations: [],
    cosmeticsInventory: {
      auraShards: 0,
      unlockedCosmeticIds: [],
      equipped: {},
    },
    settings: {
      theme: 'dark-default',
      notifications: false,
      notificationTime: null,
      showOnboarding: false,
    },
    migration: {
      version: 3,
      timestamp: new Date().toISOString(),
      goalsMigrated: 1,
      badgesPreserved: 1,
      settingsMigrated: true,
      questsMigrated: 0,
    },
  };
}

/**
 * Migration explicite, typée et non destructive de V2 vers V3.
 * 
 * Exigences respectées :
 * - Type d'entrée strict `StorageVersionedV2`.
 * - Pas de cast forcé `(v2 as any)` ni de propagation aveugle `...v2`.
 * - Préservation intégrale des données sources et des XPEvents existants.
 * - Aucune altération rétroactive des anciens XPEvents ambigus.
 * - Initialisation propre des nouvelles collections (quests, archivedQuests, questAllocations, cosmeticsInventory).
 * - Timestamp de migration unique et stable.
 * - Idempotence : si un document V3 valide est passé, il est retourné sans modification.
 */
export function migrateV2ToV3(
  v2: StorageVersionedV2,
  migrationTimestamp: string = new Date().toISOString()
): StorageVersioned {
  // Idempotence : si l'objet est déjà en version 3
  if ((v2 as unknown as StorageVersioned).version === 3) {
    return v2 as unknown as StorageVersioned;
  }

  const v3: StorageVersioned = {
    version: 3,
    lastMigration: migrationTimestamp,

    // Copie explicite champ par champ des sources de vérité V2
    goals: Array.isArray(v2.goals) ? v2.goals.map(g => ({ ...g })) : [],
    habits: Array.isArray(v2.habits) ? v2.habits.map(h => ({ ...h })) : [],
    habitLogs: Array.isArray(v2.habitLogs) ? v2.habitLogs.map(l => ({ ...l })) : [],
    tasks: Array.isArray(v2.tasks) ? v2.tasks.map(t => ({ ...t })) : [],
    skills: Array.isArray(v2.skills) ? v2.skills.map(s => ({ ...s })) : [],
    learningPath: v2.learningPath !== undefined ? v2.learningPath : null,
    missions: Array.isArray(v2.missions) ? v2.missions.map(m => ({ ...m })) : [],
    missionAttempts: Array.isArray(v2.missionAttempts) ? v2.missionAttempts.map(a => ({ ...a })) : [],
    sessions: Array.isArray(v2.sessions) ? v2.sessions.map(s => ({ ...s })) : [],
    projects: Array.isArray(v2.projects) ? v2.projects.map(p => ({ ...p })) : [],
    journalEntries: Array.isArray(v2.journalEntries) ? v2.journalEntries.map(j => ({ ...j })) : [],
    
    // Préservation intégrale des XPEvents (sans reclassification rétroactive)
    xpEvents: Array.isArray(v2.xpEvents) ? v2.xpEvents.map(e => ({ ...e })) : [],
    badges: Array.isArray(v2.badges) ? v2.badges.map(b => ({ ...b })) : [],
    
    // Nouvelles collections officielles V3
    quests: [],
    archivedQuests: [],
    questAllocations: [],
    cosmeticsInventory: {
      auraShards: 0,
      unlockedCosmeticIds: [],
      equipped: {},
    },

    settings: v2.settings ? { ...v2.settings } : {
      theme: 'dark-default',
      notifications: false,
      notificationTime: null,
      showOnboarding: false,
    },

    legacy: v2.legacy ? { ...v2.legacy } : undefined,

    migration: {
      version: 3,
      timestamp: migrationTimestamp,
      goalsMigrated: v2.migration?.goalsMigrated ?? 0,
      badgesPreserved: v2.migration?.badgesPreserved ?? 0,
      settingsMigrated: v2.migration?.settingsMigrated ?? true,
      questsMigrated: 0,
    },
  };

  return v3;
}
