// Emberwild caves v7: one blended density field per section (deterministic, section-local).
//
// D(p) < 0 is cave. D is the smooth-min of:
//   noise caves  - cheese chambers (with natural pillars), spaghetti tunnels (width varies 1..6), noodles (thin, many)
//   carved caves - worm tunnels between planned chambers, planned chambers (40-120 across) with spiral ledges,
//                  colossal caverns (200-500 across, 80-200 high) with seas, floating islands, waterfalls, roots
//   openings     - hillside cave mouths every few hundred blocks, ravines (winding, staggered ledges, 80-260 deep),
//                  shafts/sinkholes (some into cavern roofs), all running from the surface to the deep
// Every field is sampled through a two-octave domain warp, and fine detail noise (2-8 blocks) roughens every
// wall, floor and ceiling. Objects join the noise caves with smooth-min, so tunnels flare into chambers and
// ravine floors open into caves without seams. Coarse grids (4 blocks, detail 2 blocks) keep it cheap.
// Fluids: aquifers (local water tables per 3D cell, sealed by stone between cells; lava below y -280),
// cavern seas and island waterfalls. Cave biomes decorate floors and ceilings. Stone varieties and large
// ore veins are placed in the same pass.
import { Simplex, hash3, mulberry } from '../noise.js';
import { BY_NAME as B, BLOCKS } from '../blocks.js';
import { genCore } from './gencore.js';   // Rust/WASM kernels (core/src/gen_caves.rs)

const SEA = 120;
const sstep = (e0, e1, x) => { let t = (x - e0) / (e1 - e0); t = t < 0 ? 0 : t > 1 ? 1 : t; return t * t * (3 - 2 * t); };
function vnoise(x, y, z, s) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z), fx = x - xi, fy = y - yi, fz = z - zi;
  const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy), uz = fz * fz * (3 - 2 * fz);
  let v = 0;
  for (let k = 0; k < 8; k++) { const ax = k & 1, ay = (k >> 1) & 1, az = k >> 2; v += (hash3(xi + ax, yi + ay, zi + az, s) - 0.5) * (ax ? ux : 1 - ux) * (ay ? uy : 1 - uy) * (az ? uz : 1 - uz); }
  return v * 2;
}
function smin(a, b, k) { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; }
const rngOf = (a, b, c, seed) => mulberry((hash3(a, b, c, seed) * 4294967296) >>> 0);

export const CAVE_PARAMS = { noise: true, chambers: true, worms: true, colossal: true, ravines: true, shafts: true, mouths: true, aquifers: true, biomes: true, stones: true, veins: true, ledges: true };

let ID = null;
function ids() {
  if (ID) return ID;
  const n = ['stone', 'duskstone', 'gloomrock', 'water', 'lava', 'bedrock', 'granite', 'diorite', 'andesite', 'tuff', 'copper_ore', 'raw_copper_block', 'raw_iron_block', 'deep_iron_ore', 'iron_ore'];
  ID = {}; for (const k of n) ID[k] = B[k];
  // what a cave may cut through: natural rock, soil and ore (never builds, plants, wood, crystal or feature stone)
  ID.natural = new Uint8Array(65536);
  for (const k of ['stone', 'duskstone', 'gloomrock', 'umbral_stone', 'abyssal_basalt', 'primeval_stone', 'cobbled_duskstone', 'hollow_stone', 'hollow_duskstone', 'dirt', 'grass', 'snowy_grass', 'coarse_dirt', 'gravel', 'sand', 'red_sand', 'sandstone', 'red_sandstone', 'clay', 'mud', 'snow_block', 'packed_ice', 'granite', 'diorite', 'andesite', 'tuff', 'leaf_litter', 'moss_block', 'deep_moss', 'violet_turf', 'glowmoss_block', 'spore_turf', 'withered_grass', 'blighted_soil', 'scorched_earth', 'ashsoil', 'fired_clay', 'rust_clay', 'cream_clay', 'umber_clay', 'rose_clay', 'trodden_path', 'coal_ore', 'iron_ore', 'gold_ore', 'azurite_ore', 'skycrystal_ore', 'copper_ore', 'dusk_coal_ore', 'dusk_iron_ore', 'dusk_gold_ore', 'dusk_azurite_ore', 'dusk_skycrystal_ore', 'deep_coal_ore', 'deep_iron_ore', 'deep_gold_ore', 'deep_azurite_ore', 'deep_skycrystal_ore', 'heartstone_ore', 'raw_copper_block', 'raw_iron_block', 'ancient_bone_block'])
    if (B[k] !== undefined) ID.natural[B[k]] = 1;
  // what can hold a plant: full solid blocks only
  ID.solid = new Uint8Array(65536);
  for (let i = 1; i < BLOCKS.length; i++) { const b = BLOCKS[i]; if (b && b.solid !== false && !b.liquid && b.shape !== 'cross' && b.shape !== 'none') ID.solid[i] = 1; }
  return ID;
}
function N(g) {
  if (g._cvN) return g._cvN;
  const S = k => new Simplex(g.seed + 70000 + k * 7919);
  return (g._cvN = { w1: S(1), w2: S(2), w3: S(3), ch: S(4), sa: S(5), sb: S(6), sw: S(7), na: S(8), nb: S(9), det: S(10), b1: S(11), b2: S(12), gr: S(13), di: S(14), an: S(15), tu: S(16), v1: S(17), v2: S(18), rv: S(19) });
}

// ---------------- planned objects (cached per cell) ----------------
const CH = 128, CHY = 96;           // chamber cells
// numeric cache keys (exact, injective in range; string keys beyond it)
const key3 = (a, b, c) => (a >= -2048 && a < 2048 && c >= -2048 && c < 2048 && b >= -32 && b < 32) ? ((a + 2048) * 4096 + (c + 2048)) * 64 + (b + 32) : a + ',' + b + ',' + c;   // small integers (Smi) near the world centre
const key2 = (a, b) => (a >= -16384 && a < 16384 && b >= -16384 && b < 16384) ? (a + 16384) * 32768 + (b + 16384) : a + ',' + b;
const keyOb = (x, z, band) => (x >= -8388608 && x < 8388608 && z >= -8388608 && z < 8388608 && band >= -16 && band < 16) ? ((x + 8388608) * 16777216 + (z + 8388608)) * 32 + (band + 16) : x + ',' + z + ',' + band;
function cache(g, name) { return g['_cv_' + name] || (g['_cv_' + name] = new Map()); }
function surfaceH(g, x, z) { return g.col(Math.round(x), Math.round(z)).h; }

export function chamberAt(g, gx, gy, gz) {
  const m = cache(g, 'ch'), k = key3(gx, gy, gz);
  { const h = m.get(k); if (h !== undefined) return h; }
  let c = null;
  const seed = g.seed + 71001, depthMid = SEA - gy * CHY;
  if (hash3(gx, gy, gz, seed) < 0.52) {
    const r = rngOf(gx * 31 + gy, gz, 3, seed);
    const x = gx * CH + 30 + r() * (CH - 60), z = gz * CH + 30 + r() * (CH - 60), y = gy * CHY + 20 + r() * (CHY - 40);
    const big = r() < 0.25;
    const rx = big ? 26 + r() * 34 : 10 + r() * 16, rz = rx * (0.6 + r() * 0.8), ry = (big ? 12 : 6) + r() * (big ? 22 : 10);
    const top = surfaceH(g, x, z);
    if (y + ry < top - 14) {
      c = { x, y, z, rx, ry, rz, big, id: (hash3(gx, gy, gz, seed + 1) * 2147483647) | 0, rough: 0.4 + r() * 1.2,
        pillars: [], spiral: big && r() < 0.8, floorK: 0.45 + r() * 0.3 };
      const np = big ? 2 + (r() * 6 | 0) : (r() < 0.4 ? 1 : 0);
      for (let i = 0; i < np; i++) { const a = r() * 6.283, dd = r() * 0.7; c.pillars.push({ x: x + Math.cos(a) * rx * dd, z: z + Math.sin(a) * rz * dd, r: 1.2 + r() * (big ? 4 : 2) }); }
    }
    void depthMid;
  }
  if (m.size > 20000) m.clear();
  m.set(k, c);
  return c;
}
// worm tunnels: each chamber links to its +x, +z and (sometimes) lower neighbours
function wormsOf(g, gx, gy, gz) {
  const m = cache(g, 'wm'), k = key3(gx, gy, gz);
  { const h = m.get(k); if (h !== undefined) return h; }
  const out = [], a = chamberAt(g, gx, gy, gz);
  if (a) {
    const seed = g.seed + 71101;
    for (const [dx, dy, dz, p] of [[1, 0, 0, 0.85], [0, 0, 1, 0.85], [1, -1, 0, 0.5], [0, -1, 1, 0.5], [-1, -1, 0, 0.3]]) {
      const b = chamberAt(g, gx + dx, gy + dy, gz + dz);
      if (!b || hash3(gx * 7 + dx, gy * 5 + dy, gz * 3 + dz, seed) > p) continue;
      out.push(makeWorm(g, [a.x, a.y - a.ry * a.floorK + 2.2, a.z], [b.x, b.y - b.ry * b.floorK + 2.2, b.z], (hash3(gx, gy * 3 + dy, gz * 5 + dx, seed + 1) * 2147483647) | 0, false));
    }
    // a walkable ramp down to the nearest chamber one or two levels below (switchbacks when it is steep):
    // this is what ties shallow chambers (reached from hillside mouths) to the deep network
    const below = [];
    for (let dy = 1; dy <= 2; dy++) for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
      const b = chamberAt(g, gx + dx, gy - dy, gz + dz);
      if (b) below.push([(b.x - a.x) ** 2 + (b.z - a.z) ** 2 + ((b.y - a.y) * 0.5) ** 2, b]);
    }
    below.sort((p, q) => p[0] - q[0]);
    for (let k = 0; k < Math.min(2, below.length); k++) { const b = below[k][1]; out.push(makeRamp(g, [a.x, a.y - a.ry * a.floorK + 2.2, a.z], [b.x, b.y - b.ry * b.floorK + 2.2, b.z], (hash3(gx, gy * 7 + k, gz, seed + 7) * 2147483647) | 0)); }
  }
  if (m.size > 20000) m.clear();
  m.set(k, out);
  return out;
}
// a descending tunnel with a constant gentle slope (1 down per 2 across): it runs toward a helix axis
// halfway to the target, winds down around it as long as needed, then runs on into the target chamber
function makeRamp(g, A, Bp, id) {
  const r = rngOf(id, 3, 4, g.seed), SL = 0.5, STEP = 5;
  const R = 16 + r() * 12, mx = (A[0] + Bp[0]) / 2 + (r() - 0.5) * 20, mz = (A[2] + Bp[2]) / 2 + (r() - 0.5) * 20;
  const pts = [A.slice()];
  let cur = A.slice();
  const go = (tx, tz, ty) => {   // straight run toward (tx, tz) descending at most SL per block (stops at ty)
    for (let k = 0; k < 400; k++) {
      const dx = tx - cur[0], dz = tz - cur[2], dd = Math.hypot(dx, dz);
      if (dd < 1) break;
      const st = Math.min(STEP, dd);
      cur = [cur[0] + dx / dd * st, Math.max(ty, cur[1] - st * SL), cur[2] + dz / dd * st];
      pts.push(cur.slice());
    }
  };
  // phase 1: to the helix ring
  const a0 = Math.atan2(cur[2] - mz, cur[0] - mx);
  go(mx + Math.cos(a0) * R, mz + Math.sin(a0) * R, -1e9);
  // phase 2: wind down until the remaining run to the target can take the rest of the drop
  let ang = a0, dir = r() < 0.5 ? 1 : -1;
  for (let k = 0; k < 2000; k++) {
    const rest = Math.hypot(Bp[0] - cur[0], Bp[2] - cur[2]);
    if (cur[1] - Bp[1] <= rest * SL) break;
    ang += dir * STEP / R;
    cur = [mx + Math.cos(ang) * R, cur[1] - STEP * SL, mz + Math.sin(ang) * R];
    pts.push(cur.slice());
  }
  // phase 3: on into the target
  go(Bp[0], Bp[2], Bp[1]);
  pts.push(Bp.slice());
  const r0 = 2.4 + r() * 1.4;
  let x0 = 1e9, y0 = 1e9, z0 = 1e9, x1 = -1e9, y1 = -1e9, z1 = -1e9;
  for (const p of pts) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); z0 = Math.min(z0, p[2]); z1 = Math.max(z1, p[2]); }
  const pad = r0 * 2.5 + 8;
  return { pts, r0, id, mouth: false, ramp: true, river: false, x0: x0 - pad, x1: x1 + pad, y0: y0 - pad, y1: y1 + pad, z0: z0 - pad, z1: z1 + pad, vary: 0.15 };
}
function makeWorm(g, A, Bp, id, mouth) {
  const r = rngOf(id, 1, 2, g.seed);
  const pts = [A];
  const n = 3 + (r() * 3 | 0);
  for (let i = 1; i < n; i++) { const t = i / n; pts.push([A[0] + (Bp[0] - A[0]) * t + (r() - 0.5) * 40, A[1] + (Bp[1] - A[1]) * t + (r() - 0.5) * 10, A[2] + (Bp[2] - A[2]) * t + (r() - 0.5) * 40]); }
  pts.push(Bp);
  const r0 = mouth ? 3.5 + r() * 2.5 : 2 + r() * 3;
  let x0 = 1e9, y0 = 1e9, z0 = 1e9, x1 = -1e9, y1 = -1e9, z1 = -1e9;
  for (const p of pts) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); z0 = Math.min(z0, p[2]); z1 = Math.max(z1, p[2]); }
  const pad = r0 * 2.5 + 8;
  return { pts, r0, id, mouth, river: mouth ? r() < 0.35 : r() < 0.3, x0: x0 - pad, x1: x1 + pad, y0: y0 - pad, y1: y1 + pad, z0: z0 - pad, z1: z1 + pad, vary: 0.3 + r() * 0.6 };
}
// colossal caverns: rare, one per 1400 cell at most
const COL = 1400;
export function colossalAt(g, gx, gz) {
  const m = cache(g, 'co'), k = key2(gx, gz);
  { const h = m.get(k); if (h !== undefined) return h; }
  let c = null;
  const seed = g.seed + 71201;
  if (hash3(gx, 0, gz, seed) < 0.3) {
    const r = rngOf(gx, 9, gz, seed);
    const x = gx * COL + 300 + r() * (COL - 600), z = gz * COL + 300 + r() * (COL - 600);
    const rx = 100 + r() * 150, rz = rx * (0.6 + r() * 0.6), ry = 40 + r() * 60, y = -40 - r() * 220;
    c = { x, y, z, rx, ry, rz, id: (hash3(gx, 1, gz, seed) * 2147483647) | 0, floor: y - ry * 0.55, sea: y - ry * 0.55 + 8 + r() * 24, islands: [], falls: [], pillars: [] };
    const ni = 3 + (r() * 5 | 0);
    for (let i = 0; i < ni; i++) { const a = r() * 6.283, dd = r() * 0.6; const isl = { x: x + Math.cos(a) * rx * dd, z: z + Math.sin(a) * rz * dd, y: y + (r() - 0.2) * ry * 0.5, r: 8 + r() * 16, t: 4 + r() * 8 }; c.islands.push(isl); c.falls.push({ x: isl.x + isl.r * 0.7, z: isl.z, top: isl.y + 1 }); }
    const np = 2 + (r() * 5 | 0);
    for (let i = 0; i < np; i++) { const a = r() * 6.283, dd = 0.2 + r() * 0.6; c.pillars.push({ x: x + Math.cos(a) * rx * dd, z: z + Math.sin(a) * rz * dd, r: 5 + r() * 9 }); }
    // sinkholes into the roof
    c.sinks = [];
    for (let i = 0; i < 1 + (r() * 2 | 0); i++) { const a = r() * 6.283, dd = r() * 0.5; c.sinks.push({ x: x + Math.cos(a) * rx * dd, z: z + Math.sin(a) * rz * dd }); }
  }
  if (m.size > 2000) m.clear();
  m.set(k, c);
  return c;
}
// ravines: winding 2D paths, deep, staggered walls
const RAV = 640;
function ravineAt(g, gx, gz) {
  const m = cache(g, 'rv'), k = key2(gx, gz);
  { const h = m.get(k); if (h !== undefined) return h; }
  let v = null;
  const seed = g.seed + 71301;
  if (hash3(gx, 0, gz, seed) < 0.5) {
    const r = rngOf(gx, 4, gz, seed);
    const x = gx * RAV + 120 + r() * (RAV - 240), z = gz * RAV + 120 + r() * (RAV - 240), c0 = g.col(Math.round(x), Math.round(z));
    if (c0.water < 0) {
      let a = r() * 6.283, p = [x, z]; const pts = [p.slice()], L = 140 + r() * 260, n = 6 + (r() * 4 | 0);
      for (let i = 0; i < n; i++) { a += (r() - 0.5) * 0.9; p = [p[0] + Math.cos(a) * L / n, p[1] + Math.sin(a) * L / n]; pts.push(p.slice()); }
      let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9; for (const q of pts) { x0 = Math.min(x0, q[0]); x1 = Math.max(x1, q[0]); z0 = Math.min(z0, q[1]); z1 = Math.max(z1, q[1]); }
      const w = 4 + r() * 9;
      let tmin = 1e9, tmax = -1e9; for (const q of pts) { const hh = surfaceH(g, q[0], q[1]); tmin = Math.min(tmin, hh); tmax = Math.max(tmax, hh); }
      let Lr = 0; for (let i = 0; i < pts.length - 1; i++) Lr += Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]);
      const dep = Math.min(80 + r() * 180, Lr * 0.45 * 0.78);
      v = { pts, w, depth: dep, y0: tmin - dep - 20, y1: tmax + 30, id: (hash3(gx, 5, gz, seed) * 2147483647) | 0, ledge: 1 + r() * 2.5, x0: x0 - w * 2 - 6, x1: x1 + w * 2 + 6, z0: z0 - w * 2 - 6, z1: z1 + w * 2 + 6 };
    }
  }
  if (m.size > 4000) m.clear();
  m.set(k, v);
  return v;
}
// shafts and hillside mouths: 2D cells
const SHA = 200, MOU = 140;   // more entrances everywhere (Leif): shafts every ~200, hillside mouths every ~140 blocks
function shaftAt(g, gx, gz) {
  const m = cache(g, 'sh'), k = key2(gx, gz);
  { const h = m.get(k); if (h !== undefined) return h; }
  let v = null;
  const seed = g.seed + 71401;
  if (hash3(gx, 0, gz, seed) < 0.45) {
    const r = rngOf(gx, 6, gz, seed), x = gx * SHA + 30 + r() * (SHA - 60), z = gz * SHA + 30 + r() * (SHA - 60), c = g.col(Math.round(x), Math.round(z));
    if (c.water < 0 && !c.road && c.settle <= 0) {
      v = { x, z, top: c.h + 2, bottom: c.h - 60 - r() * 160, r: 2.2 + r() * 4.5, id: (hash3(gx, 7, gz, seed) * 2147483647) | 0, spiral: true };
      // drop into a chamber below if one is near: the shaft bends toward it on the way down
      const tgt = nearestChamber(g, x, v.bottom, z, 1);
      if (tgt && Math.hypot(tgt.x - x, tgt.z - z) < 60 + tgt.rx) { v.bottom = tgt.y - tgt.ry * 0.2; v.tx = tgt.x; v.tz = tgt.z; }
    }
  }
  if (m.size > 8000) m.clear();
  m.set(k, v);
  return v;
}
function mouthAt(g, gx, gz) {
  const m = cache(g, 'mo'), k = key2(gx, gz);
  { const h = m.get(k); if (h !== undefined) return h; }
  let v = null;
  const seed = g.seed + 71501;
  if (hash3(gx, 0, gz, seed) < 0.85) {
    const r = rngOf(gx, 8, gz, seed);
    // look for a hillside in the cell: steep, dry, not a road or a settlement
    for (let t = 0; t < 14 && !v; t++) {
      const x = Math.round(gx * MOU + 20 + r() * (MOU - 40)), z = Math.round(gz * MOU + 20 + r() * (MOU - 40)), c = g.col(x, z);
      if (c.water >= 0 || c.road || c.settle > 0 || c.h < SEA + 6) continue;
      const hx = g.col(x + 3, z).h - g.col(x - 3, z).h, hz = g.col(x, z + 3).h - g.col(x, z - 3).h, sl = Math.hypot(hx, hz) / 6;
      if (sl < 0.42) continue;
      const a = Math.atan2(hz, hx);   // uphill: into the hill
      const len = 80 + r() * 150, drop = Math.min(len * 0.62, 50 + r() * 110), ent = [x - Math.cos(a) * 2, c.h - 1.5, z - Math.sin(a) * 2];
      let end = [x + Math.cos(a) * len, c.h - drop, z + Math.sin(a) * len];
      // lead somewhere: aim for the nearest planned chamber around the natural end point
      const tgt = nearestChamber(g, end[0], end[1], end[2], 1);
      if (tgt && Math.hypot(tgt.x - x, tgt.z - z) < 320 && (c.h - (tgt.y - tgt.ry * tgt.floorK)) < Math.hypot(tgt.x - x, tgt.z - z) * 0.7) end = [tgt.x, tgt.y - tgt.ry * tgt.floorK + 2.2, tgt.z];
      v = makeWorm(g, ent, end, (hash3(gx, 9, gz, seed) * 2147483647) | 0, true);
      v.top = c.h + 3;
    }
    // flat land: no hillside in this cell, so the way down starts as a sloping hole in open ground
    if (!v && r() < 0.6) {
      for (let t = 0; t < 6 && !v; t++) {
        const x = Math.round(gx * MOU + 30 + r() * (MOU - 60)), z = Math.round(gz * MOU + 30 + r() * (MOU - 60)), c = g.col(x, z);
        if (c.water >= 0 || c.road || c.settle > 0 || c.h < SEA + 6) continue;
        const a = r() * 6.283, len = 90 + r() * 120, drop = Math.min(len * 0.55, 50 + r() * 90);
        let end = [x + Math.cos(a) * len, c.h - drop, z + Math.sin(a) * len];
        const tgt = nearestChamber(g, end[0], end[1], end[2], 1);
        if (tgt && Math.hypot(tgt.x - x, tgt.z - z) < 320 && (c.h - (tgt.y - tgt.ry * tgt.floorK)) < Math.hypot(tgt.x - x, tgt.z - z) * 0.6) end = [tgt.x, tgt.y - tgt.ry * tgt.floorK + 2.2, tgt.z];
        v = makeWorm(g, [x, c.h - 1.5, z], end, (hash3(gx, 10, gz, seed) * 2147483647) | 0, true);
        v.top = c.h + 3; v.flat = true;
      }
    }
  }
  if (m.size > 8000) m.clear();
  m.set(k, v);
  return v;
}

function nearestChamber(g, x, y, z, R) {
  let best = null, bd = 1e18;
  const gx0 = Math.floor(x / CH), gy0 = Math.floor(y / CHY), gz0 = Math.floor(z / CH);
  for (let gx = gx0 - R; gx <= gx0 + R; gx++) for (let gy = gy0 - R; gy <= gy0 + R; gy++) for (let gz = gz0 - R; gz <= gz0 + R; gz++) {
    const c = chamberAt(g, gx, gy, gz);
    if (!c) continue;
    const d = (c.x - x) ** 2 + ((c.y - y) * 1.5) ** 2 + (c.z - z) ** 2;
    if (d < bd) { bd = d; best = c; }
  }
  return best;
}
// extra planned mouths from composed landscapes (huge valley cave entrances): fn() -> [{ ent, end, r0, id }]
export function registerMouthProvider(g, fn) { g._cvMouthFn = fn; }
function providedMouths(g) {
  if (g._cvProvided) return g._cvProvided;
  const list = [];
  try { for (const m of (g._cvMouthFn ? g._cvMouthFn() : [])) { const w = makeWorm(g, m.ent, m.end, m.id, true); w.r0 = m.r0; const pad = m.r0 * 2.5 + 8; w.x0 = Math.min(m.ent[0], m.end[0]) - pad; w.x1 = Math.max(m.ent[0], m.end[0]) + pad + 40; w.z0 = Math.min(m.ent[2], m.end[2]) - pad - 40; w.z1 = Math.max(m.ent[2], m.end[2]) + pad + 40; w.x0 -= 40; w.y0 = Math.min(m.ent[1], m.end[1]) - pad - 10; w.y1 = Math.max(m.ent[1], m.end[1]) + pad + 10; list.push(w); } } catch (e) { /* never break caves */ }
  return (g._cvProvided = list);
}
function objectsCached(g, ox, oy, oz) {
  const m = cache(g, 'ob'), band = Math.floor(oy / 48), k = keyOb(ox, oz, band);
  let o = m.get(k);
  if (!o) { o = objectsFor(g, ox, band * 48, oz, ox + 15, band * 48 + 47, oz + 15); if (m.size > 3000) m.clear(); m.set(k, o); }
  // a shallow copy: carveSection narrows worm and mouth lists to the section
  return { chambers: o.chambers, worms: o.worms, colossal: o.colossal, ravines: o.ravines, shafts: o.shafts, mouths: o.mouths };
}
function objectsFor(g, x0, y0, z0, x1, y1, z1) {
  const out = { chambers: [], worms: [], colossal: [], ravines: [], shafts: [], mouths: [] };
  const P = CAVE_PARAMS;
  if (P.chambers || P.worms) for (let gx = Math.floor((x0 - 260) / CH); gx <= Math.floor((x1 + 260) / CH); gx++) for (let gz = Math.floor((z0 - 260) / CH); gz <= Math.floor((z1 + 260) / CH); gz++) for (let gy = Math.floor((y0 - 100) / CHY); gy <= Math.floor((y1 + 230) / CHY); gy++) {
    const c = P.chambers ? chamberAt(g, gx, gy, gz) : null;
    if (c && c.x + c.rx + 12 >= x0 && c.x - c.rx - 12 <= x1 && c.z + c.rz + 12 >= z0 && c.z - c.rz - 12 <= z1 && c.y + c.ry + 12 >= y0 && c.y - c.ry - 12 <= y1) out.chambers.push(c);
    if (P.worms) for (const w of wormsOf(g, gx, gy, gz)) if (w.x1 >= x0 && w.x0 <= x1 && w.z1 >= z0 && w.z0 <= z1 && w.y1 >= y0 && w.y0 <= y1) out.worms.push(w);
  }
  if (P.colossal) for (let gx = Math.floor((x0 - 300) / COL); gx <= Math.floor((x1 + 300) / COL); gx++) for (let gz = Math.floor((z0 - 300) / COL); gz <= Math.floor((z1 + 300) / COL); gz++) {
    const c = colossalAt(g, gx, gz);
    if (!c) continue;
    if (c.x + c.rx + 30 >= x0 && c.x - c.rx - 30 <= x1 && c.z + c.rz + 30 >= z0 && c.z - c.rz - 30 <= z1 && c.y + c.ry + 30 >= y0 && c.y - c.ry - 30 <= y1) out.colossal.push(c);
    for (const s of c.sinks) if (Math.abs(s.x - (x0 + x1) / 2) < 40 && Math.abs(s.z - (z0 + z1) / 2) < 40) out.shafts.push({ x: s.x, z: s.z, top: surfaceH(g, s.x, s.z) + 2, bottom: c.y + c.ry * 0.5, r: 7 + (c.id & 7), id: c.id + 1, spiral: true });
  }
  if (P.ravines) for (let gx = Math.floor((x0 - 300) / RAV); gx <= Math.floor((x1 + 300) / RAV); gx++) for (let gz = Math.floor((z0 - 300) / RAV); gz <= Math.floor((z1 + 300) / RAV); gz++) {
    const v = ravineAt(g, gx, gz);
    if (v && v.x1 >= x0 && v.x0 <= x1 && v.z1 >= z0 && v.z0 <= z1 && v.y1 >= y0 && v.y0 <= y1) out.ravines.push(v);
  }
  if (P.shafts) for (let gx = Math.floor((x0 - 130) / SHA); gx <= Math.floor((x1 + 130) / SHA); gx++) for (let gz = Math.floor((z0 - 130) / SHA); gz <= Math.floor((z1 + 130) / SHA); gz++) {
    const v = shaftAt(g, gx, gz);
    if (v && Math.max(v.x, v.tx ?? v.x) + v.r + 12 >= x0 && Math.min(v.x, v.tx ?? v.x) - v.r - 12 <= x1 && Math.max(v.z, v.tz ?? v.z) + v.r + 12 >= z0 && Math.min(v.z, v.tz ?? v.z) - v.r - 12 <= z1 && v.top >= y0 && v.bottom <= y1) out.shafts.push(v);
  }
  if (P.mouths) for (let gx = Math.floor((x0 - 560) / MOU); gx <= Math.floor((x1 + 560) / MOU); gx++) for (let gz = Math.floor((z0 - 560) / MOU); gz <= Math.floor((z1 + 560) / MOU); gz++) {   // a mouth tunnel may run 500+ from its cell
    const v = mouthAt(g, gx, gz);
    if (v && v.x1 >= x0 && v.x0 <= x1 && v.z1 >= z0 && v.z0 <= z1 && v.y1 >= y0 && v.y0 <= y1) out.mouths.push(v);
  }
  for (const w of providedMouths(g)) if (w.x1 >= x0 && w.x0 <= x1 && w.z1 >= z0 && w.z0 <= z1 && w.y1 >= y0 && w.y0 <= y1) out.mouths.push(w);
  return out;
}

// ---------------- SDFs ----------------
function _segDistUnused(px, py, pz, a, b) {
  const vx = b[0] - a[0], vy = b[1] - a[1], vz = b[2] - a[2], L2 = vx * vx + vy * vy + vz * vz || 1;
  let t = ((px - a[0]) * vx + (py - a[1]) * vy + (pz - a[2]) * vz) / L2; t = t < 0 ? 0 : t > 1 ? 1 : t;
  const dx = px - a[0] - vx * t, dy = py - a[1] - vy * t, dz = pz - a[2] - vz * t;
  return [Math.sqrt(dx * dx + dy * dy * 1.4 + dz * dz), t];
}
let WCY = 0, WCX = 0, WCZ = 0, WR = 2;   // centre-line height and radius of the last wormSDF query (floors, river channels)
function wormSDF(w, x, y, z, segs) {
  let best = 1e9, bu = 0;
  for (const i of segs) {
    const a = w.pts[i], b = w.pts[i + 1], vx = b[0] - a[0], vy = b[1] - a[1], vz = b[2] - a[2], L2 = vx * vx + vy * vy + vz * vz || 1;
    let t = ((x - a[0]) * vx + (y - a[1]) * vy + (z - a[2]) * vz) / L2; t = t < 0 ? 0 : t > 1 ? 1 : t;
    const dx = x - a[0] - vx * t, dy = y - a[1] - vy * t, dz = z - a[2] - vz * t, d = dx * dx + dy * dy * 1.4 + dz * dz;
    if (d < best) { best = d; bu = i + t; WCY = a[1] + vy * t; WCX = a[0] + vx * t; WCZ = a[2] + vz * t; }
  }
  const u = bu / (w.pts.length - 1);
  let r = w.r0 * (1 + w.vary * Math.sin(u * 23 + w.id % 97) * Math.cos(u * 9.7 + w.id % 13));   // width changes along the tunnel
  if (w.mouth) r *= 1 + 1.4 * Math.max(0, 1 - u * 6);                   // flared, overhanging mouth
  WR = Math.max(1.6, r);
  return Math.sqrt(best) - WR;
}
function segsNear(w, x0, y0, z0, x1, y1, z1) {
  const out = [], pad = w.r0 * 2.5 + 10;
  for (let i = 0; i < w.pts.length - 1; i++) {
    const a = w.pts[i], b = w.pts[i + 1];
    if (Math.max(a[0], b[0]) + pad < x0 || Math.min(a[0], b[0]) - pad > x1 || Math.max(a[1], b[1]) + pad < y0 || Math.min(a[1], b[1]) - pad > y1 || Math.max(a[2], b[2]) + pad < z0 || Math.min(a[2], b[2]) - pad > z1) continue;
    out.push(i);
  }
  return out;
}

// ---------------- the section pass ----------------
// d: Uint16Array, base: index of (ox, oy, oz) inside d; layout x + z*16 + y*256.
// surf (surface band): { h: Int16Array(256), cap: Int16Array(256) max y noise caves may reach, wet: Uint8Array, cold: Uint8Array }
// Returns true if anything changed.
// Direct-mapped cache of noise lattice values by world lattice point (per generator, per lattice). Sections
// share the faces of their coarse grids with their six neighbours, so most points are computed once.
// Exact: a slot holds the very values the noise gives at that point (Float32, as the grids store them).
function latticeCache(g, name, nv) {
  const all = g._lattice || (g._lattice = {});
  let C = all[name];
  if (C) return C;
  const BITS = 17, M = (1 << BITS) - 1, kx = new Int32Array(M + 1), ky = new Int32Array(M + 1).fill(-2147483648), kz = new Int32Array(M + 1);
  const slotOf = (ix, iy, iz) => (Math.imul(ix, 73856093) ^ Math.imul(iy, 19349663) ^ Math.imul(iz, 83492791)) & M;
  C = all[name] = {
    v: new Float32Array((M + 1) * nv),
    find(ix, iy, iz) { const s = slotOf(ix, iy, iz); return ky[s] === iy && kx[s] === ix && kz[s] === iz ? s : -1; },
    put(ix, iy, iz) { const s = slotOf(ix, iy, iz); kx[s] = ix; ky[s] = iy; kz[s] = iz; return s; },
  };
  return C;
}
// Hot-path layout (performance only, results are bit-identical to the single-function version): the pass is
// split into small monomorphic functions (stable object shapes, indexed loops, no per-voxel allocation) so V8
// optimises each once instead of deoptimising and re-entering one huge function through OSR every section.
const genArr = () => { const a = [null]; a.pop(); return a; };   // PACKED_ELEMENTS from the start (one elements kind everywhere)
// a worm or mouth narrowed to a section / cell: one shape for every kind of tunnel (worm, ramp, mouth, provided mouth)
// per segment of a tunnel's centre line, once per tunnel: start point, direction and squared length (|| 1), the very
// values tubeSDF used to recompute from pts for every voxel
function segData(w) {
  let S = w._sd;
  if (S && S.length === (w.pts.length - 1) * 7) return S;
  const pts = w.pts; S = new Float64Array((pts.length - 1) * 7);
  for (let i = 0; i < pts.length - 1; i++) { const a = pts[i], b = pts[i + 1], vx = b[0] - a[0], vy = b[1] - a[1], vz = b[2] - a[2], o = i * 7; S[o] = a[0]; S[o + 1] = a[1]; S[o + 2] = a[2]; S[o + 3] = vx; S[o + 4] = vy; S[o + 5] = vz; S[o + 6] = vx * vx + vy * vy + vz * vz || 1; }
  w._sd = S;
  return S;
}
function tubeRec(w, segs) { return { w, segs, pts: w.pts, sd: segData(w), n1: w.pts.length - 1, r0: w.r0, vary: w.vary, i97: w.id % 97, i13: w.id % 13, mouth: !!w.mouth, river: !!w.river }; }
function narrowTubes(list, sx0, sy0, sz0, sx1, sy1, sz1) {
  const out = genArr();
  for (let k = 0; k < list.length; k++) { const w = list[k], segs = segsNear(w, sx0, sy0, sz0, sx1, sy1, sz1); if (segs.length) out.push(tubeRec(w, segs)); }
  return out;
}
function tubeSDF(o, x, y, z) {
  const segs = o.segs, S = o.sd;
  let best = 1e9, bu = 0;
  for (let k = 0; k < segs.length; k++) {
    const i = segs[k], q = i * 7, a0 = S[q], a1 = S[q + 1], a2 = S[q + 2], vx = S[q + 3], vy = S[q + 4], vz = S[q + 5], L2 = S[q + 6];
    let t = ((x - a0) * vx + (y - a1) * vy + (z - a2) * vz) / L2; t = t < 0 ? 0 : t > 1 ? 1 : t;
    const dx = x - a0 - vx * t, dy = y - a1 - vy * t, dz = z - a2 - vz * t, d = dx * dx + dy * dy * 1.4 + dz * dz;
    if (d < best) { best = d; bu = i + t; WCY = a1 + vy * t; WCX = a0 + vx * t; WCZ = a2 + vz * t; }
  }
  const u = bu / o.n1;
  let r = o.r0 * (1 + o.vary * Math.sin(u * 23 + o.i97) * Math.cos(u * 9.7 + o.i13));   // width changes along the tunnel
  if (o.mouth) r *= 1 + 1.4 * Math.max(0, 1 - u * 6);                   // flared, overhanging mouth
  WR = Math.max(1.6, r);
  return Math.sqrt(best) - WR;
}
// per-voxel outputs of the object terms (module scratch: generation is synchronous)
let V_Do = 99, V_open = false, V_river = false, V_tun = 99, V_bridge = false;
function chambersTerm(list, X, Y, Z, y, WY, det) {
  let Do = V_Do;
  for (let k = 0; k < list.length; k++) {
    const c = list[k];
    if (Math.abs(X - c.x) > c.rx + 10 || Math.abs(Z - c.z) > c.rz + 10 || Math.abs(Y - c.y) > c.ry + 10) continue;
    const q = Math.sqrt(((X - c.x) / c.rx) ** 2 + ((Y - c.y) / c.ry) ** 2 + ((Z - c.z) / c.rz) ** 2);
    let s = (q - 1) * Math.min(c.rx, c.ry, c.rz) * 0.9 - det * c.rough;
    s = Math.max(s, (c.y - c.ry * c.floorK) - (y + WY * 0.15) + det * 0.15);   // a level floor you can walk
    const pl = c.pillars;
    for (let j = 0; j < pl.length; j++) { const p = pl[j]; s = Math.max(s, p.r * (1 + 0.6 * Math.abs((Y - c.y) / c.ry)) - Math.hypot(X - p.x, Z - p.z)); }
    if (CAVE_PARAMS.ledges && c.spiral) s = Math.max(s, ledge(X, Y, Z, c.x, c.z, c.y - c.ry, c.ry * 2, s));
    Do = smin(Do, s, 6);
  }
  V_Do = Do;
}
// tunnels keep a smooth floor that follows the centre line (walkable: the line never climbs > ~35 degrees)
function tubesTerm(list, Xt, Yt, Zt, det, dk, isMouth) {
  for (let k = 0; k < list.length; k++) {
    const o = list[k];
    let s = tubeSDF(o, Xt, Yt, Zt) - det * dk; const fl = WCY - WR * 0.55; const hd = Math.hypot(Xt - WCX, Zt - WCZ);
    if (Yt < fl && Yt > fl - 2.2 && hd < WR * 0.9) V_bridge = true;
    if (Yt > fl - 1.5) s = Math.max(s, fl - Yt);
    if (Yt >= fl && Yt < fl + 2.6 && hd < 1.3) s = Math.min(s, -1);
    if (isMouth && s < 2) V_open = true;
    if (o.river && s < 0 && Yt < fl + 1) V_river = true;
    if (s < V_tun) V_tun = s;
    V_Do = smin(V_Do, s, 3);
  }
}
function colossalTerm(list, X, Y, Z, det, Dn) {
  for (let k = 0; k < list.length; k++) {
    const c = list[k];
    const q = Math.sqrt(((X - c.x) / c.rx) ** 2 + ((Y - c.y) / c.ry) ** 2 + ((Z - c.z) / c.rz) ** 2);
    if (q > 1.25) continue;
    let s = (q - 1) * c.ry * 0.9 - det * 3 + Dn * 0.25;
    s = Math.max(s, c.floor + Math.sin(X / 23 + c.id % 7) * Math.cos(Z / 29) * 6 - Y);
    for (const p of c.pillars) s = Math.max(s, p.r * (1 + 0.7 * Math.abs((Y - c.y) / c.ry)) - Math.hypot(X - p.x, Z - p.z) + det);
    for (const isl of c.islands) { const iq = Math.hypot((X - isl.x) / isl.r, (Z - isl.z) / isl.r), up = Y - isl.y; if (iq < 1.3 && up > -isl.t * 3 && up < 2) s = Math.max(s, -((iq - 1) * isl.r + Math.max(0, -up) * (isl.r / (isl.t * 3)) - det)); }
    if (CAVE_PARAMS.ledges) s = Math.max(s, ledge(X, Y, Z, c.x, c.z, c.floor, c.ry * 1.6, s));
    V_Do = smin(V_Do, s, 10);
  }
}
// ravines near the current column (2D in plan: distance to the path and the ground height once per column)
const RV_V = [], RV_DD = new Float64Array(64), RV_UT = new Float64Array(64), RV_TOP = new Float64Array(64);
let RV_N = 0;
function ravinesTerm(X, Y, x, y, det) {
  for (let k = 0; k < RV_N; k++) {
    const v = RV_V[k], top = RV_TOP[k], ut = RV_UT[k], ramp = Math.min(1, ut / 0.45, (1 - ut) / 0.45), bot = top - v.depth * ramp;   // walk in at either end
    if (Y < bot - 6 || y > top + 1) continue;
    const f = (top - Y) / v.depth, ends = Math.min(1, ut * 6, (1 - ut) * 6);
    const stepOff = Math.floor((Y + (v.id & 31)) / 5) % 2 ? v.ledge : 0;                     // staggered ledges
    const hw = (v.w * (1 - Math.pow(Math.max(0, f), 1.6)) * (0.75 + 0.5 * (0.5 + 0.5 * Math.sin(ut * 17 + v.id % 50) * Math.cos(Y / 13))) + stepOff) * ends + 0.6;
    const s = RV_DD[k] + (X - x) * 0.6 - hw - det * 0.9;
    if (s < 2 && y >= top - 3) V_open = true;
    V_Do = smin(V_Do, Math.max(s, bot - Y), 4);
  }
}
function shaftsTerm(list, X, Y, Z, y, det, surfH) {
  for (let k = 0; k < list.length; k++) {
    const s0 = list[k];
    if (y > s0.top || y < s0.bottom - 4) continue;
    const bend = s0.tx !== undefined ? Math.max(0, Math.min(1, (s0.top - y) / Math.max(1, s0.top - s0.bottom))) : 0;
    const ax = s0.x + (s0.tx !== undefined ? (s0.tx - s0.x) * bend * bend : 0) + Math.sin(y / 17 + s0.id % 71) * 3.5, az = s0.z + (s0.tz !== undefined ? (s0.tz - s0.z) * bend * bend : 0) + Math.cos(y / 21 + s0.id % 37) * 3.5;
    let s = Math.hypot(X - ax, Z - az) - s0.r * (1 + 0.3 * Math.sin(y / 7 + s0.id % 31)) - det;
    if (CAVE_PARAMS.ledges && s0.r > 3) s = Math.max(s, ledge(X, Y, Z, ax, az, s0.bottom, s0.top - s0.bottom, s));
    if (s < 2 && y >= surfH - 3) V_open = true;
    V_Do = smin(V_Do, Math.max(s, s0.bottom - Y), 3);
  }
}
// coarse grid (4 blocks): warp displacement and noise-cave density (cols 0-3 of G)
function coarseGrid(g, n, G, ox, oy, oz) {
  const P = CAVE_PARAMS, LC = latticeCache(g, 'g4', 4), LV = LC.v;
  for (let gz = 0; gz < 5; gz++) for (let gx = 0; gx < 5; gx++) for (let gy = 0; gy < 5; gy++) {
    const x = ox + gx * 4, y = oy + gy * 4, z = oz + gz * 4, o = ((gz * 5 + gx) * 5 + gy) * 12;
    // lattice points are shared with the neighbouring sections: computed once per world position
    const slot = LC.find(x >> 2, y >> 2, z >> 2);
    if (slot >= 0) { const b = slot * 4; G[o] = LV[b]; G[o + 1] = LV[b + 1]; G[o + 2] = LV[b + 2]; G[o + 3] = LV[b + 3]; continue; }
    // two-octave warp
    const fine = n.w2.n3(x / 19, y / 15, z / 19);
    const wx = n.w1.n3(x / 70, y / 50, z / 70) * 14 + fine * 4;
    const wy = n.w2.n3(x / 70, y / 50, z / 70) * 9 + fine * 2;
    const wz = n.w3.n3(x / 70, y / 50, z / 70) * 14 - n.w3.n3(x / 19, y / 15, z / 19) * 4;
    const X = x + wx, Y = y + wy, Z = z + wz, dep = SEA + 20 - y;
    let D = 99;
    if (P.noise) {
      // cheese: big rooms with natural pillars; more common deeper (scaled classic distribution)
      const ch = n.ch.n3(X / 90, Y / 55, Z / 90) * 0.75 + n.ch.n3(X / 34, Y / 24, Z / 34) * 0.25;
      const cthr = 0.42 - 0.1 * sstep(20, 260, dep) + 0.14 * sstep(60, -20, dep) - 0.13 * sstep(110, 230, dep);   // the deep dark: many more and bigger rooms (Leif: like Minecraft)
      D = (cthr - ch) * 30;
      // spaghetti: long winding tunnels, width 1..6
      const sa = n.sa.n3(X / 75, Y / 45, Z / 75), sb = n.sb.n3(X / 75, Y / 45, Z / 75), sw = 0.04 + 0.08 * (n.sw.n3(X / 120, Y / 80, Z / 120) * 0.5 + 0.5) + 0.05 * sstep(110, 230, dep);
      D = smin(D, (Math.sqrt(sa * sa + sb * sb) - sw) * 55, 4);
      // noodles: very thin and many, mostly mid depths
      const na = n.na.n3(X / 28, Y / 20, Z / 28), nb = n.nb.n3(X / 28, Y / 20, Z / 28);
      D = smin(D, (Math.max(Math.abs(na), Math.abs(nb)) - 0.045 * sstep(-10, 60, dep)) * 50, 2);
    }
    G[o] = D; G[o + 1] = wx; G[o + 2] = wy; G[o + 3] = wz;
    { const b = LC.put(x >> 2, y >> 2, z >> 2) * 4; if (b >= 0) { LV[b] = D; LV[b + 1] = wx; LV[b + 2] = wy; LV[b + 3] = wz; } }
  }
}
// trilinear weights of the 8-block grid at the 4-block grid points (axis offsets 0, 0.5, 1 per point)
const SLW = (() => {
  const w = new Float64Array(125 * 8), base = new Int32Array(125);
  for (let gz = 0; gz < 5; gz++) for (let gx = 0; gx < 5; gx++) for (let gy = 0; gy < 5; gy++) {
    const ix = Math.min(1, gx >> 1), iy = Math.min(1, gy >> 1), iz = Math.min(1, gz >> 1), fx = (gx - ix * 2) / 2, fy = (gy - iy * 2) / 2, fz = (gz - iz * 2) / 2, p = (gz * 5 + gx) * 5 + gy;
    base[p] = ((iz * 3 + ix) * 3 + iy) * 8;
    for (let k = 0; k < 8; k++) { const ax = k & 1, ay = (k >> 1) & 1, az = k >> 2; w[p * 8 + k] = (ax ? fx : 1 - fx) * (ay ? fy : 1 - fy) * (az ? fz : 1 - fz); }
  }
  return { w, base, off: [0, 3 * 8, 1 * 8, 4 * 8, 9 * 8, 12 * 8, 10 * 8, 13 * 8] };   // corner k -> SL offset ((az*3 + ax)*3 + ay)*8
})();
// slow fields (biome selectors, stone blobs, ore veins) on an 8-block grid, interpolated into the 4-block grid (cols 4-11 of G)
function slowGrid(g, n, G, ox, oy, oz) {
  const P = CAVE_PARAMS, SL = g._cvSL || (g._cvSL = new Float32Array(27 * 8)), LS = latticeCache(g, 'g8', 8), LV = LS.v;
  for (let gz = 0; gz < 3; gz++) for (let gx = 0; gx < 3; gx++) for (let gy = 0; gy < 3; gy++) {
    const x = ox + gx * 8, y = oy + gy * 8, z = oz + gz * 8, o = ((gz * 3 + gx) * 3 + gy) * 8;
    const sl = LS.find(x >> 3, y >> 3, z >> 3);
    if (sl >= 0) { for (let q = 0; q < 8; q++) SL[o + q] = LV[sl * 8 + q]; continue; }
    SL[o] = n.b1.n3(x / 200, y / 140, z / 200); SL[o + 1] = n.b2.n3(x / 200, y / 140, z / 200);
    SL[o + 2] = P.stones ? n.gr.n3(x / 40, y / 30, z / 40) : 0; SL[o + 3] = P.stones ? n.di.n3(x / 40, y / 30, z / 40) : 0;
    SL[o + 4] = P.stones ? n.an.n3(x / 40, y / 30, z / 40) : 0; SL[o + 5] = P.stones ? n.tu.n3(x / 44, y / 30, z / 44) : 0;
    SL[o + 6] = P.veins ? n.v1.n3(x / 70, y / 60, z / 70) : 0; SL[o + 7] = P.veins ? n.v2.n3(x / 30, y / 30, z / 30) : 0;
    { const b = LS.put(x >> 3, y >> 3, z >> 3) * 8; if (b >= 0) for (let q = 0; q < 8; q++) LV[b + q] = SL[o + q]; }
  }
  const W = SLW.w, WB0 = SLW.base, OFF = SLW.off;
  for (let p = 0; p < 125; p++) {
    const o = p * 12, sb = WB0[p], wp = p * 8;
    for (let q = 0; q < 8; q++) {
      let v = 0;
      for (let k = 0; k < 8; k++) { const w = W[wp + k]; if (w) v += SL[sb + OFF[k] + q] * w; }
      G[o + 4 + q] = v;
    }
  }
}
// fine detail grid (2 blocks): ledges, alcoves, bulges. Value noise on world-aligned lattices (2 and 6 blocks).
// vnoise(x / 6, y / 4.5, z / 6) with its lattice hashes computed once per section (the 729 samples share ~150 corners)
const DH = new Float64Array(8 * 8 * 8);
function detailGrid(F, ox, oy, oz, sd) {
  const s1 = sd + 1;
  const xb = Math.floor(ox / 6), yb = Math.floor(oy / 4.5), zb = Math.floor(oz / 6);
  const nx = Math.floor((ox + 16) / 6) - xb + 2, ny = Math.floor((oy + 16) / 4.5) - yb + 2, nz = Math.floor((oz + 16) / 6) - zb + 2;
  for (let iz = 0; iz < nz; iz++) for (let ix = 0; ix < nx; ix++) for (let iy = 0; iy < ny; iy++) DH[(iz * 8 + ix) * 8 + iy] = hash3(xb + ix, yb + iy, zb + iz, s1);
  for (let gz = 0; gz < 9; gz++) for (let gx = 0; gx < 9; gx++) for (let gy = 0; gy < 9; gy++) {
    const x = ox + gx * 2, y = oy + gy * 2, z = oz + gz * 2;
    const vx = x / 6, vy = y / 4.5, vz = z / 6;
    const xi = Math.floor(vx), yi = Math.floor(vy), zi = Math.floor(vz), fx = vx - xi, fy = vy - yi, fz = vz - zi;
    const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy), uz = fz * fz * (3 - 2 * fz), mx = 1 - ux, my = 1 - uy, mz = 1 - uz;
    const h = ((zi - zb) * 8 + (xi - xb)) * 8 + (yi - yb);
    let v = 0;
    v += (DH[h] - 0.5) * mx * my * mz;
    v += (DH[h + 8] - 0.5) * ux * my * mz;
    v += (DH[h + 1] - 0.5) * mx * uy * mz;
    v += (DH[h + 9] - 0.5) * ux * uy * mz;
    v += (DH[h + 64] - 0.5) * mx * my * uz;
    v += (DH[h + 72] - 0.5) * ux * my * uz;
    v += (DH[h + 65] - 0.5) * mx * uy * uz;
    v += (DH[h + 73] - 0.5) * ux * uy * uz;
    F[(gz * 9 + gx) * 9 + gy] = (hash3(x >> 1, y >> 1, z >> 1, sd) - 0.5) * 1.4 + v * 2 * 3.2;
  }
}
// stone varieties and veins (they only replace host rock): per column x/z-bilinear, then y lerp
function stonesPass(g, d, base, ox, oy, oz, G, F, I) {
  const P = CAVE_PARAMS, ST = I.stone, DU = I.duskstone, GLOOM = I.gloomrock;
  let changed = false;
  const cS = g._cvS || (g._cvS = new Float32Array(5 * 6));
  // which 4^3 cells can change at all: interpolated fields stay within their 8 corner values and the
  // ragged-edge jitter is at most 0.03 * 3.9, so a cell whose corners keep every field away from its
  // threshold is skipped (exactly the same result, without the per-voxel work)
  const may = g._cvMay || (g._cvMay = new Uint8Array(64));
  let anyMay = false;
  for (let cz2 = 0; cz2 < 4; cz2++) for (let cx2 = 0; cx2 < 4; cx2++) for (let cy2 = 0; cy2 < 4; cy2++) {
    let gr = -9, di = -9, an = -9, tu = -9, v1lo = 9, v1hi = -9, v2 = -9;
    for (let k = 0; k < 8; k++) {
      const o = (((cz2 + (k >> 2)) * 5 + cx2 + ((k >> 1) & 1)) * 5 + cy2 + (k & 1)) * 12;
      if (G[o + 6] > gr) gr = G[o + 6]; if (G[o + 7] > di) di = G[o + 7]; if (G[o + 8] > an) an = G[o + 8]; if (G[o + 9] > tu) tu = G[o + 9];
      if (G[o + 10] < v1lo) v1lo = G[o + 10]; if (G[o + 10] > v1hi) v1hi = G[o + 10]; if (G[o + 11] > v2) v2 = G[o + 11];
    }
    const J = 0.12, vein = P.veins && v1hi + J * 0.3 > -0.07 && v1lo - J * 0.3 < 0.07 && v2 > -0.1;
    const stone = P.stones && (gr + J > 0.5 || di + J > 0.53 || an + J > 0.48 || tu + J > 0.5);
    const m = vein || stone ? 1 : 0;
    may[(cz2 * 4 + cx2) * 4 + cy2] = m; if (m) anyMay = true;
  }
  if (!anyMay) return false;
  const seed5 = g.seed + 5;
  for (let lz = 0; lz < 16; lz++) for (let lx = 0; lx < 16; lx++) {
    const cx2 = lx >> 2, cz2 = lz >> 2, fx = (lx & 3) / 4, fz = (lz & 3) / 4, colBase = base + lx + (lz << 4);
    const mc = (cz2 * 4 + cx2) * 4;
    if (!may[mc] && !may[mc + 1] && !may[mc + 2] && !may[mc + 3]) continue;
    let any = false;
    for (let ly = 0; ly < 16; ly++) { const o = d[colBase + (ly << 8)]; if (o === ST || o === DU || o === GLOOM) { any = true; break; } }
    if (!any) continue;
    for (let gy = 0; gy < 5; gy++) if ((gy < 4 && may[mc + gy]) || (gy > 0 && may[mc + gy - 1])) for (let q = 0; q < 6; q++) {
      const f = 6 + q, o00 = ((cz2 * 5 + cx2) * 5 + gy) * 12 + f, o10 = ((cz2 * 5 + cx2 + 1) * 5 + gy) * 12 + f, o01 = (((cz2 + 1) * 5 + cx2) * 5 + gy) * 12 + f, o11 = (((cz2 + 1) * 5 + cx2 + 1) * 5 + gy) * 12 + f;
      cS[gy * 6 + q] = G[o00] * (1 - fx) * (1 - fz) + G[o10] * fx * (1 - fz) + G[o01] * (1 - fx) * fz + G[o11] * fx * fz;
    }
    const dgx = lx >> 1, dgz = lz >> 1;
    for (let ly = 0; ly < 16; ly++) {
      if (!may[mc + (ly >> 2)]) { ly |= 3; continue; }
      const i = colBase + (ly << 8), o = d[i];
      if (o !== ST && o !== DU && o !== GLOOM) continue;
      const gy = ly >> 2, fy = (ly & 3) / 4, a0 = gy * 6, a1 = a0 + 6, y = oy + ly;
      const jit = F[(dgz * 9 + dgx) * 9 + (ly >> 1)] * 0.03;     // ragged blob edges
      if (P.veins) {
        const v1 = (cS[a0 + 4] + (cS[a1 + 4] - cS[a0 + 4]) * fy) + jit * 0.3;
        if (v1 > -0.07 && v1 < 0.07 && (cS[a0 + 5] + (cS[a1 + 5] - cS[a0 + 5]) * fy) > -0.1) {
          const h = hash3(ox + lx, y, oz + lz, seed5), up = y > 0;
          if (up && y < SEA + 40) { d[i] = h < 0.07 ? I.copper_ore : h < 0.075 && I.raw_copper_block !== undefined ? I.raw_copper_block : I.granite ?? o; changed = true; continue; }
          if (!up && y > -400) { d[i] = h < 0.2 ? (I.deep_iron_ore ?? I.iron_ore) : h < 0.215 && I.raw_iron_block !== undefined ? I.raw_iron_block : I.tuff ?? o; changed = true; continue; }
        }
      }
      if (P.stones) {
        if (o === ST && y > 30) {
          if ((cS[a0] + (cS[a1] - cS[a0]) * fy) + jit > 0.5 && I.granite !== undefined) { d[i] = I.granite; changed = true; }
          else if ((cS[a0 + 1] + (cS[a1 + 1] - cS[a0 + 1]) * fy) + jit > 0.53 && I.diorite !== undefined) { d[i] = I.diorite; changed = true; }
          else if ((cS[a0 + 2] + (cS[a1 + 2] - cS[a0 + 2]) * fy) + jit > 0.48 && I.andesite !== undefined) { d[i] = I.andesite; changed = true; }
        } else if (o !== ST && (cS[a0 + 3] + (cS[a1 + 3] - cS[a0 + 3]) * fy) + jit > 0.5 && I.tuff !== undefined) { d[i] = I.tuff; changed = true; }
      }
    }
  }
  return changed;
}
const CELL_L = new Array(64).fill(null);
// which 4^3 cells can hold cave (noise part linear between corners; detail adds at most ~2.4; objects by bbox), and
// the objects that reach each (CELL_L); returns whether any cell is active
function activeCells(objs, G, act, ox, oy, oz) {
  const cellL = CELL_L;
  let anyAct = false;
  const hasObj = objs.chambers.length || objs.worms.length || objs.mouths.length || objs.colossal.length || objs.shafts.length || objs.ravines.length;
  for (let cz2 = 0; cz2 < 4; cz2++) for (let cx2 = 0; cx2 < 4; cx2++) for (let cy2 = 0; cy2 < 4; cy2++) {
    let mn = 99;
    for (let k = 0; k < 8; k++) { const o = (((cz2 + (k >> 2)) * 5 + cx2 + ((k >> 1) & 1)) * 5 + cy2 + (k & 1)) * 12; if (G[o] < mn) mn = G[o]; }
    const ci = (cz2 * 4 + cx2) * 4 + cy2, L = hasObj ? cellObjs(objs, ox + cx2 * 4, oy + cy2 * 4, oz + cz2 * 4, ci) : null;
    cellL[ci] = L;
    const a = mn <= 2.4 || L !== null;
    act[ci] = a ? 1 : 0; if (a) anyAct = true;
  }
  return anyAct;
}
// ---- the wasm passes: the section and everything the JS passes read, in the flat layout core/src/gen_caves.rs reads ----
let OBS = new Float64Array(4096);
function obPut(n, k) { if (k + n > OBS.length) { const b = new Float64Array(Math.max(OBS.length * 2, k + n + 1024)); b.set(OBS); OBS = b; } return OBS; }
function tubesPut(list, k) {
  let o = obPut(1, k); o[k++] = list.length;
  for (let j = 0; j < list.length; j++) {
    const t = list[j], segs = t.segs, S = t.sd;
    o = obPut(8 + segs.length * 8, k);
    o[k] = t.n1; o[k + 1] = t.r0; o[k + 2] = t.vary; o[k + 3] = t.i97; o[k + 4] = t.i13; o[k + 5] = t.mouth ? 1 : 0; o[k + 6] = t.river ? 1 : 0; o[k + 7] = segs.length; k += 8;
    for (let q = 0; q < segs.length; q++) { const i = segs[q], b = i * 7; o[k] = i; o[k + 1] = S[b]; o[k + 2] = S[b + 1]; o[k + 3] = S[b + 2]; o[k + 4] = S[b + 3]; o[k + 5] = S[b + 4]; o[k + 6] = S[b + 5]; o[k + 7] = S[b + 6]; k += 8; }
  }
  return k;
}
function cellPut(L, k) {
  let o = obPut(1, k); o[k++] = L.chambers.length;
  for (const c of L.chambers) {
    const pl = c.pillars; o = obPut(10 + pl.length * 3, k);
    o[k] = c.x; o[k + 1] = c.y; o[k + 2] = c.z; o[k + 3] = c.rx; o[k + 4] = c.ry; o[k + 5] = c.rz; o[k + 6] = c.rough; o[k + 7] = c.floorK; o[k + 8] = c.spiral ? 1 : 0; o[k + 9] = pl.length; k += 10;
    for (const p of pl) { o[k] = p.x; o[k + 1] = p.z; o[k + 2] = p.r; k += 3; }
  }
  k = tubesPut(L.worms, k); k = tubesPut(L.mouths, k);
  o = obPut(1, k); o[k++] = L.colossal.length;
  for (const c of L.colossal) {
    const pl = c.pillars, is = c.islands; o = obPut(10 + pl.length * 3 + is.length * 5, k);
    o[k] = c.x; o[k + 1] = c.y; o[k + 2] = c.z; o[k + 3] = c.rx; o[k + 4] = c.ry; o[k + 5] = c.rz; o[k + 6] = c.floor; o[k + 7] = c.id % 7; o[k + 8] = pl.length; k += 9;
    for (const p of pl) { o[k] = p.x; o[k + 1] = p.z; o[k + 2] = p.r; k += 3; }
    o[k++] = is.length;
    for (const v of is) { o[k] = v.x; o[k + 1] = v.z; o[k + 2] = v.r; o[k + 3] = v.y; o[k + 4] = v.t; k += 5; }
  }
  o = obPut(1 + L.shafts.length * 12, k); o[k++] = L.shafts.length;
  for (const s0 of L.shafts) {
    o[k] = s0.x; o[k + 1] = s0.z; o[k + 2] = s0.top; o[k + 3] = s0.bottom; o[k + 4] = s0.r; o[k + 5] = s0.id % 71; o[k + 6] = s0.id % 37; o[k + 7] = s0.id % 31;
    o[k + 8] = s0.tx !== undefined ? 1 : 0; o[k + 9] = s0.tx !== undefined ? s0.tx : 0; o[k + 10] = s0.tz !== undefined ? 1 : 0; o[k + 11] = s0.tz !== undefined ? s0.tz : 0; k += 12;
  }
  return k;
}
// stonesPass + densityPass in wasm. Returns 0 / 1 (changed, nothing carved: done) or -1 (carved: the fluid passes follow)
function carveWasm(W, g, d, base, ox, oy, oz, surf, objs, G, I, P, mark, WB, DOB) {
  W.view();
  if (W.nat !== I.natural) {
    W.pnat.set(I.natural);
    const id = (k) => (I[k] === undefined ? -1 : I[k]);
    W.pids.set([id('stone'), id('duskstone'), id('gloomrock'), id('water'), id('lava'), id('granite'), id('diorite'), id('andesite'), id('tuff'), id('copper_ore'), id('raw_copper_block'), id('raw_iron_block'), id('deep_iron_ore'), id('iron_ore'), -1, -1]);
    W.nat = I.natural;
  }
  W.pd.set(d.subarray(base, base + 4096));
  const act = g._cvA || (g._cvA = new Uint8Array(64));
  const anyAct = activeCells(objs, G, act, ox, oy, oz);
  let opts = (P.stones || P.veins ? 4 : 0) | (anyAct ? 8 : 0), k = 0;
  if (anyAct) {
    W.pact.set(act);
    const co = W.pco;
    for (let ci = 0; ci < 64; ci++) { const L = CELL_L[ci]; if (!act[ci] || L === null || L === EMPTY) { co[ci] = 0xffffffff; continue; } co[ci] = k; k = cellPut(L, k); }
    const rav = objs.ravines;
    let rk = 0;
    if (rav.length) {
      // the ravines go to their own buffer (written after the cell lists in OBS, copied apart)
      rk = k; let o = obPut(1, rk); o[rk++] = rav.length;
      for (const v of rav) {
        const pts = v.pts; o = obPut(10 + pts.length * 2, rk);
        o[rk] = v.x0; o[rk + 1] = v.x1; o[rk + 2] = v.z0; o[rk + 3] = v.z1; o[rk + 4] = v.w; o[rk + 5] = v.depth; o[rk + 6] = v.id & 31; o[rk + 7] = v.id % 50; o[rk + 8] = v.ledge; o[rk + 9] = pts.length; rk += 10;
        for (const p of pts) { o[rk] = p[0]; o[rk + 1] = p[1]; rk += 2; }
      }
    }
    if (k) W.ob(k).set(OBS.subarray(0, k));
    if (rav.length) W.rv(rk - k).set(OBS.subarray(k, rk)); else W.rv(0);
    W.view();
    if (surf) {
      opts |= 1;
      W.psh.set(surf.h); W.pcap.set(surf.cap); W.pwet.set(surf.wet);
      if (surf.hard) W.phard.set(surf.hard); else W.phard.fill(0);
      if (surf.sea) W.psea.set(surf.sea); else W.psea.fill(0);
      const c = surf.col, cb = surf.colBase;
      if (c) {
        opts |= 2;
        for (let i = 0; i < 256; i++) { W.pup[i] = c[cb + 4096 + i] ?? 0; W.pbelow[i] = cb >= 4096 ? c[cb - 4096 + i + 3840] : 1; }
      } else W.pbelow.fill(1);
    }
  }
  const wc = W.wc; wc[0] = WCX; wc[1] = WCY; wc[2] = WCZ; wc[3] = WR;
  const flags = (P.noise ? 1 : 0) | (P.stones ? 2 : 0) | (P.veins ? 4 : 0) | (P.ledges ? 8 : 0);
  const r = W.pass(ox, oy, oz, flags, opts);
  W.view();
  WCX = W.wc[0]; WCY = W.wc[1]; WCZ = W.wc[2]; WR = W.wc[3];
  d.set(W.pd, base);
  mark.set(W.pmark);
  const carved = r >>> 1;
  if (!carved) return r & 1;
  WB.set(W.pwb); DOB.set(W.pdob);
  return -1;
}
// cave density: carve every voxel where the blended field is below zero. Returns the number of carved voxels.
function densityPass(g, d, base, ox, oy, oz, surf, objs, G, F, act, mark, WB, DOB, I) {
  const WATER = I.water, LAVA = I.lava, NAT = I.natural, cellL = CELL_L;
  const cD = g._cvcD || (g._cvcD = new Float32Array(5 * 4)), cF = g._cvcF || (g._cvcF = new Float32Array(9));
  const rav = objs.ravines;
  let carved = 0;
  for (let lz = 0; lz < 16; lz++) for (let lx = 0; lx < 16; lx++) {
    const cx2 = lx >> 2, cz2 = lz >> 2, cb = (cz2 * 4 + cx2) * 4;
    if (!act[cb] && !act[cb + 1] && !act[cb + 2] && !act[cb + 3]) continue;
    // bilinear in x/z once per column, then only y is interpolated per voxel
    const fx = (lx & 3) / 4, fz = (lz & 3) / 4;
    // (only the rows the active cells read)
    const dgx = lx >> 1, dgz = lz >> 1, ex = (lx & 1) / 2, ez = (lz & 1) / 2;
    for (let cy2 = 0; cy2 < 4; cy2++) {
      if (!act[cb + cy2]) continue;
      for (let gy = cy2; gy <= cy2 + 1; gy++) for (let f = 0; f < 4; f++) {
        const o00 = ((cz2 * 5 + cx2) * 5 + gy) * 12 + f, o10 = ((cz2 * 5 + cx2 + 1) * 5 + gy) * 12 + f, o01 = (((cz2 + 1) * 5 + cx2) * 5 + gy) * 12 + f, o11 = (((cz2 + 1) * 5 + cx2 + 1) * 5 + gy) * 12 + f;
        cD[gy * 4 + f] = G[o00] * (1 - fx) * (1 - fz) + G[o10] * fx * (1 - fz) + G[o01] * (1 - fx) * fz + G[o11] * fx * fz;
      }
      for (let gy = cy2 * 2; gy <= cy2 * 2 + 2; gy++) cF[gy] = F[(dgz * 9 + dgx) * 9 + gy] * (1 - ex) * (1 - ez) + F[(dgz * 9 + dgx + 1) * 9 + gy] * ex * (1 - ez) + F[((dgz + 1) * 9 + dgx) * 9 + gy] * (1 - ex) * ez + F[((dgz + 1) * 9 + dgx + 1) * 9 + gy] * ex * ez;
    }
    const col = lx + (lz << 4);
    const seaM = !!(surf && surf.sea && surf.sea[col]), capY = surf ? (seaM ? 1e9 : surf.cap[col]) : 1e9, topY = surf ? surf.h[col] : 1e9;   // sea mouths: no roof cap
    const wetC = !!(surf && (surf.wet[col] || (surf.hard && surf.hard[col]))), surfH = surf ? surf.h[col] : 0;   // hard: an imported world's edge band (never opened)
    const x = ox + lx, z = oz + lz;
    RV_N = 0;
    for (let k = 0; k < rav.length; k++) {
      const v = rav[k];
      if (x < v.x0 || x > v.x1 || z < v.z0 || z > v.z1) continue;
      let dd = 1e9, ut = 0;
      for (let i = 0; i < v.pts.length - 1; i++) { const a = v.pts[i], b2 = v.pts[i + 1], vx = b2[0] - a[0], vz = b2[1] - a[1], L2 = vx * vx + vz * vz; let t = ((x - a[0]) * vx + (z - a[1]) * vz) / L2; t = t < 0 ? 0 : t > 1 ? 1 : t; const e = Math.hypot(x - a[0] - vx * t, z - a[1] - vz * t); if (e < dd) { dd = e; ut = (i + t) / (v.pts.length - 1); } }
      if (dd > v.w * 2 + 8) continue;
      RV_V[RV_N] = v; RV_DD[RV_N] = dd; RV_UT[RV_N] = ut; RV_TOP[RV_N] = surf ? surf.h[col] : surfaceH(g, x, z); RV_N++;
    }
    for (let ly = 0; ly < 16; ly++) {
      if (!act[cb + (ly >> 2)]) { ly |= 3; continue; }
      const y = oy + ly;
      if (y > topY + 2) break;
      const gy = ly >> 2, fy = (ly & 3) / 4, a0 = gy * 4, a1 = a0 + 4, CL = cellL[cb + gy] || EMPTY, noObj = CL === EMPTY && RV_N === 0;
      const D = cD[a0] + (cD[a1] - cD[a0]) * fy;
      const dgy = ly >> 1, ey = (ly & 1) / 2, det = cF[dgy] + (cF[dgy + 1] - cF[dgy]) * ey;
      if (noObj && D + det >= 0) continue;
      const WX = cD[a0 + 1] + (cD[a1 + 1] - cD[a0 + 1]) * fy, WY = cD[a0 + 2] + (cD[a1 + 2] - cD[a0 + 2]) * fy, WZ = cD[a0 + 3] + (cD[a1 + 3] - cD[a0 + 3]) * fy;
      const X = x + WX, Y = y + WY, Z = z + WZ;
      // noise caves stay under the cap (a roof under land and water), except at hillside breaches
      const Dn = y <= capY ? D : 99;
      V_Do = 99; V_open = false; V_river = false; V_tun = 99; V_bridge = false;
      if (CL.chambers.length) chambersTerm(CL.chambers, X, Y, Z, y, WY, det);
      // tunnels wind sideways, floors stay level
      if (CL.worms.length || CL.mouths.length) {
        const Xt = x + WX * 0.6, Yt = y + WY * 0.15, Zt = z + WZ * 0.6;
        tubesTerm(CL.worms, Xt, Yt, Zt, det, 0.4, false);
        tubesTerm(CL.mouths, Xt, Yt, Zt, det, 0.6, true);
      }
      if (CL.colossal.length) colossalTerm(CL.colossal, X, Y, Z, det, Dn);
      if (RV_N) ravinesTerm(X, Y, x, y, det);
      if (CL.shafts.length) shaftsTerm(CL.shafts, X, Y, Z, y, det, surfH);
      const Do = V_Do;
      const Dt = smin(Dn + det, Do, 5);
      if (Dt >= 0 || V_bridge) continue;   // tunnel floors bridge open caves (a walkway you can climb back along)
      if (y > capY && (wetC || (!V_open && Do > 0))) continue;   // only openings break the roof, never under water
      const i = base + lx + (lz << 4) + (ly << 8), o = d[i];
      if (!NAT[o]) continue;   // air, fluids, bedrock, builds, plants and feature stone are left alone
      { const up = ly < 15 ? d[i + 256] : (surf && surf.col ? surf.col[surf.colBase + 4096 + lx + (lz << 4)] ?? 0 : 0); if (up !== 0 && !NAT[up] && up !== WATER && up !== LAVA) continue; }   // keep the ground under plants and builds
      const mi = lx + (lz << 4) + (ly << 8);
      DOB[mi] = Do;
      // a stream runs along the tunnel floor, only where no other cave opens beside it (no water walls)
      if (V_river && Dn + det > 3) { d[i] = WATER; mark[mi] = 2; carved++; continue; }
      if (seaM) {
        // an underwater cave mouth: the carved rock fills with sea water. Only on rock or on water carved here
        // (never over open air: no floating water) and never in the bottom two rows of the band (they hold it)
        const y0 = oy + ly, below = ly > 0 ? d[i - 256] : (surf.col && surf.colBase >= 4096 ? surf.col[surf.colBase - 4096 + lx + (lz << 4) + 3840] : 1);
        if (y0 < 2 || y0 > SEA || below === 0) continue;
        d[i] = WATER; mark[mi] = 5; carved++; continue;   // 5 = sea-filled: the fluid passes leave it alone
      }
      d[i] = 0; mark[mi] = (V_tun < 1 || Do < -0.5) ? 4 : 1; carved++;   // 4 = planned tunnel/chamber: dry, unsealed (cavern seas still apply)
      const wk = mi * 3; WB[wk] = WX * 2.2; WB[wk + 1] = WY * 1.5; WB[wk + 2] = WZ * 2.2;   // smooth warp: seal bands stay closed
    }
  }
  return carved;
}
export function carveSection(g, d, base, ox, oy, oz, surf) {
  const n = N(g), P = CAVE_PARAMS, I = ids(), NAT = I.natural;
  // carving, veins and stone blobs only ever touch natural rock/soil (and fluids follow carving): a section
  // without any (open air, trees, buildings above the ground) is left as it is, without computing a thing
  { let any = false; for (let i = base, e = base + 4096; i < e; i++) if (NAT[d[i]]) { any = true; break; } if (!any) return false; }
  const objs = objectsCached(g, ox, oy, oz);
  const sx0 = ox - 2, sy0 = oy - 2, sz0 = oz - 2, sx1 = ox + 17, sy1 = oy + 17, sz1 = oz + 17;
  objs.worms = narrowTubes(objs.worms, sx0, sy0, sz0, sx1, sy1, sz1);
  objs.mouths = narrowTubes(objs.mouths, sx0, sy0, sz0, sx1, sy1, sz1);
  // coarse grid (4 blocks): warp displacement, noise-cave density, biome selectors, stone and vein fields
  const G = g._cvG || (g._cvG = new Float32Array(125 * 12));
  const F = g._cvF || (g._cvF = new Float32Array(729));
  const mark = g._cvM || (g._cvM = new Uint8Array(4096));   // 1 = carved air, 2 = fluid placed
  const WB = g._cvWB || (g._cvWB = new Float32Array(4096 * 3));   // warp at carved voxels (organic fluid boundaries)
  const DOB = g._cvDO || (g._cvDO = new Float32Array(4096));   // planned-object distances at carved voxels
  // Rust/WASM (src/terrain/gencore.js, core/src/gen_caves.rs): the grids, stonesPass and densityPass in one call,
  // the very same numbers; the JS below otherwise (and for a section without surface data that a ravine reaches:
  // its per-column ground height is asked of the generator, which wasm cannot do)
  const GC = genCore(g);
  if (GC !== null) {
    GC.caveGrids(ox, oy, oz, P, G, F);
    if ((surf || !objs.ravines.length) && objs.ravines.length <= 64) {
      const r = carveWasm(GC, g, d, base, ox, oy, oz, surf, objs, G, I, P, mark, WB, DOB);
      if (r >= 0) return r === 1;   // nothing carved
      if (P.aquifers) fluids(g, d, base, ox, oy, oz, mark, objs, surf, WB, DOB);
      sealFluids(d, base, oy, mark, I);
      if (P.biomes) decorate(g, d, base, ox, oy, oz, mark, G, objs, surf);
      return true;
    }
  } else { coarseGrid(g, n, G, ox, oy, oz); slowGrid(g, n, G, ox, oy, oz); detailGrid(F, ox, oy, oz, g.seed + 74001); }
  let changed = (P.stones || P.veins) ? stonesPass(g, d, base, ox, oy, oz, G, F, I) : false;
  // cave density
  mark.fill(0);
  // which 4^3 cells can hold cave? (noise part linear between corners; detail adds at most ~2.4; objects checked by bbox)
  const act = g._cvA || (g._cvA = new Uint8Array(64));
  if (!activeCells(objs, G, act, ox, oy, oz)) return changed;
  const carved = densityPass(g, d, base, ox, oy, oz, surf, objs, G, F, act, mark, WB, DOB, I);
  if (!carved) return changed;
  // ---- fluids: aquifers (sealed water tables), lava below, cavern seas and island waterfalls ----
  if (P.aquifers) fluids(g, d, base, ox, oy, oz, mark, objs, surf, WB, DOB);
  sealFluids(d, base, oy, mark, I);
  // ---- cave biomes ----
  if (P.biomes) decorate(g, d, base, ox, oy, oz, mark, G, objs, surf);
  return true;
}
// last word on fluids: every fluid placed here must rest on something and never stand beside open air.
// Sea-filled mouth cells (mark 5) are left to the sea, but where one meets a dry cave of this section
// (open air beside it) it closes to rock: the flooded mouth never stands as a water wall in a dry tunnel
function sealFluids(d, base, oy, mark, I) {
  for (let i = 0; i < 4096; i++) {
    if (mark[i] !== 2) continue;
    const lx = i & 15, lz = (i >> 4) & 15, ly = i >> 8, b = base + i;
    const open = (ly > 0 && d[b - 256] === 0) || (lx < 15 && d[b + 1] === 0) || (lx > 0 && d[b - 1] === 0) || (lz < 15 && d[b + 16] === 0) || (lz > 0 && d[b - 16] === 0);
    if (open) { d[b] = oy + ly < -60 ? I.duskstone : I.stone; mark[i] = 3; }
  }
  for (let i = 0; i < 4096; i++) {
    if (mark[i] !== 5) continue;
    const lx = i & 15, lz = (i >> 4) & 15, b = base + i;
    const open = (lx < 15 && d[b + 1] === 0) || (lx > 0 && d[b - 1] === 0) || (lz < 15 && d[b + 16] === 0) || (lz > 0 && d[b - 16] === 0);
    if (open) { d[b] = I.stone; mark[i] = 3; }
  }
}
// a spiral ledge around a vertical axis: solid ring band rising with angle, inside the wall zone of a cave
function ledge(X, Y, Z, cx, cz, y0, H, s) {
  if (s > 0 || s < -5) return -99;                 // only near walls
  const a = Math.atan2(Z - cz, X - cx), pitch = 11, ry = Y - y0 - (a + Math.PI) / (2 * Math.PI) * pitch;
  const m = ((ry % pitch) + pitch) % pitch;
  return m < 1.3 && Y > y0 + 2 && Y < y0 + H ? 1 : -99;
}
const EMPTY = { chambers: genArr(), worms: genArr(), mouths: genArr(), colossal: genArr(), shafts: genArr() };
const newCellL = () => ({ chambers: genArr(), worms: genArr(), mouths: genArr(), colossal: genArr(), shafts: genArr() });
function cellTubes(list, x0, y0, z0, x1, y1, z1) {
  let out = null;
  for (let k = 0; k < list.length; k++) {
    const ob = list[k], pts = ob.pts, sg = ob.segs, pad = ob.r0 * 2.5 + 7;
    let segs = null;
    for (let j = 0; j < sg.length; j++) { const i = sg[j], a = pts[i], b = pts[i + 1]; if (Math.max(a[0], b[0]) + pad >= x0 && Math.min(a[0], b[0]) - pad <= x1 && Math.max(a[1], b[1]) + pad >= y0 && Math.min(a[1], b[1]) - pad <= y1 && Math.max(a[2], b[2]) + pad >= z0 && Math.min(a[2], b[2]) - pad <= z1) (segs || (segs = [])).push(i); }
    if (segs) (out || (out = genArr())).push(tubeRec(ob.w, segs));
  }
  return out;
}
// the objects that can reach a 4^3 cell (null if none): keeps the per-voxel loops short
const CELL_POOL = Array.from({ length: 64 }, newCellL), NO_TUBES = genArr();
function cellObjs(o, x0, y0, z0, ci) {
  const x1 = x0 + 3, y1 = y0 + 3, z1 = z0 + 3, M = 12;
  let L = null;
  const newCellL = () => { const r = CELL_POOL[ci]; r.chambers.length = 0; r.colossal.length = 0; r.shafts.length = 0; r.worms = NO_TUBES; r.mouths = NO_TUBES; return r; };
  for (const c of o.chambers) if (c.x + c.rx + M >= x0 && c.x - c.rx - M <= x1 && c.z + c.rz + M >= z0 && c.z - c.rz - M <= z1 && c.y + c.ry + M >= y0 && c.y - c.ry - M <= y1) (L || (L = newCellL())).chambers.push(c);
  for (const c of o.colossal) if (c.x + c.rx * 1.25 + M >= x0 && c.x - c.rx * 1.25 - M <= x1 && c.z + c.rz * 1.25 + M >= z0 && c.z - c.rz * 1.25 - M <= z1 && c.y + c.ry * 1.25 + M >= y0 && c.y - c.ry * 1.25 - M <= y1) (L || (L = newCellL())).colossal.push(c);
  const tw = cellTubes(o.worms, x0, y0, z0, x1, y1, z1); if (tw) (L || (L = newCellL())).worms = tw;
  const tm = cellTubes(o.mouths, x0, y0, z0, x1, y1, z1); if (tm) (L || (L = newCellL())).mouths = tm;
  for (const s of o.shafts) if (Math.max(s.x, s.tx ?? s.x) + s.r + 12 >= x0 && Math.min(s.x, s.tx ?? s.x) - s.r - 12 <= x1 && Math.max(s.z, s.tz ?? s.z) + s.r + 12 >= z0 && Math.min(s.z, s.tz ?? s.z) - s.r - 12 <= z1 && s.top + 2 >= y0 && s.bottom - 6 <= y1) (L || (L = newCellL())).shafts.push(s);
  if (!L) for (const v of o.ravines) if (v.x1 >= x0 && v.x0 <= x1 && v.z1 >= z0 && v.z0 <= z1 && v.y1 >= y0 && v.y0 <= y1) { L = EMPTY; break; }
  return L;
}
function cellHasObj(o, x0, y0, z0) {
  const x1 = x0 + 3, y1 = y0 + 3, z1 = z0 + 3, M = 14;
  for (const c of o.chambers) if (c.x + c.rx + M >= x0 && c.x - c.rx - M <= x1 && c.z + c.rz + M >= z0 && c.z - c.rz - M <= z1 && c.y + c.ry + M >= y0 && c.y - c.ry - M <= y1) return true;
  for (const c of o.colossal) if (c.x + c.rx * 1.25 + M >= x0 && c.x - c.rx * 1.25 - M <= x1 && c.z + c.rz * 1.25 + M >= z0 && c.z - c.rz * 1.25 - M <= z1 && c.y + c.ry * 1.25 + M >= y0 && c.y - c.ry * 1.25 - M <= y1) return true;
  for (const L of [o.worms, o.mouths]) for (const ob of L) for (const i of ob.segs) { const a = ob.w.pts[i], b = ob.w.pts[i + 1], pad = ob.w.r0 * 2.5 + 7; if (Math.max(a[0], b[0]) + pad >= x0 && Math.min(a[0], b[0]) - pad <= x1 && Math.max(a[1], b[1]) + pad >= y0 && Math.min(a[1], b[1]) - pad <= y1 && Math.max(a[2], b[2]) + pad >= z0 && Math.min(a[2], b[2]) - pad <= z1) return true; }
  for (const v of o.ravines) if (v.x1 >= x0 && v.x0 <= x1 && v.z1 >= z0 && v.z0 <= z1 && v.y1 >= y0 && v.y0 <= y1) return true;
  for (const s of o.shafts) if (Math.max(s.x, s.tx ?? s.x) + s.r + 12 >= x0 && Math.min(s.x, s.tx ?? s.x) - s.r - 12 <= x1 && Math.max(s.z, s.tz ?? s.z) + s.r + 12 >= z0 && Math.min(s.z, s.tz ?? s.z) - s.r - 12 <= z1 && s.top + 2 >= y0 && s.bottom - 6 <= y1) return true;
  return false;
}

// ---------------- fluids ----------------
const AQ = 56, AQY = 40;
function aquifer(g, cx, cy, cz) {
  const m = cache(g, 'aq'), k = key3(cx, cy, cz);
  let a = m.get(k);
  if (a) return a;
  const s = g.seed + 72001, h = hash3(cx, cy, cz, s);
  const x = cx * AQ + 8 + hash3(cx, cy, cz, s + 1) * (AQ - 16), y = cy * AQY + 6 + hash3(cx, cy, cz, s + 2) * (AQY - 12), z = cz * AQ + 8 + hash3(cx, cy, cz, s + 3) * (AQ - 16);
  const empty = h < 0.68, lava = y < -280;
  let level = empty ? -1e9 : y + (hash3(cx, cy, cz, s + 4) - 0.3) * 26;
  if (level > -1e8 && level > g.col(Math.round(x), Math.round(z)).h - 14) level = -1e9;   // no water tables right under the surface (decided per cell: no walls)
  a = { x, y, z, level, lava };
  if (m.size > 60000) m.clear();
  m.set(k, a);
  return a;
}
// aquifer cells near the section, unpacked into typed arrays for the per-voxel nearest-two search
const AQX = new Float64Array(128), AQYv = new Float64Array(128), AQZ = new Float64Array(128), AQL = new Float64Array(128), AQD = new Float64Array(128), AQLB = new Float64Array(128);
const QB = new Uint8Array(64), QB0 = new Float64Array(64 * 6), QB1 = new Float64Array(64 * 6), QN = new Int32Array(64), QL = new Uint8Array(64 * 128);
function fluids(g, d, base, ox, oy, oz, mark, objs, surf, WB, DOB) {
  const near = [];
  const ax0 = Math.floor((ox - AQ) / AQ), ax1 = Math.floor((ox + 15 + AQ) / AQ), ay0 = Math.floor((oy - AQY) / AQY), ay1 = Math.floor((oy + 15 + AQY) / AQY), az0 = Math.floor((oz - AQ) / AQ), az1 = Math.floor((oz + 15 + AQ) / AQ);
  for (let a = ax0; a <= ax1; a++) for (let b = ay0; b <= ay1; b++) for (let c = az0; c <= az1; c++) near.push(aquifer(g, a, b, c));
  const nn = near.length;
  for (let k = 0; k < nn; k++) { const a = near[k]; AQX[k] = a.x; AQYv[k] = a.y; AQZ[k] = a.z; AQL[k] = a.level; }
  const col = objs.colossal, dbg = g._dbgPos, DUSK = B.duskstone, STONE = B.stone;
  // per 4^3 cell, the aquifers that can matter to its voxels (exact pruning): over the box of the warped query
  // points of the cell, lb/ub bound every voxel's distance (rounding is monotone, so computed distances stay
  // inside the computed bounds). An aquifer whose lb exceeds the smallest ub is never the nearest, and one
  // whose sqrt(lb) - sqrt(min ub) >= 3.2 can never seal. Kept in their original order (same ties, same breaks).
  QB.fill(0); QB0.fill(1e30); QB1.fill(-1e30);
  for (let i = 0; i < 4096; i++) {
    if (mark[i] !== 1) continue;
    const c = ((i >> 10) << 4) | (((i >> 6) & 3) << 2) | ((i >> 2) & 3), c6 = c * 6;   // (y>>2, z>>2, x>>2)
    const qx = ox + (i & 15) + WB[i * 3], qy = oy + (i >> 8) + WB[i * 3 + 1], qz = oz + ((i >> 4) & 15) + WB[i * 3 + 2];
    QB[c] = 1;
    if (qx < QB0[c6]) QB0[c6] = qx; if (qx > QB1[c6]) QB1[c6] = qx;
    if (qy < QB0[c6 + 1]) QB0[c6 + 1] = qy; if (qy > QB1[c6 + 1]) QB1[c6 + 1] = qy;
    if (qz < QB0[c6 + 2]) QB0[c6 + 2] = qz; if (qz > QB1[c6 + 2]) QB1[c6 + 2] = qz;
  }
  for (let c = 0; c < 64; c++) {
    QN[c] = 0;
    if (!QB[c]) continue;
    const c6 = c * 6, x0 = QB0[c6], x1 = QB1[c6], y0 = QB0[c6 + 1], y1 = QB1[c6 + 1], z0 = QB0[c6 + 2], z1 = QB1[c6 + 2];
    let U = Infinity;
    for (let k = 0; k < nn; k++) {
      const ax = AQX[k], ay = AQYv[k], az = AQZ[k];
      const gx = ax < x0 ? x0 - ax : ax > x1 ? ax - x1 : 0, gy = (ay < y0 ? y0 - ay : ay > y1 ? ay - y1 : 0) * 1.6, gz = az < z0 ? z0 - az : az > z1 ? az - z1 : 0;
      const hx = Math.max(Math.abs(x0 - ax), Math.abs(x1 - ax)), hy = Math.max(Math.abs(y0 - ay), Math.abs(y1 - ay)) * 1.6, hz = Math.max(Math.abs(z0 - az), Math.abs(z1 - az));
      AQLB[k] = gx * gx + gy * gy + gz * gz;
      const ub = hx * hx + hy * hy + hz * hz; if (ub < U) U = ub;
    }
    const sU = Math.sqrt(U);
    let m = 0;
    for (let k = 0; k < nn; k++) if (Math.sqrt(AQLB[k]) - sU < 3.2) QL[c * 128 + m++] = k;
    QN[c] = m;
  }
  for (let i = 0; i < 4096; i++) {
    const mk = mark[i];
    if (mk !== 1 && mk !== 4) continue;
    const lx = i & 15, lz = (i >> 4) & 15, ly = i >> 8, x = ox + lx, y = oy + ly, z = oz + lz;
    // colossal seas and waterfalls
    let done = false;
    for (let k = 0; k < col.length; k++) {
      const c = col[k], ex = (x - c.x) / c.rx, ey = (y - c.y) / c.ry, ez = (z - c.z) / c.rz;
      const cq = Math.sqrt(ex * ex + ey * ey + ez * ez);
      if (cq > 1.08 && cq < 1.22 && y < c.sea) { d[base + i] = y < -60 ? DUSK : STONE; mark[i] = 3; done = true; break; }   // rim seal: the sea never meets dry caves
      if (cq > 1.08) continue;   // inside the cavern only
      if (y < c.sea) { d[base + i] = c.y < -250 ? B.lava : B.water; mark[i] = 2; done = true; break; }
    }
    if (dbg && x === dbg[0] && y === dbg[1] && z === dbg[2]) g._dbgOut = { mark: mark[i], done, DOB: DOB[i], WB: [WB[i * 3], WB[i * 3 + 1], WB[i * 3 + 2]] };
    if (done || mark[i] === 4) continue;   // planned tunnels and chambers stay dry
    // nearest two aquifer centres (anisotropic distance); different levels meet behind a stone seal
    let b1 = -1, d1 = 1e9;
    const qx = x + WB[i * 3], qy = y + WB[i * 3 + 1], qz = z + WB[i * 3 + 2];
    const cell = ((ly >> 2) << 4) | ((lz >> 2) << 2) | (lx >> 2), qn = QN[cell], q0 = cell * 128;
    for (let j = 0; j < qn; j++) { const k = QL[q0 + j], ex = qx - AQX[k], ey = (qy - AQYv[k]) * 1.6, ez = qz - AQZ[k], dd = ex * ex + ey * ey + ez * ez; AQD[k] = dd; if (dd < d1) { b1 = k; d1 = dd; } }
    if (b1 < 0) continue;
    const lv1 = AQL[b1], wet1 = y < lv1;
    // seal: any other cell within the band whose water would meet this one at a different level
    let seal = false; const s1 = Math.sqrt(d1);
    for (let j = 0; j < qn; j++) {
      const k = QL[q0 + j];
      if (k === b1 || Math.abs(AQL[k] - lv1) <= 0.5 || !(wet1 || y < AQL[k])) continue;
      if (Math.sqrt(AQD[k]) - s1 < 3.2) { seal = true; break; }
    }
    if (dbg && x === dbg[0] && y === dbg[1] && z === dbg[2]) { const a1 = near[b1]; Object.assign(g._dbgOut, { b1: [a1.x | 0, a1.y | 0, a1.z | 0, a1.level | 0], wet1, seal, near: near.map(a => [a.x | 0, a.y | 0, a.z | 0, Math.round(a.level), Math.round(Math.sqrt((qx - a.x) ** 2 + ((qy - a.y) * 1.6) ** 2 + (qz - a.z) ** 2))]).sort((p, q) => p[4] - q[4]).slice(0, 4) }); }
    if (seal) { d[base + i] = y < -60 ? DUSK : STONE; mark[i] = 3; continue; }
    if (wet1) {
      if (DOB[i] < 2.5) { d[base + i] = y < -60 ? DUSK : STONE; mark[i] = 3; continue; }   // shell toward dry tunnels and chambers
      // shell toward air that other passes carved (crystal halls, lava tubes, geodes): water never meets open air beside or below
      const b = base + i;
      const openAir = (lx > 0 && d[b - 1] === 0 && mark[i - 1] === 0) || (lx < 15 && d[b + 1] === 0 && mark[i + 1] === 0) || (lz > 0 && d[b - 16] === 0 && mark[i - 16] === 0) || (lz < 15 && d[b + 16] === 0 && mark[i + 16] === 0) || (ly > 0 && d[b - 256] === 0 && mark[i - 256] === 0);
      if (openAir) { d[b] = y < -60 ? DUSK : STONE; mark[i] = 3; continue; }
      d[b] = near[b1].lava ? B.lava : B.water; mark[i] = 2;
    }
  }
}

// ---------------- cave biomes ----------------
export function caveBiomeAt(b1, b2, y, cold) {
  if (cold) return 'ice';
  if (y < -380) return 'hush';
  if (y < -270) return 'ember';
  if (b1 > 0.3 && y > -140) return 'lush';
  if (b1 < -0.3) return 'dripstone';
  if (b2 > 0.38 && y < -30) return 'fungal';
  if (b2 < -0.42 && y < -90) return 'bones';
  return 'plain';
}
// per cave biome: [pale glowcap on floors, faint moss on floors, lantern roots on ceilings, fungus on walls]
const FAINT = { plain: [0.006, 0.02, 0.008, 0.006], lush: [0.01, 0.05, 0.03, 0.01], dripstone: [0.004, 0.01, 0.004, 0.003], fungal: [0.02, 0.03, 0.01, 0.04], bones: [0.008, 0.01, 0.003, 0.004] };
function decorate(g, d, base, ox, oy, oz, mark, G, objs, surf) {
  const seed = g.seed + 73001;
  const SOL = ids().solid, solid = id => id !== undefined && SOL[id] === 1;
  for (let i = 0; i < 4096; i++) {
    if (mark[i] !== 1 && mark[i] !== 4) continue;
    const lx = i & 15, lz = (i >> 4) & 15, ly = i >> 8, x = ox + lx, y = oy + ly, z = oz + lz, di = base + i;
    if (d[di] !== 0) continue;
    const o0 = (((lz >> 2) * 5 + (lx >> 2)) * 5 + (ly >> 2)) * 12;
    const cold = surf && surf.cold[lx + (lz << 4)] && y > surf.h[lx + (lz << 4)] - 70;
    const bio = caveBiomeAt(G[o0 + 4], G[o0 + 5], y, cold);
    const below = ly > 0 ? d[di - 256] : 0, above = ly < 15 ? d[di + 256] : 0;
    const fl = solid(below), ce = solid(above), r = hash3(x, y, z, seed);
    const nearSurf = surf && y > surf.h[lx + (lz << 4)] - 40;
    switch (bio) {
      case 'lush':
        if (fl) { d[di - 256] = r < 0.15 && B.clay !== undefined ? B.clay : B.moss_block; if (r < 0.35 && B.moss_carpet !== undefined) d[di] = B.moss_carpet; else if (r < 0.39 && B.cave_bush !== undefined) d[di] = B.cave_bush; else if (r < 0.42) d[di] = B.glowcap; }
        else if (ce) { if (r < 0.12 && B.glowberry_vine !== undefined) { for (let k = 0; k < 1 + (r * 40 | 0) % 5 && ly - k >= 0 && d[di - (k << 8)] === 0; k++) d[di - (k << 8)] = B.glowberry_vine; } else if (r < 0.14 && B.spore_bloom !== undefined) d[di] = B.spore_bloom; else if (r < 0.5) d[di + 256] = B.moss_block; }
        break;
      case 'dripstone':
        if (fl) { if (r < 0.45 && B.dripstone_block !== undefined) d[di - 256] = B.dripstone_block; if (r < 0.07 && B.dripstone_spike !== undefined) for (let k = 0; k < 1 + (r * 100 | 0) % 4 && ly + k < 16 && d[di + (k << 8)] === 0; k++) d[di + (k << 8)] = B.dripstone_spike; }
        else if (ce) { if (r < 0.5 && B.dripstone_block !== undefined) d[di + 256] = B.dripstone_block; if (r < 0.1 && B.dripstone_spike !== undefined) for (let k = 0; k < 1 + (r * 200 | 0) % 6 && ly - k >= 0 && d[di - (k << 8)] === 0; k++) d[di - (k << 8)] = B.dripstone_spike; }
        break;
      case 'fungal': if (fl) { d[di - 256] = B.fungal_turf; if (r < 0.08) d[di] = B.glow_fungus; } break;
      case 'bones': if (fl) { if (r < 0.12) d[di] = B.ancient_bone_block; else if (r < 0.4) d[di - 256] = B.gravel; } break;
      case 'ember': if (fl) d[di - 256] = r < 0.4 ? B.magma_rock : r < 0.6 ? (B.soot_stone ?? B.abyssal_basalt) : B.abyssal_basalt; break;
      case 'hush': if (fl || ce || r < 0.2) { if (fl && r < 0.6) d[di - 256] = B.hush_vein; if (ce && r < 0.4) d[di + 256] = B.hush_vein; if (fl && r < 0.025) d[di] = B.hush_bloom; } break;
      case 'ice': if (fl) d[di - 256] = r < 0.5 ? B.packed_ice : B.snow_block; else if (ce && r < 0.6) d[di + 256] = B.ice; break;
      default: if (fl && r < 0.04) d[di - 256] = B.gravel;
    }
    // faint light everywhere it makes sense: soft pools, never bright (light 3-5)
    if (d[di] === 0 && bio !== 'ice' && bio !== 'ember' && bio !== 'hush') {
      const r2 = hash3(x, y, z, seed + 17), F = FAINT[bio] || FAINT.plain;
      if (fl) { if (r2 < F[0] && B.pale_glowcap !== undefined) d[di] = B.pale_glowcap; else if (r2 < F[0] + F[1] && B.faint_moss !== undefined) d[di] = B.faint_moss; }
      else if (ce) { if (r2 < F[2] && B.lantern_root !== undefined) for (let k = 0; k < 1 + (r2 * 1e4 | 0) % 3 && ly - k >= 0 && d[di - (k << 8)] === 0; k++) d[di - (k << 8)] = B.lantern_root; }
      else if (r2 < F[3] && B.wall_fungus !== undefined) {
        for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const nx = lx + dx, nz = lz + dz; if (nx < 0 || nz < 0 || nx > 15 || nz > 15) continue; if (solid(d[di + dx + (dz << 4)])) { d[di] = B.wall_fungus; break; } }
      }
    }
    // roots hang from cavern roofs under the land
    if (ce && nearSurf && r > 0.93) for (let k = 0; k < 2 + (r * 1000 | 0) % 5 && ly - k >= 0 && d[di - (k << 8)] === 0; k++) d[di - (k << 8)] = B.hanging_vines;
  }
}

// ---------------- queries for structgen / flora / the engine ----------------
// planned chambers and colossal caverns near a point: [{ kind, x, y, z, rx, ry, rz, floorY }]
export function chambersNear(g, x, y, z, r = 160) {
  const out = [], o = objectsFor(g, x - r, y - r, z - r, x + r, y + r, z + r);
  for (const c of o.chambers) out.push({ kind: c.big ? 'chamber' : 'room', x: c.x, y: c.y, z: c.z, rx: c.rx, ry: c.ry, rz: c.rz, floorY: Math.round(c.y - c.ry * c.floorK) });
  for (const c of o.colossal) out.push({ kind: 'colossal', x: c.x, y: c.y, z: c.z, rx: c.rx, ry: c.ry, rz: c.rz, floorY: Math.round(c.floor), seaY: Math.round(c.sea) });
  return out;
}
// surface entrances near a point: hillside mouths, ravines, shafts
export function entrancesNear(g, x, z, r = 400) {
  const o = objectsFor(g, x - r, -2000, z - r, x + r, 2000, z + r), out = [];
  for (const m of o.mouths) out.push({ kind: 'mouth', x: m.pts[0][0], y: m.pts[0][1], z: m.pts[0][2] });
  for (const v of o.ravines) out.push({ kind: 'ravine', x: v.pts[0][0], z: v.pts[0][1], depth: v.depth });
  for (const s of o.shafts) out.push({ kind: 'shaft', x: s.x, z: s.z, y: s.top, bottom: s.bottom });
  return out;
}
export function _wormsOf(g, gx, gy, gz) { return wormsOf(g, gx, gy, gz); }   // debug/inspection

// Copper you meet early: near the spawn, small natural clusters of copper ore on exposed rock faces (cliffs,
// cave mouths, ravine walls). Run after carving on a band section; elsewhere copper stays at classic frequency.
const CU_CELL = new Float64Array(343);
export function exposeCopper(g, d, base, ox, oy, oz, sx, sz) {
  const I = ids(), CU = I.copper_ore;
  if (CU === undefined) return;
  if (Math.hypot(ox + 8 - sx, oz + 8 - sz) > 600) return;
  if (!I.host) { I.host = new Uint8Array(65536); for (const id of [I.stone, I.andesite, I.granite, I.diorite, I.tuff]) if (id !== undefined) I.host[id] = 1; }
  const HOST = I.host, s1 = g.seed + 88001, s2 = g.seed + 88002;
  // the cluster hash is per 3-block cell: computed once per cell of this section (7^3 at most), on demand
  const fx0 = Math.floor(ox / 3), fy0 = Math.floor(oy / 3), fz0 = Math.floor(oz / 3), CC = CU_CELL;
  CC.fill(-1);
  for (let ly = 0; ly < 16; ly++) for (let lz = 0; lz < 16; lz++) for (let lx = 0; lx < 16; lx++) {
    const i = base + lx + (lz << 4) + (ly << 8);
    if (!HOST[d[i]]) continue;
    const x = ox + lx, y = oy + ly, z = oz + lz;
    // clusters: a sparse set of 3-block cells, ragged inside
    const cx3 = Math.floor(x / 3), cy3 = Math.floor(y / 3), cz3 = Math.floor(z / 3), ci = ((cy3 - fy0) * 7 + (cz3 - fz0)) * 7 + (cx3 - fx0);
    let hc = CC[ci]; if (hc < 0) hc = CC[ci] = hash3(cx3, cy3, cz3, s1);
    if (hc > 0.025 || hash3(x, y, z, s2) > 0.6) continue;   // Leif: copper was far too common (0.07 -> 0.025)
    let exposed = false;
    if (lx > 0 && d[i - 1] === 0) exposed = true; else if (lx < 15 && d[i + 1] === 0) exposed = true;
    else if (lz > 0 && d[i - 16] === 0) exposed = true; else if (lz < 15 && d[i + 16] === 0) exposed = true;
    else if (ly < 15 && d[i + 256] === 0) exposed = true; else if (ly > 0 && d[i - 256] === 0) exposed = true;
    if (exposed) d[i] = CU;
  }
}
// vein ribbons at a point (the same fields carveSection uses, without the ragged-edge jitter): 'copper' above y 0
// (below SEA + 40), 'iron' below 0 (above -400), else null. For queries (WorldGen.oreRichness), not for placing.
export function veinAt(g, x, y, z) {
  if (!CAVE_PARAMS.veins) return null;
  const n = N(g), v1 = n.v1.n3(x / 70, y / 60, z / 70);
  if (v1 <= -0.07 || v1 >= 0.07 || n.v2.n3(x / 30, y / 30, z / 30) <= -0.1) return null;
  return y > 0 ? (y < SEA + 40 ? 'copper' : null) : (y > -400 ? 'iron' : null);
}
