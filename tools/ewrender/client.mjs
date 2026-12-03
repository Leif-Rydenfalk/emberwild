// The ops-1 side of ew-render (tools/ewrender/daemon.mjs on debian): tools/debshot.mjs calls warm() first and
// falls back to its cold run only when the service does not answer. Nothing is built on ops-1: the working tree is
// rsynced (deltas only, one shared ssh master connection, niced) into debian:~/ewrender/mirror under the same flock
// the daemon's bundle step takes, then POST /shot. The daemon bundles on debian only when the tree hash changed.
import fs from 'fs'; import path from 'path'; import http from 'http'; import zlib from 'zlib'; import { execFileSync } from 'child_process';

const ROOT = path.resolve(new URL('../..', import.meta.url).pathname);
const PORT = 47390;
// tailnet first (the mesh route to debian dropped 2026-11-29), then net.mesh; DEBSHOT_RENDER=http://ip:port overrides
const ROUTES = process.env.DEBSHOT_RENDER ? [[process.env.DEBSHOT_RENDER, process.env.DEBSHOT_HOST || 'debian-ts']]
  : [[`http://127.0.0.1:${PORT}`, 'debian-ts'], [`http://127.0.0.1:${PORT}`, 'debian']];
const SSH = ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=8', '-o', 'ServerAliveInterval=15', '-o', 'ControlMaster=auto', '-o', `ControlPath=${process.env.HOME}/.ssh/cm-ewr-%r@%h`, '-o', 'ControlPersist=900'];
const SYNC = ['index.html', 'style.css', 'aetherplant.html', 'vendor', 'mods', 'assets'];   // what the page loads besides the bundle (src is bundled here on ops-1)

// always settles: one ref'd overall timer (a socket-only timeout let the event loop drain with the await pending),
// and a response or socket that closes without 'end' rejects
function req(base, method, p, body, timeoutMs) {
  return new Promise((res, rej) => {
    let done = false; const fin = (f, v) => { if (done) return; done = true; clearTimeout(t); f(v); };
    const t = setTimeout(() => { fin(rej, new Error('timeout after ' + timeoutMs + ' ms')); try { r.destroy(); } catch {} }, timeoutMs);
    const u = new URL(p, base), data = body ? Buffer.from(JSON.stringify(body)) : null;
    const r = http.request(u, { method, headers: { 'Accept-Encoding': 'gzip', ...(data ? { 'Content-Type': 'application/json', 'Content-Length': data.length } : {}) } }, (rs) => {
      const chunks = []; rs.on('data', (c) => chunks.push(c));
      rs.on('end', () => { try { let b = Buffer.concat(chunks); if (rs.headers['content-encoding'] === 'gzip') b = zlib.gunzipSync(b); fin(res, { status: rs.statusCode, body: JSON.parse(b.toString()) }); } catch (e) { fin(rej, e); } });
      rs.on('aborted', () => fin(rej, new Error('response aborted'))); rs.on('error', (e) => fin(rej, e));
      rs.on('close', () => fin(rej, new Error('response closed before end')));
    });
    r.on('error', (e) => fin(rej, e)); r.on('close', () => setImmediate(() => fin(rej, new Error('connection closed'))));
    if (data) r.write(data); r.end();
  });
}
// POST /shot as an NDJSON stream: onLine(obj) for every line as it arrives (each shot the moment it is captured).
// Resolves { status, body } where body is the final 'done' line, or the plain JSON body of a refusal (busy, bad spec).
const NOKA = new http.Agent({ keepAlive: false });
function shotStream(base, body, timeoutMs, onLine) {
  return new Promise((res, rej) => {
    let done = false, got = 0, responded = false; const fin = (f, v) => { if (done) return; done = true; clearTimeout(t); f(v); };
    const t = setTimeout(() => { fin(rej, Object.assign(new Error('timeout after ' + timeoutMs + ' ms'), { got })); try { r.destroy(); } catch {} }, timeoutMs);
    const data = Buffer.from(JSON.stringify(body));
    // agent without keep-alive: Node 24's global agent turns TCP keep-alive probes on, and on the loaded tailnet a few
    // lost probes killed the idle stream (the service writes nothing between 'queued' and the first shot) with
    // "read ETIMEDOUT" (soak 2026-11-30, QA flight 2026-12-03); without probes an idle socket just waits for the data
    const r = http.request(new URL('/shot', base), { agent: NOKA, method: 'POST', headers: { Accept: 'application/x-ndjson', 'Accept-Encoding': 'gzip', 'Content-Type': 'application/json', 'Content-Length': data.length } }, (rs) => {
      responded = true;
      // the request's own 'close' fires while a streamed response is still arriving: only the response decides from here
      rs.on('close', () => setTimeout(() => fin(rej, Object.assign(new Error('response closed before done'), { got })), 5000));
      const src = rs.headers['content-encoding'] === 'gzip' ? rs.pipe(zlib.createGunzip()) : rs;
      if (!/ndjson/.test(rs.headers['content-type'] || '')) {   // a refusal or error: one JSON body
        const ch = []; src.on('data', (c) => ch.push(c)); src.on('end', () => { try { fin(res, { status: rs.statusCode, body: JSON.parse(Buffer.concat(ch).toString()) }); } catch (e) { fin(rej, e); } }); src.on('error', (e) => fin(rej, e)); return;
      }
      let buf = '', last = null;
      src.on('data', (c) => { buf += c; let i; while ((i = buf.indexOf('\n')) >= 0) { const line = buf.slice(0, i); buf = buf.slice(i + 1); if (!line) continue; let o; try { o = JSON.parse(line); } catch { continue; } got++; if (o.t === 'done') last = o; else onLine(o); } });
      src.on('end', () => last ? fin(res, { status: rs.statusCode, body: last }) : fin(rej, Object.assign(new Error('stream ended before done'), { got })));
      src.on('error', (e) => fin(rej, Object.assign(e, { got }))); rs.on('aborted', () => fin(rej, Object.assign(new Error('response aborted'), { got })));
    });
    r.on('error', (e) => fin(rej, Object.assign(e, { got }))); r.on('close', () => { if (!responded) setImmediate(() => fin(rej, Object.assign(new Error('connection closed'), { got }))); });
    r.write(data); r.end();
  });
}
export async function pick() {
  const tries = ROUTES.map(([base, host]) => req(base, 'GET', '/health', null, 4000).then((r) => { if (r.status !== 200 || !r.body.ok) throw new Error('unhealthy'); return { base, host, health: r.body }; }));
  const got = await Promise.allSettled(tries);   // the mesh route first when it answers: it carried 2 MB in 49 s, Tailscale > 120 s
  const ok = got.filter((g) => g.status === 'fulfilled').map((g) => g.value);
  return ok.find((o) => o.host === 'debian') || ok[0] || null;
}
export function sync(host) {
  const t = Date.now();
  const have = SYNC.filter((f) => fs.existsSync(path.join(ROOT, f)));
  execFileSync('nice', ['-n', '10', 'rsync', '-a', '-z', '--compress-level=1', '--delete', '--relative', '--rsync-path=flock ewrender/mirror.lock rsync', '-e', 'ssh ' + SSH.join(' '), ...have, `${host}:ewrender/mirror/`],
    { cwd: ROOT, stdio: ['ignore', 'ignore', 'inherit'], timeout: 900000 });
  return Date.now() - t;
}
// Bundle on ops-1 (debian took 80 s at load 110): tools/ewrender/build.mjs on the working tree, niced, under a flock so
// builders share one build; cached by source hash in _iter/ewr-builds (an unchanged tree costs one directory walk).
export function buildLocal() {
  const out = path.join(ROOT, '_iter', 'ewr-builds'); fs.mkdirSync(out, { recursive: true });
  const r = execFileSync('nice', ['-n', '10', 'flock', path.join(out, '.lock'), process.execPath, path.join(ROOT, 'tools/ewrender/build.mjs'), ROOT, out], { cwd: ROOT, stdio: ['ignore', 'pipe', 'inherit'], timeout: 600000 }).toString();
  return JSON.parse(r.trim().split('\n').pop());
}
// upload a build: only files that differ from the build the service runs now (hard links for the rest), then the assets
export function upload(host, b, current) {
  const t = Date.now(), rs = ['-a', '-z', '--compress-level=6', '-e', 'ssh ' + SSH.join(' ')];
  execFileSync('nice', ['-n', '10', 'rsync', ...rs, ...(current ? [`--link-dest=~/ewrender/builds/${current}`] : []), b.dir + '/', `${host}:ewrender/builds/.up-${b.hash}/`], { stdio: ['ignore', 'ignore', 'inherit'], timeout: 900000 });
  const have = SYNC.filter((f) => fs.existsSync(path.join(ROOT, f)));
  execFileSync('nice', ['-n', '10', 'rsync', ...rs, '--delete', '--relative', '--rsync-path=flock ewrender/mirror.lock rsync', ...have, `${host}:ewrender/mirror/`], { cwd: ROOT, stdio: ['ignore', 'ignore', 'inherit'], timeout: 900000 });
  return Date.now() - t;
}
// returns the exit code: 0 the service ran the spec (PNGs written, log printed), 75 busy (try again later), 1 failed
export async function warm(specPath, outDir, url) {
  const t0 = Date.now();
  const svc = await pick(); if (!svc) { console.error('debshot: ew-render not reachable on debian (tailnet or mesh); try again in a minute'); return 1; }
  const spec = JSON.parse(fs.readFileSync(specPath, 'utf8'));
  let syncMs = 0;
  // build epochs: the service says whether a new build is due (every 4 min, or when nobody waits); only then build + upload
  let target = url, buildMs = 0;
  if (url === 'local') {
    target = 'tree:any';
    try {
      const ep = (await req(svc.base, 'GET', '/epoch', null, 15000)).body;
      if (ep.due || ep.alone || !ep.current) {
        const tb = Date.now(); const b = buildLocal(); buildMs = Date.now() - tb;
        if (b.hash !== ep.current) { syncMs = upload(svc.host, b, ep.current); target = 'build:' + b.hash; console.log(`build ${b.hash} on ops-1 in ${buildMs} ms${b.cached ? ' (cached)' : ''}, uploaded in ${syncMs} ms`); }
      }
    } catch (e) {
      // the shared tree does not bundle right now (often someone else's half-done edit): the esbuild error is printed
      // above; shoot the service's current build so other builders keep moving, and say so loudly
      console.error('debshot: BUILD FAILED on ops-1 (' + e.message.split('\n')[0].slice(0, 200) + ')');
      if (!svc.health?.build) return 1;
      console.error('debshot: WARNING: these shots come from the previous build ' + svc.health.build + ', not your working tree');
    }
  }
  const n = (spec.shots || []).length;
  let r;
  // one job per caller: the foreman lane name, else the spec's directory (each builder shoots from its own scratch dir)
  const caller = process.env.FOREMAN_NAME || process.env.DEBSHOT_CALLER || path.dirname(path.resolve(specPath));
  const body = { ...spec, caller, target }, tmo = spec.timeout || (420000 + n * 60000);
  fs.mkdirSync(outDir, { recursive: true });
  let nShots = 0;
  const onLine = (o) => {   // each shot is written the moment it arrives
    if (o.t !== 'shot') return;
    const f = path.join(outDir, `${o.name}.${o.ext || 'png'}`), b = Buffer.from(o.data, 'base64'); fs.writeFileSync(f, b); nShots++;
    console.log(`got ${path.basename(f)} (${Math.round(b.length / 1024)} KB) at ${Date.now() - t0} ms`);
  };
  try { r = await shotStream(svc.base, body, tmo, onLine); }
  catch (e) {   // the service restarting (an update) drops the connection before anything came back: wait for it, retry once
    if (e.got) { console.error('debshot: ew-render stream broke after', e.got, 'lines:', e.message); return 1; }
    console.error('debshot: ew-render request failed:', e.message, '- retrying once');
    let up = null; for (let i = 0; i < 30 && !up; i++) { await new Promise((z) => setTimeout(z, 2000)); up = await pick(); }
    if (!up) return 1;
    try { r = await shotStream(up.base, body, tmo, onLine); } catch (e2) { console.error('debshot: ew-render request failed again:', e2.message); return 1; }
  }
  const o = r.body;
  if (o?.busy) { console.error('debshot: BUSY -', o.error, '- try again in a minute'); return 75; }
  if (r.status !== 200) { console.error('debshot: ew-render', r.status, JSON.stringify(o).slice(0, 300)); return 1; }
  for (const l of o.log || []) console.log(l);
  for (const sh of o.shots || []) onLine({ t: 'shot', ...sh, ext: sh.ext || 'png', data: sh.data || sh.png });
  // the service's own trouble (watchdog, dead Chrome) -> cold run; the game's trouble (did not reach play, page errors) is the answer
  if (!o.ok) console.error('debshot: ew-render job failed (' + o.error + ')');
  console.log(`warm: ${nShots} shots in ${Date.now() - t0} ms (ops-1 build ${buildMs}, upload ${syncMs}, debian build ${o.ms?.build ?? 0}${o.buildCached === false ? ' new bundle' : ''}, queue ${o.ms?.queue ?? 0}, boot ${o.ms?.boot ?? 0}, slot ${o.ms?.slot ?? 0}) on ${svc.host} slot ${o.slot}`);
  console.log('shots in', path.resolve(outDir));
  return o.ok ? 0 : 1;
}
// node tools/debshot.mjs --install: copy tools/ewrender to debian:~/ewrender, (re)install the unit, restart it
export async function install() {
  const host = process.env.DEBSHOT_HOST || (await pick())?.host || 'debian-ts', dir = path.join(ROOT, 'tools/ewrender');
  execFileSync('rsync', ['-a', '-e', 'ssh ' + SSH.join(' '), ...['daemon.mjs', 'build.mjs', 'ew-render.service'].map((f) => path.join(dir, f)), `${host}:ewrender/`], { stdio: 'inherit' });
  // the debian-wide Chrome cap: chrome-sem.cjs next to the cold path's puppeteer, hooked into its launch()
  execFileSync('rsync', ['-a', '-e', 'ssh ' + SSH.join(' '), path.join(dir, 'chrome-sem.cjs'), path.join(dir, 'puppeteer-hook.cjs'), `${host}:ewshot/`], { stdio: 'inherit' });
  execFileSync('ssh', [...SSH, host, `f=~/ewshot/node_modules/puppeteer-core/lib/cjs/puppeteer/puppeteer-core.js; [ -f $f.orig ] || cp $f $f.orig; cat $f.orig ~/ewshot/puppeteer-hook.cjs > $f.new && mv $f.new $f`], { stdio: 'inherit' });
  execFileSync('ssh', [...SSH, host, `cd ~/ewrender && ( [ -d node_modules/esbuild ] && [ -d node_modules/puppeteer-core ] || ( [ -f package.json ] || echo '{"name":"ewrender","private":true,"type":"module"}' > package.json; npm i --no-audit --no-fund esbuild@0.24.0 puppeteer-core@23.11.1 ) ) && mkdir -p ~/ewrender/mirror ~/ewrender/builds ~/.config/systemd/user && touch ~/ewrender/mirror.lock && cp ew-render.service ~/.config/systemd/user/ && export XDG_RUNTIME_DIR=/run/user/$(id -u) && systemctl --user daemon-reload && systemctl --user enable ew-render >/dev/null 2>&1; systemctl --user restart ew-render && sleep 2 && systemctl --user is-active ew-render`], { stdio: 'inherit' });
}
