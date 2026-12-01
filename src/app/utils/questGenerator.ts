import type { StorageVersioned } from '../storage/types';
import type { Quest, QuestCriterion, QuestRank, QuestType } from '../types/quests';
import { toLocalDateKey, isoToLocalDateKey, addDaysToDateKey } from './dateUtils';
import { calculateExpectedNativeXp, validateQuestCalibration, validateQuestInvariants } from './questValidation';
import { MAX_ACTIVE_MAIN_QUESTS } from './questLifecycle';
import { processQuestCalendar, type QuestCalendarReport } from './questCalendar';
import { applyQuestDifficulty, getCurrentDifficulty, DIFFICULTY_LEVELS, type DifficultyUpdate } from './questDifficulty';
import { generateLegendaryProposals } from './legendaryQuests';

/**
 * Générateur déterministe de propositions de quêtes (mission P1-04).
 *
 * Aucun appel externe, aucune part d'aléatoire : la sortie ne dépend que du stockage, de l'instant et
 * du fuseau. Les propositions sont toujours réalisables (entité existante, tâche ouverte, projet actif
 * et non terminé), sans doublon avec une quête en cours, et leur récompense est validée avant d'être
 * présentée. L'acceptation reste une décision explicite du joueur (questLifecycle.acceptQuest).
 *
 * Décisions appliquées :
 * - A4 : 2 propositions quotidiennes par jour ; 1 principale proposée par projet actif ;
 *   aucune nouvelle principale quand 2 principales sont déjà actives ;
 * - A7 : Éclats d'Aura par rang : E 5, D 10, C 20, B 40 ;
 * - A3 / A3-b : une proposition refusée n'est pas reproposée dans le même cycle (jour local pour les
 *   quotidiennes, semaine ISO locale pour les principales), et peut l'être au cycle suivant.
 * - P2-01 : le niveau de difficulté (E à B, utils/questDifficulty.ts) fixe le rang ET l'effort des
 *   nouvelles propositions : quotidiennes groupées « N habitudes » / « N tâches » (N = 1 à 4) et
 *   principales de 2 à 5 progressions. Le rang d'une proposition reflète l'effort réellement demandé.
 * - P1-08f : quêtes légendaires (utils/legendaryQuests.ts), une par palier de rang atteint.
 */

export const DAILY_PROPOSALS_PER_DAY = 2;
export { MAX_ACTIVE_MAIN_QUESTS };

export const AURA_SHARDS_BY_RANK: Record<QuestRank, number> = { E: 5, D: 10, C: 20, B: 40 };

/**
 * Bonus d'XP au-delà de l'XP natif attendu, par rang.
 * Valeurs validées par le propriétaire du produit le 2026-11-28.
 * La calibration (annoncé >= natif attendu) reste garantie quelle que soit la valeur, tant qu'elle est >= 0.
 */
export const BONUS_XP_BY_RANK: Record<QuestRank, number> = { E: 10, D: 20, C: 40, B: 80 };

const RECENT_DAYS = 14;

/** P2-01 : occurrences demandées par niveau (quotidiennes groupées). */
export const DAILY_COUNT_BY_LEVEL: Record<QuestRank, number> = { E: 1, D: 2, C: 3, B: 4 };
/** P2-01 : progressions demandées par une quête principale, par niveau (D = 3, valeur historique). */
export const MAIN_ADVANCES_BY_LEVEL: Record<QuestRank, number> = { E: 2, D: 3, C: 4, B: 5 };

/** Rang reflétant l'effort réel d'une quotidienne groupée de `count` occurrences. */
function rankForDailyCount(count: number): QuestRank {
  return DIFFICULTY_LEVELS[Math.max(0, Math.min(count, DIFFICULTY_LEVELS.length) - 1)];
}

/** Rang reflétant l'effort réel d'une principale de `advances` progressions. */
function rankForMainAdvances(advances: number): QuestRank {
  let rank: QuestRank = 'E';
  for (const level of DIFFICULTY_LEVELS) if (advances >= MAIN_ADVANCES_BY_LEVEL[level]) rank = level;
  return rank;
}

// ==========================================
// 1. CALENDRIER : SEMAINE ISO ET MINUIT LOCAL
// ==========================================

/** Semaine ISO "YYYY-Www" d'une clé de jour "YYYY-MM-DD" (semaine du lundi au dimanche, semaine 1 = celle du premier jeudi). */
export function isoWeekKey(dateKey: string): string {
  const [y, m, d] = dateKey.slice(0, 10).split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  const isoDay = (date.getUTCDay() + 6) % 7; // lundi = 0
  const thursday = new Date(Date.UTC(y, m - 1, d - isoDay + 3));
  const isoYear = thursday.getUTCFullYear();
  const jan4 = new Date(Date.UTC(isoYear, 0, 4));
  const jan4IsoDay = (jan4.getUTCDay() + 6) % 7;
  const firstThursday = Date.UTC(isoYear, 0, 4 - jan4IsoDay + 3);
  const week = 1 + Math.round((thursday.getTime() - firstThursday) / (7 * 86400000));
  return `${isoYear}-W${String(week).padStart(2, '0')}`;
}

function timeZoneOffsetMs(instant: number, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).formatToParts(new Date(instant));
  const get = (t: string) => Number(parts.find(p => p.type === t)?.value);
  const asUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second'));
  return asUtc - Math.floor(instant / 1000) * 1000;
}

/** Instant UTC (ISO) du prochain minuit local dans `timeZone`, jours de 23 h et 25 h compris. */
export function nextLocalMidnightUtc(nowUtc: string, timeZone: string): string {
  const now = Date.parse(nowUtc);
  const tomorrow = addDaysToDateKey(toLocalDateKey(new Date(now), timeZone), 1);
  const [y, m, d] = tomorrow.split('-').map(Number);
  const wallClock = Date.UTC(y, m - 1, d, 0, 0, 0);
  let candidate = wallClock - timeZoneOffsetMs(wallClock, timeZone);
  candidate = wallClock - timeZoneOffsetMs(candidate, timeZone);
  return new Date(candidate).toISOString();
}

// ==========================================
// 2. EMPREINTE ET ÉTAT DES QUÊTES EXISTANTES
// ==========================================

/** Empreinte stable d'une proposition : type + critères (action, cible, domaine, seuil), triés. */
export function questFingerprint(quest: Pick<Quest, 'type' | 'criteria'>): string {
  const crits = (quest.criteria || [])
    .map(c => [c.actionType, c.constraints?.targetEntityId ?? '', c.constraints?.domain ?? '', c.targetCount].join('|'))
    .sort();
  return `${quest.type}::${crits.join('&&')}`;
}

function hashString(s: string): string {
  let h = 0x811c9dc5; // FNV-1a 32 bits
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

function isLiveProposal(q: Quest, now: number): boolean {
  if (q.status !== 'proposed') return false;
  if (q.legendaryTier) return true; // P1-08f : une légendaire proposée reste en cours, même reportée
  if (!q.proposalExpiresAtUtc) return true;
  const exp = Date.parse(q.proposalExpiresAtUtc);
  return isNaN(exp) || now < exp;
}

// ==========================================
// 3. CANDIDATS
// ==========================================

interface Candidate {
  type: QuestType;
  title: string;
  description: string;
  rank: QuestRank;
  criterion: Omit<QuestCriterion, 'id' | 'contributions'>;
  score: number;
  diversityKey: string;
  sortKey: string;
}

function dailyCandidates(storage: StorageVersioned, todayLocal: string, level: QuestRank): Candidate[] {
  const out: Candidate[] = [];
  const recentFrom = addDaysToDateKey(todayLocal, -RECENT_DAYS);

  // P2-01 : au-dessus du niveau E, quotidiennes groupées (N occurrences distinctes), prioritaires.
  const wanted = DAILY_COUNT_BY_LEVEL[level];
  if (wanted >= 2) {
    const habitsLeft = (storage.habits || []).filter(h => h?.id && !(storage.habitLogs || []).some(
      l => l.habitId === h.id && l.date === todayLocal && l.completed
    )).length;
    const habitCount = Math.min(wanted, habitsLeft);
    if (habitCount >= 2) {
      out.push({
        type: 'daily',
        title: `Discipline : ${habitCount} habitudes`,
        description: `Valide ${habitCount} habitudes (une validation par habitude et par jour).`,
        rank: rankForDailyCount(habitCount),
        criterion: {
          category: 'xp_funded', actionType: 'complete_habit',
          constraints: {}, targetCount: habitCount, unitLabel: 'validation',
        },
        score: 100,
        diversityKey: 'group:habits',
        sortKey: 'group:habits',
      });
    }
    const openTasks = (storage.tasks || []).filter(t => t?.id && !t.completed).length;
    const taskCount = Math.min(wanted, openTasks);
    if (taskCount >= 2) {
      out.push({
        type: 'daily',
        title: `Contrats en série : ${taskCount} tâches`,
        description: `Accomplis ${taskCount} tâches.`,
        rank: rankForDailyCount(taskCount),
        criterion: {
          category: 'xp_funded', actionType: 'complete_task',
          constraints: {}, targetCount: taskCount, unitLabel: 'tâche',
        },
        score: 100,
        diversityKey: 'group:tasks',
        sortKey: 'group:tasks',
      });
    }
  }

  for (const habit of storage.habits || []) {
    if (!habit?.id) continue;
    const doneToday = (storage.habitLogs || []).some(l => l.habitId === habit.id && l.date === todayLocal && l.completed);
    if (doneToday) continue;
    const recent = (storage.habitLogs || []).filter(
      l => l.habitId === habit.id && l.completed && l.date >= recentFrom && l.date < todayLocal
    ).length;
    out.push({
      type: 'daily',
      title: `Rituel du jour : ${habit.name}`,
      description: `Valide ton habitude « ${habit.name} » aujourd'hui.`,
      rank: 'E',
      criterion: {
        category: 'xp_funded', actionType: 'complete_habit',
        constraints: { targetEntityId: habit.id, domain: habit.domain },
        targetCount: 1, unitLabel: 'validation',
      },
      score: 2 + recent, // une habitude pratiquée récemment est une proposition réaliste
      diversityKey: `domain:${habit.domain}`,
      sortKey: `habit:${habit.id}`,
    });
  }

  for (const task of storage.tasks || []) {
    if (!task?.id || task.completed) continue;
    const dueSoon = !!task.deadline && task.deadline <= addDaysToDateKey(todayLocal, 2);
    out.push({
      type: 'daily',
      title: `Contrat : ${task.name}`,
      description: `Accomplis la tâche « ${task.name} ».`,
      rank: 'E',
      criterion: {
        category: 'xp_funded', actionType: 'complete_task',
        constraints: { targetEntityId: task.id, domain: task.domain },
        targetCount: 1, unitLabel: 'tâche',
      },
      score: dueSoon ? 3 : 1,
      diversityKey: `domain:${task.domain}`,
      sortKey: `task:${task.id}`,
    });
  }

  // Sessions de focus (P1-06) : proposées seulement si le joueur en a fait récemment ; durée minimale
  // alignée sur ce qu'il a réellement tenu (25 min au plus, par paliers de 5 min).
  const recentSessions = (storage.sessions || []).filter(se => {
    const day = isoToLocalDateKey(se?.endTime || se?.startTime);
    return !!day && day >= recentFrom && day <= todayLocal && typeof se.duration === 'number' && se.duration >= 1;
  });
  if (recentSessions.length > 0) {
    const longest = Math.max(...recentSessions.map(se => se.duration as number));
    const minutes = longest >= 25 ? 25 : Math.max(5, Math.floor(longest / 5) * 5);
    out.push({
      type: 'daily',
      title: `Session de focus : ${minutes} min`,
      description: `Termine une session de focus d'au moins ${minutes} minutes.`,
      rank: 'E',
      criterion: {
        category: 'action_only', actionType: 'complete_session',
        constraints: { minDurationMinutes: minutes }, targetCount: 1, unitLabel: 'session',
      },
      score: 2 + recentSessions.length,
      diversityKey: 'focus',
      sortKey: 'session',
    });
  }

  const journalToday = (storage.journalEntries || []).some(j => j.date === todayLocal);
  if (!journalToday) {
    out.push({
      type: 'daily',
      title: 'Chronique du chasseur',
      description: 'Écris ton journal du jour.',
      rank: 'E',
      criterion: {
        category: 'xp_funded', actionType: 'write_journal',
        constraints: {}, targetCount: 1, unitLabel: 'entrée',
      },
      score: 1,
      diversityKey: 'journal',
      sortKey: 'journal',
    });
  }

  return out;
}

function mainCandidates(storage: StorageVersioned, level: QuestRank): Candidate[] {
  const out: Candidate[] = [];
  for (const project of storage.projects || []) {
    if (!project?.id || project.status !== 'active') continue;
    const progression = typeof project.progression === 'number' ? project.progression : 0;
    const remaining = Math.floor(100 - progression);
    if (remaining < 1) continue; // projet terminé : aucune progression possible
    const target = Math.min(MAIN_ADVANCES_BY_LEVEL[level], remaining);
    out.push({
      type: 'main',
      title: `Expédition : ${project.name}`,
      description: `Fais progresser le projet « ${project.name} » ${target} fois.`,
      rank: rankForMainAdvances(target),
      criterion: {
        category: 'action_only', actionType: 'advance_project',
        constraints: { targetEntityId: project.id, domain: project.domain },
        targetCount: target, unitLabel: 'progression',
      },
      score: 1,
      diversityKey: `project:${project.id}`,
      sortKey: `project:${project.id}`,
    });
  }
  return out;
}

// ==========================================
// 4. GÉNÉRATION
// ==========================================

export interface GenerationOptions {
  /** Tests uniquement : ignore le repère « déjà généré pour ce cycle » des quotidiennes. */
  ignoreCycleMarker?: boolean;
}

function buildQuest(c: Candidate, cycleKey: string, nowUtc: string, timeZone: string, todayLocal: string): Quest {
  const criteria: QuestCriterion[] = [{ id: 'c1', contributions: [], ...c.criterion }];
  const draft = { type: c.type, criteria };
  const expected = calculateExpectedNativeXp(criteria);
  const quest: Quest = {
    id: `quest-${c.type}-${cycleKey}-${hashString(questFingerprint(draft))}`,
    title: c.title,
    description: c.description,
    type: c.type,
    rank: c.rank,
    status: 'proposed',
    criteria,
    reward: {
      totalAnnouncedXp: expected + BONUS_XP_BY_RANK[c.rank],
      auraShards: AURA_SHARDS_BY_RANK[c.rank],
    },
    createdAtUtc: nowUtc,
    lastProcessedDateLocal: todayLocal,
    rolloverCount: 0,
    timezone: timeZone,
    generationCycleKey: cycleKey,
  };
  if (c.type === 'daily') {
    quest.proposalExpiresAtUtc = nextLocalMidnightUtc(nowUtc, timeZone);
  }
  return quest;
}

/**
 * Calcule les propositions du cycle courant, sans modifier le stockage.
 */
export function generateProposals(
  storage: StorageVersioned,
  nowUtc: string = new Date().toISOString(),
  timeZone: string = Intl.DateTimeFormat().resolvedOptions().timeZone,
  options: GenerationOptions = {}
): Quest[] {
  const now = Date.parse(nowUtc);
  if (!storage || isNaN(now)) return [];
  const todayLocal = toLocalDateKey(new Date(now), timeZone);
  const weekKey = isoWeekKey(todayLocal);
  const all = [...(storage.quests || []), ...(storage.archivedQuests || [])].filter(Boolean);
  const existingIds = new Set(all.map(q => q.id));
  const level = getCurrentDifficulty(storage);

  // Empreintes interdites : quêtes en cours (proposition encore valable, active, à réclamer)
  // et refus du cycle courant (jour local / semaine ISO locale)
  const blocked = new Set<string>();
  for (const q of storage.quests || []) {
    if (!q) continue;
    if (isLiveProposal(q, now) || q.status === 'active' || q.status === 'ready_to_claim') {
      blocked.add(questFingerprint(q));
    }
    if (q.status === 'declined' && q.declinedAtUtc) {
      const declinedDay = isoToLocalDateKey(q.declinedAtUtc, timeZone);
      if (!declinedDay) continue;
      const sameCycle = q.type === 'daily' ? declinedDay === todayLocal : isoWeekKey(declinedDay) === weekKey;
      if (sameCycle) blocked.add(questFingerprint(q));
    }
  }

  const proposals: Quest[] = [];
  const accept = (c: Candidate, cycleKey: string): boolean => {
    const quest = buildQuest(c, cycleKey, nowUtc, timeZone, todayLocal);
    const fp = questFingerprint(quest);
    if (blocked.has(fp) || existingIds.has(quest.id)) return false;
    if (!validateQuestCalibration(quest).isValid) return false;
    if (!validateQuestInvariants(quest, storage.xpEvents || []).isValid) return false;
    blocked.add(fp);
    existingIds.add(quest.id);
    proposals.push(quest);
    return true;
  };

  // Quotidiennes : une génération par jour local
  const dailyAlreadyGenerated = all.some(q => q.type === 'daily' && q.generationCycleKey === todayLocal);
  if (!dailyAlreadyGenerated || options.ignoreCycleMarker) {
    const ranked = dailyCandidates(storage, todayLocal, level)
      .sort((a, b) => b.score - a.score || a.sortKey.localeCompare(b.sortKey));
    const usedDiversity = new Set<string>();
    let count = 0;
    // 1er passage : diversité des domaines ; 2e passage : compléter si nécessaire
    for (const pass of [true, false]) {
      for (const c of ranked) {
        if (count >= DAILY_PROPOSALS_PER_DAY) break;
        if (pass && usedDiversity.has(c.diversityKey)) continue;
        if (c.criterion.constraints.targetEntityId && proposals.some(p => p.criteria[0].constraints?.targetEntityId === c.criterion.constraints.targetEntityId
          && p.criteria[0].actionType === c.criterion.actionType)) continue;
        if (accept(c, todayLocal)) {
          usedDiversity.add(c.diversityKey);
          count++;
        }
      }
    }
  }

  // Principales : une par projet actif sans principale en cours, dans la limite de 2 actives
  const activeMain = (storage.quests || []).filter(
    q => q && q.type === 'main' && !q.legendaryTier && (q.status === 'active' || q.status === 'ready_to_claim')
  ).length;
  if (activeMain < MAX_ACTIVE_MAIN_QUESTS) {
    const projectsWithMainInProgress = new Set(
      (storage.quests || [])
        .filter(q => q && q.type === 'main' && (isLiveProposal(q, now) || q.status === 'active' || q.status === 'ready_to_claim'))
        .flatMap(q => q.criteria.map(c => c.constraints?.targetEntityId).filter(Boolean) as string[])
    );
    for (const c of mainCandidates(storage, level).sort((a, b) => a.sortKey.localeCompare(b.sortKey))) {
      if (projectsWithMainInProgress.has(c.criterion.constraints.targetEntityId as string)) continue;
      accept(c, weekKey);
    }
  }

  // P1-08f : légendaires des paliers atteints (hors cycle : chacune n'est créée qu'une fois)
  proposals.push(...generateLegendaryProposals(storage, nowUtc, timeZone).filter(q => !existingIds.has(q.id)));

  return proposals;
}

/**
 * Génère et ajoute les propositions du cycle courant au stockage. Idempotent dans un même cycle.
 * Retourne les quêtes ajoutées.
 */
export function applyQuestGeneration(
  storage: StorageVersioned,
  nowUtc: string = new Date().toISOString(),
  timeZone: string = Intl.DateTimeFormat().resolvedOptions().timeZone
): Quest[] {
  const proposals = generateProposals(storage, nowUtc, timeZone);
  if (proposals.length > 0) {
    if (!Array.isArray(storage.quests)) storage.quests = [];
    storage.quests.push(...proposals);
  }
  return proposals;
}

export interface QuestCycleReport {
  calendar: QuestCalendarReport;
  difficulty: DifficultyUpdate;
  generated: Quest[];
  changes: number;
}

/**
 * Cycle complet, dans cet ordre : report / expiration / archivage (P1-02), difficulté (P2-01),
 * puis génération (P1-04, légendaires P1-08f).
 * Expirer d'abord garantit que les propositions de la veille ne bloquent pas celles du jour.
 */
export function runQuestCycle(
  storage: StorageVersioned,
  nowUtc: string = new Date().toISOString(),
  timeZone: string = Intl.DateTimeFormat().resolvedOptions().timeZone
): QuestCycleReport {
  const calendar = processQuestCalendar(storage, nowUtc, timeZone);
  // P2-01 : évaluation après les reports du jour et avant la génération
  const difficulty = applyQuestDifficulty(storage, nowUtc, timeZone);
  const generated = applyQuestGeneration(storage, nowUtc, timeZone);
  const difficultyChanges = (difficulty.initialized ? 1 : 0) + (difficulty.changed ? 1 : 0);
  return { calendar, difficulty, generated, changes: calendar.changes + difficultyChanges + generated.length };
}
