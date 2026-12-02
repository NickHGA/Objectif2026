# F-01 — Campagne de validation finale (volet automatisé)

Date : 2026-12-02. Base : `main` @ 21f0757. Runner : `test_f01_campaign.mjs` (inclus dans `npm test`).
Aucune fonctionnalité ajoutée, aucun fichier de `src/` modifié.

Méthode : l'application est pilotée par ses vrais chemins (transactions `executeStorageMutation`,
relecture disque, Web Locks simulés, `localStorage` simulé avec quota pilotable). Les actions du joueur
reproduisent les gestionnaires de `App.tsx` (apply* → `tryPersistQuestAllocations` → `awardBadges`) et le
cycle de `useQuestCalendar` (`runQuestCycle` dans une transaction). Horloge simulée (`Date`), fuseau
Europe/Paris forcé : les jours locaux et minuits sont ceux d'un joueur en France, quelle que soit la machine.

## Matrice

| # | Scénario | Résultat réel |
|---|----------|---------------|
| 1 | Joueur complet, stockage vierge, 40 jours (2026-03-16 → 04-24, passage à l'heure d'été le 29/03) : habitudes, tâches, projet ; propositions ; accepter, refuser ; progresser ; report d'une quotidienne ; expiration ; réclamer ; ÉA ; acheter ; équiper ; archivage à J+30 ; invariants après chaque écriture | **Vert.** 206 vérifications d'invariants (stockage, registre ÉA, inventaire, solde = registre ≥ 0, XPEvents jamais modifiés). 72 acceptées, 13 refusées, 5 reports (même id, même récompense, `rolloverCount` +1), 3 expirations à minuit local, 71 réclamations dont 6 principales et la légendaire C, double réclamation refusée (`QUEST_ALREADY_CLAIMED`), 13 achats et équipements, archivage complet 31 j après la fin, 0 échec d'allocation (R9), aucune erreur console inattendue. Fin : 7 180 XP, rang B, difficulté B, solde 70 ÉA |
| 2a | Migration V1 (clé `objectif2026`, reconstitué) → V3 au chargement | **Vert.** Compteurs identiques (habitudes, logs, journal, badges, objectifs, XPEvents), dump V1 intact, sauvegarde écrite, cycle et action ensuite |
| 2b | Migration V2 → V3 au chargement | **Vert.** Compteurs identiques (dont tâches, projets, sessions), XPEvents identiques à l'octet, données utilisables |
| 2c | V3 antérieur à P1-07 (sans registre ÉA ni difficulté) → courant | **Vert.** Compteurs identiques, solde conservé par l'écriture d'ouverture, difficulté initialisée à la première écriture |
| 3a | Quota plein | **Vert.** Écriture refusée avec erreur explicite, disque inchangé, état React non mis à jour, rechargement lisible, reprise après libération |
| 3b | Deux onglets | **Vert.** Écritures concurrentes sérialisées sans perte ; même habitude cochée dans les deux onglets : un seul crédit ; valeur invalide d'un autre onglet ignorée |
| 3c | Horloge reculée de 2 jours | **Vert.** Aucune quête dupliquée, aucune expirée ressuscitée, report ni annulé ni recompté, reprise normale |
| 3d | DST (29/03 et 25/10/2026) | **Vert.** Minuit local exact (23 h et 25 h), rien ne bouge à 23:59, report et expiration à 00:01, habitude datée du nouveau jour |
| 3e | Décochage après réclamation | **Vert.** Quête réclamée et allocations identiques à l'octet, XP et ÉA inchangés, recochage sans crédit |
| 3f | Catalogue modifié (objet possédé et équipé retiré) | **Vert.** Chargement normal, profil affiche « Par défaut », achat/équipement d'un autre objet possible, objet inconnu refusé (`SHOP_UNKNOWN_ITEM`, `EQUIP_UNKNOWN_ITEM`) |
| 4 | Manuel : Chrome, Firefox, Safari iOS, Chrome Android ; 360 / 768 / 1440 px ; console | **À fournir** (volet Antigravity) |
| 5 | Non-régression : `npm test`, `tsc --noEmit`, `vite build` | **Vert.** `npm test` 420/420 (410 + 10 F-01), `tsc --noEmit` sans erreur, `vite build` réussi |

## Limites constatées

- Les dumps V1, V2 et V3 sont **reconstitués** (aucun dump réel disponible dans le dépôt) d'après les formats lus par `migrateV1ToV2` et `migrateV2ToV3`.
- Le scénario 1 part d'un stockage V3 vide : le premier lancement réel passe par `createInitialStorage`, qui contient encore des données de démonstration (P2-05 point 8, non fait).
- Deux onglets : simulés avec un `localStorage` et un verrou partagés ; le comportement réel des Web Locks entre onglets relève du volet manuel.
- Aucun défaut applicatif trouvé : aucune mission corrective ouverte.
