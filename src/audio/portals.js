// Acoustic portals: ray-traced propagation of outdoor sound (wind, rain, birds) to the listener.
// A flood fills the air cells around the head (cost grows through porous blocks: leaves, glass, doors); every
// cell whose column is open to the sky (a vertical ray through the blocks above, leaves let a part through) is
// an opening. reach = how much of the outside you hear: by opening area and path length. A sealed room, even
// one in rock under a windy hill, is 0. Also: the roof thickness (for rain on the roof), the portal's bearing
// (so the outside sounds come from the door/window) and wind shelter (rays upwind through trees and walls).
// Pure (tested on fake worlds); one call is a few hundred cell reads at most.
import { BLOCKS } from '../blocks.js';

const POROUS = { leaves: 0.55, glass: 0.8, plant: 0.9, door: 0.35, fence: 0.7, bars: 0.8, web: 0.8, vine: 0.85 };
const cellInfo = new Map();
// [passable air (0/1), sky transmission 0..1 of a block seen from below, path cost]
function info(id) {
  let r = cellInfo.get(id);
  if (r) return r;
  const d = id > 0 ? BLOCKS[id] : null, n = d?.name || '';
  if (id <= 0 || !d) r = [1, 1, 1];
  else {
    const por = Object.keys(POROUS).find(k => n.includes(k) || (k === 'leaves' && d.leaves) || (k === 'glass' && d.glass));
    const liquid = !!d.liquid, solid = !!d.solid;
    if (liquid) r = [1, 0.85, 1.5];
    else if (!solid && !d.opaque) r = [1, 0.95, 1];
    else if (por) r = [0, POROUS[por], 3 + (1 - POROUS[por]) * 8];     // sound leaks, but at a cost
    else r = [0, 0, 0];
  }
  cellInfo.set(id, r); return r;
}
export { info as portalInfo };      // the acoustics worker's per-id tables (audio/acousticcore.js)
// how much of the sky a cell sees: product of the transmission of the blocks above, up to 24 blocks
export function skyAt(world, x, y, z, max = 24) {
  let t = 1;
  for (let k = 1; k <= max; k++) {
    const i = info(world.get(x, y + k, z)); t *= i[1];
    if (t < 0.03) return 0;
  }
  return t;
}
// thickness of the roof over a cell: solid blocks to the first open air above (cap 12 -> 99 = a mountain)
export function roofThickness(world, x, y, z) {
  let n = 0, seen = false;
  for (let k = 1; k <= 12; k++) {
    const i = info(world.get(x, y + k, z));
    if (i[0] === 0 && i[1] < 0.5) { n += 1; seen = true; } else if (seen) return n;
    else if (i[1] > 0.9) { /* air above: keep looking up: still under open sky if all clear */ }
  }
  return seen ? 99 : 0;
}
const DIRS = [[1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1], [0, 1, 0], [0, -1, 0]];
const EMPTY = { reach: 1, open: 1, dist: 0, dx: 0, dy: 1, dz: 0, area: 99, cells: 0, roof: 0, enclosed: false };
// one trace from the head cell
export function tracePortals(world, hx, hy, hz, { cap = 700, maxDist = 28 } = {}) {
  hx = Math.floor(hx); hy = Math.floor(hy); hz = Math.floor(hz);
  const own = skyAt(world, hx, hy, hz);
  const roof = roofThickness(world, hx, hy, hz);
  if (own > 0.85) return { ...EMPTY, reach: 1, open: own, roof: 0 };
  const seen = new Map(), key = (x, y, z) => ((x & 1023) << 20) | ((z & 1023) << 10) | (y & 1023);   // local keys (a flood is far smaller than 1024)
  const buckets = [[[hx, hy, hz]]]; seen.set(key(hx, hy, hz), 0);
  let n = 0, area = 0, near = 99, sx = 0, sy = 0, sz = 0, w = 0, leak = own > 0.03 ? own : 0, leakD = 0;
  for (let d = 0; d <= maxDist * 2 && n < cap; d++) {
    const b = buckets[d]; if (!b) continue;
    for (let bi = 0; bi < b.length && n < cap; bi++) {
      const [x, y, z] = b[bi]; if (seen.get(key(x, y, z)) < d) continue;
      n++;
      const ceil = info(world.get(x, y + 1, z));
      if (n > 1 && (ceil[0] || ceil[1] > 0)) {
        const t = skyAt(world, x, y, z, 20);
        if (t > 0.03) {
          const wt = t / (1 + d / 8);
          area += t; if (d < near) near = d;
          sx += (x + 0.5 - hx) * wt; sy += (y + 1 - hy) * wt; sz += (z + 0.5 - hz) * wt; w += wt;
        }
      }
      for (const [dx, dy, dz] of DIRS) {
        const nx = x + dx, ny = y + dy, nz = z + dz;
        const ni = info(world.get(nx, ny, nz));
        // sealed solid: no way through. porous: pay its cost and let the flood go on through it
        if (ni[0] === 0 && ni[2] === 0) continue;
        const nd = d + (ni[0] ? 1 : Math.ceil(ni[2]));
        if (nd > maxDist) continue;
        const k = key(nx, ny, nz), o = seen.get(k);
        if (o !== undefined && o <= nd) continue;
        seen.set(k, nd); (buckets[nd] ||= []).push([nx, ny, nz]);
      }
    }
  }
  const len = Math.hypot(sx, sy, sz) || 1;
  const aperture = 1 - Math.exp(-area / 5);                         // a doorway is a few cells, a cave mouth many
  const reachN = near < 99 ? aperture / (1 + near / 7) : 0;          // and the path from it to you
  const reach = Math.min(1, Math.max(reachN, leak * 0.6));
  void leakD;
  return { reach, open: near < 99 ? aperture : leak, dist: near < 99 ? near : 99, dx: sx / len, dy: sy / len, dz: sz / len, area, cells: n, roof, enclosed: near >= 99 && leak < 0.03 };
}
// wind shelter 0 (bare) .. 1 (buried in trees/walls): three rays upwind at foot, head and above, summing
// what they cross (a leaf counts a third, any solid block a whole)
export function windShelter(world, x, y, z, dir = [0.8, 0.6], reach = 12) {
  const l = Math.hypot(dir[0], dir[1]) || 1, ux = -dir[0] / l, uz = -dir[1] / l;
  let sum = 0;
  for (const dy of [0.4, 1.6, 3]) {
    for (let k = 1; k <= reach; k++) {
      const id = world.get(Math.floor(x + ux * k), Math.floor(y + dy), Math.floor(z + uz * k));
      if (id <= 0) continue; const i = info(id);
      sum += i[0] === 0 ? (i[1] > 0 ? (1 - i[1]) * 0.6 + 0.15 : 1) * (1 - k / (reach + 4)) : 0;
    }
  }
  return 1 - Math.exp(-sum / 4);
}
// per-tick state: retrace when the head cell changes (the same tick), else every ~0.4 s; eased so nothing clicks
export class Portals {
  constructor() { this.s = { ...EMPTY }; this.key = null; this.t = 0; this.shelter = 0; this.lastMs = 0; }
  update(world, x, y, z, dt, dir) {
    this.t += dt;
    // the acoustics worker's answer for this cell (audio/acousticsbridge.js; traced with this wind), else traced here
    const ax = this.ax; if (ax?.ready) { const sc = ax.scene; if (sc?.portals) { this.s = sc.portals; this.shelter = sc.shelter; } return this.s; }
    const k = Math.floor(x) + ',' + Math.floor(y) + ',' + Math.floor(z);
    if (k !== this.key || this.t > 0.4) {
      const t0 = typeof performance !== 'undefined' ? performance.now() : 0;
      this.key = k; this.t = 0;
      try {
        this.s = tracePortals(world, x, y, z);
        this.shelter = windShelter(world, x, y, z, dir);
      } catch { this.s = { ...EMPTY }; }
      this.lastMs = (typeof performance !== 'undefined' ? performance.now() : 0) - t0;
    }
    return this.s;
  }
}
