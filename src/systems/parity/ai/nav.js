// Mob navigation: A* over the block grid with a per-mob movement profile (height, step-up 1, jump a one-block gap,
// fall limit, climbing, swimming, doors, hazards to avoid), a shared per-tick search budget, partial paths toward
// the goal when it is far or the budget runs out, path smoothing, stuck detection with recovery, and steering
// that looks one waypoint ahead so mobs do not jitter at corners. Pure (works on any world with get(x, y, z)).
import { BLOCKS } from '../../../blocks.js';
import * as OR from '../../../orient.js';
import * as core from '../../../core/core.js';

export const NAV = { budget: 400, perSearch: 250, total: 3000, repath: 20, farDist: 48, reach: 0.4, stuckTicks: 30 };
const H = { lava: 1, fire: 1, soul_fire: 1, ember_fire: 1, cactus: 1, magma_rock: 1, berry_bush: 1, campfire: 1, dripstone_spike: 1, silk_web: 1, cobweb: 1 };
const nameOf = id => (id > 0 ? BLOCKS[id]?.name || '' : '');
// per-id tables, built once (bit 1 hazard, 2 water, 4 solid floor, 8 climbable, 16 door, 32 low (carpet-like), 64 solid, 128 liquid)
let T = null;
function tables() {
  if (T && T.length >= BLOCKS.length) return T;
  T = new Uint8Array(BLOCKS.length + 1);
  for (let id = 1; id < BLOCKS.length; id++) { const d = BLOCKS[id]; if (!d) continue; let f = 0;
    if (H[d.name] || d.fluid === 'lava' || d.damage) f |= 1;
    if (d.liquid && (d.fluid || d.name) === 'water') f |= 2;
    if (d.solid && !d.liquid && !/fence|_wall$/.test(d.name)) f |= 4;
    if (d.climb) f |= 8; if (d.door) f |= 16;
    if (d.solid && d.shape === 'boxes' && (d.boxes || []).every(b => b[4] <= 2)) f |= 32;
    if (d.solid) f |= 64; if (d.liquid) f |= 128;
    T[id] = f; }
  return T;
}
const tf = id => (id > 0 ? (tables()[id] ?? 0) : 0);
export const hazard = id => (tf(id) & 1) === 1;
const liquidWater = id => (tf(id) & 2) !== 0;
// can a body pass through this cell? doors: 'open' (folk, open them), 'break' (zombies on hard, wait then break), else closed doors block
export function passable(id, prof) {
  if (id === 0) return true;
  if (id < 0) return false;
  const f = tf(id);
  if (f & 1) return false;
  if (f & 16) return !!BLOCKS[id].door.open || prof.doors === 'open' || prof.doors === 'break';
  if (BLOCKS[id]?.trapdoor) return true;   // a trapdoor on the floor or open is walkable through
  if (f & 8) return true;                  // ladders and vines: a thin panel, the body climbs inside the cell
  if (f & 128) return !!prof.swim;
  return !(f & 64) || !!(f & 32);   // carpets, plates, rails, snow 1
}
// the height a body really stands at in node (x, y, z): the top of what is under it (a slab 0.5, a path block
// 15/16) or of a low block in the cell itself (a carpet). Jumps compare this with the feet, not cell numbers, so a
// mob on a slab walking to the next slab does not hop (Leif 2026-11-29: "NPCs ... jump constantly")
let TOP = null;
function topOf(id) {
  if (!TOP || TOP.length < BLOCKS.length + 1) TOP = new Float32Array(BLOCKS.length + 1).fill(-1);
  if (TOP[id] >= 0) return TOP[id];
  const d = BLOCKS[id]; let t = 0;
  if (d?.solid) { if (/fence|_wall$/.test(d.name)) t = 1.5; else { const bx = d.collide || (d.shape === 'boxes' ? d.boxes : null); t = 1; if (bx?.length) { t = 0; for (const q of bx) t = Math.max(t, q[4] / 16); } } }
  return (TOP[id] = t);
}
export function floorTop(get, x, y, z) {
  const own = get(x, y, z);
  if (own > 0 && (tf(own) & 32)) return y + topOf(own);
  const b = get(x, y - 1, z);
  return b > 0 ? y - 1 + topOf(b) : y;
}
// the node a body stands in: its feet cell, or the one above when the feet are inside a partial block (a slab, farmland)
export function nodeY(get, x, y, z, prof) { const fy = Math.floor(y + 0.01), id = get(Math.floor(x), fy, Math.floor(z)); return id > 0 && !passable(id, prof) && y - fy > 0.05 ? fy + 1 : fy; }
const floorAt = (get, x, y, z) => { const f = tf(get(x, y - 1, z)); return (f & 4) !== 0 && (f & 1) === 0; };
const climbable = (get, x, y, z) => (tf(get(x, y, z)) & 8) !== 0;
const headroom = (get, x, y, z, prof) => { for (let k = 0; k < prof.h; k++) if (!passAt(get, x, y + k, z, prof)) return false; return true; };
// a cell the mob can stand in: feet free, head free, and something under it (or water to swim, or a wall to cling).
// A wide mob (spiders, golems, ironhorns: wider than a block) stands on a 2x2 footprint: node (x, z) covers
// x..x+1, z..z+1 (classic: the path node box is the entity's width rounded up), so it never aims a 1.4-wide
// body at a 1-wide gap.
const FP1 = [[0, 0]], FP2 = [[0, 0], [1, 0], [0, 1], [1, 1]];
const fpOf = prof => (prof.wide ? FP2 : FP1);
export const centreOff = prof => (prof?.wide ? 1 : 0.5);
function standable1(get, x, y, z, prof) {
  for (let k = 0; k < prof.h; k++) if (!passable(get(x, y + k, z), prof)) return false;
  if (floorAt(get, x, y, z)) return true;
  if (prof.swim && liquidWater(get(x, y, z))) return true;
  if (climbable(get, x, y, z)) return true;
  if (prof.climb) for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (tf(get(x + dx, y, z + dz)) & 64) return true;
  return false;
}
export function standable(get, x, y, z, prof) {
  if (!prof.wide) return standable1(get, x, y, z, prof);
  let ok = false;
  for (const [a, b] of FP2) { for (let k = 0; k < prof.h; k++) if (!passable(get(x + a, y + k, z + b), prof)) return false; if (!ok && standable1(get, x + a, y, z + b, prof)) ok = true; }
  return ok;
}
// the whole footprint passable at one height
const passAt = (get, x, y, z, prof) => { for (const [a, b] of fpOf(prof)) if (!passable(get(x + a, y, z + b), prof)) return false; return true; };
export function profileOf(e) {
  const d = e.def || {};
  return { h: Math.max(1, Math.ceil((e.h || d.h || 1.8) - 0.01)), maxFall: d.maxFall ?? (d.fallImmune ? 8 : 3), climb: !!d.climbs, swim: d.swims !== false, doors: d.doors || null, fly: !!d.fly, noGap: !!e.ind?.defects?.includes('limp'), wide: (e.w || d.w || 0.6) > 1.01, hw: Math.min(0.5, Math.max(0.3, (e.w || d.w || 0.6) / 2)) };   // a limp: no gap jumps
}

// ---------------------------------------------------------------- a block-id cache for navigation and sight
// one Uint16Array(4096) per 16^3 section, filled lazily from world.get and kept right by the world's block
// listeners; numeric keys, so a read is a Map lookup and an array index (no string keys, no column walk)
const CACHES = new WeakMap(), UNKNOWN = 0xffff, MAXSEC = 768;
export function cachedGet(world) {
  let C = CACHES.get(world);
  if (!C) {
    C = { secs: new Map(), dim: world.dim };
    CACHES.set(world, C);
    world.blockListeners?.push?.((x, y, z) => { const a = C.secs.get(secKey(x >> 4, y >> 4, z >> 4)); if (a) a[(x & 15) | ((z & 15) << 4) | ((y & 15) << 8)] = UNKNOWN; });
    C.get = (x, y, z) => {
      if (world.dim !== C.dim) { C.secs.clear(); C.dim = world.dim; }
      x = Math.floor(x); y = Math.floor(y); z = Math.floor(z);
      const k = secKey(x >> 4, y >> 4, z >> 4); let a = C.secs.get(k);
      if (!a) { if (C.secs.size >= MAXSEC) C.secs.clear(); a = new Uint16Array(4096).fill(UNKNOWN); C.secs.set(k, a); }
      const i = (x & 15) | ((z & 15) << 4) | ((y & 15) << 8); let v = a[i];
      if (v === UNKNOWN) { const id = world.get(x, y, z); if (id < 0) return id; v = a[i] = id; }   // unloaded stays unknown (asked again)
      return v;
    };
    C.get._world = world;
    if (!core.loaded()) core.ready(world.wasmModule || null).catch(() => {});
  }
  return C.get;
}
const secKey = (sx, sy, sz) => ((sx & 0xfff) * 4096 + (sz & 0xfff)) * 4096 + (sy & 0xfff);

// ---------------------------------------------------------------- A*
const ORTHO = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1]];
const key = (x, y, z) => ((x & 0x3ff) | ((z & 0x3ff) << 10)) * 4096 + ((y + 2048) & 0xfff);
export const BUDGET = { left: NAV.budget, tick: -1 };
export function resetBudget(tick, g) { if (BUDGET.tick !== tick || BUDGET.g !== g) { BUDGET.tick = tick; BUDGET.g = g; BUDGET.left = NAV.budget; } }   // per game and tick: nothing carries over between games or runs
// A resumable search: the open set and the best node so far live in S, so a far goal is searched a slice a tick
// (NAV.perSearch nodes, drawn from the shared BUDGET) over several ticks up to NAV.total nodes, instead of a fresh
// 250-node search every 20 ticks that always ends at the same dead end (a cliff foot nearer the goal as the crow
// flies). Leif 2026-12-01 174344: "pathfinding AI must be able to clear places like this much better".
// Uses Rust/WASM (core/src/nav.rs) when loaded for 1:1 identical behavior at native speed; JS twin below is fallback & parity reference.
export function startSearchJS(get, from, goal, prof, total = NAV.total) {
  const [gx, gy, gz] = goal, h = (x, y, z) => (Math.abs(x - gx) + Math.abs(z - gz)) * 1.05 + Math.abs(y - gy) * 1.2;   // Manhattan for a 4-way grid (slightly greedy)
  const start = { x: from[0], y: from[1], z: from[2], g: 0, f: h(...from), up: null };
  const S = { get, goal, prof, h, heap: [start], seen: new Map(), n: 0, total, best: start, bestH: h(...from), start, done: false, over: false, ver: 0 };
  S.seen.set(key(...from), 0); return S;
}
export function startSearch(get, from, goal, prof, total = NAV.total) {
  if (core.useWasm() && core.hasNav()) {
    const h = core.navStartSearch(get, from, goal, prof, total, BLOCKS, OR);
    return { _wasm: h, get, goal, prof, n: 0, total, start: { x: from[0] | 0, y: from[1] | 0, z: from[2] | 0 }, done: false, over: false, ver: 0 };
  }
  return startSearchJS(get, from, goal, prof, total);
}
export function freeSearch(S) {
  if (S && S._wasm !== undefined && S._wasm >= 0) { core.navFreeSearch(S._wasm); S._wasm = -1; }
}
// expands up to `lim` more nodes (also bounded by the shared per-tick BUDGET); returns the nodes spent
export function stepSearchJS(S, max = NAV.perSearch) {
  const lim = Math.min(max, Math.max(50, BUDGET.left), S.total - S.n);
  const { get, prof, h, heap, seen } = S, [gx, gy, gz] = S.goal;
  const push = n => { heap.push(n); let i = heap.length - 1; while (i) { const p = (i - 1) >> 1; if (heap[p].f <= heap[i].f) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
  const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; for (let i = 0; ;) { const a = 2 * i + 1, b = a + 1; let m = i; if (a < heap.length && heap[a].f < heap[m].f) m = a; if (b < heap.length && heap[b].f < heap[m].f) m = b; if (m === i) break; [heap[i], heap[m]] = [heap[m], heap[i]]; i = m; } } return top; };
  let n = 0;
  while (heap.length && n < lim && !S.done) {
    const c = pop(); n++;
    const hc = h(c.x, c.y, c.z);
    if (hc < S.bestH) { S.bestH = hc; S.best = c; S.ver++; }
    if (Math.abs(c.x - gx) <= 1 && Math.abs(c.z - gz) <= 1 && Math.abs(c.y - gy) <= 1) { S.best = c; S.done = true; S.ver++; break; }
    for (const [dx, dz, dc] of ORTHO) {   // four ways: smoothing turns the staircase into straight runs afterwards
      const nx = c.x + dx, nz = c.z + dz;
      let ny = null, extra = 0;
      if (standable(get, nx, c.y, nz, prof)) ny = c.y;
      else if (passAt(get, c.x, c.y + prof.h, c.z, prof) && standable(get, nx, c.y + 1, nz, prof)) { ny = c.y + 1; extra = 0.5; }   // step / jump up one
      else if (headroom(get, nx, c.y, nz, prof)) {   // the body moves over at its own height before it drops: room for all of it there
        let drop = 0;
        for (let fy = c.y - 1; fy >= c.y - prof.maxFall - 1; fy--) { drop++; if (!passAt(get, nx, fy + 1, nz, prof)) break; if (standable(get, nx, fy, nz, prof)) { if (drop <= prof.maxFall) { ny = fy; extra = drop * 0.3; } break; } }
        // a one-block gap: jump across to the cell beyond at the same height
        if (ny === null && !dx !== !dz && !prof.noGap) { const jx = nx + dx, jz = nz + dz; if (passAt(get, nx, c.y, nz, prof) && passAt(get, nx, c.y + 1, nz, prof) && standable(get, jx, c.y, jz, prof)) { const k = key(jx, c.y, jz), gg = c.g + 2.5; if (gg < (seen.get(k) ?? Infinity)) { seen.set(k, gg); push({ x: jx, y: c.y, z: jz, g: gg, f: gg + h(jx, c.y, jz), up: c, jump: true }); } } }
      }
      if (prof.climb || climbable(get, c.x, c.y, c.z)) {   // straight up a wall or ladder
        if (standable(get, c.x, c.y + 1, c.z, prof) && (climbable(get, c.x, c.y, c.z) || prof.climb)) { const k = key(c.x, c.y + 1, c.z), gg = c.g + 1.2; if (gg < (seen.get(k) ?? Infinity)) { seen.set(k, gg); push({ x: c.x, y: c.y + 1, z: c.z, g: gg, f: gg + h(c.x, c.y + 1, c.z), up: c }); } }
      }
      if (ny === null) continue;
      let cost = dc + extra;
      if (liquidWater(get(nx, ny, nz))) cost += 1.5;   // prefer dry land
      if (tf(get(nx, ny, nz)) & 16) cost += 1;
      const k = key(nx, ny, nz), gg = c.g + cost;
      if (gg < (seen.get(k) ?? Infinity)) { seen.set(k, gg); push({ x: nx, y: ny, z: nz, g: gg, f: gg + h(nx, ny, nz), up: c }); }
    }
  }
  S.n += n; BUDGET.left -= n;
  if (!S.done && (!heap.length || S.n >= S.total)) S.over = true;   // exhausted (no way) or out of nodes: the best partial path is all there is
  return n;
}
export function stepSearch(S, max = NAV.perSearch) {
  if (S._wasm !== undefined) {
    if (S._wasm < 0 || S.done || S.over) return 0;
    const lim = Math.min(max, Math.max(50, BUDGET.left), S.total - S.n);
    if (lim <= 0) { if (!S.done && S.n >= S.total) S.over = true; return 0; }
    const r = core.navStepSearch(S._wasm, S.get, lim);
    S.n += r.spent; BUDGET.left -= r.spent;
    S.done = r.done; S.over = r.over; S.ver = r.ver;
    return r.spent;
  }
  return stepSearchJS(S, max);
}
export function searchResult(S) {
  if (S._wasm !== undefined) {
    if (S._wasm < 0) return null;
    const path = core.navResultPath(S._wasm);
    return path ? { path, done: S.done, nodes: S.n, get: S.get } : null;
  }
  if (S.best === S.start) return null;
  const path = []; for (let c = S.best; c && c.up; c = c.up) path.unshift([c.x, c.y, c.z, c.jump ? 1 : 0]);
  return { path, done: S.done, nodes: S.n, get: S.get };   // get: the memoised reader (smoothing reuses it)
}
// returns { path: [[x, y, z]...], done } (done: reached the goal; else the best partial path toward it) or null
export function findPath(get, from, goal, prof, max = NAV.perSearch) {
  const S = startSearch(get, from, goal, prof, max); stepSearch(S, max); const res = searchResult(S); freeSearch(S); return res;
}
// skip waypoints that can be walked to in a straight line on the same level (string pulling, looking at most 8 ahead)
export function smoothJS(get, from, path, prof) {
  if (path.length < 3) return path;
  const out = []; let ax = from[0], ay = from[1], az = from[2], i = 0;
  while (i < path.length) {
    let j = i;
    for (let k = Math.min(path.length - 1, i + 8); k > i; k--) {
      const w = path[k]; if (w[1] !== ay || w[3]) continue;
      let flat = true; for (let m = i; m <= k; m++) if (path[m][1] !== ay || path[m][3]) { flat = false; break; }
      if (flat && clearLine(get, ax, ay, az, w[0], w[2], prof)) { j = k; break; }
    }
    out.push(path[j]); ax = path[j][0]; ay = path[j][1]; az = path[j][2]; i = j + 1;
  }
  return out;
}
export function smooth(get, from, path, prof) {
  if (path.length < 3) return path;
  if (core.useWasm() && core.hasNav()) return core.navSmooth(get, from, path, prof, BLOCKS, OR);
  return smoothJS(get, from, path, prof);
}
function clearLine(get, x0, y, z0, x1, z1, prof) {
  const dx = x1 - x0, dz = z1 - z0, l = Math.hypot(dx, dz), n = Math.ceil(l * 2), sw = (prof.hw || 0.3) + 0.02, px = -dz / (l || 1) * sw, pz = dx / (l || 1) * sw;
  for (let i = 1; i <= n; i++) {
    const t = i / n, x = x0 + 0.5 + dx * t, z = z0 + 0.5 + dz * t;   // (a wide mob's footprint is checked by standable)
    if (!standable(get, Math.floor(x + px), y, Math.floor(z + pz), prof) || !standable(get, Math.floor(x - px), y, Math.floor(z - pz), prof)) return false;   // both shoulders clear
    if (tf(get(Math.floor(x), y, Math.floor(z))) & 16) return false;   // keep door waypoints (opening / breaking happens there)
  }
  return true;
}

// can the body walk the straight line from a world point to another at height y without a shoulder in a wall
function bodyClear(get, fx, fz, y, tx, tz, prof) {
  const dx = tx - fx, dz = tz - fz, l = Math.hypot(dx, dz), n = Math.ceil(l * 2), sw = (prof.hw || 0.3) + 0.02, px = -dz / (l || 1) * sw, pz = dx / (l || 1) * sw;
  for (let i = 1; i <= n; i++) { const t = i / n, x = fx + dx * t, z = fz + dz * t; for (const [a, b] of [[x + px, z + pz], [x - px, z - pz]]) if (!passable(get(Math.floor(a), y, Math.floor(b)), prof) || !passable(get(Math.floor(a), y + 1, Math.floor(b)), prof)) return false; }
  return true;
}

// ---------------------------------------------------------------- following a path
// e.nav = { goal: [x, y, z], path, i, at: tick, prog: {x, z, t}, stuck }
export function navigate(g, e, tx, ty, tz, opts = {}) {
  const get = cachedGet(g.world), prof = e.prof ||= profileOf(e), now = g.ticks || 0;
  resetBudget(now, g);
  const N = e.nav ||= { path: null, i: 0, at: -1e9, next: -1e9, stuck: 0, prog: { x: e.pos.x, z: e.pos.z, t: now } };
  const off = centreOff(prof), sh = off - 0.5;   // a wide mob's node is its footprint's corner
  const goal = [Math.floor(tx - sh), Math.floor(ty), Math.floor(tz - sh)];
  const dist = Math.hypot(tx - e.pos.x, tz - e.pos.z);
  if (prof.fly || (dist < 1.2 && Math.abs(ty - e.pos.y) < 1)) { N.path = null; return { mx: tx - e.pos.x, mz: tz - e.pos.z, arrived: dist < 1.2 }; }
  // a new goal (more than 1.5 blocks from the one the path was made for) is planned at once: a mob that changes its mind (flee, a new target) turns now
  const moved = !N.goal || Math.hypot(N.goal[0] - goal[0], N.goal[2] - goal[2]) > 1.5 || Math.abs(N.goal[1] - goal[1]) > 2;
  const sr = N.srch, open = sr && !sr.done && !sr.over && !moved;
  if (!N.path || moved || open || (!N.done && now >= N.next) || now - N.at > 200 || (N.i >= N.path.length && N.path.length && now - N.at > 5)) {   // a complete path to a goal that stays put is kept
    if (BUDGET.left > 40) {
      // a far goal is searched a slice a tick: an unfinished search of the same goal goes on where it stopped; else a fresh one from here
      const from = [Math.floor(e.pos.x - sh), nodeY(get, e.pos.x, e.pos.y, e.pos.z, prof), Math.floor(e.pos.z - sh)];
      let S = open && now - sr.t0 < 150 ? sr : null;
      if (!S) { if (sr) freeSearch(sr); S = startSearch(get, from, goal, prof, (opts.max ?? NAV.perSearch) < 100 ? opts.max : opts.total ?? NAV.total); S.t0 = now; S.sver = -1; }
      stepSearch(S, opts.max ?? NAV.perSearch);
      N.srch = S.done || S.over ? null : S;
      if (S.ver !== S.sver || !N.path) {   // the best node moved: a new (partial or whole) path, and the mob joins it at the waypoint nearest to it
        const r = searchResult(S), fr = S.start; S.sver = S.ver;
        N.path = r ? smooth(r.get, [fr.x, fr.y, fr.z], r.path, prof) : [];
        let bi = 0, bd = 1e9; for (let k = 0; k < N.path.length; k++) { const q = N.path[k], dd = Math.hypot(q[0] + off - e.pos.x, q[2] + off - e.pos.z) + Math.abs(q[1] - e.pos.y) * 2; if (dd < bd) { bd = dd; bi = k; } }
        N.i = bi;
      }
      if (!N.srch) freeSearch(S);
      N.at = now; N.goal = goal; N.done = !!S.done;
      N.next = N.srch ? now + 1 : now + (S.over && !S.done ? NAV.repath * 3 : opts.repath ?? NAV.repath) + ((e.id || 0) % 7);   // searching on next tick; a search that found no way waits longer; periodic repath staggered per mob
    }
  }
  // stuck: no progress for a while -> repath, then sidestep and hop
  if (now - N.prog.t >= NAV.stuckTicks) {
    const d = Math.hypot(e.pos.x - N.prog.x, e.pos.z - N.prog.z);
    const wd = N.path?.[N.i], atDoor = wd && BLOCKS[get(wd[0], wd[1], wd[2])]?.door && Math.hypot(wd[0] + off - e.pos.x, wd[2] + off - e.pos.z) < 1.6;   // waiting at a door (to open or break it) is not stuck
    N.stuck = d < 0.4 && N.path && !atDoor ? N.stuck + 1 : 0;
    N.prog = { x: e.pos.x, z: e.pos.z, t: now };
    if (N.stuck) {
      N.at = -1e9;   // repath now
      // recovery, calm: a sidestep across the way it was going (one side, then the other), then a pause; one
      // direction held for the whole step (a fresh random heading every tick spun the body round on the spot)
      if (N.stuck > 1) { const ph = (N.stuck - 2) % 3, w = N.path?.[N.i], fx = w ? w[0] + off - e.pos.x : tx - e.pos.x, fz = w ? w[2] + off - e.pos.z : tz - e.pos.z, l = Math.hypot(fx, fz) || 1, sd = ph === 0 ? 1 : -1;
        N.side = ph === 2 ? { x: 0, z: 0, t: now + 20 } : { x: -fz / l * sd, z: fx / l * sd, t: now + 14 }; }
    }
  }
  if (N.side && N.side.t > now) return { mx: N.side.x, mz: N.side.z, stuck: N.stuck };
  const P = N.path;
  if (!P || !P.length) return { mx: tx - e.pos.x, mz: tz - e.pos.z, nopath: true };
  while (N.i < P.length && Math.hypot(P[N.i][0] + off - e.pos.x, P[N.i][2] + off - e.pos.z) < NAV.reach && Math.abs(P[N.i][1] - e.pos.y) < 1.2) N.i++;
  if (N.i >= P.length) return { mx: tx - e.pos.x, mz: tz - e.pos.z, arrived: N.done };
  const w0 = P[N.i], w1 = P[N.i + 1];
  let ax = w0[0] + off, az = w0[2] + off;
  // look ahead: blend toward the next waypoint once close, so corners are cut smoothly instead of jittered
  const d0 = Math.hypot(ax - e.pos.x, az - e.pos.z);
  // (the blend only when the body clears the corner on the straight line: a mob that cut it hung on the wall's end)
  if (w1 && w1[1] === w0[1] && d0 < 1.0 && !N.stuck && Math.abs(w0[1] - e.pos.y) < 1.2 && bodyClear(get, e.pos.x, e.pos.z, w0[1], w1[0] + off, w1[2] + off, prof)) {  const t = 1 - d0; ax += (w1[0] + off - ax) * t * 0.5; az += (w1[2] + off - az) * t * 0.5; }
  const up = floorTop(get, w0[0], w0[1], w0[2]) - e.pos.y > 0.6 || w0[3];   // a real rise past the 0.6 step-up, or a gap to clear
  const climb = w0[1] - e.pos.y > 0.3 && (climbable(get, w0[0], w0[1], w0[2]) || climbable(get, Math.floor(e.pos.x), Math.floor(e.pos.y + 0.01), Math.floor(e.pos.z)) || climbable(get, Math.floor(e.pos.x), Math.floor(e.pos.y + 1), Math.floor(e.pos.z)));   // a ladder or vine going up: the body must say it wants up (entities.js climbs only then)
  return { mx: ax - e.pos.x, mz: az - e.pos.z, jump: up && d0 < 1.3, climb, door: BLOCKS[get(w0[0], w0[1], w0[2])]?.door ? w0 : null };
}
// does walking one step along (mx, mz) put the mob over a drop it should not take, or into a hazard?
export function unsafeStep(g, e, mx, mz) {
  const l = Math.hypot(mx, mz); if (l < 1e-6) return false;
  const get = cachedGet(g.world), prof = e.prof ||= profileOf(e);
  const x = Math.floor(e.pos.x + mx / l * 0.8), z = Math.floor(e.pos.z + mz / l * 0.8), y = Math.floor(e.pos.y + 0.01);
  if (hazard(get(x, y, z)) || hazard(get(x, y - 1, z))) return true;
  for (let k = 1; k <= prof.maxFall + 1; k++) { const b = get(x, y - k, z); if (b < 0) return false; if (b > 0 && (BLOCKS[b].solid || BLOCKS[b].liquid)) return hazard(b); }
  return !prof.fly;
}
