// Graphics shots on THIS machine with software WebGL2 (SwiftShader in a headless Chromium): for when debian's GPU is
// busy or out of memory (tools/gfxshot.mjs refuses below 4 GB). Slow (a few fps) and not a performance measure, but it
// runs the real shaders, workers and LOD, so it shows whether something draws and what it looks like.
//   node tools/gfxlocal.mjs [cam ...] [--seed 7] [--w 960 --h 540] [--wait 90] [--out DIR] [--query k=v&..] [--eval JS] [--evalms 30000]
//     cam: a preset (src/gfx.js GFX_CAMS) or x,y,z,yaw,pitch[,time]; --wait: seconds of LOD streaming after the near
//     ground is in; --eval: an expression printed after each shot (default: the far forest and LOD stats)
// Writes <out>/<cam>.png (default _iter/gfxlocal, git-ignored). Uses /usr/bin/chromium and the DevTools protocol over
// node's WebSocket; serves the working tree on a random localhost port. Kills only the processes it started.
import http from 'http'; import fs from 'fs'; import path from 'path'; import { spawn } from 'child_process';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const argv = process.argv.slice(2), opt = {}, cams = [];
for (let i = 0; i < argv.length; i++) { const a = argv[i]; if (a.startsWith('--')) opt[a.slice(2)] = argv[++i]; else cams.push(a); }
if (!cams.length) cams.push('forest');
const W = +(opt.w || 960), H = +(opt.h || 540), WAIT = +(opt.wait || 90) * 1000, OUT = path.resolve(ROOT, opt.out || '_iter/gfxlocal');
const EVAL = opt.eval || 'JSON.stringify({ forest: game.lod?.forest?.stats, trees: game.lod?.trees?.stats, lod: { tris: game.lod?.stats?.tris, ready: game.lod?.stats?.ready, pending: game.lod?.stats?.pending }, wk: (game.lod?.wdiag || []).map(w => w && w.forest) })';
fs.mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm', '.png': 'image/png', '.ogg': 'audio/ogg', '.woff2': 'font/woff2' };

const server = http.createServer((req, res) => {
  let p = path.normalize(path.join(ROOT, decodeURIComponent(req.url.split('?')[0])));
  if (!p.startsWith(ROOT)) { res.writeHead(403).end(); return; }
  if (p.endsWith('/')) p += 'index.html';
  fs.readFile(p, (e, b) => { if (e) { res.writeHead(404).end(); return; } res.writeHead(200, { 'content-type': TYPES[path.extname(p)] || 'application/octet-stream', 'cross-origin-opener-policy': 'same-origin', 'cross-origin-embedder-policy': 'require-corp' }); res.end(b); });
}).listen(0, '127.0.0.1');
await new Promise((r) => server.once('listening', r));
const port = server.address().port, dport = 9300 + Math.floor(Math.random() * 500);
const prof = fs.mkdtempSync(path.join(process.env.TMPDIR || '/tmp', 'gfxlocal-'));
const chrome = spawn('/usr/bin/chromium', ['--headless=new', '--no-sandbox', `--remote-debugging-port=${dport}`, `--user-data-dir=${prof}`, '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist',
  '--disable-background-timer-throttling', '--disable-renderer-backgrounding', `--window-size=${W},${H}`, 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
let cdpUrl = null;
for (let i = 0; i < 60 && !cdpUrl; i++) { await sleep(500); try { const r = await fetch(`http://127.0.0.1:${dport}/json/list`); const l = await r.json(); cdpUrl = l.find((t) => t.type === 'page')?.webSocketDebuggerUrl; } catch { /* starting */ } }
if (!cdpUrl) { console.error('gfxlocal: chromium did not start'); chrome.kill(); server.close(); process.exit(2); }
const ws = new WebSocket(cdpUrl); await new Promise((r) => ws.addEventListener('open', r));
let id = 0; const wait = new Map();
ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.id && wait.has(m.id)) { wait.get(m.id)(m); wait.delete(m.id); } else if (m.method === 'Runtime.consoleAPICalled' && /error|warn/.test(m.params.type)) { const s = m.params.args.map((a) => a.value ?? a.description ?? '').join(' '); if (/shader|WebGL|forest|THREE/i.test(s)) console.log('  [page ' + m.params.type + ']', s.slice(0, 400)); } });
const send = (method, params = {}) => new Promise((r) => { const i = ++id; wait.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async (expr, ms = 600000) => { const r = await Promise.race([send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }), sleep(ms).then(() => ({ result: { result: { value: 'timeout' } } }))]); return r.result?.result?.value ?? r.result?.exceptionDetails?.exception?.description; };
try {
  await send('Runtime.enable'); await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false });
  for (const cam of cams) {
    const url = `http://127.0.0.1:${port}/index.html?gfx&seed=${opt.seed || 7}&cam=${encodeURIComponent(cam)}${opt.query ? '&' + opt.query : ''}`;
    const t0 = Date.now();
    await send('Page.navigate', { url });
    for (let i = 0; i < 600; i++) { await sleep(1000); if (await ev('!!(window.ewgfx && window.game && game.renderer)', 5000) === true) break; }
    console.log(`${cam}: page up ${((Date.now() - t0) / 1000).toFixed(0)} s`);
    console.log('  near ready:', await ev('ewgfx.ready({ near: 3, maxMs: 300000 }).then(() => "ok", e => String(e))', 320000), `${((Date.now() - t0) / 1000).toFixed(0)} s`);
    await sleep(WAIT);
    const png = await ev('ewgfx.shot()', 120000);
    const file = path.join(OUT, cam.replace(/[^\w.,-]/g, '_') + '.png');
    if (typeof png === 'string' && png.startsWith('data:image/png;base64,')) { fs.writeFileSync(file, Buffer.from(png.split(',')[1], 'base64')); console.log('  wrote', path.relative(ROOT, file)); } else console.log('  no shot:', String(png).slice(0, 200));
    console.log('  stats', await ev(EVAL, +(opt.evalms || 30000)));
  }
} finally { ws.close(); chrome.kill('SIGTERM'); server.close(); setTimeout(() => { try { fs.rmSync(prof, { recursive: true, force: true }); } catch { /* chrome still exiting */ } process.exit(0); }, 1500); }
