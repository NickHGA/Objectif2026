import { Domain } from './domain';

export type GoalType = 'weekly' | 'monthly' | 'quarterly' | 'custom';

export interface Milestone {
  id: string;
  title: string;
  description?: string;
  targetDate: string;
  achieved: boolean;
  completedAt?: string;
}

export interface Goal {
  id: string;
  title: string;
  description: string;
  domain: Domain;
  priority: 'low' | 'medium' | 'high';
  type: GoalType;
  startDate: string;
  endDate: string;
  status: 'active' | 'completed' | 'archived';
  milestones: Milestone[];
  targetRate?: number;
  createdAt?: string;
}
