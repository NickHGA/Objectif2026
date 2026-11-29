import type { AnimationClip, Material, Object3D, Texture } from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { createModelCache } from './modelCache';

/**
 * Chargement des modèles GLB de la boutique (P1-08c).
 * Les 12 modèles externes sont compressés meshopt (P1-08b) : MeshoptDecoder est obligatoire.
 * Le décodeur est fourni par three (WebAssembly embarqué), aucun fichier externe n'est téléchargé.
 */

let loader: GLTFLoader | undefined;
function getLoader(): GLTFLoader {
  if (!loader) {
    loader = new GLTFLoader();
    loader.setMeshoptDecoder(MeshoptDecoder);
  }
  return loader;
}

function disposeMaterial(material: Material) {
  for (const value of Object.values(material)) {
    if (value && typeof value === 'object' && (value as Texture).isTexture) (value as Texture).dispose();
  }
  material.dispose();
}

/** Libère la mémoire GPU d'un modèle : géométries, matériaux et textures. */
export function disposeObject(root: Object3D): void {
  root.traverse(obj => {
    const mesh = obj as Object3D & { geometry?: { dispose(): void }; material?: Material | Material[] };
    mesh.geometry?.dispose();
    if (Array.isArray(mesh.material)) mesh.material.forEach(disposeMaterial);
    else if (mesh.material) disposeMaterial(mesh.material);
  });
}

export const gltfCache = createModelCache<GLTF>({
  load: url => getLoader().loadAsync(url),
  dispose: gltf => disposeObject(gltf.scene),
});

export interface ModelInstance {
  scene: Object3D;
  animations: AnimationClip[];
}

/**
 * Instance propre à une vue : un même modèle peut être affiché par plusieurs vues à la fois.
 * Le clone partage géométries et matériaux avec l'original (libérés par le cache) ;
 * SkeletonUtils reconstruit le squelette des personnages animés.
 */
export function instantiate(gltf: GLTF): ModelInstance {
  const scene = cloneSkinned(gltf.scene);
  // Matrices des os calculées avant tout cadrage : sinon la boîte englobante d'un personnage
  // animé (SkinnedMesh) est fausse et le modèle sort du champ.
  scene.updateMatrixWorld(true);
  scene.traverse(obj => {
    // Un maillage animé se déforme hors de sa sphère englobante initiale : pas d'élimination hors champ.
    if ((obj as Object3D & { isSkinnedMesh?: boolean }).isSkinnedMesh) obj.frustumCulled = false;
  });
  return { scene, animations: gltf.animations };
}
