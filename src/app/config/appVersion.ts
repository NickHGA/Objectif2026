/**
 * Version de l'application (F-02), injectée au build : version de package.json, commit déployé, date.
 * Valeurs de repli si les constantes ne sont pas définies (exécution hors Vite).
 */
export const APP_VERSION: string = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '0.0.0';
export const APP_COMMIT: string = typeof __APP_COMMIT__ !== 'undefined' ? __APP_COMMIT__ : 'inconnu';
export const APP_BUILT_AT: string = typeof __APP_BUILT_AT__ !== 'undefined' ? __APP_BUILT_AT__ : '';

/** Libellé affiché dans les Réglages, ex. « AURA v3.0.0 · commit 9819452 · build du 03/12/2026 ». */
export function formatAppVersion(
  version: string = APP_VERSION,
  commit: string = APP_COMMIT,
  builtAt: string = APP_BUILT_AT
): string {
  const parts = [`AURA v${version}`, `commit ${commit}`];
  const built = builtAt ? new Date(builtAt) : null;
  if (built && !isNaN(built.getTime())) {
    parts.push(`build du ${built.toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric' })}`);
  }
  return parts.join(' · ');
}
