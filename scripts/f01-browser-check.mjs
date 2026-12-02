// F-01 point 4 (partie automatisable) : Edge headless via CDP, 360 / 768 / 1440 px, toutes les vues.
// Usage : node f01_browser.mjs <url> <dossier de sortie> <chemin msedge>
import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

const [url, outDir, edgePath] = process.argv.slice(2);
mkdirSync(outDir, { recursive: true });
const PORT = 9333;
let alreadyUp = false;
try { alreadyUp = (await fetch(`http://127.0.0.1:9333/json/version`)).ok; } catch {}
const edge = alreadyUp ? { kill() {} } : spawn(edgePath, ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${join(outDir, 'profile')}`,
  '--no-first-run', '--disable-gpu', 'about:blank'], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms));

let targets;
for (let i = 0; i < 360; i++) {
  try { targets = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json(); if (targets.some(t => t.type === 'page')) break; } catch {}
  await sleep(500);
}
const page = targets.find(t => t.type === 'page');
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise(r => ws.addEventListener('open', r));
let id = 0;
const pending = new Map();
const events = [];
ws.addEventListener('message', ev => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); return; }
  if (m.method === 'Runtime.consoleAPICalled' && ['error', 'warning', 'assert'].includes(m.params.type)) {
    events.push({ kind: `console.${m.params.type}`, text: m.params.args.map(a => a.value ?? a.description ?? '').join(' ').slice(0, 300) });
  } else if (m.method === 'Runtime.exceptionThrown') {
    events.push({ kind: 'exception', text: (m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text).slice(0, 300) });
  } else if (m.method === 'Log.entryAdded' && ['error', 'warning'].includes(m.params.entry.level)) {
    events.push({ kind: `log.${m.params.entry.level}`, text: `${m.params.entry.text} ${m.params.entry.url || ''}`.slice(0, 300) });
  }
});
const send = (method, params = {}) => new Promise(r => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const evaluate = async expr => (await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true })).result?.result?.value;

await send('Runtime.enable'); await send('Log.enable'); await send('Page.enable');
// Le service worker (cache-first, F-02) servirait un index.html périmé après une reconstruction : on le contourne.
await send('Network.enable'); await send('Network.setBypassServiceWorker', { bypass: true });

const clickExpr = labels => `(() => {
  const wants = ${JSON.stringify([].concat(labels))};
  const els = [...document.querySelectorAll('button, a, [role="button"], [role="tab"]')]
    .filter(e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden'; });
  const norm = s => (s || '').replace(/\\s+/g, ' ').trim();
  for (const want of wants) {
    const el = els.find(e => norm(e.getAttribute('aria-label')) === want || norm(e.textContent) === want)
      || els.find(e => norm(e.getAttribute('aria-label')).startsWith(want) || norm(e.textContent).startsWith(want));
    if (el) { el.click(); return want; }
  }
  return false; })()`;
const metrics = `(() => ({ lang: document.documentElement.lang, w: innerWidth,
  sw: document.documentElement.scrollWidth, bodySw: document.body.scrollWidth,
  overflow: [...document.querySelectorAll('body *')].filter(e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.right > innerWidth + 1 && getComputedStyle(e).position !== 'fixed'; }).slice(0, 5).map(e => e.tagName + '.' + String(e.className).slice(0, 60)),
  heading: (document.querySelector('h1, h2')?.textContent || '').trim().slice(0, 60),
  // Champs de saisie écrasés (moins de 80 px de large) et textes tronqués par ellipse
  narrowInputs: [...document.querySelectorAll('input:not([type=checkbox]):not([type=radio]):not([type=range]), select, textarea')].filter(e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.width < 80; }).length,
  truncated: [...document.querySelectorAll('main *, [aria-label="Télémétrie opérationnelle"] *')].filter(e => getComputedStyle(e).textOverflow === 'ellipsis' && e.scrollWidth > e.clientWidth + 1).slice(0, 5).map(e => e.textContent.trim().slice(0, 30)) }))()`;

// Libellés mobiles puis libellés de la barre latérale (bureau)
const VIEWS = [
  [['Accueil', 'Tableau de bord'], []], [['Tableau des Quêtes', 'Quêtes'], []], [['Habitudes', 'Quêtes du Jour'], []],
  [['Tâches'], []], [['Profil'], ['Escape']],
  [['Projets'], ['Plus']], [['Stats', 'Codex'], ['Plus']], [['Calendrier', 'Chroniques'], ['Plus']], [['Boutique'], ['Plus']], [['Réglages', 'Paramètres'], ['Plus']],
];
const sizes = [[360, 780, true], [768, 1024, true], [1440, 900, false]];
const report = [];
for (const [w, h, mobile] of sizes) {
  await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile });
  await send('Page.navigate', { url });
  await sleep(1500);
  await evaluate('localStorage.clear(); true'); // nouveau joueur
  events.length = 0;
  await send('Page.reload', { ignoreCache: true });
  await sleep(4000);
  for (const [labels, pre] of VIEWS) {
    const view = labels[0];
    const before = events.length;
    let clicked = true;
    if (view === 'Profil') { clicked = await evaluate(clickExpr(['Profil'])); }
    else {
      for (const p of pre) if (p === 'Plus') await evaluate(clickExpr(['Plus']));
      if (pre.includes('Plus')) await sleep(500);
      clicked = await evaluate(clickExpr(labels));
    }
    await sleep(2500);
    const m = await evaluate(metrics);
    const shot = await send('Page.captureScreenshot', { format: 'png' });
    const file = `${w}-${view.normalize('NFD').replace(/[^\w]/g, '')}.png`;
    writeFileSync(join(outDir, file), Buffer.from(shot.result.data, 'base64'));
    report.push({ width: w, view, clicked, ...m, hScroll: m.sw > m.w, newEvents: events.slice(before) });
    if (view === 'Profil') { await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 }); await sleep(500); }
  }
}
writeFileSync(join(outDir, 'report.json'), JSON.stringify({ report, allEvents: events }, null, 2));
for (const r of report) console.log(`${r.width}px ${r.view.padEnd(10)} clic=${r.clicked} lang=${r.lang} innerW=${r.w} scrollW=${r.sw} hscroll=${r.hScroll} champsEcrases=${r.narrowInputs} tronques=${JSON.stringify(r.truncated)} ${r.overflow.length ? 'déborde:' + r.overflow.join(',') : ''} events=${r.newEvents.length} ${r.newEvents.map(e => e.kind + ':' + e.text).join(' | ')}`);
ws.close(); edge.kill(); process.exit(0);
