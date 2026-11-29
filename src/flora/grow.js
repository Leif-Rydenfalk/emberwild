// Tree builder: turns a TreeSpecies (pure parameters, see species.js) + rng into a voxel model in
// anchor-local coordinates. Trunks, limbs and leaf clusters come from arbor.js (turtle growth per crown
// archetype); this file adds roots (surface roots, buttresses, boulders), the settle pass (no floating
// wood or leaves: every log reaches the ground, every leaf is within 6 leaf steps of a log, the leaf-decay
// rule), decorations (vines, willow curtains, fruit, shelf fungi, moss, mushrooms at the roots, hollows)
// and ground features (fallen logs lying along their axis, stumps, mossy boulders). Models are clipped to
// |dx|,|dz| <= ext (EXTENT trees, GEXTENT giants, UEXTENT understory) so a column only scans anchors
// within that radius.
import { BLOCKS } from '../blocks.js';
import { growArbor, settleAxes } from './arbor.js';
import { orientedId } from '../orient.js';
import { UNDER } from './litter.js';
import { FRUIT_OF, BLOSSOM_OF } from './interact.js';

export const EXTENT = 10, GEXTENT = 15, UEXTENT = 5;
const P_DECO = 1, P_LEAF = 2, P_LOG = 4;
// key: y (12+ bits, offset 32) | x (6 bits) | z (6 bits): |x|,|z| <= 31
const K = (x, y, z) => ((y + 32) << 12) | ((x + 32) << 6) | (z + 32);
const KY = k => (k >> 12) - 32, KX = k => ((k >> 6) & 63) - 32, KZ = k => (k & 63) - 32;

// Model storage: one shared scratch grid indexed by the key (models are built one at a time, synchronously),
// with Map semantics (insertion order, set keeps the position, delete + set appends) so every pass
// iterates exactly as a Map would. freeze() hands out a compact ordered snapshot and clears the grid.
const GRID_N = 160 << 12;   // y + 32 < 160
const GV = new Int32Array(GRID_N), GSEQ = new Int32Array(GRID_N);
let ORDER = new Int32Array(1 << 14), LIVE = null;
class LiveMap {
  constructor() { this.n = 0; this.size = 0; }
  get(k) { const v = GV[k]; return v ? v : undefined; }
  has(k) { return GV[k] !== 0; }
  set(k, v) {
    if (GV[k] === 0) { if (this.n === ORDER.length) { const o = new Int32Array(ORDER.length * 2); o.set(ORDER); ORDER = o; } GSEQ[k] = this.n; ORDER[this.n++] = k; this.size++; }
    GV[k] = v; return this;
  }
  delete(k) { if (GV[k] === 0) return false; GV[k] = 0; this.size--; return true; }
  *entries() { for (let i = 0; i < this.n; i++) { const k = ORDER[i]; if (GV[k] !== 0 && GSEQ[k] === i) yield [k, GV[k]]; } }
  [Symbol.iterator]() { return this.entries(); }
  *values() { for (const e of this.entries()) yield e[1]; }
  // live keys in order (fast path for the hot passes)
  keys32() { const out = new Int32Array(this.size); let j = 0; for (let i = 0; i < this.n; i++) { const k = ORDER[i]; if (GV[k] !== 0 && GSEQ[k] === i) out[j++] = k; } return out; }
  clear() { for (let i = 0; i < this.n; i++) GV[ORDER[i]] = 0; this.n = 0; this.size = 0; }
}
// frozen model: ordered keys + values; iterates like the Map it was
class FrozenMap {
  constructor(keys, vals) { this.k = keys; this.v = vals; this.size = keys.length; this._m = null; }
  *entries() { const K = this.k, V = this.v; for (let i = 0; i < K.length; i++) yield [K[i], V[i]]; }
  [Symbol.iterator]() { return this.entries(); }
  *values() { yield* this.v; }
  *keys() { yield* this.k; }
  get(k) { if (!this._m) { this._m = new Map(); for (let i = 0; i < this.k.length; i++) this._m.set(this.k[i], this.v[i]); } return this._m.get(k); }
  has(k) { return this.get(k) !== undefined; }
}
class Model {
  constructor(ext = EXTENT) { if (LIVE) LIVE.clear(); this.m = LIVE = new LiveMap(); this.ext = ext; }
  put(x, y, z, id, p) {
    x = Math.round(x); y = Math.round(y); z = Math.round(z);
    const e = this.ext;
    if (x < -e || x > e || z < -e || z > e || y < -24 || y > 127 || !id) return;
    const k = K(x, y, z), o = GV[k];
    if (o !== 0 && (o & 7) >= p) return;
    this.m.set(k, id << 3 | p);
  }
  del(x, y, z) { this.m.delete(K(x, y, z)); }
  has(x, y, z) { return GV[K(x, y, z)] !== 0; }
  get(x, y, z) { const v = GV[K(x, y, z)]; return v ? v : undefined; }
  prio(x, y, z) { return GV[K(x, y, z)] & 7; }
  freeze() {
    const keys = this.m.keys32(), vals = new Int32Array(keys.length);
    for (let i = 0; i < keys.length; i++) vals[i] = GV[keys[i]];
    this.m.clear(); if (LIVE === this.m) LIVE = null;
    return (this.m = new FrozenMap(keys, vals));
  }
}

const rnd = (r, a, b) => a + (b - a) * r();
const rint = (r, a, b) => Math.floor(a + (b - a + 1) * r());

// age classes: sapling, young, mature, old, ancient (place.js rolls one per tree by biome and story)
export const AGES = [['sapling', 0.3], ['young', 0.55], ['mature', 1], ['old', 1.25], ['ancient', 1.5]];
// age: scale a species (0.3 sapling .. 1.5 ancient); returns a shallow clone
export function ageSpecies(S, a) {
  if (a === 1) return S;
  const c = Object.assign({}, S, { trunk: Object.assign({}, S.trunk), branch: Object.assign({}, S.branch), crown: Object.assign({}, S.crown), deco: Object.assign({}, S.deco), age: a });
  const sq = Math.sqrt(a), hs = a < 1 ? 0.25 + 0.75 * a : 1 + (a - 1) * (S.giant ? 0.3 : 0.75);
  c.trunk.h = S.trunk.h.map(v => Math.max(2, Math.round(v * hs)));
  if (a < 0.7 && c.trunk.thick > 1) { c.trunk.thick = 1; c.trunk.roots = 'none'; }
  const slim = S.shape === 'palm' || S.shape === 'columnar' || S.shape === 'shrub' || S.shape === 'mushroom';
  if (a > 1.1 && c.trunk.thick === 1 && !slim) c.trunk.roots = 'flare';
  if (a > 1.4 && c.trunk.thick === 1 && !slim && S.shape !== 'dead') c.trunk.thick = 2;   // ancient: a 2x2 bole
  c.branch.len *= sq; if (a < 0.7) { c.branch.count = Math.max(2, Math.round(S.branch.count * 0.7)); c.branch.depth = Math.min(1, S.branch.depth); }
  c.crown.rx = Math.max(1.2, S.crown.rx * (0.55 + 0.45 * sq)); c.crown.ry = Math.max(1, S.crown.ry * (0.6 + 0.4 * sq));
  if (a < 0.7) c.deco = { vines: 0, fruit: 0, fungi: 0, moss: 0, vineLen: 4 };
  else if (a > 1.1) { const k = a > 1.4 ? 2 : 1; c.deco.moss = Math.max(c.deco.moss || 0, 0.07 * k); c.deco.fungi = Math.max(c.deco.fungi || 0, 0.04 * k); c.deco.vines = Math.max(c.deco.vines || 0, (S.deco.vines ? 0.03 : 0.006) * k); c.deco.mush = 0.25 * k; }
  return c;
}
// opts: { wind: { x, z, k } }  k 0..1 shears the crown downwind and leans the trunk
//       ground(dx, dz) -> ground height relative to the anchor's ground (roots follow terrain)
//       water(dx, dz) -> water surface relative to the anchor's ground, or null (bank roots)
//       rock: true -> a boulder at the base with roots wrapped over it
//       ext: horizontal limit (EXTENT default, GEXTENT giants, UEXTENT understory)
let TERR = null, LEAN = null, ROOTS = true, WIND = null, EXT = EXTENT, WET = 0;
// opts.lean: { x, z, k } lean out (slope) toward x,z; opts.roots === false: trunk/crown only
export function buildModel(S, r, opts) {
  WIND = opts && opts.wind && opts.wind.k > 0.05 ? opts.wind : null;
  TERR = opts && (opts.ground || opts.rock || opts.water) ? opts : null;
  LEAN = opts && opts.lean ? opts.lean : null; ROOTS = !(opts && opts.roots === false);
  EXT = (opts && opts.ext) || (S.giant ? GEXTENT : EXTENT); WET = (opts && opts.wet) || 0;
  try { return buildModelInner(S, r); } finally { WIND = null; TERR = null; LEAN = null; ROOTS = true; EXT = EXTENT; WET = 0; }
}
// roots (+ boulder) only, in the tree's own frame; terrain via opts.ground / water / rock / stone
export function buildRoots(S, r, opts) {
  TERR = opts; const M = new Model((opts && opts.ext) || (S.giant ? GEXTENT : EXTENT));
  try { if (S.trunk.roots === 'buttress') buttress(M, S, r); rootSystem(M, S, r, [0, 0, 0]); } finally { TERR = null; }
  return { m: M.freeze() };
}
const gnd = (x, z) => TERR && TERR.ground ? TERR.ground(Math.round(x), Math.round(z)) : 0;

// buttress fins that follow the terrain (giants, rainforest trees)
function buttress(M, S, r) {
  const T = S.trunk, log = S.rootId || S.log, n = rint(r, 5, 7), rh = rint(r, 4, 7) + (T.thick > 2 ? 2 : 0), off = T.thick === 2 ? 0.5 : 0;
  for (let k = 0; k < n; k++) {
    const a = k / n * 6.283 + r() * 0.6, len = rint(r, 3, 4 + T.thick * 1.5), ex = T.thick / 2 + 0.2;
    for (let s = 0; s <= len; s++) {
      const hh = Math.round((1 - s / len) ** 1.4 * rh);
      const x = off + Math.cos(a) * (ex + s), z = off + Math.sin(a) * (ex + s), g0 = gnd(x, z);
      for (let y = g0 - 2; y <= g0 + hh; y++) M.put(x, y, z, s < 1 || y > g0 + hh - 1 ? S.log : log, P_LOG);
    }
  }
}
// Surface roots: random walks out from the trunk base that hug the terrain, run exposed on the
// downhill side, drop over banks into water, and climb over a boulder when there is one.
function rootSystem(M, S, r, base) {
  const T = S.trunk, age = S.age ?? 1;
  if (S.shape === 'mushroom' || S.shape === 'shrub' || age < 0.5) return;
  const big = T.thick > 1 || age > 1.1 || S.giant, log = S.rootId || S.log;   // root blocks: bark on every face
  const off = T.thick === 2 ? 0.5 : 0, cx0 = base[0] + off, cz0 = base[2] + off;
  // downhill direction and steepness from the ground function
  const gx = gnd(cx0 + 2, cz0) - gnd(cx0 - 2, cz0), gz = gnd(cx0, cz0 + 2) - gnd(cx0, cz0 - 2);
  const steep = Math.min(1, Math.hypot(gx, gz) / 4), dh = Math.atan2(-gz, -gx);
  // water within 6: direction of the nearest wet cell
  let wa = null;
  if (TERR && TERR.water) for (let d = 3; d <= 5 && wa === null; d += 2) for (let k = 0; k < 8; k++) { const a = k * 0.785; const w = TERR.water(Math.round(cx0 + Math.cos(a) * d), Math.round(cz0 + Math.sin(a) * d)); if (w !== null && w !== undefined) { wa = a; break; } }
  // boulder at the base
  const rockH = new Map();
  let rockA = 0;
  if (TERR && TERR.rock && TERR.stone) {
    const ra = (rockA = r() * 6.283), rd = T.thick / 2 + 1.6, bx = cx0 + Math.cos(ra) * rd, bz = cz0 + Math.sin(ra) * rd, R = 1.2 + r() * 0.7, Ry = 1 + r() * 0.8;
    for (let z = -2; z <= 2; z++) for (let x = -2; x <= 2; x++) {
      const X = Math.round(bx) + x, Z = Math.round(bz) + z, d2 = ((X - bx) / R) ** 2 + ((Z - bz) / R) ** 2;
      if (d2 > 1) continue;
      const g0 = gnd(X, Z), top = g0 + Math.round(Ry * Math.sqrt(1 - d2));
      for (let y = g0 - 1; y <= top; y++) M.put(X, y, Z, TERR.stone[(x * 7 + y * 3 + z * 5 + 99) % TERR.stone.length], P_LOG);
      rockH.set(X * 64 + Z, top);
    }
  }
  const surf = (x, z) => { const X = Math.round(x), Z = Math.round(z), rh = rockH.get(X * 64 + Z); return rh !== undefined ? rh + 1 : gnd(X, Z); };
  const n = S.giant ? rint(r, 5, 7) : big ? rint(r, 3, 5) : age > 0.9 ? rint(r, 2, 4) : rint(r, 1, 2);
  for (let k = 0; k < n; k++) {
    let a = k / n * 6.283 + r() * 0.7;
    const toW = wa !== null && k < 3, toR = rockH.size && k === n - 1;
    if (toR) a = rockA + (r() - 0.5) * 0.3;
    else if (toW) a = wa + (r() - 0.5) * 0.6;
    else if (steep > 0.25 && r() < steep) a = dh + (r() - 0.5) * 1.4;
    const L = (big ? rint(r, 3, 4) : age > 0.9 ? rint(r, 2, 3) : rint(r, 1, 2)) + (toW ? 3 : 0) + (steep > 0.4 && Math.cos(a - dh) > 0.3 ? 1 : 0);
    let x = cx0 + Math.cos(a) * (T.thick / 2 + 0.2), z = cz0 + Math.sin(a) * (T.thick / 2 + 0.2), prev = surf(x, z);
    for (let s = 0; s <= L; s++) {
      const gy = surf(x, z), down = Math.cos(a - dh) * steep;
      const exposed = (s === 0 && (big || r() < (T.roots === 'flare' ? 0.8 : 0.35))) || (big && s === 1) || down > 0.35 || rockH.has(Math.round(x) * 64 + Math.round(z)) || r() < 0.08;
      const y = exposed ? gy : s <= (big ? 3 : 1) ? gy - 1 : gy - 2;   // further out the root dives under the soil
      for (let yy = Math.max(Math.min(prev, y), y - 4); yy <= Math.max(prev - 1, y); yy++) M.put(x, yy, z, log, P_LOG);   // drops: banks, rock edges (max 4)
      M.put(x, y, z, log, P_LOG);
      if (exposed) M.put(x, gy - 1, z, log, P_LOG);
      if (big && s === 0) M.put(x - Math.sin(a), y, z + Math.cos(a), log, P_LOG);
      if (toW && TERR.water) { const w = TERR.water(Math.round(x), Math.round(z)); if (w !== null && w !== undefined) { for (let yy = gy - 1; yy <= w; yy++) M.put(x, yy, z, log, P_LOG); break; } }
      prev = y;
      a += (r() - 0.5) * 0.5;
      x += Math.cos(a); z += Math.sin(a);
    }
  }
  // downhill buttress wedge: fill under the trunk to the lowest ground of its footprint
  if (steep > 0.3) {
    const lo = Math.max(-4, Math.min(gnd(cx0 + 1, cz0), gnd(cx0 - 1, cz0), gnd(cx0, cz0 + 1), gnd(cx0, cz0 - 1)));
    for (let y = lo - 1; y < 0; y++) for (let a = 0; a < T.thick; a++) for (let b = 0; b < T.thick; b++) M.put(base[0] + a - (T.thick === 3 ? 1 : 0), y, base[2] + b - (T.thick === 3 ? 1 : 0), log, P_LOG);
  }
}
function buildModelInner(S, r) {
  if (S.age !== undefined && S.age < 0.4 && S.shape !== 'mushroom') return sprout(S, r);
  const M = new Model(EXT);
  if (S.shape === 'mushroom') return mushroom(M, S, r);
  // lean: wind and slopes set the direction, the species its strength
  const env = {};
  if (TERR && TERR.ground) {
    const gx = gnd(2, 0) - gnd(-2, 0), gz = gnd(0, 2) - gnd(0, -2), k = Math.min(1, Math.hypot(gx, gz) / 4);
    if (k > 0.25) { env.az = Math.atan2(-gz, -gx) + (r() - 0.5) * 0.6; env.curve = 0.6; env.leanK = S.trunk.lean + 0.1 * k; }
  }
  if (LEAN) { env.az = Math.atan2(LEAN.z, LEAN.x) + (r() - 0.5) * 0.5; env.curve = 0.6; env.leanK = S.trunk.lean + 0.1 * LEAN.k; }
  if (WIND) { env.az = Math.atan2(WIND.z, WIND.x) + (r() - 0.5) * 0.5; env.leanK = S.trunk.lean + 0.22 * WIND.k; }
  if (WET) env.wet = WET;   // standing in water this deep: prop roots from above the surface down to the bed
  const g = growArbor(M, S, r, env);
  if (WIND) shear(M, WIND, g.top);
  const T = S.trunk;
  if (ROOTS) { if (T.roots === 'buttress') buttress(M, S, r); rootSystem(M, S, r, [0, 0, 0]); }
  hollow(M, S, r, g);
  const dist = settle(M);
  settleAxes(M);   // again on the final wood: roots, hollows and the settle pass add and remove logs after growth
  undersides(M);
  fruiting(M, S, r);
  deco(M, S, r, g, dist);
  return { m: M.freeze(), height: g.height, top: [0, g.top, 0] };
}

// wind: leaves on the windward side thin out, the lee side grows a little (flag trees on coasts/peaks)
function shear(M, W, top) {
  const add = [];
  for (const [k, v] of M.m) {
    if ((v & 7) !== P_LEAF) continue;
    const x = KX(k), y = KY(k), z = KZ(k), s = x * W.x + z * W.z;
    if (s < -1 && ((x * 31 + y * 17 + z * 7) & 7) < 5 * W.k) M.m.delete(k);
    else if (s > 1 && y > top * 0.4 && ((x * 13 + y * 7 + z * 29) & 7) < 3 * W.k) add.push([x + Math.sign(W.x) * (Math.abs(W.x) > 0.4 ? 1 : 0), y - 1, z + Math.sign(W.z) * (Math.abs(W.z) > 0.4 ? 1 : 0), v >> 3]);
  }
  for (const [x, y, z, id] of add) M.put(x, y, z, id, P_LEAF);
}

// old 3x3 boles (and some 2x2) are hollow: a cavity at the base with an opening on one side
function hollow(M, S, r, g) {
  const age = S.age ?? 1, th = g.thick;
  if (S.shape === 'dead' && th === 1 && g.path && r() < 0.35) {   // open stump top
    const p = g.path[g.path.length - 1]; M.del(Math.round(p[0]), Math.round(p[1]), Math.round(p[2]));
    return;
  }
  if (th < 2 || !g.path || !(age > 1.1 || S.giant || S.shape === 'dead') || r() > (th === 3 ? 0.45 : 0.25)) return;
  const h = Math.min(g.path.length - 3, rint(r, 2, th === 3 ? 6 : 3)), a = rint(r, 0, 3), dx = [1, -1, 0, 0][a], dz = [0, 0, 1, -1][a];
  for (let y = 0; y <= h; y++) {
    const p = g.path[y], cx = Math.round(p[0] - g.off), cz = Math.round(p[2] - g.off);
    if (th === 3) { M.del(cx, y, cz); if (y <= 1) M.del(cx + dx, y, cz + dz); }
    else if (y <= 1) M.del(cx + (dx > 0 ? 1 : 0), y, cz + (dz > 0 ? 1 : 0));
  }
}

// the lowest leaf layer of a crown (a leaf with open air below it) takes the darker underside leaves
function undersides(M) {
  if (!UNDER.size) return;
  const keys = M.m.keys32(), U = K(0, -1, 0) - K(0, 0, 0);
  let last = -1, lu = 0;
  for (let i = 0; i < keys.length; i++) {   // reads use the state before any swap (a swap keeps the cell filled)
    const k = keys[i], v = GV[k];
    if ((v & 7) !== P_LEAF || KY(k) < 1 || GV[k + U] !== 0) continue;
    const id = v >> 3; if (id !== last) { last = id; lu = UNDER.get(id) || 0; }
    if (lu) GV[k] = lu << 3 | P_LEAF;
  }
}

// fruit-bearing woods (oak, beech: apples; cherry: cherries) show some ripe fruit on the crown's underside
function fruiting(M, S, r) {
  if (!FRUIT_OF.size || (S.age ?? 1) < 0.9) return;
  const plain = S.leaves && S.leaves[0], fid = FRUIT_OF.get(plain); if (!fid) return;
  // wild fruit trees (orchard species) carry far more fruit, on the underside and the outer sides; one in
  // four is in flower instead (blossom on the top and sides)
  const bl = S.blossom && BLOSSOM_OF.get(plain);
  const keys = M.m.keys32(), U = K(0, -1, 0) - K(0, 0, 0), UP = -U, SX = K(1, 0, 0) - K(0, 0, 0), SZ = 1;
  const pU = S.orchard ? 0.22 : 0.06, pS = S.orchard ? 0.08 : 0;
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i], v = GV[k];
    if ((v & 7) !== P_LEAF) continue;
    const under = GV[k + U] === 0 && BLOCKS[v >> 3]?.underOf, side = GV[k + SX] === 0 || GV[k - SX] === 0 || GV[k + SZ] === 0 || GV[k - SZ] === 0;
    if (bl) { if ((GV[k + UP] === 0 || side) && !under && r() < 0.3) GV[k] = bl << 3 | P_LEAF; continue; }
    if (under ? r() < pU : side && pS && r() < pS) GV[k] = fid << 3 | P_LEAF;
  }
}

// Settle: wood must reach the ground (y <= 0) through wood; leaves must reach wood within 6 leaf steps
// (the leaf-decay rule), so nothing floats and nothing decays the first time a neighbour updates.
// Returns leaf key -> distance to wood.
const N6 = [K(1, 0, 0) - K(0, 0, 0), K(-1, 0, 0) - K(0, 0, 0), K(0, 1, 0) - K(0, 0, 0), K(0, -1, 0) - K(0, 0, 0), K(0, 0, 1) - K(0, 0, 0), K(0, 0, -1) - K(0, 0, 0)];
const MARK = new Int32Array(GRID_N), DIST = new Uint8Array(GRID_N);
let stamp = 0, QA = new Int32Array(1 << 14), QB = new Int32Array(1 << 14);
const DISTV = { get: k => (MARK[k] === stamp + 1 ? DIST[k] : undefined) };
function settle(M) {
  const m = M.m, keys = m.keys32();
  stamp += 2; if (stamp > 2e9) { MARK.fill(0); stamp = 2; }
  const W = stamp, Lf = stamp + 1;   // MARK: W = wood reached from the ground, Lf = leaf within reach
  if (QA.length < keys.length * 2) { QA = new Int32Array(keys.length * 2); QB = new Int32Array(keys.length * 2); }
  let q = QA, nq = QB, qn = 0;
  for (let i = 0; i < keys.length; i++) { const k = keys[i]; if ((GV[k] & 7) === P_LOG && KY(k) <= 0) { MARK[k] = W; q[qn++] = k; } }
  const reached = [];
  while (qn) {
    let nn = 0;
    for (let i = 0; i < qn; i++) { const k = q[i]; reached.push(k); for (let j = 0; j < 6; j++) { const n = k + N6[j]; if (n >= 0 && n < GRID_N && (GV[n] & 7) === P_LOG && MARK[n] !== W) { MARK[n] = W; if (nn >= nq.length) { const t = new Int32Array(nq.length * 2); t.set(nq); nq = t; } nq[nn++] = n; } } }
    const t = q; q = nq; nq = t; qn = nn;
  }
  for (let i = 0; i < keys.length; i++) { const k = keys[i]; if ((GV[k] & 7) === P_LOG && MARK[k] !== W) m.delete(k); }
  let cur = reached;
  for (let d = 1; d <= 6 && cur.length; d++) {
    const nxt = [];
    for (let i = 0; i < cur.length; i++) { const k = cur[i]; for (let j = 0; j < 6; j++) { const n = k + N6[j]; if (n >= 0 && n < GRID_N && (GV[n] & 7) === P_LEAF && MARK[n] !== Lf) { MARK[n] = Lf; DIST[n] = d; nxt.push(n); } } }
    cur = nxt;
  }
  for (let i = 0; i < keys.length; i++) { const k = keys[i]; if (GV[k] !== 0 && (GV[k] & 7) === P_LEAF && MARK[k] !== Lf) m.delete(k); }
  QA = q.length > QA.length ? q : QA; QB = nq.length > QB.length ? nq : QB;
  return DISTV;
}

function deco(M, S, r, g, dist) {
  const D = S.deco, log = S.log, LK = M.m.keys32(), LV = new Int32Array(LK.length);
  for (let i = 0; i < LK.length; i++) LV[i] = GV[LK[i]];
  const H = g.height, age = S.age ?? 1, logName = BLOCKS[log]?.name;
  // willow curtains: strands hang from the crown's underside, leaves while within decay reach, then vine
  if (S.shape === 'weeping' || (S.shape === 'giant' && S.family === 'willow')) {
    const hang = S.crown.hang || 0.6, hl = S.crown.hangLen || 5, r0 = Math.max(1.5, (M.ext - 1) * 0.25);
    for (let i = 0; i < LK.length; i++) {
      const k = LK[i], v = LV[i];
      if ((v & 7) !== P_LEAF) continue;
      const x = KX(k), y = KY(k), z = KZ(k);
      if (M.has(x, y - 1, z) || Math.hypot(x, z) < r0 || r() > hang) continue;
      const L = rint(r, 2, hl + 3), d0 = dist.get(k) || 6;
      for (let s = 1; s <= L && y - s > 1; s++) {
        if (M.has(x, y - s, z)) break;
        if (d0 + s <= 6) M.put(x, y - s, z, v >> 3, P_LEAF); else M.put(x, y - s, z, S.vineId, P_DECO);
      }
    }
  }
  if (!(D.vines || D.fruit || D.fungi || D.moss || D.mush)) return;
  for (let i = 0; i < LK.length; i++) {
    const k = LK[i], v = LV[i];
    if (GV[k] === 0) continue;
    const y = KY(k), x = KX(k), z = KZ(k), p = v & 7;
    if (p === P_LEAF && !M.has(x, y - 1, z)) {
      if (D.vines && r() < D.vines) { const L = rint(r, 1, D.vineLen || 4); for (let s = 1; s <= L && y - s > 0; s++) { if (M.has(x, y - s, z)) break; M.put(x, y - s, z, S.vineId, P_DECO); } }
      else if (D.fruit && r() < D.fruit && y > 3) M.put(x, y - 1, z, S.fruitId, P_DECO);
    } else if (p === P_LOG && BLOCKS[v >> 3] && BLOCKS[v >> 3].name === logName) {
      if (D.moss && y > 1 && !M.has(x, y + 1, z) && r() < D.moss) M.put(x, y + 1, z, S.mossId, P_DECO);
      if (D.fungi && y > 0 && y < H * 0.6 && r() < D.fungi) {
        const s = rint(r, 0, 3), nx = x + [1, -1, 0, 0][s], nz = z + [0, 0, 1, -1][s];
        if (!M.has(nx, y, nz)) M.put(nx, y, nz, S.fungusId, P_DECO);
      }
      // mushrooms between the roots of old trees (ground level, beside the bole)
      if (D.mush && y === 0 && S.mushIds && S.mushIds.length) for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (!M.has(x + dx, 0, z + dz) && r() < D.mush * 0.5) M.put(x + dx, 0, z + dz, S.mushIds[(r() * S.mushIds.length) | 0], P_DECO);
    }
  }
}

// giant mushroom (stem + cap), unchanged look
function mushroom(M, S, r) {
  const T = S.trunk, C = S.crown, H = rint(r, T.h[0], T.h[1]);
  const az = r() * 6.283, lean = T.lean, lx = Math.cos(az), lz = Math.sin(az);
  let top = [0, 0, 0];
  for (let y = -3; y <= H; y++) {
    const t = Math.max(0, y) / H, cx = Math.round(lx * lean * H * t * t), cz = Math.round(lz * lean * H * t * t);
    if (T.thick === 1) M.put(cx, y, cz, S.stemId, P_LOG); else for (let a = 0; a < 2; a++) for (let b = 0; b < 2; b++) M.put(cx + a, y, cz + b, S.stemId, P_LOG);
    top = [cx, y, cz];
  }
  const R = C.rx, ch = C.ry, cy = H + 1, cap = S.capId;
  for (let y = 0; y <= ch; y++) {
    const rr = C.flat ? (y === 0 ? R : y === 1 ? R - 1 : R * 0.5) : R * Math.sqrt(Math.max(0, 1 - (y / (ch + 0.6)) ** 2));
    const ir = rr - 1.2;
    for (let z = -Math.ceil(rr); z <= rr; z++) for (let x = -Math.ceil(rr); x <= rr; x++) {
      const d = Math.hypot(x, z);
      if (d > rr) continue;
      if (y < ch && d < ir && !C.flat) continue;   // hollow dome
      M.put(top[0] + x, cy + y, top[2] + z, cap, P_LOG);
    }
  }
  if (!C.flat) for (let a = 0; a < 6.28; a += 0.4) M.put(top[0] + Math.cos(a) * R, cy - 1, top[2] + Math.sin(a) * R, cap, P_LOG);  // rim
  return { m: M.freeze(), height: H, top };
}

// a sapling: 1-3 logs and a small tuft of its leaves (conifers a tiny cone)
function sprout(S, r) {
  const M = new Model(EXT), h = 1 + (r() < 0.5 ? 1 : 0) + (S.age > 0.34 && r() < 0.5 ? 1 : 0), L = S.leaves[0];
  for (let y = -1; y < h; y++) M.put(0, y, 0, S.log, P_LOG);
  if (!L) return { m: M.freeze(), height: h, top: [0, h, 0] };
  M.put(0, h, 0, L, P_LEAF);
  const cone = S.shape === 'conical';
  for (const [x, z] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (r() < (cone ? 0.85 : 0.6)) M.put(x, h - (cone || r() < 0.4 ? 1 : 0), z, L, P_LEAF);
  if (cone || r() < 0.5) M.put(0, h + 1, 0, L, P_LEAF);
  return { m: M.freeze(), height: h, top: [0, h, 0] };
}

// Ground features: fallen log, stump, boulder. o = { log, moss, mush: [ids], stone: [ids], len, root }
// Fallen logs lie along their axis (pillar variant), with a torn-up root plate at one end and stubs.
export function featureModel(kind, o, r) {
  const M = new Model(8);
  if (kind === 'fallen') {
    const len = o.len, alongX = r() < 0.5, s0 = -Math.floor(len / 2), lid = orientedId(o.log, alongX ? 2 : 1);
    const thick = len >= 7 && r() < 0.5;   // big trunks lie two blocks wide
    for (let i = 0; i < len; i++) {
      const x = alongX ? s0 + i : 0, z = alongX ? 0 : s0 + i;
      if (i === len - 1 && r() < 0.5) continue;   // broken, rotted end
      M.put(x, 0, z, lid, P_LEAF);          // non-forced: rests on the ground, never cuts terrain/trunks
      if (thick) M.put(x + (alongX ? 0 : 1), 0, z + (alongX ? 1 : 0), lid, P_LEAF);
      const q = r();
      if (q < 0.45) M.put(x, 1, z, o.moss, P_DECO);
      else if (q < 0.6 && o.mush.length) M.put(x, 1, z, o.mush[(r() * o.mush.length) | 0], P_DECO);
      if (i > 1 && i < len - 2 && r() < 0.18) { const sd = r() < 0.5 ? 1 : -1; M.put(x + (alongX ? 0 : sd * (thick && sd > 0 ? 2 : 1)), 0, z + (alongX ? sd * (thick && sd > 0 ? 2 : 1) : 0), orientedId(o.log, alongX ? 1 : 2), P_LEAF); }   // stub of a limb
    }
    if (o.root && len >= 5) {   // root plate at the base end: a disc of roots standing on edge
      const ex = alongX ? s0 - 1 : 0, ez = alongX ? 0 : s0 - 1;
      for (let a = -1; a <= 1; a++) for (let b = 0; b <= 2; b++) if (Math.abs(a) + Math.abs(b - 1) < 2 || r() < 0.4) M.put(ex + (alongX ? 0 : a), b, ez + (alongX ? a : 0), o.root, P_LEAF);
    }
    for (let k = 0; k < 3; k++) { const i = rint(r, 0, len - 1), sd = r() < 0.5 ? 2 : -2; if (o.mush.length) M.put((alongX ? s0 + i : sd), 0, (alongX ? sd : s0 + i), o.mush[(r() * o.mush.length) | 0], P_DECO); }
  } else if (kind === 'stump') {
    const h = r() < 0.6 ? 1 : 2, wide = o.wide && r() < 0.6;
    for (let y = -1; y < h; y++) { M.put(0, y, 0, o.log, P_LOG); if (wide) { M.put(1, y, 0, o.log, P_LOG); M.put(0, y, 1, o.log, P_LOG); M.put(1, y, 1, o.log, P_LOG); } }
    if (wide && h === 2 && r() < 0.6) M.del(1, 1, 1);
    M.put(0, h, 0, r() < 0.6 ? o.moss : (o.mush[0] || o.moss), P_DECO);
    if (o.root) for (const [x, z] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (r() < 0.5) M.put(wide && x > 0 ? 2 : x, 0, wide && z > 0 ? 2 : z, o.root, P_LOG);
    for (const [x, z] of [[2, 0], [-1, -1], [0, 2], [-2, 1]]) if (r() < 0.35 && o.mush.length) M.put(x, 0, z, o.mush[(r() * o.mush.length) | 0], P_DECO);
  } else if (kind === 'rock') {
    const big = r() < 0.3, rx = (big ? 1.8 : 0.9) + r() * 1.4, ry = (big ? 1.2 : 0.7) + r() * 0.9, rz = (big ? 1.8 : 0.9) + r() * 1.4;
    const R = Math.ceil(Math.max(rx, rz));
    for (let y = -1; y <= Math.ceil(ry); y++) for (let z = -R; z <= R; z++) for (let x = -R; x <= R; x++) {
      const d = (x / rx) ** 2 + ((y + 0.3) / ry) ** 2 + (z / rz) ** 2;
      if (d > 1 + (r() - 0.5) * 0.3) continue;
      M.put(x, y, z, o.stone[Math.floor(r() * o.stone.length)], P_LOG);
      if (y >= 0 && o.moss && r() < (y > ry * 0.4 ? 0.45 : 0.2)) M.put(x, y + 1, z, o.moss, P_DECO);
    }
    if (big && r() < 0.6) { const a = r() * 6.283, d = rx + 1.2; M.put(Math.round(Math.cos(a) * d), 0, Math.round(Math.sin(a) * d), o.stone[0], P_LOG); }   // a split-off stone
  }
  return { m: M.freeze() };
}

// compile a model into per-column lists for fast column-wise writing (model frame)
const CCNT = new Int32Array(4096), COFF = new Int32Array(4096);
export function compileModel(model) {
  const m = model.m;
  let K0, V0;
  if (m instanceof FrozenMap) { K0 = m.k; V0 = m.v; }
  else { K0 = new Int32Array(m.size); V0 = new Int32Array(m.size); let i = 0; for (const [k, v] of m) { K0[i] = k; V0[i++] = v; } }
  // two passes over typed arrays: count per column (first-appearance order), then fill in model order
  const order = [];
  for (let i = 0; i < K0.length; i++) { const ck = K0[i] & 4095; if (CCNT[ck]++ === 0) order.push(ck); }
  const cols = new Map();
  for (const ck of order) { cols.set(ck, new Int32Array(CCNT[ck] * 3)); COFF[ck] = 0; }
  for (let i = 0; i < K0.length; i++) {
    const k = K0[i], v = V0[i], ck = k & 4095, a = cols.get(ck), o = COFF[ck];
    a[o] = KY(k); a[o + 1] = v >> 3; a[o + 2] = (v & 7) >= P_LOG ? 1 : 0; COFF[ck] = o + 3;
  }
  for (const ck of order) CCNT[ck] = 0;
  return cols;   // key colKey(dx, dz) -> Int32Array [y, id, force]*
}
export const colKey = (dx, dz) => ((dx + 32) << 6) | (dz + 32);
// flat Int32Array [dx, dy, dz, id, force]* for pooling / re-orienting
export function flatModel(model) {
  const out = new Int32Array(model.m.size * 5); let i = 0;
  for (const [k, v] of model.m) { out[i++] = KX(k); out[i++] = KY(k); out[i++] = KZ(k); out[i++] = v >> 3; out[i++] = (v & 7) >= P_LOG ? 1 : 0; }
  return out;
}
// a quarter turn swaps the lying axes of pillar blocks (log along x <-> along z)
let SWAP = new Int32Array(0);
export function axisSwap(id) {
  if (id >= SWAP.length) { const n = new Int32Array(Math.max(32768, id + 1)).fill(-1); n.set(SWAP); SWAP = n; }
  let s = SWAP[id];
  if (s < 0) {
    const d = BLOCKS[id];
    s = id;
    if (d && d.orientBase !== undefined && (d.facing === 1 || d.facing === 2)) s = orientedId(d.orientBase, d.facing === 1 ? 2 : 1);
    SWAP[id] = s;
  }
  return s;
}
// per-column lists from flat models with an orientation: rot 0..3 quarter turns, mir = mirror z
export function compileFlat(flats, rot, mir) {
  const cols = new Map();
  for (const f of flats) for (let i = 0; i < f.length; i += 5) {
    let x = f[i], z = mir ? -f[i + 2] : f[i + 2];
    const X = rot === 0 ? x : rot === 1 ? -z : rot === 2 ? -x : z, Z = rot === 0 ? z : rot === 1 ? x : rot === 2 ? -z : -x;
    const ck = colKey(X, Z);
    let c = cols.get(ck); if (!c) cols.set(ck, c = []);
    c.push(f[i + 1], rot & 1 ? axisSwap(f[i + 3]) : f[i + 3], f[i + 4]);
  }
  for (const [ck, c] of cols) cols.set(ck, Int32Array.from(c));
  return cols;
}
// inverse orientation: world offset -> model frame (for terrain probes in the model's frame)
export function unorient(X, Z, rot, mir) {
  const x = rot === 0 ? X : rot === 1 ? Z : rot === 2 ? -X : -Z, z = rot === 0 ? Z : rot === 1 ? -X : rot === 2 ? -Z : X;
  return [x, mir ? -z : z];
}

// Public: write a whole tree at (x,y,z) through the caller's set(); get() (optional) guards
// non-forced blocks so leaves never replace solid terrain.
export function growTree(set, get, x, y, z, species, rng) {
  const model = buildModel(species, rng);
  for (const [k, v] of model.m) {
    const dy = KY(k), dx = KX(k), dz = KZ(k), id = v >> 3, force = (v & 7) >= P_LOG;
    if (!force && get) { const o = get(x + dx, y + dy, z + dz); if (o > 0 && !(BLOCKS[o] && BLOCKS[o].replaceable)) continue; }
    set(x + dx, y + dy, z + dz, id, force);
  }
  return model;
}
