# F-02 — Livraison et documentation (2026-12-03)

## Contrôle de mise à jour d'une ancienne installation (Edge headless)

Scripts : `scripts/f02-static-server.mjs` (serveur statique type Vercel : vraies 404, `no-cache` sur `sw.js` /
`index.html` / `manifest.json`, version servie changeable à chaud) et `scripts/f02-update-check.mjs`.
Trois builds servis à la même adresse : `old` = `main` @ 9819452 (ancien service worker `obj2026-v1`),
`new1` = commit 6352139, `new2` = même code avec `VERCEL_GIT_COMMIT_SHA=bbbbbbb…` (simule le déploiement suivant).
Le service worker n'est **pas** contourné. Joueur existant : 1 habitude, 1 journal d'habitude, 1 tâche,
1 XPEvent (15 XP), nom « Testeur F02 ».

| Étape | Résultat réel |
|-------|---------------|
| A. Ancienne version | page rendue ; ancien service worker non installé (`icon-192.png` en 404 faisait échouer `addAll`), cache `obj2026-v1` présent |
| B. Déploiement de la nouvelle version, navigation normale | page rendue, `sw.js` 3.0.0-6352139 actif, caches = `aura-3.0.0-6352139` seul (`obj2026-v1` supprimé) ; données joueur identiques à A ; Réglages : « AURA v3.0.0 · commit 6352139 · build du 03/12/2026 » ; 0 erreur |
| B. Hors ligne | page rendue depuis le cache |
| C. Déploiement suivant | invite « Nouvelle version d'AURA disponible » affichée, nouvelle version en attente (pas imposée) |
| C. Clic « Mettre à jour » | nouvelle version active, cache `aura-3.0.0-bbbbbbb` seul, invite disparue ; données identiques à A ; Réglages : « commit bbbbbbb » ; 0 erreur |

Captures : `docs/f02/mise-a-jour-invite.png`, `docs/f02/mise-a-jour-apres.png`.
Parcours `scripts/f01-browser-check.mjs` sur le build `new1` (service worker actif) : 30 vues (10 × 360 / 768 / 1440 px),
aucun débordement horizontal, aucun champ écrasé, aucun texte tronqué, aucune erreur console.

## Reste à faire après fusion

- Vérifier la production (`docs/DEPLOIEMENT.md`, « Vérifier la version déployée ») : commit affiché = `origin/main`.
- Tests manuels F-01 sur Firefox, Safari iOS, Chrome Android (navigateurs absents de la machine de développement),
  y compris l'installation PWA et l'icône masquable sur Android.
