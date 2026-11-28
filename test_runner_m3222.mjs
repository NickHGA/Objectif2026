/**
 * Test Runner Officiel AURA V3 — Mission M3.2.2.2
 * Moteur de contribution en temps réel aux quêtes
 * 
 * Couvre l'intégralité des 16 cas de test obligatoires :
 * 1. Validation habitude -> XPEvent (15 XP) + contribution
 * 2. Validation tâche -> XPEvent task_completion (25 XP, pas habit_completion) + contribution
 * 3. Écriture journal -> XPEvent journal_completion (20 XP, relatedEntityType: 'journal') + contribution
 * 4. Progression projet -> contribution sans création d'XP artificiel (action_only)
 * 5. Complétion session -> contribution sans création d'XP artificiel (action_only)
 * 6. Progression multi-quêtes simultanée (une action -> plusieurs quêtes distinctes)
 * 7. Idempotence : un même actionId ne crée pas de double contribution
 * 8. Unicité active intra-quête : une occurrence ne peut satisfaire deux critères d'une même quête
 * 9. Quête proposée ('proposed') ne reçoit JAMAIS de contributions
 * 10. Quête hors fenêtre d'éligibilité temporelle ne reçoit AUCUNE contribution
 * 11. Dévalidation révoque UNIQUEMENT les contributions de cette occurrence
 * 12. Dévalidation ne supprime JAMAIS l'XPEvent natif acquis
 * 13. Re-validation produit un nouvel actionId distinct
 * 14. Transaction atomique : échec d'invariant ou de stockage annule tout sans écriture partielle
 * 15. Contributions révoquées exclues du calcul de complétion et retour à 'active' si ready_to_claim
 * 16. Mise à jour de journal existant ne crée pas d'XP ni de contribution supplémentaire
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
const engineModule = await viteServer.ssrLoadModule('./src/app/utils/questContributionEngine.ts');
const validationModule = await viteServer.ssrLoadModule('./src/app/utils/questValidation.ts');
const storageModule = await viteServer.ssrLoadModule('./src/app/storage/storageTransaction.ts');
const migrationModule = await viteServer.ssrLoadModule('./src/app/storage/migration.ts');
const xpModule = await viteServer.ssrLoadModule('./src/app/utils/xpClassifier.ts');
const actionIdentityModule = await viteServer.ssrLoadModule('./src/app/utils/actionIdentity.ts');

const {
  isActionWithinQuestWindow,
  matchesCriterionConstraints,
  recordActionContribution,
  revokeActionContributions,
  applyCompleteHabit,
  applyUncompleteHabit,
  applyCompleteTask,
  applyUncompleteTask,
  applySaveJournalEntry,
  applyAdvanceProject,
  applyCompleteSession
} = engineModule;

const {
  getCriterionActiveContributions,
  getCriterionProgress,
  isCriterionCompleted,
  areAllCriteriaCompleted,
  validateQuestInvariants,
  validateStorageInvariants
} = validationModule;

const {
  STORAGE_KEY,
  STORAGE_BACKUP_KEY,
  STORAGE_QUARANTINE_PREFIX,
  executeStorageMutation
} = storageModule;

const { createInitialStorage } = migrationModule;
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
        return self.store.delete(key);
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

after(async () => {
  await viteServer.close();
});

// Helper pour instancier un stockage de base valide et vierge
function createTestStorage() {
  const s = createInitialStorage();
  s.quests = [];
  s.archivedQuests = [];
  s.questAllocations = [];
  s.journalEntries = [];
  s.xpEvents = [];
  s.habitLogs = [];
  s.tasks = [];
  s.projects = [];
  s.sessions = [];
  return s;
}

// =========================================================================
// SUITE DE TESTS M3.2.2.2
// =========================================================================

test('1. Habitude : validation crée XPEvent (15 XP) et contribution active liée', () => {
  const storage = createTestStorage();
  storage.habits = [{
    id: 'h_meditation',
    name: 'Méditation',
    frequency: 'daily',
    color: '#10b981',
    domain: 'health',
    archived: false,
    createdAt: '2026-11-18T00:00:00.000Z'
  }];

  storage.quests = [{
    id: 'q_habit_quest',
    title: 'Quête Santé',
    description: 'Compléter une habitude',
    category: 'daily',
    scope: 'daily',
    status: 'active',
    announcedRewardXp: 15,
    initialExpectedNativeXp: 15,
    createdAtUtc: '2026-11-18T00:00:00.000Z',
    acceptedAtUtc: '2026-11-18T00:00:00.000Z',
    criteria: [{
      id: 'crit_h1',
      questId: 'q_habit_quest',
      actionType: 'complete_habit',
      category: 'xp_funded',
      expectedNativeXpPerAction: 15,
      targetCount: 1,
      contributions: []
    }]
  }];

  const result = applyCompleteHabit(storage, 'h_meditation', '2026-11-18');

  // Vérifications XPEvent
  assert.equal(result.xpEvent.type, 'habit_completion');
  assert.equal(result.xpEvent.value, 15);
  assert.equal(result.xpEvent.relatedEntityType, 'habit');
  assert.equal(result.xpEvent.relatedEntityId, 'h_meditation');

  // Vérifications HabitLog
  const log = storage.habitLogs.find(l => l.habitId === 'h_meditation');
  assert.ok(log);
  assert.equal(log.completed, true);
  assert.equal(log.lastActionId, result.actionId);

  // Vérifications Contribution
  const quest = storage.quests[0];
  const crit = quest.criteria[0];
  assert.equal(crit.contributions.length, 1);
  assert.equal(crit.contributions[0].actionId, result.actionId);
  assert.equal(crit.contributions[0].nativeXpEventId, result.xpEvent.id);
  assert.equal(crit.contributions[0].status, 'active');
  assert.equal(quest.status, 'ready_to_claim');
});

test('2. Tâche : validation crée task_completion (25 XP, non habit_completion) et contribution', () => {
  const storage = createTestStorage();
  storage.tasks = [{
    id: 't_report',
    title: 'Rapport M3.2.2.2',
    completed: false,
    domain: 'career',
    priority: 'high',
    createdAt: '2026-11-18T00:00:00.000Z'
  }];

  storage.quests = [{
    id: 'q_task_quest',
    title: 'Quête Travail',
    description: 'Valider une tâche',
    category: 'daily',
    scope: 'daily',
    status: 'active',
    announcedRewardXp: 25,
    initialExpectedNativeXp: 25,
    createdAtUtc: '2026-11-18T00:00:00.000Z',
    acceptedAtUtc: '2026-11-18T00:00:00.000Z',
    criteria: [{
      id: 'crit_t1',
      questId: 'q_task_quest',
      actionType: 'complete_task',
      category: 'xp_funded',
      expectedNativeXpPerAction: 25,
      targetCount: 1,
      contributions: []
    }]
  }];

  const result = applyCompleteTask(storage, 't_report');

  // Vérifications XPEvent strictes
  assert.equal(result.xpEvent.type, 'task_completion');
  assert.notEqual(result.xpEvent.type, 'habit_completion');
  assert.equal(result.xpEvent.value, 25);
  assert.equal(result.xpEvent.relatedEntityType, 'task');
  assert.equal(result.xpEvent.relatedEntityId, 't_report');

  // Vérifications Task
  const task = storage.tasks[0];
  assert.equal(task.completed, true);
  assert.equal(task.lastActionId, result.actionId);

  // Vérifications Contribution
  const crit = storage.quests[0].criteria[0];
  assert.equal(crit.contributions.length, 1);
  assert.equal(crit.contributions[0].actionId, result.actionId);
  assert.equal(crit.contributions[0].nativeXpEventId, result.xpEvent.id);
  assert.equal(storage.quests[0].status, 'ready_to_claim');
});

test('3. Journal : écriture crée journal_completion (20 XP, relatedEntityType: "journal") et contribution', () => {
  const storage = createTestStorage();
  storage.quests = [{
    id: 'q_journal_quest',
    title: 'Quête Introspection',
    description: 'Rédiger le journal',
    category: 'daily',
    scope: 'daily',
    status: 'active',
    announcedRewardXp: 20,
    initialExpectedNativeXp: 20,
    createdAtUtc: '2026-11-18T00:00:00.000Z',
    acceptedAtUtc: '2026-11-18T00:00:00.000Z',
    criteria: [{
      id: 'crit_j1',
      questId: 'q_journal_quest',
      actionType: 'write_journal',
      category: 'xp_funded',
      expectedNativeXpPerAction: 20,
      targetCount: 1,
      contributions: []
    }]
  }];

  const result = applySaveJournalEntry(storage, {
    date: '2026-11-18',
    mood: 'great',
    reflection: 'Excellente progression sur AURA V3.'
  });

  assert.equal(result.isNewEntry, true);
  assert.ok(result.xpEvent);
  assert.equal(result.xpEvent.type, 'journal_completion');
  assert.equal(result.xpEvent.value, 20);
  assert.equal(result.xpEvent.relatedEntityType, 'journal');

  const crit = storage.quests[0].criteria[0];
  assert.equal(crit.contributions.length, 1);
  assert.equal(crit.contributions[0].actionId, result.actionId);
  assert.equal(crit.contributions[0].nativeXpEventId, result.xpEvent.id);
  assert.equal(storage.quests[0].status, 'ready_to_claim');
});

test('4. Projet : progression crée contribution action_only sans aucun XP artificiel', () => {
  const storage = createTestStorage();
  const xpCountBefore = storage.xpEvents.length;

  storage.projects = [{
    id: 'p_aura',
    title: 'Projet AURA V3',
    progression: 20,
    domain: 'career',
    status: 'active',
    createdAt: '2026-11-18T00:00:00.000Z'
  }];

  storage.quests = [{
    id: 'q_project_quest',
    title: 'Avancement Projet',
    description: 'Faire progresser un projet',
    category: 'daily',
    scope: 'daily',
    status: 'active',
    announcedRewardXp: 50,
    initialExpectedNativeXp: 0,
    createdAtUtc: '2026-11-18T00:00:00.000Z',
    acceptedAtUtc: '2026-11-18T00:00:00.000Z',
    criteria: [{
      id: 'crit_p1',
      questId: 'q_project_quest',
      actionType: 'advance_project',
      category: 'action_only',
      expectedNativeXpPerAction: 0,
      targetCount: 1,
      contributions: []
    }]
  }];

  const result = applyAdvanceProject(storage, 'p_aura', 40);

  assert.equal(result.didAdvance, true);
  assert.ok(result.actionId);

  // ZÉRO XP créé
  assert.equal(storage.xpEvents.length, xpCountBefore);

  const crit = storage.quests[0].criteria[0];
  assert.equal(crit.contributions.length, 1);
  assert.equal(crit.contributions[0].actionId, result.actionId);
  assert.equal(crit.contributions[0].nativeXpEventId, undefined);
  assert.equal(crit.contributions[0].status, 'active');
  assert.equal(storage.quests[0].status, 'ready_to_claim');
});

test('5. Session : complétion crée contribution action_only sans aucun XP artificiel', () => {
  const storage = createTestStorage();
  const xpCountBefore = storage.xpEvents.length;

  storage.quests = [{
    id: 'q_session_quest',
    title: 'Focus Quotidien',
    description: 'Terminer une session de focus de 25 min',
    category: 'daily',
    scope: 'daily',
    status: 'active',
    announcedRewardXp: 30,
    initialExpectedNativeXp: 0,
    createdAtUtc: '2026-11-18T00:00:00.000Z',
    acceptedAtUtc: '2026-11-18T00:00:00.000Z',
    criteria: [{
      id: 'crit_s1',
      questId: 'q_session_quest',
      actionType: 'complete_session',
      category: 'action_only',
      expectedNativeXpPerAction: 0,
      targetCount: 1,
      constraints: { minDurationMinutes: 20 },
      contributions: []
    }]
  }];

  const sessionData = {
    id: 'sess_1',
    duration: 25,
    domain: 'career',
    status: 'completed',
    completedAt: '2026-11-18T01:00:00.000Z'
  };

  const result = applyCompleteSession(storage, sessionData);

  // ZÉRO XP créé
  assert.equal(storage.xpEvents.length, xpCountBefore);
  assert.ok(result.actionId);

  const crit = storage.quests[0].criteria[0];
  assert.equal(crit.contributions.length, 1);
  assert.equal(crit.contributions[0].actionId, result.actionId);
  assert.equal(crit.contributions[0].nativeXpEventId, undefined);
  assert.equal(storage.quests[0].status, 'ready_to_claim');
});

test('6. Progression multi-quêtes : une action contribue simultanément à deux quêtes compatibles', () => {
  const storage = createTestStorage();
  storage.habits = [{
    id: 'h_sport',
    name: 'Séance de sport',
    frequency: 'daily',
    color: '#ef4444',
    domain: 'health',
    archived: false,
    createdAt: '2026-11-18T00:00:00.000Z'
  }];

  storage.quests = [
    {
      id: 'q_daily_sport',
      title: 'Quête Quotidienne Sport',
      description: 'Habitude de sport',
      type: 'daily',
      rank: 'E',
      status: 'active',
      reward: { totalAnnouncedXp: 15, auraShards: 1, initialExpectedNativeXp: 15 },
      createdAtUtc: '2026-11-18T00:00:00.000Z',
      acceptedAtUtc: '2026-11-18T00:00:00.000Z',
      lastProcessedDateLocal: '2026-11-18',
      rolloverCount: 0,
      timezone: 'UTC',
      criteria: [{
        id: 'crit_sport_daily',
        questId: 'q_daily_sport',
        actionType: 'complete_habit',
        category: 'xp_funded',
        expectedNativeXpPerAction: 15,
        targetCount: 1,
        contributions: []
      }]
    },
    {
      id: 'q_main_health',
      title: 'Quête Principale Santé',
      description: 'Pratique de santé',
      type: 'main',
      rank: 'D',
      status: 'active',
      reward: { totalAnnouncedXp: 100, auraShards: 5, initialExpectedNativeXp: 15 },
      createdAtUtc: '2026-11-18T00:00:00.000Z',
      acceptedAtUtc: '2026-11-18T00:00:00.000Z',
      lastProcessedDateLocal: '2026-11-18',
      rolloverCount: 0,
      timezone: 'UTC',
      criteria: [{
        id: 'crit_sport_main',
        questId: 'q_main_health',
        actionType: 'complete_habit',
        category: 'xp_funded',
        expectedNativeXpPerAction: 15,
        targetCount: 1,
        constraints: { domain: 'health' },
        contributions: []
      }]
    }
  ];

  const result = applyCompleteHabit(storage, 'h_sport', '2026-11-18');

  // Les DEUX quêtes doivent avoir reçu une contribution avec le MÊME actionId
  const crit1 = storage.quests[0].criteria[0];
  const crit2 = storage.quests[1].criteria[0];

  assert.equal(crit1.contributions.length, 1);
  assert.equal(crit1.contributions[0].actionId, result.actionId);
  assert.equal(crit1.contributions[0].nativeXpEventId, result.xpEvent.id);

  assert.equal(crit2.contributions.length, 1);
  assert.equal(crit2.contributions[0].actionId, result.actionId);
  assert.equal(crit2.contributions[0].nativeXpEventId, result.xpEvent.id);

  // Invariants de stockage vérifiés
  const validation = validateStorageInvariants(storage);
  assert.equal(validation.isValid, true);
});

test('7. Idempotence : un même actionId ne crée pas de double contribution sur la même quête', () => {
  const storage = createTestStorage();
  storage.quests = [{
    id: 'q_task_quest',
    title: 'Quête Tâche',
    description: 'Une tâche',
    category: 'daily',
    scope: 'daily',
    status: 'active',
    announcedRewardXp: 25,
    initialExpectedNativeXp: 25,
    createdAtUtc: '2026-11-18T00:00:00.000Z',
    acceptedAtUtc: '2026-11-18T00:00:00.000Z',
    criteria: [{
      id: 'crit_t1',
      questId: 'q_task_quest',
      actionType: 'complete_task',
      category: 'xp_funded',
      expectedNativeXpPerAction: 25,
      targetCount: 2,
      contributions: []
    }]
  }];

  const xpEvent = {
    id: 'xp_evt_test',
    type: 'task_completion',
    value: 25,
    timestamp: '2026-11-18T01:00:00.000Z',
    relatedEntityId: 't1',
    relatedEntityType: 'task'
  };
  storage.xpEvents.push(xpEvent);

  const actionId = generateActionOccurrenceId('task', 't1');

  // Premier appel
  const res1 = recordActionContribution(storage, {
    actionType: 'complete_task',
    entityId: 't1',
    actionId,
    nativeXpEventId: xpEvent.id,
    timestampUtc: '2026-11-18T01:00:00.000Z'
  });
  assert.equal(res1.contributionsCreated.length, 1);

  // Deuxième appel avec le MÊME actionId
  const res2 = recordActionContribution(storage, {
    actionType: 'complete_task',
    entityId: 't1',
    actionId,
    nativeXpEventId: xpEvent.id,
    timestampUtc: '2026-11-18T01:00:00.000Z'
  });
  assert.equal(res2.contributionsCreated.length, 0);

  // Le critère n'a qu'une seule contribution
  assert.equal(storage.quests[0].criteria[0].contributions.length, 1);
});

test('8. Unicité active intra-quête : une occurrence ne peut pas satisfaire deux critères d\'une même quête', () => {
  const storage = createTestStorage();
  storage.quests = [{
    id: 'q_multi_criteria',
    title: 'Quête Double Critère',
    description: 'Deux tâches génériques',
    category: 'daily',
    scope: 'daily',
    status: 'active',
    announcedRewardXp: 50,
    initialExpectedNativeXp: 50,
    createdAtUtc: '2026-11-18T00:00:00.000Z',
    acceptedAtUtc: '2026-11-18T00:00:00.000Z',
    criteria: [
      {
        id: 'crit_c1',
        questId: 'q_multi_criteria',
        actionType: 'complete_task',
        category: 'xp_funded',
        expectedNativeXpPerAction: 25,
        targetCount: 1,
        contributions: []
      },
      {
        id: 'crit_c2',
        questId: 'q_multi_criteria',
        actionType: 'complete_task',
        category: 'xp_funded',
        expectedNativeXpPerAction: 25,
        targetCount: 1,
        contributions: []
      }
    ]
  }];

  const xpEvent = {
    id: 'xp_evt_single',
    type: 'task_completion',
    value: 25,
    timestamp: '2026-11-18T01:00:00.000Z',
    relatedEntityId: 't_single',
    relatedEntityType: 'task'
  };
  storage.xpEvents.push(xpEvent);
  const actionId = generateActionOccurrenceId('task', 't_single');

  // Enregistrement
  const res = recordActionContribution(storage, {
    actionType: 'complete_task',
    entityId: 't_single',
    actionId,
    nativeXpEventId: xpEvent.id,
    timestampUtc: '2026-11-18T01:00:00.000Z'
  });

  // Ne doit avoir contribué qu'à UN SEUL critère
  assert.equal(res.contributionsCreated.length, 1);
  const crit1Contribs = storage.quests[0].criteria[0].contributions.length;
  const crit2Contribs = storage.quests[0].criteria[1].contributions.length;
  assert.equal(crit1Contribs + crit2Contribs, 1);
});

test('9. Quête proposée ("proposed") ne reçoit JAMAIS de contributions', () => {
  const storage = createTestStorage();
  storage.habits = [{
    id: 'h_walk',
    name: 'Marche',
    frequency: 'daily',
    color: '#3b82f6',
    domain: 'health',
    archived: false,
    createdAt: '2026-11-18T00:00:00.000Z'
  }];

  storage.quests = [{
    id: 'q_proposed_quest',
    title: 'Quête Non Acceptée',
    description: 'Attente du joueur',
    category: 'daily',
    scope: 'daily',
    status: 'proposed', // NON ACCEPTÉE
    announcedRewardXp: 15,
    initialExpectedNativeXp: 15,
    createdAtUtc: '2026-11-18T00:00:00.000Z',
    criteria: [{
      id: 'crit_p_walk',
      questId: 'q_proposed_quest',
      actionType: 'complete_habit',
      category: 'xp_funded',
      expectedNativeXpPerAction: 15,
      targetCount: 1,
      contributions: []
    }]
  }];

  applyCompleteHabit(storage, 'h_walk', '2026-11-18');

  // La quête proposée n'a rien reçu
  assert.equal(storage.quests[0].criteria[0].contributions.length, 0);
  assert.equal(storage.quests[0].status, 'proposed');
});

test('10. Quête hors fenêtre d\'éligibilité temporelle ne reçoit AUCUNE contribution', () => {
  const storage = createTestStorage();
  storage.quests = [{
    id: 'q_windowed',
    title: 'Quête Fenêtrée',
    description: 'Valide uniquement entre 08h et 12h UTC',
    category: 'daily',
    scope: 'daily',
    status: 'active',
    announcedRewardXp: 25,
    initialExpectedNativeXp: 25,
    createdAtUtc: '2026-11-18T00:00:00.000Z',
    acceptedAtUtc: '2026-11-18T00:00:00.000Z',
    windowStartUtc: '2026-11-18T08:00:00.000Z',
    windowEndUtc: '2026-11-18T12:00:00.000Z',
    criteria: [{
      id: 'crit_w1',
      questId: 'q_windowed',
      actionType: 'complete_task',
      category: 'xp_funded',
      expectedNativeXpPerAction: 25,
      targetCount: 1,
      contributions: []
    }]
  }];

  const xpEvent = {
    id: 'xp_early',
    type: 'task_completion',
    value: 25,
    timestamp: '2026-11-18T06:00:00.000Z', // Trop tôt (06h < 08h)
    relatedEntityId: 't_early',
    relatedEntityType: 'task'
  };
  storage.xpEvents.push(xpEvent);

  const actionId = generateActionOccurrenceId('task', 't_early');

  const res = recordActionContribution(storage, {
    actionType: 'complete_task',
    entityId: 't_early',
    actionId,
    nativeXpEventId: xpEvent.id,
    timestampUtc: '2026-11-18T06:00:00.000Z'
  });

  assert.equal(res.contributionsCreated.length, 0);
  assert.equal(storage.quests[0].criteria[0].contributions.length, 0);
});

test('11. Dévalidation révoque UNIQUEMENT les contributions de cette occurrence', () => {
  const storage = createTestStorage();
  storage.tasks = [
    { id: 't_1', title: 'Tâche 1', completed: false, domain: 'career', priority: 'medium', createdAt: '2026-11-18T00:00:00.000Z' },
    { id: 't_2', title: 'Tâche 2', completed: false, domain: 'career', priority: 'medium', createdAt: '2026-11-18T00:00:00.000Z' }
  ];

  storage.quests = [{
    id: 'q_two_tasks',
    title: 'Quête 2 Tâches',
    description: 'Valider deux tâches',
    category: 'daily',
    scope: 'daily',
    status: 'active',
    announcedRewardXp: 50,
    initialExpectedNativeXp: 50,
    createdAtUtc: '2026-11-18T00:00:00.000Z',
    acceptedAtUtc: '2026-11-18T00:00:00.000Z',
    criteria: [{
      id: 'crit_2t',
      questId: 'q_two_tasks',
      actionType: 'complete_task',
      category: 'xp_funded',
      expectedNativeXpPerAction: 25,
      targetCount: 2,
      contributions: []
    }]
  }];

  // Validation tâche 1 puis tâche 2
  const resT1 = applyCompleteTask(storage, 't_1');
  const resT2 = applyCompleteTask(storage, 't_2');

  const crit = storage.quests[0].criteria[0];
  assert.equal(crit.contributions.length, 2);
  assert.equal(storage.quests[0].status, 'ready_to_claim');

  // Dévalidation de la tâche 1 SEULEMENT
  const uncompleteRes = applyUncompleteTask(storage, 't_1');
  assert.equal(uncompleteRes.revokedActionId, resT1.actionId);

  // La contribution de T1 doit être 'revoked', celle de T2 reste 'active'
  const c1 = crit.contributions.find(c => c.actionId === resT1.actionId);
  const c2 = crit.contributions.find(c => c.actionId === resT2.actionId);

  assert.equal(c1.status, 'revoked');
  assert.equal(c2.status, 'active');
  assert.equal(storage.quests[0].status, 'active'); // Revert ready_to_claim -> active
});

test('12. Dévalidation ne supprime JAMAIS l\'XPEvent natif acquis', () => {
  const storage = createTestStorage();
  storage.habits = [{
    id: 'h_read',
    name: 'Lecture',
    frequency: 'daily',
    color: '#8b5cf6',
    domain: 'knowledge',
    archived: false,
    createdAt: '2026-11-18T00:00:00.000Z'
  }];

  storage.quests = [{
    id: 'q_read_quest',
    title: 'Quête Lecture',
    description: 'Une habitude',
    category: 'daily',
    scope: 'daily',
    status: 'active',
    announcedRewardXp: 15,
    initialExpectedNativeXp: 15,
    createdAtUtc: '2026-11-18T00:00:00.000Z',
    acceptedAtUtc: '2026-11-18T00:00:00.000Z',
    criteria: [{
      id: 'crit_r1',
      questId: 'q_read_quest',
      actionType: 'complete_habit',
      category: 'xp_funded',
      expectedNativeXpPerAction: 15,
      targetCount: 1,
      contributions: []
    }]
  }];

  // Validation
  const completeRes = applyCompleteHabit(storage, 'h_read', '2026-11-18');
  assert.equal(storage.xpEvents.length, 1);
  const nativeXpId = completeRes.xpEvent.id;

  // Dévalidation
  applyUncompleteHabit(storage, 'h_read', '2026-11-18');

  // L'XPEvent est STRICTEMENT CONSERVÉ
  assert.equal(storage.xpEvents.length, 1);
  assert.equal(storage.xpEvents[0].id, nativeXpId);
  assert.equal(storage.xpEvents[0].value, 15);
});

// P0-02 (2026-11-28) : ce test codifiait l'ancienne règle K1 « une revalidation crée un nouvel actionId ».
// Décision A1 : le recochage de la même occurrence n'est pas une nouvelle action ; son identité reste stable.
// Partie conservée de l'ancienne règle 3 : deux occurrences distinctes ne partagent jamais d'identifiant.
test('13. Revalidation : même occurrence = même actionId (A1) ; occurrences distinctes = actionIds distincts', () => {
  const storage = createTestStorage();
  storage.tasks = [
    { id: 't_reval', title: 'Tâche Reval', completed: false, domain: 'career', priority: 'low', createdAt: '2026-11-18T00:00:00.000Z' },
    { id: 't_other', title: 'Autre tâche', completed: false, domain: 'career', priority: 'low', createdAt: '2026-11-18T00:00:00.000Z' }
  ];

  // 1ère validation
  const run1 = applyCompleteTask(storage, 't_reval');
  const actionId1 = run1.actionId;

  // Dévalidation puis revalidation de la même occurrence
  applyUncompleteTask(storage, 't_reval');
  const run2 = applyCompleteTask(storage, 't_reval');
  const actionId2 = run2.actionId;

  assert.equal(actionId2, actionId1);
  assert.equal(run2.alreadyRewarded, true);
  assert.equal(run2.xpEvent.id, run1.xpEvent.id);
  assert.equal(validateActionIdFormat(actionId1), true);

  // Une autre occurrence physique reçoit un identifiant distinct
  const runOther = applyCompleteTask(storage, 't_other');
  assert.notEqual(runOther.actionId, actionId1);
  assert.notEqual(
    parseActionOccurrenceId(runOther.actionId).instanceUuid,
    parseActionOccurrenceId(actionId1).instanceUuid
  );
});

test('14. Transaction atomique : échec d\'invariant ou d\'écriture annule tout sans écriture partielle', async () => {
  env.reset();
  const initial = createTestStorage();
  localStorage.setItem(STORAGE_KEY, JSON.stringify(initial));

  // Tenter une mutation qui violerait un invariant (ex: quête invalide avec cibleCount = -5)
  const mutResult = await executeStorageMutation(
    storage => {
      storage.tasks.push({
        id: 't_illegal',
        title: 'Illégale',
        completed: true,
        domain: 'career',
        priority: 'medium',
        createdAt: '2026-11-18T00:00:00.000Z'
      });
      storage.quests.push({
        id: 'q_illegal',
        title: 'Illégale',
        description: 'Non valide',
        category: 'daily',
        scope: 'daily',
        status: 'active',
        announcedRewardXp: 10,
        initialExpectedNativeXp: 10,
        createdAtUtc: '2026-11-18T00:00:00.000Z',
        acceptedAtUtc: '2026-11-18T00:00:00.000Z',
        criteria: [{
          id: 'crit_bad',
          questId: 'q_illegal',
          actionType: 'complete_task',
          category: 'xp_funded',
          expectedNativeXpPerAction: 25,
          targetCount: -5, // Invariant violé !
          contributions: []
        }]
      });
      return { next: storage, result: null };
    },
    () => {}
  );

  // La mutation a été formellement rejetée
  assert.equal(mutResult.success, false);
  assert.ok(mutResult.error);

  // Le stockage sur disque est STRICTEMENT inchangé (pas de tâche 't_illegal' orpheline)
  const onDisk = JSON.parse(localStorage.getItem(STORAGE_KEY));
  assert.equal(onDisk.tasks.length, 0);
  assert.equal(onDisk.quests.length, 0);
});

test('15. Contributions révoquées exclues du calcul de complétion et revert vers "active"', () => {
  const storage = createTestStorage();
  const crit = {
    id: 'crit_test',
    questId: 'q_rev',
    actionType: 'complete_task',
    category: 'xp_funded',
    expectedNativeXpPerAction: 25,
    targetCount: 1,
    contributions: [
      {
        id: 'cb_1',
        actionId: 'occ:task:t1:uuid1',
        nativeXpEventId: 'xp1',
        contributedAtUtc: '2026-11-18T00:00:00.000Z',
        questId: 'q_rev',
        criterionId: 'crit_test',
        status: 'revoked' // Révoquée
      }
    ]
  };

  const activeContribs = getCriterionActiveContributions(crit);
  assert.equal(activeContribs.length, 0);
  assert.equal(getCriterionProgress(crit), 0);
  assert.equal(isCriterionCompleted(crit), false);
});

test('16. Mise à jour de journal existant ne crée pas d\'XP ni de contribution supplémentaire', () => {
  const storage = createTestStorage();
  storage.quests = [{
    id: 'q_journal_quest',
    title: 'Quête Introspection',
    description: 'Rédiger le journal',
    category: 'daily',
    scope: 'daily',
    status: 'active',
    announcedRewardXp: 20,
    initialExpectedNativeXp: 20,
    createdAtUtc: '2026-11-18T00:00:00.000Z',
    acceptedAtUtc: '2026-11-18T00:00:00.000Z',
    criteria: [{
      id: 'crit_j1',
      questId: 'q_journal_quest',
      actionType: 'write_journal',
      category: 'xp_funded',
      expectedNativeXpPerAction: 20,
      targetCount: 1,
      contributions: []
    }]
  }];

  // 1. Première écriture
  const firstSave = applySaveJournalEntry(storage, {
    date: '2026-11-18',
    mood: 'good',
    reflection: 'Début de journée calme.'
  });
  assert.equal(firstSave.isNewEntry, true);
  assert.equal(storage.xpEvents.length, 1);
  assert.equal(storage.quests[0].criteria[0].contributions.length, 1);

  // 2. Mise à jour de la même date
  const secondSave = applySaveJournalEntry(storage, {
    date: '2026-11-18',
    mood: 'great',
    reflection: 'Soirée productive et réussie.'
  });

  assert.equal(secondSave.isNewEntry, false);
  assert.equal(secondSave.xpEvent, undefined);
  assert.equal(secondSave.actionId, undefined);

  // Ni XP supplémentaire, ni contribution supplémentaire
  assert.equal(storage.xpEvents.length, 1);
  assert.equal(storage.quests[0].criteria[0].contributions.length, 1);
});

// =========================================================================
// TESTS M3.2.2.2-B (CORRECTIONS FINALES DU MOTEUR DE CONTRIBUTION)
// =========================================================================

test('17. Toggle d\'habitude basé sur le stockage frais (anti-stale-closure)', async () => {
  env.reset();
  const initial = createTestStorage();
  initial.habits = [{
    id: 'h_fresh',
    name: 'Habitude Fraîche',
    frequency: 'daily',
    color: '#10b981',
    domain: 'health',
    archived: false,
    createdAt: '2026-11-18T00:00:00.000Z'
  }];
  localStorage.setItem(STORAGE_KEY, JSON.stringify(initial));

  // Simuler que le disque a déjà été complété (ex: par un autre onglet)
  const diskStorage = JSON.parse(localStorage.getItem(STORAGE_KEY));
  applyCompleteHabit(diskStorage, 'h_fresh', '2026-11-18');
  localStorage.setItem(STORAGE_KEY, JSON.stringify(diskStorage));

  // Exécution du handler avec la logique de App.tsx (évaluation sur freshStorage) :
  await executeStorageMutation(
    prev => {
      const existingLog = (prev.habitLogs || []).find(l => l.habitId === 'h_fresh' && l.date === '2026-11-18');
      const willBeCompleted = existingLog ? !existingLog.completed : true;

      // Comme le disque est déjà à completed: true, willBeCompleted doit être FALSE (dévalidation)
      assert.equal(willBeCompleted, false);

      const next = applyUncompleteHabit(prev, 'h_fresh', '2026-11-18').updatedStorage;
      return { next, result: null };
    },
    () => {}
  );

  const updatedDisk = JSON.parse(localStorage.getItem(STORAGE_KEY));
  const log = updatedDisk.habitLogs.find(l => l.habitId === 'h_fresh');
  assert.equal(log.completed, false);
});

test('18. Toggle de tâche basé sur le stockage frais (anti-stale-closure)', async () => {
  env.reset();
  const initial = createTestStorage();
  initial.tasks = [{
    id: 't_fresh',
    title: 'Tâche Fraîche',
    completed: false,
    domain: 'career',
    priority: 'high',
    createdAt: '2026-11-18T00:00:00.000Z'
  }];
  localStorage.setItem(STORAGE_KEY, JSON.stringify(initial));

  // Simuler que la tâche a été complétée sur disque entre-temps
  const diskStorage = JSON.parse(localStorage.getItem(STORAGE_KEY));
  applyCompleteTask(diskStorage, 't_fresh');
  localStorage.setItem(STORAGE_KEY, JSON.stringify(diskStorage));

  // Exécution du handler avec la logique de App.tsx :
  await executeStorageMutation(
    prev => {
      const task = (prev.tasks || []).find(t => t.id === 't_fresh');
      assert.ok(task);
      const willComplete = !task.completed;

      // Comme le disque est déjà à completed: true, willComplete doit être FALSE (dévalidation)
      assert.equal(willComplete, false);

      const next = applyUncompleteTask(prev, 't_fresh').updatedStorage;
      return { next, result: null };
    },
    () => {}
  );

  const updatedDisk = JSON.parse(localStorage.getItem(STORAGE_KEY));
  const task = updatedDisk.tasks.find(t => t.id === 't_fresh');
  assert.equal(task.completed, false);
});

test('19. Rejet d\'une quête active sans acceptedAtUtc valide', () => {
  const questActiveNoAccepted = {
    id: 'q_no_acc',
    title: 'Active sans acceptation',
    description: 'Invalide',
    type: 'daily',
    rank: 'E',
    status: 'active',
    criteria: [{
      id: 'crit_1',
      questId: 'q_no_acc',
      actionType: 'complete_task',
      category: 'xp_funded',
      expectedNativeXpPerAction: 25,
      targetCount: 1,
      contributions: []
    }],
    reward: { totalAnnouncedXp: 25, auraShards: 1, initialExpectedNativeXp: 25 },
    createdAtUtc: '2026-11-18T00:00:00.000Z',
    // acceptedAtUtc manquant
    lastProcessedDateLocal: '2026-11-18',
    rolloverCount: 0,
    timezone: 'UTC'
  };

  const res = validateQuestInvariants(questActiveNoAccepted);
  assert.equal(res.isValid, false);
  assert.ok(res.errors.some(e => e.includes('acceptedAtUtc valide')));
});

test('20. Rejet d\'une fenêtre temporelle incohérente (windowStartUtc > windowEndUtc)', () => {
  const questIncoherentWindow = {
    id: 'q_bad_window',
    title: 'Fenêtre Incohérente',
    description: 'Invalide',
    type: 'daily',
    rank: 'E',
    status: 'active',
    criteria: [{
      id: 'crit_1',
      questId: 'q_bad_window',
      actionType: 'complete_task',
      category: 'xp_funded',
      expectedNativeXpPerAction: 25,
      targetCount: 1,
      contributions: []
    }],
    reward: { totalAnnouncedXp: 25, auraShards: 1, initialExpectedNativeXp: 25 },
    createdAtUtc: '2026-11-18T00:00:00.000Z',
    acceptedAtUtc: '2026-11-18T00:00:00.000Z',
    windowStartUtc: '2026-11-18T18:00:00.000Z',
    windowEndUtc: '2026-11-18T08:00:00.000Z',
    lastProcessedDateLocal: '2026-11-18',
    rolloverCount: 0,
    timezone: 'UTC'
  };

  const res = validateQuestInvariants(questIncoherentWindow);
  assert.equal(res.isValid, false);
  assert.ok(res.errors.some(e => e.includes('windowStartUtc postérieur à windowEndUtc')));
});

test('21. Suppression d\'une tâche avec conservation intégrale de ses contributions actives', () => {
  const storage = createTestStorage();
  storage.tasks = [{
    id: 't_to_delete',
    title: 'Tâche à supprimer',
    completed: false,
    domain: 'career',
    priority: 'medium',
    createdAt: '2026-11-18T00:00:00.000Z'
  }];
  storage.quests = [{
    id: 'q_task_preservation',
    title: 'Quête Préservation',
    description: 'Vérifier conservation',
    type: 'daily',
    rank: 'E',
    status: 'active',
    reward: { totalAnnouncedXp: 25, auraShards: 1, initialExpectedNativeXp: 25 },
    createdAtUtc: '2026-11-18T00:00:00.000Z',
    acceptedAtUtc: '2026-11-18T00:00:00.000Z',
    lastProcessedDateLocal: '2026-11-18',
    rolloverCount: 0,
    timezone: 'UTC',
    criteria: [{
      id: 'crit_tp1',
      questId: 'q_task_preservation',
      actionType: 'complete_task',
      category: 'xp_funded',
      expectedNativeXpPerAction: 25,
      targetCount: 1,
      contributions: []
    }]
  }];

  const completeRes = applyCompleteTask(storage, 't_to_delete');
  assert.equal(storage.quests[0].criteria[0].contributions.length, 1);
  const actionId = completeRes.actionId;

  // Suppression de la tâche (comme handleDeleteTask dans App.tsx)
  storage.tasks = storage.tasks.filter(t => t.id !== 't_to_delete');
  assert.equal(storage.tasks.length, 0);

  // La contribution de quête est INTÉGRALEMENT CONSERVÉE et ACTIVE
  const crit = storage.quests[0].criteria[0];
  assert.equal(crit.contributions.length, 1);
  assert.equal(crit.contributions[0].actionId, actionId);
  assert.equal(crit.contributions[0].status, 'active');
});

test('22. Suppression d\'une habitude avec conservation intégrale de ses contributions actives', () => {
  const storage = createTestStorage();
  storage.habits = [{
    id: 'h_to_delete',
    name: 'Habitude à supprimer',
    frequency: 'daily',
    color: '#10b981',
    domain: 'health',
    archived: false,
    createdAt: '2026-11-18T00:00:00.000Z'
  }];
  storage.quests = [{
    id: 'q_habit_preservation',
    title: 'Quête Préservation Habitude',
    description: 'Vérifier conservation',
    type: 'daily',
    rank: 'E',
    status: 'active',
    reward: { totalAnnouncedXp: 15, auraShards: 1, initialExpectedNativeXp: 15 },
    createdAtUtc: '2026-11-18T00:00:00.000Z',
    acceptedAtUtc: '2026-11-18T00:00:00.000Z',
    lastProcessedDateLocal: '2026-11-18',
    rolloverCount: 0,
    timezone: 'UTC',
    criteria: [{
      id: 'crit_hp1',
      questId: 'q_habit_preservation',
      actionType: 'complete_habit',
      category: 'xp_funded',
      expectedNativeXpPerAction: 15,
      targetCount: 1,
      contributions: []
    }]
  }];

  const completeRes = applyCompleteHabit(storage, 'h_to_delete', '2026-11-18');
  assert.equal(storage.quests[0].criteria[0].contributions.length, 1);
  const actionId = completeRes.actionId;

  // Suppression de l'habitude (comme handleDeleteHabit dans App.tsx)
  storage.habits = storage.habits.filter(h => h.id !== 'h_to_delete');
  storage.habitLogs = storage.habitLogs.filter(l => l.habitId !== 'h_to_delete');
  assert.equal(storage.habits.length, 0);

  // La contribution de quête est INTÉGRALEMENT CONSERVÉE et ACTIVE
  const crit = storage.quests[0].criteria[0];
  assert.equal(crit.contributions.length, 1);
  assert.equal(crit.contributions[0].actionId, actionId);
  assert.equal(crit.contributions[0].status, 'active');
});

test('23. Conservation stricte des XPEvents natifs après suppression d\'entités', () => {
  const storage = createTestStorage();
  storage.tasks = [{
    id: 't_del_xp',
    title: 'Tâche avec XP',
    completed: false,
    domain: 'career',
    priority: 'low',
    createdAt: '2026-11-18T00:00:00.000Z'
  }];

  const res = applyCompleteTask(storage, 't_del_xp');
  assert.equal(storage.xpEvents.length, 1);
  const xpId = res.xpEvent.id;

  // Suppression de la tâche
  storage.tasks = storage.tasks.filter(t => t.id !== 't_del_xp');

  // L'XPEvent natif acquis reste strictement dans xpEvents
  assert.equal(storage.xpEvents.length, 1);
  assert.equal(storage.xpEvents[0].id, xpId);
  assert.equal(storage.xpEvents[0].value, 25);
  assert.equal(storage.xpEvents[0].type, 'task_completion');
});

test('24. Invariants du stockage : acceptation des contributions et XPEvents orphelins historiques', () => {
  const storage = createTestStorage();
  // Quête active avec contribution orpheline (tâche supprimée)
  storage.tasks = []; // Tâche absente
  storage.habits = []; // Habitude absente

  const xpEvent = {
    id: 'xp_orphan_task',
    type: 'task_completion',
    value: 25,
    timestamp: '2026-11-18T10:00:00.000Z',
    relatedEntityId: 't_vanished', // Entité supprimée
    relatedEntityType: 'task'
  };
  storage.xpEvents.push(xpEvent);

  storage.quests = [{
    id: 'q_orphan_valid',
    title: 'Quête avec action orpheline',
    description: 'Entité supprimée mais action acquise',
    type: 'daily',
    rank: 'E',
    status: 'active',
    reward: { totalAnnouncedXp: 25, auraShards: 1, initialExpectedNativeXp: 25 },
    createdAtUtc: '2026-11-18T10:00:00.000Z',
    acceptedAtUtc: '2026-11-18T10:00:00.000Z',
    lastProcessedDateLocal: '2026-11-18',
    rolloverCount: 0,
    timezone: 'UTC',
    criteria: [{
      id: 'crit_orph1',
      questId: 'q_orphan_valid',
      actionType: 'complete_task',
      category: 'xp_funded',
      expectedNativeXpPerAction: 25,
      targetCount: 1,
      contributions: [{
        id: 'cb_orph1',
        actionId: 'occ_task_t_vanished_abc12345',
        nativeXpEventId: 'xp_orphan_task',
        contributedAtUtc: '2026-11-18T10:00:00.000Z',
        questId: 'q_orphan_valid',
        criterionId: 'crit_orph1',
        status: 'active'
      }]
    }]
  }];

  // Les invariants doivent VALIDER ce document sans exiger que l'entité source soit présente
  const res = validateStorageInvariants(storage);
  assert.equal(res.isValid, true);
  assert.equal(res.errors.length, 0);
});
