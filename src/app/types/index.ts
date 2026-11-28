// Réexportation de tous les types V2
export * from './domain';
export * from './goals';
export * from './tasks';
export * from './habits';
export * from './skills';
export * from './learningPath';
export * from './missions';
export * from './sessions';
export * from './projects';
export * from './journal';
export * from './gamification';
export * from './quests';
export * from '../storage/types';

// Types de compatibilité (Legacy V1) pour utilitaires existants
export type ActivityType = 'time' | 'quantity';
export type Category = 'sport' | 'etudes' | 'projet' | 'sante' | 'autre';
export type WeekDay = 0 | 1 | 2 | 3 | 4 | 5 | 6;

export interface Activity {
  id: string;
  name: string;
  type: ActivityType;
  value: number;
  unit: string;
  category: Category;
  color: string;
  createdAt: string;
  weekDays?: WeekDay[];
  penaltyDays?: number;
  penaltyIncrease?: number;
}

export interface DailyLog {
  id: string;
  date: string;
  activityId: string;
  completed: boolean;
  actualValue?: number;
  comment?: string;
  completedAt?: string;
}

export interface Penalty {
  activityId: string;
  startDate: string;
  endDate: string;
  missedDate: string;
  increaseValue: number;
}

export interface Stats {
  totalActivities: number;
  completedToday: number;
  completionRate: number;
  currentStreak: number;
  longestStreak: number;
  totalTimeSpent: number;
  categoryBreakdown: Record<Category, number>;
}

export interface DailyNote {
  id: string;
  date: string;
  mood: 'great' | 'good' | 'okay' | 'bad';
  note: string;
  createdAt: string;
}
