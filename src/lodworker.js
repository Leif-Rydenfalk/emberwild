// Far-terrain (LOD) tile sampler. Runs as a module Web Worker; lod.js also imports sampleTile()
// as a main-thread fallback when no worker starts. A tile is a T x T grid of exact worldgen samples
// (WorldGen.lodSample) packed as RGBA32F texels: r = surface top (h + 1), g = water top or -1,
// b = colour packed 0xRRGGBB, a = flags (bit 0 ice, a >> 1 = the surface block's light level). The GPU builds all geometry from it (src/lod.js).
// Instant far view: every queued tile first gets a preview (one sample per PV texels, bilinear between: ~16x
// cheaper, the whole horizon in well under a second), then the exact tile replaces it (lod.js cross-fades the
// layers). Finished tiles and structure summaries are kept in IndexedDB (seed + GEN_VERSION), so a world
// revisited shows its far terrain and castles at once.
import { SITE_RULES } from './siterules.js';
import { genLoad } from './core/genwasm.js';
import * as WG from './worldgen.js';
import { importSource } from './mcimport/blend.js';
import { structureSteps, roadMask, setBlockColours, treeBoxes, streetTexels, siteList, siteKey, siteSections } from './lod/structures.js';
import { setupBlocks, meshSteps, siteSource, packPart, setWaterSides } from './lod/farmesh.js';
import { treeSprites, setTreeColours } from './lod/treesprites.js';
import { forestBlock, tileGround, texelView, setForestColours } from './lod/forestgen.js';
import { TreeLib } from './lod/treelib.js';   // far trees: the chunk's pooled tree models, meshed once (lod/farforest.js draws them as instances)   // far tiles' trees as voxel instances (lod/farforest.js draws them)   // far trees as pixel-art sprites of their real models (lod/fartrees.js draws them)
import { computeHorizon, cellHeights } from './lod/horizon.js';   // horizon occlusion tables (lod.js horizon)     // far detail meshed here, with the chunk mesher
import { patchSteps, patchSource, patchLight, rle, unrle, PATCH } from './lod/surfgen.js';
import { fateFor } from './structgen/evil.js';   // the evil field's site fates off the main thread (sky.js updateEvil)   // the real-block surface ring

import { N, TREE_CELL, T, PV } from './lod/constants.js';
export { N, TREE_CELL, T, PV };
let FOREST_CELL = 0;                       // tiles with cells up to this many blocks (beyond TREE_CELL) carry their trees as voxel instances (lod/forestgen.js; set by init 'forest'), coarser ones the canopy layer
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
  // far forest tiles (cells of 8 and 16): the flora's view of every texel (biome, climate, roads and settlements, the
  // surface block), so the tile's trees need no terrain column of their own (lod/forestgen.js texelView)
  const fv = box && s >= 8 && s <= 16 ? new Array(G * G) : null;
  for (let j = 0; j < G; j++) for (let i = 0; i < G; i++) {
    const sx = x0 + (i - 1 + off) * s, sz = z0 + (j - 1 + off) * s;
    let q = sample(sx, sz);
    const k = j * G + i;
    if (fv && q.c) { const c = q.c, bd = WG.BIOMES?.[c.biome] || {}; fv[k] = { biome: bd.magic ? 'magical_forest' : bd.name, climate: { temp: c.T, humid: c.Hm, magic: bd.magic ? Math.max(0.9, c.magic || 0) : Math.min(c.magic || 0, 0.5), sub: c.sub, blight: c.blight || 0, war: c.war }, noTrees: !!(c.road || c.settle > 0.05 || c.imp > 0.25), surfaceBlock: q.top, surfaceY: c.h }; }
    let h = q.h, r = q.r, g = q.g, b = q.b;
    const wet = q.water > q.h;
    if (peaks && !wet) {
      let hm = h, qm = null;
      for (const [dx, dz] of [[-po, -po], [po, -po], [-po, po], [po, po]]) { const p = sample(sx + dx, sz + dz); if (p.h > hm && !(p.water > p.h)) { hm = p.h; qm = p; } }
      if (qm) { const w = 0.7 * Math.min(1, (hm - h) / (s * 0.2)); h += (hm - h) * 0.7; r += (qm.r - r) * w; g += (qm.g - g) * w; b += (qm.b - b) * w; }
    }
    if (wet && h > q.water - 1) h = q.water - 1;
    hh[k] = h + 1; ww[k] = wet ? q.water + 0.88 : -1; icy[k] = wet && q.ice ? 1 : 0; glw[k] = wet ? 0 : q.glow || 0; lift[k] = wet || s <= TREE_CELL ? 0 : q.canopy || 0; canH[k] = wet ? 0 : q.canopyH || 0; cov[k] = q.cover || 0;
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
  const data = new Float32Array(G * G * 4), liftK = s > TREE_CELL ? 1 : 0, lifts = FOREST_CELL && s > TREE_CELL && s <= FOREST_CELL ? new Float32Array(G * G) : null;   // forest tiles keep their canopy lift apart: the main thread takes it off when the tile's trees arrive (lod/farforest.js)   // tiles with tree sprites (lod/fartrees.js) draw no canopy layer: the real trees stand there instead   // the forest as one canopy layer at every cell size (Leif 2026-11-29: "the huge LOD trees need to stop": no tree boxes; pixel-art impostors of the real trees come next)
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
    data[k * 4] = h + lf; data[k * 4 + 1] = ww[k]; if (lifts) lifts[k] = lf;
    data[k * 4 + 2] = c8(r * dark) * 65536 + c8(g * dark) * 256 + c8(b * dark);
    data[k * 4 + 3] = icy[k] + 2 * glw[k];   // flags: bit 0 ice, the rest the surface's light level (emissive ground)
    const top = Math.max(h + lf, ww[k]);
    if (h < minY) minY = h; if (top > maxY) maxY = top;
    if (i === G - 1) yield;
  }
  return { data, minY, maxY, ms: performance.now() - t0, lifts, fv };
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
    hh[k] = h + 1; ww[k] = wet ? q.water + 0.88 : -1; icy[k] = wet && q.ice ? 1 : 0; glw[k] = wet ? 0 : q.glow || 0; lift[k] = wet ? 0 : q.canopy || 0;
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
const CACHE_V = 9, CACHE_CAP = 1400;      // 9: block colours averaged in linear light (lod/blockcolors.js); tiles kept (~100 MB at 72 KB each); more -> cleared at the next start
// built ring patches (round 10): MESH_V bumps whenever farmesh.js / surfgen.js change a patch's mesh; at most MESH_CAP
// patches (~0.5-0.9 GB), then the store starts over at the next start
const MESH_V = 1, MESH_CAP = 160;   // 1: round 10 (only the water faces that can be seen)
let db = null, dbTried = false, cacheOn = typeof indexedDB !== 'undefined';
function openCache() {
  if (db || dbTried || !cacheOn) return Promise.resolve(db);
  dbTried = true;
  return new Promise((res) => {
    try {
      // version 3: v0.53.53 (the sections experiment) upgraded the database to 2 and dropped 'tiles'; opening it at 1
      // failed with a VersionError and the cache stayed off for good. Every needed store is (re)made here
      // version 4 (round 10): a 'mesh' store for built ring patches (packed parts, ~2-6 MB each), capped on its own
      const rq = indexedDB.open('ew-lod', 4);
      rq.onupgradeneeded = () => { const d = rq.result; for (const n of ['tiles', 'structs', 'mesh']) if (!d.objectStoreNames.contains(n)) d.createObjectStore(n); };
      rq.onsuccess = () => {
        db = rq.result; db.onversionchange = () => { db.close(); db = null; cacheOn = false; };
        try {   // bounded: when the store has grown past the cap, start over (the current world refills in seconds)
          const c = db.transaction('tiles', 'readonly').objectStore('tiles').count();
          c.onsuccess = () => { if (c.result > CACHE_CAP) for (const s of ['tiles', 'structs']) { try { db.transaction(s, 'readwrite').objectStore(s).clear(); } catch { /* best effort */ } } };
          const cm = db.transaction('mesh', 'readonly').objectStore('mesh').count();
          cm.onsuccess = () => { if (cm.result > MESH_CAP) { try { db.transaction('mesh', 'readwrite').objectStore('mesh').clear(); } catch { /* best effort */ } } };
        } catch { /* best effort */ }
        res(db);
      };
      rq.onerror = rq.onblocked = () => { cacheOn = false; res(null); };
    } catch { cacheOn = false; res(null); }
  });
}
// Time-boxed (round 14): a read the database never answers (Leif's M1, v0.53.134: LOD worker 0 `busy` in one site step for
// 209 s with 209 tiles queued, the chunk workers' cache reads 3-7 s each) used to keep the worker's step pending for good;
// after CACHE_WAIT the step goes on without the cache (a late answer is ignored)
const CACHE_WAIT = 2500;
function cacheGet(store, key) {
  return new Promise((res) => {
    let done = false; const end = (v) => { if (!done) { done = true; res(v); } };
    setTimeout(() => end(undefined), CACHE_WAIT);
    openCache().then(d => {
      if (!d) return end(undefined);
      try { const rq = d.transaction(store, 'readonly').objectStore(store).get(key); rq.onsuccess = () => end(rq.result); rq.onerror = () => end(undefined); } catch { end(undefined); }
    }, () => end(undefined));
  });
}
// synchronous put (the value is cloned now): for values whose buffers are transferred right after; skipped while the
// database is not open yet
function cachePutNow(store, key, val) {
  if (!db) { openCache(); return false; }
  try { db.transaction(store, 'readwrite').objectStore(store).put(val, key); return true; } catch { return false; }
}
function cachePut(store, key, val) {
  openCache().then(d => { if (!d) return; try { d.transaction(store, 'readwrite').objectStore(store).put(val, key); } catch { /* quota: fine */ } });
}

// ---------- worker side ----------
const IS_WORKER = typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope;
// 1:1 far structures at a voxel resolution by distance (src/lod/farmesh.js): the real blocks to 400 m, then 2, 4
// and 8 blocks per cell (a castle and its town: ~300 k quads 1:1, ~75 k at 2, ~15 k at 4, ~3 k at 8); 10 % hysteresis
export const SITE_LEVELS = [[400, 1], [1000, 2], [2000, 4], [Infinity, 8]];
const levelAt = (d) => { for (const [r, f] of SITE_LEVELS) if (d < r) return f; return 8; };
export function siteLevel(d, cur) {
  const f = levelAt(d);
  if (cur > 0 && cur !== f && (levelAt(d * 1.1) === cur || levelAt(d * 0.9) === cur)) return cur;
  return f;
}
if (IS_WORKER) {
  // Terrain jobs never wait (Leif saw sky holes while walking: the old pause stopped the tiles under unready
  // columns exactly when they were needed); within them every preview comes before any exact tile. Background work
  // (the real-block surface ring, the far structures, the tile structure jobs) runs in ~30 ms slices, takes turns,
  // gives way to any terrain job, and pauses while chunk streaming is busy or the near world is not yet playable
  // (pause.all / pause.struct, set by lod.js).
  let hzAt = null, hzGen = null;
  const treeSent = new Set(), treeDone = new Set();   // tree sprite keys and completed tiles this worker sent in this epoch (lod/treesprites.js)
  // a near tile's trees (cells <= TREE_CELL blocks: out to ~770 blocks) as sprite instances; coarser tiles keep the canopy layer
  // sliced: one 64 x 64 block of the tile per turn (flora treesIn builds new tree models: up to seconds for a fresh tile),
  // so terrain, the ring and the sites never wait on it
  let treeJobs = [], curTree = null;
  const postTrees = (job) => {
    if (job.dim !== 0 || job.size / N > TREE_CELL || !gen?.flora?.treesIn) return;
    if (treeDone.has(job.key) || (curTree && curTree.job.key === job.key) || treeJobs.some(q => q.key === job.key)) return;
    treeJobs.push(job);
  };
  // a far tile's trees (cells of 8 and 16 blocks: ~770 to ~1540 blocks) as voxel instances on the tile's own ground
  // (lod/forestgen.js), ~40 ms a turn; the tile's heights are copied before its data goes to the main thread
  const postForest = (job, d, lf, fv = null) => {
    const s = job.size / N;
    if (!FOREST_CELL || job.dim !== 0 || s <= TREE_CELL || s > FOREST_CELL || !gen?.flora?.treesFar || !lf) return;
    const g = new Float32Array(T * T * 2);   // the bare ground (height without the canopy lift, water)
    for (let k = 0; k < T * T; k++) { g[k * 2] = d[k * 4] - lf[k]; g[k * 2 + 1] = d[k * 4 + 1]; }
    let any = false; for (let k = 0; k < lf.length && !any; k++) any = lf[k] > 0;
    if ((curForest && curForest.job.key === job.key) || forestJobs.some(q => q.key === job.key)) return;   // a re-sent tile: one job (lod/farforest.js takes the lift off once)
    forestJobs.push({ forest: true, key: job.key, epoch: job.epoch, x: job.x, z: job.z, size: job.size, ground: tileGround(g, T, job.x, job.z, s, job.box, 2), lat: Math.max(16, s * 2), view: fv ? texelView(fv, T, job.x, job.z, s, job.box) : null, lift: any ? lf : null });
  };
  let forestJobs = [], curForest = null, forestTurns = 0, forestDone = 0, forestErr = '';
  let treeLib = new TreeLib(); const libSent = new Set();   // library meshes (key|f) this worker sent in this epoch
  const runForest = async () => {
    if (!curForest) {
      // nearest tile first (the last structure want is where the player is); tiles far out of range are dropped
      const w = siteWant; let bi = -1, bd = Infinity;
      for (let i = 0; i < forestJobs.length; i++) {
        const q = forestJobs[i], d = w ? Math.hypot(q.x + q.size / 2 - w.x, q.z + q.size / 2 - w.z) : i;
        if (w && d > 6000) { forestJobs.splice(i--, 1); continue; }
        if (d < bd) { bd = d; bi = i; }
      }
      if (bi < 0) return false;
      const job = forestJobs.splice(bi, 1)[0]; curForest = { job, i: 0, inst: [], used: null, mi: 0, meshes: [] };
    }
    const c = curForest, j = c.job, B = 64, n = Math.ceil(j.size / B), t0 = performance.now(), s0 = j.size / N;
    if (j.epoch !== epoch) { curForest = null; return true; }
    beat('forest ' + j.key + ' ' + c.i); forestTurns++;
    while (c.i < n * n && performance.now() - t0 < 40) {   // 64 x 64 blocks for ~40 ms a turn
      const bx = c.i % n, bz = Math.floor(c.i / n);
      try { const r = forestBlock(gen, j.x + bx * B, j.z + bz * B, B, j.ground, j.view ? s0 : j.lat, treeLib, j.view); if (r) c.inst.push(r); } catch (err) { forestErr = String(err && err.message || err).slice(0, 160); }   // a block that fails shows no trees
      c.i++;
    }
    if (c.i < n * n) return true;
    // the library models these trees use, meshed at this tile's voxel size (lod/treelib.js; once per model, size and worker)
    const f = j.size / N >= 16 ? 4 : 2;
    if (!c.used) { const u = new Set(); for (const a of c.inst) for (let k = 3; k < a.length; k += 5) u.add(a[k]); c.used = [...u]; }
    while (c.mi < c.used.length && performance.now() - t0 < 40) {
      const id = c.used[c.mi++], M = treeLib.models[id], sk = M.key + '|' + f;
      if (libSent.has(sk)) continue;
      const m = treeLib.mesh(id, f); libSent.add(sk);
      if (m) c.meshes.push({ id, f, v: m.v, quads: m.quads });
    }
    if (c.mi < c.used.length) return true;
    curForest = null;
    const len = c.inst.reduce((a, b) => a + b.length, 0);
    const inst = new Float32Array(len); let o = 0; for (const a of c.inst) { inst.set(a, o); o += a.length; }
    const keys = {}; for (const id of c.used) keys[id] = treeLib.models[id].key;
    post({ t: 'forest', key: j.key, epoch: j.epoch, inst, f, keys, meshes: c.meshes, lift: j.lift }, [inst.buffer, ...c.meshes.map(m => m.v.buffer)]); forestDone++;   // lift: the canopy layer the trees replace
    return true;
  };
  const runTrees = async () => {
    if (!curTree) {
      const w = siteWant; let bi = -1, bd = Infinity;
      for (let i = 0; i < treeJobs.length; i++) {
        const q = treeJobs[i], d = w ? Math.hypot(q.x + q.size / 2 - w.x, q.z + q.size / 2 - w.z) : i;
        if (w && d > 2000) { treeJobs.splice(i--, 1); continue; }
        if (d < bd) { bd = d; bi = i; }
      }
      if (bi < 0) return false;
      const job = treeJobs.splice(bi, 1)[0]; curTree = { job, i: 0, inst: [], sprites: [] };
    }
    const c = curTree, j = c.job, B = 64, n = Math.ceil(j.size / B);
    if (j.epoch !== epoch) { curTree = null; return true; }
    const bx = c.i % n, bz = Math.floor(c.i / n);
    try { const r = treeSprites(gen, j.x + bx * B, j.z + bz * B, B, treeSent, gen.flora.treesIn); if (r) { c.inst.push(r.inst); c.sprites.push(...r.sprites); } } catch { /* a block that fails shows no trees */ }
    if (++c.i < n * n) return true;
    curTree = null; treeDone.add(j.key);
    const len = c.inst.reduce((a, b) => a + b.length, 0);
    if (!len) { post({ t: 'trees', key: j.key, epoch: j.epoch, inst: new Float32Array(0), sprites: [] }); return true; }   // no trees here: said, so the far forest stops lending this tile trees
    const inst = new Float32Array(len); let o = 0; for (const a of c.inst) { inst.set(a, o); o += a.length; }
    post({ t: 'trees', key: j.key, epoch: j.epoch, inst, sprites: c.sprites }, [inst.buffer, ...c.sprites.map(q => q.data.buffer)]);
    return true;
  };
  let gen = null, seed = null, epoch = 0, queue = [], busy = false, cur = null, pause = { all: false, struct: false }, pre = null, turn = 0;
  // far sites: the latest want (player position, view direction, range) from lod.js; each site goes out once per
  // level it needs (sent: key -> level, -1 = nothing to show)
  let siteWant = null, sent = new Map(), curSite = null, siteCands = null;
  const siteMem = new Map(), SITE_KEEP = 4;                       // recent sites' blocks (a level change re-meshes without IndexedDB)
  // the surface ring: lod.js's wanted patches (key, px, pz, f) in priority order; decoded shells kept for level changes
  let surfJobs = [], curSurf = null, meshTag = null, meshHits = 0, ringWater = false;   // meshTag: the block ids / atlas tiles the meshes were built with
  const surfMem = new Map(), SURF_KEEP = 40;                      // decoded shells (~0.3-0.6 MB each)
  const rleMem = new Map(), RLE_KEEP = 500;                       // run-length coded shells (~30-80 KB): the pre-generated ring without IndexedDB
  const litMem = new Map(), LIT_KEEP = 6;                         // recent patches' light (a level change re-meshes without re-lighting)
  const keep = (m, k, v, n) => { m.delete(k); m.set(k, v); while (m.size > n) m.delete(m.keys().next().value); };
  const nextSite = () => {
    const w = siteWant; if (!w || !gen) return null;
    if (!siteCands || siteCands.w !== w) {
      let list = [];
      beat('siteList ' + Math.round(w.r));
      try { list = siteList(gen, w.x - w.r, w.z - w.r, w.x + w.r, w.z + w.r); } catch { list = []; }
      // landmarks first: footprint over distance, what the camera faces before what lies behind
      const pr = (st) => { const dx = st.x - w.x, dz = st.z - w.z, d = Math.hypot(dx, dz) + 1, foot = st.foot || st.r || 16; const face = d < 64 ? 1 : 1 + 0.8 * (1 - (dx * w.fx + dz * w.fz) / d); return d * face / Math.sqrt(foot); };
      siteCands = { w, list: list.filter(st => Math.hypot(st.x - w.x, st.z - w.z) <= w.r).sort((a, b) => pr(a) - pr(b)) };
    }
    for (const st of siteCands.list) {
      const key = siteKey(st), c = sent.get(key);
      if (c === -1) continue;
      const f = siteLevel(Math.max(0, Math.hypot(st.x - w.x, st.z - w.z) - (st.foot || st.r || 16) / 2), c);
      if (f !== c) return { st, key, f };
    }
    return null;
  };
  const post = (m, tr) => self.postMessage(m, tr);
  // compact formats before the transfer (farmesh.js packPart: Int16 positions, half-float uvs: ~31 -> ~22 bytes a vertex of
  // GPU memory; the call was lost when this file was overwritten in v0.53.54 and the far ring grew to 500-700 MB on the M1)
  const partsOf = (m) => { const tr = []; if (m) for (const k of ['opaque', 'cutout', 'water']) { const p = m[k] && packPart(m[k]); if (p) { tr.push(p.pos.buffer, p.uv.buffer, p.lt.buffer, p.fx.buffer, p.fc.buffer); if (p.tile) tr.push(p.tile.buffer); } } return tr; };
  const drop = (j) => { const i = queue.indexOf(j); if (i >= 0) queue.splice(i, 1); };
  const ckey = (job) => pre ? pre + job.dim + '|' + job.key : null;
  // ---- background: the surface ring (src/lod/farsurf.js; may run on its own LOD worker). One patch at a time:
  // its shell and the shells of its 8 neighbours (the light crosses patch borders: patchLight), each from memory,
  // the run-length cache, IndexedDB or the generator; then its light, then its mesh at the level asked. f 0: shell
  // only (pre-generation outside the view: the patch is ready before it is needed, posted as 'surfgen')
  const shellKey = (px, pz) => px + ':' + pz;
  const getShell = async (px, pz) => {
    const k = shellKey(px, pz);
    let P = surfMem.get(k);
    if (P) return P;
    let rec = rleMem.get(k);
    if (!rec && pre) { rec = await cacheGet('structs', pre + 'surf2|' + k); if (rec) keep(rleMem, k, rec, RLE_KEEP); }
    if (!rec) return undefined;                                 // never generated
    if (rec.none) return null;                                  // nothing there (out of the world)
    P = { px, pz, y0: rec.y0, H: rec.H, grid: unrle(rec.r, PATCH * PATCH * rec.H), tAny: rec.ta, tOpq: rec.to };
    keep(surfMem, k, P, SURF_KEEP);
    return P;
  };
  const putShell = (px, pz, P) => {
    const k = shellKey(px, pz), ck = pre ? pre + 'surf2|' + k : null;
    let rec = { none: 1 };
    if (P) { keep(surfMem, k, P, SURF_KEEP); const R = rle(P.grid); if (R) rec = { r: R, y0: P.y0, H: P.H, ta: P.tAny, to: P.tOpq }; }
    keep(rleMem, k, rec, RLE_KEEP);
    if (ck) cachePut('structs', ck, rec);
  };
  const surfWanted = () => { if (!surfWant || surfWant.jobs !== surfJobs) surfWant = { jobs: surfJobs, set: new Set(surfJobs.map(j => j.key)) }; return surfWant.set; };
  let surfWant = null;
  const runSurf = async () => {
    if (!curSurf) {
      const job = surfJobs.shift(); if (!job) return false;
      curSurf = { job, t0: performance.now(), todo: null, gen: null, gk: null, it: null, lit: null, ms: { gen: 0, light: 0, mesh: 0 } };
    }
    const c = curSurf, job = c.job, t1 = performance.now();
    // 0. a patch built before (this or an earlier session: IndexedDB 'mesh', round 10): shown without its shell, light or
    // mesh work (~1.5 s of worker time a patch on Leif's M1)
    const mk = job.f > 0 && pre && meshTag ? pre + 'mesh|' + MESH_V + '|' + meshTag + '|' + job.key + '|' + job.f + (job.near ? 'n' : '') : null;
    if (mk && !c.mc) {
      c.mc = 1;
      const hit = await cacheGet('mesh', mk);
      if (job.epoch !== epoch) { curSurf = null; return true; }
      if (hit && hit.m) {
        meshHits++;
        post({ t: 'surfmesh', key: job.key, epoch, f: job.f, near: !!job.near, ox: hit.ox, oz: hit.oz, y0: hit.y0, y1: hit.y1, parts: hit.m, quads: hit.m.quads || 0, lights: hit.l || null, ms: { gen: 0, light: 0, mesh: 0 }, wall: performance.now() - c.t0, cached: 1 }, partsOf(hit.m));
        curSurf = null; return true;
      }
      if (performance.now() - t1 > 30) return true;
    }
    try {
      // 1. the shells: the patch itself, then (meshing only) the neighbours that are wanted too, but only those already
      // generated (memory, run-length cache, IndexedDB): generating 8 neighbours first (~130 chunk generations) kept the
      // first patch from showing for a minute or more on a busy worker (Leif's M1: 0 of 281 patches). A missing
      // neighbour lights from its 2D height (patchLight), so only a lamp right across a patch border is missed
      if (!c.todo) {
        c.todo = [[job.px, job.pz]];
        if (job.f > 0) { const W = surfWanted(); for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) if ((dx || dz) && W.has(shellKey(job.px + dx, job.pz + dz))) c.todo.push([job.px + dx, job.pz + dz]); }
      }
      while (c.todo.length || c.gen) {
        if (c.gen) {
          let r; while (!(r = c.gen.next()).done) if (performance.now() - t1 > 30) break;
          c.ms.gen += performance.now() - t1;
          if (!r.done) return true;
          putShell(c.gk[0], c.gk[1], r.value); c.gen = null;
          return true;
        }
        const [qx, qz] = c.todo[0];
        const P = await getShell(qx, qz);
        if (job.epoch !== epoch) { curSurf = null; return true; }
        c.todo.shift();
        if (P === undefined) { if (qx !== job.px || qz !== job.pz) continue; c.gen = patchSteps(gen, qx, qz); c.gk = [qx, qz]; return true; }
        if (qx === job.px && qz === job.pz && !P) { post({ t: 'surfmesh', key: job.key, epoch, f: job.f, parts: null }); curSurf = null; return true; }
        if (performance.now() - t1 > 30) return true;
      }
      if (job.f === 0) { post({ t: 'surfgen', key: job.key, epoch, ms: c.ms.gen }); curSurf = null; return true; }
      const P = surfMem.get(job.key) || await getShell(job.px, job.pz);
      if (!P) { post({ t: 'surfmesh', key: job.key, epoch, f: job.f, parts: null }); curSurf = null; return true; }
      // 2. the light (the chunk lighting over the patch and its neighbours' edges)
      if (!c.lit) {
        const t = performance.now(), nb = new Map();
        for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) if (dx || dz) nb.set(dx + ',' + dz, surfMem.get(shellKey(job.px + dx, job.pz + dz)) || null);
        c.lit = litMem.get(job.key) || patchLight(P, (dx, dz) => nb.get(dx + ',' + dz), gen);
        keep(litMem, job.key, c.lit, LIT_KEEP);
        c.ms.light += performance.now() - t;
        return true;
      }
      // 3. the mesh (the chunk mesher with the chunk atlas, at the level asked)
      const ox = job.px * PATCH, oz = job.pz * PATCH, t2 = performance.now();
      // patches carry their water (round 9: v0.53.54 dropped this argument while lod/shaders.js ringAt still hides the LOD
      // water under a shown patch, so the sea under the ring showed its sandy bed: debian, QA flight start over the shallows)
      if (!c.it) c.it = meshSteps(patchSource(P, gen, c.lit), job.f, ox, oz, !!job.near, ringWater);   // round 10: no ring water unless ?ringwater=1 (the LOD water shows over the ring: lod/shaders.js ringAt)
      let r; while (!(r = c.it.next()).done) if (performance.now() - t1 > 30) break;
      c.ms.mesh += performance.now() - t2;
      if (!r.done) return true;
      const m = r.value, L = c.lit.lights, tr = partsOf(m), y1 = P.y0 + P.H - 1;
      if (mk && m) cachePutNow('mesh', mk, { m, l: L ? L.slice() : null, ox, oz, y0: P.y0, y1 });   // cloned before the transfer below
      post({ t: 'surfmesh', key: job.key, epoch, f: job.f, near: !!job.near, ox, oz, y0: P.y0, y1, parts: m, quads: m?.quads || 0, lights: L ? L.slice() : null, ms: c.ms, wall: performance.now() - c.t0 }, tr);
    } catch (err) { post({ t: 'surfmesh', key: job.key, epoch, f: job.f, parts: null, err: String(err && err.message || err).slice(0, 200) }); }
    curSurf = null;
    return true;
  };
  // ---- background: 1:1 far structures (src/lod/farstruct.js): nearest landmark first; a site's blocks come from
  // memory, IndexedDB or block emission, then they are meshed at the level its distance asks for
  const runSite = async () => {
    if (!curSite) {
      const nx = nextSite(); if (!nx) return false;
      const { st, key, f } = nx, ck = pre ? pre + 'site|' + key : null, ep = epoch;
      sent.set(key, f);
      let d = siteMem.get(key) || null;
      if (!d && ck) {
        const hit = await cacheGet('structs', ck);
        if (ep !== epoch) return true;
        if (hit && hit.none) { sent.set(key, -1); return true; }
        if (hit && hit.ids) d = Object.assign({}, hit.v, { secs: hit.secs, ids: hit.ids, lit: hit.lit, lights: hit.lights });
      }
      curSite = { key, f, ck, d, emit: d ? null : siteSections(gen, st), it: null };
    }
    const c = curSite, t1 = performance.now();
    try {
      if (c.emit) {
        let r; while (!(r = c.emit.next()).done) if (performance.now() - t1 > 30) break;
        if (!r.done) return true;
        c.emit = null; c.d = r.value;
        if (!c.d) { if (c.ck) cachePut('structs', c.ck, { none: 1 }); sent.set(c.key, -1); curSite = null; return true; }
        if (c.ck) { const d = c.d; cachePut('structs', c.ck, { v: { x0: d.x0, z0: d.z0, x1: d.x1, z1: d.z1, y0: d.y0, y1: d.y1 }, secs: d.secs, ids: d.ids, lit: d.lit, lights: d.lights }); }
        return true;
      }
      const d = c.d;
      keep(siteMem, c.key, d, SITE_KEEP);
      if (!c.it) c.it = meshSteps(siteSource(d), c.f, d.x0, d.z0);
      let r; while (!(r = c.it.next()).done) if (performance.now() - t1 > 30) break;
      if (!r.done) return true;
      const m = r.value;
      // per chunk the highest section the site writes (triples cx, cz, sy): world.js band() holds a column's hand-over
      // until its structure sections are in, so a castle never vanishes between its far mesh and its real tower tops
      const tm = new Map(); for (let i = 0; i < d.secs.length; i += 3) { const k = d.secs[i] * 65536 + d.secs[i + 2], v = tm.get(k); if (v === undefined || d.secs[i + 1] > v) tm.set(k, d.secs[i + 1]); }
      const tops = new Int32Array(tm.size * 3); let ti = 0; for (const [k, v] of tm) { const cz = ((k % 65536) + 65536 + 32768) % 65536 - 32768; tops[ti++] = (k - cz) / 65536; tops[ti++] = cz; tops[ti++] = v; }
      post({ t: 'site', key: c.key, epoch, f: c.f, x0: d.x0, z0: d.z0, x1: d.x1, z1: d.z1, y0: d.y0, y1: d.y1, ox: d.x0, oz: d.z0, parts: m, quads: m?.quads || 0, lights: d.lights ? d.lights.slice() : null, tops }, partsOf(m));
    } catch (err) { post({ t: 'site', key: c.key, epoch, f: c.f, parts: null, err: String(err && err.message || err).slice(0, 200) }); }
    curSite = null;
    return true;
  };
  // ---- background: the tile structure jobs (coarse / exact boxes, roads, near tree boxes)
  // pause.struct (chunk streaming busy): only the coarse pass runs (a plan + milliseconds per site), the block
  // emission waits for calm; structureSteps asks exactOK() per site
  const runStruct = async () => {
    const t0 = performance.now();
    if (!cur) {
      const qi = queue.findIndex(j => j.struct); if (qi < 0) return false;   // terrain jobs may still wait (they take turns with background)
      const job = queue.splice(qi, 1)[0];
      const ck = ckey(job), hit = ck ? await cacheGet('structs', ck) : undefined;
      if (job.epoch !== epoch) return true;
      // a finished summary (m 0) ends the job; a coarse one (m 1: the exact pass never ran) shows at once and the
      // job goes on below to finish it
      if (hit && (hit.b || hit.l || hit.r)) { post({ t: 'boxes', key: job.key, epoch: job.epoch, boxes: hit.b || null, lights: hit.l || null, roads: hit.r || null, more: !!hit.m, ms: 0, cached: true }, [hit.b, hit.r, hit.l].filter(Boolean).map(a => a.buffer)); if (!hit.m) { postTrees(job); return true; } }
      // roads first (a sparse list of texel index, strength for cells up to 16 blocks), then the structures
      const s = job.size / N, it = (function* () {
        const m = s <= 16 ? roadMask(gen, job.x, job.z, job.size, s, T, 0.5) : null, roads = [];
        if (m) for (let k = 0; k < m.length; k++) if (m[k] > 0) roads.push(k, m[k], -1);   // (texel, strength, colour or -1 = road)
        yield;
        const st = yield* structureSteps(gen, job.x, job.z, job.size, s, 2, () => !pause.struct);   // at most 2 new plans and one block emission per job
        yield;
        const tb = null;   // no tree boxes (Leif 2026-11-29: "the huge tree LODs destroy the entire look and vibe"); treeBoxes stays for the impostors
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
        post({ t: 'boxes', key: cur.job.key, epoch: cur.job.epoch, boxes: b, lights: li, roads: rd, more, ms: performance.now() - cur.t0 }, [b, rd, li].filter(Boolean).map(a => a.buffer));
        if (!more) postTrees(cur.job);
        cur = null;
      }
    } catch (err) { post({ t: 'boxes', key: cur.job.key, epoch: cur.job.epoch, boxes: null, err: String(err && err.stack || err).slice(0, 300) }); cur = null; }
    return true;
  };
  // one terrain job: a preview (from the cache when the exact tile is there) or an exact tile. preview: previews only
  const runTile = async (previewOnly = false) => {
    const ti = previewOnly ? queue.findIndex(j => !j.struct && j.pv) : queue.findIndex(j => !j.struct);
    if (ti < 0) return false;
    const job = queue[ti];
    const ck = ckey(job);
    const hit = job.pv && ck ? await cacheGet('tiles', ck) : undefined;   // the cache is asked once per tile, before its preview
    if (job.epoch !== epoch) { drop(job); return true; }
    if (hit && hit.d && hit.d.length === T * T * 4) {
      drop(job);
      postForest(job, hit.d, hit.lf);
      postTrees(job);
      post({ t: 'tile', key: job.key, epoch: job.epoch, data: hit.d, minY: hit.minY, maxY: hit.maxY, ms: 0, cached: true }, [hit.d.buffer]);
    } else if (job.pv) {
      job.pv = false;
      beat('pv ' + job.key + ' ' + job.size);
      try { const p = samplePreview(sampler(gen, job.dim), job.x, job.z, job.size, job.box); post({ t: 'tile', key: job.key, epoch: job.epoch, preview: true, ...p }, [p.data.buffer]); }
      catch (err) { drop(job); post({ t: 'fail', key: job.key, epoch: job.epoch, err: String(err && err.stack || err).slice(0, 300) }); }
    } else {
      drop(job);
      try {
        beat('tile ' + job.key + ' ' + job.size);
        const t = sampleTile(sampler(gen, job.dim), job.x, job.z, job.size, job.box, null);   // roads come with the structure job (route planning is slow)
        if (ck) cachePut('tiles', ck, { d: t.data.slice(), minY: t.minY, maxY: t.maxY, lf: t.lifts });
        postForest(job, t.data, t.lifts, t.fv); t.lifts = undefined; t.fv = undefined;
        postTrees(job);
        post({ t: 'tile', key: job.key, epoch: job.epoch, ...t }, [t.data.buffer]);
      } catch (err) { post({ t: 'fail', key: job.key, epoch: job.epoch, err: String(err && err.stack || err).slice(0, 300) }); }   // never stall the queue
    }
    return true;
  };
  const runExact = () => runTile(false);
  // Scheduling (Leif 2026-11-29 on his M1: "the chunks loading and unloading and not seeing the distance removes all of
  // the feeling and ambience"; his samples: surface ring 0 of 281 patches, far sites 0, 134 tiles pending). The old
  // rule ran exact tiles while every background job waited for chunk streaming to go idle, which never happens while
  // the player moves, so the ring and the castles never came. Now previews (milliseconds each: the whole horizon) go
  // first, everything else takes fair turns: the surface ring (the near view) the most, exact tiles next, then the
  // far sites, the plan's structures. While chunk streaming is busy the block-heavy far sites get fewer turns, never none.
  const ROT_CALM = [runSurf, runExact, runForest, runSurf, runSite, runForest, runExact, runSurf, runStruct, runExact, runForest, runTrees];
  const ROT_BUSY = [runSurf, runExact, runForest, runSurf, runExact, runForest, runStruct, runSurf, runExact, runSite, runTrees];
  // pause.near (lod.js, round 14): the ground round the player is missing; only terrain tiles run, the ring, the sites, the
  // structures and the tree sprites wait (at most ~10 s), so the chunk workers have the cores
  const ROT_NEAR = [runExact];
  // the evil field's generator terms (magic/polarity.js evilAt: the site there, blighted / war land) for cells i0 .. i0 + n
  // of an N x N grid of C-block cells from (x0, z0): a first query in a new region plans it (0.5-1.8 s 'sky' long tasks
  // on the main thread in the QA flights, round 9). Here in 8 ms slices, and only while no preview waits (the far view
  // comes first: whole batches at once kept the first tiles waiting on debian's one LOD worker)
  let evilJob = null, evilT = 0;
  const evilTick = () => {
    evilT = 0; const J = evilJob; if (!J) return;
    if (J.m.epoch !== epoch) { evilJob = null; return; }
    if (queue.some(j => j.pv)) { evilT = setTimeout(evilTick, 120); return; }
    const { x0, z0, N, C, i0, n, P } = J.m, t0 = performance.now();
    if (!J.re && P.holyRe) J.re = new RegExp(P.holyRe);
    beat('evil ' + J.k + '/' + n);
    while (J.k < n && performance.now() - t0 < 8) {
      const c = i0 + J.k, i = c % N, j = Math.floor(c / N), x = Math.floor(x0 + (i + 0.5) * C), z = Math.floor(z0 + (j + 0.5) * C);
      let ev = 0, ho = 0;
      try {
        const st = gen?.structureAt?.(0, x, z);
        if (st) {
          const kind = typeof st === 'string' ? st : st.kind || st.type || '', story = st.story || st.plan?.story || null;
          const fate = st.ruin || st.story?.ruin || st.plan?.story?.ruin || (st.state === 'occupied' ? 'evil' : story ? fateFor(st, story) : null);
          if (fate === 'evil') ev = P.site; else if (J.re && J.re.test(kind)) ho = P.holy;
        }
        const col = gen?.col?.(x, z); if (col) ev = Math.max(ev, P.land * Math.max(col.blight || 0, col.war ? 1 : 0));
      } catch { /* not ready */ }
      J.E[J.k] = Math.round(Math.min(1, ev) * 255); J.Hh[J.k] = Math.round(Math.min(1, ho) * 255); J.k++;
    }
    if (J.k < n) { evilT = setTimeout(evilTick, 10); return; }
    evilJob = null;
    post({ t: 'evil', epoch: J.m.epoch, id: J.m.id, i0, n, x0, z0, E: J.E, Hh: J.Hh }, [J.E.buffer, J.Hh.buffer]);
  };
  let steps = 0, stepAt = 0, phase = '', msgs = 0, lastMsg = '', airN = 0, airMs = 0, diagI = -1, beatT = 0, work = '';   // diag: steps run, when the last began, what it awaits; messages
  const diagOf = () => { const cs = curSurf; return { busy, gen: !!gen, pause: (pause.all ? 'A' : '') + (pause.struct ? 'S' : '') + (pause.near ? 'N' : '') + (pause.hold ? 'H' : ''), q: queue.length, qpv: queue.filter(j => j.pv).length, cur: !!cur,
    surf: surfJobs.length, cs: cs ? cs.job.key + '/' + (cs.gen ? 'gen' : cs.it ? 'mesh' : cs.lit ? 'lit' : cs.todo ? 'shell' + cs.todo.length : '?') + '/' + Math.round(performance.now() - cs.t0) : null,
    site: !!curSite, trees: treeJobs.length, forest: [forestJobs.length + (curForest ? 1 : 0), forestTurns, forestDone, forestErr], steps, ph: phase, work, since: Math.round(performance.now() - stepAt), msgs, airN, airMs: Math.round(airMs), db: db ? 1 : dbTried ? (cacheOn ? 'pending' : 'off') : 0, mem: surfMem.size, mhit: meshHits, at: Math.round(performance.now()) }; };
  // before a long synchronous piece of work: tell the main thread what it is (at most twice a second), so a worker stuck
  // in one shows in lod.wk with the job it is stuck in
  const beat = (w) => { work = w; const t = performance.now(); if (diagI >= 0 && t - beatT > 500) { beatT = t; post({ t: 'diag', epoch, i: diagI, d: diagOf() }); } };
  const step = async () => {
    busy = true; steps++; stepAt = performance.now(); phase = 'pv';
    const next = () => { busy = false; phase = ''; kick(); };
    if (!gen || pause.hold) { busy = false; return; }   // held by the worker budget: the next 'pause' without hold kicks again
    let did = false;
    try { did = await runTile(true); } catch { did = false; }
    if (did) return next();
    if (pause.all) { try { did = await runExact(); } catch { did = false; } if (did) return next(); busy = false; return; }   // not playing yet: terrain only
    // hero-landmark fast-track: deliver the nearest in-view castle/settlement before getting stuck behind 80 surface-ring patches
    if (!pause.near && !pause.struct && siteWant && (curSite || sent.size < 2)) {
      phase = 'site'; beat('site');
      try { did = await runSite(); } catch { did = false; }
      if (did) return next();
    }
    const rot = pause.near ? ROT_NEAR : pause.struct ? ROT_BUSY : ROT_CALM;
    for (let n = 0; n < rot.length; n++) {
      const run = rot[turn++ % rot.length];
      phase = run === runSurf ? 'surf' : run === runExact ? 'exact' : run === runSite ? 'site' : run === runStruct ? 'struct' : run === runForest ? 'forest' : 'trees'; beat(phase);
      try { did = await run(); } catch { did = false; }
      if (did) return next();
    }
    busy = false;
  };
  const sitesLeft = () => !!curSite || (!!siteWant && (!siteCands || siteCands.w !== siteWant || !!nextSite()));
  const bgLeft = () => queue.length || cur || sitesLeft() || !!curSurf || surfJobs.length > 0 || !!curTree || treeJobs.length > 0 || !!curForest || forestJobs.length > 0;   // tree jobs too: they waited for unrelated work to keep the worker stepping
  // the next step without setTimeout's 4 ms clamp on nested timers (~12 % of every 30 ms slice); messages from the main
  // thread still interleave (the channel's message is a task like theirs)
  const chan = typeof MessageChannel !== 'undefined' ? new MessageChannel() : null;
  if (chan) chan.port1.onmessage = () => step();
  const kick = () => { if (!busy && gen && !pause.hold && (queue.some(j => !j.struct) || (!pause.all && bgLeft()))) { busy = true; if (chan) chan.port2.postMessage(0); else setTimeout(step, 0); } };
  self.onmessage = (e) => {
    const m = e.data; msgs++; lastMsg = m && m.t;
    if (m.t === 'init' && m.colours) { setBlockColours(m.colours); setTreeColours(m.colours); setForestColours(m.colours); }
    if (m.t === 'init') FOREST_CELL = m.forest ? 16 : 0;
    if (m.t === 'init') {
      if (m.gencore) genLoad(true, m.genModule || null, m.genHostHypot ?? null);
      cur = null;
      setupBlocks(m.extraBlocks, m.texNames, !!m.lv); setWaterSides(!!m.wsides); ringWater = !!m.ringWater;                         // block ids and atlas tiles as the main thread has them
      if ((m.siteRules || 0) !== SITE_RULES.v || m.seed !== seed || m.imported !== undefined) { SITE_RULES.v = m.siteRules || 0; seed = m.seed; gen = new WG.WorldGen(seed); if (m.imported) gen.setImported?.(importSource(m.imported)); }   // far terrain over and round an imported world
      epoch = m.epoch; treeSent.clear(); treeDone.clear(); treeJobs = []; curTree = null; forestJobs = []; curForest = null; treeLib = new TreeLib(); libSent.clear(); queue = []; sent = new Map(); curSite = null; siteCands = null; siteWant = null; surfJobs = []; curSurf = null; siteMem.clear(); surfMem.clear(); rleMem.clear(); litMem.clear();
      pre = m.imported || m.seed == null ? null : String(m.seed) + '|' + (WG.GEN_VERSION ?? 0) + '|' + CACHE_V + '|' + (FOREST_CELL ? 'f' + FOREST_CELL + '|' : '') + (SITE_RULES.v ? 's' + SITE_RULES.v + '|' : '');   // forest tiles keep their canopy lift (lf) with them
      { const t = JSON.stringify([m.texNames || null, (m.extraBlocks || []).map(b => [b.id, b.name]), !!m.lv, !!m.wsides, !!m.ringWater]); let h = 2166136261; for (let i = 0; i < t.length; i++) h = Math.imul(h ^ t.charCodeAt(i), 16777619); meshTag = (h >>> 0).toString(36) + t.length.toString(36); }
    }
    else if (m.t === 'horizon') {   // the ground's horizon round an eye from the generator's exact heights (src/lod/horizon.js)
      if (gen && m.epoch === epoch) { beat('horizon'); if (!hzAt || hzGen !== gen) { hzGen = gen; hzAt = cellHeights((x, z) => gen.col(Math.floor(x), Math.floor(z)).h); }
        try { const H = computeHorizon(hzAt, m.x, m.y, m.z), under = m.y < gen.col(Math.floor(m.x), Math.floor(m.z)).h + 1.5; post({ t: 'horizon', epoch, x: m.x, y: m.y, z: m.z, H, under }, [H.buffer]); } catch (err) { /* no table: nothing hidden */ } }
    }
    else if (m.t === 'diag') {   // the worker's state for perf samples (lod.js wdiag): what it is busy with, what waits
      diagI = m.i; post({ t: 'diag', epoch: m.epoch, i: m.i, d: diagOf() });
    }
    else if (m.t === 'evil') {   // the generator's part of the evil field (sky.js updateEvil), worked off in slices (evilTick)
      evilJob = { m, k: 0, E: new Uint8Array(m.n), Hh: new Uint8Array(m.n) };
      if (!evilT) evilT = setTimeout(evilTick, 0);
    }
    else if (m.t === 'air') {   // biome sky / fog / water at a point (sky.js biomeAir): the column off the main thread (round 9: a first column near a castle planned its settlement there, 1-1.8 s 'sky' tasks)
      const ta = performance.now(); airN++;
      let a = null; try { a = gen ? gen.biomeAirAt(0, m.x, m.z) : null; } catch { a = null; }
      airMs = Math.max(airMs, performance.now() - ta);
      post({ t: 'air', epoch: m.epoch, id: m.id, a });
    }
    else if (m.t === 'sites') { if (m.epoch === epoch) { siteWant = m.want; kick(); } }
    else if (m.t === 'sitedrop') { if (m.epoch === epoch) for (const k of m.keys) sent.delete(k); }
    else if (m.t === 'forestEvict') {
      if (m.epoch === epoch && Array.isArray(m.keys)) {
        for (const sk of m.keys) {
          libSent.delete(sk);
          const bar = sk.lastIndexOf('|');
          if (bar > 0) {
            const id = treeLib.ids.get(sk.slice(0, bar));
            if (id !== undefined) treeLib.models[id]?.meshes?.delete(+sk.slice(bar + 1));
          }
        }
      }
    }
    else if (m.t === 'surf') { if (m.epoch === epoch) { surfJobs = curSurf ? m.jobs.filter(j => !(j.key === curSurf.job.key && j.f === curSurf.job.f)) : m.jobs; for (const j of surfJobs) j.epoch = epoch; kick(); } }
    else if (m.t === 'pause') { pause = { all: !!m.all, struct: !!m.struct, near: !!m.near, hold: !!m.hold }; kick(); }   // hold: the worker budget (lod.js): no step at all until released
    else if (m.t === 'queue') { if (m.epoch === epoch) { queue = cur ? m.jobs.filter(j => !(j.struct && j.key === cur.job.key)) : m.jobs; kick(); } }
  };
}
