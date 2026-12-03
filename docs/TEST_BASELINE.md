# Bilan de référence des tests — AURA V3

## Référence actuelle (mission TEST-FIX, 2026-11-28)

`npm test` : **199 tests, 199 réussis, 0 échec, code de sortie 0** (TEST-FIX). Après P0-05 : **214 tests, 0 échec** (+ `test_p005_resilience.mjs`, 15 tests). Après P0-02 : **226 tests, 0 échec** (+ `test_p002_one_reward.mjs`, 12 tests ; test m3222 #13 réécrit car il codifiait l’ancienne règle K1). Après P1-01 : **240 tests, 0 échec** (+ `test_p101_lifecycle.mjs`, 14 tests). Après P1-02 : **253 tests, 0 échec** (+ `test_p102_calendar.mjs`, 13 tests). Après P1-03 : **259 tests, 0 échec** (+ `test_p103_claim_closure.mjs`, 6 tests). Après P1-04 : **273 tests, 0 échec** (+ `test_p104_generator.mjs`, 14 tests). Après P1-05 : **282 tests, 0 échec** (+ `test_p105_quest_board.mjs`, 9 tests). Après P1-06 : **293 tests, 0 échec** (+ `test_p106_focus_sessions.mjs`, 11 tests). Après P1-07 : **303 tests, 0 échec** (+ `test_p107_aura_ledger.mjs`, 10 tests). Après P1-08a : **317 tests, 0 échec** (+ `test_p108a_cosmetic_shop.mjs`, 14 tests). Après P1-08b : **325 tests, 0 échec** (+ `test_p108b_assets.mjs`, 7 tests ; + 1 test de grille de rangs dans `test_p108a_cosmetic_shop.mjs`). Après P1-08c : **334 tests, 0 échec** (+ `test_p108c_viewer.mjs`, 9 tests). Après P1-08d : **344 tests, 0 échec** (+ `test_p108d_shop_ui.mjs`, 10 tests). Après P1-08e : **352 tests, 0 échec** (+ `test_p108e_profile.mjs`, 8 tests). Après P1-09 : **359 tests, 0 échec** (+ `test_p109_hunter_profile.mjs`, 7 tests). Après P2-02 et P2-05 : **370 tests, 0 échec** (+ `test_p202_statistics.mjs`, 7 tests ; + `test_p205_ux.mjs`, 4 tests). Après P2-01 et P1-08f : **390 tests, 0 échec** (+ `test_p201_difficulty.mjs`, 11 tests ; + `test_p108f_legendary.mjs`, 9 tests). Après P2-03 : **398 tests, 0 échec** (+ `test_p203_calendar.mjs`, 8 tests). Après P2-04 : **410 tests, 0 échec** (+ `test_p204_badges.mjs`, 12 tests). Après F-01 (volet automatisé) : **420 tests, 0 échec** (+ `test_f01_campaign.mjs`, 10 tests). Après P2-05 points 6 et 8 : **421 tests, 0 échec** (+ `P2-05 #8` dans `test_p005_resilience.mjs` ; `P0-05 #14` vérifie désormais le stockage initial vide). Après F01-C1 à C3 : **422 tests, 0 échec** (+ `F01-C2` dans `test_p205_ux.mjs`). Après F-02 : **437 tests, 0 échec** (+ `test_f02_delivery.mjs`, 15 tests). `npx tsc --noEmit` exit 0, `npx vite build` OK.

Tout échec est désormais une régression.

| Fichier | Tests | Échecs |
| --- | --- | --- |
| test_blockers.mjs | 11 | 0 |
| test_blockers_m313.mjs | 9 | 0 |
| test_integration_m314.mjs | 5 | 0 |
| test_p003_local_dates.mjs | 10 | 0 |
| test_p004_mutation_errors.mjs | 10 | 0 |
| test_runner_m315.mjs | 10 | 0 |
| test_runner_m317.mjs | 18 | 0 |
| test_runner_m3221.mjs | 33 | 0 |
| test_runner_m3222.mjs | 24 | 0 |
| test_runner_m3223a.mjs | 49 | 0 |
| test_runner_m3223b1.mjs | 17 | 0 |
| test_testfix_kuhn_guard.mjs | 3 | 0 |

### Traitement des 12 échecs historiques

| # | Test | Traitement |
| --- | --- | --- |
| 1 | m315 #2 Échec d'écriture | Fixture `createBaseStorage()` passée en V3 : le scénario atteint enfin l'écriture testée ; les assertions « React non notifié, disque intact » sont désormais évaluées et passent |
| 2–4 | m315 #6–#8 Kuhn | Réécrits sur `executeKuhnAlgorithm` ; mêmes propriétés vérifiées |
| 5 | m317 #1 Validation stricte | **Option A** : garde d'entrée rétablie dans `executeKuhnAlgorithm` (`KUHN_INVALID_INPUT`) |
| 6 | m317 #2 Doublons de besoins | Garde rétablie : `KUHN_DUPLICATE_NEED_ID` (ex-`KUHN_DUPLICATE_SLOT_ID`) |
| 7 | m317 #3 Doublons d'événements | Garde rétablie : `KUHN_DUPLICATE_EVENT_ID` ; prouvée aussi sur le chemin de production (`test_testfix_kuhn_guard.mjs`) |
| 8–11 | m317 #4–#7 | Réécrits sur `executeKuhnAlgorithm` |
| 12 | m317 #14 Repli sur stockage initial | Attente `version === 3` au lieu de 2 |

Changement de code associé (option A) : `src/app/utils/kuhnMatching.ts`, fonction `validateKuhnInput` appelée en tête de `executeKuhnAlgorithm`, et accesseurs `getNeedId` / `getEventId` passés par `computeQuestXPAllocations`. L'algorithme de couplage lui-même n'est pas modifié.

Déplacement de propriété documenté : l'ancienne `executeKuhnMaxMatching` triait elle-même les événements ; `executeKuhnAlgorithm` travaille sur l'ordre reçu. L'ordre canonique est fixé par `getCandidateXPEvents` (timestamp puis id) et `buildQuestFundingNeeds`. L'invariance par permutation sur données réelles est vérifiée par `test_runner_m3223a.mjs` #15 ; les tests m315 #7 et m317 #6 vérifient le déterminisme pour un ordre canonique.

---

## Référence historique (mission P0-01)

Établi le 2026-11-28 sur la branche `feat/v3-baseline` (mission P0-01), avant toute modification du code applicatif.
Commande : `npm test` (Node 22.18.0, `node --test --test-concurrency=1 "test_*.mjs"`).

## Résultat global

| Mesure | Valeur |
| --- | --- |
| Tests | 176 |
| Réussis | 164 |
| Échecs | 12 |
| Code de sortie | 1 (les échecs ne sont pas masqués) |

| Fichier | Tests | Échecs |
| --- | --- | --- |
| test_blockers.mjs | 11 | 0 |
| test_blockers_m313.mjs | 9 | 0 |
| test_integration_m314.mjs | 5 | 0 |
| test_runner_m315.mjs | 10 | 4 |
| test_runner_m317.mjs | 18 | 8 |
| test_runner_m3221.mjs | 33 | 0 |
| test_runner_m3222.mjs | 24 | 0 |
| test_runner_m3223a.mjs | 49 | 0 |
| test_runner_m3223b1.mjs | 17 | 0 |

`npx tsc --noEmit` : exit 0. `npx vite build` : succès (bundle JS 502 kB, 147 kB gzip).

## Détail des 12 échecs

Classement :
- **Obsolète** : le test vise une API ou une version de stockage qui n'existe plus ; le comportement réel n'est pas en cause.
- **Régression potentielle** : le test vérifie une garantie que le code actuel ne fournit plus, ou dont le maintien n'est pas démontré.

| # | Fichier : test | Erreur constatée | Cause | Classement |
| --- | --- | --- | --- | --- |
| 1 | m315 #2 « Échec d'écriture ne notifie JAMAIS React et propage l'erreur » | attendu `/QuotaExceededError/`, reçu `CRITICAL_STORAGE_ERROR: Données corrompues mais impossibles à mettre en quarantaine` | La fixture `createBaseStorage()` est en `version: 2`. Le stockage V3 la traite comme invalide, tente une migration et une quarantaine, qui échouent car toute écriture est simulée en échec. Les assertions suivantes (React non notifié, disque intact) ne sont pas évaluées | Obsolète (fixture V2) ; garantie « pas de notification React, disque intact » **non vérifiée** dans ce fichier — couverte par m317 #11, qui passe |
| 2 | m315 #6 « Cas classique où le glouton échoue mais Kuhn trouve le maximum » | `executeKuhnMaxMatching is not a function` | API renommée : le module exporte `executeKuhnAlgorithm({ needs, events, isCompatible })` à la place de `executeKuhnMaxMatching({ slots, events, isCompatible })` | Obsolète (API renommée) |
| 3 | m315 #7 « Déterminisme absolu après permutation » | idem | idem | Obsolète (API renommée) |
| 4 | m315 #8 « Cas sans solution complète (isFullySatisfied = false) » | idem | idem | Obsolète (API renommée) |
| 5 | m317 #1 « Validation stricte des entrées et rejet des structures invalides » | idem | `executeKuhnAlgorithm` ne valide pas ses entrées : aucune erreur `KUHN_INVALID_INPUT` n'existe dans `src/` | **Régression potentielle** : validation défensive disparue |
| 6 | m317 #2 « Rejet explicite des slot.slotId dupliqués » | idem | Aucun contrôle de doublon dans `executeKuhnAlgorithm` | **Régression potentielle** |
| 7 | m317 #3 « Rejet explicite des event.id dupliqués » | idem | idem | **Régression potentielle** |
| 8 | m317 #4 « Entrées vides » | idem | API renommée ; `executeKuhnAlgorithm` gère les entrées vides (retour `maxMatchCount: 0`) | Obsolète (API renommée) |
| 9 | m317 #5 « Injectivité, non-double-attribution » | idem | API renommée | Obsolète ; propriété à confirmer sur la nouvelle API |
| 10 | m317 #6 « Déterminisme face à plusieurs solutions maximales » | idem | API renommée | Obsolète ; propriété à confirmer sur la nouvelle API |
| 11 | m317 #7 « Glouton échoue, Kuhn trouve le maximum » | idem | API renommée | Obsolète (API renommée) |
| 12 | m317 #14 « Backup et Storage corrompus -> repli sur createInitialStorage » | `3 !== 2` | Le test attend `fallback.version === 2` ; le stockage initial est désormais en version 3 | Obsolète (version de stockage) |

## Synthèse

- 9 échecs obsolètes, dont 7 dus au renommage `executeKuhnMaxMatching` → `executeKuhnAlgorithm`.
- 3 régressions potentielles (#5, #6, #7) : la validation des entrées et le rejet des doublons du couplage de Kuhn ne sont plus assurés par la fonction elle-même. Les doublons d'événements sont peut-être filtrés en amont (`getCandidateXPEvents`), ce qui reste à démontrer.
- `test_runner_m3223a.mjs` appelle déjà `executeKuhnAlgorithm` ; ses 49 tests passent.

## Suite proposée (hors P0-01)

Adapter les 10 tests Kuhn à `executeKuhnAlgorithm` sans affaiblir ce qu'ils vérifient, mettre les fixtures #1 et #12 en V3, et décider si la validation d'entrée de #5 à #7 doit être rétablie. Tant que ce n'est pas fait, `npm test` sort en échec avec exactement ces 12 tests : tout autre échec est une régression nouvelle.
