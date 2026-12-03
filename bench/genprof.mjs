// Generation profile and throughput (node, one thread = one chunk worker): a straight flight at --speed blocks/s
// over fresh land, render distance --rd columns, the sections a worker makes for a new column (the surface band:
// from the column's sky top down --down sections). Reports columns per second, ms per section (p50/p95/max),
// the worker's own category split (the same wrap as src/worker.js profGen), and every stall > --stall ms.
//   node bench/genprof.mjs [--seed 42] [--x X --z Z] [--dir 1,0] [--speed 22] [--rd 6] [--secs 30] [--down 3] [--js] [--json]
// Run capped on ops-1: ~/dev/ce-fleet/bin/host-room demo ew-genprof --cpu 100% --mem 2G -- nice -n 19 node bench/genprof.mjs
// Add --cpu-prof (node flag, before the script) for a function-level profile; bench/cpuprof.mjs summarizes it.
globalThis.EW_GEN_WASM = true;
const GW = await import('../src/core/genwasm.js');
await import('../src/blocks.js'); await import('../src/gameplay_blocks.js');
const W = await import('../src/worldgen.js');

const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const SEED = +arg('seed', 42), SPEED = +arg('speed', 22), RD = +arg('rd', 6), SECS = +arg('secs', 30), DOWN = +arg('down', 3), STALL = +arg('stall', 250);
const JS = process.argv.includes('--js'), JSON_OUT = process.argv.includes('--json');
const [DX, DZ] = arg('dir', '1,0').split(',').map(Number);
const wasm = JS ? false : await GW.genLoad();

const gen = new W.WorldGen(SEED); if (JS) gen._genCore = false;
// category wrap (src/worker.js GCAT + plan functions), self time per category
const GCAT = { genOverworld: 'terrain', _surface: 'terrain', _slope: 'terrain', _column: 'terrain', generateColumn: 'terrain', _skySection: 'terrain',
  _slice: 'caves', _deepSection: 'caves', _floraPass: 'flora', _plants: 'flora', _trees: 'flora', _ores: 'ores', _composePass: 'structures', prewarm: 'plan', roadRoute: 'plan' };
const GP = {}, stack = [];
let cur = null;   // categories of the section being timed
function wrap(obj, name, cat) {
  const f = obj?.[name]; if (typeof f !== 'function' || f.__w) return;
  const w = function (...a) {
    const t0 = performance.now(); stack.push(0);
    try { return f.apply(this, a); } finally {
      const el = performance.now() - t0, ch = stack.pop(), self = el - ch, c = GP[cat] || (GP[cat] = { ms: 0, n: 0 });
      c.ms += self; c.n++; if (cur) cur[cat] = (cur[cat] || 0) + self;
      if (stack.length) stack[stack.length - 1] += el;
    }
  };
  w.__w = true; obj[name] = w;
}
for (const k in GCAT) wrap(gen, k, GCAT[k]);
if (gen.st) { wrap(gen.st, 'place', 'structures'); wrap(gen.st, 'near', 'st.near'); wrap(gen.st, 'planOf', 'st.plan'); wrap(gen.st, 'emitSection', 'structures'); }
if (gen.plan) wrap(gen.plan, 'tile', 'plan.tile');

const spawn = (arg('x') !== undefined) ? [+arg('x'), +arg('z')] : gen._spawnXZ();
let px = spawn[0], pz = spawn[1];
const done = new Set(), secT = [], stalls = [];
// --hash: one FNV hash over every generated section in order (identity check of a speed change); --cols N: stop after N columns
const HASH = process.argv.includes('--hash'), MAXCOLS = +arg('cols', 0);
let H = 0x811c9dc5;
function hashSec(s) { if (!s) { H = Math.imul(H ^ 0x9e, 0x01000193); return; } if (s.uniform !== undefined) { H = Math.imul(H ^ (s.uniform + 7), 0x01000193); return; } for (let i = 0; i < s.length; i++) { H ^= s[i] & 255; H = Math.imul(H, 0x01000193); H ^= s[i] >>> 8; H = Math.imul(H, 0x01000193); } }
let cols = 0, nsec = 0, genMs = 0;
function column(cx, cz) {
  const k = cx + ',' + cz; if (done.has(k)) return; done.add(k);
  const t0 = performance.now();
  const top = Math.floor(gen.sectionTop(0, cx, cz) / 16);
  for (let cy = top; cy >= top - DOWN; cy--) {
    cur = {}; const s0 = performance.now();
    const sec = gen.generateSection(0, cx, cy, cz); if (HASH) hashSec(sec);
    const el = performance.now() - s0; secT.push(el); nsec++;
    if (el > STALL) stalls.push({ cx, cz, cy, ms: Math.round(el), split: Object.fromEntries(Object.entries(cur).map(([a, b]) => [a, Math.round(b)])) });
  }
  cur = null;
  genMs += performance.now() - t0; cols++;
}
// --one cx,cy,cz: one cold section in a fresh generator (a stall from the flight, profiled with --cpu-prof)
if (arg('one')) {
  const [cx, cy, cz] = arg('one').split(',').map(Number); cur = {};
  const s0 = performance.now(); gen.generateSection(0, cx, cy, cz);
  console.log(JSON.stringify({ one: [cx, cy, cz], ms: Math.round(performance.now() - s0), split: Object.fromEntries(Object.entries(cur).map(([a, b]) => [a, Math.round(b)])) }));
  process.exit(0);
}
// ring 0 at spawn, then flight: each 16 blocks of travel adds one leading row of 2*RD+1 columns
const t0 = performance.now();
const pcx = () => Math.floor(px / 16), pcz = () => Math.floor(pz / 16);
for (let r = 0; r <= RD; r++) for (let i = -r; i <= r; i++) for (let j = -r; j <= r; j++) if (Math.max(Math.abs(i), Math.abs(j)) === r) column(pcx() + i, pcz() + j);
const bootMs = performance.now() - t0, bootCols = cols;
let flownBlocks = 0;
while (MAXCOLS ? cols < MAXCOLS : performance.now() - t0 < SECS * 1000) {
  px += DX * 16; pz += DZ * 16; flownBlocks += 16;
  const cx = pcx(), cz = pcz();
  for (let i = -RD; i <= RD; i++) for (let j = -RD; j <= RD; j++) column(cx + i, cz + j);
}
const wall = performance.now() - t0;
secT.sort((a, b) => a - b);
const q = (p) => +secT[Math.min(secT.length - 1, Math.floor(p * secT.length))].toFixed(1);
const res = {
  seed: SEED, wasm, start: spawn, dir: [DX, DZ], rd: RD, down: DOWN,
  boot: { cols: bootCols, ms: Math.round(bootMs) },
  cols, nsec, colsPerSec: +(cols / (genMs / 1000)).toFixed(2), msPerCol: +(genMs / cols).toFixed(1),
  msPerSec: { p50: q(0.5), p95: q(0.95), p99: q(0.99), max: q(0.9999) },
  // flight: blocks/s this one thread sustains (one leading row = 2*RD+1 columns per 16 blocks)
  flightBlocksPerSec: +(16 / ((genMs / cols) * (2 * RD + 1) / 1000)).toFixed(2), flownBlocks,
  split: Object.fromEntries(Object.entries(GP).sort((a, b) => b[1].ms - a[1].ms).map(([k, v]) => [k, { ms: Math.round(v.ms), n: v.n, perCol: +(v.ms / cols).toFixed(1) }])),
  stalls: stalls.length, hash: HASH ? (H >>> 0).toString(16) : undefined, worst: stalls.sort((a, b) => b.ms - a.ms).slice(0, 8), wallMs: Math.round(wall),
};
if (JSON_OUT) console.log(JSON.stringify(res)); else console.log(JSON.stringify(res, null, 1));
