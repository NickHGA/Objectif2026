/**
 * Visionneuse 3D des cosmétiques (P1-08c) — réglages purs, sans dépendance à three.
 * Testables en Node ; le composant 3D les applique.
 */

export interface ViewerEnvironment {
  isMobile: boolean;
  prefersReducedMotion: boolean;
}

export interface ViewerQuality {
  /** Plage de densité de pixels passée au Canvas (plafonnée sur mobile). */
  dpr: [number, number];
  antialias: boolean;
  powerPreference: 'high-performance' | 'low-power' | 'default';
  /** Rotation automatique lente du modèle quand le joueur n'interagit pas. */
  autoRotate: boolean;
  /** Lecture de l'animation Idle du modèle. */
  animate: boolean;
}

export const MOBILE_MAX_DPR = 1.5;
export const DESKTOP_MAX_DPR = 2;

export function getViewerQuality(env: ViewerEnvironment): ViewerQuality {
  return {
    dpr: [1, env.isMobile ? MOBILE_MAX_DPR : DESKTOP_MAX_DPR],
    antialias: !env.isMobile,
    powerPreference: env.isMobile ? 'low-power' : 'default',
    autoRotate: !env.prefersReducedMotion,
    animate: !env.prefersReducedMotion,
  };
}

/** Lit l'environnement du navigateur ; valeurs prudentes hors navigateur. */
export function readViewerEnvironment(): ViewerEnvironment {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return { isMobile: false, prefersReducedMotion: true };
  }
  return {
    isMobile: window.matchMedia('(pointer: coarse)').matches || window.innerWidth < 768,
    prefersReducedMotion: window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  };
}

let webglSupportCache: boolean | undefined;

/** Vrai si le navigateur peut créer un contexte WebGL (sinon : rendu 2D de secours). */
export function isWebGLAvailable(): boolean {
  if (webglSupportCache !== undefined) return webglSupportCache;
  try {
    if (typeof document === 'undefined') return (webglSupportCache = false);
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    webglSupportCache = Boolean(gl);
    (gl as WebGLRenderingContext | null)?.getExtension('WEBGL_lose_context')?.loseContext();
  } catch {
    webglSupportCache = false;
  }
  return webglSupportCache;
}

export interface Bounds3 {
  min: [number, number, number];
  max: [number, number, number];
}

export interface FitTransform {
  /** Facteur d'échelle uniforme ramenant la plus grande dimension à `targetSize`. */
  scale: number;
  /** Translation (après mise à l'échelle) qui centre le modèle sur l'origine. */
  offset: [number, number, number];
}

/**
 * Cadrage : les modèles ont des échelles d'origine très différentes (claymore 6,6 unités, cristal 0,6).
 * Chaque modèle est ramené à la même taille et centré.
 */
export function computeFitTransform(bounds: Bounds3, targetSize = 2): FitTransform {
  const size = bounds.max.map((v, i) => v - bounds.min[i]);
  const largest = Math.max(...size);
  const scale = Number.isFinite(largest) && largest > 0 ? targetSize / largest : 1;
  const center = bounds.max.map((v, i) => (v + bounds.min[i]) / 2);
  return { scale, offset: [-center[0] * scale, -center[1] * scale, -center[2] * scale] };
}

export const CAMERA_FOV = 35;

/** Distance de caméra pour qu'une sphère de rayon `radius` remplisse le champ, avec une marge. */
export function getCameraDistance(radius = 1, fov = CAMERA_FOV, margin = 1.15): number {
  return (radius / Math.sin(((fov / 2) * Math.PI) / 180)) * margin;
}

/** Bornes du zoom (molette, pincement) autour de la distance de base. */
export function getZoomLimits(baseDistance: number): { min: number; max: number } {
  return { min: baseDistance * 0.55, max: baseDistance * 1.8 };
}
