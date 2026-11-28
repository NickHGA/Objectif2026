import { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  ArrowLeft,
  Plus,
  Trash2,
  FolderGit2,
  ExternalLink,
  Github,
  Globe,
  Sliders,
  CheckCircle2,
} from 'lucide-react';
import { Project, Domain } from '../types';
import { DOMAIN_CONFIG } from '../utils/auraUtils';
import { getTodayDate } from '../utils/dateUtils';

interface ProjectManagerProps {
  projects: Project[];
  onAddProject: (project: Omit<Project, 'id' | 'createdAt'>) => void;
  onUpdateProjectProgression: (projectId: string, progression: number) => void;
  onDeleteProject: (id: string) => void;
  onNavigate: (view: any) => void;
}

export function ProjectManager({
  projects,
  onAddProject,
  onUpdateProjectProgression,
  onDeleteProject,
  onNavigate,
}: ProjectManagerProps) {
  const [showForm, setShowForm] = useState(false);

  // Form states
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [domain, setDomain] = useState<Domain>('tech');
  const [technologies, setTechnologies] = useState('React, TypeScript, Tailwind');
  const [objectives, setObjectives] = useState('');
  const [githubUrl, setGithubUrl] = useState('');
  const [deploymentUrl, setDeploymentUrl] = useState('');
  const [progression, setProgression] = useState(25);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;

    onAddProject({
      name: name.trim(),
      description: description.trim(),
      domain,
      status: 'active',
      technologies: technologies
        .split(',')
        .map(t => t.trim())
        .filter(Boolean),
      objectives: objectives
        .split('\n')
        .map(o => o.trim())
        .filter(Boolean),
      tasks: [],
      progression,
      startDate: getTodayDate(),
      githubUrl: githubUrl.trim() || undefined,
      deploymentUrl: deploymentUrl.trim() || undefined,
    });

    setName('');
    setDescription('');
    setGithubUrl('');
    setDeploymentUrl('');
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
                Projets & Réalisations
              </h1>
              <p className="text-xs text-muted-foreground">
                Suis l'avancement de tes livrables concrets
              </p>
            </div>
          </div>

          <button
            onClick={() => setShowForm(!showForm)}
            className="px-4 py-2.5 rounded-2xl bg-primary text-primary-foreground font-bold text-xs flex items-center gap-2 shadow-lg shadow-primary/20 active:scale-95 transition-all"
          >
            <Plus className="w-4 h-4" />
            Nouveau projet
          </button>
        </div>

        {/* Add Project Form Modal */}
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
                Créer un nouveau projet
              </h3>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1 sm:col-span-2">
                  <label className="text-xs font-bold text-muted-foreground">Nom du projet</label>
                  <input
                    type="text"
                    required
                    placeholder="Ex: SaaS E-commerce, Application Mobile..."
                    value={name}
                    onChange={e => setName(e.target.value)}
                    className="w-full px-4 py-2.5 rounded-2xl bg-muted/60 border border-border text-sm focus:outline-none focus:ring-2 focus:ring-primary"
                  />
                </div>

                <div className="space-y-1 sm:col-span-2">
                  <label className="text-xs font-bold text-muted-foreground">Description</label>
                  <textarea
                    rows={2}
                    placeholder="Objectif du projet, utilité..."
                    value={description}
                    onChange={e => setDescription(e.target.value)}
                    className="w-full px-4 py-2.5 rounded-2xl bg-muted/60 border border-border text-sm focus:outline-none focus:ring-2 focus:ring-primary"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-bold text-muted-foreground">Domaine</label>
                  <select
                    value={domain}
                    onChange={e => setDomain(e.target.value as Domain)}
                    className="w-full px-4 py-2.5 rounded-2xl bg-muted/60 border border-border text-sm focus:outline-none focus:ring-2 focus:ring-primary"
                  >
                    <option value="tech">💻 Tech & Code</option>
                    <option value="english">🌍 Anglais & International</option>
                    <option value="finance">📈 Finance & Business</option>
                    <option value="university">🎓 Études</option>
                    <option value="personal">🎯 Personnel</option>
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-bold text-muted-foreground">Technologies (séparées par des virgules)</label>
                  <input
                    type="text"
                    placeholder="Laravel, React, PostgreSQL..."
                    value={technologies}
                    onChange={e => setTechnologies(e.target.value)}
                    className="w-full px-4 py-2.5 rounded-2xl bg-muted/60 border border-border text-sm focus:outline-none focus:ring-2 focus:ring-primary"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-bold text-muted-foreground">Lien GitHub (optionnel)</label>
                  <input
                    type="url"
                    placeholder="https://github.com/..."
                    value={githubUrl}
                    onChange={e => setGithubUrl(e.target.value)}
                    className="w-full px-4 py-2.5 rounded-2xl bg-muted/60 border border-border text-sm focus:outline-none focus:ring-2 focus:ring-primary"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-bold text-muted-foreground">Lien Démo / Live (optionnel)</label>
                  <input
                    type="url"
                    placeholder="https://..."
                    value={deploymentUrl}
                    onChange={e => setDeploymentUrl(e.target.value)}
                    className="w-full px-4 py-2.5 rounded-2xl bg-muted/60 border border-border text-sm focus:outline-none focus:ring-2 focus:ring-primary"
                  />
                </div>

                <div className="space-y-1 sm:col-span-2">
                  <label className="text-xs font-bold text-muted-foreground">Progression initiale ({progression}%)</label>
                  <input
                    type="range"
                    min="0"
                    max="100"
                    value={progression}
                    onChange={e => setProgression(Number(e.target.value))}
                    className="w-full"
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
                  Créer le projet
                </button>
              </div>
            </motion.form>
          )}
        </AnimatePresence>

        {/* Project cards */}
        <div className="space-y-4">
          {projects.length === 0 ? (
            <div className="text-center py-12 text-muted-foreground">
              <FolderGit2 className="w-12 h-12 mx-auto text-muted-foreground/40 mb-3" />
              <p className="text-sm font-bold">Aucun projet en cours</p>
              <p className="text-xs mt-1">Crée un projet pour suivre tes grandes réalisations !</p>
            </div>
          ) : (
            projects.map(project => {
              const meta = DOMAIN_CONFIG[project.domain] || DOMAIN_CONFIG.personal;
              return (
                <div
                  key={project.id}
                  className="p-6 rounded-3xl bg-card border border-border/70 shadow-sm space-y-5"
                >
                  <div className="flex items-start justify-between gap-4">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <span className={`text-[10px] font-bold px-2 py-0.5 rounded-md border ${meta.bg}`}>
                          {meta.icon} {meta.label}
                        </span>
                        <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-500 border border-emerald-500/20">
                          {project.status}
                        </span>
                      </div>
                      <h3 className="font-black text-xl text-foreground">{project.name}</h3>
                      {project.description && (
                        <p className="text-xs text-muted-foreground max-w-2xl">{project.description}</p>
                      )}
                    </div>

                    <button
                      onClick={() => onDeleteProject(project.id)}
                      className="p-2 rounded-xl text-muted-foreground hover:text-red-500 hover:bg-red-500/10 transition-colors"
                      title="Supprimer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>

                  {/* Progression slider */}
                  <div className="space-y-2 p-4 rounded-2xl bg-muted/40 border border-border/40">
                    <div className="flex items-center justify-between text-xs font-bold">
                      <span className="flex items-center gap-1.5 text-foreground">
                        <Sliders className="w-3.5 h-3.5 text-primary" />
                        Progression du projet
                      </span>
                      <span className="text-primary font-black">{project.progression}%</span>
                    </div>
                    <input
                      type="range"
                      min="0"
                      max="100"
                      value={project.progression}
                      onChange={e => onUpdateProjectProgression(project.id, Number(e.target.value))}
                      className="w-full accent-primary"
                    />
                  </div>

                  {/* Tech stack & Links */}
                  <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-border/40">
                    <div className="flex flex-wrap gap-1.5">
                      {project.technologies.map(tech => (
                        <span
                          key={tech}
                          className="text-[10px] font-semibold px-2.5 py-1 rounded-lg bg-muted text-foreground"
                        >
                          {tech}
                        </span>
                      ))}
                    </div>

                    <div className="flex items-center gap-3 text-xs font-bold">
                      {project.githubUrl && (
                        <a
                          href={project.githubUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="px-3 py-1.5 rounded-xl bg-muted text-muted-foreground hover:text-foreground flex items-center gap-1.5 transition-colors"
                        >
                          <Github className="w-3.5 h-3.5" />
                          Code
                        </a>
                      )}
                      {project.deploymentUrl && (
                        <a
                          href={project.deploymentUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="px-3 py-1.5 rounded-xl bg-primary/10 text-primary hover:bg-primary/20 flex items-center gap-1.5 transition-colors"
                        >
                          <Globe className="w-3.5 h-3.5" />
                          Démo Live
                        </a>
                      )}
                    </div>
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
