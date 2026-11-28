export interface JournalEntry {
  id: string;
  date: string;
  mood: 'great' | 'good' | 'okay' | 'bad' | null;
  accomplishments: string[];
  difficulties: string[];
  learnings: string[];
  reflection: string;
  nextDayGoals: string[];
  createdAt: string;
  lastActionId?: string;
}