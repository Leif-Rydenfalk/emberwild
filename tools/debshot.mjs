// GPU screenshots of the game rendered on debian (real GPU, Chrome), driven from ops-1.
// From ops-1:  node tools/debshot.mjs <spec.json> <outDir> [url]
//   With no url the working tree (index.html, style.css, src, vendor, mods, assets, core) is rsynced to
//   debian:~/ewshot/tree and served there by python3 http.server on 127.0.0.1: the ops-1 dev server over the
//   tailnet gave ~75 KB/s under load and the page never reached DOMContentLoaded in 5 minutes. Pass a url to
//   shoot something else, e.g. https://play.ce-net.com/emberwild/ for the live build.
// spec.json: { "seed": 7, "mode": "creative", "w": 1600, "h": 900, "settings": {...}, "shots": [
//   { "name": "vista", "x": 0, "z": 0, "h": 30, "yaw": 0.4, "pitch": -0.2, "t": 6000, "wait": 6000,
//     "js": "optional code run before the shot, e.g. game.ui.openInventory?.()", "canvas": false } ] }
// x/z omitted = stay where the player is; "canvas": true grabs only the WebGL canvas, otherwise the whole page (UI included).
// "settle": false skips the wait for the world to finish streaming before the shot (fly scripts: shoot mid-stream);
// a shot's js return value is printed (js NAME ...), so a probe can report game.world stats or renderer.info.
// Runs itself on debian over ssh (Host debian), copies the PNGs back to outDir and prints console errors.
// Warm runs (all builders) write NAME.jpg (JPEG q92) unless the spec or shot says "format": "png" (exact pixels) or "webp".
import fs from 'fs'; import path from 'path'; import { execFileSync } from 'child_process'; import { createRequire } from 'module';

const REMOTE = process.env.DEBSHOT_REMOTE === '1';
const ARGV = process.argv.slice(2);
if (!REMOTE && ARGV[0] === '--install') { await (await import('./ewrender/client.mjs')).install(); process.exit(0); }
let [specPath, outDir, url = 'local'] = ARGV.filter((a) => a !== '--cold');
if (!specPath || !outDir) { console.error('usage: node tools/debshot.mjs <spec.json> <outDir> [url]   |   node tools/debshot.mjs --install'); process.exit(2); }

// Builders always go warm: the ew-render service on debian (tools/ewrender/daemon.mjs) keeps the game booted in a GPU
// Chrome; this rsyncs the tree's changed files into its mirror and POSTs the spec. Only a DEBSHOT_LOCK lane (the
// publisher's boot gate, shooting a release URL from a cold boot) takes the cold path below. --cold and DEBSHOT_COLD are
// ignored (lead 2026-11-29: cold runs from every builder at once overloaded debian). No fallback: when the service is
// busy, low on memory or unreachable the run says so and exits non-zero (try again in a minute).
const COLD = !!process.env.DEBSHOT_LOCK;
if (!REMOTE && !COLD) {
  if (ARGV.includes('--cold') || process.env.DEBSHOT_COLD === '1') console.error('debshot: --cold is gate-only now; running warm');
  process.exit(await (await import('./ewrender/client.mjs')).warm(specPath, outDir, url));
}

if (!REMOTE) {
  const run = `ewshot/run-${Date.now().toString(36)}`;
  // debian over net.mesh (Host debian), else over Tailscale (Host debian-ts): the mesh route dropped overnight 2026-11-29
  // and every run hung on ssh, so pick a host that answers within 6 s
  const HOST = process.env.DEBSHOT_HOST || ['debian', 'debian-ts'].find((h) => { try { execFileSync('ssh', ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=6', h, 'true'], { stdio: 'ignore', timeout: 15000 }); return true; } catch { return false; } });
  if (!HOST) { console.error('debian unreachable over mesh and tailscale'); process.exit(3); }
  const ssh = (cmd, opts = {}) => execFileSync('ssh', ['-o', 'BatchMode=yes', '-o', 'ServerAliveInterval=15', HOST, cmd], { stdio: ['ignore', 'pipe', 'inherit'], timeout: 1800000, ...opts }).toString();
  ssh(`mkdir -p ~/${run} ~/ewshot/tree`);
  if (url === 'local') {   // a production bundle of the working tree (one main.js instead of ~500 modules: boots in seconds)
    // one shared bundle for every builder, rebuilt at most every 3 min under a lock: seven runs each building their own
    // bundle at once helped drive ops-1 into swap thrash (2026-11-29, load 228). DEBSHOT_FRESH=1 forces a rebuild.
    const root = path.resolve(new URL('..', import.meta.url).pathname), shared = path.join(root, '_iter', 'shot-shared');
    execFileSync('flock', [path.join(root, '_iter', '.shot-build.lock'), 'sh', '-c',
      `s=${shared}/version.txt; if [ "$DEBSHOT_FRESH" = 1 ] || [ ! -f "$s" ] || [ $(( $(date +%s) - $(stat -c %Y "$s") )) -gt 180 ]; then rm -rf ${shared} && V=shot-shared nice -n 19 npm run iter >/dev/null && date > "$s"; fi`],
      { cwd: root, stdio: ['ignore', 'ignore', 'inherit'], timeout: 900000 });
    execFileSync('rsync', ['-azL', '--delete', shared + '/', `${HOST}:${run}/tree/`], { stdio: ['ignore', 'inherit', 'inherit'], timeout: 1800000 });
    execFileSync('rsync', ['-az', '--delete', path.join(root, 'assets') + '/', `${HOST}:${run}/tree/assets/`], { stdio: ['ignore', 'inherit', 'inherit'], timeout: 1800000 });
  }
  execFileSync('scp', ['-q', new URL(import.meta.url).pathname, specPath, `${HOST}:${run}/`]);
  // the remote run streams straight to this terminal (a page error repeated every frame once overflowed execFileSync's buffer)
  execFileSync('ssh', ['-o', 'BatchMode=yes', '-o', 'ServerAliveInterval=15', HOST, `cd ~/ewshot && find ~/ewshot -maxdepth 1 -name 'run-*' -mmin +30 -exec rm -rf {} + 2>/dev/null; L1=${process.env.DEBSHOT_LOCK || "$HOME/ewshot/.lock"}; RUN() { env DEBSHOT_REMOTE=1 DEBSHOT_TREE=$HOME/${run}/tree nice -n 10 node ~/${run}/debshot.mjs ~/${run}/${path.basename(specPath)} ~/${run}/out '${url}'; }; flock -n -E 75 $L1 bash -c "$(declare -f RUN); RUN"; r=$?; if [ $r = 75 ]; then flock -n -E 75 $L1.2 bash -c "$(declare -f RUN); RUN"; r=$?; [ $r = 75 ] && flock $L1 bash -c "$(declare -f RUN); RUN"; fi`], { stdio: ['ignore', 'inherit', 'inherit'], timeout: 1800000 });
  fs.mkdirSync(outDir, { recursive: true });
  execFileSync('scp', ['-q', '-r', `${HOST}:${run}/out/.`, outDir]);
  ssh(`rm -rf ~/${run}`);
  console.log('shots in', path.resolve(outDir));
  process.exit(0);
}

const require = createRequire(path.join(process.env.HOME, 'ewshot', 'package.json'));
let srv = null;
if (url === 'local') {   // serve the synced tree here on debian (loopback: no tailnet bandwidth in the loop)
  const { spawn } = await import('child_process');
  // a port another service already holds answered with its own page (a sign-in screen, 2026-11-29): our server must be the
  // one answering, so the tree's index.html must come back byte-identical, else try another port
  const tree = process.env.DEBSHOT_TREE || path.join(process.env.HOME, 'ewshot', 'tree'), want = fs.readFileSync(path.join(tree, 'index.html'), 'utf8');
  process.on('exit', () => { try { srv?.kill(); } catch {} });
  for (let attempt = 0; attempt < 8; attempt++) {
    const port = 18800 + Math.floor(Math.random() * 150);
    srv = spawn('python3', ['-m', 'http.server', String(port), '--bind', '127.0.0.1', '--directory', tree], { stdio: 'ignore' });
    url = `http://127.0.0.1:${port}/`;
    let ok = false;
    for (let i = 0; i < 50 && !ok; i++) { try { const r = await fetch(url + 'index.html'); if (r.ok) { ok = (await r.text()) === want; if (!ok) break; } } catch {} if (!ok) await new Promise(r => setTimeout(r, 200)); }
    if (ok) break;
    try { srv.kill(); } catch {} console.log('port', port, 'taken by another server, trying another');
  }
}
const puppeteer = require('puppeteer-core');
const spec = JSON.parse(fs.readFileSync(specPath, 'utf8'));
fs.mkdirSync(outDir, { recursive: true });
const W = spec.w || 1600, H = spec.h || 900;
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', protocolTimeout: 1800000,
  args: ['--no-sandbox', '--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=gl-egl', '--enable-webgl', `--window-size=${W},${H}`] });
const p = await b.newPage(); await p.setViewport({ width: W, height: H });
// each distinct error / warning is printed once with a count at the end (a shader error repeats every frame)
const seen = new Map(), note = (k, text) => { const key = k + text.slice(0, 160); const n = (seen.get(key) || 0) + 1; seen.set(key, n); if (n === 1) console.log(k + ':', text.slice(0, 1200)); };
p.on('pageerror', (e) => note('PAGEERROR', e.stack || e.message));
p.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') note(m.type(), m.text()); });
// uncaught errors and rejections with their stack (pageerror often carries only the message)
await p.evaluateOnNewDocument(() => { addEventListener('error', (e) => console.error('UNCAUGHT', e.error?.stack || e.message)); addEventListener('unhandledrejection', (e) => console.error('UNHANDLED', e.reason?.stack || String(e.reason))); });
// spec.settings are merged into whatever the game saves itself (never replaces the whole settings object)
if (spec.settings) await p.evaluateOnNewDocument((s) => { try { const o = JSON.parse(localStorage.getItem('ew-settings') || '{}'); localStorage.setItem('ew-settings', JSON.stringify(Object.assign(o, s))); } catch {} }, spec.settings);
const q = `?autoplay&seed=${spec.seed ?? 7}&mode=${spec.mode || 'creative'}${spec.query || ''}`;
process.on('exit', () => { try { b.process()?.kill('SIGKILL'); } catch {} });   // never leave a Chrome behind on debian (one Chrome at a time)
await p.goto(url.replace(/\/?$/, '/') + q, { waitUntil: 'domcontentloaded', timeout: 300000 });   // the game boots after DOMContentLoaded; 'load' can wait on audio / fonts for minutes
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ev = (js) => p.evaluate(`(async function(){ ${js} })()`);
// spec.bootShots: [ms after navigation, ...]: page screenshots during boot (boot-NNNNN.png), taken alongside the wait below
const navT = Date.now();
// an entry may be [ms, js, name]: js runs in the page first (its return value is printed), e.g. hide a layer for one shot
const bootShots = (spec.bootShots || []).map((e) => (async () => {
  const [ms, js, nm] = Array.isArray(e) ? e : [e]; const d = navT + ms - Date.now(); if (d > 0) await sleep(d);
  try { if (js) console.log('bootjs', ms, String(await ev(js).catch((x) => 'ERR ' + x.message)).slice(0, 2000)); await p.screenshot({ path: path.join(outDir, `boot-${String(ms).padStart(5, '0')}${nm ? '-' + nm : ''}.png`) }); console.log('bootshot', ms); } catch (x) { console.log('bootshot fail', ms, x.message.slice(0, 80)); }
})());
let ok = false;
for (let i = 0; i < 150 && !ok; i++) { ok = await ev('return !!(window.game && game.playing && game.world.chunks.size > 20)').catch(() => false); if (!ok) await sleep(2000); }
console.log(ok ? 'playing' : 'did not reach play', 'after', Date.now() - navT, 'ms');
await Promise.all(bootShots);
// the boot timeline: main phases (window.__ewBoot, perf boot), workers (world.stats.boot), LOD cover
console.log('boot:', await ev('return JSON.stringify({ main: window.__ewBoot, perf: game.perf?.boot, workers: game.world?.stats?.boot, lod: game.lod?.perfSample?.() && { tCover: game.lod.perfSample().tCover, tFull: game.lod.perfSample().tFull }, ttfr: game.world?.stats?.ttfr })').catch((e) => 'n/a ' + e.message));
console.log('gpu:', await ev('const gl = game.renderer.getContext(); const d = gl.getExtension("WEBGL_debug_renderer_info"); return d ? gl.getParameter(d.UNMASKED_RENDERER_WEBGL) : "?"').catch(() => '?'));
const settle = async () => { let n = 0; for (let i = 0; i < 40 && n < 3; i++) { await sleep(1500); n = (await ev('const w = game.world; return (w.inbox.length === 0 && !(w.stats.inflight > 0)) ? 1 : 0').catch(() => 0)) ? n + 1 : 0; } };
for (const s of spec.shots || []) {
  try {
    if (s.x != null) await ev(`const p = game.player, y = game.world.top ? game.world.top(${s.x}, ${s.z}) : 80; game.command('/tp ${s.x} ' + (y + ${s.h ?? 20}) + ' ${s.z}'); p.flying = true; return 1`);
    else if (s.h != null) await ev(`game.player.flying = true; game.player.pos.y += ${s.h}; return 1`);
    await ev(`const p = game.player; ${s.yaw != null ? `p.yaw = ${s.yaw};` : ''} ${s.pitch != null ? `p.pitch = ${s.pitch};` : ''} ${s.t != null ? `game.time = ${s.t};` : ''} if (game.sky.weather && !${!!s.rain}) Object.assign(game.sky.weather, { rain: 0, thunder: 0, flash: 0 }); return 1`);
    if (s.settle !== false) await settle(); await sleep(s.wait ?? 4000);
    if (s.js) { const r = await ev(s.js); if (r !== undefined && r !== null) console.log('js', s.name, String(typeof r === 'string' ? r : JSON.stringify(r)).slice(0, 4000)); }
    await sleep(s.after ?? 800);
    const file = path.join(outDir, `${s.name}.png`);
    if (s.canvas) { const d = await ev('game.render(0.016, 1); return game.renderer.domElement.toDataURL("image/png")'); fs.writeFileSync(file, Buffer.from(d.split(',')[1], 'base64')); }
    else await p.screenshot({ path: file });
    console.log('shot', s.name, 'fps', await ev('return Math.round(game.perf?.fps || 0)').catch(() => '?'));
  } catch (e) { console.log('fail', s.name, e.message.slice(0, 200)); }
}
for (const [k, n] of seen) if (n > 1) console.log(`(x${n}) ${k.slice(0, 120)}`);
await b.close();
if (srv) srv.kill();
