/**
 * Mission P1-07 (2026-11-28) — Registre des Éclats d'Aura.
 * Chaque ÉA est tracé : solde = somme du registre, jamais négatif, une récompense de quête créditée une fois.
 * Compatibilité : champ optionnel `auraLedger` sur le stockage V3 ; ouverture déterministe au chargement
 * pour les données existantes (aucune version de stockage modifiée, aucune donnée détruite).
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

const ledger = await viteServer.ssrLoadModule('./src/app/utils/auraLedger.ts');
const claim = await viteServer.ssrLoadModule('./src/app/utils/questClaimEngine.ts');
const validation = await viteServer.ssrLoadModule('./src/app/utils/questValidation.ts');
const storageTx = await viteServer.ssrLoadModule('./src/app/storage/storageTransaction.ts');
const backup = await viteServer.ssrLoadModule('./src/app/storage/storageBackup.ts');
const migration = await viteServer.ssrLoadModule('./src/app/storage/migration.ts');
const profile = await viteServer.ssrLoadModule('./src/app/components/dashboard/HunterProfilePanel.tsx');
const aura = await viteServer.ssrLoadModule('./src/app/utils/auraUtils.ts');

const { ensureAuraLedger, getAuraBalanceFromLedger, validateAuraLedger, OPENING_ENTRY_ID } = ledger;
const { applyClaimQuest, claimQuestTransaction } = claim;
const { validateStorageInvariants } = validation;
const { STORAGE_KEY, recoverOrGetInitialStorage, getLastLoadReport, executeStorageMutation, parseCrossTabStorage, STORAGE_QUARANTINE_PREFIX } = storageTx;
const { parseStorageImport } = backup;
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
Object.defineProperty(globalThis, 'navigator', {
  value: { locks: { async request(_n, cb) { return await cb(); } } },
  configurable: true,
  writable: true
});
beforeEach(() => store.clear());

const snap = v => JSON.parse(JSON.stringify(v));

/** Stockage V3 tel qu'écrit AVANT P1-07 : pas de champ auraLedger. */
function legacyV3(shards = 0) {
  const s = createInitialStorage();
  delete s.auraLedger;
  s.goals = []; s.habits = []; s.habitLogs = []; s.tasks = []; s.journalEntries = [];
  s.projects = [{ id: 'p1', name: 'P', description: '', domain: 'tech', status: 'active', technologies: [], objectives: [], tasks: [], progression: 10, startDate: '2026-01-01', createdAt: '2026-01-01T00:00:00.000Z' }];
  s.xpEvents = []; s.quests = []; s.archivedQuests = []; s.questAllocations = [];
  s.cosmeticsInventory = { auraShards: shards, unlockedCosmeticIds: [], equipped: {} };
  return s;
}

function readyQuest(id, shards = 10) {
  return {
    id, title: id, description: '', type: 'main', rank: 'D', status: 'ready_to_claim',
    criteria: [{ id: 'c1', category: 'action_only', actionType: 'advance_project', constraints: { targetEntityId: 'p1' }, targetCount: 1, unitLabel: 'x',
      contributions: [{ id: `cb_${id}`, actionId: `occ_project_p1_${id}`, contributedAtUtc: '2026-11-20T09:00:00.000Z', questId: id, criterionId: 'c1', status: 'active' }] }],
    reward: { totalAnnouncedXp: 20, auraShards: shards, initialExpectedNativeXp: 0 },
    createdAtUtc: '2026-11-20T00:00:00.000Z', acceptedAtUtc: '2026-11-20T08:00:00.000Z', windowStartUtc: '2026-11-20T08:00:00.000Z',
    completedAtUtc: '2026-11-20T09:00:00.000Z', lastProcessedDateLocal: '2026-11-20', rolloverCount: 0, timezone: 'UTC'
  };
}

// ------------------------------------------------------------------
// 1. Ouverture du registre (compatibilité des données existantes)
// ------------------------------------------------------------------

test('P1-07 #1 Ouverture : solde 0 -> registre vide ; solde 120 -> une écriture d\'ouverture de 120 ; idempotent', () => {
  const zero = legacyV3(0);
  ensureAuraLedger(zero);
  assert.deepEqual(zero.auraLedger, []);

  const s = legacyV3(120);
  ensureAuraLedger(s);
  assert.equal(s.auraLedger.length, 1);
  assert.equal(s.auraLedger[0].id, OPENING_ENTRY_ID);
  assert.equal(s.auraLedger[0].type, 'migration_opening');
  assert.equal(s.auraLedger[0].amount, 120);
  const once = snap(s.auraLedger);
  ensureAuraLedger(s);
  assert.deepEqual(s.auraLedger, once, 'deuxième appel sans effet');

  const other = legacyV3(120);
  ensureAuraLedger(other);
  assert.deepEqual(other.auraLedger, once, 'déterministe : même écriture dans un autre onglet');
  assert.equal(validateStorageInvariants(s).isValid, true);
});

test('P1-07 #2 Chargement d\'un stockage V3 existant sans registre : aucun mode dégradé, registre ouvert, persisté à la première écriture', async () => {
  const raw = JSON.stringify(legacyV3(45));
  store.set(STORAGE_KEY, raw);

  const loaded = recoverOrGetInitialStorage();
  assert.equal(getLastLoadReport().status, 'ok');
  assert.equal(loaded.version, 3, 'aucun changement de version');
  assert.equal(getAuraBalanceFromLedger(loaded.auraLedger), 45);
  assert.equal(store.get(STORAGE_KEY), raw, 'rien n\'est réécrit au simple chargement');
  assert.equal(Array.from(store.keys()).filter(k => k.startsWith(STORAGE_QUARANTINE_PREFIX)).length, 0);

  const res = await executeStorageMutation(fresh => ({ next: fresh, result: null }), () => {});
  assert.equal(res.success, true);
  const disk = JSON.parse(store.get(STORAGE_KEY));
  assert.equal(disk.auraLedger[0].amount, 45);
  assert.equal(disk.cosmeticsInventory.auraShards, 45, 'solde inchangé');
});

test('P1-07 #3 Onglet ancien et import d\'une sauvegarde ancienne : registre ouvert à la volée', () => {
  const fromTab = parseCrossTabStorage(JSON.stringify(legacyV3(30)));
  assert.equal(getAuraBalanceFromLedger(fromTab.auraLedger), 30);
  const imported = parseStorageImport(JSON.stringify(legacyV3(30)));
  assert.equal(imported.ok, true);
  assert.equal(getAuraBalanceFromLedger(imported.storage.auraLedger), 30);
});

// ------------------------------------------------------------------
// 2. Réclamation
// ------------------------------------------------------------------

test('P1-07 #4 Réclamation : une écriture quest_reward par quête, solde = somme du registre', () => {
  const s = legacyV3(45);
  s.quests = [readyQuest('qa', 10), readyQuest('qb', 20)];
  applyClaimQuest(s, 'qa', '2026-11-20T10:00:00.000Z');
  applyClaimQuest(s, 'qb', '2026-11-20T11:00:00.000Z');

  assert.equal(s.cosmeticsInventory.auraShards, 75);
  assert.equal(getAuraBalanceFromLedger(s.auraLedger), 75);
  const rewards = s.auraLedger.filter(e => e.type === 'quest_reward');
  assert.deepEqual(rewards.map(e => [e.sourceId, e.amount, e.atUtc]), [
    ['qa', 10, '2026-11-20T10:00:00.000Z'],
    ['qb', 20, '2026-11-20T11:00:00.000Z']
  ]);
  assert.equal(validateStorageInvariants(s).isValid, true);
});

test('P1-07 #5 Quête sans ÉA : aucune écriture vide dans le registre', () => {
  const s = legacyV3(0);
  s.quests = [readyQuest('q0', 0)];
  applyClaimQuest(s, 'q0', '2026-11-20T10:00:00.000Z');
  assert.deepEqual(s.auraLedger, []);
});

test('P1-07 #6 Transaction : réclamation persistée avec son écriture ; double réclamation sans second crédit', async () => {
  const s = legacyV3(0);
  s.quests = [readyQuest('qa', 10)];
  store.set(STORAGE_KEY, JSON.stringify(s));
  assert.equal((await claimQuestTransaction('qa', () => {})).success, true);
  assert.equal((await claimQuestTransaction('qa', () => {})).success, false);
  const disk = JSON.parse(store.get(STORAGE_KEY));
  assert.equal(disk.cosmeticsInventory.auraShards, 10);
  assert.equal(disk.auraLedger.filter(e => e.type === 'quest_reward').length, 1);
});

// ------------------------------------------------------------------
// 3. Invariants
// ------------------------------------------------------------------

test('P1-07 #7 Invariants : écart solde/registre, solde négatif, double crédit et signes incohérents détectés', () => {
  const base = () => {
    const s = legacyV3(0);
    s.auraLedger = [
      { id: 'l1', type: 'quest_reward', amount: 10, sourceId: 'qa', atUtc: '2026-11-20T10:00:00.000Z' }
    ];
    s.cosmeticsInventory.auraShards = 10;
    return s;
  };
  assert.equal(validateStorageInvariants(base()).isValid, true);

  const mismatch = base(); mismatch.cosmeticsInventory.auraShards = 11;
  assert.ok(validateAuraLedger(mismatch).some(e => /solde/i.test(e)));

  const negative = base();
  negative.auraLedger.unshift({ id: 'l0', type: 'shop_purchase', amount: -5, sourceId: 'item', atUtc: '2026-11-20T09:00:00.000Z' });
  negative.cosmeticsInventory.auraShards = 5;
  assert.ok(validateAuraLedger(negative).some(e => /négatif/i.test(e)));

  const doubled = base();
  doubled.auraLedger.push({ id: 'l2', type: 'quest_reward', amount: 10, sourceId: 'qa', atUtc: '2026-11-20T11:00:00.000Z' });
  doubled.cosmeticsInventory.auraShards = 20;
  assert.ok(validateAuraLedger(doubled).some(e => /deux fois|plusieurs fois/i.test(e)));

  const wrongSign = base();
  wrongSign.auraLedger.push({ id: 'l3', type: 'shop_purchase', amount: 5, sourceId: 'item', atUtc: '2026-11-20T11:00:00.000Z' });
  wrongSign.cosmeticsInventory.auraShards = 15;
  assert.ok(validateAuraLedger(wrongSign).length > 0);

  for (const bad of [mismatch, negative, doubled, wrongSign]) {
    assert.equal(validateStorageInvariants(bad).isValid, false);
  }
});

test('P1-07 #8 Sans registre (données d\'avant P1-07), les invariants restent valides', () => {
  assert.equal(validateStorageInvariants(legacyV3(999)).isValid, true);
});

test('P1-07 #9 Stockage neuf : registre vide dès la création', () => {
  const s = createInitialStorage();
  assert.deepEqual(s.auraLedger, []);
  assert.equal(s.cosmeticsInventory.auraShards, 0);
});

test('P1-07 #10 Profil : solde et dernières écritures affichés, message d\'accueil sans écriture', () => {
  const render = props => ReactDOMServer.renderToStaticMarkup(React.createElement(profile.HunterProfilePanel, {
    levelInfo: aura.calculateLevelInfo([]), hunterRank: 'E', badgesCount: 0,
    completedHabitsToday: 0, totalHabitsToday: 0, completedTasksToday: 0, ...props
  }));
  const html = render({
    auraShards: 75,
    auraHistory: [
      { id: 'l2', label: 'Quête « Expédition : AURA »', amount: 20, atUtc: '2026-11-20T11:00:00.000Z' },
      { id: 'l1', label: 'Solde initial', amount: 55, atUtc: '1970-01-01T00:00:00.000Z' }
    ]
  });
  assert.ok(html.includes('75 ÉA'));
  assert.ok(html.includes('Quête « Expédition : AURA »') && html.includes('+20'));
  assert.ok(html.includes('Solde initial') && html.includes('+55'));
  const empty = render({ auraShards: 0, auraHistory: [] });
  assert.ok(empty.includes('0 ÉA'));
  assert.ok(empty.includes('Réclame des quêtes pour gagner tes premiers éclats.'));
});
