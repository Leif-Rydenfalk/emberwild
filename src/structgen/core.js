// structgen core: deterministic plans of clipped paint ops, a chunk-bucket index and an occupancy grid.
//
// A structure is planned ONCE per instance (seeded by its id and the world seed) into a Plan: an ordered
// list of ops, each with a world-space bounding box and a paint function. Nothing is rasterised at plan
// time. A query (one 16^3 section, or a whole 16 x H x 16 column) runs only the ops whose box touches the
// query box, in plan order, through a Ctx that clips every write to that box. Because each op is a pure
// function of world position (plus the terrain heightmap), cutting a structure into sections gives exactly
// the blocks of a full build, and the per-section cost is bounded by the ops that touch it.
import { hash3, mulberry } from '../noise.js';
import { BY_NAME as BN, BLOCKS as BLOCKS_REF } from '../blocks.js';

export const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];   // 0 +x, 1 -x, 2 +z, 3 -z (same order as stairs)
export const OPP = [1, 0, 3, 2];
export const SKIP = -1;                                     // a paint value that writes nothing

// ---------- seeded randomness ----------
export function rngFor(id, salt, seed = 0) { return mulberry((hash3(id | 0, salt | 0, 7, seed | 0) * 4294967296) >>> 0); }
// a small helper bag around one stream
export class Rand {
  constructor(id, salt = 0, seed = 0) { this.r = rngFor(id, salt, seed); this.id = id; this.seed = seed; }
  f() { return this.r(); }
  range(a, b) { return a + (b - a) * this.r(); }
  int(a, b) { return a + Math.floor(this.r() * (b - a + 1)); }
  odd(a, b) { let v = this.int(a, b); if (!(v & 1)) v += v + 1 <= b ? 1 : -1; return v; }
  chance(p) { return this.r() < p; }
  pick(a) { return a[Math.floor(this.r() * a.length)]; }
  // weighted pick over [[value, weight], ...] or {value: weight}
  wpick(w) {
    const e = Array.isArray(w) ? w : Object.entries(w);
    let t = 0; for (const [, x] of e) t += x;
    let u = this.r() * t;
    for (const [v, x] of e) { u -= x; if (u <= 0) return v; }
    return e[e.length - 1][0];
  }
  shuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(this.r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
  sub(salt) { return new Rand(this.id, (salt * 2654435761 + Math.floor(this.r() * 1e9)) | 0, this.seed); }
}

// ---------- boxes ----------
export const box = (x0, y0, z0, x1, y1, z1) => ({ x0: Math.min(x0, x1), y0: Math.min(y0, y1), z0: Math.min(z0, z1), x1: Math.max(x0, x1), y1: Math.max(y0, y1), z1: Math.max(z0, z1) });
export const overlaps = (a, b, pad = 0) => a.x0 <= b.x1 + pad && a.x1 >= b.x0 - pad && a.z0 <= b.z1 + pad && a.z1 >= b.z0 - pad && a.y0 <= b.y1 + pad && a.y1 >= b.y0 - pad;

// ---------- occupancy grid (planning-time collision) ----------
// Reserved boxes hashed into 8x8 xz cells. test() is exact box intersection against everything nearby.
export class Occ {
  constructor(cell = 8) { this.c = cell; this.g = new Map(); this.list = []; }
  _keys(b, f) { const c = this.c; for (let gx = Math.floor(b.x0 / c); gx <= Math.floor(b.x1 / c); gx++) for (let gz = Math.floor(b.z0 / c); gz <= Math.floor(b.z1 / c); gz++) f(gx * 73856093 ^ gz * 19349663); }
  test(b, pad = 0) {
    let hit = false;
    const pb = { x0: b.x0 - pad, x1: b.x1 + pad, y0: b.y0, y1: b.y1, z0: b.z0 - pad, z1: b.z1 + pad };
    this._keys(pb, k => { if (hit) return; const l = this.g.get(k); if (l) for (const o of l) if (overlaps(o, pb)) { hit = true; return; } });
    return !hit;
  }
  add(b, tag) { const o = Object.assign({}, b, { tag }); this.list.push(o); this._keys(b, k => { let l = this.g.get(k); if (!l) this.g.set(k, l = []); l.push(o); }); return o; }
  tryAdd(b, tag, pad = 0) { if (!this.test(b, pad)) return null; return this.add(b, tag); }
}

// ---------- the plan ----------
const CH = 16;
export class Plan {
  constructor(site, terrain) {
    this.site = site; this.id = site.id; this.kind = site.kind || site.type; this.T = terrain;
    this.ops = []; this.buckets = new Map(); this.markers = new Map(); this.pieces = [];
    this.bb = { x0: 1e9, y0: 1e9, z0: 1e9, x1: -1e9, y1: -1e9, z1: -1e9 };
    this.story = null;
  }
  // add a paint op covering [x0..x1, y0..y1, z0..z1]; fn(ctx) writes through ctx (clipped)
  // L: layer. Terrain work (levelling, paths) is layer 0 and always runs before buildings (layer 1) and
  // late passes (layer 2: decay overlays, vegetation), whatever order the planner added them in.
  op(x0, y0, z0, x1, y1, z1, fn, L = 1) {
    const o = box(x0, y0, z0, x1, y1, z1); o.fn = fn; o.i = this.ops.length; o.k = L * 1e7 + o.i; this._sorted = false;
    this.ops.push(o);
    const b = this.bb;
    if (o.x0 < b.x0) b.x0 = o.x0; if (o.y0 < b.y0) b.y0 = o.y0; if (o.z0 < b.z0) b.z0 = o.z0;
    if (o.x1 > b.x1) b.x1 = o.x1; if (o.y1 > b.y1) b.y1 = o.y1; if (o.z1 > b.z1) b.z1 = o.z1;
    for (let cx = Math.floor(o.x0 / CH); cx <= Math.floor(o.x1 / CH); cx++) for (let cz = Math.floor(o.z0 / CH); cz <= Math.floor(o.z1 / CH); cz++) {
      const k = cx * 100003 + cz; let l = this.buckets.get(k); if (!l) this.buckets.set(k, l = []); l.push(o);
    }
    return o;
  }
  // shorthand: fill a box with a block or a function (x,y,z)->block
  fill(x0, y0, z0, x1, y1, z1, b) { return this.op(x0, y0, z0, x1, y1, z1, c => c.box(x0, y0, z0, x1, y1, z1, b)); }
  put(x, y, z, b) { return this.op(x, y, z, x, y, z, c => c.set(x, y, z, b)); }
  // fold another plan's ops, markers, pieces and ways down into this one (a castle beside a city)
  merge(src) {
    for (const o of src.ops) this.op(o.x0, o.y0, o.z0, o.x1, o.y1, o.z1, o.fn, Math.floor(o.k / 1e7));
    for (const [k, m] of src.markers) if (!this.markers.has(k)) this.markers.set(k, m);
    for (const p of src.pieces) this.pieces.push(p);
    if (src.under) (this.under || (this.under = [])).push(...src.under);
    if (src.objects) (this.objects || (this.objects = [])).push(...src.objects);   // statues, wells, fountains (beauty.js; src/magic/objectlore.js)
    return this;
  }
  // markers: chests (loot table), tablets (lore), cages (spawner kind); also placed as blocks
  mark(x, y, z, m) { this.markers.set(x + ',' + y + ',' + z, m); }
  markerAt(x, y, z) { return this.markers.get(x + ',' + y + ',' + z) || null; }
  piece(b, tag) { const p = Object.assign({}, b, { tag }); this.pieces.push(p); return p; }
  // run every op touching the query box; sink: {set(x,y,z,b), get(x,y,z)} in world coords
  emit(sink, qx0, qy0, qz0, qx1, qy1, qz1) {
    if (qx1 < this.bb.x0 || qx0 > this.bb.x1 || qz1 < this.bb.z0 || qz0 > this.bb.z1 || qy1 < this.bb.y0 || qy0 > this.bb.y1) return 0;
    const ctx = new Ctx(sink, qx0, qy0, qz0, qx1, qy1, qz1, this.T);
    let n = 0;
    const seen = (Math.floor(qx0 / CH) !== Math.floor(qx1 / CH) || Math.floor(qz0 / CH) !== Math.floor(qz1 / CH)) ? new Set() : null;
    let list;
    if (!this._sorted) { for (const l of this.buckets.values()) l.sort((a, b) => a.k - b.k); this._sorted = true; }
    if (!seen) list = this.buckets.get(Math.floor(qx0 / CH) * 100003 + Math.floor(qz0 / CH)) || [];
    else {
      list = [];
      for (let cx = Math.floor(qx0 / CH); cx <= Math.floor(qx1 / CH); cx++) for (let cz = Math.floor(qz0 / CH); cz <= Math.floor(qz1 / CH); cz++)
        for (const o of this.buckets.get(cx * 100003 + cz) || []) if (!seen.has(o.i)) { seen.add(o.i); list.push(o); }
      list.sort((a, b) => a.k - b.k);
    }
    for (const o of list) {
      if (o.x1 < qx0 || o.x0 > qx1 || o.z1 < qz0 || o.z0 > qz1 || o.y1 < qy0 || o.y0 > qy1) continue;
      // clip to query AND op box: an op can never write outside the box it was indexed under, so any
      // cut of the world (sections, columns, one big box) gets exactly the same blocks
      ctx.x0 = Math.max(qx0, o.x0); ctx.y0 = Math.max(qy0, o.y0); ctx.z0 = Math.max(qz0, o.z0);
      ctx.x1 = Math.min(qx1, o.x1); ctx.y1 = Math.min(qy1, o.y1); ctx.z1 = Math.min(qz1, o.z1);
      o.fn(ctx); n++;
    }
    return n;
  }
}

// ---------- the clipped painter handed to ops ----------
// only registered blocks ever reach the world (an item id placed as a block crashes physics): a guard on every write
export const BAD_IDS = new Map();   // id -> times a planner tried to place it (tests keep this empty)
export const isBlockId = b => { if (BLOCKS_REF[b]?.isBlock) return true; BAD_IDS.set(b, (BAD_IDS.get(b) || 0) + 1); return false; };
export class Ctx {
  constructor(sink, x0, y0, z0, x1, y1, z1, T) { this.s = sink; this.x0 = x0; this.y0 = y0; this.z0 = z0; this.x1 = x1; this.y1 = y1; this.z1 = z1; this.T = T; }
  inside(x, y, z) { return x >= this.x0 && x <= this.x1 && y >= this.y0 && y <= this.y1 && z >= this.z0 && z <= this.z1; }
  set(x, y, z, b) { if (b === undefined || b === SKIP || b === null || (b > 0 && !isBlockId(b)) || x < this.x0 || x > this.x1 || y < this.y0 || y > this.y1 || z < this.z0 || z > this.z1) return; this.s.set(x, y, z, b); }
  get(x, y, z) { if (!this.inside(x, y, z)) return SKIP; return this.s.get(x, y, z); }
  // write only where the voxel is air / replaceable (plants, snow layers, water if wet)
  soft(x, y, z, b, wet = false) { if (!this.inside(x, y, z) || b === undefined || b === null || (b > 0 && !isBlockId(b))) return; const g = this.s.get(x, y, z); if (g === 0 || softSet().has(g) || (wet && g === WATER_ID)) this.s.set(x, y, z, b); }
  box(x0, y0, z0, x1, y1, z1, b) {
    const ax = Math.max(x0, this.x0), bx = Math.min(x1, this.x1), ay = Math.max(y0, this.y0), by = Math.min(y1, this.y1), az = Math.max(z0, this.z0), bz = Math.min(z1, this.z1);
    if (ax > bx || ay > by || az > bz) return;
    if (typeof b === 'function') { for (let y = ay; y <= by; y++) for (let z = az; z <= bz; z++) for (let x = ax; x <= bx; x++) { const v = b(x, y, z); if (v !== SKIP && v !== undefined && v !== null && (v <= 0 || isBlockId(v))) this.s.set(x, y, z, v); } }
    else if (b !== SKIP && b !== undefined && b !== null && (b <= 0 || isBlockId(b))) for (let y = ay; y <= by; y++) for (let z = az; z <= bz; z++) for (let x = ax; x <= bx; x++) this.s.set(x, y, z, b);
  }
  // xz loop over the clipped rectangle (for column-wise work such as foundations)
  cols(x0, z0, x1, z1, f) {
    const ax = Math.max(x0, this.x0), bx = Math.min(x1, this.x1), az = Math.max(z0, this.z0), bz = Math.min(z1, this.z1);
    for (let z = az; z <= bz; z++) for (let x = ax; x <= bx; x++) f(x, z);
  }
  ground(x, z) { return this.T.ground(x, z); }
  // natural water (river, lake, sea) over this column: nature comes first, so builders leave it alone
  wet(x, z) { const w = this.T.water(x, z); return w >= 0 && w > this.T.ground(x, z); }
}
// replaceable cover: plants, snow layers (resolved lazily so late-registered blocks count)
let SOFT = null;
const WATER_ID = 12;
function softSet() {
  if (SOFT) return SOFT;
  SOFT = new Set(['tall_grass', 'red_flower', 'yellow_flower', 'bluebell', 'meadow_daisy', 'wood_fern', 'withered_shrub', 'fern', 'dead_bush', 'reeds', 'snow_layer_1', 'snow_layer_2', 'snow_layer_3', 'hanging_vines', 'red_mushroom', 'brown_mushroom', 'glowcap'].map(n => BN[n]).filter(v => v !== undefined));
  return SOFT;
}

// hash helpers
export const H = (x, y, z, s) => hash3(x, y, z, s);
