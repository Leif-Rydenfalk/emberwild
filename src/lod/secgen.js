// Far sections (Distant-Horizons style LOD data; runs in the LOD worker, node tests import it). Leif 2026-11-29:
// "never a coarse heightfield: generate the chunks but at lower resolution far away ... render the complete world at
// huge scales". A section is SN x SN cell columns of c = 2^L blocks (L 1..9: 2 .. 512 blocks, a section 128 blocks
// to 32 km), plus a 1-cell apron (neighbour faces, skirts). Every column is a list of vertical spans (DH's "data
// points"): [y0, y1] in real blocks (full vertical resolution, only x / z are coarse), a top colour, a side colour,
// a kind (solid, leaves, water, thin trunk) and its emission. Built from the REAL generator, surface-only:
// - ground: the generator's own column (WorldGen.col: height, water, biome, roads) and its surface rules (_surface,
//   the filler / deep layers exactly as genOverworld's column pass, the clay bands of the badlands), sampled at the
//   real block columns for L1 (every block of the cell) and at the 2 x 2 sub-cell centres beyond (each the
//   representative of the next finer level: downsampled level by level); the cell is their mean (pulled toward the
//   highest on the far rings so ridges and peaks keep their silhouettes); spans reach down to the lowest neighbour
//   so every cliff face exists, never deeper (hidden-surface removal at the source).
// - water: the generator's water level (ice where it freezes), depth kept for the colour.
// - trees: near sections (cells up to 8 blocks) carry the real trees as voxels (flora treesIn with their compiled
//   models, the exact blocks the chunk will stamp) downsampled by majority per cell and block height, trunks as thin
//   columns; farther sections (or before the tree pass) a canopy layer from the biome's real forest statistics
//   (flora lodCanopy: height x cover), never whole-cell crown cubes.
// - colour: the block's atlas tile mean (lod/blockcolors.js) x the climate tint the chunk shader applies (grass /
//   foliage tiles, = worker.js tintOf) x the leaves' per-tree tone noise (= world.js / leaffield.js cfn) and the
//   chunk's macro variation; emission from the block's light level (lava, magma, glow moss).
// Sky light per face is decided by the mesher (src/lod/secmesh.js) from the spans above and beside it.
import { BIOMES, BI, SEA, WORLD_H } from '../worldgen.js';
import { BY_NAME as B, BLOCKS } from '../blocks.js';
import * as BG from '../terrain/biomes.js';
import { TP } from '../terrain/params.js';
import { roadMask } from './structures.js';

export const SN = 64, SA = 1, G = SN + 2 * SA;
export const K_SOLID = 0, K_LEAF = 1, K_WATER = 2, K_THIN = 3;
export const levelOf = (size) => Math.round(Math.log2(size / SN));

// ---- block colours (main thread atlas means, sent at init) ----
let COL = null, TK = null;                         // COL: Float32 id*6 top rgb, side rgb (display); TK: Uint8 id*2 tint kind top, side (1 grass, 2 foliage)
export function setSectionColours(col, kinds) { COL = col || null; TK = kinds || null; }
const FALL = [0.5, 0.5, 0.5];
function tileCol(id, side, out) {
  if (COL && id > 0 && COL[id * 6] !== undefined) { const o = id * 6 + (side ? 3 : 0); out[0] = COL[o]; out[1] = COL[o + 1]; out[2] = COL[o + 2]; }
  else { const d = BLOCKS[id]; const c = d?.color || FALL; out[0] = c[0] ?? 0.5; out[1] = c[1] ?? 0.5; out[2] = c[2] ?? 0.5; }
  return out;
}
const tintKind = (id, side) => TK ? TK[id * 2 + (side ? 1 : 0)] : 0;

// ---- climate tint (= worker.js pointTint / cornerTint / tintOf: the ratio to LUSH the chunk shader multiplies grass
// and foliage tiles with; keep the two in step) ----
const LUSH = [0.40, 0.68, 0.24], DRY = [0.70, 0.66, 0.34], COLD = [0.40, 0.58, 0.46], MAGIC = [0.32, 0.60, 0.70], BLIGHT = [0.55, 0.52, 0.38], ASH = [0.50, 0.48, 0.44];
const BIOME_TINT = {
  plains: [0.47, 0.67, 0.26], meadow: [0.46, 0.69, 0.28], oasis: [0.42, 0.66, 0.24], mushroom_isles: [0.40, 0.62, 0.30],
  forest: [0.34, 0.58, 0.21], birch_forest: [0.43, 0.64, 0.27], dark_forest: [0.28, 0.50, 0.19], riparian_forest: [0.35, 0.60, 0.23],
  rainforest: [0.33, 0.64, 0.18], elderwood: [0.30, 0.52, 0.22], gloamwood: [0.31, 0.50, 0.34], veilwood: [0.33, 0.55, 0.44],
  swamp: [0.42, 0.47, 0.23], savanna: [0.64, 0.62, 0.30], desert: [0.66, 0.62, 0.32], badlands: [0.62, 0.56, 0.32],
  pine_taiga: [0.35, 0.55, 0.42], snowy_tundra: [0.52, 0.58, 0.52], snowy_peaks: [0.52, 0.58, 0.52], stony_peaks: [0.44, 0.57, 0.42],
  ash_field: [0.52, 0.50, 0.42], blighted_woods: [0.50, 0.48, 0.34],
};
const cl01 = v => v < 0 ? 0 : v > 1 ? 1 : v, mixc = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
function pointTint(gen, x, z) { return tintOfCol(gen.col(x, z)); }
const tintMemo = new Map();
function tintOfCol(c) {
  const bd = BIOMES[c.biome], b = bd?.name;
  const plain = !(c.magic > 0) && !(c.blight > 0) && BIOME_TINT[b];
  if (plain) { let t = tintMemo.get(c.biome); if (!t) { t = [0, 1, 2].map(i => Math.max(0.05, LUSH[i] + (BIOME_TINT[b][i] - LUSH[i]) * 1.15) / LUSH[i]); tintMemo.set(c.biome, t); } return t; }
  let col = BIOME_TINT[b] || bd?.grass || (() => { const t = cl01(((c.T ?? 0) + 0.6) / 1.2), h = cl01(((c.Hm ?? 0) + 0.5) / 1.0); return mixc(mixc(COLD, LUSH, cl01(t * 1.6)), DRY, (1 - h) * cl01((t - 0.5) * 2) * 0.85); })();
  if (c.magic > 0) col = mixc(col, MAGIC, cl01(c.magic) * 0.12);
  if (c.blight > 0) col = mixc(col, c.war ? ASH : BLIGHT, cl01(c.blight) * 0.8);
  return [0, 1, 2].map(i => Math.max(0.05, LUSH[i] + (col[i] - LUSH[i]) * 1.15) / LUSH[i]);
}
let tintGen = null; const corners = new Map();
function cornerTint(gen, gx, gz) {
  if (tintGen !== gen) { tintGen = gen; corners.clear(); }
  const k = gx * 131072 + gz; let v = corners.get(k);
  if (v) return v;
  v = [0, 0, 0];
  for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) { const t = pointTint(gen, (gx + dx) * 16, (gz + dz) * 16), w = (dx || dz) ? 1 / 12 : 1 / 3; v[0] += t[0] * w; v[1] += t[1] * w; v[2] += t[2] * w; }
  if (corners.size > 40000) corners.clear();
  corners.set(k, v); return v;
}
// the tint ratio at a cell: the chunk's 16-block lattice blend for small cells, the point tint at the cell centre beyond
function tintAt(gen, x, z, c) {
  if (typeof gen.tintAt === 'function') { const t = gen.tintAt(0, x, z); return [t[0] / LUSH[0], t[1] / LUSH[1], t[2] / LUSH[2]]; }
  if (c >= 16) return pointTint(gen, Math.floor(x), Math.floor(z));
  const gx = Math.floor(x / 16), gz = Math.floor(z / 16), fx = (x - gx * 16) / 16, fz = (z - gz * 16) / 16;
  return mixc(mixc(cornerTint(gen, gx, gz), cornerTint(gen, gx + 1, gz), fx), mixc(cornerTint(gen, gx, gz + 1), cornerTint(gen, gx + 1, gz + 1), fx), fz);
}
// = leaffield.js lfn / world.js cfn: the chunk leaves' smooth tone noise
const lfh = (x, y) => { const v = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return v - Math.floor(v); };
function lfn(x, y) { const ix = Math.floor(x), iy = Math.floor(y); let fx = x - ix, fy = y - iy; fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy); const a = lfh(ix, iy), b = lfh(ix + 1, iy), c = lfh(ix, iy + 1), d = lfh(ix + 1, iy + 1); return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy; }
function leafTone(x, y, z, o) {   // = leaffield.js: every tree its own tone (warmer / cooler, lighter / darker)
  const hv = lfn(x / 5.3 + y * 0.07 + 11, z / 5.3 + y * 0.07 + 11) * 2 - 1, m = 0.9 + 0.18 * lfn(x / 3.7 + y * 0.1 + 4, z / 3.7 + y * 0.1 + 4);
  o[0] *= (1 + 0.16 * hv) * m; o[1] *= (1 + 0.04 * hv) * m; o[2] *= (1 - 0.14 * hv) * m;
}
const h2 = (x, z, s) => { let k = (x * 374761393 + z * 668265263 + s * 2246822519) | 0; k = Math.imul(k ^ (k >>> 13), 1274126177); return ((k ^ (k >>> 16)) >>> 0) / 4294967296; };
// macro variation (= world.js: block-stepped value noise at ~11 and ~37 blocks, so far ground is never flat paint)
function vn(x, z, s) { const ix = Math.floor(x), iz = Math.floor(z); let fx = x - ix, fz = z - iz; fx = fx * fx * (3 - 2 * fx); fz = fz * fz * (3 - 2 * fz); const a = h2(ix, iz, s), b = h2(ix + 1, iz, s), c = h2(ix, iz + 1, s), d = h2(ix + 1, iz + 1, s); return a + (b - a) * fx + (c - a) * fz + (a - b - c + d) * fx * fz; }
const pack = (r, g, b, a = 0) => ((Math.max(0, Math.min(255, Math.round(r * 255))) | (Math.max(0, Math.min(255, Math.round(g * 255))) << 8) | (Math.max(0, Math.min(255, Math.round(b * 255))) << 16)) >>> 0) + a * 16777216;

// ---- the generator's column, surface-only (= worldgen.js genOverworld column pass; keep in step) ----
let IDS = null;
function ids() {
  if (IDS && IDS.n === BLOCKS.length) return IDS;
  const leafy = new Uint8Array(Math.max(32768, BLOCKS.length)), log = new Uint8Array(leafy.length), skip = new Uint8Array(leafy.length), emit = new Uint8Array(leafy.length);
  for (const d of BLOCKS) if (d) {
    if (d.cutout && d.shape === 'cube') leafy[d.id] = 1;
    if (/log|stem|wood$|trunk/.test(d.name || '') && d.shape !== 'cross') log[d.id] = 1;
    if (d.shape === 'cross' || d.shape === 'none' || d.liquid || d.name === 'air') skip[d.id] = 1;
    emit[d.id] = d.light || 0;
  }
  IDS = { n: BLOCKS.length, leafy, log, skip, emit, water: B.water ?? -1 };
  return IDS;
}
function sampleCol(gen, x, z, c, slope) {
  const h = c.h, bio = BG.PARENT[c.biome];
  let top = c.imp >= 0.5 && c.impTop ? c.impTop : gen._surface(c, Math.round(slope));
  if (TP.aspectSnow && c.water < 0 && top !== B.stone && top !== B.snow_block && h > 212 + c.T * 45) {
    const gz = gen.col(x, z + 1).h - gen.col(x, z - 1).h;
    if (gz >= 2 || h > 232 + c.T * 45) top = B.snow_block;
  }
  let filler = B.dirt, fd = 3;
  if (top === B.sand || top === B.red_sand) { filler = top; fd = bio === BI.desert ? 5 : 3; }
  else if (top === B.gravel || top === B.clay) { filler = top; fd = 2; }
  else if (top === B.stone || top === B.packed_ice) { filler = B.stone; fd = 0; }
  else if (top === B.snow_block) { filler = slope > 1 ? B.stone : B.snow_block; fd = 2; }
  else if (top === B.mud) { filler = B.mud; fd = 3; }
  else if (bio === BI.badlands) { filler = B.red_sand; fd = 1; }
  { const ff = BG.filler(c, top, slope); if (ff) { filler = ff[0]; fd = ff[1]; } }
  const deep = bio === BI.desert ? B.sandstone : (bio === BI.beach || bio === BI.oasis) && filler === B.sand ? B.sandstone : B.stone;
  const wet = c.water > h;
  return { c, h, top, filler, fd, deep, bad: bio === BI.badlands, wet, water: c.water, ice: wet && BG.frozenWater(gen, c), slope };
}

// One section, in steps (yields between rows: the worker slices ~30 ms). opts.trees: the real trees as voxels (cells
// up to 8 blocks; otherwise the canopy layer). -> section data (typed arrays, transferable, cached by the worker)
export function* sectionSteps(gen, x0, z0, size, opts = {}) {
  const t0 = performance.now(), I = ids();
  const c = size / SN, L = levelOf(size), GG = G * G;
  const realTrees = !!opts.trees && c <= 8 && typeof gen.flora?.treesIn === 'function';
  // 1. the ground: per cell its sub-samples (all 4 block columns at c = 2, the 2 x 2 sub-cell centres beyond), one
  // grid of generator columns for the whole section (each column computed once; slopes from the grid neighbours)
  const H = new Int16Array(GG), W = new Int16Array(GG), WI = new Uint8Array(GG), rep = new Array(GG), rgbT = new Float32Array(GG * 3), tintC = new Float32Array(GG * 3);
  const SG = 2 * G, sp = c / 2, so = c === 2 ? 0 : c / 4, sx0 = x0 - SA * c + so, sz0 = z0 - SA * c + so;
  const cols = new Array(SG * SG);
  for (let sj = 0; sj < SG; sj++) { for (let si = 0; si < SG; si++) cols[sj * SG + si] = gen.col(Math.floor(sx0 + si * sp), Math.floor(sz0 + sj * sp)); if ((sj & 7) === 7) yield; }
  const slopeAt = (si, sj) => {
    const q = cols[sj * SG + si];
    if (c === 2) return gen._slope(q.x, q.z, q.h);
    const a = cols[sj * SG + (si < SG - 1 ? si + 1 : si - 1)].h, b = cols[(sj < SG - 1 ? sj + 1 : sj - 1) * SG + si].h;
    return Math.max(Math.abs(a - q.h), Math.abs(b - q.h)) / sp;
  };
  const peakK = L >= 5 ? Math.min(0.75, (L - 4) * 0.22) : 0;
  const tmp = [0, 0, 0], q4 = new Array(4);
  for (let j = 0; j < G; j++) {
    for (let i = 0; i < G; i++) {
      const k = j * G + i;
      let tr = 0, tg = 0, tb = 0;
      for (let s2 = 0; s2 < 4; s2++) {
        const si = 2 * i + (s2 & 1), sj = 2 * j + (s2 >> 1), col = cols[sj * SG + si];
        q4[s2] = sampleCol(gen, col.x, col.z, col, slopeAt(si, sj));
        if (c >= 8) { const t = tintOfCol(col); tr += t[0]; tg += t[1]; tb += t[2]; }
      }
      if (c >= 8) { tintC[k * 3] = tr / 4; tintC[k * 3 + 1] = tg / 4; tintC[k * 3 + 2] = tb / 4; }
      let hs = 0, hm = -1e9, nw = 0, wl = 0, ice = 0, wh = 0;
      for (const q of q4) { hs += q.h; if (q.h > hm) hm = q.h; if (q.wet) { nw++; wl += q.water; wh += q.h; if (q.ice) ice++; } }
      let h = hs / 4;
      // water: half the sub-samples wet, or one in a valley floor at 8+ block cells (rivers narrower than a cell stay continuous)
      const wet = nw >= 2 || (nw === 1 && c >= 8 && h <= wl + 1);
      if (wet) { const wv = Math.round(wl / nw); h = Math.min(h, wh / nw, wv - 1); W[k] = wv; WI[k] = ice * 2 >= nw ? 1 : 0; }
      else { W[k] = -1; h += (hm - h) * peakK; }
      H[k] = Math.round(h);
      // the representative column: the sub-sample nearest the cell height (its block layers), colours averaged
      let best = q4[0], bd = 1e9, r = 0, g = 0, b = 0, n = 0;
      for (const q of q4) {
        const d = Math.abs(q.h - H[k]); if (d < bd) { bd = d; best = q; }
        if (q.wet && !wet) continue;
        tileCol(q.top, false, tmp); r += tmp[0]; g += tmp[1]; b += tmp[2]; n++;
      }
      rep[k] = best; if (n) { rgbT[k * 3] = r / n; rgbT[k * 3 + 1] = g / n; rgbT[k * 3 + 2] = b / n; } else tileCol(best.top, false, tmp), rgbT.set(tmp, k * 3);
    }
    if ((j & 7) === 7) yield;
  }
  // cells of 4+ blocks: a dry cell with 3-4 wet neighbours is a sub-cell feature (a sea stack, an islet, a pier of
  // rock); at cell size it would be a fat pillar out of the water, so it turns to water like its surroundings
  if (c >= 4) {
    const fix = [];
    for (let j = 1; j < G - 1; j++) for (let i = 1; i < G - 1; i++) {
      const k = j * G + i; if (W[k] >= 0) continue;
      let n = 0, wl = 0, hl = 0;
      for (const o of [1, -1, G, -G]) if (W[k + o] >= 0) { n++; wl += W[k + o]; hl += H[k + o]; }
      if (n >= 3) fix.push(k, Math.round(wl / n), Math.round(hl / n));
    }
    for (let f = 0; f < fix.length; f += 3) { const k = fix[f]; W[k] = fix[f + 1]; H[k] = Math.min(H[k], fix[f + 2], fix[f + 1] - 1); WI[k] = 0; }
  }
  // planned roads (the 2D world plan) tint the near ground (cells up to 16 blocks): the trodden path's colour
  let roads = null;
  if (opts.trees && c <= 16) { try { roads = roadMask(gen, x0, z0, size, c, G, 0.5); } catch { roads = null; } yield; }
  // 2. trees: the real voxel trees (near), else the canopy layer from the biome's forest statistics
  const trees = new Map();   // cell -> Map(y -> [leaf count, log count, leaf id, log id])
  let treeN = 0;
  if (realTrees) {
    let list = [];
    try { list = gen.flora.treesIn(gen, x0 - 8, z0 - 8, x0 + size + 8, z0 + size + 8, true); } catch { list = []; }
    yield;
    const xa = x0 - SA * c, za = z0 - SA * c;
    for (const t of list) {
      const m = t.m; if (!m || !m.cols) continue;
      treeN++;
      for (const lists of m.cols) for (const [ck, col] of lists) {
        const mx = (ck >> 6) - 32, mz = (ck & 63) - 32;
        let zz = m.mir ? -mz : mz;
        const dx = m.rot === 0 ? mx : m.rot === 1 ? -zz : m.rot === 2 ? -mx : zz, dz = m.rot === 0 ? zz : m.rot === 1 ? mx : m.rot === 2 ? -zz : -mx;
        const wx = m.ax + dx, wz = m.az + dz, ci = Math.floor((wx - xa) / c), cj = Math.floor((wz - za) / c);
        if (ci < 0 || cj < 0 || ci >= G || cj >= G) continue;
        const k = cj * G + ci;
        for (let o = 0; o < col.length; o += 3) {
          const y = m.ay + col[o], id = col[o + 1];
          if (y <= H[k] || id <= 0) continue;
          const lf = I.leafy[id], lg = !lf && !I.skip[id];
          if (!lf && !lg) continue;
          let cm = trees.get(k); if (!cm) trees.set(k, cm = new Map());
          let e = cm.get(y); if (!e) cm.set(y, e = [0, 0, 0, 0]);
          if (lf) { e[0]++; e[2] = id; } else { e[1]++; e[3] = id; }
        }
      }
    }
    yield;
  }
  // 3. the spans of every column (ascending, disjoint): ground layers, water, trees / canopy
  const sy0 = [], sy1 = [], sct = [], scs = [], skd = [], sem = [], cnt = new Uint16Array(GG), off = new Uint32Array(GG + 1);
  let minY = 1e9, maxY = -1e9;
  const lights = [];
  const canopyOf = new Map();
  const add = (y0, y1, ct, cs, kd, em) => { if (y1 < y0) return; sy0.push(y0); sy1.push(y1); sct.push(ct); scs.push(cs); skd.push(kd); sem.push(em); if (y0 < minY) minY = y0; if (y1 > maxY) maxY = y1; };
  const tc = [0, 0, 0], tcs = [0, 0, 0];
  for (let j = 0; j < G; j++) {
    for (let i = 0; i < G; i++) {
      const k = j * G + i, q = rep[k], h = H[k], cx = x0 + (i - SA + 0.5) * c, cz = z0 + (j - SA + 0.5) * c;
      off[k] = sy0.length;
      // lowest visible block: the lowest neighbour top (every cliff face exists), skirts at the section border
      let lo = h;
      if (i > 0) lo = Math.min(lo, H[k - 1]); if (i < G - 1) lo = Math.min(lo, H[k + 1]); if (j > 0) lo = Math.min(lo, H[k - G]); if (j < G - 1) lo = Math.min(lo, H[k + G]);
      const border = i <= SA || j <= SA || i >= G - 1 - SA || j >= G - 1 - SA;
      if (border) lo -= 2 * c + 4;
      lo = Math.max(0, Math.min(lo, h) - 1);
      const tint = c >= 8 ? [tintC[k * 3], tintC[k * 3 + 1], tintC[k * 3 + 2]] : tintAt(gen, cx, cz, c);   // up to 4-block cells the chunk's own 16-block lattice blend (seamless against the ring)
      const shade = () => {};   // the macro variation is the shader's (world position, as the chunk shader): equal blocks merge
      const tinted = (id, side, o, base) => { if (base) { o[0] = base[0]; o[1] = base[1]; o[2] = base[2]; } else tileCol(id, side, o); const tk = tintKind(id, side); if (tk === 1 || tk === 2) { o[0] *= tint[0]; o[1] *= tint[1]; o[2] *= tint[2]; } shade(o); return o; };
      const emi = (id) => I.emit[id] || 0;
      // ground: the top block, its filler, the deep rock (badlands: the clay bands, one span per band)
      let topId = q.top, top = [rgbT[k * 3], rgbT[k * 3 + 1], rgbT[k * 3 + 2]];
      if (roads && roads[k] > 0 && W[k] < 0) { const m = Math.min(1, roads[k]) * 0.75; const p = tileCol(B.trodden_path ?? B.dirt, false, [0, 0, 0]); for (let e = 0; e < 3; e++) top[e] += (p[e] - top[e]) * m; topId = m > 0.5 ? (B.trodden_path ?? topId) : topId; }
      tinted(topId, false, tc, top); tinted(topId, true, tcs, null);
      const yTop = h, yF = h - Math.max(0, q.fd), fold = c >= 8;
      const fillC = tinted(q.filler, true, [0, 0, 0], null), fillT = tinted(q.filler, false, [0, 0, 0], null);
      const deepC = tinted(q.deep, true, [0, 0, 0], null);
      if (lo < yF) {
        if (q.bad && gen._clayBand) {
          let y = lo, cur = -1, ys = lo;
          for (; y < yF; y++) { const bnd = y > SEA - 20 ? gen._clayBand(y) : q.deep; if (bnd !== cur) { if (cur >= 0) { const cc = tileCol(cur, true, [0, 0, 0]); shade(cc); add(ys, y - 1, pack(cc[0], cc[1], cc[2]), pack(cc[0], cc[1], cc[2]), K_SOLID, 0); } cur = bnd; ys = y; } }
          const cc = tileCol(cur, true, [0, 0, 0]); shade(cc); add(ys, yF - 1, pack(cc[0], cc[1], cc[2]), pack(cc[0], cc[1], cc[2]), K_SOLID, 0);
        } else add(lo, yF - 1, pack(deepC[0], deepC[1], deepC[2]), pack(deepC[0], deepC[1], deepC[2]), K_SOLID, 0);
      }
      if (fold) {   // one span from the filler up: the side colour the band's blocks average to
        const nT = 1, nF = Math.max(0, yTop - Math.max(lo, yF)), w = nT / (nT + nF);
        for (let e = 0; e < 3; e++) tcs[e] = tcs[e] * w + fillC[e] * (1 - w);
        add(Math.max(lo, yF), yTop, pack(tc[0], tc[1], tc[2]), pack(tcs[0], tcs[1], tcs[2]), K_SOLID, emi(topId));
      } else {
        if (yF < yTop) add(Math.max(lo, yF), yTop - 1, pack(fillT[0], fillT[1], fillT[2]), pack(fillC[0], fillC[1], fillC[2]), K_SOLID, emi(q.filler));
        add(Math.max(lo, yTop), yTop, pack(tc[0], tc[1], tc[2]), pack(tcs[0], tcs[1], tcs[2]), K_SOLID, emi(topId));
      }
      const em = emi(topId);
      if (em >= 6 && W[k] < 0 && i >= SA && j >= SA && i < G - SA && j < G - SA && c <= 16 && ((i + j) & 1) === 0) lights.push(cx, yTop + 1, cz, em);
      // water
      if (W[k] >= 0) {
        if (WI[k]) { const ic = tileCol(B.ice ?? B.packed_ice, false, [0, 0, 0]); add(yTop + 1, W[k], pack(ic[0], ic[1], ic[2]), pack(ic[0], ic[1], ic[2]), K_SOLID, 0); }
        else {
          let wt = waterMemo.get(q.c.biome);
          if (!wt) { wt = [1, 1, 1]; try { const a = gen.biomeAirAt?.(0, Math.floor(cx), Math.floor(cz))?.water; if (a) wt = [0.3 + 0.7 * a[0] / 0.247, 0.3 + 0.7 * a[1] / 0.463, 0.3 + 0.7 * a[2] / 0.894]; } catch { /* default water */ } waterMemo.set(q.c.biome, wt); }
          add(yTop + 1, W[k], pack(wt[0] * 0.5, wt[1] * 0.5, wt[2] * 0.5), pack(Math.min(1, (W[k] - yTop) / 40), 0, 0), K_WATER, 0);
        }
      } else if (realTrees) {
        // the real trees: per block height, leaves where most of the cell's blocks are leaves, logs where most are logs,
        // a log run thinner than the cell stays a thin trunk (no floating crowns, no fat trunks)
        const cm = trees.get(k);
        if (cm) {
          const ys = [...cm.keys()].sort((a, b) => a - b), need = c * c * 0.4;
          let run = null;
          const flush = () => {
            if (!run) return;
            const yc = (run.y0 + run.y1) / 2;
            if (run.kd === K_LEAF) { const o = tinted(run.id, false, [0, 0, 0], null); leafTone(cx, yc, cz, o); const s2 = tinted(run.id, true, [0, 0, 0], null); leafTone(cx, yc, cz, s2); add(run.y0, run.y1, pack(o[0], o[1], o[2]), pack(s2[0], s2[1], s2[2]), K_LEAF, 0); }
            else { const o = tinted(run.id, false, [0, 0, 0], null), s2 = tinted(run.id, true, [0, 0, 0], null); add(run.y0, run.y1, pack(o[0], o[1], o[2]), pack(s2[0], s2[1], s2[2]), run.kd, 0); }
            run = null;
          };
          for (const y of ys) {
            const e = cm.get(y);
            let kd = -1, id = 0;
            if (e[1] >= c * c * 0.5) { kd = K_SOLID; id = e[3]; }
            else if (e[0] + e[1] >= need && e[0] > 0) { kd = K_LEAF; id = e[2]; }
            else if (e[1] > 0) { kd = K_THIN; id = e[3]; }
            if (kd < 0) { flush(); continue; }
            if (run && run.kd === kd && run.id === id && run.y1 === y - 1) run.y1 = y;
            else { flush(); run = { y0: y, y1: y, kd, id }; }
          }
          flush();
        }
      } else if (q.c && BIOMES[q.c.biome]) {
        // canopy (no real trees here yet, or cells of 16+ blocks): the biome's real forest statistics (flora lodCanopy:
        // crown-top height x cover). Cells under 16 blocks: crowns on a jittered ~8-block grid (one tree per grid cell by
        // the cover, clumped by a 40-block field), a domed crown of ~4 blocks radius over a thin trunk, so a wood reads as
        // trees, never as columns. Cells of 16+: one canopy layer at height x local cover (Leif: "the trees are huge")
        const bd = BIOMES[q.c.biome], kind = bd.magic ? 'magical_forest' : bd.name;
        let cp = canopyOf.get(kind);
        if (cp === undefined) { cp = null; try { const v = gen.flora?.lodCanopy?.(kind); if (v && v.h > 0 && v.cover > 0) cp = v; } catch { cp = null; } canopyOf.set(kind, cp); }
        const rock = q.top === B.stone || q.top === B.gravel || q.top === B.snow_block || q.top === B.sand || q.top === B.red_sand || q.top === B.packed_ice;
        const snowLine = SEA + (WORLD_H - SEA) * 0.55, treeLine = Math.max(0, Math.min(1, (snowLine - 20 - h) / 30));
        if (cp && !rock && treeLine > 0 && !(roads && roads[k] > 0) && !q.c.road && !(q.c.settle > 0.05)) {
          const cover = cp.cover * treeLine, cl = vn(cx / 40, cz / 40, 9);
          let ytop = 0, ybot = 0, trunk = false;
          if (c >= 16) {
            const fill = cover * (0.75 + 0.5 * cl);
            if (fill > 0.05) { ytop = h + Math.max(2, Math.round(cp.h * Math.min(1, fill) * (0.85 + 0.3 * h2(Math.floor(cx / c), Math.floor(cz / c), 78)))); ybot = h + 1; }
          } else {
            const D = 8, gx = Math.floor(cx / D), gz = Math.floor(cz / D);
            for (let b2 = -1; b2 <= 1; b2++) for (let a2 = -1; a2 <= 1; a2++) {
              const tx = gx + a2, tz = gz + b2;
              if (h2(tx, tz, 61) >= cover * (0.45 + 0.9 * vn(tx * D / 40, tz * D / 40, 9))) continue;
              const px2 = (tx + 0.2 + 0.6 * h2(tx, tz, 62)) * D, pz2 = (tz + 0.2 + 0.6 * h2(tx, tz, 63)) * D;
              const r = 2.6 + 2.2 * h2(tx, tz, 64), th = cp.h * (0.75 + 0.45 * h2(tx, tz, 65));
              const dd = Math.hypot(px2 - cx, pz2 - cz), rr = r + c * 0.35;
              if (dd > rr) continue;
              const t2 = h + Math.round(th * (1 - 0.3 * (dd / rr) * (dd / rr))), b3 = h + Math.max(2, Math.round(th * 0.4));
              if (t2 > ytop) { ytop = t2; ybot = b3; trunk = dd < c * 0.71; }
            }
          }
          if (ytop > h) {
            const lid = leavesOf(gen, kind, cx, cz);
            const o = tinted(lid, false, [0, 0, 0], null); leafTone(cx, (ybot + ytop) / 2, cz, o);
            const s2 = [o[0] * 0.92, o[1] * 0.92, o[2] * 0.92];
            if (trunk && ybot > h + 1) { const lg = logOf(gen, kind); if (lg) { const lc = tinted(lg, true, [0, 0, 0], null); add(h + 1, ybot - 1, pack(lc[0], lc[1], lc[2]), pack(lc[0], lc[1], lc[2]), K_THIN, 0); } }
            add(ybot, ytop, pack(o[0], o[1], o[2]), pack(s2[0], s2[1], s2[2]), K_LEAF, 0);
          }
        }
      }
      cnt[k] = sy0.length - off[k];
    }
    if ((j & 7) === 7) yield;
  }
  off[GG] = sy0.length;
  const n = sy0.length;
  const out = {
    x0, z0, size, c, L, n, cnt, off,
    y0: Int16Array.from(sy0), y1: Int16Array.from(sy1), ct: Uint32Array.from(sct), cs: Uint32Array.from(scs), kd: Uint8Array.from(skd), em: Uint8Array.from(sem),
    minY: minY === 1e9 ? SEA - 2 : minY, maxY: maxY === -1e9 ? SEA : maxY + 1, trees: realTrees, treeN, lights: lights.length ? new Float32Array(lights) : null,
    ms: performance.now() - t0,
  };
  return out;
}
export function sectionData(gen, x0, z0, size, opts) { const it = sectionSteps(gen, x0, z0, size, opts); let r; while (!(r = it.next()).done); return r.value; }
// the transferable buffers of a section (postMessage)
export const sectionBuffers = (s) => [s.cnt, s.off, s.y0, s.y1, s.ct, s.cs, s.kd, s.em].map(a => a.buffer).concat(s.lights ? [s.lights.buffer] : []);

// a biome's dominant leaves / log block (the families its forest profile draws from), for the canopy layer
const leafMemo = new Map(), logMemo = new Map(), waterMemo = new Map();
function leavesOf(gen, kind, x, z) {
  let v = leafMemo.get(kind);
  if (v === undefined) {
    v = null;
    try { const L = gen.flora?.lodLeaves?.(kind); if (L && L.length) v = L; } catch { v = null; }
    if (!v) { const id = B.oak_leaves ?? B.leaves ?? 0; v = id ? [[1, id]] : null; }
    leafMemo.set(kind, v);
  }
  if (!v) return 0;
  if (v.length === 1) return v[0][1];
  // groves: one family per ~48 blocks, by weight
  let W = 0; for (const [w] of v) W += w;
  let r = vn(x / 48, z / 48, 991) * W;
  for (const [w, id] of v) { r -= w; if (r <= 0) return id; }
  return v[v.length - 1][1];
}
function logOf(gen, kind) {
  let v = logMemo.get(kind);
  if (v === undefined) { v = 0; try { v = gen.flora?.lodLog?.(kind) || 0; } catch { v = 0; } if (!v) v = B.oak_log ?? B.log ?? 0; logMemo.set(kind, v); }
  return v;
}
