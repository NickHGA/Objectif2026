export type Domain = 'tech' | 'sport' | 'english' | 'finance' | 'university' | 'personal';

export interface DomainModel {
  id: string;
  name: Domain;
  label: string;
  color: string;
  icon: string;
  description: string;
}