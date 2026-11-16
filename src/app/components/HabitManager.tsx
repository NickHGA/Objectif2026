import { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { ArrowLeft, Plus, Trash2, Flame } from 'lucide-react';
import { Habit, Domain } from '../types';
import { DOMAIN_CONFIG } from '../utils/auraUtils';

interface HabitManagerProps {
  habits: Habit[];
  onAddHabit: (habit: Omit<Habit, 'id'>) => void;
  onDeleteHabit: (id: string) => void;
  onNavigate: (view: any) => void;
}

export function HabitManager({
  habits,
  onAddHabit,
  onDeleteHabit,
  onNavigate,
}: HabitManagerProps) {
  const [showForm, setShowForm] = useState(false);
  const [name, setName] = useState('');
  const [domain, setDomain] = useState<Domain>('tech');
  const [frequency, setFrequency] = useState<'daily' | 'weekly' | 'monthly'>('daily');
  const [objective, setObjective] = useState(30);
  const [unit, setUnit] = useState('min');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;

    onAddHabit({
      name: name.trim(),
      domain,
      frequency,
      objective: Number(objective) || 1,
      unit: unit.trim() || 'fois',
      color: DOMAIN_CONFIG[domain].color,
      linkedGoalIds: [],
    });

    setName('');
    setShowForm(false);
  };

  return (
    <div className="min-h-screen bg-background text-foreground pb-28 sm:pb-12">
      <div className="max-w-4xl mx-auto px-4 sm:px-8 py-6 space-y-6">
        {/* Header */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <button
              onClick={() => onNavigate('dashboard')}
              className="p-2.5 rounded-2xl bg-muted hover:bg-muted/80 text-foreground transition-all"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <div>
              <h1 className="text-2xl sm:text-3xl font-black tracking-tight text-foreground">
                Gestion des Habitudes
              </h1>
              <p className="text-xs text-muted-foreground">
                Définis tes piliers de discipline quotidienne
              </p>
            </div>
          </div>

          <button
            onClick={() => setShowForm(!showForm)}
            className="px-4 py-2.5 rounded-2xl bg-primary text-primary-foreground font-bold text-xs flex items-center gap-2 shadow-lg shadow-primary/20 active:scale-95 transition-all"
          >
            <Plus className="w-4 h-4" />
            Nouvelle habitude
          </button>
        </div>

        {/* Form Modal / Accordion */}
        <AnimatePresence>
          {showForm && (
            <motion.form
              initial={{ opacity: 0, y: -10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              onSubmit={handleSubmit}
              className="p-6 rounded-3xl bg-card border border-primary/30 shadow-xl space-y-4"
            >
              <h3 className="text-sm font-black uppercase tracking-wider text-primary">
                Créer une habitude
              </h3>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1 sm:col-span-2">
                  <label className="text-xs font-bold text-muted-foreground">Nom</label>
                  <input
                    type="text"
                    required
                    placeholder="Ex: Séance de pompes, Lire 15 pages..."
                    value={name}
                    onChange={e => setName(e.target.value)}
                    className="w-full px-4 py-2.5 rounded-2xl bg-muted/60 border border-border text-sm focus:outline-none focus:ring-2 focus:ring-primary"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-bold text-muted-foreground">Sphère / Domaine</label>
                  <select
                    value={domain}
                    onChange={e => setDomain(e.target.value as Domain)}
                    className="w-full px-4 py-2.5 rounded-2xl bg-muted/60 border border-border text-sm focus:outline-none focus:ring-2 focus:ring-primary"
                  >
                    <option value="tech">💻 Tech & Code</option>
                    <option value="sport">⚡ Sport & Santé</option>
                    <option value="english">🌍 Anglais & Langues</option>
                    <option value="finance">📈 Finance & Business</option>
                    <option value="university">🎓 Études & Savoir</option>
                    <option value="personal">🎯 Vie Personnelle</option>
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-bold text-muted-foreground">Fréquence</label>
                  <select
                    value={frequency}
                    onChange={e => setFrequency(e.target.value as any)}
                    className="w-full px-4 py-2.5 rounded-2xl bg-muted/60 border border-border text-sm focus:outline-none focus:ring-2 focus:ring-primary"
                  >
                    <option value="daily">Quotidienne (Tous les jours)</option>
                    <option value="weekly">Hebdomadaire</option>
                    <option value="monthly">Mensuelle</option>
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-bold text-muted-foreground">Objectif chiffré</label>
                  <input
                    type="number"
                    min="1"
                    value={objective}
                    onChange={e => setObjective(Number(e.target.value))}
                    className="w-full px-4 py-2.5 rounded-2xl bg-muted/60 border border-border text-sm focus:outline-none focus:ring-2 focus:ring-primary"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-bold text-muted-foreground">Unité</label>
                  <input
                    type="text"
                    placeholder="min, pages, pompes, séances..."
                    value={unit}
                    onChange={e => setUnit(e.target.value)}
                    className="w-full px-4 py-2.5 rounded-2xl bg-muted/60 border border-border text-sm focus:outline-none focus:ring-2 focus:ring-primary"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setShowForm(false)}
                  className="px-4 py-2 rounded-xl bg-muted text-xs font-bold text-muted-foreground hover:bg-muted/80"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-primary text-primary-foreground text-xs font-bold shadow-md hover:opacity-90"
                >
                  Enregistrer l'habitude
                </button>
              </div>
            </motion.form>
          )}
        </AnimatePresence>

        {/* List of Habits */}
        <div className="space-y-3">
          {habits.length === 0 ? (
            <div className="text-center py-12 text-muted-foreground">
              <Flame className="w-12 h-12 mx-auto text-muted-foreground/40 mb-3" />
              <p className="text-sm font-bold">Aucune habitude créée</p>
              <p className="text-xs mt-1">Ajoutes-en une pour commencer à construire ton aura !</p>
            </div>
          ) : (
            habits.map(habit => {
              const meta = DOMAIN_CONFIG[habit.domain] || DOMAIN_CONFIG.personal;
              return (
                <div
                  key={habit.id}
                  className="p-4 sm:p-5 rounded-3xl bg-card border border-border/70 shadow-sm flex items-center justify-between gap-4"
                >
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className={`text-[10px] font-bold px-2 py-0.5 rounded-md border ${meta.bg}`}>
                        {meta.icon} {meta.label}
                      </span>
                      <span className="text-[11px] font-semibold text-muted-foreground uppercase">
                        {habit.frequency}
                      </span>
                    </div>
                    <h3 className="font-bold text-base text-foreground truncate">{habit.name}</h3>
                    <p className="text-xs text-muted-foreground">
                      Cible : {habit.objective} {habit.unit}
                    </p>
                  </div>

                  <button
                    onClick={() => onDeleteHabit(habit.id)}
                    className="p-2.5 rounded-xl text-muted-foreground hover:text-red-500 hover:bg-red-500/10 transition-colors"
                    title="Supprimer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
