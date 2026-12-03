// Serveur statique imitant Vercel : vraies 404, en-têtes de vercel.json, version servie changeable à chaud.
// node static-server.mjs <port> name=dir ...   puis GET /__switch?to=name
import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';

const [port, ...pairs] = process.argv.slice(2);
const dirs = Object.fromEntries(pairs.map(p => p.split('=')));
let current = Object.keys(dirs)[0];
const types = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript', '.css': 'text/css', '.json': 'application/json',
  '.png': 'image/png', '.svg': 'image/svg+xml', '.glb': 'model/gltf-binary', '.mp3': 'audio/mpeg', '.webp': 'image/webp', '.jpg': 'image/jpeg' };

http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/__switch') {
    current = url.searchParams.get('to');
    res.end(`serving ${current}`);
    console.log('switch ->', current);
    return;
  }
  const rel = url.pathname === '/' ? '/index.html' : decodeURIComponent(url.pathname);
  const file = path.join(dirs[current], rel);
  try {
    if (!(await stat(file)).isFile()) throw new Error('dir');
    const headers = { 'Content-Type': types[path.extname(file)] || 'application/octet-stream' };
    if (rel === '/sw.js' || rel === '/index.html' || rel === '/manifest.json') headers['Cache-Control'] = 'no-cache';
    res.writeHead(200, headers);
    res.end(await readFile(file));
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('Not found');
  }
}).listen(Number(port), () => console.log(`listening ${port}, serving ${current}`));
