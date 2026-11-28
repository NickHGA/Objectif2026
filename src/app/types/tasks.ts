import { Domain } from './domain';

export interface Task {
  id: string;
  name: string;
  description?: string;
  linkedGoalIds?: string[];
  domain: Domain;
  deadline?: string;
  completed: boolean;
  completedAt?: string;
  lastActionId?: string;
}
