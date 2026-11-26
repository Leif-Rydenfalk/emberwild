// JS vs wasm per section: light (sky + RGB flood over the 44x44x48 padded region) and mesh
// (smooth light + AO faces), plus wasm greedy, over real worldgen sections (surface, cave, deep).
// Reports per-kind medians of per-section medians and totals.  node bench/core-bench.mjs [rounds]
import * as core from '../src/core/core.js';
import { Simplex } from '../src/noise.js';
import { createMesher } from '../src/core/mesh-js.js';
import { fixtures, jsLight, T, TB, BLOCKS, COLS, M, RX, RZ, RY, RN, BASE } from './core-fixtures.mjs';

const ROUNDS = +(process.argv[2] || 3), REPS = 5;
await core.ready();
core.setMode('wasm'); core.setTables(BLOCKS, T, COLS); core.regionInit(RX, RZ, RY, M);
const t0 = performance.now();
const FX = fixtures({ surface: 80, cave: 60, deep: 60 });
console.log(`${FX.length} sections generated in ${((performance.now() - t0) / 1000).toFixed(1)}s (load ${(await import('node:os')).loadavg().map(x => x.toFixed(0)).join('/')})`);

const R = { region: null, sky: new Uint8Array(RN), LR: new Uint8Array(RN), LG: new Uint8Array(RN), LB: new Uint8Array(RN), RX, RZ, RY };
const meshJS = createMesher(R, TB);
const now = () => performance.now();
const med = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[s.length >> 1] : NaN; };
function time(f) { const t = []; for (let r = 0; r < REPS; r++) { const a = now(); f(); t.push(now() - a); } return med(t); }
const quads = (m) => m ? (m.opaque?.v || 0) / 4 + (m.cutout?.v || 0) / 4 + (m.trans?.v || 0) / 4 : 0;

function round() {
  const rows = [];
  for (const fx of FX) {
    const row = { kind: fx.kind };
    row.lightJS = time(() => jsLight(fx, R.sky, R.LR, R.LG, R.LB));
    R.region = fx.region;
    row.meshJS = time(() => meshJS(BASE, 0));
    row.qJS = quads(meshJS(BASE, 0));
    // wasm: the engine fills the region in place (views); the copy is timed separately
    let v = core.views();
    row.copy = time(() => { v = core.views(); v.region.set(fx.region); v.top.set(fx.top); });
    row.lightW = time(() => core.computeLight(fx.sky, fx.emit));
    row.meshW = time(() => core.mesh(BASE, 0, false));
    row.meshG = time(() => core.mesh(BASE, 0, true));
    const g = core.mesh(BASE, 0, true);
    row.qOpIn = core.meshStats.quadsIn; row.qOpOut = core.meshStats.quadsOut; row.qG = quads(g);
    core.mesh(BASE, 0, 2);
    row.qT = row.qJS - core.meshStats.quadsIn + core.meshStats.quadsOut;
    rows.push(row);
  }
  return rows;
}

// warm-up (JIT tiers, wasm tier-up)
for (let i = 0; i < 2; i++) for (const fx of FX.slice(0, 40)) { jsLight(fx, R.sky, R.LR, R.LG, R.LB); R.region = fx.region; meshJS(BASE, 0); const v = core.views(); v.region.set(fx.region); v.top.set(fx.top); core.computeLight(fx.sky, fx.emit); core.mesh(BASE, 0, true); }

const all = [];
for (let r = 0; r < ROUNDS; r++) all.push(round());
// per section: median over rounds
const rows = FX.map((fx, i) => {
  const o = { kind: fx.kind };
  for (const k of Object.keys(all[0][i])) if (k !== 'kind') o[k] = med(all.map(rs => rs[i][k]));
  return o;
});
const f = (x, d = 3) => x.toFixed(d);
const table = [];
for (const kind of ['surface', 'cave', 'deep', 'all']) {
  const rs = kind === 'all' ? rows : rows.filter(r => r.kind === kind);
  const m = (k) => med(rs.map(r => r[k])), sum = (k) => rs.reduce((s, r) => s + r[k], 0);
  table.push({ kind, n: rs.length,
    'light JS ms': f(m('lightJS')), 'light wasm ms': f(m('lightW')), 'light x': f(m('lightJS') / m('lightW'), 1),
    'mesh JS ms': f(m('meshJS')), 'mesh wasm ms': f(m('meshW')), 'mesh greedy ms': f(m('meshG')), 'mesh x': f(m('meshJS') / m('meshW'), 1),
    'L+M JS': f(m('lightJS') + m('meshJS')), 'L+M wasm': f(m('lightW') + m('meshW') + m('copy')),
    'tris': 2 * sum('qJS'), 'tris greedy': 2 * sum('qG'), 'greedy -%': f(100 * (1 - sum('qG') / sum('qJS')), 1),
    'tile-only -%': f(100 * (1 - sum('qT') / sum('qJS')), 1) });
}
console.table(table);
console.log(`region copy into wasm (186 KB region + top), median ${f(med(rows.map(r => r.copy)))} ms`);
const tot = (k) => rows.reduce((s, r) => s + r[k], 0);
console.log(`totals over ${rows.length} sections: light JS ${f(tot('lightJS'), 1)} ms, wasm ${f(tot('lightW'), 1)} ms; mesh JS ${f(tot('meshJS'), 1)} ms, wasm ${f(tot('meshW'), 1)} ms, greedy ${f(tot('meshG'), 1)} ms`);

// noise: per-point calls through the boundary vs batch grid
{
  const j = new Simplex(777), w = new core.WasmSimplex(777);
  const N = 200000;
  const run = (fn) => { const t = []; for (let r = 0; r < 5; r++) { const a = now(); let s = 0; for (let i = 0; i < N; i++) s += fn(i); t.push(now() - a); if (s === 1.2345) console.log(s); } return med(t); };
  const tj = run(i => j.n3(i * 0.37, (i & 255) / 46, i * 0.011)), tw = run(i => w.n3(i * 0.37, (i & 255) / 46, i * 0.011));
  const t2j = run(i => j.fbm2(i * 0.0007, i * 0.0003, 4)), t2w = run(i => w.fbm2(i * 0.0007, i * 0.0003, 4));
  const out = new Float64Array(5 * 100 * 5);
  const gj = med([0, 1, 2, 3, 4].map(() => { const a = now(); for (let k = 0; k < 80; k++) j.grid3(out, 5, 100, 5, k * 16, 4, 90, 0, 4, 46, 0, 4, 90); return now() - a; }));
  const gw = med([0, 1, 2, 3, 4].map(() => { const a = now(); for (let k = 0; k < 80; k++) w.grid3(out, 5, 100, 5, k * 16, 4, 90, 0, 4, 46, 0, 4, 90); return now() - a; }));
  console.table([
    { op: `n3 x${N} (per call)`, 'JS ms': f(tj, 1), 'wasm ms': f(tw, 1), x: f(tj / tw, 2) },
    { op: `fbm2(4 oct) x${N} (per call)`, 'JS ms': f(t2j, 1), 'wasm ms': f(t2w, 1), x: f(t2j / t2w, 2) },
    { op: 'grid3 5x100x5 x80 (batch)', 'JS ms': f(gj, 1), 'wasm ms': f(gw, 1), x: f(gj / gw, 2) },
  ]);
}
