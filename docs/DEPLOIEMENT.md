# Déploiement d'AURA

Hébergeur : **Vercel**, projet relié au dépôt GitHub `NickHGA/Objectif2026`. Production : https://objectif2026.vercel.app

## Fonctionnement

- Chaque push sur `main` déclenche un build de production Vercel : `npm run build`, dossier publié `dist/`
  (fixés dans `vercel.json`). Les autres branches produisent des déploiements de prévisualisation.
- Aucune variable d'environnement à configurer. Vercel fournit `VERCEL_GIT_COMMIT_SHA`, lu au build pour afficher
  le commit déployé (`scripts/aura-build.mjs`).
- En-têtes de cache (`vercel.json`) : `/sw.js`, `/index.html` et `/manifest.json` jamais mis en cache ;
  fichiers à empreinte de `/assets/` immuables (un an).

## Service worker et mises à jour

Le build produit `/sw.js` depuis `src/pwa/service-worker.js`, avec un cache nommé `aura-<version>-<commit>` :

1. Le joueur charge la page : `index.html` vient du réseau (copie en cache seulement hors ligne).
2. Le navigateur détecte le nouveau `/sw.js`, l'installe ; il attend.
3. AURA affiche « Nouvelle version d'AURA disponible » ; « Mettre à jour » active la nouvelle version, supprime les
   caches des versions précédentes et recharge la page une fois.
4. Les données du joueur (`localStorage`) ne sont jamais touchées par le service worker.

Ne jamais réintroduire de cache à nom fixe ni de stratégie « cache d'abord » pour `index.html` : une version
déployée resterait servie indéfiniment, et ses fichiers supprimés donneraient une page blanche.

## Publier une version

1. Branche de travail, puis vérifications locales :
   ```bash
   npm test && npm run typecheck && npm run build
   ```
2. Monter la version dans `package.json` (et `package-lock.json`) : correctif `3.0.x`, évolution `3.x.0`.
3. Fusionner dans `main` et pousser :
   ```bash
   git checkout main && git merge --no-ff <branche> && git push origin main
   ```
4. Attendre la fin du build Vercel (tableau de bord Vercel, ou la page de production qui change).
5. **Vérifier la version déployée** (ci-dessous).
6. Étiqueter la version publiée :
   ```bash
   git tag -a v3.x.y -m "AURA v3.x.y" && git push origin v3.x.y
   ```

## Vérifier la version déployée

1. Ouvrir la production dans un navigateur où AURA était déjà utilisé.
2. Accepter « Mettre à jour » si l'invite apparaît.
3. **Réglages** → bas de la fenêtre : `AURA v<version> · commit <7 caractères>` doit correspondre à
   `git log -1 --format=%h origin/main`.
4. Les données existantes (habitudes, XP, quêtes, inventaire) sont intactes.
5. Contrôle automatique facultatif (Chromium avec `--remote-debugging-port=9333`) :
   `node scripts/f01-browser-check.mjs https://objectif2026.vercel.app/ <dossier> -`

## Revenir en arrière

Dans Vercel : **Deployments** → déploiement précédent → **Promote to Production** (instantané, sans rebuild).
Le stockage étant versionné et les migrations non destructives, une version antérieure relit les données récentes
tant que la version du stockage (V3) n'a pas changé ; ne jamais revenir sous une migration de stockage sans
vérifier la compatibilité.
