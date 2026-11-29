// Far-terrain (LOD) tile sampler. Runs as a module Web Worker; lod.js also imports sampleTile()
// as a main-thread fallback when no worker starts. A tile is a T x T grid of exact worldgen samples
// (WorldGen.lodSample) packed as RGBA32F texels: r = surface top (h + 1), g = water top or -1,
// b = colour packed 0xRRGGBB, a = flags (bit 0 ice, a >> 1 = the surface block's light level). The GPU builds all geometry from it (src/lod.js).
// Instant far view: every queued tile first gets a preview (one sample per PV texels, bilinear between: ~16x
// cheaper, the whole horizon in well under a second), then the exact tile replaces it (lod.js cross-fades the
// layers). Finished tiles and structure summaries are kept in IndexedDB (seed + GEN_VERSION), so a world
// revisited shows its far terrain and castles at once.
import * as WG from './worldgen.js';
import { importSource } from './mcimport/blend.js';
import { structureSteps, roadMask, setBlockColours, treeBoxes, streetTexels, siteList, siteKey, siteSections } from './lod/structures.js';

export const N = 64;                       // cells per tile edge
export const T = N + 3;                    // texels per edge: 1-cell apron before, 2 after
export const PV = 4;                       // preview: one exact sample per PV texels (17 x 17 of 67 x 67)
const H = WG.WORLD_H || WG.CH || 128, SEA = WG.SEA ?? 62;
const SNOW = SEA + (H - SEA) * 0.55;       // snow line (above it flat ground turns white)
const ROCK = [0.5, 0.52, 0.56], SNOWC = [0.93, 0.96, 1.0];

// fallback colours for the old worldgen (column(x,z) -> {h, biome}); tree canopies make forests darker
const BIO = { plains: [0.34, 0.68, 0.22], forest: [0.2, 0.46, 0.15], birch: [0.32, 0.58, 0.22], pine: [0.17, 0.36, 0.17],
  snow: [0.9, 0.94, 0.98], desert: [0.92, 0.82, 0.5] };
const SAND = [0.92, 0.84, 0.52], GRAVEL = [0.52, 0.5, 0.48];

export function sampler(gen, dim) {
  if (typeof gen.lodSample === 'function') {
    // forests get volume: canopy height x cover from flora.lodCanopy(biome) (cached per biome kind)
    const canopy = dim === 0 && typeof gen.flora?.lodCanopy === 'function' ? gen.flora.lodCanopy : null, lift = new Map();
    return (x, z) => {
      const q = gen.lodSample(dim, x, z);
      if (canopy && q.biome != null && !(q.water > q.h)) {
        let v = lift.get(q.biome);
        if (v === undefined) { const bd = WG.BIOMES?.[q.biome]; const c = bd ? canopy(bd.magic ? 'magical_forest' : bd.name) : null; v = c ? [c.h, c.cover] : [0, 0]; lift.set(q.biome, v); }
        q.canopy = v[0] * v[1]; q.canopyH = v[0]; q.cover = v[1];
      }
      return q;
    };
  }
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
const c8 = (v) => Math.max(0, Math.min(255, Math.round(v * 255)));

// x0,z0: tile corner (blocks), size: tile edge (blocks). box: sample cell centres (stepped columns),
// else cell corners (faceted heightfield). Texel (ti, tj) is cell/vertex (ti - 1, tj - 1).
// sampleSteps is a generator that yields every few samples (the main-thread fallback runs it in
// small time slices); sampleTile runs it to the end (worker).
export function sampleTile(sample, x0, z0, size, box, gen = null) {
  const it = sampleSteps(sample, x0, z0, size, box, gen);
  let r;
  while (!(r = it.next()).done);
  return r.value;
}
// gen (worker only): also roads (cells up to 16 blocks) from the 2D world plan
export function* sampleSteps(sample, x0, z0, size, box, gen = null) {
  const t0 = performance.now();
  const s = size / N, G = T, off = box ? 0.5 : 0;
  const hh = new Float32Array(G * G), ww = new Float32Array(G * G), rgb = new Float32Array(G * G * 3), icy = new Uint8Array(G * G), lift = new Float32Array(G * G), canH = new Float32Array(G * G), cov = new Float32Array(G * G), glw = new Uint8Array(G * G);
  // the horizon rings (cells of 128+ blocks): a cell's centre sample misses the peaks and ridges inside it, so the
  // skyline there sagged into rounded humps. Four more samples a quarter cell out pull the cell most of the way up
  // to the highest of them (its colour too: snow caps and rock faces on the ridge), so the true mountain
  // silhouettes stand against the sky at 8-16 km
  const peaks = s >= 128 && box, po = s * 0.25;
  for (let j = 0; j < G; j++) for (let i = 0; i < G; i++) {
    const sx = x0 + (i - 1 + off) * s, sz = z0 + (j - 1 + off) * s;
    let q = sample(sx, sz);
    const k = j * G + i;
    let h = q.h, r = q.r, g = q.g, b = q.b;
    const wet = q.water > q.h;
    if (peaks && !wet) {
      let hm = h, qm = null;
      for (const [dx, dz] of [[-po, -po], [po, -po], [-po, po], [po, po]]) { const p = sample(sx + dx, sz + dz); if (p.h > hm && !(p.water > p.h)) { hm = p.h; qm = p; } }
      if (qm) { const w = 0.7 * Math.min(1, (hm - h) / (s * 0.2)); h += (hm - h) * 0.7; r += (qm.r - r) * w; g += (qm.g - g) * w; b += (qm.b - b) * w; }
    }
    if (wet && h > q.water - 1) h = q.water - 1;
    hh[k] = h + 1; ww[k] = wet ? q.water + 0.88 : -1; icy[k] = wet && q.ice ? 1 : 0; glw[k] = wet ? 0 : q.glow || 0; lift[k] = wet ? 0 : q.canopy || 0; canH[k] = wet ? 0 : q.canopyH || 0; cov[k] = q.cover || 0;
    rgb[k * 3] = r; rgb[k * 3 + 1] = g; rgb[k * 3 + 2] = b;
    if ((k & 3) === 3) yield;
  }
  // cells of 8..64 blocks: rivers are narrower than a cell, so dry valley-floor samples probe 4 nearby
  // points and turn wet when one hits water (keeps rivers continuous out to ~8 km)
  if (s >= 8 && s <= 64) {
    const o = s * 0.3, wet2 = [];
    for (let j = 1; j < G - 1; j++) for (let i = 1; i < G - 1; i++) {
      const k = j * G + i;
      if (ww[k] >= 0 || hh[k] > (hh[k - 1] + hh[k + 1] + hh[k - G] + hh[k + G]) * 0.25 + s * 0.05) continue;
      const x = x0 + (i - 1 + off) * s, z = z0 + (j - 1 + off) * s;
      for (const [dx, dz] of [[-o, -o], [o, -o], [-o, o], [o, o]]) {
        const q = sample(x + dx, z + dz);
        if (q.water > q.h) { wet2.push(k, q.water, q.ice ? 1 : 0, q.r, q.g, q.b); break; }
      }
      yield;
    }
    for (let n = 0; n < wet2.length; n += 6) {
      const k = wet2[n], w = wet2[n + 1];
      ww[k] = w + 0.88; icy[k] = wet2[n + 2];
      if (hh[k] > w) hh[k] = w;
      rgb[k * 3] = wet2[n + 3]; rgb[k * 3 + 1] = wet2[n + 4]; rgb[k * 3 + 2] = wet2[n + 5];
    }
  }
  // cells of 4+ blocks: a dry sample with 3-4 wet neighbours is a sub-cell feature (sea stack, islet, a pier
  // of rock); drawn at cell size it becomes a fat pillar, so it turns to water like its surroundings
  if (s >= 4) {
    const fix = [];
    for (let j = 1; j < G - 1; j++) for (let i = 1; i < G - 1; i++) {
      const k = j * G + i;
      if (ww[k] >= 0) continue;
      let n = 0, w = 0, h = 0, kw = -1;
      for (const o of [1, -1, G, -G]) if (ww[k + o] >= 0) { n++; w += ww[k + o]; h += hh[k + o]; kw = k + o; }
      if (n >= 3) fix.push(k, w / n, h / n, kw);
    }
    for (let f = 0; f < fix.length; f += 4) {
      const k = fix[f], kw = fix[f + 3];
      ww[k] = fix[f + 1]; hh[k] = Math.min(hh[k], fix[f + 2]); icy[k] = icy[kw];
      rgb[k * 3] = rgb[kw * 3]; rgb[k * 3 + 1] = rgb[kw * 3 + 1]; rgb[k * 3 + 2] = rgb[kw * 3 + 2];
    }
  }
  const roads = gen ? roadMask(gen, x0, z0, size, s, G, off) : null;
  if (roads) yield;
  // colour: slope -> rock and a little darker, high + flat -> snow
  const data = new Float32Array(G * G * 4), liftK = s >= 8 ? 1 : 0;   // cells <= 4: real trees as boxes instead
  let minY = 1e9, maxY = -1e9;
  for (let j = 0; j < G; j++) for (let i = 0; i < G; i++) {
    const k = j * G + i, h = hh[k];
    const kx0 = i > 0 ? k - 1 : k, kx1 = i < G - 1 ? k + 1 : k, kz0 = j > 0 ? k - G : k, kz1 = j < G - 1 ? k + G : k;
    const sl = Math.hypot((hh[kx1] - hh[kx0]) / ((kx1 - kx0) * s), (hh[kz1] - hh[kz0]) / ((kz1 - kz0) / G * s));
    let r = rgb[k * 3], g = rgb[k * 3 + 1], b = rgb[k * 3 + 2];
    const rock = Math.min(1, Math.max(0, (sl - 0.9) * 1.2));
    r += (ROCK[0] - r) * rock; g += (ROCK[1] - g) * rock; b += (ROCK[2] - b) * rock;
    const wx = x0 + (i - 1) * s, wz = z0 + (j - 1) * s;
    const snow = Math.min(1, Math.max(0, (h - SNOW - (hash(wx >> 3, wz >> 3) - 0.5) * 14) / 6)) * Math.max(0, 1 - Math.max(0, sl - 1.1) * 1.5);
    r += (SNOWC[0] - r) * snow; g += (SNOWC[1] - g) * snow; b += (SNOWC[2] - b) * snow;
    const dark = 1 - Math.min(0.25, sl * 0.1);
    if (roads && roads[k] > 0 && ww[k] < 0) { const m = roads[k] * 0.6; r += (0.55 - r) * m; g += (0.48 - g) * m; b += (0.38 - b) * m; }   // trodden road
    // canopy: cells of 8+ blocks carry the forest as one layer (height x cover), never as whole-cell crowns: a crown
    // the size of an 8-16 block cell at full tree height was a giant green cube (Leif 2026-11-29: "the trees are
    // huge"). Cells <= 4: the real trees come as boxes at their true size (treeBoxes). None on rock
    let lf = 0;
    if (ww[k] < 0 && liftK > 0 && !(roads && roads[k] > 0)) {
      const treeLine = Math.max(0, Math.min(1, (SNOW - 20 - h) / 30));   // forests thin out and stop below the snow line
      {
        lf = lift[k] * (1 - rock) * liftK * treeLine;
        if (lf > 0) { const d = 1 - 0.14 * Math.min(1, cov[k] * 1.4); r *= d; g *= d * 1.02; b *= d; }   // canopy a little darker than the ground
        // coarser cells carry the forest as one layer: a per-cell canopy texture (clumps lighter and darker, a
        // little height variation) so a forested valley reads as woodland from 3-10 km, not a flat green sheet
        if (lf > 0.5 && cov[k] > 0.2) { const tx = hash(wx >> 4, wz >> 4) - 0.5, m = 1 + tx * 0.28 * Math.min(1, cov[k] * 1.5); r *= m; g *= m; b *= m; lf *= 1 + tx * 0.5; }
      }
    }
    data[k * 4] = h + lf; data[k * 4 + 1] = ww[k];
    data[k * 4 + 2] = c8(r * dark) * 65536 + c8(g * dark) * 256 + c8(b * dark);
    data[k * 4 + 3] = icy[k] + 2 * glw[k];   // flags: bit 0 ice, the rest the surface's light level (emissive ground)
    const top = Math.max(h + lf, ww[k]);
    if (h < minY) minY = h; if (top > maxY) maxY = top;
    if (i === G - 1) yield;
  }
  return { data, minY, maxY, ms: performance.now() - t0 };
}

// Preview tile: exact samples at every PV-th texel (plus the last), the texels between filled bilinearly in
// height and colour (water: the nearest sample's water top, the ground never above it), snow / rock from the
// sampled points. Same texel layout as sampleSteps, so the GPU draws it like any tile; lod.js fades the exact
// tile in over it when it arrives. ~1/16 of the work of a full tile.
export function samplePreview(sample, x0, z0, size, box) {
  const t0 = performance.now();
  const s = size / N, G = T, off = box ? 0.5 : 0;
  const P = [];                               // sampled texel indices along one axis: 0, PV, 2PV ... G-1
  for (let i = 0; i < G - 1; i += PV) P.push(i); P.push(G - 1);
  const M = P.length, hh = new Float32Array(M * M), ww = new Float32Array(M * M), rgb = new Float32Array(M * M * 3), icy = new Uint8Array(M * M), glw = new Uint8Array(M * M), lift = new Float32Array(M * M);
  for (let b = 0; b < M; b++) for (let a = 0; a < M; a++) {
    const q = sample(x0 + (P[a] - 1 + off) * s, z0 + (P[b] - 1 + off) * s), k = b * M + a;
    let h = q.h;
    const wet = q.water > q.h;
    if (wet && h > q.water - 1) h = q.water - 1;
    hh[k] = h + 1; ww[k] = wet ? q.water + 0.88 : -1; icy[k] = wet && q.ice ? 1 : 0; glw[k] = wet ? 0 : q.glow || 0; lift[k] = wet || s < 8 ? 0 : q.canopy || 0;
    rgb[k * 3] = q.r; rgb[k * 3 + 1] = q.g; rgb[k * 3 + 2] = q.b;
  }
  // colour tweaks as the full tile (slope rock, snow) at the sampled points
  for (let b = 0; b < M; b++) for (let a = 0; a < M; a++) {
    const k = b * M + a, ka = a > 0 ? k - 1 : k, kb = a < M - 1 ? k + 1 : k, kc = b > 0 ? k - M : k, kd = b < M - 1 ? k + M : k;
    const sl = Math.hypot((hh[kb] - hh[ka]) / Math.max(1, (P[Math.min(M - 1, a + 1)] - P[Math.max(0, a - 1)]) * s), (hh[kd] - hh[kc]) / Math.max(1, (P[Math.min(M - 1, b + 1)] - P[Math.max(0, b - 1)]) * s));
    const rock = Math.min(1, Math.max(0, (sl - 0.9) * 1.2)), snow = Math.min(1, Math.max(0, (hh[k] - SNOW) / 6)) * Math.max(0, 1 - Math.max(0, sl - 1.1) * 1.5), dark = 1 - Math.min(0.25, sl * 0.1);
    let r = rgb[k * 3], g = rgb[k * 3 + 1], c = rgb[k * 3 + 2];
    r += (ROCK[0] - r) * rock; g += (ROCK[1] - g) * rock; c += (ROCK[2] - c) * rock;
    r += (SNOWC[0] - r) * snow; g += (SNOWC[1] - g) * snow; c += (SNOWC[2] - c) * snow;
    rgb[k * 3] = r * dark; rgb[k * 3 + 1] = g * dark; rgb[k * 3 + 2] = c * dark;
    lift[k] *= 1 - rock;
  }
  const data = new Float32Array(G * G * 4);
  let minY = 1e9, maxY = -1e9;
  // bilinear fill: texel i lies between sampled columns P[a] and P[a+1]
  const seg = new Int16Array(G), fr = new Float32Array(G);
  for (let i = 0, a = 0; i < G; i++) { while (a < M - 2 && P[a + 1] <= i) a++; seg[i] = a; fr[i] = (i - P[a]) / (P[a + 1] - P[a]); }
  for (let j = 0; j < G; j++) for (let i = 0; i < G; i++) {
    const a = seg[i], b = seg[j], u = fr[i], v = fr[j], k00 = b * M + a, k10 = k00 + 1, k01 = k00 + M, k11 = k01 + 1;
    const w00 = (1 - u) * (1 - v), w10 = u * (1 - v), w01 = (1 - u) * v, w11 = u * v;
    let h = hh[k00] * w00 + hh[k10] * w10 + hh[k01] * w01 + hh[k11] * w11 + lift[k00] * w00 + lift[k10] * w10 + lift[k01] * w01 + lift[k11] * w11;
    const r = rgb[k00 * 3] * w00 + rgb[k10 * 3] * w10 + rgb[k01 * 3] * w01 + rgb[k11 * 3] * w11;
    const g = rgb[k00 * 3 + 1] * w00 + rgb[k10 * 3 + 1] * w10 + rgb[k01 * 3 + 1] * w01 + rgb[k11 * 3 + 1] * w11;
    const c = rgb[k00 * 3 + 2] * w00 + rgb[k10 * 3 + 2] * w10 + rgb[k01 * 3 + 2] * w01 + rgb[k11 * 3 + 2] * w11;
    const kn = u < 0.5 ? (v < 0.5 ? k00 : k01) : (v < 0.5 ? k10 : k11);   // nearest sample: water, ice, glow
    const w = ww[kn];
    if (w >= 0 && h > w - 0.12) h = w - 0.12;
    const o = (j * G + i) * 4;
    data[o] = h; data[o + 1] = w; data[o + 2] = c8(r) * 65536 + c8(g) * 256 + c8(c); data[o + 3] = icy[kn] + 2 * glw[kn];
    const top = Math.max(h, w);
    if (h < minY) minY = h; if (top > maxY) maxY = top;
  }
  // peaks between samples are missed (a 64-block cell's samples lie 256 blocks apart): a margin by the cell size
  // so the frustum box still holds them
  return { data, minY: minY - Math.min(16, s * 0.5), maxY: maxY + Math.min(130, 8 + s * 1.6), ms: performance.now() - t0 };
}

// ---------- tile cache (IndexedDB, worker side) ----------
// one database; keys 'seed|GEN|CACHE_V|dim|tileKey' -> { d: Float32Array (full tile), minY, maxY } in 'tiles' and
// { b, l, r } (boxes, lights, roads) in 'structs'. Imported worlds are not cached (their blend is not in the key).
// Any failure (private mode, quota, no IndexedDB in this worker) just falls back to sampling.
const CACHE_V = 5, CACHE_CAP = 1400;      // tiles kept (~100 MB at 72 KB each); more -> cleared at the next start
let db = null, dbTried = false, cacheOn = typeof indexedDB !== 'undefined';
function openCache() {
  if (db || dbTried || !cacheOn) return Promise.resolve(db);
  dbTried = true;
  return new Promise((res) => {
    try {
      const rq = indexedDB.open('ew-lod', 1);
      rq.onupgradeneeded = () => { const d = rq.result; if (!d.objectStoreNames.contains('tiles')) d.createObjectStore('tiles'); if (!d.objectStoreNames.contains('structs')) d.createObjectStore('structs'); };
      rq.onsuccess = () => {
        db = rq.result; db.onversionchange = () => { db.close(); db = null; cacheOn = false; };
        try {   // bounded: when the store has grown past the cap, start over (the current world refills in seconds)
          const c = db.transaction('tiles', 'readonly').objectStore('tiles').count();
          c.onsuccess = () => { if (c.result > CACHE_CAP) for (const s of ['tiles', 'structs']) { try { db.transaction(s, 'readwrite').objectStore(s).clear(); } catch { /* best effort */ } } };
        } catch { /* best effort */ }
        res(db);
      };
      rq.onerror = rq.onblocked = () => { cacheOn = false; res(null); };
    } catch { cacheOn = false; res(null); }
  });
}
function cacheGet(store, key) {
  return openCache().then(d => new Promise((res) => {
    if (!d) return res(undefined);
    try { const rq = d.transaction(store, 'readonly').objectStore(store).get(key); rq.onsuccess = () => res(rq.result); rq.onerror = () => res(undefined); } catch { res(undefined); }
  }));
}
function cachePut(store, key, val) {
  openCache().then(d => { if (!d) return; try { d.transaction(store, 'readwrite').objectStore(store).put(val, key); } catch { /* quota: fine */ } });
}

// ---------- worker side ----------
const IS_WORKER = typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope;
if (IS_WORKER) {
  // Terrain jobs never wait (Leif saw sky holes while walking: the old pause stopped the tiles under unready
  // columns exactly when they were needed); within them every preview comes before any exact tile. Structure
  // jobs run in ~30 ms slices, give way to any terrain job, and pause while chunk streaming is busy or the
  // near world is not yet playable (pause.all / pause.struct, set by lod.js).
  let gen = null, seed = null, epoch = 0, queue = [], busy = false, cur = null, pause = { all: false, struct: false }, pre = null;
  // far sites: the latest want (player position, view direction, range) from lod.js; every site goes out once per epoch
  let siteWant = null, sentSites = new Set(), curSite = null, siteTurn = false, siteCands = null;
  const nextSite = () => {
    const w = siteWant; if (!w || !gen) return null;
    if (!siteCands || siteCands.w !== w) {
      let list = [];
      try { list = siteList(gen, w.x - w.r, w.z - w.r, w.x + w.r, w.z + w.r); } catch { list = []; }
      // landmarks first: footprint over distance, what the camera faces before what lies behind
      const pr = (st) => { const dx = st.x - w.x, dz = st.z - w.z, d = Math.hypot(dx, dz) + 1, foot = st.foot || st.r || 16; const face = d < 64 ? 1 : 1 + 0.8 * (1 - (dx * w.fx + dz * w.fz) / d); return d * face / Math.sqrt(foot); };
      siteCands = { w, list: list.filter(st => Math.hypot(st.x - w.x, st.z - w.z) <= w.r).sort((a, b) => pr(a) - pr(b)) };
    }
    while (siteCands.list.length) { const st = siteCands.list.shift(); if (!sentSites.has(siteKey(st))) return st; }
    return null;
  };
  const post = (m, tr) => self.postMessage(m, tr);
  const drop = (j) => { const i = queue.indexOf(j); if (i >= 0) queue.splice(i, 1); };
  const ckey = (job) => pre ? pre + job.dim + '|' + job.key : null;
  const step = async () => {
    busy = true;
    const next = () => { busy = false; kick(); };
    if (!gen) { busy = false; return; }
    let ti = queue.findIndex(j => !j.struct && j.pv);
    if (ti < 0) ti = queue.findIndex(j => !j.struct);
    if (ti >= 0) {
      const job = queue[ti];
      const ck = ckey(job);
      const hit = job.pv && ck ? await cacheGet('tiles', ck) : undefined;   // the cache is asked once per tile, before its preview
      if (job.epoch !== epoch) { drop(job); return next(); }
      if (hit && hit.d && hit.d.length === T * T * 4) {
        drop(job);
        post({ t: 'tile', key: job.key, epoch: job.epoch, data: hit.d, minY: hit.minY, maxY: hit.maxY, ms: 0, cached: true }, [hit.d.buffer]);
      } else if (job.pv) {
        job.pv = false;
        try { const p = samplePreview(sampler(gen, job.dim), job.x, job.z, job.size, job.box); post({ t: 'tile', key: job.key, epoch: job.epoch, preview: true, ...p }, [p.data.buffer]); }
        catch (err) { drop(job); post({ t: 'fail', key: job.key, epoch: job.epoch, err: String(err && err.stack || err).slice(0, 300) }); }
      } else {
        drop(job);
        try {
          const t = sampleTile(sampler(gen, job.dim), job.x, job.z, job.size, job.box, null);   // roads come with the structure job (route planning is slow)
          if (ck) cachePut('tiles', ck, { d: t.data.slice(), minY: t.minY, maxY: t.maxY });
          post({ t: 'tile', key: job.key, epoch: job.epoch, ...t }, [t.data.buffer]);
        } catch (err) { post({ t: 'fail', key: job.key, epoch: job.epoch, err: String(err && err.stack || err).slice(0, 300) }); }   // never stall the queue
      }
      return next();
    }
    if (pause.all) { busy = false; return; }                            // the near world is not playable yet: structure work waits (mid-job too)
    // 1:1 far structures (src/lod/farstruct.js): preloaded nearest-landmark-first, one site at a time in ~30 ms slices,
    // alternating with the tile structure jobs; a cached site goes out at once
    if (siteWant && !pause.struct && (!cur || (siteTurn = !siteTurn))) {   // block emission waits while chunk streaming is busy (as the exact pass)
      if (!curSite) {
        const site = nextSite();
        if (site) {
          const key = siteKey(site), ck = pre ? pre + 'site|' + key : null;
          sentSites.add(key);
          const hit = ck ? await cacheGet('structs', ck) : undefined;
          if (hit && hit.ids) { post({ t: 'site', key, epoch, ...hit.v, secs: hit.secs, ids: hit.ids, lit: hit.lit, lights: hit.lights }, [hit.secs.buffer, hit.ids.buffer, hit.lit?.buffer, hit.lights?.buffer].filter(Boolean)); return next(); }
          if (hit && hit.none) return next();
          curSite = { key, ck, it: siteSections(gen, site) };
        }
      }
      if (curSite) {
        const t1 = performance.now();
        try {
          let r; while (!(r = curSite.it.next()).done) if (performance.now() - t1 > 30) break;
          if (r.done) {
            const d = r.value;
            if (d) { if (curSite.ck) cachePut('structs', curSite.ck, { v: { x0: d.x0, z0: d.z0, x1: d.x1, z1: d.z1, y0: d.y0, y1: d.y1 }, secs: d.secs.slice(), ids: d.ids.slice(), lit: d.lit.slice(), lights: d.lights.slice() }); post({ t: 'site', key: curSite.key, epoch, ...d }, [d.secs.buffer, d.ids.buffer, d.lit.buffer, d.lights.buffer]); }
            else if (curSite.ck) cachePut('structs', curSite.ck, { none: 1 });
            curSite = null;
          }
        } catch (err) { post({ t: 'site', key: curSite.key, epoch, err: String(err && err.message || err).slice(0, 200) }); curSite = null; }
        return next();
      }
    }
    // pause.struct (chunk streaming busy): only the coarse pass runs (a plan + milliseconds per site), the block
    // emission waits for calm; structureSteps asks exactOK() per site
    const t0 = performance.now();
    if (!cur) {
      const job = queue.shift(); if (!job) { busy = false; return; }
      const ck = ckey(job), hit = ck ? await cacheGet('structs', ck) : undefined;
      if (job.epoch !== epoch) return next();
      // a finished summary (m 0) ends the job; a coarse one (m 1: the exact pass never ran) shows at once and the
      // job goes on below to finish it
      if (hit && (hit.b || hit.l || hit.r)) { post({ t: 'boxes', key: job.key, epoch: job.epoch, boxes: hit.b || null, lights: hit.l || null, roads: hit.r || null, more: !!hit.m, ms: 0, cached: true }, [hit.b, hit.r, hit.l].filter(Boolean).map(a => a.buffer)); if (!hit.m) return next(); }
      // roads first (a sparse list of texel index, strength for cells up to 16 blocks), then the structures
      const s = job.size / N, it = (function* () {
        const m = s <= 16 ? roadMask(gen, job.x, job.z, job.size, s, T, 0.5) : null, roads = [];
        if (m) for (let k = 0; k < m.length; k++) if (m[k] > 0) roads.push(k, m[k], -1);   // (texel, strength, colour or -1 = road)
        yield;
        const st = yield* structureSteps(gen, job.x, job.z, job.size, s, 2, () => !pause.struct);   // at most 2 new plans and one block emission per job
        yield;
        const tb = s <= 4 ? treeBoxes(gen, job.x, job.z, job.size) : null;     // near rings: the real trees
        if (s <= 16) roads.push(...streetTexels(job.x, job.z, job.size, s, T, 0.5));   // town streets in their block colours
        let boxes = st?.boxes || null;
        if (tb) { const o = new Float32Array((boxes?.length || 0) + tb.length); if (boxes) o.set(boxes); o.set(tb, boxes?.length || 0); boxes = o; }
        return { boxes, lights: st?.lights || null, more: !!st?.more, roads: roads.length ? new Float32Array(roads) : null };
      })();
      cur = { job, it, t0, ck };
    }
    try {
      let r;
      while (!(r = cur.it.next()).done) if (performance.now() - t0 > 30) break;
      if (r.done) {
        const b = r.value?.boxes || null, rd = r.value?.roads || null, li = r.value?.lights || null, more = !!r.value?.more;
        if (cur.ck && (b || rd || li)) cachePut('structs', cur.ck, { b: b && b.slice(), l: li && li.slice(), r: rd && rd.slice(), m: more ? 1 : 0 });   // m 1: coarse so far, a revisit shows it at once and finishes it
        post({ t: 'boxes', key: cur.job.key, epoch: cur.job.epoch, boxes: b, lights: li, roads: rd, more, ms: performance.now() - cur.t0 }, [b, rd, li].filter(Boolean).map(a => a.buffer)); cur = null;
      }
    } catch (err) { post({ t: 'boxes', key: cur.job.key, epoch: cur.job.epoch, boxes: null, err: String(err && err.stack || err).slice(0, 300) }); cur = null; }
    next();
  };
  const sitesLeft = () => !!curSite || (!!siteWant && (!siteCands || siteCands.w !== siteWant || siteCands.list.length > 0));
  const kick = () => { if (!busy && gen && (queue.some(j => !j.struct) || (!pause.all && (queue.length || cur || sitesLeft())))) { busy = true; setTimeout(step, 0); } };
  self.onmessage = (e) => {
    const m = e.data;
    if (m.t === 'init' && m.colours) setBlockColours(m.colours);
    if (m.t === 'init') {
      cur = null;
      if (m.seed !== seed || m.imported !== undefined) { seed = m.seed; gen = new WG.WorldGen(seed); if (m.imported) gen.setImported?.(importSource(m.imported)); }   // far terrain over and round an imported world
      epoch = m.epoch; queue = []; sentSites = new Set(); curSite = null; siteCands = null; siteWant = null;
      pre = m.imported || m.seed == null ? null : String(m.seed) + '|' + (WG.GEN_VERSION ?? 0) + '|' + CACHE_V + '|';
    }
    else if (m.t === 'sites') { if (m.epoch === epoch) { siteWant = m.want; if (m.have) for (const k of m.have) sentSites.add(k); kick(); } }
    else if (m.t === 'pause') { pause = { all: !!m.all, struct: !!m.struct }; kick(); }
    else if (m.t === 'queue') { if (m.epoch === epoch) { queue = cur ? m.jobs.filter(j => !(j.struct && j.key === cur.job.key)) : m.jobs; kick(); } }
  };
}
