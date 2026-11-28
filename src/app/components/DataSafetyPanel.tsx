import { useRef, useState } from 'react';
import { Download, Upload, ShieldCheck, AlertTriangle } from 'lucide-react';
import { toast } from 'sonner';
import { STORAGE_KEY, type StorageLoadReport } from '../storage/storageTransaction';
import type { StorageVersioned } from '../storage/types';
import {
  buildStorageExport,
  buildExportFileName,
  parseStorageImport,
  savePreImportCopy,
  listQuarantinedStorage,
  listPreImportCopies,
  type StorageImportSummary,
} from '../storage/storageBackup';
import { describeStorageError } from '../utils/storageErrors';

interface DataSafetyPanelProps {
  loadReport: StorageLoadReport;
  onImport: (storage: StorageVersioned) => Promise<{ success: boolean; error?: string }>;
}

interface PendingImport {
  fileName: string;
  storage: StorageVersioned;
  summary: StorageImportSummary;
  migratedFromV2: boolean;
}

const formatSize = (chars: number) =>
  chars < 1024 ? `${chars} o` : `${(chars / 1024).toFixed(chars < 10240 ? 1 : 0)} Ko`;

/**
 * Section « Mes données » des paramètres (P0-05) : export, import validé avec aperçu et confirmation,
 * état des copies de sécurité. Aucune purge automatique.
 */
export function DataSafetyPanel({ loadReport, onImport }: DataSafetyPanelProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState<PendingImport | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const quarantines = listQuarantinedStorage();
  const preImports = listPreImportCopies();
  const quarantineSize = quarantines.reduce((n, q) => n + q.sizeChars, 0);

  const handleExport = () => {
    try {
      const content = buildStorageExport(localStorage.getItem(STORAGE_KEY));
      const blob = new Blob([content], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = buildExportFileName();
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      toast.success('Sauvegarde exportée', { description: 'Conserve ce fichier en lieu sûr.' });
    } catch (err: any) {
      console.error('[EXPORT] Échec de l\'export', err);
      toast.error('Export impossible', { description: err?.message || 'Erreur inconnue' });
    }
  };

  const handleFileChosen = async (file: File | undefined) => {
    setImportError(null);
    setPending(null);
    if (!file) return;
    const text = await file.text();
    const res = parseStorageImport(text);
    if (!res.ok) {
      console.warn('[IMPORT] Fichier refusé', res.error);
      setImportError(res.error);
      return;
    }
    setPending({ fileName: file.name, storage: res.storage, summary: res.summary, migratedFromV2: res.migratedFromV2 });
  };

  const handleConfirmImport = async () => {
    if (!pending) return;
    setBusy(true);
    try {
      // 1. Copie de sécurité du contenu actuel : si elle échoue, l'import n'a pas lieu.
      savePreImportCopy();
    } catch (err: any) {
      console.error('[IMPORT] Copie de sécurité impossible', err);
      toast.error('Import annulé', { description: 'Impossible de mettre tes données actuelles à l\'abri avant l\'import (espace plein ?). Rien n\'a été modifié.' });
      setBusy(false);
      return;
    }
    // 2. Remplacement par une transaction validée (structure + invariants).
    const res = await onImport(pending.storage);
    setBusy(false);
    if (res.success) {
      toast.success('Sauvegarde importée', { description: 'Tes anciennes données restent conservées en copie de sécurité.' });
      setPending(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
    // En cas d'échec, setStorage affiche déjà le message d'erreur.
  };

  const s = pending?.summary;

  return (
    <section className="space-y-4" aria-labelledby="data-safety-title">
      <h3 id="data-safety-title" className="text-xs font-black uppercase tracking-widest text-muted-foreground ml-1">
        Mes données
      </h3>

      <div className="rounded-3xl border-2 border-border bg-muted/30 p-5 space-y-4">
        <div className="flex items-start gap-3">
          {loadReport.status === 'degraded' ? (
            <AlertTriangle className="h-5 w-5 shrink-0 text-amber-500" aria-hidden="true" />
          ) : (
            <ShieldCheck className="h-5 w-5 shrink-0 text-primary" aria-hidden="true" />
          )}
          <p className="text-xs font-bold text-muted-foreground leading-relaxed">
            Tes données ne sont enregistrées que dans ce navigateur. Exporte régulièrement une sauvegarde pour ne rien perdre.
            {loadReport.status === 'degraded' && ' Mode lecture seule : importer une sauvegarde valide permet de repartir d\'un état sain.'}
          </p>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <button
            type="button"
            onClick={handleExport}
            className="inline-flex items-center justify-center gap-2 rounded-2xl bg-foreground px-4 py-3 text-xs font-black uppercase tracking-widest text-background transition-all active:scale-95"
          >
            <Download className="h-4 w-4" aria-hidden="true" />
            Exporter
          </button>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center justify-center gap-2 rounded-2xl border-2 border-border px-4 py-3 text-xs font-black uppercase tracking-widest text-foreground transition-all hover:bg-muted active:scale-95"
          >
            <Upload className="h-4 w-4" aria-hidden="true" />
            Importer
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="application/json,.json"
            className="hidden"
            aria-label="Choisir un fichier de sauvegarde à importer"
            onChange={(e) => handleFileChosen(e.target.files?.[0])}
          />
        </div>

        {importError && (
          <div role="alert" className="rounded-2xl border border-destructive/40 bg-destructive/10 p-3 text-xs font-bold text-destructive">
            Fichier refusé : {describeStorageError(importError).message} <span className="opacity-70">({importError.split(':')[0]})</span>
          </div>
        )}

        {pending && s && (
          <div className="space-y-3 rounded-2xl border-2 border-primary/30 bg-primary/5 p-4">
            <p className="text-xs font-black uppercase tracking-wide">Aperçu de « {pending.fileName} »</p>
            <ul className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs font-bold text-muted-foreground">
              <li>Habitudes : {s.habits}</li>
              <li>Validations : {s.habitLogs}</li>
              <li>Tâches : {s.tasks}</li>
              <li>Projets : {s.projects}</li>
              <li>Journal : {s.journalEntries}</li>
              <li>XP total : {s.totalXp}</li>
              <li>Quêtes : {s.quests + s.archivedQuests}</li>
              <li>Éclats d'Aura : {s.auraShards}</li>
            </ul>
            {pending.migratedFromV2 && (
              <p className="text-xs font-bold text-muted-foreground">Sauvegarde d'une ancienne version : elle sera convertie automatiquement.</p>
            )}
            <p className="text-xs font-bold text-amber-500">
              Tes données actuelles seront remplacées. Elles seront d'abord conservées en copie de sécurité dans ce navigateur.
            </p>
            <div className="flex gap-3">
              <button
                type="button"
                disabled={busy}
                onClick={() => { setPending(null); if (fileInputRef.current) fileInputRef.current.value = ''; }}
                className="flex-1 rounded-2xl border-2 border-border py-3 text-xs font-black uppercase tracking-widest text-muted-foreground transition-all hover:bg-muted disabled:opacity-50"
              >
                Annuler
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={handleConfirmImport}
                className="flex-1 rounded-2xl bg-primary py-3 text-xs font-black uppercase tracking-widest text-primary-foreground transition-all active:scale-95 disabled:opacity-50"
              >
                {busy ? 'Import…' : 'Remplacer mes données'}
              </button>
            </div>
          </div>
        )}

        {(quarantines.length > 0 || preImports.length > 0) && (
          <div className="space-y-1 text-xs font-bold text-muted-foreground">
            {quarantines.length > 0 && (
              <p>
                {quarantines.length} copie(s) de données illisibles conservée(s) ({formatSize(quarantineSize)}), jamais supprimée(s) automatiquement.
              </p>
            )}
            {preImports.length > 0 && (
              <p>{preImports.length} copie(s) de sécurité d'avant import conservée(s).</p>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
