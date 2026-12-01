import { ArrowLeft, ChevronLeft, ChevronRight } from 'lucide-react';
import { useMemo, useState } from 'react';
import { format } from 'date-fns';
import { fr } from 'date-fns/locale';
import { getTodayDate } from '../utils/dateUtils';
import { buildCalendarMonth, shiftMonth, type CalendarDay, type CalendarInput } from '../utils/calendarModel';

interface CalendarViewProps {
  /** Collections V3 lues par le modèle (P2-03). */
  data: CalendarInput;
  onNavigate: (view: 'dashboard') => void;
  onSelectDate: (date: string) => void;
  /** Jour local courant (tests) ; par défaut, celui du navigateur. */
  today?: string;
}

/** Une pastille par type d'élément présent ce jour (P2-03). */
export const CALENDAR_LEGEND = [
  { key: 'habits', label: 'Habitudes faites', dot: 'bg-emerald-400' },
  { key: 'tasks', label: 'Tâches (échéance ou terminée)', dot: 'bg-amber-400' },
  { key: 'journal', label: 'Journal', dot: 'bg-fuchsia-400' },
  { key: 'quests', label: 'Quêtes quotidiennes', dot: 'bg-cyan-400' },
  { key: 'sessions', label: 'Sessions', dot: 'bg-sky-500' },
] as const;

// Semaine commençant le lundi (locale fr de date-fns, weekStartsOn = 1).
const WEEKDAYS = Array.from({ length: 7 }, (_, i) =>
  format(new Date(2026, 0, 5 + i), 'EEEEEE', { locale: fr }).replace('.', '')
);

const dayLabel = (day: CalendarDay): string => {
  const parts: string[] = [];
  if (day.habits.length) parts.push(`${day.habits.length} habitude(s)`);
  if (day.tasks.length) parts.push(`${day.tasks.length} tâche(s)`);
  if (day.journal.length) parts.push('journal');
  if (day.quests.length) parts.push(`${day.quests.length} quête(s)`);
  if (day.sessions.length) parts.push(`${day.sessions.length} session(s)`);
  return parts.length ? parts.join(', ') : 'aucun élément';
};

export function CalendarView({ data, onNavigate, onSelectDate, today: todayProp }: CalendarViewProps) {
  const today = todayProp ?? getTodayDate();
  const [todayYear, todayMonth] = today.split('-').map(Number);
  const [shown, setShown] = useState({ year: todayYear, month: todayMonth });

  const view = useMemo(
    () => buildCalendarMonth(data, shown.year, shown.month, today),
    [data, shown.year, shown.month, today]
  );
  const monthName = format(new Date(shown.year, shown.month - 1, 1), 'LLLL yyyy', { locale: fr });
  const isCurrentMonth = shown.year === todayYear && shown.month === todayMonth;

  return (
    <div className="min-h-screen bg-background text-foreground transition-colors duration-500">
      <div className="sticky top-0 z-10 bg-background/80 backdrop-blur-sm border-b border-white/10">
        <div className="max-w-2xl mx-auto px-1 sm:px-4 py-3 flex items-center justify-between gap-0.5 sm:gap-2">
          <button
            onClick={() => onNavigate('dashboard')}
            aria-label="Retour au tableau de bord"
            className="shrink-0 min-w-11 min-h-11 flex items-center justify-center rounded-lg hover:bg-white/5 transition-colors"
          >
            <ArrowLeft className="w-6 h-6" />
          </button>
          <div className="flex flex-1 min-w-0 items-center justify-center">
            <button
              onClick={() => setShown(s => shiftMonth(s.year, s.month, -1))}
              aria-label="Mois précédent"
              className="shrink-0 min-w-11 min-h-11 flex items-center justify-center rounded-lg hover:bg-white/5 transition-colors"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>
            <h1 className="min-w-0 truncate text-sm sm:text-xl font-bold capitalize text-center" aria-live="polite">{monthName}</h1>
            <button
              onClick={() => setShown(s => shiftMonth(s.year, s.month, 1))}
              aria-label="Mois suivant"
              className="shrink-0 min-w-11 min-h-11 flex items-center justify-center rounded-lg hover:bg-white/5 transition-colors"
            >
              <ChevronRight className="w-5 h-5" />
            </button>
          </div>
          <button
            onClick={() => setShown({ year: todayYear, month: todayMonth })}
            disabled={isCurrentMonth}
            className="shrink-0 min-h-11 px-2 text-xs sm:text-sm rounded-lg border border-white/10 hover:bg-white/5 transition-colors disabled:opacity-40"
          >
            Aujourd'hui
          </button>
        </div>
      </div>

      <div className="max-w-2xl mx-auto px-2 sm:px-4 py-4">
        <ul className="mb-4 flex flex-wrap gap-x-4 gap-y-2 justify-center text-xs" aria-label="Légende">
          {CALENDAR_LEGEND.map(item => (
            <li key={item.key} className="flex items-center gap-1.5">
              <span className={`w-2.5 h-2.5 rounded-full ${item.dot}`} />
              <span className="text-gray-400">{item.label}</span>
            </li>
          ))}
        </ul>

        <div className="bg-white/5 rounded-xl p-1.5 sm:p-4 border border-white/10" role="grid" aria-label={`Calendrier ${monthName}`}>
          <div className="grid grid-cols-7 gap-1 mb-1" role="row">
            {WEEKDAYS.map(d => (
              <div key={d} role="columnheader" className="text-center text-xs text-gray-400 font-semibold py-1 capitalize">
                {d}
              </div>
            ))}
          </div>

          {view.weeks.map(week => (
            <div key={week[0].date} className="grid grid-cols-7 gap-1 mb-1" role="row">
              {week.map(cell => {
                const { day } = cell;
                const overdue = day.tasks.some(t => t.overdue);
                return (
                  <button
                    key={cell.date}
                    role="gridcell"
                    data-date={cell.date}
                    onClick={() => onSelectDate(cell.date)}
                    aria-label={`${cell.date} : ${dayLabel(day)}`}
                    aria-current={cell.isToday ? 'date' : undefined}
                    className={`min-h-11 aspect-square rounded-lg border transition-colors flex flex-col items-center justify-center gap-1 hover:bg-white/10 ${
                      cell.inMonth ? 'bg-white/5 border-white/10' : 'bg-transparent border-transparent opacity-40'
                    } ${cell.isToday ? 'ring-2 ring-blue-500' : ''} ${overdue ? 'border-red-500/60' : ''}`}
                  >
                    <span className={`text-sm leading-none ${cell.isToday ? 'font-bold text-blue-400' : 'text-white'}`}>
                      {Number(cell.date.slice(8))}
                    </span>
                    {day.total > 0 && (
                      <span className="flex flex-wrap justify-center gap-0.5 max-w-full px-0.5" aria-hidden="true">
                        {CALENDAR_LEGEND.filter(l => day[l.key].length > 0).map(l => (
                          <span key={l.key} className={`w-1.5 h-1.5 rounded-full ${l.dot}`} />
                        ))}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
