// Graphics iteration server (runs on debian: real GPU). One headless GPU Chrome kept open with a persistent profile (the
// IndexedDB generation cache survives every reload), the trees served unbundled (no build step: a changed file is live
// on the next reload), and the game's graphics-only mode (index.html?gfx, src/gfx.js).
//   node tools/gfx/server.mjs [--port 8899] [--root ~/ewgfx]      (started by tools/gfxshot.mjs when it is not running)
//   GET  /health
//   POST /shot { tree: "a", seed, cams: ["castle", "x,y,z,yaw,pitch,time", ...], w, h, reload, fpsMs }
//        -> { ms: { reload, boot, playable }, shots: [{ cam, ready, render, fps, p95, png (base64) , timings }], log }
// Trees live in <root>/trees/<name>/ (rsynced by tools/gfxshot.mjs). Pages are served at /t/<name>/.
import http from 'http'; import fs from 'fs'; import path from 'path'; import os from 'os'; import { createRequire } from 'module';

const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const PORT = +arg('port', 8899), ROOT = path.resolve(arg('root', path.join(os.homedir(), 'ewgfx')));
const req = createRequire(path.join(os.homedir(), 'ewshot', 'package.json'));   // puppeteer-core lives with the render service
const puppeteer = req('puppeteer-core');
const CHROME = fs.existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : '/usr/bin/chromium';
const ARGS = ['--no-sandbox', '--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=gl-egl', '--enable-webgl', '--disable-background-timer-throttling',
  '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', '--autoplay-policy=no-user-gesture-required'];
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.ogg': 'audio/ogg', '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.woff2': 'font/woff2', '.otf': 'font/otf', '.txt': 'text/plain' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

// ---- static trees
function serveFile(res, rel) {
  const m = /^\/t\/([A-Za-z0-9_.-]+)(\/.*)?$/.exec(rel); if (!m) return false;
  const base = path.join(ROOT, 'trees', m[1]); let p = path.normalize(path.join(base, decodeURIComponent((m[2] || '/').split('?')[0])));
  if (!p.startsWith(base)) { res.writeHead(403).end(); return true; }
  if (p.endsWith('/')) p += 'index.html';
  fs.readFile(p, (e, b) => {
    if (e) { res.writeHead(404).end(); return; }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(p)] || 'application/octet-stream', 'Cache-Control': 'no-store' }); res.end(b);
  });
  return true;
}

// ---- the browser: one page per tree, kept open
let browser = null; const pages = new Map();
async function page(tree, w, h) {
  if (!browser?.connected) {
    browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', userDataDir: path.join(ROOT, 'profile'), args: [...ARGS, `--window-size=${w},${h}`], protocolTimeout: 180000 });
    pages.clear();
  }
  let P = pages.get(tree);
  if (!P || P.page.isClosed()) {
    const pg = await browser.newPage(); P = { page: pg, log: [], url: null }; pages.set(tree, P);
    pg.on('console', (m) => { const t = m.text(); if (/EW-ERROR|error|Error|failed/.test(t) && P.log.length < 60) P.log.push(t.slice(0, 300)); });
    pg.on('pageerror', (e) => { if (P.log.length < 60) P.log.push('PAGEERROR ' + String(e.message || e).slice(0, 300)); });
  }
  // at most two pages live (a lane's A and B): every open page runs a whole game, so pages of older trees (other lanes'
  // runs, older refs) kept drawing on the one GPU, and a page that is not in front gets no animation frames: the fps
  // probe timed out ("evaluate timed out") on whichever tree was not the newest tab (2026-12-03, four lanes shooting)
  P.used = Date.now();
  for (const [k, o] of [...pages].sort((a, b) => b[1].used - a[1].used).slice(2)) { pages.delete(k); o.page.close().catch(() => {}); }
  await P.page.bringToFront().catch(() => {});
  await P.page.setViewport({ width: w, height: h, deviceScaleFactor: 1 });
  return P;
}
const ev = (pg, js, timeout = 60000) => Promise.race([pg.evaluate(`(async () => { ${js} })()`), sleep(timeout).then(() => { throw new Error('evaluate timed out: ' + js.slice(0, 60)); })]);
// frames over ms on the page's own clock: fps and frame p95
const FPS_JS = (ms) => `return await new Promise((r) => { const ts = []; const t0 = performance.now(); const f = (t) => { ts.push(t); if (t - t0 < ${ms}) requestAnimationFrame(f); else { const d = ts.slice(1).map((t, i) => t - ts[i]).sort((a, b) => a - b); r({ fps: +(1000 * (ts.length - 1) / (ts.at(-1) - ts[0])).toFixed(1), p50: +(d[d.length >> 1] || 0).toFixed(1), p95: +(d[Math.floor(d.length * 0.95)] || 0).toFixed(1) }); } }; requestAnimationFrame(f); });`;

async function shot(job) {
  if (availGB() <= 3) throw new Error('refused: debian has under 3 GB available');
  const out = { ms: {}, shots: [], log: [] }, t0 = Date.now();
  const w = job.w || 1280, h = job.h || 720, tree = /^[A-Za-z0-9_.-]+$/.test(job.tree || '') ? job.tree : 'a';
  const P = await page(tree, w, h); P.log.length = 0;
  const cams = (job.cams && job.cams.length ? job.cams : ['castle']).map(String);
  const url = `http://127.0.0.1:${PORT}/t/${tree}/index.html?gfx&seed=${encodeURIComponent(job.seed || '7')}&cam=${encodeURIComponent(cams[0])}${job.query ? '&' + job.query : ''}`;
  if (job.reload !== false || P.url !== url || !(await ev(P.page, 'return !!window.ewgfx', 5000).catch(() => false))) {
    const r0 = Date.now();
    await P.page.goto(url, { waitUntil: 'domcontentloaded', timeout: 120000 }); P.url = url;
    out.ms.load = Date.now() - r0;
    // playable: the first ground is in and the player let go (src/gfx.js marks)
    const b0 = Date.now();
    while (Date.now() - b0 < 120000) { const m = await ev(P.page, 'return window.ewgfx?.marks || null', 5000).catch(() => null); if (m?.playable != null) { out.marks = m; break; } await sleep(100); }
    out.ms.playable = Date.now() - r0;
  }
  for (const cam of cams) {
    const s = { cam }, c0 = Date.now();
    const pose = /^[a-z]+$/.test(cam) ? `{ cam: ${JSON.stringify(cam)} }` : (() => { const a = cam.split(','); return `{ x: ${+a[0]}, y: ${a[1] === '_' || a[1][0] === '+' ? 'undefined' : +a[1]}, above: ${a[1][0] === '+' ? +a[1].slice(1) : 'undefined'}, z: ${+a[2]}, yaw: ${+a[3]}, pitch: ${+a[4]}, time: ${a[5] != null ? +a[5] : 'undefined'} }`; })();
    try {
      s.pos = await ev(P.page, `return ewgfx.pose(${pose})`);
      s.ready = await ev(P.page, `return await ewgfx.ready({ near: ${job.near ?? 4}, maxMs: ${job.readyMs ?? 20000} })`, 30000);
      // job.setup: page JS run once the ground is in (build a scene to look at: window.game, ewgfx), then let it mesh
      if (job.setup) { s.setup = await ev(P.page, job.setup, 30000); await sleep(1500); }
      await sleep(job.settleMs ?? 600);   // the far view and the pixel grid catch up a few frames
      // job.prof: the page's main thread sampled by V8 during the fps window (render CPU on the real GPU; FPS builder)
      let cdp = null; if (job.prof) { cdp = await P.page.createCDPSession(); await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 250 }); await cdp.send('Profiler.start'); }
      Object.assign(s, await ev(P.page, FPS_JS(job.fpsMs ?? 2000), 30000));
      if (cdp) { s.prof = (await cdp.send('Profiler.stop')).profile; await cdp.detach().catch(() => {}); }
      const r0 = Date.now(); const d = await ev(P.page, 'return ewgfx.shot()', 30000); s.render = Date.now() - r0;
      s.png = d.split(',')[1]; s.timings = await ev(P.page, 'return ewgfx.timings()', 5000).catch(() => null);
    } catch (e) { s.error = String(e.message || e).slice(0, 300); }
    s.ms = Date.now() - c0; out.shots.push(s);
  }
  out.ms.total = Date.now() - t0; out.log = P.log.slice(); out.gpu = await ev(P.page, `const g = document.createElement('canvas').getContext('webgl2'); const e = g?.getExtension('WEBGL_debug_renderer_info'); return e ? g.getParameter(e.UNMASKED_RENDERER_WEBGL) : '?'`, 5000).catch(() => '?');
  return out;
}

// Idle: close Chrome after IDLE_MS. It was launched through the hooked puppeteer-core, so while it lives it holds one of
// debian's two Chrome permits (chrome-sem.cjs): kept open for ever it starved the publisher's boot check (2026-12-03,
// v0.53.142 waited 14 min). The profile stays on disk, so the generation cache survives.
const IDLE_MS = +(process.env.EWGFX_IDLE_MS || 3000);
let idleT = 0, jobs = 0;
const idleLater = (ms = IDLE_MS) => { clearTimeout(idleT); idleT = setTimeout(async () => { if (jobs) return; const b = browser; browser = null; pages.clear(); try { await b?.close(); log('idle: Chrome closed, permit released'); } catch {} process.exit(0); }, ms); };
// the first job gets 30 s to arrive: gfxshot checks health over ssh (~1-2 s a check), and with 3 s the server exited
// before the client ever saw it up ('gfx server did not start', 2026-12-03)
idleLater(Math.max(IDLE_MS, 30000));
// debian is shared: never run a Chrome while it has under 3 GB available (2026-12-03: load 114, ce-net writes failed)
const availGB = () => { try { return +/MemAvailable:\s+(\d+)/.exec(fs.readFileSync('/proc/meminfo', 'utf8'))[1] / 1048576; } catch { return 99; } };
if (availGB() <= 3) { log('refused to start:', availGB().toFixed(1), 'GB available'); process.exit(3); }
let busy = Promise.resolve();
// a newer server.mjs (gfxshot rsyncs it before every run) takes over once no job is left: exit, the next gfxshot starts it
const SELF = new URL(import.meta.url).pathname, SELF_MT = fs.statSync(SELF).mtimeMs;
const stale = () => { try { return fs.statSync(SELF).mtimeMs !== SELF_MT; } catch { return false; } };
const restartSoon = () => setTimeout(async () => { if (jobs) return; log('server.mjs changed: exiting for the new one'); const b = browser; browser = null; pages.clear(); try { await b?.close(); } catch {} process.exit(0); }, 1000);
http.createServer(async (rq, res) => {
  if (rq.url === '/health') { res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ ok: true, pages: [...pages.keys()] })); return; }
  if (rq.method === 'GET' && serveFile(res, rq.url)) return;
  if (rq.method === 'POST' && rq.url === '/shot') {
    let body = ''; for await (const c of rq) body += c;
    jobs++; clearTimeout(idleT);
    const run = busy.then(() => shot(JSON.parse(body || '{}')));   // one job at a time (one GPU)
    busy = run.catch(() => {});
    run.finally(() => { if (--jobs === 0) { if (stale()) restartSoon(); else idleLater(); } }).catch(() => {});
    try { const r = await run; res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(r)); }
    catch (e) { res.writeHead(500, { 'Content-Type': 'application/json' }).end(JSON.stringify({ error: String(e.message || e) })); }
    return;
  }
  res.writeHead(404).end();
}).listen(PORT, '127.0.0.1', () => log('gfx server on 127.0.0.1:' + PORT, 'root', ROOT));
