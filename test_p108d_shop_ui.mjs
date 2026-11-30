/**
 * Mission P1-08d (2026-11-30) — Écran Boutique et Inventaire.
 * 1. Modèle d'affichage (buildShopModel) : états, libellés, filtres, inventaire par emplacement.
 * 2. Rendu réel du composant (react-dom/server) : solde, prix, états, un seul aperçu, actions.
 * 3. Messages joueur des refus de la boutique (storageErrors).
 * 4. Parcours : quête réclamée -> ÉA crédités -> achat -> équipement -> retrait, solde jamais négatif.
 */
import { createServer } from 'vite';
import test, { after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import * as ReactDOMServer from 'react-dom/server';

const viteServer = await createServer({
  server: { middlewareMode: true },
  optimizeDeps: { noDiscovery: true },
  logLevel: 'error'
});

const model = await viteServer.ssrLoadModule('./src/app/utils/shopModel.ts');
const shopUi = await viteServer.ssrLoadModule('./src/app/components/CosmeticShop.tsx');
const shop = await viteServer.ssrLoadModule('./src/app/utils/cosmeticShop.ts');
const ledger = await viteServer.ssrLoadModule('./src/app/utils/auraLedger.ts');
const errors = await viteServer.ssrLoadModule('./src/app/utils/storageErrors.ts');
const lifecycle = await viteServer.ssrLoadModule('./src/app/utils/questLifecycle.ts');
const engine = await viteServer.ssrLoadModule('./src/app/utils/questContributionEngine.ts');
const claim = await viteServer.ssrLoadModule('./src/app/utils/questClaimEngine.ts');
const validation = await viteServer.ssrLoadModule('./src/app/utils/questValidation.ts');
const storageTx = await viteServer.ssrLoadModule('./src/app/storage/storageTransaction.ts');
const migration = await viteServer.ssrLoadModule('./src/app/storage/migration.ts');

const { buildShopModel, filterShopCards, CATEGORY_ORDER } = model;
const { CosmeticShop } = shopUi;
const { purchaseCosmeticTransaction, equipCosmeticTransaction, unequipCosmeticTransaction } = shop;
const { appendAuraTransaction } = ledger;
const { describeStorageError } = errors;
const { acceptQuest } = lifecycle;
const { applyAdvanceProject } = engine;
const { applyPersistQuestAllocations, claimQuestTransaction } = claim;
const { validateStorageInvariants } = validation;
const { STORAGE_KEY } = storageTx;
const { createInitialStorage } = migration;

after(async () => {
  await viteServer.close();
});

const store = new Map();
globalThis.window = globalThis;
globalThis.localStorage = {
  get length() { return store.size; },
  key(i) { return Array.from(store.keys())[i] ?? null; },
  getItem(k) { return store.has(k) ? store.get(k) : null; },
  setItem(k, v) { store.set(k, String(v)); },
  removeItem(k) { store.delete(k); },
  clear() { store.clear(); }
};
let lockTail = Promise.resolve();
Object.defineProperty(globalThis, 'navigator', {
  value: { locks: { request(_n, cb) { const run = lockTail.then(() => cb()); lockTail = run.catch(() => {}); return run; } } },
  configurable: true,
  writable: true
});
beforeEach(() => store.clear());

const NOW = '2026-11-30T12:00:00.000Z';
const read = () => JSON.parse(store.get(STORAGE_KEY));
// XP total pour atteindre un niveau (chaque niveau demande niveau x 100 XP).
const xpForLevel = level => Array.from({ length: level - 1 }, (_, i) => (i + 1) * 100).reduce((a, b) => a + b, 0);

function storageWith({ shards = 0, level = 1, owned = [], equipped = {} } = {}) {
  const s = createInitialStorage();
  s.goals = []; s.habits = []; s.habitLogs = []; s.tasks = []; s.journalEntries = []; s.projects = [];
  const xp = xpForLevel(level);
  s.xpEvents = xp > 0 ? [{ id: 'xp1', type: 'task_completion', value: xp, timestamp: '2026-11-01T10:00:00.000Z' }] : [];
  s.quests = []; s.archivedQuests = []; s.questAllocations = [];
  s.cosmeticsInventory = { auraShards: 0, unlockedCosmeticIds: [...owned], equipped: { ...equipped } };
  s.auraLedger = [];
  if (shards > 0) appendAuraTransaction(s, { id: 'r1', type: 'quest_reward', amount: shards, sourceId: 'q1', atUtc: '2026-11-28T10:00:00.000Z' });
  return s;
}

const render = (storage, props = {}) =>
  ReactDOMServer.renderToStaticMarkup(
    React.createElement(CosmeticShop, {
      storage,
      onPurchase: async () => ({ success: true }),
      onEquip: async () => ({ success: true }),
      onUnequip: async () => ({ success: true }),
      nowUtc: NOW,
      ...props
    })
  );

const card = (m, id) => m.cards.find(c => c.id === id);

// ------------------------------------------------------------------
// 1. Modèle
// ------------------------------------------------------------------

test('P1-08d #1 Modèle : 20 cartes triées par catégorie puis rareté, solde et rang du joueur', () => {
  const m = buildShopModel(storageWith({ shards: 50 }), NOW);
  assert.equal(m.cards.length, 20);
  assert.equal(m.balance, 50);
  assert.equal(m.rank, 'E');
  const cats = m.cards.map(c => c.item.category);
  assert.deepEqual([...new Set(cats)], CATEGORY_ORDER);
  assert.deepEqual(m.cards.slice(0, 4).map(c => c.item.rarity), ['common', 'rare', 'epic', 'legendary']);
});

test('P1-08d #2 Modèle : chaque état a un libellé clair (achetable, solde, rang, quête, possédé, équipé)', () => {
  const m = buildShopModel(storageWith({ shards: 50, owned: ['aura-ember', 'title-awakened'], equipped: { title: 'title-awakened' } }), NOW);
  const buy = card(m, 'frame-iron-rune');
  assert.equal(buy.status, 'purchasable');
  assert.equal(buy.statusLabel, '30 ÉA');
  assert.equal(buy.canPurchase, true);

  const rank = card(m, 'frame-neon-cyan');
  assert.equal(rank.status, 'locked_rank');
  assert.equal(rank.statusLabel, 'Rang C requis');
  assert.equal(rank.canPurchase, false);

  const legend = card(m, 'frame-gold-legend');
  assert.equal(legend.status, 'quest_exclusive');
  assert.match(legend.statusDetail, /quête à partir du rang LEGEND/);

  const owned = card(m, 'aura-ember');
  assert.equal(owned.status, 'owned');
  assert.equal(owned.equipped, false);
  assert.equal(owned.statusLabel, 'Possédé');

  const eq = card(m, 'title-awakened');
  assert.equal(eq.equipped, true);
  assert.equal(eq.statusLabel, 'Équipé');
});

test('P1-08d #3 Modèle : solde insuffisant -> ÉA manquants et estimation en jours (ou conseil sans revenu)', () => {
  const s = storageWith({ shards: 20, level: 8 });
  const m = buildShopModel(s, NOW);
  const rare = card(m, 'frame-neon-cyan');
  assert.equal(rare.status, 'insufficient_funds');
  assert.equal(rare.missing, 60);
  assert.equal(rare.statusLabel, 'Il manque 60 ÉA');
  // 20 ÉA en 14 jours -> 60 / (20/14) = 42 jours
  assert.equal(rare.daysToAfford, 42);
  assert.match(rare.statusDetail, /Environ 42 jours/);

  const noIncome = storageWith({ level: 8 });
  const r2 = card(buildShopModel(noIncome, NOW), 'frame-neon-cyan');
  assert.equal(r2.daysToAfford, null);
  assert.match(r2.statusDetail, /Réclame des quêtes/);
});

test('P1-08d #4 Filtres par catégorie et inventaire par emplacement', () => {
  const m = buildShopModel(storageWith({ owned: ['frame-iron-rune', 'aura-ember'], equipped: { aura: 'aura-ember' } }), NOW);
  assert.equal(filterShopCards(m.cards, 'all').length, 20);
  for (const cat of CATEGORY_ORDER) {
    const f = filterShopCards(m.cards, cat);
    assert.equal(f.length, 4);
    assert.ok(f.every(c => c.item.category === cat));
  }
  assert.equal(m.ownedCount, 2);
  const bySlot = Object.fromEntries(m.inventory.map(s => [s.slot, s]));
  assert.deepEqual(Object.keys(bySlot), ['avatarFrame', 'title', 'characterSkin', 'aura', 'artifact']);
  assert.equal(bySlot.aura.equipped.id, 'aura-ember');
  assert.equal(bySlot.avatarFrame.equipped, undefined);
  assert.deepEqual(bySlot.avatarFrame.owned.map(c => c.id), ['frame-iron-rune']);
});

test('P1-08d #5 Objet retiré du catalogue : toléré, non affiché, emplacement retombe sur le visuel par défaut', () => {
  const s = storageWith({ owned: ['frame-retired', 'aura-ember'], equipped: { avatarFrame: 'frame-retired' } });
  const m = buildShopModel(s, NOW);
  assert.deepEqual(m.unknownOwnedIds, ['frame-retired']);
  assert.equal(m.ownedCount, 1);
  assert.equal(m.inventory.find(x => x.slot === 'avatarFrame').equipped, undefined);
  const html = render(s, { initialTab: 'inventory' });
  assert.match(html, /Par défaut/);
  assert.doesNotMatch(html, /frame-retired/);
});

// ------------------------------------------------------------------
// 2. Rendu réel
// ------------------------------------------------------------------

test('P1-08d #6 Rendu Boutique : solde, rang, 20 objets en 2D, un seul aperçu (secours 2D sans WebGL)', () => {
  const html = render(storageWith({ shards: 50 }));
  assert.match(html, /data-testid="shop-balance"[^>]*>.*50 ÉA/);
  assert.match(html, /RANG E/);
  assert.equal((html.match(/data-item-id=/g) || []).length, 20);
  // Un seul aperçu par écran : en SSR (pas de WebGL), le secours 2D de l'objet sélectionné
  assert.equal((html.match(/data-fallback-reason=/g) || []).length, 1);
  assert.match(html, /data-fallback-reason="no-webgl"/);
  // Premier objet sélectionné par défaut, achetable : bouton d'achat avec le prix
  assert.match(html, /Acheter · 30 ÉA/);
});

test('P1-08d #7 Rendu détail : bouton adapté à l\'état (verrouillé, exclusif quête, équiper, retirer)', () => {
  const s = storageWith({ shards: 10, owned: ['aura-ember', 'title-awakened'], equipped: { title: 'title-awakened' } });
  const locked = render(s, { initialSelectedId: 'frame-iron-rune' });
  assert.match(locked, /Il te manque 20 ÉA/);
  assert.match(locked, /<button[^>]*disabled[^>]*>.*Acheter · 30 ÉA/s);

  const legend = render(s, { initialSelectedId: 'frame-gold-legend' });
  assert.match(legend, /il s&#x27;obtient par une quête/);
  assert.doesNotMatch(legend, /Acheter ·/);

  const toEquip = render(s, { initialSelectedId: 'aura-ember' });
  assert.match(toEquip, />Équiper</);
  const toRemove = render(s, { initialSelectedId: 'title-awakened' });
  assert.match(toRemove, />Retirer</);
});

test('P1-08d #8 Rendu Inventaire : objets possédés uniquement, équipement par emplacement, état vide explicite', () => {
  const s = storageWith({ owned: ['aura-ember'], equipped: { aura: 'aura-ember' } });
  const html = render(s, { initialTab: 'inventory' });
  assert.match(html, /Inventaire \(1\)/);
  assert.equal((html.match(/data-item-id=/g) || []).length, 1);
  assert.match(html, /data-zone="equipment"/);
  assert.match(html, /Braises Éveillées/);

  const empty = render(storageWith(), { initialTab: 'inventory' });
  assert.match(empty, /Ton inventaire est vide/);
});

// ------------------------------------------------------------------
// 3. Messages des refus
// ------------------------------------------------------------------

test('P1-08d #9 Refus de la boutique traduits pour le joueur (code brut jamais affiché)', () => {
  const cases = {
    'SHOP_INSUFFICIENT_FUNDS: x': 'Éclats insuffisants',
    'SHOP_RANK_REQUIRED: x': 'Rang insuffisant',
    'SHOP_ALREADY_OWNED: x': 'Déjà possédé',
    'SHOP_QUEST_EXCLUSIVE: x': 'Exclusif aux quêtes',
    'SHOP_UNKNOWN_ITEM: x': 'Objet introuvable',
    'EQUIP_NOT_OWNED: x': 'Objet non possédé',
    'EQUIP_UNKNOWN_SLOT: x': 'Équipement impossible',
    'EQUIP_UNKNOWN_ITEM: x': 'Équipement impossible',
  };
  for (const [raw, title] of Object.entries(cases)) {
    const d = describeStorageError(raw);
    assert.equal(d.title, title, raw);
    assert.doesNotMatch(d.message, /SHOP_|EQUIP_/);
  }
});

// ------------------------------------------------------------------
// 4. Parcours complet
// ------------------------------------------------------------------

test('P1-08d #10 Parcours : quête réclamée -> ÉA -> achat -> équiper -> retirer, solde jamais négatif', async () => {
  const s = storageWith();
  s.projects = [{
    id: 'p1', name: 'Projet', description: '', domain: 'tech', status: 'active', technologies: [], objectives: [],
    tasks: [], progression: 0, startDate: '2026-11-01', createdAt: '2026-11-01T00:00:00.000Z'
  }];
  s.quests = [{
    id: 'q_b', title: 'Quête B', description: '', type: 'main', rank: 'B', status: 'proposed',
    criteria: [{ id: 'c_p', category: 'action_only', actionType: 'advance_project', constraints: { targetEntityId: 'p1' }, targetCount: 1, contributions: [], unitLabel: 'étape' }],
    reward: { totalAnnouncedXp: 80, auraShards: 40 },
    createdAtUtc: '2026-11-30T00:00:00.000Z', lastProcessedDateLocal: '2026-11-30', rolloverCount: 0, timezone: 'UTC'
  }];
  acceptQuest(s, 'q_b', NOW, 'UTC');
  applyAdvanceProject(s, 'p1', 50);
  applyPersistQuestAllocations(s);
  assert.equal(s.quests[0].status, 'ready_to_claim');
  store.set(STORAGE_KEY, JSON.stringify(s));

  const claimed = await claimQuestTransaction('q_b', () => {});
  assert.equal(claimed.success, true, claimed.error);
  let disk = read();
  assert.equal(disk.cosmeticsInventory.auraShards, 40);
  assert.equal(card(buildShopModel(disk, NOW), 'frame-iron-rune').canPurchase, true);

  // L'écran relaie l'achat confirmé vers purchaseCosmeticTransaction (raccord d'App.tsx)
  let reactState = null;
  const bought = await purchaseCosmeticTransaction('frame-iron-rune', next => { reactState = next; });
  assert.equal(bought.success, true, bought.error);
  disk = read();
  assert.equal(disk.cosmeticsInventory.auraShards, 10);
  assert.ok(disk.cosmeticsInventory.unlockedCosmeticIds.includes('frame-iron-rune'));
  assert.equal(reactState.cosmeticsInventory.auraShards, 10, 'état React mis à jour après succès disque');

  // Deuxième achat impossible : solde insuffisant, rien n'est écrit, solde inchangé
  const refused = await purchaseCosmeticTransaction('aura-ember');
  assert.equal(refused.success, false);
  assert.equal(describeStorageError(refused.error).title, 'Éclats insuffisants');
  assert.equal(read().cosmeticsInventory.auraShards, 10);

  const eq = await equipCosmeticTransaction('frame-iron-rune');
  assert.equal(eq.success, true, eq.error);
  disk = read();
  assert.equal(disk.cosmeticsInventory.equipped.avatarFrame, 'frame-iron-rune');
  const html = render(disk, { initialTab: 'inventory', initialSelectedId: 'frame-iron-rune' });
  assert.match(html, />Retirer</);
  assert.match(html, /Cadre de Fer Runique/);

  const un = await unequipCosmeticTransaction('avatarFrame');
  assert.equal(un.success, true, un.error);
  disk = read();
  assert.equal(disk.cosmeticsInventory.equipped.avatarFrame, undefined);
  assert.ok(disk.cosmeticsInventory.unlockedCosmeticIds.includes('frame-iron-rune'), 'retirer ne retire pas de l\'inventaire');
  assert.ok(disk.cosmeticsInventory.auraShards >= 0);
  assert.equal(validateStorageInvariants(disk).isValid, true);
});
