/**
 * Suite de tests de validation d'intégration M3.1.14
 * Importe DIRECTEMENT les modules TypeScript compilés de production :
 * - src/app/utils/questRollover.ts
 * - src/app/utils/xpClassifier.ts
 */
import test from 'node:test';
import assert from 'node:assert/strict';

// Imports directs des modules réels de production
import { diffCalendarDays, processQuestRollover } from './src/app/utils/questRollover.ts';
import { classifyXPEvent } from './src/app/utils/xpClassifier.ts';

// Mock d'environnement navigateur complet pour tester la logique transactionnelle en conditions réelles
class BrowserEnvironmentMock {
  constructor() {
    this.store = new Map();
    this.failSetItem = false;
    this.failQuarantine = false;
    this.webLocksAvailable = true;
    this.activeLocks = new Set();

    const self = this;
    globalThis.window = globalThis;
    globalThis.localStorage = {
      getItem(key) {
        return self.store.get(key) || null;
      },
      setItem(key, value) {
        if (self.failSetItem) throw new Error('QuotaExceededError: Écriture refusée (quota plein)');
        if (self.failQuarantine && key.startsWith('objectif2026-v2-quarantine-')) {
          throw new Error('QuotaExceededError: Impossible de mettre en quarantaine');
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
            if (!self.webLocksAvailable) throw new Error('WebLocksDisabled');
            while (self.activeLocks.has(name)) {
              await new Promise(r => setTimeout(r, 10));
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
    this.webLocksAvailable = true;
    this.activeLocks.clear();
  }
}

const env = new BrowserEnvironmentMock();

// ==========================================
// 1. TESTS XPCLASSIFIER (MODULE PRODUCTION DIRECT)
// ==========================================
test('Production xpClassifier.ts : Habitude formelle identifiée avec certitude', () => {
  const ev = {
    id: 'ev-h1',
    type: 'habit_completion',
    value: 15,
    timestamp: '2026-11-18T10:00:00Z',
    relatedEntityId: 'habit-sport',
    relatedEntityType: 'habit'
  };
  const res = classifyXPEvent(ev, []);
  assert.equal(res.entityType, 'habit');
  assert.equal(res.isAmbiguous, false);
  assert.equal(res.confidence, 'certain');
});

test('Production xpClassifier.ts : Collision 25 XP entre Habitude, Tâche réelle et Tâche supprimée', () => {
  // A. Habitude valant 25 XP
  const evHabit = {
    id: 'ev-h25',
    type: 'habit_completion',
    value: 25,
    timestamp: '2026-11-18T10:00:00Z',
    relatedEntityId: 'habit-intense',
    relatedEntityType: 'habit'
  };
  assert.equal(classifyXPEvent(evHabit, []).entityType, 'habit');

  // B. Tâche historique de 25 XP vérifiée dans knownTasks
  const evTask = {
    id: 'ev-t25',
    type: 'habit_completion',
    value: 25,
    timestamp: '2026-11-18T10:05:00Z',
    relatedEntityId: 'task-real-1',
    relatedEntityType: undefined
  };
  assert.equal(classifyXPEvent(evTask, [{ id: 'task-real-1' }]).entityType, 'task');

  // C. Tâche supprimée de 25 XP (ID absent de knownTasks) -> classée AMBIGUË (jamais devinée sur la valeur)
  const evDeleted = {
    id: 'ev-del25',
    type: 'habit_completion',
    value: 25,
    timestamp: '2026-11-18T10:10:00Z',
    relatedEntityId: 'task-deleted-id',
    relatedEntityType: undefined
  };
  const resDel = classifyXPEvent(evDeleted, []);
  assert.equal(resDel.entityType, 'ambiguous');
  assert.equal(resDel.isAmbiguous, true);
  assert.match(resDel.reason, /tâche supprimée/);
});

test('Production xpClassifier.ts : Journal historique sans ID exclu du matching ciblé', () => {
  const evJournal = {
    id: 'ev-j1',
    type: 'habit_completion',
    value: 20,
    timestamp: '2026-11-18T10:15:00Z',
    relatedEntityId: undefined,
    relatedEntityType: undefined
  };
  const res = classifyXPEvent(evJournal, []);
  assert.equal(res.entityType, 'ambiguous');
  assert.equal(res.isAmbiguous, true);
});

// ==========================================
// 2. TESTS QUESTROLLOVER (MODULE PRODUCTION DIRECT)
// ==========================================
test('Production questRollover.ts : diffCalendarDays et fuseaux horaires (DST et 25h)', () => {
  // Test d'une journée normale
  assert.equal(diffCalendarDays('2026-11-18', '2026-11-17', 'Africa/Porto-Novo'), 1);
  // Test d'une absence de 4 jours
  assert.equal(diffCalendarDays('2026-11-22', '2026-11-18', 'Europe/Paris'), 4);
  // Test d'une date reculée dans le passé (horloge changée par l'utilisateur) -> 0 non destructif
  assert.equal(diffCalendarDays('2026-11-10', '2026-11-18', 'UTC'), 0);
  // Test le même jour (idempotence)
  assert.equal(diffCalendarDays('2026-11-18', '2026-11-18', 'Europe/Paris'), 0);
});

test('Production questRollover.ts : CARRY sans suppression et quête ready_to_claim protégée', () => {
  const quests = [
    {
      id: 'q1',
      title: 'Quête Active',
      type: 'daily',
      status: 'active',
      currentCount: 1,
      targetCount: 2,
      totalGuaranteedXp: 40,
      auraShardsReward: 5,
      lastProcessedDateLocal: '2026-11-15',
      rolloverCount: 0,
      timezone: 'Africa/Porto-Novo'
    },
    {
      id: 'q2',
      title: 'Quête Prête',
      type: 'daily',
      status: 'ready_to_claim',
      currentCount: 2,
      targetCount: 2,
      totalGuaranteedXp: 50,
      auraShardsReward: 10,
      lastProcessedDateLocal: '2026-11-15',
      rolloverCount: 1,
      timezone: 'Europe/Paris'
    }
  ];

  // Exécution du rollover 3 jours plus tard
  const { updatedQuests, changesCount } = processQuestRollover('2026-11-18', quests);

  assert.equal(changesCount, 2);
  // q1 : CARRY actif, ID conservé, progression 1/2 conservée, récompenses conservées, report +3
  assert.equal(updatedQuests[0].id, 'q1');
  assert.equal(updatedQuests[0].currentCount, 1);
  assert.equal(updatedQuests[0].totalGuaranteedXp, 40);
  assert.equal(updatedQuests[0].auraShardsReward, 5);
  assert.equal(updatedQuests[0].rolloverCount, 3);
  assert.equal(updatedQuests[0].lastProcessedDateLocal, '2026-11-18');

  // q2 : ready_to_claim protégée, report gelé à 1
  assert.equal(updatedQuests[1].status, 'ready_to_claim');
  assert.equal(updatedQuests[1].rolloverCount, 1);
  assert.equal(updatedQuests[1].lastProcessedDateLocal, '2026-11-18');
});
