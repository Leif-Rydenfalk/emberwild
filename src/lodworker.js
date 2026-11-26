// Far-terrain (LOD) tile builder. Runs as a module Web Worker; lod.js also imports buildTile()
// as a main-thread fallback when the worker cannot start (e.g. a bundle without this entry).
// A tile is an N x N cell heightfield at `size / N` blocks per cell, plus skirts and a water sheet.
import * as WG from './worldgen.js';

export const N = 64;                       // cells per tile edge
const H = WG.WORLD_H || WG.CH || 128, SEA = WG.SEA ?? 62;
const SNOW = SEA + (H - SEA) * 0.55;       // snow line (above it flat ground turns white)
const ROCK = [0.5, 0.52, 0.56], SNOWC = [0.93, 0.96, 1.0];
const SHALLOW = [0.26, 0.6, 0.96], DEEP = [0.13, 0.36, 0.86];   // matches the voxel water over its seabed

// fallback colours for the old worldgen (column(x,z) -> {h, biome}); tree canopies make forests darker
const BIO = { plains: [0.34, 0.68, 0.22], forest: [0.2, 0.46, 0.15], birch: [0.32, 0.58, 0.22], pine: [0.17, 0.36, 0.17],
  snow: [0.9, 0.94, 0.98], desert: [0.92, 0.82, 0.5] };
const SAND = [0.92, 0.84, 0.52], GRAVEL = [0.52, 0.5, 0.48];

export function sampler(gen, dim) {
  if (typeof gen.lodSample === 'function') return (x, z) => gen.lodSample(dim, x, z);
  const out = { h: 0, r: 0, g: 0, b: 0, water: -1 };
  return (x, z) => {
    const c = gen.column(x, z), h = c.h;
    let col = BIO[c.biome] || BIO.plains;
    if (h < SEA) col = h < SEA - 12 ? GRAVEL : SAND;
    else if (h <= SEA + 1 && c.biome !== 'snow') col = SAND;
    out.h = h; out.r = col[0]; out.g = col[1]; out.b = col[2]; out.water = h < SEA ? SEA : -1;
    return out;
  };
}

const hash = (x, z) => { let k = (x * 374761393 + z * 668265263) | 0; k = Math.imul(k ^ (k >>> 13), 1274126177); return ((k ^ (k >>> 16)) >>> 0) / 4294967296; };

// x0,z0: tile corner (blocks), size: tile edge (blocks)
export function buildTile(sample, x0, z0, size) {
  const t0 = performance.now();
  const s = size / N, G = N + 3;           // sample grid with a 1-cell apron for slopes
  const hh = new Float32Array(G * G), ww = new Float32Array(G * G), rgb = new Float32Array(G * G * 3), icy = new Uint8Array(G * G);
  let anyWater = false;
  // pass 1: one sample per vertex
  for (let j = 0; j < G; j++) for (let i = 0; i < G; i++) {
    const q = sample(x0 + (i - 1) * s, z0 + (j - 1) * s), k = j * G + i;
    let h = q.h;
    const wet = q.water > q.h;
    if (wet) { anyWater = true; if (h > q.water - 1) h = q.water - 1; }
    hh[k] = h + 1; ww[k] = wet ? q.water + 0.88 : -1; icy[k] = wet && q.ice ? 1 : 0;
    rgb[k * 3] = q.r; rgb[k * 3 + 1] = q.g; rgb[k * 3 + 2] = q.b;
  }
  // pass 2 (cells of 8..64 blocks): rivers are narrower than a cell, so dry valley-floor vertices
  // probe 4 nearby points and become wet when one hits water (keeps rivers continuous out to ~8 km)
  if (s >= 8 && s <= 64) {
    const o = s * 0.3, wet2 = [];
    for (let j = 1; j < G - 1; j++) for (let i = 1; i < G - 1; i++) {
      const k = j * G + i;
      if (ww[k] >= 0 || hh[k] > (hh[k - 1] + hh[k + 1] + hh[k - G] + hh[k + G]) * 0.25 + s * 0.05) continue;
      const x = x0 + (i - 1) * s, z = z0 + (j - 1) * s;
      for (const [dx, dz] of [[-o, -o], [o, -o], [-o, o], [o, o]]) {
        const q = sample(x + dx, z + dz);
        if (q.water > q.h) { wet2.push(k, q.water, q.ice ? 1 : 0, q.r, q.g, q.b); break; }
      }
    }
    for (let n = 0; n < wet2.length; n += 6) {
      const k = wet2[n], w = wet2[n + 1];
      ww[k] = w + 0.88; icy[k] = wet2[n + 2]; anyWater = true;
      if (hh[k] > w) hh[k] = w;
      rgb[k * 3] = wet2[n + 3]; rgb[k * 3 + 1] = wet2[n + 4]; rgb[k * 3 + 2] = wet2[n + 5];
    }
  }
  const V = (N + 1) * (N + 1), skirtN = 4 * N;
  // water cells and the (compacted) vertices they use
  const wmap = new Int32Array(anyWater ? V : 0).fill(-1), wcells = [];
  let nw = 0;
  if (anyWater) for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const k = (j + 1) * G + i + 1;
    if (ww[k] < 0 && ww[k + 1] < 0 && ww[k + G] < 0 && ww[k + G + 1] < 0) continue;
    const a = j * (N + 1) + i;
    for (const v of [a, a + 1, a + N + 1, a + N + 2]) if (wmap[v] < 0) wmap[v] = nw++;
    wcells.push(a);
  }
  const nv = V + skirtN + nw;
  const pos = new Float32Array(nv * 3), col = new Uint8Array(nv * 4);
  let minY = 1e9, maxY = -1e9;
  const put = (v, x, y, z, r, g, b, a) => {
    pos[v * 3] = x; pos[v * 3 + 1] = y; pos[v * 3 + 2] = z;
    col[v * 4] = Math.max(0, Math.min(255, r * 255)); col[v * 4 + 1] = Math.max(0, Math.min(255, g * 255)); col[v * 4 + 2] = Math.max(0, Math.min(255, b * 255)); col[v * 4 + 3] = a;
    if (y < minY) minY = y; if (y > maxY) maxY = y;
  };
  // terrain vertices: slope -> rock and darker, high + flat -> snow
  for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) {
    const k = (j + 1) * G + i + 1, h = hh[k];
    const gx = (hh[k + 1] - hh[k - 1]) / (2 * s), gz = (hh[k + G] - hh[k - G]) / (2 * s), sl = Math.hypot(gx, gz);
    let r = rgb[k * 3], g = rgb[k * 3 + 1], b = rgb[k * 3 + 2];
    const rock = Math.min(1, Math.max(0, (sl - 0.9) * 1.2));
    r += (ROCK[0] - r) * rock; g += (ROCK[1] - g) * rock; b += (ROCK[2] - b) * rock;
    const wx = x0 + i * s, wz = z0 + j * s;
    const snow = Math.min(1, Math.max(0, (h - SNOW - (hash(wx >> 3, wz >> 3) - 0.5) * 14) / 6)) * Math.max(0, 1 - Math.max(0, sl - 1.1) * 1.5);
    r += (SNOWC[0] - r) * snow; g += (SNOWC[1] - g) * snow; b += (SNOWC[2] - b) * snow;
    const dark = 1 - Math.min(0.3, sl * 0.12);
    put(j * (N + 1) + i, i * s, h, j * s, r * dark, g * dark, b * dark, 0);
  }
  // skirts: perimeter copies pushed down, hiding cracks to coarser/finer neighbours
  const drop = s * 3 + 6, ring = [];
  for (let i = 0; i < N; i++) ring.push(i);                                   // z = 0 edge
  for (let j = 0; j < N; j++) ring.push(j * (N + 1) + N);                     // x = N edge
  for (let i = N; i > 0; i--) ring.push(N * (N + 1) + i);                     // z = N edge
  for (let j = N; j > 0; j--) ring.push(j * (N + 1));                         // x = 0 edge
  for (let e = 0; e < skirtN; e++) {
    const v = ring[e];
    put(V + e, pos[v * 3], pos[v * 3 + 1] - drop, pos[v * 3 + 2], col[v * 4] / 255, col[v * 4 + 1] / 255, col[v * 4 + 2] / 255, 128);   // a=128: skirt
  }
  // water sheet: wet vertices at their level, dry neighbours extend the level so shores meet terrain
  const W0 = V + skirtN;
  if (nw) for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) {
    const m = wmap[j * (N + 1) + i];
    if (m < 0) continue;
    const k = (j + 1) * G + i + 1, v = W0 + m;
    let w = ww[k];
    if (w < 0) { let sum = 0, n = 0; for (const o of [1, -1, G, -G, G + 1, G - 1, -G + 1, -G - 1]) if (ww[k + o] >= 0) { sum += ww[k + o]; n++; } w = n ? sum / n : hh[k] - 4; }
    const depth = Math.max(0, w - hh[k]), t = Math.min(1, depth / 20);
    if (icy[k]) { put(v, i * s, w, j * s, 0.72, 0.84, 0.98, 0); continue; }
    put(v, i * s, w, j * s, SHALLOW[0] + (DEEP[0] - SHALLOW[0]) * t, SHALLOW[1] + (DEEP[1] - SHALLOW[1]) * t, SHALLOW[2] + (DEEP[2] - SHALLOW[2]) * t, 255);
  }
  // indices
  const idx = [];
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const a = j * (N + 1) + i, b = a + 1, c = a + N + 1, d = c + 1;
    if ((i + j) & 1) idx.push(a, c, b, b, c, d); else idx.push(a, c, d, a, d, b);
  }
  for (let e = 0; e < skirtN; e++) {
    const a = ring[e], b = ring[(e + 1) % skirtN], a2 = V + e, b2 = V + (e + 1) % skirtN;
    idx.push(a, b, a2, b, b2, a2, a, a2, b, b, a2, b2);                         // both windings: no culling surprises
  }
  for (const a of wcells) {
    const p = W0 + wmap[a], b = W0 + wmap[a + 1], c = W0 + wmap[a + N + 1], d = W0 + wmap[a + N + 2];
    idx.push(p, c, d, p, d, b);
  }
  return { pos, col, idx: new Uint16Array(idx), minY, maxY, ms: performance.now() - t0 };
}

// ---------- worker side ----------
const IS_WORKER = typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope;
if (IS_WORKER) {
  let gen = null, seed = null, epoch = 0, queue = [], busy = false;
  const step = () => {
    busy = false;
    const job = queue.shift();
    if (!job || !gen) return;
    const t = buildTile(sampler(gen, job.dim), job.x, job.z, job.size);
    self.postMessage({ t: 'tile', key: job.key, epoch: job.epoch, ...t }, [t.pos.buffer, t.col.buffer, t.idx.buffer]);
    kick();
  };
  const kick = () => { if (!busy && queue.length) { busy = true; setTimeout(step, 0); } };
  self.onmessage = (e) => {
    const m = e.data;
    if (m.t === 'init') { if (m.seed !== seed) { seed = m.seed; gen = new WG.WorldGen(seed); } epoch = m.epoch; queue = []; }
    else if (m.t === 'queue') { if (m.epoch === epoch) { queue = m.jobs; kick(); } }
  };
}
