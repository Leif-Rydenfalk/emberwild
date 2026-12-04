// Walking for the folk: A* over standable cells (the same rules as mobs/folk.js findPath) with a binary heap,
// numeric keys, an expansion cap, a per-tick search budget shared by every folk and a small cache of found
// paths by goal. A folk whose turn has not come walks straight at its goal for a moment.
import { standable } from '../mobs/folk.js';
import { BLOCKS } from '../blocks.js';
import { hasVillagers, villPathGrid, villPathFind } from '../core/core.js';

const isDoor = id => !!BLOCKS[id]?.door || BLOCKS[id]?.name?.startsWith('oak_door') || BLOCKS[id]?.name?.includes('trapdoor');
const blocks = id => id < 0 || (!!BLOCKS[id]?.solid && !isDoor(id)) || !!BLOCKS[id]?.liquid;
const floorOk = id => { const d = BLOCKS[id]; return !!d && !!d.solid && !d.liquid && !/fence|wall/.test(d.name) && (d.shape !== 'boxes' || (d.boxes || []).some(b => b[0] <= 0 && b[2] <= 0 && b[3] >= 16 && b[5] >= 16)); };
const CELL_CACHE = new Uint8Array(65536);
const CELL_VALID = new Uint8Array(65536);
function cellCode(id) {
  if (id < 0) return 3;
  if (id === 0) return 0;
  if (id < 65536 && CELL_VALID[id]) return CELL_CACHE[id];
  const d = BLOCKS[id];
  const c = !d ? 0 : d.liquid ? 3 : isDoor(id) ? 2 : floorOk(id) ? 1 : d.solid ? 4 : 0;
  if (id < 65536) { CELL_CACHE[id] = c; CELL_VALID[id] = 1; }
  return c;
}
const PATH_VOL = { get: null, minX: 0, minY: 0, minZ: 0, px: 0, py: 0, pz: 0, avoid: null, stamp: 0, ttl: 0 };
export function invalidatePathGrid() { PATH_VOL.get = null; }
const hyp = (a, b) => Math.sqrt(a * a + b * b);
const K = (x, y, z) => ((x + 32768) * 65536 + (z + 32768)) * 512 + (y + 128);

export function astar(get, from, goal, max = 600, reach = 1.5, avoid = null) {
  const [sx, sy, sz] = from, [gx, gy, gz] = goal;
  // Fast path: generation-stamped Rust/WASM 3D voxel A* with cached local walkability volume & O(1) cell LUT
  if (hasVillagers()) {
    const inside = PATH_VOL.get === get && !avoid && !PATH_VOL.avoid && ++PATH_VOL.ttl < 32
      && sx >= PATH_VOL.minX && sx < PATH_VOL.minX + PATH_VOL.px
      && gx >= PATH_VOL.minX && gx < PATH_VOL.minX + PATH_VOL.px
      && sz >= PATH_VOL.minZ && sz < PATH_VOL.minZ + PATH_VOL.pz
      && gz >= PATH_VOL.minZ && gz < PATH_VOL.minZ + PATH_VOL.pz
      && sy > PATH_VOL.minY && sy + 1 < PATH_VOL.minY + PATH_VOL.py
      && gy > PATH_VOL.minY && gy + 1 < PATH_VOL.minY + PATH_VOL.py;
    let minX, minY, minZ, px, py, pz, ready = inside;
    if (inside) {
      ({ minX, minY, minZ, px, py, pz } = PATH_VOL);
    } else {
      minX = Math.min(sx, gx) - 5; minZ = Math.min(sz, gz) - 5; minY = Math.min(sy, gy) - 3;
      px = Math.max(sx, gx) + 5 - minX + 1; pz = Math.max(sz, gz) + 5 - minZ + 1; py = Math.max(sy, gy) + 4 - minY + 1;
      if (px <= 36 && pz <= 36 && py <= 16 && px * py * pz <= 16000) {
        const grid = villPathGrid(px, py, pz);
        if (grid) {
          let o = 0;
          const hasAvoid = !!(avoid && avoid.size);
          for (let y = 0; y < py; y++) {
            const wy = minY + y;
            for (let z = 0; z < pz; z++) {
              const wz = minZ + z;
              for (let x = 0; x < px; x++) {
                const wx = minX + x;
                let code = cellCode(get(wx, wy, wz));
                if (code === 0 && hasAvoid && avoid.has(K(wx, wy, wz))) code = 5;
                grid[o++] = code;
              }
            }
          }
          PATH_VOL.get = get; PATH_VOL.minX = minX; PATH_VOL.minY = minY; PATH_VOL.minZ = minZ;
          PATH_VOL.px = px; PATH_VOL.py = py; PATH_VOL.pz = pz; PATH_VOL.avoid = hasAvoid ? avoid : null; PATH_VOL.ttl = 0;
          ready = true;
        }
      }
    }
    if (ready) {
      const r = villPathFind(sx - minX, sy - minY, sz - minZ, gx - minX, gy - minY, gz - minZ, max, Math.floor(reach));
      if (r && r.count > 0) {
        const out = new Array(r.count);
        for (let i = 0; i < r.count; i++) out[i] = [r.waypoints[i * 3] + minX, r.waypoints[i * 3 + 1] + minY, r.waypoints[i * 3 + 2] + minZ];
        if (r.partial) out.partial = true;
        return out;
      }
      return null;
    }
  }
  const done = (x, y, z) => Math.max(Math.abs(x - gx), Math.abs(z - gz)) <= reach && Math.abs(y - gy) <= 2;
  const h = (x, y, z) => Math.abs(x - gx) + Math.abs(z - gz) + Math.abs(y - gy);
  const heap = [], came = new Map(), cost = new Map();
  const push = (f, node) => { heap.push([f, node]); let i = heap.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
  const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; i = m; } } return top[1]; };
  const k0 = K(...from); came.set(k0, null); cost.set(k0, 0); push(h(...from), from);
  let n = 0, best = from, bh = h(...from);
  while (heap.length && n++ < max) {
    const cur = pop(), [x, y, z] = cur, ck = K(x, y, z), g0 = cost.get(ck);
    const hh = h(x, y, z); if (hh < bh) { bh = hh; best = cur; }
    if (done(x, y, z)) return trace(came, cur);
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, nz = z + dz;
      for (const dy of [0, 1, -1, -2]) {
        const ny = y + dy;
        if (dy === 1 && blocks(get(x, y + 2, z))) continue;
        if (!standable(get, nx, ny, nz)) continue;
        const k = K(nx, ny, nz), c = g0 + 1 + (dy ? 0.5 : 0) + (avoid && avoid.has(k) ? 12 : 0);   // a cell it got stuck on is costly, not forbidden: round it when there is a way, through it when it is the only way
        if (c < (cost.get(k) ?? Infinity)) { cost.set(k, c); came.set(k, cur); push(c + h(nx, ny, nz), [nx, ny, nz]); }
        break;
      }
    }
  }
  // not reached inside the budget: the way to the closest cell found, so the folk keeps going
  return best !== from ? Object.assign(trace(came, best), { partial: true }) : null;
}
function trace(came, end) { const out = []; for (let c = end; c; c = came.get(K(...c))) out.push(c); out.reverse(); out.shift(); return out; }

// per-tick budget: searches allowed per game tick (all folk together)
export class PathBudget {
  constructor(perTick = 2, max = 600) { this.perTick = perTick; this.max = max; this.t = -1; this.used = 0; this.searches = 0; }
  take(ticks) { if (ticks !== this.t) { this.t = ticks; this.used = 0; } if (this.used >= this.perTick) return false; this.used++; this.searches++; return true; }
}
// steer an entity to a goal block: follows a cached path, asks for a new one when the goal changes, when stuck
// or now and then; returns {mx, mz} toward the next waypoint
export function steerTo(g, e, goal, budget) {
  const ai = e.vai || (e.vai = {}), key = goal[0] + ',' + goal[1] + ',' + goal[2];
  const moved = ai.lx === undefined ? 1 : hyp(e.pos.x - ai.lx, e.pos.z - ai.lz);
  ai.lx = e.pos.x; ai.lz = e.pos.z; ai.stuck = moved < 0.01 ? (ai.stuck || 0) + 1 : 0;
  const off = ai.path && ai.pi < ai.path.length && hyp(ai.path[ai.pi][0] + 0.5 - e.pos.x, ai.path[ai.pi][2] + 0.5 - e.pos.z) > 1.8;
  const want = ai.pk !== key || ai.stuck > 30 || off || (ai.path?.partial && g.ticks - (ai.pt ?? 0) > 60) || g.ticks - (ai.pt ?? 0) > 200;
  if (want && budget.take(g.ticks)) {
    // stuck: the cell it was walking at is blocked in a way the cell rules do not see (a torch on a stair, a fence post,
    // a half step): remember it for a while and path round it (Leif v0.53.134 "why did its pathfinding get stuck here")
    if (ai.stuck > 30 && ai.path && ai.pi < ai.path.length) { if (!ai.avoid || g.ticks - (ai.avoidT ?? 0) > 600) { ai.avoid = new Set(); ai.avoidT = g.ticks; } ai.avoid.add(K(...ai.path[ai.pi])); }
    ai.pk = key; ai.stuck = 0; ai.pi = 0; ai.pt = g.ticks;
    ai.path = astar((x, y, z) => g.world.get(x, y, z), [Math.floor(e.pos.x), Math.floor(e.pos.y + 0.01), Math.floor(e.pos.z)], goal, budget.max, 1.5, ai.avoid);
  } else if (ai.pk !== key) { ai.path = null; }
  let tx = goal[0] + 0.5, tz = goal[2] + 0.5;
  while (ai.path && ai.pi < ai.path.length) {
    const w = ai.path[ai.pi];
    if (hyp(w[0] + 0.5 - e.pos.x, w[2] + 0.5 - e.pos.z) < 0.4) { ai.pi++; continue; }
    tx = w[0] + 0.5; tz = w[2] + 0.5; break;
  }
  return { mx: tx - e.pos.x, mz: tz - e.pos.z };
}
