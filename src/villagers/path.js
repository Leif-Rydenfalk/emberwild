// Walking for the folk: A* over standable cells (the same rules as mobs/folk.js findPath) with a binary heap,
// numeric keys, an expansion cap, a per-tick search budget shared by every folk and a small cache of found
// paths by goal. A folk whose turn has not come walks straight at its goal for a moment.
import { standable } from '../mobs/folk.js';
import { BLOCKS } from '../blocks.js';

const isDoor = id => BLOCKS[id]?.name?.startsWith('oak_door') || BLOCKS[id]?.name?.includes('trapdoor');
const blocks = id => id < 0 || (!!BLOCKS[id]?.solid && !isDoor(id)) || !!BLOCKS[id]?.liquid;
const hyp = (a, b) => Math.sqrt(a * a + b * b);
const K = (x, y, z) => ((x + 32768) * 65536 + (z + 32768)) * 512 + (y + 128);

export function astar(get, from, goal, max = 600, reach = 1.5, avoid = null) {
  const [gx, gy, gz] = goal;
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
