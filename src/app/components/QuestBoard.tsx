import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Scroll, Swords, Crown, History, Hourglass, Sparkles, Check, X, RotateCcw, AlertTriangle, Gem, Clock } from 'lucide-react';
import type { StorageVersioned } from '../storage/types';
import { SystemPanel } from './system/SystemPanel';
import { SystemCard } from './system/SystemCard';
import { SystemBadge } from './system/SystemBadge';
import { SystemButton } from './system/SystemButton';
import { SystemProgress } from './system/SystemProgress';
import { SystemModal } from './system/SystemModal';
import { buildQuestBoardModel, formatCountdown, type QuestCardView } from '../utils/questBoardModel';
import { notifyClaimOutcome, notifyMutationFailure, type ClaimOutcomeLike } from '../utils/storageNotifications';
import { toast } from 'sonner';

type MutationOutcome = { success: boolean; error?: string };

export interface QuestBoardProps {
  storage: StorageVersioned;
  onAccept: (questId: string) => Promise<MutationOutcome>;
  onDecline: (questId: string) => Promise<MutationOutcome>;
  onClaim: (questId: string) => Promise<ClaimOutcomeLike>;
  /** Tests : instant figé. Sinon l'horloge est rafraîchie chaque minute (compte à rebours). */
  nowUtc?: string;
}

const HISTORY_PAGE = 10;

const formatDateTime = (iso?: string) =>
  iso
    ? new Date(iso).toLocaleString('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
    : '';

/**
 * Quest Board (mission P1-05) : propositions, quêtes en cours, quêtes à réclamer, historique.
 * Toutes les données affichées viennent de buildQuestBoardModel (testé) ; ce composant ne fait
 * qu'afficher et relayer les actions du joueur.
 */
export function QuestBoard({ storage, onAccept, onDecline, onClaim, nowUtc }: QuestBoardProps) {
  const [tick, setTick] = useState(() => Date.now());
  useEffect(() => {
    if (nowUtc) return;
    const id = setInterval(() => setTick(Date.now()), 60_000);
    return () => clearInterval(id);
  }, [nowUtc]);

  const now = nowUtc ?? new Date(tick).toISOString();
  const model = useMemo(() => buildQuestBoardModel(storage, now), [storage, now]);

  const [busyId, setBusyId] = useState<string | null>(null);
  const [declineTarget, setDeclineTarget] = useState<QuestCardView | null>(null);
  const [historyShown, setHistoryShown] = useState(HISTORY_PAGE);

  const run = async (questId: string, action: () => Promise<void>) => {
    if (busyId) return;
    setBusyId(questId);
    try {
      await action();
    } catch (err) {
      console.error('[QUEST BOARD] Action impossible', questId, err);
      notifyMutationFailure(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyId(null);
    }
  };

  const accept = (q: QuestCardView) =>
    run(q.id, async () => {
      const res = await onAccept(q.id);
      if (res.success) toast.success('Quête acceptée', { description: q.title });
      else notifyMutationFailure(res.error);
    });

  const confirmDecline = () => {
    const q = declineTarget;
    setDeclineTarget(null);
    if (!q) return;
    run(q.id, async () => {
      const res = await onDecline(q.id);
      if (res.success) {
        if (q.legendaryTier) toast('Épreuve légendaire reportée', { description: 'Elle reviendra dans 7 jours, identique.' });
        else toast('Proposition refusée', { description: 'Aucune pénalité. Elle pourra revenir lors d\'un prochain cycle.' });
      } else notifyMutationFailure(res.error);
    });
  };

  const claim = (q: QuestCardView) =>
    run(q.id, async () => {
      notifyClaimOutcome(await onClaim(q.id), q.id);
    });

  const proposalsCount = model.dailyProposals.length + model.mainProposals.length + model.legendaryProposals.length;

  return (
    <div className="space-y-6 pb-24 md:pb-6" data-testid="quest-board">
      <header className="space-y-1">
        <h1 className="text-2xl sm:text-3xl font-black tracking-tight text-[#F8FAFC]">Tableau des Quêtes</h1>
        <p className="text-sm text-[#94A3B8]">
          AURA propose, tu décides. Une quête ne devient active que si tu l'acceptes.
        </p>
      </header>

      {/* 1. À RÉCLAMER (en premier : action la plus gratifiante) */}
      {model.readyToClaim.length > 0 && (
        <SystemPanel
          title="Récompenses à réclamer"
          subtitle="Quêtes terminées"
          variant="gold"
          glow
          icon={<Crown className="w-5 h-5" aria-hidden="true" />}
          badge={`${model.readyToClaim.length}`}
          data-zone="ready"
        >
          <div className="grid gap-3 lg:grid-cols-2">
            {model.readyToClaim.map(q => (
              <QuestCard key={q.id} quest={q} accent="gold">
                <SystemButton
                  variant="gold"
                  size="sm"
                  loading={busyId === q.id}
                  disabled={busyId !== null}
                  leftIcon={<Sparkles className="w-4 h-4" aria-hidden="true" />}
                  onClick={() => claim(q)}
                >
                  Réclamer
                </SystemButton>
              </QuestCard>
            ))}
          </div>
        </SystemPanel>
      )}

      {/* 2. PROPOSITIONS */}
      <SystemPanel
        title="Propositions"
        subtitle="À accepter ou refuser"
        variant="cyan"
        icon={<Scroll className="w-5 h-5" aria-hidden="true" />}
        badge={`${proposalsCount}`}
        data-zone="proposals"
      >
        {proposalsCount === 0 ? (
          <EmptyState text="Aucune proposition pour l'instant. De nouvelles quêtes arrivent chaque jour à partir de tes habitudes, tâches et projets." />
        ) : (
          <div className="space-y-5">
            {model.legendaryProposals.length > 0 && (
              <ProposalGroup title="Légendaires" hint="N'expirent jamais. « Plus tard » la masque 7 jours.">
                {model.legendaryProposals.map(q => (
                  <ProposalCard key={q.id} quest={q} busy={busyId === q.id} disabled={busyId !== null}
                    onAccept={() => accept(q)} onDecline={() => setDeclineTarget(q)} />
                ))}
              </ProposalGroup>
            )}
            {model.dailyProposals.length > 0 && (
              <ProposalGroup title="Quotidiennes" hint="Expirent à minuit si elles ne sont pas acceptées.">
                {model.dailyProposals.map(q => (
                  <ProposalCard key={q.id} quest={q} busy={busyId === q.id} disabled={busyId !== null}
                    onAccept={() => accept(q)} onDecline={() => setDeclineTarget(q)} />
                ))}
              </ProposalGroup>
            )}
            {model.mainProposals.length > 0 && (
              <ProposalGroup title="Principales" hint={`N'expirent pas. ${model.activeMainCount}/2 en cours.`}>
                {model.mainProposals.map(q => (
                  <ProposalCard key={q.id} quest={q} busy={busyId === q.id} disabled={busyId !== null}
                    onAccept={() => accept(q)} onDecline={() => setDeclineTarget(q)} />
                ))}
              </ProposalGroup>
            )}
          </div>
        )}
      </SystemPanel>

      {/* 3. EN COURS */}
      <SystemPanel
        title="Quêtes en cours"
        subtitle="Acceptées"
        variant="purple"
        icon={<Swords className="w-5 h-5" aria-hidden="true" />}
        badge={`${model.active.length}`}
        data-zone="active"
      >
        {model.active.length === 0 ? (
          <EmptyState text="Aucune quête en cours. Accepte une proposition pour commencer." />
        ) : (
          <div className="grid gap-3 lg:grid-cols-2">
            {model.active.map(q => <QuestCard key={q.id} quest={q} accent="purple" />)}
          </div>
        )}
      </SystemPanel>

      {/* 4. HISTORIQUE */}
      <SystemPanel
        title="Historique"
        subtitle="Réclamées, expirées, refusées"
        icon={<History className="w-5 h-5" aria-hidden="true" />}
        badge={`${model.history.length}`}
        data-zone="history"
      >
        {model.history.length === 0 ? (
          <EmptyState text="Ton historique de quêtes apparaîtra ici." />
        ) : (
          <div className="space-y-2">
            <ul className="divide-y divide-[#1E293B]">
              {model.history.slice(0, historyShown).map(q => (
                <li key={q.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                  <div className="min-w-0 flex items-center gap-2">
                    <SystemBadge rank={q.rank} size="sm">{q.rank}</SystemBadge>
                    <span className="truncate text-sm font-bold text-[#E2E8F0]">{q.title}</span>
                  </div>
                  <div className="flex items-center gap-2 text-xs text-[#94A3B8]">
                    <span className={q.status === 'claimed' ? 'text-[#F5C451] font-bold' : ''}>{q.statusLabel}</span>
                    {q.status === 'claimed' && q.creditedBonusXp !== undefined && (
                      <span>+{q.creditedBonusXp} XP bonus · +{q.auraShards} ÉA</span>
                    )}
                    <span>{formatDateTime(q.closedAtUtc)}</span>
                    {q.archived && <span className="rounded border border-[#334155] px-1.5 py-0.5 text-[10px] uppercase">Archivée</span>}
                  </div>
                </li>
              ))}
            </ul>
            {model.history.length > historyShown && (
              <SystemButton variant="ghost" size="sm" onClick={() => setHistoryShown(n => n + HISTORY_PAGE)}>
                Afficher plus ({model.history.length - historyShown} restantes)
              </SystemButton>
            )}
          </div>
        )}
      </SystemPanel>

      <SystemModal
        open={declineTarget !== null}
        onOpenChange={open => { if (!open) setDeclineTarget(null); }}
        title={declineTarget?.legendaryTier ? 'Reporter cette épreuve ?' : 'Refuser cette quête ?'}
        description={declineTarget?.title}
        variant="purple"
        actions={
          <>
            <SystemButton variant="ghost" onClick={() => setDeclineTarget(null)}>Annuler</SystemButton>
            <SystemButton variant="danger" onClick={confirmDecline}>{declineTarget?.legendaryTier ? 'Plus tard' : 'Refuser'}</SystemButton>
          </>
        }
      >
        {declineTarget?.legendaryTier ? (
          <p className="text-sm text-[#CBD5E1]">
            Aucune pénalité. L'épreuve n'est pas perdue : elle reviendra dans 7 jours, avec la même récompense.
          </p>
        ) : (
          <p className="text-sm text-[#CBD5E1]">
            Aucune pénalité. Cette proposition ne reviendra pas {declineTarget?.type === 'daily' ? "aujourd'hui" : 'cette semaine'},
            mais elle pourra être proposée à nouveau ensuite.
          </p>
        )}
      </SystemModal>
    </div>
  );
}

// ------------------------------------------------------------------
// Sous-composants
// ------------------------------------------------------------------

function EmptyState({ text }: { text: string }) {
  return <p className="py-4 text-sm text-[#94A3B8]">{text}</p>;
}

function ProposalGroup({ title, hint, children }: { title: string; hint: string; children: ReactNode }) {
  return (
    <section className="space-y-2">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-xs font-black uppercase tracking-widest text-[#38BDF8]">{title}</h3>
        <span className="text-xs text-[#64748B]">{hint}</span>
      </div>
      <div className="grid gap-3 lg:grid-cols-2">{children}</div>
    </section>
  );
}

function ProposalCard({ quest, busy, disabled, onAccept, onDecline }: {
  quest: QuestCardView;
  busy: boolean;
  disabled: boolean;
  onAccept: () => void;
  onDecline: () => void;
}) {
  return (
    <QuestCard quest={quest} accent={quest.legendaryTier ? 'gold' : 'cyan'}>
      <div className="flex flex-wrap items-center gap-2">
        <SystemButton
          variant="primary"
          size="sm"
          loading={busy}
          disabled={disabled || !quest.canAccept}
          leftIcon={<Check className="w-4 h-4" aria-hidden="true" />}
          onClick={onAccept}
        >
          Accepter
        </SystemButton>
        <SystemButton
          variant="ghost"
          size="sm"
          disabled={disabled}
          leftIcon={quest.legendaryTier ? <Clock className="w-4 h-4" aria-hidden="true" /> : <X className="w-4 h-4" aria-hidden="true" />}
          onClick={onDecline}
        >
          {quest.legendaryTier ? 'Plus tard' : 'Refuser'}
        </SystemButton>
      </div>
      {quest.acceptBlockedReason && (
        <p className="mt-2 flex items-center gap-1.5 text-xs font-bold text-amber-400">
          <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" /> {quest.acceptBlockedReason}
        </p>
      )}
    </QuestCard>
  );
}

function QuestCard({ quest, accent, children }: {
  quest: QuestCardView;
  accent: 'cyan' | 'purple' | 'gold';
  children?: ReactNode;
}) {
  const showBonusSplit = quest.status === 'active' || quest.status === 'ready_to_claim';
  return (
    <SystemCard accentColor={accent} data-quest-id={quest.id} data-status={quest.status} className="p-4 space-y-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <SystemBadge rank={quest.rank} size="sm">Rang {quest.rank}</SystemBadge>
            {quest.legendaryTier ? (
              <span className="inline-flex items-center gap-1 text-[11px] font-black uppercase tracking-wider text-[#F5C451]">
                <Gem className="w-3 h-3" aria-hidden="true" /> {quest.typeLabel} · palier {quest.legendaryTier}
              </span>
            ) : (
              <span className="text-[11px] font-bold uppercase tracking-wider text-[#94A3B8]">{quest.typeLabel}</span>
            )}
            {quest.rolloverCount > 0 && (
              <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[#A855F7]">
                <RotateCcw className="w-3 h-3" aria-hidden="true" />
                Reportée {quest.rolloverCount} fois
              </span>
            )}
          </div>
          <h3 className="text-base font-black text-[#F8FAFC] leading-tight">{quest.title}</h3>
          {quest.description && <p className="text-xs text-[#94A3B8]">{quest.description}</p>}
        </div>
        <div className="shrink-0 text-right">
          <p className="text-lg font-black text-[#F8FAFC] tabular-nums">{quest.announcedXp} XP</p>
          <p className="text-xs font-bold text-[#38BDF8]">+{quest.auraShards} ÉA</p>
          {quest.cosmeticsCount > 0 && (
            <p className="text-[11px] text-[#F5C451]">
              {quest.cosmeticNames.length > 0
                ? quest.cosmeticNames.map(n => `+ ${n}`).join(' · ')
                : `+${quest.cosmeticsCount} objet${quest.cosmeticsCount > 1 ? 's' : ''}`}
            </p>
          )}
        </div>
      </div>

      <ul className="space-y-2">
        {quest.criteria.map(c => (
          <li key={c.id} className="space-y-1">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className={c.unreachable ? 'text-amber-400' : 'text-[#CBD5E1]'}>
                {c.label} — {c.progress}/{c.target}
                {c.unreachable && ' · cible supprimée'}
              </span>
              {c.done && <Check className="w-3.5 h-3.5 text-emerald-400" aria-label="Critère rempli" />}
            </div>
            <SystemProgress value={c.progress} max={c.target} size="sm" showValue={false}
              variant={accent === 'gold' ? 'gold' : accent === 'purple' ? 'purple' : 'cyan'} />
          </li>
        ))}
      </ul>

      {showBonusSplit && (
        <p className="text-[11px] text-[#94A3B8]">
          Déjà gagné par tes actions : {quest.allocatedNativeXp} XP · Bonus à la réclamation : {quest.remainingBonusXp} XP
        </p>
      )}

      {quest.expiresInMs !== undefined && (
        <p className="flex items-center gap-1.5 text-[11px] font-bold text-[#38BDF8]">
          <Hourglass className="w-3.5 h-3.5" aria-hidden="true" />
          Expire dans {formatCountdown(quest.expiresInMs)}
        </p>
      )}

      {children}
    </SystemCard>
  );
}
