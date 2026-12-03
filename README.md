# AURA — Objectif 2026

Application de discipline gamifiée (univers chasseur / RPG) : habitudes, tâches, projets et journal font
progresser un chasseur du rang E au rang LEGEND. AURA propose des quêtes, le joueur choisit lesquelles accepter,
les réclame une fois terminées et gagne de l'XP et des Éclats d'Aura (ÉA) à dépenser en cosmétiques.

En ligne : https://objectif2026.vercel.app — installable comme application (PWA), fonctionne hors ligne.

- Guide du joueur et sauvegarde des données : [docs/GUIDE_JOUEUR.md](docs/GUIDE_JOUEUR.md)
- Déploiement, vérification d'une version, publication : [docs/DEPLOIEMENT.md](docs/DEPLOIEMENT.md)
- Règles métier complètes et règles de travail : [CLAUDE.md](CLAUDE.md)

## Installation

Prérequis : Node.js 20 ou plus récent (testé avec Node 22) et npm.

```bash
git clone https://github.com/NickHGA/Objectif2026.git
cd Objectif2026
npm install
npm run dev        # http://localhost:5173
```

Aucune variable d'environnement n'est nécessaire. Aucune donnée ne quitte le navigateur : il n'y a pas de serveur
d'application, tout est stocké dans le `localStorage` du joueur.

## Scripts

| Commande | Rôle |
|----------|------|
| `npm run dev` | Serveur de développement Vite (sans service worker) |
| `npm test` | Tous les runners `test_*.mjs` (node:test) ; référence : 0 échec, détail dans [docs/TEST_BASELINE.md](docs/TEST_BASELINE.md) |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run build` | Build de production dans `dist/`, avec `/sw.js` versionné |
| `npx vite preview` | Sert `dist/` en local |
| `node scripts/generate-icons.mjs` | Régénère les icônes PNG depuis `public/icon.svg` (voir l'en-tête du script) |
| `node scripts/generate-cosmetic-models.mjs` | Régénère les modèles 3D des cosmétiques du projet |
| `node scripts/f01-browser-check.mjs <url> <dossier> -` | Parcours navigateur (10 vues × 360 / 768 / 1440 px, console, débordements) |

Une mission n'est close qu'avec `npm test`, `npm run typecheck` et `npm run build` verts.

## Architecture

React 18, TypeScript, Vite 6, Tailwind CSS 4, Framer Motion, Radix UI, Recharts, three (aperçu 3D chargé à la demande).

```
src/
  main.tsx                     point d'entrée ; enregistre le service worker en production
  pwa/service-worker.js        modèle du service worker (version injectée au build)
  app/
    App.tsx                    vues, gestionnaires d'actions
    storage/                   stockage versionné V3 : chargement, migrations V1→V2→V3, transactions, sauvegarde
    utils/                     moteurs purs et testés (quêtes, XP, réclamation, calendrier, boutique, statistiques…)
    components/                vues et composants ; components/system/* = composants visuels communs
    config/                    catalogue cosmétique, version de l'application
    pwa/                       enregistrement du service worker et invite de mise à jour
scripts/                       build (aura-build.mjs), génération d'icônes et de modèles, contrôles
test_*.mjs                     tests node:test (moteurs, transactions, rendu serveur, scénarios F-01, livraison F-02)
```

Points clés :

- **Données** : `localStorage`, clé `objectif2026-v2`, document versionné V3. Toute écriture passe par
  `executeStorageMutation` (verrou Web Locks, relecture du disque, validation de structure et d'invariants
  avant écriture). Une donnée invalide n'efface jamais rien : mode dégradé en lecture seule, copies en quarantaine.
- **XP** : les `XPEvents` sont la source de vérité ; ils ne sont jamais modifiés ni supprimés.
- **Quêtes** : générées par `utils/questGenerator.ts`, cycle de vie dans `utils/questLifecycle.ts`, allocation
  de l'XP et réclamation dans `utils/kuhnMatching.ts` et `utils/questClaimEngine.ts`.
- **Service worker** : un cache par version ; page en réseau d'abord (un déploiement est visible au chargement
  suivant) ; fichiers à empreinte en cache d'abord ; une nouvelle version est proposée au joueur
  (« Mettre à jour »), jamais imposée.

## Règles métier (résumé)

Le détail, qui fait foi, est dans [CLAUDE.md](CLAUDE.md).

- AURA propose, le joueur accepte : aucune quête ne devient active seule. Refuser est sans pénalité.
- 2 propositions quotidiennes par jour, expirant à minuit local ; 1 quête principale par projet actif,
  au plus 2 principales en cours. Une quotidienne acceptée et inachevée est reportée au lendemain.
- Habitude : 15 XP une fois par jour ; tâche : 25 XP une fois ; journal : 20 XP. Décocher ne retire jamais d'XP.
- Réclamer une quête verse le bonus `récompense annoncée − XP natif déjà alloué` et des ÉA (E 5, D 10, C 20, B 40).
- Difficulté adaptative E → B selon le taux de réussite sur 14 jours.
- Quêtes légendaires débloquées aux rangs C, B, A, S et LEGEND, récompensées par un objet légendaire.
- Boutique : 20 cosmétiques sans effet sur le jeu ; achat en ÉA uniquement, jamais d'argent réel.
- Aucune pénalité d'inactivité.

## Contribution

Ouvrir une issue ou une pull request. Avant toute modification d'une règle métier ou d'une migration de données,
lire [CLAUDE.md](CLAUDE.md) : les données des joueurs ne vivent que dans leur navigateur, toute perte est définitive.
