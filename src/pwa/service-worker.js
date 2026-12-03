/**
 * Service worker d'AURA (F-02). Modèle : le build remplace __AURA_CACHE_VERSION__ par
 * « <version>-<commit> » et publie le résultat en /sw.js (plugin auraServiceWorker, vite.config.ts).
 *
 * Règles :
 * - un cache par version déployée ; les caches des versions précédentes (dont l'ancien « obj2026-v1 »)
 *   sont supprimés à l'activation ;
 * - pages (navigation) : réseau d'abord, la copie en cache ne sert que hors ligne. Un déploiement est
 *   donc visible dès le chargement suivant, jamais figé ;
 * - fichiers produits par Vite, avec empreinte dans le nom (/assets/index-AbC12x_9.js) : immuables,
 *   cache d'abord ;
 * - tous les autres fichiers du site (manifeste, icônes, ressources du jeu dans /assets/<dossier>/,
 *   dont les noms ne changent pas d'une version à l'autre) : réseau d'abord, cache hors ligne ;
 * - requêtes d'autres origines ou autres que GET : jamais interceptées ;
 * - la nouvelle version attend l'accord du joueur (message SKIP_WAITING) avant de remplacer l'ancienne.
 * Les données du joueur (localStorage) ne sont jamais touchées par le service worker.
 */
const CACHE_VERSION = '__AURA_CACHE_VERSION__';
const CACHE_PREFIX = 'aura-';
const CACHE_NAME = `${CACHE_PREFIX}${CACHE_VERSION}`;
const SHELL_URL = '/index.html';
/** Fichier produit par Vite : directement dans /assets/, nom suivi d'une empreinte de 8 caractères. */
const HASHED_ASSET = /^\/assets\/[^/]+-[A-Za-z0-9_-]{8}\.[a-z0-9]+$/;

self.addEventListener('install', event => {
  // Copie hors ligne de la page ; un échec (hors ligne) n'empêche pas l'installation.
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(cache => cache.add(new Request(SHELL_URL, { cache: 'reload' })))
      .catch(() => undefined)
  );
});

self.addEventListener('message', event => {
  if (event.data === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(key => key !== CACHE_NAME).map(key => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

async function networkFirst(request, cacheKey) {
  const cache = await caches.open(CACHE_NAME);
  try {
    const response = await fetch(request);
    if (response && response.ok) await cache.put(cacheKey || request, response.clone());
    return response;
  } catch (error) {
    const cached = await cache.match(cacheKey || request);
    if (cached) return cached;
    throw error;
  }
}

async function cacheFirst(request) {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (response && response.ok) await cache.put(request, response.clone());
  return response;
}

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname === '/sw.js') return;

  if (request.mode === 'navigate') {
    event.respondWith(networkFirst(request, SHELL_URL));
  } else if (HASHED_ASSET.test(url.pathname)) {
    event.respondWith(cacheFirst(request));
  } else {
    event.respondWith(networkFirst(request));
  }
});
