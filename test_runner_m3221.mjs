/**
 * Runner de test d'intégration officiel AURA V3 (Mission M3.2.2.1)
 * Utilise Vite SSR loader pour tester DIRECTEMENT les vrais modules TypeScript :
 * 1. src/app/types/quests.ts
 * 2. src/app/storage/types.ts
 * 3. src/app/storage/migration.ts
 * 4. src/app/storage/storageTransaction.ts
 * 5. src/app/utils/questValidation.ts
 * 6. src/app/utils/xpClassifier.ts
 */
import { createServer } from 'vite';
import test, { after } from 'node:test';
import assert from 'node:assert/strict';

// Démarrage du serveur Vite en middleware mode
const viteServer = await createServer({
  server: { middlewareMode: true },
  optimizeDeps: { noDiscovery: true }
});

// Importation directe des modules TypeScript de production
const validationModule = await viteServer.ssrLoadModule('./src/app/utils/questValidation.ts');
const storageModule = await viteServer.ssrLoadModule('./src/app/storage/storageTransaction.ts');
const migrationModule = await viteServer.ssrLoadModule('./src/app/storage/migration.ts');
const xpModule = await viteServer.ssrLoadModule('./src/app/utils/xpClassifier.ts');
const actionIdentityModule = await viteServer.ssrLoadModule('./src/app/utils/actionIdentity.ts');

const {
  getCriterionActiveContributions,
  getCriterionProgress,
  isCriterionCompleted,
  areAllCriteriaCompleted,
  canTransitionToReadyToClaim,
  canClaimQuest,
  getExpectedNativeXpForAction,
  calculateExpectedNativeXp,
  validateQuestCalibration,
  validateQuestInvariants,
  validateStorageInvariants
} = validationModule;

const {
  STORAGE_KEY,
  STORAGE_BACKUP_KEY,
  STORAGE_QUARANTINE_PREFIX,
  validateStorageStructure,
  validateV2StorageStructure,
  isStorageValidV3,
  recoverOrGetInitialStorage,
  executeStorageMutation,
  quarantineCorruptedStorage,
  backupValidStorage
} = storageModule;

const { migrateV2ToV3, createInitialStorage } = migrationModule;
const { classifyXPEvent, isEventEligibleForCriteria } = xpModule;
const { generateActionOccurrenceId, validateActionIdFormat, parseActionOccurrenceId } = actionIdentityModule;

// Environnement Mock de LocalStorage et Web Locks pour Node.js
class VirtualBrowserEnvironment {
  constructor() {
    this.store = new Map();
    this.failSetItem = false;
    this.failBackup = false;
    this.failQuarantine = false;
    this.activeLocks = new Set();
    this.webLocksEnabled = true;

    const self = this;
    globalThis.window = globalThis;
    globalThis.localStorage = {
      getItem(key) {
        return self.store.get(key) || null;
      },
      setItem(key, value) {
        if (self.failSetItem && key === STORAGE_KEY) {
          throw new Error('QuotaExceededError: LocalStorage saturé');
        }
        if (self.failBackup && key === STORAGE_BACKUP_KEY) {
          throw new Error('QuotaExceededError: Échec écriture backup');
        }
        if (self.failQuarantine && key.startsWith(STORAGE_QUARANTINE_PREFIX)) {
          throw new Error('QuotaExceededError: Échec écriture quarantaine');
        }
        self.store.set(key, String(value));
      },
      removeItem(key) {
        self.store.delete(key);
      },
      clear() {
        self.store.clear();
      }
    };

    Object.defineProperty(globalThis, 'navigator', {
      value: {
        locks: {
          async request(name, callback) {
            if (!self.webLocksEnabled) throw new Error('WebLocksUnavailable');
            while (self.activeLocks.has(name)) {
              await new Promise(r => setTimeout(r, 5));
            }
            self.activeLocks.add(name);
            try {
              return await callback();
            } finally {
              self.activeLocks.delete(name);
            }
          }
        }
      },
      configurable: true,
      writable: true
    });
  }

  reset() {
    this.store.clear();
    this.failSetItem = false;
    this.failBackup = false;
    this.failQuarantine = false;
    this.activeLocks.clear();
    this.webLocksEnabled = true;
  }
}

const env = new VirtualBrowserEnvironment();

// ==========================================
// 1. TESTS DE VALIDATION DES INVARIANTS DES CRITÈRES ET QUÊTES
// ==========================================

test('QuestValidation : Rejet des quêtes avec critères vides', () => {
  const questNoCriteria = {
    id: 'q_empty',
    title: 'Quête Vide',
    description: 'Test',
    type: 'daily',
    rank: 'E',
    status: 'proposed',
    criteria: [],
    reward: { totalAnnouncedXp: 50, auraShards: 5 },
    createdAtUtc: '2026-11-18T10:00:00Z',
    lastProcessedDateLocal: '2026-11-18',
    rolloverCount: 0,
    timezone: 'UTC'
  };

  const res = validateQuestInvariants(questNoCriteria);
  assert.equal(res.isValid, false);
  assert.ok(res.errors.some(e => e.includes('au moins un critère')));
});

test('QuestValidation : Rejet de targetCount nul, négatif ou non entier', () => {
  const makeQuestWithTarget = (targetCount) => ({
    id: 'q_target',
    title: 'Quête Target',
    description: 'Test',
    type: 'daily',
    rank: 'E',
    status: 'proposed',
    criteria: [{
      id: 'c1',
      category: 'xp_funded',
      actionType: 'complete_habit',
      constraints: {},
      targetCount,
      contributions: [],
      unitLabel: 'fois'
    }],
    reward: { totalAnnouncedXp: 50, auraShards: 5 },
    createdAtUtc: '2026-11-18T10:00:00Z',
    lastProcessedDateLocal: '2026-11-18',
    rolloverCount: 0,
    timezone: 'UTC'
  });

  assert.equal(validateQuestInvariants(makeQuestWithTarget(0)).isValid, false);
  assert.equal(validateQuestInvariants(makeQuestWithTarget(-2)).isValid, false);
  assert.equal(validateQuestInvariants(makeQuestWithTarget(1.5)).isValid, false);
  assert.equal(validateQuestInvariants(makeQuestWithTarget(2)).isValid, true);
});

test('QuestValidation : Rejet des identifiants de critères dupliqués', () => {
  const questDuplicateCriteria = {
    id: 'q_dup_crit',
    title: 'Quête Dup Crit',
    description: 'Test',
    type: 'daily',
    rank: 'E',
    status: 'proposed',
    criteria: [
      { id: 'crit_common', category: 'xp_funded', actionType: 'complete_habit', constraints: {}, targetCount: 1, contributions: [], unitLabel: 'fois' },
      { id: 'crit_common', category: 'xp_funded', actionType: 'complete_task', constraints: {}, targetCount: 1, contributions: [], unitLabel: 'fois' }
    ],
    reward: { totalAnnouncedXp: 50, auraShards: 5 },
    createdAtUtc: '2026-11-18T10:00:00Z',
    lastProcessedDateLocal: '2026-11-18',
    rolloverCount: 0,
    timezone: 'UTC'
  };

  const res = validateQuestInvariants(questDuplicateCriteria);
  assert.equal(res.isValid, false);
  assert.ok(res.errors.some(e => e.includes('id dupliqué dans la quête : "crit_common"')));
});

test('QuestValidation : Mauvaise correspondance actionType / category rejetée', () => {
  const questMismatch = {
    id: 'q_mismatch',
    title: 'Mismatch',
    description: 'Test',
    type: 'daily',
    rank: 'E',
    status: 'proposed',
    criteria: [
      // complete_habit doit être xp_funded, pas action_only
      { id: 'c1', category: 'action_only', actionType: 'complete_habit', constraints: {}, targetCount: 1, contributions: [], unitLabel: 'fois' }
    ],
    reward: { totalAnnouncedXp: 50, auraShards: 5 },
    createdAtUtc: '2026-11-18T10:00:00Z',
    lastProcessedDateLocal: '2026-11-18',
    rolloverCount: 0,
    timezone: 'UTC'
  };

  const res = validateQuestInvariants(questMismatch);
  assert.equal(res.isValid, false);
  assert.ok(res.errors.some(e => e.includes('doit être catégorisé comme "xp_funded"')));
});

test('QuestValidation : Occurrence active dupliquée dans plusieurs critères de la même quête rejetée', () => {
  const questDuplicateOccurrence = {
    id: 'q_dup_occ',
    title: 'Dup Occurrence',
    description: 'Test',
    type: 'daily',
    rank: 'E',
    status: 'active',
    criteria: [
      {
        id: 'c1',
        category: 'xp_funded',
        actionType: 'complete_task',
        constraints: {},
        targetCount: 1,
        contributions: [{
          id: 'cb1',
          actionId: 'task:t1:2026-11-18T10:00:00Z',
          nativeXpEventId: 'ev1',
          contributedAtUtc: '2026-11-18T10:00:00Z',
          questId: 'q_dup_occ',
          criterionId: 'c1',
          status: 'active'
        }],
        unitLabel: 'tâche'
      },
      {
        id: 'c2',
        category: 'xp_funded',
        actionType: 'complete_task',
        constraints: {},
        targetCount: 1,
        contributions: [{
          id: 'cb2',
          actionId: 'task:t1:2026-11-18T10:00:00Z', // MÊME occurrence physique active dans c2 !
          nativeXpEventId: 'ev1',
          contributedAtUtc: '2026-11-18T10:00:00Z',
          questId: 'q_dup_occ',
          criterionId: 'c2',
          status: 'active'
        }],
        unitLabel: 'tâche'
      }
    ],
    reward: { totalAnnouncedXp: 60, auraShards: 5 },
    createdAtUtc: '2026-11-18T10:00:00Z',
    acceptedAtUtc: '2026-11-18T10:00:00Z',
    lastProcessedDateLocal: '2026-11-18',
    rolloverCount: 0,
    timezone: 'UTC'
  };

  const events = [{ id: 'ev1', type: 'task_completion', value: 25, timestamp: '2026-11-18T10:00:00Z' }];
  const res = validateQuestInvariants(questDuplicateOccurrence, events);
  assert.equal(res.isValid, false);
  assert.ok(res.errors.some(e => e.includes('déjà utilisée dans un autre critère de cette quête')));
});

test('QuestValidation : XPEvent inexistant ou de valeur nulle/négative rejeté', () => {
  const questMissingEvent = {
    id: 'q_missing_ev',
    title: 'Event Manquant',
    description: 'Test',
    type: 'daily',
    rank: 'E',
    status: 'active',
    criteria: [{
      id: 'c1',
      category: 'xp_funded',
      actionType: 'complete_habit',
      constraints: {},
      targetCount: 1,
      contributions: [{
        id: 'cb1',
        actionId: 'habit:h1:2026-11-18T10:00:00Z',
        nativeXpEventId: 'ev_ghost', // Non existant
        contributedAtUtc: '2026-11-18T10:00:00Z',
        questId: 'q_missing_ev',
        criterionId: 'c1',
        status: 'active'
      }],
      unitLabel: 'fois'
    }],
    reward: { totalAnnouncedXp: 50, auraShards: 5 },
    createdAtUtc: '2026-11-18T10:00:00Z',
    acceptedAtUtc: '2026-11-18T10:00:00Z',
    lastProcessedDateLocal: '2026-11-18',
    rolloverCount: 0,
    timezone: 'UTC'
  };

  const res1 = validateQuestInvariants(questMissingEvent, [{ id: 'ev_other', value: 15 }]);
  assert.equal(res1.isValid, false);
  assert.ok(res1.errors.some(e => e.includes('non retrouvé dans les événements XP')));

  const res2 = validateQuestInvariants(questMissingEvent, [{ id: 'ev_ghost', value: 0 }]);
  assert.equal(res2.isValid, false);
  assert.ok(res2.errors.some(e => e.includes('valeur nulle ou négative')));
});

test('QuestValidation : Dates invalides rejetées', () => {
  const questInvalidDate = {
    id: 'q_bad_date',
    title: 'Bad Date',
    description: 'Test',
    type: 'daily',
    rank: 'E',
    status: 'proposed',
    criteria: [{ id: 'c1', category: 'action_only', actionType: 'advance_project', constraints: {}, targetCount: 1, contributions: [], unitLabel: 'projet' }],
    reward: { totalAnnouncedXp: 50, auraShards: 5 },
    createdAtUtc: 'not-a-valid-date',
    lastProcessedDateLocal: '2026-11-18',
    rolloverCount: 0,
    timezone: 'UTC'
  };

  const res = validateQuestInvariants(questInvalidDate);
  assert.equal(res.isValid, false);
  assert.ok(res.errors.some(e => e.includes('createdAtUtc invalide')));
});

// ==========================================
// 2. TESTS DE CALIBRATION STRICTE DES RÉCOMPENSES XP
// ==========================================

test('QuestCalibration : Récompense égale ou supérieure à expectedNativeXp est valide', () => {
  const questEqual = {
    id: 'q_equal',
    criteria: [
      { id: 'c1', category: 'xp_funded', actionType: 'complete_task', targetCount: 2, contributions: [] } // 2 * 25 = 50 XP
    ],
    reward: { totalAnnouncedXp: 50, auraShards: 5 }
  };
  const resEqual = validateQuestCalibration(questEqual);
  assert.equal(resEqual.isValid, true);
  assert.equal(resEqual.expectedNativeXp, 50);
  assert.equal(resEqual.difference, 0);

  const questSuperior = {
    id: 'q_sup',
    criteria: [
      { id: 'c1', category: 'xp_funded', actionType: 'complete_task', targetCount: 2, contributions: [] } // 2 * 25 = 50 XP
    ],
    reward: { totalAnnouncedXp: 75, auraShards: 10 }
  };
  const resSup = validateQuestCalibration(questSuperior);
  assert.equal(resSup.isValid, true);
  assert.equal(resSup.expectedNativeXp, 50);
  assert.equal(resSup.difference, 25);
});

test('QuestCalibration : Récompense insuffisante (announcedRewardXp < expectedNativeXp) rejetée', () => {
  const questUndercalibrated = {
    id: 'q_under',
    criteria: [
      { id: 'c1', category: 'xp_funded', actionType: 'complete_task', targetCount: 2, contributions: [] } // 2 * 25 = 50 XP
    ],
    reward: { totalAnnouncedXp: 40, auraShards: 5 } // 40 < 50 !
  };
  const res = validateQuestCalibration(questUndercalibrated);
  assert.equal(res.isValid, false);
  assert.equal(res.expectedNativeXp, 50);
  assert.equal(res.announcedRewardXp, 40);
  assert.equal(res.difference, -10);
  assert.match(res.error, /CALIBRATION_ERROR.*inférieure/);
});

test('QuestCalibration : Critères action_only strictement exclus du calcul attendu', () => {
  const questWithActionOnly = {
    id: 'q_action_only',
    criteria: [
      { id: 'c1', category: 'xp_funded', actionType: 'complete_habit', targetCount: 1, contributions: [] }, // 15 XP
      { id: 'c2', category: 'action_only', actionType: 'advance_project', targetCount: 3, contributions: [] }, // 0 XP
      { id: 'c3', category: 'action_only', actionType: 'complete_session', targetCount: 2, contributions: [] }  // 0 XP
    ],
    reward: { totalAnnouncedXp: 20, auraShards: 5 } // 20 >= 15 -> valide !
  };

  const res = validateQuestCalibration(questWithActionOnly);
  assert.equal(res.isValid, true);
  assert.equal(res.expectedNativeXp, 15);
  assert.equal(res.difference, 5);
});

test('QuestCalibration : Changement ultérieur de la politique XP ne recalcule pas une quête acceptée', () => {
  // Une quête acceptée fige son totalAnnouncedXp
  const acceptedQuest = {
    id: 'q_frozen',
    status: 'active',
    criteria: [{ id: 'c1', category: 'xp_funded', actionType: 'complete_task', targetCount: 1, contributions: [] }],
    reward: { totalAnnouncedXp: 35, auraShards: 5 }
  };

  // La validation pure prend la récompense figée
  const calib = validateQuestCalibration(acceptedQuest);
  assert.equal(calib.isValid, true);
  assert.equal(calib.announcedRewardXp, 35);
  assert.equal(calib.expectedNativeXp, 25);
});

// ==========================================
// 3. TESTS DE PROGRESSION DÉRIVÉE PURE
// ==========================================

test('ProgressionDérivée : Progression et complétion calculées sans compteur mutable', () => {
  const criterion = {
    id: 'crit_test',
    category: 'xp_funded',
    actionType: 'complete_habit',
    constraints: {},
    targetCount: 2,
    contributions: [
      { id: 'cb1', actionId: 'a1', status: 'active' },
      { id: 'cb2', actionId: 'a2', status: 'revoked' }, // révoquée (ne doit pas compter)
      { id: 'cb3', actionId: 'a3', status: 'active' }
    ],
    unitLabel: 'fois'
  };

  assert.equal(getCriterionProgress(criterion), 2); // cb1 et cb3
  assert.equal(isCriterionCompleted(criterion), true); // 2 >= 2

  // Si cb3 est révoquée suite à décoche :
  criterion.contributions[2].status = 'revoked';
  assert.equal(getCriterionProgress(criterion), 1); // seulement cb1
  assert.equal(isCriterionCompleted(criterion), false); // 1 < 2
});

test('ProgressionDérivée : canTransitionToReadyToClaim et canClaimQuest respectent l\'état des critères', () => {
  const quest = {
    id: 'q_trans',
    status: 'active',
    criteria: [
      { id: 'c1', category: 'action_only', actionType: 'advance_project', constraints: {}, targetCount: 1, contributions: [{ id: 'cb1', status: 'active' }] },
      { id: 'c2', category: 'xp_funded', actionType: 'complete_task', constraints: {}, targetCount: 1, contributions: [] } // non complété
    ]
  };

  assert.equal(canTransitionToReadyToClaim(quest), false);

  // Compléter c2
  quest.criteria[1].contributions.push({ id: 'cb2', status: 'active' });
  assert.equal(canTransitionToReadyToClaim(quest), true);

  // canClaimQuest requiert le statut ready_to_claim
  assert.equal(canClaimQuest(quest), false);
  quest.status = 'ready_to_claim';
  assert.equal(canClaimQuest(quest), true);
});

// ==========================================
// 4. TESTS DE MIGRATION V2 VERS V3
// ==========================================

test('Migration : Migration V2 valide vers V3 complète et typée', () => {
  const v2Data = {
    version: 2,
    lastMigration: '2026-11-17T12:00:00.000Z',
    goals: [{ id: 'g1', title: 'Goal 1', domain: 'personal', type: 'weekly', startDate: '2026-11-17', endDate: '2026-11-24', status: 'active', milestones: [], targetRate: 80, priority: 'medium' }],
    habits: [{ id: 'h1', name: 'Habit 1', domain: 'sport', frequency: 'daily', objective: 1, unit: 'fois', color: '#fff', linkedGoalIds: [] }],
    habitLogs: [{ id: 'hl1', habitId: 'h1', date: '2026-11-17', completed: true }],
    tasks: [{ id: 't1', name: 'Task 1', domain: 'tech', completed: true, deadline: '2026-11-17' }],
    skills: [],
    learningPath: null,
    missions: [],
    missionAttempts: [],
    sessions: [],
    projects: [],
    journalEntries: [{ id: 'j1', date: '2026-11-17', mood: 'good', accomplishments: [], difficulties: [], learnings: [], reflection: 'Bien', nextDayGoals: [], createdAt: '2026-11-17T10:00:00Z' }],
    xpEvents: [
      { id: 'ev_historical_habit', type: 'habit_completion', value: 15, timestamp: '2026-11-17T10:00:00Z', relatedEntityType: 'habit', relatedEntityId: 'h1' },
      { id: 'ev_historical_ambiguous', type: 'habit_completion', value: 20, timestamp: '2026-11-17T11:00:00Z' }
    ],
    badges: [],
    settings: { theme: 'dark-default', notifications: false, notificationTime: null, showOnboarding: false },
    migration: { version: 2, timestamp: '2026-11-17T12:00:00.000Z', goalsMigrated: 1, badgesPreserved: 0, settingsMigrated: true }
  };

  const fixedTimestamp = '2026-11-18T02:00:00.000Z';
  const v3 = migrateV2ToV3(v2Data, fixedTimestamp);

  // Validation structurelle V3
  assert.equal(v3.version, 3);
  assert.equal(v3.lastMigration, fixedTimestamp);
  assert.equal(validateStorageStructure(v3), true);

  // Préservation intégrale des sources de vérité V2
  assert.equal(v3.goals.length, 1);
  assert.equal(v3.habits.length, 1);
  assert.equal(v3.habitLogs.length, 1);
  assert.equal(v3.tasks.length, 1);
  assert.equal(v3.journalEntries.length, 1);
  assert.equal(v3.xpEvents.length, 2);

  // Initialisation propre des collections V3
  assert.deepEqual(v3.quests, []);
  assert.deepEqual(v3.archivedQuests, []);
  assert.deepEqual(v3.questAllocations, []);
  assert.deepEqual(v3.cosmeticsInventory, { auraShards: 0, unlockedCosmeticIds: [], equipped: {} });

  // Événements historiques ambigus toujours inéligibles
  const evAmbiguous = v3.xpEvents.find(e => e.id === 'ev_historical_ambiguous');
  const classAmbiguous = classifyXPEvent(evAmbiguous, v3.tasks);
  assert.equal(classAmbiguous.isAmbiguous, true);
  assert.equal(isEventEligibleForCriteria(classAmbiguous), false);
});

test('Migration : Idempotence de migrateV2ToV3 sans duplication ni altération', () => {
  const initialV3 = createInitialStorage();
  initialV3.quests.push({
    id: 'q_existing',
    title: 'Existant',
    description: 'Test',
    type: 'daily',
    rank: 'E',
    status: 'active',
    criteria: [{ id: 'c1', category: 'action_only', actionType: 'advance_project', constraints: {}, targetCount: 1, contributions: [], unitLabel: 'p' }],
    reward: { totalAnnouncedXp: 50, auraShards: 5 },
    createdAtUtc: '2026-11-18T10:00:00Z',
    lastProcessedDateLocal: '2026-11-18',
    rolloverCount: 0,
    timezone: 'UTC'
  });

  const reMigrated = migrateV2ToV3(initialV3);
  assert.equal(reMigrated.version, 3);
  assert.equal(reMigrated.quests.length, 1);
  assert.equal(reMigrated.quests[0].id, 'q_existing');
});

test('StorageTransaction : Détection et migration transparente de V2 vers V3 sur disque avec sauvegarde', () => {
  env.reset();
  const v2OnDisk = {
    version: 2,
    lastMigration: '2026-11-17T12:00:00.000Z',
    goals: [],
    habits: [],
    habitLogs: [],
    tasks: [{ id: 't_v2', name: 'Tâche V2', domain: 'tech', completed: false, deadline: '2026-11-17' }],
    skills: [],
    sessions: [],
    projects: [],
    journalEntries: [],
    xpEvents: [{ id: 'ev_v2', type: 'habit_completion', value: 15, timestamp: '2026-11-17T10:00:00Z', relatedEntityType: 'habit', relatedEntityId: 'h1' }],
    badges: [],
    settings: { theme: 'dark-default', notifications: false, notificationTime: null, showOnboarding: false }
  };

  assert.equal(validateV2StorageStructure(v2OnDisk), true);
  env.store.set(STORAGE_KEY, JSON.stringify(v2OnDisk));

  // Récupération : doit migrer en V3 et écrire sur disque
  const loaded = recoverOrGetInitialStorage();
  assert.equal(loaded.version, 3);
  assert.equal(loaded.tasks.length, 1);
  assert.equal(loaded.tasks[0].id, 't_v2');
  assert.deepEqual(loaded.quests, []);

  // Vérifier sur disque que la clé contient désormais la version 3
  const diskData = JSON.parse(env.store.get(STORAGE_KEY));
  assert.equal(diskData.version, 3);
  assert.equal(validateStorageStructure(diskData), true);

  // Le backup a également été mis à jour
  const backupData = JSON.parse(env.store.get(STORAGE_BACKUP_KEY));
  assert.equal(backupData.version, 3);
});

test('StorageTransaction : Sauvegarde V2 préservée en cas d\'échec de migration V3', () => {
  env.reset();
  // Simuler un backup V2 valide
  const validV2Backup = {
    version: 2,
    lastMigration: '2026-11-17T12:00:00.000Z',
    goals: [],
    habits: [],
    habitLogs: [],
    tasks: [{ id: 't_backup_v2', name: 'Safe Task' }],
    xpEvents: [],
    settings: { theme: 'dark-default', notifications: false, notificationTime: null }
  };
  env.store.set(STORAGE_BACKUP_KEY, JSON.stringify(validV2Backup));

  // Storage principal corrompu
  env.store.set(STORAGE_KEY, '{invalid_v2_json_corrupted');

  const recovered = recoverOrGetInitialStorage();
  // Doit restaurer depuis le backup V2 et migrer vers V3 proprement
  assert.equal(recovered.version, 3);
  assert.equal(recovered.tasks[0].id, 't_backup_v2');
});

// ==========================================
// 5. TESTS D'ÉVOLUTION XP (JOURNAL & BONUS QUÊTES)
// ==========================================

test('XPClassifier : Nouveau type journal_completion formellement classé et admissible', () => {
  const newJournalEvent = {
    id: 'ev_j_v3',
    type: 'journal_completion',
    value: 20,
    timestamp: '2026-11-18T10:00:00Z',
    relatedEntityId: 'entry_101',
    relatedEntityType: 'journal'
  };

  const classification = classifyXPEvent(newJournalEvent);
  assert.equal(classification.entityType, 'journal');
  assert.equal(classification.isAmbiguous, false);
  assert.equal(classification.confidence, 'certain');
  assert.equal(classification.matchedEntityId, 'entry_101');
  assert.equal(isEventEligibleForCriteria(classification), true);
});

test('XPClassifier : Événement quest_bonus classé certain mais STRICTEMENT inéligible au matching', () => {
  const bonusEvent = {
    id: 'ev_bonus_1',
    type: 'quest_bonus',
    value: 25,
    timestamp: '2026-11-18T10:00:00Z',
    relatedEntityId: 'q_daily_1',
    relatedEntityType: 'quest'
  };

  const classification = classifyXPEvent(bonusEvent);
  assert.equal(classification.entityType, 'quest_bonus');
  assert.equal(classification.isAmbiguous, false);
  assert.equal(classification.confidence, 'certain');
  // Invariant absolu : jamais éligible pour financer d'autres quêtes !
  assert.equal(isEventEligibleForCriteria(classification), false);
});

// ==========================================
// 6. TESTS D'INTÉGRITÉ GLOBALE DU STOCKAGE V3 (validateStorageInvariants)
// ==========================================

test('StorageInvariants : Rejet d\'un stockage avec quête non calibrée', () => {
  const storage = createInitialStorage();
  storage.quests.push({
    id: 'q_bad_calib',
    title: 'Sous-calibrée',
    description: 'Test',
    type: 'daily',
    rank: 'E',
    status: 'proposed',
    criteria: [{ id: 'c1', category: 'xp_funded', actionType: 'complete_task', constraints: {}, targetCount: 2, contributions: [], unitLabel: 'tâche' }],
    reward: { totalAnnouncedXp: 30, auraShards: 5 }, // 30 < 2 * 25 (50)
    createdAtUtc: '2026-11-18T10:00:00Z',
    lastProcessedDateLocal: '2026-11-18',
    rolloverCount: 0,
    timezone: 'UTC'
  });

  const res = validateStorageInvariants(storage);
  assert.equal(res.isValid, false);
  assert.ok(res.errors.some(e => e.includes('CALIBRATION_ERROR')));
});

test('StorageInvariants : Rejet d\'un stockage avec identifiants de critères dupliqués', () => {
  const storage = createInitialStorage();
  storage.quests.push({
    id: 'q_dup_crit_storage',
    title: 'Dup Crit',
    description: 'Test',
    type: 'daily',
    rank: 'E',
    status: 'proposed',
    criteria: [
      { id: 'crit_dup', category: 'action_only', actionType: 'advance_project', constraints: {}, targetCount: 1, contributions: [], unitLabel: 'p' },
      { id: 'crit_dup', category: 'action_only', actionType: 'complete_session', constraints: {}, targetCount: 1, contributions: [], unitLabel: 's' }
    ],
    reward: { totalAnnouncedXp: 20, auraShards: 5 },
    createdAtUtc: '2026-11-18T10:00:00Z',
    lastProcessedDateLocal: '2026-11-18',
    rolloverCount: 0,
    timezone: 'UTC'
  });

  const res = validateStorageInvariants(storage);
  assert.equal(res.isValid, false);
  assert.ok(res.errors.some(e => e.includes('id dupliqué dans la quête : "crit_dup"')));
});

test('StorageInvariants : Rejet d\'une contribution xp_funded référençant un nativeXpEventId inexistant', () => {
  const storage = createInitialStorage();
  storage.xpEvents = [{ id: 'ev_real', type: 'task_completion', value: 25, timestamp: '2026-11-18T10:00:00Z' }];
  storage.quests.push({
    id: 'q_fake_xp',
    title: 'Fake XP',
    description: 'Test',
    type: 'daily',
    rank: 'E',
    status: 'active',
    criteria: [{
      id: 'c1',
      category: 'xp_funded',
      actionType: 'complete_task',
      constraints: {},
      targetCount: 1,
      contributions: [{
        id: 'cb1',
        actionId: 'occ_task_t1_uuid1',
        nativeXpEventId: 'ev_non_existent',
        contributedAtUtc: '2026-11-18T10:00:00Z',
        questId: 'q_fake_xp',
        criterionId: 'c1',
        status: 'active'
      }],
      unitLabel: 'tâche'
    }],
    reward: { totalAnnouncedXp: 50, auraShards: 5 },
    createdAtUtc: '2026-11-18T10:00:00Z',
    acceptedAtUtc: '2026-11-18T10:00:00Z',
    lastProcessedDateLocal: '2026-11-18',
    rolloverCount: 0,
    timezone: 'UTC'
  });

  const res = validateStorageInvariants(storage);
  assert.equal(res.isValid, false);
  assert.ok(res.errors.some(e => e.includes('non retrouvé dans les événements XP')));
});

test('StorageInvariants : Rejet d\'une double allocation du même XPEvent dans questAllocations', () => {
  const storage = createInitialStorage();
  storage.xpEvents = [{ id: 'ev_shared', type: 'task_completion', value: 25, timestamp: '2026-11-18T10:00:00Z' }];
  storage.questAllocations = [
    { questId: 'q1', allocatedEventId: 'ev_shared', allocatedAtUtc: '2026-11-18T10:00:00Z', xpValue: 25 },
    { questId: 'q2', allocatedEventId: 'ev_shared', allocatedAtUtc: '2026-11-18T11:00:00Z', xpValue: 25 } // Doublon interdit !
  ];

  const res = validateStorageInvariants(storage);
  assert.equal(res.isValid, false);
  assert.ok(res.errors.some(e => e.includes('dupliqué dans questAllocations')));
});

test('StorageInvariants : Rejet d\'une quête présente simultanément dans quests et archivedQuests', () => {
  const storage = createInitialStorage();
  const conflictingQuest = {
    id: 'q_conflict',
    title: 'Conflit',
    description: 'Test',
    type: 'daily',
    rank: 'E',
    status: 'active',
    criteria: [{ id: 'c1', category: 'action_only', actionType: 'advance_project', constraints: {}, targetCount: 1, contributions: [], unitLabel: 'p' }],
    reward: { totalAnnouncedXp: 20, auraShards: 5 },
    createdAtUtc: '2026-11-18T10:00:00Z',
    lastProcessedDateLocal: '2026-11-18',
    rolloverCount: 0,
    timezone: 'UTC'
  };

  storage.quests.push(conflictingQuest);
  storage.archivedQuests.push(conflictingQuest);

  const res = validateStorageInvariants(storage);
  assert.equal(res.isValid, false);
  assert.ok(res.errors.some(e => e.includes('présente simultanément dans quests et archivedQuests')));
});

test('StorageInvariants : Acceptation d\'un stockage V3 parfaitement intègre', () => {
  const storage = createInitialStorage();
  storage.xpEvents = [{ id: 'ev_valid', type: 'task_completion', value: 25, timestamp: '2026-11-18T10:00:00Z' }];
  storage.quests.push({
    id: 'q_valid',
    title: 'Valide',
    description: 'Test',
    type: 'daily',
    rank: 'E',
    status: 'active',
    criteria: [{
      id: 'c1',
      category: 'xp_funded',
      actionType: 'complete_task',
      constraints: {},
      targetCount: 1,
      contributions: [{
        id: 'cb1',
        actionId: 'occ_task_t1_uuid1',
        nativeXpEventId: 'ev_valid',
        contributedAtUtc: '2026-11-18T10:00:00Z',
        questId: 'q_valid',
        criterionId: 'c1',
        status: 'active'
      }],
      unitLabel: 'tâche'
    }],
    reward: { totalAnnouncedXp: 30, auraShards: 5, initialExpectedNativeXp: 25 },
    createdAtUtc: '2026-11-18T10:00:00Z',
    acceptedAtUtc: '2026-11-18T10:00:00Z',
    lastProcessedDateLocal: '2026-11-18',
    rolloverCount: 0,
    timezone: 'UTC'
  });
  storage.questAllocations.push({
    questId: 'q_valid',
    allocatedEventId: 'ev_valid',
    allocatedAtUtc: '2026-11-18T10:00:00Z',
    xpValue: 25
  });

  const res = validateStorageInvariants(storage);
  assert.equal(res.isValid, true);
  assert.equal(res.errors.length, 0);
  assert.equal(isStorageValidV3(storage), true);
});

// ==========================================
// 7. TESTS DE TRANSACTIONS ET RÉSILIENCE PERSISTANTE (executeStorageMutation)
// ==========================================

test('StorageTransaction : Rejet et blocage d\'écriture si la mutation viole les invariants (onStateUpdated non appelé)', async () => {
  env.reset();
  const initial = createInitialStorage();
  env.store.set(STORAGE_KEY, JSON.stringify(initial));

  let stateUpdatedCalled = false;
  const res = await executeStorageMutation(
    (fresh) => {
      // Tenter d'insérer une quête sous-calibrée
      fresh.quests.push({
        id: 'q_illegal_mutation',
        title: 'Illégale',
        description: 'Test',
        type: 'daily',
        rank: 'E',
        status: 'proposed',
        criteria: [{ id: 'c1', category: 'xp_funded', actionType: 'complete_task', constraints: {}, targetCount: 2, contributions: [], unitLabel: 't' }],
        reward: { totalAnnouncedXp: 20, auraShards: 5 }, // 20 < 50 XP
        createdAtUtc: '2026-11-18T10:00:00Z',
        lastProcessedDateLocal: '2026-11-18',
        rolloverCount: 0,
        timezone: 'UTC'
      });
      return { next: fresh, result: 'done' };
    },
    () => {
      stateUpdatedCalled = true;
    }
  );

  assert.equal(res.success, false);
  assert.match(res.error, /MUTATION_INVARIANT_FAILED/);
  assert.equal(stateUpdatedCalled, false, 'onStateUpdated NE DOIT JAMAIS être appelé en cas d\'échec invariant');

  // Disque vérifié intact
  const diskData = JSON.parse(env.store.get(STORAGE_KEY));
  assert.equal(diskData.quests.length, 0);
});

test('StorageTransaction : Échec réel de setItem (QuotaExceeded) ne déclenche jamais onStateUpdated et préserve le disque', async () => {
  env.reset();
  const initial = createInitialStorage();
  env.store.set(STORAGE_KEY, JSON.stringify(initial));

  env.failSetItem = true; // Simuler QuotaExceededError sur setItem
  let stateUpdatedCalled = false;

  const res = await executeStorageMutation(
    (fresh) => {
      fresh.tasks.push({ id: 't_fail', name: 'Task Should Fail', domain: 'tech', completed: false, deadline: '2026-11-18' });
      return { next: fresh, result: 'ok' };
    },
    () => {
      stateUpdatedCalled = true;
    }
  );

  assert.equal(res.success, false);
  assert.match(res.error, /QuotaExceededError/);
  assert.equal(stateUpdatedCalled, false, 'onStateUpdated NE DOIT PAS être appelé si l\'écriture disque échoue');

  env.failSetItem = false;
  // Disque vérifié intact
  const diskData = JSON.parse(env.store.get(STORAGE_KEY));
  assert.equal(diskData.tasks.length, initial.tasks.length);
  assert.equal(diskData.tasks.some(t => t.id === 't_fail'), false);
});

test('StorageTransaction : Mutation valide persistée avec succès, backup mis à jour et onStateUpdated notifié', async () => {
  env.reset();
  const initial = createInitialStorage();
  env.store.set(STORAGE_KEY, JSON.stringify(initial));

  let updatedState = null;
  const res = await executeStorageMutation(
    (fresh) => {
      fresh.tasks.push({ id: 't_success', name: 'Task Success', domain: 'tech', completed: true, deadline: '2026-11-18' });
      return { next: fresh, result: 'task_created' };
    },
    (nextState) => {
      updatedState = nextState;
    }
  );

  assert.equal(res.success, true);
  assert.equal(res.result, 'task_created');
  assert.ok(updatedState);
  assert.equal(updatedState.tasks.length, initial.tasks.length + 1);
  assert.ok(updatedState.tasks.some(t => t.id === 't_success'));

  // Vérification sur disque
  const diskData = JSON.parse(env.store.get(STORAGE_KEY));
  assert.equal(diskData.tasks.length, initial.tasks.length + 1);
  assert.ok(diskData.tasks.some(t => t.id === 't_success'));

  // Vérification du backup
  const backupData = JSON.parse(env.store.get(STORAGE_BACKUP_KEY));
  assert.equal(backupData.tasks.length, initial.tasks.length + 1);
  assert.ok(backupData.tasks.some(t => t.id === 't_success'));
});

// ==========================================
// 8. TESTS DE CALIBRATION AVANCÉE MULTI-CRITÈRES & QUÊTES ACCEPTÉES
// ==========================================

test('QuestCalibration : Plusieurs critères xp_funded avec targetCount variés calculés exactement', () => {
  const multiQuest = {
    id: 'q_multi_calib',
    criteria: [
      { id: 'c1', category: 'xp_funded', actionType: 'complete_habit', targetCount: 2, contributions: [] }, // 2 * 15 = 30
      { id: 'c2', category: 'xp_funded', actionType: 'complete_task', targetCount: 3, contributions: [] },  // 3 * 25 = 75
      { id: 'c3', category: 'action_only', actionType: 'advance_project', targetCount: 4, contributions: [] } // 0
    ],
    reward: { totalAnnouncedXp: 100, auraShards: 10 } // 100 < 30 + 75 = 105 XP !
  };

  const resRejet = validateQuestCalibration(multiQuest);
  assert.equal(resRejet.isValid, false);
  assert.equal(resRejet.expectedNativeXp, 105);
  assert.equal(resRejet.difference, -5);

  // Avec récompense suffisante :
  multiQuest.reward.totalAnnouncedXp = 120;
  const resValid = validateQuestCalibration(multiQuest);
  assert.equal(resValid.isValid, true);
  assert.equal(resValid.expectedNativeXp, 105);
  assert.equal(resValid.difference, 15);
});

test('QuestCalibration : Quête acceptée avec initialExpectedNativeXp conserve sa calibration malgré révision', () => {
  const acceptedQuest = {
    id: 'q_accepted_frozen',
    status: 'active',
    criteria: [{ id: 'c1', category: 'xp_funded', actionType: 'complete_task', targetCount: 1, contributions: [] }],
    reward: {
      totalAnnouncedXp: 30,
      auraShards: 5,
      initialExpectedNativeXp: 25 // Figé à l'acceptation
    }
  };

  const calib = validateQuestCalibration(acceptedQuest);
  assert.equal(calib.isValid, true);
  assert.equal(calib.expectedNativeXp, 25);
  assert.equal(calib.announcedRewardXp, 30);
  assert.equal(calib.difference, 5);
});

// ==========================================
// 9. TESTS DU CONTRAT D'IDENTITÉ DES OCCURRENCES (actionIdentity)
// ==========================================

test('ActionIdentity : Chaque appel produit un actionId unique à entropie garantie (zéro collision)', () => {
  const id1 = generateActionOccurrenceId('task', 'task_123');
  const id2 = generateActionOccurrenceId('task', 'task_123');

  assert.notEqual(id1, id2, 'Deux validations successives de la même tâche ne doivent JAMAIS avoir le même actionId');
  assert.equal(validateActionIdFormat(id1), true);
  assert.equal(validateActionIdFormat(id2), true);

  const parsed1 = parseActionOccurrenceId(id1);
  assert.equal(parsed1.entityType, 'task');
  assert.equal(parsed1.entityId, 'task_123');
  assert.ok(parsed1.instanceUuid.length >= 8);
});

test('ActionIdentity : Annulation puis re-validation produit deux occurrences physiques distinctes', () => {
  const habitId = 'habit_sport';
  const occFirstValidation = generateActionOccurrenceId('habit', habitId);
  const occSecondValidation = generateActionOccurrenceId('habit', habitId);

  assert.notEqual(occFirstValidation, occSecondValidation);
  assert.notEqual(habitId, occFirstValidation, 'L\'identifiant d\'entité ne doit jamais être confondu avec l\'actionId');
});

test('ActionIdentity : Une même occurrence peut contribuer à deux quêtes distinctes sans violer les invariants', () => {
  const storage = createInitialStorage();
  const sharedOccurrenceId = generateActionOccurrenceId('task', 'task_1');
  storage.xpEvents = [{ id: 'ev_shared_1', type: 'task_completion', value: 25, timestamp: '2026-11-18T10:00:00Z' }];

  const quest1 = {
    id: 'q_prog_1',
    title: 'Quête 1',
    description: 'T',
    type: 'daily',
    rank: 'E',
    status: 'active',
    criteria: [{
      id: 'c1',
      category: 'xp_funded',
      actionType: 'complete_task',
      constraints: {},
      targetCount: 1,
      contributions: [{
        id: 'contrib_q1_c1_occ1',
        actionId: sharedOccurrenceId,
        nativeXpEventId: 'ev_shared_1',
        contributedAtUtc: '2026-11-18T10:00:00Z',
        questId: 'q_prog_1',
        criterionId: 'c1',
        status: 'active'
      }],
      unitLabel: 't'
    }],
    reward: { totalAnnouncedXp: 30, auraShards: 5, initialExpectedNativeXp: 25 },
    createdAtUtc: '2026-11-18T10:00:00Z',
    acceptedAtUtc: '2026-11-18T10:00:00Z',
    lastProcessedDateLocal: '2026-11-18',
    rolloverCount: 0,
    timezone: 'UTC'
  };

  const quest2 = {
    id: 'q_prog_2',
    title: 'Quête 2',
    description: 'T',
    type: 'daily',
    rank: 'E',
    status: 'active',
    criteria: [{
      id: 'c1',
      category: 'xp_funded',
      actionType: 'complete_task',
      constraints: {},
      targetCount: 1,
      contributions: [{
        id: 'contrib_q2_c1_occ1',
        actionId: sharedOccurrenceId, // MÊME occurrence physique partagée entre Q1 et Q2 !
        nativeXpEventId: 'ev_shared_1',
        contributedAtUtc: '2026-11-18T10:00:00Z',
        questId: 'q_prog_2',
        criterionId: 'c1',
        status: 'active'
      }],
      unitLabel: 't'
    }],
    reward: { totalAnnouncedXp: 35, auraShards: 5, initialExpectedNativeXp: 25 },
    createdAtUtc: '2026-11-18T10:00:00Z',
    acceptedAtUtc: '2026-11-18T10:00:00Z',
    lastProcessedDateLocal: '2026-11-18',
    rolloverCount: 0,
    timezone: 'UTC'
  };

  storage.quests.push(quest1, quest2);
  const validation = validateStorageInvariants(storage);
  assert.equal(validation.isValid, true, 'Une même occurrence peut financer la progression de plusieurs quêtes distinctes');
});

// Fermeture propre du serveur Vite après l'ensemble des tests
after(async () => {
  await viteServer.close();
});
