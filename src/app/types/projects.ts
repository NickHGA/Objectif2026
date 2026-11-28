import { Domain } from './domain';
import { Task } from './tasks';

export interface Project {
  id: string;
  name: string;
  description: string;
  domain: Domain;
  status: 'planning' | 'active' | 'completed' | 'on-hold';
  technologies: string[];
  objectives: string[];
  tasks: Task[];
  githubUrl?: string;
  deploymentUrl?: string;
  progression: number; // 0-100
  startDate: string;
  endDate?: string;
  createdAt: string;
  notes?: string;
  linkedGoalIds?: string[];
  lastActionId?: string;
}
