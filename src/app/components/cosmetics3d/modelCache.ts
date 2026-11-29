/**
 * Cache des modèles 3D (P1-08c), indépendant de three : chargeur et libération injectés.
 *
 * - Un modèle n'est téléchargé et décodé qu'une fois, même si plusieurs vues l'affichent.
 * - Compteur de références : chaque vue l'acquiert puis le relâche au démontage.
 * - Quand plus personne ne l'utilise, il est libéré (géométries, matériaux, textures) après un délai
 *   de grâce : revenir sur le même objet juste après ne le recharge pas.
 * - Un échec de chargement n'est pas mis en cache : une nouvelle tentative recharge.
 */

export interface ModelCacheOptions<T> {
  load: (url: string) => Promise<T>;
  dispose: (model: T) => void;
  graceMs?: number;
  schedule?: (fn: () => void, ms: number) => unknown;
  cancel?: (handle: unknown) => void;
}

interface Entry<T> {
  promise: Promise<T>;
  model?: T;
  refs: number;
  timer?: unknown;
}

export const DEFAULT_GRACE_MS = 30_000;

export function createModelCache<T>(options: ModelCacheOptions<T>) {
  const graceMs = options.graceMs ?? DEFAULT_GRACE_MS;
  const schedule = options.schedule ?? ((fn, ms) => setTimeout(fn, ms));
  const cancel = options.cancel ?? (h => clearTimeout(h as ReturnType<typeof setTimeout>));
  const entries = new Map<string, Entry<T>>();

  function evict(url: string) {
    const entry = entries.get(url);
    if (!entry || entry.refs > 0) return;
    entries.delete(url);
    if (entry.model !== undefined) options.dispose(entry.model);
  }

  return {
    acquire(url: string): Promise<T> {
      let entry = entries.get(url);
      if (!entry) {
        const created: Entry<T> = { refs: 0, promise: Promise.resolve() as unknown as Promise<T> };
        created.promise = options.load(url).then(
          model => {
            created.model = model;
            // Relâché avant la fin du chargement : libération immédiate de ce qui vient d'arriver.
            if (entries.get(url) !== created) options.dispose(model);
            return model;
          },
          error => {
            if (entries.get(url) === created) entries.delete(url);
            throw error;
          }
        );
        entries.set(url, created);
        entry = created;
      }
      if (entry.timer !== undefined) {
        cancel(entry.timer);
        entry.timer = undefined;
      }
      entry.refs += 1;
      return entry.promise;
    },

    release(url: string): void {
      const entry = entries.get(url);
      if (!entry || entry.refs === 0) return;
      entry.refs -= 1;
      if (entry.refs > 0) return;
      if (entry.model === undefined) {
        entries.delete(url); // chargement en cours : le modèle sera libéré à son arrivée
        return;
      }
      entry.timer = schedule(() => evict(url), graceMs);
    },

    /** État du cache (diagnostic et tests). */
    stats(): { url: string; refs: number; loaded: boolean; pendingDisposal: boolean }[] {
      return [...entries.entries()].map(([url, e]) => ({
        url,
        refs: e.refs,
        loaded: e.model !== undefined,
        pendingDisposal: e.timer !== undefined,
      }));
    },
  };
}
