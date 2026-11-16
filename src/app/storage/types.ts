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

export type Theme = 'dark-default' | 'dark-blue' | 'dark-purple' | 'dark-green' | 'light-default' | 'mixed-glass';

export interface AppSettings {
  theme: Theme;
  notifications: boolean;
  notificationTime: string | null;
  showOnboarding?: boolean;
}

export interface StorageVersioned {
  version: 2;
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
  };
}
