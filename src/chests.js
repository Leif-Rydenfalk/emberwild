// Double chests, classic rules: two chests of the same kind standing side by side and facing the same way
// open as one 54-slot store. Each chest keeps its own 27 slots in its own block entity; the pair is a link
// stored on both (be.pair = [dx, dz] toward the partner), so breaking one leaves the other single with its
// own things, and a chest placed beside a double stays single.
//   be.pair === undefined  never looked at (chests from structures, old saves): may pair lazily when opened
//   be.pair === null       looked at and single (placed alone, or beside a pair, or its partner was broken)
// w: { get(x, y, z) -> block id, peek(x, y, z) -> block entity or undefined, be(x, y, z) -> block entity (made) }
import { BLOCKS } from './blocks.js';
import { baseOf, facingOf } from './orient.js';

// the chest kind (base id) of a block, -1 when it is not a chest (barrels share the chest screen but never pair)
export const chestKind = (id) => { const b = baseOf(id), d = BLOCKS[b]; return d && d.ui === 'chest' && /chest$/.test(d.name) && !/travel_chest$/.test(d.name) && !d.accepts ? b : -1; };   // travel chests (shulker-like) and special shelves stay single
// side by side across the front: facing +-z pairs along x, facing +-x along z
const sides = (dir) => (dir >= 2 ? [[0, 1], [0, -1]] : [[1, 0], [-1, 0]]);

export function pairCandidates(get, x, y, z) {
  const id = get(x, y, z), k = chestKind(id); if (k < 0) return [];
  const f = facingOf(id), out = [];
  for (const [dx, dz] of sides(f)) { const n = get(x + dx, y, z + dz); if (chestKind(n) === k && facingOf(n) === f) out.push([dx, dz]); }
  return out;
}
// the partner's position when the link still holds both ways (and the blocks still match), else null
export function partnerOf(w, x, y, z) {
  const me = w.peek(x, y, z), pr = me?.pair; if (!pr) return null;
  const [dx, dz] = pr, nx = x + dx, nz = z + dz, id = w.get(x, y, z), n = w.get(nx, y, nz), o = w.peek(nx, y, nz);
  const ok = chestKind(id) >= 0 && chestKind(n) === chestKind(id) && facingOf(n) === facingOf(id) && o?.pair && o.pair[0] === -dx && o.pair[1] === -dz;
  if (!ok) { me.pair = null; return null; }
  return [nx, y, nz];
}
// placed (lazy = false): join an unpaired neighbour or stay single. Opened unlooked-at (lazy): join only a
// neighbour that was never looked at either, so a chest set beside a double never steals half of it.
export function linkChest(w, x, y, z, lazy = false) {
  for (const [dx, dz] of pairCandidates(w.get, x, y, z)) {
    const o = w.peek(x + dx, y, z + dz);
    if (lazy ? o && o.pair !== undefined : o && partnerOf(w, x + dx, y, z + dz)) continue;
    const me = w.be(x, y, z), other = w.be(x + dx, y, z + dz);
    me.pair = [dx, dz]; other.pair = [-dx, -dz];
    return [x + dx, y, z + dz];
  }
  if (!lazy) w.be(x, y, z).pair = null;
  return null;
}
// a chest is going away: its partner becomes a single chest again (keeping its own contents)
export function unlinkChest(w, x, y, z) {
  const p = partnerOf(w, x, y, z); if (!p) return null;
  const o = w.peek(...p); if (o) o.pair = null;
  return p;
}
// which half comes first on screen: the left one as seen by someone facing the chest's front
export function leftFirst(dir, a, b) {
  // a, b: [x, z, payload]; facing +z the viewer's left is -x, -z: +x, +x: +z, -x: -z
  const key = dir === 0 ? (p) => p[0] : dir === 1 ? (p) => -p[0] : dir === 2 ? (p) => -p[1] : (p) => p[1];
  return key(a) <= key(b) ? [a[2], b[2]] : [b[2], a[2]];
}
// everything the game needs when a chest is opened: [items] or [left items, right items]
export function chestStores(w, x, y, z) {
  const me = w.be(x, y, z);
  if (me.pair === undefined) linkChest(w, x, y, z, true);
  const p = partnerOf(w, x, y, z);
  if (!p) return [me.items];
  const o = w.be(...p);
  return leftFirst(facingOf(w.get(x, y, z)), [x, z, me.items], [p[0], p[2], o.items]);
}
