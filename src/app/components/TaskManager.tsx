import { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { ArrowLeft, Plus, Trash2, CheckCircle2, Circle, ListTodo, Calendar } from 'lucide-react';
import { Task, Domain } from '../types';
import { DOMAIN_CONFIG } from '../utils/auraUtils';

interface TaskManagerProps {
  tasks: Task[];
  onToggleTask: (taskId: string) => void;
  onAddTask: (task: Omit<Task, 'id'>) => void;
  onDeleteTask: (id: string) => void;
  onNavigate: (view: any) => void;
}

export function TaskManager({
  tasks,
  onToggleTask,
  onAddTask,
  onDeleteTask,
  onNavigate,
}: TaskManagerProps) {
  const [filterDomain, setFilterDomain] = useState<string>('all');
  const [filterStatus, setFilterStatus] = useState<'all' | 'pending' | 'completed'>('all');
  const [showForm, setShowForm] = useState(false);

  // Form states
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [domain, setDomain] = useState<Domain>('tech');
  const [deadline, setDeadline] = useState('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;

    onAddTask({
      name: name.trim(),
      description: description.trim() || undefined,
      domain,
      deadline: deadline || undefined,
      completed: false,
    });

    setName('');
    setDescription('');
    setDeadline('');
    setShowForm(false);
  };

  const filteredTasks = tasks.filter(task => {
    if (filterDomain !== 'all' && task.domain !== filterDomain) return false;
    if (filterStatus === 'pending' && task.completed) return false;
    if (filterStatus === 'completed' && !task.completed) return false;
    return true;
  });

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
                Tâches & Actions
              </h1>
              <p className="text-xs text-muted-foreground">
                Planifie et valide tes victoires quotidiennes
              </p>
            </div>
          </div>

          <button
            onClick={() => setShowForm(!showForm)}
            className="px-4 py-2.5 rounded-2xl bg-primary text-primary-foreground font-bold text-xs flex items-center gap-2 shadow-lg shadow-primary/20 active:scale-95 transition-all"
          >
            <Plus className="w-4 h-4" />
            Nouvelle tâche
          </button>
        </div>

        {/* Filters */}
        <div className="flex flex-wrap items-center justify-between gap-3 p-3 rounded-2xl bg-card border border-border/60">
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0">
            {(['all', 'pending', 'completed'] as const).map(status => (
              <button
                key={status}
                onClick={() => setFilterStatus(status)}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all ${
                  filterStatus === status
                    ? 'bg-primary text-primary-foreground shadow-sm'
                    : 'text-muted-foreground hover:bg-muted'
                }`}
              >
                {status === 'all' ? 'Toutes' : status === 'pending' ? 'À faire' : 'Terminées'}
              </button>
            ))}
          </div>

          <select
            value={filterDomain}
            onChange={e => setFilterDomain(e.target.value)}
            className="px-3 py-1.5 rounded-xl bg-muted border border-border text-xs font-semibold text-foreground focus:outline-none"
          >
            <option value="all">Tous les domaines</option>
            <option value="tech">💻 Tech & Code</option>
            <option value="sport">⚡ Sport & Santé</option>
            <option value="english">🌍 Anglais</option>
            <option value="finance">📈 Finance</option>
            <option value="university">🎓 Études</option>
            <option value="personal">🎯 Personnel</option>
          </select>
        </div>

        {/* Add Task Form Modal */}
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
                Créer une tâche (+25 XP à l'accomplissement)
              </h3>

              <div className="space-y-3">
                <div className="space-y-1">
                  <label className="text-xs font-bold text-muted-foreground">Titre de la tâche</label>
                  <input
                    type="text"
                    required
                    placeholder="Ex: Refactoriser le module auth, Réviser chapitre 4..."
                    value={name}
                    onChange={e => setName(e.target.value)}
                    className="w-full px-4 py-2.5 rounded-2xl bg-muted/60 border border-border text-sm focus:outline-none focus:ring-2 focus:ring-primary"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-bold text-muted-foreground">Description (optionnelle)</label>
                  <input
                    type="text"
                    placeholder="Détails, liens, contexte..."
                    value={description}
                    onChange={e => setDescription(e.target.value)}
                    className="w-full px-4 py-2.5 rounded-2xl bg-muted/60 border border-border text-sm focus:outline-none focus:ring-2 focus:ring-primary"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-muted-foreground">Domaine</label>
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
                    <label className="text-xs font-bold text-muted-foreground">Échéance (Deadline)</label>
                    <input
                      type="date"
                      value={deadline}
                      onChange={e => setDeadline(e.target.value)}
                      className="w-full px-4 py-2.5 rounded-2xl bg-muted/60 border border-border text-sm focus:outline-none focus:ring-2 focus:ring-primary"
                    />
                  </div>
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
                  Ajouter la tâche
                </button>
              </div>
            </motion.form>
          )}
        </AnimatePresence>

        {/* Task list */}
        <div className="space-y-2.5">
          {filteredTasks.length === 0 ? (
            <div className="text-center py-12 text-muted-foreground">
              <ListTodo className="w-12 h-12 mx-auto text-muted-foreground/40 mb-3" />
              {tasks.length === 0 ? (
                <>
                  <p className="text-sm font-bold">Aucune tâche créée</p>
                  <p className="text-xs mt-1">Ajoute une tâche : chaque tâche terminée rapporte 25 XP.</p>
                </>
              ) : (
                <>
                  <p className="text-sm font-bold">Aucune tâche pour ces filtres</p>
                  <button
                    type="button"
                    onClick={() => { setFilterDomain('all'); setFilterStatus('all'); }}
                    className="text-xs mt-2 underline hover:text-foreground"
                  >
                    Afficher toutes les tâches
                  </button>
                </>
              )}
            </div>
          ) : (
            filteredTasks.map(task => {
              const meta = DOMAIN_CONFIG[task.domain] || DOMAIN_CONFIG.personal;
              return (
                <div
                  key={task.id}
                  className={`p-4 rounded-2xl border transition-all flex items-center justify-between gap-4 ${
                    task.completed
                      ? 'bg-muted/30 border-border/40 text-muted-foreground'
                      : 'bg-card border-border/70 hover:border-border text-foreground shadow-sm'
                  }`}
                >
                  <div
                    onClick={() => onToggleTask(task.id)}
                    className="flex items-center gap-3.5 min-w-0 cursor-pointer flex-1"
                  >
                    <button
                      type="button"
                      className={`w-6 h-6 rounded-lg flex items-center justify-center shrink-0 border transition-all ${
                        task.completed
                          ? 'bg-primary border-primary text-white shadow-sm'
                          : 'border-muted-foreground/40 hover:border-primary'
                      }`}
                    >
                      {task.completed && <CheckCircle2 className="w-4 h-4" />}
                    </button>

                    <div className="min-w-0 space-y-0.5">
                      <p
                        className={`text-sm font-bold truncate ${
                          task.completed ? 'line-through text-muted-foreground' : 'text-foreground'
                        }`}
                      >
                        {task.name}
                      </p>
                      {task.description && (
                        <p className="text-xs text-muted-foreground truncate">{task.description}</p>
                      )}
                      <div className="flex items-center gap-2 pt-0.5">
                        <span className={`text-[10px] font-bold px-2 py-0.5 rounded-md border ${meta.bg}`}>
                          {meta.icon} {meta.label}
                        </span>
                        {task.deadline && (
                          <span className="text-[10px] text-muted-foreground flex items-center gap-1">
                            <Calendar className="w-3 h-3" />
                            {task.deadline}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-3 shrink-0">
                    <span
                      className={`text-xs font-black ${
                        task.completed ? 'text-primary' : 'text-muted-foreground'
                      }`}
                    >
                      {task.completed ? 'Accomplie' : '+25 XP'}
                    </span>
                    <button
                      onClick={() => onDeleteTask(task.id)}
                      className="p-2 rounded-xl text-muted-foreground hover:text-red-500 hover:bg-red-500/10 transition-colors"
                      title="Supprimer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
