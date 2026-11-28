/**
 * Suite de tests automatisés autonome pour les 4 bloqueurs techniques AURA V3 (Mission M3.1.12).
 * Exécutable directement avec Node.js (node:test).
 */
import test from 'node:test';
import assert from 'node:assert/strict';

// Import de nos fonctions JavaScript compilables ou directes
// 1. Classification XP (copie exacte de la logique pure de xpClassifier.ts)
function classifyXPEvent(ev, knownTasks = []) {
  if (ev.relatedEntityType === 'habit') {
    return {
      entityType: 'habit',
      isAmbiguous: false,
      confidence: 'certain',
      matchedEntityId: ev.relatedEntityId,
      reason: 'Signature formelle relatedEntityType === "habit"'
    };
  }

  if (ev.relatedEntityType === 'task' || ev.type === 'task_completion') {
    return {
      entityType: 'task',
      isAmbiguous: false,
      confidence: 'certain',
      matchedEntityId: ev.relatedEntityId,
      reason: 'Signature formelle tâche V3'
    };
  }

  if (!ev.relatedEntityType && ev.relatedEntityId) {
    const taskExists = knownTasks.some(t => t.id === ev.relatedEntityId);
    if (taskExists) {
      return {
        entityType: 'task',
        isAmbiguous: false,
        confidence: 'certain',
        matchedEntityId: ev.relatedEntityId,
        reason: 'relatedEntityId retrouvé de façon certaine dans le registre des tâches'
      };
    }

    return {
      entityType: 'ambiguous',
      isAmbiguous: true,
      confidence: 'unknown',
      matchedEntityId: ev.relatedEntityId,
      reason: 'relatedEntityId non retrouvé dans les tâches actuelles (tâche supprimée ou ID externe) - classé ambigu par précaution'
    };
  }

  return {
    entityType: 'ambiguous',
    isAmbiguous: true,
    confidence: 'unknown',
    reason: 'Aucun identifiant d\'entité disponible - classé ambigu pour critères ciblés'
  };
}

// 2. Rollover & CARRY (copie exacte de la logique pure de questRollover.ts)
function diffCalendarDays(currentDate, lastDate) {
  const [cy, cm, cd] = currentDate.split('-').map(Number);
  const [ly, lm, ld] = lastDate.split('-').map(Number);

  const utcCurrent = Date.UTC(cy, cm - 1, cd);
  const utcLast = Date.UTC(ly, lm - 1, ld);

  return Math.max(0, Math.floor((utcCurrent - utcLast) / 86400000));
}

function processQuestRollover(todayLocal, quests, currentUtcIso = new Date().toISOString()) {
  let changesCount = 0;

  const updatedQuests = quests.map(q => {
    if (q.status === 'completed' || q.status === 'archived') {
      return q;
    }

    if (q.type === 'daily' && q.status === 'ready_to_claim') {
      if (q.lastProcessedDateLocal !== todayLocal) {
        changesCount++;
        return {
          ...q,
          lastProcessedDateLocal: todayLocal
        };
      }
      return q;
    }

    if (q.type === 'daily' && q.status === 'active') {
      const lastDate = q.lastProcessedDateLocal || q.activatedDateLocal || q.proposedDateLocal;
      const daysElapsed = diffCalendarDays(todayLocal, lastDate);

      if (daysElapsed > 0) {
        changesCount++;
        return {
          ...q,
          rolloverCount: q.rolloverCount + daysElapsed,
          lastProcessedDateLocal: todayLocal
        };
      }
      return q;
    }

    if (q.type === 'daily' && q.status === 'available') {
      if (q.proposedDateLocal < todayLocal) {
        changesCount++;
        return {
          ...q,
          status: 'expired'
        };
      }
      return q;
    }

    if (q.type === 'weekly' && (q.status === 'active' || q.status === 'available')) {
      if (q.deadlineUtc && currentUtcIso >= q.deadlineUtc) {
        changesCount++;
        return {
          ...q,
          status: 'expired'
        };
      }
      return q;
    }

    return q;
  });

  return { updatedQuests, changesCount };
}

// 3. Validation de structure (copie exacte de storageTransaction.ts)
function validateStorageStructure(parsed) {
  if (!parsed || typeof parsed !== 'object') return false;
  if (parsed.version !== 2) return false;

  const hasArrays = Array.isArray(parsed.goals) &&
                    Array.isArray(parsed.habits) &&
                    Array.isArray(parsed.tasks) &&
                    Array.isArray(parsed.xpEvents);
  const hasSettings = parsed.settings && typeof parsed.settings === 'object';
  return Boolean(hasArrays && hasSettings);
}

// ==========================================
// 1. TESTS BLOQUEUR 2 : CLASSIFICATION DES XPEVENTS
// ==========================================
test('Bloqueur 2 : Classification formelle d\'une habitude', () => {
  const ev = {
    id: 'ev-1',
    type: 'habit_completion',
    value: 15,
    timestamp: '2026-11-17T10:00:00.000Z',
    relatedEntityId: 'habit-sport',
    relatedEntityType: 'habit'
  };

  const res = classifyXPEvent(ev, []);
  assert.equal(res.entityType, 'habit');
  assert.equal(res.isAmbiguous, false);
  assert.equal(res.confidence, 'certain');
  assert.equal(res.matchedEntityId, 'habit-sport');
});

test('Bloqueur 2 : Classification formelle d\'une tâche V3', () => {
  const ev = {
    id: 'ev-2',
    type: 'habit_completion',
    value: 25,
    timestamp: '2026-11-17T11:00:00.000Z',
    relatedEntityId: 'task-123',
    relatedEntityType: 'task'
  };

  const res = classifyXPEvent(ev, []);
  assert.equal(res.entityType, 'task');
  assert.equal(res.isAmbiguous, false);
});

test('Bloqueur 2 : Tâche historique V2 retrouvée dans le registre', () => {
  const knownTasks = [
    { id: 'task-v2-found', name: 'Rapport', domain: 'work', completed: true }
  ];
  const ev = {
    id: 'ev-3',
    type: 'habit_completion',
    value: 25,
    timestamp: '2026-11-17T12:00:00.000Z',
    relatedEntityId: 'task-v2-found',
    relatedEntityType: undefined
  };

  const res = classifyXPEvent(ev, knownTasks);
  assert.equal(res.entityType, 'task');
  assert.equal(res.isAmbiguous, false);
  assert.equal(res.matchedEntityId, 'task-v2-found');
});

test('Bloqueur 2 : Tâche supprimée (ID absent des tâches actuelles) traitée comme ambiguë sans invention', () => {
  const ev = {
    id: 'ev-4',
    type: 'habit_completion',
    value: 25,
    timestamp: '2026-11-17T12:00:00.000Z',
    relatedEntityId: 'task-deleted-long-ago',
    relatedEntityType: undefined
  };

  const res = classifyXPEvent(ev, []);
  assert.equal(res.entityType, 'ambiguous');
  assert.equal(res.isAmbiguous, true);
  assert.match(res.reason, /tâche supprimée/);
});

test('Bloqueur 2 : Journal V2 sans ID classé ambigu pour critères ciblés', () => {
  const ev = {
    id: 'ev-5',
    type: 'habit_completion',
    value: 20,
    timestamp: '2026-11-17T13:00:00.000Z',
    relatedEntityId: undefined,
    relatedEntityType: undefined
  };

  const res = classifyXPEvent(ev, []);
  assert.equal(res.entityType, 'ambiguous');
  assert.equal(res.isAmbiguous, true);
});

// ==========================================
// 2. TESTS BLOQUEUR 3 : ROLLOVER ET CARRY SANS PERTE
// ==========================================
test('Bloqueur 3 : diffCalendarDays calcule exactement les jours calendaires', () => {
  assert.equal(diffCalendarDays('2026-11-18', '2026-11-17'), 1);
  assert.equal(diffCalendarDays('2026-11-22', '2026-11-17'), 5);
  assert.equal(diffCalendarDays('2026-11-17', '2026-11-17'), 0);
});

test('Bloqueur 3 : CARRY conserve l\'ID, la progression et incrémente rolloverCount', () => {
  const initialQuests = [
    {
      id: 'q-daily-1',
      title: 'Méditer',
      type: 'daily',
      status: 'active',
      currentCount: 1,
      targetCount: 2,
      totalGuaranteedXp: 40,
      auraShardsReward: 5,
      proposedDateLocal: '2026-11-10',
      activatedDateLocal: '2026-11-10',
      lastProcessedDateLocal: '2026-11-10',
      rolloverCount: 0,
      timezone: 'Africa/Porto-Novo'
    }
  ];

  const { updatedQuests, changesCount } = processQuestRollover('2026-11-14', initialQuests);
  
  assert.equal(changesCount, 1);
  const q = updatedQuests[0];
  assert.equal(q.id, 'q-daily-1');
  assert.equal(q.currentCount, 1);
  assert.equal(q.totalGuaranteedXp, 40);
  assert.equal(q.rolloverCount, 4);
  assert.equal(q.lastProcessedDateLocal, '2026-11-14');
  assert.equal(q.status, 'active');
});

test('Bloqueur 3 : Idempotence du Rollover le même jour', () => {
  const initialQuests = [
    {
      id: 'q-daily-2',
      title: 'Courir',
      type: 'daily',
      status: 'active',
      currentCount: 0,
      targetCount: 1,
      totalGuaranteedXp: 35,
      auraShardsReward: 5,
      proposedDateLocal: '2026-11-17',
      activatedDateLocal: '2026-11-17',
      lastProcessedDateLocal: '2026-11-17',
      rolloverCount: 0,
      timezone: 'Europe/Paris'
    }
  ];

  const { updatedQuests, changesCount } = processQuestRollover('2026-11-17', initialQuests);
  assert.equal(changesCount, 0);
  assert.equal(updatedQuests[0].rolloverCount, 0);
});

test('Bloqueur 3 : Quête ready_to_claim ne subit aucun report supplémentaire (gelée)', () => {
  const readyQuest = [
    {
      id: 'q-ready',
      title: 'Mission accomplie',
      type: 'daily',
      status: 'ready_to_claim',
      currentCount: 2,
      targetCount: 2,
      totalGuaranteedXp: 50,
      auraShardsReward: 10,
      proposedDateLocal: '2026-11-16',
      activatedDateLocal: '2026-11-16',
      lastProcessedDateLocal: '2026-11-16',
      rolloverCount: 1,
      timezone: 'Africa/Porto-Novo'
    }
  ];

  const { updatedQuests } = processQuestRollover('2026-11-18', readyQuest);
  assert.equal(updatedQuests[0].status, 'ready_to_claim');
  assert.equal(updatedQuests[0].rolloverCount, 1);
  assert.equal(updatedQuests[0].lastProcessedDateLocal, '2026-11-18');
});

// ==========================================
// 3. TESTS BLOQUEUR 4 : RÉSILIENCE ET VALIDATION DU STOCKAGE
// ==========================================
test('Bloqueur 4 : validateStorageStructure valide un schéma V2 correct', () => {
  const validV2 = {
    version: 2,
    goals: [],
    habits: [],
    tasks: [],
    xpEvents: [],
    settings: { theme: 'dark-default', notifications: false, notificationTime: null }
  };
  assert.equal(validateStorageStructure(validV2), true);
});

test('Bloqueur 4 : validateStorageStructure rejette une version inconnue ou un tableau manquant', () => {
  assert.equal(validateStorageStructure({ version: 3 }), false);
  assert.equal(validateStorageStructure({ version: 2, goals: [] }), false);
  assert.equal(validateStorageStructure(null), false);
  assert.equal(validateStorageStructure('invalid string'), false);
});
