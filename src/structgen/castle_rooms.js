// Castle rooms (architecture pass slice 3, design 2026-12-03; Leif 2026-11-30: "we need a lot better and more detailed rooms and
// architecture, procedural, fully generated, within the castle, all the vital rooms of a castle: this has lots of fake rooms
// with nothing"). The keep is planned as storeys of real rooms by need (kitchen with larder, great hall with a hearth and long
// tables, throne room, library, chapel, armoury, barracks, treasury, lord's chambers; torture room, altar room and a trap room
// where the dark holds it) around one stair hall: a dog-leg stair with a landing at every storey, three clear above every step,
// nothing set on it, at its foot or its landing (rule 3). Towers (r >= 3) get the same stair as a spiral round a newel with the
// same clearance and a furnished room on every floor; mid towers a ladder and a store. Every room is recorded on
// plan.rooms = [{ role, kind, floor, box, furn, spot }] so tests (test/castle-rooms.test.mjs) and evil.js can find them.
import { BY_NAME as B, BED } from '../blocks.js';
import { H, DIRS, Rand } from './core.js';
import { chestFor } from './below.js';
import { towerShape } from './arch.js';

const dirIdx = (dx, dz) => (dx > 0 ? 0 : dx < 0 ? 1 : dz > 0 ? 2 : 3);
const INTO_BED = [3, 2, 1, 0];
const LD = [[1, 0], [-1, 0], [0, 1], [0, -1]];   // local +u -u +v -v
const opt = (n, f) => B[n] ?? (f === undefined ? B.oak_planks : typeof f === 'string' ? B[f] : f);

// ---- a room's sheet: local frame, reserved cells, the items it holds ----
class Sheet {
  constructor(plan, ctx, o) {
    this.plan = plan; Object.assign(this, ctx);
    this.role = o.role; this.fy = o.fy; this.h = o.h; this.rect = o.rect; this.toW = o.toW; this.reserved = o.reserved; this.rng = o.rng;
    this.used = new Set(); this.items = []; this.furn = 0; this.spot = null; this.WD = o.WD; this.sid = (plan.id * 7 + o.fy * 13 + o.rect[0] * 31 + o.rect[2] * 17) | 0;
  }
  key(u, v) { const [x, z] = this.toW(u, v); return x + ',' + z; }
  inRect(u, v) { const [u0, u1, v0, v1] = this.rect; return u >= u0 && u <= u1 && v >= v0 && v <= v1; }
  free(u, v) { return this.inRect(u, v) && !this.reserved.has(this.key(u, v)) && !this.used.has(this.key(u, v)); }
  // put a block at height dy over the floor; solid furniture (dy 1) takes the cell
  put(u, v, dy, blk, take = true) {
    if (blk === undefined || blk === null) return false;
    const [x, z] = this.toW(u, v);
    if (this.ruin && blk !== 0 && H(x, this.fy + dy, z, this.sid + 5) < 0.1 + this.sev * 0.3 && dy >= 1 && !take) return false;
    this.items.push([x, this.fy + dy, z, blk]);
    if (take && dy === 1) { this.used.add(x + ',' + z); this.furn++; if (!this.spot) this.spot = [x, this.fy + 1, z]; }
    return true;
  }
  // furniture that a ruin may have lost (looted, rotted away)
  gone(u, v) { const [x, z] = this.toW(u, v); return this.ruin && H(x, this.fy, z, this.sid + 6) < 0.12 + this.sev * 0.3; }
  chest(u, v, table, d = 0) {
    const [x, z] = this.toW(u, v), blk = chestFor(this.story, H(x, this.fy, z, this.sid + 91));
    if (!this.put(u, v, 1, blk)) return false;
    this.plan.mark(x, this.fy + 1, z, { t: 'chest', table, kind: this.plan.kind, rotten: blk !== B.chest });
    void d; return true;
  }
  // a chair: back on local side i^1 so the sitter faces local direction i (plan marker 'seat')
  seat(u, v, faceI, stool = false) {
    if (!this.free(u, v)) return false;
    const [x, z] = this.toW(u, v), face = this.WD[faceI], back = this.WD[faceI ^ 1];
    if (this.gone(u, v)) return false;
    this.put(u, v, 1, stool ? opt('stool', 'oak_planks') : (B.chair_0 !== undefined ? B.chair_0 + back : 100 + back));
    this.plan.mark(x, this.fy + 1, z, { t: 'seat', dir: face, kind: this.plan.kind });
    return true;
  }
  table(u, v, top = true) {
    if (!this.free(u, v)) return false;
    this.put(u, v, 1, opt('table', this.P.W.planks));
    if (top && this.h >= 3 && !this.gone(u, v)) { const t = this.rng.f(); this.items.push([...this.toW(u, v).slice(0, 1), this.fy + 2, this.toW(u, v)[1], this.living || this.evil ? (t < 0.5 ? this.P.lantern : opt('candle', 'torch')) : t < 0.3 ? opt('candle', 'torch') : 0]); }
    return true;
  }
  bed(u, v, intoI) {
    const [x, z] = this.toW(u, v), d = this.WD[intoI], [dx, dz] = DIRS[d], fu = u + LD[intoI][0], fv = v + LD[intoI][1];
    if (!this.free(u, v) || !this.free(fu, fv) || BED === undefined) return false;
    const bd = INTO_BED[d], [fx, fz] = this.toW(fu, fv);
    if (this.ruin) { const h = H(x, 6, z, this.sid); if (h < 0.3) return this.put(u, v, 1, opt('straw_bale', this.P.W.slab)); if (h < 0.7) { this.put(u, v, 1, this.P.W.slab); this.put(fu, fv, 1, this.P.W.slab); return true; } }
    void dx; void dz;
    this.put(fu, fv, 1, BED[0][bd]); this.put(u, v, 1, BED[1][bd]);
    return true;
  }
  // a floor cell still free after the furniture (cages, posts and the boss spawn go here), nearest the room's middle
  openCell() {
    const [u0, u1, v0, v1] = this.rect, mu = (u0 + u1) >> 1, mv = (v0 + v1) >> 1; let best = null, bd = 1e9;
    for (let u = u0; u <= u1; u++) for (let v = v0; v <= v1; v++) if (this.free(u, v)) { const d = (u - mu) ** 2 + (v - mv) ** 2; if (d < bd) { bd = d; best = [u, v]; } }
    if (!best) return null; const [x, z] = this.toW(best[0], best[1]); return [x, this.fy + 1, z];
  }
  // light hung from the ceiling (a lantern under it; never over a stair, which is reserved)
  hang(u, v, blk) { if (this.reserved.has(this.key(u, v)) || !this.inRect(u, v) || blk === undefined || blk === 0) return; const [x, z] = this.toW(u, v); this.items.push([x, this.fy + this.h, z, blk]); }
  // cells along one wall (side: local direction the wall is on: 0 +u end, 1 -u end, 2 +v side, 3 -v side), with the direction into the room
  edge(side, skipEnds = 0) {
    const [u0, u1, v0, v1] = this.rect, out = [];
    if (side === 2 || side === 3) { const v = side === 2 ? v1 : v0; for (let u = u0 + skipEnds; u <= u1 - skipEnds; u++) out.push([u, v, side === 2 ? 3 : 2]); }
    else { const u = side === 0 ? u1 : u0; for (let v = v0 + skipEnds; v <= v1 - skipEnds; v++) out.push([u, v, side === 0 ? 1 : 0]); }
    return out.filter(([u, v]) => this.free(u, v));
  }
}

// ---- the role furnishers (each fills a Sheet: S.rect is the room, S.free the cells you may take) ----
const R = {};
const mid = (a, b) => (a + b) >> 1;
const banners = (S, side, every, dy = 3) => {   // banners on a wall, above the furniture
  const [u0, u1] = S.rect;
  for (const [u, v] of S.edge(side)) if ((u - u0) % every === every >> 1 && (S.living || S.evil || H(u, 1, v, S.sid) < 0.5) && S.h >= dy + 1) { S.put(u, v, dy, S.P.banner(side < 2 ? false : true), false); S.put(u, v, dy + 1, S.P.banner(side < 2 ? false : true), false); }
  void u1;
};
const lamps = (S, every = 5) => {
  const [u0, u1, v0, v1] = S.rect; if (!(S.living || S.evil)) return;
  const L = S.evil ? (B.soul_lantern ?? S.P.lantern) : S.P.lantern;
  for (let u = u0 + 2; u <= u1; u += every) for (const v of [v0 + 1, v1 - 1]) if (S.inRect(u, v)) S.hang(u, v, L);
};
const wallRun = (S, side, blk, n, dy = 1) => { let k = 0; for (const [u, v] of S.edge(side)) { if (k >= n) break; if (S.gone(u, v)) continue; S.put(u, v, dy, blk); k++; } return k; };

R.great_hall = (S, o) => {
  const [u0, u1, v0, v1] = S.rect, vm = mid(v0, v1), far = o.farEnd ?? u1;
  // the hearth in the long wall (v0), chimney breast built by the keep
  if (o.hearth) { const [hu] = o.hearth, hv = v0; S.reserved.add(S.key(hu, hv)); }
  // two long tables with benches either side, in runs with gaps to cross, a runner of carpet down the aisle between them
  const rows = (v1 - v0 + 1) >= 9 ? [vm - 2, vm + 2] : [vm];
  for (const rv of rows) for (let u = u0 + 1; u <= Math.min(u1, far - 3); u++) {
    if ((u - u0) % 7 === 6) continue;     // a gap in the run
    if (S.free(u, rv)) S.table(u, rv, (u + rv) % 3 === 0);
    S.seat(u, rv - 1, 2, true); S.seat(u, rv + 1, 3, true);
  }
  for (const [u, v] of [[u0 + 1, vm]]) void u, v;
  if (rows.length === 2) for (let u = u0 + 1; u <= u1 - 1; u++) if (S.free(u, vm) && (S.living || H(u, 1, vm, S.sid) < 0.7)) S.put(u, vm, 1, S.P.carpet, false);
  // the high table across the far end and the high seat behind it, under the banners
  const hu = far - 1;
  if (far >= u0 + 6) {
    for (let v = vm - 2; v <= vm + 2; v++) if (S.free(hu - 1, v)) S.table(hu - 1, v, v === vm || v === vm - 2);
    for (let v = vm - 2; v <= vm + 2; v += 2) S.seat(hu, v, 1, v !== vm);
    S.put(far, vm, 2, S.P.banner(false), false); S.put(far, vm, 3, S.P.banner(false), false);
  }
  wallRun(S, 2, opt('barrel'), 2); wallRun(S, 3, opt('weapon_rack', 'oak_fence'), 2);
  banners(S, 3, 4); banners(S, 2, 4);
  let c = 0; for (const [u, v] of S.edge(2)) { if (c >= 1) break; if (S.chest(u, v, 'castle')) c++; }
  if (S.h >= 4 && S.P.chandelier) for (const u of [mid(u0, far) - 2, mid(u0, far) + 2]) S.hang(u, vm, S.living || S.evil ? S.P.chandelier : 0);
  lamps(S, 5);
};
R.throne = (S, o) => {
  const [u0, u1, v0, v1] = S.rect, vm = mid(v0, v1), far = o.farEnd ?? u1, W = far - u0;
  // a runner down the middle to the dais, columns either side, the throne on three steps under banners
  for (let u = u0; u <= far - 3; u++) if (S.free(u, vm)) S.put(u, vm, 1, S.evil ? opt('black_carpet') : S.P.carpet, false);
  for (let u = u0 + 2; u <= far - 4; u += 3) for (const v of [vm - 2, vm + 2]) if (S.free(u, v) && v > v0 && v < v1) { for (let q = 1; q <= S.h - 1; q++) S.put(u, v, q, S.P.trim(...S.toW(u, v), S.fy + q), q === 1); }
  if (W >= 5) {
    const slab = S.P.S.slab;
    for (let v = vm - 2; v <= vm + 2; v++) for (const u of [far - 2, far - 1, far]) if (S.inRect(u, v) && S.free(u, v)) S.put(u, v, 1, u === far - 2 ? slab : S.P.trim(...S.toW(u, v), S.fy + 1), true);
    const tu = far; // the seat on the dais block
    if (S.inRect(tu, vm)) { S.items.push([...S.toW(tu, vm).slice(0, 1), S.fy + 2, S.toW(tu, vm)[1], B.chair_0 !== undefined ? B.chair_0 + S.WD[0] : 100 + S.WD[0]]); S.plan.mark(...[S.toW(tu, vm)[0], S.fy + 2, S.toW(tu, vm)[1]], { t: 'seat', dir: S.WD[1], kind: S.plan.kind, throne: true }); }
    for (const v of [vm - 1, vm + 1]) { S.put(far, v, 2, S.P.banner(false), false); S.put(far, v, 3, S.P.banner(false), false); }
    for (const v of [vm - 2, vm + 2]) if (S.inRect(far, v)) S.put(far, v, 2, S.evil ? (B.soul_lantern ?? S.P.lantern) : S.P.lantern, false);
  }
  wallRun(S, 3, opt('weapon_rack', 'oak_fence'), 2); wallRun(S, 2, opt('weapon_rack', 'oak_fence'), 2);
  banners(S, 3, 4); banners(S, 2, 4);
  let c = 0; for (const [u, v] of S.edge(1).concat(S.edge(2), S.edge(3))) { if (c >= (S.evil ? 3 : 1)) break; if (S.chest(u, v, S.evil ? 'evil_hoard' : 'treasury')) c++; }
  if (S.evil) for (const [u, v] of S.edge(3).slice(0, 3)) S.put(u, v, 1, opt('ancient_bone_block', 'bone_pile'));
  lamps(S, 4);
};
R.kitchen = (S) => {
  const [u0, u1, v0, v1] = S.rect, vm = mid(v0, v1);
  // ovens and the pot along the front wall, a pantry shelf run opposite, a work table with stools in the middle
  let n = 0; for (const [u, v] of S.edge(3, 1)) { if (n >= 3) break; if ((u - u0) % 2 === 0 && !S.gone(u, v)) { S.put(u, v, 1, S.living ? (B.smoke_oven_lit ?? B.smoke_oven ?? opt('furnace', 'cobblestone')) : (B.smoke_oven ?? opt('furnace', 'cobblestone'))); n++; } }
  for (const [u, v] of S.edge(3, 1)) { if (S.free(u, v) && !S.gone(u, v)) { S.put(u, v, 1, opt('cooking_pot', 'barrel')); break; } }
  for (const [u, v] of S.edge(3, 1)) { if (S.free(u, v) && !S.gone(u, v)) { S.put(u, v, 1, opt('cauldron', 'barrel')); break; } }
  wallRun(S, 2, opt('pantry_shelf', 'bookshelf'), 3); wallRun(S, 2, opt('barrel'), 2);
  for (const [u, v] of S.edge(0).concat(S.edge(1))) if (S.free(u, v) && !S.gone(u, v)) { S.put(u, v, 1, opt('barrel')); if (S.rng.chance(0.4)) S.put(u, v, 2, opt('wooden_pot', 'flower_pot'), false); }
  const tu = mid(u0, u1), tv = vm;
  S.table(tu, tv); S.table(tu + 1, tv, false); S.seat(tu, tv - 1, 2, true); S.seat(tu + 1, tv + 1, 3, true); S.seat(tu - 1, tv, 0, true);
  for (const [u, v] of S.edge(2)) { if (S.chest(u, v, 'kitchen')) break; }
  lamps(S, 5);
};
R.store = (S) => {
  const [u0, u1] = S.rect, tag = S.rng.f() < 0.5;
  for (const side of [2, 3, 0, 1]) for (const [u, v] of S.edge(side)) { if (S.gone(u, v)) continue; const r = H(u, 9, v, S.sid); S.put(u, v, 1, r < 0.4 ? opt('barrel') : r < 0.6 ? opt('straw_bale') : r < 0.8 ? S.P.W.planks : opt('pantry_shelf', 'barrel')); if (r > 0.8 && S.h > 2) S.put(u, v, 2, opt('barrel'), false); }
  let c = 0; for (const [u, v] of S.edge(tag ? 2 : 3)) { if (c >= 2) break; if (S.chest(u, v, c ? 'store' : 'cellar')) c++; }
  S.table(mid(u0, u1), mid(S.rect[2], S.rect[3]));
  lamps(S, 6);
};
R.armoury = (S) => {
  const [u0, u1, v0, v1] = S.rect;
  wallRun(S, 2, opt('weapon_rack', 'oak_fence'), 5); wallRun(S, 3, opt('weapon_rack', 'oak_fence'), 3);
  let k = 0; const st = ['anvil', 'grindstone', 'smithing_table']; for (const [u, v] of S.edge(0).concat(S.edge(1))) { if (k >= 3) break; if (S.free(u, v) && !S.gone(u, v)) { S.put(u, v, 1, opt(st[k], 'barrel')); k++; } }
  S.table(mid(u0, u1), mid(v0, v1)); S.seat(mid(u0, u1), mid(v0, v1) - 1, 2, true);
  let c = 0; for (const [u, v] of S.edge(3)) { if (c >= 2) break; if (S.chest(u, v, 'armoury')) c++; }
  for (const [u, v] of S.edge(2)) if (S.free(u, v) && S.rng.chance(0.5)) S.put(u, v, 1, opt('barrel'));
  banners(S, 3, 5); lamps(S, 5);
};
R.barracks = (S) => {
  const [u0, u1, v0, v1] = S.rect; let n = 0;
  for (const [u, v, d] of S.edge(3).concat(S.edge(2))) { if ((u - u0) % 3 !== 1) continue; if (S.bed(u, v, d === 2 ? 2 : 3)) n++; }
  for (const [u, v] of S.edge(3).concat(S.edge(2))) if ((u - u0) % 3 === 0 && S.free(u, v) && n > 1 && S.rng.chance(0.5)) S.chest(u, v, 'barracks');
  wallRun(S, 0, opt('weapon_rack', 'oak_fence'), 2); wallRun(S, 1, opt('weapon_rack', 'oak_fence'), 2);
  S.table(mid(u0, u1), mid(v0, v1)); S.seat(mid(u0, u1), mid(v0, v1) - 1, 2, true); S.seat(mid(u0, u1), mid(v0, v1) + 1, 3, true);
  let c = 0; for (const [u, v] of S.edge(0).concat(S.edge(1))) { if (c >= 1) break; if (S.chest(u, v, 'barracks')) c++; }
  lamps(S, 4);
};
R.library = (S) => {
  const [u0, u1, v0, v1] = S.rect;
  for (const side of [3, 2]) for (const [u, v] of S.edge(side)) { if (S.gone(u, v) || (u - u0) % 4 === 3) continue; for (let q = 1; q <= Math.min(3, S.h - 1); q++) S.put(u, v, q, opt('bookshelf'), q === 1); }
  for (const [u, v] of S.edge(1)) { if (S.free(u, v) && !S.gone(u, v)) { S.put(u, v, 1, opt('bookshelf')); S.put(u, v, 2, opt('bookshelf'), false); } }
  const tu = mid(u0, u1), tv = mid(v0, v1);
  S.table(tu, tv); S.table(tu + 1, tv); S.seat(tu, tv - 1, 2, true); S.seat(tu + 1, tv + 1, 3, true); S.seat(tu - 1, tv, 0, false);
  for (const [u, v] of S.edge(0)) if (S.free(u, v)) { S.put(u, v, 1, opt('lectern', 'bookshelf')); break; }
  for (const [u, v] of S.edge(0)) if (S.free(u, v)) { S.put(u, v, 1, opt('cartography_table', 'crafting_table')); break; }
  for (const [u, v] of S.edge(2)) if (S.free(u, v)) { if (S.chest(u, v, 'library')) break; }
  for (const u of [tu - 3, tu + 3]) S.put(u, tv, 1, S.P.carpet, false);
  lamps(S, 4);
};
R.chapel = (S, o) => {
  const [u0, u1, v0, v1] = S.rect, vm = mid(v0, v1), far = o.farEnd ?? u1;
  // pews either side of a carpeted aisle facing the altar at the far end
  for (let u = u0 + 1; u <= far - 3; u++) { if (S.free(u, vm)) S.put(u, vm, 1, S.P.carpet, false); if ((u - u0) % 2) continue; for (const v of [vm - 2, vm - 1, vm + 1, vm + 2]) if (v > v0 || v1 - v0 < 5) S.seat(u, v, 0, true); }
  for (const v of [vm - 1, vm, vm + 1]) if (S.inRect(far - 1, v)) S.put(far - 1, v, 1, S.evil ? opt('duskstone_bricks') : S.P.trim(...S.toW(far - 1, v), S.fy + 1), true);
  if (S.inRect(far - 1, vm)) { S.put(far - 1, vm, 1, opt('altar_stone', 'stone_bricks')); S.put(far - 1, vm, 2, opt('candle', 'torch'), false); }
  for (const v of [vm - 1, vm + 1]) S.put(far - 1, v, 2, opt('candle', 'torch'), false);
  for (const v of [vm - 2, vm + 2]) if (S.inRect(far, v)) S.put(far, v, 2, S.P.banner(false), false);
  for (const [u, v] of S.edge(2)) if (S.free(u, v)) { S.put(u, v, 1, opt('lectern', 'bookshelf')); break; }
  for (const [u, v] of S.edge(3)) if (S.free(u, v) && S.chest(u, v, 'crypt')) break;
  lamps(S, 4);
};
R.treasury = (S) => {
  const [u0, u1, v0, v1] = S.rect; let c = 0;
  for (const side of [2, 3, 0, 1]) for (const [u, v] of S.edge(side)) { if (c >= 4) break; if (S.chest(u, v, 'treasury')) c++; }
  for (const [u, v] of S.edge(1).concat(S.edge(0))) if (S.free(u, v) && !S.gone(u, v)) { S.put(u, v, 1, B.gold_block ?? S.P.trim(...S.toW(u, v), S.fy + 1)); if (S.rng.chance(0.5)) S.put(u, v, 2, B.gold_block ?? 0, false); break; }
  S.table(mid(u0, u1), mid(v0, v1)); S.seat(mid(u0, u1), mid(v0, v1) - 1, 2, true);
  banners(S, 3, 3); lamps(S, 5);
};
R.lord = (S) => {
  const [u0, u1, v0, v1] = S.rect;
  const e = S.edge(3).filter(([u]) => u >= u0 + 1);
  let b = 0; for (const [u, v] of e) { if (b >= 1) break; if (S.bed(u, v, 2)) { b++; for (const dv of [-1, 1]) void dv; } }
  for (const [u, v] of S.edge(2)) { if (b >= 2) break; if (S.bed(u, v, 3)) b++; }
  let c = 0; for (const side of [1, 0, 2]) for (const [u, v] of S.edge(side)) { if (c >= 2) break; if (S.chest(u, v, 'bedroom')) c++; }
  for (const [u, v] of S.edge(1)) if (S.free(u, v)) { for (let q = 1; q <= Math.min(2, S.h - 1); q++) S.put(u, v, q, opt('bookshelf'), q === 1); break; }
  const tu = mid(u0, u1), tv = mid(v0, v1);
  S.table(tu, tv); S.seat(tu, tv - 1, 2, false); S.seat(tu - 1, tv, 0, true);
  for (let u = tu - 2; u <= tu + 2; u++) for (const v of [tv + 1, tv + 2]) if (S.free(u, v) && !S.gone(u, v)) S.put(u, v, 1, S.P.carpet, false);
  for (const [u, v] of S.edge(2)) if (S.free(u, v) && !S.gone(u, v)) { S.put(u, v, 1, opt('loom', 'barrel')); break; }
  banners(S, 3, 4); lamps(S, 4);
};
R.guest = (S) => {
  const [u0, u1, v0, v1] = S.rect; let n = 0;
  for (const side of [3, 2]) for (const [u, v] of S.edge(side)) { if (n >= 2) break; if (S.bed(u, v, side === 3 ? 2 : 3)) n++; }
  let c = 0; for (const [u, v] of S.edge(0).concat(S.edge(1))) { if (c >= 1) break; if (S.chest(u, v, 'bedroom')) c++; }
  S.table(mid(u0, u1), mid(v0, v1)); S.seat(mid(u0, u1), mid(v0, v1) - 1, 2, true);
  for (const [u, v] of S.edge(1)) if (S.free(u, v) && !S.gone(u, v)) { S.put(u, v, 1, opt('bookshelf')); break; }
  lamps(S, 4);
};
// ---- the dark castle's rooms ----
R.torture = (S) => {
  const [u0, u1, v0, v1] = S.rect, vm = mid(v0, v1);
  // two barred cells in the far end, a rack (iron bars on a plank frame), chains hung from the ceiling, a cauldron, an anvil and a table of tools
  const bars = S.P.bars, ch = S.P.chain;
  for (const v of [v0, v1]) for (let q = 1; q <= 2; q++) for (let u = u1 - 2; u <= u1; u++) if (S.inRect(u, v) && u === u1 - 2 && S.free(u, v) && q <= 2) S.put(u, v, q, bars, q === 1);
  for (let v = v0 + 1; v <= v1 - 1; v++) for (let q = 1; q <= 2; q++) if (v === vm && q === 1) continue; else { const uu = u1 - 2; if (S.free(uu, v) && !(v === vm)) S.put(uu, v, q, bars, q === 1); }
  for (const v of [v0, v1]) if (S.inRect(u1, v) && S.free(u1, v)) S.put(u1, v, 1, opt('bone_pile', 'ancient_bone_block'));
  for (const [u, v] of S.edge(3).concat(S.edge(2))) if ((u - u0) % 3 === 1 && S.free(u, v) && u < u1 - 2) { S.put(u, v, 3, ch, false); S.put(u, v, 2, ch, false); S.put(u, v, 1, opt('bone_pile', 'ancient_bone_block'), true); }
  const tu = mid(u0, u1) - 1, tv = vm;
  for (const [du] of [[0], [1]]) if (S.free(tu + du, tv)) { S.put(tu + du, tv, 1, S.P.W.slab); S.put(tu + du, tv, 2, ch, false); }
  for (const [u, v] of S.edge(0).concat(S.edge(1)).filter(([u]) => u < u1 - 2)) if (S.free(u, v)) { S.put(u, v, 1, opt('anvil', 'barrel')); break; }
  for (const [u, v] of S.edge(3)) if (S.free(u, v)) { S.put(u, v, 1, opt('cauldron', 'barrel')); break; }
  for (const [u, v] of S.edge(2)) if (S.free(u, v)) { S.put(u, v, 1, opt('weapon_rack', 'oak_fence')); break; }
  for (const [u, v] of S.edge(2)) if (S.free(u, v) && S.chest(u, v, 'cell')) break;
  for (let k = 0; k < 4; k++) { const u = u0 + 1 + S.rng.int(0, Math.max(0, u1 - u0 - 3)), v = v0 + S.rng.int(0, v1 - v0); if (S.free(u, v)) S.put(u, v, 1, opt('red_carpet', 'red_wool'), false); }
  lamps(S, 5);
};
R.altar = (S, o) => {
  const [u0, u1, v0, v1] = S.rect, vm = mid(v0, v1), far = o.farEnd ?? u1;
  // a black altar on a dais at the far end, skull cairns and soul fire either side, a ring of blood on the floor, candles
  for (const v of [vm - 1, vm, vm + 1]) if (S.inRect(far - 1, v)) S.put(far - 1, v, 1, opt('duskstone_bricks', 'stone_bricks'), true);
  if (S.inRect(far - 1, vm)) { S.put(far - 1, vm, 2, opt('altar_stone', 'stone_bricks')); S.put(far - 1, vm, 3, opt('candle', 'torch'), false); }
  for (const v of [vm - 2, vm + 2]) if (S.inRect(far - 1, v) && S.free(far - 1, v)) { S.put(far - 1, v, 1, opt('ancient_bone_block', 'bone_pile')); S.put(far - 1, v, 2, opt('ancient_bone_block', 'bone_pile'), false); S.put(far - 1, v, 3, B.soul_torch ?? opt('candle', 'torch'), false); }
  const cu = mid(u0, far - 3), cvv = vm;
  for (const [du, dv] of [[-2, 0], [2, 0], [0, -2], [0, 2], [-1, -1], [1, 1], [-1, 1], [1, -1]]) if (S.free(cu + du, cvv + dv)) S.put(cu + du, cvv + dv, 1, opt('red_carpet', 'red_wool'), false);
  for (const [du, dv] of [[0, 0]]) if (S.free(cu + du, cvv + dv)) S.put(cu + du, cvv + dv, 1, opt('black_carpet', 'red_carpet'), false);
  for (const [u, v] of S.edge(3).concat(S.edge(2))) if ((u - u0) % 3 === 1 && S.free(u, v)) { S.put(u, v, 1, opt('ancient_bone_block', 'bone_pile')); S.put(u, v, 2, B.soul_torch ?? opt('candle', 'torch'), false); }
  for (const [u, v] of S.edge(2)) if (S.free(u, v) && S.chest(u, v, 'crypt')) break;
  for (const [u, v] of S.edge(3)) if (S.free(u, v)) { S.put(u, v, 2, S.P.banner(false), false); S.put(u, v, 3, S.P.banner(false), false); break; }
  lamps(S, 5);
};
// the trap room: a pit of spikes across the way, a one-wide ledge by the wall with a pressure tile over a keg, a bait chest beyond
R.trap = (S, o) => {
  const [u0, u1, v0, v1] = S.rect, vm = mid(v0, v1), pu0 = u0 + 2, pu1 = u1 - 2;
  S.pit = [];
  if (pu1 - pu0 >= 1 && o.ground) for (let u = pu0; u <= pu1; u++) for (let v = v0 + 1; v <= v1; v++) if (S.free(u, v)) { S.pit.push([u, v]); S.used.add(S.key(u, v)); }
  // the ledge at v0 carries the tile; a bait chest on the far side
  const tu = mid(pu0, pu1);
  { const us = []; for (let u = u0; u <= u1; u++) us.push(u); us.sort((p, q) => Math.abs(p - tu) - Math.abs(q - tu));
    for (const u of us) { if (S.free(u, v0) && !S.pit.some(([pu, pv]) => pu === u && pv === v0)) { S.put(u, v0, 1, B.pressure_tile ?? B.stone_pressure_plate ?? 0, true); S.keg = S.toW(u, v0); break; } } }
  if (S.free(u1, vm)) S.chest(u1, vm, 'treasury');
  if (S.free(u1, vm - 1)) S.put(u1, vm - 1, 1, opt('weapon_rack', 'oak_fence'));
  for (const [u, v] of S.edge(1).concat(S.edge(3))) if (S.free(u, v) && S.rng.chance(0.4)) S.put(u, v, 1, opt('bone_pile', 'ancient_bone_block'));
  for (const [u, v] of S.edge(2)) if ((u - u0) % 3 === 1 && S.free(u, v)) S.put(u, v, 2, S.P.chain, false);
  lamps(S, 5);
};
// tower rooms
R.guardroom = (S) => {
  let n = 0; for (const [u, v, d] of S.edge(2).concat(S.edge(3), S.edge(0), S.edge(1))) { if (n >= 1) break; if (S.bed(u, v, d)) n++; }
  for (const [u, v] of S.edge(2).concat(S.edge(3))) if (S.free(u, v) && !S.gone(u, v)) { S.put(u, v, 1, opt('weapon_rack', 'oak_fence')); break; }
  for (const [u, v] of S.edge(0).concat(S.edge(1))) if (S.free(u, v) && S.chest(u, v, 'barracks')) break;
  for (const [u, v] of S.edge(2).concat(S.edge(3))) if (S.free(u, v) && !S.gone(u, v)) { S.put(u, v, 1, opt('barrel')); break; }
  const [u0, u1, v0, v1] = S.rect; S.table(mid(u0, u1), mid(v0, v1));
  lamps(S, 4);
};
R.watch = (S) => {
  for (const [u, v] of S.edge(2).concat(S.edge(3))) if (S.free(u, v) && S.chest(u, v, 'castle')) break;
  for (const [u, v] of S.edge(0).concat(S.edge(1))) if (S.free(u, v) && !S.gone(u, v)) { S.put(u, v, 1, opt('barrel')); break; }
  const [u0, u1, v0, v1] = S.rect; S.table(mid(u0, u1), mid(v0, v1)); S.seat(mid(u0, u1), mid(v0, v1) + 1, 3, true);
  for (const [u, v] of S.edge(2).concat(S.edge(3))) if (S.free(u, v) && !S.gone(u, v)) { S.put(u, v, 1, opt('weapon_rack', 'oak_fence')); break; }
  lamps(S, 4);
};
R.study = (S) => {
  for (const side of [2, 3, 0, 1]) for (const [u, v] of S.edge(side)) { if (S.gone(u, v)) continue; S.put(u, v, 1, opt('bookshelf')); if (S.h > 2 && S.rng.chance(0.5)) S.put(u, v, 2, opt('bookshelf'), false); break; }
  const [u0, u1, v0, v1] = S.rect; S.table(mid(u0, u1), mid(v0, v1)); S.seat(mid(u0, u1), mid(v0, v1) + 1, 3, true);
  for (const [u, v] of S.edge(2).concat(S.edge(3))) if (S.free(u, v) && S.chest(u, v, 'library')) break;
  for (const [u, v] of S.edge(0).concat(S.edge(1))) if (S.free(u, v) && !S.gone(u, v)) { S.put(u, v, 1, opt('lectern', 'bookshelf')); break; }
  lamps(S, 4);
};
R.prison = (S) => {
  const [u0, u1, v0, v1] = S.rect;
  for (const [u, v] of S.edge(2).concat(S.edge(3))) if (S.free(u, v) && !S.gone(u, v)) { S.put(u, v, 1, opt('bone_pile', 'ancient_bone_block')); S.put(u, v, 3, S.P.chain, false); S.put(u, v, 2, S.P.chain, false); break; }
  for (const [u, v] of S.edge(0).concat(S.edge(1))) if (S.free(u, v) && !S.gone(u, v)) { S.put(u, v, 1, opt('straw_bale')); break; }
  for (const [u, v] of S.edge(2).concat(S.edge(3))) if (S.free(u, v) && S.chest(u, v, 'cell')) break;
  S.table(mid(u0, u1), mid(v0, v1), false);
  lamps(S, 5);
};
R.shrine = (S) => {
  const [u0, u1, v0, v1] = S.rect;
  for (const [u, v] of S.edge(2).concat(S.edge(3), S.edge(0), S.edge(1))) if (S.free(u, v)) { S.put(u, v, 1, opt('altar_stone', 'stone_bricks')); S.put(u, v, 2, opt('candle', 'torch'), false); break; }
  for (const [u, v] of S.edge(2).concat(S.edge(3))) if (S.free(u, v)) { S.put(u, v, 1, opt('lectern', 'bookshelf')); break; }
  for (const [u, v] of S.edge(0).concat(S.edge(1))) if (S.free(u, v) && S.chest(u, v, 'crypt')) break;
  S.seat(mid(u0, u1), mid(v0, v1), 0, true); S.seat(mid(u0, u1), mid(v0, v1) + 1, 0, true);
  for (const [u, v] of S.edge(2).concat(S.edge(3))) if (S.free(u, v) && !S.gone(u, v)) { S.put(u, v, 1, S.P.carpet, false); }
  lamps(S, 4);
};
const FURN = R;

// write a sheet's items as one op (layer 1, after the shell), guarded by the decay holes
function flush(plan, S, box) {
  const items = S.items, D = S.D;
  if (!items.length) return;
  plan.op(box.x0, box.y0, box.z0, box.x1, box.y1, box.z1, c => {
    for (const [x, y, z, b] of items) {
      if (x < c.x0 || x > c.x1 || y < c.y0 || y > c.y1 || z < c.z0 || z > c.z1) continue;
      if (D && D.on && !D.keep(x, y, z)) continue;
      if (b === 0) continue;
      c.set(x, y, z, b);
    }
  });
}

// ===================================================== the keep =====================================================
// k: { x0, x1, z0, z1 (the keep's wall ring), y (ground floor), nf, fh, top, P, D, story, doorDir, door1: {x, z}, ladder: [x, z], evil }
export function keepInside(plan, k) {
  const { x0, x1, z0, z1, y, nf, fh, top, P, D, story } = k, living = !!story.living, sev = story.severity, evil = !!k.evil, ruin = !living;
  const rng = new Rand(plan.id | 0, 9301, 0);
  const ix0 = x0 + 1, ix1 = x1 - 1, iz0 = z0 + 1, iz1 = z1 - 1, alongX = (x1 - x0) >= (z1 - z0);
  const U = alongX ? ix1 - ix0 + 1 : iz1 - iz0 + 1, V = alongX ? iz1 - iz0 + 1 : ix1 - ix0 + 1;
  const [ddx, ddz] = DIRS[k.doorDir], dcell = [k.door1.x - ddx, k.door1.z - ddz];
  const a = Math.ceil((fh - 1) / 2), b = fh - a - 1;
  const mkFrame = (fu, fv) => (u, v) => { const vv = fv ? V - 1 - v : v; return alongX ? [fu ? ix1 - u : ix0 + u, iz0 + vv] : [ix0 + vv, fu ? iz1 - u : iz0 + u]; };
  // the stair hall corner: farthest from the door and the ladder shaft
  let best = null;
  for (const fu of [0, 1]) for (const fv of [0, 1]) {
    const w = mkFrame(fu, fv), [wx, wz] = w(0, V - 1), [ex, ez] = w(a, V - 3);
    let sc = Math.min((wx - dcell[0]) ** 2 + (wz - dcell[1]) ** 2, (ex - dcell[0]) ** 2 + (ez - dcell[1]) ** 2);
    if (k.ladder) sc += Math.min((wx - k.ladder[0]) ** 2 + (wz - k.ladder[1]) ** 2, 400) * 0.25;
    if (!best || sc > best.sc + 1e-9) best = { sc, fu, fv };
  }
  const toW = mkFrame(best.fu, best.fv), wd = (i) => { const [x, z] = toW(0, 0), [x2, z2] = toW(LD[i][0], LD[i][1]); return dirIdx(x2 - x, z2 - z); };
  const WD = [wd(0), wd(1), wd(2), wd(3)];
  if (U < a + 5 || V < 6) return { rooms: [] };
  const hasSplit = U >= a + 8, cut0 = a + 3;
  // the partition column u = c: not where the entrance cell stands
  const du = (() => { for (let u = 0; u < U; u++) { const [x, z] = toW(u, 0); if (Math.abs(x - dcell[0]) + Math.abs(z - dcell[1]) < 0) return u; } return -9; })();
  void du;
  let cut = cut0;
  if (hasSplit) {
    const dloc = (() => { for (let u = 0; u < U; u++) for (let v = 0; v < V; v++) { const [x, z] = toW(u, v); if (x === dcell[0] && z === dcell[1]) return [u, v]; } return [-9, -9]; })();
    const okCut = (c) => Math.abs(dloc[0] - c) >= 3 && U - c - 1 >= 3;
    const cands = []; for (let c = cut0; c <= U - 4; c++) if (okCut(c)) cands.push(c);
    cands.sort((p, q) => Math.abs(p - U * 0.55) - Math.abs(q - U * 0.55));
    cut = cands.length ? cands[0] : -1;
  } else cut = -1;
  const split = cut > 0, vd = Math.max(1, Math.min(V - 4, mid(0, V - 4)));
  const bW = split ? U - cut - 1 : 0, bigB = bW >= 5;
  // reserved cells: the stair hall (u 0..a, v V-3..V-1), the entrance cell and its apron, the partition doorway, the ladder shaft
  const reservedAll = new Set(), rz = (u, v) => reservedAll.add(toW(u, v).join(','));
  for (let u = 0; u <= a; u++) for (let v = V - 3; v <= V - 1; v++) rz(u, v);
  for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) reservedAll.add((dcell[0] + dx) + ',' + (dcell[1] + dz));
  if (split) for (let du2 = -1; du2 <= 1; du2++) for (let dv = -1; dv <= 1; dv++) rz(cut + du2, vd + dv);
  if (k.ladder) for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) reservedAll.add((k.ladder[0] + dx) + ',' + (k.ladder[1] + dz));
  // the hearth in the hall (floor 1) on the long wall v = 0, away from doors and the cut
  const hallRect = split ? [0, cut - 1, 0, V - 1] : [0, U - 1, 0, V - 1];
  let hearthU = null;
  { const cand = []; for (let u = 2; u <= hallRect[1] - 2; u++) cand.push(u); rng.shuffle(cand); for (const u of cand) { let ok = true; for (let d = -1; d <= 1; d++) if (reservedAll.has(toW(u + d, 0).join(',')) || reservedAll.has(toW(u + d, 1).join(','))) ok = false; if (split && Math.abs(u - cut) < 3) ok = false; if (ok) { hearthU = u; break; } } }
  if (hearthU !== null && nf >= 2) for (let d = -1; d <= 1; d++) rz(hearthU + d, 0);
  // roles per floor
  const evilSeq = ['altar', 'barracks', 'library', 'armoury', 'chapel'], seq = ['throne', 'library', 'chapel', 'armoury', 'barracks', 'treasury', 'library'];
  const plan2 = [];
  for (let f = 0; f < nf; f++) {
    let A, Bn;
    if (f === nf - 1 && nf >= 3) { if (nf === 3 && split) { A = 'throne'; Bn = 'lord'; } else { A = 'lord'; Bn = bigB ? 'guest' : 'treasury'; } }
    else if (f === 0) { A = evil ? 'torture' : 'kitchen'; Bn = evil ? 'trap' : 'store'; }
    else if (f === 1) { A = 'great_hall'; Bn = bigB ? 'throne' : 'guest'; }
    else { const i = f - 2; A = evil ? evilSeq[i % evilSeq.length] : seq[i % seq.length]; Bn = bigB ? (A === 'library' ? 'chapel' : A === 'armoury' ? 'barracks' : A === 'chapel' ? 'library' : 'store') : (i % 2 ? 'guest' : 'treasury'); if (evil && A === 'altar') Bn = bigB ? 'prison' : 'treasury'; }
    plan2.push([A, Bn]);
  }
  // a throne room must exist: when no floor got one the great hall carries the high seat
  const hasThrone = plan2.some(r => r.includes('throne')) || (nf >= 3 && plan2[1][0] === 'throne');
  if (!hasThrone && nf >= 3) plan2[2 % nf] = [nf > 3 ? 'throne' : plan2[2][0], plan2[2][1]];
  const rooms = [], pitCells = [];
  const wallBlock = (x, yy, z) => P.stone(x, yy, z);
  for (let f = 0; f < nf; f++) {
    const fy = y + f * fh, plane = fy + fh;
    // ---- the flight from this floor to the next (dog-leg with a landing), three clear above every step ----
    if (f < nf - 1) {
      const cells = [];   // [u, v, hgt, kind('stair' asc dir | 'block')]
      for (let u = 0; u < a; u++) cells.push([u, V - 1, 1 + u, 0]);
      cells.push([a, V - 1, a + 1, 'L']);
      for (let j = 0; j < b; j++) cells.push([a - j, V - 2, a + 2 + j, 1]);
      (plan.stairRuns ||= []).push({ kind: 'keep', y: fy, cells: cells.map(([u, v, hgt]) => [...toW(u, v), fy + hgt]), foot: [...toW(0, V - 2), fy + 1], landing: [...toW(a - b + 1, V - 3), plane + 1] });
      plan.op(Math.min(...[0, a].map(u => toW(u, V - 1)[0]), ...[0, a].map(u => toW(u, V - 2)[0])), fy + 1, Math.min(...[0, a].map(u => toW(u, V - 1)[1]), ...[0, a].map(u => toW(u, V - 2)[1])),
        Math.max(...[0, a].map(u => toW(u, V - 1)[0]), ...[0, a].map(u => toW(u, V - 2)[0])), fy + fh + 4, Math.max(...[0, a].map(u => toW(u, V - 1)[1]), ...[0, a].map(u => toW(u, V - 2)[1])), c => {
          for (const [u, v, hgt, kind] of cells) {
            const [x, z] = toW(u, v);
            if (D.on && !D.keep(x, fy + hgt, z)) continue;
            for (let q = 1; q <= 3; q++) c.set(x, fy + hgt + q, z, 0);
            c.set(x, fy + hgt, z, kind === 'L' ? P.trim(x, fy + hgt, z) : P.S.stair + WD[kind]);
          }
        });
    }
    // ---- the partition ----
    const ceil = fy + fh;
    if (split) {
      const [px0, pz0] = toW(cut, 0), [px1, pz1] = toW(cut, V - 1);
      plan.op(Math.min(px0, px1), fy + 1, Math.min(pz0, pz1), Math.max(px0, px1), ceil - 1, Math.max(pz0, pz1), c => {
        for (let v = 0; v < V; v++) { const [x, z] = toW(cut, v); for (let q = fy + 1; q < ceil; q++) { if (D.on && !D.keep(x, q, z)) { c.set(x, q, z, 0); continue; } const door = Math.abs(v - vd) <= 0 && q <= fy + 3; c.set(x, q, z, door ? 0 : q === fy + 4 && Math.abs(v - vd) <= 0 ? P.trim(x, q, z) : wallBlock(x, q, z)); } }
      });
    }
    // ---- rooms ----
    const [rA, rB] = plan2[f];
    const defs = split ? [[rA, [0, cut - 1, 0, V - 1], rA === 'great_hall' || rA === 'throne' || rA === 'chapel' || rA === 'altar' ? cut - 1 : cut - 1], [rB, [cut + 1, U - 1, 0, V - 1], U - 1]] : [[rA, [0, U - 1, 0, V - 1], U - 1]];
    for (const [role, rect, farEnd] of defs) {
      const [fx0, fz0] = toW(rect[0], rect[2]), [fx1, fz1] = toW(rect[1], rect[3]);
      const rsv = new Set(reservedAll); if (!(role === 'great_hall' && f === 1)) { /* the breast stays reserved on every floor */ }
      const S = new Sheet(plan, { P, D, story, living, ruin, sev, evil }, { role, fy, h: fh - 1, rect, toW, reserved: rsv, WD, rng: new Rand(plan.id | 0, 9310 + f * 7 + (role === rB ? 1 : 0), 0) });
      const so = { farEnd, hearth: role === 'great_hall' && hearthU !== null ? [hearthU] : null, ground: f === 0 };
      if (role === 'great_hall' && !hasThrone) so.farEnd = rect[1];
      if (FURN[role]) FURN[role](S, so);
      // the hall's hearth: an opening in the breast with a fire in it (floor 1 only)
      if (role === 'great_hall' && so.hearth) {
        const hu = so.hearth[0], [hx0, hz0] = toW(hu - 1, 0), [hx1, hz1] = toW(hu + 1, 0);
        const hot = living || evil ? (B.campfire ?? B.torch) : (B.campfire_out ?? 0);
        plan.op(Math.min(hx0, hx1), fy + 1, Math.min(hz0, hz1), Math.max(hx0, hx1), top + 3, Math.max(hz0, hz1), c => {
          for (let d = -1; d <= 1; d++) { const [x, z] = toW(hu + d, 0); for (let q = fy + 1; q <= top + 3; q++) { if (q > top && d !== 0) continue; let blk = P.trim(x, q, z); if (d === 0 && q <= fy + 2) blk = q === fy + 1 ? hot : 0; if (D.on && !D.keep(x, q, z)) blk = 0; if (blk !== undefined) c.set(x, q, z, blk); } }
        });
        S.furn++; if (!S.spot) S.spot = toW(hu, 1).concat(0);
      }
      const bx = { x0: Math.min(fx0, fx1), x1: Math.max(fx0, fx1), z0: Math.min(fz0, fz1), z1: Math.max(fz0, fz1) };
      flush(plan, S, { x0: bx.x0, x1: bx.x1, z0: bx.z0, z1: bx.z1, y0: fy + 1, y1: fy + fh - 1 });
      if (S.pit && S.pit.length) pitCells.push({ S, fy });
      if (S.keg) { const [kx, kz] = S.keg; plan.op(kx, fy - 2, kz, kx, fy, kz, c => { for (let q = fy - 1; q <= fy; q++) c.set(kx, q, kz, B.blastkeg ?? P.stone(kx, q, kz)); }); }
      const spotCell = S.spot || toW(mid(rect[0], rect[1]), mid(rect[2], rect[3])).concat(fy + 1).slice(0, 2).concat(fy + 1);
      rooms.push({ role, kind: 'keep', floor: f, box: { x0: bx.x0, y0: fy + 1, z0: bx.z0, x1: bx.x1, y1: fy + fh - 1, z1: bx.z1 }, furn: S.furn, spot: [spotCell[0], fy + 1, spotCell[1] ?? spotCell[2]], open: S.openCell(), evil });
      for (const [kx2, kz2] of S.items.filter(it => it[1] === fy + 1).map(it => [it[0], it[2]])) void kx2, kz2;
    }
  }
  // pits (trap room on the ground floor): a pit of spikes, the ledge by the wall stays
  for (const { S, fy } of pitCells) plan.op(Math.min(...S.pit.map(p => S.toW(...p)[0])), fy - 2, Math.min(...S.pit.map(p => S.toW(...p)[1])), Math.max(...S.pit.map(p => S.toW(...p)[0])), fy, Math.max(...S.pit.map(p => S.toW(...p)[1])), c => {
    for (const [u, v] of S.pit) { const [x, z] = S.toW(u, v); c.set(x, fy, z, 0); c.set(x, fy - 1, z, B.dripstone_spike ?? B.iron_bars ?? 0); }
  });
  for (const r of rooms) (plan.rooms ||= []).push(r);
  { const nd = (plan.noDress ||= new Set()); for (const kz of reservedAll) nd.add(kz); }
  return { rooms, toW, U, V, a, b };
}

export const ROOM_ROLES = Object.keys(R);

// ===================================================== towers =====================================================
// t: the tower spec given to arch.js tower() with stairs: false (its walls, floors and roof stand); o: { evil, idx }.
// r >= 3: a spiral of steps round a newel (one a block, 8 to the turn), three clear above every step, a furnished room in the outer ring
// of every floor; r < 3: a floor across the wall-walk level so the walk passes through, a ladder in a corner, a store on the ground floor.
export function towerRooms(plan, t, o = {}) {
  const { cx, cz, y, h, r, P, D } = t, story = plan.story, thick = t.thick ?? 1, shape = t.shape || 'round', inn = towerShape(shape, r - thick), top = y + h, fl = t.floorH || 5;
  const living = !!story.living, ruin = !living, sev = story.severity, evil = !!o.evil, R = r - thick;
  const rng = new Rand(plan.id | 0, 9400 + (o.idx | 0) * 3 + cx * 7 + cz, 0);
  const rooms = [];
  { const nd = (plan.noDress ||= new Set()); for (let dx = -R; dx <= R; dx++) for (let dz = -R; dz <= R; dz++) nd.add((cx + dx) + ',' + (cz + dz)); }
  const shapeAt = (dx, dz) => Math.abs(dx) <= R && Math.abs(dz) <= R && inn(dx, dz);
  const doorCells = []; const wallWalk = (t.doorsAt || []).map(([d]) => d);
  for (const d of [...(t.door || []), ...wallWalk]) { const [ddx, ddz] = DIRS[d]; doorCells.push([ddx * R, ddz * R]); }
  // a corner tower's own door faces along a curtain wall (into stone): a second way in at the ground floor, two blocks off the wall's line
  if (t.corner && t.door && t.doorsAt && t.doorsAt[1]) {
    const sx = DIRS[t.door[0]][0], sz = DIRS[t.doorsAt[1][0]][1];
    plan.op(cx - r - 2, y + 1, cz - r - 2, cx + r + 2, y + 3, cz + r + 2, c => {
      for (let d = 0; d <= r + 2; d++) for (let q = 1; q <= 3; q++) { const dx = sx * d, dz = sz * 2; if (d <= R - 1) continue; c.set(cx + dx, y + q, cz + dz, 0); }
    });
  }
  if (r >= 3) {
    const ring = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]], cells = [];
    plan.op(cx - 1, y, cz - 1, cx + 1, top + 1, cz + 1, c => {
      for (let yy = y + 1; yy < top; yy++) c.set(cx, yy, cz, P.trim(cx, yy, cz));
      for (let i = 0; i < 8; i++) {
        const [ax, az] = ring[i], [bx, bz] = ring[(i + 1) & 7], mdx = bx - ax, mdz = bz - az, dir = Math.abs(mdx) >= Math.abs(mdz) ? (mdx > 0 ? 0 : 1) : (mdz > 0 ? 2 : 3);
        for (let yy = y + 1 + i; yy < top; yy += 8) {
          if (D && D.on && yy > y + 3 && !D.keep(cx + ax, yy, cz + az, 1e9)) continue;
          for (let q = 1; q <= 3; q++) c.set(cx + ax, yy + q, cz + az, 0);
          c.set(cx + ax, yy, cz + az, P.S.stair + dir);
        }
      }
    });
    for (let i = 0; i < 8; i++) for (let yy = y + 1 + i; yy < top; yy += 8) cells.push([cx + ring[i][0], cz + ring[i][1], yy]);
    (plan.stairRuns ||= []).push({ kind: 'tower', y, cells, foot: null, landing: null });
    // the wall-walk level: the walk goes in at one door and out at the other, so the outer ring of the tower is floored there
    const walkY = (t.doorsAt || []).length ? y + (t.doorsAt[0][1] || h) : null;
    if (walkY !== null && (walkY - y) % fl !== 0 && walkY < top) plan.op(cx - R, walkY, cz - R, cx + R, walkY, cz + R, c => { for (let dx = -R; dx <= R; dx++) for (let dz = -R; dz <= R; dz++) if (shapeAt(dx, dz) && !(Math.abs(dx) <= 1 && Math.abs(dz) <= 1) && (!D || !D.on || D.keep(cx + dx, walkY, cz + dz, 1e9))) c.set(cx + dx, walkY, cz + dz, P.plank(cx + dx, walkY, cz + dz)); });
    const levels = []; for (let k = 0, L = y; L + 4 < top; k++, L = y + k * fl) levels.push([k, L, true]);
    const isWalk = walkY !== null && (walkY - y) % fl !== 0 && walkY < top; if (isWalk) levels.push([-1, walkY, false]);
    for (const [k, L, furnished] of levels) {
      const rsv = new Set();
      for (let dx = -R - 1; dx <= R + 1; dx++) for (let dz = -R - 1; dz <= R + 1; dz++) if (!shapeAt(dx, dz) || (Math.abs(dx) <= 1 && Math.abs(dz) <= 1)) rsv.add((cx + dx) + ',' + (cz + dz));
      for (let i = 0; i < 8; i++) { const m = (((L - (y + 1 + i)) % 8) + 8) % 8; if (m === 7 || m === 0 || m === 1) for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) rsv.add((cx + ring[i][0] + a) + ',' + (cz + ring[i][1] + b)); }
      for (const [dx, dz] of doorCells) for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) rsv.add((cx + dx + a) + ',' + (cz + dz + b));
      if (!furnished) continue;
      const roles = evil ? ['prison', 'guardroom', 'shrine', 'watch', 'study'] : ['guardroom', 'watch', 'study', 'shrine', 'guardroom'];
      const role = k === 0 && evil && (o.idx | 0) % 2 === 0 ? 'torture' : roles[(k + (o.idx | 0)) % roles.length];
      const S = new Sheet(plan, { P, D, story, living, ruin, sev, evil }, { role, fy: L, h: Math.min(fl - 1, 4), rect: [0, 2 * R, 0, 2 * R], toW: (u, v) => [cx - R + u, cz - R + v], reserved: rsv, WD: [0, 1, 2, 3], rng });
      FURN[role](S, { farEnd: 2 * R });
      flush(plan, S, { x0: cx - R, x1: cx + R, z0: cz - R, z1: cz + R, y0: L + 1, y1: L + S.h });
      if (S.furn < 1) continue;
      rooms.push({ role, kind: 'tower', floor: k, box: { x0: cx - R, y0: L + 1, z0: cz - R, x1: cx + R, y1: L + fl - 1, z1: cz + R }, furn: S.furn, spot: S.spot || [cx, L + 1, cz], open: S.openCell(), evil });
    }
  } else {
    const ladder = [cx + (doorCells[0] && doorCells[0][0] > 0 ? -1 : 1), cz + (doorCells[1] && doorCells[1][1] > 0 ? -1 : 1)], wy = y + h;
    plan.op(cx - 1, y, cz - 1, cx + 1, wy + 3, cz + 1, c => {
      for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) { const x = cx + dx, z = cz + dz; if (!shapeAt(dx, dz)) continue; c.set(x, wy, z, x === ladder[0] && z === ladder[1] ? B.ladder : P.plank(x, wy, z)); }
      for (let q = y + 1; q < wy; q++) c.set(ladder[0], q, ladder[1], B.ladder);
      c.set(ladder[0], wy + 1, ladder[1], 0); c.set(ladder[0], wy + 2, ladder[1], 0);
    });
    (plan.stairRuns ||= []).push({ kind: 'ladder', y, cells: [], foot: null, landing: null });
    const rsv = new Set([ladder.join(',')]); for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) if (!shapeAt(dx, dz) || dx === 0 || dz === 0) rsv.add((cx + dx) + ',' + (cz + dz));
    const S = new Sheet(plan, { P, D, story, living, ruin, sev, evil }, { role: 'store', fy: y, h: 3, rect: [0, 2, 0, 2], toW: (u, v) => [cx - 1 + u, cz - 1 + v], reserved: rsv, WD: [0, 1, 2, 3], rng });
    for (const [u, v] of [[0, 0], [2, 0], [0, 2], [2, 2]]) if (S.free(u, v) && !S.gone(u, v)) S.put(u, v, 1, S.rng.chance(0.3) ? opt('straw_bale') : opt('barrel'));
    for (const [u, v] of [[0, 0], [2, 0], [0, 2], [2, 2]]) if (S.free(u, v) && S.chest(u, v, 'store')) break;
    flush(plan, S, { x0: cx - 1, x1: cx + 1, z0: cz - 1, z1: cz + 1, y0: y + 1, y1: y + 3 });
    if (S.furn >= 1) rooms.push({ role: 'store', kind: 'tower', floor: 0, box: { x0: cx - 1, y0: y + 1, z0: cz - 1, x1: cx + 1, y1: y + 3, z1: cz + 1 }, furn: S.furn, spot: S.spot, evil });
  }
  for (const rm of rooms) (plan.rooms ||= []).push(rm);
  return rooms;
}
