# AURA V3 — règles permanentes du projet

Application de productivité gamifiée (univers Solo Leveling / Dark Fantasy / RPG).
Roadmap et prompts de missions : document « AURA V3 — Master Roadmap ».
Bilan de référence des tests : `docs/TEST_BASELINE.md`.

## Stack et architecture

- React 18, TypeScript, Vite 6, Tailwind CSS 4, Framer Motion, Radix UI, Lucide, Recharts, date-fns, three 0.170 + @react-three/fiber 8.18 (3D de la boutique, P1-08c ; Drei écarté : 22 dépendances pour des fonctions déjà fournies par three).
- Persistance LocalStorage, clé `objectif2026-v2`, stockage versionné V3 (`src/app/storage/`).
- Toute mutation passe par `setStorage` (`storage/useLocalStorage.ts`) → `executeStorageMutation` (`storage/storageTransaction.ts`) : Web Locks, relecture disque, validation structure + invariants avant écriture, mise à jour React seulement après succès disque.
- Moteurs à préserver (aucune refonte sans défaut démontré) :
  - `utils/questContributionEngine.ts` — contributions par occurrence physique ;
  - `utils/kuhnMatching.ts` — allocation XP hybride Kuhn + Branch and Bound ;
  - `utils/questClaimEngine.ts` — persistance des allocations et réclamation ;
  - `utils/questValidation.ts`, `utils/xpClassifier.ts`, `utils/actionIdentity.ts`.
- Composants visuels : `components/system/*` (SystemPanel, Card, Button, Badge, Progress, Divider, Tooltip, Modal).

## Commandes

- `npm test` — tous les runners `test_*.mjs` (node:test). État de référence : 0 échec (437 tests au 2026-12-03 après F-02 ; détail dans `docs/TEST_BASELINE.md`). Tout échec est une régression : aucune mission ne se clôt avec `npm test` rouge.
- `npm run typecheck` — `tsc --noEmit`.
- `npm run build` — `vite build`.

## Règles métier validées (ne pas modifier sans accord explicite)

### Quêtes
- AURA propose, le joueur accepte explicitement. Aucune quête proposée ne devient active automatiquement.
- Statuts : `proposed`, `active`, `ready_to_claim`, `claimed`, `expired`, `declined`.
- `declined` (A3) : refus du joueur, uniquement depuis `proposed` ; aucune XP, aucun ÉA, aucun objet, aucun malus ; trace conservée ; jamais appliqué à une quête acceptée.
- Une proposition refusée n'est pas reproposée dans le même cycle de génération : jour local pour les quotidiennes ; semaine ISO locale pour les principales (A3-b : lundi 00:00:00 → dimanche 23:59:59, fuseau du joueur, arithmétique calendaire, jamais 168 h fixes).
- Quotidienne acceptée et inachevée : reportée au jour suivant avec le même id, la même progression, la même récompense, les mêmes critères et l'historique des contributions. Aucune duplication.
- Propositions quotidiennes non acceptées : expirent à minuit local, y compris au chargement suivant si l'app était fermée. Les quêtes principales n'expirent pas automatiquement.
- Le traitement calendaire ne dépend jamais uniquement d'un timer frontend.
- Difficulté adaptative (P2-01, validée le 2026-12-01) : `utils/questDifficulty.ts`, état `storage.questDifficulty` (champ optionnel du stockage V3, sans changement de version), évalué dans `runQuestCycle` après le calendrier et avant la génération. Niveaux E–B ; niveau initial = rang du chasseur plafonné à B ; fenêtre de 14 jours locaux, minimum 4 quêtes résolues ; ≥ 75 % → +1, 40–74,99 % → maintien, < 40 % → −1 ; au plus un changement tous les 7 jours calendaires, d'un niveau ; historique conservé. Succès = `ready_to_claim`/`claimed` (date `completedAtUtc`) ; échec = acceptée puis expirée, ou quotidienne toujours active après ≥ 3 reports (calcul seulement, aucun statut ni récompense modifié) ; propositions, refus et légendaires exclus. Le niveau fixe le rang ET l'effort des nouvelles propositions : quotidiennes groupées « N habitudes » / « N tâches » sans cible (E 1, D 2, C 3, B 4, bornées par ce qui reste), principales de 2 / 3 / 4 / 5 progressions ; le rang d'une proposition reflète l'effort réel. Une quête acceptée reste figée.
- Quêtes légendaires (P1-08f, validées le 2026-12-01) : `utils/legendaryQuests.ts`. Une quête par palier atteint (C, B, A, S, LEGEND), id stable `quest-legendary-<palier>`, type `main` + `legendaryTier`, rang B, sans échéance ; débloquée par le rang réel (XPEvents), jamais achetée ; hors limite A4 (ni comptée, ni bloquée). « Plus tard » (`declineQuest`) : reste `proposed`, `deferredUntilLocalDate` = jour local + 7, `deferrals` trace chaque report ; la règle A3 (refus terminal) reste inchangée pour toutes les autres quêtes. Récompenses : objet légendaire du catalogue de son palier (C Claymore de l'Ombre, B Aura du Monarque, A Assassin des Ombres, S Souverain de l'Aura, LEGEND Cadre du Monarque Doré) + ÉA 100 / 200 / 300 / 400 / 500 + bonus XP 150 / 300 / 500 / 800 / 1 200 ; objectifs : C 20 habitudes + 5 tâches, B 40 + 10, A 60 + 15 + 5 progressions, S 80 + 20 + 10 journaux, LEGEND 100 + 30 + 20 journaux + 10 sessions.

### XP et récompenses
- XP natif crédité immédiatement à l'action. XPEvents = source de vérité de l'XP.
- Réclamation : `bonusXP = max(0, totalAnnouncedXp - allocatedNativeXp)`. Une quête sans XP natif alloué reçoit toute sa récompense en bonus.
- Un XPEvent finance au plus une quête. Une quête réclamée est scellée : aucun recalcul ne modifie son historique.
- Calibration : `totalAnnouncedXp >= expectedNativeXp` (critères `xp_funded` uniquement, occurrences physiques distinctes) ; critères, récompense et snapshot figés à l'acceptation.
- Difficulté E (facile), D (normale), C (difficile), B (épique) ; jamais de modification rétroactive d'une quête acceptée.

### Occurrences, décochage (A1, A1-b, A1-c)
- Une occurrence ne génère qu'une récompense : habitude = 15 XP une fois par habitude et par date locale ; tâche = 25 XP une fois par tâche (tâches récurrentes : clé réservée `task:<id>:<date>`, non implémentées).
- Décocher annule l'état de validation et peut révoquer des contributions ; ne retire jamais d'XP. Recocher la même occurrence ne crédite rien.
- Identité d'occurrence stable (même actionId) ; sa date réelle = première validation. Une réactivation de contribution ne contourne jamais la fenêtre d'éligibilité : une occurrence antérieure à l'acceptation d'une quête ne compte jamais pour elle.
- Décocher une action ayant servi à une quête réclamée est permis ; la quête, ses contributions, ses allocations, ses XP et récompenses restent strictement inchangés ; avertissement affiché au joueur.
- Implémentation (P0-02) : `XPEvent.occurrenceKey` (`habit:<id>:<date locale>`, `task:<id>`), `findAwardedXpEvent` avec repli pour les anciens XPEvents, `lastActionId` conservé au décochage, réactivation des contributions révoquées, révocation limitée aux quêtes `active`/`ready_to_claim` avec libération de leurs allocations provisoires.

### Économie et cosmétiques
- Éclats d'Aura (ÉA) distincts de l'XP. Cosmétiques obtenus par quêtes et boutique, sans aucun avantage de gameplay.
- Inventaire cosmétique séparé de `AppSettings`. Aucun achat en argent réel.
- Registre des ÉA (P1-07) : `storage.auraLedger` (champ optionnel du stockage V3, sans changement de version). Tout mouvement d'ÉA passe par `appendAuraTransaction` (`utils/auraLedger.ts`) ; `auraShards` = somme du registre, jamais négatif, une récompense de quête créditée une fois. Données antérieures : écriture d'ouverture déterministe au chargement.
- Boutique (A5, P1-08a) : catalogue unique `COSMETIC_CATALOG` (`config/assets.ts`, 20 objets, 5 catégories) ; prix dérivé de la rareté (30 / 80 / 180 ÉA, légendaire exclusif aux quêtes) ; rang requis à l'achat : commun E, rare C, épique B ; légendaires sur 5 paliers distincts (C, B, A, S, LEGEND ; cadre doré = LEGEND), obtenus par accomplissement uniquement. Ressources 3D en GLB (`public/assets/cosmetics/`, détail et licences dans `docs/ASSETS_CATALOG.md`) : CC0 vérifiée modèle par modèle ou œuvres du projet générées par `scripts/generate-cosmetic-models.mjs` ; modèles externes compressés meshopt, `MeshoptDecoder` obligatoire au chargement.
- Aperçu 3D (P1-08c) : toujours via `components/cosmetics3d/CosmeticPreview` (three chargé à la demande dans le chunk `CosmeticViewer`, jamais importé statiquement ailleurs) ; secours 2D pendant le chargement, sans WebGL ou en cas d'échec ; modèles mis en cache avec compteur de références et libérés 30 s après la dernière vue. Un seul aperçu 3D à la fois par écran (les navigateurs limitent les contextes WebGL, environ 16) : les grilles d'objets restent en 2D. Achat et équipement via `utils/cosmeticShop.ts` : un achat par objet (écriture `shop:<id>`), objet équipé toujours possédé, objet retiré du catalogue toléré (visuel par défaut).
- Écran Boutique et Inventaire (P1-08d) : vue `shop` (`components/CosmeticShop.tsx`), données calculées par `utils/shopModel.ts` (testé), grille 2D (`CosmeticThumbnail`) et un seul aperçu 3D (objet sélectionné) ; achat confirmé par SystemModal (prix, solde avant et après) ; équiper et retirer depuis le détail. Les transactions écrivent sur disque, App ne passe que `setStorageState`. Refus SHOP_* / EQUIP_* traduits dans `utils/storageErrors.ts`.
- Profil et équipement (P1-08e) : `HunterProfilePanel` reçoit `buildEquippedProfileView` (`utils/shopModel.ts`) ; cadre équipé à la place de l'anneau de rang, aura autour de l'avatar, titre équipé à la place du titre de niveau, liste des 5 emplacements (« Par défaut » si vide ou objet retiré) et bouton vers la Boutique. Miniatures 2D uniquement : aucun WebGL sur le tableau de bord. Colonne de profil à partir de 1280 px sur le tableau de bord.
- Profil du chasseur (P1-09) : accessible depuis toutes les vues (bouton « Profil » de la barre mobile et de la barre latérale → SystemModal, mêmes props que la colonne). Nom modifiable sur place : `settings.playerName`, champ optionnel du stockage V3 sans changement de version ; `utils/hunterProfile.ts` (normalisation, 24 caractères max, défaut « Chasseur », refus PROFILE_NAME_* sans écriture).

### Statistiques, navigation, chargement (P2-02, P2-05, P3-01)
- Statistiques (P2-02) : calculées par `utils/statisticsModel.ts` (fonction pure, testée) depuis les données V3 uniquement (habitudes, tâches, XPEvents, quêtes réclamées). A6 : aucune pénalité affichée ; le badge `chasseur_penalites` n'est plus proposé comme défi mais reste affiché s'il est obtenu. Série = jours locaux consécutifs avec au moins une action validée ; le jour courant encore vide ne l'interrompt pas.
- Barre mobile (P2-05) : 6 boutons sans défilement (Accueil, Quêtes, Habitudes, Tâches, Profil, Plus) ; le panneau « Plus » regroupe Projets, Stats, Calendrier, Boutique, Réglages. Cibles tactiles ≥ 44 px, `aria-current` sur la vue active, Échap ferme le panneau.
- Calendrier (P2-03) : `utils/calendarModel.ts` (fonction pure, testée) lit les collections V3 et range chaque élément sur son jour local : habitudes faites (`HabitLog.date`, décochées ignorées), tâches avec échéance seulement (jour de l'échéance, plus jour local de `completedAt` s'il diffère), journal, quêtes quotidiennes (jour local de `acceptedAtUtc` puis un jour par report `rolloverCount`), sessions (jour local de `startTime`). Grille du lundi, arithmétique en jours calendaires. `CalendarView` et `DayDetailModal` reçoivent `data: CalendarInput`.
- Badges (P2-04, décisions du 2026-12-01) : conditions évaluées sur les données V3 par `evaluateBadgeConditions` (`utils/badgeUtils.ts`) ; `awardBadges` est appliqué dans la transaction de l'action déclencheuse (habitude, tâche, journal, création d'habitude, création d'objectif) et notifié après succès disque (file `BadgeNotification`). Un type possédé n'est jamais réattribué, badges V1 conservés tels quels, id `badge-<type>`. Aucun badge ne crédite d'XP. `chasseur_penalites` n'est plus attribué (A6) mais reste affiché s'il est possédé ; les types de domaine (`tech_beginner`…) sont hors périmètre, jamais attribués. Séries = plus longue série de jours locaux avec une action validée ; « jour parfait » = toutes les habitudes quotidiennes faites.
- Livraison (F-02) : `/sw.js` généré au build depuis `src/pwa/service-worker.js` (`scripts/aura-build.mjs`), cache `aura-<version>-<commit>` ; page en réseau d'abord, fichiers à empreinte en cache d'abord, anciens caches supprimés ; nouvelle version proposée au joueur (« Mettre à jour »), jamais imposée ; service worker absent en développement. Version affichée dans les Réglages. Déploiement : `docs/DEPLOIEMENT.md`.
- Chargement (P3-01) : vues secondaires (Boutique, Statistiques, Calendrier) et modales chargées par `React.lazy` dans `App.tsx` ; React, Framer Motion et Radix en chunks séparés (`vite.config.ts`).

### Divers
- Aucune pénalité d'inactivité.
- Quêtes réclamées archivées à `claimedAtUtc` + 30 × 24 h UTC ; quêtes expirées et refusées archivées de même à `expiredAtUtc` / `declinedAtUtc` + 30 × 24 h (A8) ; archives conservées sans purge ; allocations historiques indépendantes de l'archivage.
- Une quête `ready_to_claim` (quotidienne comprise) reste réclamable sans limite de temps (A9).
- Génération (A4) : 2 propositions quotidiennes par jour ; 1 quête principale proposée par projet actif ; au plus 2 quêtes principales actives (légendaires hors limite, P1-08f).
- Éclats d'Aura par rang de quête (A7) : E = 5, D = 10, C = 20, B = 40.
- Bonus d'XP par rang (au-delà de l'XP natif attendu) : E + 10, D + 20, C + 40, B + 80 — validé le 2026-11-28 (`BONUS_XP_BY_RANK`, `utils/questGenerator.ts`).
- Rangs du chasseur : E, D, C, B, A, S, LEGEND.

## Précautions sur les données

- Les données du joueur ne vivent que dans son navigateur : toute perte est définitive.
- Aucune migration destructive ; toute migration est testée (V1 → V2 → V3 existantes) et précédée d'un backup.
- Nouveau joueur (P2-05 point 8, décision du 2026-11-28) : `createInitialStorage` est vide, sans données d'exemple ; les anciens éléments d'exemple présents chez un joueur existant ne sont jamais retirés.
- Ne jamais transformer une erreur de validation en écran vide : préférer un mode dégradé et conserver les données (mission P0-05).
- Toute nouvelle règle dans `validateStorageInvariants` s'applique aussi au chargement : vérifier qu'aucune donnée existante ne peut la violer.
- Ne jamais avaler une erreur de mutation en silence.
- Ne jamais supprimer ni modifier un XPEvent existant.

## Méthode de travail

1. Lire les fichiers concernés avant de les modifier ; lire l'existant avant de proposer une architecture.
2. Ne pas dupliquer une fonction ou un composant existant.
3. Ne rien supprimer ni changer une règle métier sans justification et accord.
4. Ne jamais inventer un résultat de test ; rapporter la sortie réelle.
5. Une fonctionnalité qui nécessite une interface n'est terminée que raccordée et utilisable par le joueur.
6. Ne pas commencer une mission dont un prérequis n'est pas validé.
7. Pas d'audit général ni de refactoring esthétique dans une mission ; corriger seulement les défauts démontrés dans son périmètre.
8. Git : jamais de `git add .` aveugle ; vérifier le contenu indexé avant tout commit.

## Clôture d'une mission

Objectif atteint, critères d'acceptation remplis, `npm test` entièrement vert, `npm run typecheck` et `npm run build` verts, aucun défaut critique démontré ouvert.

Rapport : 1) ce qui a été fait ; 2) fichiers modifiés ; 3) tests ajoutés et sortie réelle ; 4) critères d'acceptation vérifiés un par un ; 5) risques résiduels constatés ; 6) points à arbitrer.
