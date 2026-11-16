import { Domain } from './domain';
import { SkillName } from './skills';

export interface Mission {
  id: string;
  title: string;
  domain: Domain;
  competence: SkillName;
  difficulty: 'easy' | 'medium' | 'hard';
  estimatedTime: number;
  statement: string;
  hint?: string;
  solution?: string;
  linkedGoalIds?: string[];
}

export interface MissionAttempt {
  id: string;
  missionId: string;
  startedAt: string;
  completedAt?: string;
  status: 'pending' | 'solved' | 'given-up' | 'stalled';
  helpLevel: 1 | 2 | 3 | 4;
  score?: number;
  notes?: string;
  timeSpent?: number;
}
