/**
 * F-02 : génère les icônes PNG à partir de public/icon.svg et public/icon-maskable.svg.
 * Rendu par un navigateur Chromium (Edge ou Chrome) piloté par le protocole DevTools, sans dépendance npm.
 *
 * 1. Lancer le navigateur : msedge --headless=new --remote-debugging-port=9333 --user-data-dir=<dossier temporaire>
 * 2. node scripts/generate-icons.mjs
 *
 * Les PNG produits sont commités ; ce script ne sert qu'à les régénérer après une modification des SVG.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PUBLIC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
const PORT = Number(process.env.CDP_PORT || 9333);

// [fichier source, taille, fichier produit]
export const ICONS = [
  ['icon.svg', 192, 'icon-192.png'],
  ['icon.svg', 512, 'icon-512.png'],
  ['icon.svg', 32, 'favicon-32.png'],
  ['icon-maskable.svg', 512, 'icon-maskable-512.png'],
  ['icon-maskable.svg', 180, 'apple-touch-icon.png'], // iOS : fond plein, iOS arrondit lui-même
];

const sleep = ms => new Promise(r => setTimeout(r, ms));

async function main() {
  const targets = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
  const page = targets.find(t => t.type === 'page');
  if (!page) throw new Error('Aucun onglet DevTools : lancer le navigateur avec --remote-debugging-port');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise(r => ws.addEventListener('open', r));
  let id = 0;
  const pending = new Map();
  ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id) pending.get(m.id)?.(m); });
  const send = (method, params = {}) => new Promise(r => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });

  await send('Page.enable');
  await send('Emulation.setDefaultBackgroundColorOverride', { color: { r: 0, g: 0, b: 0, a: 0 } });
  for (const [source, size, output] of ICONS) {
    const svg = readFileSync(path.join(PUBLIC, source), 'utf8');
    const html = `<!DOCTYPE html><html><body style="margin:0;background:transparent">` +
      `<img src="data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}" width="${size}" height="${size}" style="display:block"></body></html>`;
    // Fenêtre d'au moins 256 px (Chromium headless refuse les très petites fenêtres) ; seule la zone de l'icône est capturée
    const viewport = Math.max(size, 256);
    await send('Emulation.setDeviceMetricsOverride', { width: viewport, height: viewport, deviceScaleFactor: 1, mobile: false });
    await send('Page.navigate', { url: `data:text/html;base64,${Buffer.from(html).toString('base64')}` });
    await sleep(800);
    const shot = await send('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 0, width: size, height: size, scale: 1 } });
    writeFileSync(path.join(PUBLIC, output), Buffer.from(shot.result.data, 'base64'));
    console.log(`${output} (${size}×${size}) <- ${source}`);
  }
  ws.close();
}

main().then(() => process.exit(0), e => { console.error(e); process.exit(1); });
