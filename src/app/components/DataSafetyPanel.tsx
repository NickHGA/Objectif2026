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
import { SystemButton } from './system';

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
 * Contenu de la section « Mes données » des paramètres (P0-05) : export, import validé avec aperçu et confirmation,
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
    <div className="space-y-3">
      <div
        className={
          loadReport.status === 'degraded'
            ? 'flex items-start gap-3 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3'
            : 'flex items-start gap-3 rounded-xl border border-[#1E293B] bg-[#0D1020]/60 p-3'
        }
      >
        {loadReport.status === 'degraded' ? (
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" aria-hidden="true" />
        ) : (
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#34D399]" aria-hidden="true" />
        )}
        <p className="text-xs leading-relaxed text-[#94A3B8]">
          Tes données ne sont enregistrées que dans ce navigateur. Exporte régulièrement une sauvegarde pour ne rien perdre.
          {loadReport.status === 'degraded' && ' Mode lecture seule : importer une sauvegarde valide permet de repartir d’un état sain.'}
        </p>
      </div>

      <div className="grid grid-cols-2 gap-2.5">
        <SystemButton variant="secondary" size="lg" onClick={handleExport} leftIcon={<Download className="h-4 w-4" aria-hidden="true" />}>
          Exporter
        </SystemButton>
        <SystemButton variant="secondary" size="lg" onClick={() => fileInputRef.current?.click()} leftIcon={<Upload className="h-4 w-4" aria-hidden="true" />}>
          Importer
        </SystemButton>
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
        <div role="alert" className="rounded-xl border border-red-500/40 bg-red-500/10 p-3 text-xs font-bold text-red-400">
          Fichier refusé : {describeStorageError(importError).message} <span className="opacity-70">({importError.split(':')[0]})</span>
        </div>
      )}

      {pending && s && (
        <div className="space-y-3 rounded-xl border border-[#00E5FF]/30 bg-[#00E5FF]/5 p-4">
          <p className="font-orbitron text-[11px] font-black uppercase tracking-wider text-[#00E5FF]">Aperçu de « {pending.fileName} »</p>
          <dl className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-xs">
            {([
              ['Habitudes', s.habits],
              ['Validations', s.habitLogs],
              ['Tâches', s.tasks],
              ['Projets', s.projects],
              ['Journal', s.journalEntries],
              ['XP total', s.totalXp],
              ['Quêtes', s.quests + s.archivedQuests],
              ["Éclats d'Aura", s.auraShards],
            ] as const).map(([label, value]) => (
              <div key={label} className="flex justify-between gap-2 border-b border-white/5 pb-1">
                <dt className="text-[#94A3B8]">{label}</dt>
                <dd className="font-bold tabular-nums text-[#F8FAFC]">{value}</dd>
              </div>
            ))}
          </dl>
          {pending.migratedFromV2 && (
            <p className="text-xs text-[#94A3B8]">Sauvegarde d'une ancienne version : elle sera convertie automatiquement.</p>
          )}
          <p className="flex items-start gap-2 text-xs font-bold text-amber-400">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            Tes données actuelles seront remplacées. Elles seront d'abord conservées en copie de sécurité dans ce navigateur.
          </p>
          <div className="flex gap-2">
            <SystemButton
              variant="ghost"
              disabled={busy}
              onClick={() => { setPending(null); if (fileInputRef.current) fileInputRef.current.value = ''; }}
              className="flex-1"
            >
              Annuler
            </SystemButton>
            <SystemButton variant="danger" loading={busy} onClick={handleConfirmImport} className="flex-1">
              {busy ? 'Import…' : 'Remplacer mes données'}
            </SystemButton>
          </div>
        </div>
      )}

      {(quarantines.length > 0 || preImports.length > 0) && (
        <div className="space-y-1 text-[11px] text-[#64748B]">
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
  );
}
