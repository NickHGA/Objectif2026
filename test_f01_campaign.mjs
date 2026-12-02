/**
 * Mission F-01 (2026-12-02) — Campagne de validation finale, volet automatisé.
 * Aucune fonctionnalité ajoutée : ce runner observe l'application par ses vrais chemins
 * (transactions executeStorageMutation, localStorage, Web Locks simulés, horloge simulée).
 *
 * 1. Scénario joueur complet : stockage vierge, 40 jours simulés (fuseau Europe/Paris, passage à
 *    l'heure d'été le 2026-03-29 inclus) ; invariants vérifiés après chaque écriture.
 * 2. Migrations : dumps V1, V2, V3 reconstitués -> version courante, compteurs identiques.
 * 3. Cas limites : quota plein, deux onglets, horloge reculée, DST, décochage après réclamation,
 *    catalogue modifié.
 *
 * Le fuseau est fixé avant tout calcul de date : les jours locaux et minuits testés sont ceux
 * d'un joueur en France métropolitaine, quel que soit le fuseau de la machine.
 */
process.env.TZ = 'Europe/Paris';

import { createServer } from 'vite';
import test, { after } from 'node:test';
import assert from 'node:assert/strict';

const viteServer = await createServer({
  server: { middlewareMode: true },
  optimizeDeps: { noDiscovery: true },
  logLevel: 'error'
});

const load = p => viteServer.ssrLoadModule(p);
const tx = await load('./src/app/storage/storageTransaction.ts');
const migration = await load('./src/app/storage/migration.ts');
const generator = await load('./src/app/utils/questGenerator.ts');
const lifecycle = await load('./src/app/utils/questLifecycle.ts');
const engine = await load('./src/app/utils/questContributionEngine.ts');
const claim = await load('./src/app/utils/questClaimEngine.ts');
const fallback = await load('./src/app/utils/allocationFallback.ts');
const validation = await load('./src/app/utils/questValidation.ts');
const ledger = await load('./src/app/utils/auraLedger.ts');
const cosmeticInv = await load('./src/app/utils/cosmeticInvariants.ts');
const shop = await load('./src/app/utils/cosmeticShop.ts');
const shopModel = await load('./src/app/utils/shopModel.ts');
const assets = await load('./src/app/config/assets.ts');
const badges = await load('./src/app/utils/badgeUtils.ts');
const dates = await load('./src/app/utils/dateUtils.ts');
const calendar = await load('./src/app/utils/questCalendar.ts');

const { STORAGE_KEY, executeStorageMutation, recoverOrGetInitialStorage, getLastLoadReport, parseCrossTabStorage } = tx;
const { migrateV1ToV2, migrateV2ToV3, createInitialStorageV2 } = migration;
const { runQuestCycle, nextLocalMidnightUtc } = generator;
const { acceptQuestTransaction, declineQuestTransaction } = lifecycle;
const { applyCompleteHabit, applyUncompleteHabit, applyCompleteTask, applyAdvanceProject, applySaveJournalEntry } = engine;
const { claimQuestTransaction } = claim;
const { tryPersistQuestAllocations } = fallback;
const { validateStorageInvariants } = validation;
const { validateAuraLedger, getAuraBalanceFromLedger } = ledger;
const { validateCosmeticsInventory } = cosmeticInv;
const { purchaseCosmeticTransaction, equipCosmeticTransaction, getPlayerRank, getShopItemState } = shop;
const { buildEquippedProfileView } = shopModel;
const { COSMETIC_CATALOG, getCosmeticPrice } = assets;
const { awardBadges } = badges;
const { toLocalDateKey } = dates;
const { ARCHIVE_DELAY_MS } = calendar;

const TZ = 'Europe/Paris';

// ------------------------------------------------------------------
// Horloge simulée : new Date() sans argument et Date.now() lisent l'heure simulée.
// ------------------------------------------------------------------
const RealDate = Date;
let simulatedNow = null;
class SimDate extends RealDate {
  constructor(...args) {
    if (args.length === 0 && simulatedNow !== null) super(simulatedNow);
    else super(...args);
  }
  static now() { return simulatedNow !== null ? simulatedNow : RealDate.now(); }
}
globalThis.Date = SimDate;
const setClock = iso => { simulatedNow = RealDate.parse(iso); };
const nowIso = () => new Date().toISOString();
/** Instant UTC d'une heure locale Europe/Paris (le décalage du jour est résolu par le fuseau). */
const localAt = (dateKey, hh = 8, mm = 0) => {
  const [y, m, d] = dateKey.split('-').map(Number);
  return new RealDate(y, m - 1, d, hh, mm, 0, 0).toISOString();
};

// ------------------------------------------------------------------
// Navigateur simulé : localStorage (quota pilotable) partagé par les onglets, Web Locks.
// ------------------------------------------------------------------
const store = new Map();
let quotaFull = false;
globalThis.window = globalThis;
globalThis.localStorage = {
  get length() { return store.size; },
  key(i) { return Array.from(store.keys())[i] ?? null; },
  getItem(k) { return store.has(k) ? store.get(k) : null; },
  setItem(k, v) {
    if (quotaFull) {
      const e = new Error("Failed to execute 'setItem' on 'Storage': quota exceeded");
      e.name = 'QuotaExceededError';
      throw e;
    }
    store.set(k, String(v));
  },
  removeItem(k) { store.delete(k); },
  clear() { store.clear(); }
};
let lockTail = Promise.resolve();
Object.defineProperty(globalThis, 'navigator', {
  value: { locks: { request(_n, cb) { const run = lockTail.then(() => cb()); lockTail = run.catch(() => {}); return run; } } },
  configurable: true
});
const realConsoleError = console.error;
const realConsoleWarn = console.warn;
const consoleLog = [];
console.error = (...a) => consoleLog.push(['error', a.map(String).join(' ')]);
console.warn = (...a) => consoleLog.push(['warn', a.map(String).join(' ')]);

after(async () => {
  globalThis.Date = RealDate;
  console.error = realConsoleError;
  console.warn = realConsoleWarn;
  await viteServer.close();
});

const disk = () => JSON.parse(store.get(STORAGE_KEY));
const resetBrowser = () => { store.clear(); quotaFull = false; consoleLog.length = 0; };

// ------------------------------------------------------------------
// Vérifications communes, appelées après chaque écriture.
// ------------------------------------------------------------------
function assertHealthy(s, where) {
  const inv = validateStorageInvariants(s);
  assert.ok(inv.isValid, `${where} : invariants violés : ${inv.errors.join(' ; ')}`);
  assert.deepEqual(validateAuraLedger(s), [], `${where} : registre ÉA incohérent`);
  assert.deepEqual(validateCosmeticsInventory(s), [], `${where} : inventaire incohérent`);
  const balance = s.cosmeticsInventory?.auraShards ?? 0;
  assert.equal(balance, getAuraBalanceFromLedger(s.auraLedger), `${where} : solde ≠ somme du registre`);
  assert.ok(balance >= 0, `${where} : solde ÉA négatif`);
}

/** Les XPEvents ne sont jamais supprimés ni modifiés (règle permanente). */
function makeXpWatcher() {
  const seen = new Map();
  return (s, where) => {
    const now = new Map(s.xpEvents.map(e => [e.id, JSON.stringify(e)]));
    for (const [id, json] of seen) {
      assert.equal(now.get(id), json, `${where} : XPEvent ${id} supprimé ou modifié`);
    }
    for (const [id, json] of now) seen.set(id, json);
  };
}

// ------------------------------------------------------------------
// Actions du joueur, reproduites depuis les gestionnaires de App.tsx (mêmes fonctions, même ordre).
// ------------------------------------------------------------------
const noop = () => {};
const allocationErrors = [];
async function mutate(fn) {
  const res = await executeStorageMutation(fresh => ({ next: fn(fresh), result: undefined }), noop);
  assert.ok(res.success, `mutation refusée : ${res.error}`);
}
const withAllocations = (s, label) => {
  const attempt = tryPersistQuestAllocations(s);
  if (attempt.error) allocationErrors.push(`${label}: ${attempt.error}`);
  return attempt.storage;
};
const withBadges = (s, today) => awardBadges(s, today, nowIso()).updatedStorage;
const today = () => toLocalDateKey(new Date());

const player = {
  addHabit: (id, name, domain) => mutate(s => withBadges({
    ...s, habits: [...s.habits, { id, name, domain, frequency: 'daily', objective: 1, unit: 'fois', color: '#fff', linkedGoalIds: [] }]
  }, today())),
  addTask: (id, name, domain) => mutate(s => ({ ...s, tasks: [{ id, name, domain, completed: false, deadline: today() }, ...s.tasks] })),
  addProject: (id, name) => mutate(s => ({
    ...s,
    projects: [{ id, name, description: '', domain: 'tech', status: 'active', technologies: [], objectives: [], tasks: [], progression: 0, startDate: today(), createdAt: nowIso() }, ...s.projects]
  })),
  completeHabit: id => mutate(s => withBadges(withAllocations(applyCompleteHabit(s, id, today()).updatedStorage, 'habit'), today())),
  uncompleteHabit: id => mutate(s => applyUncompleteHabit(s, id, today()).updatedStorage),
  completeTask: id => mutate(s => withBadges(withAllocations(applyCompleteTask(s, id).updatedStorage, 'task'), today())),
  advanceProject: (id, value) => mutate(s => withAllocations(applyAdvanceProject(s, id, value).updatedStorage, 'project')),
  journal: () => mutate(s => withBadges(withAllocations(applySaveJournalEntry(s, { date: today(), mood: 'good', reflection: 'jour' }).updatedStorage, 'journal'), today())),
  /** Chargement de l'app puis cycle calendaire, comme useQuestCalendar (lecture disque + transaction). */
  openApp: async () => {
    recoverOrGetInitialStorage();
    await mutate(s => { runQuestCycle(s, nowIso(), TZ); return s; });
  },
  accept: async id => { const r = await acceptQuestTransaction(id, noop); assert.ok(r.success, `acceptation refusée : ${r.error}`); },
  decline: async id => { const r = await declineQuestTransaction(id, noop); assert.ok(r.success, `refus refusé : ${r.error}`); },
  claim: async id => { const r = await claimQuestTransaction(id, noop); assert.ok(r.success, `réclamation refusée : ${r.error}`); return r; },
  buy: async id => { const r = await purchaseCosmeticTransaction(id, noop); assert.ok(r.success, `achat refusé : ${r.error}`); },
  equip: async id => { const r = await equipCosmeticTransaction(id, noop); assert.ok(r.success, `équipement refusé : ${r.error}`); },
};

// ==================================================================
// 1. SCÉNARIO JOUEUR COMPLET (40 jours)
// ==================================================================

test('F-01 #1 Scénario joueur complet sur 40 jours simulés, invariants vérifiés après chaque écriture', async () => {
  resetBrowser();
  const START = '2026-03-16'; // lundi ; le 2026-03-29 (jour 14) ne dure que 23 h
  const DAYS = 40;
  const watchXp = makeXpWatcher();
  const journalLog = []; // relevé du scénario, lu en cas d'échec
  const seen = { accepted: new Set(), declined: new Set(), unanswered: new Map(), claimed: new Set(), rolledOver: new Set(), purchased: [], equipped: [] };
  let checks = 0;
  const check = where => { const s = disk(); assertHealthy(s, where); watchXp(s, where); checks++; return s; };

  // Premier lancement réel : aucun stockage -> stockage initial vide (P2-05 point 8)
  setClock(localAt(START, 7, 30));
  recoverOrGetInitialStorage();
  assert.equal(getLastLoadReport().status, 'initialized');
  const blank = check('J0 stockage vierge');
  for (const key of ['habits', 'tasks', 'projects', 'goals', 'xpEvents', 'badges', 'quests']) assert.deepEqual(blank[key], [], `${key} non vide au premier lancement`);

  await player.addHabit('h-sport', 'Sport', 'sport');
  await player.addHabit('h-code', 'Code', 'tech');
  await player.addHabit('h-lecture', 'Lecture', 'university');
  await player.addProject('p-aura', 'Projet AURA');
  check('J0 création');

  let taskSeq = 0;
  let progression = 0;
  const skipActionsOn = new Set([4, 20]); // jours où le joueur accepte puis ne fait rien (report)
  const leaveUnansweredOn = new Set([2, 9, 25]); // propositions laissées sans réponse (expiration)

  for (let day = 0; day < DAYS; day++) {
    const dateKey = dates.addDaysToDateKey(START, day);
    setClock(localAt(dateKey, 8));
    assert.equal(today(), dateKey, `jour local attendu ${dateKey}`);

    // Deux nouvelles tâches par jour : le joueur alimente sa liste
    for (let k = 0; k < 2; k++) { taskSeq++; await player.addTask(`t-${taskSeq}`, `Tâche ${taskSeq}`, k ? 'english' : 'tech'); }

    const before = disk();
    await player.openApp();
    let s = check(`J${day} cycle`);

    // Report : une quotidienne acceptée et inachevée la veille garde id, progression, critères
    for (const q of before.quests.filter(q => q.type === 'daily' && q.status === 'active')) {
      const after = s.quests.find(x => x.id === q.id);
      assert.ok(after, `J${day} quotidienne ${q.id} disparue au report`);
      assert.equal(after.status, 'active');
      assert.equal(after.rolloverCount, (q.rolloverCount || 0) + 1, `J${day} report non compté`);
      assert.deepEqual(after.criteria.map(c => c.targetCount), q.criteria.map(c => c.targetCount));
      assert.deepEqual(after.reward, q.reward);
      assert.equal(s.quests.filter(x => x.id === q.id).length, 1, 'quotidienne dupliquée');
      seen.rolledOver.add(q.id);
    }
    // Expiration : une proposition quotidienne laissée sans réponse expire à minuit local
    for (const [id, onDay] of seen.unanswered) {
      if (onDay !== day - 1) continue;
      const q = s.quests.find(x => x.id === id) || s.archivedQuests.find(x => x.id === id);
      assert.equal(q?.status, 'expired', `J${day} proposition ${id} non expirée`);
    }
    // Archivage à J+30 : aucune quête close de plus de 30 j ne reste dans quests ; rien n'est perdu
    for (const q of s.quests) {
      const closedAt = q.claimedAtUtc || q.expiredAtUtc || q.declinedAtUtc;
      if (closedAt) assert.ok(RealDate.parse(nowIso()) - RealDate.parse(closedAt) < ARCHIVE_DELAY_MS + 24 * 3600e3, `J${day} quête ${q.id} non archivée`);
    }
    for (const id of seen.claimed) {
      assert.ok(s.quests.some(q => q.id === id) || s.archivedQuests.some(q => q.id === id), `quête réclamée ${id} perdue`);
    }

    // Réponse aux propositions
    const proposals = s.quests.filter(q => q.status === 'proposed' && !(q.legendaryTier && q.deferredUntilLocalDate > dateKey));
    let dailyIndex = 0;
    for (const q of proposals) {
      if (q.legendaryTier) {
        if (!(q.deferrals || []).length) { await player.decline(q.id); journalLog.push(`J${day} légendaire ${q.id} reportée`); }
        else { await player.accept(q.id); seen.accepted.add(q.id); }
        continue;
      }
      if (q.type === 'main') {
        try { await player.accept(q.id); seen.accepted.add(q.id); } catch { /* limite A4 : laissée proposée */ }
        continue;
      }
      if (leaveUnansweredOn.has(day) && dailyIndex === 1) { seen.unanswered.set(q.id, day); dailyIndex++; continue; }
      if (dailyIndex === 1 && day % 3 === 0) { await player.decline(q.id); seen.declined.add(q.id); dailyIndex++; continue; }
      await player.accept(q.id); seen.accepted.add(q.id);
      dailyIndex++;
    }
    s = check(`J${day} réponses`);

    // Une quête refusée n'est jamais acceptée ensuite et ne rapporte rien
    for (const id of seen.declined) {
      const q = s.quests.find(x => x.id === id) || s.archivedQuests.find(x => x.id === id);
      assert.equal(q.status, 'declined');
      assert.ok(!s.xpEvents.some(e => e.relatedEntityId === id), 'XP versé pour une quête refusée');
      assert.ok(!(s.auraLedger || []).some(e => e.sourceId === id), 'ÉA versés pour une quête refusée');
    }

    if (!skipActionsOn.has(day)) {
      for (const h of ['h-sport', 'h-code', 'h-lecture']) await player.completeHabit(h);
      const open = disk().tasks.filter(t => !t.completed).slice(0, 3);
      for (const t of open) await player.completeTask(t.id);
      if (progression < 100) { progression = Math.min(100, progression + 4); await player.advanceProject('p-aura', progression); }
      await player.journal();
      check(`J${day} actions`);
    } else {
      journalLog.push(`J${day} aucune action`);
    }

    // Réclamation de tout ce qui est prêt
    for (const q of disk().quests.filter(q => q.status === 'ready_to_claim')) {
      const xpBefore = disk().xpEvents.reduce((n, e) => n + e.value, 0);
      await player.claim(q.id);
      const after = disk();
      const sealed = after.quests.find(x => x.id === q.id);
      assert.equal(sealed.status, 'claimed');
      const bonus = after.xpEvents.filter(e => e.type === 'quest_bonus' && e.relatedEntityId === q.id).reduce((n, e) => n + e.value, 0);
      assert.equal(after.xpEvents.reduce((n, e) => n + e.value, 0), xpBefore + bonus, 'réclamation : XP hors bonus');
      assert.equal((after.auraLedger || []).filter(e => e.type === 'quest_reward' && e.sourceId === q.id).length, q.reward.auraShards > 0 ? 1 : 0,
        'récompense ÉA versée plusieurs fois');
      seen.claimed.add(q.id);
      check(`J${day} réclamation ${q.id}`);
    }
    // Double réclamation refusée
    const anyClaimed = disk().quests.find(q => q.status === 'claimed');
    if (anyClaimed) {
      const r = await claimQuestTransaction(anyClaimed.id, noop);
      assert.equal(r.success, false, 'double réclamation acceptée');
      assert.match(r.error, /QUEST_ALREADY_CLAIMED/);
    }

    // Boutique : le joueur achète l'objet achetable le moins cher et l'équipe
    s = disk();
    const affordable = Object.values(COSMETIC_CATALOG)
      .map(item => ({ item, state: getShopItemState(s, item) }))
      .filter(x => x.state.status === 'purchasable')
      .sort((a, b) => getCosmeticPrice(a.item) - getCosmeticPrice(b.item) || a.item.id.localeCompare(b.item.id));
    if (affordable.length > 0) {
      const { item } = affordable[0];
      const balanceBefore = s.cosmeticsInventory.auraShards;
      await player.buy(item.id);
      await player.equip(item.id);
      const after = check(`J${day} achat ${item.id}`);
      assert.equal(after.cosmeticsInventory.auraShards, balanceBefore - getCosmeticPrice(item));
      assert.equal(after.cosmeticsInventory.equipped[item.slot], item.id);
      seen.purchased.push(item.id);
      seen.equipped.push(item.id);
    }
    // Objet légendaire obtenu par quête : équipé
    for (const id of disk().cosmeticsInventory.unlockedCosmeticIds) {
      if (COSMETIC_CATALOG[id]?.rarity === 'legendary' && !seen.equipped.includes(id)) {
        await player.equip(id); seen.equipped.push(id); check(`J${day} équipement légendaire`);
      }
    }
  }

  // Un dernier chargement, 31 jours après la fin : tout ce qui est clos est archivé, rien n'est perdu
  setClock(localAt(dates.addDaysToDateKey(START, DAYS + 31), 8));
  await player.openApp();
  const end = check('fin + 31 j');
  for (const id of seen.claimed) {
    assert.ok(end.archivedQuests.some(q => q.id === id && q.status === 'claimed'), `réclamée ${id} non archivée à J+30`);
  }
  assert.ok(!end.quests.some(q => ['claimed', 'expired', 'declined'].includes(q.status)), 'quête close restée hors archive');

  // Couverture du scénario : chaque étape demandée par F-01 a réellement eu lieu
  const all = [...end.quests, ...end.archivedQuests];
  const summary = {
    jours: DAYS, verifications: checks, acceptees: seen.accepted.size, refusees: seen.declined.size,
    reportees: seen.rolledOver.size, expirees: all.filter(q => q.status === 'expired').length,
    reclamees: seen.claimed.size, principalesReclamees: all.filter(q => q.type === 'main' && !q.legendaryTier && q.status === 'claimed').length,
    legendairesReclamees: all.filter(q => q.legendaryTier && q.status === 'claimed').map(q => q.legendaryTier),
    achats: seen.purchased, equipes: Object.values(end.cosmeticsInventory.equipped),
    solde: end.cosmeticsInventory.auraShards, xp: end.xpEvents.reduce((n, e) => n + e.value, 0),
    rang: getPlayerRank(end), badges: end.badges.map(b => b.type), niveauQuetes: end.questDifficulty?.level, echecsAllocation: allocationErrors.length,
  };
  console.log('[F-01 #1]', JSON.stringify(summary));
  console.log('[F-01 #1 relevé]', journalLog.join(' | '));
  assert.ok(summary.acceptees > 0 && summary.refusees > 0 && summary.reportees > 0 && summary.expirees > 0, 'cycle de vie incomplet');
  assert.ok(summary.reclamees > 0 && summary.principalesReclamees > 0, 'aucune quête principale réclamée');
  assert.ok((end.auraLedger || []).some(e => e.type === 'quest_reward'), 'aucun ÉA gagné');
  assert.ok(summary.achats.length > 0, 'aucun achat');
  // ÉA gagnés = somme des récompenses des quêtes réclamées, chacune une fois ; dépenses = prix des achats
  const claimedQuests = all.filter(q => q.status === 'claimed');
  const earned = end.auraLedger.filter(e => e.type === 'quest_reward').reduce((n, e) => n + e.amount, 0);
  assert.equal(earned, claimedQuests.reduce((n, q) => n + (q.reward.auraShards || 0), 0), 'ÉA gagnés ≠ récompenses réclamées');
  const spent = -end.auraLedger.filter(e => e.type === 'shop_purchase').reduce((n, e) => n + e.amount, 0);
  assert.equal(spent, summary.achats.reduce((n, id) => n + getCosmeticPrice(COSMETIC_CATALOG[id]), 0));
  assert.equal(end.cosmeticsInventory.auraShards, earned - spent);
  // Badges obtenus en jouant (P2-04)
  assert.ok(end.badges.length >= 1, 'aucun badge obtenu en 40 jours');
  assert.ok(summary.equipes.length > 0, 'aucun objet équipé');
  assert.deepEqual(allocationErrors, [], 'allocations en échec pendant le scénario (R9)');
  // Seules erreurs attendues : les doubles réclamations tentées volontairement ci-dessus
  const unexpected = consoleLog.filter(([lvl, msg]) => lvl === 'error' && !/QUEST_ALREADY_CLAIMED/.test(msg));
  assert.deepEqual(unexpected, [], 'erreurs console inattendues');
});

// ==================================================================
// 2. MIGRATIONS V1, V2, V3 -> VERSION COURANTE
// ==================================================================

function counters(s) {
  return {
    habits: s.habits.length,
    habitLogs: s.habitLogs.length,
    completedLogs: s.habitLogs.filter(l => l.completed).length,
    tasks: (s.tasks || []).length,
    projects: (s.projects || []).length,
    sessions: (s.sessions || []).length,
    journal: s.journalEntries.length,
    goals: s.goals.length,
    badges: s.badges.length,
    xpEvents: s.xpEvents.length,
    xpTotal: s.xpEvents.reduce((n, e) => n + (e.value || 0), 0),
  };
}

/** Dump V1 reconstitué d'après le format lu par migrateV1ToV2 (clé 'objectif2026'). */
function v1Dump() {
  const activities = [
    { id: 'a-sport', name: 'Sport', category: 'sport', value: 30, unit: 'min', color: '#f00' },
    { id: 'a-etudes', name: 'Révisions', category: 'etudes' },
    { id: 'a-projet', name: 'Projet perso', category: 'projet' },
    { id: 'a-sante', name: 'Méditation', category: 'sante' },
  ];
  const logs = [];
  for (let d = 1; d <= 20; d++) {
    const date = `2026-01-${String(d).padStart(2, '0')}`;
    for (const a of activities) {
      logs.push({ id: `l-${a.id}-${d}`, activityId: a.id, date, completed: (d + a.id.length) % 3 !== 0, completedAt: `${date}T18:00:00.000Z` });
    }
  }
  return {
    activities,
    logs,
    notes: [{ id: 'n1', date: '2026-01-02', mood: 'great', note: 'Bon départ' }, { id: 'n2', date: '2026-01-10', note: 'Fatigue' }],
    badges: [{ id: 'b-v1', type: 'first_step', earnedAt: '2026-01-01T10:00:00.000Z' }],
    goals: [{ id: 'g1', type: 'weekly', targetRate: 70, startDate: '2026-01-05', endDate: '2026-01-11' }],
    settings: { theme: 'dark-default', notifications: true, notificationTime: '20:00' },
  };
}

test('F-01 #2a Migration V1 -> V3 au chargement : compteurs avant/après identiques, données utilisables', async () => {
  resetBrowser();
  setClock('2026-02-01T09:00:00.000Z');
  const v1 = v1Dump();
  store.set('objectif2026', JSON.stringify(v1));
  const expectedV2 = migrateV1ToV2(JSON.parse(JSON.stringify(v1)));

  const loaded = recoverOrGetInitialStorage();
  assert.equal(getLastLoadReport().status, 'initialized');
  assert.equal(loaded.version, 3);
  const s = disk();
  assertHealthy(s, 'V1 migrée');
  // Compteurs : V1 brut -> V3
  assert.equal(s.habits.length, v1.activities.length);
  assert.equal(s.habitLogs.length, v1.logs.length);
  assert.equal(s.journalEntries.length, v1.notes.length);
  assert.equal(s.badges.length, v1.badges.length);
  assert.equal(s.goals.length, v1.goals.length);
  assert.equal(s.xpEvents.length, v1.logs.filter(l => l.completed).length);
  assert.deepEqual(counters(s), counters(expectedV2));
  assert.equal(store.get('objectif2026'), JSON.stringify(v1), 'dump V1 modifié');
  assert.ok(store.has(tx.STORAGE_BACKUP_KEY), 'aucune sauvegarde après migration');

  // Utilisable : cycle de quêtes puis une action
  await player.openApp();
  await player.completeHabit('a-sport');
  assertHealthy(disk(), 'V1 après action');
  assert.equal(counters(disk()).xpEvents, s.xpEvents.length + 1);
});

test('F-01 #2b Migration V2 -> V3 au chargement : compteurs avant/après identiques, sauvegarde V2 conservée', async () => {
  resetBrowser();
  setClock('2026-02-01T09:00:00.000Z');
  const v2 = migrateV1ToV2(v1Dump());
  v2.tasks = [
    { id: 't1', name: 'Rendre le rapport', domain: 'university', completed: true, completedAt: '2026-01-15T10:00:00.000Z' },
    { id: 't2', name: 'Préparer oral', domain: 'english', completed: false, deadline: '2026-02-03' },
  ];
  v2.xpEvents.push({ id: 'xp-t1', type: 'task_completion', value: 25, timestamp: '2026-01-15T10:00:00.000Z', relatedEntityId: 't1', relatedEntityType: 'task' });
  v2.projects = [{ id: 'p1', name: 'Site', description: '', domain: 'tech', status: 'active', technologies: [], objectives: [], tasks: [], progression: 40, startDate: '2026-01-01', createdAt: '2026-01-01T00:00:00.000Z' }];
  v2.sessions = [{ id: 's1', domain: 'tech', startTime: '2026-01-20T08:00:00.000Z', endTime: '2026-01-20T08:25:00.000Z', duration: 25 }];
  const raw = JSON.stringify(v2);
  store.set(STORAGE_KEY, raw);

  recoverOrGetInitialStorage();
  assert.equal(getLastLoadReport().status, 'migrated');
  const s = disk();
  assert.equal(s.version, 3);
  assertHealthy(s, 'V2 migrée');
  assert.deepEqual(counters(s), counters(v2));
  assert.deepEqual(s.xpEvents, v2.xpEvents, 'XPEvents modifiés par la migration');

  await player.openApp();
  await player.completeTask('t2');
  await player.advanceProject('p1', 45);
  assertHealthy(disk(), 'V2 après actions');
  assert.equal(counters(disk()).xpTotal, counters(v2).xpTotal + 25);
});

test('F-01 #2c Stockage V3 antérieur (sans registre ÉA ni difficulté) -> courant : compteurs identiques, solde ouvert', async () => {
  resetBrowser();
  setClock('2026-02-01T09:00:00.000Z');
  const v3 = migrateV2ToV3(migrateV1ToV2(v1Dump()), '2026-01-21T00:00:00.000Z');
  delete v3.auraLedger; // forme des stockages V3 d'avant P1-07
  v3.cosmeticsInventory.auraShards = 55; // ÉA gagnés avant l'existence du registre
  store.set(STORAGE_KEY, JSON.stringify(v3));

  const loaded = recoverOrGetInitialStorage();
  assert.equal(getLastLoadReport().status, 'ok');
  assert.deepEqual(counters(loaded), counters(v3));
  assert.equal(loaded.cosmeticsInventory.auraShards, 55);
  assert.equal(getAuraBalanceFromLedger(loaded.auraLedger), 55, 'écriture d\'ouverture absente');

  await player.openApp(); // première écriture : registre et difficulté persistés
  const s = disk();
  assertHealthy(s, 'V3 antérieur');
  assert.deepEqual(counters(s), counters(v3));
  assert.equal(s.cosmeticsInventory.auraShards, 55);
  assert.ok(s.questDifficulty, 'difficulté non initialisée');
});

// ==================================================================
// 3. CAS LIMITES
// ==================================================================

async function freshPlayer(dateKey = '2026-04-06') {
  resetBrowser();
  setClock(localAt(dateKey, 8));
  store.set(STORAGE_KEY, JSON.stringify(migrateV2ToV3(createInitialStorageV2(), nowIso())));
  await player.addHabit('h1', 'Sport', 'sport');
  await player.addHabit('h2', 'Code', 'tech');
  await player.addTask('t1', 'Tâche 1', 'tech');
  await player.addTask('t2', 'Tâche 2', 'english');
}

test('F-01 #3a Quota plein : action refusée et signalée, disque et données intacts, reprise après libération', async () => {
  await freshPlayer();
  await player.completeHabit('h1');
  const before = store.get(STORAGE_KEY);
  quotaFull = true;
  let reactUpdated = false;
  const res = await executeStorageMutation(s => ({ next: applyCompleteHabit(s, 'h2', today()).updatedStorage, result: 1 }), () => { reactUpdated = true; });
  assert.equal(res.success, false);
  assert.match(res.error, /quota/i);
  assert.equal(reactUpdated, false, 'état React mis à jour malgré l\'échec disque');
  assert.equal(store.get(STORAGE_KEY), before, 'disque modifié par une écriture refusée');
  // Rechargement pendant que le quota est plein : les données restent lisibles
  const loaded = recoverOrGetInitialStorage();
  assert.equal(loaded.habitLogs.filter(l => l.completed).length, 1);
  quotaFull = false;
  await player.completeHabit('h2');
  assertHealthy(disk(), 'après quota');
  assert.equal(disk().habitLogs.filter(l => l.completed).length, 2);
});

test('F-01 #3b Deux onglets : écritures concurrentes sérialisées, aucune perdue ; valeur d\'un autre onglet validée', async () => {
  await freshPlayer();
  // Deux onglets partagent le localStorage et le verrou ; chacun relit le disque dans sa transaction
  await Promise.all([player.completeHabit('h1'), player.completeTask('t1'), player.completeHabit('h2'), player.completeTask('t2')]);
  const s = disk();
  assertHealthy(s, 'deux onglets');
  assert.equal(s.habitLogs.filter(l => l.completed).length, 2);
  assert.equal(s.tasks.filter(t => t.completed).length, 2);
  assert.equal(s.xpEvents.length, 4, 'une écriture concurrente a été perdue ou doublée');
  // Même action lancée simultanément dans les deux onglets : une seule récompense
  await player.uncompleteHabit('h1');
  await Promise.all([player.completeHabit('h1'), player.completeHabit('h1')]);
  assert.equal(disk().xpEvents.length, 4, 'double crédit entre onglets');
  // Événement storage reçu d'un autre onglet
  assert.ok(parseCrossTabStorage(store.get(STORAGE_KEY)));
  assert.equal(parseCrossTabStorage('{pas du json'), null);
  const broken = disk(); broken.cosmeticsInventory.equipped = { title: 'title-awakened' }; // non possédé
  assert.equal(parseCrossTabStorage(JSON.stringify(broken)), null, 'valeur invalide d\'un autre onglet acceptée');
});

test('F-01 #3c Horloge reculée : aucun doublon, aucune quête ressuscitée, reprise normale ensuite', async () => {
  await freshPlayer('2026-04-07');
  await player.openApp();
  const daily = disk().quests.filter(q => q.type === 'daily');
  assert.ok(daily.length > 0);
  await player.accept(daily[0].id);
  setClock(localAt('2026-04-08', 8));
  await player.openApp();
  const afterForward = disk();
  const expiredIds = afterForward.quests.filter(q => q.status === 'expired').map(q => q.id);

  // L'horloge recule de deux jours (fuseau changé, réglage manuel…)
  setClock(localAt('2026-04-06', 8));
  await player.openApp();
  const back = disk();
  assertHealthy(back, 'horloge reculée');
  const ids = back.quests.map(q => q.id);
  assert.equal(new Set(ids).size, ids.length, 'quête dupliquée après recul');
  for (const id of expiredIds) assert.equal(back.quests.find(q => q.id === id).status, 'expired', 'quête expirée ressuscitée');
  const accepted = back.quests.find(q => q.id === daily[0].id);
  assert.equal(accepted.rolloverCount, afterForward.quests.find(q => q.id === daily[0].id).rolloverCount, 'report annulé ou recompté');
  // Action dans le passé apparent puis retour à l'heure juste
  await player.completeHabit('h1');
  setClock(localAt('2026-04-09', 8));
  await player.openApp();
  await player.completeHabit('h1');
  assertHealthy(disk(), 'retour à l\'heure');
  const ids2 = disk().quests.map(q => q.id);
  assert.equal(new Set(ids2).size, ids2.length);
});

test('F-01 #3d DST : minuit local exact aux deux changements d\'heure, report et expiration le bon jour', async () => {
  // Printemps : 2026-03-29 dure 23 h ; automne : 2026-10-25 dure 25 h
  assert.equal(nextLocalMidnightUtc('2026-03-28T10:00:00.000Z', TZ), '2026-03-28T23:00:00.000Z');
  assert.equal(nextLocalMidnightUtc('2026-03-29T10:00:00.000Z', TZ), '2026-03-29T22:00:00.000Z');
  assert.equal(nextLocalMidnightUtc('2026-10-24T10:00:00.000Z', TZ), '2026-10-24T22:00:00.000Z');
  assert.equal(nextLocalMidnightUtc('2026-10-25T10:00:00.000Z', TZ), '2026-10-25T23:00:00.000Z');

  for (const [day, next] of [['2026-03-28', '2026-03-29'], ['2026-03-29', '2026-03-30'], ['2026-10-24', '2026-10-25'], ['2026-10-25', '2026-10-26']]) {
    await freshPlayer(day);
    setClock(localAt(day, 22, 30));
    await player.openApp();
    const daily = disk().quests.filter(q => q.type === 'daily' && q.status === 'proposed');
    assert.ok(daily.length >= 2, `${day} : propositions absentes`);
    await player.accept(daily[0].id);
    // 23:59 local : encore le même jour, rien ne bouge
    setClock(localAt(day, 23, 59));
    await player.openApp();
    assert.equal(disk().quests.find(q => q.id === daily[1].id).status, 'proposed', `${day} : expiration avant minuit local`);
    // 00:01 local le lendemain : report et expiration
    setClock(localAt(next, 0, 1));
    assert.equal(today(), next);
    await player.openApp();
    const s = disk();
    assertHealthy(s, `DST ${day}`);
    assert.equal(s.quests.find(q => q.id === daily[1].id).status, 'expired', `${day} : proposition non expirée à minuit local`);
    const rolled = s.quests.find(q => q.id === daily[0].id);
    assert.equal(rolled.status, 'active');
    assert.equal(rolled.rolloverCount, 1, `${day} : report manquant ou double`);
    // Habitude validée à 00:01 : occurrence du nouveau jour local
    await player.completeHabit('h1');
    assert.equal(disk().habitLogs.find(l => l.habitId === 'h1' && l.completed).date, next);
  }
});

test('F-01 #3e Décochage après réclamation : quête scellée, XP et ÉA inchangés, recochage sans crédit', async () => {
  await freshPlayer();
  await player.openApp();
  // Quête d'habitude ou de tâche (selon ce qu'AURA propose ce jour-là)
  const habitQuest = disk().quests.find(q => q.status === 'proposed' && ['complete_habit', 'complete_task'].includes(q.criteria[0].actionType));
  assert.ok(habitQuest, "aucune quête d'habitude ou de tâche proposée");
  await player.accept(habitQuest.id);
  const isHabit = habitQuest.criteria[0].actionType === 'complete_habit';
  const target = habitQuest.criteria[0].constraints?.targetEntityId;
  const pool = isHabit ? ['h1', 'h2'] : ['t1', 't2'];
  const done = target ? [target] : pool.slice(0, habitQuest.criteria[0].targetCount);
  for (const id of done) await (isHabit ? player.completeHabit(id) : player.completeTask(id));
  assert.equal(disk().quests.find(q => q.id === habitQuest.id).status, 'ready_to_claim');
  await player.claim(habitQuest.id);
  const sealed = disk();
  const sealedQuest = JSON.stringify(sealed.quests.find(q => q.id === habitQuest.id));
  const sealedAlloc = JSON.stringify(sealed.questAllocations.filter(a => a.questId === habitQuest.id));
  const xp = sealed.xpEvents.reduce((n, e) => n + e.value, 0);
  const shards = sealed.cosmeticsInventory.auraShards;

  const id = done[0];
  const toggle = async on => isHabit
    ? (on ? player.completeHabit(id) : player.uncompleteHabit(id))
    : mutate(st => on ? applyCompleteTask(st, id).updatedStorage : engine.applyUncompleteTask(st, id).updatedStorage);
  await toggle(false);
  await toggle(true);
  await toggle(false);
  const s = disk();
  assertHealthy(s, 'décochage après réclamation');
  assert.equal(JSON.stringify(s.quests.find(q => q.id === habitQuest.id)), sealedQuest, 'quête réclamée modifiée');
  assert.equal(JSON.stringify(s.questAllocations.filter(a => a.questId === habitQuest.id)), sealedAlloc, 'allocations modifiées');
  assert.equal(s.xpEvents.reduce((n, e) => n + e.value, 0), xp, 'XP retiré ou recrédité');
  assert.equal(s.cosmeticsInventory.auraShards, shards);
});

test('F-01 #3f Catalogue modifié : objet possédé et équipé retiré du catalogue toléré, boutique utilisable', async () => {
  await freshPlayer();
  // Le joueur possède et porte un objet que la nouvelle version ne connaît plus
  await mutate(s => {
    s.cosmeticsInventory.unlockedCosmeticIds.push('title-retire-v0');
    s.cosmeticsInventory.equipped.title = 'title-retire-v0';
    s.auraLedger.push({ id: ledger.OPENING_ENTRY_ID, type: 'migration_opening', amount: 130, sourceId: 'opening', atUtc: ledger.OPENING_ENTRY_AT_UTC });
    s.auraLedger.push({ id: 'shop:title-retire-v0', type: 'shop_purchase', amount: -30, sourceId: 'title-retire-v0', atUtc: nowIso() });
    s.cosmeticsInventory.auraShards = 100;
    return s;
  });
  recoverOrGetInitialStorage();
  assert.equal(getLastLoadReport().status, 'ok', 'chargement dégradé à cause d\'un objet retiré');
  const view = buildEquippedProfileView(disk());
  assert.equal(view.bySlot.title, undefined, 'objet retiré affiché comme un objet du catalogue');
  // Boutique : achat et équipement d'un autre objet du même emplacement
  const common = Object.values(COSMETIC_CATALOG).find(i => i.slot === 'title' && getShopItemState(disk(), i).status === 'purchasable');
  assert.ok(common, 'aucun titre achetable');
  await player.buy(common.id);
  await player.equip(common.id);
  const s = disk();
  assertHealthy(s, 'catalogue modifié');
  assert.ok(s.cosmeticsInventory.unlockedCosmeticIds.includes('title-retire-v0'), 'objet retiré supprimé de l\'inventaire');
  assert.equal(s.cosmeticsInventory.equipped.title, common.id);
  // Objet inconnu : achat et équipement refusés avec un code explicite
  assert.match((await purchaseCosmeticTransaction('objet-inexistant', noop)).error, /SHOP_UNKNOWN_ITEM/);
  assert.match((await equipCosmeticTransaction('objet-inexistant', noop)).error, /EQUIP_UNKNOWN_ITEM/);
});
