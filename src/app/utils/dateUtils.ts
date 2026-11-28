/**
 * Dates calendaires locales.
 *
 * Une « clé de jour » est une chaîne "YYYY-MM-DD" exprimée dans le fuseau du joueur (celui du navigateur
 * par défaut). Les instants (timestamp, completedAt, createdAt, *Utc) restent en ISO UTC via toISOString().
 * Aucune fonction ici ne suppose qu'un jour fait 24 h : l'arithmétique se fait sur des jours calendaires.
 */

/** Fuseau IANA du navigateur (ex. "Europe/Paris"). */
export const getLocalTimeZone = (): string => {
  return Intl.DateTimeFormat().resolvedOptions().timeZone;
};

/** Clé de jour "YYYY-MM-DD" de l'instant `date` dans le fuseau `timeZone` (fuseau du navigateur par défaut). */
export const toLocalDateKey = (date: Date = new Date(), timeZone?: string): string => {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const get = (type: string) => parts.find(p => p.type === type)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
};

/**
 * Clé de jour locale d'un instant ISO (ex. completedAt). Retourne null si l'instant est absent ou invalide.
 * À utiliser à la place de `iso.startsWith(clé)`, qui compare un jour UTC à un jour local.
 */
export const isoToLocalDateKey = (iso: string | undefined | null, timeZone?: string): string | null => {
  if (!iso) return null;
  const time = Date.parse(iso);
  if (isNaN(time)) return null;
  return toLocalDateKey(new Date(time), timeZone);
};

/** Numéro de jour calendaire absolu d'une clé "YYYY-MM-DD" (indépendant de tout fuseau). */
const dateKeyToDayNumber = (dateKey: string): number => {
  const [y, m, d] = dateKey.slice(0, 10).split('-').map(Number);
  return Math.floor(Date.UTC(y, m - 1, d) / 86400000);
};

/** Ajoute `days` jours calendaires à une clé "YYYY-MM-DD". */
export const addDaysToDateKey = (dateKey: string, days: number): string => {
  const [y, m, d] = dateKey.slice(0, 10).split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
};

export const getTodayDate = (): string => {
  return toLocalDateKey(new Date());
};

export const formatDate = (dateStr: string): string => {
  const today = getTodayDate();

  if (dateStr === today) {
    return 'Aujourd\'hui';
  } else if (dateStr === addDaysToDateKey(today, -1)) {
    return 'Hier';
  } else {
    // Clé de jour lue comme une date calendaire (et non comme minuit UTC)
    const [y, m, d] = dateStr.slice(0, 10).split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('fr-FR', {
      timeZone: 'UTC',
      weekday: 'long',
      day: 'numeric',
      month: 'long'
    });
  }
};

/** Écart absolu en jours calendaires entre deux clés "YYYY-MM-DD". */
export const getDaysDifference = (date1: string, date2: string): number => {
  return Math.abs(dateKeyToDayNumber(date2) - dateKeyToDayNumber(date1));
};

/** Les `days` derniers jours locaux, du plus ancien au jour courant inclus. */
export const getDateRange = (days: number): string[] => {
  const dates: string[] = [];
  const today = getTodayDate();

  for (let i = days - 1; i >= 0; i--) {
    dates.push(addDaysToDateKey(today, -i));
  }

  return dates;
};
