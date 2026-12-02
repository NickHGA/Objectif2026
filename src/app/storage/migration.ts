import { StorageVersioned, StorageVersionedV2 } from './types';
import { Domain } from '../types/domain';
import { Goal } from '../types/goals';
import { Habit, HabitLog } from '../types/habits';
import { JournalEntry } from '../types/journal';
import { Badge, XPEvent } from '../types/gamification';
import { getTodayDate } from '../utils/dateUtils';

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
    date: l.date || getTodayDate(),
    completed: !!l.completed,
    actualValue: l.actualValue,
    comment: l.comment,
    completedAt: l.completedAt,
  }));

  // Migrer notes vers journalEntries
  const journalEntries: JournalEntry[] = v1Notes.map((n: any) => ({
    id: n.id || crypto.randomUUID(),
    date: n.date || getTodayDate(),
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
    startDate: g.startDate || getTodayDate(),
    endDate: g.endDate || getTodayDate(),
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

/**
 * Stockage d'un nouveau joueur (P2-05 point 8, décision du 2026-11-28) : il démarre vide, sans données
 * d'exemple ; les états vides de chaque vue guident sa première action. Utilisé seulement quand aucune
 * donnée n'existe (ou après quarantaine) : les données d'un joueur existant ne sont jamais retirées.
 */
export function createInitialStorage(): StorageVersioned {
  const nowIso = new Date().toISOString();
  return {
    version: 3,
    lastMigration: nowIso,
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
    // Quêtes AURA V3
    quests: [],
    archivedQuests: [],
    questAllocations: [],
    cosmeticsInventory: {
      auraShards: 0,
      unlockedCosmeticIds: [],
      equipped: {},
    },
    auraLedger: [],
    settings: {
      theme: 'dark-default',
      notifications: false,
      notificationTime: null,
      showOnboarding: false,
    },
    migration: {
      version: 3,
      timestamp: nowIso,
      goalsMigrated: 0,
      badgesPreserved: 0,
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
    auraLedger: [],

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
