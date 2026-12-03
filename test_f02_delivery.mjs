/**
 * Mission F-02 (2026-12-03) — Livraison.
 * 1. Service worker (src/pwa/service-worker.js) exécuté dans un bac à sable : caches versionnés, nettoyage des
 *    anciens caches (dont « obj2026-v1 »), page en réseau d'abord, fichiers à empreinte en cache d'abord,
 *    hors ligne, mise à jour seulement sur demande.
 * 2. Build : /sw.js produit avec la version et le commit, sans marqueur restant.
 * 3. Icônes et manifeste : fichiers présents, PNG aux bonnes dimensions, aucune référence à un fichier absent.
 * 4. Version affichée dans les Réglages.
 * 5. Enregistrement : mise à jour proposée puis appliquée à la demande, rechargement unique.
 */
import { createServer } from 'vite';
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import vm from 'node:vm';
import React from 'react';
import * as ReactDOMServer from 'react-dom/server';
import { renderServiceWorker, resolveBuildInfo, auraServiceWorker, SW_TEMPLATE_PATH, SW_VERSION_PLACEHOLDER } from './scripts/aura-build.mjs';

const viteServer = await createServer({
  server: { middlewareMode: true },
  optimizeDeps: { noDiscovery: true },
  logLevel: 'error'
});
after(async () => { await viteServer.close(); });

const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
const ORIGIN = 'https://aura.test';

// ------------------------------------------------------------------
// Bac à sable du service worker : caches et réseau simulés
// ------------------------------------------------------------------
function makeSwSandbox(version = '3.0.0-abc1234') {
  const listeners = {};
  const store = new Map(); // nom de cache -> Map(url -> { body, status })
  const network = { online: true, files: new Map(), requests: [] };
  const keyOf = req => new URL(typeof req === 'string' ? req : req.url, ORIGIN).href;
  class FakeRequest {
    constructor(url, init = {}) { this.url = keyOf(url); this.method = init.method || 'GET'; this.mode = init.mode || 'cors'; this.cache = init.cache; }
  }
  const respond = (body, status = 200) => new Response(body, { status });
  const fetchImpl = async req => {
    const url = keyOf(req);
    network.requests.push(url);
    if (!network.online) throw new TypeError('Failed to fetch');
    const path = new URL(url).pathname;
    return network.files.has(path) ? respond(network.files.get(path)) : respond('absent', 404);
  };
  const openCache = name => {
    if (!store.has(name)) store.set(name, new Map());
    const m = store.get(name);
    return {
      async match(req) { const e = m.get(keyOf(req)); return e ? respond(e.body, e.status) : undefined; },
      async put(req, res) { m.set(keyOf(req), { body: await res.text(), status: res.status }); },
      async add(req) { const res = await fetchImpl(req); if (!res.ok) throw new TypeError('add failed'); await this.put(req, res); },
    };
  };
  const state = { skipWaiting: 0, claimed: 0 };
  const self = {
    location: new URL(ORIGIN + '/sw.js'),
    addEventListener: (type, fn) => { listeners[type] = fn; },
    skipWaiting: () => { state.skipWaiting++; return Promise.resolve(); },
    clients: { claim: () => { state.claimed++; return Promise.resolve(); } },
  };
  const caches = {
    open: async name => openCache(name),
    keys: async () => [...store.keys()],
    delete: async name => store.delete(name),
  };
  const context = vm.createContext({ self, caches, fetch: fetchImpl, Request: FakeRequest, Response, URL, Promise, console });
  vm.runInContext(renderServiceWorker({ version: version.split('-')[0], commit: version.split('-')[1] }), context);

  const extendable = () => { const waits = []; return { waitUntil: p => waits.push(p), done: () => Promise.all(waits) }; };
  return {
    store, network, state, cacheName: `aura-${version}`,
    async install() { const e = extendable(); listeners.install(e); await e.done(); },
    async activate() { const e = extendable(); listeners.activate(e); await e.done(); },
    message(data) { listeners.message({ data }); },
    /** Renvoie la réponse du service worker, ou null s'il laisse passer la requête. */
    async request(path, { mode = 'cors', method = 'GET', origin = ORIGIN } = {}) {
      let responded = null;
      listeners.fetch({ request: { url: new URL(path, origin).href, method, mode }, respondWith: p => { responded = p; } });
      return responded ? await responded : null;
    },
  };
}

test('F-02 SW #1 Installation : copie hors ligne de la page, sans prendre la main d\'office', async () => {
  const sw = makeSwSandbox();
  sw.network.files.set('/index.html', '<html>v3</html>');
  await sw.install();
  assert.equal(sw.store.get(sw.cacheName).get(`${ORIGIN}/index.html`).body, '<html>v3</html>');
  assert.equal(sw.state.skipWaiting, 0, 'la nouvelle version ne doit pas remplacer l\'ancienne sans accord');
  // Hors ligne à l'installation : l'installation n'échoue pas
  const offline = makeSwSandbox();
  offline.network.online = false;
  await offline.install();
});

test('F-02 SW #2 Activation : les caches des versions précédentes, dont obj2026-v1, sont supprimés', async () => {
  const sw = makeSwSandbox('3.0.1-def5678');
  sw.store.set('obj2026-v1', new Map([[`${ORIGIN}/index.html`, { body: 'vieux', status: 200 }]]));
  sw.store.set('aura-3.0.0-abc1234', new Map());
  sw.network.files.set('/index.html', 'neuf');
  await sw.install();
  await sw.activate();
  assert.deepEqual([...sw.store.keys()], ['aura-3.0.1-def5678']);
  assert.equal(sw.state.claimed, 1);
});

test('F-02 SW #3 Page : réseau d\'abord (un déploiement est visible au chargement suivant), cache hors ligne', async () => {
  const sw = makeSwSandbox();
  sw.network.files.set('/index.html', 'version A');
  sw.network.files.set('/', 'version A');
  await sw.install();
  sw.network.files.set('/', 'version B'); // nouveau déploiement
  assert.equal(await (await sw.request('/', { mode: 'navigate' })).text(), 'version B', 'page figée par le cache');
  sw.network.online = false;
  assert.equal(await (await sw.request('/', { mode: 'navigate' })).text(), 'version B', 'hors ligne : dernière page connue');
});

test('F-02 SW #4 Fichiers à empreinte : cache d\'abord ; ressources du jeu et manifeste : réseau d\'abord', async () => {
  const sw = makeSwSandbox();
  sw.network.files.set('/assets/index-CV9_bLwo.js', 'bundle');
  sw.network.files.set('/assets/cosmetics/frame.glb', 'modele v1');
  sw.network.files.set('/manifest.json', '{"v":1}');
  assert.equal(await (await sw.request('/assets/index-CV9_bLwo.js')).text(), 'bundle');
  sw.network.requests.length = 0;
  assert.equal(await (await sw.request('/assets/index-CV9_bLwo.js')).text(), 'bundle');
  assert.equal(sw.network.requests.length, 0, 'fichier à empreinte redemandé au réseau');
  // Ressource du jeu au nom stable : mise à jour visible
  await sw.request('/assets/cosmetics/frame.glb');
  sw.network.files.set('/assets/cosmetics/frame.glb', 'modele v2');
  assert.equal(await (await sw.request('/assets/cosmetics/frame.glb')).text(), 'modele v2');
  sw.network.files.set('/manifest.json', '{"v":2}');
  assert.equal(await (await sw.request('/manifest.json')).text(), '{"v":2}');
  // Une réponse en erreur n'est jamais mise en cache
  await sw.request('/assets/absent-AAAAAAAA.js');
  assert.equal(sw.store.get(sw.cacheName).has(`${ORIGIN}/assets/absent-AAAAAAAA.js`), false);
});

test('F-02 SW #5 Jamais interceptés : autres origines, requêtes non GET, /sw.js', async () => {
  const sw = makeSwSandbox();
  assert.equal(await sw.request('/api', { method: 'POST' }), null);
  assert.equal(await sw.request('/x.js', { origin: 'https://cdn.example' }), null);
  assert.equal(await sw.request('/sw.js'), null);
});

test('F-02 SW #6 Mise à jour : activée seulement sur message SKIP_WAITING', () => {
  const sw = makeSwSandbox();
  sw.message('autre chose');
  assert.equal(sw.state.skipWaiting, 0);
  sw.message('SKIP_WAITING');
  assert.equal(sw.state.skipWaiting, 1);
});

// ------------------------------------------------------------------
// Build
// ------------------------------------------------------------------
test('F-02 build #1 /sw.js produit avec version et commit, aucun marqueur restant', () => {
  const info = { version: '3.0.0', commit: '9819452', builtAt: '2026-12-03T00:00:00.000Z' };
  const emitted = [];
  const plugin = auraServiceWorker(info);
  assert.equal(plugin.apply, 'build', 'aucun service worker en développement');
  plugin.generateBundle.call({ emitFile: f => emitted.push(f) });
  assert.equal(emitted.length, 1);
  assert.equal(emitted[0].fileName, 'sw.js');
  assert.ok(emitted[0].source.includes("const CACHE_VERSION = '3.0.0-9819452';"));
  assert.ok(!emitted[0].source.includes(SW_VERSION_PLACEHOLDER));
  assert.throws(() => renderServiceWorker(info, 'const x = 1;'), /marqueur/);
  assert.ok(readFileSync(SW_TEMPLATE_PATH, 'utf8').includes(SW_VERSION_PLACEHOLDER));
  assert.equal(existsSync('public/sw.js'), false, 'ancien service worker figé encore présent dans public/');
});

test('F-02 build #2 Version = package.json ; commit = Vercel en priorité, sinon git', () => {
  const vercel = resolveBuildInfo({ VERCEL_GIT_COMMIT_SHA: '9819452fa7e1' }, new Date('2026-12-03T10:00:00Z'));
  assert.deepEqual(vercel, { version: pkg.version, commit: '9819452', builtAt: '2026-12-03T10:00:00.000Z' });
  const local = resolveBuildInfo({});
  assert.match(local.commit, /^[0-9a-f]{7}$|^inconnu$/);
  assert.equal(pkg.version, '3.0.0');
});

// ------------------------------------------------------------------
// Icônes, manifeste, index.html
// ------------------------------------------------------------------
const pngSize = file => {
  const b = readFileSync(file);
  assert.equal(b.subarray(0, 8).toString('hex'), '89504e470d0a1a0a', `${file} n'est pas un PNG`);
  return [b.readUInt32BE(16), b.readUInt32BE(20)];
};

test('F-02 icônes #1 Manifeste : icônes présentes, PNG aux dimensions annoncées, une icône masquable', () => {
  const manifest = JSON.parse(readFileSync('public/manifest.json', 'utf8'));
  assert.equal(manifest.short_name, 'AURA');
  assert.equal(manifest.lang, 'fr');
  for (const icon of manifest.icons) {
    const file = `public${icon.src}`;
    assert.ok(existsSync(file), `${icon.src} absent`);
    if (icon.type === 'image/png') {
      const [w, h] = pngSize(file);
      assert.equal(`${w}x${h}`, icon.sizes, `${icon.src} : dimensions réelles ${w}x${h}`);
    }
  }
  assert.ok(manifest.icons.some(i => i.purpose === 'maskable'));
  assert.ok(manifest.icons.some(i => i.sizes === '192x192') && manifest.icons.some(i => i.sizes === '512x512'));
});

test('F-02 icônes #2 index.html : icônes liées et présentes, plus d\'enregistrement du service worker en ligne', () => {
  const html = readFileSync('index.html', 'utf8');
  assert.match(html, /<html lang="fr">/);
  assert.doesNotMatch(html, /serviceWorker/, 'enregistrement en ligne : le service worker serait aussi actif en développement');
  for (const href of html.match(/href="\/[^"]+"/g).map(h => h.slice(6, -1))) {
    assert.ok(existsSync(`public${href}`), `${href} référencé mais absent`);
  }
  assert.deepEqual(pngSize('public/favicon-32.png'), [32, 32]);
  assert.deepEqual(pngSize('public/apple-touch-icon.png'), [180, 180]);
  // L'icône des notifications existe
  const app = readFileSync('src/app/App.tsx', 'utf8');
  for (const icon of app.match(/icon: '\/[^']+'/g) || []) assert.ok(existsSync(`public${icon.slice(7, -1)}`), icon);
});

test('F-02 icônes #3 vercel.json : /sw.js et index.html jamais mis en cache, fichiers à empreinte immuables', () => {
  const cfg = JSON.parse(readFileSync('vercel.json', 'utf8'));
  const rule = source => cfg.headers.find(h => h.source === source)?.headers.find(x => x.key === 'Cache-Control')?.value || '';
  assert.match(rule('/sw.js'), /no-cache/);
  assert.match(rule('/index.html'), /no-cache/);
  assert.match(rule('/assets/:file([^/]+)'), /immutable/);
  assert.equal(cfg.outputDirectory, 'dist');
});

// ------------------------------------------------------------------
// Version affichée
// ------------------------------------------------------------------
test('F-02 version #1 Réglages : version, commit et date du build affichés', async () => {
  const { formatAppVersion, APP_VERSION } = await viteServer.ssrLoadModule('./src/app/config/appVersion.ts');
  assert.equal(APP_VERSION, pkg.version, 'version injectée par vite.config.ts');
  assert.equal(formatAppVersion('3.0.0', '9819452', '2026-12-03T10:00:00.000Z'), 'AURA v3.0.0 · commit 9819452 · build du 03/12/2026');
  assert.equal(formatAppVersion('3.0.0', 'inconnu', ''), 'AURA v3.0.0 · commit inconnu');

  const { SettingsModal } = await viteServer.ssrLoadModule('./src/app/components/SettingsModal.tsx');
  const html = ReactDOMServer.renderToStaticMarkup(React.createElement(SettingsModal, {
    settings: { theme: 'dark-default', notifications: false, notificationTime: null, showOnboarding: false },
    onSave() {}, onClose() {}, loadReport: { status: 'ok', issues: [] }, onImportData() {}
  }));
  assert.match(html, new RegExp(`data-testid="app-version"[^>]*>AURA v${pkg.version.replace(/\./g, '\\.')} · commit `));
});

// ------------------------------------------------------------------
// Enregistrement et mise à jour proposée
// ------------------------------------------------------------------
function fakeContainer({ controller = null, waiting = null } = {}) {
  const listeners = {};
  const regListeners = {};
  const registration = {
    waiting, installing: null, updates: 0,
    addEventListener: (t, fn) => { regListeners[t] = fn; },
    update() { this.updates++; return Promise.resolve(); },
  };
  return {
    controller, registration, listeners, regListeners,
    addEventListener: (t, fn) => { listeners[t] = fn; },
    register: async () => registration,
  };
}
const fakeWorker = () => {
  const w = { state: 'installing', messages: [], listeners: {} };
  w.postMessage = m => w.messages.push(m);
  w.addEventListener = (t, fn) => { w.listeners[t] = fn; };
  return w;
};

test('F-02 enregistrement #1 Première installation : rien n\'est proposé, aucun rechargement', async () => {
  const { registerServiceWorker } = await viteServer.ssrLoadModule('./src/app/pwa/registerServiceWorker.ts');
  const c = fakeContainer();
  let offers = 0, reloads = 0;
  await registerServiceWorker(() => offers++, { serviceWorker: c, reload: () => reloads++, onVisible() {} });
  const w = fakeWorker();
  c.registration.installing = w;
  c.regListeners.updatefound();
  w.state = 'installed'; w.listeners.statechange();
  c.listeners.controllerchange();
  assert.equal(offers, 0);
  assert.equal(reloads, 0);
});

test('F-02 enregistrement #2 Nouvelle version : proposée, appliquée seulement sur demande, un seul rechargement', async () => {
  const { registerServiceWorker } = await viteServer.ssrLoadModule('./src/app/pwa/registerServiceWorker.ts');
  const c = fakeContainer({ controller: {} });
  const applies = [];
  let reloads = 0, onVisible;
  await registerServiceWorker(apply => applies.push(apply), { serviceWorker: c, reload: () => reloads++, onVisible: fn => { onVisible = fn; } });
  const w = fakeWorker();
  c.registration.installing = w;
  c.regListeners.updatefound();
  w.state = 'installed'; w.listeners.statechange();
  assert.equal(applies.length, 1, 'mise à jour non proposée');
  assert.deepEqual(w.messages, [], 'mise à jour appliquée sans accord');
  applies[0]();
  assert.deepEqual(w.messages, ['SKIP_WAITING']);
  c.listeners.controllerchange();
  c.listeners.controllerchange();
  assert.equal(reloads, 1);
  onVisible();
  assert.equal(c.registration.updates, 1, 'pas de vérification au retour sur l\'onglet');
});

test('F-02 enregistrement #3 Version déjà en attente au chargement : proposée ; sans service worker : rien', async () => {
  const { registerServiceWorker } = await viteServer.ssrLoadModule('./src/app/pwa/registerServiceWorker.ts');
  const waiting = fakeWorker();
  let offers = 0;
  await registerServiceWorker(() => offers++, { serviceWorker: fakeContainer({ controller: {}, waiting }), reload() {}, onVisible() {} });
  assert.equal(offers, 1);
  assert.equal(await registerServiceWorker(() => {}, { serviceWorker: undefined, reload() {}, onVisible() {} }), null);
});
