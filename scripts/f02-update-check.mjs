// F-02 étape 5 : mise à jour d'une ancienne installation (main 9819452) vers la nouvelle version, puis
// nouvelle -> nouvelle avec invite, dans Edge, sans contourner le service worker. Données du joueur comparées.
import { writeFileSync } from 'node:fs';
const BASE = 'http://localhost:4300';
const OUT = process.argv[2];
const sleep = ms => new Promise(r => setTimeout(r, ms));

const targets = await (await fetch('http://127.0.0.1:9333/json/list')).json();
const ws = new WebSocket(targets.find(t => t.type === 'page').webSocketDebuggerUrl);
await new Promise(r => ws.addEventListener('open', r));
let id = 0; const pend = new Map(); const logs = [];
ws.addEventListener('message', e => {
  const m = JSON.parse(e.data);
  if (m.id) { pend.get(m.id)?.(m); return; }
  if (m.method === 'Runtime.exceptionThrown') logs.push('EXCEPTION ' + (m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text).slice(0, 200));
  if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') logs.push('console.error ' + m.params.args.map(a => a.value ?? a.description).join(' ').slice(0, 200));
  if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') logs.push('log.error ' + m.params.entry.text + ' ' + (m.params.entry.url || ''));
});
const send = (method, params = {}) => new Promise(r => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async x => { const r = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); return r.result?.result?.value; };
const shot = async name => { const s = await send('Page.captureScreenshot', { format: 'png' }); writeFileSync(`${OUT}/${name}.png`, Buffer.from(s.result.data, 'base64')); };
const serve = async to => console.log(await (await fetch(`${BASE}/__switch?to=${to}`)).text());
const step = (label, value) => console.log(`${label}: ${typeof value === 'string' ? value : JSON.stringify(value)}`);

await send('Runtime.enable'); await send('Log.enable'); await send('Page.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });

const SEED = {
  version: 3, lastMigration: '2026-12-01T08:00:00.000Z', goals: [],
  habits: [{ id: 'h-seed', name: 'Lecture du soir', domain: 'personal', frequency: 'daily', objective: 1, unit: 'fois', color: '#22c55e', linkedGoalIds: [] }],
  habitLogs: [{ id: 'l-seed', habitId: 'h-seed', date: '2026-12-01', completed: true, completedAt: '2026-12-01T20:00:00.000Z' }],
  tasks: [{ id: 't-seed', name: 'Préparer la livraison', domain: 'tech', completed: false }],
  skills: [], learningPath: null, missions: [], missionAttempts: [], sessions: [], projects: [], journalEntries: [],
  xpEvents: [{ id: 'xp-seed', type: 'habit_completion', value: 15, timestamp: '2026-12-01T20:00:00.000Z', relatedEntityId: 'h-seed', relatedEntityType: 'habit', occurrenceKey: 'habit:h-seed:2026-12-01' }],
  badges: [], quests: [], archivedQuests: [], questAllocations: [],
  cosmeticsInventory: { auraShards: 0, unlockedCosmeticIds: [], equipped: {} }, auraLedger: [],
  settings: { theme: 'dark-default', notifications: false, notificationTime: null, showOnboarding: false, playerName: 'Testeur F02' },
  migration: { version: 3, timestamp: '2026-12-01T08:00:00.000Z', goalsMigrated: 0, badgesPreserved: 0, settingsMigrated: true, questsMigrated: 0 },
};
const playerData = `(() => { const s = JSON.parse(localStorage.getItem('objectif2026-v2') || 'null'); if (!s) return null;
  return { habits: s.habits, habitLogs: s.habitLogs, tasks: s.tasks, xp: s.xpEvents.map(e => e.id + ':' + e.value), name: s.settings.playerName }; })()`;
const swState = `(async () => { const regs = await navigator.serviceWorker.getRegistrations();
  return { controller: navigator.serviceWorker.controller?.scriptURL || null, regs: regs.map(r => ({ active: r.active?.state || null, waiting: !!r.waiting, installing: !!r.installing })),
    caches: await caches.keys(), sw: await fetch('/sw.js', { cache: 'no-store' }).then(r => r.ok ? r.text() : 'HTTP ' + r.status).then(t => (t.match(/CACHE(?:_NAME|_VERSION) = '[^']+'/) || [t.slice(0, 40)])[0]) }; })()`;
const rootOk = `document.getElementById('root')?.innerHTML.length > 1000`;
const versionText = `(async () => { const b = [...document.querySelectorAll('button')].find(e => /Paramètres|Réglages/.test(e.textContent));
  if (!b) return 'bouton Paramètres introuvable'; b.click(); await new Promise(r => setTimeout(r, 2500));
  const v = document.querySelector('[data-testid="app-version"]')?.textContent || 'pas de version affichée';
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); return v; })()`;

// ---------- A. Ancienne version (main 9819452), joueur existant ----------
await serve('old');
await send('Page.navigate', { url: BASE + '/' }); await sleep(3000);
await ev(`localStorage.clear(); localStorage.setItem('objectif2026-v2', ${JSON.stringify(JSON.stringify(SEED))}); true`);
await send('Page.reload', {}); await sleep(6000);
const dataA = await ev(playerData);
step('A page rendue', await ev(rootOk));
step('A données joueur', dataA && { habits: dataA.habits.length, tasks: dataA.tasks.length, xp: dataA.xp, name: dataA.name });
step('A service worker', await ev(swState));
await shot('A-ancienne');

// ---------- B. Déploiement de la nouvelle version (même adresse), navigation normale ----------
await serve('new1');
logs.length = 0;
await send('Page.navigate', { url: BASE + '/' }); await sleep(8000);
step('B page rendue', await ev(rootOk));
step('B service worker', await ev(swState));
const dataB = await ev(playerData);
step('B données joueur identiques à A', JSON.stringify(dataB) === JSON.stringify(dataA));
step('B version affichée', await ev(versionText));
step('B erreurs', logs);
await shot('B-nouvelle');

// Hors ligne : la page reste disponible
await send('Network.enable');
await send('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
await send('Page.reload', {}); await sleep(5000);
step('B hors ligne : page rendue', await ev(rootOk));
await send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });

// ---------- C. Nouveau déploiement : invite « Mettre à jour » ----------
await serve('new2');
logs.length = 0;
await send('Page.reload', {}); await sleep(9000);
const toast = await ev(`document.body.innerText.includes("Nouvelle version d'AURA disponible")`);
step('C invite affichée', toast);
step('C service worker avant accord', await ev(swState));
await shot('C-invite');
const clicked = await ev(`(() => { const b = [...document.querySelectorAll('button')].find(e => e.textContent.trim() === 'Mettre à jour'); if (!b) return false; b.click(); return true; })()`);
step('C clic « Mettre à jour »', clicked);
await sleep(7000);
step('C service worker après accord', await ev(swState));
step('C invite disparue', !(await ev(`document.body.innerText.includes("Nouvelle version d'AURA disponible")`)));
const dataC = await ev(playerData);
step('C données joueur identiques à A', JSON.stringify(dataC) === JSON.stringify(dataA));
step('C version affichée', await ev(versionText));
step('C erreurs', logs);
await shot('C-apres');
process.exit(0);
