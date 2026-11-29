/**
 * P1-08b — Génération des modèles 3D originaux d'AURA (cadres de profil et auras), au format GLB.
 * Œuvre du projet (licence : project-original). Aucune dépendance : écrit le glTF 2.0 binaire à la main.
 *
 * Usage : node scripts/generate-cosmetic-models.mjs [dossier de sortie]
 * Sortie par défaut : public/assets/cosmetics/frames/*.glb et public/assets/cosmetics/auras/*.glb
 * Déterministe : deux exécutions produisent des fichiers identiques octet pour octet.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT_DIR = process.argv[2] || join(ROOT, 'public', 'assets', 'cosmetics');
const TAU = Math.PI * 2;

// ---------------------------------------------------------------------------
// Géométrie : maillages indexés { positions, normals, indices }
// ---------------------------------------------------------------------------

const v3 = {
  sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
  cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
  norm: a => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; },
};

/** Tore dans le plan XY (axe Z), lisse. */
function torus(R, r, radial = 48, tubular = 12) {
  const positions = [], normals = [], indices = [];
  for (let i = 0; i <= radial; i++) {
    const u = (i / radial) * TAU;
    for (let j = 0; j <= tubular; j++) {
      const v = (j / tubular) * TAU;
      const cx = R * Math.cos(u), cy = R * Math.sin(u);
      positions.push((R + r * Math.cos(v)) * Math.cos(u), (R + r * Math.cos(v)) * Math.sin(u), r * Math.sin(v));
      normals.push(...v3.norm([positions.at(-3) - cx, positions.at(-2) - cy, positions.at(-1)]));
    }
  }
  for (let i = 0; i < radial; i++) {
    for (let j = 0; j < tubular; j++) {
      const a = i * (tubular + 1) + j, b = (i + 1) * (tubular + 1) + j;
      indices.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  return { positions, normals, indices };
}

/** Maillage à facettes (low-poly) à partir de triangles : normales par face. */
function faceted(triangles) {
  const positions = [], normals = [], indices = [];
  for (const [a, b, c] of triangles) {
    const n = v3.norm(v3.cross(v3.sub(b, a), v3.sub(c, a)));
    const base = positions.length / 3;
    positions.push(...a, ...b, ...c);
    normals.push(...n, ...n, ...n);
    indices.push(base, base + 1, base + 2);
  }
  return { positions, normals, indices };
}

/** Octaèdre étiré (gemme, éclat de glace). */
function gem(w = 1, h = 1.6) {
  const t = [0, h, 0], b = [0, -h, 0];
  const ring = [[w, 0, 0], [0, 0, w], [-w, 0, 0], [0, 0, -w]];
  const tris = [];
  for (let i = 0; i < 4; i++) {
    const p = ring[i], q = ring[(i + 1) % 4];
    tris.push([t, q, p], [b, p, q]);
  }
  return faceted(tris);
}

/** Cône (pointe, flamme) d'axe Y, base en y=0. */
function cone(r = 1, h = 2, seg = 6) {
  const apex = [0, h, 0], c = [0, 0, 0], tris = [];
  for (let i = 0; i < seg; i++) {
    const a0 = (i / seg) * TAU, a1 = ((i + 1) / seg) * TAU;
    const p = [r * Math.cos(a0), 0, r * Math.sin(a0)], q = [r * Math.cos(a1), 0, r * Math.sin(a1)];
    tris.push([apex, q, p], [c, p, q]);
  }
  return faceted(tris);
}

/** Pavé centré. */
function box(sx, sy, sz) {
  const x = sx / 2, y = sy / 2, z = sz / 2;
  const P = [[-x, -y, -z], [x, -y, -z], [x, y, -z], [-x, y, -z], [-x, -y, z], [x, -y, z], [x, y, z], [-x, y, z]];
  const quads = [[4, 5, 6, 7], [1, 0, 3, 2], [5, 1, 2, 6], [0, 4, 7, 3], [7, 6, 2, 3], [0, 1, 5, 4]];
  const tris = [];
  for (const [a, b, c, d] of quads) tris.push([P[a], P[b], P[c]], [P[a], P[c], P[d]]);
  return faceted(tris);
}

/** Tétraèdre (braise). */
function tetra(s = 1) {
  const P = [[s, s, s], [-s, -s, s], [-s, s, -s], [s, -s, -s]];
  return faceted([[P[0], P[1], P[2]], [P[0], P[3], P[1]], [P[0], P[2], P[3]], [P[1], P[3], P[2]]]);
}

// Transformations appliquées aux sommets (pour fusionner plusieurs pièces dans un même maillage).
function quatFromEuler(rx = 0, ry = 0, rz = 0) {
  const cx = Math.cos(rx / 2), sx = Math.sin(rx / 2), cy = Math.cos(ry / 2), sy = Math.sin(ry / 2);
  const cz = Math.cos(rz / 2), sz = Math.sin(rz / 2);
  return [
    sx * cy * cz - cx * sy * sz,
    cx * sy * cz + sx * cy * sz,
    cx * cy * sz - sx * sy * cz,
    cx * cy * cz + sx * sy * sz,
  ];
}
function rotate(q, v) {
  const [x, y, z, w] = q;
  const ix = w * v[0] + y * v[2] - z * v[1], iy = w * v[1] + z * v[0] - x * v[2];
  const iz = w * v[2] + x * v[1] - y * v[0], iw = -x * v[0] - y * v[1] - z * v[2];
  return [ix * w + iw * -x + iy * -z - iz * -y, iy * w + iw * -y + iz * -x - ix * -z, iz * w + iw * -z + ix * -y - iy * -x];
}
function place(mesh, { t = [0, 0, 0], r = [0, 0, 0], s = 1 } = {}) {
  const q = quatFromEuler(...r);
  const sc = Array.isArray(s) ? s : [s, s, s];
  const positions = [], normals = [];
  for (let i = 0; i < mesh.positions.length; i += 3) {
    const p = rotate(q, [mesh.positions[i] * sc[0], mesh.positions[i + 1] * sc[1], mesh.positions[i + 2] * sc[2]]);
    positions.push(p[0] + t[0], p[1] + t[1], p[2] + t[2]);
    normals.push(...v3.norm(rotate(q, [mesh.normals[i] / sc[0], mesh.normals[i + 1] / sc[1], mesh.normals[i + 2] / sc[2]])));
  }
  return { positions, normals, indices: mesh.indices.slice() };
}
function merge(...meshes) {
  const out = { positions: [], normals: [], indices: [] };
  for (const m of meshes) {
    const base = out.positions.length / 3;
    out.positions.push(...m.positions);
    out.normals.push(...m.normals);
    out.indices.push(...m.indices.map(i => i + base));
  }
  return out;
}
/** n copies d'une pièce réparties sur un cercle de rayon R dans le plan XY (cadres) ou XZ (auras). */
function around(n, R, piece, { plane = 'xy', phase = 0, y = () => 0, scale = () => 1, spin = true } = {}) {
  const parts = [];
  for (let i = 0; i < n; i++) {
    const a = phase + (i / n) * TAU;
    if (plane === 'xy') {
      parts.push(place(piece, { t: [R * Math.cos(a), R * Math.sin(a), 0], r: [0, 0, spin ? a - Math.PI / 2 : 0], s: scale(i) }));
    } else {
      parts.push(place(piece, { t: [R * Math.cos(a), y(i), R * Math.sin(a)], r: [0, spin ? -a : 0, 0], s: scale(i) }));
    }
  }
  return merge(...parts);
}

// ---------------------------------------------------------------------------
// Écriture glTF 2.0 binaire (GLB)
// ---------------------------------------------------------------------------

/** Les couleurs de la palette sont en sRGB ; glTF attend des facteurs linéaires. */
const toLinear = c => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);

function material(name, srgb, { metallic = 0.2, roughness = 0.6, emissive = null, strength = 1 } = {}) {
  const color = srgb.map(toLinear);
  if (emissive) emissive = emissive.map(toLinear);
  // Matériau lumineux : couleur de base assombrie pour que la teinte reste saturée après tone mapping.
  const base = emissive ? color.map(c => c * 0.3) : color;
  const m = { name, pbrMetallicRoughness: { baseColorFactor: [...base.map(c => Math.round(c * 1e4) / 1e4), 1], metallicFactor: metallic, roughnessFactor: roughness } };
  if (emissive) {
    m.emissiveFactor = emissive.map(c => Math.round(c * 1e4) / 1e4);
    if (strength !== 1) m.extensions = { KHR_materials_emissive_strength: { emissiveStrength: strength } };
  }
  return m;
}

/**
 * scene = { nodes: [{ name, mesh?: [{ geometry, material }], children?: [...], animation?: {...} }] }
 * animation : { type: 'spin', axis: 'y'|'z', period, direction } ou { type: 'pulse', period, min, max }
 */
function buildGlb(name, sceneNodes) {
  const gltf = {
    asset: { version: '2.0', generator: 'AURA generate-cosmetic-models', copyright: 'Projet AURA (project-original)' },
    scene: 0, scenes: [{ name, nodes: [] }], nodes: [], meshes: [], materials: [], accessors: [], bufferViews: [], buffers: [],
  };
  const chunks = [];
  let offset = 0;
  const matIndex = new Map();
  const usesEmissiveStrength = { value: false };

  function addView(typed, target) {
    const bytes = Buffer.from(typed.buffer, typed.byteOffset, typed.byteLength);
    const view = { buffer: 0, byteOffset: offset, byteLength: bytes.length };
    if (target) view.target = target;
    gltf.bufferViews.push(view);
    chunks.push(bytes);
    offset += bytes.length;
    const pad = (4 - (offset % 4)) % 4;
    if (pad) { chunks.push(Buffer.alloc(pad)); offset += pad; }
    return gltf.bufferViews.length - 1;
  }
  function addAccessor(typed, type, componentType, target, minmax) {
    const comps = { SCALAR: 1, VEC3: 3, VEC4: 4 }[type];
    const acc = { bufferView: addView(typed, target), componentType, count: typed.length / comps, type };
    if (minmax) Object.assign(acc, minmax);
    gltf.accessors.push(acc);
    return gltf.accessors.length - 1;
  }
  function bounds(arr) {
    const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < arr.length; i += 3) for (let k = 0; k < 3; k++) {
      min[k] = Math.min(min[k], arr[i + k]); max[k] = Math.max(max[k], arr[i + k]);
    }
    return { min: min.map(x => Math.fround(x)), max: max.map(x => Math.fround(x)) };
  }
  function addMaterial(m) {
    if (!matIndex.has(m.name)) {
      if (m.extensions?.KHR_materials_emissive_strength) usesEmissiveStrength.value = true;
      gltf.materials.push(m);
      matIndex.set(m.name, gltf.materials.length - 1);
    }
    return matIndex.get(m.name);
  }
  function addMesh(nodeName, parts) {
    const primitives = parts.map(({ geometry, material: m }) => {
      const pos = new Float32Array(geometry.positions);
      const nor = new Float32Array(geometry.normals);
      const idx = pos.length / 3 > 65535 ? new Uint32Array(geometry.indices) : new Uint16Array(geometry.indices);
      return {
        attributes: {
          POSITION: addAccessor(pos, 'VEC3', 5126, 34962, bounds(geometry.positions)),
          NORMAL: addAccessor(nor, 'VEC3', 5126, 34962),
        },
        indices: addAccessor(idx, 'SCALAR', idx instanceof Uint32Array ? 5125 : 5123, 34963),
        material: addMaterial(m),
      };
    });
    gltf.meshes.push({ name: nodeName, primitives });
    return gltf.meshes.length - 1;
  }

  const animChannels = [], animSamplers = [];
  function addAnimation(nodeIdx, anim) {
    if (anim.type === 'spin') {
      const steps = 8, times = [], values = [];
      for (let i = 0; i <= steps; i++) {
        const a = (i / steps) * TAU * (anim.direction || 1);
        times.push((i / steps) * anim.period);
        values.push(...quatFromEuler(anim.axis === 'x' ? a : 0, anim.axis === 'y' ? a : 0, anim.axis === 'z' ? a : 0));
      }
      const input = addAccessor(new Float32Array(times), 'SCALAR', 5126, undefined, { min: [0], max: [anim.period] });
      const output = addAccessor(new Float32Array(values), 'VEC4', 5126);
      animSamplers.push({ input, output, interpolation: 'LINEAR' });
      animChannels.push({ sampler: animSamplers.length - 1, target: { node: nodeIdx, path: 'rotation' } });
    } else if (anim.type === 'pulse') {
      const times = [0, anim.period / 2, anim.period];
      const values = [anim.min, anim.min, anim.min, anim.max, anim.max, anim.max, anim.min, anim.min, anim.min];
      const input = addAccessor(new Float32Array(times), 'SCALAR', 5126, undefined, { min: [0], max: [anim.period] });
      const output = addAccessor(new Float32Array(values), 'VEC3', 5126);
      animSamplers.push({ input, output, interpolation: 'LINEAR' });
      animChannels.push({ sampler: animSamplers.length - 1, target: { node: nodeIdx, path: 'scale' } });
    }
  }
  function addNode(spec) {
    const node = { name: spec.name };
    if (spec.translation) node.translation = spec.translation;
    if (spec.rotation) node.rotation = quatFromEuler(...spec.rotation);
    gltf.nodes.push(node);
    const idx = gltf.nodes.length - 1;
    if (spec.mesh) node.mesh = addMesh(spec.name, spec.mesh);
    if (spec.children) node.children = spec.children.map(addNode);
    if (spec.animation) addAnimation(idx, spec.animation);
    return idx;
  }

  gltf.scenes[0].nodes = sceneNodes.map(addNode);
  if (animChannels.length) gltf.animations = [{ name: 'Idle', channels: animChannels, samplers: animSamplers }];
  if (usesEmissiveStrength.value) gltf.extensionsUsed = ['KHR_materials_emissive_strength'];

  const bin = Buffer.concat(chunks);
  gltf.buffers.push({ byteLength: bin.length });
  let json = Buffer.from(JSON.stringify(gltf), 'utf8');
  const jsonPad = (4 - (json.length % 4)) % 4;
  json = Buffer.concat([json, Buffer.alloc(jsonPad, 0x20)]);
  const header = Buffer.alloc(12);
  header.writeUInt32LE(0x46546c67, 0);
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(12 + 8 + json.length + 8 + bin.length, 8);
  const jsonHead = Buffer.alloc(8); jsonHead.writeUInt32LE(json.length, 0); jsonHead.writeUInt32LE(0x4e4f534a, 4);
  const binHead = Buffer.alloc(8); binHead.writeUInt32LE(bin.length, 0); binHead.writeUInt32LE(0x004e4942, 4);
  return Buffer.concat([header, jsonHead, json, binHead, bin]);
}

// ---------------------------------------------------------------------------
// Palette AURA
// ---------------------------------------------------------------------------

const C = {
  iron: [0.36, 0.39, 0.44], steel: [0.62, 0.66, 0.72], dark: [0.05, 0.06, 0.1], obsidian: [0.09, 0.05, 0.14],
  cyan: [0, 0.9, 1], violet: [0.66, 0.33, 0.97], gold: [0.96, 0.77, 0.32], ember: [1, 0.45, 0.12],
  frost: [0.55, 0.85, 1], rune: [0.45, 0.75, 0.95],
};
const M = {
  iron: material('Fer forgé', C.iron, { metallic: 0.85, roughness: 0.45 }),
  steel: material('Acier', C.steel, { metallic: 0.9, roughness: 0.3 }),
  runeDim: material('Rune pâle', C.rune, { metallic: 0, roughness: 0.5, emissive: C.rune, strength: 0.6 }),
  dark: material('Alliage sombre', C.dark, { metallic: 0.7, roughness: 0.35 }),
  obsidian: material('Obsidienne', C.obsidian, { metallic: 0.6, roughness: 0.25 }),
  cyanGlow: material('Néon cyan', C.cyan, { metallic: 0, roughness: 0.3, emissive: C.cyan, strength: 1 }),
  violetGlow: material('Énergie du néant', C.violet, { metallic: 0, roughness: 0.3, emissive: C.violet, strength: 1 }),
  gold: material('Or royal', C.gold, { metallic: 1, roughness: 0.25 }),
  goldGlow: material('Flamme dorée', C.gold, { metallic: 0, roughness: 0.3, emissive: C.gold, strength: 1 }),
  emberGlow: material('Braise', C.ember, { metallic: 0, roughness: 0.4, emissive: C.ember, strength: 1 }),
  frostGlow: material('Givre', C.frost, { metallic: 0.1, roughness: 0.15, emissive: C.frost, strength: 1 }),
};

// ---------------------------------------------------------------------------
// Modèles : cadres de profil (plan XY, face à la caméra, rayon ~1)
// ---------------------------------------------------------------------------

const MODELS = {
  'frames/frame-iron-rune.glb': [
    { name: 'Anneau', mesh: [
      { geometry: torus(1, 0.09, 64, 12), material: M.iron },
      { geometry: torus(0.86, 0.025, 64, 8), material: M.steel },
    ] },
    { name: 'Runes', mesh: [{ geometry: around(8, 1, box(0.14, 0.2, 0.08), { plane: 'xy', phase: TAU / 16 }), material: M.runeDim }] },
  ],
  'frames/frame-neon-cyan.glb': [
    { name: 'Anneau', mesh: [
      { geometry: torus(1, 0.07, 72, 12), material: M.dark },
      { geometry: torus(0.9, 0.03, 72, 8), material: M.cyanGlow },
      { geometry: torus(1.1, 0.015, 72, 6), material: M.cyanGlow },
    ] },
    { name: 'Gemmes', mesh: [{ geometry: around(4, 1, gem(0.08, 0.16), { plane: 'xy' }), material: M.cyanGlow }] },
  ],
  'frames/frame-void-purple.glb': [
    { name: 'Anneau', mesh: [
      { geometry: torus(1, 0.1, 72, 12), material: M.obsidian },
      { geometry: torus(0.88, 0.035, 72, 8), material: M.violetGlow },
    ] },
    { name: 'Épines', mesh: [{ geometry: around(12, 1.06, place(cone(0.06, 0.26, 5), { r: [0, 0, 0] }), { plane: 'xy' }), material: M.obsidian }] },
    { name: 'Noyaux', animation: { type: 'spin', axis: 'z', period: 12 }, mesh: [
      { geometry: around(6, 0.88, gem(0.05, 0.1), { plane: 'xy', phase: TAU / 12 }), material: M.violetGlow },
    ] },
  ],
  'frames/frame-gold-legend.glb': [
    { name: 'Anneau', mesh: [
      { geometry: torus(1, 0.12, 80, 14), material: M.gold },
      { geometry: torus(0.86, 0.03, 80, 8), material: M.goldGlow },
      { geometry: torus(1.16, 0.02, 80, 6), material: M.cyanGlow },
    ] },
    { name: 'Couronne', mesh: [
      { geometry: merge(...[-2, -1, 0, 1, 2].map(k => {
        const a = Math.PI / 2 + k * 0.32;
        return place(cone(0.07, k === 0 ? 0.42 : 0.28, 6), { t: [1.08 * Math.cos(a), 1.08 * Math.sin(a), 0], r: [0, 0, a - Math.PI / 2] });
      })), material: M.gold },
      { geometry: place(gem(0.09, 0.16), { t: [0, 1.0, 0.12] }), material: M.cyanGlow },
    ] },
    { name: 'Orbite', animation: { type: 'spin', axis: 'z', period: 16, direction: -1 }, mesh: [
      { geometry: around(8, 0.86, gem(0.04, 0.08), { plane: 'xy' }), material: M.goldGlow },
    ] },
  ],

  // -------------------------------------------------------------------------
  // Auras (plan XZ au sol, autour d'un personnage d'environ 1,8 de haut)
  // -------------------------------------------------------------------------
  'auras/aura-ember.glb': [
    { name: 'Cercle', mesh: [{ geometry: place(torus(0.75, 0.025, 64, 8), { r: [Math.PI / 2, 0, 0] }), material: M.emberGlow }] },
    { name: 'Braises', animation: { type: 'spin', axis: 'y', period: 9 }, mesh: [
      { geometry: around(10, 0.7, tetra(0.045), { plane: 'xz', y: i => 0.15 + ((i * 37) % 10) / 10 * 1.3, spin: false }), material: M.emberGlow },
    ] },
  ],
  'auras/aura-arcane-frost.glb': [
    { name: 'Cercles', mesh: [
      { geometry: place(torus(0.8, 0.02, 64, 8), { r: [Math.PI / 2, 0, 0] }), material: M.frostGlow },
      { geometry: place(torus(0.62, 0.012, 64, 6), { t: [0, 0.02, 0], r: [Math.PI / 2, 0, 0] }), material: M.frostGlow },
    ] },
    { name: 'Éclats', animation: { type: 'spin', axis: 'y', period: 14, direction: -1 }, mesh: [
      { geometry: around(12, 0.78, gem(0.05, 0.14), { plane: 'xz', y: i => 0.3 + (i % 3) * 0.45, scale: i => 0.8 + (i % 4) * 0.15 }), material: M.frostGlow },
    ] },
  ],
  'auras/aura-violet-void.glb': [
    { name: 'Anneau bas', animation: { type: 'spin', axis: 'y', period: 10 }, mesh: [
      { geometry: place(torus(0.8, 0.03, 64, 8), { t: [0, 0.25, 0], r: [Math.PI / 2 + 0.25, 0, 0] }), material: M.violetGlow },
    ] },
    { name: 'Anneau milieu', animation: { type: 'spin', axis: 'y', period: 13, direction: -1 }, mesh: [
      { geometry: place(torus(0.72, 0.025, 64, 8), { t: [0, 0.9, 0], r: [Math.PI / 2 - 0.3, 0, 0] }), material: M.violetGlow },
    ] },
    { name: 'Anneau haut', animation: { type: 'pulse', period: 2.4, min: 0.92, max: 1.08 }, mesh: [
      { geometry: place(torus(0.6, 0.02, 64, 8), { t: [0, 1.55, 0], r: [Math.PI / 2, 0, 0] }), material: M.violetGlow },
    ] },
    { name: 'Fragments', animation: { type: 'spin', axis: 'y', period: 7 }, mesh: [
      { geometry: around(8, 0.85, gem(0.035, 0.07), { plane: 'xz', y: i => 0.4 + (i % 4) * 0.35 }), material: M.obsidian },
    ] },
  ],
  'auras/aura-monarch.glb': [
    { name: 'Cercle royal', mesh: [
      { geometry: place(torus(0.85, 0.035, 72, 8), { r: [Math.PI / 2, 0, 0] }), material: M.gold },
      { geometry: place(torus(0.7, 0.015, 72, 6), { t: [0, 0.01, 0], r: [Math.PI / 2, 0, 0] }), material: M.cyanGlow },
      { geometry: around(12, 0.78, box(0.08, 0.02, 0.14), { plane: 'xz', y: () => 0.01 }), material: M.goldGlow },
    ] },
    { name: 'Flammes', mesh: [
      { geometry: around(9, 0.82, cone(0.06, 0.5, 5), { plane: 'xz', y: () => 0, scale: i => [1, 0.6 + (i % 3) * 0.35, 1], spin: false }), material: M.goldGlow },
      { geometry: around(9, 0.82, cone(0.04, 0.35, 5), { plane: 'xz', phase: TAU / 18, y: () => 0, scale: i => [1, 0.7 + (i % 2) * 0.5, 1], spin: false }), material: M.cyanGlow },
    ] },
    { name: 'Orbite dorée', animation: { type: 'spin', axis: 'y', period: 8 }, mesh: [
      { geometry: around(6, 0.95, gem(0.05, 0.1), { plane: 'xz', y: i => 1.0 + (i % 2) * 0.35 }), material: M.goldGlow },
    ] },
    { name: 'Orbite cyan', animation: { type: 'spin', axis: 'y', period: 11, direction: -1 }, mesh: [
      { geometry: around(6, 0.75, gem(0.04, 0.08), { plane: 'xz', phase: TAU / 12, y: i => 0.55 + (i % 3) * 0.3 }), material: M.cyanGlow },
    ] },
  ],
};

for (const [rel, nodes] of Object.entries(MODELS)) {
  const out = join(OUT_DIR, rel);
  mkdirSync(dirname(out), { recursive: true });
  const glb = buildGlb(rel.split('/').pop().replace('.glb', ''), nodes);
  writeFileSync(out, glb);
  console.log(`${rel}  ${(glb.length / 1024).toFixed(1)} kB`);
}
