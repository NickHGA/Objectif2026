import { SkillName } from './skills';

export interface LearningPath {
  id: string;
  name: string;
  description: string;
  months: PathMonth[];
  startDate: string;
  endDate: string;
}

export interface PathMonth {
  id: string;
  monthNumber: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10;
  theme: string;
  targetSkills: SkillName[];
  objectives: string[];
  projectId?: string;
  status: 'planning' | 'active' | 'completed' | 'skipped';
  validation: ValidationCriteria;
}

export interface ValidationCriteria {
  minimumMissions: number;
  minimumSessions: number;
  minimumProjects: number;
  criteria: 'missions' | 'sessions' | 'projects' | 'any';
}
