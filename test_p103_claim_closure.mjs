/**
 * Mission P1-03 (2026-11-28) — Clôture réelle de M3.2.2.3-B1 : réclamation de bout en bout.
 * Parcours réel : proposition -> acceptQuest -> actions -> allocations -> claimQuestTransaction.
 * Règles : bonusXP = max(0, totalAnnouncedXp - allocatedNativeXp) ; ÉA crédités une fois ;
 * double réclamation impossible, y compris concurrente ; une seule écriture disque par réclamation.
 */
import { createServer } from 'vite';
import test, { after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

const viteServer = await createServer({
  server: { middlewareMode: true },
  optimizeDeps: { noDiscovery: true }
});

const lifecycle = await viteServer.ssrLoadModule('./src/app/utils/questLifecycle.ts');
const engine = await viteServer.ssrLoadModule('./src/app/utils/questContributionEngine.ts');
const claim = await viteServer.ssrLoadModule('./src/app/utils/questClaimEngine.ts');
const storageTx = await viteServer.ssrLoadModule('./src/app/storage/storageTransaction.ts');
const migration = await viteServer.ssrLoadModule('./src/app/storage/migration.ts');
const validation = await viteServer.ssrLoadModule('./src/app/utils/questValidation.ts');

const { acceptQuest } = lifecycle;
const { applyCompleteHabit, applyCompleteTask, applyAdvanceProject } = engine;
const { applyPersistQuestAllocations, claimQuestTransaction } = claim;
const { STORAGE_KEY, STORAGE_BACKUP_KEY } = storageTx;
const { createInitialStorage } = migration;
const { validateStorageInvariants } = validation;

after(async () => {
  await viteServer.close();
});

// localStorage instrumenté (compte les écritures) + Web Locks sérialisant réellement
const store = new Map();
const writes = [];
let locksEnabled = true;
globalThis.window = globalThis;
globalThis.localStorage = {
  get length() { return store.size; },
  key(i) { return Array.from(store.keys())[i] ?? null; },
  getItem(k) { return store.has(k) ? store.get(k) : null; },
  setItem(k, v) { writes.push(k); store.set(k, String(v)); },
  removeItem(k) { store.delete(k); },
  clear() { store.clear(); }
};
let lockTail = Promise.resolve();
Object.defineProperty(globalThis, 'navigator', {
  get() {
    return locksEnabled ? {
      locks: {
        request(_name, cb) {
          const run = lockTail.then(() => cb());
          lockTail = run.catch(() => {});
          return run;
        }
      }
    } : {};
  },
  configurable: true
});
beforeEach(() => { store.clear(); writes.length = 0; locksEnabled = true; });

const NOW = '2026-11-20T09:00:00.000Z';
const read = () => JSON.parse(store.get(STORAGE_KEY));
const totalXp = s => s.xpEvents.reduce((n, e) => n + e.value, 0);

function baseStorage(quests) {
  const s = createInitialStorage();
  s.goals = [];
  s.habits = [{ id: 'h1', name: 'Sport', domain: 'sport', frequency: 'daily', objective: 1, unit: 'fois', color: '#fff' }];
  s.habitLogs = [];
  s.tasks = [{ id: 't1', name: 'Rapport', domain: 'tech', completed: false }];
  s.projects = [{
    id: 'p1', name: 'Projet', description: '', domain: 'tech', status: 'active', technologies: [], objectives: [],
    tasks: [], progression: 0, startDate: '2026-11-01', createdAt: '2026-11-01T00:00:00.000Z'
  }];
  s.journalEntries = [];
  s.xpEvents = [];
  s.quests = quests;
  s.archivedQuests = [];
  s.questAllocations = [];
  s.cosmeticsInventory = { auraShards: 0, unlockedCosmeticIds: [], equipped: {} };
  return s;
}

const proposal = (id, criteria, reward) => ({
  id, title: `Quête ${id}`, description: '', type: 'daily', rank: 'D', status: 'proposed', criteria, reward,
  createdAtUtc: '2026-11-20T00:00:00.000Z', proposalExpiresAtUtc: '2026-11-20T23:59:59.000Z',
  lastProcessedDateLocal: '2026-11-20', rolloverCount: 0, timezone: 'UTC'
});

const habitAndTaskQuest = () => proposal('q_mix', [
  { id: 'c_h', category: 'xp_funded', actionType: 'complete_habit', constraints: { targetEntityId: 'h1' }, targetCount: 1, contributions: [], unitLabel: 'séance' },
  { id: 'c_t', category: 'xp_funded', actionType: 'complete_task', constraints: { targetEntityId: 't1' }, targetCount: 1, contributions: [], unitLabel: 'tâche' }
], { totalAnnouncedXp: 70, auraShards: 10, cosmeticRewardIds: ['frame_ember'] });

const projectOnlyQuest = () => proposal('q_proj', [
  { id: 'c_p', category: 'action_only', actionType: 'advance_project', constraints: { targetEntityId: 'p1' }, targetCount: 1, contributions: [], unitLabel: 'étape' }
], { totalAnnouncedXp: 30, auraShards: 5 });

// Parcours réel jusqu'à ready_to_claim, persisté sur disque
function playUntilReady(quest, actions) {
  const s = baseStorage([quest]);
  acceptQuest(s, quest.id, NOW, 'UTC');
  actions(s);
  applyPersistQuestAllocations(s);
  assert.equal(s.quests[0].status, 'ready_to_claim');
  assert.equal(validateStorageInvariants(s).isValid, true);
  store.set(STORAGE_KEY, JSON.stringify(s));
  writes.length = 0;
  return s;
}

test('P1-03 #1 Bout en bout : XP total = natif + bonus, bonus = annoncé - alloué, ÉA et objet crédités une fois', async () => {
  playUntilReady(habitAndTaskQuest(), s => {
    applyCompleteHabit(s, 'h1', '2026-11-20');
    applyCompleteTask(s, 't1');
  });
  const before = read();
  assert.equal(totalXp(before), 40, 'XP natif : 15 + 25');

  const res = await claimQuestTransaction('q_mix', () => {});
  assert.equal(res.success, true, res.error);
  assert.equal(res.result.allocatedNativeXp, 40);
  assert.equal(res.result.bonusXp, 30, '70 annoncés - 40 alloués');

  const after = read();
  assert.equal(totalXp(after), 70, 'le joueur a gagné exactement la récompense annoncée');
  assert.equal(after.cosmeticsInventory.auraShards, 10);
  assert.deepEqual(after.cosmeticsInventory.unlockedCosmeticIds, ['frame_ember']);
  assert.equal(after.quests[0].status, 'claimed');
  assert.ok(after.quests[0].claimedAtUtc);
  assert.equal(validateStorageInvariants(after).isValid, true);
});

test('P1-03 #2 Seconde réclamation : refusée (QUEST_ALREADY_CLAIMED), aucune écriture, aucun gain', async () => {
  playUntilReady(projectOnlyQuest(), s => applyAdvanceProject(s, 'p1', 40));
  const first = await claimQuestTransaction('q_proj', () => {});
  assert.equal(first.success, true);
  const snapshot = store.get(STORAGE_KEY);
  writes.length = 0;

  let notified = false;
  const second = await claimQuestTransaction('q_proj', () => { notified = true; });
  assert.equal(second.success, false);
  assert.match(second.error, /QUEST_ALREADY_CLAIMED/);
  assert.equal(notified, false);
  // La relecture transactionnelle rafraîchit le backup (mêmes données) ; la clé principale n'est pas écrite.
  assert.equal(writes.filter(k => k === STORAGE_KEY).length, 0);
  assert.equal(store.get(STORAGE_KEY), snapshot);
});

test('P1-03 #3 Réclamations concurrentes (deux appels sans await) : une seule réussit, ÉA crédités une fois', async () => {
  playUntilReady(projectOnlyQuest(), s => applyAdvanceProject(s, 'p1', 40));

  const [a, b] = await Promise.all([
    claimQuestTransaction('q_proj', () => {}),
    claimQuestTransaction('q_proj', () => {})
  ]);
  assert.equal([a, b].filter(r => r.success).length, 1);
  assert.match([a, b].find(r => !r.success).error, /QUEST_ALREADY_CLAIMED/);
  const after = read();
  assert.equal(after.cosmeticsInventory.auraShards, 5);
  assert.equal(after.xpEvents.filter(e => e.type === 'quest_bonus').length, 1);
});

test('P1-03 #4 Sans Web Locks (repli) : la double réclamation reste impossible', async () => {
  playUntilReady(projectOnlyQuest(), s => applyAdvanceProject(s, 'p1', 40));
  locksEnabled = false;
  const [a, b] = await Promise.all([
    claimQuestTransaction('q_proj', () => {}),
    claimQuestTransaction('q_proj', () => {})
  ]);
  assert.equal([a, b].filter(r => r.success).length, 1);
  assert.equal(read().cosmeticsInventory.auraShards, 5);
});

test('P1-03 #5 Quête sans XP natif alloué : bonus = totalAnnouncedXp', async () => {
  playUntilReady(projectOnlyQuest(), s => applyAdvanceProject(s, 'p1', 40));
  const res = await claimQuestTransaction('q_proj', () => {});
  assert.equal(res.result.allocatedNativeXp, 0);
  assert.equal(res.result.bonusXp, 30);
  assert.equal(totalXp(read()), 30);
});

test('P1-03 #6 Une seule écriture disque par réclamation quand le rappel ne fait que mettre à jour l\'état', async () => {
  playUntilReady(projectOnlyQuest(), s => applyAdvanceProject(s, 'p1', 40));
  let reactState = null;
  const setStorageState = next => { reactState = next; }; // ce que App doit passer (et non setStorage)

  const res = await claimQuestTransaction('q_proj', setStorageState);
  assert.equal(res.success, true);
  assert.equal(writes.filter(k => k === STORAGE_KEY).length, 1, 'une seule écriture de la clé principale');
  assert.equal(writes.filter(k => k === STORAGE_BACKUP_KEY).length <= 2, true);
  assert.equal(reactState.quests[0].status, 'claimed', 'l\'interface reçoit l\'état réclamé');
});
