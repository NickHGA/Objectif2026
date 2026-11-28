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
