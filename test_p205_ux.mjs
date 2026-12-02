/**
 * Mission P2-05 (2026-12-01) — UX transverse : barre mobile sans défilement, accessibilité, états vides.
 */
import { createServer } from 'vite';
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import * as ReactDOMServer from 'react-dom/server';

const viteServer = await createServer({
  server: { middlewareMode: true },
  optimizeDeps: { noDiscovery: true },
  logLevel: 'error'
});

const nav = await viteServer.ssrLoadModule('./src/app/components/AppNavigation.tsx');
const { AppNavigation, MOBILE_PRIMARY_ITEMS, MOBILE_MORE_ITEMS } = nav;

after(async () => { await viteServer.close(); });

const ALL_VIEWS = ['dashboard', 'quests', 'habits', 'tasks', 'projects', 'stats', 'calendar', 'shop'];
const render = (props) => ReactDOMServer.renderToStaticMarkup(
  React.createElement(AppNavigation, { currentView: 'dashboard', onNavigate() {}, onOpenSettings() {}, onOpenProfile() {}, ...props })
);

test('P2-05 nav : chaque vue est accessible une seule fois (barre ou panneau Plus)', () => {
  const ids = [...MOBILE_PRIMARY_ITEMS, ...MOBILE_MORE_ITEMS].map(i => i.id);
  assert.deepEqual([...ids].sort(), [...ALL_VIEWS].sort());
  assert.equal(new Set(ids).size, ids.length);
});

test('P2-05 nav : barre fermée = 6 boutons, sans défilement horizontal, cibles tactiles de 44 px', () => {
  const html = render({});
  const bar = html.slice(html.indexOf('aria-label="Navigation principale"'));
  const buttons = bar.match(/<button/g) ?? [];
  assert.equal(buttons.length, 6, 'Accueil, Quêtes, Habitudes, Tâches, Profil, Plus');
  assert.doesNotMatch(html, /overflow-x-auto/);
  assert.equal((bar.match(/min-h-11 min-w-11/g) ?? []).length, 6);
  assert.match(bar, /aria-current="page"/);
  assert.match(bar, /aria-expanded="false"/);
  assert.doesNotMatch(html, /role="dialog"/);
});

test('P2-05 nav : panneau Plus ouvert = Projets, Stats, Calendrier, Boutique et Réglages', () => {
  const html = render({ defaultMoreOpen: true });
  assert.match(html, /role="dialog"/);
  assert.match(html, /aria-expanded="true"/);
  for (const label of ['Projets', 'Stats &amp; XP', 'Calendrier', 'Boutique', 'Réglages']) {
    assert.match(html, new RegExp(label), label);
  }
  assert.match(html, /aria-label="Ouvrir les paramètres"/);
  assert.match(html, /aria-label="Fermer le menu"/);
});

test('P2-05 nav : une vue du panneau Plus active met le bouton Plus en évidence', () => {
  for (const currentView of MOBILE_MORE_ITEMS.map(i => i.id)) {
    const html = render({ currentView });
    assert.match(html, /aria-haspopup="dialog" class="[^"]*text-primary font-bold/, currentView);
  }
  const home = render({ currentView: 'dashboard' });
  assert.doesNotMatch(home, /aria-haspopup="dialog" class="[^"]*text-primary font-bold/);
});

test('F01-C2 barre latérale (bureau) : les habitudes s\'appellent « Habitudes », plus « Quêtes du Jour »', async () => {
  const { DashboardSidebar } = await viteServer.ssrLoadModule('./src/app/components/dashboard/DashboardSidebar.tsx');
  const html = ReactDOMServer.renderToStaticMarkup(
    React.createElement(DashboardSidebar, { currentView: 'habits', onNavigate() {}, onOpenSettings() {}, onOpenProfile() {} })
  );
  assert.match(html, />Habitudes</);
  assert.doesNotMatch(html, /Quêtes du Jour/);
  assert.match(html, /Tableau des Quêtes/);
});
