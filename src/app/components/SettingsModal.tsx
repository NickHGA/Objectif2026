import { useEffect, useState, type ReactNode } from 'react';
import { AppSettings, Theme } from '../types';
import { X, Bell, BellOff, Palette, Check, Settings, Clock, Database } from 'lucide-react';
import { THEMES } from '../utils/themeUtils';
import { motion, AnimatePresence } from 'framer-motion';
import { DataSafetyPanel } from './DataSafetyPanel';
import { formatAppVersion } from '../config/appVersion';
import { SystemButton } from './system';
import { cn } from './ui/utils';
import type { StorageLoadReport } from '../storage/storageTransaction';
import type { StorageVersioned } from '../storage/types';

interface SettingsModalProps {
  settings: AppSettings;
  onSave: (settings: AppSettings) => void;
  onClose: () => void;
  loadReport: StorageLoadReport;
  onImportData: (storage: StorageVersioned) => Promise<{ success: boolean; error?: string }>;
}

/** Titre de section des réglages : icône + libellé Orbitron, avec description optionnelle. */
export function SettingsSection({ icon, title, description, id, children }: {
  icon: ReactNode; title: string; description?: string; id?: string; children: ReactNode;
}) {
  return (
    <section className="space-y-3" aria-labelledby={id}>
      <div className="flex items-start gap-3">
        <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-[#00E5FF]/25 bg-[#00E5FF]/10 text-[#00E5FF]">
          {icon}
        </span>
        <div className="min-w-0">
          <h3 id={id} className="font-orbitron text-xs font-black uppercase tracking-wider text-[#E2E8F0]">{title}</h3>
          {description && <p className="mt-0.5 text-xs text-[#94A3B8]">{description}</p>}
        </div>
      </div>
      {children}
    </section>
  );
}

export function SettingsModal({ settings, onSave, onClose, loadReport, onImportData }: SettingsModalProps) {
  const [localSettings, setLocalSettings] = useState(settings);

  const handleSave = () => {
    onSave(localSettings);
    onClose();
  };

  // Échap ferme la fenêtre sans enregistrer
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const requestNotificationPermission = async () => {
    if ('Notification' in window) {
      const permission = await Notification.requestPermission();
      if (permission === 'granted') {
        setLocalSettings({ ...localSettings, notifications: true });
      }
    }
  };

  const notificationsOn = !!localSettings.notifications;

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4">
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        onClick={onClose}
        className="absolute inset-0 bg-[#070912]/80 backdrop-blur-md"
      />

      <motion.div
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-title"
        initial={{ opacity: 0, y: 24 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: 24 }}
        transition={{ duration: 0.2, ease: 'easeOut' }}
        className="relative flex max-h-[92vh] w-full flex-col overflow-hidden rounded-t-2xl border border-[rgba(56,189,248,0.25)] bg-gradient-to-b from-[#121629]/98 via-[#0D1020]/98 to-[#070912]/99 text-[#F8FAFC] shadow-[0_0_40px_rgba(0,0,0,0.85),0_0_24px_rgba(0,229,255,0.12)] sm:max-w-xl sm:rounded-2xl"
      >
        {/* Ligne néon supérieure et repères d'angles (style System) */}
        <div className="pointer-events-none absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-transparent via-[#00E5FF]/60 to-transparent" />
        <div className="pointer-events-none absolute left-2 top-2 h-1.5 w-1.5 rounded-full bg-[#00E5FF] opacity-60" />
        <div className="pointer-events-none absolute right-2 top-2 h-1.5 w-1.5 rounded-full bg-[#00E5FF] opacity-60" />

        {/* En-tête */}
        <div className="flex items-center justify-between gap-3 border-b border-[rgba(56,189,248,0.18)] bg-[#121629]/60 px-5 py-4 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="rounded-lg border border-white/10 bg-[#070912]/80 p-2 text-[#00E5FF]">
              <Settings className="h-5 w-5" />
            </div>
            <div>
              <h2 id="settings-title" className="font-orbitron text-base font-black uppercase tracking-wider text-[#00E5FF]">Paramètres</h2>
              <p className="text-xs text-[#94A3B8]">Apparence, rappels et sauvegarde</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer les paramètres"
            className="rounded-lg p-2 text-[#94A3B8] transition-colors hover:bg-white/10 hover:text-[#F8FAFC] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00E5FF]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Corps */}
        <div className="flex-1 space-y-7 overflow-y-auto px-5 py-6 sm:px-6">
          {/* Thème */}
          <SettingsSection id="settings-theme" icon={<Palette className="h-4 w-4" />} title="Thème" description="L'ambiance visuelle de l'application.">
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2" role="radiogroup" aria-labelledby="settings-theme">
              {(Object.entries(THEMES) as [Theme, typeof THEMES[Theme]][]).map(([key, theme]) => {
                const selected = localSettings.theme === key;
                return (
                  <button
                    key={key}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    onClick={() => setLocalSettings({ ...localSettings, theme: key })}
                    className={cn(
                      'group flex items-center gap-3 rounded-xl border p-2.5 text-left transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00E5FF]',
                      selected
                        ? 'border-[#00E5FF]/70 bg-[#00E5FF]/10 shadow-[0_0_16px_rgba(0,229,255,0.15)]'
                        : 'border-[#1E293B] bg-[#0D1020]/60 hover:border-[#00E5FF]/30'
                    )}
                  >
                    {/* Aperçu miniature : fond + couleurs principale et secondaire */}
                    <span
                      className="relative flex h-10 w-14 shrink-0 items-end gap-1 overflow-hidden rounded-lg border border-white/10 p-1.5"
                      style={{ background: theme.background }}
                      aria-hidden="true"
                    >
                      <span className="h-full w-2 rounded-sm" style={{ backgroundColor: theme.primary }} />
                      <span className="h-2/3 w-2 rounded-sm" style={{ backgroundColor: theme.secondary }} />
                      <span className="h-1/3 w-2 rounded-sm" style={{ backgroundColor: theme.accent }} />
                    </span>
                    <span className={cn('flex-1 text-sm font-bold leading-tight', selected ? 'text-[#F8FAFC]' : 'text-[#CBD5E1]')}>
                      {theme.name}
                    </span>
                    <span
                      className={cn(
                        'flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition-colors',
                        selected ? 'border-[#00E5FF] bg-[#00E5FF] text-[#070912]' : 'border-[#334155]'
                      )}
                    >
                      {selected && <Check className="h-3 w-3" strokeWidth={3} />}
                    </span>
                  </button>
                );
              })}
            </div>
          </SettingsSection>

          <div className="h-px bg-gradient-to-r from-transparent via-[rgba(56,189,248,0.25)] to-transparent" />

          {/* Notifications */}
          <SettingsSection id="settings-notif" icon={notificationsOn ? <Bell className="h-4 w-4" /> : <BellOff className="h-4 w-4" />} title="Notifications" description="Un rappel quotidien pour garder ta série.">
            <div className="rounded-xl border border-[#1E293B] bg-[#0D1020]/60">
              <div className="flex items-center justify-between gap-4 p-4">
                <div>
                  <p className="text-sm font-bold text-[#F8FAFC]">Rappels quotidiens</p>
                  <p className="text-xs text-[#94A3B8]">{notificationsOn ? 'Activés' : 'Désactivés'}</p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={notificationsOn}
                  aria-label="Rappels quotidiens"
                  onClick={() => {
                    if (!notificationsOn) {
                      requestNotificationPermission();
                    } else {
                      setLocalSettings({ ...localSettings, notifications: false });
                    }
                  }}
                  className={cn(
                    'relative h-7 w-12 shrink-0 rounded-full border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00E5FF]',
                    notificationsOn ? 'border-[#00E5FF]/60 bg-[#00E5FF]/80 shadow-[0_0_12px_rgba(0,229,255,0.35)]' : 'border-[#334155] bg-[#1E293B]'
                  )}
                >
                  <motion.span
                    animate={{ x: notificationsOn ? 22 : 2 }}
                    transition={{ duration: 0.15 }}
                    className="absolute left-0 top-[3px] h-5 w-5 rounded-full bg-white shadow-md"
                  />
                </button>
              </div>

              <AnimatePresence initial={false}>
                {notificationsOn && (
                  <motion.div
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: 'auto', opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    className="overflow-hidden"
                  >
                    <label className="flex items-center justify-between gap-4 border-t border-[#1E293B] p-4">
                      <span className="flex items-center gap-2 text-sm text-[#CBD5E1]">
                        <Clock className="h-4 w-4 text-[#94A3B8]" /> Heure du rappel
                      </span>
                      <input
                        type="time"
                        value={localSettings.notificationTime || '20:00'}
                        onChange={(e) => setLocalSettings({ ...localSettings, notificationTime: e.target.value })}
                        className="rounded-lg border border-[#334155] bg-[#070912] px-3 py-2 font-orbitron text-sm font-bold text-[#F8FAFC] [color-scheme:dark] focus:border-[#00E5FF]/60 focus:outline-none focus:ring-2 focus:ring-[#00E5FF]/20"
                      />
                    </label>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </SettingsSection>

          <div className="h-px bg-gradient-to-r from-transparent via-[rgba(56,189,248,0.25)] to-transparent" />

          {/* Sauvegarde des données (P0-05) */}
          <SettingsSection id="data-safety-title" icon={<Database className="h-4 w-4" />} title="Mes données" description="Exporte ou restaure ta progression.">
            <DataSafetyPanel loadReport={loadReport} onImport={onImportData} />
          </SettingsSection>
        </div>

        {/* Pied : version installée (F-02) + actions */}
        <div className="flex flex-col-reverse gap-3 border-t border-[rgba(56,189,248,0.18)] bg-[#0D1020]/80 px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <p className="text-center font-mono text-[10px] text-[#64748B] sm:text-left" data-testid="app-version">
            {formatAppVersion()}
          </p>
          <div className="flex gap-2">
            <SystemButton variant="ghost" size="lg" onClick={onClose} className="flex-1 sm:flex-none">
              Annuler
            </SystemButton>
            <SystemButton variant="primary" size="lg" onClick={handleSave} className="flex-1 sm:flex-none">
              Enregistrer
            </SystemButton>
          </div>
        </div>
      </motion.div>
    </div>
  );
}
