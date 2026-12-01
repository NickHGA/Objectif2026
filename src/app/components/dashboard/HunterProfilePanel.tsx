import * as React from 'react';
import { Shield, Sparkles, Award, Flame, CheckCircle2, Zap, ShoppingBag, Pencil, Check, X } from 'lucide-react';
import { HUNTER_NAME_MAX_LENGTH } from '../../utils/hunterProfile';
import { describeStorageError } from '../../utils/storageErrors';
import { LevelInfo } from '../../utils/auraUtils';
import { HunterRank, SystemBadge } from '../system/SystemBadge';
import { SystemProgress } from '../system/SystemProgress';
import { SystemDivider } from '../system/SystemDivider';
import { getAvatarFallback } from '../../config/assets';
import type { EquippedProfileView } from '../../utils/shopModel';
import { CosmeticThumbnail } from '../cosmetics3d/CosmeticFallback';
import { cn } from '../ui/utils';

export interface HunterProfilePanelProps {
  levelInfo: LevelInfo;
  hunterRank: HunterRank;
  badgesCount: number;
  completedHabitsToday: number;
  totalHabitsToday: number;
  completedTasksToday: number;
  playerName?: string;
  /** Solde d'Éclats d'Aura (P1-07), égal à la somme du registre. */
  auraShards?: number;
  /** Dernières écritures du registre ÉA, la plus récente d'abord. */
  auraHistory?: { id: string; label: string; amount: number; atUtc: string }[];
  /** Objets équipés (P1-08e) : cadre, aura et titre appliqués à l'avatar, liste des 5 emplacements. */
  equipped?: EquippedProfileView;
  /** Ouvre la Boutique et Inventaire. */
  onOpenShop?: () => void;
  /** Renomme le chasseur (P1-09) ; absent -> nom non modifiable ici. */
  onRename?: (name: string) => Promise<{ success: boolean; error?: string }>;
  className?: string;
}

/** Nom du chasseur, modifiable sur place (P1-09) : Entrée valide, Échap annule, refus affiché sans rien écrire. */
function HunterNameEditor({
  name,
  onRename,
}: {
  name: string;
  onRename?: (name: string) => Promise<{ success: boolean; error?: string }>;
}) {
  const [editing, setEditing] = React.useState(false);
  const [draft, setDraft] = React.useState(name);
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const start = () => { setDraft(name); setError(null); setEditing(true); };
  const cancel = () => { setEditing(false); setError(null); };
  const save = async () => {
    if (!onRename || saving) return;
    setSaving(true);
    const res = await onRename(draft);
    setSaving(false);
    if (res.success) { setEditing(false); setError(null); }
    else setError(describeStorageError(res.error).message);
  };

  if (!editing) {
    return (
      <div className="mt-3 flex items-center justify-center gap-1.5">
        <h3 className="text-base font-black font-orbitron tracking-wider text-foreground break-all" data-testid="hunter-name">
          {name}
        </h3>
        {onRename && (
          <button
            type="button"
            onClick={start}
            className="rounded-md p-1 text-muted-foreground hover:text-primary hover:bg-primary/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            aria-label="Modifier le nom du chasseur"
            title="Modifier le nom"
          >
            <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        )}
      </div>
    );
  }

  return (
    <form
      className="mt-3 w-full"
      onSubmit={e => { e.preventDefault(); void save(); }}
      onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); cancel(); } }}
    >
      <div className="flex items-center gap-1.5">
        <input
          autoFocus
          value={draft}
          onChange={e => setDraft(e.target.value)}
          maxLength={HUNTER_NAME_MAX_LENGTH}
          aria-label="Nom du chasseur"
          aria-invalid={error ? true : undefined}
          className="min-w-0 flex-1 rounded-md border border-border bg-background/60 px-2 py-1 text-sm font-bold text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        />
        <button type="submit" disabled={saving} aria-label="Enregistrer le nom" className="rounded-md p-1.5 text-emerald-400 hover:bg-emerald-500/10 disabled:opacity-50">
          <Check className="w-4 h-4" aria-hidden="true" />
        </button>
        <button type="button" onClick={cancel} aria-label="Annuler" className="rounded-md p-1.5 text-muted-foreground hover:bg-muted">
          <X className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>
      {error && <p role="alert" className="mt-1 text-[11px] text-rose-400">{error}</p>}
    </form>
  );
}

/**
 * Associe un identifiant d'avatar de repli au rang Hunter calculé.
 */
function getRankAvatarId(rank: HunterRank): string {
  switch (rank) {
    case 'LEGEND':
    case 'S':
      return 'avatar-shadow-monarch';
    case 'A':
    case 'B':
      return 'avatar-shadow-soldier';
    case 'C':
    case 'D':
    case 'E':
    default:
      return 'avatar-hunter-novice';
  }
}

/**
 * Couleurs d'anneau holographique par rang Hunter
 */
const rankRingStyles: Record<HunterRank, string> = {
  E: 'ring-slate-500/40 shadow-[0_0_15px_rgba(100,116,139,0.2)]',
  D: 'ring-emerald-500/50 shadow-[0_0_15px_rgba(16,185,129,0.3)]',
  C: 'ring-sky-500/60 shadow-[0_0_15px_rgba(56,189,248,0.35)]',
  B: 'ring-blue-500/60 shadow-[0_0_18px_rgba(37,99,235,0.4)]',
  A: 'ring-purple-500/70 shadow-[0_0_20px_rgba(168,85,247,0.45)]',
  S: 'ring-amber-400/80 shadow-[0_0_24px_rgba(245,196,81,0.55)]',
  LEGEND: 'ring-amber-300 shadow-[0_0_28px_rgba(245,196,81,0.7)] animate-pulse',
};

export function HunterProfilePanel({
  levelInfo,
  hunterRank,
  badgesCount,
  completedHabitsToday,
  totalHabitsToday,
  completedTasksToday,
  playerName = 'Chasseur',
  auraShards = 0,
  auraHistory = [],
  equipped,
  onOpenShop,
  onRename,
  className,
}: HunterProfilePanelProps) {
  const avatarId = getRankAvatarId(hunterRank);
  const avatarFallbackSrc = getAvatarFallback(avatarId);
  const ringStyle = rankRingStyles[hunterRank] || rankRingStyles.E;
  // P1-08e : un cadre équipé remplace l'anneau de rang ; une aura entoure l'avatar ; un titre remplace le titre de niveau.
  const frame = equipped?.bySlot.avatarFrame;
  const aura = equipped?.bySlot.aura;
  const title = equipped?.bySlot.title;

  // Calcul du taux de complétion des habitudes du jour
  const habitRate = totalHabitsToday > 0 ? Math.round((completedHabitsToday / totalHabitsToday) * 100) : 0;

  return (
    <div
      className={cn(
        'w-full max-w-[320px] p-4 space-y-4 select-none',
        'transition-colors duration-300 font-sans',
        className
      )}
    >
      {/* ── 1. EN-TÊTE : SYSTEM / HUNTER STATUS ── */}
      <div className="flex items-center justify-between pb-3 border-b border-border/50">
        <div className="flex items-center gap-2">
          <div className="p-1 rounded bg-primary/10 text-primary border border-primary/20">
            <Shield className="w-3.5 h-3.5" />
          </div>
          <span className="text-[11px] font-black font-orbitron tracking-widest text-foreground uppercase">
            STATUT CHASSEUR
          </span>
        </div>
        <span className="text-[9px] font-bold font-orbitron px-2 py-0.5 rounded-full bg-primary/15 text-primary border border-primary/25 tracking-wider uppercase">
          SYSTEM
        </span>
      </div>

      {/* ── 2 & 3. AVATAR CENTRAL & CADRE LUMINEUX ── */}
      <div className="flex flex-col items-center text-center pt-1">
        <div className={cn('relative group rounded-full', aura?.fallbackPath)} data-aura={aura?.id}>
          {/* Anneau lumineux autour de l'avatar (cadre équipé, sinon couleur du rang) */}
          <div
            data-frame={frame?.id}
            className={cn(
              'w-24 h-24 rounded-full p-1 transition-all duration-300',
              'bg-gradient-to-b from-[#121629] to-[#070912]',
              frame ? frame.fallbackPath : ['ring-2', ringStyle]
            )}
          >
            <div className="w-full h-full rounded-full overflow-hidden bg-[#0D1020] flex items-center justify-center relative">
              <img
                src={avatarFallbackSrc}
                alt="Avatar du Chasseur"
                className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
                loading="lazy"
              />
            </div>
          </div>

          {/* Badge de niveau flottant sur l'avatar */}
          <div className="absolute -bottom-1 left-1/2 -translate-x-1/2 whitespace-nowrap px-2 py-0.5 rounded-full bg-[#070912] border border-border shadow-md">
            <span className="text-[10px] font-black font-orbitron text-primary tracking-wider">
              NIV. {levelInfo.level}
            </span>
          </div>
        </div>

        {/* Nom du joueur (modifiable, P1-09) */}
        <HunterNameEditor name={playerName} onRename={onRename} />

        {/* ── 4. BADGE DE RANG (E à LEGEND) ── */}
        <div className="mt-2 flex items-center justify-center gap-1.5">
          <SystemBadge rank={hunterRank} size="md">
            RANG {hunterRank}
          </SystemBadge>
        </div>

        {/* ── 8. TITRE HONORIFIQUE ── */}
        <p
          data-title={title?.id}
          className={cn('mt-1 text-xs font-semibold font-cinzel italic tracking-wide', title ? title.fallbackPath : 'text-muted-foreground')}
        >
          {title ? title.name : levelInfo.rankTitle}
        </p>
      </div>

      <SystemDivider variant="default" className="my-2" />

      {/* ── 5, 6 & 7. PROGRESSION DU NIVEAU & BARRE XP ── */}
      <div className="space-y-2 p-3 rounded-xl bg-muted/40 border border-border/50">
        <div className="flex items-center justify-between text-xs font-orbitron">
          <span className="flex items-center gap-1.5 font-bold text-foreground text-[11px] uppercase tracking-wider">
            <Zap className="w-3.5 h-3.5 text-amber-400 fill-amber-400" />
            Progression Niveau
          </span>
          <span className="text-[10px] font-bold text-primary font-mono tabular-nums">
            {levelInfo.progressPercent}%
          </span>
        </div>

        {/* Barre de progression XP */}
        <SystemProgress
          value={levelInfo.xpInCurrentLevel}
          max={levelInfo.xpNeededForNextLevel}
          variant="gold"
          size="md"
          showValue={false}
          aria-label="Progression vers le niveau suivant"
        />

        {/* Détail chiffré XP */}
        <div className="flex items-center justify-between text-[10px] font-mono text-muted-foreground">
          <span>
            {levelInfo.xpInCurrentLevel} / {levelInfo.xpNeededForNextLevel} XP
          </span>
          <span className="font-semibold text-foreground">
            Total : {levelInfo.totalXP.toLocaleString()} XP
          </span>
        </div>
      </div>

      {/* ── 9. STATISTIQUES ESSENTIELLES DU JOUR ── */}
      <div className="space-y-2">
        <span className="text-[10px] font-black font-orbitron uppercase tracking-wider text-muted-foreground px-1">
          Activité du Jour
        </span>

        <div className="grid grid-cols-3 gap-2">
          {/* Habitudes du jour */}
          <div className="p-2.5 rounded-xl bg-card border border-border/60 shadow-xs text-center flex flex-col justify-between">
            <div className="flex items-center justify-center text-orange-500 mb-1">
              <Flame className="w-3.5 h-3.5" />
            </div>
            <span className="text-xs font-black font-orbitron text-foreground tabular-nums">
              {completedHabitsToday}/{totalHabitsToday}
            </span>
            <span className="text-[9px] font-medium text-muted-foreground mt-0.5 truncate">
              Quêtes ({habitRate}%)
            </span>
          </div>

          {/* Tâches terminées aujourd'hui */}
          <div className="p-2.5 rounded-xl bg-card border border-border/60 shadow-xs text-center flex flex-col justify-between">
            <div className="flex items-center justify-center text-blue-500 mb-1">
              <CheckCircle2 className="w-3.5 h-3.5" />
            </div>
            <span className="text-xs font-black font-orbitron text-foreground tabular-nums">
              {completedTasksToday}
            </span>
            <span className="text-[9px] font-medium text-muted-foreground mt-0.5 truncate">
              Tâches faites
            </span>
          </div>

          {/* Badges obtenus */}
          <div className="p-2.5 rounded-xl bg-card border border-border/60 shadow-xs text-center flex flex-col justify-between">
            <div className="flex items-center justify-center text-amber-500 mb-1">
              <Award className="w-3.5 h-3.5" />
            </div>
            <span className="text-xs font-black font-orbitron text-foreground tabular-nums">
              {badgesCount}
            </span>
            <span className="text-[9px] font-medium text-muted-foreground mt-0.5 truncate">
              Trophées
            </span>
          </div>
        </div>

        {/* Éclats d'Aura (P1-07) : solde et dernières écritures du registre */}
        <div className="mt-3 rounded-xl border border-[#00E5FF]/30 bg-[#00E5FF]/5 p-3" data-testid="aura-shards">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-[11px] font-black uppercase tracking-widest text-[#00E5FF]">
              <Sparkles className="w-3.5 h-3.5" aria-hidden="true" /> Éclats d'Aura
            </span>
            <span className="text-sm font-black font-orbitron tabular-nums text-foreground">{auraShards} ÉA</span>
          </div>
          {auraHistory.length > 0 ? (
            <ul className="mt-2 space-y-1">
              {auraHistory.map(e => (
                <li key={e.id} className="flex items-center justify-between gap-2 text-[11px]">
                  <span className="truncate text-muted-foreground">{e.label}</span>
                  <span className={cn('shrink-0 font-bold tabular-nums', e.amount > 0 ? 'text-emerald-400' : 'text-rose-400')}>
                    {e.amount > 0 ? '+' : ''}{e.amount}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-2 text-[11px] text-muted-foreground">Réclame des quêtes pour gagner tes premiers éclats.</p>
          )}
        </div>
      </div>

      {/* ── 10. ÉQUIPEMENT (P1-08e) : miniatures 2D uniquement, aucun WebGL sur le tableau de bord ── */}
      {equipped && (
        <div className="space-y-2" data-testid="profile-equipment">
          <div className="flex items-center justify-between px-1">
            <span className="text-[10px] font-black font-orbitron uppercase tracking-wider text-muted-foreground">
              Équipement ({equipped.equippedCount}/{equipped.slots.length})
            </span>
            {onOpenShop && (
              <button
                type="button"
                onClick={onOpenShop}
                className="flex items-center gap-1 rounded-md px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-primary hover:bg-primary/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                <ShoppingBag className="w-3 h-3" aria-hidden="true" /> Boutique
              </button>
            )}
          </div>
          <ul className="space-y-1.5">
            {equipped.slots.map(s => (
              <li key={s.slot} data-slot={s.slot} className="flex items-center gap-2.5 rounded-lg border border-border/50 bg-card/60 px-2 py-1.5">
                {s.item ? (
                  <CosmeticThumbnail item={s.item} className="h-8 w-8 [&>svg]:h-4 [&>svg]:w-4" />
                ) : (
                  <div aria-hidden="true" className="h-8 w-8 shrink-0 rounded-full border border-dashed border-border/70" />
                )}
                <div className="min-w-0">
                  <p className="text-[9px] font-bold uppercase tracking-wider text-muted-foreground">{s.slotLabel}</p>
                  <p className={cn('truncate text-[11px] font-semibold', s.item ? 'text-foreground' : 'text-muted-foreground italic')}>
                    {s.item ? s.item.name : 'Par défaut'}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

HunterProfilePanel.displayName = 'HunterProfilePanel';
