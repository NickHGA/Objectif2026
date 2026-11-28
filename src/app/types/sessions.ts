import { Domain } from './domain';
import { SkillName } from './skills';

export interface Session {
  id: string;
  title: string;
  domain: Domain;
  type: 'learning' | 'practice' | 'review' | 'exercise';
  startTime: string;
  endTime?: string;
  duration?: number;
  content?: SessionContent;
  notes?: string;
  score?: number;
  lastActionId?: string;
}

export interface SessionContent {
  skill?: SkillName;
  topic?: string;
  activity?: string;
  resourcesUsed?: string[];
  results?: SessionResult;
}

export interface SessionResult {
  understood: boolean;
  progress: number;
  notes?: string;
}
