// ew-render: the warm Emberwild render service on debian (GTX 1060). One headless Chrome per slot keeps the game
// booted, so a shot costs pose + chunk settle + one frame + PNG encode, not bundle + rsync + Chrome + boot.
//   systemd --user unit ew-render (tools/ewrender/ew-render.service), installed by `node tools/debshot.mjs --install`.
//   Listens on 127.0.0.1, the tailnet IP and the mesh IP (never 0.0.0.0), port 47390:
//     POST /shot    body = a debshot spec + { target: "tree" | "<url>" } -> { ok, log[], shots[{name, png}], ms{} }
//     POST /reload  { target? } rebuild the mirrored tree now and re-boot idle slots onto it (pre-warm)
//     GET  /health  slots, queue, build;   GET /stats  per slot fps, frame ms p50/p95, GPU ms p50, renderer, memory
//   target "tree": the working tree a client rsynced into ~/ewrender/mirror (under flock mirror.lock) is bundled
//   here (build.mjs: stat hash -> builds/<hash>, esbuild only when the hash is new) and served from this process.
// A page is reused while its boot key (target build, seed, mode, query, settings) matches; otherwise it boots again
// in a fresh incognito context (no saves leak between keys). Between jobs the page is reset: UI closed, settings,
// pose, time and weather back to what boot left. spec.fresh = true or spec.bootShots force a fresh boot.
// Idle pages are frozen (CDP Page.setWebLifecycleState) so two warm games cost no CPU/GPU between requests.
// Watchdog: per-job timeout; a hung page or dead Chrome is relaunched; systemd restarts the daemon itself.
import http from 'http'; import fs from 'fs'; import path from 'path'; import os from 'os'; import { spawn } from 'child_process';
import crypto from 'crypto'; import { createRequire } from 'module';

const HERE = path.dirname(new URL(import.meta.url).pathname);
const require = createRequire(path.join(HERE, 'package.json'));
const puppeteer = require('puppeteer-core');
const PORT = +(process.env.EWR_PORT || 47390);
const BINDS = (process.env.EWR_BIND || '127.0.0.1,127.0.0.1,127.0.0.1').split(',');
const SLOTS = +(process.env.EWR_SLOTS || 2);   // the unit sets 1 while debian has < 1 GB free (a game page is ~1.4 GB)
const MIRROR = path.join(HERE, 'mirror'), BUILDS = path.join(HERE, 'builds');
const CHROME = process.env.EWR_CHROME || '/usr/bin/google-chrome';
const FREEZE_MS = +(process.env.EWR_FREEZE_MS || 20000);
const T0 = Date.now();
const IDLE_CLOSE_MS = +(process.env.EWR_IDLE_CLOSE_MS || 300000), PREWARM = process.env.EWR_PREWARM === '1';
const KEEP_DBS = ['ew-gencache', 'ew-lod'];   // caches kept across boots (everything else is deleted per boot)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log(new Date().toISOString().slice(11, 23), ...a);
fs.mkdirSync(BUILDS, { recursive: true }); fs.mkdirSync(MIRROR, { recursive: true });

// ---------- build: mirror -> builds/<hash> ----------
let buildChain = Promise.resolve(), current = null;   // current = { hash, dir } of the newest tree build
// builds in the order they were made. Six builders share one working tree, so it changes every minute: a page booted on
// a build made at or after a job's own sync already holds that builder's edit, and serves the job without a reboot
const seqOf = new Map(); let seqN = 0;
const setCurrent = (hash) => { current = { hash, dir: path.join(BUILDS, hash) }; if (!seqOf.has(hash)) seqOf.set(hash, ++seqN); };
function compat(slotKey, jobKey) {
  if (!slotKey) return false; if (slotKey === jobKey) return true;
  const a = JSON.parse(slotKey), b = JSON.parse(jobKey);
  if (a.seed !== b.seed || a.mode !== b.mode || a.query !== b.query || JSON.stringify(a.settings) !== JSON.stringify(b.settings)) return false;
  return a.target.startsWith('tree:') && b.target.startsWith('tree:') && (seqOf.get(a.target.slice(5)) || 0) >= (seqOf.get(b.target.slice(5)) || Infinity);
}
function treeHash() {   // the same walk as build.mjs; in-process so an unchanged tree costs ~20 ms, no child
  const h = crypto.createHash('sha1');
  const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
    const f = path.join(d, e.name);
    if (e.isDirectory()) walk(f); else { const s = fs.statSync(f); h.update(`${path.relative(MIRROR, f)}\0${s.size}\0${Math.floor(s.mtimeMs)}\n`); }
  } };
  for (const top of ['index.html', 'style.css', 'aetherplant.html', 'src', 'vendor', 'mods']) { const f = path.join(MIRROR, top); if (!fs.existsSync(f)) continue; if (fs.statSync(f).isDirectory()) walk(f); else { const s = fs.statSync(f); h.update(`${top}\0${s.size}\0${Math.floor(s.mtimeMs)}\n`); } }
  return h.digest('hex').slice(0, 12);
}
function build() {
  const p = buildChain.then(async () => {
    const t0 = Date.now();
    try { const hash = treeHash(); if (fs.existsSync(path.join(BUILDS, hash, 'index.html'))) { setCurrent(hash); return { ...current, ms: Date.now() - t0, cached: true }; } } catch {}
    const out = await new Promise((res, rej) => {
      const c = spawn('flock', [MIRROR + '.lock', process.execPath, path.join(HERE, 'build.mjs'), MIRROR, BUILDS], { stdio: ['ignore', 'pipe', 'pipe'] });
      let o = '', e = ''; c.stdout.on('data', (d) => (o += d)); c.stderr.on('data', (d) => (e += d));
      const t = setTimeout(() => c.kill('SIGKILL'), 180000);
      c.on('close', (code) => { clearTimeout(t); if (code === 0) res(JSON.parse(o.trim().split('\n').pop())); else rej(new Error('build failed: ' + e.slice(-3000))); });
    });
    setCurrent(out.hash); log('build', out.hash, out.cached ? 'cached' : 'built', Date.now() - t0, 'ms');
    return { ...current, ms: Date.now() - t0, cached: out.cached };
  });
  buildChain = p.catch(() => {}); return p;
}

// ---------- static server for the pages (loopback only) ----------
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.gif': 'image/gif', '.ogg': 'audio/ogg', '.mp3': 'audio/mpeg', '.wav': 'audio/wav',
  '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf', '.txt': 'text/plain', '.glb': 'model/gltf-binary', '.bin': 'application/octet-stream' };
const miss = new Set();
function serveStatic(req, res, u) {
  const m = u.pathname.match(/^\/b\/([0-9a-f]{12})\/(.*)$/);
  if (!m) { res.writeHead(404).end(); return; }
  const rel = decodeURIComponent(m[2] || 'index.html') || 'index.html';
  if (rel.split('/').includes('..')) { res.writeHead(403).end(); return; }
  const bdir = path.join(BUILDS, m[1]);
  // the build holds index.html, style.css and dist/; everything else (vendor, mods, assets, ...) comes from the mirror
  let f = path.join(bdir, rel);
  if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(MIRROR, rel);
  fs.stat(f, (err, st) => {
    if (err || !st.isFile()) { if (!miss.has(rel) && miss.size < 200) { miss.add(rel); log('404', rel); } res.writeHead(404).end(); return; }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(f).toLowerCase()] || 'application/octet-stream', 'Content-Length': st.size, 'Cache-Control': 'max-age=3600' });
    if (req.method === 'HEAD') res.end(); else fs.createReadStream(f).pipe(res);
  });
}

// ---------- slots ----------
const ARGS = ['--no-sandbox', '--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=gl-egl', '--enable-webgl', '--window-size=1600,900',
  '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', '--mute-audio'];
class Slot {
  constructor(id) { this.id = id; this.browser = null; this.ctx = null; this.page = null; this.key = null; this.busy = false; this.frozen = false; this.lastUsed = 0; this.jobs = 0; this.boots = 0; this.sink = null; this.bootLog = []; this.freezeT = null; this.vp = null; }
  note(k, text) {   // each distinct error / warning once per job, with a count (a shader error repeats every frame)
    const s = this.sink; if (!s) return; const key = k + text.slice(0, 160); const n = (s.seen.get(key) || 0) + 1; s.seen.set(key, n); if (n === 1) s.log.push(k + ': ' + text.slice(0, 1200));
  }
  async launch() {
    await this.kill();
    // the profile persists across relaunches: the game's IndexedDB generation and LOD caches (ew-gencache, ew-lod) live
    // there, so a pose shot once before streams from cache instead of generating again; saves are wiped per boot
    const dir = path.join(HERE, `profile-${this.id}`); for (const f of ['SingletonLock', 'SingletonSocket', 'SingletonCookie']) fs.rmSync(path.join(dir, f), { force: true });
    this.browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', protocolTimeout: 120000, userDataDir: dir, args: ARGS });
    this.browser.on('disconnected', () => { if (this.browser) log('slot', this.id, 'chrome disconnected'); this.browser = null; this.page = null; this.key = null; });
    log('slot', this.id, 'chrome up pid', this.browser.process()?.pid);
  }
  async kill() {
    const b = this.browser; this.browser = null; this.page = null; this.ctx = null; this.key = null; this.frozen = false;
    if (!b) return;
    const pid = b.process()?.pid;
    await Promise.race([b.close().catch(() => {}), sleep(5000)]);
    try { if (pid) process.kill(pid, 'SIGKILL'); } catch {}
  }
  async lifecycle(state) {
    if (!this.page) return;
    try { const c = await this.page.createCDPSession(); await c.send('Page.setWebLifecycleState', { state }); await c.detach(); this.frozen = state === 'frozen'; } catch (e) { log('slot', this.id, 'lifecycle', state, e.message); }
  }
  // freeze only a settled world: a page frozen mid-stream would make the next request wait for the whole stream
  scheduleFreeze() { clearTimeout(this.freezeT); this.freezeT = setTimeout(async () => {
    if (this.busy || !this.page || this.frozen) return;
    const idle = await this.ev('const w = game.world; return w.inbox.length === 0 && !(w.stats.inflight > 0)').catch(() => true);
    if (this.busy) return; if (idle) this.lifecycle('frozen'); else this.scheduleFreeze();
  }, FREEZE_MS);
  // slots past the first give their ~1.4 GB back after a few idle minutes (debian runs out of memory otherwise)
  clearTimeout(this.closeT); if (this.id > 0) this.closeT = setTimeout(() => { if (!this.busy && this.browser) { log('slot', this.id, 'idle: closing chrome'); this.kill(); } }, IDLE_CLOSE_MS); }
  ev(js) { return this.page.evaluate(`(async function(){ ${js} })()`); }

  // boot the game for `job` in a new tab; every store but the caches is wiped first, so no save, setting or mod
  // leaks between boots (as a cold run's fresh profile); bootShots run against the navigation clock
  async boot(job, out) {
    if (!this.browser?.connected) await this.launch();
    const t0 = Date.now();
    if (this.page) await Promise.race([this.page.close().catch(() => {}), sleep(5000)]);
    this.page = null; this.key = null; this.frozen = false;
    const p = await this.browser.newPage();
    try {
      const origin = new URL(job.base).origin, c = await p.createCDPSession();
      await c.send('Storage.clearDataForOrigin', { origin, storageTypes: 'cookies,local_storage,cache_storage,service_workers,file_systems,websql' });
      await c.send('IndexedDB.enable').catch(() => {});
      for (const db of KEEP_DBS === null ? [] : ['emberwild', 'ew-mods', 'ew-packs', 'emberwild-imported', 'ew-structures']) await c.send('IndexedDB.deleteDatabase', { securityOrigin: origin, databaseName: db }).catch(() => {});
      await c.detach();
    } catch (e) { log('slot', this.id, 'clear storage', e.message); }
    this.page = p;
    const W = job.spec.w || 1600, H = job.spec.h || 900; await p.setViewport({ width: W, height: H }); this.vp = W + 'x' + H;
    p.on('pageerror', (e) => this.note('PAGEERROR', e.stack || e.message));
    p.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') this.note(m.type(), m.text()); });
    await p.evaluateOnNewDocument(() => { addEventListener('error', (e) => console.error('UNCAUGHT', e.error?.stack || e.message)); addEventListener('unhandledrejection', (e) => console.error('UNHANDLED', e.reason?.stack || String(e.reason))); });
    if (job.spec.settings) await p.evaluateOnNewDocument((s) => { try { const o = JSON.parse(localStorage.getItem('ew-settings') || '{}'); localStorage.setItem('ew-settings', JSON.stringify(Object.assign(o, s))); } catch {} }, job.spec.settings);
    const q = `?autoplay&seed=${job.spec.seed ?? 7}&mode=${job.spec.mode || 'creative'}${job.spec.query || ''}`;
    await p.goto(job.base.replace(/\/?$/, '/') + q, { waitUntil: 'domcontentloaded', timeout: 300000 });
    const navT = Date.now();
    const bootShots = (job.spec.bootShots || []).map((e) => (async () => {
      const [ms, js, nm] = Array.isArray(e) ? e : [e]; const d = navT + ms - Date.now(); if (d > 0) await sleep(d);
      try { if (js) out.log.push('bootjs ' + ms + ' ' + String(await this.ev(js).catch((x) => 'ERR ' + x.message)).slice(0, 2000));
        out.shots.push({ name: `boot-${String(ms).padStart(5, '0')}${nm ? '-' + nm : ''}`, png: (await p.screenshot({ type: 'png', encoding: 'base64', optimizeForSpeed: true })) }); out.log.push('bootshot ' + ms);
      } catch (x) { out.log.push('bootshot fail ' + ms + ' ' + x.message.slice(0, 80)); }
    })());
    let ok = false;
    for (let i = 0; i < 1200 && !ok; i++) { ok = await this.ev('return !!(window.game && game.playing && game.world.chunks.size > 20)').catch(() => false); if (!ok) await sleep(250); }
    out.log.push((ok ? 'playing' : 'did not reach play') + ' after ' + (Date.now() - navT) + ' ms');
    await Promise.all(bootShots);
    if (!ok) throw new Error('game did not reach play');
    out.log.push('boot: ' + await this.ev('return JSON.stringify({ main: window.__ewBoot, perf: game.perf?.boot, workers: game.world?.stats?.boot, lod: game.lod?.perfSample?.() && { tCover: game.lod.perfSample().tCover, tFull: game.lod.perfSample().tFull }, ttfr: game.world?.stats?.ttfr })').catch((e) => 'n/a ' + e.message));
    this.gpu = await this.ev('const gl = game.renderer.getContext(); const d = gl.getExtension("WEBGL_debug_renderer_info"); return d ? gl.getParameter(d.UNMASKED_RENDERER_WEBGL) : "?"').catch(() => '?');
    // what the reset between jobs returns to: spawn pose, time, settings
    await this.ev('const p = game.player; window.__ewr = { pos: p.pos.toArray(), yaw: p.yaw, pitch: p.pitch, flying: p.flying, time: game.time, settings: JSON.stringify(game.settings) }; return 1');
    this.key = job.key; this.boots++; this.bootMs = Date.now() - t0; this.bootLog = out.log.filter((l) => /^(PAGEERROR|error|warning|UNCAUGHT|UNHANDLED)/.test(l));
    log('slot', this.id, 'booted', job.key.slice(0, 120), this.bootMs, 'ms');
    return true;
  }
  async reset(job) {
    const W = job.spec.w || 1600, H = job.spec.h || 900;
    if (this.vp !== W + 'x' + H) { await this.page.setViewport({ width: W, height: H }); this.vp = W + 'x' + H; }
    await this.ev(`const r = window.__ewr, p = game.player; if (!r) return 0;
      try { while (game.ui?.screen && !game.ui.screen.titleScreen) { const s = game.ui.screen; game.ui.close(); if (game.ui.screen === s) break; } } catch {}
      try { const now = JSON.stringify(game.settings); if (now !== r.settings) { Object.assign(game.settings, JSON.parse(r.settings)); game.applyQuality?.(); } } catch {}
      p.pos.fromArray(r.pos); p.prev?.copy?.(p.pos); p.vel?.set?.(0, 0, 0); p.yaw = r.yaw; p.pitch = r.pitch; p.flying = r.flying; game.time = r.time;
      if (game.sky?.weather) Object.assign(game.sky.weather, { rain: 0, thunder: 0, flash: 0 }); return 1`);
  }
  async settle(maxMs = +(process.env.EWR_SETTLE_MAX_MS || 30000)) {   // the world has nothing in flight for 4 polls in a row (~300 ms)
    const t0 = Date.now(); let n = 0;
    while (n < 4 && Date.now() - t0 < maxMs) { await sleep(80); n = (await this.ev('const w = game.world; return (w.inbox.length === 0 && !(w.stats.inflight > 0)) ? 1 : 0').catch(() => 0)) ? n + 1 : 0; }
    return Date.now() - t0;
  }
  async run(job) {
    const out = { log: [], shots: [], ms: {} }; this.sink = { log: out.log, seen: new Map() };
    const t0 = Date.now(); clearTimeout(this.freezeT); clearTimeout(this.closeT);
    try {
      const fresh = !compat(this.key, job.key) || !this.page || job.spec.fresh || (job.spec.bootShots || []).length;
      if (fresh) { await this.boot(job, out); out.ms.boot = Date.now() - t0; out.booted = true; }
      else { if (this.frozen) await this.lifecycle('active'); await this.reset(job); if (this.bootLog.length) out.log.push(...this.bootLog.map((l) => '(boot) ' + l)); }
      out.log.push('gpu: ' + this.gpu);
      const W = job.spec.w || 1600, H = job.spec.h || 900;
      for (const s of job.spec.shots || []) {
        const ts = Date.now();
        try {
          if (s.x != null) await this.ev(`const p = game.player, y = game.world.top ? game.world.top(${+s.x}, ${+s.z}) : 80; game.command('/tp ${+s.x} ' + (y + ${s.h ?? 20}) + ' ${+s.z}'); p.flying = true; return 1`);
          else if (s.h != null) await this.ev(`game.player.flying = true; game.player.pos.y += ${+s.h}; return 1`);
          await this.ev(`const p = game.player; ${s.yaw != null ? `p.yaw = ${+s.yaw};` : ''} ${s.pitch != null ? `p.pitch = ${+s.pitch};` : ''} ${s.t != null ? `game.time = ${+s.t};` : ''} if (game.sky.weather && !${!!s.rain}) Object.assign(game.sky.weather, { rain: 0, thunder: 0, flash: 0 }); return 1`);
          const st = s.settle !== false ? await this.settle() : 0;
          // cold debshot waited 4 s + 0.8 s by default (boot noise); warm pages only need a few frames after the settle
          await sleep(s.wait ?? 150);
          if (s.js) { const r = await this.ev(s.js); if (r !== undefined && r !== null) out.log.push('js ' + s.name + ' ' + String(typeof r === 'string' ? r : JSON.stringify(r)).slice(0, 4000)); }
          await sleep(s.after ?? 50);
          const tr = Date.now();
          let png;
          if (s.canvas) { const d = await this.ev('game.render(0.016, 1); return game.renderer.domElement.toDataURL("image/png")'); png = d.split(',')[1]; }
          else png = await this.page.screenshot({ type: 'png', encoding: 'base64', optimizeForSpeed: true, clip: { x: 0, y: 0, width: W, height: H } });
          out.shots.push({ name: s.name, png });
          const fps = await this.ev('return Math.round(game.perf?.fps || game.fps || 0)').catch(() => '?');
          out.log.push(`shot ${s.name} fps ${fps} (settle ${st} ms, capture ${Date.now() - tr} ms, total ${Date.now() - ts} ms)`);
        } catch (e) { out.log.push('fail ' + s.name + ' ' + e.message.slice(0, 200)); if (/Target closed|Session closed|detached|Protocol error/.test(e.message)) throw e; }
      }
      for (const [k, n] of this.sink.seen) if (n > 1) out.log.push(`(x${n}) ${k.slice(0, 120)}`);
      out.ok = true;
    } catch (e) { out.ok = false; out.error = e.message.slice(0, 500); out.log.push('error ' + out.error); this.key = null; }
    finally { this.sink = null; }
    out.ms.slot = Date.now() - t0; out.slot = this.id; try { out.build = JSON.parse(this.key || job.key).target; } catch {} this.jobs++; this.lastUsed = Date.now();
    return out;
  }
  async stats() {
    if (!this.page || this.busy) return { id: this.id, busy: this.busy, key: this.key, frozen: this.frozen };
    const wasFrozen = this.frozen;
    if (wasFrozen) await this.lifecycle('active');
    await sleep(1000);   // a second of frames to measure
    const s = await this.ev(`const pf = game.perf, f = (pf?.frames || []).slice(-120).sort((a, b) => a - b), g = (pf?.gpu || []).slice(-30).sort((a, b) => a - b);
      const q = (a, p) => a.length ? +a[Math.min(a.length - 1, Math.floor(a.length * p))].toFixed(2) : null;
      return { fps: Math.round(game.fps), frameP50: q(f, 0.5), frameP95: q(f, 0.95), gpuP50: q(g, 0.5), gpuP95: q(g, 0.95), timerQuery: !!pf?.ext, chunks: game.world.chunks.size, calls: pf?.frameCalls, tris: pf?.frameTris, heapMB: performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null, cap: game.pacer?.cap, aq: pf?.adaptive?.level }`).catch((e) => ({ err: e.message }));
    if (wasFrozen && !this.busy) await this.lifecycle('frozen');
    return { id: this.id, key: this.key, renderer: this.gpu, boots: this.boots, jobs: this.jobs, bootMs: this.bootMs, ...s };
  }
}
const slots = Array.from({ length: SLOTS }, (_, i) => new Slot(i));

// ---------- queue ----------
const queue = [];
function dispatch() {
  for (let i = 0; i < queue.length; i++) {
    const job = queue[i];
    const idle = slots.filter((s) => !s.busy);
    if (!idle.length) return;
    // a slot already booted on this key, else the least recently used one (it boots again)
    let s = idle.find((x) => compat(x.key, job.key));
    if (!s) {   // a boot is needed anyway: boot the newest tree build, so the jobs behind this one can reuse the page
      const k = JSON.parse(job.key);
      if (k.target.startsWith('tree:') && current && k.target !== 'tree:' + current.hash) { k.target = 'tree:' + current.hash; job.key = JSON.stringify(k); job.base = baseOf(k.target); }
      s = idle.sort((a, b) => a.lastUsed - b.lastUsed)[0];
    }
    queue.splice(i--, 1); s.busy = true;
    const tq = Date.now() - job.t;
    let timer; const tmo = new Promise((_, rej) => { timer = setTimeout(() => rej(new Error('job timeout ' + job.timeout + ' ms')), job.timeout); });
    Promise.race([s.run(job), tmo]).then((out) => { out.ms.queue = tq; job.resolve(out); }, async (e) => {
      log('slot', s.id, 'watchdog:', e.message, '- relaunching chrome'); job.resolve({ ok: false, error: e.message, log: ['error ' + e.message], shots: [], ms: { queue: tq } });
      await s.kill();
    }).finally(() => { clearTimeout(timer); s.busy = false; s.scheduleFreeze(); dispatch(); prewarm(); });
  }
}
function submit(spec, base, key) {
  const n = (spec.shots || []).length;
  return new Promise((resolve) => { queue.push({ spec, base, key, t: Date.now(), resolve, timeout: spec.timeout || (330000 + n * 90000) }); dispatch(); });
}
// a new tree build: idle slots still on an older tree build boot onto it now, so the next request finds it warm
let lastSpecFor = new Map();   // slot key -> spec that booted it (for re-booting with the same seed/mode/settings)
function prewarm() {
  if (!PREWARM || queue.length || !current) return;   // off by default: with six builders editing one tree it only doubled the boots
  for (const s of slots) {
    if (s.busy || !s.key) continue;
    const k = JSON.parse(s.key); if (!k.target.startsWith('tree:') || k.target === 'tree:' + current.hash) continue;
    const spec = { ...(lastSpecFor.get(s.key) || {}), shots: [], bootShots: [], fresh: true };
    const nk = keyOf(spec, 'tree:' + current.hash);
    if (slots.some((x) => x.key === nk)) continue;
    s.busy = true;
    s.run({ spec, base: baseOf('tree:' + current.hash), key: nk, t: Date.now() }).then((o) => { lastSpecFor.set(nk, spec); log('slot', s.id, 'prewarmed', current.hash, o.ok, o.ms.slot, 'ms'); })
      .finally(() => { s.busy = false; s.scheduleFreeze(); dispatch(); });
  }
}
const keyOf = (spec, target) => JSON.stringify({ target, seed: spec.seed ?? 7, mode: spec.mode || 'creative', query: spec.query || '', settings: spec.settings || null });
const baseOf = (target) => target.startsWith('tree:') ? `http://127.0.0.1:${PORT}/b/${target.slice(5)}/` : target;

// ---------- API ----------
const body = (req) => new Promise((res, rej) => { let b = ''; req.on('data', (d) => { b += d; if (b.length > 4e6) req.destroy(); }); req.on('end', () => { try { res(b ? JSON.parse(b) : {}); } catch (e) { rej(e); } }); });
const json = (res, code, o) => { const s = JSON.stringify(o); res.writeHead(code, { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(s) }); res.end(s); };
async function handle(req, res) {
  const u = new URL(req.url, 'http://x');
  const local = req.socket.remoteAddress === '127.0.0.1' || req.socket.remoteAddress === '::ffff:127.0.0.1';
  if (u.pathname.startsWith('/b/')) { if (local) return serveStatic(req, res, u); return json(res, 403, { error: 'pages are served on loopback only' }); }
  if (u.pathname.startsWith('/api/')) { res.writeHead(204).end(); return; }   // the game's error reports / backups: dropped
  if (req.method === 'GET' && u.pathname === '/health') return json(res, 200, { ok: true, up: Math.round((Date.now() - T0) / 1000), build: current?.hash || null, queue: queue.length,
    slots: slots.map((s) => ({ id: s.id, busy: s.busy, frozen: s.frozen, chrome: !!s.browser?.connected, key: s.key, jobs: s.jobs, boots: s.boots, bootMs: s.bootMs })), rssMB: Math.round(process.memoryUsage().rss / 1048576), load: os.loadavg() });
  if (req.method === 'GET' && u.pathname === '/stats') return json(res, 200, { slots: await Promise.all(slots.map((s) => s.stats())), load: os.loadavg(), freeMB: Math.round(os.freemem() / 1048576) });
  if (req.method === 'POST' && (u.pathname === '/shot' || u.pathname === '/reload')) {
    const t0 = Date.now(); let spec;
    try { spec = await body(req); } catch (e) { return json(res, 400, { error: 'bad json: ' + e.message }); }
    const target = spec.target || 'tree'; let tgt = target, bms = 0, bcached = true;
    if (target === 'tree') {
      try { const b = await build(); tgt = 'tree:' + b.hash; bms = b.ms; bcached = b.cached; } catch (e) { return json(res, 200, { ok: false, error: e.message, log: ['error ' + e.message], shots: [] }); }
    } else if (!/^https?:\/\//.test(target)) return json(res, 400, { error: 'target must be "tree" or an http(s) url' });
    if (u.pathname === '/reload') { prewarm(); return json(res, 200, { ok: true, build: current?.hash, buildMs: bms, cached: bcached }); }
    const key = keyOf(spec, tgt); lastSpecFor.set(key, { seed: spec.seed, mode: spec.mode, query: spec.query, settings: spec.settings, w: spec.w, h: spec.h });
    const out = await submit(spec, baseOf(tgt), key);
    out.ms.build = bms; out.build ||= tgt; out.buildCached = bcached; out.ms.total = Date.now() - t0;
    log('shot', (spec.shots || []).length, 'shots', tgt.slice(0, 60), 'slot', out.slot, out.ok ? 'ok' : 'FAIL', JSON.stringify(out.ms));
    return json(res, 200, out);
  }
  json(res, 404, { error: 'POST /shot, POST /reload, GET /health, GET /stats' });
}
const server = http.createServer((req, res) => handle(req, res).catch((e) => { try { json(res, 500, { error: e.message }); } catch {} }));
server.keepAliveTimeout = 65000; server.requestTimeout = 0; server.headersTimeout = 30000;
// one listener per address; an address that is not up yet (mesh route down) is retried every 30 s
const bound = new Set();
function bindAll() {
  for (const a of BINDS) {
    if (bound.has(a)) continue;
    const s = a === BINDS[0] ? server : http.createServer(server.listeners('request')[0]);
    s.keepAliveTimeout = 65000; s.requestTimeout = 0;
    s.once('error', (e) => { if (a === BINDS[0]) { log('bind', a, e.message); process.exit(1); } });
    s.listen(PORT, a, () => { bound.add(a); log('listening', a + ':' + PORT); });
  }
}
bindAll(); setInterval(bindAll, 30000).unref();

// ---------- watchdog ----------
setInterval(async () => {
  for (const s of slots) {
    if (s.busy) continue;
    if (s.page && !s.browser?.connected) { log('slot', s.id, 'chrome gone'); s.page = null; s.key = null; continue; }
    if (!s.page || s.frozen) continue;
    const ok = await Promise.race([s.ev('return 1').then(() => true, () => false), sleep(10000).then(() => false)]);
    if (!ok && !s.busy) { log('slot', s.id, 'page hung - relaunching chrome'); await s.kill(); }
  }
}, 15000).unref();
// warm up: build the mirror if there is one and boot slot 0 on it (default spec), so the first request is warm
(async () => {
  try {
    if (fs.existsSync(path.join(MIRROR, 'index.html'))) { const b = await build(); const spec = { shots: [] }; const key = keyOf(spec, 'tree:' + b.hash); lastSpecFor.set(key, spec); await submit(spec, baseOf('tree:' + b.hash), key); }
  } catch (e) { log('warmup', e.message); }
})();
for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, async () => { log('stopping'); await Promise.all(slots.map((s) => s.kill())); process.exit(0); });
