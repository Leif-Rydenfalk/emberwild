// Optimizer: reads the players' perf samples (saves/metrics.jsonl, one every 10 s from each browser) and
// load-health reports (saves/errors.jsonl), ranks the bottlenecks per build and prints what to do next.
//   node bench/optimize.mjs                       Leif's M1 (ua contains "Macintosh"), every version
//   node bench/optimize.mjs --base v0.6 --cand v0.7   compare two builds side by side
//   node bench/optimize.mjs --all --hours 6 --json
// Samples with fewer than 50 chunks (title screen, loading) are left out of frame statistics.
import fs from 'fs';
const root = new URL('..', import.meta.url).pathname;
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i < 0 ? d : (process.argv[i + 1] && !process.argv[i + 1].startsWith('--') ? process.argv[i + 1] : true); };
const ua = arg('all') ? '' : arg('ua', 'Macintosh'), hours = +arg('hours', 72), since = Date.now() - hours * 3600e3;
const lines = (f) => { try { return fs.readFileSync(root + f, 'utf8').trim().split('\n').map(l => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean); } catch { return []; } };
const rows = lines('saves/metrics.jsonl').filter(r => r.t > since && (!ua || (r.ua || '').includes(ua)));
const q = (a, p) => { a = a.filter(x => x != null && !Number.isNaN(x)).sort((x, y) => x - y); return a.length ? a[Math.min(a.length - 1, Math.floor(a.length * p))] : null; };
const med = (a) => q(a, 0.5);
// minified class names in older builds: map them to passes (checked against each bundle)
const PASS = { s: 'bloom', r: 'bloom', Op: 'scene', Rd: 'scene', gg: 'scene', Ec: 'grade', Lo: 'grade', Sd: 'grade', RenderPass: 'scene', UnrealBloomPass: 'bloom', ShaderPass: 'grade' };

export function summarise(R) {
  const play = R.filter(r => r.chunks > 50);
  const cpuKeys = [...new Set(play.flatMap(r => Object.keys(r.cpu || {})))];
  const cpu = Object.fromEntries(cpuKeys.map(k => [k, med(play.map(r => r.cpu?.[k]))]));
  const cpuTotal = cpuKeys.reduce((a, k) => a + (cpu[k] || 0), 0);
  // GPU: only the shares are trusted (absolute timer values on Apple are not)
  const share = {};
  for (const r of play) { const g = r.gpuBy || {}, tot = Object.values(g).reduce((a, b) => a + b, 0); if (!tot) continue; for (const [k, v] of Object.entries(g)) { const n = PASS[k] || k; (share[n] ||= []).push(v / tot); } }
  const gpu = Object.fromEntries(Object.entries(share).map(([k, v]) => [k, +(med(v) * 100).toFixed(0)]).sort((a, b) => b[1] - a[1]));
  const heaps = play.map(r => r.heapMB).filter(x => x != null);
  const boot = R.map(r => r.boot).filter(Boolean).at(-1) || null;
  return {
    n: R.length, play: play.length, from: R[0] && new Date(R[0].t).toISOString().slice(0, 16), to: R.at(-1) && new Date(R.at(-1).t).toISOString().slice(0, 16),
    res: play.at(-1) ? `${play.at(-1).w}x${play.at(-1).h}@${play.at(-1).ratio}` : null,
    fps: med(play.map(r => r.fps)), fpsP10: q(play.map(r => r.fps), 0.1), p50: med(play.map(r => r.p50)), p95: med(play.map(r => r.p95)), p99: q(play.map(r => r.p99), 0.9),
    miss: med(play.map(r => r.miss)), long: med(play.map(r => r.long)), cpu, cpuTotal: +cpuTotal.toFixed(2), gpu,
    tris: med(play.map(r => r.tris)), calls: med(play.map(r => r.calls)), chunks: med(play.map(r => r.chunks)), rd: med(play.map(r => r.rd)),
    holesPerMin: med(play.map(r => r.holesPerMin)), pumpP95: med(play.map(r => r.pumpP95)), pumpMax: q(play.map(r => r.pumpMax), 0.9),
    ttfr: med(R.map(r => r.ttfr)), heapMed: med(heaps), heapSpan: heaps.length ? Math.max(...heaps) - Math.min(...heaps) : null,
    aq: med(play.map(r => r.aq)), boot,
    // frame spikes (v0.30+): total ms per cause over all samples, spikes per 10 s, long tasks outside frames
    spikeN: med(play.map(r => r.spikes?.n)), spikeCauses: (() => { const c = {}; for (const r of play) for (const [k, v] of Object.entries(r.spikes?.causes || {})) c[k] = (c[k] || 0) + v; return Object.fromEntries(Object.entries(c).sort((a, b) => b[1] - a[1]).slice(0, 6)); })(),
    ltOutside: med(play.map(r => r.spikes?.lt?.outside)),
  };
}

// Ranks bottlenecks for one build; each has a score (rough ms of frame time at stake) and actions.
export function rank(s) {
  const out = [], add = (score, what, actions) => out.push({ score: +score.toFixed(1), what, actions });
  if (!s.play) return out;
  const frame = s.p50 || 16.7, gpuBound = s.cpuTotal < frame * 0.6;
  if (s.fps < 57 && gpuBound) {
    const top = Object.entries(s.gpu)[0];
    add((1000 / s.fps) - 16.7, `GPU-bound: ${s.fps} fps with ${s.cpuTotal} ms main-thread work per frame (p50 ${s.p50}, p95 ${s.p95} ms)` + (top ? `; biggest GPU share: ${top[0]} ${top[1]}%` : ''), [
      top && top[0] === 'bloom' ? 'bloom dominates: fewer passes (Glow, src/post.js), or lower settings.bloom' : null,
      top && top[0] === 'clouds' ? 'clouds dominate: lower sky.cloudScale / cloudSteps (adaptive levels in src/perf.js)' : null,
      top && (top[0] === 'world' || top[0] === 'scene') ? 'voxel world dominates: cheaper chunk fragment shader (light volume, AO, tint hash), draw cutout after opaque, fewer leaf quads' : null,
      top && top[0] === 'lod' ? 'far LOD dominates: fewer tiles / smaller RANGE (src/lod.js)' : null,
      'adaptive resolution (src/perf.js Adaptive) should settle lower: check aq level in samples',
    ].filter(Boolean));
  }
  if (s.cpuTotal > 10) {
    const worst = Object.entries(s.cpu).sort((a, b) => b[1] - a[1])[0];
    add(s.cpuTotal - 8, `CPU: ${s.cpuTotal} ms main-thread per frame, most in ${worst[0]} (${worst[1]} ms)`, [
      worst[0] === 'pump' ? 'mesh uploads: lower world.pump budget, split big sections, transfer buffers' : `profile the ${worst[0]} segment (main.js laps: pump, tick, sky, lod, ents, fx, render)`]);
  }
  if (s.p99 > 50) add((s.p99 - 33) / 4, `hitches: p99 ${s.p99} ms (90th pct of samples), ${s.long ?? '?'} frames > 50 ms per 10 s`, [
    s.pumpMax > 16 ? `upload stalls: pumpMax ${s.pumpMax} ms - cap per-frame uploads` : 'look at GC (heap span ' + s.heapSpan + ' MB) and tick catch-up (now capped at 3 ticks a frame)']);
  if (s.spikeN > 3) { const top = Object.entries(s.spikeCauses || {}); add(s.spikeN, `hitches: ${s.spikeN} frames per 10 s over 25 ms of work or 50 ms apart; causes (ms, all samples): ${top.map(([k, v]) => k + ' ' + v).join(', ')}`, [
    top[0]?.[0]?.startsWith('tick:') ? `the ${top[0][0].slice(5)} system: move periodic work to game.idle() in small steps, stagger its every-N-ticks jobs` : top[0]?.[0] === 'outside' ? 'time between frames: worker message handling (onMsg), timers, GC - split mesh uploads per section' : top[0]?.[0] === 'gc' ? 'GC: pool typed arrays for meshes, no per-frame objects' : `the ${top[0]?.[0]} segment`]); }
  if (s.holesPerMin > 1) add(s.holesPerMin, `streaming holes: ${s.holesPerMin} seconds per minute with unloaded columns in view`, ['prioritise chunks in the view frustum, more workers, smaller ring jumps']);
  if (s.pumpP95 > 6) add(s.pumpP95 / 2, `upload p95 ${s.pumpP95} ms per frame`, ['lower pump budget while playing, upload big meshes over several frames']);
  if (s.tris > 800000) add(s.tris / 400000, `triangles: ${(s.tris / 1e6).toFixed(2)} M per frame at rd ${s.rd}, ${s.calls} draw calls`, ['greedy meshing of opaque faces, merge leaf quads, cull sections behind the camera, lower rd when GPU-bound']);
  if (s.calls > 450) add(s.calls / 300, `${s.calls} draw calls per frame`, ['merge chunk parts, instanced entities']);
  if (s.heapSpan > 150) add(s.heapSpan / 100, `heap swings ${s.heapSpan} MB (median ${s.heapMed} MB): GC pauses`, ['avoid per-frame allocations (Vector3/Color/arrays in render paths), reuse typed arrays from workers']);
  if (s.ttfr > 6000) add(s.ttfr / 3000, `time to first ring ${s.ttfr} ms`, ['stream the 5x5 spawn chunks first, defer LOD and mods until playable']);
  if (s.boot?.playable && s.boot.engine && s.boot.playable - s.boot.engine > 15000) add(3, `boot: playable ${s.boot.playable} ms after load (engine ready at ${s.boot.engine} ms)`, ['smaller bundle, lazy-load content modules']);
  return out.sort((a, b) => b.score - a.score);
}

function errorsSummary(hrs) {
  const t0 = Date.now() - hrs * 3600e3, by = {};
  for (const e of lines('saves/errors.jsonl')) { if (e.st < t0) continue; for (const x of e.r?.errs || []) { const k = `${x.kind}: ${String(x.msg).slice(0, 140)}`; by[k] = (by[k] || 0) + (x.n || 1); } }
  return Object.entries(by).sort((a, b) => b[1] - a[1]);
}

const isMain = process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop());
if (isMain) {
  const vers = [...new Set(rows.map(r => r.ver))];
  const pick = arg('ver') ? [arg('ver')] : arg('base') ? [arg('base'), arg('cand')].filter(x => x && x !== true) : vers;
  const res = Object.fromEntries(pick.map(v => { const s = summarise(rows.filter(r => r.ver === v)); return [v, { s, rank: rank(s) }]; }));
  if (arg('json')) { console.log(JSON.stringify({ ua, res, errors: errorsSummary(1) })); process.exit(0); }
  console.log(`# Emberwild optimizer - ${ua || 'all browsers'}, last ${hours} h, ${rows.length} samples`);
  for (const [v, { s, rank: rk }] of Object.entries(res)) {
    if (!s.n) { console.log(`\n## ${v}: no samples yet`); continue; }
    console.log(`\n## ${v}  (${s.n} samples, ${s.play} in play, ${s.from} .. ${s.to}, ${s.res})`);
    console.log(`fps ${s.fps} (10th pct ${s.fpsP10})  frame p50 ${s.p50} p95 ${s.p95} p99 ${s.p99} ms  missed-vsync ${s.miss ?? '-'}  cpu ${s.cpuTotal} ms ${JSON.stringify(s.cpu)}`);
    console.log(`gpu share % ${JSON.stringify(s.gpu)}  tris ${s.tris} calls ${s.calls} chunks ${s.chunks} rd ${s.rd}  holes/min ${s.holesPerMin ?? '-'} pumpP95 ${s.pumpP95 ?? '-'} pumpMax ${s.pumpMax ?? '-'} ttfr ${s.ttfr ?? '-'}  heap ${s.heapMed} MB (span ${s.heapSpan})  aq ${s.aq ?? '-'}`);
    if (s.boot) console.log(`boot ms: ${JSON.stringify(s.boot)}`);
    rk.forEach((b, i) => console.log(`  ${i + 1}. [${b.score}] ${b.what}\n     -> ${b.actions.join('\n     -> ')}`));
  }
  if (pick.length === 2 && res[pick[0]].s.play && res[pick[1]]?.s.play) {
    const [a, b] = pick.map(v => res[v].s);
    console.log(`\n## ${pick[0]} -> ${pick[1]}: fps ${a.fps} -> ${b.fps}, p95 ${a.p95} -> ${b.p95} ms, p99 ${a.p99} -> ${b.p99} ms, cpu ${a.cpuTotal} -> ${b.cpuTotal} ms, tris ${a.tris} -> ${b.tris}`);
  }
  const errs = errorsSummary(1);
  console.log(`\n## load health, last hour: ${errs.length ? '' : 'no error reports'}`);
  for (const [k, n] of errs.slice(0, 15)) console.log(`  ${n}x ${k}`);
}
