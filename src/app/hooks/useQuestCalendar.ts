import { useEffect, useRef } from 'react';
import type { StorageVersioned } from '../storage/types';
import type { StorageLoadReport } from '../storage/storageTransaction';
import { processQuestCalendar, msUntilNextLocalMidnight } from '../utils/questCalendar';

type SetStorage = (
  updater: (prev: StorageVersioned) => StorageVersioned
) => Promise<{ success: boolean; error?: string }>;

/**
 * Déclencheurs du traitement calendaire des quêtes (P1-02) : chargement, retour sur l'onglet,
 * minuit local. Le traitement lui-même (processQuestCalendar) est idempotent et ne dépend que de
 * l'instant : ces déclencheurs ne sont qu'une commodité, jamais la source de vérité.
 *
 * Une simulation sur une copie de l'état affiché évite d'écrire quand il n'y a rien à faire ; la
 * transaction réelle recalcule sur le stockage relu sur disque. En mode dégradé (lecture seule),
 * rien n'est tenté.
 */
export function useQuestCalendar(storage: StorageVersioned, setStorage: SetStorage, loadReport: StorageLoadReport) {
  const storageRef = useRef(storage);
  storageRef.current = storage;
  const degradedRef = useRef(loadReport.status === 'degraded');
  degradedRef.current = loadReport.status === 'degraded';

  useEffect(() => {
    let midnightTimer: ReturnType<typeof setTimeout> | undefined;
    let running = false;

    const run = async (trigger: string) => {
      if (degradedRef.current || running) return;
      const nowUtc = new Date().toISOString();
      const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
      const dryRun = processQuestCalendar(JSON.parse(JSON.stringify(storageRef.current)), nowUtc, timeZone);
      if (dryRun.changes === 0) return;

      running = true;
      try {
        const res = await setStorage(prev => {
          processQuestCalendar(prev, nowUtc, timeZone);
          return prev;
        });
        if (res.success) {
          console.info(`[QUEST CALENDAR] ${trigger} : ${dryRun.carried.length} reportée(s), ${dryRun.expired.length} expirée(s), ${dryRun.archived.length} archivée(s)`);
        }
      } finally {
        running = false;
      }
    };

    const scheduleMidnight = () => {
      // +1 s de marge pour être sûr d'avoir franchi minuit local
      midnightTimer = setTimeout(() => {
        run('minuit local');
        scheduleMidnight();
      }, msUntilNextLocalMidnight() + 1000);
    };

    const onVisibility = () => {
      if (document.visibilityState === 'visible') run('retour sur l\'onglet');
    };

    run('chargement');
    scheduleMidnight();
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      if (midnightTimer) clearTimeout(midnightTimer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [setStorage]);
}
