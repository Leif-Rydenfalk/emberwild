// Emberwild v3 world generation. Deterministic, runs in the worker (and on the main thread for queries).
// Overworld: continents and oceans from domain-warped continentalness, erosion and ridged peaks shaped by
// splines; long rivers from a river-noise network carved down to sea level and widening toward the sea;
// lakes (and ponds and high mountain lakes) with their own surface level; huge climate biomes (several km)
// with rare magical forests; spaghetti / cheese / noodle caves on a coarse interpolated grid, aquifers,
// lava at depth and duskstone below y 40. Everything that sets the surface is 2D so lodSample() is cheap.
// Structures (rare, biome-bound ruins of a story that already happened) live in structures.js.
import { Simplex, hash3, mulberry } from './noise.js';
import { BY_NAME as B, BLOCKS as BLOCK_DEFS } from './blocks.js';
import { layoutSublayer } from './structgen/town.js';
import { Structures, setActiveStructures, loreAt as _loreAt, lootAt as _lootAt, stateAt as _stateAt, chestStoryAt as _chestStoryAt, objectNear as _objectNear } from './structures.js';
import { TP } from './terrain/params.js';
import { stampChunk as loreRuinStamp } from './lore/ruinsite.js';   // lore ruins from the Rust chronicle (lazy: nothing computed until a chunk is near one)
import { placeFeatures, featuresNear, Canvas as FCanvas } from './terrain/features.js';
import * as COMPOSE from './terrain/compose/index.js';
import { placeNetworks, networksNear, growthAt } from './terrain/crystal.js';
import { carveSection, chambersNear, entrancesNear, caveBiomeAt, CAVE_PARAMS, exposeCopper, registerMouthProvider, veinAt } from './terrain/caves.js';
import { valleyPlan, valleyShape, valleyPass, valleyCaveMouths } from './terrain/compose/valley.js';
import { detailPass, roadsNear, waterfallsNear } from './terrain/compose/detail.js';
import { roadAt, roadClearPass, roadLore, profileOf } from './terrain/compose/roads.js';
import { roadRoute, roadNet } from './plan2d/routes.js';
import { WorldPlan, burgContract, envOf, LAYERS as PLAN_LAYERS } from './plan2d/index.js';
import { underSection, plansIn as under3dIn } from './plan3d/index.js';   // the underworld: sites, mazes, cities and their routes (plan3d)
import { deepSection, deepPass, DEEP_TOP_CY } from './deep/index.js';   // the Deep: below the bedrock floor of the world (y -1025), endless (src/deep)
import { importBlend, ditherBelow, nearestImported } from './plan2d/imported.js';
// Vegetation comes from flora.js (procedural species per biome); the built-in trees below are the fallback.
import * as flora from './flora.js';
// v9 biomes: the classic biome set, climate tables, shaping, surface rules and decoration (terrain/biomes.js)
import * as BG from './terrain/biomes.js';
import { genCore } from './terrain/gencore.js';   // Rust/WASM kernels (core/src/gen_*.rs): _baseRaw, the cave passes

export const CW = 16, WORLD_H = 384, CH = WORLD_H, SEA = 120, GEN_VERSION = 23;   // 23: lore ruins from the Rust chronicle at dynasty coordinates (src/lore/ruinsite.js) (2026-12-04); 22: architecture pass: house approaches, porches, balconies, villas, cellar stairs, furnished rooms, castle rooms (2026-12-03); 21: the rift trap's dread sigil in rare deadly evil castles (2026-12-03); 20: wet sand at the waterline (2026-11-30)
// GEN_VERSION 19 (2026-11-29, rendering owner: castles mismatch or miss pieces up close): chunks find each structure by its plan's true reach (structures.js reachOf / near(..., reach)), not its declared foot; small wayside castles had ~1,500 outer-wall and estate blocks never built
// GEN_VERSION 11 (Leif 2026-11-29: "bump, I don't care about the saves, wipe it and let me keep the inventory"): new structure siting / composition everywhere
// GEN_VERSION 13 (2026-11-29): tree log axes settle on the finished wood (flora/arbor.js settleAxes), no ring tiles along branches
// GEN_VERSION 14 (2026-11-29): magical architecture: pilgrim stairs (crag_stair), balustraded flagstone castle ramps, stone bridges and royal garden walks, gothic pointed-arch gatehouses with spikes and crowned finials
// GEN_VERSION 18 (Leif 2026-11-29 reports 214139/214211: "make it look like an actual tree ... why is every tree messed up"): flora/arbor.js wood as fixed cross-sections (no lumpy sphere sweeps), scaffold-limb broadleaf crowns with distinct leaf clumps, gnarled old / ember / dark-forest oaks, tall clawing dead trees, one leaf colour per tree
// GEN_VERSION 17 (2026-11-29): a gothic castle's wood (castle.js gothicSurrounds) is planned after its settlement ring and keeps off its places, lanes and wall (it had taken the stable's room); its graveyard is dense
// GEN_VERSION 16 (2026-11-29): the Deep (src/deep): bedrock floor of the world at y -1025, the endless evil civilization below it, crypt stairs down from rare surface places
// GEN_VERSION 15 (Leif 2026-11-29: "a lot of pine trees ... a lot deeper greens ... oak sharper and taller"): conifers lead most forests (flora/species.js profiles), taller narrower spires and broadleaves (flora/arbor.js), coherent crowns
export const EMBER_H = 256;
export const idx = (x, y, z) => x + (z << 4) + (y << 8);
export const DIMS = ['overworld', 'ember', 'void'];

// derivative-damped fbm ("erosion" fbm): octaves are muted where the larger shape is already steep,
// so slopes stay smooth and crests and gullies get the detail, like worn land
function erosionFbm(n, x, z, oct) {
  let s = 0, a = 1, f = 1, dx = 0, dz = 0, t = 0;
  for (let o = 0; o < oct; o++) {
    const e = 0.02, v = n.n2(x * f, z * f), vx = (n.n2(x * f + e, z * f) - v) / e, vz = (n.n2(x * f, z * f + e) - v) / e;
    dx += vx * a * 0.35; dz += vz * a * 0.35;
    s += a * v / (1 + dx * dx + dz * dz); t += a; a *= 0.5; f *= 2.03;
  }
  return s / t;
}
const sstep = (e0, e1, x) => { let t = (x - e0) / (e1 - e0); t = t < 0 ? 0 : t > 1 ? 1 : t; return t * t * (3 - 2 * t); };
const lerp = (a, b, t) => a + (b - a) * t;
function spline(p, x) {
  if (x <= p[0]) return p[1];
  for (let i = 2; i < p.length; i += 2) if (x <= p[i]) return p[i - 1] + (p[i + 1] - p[i - 1]) * (x - p[i - 2]) / (p[i] - p[i - 2]);
  return p[p.length - 1];
}
const LAKE_SIZES = [520, 160];   // lake cells (_compute), and the 8 shore probes of genOverworld (no array per column)
const NEAR8 = [[1, 0], [-1, 0], [0, 1], [0, -1], [2, 0], [-2, 0], [0, 2], [0, -2]];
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
  { name: 'gloamwood', col: [0.18, 0.34, 0.33], canopy: [0.14, 0.34, 0.34], dens: 0.10, tree: 'gloam', magic: true, air: { fog: [0.35, 0.55, 0.75], motes: [0.5, 1.0, 0.9] } },
  { name: 'elderwood', col: [0.22, 0.40, 0.18], canopy: [0.10, 0.34, 0.12], dens: 0.025, tree: 'elder', magic: true, air: { fog: [0.55, 0.65, 0.45], motes: [1.0, 0.9, 0.5] } },
  { name: 'veilwood', col: [0.32, 0.28, 0.36], canopy: [0.30, 0.24, 0.38], dens: 0.09, tree: 'veil', magic: true, air: { fog: [0.65, 0.50, 0.75], motes: [1.0, 0.7, 1.0] } },
  // v6: river woods, desert oases and the withered lands left by the war and the plague
  { name: 'riparian_forest', col: [0.34, 0.60, 0.22], canopy: [0.22, 0.52, 0.18], dens: 0.09, tree: 'oak' },
  { name: 'oasis', col: [0.40, 0.66, 0.26], canopy: [0.30, 0.58, 0.20], dens: 0.03, tree: 'canopy' },
  { name: 'ash_field', col: [0.36, 0.34, 0.33], dens: 0.004, tree: 'oak', withered: true, air: { fog: [0.45, 0.42, 0.40], motes: [0.6, 0.55, 0.5] } },
  { name: 'blighted_woods', col: [0.46, 0.44, 0.32], canopy: [0.40, 0.38, 0.28], dens: 0.05, tree: 'oak', withered: true, air: { fog: [0.55, 0.55, 0.42], motes: [0.7, 0.8, 0.4] } },
  // v8: the dark magical forest of the guarded valley (mist, faint glow)
  { name: 'shadow_vale', col: [0.20, 0.22, 0.24], canopy: [0.16, 0.14, 0.24], dens: 0.12, tree: 'duskwood', magic: true, air: { fog: [0.22, 0.2, 0.32], motes: [0.55, 0.5, 1.0], mist: true } },
];
BG.install(BIOMES);   // v9: appends the classic biome set
export const BI = {}; BIOMES.forEach((b, i) => { BI[b.name] = i; b.id = i; });

const BLOCK_COL = {};
function bc(name, r, g, b) { if (B[name] !== undefined) BLOCK_COL[B[name]] = [r, g, b]; }
bc('stone', .54, .56, .60); bc('sand', .93, .85, .55); bc('wet_sand', .62, .55, .42); bc('gravel', .52, .50, .48); bc('snow_block', .95, .97, 1); bc('snowy_grass', .92, .95, .98);
bc('sandstone', .90, .80, .52); bc('red_sand', .80, .46, .24); bc('fired_clay', .65, .42, .30); bc('rust_clay', .66, .30, .18); bc('cream_clay', .86, .76, .60);
bc('umber_clay', .42, .30, .22); bc('rose_clay', .76, .46, .42); bc('mud', .30, .25, .22); bc('clay', .64, .67, .75); bc('dirt', .55, .36, .21);
bc('packed_ice', .62, .78, .98); bc('ice', .66, .82, 1); bc('duskstone', .25, .25, .29); bc('spore_turf', .55, .45, .55); bc('glowmoss_block', .30, .70, .65);
bc('violet_turf', .52, .38, .60); bc('deep_moss', .22, .42, .18); bc('leaf_litter', .45, .34, .18); bc('moss_block', .30, .52, .20); bc('trodden_path', .56, .44, .28);
bc('cobblestone', .5, .5, .52); bc('mossy_cobblestone', .42, .52, .40);

const CLAY_BANDS = ['fired_clay', 'rust_clay', 'fired_clay', 'cream_clay', 'umber_clay', 'fired_clay', 'rose_clay', 'rust_clay', 'cream_clay', 'fired_clay', 'umber_clay', 'rose_clay'];

// plain data a region plan may carry across threads: primitives, arrays, plain objects, Map, Set, typed arrays
function plainData(v, seen = new Set()) {
  if (v === null || typeof v !== 'object') return typeof v !== 'function' && typeof v !== 'symbol';
  if (seen.has(v)) return true;
  seen.add(v);
  if (ArrayBuffer.isView(v)) return true;
  if (Array.isArray(v)) { for (let i = 0; i < v.length; i++) if (!plainData(v[i], seen)) return false; for (const k in v) if (!(k >>> 0 === +k && +k < v.length) && !plainData(v[k], seen)) return false; return true; }   // extra named props too (structured clone copies them)
  if (v instanceof Map) { for (const [k, x] of v) if (!plainData(k, seen) || !plainData(x, seen)) return false; return true; }
  if (v instanceof Set) { for (const x of v) if (!plainData(x, seen)) return false; return true; }
  const p = Object.getPrototypeOf(v);
  if (p !== Object.prototype && p !== null) return false;
  for (const k in v) if (!plainData(v[k], seen)) return false;
  return true;
}

export class WorldGen {
  constructor(seed) {
    this.seed = seed | 0;
    const S = k => new Simplex(this.seed + k * 7919);
    this.nw1 = S(1); this.nw2 = S(2); this.nw3 = S(3); this.nw4 = S(4);
    this.nC = S(5); this.nE = S(6); this.nW = S(7); this.nR = S(8); this.nH = S(9); this.nD = S(10);
    this.nPl = S(11); this.nT = S(12); this.nHm = S(13); this.nV = S(14); this.nMs = S(15); this.nRv = S(16);
    this.nRw = S(17); this.nRp = S(18); this.nLn = S(19); this.nRoad = S(20); this.nMi = S(21); this.nMg = S(22);
    this.nSub = S(23); this.nSw = S(24);
    this.nCw1 = S(60); this.nCw2 = S(61); this.nCan = S(62); this.nBl = S(63); this.nBk = S(64); this.nEc = S(65); this.nLm = S(66);
    this.c1 = S(30); this.c2 = S(31); this.c3 = S(32); this.c4 = S(33); this.c5 = S(34); this.c6 = S(35);
    this.e0 = S(40); this.e1 = S(41); this.e2 = S(42);
    this.n = [0, 1, 2, 3, 4, 5, 6, 7, 8].map(k => S(100 + k)); // legacy (void isles)
    this.cache = new Array(512 * 512);
    this.lakeCache = new Array(8192);
    this.biomes = BIOMES;
    this.st = new Structures(this);
    this.imp = null;                   // an imported world's 2D summary (setImported; src/plan2d/imported.js)
    this.plan = new WorldPlan(this);   // the 2D world plan (src/plan2d): lazy, the 3D side reads from it
    this.plan.sublayer?.('layout', (plan, b) => layoutSublayer(plan, b, burgContract, envOf));   // structgen's settlement layouts
    this.plan.burgContract = burgContract;   // structgen (town.js) reads the plan's castle placement through it
    setActiveStructures(this.st);
    this.flora = flora;
    this._cave = null;
    registerMouthProvider(this, () => valleyCaveMouths(this));
  }

  // ======================= overworld 2D terrain =======================
  // _base: everything up to rivers and biome shaping (used by structure site selection), no lakes/settlements.
  // Rust/WASM once loaded (src/terrain/gencore.js: the same numbers, bit for bit), else the JS below
  _baseRaw(x, z) { const R = genCore(this); return R !== null ? R.baseRaw(x, z) : this._baseRawJS(x, z); }
  _baseRawJS(x, z) {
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
    h += (TP.erosionHills ? erosionFbm(this.nH, wx / 300, wz / 300, 4) : this.nH.fbm2(wx / 300, wz / 300, 4)) * hAmp * 1.7 + this.nD.n2(x / 37, z / 37) * 1.3 * land;
    // a few lone landmark peaks, placed on thirds of big cells so they frame the land
    if (TP.landmarkPeaks && land > 0.5) h += this._landmark(x, z, mtn);
    h += (1 - land) * this.nD.fbm2(x / 140, z / 140, 2) * 7;
    // climate (huge biomes: several km), cooled by altitude
    // climate is sampled through a strong two-scale domain warp so biome borders bend, lobe and interlock,
    // plus a fine ragged jitter that interleaves patches along every border (ecotones)
    let qx = x, qz = z;
    if (TP.warpClimate) {
      qx += this.nCw1.fbm2(x / 2200, z / 2200, 3) * 700 + this.nCw2.n2(x / 450, z / 450) * 140;
      qz += this.nCw2.fbm2(x / 2200 + 91, z / 2200 - 37, 3) * 700 + this.nCw1.n2(x / 450 - 13, z / 450) * 140;
    }
    const jit = TP.ecotones ? this.nEc.n2(x / 31, z / 31) * 0.035 + this.nEc.n2(x / 17 + 7, z / 17) * 0.012 : 0;
    const T = this.nT.fbm2(qx / 7600, qz / 7600, 3) * 1.35 + this.nD.n2(x / 70, z / 70) * 0.04 + jit;
    const Hm = this.nHm.fbm2(qx / 6400 + 311, qz / 6400 - 97, 3) * 1.5 + this.nD.n2(x / 70 + 50, z / 70) * 0.04 - jit;
    const V = this.nV.fbm2(qx / 2600, qz / 2600, 2) * 1.7 + jit * 2;
    // plateaus (terraced uplands)
    const pl = sstep(0.28, 0.48, this.nPl.fbm2(wx / 1600, wz / 1600, 2) * 1.6) * land * (1 - mtn) * sstep(0.08, 0.4, C);
    if (pl > 0) {
      const hp = h + 30 * pl, st = 15, q = hp / st, f0 = Math.floor(q), fr = q - f0;
      h = lerp(h, (f0 + sstep(0.3, 0.7, fr)) * st, pl);
    }
    // badlands mesas
    const bw = BG.hotMask(T) * sstep(0.15, 0.3, V) * land;   // v9: the classic hot band (biomes.js)
    if (bw > 0) {
      const m = sstep(0.0, 0.25, this.nMs.fbm2(wx / 260, wz / 260, 3)) * 42;
      const hp = h + m, st = 7, q = hp / st, f0 = Math.floor(q), fr = q - f0;
      h = lerp(h, (f0 + sstep(0.2, 0.5, fr)) * st, bw);
    }
    // desert dunes
    const dw = BG.hotMask(T) * (1 - sstep(0.15, 0.3, V)) * land;
    if (dw > 0) h += dw * Math.pow(Math.abs(this.nMs.n2(wx / 90, wz / 140)), 0.7) * 9;
    // swamps flatten to the water line
    const sw = BG.swampMask(T, Hm, E, C) * (1 - mtn) * land;   // v9: flat humid lowland (classic erosion 6)
    if (sw > 0) h = lerp(h, SEA + 0.6 + this.nSw.fbm2(x / 34, z / 34, 2) * 2.4, sw * sstep(SEA + 40, SEA + 6, h));
    // mushroom isles: rare islands far out in deep ocean
    let isle = 0;
    if (C < -0.45) {
      isle = sstep(0.62, 0.8, this.nMi.fbm2(x / 900, z / 900, 3) * 1.6) * sstep(-0.45, -0.6, C);
      if (isle > 0) h = lerp(h, Math.max(h, SEA + 2 + this.nH.fbm2(x / 90, z / 90, 3) * 14), isle);
    }
    // canyons with stepped (layered) walls through dry uplands, mesas and plateaus
    let canyon = 99;
    const cz0 = Math.max(bw, dw * 0.8, pl) * land;
    if (TP.canyons && cz0 > 0.15) {
      const cxw = x + this.nCan.n2(x / 300, z / 300) * 60, czw = z + this.nCan.n2(x / 300 + 40, z / 300) * 60;
      canyon = Math.abs(this.nCan.fbm2(cxw / 1700, czw / 1700, 3)) / 0.011;
      if (canyon < 3.2) {
        const D = 26 + 30 * cz0, f = canyon < 1 ? 1 : 1 - sstep(1, 3.2, canyon);
        const steps = 4, q = f * steps, fs = (Math.floor(q) + sstep(0.75, 1, q - Math.floor(q))) / steps;   // sharp risers, flat ledges
        h = Math.max(SEA + 3, h - D * fs);
      }
    }
    // v9 biome shaping: windswept hills, jagged peaks, eroded hoodoos, ocean trenches and ravines (biomes.js)
    h = BG.shape(this, x, z, wx, wz, h, C, E, T, Hm, V, mtn, rid, land, bw, pl);
    const ws = this._bgWs;
    // fjords: cold mountain coasts get rivers cut deep below the sea between steep walls
    const fj = TP.fjords ? sstep(-0.2, -0.5, T) * sstep(0.15, 0.45, mtn) * sstep(0.4, 0.12, C) : 0;
    // rivers: long zero-lines of a warped noise network, carved to sea level, wider toward the sea
    const rxw = x + this.nRw.fbm2(x / 700, z / 700, 2) * 110, rzw = z + this.nRw.fbm2(x / 700 + 77, z / 700 - 31, 2) * 110;
    const rv = Math.abs(this.nRv.fbm2(rxw / 2600, rzw / 2600, 4));
    const pres = sstep(-0.7, -0.3, this.nRp.fbm2(x / 3500, z / 3500, 2) * 1.6);
    const width = 0.0085 * (1 + 2.6 * sstep(0.3, -0.1, C) + 1.5 * fj) * Math.max(pres, fj) * (1 - 0.65 * sstep(0.4, 0.9, mtn) * (1 - fj)) * (1 - 0.6 * bw);
    let rt = 99;
    if (width > 0.0005) {
      // natural water (Leif: "river sides ... voxel-perfect"): the width breathes along the course (narrows and pools),
      // the banks are ragged at three scales, and their steepness varies (gentle beaches, steep cut banks)
      const nb = this.nEc, NW = TP.naturalWater && rv / width < 7, wv = !NW ? 1 : 0.45 +   /* only within reach of a channel */ 1.2 * (0.5 + 0.5 * nb.n2(x / 160 + 311, z / 160 - 77)) * (0.8 + 0.4 * (0.5 + 0.5 * nb.n2(x / 55, z / 55 + 711)));
      rt = rv / (width * wv);
      if (NW && rt < 4) rt += (nb.n2(x / 27 + 101, z / 27) * 0.45 + nb.n2(x / 11, z / 11 + 57) * 0.22 + nb.n2(x / 5 + 13, z / 5) * 0.1) * sstep(0.2, 1, rt);
      const k = lerp(lerp(8, 2.6, Math.min(1, mtn * 1.4 + pl * 0.6 + bw * 0.8)), 1.7, fj) * (NW ? 0.55 + 0.9 * (0.5 + 0.5 * nb.n2(x / 70 - 31, z / 70)) : 1);
      if (rt < k) {
        let target;
        if (rt < 1) {
          target = SEA - 1.2 - (2 + 5 * sstep(0.2, -0.1, C) + 16 * fj) * (1 - rt * rt) + (NW ? this.nEc.n2(x / 9, z / 9 + 211) * 0.8 : 0);   // an uneven bed
          // sandbars and islands where the channel is wide: a bed that rises to just under, or just over, the water
          const isl = this.nEc.n2(x / 31 - 401, z / 31) * 0.65 + this.nEc.n2(x / 13, z / 13 - 401) * 0.35;
          if (NW && !fj && rt > 0.2 && wv > 1 && isl > 0.42) target = Math.max(target, SEA - 1.6 + (isl - 0.42) * 9);
        }
        else target = lerp(SEA + 0.5, h, Math.pow(sstep(1, k, rt), 0.85));
        if (target < h) h = target;
      }
    }
    return { h, C, E, T, Hm, V, mtn, land, rt, bw, dw, sw, isle, pl, canyon, fj, ws };
  }

  // the base terrain plus composed landscapes (the guarded valley) shaping it
  _base(x, z) {
    const b = this._baseRaw(x, z);
    if (TP.valley) {
      const v = valleyShape(this, x, z, b.h);
      if (v) { b.h = v.h; b.vzone = v.zone; b.vu = v.u; b.vwater = v.water; if (v.zone === 'river') b.rt = 0.5; else if (v.w > 0.5 && b.rt < 12) b.rt = 99; if (v.w > 0.5) { b.mtn = Math.min(b.mtn, 0.2); b.bw = 0; b.dw = 0; b.sw = 0; b.pl = 0; } }
    }
    return b;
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
    let nearLake = false;
    for (let si = 0; si < 2; si++) {
      const size = LAKE_SIZES[si];
      const L = this._lake(Math.floor(x / size), Math.floor(z / size), size);
      if (!L) continue;
      // natural lake shores: the outline is warped (coves and points) and ragged at three scales, never a circle
      const n = this.nLn, NW = TP.naturalWater, qx = NW ? x + n.n2(x / 70, z / 70 + 41) * L.r * 0.3 : x, qz = NW ? z + n.n2(x / 70 - 41, z / 70) * L.r * 0.3 : z;
      const d = Math.hypot(qx - L.x, qz - L.z) / L.r + n.n2(x / 33, z / 33) * 0.16 + (NW ? n.n2(x / 12 + 9, z / 12) * 0.07 + n.n2(x / 5, z / 5 + 9) * 0.035 : 0);
      if (d < 2.2) nearLake = true;
      // shelves that step down (no perfect bowl): the depth comes in noisy terraces, shallow along the shore
      if (d < 1 && !NW) { h = Math.min(h, L.lvl - 1 - L.depth * (1 - d * d)); if (h < L.lvl) { water = L.lvl; lake = 1; } }
      else if (d < 1) { const f = 1 - d * d, sh = Math.floor(f * 4 + n.n2(x / 19, z / 19 - 7) * 0.7 + 0.35) / 4; h = Math.min(h, L.lvl - 1 - L.depth * Math.max(0, Math.min(1, sh)) + n.n2(x / 7, z / 7) * 0.5); if (h < L.lvl) { water = L.lvl; lake = 1; } }
      else if (d < 1.4) h = Math.max(h, lerp(L.lvl + 1, h, sstep(1, 1.4, d)));
    }
    // sea stacks off the coast
    if (TP.seaStacks && b.C > -0.32 && b.C < 0.04 && h < SEA + 2) { const st = this._stack(x, z); if (st !== null) h = Math.max(h, st); }
    // the withered lands: war (ash and craters) and plague (blight), in large ragged regions
    let blight = 0, war = false;
    if (TP.withering) {
      blight = sstep(0.6, 0.74, this.nBl.fbm2(x / 5200, z / 5200, 3) * 1.7 + this.nEc.n2(x / 40, z / 40) * 0.05);
      if (blight > 0) {
        war = this.nBk.fbm2(x / 7000 + this.nCw1.n2(x / 900, z / 900) * 0.25, z / 7000, 2) + this.nEc.n2(x / 45, z / 45) * 0.06 > 0;
        if (war && b.land > 0.9 && water < 0) h += this._crater(x, z);
      }
    }
    // settlement ground is levelled (structures.js chooses the site from _base)
    const site = this.st.settlementNear(x, z);
    let settle = 0;
    if (site) {
      const d = Math.hypot(x - site.x, z - site.z);
      if (d < site.r + 18) { settle = sstep(site.r + 18, site.r, d); h = lerp(h, site.y, settle); }
    }
    if (b.vwater >= 0 && b.vwater !== undefined) { water = b.vwater; lake = 1; }
    // an imported world's edge: height and water level lerp toward the imported edge column (plan2d/imported.js)
    const ib = this.imp ? importBlend(this, x, z) : null;
    let keepDry = false;
    if (ib) {
      const hGen = h;
      h = lerp(h, ib.s.h + 0.5, ib.w);
      // water stays flat: each side keeps its own level, and where they differ the mid-band line holds them apart
      // (a sandbar between two seas, a bank round imported water, a shore where our sea meets imported land)
      // our water is what the generated land holds (sea, lake), not what the eased height happens to dip under: low
      // imported land (a classic valley below our sea level) eases down dry, with no bank
      const gw = water >= 0 ? water : Math.floor(hGen) < SEA ? SEA : -1, iw = ib.s.water > ib.s.h ? ib.s.water : -1, w = ib.w;
      if (iw >= 0 && gw >= 0) {
        if (iw !== gw && Math.abs(w - 0.5) < 0.05) { h = Math.max(h, Math.max(iw, gw) + 1); water = -1; keepDry = true; }
        else { water = w > 0.5 ? iw : gw; if (water !== gw) keepDry = true; }
      } else if (iw >= 0) {
        if (w > 0.5) { water = iw; keepDry = true; } else { water = -1; keepDry = true; if (w > 0.38) h = Math.max(h, iw + 1); }
      } else if (gw >= 0) {
        // a dune shore holds our sea back from low imported land: its crest just above our water, falling away over ~14 blocks
        if (w > 0.5) { water = -1; keepDry = true; h = Math.max(h, gw + 1 - Math.max(0, w - 0.56) * 60); } else water = gw;
      } else keepDry = true;   // dry on both sides: dry, whatever the height
    }
    const hi = Math.floor(h);
    if (water < 0 && hi < SEA && !keepDry) water = SEA;
    // magic (rare regions)
    const magic = sstep(0.5, 0.72, this.nMg.fbm2(x / 9000 - 1234, z / 9000 + 777, 3) * 1.8);
    // biome
    const Te = b.T - Math.max(0, hi - 170) / 230;
    let bio = BG.classify(this, b, hi, water, lake, Te, magic);   // v9: classic climate tables (terrain/biomes.js)
    // interlocking: river woods carry forest through dry land, oases ring desert water, the withered lands
    if (TP.riparian && water < 0) {
      const reach = 5 + this.nEc.n2(x / 60, z / 60) * 2.5;
      if ((bio === BI.plains || bio === BI.meadow || bio === BI.savanna) && b.rt > 1.3 && b.rt < reach) bio = BI.riparian_forest;
      else if (bio === BI.desert && ((b.rt > 1.3 && b.rt < reach + 1) || nearLake)) bio = BI.oasis;
    }
    if (b.vzone === 'castle') bio = BI.shadow_vale;   // the dark castle stands in the dark land (structgen picks its dark palette)
    if (b.vzone && b.vzone !== 'out' && b.vzone !== 'castle' && b.vzone !== 'peak') {
      const V = valleyPlan(this);
      if (V && b.vu > V.forestFrom && b.vu < 1.02 && (b.vzone === 'floor' || b.vzone === 'terrace' || b.vzone === 'wall' || b.vzone === 'river')) bio = BI.shadow_vale;
      else if (V && b.vu <= V.forestFrom && (b.vzone === 'floor' || b.vzone === 'terrace' || b.vzone === 'river')) bio = BI.meadow;   // the cleared, once-farmed valley floor
      else if (bio === BI.ash_field || bio === BI.blighted_woods || [BI.desert, BI.badlands, BI.beach, BI.ocean, BI.deep_ocean, BI.river].includes(BG.PARENT[bio])) bio = BI.plains;
    }
    if (blight > 0.5 && water < 0 && !b.vzone && !(BG.PARENT[bio] <= 2 || BG.PARENT[bio] === BI.river || BG.PARENT[bio] === BI.snowy_peaks || bio === BI.stony_peaks || bio === BI.mushroom_isles)) bio = war ? BI.ash_field : BI.blighted_woods;
    if (ib && ib.s.biome != null && ditherBelow(this, x, z, ib.w)) bio = typeof ib.s.biome === 'number' ? ib.s.biome : (BI[ib.s.biome] ?? bio);
    // sub-biome variation: clearings and groves
    const sub = this.nSub.fbm2(x / 260, z / 260, 2);
    // ancient roads: a sparse network of long lines on gentle land
    let road = false;
    if (bio !== BI.river && water < 0 && b.mtn < 0.35 && hi > SEA + 1) {
      const rw = this.nRoad.fbm2(x / 3000 + this.nw3.n2(x / 400, z / 400) * 0.08, z / 3000, 2);
      road = Math.abs(rw) < 0.0011 && sstep(0.0, 0.3, this.nRp.n2(x / 5000, z / 5000)) > 0.5 && !settle;
    }
    return { x, z, h: hi, hf: h, water, lake, biome: bio, T: Te, Hm: b.Hm, C: b.C, mtn: b.mtn, river: b.rt, magic, sub, road, settle, bw: b.bw, rockN: b.pl, canyon: b.canyon, blight, war, vzone: b.vzone || null, imp: ib ? ib.w : 0, impTop: ib ? ib.s.top | 0 : 0, impBuilt: ib ? !!ib.s.built : false, slope: -1, top: 0, fv: null };
  }

  // ---- v6 2D landform helpers (cached per cell, deterministic) ----
  _cellCache(name, gx, gz, fn) {
    const m = this['_cc_' + name] || (this['_cc_' + name] = new Map());
    const k = gx * 131071 + gz;
    let v = m.get(k);
    if (v === undefined) { v = fn(); if (m.size > 30000) m.clear(); m.set(k, v); }
    return v;
  }
  // lone landmark peak: one per 6.4 km cell at most, on a third of the cell, ridged flanks
  _landmark(x, z, mtn) {
    const S = 6400, gx = Math.floor(x / S), gz = Math.floor(z / S), s = this.seed + 7001;
    const L = this._cellCache('lm', gx, gz, () => {
      if (hash3(gx, 1, gz, s) > 0.55) return null;
      const tx = hash3(gx, 2, gz, s) < 0.5 ? 1 / 3 : 2 / 3, tz = hash3(gx, 3, gz, s) < 0.5 ? 1 / 3 : 2 / 3;
      return { x: gx * S + tx * S + (hash3(gx, 4, gz, s) - 0.5) * 500, z: gz * S + tz * S + (hash3(gx, 5, gz, s) - 0.5) * 500, R: 520 + hash3(gx, 6, gz, s) * 420, A: 140 + hash3(gx, 7, gz, s) * 70 };
    });
    if (!L) return 0;
    const dx = x - L.x, dz = z - L.z, dd = Math.hypot(dx, dz) / L.R;
    if (dd >= 1) return 0;
    const ridge = 1 - Math.abs(this.nLm.n2(Math.atan2(dz, dx) * 2.2, dd * 3));
    return L.A * Math.pow(1 - dd, 2.1) * (0.7 + 0.3 * ridge * ridge) * (1 - 0.7 * mtn);
  }
  // sea stacks: 0-3 per 64-block cell on the shallow coastal shelf
  _stack(x, z) {
    const S = 64, gx = Math.floor(x / S), gz = Math.floor(z / S), s = this.seed + 7101;
    const list = this._cellCache('st', gx, gz, () => {
      const out = [];
      for (let k = 0; k < 3; k++) {
        if (hash3(gx, 10 + k, gz, s) > 0.45) continue;
        const cx = gx * S + 10 + hash3(gx, 20 + k, gz, s) * 44, cz = gz * S + 10 + hash3(gx, 30 + k, gz, s) * 44, b = this._base(cx, cz);
        if (b.C < -0.3 || b.C > 0.0 || b.h > SEA - 2 || b.h < SEA - 18) continue;
        out.push({ x: cx, z: cz, r: 2 + hash3(gx, 40 + k, gz, s) * 3.5, top: SEA + 6 + hash3(gx, 50 + k, gz, s) * 26 });
      }
      return out;
    });
    let best = null;
    for (const t of list) {
      const d = Math.hypot(x - t.x, z - t.z) + this.nEc.n2(x / 5, z / 5) * 0.9;
      if (d < t.r) { const v = t.top - Math.pow(d / t.r, 3) * 5 - Math.abs(this.nEc.n2(x / 3, z / 3)) * 2; best = Math.max(best ?? -1e9, v); }
      else if (d < t.r + 2) best = Math.max(best ?? -1e9, SEA - 3 + (t.r + 2 - d));
    }
    return best;
  }
  // scorched craters in war-torn ground: bowl with a raised rim
  _crater(x, z) {
    const S = 90, gx = Math.floor(x / S), gz = Math.floor(z / S), s = this.seed + 7201;
    const c = this._cellCache('cr', gx, gz, () => hash3(gx, 1, gz, s) < 0.55 ? { x: gx * S + 20 + hash3(gx, 2, gz, s) * 50, z: gz * S + 20 + hash3(gx, 3, gz, s) * 50, r: 5 + hash3(gx, 4, gz, s) * 12 } : null);
    if (!c) return 0;
    const d = (Math.hypot(x - c.x, z - c.z) + this.nEc.n2(x / 6, z / 6) * 1.2) / c.r;
    if (d < 1) return -c.r * 0.45 * (1 - d * d) + 1.5;
    if (d < 1.5) return 2 * (1 - sstep(1, 1.5, d));
    return 0;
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
    return { h: c.h, biome: BIOMES[c.biome].name, bid: c.biome, water: c.water, ocean: c.water === SEA && c.h < SEA && BG.PARENT[c.biome] <= 1, family: BIOMES[c.biome].family,
      climate: { temp: c.T, humid: c.Hm, magic: c.magic }, river: c.river < 1.2, lake: !!c.lake, road: c.road, settlement: c.settle > 0 };
  }

  // wet shore sand: the sand top in the band the water reaches - shallow beds (up to 2 under) and the beach lip at the
  // waterline, with a ragged upper edge (hash) so the line is never ruled
  _wetShore(c, wx, wz) {
    const h = c.h;
    if (c.water > h) return c.water - h <= 2;
    const lvl = c.water > 0 ? c.water : SEA;
    return h === lvl || (h === lvl + 1 && hash3(wx, 11, wz, this.seed) < 0.45);
  }
  // surface (top) block for a column given its slope
  _surface(c, slope) {
    const bs = BG.surface(this, c, slope);   // v9: the new biomes' surface rules and the ocean floors
    if (bs !== undefined) return bs;
    const bio = BG.PARENT[c.biome], h = c.h, under = c.water > h;
    if (under) {
      if ((bio === BI.river || c.lake) && !TP.naturalWater) return c.river < 1.6 && c.T > 0.25 ? B.sand : (c.lake && c.T < -0.2 ? B.gravel : hash3(c.x, 1, c.z, this.seed) < 0.3 ? B.clay : c.T > 0.1 ? B.sand : B.gravel);
      if (bio === BI.river || c.lake) {   // beds in patches: mud in the quiet, clay, sand, gravel bars (no clean bands)
        const p = this.nEc.n2(c.x / 8 + 517, c.z / 8) + (hash3(c.x, 1, c.z, this.seed) - 0.5) * 0.35;
        if (p < -0.45 && B.mud !== undefined) return B.mud;
        if (p < -0.15) return B.clay;
        if (p > 0.45) return B.gravel;
        return c.T > 0.1 ? B.sand : B.gravel;
      }
      if (bio === BI.deep_ocean) return h < SEA - 40 ? B.gravel : hash3(c.x >> 2, 2, c.z >> 2, this.seed) < 0.2 ? B.clay : B.gravel;
      if (bio === BI.swamp) return B.mud;
      return h > SEA - 14 ? (c.T > 0.38 ? B.sand : B.sand) : B.gravel;
    }
    if (c.road) return hash3(c.x, 5, c.z, this.seed) < 0.22 ? B.gravel : hash3(c.x, 6, c.z, this.seed) < 0.15 ? B.mossy_cobblestone : B.trodden_path;
    if (bio === BI.snowy_peaks) return slope > 4 ? B.stone : slope > 2 && hash3(c.x, 3, c.z, this.seed) < 0.4 ? B.packed_ice : B.snow_block;
    if (bio === BI.stony_peaks) return slope > 2 ? B.stone : hash3(c.x, 3, c.z, this.seed) < 0.3 ? B.gravel : B.stone;
    if (bio === BI.badlands) return slope > 1 ? this._clayBand(h) : B.red_sand;
    if (bio === BI.ash_field) { const r = hash3(c.x, 8, c.z, this.seed); return slope > 3 ? B.stone : r < 0.5 ? (B.scorched_earth ?? B.gravel) : r < 0.75 ? B.ashsoil : r < 0.9 ? B.gravel : B.coarse_dirt ?? B.dirt; }
    if (bio === BI.blighted_woods) { if (slope > 3) return B.stone; const r = hash3(c.x, 8, c.z, this.seed); return r < 0.62 ? (B.withered_grass ?? B.grass) : r < 0.85 ? (B.blighted_soil ?? B.dirt) : B.leaf_litter; }
    if (bio === BI.desert) return c.canyon < 3.2 && slope > 1 ? B.sandstone : B.sand;
    if (bio === BI.beach) return c.T < 0 ? B.gravel : B.sand;
    if (slope > 3 + (c.mtn > 0.3 ? 0 : 2)) return B.stone;
    if (slope > 2 && c.mtn > 0.3 && hash3(c.x, 3, c.z, this.seed) < 0.5) return B.gravel;
    if (!TP.naturalWater && c.river < 1.7 && h <= SEA + 2) return c.T > 0.2 ? B.sand : B.gravel;
    if (c.river < 1.9 && h <= SEA + 2) {   // banks: gravel bars, sand, coarse earth and mud, with grass breaking in
      const p = this.nEc.n2(c.x / 7, c.z / 7 + 99) + (hash3(c.x, 2, c.z, this.seed) - 0.5) * 0.4;
      if (p > 0.45) return B.gravel;
      if (p > 0.1) return c.T > 0.2 ? B.sand : (B.coarse_dirt ?? B.gravel);
      if (p < -0.45 && B.mud !== undefined) return B.mud;
    }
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
    const s = c.imp >= 0.5 && c.impTop ? c.impTop : this._surface(c, Math.round(slope));   // imported land shows its own surface
    let col = BLOCK_COL[s] || BIOMES[c.biome].col;
    if (s === B.grass) col = BIOMES[c.biome].col;
    const bd = BIOMES[c.biome];
    if (c.water <= c.h && bd.dens > 0.02 && s !== B.stone) {
      const tint = this.flora && this.flora.lodTint ? this.flora.lodTint(bd.magic ? 'magical_forest' : bd.name, x, z) : bd.canopy || bd.col;
      const cover = Math.min(1, bd.dens * 9) * sstep(0.45, 0.15, c.sub);
      col = [lerp(col[0], tint[0], cover), lerp(col[1], tint[1], cover), lerp(col[2], tint[2], cover)];
    }
    const out = { h: c.hf, r: col[0], g: col[1], b: col[2], water: c.water, biome: c.biome, top: s, c };   // top, c: the far forest's flora view of the texel (lodworker.js sampleSteps fv)
    if (c.water > c.h && BG.frozenWater(this, c)) out.ice = true;
    const lv = BLOCK_DEFS[s]?.light; if (lv) out.glow = lv;   // LOD: emissive ground (glow moss, magma) glows far off at night
    return out;
  }

  // ======================= generation =======================
  generateColumn(dim, cx, cz) {
    if (dim === 1) return this.genEmber(cx, cz);
    if (dim === 2) return this.genVoid(cx, cz);
    const d = this.genOverworld(cx, cz);
    if (TP.caves) {
      const surf = this._surfOf(cx, cz), base = d.slice();   // carve every section against the untouched base (same result as per-section requests)
      surf.col = base;
      const sp = this._spawnXZ();
      for (let cy = 0; cy * 16 <= surf.maxTop; cy++) { surf.colBase = cy << 12; carveSection(this, d, cy << 12, cx * 16, cy * 16, cz * 16, surf); exposeCopper(this, d, cy << 12, cx * 16, cy * 16, cz * 16, sp[0], sp[1]); }
      surf.col = null;
    }
    if (TP.underworld) for (let cy = 0; cy < WORLD_H >> 4; cy++) underSection(this, d, cy << 12, cx * 16, cy * 16, cz * 16);
    if (TP.deep) for (let cy = 0; cy < WORLD_H >> 4; cy++) deepPass(this, d, cy << 12, cx * 16, cy * 16, cz * 16);   // the crypt stairs down to the Deep
    return d;
  }
  // surface info of a chunk (terrain height, cave roof cap, wet, cold), from the base column pass
  _spawnXZ() { if (!this._spXZ) { const w = this.st.waystone(); this._spXZ = [w.x, w.z]; } return this._spXZ; }
  _surfOf(cx, cz) {
    const m = this._surfCache || (this._surfCache = new Map());
    let s = m.get(cx * 65536 + cz);
    if (!s) { this._column(0, cx, cz); s = m.get(cx * 65536 + cz); }
    return s;
  }
  generate(dim, cx, cz) { return this.generateColumn(dim, cx, cz); }

  genOverworld(cx, cz, into) {
    const d = into ? into.fill(0) : new Uint16Array(CW * CW * WORLD_H);
    const ox = cx * CW, oz = cz * CW, seed = this.seed;
    const cols = new Array(256);
    let maxTop = 0;
    for (let z = 0; z < CW; z++) for (let x = 0; x < CW; x++) {
      const c = this.col(ox + x, oz + z);
      cols[x + z * 16] = c;
      maxTop = Math.max(maxTop, c.h, c.water);
    }
    const DUSK = B.duskstone, STONE = B.stone, BED = B.bedrock;
    // solid layers below every column's soil are filled a whole layer at a time
    let minH = 1e9, bad = false, peaks = false;
    for (const c of cols) { minH = Math.min(minH, c.h); const pb = BG.PARENT[c.biome]; if (pb === BI.badlands) bad = true; if (pb === BI.stony_peaks || pb === BI.snowy_peaks) peaks = true; }
    let Lf = Math.min(minH - 14, bad ? SEA - 21 : 1e9);
    void BED; // no bedrock floor any more: the world continues downward (see _deepSection)
    for (let y = 0; y <= Lf; y++) {
      if (y < 35) d.fill(DUSK, y << 8, (y + 1) << 8);
      else if (y > 41) { d.fill(STONE, y << 8, (y + 1) << 8); if (peaks && B.hollow_stone !== undefined && y > 100) for (let i = 0; i < 256; i++) if (hash3(ox + (i & 15), y, oz + (i >> 4), seed + 31) < 0.015) d[i + (y << 8)] = B.hollow_stone; }
      else for (let i = 0; i < 256; i++) d[i + (y << 8)] = y < 35 + ((hash3(ox + (i & 15), y, oz + (i >> 4), seed + 9) * 6) | 0) ? DUSK : STONE;
    }
    const bands = this._bands || (this._bands = Uint16Array.from({ length: WORLD_H }, (_, y) => this._clayBand(y)));
    for (let z = 0; z < CW; z++) for (let x = 0; x < CW; x++) {
      const c = cols[x + z * 16], wx = ox + x, wz = oz + z, h = c.h;
      const slope = this._slope(wx, wz, h);
      c.slope = slope;
      let top = this._surface(c, slope);
      if (c.imp && c.impTop && ditherBelow(this, wx, wz, c.imp)) top = c.impTop;   // the imported edge's surface blends in
      if (TP.aspectSnow && c.water < 0 && top !== B.stone && top !== B.snow_block && h > 212 + c.T * 45) {
        const gz = this.col(wx, wz + 1).h - this.col(wx, wz - 1).h;   // rising toward +z = facing the cold
        if (gz >= 2 || h > 232 + c.T * 45) top = B.snow_block;
      }
      c.top = top;
      const bio = BG.PARENT[c.biome], under = c.water > h, peak = bio === BI.stony_peaks || bio === BI.snowy_peaks;
      let filler = B.dirt, fd = 3 + ((hash3(wx, 0, wz, seed) * 2) | 0);
      if (top === B.sand || top === B.red_sand) { filler = top; fd = bio === BI.desert ? 5 : 3; }
      else if (top === B.gravel || top === B.clay) { filler = top; fd = 2; }
      else if (top === B.stone || top === B.packed_ice) { filler = STONE; fd = 0; }
      else if (top === B.snow_block) { filler = slope > 1 ? STONE : B.snow_block; fd = 2; }
      else if (top === B.mud) { filler = B.mud; fd = 3; }
      else if (bio === BI.badlands) { filler = B.red_sand; fd = 1; }
      { const ff = BG.filler(c, top, slope); if (ff) { filler = ff[0]; fd = ff[1]; } }
      const base = x + (z << 4);
      for (let y = Math.max(0, Lf + 1); y <= h; y++) {
        const dep = h - y;
        let b;
        if (dep === 0) b = top;
        else if (dep <= fd) b = filler;
        else if (bio === BI.desert && dep <= fd + (c.canyon < 4 ? 40 : 6)) b = c.canyon < 4 && ((y >> 2) % 3 === 0) ? B.cream_clay : B.sandstone;
        else if ((bio === BI.beach || bio === BI.oasis) && filler === B.sand && dep <= fd + 4) b = B.sandstone;
        else if (bio === BI.badlands && dep <= fd + 4 && B.red_sandstone !== undefined && filler === B.red_sand) b = B.red_sandstone;   // red sandstone under red sand, clay bands in the cliffs
        else if (bio === BI.badlands && y > SEA - 20) b = bands[y];
        else b = y < 35 ? DUSK : y > 41 ? (peak && hash3(wx, y, wz, seed + 31) < 0.015 ? B.hollow_stone ?? STONE : STONE) : y < 35 + ((hash3(wx, y, wz, seed + 9) * 6) | 0) ? DUSK : STONE;
        d[base + (y << 8)] = b;
      }
      if (top === B.sand && B.wet_sand !== undefined && this._wetShore(c, wx, wz)) d[base + (h << 8)] = B.wet_sand;   // c.top stays sand
      // water
      if (under) {
        const frozen = BG.frozenWater(this, c);
        for (let y = h + 1; y <= c.water; y++) d[base + (y << 8)] = y === c.water && frozen ? B.ice : B.water;
      }
    }
    this._ores(d, cx, cz);
    // caves v7 (terrain/caves.js): one blended density field, section by section, same code as the deep
    // (caves are carved per section afterwards, only for the sections asked for: see _caveSection)
    if (TP.caves) {
      const surf = { h: new Int16Array(256), cap: new Int16Array(256), wet: new Uint8Array(256), cold: new Uint8Array(256), sea: new Uint8Array(256), maxTop };
      for (let i = 0; i < 256; i++) {
        const c = cols[i], wet = c.water > c.h;
        surf.h[i] = c.h; surf.wet[i] = wet ? 1 : 0; surf.cold[i] = c.T < -0.45 ? 1 : 0;
        let nearWet = wet;
        for (let q = 0; q < 8 && !nearWet; q++) { const n = this.col(c.x + NEAR8[q][0], c.z + NEAR8[q][1]); if (n.water > n.h) nearWet = true; }
        surf.wet[i] = nearWet ? 1 : 0;
        // underwater cave mouths (biomes.js): caves may break through the sea floor there, flooded to the sea
        if (wet && typeof BG.seaCaveMouth === 'function' && BG.seaCaveMouth(this, c.x, c.z)) surf.sea[i] = 1;
        surf.cap[i] = nearWet ? c.h - 7 : (c.settle > 0 || c.road) ? c.h - 6 : (c.slope >= 3 ? c.h : c.h - 5);
        if (c.imp) { surf.cap[i] -= Math.round(c.imp * 40); (surf.hard ||= new Uint8Array(256))[i] = 1; }   // no cave breaks out near an imported edge (a hard roof)   // hillside breaches only, never at a shore
      }
      // a mouth column on the chunk edge floods only if the column across the border is a mouth too (both
      // chunks apply the same rule, so sea-filled cells never face a neighbour chunk's dry cave)
      if (typeof BG.seaCaveMouth === 'function') for (let i = 0; i < 256; i++) {
        if (!surf.sea[i]) continue;
        const lx = i & 15, lz = i >> 4, x = ox + lx, z = oz + lz;
        for (const [a, b, e] of [[-1, 0, lx === 0], [1, 0, lx === 15], [0, -1, lz === 0], [0, 1, lz === 15]]) if (e) { const n = this.col(x + a, z + b); if (!(n.water > n.h && BG.seaCaveMouth(this, x + a, z + b))) { surf.sea[i] = 0; break; } }
      }
      const m = this._surfCache || (this._surfCache = new Map());
      m.set(cx * 65536 + cz, surf); if (m.size > 512) m.delete(m.keys().next().value);
    }
    // the Lumen Growth: rare crystal cave networks with marked entrances
    if (TP.crystal) placeNetworks(this, d, cx, cz, WORLD_H);
    // natural features (arches, spires, geodes, sinkholes, fallen giants, ...)
    if (TP.features) placeFeatures(this, d, cx, cz, WORLD_H);
    // composed scenes: their elements, then the transition belts that join them to the land
    if (TP.compose) this._composePass(d, cx, cz, cols);
    if (TP.valley) valleyPass(this, d, cx, cz, cols);
    const roadsDrawn = TP.details ? detailPass(this, d, cx, cz, cols) : null;
    // caves never open through a road or its verges: a closed roof 4 below the road (the sections carve later)
    if (roadsDrawn && TP.caves) { const sf = this._surfCache?.get(cx * 65536 + cz); if (sf) for (let k = 0; k < 256; k++) if (roadsDrawn.mask[k] || roadsDrawn.side[k]) { const y = Number.isNaN(roadsDrawn.surf[k]) ? cols[k].h : Math.min(cols[k].h, Math.floor(roadsDrawn.surf[k])); /* under a bridge: the ground its piers stand on */ sf.cap[k] = Math.min(sf.cap[k], y - 4); (sf.hard ||= new Uint8Array(256))[k] = 1; } }
    // vegetation
    if (!TP.vegetation) { /* debug renders */ } else if (this.flora && typeof this.flora.plantColumn === 'function') this._floraPass(d, cx, cz, cols);
    else { this._plants(d, cx, cz, cols); this._trees(d, cx, cz); }
    if (TP.vegetation) BG.decorate(this, d, cx, cz, cols);   // v9: ocean life, reefs, icebergs, spires, sunflowers, bamboo, snow cover
    if (roadsDrawn) roadClearPass(this, d, cx, cz, roadsDrawn);   // trees and plants off the roads, 3 blocks of headroom
    // structures
    this.st.place(d, 0, cx, cz);
    loreRuinStamp(this, d, cx, cz, WORLD_H, SEA);   // dynasty ruins at their lore coordinates (src/lore/ruinsite.js)
    return d;
  }

  // what flora sees of a column (also used for neighbours so trees crossing chunk borders agree)
  _floraView(c) {
    if (c.fv) return c.fv;
    const bd = BIOMES[c.biome], magic = bd.magic ? Math.max(0.9, c.magic) : Math.min(c.magic, 0.5);
    let blocked = c.road || c.settle > 0.05;   // no trees on roads or in settlements
    if (c.imp > 0.25 || (c.impBuilt && c.imp > 0.1)) blocked = true;
    if (TP.details) { const ra = roadAt(this, c.x, c.z); if (ra && (ra.zone === 'road' || ra.dd < ra.we + 2)) blocked = true; }   // the planned roads and their verges   // nor against an imported world's edge and builds
    if ((c.vzone === 'floor' || c.vzone === 'terrace' || c.vzone === 'river') && c.biome !== BI.shadow_vale) blocked = true;   // the valley's open fields
    let blight = c.blight || 0, compose = c.compose || null;
    if (TP.compose) {
      for (const e of this._chunkEls(c.x >> 4, c.z >> 4)) {
        const dd = COMPOSE.distTo(e, c.x, c.z);
        if (e.name === 'dead_grove' && dd < e.r + e.belt) blight = Math.max(blight, 1 - Math.max(0, dd - e.r) / e.belt);
        if ((e.renderer === 'structgen' || e.name === 'trail' || e.kind === 'story') && dd < e.r + 1) blocked = true;   // keep built and scarred ground clear
      }
    }
    // a castle's glacis stays clear of trees (structures.js clearDiscs, structgen/estate.js)
    let glacis = false; for (const [sx, sz, r] of this.st.clearDiscs(c.x >> 4, c.z >> 4)) if (Math.hypot(c.x - sx, c.z - sz) < r) { glacis = true; break; }
    if (!c.top) { c.slope = this._slope(c.x, c.z, c.h); c.top = this._surface(c, c.slope); }
    return (c.fv = { surfaceY: c.h, biome: bd.magic ? 'magical_forest' : bd.name, climate: { temp: c.T, humid: c.Hm, magic, sub: c.sub, blight, war: c.war }, compose,
      surfaceBlock: blocked ? B.trodden_path : c.top, water: c.water, noTrees: blocked || glacis });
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
    // one context object per chunk, refilled per column (no per-column allocation)
    const ctx = { seed, dim: 0, wx: 0, wz: 0, lx: 0, lz: 0, surfaceY: 0, surfaceBlock: 0, biome: '', water: 0, sea: SEA,
      climate: null, compose: null, noTrees: false, slope: 0, set, get, rand: k => hash3(ctx.wx, k, ctx.wz, seed), sample, gen: this };
    for (let lz = 0; lz < CW; lz++) for (let lx = 0; lx < CW; lx++) {
      const c = cols[lx + lz * 16], v = this._floraView(c);
      ctx.wx = ox + lx; ctx.wz = oz + lz; ctx.lx = lx; ctx.lz = lz; ctx.surfaceY = c.h; ctx.surfaceBlock = v.surfaceBlock; ctx.biome = v.biome; ctx.water = c.water;
      ctx.climate = v.climate; ctx.compose = v.compose; ctx.noTrees = v.noTrees; ctx.slope = c.slope;
      flora.plantColumn(ctx);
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
    for (let y = 1; y <= ytop; y++) {
      const gy = y >> 2, fy = (y & 3) / 4, a = gy * NF, b2 = a + NF;
      if ((y & 3) === 0 || y === 1) {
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
    const r = mulberry((hash3(cx, 4401, cz, this.seed) * 4294967296) >>> 0);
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
    for (let k = 0; k < 14; k++) blob(tri(0, 250, 70), 6 + (r() * 7 | 0), B.iron_ore, B.dusk_iron_ore);   // bigger, classic-like veins (Leif): 14 x 6-12
    if (B.copper_ore !== undefined) for (let k = 0; k < 8; k++) blob(tri(20, 220, 110), 5 + (r() * 7 | 0), B.copper_ore, B.copper_ore);   // 14 -> 8 (too common)
    for (let k = 0; k < 6; k++) blob(200 + (r() * 140 | 0), 7 + (r() * 6 | 0), B.iron_ore, B.dusk_iron_ore);
    for (let k = 0; k < 5; k++) blob(tri(0, 80, 28), 3 + (r() * 5 | 0), B.gold_ore, B.dusk_gold_ore);
    const c0 = this.col(cx * 16 + 8, cz * 16 + 8);
    if (BG.PARENT[c0.biome] === BI.badlands) for (let k = 0; k < 10; k++) blob(SEA - 10 + (r() * 90 | 0), 4 + (r() * 5 | 0), B.gold_ore, B.dusk_gold_ore, this._clayBand(SEA));
    for (let k = 0; k < 4; k++) blob(tri(0, 60, 22), 3 + (r() * 5 | 0), B.azurite_ore, B.dusk_azurite_ore);
    for (let k = 0; k < 2; k++) blob(4 + (r() * 22 | 0), 2 + (r() * 3 | 0), B.skycrystal_ore, B.dusk_skycrystal_ore);
    for (let k = 0; k < 5; k++) { const g = r() < 0.5 ? B.gravel : B.dirt; blob(10 + (r() * 220 | 0), 14 + (r() * 14 | 0), g, r() < 0.5 ? B.cobbled_duskstone : g); }
  }

  // ---------- ore queries (structures: mines where the ore is) ----------
  // oreRichness(x, z, kind, { y0, y1, r }) -> { kind, richness, blocks, veins, typical, bestY, chunks }
  //   kind: 'coal' | 'iron' | 'copper' | 'gold' | 'azurite' | 'skycrystal'. Replays the chunk ore draws (_ores: the
  //   same random sequence, without placing a block) of the chunks within r chunks (default 1) and samples the vein
  //   ribbons (terrain/caves.js veinAt) on a 4-block lattice; counts only what lies under the ground (rock to replace),
  //   between y0 and y1 (default: from the surface down 160, a mine's reach). richness: 1 = what that ore usually
  //   comes to, 3 = a rich lode; bestY = the depth with the most of it. Deterministic, cheap (no chunk is generated).
  oreRichness(x, z, kind, o = {}) {
    const R = o.r ?? 1, cx0 = Math.floor(x / 16), cz0 = Math.floor(z / 16), byY = new Map();
    let blocks = 0, veins = 0, chunks = 0;
    for (let cx = cx0 - R; cx <= cx0 + R; cx++) for (let cz = cz0 - R; cz <= cz0 + R; cz++) {
      chunks++;
      const c = this.col(cx * 16 + 8, cz * 16 + 8), y1 = Math.min(o.y1 ?? c.h - 2, c.h - 2), y0 = o.y0 ?? c.h - 160;   // a mine's reach
      const r = mulberry((hash3(cx, 4401, cz, this.seed) * 4294967296) >>> 0);
      // the same draws as _ores, in the same order (positions are not needed, only where and how much)
      const blob = (y, n, k) => { r(); r(); for (let q = 0; q < n; q++) r(); if (k === kind && y <= y1 && y >= y0) { blocks += n; byY.set(y >> 3, (byY.get(y >> 3) || 0) + n); } };
      const tri = (a, b, peak) => { const u = r(), f = (peak - a) / (b - a); return Math.round(u < f ? a + Math.sqrt(u * (b - a) * (peak - a)) : b - Math.sqrt((1 - u) * (b - a) * (b - peak))); };
      for (let k = 0; k < 26; k++) blob(tri(20, 330, 170), 6 + (r() * 9 | 0), 'coal');
      for (let k = 0; k < 14; k++) blob(tri(0, 250, 70), 6 + (r() * 7 | 0), 'iron');
      if (B.copper_ore !== undefined) for (let k = 0; k < 8; k++) blob(tri(20, 220, 110), 5 + (r() * 7 | 0), 'copper');
      for (let k = 0; k < 6; k++) blob(200 + (r() * 140 | 0), 7 + (r() * 6 | 0), 'iron');
      for (let k = 0; k < 5; k++) blob(tri(0, 80, 28), 3 + (r() * 5 | 0), 'gold');
      if (BG.PARENT[c.biome] === BI.badlands) for (let k = 0; k < 10; k++) blob(SEA - 10 + (r() * 90 | 0), 4 + (r() * 5 | 0), 'gold');
      for (let k = 0; k < 4; k++) blob(tri(0, 60, 22), 3 + (r() * 5 | 0), 'azurite');
      for (let k = 0; k < 2; k++) blob(4 + (r() * 22 | 0), 2 + (r() * 3 | 0), 'skycrystal');
      // vein ribbons (copper ~7%, deep iron): of a ribbon's rock is ore
      if (kind === 'copper' || kind === 'iron') for (let lx = 2; lx < 16; lx += 4) for (let lz = 2; lz < 16; lz += 4) {
        const yTop = Math.min(y1, kind === 'copper' ? SEA + 39 : -1), yBot = Math.max(y0, kind === 'copper' ? 1 : -400);
        for (let y = yBot; y <= yTop; y += 4) if (veinAt(this, cx * 16 + lx, y, cz * 16 + lz) === kind) { const v = 64 * 0.07; veins += v; byY.set(y >> 3, (byY.get(y >> 3) || 0) + v); }
      }
    }
    let bestY = null, bv = 0; for (const [k, v] of byY) if (v > bv) { bv = v; bestY = k * 8 + 4; }
    const found = blocks + veins;
    if (o.raw) return found;
    // 1 = what this ore usually comes to (the median of a fixed sample of the world, same reach), 3 = a rich lode
    const base = this._oreBase || (this._oreBase = {}), key = kind + (o.y0 !== undefined || o.y1 !== undefined ? ':' + o.y0 + ':' + o.y1 : '');
    if (base[key] === undefined) { const v = []; for (let i = 0; i < 24; i++) v.push(this.oreRichness(Math.cos(i * 2.4) * (3000 + i * 400), Math.sin(i * 2.4) * (3000 + i * 400), kind, { ...o, raw: true })); v.sort((a, b) => a - b); base[key] = Math.max(1, v[12]); }
    return { kind, richness: +(found / base[key]).toFixed(2), blocks, veins: Math.round(veins), typical: Math.round(base[key]), bestY, chunks };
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
  loreAt(x, y, z, dim = 0) { if (dim === 0 && TP.details) { const t = roadLore(this, x, y, z); if (t) return t; } return _loreAt(x, y, z, dim); }
  lootAt(x, y, z, dim = 0) { return _lootAt(x, y, z, dim); }
  chestStoryAt(x, y, z, dim = 0) { return _chestStoryAt(x, y, z, dim); }
  objectNear(x, y, z, dim = 0) { return _objectNear(x, y, z, dim); }   // a statue or well with a story (src/magic/objectlore.js)   // a chest's place and story (src/magic/chestlore.js)
  stateAt(x, y, z, dim = 0) { return _stateAt(x, y, z, dim); }   // pre-set block-entity state (teaching scenes: a cold kiln with ore)
  structureAt(dim, x, z) { return this.st.find(dim, x, z); }
  // the same, or undefined while the spot is cold and the sites worker is warming it (structures.js findSoft): for the
  // per-tick lookups round the player (folk, villagers, relics, raiders, the evil of a place) that can ask again later
  structureAtSoft(dim, x, z) { return this.st.findSoft ? this.st.findSoft(dim, x, z) : this.st.find(dim, x, z); }
  biomeAt(dim, x, z) { return BG.biomeAt(this, dim, x, z); }          // biome name in any realm
  biomeAirAt(dim, x, z) { return BG.airAt(this, dim, x, z); }        // { biome, sky, fog, water } classic colours
  // ---- composition hooks (see src/terrain/compose/index.js) ----
  sceneAt(x, z) { return COMPOSE.sceneAt(this, x, z); }
  sceneElementsIn(x0, z0, x1, z1, pad = 0) { return COMPOSE.elementsIn(this, x0, z0, x1, z1, pad); }
  transitionAt(x, z) { return COMPOSE.transitionAt(this, x, z); }
  crystalNetworksIn(x0, z0, x1, z1) { return networksNear(this, x0, z0, x1, z1); }
  growthAt(x, y, z) { return growthAt(this, x, y, z); }
  // caves v7 queries: planned chambers / colossal caverns near a point, and surface entrances near a point
  chamberNear(x, y, z, r = 160) { return chambersNear(this, x, y, z, r); }
  valley() { return valleyPlan(this); }
  roadsNear(x0, z0, x1, z1) { return roadsNear(this, x0, z0, x1, z1); }
  // the atlas at a point: province, state, culture (naming, building style, colours), faith, ruling power, history, legends
  atlas(x, z) { return this.plan.atlas(x, z); }
  planAt(x, z) { return this.plan.at(x, z); }
  // Plan ahead on idle time (worker): road tiles (512, start 256) and scene regions (2048, start 1024) around (x, z),
  // nearest first, until budgetMs is spent; returns true while there is more to plan within radius tiles. Planning is
  // the slow part of a first visit (a road tile ~0.3-0.5 s, a scene region ~0.3 s); done ahead, chunk requests only
  // read finished plans. Deterministic: the same plans whenever they are made.
  prewarm(x, z, budgetMs = 20, radius = 2, sceneR = 1) {
    const t0 = performance.now(), todo = [];
    const tx = Math.floor((x - 256) / 512), tz = Math.floor((z - 256) / 512);
    for (let i = -radius; i <= radius; i++) for (let j = -radius; j <= radius; j++) todo.push([i * i + j * j, 'routes', tx + i, tz + j]);
    const rx = Math.floor((x - 1024) / 2048), rz = Math.floor((z - 1024) / 2048);
    const sr = sceneR;   // 0 (the look-ahead point, World.prewarmTick): only the scene region it falls in
    for (let i = -sr; i <= sr; i++) for (let j = -sr; j <= sr; j++) todo.push([(i * i + j * j) * 16 + 1, 'scene', rx + i, rz + j]);
    todo.sort((a, b) => a[0] - b[0]);
    for (const [, kind, a, b] of todo) {
      if (performance.now() - t0 > budgetMs) return true;
      if (kind === 'routes') { const m = this.plan.tiles.get('routes'); if (m && m.has(a * 65537 + b)) continue; this.plan.tile('routes', a, b); }
      else { const m = this._scenePlans; if (m && m.has(a * 65537 + b)) continue; COMPOSE.planRegion(this, a, b); }
    }
    return false;
  }
  // ---- region plans: one worker plans a region, the others take its plan instead of planning it again ----
  // EXPERIMENTAL, not wired (nothing calls it yet). Proven inert: plans accepted from another process give the
  // live generator's blocks (2620 sections, 3 seeds, 0 differ). Not ready to ship as is: a region plan is ~12 MB
  // structured-cloned and takes ~5 s (plan3d over the full depth and roadNet dominate), and on seed 42 accepting
  // 3 regions made the next generation slower (cache churn). Trim plan3d / u3d.* and measure before wiring.
  // A region is one road tile: 512 blocks on the grid that starts at 256 (the road net's own tiles), key 'rx,rz'.
  //   planKey(x, z)    -> ['rx,rz', ...] the region of (x, z), and the neighbours within 64 blocks (their plans
  //                       reach over the edge: road pads, site footprints)
  //   needsPlan(x, z)  -> those of planKey(x, z) not planned or accepted here yet
  //   planRegion(key)  -> plan: { v: 1, seed, key, maps: { name: [[k, v], ...] } }, structured-clone-able (plain
  //                       objects, arrays, Map, Set, typed arrays only). Planning the region (its road tiles and road
  //                       net, pois, burgs, atlas and lake tiles, structure sites, scene plans, town layouts, the
  //                       valley) runs with every regional cache recording what it read and built; the plan is those
  //                       entries, so it holds whatever the region's columns would otherwise plan themselves:
  //                         tiles:<layer>  plan2d tiles (routes, pois, burgs, atlas, water, trunk, valley, imported)
  //                         sub            plan2d sub-layers (structgen town layouts per burg)
  //                         roadNets       routes.js road graph per tile (roads with profiles, nodes)
  //                         scenes         compose scene plans per 2048 region
  //                         sites, clr     structures.js sites per cell, cleared discs per chunk
  //                         u3d.*          plan3d nodes, plans, tops, edges
  //                         cv.*, net, feat, springs, cc.*   cave cells, crystal networks, features, springs, landmarks
  //                       entries that are not plain data (class instances, functions) stay out: they are re-made.
  //   acceptPlan(plan) -> installs the entries not already here (never overwrites: everything is a pure function of
  //                       (seed, position), so a local copy is the same), and marks the region planned
  // Accepting a plan never changes a block: generation is order-free, so a planned entry equals the one made here.
  planKey(x, z) {
    const tx = Math.floor((x - 256) / 512), tz = Math.floor((z - 256) / 512), fx = x - 256 - tx * 512, fz = z - 256 - tz * 512, out = [tx + ',' + tz];
    const ex = fx < 64 ? -1 : fx >= 448 ? 1 : 0, ez = fz < 64 ? -1 : fz >= 448 ? 1 : 0;
    if (ex) out.push((tx + ex) + ',' + tz);
    if (ez) out.push(tx + ',' + (tz + ez));
    if (ex && ez) out.push((tx + ex) + ',' + (tz + ez));
    return out;
  }
  needsPlan(x, z) { const P = this._plannedRegions; return this.planKey(x, z).filter(k => !P || !P.has(k)); }
  _planMaps() {
    const g = this, out = [];
    for (const L of PLAN_LAYERS) { if (!g.plan.tiles.has(L.name)) g.plan.tiles.set(L.name, new Map()); out.push(['tiles:' + L.name, g.plan.tiles.get(L.name)]); }
    out.push(['sub', g.plan.subCache], ['sites', g.st.sites], ['clr', g.st._clr ||= new Map()]);
    const u = g._u3d ||= { nodes: new Map(), plans: new Map(), tops: new Map(), edges: new Map() };
    for (const k of ['nodes', 'plans', 'tops', 'edges']) out.push(['u3d.' + k, u[k]]);
    for (const [name, prop] of [['roadNets', '_roadNets'], ['scenes', '_scenePlans'], ['net', '_netCache'], ['feat', '_featCache'], ['springs', '_springs'],
      ['cc.lm', '_cc_lm'], ['cc.st', '_cc_st'], ['cc.cr', '_cc_cr'], ...['ch', 'wm', 'co', 'rv', 'sh', 'mo', 'ob', 'aq'].map(n => ['cv.' + n, '_cv_' + n])]) out.push([name, g[prop] ||= new Map()]);
    return out;
  }
  planRegion(key) {
    const [rx, rz] = String(key).split(',').map(Number), x0 = rx * 512 + 256, z0 = rz * 512 + 256, x1 = x0 + 511, z1 = z0 + 511;
    const maps = this._planMaps(), seen = maps.map(() => new Set());
    maps.forEach(([, m], i) => { const S = seen[i]; m.get = k => (S.add(k), Map.prototype.get.call(m, k)); m.has = k => (S.add(k), Map.prototype.has.call(m, k)); m.set = (k, v) => (S.add(k), Map.prototype.set.call(m, k, v)); });
    try {
      // in order of dependence; planStats: ms per step (the first step pays for what later ones share)
      const T = this.planStats ||= {}, step = (name, f) => { const t = performance.now(); try { f(); } catch (e) { /* planning never breaks a plan */ } T[name] = (T[name] || 0) + performance.now() - t; };
      step('burgs', () => { this.plan.query('burgs', x0, z0, x1, z1); this.plan.atlas(x0 + 256, z0 + 256); });
      step('water', () => this.plan.query('water', x0, z0, x1, z1));
      step('valley', () => valleyPlan(this));
      step('sites', () => this.st.near(0, x0 - 24, z0 - 24, x1 + 24, z1 + 24));
      step('scenes', () => COMPOSE.scenesIn(this, x0, z0, x1, z1));
      step('pois', () => this.plan.query('pois', x0, z0, x1, z1));
      step('roads', () => { roadNet(this, rx, rz); this.plan.query('routes', x0, z0, x1, z1); });
      step('plan3d', () => under3dIn(this, x0, -1024, z0, x1, WORLD_H, z1));   // underworld nodes and links (their emitters are re-made)
      step('layouts', () => { for (const b of this.plan.query('burgs', x0, z0, x1, z1)) this.plan.sub('layout', b); });
    } finally { for (const [, m] of maps) { delete m.get; delete m.has; delete m.set; } }
    const out = {};
    maps.forEach(([name, m], i) => {
      const ents = [];
      for (const k of seen[i]) if (Map.prototype.has.call(m, k)) { const v = Map.prototype.get.call(m, k); if (plainData(v)) { try { ents.push([k, structuredClone(v)]); } catch { /* not clonable after all: re-made where needed */ } } }   // a snapshot: lazy fields added later (a site's .plan) stay out
      if (ents.length) out[name] = ents;
    });
    (this._plannedRegions ||= new Set()).add(key);
    return { v: 1, seed: this.seed, key, maps: out };
  }
  acceptPlan(plan) {
    if (!plan || plan.v !== 1 || plan.seed !== this.seed) return false;
    const byName = new Map(this._planMaps());
    for (const name in plan.maps) {
      const m = byName.get(name); if (!m) continue;
      const tiles = name.startsWith('tiles:');
      for (const [k, v] of plan.maps[name]) if (!m.has(k)) { m.set(k, v); if (tiles) for (const e of v) this.plan.byId.set(e.id, e); }
    }
    (this._plannedRegions ||= new Set()).add(plan.key);
    return true;
  }
  // the way along the planned, graded roads between two points (caravans, travellers): { pts: [[x, y, z]...], len, roads }
  roadRoute(ax, az, bx, bz) { return roadRoute(this, ax, az, bx, bz, profileOf); }
  // an imported world (src/plan2d/imported.js has the contract): its 2D summary, set before generating
  setImported(src) {
    this.imp = src || null;
    if (this.cache) this.cache.fill(undefined);
    for (const m of [this._cols, this._surfCache, this._topCache, this._roadNets]) m?.clear();
    this.plan = new WorldPlan(this);
  }
  // blocks from (x, z) to the nearest imported column (0 inside; Infinity when none within the blend band)
  importDist(x, z) { const n = this.imp ? nearestImported(this.imp, x, z) : null; return n ? n.d : Infinity; }
  waterfallsNear(x0, z0, x1, z1) { return waterfallsNear(this, x0, z0, x1, z1); }
  caveEntrancesNear(x, z, r = 400) { return entrancesNear(this, x, z, r); }
  _chunkEls(cx, cz) {
    const m = this._celCache || (this._celCache = new Map()), k = cx * 65536 + cz;
    let v = m.get(k);
    if (!v) { v = COMPOSE.elementsIn(this, cx * 16, cz * 16, cx * 16 + 15, cz * 16 + 15); if (m.size > 4000) m.clear(); m.set(k, v); }
    return v;
  }
  _composePass(d, cx, cz, cols) {
    const ox = cx * 16, oz = cz * 16, els = this._chunkEls(cx, cz);
    if (!els.length) return;
    const cv = new FCanvas(d, ox, oz, WORLD_H);
    for (const e of els) {
      const R = COMPOSE.RENDERERS[e.renderer];
      if (!R) continue;
      const sc = COMPOSE.sceneAt(this, e.x, e.z);
      try { R.build(cv, e, sc, this); } catch (err) { /* never break a chunk */ }
    }
    const NAT = new Set([B.grass, B.dirt, B.sand, B.red_sand, B.snowy_grass, B.leaf_litter, B.withered_grass, B.blighted_soil, B.scorched_earth, B.ashsoil, B.gravel, B.moss_block, B.deep_moss, B.violet_turf, B.mud, B.coarse_dirt].filter(v => v !== undefined));
    for (let lz = 0; lz < 16; lz++) for (let lx = 0; lx < 16; lx++) {
      const c = cols[lx + lz * 16];
      if (c.water >= 0 || c.road) continue;
      const t = COMPOSE.transitionAt(this, ox + lx, oz + lz, els);
      if (!t) continue;
      c.compose = { kind: t.kind, weight: t.weight };
      const hsh = hash3(ox + lx, 71, oz + lz, this.seed);
      if (hsh > t.weight) continue;
      const pickName = t.mix[Math.floor(hash3(ox + lx, 72, oz + lz, this.seed) * t.mix.length)];
      if (!pickName) continue;
      const id = B[pickName === 'coarse' ? 'coarse_dirt' : pickName] ?? (pickName === 'coarse' ? B.dirt : undefined);
      const i = lx + (lz << 4) + (c.h << 8);
      if (id !== undefined && NAT.has(d[i])) { d[i] = id; c.fv = null; c.top = id; }
    }
  }
  // natural features whose footprint covers (x,z) (+pad): [{type, x, y, z, r, id}] - for flora and structgen
  naturalFeatureAt(x, z, pad = 0) { return featuresNear(this, x, z, x, z, pad).filter(f => Math.hypot(f.x - x, f.z - z) <= f.r + pad); }
  naturalFeaturesIn(x0, z0, x1, z1) { return featuresNear(this, x0, z0, x1, z1); }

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
    const SOOT = B.soot_stone, SOOT2 = B.polished_soot_stone ?? B.soot_stone, BAS = B.smooth_basalt, BASP = B.polished_basalt ?? B.smooth_basalt;
    for (let z = 0; z < CW; z++) for (let x = 0; x < CW; x++) {
      const wx = ox + x, wz = oz + z, ix = x >> 2, iz = z >> 2, fx = (x & 3) / 4, fz = (z & 3) / 4;
      const a0 = (iz * 5 + ix) * ny, a1 = (iz * 5 + ix + 1) * ny, b0 = ((iz + 1) * 5 + ix) * ny, b1 = ((iz + 1) * 5 + ix + 1) * ny;
      const ash = this.e2.n2(wx / 50, wz / 50) > 0.3, base = x + (z << 4), wartPatch = this.e2.n2(wx / 13 + 77, wz / 13) > 0.45;
      // blackstone country and basalt deltas over the lava sea
      const soot = SOOT !== undefined && this.e2.n2(wx / 140 + 31, wz / 140) + this.e2.n2(wx / 23, wz / 23 + 9) * 0.15 > 0.18;
      const delta = BAS !== undefined && this.e1.n2(wx / 90 - 50, wz / 90) > 0.22;
      const dField = delta ? this.e1.n2(wx / 9, wz / 9 + 40) : -1;
      const pillar = delta && hash3(wx >> 1, 0, wz >> 1, seed + 90) < 0.07 ? 33 + Math.floor(hash3(wx >> 1, 1, wz >> 1, seed + 90) * 16) : -1;
      const cb = this._emb || (this._emb = new Float32Array(ny));
      const w00 = (1 - fx) * (1 - fz), w10 = fx * (1 - fz), w01 = (1 - fx) * fz, w11 = fx * fz;
      for (let gy = 0; gy < ny; gy++) cb[gy] = g[a0 + gy] * w00 + g[a1 + gy] * w10 + g[b0 + gy] * w01 + g[b1 + gy] * w11;
      for (let y = 0; y < H; y++) {
        const gy = y >> 2, v = cb[gy] + (cb[gy + 1] - cb[gy]) * ((y & 3) / 4);
        let b = 0;
        if (y === 0 || y === H - 1 || ((y < 4 || y > H - 5) && hash3(wx, y, wz, seed) < 0.5)) b = B.bedrock;
        else if (v > 0.14) {
          const hh = hash3(wx, y, wz, seed + 21);
          b = hh < 0.012 ? B.ember_quartz_ore : (y < 44 && y > 28 && hh < 0.07) ? B.magma_rock : soot ? (hh < 0.2 ? SOOT2 : SOOT) : B.cinderstone;
        } else if (y <= 31) b = B.lava;
        if (delta && y >= 26 && y <= 31 && b === B.lava && dField > 0.1) b = y >= 30 && hash3(wx, y, wz, seed + 91) < 0.25 ? B.magma_rock : BAS;   // basalt crust floating on the lava
        if (pillar > 0 && y >= 20 && y <= pillar && (b === 0 || b === B.lava)) b = y === pillar ? BAS : BASP;              // basalt columns
        d[base + (y << 8)] = b;
      }
      for (let y = 1; y < H - 1; y++) {
        const i = base + (y << 8);
        if (d[i] === B.cinderstone && d[i + 256] === 0 && ash) d[i] = B.ashsoil;
        if (d[i] === 0 && d[i + 256] === B.cinderstone && y > 60 && hash3(wx, y, wz, seed + 3) < 0.02) for (let k = 0; k < 4 && d[base + ((y - k) << 8)] === 0; k++) d[base + ((y - k) << 8)] = B.sunshard;
        if (d[i] === 0 && d[i - 256] === B.ashsoil) {
          const hw = hash3(wx, y, wz, seed + 4);
          if (B.ember_wart_3 !== undefined && wartPatch && hw < 0.35) d[i] = B['ember_wart_' + (hw < 0.2 ? 3 : (hw * 20 | 0) % 3)];
          else if (hw < 0.04) d[i] = B.brown_mushroom;
        }
      }
    }
    // buried slag: small hard veins in cinderstone below the lava sea (y 8..26)
    if (B.buried_slag !== undefined) {
      const r = mulberry((hash3(cx, 4402, cz, seed) * 4294967296) >>> 0);
      for (let k = 0; k < 3; k++) {
        if (r() > 0.6) continue;
        let x = (r() * 16) | 0, y = 8 + ((r() * 19) | 0), z = (r() * 16) | 0;
        for (let n = 2 + ((r() * 3) | 0); n > 0; n--) {
          if (x >= 0 && x < 16 && z >= 0 && z < 16) { const i = x + (z << 4) + (y << 8); if (d[i] === B.cinderstone) d[i] = B.buried_slag; }
          const m = (r() * 6) | 0; if (m === 0) x++; else if (m === 1) x--; else if (m === 2) z++; else if (m === 3) z--; else if (m === 4) y++; else y--;
        }
      }
    }
    BG.decorateEmber(this, d, cx, cz, H);   // v9: Emberwood, Glimmerwood, Ash Vale, Basalt Scar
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
    BG.decorateVoid(this, d, cx, cz);   // v9: pale stalks on the outer isles' highlands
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

// =====================================================================================================
// Sections: 16^3 cubes keyed (dim, cx, cy, cz) with unbounded y.
//   y < 0          endless strata below the duskstone (new stone families every ~320 blocks, rarer and
//                  richer ores, ever larger hollow cave biomes: crystal caverns, magma seas, fungal depths,
//                  flooded abyss, ancient bones), generated per section from 3D noise only.
//   0 <= y < 384   the surface band: sliced from a cached generateColumn (2D data, trees, structures).
//   384 <= y < 600 open sky.  600 <= y < 984: rare sky archipelagos with their own flora.  Above: nothing.
// Ember (0..255) and Void (0..383) stay finite slabs and answer any cy.
// Returns null (all air) | { uniform: id } | Uint16Array(4096) with index x + z*16 + y*256.
// =====================================================================================================
export const SKY_Y0 = 600, SKY_H = 384;
const STRATA = ['duskstone', 'gloomrock', 'umbral_stone', 'abyssal_basalt', 'primeval_stone'];
const CAVE_BIOMES = ['plain', 'crystal', 'magma', 'fungal', 'flooded', 'bones'];
export const DEEP_BAND = 320;

Object.assign(WorldGen.prototype, {
  generateSection(dim, cx, cy, cz) {
    if (dim === 1) return cy < 0 ? { uniform: B.bedrock } : cy >= EMBER_H >> 4 ? null : this._slice(1, cx, cy, cz);
    if (dim === 2) {
      if (cy < 0 || cy >= WORLD_H >> 4) return null;
      return this._slice(2, cx, cy, cz);
    }
    if (cy <= DEEP_TOP_CY && TP.deep) return this._finish(deepSection(this, cx, cy, cz));   // the bedrock floor of the world and the Deep below it
    if (cy < 0) return this._deepSection(cx, cy, cz);
    if (cy < WORLD_H >> 4) {
      if (cy * 16 > this._chunkTop(cx, cz) + 64) return null;
      return this._slice(0, cx, cy, cz);
    }
    if (cy * 16 >= SKY_Y0 && cy * 16 < SKY_Y0 + SKY_H) return this._skySection(cx, cy, cz);
    return null;
  },
  // highest y that can hold blocks in this chunk column (2D only, cheap); includes trees/structures margin and sky isles
  sectionTop(dim, cx, cz) {
    if (dim === 1) return EMBER_H - 1;
    if (dim === 2) return WORLD_H - 1;
    let t = Math.min(WORLD_H - 1, this._chunkTop(cx, cz) + 64);
    if (this._skyNearChunk(cx, cz)) {
      let st = SKY_Y0;
      for (let z = -8; z <= 24; z += 4) for (let x = -8; x <= 24; x += 4) { const c = this._skyCol(cx * 16 + x, cz * 16 + z); if (c) st = Math.max(st, c.top); }
      t = Math.max(t, Math.min(SKY_Y0 + SKY_H - 1, st + 48));
    }
    return t;
  },
  // lowest y with blocks: null = unbounded (the overworld goes down forever)
  sectionBottom(dim) { return dim === 0 ? null : 0; },
  // a good standing y in the Ember Realm at (x,z): floor with 2 air above, above the lava sea (y 31), else the bridge deck
  emberSafeY(x, z) {
    x = Math.floor(x); z = Math.floor(z);
    const cx = Math.floor(x / 16), cz = Math.floor(z / 16), d = this._column(1, cx, cz), lx = x - cx * 16, lz = z - cz * 16;
    const at = y => d[lx + (lz << 4) + (y << 8)];
    const solid = id => id !== 0 && id !== B.lava && id !== B.brown_mushroom && !(id >= (B.ember_wart_0 ?? -9) && id <= (B.ember_wart_3 ?? -9));
    let best = -1;
    for (let y = 33; y < EMBER_H - 8; y++) if (solid(at(y - 1)) && at(y) === 0 && at(y + 1) === 0) { if (best < 0 || Math.abs(y - 64) < Math.abs(best - 64)) best = y; if (y > 64) break; }
    return best > 0 ? best : 59;
  },
  // highest terrain or water in and around a chunk (2D only)
  _chunkTop(cx, cz) {
    const k = cx * 65536 + cz;
    this._topCache ||= new Map();
    let t = this._topCache.get(k);
    if (t !== undefined) return t;
    t = 0;
    for (let z = -8; z < 24; z += 4) for (let x = -8; x < 24; x += 4) { const c = this.col(cx * 16 + x, cz * 16 + z); t = Math.max(t, c.h, c.water); }
    for (let z = 0; z < 16; z += 15) for (let x = 0; x < 16; x += 15) t = Math.max(t, this.col(cx * 16 + x, cz * 16 + z).h);
    if (this._topCache.size > 20000) this._topCache.clear();
    this._topCache.set(k, t);
    return t;
  },
  // LRU of full columns (surface band / ember / void); sections are contiguous 4096-slices of them
  _column(dim, cx, cz) {
    this._cols ||= new Map();
    const k = dim + ':' + cx + ':' + cz;
    let d = this._cols.get(k);
    if (d) { this._cols.delete(k); this._cols.set(k, d); return d; }
    // overworld: base column, caves come per section. The array evicted last is reused (sections are copies)
    const spare = dim === 0 ? this._spareCol : null; this._spareCol = null;
    d = dim === 0 ? this.genOverworld(cx, cz, spare) : this.generateColumn(dim, cx, cz);
    this._cols.set(k, d);
    if (this._cols.size > 64) { const ok = this._cols.keys().next().value, od = this._cols.get(ok); this._cols.delete(ok); if (ok[0] === '0' && od.length === CW * CW * WORLD_H) this._spareCol = od; }
    return d;
  },
  _finish(a) {
    const v = a[0];
    for (let i = 1; i < 4096; i++) if (a[i] !== v) return a;
    return v === 0 ? null : { uniform: v };
  },
  _slice(dim, cx, cy, cz) {
    const d = this._column(dim, cx, cz);
    const sec = d.slice(cy << 12, (cy + 1) << 12);
    if (dim === 0 && TP.caves) { const surf = this._surfOf(cx, cz); if (cy * 16 <= surf.maxTop) { surf.col = d; surf.colBase = cy << 12; carveSection(this, sec, 0, cx * 16, cy * 16, cz * 16, surf); surf.col = null; const sp = this._spawnXZ(); exposeCopper(this, sec, 0, cx * 16, cy * 16, cz * 16, sp[0], sp[1]); } }
    if (dim === 0 && TP.underworld) underSection(this, sec, 0, cx * 16, cy * 16, cz * 16);
    if (dim === 0 && TP.deep) deepPass(this, sec, 0, cx * 16, cy * 16, cz * 16);
    return this._finish(sec);
  },

  // ---------------- the deep ----------------
  _deepNoise() {
    if (this._dn) return this._dn;
    const S = k => new Simplex(this.seed + 50000 + k * 104729);
    return (this._dn = { ch: S(1), ta: S(2), tb: S(3), b1: S(4), b2: S(5), st: S(6), lv: S(7) });
  },
  // cave biome from two very slow 3D fields (huge regions)
  _caveBiome(b1, b2, depth) {
    if (depth < 120) return 0;
    const a = b1 * 1.6, b = b2 * 1.6;
    if (Math.abs(a) < 0.18 && Math.abs(b) < 0.18) return 0;
    if (a > 0.25) return b > 0 ? 1 : 3;          // crystal / fungal
    if (a < -0.25) return b > 0 ? 2 : 4;          // magma / flooded
    return b > 0.3 ? 5 : 0;                        // bones
  },
  _deepSection(cx, cy, cz) {
    const N = this._deepNoise(), seed = this.seed, ox = cx * 16, oy = cy * 16, oz = cz * 16;
    const depthTop = -oy - 15;                     // shallowest depth (blocks below y 0) in this section
    const G = this._dgrid || (this._dgrid = new Float32Array(150 * 5));
    let anyCave = false;   // v7: caves come from terrain/caves.js
    const depthMid = -oy - 8, chT2 = (dm) => 0.5 - Math.min(0.17, dm / 6000), chT = chT2(depthMid);
    // strata: band index per column with a wavy boundary
    const band = this._bandBuf || (this._bandBuf = new Int16Array(256 * 16));
    let famMin = 99, famMax = -1;
    const famOf = (d) => { const k = Math.floor(d / DEEP_BAND); return k <= 0 ? 0 : ((k - 1) % 4) + 1; };
    const offs = this._offBuf || (this._offBuf = new Float32Array(256));
    for (let i = 0; i < 256; i++) offs[i] = N.st.n2((ox + (i & 15)) / 260, (oz + (i >> 4)) / 260) * 28 + 40;  // +40: duskstone runs ~40 below y 0
    for (let i = 0; i < 256; i++) {
      const f0 = famOf(depthTop + offs[i] - 40 + 0), f1 = famOf(depthTop + 15 + offs[i] - 40);
      famMin = Math.min(famMin, f0, f1); famMax = Math.max(famMax, f0, f1);
    }
    const rng = mulberry((hash3(cx, cy, cz, seed + 4403) * 4294967296) >>> 0);
    const ores = this._deepOrePlan(rng, depthMid);
    const fossils = this._fossilsNear(ox, oy, oz);
    anyCave = false;   // v7: caves come from terrain/caves.js (carveSection below)
    const d = new Uint16Array(4096);
    void band;
    // fill the strata (caves are carved afterwards by terrain/caves.js)
    const SID = STRATA.map(n => B[n]), HD = B.hollow_duskstone;
    for (let lz = 0; lz < 16; lz++) for (let lx = 0; lx < 16; lx++) {
      const off = offs[lx + lz * 16] - 40, base = lx + (lz << 4);
      for (let ly = 0; ly < 16; ly++) {
        const y = oy + ly, fam = famOf(-y + off);
        d[base + (ly << 8)] = fam === 0 && HD !== undefined && hash3(ox + lx, y, oz + lz, seed + 32) < 0.015 ? HD : SID[fam];
      }
    }
    void anyCave; void chT; void G;
    // ores (blobs inside the section, host = any stratum stone)
    const hosts = new Set(STRATA.map(n => B[n]));
    for (const o of ores) {
      let x = o.x, y = o.y, z = o.z;
      for (let k = 0; k < o.n; k++) {
        if (x >= 0 && x < 16 && y >= 0 && y < 16 && z >= 0 && z < 16) { const i = x + (z << 4) + (y << 8); if (hosts.has(d[i])) d[i] = (d[i] === B.duskstone && o.dusk) ? o.dusk : o.id; }
        const m = (rng() * 6) | 0;
        if (m === 0) x++; else if (m === 1) x--; else if (m === 2) z++; else if (m === 3) z--; else if (m === 4) y++; else y--;
      }
    }
    // ancient bones: fossil spines with ribs, embedded in rock or hanging in caverns
    for (const f of fossils) for (const [x, y, z] of f.vox) { const lx = x - ox, ly = y - oy, lz = z - oz; if (lx >= 0 && lx < 16 && ly >= 0 && ly < 16 && lz >= 0 && lz < 16) d[lx + (lz << 4) + (ly << 8)] = B.ancient_bone_block; }
    // decoration of cave floors / ceilings / walls by cave biome (stays inside the section)
    if (anyCave) {
      for (let ly = 0; ly < 16; ly++) for (let lz = 0; lz < 16; lz++) for (let lx = 0; lx < 16; lx++) {
        const i = lx + (lz << 4) + (ly << 8), v = d[i];
        if (!(v & 0x8000)) continue;
        const bio = v & 0x7fff;
        d[i] = 0;
        const below = ly > 0 ? d[i - 256] : -1, above = ly < 15 ? d[i + 256] : -1;
        const r = hash3(ox + lx, oy + ly, oz + lz, seed + 5151);
        const solidBelow = below > 0 && !(below & 0x8000) && hosts.has(below), solidAbove = above > 0 && !(above & 0x8000) && hosts.has(above);
        if (bio === 1) {
          if (solidBelow) { if (r < 0.3) d[i - 256] = B.cave_crystal; if (r < 0.07) d[i] = B.crystal_cluster; }
          else if (solidAbove && r < 0.1) d[i + 256] = B.cave_crystal;
        } else if (bio === 3) {
          if (solidBelow) {
            d[i - 256] = B.fungal_turf;
            if (r < 0.08) d[i] = B.glow_fungus;
            else if (r < 0.012 && ly <= 8 && lx > 1 && lx < 14 && lz > 1 && lz < 14) this._giantFungus(d, lx, ly, lz, r);
          }
        } else if (bio === 2 && solidBelow && r < 0.4) d[i - 256] = B.magma_rock;
        else if (bio === 5 && solidBelow && r < 0.05) d[i] = B.ancient_bone_block;
      }
      for (let i = 0; i < 4096; i++) if (d[i] & 0x8000) d[i] = 0;
    }
    if (TP.caves) carveSection(this, d, 0, ox, oy, oz, null);
    if (TP.underworld) underSection(this, d, 0, ox, oy, oz);
    if (TP.deep) deepPass(this, d, 0, ox, oy, oz);
    return this._finish(d);
  },
  _giantFungus(d, lx, ly, lz, r) {
    const h = 3 + Math.floor(r * 300) % 4;
    for (let k = 0; k < h && ly + k < 16; k++) { const i = lx + (lz << 4) + ((ly + k) << 8); if (d[i] === 0 || (d[i] & 0x8000)) d[i] = B.giant_fungus_stem; }
    const ty = ly + h;
    if (ty > 15) return;
    for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) if (Math.abs(a) + Math.abs(b) <= 3) { const i = lx + a + ((lz + b) << 4) + (ty << 8); if (d[i] === 0 || (d[i] & 0x8000)) d[i] = B.giant_fungus_cap; }
  },
  // ore blobs per section; richness grows slowly with depth
  _deepOrePlan(rng, depth) {
    const m = 1 + depth / 1500, out = [];
    const add = (p, id, dusk, n0, n1) => { let q = p; while (q > 0) { if (rng() < q) out.push({ id, dusk, x: (rng() * 16) | 0, y: (rng() * 16) | 0, z: (rng() * 16) | 0, n: n0 + ((rng() * (n1 - n0 + 1)) | 0) }); q -= 1; } };
    add(0.5 / m, B.deep_coal_ore, B.dusk_coal_ore, 5, 12);
    add(0.75, B.deep_iron_ore, B.dusk_iron_ore, 4, 9);
    if (B.copper_ore !== undefined && depth < 700) add(0.15, B.copper_ore, B.copper_ore, 4, 9);
    add(0.25 * m, B.deep_gold_ore, B.dusk_gold_ore, 3, 7);
    add(0.2 * m, B.deep_azurite_ore, B.dusk_azurite_ore, 3, 7);
    add(0.06 * m, B.deep_skycrystal_ore, B.dusk_skycrystal_ore, 2, 4);
    if (depth > 600) add(0.025 * (1 + depth / 2500), B.heartstone_ore, 0, 1, 3);
    return out;
  },
  // fossils live on a 48^3 grid in the 'bones' cave biome (and rarely anywhere deep)
  _fossilsNear(ox, oy, oz) {
    const out = [], S = 48, N = this._deepNoise();
    if (oy > -150) return out;
    this._fos ||= new Map();
    for (let gx = Math.floor((ox - 20) / S); gx <= Math.floor((ox + 35) / S); gx++) for (let gy = Math.floor((oy - 10) / S); gy <= Math.floor((oy + 25) / S); gy++) for (let gz = Math.floor((oz - 20) / S); gz <= Math.floor((oz + 35) / S); gz++) {
      const k = gx + ',' + gy + ',' + gz;
      let f = this._fos.get(k);
      if (f === undefined) {
        f = null;
        const cx = gx * S + 24, cy = gy * S + 24, cz = gz * S + 24;
        const bio = this._caveBiome(N.b1.n3(cx / 700, cy / 300, cz / 700), N.b2.n3(cx / 700, cy / 300, cz / 700), -cy);
        if (hash3(gx, gy, gz, this.seed + 808) < (bio === 5 ? 0.6 : 0.03)) {
          const vox = [], along = hash3(gx, gy, gz, this.seed + 809) < 0.5, L = 14 + Math.floor(hash3(gx, gy, gz, this.seed + 810) * 16), R = 3 + Math.floor(hash3(gx, gy, gz, this.seed + 811) * 3);
          for (let t = -L; t <= L; t++) {
            const sx = along ? cx + t : cx, sz = along ? cz : cz + t, sy = cy + Math.round(Math.sin(t / 7) * 2);
            vox.push([sx, sy, sz]);
            if (t % 3 === 0 && Math.abs(t) < L - 2) {
              const rr = Math.round(R * (1 - (t / L) ** 2) + 1);
              for (let a = 0; a <= 12; a++) { const ang = a / 12 * Math.PI, o = Math.round(Math.cos(ang) * rr), dy = -Math.round(Math.sin(ang) * rr); vox.push([along ? sx : sx + o, sy + dy, along ? sz + o : sz]); }
            }
          }
          const sk = along ? [cx + L + 2, cy, cz] : [cx, cy, cz + L + 2];
          for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) vox.push([sk[0] + (along ? 0 : a), sk[1] + b, sk[2] + (along ? a : 0)]);
          f = { vox };
        }
        if (this._fos.size > 5000) this._fos.clear();
        this._fos.set(k, f);
      }
      if (f) out.push(f);
    }
    return out;
  },

  // ---------------- sky archipelagos ----------------
  _skyMask(x, z) {
    this._skyN ||= { m: new Simplex(this.seed + 90001), b: new Simplex(this.seed + 90002), d: new Simplex(this.seed + 90003) };
    const N = this._skyN;
    return N.m.fbm2(x / 1100, z / 1100, 3) * 1.8 + N.d.n2(x / 90, z / 90) * 0.08;
  },
  _skyCol(x, z) {
    const m = this._skyMask(x, z) - 0.95;
    if (m <= 0) return null;
    const N = this._skyN, base = 700 + N.b.n2(x / 1800, z / 1800) * 70;
    const top = Math.round(base + Math.min(m, 0.25) * 30 + N.d.fbm2(x / 70, z / 70, 2) * 6 * Math.min(1, m * 6));
    const bot = Math.round(base - Math.sqrt(m) * 90 - N.d.n2(x / 25, z / 25) * 6);
    return top > bot ? { top, bot } : null;
  },
  _skySection(cx, cy, cz) {
    if (!this._skyNearChunk(cx, cz)) return null;   // quick reject: no island near this chunk
    this._cols ||= new Map();
    const key = 'sky:' + cx + ':' + cz;
    let d = this._cols.get(key);
    if (!d) { d = this._genSkyColumn(cx, cz); this._cols.set(key, d); if (this._cols.size > 64) this._cols.delete(this._cols.keys().next().value); }
    const s = (cy * 16 - SKY_Y0) >> 4;
    return this._finish(d.slice(s << 12, (s + 1) << 12));
  },
  _skyNearChunk(cx, cz) {
    this._skyNear ||= new Map();
    const k = cx * 65536 + cz;
    let near = this._skyNear.get(k);
    if (near === undefined) {
      near = false;
      for (let z = -8; z <= 24 && !near; z += 4) for (let x = -8; x <= 24 && !near; x += 4) if (this._skyMask(cx * 16 + x, cz * 16 + z) > 0.89) near = true;
      if (this._skyNear.size > 20000) this._skyNear.clear();
      this._skyNear.set(k, near);
    }
    return near;
  },
  _genSkyColumn(cx, cz) {
    const d = new Uint16Array(16 * 16 * SKY_H), ox = cx * 16, oz = cz * 16, seed = this.seed, cols = [];
    for (let lz = 0; lz < 16; lz++) for (let lx = 0; lx < 16; lx++) {
      const c = this._skyCol(ox + lx, oz + lz);
      cols.push(c);
      if (!c) continue;
      for (let y = c.bot; y <= c.top; y++) {
        const dep = c.top - y, b = dep === 0 ? B.grass : dep <= 2 ? B.dirt : hash3(ox + lx, y, oz + lz, seed) < 0.03 ? B.azurite_ore : B.cloudstone;
        d[lx + (lz << 4) + ((y - SKY_Y0) << 8)] = b;
      }
    }
    // flora with its own (magical meadow) character
    if (flora && typeof flora.plantColumn === 'function') {
      const set = (lx, y, lz, id, force) => { y -= SKY_Y0; if (lx < 0 || lz < 0 || lx > 15 || lz > 15 || y < 0 || y >= SKY_H || !id) return; const i = lx + (lz << 4) + (y << 8); if (force || d[i] === 0) d[i] = id; };
      const get = (lx, y, lz) => { y -= SKY_Y0; return (lx < 0 || lz < 0 || lx > 15 || lz > 15 || y < 0 || y >= SKY_H) ? -1 : d[lx + (lz << 4) + (y << 8)]; };
      const view = (c) => ({ surfaceY: c.top, biome: 'sky_meadow', climate: { temp: 0.2, humid: 0.3, magic: 0.85 }, surfaceBlock: B.grass, water: -1 });
      const sample = (wx, wz) => { const c = this._skyCol(wx, wz); return c ? view(c) : { surfaceY: -999, biome: 'sky_meadow', climate: { temp: 0, humid: 0, magic: 0 }, surfaceBlock: 0, water: -1, noTrees: true }; };
      for (let lz = 0; lz < 16; lz++) for (let lx = 0; lx < 16; lx++) {
        const c = cols[lx + lz * 16];
        if (!c) continue;
        const wx = ox + lx, wz = oz + lz, v = view(c);
        flora.plantColumn({ seed, dim: 0, wx, wz, lx, lz, surfaceY: c.top, surfaceBlock: B.grass, biome: v.biome, water: -1, sea: -1e9, climate: v.climate, set, get, rand: k => hash3(wx, k, wz, seed), sample, gen: this });
      }
    }
    return d;
  },
});
