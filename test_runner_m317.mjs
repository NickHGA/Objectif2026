/**
 * Runner de test d'intégration officiel AURA V3 (Mission M3.1.17)
 * Utilise Vite SSR loader pour exécuter et tester DIRECTEMENT les vrais modules TypeScript de production :
 * 1. src/app/storage/storageTransaction.ts
 * 2. src/app/utils/kuhnMatching.ts
 * 3. src/app/utils/xpClassifier.ts
 * 4. src/app/utils/questRollover.ts
 * 5. src/app/utils/auraUtils.ts
 */
import { createServer } from 'vite';
import test from 'node:test';
import assert from 'node:assert/strict';

// Démarrage du serveur Vite pour le chargement SSR direct des modules TypeScript
const viteServer = await createServer({
  server: { middlewareMode: true }
});

// Importation directe des modules TypeScript de production via Vite SSR
const storageModule = await viteServer.ssrLoadModule('./src/app/storage/storageTransaction.ts');
const kuhnModule = await viteServer.ssrLoadModule('./src/app/utils/kuhnMatching.ts');
const xpModule = await viteServer.ssrLoadModule('./src/app/utils/xpClassifier.ts');
const rolloverModule = await viteServer.ssrLoadModule('./src/app/utils/questRollover.ts');
const auraModule = await viteServer.ssrLoadModule('./src/app/utils/auraUtils.ts');

const {
  STORAGE_KEY,
  STORAGE_BACKUP_KEY,
  STORAGE_QUARANTINE_PREFIX,
  validateStorageStructure,
  quarantineCorruptedStorage,
  backupValidStorage,
  recoverOrGetInitialStorage,
  executeStorageMutation
} = storageModule;

const { executeKuhnMaxMatching } = kuhnModule;
const { classifyXPEvent, isEventEligibleForCriteria } = xpModule;
const { diffCalendarDays, processQuestRollover } = rolloverModule;
const { calculateLevelInfo } = auraModule;

// Environnement Mock de LocalStorage et Web Locks pour Node.js
class VirtualBrowserEnvironment {
  constructor() {
    this.store = new Map();
    this.failSetItem = false;
    this.failQuarantine = false;
    this.failBackup = false;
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
    this.failQuarantine = false;
    this.failBackup = false;
    this.activeLocks.clear();
    this.webLocksEnabled = true;
  }
}

const env = new VirtualBrowserEnvironment();

const createBaseStorage = () => ({
  version: 2,
  goals: [],
  habits: [],
  tasks: [],
  xpEvents: [],
  settings: { theme: 'dark-default', notifications: false, notificationTime: null }
});

// ==========================================
// 1. TESTS DE CORRECTION ET VALIDATION KUHN (KUHNMATCHING.TS)
// ==========================================

test('KuhnMatching : Validation stricte des entrées et rejet des structures invalides', () => {
  // Entrées non-tableaux ou isCompatible invalide
  assert.throws(() => {
    executeKuhnMaxMatching({ slots: null, events: [], isCompatible: () => true });
  }, /KUHN_INVALID_INPUT/);

  assert.throws(() => {
    executeKuhnMaxMatching({ slots: [], events: null, isCompatible: () => true });
  }, /KUHN_INVALID_INPUT/);

  assert.throws(() => {
    executeKuhnMaxMatching({ slots: [], events: [], isCompatible: null });
  }, /KUHN_INVALID_INPUT/);

  // slotId vide ou manquant
  assert.throws(() => {
    executeKuhnMaxMatching({
      slots: [{ slotId: '', criterionId: 'c1', targetType: 'habit' }],
      events: [],
      isCompatible: () => true
    });
  }, /KUHN_INVALID_INPUT/);

  // event.id vide ou manquant
  assert.throws(() => {
    executeKuhnMaxMatching({
      slots: [{ slotId: 's1', criterionId: 'c1', targetType: 'habit' }],
      events: [{ id: '', type: 'habit_completion', value: 15, timestamp: '2026-11-18T10:00:00Z' }],
      isCompatible: () => true
    });
  }, /KUHN_INVALID_INPUT/);
});

test('KuhnMatching : Rejet explicite des slot.slotId dupliqués', () => {
  const slotsWithDuplicate = [
    { slotId: 'slot_dup', criterionId: 'c1', targetType: 'habit' },
    { slotId: 'slot_dup', criterionId: 'c2', targetType: 'habit' }
  ];
  const events = [
    { id: 'ev1', type: 'habit_completion', value: 15, timestamp: '2026-11-18T10:00:00Z' }
  ];

  assert.throws(() => {
    executeKuhnMaxMatching({ slots: slotsWithDuplicate, events, isCompatible: () => true });
  }, /KUHN_DUPLICATE_SLOT_ID.*slot_dup/);
});

test('KuhnMatching : Rejet explicite des event.id dupliqués', () => {
  const slots = [
    { slotId: 's1', criterionId: 'c1', targetType: 'habit' },
    { slotId: 's2', criterionId: 'c2', targetType: 'habit' }
  ];
  const eventsWithDuplicate = [
    { id: 'ev_dup', type: 'habit_completion', value: 15, timestamp: '2026-11-18T10:00:00Z' },
    { id: 'ev_dup', type: 'habit_completion', value: 15, timestamp: '2026-11-18T10:05:00Z' }
  ];

  assert.throws(() => {
    executeKuhnMaxMatching({ slots, events: eventsWithDuplicate, isCompatible: () => true });
  }, /KUHN_DUPLICATE_EVENT_ID.*ev_dup/);
});

test('KuhnMatching : Comportement exact avec entrées vides (slots vides, events vides, ou les deux)', () => {
  // 1. Les deux vides
  const resBothEmpty = executeKuhnMaxMatching({ slots: [], events: [], isCompatible: () => true });
  assert.equal(resBothEmpty.isFullySatisfied, true);
  assert.equal(resBothEmpty.maxMatchCount, 0);
  assert.equal(resBothEmpty.totalSlotsCount, 0);
  assert.deepEqual(resBothEmpty.allocatedEventIds, []);
  assert.deepEqual(resBothEmpty.unallocatedEvents, []);

  // 2. Slots vides avec événements non vides
  const events = [{ id: 'ev1', type: 'habit_completion', value: 15, timestamp: '2026-11-18T10:00:00Z' }];
  const resSlotsEmpty = executeKuhnMaxMatching({ slots: [], events, isCompatible: () => true });
  assert.equal(resSlotsEmpty.isFullySatisfied, true);
  assert.equal(resSlotsEmpty.maxMatchCount, 0);
  assert.equal(resSlotsEmpty.totalSlotsCount, 0);
  assert.deepEqual(resSlotsEmpty.allocatedEventIds, []);
  assert.equal(resSlotsEmpty.unallocatedEvents.length, 1);

  // 3. Slots non vides avec événements vides
  const slots = [{ slotId: 's1', criterionId: 'c1', targetType: 'habit' }];
  const resEventsEmpty = executeKuhnMaxMatching({ slots, events: [], isCompatible: () => true });
  assert.equal(resEventsEmpty.isFullySatisfied, false);
  assert.equal(resEventsEmpty.maxMatchCount, 0);
  assert.equal(resEventsEmpty.totalSlotsCount, 1);
  assert.deepEqual(resEventsEmpty.allocatedEventIds, []);
  assert.deepEqual(resEventsEmpty.unallocatedEvents, []);
});

test('KuhnMatching : Propriété d\'injectivité et de non-double-attribution (1 event <= 1 slot, 1 slot <= 1 event)', () => {
  const slots = [
    { slotId: 's1', criterionId: 'c1', targetType: 'habit' },
    { slotId: 's2', criterionId: 'c2', targetType: 'habit' },
    { slotId: 's3', criterionId: 'c3', targetType: 'habit' }
  ];
  const events = [
    { id: 'e1', type: 'habit_completion', value: 15, timestamp: '2026-11-18T10:00:00Z' },
    { id: 'e2', type: 'habit_completion', value: 15, timestamp: '2026-11-18T10:05:00Z' },
    { id: 'e3', type: 'habit_completion', value: 15, timestamp: '2026-11-18T10:10:00Z' }
  ];

  const res = executeKuhnMaxMatching({ slots, events, isCompatible: () => true });
  assert.equal(res.maxMatchCount, 3);

  // Vérifier qu'aucun événement n'est alloué plus d'une fois
  const allocatedEvents = Object.values(res.slotToEventMap);
  const uniqueAllocatedEvents = new Set(allocatedEvents);
  assert.equal(allocatedEvents.length, uniqueAllocatedEvents.size);

  // Vérifier qu'aucun slot n'a reçu plus d'un événement
  const allocatedSlots = Object.values(res.eventToSlotMap);
  const uniqueAllocatedSlots = new Set(allocatedSlots);
  assert.equal(allocatedSlots.length, uniqueAllocatedSlots.size);
});

test('KuhnMatching : Déterminisme absolu face à plusieurs solutions maximales et permutations', () => {
  // Graphe symétrique admettant 2 couplages maximaux complets :
  // S1 accepte E1 et E2
  // S2 accepte E1 et E2
  // Solutions possibles : (S1-E1, S2-E2) ou (S1-E2, S2-E1).
  const slotsA = [
    { slotId: 'slot_1', criterionId: 'c1', targetType: 'habit' },
    { slotId: 'slot_2', criterionId: 'c2', targetType: 'habit' }
  ];
  const slotsB = [
    { slotId: 'slot_2', criterionId: 'c2', targetType: 'habit' },
    { slotId: 'slot_1', criterionId: 'c1', targetType: 'habit' }
  ];

  const eventsA = [
    { id: 'ev_earlier', type: 'habit_completion', value: 15, timestamp: '2026-11-18T08:00:00Z' },
    { id: 'ev_later', type: 'habit_completion', value: 15, timestamp: '2026-11-18T12:00:00Z' }
  ];
  const eventsB = [
    { id: 'ev_later', type: 'habit_completion', value: 15, timestamp: '2026-11-18T12:00:00Z' },
    { id: 'ev_earlier', type: 'habit_completion', value: 15, timestamp: '2026-11-18T08:00:00Z' }
  ];

  const res1 = executeKuhnMaxMatching({ slots: slotsA, events: eventsA, isCompatible: () => true });
  const res2 = executeKuhnMaxMatching({ slots: slotsB, events: eventsB, isCompatible: () => true });

  assert.equal(res1.maxMatchCount, 2);
  assert.equal(res2.maxMatchCount, 2);

  // Vérifier la stricte égalité des résultats après permutations
  assert.deepEqual(res1.allocatedEventIds, res2.allocatedEventIds);
  assert.deepEqual(res1.slotToEventMap, res2.slotToEventMap);
  assert.deepEqual(res1.eventToSlotMap, res2.eventToSlotMap);

  // Ordre chronologique déterministe garanti : l'événement le plus matinal en premier
  assert.equal(res1.allocatedEventIds[0], 'ev_earlier');
  assert.equal(res1.allocatedEventIds[1], 'ev_later');
});

test('KuhnMatching : Cas où le glouton échoue mais Kuhn trouve le couplage maximal', () => {
  const slots = [
    { slotId: 'slot-generic', criterionId: 'c_gen', targetType: 'habit' },
    { slotId: 'slot-specific', criterionId: 'c_spec', targetType: 'habit', targetEntityId: 'habit-special' }
  ];
  const events = [
    { id: 'E1', type: 'habit_completion', value: 15, timestamp: '2026-11-18T10:00:00Z', relatedEntityId: 'habit-special', relatedEntityType: 'habit' },
    { id: 'E2', type: 'habit_completion', value: 15, timestamp: '2026-11-18T10:05:00Z', relatedEntityId: 'habit-other', relatedEntityType: 'habit' }
  ];

  const isCompatible = (ev, slot) => {
    if (slot.targetEntityId) return ev.relatedEntityId === slot.targetEntityId;
    return true;
  };

  const res = executeKuhnMaxMatching({ slots, events, isCompatible });
  assert.equal(res.isFullySatisfied, true);
  assert.equal(res.maxMatchCount, 2);
  assert.equal(res.slotToEventMap['slot-specific'], 'E1');
  assert.equal(res.slotToEventMap['slot-generic'], 'E2');
});

// ==========================================
// 2. TESTS DU CLASSIFICATEUR XP ET PRÉSERVATION DU TOTAL
// ==========================================

test('XPClassifier : Classification précise, gestion des orphelins et rejet des ambigus', () => {
  // 1. Habitude connue
  const evHabit = {
    id: 'ev_h',
    type: 'habit_completion',
    value: 15,
    timestamp: '2026-11-18T10:00:00Z',
    relatedEntityId: 'h1',
    relatedEntityType: 'habit'
  };
  const classHabit = classifyXPEvent(evHabit, []);
  assert.equal(classHabit.entityType, 'habit');
  assert.equal(classHabit.isAmbiguous, false);
  assert.equal(isEventEligibleForCriteria(classHabit), true);

  // 2. Tâche connue dans le registre des tâches
  const evTaskKnown = {
    id: 'ev_t_known',
    type: 'habit_completion',
    value: 25,
    timestamp: '2026-11-18T10:00:00Z',
    relatedEntityId: 'task_active_1'
  };
  const classTaskKnown = classifyXPEvent(evTaskKnown, [{ id: 'task_active_1', title: 'Tâche Réelle' }]);
  assert.equal(classTaskKnown.entityType, 'task');
  assert.equal(classTaskKnown.isAmbiguous, false);
  assert.equal(isEventEligibleForCriteria(classTaskKnown), true);

  // 3. Tâche orpheline (identifiant inexistant / tâche supprimée) : Ne JAMAIS déduire sur la seule valeur 25
  const evTaskOrphan = {
    id: 'ev_t_orphan',
    type: 'habit_completion',
    value: 25,
    timestamp: '2026-11-18T10:00:00Z',
    relatedEntityId: 'task_deleted_id'
  };
  const classTaskOrphan = classifyXPEvent(evTaskOrphan, []); // knownTasks est vide
  assert.equal(classTaskOrphan.entityType, 'ambiguous');
  assert.equal(classTaskOrphan.isAmbiguous, true);
  assert.equal(isEventEligibleForCriteria(classTaskOrphan), false);

  // 4. Événement sans entité ni métadonnées (ex: Journal historique V2)
  const evJournal = {
    id: 'ev_j',
    type: 'habit_completion',
    value: 20,
    timestamp: '2026-11-18T10:00:00Z'
  };
  const classJournal = classifyXPEvent(evJournal, []);
  assert.equal(classJournal.entityType, 'ambiguous');
  assert.equal(classJournal.isAmbiguous, true);
  assert.equal(isEventEligibleForCriteria(classJournal), false);
});

test('XP Preservation : Les événements ambigus restent 100% conservés dans le total XP historique', () => {
  // Liste contenant des événements historiques ambigus, orphelins et récents
  const allHistoricalEvents = [
    { id: 'ev1', type: 'habit_completion', value: 15, timestamp: '2026-11-10T10:00:00Z', relatedEntityType: 'habit', relatedEntityId: 'h1' },
    { id: 'ev2', type: 'habit_completion', value: 25, timestamp: '2026-11-11T10:00:00Z', relatedEntityId: 'task_deleted' }, // Ambigüe
    { id: 'ev3', type: 'habit_completion', value: 20, timestamp: '2026-11-12T10:00:00Z' } // Ambigüe (Journal)
  ];

  // Le calcul historique de LevelInfo n'altère ni ne filtre aucun événement
  const levelInfo = calculateLevelInfo(allHistoricalEvents);
  assert.equal(levelInfo.totalXP, 60); // 15 + 25 + 20 = 60 XP intégralement préservés !
  assert.equal(levelInfo.level, 1);
});

// ==========================================
// 3. TESTS EXHAUSTIFS DE RÉSILIENCE TRANSACTIONNELLE
// ==========================================

test('StorageTransaction : Mutation réussie notifie React et persiste sur disque', async () => {
  env.reset();
  const initial = createBaseStorage();
  env.store.set(STORAGE_KEY, JSON.stringify(initial));

  let reactNotification = null;
  const res = await executeStorageMutation(
    fresh => ({
      next: { ...fresh, tasks: [{ id: 't1', name: 'Task 1' }] },
      result: 'SUCCESS_1'
    }),
    nextState => { reactNotification = nextState; }
  );

  assert.equal(res.success, true);
  assert.equal(res.result, 'SUCCESS_1');
  assert.notEqual(reactNotification, null);
  assert.equal(reactNotification.tasks.length, 1);
  const onDisk = JSON.parse(env.store.get(STORAGE_KEY));
  assert.equal(onDisk.tasks.length, 1);
});

test('StorageTransaction : Stockage saturé / Échec d\'écriture ne notifie JAMAIS React et propage l\'erreur', async () => {
  env.reset();
  const initial = createBaseStorage();
  env.store.set(STORAGE_KEY, JSON.stringify(initial));

  let reactNotified = false;
  env.failSetItem = true; // Simuler quota plein sur le stockage principal

  const res = await executeStorageMutation(
    fresh => ({
      next: { ...fresh, tasks: [{ id: 't_fail' }] },
      result: 'SHOULD_NOT_SUCCEED'
    }),
    () => { reactNotified = true; }
  );

  assert.equal(res.success, false);
  assert.match(res.error, /QuotaExceededError/);
  assert.equal(reactNotified, false); // Invariant garanti : état UI React préservé
  const onDisk = JSON.parse(env.store.get(STORAGE_KEY));
  assert.equal(onDisk.tasks.length, 0); // Données disque intactes
});

test('StorageTransaction : Échec de création du backup ne bloque pas la mutation principale', async () => {
  env.reset();
  const initial = createBaseStorage();
  env.store.set(STORAGE_KEY, JSON.stringify(initial));

  env.failBackup = true; // Simuler échec d'écriture uniquement sur la clé backup

  let reactNotified = false;
  const res = await executeStorageMutation(
    fresh => ({
      next: { ...fresh, tasks: [{ id: 't_backup_fail_ok' }] },
      result: 'OK_DESPITE_BACKUP_FAIL'
    }),
    () => { reactNotified = true; }
  );

  assert.equal(res.success, true);
  assert.equal(reactNotified, true);
  const onDisk = JSON.parse(env.store.get(STORAGE_KEY));
  assert.equal(onDisk.tasks.length, 1);
  assert.equal(onDisk.tasks[0].id, 't_backup_fail_ok');
});

test('StorageTransaction : Backup valide restauré après corruption du stockage principal', () => {
  env.reset();
  // Simuler un backup valide existant
  const validBackup = createBaseStorage();
  validBackup.goals.push({ id: 'goal_safe', title: 'Objectif de Sauvegarde' });
  env.store.set(STORAGE_BACKUP_KEY, JSON.stringify(validBackup));

  // Storage principal corrompu
  env.store.set(STORAGE_KEY, '{invalid_json_###');

  const restored = recoverOrGetInitialStorage();
  assert.equal(restored.goals.length, 1);
  assert.equal(restored.goals[0].id, 'goal_safe');

  // Vérifier qu'une quarantaine a bien été créée
  const qKeys = Array.from(env.store.keys()).filter(k => k.startsWith(STORAGE_QUARANTINE_PREFIX));
  assert.equal(qKeys.length, 1);
  assert.equal(env.store.get(qKeys[0]), '{invalid_json_###');
});

test('StorageTransaction : Backup corrompu ET Storage corrompu -> Quarantaine et repli sain sur createInitialStorage', () => {
  env.reset();
  // Les deux sont corrompus
  env.store.set(STORAGE_KEY, '{corrupted_main_json');
  env.store.set(STORAGE_BACKUP_KEY, '{corrupted_backup_json');

  const fallback = recoverOrGetInitialStorage();
  assert.equal(validateStorageStructure(fallback), true);
  assert.equal(fallback.version, 2);

  // L'original corrompu a été sécurisé en quarantaine
  const qKeys = Array.from(env.store.keys()).filter(k => k.startsWith(STORAGE_QUARANTINE_PREFIX));
  assert.equal(qKeys.length, 1);
  assert.equal(env.store.get(qKeys[0]), '{corrupted_main_json');
});

test('StorageTransaction : Collision de clés de quarantaine et corruptions successives (Suffixe anti-collision)', () => {
  env.reset();
  
  // 1ère corruption
  const key1 = quarantineCorruptedStorage('corrupted_v1');
  assert.ok(key1.startsWith(STORAGE_QUARANTINE_PREFIX));

  // Simuler une 2ème corruption immédiate sur la même clé exacte
  // En forçant la clé existante dans le store, l'algorithme doit générer _1
  const key2 = quarantineCorruptedStorage('corrupted_v2');
  assert.notEqual(key1, key2);

  // Vérifier que les deux archives existent indépendamment sur disque sans écrasement
  assert.equal(env.store.get(key1), 'corrupted_v1');
  assert.equal(env.store.get(key2), 'corrupted_v2');
});

test('StorageTransaction : Échec de quarantaine bloque immédiatement l\'écrasement (CRITICAL_STORAGE_ERROR)', () => {
  env.reset();
  env.store.set(STORAGE_KEY, '{critical_unparseable_content');

  // Si la mise en quarantaine échoue (ex: disque saturé)
  env.failQuarantine = true;

  assert.throws(() => {
    recoverOrGetInitialStorage();
  }, /CRITICAL_STORAGE_ERROR/);

  // Invariant absolu : le fichier original n'a pas été écrasé
  assert.equal(env.store.get(STORAGE_KEY), '{critical_unparseable_content');
});

test('StorageTransaction : Concurrence Web Locks simulée (Sérialisation et absence de perte)', async () => {
  env.reset();
  const initial = createBaseStorage();
  env.store.set(STORAGE_KEY, JSON.stringify(initial));

  // Deux mutations simultanées
  const m1 = executeStorageMutation(
    fresh => ({
      next: { ...fresh, tasks: [...fresh.tasks, { id: 'task_sim_1', name: 'T1' }] },
      result: 'r1'
    }),
    () => {}
  );

  const m2 = executeStorageMutation(
    fresh => ({
      next: { ...fresh, tasks: [...fresh.tasks, { id: 'task_sim_2', name: 'T2' }] },
      result: 'r2'
    }),
    () => {}
  );

  const [res1, res2] = await Promise.all([m1, m2]);
  assert.equal(res1.success, true);
  assert.equal(res2.success, true);

  const onDisk = JSON.parse(env.store.get(STORAGE_KEY));
  assert.equal(onDisk.tasks.length, 2);
  assert.equal(onDisk.tasks.some(t => t.id === 'task_sim_1'), true);
  assert.equal(onDisk.tasks.some(t => t.id === 'task_sim_2'), true);
});

// ==========================================
// 4. TEST DU CYCLE DE ROLLOVER
// ==========================================

test('QuestRollover : Cycle CARRY sans suppression et gel de ready_to_claim', () => {
  const quests = [
    { id: 'q1', type: 'daily', status: 'active', currentCount: 1, targetCount: 2, totalGuaranteedXp: 40, auraShardsReward: 5, lastProcessedDateLocal: '2026-11-14', rolloverCount: 0, timezone: 'UTC' },
    { id: 'q2', type: 'daily', status: 'ready_to_claim', currentCount: 2, targetCount: 2, totalGuaranteedXp: 50, auraShardsReward: 10, lastProcessedDateLocal: '2026-11-14', rolloverCount: 1, timezone: 'Europe/Paris' }
  ];

  const { updatedQuests, changesCount } = processQuestRollover('2026-11-18', quests);
  assert.equal(changesCount, 2);
  assert.equal(updatedQuests[0].rolloverCount, 4); // +4 jours calendaires
  assert.equal(updatedQuests[1].rolloverCount, 1); // gelé
  assert.equal(updatedQuests[1].status, 'ready_to_claim');
});

// Fermeture propre du serveur Vite après les tests
await viteServer.close();
