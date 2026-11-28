export type XPEventType = 
  | 'habit_completion' 
  | 'task_completion'
  | 'journal_completion'
  | 'quest_bonus'
  | 'mission_completion' 
  | 'goal_progress' 
  | 'project_progress' 
  | 'streak' 
  | 'badge';

export interface XPEvent {
  id: string;
  type: XPEventType;
  value: number;
  timestamp: string;
  relatedEntityId?: string;
  relatedEntityType?: 'goal' | 'habit' | 'mission' | 'project' | 'domain' | 'task' | 'journal' | 'quest';
  /**
   * Clé d'idempotence de l'occurrence récompensée (A1, P0-02) : une occurrence ne génère qu'un XPEvent.
   * - habitude : "habit:<habitId>:<YYYY-MM-DD local>" ; tâche : "task:<taskId>"
   *   (réservé aux tâches récurrentes, non implémentées : "task:<taskId>:<dateOccurrence>").
   * Absente des XPEvents antérieurs à P0-02 : la recherche se replie alors sur type + entité (+ date).
   */
  occurrenceKey?: string;
}

export interface XPLevelResult {
  level: number;
  xpEarned: number;
  xpNextLevel: number;
  progress: number; // 0-100
}

// Badge types étendus (V1 préservés + nouveaux)
export type BadgeType = 
  | 'streak_7' | 'streak_30' | 'streak_100'
  | 'perfect_week' | 'perfect_month'
  | 'activities_100' | 'activities_500'
  | 'early_bird' | 'night_owl'
  | 'polyvalent' | 'guerrier_dimanche' | 'specialiste'
  | 'scribe' | 'pleine_conscience' | 'aura_montante'
  | 'insubmersible' | 'chasseur_penalites' | 'architecte' | 'visionnaire'
  | 'tech_beginner' | 'tech_intermediate' | 'tech_advanced'
  | 'english_beginner' | 'english_intermediate' | 'english_advanced'
  | 'finance_explorer' | 'finance_master'
  | 'sport_beginner' | 'sport_advanced'
  | 'university_freshman' | 'university_grad';

export interface Badge {
  id: string;
  type: BadgeType;
  earnedAt: string;
  icon: string;
  color: string;
  description: string;
}