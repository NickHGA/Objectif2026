import { useEffect, useState } from 'react';
import { Timer, Play, Pause, Square, X } from 'lucide-react';
import { toast } from 'sonner';
import type { Domain } from '../types/domain';
import type { Session } from '../types/sessions';
import { DOMAIN_CONFIG } from '../utils/auraUtils';
import {
  FOCUS_PRESETS_MINUTES,
  startFocusSession,
  pauseFocusSession,
  resumeFocusSession,
  getElapsedMs,
  buildCompletedSession,
  saveRunningFocusSession,
  loadRunningFocusSession,
  clearRunningFocusSession,
  formatElapsed,
  type RunningFocusSession,
} from '../utils/focusSession';
import { describeStorageError } from '../utils/storageErrors';
import { SystemPanel } from './system/SystemPanel';
import { SystemButton } from './system/SystemButton';
import { SystemProgress } from './system/SystemProgress';
import { SystemModal } from './system/SystemModal';

export interface FocusSessionPanelProps {
  /** Enregistre la session terminée (transaction) ; les quêtes complete_session progressent. */
  onComplete: (session: Session) => Promise<{ success: boolean; error?: string }>;
}

/**
 * Sessions de focus (mission P1-06) : lancer, mettre en pause, reprendre, terminer, abandonner.
 * La durée est calculée à partir d'horodatages ; une session en cours survit à un rechargement.
 */
export function FocusSessionPanel({ onComplete }: FocusSessionPanelProps) {
  const [running, setRunning] = useState<RunningFocusSession | null>(() => loadRunningFocusSession());
  const [, setTick] = useState(0);
  const [title, setTitle] = useState('');
  const [domain, setDomain] = useState<Domain>('tech');
  const [planned, setPlanned] = useState<number>(25);
  const [saving, setSaving] = useState(false);
  const [confirmAbandon, setConfirmAbandon] = useState(false);

  // Rafraîchissement de l'affichage seulement : la durée vient toujours des horodatages
  useEffect(() => {
    if (!running || running.pausedAtUtc) return;
    const id = setInterval(() => setTick(t => t + 1), 1000);
    return () => clearInterval(id);
  }, [running]);

  const update = (next: RunningFocusSession | null) => {
    setRunning(next);
    if (next) saveRunningFocusSession(next);
    else clearRunningFocusSession();
  };

  const start = () => update(startFocusSession({ title, domain, plannedMinutes: planned }));

  const finish = async () => {
    if (!running || saving) return;
    let session: Session;
    try {
      session = buildCompletedSession(running);
    } catch {
      toast.warning('Session trop courte', { description: 'Une session doit durer au moins une minute pour être enregistrée.' });
      return;
    }
    setSaving(true);
    const res = await onComplete(session);
    setSaving(false);
    if (res.success) {
      update(null);
      toast.success('Session enregistrée', { description: `${session.duration} min de concentration · ${session.title}` });
    } else {
      // La session reste en cours : rien n'est perdu, le joueur peut réessayer
      toast.error('Session non enregistrée', { description: describeStorageError(res.error).message });
    }
  };

  const abandon = () => {
    setConfirmAbandon(false);
    update(null);
    toast('Session abandonnée', { description: 'Rien n\'a été enregistré.' });
  };

  if (!running) {
    return (
      <SystemPanel title="Session de focus" subtitle="Concentration" icon={<Timer className="w-5 h-5" aria-hidden="true" />}>
        <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end">
          <label className="block space-y-1 text-xs font-bold text-[#94A3B8] sm:flex-1 sm:min-w-[12rem]">
            <span>Sujet</span>
            <input
              value={title}
              onChange={e => setTitle(e.target.value)}
              placeholder="Session de focus"
              maxLength={80}
              className="w-full rounded-xl border border-[#334155] bg-[#0B1020] px-3 py-2 text-sm text-[#F8FAFC] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00E5FF]"
            />
          </label>
          <label className="block space-y-1 text-xs font-bold text-[#94A3B8] sm:min-w-[10rem]">
            <span>Domaine</span>
            <select
              value={domain}
              onChange={e => setDomain(e.target.value as Domain)}
              className="w-full rounded-xl border border-[#334155] bg-[#0B1020] px-3 py-2 text-sm text-[#F8FAFC] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00E5FF]"
            >
              {(Object.keys(DOMAIN_CONFIG) as Domain[]).map(d => (
                <option key={d} value={d}>{DOMAIN_CONFIG[d].label}</option>
              ))}
            </select>
          </label>
          <div className="space-y-1 text-xs font-bold text-[#94A3B8]">
            <span>Objectif</span>
            <div className="flex gap-1.5" role="group" aria-label="Durée visée">
              {FOCUS_PRESETS_MINUTES.map(m => (
                <button
                  key={m}
                  type="button"
                  aria-pressed={planned === m}
                  onClick={() => setPlanned(m)}
                  className={`rounded-xl border px-3 py-2 text-sm font-black transition-colors ${
                    planned === m ? 'border-[#00E5FF] bg-[#00E5FF]/10 text-[#00E5FF]' : 'border-[#334155] text-[#CBD5E1] hover:border-[#00E5FF]/50'
                  }`}
                >
                  {m} min
                </button>
              ))}
            </div>
          </div>
        </div>
        <div className="mt-4">
          <SystemButton variant="primary" leftIcon={<Play className="w-4 h-4" aria-hidden="true" />} onClick={start}>
            Lancer la session
          </SystemButton>
        </div>
      </SystemPanel>
    );
  }

  const elapsed = getElapsedMs(running);
  const plannedMs = running.plannedMinutes * 60000;
  const paused = !!running.pausedAtUtc;

  return (
    <SystemPanel
      title={running.title}
      subtitle={paused ? 'Session en pause' : 'Session en cours'}
      variant="cyan"
      glow={!paused}
      icon={<Timer className="w-5 h-5" aria-hidden="true" />}
      badge={DOMAIN_CONFIG[running.domain]?.label}
    >
      <div className="space-y-4">
        <p className="text-center text-5xl font-black tabular-nums text-[#F8FAFC]" aria-live="off" role="timer">
          {formatElapsed(elapsed)}
        </p>
        <SystemProgress
          value={Math.min(elapsed, plannedMs)}
          max={plannedMs}
          variant={elapsed >= plannedMs ? 'emerald' : 'cyan'}
          showValue={false}
          label={`Objectif : ${running.plannedMinutes} min`}
        />
        {elapsed >= plannedMs && (
          <p className="text-center text-sm font-bold text-emerald-400">Objectif atteint. Tu peux terminer ou continuer.</p>
        )}
        <div className="flex flex-wrap justify-center gap-2">
          {paused ? (
            <SystemButton variant="secondary" leftIcon={<Play className="w-4 h-4" aria-hidden="true" />} onClick={() => update(resumeFocusSession(running))}>
              Reprendre
            </SystemButton>
          ) : (
            <SystemButton variant="secondary" leftIcon={<Pause className="w-4 h-4" aria-hidden="true" />} onClick={() => update(pauseFocusSession(running))}>
              Pause
            </SystemButton>
          )}
          <SystemButton variant="primary" loading={saving} leftIcon={<Square className="w-4 h-4" aria-hidden="true" />} onClick={finish}>
            Terminer
          </SystemButton>
          <SystemButton variant="ghost" disabled={saving} leftIcon={<X className="w-4 h-4" aria-hidden="true" />} onClick={() => setConfirmAbandon(true)}>
            Abandonner
          </SystemButton>
        </div>
      </div>

      <SystemModal
        open={confirmAbandon}
        onOpenChange={setConfirmAbandon}
        title="Abandonner la session ?"
        description={`${formatElapsed(elapsed)} de concentration ne seront pas enregistrées.`}
        actions={
          <>
            <SystemButton variant="ghost" onClick={() => setConfirmAbandon(false)}>Continuer</SystemButton>
            <SystemButton variant="danger" onClick={abandon}>Abandonner</SystemButton>
          </>
        }
      >
        <p className="text-sm text-[#CBD5E1]">Aucune pénalité, mais cette session ne comptera pas pour tes quêtes.</p>
      </SystemModal>
    </SystemPanel>
  );
}
