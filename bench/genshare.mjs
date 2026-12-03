// Shared site cells A/B (structures.js adoptShared, sitesworker.js share): a chunk "worker" (worker thread, its own
// WorldGen, as src/worker.js) flies a paced straight line at --speed blocks/s generating the surface band of each new
// column, while the real src/sitesworker.js (another thread) warms the box ~3 s ahead every 64 blocks, as sitescan.js
// sitewarm does in the game. Reports the chunk thread's generation ms per column (waits excluded), its stalls and one
// hash over every section; --off runs the same flight without sharing (EW_SHARE_SITES=false). Same hash = same world.
//   node bench/genshare.mjs [--seed S] [--x X --z Z] [--dir 1,0] [--speed 22] [--rd 6] [--rows 40] [--down 3] [--off] [--json]
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';

const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const BOOT = `const { parentPort, workerData } = require('node:worker_threads');
globalThis.self = globalThis; globalThis.onmessage = null; globalThis.postMessage = (m, t) => parentPort.postMessage(m, t);
import(workerData.url).then(() => parentPort.on('message', (d) => globalThis.onmessage && globalThis.onmessage({ data: d })));`;

if (isMainThread) {
  const o = { seed: +arg('seed', 921958034), x: arg('x'), z: arg('z'), dir: arg('dir', '-1,0').split(',').map(Number), speed: +arg('speed', 22), rd: +arg('rd', 6),
    rows: +arg('rows', 40), lead: +arg('lead', 1500), down: +arg('down', 3), off: process.argv.includes('--off'), stall: +arg('stall', 250) };
  if (o.x === undefined && o.seed === 921958034) { o.x = -1240; o.z = 1028; }
  const sites = o.off ? null : new Worker(BOOT, { eval: true, workerData: { url: new URL('../src/sitesworker.js', import.meta.url).href } });
  const chunk = new Worker(new URL(import.meta.url), { workerData: o });
  let id = 0, busy = false, warmAt = null, warms = 0;
  sites?.on('message', () => { busy = false; warms++; });
  chunk.on('message', (m) => {
    if (m.t === 'pos' && sites) {   // sitescan.js sitewarm: the box round where the player will be in ~3 s, again after 64 blocks
      const x = m.x + o.dir[0] * o.speed * 3, z = m.z + o.dir[1] * o.speed * 3, r = 224;
      if (busy || (warmAt && Math.hypot(x - warmAt[0], z - warmAt[1]) < 64)) return;
      busy = true; warmAt = [x, z];
      sites.postMessage({ id: id++, warm: true, seed: o.seed, imported: null, dim: 0, x0: x - r, z0: z - r, x1: x + r, z1: z + r });
    }
    if (m.t === 'done') { m.res.warms = warms; console.log(process.argv.includes('--json') ? JSON.stringify(m.res) : JSON.stringify(m.res, null, 1)); chunk.terminate(); sites?.terminate(); }
  });
} else {
  const o = workerData;
  globalThis.postMessage = (m) => parentPort.postMessage(m);   // a worker as structures.js shareListen sees it
  if (o.off) globalThis.EW_SHARE_SITES = false;
  globalThis.EW_GEN_WASM = true;
  const GW = await import('../src/core/genwasm.js');
  await import('../src/blocks.js'); await import('../src/gameplay_blocks.js');
  const W = await import('../src/worldgen.js'), ST = await import('../src/structures.js');
  await GW.genLoad();
  const gen = new W.WorldGen(o.seed);
  // the stalls' split (self ms per category, as bench/genprof.mjs)
  let cur = null; const stack = [];
  const wrap = (obj, name, cat) => { const f = obj?.[name]; if (typeof f !== 'function') return; obj[name] = function (...a) { const t0 = performance.now(); stack.push(0); try { return f.apply(this, a); } finally { const el = performance.now() - t0, ch = stack.pop(); if (cur) cur[cat] = (cur[cat] || 0) + el - ch; if (stack.length) stack[stack.length - 1] += el; } }; };
  for (const [k, c] of Object.entries({ genOverworld: 'terrain', _slice: 'caves', _floraPass: 'flora', _composePass: 'compose' })) wrap(gen, k, c);
  wrap(gen.st, 'near', 'st.near'); wrap(gen.st, 'planOf', 'st.plan'); wrap(gen.st, 'place', 'st.place'); wrap(gen.plan, 'tile', 'plan.tile');
  const spawn = o.x !== undefined ? [+o.x, +o.z] : gen._spawnXZ();
  let px = spawn[0], pz = spawn[1], H = 0x811c9dc5, cols = 0, genMs = 0, nsec = 0;
  const done = new Set(), stalls = [], secT = [];
  const hashSec = (s) => { if (!s) { H = Math.imul(H ^ 0x9e, 0x01000193); return; } if (s.uniform !== undefined) { H = Math.imul(H ^ (s.uniform + 7), 0x01000193); return; } for (let i = 0; i < s.length; i++) { H ^= s[i] & 255; H = Math.imul(H, 0x01000193); H ^= s[i] >>> 8; H = Math.imul(H, 0x01000193); } };
  const tick = () => new Promise((r) => setImmediate(r));   // between jobs: channel messages are taken here, as in a browser worker
  async function column(cx, cz) {
    const k = cx + ',' + cz; if (done.has(k)) return; done.add(k);
    await tick();
    const t0 = performance.now(), top = Math.floor(gen.sectionTop(0, cx, cz) / 16);
    for (let cy = top; cy >= top - o.down; cy--) { cur = {}; const s0 = performance.now(); hashSec(gen.generateSection(0, cx, cy, cz)); const el = performance.now() - s0; secT.push(el); nsec++; if (el > o.stall) stalls.push({ cx, cz, cy, ms: Math.round(el), split: Object.fromEntries(Object.entries(cur).filter(([, v]) => v >= 5).map(([a, b]) => [a, Math.round(b)])) }); }
    cur = null;
    genMs += performance.now() - t0; cols++;
  }
  const pc = () => [Math.floor(px / 16), Math.floor(pz / 16)];
  parentPort.postMessage({ t: 'pos', x: px, z: pz });
  await new Promise((r) => setTimeout(r, +(o.lead ?? 1500)));   // the game's first warm-up lands while the first ring loads
  const t0 = performance.now();
  for (let r = 0; r <= o.rd; r++) for (let i = -r; i <= r; i++) for (let j = -r; j <= r; j++) if (Math.max(Math.abs(i), Math.abs(j)) === r) { const [cx, cz] = pc(); await column(cx + i, cz + j); }
  const boot = { cols, ms: Math.round(genMs) };
  const rowMs = 16 / o.speed * 1000;
  let late = 0;
  for (let row = 0; row < o.rows; row++) {
    const due = performance.now() + rowMs;
    px += o.dir[0] * 16; pz += o.dir[1] * 16;
    parentPort.postMessage({ t: 'pos', x: px, z: pz });
    const [cx, cz] = pc();
    for (let i = -o.rd; i <= o.rd; i++) for (let j = -o.rd; j <= o.rd; j++) await column(cx + i, cz + j);
    const left = due - performance.now(); if (left > 0) await new Promise((r) => setTimeout(r, left)); else late++;
  }
  secT.sort((a, b) => a - b);
  const q = (p) => +secT[Math.min(secT.length - 1, Math.floor(p * secT.length))].toFixed(1);
  parentPort.postMessage({ t: 'done', res: { share: !o.off, seed: o.seed, start: spawn, boot, cols, nsec, msPerCol: +(genMs / cols).toFixed(1), genMs: Math.round(genMs),
    msPerSec: { p50: q(0.5), p95: q(0.95), p99: q(0.99), max: q(0.9999) }, rowsLate: late, wallMs: Math.round(performance.now() - t0),
    stalls: stalls.length, stallMs: stalls.reduce((a, s) => a + s.ms, 0), worst: stalls.sort((a, b) => b.ms - a.ms).slice(0, 5), hash: (H >>> 0).toString(16), adopted: { ...ST.SHARE_STATS } } });
}
