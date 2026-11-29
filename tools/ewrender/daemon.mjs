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
// the debian-wide Chrome cap (chrome-sem.cjs, installed next to the cold path's puppeteer in ~/ewshot): every slot holds a permit
const sem = createRequire(path.join(os.homedir(), 'ewshot', 'package.json'))('./chrome-sem.cjs');
const PORT = +(process.env.EWR_PORT || 47390);
const BINDS = (process.env.EWR_BIND || '127.0.0.1,127.0.0.1,127.0.0.1').split(',');
const SLOTS = +(process.env.EWR_SLOTS || 2);   // the unit sets 1 while debian has < 1 GB free (a game page is ~1.4 GB)
const MIRROR = path.join(HERE, 'mirror'), BUILDS = path.join(HERE, 'builds');
const CHROME = process.env.EWR_CHROME || '/usr/bin/google-chrome';
const FREEZE_MS = +(process.env.EWR_FREEZE_MS || 20000);
const T0 = Date.now();
const NEAR = +(process.env.EWR_NEAR || 4), DEF_W = 1600, DEF_H = 900;   // full size and quality; the spec's settings as given (Leif: no lighter shots)
const MIN_AVAIL_MB = +(process.env.EWR_MIN_AVAIL_MB || 1600), QUEUE_MAX = +(process.env.EWR_QUEUE_MAX || 4);
const IDLE_CLOSE_MS = +(process.env.EWR_IDLE_CLOSE_MS || 900000), PREWARM = process.env.EWR_PREWARM === '1';
const KEEP_DBS = ['ew-gencache', 'ew-lod'];   // caches kept across boots (everything else is deleted per boot)
const RECYCLE_MB = +(process.env.EW_RECYCLE_MB || 1400);
const availMB = () => { try { return Math.round(+fs.readFileSync('/proc/meminfo', 'utf8').match(/MemAvailable:\s+(\d+)/)[1] / 1024); } catch { return 99999; } };
// image format: JPEG q92 by default at the full spec size (5-8x fewer bytes than PNG over the slow debian -> ops-1 link);
// "format": "png" (spec or shot) when exact pixels matter (diff tests), "webp" (q95) also works
const fmtOf = (spec, s = {}) => { const f = String(s.format || spec.format || 'jpeg').toLowerCase().replace('jpg', 'jpeg'); const type = ['png', 'webp', 'jpeg'].includes(f) ? f : 'jpeg';
  return { type, ext: type === 'jpeg' ? 'jpg' : type, quality: type === 'png' ? undefined : +(s.quality || spec.quality || (type === 'webp' ? 95 : 92)) }; };
const shotOpts = (f) => ({ type: f.type, encoding: 'base64', optimizeForSpeed: false, ...(f.quality ? { quality: f.quality } : {}) });
// RSS of this Chrome's processes by type (MB), from /proc
function chromeRSS(browser) {
  const root = browser?.process()?.pid; if (!root) return null; const by = {};
  try {
    const kids = (pid) => { try { return fs.readFileSync(`/proc/${pid}/task/${pid}/children`, 'utf8').trim().split(/\s+/).filter(Boolean).map(Number); } catch { return []; } };
    const walk = (pid) => { let cmd = ''; try { cmd = fs.readFileSync(`/proc/${pid}/cmdline`, 'utf8'); } catch { return; }
      const t = (cmd.match(/--type=([a-z-]+)/) || [, 'browser'])[1]; let rss = 0; try { rss = +fs.readFileSync(`/proc/${pid}/status`, 'utf8').match(/VmRSS:\s+(\d+)/)[1] / 1024; } catch {}
      by[t] = Math.round((by[t] || 0) + rss); for (const k of kids(pid)) walk(k); };
    walk(root);
  } catch {}
  return by;
}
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
  if (b.target === 'tree:any') return a.target.startsWith('tree:');   // coalesced job: any tree page will do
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
    try { const src = treeHash(); if (fs.existsSync(path.join(BUILDS, src, 'index.html'))) { const hash = path.basename(fs.realpathSync(path.join(BUILDS, src))); setCurrent(hash); return { ...current, ms: Date.now() - t0, cached: true }; } } catch {}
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
  '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', '--mute-audio',
  // memory diet, same picture: one renderer process for all tabs, a capped JS heap, no browser features a shot never uses
  '--renderer-process-limit=1', '--js-flags=--max-old-space-size=1536', '--disable-extensions', '--disable-component-update', '--disable-sync',
  '--disable-background-networking', '--disable-default-apps', '--no-first-run', '--disable-breakpad', '--disable-dev-shm-usage',
  '--disable-features=Translate,MediaRouter,OptimizationHints,AutofillServerCommunication,CertificateTransparencyComponentUpdater,InterestFeedContentSuggestions,CalculateNativeWinOcclusion,BackForwardCache,DialMediaRouteProvider,GlobalMediaControls,HardwareMediaKeyHandling,SpareRendererForSitePerProcess'];
class Slot {
  constructor(id) { this.id = id; this.browser = null; this.ctx = null; this.page = null; this.key = null; this.busy = false; this.frozen = false; this.lastUsed = 0; this.jobs = 0; this.boots = 0; this.sink = null; this.bootLog = []; this.freezeT = null; this.vp = null; }
  note(k, text) {   // each distinct error / warning once per job, with a count (a shader error repeats every frame)
    const s = this.sink; if (!s) return; const key = k + text.slice(0, 160); const n = (s.seen.get(key) || 0) + 1; s.seen.set(key, n); if (n === 1) s.log.push(k + ': ' + text.slice(0, 1200));
  }
  async launch() {
    await this.kill();
    const avail = availMB();
    if (avail < MIN_AVAIL_MB) { const e = new Error(`busy: debian has ${avail} MB available (< ${MIN_AVAIL_MB} MB), not starting Chrome`); e.busy = true; throw e; }
    // the profile persists across relaunches: the game's IndexedDB generation and LOD caches (ew-gencache, ew-lod) live
    // there, so a pose shot once before streams from cache instead of generating again; saves are wiped per boot
    const dir = path.join(HERE, `profile-${this.id}`); for (const f of ['SingletonLock', 'SingletonSocket', 'SingletonCookie']) fs.rmSync(path.join(dir, f), { force: true });
    if (!this.permit) { this.permit = await sem.acquire({ label: 'ew-render slot ' + this.id, only: this.id }); log('slot', this.id, 'chrome permit', this.permit.slot); }
    this.browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', protocolTimeout: 120000, userDataDir: dir, args: ARGS });
    this.browser.on('disconnected', () => { if (this.browser) { stats.crashes++; log('slot', this.id, 'chrome disconnected'); } this.browser = null; this.page = null; this.key = null; this.permit?.release(); this.permit = null; });
    log('slot', this.id, 'chrome up pid', this.browser.process()?.pid);
  }
  async kill() {
    const b = this.browser; this.browser = null; this.page = null; this.ctx = null; this.key = null; this.frozen = false; this.pending = null; this.prewarming = false;
    if (!b) return;
    const pid = b.process()?.pid;
    await Promise.race([b.close().catch(() => {}), sleep(5000)]);
    try { if (pid) process.kill(pid, 'SIGKILL'); } catch {}
    this.permit?.release(); this.permit = null;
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
  // Chrome gives its 1.4-2.8 GB back after 15 idle minutes; the next request boots it again (warm profile: caches survive)
  clearTimeout(this.closeT); this.closeT = setTimeout(() => { if (!this.busy && this.browser) { log('slot', this.id, 'idle: closing chrome'); this.kill(); } }, IDLE_CLOSE_MS); }
  ev(js) { return this.page.evaluate(`(async function(){ ${js} })()`); }
  // a streaming client (NDJSON) gets each shot the moment it is captured; otherwise it rides in the final JSON
  emitShot(job, out, shot) { if (job.emit) { job.emit({ t: 'shot', ...shot }); out.sent = (out.sent || 0) + 1; } else out.shots.push(shot); }

  // boot the game for `job` in a new tab; every store but the caches is wiped first, so no save, setting or mod
  // leaks between boots (as a cold run's fresh profile); bootShots run against the navigation clock
  // boot the game for `job` in a new tab; every store but the caches is wiped first, so no save, setting or mod leaks
  // between boots (as a cold run's fresh profile). bootShots run against the navigation clock.
  // bg: boot beside the current page (same Chrome, no extra permit) and adopt it at the start of the next job, so jobs
  // keep running on the old page meanwhile and never wait on a boot (prewarm after a rebuild)
  async boot(job, out, bg = false) {
    if (!this.browser?.connected) await this.launch();
    const t0 = Date.now(), tm = {};
    if (!bg) { if (this.page) await Promise.race([this.page.close().catch(() => {}), sleep(5000)]); if (this.pending) { await this.pending.page.close().catch(() => {}); this.pending = null; } this.page = null; this.key = null; this.frozen = false; await sleep(300); }
    { const avail = availMB(); if (avail < MIN_AVAIL_MB) { const e = new Error(`busy: debian has ${avail} MB available (< ${MIN_AVAIL_MB} MB), not booting the game`); e.busy = true; throw e; } }
    const p = await this.browser.newPage();
    const ev = (js) => p.evaluate(`(async function(){ ${js} })()`);
    try {
      const origin = new URL(job.base).origin, c = await p.createCDPSession();
      await c.send('Storage.clearDataForOrigin', { origin, storageTypes: 'cookies,local_storage,cache_storage,service_workers,file_systems,websql' });
      await c.send('IndexedDB.enable').catch(() => {});
      for (const db of ['emberwild', 'ew-mods', 'ew-packs', 'emberwild-imported', 'ew-structures']) await c.send('IndexedDB.deleteDatabase', { securityOrigin: origin, databaseName: db }).catch(() => {});
      await c.detach();
    } catch (e) { log('slot', this.id, 'clear storage', e.message); }
    tm.clear = Date.now() - t0;
    if (!bg) { this.page = p; this.crashed = false; }
    const W = job.spec.w || DEF_W, H = job.spec.h || DEF_H; await p.setViewport({ width: W, height: H });
    const bgLog = [], note = (k, t) => { if (this.page === p) this.note(k, t); else if (bgLog.length < 40) bgLog.push(k + ': ' + t.slice(0, 1200)); };
    p.on('pageerror', (e) => note('PAGEERROR', e.stack || e.message));
    p.on('error', (e) => { stats.crashes++; log('slot', this.id, 'page crashed:', e.message, 'available', availMB(), 'MB'); note('PAGECRASH', e.message); if (this.page === p) { this.key = null; this.crashed = true; } if (this.pending?.page === p) this.pending = null; });
    p.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') note(m.type(), m.text()); });
    await p.evaluateOnNewDocument(() => { addEventListener('error', (e) => console.error('UNCAUGHT', e.error?.stack || e.message)); addEventListener('unhandledrejection', (e) => console.error('UNHANDLED', e.reason?.stack || String(e.reason))); });
    const q = `?autoplay&seed=${job.spec.seed ?? 7}&mode=${job.spec.mode || 'creative'}${job.spec.query || ''}`;
    await p.goto(job.base.replace(/\/?$/, '/') + q, { waitUntil: 'domcontentloaded', timeout: 300000 });
    const navT = Date.now(); tm.dcl = navT - t0;
    const bootShots = (job.spec.bootShots || []).map((e) => (async () => {
      const [ms, js, nm] = Array.isArray(e) ? e : [e]; const d = navT + ms - Date.now(); if (d > 0) await sleep(d);
      try { if (js) out.log.push('bootjs ' + ms + ' ' + String(await ev(js).catch((x) => 'ERR ' + x.message)).slice(0, 2000));
        const f = fmtOf(job.spec); this.emitShot(job, out, { name: `boot-${String(ms).padStart(5, '0')}${nm ? '-' + nm : ''}`, ext: f.ext, data: await p.screenshot(shotOpts(f)) }); out.log.push('bootshot ' + ms);
      } catch (x) { out.log.push('bootshot fail ' + ms + ' ' + x.message.slice(0, 80)); }
    })());
    // ready = the game says playable (player unfrozen); the first shot's near-ring settle (<= 3 s) covers the rest.
    // Waiting for 20+ ready columns took 18 s longer than the game's own playable mark on a loaded box.
    let ok = false;
    for (let i = 0; i < 3000 && !ok; i++) { ok = await ev('return !!(window.game && game.playing && game.player && !game.player.frozen)').catch(() => false); if (!ok) await sleep(100); }
    tm.playable = Date.now() - t0;
    out.log.push((ok ? 'playing' : 'did not reach play') + ' after ' + (Date.now() - navT) + ' ms');
    await Promise.all(bootShots);
    if (!ok) { if (bg) p.close().catch(() => {}); throw new Error('game did not reach play'); }
    out.log.push('boot: ' + await ev('return JSON.stringify({ main: window.__ewBoot, perf: game.perf?.boot, workers: game.world?.stats?.boot, lod: (() => { const l = game.lod?.perfSample?.(); return l && { tCover: l.tCover, tFull: l.tFull }; })(), ttfr: game.world?.stats?.ttfr })').catch((e) => 'n/a ' + e.message));
    const gpu = await ev('const gl = game.renderer.getContext(); const d = gl.getExtension("WEBGL_debug_renderer_info"); return d ? gl.getParameter(d.UNMASKED_RENDERER_WEBGL) : "?"').catch(() => '?');
    try { const c = await p.createCDPSession(); await c.send('HeapProfiler.collectGarbage'); await c.detach(); } catch {}
    const mem = await ev(`const m = performance.memory, i = game.renderer.info; let tex = 0, texMB = 0; try { game.scene?.traverse?.(() => {}); } catch {}
      return { heapMB: m ? Math.round(m.usedJSHeapSize / 1048576) : null, heapTotalMB: m ? Math.round(m.totalJSHeapSize / 1048576) : null, geometries: i.memory.geometries, textures: i.memory.textures, programs: i.programs?.length, chunks: game.world.chunks.size, cols: game.world.cols?.size, sections: game.world.stats?.sections }`).catch((e) => ({ err: e.message }));
    mem.chromeMB = chromeRSS(this.browser); this.mem = mem;
    out.log.push('memory at boot: ' + JSON.stringify(mem)); log('slot', this.id, 'memory at boot', JSON.stringify(mem));
    // what the reset between jobs returns to: spawn pose, time, settings
    await ev('const p = game.player; window.__ewr = { pos: p.pos.toArray(), yaw: p.yaw, pitch: p.pitch, flying: p.flying, time: game.time, settings: JSON.stringify(game.settings) }; return 1');
    const bootLog = [...bgLog, ...out.log.filter((l) => /^(PAGEERROR|error|warning|UNCAUGHT|UNHANDLED)/.test(l))];
    tm.total = Date.now() - t0;
    log('slot', this.id, bg ? 'prewarmed beside the live page' : 'booted', job.key.slice(0, 120), JSON.stringify(tm));
    this.lastBoot = tm;
    const state = { page: p, key: job.key, gpu, bootLog, vp: W + 'x' + H, ms: tm.total };
    if (bg) {   // park it frozen until the next job adopts it
      try { const c = await p.createCDPSession(); await c.send('Page.setWebLifecycleState', { state: 'frozen' }); await c.detach(); state.frozen = true; } catch {}
      this.pending = state; if (!this.busy) await this.swapIn(); return true;
    }
    this.adopt(state); return true;
  }
  adopt(st) { this.page = st.page; this.key = st.key; this.gpu = st.gpu; this.bootLog = st.bootLog; this.vp = st.vp; this.bootMs = st.ms; this.boots++; this.crashed = false; this.frozen = !!st.frozen; }
  // a prewarmed page is ready: switch to it (between jobs only) and close the old one
  async swapIn() {
    const st = this.pending; if (!st) return false; this.pending = null;
    if (st.page.isClosed()) return false;
    const old = this.page; this.adopt(st); if (old && old !== st.page) old.close().catch(() => {});
    log('slot', this.id, 'swapped to prewarmed page', st.key.slice(0, 80)); return true;
  }
  async reset(job) {
    const W = job.spec.w || DEF_W, H = job.spec.h || DEF_H;
    if (this.vp !== W + 'x' + H) { await this.page.setViewport({ width: W, height: H }); this.vp = W + 'x' + H; }
    await this.ev(`const r = window.__ewr, p = game.player; if (!r) return 0;
      try { while (game.ui?.screen && !game.ui.screen.titleScreen) { const s = game.ui.screen; game.ui.close(); if (game.ui.screen === s) break; } } catch {}
      try { const want = Object.assign(JSON.parse(r.settings), ${JSON.stringify(job.spec.settings || {})}); if (JSON.stringify(game.settings) !== JSON.stringify(Object.assign({}, game.settings, want)) || ${!!job.spec.settings}) { Object.assign(game.settings, JSON.parse(r.settings), want); (game.applySettings || game.applyQuality)?.call(game); } } catch {}
      p.pos.fromArray(r.pos); p.prev?.copy?.(p.pos); p.vel?.set?.(0, 0, 0); p.yaw = r.yaw; p.pitch = r.pitch; p.flying = r.flying; game.time = r.time;
      if (game.sky?.weather) Object.assign(game.sky.weather, { rain: 0, thunder: 0, flash: 0 }); return 1`);
  }
  // settle on the near ring only: every column within NEAR (4) columns of the camera is ready, two polls in a row; hard cap 3 s. Far streaming (render distance 8-12 at a few fps on a loaded box) never
  // settles, so waiting on the whole world cost the full cap on every shot.
  async settle(maxMs = +(process.env.EWR_SETTLE_MAX_MS || 3000)) {
    const t0 = Date.now(); let n = 0;
    const js = `const w = game.world, p = game.player.pos, cx = Math.floor(p.x) >> 4, cz = Math.floor(p.z) >> 4, R = ${NEAR};
      for (let dx = -R; dx <= R; dx++) for (let dz = -R; dz <= R; dz++) if (dx * dx + dz * dz <= R * R && !w.chunks.has(w.key(cx + dx, cz + dz))) return 0;
      return 1`;   // a ready column is meshed; the upload inbox never drains while far rings stream, so it is not waited for
    while (n < 2 && Date.now() - t0 < maxMs && !this.crashed) { await sleep(50); n = (await this.ev(js).catch(() => 0)) ? n + 1 : 0; }
    return Date.now() - t0;
  }
  async run(job) {
    const out = { log: [], shots: [], ms: {} }; this.sink = { log: out.log, seen: new Map() };
    const t0 = Date.now(); clearTimeout(this.freezeT); clearTimeout(this.closeT);
    try {
      if (this.pending && compat(this.pending.key, job.key)) await this.swapIn();
      const fresh = !compat(this.key, job.key) || !this.page || job.spec.fresh || (job.spec.bootShots || []).length;
      if (fresh) {
        { const k = JSON.parse(job.key); if (k.target === 'tree:any' && current) { k.target = 'tree:' + current.hash; job.key = JSON.stringify(k); job.base = baseOf(k.target); } }
        await this.boot(job, out); out.ms.boot = Date.now() - t0; out.booted = true;
        if (job.spec.settings) await this.reset(job);
      }
      else { if (this.frozen) await this.lifecycle('active'); await this.reset(job); if (this.bootLog.length) out.log.push(...this.bootLog.map((l) => '(boot) ' + l)); }
      out.log.push('gpu: ' + this.gpu);
      const W = job.spec.w || DEF_W, H = job.spec.h || DEF_H;
      for (const s of job.spec.shots || []) {
        if (this.crashed) throw new Error('page crashed (renderer killed, likely out of memory)');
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
          const f = fmtOf(job.spec, s); let data;
          if (s.canvas) { const d = await this.ev(`game.render(0.016, 1); return game.renderer.domElement.toDataURL("image/${f.type}"${f.quality ? ', ' + f.quality / 100 : ''})`); data = d.split(',')[1]; }
          else data = await this.page.screenshot({ ...shotOpts(f), clip: { x: 0, y: 0, width: W, height: H } });
          this.emitShot(job, out, { name: s.name, ext: f.ext, data });
          const fps = await this.ev('return Math.round(game.perf?.fps || game.fps || 0)').catch(() => '?');
          out.log.push(`shot ${s.name} fps ${fps} (settle ${st} ms, capture ${Date.now() - tr} ms, total ${Date.now() - ts} ms)`);
        } catch (e) { out.log.push('fail ' + s.name + ' ' + e.message.slice(0, 200)); if (this.crashed || /Target closed|Session closed|detached|Protocol error|crashed/.test(e.message)) throw e; }
      }
      for (const [k, n] of this.sink.seen) if (n > 1) out.log.push(`(x${n}) ${k.slice(0, 120)}`);
      out.ok = true;
    } catch (e) { out.ok = false; out.error = e.message.slice(0, 500); if (e.busy) out.busy = true; out.log.push('error ' + out.error); this.key = null; }
    finally { this.sink = null; }
    out.ms.slot = Date.now() - t0; out.slot = this.id; try { out.build = JSON.parse(this.key || job.key).target; } catch {} this.jobs++; this.lastUsed = Date.now();
    // memory recycle: a warm page grew to 2.2-2.9 GB on 2026-11-29 and thrashed debian (load 230+); past the cap the
    // slot's Chrome is closed after the job and the next job boots fresh
    { const by = chromeRSS(this.browser), tot = Object.values(by).reduce((a, b) => a + b, 0); if ((by.renderer || 0) > RECYCLE_MB || availMB() < MIN_AVAIL_MB) { log('slot', this.id, 'recycling chrome: renderer', by.renderer, 'MB, total', tot, 'MB, available', availMB(), 'MB'); setTimeout(() => this.kill().catch(() => {}), 0); } }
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
// one daemon per host (a second copy would take the cold path's Chrome permit): hold ~/.cache/ew-chrome-sem/daemon.lock
{ const { spawnSync } = await import('child_process'); fs.mkdirSync(sem.DIR, { recursive: true });
  const c = spawn('flock', ['-n', '-E', '75', path.join(sem.DIR, 'daemon.lock'), 'sh', '-c', 'echo ok; exec cat >/dev/null'], { stdio: ['pipe', 'pipe', 'ignore'] });
  const ok = await new Promise((r) => { c.stdout.once('data', () => r(true)); c.on('exit', () => r(false)); });
  if (!ok) { log('another ew-render daemon holds', path.join(sem.DIR, 'daemon.lock'), '- exiting'); process.exit(0); }
  c.unref(); c.stdout.destroy(); globalThis.__ewrLock = c; }
// the daemon holds at most MAX-1 permits (one stays free for the publisher's gate and cold runs)
const slots = Array.from({ length: Math.max(1, Math.min(SLOTS, sem.MAX - 1)) }, (_, i) => new Slot(i));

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
    queue.splice(i--, 1); s.busy = true; running.set(job.caller, (running.get(job.caller) || 0) + 1);
    const tq = Date.now() - job.t;
    let timer; const tmo = new Promise((_, rej) => { timer = setTimeout(() => rej(new Error('job timeout ' + job.timeout + ' ms')), job.timeout); });
    Promise.race([s.run(job), tmo]).then((out) => { out.ms.queue = tq; job.resolve(out); }, async (e) => {
      log('slot', s.id, 'watchdog:', e.message, '- relaunching chrome'); job.resolve({ ok: false, error: e.message, log: ['error ' + e.message], shots: [], ms: { queue: tq } });
      await s.kill();
    }).finally(() => { clearTimeout(timer); const r = (running.get(job.caller) || 1) - 1; if (r > 0) running.set(job.caller, r); else running.delete(job.caller); s.busy = false; s.scheduleFreeze(); dispatch(); prewarm(); });
  }
}
// bounded: at most QUEUE_MAX (4) jobs waiting in all and 1 per caller (waiting or running); beyond that 'busy' at once
const running = new Map();   // caller -> jobs running
function admit(caller) {
  if (queue.length >= QUEUE_MAX) return `busy: ${queue.length} jobs already waiting (max ${QUEUE_MAX})`;
  if (queue.some((j) => j.caller === caller) || running.get(caller)) return `busy: caller ${caller} already has a job queued or running (max 1)`;
  return null;
}
function submit(spec, base, key, caller = '?', emit = null) {
  const n = (spec.shots || []).length;
  // per shot: settle <= 3 s + waits + capture; a job never holds the page for long
  return new Promise((resolve) => { queue.push({ spec, base, key, caller, emit, t: Date.now(), resolve, timeout: spec.timeout || (150000 + n * 30000) }); dispatch(); });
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
// a rebuild made a newer tree build: boot it beside the live page (memory permitting) and swap at the next job boundary
function bgPrewarm() {
  if (!current) return;
  for (const s of slots) {
    if (!s.browser?.connected || !s.key || s.prewarming) continue;
    const k = JSON.parse(s.key); if (!k.target.startsWith('tree:') || k.target === 'tree:' + current.hash) continue;
    if (s.pending && JSON.parse(s.pending.key).target === 'tree:' + current.hash) continue;
    const avail = availMB(); if (avail < PREWARM_MIN_MB) { log('slot', s.id, 'no prewarm: only', avail, 'MB available; the next fresh job reloads in place'); continue; }
    const spec = { ...(lastSpecFor.get(s.key) || { seed: k.seed, mode: k.mode, query: k.query, settings: k.settings }), shots: [], bootShots: [] };
    const tgt = 'tree:' + current.hash, key = JSON.stringify({ ...k, target: tgt });
    s.prewarming = true;
    s.boot({ spec, base: baseOf(tgt), key }, { log: [], shots: [] }, true).then(() => lastSpecFor.set(key, spec), (e) => log('slot', s.id, 'prewarm failed:', e.message)).finally(() => { s.prewarming = false; });
  }
}
const PREWARM_MIN_MB = +(process.env.EWR_PREWARM_MIN_MB || 2560);   // the old page closes right after the swap
// keep the 3 newest uploaded builds plus whatever a page is on
function pruneBuilds() {
  try {
    const keep = new Set([current?.hash, ...slots.flatMap((x) => [x.key, x.pending?.key]).filter(Boolean).map((k) => JSON.parse(k).target.slice(5))]);
    const all = fs.readdirSync(BUILDS).filter((d) => /^[0-9a-f]{12}$/.test(d) && !fs.lstatSync(path.join(BUILDS, d)).isSymbolicLink()).map((d) => [d, fs.statSync(path.join(BUILDS, d)).mtimeMs]).sort((a, b) => b[1] - a[1]);
    for (const [d] of all.slice(3)) if (!keep.has(d)) fs.rmSync(path.join(BUILDS, d), { recursive: true, force: true });
    for (const d of fs.readdirSync(BUILDS)) { const f = path.join(BUILDS, d); if ((d.startsWith('.up-') || d.includes('.tmp-')) && Date.now() - fs.statSync(f).mtimeMs > 30 * 60e3) fs.rmSync(f, { recursive: true, force: true }); else if (fs.lstatSync(f).isSymbolicLink() && !fs.existsSync(f)) fs.rmSync(f); }
  } catch (e) { log('prune', e.message); }
}
const REBUILD_MS = +(process.env.EWR_REBUILD_MS || 240000); let lastBuildAt = 0;   // build epoch: 4 min
// spec.settings are not part of the key: they are applied live per job (game.applySettings, as the options screen does)
const stats = { jobs: 0, boots: 0, waits: [], crashes: 0 };
const pct = (a, p) => { if (!a.length) return null; const b = [...a].sort((x, y) => x - y); return b[Math.min(b.length - 1, Math.floor(b.length * p))]; }, med = (a) => pct(a, 0.5);
const keyOf = (spec, target) => JSON.stringify({ target, seed: spec.seed ?? 7, mode: spec.mode || 'creative', query: spec.query || '', settings: null });
const baseOf = (target) => target === 'tree:any' ? `http://127.0.0.1:${PORT}/b/${current?.hash}/` : target.startsWith('tree:') ? `http://127.0.0.1:${PORT}/b/${target.slice(5)}/` : target;

// ---------- API ----------
const body = (req) => new Promise((res, rej) => { let b = ''; req.on('data', (d) => { b += d; if (b.length > 4e6) req.destroy(); }); req.on('end', () => { try { res(b ? JSON.parse(b) : {}); } catch (e) { rej(e); } }); });
import zlib from 'zlib';
let gzipOK = false;
const json = (res, code, o) => {
  const s = JSON.stringify(o);
  if (res.req?.headers['accept-encoding']?.includes('gzip') && s.length > 4096) { const z = zlib.gzipSync(s, { level: 6 }); res.writeHead(code, { 'Content-Type': 'application/json', 'Content-Encoding': 'gzip', 'Content-Length': z.length }); return res.end(z); }
  res.writeHead(code, { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(s) }); res.end(s);
};
async function handle(req, res) {
  const u = new URL(req.url, 'http://x');
  const local = req.socket.remoteAddress === '127.0.0.1' || req.socket.remoteAddress === '::ffff:127.0.0.1';
  if (u.pathname.startsWith('/b/')) { if (local) return serveStatic(req, res, u); return json(res, 403, { error: 'pages are served on loopback only' }); }
  if (u.pathname.startsWith('/api/')) { res.writeHead(204).end(); return; }   // the game's error reports / backups: dropped
  if (req.method === 'GET' && u.pathname === '/health') return json(res, 200, { ok: true, jobsPerBoot: stats.boots ? +(stats.jobs / stats.boots).toFixed(2) : null, crashes: stats.crashes, availMB: availMB(), memAtBoot: slots[0]?.mem || null, jobs: stats.jobs, boots: stats.boots, waitP50: med(stats.waits), waitP90: pct(stats.waits, 0.9), up: Math.round((Date.now() - T0) / 1000), build: current?.hash || null, queue: queue.length,
    slots: slots.map((s) => ({ id: s.id, busy: s.busy, frozen: s.frozen, chrome: !!s.browser?.connected, key: s.key, jobs: s.jobs, boots: s.boots, bootMs: s.bootMs })), rssMB: Math.round(process.memoryUsage().rss / 1048576), load: os.loadavg() });
  // GET /eval?slot=0&js=... : run read-only js in a slot's page right now, even mid-job (diagnostics: world stream state)
  if (req.method === 'GET' && u.pathname === '/eval') { const sl = slots[+(u.searchParams.get('slot') || 0)]; if (!sl?.page) return json(res, 200, { error: 'no page' });
    try { return json(res, 200, { r: await Promise.race([sl.ev(u.searchParams.get('js') || 'return 1'), sleep(10000).then(() => 'timeout')]) }); } catch (e) { return json(res, 200, { error: e.message }); } }
  // GET /epoch: is a rebuild due (4-min epoch, or nobody waiting)? Clients build on ops-1 and upload only then.
  if (req.method === 'GET' && u.pathname === '/epoch') { const alone = queue.length === 0 && slots.every((x) => !x.busy);
    return json(res, 200, { due: !current || Date.now() - lastBuildAt >= REBUILD_MS, alone, current: current?.hash || null, ageS: current ? Math.round((Date.now() - lastBuildAt) / 1000) : null }); }
  if (req.method === 'GET' && u.pathname === '/stats') return json(res, 200, { slots: await Promise.all(slots.map((s) => s.stats())), load: os.loadavg(), freeMB: Math.round(os.freemem() / 1048576) });
  if (req.method === 'POST' && (u.pathname === '/shot' || u.pathname === '/reload')) {
    const t0 = Date.now(); let spec;
    try { spec = await body(req); } catch (e) { return json(res, 400, { error: 'bad json: ' + e.message }); }
    const caller = String(spec.caller || req.socket.remoteAddress).slice(0, 200);
    if (u.pathname === '/shot') { const why = admit(caller); if (why) { log('refused', caller, why); return json(res, 429, { ok: false, busy: true, error: why, queue: queue.length }); } }
    const target = spec.target || 'tree'; let tgt = target, bms = 0, bcached = true;
    // "fresh" jumps the epoch / forces a reload only when the requester is alone; otherwise it shares the live page
    const alone = queue.length === 0 && slots.every((x) => !x.busy);
    let freshNote = false; if (spec.fresh === true && !alone) { spec.fresh = false; freshNote = true; }
    const fresh = spec.fresh === true;
    if (/^build:[0-9a-f]{12}$/.test(target)) {   // built on ops-1 and rsynced into builds/.up-<hash> (or already there)
      const h = target.slice(6), dir = path.join(BUILDS, h), up = path.join(BUILDS, '.up-' + h);
      try { if (!fs.existsSync(path.join(dir, 'index.html')) && fs.existsSync(path.join(up, 'index.html'))) fs.renameSync(up, dir); } catch {}
      if (!fs.existsSync(path.join(dir, 'index.html'))) return json(res, 400, { error: 'build ' + h + ' not uploaded' });
      const prev = current?.hash; setCurrent(h); lastBuildAt = Date.now(); pruneBuilds();
      tgt = 'tree:' + h; bcached = h === prev;
      if (!(alone || fresh)) { if (h !== prev) bgPrewarm(); tgt = 'tree:any'; }
    } else if (target === 'tree:any') { if (!current) return json(res, 400, { error: 'no build yet: upload one (build:<hash>)' }); tgt = 'tree:any';
    } else if (target === 'tree') {
      // otherwise the job takes whatever tree page is live, and a newer build boots beside it in the background
      // build epochs: rebuild at most every 4 min, or at once when nobody is waiting and the tree changed; "fresh" jumps
      // the epoch only when the requester would be alone in the queue
      let due = fresh || !current || Date.now() - lastBuildAt >= REBUILD_MS || u.pathname === '/reload';
      if (!due && alone) { try { const src = treeHash(); const real = fs.existsSync(path.join(BUILDS, src)) ? path.basename(fs.realpathSync(path.join(BUILDS, src))) : null; due = real !== current.hash; } catch {} }
      if (due) {
        try {
          const prev = current?.hash; const b = await build(); lastBuildAt = Date.now(); tgt = 'tree:' + b.hash; bms = b.ms; bcached = b.cached;
          // alone: this job takes the new build itself (one reload, nobody else waits); otherwise the new epoch boots in
          // the background beside the live page and the jobs keep going on the current one
          if (b.hash !== prev && !(alone || fresh)) bgPrewarm();
          if (!(alone || fresh)) tgt = 'tree:any';
        } catch (e) { return json(res, 200, { ok: false, error: e.message, log: ['error ' + e.message], shots: [] }); }
      } else tgt = 'tree:any';
    } else if (!/^https?:\/\//.test(target)) return json(res, 400, { error: 'target must be "tree" or an http(s) url' });
    if (u.pathname === '/reload') { bgPrewarm(); return json(res, 200, { ok: true, build: current?.hash, buildMs: bms, cached: bcached }); }
    const key = keyOf(spec, tgt); lastSpecFor.set(key, { seed: spec.seed, mode: spec.mode, query: spec.query, settings: spec.settings, w: spec.w, h: spec.h });
    // NDJSON stream (Accept: application/x-ndjson): {"t":"queued"}, one {"t":"shot",name,ext,data} line per shot as it is
    // captured, then {"t":"done",ok,log,ms,...}; gzip with a sync flush after every line
    let emit = null, z = null;
    if ((req.headers.accept || '').includes('application/x-ndjson')) {
      const gz = (req.headers['accept-encoding'] || '').includes('gzip');
      res.writeHead(200, { 'Content-Type': 'application/x-ndjson', ...(gz ? { 'Content-Encoding': 'gzip' } : {}), 'Cache-Control': 'no-store' });
      if (gz) { z = zlib.createGzip({ level: 6 }); z.pipe(res); }
      const w = z || res;
      emit = (o) => { w.write(JSON.stringify(o) + '\n'); if (z) z.flush(zlib.constants.Z_SYNC_FLUSH); };
      emit({ t: 'queued', queue: queue.length, build: tgt });
    }
    const out = await submit(spec, baseOf(tgt), key, caller, emit);
    out.ms.build = bms; out.build ||= tgt; out.buildCached = bcached; out.ms.total = Date.now() - t0;
    if (freshNote) out.log.push('note: "fresh" ignored: other jobs are waiting, so this one shares the live page (build epoch)');
    if (current && out.build && out.build !== 'tree:' + current.hash && out.build.startsWith('tree:')) out.log.push(`note: shot on build ${out.build.slice(5)}; the newest tree build ${current.hash} is booting beside it ("fresh": true waits for it)`);
    if (!out.busy) { stats.jobs++; if (out.booted) stats.boots++; stats.waits.push((out.ms.queue || 0) + (out.ms.boot || 0)); if (stats.waits.length > 500) stats.waits.shift(); }
    log('shot', (spec.shots || []).length, 'shots', tgt.slice(0, 60), 'slot', out.slot, out.ok ? 'ok' : 'FAIL', JSON.stringify(out.ms), out.booted ? 'BOOT' : '', `jobs/boot ${stats.boots ? (stats.jobs / stats.boots).toFixed(2) : '-'}`);
    if (emit) { emit({ t: 'done', ...out, shots: undefined }); (z || res).end(); return; }
    return json(res, out.busy ? 503 : 200, out);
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

// ---------- reaper: per-run dirs of the cold path (only the gate lane makes them now) older than 30 min ----------
setInterval(() => {
  const d = path.join(os.homedir(), 'ewshot'); try {
    for (const f of fs.readdirSync(d)) { if (!/^run-/.test(f)) continue; const p = path.join(d, f); try { if (Date.now() - fs.statSync(p).mtimeMs > 30 * 60e3) { fs.rmSync(p, { recursive: true, force: true }); log('reaped', p); } } catch {} }
  } catch {}
}, 5 * 60e3).unref();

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
// (no warm-up boot at start: Chrome starts on the first request and closes after 5 idle minutes)
for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, async () => { log('stopping'); await Promise.all(slots.map((s) => s.kill())); process.exit(0); });
