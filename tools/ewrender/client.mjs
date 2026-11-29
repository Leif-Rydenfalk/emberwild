// The ops-1 side of ew-render (tools/ewrender/daemon.mjs on debian): tools/debshot.mjs calls warm() first and
// falls back to its cold run only when the service does not answer. Nothing is built on ops-1: the working tree is
// rsynced (deltas only, one shared ssh master connection, niced) into debian:~/ewrender/mirror under the same flock
// the daemon's bundle step takes, then POST /shot. The daemon bundles on debian only when the tree hash changed.
import fs from 'fs'; import path from 'path'; import http from 'http'; import { execFileSync } from 'child_process';

const ROOT = path.resolve(new URL('../..', import.meta.url).pathname);
const PORT = 47390;
// tailnet first (the mesh route to debian dropped 2026-11-29), then net.mesh; DEBSHOT_RENDER=http://ip:port overrides
const ROUTES = process.env.DEBSHOT_RENDER ? [[process.env.DEBSHOT_RENDER, process.env.DEBSHOT_HOST || 'debian-ts']]
  : [[`http://127.0.0.1:${PORT}`, 'debian-ts'], [`http://127.0.0.1:${PORT}`, 'debian']];
const SSH = ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=8', '-o', 'ServerAliveInterval=15', '-o', 'ControlMaster=auto', '-o', `ControlPath=${process.env.HOME}/.ssh/cm-ewr-%r@%h`, '-o', 'ControlPersist=900'];
const SYNC = ['index.html', 'style.css', 'aetherplant.html', 'src', 'vendor', 'mods', 'assets'];

function req(base, method, p, body, timeoutMs) {
  return new Promise((res, rej) => {
    const u = new URL(p, base), data = body ? Buffer.from(JSON.stringify(body)) : null;
    const r = http.request(u, { method, headers: data ? { 'Content-Type': 'application/json', 'Content-Length': data.length } : {} }, (rs) => {
      const chunks = []; rs.on('data', (c) => chunks.push(c)); rs.on('end', () => { try { res({ status: rs.statusCode, body: JSON.parse(Buffer.concat(chunks).toString()) }); } catch (e) { rej(e); } });
    });
    r.setTimeout(timeoutMs, () => r.destroy(new Error('timeout after ' + timeoutMs + ' ms'))); r.on('error', rej); if (data) r.write(data); r.end();
  });
}
export async function pick() {
  const tries = ROUTES.map(([base, host]) => req(base, 'GET', '/health', null, 4000).then((r) => { if (r.status !== 200 || !r.body.ok) throw new Error('unhealthy'); return { base, host, health: r.body }; }));
  try { return await Promise.any(tries); } catch { return null; }
}
export function sync(host) {
  const t = Date.now();
  const have = SYNC.filter((f) => fs.existsSync(path.join(ROOT, f)));
  execFileSync('nice', ['-n', '10', 'rsync', '-a', '-z', '--compress-level=1', '--delete', '--relative', '--rsync-path=flock ewrender/mirror.lock rsync', '-e', 'ssh ' + SSH.join(' '), ...have, `${host}:ewrender/mirror/`],
    { cwd: ROOT, stdio: ['ignore', 'ignore', 'inherit'], timeout: 900000 });
  return Date.now() - t;
}
// returns true when the service ran the spec (PNGs written, log printed), false to fall back to the cold run
export async function warm(specPath, outDir, url) {
  const t0 = Date.now();
  const svc = await pick(); if (!svc) { console.error('debshot: ew-render not reachable'); return false; }
  const spec = JSON.parse(fs.readFileSync(specPath, 'utf8'));
  let syncMs = 0;
  if (url === 'local') { try { syncMs = sync(svc.host); } catch (e) { console.error('debshot: rsync to the render mirror failed:', e.message.slice(0, 200)); return false; } }
  const n = (spec.shots || []).length;
  let r;
  const body = { ...spec, target: url === 'local' ? 'tree' : url }, tmo = spec.timeout || (420000 + n * 100000);
  try { r = await req(svc.base, 'POST', '/shot', body, tmo); }
  catch (e) {   // the service restarting (an update) drops the connection: wait for it once instead of a 3-minute cold run
    console.error('debshot: ew-render request failed:', e.message, '- retrying once');
    let up = null; for (let i = 0; i < 30 && !up; i++) { await new Promise((z) => setTimeout(z, 2000)); up = await pick(); }
    if (!up) return false;
    try { r = await req(up.base, 'POST', '/shot', body, tmo); } catch (e2) { console.error('debshot: ew-render request failed again:', e2.message); return false; }
  }
  const o = r.body;
  if (r.status !== 200) { console.error('debshot: ew-render', r.status, JSON.stringify(o).slice(0, 300)); return false; }
  for (const l of o.log || []) console.log(l);
  fs.mkdirSync(outDir, { recursive: true });
  for (const s of o.shots || []) fs.writeFileSync(path.join(outDir, `${s.name}.png`), Buffer.from(s.png, 'base64'));
  // the service's own trouble (watchdog, dead Chrome) -> cold run; the game's trouble (did not reach play, page errors) is the answer
  if (!o.ok && /job timeout|Target closed|Session closed|disconnected|Protocol error|Navigation timeout|net::ERR/.test(o.error || '')) { console.error('debshot: ew-render failed (' + o.error + ')'); return false; }
  console.log(`warm: ${(o.shots || []).length} shots in ${Date.now() - t0} ms (sync ${syncMs}, build ${o.ms?.build ?? 0}${o.buildCached === false ? ' new bundle' : ''}, queue ${o.ms?.queue ?? 0}, boot ${o.ms?.boot ?? 0}, slot ${o.ms?.slot ?? 0}) on ${svc.host} slot ${o.slot}`);
  console.log('shots in', path.resolve(outDir));
  return true;
}
// node tools/debshot.mjs --install: copy tools/ewrender to debian:~/ewrender, (re)install the unit, restart it
export async function install() {
  const host = process.env.DEBSHOT_HOST || (await pick())?.host || 'debian-ts', dir = path.join(ROOT, 'tools/ewrender');
  execFileSync('rsync', ['-a', '-e', 'ssh ' + SSH.join(' '), ...['daemon.mjs', 'build.mjs', 'ew-render.service'].map((f) => path.join(dir, f)), `${host}:ewrender/`], { stdio: 'inherit' });
  execFileSync('ssh', [...SSH, host, `cd ~/ewrender && ( [ -d node_modules/esbuild ] && [ -d node_modules/puppeteer-core ] || ( [ -f package.json ] || echo '{"name":"ewrender","private":true,"type":"module"}' > package.json; npm i --no-audit --no-fund esbuild@0.24.0 puppeteer-core@23.11.1 ) ) && mkdir -p ~/ewrender/mirror ~/ewrender/builds ~/.config/systemd/user && touch ~/ewrender/mirror.lock && cp ew-render.service ~/.config/systemd/user/ && export XDG_RUNTIME_DIR=/run/user/$(id -u) && systemctl --user daemon-reload && systemctl --user enable ew-render >/dev/null 2>&1; systemctl --user restart ew-render && sleep 2 && systemctl --user is-active ew-render`], { stdio: 'inherit' });
}
