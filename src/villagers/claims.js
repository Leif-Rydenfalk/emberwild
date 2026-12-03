// What the player built, and what the folk built. world.modified holds every edited voxel per section
// ('dim|cx,cy,cz' -> Map(localIndex -> id)); every voxel the folk write (placed or cleared) is kept in `placed`
// so the rest counts as the player's; when the player places or breaks a voxel it leaves `placed` again. The folk never replace or break a player's voxel, never chop or quarry an edited one, and
// keep a radius around the player's builds free unless the player invites them (a hearth bell they set down).
import { BLOCKS } from '../blocks.js';

export const CLAIM_R = 10;                       // blocks kept free around a player build
export const vkey = (x, y, z) => x + ',' + y + ',' + z;
const idx = (x, y, z) => (x & 15) + ((z & 15) << 4) + ((y & 15) << 8);
const mkey = (dim, x, y, z) => dim + '|' + (x >> 4) + ',' + (y >> 4) + ',' + (z >> 4);

export class Claims {
  constructor() { this.placed = new Set(); this.grid = null; this.at = -1; this.invites = []; }
  // the voxel's edit, or undefined when it was never edited
  edit(w, x, y, z) { const m = w.modified?.get(mkey(w.dim | 0, x, y, z)); return m instanceof Map ? m.get(idx(x, y, z)) : undefined; }
  mine(x, y, z) { return this.placed.has(vkey(x, y, z)); }
  // edited by someone other than the folk: hands off
  player(w, x, y, z) { return this.edit(w, x, y, z) !== undefined && !this.mine(x, y, z); }
  // a voxel the folk may change: never edited, or their own
  free(w, x, y, z) { return this.edit(w, x, y, z) === undefined || this.mine(x, y, z); }
  mark(x, y, z) { this.placed.add(vkey(x, y, z)); }
  unmark(x, y, z) { this.placed.delete(vkey(x, y, z)); }
  // coarse 4x4 xz cells holding a player-built voxel (rebuilt when asked and stale)
  rebuild(w, ticks = 0) {
    const g = new Set(), dim = w.dim | 0;
    if (w.modified) for (const [k, m] of w.modified) {
      if (!(m instanceof Map)) continue;
      const bar = k.indexOf('|'); if (+k.slice(0, bar) !== dim) continue;
      const [cx, cy, cz] = k.slice(bar + 1).split(',').map(Number);
      for (const [i, id] of m) {
        if (!id || !built(id)) continue;
        const x = cx * 16 + (i & 15), z = cz * 16 + ((i >> 4) & 15), y = cy * 16 + (i >> 8);
        if (this.mine(x, y, z)) continue;
        g.add((x >> 2) + ',' + (z >> 2));
      }
    }
    this.grid = g; this.at = ticks;
    return g;
  }
  // a player build within r of (x, z) and no invitation there
  claimed(w, x, z, r = CLAIM_R, ticks = 0) {
    if (!this.grid || ticks - this.at > 600) this.rebuild(w, ticks);
    if (this.invites.some(([ix, , iz, ir]) => Math.hypot(ix - x, iz - z) <= ir)) return false;
    for (let gx = (x - r) >> 2; gx <= (x + r) >> 2; gx++) for (let gz = (z - r) >> 2; gz <= (z + r) >> 2; gz++) if (this.grid.has(gx + ',' + gz)) return true;
    return false;
  }
  // any player voxel inside a box (exact, for build sites)
  touches(w, x0, y0, z0, x1, y1, z1) {
    for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) for (let y = y0; y <= y1; y++) if (this.player(w, x, y, z) && w.get(x, y, z) !== 0) return true;
    return false;
  }
  invite(x, y, z, r = 32) { if (!this.invites.some(i => i[0] === x && i[1] === y && i[2] === z)) this.invites.push([x, y, z, r]); }
  uninvite(x, y, z) { this.invites = this.invites.filter(i => !(i[0] === x && i[1] === y && i[2] === z)); }
  toJSON() { return { placed: [...this.placed].slice(-60000), invites: this.invites }; }
  load(o) { this.placed = new Set(o?.placed || []); this.invites = o?.invites || []; this.grid = null; }
}
// a voxel that marks a build (not water flowing, a leaf falling, a crop growing, fire)
function built(id) {
  const d = BLOCKS[id]; if (!d) return false;
  if (d.liquid || d.leaves) return false;
  return !/^(fire|snow_layer|wheat_|carrots_|potatoes_|beetroots_|farmland|tall_grass|.*_leaves)/.test(d.name);
}
// a voxel someone placed or changed after the world was generated (the player, or the folk): world.modified holds it.
// A generated chest (a structure's loot) is not. null when the world keeps no edit record (node fakes).
export function editedAt(w, x, y, z) { const M = w?.modified; if (!(M instanceof Map)) return null; const m = M.get(mkey(w.dim | 0, x, y, z)); return m instanceof Map && m.has(idx(x, y, z)); }
// for node tests: record an edit the way World.setMany does
export function recordEdit(w, x, y, z, b) {
  w.modified ||= new Map();
  const k = mkey(w.dim | 0, x, y, z);
  let m = w.modified.get(k); if (!m) w.modified.set(k, m = new Map());
  m.set(idx(x, y, z), b);
}
