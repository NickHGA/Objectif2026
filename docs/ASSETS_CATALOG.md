# CATALOGUE ET GUIDE D'ORGANISATION DES ASSETS — AURA V3

> **Direction artistique** : Solo Leveling / Dark Fantasy / Holographic RPG Interface  
> **Version du registre** : 1.0 (Novembre 2026)  
> **Fichier de configuration TypeScript associé** : [`src/app/config/assets.ts`](file:///c:/Users/NickHGA/Documents/Projet/Objectif%202026/Objectif2026/src/app/config/assets.ts)

---

## 1. Arborescence Cible des Ressources (`public/assets/`)

```text
public/
└── assets/
    ├── avatars/                 # Portraits et silhouettes des utilisateurs
    │   ├── shadow/              # Silhouettes spectrales (Monarques & Soldats)
    │   ├── hunter/              # Chasseurs (classes physiques et armures)
    │   └── arcane/              # Mages, runes et artefacts anciens
    ├── cosmetics/               # Éléments de personnalisation déblocables
    │   ├── frames/              # Cadres d'avatar (fer, cyan néon, or légendaire)
    │   ├── auras/               # Particules et halos entourant l'avatar
    │   ├── titles/              # Bannières de titres de rang
    │   └── badges/              # Insignes vectoriels des Rangs E à LEGEND
    ├── backgrounds/             # Textures sombres, motifs holographiques et donjons
    ├── effects/                 # Animations lumineuses, éclairs et overlays de quêtes
    └── sounds/                  # Retours sonores Web Audio & fichiers audio courts
        ├── quest-complete/      # Validation d'habitude ou tâche (+XP)
        ├── level-up/            # Fanfares de montée de niveau
        └── notifications/       # Bips système et alertes de quête urgente
```

---

## 2. Spécifications Techniques par Catégorie

| Catégorie | Rôle dans AURA | Formats recommandés | Dimensions cibles | Poids max recommandé | Système de repli (Fallback) |
|---|---|---|---|---|---|
| **Avatars** | Identité visuelle du profil et de la progression de rang | `.webp` (lossy 85%), `.svg` | `256x256` px (standard)<br>`512x512` px (HD) | $< 45\text{ Ko}$ | SVG vectoriel data-URI inline (`getAvatarFallback()`) |
| **Cadres (Frames)** | Distinction de prestige entourant l'avatar | `.svg` vectoriel | `1:1` aspect-ratio (`viewBox="0 0 100 100"`) | $< 15\text{ Ko}$ | Bordure CSS Tailwind (`border-2 border-[#00E5FF] shadow-...`) |
| **Auras** | Rayonnement dynamique selon le streak et le niveau | `.svg`, `.webp` animé, CSS pur | `1:1` centré | $< 60\text{ Ko}$ | Halo CSS `box-shadow` / `filter: drop-shadow` |
| **Titres & Badges** | Insignes de rang Solo Leveling (E, D, C, B, A, S, LEGEND) | `.svg` (prioritaire), `.webp` | Vectoriel / `128x128` px | $< 10\text{ Ko}$ | Composant natif [`SystemBadge.tsx`](file:///c:/Users/NickHGA/Documents/Projet/Objectif%202026/Objectif2026/src/app/components/system/SystemBadge.tsx) |
| **Arrière-plans** | Fonds immersifs texturés (donjon, néant, grille holographique) | `.webp` (lossy 80%) | `1920x1080` px (16:9) | $< 120\text{ Ko}$ | Dégradé CSS AURA SYSTEM (`from-[#121629] to-[#070912]`) |
| **Effets (VFX)** | Lueurs, anneaux de succès, particules de level-up | CSS inline, `.svg` | Scalable | $< 25\text{ Ko}$ | Framer Motion & transitions CSS |
| **Sons (SFX)** | Retours haptiques et immersion sonore RPG | `.mp3` (VBR ~96kbps), `.ogg` | Durée $< 2.5\text{ s}$ | $< 35\text{ Ko}$ | Synthétiseur Web Audio sans fichier (`playSynthesizedSound()`) |

---

## 3. Conventions de Nommage

Tous les fichiers doivent respecter la casse **`kebab-case`** en minuscules, préfixés par leur sous-domaine :

* **Avatars** : `avatar-[theme]-[nom].webp`  
  *Exemples* : `avatar-shadow-monarch.webp`, `avatar-hunter-novice.webp`, `avatar-arcane-sage.webp`.
* **Cadres** : `frame-[materiau]-[variante].svg`  
  *Exemples* : `frame-neon-cyan.svg`, `frame-gold-legend.svg`.
* **Sons** : `snd-[action]-[variante].[mp3|ogg]`  
  *Exemples* : `snd-quest-complete-01.mp3`, `snd-level-up.mp3`, `snd-system-alert.mp3`.
* **Arrière-plans** : `bg-[theme]-[nom].webp`  
  *Exemples* : `bg-hologram-grid.webp`, `bg-dungeon-gate.webp`.

---

## 4. Règles d'Optimisation & Performance

1. **Images WebP** : Encoder systématiquement les images matricielles en format WebP avec un facteur de qualité de 80 à 85 % via `cwebp` ou Sharp.
2. **SVG Minifiés** : Passer tout fichier SVG dans [SVGO](https://github.com/svg/svgo) pour éliminer les métadonnées inutiles (éditeurs Illustrator/Figma, balises `<defs>` orphelines).
3. **Audio Ultra-Léger** :
   * Fréquence d'échantillonnage : 44.1 kHz, canal Mono (le stéréo est inutile pour des bips/effets courts de boutons).
   * Format double : `.mp3` (compatibilité universelle Safari/Chrome) et `.ogg` optionnel.
4. **Lazy Loading** : Les images d'avatars et arrière-plans doivent systématiquement porter l'attribut `loading="lazy"` et `decoding="async"` lorsqu'elles sont hors de la vue initiale.

---

## 5. Licences et Origine des Ressources

> [!CAUTION]
> Ne jamais extraire ou copier directement des illustrations copyrightées issues de l'anime ou du manhwa officiel *Solo Leveling* sans licence commerciale.

* **Ressources autorisées** :
  * Créations vectorielles originales créées pour le projet AURA.
  * Banques libres de droits sous licence **CC0 (Creative Commons Zero)** ou **MIT**.
  * Échantillons sonores créés par synthèse FM / synthèse additive (couverts nativement par le module [`playSynthesizedSound`](file:///c:/Users/NickHGA/Documents/Projet/Objectif%202026/Objectif2026/src/app/config/assets.ts)).
* **Traçabilité** : Chaque asset externe ajouté au dossier `public/assets/` devra être consigné dans ce catalogue avec :
  1. Nom de l'auteur / artiste.
  2. URL source.
  3. Type de licence.

---

## 6. Guide d'Ajout d'un Nouvel Asset

Pour ajouter un nouvel avatar, cadre ou son dans l'application :

1. Déposer le fichier optimisé dans le dossier correspondant sous `public/assets/...`.
2. Déclarer son identifiant et ses métadonnées dans [`src/app/config/assets.ts`](file:///c:/Users/NickHGA/Documents/Projet/Objectif%202026/Objectif2026/src/app/config/assets.ts) :
   ```typescript
   export const AVATAR_REGISTRY = {
     // ...
     'avatar-shadow-commander': {
       id: 'avatar-shadow-commander',
       name: 'Commandant des Ombres',
       category: 'avatars',
       path: '/assets/avatars/shadow/avatar-shadow-commander.webp',
       fallbackPath: '...',
       rarity: 'epic',
       unlockedAtRank: 'S',
     },
   };
   ```
3. Utiliser les fonctions d'accès sécurisées (`getAvatarPath('avatar-shadow-commander')`) dans les composants pour bénéficier du système de repli automatique.

---

## 7. Boutique 3D — ressources GLB (P1-08b, décision A5)

Les 20 objets de `COSMETIC_CATALOG` ont un modèle GLB réel sous `public/assets/cosmetics/<catégorie>/<id>.glb`. Total : 1647 Ko, chargés à la demande ; aucun fichier ne dépasse 350 Ko.

Licences (arbitrage A5 du 2026-11-29) : CC0 uniquement pour les ressources externes, vérifiée sur la page de chaque modèle le 2026-11-29 (champ « Licence » de Poly Pizza = CC0 1.0, auteur Quaternius). Cadres et auras : œuvres originales du projet, générées par script.

| Objet | Rareté | Source et auteur | Licence | Poids (Ko, avant → après) | Triangles | Animation | Modification |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `frame-iron-rune` | commun | Généré par `scripts/generate-cosmetic-models.mjs` | Œuvre du projet | 59 (généré) | 2656 | — | — |
| `frame-neon-cyan` | rare | Généré par `scripts/generate-cosmetic-models.mjs` | Œuvre du projet | 77 (généré) | 3776 | — | — |
| `frame-void-purple` | épique | Généré par `scripts/generate-cosmetic-models.mjs` | Œuvre du projet | 71 (généré) | 3048 | Idle | — |
| `frame-gold-legend` | légendaire | Généré par `scripts/generate-cosmetic-models.mjs` | Œuvre du projet | 100 (généré) | 4612 | Idle | — |
| `title-awakened` | commun | [Shield](https://poly.pizza/m/srN1KGAO7f) — Quaternius | CC0 1.0 | 62 → 23 | 1272 | — | — |
| `title-gate-breaker` | rare | [Scroll](https://poly.pizza/m/MWGB9nxMIc) — Quaternius | CC0 1.0 | 53 → 20 | 956 | — | — |
| `title-shadow-guardian` | épique | [Shield Celtic Golden](https://poly.pizza/m/neNWPt8WAx) — Quaternius | CC0 1.0 | 46 → 19 | 832 | — | — |
| `title-aura-sovereign` | légendaire | [Crown](https://poly.pizza/m/i0PZVuVlYv) — Quaternius | CC0 1.0 | 47 → 18 | 840 | — | — |
| `skin-awakened-adventurer` | commun | [Adventurer](https://poly.pizza/m/5EGWBMpuXq) — Quaternius | CC0 1.0 | 1899 → 293 | 10198 | Idle | 23 animations retirées, Idle conservée |
| `skin-hooded-ranger` | rare | [Hooded Adventurer](https://poly.pizza/m/y9KWOVG21R) — Quaternius | CC0 1.0 | 1561 → 231 | 7276 | Idle | 23 animations retirées, Idle conservée |
| `skin-fallen-king` | épique | [King](https://poly.pizza/m/I1gTjmuK2m) — Quaternius | CC0 1.0 | 1957 → 296 | 11100 | Idle | 23 animations retirées, Idle conservée |
| `skin-shadow-assassin` | légendaire | [Ninja](https://poly.pizza/m/xGYmeDpfTu) — Quaternius | CC0 1.0 | 446 → 86 | 5964 | Idle | 13 animations retirées, Idle conservée |
| `aura-ember` | commun | Généré par `scripts/generate-cosmetic-models.mjs` | Œuvre du projet | 25 (généré) | 1064 | Idle | — |
| `aura-arcane-frost` | rare | Généré par `scripts/generate-cosmetic-models.mjs` | Œuvre du projet | 45 (généré) | 1888 | Idle | — |
| `aura-violet-void` | épique | Généré par `scripts/generate-cosmetic-models.mjs` | Œuvre du projet | 69 (généré) | 3136 | Idle | — |
| `aura-monarch` | légendaire | Généré par `scripts/generate-cosmetic-models.mjs` | Œuvre du projet | 77 (généré) | 2436 | Idle | — |
| `artifact-mana-vial` | commun | [Potion Bottle](https://poly.pizza/m/WJxYta4Z96) — Quaternius | CC0 1.0 | 32 → 12 | 1328 | — | Verre recoloré en bleu mana lumineux |
| `artifact-forbidden-grimoire` | rare | [Evil Book](https://poly.pizza/m/8b1pEj17PF) — Quaternius | CC0 1.0 | 323 → 82 | 5529 | — | — |
| `artifact-aura-crystal` | épique | [Mineral](https://poly.pizza/m/STixpWYaTd) — Quaternius | CC0 1.0 | 88 → 24 | 896 | — | — |
| `artifact-shadow-claymore` | légendaire | [Claymore](https://poly.pizza/m/BBhN1O6TOL) — Quaternius | CC0 1.0 | 54 → 20 | 1031 | — | — |

Écartés à la vérification :

- « Witch » (poly.pizza/m/QBEOV9ZUT8, Quaternius) : publiée en CC-BY 3.0 sur sa page, donc refusée ; remplacée par « King » (`skin-fallen-king`).
- « Wizard » (poly.pizza/m/tabnmuxQBl, CC0) : diorama avec socle et effet, style incohérent avec les autres skins.
- « Ninja » (poly.pizza/m/mCNoqcqpvC, CC0) : tête seule, sans corps ; remplacé par le ninja complet (xGYmeDpfTu).

### Chaîne d'optimisation (ressources externes)

1. Animations : seule `Idle` est conservée pour les skins (nom simplifié en `Idle`).
2. `gltf-transform` 4.5.1 (outil lancé hors du projet, aucune dépendance ajoutée) : `prune`, `dedup`, `weld`, `resample`, `quantize` (KHR_mesh_quantization), puis `meshopt --level medium` (EXT_meshopt_compression).
3. Les modèles générés ne sont ni quantifiés ni compressés (25 à 100 Ko) ; ils utilisent `KHR_materials_emissive_strength`.

Conséquence pour la visionneuse (P1-08c) : `GLTFLoader` doit enregistrer `MeshoptDecoder` (fourni par three, `three/examples/jsm/libs/meshopt_decoder.module.js`), sinon les 12 modèles externes ne se chargent pas. Les échelles d'origine diffèrent (claymore 6,6 unités de haut, cristal 0,6) : la visionneuse cadre chaque modèle sur sa boîte englobante.

### Vérification du rendu

Les 20 fichiers installés ont été rendus le 2026-11-29 avec three.js r170 (GLTFLoader + MeshoptDecoder, Edge headless, SwiftShader) : tous se chargent, s'affichent sans erreur et sont visuellement distincts. Les modèles animés ont été rendus pendant leur animation Idle.

### Régénérer les cadres et auras

```bash
node scripts/generate-cosmetic-models.mjs            # écrit dans public/assets/cosmetics/
node scripts/generate-cosmetic-models.mjs <dossier>  # sortie ailleurs (test de déterminisme)
```
