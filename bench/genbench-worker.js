// Browser twin of bench/genprof.mjs: the same loop inside a module Web Worker (started by bench/genbrowser.mjs).
// postMessage({seed,x,z,dir:[dx,dz],speed,rd,secs,down,stall,js}) -> posts the genprof result object.
self.onmessage = async (ev) => {
  try { self.postMessage(await run(ev.data)); } catch (e) { self.postMessage({ error: String(e && e.stack || e) }); }
};
async function run(P) {
  if (!P.js) globalThis.EW_GEN_WASM = true;
  const GW = await import('../src/core/genwasm.js');
  await import('../src/blocks.js'); await import('../src/gameplay_blocks.js');
  const W = await import('../src/worldgen.js');
  const SEED = +P.seed, RD = +P.rd, SECS = +P.secs, DOWN = +P.down, STALL = +P.stall, JS = !!P.js;
  const [DX, DZ] = P.dir;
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

    const spawn = (P.x !== undefined && P.x !== null) ? [+P.x, +P.z] : gen._spawnXZ();
  let px = spawn[0], pz = spawn[1];
    const done = new Set(), secT = [], stalls = [];
  let cols = 0, nsec = 0, genMs = 0;
  function column(cx, cz) {
    const k = cx + ',' + cz; if (done.has(k)) return; done.add(k);
    const t0 = performance.now();
    const top = Math.floor(gen.sectionTop(0, cx, cz) / 16);
    for (let cy = top; cy >= top - DOWN; cy--) {
      cur = {}; const s0 = performance.now();
      gen.generateSection(0, cx, cy, cz);
      const el = performance.now() - s0; secT.push(el); nsec++;
      if (el > STALL) stalls.push({ cx, cz, cy, ms: Math.round(el), split: Object.fromEntries(Object.entries(cur).map(([a, b]) => [a, Math.round(b)])) });
    }
    cur = null;
    genMs += performance.now() - t0; cols++;
  }
  // ring 0 at spawn, then flight: each 16 blocks of travel adds one leading row of 2*RD+1 columns
    const t0 = performance.now();
    const pcx = () => Math.floor(px / 16), pcz = () => Math.floor(pz / 16);
  for (let r = 0; r <= RD; r++) for (let i = -r; i <= r; i++) for (let j = -r; j <= r; j++) if (Math.max(Math.abs(i), Math.abs(j)) === r) column(pcx() + i, pcz() + j);
    const bootMs = performance.now() - t0, bootCols = cols;
  let flownBlocks = 0;
  while (performance.now() - t0 < SECS * 1000) {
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
    stalls: stalls.length, worst: stalls.sort((a, b) => b.ms - a.ms).slice(0, 8), wallMs: Math.round(wall),
  };

  return res;
}
