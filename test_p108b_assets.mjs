/**
 * Mission P1-08b (2026-11-29) — Ressources GLB de la boutique (décision A5).
 * Chaque objet du catalogue a un fichier GLB réel, valide, autonome, dans le budget de poids,
 * avec une licence admise et documentée. Les modèles générés sont reproductibles octet pour octet.
 */
import { createServer } from 'vite';
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, mkdtempSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';

const viteServer = await createServer({
  server: { middlewareMode: true },
  optimizeDeps: { noDiscovery: true },
  logLevel: 'error'
});
const { COSMETIC_CATALOG } = await viteServer.ssrLoadModule('./src/app/config/assets.ts');
after(async () => {
  await viteServer.close();
});

const PUBLIC = join(process.cwd(), 'public');
const MAX_FILE_BYTES = 350 * 1024;
const MAX_TOTAL_BYTES = 2 * 1024 * 1024;
const ALLOWED_EXTENSIONS = new Set(['KHR_mesh_quantization', 'EXT_meshopt_compression', 'KHR_materials_emissive_strength']);

/** Lit l'en-tête et le JSON d'un GLB (glTF 2.0 binaire). */
function readGlb(path) {
  const b = readFileSync(path);
  assert.equal(b.toString('latin1', 0, 4), 'glTF', `${path} : en-tête glTF`);
  assert.equal(b.readUInt32LE(4), 2, `${path} : version 2`);
  assert.equal(b.readUInt32LE(8), b.length, `${path} : longueur déclarée`);
  const jsonLength = b.readUInt32LE(12);
  assert.equal(b.toString('latin1', 16, 20), 'JSON');
  const json = JSON.parse(b.toString('utf8', 20, 20 + jsonLength));
  const binHead = 20 + jsonLength;
  assert.equal(b.toString('latin1', binHead + 4, binHead + 8), 'BIN\0', `${path} : bloc binaire`);
  return { json, bytes: b.length };
}

const items = Object.values(COSMETIC_CATALOG);
const fileOf = item => join(PUBLIC, item.modelPath);

test('P1-08b #1 Les 20 modèles existent réellement à leur modelPath et sont des GLB valides', () => {
  assert.equal(items.length, 20);
  for (const item of items) {
    assert.ok(existsSync(fileOf(item)), `fichier manquant : ${item.modelPath}`);
    const { json } = readGlb(fileOf(item));
    assert.equal(json.asset.version, '2.0');
    assert.ok(json.meshes?.length > 0, `${item.id} : au moins un maillage`);
    assert.ok(json.scenes?.length > 0, `${item.id} : une scène`);
  }
});

test('P1-08b #2 Autonomie : aucune ressource externe (buffers et images embarqués)', () => {
  for (const item of items) {
    const { json } = readGlb(fileOf(item));
    for (const buf of json.buffers || []) {
      const isMeshoptFallback = buf.extensions?.EXT_meshopt_compression?.fallback;
      assert.ok(!buf.uri || isMeshoptFallback, `${item.id} : buffer externe ${buf.uri}`);
    }
    for (const img of json.images || []) {
      assert.equal(img.uri, undefined, `${item.id} : image externe`);
      assert.ok(Number.isInteger(img.bufferView), `${item.id} : image embarquée`);
    }
  }
});

test('P1-08b #3 Extensions limitées à celles que GLTFLoader de three gère (meshopt via MeshoptDecoder)', () => {
  for (const item of items) {
    const { json } = readGlb(fileOf(item));
    for (const ext of [...(json.extensionsUsed || []), ...(json.extensionsRequired || [])]) {
      assert.ok(ALLOWED_EXTENSIONS.has(ext), `${item.id} : extension non prévue ${ext}`);
    }
  }
});

test('P1-08b #4 Budget de poids : chaque fichier <= 350 Ko, total <= 2 Mo', () => {
  let total = 0;
  for (const item of items) {
    const size = statSync(fileOf(item)).size;
    assert.ok(size <= MAX_FILE_BYTES, `${item.id} : ${size} octets`);
    total += size;
  }
  assert.ok(total <= MAX_TOTAL_BYTES, `total ${total} octets`);
});

test('P1-08b #5 Skins : une seule animation, Idle ; squelette présent', () => {
  for (const item of items.filter(i => i.category === 'skins')) {
    const { json } = readGlb(fileOf(item));
    assert.deepEqual((json.animations || []).map(a => a.name), ['Idle'], item.id);
    assert.ok(json.skins?.length > 0, `${item.id} : squelette`);
  }
});

test('P1-08b #6 Licences : externes CC0 (Quaternius, page Poly Pizza), générés = œuvre du projet ; tout est documenté', () => {
  const doc = readFileSync(join(process.cwd(), 'docs', 'ASSETS_CATALOG.md'), 'utf8');
  for (const item of items) {
    if (item.source.kind === 'external') {
      assert.equal(item.source.licence, 'CC0-1.0', item.id);
      assert.equal(item.source.author, 'Quaternius', item.id);
      assert.ok(doc.includes(item.source.url), `${item.id} : source absente du catalogue`);
    } else {
      assert.equal(item.source.licence, 'project-original', item.id);
      assert.ok(['frames', 'auras'].includes(item.category), `${item.id} : seuls cadres et auras sont générés`);
      const { json } = readGlb(fileOf(item));
      assert.match(json.asset.generator, /AURA generate-cosmetic-models/);
    }
    const row = doc.split('\n').find(l => l.startsWith(`| \`${item.id}\` |`));
    assert.ok(row, `${item.id} : ligne absente du catalogue`);
  }
});

test('P1-08b #7 Modèles générés reproductibles : le script réécrit les mêmes octets', () => {
  const out = mkdtempSync(join(tmpdir(), 'aura-models-'));
  try {
    execFileSync(process.execPath, ['scripts/generate-cosmetic-models.mjs', out], { stdio: 'pipe' });
    for (const item of items.filter(i => i.source.kind === 'generated')) {
      const regenerated = readFileSync(join(out, item.category, `${item.id}.glb`));
      assert.ok(regenerated.equals(readFileSync(fileOf(item))), `${item.id} : diffère du fichier versionné`);
    }
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});
