// One-command graphics screenshots (Leif 2026-12-03: "taking screenshots and iterating on graphics and new versions
// takes very quickly"). The working tree's graphics-only mode (index.html?gfx, src/gfx.js) rendered by the gfx server
// on debian's GPU (tools/gfx/server.mjs): no build, no queue, the page and its generation cache stay warm.
//   node tools/gfxshot.mjs [cam ...] [--against REF] [--seed 7] [--w 1280 --h 720] [--out DIR] [--query k=v&..] [--fresh]
//     cam      a preset (spawn castle forest vista night far, src/gfx.js GFX_CAMS) or x,y,z,yaw,pitch[,time] (y "_" = above
//              the ground); default: castle
//     --against REF   the same cams on a git ref (a commit, tag, HEAD~3, v0.53.139's commit ...), and A|B side by side
//     --setup FILE  JS run in the page after each cam's ground is in (window.game, window.ewgfx): place blocks to look at
//     --fresh  reload the page even when the URL is the same (default: reload, so a changed file is always live)
//     --prof   also write <cam>.cpuprofile: the page's main thread over the fps window (node bench/cpuprof.mjs it)
//     --keep   reuse the open page without reloading (fastest: only pose + render)
//     --tree REF   the A side is a git ref instead of the working tree (four lanes edit the tree at once: a lane builds a
//              commit of HEAD + its own files, `git commit-tree` with a temporary GIT_INDEX_FILE, and shoots that)
// Writes <out>/<label>/<cam>.png (+ <cam>-ab.png with --against) and prints per shot: ready, fps, p95, render ms,
// GPU ms by pass, triangles, plus the sync, load and playable times. Default out: _iter/gfx (git-ignored).
import fs from 'fs'; import path from 'path'; import { execFileSync, spawnSync } from 'child_process';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const HOST = process.env.EWGFX_HOST || 'debian', PORT = 8899, REMOTE = 'ewgfx';
const argv = process.argv.slice(2), opt = {}, cams = [];
for (let i = 0; i < argv.length; i++) { const a = argv[i]; if (a.startsWith('--')) { const k = a.slice(2); if (['fresh', 'keep', 'prof'].includes(k)) opt[k] = true; else opt[k] = argv[++i]; } else cams.push(a); }
if (!cams.length) cams.push('castle');
const T = {}, t = (k, t0) => { T[k] = Date.now() - t0; };
const ssh = (cmd, input) => { const r = spawnSync('ssh', ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=10', HOST, cmd], { input, maxBuffer: 1 << 30, encoding: input === undefined ? 'utf8' : 'utf8' }); if (r.status !== 0) throw new Error(`ssh ${HOST}: ${cmd.slice(0, 80)}: ${(r.stderr || '').trim().slice(0, 300)}`); return r.stdout; };
const PARTS = ['index.html', 'style.css', 'src', 'vendor', 'assets', 'mods', 'aetherplant.html'].filter((p) => fs.existsSync(path.join(ROOT, p)));

// 0. debian is shared (ce-net runs there): no screenshots unless it has >4 GB available (foreman/lead 2026-12-03:
// the gfx Chrome pushed it to load 114 with 1 GB free and ce-net writes failed)
{ const gb = +ssh(`awk '/MemAvailable/ {print $2/1048576}' /proc/meminfo`).trim(); if (!(gb > 4)) { console.error(`gfxshot: refused, debian has ${gb.toFixed(1)} GB available (needs > 4). Do not retry in a loop; prove with node tests instead.`); process.exit(3); } }
// 1. trees on debian: "a" = this working tree (rsync: only changed files travel), "r-<sha>" = a git ref (exported once)
let t0 = Date.now();
ssh(`mkdir -p ~/${REMOTE}/trees/a ~/${REMOTE}/tools`);
execFileSync('rsync', ['-a', '--delete', '-e', 'ssh -o BatchMode=yes', ...PARTS, `${HOST}:${REMOTE}/trees/a/`], { cwd: ROOT, stdio: ['ignore', 'ignore', 'inherit'] });
execFileSync('rsync', ['-a', '-e', 'ssh -o BatchMode=yes', 'tools/gfx/server.mjs', `${HOST}:${REMOTE}/server.mjs`], { cwd: ROOT });
t('sync', t0);
const exportRef = (r) => {
  const sha = execFileSync('git', ['rev-parse', '--short=12', r], { cwd: ROOT, encoding: 'utf8' }).trim(), name = 'r-' + sha;
  if (ssh(`test -f ~/${REMOTE}/trees/${name}/index.html && echo y || echo n`).trim() !== 'y') {
    const parts = PARTS.filter((p) => spawnSync('git', ['cat-file', '-e', `${sha}:${p}`], { cwd: ROOT }).status === 0);
    const tar = execFileSync('git', ['archive', '--format=tar', sha, ...parts], { cwd: ROOT, maxBuffer: 1 << 30 });
    const x = spawnSync('ssh', ['-o', 'BatchMode=yes', HOST, `mkdir -p ~/${REMOTE}/trees/${name} && tar x -C ~/${REMOTE}/trees/${name}`], { input: tar, maxBuffer: 1 << 30 });
    if (x.status !== 0) throw new Error('export ' + sha + ': ' + x.stderr);
  }
  return name;
};
let ref = null, treeA = 'a';
if (opt.against) { t0 = Date.now(); ref = exportRef(opt.against); t('exportRef', t0); }
if (opt.tree) treeA = exportRef(opt.tree);

// 2. the server (started once, kept running)
t0 = Date.now();
const up = () => { try { return ssh(`curl -sf --max-time 3 http://127.0.0.1:${PORT}/health`).includes('"ok"'); } catch { return false; } };
// (re)start the server when it is not up: it exits by itself when idle and when a newer server.mjs arrived (between A and B)
const ensure = async () => {
  if (up()) return;
  ssh(`cd ~/${REMOTE} && (nohup nice -n 19 node server.mjs --port ${PORT} --root ~/${REMOTE} >> server.log 2>&1 &) ; true`);
  for (let i = 0; i < 40 && !up(); i++) await new Promise((r) => setTimeout(r, 250));
  if (!up()) throw new Error('gfx server did not start: ' + ssh(`tail -5 ~/${REMOTE}/server.log`));
};
await ensure();
t('server', t0);

// 3. the shots
const job = (tree) => JSON.stringify({ tree, seed: opt.seed || '7', cams, w: +(opt.w || 1280), h: +(opt.h || 720), reload: !opt.keep, query: opt.query || '', setup: opt.setup ? fs.readFileSync(opt.setup, 'utf8') : undefined, fpsMs: +(opt.fpsMs || 2000), prof: !!opt.prof });
// an empty reply means the server exited between our health check and the POST (it restarts itself 1 s after its last
// job once server.mjs changed): wait for it to go, start the new one and send the job again (up to 3 tries)
const run = async (tree) => {
  for (let k = 0; ; k++) {
    await ensure(); const s0 = Date.now(); const out = ssh(`curl -s --max-time 600 -X POST --data-binary @- http://127.0.0.1:${PORT}/shot || true`, job(tree)).trim();
    if (!out && k < 2) { await new Promise((r) => setTimeout(r, 1500)); continue; }
    const r = JSON.parse(out); T['req:' + tree] = Date.now() - s0; if (r.error) throw new Error(tree + ': ' + r.error); return r;
  }
};
const A = await run(treeA), B = ref ? await run(ref) : null;

// 4. files and the report
const label = opt.label || new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
const out = path.resolve(ROOT, opt.out || '_iter/gfx', label); fs.mkdirSync(out, { recursive: true });
const gpu = (s) => s.timings?.gpuBy ? Object.entries(s.timings.gpuBy).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([k, v]) => `${k} ${(+v).toFixed(1)}`).join(', ') : '';
const line = (tag, s) => s.error ? `  ${tag} ${s.cam}: ERROR ${s.error}` : `  ${tag} ${s.cam}: ready ${s.ready} ms, ${s.fps} fps (p50 ${s.p50} p95 ${s.p95} ms), render ${s.render} ms, ${s.timings?.tris ?? '?'} tris${gpu(s) ? ', gpu ' + gpu(s) : ''}${s.timings?.farTrees ? ', far trees ' + JSON.stringify(s.timings.farTrees) : ''}${s.setup != null ? '\n    setup: ' + JSON.stringify(s.setup) : ''}`;
const save = (r, suf) => { for (const s of r.shots) { const n = s.cam.replace(/[^A-Za-z0-9_-]/g, '_') + suf; if (s.png) fs.writeFileSync(path.join(out, n + '.png'), Buffer.from(s.png, 'base64')); if (s.prof) fs.writeFileSync(path.join(out, n + '.cpuprofile'), JSON.stringify(s.prof)); } };
save(A, ''); if (B) save(B, '-ref');
console.log(`gfxshot ${label}  (${A.gpu})`);
console.log(`  sync ${T.sync} ms${T.exportRef != null ? `, export ${opt.against} ${T.exportRef} ms` : ''}, server ${T.server} ms, page load ${A.ms.load ?? 'kept'} ms, playable ${A.ms.playable ?? 'kept'} ms, request ${T['req:' + treeA]} ms${opt.tree ? ' (A = ' + opt.tree + ')' : ''}`);
for (const s of A.shots) console.log(line('A', s));
if (A.shots[0]?.timings?.boot) console.log('  boot marks (ms since navigation): ' + Object.entries(A.shots[0].timings.boot).sort((x, y) => x[1] - y[1]).map(([k, v]) => k + ' ' + v).join(', ') + '; gfx ' + JSON.stringify(A.shots[0].timings.marks) + '; gen ' + JSON.stringify(A.shots[0].timings.gen) + ', workers ' + A.shots[0].timings.workers + ', startup ' + JSON.stringify(A.shots[0].timings.startup));
if (B) { console.log(`  B = ${opt.against} (${ref}): load ${B.ms.load ?? 'kept'} ms, playable ${B.ms.playable ?? 'kept'} ms`); for (const s of B.shots) console.log(line('B', s)); }
for (const l of [...A.log, ...(B?.log || [])].slice(0, 12)) console.log('  page:', l);
if (B) for (const s of A.shots) {
  const n = s.cam.replace(/[^A-Za-z0-9_-]/g, '_'), a = path.join(out, n + '.png'), b = path.join(out, n + '-ref.png');
  if (fs.existsSync(a) && fs.existsSync(b)) spawnSync('montage', ['-label', opt.tree ? String(opt.tree) : 'working tree', a, '-label', String(opt.against), b, '-tile', '2x1', '-geometry', '+4+4', '-pointsize', '18', path.join(out, n + '-ab.png')]);
}
console.log(`  files: ${out}`);
console.log(`  total ${Math.round(performance.now())} ms (command to files)`);
