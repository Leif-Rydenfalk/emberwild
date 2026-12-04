// Swept AABB collision against block boxes, and voxel raycasting.
import { BLOCKS } from './blocks.js';
import * as OR from './orient.js';
import * as core from './core/core.js';
import { connectKind, collideFor, shapeBoxes } from './connect.js';   // fences and walls 1.5 high where they connect, stair corners, door hinges

const FULL = [[0, 0, 0, 16, 16, 16]];
const CROSS = [[2, 0, 2, 14, 13, 14]];
export function collideBoxes(d) {
  if (!d.solid) return null;
  if (d.collide) return d.collide;
  if (d.shape === 'boxes') return d.boxes;
  return FULL;
}
export function pickBoxes(d) {
  if (d.shape === 'cross') return CROSS;
  if (d.shape === 'boxes') return d.boxes;
  return FULL;
}

// the generator's ground height for an unloaded column (memoised per column for a moment): air above it
const GH = new Map();
export const PHYS = { lodMs: 0, lodN: 0, lodLeft: Infinity };   // lodLeft: ms of cold generator lookups left (entities.js gives the mob loop a few ms a tick; the player's moves are never capped) the generator lookups for unloaded cells (entities.js puts them into tickBy 'phys.lod')
function unloadedAir(world, x, y, z) {
  const g = world.game?.gen; if (!g?.lodSample || world.dim !== 0) return false;
  const k = x * 73856093 ^ z * 19349663;
  let h = GH.get(k);
  if (h === undefined || h[1] !== x || h[2] !== z) {
    if (PHYS.lodLeft <= 0) return false;   // the mobs' share of this tick is spent: solid for now (not cached), asked again next tick
    let top = 1e9; const t0 = performance.now(); try { const q = g.lodSample(0, x, z); top = Math.max(q.h, q.water || 0); } catch { /* unknown: solid */ } const dt = performance.now() - t0; PHYS.lodMs += dt; PHYS.lodN++; PHYS.lodLeft -= dt;
    h = [top, x, z]; if (GH.size > 4096) GH.clear(); GH.set(k, h);
  }
  return y > h[0] + 1;
}
// world.getRaw for a run of nearby integer cells: the column is looked up again only when the cell's column changes
// (getRaw builds a string key per call; a mob's move reads ~80 cells, ~50 mobs a tick: performance round 3). The same
// answer as world.getRaw: the ready column, else a column whose sections landed first, else -1; -1 for a missing section
export function rawReader(world) {
  if (typeof world.column !== 'function' || !world.cols?.get || !world.getRaw) return world.getRaw ? (x, y, z) => world.getRaw(x, y, z) : (x, y, z) => world.get(x, y, z);
  let lcx = NaN, lcz = NaN, lc = null;
  return (x, y, z) => {
    const cx = x >> 4, cz = z >> 4;
    if (cx !== lcx || cz !== lcz) { lcx = cx; lcz = cz; lc = world.column(cx, cz) || world.cols.get(cx + ',' + cz) || null; }
    if (!lc) return -1;
    const sec = lc.secs.get(y >> 4);
    return sec ? sec.get((x & 15) + ((z & 15) << 4) + ((y & 15) << 8)) : -1;
  };
}
// Gathers world-space boxes [x0,y0,z0,x1,y1,z1] overlapping the given aabb into BOX (6 numbers a box, the count is
// returned). Round 4: one flat buffer instead of a new 6-array per box per move (~80 cells a mob, ~50 mobs a tick: the
// largest allocation of the entity tick and a third of its time); the same numbers in the same order as before.
let BOX = new Float64Array(6 * 512);
function gather(world, bb) {
  let n = 0;
  const raw = rawReader(world);
  const x0 = Math.floor(bb[0]) - 1, y0 = Math.floor(bb[1]) - 1, z0 = Math.floor(bb[2]) - 1;
  const x1 = Math.floor(bb[3]) + 1, y1 = Math.floor(bb[4]) + 1, z1 = Math.floor(bb[5]) + 1;
  for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) {
    const b = raw(x, y, z);   // raw: facing variants carry rotated boxes
    if (b === 0) continue;
    // an unloaded cell (its section not streamed in yet): never a wall in the air (Leif 2026-11-29 195650 / 195432: "why
    // can't I fly into it; loading must never stop me moving"). Above the generator's ground there it is air, below it rock
    if (b < 0 && unloadedAir(world, x, y, z)) continue;
    const d = b < 0 ? BLOCKS[1] : BLOCKS[b];
    const boxes = d.solid && connectKind(d) ? (collideFor(d, (dx, dy, dz) => world.get(x + dx, y + dy, z + dz)) || collideBoxes(d)) : collideBoxes(d);
    if (!boxes) continue;
    for (const q of boxes) {
      if ((n + 1) * 6 > BOX.length) { const nb = new Float64Array(BOX.length * 2); nb.set(BOX); BOX = nb; }
      const o = n * 6; BOX[o] = x + q[0] / 16; BOX[o + 1] = y + q[1] / 16; BOX[o + 2] = z + q[2] / 16; BOX[o + 3] = x + q[3] / 16; BOX[o + 4] = y + q[4] / 16; BOX[o + 5] = z + q[5] / 16; n++;
    }
  }
  return n;
}

function clip(axis, n, bb, v) {
  const a1 = (axis + 1) % 3, a2 = (axis + 2) % 3, Q = BOX;
  for (let i = 0, o = 0; i < n; i++, o += 6) {
    if (Q[o + a1 + 3] <= bb[a1] || Q[o + a1] >= bb[a1 + 3] || Q[o + a2 + 3] <= bb[a2] || Q[o + a2] >= bb[a2 + 3]) continue;
    if (v > 0 && Q[o + axis] >= bb[axis + 3] - 1e-7) v = Math.min(v, Q[o + axis] - bb[axis + 3]);
    else if (v < 0 && Q[o + axis + 3] <= bb[axis] + 1e-7) v = Math.max(v, Q[o + axis + 3] - bb[axis]);
  }
  return v;
}
function shift(bb, axis, v) { bb[axis] += v; bb[axis + 3] += v; }

// Moves an entity { pos, w, h } by (dx,dy,dz) with collision. Returns flags.
// Uses 1:1 Rust/WASM (core/src/phys.rs) when loaded; falls back seamlessly to moveJS for unloaded chunks or ?core=js.
export function moveJS(world, e, dx, dy, dz, stepHeight = 0) {
  const hw = e.w / 2;
  const bb = [e.pos.x - hw, e.pos.y, e.pos.z - hw, e.pos.x + hw, e.pos.y + e.h, e.pos.z + hw];
  const want = [dx, dy, dz];
  const sweep = [Math.min(bb[0], bb[0] + dx), Math.min(bb[1], bb[1] + dy), Math.min(bb[2], bb[2] + dz),
    Math.max(bb[3], bb[3] + dx), Math.max(bb[4], bb[4] + dy) + stepHeight, Math.max(bb[5], bb[5] + dz)];
  const boxes = gather(world, sweep);   // (the count of boxes in BOX)
  const orig = bb.slice();
  dy = clip(1, boxes, bb, dy); shift(bb, 1, dy);
  dx = clip(0, boxes, bb, dx); shift(bb, 0, dx);
  dz = clip(2, boxes, bb, dz); shift(bb, 2, dz);
  const onGround = want[1] < 0 && dy !== want[1];
  // step up onto slabs/stairs/blocks
  if (stepHeight > 0 && (e.onGround || onGround) && (dx !== want[0] || dz !== want[2])) {
    const b2 = orig.slice();
    let sy = clip(1, boxes, b2, stepHeight); shift(b2, 1, sy);
    let sx = clip(0, boxes, b2, want[0]); shift(b2, 0, sx);
    let sz = clip(2, boxes, b2, want[2]); shift(b2, 2, sz);
    let down = clip(1, boxes, b2, -sy + (want[1] < 0 ? want[1] : 0)); shift(b2, 1, down);
    if (sx * sx + sz * sz > dx * dx + dz * dz + 1e-6) { bb.splice(0, 6, ...b2); dx = sx; dz = sz; dy = sy + down; }
  }
  e.pos.x = (bb[0] + bb[3]) / 2; e.pos.y = bb[1]; e.pos.z = (bb[2] + bb[5]) / 2;
  return { hitX: dx !== want[0], hitY: dy !== want[1], hitZ: dz !== want[2], onGround: onGround || (want[1] < 0 && dy > want[1] + 1e-9 && dy !== want[1]) };
}
export function move(world, e, dx, dy, dz, stepHeight = 0) {
  if (core.useWasm() && core.hasPhys()) {
    const r = core.physMove(world, e, dx, dy, dz, stepHeight, BLOCKS, OR, connectKind);
    if (r !== null) return r;
  }
  return moveJS(world, e, dx, dy, dz, stepHeight);
}

export function boxFreeJS(world, x0, y0, z0, x1, y1, z1) {
  const n = gather(world, [x0, y0, z0, x1, y1, z1]), Q = BOX;
  for (let i = 0, o = 0; i < n; i++, o += 6) if (Q[o + 3] > x0 && Q[o] < x1 && Q[o + 4] > y0 && Q[o + 1] < y1 && Q[o + 5] > z0 && Q[o + 2] < z1) return false;
  return true;
}
export function boxFree(world, x0, y0, z0, x1, y1, z1) {
  if (core.useWasm() && core.hasPhys()) {
    const r = core.physBoxFree(world, x0, y0, z0, x1, y1, z1, BLOCKS, OR, connectKind);
    if (r !== null) return r;
  }
  return boxFreeJS(world, x0, y0, z0, x1, y1, z1);
}

// DDA voxel raycast; filter(def, id) says what counts as a hit.
export function raycastJS(world, o, d, maxDist, filter) {
  let x = Math.floor(o.x), y = Math.floor(o.y), z = Math.floor(o.z);
  const sx = Math.sign(d.x), sy = Math.sign(d.y), sz = Math.sign(d.z);
  const tdx = Math.abs(1 / d.x), tdy = Math.abs(1 / d.y), tdz = Math.abs(1 / d.z);
  let tx = d.x > 0 ? (x + 1 - o.x) * tdx : (o.x - x) * tdx;
  let ty = d.y > 0 ? (y + 1 - o.y) * tdy : (o.y - y) * tdy;
  let tz = d.z > 0 ? (z + 1 - o.z) * tdz : (o.z - z) * tdz;
  for (let i = 0; i < 200; i++) {
    const raw = world.getRaw ? world.getRaw(x, y, z) : world.get(x, y, z);
    if (raw > 0) {
      // def of the stored id (rotated boxes of facing variants); id = the base id gameplay compares
      const def = BLOCKS[raw], b = def?.orientBase ?? raw;
      if (filter(def, b)) {
        // the shape the player sees: connected fences/walls/panes, stair corners, door hinges
        const pb = connectKind(def) && def.shape === 'boxes' ? (shapeBoxes(def, (dx, dy, dz) => world.get(x + dx, y + dy, z + dz)) || pickBoxes(def)) : pickBoxes(def);
        const hit = rayBoxes(o, d, x, y, z, pb);
        if (hit && hit.t <= maxDist) return { x, y, z, id: b, rawId: raw, def, n: hit.n, t: hit.t, p: hit.p };
      }
    }
    let t;
    if (tx < ty && tx < tz) { t = tx; x += sx; tx += tdx; }
    else if (ty < tz) { t = ty; y += sy; ty += tdy; }
    else { t = tz; z += sz; tz += tdz; }
    if (t > maxDist) return null;
  }
  return null;
}
export const RAY_NON_LIQUID = Object.assign((d) => !d.liquid, { _rayMode: 1 });
export const RAY_LIQUID_OR_SOLID = Object.assign((d) => !!(d.liquid || d.solid), { _rayMode: 2 });

export function raycast(world, o, d, maxDist, filter) {
  if (core.useWasm() && core.hasPhysRay()) {
    const r = core.physRaycast(world, o, d, maxDist, filter, BLOCKS, OR, connectKind);
    if (r !== undefined) return r;
  }
  return raycastJS(world, o, d, maxDist, filter);
}
function rayBoxes(o, d, bx, by, bz, boxes) {
  let best = null;
  for (const q of boxes) {
    const lo = [bx + q[0] / 16, by + q[1] / 16, bz + q[2] / 16], hi = [bx + q[3] / 16, by + q[4] / 16, bz + q[5] / 16];
    const h = rayAABB(o, d, lo, hi);
    if (h && (!best || h.t < best.t)) best = h;
  }
  return best;
}
export function rayAABB(o, d, lo, hi) {
  let tmin = -Infinity, tmax = Infinity, n = null;
  const O = [o.x, o.y, o.z], D = [d.x, d.y, d.z];
  for (let a = 0; a < 3; a++) {
    if (Math.abs(D[a]) < 1e-9) { if (O[a] < lo[a] || O[a] > hi[a]) return null; continue; }
    let t1 = (lo[a] - O[a]) / D[a], t2 = (hi[a] - O[a]) / D[a];
    let s = -1;
    if (t1 > t2) { const t = t1; t1 = t2; t2 = t; s = 1; }
    if (t1 > tmin) { tmin = t1; n = [0, 0, 0]; n[a] = s; }
    tmax = Math.min(tmax, t2);
    if (tmin > tmax) return null;
  }
  if (tmax < 0 || !n) return null;
  const t = Math.max(0, tmin);
  return { t, n, p: [O[0] + D[0] * t, O[1] + D[1] * t, O[2] + D[2] * t] };
}
