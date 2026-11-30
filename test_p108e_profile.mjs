/**
 * Mission P1-08e (2026-12-01) — Objets équipés sur le profil du chasseur.
 * 1. Modèle (buildEquippedProfileView) : 5 emplacements ordonnés, objet retiré -> visuel par défaut.
 * 2. Rendu réel de HunterProfilePanel (react-dom/server) : cadre, aura, titre, liste d'équipement,
 *    compatibilité sans équipement, aucun aperçu 3D sur le tableau de bord.
 * 3. Parcours disque : achat -> équiper -> profil -> retirer -> profil par défaut.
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
const panel = await viteServer.ssrLoadModule('./src/app/components/dashboard/HunterProfilePanel.tsx');
const shop = await viteServer.ssrLoadModule('./src/app/utils/cosmeticShop.ts');
const ledger = await viteServer.ssrLoadModule('./src/app/utils/auraLedger.ts');
const aura = await viteServer.ssrLoadModule('./src/app/utils/auraUtils.ts');
const validation = await viteServer.ssrLoadModule('./src/app/utils/questValidation.ts');
const storageTx = await viteServer.ssrLoadModule('./src/app/storage/storageTransaction.ts');
const migration = await viteServer.ssrLoadModule('./src/app/storage/migration.ts');
const assets = await viteServer.ssrLoadModule('./src/app/config/assets.ts');

const { buildEquippedProfileView } = model;
const { HunterProfilePanel } = panel;
const { purchaseCosmeticTransaction, equipCosmeticTransaction, unequipCosmeticTransaction } = shop;
const { appendAuraTransaction } = ledger;
const { calculateLevelInfo, calculateHunterRank } = aura;
const { validateStorageInvariants } = validation;
const { STORAGE_KEY } = storageTx;
const { createInitialStorage } = migration;
const { COSMETIC_CATALOG } = assets;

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

const read = () => JSON.parse(store.get(STORAGE_KEY));
// Le titre de niveau tel que rendu en HTML (apostrophe échappée par React).
const RANK_TITLE_HTML = calculateLevelInfo([]).rankTitle.replace(/'/g, '&#x27;');

function storageWith({ shards = 0, owned = [], equipped = {} } = {}) {
  const s = createInitialStorage();
  s.goals = []; s.habits = []; s.habitLogs = []; s.tasks = []; s.journalEntries = []; s.projects = [];
  s.xpEvents = [];
  s.quests = []; s.archivedQuests = []; s.questAllocations = [];
  s.cosmeticsInventory = { auraShards: 0, unlockedCosmeticIds: [...owned], equipped: { ...equipped } };
  s.auraLedger = [];
  if (shards > 0) appendAuraTransaction(s, { id: 'r1', type: 'quest_reward', amount: shards, sourceId: 'q1', atUtc: '2026-11-28T10:00:00.000Z' });
  return s;
}

const render = (storage, props = {}) => {
  const levelInfo = calculateLevelInfo(storage.xpEvents || []);
  return ReactDOMServer.renderToStaticMarkup(
    React.createElement(HunterProfilePanel, {
      levelInfo,
      hunterRank: calculateHunterRank(levelInfo.level),
      badgesCount: 0,
      completedHabitsToday: 0,
      totalHabitsToday: 0,
      completedTasksToday: 0,
      ...props
    })
  );
};

const FULL = {
  avatarFrame: 'frame-iron-rune',
  title: 'title-awakened',
  characterSkin: 'skin-awakened-adventurer',
  aura: 'aura-ember',
  artifact: 'artifact-mana-vial'
};

// ------------------------------------------------------------------
// 1. Modèle
// ------------------------------------------------------------------

test('P1-08e #1 Modèle : 5 emplacements dans l\'ordre, aucun équipé par défaut', () => {
  const v = buildEquippedProfileView(storageWith());
  assert.deepEqual(v.slots.map(s => s.slot), ['avatarFrame', 'title', 'characterSkin', 'aura', 'artifact']);
  assert.deepEqual(v.slots.map(s => s.slotLabel), ['Cadre', 'Titre', 'Skin', 'Aura', 'Artefact']);
  assert.equal(v.equippedCount, 0);
  assert.deepEqual(v.bySlot, {});
});

test('P1-08e #2 Modèle : objets équipés par emplacement ; objet retiré ou slot incohérent -> visuel par défaut', () => {
  const full = buildEquippedProfileView(storageWith({ owned: Object.values(FULL), equipped: FULL }));
  assert.equal(full.equippedCount, 5);
  for (const [slot, id] of Object.entries(FULL)) assert.equal(full.bySlot[slot].id, id);

  const odd = buildEquippedProfileView(storageWith({
    owned: ['frame-retired', 'aura-ember'],
    equipped: { avatarFrame: 'frame-retired', title: 'aura-ember' }
  }));
  assert.equal(odd.equippedCount, 0);
  assert.equal(odd.bySlot.avatarFrame, undefined);
  assert.equal(odd.bySlot.title, undefined, 'un objet d\'un autre emplacement n\'est jamais affiché');
});

test('P1-08e #3 Modèle : stockage sans inventaire cosmétique toléré', () => {
  const s = storageWith();
  delete s.cosmeticsInventory;
  const v = buildEquippedProfileView(s);
  assert.equal(v.equippedCount, 0);
  assert.equal(v.slots.length, 5);
});

// ------------------------------------------------------------------
// 2. Rendu réel
// ------------------------------------------------------------------

test('P1-08e #4 Rendu sans équipement : profil inchangé (anneau de rang, titre de niveau, pas de section)', () => {
  const s = storageWith();
  const html = render(s);
  assert.match(html, /ring-2 ring-slate-500\/40/, 'anneau du rang E');
  assert.doesNotMatch(html, /data-frame=/);
  assert.doesNotMatch(html, /data-aura=/);
  assert.ok(html.includes(RANK_TITLE_HTML), 'titre de niveau affiché');
  assert.doesNotMatch(html, /data-testid="profile-equipment"/);
});

test('P1-08e #5 Rendu : cadre remplace l\'anneau de rang, aura autour de l\'avatar, titre équipé affiché', () => {
  const s = storageWith({ owned: Object.values(FULL), equipped: FULL });
  const html = render(s, { equipped: buildEquippedProfileView(s) });
  const frame = COSMETIC_CATALOG['frame-iron-rune'];
  assert.match(html, /data-frame="frame-iron-rune"/);
  assert.ok(html.includes(frame.fallbackPath), 'classes du cadre appliquées');
  assert.doesNotMatch(html, /ring-slate-500\/40/, 'l\'anneau de rang laisse la place au cadre');
  assert.match(html, /data-aura="aura-ember"/);
  assert.ok(html.includes(COSMETIC_CATALOG['aura-ember'].fallbackPath), 'halo de l\'aura appliqué');
  assert.match(html, /data-title="title-awakened"[^>]*>L&#x27;Éveillé</);
  assert.ok(!html.includes(RANK_TITLE_HTML), 'le titre équipé remplace le titre de niveau');
});

test('P1-08e #6 Rendu : liste des 5 emplacements, noms des objets, « Par défaut » pour les vides', () => {
  const s = storageWith({ owned: ['aura-ember', 'artifact-mana-vial'], equipped: { aura: 'aura-ember', artifact: 'artifact-mana-vial' } });
  const html = render(s, { equipped: buildEquippedProfileView(s) });
  assert.match(html, /data-testid="profile-equipment"/);
  assert.match(html, /Équipement \(2\/5\)/);
  assert.equal((html.match(/data-slot=/g) || []).length, 5);
  assert.match(html, /Braises Éveillées/);
  assert.match(html, /Fiole de Mana/);
  assert.equal((html.match(/Par défaut/g) || []).length, 3);
});

test('P1-08e #7 Rendu : aucun aperçu 3D ni canvas sur le profil ; bouton Boutique seulement s\'il est raccordé', () => {
  const s = storageWith({ owned: Object.values(FULL), equipped: FULL });
  const view = buildEquippedProfileView(s);
  const withShop = render(s, { equipped: view, onOpenShop: () => {} });
  assert.doesNotMatch(withShop, /<canvas/);
  assert.doesNotMatch(withShop, /data-fallback-reason=/, 'ni visionneuse ni secours 3D : miniatures 2D uniquement');
  assert.match(withShop, /<button[^>]*>.*Boutique<\/button>/s);
  const withoutShop = render(s, { equipped: view });
  assert.doesNotMatch(withoutShop, />\s*Boutique\s*</);
});

// ------------------------------------------------------------------
// 3. Parcours disque
// ------------------------------------------------------------------

test('P1-08e #8 Parcours : achat -> équiper -> visible sur le profil -> retirer -> visuel par défaut', async () => {
  store.set(STORAGE_KEY, JSON.stringify(storageWith({ shards: 40 })));

  const bought = await purchaseCosmeticTransaction('frame-iron-rune');
  assert.equal(bought.success, true, bought.error);
  let disk = read();
  assert.equal(buildEquippedProfileView(disk).equippedCount, 0, 'posséder n\'est pas équiper');

  const eq = await equipCosmeticTransaction('frame-iron-rune');
  assert.equal(eq.success, true, eq.error);
  disk = read();
  let html = render(disk, { equipped: buildEquippedProfileView(disk) });
  assert.match(html, /data-frame="frame-iron-rune"/);
  assert.match(html, /Cadre de Fer Runique/);

  const un = await unequipCosmeticTransaction('avatarFrame');
  assert.equal(un.success, true, un.error);
  disk = read();
  html = render(disk, { equipped: buildEquippedProfileView(disk) });
  assert.doesNotMatch(html, /data-frame=/);
  assert.match(html, /ring-2 ring-slate-500\/40/);
  assert.equal(validateStorageInvariants(disk).isValid, true);
});
