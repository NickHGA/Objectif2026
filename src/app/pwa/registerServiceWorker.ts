/**
 * Enregistrement du service worker (F-02), en production seulement (appelé par main.tsx).
 *
 * - Premier passage : le service worker s'installe et prend la main sans rechargement.
 * - Nouvelle version déployée : elle s'installe puis attend. `onUpdateReady` reçoit une fonction
 *   `apply` ; l'interface propose « Mettre à jour » et n'appelle `apply` qu'à la demande du joueur.
 *   `apply` active la nouvelle version, puis la page se recharge une seule fois.
 * - La présence d'une mise à jour est revérifiée à chaque retour sur l'onglet.
 * Les données du joueur (localStorage) ne sont jamais touchées.
 */
export interface ServiceWorkerEnvironment {
  serviceWorker?: ServiceWorkerContainer;
  reload: () => void;
  onVisible: (listener: () => void) => void;
}

const browserEnvironment = (): ServiceWorkerEnvironment => ({
  serviceWorker: typeof navigator !== 'undefined' && 'serviceWorker' in navigator ? navigator.serviceWorker : undefined,
  reload: () => window.location.reload(),
  onVisible: listener => document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') listener();
  }),
});

export async function registerServiceWorker(
  onUpdateReady: (apply: () => void) => void,
  env: ServiceWorkerEnvironment = browserEnvironment(),
  scriptUrl = '/sw.js'
): Promise<ServiceWorkerRegistration | null> {
  const container = env.serviceWorker;
  if (!container) return null;

  let updateRequested = false;
  container.addEventListener('controllerchange', () => {
    // Le premier contrôle (installation initiale) ne recharge rien ; seule une mise à jour acceptée le fait.
    if (!updateRequested) return;
    updateRequested = false;
    env.reload();
  });

  const offer = (worker: ServiceWorker) => {
    onUpdateReady(() => {
      updateRequested = true;
      worker.postMessage('SKIP_WAITING');
    });
  };

  const registration = await container.register(scriptUrl);

  // Version déjà installée et en attente (onglet ouvert pendant un déploiement précédent)
  if (registration.waiting && container.controller) offer(registration.waiting);

  registration.addEventListener('updatefound', () => {
    const worker = registration.installing;
    if (!worker) return;
    worker.addEventListener('statechange', () => {
      // Sans contrôleur, c'est la toute première installation : rien à proposer.
      if (worker.state === 'installed' && container.controller) offer(worker);
    });
  });

  env.onVisible(() => { registration.update().catch(() => undefined); });
  return registration;
}
