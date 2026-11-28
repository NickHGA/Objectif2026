/**
 * Mission TEST-FIX (2026-11-28) — option A : garde d'entrée rétablie dans executeKuhnAlgorithm.
 * Vérifie, sur le chemin de production (computeQuestXPAllocations / applyPersistQuestAllocations),
 * que des XPEvents portant le même identifiant sont rejetés explicitement au lieu d'être couplés,
 * et qu'aucune allocation n'est alors persistée. Le cas nominal reste inchangé.
 */
import { createServer } from 'vite';
import test, { after } from 'node:test';
import assert from 'node:assert/strict';

const viteServer = await createServer({
  server: { middlewareMode: true },
  optimizeDeps: { noDiscovery: true }
});

const kuhnModule = await viteServer.ssrLoadModule('./src/app/utils/kuhnMatching.ts');
const engineModule = await viteServer.ssrLoadModule('./src/app/utils/questContributionEngine.ts');
const claimModule = await viteServer.ssrLoadModule('./src/app/utils/questClaimEngine.ts');
const migrationModule = await viteServer.ssrLoadModule('./src/app/storage/migration.ts');

const { computeQuestXPAllocations, executeKuhnAlgorithm } = kuhnModule;
const { applyCompleteHabit } = engineModule;
const { applyPersistQuestAllocations } = claimModule;
const { createInitialStorage } = migrationModule;

after(async () => {
  await viteServer.close();
});

function createStorageWithActiveQuest() {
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
  s.habits = [{
    id: 'h1',
    name: 'Méditation',
    frequency: 'daily',
    color: '#10b981',
    domain: 'health',
    objective: 1,
    unit: 'fois'
  }];
  s.quests = [{
    id: 'q1',
    title: 'Quête Santé',
    description: 'Une habitude',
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
      actionType: 'complete_habit',
      category: 'xp_funded',
      constraints: {},
      unitLabel: 'séance',
      targetCount: 2,
      contributions: []
    }]
  }];
  return s;
}

test('Garde Kuhn (production) : cas nominal inchangé, une allocation par XPEvent distinct', () => {
  const storage = createStorageWithActiveQuest();
  const { xpEvent } = applyCompleteHabit(storage, 'h1', '2026-11-18');

  const result = computeQuestXPAllocations(storage);
  assert.equal(result.proposedAllocations.length, 1);
  assert.equal(result.proposedAllocations[0].allocatedEventId, xpEvent.id);
});

test('Garde Kuhn (production) : deux XPEvents de même id sont rejetés, aucune allocation persistée', () => {
  const storage = createStorageWithActiveQuest();
  const { xpEvent } = applyCompleteHabit(storage, 'h1', '2026-11-18');
  // Corruption simulée : un second XPEvent porte le même identifiant
  storage.xpEvents.push({ ...xpEvent, timestamp: '2099-01-01T00:00:00.000Z' });

  assert.throws(() => computeQuestXPAllocations(storage), /KUHN_DUPLICATE_EVENT_ID/);

  const allocationsBefore = JSON.stringify(storage.questAllocations);
  assert.throws(() => applyPersistQuestAllocations(storage), /KUHN_DUPLICATE_EVENT_ID/);
  assert.equal(JSON.stringify(storage.questAllocations), allocationsBefore);
  assert.equal(storage.questAllocations.length, 0);
});

test('Garde Kuhn : sans accesseurs d\'identifiant, executeKuhnAlgorithm reste utilisable (compatibilité)', () => {
  const res = executeKuhnAlgorithm({
    needs: [{ x: 1 }, { x: 2 }],
    events: ['a', 'b'],
    isCompatible: () => true
  });
  assert.equal(res.maxMatchCount, 2);
  assert.deepEqual([...res.matchU].sort(), [0, 1]);
  res.matchU.forEach((vIdx, uIdx) => assert.equal(res.matchV[vIdx], uIdx));
});
