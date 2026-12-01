/**
 * Mission P1-09 (2026-12-01) — Profil du chasseur : nom modifiable, profil accessible depuis toutes les vues.
 * 1. Nom : normalisation, nom par défaut, refus explicites (rien n'est écrit).
 * 2. Transaction : écriture disque, autres réglages conservés, rechargement, état React après succès.
 * 3. Rendu réel : nom affiché, bouton de modification, accès au profil (barre mobile, barre latérale).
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

const profile = await viteServer.ssrLoadModule('./src/app/utils/hunterProfile.ts');
const panel = await viteServer.ssrLoadModule('./src/app/components/dashboard/HunterProfilePanel.tsx');
const nav = await viteServer.ssrLoadModule('./src/app/components/AppNavigation.tsx');
const sidebar = await viteServer.ssrLoadModule('./src/app/components/dashboard/DashboardSidebar.tsx');
const aura = await viteServer.ssrLoadModule('./src/app/utils/auraUtils.ts');
const errors = await viteServer.ssrLoadModule('./src/app/utils/storageErrors.ts');
const validation = await viteServer.ssrLoadModule('./src/app/utils/questValidation.ts');
const storageTx = await viteServer.ssrLoadModule('./src/app/storage/storageTransaction.ts');
const migration = await viteServer.ssrLoadModule('./src/app/storage/migration.ts');

const {
  DEFAULT_HUNTER_NAME, HUNTER_NAME_MAX_LENGTH, normalizeHunterName, getHunterName, applyRenameHunter, renameHunterTransaction
} = profile;
const { HunterProfilePanel } = panel;
const { AppNavigation } = nav;
const { DashboardSidebar } = sidebar;
const { calculateLevelInfo } = aura;
const { describeStorageError } = errors;
const { validateStorageInvariants } = validation;
const { STORAGE_KEY, validateStorageStructure, recoverOrGetInitialStorage } = storageTx;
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

const read = () => JSON.parse(store.get(STORAGE_KEY));

function baseStorage() {
  const s = createInitialStorage();
  s.settings = { theme: 'dark', notifications: true, notificationTime: '20:00' };
  return s;
}

const renderPanel = (props = {}) =>
  ReactDOMServer.renderToStaticMarkup(
    React.createElement(HunterProfilePanel, {
      levelInfo: calculateLevelInfo([]),
      hunterRank: 'E',
      badgesCount: 0,
      completedHabitsToday: 0,
      totalHabitsToday: 0,
      completedTasksToday: 0,
      ...props
    })
  );

// ------------------------------------------------------------------
// 1. Nom
// ------------------------------------------------------------------

test('P1-09 #1 Nom par défaut : absent, vide, non textuel ou trop long -> « Chasseur »', () => {
  assert.equal(DEFAULT_HUNTER_NAME, 'Chasseur');
  assert.equal(getHunterName(baseStorage()), 'Chasseur', 'données existantes sans nom');
  assert.equal(getHunterName(undefined), 'Chasseur');
  for (const playerName of ['', '   ', 42, null, 'x'.repeat(HUNTER_NAME_MAX_LENGTH + 1)]) {
    const s = baseStorage(); s.settings.playerName = playerName;
    assert.equal(getHunterName(s), 'Chasseur', `valeur ${JSON.stringify(playerName)}`);
  }
  const ok = baseStorage(); ok.settings.playerName = 'Sung Jin-Woo';
  assert.equal(getHunterName(ok), 'Sung Jin-Woo');
});

test('P1-09 #2 Normalisation : bords rognés, espaces réduits, caractères de contrôle retirés ; 24 caractères (emoji compris)', () => {
  assert.equal(normalizeHunterName('  Sung   Jin\tWoo  '), 'Sung Jin Woo');
  assert.equal(normalizeHunterName('Ombre\u0000\u0007'), 'Ombre');
  assert.equal(normalizeHunterName(12), '');
  const s = baseStorage();
  applyRenameHunter(s, '⚔️'.repeat(12)); // 24 points de code
  assert.equal(s.settings.playerName, '⚔️'.repeat(12));
});

test('P1-09 #3 Refus explicites : nom vide ou trop long, stockage inchangé', () => {
  const s = baseStorage(); s.settings.playerName = 'Ancien';
  const before = JSON.stringify(s);
  assert.throws(() => applyRenameHunter(s, '   '), /PROFILE_NAME_EMPTY/);
  assert.throws(() => applyRenameHunter(s, 'x'.repeat(25)), /PROFILE_NAME_TOO_LONG/);
  assert.equal(JSON.stringify(s), before);
  assert.equal(describeStorageError('PROFILE_NAME_EMPTY: vide').title, 'Nom vide');
  assert.equal(describeStorageError('PROFILE_NAME_TOO_LONG: long').title, 'Nom trop long');
});

// ------------------------------------------------------------------
// 2. Transaction
// ------------------------------------------------------------------

test('P1-09 #4 Renommage : écrit sur disque, autres réglages conservés, état React après succès, relu au chargement', async () => {
  store.set(STORAGE_KEY, JSON.stringify(baseStorage()));
  let reactState = null;
  const res = await renameHunterTransaction('  Monarque  ', next => { reactState = next; });
  assert.equal(res.success, true, res.error);
  assert.equal(res.result, 'Monarque');
  const disk = read();
  assert.equal(disk.settings.playerName, 'Monarque');
  assert.equal(disk.settings.theme, 'dark');
  assert.equal(disk.settings.notificationTime, '20:00');
  assert.equal(reactState.settings.playerName, 'Monarque');
  assert.equal(validateStorageStructure(disk), true);
  assert.equal(validateStorageInvariants(disk).isValid, true);
  assert.equal(getHunterName(recoverOrGetInitialStorage()), 'Monarque', 'nom relu au rechargement');
});

test('P1-09 #5 Renommage refusé : rien n\'est écrit, état React non touché, message joueur', async () => {
  const s = baseStorage(); s.settings.playerName = 'Ancien';
  store.set(STORAGE_KEY, JSON.stringify(s));
  const raw = store.get(STORAGE_KEY);
  let called = false;
  const res = await renameHunterTransaction('', () => { called = true; });
  assert.equal(res.success, false);
  assert.match(res.error, /PROFILE_NAME_EMPTY/);
  assert.equal(describeStorageError(res.error).title, 'Nom vide');
  assert.equal(store.get(STORAGE_KEY), raw, 'disque inchangé');
  assert.equal(called, false);
});

// ------------------------------------------------------------------
// 3. Rendu réel
// ------------------------------------------------------------------

test('P1-09 #6 Profil : nom affiché, bouton de modification seulement si le renommage est raccordé', () => {
  const editable = renderPanel({ playerName: 'Monarque', onRename: async () => ({ success: true }) });
  assert.match(editable, /data-testid="hunter-name"[^>]*>Monarque</);
  assert.match(editable, /aria-label="Modifier le nom du chasseur"/);
  const readOnly = renderPanel({ playerName: 'Monarque' });
  assert.match(readOnly, />Monarque</);
  assert.doesNotMatch(readOnly, /Modifier le nom du chasseur/);
});

test('P1-09 #7 Accès au profil depuis toutes les vues : bouton Profil sur la barre mobile et la barre latérale', () => {
  for (const currentView of ['dashboard', 'quests', 'shop', 'calendar']) {
    const mobile = ReactDOMServer.renderToStaticMarkup(
      React.createElement(AppNavigation, { currentView, onNavigate() {}, onOpenSettings() {}, onOpenProfile() {} })
    );
    assert.match(mobile, /aria-label="Ouvrir le profil du chasseur"/, `barre mobile, vue ${currentView}`);
    const desktop = ReactDOMServer.renderToStaticMarkup(
      React.createElement(DashboardSidebar, { currentView, onNavigate() {}, onOpenSettings() {}, onOpenProfile() {} })
    );
    assert.match(desktop, /Profil du chasseur/, `barre latérale, vue ${currentView}`);
  }
  const without = ReactDOMServer.renderToStaticMarkup(
    React.createElement(AppNavigation, { currentView: 'dashboard', onNavigate() {}, onOpenSettings() {} })
  );
  assert.doesNotMatch(without, /Ouvrir le profil du chasseur/);
});
