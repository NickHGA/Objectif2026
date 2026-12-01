/**
 * Mission P1-08f (2026-12-01) — Quêtes légendaires par palier de rang.
 * Règles validées : paliers C, B, A, S, LEGEND ; une quête unique par palier atteint ; déblocage par
 * progression réelle uniquement ; « Plus tard » = même quête reproposée 7 jours après (non consommée) ;
 * acceptée = permanente jusqu'à résolution ; identité, progression et récompenses conservées ; pas de
 * suppression au renouvellement quotidien ; récompenses exclusives ; cadre doré réservé à LEGEND.
 */
import { createServer } from 'vite';
import test, { after } from 'node:test';
import assert from 'node:assert/strict';

const viteServer = await createServer({
  server: { middlewareMode: true },
  optimizeDeps: { noDiscovery: true },
  logLevel: 'error'
});

const legendary = await viteServer.ssrLoadModule('./src/app/utils/legendaryQuests.ts');
const gen = await viteServer.ssrLoadModule('./src/app/utils/questGenerator.ts');
const lifecycle = await viteServer.ssrLoadModule('./src/app/utils/questLifecycle.ts');
const calendar = await viteServer.ssrLoadModule('./src/app/utils/questCalendar.ts');
const engine = await viteServer.ssrLoadModule('./src/app/utils/questContributionEngine.ts');
const claimEngine = await viteServer.ssrLoadModule('./src/app/utils/questClaimEngine.ts');
const validation = await viteServer.ssrLoadModule('./src/app/utils/questValidation.ts');
const board = await viteServer.ssrLoadModule('./src/app/utils/questBoardModel.ts');
const shop = await viteServer.ssrLoadModule('./src/app/utils/cosmeticShop.ts');
const assets = await viteServer.ssrLoadModule('./src/app/config/assets.ts');
const ledger = await viteServer.ssrLoadModule('./src/app/utils/auraLedger.ts');
const migration = await viteServer.ssrLoadModule('./src/app/storage/migration.ts');

const { LEGENDARY_TIERS, LEGENDARY_QUESTS, legendaryQuestId, generateLegendaryProposals } = legendary;
const { runQuestCycle, generateProposals } = gen;
const { acceptQuest, declineQuest, MAX_ACTIVE_MAIN_QUESTS } = lifecycle;
const { processQuestCalendar } = calendar;
const { applyCompleteHabit, applyCompleteTask } = engine;
const { applyPersistQuestAllocations, applyClaimQuest } = claimEngine;
const { validateStorageInvariants, validateQuestCalibration, calculateExpectedNativeXp } = validation;
const { buildQuestBoardModel } = board;
const { applyPurchaseCosmetic } = shop;
const { COSMETIC_CATALOG, getCosmeticItem } = assets;
const { getAuraBalanceFromLedger } = ledger;
const { createInitialStorage } = migration;

after(async () => { await viteServer.close(); });

const TZ = 'UTC';
const NOW = '2026-11-20T09:00:00.000Z';
const day = (d, h = '09') => `${d}T${h}:00:00.000Z`;

function emptyStorage() {
  const s = createInitialStorage();
  Object.assign(s, { goals: [], habits: [], habitLogs: [], tasks: [], projects: [], journalEntries: [], xpEvents: [], quests: [], archivedQuests: [], questAllocations: [] });
  return s;
}
const XP_FOR_RANK = { E: 0, D: 600, C: 2800, B: 6600, A: 15300, S: 30000, LEGEND: 43500 };
function withRank(s, rank) {
  if (XP_FOR_RANK[rank] > 0) {
    s.xpEvents.push({ id: `seed-${rank}`, type: 'goal_progress', value: XP_FOR_RANK[rank], timestamp: '2026-01-01T00:00:00.000Z' });
  }
  return s;
}
const legendaries = s => s.quests.filter(q => q.legendaryTier);
const mainProposal = (id, project) => ({
  id, title: id, description: '', type: 'main', rank: 'D', status: 'proposed',
  criteria: [{ id: 'c1', category: 'action_only', actionType: 'advance_project', constraints: { targetEntityId: project }, targetCount: 1, contributions: [], unitLabel: 'progression' }],
  reward: { totalAnnouncedXp: 20, auraShards: 10 }, createdAtUtc: NOW, lastProcessedDateLocal: '2026-11-20', rolloverCount: 0, timezone: TZ,
});

// ------------------------------------------------------------------
// 1. Définitions et récompenses exclusives
// ------------------------------------------------------------------

test('P1-08f #1 Cinq paliers, récompenses = objets légendaires du catalogue du même palier ; cadre doré réservé à LEGEND', () => {
  assert.deepEqual([...LEGENDARY_TIERS], ['C', 'B', 'A', 'S', 'LEGEND']);
  const rewarded = new Set();
  for (const tier of LEGENDARY_TIERS) {
    for (const id of LEGENDARY_QUESTS[tier].cosmeticRewardIds) {
      const item = getCosmeticItem(id);
      assert.ok(item, `${id} existe`);
      assert.equal(item.rarity, 'legendary', id);
      assert.equal(item.unlockedAtRank, tier, `${id} appartient au palier ${tier}`);
      assert.ok(!rewarded.has(id), `${id} n'est promis qu'une fois`);
      rewarded.add(id);
    }
  }
  const allLegendary = Object.values(COSMETIC_CATALOG).filter(i => i.rarity === 'legendary').map(i => i.id).sort();
  assert.deepEqual([...rewarded].sort(), allLegendary, 'chaque légendaire du catalogue a sa quête');
  assert.ok(LEGENDARY_QUESTS.LEGEND.cosmeticRewardIds.includes('frame-gold-legend'));
});

test('P1-08f #2 Calibration : annoncé = XP natif attendu + bonus, valide pour chaque palier', () => {
  const s = withRank(emptyStorage(), 'LEGEND');
  const quests = generateLegendaryProposals(s, NOW, TZ);
  assert.equal(quests.length, 5);
  for (const q of quests) {
    const def = LEGENDARY_QUESTS[q.legendaryTier];
    assert.equal(validateQuestCalibration(q).isValid, true);
    assert.equal(q.reward.totalAnnouncedXp, calculateExpectedNativeXp(q.criteria) + def.bonusXp);
    assert.equal(q.reward.auraShards, def.auraShards);
    assert.equal(q.id, legendaryQuestId(q.legendaryTier));
    assert.equal(q.type, 'main');
    assert.equal(q.proposalExpiresAtUtc, undefined, "une légendaire n'expire jamais");
  }
});

// ------------------------------------------------------------------
// 2. Déblocage par la progression réelle, unicité
// ------------------------------------------------------------------

test('P1-08f #3 Déblocage selon le rang réel ; une seule quête par palier, jamais régénérée', () => {
  assert.equal(legendaries({ quests: generateProposals(withRank(emptyStorage(), 'D'), NOW, TZ) }).length, 0, 'rang D : aucune');

  const s = withRank(emptyStorage(), 'A');
  runQuestCycle(s, NOW, TZ);
  assert.deepEqual(legendaries(s).map(q => q.legendaryTier).sort(), ['A', 'B', 'C']);
  runQuestCycle(s, day('2026-11-21'), TZ);
  runQuestCycle(s, day('2026-11-28'), TZ);
  assert.equal(legendaries(s).length, 3, 'aucun doublon');

  // Palier déjà réclamé puis archivé : jamais reproposé
  const c = s.quests.find(q => q.legendaryTier === 'C');
  s.quests = s.quests.filter(q => q !== c);
  s.archivedQuests.push({ ...c, status: 'claimed', acceptedAtUtc: NOW, claimedAtUtc: NOW });
  runQuestCycle(s, day('2026-11-29'), TZ);
  assert.equal(s.quests.filter(q => q.legendaryTier === 'C').length, 0);
  assert.equal(validateStorageInvariants(s).isValid, true, validateStorageInvariants(s).errors.join(' ; '));
});

test('P1-08f #4 Renouvellement quotidien : une légendaire proposée ne disparaît jamais', () => {
  const s = withRank(emptyStorage(), 'C');
  runQuestCycle(s, NOW, TZ);
  const id = legendaryQuestId('C');
  for (const d of ['2026-11-21', '2026-11-25', '2026-12-15', '2027-02-01']) {
    processQuestCalendar(s, day(d), TZ);
    runQuestCycle(s, day(d), TZ);
  }
  const q = s.quests.find(x => x.id === id);
  assert.equal(q.status, 'proposed');
  assert.equal(q.expiredAtUtc, undefined);
});

// ------------------------------------------------------------------
// 3. « Plus tard » : même quête, reproposée 7 jours après
// ------------------------------------------------------------------

test('P1-08f #5 « Plus tard » : non consommée, masquée 7 jours, puis la même quête revient ; trace conservée', () => {
  const s = withRank(emptyStorage(), 'C');
  runQuestCycle(s, NOW, TZ);
  const id = legendaryQuestId('C');
  const before = JSON.stringify(s.quests.find(q => q.id === id).reward);

  declineQuest(s, id, NOW, TZ);
  const q = s.quests.find(x => x.id === id);
  assert.equal(q.status, 'proposed', "jamais 'declined'");
  assert.equal(q.deferredUntilLocalDate, '2026-11-27');
  assert.deepEqual(q.deferrals, [NOW]);
  assert.equal(q.declinedAtUtc, undefined);
  assert.equal(validateStorageInvariants(s).isValid, true, validateStorageInvariants(s).errors.join(' ; '));

  const visible = d => buildQuestBoardModel(s, day(d, '12')).legendaryProposals.map(c => c.id);
  assert.deepEqual(visible('2026-11-20'), []);
  assert.deepEqual(visible('2026-11-26'), [], '6 jours après : masquée');
  runQuestCycle(s, day('2026-11-26'), TZ);
  assert.equal(legendaries(s).length, 1, 'non régénérée pendant le report');
  assert.deepEqual(visible('2026-11-27'), [id], '7 jours après : de retour');
  assert.equal(JSON.stringify(s.quests.find(x => x.id === id).reward), before, 'récompense identique');

  declineQuest(s, id, day('2026-11-27'), TZ);
  assert.equal(s.quests.find(x => x.id === id).deferrals.length, 2, 'chaque report est tracé');
});

test('P1-08f #6 A3 inchangée pour les autres quêtes : un refus reste terminal', () => {
  const s = emptyStorage();
  s.projects = [{ id: 'p1', name: 'P', description: '', domain: 'tech', status: 'active', technologies: [], objectives: [], tasks: [], progression: 0, startDate: '2026-01-01', createdAt: '2026-01-01T00:00:00.000Z' }];
  s.quests = [mainProposal('m1', 'p1')];
  declineQuest(s, 'm1', NOW, TZ);
  assert.equal(s.quests[0].status, 'declined');
  assert.equal(s.quests[0].deferredUntilLocalDate, undefined);
});

// ------------------------------------------------------------------
// 4. Acceptation : hors limite A4, permanente
// ------------------------------------------------------------------

test('P1-08f #7 Acceptation hors limite des 2 principales ; une légendaire active ne bloque pas les principales', () => {
  const s = withRank(emptyStorage(), 'C');
  s.projects = ['p1', 'p2', 'p3'].map(id => ({ id, name: id, description: '', domain: 'tech', status: 'active', technologies: [], objectives: [], tasks: [], progression: 0, startDate: '2026-01-01', createdAt: '2026-01-01T00:00:00.000Z' }));
  s.quests = [mainProposal('m1', 'p1'), mainProposal('m2', 'p2'), mainProposal('m3', 'p3')];
  runQuestCycle(s, NOW, TZ);
  const id = legendaryQuestId('C');

  acceptQuest(s, 'm1', NOW, TZ);
  acceptQuest(s, 'm2', NOW, TZ);
  assert.doesNotThrow(() => acceptQuest(s, id, NOW, TZ), 'légendaire acceptée malgré 2 principales');
  assert.throws(() => acceptQuest(s, 'm3', NOW, TZ), /QUEST_MAIN_LIMIT_REACHED/, 'la limite A4 reste de 2 principales');
  assert.equal(MAX_ACTIVE_MAIN_QUESTS, 2);

  const model = buildQuestBoardModel(s, NOW);
  assert.equal(model.activeMainCount, 2, 'la légendaire ne compte pas');

  for (const d of ['2026-11-21', '2026-12-31', '2027-06-01']) runQuestCycle(s, day(d), TZ);
  const q = s.quests.find(x => x.id === id);
  assert.equal(q.status, 'active', 'permanente jusqu’à sa résolution');
  assert.equal(q.rolloverCount, 0, 'jamais reportée comme une quotidienne');
});

// ------------------------------------------------------------------
// 5. Résolution : récompenses créditées une fois, objets exclusifs
// ------------------------------------------------------------------

test('P1-08f #8 Parcours réel jusqu’à la réclamation : XP annoncé, ÉA au registre et objet débloqué une seule fois', () => {
  const s = withRank(emptyStorage(), 'C');
  s.habits = ['a', 'b', 'c', 'd'].map(id => ({ id: `h_${id}`, name: id, domain: 'sport', frequency: 'daily', objective: 1, unit: 'fois', color: '#fff' }));
  s.tasks = [1, 2, 3, 4, 5].map(i => ({ id: `t${i}`, name: `T${i}`, domain: 'tech', completed: false }));
  const acceptedAt = new Date(Date.now() - 60_000).toISOString();
  runQuestCycle(s, acceptedAt, TZ);
  const id = legendaryQuestId('C');
  acceptQuest(s, id, acceptedAt, TZ);

  assert.throws(() => applyPurchaseCosmetic(s, 'artifact-shadow-claymore'), /SHOP_QUEST_EXCLUSIVE/, 'jamais achetable');

  const xpBefore = s.xpEvents.reduce((n, e) => n + e.value, 0);
  for (const d of ['2026-11-01', '2026-11-02', '2026-11-03', '2026-11-04', '2026-11-05']) {
    for (const h of s.habits) applyCompleteHabit(s, h.id, d);
  }
  for (const t of s.tasks) applyCompleteTask(s, t.id);
  const q = s.quests.find(x => x.id === id);
  assert.equal(q.status, 'ready_to_claim');

  applyPersistQuestAllocations(s);
  const res = applyClaimQuest(s, id);
  assert.equal(q.status, 'claimed');
  const xpAfter = s.xpEvents.reduce((n, e) => n + e.value, 0);
  assert.equal(xpAfter - xpBefore, q.reward.totalAnnouncedXp, 'XP gagné = récompense annoncée (natif + bonus)');
  assert.ok(s.cosmeticsInventory.unlockedCosmeticIds.includes('artifact-shadow-claymore'));
  const credits = s.auraLedger.filter(e => e.type === 'quest_reward' && e.sourceId === id);
  assert.equal(credits.length, 1);
  assert.equal(credits[0].amount, 100);
  assert.equal(getAuraBalanceFromLedger(s.auraLedger), s.cosmeticsInventory.auraShards);
  assert.ok(res);

  assert.throws(() => applyClaimQuest(s, id), /QUEST_ALREADY_CLAIMED|claimed/i, 'une seule réclamation');
  runQuestCycle(s, new Date().toISOString(), TZ);
  assert.equal(s.quests.filter(x => x.id === id).length + s.archivedQuests.filter(x => x.id === id).length, 1, 'jamais reproposée');
  assert.equal(validateStorageInvariants(s).isValid, true, validateStorageInvariants(s).errors.join(' ; '));
});

// ------------------------------------------------------------------
// 6. Affichage
// ------------------------------------------------------------------

test('P1-08f #9 Tableau des quêtes : groupe Légendaires, libellé, objets nommés, hors principales', () => {
  const s = withRank(emptyStorage(), 'B');
  runQuestCycle(s, NOW, TZ);
  const model = buildQuestBoardModel(s, NOW);
  assert.deepEqual(model.legendaryProposals.map(c => c.legendaryTier).sort(), ['B', 'C']);
  assert.equal(model.mainProposals.filter(c => c.legendaryTier).length, 0);
  const b = model.legendaryProposals.find(c => c.legendaryTier === 'B');
  assert.equal(b.typeLabel, 'Légendaire');
  assert.deepEqual(b.cosmeticNames, ['Aura du Monarque']);
  assert.equal(b.canAccept, true);
});
