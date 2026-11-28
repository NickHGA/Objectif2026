import { AlertTriangle, ShieldAlert, Download } from 'lucide-react';
import type { StorageLoadReport } from '../storage/storageTransaction';

interface StorageStatusBannerProps {
  report: StorageLoadReport;
  onOpenSettings: () => void;
}

/**
 * Bandeau d'état des données (P0-05). Affiché seulement quand le chargement n'a pas été normal :
 * - degraded : données affichées mais incohérentes, lecture seule, rien n'a été effacé ;
 * - reset_after_quarantine : données illisibles mises de côté, application repartie de zéro.
 */
export function StorageStatusBanner({ report, onOpenSettings }: StorageStatusBannerProps) {
  if (report.status !== 'degraded' && report.status !== 'reset_after_quarantine') {
    return null;
  }

  const isDegraded = report.status === 'degraded';
  const Icon = isDegraded ? AlertTriangle : ShieldAlert;
  const title = isDegraded ? 'Mode lecture seule' : 'Données illisibles mises de côté';
  const message = isDegraded
    ? 'Des incohérences ont été détectées dans tes données. Rien n\'a été effacé, mais les modifications sont bloquées pour les protéger. Exporte une sauvegarde depuis les paramètres.'
    : 'Tes données enregistrées étaient illisibles : elles ont été conservées à part (quarantaine), sans être supprimées, et AURA a redémarré avec des données neuves. Tu peux les exporter depuis les paramètres.';
  const writeFailed = report.issues.some(i => i.startsWith('INITIAL_WRITE_FAILED'));

  return (
    <div
      role="alert"
      className="sticky top-0 z-40 border-b border-amber-500/40 bg-amber-950/90 text-amber-100 backdrop-blur-sm"
    >
      <div className="mx-auto flex max-w-6xl flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          <Icon className="mt-0.5 h-5 w-5 shrink-0 text-amber-400" aria-hidden="true" />
          <div className="space-y-1">
            <p className="text-sm font-black uppercase tracking-wide">{title}</p>
            <p className="text-xs leading-relaxed text-amber-100/90">{message}</p>
            {writeFailed && (
              <p className="text-xs font-bold text-amber-300">
                L'espace de stockage du navigateur semble plein : les nouvelles données pourraient ne pas être enregistrées.
              </p>
            )}
          </div>
        </div>
        <button
          type="button"
          onClick={onOpenSettings}
          className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl border border-amber-400/60 px-4 py-2 text-xs font-black uppercase tracking-widest text-amber-100 transition-colors hover:bg-amber-400/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
        >
          <Download className="h-4 w-4" aria-hidden="true" />
          Sauvegarder mes données
        </button>
      </div>
    </div>
  );
}
