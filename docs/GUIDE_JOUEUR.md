# Guide du joueur AURA

AURA transforme ta discipline quotidienne en progression de chasseur. Tu commences au rang E ; chaque habitude
tenue, chaque tâche accomplie et chaque quête réclamée te rapproche du rang LEGEND.

## Démarrer

1. Ouvre https://objectif2026.vercel.app. Un nouveau joueur démarre vide : chaque écran indique quoi faire.
2. Crée tes **habitudes** (ce que tu veux tenir chaque jour) dans « Habitudes ».
3. Ajoute tes **tâches** (actions ponctuelles) dans « Tâches », et tes **projets** au long cours dans « Projets ».
4. Choisis ton nom de chasseur dans le **Profil**.

**Installer l'application** (facultatif) : dans Chrome ou Edge, menu ⋮ → « Installer AURA » ; sur iPhone, Safari →
Partager → « Sur l'écran d'accueil ». AURA s'ouvre alors comme une application et reste utilisable hors ligne.

## Gagner de l'XP

| Action | XP |
|--------|----|
| Valider une habitude (une fois par jour et par habitude) | 15 |
| Accomplir une tâche | 25 |
| Écrire le journal du jour | 20 |
| Réclamer une quête | bonus selon la quête |

Décocher une action par erreur ne te retire jamais d'XP ; la recocher ne te la redonne pas une seconde fois.

## Les quêtes

- Chaque jour, AURA te **propose** 2 quêtes quotidiennes, et une quête principale par projet actif.
  Rien n'est imposé : **accepte** celles qui te conviennent, **refuse** les autres, sans aucune pénalité.
- Une proposition non acceptée disparaît à minuit. Une quotidienne acceptée mais pas terminée est
  **reportée** au lendemain, avec ta progression.
- Quand une quête est terminée, elle passe « à réclamer ». **Réclame-la** dans le Tableau des Quêtes pour recevoir
  son bonus d'XP et ses Éclats d'Aura (ÉA). Elle reste réclamable sans limite de temps.
- La difficulté des propositions s'adapte à ta réussite des 14 derniers jours (rangs E, D, C, B).
- En montant de rang (C, B, A, S, LEGEND), tu débloques des **quêtes légendaires**. « Plus tard » les met de côté
  7 jours ; elles récompensent un objet légendaire.

## Boutique et équipement

Les ÉA s'achètent uniquement en jouant (jamais avec de l'argent). Dans la **Boutique**, achète des cadres, titres,
tenues, auras et artefacts ; certains demandent un rang minimum. Équipe-les depuis la Boutique ou vois-les sur ton
Profil. Ils sont purement visuels.

## Sauvegarder tes données (important)

Tes données vivent **uniquement dans ce navigateur, sur cet appareil**. Vider les données du site, changer de
navigateur ou d'appareil les fait disparaître. Sauvegarde régulièrement :

**Exporter une sauvegarde**

1. Ouvre **Réglages** (Paramètres).
2. Section **Mes données** → **Exporter**.
3. Un fichier `aura-sauvegarde-AAAA-MM-JJ-HHMM.json` est téléchargé. Range-le en lieu sûr
   (cloud, clé USB, e-mail à toi-même).

**Restaurer une sauvegarde** (même appareil après effacement, ou nouvel appareil)

1. Ouvre AURA sur l'appareil voulu → **Réglages** → **Mes données** → **Importer**.
2. Choisis ton fichier `.json`. AURA vérifie le fichier et t'en montre le contenu.
3. Confirme avec **Remplacer mes données**. Tes données actuelles sont d'abord conservées en copie de sécurité
   dans ce navigateur. Une sauvegarde d'une ancienne version d'AURA est convertie automatiquement.

Conseil : exporte une fois par semaine, et toujours avant de changer d'appareil ou de nettoyer ton navigateur.

## Mises à jour

Quand une nouvelle version d'AURA est en ligne, un message « Nouvelle version d'AURA disponible » apparaît.
Clique **Mettre à jour** quand tu veux : la page se recharge, tes données restent intactes. La version installée
est affichée en bas des **Réglages** (`AURA v3.0.0 · commit … · build du …`).

## En cas de problème

- **Message « données restaurées » ou « mode lecture seule »** : AURA a détecté une donnée illisible et l'a mise de
  côté sans rien effacer. Exporte une sauvegarde, puis signale le problème.
- **Une action est refusée** : un message explique pourquoi ; rien n'a été enregistré à moitié.
