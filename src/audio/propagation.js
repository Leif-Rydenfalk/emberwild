// Sound propagation (Leif 2026-11-29: "use the raytracing engine and a lot more powerful audio engine"): every
// positioned sound asks this engine how it gets from its place to your ears before it plays.
//   1. the direct path: a voxel ray from the source to the head; every solid block it crosses hides the sound
//      (opaque a whole, glass / doors / leaves / fences a part): less level and a low-pass (walls keep the lows)
//   2. the leak: when the direct path is blocked and you stand in a room with an opening (portals.js: the
//      flood-filled doors and windows around the head), the sound comes round through that opening: the path is
//      source -> opening -> you, longer and darker, and the voice is heard from the opening itself (its position
//      moves to the door), so a smithy outside is heard through the doorway, not through the wall
//   3. distance: the engine's own attenuation stays (audio.js att); here the air takes the highs with distance
//      (a 20 kHz top at the source, ~5 kHz at 30 blocks, never under 1.2 kHz) and the time of flight is reported
//      for callers that want it (thunder, far hammering)
// The traces are cached per source cell against the head cell for half a second and budgeted per tick (a few
// rays), so a crowd of a hundred sources costs a handful of casts; the cache answers the rest, and a brand-new
// source is traced at once when the budget allows, else it plays by distance alone until its first trace.
// Pure (propagate, airLowpass, occlusionOf) and tested on fake worlds; the Propagation class holds the cache.
import { BLOCKS } from '../blocks.js';

const SPEED = 343;                      // blocks are metres
const POROUS = { glass: 0.25, door: 0.45, leaves: 0.3, fence: 0.2, bars: 0.15, vine: 0.2, plant: 0.1, web: 0.1, trapdoor: 0.4, gate: 0.3 };
const costCache = new Map();
// how much of the sound one block of this id stops (0 air .. 1 a solid opaque wall)
export function blockCost(id) {
  if (id <= 0) return 0;
  let c = costCache.get(id);
  if (c === undefined) {
    const d = BLOCKS[id]; c = 0;
    if (d && (d.solid || d.liquid)) {
      const n = d.name || '';
      const por = Object.keys(POROUS).find(k => n.includes(k) || (k === 'leaves' && d.leaves) || (k === 'glass' && d.glass));
      c = d.liquid ? 0.5 : por ? POROUS[por] : d.opaque === false ? 0.35 : 1;
    }
    costCache.set(id, c);
  }
  return c;
}
// the voxel path from a to b: summed block cost (capped at 4), stepping half a block at a time
export function occlusionOf(world, ax, ay, az, bx, by, bz, cap = 4) {
  const dx = bx - ax, dy = by - ay, dz = bz - az, d = Math.hypot(dx, dy, dz);
  if (d < 0.75) return 0;
  const n = Math.ceil(d / 0.5); let occ = 0, last = -1;
  for (let i = 1; i < n; i++) {
    const t = i / n, x = Math.floor(ax + dx * t), y = Math.floor(ay + dy * t), z = Math.floor(az + dz * t), k = ((x & 1023) << 20) | ((z & 1023) << 10) | (y & 1023);
    if (k === last) continue; last = k;
    const id = world.get(x, y, z); if (id <= 0) continue;
    occ += blockCost(id);
    if (occ >= cap) return cap;
  }
  return occ;
}
// the air: the highs go with distance (and more in rain / fog: wet 0..1)
export function airLowpass(d, wet = 0) { return Math.max(1200, 20000 / Math.pow(1 + d / (18 - wet * 8), 1.3)); }
// what an occlusion of occ blocks does: level (floor 6 %) and a low-pass
export function occluded(occ) { return { gain: Math.max(0.06, Math.pow(0.35, occ)), lp: Math.max(500, 16000 / (1 + occ * 2.5)) }; }   // one stone wall -9 dB and dark; two walls -18 dB

// one answer: { gain 0..1 (on top of the distance law), lp Hz, occ, delay s, via {x,y,z} | null (the opening the
// sound is heard from), path (blocks the sound travelled) }
// portal: the listener's opening (portals.js state: open, dist, dx dy dz, enclosed) or null when outdoors
// occ: an occlusionOf(ax, ay, az, bx, by, bz, cap) of its own (the acoustics worker's Rust kernel), else the JS one over world
export function propagate(world, L, S, { portal = null, wet = 0, maxOcc = 4, occ: occFn = null } = {}) {
  const dx = S.x - L.x, dy = S.y - L.y, dz = S.z - L.z, d = Math.hypot(dx, dy, dz);
  const OCC = occFn || (world?.get ? (ax, ay, az, bx, by, bz, cap) => occlusionOf(world, ax, ay, az, bx, by, bz, cap) : null);
  const occ = OCC ? OCC(L.x, L.y, L.z, S.x, S.y, S.z, maxOcc) : 0;
  const o = occluded(occ), air = airLowpass(d, wet);
  let gain = o.gain, lp = Math.min(air, o.lp), via = null, path = d;
  // round through the door or window: only when the wall takes more than the detour would
  if (occ >= 0.5 && portal && portal.open > 0.05 && portal.dist < 99 && !portal.enclosed) {
    const pd = Math.max(0.5, portal.dist), px = L.x + portal.dx * pd, py = L.y + portal.dy * pd, pz = L.z + portal.dz * pd;
    const leg = Math.hypot(S.x - px, S.y - py, S.z - pz), len = pd + leg;
    // the opening's own occlusion from the source side (a courtyard door still hides what is behind the next house)
    const occ2 = OCC ? OCC(px, py, pz, S.x, S.y, S.z, maxOcc) : 0;
    const g2 = Math.min(1, portal.open) * 0.7 * Math.pow(0.5, occ2) * (d / Math.max(d, len));   // the detour is longer than the straight line: the distance law already used d
    if (g2 > gain) { gain = g2; lp = Math.min(airLowpass(len, wet), 7000 / (1 + occ2 * 2)); via = { x: px, y: py, z: pz }; path = len; }
  }
  return { gain, lp, occ, delay: path / SPEED, via, path, d };
}

// ---------------------------------------------------------------- the engine in the game
const TTL = 1.0, BUDGET = 6;
export class Propagation {
  constructor(A) { this.A = A; this.cache = new Map(); this.budget = BUDGET; this.traces = 0; this.hits = 0; this.lastMs = 0; this.on = true; }
  // every tick: a fresh budget and an old-entry sweep now and then
  tick() {
    this.budget = BUDGET;
    const A = this.A, now = A.now();
    if (((A.probeT | 0) % 40) === 0 && this.cache.size > 512) { for (const [k, e] of this.cache) if (now - e.t > TTL * 4) this.cache.delete(k); }
  }
  // the answer for a source at pos (cached per source cell and head cell); null when the engine is off or there is
  // no world: the caller plays by distance alone
  at(pos, d) {
    const A = this.A, w = A.game?.world; if (!this.on || !w?.get || !pos) return null;
    const L = A.L, k = `${Math.floor(pos.x)},${Math.floor(pos.y)},${Math.floor(pos.z)}|${Math.floor(L.x)},${Math.floor(L.y)},${Math.floor(L.z)}`;
    const now = A.now(); let e = this.cache.get(k);
    if (e && now - e.t < TTL) { this.hits++; return e.r; }
    // the acoustics worker traces it (audio/acousticsbridge.js): asked now, cached when it lands (next tick); the stale
    // answer plays meanwhile, a brand-new source by distance alone
    if (A.ax?.ready) { A.ax.occAsk(k, pos); return e ? e.r : null; }
    if (this.budget <= 0) return e ? e.r : null;        // stale is better than nothing; a new source waits for the next tick
    this.budget--; this.traces++;
    const t0 = typeof performance !== 'undefined' ? performance.now() : 0;
    let r = null;
    try { r = propagate(w, L, pos, { portal: A.ambience?.env?.portal || null, wet: A.ambience?.env?.rain || 0 }); } catch { r = null; }
    this.lastMs = (typeof performance !== 'undefined' ? performance.now() : 0) - t0;
    this.cache.set(k, { t: now, r });
    return r;
  }
}
