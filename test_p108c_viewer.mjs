/**
 * Mission P1-08c (2026-11-29) — Visionneuse 3D des cosmétiques.
 * Réglages desktop / mobile / mouvement réduit, cadrage des modèles, cache à compteur de références
 * avec libération différée, secours 2D, et isolement de three hors du bundle initial.
 */
import { createServer } from 'vite';
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import React from 'react';
import * as ReactDOMServer from 'react-dom/server';

const viteServer = await createServer({
  server: { middlewareMode: true },
  optimizeDeps: { noDiscovery: true },
  logLevel: 'error'
});
const config = await viteServer.ssrLoadModule('./src/app/components/cosmetics3d/viewerConfig.ts');
const { createModelCache } = await viteServer.ssrLoadModule('./src/app/components/cosmetics3d/modelCache.ts');
const { CosmeticFallback } = await viteServer.ssrLoadModule('./src/app/components/cosmetics3d/CosmeticFallback.tsx');
const { CosmeticPreview } = await viteServer.ssrLoadModule('./src/app/components/cosmetics3d/CosmeticPreview.tsx');
const { COSMETIC_CATALOG } = await viteServer.ssrLoadModule('./src/app/config/assets.ts');
after(async () => {
  await viteServer.close();
});

const { getViewerQuality, computeFitTransform, getCameraDistance, getZoomLimits, MOBILE_MAX_DPR } = config;

/** Planificateur manuel : le temps n'avance que quand le test le décide. */
function manualClock() {
  const timers = new Map();
  let next = 1;
  return {
    schedule: (fn, ms) => { const id = next++; timers.set(id, { fn, ms }); return id; },
    cancel: id => timers.delete(id),
    runAll: () => { const all = [...timers.values()]; timers.clear(); all.forEach(t => t.fn()); },
    pending: () => timers.size,
  };
}

function trackedCache(clock, { fail = () => false } = {}) {
  const loads = [], disposed = [];
  const cache = createModelCache({
    load: async url => {
      loads.push(url);
      if (fail(url, loads.length)) throw new Error(`échec ${url}`);
      return { url, n: loads.length };
    },
    dispose: model => disposed.push(model.url),
    graceMs: 30000,
    schedule: clock.schedule,
    cancel: clock.cancel,
  });
  return { cache, loads, disposed };
}

// ------------------------------------------------------------------
// 1. Réglages et cadrage
// ------------------------------------------------------------------

test('P1-08c #1 Qualité : desktop complet ; mobile dpr plafonné, sans antialiasing ; mouvement réduit = pas de rotation ni animation', () => {
  const desktop = getViewerQuality({ isMobile: false, prefersReducedMotion: false });
  assert.deepEqual(desktop, { dpr: [1, 2], antialias: true, powerPreference: 'default', autoRotate: true, animate: true });
  const mobile = getViewerQuality({ isMobile: true, prefersReducedMotion: false });
  assert.deepEqual(mobile.dpr, [1, MOBILE_MAX_DPR]);
  assert.equal(mobile.antialias, false);
  assert.equal(mobile.powerPreference, 'low-power');
  const calm = getViewerQuality({ isMobile: false, prefersReducedMotion: true });
  assert.equal(calm.autoRotate, false);
  assert.equal(calm.animate, false);
});

test('P1-08c #2 Cadrage : claymore (6,6 de haut) et cristal (0,6) ramenés à la même taille, centrés', () => {
  const claymore = { min: [-0.49, 0, -0.135], max: [0.49, 6.59, 0.135] };
  const crystal = { min: [-0.3, -0.2, -0.28], max: [0.29, 0.25, 0.28] };
  for (const bounds of [claymore, crystal]) {
    const { scale, offset } = computeFitTransform(bounds, 2);
    const size = bounds.max.map((v, i) => (v - bounds.min[i]) * scale);
    assert.ok(Math.abs(Math.max(...size) - 2) < 1e-9, 'plus grande dimension = 2');
    const center = bounds.max.map((v, i) => ((v + bounds.min[i]) / 2) * scale + offset[i]);
    center.forEach(c => assert.ok(Math.abs(c) < 1e-9, 'centré sur l\'origine'));
  }
  assert.deepEqual(computeFitTransform({ min: [1, 1, 1], max: [1, 1, 1] }).scale, 1, 'boîte dégénérée : échelle neutre');
});

test('P1-08c #3 Caméra et zoom : le modèle tient dans le champ ; zoom borné autour de la distance de base', () => {
  const d = getCameraDistance(1, 35, 1);
  assert.ok(Math.abs(Math.sin((17.5 * Math.PI) / 180) * d - 1) < 1e-9);
  const { min, max } = getZoomLimits(getCameraDistance());
  assert.ok(min < getCameraDistance() && getCameraDistance() < max);
  assert.ok(min > 0);
});

// ------------------------------------------------------------------
// 2. Cache et libération des ressources
// ------------------------------------------------------------------

test('P1-08c #4 Cache : un seul téléchargement pour plusieurs vues du même modèle', async () => {
  const clock = manualClock();
  const { cache, loads } = trackedCache(clock);
  const [a, b] = await Promise.all([cache.acquire('/m.glb'), cache.acquire('/m.glb')]);
  assert.equal(a, b);
  assert.deepEqual(loads, ['/m.glb']);
  assert.deepEqual(cache.stats(), [{ url: '/m.glb', refs: 2, loaded: true, pendingDisposal: false }]);
});

test('P1-08c #5 Libération : après la dernière vue, délai de grâce puis libération unique ; retour pendant le délai = pas de rechargement', async () => {
  const clock = manualClock();
  const { cache, loads, disposed } = trackedCache(clock);
  await cache.acquire('/m.glb');
  await cache.acquire('/m.glb');
  cache.release('/m.glb');
  assert.equal(clock.pending(), 0, 'encore une vue active');
  cache.release('/m.glb');
  assert.equal(clock.pending(), 1, 'libération programmée');
  assert.deepEqual(disposed, []);

  await cache.acquire('/m.glb'); // retour sur le même objet pendant le délai
  assert.equal(clock.pending(), 0, 'libération annulée');
  assert.deepEqual(loads, ['/m.glb'], 'aucun rechargement');

  cache.release('/m.glb');
  clock.runAll();
  assert.deepEqual(disposed, ['/m.glb']);
  assert.deepEqual(cache.stats(), []);
  cache.release('/m.glb'); // relâchement en trop : sans effet
  assert.deepEqual(disposed, ['/m.glb']);
});

test('P1-08c #6 Échec de chargement non mis en cache : une nouvelle tentative recharge', async () => {
  const clock = manualClock();
  const { cache, loads } = trackedCache(clock, { fail: (_u, n) => n === 1 });
  await assert.rejects(cache.acquire('/m.glb'), /échec/);
  assert.deepEqual(cache.stats(), []);
  await cache.acquire('/m.glb');
  assert.equal(loads.length, 2);
});

test('P1-08c #7 Vue démontée pendant le chargement : le modèle est libéré dès son arrivée', async () => {
  const clock = manualClock();
  const { cache, disposed } = trackedCache(clock);
  const pending = cache.acquire('/m.glb');
  cache.release('/m.glb');
  await pending;
  assert.deepEqual(disposed, ['/m.glb']);
  assert.deepEqual(cache.stats(), []);
});

// ------------------------------------------------------------------
// 3. Secours 2D et isolement du bundle
// ------------------------------------------------------------------

test('P1-08c #8 Secours 2D : chargement, WebGL absent, erreur ; sans WebGL, CosmeticPreview n\'essaie pas la 3D', () => {
  const item = COSMETIC_CATALOG['skin-fallen-king'];
  for (const [reason, text] of [['loading', 'Chargement'], ['no-webgl', 'indisponible'], ['error', "n&#x27;a pas pu"]]) {
    const html = ReactDOMServer.renderToStaticMarkup(React.createElement(CosmeticFallback, { item, reason }));
    assert.match(html, new RegExp(`data-fallback-reason="${reason}"`));
    assert.ok(html.includes(text), `${reason} : ${html}`);
    assert.ok(html.includes('Roi Déchu'), 'nom de l\'objet dans le libellé accessible');
  }
  // En Node, aucun document : pas de WebGL -> secours immédiat, sans charger la visionneuse.
  const preview = ReactDOMServer.renderToStaticMarkup(React.createElement(CosmeticPreview, { item }));
  assert.match(preview, /data-fallback-reason="no-webgl"/);
});

test('P1-08c #9 Bundle initial : le point d\'entrée ne charge three qu\'à la demande', () => {
  const entry = readFileSync('src/app/components/cosmetics3d/CosmeticPreview.tsx', 'utf8');
  const staticImports = [...entry.matchAll(/^import .* from '([^']+)';$/gm)].map(m => m[1]);
  for (const spec of staticImports) {
    assert.ok(!/three|CosmeticViewer|gltfModels/.test(spec), `import statique interdit : ${spec}`);
  }
  assert.match(entry, /React\.lazy\(\(\) => import\('\.\/CosmeticViewer'\)\)/);
  for (const file of ['viewerConfig.ts', 'modelCache.ts', 'CosmeticFallback.tsx']) {
    const src = readFileSync(`src/app/components/cosmetics3d/${file}`, 'utf8');
    assert.ok(!/from '(three|@react-three)/.test(src), `${file} ne doit pas importer three`);
  }
});
