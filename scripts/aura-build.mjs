/**
 * F-02 : informations de version injectées au build et service worker versionné.
 * Utilisé par vite.config.ts ; testé par test_f02_delivery.mjs.
 */
import { readFileSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const SW_TEMPLATE_PATH = path.join(ROOT, 'src', 'pwa', 'service-worker.js');
export const SW_VERSION_PLACEHOLDER = '__AURA_CACHE_VERSION__';

function gitShortCommit() {
  try {
    return execSync('git rev-parse --short=7 HEAD', { cwd: ROOT, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
  } catch {
    return '';
  }
}

/**
 * Version (package.json), commit (Vercel : VERCEL_GIT_COMMIT_SHA ; sinon git local) et date du build.
 * `env` et `now` sont injectables pour les tests.
 */
export function resolveBuildInfo(env = process.env, now = new Date()) {
  const pkg = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  const commit = (env.VERCEL_GIT_COMMIT_SHA || '').slice(0, 7) || gitShortCommit() || 'inconnu';
  return { version: pkg.version, commit, builtAt: now.toISOString() };
}

/** Source du service worker pour une version donnée (aucun marqueur ne doit rester). */
export function renderServiceWorker(info, template = readFileSync(SW_TEMPLATE_PATH, 'utf8')) {
  if (!template.includes(SW_VERSION_PLACEHOLDER)) {
    throw new Error(`Modèle de service worker sans marqueur ${SW_VERSION_PLACEHOLDER}`);
  }
  const cacheVersion = `${info.version}-${info.commit}`.replace(/[^A-Za-z0-9._-]/g, '_');
  return template.split(SW_VERSION_PLACEHOLDER).join(cacheVersion);
}

/** Plugin Vite : publie /sw.js au build seulement (en développement, aucun service worker). */
export function auraServiceWorker(info) {
  return {
    name: 'aura-service-worker',
    apply: 'build',
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'sw.js', source: renderServiceWorker(info) });
    },
  };
}
