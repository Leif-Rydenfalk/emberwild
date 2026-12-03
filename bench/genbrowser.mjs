// Browser twin of bench/genprof.mjs: N module Web Workers in headless Chromium each run the genprof flight loop
// (bench/genbench-worker.js). One JSON line per worker + an aggregate. Worker k flies a lane offset 13*16*k blocks in z.
//   node bench/genbrowser.mjs [--seed 42] [--x X --z Z] [--dir 1,0] [--speed 22] [--rd 6] [--secs 30] [--down 3] [--js] [--workers 1]
// Run capped: ~/dev/ce-fleet/bin/host-room demo ew-genbrowser --cpu 200% --mem 3G -- nice -n 19 node bench/genbrowser.mjs ...
import { spawn } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const SECS = +arg('secs', 30), NW = +arg('workers', 1);
const P = { seed: +arg('seed', 42), speed: +arg('speed', 22), rd: +arg('rd', 6), secs: SECS, down: +arg('down', 3), stall: +arg('stall', 250),
  js: process.argv.includes('--js'), dir: arg('dir', '1,0').split(',').map(Number), x: arg('x') !== undefined ? +arg('x') : null, z: arg('z') !== undefined ? +arg('z') : null };
const MIME = { '.js': 'text/javascript', '.mjs': 'text/javascript', '.wasm': 'application/wasm', '.json': 'application/json', '.html': 'text/html', '.css': 'text/css' };
const PAGE = `<!doctype html><meta charset=utf-8><script>
window.__results = []; window.__done = false;
window.__start = (P, n) => {
  for (let k = 0; k < n; k++) {
    const w = new Worker('/bench/genbench-worker.js', { type: 'module' });
    const p = Object.assign({}, P); if (p.z !== null) p.z += 13 * 16 * k;
    w.onmessage = (e) => { window.__results[k] = e.data; if (window.__results.filter(Boolean).length === n) window.__done = true; };
    w.onerror = (e) => { window.__results[k] = { error: 'worker error ' + e.message }; if (window.__results.filter(Boolean).length === n) window.__done = true; };
    w.postMessage(p);
  }
};
</script>`;
const server = http.createServer((req, res) => {
  const u = decodeURIComponent(req.url.split('?')[0]);
  if (u === '/__genbench.html') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(PAGE); }
  const f = path.join(root, u);
  if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end('nf'); }
  res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const sport = server.address().port;
const port = 19500 + Math.floor(Math.random() * 500);
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'ew-genbench-'));
const ch = spawn('chromium', ['--headless=new', '--no-sandbox', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, 'about:blank'], { stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const finish = (code) => { try { ch.kill(); } catch {} try { server.close(); } catch {} fs.rmSync(profile, { recursive: true, force: true }); process.exit(code); };
const killer = setTimeout(() => { console.error('timeout'); finish(1); }, (SECS + 120) * 1000);

let list;
for (let i = 0; i < 300 && !list; i++) { await sleep(200); try { list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); } catch {} }
const tgt = list?.find((t) => t.type === 'page');
if (!tgt) { console.error('chromium did not start'); finish(1); }
const ws = new WebSocket(tgt.webSocketDebuggerUrl);
await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
let id = 0; const pend = new Map();
ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); } };
const call = (method, params = {}) => new Promise((r) => { const i = ++id; pend.set(i, r); setTimeout(() => { if (pend.delete(i)) r(null); }, 30000); ws.send(JSON.stringify({ id: i, method, params })); });
await call('Page.enable');
await call('Page.navigate', { url: `http://127.0.0.1:${sport}/__genbench.html` });
await sleep(1000);
const ev = (expr) => call('Runtime.evaluate', { expression: expr, returnByValue: true });
await ev(`window.__start(${JSON.stringify(P)}, ${NW})`);
let out = null;
for (let t = 0; t < SECS + 100; t++) {
  await sleep(1000);
  const r = await ev('window.__done ? JSON.stringify(window.__results) : null');
  if (r?.result?.result?.value) { out = JSON.parse(r.result.result.value); break; }
}
clearTimeout(killer);
if (!out) { console.error('no result'); finish(1); }
let sum = 0;
out.forEach((r, k) => { if (r.colsPerSec) sum += r.colsPerSec; console.log(JSON.stringify({ worker: k, ...r })); });
console.log(JSON.stringify({ aggregate: true, workers: NW, colsPerSec: +sum.toFixed(2) }));
finish(0);
