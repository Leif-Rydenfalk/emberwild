// Emberwild v3 world generation. Deterministic, runs in the worker (and on the main thread for queries).
// Overworld: continents and oceans from domain-warped continentalness, erosion and ridged peaks shaped by
// splines; long rivers from a river-noise network carved down to sea level and widening toward the sea;
// lakes (and ponds and high mountain lakes) with their own surface level; huge climate biomes (several km)
// with rare magical forests; spaghetti / cheese / noodle caves on a coarse interpolated grid, aquifers,
// lava at depth and duskstone below y 40. Everything that sets the surface is 2D so lodSample() is cheap.
// Structures (rare, biome-bound ruins of a story that already happened) live in structures.js.
import { Simplex, hash3, mulberry } from './noise.js';
import { BY_NAME as B } from './blocks.js';
import { Structures, setActiveStructures, loreAt as _loreAt, lootAt as _lootAt } from './structures.js';
// Vegetation comes from flora.js (procedural species per biome); the built-in trees below are the fallback.
import * as flora from './flora.js';

export const CW = 16, WORLD_H = 384, CH = WORLD_H, SEA = 120, GEN_VERSION = 3;
export const EMBER_H = 256;
export const idx = (x, y, z) => x + (z << 4) + (y << 8);
export const DIMS = ['overworld', 'ember', 'void'];

const sstep = (e0, e1, x) => { let t = (x - e0) / (e1 - e0); t = t < 0 ? 0 : t > 1 ? 1 : t; return t * t * (3 - 2 * t); };
const lerp = (a, b, t) => a + (b - a) * t;
function spline(p, x) {
  if (x <= p[0]) return p[1];
  for (let i = 2; i < p.length; i += 2) if (x <= p[i]) return p[i - 1] + (p[i + 1] - p[i - 1]) * (x - p[i - 2]) / (p[i] - p[i - 2]);
  return p[p.length - 1];
}
// continentalness -> base height
const CSPL = [-1.3, 36, -0.8, 48, -0.55, 70, -0.36, 95, -0.24, 108, -0.15, 115, -0.08, 120.5, -0.03, 123, 0.04, 126, 0.2, 133, 0.45, 146, 0.75, 160, 1.2, 178];

// ---------- biomes ----------
// col: LOD ground colour; canopy: far colour of its forest; tree: built-in fallback species; dens: tree density
export const BIOMES = [
  { name: 'deep_ocean', col: [0.30, 0.30, 0.34] }, { name: 'ocean', col: [0.70, 0.64, 0.45] },
  { name: 'beach', col: [0.92, 0.84, 0.56] }, { name: 'plains', col: [0.42, 0.70, 0.27], dens: 0.004, tree: 'oak' },
  { name: 'meadow', col: [0.50, 0.74, 0.32], dens: 0.002, tree: 'birch' },
  { name: 'forest', col: [0.36, 0.62, 0.22], canopy: [0.20, 0.50, 0.16], dens: 0.08, tree: 'oak' },
  { name: 'birch_forest', col: [0.42, 0.68, 0.26], canopy: [0.40, 0.64, 0.26], dens: 0.07, tree: 'birch' },
  { name: 'dark_forest', col: [0.26, 0.42, 0.18], canopy: [0.13, 0.30, 0.12], dens: 0.12, tree: 'duskwood' },
  { name: 'pine_taiga', col: [0.34, 0.50, 0.30], canopy: [0.16, 0.36, 0.24], dens: 0.08, tree: 'pine' },
  { name: 'snowy_tundra', col: [0.90, 0.94, 0.97], dens: 0.004, tree: 'pine' },
  { name: 'snowy_peaks', col: [0.95, 0.97, 1.0] }, { name: 'desert', col: [0.93, 0.84, 0.53], dens: 0 },
  { name: 'badlands', col: [0.72, 0.40, 0.24], dens: 0 },
  { name: 'savanna', col: [0.64, 0.66, 0.30], canopy: [0.45, 0.52, 0.22], dens: 0.008, tree: 'amberwood' },
  { name: 'swamp', col: [0.30, 0.40, 0.20], canopy: [0.24, 0.36, 0.16], dens: 0.05, tree: 'swampoak' },
  { name: 'rainforest', col: [0.26, 0.56, 0.16], canopy: [0.12, 0.44, 0.10], dens: 0.13, tree: 'canopy' },
  { name: 'mushroom_isles', col: [0.55, 0.45, 0.55], dens: 0.01, tree: 'mushroom' },
  { name: 'river', col: [0.55, 0.55, 0.50] }, { name: 'stony_peaks', col: [0.56, 0.57, 0.60] },
  // magical forests: rare, huge
  { name: 'gloamwood', col: [0.20, 0.45, 0.50], canopy: [0.25, 0.62, 0.70], dens: 0.10, tree: 'gloam', magic: true, air: { fog: [0.35, 0.55, 0.75], motes: [0.5, 1.0, 0.9] } },
  { name: 'elderwood', col: [0.22, 0.40, 0.18], canopy: [0.10, 0.34, 0.12], dens: 0.025, tree: 'elder', magic: true, air: { fog: [0.55, 0.65, 0.45], motes: [1.0, 0.9, 0.5] } },
  { name: 'veilwood', col: [0.50, 0.36, 0.58], canopy: [0.62, 0.42, 0.74], dens: 0.09, tree: 'veil', magic: true, air: { fog: [0.65, 0.50, 0.75], motes: [1.0, 0.7, 1.0] } },
];
export const BI = {}; BIOMES.forEach((b, i) => { BI[b.name] = i; b.id = i; });

const BLOCK_COL = {};
function bc(name, r, g, b) { if (B[name] !== undefined) BLOCK_COL[B[name]] = [r, g, b]; }
bc('stone', .54, .56, .60); bc('sand', .93, .85, .55); bc('gravel', .52, .50, .48); bc('snow_block', .95, .97, 1); bc('snowy_grass', .92, .95, .98);
bc('sandstone', .90, .80, .52); bc('red_sand', .80, .46, .24); bc('fired_clay', .65, .42, .30); bc('rust_clay', .66, .30, .18); bc('cream_clay', .86, .76, .60);
bc('umber_clay', .42, .30, .22); bc('rose_clay', .76, .46, .42); bc('mud', .30, .25, .22); bc('clay', .64, .67, .75); bc('dirt', .55, .36, .21);
bc('packed_ice', .62, .78, .98); bc('ice', .66, .82, 1); bc('duskstone', .25, .25, .29); bc('spore_turf', .55, .45, .55); bc('glowmoss_block', .30, .70, .65);
bc('violet_turf', .52, .38, .60); bc('deep_moss', .22, .42, .18); bc('leaf_litter', .45, .34, .18); bc('moss_block', .30, .52, .20); bc('trodden_path', .56, .44, .28);
bc('cobblestone', .5, .5, .52); bc('mossy_cobblestone', .42, .52, .40);

const CLAY_BANDS = ['fired_clay', 'rust_clay', 'fired_clay', 'cream_clay', 'umber_clay', 'fired_clay', 'rose_clay', 'rust_clay', 'cream_clay', 'fired_clay', 'umber_clay', 'rose_clay'];

export class WorldGen {
  constructor(seed) {
    this.seed = seed | 0;
    const S = k => new Simplex(this.seed + k * 7919);
    this.nw1 = S(1); this.nw2 = S(2); this.nw3 = S(3); this.nw4 = S(4);
    this.nC = S(5); this.nE = S(6); this.nW = S(7); this.nR = S(8); this.nH = S(9); this.nD = S(10);
    this.nPl = S(11); this.nT = S(12); this.nHm = S(13); this.nV = S(14); this.nMs = S(15); this.nRv = S(16);
    this.nRw = S(17); this.nRp = S(18); this.nLn = S(19); this.nRoad = S(20); this.nMi = S(21); this.nMg = S(22);
    this.nSub = S(23); this.nSw = S(24);
    this.c1 = S(30); this.c2 = S(31); this.c3 = S(32); this.c4 = S(33); this.c5 = S(34); this.c6 = S(35);
    this.e0 = S(40); this.e1 = S(41); this.e2 = S(42);
    this.n = [0, 1, 2, 3, 4, 5, 6, 7, 8].map(k => S(100 + k)); // legacy (void isles)
    this.cache = new Array(512 * 512);
    this.lakeCache = new Array(8192);
    this.biomes = BIOMES;
    this.st = new Structures(this);
    setActiveStructures(this.st);
    this.flora = flora;
    this._cave = null;
  }

  // ======================= overworld 2D terrain =======================
  // _base: everything up to rivers and biome shaping (used by structure site selection), no lakes/settlements.
  _base(x, z) {
    const wx = x + this.nw1.fbm2(x / 1400, z / 1400, 3) * 170 + this.nw3.n2(x / 210, z / 210) * 22;
    const wz = z + this.nw2.fbm2(x / 1400, z / 1400, 3) * 170 + this.nw4.n2(x / 210, z / 210) * 22;
    const C = this.nC.fbm2(wx / 5600, wz / 5600, 5) * 1.9 + 0.22;
    const E = this.nE.fbm2(wx / 1900, wz / 1900, 3) * 1.6;
    const W = this.nW.fbm2(wx / 900, wz / 900, 2) * 1.6;
    const land = sstep(-0.14, 0.02, C);
    let h = spline(CSPL, C);
    // mountains: ridged noise where inland and erosion is low
    const mtn = sstep(-0.02, 0.4, C) * sstep(0.3, -0.45, E);
    let rid = 0;
    if (mtn > 0.001) {
      let s = 0, a = 1, f = 1, w = 1, t = 0;
      for (let o = 0; o < 5; o++) {
        let v = 1 - Math.abs(this.nR.n2(wx * f / 700, wz * f / 700)); v *= v; v *= w; w = Math.min(1, v * 1.8);
        s += v * a; t += a; a *= 0.5; f *= 2.07;
      }
      rid = s / t;
      const pv = 0.55 + 0.45 * (1 - Math.abs(3 * Math.abs(W) - 2));
      h += mtn * (Math.pow(rid, 1.6) * 235 + rid * 28) * pv;
      if (h > 285) h = 285 + 58 * Math.tanh((h - 285) / 58); // soft ceiling ~y 343
    }
    // hills and detail
    const hAmp = (3 + 24 * sstep(0.6, -0.25, E)) * land * (1 - 0.5 * mtn);
    h += this.nH.fbm2(wx / 300, wz / 300, 4) * hAmp * 1.7 + this.nD.n2(x / 37, z / 37) * 1.3 * land;
    h += (1 - land) * this.nD.fbm2(x / 140, z / 140, 2) * 7;
    // climate (huge biomes: several km), cooled by altitude
    const T = this.nT.fbm2(x / 7600, z / 7600, 3) * 1.35 + this.nD.n2(x / 70, z / 70) * 0.04;
    const Hm = this.nHm.fbm2(x / 6400 + 311, z / 6400 - 97, 3) * 1.5 + this.nD.n2(x / 70 + 50, z / 70) * 0.04;
    const V = this.nV.fbm2(x / 2600, z / 2600, 2) * 1.7;
    // plateaus (terraced uplands)
    const pl = sstep(0.28, 0.48, this.nPl.fbm2(wx / 1600, wz / 1600, 2) * 1.6) * land * (1 - mtn) * sstep(0.08, 0.4, C);
    if (pl > 0) {
      const hp = h + 30 * pl, st = 15, q = hp / st, f0 = Math.floor(q), fr = q - f0;
      h = lerp(h, (f0 + sstep(0.3, 0.7, fr)) * st, pl);
    }
    // badlands mesas
    const bw = sstep(0.32, 0.45, T) * sstep(-0.02, -0.16, Hm) * sstep(0.0, 0.15, V) * land;
    if (bw > 0) {
      const m = sstep(0.0, 0.25, this.nMs.fbm2(x / 260, z / 260, 3)) * 42;
      const hp = h + m, st = 7, q = hp / st, f0 = Math.floor(q), fr = q - f0;
      h = lerp(h, (f0 + sstep(0.2, 0.5, fr)) * st, bw);
    }
    // desert dunes
    const dw = sstep(0.32, 0.45, T) * sstep(-0.05, -0.2, Hm) * (1 - sstep(0.0, 0.15, V)) * land;
    if (dw > 0) h += dw * Math.pow(Math.abs(this.nMs.n2(wx / 90, wz / 140)), 0.7) * 9;
    // swamps flatten to the water line
    const sw = sstep(0.02, 0.18, T) * sstep(0.32, 0.48, Hm) * (1 - mtn) * land;
    if (sw > 0) h = lerp(h, SEA + 0.6 + this.nSw.fbm2(x / 34, z / 34, 2) * 2.4, sw * sstep(SEA + 40, SEA + 6, h));
    // mushroom isles: rare islands far out in deep ocean
    let isle = 0;
    if (C < -0.45) {
      isle = sstep(0.62, 0.8, this.nMi.fbm2(x / 900, z / 900, 3) * 1.6) * sstep(-0.45, -0.6, C);
      if (isle > 0) h = lerp(h, Math.max(h, SEA + 2 + this.nH.fbm2(x / 90, z / 90, 3) * 14), isle);
    }
    // rivers: long zero-lines of a warped noise network, carved to sea level, wider toward the sea
    const rxw = x + this.nRw.fbm2(x / 700, z / 700, 2) * 110, rzw = z + this.nRw.fbm2(x / 700 + 77, z / 700 - 31, 2) * 110;
    const rv = Math.abs(this.nRv.fbm2(rxw / 2600, rzw / 2600, 4));
    const pres = sstep(-0.7, -0.3, this.nRp.fbm2(x / 3500, z / 3500, 2) * 1.6);
    const width = 0.0085 * (1 + 2.6 * sstep(0.3, -0.1, C)) * pres * (1 - 0.65 * sstep(0.4, 0.9, mtn)) * (1 - 0.6 * bw);
    let rt = 99;
    if (width > 0.0005) {
      rt = rv / width;
      const k = lerp(8, 2.6, Math.min(1, mtn * 1.4 + pl * 0.6 + bw * 0.8));
      if (rt < k) {
        let target;
        if (rt < 1) target = SEA - 1.2 - (2 + 5 * sstep(0.2, -0.1, C)) * (1 - rt * rt);
        else target = lerp(SEA + 0.5, h, Math.pow(sstep(1, k, rt), 0.85));
        if (target < h) h = target;
      }
    }
    return { h, C, E, T, Hm, V, mtn, land, rt, bw, dw, sw, isle, pl };
  }

  // lake / pond placement: one candidate per cell, cached. Big lakes in basins, mountain lakes, small ponds.
  _lake(gx, gz, size) {
    const slot = ((gx & 63) | ((gz & 63) << 6)) + (size === 520 ? 0 : 4096);
    const e = this.lakeCache[slot];
    if (e !== undefined && e.gx === gx && e.gz === gz) return e.L;
    let L = null;
    const s = this.seed + (size === 520 ? 501 : 777);
    if (hash3(gx, 0, gz, s) < (size === 520 ? 0.5 : 0.35)) {
      const r = size === 520 ? 34 + hash3(gx, 1, gz, s) * 60 : 7 + hash3(gx, 1, gz, s) * 12;
      const m = r * 1.4 + 4;
      const x = gx * size + m + hash3(gx, 2, gz, s) * (size - 2 * m), z = gz * size + m + hash3(gx, 3, gz, s) * (size - 2 * m);
      const c = this._base(x, z);
      let mn = 1e9, ok = c.land > 0.9 && c.rt > 12 && c.bw < 0.3 && c.dw < 0.5;
      for (let k = 0; k < 10 && ok; k++) {
        const a = k / 10 * Math.PI * 2, b = this._base(x + Math.cos(a) * r, z + Math.sin(a) * r);
        if (b.rt < 12 || b.land < 0.9) ok = false;
        mn = Math.min(mn, b.h);
      }
      const lvl = Math.floor(mn) - 1;
      if (ok && lvl > SEA + 3 && c.h <= lvl + 9 && lvl < 330) L = { x, z, r, lvl, depth: 3 + r / 9, mountain: lvl > 190 };
    }
    this.lakeCache[slot] = { gx, gz, L };
    return L;
  }

  _compute(x, z) {
    const b = this._base(x, z);
    let h = b.h, water = -1, lake = 0;
    // lakes and ponds (only the containing cell can reach a column)
    for (const size of [520, 160]) {
      const L = this._lake(Math.floor(x / size), Math.floor(z / size), size);
      if (!L) continue;
      const d = Math.hypot(x - L.x, z - L.z) / L.r + this.nLn.n2(x / 33, z / 33) * 0.16;
      if (d < 1) { h = Math.min(h, L.lvl - 1 - L.depth * (1 - d * d)); if (h < L.lvl) { water = L.lvl; lake = 1; } }
      else if (d < 1.4) h = Math.max(h, lerp(L.lvl + 1, h, sstep(1, 1.4, d)));
    }
    // settlement ground is levelled (structures.js chooses the site from _base)
    const site = this.st.settlementNear(x, z);
    let settle = 0;
    if (site) {
      const d = Math.hypot(x - site.x, z - site.z);
      if (d < site.r + 18) { settle = sstep(site.r + 18, site.r, d); h = lerp(h, site.y, settle); }
    }
    const hi = Math.floor(h);
    if (water < 0 && hi < SEA) water = SEA;
    // magic (rare regions)
    const magic = sstep(0.5, 0.72, this.nMg.fbm2(x / 9000 - 1234, z / 9000 + 777, 3) * 1.8);
    // biome
    const Te = b.T - Math.max(0, hi - 170) / 230;
    let bio;
    if (b.isle > 0.4 && hi >= SEA) bio = BI.mushroom_isles;
    else if (water === SEA && hi < SEA && b.C < -0.1) bio = hi < SEA - 28 ? BI.deep_ocean : BI.ocean;
    else if (water === SEA && hi < SEA && b.rt < 2.5) bio = BI.river;
    else if (water === SEA && hi < SEA - 1) bio = BI.ocean;
    else if (hi > 245 + b.T * 45) bio = BI.snowy_peaks;
    else if (hi > 205 && b.mtn > 0.45) bio = Te < -0.35 ? BI.snowy_peaks : BI.stony_peaks;
    else if (hi <= SEA + 2 && b.C < 0.02 && b.sw < 0.4 && !lake) bio = Te < -0.62 ? BI.snowy_tundra : BI.beach;
    else if (Te < -0.62) bio = BI.snowy_tundra;
    else if (Te < -0.3) bio = BI.pine_taiga;
    else if (b.bw > 0.5) bio = BI.badlands;
    else if (b.dw > 0.4 || (Te > 0.38 && b.Hm < -0.1)) bio = BI.desert;
    else if (b.sw > 0.45) bio = BI.swamp;
    else if (magic > 0.5 && b.Hm > -0.25) bio = Te > 0.2 ? BI.veilwood : b.Hm > 0.15 ? BI.gloamwood : BI.elderwood;
    else if (Te > 0.38) bio = b.Hm < 0.28 ? BI.savanna : BI.rainforest;
    else if (b.Hm < -0.32) bio = BI.plains;
    else if (b.Hm < -0.05) bio = hi > 150 || b.V > 0.35 ? BI.meadow : BI.plains;
    else if (b.Hm < 0.3) bio = b.V > 0.25 ? BI.birch_forest : BI.forest;
    else bio = BI.dark_forest;
    // sub-biome variation: clearings and groves
    const sub = this.nSub.fbm2(x / 260, z / 260, 2);
    // ancient roads: a sparse network of long lines on gentle land
    let road = false;
    if (bio !== BI.river && water < 0 && b.mtn < 0.35 && hi > SEA + 1) {
      const rw = this.nRoad.fbm2(x / 3000 + this.nw3.n2(x / 400, z / 400) * 0.08, z / 3000, 2);
      road = Math.abs(rw) < 0.0011 && sstep(0.0, 0.3, this.nRp.n2(x / 5000, z / 5000)) > 0.5 && !settle;
    }
    return { x, z, h: hi, hf: h, water, lake, biome: bio, T: Te, Hm: b.Hm, C: b.C, mtn: b.mtn, river: b.rt, magic, sub, road, settle, bw: b.bw, rockN: b.pl, slope: -1, top: 0, fv: null };
  }

  // cached column info. `biome` is the name (debug overlay), `bid` the index.
  col(x, z) {
    // direct-mapped cache (512x512 window, verified by coordinates): no Map hashing or churn
    const k = (x & 511) | ((z & 511) << 9);
    let c = this.cache[k];
    if (c !== undefined && c.x === x && c.z === z) return c;
    c = this._compute(x, z);
    this.cache[k] = c;
    return c;
  }
  column(x, z) {
    const c = this.col(x, z);
    return { h: c.h, biome: BIOMES[c.biome].name, bid: c.biome, water: c.water, ocean: c.water === SEA && c.h < SEA && c.biome <= 1,
      climate: { temp: c.T, humid: c.Hm, magic: c.magic }, river: c.river < 1.2, lake: !!c.lake, road: c.road, settlement: c.settle > 0 };
  }

  // surface (top) block for a column given its slope
  _surface(c, slope) {
    const bio = c.biome, h = c.h, under = c.water > h;
    if (under) {
      if (bio === BI.river || c.lake) return c.river < 1.6 && c.T > 0.25 ? B.sand : (c.lake && c.T < -0.2 ? B.gravel : hash3(c.x, 1, c.z, this.seed) < 0.3 ? B.clay : c.T > 0.1 ? B.sand : B.gravel);
      if (bio === BI.deep_ocean) return h < SEA - 40 ? B.gravel : hash3(c.x >> 2, 2, c.z >> 2, this.seed) < 0.2 ? B.clay : B.gravel;
      if (bio === BI.swamp) return B.mud;
      return h > SEA - 14 ? (c.T > 0.38 ? B.sand : B.sand) : B.gravel;
    }
    if (c.road) return hash3(c.x, 5, c.z, this.seed) < 0.22 ? B.gravel : hash3(c.x, 6, c.z, this.seed) < 0.15 ? B.mossy_cobblestone : B.trodden_path;
    if (bio === BI.snowy_peaks) return slope > 4 ? B.stone : slope > 2 && hash3(c.x, 3, c.z, this.seed) < 0.4 ? B.packed_ice : B.snow_block;
    if (bio === BI.stony_peaks) return slope > 2 ? B.stone : hash3(c.x, 3, c.z, this.seed) < 0.3 ? B.gravel : B.stone;
    if (bio === BI.badlands) return slope > 1 ? this._clayBand(h) : B.red_sand;
    if (bio === BI.desert) return B.sand;
    if (bio === BI.beach) return c.T < 0 ? B.gravel : B.sand;
    if (slope > 3 + (c.mtn > 0.3 ? 0 : 2)) return B.stone;
    if (slope > 2 && c.mtn > 0.3 && hash3(c.x, 3, c.z, this.seed) < 0.5) return B.gravel;
    if (c.river < 1.7 && h <= SEA + 2) return c.T > 0.2 ? B.sand : B.gravel;
    if (bio === BI.snowy_tundra) return B.snowy_grass;
    if (bio === BI.mushroom_isles) return B.spore_turf;
    if (bio === BI.gloamwood) return c.sub > 0.1 ? B.glowmoss_block : B.deep_moss;
    if (bio === BI.veilwood) return B.violet_turf;
    if (bio === BI.elderwood) return c.sub > 0.15 ? B.grass : B.deep_moss;
    if (bio === BI.swamp) return h <= SEA + 1 && hash3(c.x, 4, c.z, this.seed) < 0.5 ? B.mud : B.grass;
    if (bio === BI.pine_taiga) return c.sub > 0.2 ? B.leaf_litter : h > 200 ? B.snowy_grass : B.grass;
    if (bio === BI.dark_forest) return c.sub < -0.2 ? B.leaf_litter : B.grass;
    if (bio === BI.rainforest && c.sub > 0.3) return B.moss_block;
    return B.grass;
  }
  _clayBand(y) {
    const o = Math.floor(this.nMs.n2(y / 9, 3.3) * 2);
    return B[CLAY_BANDS[(((y + o) % CLAY_BANDS.length) + CLAY_BANDS.length) % CLAY_BANDS.length]];
  }
  _slope(x, z, h) {
    return Math.max(Math.abs(this.col(x + 1, z).h - h), Math.abs(this.col(x - 1, z).h - h), Math.abs(this.col(x, z + 1).h - h), Math.abs(this.col(x, z - 1).h - h));
  }

  // ======================= LOD =======================
  // Cheap far sample: 2D noise only, no caves or structures. Same height/biome/surface logic as generateColumn.
  lodSample(dim, x, z) {
    x = Math.floor(x); z = Math.floor(z);
    if (dim === 1) return { h: 31, r: 0.85, g: 0.3, b: 0.08, water: -1, lava: 31 };
    if (dim === 2) {
      const t = this._voidTop(x, z);
      return t < 0 ? { h: -1, r: 0, g: 0, b: 0, water: -1 } : { h: t, r: 0.90, g: 0.88, b: 0.68, water: -1 };
    }
    const c = this._compute(x, z);
    // slope only matters where rock can show (mountains, mesas, high ground)
    const slope = (c.mtn > 0.05 || c.bw > 0.05 || c.h > 175) ? Math.abs(this._base(x + 3, z + 3).h - c.hf) / 3 : 0;
    const s = this._surface(c, Math.round(slope));
    let col = BLOCK_COL[s] || BIOMES[c.biome].col;
    if (s === B.grass) col = BIOMES[c.biome].col;
    const bd = BIOMES[c.biome];
    if (c.water <= c.h && bd.dens > 0.02 && s !== B.stone) {
      const tint = this.flora && this.flora.lodTint ? this.flora.lodTint(bd.magic ? 'magical_forest' : bd.name, x, z) : bd.canopy || bd.col;
      const cover = Math.min(1, bd.dens * 9) * sstep(0.45, 0.15, c.sub);
      col = [lerp(col[0], tint[0], cover), lerp(col[1], tint[1], cover), lerp(col[2], tint[2], cover)];
    }
    const out = { h: c.hf, r: col[0], g: col[1], b: col[2], water: c.water, biome: c.biome };
    if (c.water > c.h && c.T < -0.62 && (c.biome <= 1 || c.lake || c.biome === BI.river)) out.ice = true;
    return out;
  }

  // ======================= generation =======================
  generateColumn(dim, cx, cz) {
    if (dim === 1) return this.genEmber(cx, cz);
    if (dim === 2) return this.genVoid(cx, cz);
    return this.genOverworld(cx, cz);
  }
  generate(dim, cx, cz) { return this.generateColumn(dim, cx, cz); }

  genOverworld(cx, cz) {
    const d = new Uint16Array(CW * CW * WORLD_H);
    const ox = cx * CW, oz = cz * CW, seed = this.seed;
    const cols = new Array(256);
    let maxTop = 0;
    for (let z = 0; z < CW; z++) for (let x = 0; x < CW; x++) {
      const c = this.col(ox + x, oz + z);
      cols[x + z * 16] = c;
      maxTop = Math.max(maxTop, c.h, c.water);
    }
    const cave = this._caveGrid(ox, oz, Math.min(WORLD_H - 8, maxTop + 4));
    const DUSK = B.duskstone, STONE = B.stone, BED = B.bedrock;
    // solid layers below every column's soil are filled a whole layer at a time
    let minH = 1e9, bad = false;
    for (const c of cols) { minH = Math.min(minH, c.h); if (c.biome === BI.badlands) bad = true; }
    let Lf = Math.min(minH - 14, bad ? SEA - 21 : 1e9);
    for (let y = 0; y < 5; y++) for (let i = 0; i < 256; i++) d[i + (y << 8)] = (y === 0 || hash3(ox + (i & 15), y, oz + (i >> 4), seed) < 0.6 - y * 0.13) ? BED : (y <= Lf ? DUSK : 0);
    for (let y = 5; y <= Lf; y++) {
      if (y < 35) d.fill(DUSK, y << 8, (y + 1) << 8);
      else if (y > 41) d.fill(STONE, y << 8, (y + 1) << 8);
      else for (let i = 0; i < 256; i++) d[i + (y << 8)] = y < 35 + ((hash3(ox + (i & 15), y, oz + (i >> 4), seed + 9) * 6) | 0) ? DUSK : STONE;
    }
    const bands = this._bands || (this._bands = Uint16Array.from({ length: WORLD_H }, (_, y) => this._clayBand(y)));
    for (let z = 0; z < CW; z++) for (let x = 0; x < CW; x++) {
      const c = cols[x + z * 16], wx = ox + x, wz = oz + z, h = c.h;
      const slope = this._slope(wx, wz, h);
      c.slope = slope;
      const top = this._surface(c, slope);
      c.top = top;
      const bio = c.biome, under = c.water > h;
      let filler = B.dirt, fd = 3 + ((hash3(wx, 0, wz, seed) * 2) | 0);
      if (top === B.sand || top === B.red_sand) { filler = top; fd = bio === BI.desert ? 5 : 3; }
      else if (top === B.gravel || top === B.clay) { filler = top; fd = 2; }
      else if (top === B.stone || top === B.packed_ice) { filler = STONE; fd = 0; }
      else if (top === B.snow_block) { filler = slope > 1 ? STONE : B.snow_block; fd = 2; }
      else if (top === B.mud) { filler = B.mud; fd = 3; }
      else if (bio === BI.badlands) { filler = B.red_sand; fd = 1; }
      const base = x + (z << 4);
      for (let y = Math.max(5, Lf + 1); y <= h; y++) {
        const dep = h - y;
        let b;
        if (dep === 0) b = top;
        else if (dep <= fd) b = filler;
        else if (bio === BI.desert && dep <= fd + 6) b = B.sandstone;
        else if (bio === BI.badlands && y > SEA - 20) b = bands[y];
        else b = y < 35 ? DUSK : y > 41 ? STONE : y < 35 + ((hash3(wx, y, wz, seed + 9) * 6) | 0) ? DUSK : STONE;
        d[base + (y << 8)] = b;
      }
      // water
      if (under) {
        const frozen = c.T < -0.62;
        for (let y = h + 1; y <= c.water; y++) d[base + (y << 8)] = y === c.water && frozen ? B.ice : B.water;
      }
      // caves
      this._carve(d, x, z, c, cave);
    }
    this._ores(d, cx, cz);
    // vegetation
    if (this.flora && typeof this.flora.plantColumn === 'function') this._floraPass(d, cx, cz, cols);
    else { this._plants(d, cx, cz, cols); this._trees(d, cx, cz); }
    // structures
    this.st.place(d, 0, cx, cz);
    return d;
  }

  // what flora sees of a column (also used for neighbours so trees crossing chunk borders agree)
  _floraView(c) {
    if (c.fv) return c.fv;
    const bd = BIOMES[c.biome], magic = bd.magic ? Math.max(0.9, c.magic) : Math.min(c.magic, 0.5);
    const blocked = c.road || c.settle > 0.05;   // no trees on roads or in settlements
    if (!c.top) { c.slope = this._slope(c.x, c.z, c.h); c.top = this._surface(c, c.slope); }
    return (c.fv = { surfaceY: c.h, biome: bd.magic ? 'magical_forest' : bd.name, climate: { temp: c.T, humid: c.Hm, magic, sub: c.sub },
      surfaceBlock: blocked ? B.trodden_path : c.top, water: c.water, noTrees: blocked });
  }
  _floraPass(d, cx, cz, cols) {
    const ox = cx * CW, oz = cz * CW, seed = this.seed;
    const set = (lx, y, lz, id, force) => {
      if (lx < 0 || lz < 0 || lx > 15 || lz > 15 || y < 1 || y >= WORLD_H || !id) return;
      const i = lx + (lz << 4) + (y << 8), o = d[i];
      if (force ? o !== B.bedrock : (o === 0 || o === B.tall_grass)) d[i] = id;
    };
    const get = (lx, y, lz) => (lx < 0 || lz < 0 || lx > 15 || lz > 15 || y < 0 || y >= WORLD_H) ? -1 : d[lx + (lz << 4) + (y << 8)];
    const sample = (wx, wz) => this._floraView(this.col(wx, wz));
    for (let lz = 0; lz < CW; lz++) for (let lx = 0; lx < CW; lx++) {
      const c = cols[lx + lz * 16], wx = ox + lx, wz = oz + lz, v = this._floraView(c);
      flora.plantColumn({ seed, dim: 0, wx, wz, lx, lz, surfaceY: c.h, surfaceBlock: v.surfaceBlock, biome: v.biome, water: c.water, sea: SEA,
        climate: v.climate, noTrees: v.noTrees, slope: c.slope, set, get, rand: k => hash3(wx, k, wz, seed), sample, gen: this });
    }
  }

  // ---------- caves ----------
  // Coarse grid (4 blocks) of 3D noise values interpolated per voxel.
  _caveGrid(ox, oz, ytop) {
    const ny = (ytop >> 2) + 2, NF = 4;
    const g = new Float32Array(25 * ny * NF);
    for (let gz = 0; gz < 5; gz++) for (let gx = 0; gx < 5; gx++) {
      const wx = ox + gx * 4, wz = oz + gz * 4;
      for (let gy = 0; gy < ny; gy++) {
        const y = gy * 4, o = ((gz * 5 + gx) * ny + gy) * NF;
        g[o] = this.c1.n3(wx / 90, y / 46, wz / 90) + this.c6.n3(wx / 30, y / 22, wz / 30) * 0.25; // cheese
        g[o + 1] = this.c2.n3(wx / 70, y / 40, wz / 70);   // spaghetti a
        g[o + 2] = this.c3.n3(wx / 70, y / 40, wz / 70);   // spaghetti b
        g[o + 3] = this.c4.n3(wx / 26, y / 20, wz / 26);   // noodle
      }
    }
    return { g, ny, NF };
  }
  _carve(d, x, z, c, cave) {
    const { g, ny, NF } = cave;
    const ix = x >> 2, iz = z >> 2, fx = (x & 3) / 4, fz = (z & 3) / 4;
    const o00 = (iz * 5 + ix) * ny, o10 = (iz * 5 + ix + 1) * ny, o01 = ((iz + 1) * 5 + ix) * ny, o11 = ((iz + 1) * 5 + ix + 1) * ny;
    const w00 = (1 - fx) * (1 - fz), w10 = fx * (1 - fz), w01 = (1 - fx) * fz, w11 = fx * fz;
    const col = this._colBuf || (this._colBuf = new Float32Array(400 * 4));
    for (let gy = 0; gy < ny; gy++) for (let f = 0; f < NF; f++)
      col[gy * NF + f] = g[(o00 + gy) * NF + f] * w00 + g[(o10 + gy) * NF + f] * w10 + g[(o01 + gy) * NF + f] * w01 + g[(o11 + gy) * NF + f] * w11;
    const h = c.h, wet = c.water > h, base = x + (z << 4);
    const ytop = wet ? h - 6 : (c.settle > 0 || c.road ? h - 5 : h);
    const wx = c.x, wz = c.z;
    // aquifer: some 48-block cells hold a water table inside their caverns
    const aqh = hash3(wx >> 6, 77, wz >> 6, this.seed);
    const aq = aqh < 0.35 ? 30 + ((aqh / 0.35) * 70 | 0) : -1;
    for (let y = 5; y <= ytop; y++) {
      const gy = y >> 2, fy = (y & 3) / 4, a = gy * NF, b2 = a + NF;
      if ((y & 3) === 0 || y === 5) {
        // segment bounds: values are linear between grid levels, so test the ends
        const c0 = col[a], c1 = col[b2], p0 = col[a + 1], p1 = col[b2 + 1], q0 = col[a + 2], q1 = col[b2 + 2], n0 = col[a + 3], n1 = col[b2 + 3];
        const cheese = Math.max(c0, c1) > 0.42;
        const spag = Math.min(p0, p1) < 0.09 && Math.max(p0, p1) > -0.09 && Math.min(q0, q1) < 0.09 && Math.max(q0, q1) > -0.09;
        const nood = Math.min(n0, n1) < 0.022 && Math.max(n0, n1) > -0.022 && Math.min(p0, p1) < 0.38 && Math.max(p0, p1) > 0.22;
        if (!cheese && !spag && !nood) { y = (gy << 2) + 3; continue; }
      }
      const ch = col[a] + (col[b2] - col[a]) * fy;
      const s1 = col[a + 1] + (col[b2 + 1] - col[a + 1]) * fy;
      const s2 = col[a + 2] + (col[b2 + 2] - col[a + 2]) * fy;
      const nd = col[a + 3] + (col[b2 + 3] - col[a + 3]) * fy;
      const dep = h - y;
      let hole = false;
      if (dep > 9 && ch > 0.5 + (y > 90 ? (y - 90) / 70 : 0) - (y < 40 ? 0.06 : 0)) hole = true;
      else if (s1 * s1 + s2 * s2 < (y < 60 ? 0.0075 : 0.0055)) hole = true;
      else if (dep > 4 && y < 200 && Math.abs(nd) < 0.022 && Math.abs(s1 - 0.3) < 0.08) hole = true;
      if (!hole) continue;
      const i = base + (y << 8);
      if (d[i] === B.bedrock) continue;
      d[i] = y <= 11 ? B.lava : (aq > 0 && y <= aq && dep > 6) ? B.water : 0;
    }
  }

  // ---------- ores (blobs, per chunk) ----------
  _ores(d, cx, cz) {
    const r = mulberry(((cx * 73856093) ^ (cz * 19349663) ^ this.seed) >>> 0);
    const S = B.stone, D = B.duskstone;
    const blob = (y, n, ore, dusk, repl) => {
      let x = 1 + (r() * 14) | 0, z = 1 + (r() * 14) | 0;
      for (let k = 0; k < n; k++) {
        if (x >= 0 && x < 16 && z >= 0 && z < 16 && y > 0 && y < WORLD_H) {
          const i = x + (z << 4) + (y << 8), o = d[i];
          if (o === S) d[i] = ore; else if (o === D) d[i] = dusk; else if (repl && o === repl) d[i] = ore;
        }
        const m = (r() * 6) | 0;
        if (m === 0) x++; else if (m === 1) x--; else if (m === 2) z++; else if (m === 3) z--; else if (m === 4) y++; else y--;
      }
    };
    const tri = (a, b, peak) => { const u = r(), f = (peak - a) / (b - a); return Math.round(u < f ? a + Math.sqrt(u * (b - a) * (peak - a)) : b - Math.sqrt((1 - u) * (b - a) * (b - peak))); };
    for (let k = 0; k < 26; k++) blob(tri(20, 330, 170), 6 + (r() * 9 | 0), B.coal_ore, B.dusk_coal_ore);
    for (let k = 0; k < 18; k++) blob(tri(0, 250, 70), 4 + (r() * 6 | 0), B.iron_ore, B.dusk_iron_ore);
    for (let k = 0; k < 6; k++) blob(200 + (r() * 140 | 0), 5 + (r() * 6 | 0), B.iron_ore, B.dusk_iron_ore);
    for (let k = 0; k < 5; k++) blob(tri(0, 80, 28), 3 + (r() * 5 | 0), B.gold_ore, B.dusk_gold_ore);
    const c0 = this.col(cx * 16 + 8, cz * 16 + 8);
    if (c0.biome === BI.badlands) for (let k = 0; k < 10; k++) blob(SEA - 10 + (r() * 90 | 0), 4 + (r() * 5 | 0), B.gold_ore, B.dusk_gold_ore, this._clayBand(SEA));
    for (let k = 0; k < 4; k++) blob(tri(0, 60, 22), 3 + (r() * 5 | 0), B.azurite_ore, B.dusk_azurite_ore);
    for (let k = 0; k < 2; k++) blob(4 + (r() * 22 | 0), 2 + (r() * 3 | 0), B.skycrystal_ore, B.dusk_skycrystal_ore);
    for (let k = 0; k < 5; k++) { const g = r() < 0.5 ? B.gravel : B.dirt; blob(10 + (r() * 220 | 0), 14 + (r() * 14 | 0), g, r() < 0.5 ? B.cobbled_duskstone : g); }
  }

  // ---------- built-in vegetation (fallback until flora.js exists) ----------
  _plants(d, cx, cz, cols) {
    const ox = cx * CW, oz = cz * CW, seed = this.seed;
    for (let z = 0; z < CW; z++) for (let x = 0; x < CW; x++) {
      const c = cols[x + z * 16], h = c.h;
      if (c.road || h + 2 >= WORLD_H) continue;
      const wx = ox + x, wz = oz + z, r = hash3(wx, 7, wz, seed), i = x + (z << 4) + ((h + 1) << 8);
      const surf = c.top, bio = c.biome;
      if (c.water > h) {
        if (bio === BI.swamp && c.water === h + 1 && r < 0.12) d[x + (z << 4) + ((c.water + 1) << 8)] = B.lily_pad;
        continue;
      }
      if (d[i] !== 0) continue;
      if (surf === B.grass || surf === B.moss_block || surf === B.deep_moss || surf === B.violet_turf || surf === B.glowmoss_block) {
        const meadow = bio === BI.meadow, flowers = meadow ? 0.12 : bio === BI.plains ? 0.03 : 0.012;
        if (bio === BI.gloamwood || bio === BI.veilwood || bio === BI.elderwood) { if (r < 0.03) d[i] = B.glowcap; else if (r < 0.2) d[i] = B.fern; continue; }
        if (r < 0.16 + (meadow ? 0.2 : 0)) d[i] = (bio === BI.rainforest || bio === BI.dark_forest || bio === BI.pine_taiga) && r < 0.08 ? B.fern : B.tall_grass;
        else if (r < 0.16 + (meadow ? 0.2 : 0) + flowers) { const k = (r * 1e4 | 0) % 4; d[i] = [B.red_flower, B.yellow_flower, B.bluebell, B.meadow_daisy][k]; }
        else if (bio === BI.plains && r > 0.9985) d[i] = B.pumpkin;
      } else if (surf === B.leaf_litter) { if (r < 0.1) d[i] = B.fern; else if (r < 0.115) d[i] = B.brown_mushroom; }
      else if (surf === B.spore_turf) { if (r < 0.06) d[i] = r < 0.03 ? B.red_mushroom : B.brown_mushroom; }
      else if (surf === B.sand && bio === BI.desert) {
        if (r < 0.004) { const ch = 1 + ((r * 1000) | 0) % 3; for (let k = 1; k <= ch; k++) d[x + (z << 4) + ((h + k) << 8)] = B.cactus; }
        else if (r < 0.009) d[i] = B.dead_bush;
      } else if (surf === B.red_sand && r < 0.01) d[i] = B.dead_bush;
      else if ((surf === B.sand || surf === B.gravel || surf === B.mud) && c.river < 2.2 && r < 0.04 && h <= SEA + 2) for (let k = 1; k <= 3; k++) d[x + (z << 4) + ((h + k) << 8)] = B.reeds;
    }
  }
  _trees(d, cx, cz) {
    const ox = cx * CW, oz = cz * CW, P = 7, seed = this.seed;
    // jittered candidate grid (3x3 cells) so trees never sit on a visible lattice
    const g0x = Math.floor((ox - P) / 3), g1x = Math.floor((ox + CW + P) / 3), g0z = Math.floor((oz - P) / 3), g1z = Math.floor((oz + CW + P) / 3);
    for (let gz = g0z; gz <= g1z; gz++) for (let gx = g0x; gx <= g1x; gx++) {
      const wx = gx * 3 + ((hash3(gx, 11, gz, seed) * 3) | 0), wz = gz * 3 + ((hash3(gx, 12, gz, seed) * 3) | 0);
      if (wx < ox - P || wx >= ox + CW + P || wz < oz - P || wz >= oz + CW + P) continue;
      const c = this.col(wx, wz), bd = BIOMES[c.biome];
      if (!bd.dens || c.water >= 0 || c.road || c.settle > 0.05 || c.h + 34 >= WORLD_H) continue;
      // groves and clearings
      const dens = bd.dens * 9 * sstep(0.45, 0.15, c.sub) * (c.sub < -0.35 ? 1.5 : 1);
      const r = hash3(wx, 3, wz, seed + 5);
      if (r > dens) continue;
      const top = this.col(wx, wz);
      if (this._slope(wx, wz, top.h) > 2) continue;
      if (c.mtn > 0.3 && c.h > 220) continue;
      let kind = bd.tree;
      const v = hash3(wx, 9, wz, seed);
      if (kind === 'oak' && c.biome === BI.forest && v < 0.15) kind = 'birch';
      if (kind === 'pine' && c.h > 190 && v < 0.5) kind = 'pine';
      if (c.biome === BI.dark_forest && v < 0.02) kind = 'mushroom';
      if (c.biome === BI.rainforest && v < 0.45) kind = 'bush';
      this._tree(d, wx - ox, c.h + 1, wz - oz, kind, v, wx, wz);
    }
  }
  _tree(d, x, y, z, kind, r, wx, wz) {
    const seed = this.seed;
    const set = (bx, by, bz, b, force) => {
      if (bx < 0 || bz < 0 || bx >= CW || bz >= CW || by < 1 || by >= WORLD_H) return;
      const i = bx + (bz << 4) + (by << 8), o = d[i];
      if (force ? o !== B.bedrock : (o === 0 || o === B.tall_grass || o === B.fern)) d[i] = b;
    };
    const blobL = (cx0, cy0, cz0, rx, ry, leaf, holes = 0.15) => {
      for (let dy = -ry; dy <= ry; dy++) for (let dz = -rx; dz <= rx; dz++) for (let dx = -rx; dx <= rx; dx++) {
        const q = (dx * dx + dz * dz) / (rx * rx + 0.5) + (dy * dy) / (ry * ry + 0.5);
        if (q > 1) continue;
        if (q > 0.6 && hash3(wx + cx0 + dx, cy0 + dy, wz + cz0 + dz, seed + 3) < holes) continue;
        set(cx0 + dx, cy0 + dy, cz0 + dz, leaf);
      }
    };
    const trunk = (bx, bz, y0, n, log) => { for (let k = 0; k < n; k++) set(bx, y0 + k, bz, log, true); };
    const R = k => hash3(wx, 40 + k, wz, seed);
    switch (kind) {
      case 'oak': case 'swampoak': {
        const big = r < 0.18, h = (big ? 8 : 4) + Math.floor(R(0) * 3);
        trunk(x, z, y, h, B.oak_log);
        if (big) {
          for (let b = 0; b < 3; b++) { const a = R(b + 1) * 6.28, bx = Math.round(Math.cos(a) * 3), bz = Math.round(Math.sin(a) * 3), by = y + h - 3 + b;
            set(x + Math.sign(bx), by - 1, z + Math.sign(bz), B.oak_log, true); set(x + bx, by, z + bz, B.oak_log, true); blobL(x + bx, by + 1, z + bz, 2, 2, B.oak_leaves); }
          blobL(x, y + h, z, 3, 2, B.oak_leaves);
        } else blobL(x, y + h - 1, z, kind === 'swampoak' ? 3 : 2, 2, B.oak_leaves, 0.25);
        if (kind === 'swampoak') for (let k = 0; k < 6; k++) { const vx = x + Math.round((R(k + 8) - 0.5) * 7), vz = z + Math.round((R(k + 15) - 0.5) * 7); for (let v = 0; v < 3; v++) set(vx, y + h - 3 - v, vz, B.hanging_vines); }
        break;
      }
      case 'birch': { const h = 6 + Math.floor(R(0) * 4); trunk(x, z, y, h, B.birch_log); blobL(x, y + h - 1, z, 2, 2, B.birch_leaves, 0.3); set(x, y + h + 1, z, B.birch_leaves); break; }
      case 'pine': {
        const tall = r < 0.3, h = (tall ? 13 : 7) + Math.floor(R(0) * 5);
        trunk(x, z, y, h, B.pine_log);
        const start = tall ? Math.floor(h * 0.45) : 2;
        for (let k = start; k <= h + 1; k++) {
          const rad = Math.max(0, Math.round((h + 1 - k) / (tall ? 3.2 : 2.3))) - ((k + (r * 4 | 0)) % 2 ? 0 : 1);
          for (let dz = -rad; dz <= rad; dz++) for (let dx = -rad; dx <= rad; dx++) if (Math.abs(dx) + Math.abs(dz) <= rad + 0.5) set(x + dx, y + k, z + dz, B.pine_leaves);
        }
        set(x, y + h + 1, z, B.pine_leaves); set(x, y + h + 2, z, B.pine_leaves);
        break;
      }
      case 'duskwood': {
        const h = 6 + Math.floor(R(0) * 4);
        for (const [a, b] of [[0, 0], [1, 0], [0, 1], [1, 1]]) trunk(x + a, z + b, y, h, B.duskwood_log);
        blobL(x, y + h, z, 4, 2, B.duskwood_leaves, 0.1); blobL(x + 1, y + h + 1, z + 1, 3, 1, B.duskwood_leaves, 0.1);
        break;
      }
      case 'amberwood': {
        const h = 4 + Math.floor(R(0) * 3), dx = R(1) < 0.5 ? 1 : -1, dz = R(2) < 0.5 ? 1 : -1;
        let tx = x, tz = z;
        for (let k = 0; k < h; k++) { set(tx, y + k, tz, B.amberwood_log, true); if (k >= 2 && k % 2 === 0) { tx += dx; tz += dz * (R(3) < 0.5 ? 1 : 0); } }
        const ty = y + h;
        for (let dz2 = -3; dz2 <= 3; dz2++) for (let dx2 = -3; dx2 <= 3; dx2++) if (Math.abs(dx2) + Math.abs(dz2) <= 4) set(tx + dx2, ty, tz + dz2, B.amberwood_leaves);
        for (let dz2 = -1; dz2 <= 1; dz2++) for (let dx2 = -1; dx2 <= 1; dx2++) set(tx + dx2, ty + 1, tz + dz2, B.amberwood_leaves);
        break;
      }
      case 'canopy': {
        const h = 16 + Math.floor(R(0) * 12);
        for (const [a, b] of [[0, 0], [1, 0], [0, 1], [1, 1]]) trunk(x + a, z + b, y, h, B.canopy_log);
        blobL(x, y + h, z, 5, 2, B.canopy_leaves, 0.12);
        for (let b = 0; b < 2; b++) { const a = R(b + 4) * 6.28, bx = x + Math.round(Math.cos(a) * 4), bz = z + Math.round(Math.sin(a) * 4); blobL(bx, y + h - 6 - b * 3, bz, 3, 1, B.canopy_leaves); set(Math.round((x + bx) / 2), y + h - 7 - b * 3, Math.round((z + bz) / 2), B.canopy_log, true); }
        for (let k = 0; k < 10; k++) { const vx = x + Math.round((R(k + 8) - 0.5) * 10), vz = z + Math.round((R(k + 20) - 0.5) * 10), n = 2 + (R(k + 30) * 6 | 0); for (let v = 1; v <= n; v++) set(vx, y + h - 2 - v, vz, B.hanging_vines); }
        break;
      }
      case 'bush': { set(x, y, z, B.canopy_log, true); blobL(x, y + 1, z, 2, 1, B.canopy_leaves, 0.3); break; }
      case 'mushroom': {
        const h = 5 + Math.floor(R(0) * 4);
        trunk(x, z, y, h, B.cap_stem);
        for (let dz = -3; dz <= 3; dz++) for (let dx = -3; dx <= 3; dx++) { const q = dx * dx + dz * dz; if (q <= 10) set(x + dx, y + h, z + dz, B.cap_block); if (q > 6 && q <= 10) set(x + dx, y + h - 1, z + dz, B.cap_block); }
        break;
      }
      case 'gloam': {
        const h = 9 + Math.floor(R(0) * 8);
        trunk(x, z, y, h, B.gloam_log);
        for (let k = 0; k < 3; k++) blobL(x, y + h - k * 3, z, 3 - k * 0 + (k === 1 ? 1 : 0), 1, B.gloam_leaves, 0.35);
        for (let k = 0; k < 5; k++) { const vx = x + Math.round((R(k + 8) - 0.5) * 7), vz = z + Math.round((R(k + 20) - 0.5) * 7); for (let v = 1; v < 4; v++) set(vx, y + h - 3 - v, vz, B.hanging_vines); }
        break;
      }
      case 'elder': {
        // giants: 3x3 trunk, huge high crown
        const h = 24 + Math.floor(R(0) * 16);
        for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) if (a * b === 0 || h > 30) trunk(x + a, z + b, y, h - (a || b ? 4 : 0), B.elder_log);
        for (let b = 0; b < 4; b++) { const a = R(b + 2) * 6.28 + b * 1.5, bx = x + Math.round(Math.cos(a) * 5), bz = z + Math.round(Math.sin(a) * 5), by = y + h - 4 - b * 2;
          for (let s = 1; s <= 4; s++) set(x + Math.round(Math.cos(a) * s), by - 2 + (s >> 1), z + Math.round(Math.sin(a) * s), B.elder_log, true); blobL(bx, by + 1, bz, 4, 2, B.elder_leaves, 0.15); }
        blobL(x, y + h, z, 6, 3, B.elder_leaves, 0.12);
        break;
      }
      case 'veil': {
        const h = 7 + Math.floor(R(0) * 6);
        trunk(x, z, y, h, B.veil_log);
        blobL(x, y + h - 2, z, 3, 3, B.veil_leaves, 0.25); set(x, y + h + 1, z, B.veil_leaves);
        for (let k = 0; k < 6; k++) { const vx = x + Math.round((R(k + 8) - 0.5) * 6), vz = z + Math.round((R(k + 20) - 0.5) * 6); for (let v = 1; v < 3 + (k & 3); v++) set(vx, y + h - 4 - v, vz, B.veil_leaves); }
        break;
      }
    }
    set(x, y - 1, z, B.dirt, true);
  }

  // Legacy waystone query (main.js 'lore' case) -> chapter number; prefer loreAt().
  shrineAt(rx, rz) { return { x: rx * 160 + 80, z: rz * 160 + 80, y: 0, chapter: Math.abs((rx * 31 + rz * 17) | 0) }; }
  loreAt(x, y, z, dim = 0) { return _loreAt(x, y, z, dim); }
  lootAt(x, y, z, dim = 0) { return _lootAt(x, y, z, dim); }
  structureAt(dim, x, z) { return this.st.find(dim, x, z); }

  // ======================= ember realm (y 0..255) =======================
  genEmber(cx, cz) {
    const d = new Uint16Array(CW * CW * WORLD_H);
    const ox = cx * CW, oz = cz * CW, seed = this.seed, H = EMBER_H, ny = H / 4 + 1;
    const g = new Float32Array(25 * ny);
    for (let gz = 0; gz < 5; gz++) for (let gx = 0; gx < 5; gx++) for (let gy = 0; gy < ny; gy++) {
      const wx = ox + gx * 4, wz = oz + gz * 4, y = gy * 4;
      const n = this.e0.fbm3(wx / 80, y / 50, wz / 80, 3) + this.e1.n3(wx / 24, y / 20, wz / 24) * 0.18;
      const bias = (y < 30 ? (30 - y) / 30 * 0.9 : 0) + (y > 190 ? (y - 190) / 60 * 1.1 : 0) - (y > 50 && y < 150 ? 0.12 : 0);
      g[(gz * 5 + gx) * ny + gy] = n + bias;
    }
    for (let z = 0; z < CW; z++) for (let x = 0; x < CW; x++) {
      const wx = ox + x, wz = oz + z, ix = x >> 2, iz = z >> 2, fx = (x & 3) / 4, fz = (z & 3) / 4;
      const a0 = (iz * 5 + ix) * ny, a1 = (iz * 5 + ix + 1) * ny, b0 = ((iz + 1) * 5 + ix) * ny, b1 = ((iz + 1) * 5 + ix + 1) * ny;
      const ash = this.e2.n2(wx / 50, wz / 50) > 0.3, base = x + (z << 4);
      const cb = this._emb || (this._emb = new Float32Array(ny));
      const w00 = (1 - fx) * (1 - fz), w10 = fx * (1 - fz), w01 = (1 - fx) * fz, w11 = fx * fz;
      for (let gy = 0; gy < ny; gy++) cb[gy] = g[a0 + gy] * w00 + g[a1 + gy] * w10 + g[b0 + gy] * w01 + g[b1 + gy] * w11;
      for (let y = 0; y < H; y++) {
        const gy = y >> 2, v = cb[gy] + (cb[gy + 1] - cb[gy]) * ((y & 3) / 4);
        let b = 0;
        if (y === 0 || y === H - 1 || ((y < 4 || y > H - 5) && hash3(wx, y, wz, seed) < 0.5)) b = B.bedrock;
        else if (v > 0.14) {
          const hh = hash3(wx, y, wz, seed + 21);
          b = hh < 0.012 ? B.ember_quartz_ore : (y < 44 && y > 28 && hh < 0.07) ? B.magma_rock : B.cinderstone;
        } else if (y <= 31) b = B.lava;
        d[base + (y << 8)] = b;
      }
      for (let y = 1; y < H - 1; y++) {
        const i = base + (y << 8);
        if (d[i] === B.cinderstone && d[i + 256] === 0 && ash) d[i] = B.ashsoil;
        if (d[i] === 0 && d[i + 256] === B.cinderstone && y > 60 && hash3(wx, y, wz, seed + 3) < 0.02) for (let k = 0; k < 4 && d[base + ((y - k) << 8)] === 0; k++) d[base + ((y - k) << 8)] = B.sunshard;
        if (d[i] === 0 && d[i - 256] === B.ashsoil && hash3(wx, y, wz, seed + 4) < 0.04) d[i] = B.brown_mushroom;
      }
    }
    this.st.place(d, 1, cx, cz);
    return d;
  }

  // ======================= void isles =======================
  _isles(ox, oz, pad, x1 = ox + CW, z1 = oz + CW) {
    const out = [], S = 96, seed = this.seed;
    for (let gx = Math.floor((ox - pad) / S); gx <= Math.floor((x1 + pad) / S); gx++)
      for (let gz = Math.floor((oz - pad) / S); gz <= Math.floor((z1 + pad) / S); gz++) {
        if (Math.abs(gx) <= 1 && Math.abs(gz) <= 1) continue;
        if (hash3(gx, 0, gz, seed + 7) < 0.4) continue;
        const far = Math.hypot(gx, gz) > 3;
        out.push({ x: gx * S + 22 + hash3(gx, 1, gz, seed) * 52, z: gz * S + 22 + hash3(gx, 2, gz, seed) * 52,
          y: 40 + hash3(gx, 3, gz, seed) * (far ? 90 : 40), r: 10 + hash3(gx, 4, gz, seed) * (far ? 22 : 16), gx, gz });
      }
    out.push({ x: 0, z: 0, y: 64, r: 90, main: true });
    return out;
  }
  _voidTop(x, z) {
    const [n0, n1] = this.n;
    let best = -1;
    for (const is of this._isles(x - 8, z - 8, 48)) {
      const dist = Math.hypot(x - is.x, z - is.z) / is.r + n0.n2(x / 30, z / 30) * 0.18;
      if (dist < 1) best = Math.max(best, Math.round(is.y + n1.n2(x / 25, z / 25) * 3 * (1 - dist)));
    }
    return best;
  }
  voidIslesNear(x0, z0, x1, z1, pad = 40) { return this._isles(x0, z0, pad, x1, z1); }
  genVoid(cx, cz) {
    const d = new Uint16Array(CW * CW * WORLD_H);
    const [n0, n1] = this.n;
    const ox = cx * CW, oz = cz * CW;
    const isles = this._isles(ox, oz, 40);
    for (let z = 0; z < CW; z++) for (let x = 0; x < CW; x++) {
      const wx = ox + x, wz = oz + z, base = x + (z << 4);
      for (const is of isles) {
        const dist = Math.hypot(wx - is.x, wz - is.z) / is.r + n0.n2(wx / 30, wz / 30) * 0.18;
        if (dist >= 1) continue;
        const top = Math.round(is.y + n1.n2(wx / 25, wz / 25) * 3 * (1 - dist));
        const bot = Math.round(is.y - Math.sqrt(1 - dist) * is.r * 0.45 - 2);
        for (let y = Math.max(1, bot); y <= Math.min(WORLD_H - 2, top); y++) d[base + (y << 8)] = B.palestone;
      }
      // obsidian spires with void crystals around the main isle (boss arena, unchanged)
      for (let p = 0; p < 8; p++) {
        const a = p / 8 * Math.PI * 2, px = Math.round(Math.cos(a) * 42), pz = Math.round(Math.sin(a) * 42);
        const rr = 2 + (p % 3 === 0 ? 1 : 0), ph = 80 + (p * 37 % 5) * 5;
        if ((wx - px) ** 2 + (wz - pz) ** 2 <= rr * rr) {
          for (let y = 60; y <= ph; y++) d[base + (y << 8)] = B.obsidian;
          if (wx === px && wz === pz) d[base + ((ph + 1) << 8)] = B.void_crystal;
        }
      }
    }
    this.st.place(d, 2, cx, cz);
    return d;
  }

  spawnPoint(dim) {
    if (dim === 2) return [0.5, 66, 60.5];
    if (dim === 1) return [0.5, 60, 4.5];
    const w = this.st.waystone();
    if (w) return [w.x + 0.5, w.y + 1, w.z + 4.5];
    for (let r = 0; r < 4000; r += 16) for (let a = 0; a < 8; a++) {
      const x = Math.round(Math.cos(a / 8 * 6.283) * r), z = Math.round(Math.sin(a / 8 * 6.283) * r), c = this.col(x, z);
      if (c.water < 0 && c.h > SEA + 1) return [x + 0.5, c.h + 1, z + 0.5];
    }
    return [0.5, this.col(0, 0).h + 1, 0.5];
  }
}
