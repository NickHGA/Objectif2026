import * as React from 'react';
import type { CosmeticItemMetadata } from '../../config/assets';
import { CosmeticFallback } from './CosmeticFallback';
import { isWebGLAvailable } from './viewerConfig';

/**
 * Point d'entrée léger de l'aperçu 3D (P1-08c). N'importe pas three : la visionneuse est
 * chargée à la demande, dans un chunk séparé, au premier aperçu affiché.
 * Secours 2D : pendant le chargement, sans WebGL, si le chunk ou le modèle échoue.
 */

const CosmeticViewer = React.lazy(() => import('./CosmeticViewer'));

class ViewerErrorBoundary extends React.Component<
  { fallback: React.ReactNode; children: React.ReactNode },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: unknown) {
    console.error('[COSMETIC VIEWER] Erreur de la visionneuse 3D', error);
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

export interface CosmeticPreviewProps {
  item: CosmeticItemMetadata;
  /** Rotation et zoom à la souris ou au toucher (désactivé pour un simple aperçu). */
  interactive?: boolean;
  className?: string;
}

export function CosmeticPreview({ item, interactive = true, className }: CosmeticPreviewProps) {
  if (!isWebGLAvailable()) {
    return <CosmeticFallback item={item} reason="no-webgl" className={className} />;
  }
  const fallback = <CosmeticFallback item={item} reason="error" className={className} />;
  return (
    <ViewerErrorBoundary key={item.id} fallback={fallback}>
      <React.Suspense fallback={<CosmeticFallback item={item} reason="loading" className={className} />}>
        <CosmeticViewer item={item} interactive={interactive} className={className} />
      </React.Suspense>
    </ViewerErrorBoundary>
  );
}
