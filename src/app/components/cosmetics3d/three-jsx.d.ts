/**
 * React Three Fiber 8 déclare ses éléments JSX (group, primitive, lumières…) dans l'espace global
 * `JSX`, alors que les types React 19 du projet lisent `React.JSX`. Ce pont les rend visibles.
 */
import type { ThreeElements } from '@react-three/fiber';

declare module 'react' {
  namespace JSX {
    interface IntrinsicElements extends ThreeElements {}
  }
}
