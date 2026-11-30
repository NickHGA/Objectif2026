import { useMemo, useState, type ReactNode } from 'react';
import { Backpack, Check, Lock, ShoppingBag, Sparkles, Store, X } from 'lucide-react';
import type { StorageVersioned } from '../storage/types';
import type { CosmeticSlot } from '../config/assets';
import { SystemPanel } from './system/SystemPanel';
import { SystemBadge } from './system/SystemBadge';
import { SystemButton } from './system/SystemButton';
import { SystemModal } from './system/SystemModal';
import { CosmeticPreview } from './cosmetics3d/CosmeticPreview';
import { CosmeticThumbnail, RARITY_COLOR } from './cosmetics3d/CosmeticFallback';
import {
  buildShopModel,
  CATEGORY_LABEL,
  CATEGORY_ORDER,
  filterShopCards,
  type ShopCardView,
  type ShopFilter,
} from '../utils/shopModel';
import { notifyMutationFailure } from '../utils/storageNotifications';
import { toast } from 'sonner';
import { cn } from './ui/utils';

type MutationOutcome = { success: boolean; error?: string };

export type ShopTab = 'shop' | 'inventory';

export interface CosmeticShopProps {
  storage: StorageVersioned;
  onPurchase: (itemId: string) => Promise<MutationOutcome>;
  onEquip: (itemId: string) => Promise<MutationOutcome>;
  onUnequip: (slot: CosmeticSlot) => Promise<MutationOutcome>;
  /** Tests : onglet et objet sélectionné initiaux, instant figé. */
  initialTab?: ShopTab;
  initialSelectedId?: string;
  nowUtc?: string;
}

/**
 * Boutique et Inventaire (mission P1-08d). Grille 2D filtrable, un seul aperçu 3D (objet
 * sélectionné), achat confirmé par SystemModal, équipement et retrait par emplacement.
 * Les données viennent de buildShopModel (testé) ; les mutations de utils/cosmeticShop.ts.
 */
export function CosmeticShop({
  storage,
  onPurchase,
  onEquip,
  onUnequip,
  initialTab = 'shop',
  initialSelectedId,
  nowUtc,
}: CosmeticShopProps) {
  const model = useMemo(() => buildShopModel(storage, nowUtc), [storage, nowUtc]);
  const [tab, setTab] = useState<ShopTab>(initialTab);
  const [filter, setFilter] = useState<ShopFilter>('all');
  const [selectedId, setSelectedId] = useState<string | undefined>(initialSelectedId);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const visible =
    tab === 'shop' ? filterShopCards(model.cards, filter) : model.cards.filter(c => c.status === 'owned');
  const selected =
    model.cards.find(c => c.id === selectedId && visible.includes(c)) ?? visible[0];
  const confirmCard = model.cards.find(c => c.id === confirmId) ?? null;

  const run = async (action: () => Promise<MutationOutcome>, success: () => void) => {
    if (busy) return;
    setBusy(true);
    try {
      const res = await action();
      if (res.success) success();
      else notifyMutationFailure(res.error);
    } catch (err) {
      console.error('[BOUTIQUE] Action impossible', err);
      notifyMutationFailure(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const confirmPurchase = () => {
    const card = confirmCard;
    setConfirmId(null);
    if (!card) return;
    run(
      () => onPurchase(card.id),
      () => toast.success('Objet acheté', { description: `${card.item.name} rejoint ton inventaire.` })
    );
  };

  const equip = (card: ShopCardView) =>
    run(() => onEquip(card.id), () => toast.success('Objet équipé', { description: card.item.name }));

  const unequip = (card: ShopCardView) =>
    run(() => onUnequip(card.item.slot), () => toast('Objet retiré', { description: card.item.name }));

  return (
    <div className="space-y-6 p-4 pb-24 sm:p-6 md:pb-6" data-testid="cosmetic-shop">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="space-y-1">
          <h1 className="text-2xl font-black tracking-tight text-[#F8FAFC] sm:text-3xl">Boutique d'Aura</h1>
          <p className="text-sm text-[#94A3B8]">Des cosmétiques, sans aucun effet sur l'XP, le rang ou les quêtes.</p>
        </div>
        <div className="flex items-center gap-2">
          <SystemBadge rank={model.rank} size="sm">RANG {model.rank}</SystemBadge>
          <span
            className="flex items-center gap-1.5 rounded-full border border-[#00E5FF]/40 bg-[#00E5FF]/10 px-3 py-1 text-sm font-black tabular-nums text-[#00E5FF]"
            data-testid="shop-balance"
          >
            <Sparkles className="h-4 w-4" aria-hidden="true" /> {model.balance} ÉA
          </span>
        </div>
      </header>

      <div role="tablist" aria-label="Boutique ou inventaire" className="flex gap-2">
        <TabButton active={tab === 'shop'} onClick={() => setTab('shop')} icon={<Store className="h-4 w-4" aria-hidden="true" />}>
          Boutique
        </TabButton>
        <TabButton active={tab === 'inventory'} onClick={() => setTab('inventory')} icon={<Backpack className="h-4 w-4" aria-hidden="true" />}>
          Inventaire ({model.ownedCount})
        </TabButton>
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="order-2 space-y-4 lg:order-1">
          {tab === 'shop' && (
            <div className="flex flex-wrap gap-2" role="group" aria-label="Filtrer par catégorie">
              {(['all', ...CATEGORY_ORDER] as ShopFilter[]).map(f => (
                <button
                  key={f}
                  type="button"
                  aria-pressed={filter === f}
                  onClick={() => setFilter(f)}
                  className={cn(
                    'rounded-full border px-3 py-1 text-xs font-bold transition-colors',
                    filter === f
                      ? 'border-[#00E5FF]/60 bg-[#00E5FF]/15 text-[#00E5FF]'
                      : 'border-[#1E293B] text-[#94A3B8] hover:text-[#E2E8F0]'
                  )}
                >
                  {f === 'all' ? 'Tout' : CATEGORY_LABEL[f]}
                </button>
              ))}
            </div>
          )}

          {tab === 'inventory' && (
            <SystemPanel title="Équipement" subtitle="Un objet par emplacement" variant="purple" data-zone="equipment">
              <ul className="grid gap-2 sm:grid-cols-2">
                {model.inventory.map(s => (
                  <li key={s.slot} className="flex items-center justify-between gap-2 rounded-lg border border-[#1E293B] px-3 py-2 text-sm">
                    <span className="text-xs font-bold uppercase tracking-wider text-[#94A3B8]">{s.slotLabel}</span>
                    <span className={cn('truncate', s.equipped ? 'font-bold text-[#E2E8F0]' : 'text-[#64748B]')}>
                      {s.equipped ? s.equipped.name : 'Par défaut'}
                    </span>
                  </li>
                ))}
              </ul>
            </SystemPanel>
          )}

          {visible.length === 0 ? (
            <p className="py-6 text-sm text-[#94A3B8]">
              {tab === 'inventory'
                ? "Ton inventaire est vide. Gagne des Éclats d'Aura en réclamant des quêtes, puis achète ton premier objet."
                : 'Aucun objet dans cette catégorie.'}
            </p>
          ) : (
            <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4" data-zone="grid">
              {visible.map(card => (
                <li key={card.id}>
                  <button
                    type="button"
                    onClick={() => setSelectedId(card.id)}
                    aria-pressed={selected?.id === card.id}
                    data-item-id={card.id}
                    data-status={card.status}
                    className={cn(
                      'flex h-full w-full flex-col items-center gap-2 rounded-xl border bg-[#0D1020]/80 p-3 text-center transition-colors',
                      selected?.id === card.id
                        ? 'border-[#00E5FF]/70 shadow-[0_0_14px_rgba(0,229,255,0.15)]'
                        : 'border-[#1E293B] hover:border-[#334155]'
                    )}
                  >
                    <CosmeticThumbnail item={card.item} className={card.status === 'locked_rank' ? 'opacity-50' : undefined} />
                    <span className="line-clamp-2 text-xs font-bold text-[#E2E8F0]">{card.item.name}</span>
                    <span className="text-[10px] font-bold uppercase tracking-wider" style={{ color: RARITY_COLOR[card.item.rarity] }}>
                      {card.rarityLabel}
                    </span>
                    <StatusChip card={card} />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        {selected && (
          <aside className="order-1 lg:order-2" data-zone="detail" aria-label={`Détail : ${selected.item.name}`}>
            <div className="space-y-4 rounded-2xl border border-[#1E293B] bg-[#0D1020]/80 p-4 lg:sticky lg:top-6">
              <div className="mx-auto aspect-square w-full max-w-[260px] overflow-hidden rounded-xl lg:max-w-none">
                <CosmeticPreview key={selected.id} item={selected.item} />
              </div>
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2 text-[10px] font-bold uppercase tracking-wider">
                  <span style={{ color: RARITY_COLOR[selected.item.rarity] }}>{selected.rarityLabel}</span>
                  <span className="text-[#64748B]">·</span>
                  <span className="text-[#94A3B8]">{selected.slotLabel}</span>
                </div>
                <h2 className="text-lg font-black text-[#F8FAFC]">{selected.item.name}</h2>
                {selected.item.description && <p className="text-sm text-[#CBD5E1]">{selected.item.description}</p>}
              </div>
              <p className="text-sm text-[#94A3B8]" data-testid="shop-status-detail">{selected.statusDetail}</p>
              <DetailAction
                card={selected}
                busy={busy}
                onBuy={() => setConfirmId(selected.id)}
                onEquip={() => equip(selected)}
                onUnequip={() => unequip(selected)}
              />
            </div>
          </aside>
        )}
      </div>

      <SystemModal
        open={confirmCard !== null}
        onOpenChange={open => { if (!open) setConfirmId(null); }}
        title="Confirmer l'achat"
        description={confirmCard?.item.name}
        variant="cyan"
        icon={<ShoppingBag className="h-5 w-5" aria-hidden="true" />}
        actions={
          <>
            <SystemButton variant="ghost" onClick={() => setConfirmId(null)}>Annuler</SystemButton>
            <SystemButton variant="primary" onClick={confirmPurchase} disabled={!confirmCard?.canPurchase}>
              Acheter
            </SystemButton>
          </>
        }
      >
        {confirmCard && confirmCard.price !== null && (
          <dl className="grid grid-cols-2 gap-y-2 text-sm">
            <dt className="text-[#94A3B8]">Prix</dt>
            <dd className="text-right font-bold tabular-nums">{confirmCard.price} ÉA</dd>
            <dt className="text-[#94A3B8]">Solde actuel</dt>
            <dd className="text-right tabular-nums">{model.balance} ÉA</dd>
            <dt className="text-[#94A3B8]">Solde après achat</dt>
            <dd className="text-right font-bold tabular-nums text-[#00E5FF]">{model.balance - confirmCard.price} ÉA</dd>
          </dl>
        )}
      </SystemModal>
    </div>
  );
}

// ------------------------------------------------------------------
// Sous-composants
// ------------------------------------------------------------------

function TabButton({
  active,
  onClick,
  icon,
  children,
}: {
  active: boolean;
  onClick: () => void;
  icon: ReactNode;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      onClick={onClick}
      className={cn(
        'flex items-center gap-2 rounded-xl border px-4 py-2 text-sm font-bold transition-colors',
        active
          ? 'border-[#00E5FF]/50 bg-[#00E5FF]/10 text-[#00E5FF]'
          : 'border-[#1E293B] text-[#94A3B8] hover:text-[#E2E8F0]'
      )}
    >
      {icon}
      {children}
    </button>
  );
}

function StatusChip({ card }: { card: ShopCardView }) {
  const tone =
    card.status === 'owned'
      ? card.equipped
        ? 'text-emerald-400'
        : 'text-[#E2E8F0]'
      : card.status === 'purchasable'
        ? 'text-[#00E5FF]'
        : 'text-[#64748B]';
  return (
    <span className={cn('flex items-center gap-1 text-[11px] font-bold tabular-nums', tone)}>
      {card.status === 'locked_rank' && <Lock className="h-3 w-3" aria-hidden="true" />}
      {card.equipped && <Check className="h-3 w-3" aria-hidden="true" />}
      {card.statusLabel}
    </span>
  );
}

function DetailAction({
  card,
  busy,
  onBuy,
  onEquip,
  onUnequip,
}: {
  card: ShopCardView;
  busy: boolean;
  onBuy: () => void;
  onEquip: () => void;
  onUnequip: () => void;
}) {
  if (card.status === 'owned') {
    return card.equipped ? (
      <SystemButton variant="secondary" className="w-full" loading={busy} disabled={busy} onClick={onUnequip}
        leftIcon={<X className="h-4 w-4" aria-hidden="true" />}>
        Retirer
      </SystemButton>
    ) : (
      <SystemButton variant="primary" className="w-full" loading={busy} disabled={busy} onClick={onEquip}
        leftIcon={<Check className="h-4 w-4" aria-hidden="true" />}>
        Équiper
      </SystemButton>
    );
  }
  if (card.price === null) return null;
  return (
    <SystemButton variant="gold" className="w-full" loading={busy} disabled={busy || !card.canPurchase} onClick={onBuy}
      leftIcon={<ShoppingBag className="h-4 w-4" aria-hidden="true" />}>
      Acheter · {card.price} ÉA
    </SystemButton>
  );
}
