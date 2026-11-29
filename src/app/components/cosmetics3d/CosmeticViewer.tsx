import * as React from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { AnimationMixer, Box3, type Object3D } from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { CosmeticItemMetadata } from '../../config/assets';
import { gltfCache, instantiate, type ModelInstance } from './gltfModels';
import {
  CAMERA_FOV,
  computeFitTransform,
  getCameraDistance,
  getViewerQuality,
  getZoomLimits,
  readViewerEnvironment,
} from './viewerConfig';
import { CosmeticFallback } from './CosmeticFallback';

/**
 * Visionneuse 3D interactive d'un cosmétique (P1-08c). Module chargé à la demande (React.lazy) :
 * three et React Three Fiber restent hors du bundle initial. Passer par `CosmeticPreview`.
 */

const VIEW_ANGLE = 0.6; // radians, vue de trois quarts

function Controls({ distance, autoRotate, interactive }: { distance: number; autoRotate: boolean; interactive: boolean }) {
  const { camera, gl, invalidate } = useThree();
  const controlsRef = React.useRef<OrbitControls | null>(null);

  React.useEffect(() => {
    const controls = new OrbitControls(camera, gl.domElement);
    const { min, max } = getZoomLimits(distance);
    controls.enablePan = false;
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.minDistance = min;
    controls.maxDistance = max;
    controls.enabled = interactive;
    controls.enableZoom = interactive;
    controls.autoRotate = autoRotate;
    controls.autoRotateSpeed = 1.2;
    const onChange = () => invalidate();
    controls.addEventListener('change', onChange);
    controlsRef.current = controls;
    return () => {
      controls.removeEventListener('change', onChange);
      controls.dispose();
      controlsRef.current = null;
    };
  }, [camera, gl, distance, autoRotate, interactive, invalidate]);

  useFrame(() => {
    controlsRef.current?.update();
  });
  return null;
}

function Model({
  url,
  animate,
  onReady,
  onError,
}: {
  url: string;
  animate: boolean;
  onReady: () => void;
  onError: (error: unknown) => void;
}) {
  const [instance, setInstance] = React.useState<ModelInstance | null>(null);
  const { invalidate } = useThree();

  React.useEffect(() => {
    let alive = true;
    gltfCache.acquire(url).then(
      gltf => {
        if (!alive) return;
        setInstance(instantiate(gltf));
        onReady();
      },
      error => {
        if (alive) onError(error);
      }
    );
    return () => {
      alive = false;
      gltfCache.release(url);
    };
    // onReady / onError volontairement hors dépendances : seul le changement de modèle recharge.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url]);

  const fit = React.useMemo(() => {
    if (!instance) return null;
    const box = new Box3().setFromObject(instance.scene);
    return computeFitTransform({ min: box.min.toArray(), max: box.max.toArray() });
  }, [instance]);

  const mixer = React.useMemo(() => {
    if (!instance || !animate || instance.animations.length === 0) return null;
    const m = new AnimationMixer(instance.scene as Object3D);
    const idle = instance.animations.find(c => c.name === 'Idle') ?? instance.animations[0];
    m.clipAction(idle).play();
    return m;
  }, [instance, animate]);

  React.useEffect(() => () => {
    mixer?.stopAllAction();
  }, [mixer]);

  React.useEffect(() => {
    invalidate();
  }, [fit, invalidate]);

  useFrame((_, delta) => {
    mixer?.update(Math.min(delta, 0.1));
  });

  if (!instance || !fit) return null;
  return (
    <group scale={fit.scale} position={fit.offset}>
      <primitive object={instance.scene} />
    </group>
  );
}

export interface CosmeticViewerProps {
  item: CosmeticItemMetadata;
  interactive?: boolean;
  className?: string;
}

export default function CosmeticViewer({ item, interactive = true, className }: CosmeticViewerProps) {
  const quality = React.useMemo(() => getViewerQuality(readViewerEnvironment()), []);
  const [status, setStatus] = React.useState<'loading' | 'ready' | 'error'>('loading');
  const distance = getCameraDistance();
  const animated = quality.animate || quality.autoRotate;

  React.useEffect(() => {
    setStatus('loading');
  }, [item.modelPath]);

  if (status === 'error') return <CosmeticFallback item={item} reason="error" className={className} />;

  return (
    <div
      className={`relative h-full w-full overflow-hidden rounded-xl bg-[#0d1020] ${className ?? ''}`}
      role="img"
      aria-label={`Aperçu 3D : ${item.name}${interactive ? '. Glisser pour tourner, molette ou pincement pour zoomer.' : ''}`}
      data-viewer-status={status}
    >
      <Canvas
        dpr={quality.dpr}
        frameloop={animated ? 'always' : 'demand'}
        gl={{ antialias: quality.antialias, powerPreference: quality.powerPreference, alpha: false }}
        camera={{
          fov: CAMERA_FOV,
          near: 0.05,
          far: 100,
          position: [Math.sin(VIEW_ANGLE) * distance, distance * 0.18, Math.cos(VIEW_ANGLE) * distance],
        }}
        onCreated={({ gl }) => {
          gl.domElement.addEventListener('webglcontextlost', event => {
            event.preventDefault();
            setStatus('error');
          });
        }}
      >
        <color attach="background" args={['#0d1020']} />
        <hemisphereLight args={[0xbcd7ff, 0x202030, 1.4]} />
        <directionalLight position={[3, 5, 4]} intensity={2.2} />
        <directionalLight position={[-4, 2, -3]} intensity={1} color={0x7dd3fc} />
        <Model
          key={item.modelPath}
          url={item.modelPath}
          animate={quality.animate}
          onReady={() => setStatus('ready')}
          onError={error => {
            console.error(`[COSMETIC VIEWER] Échec du chargement de ${item.modelPath}`, error);
            setStatus('error');
          }}
        />
        <Controls distance={distance} autoRotate={quality.autoRotate && interactive} interactive={interactive} />
      </Canvas>
      {status === 'loading' && (
        <div className="pointer-events-none absolute inset-0">
          <CosmeticFallback item={item} reason="loading" />
        </div>
      )}
    </div>
  );
}
