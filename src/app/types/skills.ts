import { Domain } from './domain';

export type SkillName = 
  | 'python' | 'sql' | 'data-analysis' | 'machine-learning' | 'deep-learning'
  | 'ai-engineering' | 'rag' | 'fin-tech' | 'english' | 'vocabulary'
  | 'grammar' | 'reading' | 'listening' | 'writing' | 'speaking'
  | 'pronunciation';

export interface Skill {
  id: string;
  name: SkillName;
  domain: Domain;
  description: string;
}
