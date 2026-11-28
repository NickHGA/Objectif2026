/**
 * Test Runner Officiel AURA V3 — Mission M3.2.2.3-A
 * Moteur d'allocation XP par matching biparti maximum (algorithme de Kuhn)
 * 
 * Couvre l'intégralité des 20 cas de test obligatoires :
 * 1. Matching simple : un XPEvent et un besoin compatibles
 * 2. Matching maximum : plusieurs XPEvents et plusieurs besoins
 * 3. Cas classique où un algorithme glouton échouerait mais où Kuhn trouve un matching maximum
 * 4. Unicité globale : un XPEvent ne finance jamais deux quêtes
 * 5. Une action contribuant à deux quêtes : son XPEvent ne finance qu'une seule des deux
 * 6. XPEvent déjà alloué : exclusion du matching
 * 7. XPEvent quest_bonus : exclusion
 * 8. XPEvent nul ou négatif : exclusion
 * 9. Contribution révoquée : exclusion
 * 10. Critère action_only : aucun besoin de financement
 * 11. targetCount > 1 : création des besoins distincts attendus
 * 12. Occurrence unique : pas de double financement intra-quête
 * 13. Incompatibilité entre type d'action et XPEvent : exclusion
 * 14. Déterminisme en cas d'égalité des dates
 * 15. Déterminisme malgré un ordre initial différent des tableaux
 * 16. Préservation des allocations persistées
 * 17. Détection d'une allocation dupliquée pour un même XPEvent
 * 18. Respect de la calibration stricte
 * 19. Cas sans matching possible
 * 20. Matching avec plusieurs quêtes et plusieurs critères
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
const kuhnModule = await viteServer.ssrLoadModule('./src/app/utils/kuhnMatching.ts');
const engineModule = await viteServer.ssrLoadModule('./src/app/utils/questContributionEngine.ts');
const validationModule = await viteServer.ssrLoadModule('./src/app/utils/questValidation.ts');
const migrationModule = await viteServer.ssrLoadModule('./src/app/storage/migration.ts');

const {
  buildQuestFundingNeeds,
  getCandidateXPEvents,
  isXPEventCompatibleWithNeed,
  executeKuhnAlgorithm,
  computeQuestXPAllocations,
  validateAllocationInvariants,
  sanitizeExactSolverConfig
} = kuhnModule;

const {
  applyCompleteHabit,
  applyUncompleteHabit,
  applyCompleteTask,
  applyUncompleteTask,
  applySaveJournalEntry,
  applyAdvanceProject
} = engineModule;

const { createInitialStorage } = migrationModule;

after(async () => {
  await viteServer.close();
});

// Helper pour instancier un stockage vierge et valide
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
// SUITE DE TESTS M3.2.2.3-A
// =========================================================================

test('1. Matching simple : un XPEvent et un besoin compatibles', () => {
  const storage = createTestStorage();
  storage.habits = [{
    id: 'h1',
    name: 'Méditation',
    frequency: 'daily',
    color: '#10b981',
    domain: 'health',
    archived: false,
    createdAt: '2026-11-18T00:00:00.000Z'
  }];

  storage.quests = [{
    id: 'q1',
    title: 'Quête Santé',
    description: 'Une habitude',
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
      id: 'c1',
      questId: 'q1',
      actionType: 'complete_habit',
      category: 'xp_funded',
      expectedNativeXpPerAction: 15,
      targetCount: 1,
      contributions: []
    }]
  }];

  // Action utilisateur
  const { xpEvent } = applyCompleteHabit(storage, 'h1', '2026-11-18');

  const result = computeQuestXPAllocations(storage);

  assert.equal(result.totalNeedsCount, 1);
  assert.equal(result.totalCandidateEventsCount, 1);
  assert.equal(result.maxMatchCount, 1);
  assert.equal(result.isFullySatisfied, true);
  assert.equal(result.proposedAllocations.length, 1);
  assert.equal(result.proposedAllocations[0].allocatedEventId, xpEvent.id);
  assert.equal(result.proposedAllocations[0].questId, 'q1');
  assert.equal(result.proposedAllocations[0].criterionId, 'c1');
  assert.equal(result.proposedAllocations[0].allocatedXpValue, 15);
});

test('2. Matching maximum : plusieurs XPEvents et plusieurs besoins', () => {
  const storage = createTestStorage();
  storage.tasks = [
    { id: 't1', title: 'Tâche 1', completed: false, domain: 'career', priority: 'medium', createdAt: '2026-11-18T00:00:00.000Z' },
    { id: 't2', title: 'Tâche 2', completed: false, domain: 'career', priority: 'medium', createdAt: '2026-11-18T00:00:00.000Z' }
  ];

  storage.quests = [
    {
      id: 'q1',
      title: 'Quête 1',
      description: 'Tâche 1',
      type: 'daily',
      rank: 'E',
      status: 'active',
      reward: { totalAnnouncedXp: 25, auraShards: 1, initialExpectedNativeXp: 25 },
      createdAtUtc: '2026-11-18T00:00:00.000Z',
      acceptedAtUtc: '2026-11-18T01:00:00.000Z',
      lastProcessedDateLocal: '2026-11-18',
      rolloverCount: 0,
      timezone: 'UTC',
      criteria: [{
        id: 'c1',
        questId: 'q1',
        actionType: 'complete_task',
        category: 'xp_funded',
        expectedNativeXpPerAction: 25,
        targetCount: 1,
        constraints: { targetEntityId: 't1' },
        contributions: []
      }]
    },
    {
      id: 'q2',
      title: 'Quête 2',
      description: 'Tâche 2',
      type: 'daily',
      rank: 'E',
      status: 'active',
      reward: { totalAnnouncedXp: 25, auraShards: 1, initialExpectedNativeXp: 25 },
      createdAtUtc: '2026-11-18T00:00:00.000Z',
      acceptedAtUtc: '2026-11-18T02:00:00.000Z',
      lastProcessedDateLocal: '2026-11-18',
      rolloverCount: 0,
      timezone: 'UTC',
      criteria: [{
        id: 'c2',
        questId: 'q2',
        actionType: 'complete_task',
        category: 'xp_funded',
        expectedNativeXpPerAction: 25,
        targetCount: 1,
        constraints: { targetEntityId: 't2' },
        contributions: []
      }]
    }
  ];

  applyCompleteTask(storage, 't1');
  applyCompleteTask(storage, 't2');

  const result = computeQuestXPAllocations(storage);
  assert.equal(result.totalNeedsCount, 2);
  assert.equal(result.totalCandidateEventsCount, 2);
  assert.equal(result.maxMatchCount, 2);
  assert.equal(result.isFullySatisfied, true);
  assert.equal(result.proposedAllocations.length, 2);
});

test('3. Cas classique où un algorithme glouton échouerait mais où Kuhn trouve un matching maximum', () => {
  // Description formelle du piège glouton :
  // - Need 1 (Q1, C1) : STRICT, n'accepte QUE Event 1.
  // - Need 2 (Q2, C2) : FLEXIBLE, accepte Event 1 OU Event 2.
  // Si Q2 est traitée en premier, un glouton prendrait Event 1 pour Q2.
  // Q1 n'aurait alors plus d'événement disponible (Event 2 ne lui convient pas) -> Score glouton = 1.
  // Kuhn effectue une réaffectation par chemin augmentant : Q2 libère Event 1 pour Q1 et prend Event 2 -> Score Kuhn = 2 !

  const input = {
    needs: [
      { id: 'need_q2_flexible' },
      { id: 'need_q1_strict' }
    ],
    events: [
      { id: 'ev1_flexible_or_strict' },
      { id: 'ev2_only_flexible' }
    ],
    isCompatible: (ev, need) => {
      if (need.id === 'need_q1_strict') {
        return ev.id === 'ev1_flexible_or_strict';
      }
      if (need.id === 'need_q2_flexible') {
        return ev.id === 'ev1_flexible_or_strict' || ev.id === 'ev2_only_flexible';
      }
      return false;
    }
  };

  const kuhnRes = executeKuhnAlgorithm(input);
  // Kuhn doit trouver 2 matches
  assert.equal(kuhnRes.maxMatchCount, 2);
  // matchU[0] est need_q2_flexible -> doit être apparié à ev2 (index 1)
  // matchU[1] est need_q1_strict -> doit être apparié à ev1 (index 0)
  assert.equal(kuhnRes.matchU[1], 0);
  assert.equal(kuhnRes.matchU[0], 1);
});

test('4. Unicité globale : un XPEvent ne finance jamais deux quêtes', () => {
  const storage = createTestStorage();
  storage.habits = [{
    id: 'h_shared',
    name: 'Habitude partagée',
    frequency: 'daily',
    color: '#3b82f6',
    domain: 'health',
    archived: false,
    createdAt: '2026-11-18T00:00:00.000Z'
  }];

  storage.quests = [
    {
      id: 'q1',
      title: 'Quête 1',
      description: 'Habitude',
      type: 'daily',
      rank: 'E',
      status: 'active',
      reward: { totalAnnouncedXp: 15, auraShards: 1, initialExpectedNativeXp: 15 },
      createdAtUtc: '2026-11-18T00:00:00.000Z',
      acceptedAtUtc: '2026-11-18T01:00:00.000Z',
      lastProcessedDateLocal: '2026-11-18',
      rolloverCount: 0,
      timezone: 'UTC',
      criteria: [{
        id: 'c1',
        questId: 'q1',
        actionType: 'complete_habit',
        category: 'xp_funded',
        expectedNativeXpPerAction: 15,
        targetCount: 1,
        contributions: []
      }]
    },
    {
      id: 'q2',
      title: 'Quête 2',
      description: 'Habitude',
      type: 'daily',
      rank: 'E',
      status: 'active',
      reward: { totalAnnouncedXp: 15, auraShards: 1, initialExpectedNativeXp: 15 },
      createdAtUtc: '2026-11-18T00:00:00.000Z',
      acceptedAtUtc: '2026-11-18T02:00:00.000Z',
      lastProcessedDateLocal: '2026-11-18',
      rolloverCount: 0,
      timezone: 'UTC',
      criteria: [{
        id: 'c2',
        questId: 'q2',
        actionType: 'complete_habit',
        category: 'xp_funded',
        expectedNativeXpPerAction: 15,
        targetCount: 1,
        contributions: []
      }]
    }
  ];

  // 1 seule action qui contribue aux deux quêtes
  const { xpEvent } = applyCompleteHabit(storage, 'h_shared', '2026-11-18');

  // Les deux quêtes ont reçu la contribution
  assert.equal(storage.quests[0].criteria[0].contributions.length, 1);
  assert.equal(storage.quests[1].criteria[0].contributions.length, 1);

  // Mais Kuhn ne peut l'allouer qu'à UNE SEULE quête
  const result = computeQuestXPAllocations(storage);
  assert.equal(result.totalCandidateEventsCount, 1);
  assert.equal(result.totalNeedsCount, 2);
  assert.equal(result.maxMatchCount, 1); // 1 seul appariement possible !
  assert.equal(result.proposedAllocations.length, 1);
  assert.equal(result.proposedAllocations[0].allocatedEventId, xpEvent.id);

  // Et l'autre besoin reste insatisfait
  assert.equal(result.unmatchedNeeds.length, 1);
});

test('5. Une action contribuant à deux quêtes : son XPEvent ne finance qu\'une seule des deux (déterminisme acceptedAtUtc)', () => {
  const storage = createTestStorage();
  storage.habits = [{
    id: 'h_prio',
    name: 'Habitude Prioritaire',
    frequency: 'daily',
    color: '#3b82f6',
    domain: 'health',
    archived: false,
    createdAt: '2026-11-18T00:00:00.000Z'
  }];

  storage.quests = [
    {
      id: 'q_second',
      title: 'Deuxième quête acceptée (10:00)',
      description: 'Habitude',
      type: 'daily',
      rank: 'E',
      status: 'active',
      reward: { totalAnnouncedXp: 15, auraShards: 1, initialExpectedNativeXp: 15 },
      createdAtUtc: '2026-11-18T00:00:00.000Z',
      acceptedAtUtc: '2026-11-18T10:00:00.000Z', // Plus tard
      lastProcessedDateLocal: '2026-11-18',
      rolloverCount: 0,
      timezone: 'UTC',
      criteria: [{
        id: 'c_sec',
        questId: 'q_second',
        actionType: 'complete_habit',
        category: 'xp_funded',
        expectedNativeXpPerAction: 15,
        targetCount: 1,
        contributions: []
      }]
    },
    {
      id: 'q_first',
      title: 'Première quête acceptée (08:00)',
      description: 'Habitude',
      type: 'daily',
      rank: 'E',
      status: 'active',
      reward: { totalAnnouncedXp: 15, auraShards: 1, initialExpectedNativeXp: 15 },
      createdAtUtc: '2026-11-18T00:00:00.000Z',
      acceptedAtUtc: '2026-11-18T08:00:00.000Z', // Plus tôt !
      lastProcessedDateLocal: '2026-11-18',
      rolloverCount: 0,
      timezone: 'UTC',
      criteria: [{
        id: 'c_first',
        questId: 'q_first',
        actionType: 'complete_habit',
        category: 'xp_funded',
        expectedNativeXpPerAction: 15,
        targetCount: 1,
        contributions: []
      }]
    }
  ];

  applyCompleteHabit(storage, 'h_prio', '2026-11-18');

  const result = computeQuestXPAllocations(storage);
  assert.equal(result.maxMatchCount, 1);
  // Doit être alloué à q_first en vertu de la règle de priorité 1 (acceptedAtUtc 08h < 10h)
  assert.equal(result.proposedAllocations[0].questId, 'q_first');
});

test('6. XPEvent déjà alloué : exclusion du matching', () => {
  const storage = createTestStorage();
  storage.habits = [{
    id: 'h1',
    name: 'Habitude',
    frequency: 'daily',
    color: '#10b981',
    domain: 'health',
    archived: false,
    createdAt: '2026-11-18T00:00:00.000Z'
  }];

  storage.quests = [{
    id: 'q1',
    title: 'Quête',
    description: 'Habitude',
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
      id: 'c1',
      questId: 'q1',
      actionType: 'complete_habit',
      category: 'xp_funded',
      expectedNativeXpPerAction: 15,
      targetCount: 1,
      contributions: []
    }]
  }];

  const { xpEvent } = applyCompleteHabit(storage, 'h1', '2026-11-18');

  // L'événement est déjà inscrit dans questAllocations
  storage.questAllocations.push({
    id: 'alloc_existing',
    questId: 'q_other_historical',
    criterionId: 'c_other',
    allocatedEventId: xpEvent.id,
    claimedAtUtc: '2026-11-18T00:00:00.000Z',
    allocatedXpValue: 15
  });

  const result = computeQuestXPAllocations(storage);
  // Aucun événement candidat libre
  assert.equal(result.totalCandidateEventsCount, 0);
  assert.equal(result.maxMatchCount, 0);
  assert.equal(result.proposedAllocations.length, 0);
});

test('7. XPEvent quest_bonus : exclusion absolue', () => {
  const storage = createTestStorage();
  storage.quests = [{
    id: 'q1',
    title: 'Quête',
    description: 'Habitude',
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
      id: 'c1',
      questId: 'q1',
      actionType: 'complete_habit',
      category: 'xp_funded',
      expectedNativeXpPerAction: 15,
      targetCount: 1,
      contributions: [{
        id: 'cb_fake',
        actionId: 'occ_fake',
        nativeXpEventId: 'xp_bonus_1',
        contributedAtUtc: '2026-11-18T00:00:00.000Z',
        questId: 'q1',
        criterionId: 'c1',
        status: 'active'
      }]
    }]
  }];

  storage.xpEvents.push({
    id: 'xp_bonus_1',
    type: 'quest_bonus',
    value: 50,
    timestamp: '2026-11-18T00:00:00.000Z',
    relatedEntityType: 'quest'
  });

  const candidates = getCandidateXPEvents(storage);
  assert.equal(candidates.length, 0);

  const result = computeQuestXPAllocations(storage);
  assert.equal(result.maxMatchCount, 0);
});

test('8. XPEvent nul ou négatif : exclusion', () => {
  const storage = createTestStorage();
  storage.xpEvents.push(
    { id: 'xp_zero', type: 'habit_completion', value: 0, timestamp: '2026-11-18T00:00:00.000Z', relatedEntityType: 'habit' },
    { id: 'xp_neg', type: 'habit_completion', value: -15, timestamp: '2026-11-18T00:00:00.000Z', relatedEntityType: 'habit' }
  );

  const candidates = getCandidateXPEvents(storage);
  assert.equal(candidates.length, 0);
});

test('9. Contribution révoquée : exclusion', () => {
  const storage = createTestStorage();
  storage.tasks = [{
    id: 't_rev',
    title: 'Tâche Révoquée',
    completed: false,
    domain: 'career',
    priority: 'low',
    createdAt: '2026-11-18T00:00:00.000Z'
  }];

  storage.quests = [{
    id: 'q_rev',
    title: 'Quête',
    description: 'Tâche',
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
      id: 'c1',
      questId: 'q_rev',
      actionType: 'complete_task',
      category: 'xp_funded',
      expectedNativeXpPerAction: 25,
      targetCount: 1,
      contributions: []
    }]
  }];

  // Validation puis dévalidation immédiate
  applyCompleteTask(storage, 't_rev');
  applyUncompleteTask(storage, 't_rev');

  // La contribution est révoquée, l'XPEvent natif est conservé
  assert.equal(storage.xpEvents.length, 1);
  assert.equal(storage.quests[0].criteria[0].contributions[0].status, 'revoked');

  // Matching : 0 candidat (car la contribution est révoquée)
  const result = computeQuestXPAllocations(storage);
  assert.equal(result.totalCandidateEventsCount, 0);
  assert.equal(result.maxMatchCount, 0);
});

test('10. Critère action_only : aucun besoin de financement', () => {
  const storage = createTestStorage();
  storage.projects = [{
    id: 'p1',
    title: 'Projet',
    progression: 20,
    domain: 'career',
    status: 'active',
    createdAt: '2026-11-18T00:00:00.000Z'
  }];

  storage.quests = [{
    id: 'q_proj',
    title: 'Quête Projet',
    description: 'Avancer projet',
    type: 'daily',
    rank: 'E',
    status: 'active',
    reward: { totalAnnouncedXp: 50, auraShards: 1, initialExpectedNativeXp: 0 },
    createdAtUtc: '2026-11-18T00:00:00.000Z',
    acceptedAtUtc: '2026-11-18T00:00:00.000Z',
    lastProcessedDateLocal: '2026-11-18',
    rolloverCount: 0,
    timezone: 'UTC',
    criteria: [{
      id: 'c_p1',
      questId: 'q_proj',
      actionType: 'advance_project',
      category: 'action_only', // ACTION ONLY
      expectedNativeXpPerAction: 0,
      targetCount: 1,
      contributions: []
    }]
  }];

  applyAdvanceProject(storage, 'p1', 50);

  const needs = buildQuestFundingNeeds(storage.quests, storage.questAllocations);
  assert.equal(needs.length, 0);

  const result = computeQuestXPAllocations(storage);
  assert.equal(result.totalNeedsCount, 0);
  assert.equal(result.proposedAllocations.length, 0);
});

test('11. targetCount > 1 : création des besoins distincts attendus', () => {
  const storage = createTestStorage();
  storage.quests = [{
    id: 'q_three_habits',
    title: '3 Habitudes',
    description: 'Compléter 3 habitudes',
    type: 'daily',
    rank: 'D',
    status: 'active',
    reward: { totalAnnouncedXp: 45, auraShards: 2, initialExpectedNativeXp: 45 },
    createdAtUtc: '2026-11-18T00:00:00.000Z',
    acceptedAtUtc: '2026-11-18T00:00:00.000Z',
    lastProcessedDateLocal: '2026-11-18',
    rolloverCount: 0,
    timezone: 'UTC',
    criteria: [{
      id: 'c_3h',
      questId: 'q_three_habits',
      actionType: 'complete_habit',
      category: 'xp_funded',
      expectedNativeXpPerAction: 15,
      targetCount: 3, // 3 besoins distincts
      contributions: []
    }]
  }];

  const needs = buildQuestFundingNeeds(storage.quests, storage.questAllocations);
  assert.equal(needs.length, 3);
  assert.equal(needs[0].slotId, 'q_three_habits:c_3h:slot_0');
  assert.equal(needs[1].slotId, 'q_three_habits:c_3h:slot_1');
  assert.equal(needs[2].slotId, 'q_three_habits:c_3h:slot_2');
});

test('12. Occurrence unique : pas de double financement intra-quête', () => {
  const storage = createTestStorage();
  storage.habits = [{
    id: 'h1',
    name: 'Habitude',
    frequency: 'daily',
    color: '#10b981',
    domain: 'health',
    archived: false,
    createdAt: '2026-11-18T00:00:00.000Z'
  }];

  storage.quests = [{
    id: 'q_two_needs',
    title: '2 Habitudes',
    description: 'Target 2',
    type: 'daily',
    rank: 'E',
    status: 'active',
    reward: { totalAnnouncedXp: 30, auraShards: 1, initialExpectedNativeXp: 30 },
    createdAtUtc: '2026-11-18T00:00:00.000Z',
    acceptedAtUtc: '2026-11-18T00:00:00.000Z',
    lastProcessedDateLocal: '2026-11-18',
    rolloverCount: 0,
    timezone: 'UTC',
    criteria: [{
      id: 'c2',
      questId: 'q_two_needs',
      actionType: 'complete_habit',
      category: 'xp_funded',
      expectedNativeXpPerAction: 15,
      targetCount: 2,
      contributions: []
    }]
  }];

  // 1 seule habitude validée (1 occurrence)
  applyCompleteHabit(storage, 'h1', '2026-11-18');

  const result = computeQuestXPAllocations(storage);
  assert.equal(result.totalNeedsCount, 2);
  assert.equal(result.totalCandidateEventsCount, 1);
  assert.equal(result.maxMatchCount, 1);
  // Un seul besoin a été satisfait, le second reste vide
  assert.equal(result.isFullySatisfied, false);
  assert.equal(result.unmatchedNeeds.length, 1);
});

test('13. Incompatibilité entre type d\'action et XPEvent : exclusion', () => {
  const candidate = {
    event: { id: 'ev_task', type: 'task_completion', value: 25, timestamp: '2026-11-18T00:00:00Z', relatedEntityType: 'task' },
    contributedQuestCriterionKeys: new Set(['q1:c_habit']),
    contributionMap: new Map()
  };

  const habitNeed = {
    slotId: 'q1:c_habit:slot_0',
    questId: 'q1',
    criterionId: 'c_habit',
    slotIndex: 0,
    questAcceptedAtUtc: '2026-11-18T00:00:00Z',
    actionType: 'complete_habit', // ATTEND HABIT
    expectedNativeXpPerAction: 15
  };

  assert.equal(isXPEventCompatibleWithNeed(candidate, habitNeed), false);
});

test('14. Déterminisme en cas d\'égalité des dates', () => {
  const storage = createTestStorage();
  storage.habits = [{
    id: 'h1',
    name: 'Habitude',
    frequency: 'daily',
    color: '#10b981',
    domain: 'health',
    archived: false,
    createdAt: '2026-11-18T00:00:00.000Z'
  }];

  const sameTimestamp = '2026-11-18T05:00:00.000Z';

  // Deux quêtes acceptées exactement à la même date/heure
  storage.quests = [
    {
      id: 'q_beta',
      title: 'Quête Beta',
      description: 'Habitude',
      type: 'daily',
      rank: 'E',
      status: 'active',
      reward: { totalAnnouncedXp: 15, auraShards: 1, initialExpectedNativeXp: 15 },
      createdAtUtc: sameTimestamp,
      acceptedAtUtc: sameTimestamp,
      lastProcessedDateLocal: '2026-11-18',
      rolloverCount: 0,
      timezone: 'UTC',
      criteria: [{
        id: 'c_beta',
        questId: 'q_beta',
        actionType: 'complete_habit',
        category: 'xp_funded',
        expectedNativeXpPerAction: 15,
        targetCount: 1,
        contributions: []
      }]
    },
    {
      id: 'q_alpha',
      title: 'Quête Alpha',
      description: 'Habitude',
      type: 'daily',
      rank: 'E',
      status: 'active',
      reward: { totalAnnouncedXp: 15, auraShards: 1, initialExpectedNativeXp: 15 },
      createdAtUtc: sameTimestamp,
      acceptedAtUtc: sameTimestamp,
      lastProcessedDateLocal: '2026-11-18',
      rolloverCount: 0,
      timezone: 'UTC',
      criteria: [{
        id: 'c_alpha',
        questId: 'q_alpha',
        actionType: 'complete_habit',
        category: 'xp_funded',
        expectedNativeXpPerAction: 15,
        targetCount: 1,
        contributions: []
      }]
    }
  ];

  applyCompleteHabit(storage, 'h1', '2026-11-18');

  // Département strict par ID lexical : q_alpha gagne devant q_beta
  const result = computeQuestXPAllocations(storage);
  assert.equal(result.maxMatchCount, 1);
  assert.equal(result.proposedAllocations[0].questId, 'q_alpha');
});

test('15. Déterminisme malgré un ordre initial différent des tableaux', () => {
  const storage1 = createTestStorage();
  const storage2 = createTestStorage();

  storage1.habits = [
    { id: 'h1', name: 'H1', frequency: 'daily', color: '#10b981', domain: 'health', archived: false, createdAt: '2026-11-18T00:00:00.000Z' },
    { id: 'h2', name: 'H2', frequency: 'daily', color: '#3b82f6', domain: 'health', archived: false, createdAt: '2026-11-18T00:00:00.000Z' }
  ];

  storage1.quests = [
    {
      id: 'q_a',
      title: 'Quête A',
      description: 'H1',
      type: 'daily',
      rank: 'E',
      status: 'active',
      reward: { totalAnnouncedXp: 15, auraShards: 1, initialExpectedNativeXp: 15 },
      createdAtUtc: '2026-11-18T00:00:00.000Z',
      acceptedAtUtc: '2026-11-18T01:00:00.000Z',
      lastProcessedDateLocal: '2026-11-18',
      rolloverCount: 0,
      timezone: 'UTC',
      criteria: [{ id: 'ca', questId: 'q_a', actionType: 'complete_habit', category: 'xp_funded', expectedNativeXpPerAction: 15, targetCount: 1, contributions: [] }]
    },
    {
      id: 'q_b',
      title: 'Quête B',
      description: 'H2',
      type: 'daily',
      rank: 'E',
      status: 'active',
      reward: { totalAnnouncedXp: 15, auraShards: 1, initialExpectedNativeXp: 15 },
      createdAtUtc: '2026-11-18T00:00:00.000Z',
      acceptedAtUtc: '2026-11-18T02:00:00.000Z',
      lastProcessedDateLocal: '2026-11-18',
      rolloverCount: 0,
      timezone: 'UTC',
      criteria: [{ id: 'cb', questId: 'q_b', actionType: 'complete_habit', category: 'xp_funded', expectedNativeXpPerAction: 15, targetCount: 1, contributions: [] }]
    }
  ];

  applyCompleteHabit(storage1, 'h1', '2026-11-18');
  applyCompleteHabit(storage1, 'h2', '2026-11-18');

  // Stockage 2 avec les quêtes et les événements dans l'ordre inverse
  storage2.habits = [...storage1.habits].reverse();
  storage2.quests = [...storage1.quests].reverse();
  storage2.xpEvents = [...storage1.xpEvents].reverse();

  const res1 = computeQuestXPAllocations(storage1, '2026-11-18T10:00:00Z');
  const res2 = computeQuestXPAllocations(storage2, '2026-11-18T10:00:00Z');

  assert.deepEqual(res1.slotToEventMap, res2.slotToEventMap);
  assert.deepEqual(res1.eventToSlotMap, res2.eventToSlotMap);
  assert.deepEqual(res1.allocatedEventIds, res2.allocatedEventIds);
});

test('16. Préservation des allocations persistées', () => {
  const storage = createTestStorage();
  storage.habits = [{
    id: 'h1',
    name: 'Habitude',
    frequency: 'daily',
    color: '#10b981',
    domain: 'health',
    archived: false,
    createdAt: '2026-11-18T00:00:00.000Z'
  }];

  storage.quests = [{
    id: 'q1',
    title: 'Quête',
    description: '2 Habitudes',
    type: 'daily',
    rank: 'E',
    status: 'active',
    reward: { totalAnnouncedXp: 30, auraShards: 1, initialExpectedNativeXp: 30 },
    createdAtUtc: '2026-11-18T00:00:00.000Z',
    acceptedAtUtc: '2026-11-18T00:00:00.000Z',
    lastProcessedDateLocal: '2026-11-18',
    rolloverCount: 0,
    timezone: 'UTC',
    criteria: [{
      id: 'c1',
      questId: 'q1',
      actionType: 'complete_habit',
      category: 'xp_funded',
      expectedNativeXpPerAction: 15,
      targetCount: 2,
      contributions: []
    }]
  }];

  // 1 allocation historique existe déjà sur le slot 0
  storage.questAllocations.push({
    id: 'historical_alloc_1',
    questId: 'q1',
    criterionId: 'c1',
    allocatedEventId: 'xp_historical_1',
    claimedAtUtc: '2026-11-18T00:00:00.000Z',
    allocatedXpValue: 15
  });

  // Nouveau besoin extrait : uniquement slot_1
  const needs = buildQuestFundingNeeds(storage.quests, storage.questAllocations);
  assert.equal(needs.length, 1);
  assert.equal(needs[0].slotId, 'q1:c1:slot_1');
});

test('17. Détection d\'une allocation dupliquée pour un même XPEvent', () => {
  const storage = createTestStorage();
  storage.xpEvents.push({
    id: 'xp_dup',
    type: 'habit_completion',
    value: 15,
    timestamp: '2026-11-18T00:00:00.000Z',
    relatedEntityType: 'habit'
  });

  storage.questAllocations.push({
    id: 'alloc_1',
    questId: 'q1',
    criterionId: 'c1',
    allocatedEventId: 'xp_dup',
    claimedAtUtc: '2026-11-18T00:00:00.000Z',
    allocatedXpValue: 15
  });

  // Tentative d'ajouter une seconde allocation pour le même XPEvent
  const illegalProposed = [{
    id: 'alloc_2',
    questId: 'q2',
    criterionId: 'c2',
    allocatedEventId: 'xp_dup', // DUPLIQUÉ !
    claimedAtUtc: '2026-11-18T01:00:00.000Z',
    allocatedXpValue: 15
  }];

  const validation = validateAllocationInvariants(storage, illegalProposed);
  assert.equal(validation.isValid, false);
  assert.ok(validation.errors.some(e => e.includes('Violation d\'unicité globale')));
});

test('18. Respect de la calibration stricte (somme allouée <= announcedRewardXp)', () => {
  const storage = createTestStorage();
  storage.tasks = [{
    id: 't1',
    title: 'Tâche',
    completed: false,
    domain: 'career',
    priority: 'high',
    createdAt: '2026-11-18T00:00:00.000Z'
  }];

  storage.quests = [{
    id: 'q_calibrated',
    title: 'Quête Calibrée',
    description: 'Test calibration',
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
      id: 'c1',
      questId: 'q_calibrated',
      actionType: 'complete_task',
      category: 'xp_funded',
      expectedNativeXpPerAction: 25,
      targetCount: 1,
      contributions: []
    }]
  }];

  applyCompleteTask(storage, 't1');

  const result = computeQuestXPAllocations(storage);
  assert.ok(result.calibrationChecks['q_calibrated']);
  assert.equal(result.calibrationChecks['q_calibrated'].isWithinLimit, true);
  assert.equal(result.calibrationChecks['q_calibrated'].totalAllocatedXp, 25);
  assert.equal(result.calibrationChecks['q_calibrated'].announcedRewardXp, 25);
});

test('19. Cas sans matching possible', () => {
  const storage = createTestStorage();
  storage.quests = [{
    id: 'q_empty',
    title: 'Quête Sans Événements',
    description: 'Aucune action effectuée',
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
      id: 'c1',
      questId: 'q_empty',
      actionType: 'complete_habit',
      category: 'xp_funded',
      expectedNativeXpPerAction: 15,
      targetCount: 1,
      contributions: []
    }]
  }];

  const result = computeQuestXPAllocations(storage);
  assert.equal(result.totalNeedsCount, 1);
  assert.equal(result.totalCandidateEventsCount, 0);
  assert.equal(result.maxMatchCount, 0);
  assert.equal(result.isFullySatisfied, false);
  assert.equal(result.unmatchedNeeds.length, 1);
});

test('20. Matching avec plusieurs quêtes et plusieurs critères', () => {
  const storage = createTestStorage();
  storage.habits = [
    { id: 'h1', name: 'Sport', frequency: 'daily', color: '#ef4444', domain: 'health', archived: false, createdAt: '2026-11-18T00:00:00.000Z' },
    { id: 'h2', name: 'Lecture', frequency: 'daily', color: '#8b5cf6', domain: 'knowledge', archived: false, createdAt: '2026-11-18T00:00:00.000Z' }
  ];
  storage.tasks = [
    { id: 't1', title: 'Code', completed: false, domain: 'career', priority: 'high', createdAt: '2026-11-18T00:00:00.000Z' }
  ];

  storage.quests = [
    {
      id: 'q_daily_mix',
      title: 'Quête Quotidienne Mixte',
      description: 'Habitude + Tâche',
      type: 'daily',
      rank: 'D',
      status: 'active',
      reward: { totalAnnouncedXp: 40, auraShards: 2, initialExpectedNativeXp: 40 },
      createdAtUtc: '2026-11-18T00:00:00.000Z',
      acceptedAtUtc: '2026-11-18T01:00:00.000Z',
      lastProcessedDateLocal: '2026-11-18',
      rolloverCount: 0,
      timezone: 'UTC',
      criteria: [
        { id: 'c_h', questId: 'q_daily_mix', actionType: 'complete_habit', category: 'xp_funded', expectedNativeXpPerAction: 15, targetCount: 1, contributions: [] },
        { id: 'c_t', questId: 'q_daily_mix', actionType: 'complete_task', category: 'xp_funded', expectedNativeXpPerAction: 25, targetCount: 1, contributions: [] }
      ]
    },
    {
      id: 'q_journal',
      title: 'Quête Journal',
      description: 'Écrire journal',
      type: 'daily',
      rank: 'E',
      status: 'active',
      reward: { totalAnnouncedXp: 20, auraShards: 1, initialExpectedNativeXp: 20 },
      createdAtUtc: '2026-11-18T00:00:00.000Z',
      acceptedAtUtc: '2026-11-18T02:00:00.000Z',
      lastProcessedDateLocal: '2026-11-18',
      rolloverCount: 0,
      timezone: 'UTC',
      criteria: [
        { id: 'c_j', questId: 'q_journal', actionType: 'write_journal', category: 'xp_funded', expectedNativeXpPerAction: 20, targetCount: 1, contributions: [] }
      ]
    }
  ];

  // Actions
  applyCompleteHabit(storage, 'h1', '2026-11-18');
  applyCompleteTask(storage, 't1');
  applySaveJournalEntry(storage, { date: '2026-11-18', mood: 'great', reflection: 'Kuhn matching validé.' });

  const result = computeQuestXPAllocations(storage);
  assert.equal(result.totalNeedsCount, 3);
  assert.equal(result.totalCandidateEventsCount, 3);
  assert.equal(result.maxMatchCount, 3);
  assert.equal(result.isFullySatisfied, true);
  assert.equal(result.proposedAllocations.length, 3);

  // Invariants vérifiés
  const validation = validateAllocationInvariants(storage, result.proposedAllocations);
  assert.equal(validation.isValid, true);
  assert.equal(validation.errors.length, 0);
});

// =========================================================================
// TESTS ADVERSARIAUX OBLIGATOIRES (M3.2.2.3-A1)
// =========================================================================

test('21. Adversarial 1 : Deux tâches distinctes produisent deux XPEvents du même type : aucune confusion d\'identité', () => {
  const storage = createTestStorage();
  storage.tasks = [
    { id: 't1', title: 'Task 1', completed: false, domain: 'career', priority: 'medium', createdAt: '2026-11-18T00:00:00.000Z' },
    { id: 't2', title: 'Task 2', completed: false, domain: 'health', priority: 'medium', createdAt: '2026-11-18T00:00:00.000Z' }
  ];

  storage.quests = [
    {
      id: 'q1',
      title: 'Quête Tâche 1',
      description: 'Cible T1',
      type: 'daily',
      rank: 'E',
      status: 'active',
      reward: { totalAnnouncedXp: 25, auraShards: 1, initialExpectedNativeXp: 25 },
      createdAtUtc: '2026-11-18T00:00:00.000Z',
      acceptedAtUtc: '2026-11-18T00:00:00.000Z',
      lastProcessedDateLocal: '2026-11-18',
      rolloverCount: 0,
      timezone: 'UTC',
      criteria: [
        {
          id: 'c1',
          questId: 'q1',
          actionType: 'complete_task',
          category: 'xp_funded',
          expectedNativeXpPerAction: 25,
          targetCount: 1,
          constraints: { targetEntityId: 't1' },
          contributions: []
        }
      ]
    },
    {
      id: 'q2',
      title: 'Quête Tâche 2',
      description: 'Cible T2',
      type: 'daily',
      rank: 'E',
      status: 'active',
      reward: { totalAnnouncedXp: 25, auraShards: 1, initialExpectedNativeXp: 25 },
      createdAtUtc: '2026-11-18T00:00:00.000Z',
      acceptedAtUtc: '2026-11-18T01:00:00.000Z',
      lastProcessedDateLocal: '2026-11-18',
      rolloverCount: 0,
      timezone: 'UTC',
      criteria: [
        {
          id: 'c2',
          questId: 'q2',
          actionType: 'complete_task',
          category: 'xp_funded',
          expectedNativeXpPerAction: 25,
          targetCount: 1,
          constraints: { targetEntityId: 't2' },
          contributions: []
        }
      ]
    }
  ];

  // Deux tâches complétées
  const res1 = applyCompleteTask(storage, 't1');
  const res2 = applyCompleteTask(storage, 't2');

  const result = computeQuestXPAllocations(storage);
  assert.equal(result.proposedAllocations.length, 2);

  const allocQ1 = result.proposedAllocations.find(a => a.questId === 'q1');
  const allocQ2 = result.proposedAllocations.find(a => a.questId === 'q2');

  assert.ok(allocQ1);
  assert.ok(allocQ2);
  assert.equal(allocQ1.allocatedEventId, res1.xpEvent.id);
  assert.equal(allocQ2.allocatedEventId, res2.xpEvent.id);
  assert.notEqual(allocQ1.actionId, allocQ2.actionId);
});

test('22. Adversarial 2 : Un XPEvent ne peut pas financer une contribution appartenant à une autre occurrence', () => {
  const storage = createTestStorage();
  storage.tasks = [
    { id: 't1', title: 'Task 1', completed: false, domain: 'career', priority: 'medium', createdAt: '2026-11-18T00:00:00.000Z' }
  ];

  storage.quests = [{
    id: 'q1',
    title: 'Quête',
    description: 'Test',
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
      id: 'c1',
      questId: 'q1',
      actionType: 'complete_task',
      category: 'xp_funded',
      expectedNativeXpPerAction: 25,
      targetCount: 1,
      contributions: []
    }]
  }];

  const { xpEvent } = applyCompleteTask(storage, 't1');

  // On simule une tentative de falsification : un candidat avec eventId = xpEvent.id
  // mais une contribution associée qui porte un nativeXpEventId différent ('fake_event_id')
  const candidate = {
    event: xpEvent,
    contributedQuestCriterionKeys: new Set(['q1:c1']),
    contributionMap: new Map([
      ['q1:c1', {
        id: 'contrib_fake',
        actionId: 'act_other',
        nativeXpEventId: 'fake_event_id', // rupture de la chaîne d'identité
        contributedAtUtc: '2026-11-18T00:00:00.000Z',
        questId: 'q1',
        criterionId: 'c1',
        status: 'active'
      }]
    ])
  };

  const need = {
    slotId: 'q1:c1:slot_0',
    questId: 'q1',
    criterionId: 'c1',
    slotIndex: 0,
    questAcceptedAtUtc: '2026-11-18T00:00:00.000Z',
    actionType: 'complete_task',
    expectedNativeXpPerAction: 25
  };

  const compatible = isXPEventCompatibleWithNeed(candidate, need);
  assert.equal(compatible, false, 'Le matching doit refuser si nativeXpEventId !== candidate.event.id');
});

test('23. Adversarial 3 : Un XPEvent ne peut pas financer une contribution d\'une autre quête sans relation explicite valide', () => {
  const storage = createTestStorage();
  storage.habits = [
    { id: 'h1', name: 'Habit 1', frequency: 'daily', color: '#10b981', domain: 'health', archived: false, createdAt: '2026-11-18T00:00:00.000Z' }
  ];

  // Quête 1 seule active au moment de l'action
  storage.quests = [
    {
      id: 'q1',
      title: 'Quête 1',
      description: 'H1',
      type: 'daily',
      rank: 'E',
      status: 'active',
      reward: { totalAnnouncedXp: 15, auraShards: 1, initialExpectedNativeXp: 15 },
      createdAtUtc: '2026-11-18T00:00:00.000Z',
      acceptedAtUtc: '2026-11-18T00:00:00.000Z',
      lastProcessedDateLocal: '2026-11-18',
      rolloverCount: 0,
      timezone: 'UTC',
      criteria: [
        { id: 'c1', questId: 'q1', actionType: 'complete_habit', category: 'xp_funded', expectedNativeXpPerAction: 15, targetCount: 1, contributions: [] }
      ]
    }
  ];

  // Action exécutée : ne contribue qu'à q1
  const { xpEvent } = applyCompleteHabit(storage, 'h1', '2026-11-18');

  // Maintenant, on ajoute Quête 2 qui a un besoin pour complete_habit, mais AUCUNE contribution n'existe pour q2
  storage.quests.push({
    id: 'q2',
    title: 'Quête 2',
    description: 'H1',
    type: 'daily',
    rank: 'E',
    status: 'active',
    reward: { totalAnnouncedXp: 15, auraShards: 1, initialExpectedNativeXp: 15 },
    createdAtUtc: '2026-11-18T00:00:00.000Z',
    acceptedAtUtc: '2026-11-18T00:00:00.000Z',
    lastProcessedDateLocal: '2026-11-18',
    rolloverCount: 0,
    timezone: 'UTC',
    criteria: [
      { id: 'c2', questId: 'q2', actionType: 'complete_habit', category: 'xp_funded', expectedNativeXpPerAction: 15, targetCount: 1, contributions: [] }
    ]
  });

  // On simule que q1 est terminée et que seule q2 a des besoins de financement
  storage.quests = storage.quests.filter(q => q.id === 'q2');

  const result = computeQuestXPAllocations(storage);
  assert.equal(result.totalNeedsCount, 1);
  assert.equal(result.totalCandidateEventsCount, 0, 'L\'événement n\'a pas de contribution active pour q2');
  assert.equal(result.proposedAllocations.length, 0);
});

test('24. Adversarial 4 : Un événement natif dont la description contient « bonus » reste éligible si ses champs typés sont valides', () => {
  const storage = createTestStorage();
  storage.habits = [
    { id: 'h1', name: 'Habit 1', frequency: 'daily', color: '#10b981', domain: 'health', archived: false, createdAt: '2026-11-18T00:00:00.000Z' }
  ];

  storage.quests = [{
    id: 'q_desc_bonus',
    title: 'Quête',
    description: 'H1',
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
      id: 'c1',
      questId: 'q_desc_bonus',
      actionType: 'complete_habit',
      category: 'xp_funded',
      expectedNativeXpPerAction: 15,
      targetCount: 1,
      contributions: []
    }]
  }];

  const { xpEvent } = applyCompleteHabit(storage, 'h1', '2026-11-18');
  // Injecter un texte contenant "bonus" dans la description de l'événement natif
  xpEvent.description = 'Bonus spécial de rentrée scolaire';

  const candidates = getCandidateXPEvents(storage);
  assert.equal(candidates.length, 1, 'L\'événement natif ne doit PAS être exclu sur la base de sa description');

  const result = computeQuestXPAllocations(storage);
  assert.equal(result.proposedAllocations.length, 1);
  assert.equal(result.proposedAllocations[0].allocatedEventId, xpEvent.id);
});

test('25. Adversarial 5 : Un véritable quest_bonus est rejeté même sans le mot « bonus » dans sa description', () => {
  const storage = createTestStorage();
  storage.quests = [{
    id: 'q_test',
    title: 'Quête',
    description: 'Test',
    type: 'daily',
    rank: 'E',
    status: 'active',
    reward: { totalAnnouncedXp: 50, auraShards: 1, initialExpectedNativeXp: 50 },
    createdAtUtc: '2026-11-18T00:00:00.000Z',
    acceptedAtUtc: '2026-11-18T00:00:00.000Z',
    lastProcessedDateLocal: '2026-11-18',
    rolloverCount: 0,
    timezone: 'UTC',
    criteria: [{
      id: 'c1',
      questId: 'q_test',
      actionType: 'complete_task',
      category: 'xp_funded',
      expectedNativeXpPerAction: 25,
      targetCount: 1,
      contributions: []
    }]
  }];

  // Événement quest_bonus dont la description NE CONTIENT PAS le mot "bonus"
  const fakeQuestBonus = {
    id: 'qb_1',
    type: 'quest_bonus',
    relatedEntityType: 'quest',
    relatedEntityId: 'other_quest',
    value: 50,
    timestamp: '2026-11-18T10:00:00.000Z',
    description: 'Prime de performance'
  };
  storage.xpEvents.push(fakeQuestBonus);

  // Tentative d'associer une contribution à cet événement
  storage.quests[0].criteria[0].contributions.push({
    id: 'cb_qb',
    actionId: 'act_qb',
    nativeXpEventId: 'qb_1',
    contributedAtUtc: '2026-11-18T10:00:00.000Z',
    questId: 'q_test',
    criterionId: 'c1',
    status: 'active'
  });

  const candidates = getCandidateXPEvents(storage);
  assert.equal(candidates.length, 0, 'Le quest_bonus doit être exclu par son type formel');

  const result = computeQuestXPAllocations(storage);
  assert.equal(result.proposedAllocations.length, 0);
});

test('26. Adversarial 6 : Une allocation historique liée à un autre critère ne réduit pas le nombre de besoins du critère courant', () => {
  const storage = createTestStorage();
  storage.quests = [{
    id: 'q_duo',
    title: 'Quête Duo',
    description: 'Duo',
    type: 'daily',
    rank: 'E',
    status: 'active',
    reward: { totalAnnouncedXp: 40, auraShards: 1, initialExpectedNativeXp: 40 },
    createdAtUtc: '2026-11-18T00:00:00.000Z',
    acceptedAtUtc: '2026-11-18T00:00:00.000Z',
    lastProcessedDateLocal: '2026-11-18',
    rolloverCount: 0,
    timezone: 'UTC',
    criteria: [
      { id: 'crit_a', questId: 'q_duo', actionType: 'complete_habit', category: 'xp_funded', expectedNativeXpPerAction: 15, targetCount: 1, contributions: [] },
      { id: 'crit_b', questId: 'q_duo', actionType: 'complete_task', category: 'xp_funded', expectedNativeXpPerAction: 25, targetCount: 1, contributions: [] }
    ]
  }];

  // Une allocation historique existe UNIQUEMENT pour crit_a
  storage.questAllocations = [{
    id: 'alloc_hist_1',
    questId: 'q_duo',
    criterionId: 'crit_a',
    allocatedEventId: 'ev_hist_1',
    claimedAtUtc: '2026-11-18T01:00:00.000Z',
    allocatedXpValue: 15
  }];

  const needs = buildQuestFundingNeeds(storage.quests, storage.questAllocations);
  assert.equal(needs.length, 1, 'Il ne doit rester qu\'un seul besoin');
  assert.equal(needs[0].criterionId, 'crit_b', 'Le besoin restant doit appartenir à crit_b');
});

test('27. Adversarial 7 : Une allocation historique incohérente est rejetée explicitement', () => {
  const storage = createTestStorage();
  storage.quests = [{
    id: 'q_valid',
    title: 'Quête',
    description: 'Test',
    type: 'daily',
    rank: 'E',
    status: 'active',
    reward: { totalAnnouncedXp: 25, auraShards: 1, initialExpectedNativeXp: 25 },
    createdAtUtc: '2026-11-18T00:00:00.000Z',
    acceptedAtUtc: '2026-11-18T00:00:00.000Z',
    lastProcessedDateLocal: '2026-11-18',
    rolloverCount: 0,
    timezone: 'UTC',
    criteria: [
      { id: 'crit_valid', questId: 'q_valid', actionType: 'complete_task', category: 'xp_funded', expectedNativeXpPerAction: 25, targetCount: 1, contributions: [] },
      { id: 'crit_action_only', questId: 'q_valid', actionType: 'complete_session', category: 'action_only', expectedNativeXpPerAction: 0, targetCount: 1, contributions: [] }
    ]
  }];

  // Cas 1 : Allocation historique pointant vers un critère action_only
  storage.questAllocations = [{
    id: 'alloc_incoherent',
    questId: 'q_valid',
    criterionId: 'crit_action_only',
    allocatedEventId: 'ev_1',
    claimedAtUtc: '2026-11-18T00:00:00.000Z',
    allocatedXpValue: 25
  }];
  storage.xpEvents = [{ id: 'ev_1', type: 'task_completion', relatedEntityType: 'task', value: 25, timestamp: '2026-11-18T00:00:00.000Z' }];

  let validation = validateAllocationInvariants(storage, []);
  assert.equal(validation.isValid, false);
  assert.ok(validation.errors.some(e => e.includes('action_only')));

  // Cas 2 : Allocation historique pointant vers un critère inexistant
  storage.questAllocations[0].criterionId = 'crit_inexistant';
  validation = validateAllocationInvariants(storage, []);
  assert.equal(validation.isValid, false);
  assert.ok(validation.errors.some(e => e.includes('introuvable')));

  // Cas 3 : Allocation historique pointant vers une quête inexistante
  storage.questAllocations[0].questId = 'quest_inexistante';
  validation = validateAllocationInvariants(storage, []);
  assert.equal(validation.isValid, false);
  assert.ok(validation.errors.some(e => e.includes('quête') && e.includes('introuvable')));
});

test('28. Adversarial 8 : Un lot de nouvelles allocations dépassant announcedRewardXp est rejeté', () => {
  const storage = createTestStorage();
  storage.tasks = [
    { id: 't1', title: 'Tâche 1', completed: false, domain: 'career', priority: 'medium', createdAt: '2026-11-18T00:00:00.000Z' },
    { id: 't2', title: 'Tâche 2', completed: false, domain: 'career', priority: 'medium', createdAt: '2026-11-18T00:00:00.000Z' }
  ];

  // Quête avec announcedRewardXp = 25 mais 2 besoins qui exigeraient 50 XP
  storage.quests = [{
    id: 'q_overflow',
    title: 'Quête Overflow',
    description: 'Test',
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
      id: 'c1',
      questId: 'q_overflow',
      actionType: 'complete_task',
      category: 'xp_funded',
      expectedNativeXpPerAction: 25,
      targetCount: 2,
      contributions: []
    }]
  }];

  applyCompleteTask(storage, 't1');
  applyCompleteTask(storage, 't2');

  // 1. Le solveur exact B&B respecte scrupuleusement le plafond de 25 XP en n'allouant qu'1 tâche admissible (1 <= 25)
  const result = computeQuestXPAllocations(storage);
  assert.equal(result.calibrationChecks['q_overflow'].isWithinLimit, true);
  assert.equal(result.proposedAllocations.length, 1);
  assert.equal(result.proposedAllocations[0].allocatedXpValue, 25);

  // 2. Un lot forcé d'allocations excédant announcedRewardXp (2 x 25 = 50 XP > 25 XP) est formellement rejeté par validateAllocationInvariants
  const overflowAllocations = [
    {
      id: crypto.randomUUID(),
      questId: 'q_overflow',
      criterionId: 'c1',
      allocatedEventId: storage.xpEvents[0].id,
      claimedAtUtc: new Date().toISOString(),
      allocatedXpValue: 25,
      actionId: 'act_1'
    },
    {
      id: crypto.randomUUID(),
      questId: 'q_overflow',
      criterionId: 'c1',
      allocatedEventId: storage.xpEvents[1].id,
      claimedAtUtc: new Date().toISOString(),
      allocatedXpValue: 25,
      actionId: 'act_2'
    }
  ];
  const inv = validateAllocationInvariants(storage, overflowAllocations);
  assert.equal(inv.isValid, false);
  assert.ok(inv.errors.some(e => e.includes('Dépassement de calibration')));
});

test('29. Adversarial 9 : Une calibration invalide ne produit aucune allocation', () => {
  const storage = createTestStorage();
  storage.tasks = [
    { id: 't1', title: 'Tâche', completed: false, domain: 'career', priority: 'medium', createdAt: '2026-11-18T00:00:00.000Z' }
  ];

  // Quête avec calibration illégale : announcedRewardXp (10) < expectedNativeXp (25)
  storage.quests = [{
    id: 'q_bad_calib',
    title: 'Quête Illégale',
    description: 'Test',
    type: 'daily',
    rank: 'E',
    status: 'active',
    reward: { totalAnnouncedXp: 10, auraShards: 1, initialExpectedNativeXp: 25 },
    createdAtUtc: '2026-11-18T00:00:00.000Z',
    acceptedAtUtc: '2026-11-18T00:00:00.000Z',
    lastProcessedDateLocal: '2026-11-18',
    rolloverCount: 0,
    timezone: 'UTC',
    criteria: [{
      id: 'c1',
      questId: 'q_bad_calib',
      actionType: 'complete_task',
      category: 'xp_funded',
      expectedNativeXpPerAction: 25,
      targetCount: 1,
      contributions: []
    }]
  }];

  applyCompleteTask(storage, 't1');

  const result = computeQuestXPAllocations(storage);
  assert.equal(result.totalNeedsCount, 0, 'Une quête avec calibration invalide ne produit aucun besoin');
  assert.equal(result.proposedAllocations.length, 0, 'Aucune allocation ne doit être produite');
  assert.ok(result.errors.some(e => e.includes('CALIBRATION_INVALID')));
});

test('30. Adversarial 10 : Un événement natif valide peut financer le bon besoin même lorsque plusieurs événements de même type existent', () => {
  const storage = createTestStorage();
  storage.habits = [
    { id: 'h1', name: 'Habit 1', frequency: 'daily', color: '#10b981', domain: 'health', archived: false, createdAt: '2026-11-18T00:00:00.000Z' },
    { id: 'h2', name: 'Habit 2', frequency: 'daily', color: '#3b82f6', domain: 'health', archived: false, createdAt: '2026-11-18T00:00:00.000Z' },
    { id: 'h3', name: 'Habit 3', frequency: 'daily', color: '#f59e0b', domain: 'health', archived: false, createdAt: '2026-11-18T00:00:00.000Z' }
  ];

  storage.quests = [{
    id: 'q_target_h2',
    title: 'Quête Ciblée H2',
    description: 'Uniquement Habit 2',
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
      id: 'c_h2',
      questId: 'q_target_h2',
      actionType: 'complete_habit',
      category: 'xp_funded',
      expectedNativeXpPerAction: 15,
      targetCount: 1,
      constraints: { targetEntityId: 'h2' },
      contributions: []
    }]
  }];

  // 3 habitudes complétées le même jour (3 XPEvents habit_completion de même valeur 15 XP)
  applyCompleteHabit(storage, 'h1', '2026-11-18');
  const resH2 = applyCompleteHabit(storage, 'h2', '2026-11-18');
  applyCompleteHabit(storage, 'h3', '2026-11-18');

  assert.equal(storage.xpEvents.length, 3);

  const result = computeQuestXPAllocations(storage);
  assert.equal(result.totalNeedsCount, 1);
  assert.equal(result.proposedAllocations.length, 1);
  assert.equal(result.proposedAllocations[0].allocatedEventId, resH2.xpEvent.id);
  assert.equal(result.unallocatedEvents.length, 0);
});

// =========================================================================
// TESTS M3.2.2.3-A2 : MAXIMALITÉ SOUS CONTRAINTES, UNICITÉ ET CALIBRATION
// =========================================================================

test('31. Adversarial 11 : Recalcul Kuhn sous contrainte de plafond évitant un overflow de quête', () => {
  const storage = createTestStorage();
  const ev1 = { id: 'ev1_50', type: 'task_completion', value: 50, timestamp: '2026-11-18T10:00:00Z', relatedEntityId: 't1', relatedEntityType: 'task' };
  const ev2 = { id: 'ev2_25', type: 'task_completion', value: 25, timestamp: '2026-11-18T10:01:00Z', relatedEntityId: 't2', relatedEntityType: 'task' };
  storage.xpEvents = [ev1, ev2];
  storage.tasks = [
    { id: 't1', title: 'Tâche Lourde', completed: true, domain: 'career', priority: 'high', createdAt: '2026-11-18T00:00:00.000Z' },
    { id: 't2', title: 'Tâche Standard', completed: true, domain: 'career', priority: 'medium', createdAt: '2026-11-18T00:00:00.000Z' }
  ];

  // q_tight a un plafond strict de 25 XP
  // q_wide a un plafond large de 50 XP
  storage.quests = [
    {
      id: 'q_tight',
      title: 'Quête Budget Serré',
      description: '1 Tâche',
      type: 'daily',
      rank: 'E',
      status: 'active',
      reward: { totalAnnouncedXp: 25, auraShards: 1, initialExpectedNativeXp: 25 },
      createdAtUtc: '2026-11-18T00:00:00.000Z',
      acceptedAtUtc: '2026-11-18T01:00:00.000Z',
      lastProcessedDateLocal: '2026-11-18',
      rolloverCount: 0,
      timezone: 'UTC',
      criteria: [{
        id: 'c_tight',
        questId: 'q_tight',
        actionType: 'complete_task',
        category: 'xp_funded',
        expectedNativeXpPerAction: 25,
        targetCount: 1,
        contributions: [
          { id: 'cb_tight_1', questId: 'q_tight', criterionId: 'c_tight', actionId: 'act1', nativeXpEventId: 'ev1_50', actionType: 'complete_task', contributedAtUtc: '2026-11-18T10:00:00Z', status: 'active' },
          { id: 'cb_tight_2', questId: 'q_tight', criterionId: 'c_tight', actionId: 'act2', nativeXpEventId: 'ev2_25', actionType: 'complete_task', contributedAtUtc: '2026-11-18T10:01:00Z', status: 'active' }
        ]
      }]
    },
    {
      id: 'q_wide',
      title: 'Quête Budget Large',
      description: '1 Tâche',
      type: 'daily',
      rank: 'E',
      status: 'active',
      reward: { totalAnnouncedXp: 50, auraShards: 1, initialExpectedNativeXp: 25 },
      createdAtUtc: '2026-11-18T00:00:00.000Z',
      acceptedAtUtc: '2026-11-18T02:00:00.000Z',
      lastProcessedDateLocal: '2026-11-18',
      rolloverCount: 0,
      timezone: 'UTC',
      criteria: [{
        id: 'c_wide',
        questId: 'q_wide',
        actionType: 'complete_task',
        category: 'xp_funded',
        expectedNativeXpPerAction: 25,
        targetCount: 1,
        contributions: [
          { id: 'cb_wide_1', questId: 'q_wide', criterionId: 'c_wide', actionId: 'act1', nativeXpEventId: 'ev1_50', actionType: 'complete_task', contributedAtUtc: '2026-11-18T10:00:00Z', status: 'active' },
          { id: 'cb_wide_2', questId: 'q_wide', criterionId: 'c_wide', actionId: 'act2', nativeXpEventId: 'ev2_25', actionType: 'complete_task', contributedAtUtc: '2026-11-18T10:01:00Z', status: 'active' }
        ]
      }]
    }
  ];

  // Si Kuhn était naïf, q_tight (examinée en premier) prendrait ev1_50 (50 XP), provoquant un dépassement de son plafond (50 > 25)
  // Le recalcul sous contrainte doit élaguer l'arête violant le plafond et réaffecter :
  // q_tight -> ev2_25 (25 XP <= 25)
  // q_wide -> ev1_50 (50 XP <= 50)
  const result = computeQuestXPAllocations(storage);

  assert.equal(result.totalNeedsCount, 2);
  assert.equal(result.proposedAllocations.length, 2, 'Les 2 quêtes doivent être allouées sans rejet');
  assert.equal(result.isFullySatisfied, true);

  const tightAlloc = result.proposedAllocations.find(a => a.questId === 'q_tight');
  const wideAlloc = result.proposedAllocations.find(a => a.questId === 'q_wide');

  assert.ok(tightAlloc, 'q_tight doit posséder une allocation');
  assert.ok(wideAlloc, 'q_wide doit posséder une allocation');
  assert.equal(tightAlloc.allocatedEventId, 'ev2_25', 'q_tight doit recevoir t2 (25 XP)');
  assert.equal(tightAlloc.allocatedXpValue, 25);
  assert.equal(wideAlloc.allocatedEventId, 'ev1_50', 'q_wide doit recevoir t1 (50 XP)');
  assert.equal(wideAlloc.allocatedXpValue, 50);

  assert.equal(result.calibrationChecks['q_tight'].isWithinLimit, true);
  assert.equal(result.calibrationChecks['q_wide'].isWithinLimit, true);
});

test('32. Adversarial 12 : Recalcul Kuhn intra-quête avec 2 besoins et événements hétérogènes', () => {
  const storage = createTestStorage();
  const ev1 = { id: 'ev1_25', type: 'task_completion', value: 25, timestamp: '2026-11-18T10:00:00Z', relatedEntityId: 't1', relatedEntityType: 'task' };
  const ev2 = { id: 'ev2_15', type: 'task_completion', value: 15, timestamp: '2026-11-18T10:01:00Z', relatedEntityId: 't2', relatedEntityType: 'task' };
  const ev3 = { id: 'ev3_15', type: 'task_completion', value: 15, timestamp: '2026-11-18T10:02:00Z', relatedEntityId: 't3', relatedEntityType: 'task' };
  storage.xpEvents = [ev1, ev2, ev3];
  storage.tasks = [
    { id: 't1', title: 'Tâche 1', completed: true, domain: 'career', priority: 'high', createdAt: '2026-11-18T00:00:00.000Z' },
    { id: 't2', title: 'Tâche 2', completed: true, domain: 'career', priority: 'medium', createdAt: '2026-11-18T00:00:00.000Z' },
    { id: 't3', title: 'Tâche 3', completed: true, domain: 'career', priority: 'medium', createdAt: '2026-11-18T00:00:00.000Z' }
  ];

  // Quête avec 2 besoins et un plafond de 35 XP
  storage.quests = [{
    id: 'q_multi',
    title: 'Quête 2 Tâches',
    description: 'Plafond 35 XP',
    type: 'daily',
    rank: 'E',
    status: 'active',
    reward: { totalAnnouncedXp: 35, auraShards: 1, initialExpectedNativeXp: 30 },
    createdAtUtc: '2026-11-18T00:00:00.000Z',
    acceptedAtUtc: '2026-11-18T01:00:00.000Z',
    lastProcessedDateLocal: '2026-11-18',
    rolloverCount: 0,
    timezone: 'UTC',
    criteria: [{
      id: 'c_multi',
      questId: 'q_multi',
      actionType: 'complete_task',
      category: 'xp_funded',
      expectedNativeXpPerAction: 15,
      targetCount: 2,
      contributions: [
        { id: 'cb1', questId: 'q_multi', criterionId: 'c_multi', actionId: 'act1', nativeXpEventId: 'ev1_25', actionType: 'complete_task', contributedAtUtc: '2026-11-18T10:00:00Z', status: 'active' },
        { id: 'cb2', questId: 'q_multi', criterionId: 'c_multi', actionId: 'act2', nativeXpEventId: 'ev2_15', actionType: 'complete_task', contributedAtUtc: '2026-11-18T10:01:00Z', status: 'active' },
        { id: 'cb3', questId: 'q_multi', criterionId: 'c_multi', actionId: 'act3', nativeXpEventId: 'ev3_15', actionType: 'complete_task', contributedAtUtc: '2026-11-18T10:02:00Z', status: 'active' }
      ]
    }]
  }];

  // Valeurs : ev1 = 25 XP, ev2 = 15 XP, ev3 = 15 XP
  // Initial unconstrained Kuhn prendrait ev1 + ev2 = 40 XP > 35 XP (dépassement !)
  // Le recalcul sous contrainte doit élaguer l'arête lourde ev1 pour trouver :
  // ev2 + ev3 = 30 XP <= 35 XP (solution admissible préservant la cardinalité 2 !)
  const result = computeQuestXPAllocations(storage);

  assert.equal(result.totalNeedsCount, 2);
  assert.equal(result.proposedAllocations.length, 2, 'Les 2 besoins doivent être alloués');
  assert.equal(result.isFullySatisfied, true);

  const allocatedIds = result.proposedAllocations.map(a => a.allocatedEventId);
  assert.ok(!allocatedIds.includes('ev1_25'), 'L événement lourd ev1_25 (25 XP) doit avoir été écarté pour respecter le plafond');
  assert.ok(allocatedIds.includes('ev2_15'), 'ev2_15 (15 XP) doit être alloué');
  assert.ok(allocatedIds.includes('ev3_15'), 'ev3_15 (15 XP) doit être alloué');

  const totalAllocated = result.proposedAllocations.reduce((sum, a) => sum + a.allocatedXpValue, 0);
  assert.equal(totalAllocated, 30);
  assert.equal(result.calibrationChecks['q_multi'].isWithinLimit, true);
});

test('33. Invariant unique(questId, actionId) intra-quête : deux allocations pour le même actionId sont rejetées', () => {
  const storage = createTestStorage();
  storage.quests = [{
    id: 'q1',
    title: 'Quête Multicritère',
    description: 'Test',
    type: 'daily',
    rank: 'E',
    status: 'active',
    reward: { totalAnnouncedXp: 50, auraShards: 1, initialExpectedNativeXp: 50 },
    createdAtUtc: '2026-11-18T00:00:00.000Z',
    acceptedAtUtc: '2026-11-18T01:00:00.000Z',
    lastProcessedDateLocal: '2026-11-18',
    rolloverCount: 0,
    timezone: 'UTC',
    criteria: [
      { id: 'c1', questId: 'q1', actionType: 'complete_task', category: 'xp_funded', expectedNativeXpPerAction: 25, targetCount: 1, contributions: [] },
      { id: 'c2', questId: 'q1', actionType: 'complete_task', category: 'xp_funded', expectedNativeXpPerAction: 25, targetCount: 1, contributions: [] }
    ]
  }];

  storage.xpEvents = [
    { id: 'ev1', type: 'task_completion', value: 25, timestamp: '2026-11-18T10:00:00Z', relatedEntityId: 't1', relatedEntityType: 'task' },
    { id: 'ev2', type: 'task_completion', value: 25, timestamp: '2026-11-18T10:05:00Z', relatedEntityId: 't2', relatedEntityType: 'task' }
  ];

  // Deux allocations portant le MÊME actionId pour la même quête q1
  const badAllocations = [
    {
      id: crypto.randomUUID(),
      questId: 'q1',
      criterionId: 'c1',
      allocatedEventId: 'ev1',
      claimedAtUtc: '2026-11-18T10:10:00Z',
      allocatedXpValue: 25,
      actionId: 'act_same_occurrence'
    },
    {
      id: crypto.randomUUID(),
      questId: 'q1',
      criterionId: 'c2',
      allocatedEventId: 'ev2',
      claimedAtUtc: '2026-11-18T10:10:00Z',
      allocatedXpValue: 25,
      actionId: 'act_same_occurrence'
    }
  ];

  const validation = validateAllocationInvariants(storage, badAllocations);
  assert.equal(validation.isValid, false);
  assert.ok(validation.errors.some(e => e.includes('Violation de l\'invariant unique(questId, actionId)')));
});

test('34. Deux contributions dans la même quête partageant le même actionId ne financent pas deux besoins', () => {
  const storage = createTestStorage();
  storage.quests = [{
    id: 'q1',
    title: 'Quête Test',
    description: 'Test',
    type: 'daily',
    rank: 'E',
    status: 'active',
    reward: { totalAnnouncedXp: 50, auraShards: 1, initialExpectedNativeXp: 50 },
    createdAtUtc: '2026-11-18T00:00:00.000Z',
    acceptedAtUtc: '2026-11-18T01:00:00.000Z',
    lastProcessedDateLocal: '2026-11-18',
    rolloverCount: 0,
    timezone: 'UTC',
    criteria: [
      {
        id: 'c1',
        questId: 'q1',
        actionType: 'complete_task',
        category: 'xp_funded',
        expectedNativeXpPerAction: 25,
        targetCount: 1,
        contributions: [{
          id: 'cb1',
          questId: 'q1',
          criterionId: 'c1',
          actionType: 'complete_task',
          actionId: 'act_single_occ',
          nativeXpEventId: 'ev1',
          contributedAtUtc: '2026-11-18T10:00:00Z',
          status: 'active'
        }]
      },
      {
        id: 'c2',
        questId: 'q1',
        actionType: 'complete_task',
        category: 'xp_funded',
        expectedNativeXpPerAction: 25,
        targetCount: 1,
        contributions: [{
          id: 'cb2',
          questId: 'q1',
          criterionId: 'c2',
          actionType: 'complete_task',
          actionId: 'act_single_occ', // Même actionId !
          nativeXpEventId: 'ev2',
          contributedAtUtc: '2026-11-18T10:00:00Z',
          status: 'active'
        }]
      }
    ]
  }];

  storage.xpEvents = [
    { id: 'ev1', type: 'task_completion', value: 25, timestamp: '2026-11-18T10:00:00Z', relatedEntityId: 't1', relatedEntityType: 'task' },
    { id: 'ev2', type: 'task_completion', value: 25, timestamp: '2026-11-18T10:05:00Z', relatedEntityId: 't2', relatedEntityType: 'task' }
  ];

  const result = computeQuestXPAllocations(storage);
  // Le moteur ne doit pas allouer deux fois la même occurrence physique à la même quête
  const q1Allocs = result.proposedAllocations.filter(a => a.questId === 'q1');
  const actionIds = q1Allocs.map(a => a.actionId);
  const uniqueActionIds = new Set(actionIds);
  assert.equal(actionIds.length, uniqueActionIds.size, 'Aucune collision d\'actionId autorisée dans la même quête');
});

test('35. Partage légitime d\'une occurrence actionId entre deux quêtes distinctes : validé', () => {
  const storage = createTestStorage();
  storage.quests = [
    {
      id: 'q_a',
      title: 'Quête A',
      description: 'Test',
      type: 'daily',
      rank: 'E',
      status: 'active',
      reward: { totalAnnouncedXp: 25, auraShards: 1, initialExpectedNativeXp: 25 },
      createdAtUtc: '2026-11-18T00:00:00.000Z',
      acceptedAtUtc: '2026-11-18T01:00:00.000Z',
      lastProcessedDateLocal: '2026-11-18',
      rolloverCount: 0,
      timezone: 'UTC',
      criteria: [{ id: 'ca', questId: 'q_a', actionType: 'complete_task', category: 'xp_funded', expectedNativeXpPerAction: 25, targetCount: 1, contributions: [] }]
    },
    {
      id: 'q_b',
      title: 'Quête B',
      description: 'Test',
      type: 'daily',
      rank: 'E',
      status: 'active',
      reward: { totalAnnouncedXp: 25, auraShards: 1, initialExpectedNativeXp: 25 },
      createdAtUtc: '2026-11-18T00:00:00.000Z',
      acceptedAtUtc: '2026-11-18T02:00:00.000Z',
      lastProcessedDateLocal: '2026-11-18',
      rolloverCount: 0,
      timezone: 'UTC',
      criteria: [{ id: 'cb', questId: 'q_b', actionType: 'complete_task', category: 'xp_funded', expectedNativeXpPerAction: 25, targetCount: 1, contributions: [] }]
    }
  ];

  storage.xpEvents = [
    { id: 'ev1', type: 'task_completion', value: 25, timestamp: '2026-11-18T10:00:00Z', relatedEntityId: 't1', relatedEntityType: 'task' },
    { id: 'ev2', type: 'task_completion', value: 25, timestamp: '2026-11-18T10:05:00Z', relatedEntityId: 't2', relatedEntityType: 'task' }
  ];

  // Deux allocations pour DEUX quêtes DISTINCTES partageant légitimement le même actionId
  const validSharedAllocations = [
    {
      id: crypto.randomUUID(),
      questId: 'q_a',
      criterionId: 'ca',
      allocatedEventId: 'ev1',
      claimedAtUtc: '2026-11-18T10:10:00Z',
      allocatedXpValue: 25,
      actionId: 'act_shared_across_quests'
    },
    {
      id: crypto.randomUUID(),
      questId: 'q_b',
      criterionId: 'cb',
      allocatedEventId: 'ev2',
      claimedAtUtc: '2026-11-18T10:10:00Z',
      allocatedXpValue: 25,
      actionId: 'act_shared_across_quests'
    }
  ];

  const validation = validateAllocationInvariants(storage, validSharedAllocations);
  assert.equal(validation.isValid, true);
  assert.equal(validation.errors.length, 0);
});

test('36. Allocations historiques contenant un doublon (questId, actionId) : rejetées par validateAllocationInvariants', () => {
  const storage = createTestStorage();
  storage.quests = [{
    id: 'q1',
    title: 'Quête Multicritère',
    description: 'Test',
    type: 'daily',
    rank: 'E',
    status: 'active',
    reward: { totalAnnouncedXp: 50, auraShards: 1, initialExpectedNativeXp: 50 },
    createdAtUtc: '2026-11-18T00:00:00.000Z',
    acceptedAtUtc: '2026-11-18T01:00:00.000Z',
    lastProcessedDateLocal: '2026-11-18',
    rolloverCount: 0,
    timezone: 'UTC',
    criteria: [
      { id: 'c1', questId: 'q1', actionType: 'complete_task', category: 'xp_funded', expectedNativeXpPerAction: 25, targetCount: 1, contributions: [] },
      { id: 'c2', questId: 'q1', actionType: 'complete_task', category: 'xp_funded', expectedNativeXpPerAction: 25, targetCount: 1, contributions: [] }
    ]
  }];

  storage.xpEvents = [
    { id: 'ev1', type: 'task_completion', value: 25, timestamp: '2026-11-18T10:00:00Z', relatedEntityId: 't1', relatedEntityType: 'task' },
    { id: 'ev2', type: 'task_completion', value: 25, timestamp: '2026-11-18T10:05:00Z', relatedEntityId: 't2', relatedEntityType: 'task' }
  ];

  // Le stockage contient déjà deux allocations historiques avec le même actionId pour q1
  storage.questAllocations = [
    {
      id: crypto.randomUUID(),
      questId: 'q1',
      criterionId: 'c1',
      allocatedEventId: 'ev1',
      claimedAtUtc: '2026-11-18T10:10:00Z',
      allocatedXpValue: 25,
      actionId: 'act_historical_dup'
    },
    {
      id: crypto.randomUUID(),
      questId: 'q1',
      criterionId: 'c2',
      allocatedEventId: 'ev2',
      claimedAtUtc: '2026-11-18T10:10:00Z',
      allocatedXpValue: 25,
      actionId: 'act_historical_dup'
    }
  ];

  const validation = validateAllocationInvariants(storage, []);
  assert.equal(validation.isValid, false);
  assert.ok(validation.errors.some(e => e.includes('Violation de l\'invariant unique(questId, actionId)')));
});

test('37. Snapshot de calibration : divergence totalAnnouncedXp < initialExpectedNativeXp rejetée', () => {
  const storage = createTestStorage();
  storage.quests = [{
    id: 'q_divergent',
    title: 'Quête Divergente',
    description: 'Test snapshot',
    type: 'daily',
    rank: 'E',
    status: 'active',
    reward: { totalAnnouncedXp: 20, auraShards: 1, initialExpectedNativeXp: 30 }, // 20 < 30 : DIVERGENCE !
    createdAtUtc: '2026-11-18T00:00:00.000Z',
    acceptedAtUtc: '2026-11-18T01:00:00.000Z',
    lastProcessedDateLocal: '2026-11-18',
    rolloverCount: 0,
    timezone: 'UTC',
    criteria: [{ id: 'c1', questId: 'q_divergent', actionType: 'complete_task', category: 'xp_funded', expectedNativeXpPerAction: 30, targetCount: 1, contributions: [] }]
  }];

  const validation = validateAllocationInvariants(storage, []);
  assert.equal(validation.isValid, false);
  assert.ok(validation.errors.some(e => e.includes('Divergence de calibration')));
});

// =========================================================================
// TESTS M3.2.2.3-A3 : TESTS DIFFÉRENTIELS, CONTRE-EXEMPLES ET INVARIANTS HISTORIQUES
// =========================================================================

test('38. Tests différentiels : conformité Kuhn vs solveur exhaustif de référence sur scénarios déterministes', () => {
  // Solveur exhaustif de référence pour petits graphes
  function solveExhaustiveAdmissible(storage) {
    const existingAllocations = storage.questAllocations || [];
    const needs = buildQuestFundingNeeds(storage.quests, existingAllocations);
    const candidateEvents = getCandidateXPEvents(storage);
    const questsMap = new Map((storage.quests || []).map(q => [q.id, q]));
    const histXp = new Map();
    for (const a of existingAllocations) {
      histXp.set(a.questId, (histXp.get(a.questId) || 0) + a.allocatedXpValue);
    }

    const adj = needs.map(need => {
      const list = [];
      for (let vIdx = 0; vIdx < candidateEvents.length; vIdx++) {
        if (isXPEventCompatibleWithNeed(candidateEvents[vIdx], need, existingAllocations)) {
          list.push(vIdx);
        }
      }
      return list;
    });

    let bestCard = 0;
    const matchedV = new Array(candidateEvents.length).fill(false);
    const questXp = new Map();
    const questActions = new Map();
    for (const [qId] of questsMap.entries()) {
      questXp.set(qId, histXp.get(qId) || 0);
      questActions.set(qId, new Set());
    }
    const curMatch = [];

    function search(uIdx) {
      if (curMatch.length + (needs.length - uIdx) < bestCard) return;
      if (uIdx === needs.length) {
        if (curMatch.length > bestCard) {
          bestCard = curMatch.length;
        }
        return;
      }

      const need = needs[uIdx];
      const quest = questsMap.get(need.questId);
      const maxBudget = quest?.reward?.totalAnnouncedXp ?? Infinity;
      const curXp = questXp.get(need.questId) || 0;
      const actionSet = questActions.get(need.questId);

      for (const vIdx of adj[uIdx]) {
        if (!matchedV[vIdx]) {
          const cand = candidateEvents[vIdx];
          const ev = cand.event;
          const qcKey = need.questId + ':' + need.criterionId;
          const cb = cand.contributionMap.get(qcKey);
          const actId = cb?.actionId;

          if (curXp + ev.value > maxBudget) continue;
          if (actId && actionSet.has(actId)) continue;

          matchedV[vIdx] = true;
          questXp.set(need.questId, curXp + ev.value);
          if (actId) actionSet.add(actId);
          curMatch.push({ uIdx, vIdx });

          search(uIdx + 1);

          curMatch.pop();
          if (actId) actionSet.delete(actId);
          questXp.set(need.questId, curXp);
          matchedV[vIdx] = false;
        }
      }
      search(uIdx + 1);
    }

    search(0);
    return { bestCard, needsCount: needs.length, candidateCount: candidateEvents.length };
  }

  // Vérification de 30 graphes avec barème standard régulier
  for (let seed = 1; seed <= 30; seed++) {
    const s = createTestStorage();
    const numQuests = 2 + (seed % 2);

    for (let q = 0; q < numQuests; q++) {
      const qId = 'q_' + q;
      const targetCount = 1 + ((seed + q) % 2);
      const budget = targetCount * 25;
      s.quests.push({
        id: qId,
        title: 'Quête ' + qId,
        description: 'Test',
        type: 'daily',
        rank: 'E',
        status: 'active',
        reward: { totalAnnouncedXp: budget, auraShards: 1, initialExpectedNativeXp: budget },
        createdAtUtc: '2026-11-18T00:00:00.000Z',
        acceptedAtUtc: '2026-11-18T0' + (q + 1) + ':00:00.000Z',
        lastProcessedDateLocal: '2026-11-18',
        rolloverCount: 0,
        timezone: 'UTC',
        criteria: [{
          id: 'c_' + q,
          questId: qId,
          actionType: 'complete_task',
          category: 'xp_funded',
          expectedNativeXpPerAction: 25,
          targetCount,
          contributions: []
        }]
      });
    }

    const numEvents = 2 + (seed % 3);
    for (let e = 0; e < numEvents; e++) {
      const evId = 'ev_' + e;
      const taskId = 't_' + e;
      s.tasks.push({ id: taskId, title: 'Task ' + e, completed: true, domain: 'career', priority: 'medium', createdAt: '2026-11-18T00:00:00.000Z' });
      s.xpEvents.push({ id: evId, type: 'task_completion', value: 25, timestamp: '2026-11-18T10:0' + e + ':00Z', relatedEntityId: taskId, relatedEntityType: 'task' });

      for (let q = 0; q < numQuests; q++) {
        if ((seed + e + q) % 2 === 0) {
          s.quests[q].criteria[0].contributions.push({
            id: 'cb_' + q + '_' + e,
            questId: s.quests[q].id,
            criterionId: s.quests[q].criteria[0].id,
            actionId: 'act_' + e,
            nativeXpEventId: evId,
            actionType: 'complete_task',
            contributedAtUtc: '2026-11-18T10:0' + e + ':00Z',
            status: 'active'
          });
        }
      }
    }

    const exact = solveExhaustiveAdmissible(s);
    const engineRes = computeQuestXPAllocations(s);

    // 1. Zéro dépassement de budget
    for (const [questId, check] of Object.entries(engineRes.calibrationChecks)) {
      assert.ok(check.isWithinLimit, `Plafond dépassé pour la quête ${questId} sur seed ${seed}`);
    }

    // 2. Validation formelle des invariants
    const inv = validateAllocationInvariants(s, engineRes.proposedAllocations);
    assert.equal(inv.isValid, true, `Invariants violés sur seed ${seed} : ${inv.errors.join(', ')}`);

    // 3. Sur les graphes à barème homogène sans dépassement induit, Kuhn égale l'exact
    assert.equal(engineRes.proposedAllocations.length, exact.bestCard, `Écart de cardinalité sur seed ${seed}`);
  }
});

test('39. Audit adversarial : mise en évidence des limites du pruning heuristique face aux contraintes de sac-à-dos', () => {
  // Scénario adversarial de Seed 2 :
  // 4 quêtes avec budgets hétérogènes :
  // - q_0 : budget 25, 1 besoin (accepte ev0, ev2, ev4)
  // - q_1 : budget 75, 2 besoins (accepte ev1, ev3)
  // - q_2 : budget 50, 1 besoin (accepte ev0, ev2, ev4)
  // - q_3 : budget 75, 2 besoins (accepte ev1, ev3)
  // Événements : ev0..ev4 valant TOUS 50 XP.
  //
  // Analyse théorique :
  // - q_0 ne peut JAMAIS accepter un événement de 50 XP (50 > 25).
  // - q_1 et q_3 ne peuvent accepter qu'UN SEUL événement de 50 XP chacune (50 <= 75, mais 100 > 75).
  // - q_2 peut accepter exactement UN événement de 50 XP (50 <= 50).
  //
  // Solution admissible maximale exhaustive (cardinalité 3) :
  // q_2 -> ev0 (50 XP), q_1 -> ev1 (50 XP), q_3 -> ev3 (50 XP) -> Total = 3 allocations valides !
  //
  // Résultat du pruning itératif glouton actuel :
  // Le matching initial prend 5 allocations (dont q_0 et q_1 en dépassement).
  // Le pruning désactive les arêtes les plus lourdes, mais comme la cardinalité 5 ne peut être atteinte
  // sans violation, la condition `length === currentEval.length` échoue, et q_0 et q_1 sont intégralement rejetées.
  // L'algorithme actuel s'arrête à 1 allocation au lieu des 3 optimales.

  const storage = createTestStorage();
  storage.quests = [
    {
      id: 'q_0',
      title: 'Q0',
      description: 'Test',
      type: 'daily',
      rank: 'E',
      status: 'active',
      reward: { totalAnnouncedXp: 25, auraShards: 1, initialExpectedNativeXp: 25 },
      createdAtUtc: '2026-11-18T00:00:00.000Z',
      acceptedAtUtc: '2026-11-18T01:00:00.000Z',
      lastProcessedDateLocal: '2026-11-18',
      rolloverCount: 0,
      timezone: 'UTC',
      criteria: [{ id: 'c_0', questId: 'q_0', actionType: 'complete_task', category: 'xp_funded', expectedNativeXpPerAction: 25, targetCount: 1, contributions: [] }]
    },
    {
      id: 'q_1',
      title: 'Q1',
      description: 'Test',
      type: 'daily',
      rank: 'E',
      status: 'active',
      reward: { totalAnnouncedXp: 75, auraShards: 1, initialExpectedNativeXp: 50 },
      createdAtUtc: '2026-11-18T00:00:00.000Z',
      acceptedAtUtc: '2026-11-18T02:00:00.000Z',
      lastProcessedDateLocal: '2026-11-18',
      rolloverCount: 0,
      timezone: 'UTC',
      criteria: [{ id: 'c_1', questId: 'q_1', actionType: 'complete_task', category: 'xp_funded', expectedNativeXpPerAction: 25, targetCount: 2, contributions: [] }]
    },
    {
      id: 'q_2',
      title: 'Q2',
      description: 'Test',
      type: 'daily',
      rank: 'E',
      status: 'active',
      reward: { totalAnnouncedXp: 50, auraShards: 1, initialExpectedNativeXp: 25 },
      createdAtUtc: '2026-11-18T00:00:00.000Z',
      acceptedAtUtc: '2026-11-18T03:00:00.000Z',
      lastProcessedDateLocal: '2026-11-18',
      rolloverCount: 0,
      timezone: 'UTC',
      criteria: [{ id: 'c_2', questId: 'q_2', actionType: 'complete_task', category: 'xp_funded', expectedNativeXpPerAction: 25, targetCount: 1, contributions: [] }]
    },
    {
      id: 'q_3',
      title: 'Q3',
      description: 'Test',
      type: 'daily',
      rank: 'E',
      status: 'active',
      reward: { totalAnnouncedXp: 75, auraShards: 1, initialExpectedNativeXp: 50 },
      createdAtUtc: '2026-11-18T00:00:00.000Z',
      acceptedAtUtc: '2026-11-18T04:00:00.000Z',
      lastProcessedDateLocal: '2026-11-18',
      rolloverCount: 0,
      timezone: 'UTC',
      criteria: [{ id: 'c_3', questId: 'q_3', actionType: 'complete_task', category: 'xp_funded', expectedNativeXpPerAction: 25, targetCount: 2, contributions: [] }]
    }
  ];

  // 5 événements valant 50 XP chacun
  storage.xpEvents = [
    { id: 'ev_0', type: 'task_completion', value: 50, timestamp: '2026-11-18T10:00:00Z', relatedEntityId: 't0', relatedEntityType: 'task' },
    { id: 'ev_1', type: 'task_completion', value: 50, timestamp: '2026-11-18T10:01:00Z', relatedEntityId: 't1', relatedEntityType: 'task' },
    { id: 'ev_2', type: 'task_completion', value: 50, timestamp: '2026-11-18T10:02:00Z', relatedEntityId: 't2', relatedEntityType: 'task' },
    { id: 'ev_3', type: 'task_completion', value: 50, timestamp: '2026-11-18T10:03:00Z', relatedEntityId: 't3', relatedEntityType: 'task' },
    { id: 'ev_4', type: 'task_completion', value: 50, timestamp: '2026-11-18T10:04:00Z', relatedEntityId: 't4', relatedEntityType: 'task' }
  ];

  storage.quests[0].criteria[0].contributions = [
    { id: 'cb0_0', questId: 'q_0', criterionId: 'c_0', actionId: 'act_0', nativeXpEventId: 'ev_0', actionType: 'complete_task', contributedAtUtc: '2026-11-18T10:00:00Z', status: 'active' },
    { id: 'cb0_2', questId: 'q_0', criterionId: 'c_0', actionId: 'act_2', nativeXpEventId: 'ev_2', actionType: 'complete_task', contributedAtUtc: '2026-11-18T10:02:00Z', status: 'active' },
    { id: 'cb0_4', questId: 'q_0', criterionId: 'c_0', actionId: 'act_4', nativeXpEventId: 'ev_4', actionType: 'complete_task', contributedAtUtc: '2026-11-18T10:04:00Z', status: 'active' }
  ];
  storage.quests[1].criteria[0].contributions = [
    { id: 'cb1_1', questId: 'q_1', criterionId: 'c_1', actionId: 'act_1', nativeXpEventId: 'ev_1', actionType: 'complete_task', contributedAtUtc: '2026-11-18T10:01:00Z', status: 'active' },
    { id: 'cb1_3', questId: 'q_1', criterionId: 'c_1', actionId: 'act_3', nativeXpEventId: 'ev_3', actionType: 'complete_task', contributedAtUtc: '2026-11-18T10:03:00Z', status: 'active' }
  ];
  storage.quests[2].criteria[0].contributions = [
    { id: 'cb2_0', questId: 'q_2', criterionId: 'c_2', actionId: 'act_0', nativeXpEventId: 'ev_0', actionType: 'complete_task', contributedAtUtc: '2026-11-18T10:00:00Z', status: 'active' },
    { id: 'cb2_2', questId: 'q_2', criterionId: 'c_2', actionId: 'act_2', nativeXpEventId: 'ev_2', actionType: 'complete_task', contributedAtUtc: '2026-11-18T10:02:00Z', status: 'active' },
    { id: 'cb2_4', questId: 'q_2', criterionId: 'c_2', actionId: 'act_4', nativeXpEventId: 'ev_4', actionType: 'complete_task', contributedAtUtc: '2026-11-18T10:04:00Z', status: 'active' }
  ];
  storage.quests[3].criteria[0].contributions = [
    { id: 'cb3_1', questId: 'q_3', criterionId: 'c_3', actionId: 'act_1', nativeXpEventId: 'ev_1', actionType: 'complete_task', contributedAtUtc: '2026-11-18T10:01:00Z', status: 'active' },
    { id: 'cb3_3', questId: 'q_3', criterionId: 'c_3', actionId: 'act_3', nativeXpEventId: 'ev_3', actionType: 'complete_task', contributedAtUtc: '2026-11-18T10:03:00Z', status: 'active' }
  ];

  const result = computeQuestXPAllocations(storage);

  // Vérification de sécurité : le moteur NE DÉPASSE AUCUN BUDGET
  assert.equal(result.calibrationChecks['q_2'].isWithinLimit, true);
  assert.equal(result.proposedAllocations.every(a => a.allocatedXpValue <= 50), true);

  // Le solveur exact Branch and Bound surmonte les limites de l'ancienne heuristique et trouve les 3 allocations admissibles
  assert.equal(result.proposedAllocations.length, 3, 'Le solveur exact Branch and Bound trouve les 3 allocations admissibles maximales');
  assert.equal(result.solverUsed, 'branch_and_bound');
  assert.equal(result.solverStatus, 'optimal');

  // L'invariant est respecté sur ce qui est alloué
  const inv = validateAllocationInvariants(storage, result.proposedAllocations);
  assert.equal(inv.isValid, true);
});

test('40. Intégrité relationnelle des allocations historiques : vérification stricte de contributionId et du statut actif', () => {
  const storage = createTestStorage();
  storage.quests = [{
    id: 'q_hist_check',
    title: 'Quête Historique',
    description: 'Test',
    type: 'daily',
    rank: 'E',
    status: 'active',
    reward: { totalAnnouncedXp: 50, auraShards: 1, initialExpectedNativeXp: 50 },
    createdAtUtc: '2026-11-18T00:00:00.000Z',
    acceptedAtUtc: '2026-11-18T01:00:00.000Z',
    lastProcessedDateLocal: '2026-11-18',
    rolloverCount: 0,
    timezone: 'UTC',
    criteria: [{
      id: 'c_hist',
      questId: 'q_hist_check',
      actionType: 'complete_task',
      category: 'xp_funded',
      expectedNativeXpPerAction: 25,
      targetCount: 2,
      contributions: [
        {
          id: 'cb_valid_active',
          questId: 'q_hist_check',
          criterionId: 'c_hist',
          actionId: 'act_valid',
          nativeXpEventId: 'ev_valid',
          actionType: 'complete_task',
          contributedAtUtc: '2026-11-18T10:00:00Z',
          status: 'active'
        },
        {
          id: 'cb_revoked',
          questId: 'q_hist_check',
          criterionId: 'c_hist',
          actionId: 'act_revoked',
          nativeXpEventId: 'ev_revoked',
          actionType: 'complete_task',
          contributedAtUtc: '2026-11-18T10:01:00Z',
          status: 'revoked'
        }
      ]
    }]
  }];

  storage.xpEvents = [
    { id: 'ev_valid', type: 'task_completion', value: 25, timestamp: '2026-11-18T10:00:00Z', relatedEntityId: 't1', relatedEntityType: 'task' },
    { id: 'ev_revoked', type: 'task_completion', value: 25, timestamp: '2026-11-18T10:01:00Z', relatedEntityId: 't2', relatedEntityType: 'task' }
  ];

  // 1. Allocation historique valide
  storage.questAllocations = [{
    id: crypto.randomUUID(),
    questId: 'q_hist_check',
    criterionId: 'c_hist',
    allocatedEventId: 'ev_valid',
    claimedAtUtc: '2026-11-18T10:05:00Z',
    allocatedXpValue: 25,
    contributionId: 'cb_valid_active',
    actionId: 'act_valid'
  }];

  let inv = validateAllocationInvariants(storage, []);
  assert.equal(inv.isValid, true);

  // 2. Allocation historique pointant vers une contribution révoquée : REJETÉE
  storage.questAllocations[0].contributionId = 'cb_revoked';
  storage.questAllocations[0].allocatedEventId = 'ev_revoked';
  inv = validateAllocationInvariants(storage, []);
  assert.equal(inv.isValid, false);
  assert.ok(inv.errors.some(e => e.includes('statut non actif')));

  // 3. Allocation historique pointant vers un contributionId inexistant : REJETÉE
  storage.questAllocations[0].contributionId = 'cb_non_existent';
  inv = validateAllocationInvariants(storage, []);
  assert.equal(inv.isValid, false);
  assert.ok(inv.errors.some(e => e.includes('introuvable dans le critère')));
});

test('41. Limite de calcul atteinte (maxExploredNodes) : status limit_reached et zéro allocation partielle persistée', () => {
  const storage = createTestStorage();
  storage.quests = [
    {
      id: 'q_lim_1',
      title: 'Quête 1',
      description: 'Test',
      type: 'daily',
      rank: 'E',
      status: 'active',
      reward: { totalAnnouncedXp: 50, auraShards: 1, initialExpectedNativeXp: 50 },
      createdAtUtc: '2026-11-18T00:00:00.000Z',
      acceptedAtUtc: '2026-11-18T01:00:00.000Z',
      lastProcessedDateLocal: '2026-11-18',
      rolloverCount: 0,
      timezone: 'UTC',
      criteria: [{ id: 'c1', questId: 'q_lim_1', actionType: 'complete_task', category: 'xp_funded', expectedNativeXpPerAction: 25, targetCount: 2, contributions: [] }]
    },
    {
      id: 'q_lim_2',
      title: 'Quête 2',
      description: 'Test',
      type: 'daily',
      rank: 'E',
      status: 'active',
      reward: { totalAnnouncedXp: 50, auraShards: 1, initialExpectedNativeXp: 50 },
      createdAtUtc: '2026-11-18T00:00:00.000Z',
      acceptedAtUtc: '2026-11-18T02:00:00.000Z',
      lastProcessedDateLocal: '2026-11-18',
      rolloverCount: 0,
      timezone: 'UTC',
      criteria: [{ id: 'c2', questId: 'q_lim_2', actionType: 'complete_task', category: 'xp_funded', expectedNativeXpPerAction: 25, targetCount: 2, contributions: [] }]
    }
  ];

  storage.tasks = [
    { id: 't1', title: 'T1', completed: true, domain: 'career', priority: 'medium', createdAt: '2026-11-18T00:00:00.000Z' },
    { id: 't2', title: 'T2', completed: true, domain: 'career', priority: 'medium', createdAt: '2026-11-18T00:00:00.000Z' },
    { id: 't3', title: 'T3', completed: true, domain: 'career', priority: 'medium', createdAt: '2026-11-18T00:00:00.000Z' },
    { id: 't4', title: 'T4', completed: true, domain: 'career', priority: 'medium', createdAt: '2026-11-18T00:00:00.000Z' }
  ];

  storage.xpEvents = [
    { id: 'ev1', type: 'task_completion', value: 30, timestamp: '2026-11-18T10:00:00Z', relatedEntityId: 't1', relatedEntityType: 'task' },
    { id: 'ev2', type: 'task_completion', value: 30, timestamp: '2026-11-18T10:01:00Z', relatedEntityId: 't2', relatedEntityType: 'task' },
    { id: 'ev3', type: 'task_completion', value: 30, timestamp: '2026-11-18T10:02:00Z', relatedEntityId: 't3', relatedEntityType: 'task' },
    { id: 'ev4', type: 'task_completion', value: 30, timestamp: '2026-11-18T10:03:00Z', relatedEntityId: 't4', relatedEntityType: 'task' }
  ];

  // Deux quêtes se disputent 4 événements de 30 XP chacune avec budget 50 (donc max 1 événement par quête)
  for (let q = 0; q < 2; q++) {
    for (let e = 0; e < 4; e++) {
      storage.quests[q].criteria[0].contributions.push({
        id: `cb_${q}_${e}`,
        questId: storage.quests[q].id,
        criterionId: storage.quests[q].criteria[0].id,
        actionId: `act_${e}`,
        nativeXpEventId: storage.xpEvents[e].id,
        actionType: 'complete_task',
        contributedAtUtc: '2026-11-18T10:00:00Z',
        status: 'active'
      });
    }
  }

  // Exécution avec une limite de 3 nœuds explorés
  const result = computeQuestXPAllocations(storage, undefined, { maxExploredNodes: 3 });

  assert.equal(result.solverUsed, 'branch_and_bound');
  assert.equal(result.solverStatus, 'limit_reached');
  assert.equal(result.limitReachedReason, 'max_nodes_exceeded');
  assert.equal(result.proposedAllocations.length, 0, 'Aucune allocation partielle ne doit être persistée');
  assert.ok(result.errors.some(e => e.includes('LIMIT_REACHED')));

  // Invariant vérifié
  const inv = validateAllocationInvariants(storage, result.proposedAllocations);
  assert.equal(inv.isValid, true);
});

test('42. Limite de calcul atteinte (maxProblemSize) : rejet immédiat des graphes trop volumineux', () => {
  const storage = createTestStorage();
  storage.quests = [{
    id: 'q_big',
    title: 'Quête Volumineuse',
    description: 'Test',
    type: 'daily',
    rank: 'E',
    status: 'active',
    reward: { totalAnnouncedXp: 100, auraShards: 1, initialExpectedNativeXp: 100 },
    createdAtUtc: '2026-11-18T00:00:00.000Z',
    acceptedAtUtc: '2026-11-18T01:00:00.000Z',
    lastProcessedDateLocal: '2026-11-18',
    rolloverCount: 0,
    timezone: 'UTC',
    criteria: [{ id: 'c_big', questId: 'q_big', actionType: 'complete_task', category: 'xp_funded', expectedNativeXpPerAction: 25, targetCount: 4, contributions: [] }]
  }];

  storage.tasks = [];
  storage.xpEvents = [];
  for (let i = 0; i < 4; i++) {
    storage.tasks.push({ id: `t_${i}`, title: `Task ${i}`, completed: true, domain: 'career', priority: 'medium', createdAt: '2026-11-18T00:00:00.000Z' });
    storage.xpEvents.push({ id: `ev_${i}`, type: 'task_completion', value: 30, timestamp: `2026-11-18T10:0${i}:00Z`, relatedEntityId: `t_${i}`, relatedEntityType: 'task' });
    storage.quests[0].criteria[0].contributions.push({
      id: `cb_${i}`,
      questId: 'q_big',
      criterionId: 'c_big',
      actionId: `act_${i}`,
      nativeXpEventId: `ev_${i}`,
      actionType: 'complete_task',
      contributedAtUtc: '2026-11-18T10:00:00Z',
      status: 'active'
    });
  }

  // 4 besoins x 4 événements = 16 > limite configurée à 10
  const result = computeQuestXPAllocations(storage, undefined, { maxProblemSize: 10 });

  assert.equal(result.solverUsed, 'branch_and_bound');
  assert.equal(result.solverStatus, 'limit_reached');
  assert.equal(result.limitReachedReason, 'max_problem_size_exceeded');
  assert.equal(result.proposedAllocations.length, 0);
  assert.ok(result.errors.some(e => e.includes('trop volumineux')));
});

test('43. Cas sans solution admissible : budgets incompatibles avec tous les événements', () => {
  const storage = createTestStorage();
  storage.quests = [{
    id: 'q_tiny',
    title: 'Quête Budget Minuscule',
    description: 'Test',
    type: 'daily',
    rank: 'E',
    status: 'active',
    reward: { totalAnnouncedXp: 10, auraShards: 1, initialExpectedNativeXp: 10 },
    createdAtUtc: '2026-11-18T00:00:00.000Z',
    acceptedAtUtc: '2026-11-18T01:00:00.000Z',
    lastProcessedDateLocal: '2026-11-18',
    rolloverCount: 0,
    timezone: 'UTC',
    criteria: [{ id: 'c_tiny', questId: 'q_tiny', actionType: 'complete_task', category: 'xp_funded', expectedNativeXpPerAction: 25, targetCount: 1, contributions: [] }]
  }];

  storage.tasks = [{ id: 't1', title: 'Task 1', completed: true, domain: 'career', priority: 'medium', createdAt: '2026-11-18T00:00:00.000Z' }];
  storage.xpEvents = [{ id: 'ev1', type: 'task_completion', value: 25, timestamp: '2026-11-18T10:00:00Z', relatedEntityId: 't1', relatedEntityType: 'task' }];
  storage.quests[0].criteria[0].contributions = [{
    id: 'cb1',
    questId: 'q_tiny',
    criterionId: 'c_tiny',
    actionId: 'act1',
    nativeXpEventId: 'ev1',
    actionType: 'complete_task',
    contributedAtUtc: '2026-11-18T10:00:00Z',
    status: 'active'
  }];

  const result = computeQuestXPAllocations(storage);
  assert.equal(result.solverUsed, 'branch_and_bound');
  assert.equal(result.solverStatus, 'optimal');
  assert.equal(result.maxMatchCount, 0);
  assert.equal(result.proposedAllocations.length, 0);
  assert.equal(result.errors.length, 0);
});

test('44. Déterminisme absolu en cas de solutions multiples de même cardinalité maximale', () => {
  const storage = createTestStorage();
  storage.quests = [{
    id: 'q_multi_opt',
    title: 'Quête Choix Multiple',
    description: 'Test',
    type: 'daily',
    rank: 'E',
    status: 'active',
    reward: { totalAnnouncedXp: 25, auraShards: 1, initialExpectedNativeXp: 25 },
    createdAtUtc: '2026-11-18T00:00:00.000Z',
    acceptedAtUtc: '2026-11-18T01:00:00.000Z',
    lastProcessedDateLocal: '2026-11-18',
    rolloverCount: 0,
    timezone: 'UTC',
    criteria: [{ id: 'c_opt', questId: 'q_multi_opt', actionType: 'complete_task', category: 'xp_funded', expectedNativeXpPerAction: 25, targetCount: 1, contributions: [] }]
  }];

  storage.tasks = [
    { id: 't_b', title: 'Task B', completed: true, domain: 'career', priority: 'medium', createdAt: '2026-11-18T00:00:00.000Z' },
    { id: 't_a', title: 'Task A', completed: true, domain: 'career', priority: 'medium', createdAt: '2026-11-18T00:00:00.000Z' }
  ];

  // Deux événements identiques en valeur (25 XP) mais d'IDs différents
  storage.xpEvents = [
    { id: 'ev_beta', type: 'task_completion', value: 25, timestamp: '2026-11-18T10:00:00Z', relatedEntityId: 't_b', relatedEntityType: 'task' },
    { id: 'ev_alpha', type: 'task_completion', value: 25, timestamp: '2026-11-18T10:00:00Z', relatedEntityId: 't_a', relatedEntityType: 'task' }
  ];

  storage.quests[0].criteria[0].contributions = [
    { id: 'cb_b', questId: 'q_multi_opt', criterionId: 'c_opt', actionId: 'act_b', nativeXpEventId: 'ev_beta', actionType: 'complete_task', contributedAtUtc: '2026-11-18T10:00:00Z', status: 'active' },
    { id: 'cb_a', questId: 'q_multi_opt', criterionId: 'c_opt', actionId: 'act_a', nativeXpEventId: 'ev_alpha', actionType: 'complete_task', contributedAtUtc: '2026-11-18T10:00:00Z', status: 'active' }
  ];

  // Exécution 10 fois consécutives
  for (let i = 0; i < 10; i++) {
    const res = computeQuestXPAllocations(storage);
    assert.equal(res.proposedAllocations.length, 1);
    // Départage canonique strict : ev_alpha est lexicalement avant ev_beta
    assert.equal(res.proposedAllocations[0].allocatedEventId, 'ev_alpha');
  }
});

test('45. Routage hybride sélectif : Kuhn seul sur cas non contraint vs Branch and Bound sur cas contraint', () => {
  const storageSimple = createTestStorage();
  storageSimple.quests = [{
    id: 'q_simple',
    title: 'Simple',
    description: 'Test',
    type: 'daily',
    rank: 'E',
    status: 'active',
    reward: { totalAnnouncedXp: 50, auraShards: 1, initialExpectedNativeXp: 50 },
    createdAtUtc: '2026-11-18T00:00:00.000Z',
    acceptedAtUtc: '2026-11-18T01:00:00.000Z',
    lastProcessedDateLocal: '2026-11-18',
    rolloverCount: 0,
    timezone: 'UTC',
    criteria: [{ id: 'c_s', questId: 'q_simple', actionType: 'complete_task', category: 'xp_funded', expectedNativeXpPerAction: 25, targetCount: 1, contributions: [] }]
  }];
  storageSimple.tasks = [{ id: 't1', title: 'T1', completed: true, domain: 'career', priority: 'medium', createdAt: '2026-11-18T00:00:00.000Z' }];
  storageSimple.xpEvents = [{ id: 'ev1', type: 'task_completion', value: 25, timestamp: '2026-11-18T10:00:00Z', relatedEntityId: 't1', relatedEntityType: 'task' }];
  storageSimple.quests[0].criteria[0].contributions = [{
    id: 'cb1',
    questId: 'q_simple',
    criterionId: 'c_s',
    actionId: 'act1',
    nativeXpEventId: 'ev1',
    actionType: 'complete_task',
    contributedAtUtc: '2026-11-18T10:00:00Z',
    status: 'active'
  }];

  // Cas simple sans contrainte active : Kuhn est sélectionné directement en 1 étape
  const resSimple = computeQuestXPAllocations(storageSimple);
  assert.equal(resSimple.solverUsed, 'kuhn');
  assert.equal(resSimple.solverStatus, 'optimal');
  assert.equal(resSimple.exploredNodes, 1);
  assert.equal(resSimple.proposedAllocations.length, 1);

  // Cas contraint : budget serré de 25 avec un événement de 50 et un événement de 25
  storageSimple.xpEvents.push({ id: 'ev2', type: 'task_completion', value: 50, timestamp: '2026-11-18T09:00:00Z', relatedEntityId: 't1', relatedEntityType: 'task' });
  storageSimple.quests[0].reward.totalAnnouncedXp = 25;
  storageSimple.quests[0].reward.initialExpectedNativeXp = 25;
  storageSimple.quests[0].criteria[0].contributions.push({
    id: 'cb2',
    questId: 'q_simple',
    criterionId: 'c_s',
    actionId: 'act2',
    nativeXpEventId: 'ev2',
    actionType: 'complete_task',
    contributedAtUtc: '2026-11-18T09:00:00Z',
    status: 'active'
  });

  const resComplex = computeQuestXPAllocations(storageSimple);
  assert.equal(resComplex.solverUsed, 'branch_and_bound');
  assert.equal(resComplex.solverStatus, 'optimal');
  assert.equal(resComplex.proposedAllocations.length, 1);
  assert.equal(resComplex.proposedAllocations[0].allocatedEventId, 'ev1');
});

test('46. Campagne différentielle Phase 5 : 50 graphes hétérogènes complexes avec solveur exhaustif indépendant', () => {
  function solveExhaustiveIndependent(storage) {
    const existingAllocations = storage.questAllocations || [];
    const needs = buildQuestFundingNeeds(storage.quests, existingAllocations);
    const candidateEvents = getCandidateXPEvents(storage);
    const questsMap = new Map((storage.quests || []).map(q => [q.id, q]));
    const histXp = new Map();
    for (const a of existingAllocations) {
      histXp.set(a.questId, (histXp.get(a.questId) || 0) + a.allocatedXpValue);
    }

    const adj = needs.map(need => {
      const list = [];
      for (let vIdx = 0; vIdx < candidateEvents.length; vIdx++) {
        if (isXPEventCompatibleWithNeed(candidateEvents[vIdx], need, existingAllocations)) {
          list.push(vIdx);
        }
      }
      return list;
    });

    let bestCard = 0;
    const matchedV = new Array(candidateEvents.length).fill(false);
    const questXp = new Map();
    const questActions = new Map();
    for (const [qId] of questsMap.entries()) {
      questXp.set(qId, histXp.get(qId) || 0);
      questActions.set(qId, new Set());
    }
    const curMatch = [];

    function search(uIdx) {
      if (curMatch.length + (needs.length - uIdx) < bestCard) return;
      if (uIdx === needs.length) {
        if (curMatch.length > bestCard) {
          bestCard = curMatch.length;
        }
        return;
      }

      const need = needs[uIdx];
      const quest = questsMap.get(need.questId);
      const maxBudget = quest?.reward?.totalAnnouncedXp ?? Infinity;
      const curXp = questXp.get(need.questId) || 0;
      const actionSet = questActions.get(need.questId);

      for (const vIdx of adj[uIdx]) {
        if (!matchedV[vIdx]) {
          const cand = candidateEvents[vIdx];
          const ev = cand.event;
          const qcKey = need.questId + ':' + need.criterionId;
          const cb = cand.contributionMap.get(qcKey);
          const actId = cb?.actionId;

          if (curXp + ev.value > maxBudget) continue;
          if (actId && actionSet.has(actId)) continue;

          matchedV[vIdx] = true;
          questXp.set(need.questId, curXp + ev.value);
          if (actId) actionSet.add(actId);
          curMatch.push({ uIdx, vIdx });

          search(uIdx + 1);

          curMatch.pop();
          if (actId) actionSet.delete(actId);
          questXp.set(need.questId, curXp);
          matchedV[vIdx] = false;
        }
      }
      search(uIdx + 1);
    }

    search(0);
    return { bestCard };
  }

  const valuesPool = [10, 15, 20, 25, 30, 40, 50];

  for (let seed = 1; seed <= 50; seed++) {
    const s = createTestStorage();
    const numQuests = 2 + (seed % 3);

    for (let q = 0; q < numQuests; q++) {
      const qId = 'q_diff_' + q;
      const targetCount = 1 + ((seed + q) % 2);
      const budget = 30 + ((seed * 17 + q * 13) % 45); // budgets variés entre 30 et 75
      s.quests.push({
        id: qId,
        title: 'Quête Diff ' + qId,
        description: 'Test diff',
        type: 'daily',
        rank: 'E',
        status: 'active',
        reward: { totalAnnouncedXp: budget, auraShards: 1, initialExpectedNativeXp: budget },
        createdAtUtc: '2026-11-18T00:00:00.000Z',
        acceptedAtUtc: '2026-11-18T0' + (q + 1) + ':00:00.000Z',
        lastProcessedDateLocal: '2026-11-18',
        rolloverCount: 0,
        timezone: 'UTC',
        criteria: [{
          id: 'c_' + q,
          questId: qId,
          actionType: 'complete_task',
          category: 'xp_funded',
          expectedNativeXpPerAction: 25,
          targetCount,
          contributions: []
        }]
      });
    }

    const numEvents = 3 + (seed % 4);
    for (let e = 0; e < numEvents; e++) {
      const evId = 'ev_diff_' + e;
      const taskId = 't_diff_' + e;
      const val = valuesPool[(seed + e) % valuesPool.length];
      s.tasks.push({ id: taskId, title: 'Task Diff ' + e, completed: true, domain: 'career', priority: 'medium', createdAt: '2026-11-18T00:00:00.000Z' });
      s.xpEvents.push({ id: evId, type: 'task_completion', value: val, timestamp: '2026-11-18T10:0' + e + ':00Z', relatedEntityId: taskId, relatedEntityType: 'task' });

      for (let q = 0; q < numQuests; q++) {
        // Graphes incomplets (arêtes présentes selon congruence)
        if ((seed * 3 + e * 5 + q * 7) % 3 !== 0) {
          s.quests[q].criteria[0].contributions.push({
            id: 'cb_diff_' + q + '_' + e,
            questId: s.quests[q].id,
            criterionId: s.quests[q].criteria[0].id,
            actionId: 'act_diff_' + e,
            nativeXpEventId: evId,
            actionType: 'complete_task',
            contributedAtUtc: '2026-11-18T10:0' + e + ':00Z',
            status: 'active'
          });
        }
      }
    }

    const exact = solveExhaustiveIndependent(s);
    const engineRes = computeQuestXPAllocations(s);

    // 1. Zéro dépassement de plafond
    for (const [questId, check] of Object.entries(engineRes.calibrationChecks)) {
      assert.ok(check.isWithinLimit, `Plafond dépassé pour la quête ${questId} sur seed ${seed}`);
    }

    // 2. Intégrité formelle des invariants
    const inv = validateAllocationInvariants(s, engineRes.proposedAllocations);
    assert.equal(inv.isValid, true, `Invariants violés sur seed ${seed} : ${inv.errors.join(', ')}`);

    // 3. Égalité stricte de cardinalité maximale admissible
    assert.equal(
      engineRes.proposedAllocations.length,
      exact.bestCard,
      `Sous-optimalité détectée sur seed ${seed} : obtenu ${engineRes.proposedAllocations.length}, attendu ${exact.bestCard}`
    );
  }
});

// =========================================================================
// TESTS M3.2.2.3-A5 : AUDIT INDÉPENDANT DU SOLVEUR BRANCH AND BOUND
// =========================================================================

test('47. Audit M3.2.2.3-A5 : Backtracking profond — restauration intégrale de l\'état et absence totale de contamination', () => {
  // Scénario adversarial de backtracking profond :
  // 4 besoins :
  // - Q1 (besoin 0 et besoin 1) : budget max 35 XP
  // - Q2 (besoin 2 et besoin 3) : budget max 40 XP
  //
  // 5 événements :
  // ev_trap1 (val 30, action act_trap1) -> compatible besoin 0
  // ev_trap2 (val 25, action act_trap2) -> compatible besoin 1 (mais Q1 dépasserait 30+25=55 > 35 !)
  // ev_good1 (val 15, action act_good1) -> compatible besoin 0
  // ev_good2 (val 20, action act_good2) -> compatible besoin 1 (15+20 = 35 <= 35 OK pour Q1)
  // ev_q2_1  (val 20, action act_q2_1)  -> compatible besoin 2
  // ev_q2_2  (val 20, action act_q2_2)  -> compatible besoin 3 (20+20 = 40 <= 40 OK pour Q2)
  //
  // La branche gloutonne initiale va tester ev_trap1 sur besoin 0.
  // Puis elle tentera les branches suivantes (besoins 1, 2, 3).
  // Sur besoin 1, ev_trap2 échoue pour budget Q1. Seul ev_good2 reste, mais 30+20=50 > 35 échoue aussi !
  // Donc avec ev_trap1, Q1 ne peut financer qu'1 seul besoin, donnant une cardinalité max de 3.
  // Le solveur DOIT backtracker complètement au niveau 0, désallouer ev_trap1,
  // réinitialiser le budget de Q1 et tester ev_good1.
  // Avec ev_good1, besoin 1 peut prendre ev_good2 (15+20=35 <= 35),
  // et Q2 prend ev_q2_1 et ev_q2_2, atteignant la cardinalité maximale de 4 !

  const storage = createTestStorage();
  storage.quests = [
    {
      id: 'q1_deep',
      title: 'Quête Q1 Deep Backtracking',
      description: '2 besoins, budget 35',
      type: 'daily',
      rank: 'E',
      status: 'active',
      reward: { totalAnnouncedXp: 35, auraShards: 1, initialExpectedNativeXp: 35 },
      createdAtUtc: '2026-11-18T00:00:00.000Z',
      acceptedAtUtc: '2026-11-18T01:00:00.000Z',
      lastProcessedDateLocal: '2026-11-18',
      rolloverCount: 0,
      timezone: 'UTC',
      criteria: [
        {
          id: 'c1_deep',
          questId: 'q1_deep',
          actionType: 'complete_task',
          category: 'xp_funded',
          expectedNativeXpPerAction: 15,
          targetCount: 2,
          contributions: [
            { id: 'cb_trap1', questId: 'q1_deep', criterionId: 'c1_deep', actionId: 'act_trap1', nativeXpEventId: 'ev_trap1', actionType: 'complete_task', contributedAtUtc: '2026-11-18T10:00:00Z', status: 'active' },
            { id: 'cb_trap2', questId: 'q1_deep', criterionId: 'c1_deep', actionId: 'act_trap2', nativeXpEventId: 'ev_trap2', actionType: 'complete_task', contributedAtUtc: '2026-11-18T10:01:00Z', status: 'active' },
            { id: 'cb_good1', questId: 'q1_deep', criterionId: 'c1_deep', actionId: 'act_good1', nativeXpEventId: 'ev_good1', actionType: 'complete_task', contributedAtUtc: '2026-11-18T10:02:00Z', status: 'active' },
            { id: 'cb_good2', questId: 'q1_deep', criterionId: 'c1_deep', actionId: 'act_good2', nativeXpEventId: 'ev_good2', actionType: 'complete_task', contributedAtUtc: '2026-11-18T10:03:00Z', status: 'active' }
          ]
        }
      ]
    },
    {
      id: 'q2_deep',
      title: 'Quête Q2 Deep Backtracking',
      description: '2 besoins, budget 40',
      type: 'daily',
      rank: 'E',
      status: 'active',
      reward: { totalAnnouncedXp: 40, auraShards: 1, initialExpectedNativeXp: 40 },
      createdAtUtc: '2026-11-18T00:00:00.000Z',
      acceptedAtUtc: '2026-11-18T02:00:00.000Z',
      lastProcessedDateLocal: '2026-11-18',
      rolloverCount: 0,
      timezone: 'UTC',
      criteria: [
        {
          id: 'c2_deep',
          questId: 'q2_deep',
          actionType: 'complete_task',
          category: 'xp_funded',
          expectedNativeXpPerAction: 20,
          targetCount: 2,
          contributions: [
            { id: 'cb_q2_1', questId: 'q2_deep', criterionId: 'c2_deep', actionId: 'act_q2_1', nativeXpEventId: 'ev_q2_1', actionType: 'complete_task', contributedAtUtc: '2026-11-18T10:04:00Z', status: 'active' },
            { id: 'cb_q2_2', questId: 'q2_deep', criterionId: 'c2_deep', actionId: 'act_q2_2', nativeXpEventId: 'ev_q2_2', actionType: 'complete_task', contributedAtUtc: '2026-11-18T10:05:00Z', status: 'active' }
          ]
        }
      ]
    }
  ];

  storage.tasks = [
    { id: 't_trap1', title: 'Task Trap 1', completed: true, domain: 'career', priority: 'medium', createdAt: '2026-11-18T00:00:00.000Z' },
    { id: 't_trap2', title: 'Task Trap 2', completed: true, domain: 'career', priority: 'medium', createdAt: '2026-11-18T00:00:00.000Z' },
    { id: 't_good1', title: 'Task Good 1', completed: true, domain: 'career', priority: 'medium', createdAt: '2026-11-18T00:00:00.000Z' },
    { id: 't_good2', title: 'Task Good 2', completed: true, domain: 'career', priority: 'medium', createdAt: '2026-11-18T00:00:00.000Z' },
    { id: 't_q2_1',  title: 'Task Q2 1',  completed: true, domain: 'career', priority: 'medium', createdAt: '2026-11-18T00:00:00.000Z' },
    { id: 't_q2_2',  title: 'Task Q2 2',  completed: true, domain: 'career', priority: 'medium', createdAt: '2026-11-18T00:00:00.000Z' }
  ];

  storage.xpEvents = [
    { id: 'ev_trap1', type: 'task_completion', value: 30, timestamp: '2026-11-18T10:00:00Z', relatedEntityId: 't_trap1', relatedEntityType: 'task' },
    { id: 'ev_trap2', type: 'task_completion', value: 25, timestamp: '2026-11-18T10:01:00Z', relatedEntityId: 't_trap2', relatedEntityType: 'task' },
    { id: 'ev_good1', type: 'task_completion', value: 15, timestamp: '2026-11-18T10:02:00Z', relatedEntityId: 't_good1', relatedEntityType: 'task' },
    { id: 'ev_good2', type: 'task_completion', value: 20, timestamp: '2026-11-18T10:03:00Z', relatedEntityId: 't_good2', relatedEntityType: 'task' },
    { id: 'ev_q2_1',  type: 'task_completion', value: 20, timestamp: '2026-11-18T10:04:00Z', relatedEntityId: 't_q2_1', relatedEntityType: 'task' },
    { id: 'ev_q2_2',  type: 'task_completion', value: 20, timestamp: '2026-11-18T10:05:00Z', relatedEntityId: 't_q2_2', relatedEntityType: 'task' }
  ];

  const res = computeQuestXPAllocations(storage);

  assert.equal(res.solverUsed, 'branch_and_bound', 'Le solveur B&B doit être activé');
  assert.equal(res.solverStatus, 'optimal', 'Le solveur doit certifier la solution optimale');
  assert.equal(res.proposedAllocations.length, 4, 'La cardinalité maximale 4 doit être trouvée');

  // Vérifier qu'ev_trap1 a été complètement retiré de la solution gagnante
  const allocatedIds = res.proposedAllocations.map(a => a.allocatedEventId);
  assert.ok(!allocatedIds.includes('ev_trap1'), 'ev_trap1 ne doit pas polluer la solution finale');
  assert.ok(!allocatedIds.includes('ev_trap2'), 'ev_trap2 ne doit pas être inclus');
  assert.ok(allocatedIds.includes('ev_good1'), 'ev_good1 doit être alloué');
  assert.ok(allocatedIds.includes('ev_good2'), 'ev_good2 doit être alloué');
  assert.ok(allocatedIds.includes('ev_q2_1'), 'ev_q2_1 doit être alloué');
  assert.ok(allocatedIds.includes('ev_q2_2'), 'ev_q2_2 doit être alloué');

  // Vérification de la calibration stricte
  assert.equal(res.calibrationChecks['q1_deep'].totalAllocatedXp, 35, 'Q1 doit recevoir exactement 15+20=35 XP');
  assert.ok(res.calibrationChecks['q1_deep'].isWithinLimit);
  assert.equal(res.calibrationChecks['q2_deep'].totalAllocatedXp, 40, 'Q2 doit recevoir exactement 20+20=40 XP');
  assert.ok(res.calibrationChecks['q2_deep'].isWithinLimit);

  // Invariants
  const inv = validateAllocationInvariants(storage, res.proposedAllocations);
  assert.equal(inv.isValid, true);
});

test('48. Audit M3.2.2.3-A5 : Audit des limites et robustesse face aux entrées corrompues (NaN, négatifs, zéro)', () => {
  // Test 48.1 : Entrées non numériques et non finies (NaN, Infinity, négatifs)
  const sanitized = sanitizeExactSolverConfig({
    maxExploredNodes: NaN,
    maxTimeMs: -15,
    maxProblemSize: Infinity
  });
  assert.equal(sanitized.maxExploredNodes, 50000, 'maxExploredNodes NaN doit se replier sur 50000');
  assert.equal(sanitized.maxTimeMs, 0, 'maxTimeMs négatif doit être clampé à 0');
  assert.equal(sanitized.maxProblemSize, 400, 'maxProblemSize non-fini doit se replier sur 400');

  // Test 48.2 : maxTimeMs: 0 provoque l'arrêt immédiat avec statut limit_reached
  const storageTimeout = createTestStorage();
  storageTimeout.quests = [{
    id: 'q_to',
    title: 'Quête Timeout',
    description: '1 besoin',
    type: 'daily',
    rank: 'E',
    status: 'active',
    reward: { totalAnnouncedXp: 10, auraShards: 1, initialExpectedNativeXp: 10 },
    createdAtUtc: '2026-11-18T00:00:00.000Z',
    acceptedAtUtc: '2026-11-18T01:00:00.000Z',
    lastProcessedDateLocal: '2026-11-18',
    rolloverCount: 0,
    timezone: 'UTC',
    criteria: [{
      id: 'c_to',
      questId: 'q_to',
      actionType: 'complete_task',
      category: 'xp_funded',
      expectedNativeXpPerAction: 10,
      targetCount: 1,
      contributions: [
        { id: 'cb_to1', questId: 'q_to', criterionId: 'c_to', actionId: 'act1', nativeXpEventId: 'ev1', actionType: 'complete_task', contributedAtUtc: '2026-11-18T10:00:00Z', status: 'active' },
        { id: 'cb_to2', questId: 'q_to', criterionId: 'c_to', actionId: 'act2', nativeXpEventId: 'ev2', actionType: 'complete_task', contributedAtUtc: '2026-11-18T10:01:00Z', status: 'active' }
      ]
    }]
  }];
  storageTimeout.tasks = [
    { id: 't1', title: 'T1', completed: true, domain: 'career', priority: 'medium', createdAt: '2026-11-18T00:00:00.000Z' },
    { id: 't2', title: 'T2', completed: true, domain: 'career', priority: 'medium', createdAt: '2026-11-18T00:00:00.000Z' }
  ];
  storageTimeout.xpEvents = [
    { id: 'ev1', type: 'task_completion', value: 20, timestamp: '2026-11-18T10:00:00Z', relatedEntityId: 't1', relatedEntityType: 'task' },
    { id: 'ev2', type: 'task_completion', value: 25, timestamp: '2026-11-18T10:01:00Z', relatedEntityId: 't2', relatedEntityType: 'task' }
  ];

  // Le matching Kuhn relaxé prend ev2 (25 XP > 10 XP) -> violation de budget -> déclenche B&B
  // En injectant un timeout de 0 ms :
  const resTimeout = computeQuestXPAllocations(storageTimeout, { maxTimeMs: 0 });
  assert.equal(resTimeout.solverUsed, 'branch_and_bound');
  assert.equal(resTimeout.solverStatus, 'limit_reached', 'Le statut doit être explicitement limit_reached');
  assert.equal(resTimeout.proposedAllocations.length, 0, 'AUCUNE allocation partielle ne doit être retournée');
  assert.ok(resTimeout.errors.some(e => e.includes('max_time_exceeded') || e.includes('LIMIT_REACHED')), 'Erreur explicite sur le temps');

  // Test 48.3 : maxExploredNodes: 1 provoque l'arrêt après 1 nœud
  const resNodeLimit = computeQuestXPAllocations(storageTimeout, { maxExploredNodes: 1 });
  assert.equal(resNodeLimit.solverUsed, 'branch_and_bound');
  assert.equal(resNodeLimit.solverStatus, 'limit_reached');
  assert.equal(resNodeLimit.proposedAllocations.length, 0);
  assert.ok(resNodeLimit.errors.some(e => e.includes('max_nodes_exceeded') || e.includes('LIMIT_REACHED')), 'Erreur explicite sur les nœuds');
});

test('49. Campagne différentielle massive M3.2.2.3-A5 : 1 000 graphes déterministes comparés au solveur exhaustif', () => {
  // Solveur exhaustif indépendant de référence
  function solveExhaustiveRef(storage) {
    const existingAllocations = storage.questAllocations || [];
    const needs = buildQuestFundingNeeds(storage.quests, existingAllocations);
    const candidateEvents = getCandidateXPEvents(storage);
    const questsMap = new Map((storage.quests || []).map(q => [q.id, q]));
    const histXp = new Map();
    for (const a of existingAllocations) {
      histXp.set(a.questId, (histXp.get(a.questId) || 0) + a.allocatedXpValue);
    }

    const adj = needs.map(need => {
      const list = [];
      for (let vIdx = 0; vIdx < candidateEvents.length; vIdx++) {
        if (isXPEventCompatibleWithNeed(candidateEvents[vIdx], need, existingAllocations)) {
          list.push(vIdx);
        }
      }
      return list;
    });

    let bestCard = 0;
    const matchedV = new Array(candidateEvents.length).fill(false);
    const questXp = new Map();
    const questActions = new Map();
    for (const [qId] of questsMap.entries()) {
      questXp.set(qId, histXp.get(qId) || 0);
      questActions.set(qId, new Set());
    }
    const curMatch = [];

    function search(uIdx) {
      if (curMatch.length + (needs.length - uIdx) < bestCard) return;
      if (uIdx === needs.length) {
        if (curMatch.length > bestCard) {
          bestCard = curMatch.length;
        }
        return;
      }

      const need = needs[uIdx];
      const quest = questsMap.get(need.questId);
      const maxBudget = quest?.reward?.totalAnnouncedXp ?? Infinity;
      const curXp = questXp.get(need.questId) || 0;
      const actionSet = questActions.get(need.questId);

      for (const vIdx of adj[uIdx]) {
        if (!matchedV[vIdx]) {
          const cand = candidateEvents[vIdx];
          const ev = cand.event;
          const qcKey = need.questId + ':' + need.criterionId;
          const cb = cand.contributionMap.get(qcKey);
          const actId = cb?.actionId;

          if (curXp + ev.value > maxBudget) continue;
          if (actId && actionSet.has(actId)) continue;

          matchedV[vIdx] = true;
          questXp.set(need.questId, curXp + ev.value);
          if (actId) actionSet.add(actId);
          curMatch.push({ uIdx, vIdx });

          search(uIdx + 1);

          curMatch.pop();
          if (actId) actionSet.delete(actId);
          questXp.set(need.questId, curXp);
          matchedV[vIdx] = false;
        }
      }
      search(uIdx + 1);
    }

    search(0);
    return { bestCard };
  }

  // PRNG déterministe Mulberry32
  function mulberry32(seed) {
    return function() {
      let t = seed += 0x6D2B79F5;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  const rng = mulberry32(421337);
  const valuesPool = [10, 15, 20, 25, 30, 40, 50];

  let kuhnFastCount = 0;
  let bbCount = 0;
  let perfectMatches = 0;

  const TOTAL_INSTANCES = 1000;
  const startTime = Date.now();

  for (let inst = 0; inst < TOTAL_INSTANCES; inst++) {
    const s = createTestStorage();
    const numQuests = 1 + Math.floor(rng() * 3); // 1 à 3 quêtes

    for (let q = 0; q < numQuests; q++) {
      const qId = `q_m${inst}_${q}`;
      const targetCount = 1 + Math.floor(rng() * 2); // 1 à 2 besoins
      const budget = 25 + Math.floor(rng() * 60); // 25 à 84 XP

      s.quests.push({
        id: qId,
        title: `Quête ${qId}`,
        description: 'Test diff 1000',
        type: 'daily',
        rank: 'E',
        status: 'active',
        reward: { totalAnnouncedXp: budget, auraShards: 1, initialExpectedNativeXp: budget },
        createdAtUtc: '2026-11-18T00:00:00.000Z',
        acceptedAtUtc: '2026-11-18T01:00:00.000Z',
        lastProcessedDateLocal: '2026-11-18',
        rolloverCount: 0,
        timezone: 'UTC',
        criteria: [{
          id: `c_m${inst}_${q}`,
          questId: qId,
          actionType: 'complete_task',
          category: 'xp_funded',
          expectedNativeXpPerAction: 20,
          targetCount,
          contributions: []
        }]
      });
    }

    const numEvents = 2 + Math.floor(rng() * 4); // 2 à 5 événements
    for (let e = 0; e < numEvents; e++) {
      const evId = `ev_m${inst}_${e}`;
      const taskId = `t_m${inst}_${e}`;
      const val = valuesPool[Math.floor(rng() * valuesPool.length)];
      // Partage occasionnel d'actionId pour tester la contrainte d'action
      const actId = (rng() < 0.25) ? `shared_act_m${inst}` : `act_m${inst}_${e}`;

      s.tasks.push({ id: taskId, title: `Task ${e}`, completed: true, domain: 'career', priority: 'medium', createdAt: '2026-11-18T00:00:00.000Z' });
      s.xpEvents.push({ id: evId, type: 'task_completion', value: val, timestamp: `2026-11-18T10:0${e}:00Z`, relatedEntityId: taskId, relatedEntityType: 'task' });

      for (let q = 0; q < numQuests; q++) {
        // Densité d'arêtes ~65%
        if (rng() < 0.65) {
          s.quests[q].criteria[0].contributions.push({
            id: `cb_m${inst}_${q}_${e}`,
            questId: s.quests[q].id,
            criterionId: s.quests[q].criteria[0].id,
            actionId: actId,
            nativeXpEventId: evId,
            actionType: 'complete_task',
            contributedAtUtc: `2026-11-18T10:0${e}:00Z`,
            status: 'active'
          });
        }
      }
    }

    const exact = solveExhaustiveRef(s);
    const engineRes = computeQuestXPAllocations(s);

    if (engineRes.solverUsed === 'kuhn') {
      kuhnFastCount++;
    } else if (engineRes.solverUsed === 'branch_and_bound') {
      bbCount++;
    }

    // 1. Zéro dépassement de plafond
    for (const [questId, check] of Object.entries(engineRes.calibrationChecks)) {
      assert.ok(check.isWithinLimit, `Plafond dépassé pour la quête ${questId} sur instance ${inst}`);
    }

    // 2. Invariants formels
    const inv = validateAllocationInvariants(s, engineRes.proposedAllocations);
    assert.equal(inv.isValid, true, `Invariants violés sur instance ${inst} : ${inv.errors.join(', ')}`);

    // 3. Égalité stricte de cardinalité maximale admissible
    assert.equal(
      engineRes.proposedAllocations.length,
      exact.bestCard,
      `Sous-optimalité sur instance ${inst} : obtenu ${engineRes.proposedAllocations.length}, attendu ${exact.bestCard}`
    );

    perfectMatches++;
  }

  const durationMs = Date.now() - startTime;
  assert.equal(perfectMatches, TOTAL_INSTANCES, '1 000/1 000 instances doivent correspondre exactement');
  console.log(`      ✓ 1 000 instances différentielles réussies en ${durationMs} ms (Kuhn fast-path: ${kuhnFastCount}, B&B: ${bbCount})`);
});
