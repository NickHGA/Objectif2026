import { useMemo, useState, type ReactNode } from 'react';
import { DailyNote } from '../types';
import { X, CheckCircle2, Circle, Clock, Swords } from 'lucide-react';
import { formatDate, getTodayDate } from '../utils/dateUtils';
import { buildCalendarDay, type CalendarInput } from '../utils/calendarModel';

/** Libellés français des humeurs (mêmes termes que DailyNoteModal). */
const MOOD_LABELS: Record<string, string> = { great: 'Excellent', good: 'Bien', okay: 'Correct', bad: 'Difficile' };

interface DayDetailModalProps {
    date: string;
    /** Collections V3 (P2-03), mêmes données que la vue Calendrier. */
    data: CalendarInput;
    onClose: () => void;
    onSaveNote: (date: string, mood: DailyNote['mood'], note: string) => void;
    /** Jour local courant (tests) ; par défaut, celui du navigateur. */
    today?: string;
}

function DaySection({ title, empty, items }: { title: string; empty: string; items: ReactNode[] }) {
    return (
        <section>
            <h3 className="text-sm font-semibold text-gray-400 uppercase tracking-wider mb-3">{title}</h3>
            {items.length > 0
                ? <ul className="space-y-2 text-sm">{items}</ul>
                : <p className="text-sm text-gray-500 italic">{empty}</p>}
        </section>
    );
}

export function DayDetailModal({ date, data, onClose, onSaveNote, today }: DayDetailModalProps) {
    const day = useMemo(() => buildCalendarDay(data, date, today ?? getTodayDate()), [data, date, today]);
    const journal = day.journal[0];
    const dayNote: DailyNote | undefined = journal
        ? { id: journal.entryId, date, mood: journal.mood || 'good', note: journal.reflection, createdAt: '' }
        : undefined;
    const [isEditingNote, setIsEditingNote] = useState(false);
    const [noteText, setNoteText] = useState(dayNote?.note || '');
    const [mood, setMood] = useState<DailyNote['mood']>(dayNote?.mood || 'good');

    const formattedDate = formatDate(date);

    const handleSave = () => {
        onSaveNote(date, mood, noteText);
        setIsEditingNote(false);
    };

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4">
            <div className="bg-background rounded-2xl border border-white/10 max-w-lg w-full max-h-[90vh] overflow-hidden flex flex-col transition-colors duration-500">
                {/* Header */}
                <div className="p-6 border-b border-white/10 flex items-center justify-between">
                    <div>
                        <h2 className="text-xl font-bold text-white">{formattedDate}</h2>
                        <p className="text-sm text-gray-400">Détails de la journée</p>
                    </div>
                    <button
                        onClick={onClose}
                        className="p-2 rounded-lg hover:bg-white/5 transition-colors"
                    >
                        <X className="w-5 h-5 text-white" />
                    </button>
                </div>

                <div className="flex-1 overflow-y-auto p-6 space-y-8">
                    {/* Note Section */}
                    <section>
                        <div className="flex items-center justify-between mb-4">
                            <h3 className="text-sm font-semibold text-gray-400 uppercase tracking-wider">Journal</h3>
                            {!isEditingNote && (
                                <button
                                    onClick={() => setIsEditingNote(true)}
                                    className="text-xs text-primary hover:underline"
                                >
                                    {dayNote ? 'Modifier' : 'Ajouter'}
                                </button>
                            )}
                        </div>

                        {isEditingNote ? (
                            <div className="space-y-4">
                                <div className="flex gap-2">
                                    {(['great', 'good', 'okay', 'bad'] as const).map(m => (
                                        <button
                                            key={m}
                                            onClick={() => setMood(m)}
                                            className={`text-2xl p-2 rounded-lg border-2 transition-all ${mood === m ? 'border-primary bg-primary/10' : 'border-white/5 bg-white/5'}`}
                                        >
                                            {m === 'great' ? '🤩' : m === 'good' ? '😊' : m === 'okay' ? '😐' : '😔'}
                                        </button>
                                    ))}
                                </div>
                                <textarea
                                    value={noteText}
                                    onChange={(e) => setNoteText(e.target.value)}
                                    className="w-full bg-white/5 border border-white/10 rounded-lg p-3 text-sm text-white focus:outline-none focus:border-primary h-24 resize-none"
                                    placeholder="Écris tes réflexions..."
                                />
                                <div className="flex gap-2">
                                    <button onClick={() => setIsEditingNote(false)} className="flex-1 py-2 text-xs text-gray-400 hover:bg-white/5 rounded-lg border border-white/10 transition-colors">Annuler</button>
                                    <button onClick={handleSave} className="flex-1 py-2 text-xs bg-primary text-white rounded-lg font-semibold hover:bg-primary/80 transition-colors">Enregistrer</button>
                                </div>
                            </div>
                        ) : dayNote ? (
                            <div className="p-4 rounded-xl bg-white/5 border border-white/10">
                                <div className="flex items-center gap-3 mb-2">
                                    <span className="text-2xl">{dayNote.mood === 'great' ? '🤩' : dayNote.mood === 'good' ? '😊' : dayNote.mood === 'okay' ? '😐' : '😔'}</span>
                                    <span className="font-semibold text-white">{MOOD_LABELS[dayNote.mood as string] ?? dayNote.mood}</span>
                                </div>
                                <p className="text-sm text-gray-300 italic">"{dayNote.note}"</p>
                            </div>
                        ) : (
                            <p className="text-sm text-gray-500 italic">Aucune note enregistrée pour ce jour.</p>
                        )}
                    </section>

                    {/* Éléments du jour (P2-03, données V3) */}
                    <DaySection title="Habitudes faites" empty="Aucune habitude validée ce jour-là." items={day.habits.map(h => (
                        <li key={h.habitId} className="flex items-center gap-3">
                            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                            <span className="text-white">{h.name}</span>
                        </li>
                    ))} />

                    <DaySection title="Tâches" empty="Aucune échéance ni tâche terminée ce jour-là." items={day.tasks.map(t => (
                        <li key={`${t.taskId}-${t.kind}`} className="flex items-center gap-3">
                            {t.completed
                                ? <CheckCircle2 className="w-4 h-4 text-amber-400 shrink-0" />
                                : <Circle className={`w-4 h-4 shrink-0 ${t.overdue ? 'text-red-400' : 'text-amber-400'}`} />}
                            <span className="text-white flex-1 min-w-0 break-words">{t.name}</span>
                            <span className={`text-xs shrink-0 ${t.overdue ? 'text-red-400' : 'text-gray-400'}`}>
                                {t.kind === 'completed' ? `Terminée (échéance ${t.deadline})` : t.completed ? 'Échéance · terminée' : t.overdue ? 'Échéance dépassée' : 'Échéance'}
                            </span>
                        </li>
                    ))} />

                    <DaySection title="Quêtes quotidiennes" empty="Aucune quête quotidienne acceptée ou reportée ce jour-là." items={day.quests.map(q => (
                        <li key={`${q.questId}-${q.rolloverIndex}`} className="flex items-center gap-3">
                            <Swords className="w-4 h-4 text-cyan-400 shrink-0" />
                            <span className="text-white flex-1 min-w-0 break-words">{q.title} <span className="text-xs text-gray-400">· rang {q.rank}</span></span>
                            <span className="text-xs text-gray-400 shrink-0">
                                {q.kind === 'accepted' ? 'Acceptée' : `Reportée (${q.rolloverIndex}/${q.rolloverCount})`}
                            </span>
                        </li>
                    ))} />

                    <DaySection title="Sessions" empty="Aucune session ce jour-là." items={day.sessions.map(s => (
                        <li key={s.sessionId} className="flex items-center gap-3">
                            <Clock className="w-4 h-4 text-sky-400 shrink-0" />
                            <span className="text-white flex-1 min-w-0 break-words">{s.title}</span>
                            {s.durationMinutes !== null && <span className="text-xs text-gray-400 shrink-0">{s.durationMinutes} min</span>}
                        </li>
                    ))} />
                </div>

                {/* Footer */}
                <div className="p-6 border-t border-white/10 bg-white/[0.02]">
                    <button
                        onClick={onClose}
                        className="w-full py-3 rounded-xl bg-primary hover:bg-primary/80 text-white font-semibold transition-all"
                    >
                        Fermer
                    </button>
                </div>
            </div>
        </div>
    );
}
