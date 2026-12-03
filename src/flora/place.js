// Column planting, grid-free. Every world column is a potential tree / feature / patch centre; a
// candidate wins when its hash is low enough for the local density AND no stronger candidate lies
// within its spacing radius (hash-priority Poisson disc). Decisions depend only on world position +
// seed, so any column in any chunk or worker reproduces the same trees. Built tree models are cached
// per anchor; a column copies only its own slice.
import { BLOCKS, BY_NAME } from '../blocks.js';
import { hash3, seedFromString, mulberry } from '../noise.js';
import { PROFILES, biomeKind, speciesFor, familySize, orchardSpecies } from './species.js';
import { buildModel, compileModel, colKey, EXTENT, GEXTENT, UEXTENT, ageSpecies, featureModel, buildRoots, unorient, axisSwap } from './grow.js';
import { litterFor } from './litter.js';
import { FLOWERS, PLANTS } from './plants.js';
import { FAMILY, FAMILIES } from './materials.js';
import { FLORA_PAINTERS } from './paint.js';
import { compoundOf, CLUMPS, grassFor } from './compound.js';
import { TRANSITIONS, grassFactor, understoryFactor } from './transitions.js';

const SEA_DEFAULT = 120;
export const STATS = { anchors: 0, poolMiss: 0, customRoots: 0, poolVox: 0, under: 0 };
// pooled tree models, bounded by total voxel count (giants are ~3-5k voxels, saplings ~6)
const POOL = new Map(), POOL_VOX_MAX = 2500000, WET_PROBES = [[3, 0], [-3, 0], [0, 3], [0, -3]];
const oX = (x, z, rot, mir) => { if (mir) z = -z; return rot === 0 ? x : rot === 1 ? -z : rot === 2 ? -x : z; };
const oZ = (x, z, rot, mir) => { if (mir) z = -z; return rot === 0 ? z : rot === 1 ? x : rot === 2 ? -z : -x; };
const isLeafDef = d => !!d && (d.leaves || /_leaves(_\d+)?$/.test(d.name));   // flora + core leaves
const DMAX = 0.2, GMAX = 0.022, UMAX = 0.3, FMAX = 0.016, PMAX = 0.011;   // candidate ceilings per column
// chance a canopy tree is a wild fruit tree [inside, at the forest edge] by biome kind
const FRUIT_P = { plains: [0.4, 0.4], meadow: [0.45, 0.45], flower_forest: [0.25, 0.35], forest: [0.04, 0.25], birch: [0.03, 0.18], old_birch: [0.02, 0.12], riparian: [0.06, 0.15], windswept_forest: [0.03, 0.12], cherry: [0.35, 0.4] };
const WET_MAX = 3, WET_WOODS = new Set(['mangrove', 'willow']);   // woods that root in shallow water
const TEXT = EXTENT, G_R = 9, T_R = 3, U_R = 2;   // extents and Poisson spacing per layer: giants, trees, understory

// ---- value noise (bilinear, hashed lattice) in [0,1), with an optional domain warp
function vnoise(x, z, s) {
  const xi = Math.floor(x), zi = Math.floor(z), fx = x - xi, fz = z - zi;
  const u = fx * fx * (3 - 2 * fx), v = fz * fz * (3 - 2 * fz);
  const a = hash3(xi, 0, zi, s), b = hash3(xi + 1, 0, zi, s), c = hash3(xi, 0, zi + 1, s), d = hash3(xi + 1, 0, zi + 1, s);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
const wnoise = (x, z, sc, s) => { const w = vnoise(x / (sc * 1.7), z / (sc * 1.7), s + 101) * sc * 0.9; return vnoise((x + w) / sc, (z - w) / sc, s); };

// ---- surface classes
const surfCache = new Map();
function surfClass(id) {
  if (id === undefined || id === null) return 'fertile';
  let c = surfCache.get(id);
  if (c) return c;
  const n = (BLOCKS[id] && BLOCKS[id].name) || '';
  c = /snow/.test(n) ? 'snowy' : /grass|dirt|moss|podzol|mud|loam|soil|turf|meadow|humus|peat/.test(n) ? 'fertile' : /sand|dune/.test(n) ? 'sandy' : 'barren';
  surfCache.set(id, c);
  return c;
}

// ---- neighbour sampling: ctx.sample(wx, wz) (preferred) or ctx.column; fallback = this column
function sampleAt(ctx, wx, wz) {
  const f = ctx.sample || ctx.column;
  if (f && (wx !== ctx.wx || wz !== ctx.wz)) {
    const o = f(wx, wz);
    if (o && o._fl) return o._fl;
    if (o) return norm(o, ctx);
  }
  return { y: ctx.surfaceY, biome: ctx.biome, climate: ctx.climate || {}, block: ctx.surfaceBlock, water: ctx.water ?? -1, noTrees: ctx.noTrees };
}
function norm(o, ctx) {   // normalised view, cached on the caller's (cached) column object
  const v = { y: o.surfaceY ?? o.h ?? ctx.surfaceY, biome: o.biome ?? ctx.biome, climate: o.climate || { temp: o.temp ?? 0, humid: o.humid ?? 0, magic: o.magic ?? 0 }, block: o.surfaceBlock, water: o.water ?? o.waterY ?? -1, noTrees: o.noTrees };
  if (Object.isExtensible(o)) o._fl = v;
  return v;
}

// ---- per (seed, dim) caches
const worlds = new Map();
function world(seed, dim) {
  const k = seed + '|' + dim;
  let w = worlds.get(k);
  if (!w) { w = { s: seedFromString(String(seed)), tree: new Map(), giant: new Map(), under: new Map(), feat: new Map(), blocks: new Map(), n: 0 }; worlds.set(k, w); if (worlds.size > 6) worlds.delete(worlds.keys().next().value); }
  if (w.n > 60000) { w.tree.clear(); w.giant.clear(); w.under.clear(); w.feat.clear(); w.blocks.clear(); w.n = 0; }
  return w;
}
// anchor caches are row maps (z -> x -> anchor|null): Smi keys never box a double the way a packed (x, z) key does
function rowOf(map, z) { let r = map.get(z); if (r === undefined) { r = new Map(); map.set(z, r); } return r; }

function effectiveKind(biome, climate) {
  const k = biomeKind(biome), m = climate && climate.magic || 0;
  const woody = k === 'forest' || k === 'dark' || k === 'birch' || k === 'rainforest' || k === 'meadow' || k === 'taiga' || k === 'swamp' || k === 'riparian' || k === 'plains';
  const bl = climate && climate.blight || 0, war = climate && climate.war || 0;
  if (woody && (bl > 0.85 || war > 0.7)) return 'ash';          // dead grove cores, burned war land
  if (woody && bl > 0.45) return 'blight';
  if (m > 0.78 && woody && k !== 'plains' && k !== 'riparian') return 'magical';
  return k;
}
const KIND_BIOME = { magical: 'magical_forest', blight: 'blighted_woods', ash: 'ash_field' };
const profile = k => PROFILES[k] || PROFILES.default;

// soft biome transitions: judge a point by the biome of a jittered neighbour (dithered borders)
function softSample(ctx, x, z, s) {
  // jitter stays inside this column's own 16x16 chunk cell: those columns are already computed by
  // worldgen, so dithering costs no extra terrain evaluation
  const bx = Math.floor(x / 16) * 16, bz = Math.floor(z / 16) * 16;
  const jx = Math.min(bx + 15, Math.max(bx, x + Math.round((hash3(x, 41, z, s) - 0.5) * 14)));
  const jz = Math.min(bz + 15, Math.max(bz, z + Math.round((hash3(x, 42, z, s) - 0.5) * 14)));
  return sampleAt(ctx, jx, jz);
}
// forest cover in [0,1]: 1 inside forest, smooth falloff into glades (edges are the 0.15..0.85 band)
function cover(P, x, z, s) {
  const g = wnoise(x, z, 46, s + 3);
  return g < P.glade ? 1 : Math.max(0, 1 - (g - P.glade) / 0.13);
}
// stronger candidate within r? (hash-priority Poisson disc; ties broken by position)
function beaten(x, z, p, salt, s, r) {
  for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
    if ((!dx && !dz) || dx * dx + dz * dz > r * r + 1) continue;
    const q = hash3(x + dx, salt, z + dz, s);
    if (q < p || (q === p && (dx < 0 || (dx === 0 && dz < 0)))) return true;
  }
  return false;
}

// ---- per-instance variety: age, size, lean, branch count, crown shape all vary tree by tree
function instance(S, r, age) {
  const a = age * (0.9 + r() * 0.2);
  const c = ageSpecies(S, a === 1 ? 1.0001 : a);
  if (c.age !== undefined && c.age < 0.4) return c;
  c.trunk.h = c.trunk.h.map(v => Math.max(2, Math.round(v * (0.88 + r() * 0.24))));
  c.trunk.lean = Math.min(0.45, c.trunk.lean + r() * r() * 0.16);
  c.branch.count = Math.max(1, c.branch.count + Math.floor(r() * 3) - 1);
  c.branch.angle *= 0.88 + r() * 0.24;
  c.crown.rx *= 0.85 + r() * 0.3; c.crown.ry *= 0.85 + r() * 0.3;
  c.crown.density = Math.min(0.97, Math.max(0.5, c.crown.density + (r() - 0.5) * 0.15));
  return c;
}
// Stand age: a low-frequency field gives old-growth groves and younger regrowth stands; old-growth
// biomes skew old, forest edges young, war-scarred and blighted land (ruins, battlefields) is regrowth.
const OLD_GROWTH = { dark: 0.28, rainforest: 0.22, magical: 0.25, swamp: 0.12, taiga: 0.08, mushroom: 0.1 };
function standAge(kind, cov, climate, x, z, s) {
  let o = wnoise(x, z, 110, s + 71) - 0.5 + (OLD_GROWTH[kind] || 0) - (1 - cov) * 0.35;
  const scar = Math.max(climate && climate.war || 0, climate && climate.blight || 0);
  if (scar > 0.15) o -= scar * 0.7;
  return o;   // about -0.8 .. 0.8
}
function ageRoll(r, old) {
  const q = r() + old * 0.75;
  return q < 0.06 ? 0.3 : q < 0.28 ? 0.55 : q < 0.7 ? 1 : q < 0.92 ? 1.25 : 1.5;
}
// sunlit lanes through forests (old game trails, wind gaps): a thin warped band of the noise field
const lane = (x, z, s) => Math.abs(wnoise(x, z, 42, s + 12) - 0.5) < 0.028;

const LAYER = {   // salt, candidate ceiling, Poisson radius, model extent
  g: [21, GMAX, G_R, GEXTENT], t: [11, DMAX, T_R, TEXT], u: [61, UMAX, U_R, UEXTENT],
};
function poolPut(pk, base) {
  POOL.set(pk, base); STATS.poolVox += base.n;
  while (STATS.poolVox > POOL_VOX_MAX && POOL.size > 1) { const k = POOL.keys().next().value; STATS.poolVox -= POOL.get(k).n; POOL.delete(k); }
}
// pooled trunk+crown model: (species, age, variant, wind, slope, extent) -> built once, stamped in 8 orientations
function poolGet(S, age, v, wk, sb, EXT, giant, wet = 0) {
  const pk = `${S.key}|${age}|${v}|${wk}|${sb}|${EXT}` + (wet ? `|w${wet}` : '');
  let base = POOL.get(pk);
  if (base) return base;
  STATS.poolMiss++;
  const r0 = mulberry(seedFromString(pk)), inst = instance(S, r0, age);
  if (S.orchard) inst.blossom = v === 0;   // one in four wild fruit trees is in flower
  const model = buildModel(inst, r0, { wind: wk ? { x: 1, z: 0, k: wk } : null, lean: sb ? { x: 1, z: 0, k: 0.6 } : null, roots: false, ext: EXT, wet });
  base = { inst, cols: compileModel(model), roots: null, reach: 1, n: model.m.size, pk };   // pk: the library key (lod/treelib.js)
  { const K0 = model.m.k, V0 = model.m.v; let r2 = 1, top = 1; for (let i = 0; i < K0.length; i++) { const kk = K0[i], y = (kk >> 12) - 32; if (y > top) top = y; if ((V0[i] & 7) === 2 && y >= 2) { const dx = ((kk >> 6) & 63) - 32, dz = (kk & 63) - 32, q = dx * dx + dz * dz; if (q > r2) r2 = q; } } base.reach = Math.sqrt(r2); base.top = top + 1; }   // top: crown height above the base (LOD treesIn)
  if (!wet && inst.shape !== 'mushroom' && inst.shape !== 'shrub' && (inst.age ?? 1) >= 0.5) { base.roots = compileModel(buildRoots(Object.assign({ giant }, inst), r0, { ground: () => 0, ext: EXT })); base.n += colsSize(base.roots); }
  poolPut(pk, base);
  return base;
}
// Pre-warm: build the pooled models of the biomes around spawn in small slices while the worker is
// idle, so the first chunks do not pay for them. prewarmFlora(seed, gen, budgetMs, BIOMES) -> true while work is left.
let WARM = null;
export function prewarmFlora(seed, gen, budget = 6, biomes = null) {
  if (!WARM || WARM.seed !== seed) {
    const kinds = new Map(), sp = gen && gen._spawnXZ ? gen._spawnXZ() : [0, 0], sx = sp[0] ?? sp.x ?? 0, sz = sp[1] ?? sp.z ?? 0;
    if (gen && gen.lodSample) for (let r = 0; r <= 384; r += 96) for (let a = 0; a < (r ? 8 : 1); a++) {
      const o = gen.lodSample(0, sx + Math.cos(a * 0.785) * r, sz + Math.sin(a * 0.785) * r), b = o && o.biome !== undefined && biomes && biomes[o.biome] ? (biomes[o.biome].magic ? 'magical_forest' : biomes[o.biome].name) : null;
      if (b && !kinds.has(biomeKind(b))) kinds.set(biomeKind(b), b);
    }
    const q = [];
    for (const b of kinds.values()) {
      const n = familySize(seed, b); if (!n) continue;
      for (const age of [1, 0.55, 1.25]) for (let vr = 0; vr < n; vr++) for (let v = 0; v < 4; v++) q.push(['t', b, vr, age, v]);
      for (let vr = 0; vr < Math.min(3, n); vr++) q.push(['g', b, vr, 1, 0]);
    }
    q.sort((x, y) => (x[0] === 'g' ? 1 : x[3] === 1 ? 0 : 2) - (y[0] === 'g' ? 1 : y[3] === 1 ? 0 : 2));   // mature canopy first, then giants, then the rest
    WARM = { seed, q, i: 0 };
    return q.length > 0;   // the survey is its own slice
  }
  const t0 = performance.now();
  while (WARM.i < WARM.q.length && performance.now() - t0 < budget) {
    const [l, b, vr, age, v] = WARM.q[WARM.i++], giant = l === 'g';
    const S = speciesFor(seed, b, {}, vr, giant);
    if (!S || (!giant && S.shape === 'shrub' && age !== 1)) continue;
    try { poolGet(S, giant || S.shape === 'shrub' ? 1 : age, giant ? Math.floor(v) : v, 0, 0, giant ? GEXTENT : TEXT, giant); } catch (e) { /* never break the worker */ }
  }
  return WARM.i < WARM.q.length;
}
const colsSize = c => { let n = 0; for (const v of c.values()) n += v.length / 3; return n; };

function treeAnchor(ctx, W, x, z, layer) {
  const LY = LAYER[layer], salt = LY[0], MAX = LY[1], PR = LY[2], EXT = LY[3], giant = layer === 'g', under = layer === 'u';
  const p = hash3(x, salt, z, W.s);
  if (p >= MAX) return null;
  const row = rowOf(giant ? W.giant : under ? W.under : W.tree, z);
  let a = row.get(x);
  if (a !== undefined) return a;
  a = null;
  row.set(x, null); W.n++;
  if (beaten(x, z, p, salt, W.s, PR)) return null;
  const smp = sampleAt(ctx, x, z);
  if (smp.noTrees) return null;
  const soft = smp;   // anchors: exact biome (a jittered probe would force extra terrain evaluation)
  const kind = effectiveKind(soft.biome, soft.climate), P = profile(kind);
  const cov = cover(P, x, z, W.s), clump = wnoise(x, z, 15, W.s + 9);
  const lit = lane(x, z, W.s) ? 0.15 : 1;
  let dens;
  if (giant) dens = P.giant * GMAX * (cov > 0.9 ? 1 : 0.2) * lit;
  else if (under) dens = Math.min(1, P.density * 1.25 + 0.04) * MAX * (0.25 + 0.75 * cov) * (0.6 + 0.8 * clump) * (lit < 1 ? 0.5 : 1);
  else dens = P.density * MAX * (0.12 + 0.88 * cov) * (0.45 + 1.0 * clump) * lit;
  if (p >= dens) return null;
  const sc = surfClass(smp.block);
  // shallow water (up to 3 deep): only water-rooting woods (mangrove, willow) stand in it, on stilts
  const depth = smp.water > smp.y ? smp.water - smp.y : 0;
  if (depth && (under || depth > WET_MAX || !(sc === 'fertile' || sc === 'sandy'))) return null;
  if (!depth && !(sc === 'fertile' || sc === 'snowy' || (P.sand && sc === 'sandy'))) return null;
  if (!giant) {   // keep trees out of giant trunks, understory out of tree trunks
    for (let dz = -4; dz <= 4; dz++) for (let dx = -4; dx <= 4; dx++) if (hash3(x + dx, 21, z + dz, W.s) < GMAX && treeAnchor(ctx, W, x + dx, z + dz, 'g')) return null;
    if (under) for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) if (hash3(x + dx, 11, z + dz, W.s) < DMAX && treeAnchor(ctx, W, x + dx, z + dz, 't')) return null;
  }
  const biomeName = KIND_BIOME[kind] || soft.biome, n = familySize(ctx.seed, biomeName);
  if (!n) return null;
  // species mixing: half follow a warped grove field, half are free picks -> all 3..8 species appear
  const grove = wnoise(x, z, 19, W.s + 5), rv = hash3(x, 14, z, W.s);
  const variant = giant ? Math.floor(rv * Math.min(3, n)) : rv < 0.45 ? Math.floor(grove * n * 0.9999) : Math.floor(hash3(x, 16, z, W.s) * n);
  let S = speciesFor(ctx.seed, biomeName, {}, variant, giant);   // no humidity bucket: one model family per species (pool hits)
  if (!S) return null;
  if (depth && !(WET_WOODS.has(S.family) && S.shape !== 'mushroom' && S.shape !== 'shrub')) return null;
  // wild fruit trees (Leif: "apple trees should be common"): apples in open temperate land and at forest
  // edges, cherries in cherry groves
  if (layer === 't' && !depth) {
    const fp = FRUIT_P[kind], e = cov > 0.12 && cov < 0.88;
    if (fp && hash3(x, 23, z, W.s) < (e ? fp[1] : fp[0])) S = orchardSpecies(ctx.seed, kind === 'cherry' ? 'cherry' : 'oak', kind);
  }
  const r = mulberry((hash3(x, 15, z, W.s) * 4294967296) | 0);
  const old = standAge(kind, cov, soft.climate, x, z, W.s);
  let age;
  if (giant) age = S.shape === 'mushroom' ? 1 : old > 0.3 && r() < 0.5 ? 1.25 : 1;
  else if (under) {   // understory: saplings and young trees of the local species, bushes, shrubs
    if (S.shape === 'mushroom' || S.shape === 'palm' && r() < 0.5) return null;
    const q = r();
    if (q < 0.4 && S.shape !== 'shrub') age = 0.3;
    else if (q < 0.68 && S.shape !== 'shrub') age = 0.55;
    else { S = bushOf(S); age = r() < 0.5 ? 0.55 : 1; }
  } else age = S.shape === 'shrub' ? 1 : ageRoll(r, old);
  if (depth && age < 0.55) age = 1;   // no drowned saplings: water trees stand on their prop roots
  // wind-swept on coasts, cold heights and peaks
  const sea = ctx.sea ?? SEA_DEFAULT;
  let k = kind === 'beach' ? 0.85 : kind === 'peaks' ? 0.7 : kind === 'tundra' ? 0.35 : 0;
  if (smp.y <= sea + 3 && kind !== 'swamp' && kind !== 'rainforest') k = Math.max(k, 0.45);
  if (smp.y > 200) k = Math.max(k, Math.min(1, (smp.y - 200) / 80));
  const wk = under ? 0 : Math.round(k * 2) / 2;
  // terrain around the base (memoised probes): slope, roots, banks
  const probe = (ctx.sample || ctx.column) ? true : false, gm = new Map();
  const at = (dx, dz) => { const k2 = dx * 64 + dz; let o = gm.get(k2); if (!o) { o = sampleAt(ctx, x + dx, z + dz); gm.set(k2, o); } return o; };
  const gx = probe && !under ? at(2, 0).y - at(-2, 0).y : 0, gz = probe && !under ? at(0, 2).y - at(0, -2).y : 0, steep = Math.min(1, Math.hypot(gx, gz) / 4);
  const sb = steep > 0.25 && S.shape !== 'mushroom' && !under ? 1 : 0;
  const bank = !under && !depth && probe && smp.y <= (ctx.sea ?? SEA_DEFAULT) + 24 && (at(4, 0).water > at(4, 0).y || at(-4, 0).water > at(-4, 0).y || at(0, 4).water > at(0, 4).y || at(0, -4).water > at(0, -4).y);
  const rockP = { taiga: 0.2, peaks: 0.3, tundra: 0.25, badlands: 0.2, forest: 0.07, dark: 0.08, birch: 0.06, plains: 0.05 }[kind] || 0.03;
  const rock = layer === 't' && hash3(x, 17, z, W.s) < rockP;
  const flatGround = !probe || under || (Math.abs(gx) <= 1 && Math.abs(gz) <= 1 && Math.abs(at(2, 0).y - smp.y) <= 1 && Math.abs(at(0, 2).y - smp.y) <= 1);   // within a block: pooled roots look right
  const customRoots = !under && !depth && (!flatGround || bank || rock);
  // pooled trunk+crown model: (species, age, variant, wind, slope) -> built once, stamped in 8 orientations
  // shape variants: 4 per canopy tree (visible variety), 1-2 for the understory
  const v = Math.floor(hash3(x, 18, z, W.s) * (under ? (age < 0.4 ? 1 : 2) : 4));
  const base = poolGet(S, age, v, wk, sb, EXT, giant, depth);
  STATS.anchors++; if (customRoots) STATS.customRoots++; if (under) STATS.under++;
  const inst = base.inst;
  // orientation: model +x points downwind / downhill, else any of 4 turns x mirror
  const want = wk ? vnoise(x / 400, z / 400, W.s + 77) * 6.283 : sb ? Math.atan2(-gz, -gx) : null;
  const rot = want === null ? Math.floor(hash3(x, 19, z, W.s) * 4) : ((Math.round(want / 1.5708) % 4) + 4) % 4;
  const mir = hash3(x, 20, z, W.s) < 0.5 ? 1 : 0;
  let cols;
  if (base.roots && customRoots) {   // terrain roots (model frame), probing terrain through the orientation
    const ground = (dx, dz) => { if (!probe) return 0; const X = oX(dx, dz, rot, mir), Z = oZ(dx, dz, rot, mir); return Math.max(-6, Math.min(6, at(X, Z).y - smp.y)); };
    const water = (dx, dz) => { if (!probe) return null; const o = at(oX(dx, dz, rot, mir), oZ(dx, dz, rot, mir)); return o.water > o.y ? o.water - smp.y : null; };
    const stone = [BY_NAME.stone, BY_NAME.cobblestone, kind === 'taiga' || kind === 'peaks' || kind === 'tundra' ? BY_NAME.stone : BY_NAME.mossy_cobblestone].filter(Boolean);
    cols = [compileModel(buildRoots(Object.assign({ giant }, inst), r, { ground, water: bank ? water : null, rock, stone, ext: EXT })), base.cols];   // roots first, trunk last
  } else cols = base.roots ? [base.roots, base.cols] : [base.cols];
  const fam = inst.family || '', sap = BY_NAME[fam + '_sapling'];
  a = { ax: x, az: z, ay: smp.y + 1, cols, rot, mir, ext: EXT, species: inst, reach: base.reach + 0.5, top: base.top ?? 8, age: inst.age ?? 1, layer,
    conifer: inst.shape === 'conical' || /fir|pine|larch|juniper/.test(fam), log: inst.log, leaves: inst.leaves[0], litter: litterFor(fam, x, z),
    sapling: sap !== undefined && BLOCKS[sap] && BLOCKS[sap].shape === 'cross' ? sap : 0, dry: kind === 'savanna' || kind === 'desert' || kind === 'badlands' };
  row.set(x, a);
  return a;
}
// LOD: the trees standing in [x0, x1) x [z0, z1), from the exact placement chunk generation uses (canopy and giant
// layers; the understory does not read from afar), so a far tree stands where its voxel tree will.
// gen: the WorldGen (its flora view of a column). -> [{ x, z, y (base), top (crown top y), r (crown reach), leaves, log (block ids), conifer, giant }]
// models (far sections, src/lod/secgen.js): each tree also carries its real voxel model, m: { ax, ay, az, rot, mir,
// cols } (the compiled column lists the chunk stamps: colKey(mx, mz) -> [y, id, force]*, model frame; world offset
// = (oX(mx, mz, rot, mir), oZ(...)))
export function treesIn(gen, x0, z0, x1, z1, models = false) {
  if (!gen?._floraView || !gen.col) return [];
  if (!LEAFY || BLOCKS.length !== tablesLen) { tables(); tablesLen = BLOCKS.length; }
  const W = world(gen.seed, 0), s = W.s, out = [];
  const ctx = { seed: gen.seed, dim: 0, sea: gen.sea ?? SEA_DEFAULT, gen, sample: (wx, wz) => gen._floraView(gen.col(wx, wz)) };
  for (const [layer, salt, MAX] of [['g', 21, GMAX], ['t', 11, DMAX]])
    for (let z = z0; z < z1; z++) for (let x = x0; x < x1; x++) {
      if (hash3(x, salt, z, s) >= MAX) continue;
      const a = treeAnchor(ctx, W, x, z, layer);
      if (a && a.layer !== 'u') out.push({ x: a.ax + 0.5, z: a.az + 0.5, y: a.ay, top: a.ay + (a.top ?? 8), r: a.reach, leaves: a.leaves, log: a.log, conifer: a.conifer, giant: layer === 'g', m: models ? { ax: a.ax, ay: a.ay, az: a.az, rot: a.rot, mir: a.mir, cols: a.cols } : undefined });
    }
  return out;
}
// LOD far forest (src/lod/farforest.js): the canopy and giant trees of [x0, x1) x [z0, z1) by the same decisions as
// treeAnchor (candidate hash, Poisson disc, density x cover x clumps x lanes, the exact column: biome, water, surface,
// roads and settlements; species, fruit trees, stand age, shape variant, wind) but without the terrain probes (slope lean,
// custom roots) and without touching the anchor cache, so it is cheap enough for every tree out to ~1.5 km and a far
// tree stands where its voxel tree will. Height and reach are the pooled model's own.
// opt.ground(x, z) -> the base y the far terrain draws there, or NaN for no tree (water, rock, road): then the column
// is not computed at all; biome, climate, roads and settlements come from a lattice of opt.lat blocks (nearest point),
// opt.view(x, z) -> a flora view ({ biome, climate, noTrees }) there (default: the column's full flora view); opt.cells: the
// lattice is cells of opt.lat blocks seen at their centres (a far tile's texels: lod/forestgen.js texelView).
// opt.lib(key, cols) -> the tree library's id of a pooled model (lod/treelib.js; key: the pool key, cols: its roots and
// trunk + crown as the chunk stamps them); without it the model field is -1.
// -> Float32Array [x, y (base), z, top (crown top above the base), reach, leaves, log, conifer, model, rot + 4 * mirror]*
export const FAR_STRIDE = 10;
const FAR_LOOK = new Map();
export function treesFar(gen, x0, z0, x1, z1, opt = {}) {
  if (!gen?._floraView || !gen.col) return new Float32Array(0);
  if (!LEAFY || BLOCKS.length !== tablesLen) { tables(); tablesLen = BLOCKS.length; }
  const W = world(gen.seed, 0), s = W.s, sea = gen.sea ?? SEA_DEFAULT, out = [];
  const view = (x, z) => gen._floraView(gen.col(x, z));
  const LAT = opt.lat || 16, lat = new Map(), ground = opt.ground || null;   // flora views on a LAT-block lattice
  const CELL = !!opt.cells, ch = CELL ? LAT / 2 : 0;   // opt.cells: lattice CELLS (the far tile's texels), viewed at their centres; a tree takes its own cell
  const latV = (i, j) => { const key = i * 65536 + j; let v = lat.get(key); if (v === undefined) { const f = opt.view ? opt.view(i * LAT + ch, j * LAT + ch) : gen._floraView(gen._compute(i * LAT, j * LAT)); v = { kind: effectiveKind(f.biome, f.climate), biome: f.biome, climate: f.climate, noTrees: f.noTrees, surfaceBlock: f.surfaceBlock, surfaceY: f.surfaceY, water: -1 }; lat.set(key, v); } return v; };
  const latKind = (i, j) => latV(i, j).kind;
  const one = (x, z, layer) => {
    const LY = LAYER[layer], salt = LY[0], MAX = LY[1], PR = LY[2], EXT = LY[3], giant = layer === 'g';
    const p = hash3(x, salt, z, s);
    if (p >= MAX) return null;
    // the 4 lattice corners' kinds bound the density from above: the exact column is computed only for the trees that can
    // pass (first without the noise fields: most candidates of open land stop here)
    const lx = Math.floor(x / LAT), lz = Math.floor(z / LAT);
    const k0 = latKind(lx, lz), k1 = CELL ? k0 : latKind(lx + 1, lz), k2 = CELL ? k0 : latKind(lx, lz + 1), k3 = CELL ? k0 : latKind(lx + 1, lz + 1);
    const top = (k) => { const P = profile(k); return giant ? P.giant * GMAX : P.density * MAX * 1.45; };
    if (p >= Math.max(top(k0), top(k1), top(k2), top(k3))) return null;
    const clump = wnoise(x, z, 15, s + 9), lit = lane(x, z, s) ? 0.15 : 1;
    const densOf = (kind) => { const P = profile(kind), cov = cover(P, x, z, s); return giant ? P.giant * GMAX * (cov > 0.9 ? 1 : 0.2) * lit : P.density * MAX * (0.12 + 0.88 * cov) * (0.45 + 1.0 * clump) * lit; };
    let ub = densOf(k0); if (k1 !== k0) ub = Math.max(ub, densOf(k1)); if (k2 !== k0) ub = Math.max(ub, densOf(k2)); if (k3 !== k0) ub = Math.max(ub, densOf(k3));
    if (p >= ub || beaten(x, z, p, salt, s, PR)) return null;
    let smp;
    if (ground) { const y = ground(x + 0.5, z + 0.5); if (!(y === y)) return null; const v = CELL ? latV(lx, lz) : latV(Math.round(x / LAT), Math.round(z / LAT)); if (v.noTrees) return null; smp = { biome: v.biome, climate: v.climate, surfaceBlock: v.surfaceBlock, surfaceY: y - 1, water: -1 }; }
    else { smp = view(x, z); if (smp.noTrees) return null; }
    const kind = effectiveKind(smp.biome, smp.climate), P = profile(kind), cov = cover(P, x, z, s);
    if (p >= densOf(kind)) return null;
    const sc = surfClass(smp.surfaceBlock), depth = smp.water > smp.surfaceY ? smp.water - smp.surfaceY : 0;
    if (depth && (depth > WET_MAX || !(sc === 'fertile' || sc === 'sandy'))) return null;
    if (!depth && !(sc === 'fertile' || sc === 'snowy' || (P.sand && sc === 'sandy'))) return null;
    const biomeName = KIND_BIOME[kind] || smp.biome, n = familySize(gen.seed, biomeName);
    if (!n) return null;
    const grove = wnoise(x, z, 19, s + 5), rv = hash3(x, 14, z, s);
    const variant = giant ? Math.floor(rv * Math.min(3, n)) : rv < 0.45 ? Math.floor(grove * n * 0.9999) : Math.floor(hash3(x, 16, z, s) * n);
    let S = speciesFor(gen.seed, biomeName, {}, variant, giant);
    if (!S || (depth && !(WET_WOODS.has(S.family) && S.shape !== 'mushroom' && S.shape !== 'shrub'))) return null;
    if (!giant && !depth) { const fp = FRUIT_P[kind], e = cov > 0.12 && cov < 0.88; if (fp && hash3(x, 23, z, s) < (e ? fp[1] : fp[0])) S = orchardSpecies(gen.seed, kind === 'cherry' ? 'cherry' : 'oak', kind); }
    const r = mulberry((hash3(x, 15, z, s) * 4294967296) | 0), old = standAge(kind, cov, smp.climate, x, z, s);
    let age = giant ? (S.shape === 'mushroom' ? 1 : old > 0.3 && r() < 0.5 ? 1.25 : 1) : S.shape === 'shrub' ? 1 : ageRoll(r, old);
    if (depth && age < 0.55) age = 1;
    let k = kind === 'beach' ? 0.85 : kind === 'peaks' ? 0.7 : kind === 'tundra' ? 0.35 : 0;
    if (smp.surfaceY <= sea + 3 && kind !== 'swamp' && kind !== 'rainforest') k = Math.max(k, 0.45);
    if (smp.surfaceY > 200) k = Math.max(k, Math.min(1, (smp.surfaceY - 200) / 80));
    // the chunk's own pooled model (treeAnchor): shape variant, wind, slope lean (from the far ground's slope when there
    // is one), and its orientation (downwind / downhill, else a hashed turn) and mirror
    const wk = Math.round(k * 2) / 2, v = Math.floor(hash3(x, 18, z, s) * 4);
    const g0 = smp.surfaceY + 1, gp = ground ? (dx, dz) => { const y = ground(x + dx + 0.5, z + dz + 0.5); return y === y ? y : g0; } : (dx, dz) => view(x + dx, z + dz).surfaceY + 1;
    const gx = gp(2, 0) - gp(-2, 0), gz = gp(0, 2) - gp(0, -2);
    const sb = Math.min(1, Math.hypot(gx, gz) / 4) > 0.25 && S.shape !== 'mushroom' ? 1 : 0;
    const want = wk ? vnoise(x / 400, z / 400, s + 77) * 6.283 : sb ? Math.atan2(-gz, -gx) : null;
    const rot = want === null ? Math.floor(hash3(x, 19, z, s) * 4) : ((Math.round(want / 1.5708) % 4) + 4) % 4;
    const mir = hash3(x, 20, z, s) < 0.5 ? 1 : 0;
    const fk = `${S.key}|${age}|${v}|${wk}|${sb}|${EXT}|${depth}`;
    let L = FAR_LOOK.get(fk);
    if (!L) {
      const base = poolGet(S, age, v, wk, sb, EXT, giant, depth), inst = base.inst, fam = inst.family || '';
      L = [base.top ?? 8, base.reach + 0.5, inst.leaves[0] | 0, inst.log | 0, inst.shape === 'conical' || /fir|pine|larch|juniper/.test(fam) ? 1 : 0, base.pk || fk, base.roots ? [base.roots, base.cols] : [base.cols]];
      if (FAR_LOOK.size > 1500) FAR_LOOK.clear();   // (keeps the models' voxels past pool eviction: bounded)
      FAR_LOOK.set(fk, L);
    }
    return [x + 0.5, smp.surfaceY + 1, z + 0.5, L[0], L[1], L[2], L[3], L[4], opt.lib ? opt.lib(L[5], L[6]) : -1, rot + mir * 4];
  };
  const giants = [];
  for (let z = z0 - 4; z < z1 + 4; z++) for (let x = x0 - 4; x < x1 + 4; x++) {
    if (hash3(x, 21, z, s) >= GMAX) continue;
    const a = one(x, z, 'g'); if (!a) continue;
    giants.push(x, z);
    if (x >= x0 && x < x1 && z >= z0 && z < z1) out.push(...a);
  }
  for (let z = z0; z < z1; z++) for (let x = x0; x < x1; x++) {
    if (hash3(x, 11, z, s) >= DMAX) continue;
    let near = false; for (let i = 0; i < giants.length && !near; i += 2) near = Math.abs(giants[i] - x) <= 4 && Math.abs(giants[i + 1] - z) <= 4;
    if (near) continue;
    const a = one(x, z, 't'); if (a) out.push(...a);
  }
  return new Float32Array(out);
}

// a bush of the same wood (understory shrub layer)
const bushes = new Map();
function bushOf(S) {
  if (S.shape === 'shrub') return S;
  let b = bushes.get(S.key);
  if (!b) {
    b = Object.assign({}, S, { shape: 'shrub', key: S.key + '|bush', trunk: Object.assign({}, S.trunk, { h: [1, 2], thick: 1, roots: 'none' }), crown: Object.assign({}, S.crown, { rx: 2.2, ry: 1.7 }), deco: { vines: 0, fruit: 0, fungi: 0, moss: 0 }, giant: false });
    if (bushes.size > 500) bushes.clear();
    bushes.set(S.key, b);
  }
  return b;
}

// ---- rare ground features: fallen logs, stumps, boulders
const FEAT = {
  forest: [0.55, 0.5, 0.3, 0.2], dark: [0.75, 0.5, 0.35, 0.15], birch: [0.4, 0.4, 0.4, 0.2], taiga: [0.55, 0.45, 0.3, 0.25],
  rainforest: [0.5, 0.6, 0.3, 0.1], swamp: [0.4, 0.5, 0.4, 0.1], plains: [0.25, 0.1, 0.1, 0.8], meadow: [0.18, 0.05, 0.1, 0.85],
  savanna: [0.25, 0.2, 0.1, 0.7], tundra: [0.35, 0, 0.1, 0.9], peaks: [0.6, 0, 0, 1], desert: [0.12, 0, 0, 1], badlands: [0.3, 0, 0.2, 0.8],
  blight: [0.7, 0.4, 0.5, 0.1], ash: [0.9, 0.3, 0.6, 0.1], riparian: [0.4, 0.5, 0.3, 0.2], oasis: [0.1, 0, 0, 1], mushroom: [0.3, 0.3, 0.4, 0.3],
  magical: [0.45, 0.5, 0.3, 0.2], beach: [0.1, 0, 0, 1], water: [0, 0, 0, 0], plains_default: [0.2, 0.1, 0.1, 0.8],
};
function featAnchor(ctx, W, x, z) {
  const p = hash3(x, 51, z, W.s);
  if (p >= FMAX) return null;
  const row = rowOf(W.feat, z);
  let a = row.get(x);
  if (a !== undefined) return a;
  a = null; row.set(x, null); W.n++;
  if (beaten(x, z, p, 51, W.s, 5)) return null;
  const smp = sampleAt(ctx, x, z);
  if (smp.noTrees || smp.water > smp.y) return null;
  const kind = effectiveKind(smp.biome, smp.climate), F = FEAT[kind] || FEAT.plains_default, P = profile(kind);
  if (p >= FMAX * F[0]) return null;
  const r = mulberry((hash3(x, 52, z, W.s) * 4294967296) | 0);
  const tot = F[1] + F[2] + F[3]; let q = r() * tot;
  let type = (q -= F[1]) < 0 ? 'fallen' : (q -= F[2]) < 0 ? 'stump' : 'rock';
  const sc = surfClass(smp.block);
  if (type !== 'rock' && sc !== 'fertile' && sc !== 'snowy') type = 'rock';
  let log = 0, root = 0, big = false;
  if (type !== 'rock') {
    const n = familySize(ctx.seed, KIND_BIOME[kind] || smp.biome);
    for (let v = 0; v < n && !log; v++) { const S = speciesFor(ctx.seed, KIND_BIOME[kind] || smp.biome, smp.climate, (v + Math.floor(r() * n)) % n); if (S && S.shape !== 'mushroom' && S.shape !== 'shrub') { log = S.log; root = S.rootId || 0; big = S.trunk.thick > 1 || /giant/.test(S.shape) || S.shape === 'round'; } }
    if (!log) type = 'rock';
  }
  const len = 3 + Math.floor(r() * (big ? 7 : 4));
  if (type === 'fallen') {   // needs flat ground along its length, else it becomes a stump
    for (const [dx, dz] of [[-3, 0], [3, 0], [0, -3], [0, 3]]) if (Math.abs(sampleAt(ctx, x + dx, z + dz).y - smp.y) > 0) { type = 'stump'; break; }
  }
  const magic = kind === 'magical', cold = kind === 'tundra' || kind === 'peaks' || sc === 'snowy';
  const stone = kind === 'desert' || kind === 'badlands' || kind === 'beach' ? [BY_NAME.sandstone, BY_NAME.sandstone, BY_NAME.stone] : cold ? [BY_NAME.stone, BY_NAME.cobblestone, BY_NAME.stone] : [BY_NAME.stone, BY_NAME.cobblestone, BY_NAME.mossy_cobblestone, BY_NAME.stone];
  const moss = magic ? PLANTS.glow_moss : cold ? PLANTS.frost_lichen : kind === 'desert' || kind === 'badlands' || kind === 'beach' ? 0 : PLANTS.moss_carpet;
  const mush = magic ? [PLANTS.glowshroom, PLANTS.violet_glowcap] : cold ? [] : [PLANTS.tan_cap, PLANTS.spotted_toadstool, PLANTS.ink_cap];
  const model = featureModel(type, { log, moss, mush, stone: stone.filter(Boolean), len, root, wide: big }, r);
  a = { ax: x, az: z, ay: smp.y + 1, cols: [compileModel(model)], type, ext: 8, rot: 0, mir: 0 };
  row.set(x, a);
  return a;
}

// copy an anchor's slice for this column; returns 1 if it put leaves overhead (shade)
function writeAnchor(ctx, a) {
  const dx = ctx.wx - a.ax, dz = ctx.wz - a.az, E = a.ext || 8;
  if (dx < -E || dx > E || dz < -E || dz > E) return 0;
  // models are stored in their own frame: look the column up through the inverse orientation
  let mx = dx, mz = dz;
  if (a.rot || a.mir) { const r = a.rot; mx = r === 0 ? dx : r === 1 ? dz : r === 2 ? -dx : -dz; mz = r === 0 ? dz : r === 1 ? -dx : r === 2 ? -dz : dx; if (a.mir) mz = -mz; }
  const key = colKey(mx, mz), lists = a.cols, swap = a.rot & 1;
  let shade = 0;
  for (let L = 0; L < lists.length; L++) {
    const col = lists[L].get(key);
    if (!col) continue;
    for (let i = 0; i < col.length; i += 3) {
      const y = a.ay + col[i], id = swap ? axisSwap(col[i + 1]) : col[i + 1];
      if (col[i] >= 2 && LEAFY[id]) shade = 1;
      if (col[i + 2]) ctx.set(ctx.lx, y, ctx.lz, id, true);
      else {
        const o = ctx.get(ctx.lx, y, ctx.lz);
        if (o === 0 || (o > 0 && SOFT[o])) {
          // a ground plant from a model (mushroom on a stump, moss on a log) needs something solid under it
          if (GROUNDP[id]) { const u = ctx.get(ctx.lx, y - 1, ctx.lz); if (!(u > 0 && SUPPORT[u])) continue; }
          ctx.set(ctx.lx, y, ctx.lz, id, false);
        }
      }
    }
  }
  return shade;
}
// lookup tables (built lazily: other modules may register blocks after flora)
let LEAFY = null, SOFT = null, GROUNDP = null, SUPPORT = null, tablesLen = 0;
function tables() {
  const N = Math.max(4096, BLOCKS.length);   // oriented log variants live at 20000+
  LEAFY = new Uint8Array(N); SOFT = new Uint8Array(N); GROUNDP = new Uint8Array(N); SUPPORT = new Uint8Array(N);
  for (const d of BLOCKS) if (d) {
    if (isLeafDef(d)) LEAFY[d.id] = 1; if (d.replaceable && !d.liquid) SOFT[d.id] = 1;
    if (!d.liquid && !d.climb && (d.shape === 'cross' || (d.shape === 'boxes' && d.solid === false))) GROUNDP[d.id] = 1;   // stands on the ground
    if (!d.liquid && d.solid !== false && d.shape !== 'cross' && d.shape !== 'none') SUPPORT[d.id] = 1;
  }
}

// Per 16x16 block: every anchor (giant, tree, feature) and patch centre that can reach any column of
// the block, found once with one hash sweep (scan order z-then-x is global, so per-column results
// are identical to a per-column sweep). Columns then only walk these short lists.
const BS = 16;
function blockOf(ctx, W, wx, wz) {
  const bx = Math.floor(wx / BS), bz = Math.floor(wz / BS), key = (bx + 33554432) * 67108864 + (bz + 33554432);
  let b = W.blocks.get(key);
  if (b) return b;
  const s = W.s, x0 = bx * BS, z0 = bz * BS;
  b = { giants: [], trees: [], under: [], feats: [], patches: [] };
  for (let z = z0 - GEXTENT; z < z0 + BS + GEXTENT; z++) {
    const row = rowOf(W.giant, z);
    for (let x = x0 - GEXTENT; x < x0 + BS + GEXTENT; x++) {
      if (hash3(x, 21, z, s) < GMAX) { let a = row.get(x); if (a === undefined) a = treeAnchor(ctx, W, x, z, 'g'); if (a) b.giants.push(a); }
    }
  }
  for (let z = z0 - TEXT; z < z0 + BS + TEXT; z++) {
    const row = rowOf(W.tree, z);
    for (let x = x0 - TEXT; x < x0 + BS + TEXT; x++) {
      if (hash3(x, 11, z, s) < DMAX) { let a = row.get(x); if (a === undefined) a = treeAnchor(ctx, W, x, z, 't'); if (a) b.trees.push(a); }
    }
  }
  for (let z = z0 - UEXTENT; z < z0 + BS + UEXTENT; z++) {
    const row = rowOf(W.under, z);
    for (let x = x0 - UEXTENT; x < x0 + BS + UEXTENT; x++) {
      if (hash3(x, 61, z, s) < UMAX) { let a = row.get(x); if (a === undefined) a = treeAnchor(ctx, W, x, z, 'u'); if (a) b.under.push(a); }
    }
  }
  for (let z = z0 - 6; z < z0 + BS + 6; z++) for (let x = x0 - 6; x < x0 + BS + 6; x++) {
    if (hash3(x, 51, z, s) < FMAX) { const a = featAnchor(ctx, W, x, z); if (a) b.feats.push(a); }
  }
  for (let z = z0 - 7; z < z0 + BS + 7; z++) for (let x = x0 - 7; x < x0 + BS + 7; x++) {
    if (hash3(x, 31, z, s) < PMAX) b.patches.push({ x, z, R: 2.2 + hash3(x, 32, z, s) * 4.8, t: hash3(x, 33, z, s), u: hash3(x, 34, z, s), d: 0 });
  }
  W.blocks.set(key, b);
  if (W.blocks.size > 400) W.blocks.delete(W.blocks.keys().next().value);
  return b;
}
const TINFO = { shade: 0, canopies: 0, near: null, nd: 1e9 };   // reused per column (no allocation)
// per-column anchor lists of a block (giants, trees, understory in that order, then features), built once
function colLists(b, x0, z0) {
  const L = b.cols = new Array(256);
  for (let i = 0; i < 256; i++) L[i] = [];
  const add = (a, pass, E) => {
    const xa = Math.max(0, a.ax - E - x0), xb = Math.min(15, a.ax + E - x0), za = Math.max(0, a.az - E - z0), zb = Math.min(15, a.az + E - z0);
    for (let z = za; z <= zb; z++) for (let x = xa; x <= xb; x++) L[z * 16 + x].push(a, pass);
  };
  for (const a of b.giants) add(a, 0, a.ext); for (const a of b.trees) add(a, 1, a.ext); for (const a of b.under) add(a, 2, a.ext); for (const a of b.feats) add(a, 3, 6);
}
function writeTrees(ctx, W, b) {
  const { wx, wz } = ctx, info = TINFO;
  info.shade = 0; info.canopies = 0; info.near = null; info.nd = 1e9;
  const x0 = Math.floor(wx / BS) * BS, z0 = Math.floor(wz / BS) * BS;
  if (!b.cols) colLists(b, x0, z0);
  const list = b.cols[(wz - z0) * 16 + (wx - x0)];
  for (let i = 0; i < list.length; i += 2) {
    const a = list[i], pass = list[i + 1];
    if (pass === 3) { writeAnchor(ctx, a); continue; }
    if (writeAnchor(ctx, a) && pass < 2) { info.shade = 1; info.canopies++; }
    if (pass === 2 || a.species.shape === 'mushroom' || a.species.shape === 'shrub') continue;
    const dx = wx - a.ax, dz = wz - a.az, d = Math.sqrt(dx * dx + dz * dz);
    if (d - a.reach < info.nd - (info.near ? info.near.reach : 0)) { info.near = a; info.nd = d; }
  }
  return info;
}

// ---- flower pools per (kind, climate bucket, seed)
const pools = new Map();
const KIND_IDX = {};
// per-column transition state (single-threaded: reused, never allocated per column)
const INFO = { compose: null, kind: '', sc: '', magic: false, wet: false, shade: false, canopies: 0, near: null, climate: null, t: -1, rim: 99, edge: false, h: new Float64Array(6) };
const CUR = { ctx: null, y: 0, kind: '', climate: null };
const cput = id => { const c = CUR.ctx; if (id) c.set(c.lx, CUR.y, c.lz, id, false); };
const cput2 = (b, t) => { const c = CUR.ctx, y = CUR.y; if (c.get(c.lx, y + 1, c.lz) === 0) { c.set(c.lx, y, c.lz, b, false); c.set(c.lx, y + 1, c.lz, t, false); } else cput(b); };
const API = {
  setSurface: id => { const c = CUR.ctx; if (c.get(c.lx, c.surfaceY, c.lz) === c.surfaceBlock) c.set(c.lx, c.surfaceY, c.lz, id, true); },
  put: id => { if (!id) return false; cput(id); return true; },
  flower: () => { const pool = flowerPool(CUR.ctx.seed, CUR.kind, CUR.climate), f = pool[Math.floor(INFO.h[5] * pool.length * 0.9999)]; if (!f) return false; if (f.tall) cput2(f.id, f.top); else cput(compoundOf(f.id, grassFor(f)) || f.id); return true; },
  leafBush: () => (FAMILY.linden || FAMILIES[0]).leaves,
  seedling: n => {
    const c = CUR.ctx, y = CUR.y;
    if (n.sapling) { cput(n.sapling); return true; }
    if (!n.log || !n.leaves) return false;
    c.set(c.lx, y, c.lz, n.log, false);
    if (c.get(c.lx, y + 1, c.lz) === 0) c.set(c.lx, y + 1, c.lz, n.leaves, false);
    if (INFO.h[4] < 0.5 && c.get(c.lx, y + 2, c.lz) === 0) c.set(c.lx, y + 2, c.lz, n.leaves, false);
    return true;
  },
};
function flowerPool(seed, kind, climate) {
  const tb = Math.round((climate.temp || 0) * 3), hb = Math.round((climate.humid || 0) * 2), magic = kind === 'magical' || (climate.magic || 0) > 0.6;
  const ki = KIND_IDX[kind] ?? (KIND_IDX[kind] = Object.keys(KIND_IDX).length);
  const nk = (((ki * 32 + tb + 16) * 32 + hb + 16) * 2 + (magic ? 1 : 0));
  let ps = pools.get(seed);
  if (!ps) { ps = new Map(); pools.set(seed, ps); }
  let p = ps.get(nk);
  if (p) return p;
  const key = `${seed}|${kind}|${tb}|${hb}|${magic}`;
  const t = tb / 3, h = hb / 2;
  const scored = FLOWERS.filter(f => !f.magic || magic).map(f => [Math.abs(f.temp - t) + Math.abs(f.humid - h) * 0.5 + (f.magic ? -1 : 0) + mulberry(seedFromString(key + f.name))() * 0.6, f]);
  scored.sort((a, b) => a[0] - b[0]);
  p = scored.slice(0, kind === 'meadow' || magic ? 14 : 9).map(e => e[1]);
  ps.set(nk, p);
  return p;
}
function tuftPalette(kind, climate, sc) {
  if (kind === 'ash' || kind === 'blight' || (climate.blight || 0) > 0.35) return 'ash';
  return sc === 'snowy' || (climate.temp || 0) < -0.45 ? 'frost' : kind === 'savanna' || kind === 'badlands' || (climate.humid || 0) < -0.35 ? 'dry' : kind === 'meadow' || kind === 'plains' ? 'meadow' : 'lush';
}

// ---- wild crops (WP3 crop blocks, resolved lazily: content registers after flora)
function cropFor(kind, climate, h) {
  const t = climate.temp || 0;
  const list = kind === 'rainforest' ? ['melon'] : kind === 'savanna' ? ['wheat', 'wheat', 'melon'] : kind === 'taiga' ? ['potatoes', 'bramble'] :
    kind === 'forest' || kind === 'birch' || kind === 'dark' ? ['carrots', 'potatoes', 'bramble', 'bramble', 'pumpkin'] :
    kind === 'swamp' ? ['bramble'] : t > 0.25 ? ['wheat', 'beetroots', 'carrots', 'pumpkin'] : t < -0.1 ? ['potatoes', 'wheat', 'carrots'] : ['wheat', 'carrots', 'potatoes', 'beetroots', 'pumpkin'];
  return list[Math.floor(h * list.length * 0.9999)];
}
function cropBlock(name, r) {
  if (name === 'pumpkin') return BY_NAME.pumpkin;
  if (name === 'melon') return BY_NAME.melon;
  if (name === 'bramble') return BY_NAME['bramble_bush_' + (r < 0.5 ? 3 : 2)] ?? PLANTS.berry_bush;
  return BY_NAME[`${name}_${r < 0.6 ? 3 : 2}`];
}

// patch centres: grid-free candidates (hash < PMAX) within 7 of the column; nearest by warped distance
function patchHere(wx, wz, s, b) {
  let best = null, bd = 1, warp = -1;
  for (let i = 0; i < b.patches.length; i++) {
    const p = b.patches[i], dx = p.x - wx, dz = p.z - wz;
    if (dx < -7 || dx > 7 || dz < -7 || dz > 7) continue;
    if (warp < 0) warp = vnoise(wx / 3.1, wz / 3.1, s + 35);
    const d = (Math.sqrt(dx * dx + dz * dz) + (((warp + p.t * 0.6) % 1) - 0.5) * 2.2) / p.R;
    if (d < bd) { bd = d; best = p; }
  }
  if (!best) return null;
  PH.x = best.x; PH.z = best.z; PH.t = best.t; PH.u = best.u; PH.d = bd;
  return PH;
}
const PH = { x: 0, z: 0, t: 0, u: 0, d: 0 };
const PATHK = [0, 0.3, 0.65, 1], PDENS = { flower: 0.78, crop: 0.5, tallgrass: 0.8, berry: 0.45, fern: 0.65, mushroom: 0.32, glow: 0.45 };
const ROLL = { acc: 0, r: 0 };
const rollP = p => { ROLL.acc += p || 0; return ROLL.r < ROLL.acc; };
const PATCH = {   // type weights per kind: [flower, crop, tallgrass, berry, fern, mushroom, reeds-free]
  meadow: { flower: 8, crop: 0.7, tallgrass: 1.5, berry: 0.3 }, plains: { flower: 4, crop: 1, tallgrass: 2.5, berry: 0.3 },
  forest: { flower: 1.2, crop: 0.4, tallgrass: 0.6, berry: 0.8, fern: 3, mushroom: 1.5 }, birch: { flower: 1.5, crop: 0.3, tallgrass: 0.6, berry: 0.6, fern: 2, mushroom: 0.8 },
  dark: { fern: 3, mushroom: 3, berry: 0.3 }, taiga: { flower: 0.6, crop: 0.3, berry: 1.2, fern: 3, mushroom: 1.5 },
  tundra: { flower: 0.8, berry: 0.3 }, savanna: { flower: 0.6, crop: 0.5, tallgrass: 4 }, swamp: { flower: 0.3, berry: 0.8, fern: 1.5, mushroom: 1.5, tallgrass: 1 },
  rainforest: { flower: 1, crop: 0.4, fern: 4, mushroom: 1, tallgrass: 1 }, magical: { flower: 4, fern: 2, mushroom: 1.5, glow: 3 },
  peaks: { flower: 0.4 }, badlands: {}, desert: {}, beach: {}, water: {},
};
function pickType(W, t) { let tot = 0; for (const k in W) tot += W[k]; let q = t * tot; for (const k in W) { q -= W[k]; if (q <= 0) return k; } return null; }

// Per-chunk ground pattern: the 256 column samples, water flags and the low-frequency noise fields
// (cover 46, bare 11, grass 7) on a coarse lattice with bilinear interpolation, computed once per chunk
// instead of per column. Needs ctx.sample (worldgen and the test harness both give it).
const CH = { ox: NaN, oz: NaN, s: 0, f: null, smp: new Array(256), wf: new Uint8Array(256), path: new Uint8Array(256), cov: new Float32Array(256), bare: new Float32Array(256), gn: new Float32Array(256) };
function lattice(out, ox, oz, sp, sc, seed) {
  const n = 16 / sp + 1, L = new Float32Array(n * n);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) L[j * n + i] = wnoise(ox + i * sp, oz + j * sp, sc, seed);
  for (let z = 0; z < 16; z++) for (let x = 0; x < 16; x++) {
    const i = (x / sp) | 0, j = (z / sp) | 0, u = (x - i * sp) / sp, v = (z - j * sp) / sp, a = L[j * n + i], b = L[j * n + i + 1], c = L[(j + 1) * n + i], d = L[(j + 1) * n + i + 1];
    out[z * 16 + x] = a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  }
}
function chunkPattern(ctx, s) {
  const f = ctx.sample || ctx.column;
  if (!f) return null;
  const ox = ctx.wx - ctx.lx, oz = ctx.wz - ctx.lz;
  if (CH.ox === ox && CH.oz === oz && CH.s === s && CH.f === f) return CH;
  CH.ox = ox; CH.oz = oz; CH.s = s; CH.f = f;
  for (let z = 0; z < 16; z++) for (let x = 0; x < 16; x++) {
    const o = f(ox + x, oz + z), v = o ? (o._fl || norm(o, ctx)) : sampleAt(ctx, ox + x, oz + z);
    CH.smp[z * 16 + x] = v; CH.wf[z * 16 + x] = v.water > v.y ? 1 : 0;
  }
  // distance to trodden ground (roads, paths, settlements) inside the chunk, capped at 3: grass thins toward it
  const P = CH.path; P.fill(3);
  for (let i = 0; i < 256; i++) if (CH.smp[i].block === TRODDEN()) P[i] = 0;
  for (let pass = 0; pass < 3; pass++) for (let z = 0; z < 16; z++) for (let x = 0; x < 16; x++) {
    const i = z * 16 + x; let m = P[i];
    if (x > 0 && P[i - 1] + 1 < m) m = P[i - 1] + 1; if (x < 15 && P[i + 1] + 1 < m) m = P[i + 1] + 1;
    if (z > 0 && P[i - 16] + 1 < m) m = P[i - 16] + 1; if (z < 15 && P[i + 16] + 1 < m) m = P[i + 16] + 1;
    P[i] = m;
  }
  lattice(CH.cov, ox, oz, 4, 46, s + 3); lattice(CH.bare, ox, oz, 4, 11, s + 66); lattice(CH.gn, ox, oz, 2, 7, s + 67);
  return CH;
}
let TROD = -1;
const TRODDEN = () => (TROD >= 0 ? TROD : (TROD = BY_NAME.trodden_path ?? 0));
const coverG = (P, g) => g < P.glade ? 1 : Math.max(0, 1 - (g - P.glade) / 0.13);

// sugar cane density by biome kind (chance per bank column inside a stand)
const CANE_P = { swamp: 0.6, mangrove: 0.5, riparian: 0.55, oasis: 0.55, rainforest: 0.35, sparse_jungle: 0.35, bamboo: 0.35, beach: 0.3, plains: 0.3, meadow: 0.3, savanna: 0.3, desert: 0.35, forest: 0.2, birch: 0.2, flower_forest: 0.25, cherry: 0.2, badlands: 0.25, wooded_badlands: 0.25 };
let REEDS = -1;
const B_REEDS = () => (REEDS >= 0 ? REEDS : (REEDS = BY_NAME.reeds ?? 0));
// classic rule: water right beside the ground block, at its level (a bank), in one of the 4 directions
function besideWater(ctx, C, lx, lz, wx, wz, h) {
  for (let k = 0; k < 4; k++) {
    const dx = N4[k][0], dz = N4[k][1], x2 = lx + dx, z2 = lz + dz;
    const o = C && x2 >= 0 && x2 < 16 && z2 >= 0 && z2 < 16 ? C.smp[z2 * 16 + x2] : sampleAt(ctx, wx + dx, wz + dz);
    if (o && o.water > o.y && o.water >= h && o.y < h) return true;
  }
  return false;
}
const N4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];
function placeGround(ctx, W, T) {
  const { wx, wz, lx, lz, surfaceY } = ctx, s = W.s, shade = T.shade;
  const climate = ctx.climate || {}, y = surfaceY + 1;
  const above = ctx.get(lx, y, lz);
  const r = hash3(wx, 77, wz, s), r2 = hash3(wx, 78, wz, s), r3 = hash3(wx, 79, wz, s);
  const C = chunkPattern(ctx, s), ci = lz * 16 + lx;
  let soft;
  if (C) {   // jittered biome probe inside this chunk (dithered borders), from the chunk's samples
    const jx = Math.min(15, Math.max(0, lx + Math.round((hash3(wx, 41, wz, s) - 0.5) * 14))), jz = Math.min(15, Math.max(0, lz + Math.round((hash3(wx, 42, wz, s) - 0.5) * 14)));
    soft = C.smp[jz * 16 + jx];
  } else soft = softSample(ctx, wx, wz, s);
  const kind = effectiveKind(soft.biome, soft.climate), P = profile(kind), g = P.ground || {};
  if (BLOCKS[above] && BLOCKS[above].liquid) {
    if (!g.lily || r > g.lily * (0.4 + wnoise(wx, wz, 6, s + 61))) return;
    let top = y, k = 0;
    while (k < 3 && BLOCKS[ctx.get(lx, top, lz)]?.liquid) { top++; k++; }
    if (k < 3 && ctx.get(lx, top, lz) === 0) ctx.set(lx, top, lz, PLANTS.lily_pad, false);
    return;
  }
  if (above !== 0) return;
  const sc = surfClass(ctx.surfaceBlock), sea = ctx.sea ?? SEA_DEFAULT;
  CUR.ctx = ctx; CUR.y = y;
  const put = cput, put2 = cput2;   // module-level (no per-column closures): same writes as the old local put / put2
  // water nearby (shores get reeds, lush grass, crops)
  let wet = ctx.water > surfaceY;
  if (!wet && C) {
    for (let k = 0; k < 4; k++) { const x2 = Math.min(15, Math.max(0, lx + WET_PROBES[k][0])), z2 = Math.min(15, Math.max(0, lz + WET_PROBES[k][1])); if ((x2 !== lx || z2 !== lz) && C.wf[z2 * 16 + x2]) { wet = true; break; } }
  } else if (!wet && (ctx.sample || ctx.column)) {   // probes clamped into this chunk: no extra terrain evaluation
    const bx = wx - lx, bz = wz - lz;
    for (const [dx, dz] of WET_PROBES) {
      const px2 = Math.min(bx + 15, Math.max(bx, wx + dx)), pz2 = Math.min(bz + 15, Math.max(bz, wz + dz));
      if (px2 === wx && pz2 === wz) continue;
      const o = sampleAt(ctx, px2, pz2); if (o.water > o.y) { wet = true; break; }
    }
  }
  // sugar cane (Leif: "if books are so common then sugar cane should be common"): classic placement, on
  // grass / dirt / sand / mud beside water at the same level, 1-4 tall; dense stands in wetlands, patches
  // along rivers, lakes and beaches
  if (wet && (sc === 'fertile' || sc === 'sandy' || ctx.surfaceBlock === BY_NAME.gravel) && B_REEDS() && !(climate.temp < -0.55)) {   // gravel: our river banks (worldgen grows cane there too)
    const CANE = CANE_P[kind] ?? 0.12, pn = wnoise(wx, wz, 7, s + 71);
    const wetland = CANE >= 0.5;   // swamps, riparian woods, oases: stands nearly everywhere along the water
    if (r2 < CANE * (pn > (wetland ? 0.2 : 0.35) ? 1 : wetland ? 0.45 : 0.15) && besideWater(ctx, C, lx, lz, wx, wz, surfaceY)) {
      const k = 1 + Math.floor(hash3(wx, 72, wz, s) * hash3(wx, 73, wz, s) * 3.999);   // mostly 1-2, sometimes 3-4
      let n = 0; while (n < k && ctx.get(lx, y + n, lz) === 0) n++;
      for (let i = 0; i < n; i++) ctx.set(lx, y + i, lz, B_REEDS(), false);
      if (n) return;
    }
  }
  const shore = wet && surfaceY <= sea + 2;
  if (shore && (sc === 'fertile' || sc === 'sandy') && (g.reeds || kind === 'plains' || kind === 'forest' || kind === 'meadow' || kind === 'savanna')) {
    const rn = wnoise(wx, wz, 4, s + 63);
    if (rn > 0.5 && r < 0.75) { const c = r2 < 0.45 ? put2(PLANTS.cattail, PLANTS.cattail_top) : put(r2 < 0.8 ? PLANTS.rush : PLANTS.tuft_lush_tall); return; }
  }
  // ---- tree/ground transitions (composable rules, see transitions.js)
  const magic0 = kind === 'magical' || (climate.magic || 0) > 0.6;
  const P0 = profile(kind), cov0 = C ? coverG(P0, C.cov[ci]) : cover(P0, wx, wz, s);
  const nr = T.near, info = INFO;   // reused objects: no per-column allocation
  info.kind = kind; info.sc = sc; info.magic = magic0; info.wet = wet; info.shade = !!shade; info.canopies = T.canopies; info.near = nr; info.climate = climate; info.compose = ctx.compose || null;
  info.t = nr ? 1 - T.nd / nr.reach : -1; info.rim = nr ? T.nd - nr.reach : 99; info.edge = cov0 > 0.12 && cov0 < 0.88 && P0.density > 0.2;
  for (let k = 0; k < 6; k++) info.h[k] = hash3(wx, 81 + k, wz, s);
  const api = API;
  CUR.ctx = ctx; CUR.y = y; CUR.kind = kind; CUR.climate = climate;
  const rules = ctx.transitions || TRANSITIONS;
  for (let k = 0; k < rules.length; k++) { const t = rules[k]; if (t.stage === 'surface' && t.test(info)) t.apply(info, api); }
  for (let k = 0; k < rules.length; k++) { const t = rules[k]; if (t.stage === 'ground' && t.test(info) && t.apply(info, api)) return; }
  const gF = grassFactor(info), uF = understoryFactor(info);
  if (sc === 'sandy' || sc === 'barren') {
    const dn = wnoise(wx, wz, 9, s + 64);
    if (g.desert && r < g.desert * 2.2 * dn) put(r2 < 0.55 ? PLANTS.dead_bush : r2 < 0.85 ? PLANTS.desert_sage : PLANTS.prickly_pear);
    else if (sc === 'barren' && g.grass && r < g.grass * 0.15 * dn) put(PLANTS.tuft_dry_short);
    return;
  }
  if (sc === 'snowy') {
    const dn = wnoise(wx, wz, 8, s + 65);
    if (g.lichen && r < g.lichen * 2 * dn) put(PLANTS.frost_lichen);
    else if (r < (g.grass || 0) * 0.5 * dn) put(r2 < 0.7 ? PLANTS.tuft_frost_short : PLANTS.tuft_frost_mid);
    else if (r3 < 0.002) { const pool = flowerPool(ctx.seed, kind, climate); const f = pool[Math.floor(r2 * pool.length)]; if (f && !f.tall) put(f.id); }
    return;
  }
  // ---- fertile ground
  const magic = kind === 'magical' || (climate.magic || 0) > 0.6;
  const h01 = Math.max(0, Math.min(1, ((climate.humid || 0) + 1) / 2));
  const cov = cov0, edge = info.edge;
  const sun = !shade;
  // bare ground patches: more where it is dry
  const bareT = kind === 'meadow' ? 0.05 : 0.08 + (1 - h01) * 0.2 - (wet ? 0.08 : 0);
  if ((C ? C.bare[ci] : wnoise(wx, wz, 11, s + 66)) < bareT) { if (r < 0.03) put(PLANTS.tuft_dry_short); return; }
  // grass coverage roll (reused to set flowers into grass)
  const gn = C ? C.gn[ci] : wnoise(wx, wz, 7, s + 67);
  // ground cover: short tufts on most grass, taller where it is moist or the noise peaks, thinning to bare
  // ground within 3 blocks of trodden paths and in deep shade (grassFactor)
  const pathK = C ? PATHK[C.path[ci]] : 1;
  const gcov = Math.min(0.97, (0.4 + 1.2 * (g.grass || 0.2)) * (0.6 + 0.45 * h01 + (wet ? 0.2 : 0)) * gF * (0.75 + 0.5 * gn) * (edge ? 1.15 : 1)) * pathK;
  const grassy = r3 < gcov;
  const pal = tuftPalette(kind, climate, sc);
  // 1. rare singular flowers anywhere in the sun
  if (sun && r < 0.0014) {
    const all = FLOWERS.filter(f => !f.magic || magic), f = all[Math.floor(r2 * all.length)];
    if (f.tall) put2(f.id, f.top); else put(grassy ? (compoundOf(f.id, grassFor(f)) || f.id) : f.id);
    return;
  }
  // 2. patches (flowers, wild crops, tall grass, berries, ferns, mushrooms, glow flora)
  const ph = patchHere(wx, wz, s, T.block);
  if (ph) {
    const type = pickType(PATCH[kind] || PATCH.plains, ph.t);
    const fall = 1 - ph.d * ph.d;
    const habit = type === 'fern' || type === 'mushroom' ? (shade ? 1 : 0.35) : type === 'glow' ? 1 : (shade ? 0.15 : 1);
    const dens = PDENS[type] || 0;
    if (type && r < dens * fall * habit) {
      if (type === 'flower') {
        const pool = flowerPool(ctx.seed, kind, climate);
        let f = pool[Math.floor(ph.u * pool.length * 0.9999)];
        if (g.mixed && wnoise(wx, wz, 40, s + 23) < g.mixed * 0.6 && r2 < 0.3) f = pool[Math.floor(r2 / 0.3 * pool.length * 0.9999)];
        if (f.tall) { if (grassy) { const b = compoundOf(f.id, PLANTS[/plume|sun/.test(f.name) ? 'tallgrass_golden' : 'tallgrass_lush']); if (b) return put2(b, BLOCKS[b].pair); } return put2(f.id, f.top); }
        const clump = CLUMPS.find(c => c[0] === f.id || c[1] === f.id);
        if (clump && r2 < 0.25) return put(clump[2]);
        return put(grassy ? (compoundOf(f.id, grassFor(f)) || f.id) : f.id);
      }
      if (type === 'crop') { const c = cropFor(kind, climate, ph.u); if ((c === 'pumpkin' || c === 'melon') && r > dens * fall * 0.3) return grassy ? put(PLANTS[`tuft_${pal}_short`]) : undefined; return put(cropBlock(c, r2)); }
      if (type === 'tallgrass') { const tg = kind === 'savanna' ? 'golden' : 'lush'; return r2 < 0.55 ? put2(PLANTS['tallgrass_' + tg], PLANTS[`tallgrass_${tg}_top`]) : put(PLANTS[`tuft_${pal}_tall`]); }
      if (type === 'berry') return put(r2 < 0.6 ? (cropBlock('bramble', r3) || PLANTS.berry_bush) : PLANTS.berry_bush);
      if (type === 'fern') {
        const f = magic && ph.u < 0.4 ? PLANTS.glowfern : kind === 'taiga' && ph.u < 0.5 ? PLANTS.bracken : PLANTS.fern;
        if (shade && r2 < 0.12) { const m = compoundOf(f, f === PLANTS.glowfern ? PLANTS.glowshroom : f === PLANTS.bracken ? PLANTS.ink_cap : PLANTS.tan_cap); if (m) return put(m); }
        return put(grassy && f !== PLANTS.glowfern ? (compoundOf(f, f === PLANTS.bracken ? PLANTS.tuft_dry_short : PLANTS.tuft_lush_short) || f) : f);
      }
      if (type === 'mushroom') {
        const list = magic ? [PLANTS.glowshroom, PLANTS.violet_glowcap] : [PLANTS.tan_cap, PLANTS.spotted_toadstool, PLANTS.ink_cap, PLANTS.chanterelle];
        return put(list[Math.floor(ph.u * list.length * 0.9999)]);
      }
      if (type === 'glow') return put([PLANTS.glowfern, PLANTS.crystal_sprout, PLANTS.glow_moss, PLANTS.glowshroom][Math.floor(ph.u * 3.9999)]);
    }
  }
  // 3. scattered understory: shade-tolerant ferns/mushrooms/moss under canopy, shrubs on edges
  ROLL.acc = 0; ROLL.r = r;
  const roll = rollP;
  if (roll((g.mush || 0) * uF)) return put(magic && r2 < 0.5 ? PLANTS.glowshroom : [PLANTS.spotted_toadstool, PLANTS.tan_cap, PLANTS.ink_cap, PLANTS.chanterelle][Math.floor(r2 * 4)]);
  if (roll((g.moss || 0) * uF)) return put(magic ? PLANTS.glow_moss : PLANTS.moss_carpet);
  if (roll((g.fern || 0) * Math.max(0.5, uF))) return put(magic && r2 < 0.4 ? PLANTS.glowfern : PLANTS.fern);
  if (roll((g.bracken || 0) * Math.max(0.6, uF * 0.8))) return put(PLANTS.bracken);
  if (roll((g.bush || 0) * (edge ? 4 : 1) + (edge ? 0.004 : 0))) return put(r2 < 0.5 ? PLANTS.berry_bush : r2 < 0.8 ? PLANTS.blossom_shrub : PLANTS.dry_shrub);
  if (roll((g.leafBush || 0) * (edge ? 3 : 1))) return put((FAMILY.linden || FAMILIES[0]).leaves);
  if (magic && roll(g.glow || 0.015)) return put([PLANTS.glowfern, PLANTS.crystal_sprout, PLANTS.glow_moss][Math.floor(r2 * 3)]);
  // 4. grass: coverage varies with humidity, shade and a clumpy noise; tall where the noise peaks
  if (!grassy) return;
  if (sun && (g.tall || wet) && gn > 0.72 && r2 < (g.tall || 0.04) * 4 + (wet ? 0.15 : 0)) {
    const tg = g.tallPal === 'golden' ? 'golden' : 'lush';
    return put2(PLANTS['tallgrass_' + tg], PLANTS[`tallgrass_${tg}_top`]);
  }
  const hh = gn + (r2 - 0.5) * 0.5 + (h01 - 0.5) * 0.3 + (wet ? 0.15 : 0) - (C ? (3 - C.path[ci]) * 0.12 : 0);   // taller where moist, short by paths
  if (pal === 'ash') return put(kind === 'ash' || r2 < 0.6 ? PLANTS.ashen_tuft : PLANTS.tuft_dry_short);
  const tuft = PLANTS[`tuft_${pal}_${hh < 0.45 ? 'short' : hh < 0.78 ? 'mid' : 'tall'}`];
  if (r2 < 0.12) {   // two grasses in one cell
    const mix = pal === 'lush' ? compoundOf(PLANTS.tuft_lush_mid, PLANTS.tuft_meadow_short) : pal === 'dry' ? compoundOf(PLANTS.tuft_dry_mid, PLANTS.tuft_lush_short) : pal === 'frost' ? compoundOf(PLANTS.tuft_frost_mid, PLANTS.tuft_lush_short) : compoundOf(PLANTS.tuft_meadow_tall, PLANTS.tuft_dry_short);
    if (mix) return put(mix);
  }
  put(tuft);
}

let LASTW = null, LASTB = null;
export function plantColumn(ctx) {
  if (globalThis.__FLORA_OFF) return;
  if (!LEAFY || BLOCKS.length !== tablesLen) { tables(); tablesLen = BLOCKS.length; }
  if (ctx.dim !== undefined && ctx.dim !== 0 && ctx.dim !== 'overworld') return;
  const dim = ctx.dim ?? 0;
  const W = LASTW && LASTW.seed === ctx.seed && LASTW.dim === dim && LASTW.w.n <= 60000 ? LASTW.w : (LASTW = { seed: ctx.seed, dim, w: world(ctx.seed, dim) }).w;   // caches are pure: a held world stays valid
  const bx = ctx.wx >> 4, bz = ctx.wz >> 4;   // = Math.floor(w / BS); a block is a pure function of the world, so a held one stays valid
  const b = LASTB && LASTB.w === W && LASTB.bx === bx && LASTB.bz === bz ? LASTB.b : (LASTB = { w: W, bx, bz, b: blockOf(ctx, W, ctx.wx, ctx.wz) }).b;
  const tinfo = writeTrees(ctx, W, b);
  tinfo.block = b;
  placeGround(ctx, W, tinfo);
}

// ---- LOD canopy tint
const avgCache = new Map();
const VANILLA = { oak: [0.2, 0.44, 0.14], birch: [0.31, 0.53, 0.21], pine: [0.13, 0.33, 0.23] };   // = textures.js TINT_PLAN (deep greens)
function leafColour(name) {
  let c = avgCache.get(name);
  if (c) return c;
  if (VANILLA[name]) c = VANILLA[name];
  else if (name.startsWith('cap_')) c = name === 'cap_red' ? [0.78, 0.2, 0.18] : name === 'cap_glow' ? [0.3, 0.85, 0.95] : [0.6, 0.45, 0.3];
  else {
    const p = FLORA_PAINTERS[name + '_leaves'];
    const img = new Uint8ClampedArray(1024);
    let r = 0, g = 0, b = 0, n = 0;
    if (p) { p(img, mulberry(seedFromString(name + '_leaves'))); for (let i = 0; i < 1024; i += 4) if (img[i + 3] > 20) { r += img[i]; g += img[i + 1]; b += img[i + 2]; n++; } }
    c = n ? [r / n / 255, g / n / 255, b / n / 255] : [0.3, 0.6, 0.2];
  }
  avgCache.set(name, c);
  return c;
}
const kindTints = new Map();
export function lodTint(biome, x, z) {
  const kind = biomeKind(biome);
  let t = kindTints.get(kind);
  if (!t) {
    const P = PROFILES[kind] || PROFILES.default, fams = [];
    for (const [w, sh, list] of P.trees) for (const f of list) fams.push([w / list.length, leafColour(f)]);
    t = fams.length ? fams : [[1, [0.45, 0.62, 0.3]]];
    kindTints.set(kind, t);
  }
  if (!t.base) {   // weighted mean canopy colour of the biome's templates
    let W = 0; const m = [0, 0, 0];
    for (const [w, c] of t) { W += w; m[0] += c[0] * w; m[1] += c[1] * w; m[2] += c[2] * w; }
    t.base = m.map(v => v / W); t.W = W;
  }
  if (t.length === 1) return t[0][1].slice();
  // groves: lean toward one family picked (by weight) from low-frequency position noise
  let n = vnoise(x / 48, z / 48, 991) * t.W, b = t[t.length - 1][1];
  for (const [w, c] of t) { n -= w; if (n <= 0) { b = c; break; } }
  const a = t.base, k = 0.35;
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
}

// LOD sections (src/lod/secgen.js): the leaves / log blocks of a biome's forest families, [[weight, block id]] / id
export function lodLeaves(biome) {
  const P = PROFILES[biomeKind(biome)] || PROFILES.default, out = [];
  for (const [w, , list] of P.trees) for (const f of list) { const id = BY_NAME[f + '_leaves']; if (id !== undefined) out.push([w / list.length, id]); }
  return out;
}
export function lodLog(biome) {
  const P = PROFILES[biomeKind(biome)] || PROFILES.default;
  let best = 0, bw = -1;
  for (const [w, , list] of P.trees) for (const f of list) { const id = BY_NAME[f + '_log']; if (id !== undefined && w / list.length > bw) { bw = w / list.length; best = id; } }
  return best;
}

// ---- LOD canopy: typical crown-top height above ground and canopy cover of a biome's forest, matching
// the tree system (mature heights per crown shape, giants weighted in). For far terrain (lodSample):
// lift forest tiles by h * cover and tint with lodTint so far forests have the height of near ones.
const SHAPE_H = { round: 16, giant: 34, weeping: 12, spiral: 16, dead: 9, conical: 21, columnar: 18, layered: 16, umbrella: 12, bottle: 10, palm: 14, mushroom: 10, shrub: 2, conical_giant: 39, spiral_giant: 33, bottle_giant: 17 };
const canopyCache = new Map();
export function lodCanopy(biome) {
  const kind = biomeKind(biome);
  let c = canopyCache.get(kind);
  if (!c) {
    const P = PROFILES[kind] || PROFILES.default;
    let W = 0, H = 0;
    for (const [w, sh] of P.trees) { W += w; H += w * (SHAPE_H[sh] || 12); }
    let h = W ? H / W : 0;
    if (P.giants && P.giants.length && P.giant) { let gw = 0, gh = 0; for (const [w, sh] of P.giants) { gw += w; gh += w * (SHAPE_H[sh] || 30); } h += (gh / gw - h) * Math.min(0.35, P.giant * 0.5); }
    c = { h: Math.round(h * 13) / 10, cover: Math.min(1, P.density * 1.15) };   // x1.3: crown above the trunk height (measured: forest canopy tops ~21)
    canopyCache.set(kind, c);
  }
  return c;
}

// test hook: drop every flora cache (tree anchors, pooled models, pools) - used by benchmarks
export function resetFloraCaches(keepPool) { worlds.clear(); LASTW = LASTB = null; if (!keepPool) POOL.clear(); pools.clear(); }

// ---- composition renderer: flora elements of scenes (src/terrain/compose)
//   bloom_glade: a flower glade (one dominant colour + a second, densest at the centre)
//   dead_grove : charred snags and stumps in the core (the blight around it comes through climate.blight)
export const FLORA_RENDERER = {
  build(cv, el, scene, gen) {
    const s = seedFromString(String(gen.seed ?? 1)) + (el.id | 0) * 7919, R = el.r || 8;
    for (let z = el.z - R; z <= el.z + R; z++) for (let x = el.x - R; x <= el.x + R; x++) {
      if (!cv.in(x, z)) continue;
      const d = Math.hypot(x - el.x, z - el.z) / R;
      if (d > 1) continue;
      const c = gen.col(x, z); if (c.water >= 0 && c.water > c.h) continue;
      const y = c.h + 1, h = hash3(x, 91, z, s);
      if (el.name === 'bloom_glade') {
        if (h > 0.75 * (1 - d * d) + 0.05) continue;
        const pool = flowerPool(gen.seed ?? 1, 'meadow', { temp: c.T ?? 0, humid: c.Hm ?? 0, magic: c.magic ?? 0 });
        const main = pool[Math.floor(hash3(el.x, 92, el.z, s) * pool.length * 0.9999)], alt = pool[Math.floor(hash3(el.x, 93, el.z, s) * pool.length * 0.9999)];
        const f = hash3(x, 94, z, s) < 0.75 - d * 0.3 ? main : alt;
        if (!f) continue;
        if (f.tall) { cv.add(x, y, z, f.id); if (cv.get(x, y, z) === f.id) cv.add(x, y + 1, z, f.top); }
        else cv.add(x, y, z, compoundOf(f.id, grassFor(f)) || f.id);
      } else if (el.name === 'dead_grove') {
        if (d > 0.7 || h > 0.035) continue;
        const log = PLANTS.charred_log, H = 1 + Math.floor(hash3(x, 95, z, s) * (d < 0.35 ? 5 : 2));
        for (let k = 0; k < H; k++) cv.add(x, y + k, z, log);
      }
    }
  },
};
