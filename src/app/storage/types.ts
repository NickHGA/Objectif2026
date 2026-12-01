import { Goal } from '../types/goals';
import { Habit, HabitLog } from '../types/habits';
import { Skill } from '../types/skills';
import { LearningPath } from '../types/learningPath';
import { Mission, MissionAttempt } from '../types/missions';
import { Session } from '../types/sessions';
import { Project } from '../types/projects';
import { Task } from '../types/tasks';
import { JournalEntry } from '../types/journal';
import { XPEvent, Badge } from '../types/gamification';
import { Quest, QuestAllocationRecord, UserCosmeticsInventory, AuraTransaction, QuestDifficultyState } from '../types/quests';

export type Theme = 'aura-system' | 'dark-default' | 'dark-blue' | 'dark-purple' | 'dark-green' | 'light-default' | 'mixed-glass';

export interface AppSettings {
  theme: Theme;
  notifications: boolean;
  notificationTime: string | null;
  showOnboarding?: boolean;
  /** Nom du chasseur (P1-09), optionnel : absent ou invalide -> « Chasseur ». Voir utils/hunterProfile.ts. */
  playerName?: string;
}

/**
 * Structure de stockage V2 (historique).
 * Définie strictement pour garantir une migration V2 -> V3 typée et sans faille.
 */
export interface StorageVersionedV2 {
  version: 2;
  lastMigration: string;
  
  // Collections V2 existantes
  goals: Goal[];
  habits: Habit[];
  habitLogs: HabitLog[];
  tasks: Task[];
  skills: Skill[];
  learningPath?: LearningPath | null;
  missions: Mission[];
  missionAttempts: MissionAttempt[];
  sessions: Session[];
  projects: Project[];
  journalEntries: JournalEntry[];
  xpEvents: XPEvent[];
  badges: Badge[];
  settings: AppSettings;
  
  legacy?: {
    activities?: any[];
    logs?: any[];
    notes?: any[];
    badgesV1?: any[];
  };
  
  migration?: {
    version: number;
    timestamp: string;
    goalsMigrated: number;
    badgesPreserved: number;
    settingsMigrated: boolean;
  };
}

/**
 * Structure de stockage V3 (actuelle).
 * Intègre les quêtes, les archives, le registre global d'allocations et les cosmétiques.
 */
export interface StorageVersioned {
  version: 3;
  lastMigration: string;
  
  // === SOURCES DE VÉRITÉ (aucune donnée dérivée) ===
  goals: Goal[];
  habits: Habit[];
  habitLogs: HabitLog[];
  tasks: Task[];
  skills: Skill[];
  learningPath?: LearningPath | null;
  missions: Mission[];
  missionAttempts: MissionAttempt[];
  sessions: Session[];
  projects: Project[];
  journalEntries: JournalEntry[];
  
  // === GAMIFICATION ===
  xpEvents: XPEvent[];
  badges: Badge[];
  
  // === QUÊTES AURA V3 (M3.2) ===
  quests: Quest[];
  archivedQuests: Quest[];
  questAllocations: QuestAllocationRecord[];
  cosmeticsInventory: UserCosmeticsInventory;
  /**
   * Registre des Éclats d'Aura (P1-07). Optionnel pour rester compatible avec les données V3
   * antérieures : ouvert au chargement par ensureAuraLedger (utils/auraLedger.ts).
   */
  auraLedger?: AuraTransaction[];
  /**
   * Difficulté adaptative des quêtes (P2-01). Optionnelle, sans changement de version : absente,
   * elle est initialisée au rang du chasseur plafonné à B (utils/questDifficulty.ts).
   */
  questDifficulty?: QuestDifficultyState;
  
  // === SETTINGS ===
  settings: AppSettings;
  
  // === LEGACY (V1, RIEN JETÉ) ===
  legacy?: {
    activities?: any[];
    logs?: any[];
    notes?: any[];
    badgesV1?: any[];
  };
  
  // === MIGRATION MÉTA-DONNÉES ===
  migration?: {
    version: number;
    timestamp: string;
    goalsMigrated: number;
    badgesPreserved: number;
    settingsMigrated: boolean;
    questsMigrated?: number;
  };
}

export type StorageVersionedV3 = StorageVersioned;
