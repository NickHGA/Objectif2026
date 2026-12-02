# F-01 — Campagne de validation finale (volet automatisé)

Date : 2026-12-02. Base : `main` @ 21f0757. Runner : `test_f01_campaign.mjs` (inclus dans `npm test`).
Aucune fonctionnalité ajoutée. Seule modification de `src/` : P2-05 points 6 et 8 (prérequis de F-01), voir plus bas.

Méthode : l'application est pilotée par ses vrais chemins (transactions `executeStorageMutation`,
relecture disque, Web Locks simulés, `localStorage` simulé avec quota pilotable). Les actions du joueur
reproduisent les gestionnaires de `App.tsx` (apply* → `tryPersistQuestAllocations` → `awardBadges`) et le
cycle de `useQuestCalendar` (`runQuestCycle` dans une transaction). Horloge simulée (`Date`), fuseau
Europe/Paris forcé : les jours locaux et minuits sont ceux d'un joueur en France, quelle que soit la machine.

## Matrice

| # | Scénario | Résultat réel |
|---|----------|---------------|
| 1 | Joueur complet, premier lancement réel (stockage vide), 40 jours (2026-03-16 → 04-24, passage à l'heure d'été le 29/03) : habitudes, tâches, projet ; propositions ; accepter, refuser ; progresser ; report d'une quotidienne ; expiration ; réclamer ; ÉA ; acheter ; équiper ; archivage à J+30 ; invariants après chaque écriture | **Vert.** 206 vérifications d'invariants (stockage, registre ÉA, inventaire, solde = registre ≥ 0, XPEvents jamais modifiés). 72 acceptées, 13 refusées, 5 reports (même id, même récompense, `rolloverCount` +1), 3 expirations à minuit local, 71 réclamations dont 6 principales et la légendaire C, double réclamation refusée (`QUEST_ALREADY_CLAIMED`), 13 achats et équipements, archivage complet 31 j après la fin, 0 échec d'allocation (R9), aucune erreur console inattendue. ÉA gagnés = somme des récompenses réclamées, dépenses = prix des achats, 9 badges obtenus en jouant. Fin : 7 180 XP, rang B, difficulté B, solde 70 ÉA |
| 2a | Migration V1 (clé `objectif2026`, reconstitué) → V3 au chargement | **Vert.** Compteurs identiques (habitudes, logs, journal, badges, objectifs, XPEvents), dump V1 intact, sauvegarde écrite, cycle et action ensuite |
| 2b | Migration V2 → V3 au chargement | **Vert.** Compteurs identiques (dont tâches, projets, sessions), XPEvents identiques à l'octet, données utilisables |
| 2c | V3 antérieur à P1-07 (sans registre ÉA ni difficulté) → courant | **Vert.** Compteurs identiques, solde conservé par l'écriture d'ouverture, difficulté initialisée à la première écriture |
| 3a | Quota plein | **Vert.** Écriture refusée avec erreur explicite, disque inchangé, état React non mis à jour, rechargement lisible, reprise après libération |
| 3b | Deux onglets | **Vert.** Écritures concurrentes sérialisées sans perte ; même habitude cochée dans les deux onglets : un seul crédit ; valeur invalide d'un autre onglet ignorée |
| 3c | Horloge reculée de 2 jours | **Vert.** Aucune quête dupliquée, aucune expirée ressuscitée, report ni annulé ni recompté, reprise normale |
| 3d | DST (29/03 et 25/10/2026) | **Vert.** Minuit local exact (23 h et 25 h), rien ne bouge à 23:59, report et expiration à 00:01, habitude datée du nouveau jour |
| 3e | Décochage après réclamation | **Vert.** Quête réclamée et allocations identiques à l'octet, XP et ÉA inchangés, recochage sans crédit |
| 3f | Catalogue modifié (objet possédé et équipé retiré) | **Vert.** Chargement normal, profil affiche « Par défaut », achat/équipement d'un autre objet possible, objet inconnu refusé (`SHOP_UNKNOWN_ITEM`, `EQUIP_UNKNOWN_ITEM`) |
| 4a | Edge 158 (Chromium) headless, build de production (`vite preview`), nouveau joueur ; 10 vues × 360 / 768 / 1440 px ; console ; débordement horizontal (`scripts/f01-browser-check.mjs`) | **Vert après correction de F01-C1 à C4.** Premier passage rouge : 3 défauts (tableau ci-dessous). Après correction : toutes les vues atteintes aux 3 largeurs, aucun débordement horizontal (`scrollWidth` ≤ largeur partout), aucun texte tronqué ni champ écrasé, aucune erreur ni avertissement console hors icônes (F-02), `lang="fr"`. Le script contourne le service worker (F01-S1). Captures après correction : `docs/f01/accueil-{360,768,1440}.png`, `accueil-{360,768}-panneaux.png` |
| 4b | Firefox, Safari iOS, Chrome Android ; appareils réels | **Non couvert** : aucun de ces navigateurs sur la machine de test ; reste à faire à la main |
| 5 | Non-régression : `npm test`, `tsc --noEmit`, `vite build` | **Vert.** `npm test` 422/422 (410 + 10 F-01 + 1 P2-05 + 1 F01-C2), `tsc --noEmit` sans erreur, `vite build` réussi |

## Défauts trouvés et missions correctives

| Id | Défaut | Preuve | Correction (validée par le propriétaire le 2026-12-03) |
|----|--------|--------|---------------------|
| F01-C1 | Accueil : la rangée « 0 XP · Historique · Paramètres » (`Dashboard.tsx:296`) ne passe pas à la ligne. À 360 px elle dépasse de 25 px (le navigateur mobile dézoome, la barre du bas s'étire) ; à 768 px elle dépasse de 86 px (défilement horizontal réel, `scrollWidth` 854). Contraire au critère J5 « 360 px sans scroll horizontal » | `scripts/f01-browser-check.mjs`, captures `docs/f01/` | **Corrigé** : `flex-wrap` + `min-w-0` sur la rangée et l'en-tête ; revérifié dans Edge : `scrollWidth` 360 / 768 / 1440 conforme |
| F01-C2 | Barre latérale (bureau, `DashboardSidebar.tsx:50`) et carte de l'Accueil (`Dashboard.tsx:369`) appellent encore les habitudes « Quêtes du Jour », alors que la barre mobile dit « Habitudes ». Point relevé pour P2-05 dans la roadmap | capture 1440 px de la vue Habitudes | **Corrigé** : « Habitudes » (barre latérale), « Habitudes du jour » (carte) ; test `F01-C2` dans `test_p205_ux.mjs` |
| F01-C3 | Avertissement console à chaque ouverture du Profil : `Missing Description or aria-describedby for DialogContent` (Radix) ; `SystemModal` ne rend `Description` que si la prop est fournie | console Edge, 3 largeurs | **Corrigé** : `SystemModal` passe `aria-describedby={undefined}` sans description ; revérifié : 0 avertissement |
| F01-C4 | Défauts mineurs observés après C1 à C3, puis détectés automatiquement (textes tronqués par ellipse, champs < 80 px) : à 768 px champ « Sujet » de la session de focus écrasé ; libellés des tuiles de statistiques tronqués ; **titres de panneaux écrasés jusqu'à 0 px** quand l'en-tête a des actions (« Missions Actives » invisible à 360 px, `SystemPanel` partagé par toute l'app) ; section « Quêtes quotidiennes » de l'Accueil désignant les habitudes | détecteur ajouté à `scripts/f01-browser-check.mjs`, captures `docs/f01/accueil-*-panneaux.png` | **Corrigé** : formulaire de focus en `flex-wrap` ; tuiles en 2 colonnes jusqu'à `lg`, libellés sur 2 lignes ; en-tête de `SystemPanel` en `flex-wrap` (titre ≥ 10 rem, actions dessous si besoin, plus d'ellipse) ; section renommée « Habitudes du jour ». Revérifié : 0 texte tronqué, 0 champ écrasé sur les 30 combinaisons |
| F01-S1 | **Service worker** (`public/sw.js`, cache-first, `CACHE_NAME` figé) : après une reconstruction, l'ancien `index.html` en cache référence des fichiers JS supprimés → **page blanche** (constaté en local sur `vite preview`, qui renvoie `index.html` pour les fichiers absents). En production il ne s'installe pas aujourd'hui (`icon-192.png` en 404 fait échouer `cache.addAll`) : aucun joueur touché | diagnostic CDP : `#root` vide en navigation normale, rendu correct en contournant le service worker | **Ouvert, rattaché à F-02 étape 1.** Contrainte d'ordre : corriger le service worker (versionné, network-first pour `index.html`, nettoyage) **avant ou avec** l'ajout des icônes (F-02 étape 2), sinon chaque déploiement figera ou blanchira l'app chez les joueurs |
| — | `favicon.ico` 404 et `icon-192.png` du manifeste absent | console Edge | Déjà au périmètre de F-02 (icônes réelles) |

## Prérequis P2-05 réglés pendant F-01

- Point 6 : `index.html` en `lang="fr"` (vérifié dans le navigateur).
- Point 8 (décision du 2026-11-28) : `createInitialStorage` ne contient plus aucune donnée d'exemple ; un nouveau joueur démarre vide. Les éléments d'exemple déjà présents chez un joueur existant ne sont jamais retirés (test `P2-05 #8`). `P0-05 #14` vérifiait les dates de ces exemples : remplacé par la vérification du stockage vide.

## Doublon Antigravity

`test_f01_player_journey.mjs` (non commité, copie de travail Antigravity) couvrait le même point 1. Ses deux vérifications absentes ici (ÉA gagnés = récompenses réclamées ; badges obtenus en jouant) ont été reprises dans `F-01 #1` ; le fichier a été retiré de la copie de travail (copie de sauvegarde conservée hors dépôt).

## Limites constatées

- Les dumps V1, V2 et V3 sont **reconstitués** (aucun dump réel disponible dans le dépôt) d'après les formats lus par `migrateV1ToV2` et `migrateV2ToV3`.
- Deux onglets : simulés avec un `localStorage` et un verrou partagés ; le comportement réel des Web Locks entre onglets relève du volet manuel.
- Volet navigateur : Edge headless seulement (moteur de Chrome) ; Firefox, WebKit (Safari iOS) et appareils tactiles réels non testés.
