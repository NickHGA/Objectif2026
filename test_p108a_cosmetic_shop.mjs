/**
 * Mission P1-08a (2026-11-29) — Catalogue cosmétique, achat, équipement et invariants (décision A5).
 * Achat = une mutation : débit shop_purchase dans le registre des ÉA + ajout à l'inventaire ; refus explicite sinon.
 * Compatibilité : aucune version de stockage modifiée ; les données antérieures respectent les nouveaux invariants.
 */
import { createServer } from 'vite';
import test, { after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

const viteServer = await createServer({
  server: { middlewareMode: true },
  optimizeDeps: { noDiscovery: true },
  logLevel: 'error'
});

const assets = await viteServer.ssrLoadModule('./src/app/config/assets.ts');
const shop = await viteServer.ssrLoadModule('./src/app/utils/cosmeticShop.ts');
const ledger = await viteServer.ssrLoadModule('./src/app/utils/auraLedger.ts');
const validation = await viteServer.ssrLoadModule('./src/app/utils/questValidation.ts');
const storageTx = await viteServer.ssrLoadModule('./src/app/storage/storageTransaction.ts');
const migration = await viteServer.ssrLoadModule('./src/app/storage/migration.ts');

const { COSMETIC_CATALOG, COSMETIC_PRICE_BY_RARITY, getCosmeticPrice } = assets;
const {
  applyPurchaseCosmetic, purchaseCosmeticTransaction, applyEquipCosmetic, applyUnequipCosmetic,
  equipCosmeticTransaction, unequipCosmeticTransaction, getEquippedCosmetic, getShopItemState,
  listShopItems, estimateDaysToAfford, getAverageDailyAuraIncome, validateCosmeticsInventory,
  getPlayerRank, shopPurchaseEntryId
} = shop;
const { appendAuraTransaction, ensureAuraLedger, getAuraBalanceFromLedger } = ledger;
const { validateStorageInvariants } = validation;
const { STORAGE_KEY, recoverOrGetInitialStorage, getLastLoadReport } = storageTx;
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
/** Verrou exclusif réel : les callbacks s'exécutent l'un après l'autre, comme Web Locks entre onglets. */
let lockChain = Promise.resolve();
Object.defineProperty(globalThis, 'navigator', {
  value: {
    locks: {
      request(_name, cb) {
        const run = lockChain.then(async () => {
          await new Promise(r => setTimeout(r, 5));
          return cb();
        });
        lockChain = run.catch(() => {});
        return run;
      }
    }
  },
  configurable: true,
  writable: true
});
beforeEach(() => store.clear());

const snap = v => JSON.parse(JSON.stringify(v));
const NOW = '2026-11-29T12:00:00.000Z';

/** Stockage V3 avec un solde constitué de récompenses de quête et un total d'XP donné. */
function storageWith({ shards = 0, xp = 0, rewardAt = '2026-11-25T10:00:00.000Z' } = {}) {
  const s = createInitialStorage();
  s.goals = []; s.habits = []; s.habitLogs = []; s.tasks = []; s.journalEntries = [];
  s.xpEvents = xp > 0 ? [{ id: 'xp1', type: 'task_completion', value: xp, timestamp: '2026-11-01T10:00:00.000Z' }] : [];
  s.quests = []; s.archivedQuests = []; s.questAllocations = [];
  s.cosmeticsInventory = { auraShards: 0, unlockedCosmeticIds: [], equipped: {} };
  s.auraLedger = [];
  if (shards > 0) {
    appendAuraTransaction(s, { id: 'r1', type: 'quest_reward', amount: shards, sourceId: 'q1', atUtc: rewardAt });
  }
  return s;
}

const errCode = res => (res.error || '').split(':')[0];
// XP total pour atteindre un niveau donné (chaque niveau demande niveau x 100 XP).
const xpForLevel = level => Array.from({ length: level - 1 }, (_, i) => (i + 1) * 100).reduce((a, b) => a + b, 0);

// ------------------------------------------------------------------
// 1. Catalogue
// ------------------------------------------------------------------

test('P1-08a #1 Catalogue : 20 objets, 4 par catégorie, une rareté de chaque par catégorie, emplacement cohérent', () => {
  const items = Object.values(COSMETIC_CATALOG);
  assert.equal(items.length, 20);
  const slotByCategory = { frames: 'avatarFrame', titles: 'title', skins: 'characterSkin', auras: 'aura', artifacts: 'artifact' };
  for (const [category, slot] of Object.entries(slotByCategory)) {
    const inCat = items.filter(i => i.category === category);
    assert.equal(inCat.length, 4, `4 objets en ${category}`);
    assert.deepEqual(inCat.map(i => i.rarity).sort(), ['common', 'epic', 'legendary', 'rare'], `raretés de ${category}`);
    assert.ok(inCat.every(i => i.slot === slot), `emplacement ${slot}`);
  }
  for (const [key, item] of Object.entries(COSMETIC_CATALOG)) {
    assert.equal(key, item.id, 'clé = id stable');
    assert.match(item.modelPath, new RegExp(`^/assets/cosmetics/${item.category}/${item.id}\\.glb$`));
    assert.equal(item.path, item.modelPath);
    assert.ok(item.fallbackPath, 'rendu de secours défini');
    assert.ok(['CC0-1.0', 'project-original'].includes(item.source.licence), `licence admise pour ${item.id}`);
    if (item.source.kind === 'external') assert.match(item.source.url, /^https:\/\/poly\.pizza\/m\//);
    assert.ok(item.unlockedAtRank, 'condition de rang conservée');
  }
  for (const id of ['frame-neon-cyan', 'frame-void-purple', 'frame-gold-legend']) {
    assert.ok(COSMETIC_CATALOG[id], `id antérieur conservé : ${id}`);
  }
});

test('P1-08a #2 Prix : 30 / 80 / 180 ÉA, légendaires non achetables', () => {
  assert.deepEqual(COSMETIC_PRICE_BY_RARITY, { common: 30, rare: 80, epic: 180, legendary: null });
  for (const item of Object.values(COSMETIC_CATALOG)) {
    assert.equal(getCosmeticPrice(item), COSMETIC_PRICE_BY_RARITY[item.rarity]);
  }
});

test('P1-08a #2b Rangs (A5 du 2026-11-29) : commun E, rare C, épique B ; légendaires sur 5 paliers distincts, cadre doré = LEGEND', () => {
  const items = Object.values(COSMETIC_CATALOG);
  const expected = { common: 'E', rare: 'C', epic: 'B' };
  for (const item of items.filter(i => i.rarity !== 'legendary')) {
    assert.equal(item.unlockedAtRank, expected[item.rarity], `${item.id}`);
  }
  const legendaries = items.filter(i => i.rarity === 'legendary');
  assert.deepEqual(legendaries.map(i => i.unlockedAtRank).sort(), ['A', 'B', 'C', 'LEGEND', 'S']);
  assert.equal(COSMETIC_CATALOG['frame-gold-legend'].unlockedAtRank, 'LEGEND');
});

// ------------------------------------------------------------------
// 2. Achat
// ------------------------------------------------------------------

test('P1-08a #3 Achat nominal : débit dans le registre, objet possédé, solde = somme du registre, invariants valides', () => {
  const s = storageWith({ shards: 100 });
  const res = applyPurchaseCosmetic(s, 'artifact-mana-vial', NOW);
  assert.equal(res.price, 30);
  assert.equal(res.balanceAfter, 70);
  assert.equal(s.cosmeticsInventory.auraShards, 70);
  assert.equal(getAuraBalanceFromLedger(s.auraLedger), 70);
  const entry = s.auraLedger.at(-1);
  assert.deepEqual(entry, { id: shopPurchaseEntryId('artifact-mana-vial'), type: 'shop_purchase', amount: -30, sourceId: 'artifact-mana-vial', atUtc: NOW });
  assert.deepEqual(s.cosmeticsInventory.unlockedCosmeticIds, ['artifact-mana-vial']);
  assert.equal(s.xpEvents.length, 0, "aucun effet sur l'XP");
  assert.equal(validateStorageInvariants(s).isValid, true);
});

test('P1-08a #4 Refus explicites : solde insuffisant, double achat, objet inconnu, légendaire — stockage inchangé', () => {
  const poor = storageWith({ shards: 20 });
  const before = snap(poor);
  assert.throws(() => applyPurchaseCosmetic(poor, 'artifact-mana-vial', NOW), /^Error: SHOP_INSUFFICIENT_FUNDS/);
  assert.deepEqual(poor, before);

  const s = storageWith({ shards: 100 });
  applyPurchaseCosmetic(s, 'artifact-mana-vial', NOW);
  const afterFirst = snap(s);
  assert.throws(() => applyPurchaseCosmetic(s, 'artifact-mana-vial', NOW), /^Error: SHOP_ALREADY_OWNED/);
  assert.throws(() => applyPurchaseCosmetic(s, 'objet-inexistant', NOW), /^Error: SHOP_UNKNOWN_ITEM/);
  assert.throws(() => applyPurchaseCosmetic(s, 'aura-monarch', NOW), /^Error: SHOP_QUEST_EXCLUSIVE/);
  assert.deepEqual(s, afterFirst);
});

test('P1-08a #5 Rang : objet rare refusé au rang E, accepté au rang C', () => {
  const low = storageWith({ shards: 200 });
  assert.equal(getPlayerRank(low), 'E');
  assert.throws(() => applyPurchaseCosmetic(low, 'frame-neon-cyan', NOW), /^Error: SHOP_RANK_REQUIRED/);
  assert.equal(getShopItemState(low, COSMETIC_CATALOG['frame-neon-cyan']).status, 'locked_rank');

  const rankC = storageWith({ shards: 200, xp: xpForLevel(8) });
  assert.equal(getPlayerRank(rankC), 'C');
  applyPurchaseCosmetic(rankC, 'frame-neon-cyan', NOW);
  assert.equal(rankC.cosmeticsInventory.auraShards, 120);
});

test("P1-08a #6 État en boutique : possédé, exclusif quête, solde insuffisant, achetable", () => {
  const s = storageWith({ shards: 40 });
  applyPurchaseCosmetic(s, 'artifact-mana-vial', NOW);
  const byId = Object.fromEntries(listShopItems(s).map(st => [st.item.id, st]));
  assert.equal(byId['artifact-mana-vial'].status, 'owned');
  assert.equal(byId['aura-monarch'].status, 'quest_exclusive');
  assert.equal(byId['aura-ember'].status, 'insufficient_funds');
  assert.equal(byId['aura-ember'].missing, 20);
  s.auraLedger.push({ id: 'r2', type: 'quest_reward', amount: 20, sourceId: 'q2', atUtc: NOW });
  s.cosmeticsInventory.auraShards += 20;
  assert.equal(getShopItemState(s, COSMETIC_CATALOG['aura-ember']).status, 'purchasable');
});

test('P1-08a #7 Transaction : achat persisté sur disque ; refus = rien écrit, erreur remontée', async () => {
  store.set(STORAGE_KEY, JSON.stringify(storageWith({ shards: 50 })));
  const notified = [];
  const ok = await purchaseCosmeticTransaction('artifact-mana-vial', next => notified.push(next), NOW);
  assert.equal(ok.success, true);
  assert.equal(notified.length, 1);
  const disk = JSON.parse(store.get(STORAGE_KEY));
  assert.equal(disk.cosmeticsInventory.auraShards, 20);
  assert.deepEqual(disk.cosmeticsInventory.unlockedCosmeticIds, ['artifact-mana-vial']);

  const raw = store.get(STORAGE_KEY);
  const ko = await purchaseCosmeticTransaction('aura-ember', next => notified.push(next), NOW);
  assert.equal(ko.success, false);
  assert.equal(errCode(ko), 'SHOP_INSUFFICIENT_FUNDS');
  assert.equal(store.get(STORAGE_KEY), raw, 'disque intact');
  assert.equal(notified.length, 1, 'React non notifié');
});

test('P1-08a #8 Achats concurrents (deux onglets) : le second relit le disque et est refusé, solde jamais négatif', async () => {
  store.set(STORAGE_KEY, JSON.stringify(storageWith({ shards: 50 })));
  const [a, b] = await Promise.all([
    purchaseCosmeticTransaction('artifact-mana-vial', null, NOW),
    purchaseCosmeticTransaction('aura-ember', null, NOW)
  ]);
  assert.deepEqual([a.success, b.success], [true, false]);
  assert.equal(errCode(b), 'SHOP_INSUFFICIENT_FUNDS');
  const disk = JSON.parse(store.get(STORAGE_KEY));
  assert.equal(disk.cosmeticsInventory.auraShards, 20);
  assert.equal(getAuraBalanceFromLedger(disk.auraLedger), 20);

  store.set(STORAGE_KEY, JSON.stringify(storageWith({ shards: 100 })));
  const [c, d] = await Promise.all([
    purchaseCosmeticTransaction('artifact-mana-vial', null, NOW),
    purchaseCosmeticTransaction('artifact-mana-vial', null, NOW)
  ]);
  assert.deepEqual([c.success, d.success], [true, false]);
  assert.equal(errCode(d), 'SHOP_ALREADY_OWNED');
  assert.equal(JSON.parse(store.get(STORAGE_KEY)).cosmeticsInventory.auraShards, 70, 'débité une seule fois');
});

// ------------------------------------------------------------------
// 3. Équipement
// ------------------------------------------------------------------

test('P1-08a #9 Équiper : non possédé refusé ; possédé équipé dans son emplacement ; changement ; retrait', () => {
  const s = storageWith({ shards: 100 });
  assert.throws(() => applyEquipCosmetic(s, 'aura-ember'), /^Error: EQUIP_NOT_OWNED/);
  assert.throws(() => applyEquipCosmetic(s, 'inconnu'), /^Error: EQUIP_UNKNOWN_ITEM/);
  assert.throws(() => applyUnequipCosmetic(s, 'themeSkin'), /^Error: EQUIP_UNKNOWN_SLOT/);

  applyPurchaseCosmetic(s, 'aura-ember', NOW);
  applyPurchaseCosmetic(s, 'artifact-mana-vial', NOW);
  applyEquipCosmetic(s, 'aura-ember');
  applyEquipCosmetic(s, 'artifact-mana-vial');
  assert.deepEqual(s.cosmeticsInventory.equipped, { aura: 'aura-ember', artifact: 'artifact-mana-vial' });
  assert.equal(getEquippedCosmetic(s, 'aura').id, 'aura-ember');
  assert.equal(validateStorageInvariants(s).isValid, true);

  s.cosmeticsInventory.unlockedCosmeticIds.push('aura-monarch'); // obtenu par une quête
  applyEquipCosmetic(s, 'aura-monarch');
  assert.equal(s.cosmeticsInventory.equipped.aura, 'aura-monarch', "remplace l'objet de l'emplacement");

  applyUnequipCosmetic(s, 'aura');
  assert.equal(s.cosmeticsInventory.equipped.aura, undefined);
  assert.equal(getEquippedCosmetic(s, 'aura'), undefined, 'visuel par défaut');
  assert.equal(s.cosmeticsInventory.equipped.artifact, 'artifact-mana-vial', 'autres emplacements intacts');
});

test('P1-08a #10 Équipement persistant après rechargement', async () => {
  const s = storageWith({ shards: 100 });
  applyPurchaseCosmetic(s, 'title-awakened', NOW);
  store.set(STORAGE_KEY, JSON.stringify(s));

  assert.equal((await equipCosmeticTransaction('title-awakened')).success, true);
  assert.equal(recoverOrGetInitialStorage().cosmeticsInventory.equipped.title, 'title-awakened');

  const ko = await equipCosmeticTransaction('aura-ember');
  assert.equal(errCode(ko), 'EQUIP_NOT_OWNED');

  assert.equal((await unequipCosmeticTransaction('title')).success, true);
  assert.equal(recoverOrGetInitialStorage().cosmeticsInventory.equipped.title, undefined);
});

test('P1-08a #11 Objet retiré du catalogue : toléré dans l\'inventaire et équipé, retombe sur le visuel par défaut', () => {
  const s = storageWith({ shards: 0 });
  s.cosmeticsInventory.unlockedCosmeticIds = ['ancien-objet'];
  s.cosmeticsInventory.equipped = { avatarFrame: 'ancien-objet' };
  assert.equal(validateStorageInvariants(s).isValid, true);
  assert.equal(getEquippedCosmetic(s, 'avatarFrame'), undefined);
});

// ------------------------------------------------------------------
// 4. Invariants et compatibilité
// ------------------------------------------------------------------

test('P1-08a #12 Invariants rompus détectés : équipé non possédé, achat absent de l\'inventaire, achat en double', () => {
  const s = storageWith({ shards: 100 });
  s.cosmeticsInventory.equipped = { aura: 'aura-ember' };
  assert.match(validateCosmeticsInventory(s).join(), /non possédé/);
  assert.equal(validateStorageInvariants(s).isValid, false);

  const t = storageWith({ shards: 100 });
  appendAuraTransaction(t, { id: 'shop:x', type: 'shop_purchase', amount: -30, sourceId: 'artifact-mana-vial', atUtc: NOW });
  assert.match(validateCosmeticsInventory(t).join(), /absent de l'inventaire/);

  t.cosmeticsInventory.unlockedCosmeticIds.push('artifact-mana-vial');
  appendAuraTransaction(t, { id: 'shop:y', type: 'shop_purchase', amount: -30, sourceId: 'artifact-mana-vial', atUtc: NOW });
  assert.match(validateCosmeticsInventory(t).join(), /acheté plusieurs fois/);
});

test('P1-08a #13 Données antérieures (V3 sans registre, equipped vide) : chargement normal, invariants respectés', () => {
  const legacy = storageWith({ shards: 0 });
  delete legacy.auraLedger;
  legacy.cosmeticsInventory = { auraShards: 60, unlockedCosmeticIds: ['frame-neon-cyan'], equipped: {} };
  const raw = JSON.stringify(legacy);
  store.set(STORAGE_KEY, raw);
  const loaded = recoverOrGetInitialStorage();
  assert.equal(getLastLoadReport().status, 'ok');
  assert.equal(loaded.version, 3);
  assert.equal(store.get(STORAGE_KEY), raw, 'rien réécrit au chargement');
  assert.equal(validateStorageInvariants(ensureAuraLedger(loaded)).isValid, true);
});

// ------------------------------------------------------------------
// 5. Temps d'acquisition
// ------------------------------------------------------------------

test("P1-08a #14 Temps d'acquisition : revenu réel des 14 derniers jours", () => {
  const s = storageWith({ shards: 30, rewardAt: '2026-11-20T10:00:00.000Z' });
  appendAuraTransaction(s, { id: 'r2', type: 'quest_reward', amount: 40, sourceId: 'q2', atUtc: '2026-11-28T10:00:00.000Z' });
  appendAuraTransaction(s, { id: 'r-old', type: 'quest_reward', amount: 500, sourceId: 'q-old', atUtc: '2026-10-01T10:00:00.000Z' });
  applyPurchaseCosmetic(s, 'skin-awakened-adventurer', NOW);
  applyPurchaseCosmetic(s, 'aura-ember', NOW);
  // revenu récent : 30 + 40 = 70 ÉA sur 14 jours = 5 ÉA/jour ; les achats ne comptent pas
  assert.equal(getAverageDailyAuraIncome(s, NOW), 5);
  const balance = s.cosmeticsInventory.auraShards; // 570 - 60 = 510
  assert.equal(estimateDaysToAfford(s, balance + 50, NOW), 10);
  assert.equal(estimateDaysToAfford(s, 30, NOW), 0, 'solde suffisant');
  assert.equal(estimateDaysToAfford(storageWith({ shards: 0 }), 30, NOW), null, 'aucun revenu récent');
});
