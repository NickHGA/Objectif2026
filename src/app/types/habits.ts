import { Domain } from './domain';

export interface Habit {
  id: string;
  name: string;
  domain: Domain;
  frequency: 'daily' | 'weekly' | 'monthly';
  objective: number;
  unit: string;
  linkedGoalIds?: string[];
  color: string;
}

export interface HabitLog {
  id: string;
  habitId: string;
  date: string;
  completed: boolean;
  actualValue?: number;
  comment?: string;
  completedAt?: string;
  lastActionId?: string;
}
