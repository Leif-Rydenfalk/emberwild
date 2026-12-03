// Arbor: procedural tree growth. A turtle walks every trunk and limb in 1-block steps under species
// tropisms (lean, taper, gnarl, phototropism up to the light, gravitropism on long heavy limbs),
// branching recursively (orders 1-4) with phyllotaxis, every child length fitted to a crown envelope
// (ellipsoid, cone, spindle, flat plate). Wood is voxelised as face-connected log blocks whose pillar
// axis follows the limb (upright / lying along x / along z); leaves are clusters around branch ends and
// along the last twigs, with density falloff, a flatter underside and 2x2x2 noise holes, so crowns are
// clumpy and full of gaps instead of balls. One archetype per crown shape (species.js `shape`), tuned
// per wood family (oaks spread heavy limbs, kapok and mahogany are emergents with flat crowns, ...).
//
// growArbor(M, S, r, env) writes into a grow.js Model (put/del/has, ext = horizontal limit) and returns
// { height, top, base, rb }. Everything depends only on (S, r): pooled models are deterministic.
import { hash3, seedFromString, mulberry } from '../noise.js';
import { orientedId, baseOf, facingOf, pillar } from '../orient.js';

export const P_DECO = 1, P_LEAF = 2, P_LOG = 4;
const GOLD = 2.39996, TAU = 6.28318;
const rnd = (r, a, b) => a + (b - a) * r();
const rint = (r, a, b) => Math.floor(a + (b - a + 1) * r());
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const nrm = v => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
const polar = (el, az) => [Math.cos(az) * Math.sin(el), Math.cos(el), Math.sin(az) * Math.sin(el)];
// unit vector at angle `ang` from d, `az` around it
function tilt(d, ang, az) {
  const up = Math.abs(d[1]) < 0.95 ? [0, 1, 0] : [1, 0, 0];
  let px = d[1] * up[2] - d[2] * up[1], py = d[2] * up[0] - d[0] * up[2], pz = d[0] * up[1] - d[1] * up[0];
  const l = Math.hypot(px, py, pz) || 1; px /= l; py /= l; pz /= l;
  const qx = d[1] * pz - d[2] * py, qy = d[2] * px - d[0] * pz, qz = d[0] * py - d[1] * px;
  const ca = Math.cos(az), sa = Math.sin(az), ax = px * ca + qx * sa, ay = py * ca + qy * sa, aw = pz * ca + qz * sa;
  const c = Math.cos(ang), s = Math.sin(ang);
  return nrm([d[0] * c + ax * s, d[1] * c + ay * s, d[2] * c + aw * s]);
}

// pillar ids per log: [upright, along z, along x] (orientation variants exist once registerOrientations ran)
const AXIS = new Map();
function axisIds(log) {
  let a = AXIS.get(log);
  if (!a) { a = [log, orientedId(log, 1), orientedId(log, 2)]; if (a[1] !== log) AXIS.set(log, a); }
  return a;
}

// ---- wood family character: spread (crown width), decurrent (chance the trunk splits into leaders),
// bole (clear trunk fraction), gnarl, heavy (limb droop), angle (branch angle scale), emergent (flat crown)
const FAM = {
  // temperate broadleaves: taller, narrower, mostly a central leader (Leif 2026-11-29: "even when it's oak we can do a sharper and taller shape")
  oak: { spread: 0.95, decurrent: 0.45, bole: 0.26, gnarl: 0.2, heavy: 0.05, angle: 1.05, tall: 1.2 },
  beech: { spread: 0.88, decurrent: 0.3, bole: 0.28, gnarl: 0.1, heavy: 0.02, angle: 0.95, tall: 1.25 },
  maple: { spread: 0.9, decurrent: 0.4, bole: 0.27, gnarl: 0.12, heavy: 0.02, angle: 0.95, tall: 1.2 },
  linden: { spread: 0.8, decurrent: 0.2, bole: 0.25, gnarl: 0.1, heavy: 0.02, angle: 0.85, tall: 1.35 },
  cherry: { spread: 1.3, decurrent: 1, bole: 0.28, gnarl: 0.18, heavy: 0.04, angle: 1.15, flat: 0.8 },
  jacaranda: { spread: 1.35, decurrent: 1, bole: 0.34, gnarl: 0.16, heavy: 0.03, angle: 1.2, flat: 0.7 },
  aspen: { spread: 0.65, decurrent: 0.05, bole: 0.4, gnarl: 0.08, heavy: 0, angle: 0.75, tall: 1.2 },
  birch: { spread: 0.7, decurrent: 0.15, bole: 0.36, gnarl: 0.12, heavy: 0.01, angle: 0.8, tall: 1.15 },
  frostbirch: { spread: 0.7, decurrent: 0.2, bole: 0.36, gnarl: 0.14, heavy: 0.01, angle: 0.8, tall: 1.1 },
  mahogany: { spread: 1.1, decurrent: 0.6, bole: 0.52, gnarl: 0.1, heavy: 0.02, angle: 1.15, emergent: true, flat: 0.65 },
  kapok: { spread: 1.2, decurrent: 0.5, bole: 0.6, gnarl: 0.08, heavy: 0.02, angle: 1.25, emergent: true, flat: 0.55 },
  mangrove: { spread: 1.05, decurrent: 0.8, bole: 0.3, gnarl: 0.22, heavy: 0.03, angle: 1.1, stilts: true },
  willow: { spread: 1.1, decurrent: 1, bole: 0.35, gnarl: 0.15, heavy: 0.06, angle: 1 },
  acacia: { spread: 1.2, decurrent: 1, bole: 0.4, gnarl: 0.2, heavy: 0, angle: 1.1, flat: 0.5 },
  juniper: { spread: 0.9, decurrent: 0.9, bole: 0.2, gnarl: 0.32, heavy: 0.02, angle: 1.1 },
  bottlewood: { spread: 0.9, decurrent: 1, bole: 0.7, gnarl: 0.15, heavy: 0, angle: 1 },
  fir: { spread: 1, gnarl: 0.05 }, pine: { spread: 0.9, gnarl: 0.12 }, larch: { spread: 0.9, gnarl: 0.08 },
  charred: { gnarl: 0.18 },
  glimmerwood: { spread: 1.1, decurrent: 0.8, bole: 0.35, gnarl: 0.22, heavy: 0.02, angle: 1.1 },
  crystalbark: { spread: 0.95, decurrent: 0.5, bole: 0.4, gnarl: 0.12, heavy: 0, angle: 0.9 },
  prism: { spread: 1, decurrent: 0.7, bole: 0.35, gnarl: 0.2, heavy: 0.01, angle: 1 },
  emberheart: { spread: 1.1, decurrent: 0.9, bole: 0.3, gnarl: 0.3, heavy: 0.04, angle: 1.15, gnarled: true },   // the ember tree: always a crooked dark-fantasy oak
  moonpetal: { spread: 1.25, decurrent: 1, bole: 0.3, gnarl: 0.18, heavy: 0.05, angle: 1.1, flat: 0.8 },
};
const DEF_FAM = { spread: 1, decurrent: 0.6, bole: 0.35, gnarl: 0.14, heavy: 0.03, angle: 1 };

class Grower {
  constructor(M, S, r) {
    this.M = M; this.S = S; this.r = r; this.age = S.age ?? 1;
    this.ext = (M.ext ?? 8) - 0.5;
    this.lid = axisIds(S.log);
    this.F = Object.assign({}, DEF_FAM, FAM[S.family] || {});
    this.tips = []; this.nodes = []; this.seed = (r() * 2147483647) | 0;
    this.leaves = S.leaves && S.leaves.length ? S.leaves : [0];
    this.top = 1;
  }
  // a wood segment a->b, radius ra->rb: face-connected centre line; thick wood stamps a fixed cross-section (disc
  // perpendicular to the segment's main axis, centred on the walked voxel) instead of a sphere around the real-valued
  // centre: the old sweep changed shape as the centre drifted inside a voxel, so limbs grew bulges and lumps and crowns
  // turned into solid wood sponges (Leif 2026-11-29 "why is every tree messed up")
  wood(a, b, ra, rb, idOverride) {
    const M = this.M, dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], L = Math.hypot(dx, dy, dz) || 1e-6;
    const ax = Math.abs(dy) >= 0.6 * L ? 0 : Math.abs(dx) >= Math.abs(dz) ? 2 : 1;
    const id = idOverride || this.lid[ax];
    const n = Math.max(1, Math.ceil(L * 2));
    let px = Math.round(a[0]), py = Math.round(a[1]), pz = Math.round(a[2]);
    this.stamp(px, py, pz, ax, ra, false, id);
    for (let i = 1; i <= n; i++) {
      const t = i / n, x = a[0] + dx * t, y = a[1] + dy * t, z = a[2] + dz * t, rr = ra + (rb - ra) * t;
      const X = Math.round(x), Y = Math.round(y), Z = Math.round(z);
      while (px !== X || py !== Y || pz !== Z) {   // 6-connected walk: no diagonal-only joints
        if (py !== Y && Math.abs(Y - py) >= Math.abs(X - px) && Math.abs(Y - py) >= Math.abs(Z - pz)) py += Math.sign(Y - py);
        else if (px !== X && Math.abs(X - px) >= Math.abs(Z - pz)) px += Math.sign(X - px);
        else if (pz !== Z) pz += Math.sign(Z - pz);
        else py += Math.sign(Y - py);
        this.stamp(px, py, pz, ax, rr, false, id);
      }
    }
    if (b[1] + 1 > this.top) this.top = b[1] + 1;
  }
  // one cross-section of wood at voxel (X,Y,Z): ax 0 upright (disc in x/z), 2 along x (y/z), 1 along z (x/y)
  stamp(X, Y, Z, ax, rr, half, id) {
    const M = this.M;
    if (rr < 0.9 && !half) { M.put(X, Y, Z, id, P_LOG); return; }
    const d = discOff(rr, half);
    for (let i = 0; i < d.length; i += 2) {
      const u = d[i], v = d[i + 1];
      if (ax === 0) M.put(X + u, Y, Z + v, id, P_LOG); else if (ax === 2) M.put(X, Y + u, Z + v, id, P_LOG); else M.put(X + u, Y + v, Z, id, P_LOG);
    }
  }
  // keep a point inside the horizontal limit (steer, never cut)
  lim(p, m = 0.4) { const e = this.ext - m; p[0] = clamp(p[0], -e, e); p[2] = clamp(p[2], -e, e); return p; }
  // shorten L until p + d*L lies in the envelope
  fit(p, d, L, env) {
    if (!env) return L;
    while (L > 0.9 && !env(p[0] + d[0] * L, p[1] + d[1] * L, p[2] + d[2] * L)) L -= 0.5;
    return L;
  }
  // turtle limb with recursive children. c: { env, angle, every, start, lenK, photo, gravi, gnarl, pair, taper, minLen, dead }
  limb(p, d, L, r0, level, c) {
    const r = this.r, n = Math.max(1, Math.round(L)), step = L / n;
    let prev = p.slice(), dd = d.slice(), rPrev = r0, phyl = r() * TAU, next = Math.max(1, Math.round(n * c.start));
    const dead = c.dead && level >= 1 && r() < c.dead;   // old trees: bare deadwood limbs, broken short
    const nn = dead ? Math.max(1, Math.round(n * rnd(r, 0.4, 0.8))) : n;
    let kids = c.kids ?? 99;   // a limb carries a few side branches, not one every step (no wood sponges)
    for (let i = 1; i <= nn; i++) {
      const g = c.gnarl;
      dd = nrm([dd[0] + (r() - 0.5) * 2 * g, dd[1] + (r() - 0.5) * 2 * g + c.photo - c.gravi * (i / n) * (1 + level * 0.15), dd[2] + (r() - 0.5) * 2 * g]);
      if (c.curl) { const a = c.curl; const x = dd[0] * Math.cos(a) - dd[2] * Math.sin(a), z = dd[0] * Math.sin(a) + dd[2] * Math.cos(a); dd = [x, dd[1], z]; }
      const q = this.lim([prev[0] + dd[0] * step, prev[1] + dd[1] * step, prev[2] + dd[2] * step]);
      if (q[1] < 1.5) q[1] = 1.5;
      const rr = Math.max(0.5, r0 * (1 - (c.taper ?? 0.5) * i / n));
      this.wood(prev, q, rPrev, rr);
      if (!dead && level > 0 && i >= next && i < n && kids > 0) {
        next = i + Math.max(1, Math.round(c.every * rnd(r, 0.75, 1.3)));
        const k = c.pair || 1;
        for (let j = 0; j < k && kids > 0; j++) {
          phyl += k === 2 ? Math.PI : GOLD;
          let cd = tilt(dd, c.angle * rnd(r, 0.8, 1.2), phyl);
          if (c.up) cd = nrm([cd[0], Math.max(cd[1], c.up), cd[2]]);   // side branches keep reaching for the light
          let cL = ((L - i * step) * c.lenK + (c.lenAdd || 0)) * rnd(r, 0.8, 1.15);
          cL = this.fit(q, cd, cL, c.env);
          if (cL >= (c.minLen ?? 1)) { this.limb(q, cd, cL, Math.max(0.5, rr * (c.childR ?? 0.62)), level - 1, c); kids--; }
        }
      }
      if (level === 0 && i >= n - 2) this.nodes.push(q);
      prev = q; rPrev = rr;
    }
    if (!dead) this.tips.push({ p: prev, d: dd, level, L });
    return prev;
  }
  // leaf cluster: ellipsoid with falloff, flatter underside, 2x2x2 holes
  cluster(c, R, Ry, dens, o = {}) {
    const M = this.M, r = this.r, bottom = o.bottom ?? 1.5, holes = o.holes ?? 0.08, id = o.id || this.leafFor(c[1]);
    R = Math.min(R, this.ext - 0.2); const e = this.ext;
    const cx = clamp(c[0], -e + R * 0.6, e - R * 0.6), cz = clamp(c[2], -e + R * 0.6, e - R * 0.6), cy = c[1];
    const x0 = Math.floor(cx - R), x1 = Math.ceil(cx + R), z0 = Math.floor(cz - R), z1 = Math.ceil(cz + R);
    const y0 = Math.floor(cy - Ry / bottom), y1 = Math.ceil(cy + Ry), s = this.seed;
    const RR = R * R, YY = Ry * Ry;
    const xa = Math.max(x0, Math.ceil(-e - 0.5)), xb = Math.min(x1, Math.floor(e + 0.5)), za = Math.max(z0, Math.ceil(-e - 0.5)), zb = Math.min(z1, Math.floor(e + 0.5));
    for (let y = Math.max(0, y0); y <= y1; y++) {
      const dy0 = y - cy, dy = dy0 < 0 ? dy0 * bottom : dy0, ty = (dy * dy) / YY;
      if (ty > 1) continue;
      for (let z = za; z <= zb; z++) {
        const dz = z - cz, dz2 = dz * dz;
        if (dz2 / RR + ty > 1) continue;   // the row cannot reach inside (exact: dx^2 >= 0)
        for (let x = xa; x <= xb; x++) {
      const dx = x - cx;
      const d = (dx * dx + dz2) / RR + ty;
      if (d > 1) continue;
      // ragged rim in 2x2x2 lumps (coherent leaf masses, no single-voxel speckle; Leif 2026-11-29: "so noisy trees")
      if (d > 0.45) { const k = (d - 0.45) / 0.55; if (hash3(x >> 1, (y + 1) >> 1, z >> 1, s + 7) * 0.75 + r() * 0.25 > dens * (1 - 0.6 * k * k)) continue; }
      if (holes && d > 0.12 && hash3(x >> 1, y >> 1, z >> 1, s) < holes) continue;
      M.put(x, y, z, id, P_LEAF);
        }
      }
    }
    if (cy + Ry > this.top) this.top = cy + Ry;
  }
  // several leaf ids: by height band, with patchy jitter (colour-shifting canopies)
  // one leaf colour per tree (a multi-colour wood like prism picks one of its colours per tree): the old per-height
  // band with random jitter made every canopy a magenta / gold / green patchwork (Leif 2026-11-29 report 214211)
  leafFor() {
    const L = this.leaves;
    if (L.length === 1) return L[0];
    if (this.leaf === undefined) this.leaf = L[(this.seed >>> 3) % L.length];
    return this.leaf;
  }
  // trunk: path with lean, curve, twist and wobble; returns points per y (centre incl. 2x2 offset)
  trunk(Ht, o) {
    const r = this.r, path = [], off = o.off || 0;
    const ph1 = r() * TAU, ph2 = r() * TAU, wob = o.wobble ?? 0.25;
    const maxOff = this.ext - 1.5 - (o.rb || 0.5);
    // a twisted trunk winds on a small helix (thick boles less): the old 1.3-block helix on a 2x2 / 3x3 bole stacked
    // offset blocks into a staircase
    const tw = o.twist ? (o.rb > 0.9 ? 0.45 : o.rb > 0.6 ? 0.6 : 0.85) : 0;
    for (let y = 0; y <= Ht; y++) {
      const t = y / Math.max(1, Ht);
      let ox = o.lx * o.lean * Ht * Math.pow(t, o.curve), oz = o.lz * o.lean * Ht * Math.pow(t, o.curve);
      ox += Math.sin(y * 0.3 + ph1) * wob * t; oz += Math.sin(y * 0.26 + ph2) * wob * t;
      if (tw) { ox += (Math.cos(y * o.twist + o.az) - Math.cos(o.az)) * tw; oz += (Math.sin(y * o.twist + o.az) - Math.sin(o.az)) * tw; }
      path.push([clamp(ox, -maxOff, maxOff) + off, y, clamp(oz, -maxOff, maxOff) + off]);
    }
    const rb = o.rb || 0.5, rt = o.rt ?? 0.5, y0 = o.y0 ?? -3, half = off === 0.5;
    const prof = o.profile || (t => rb + (rt - rb) * t);
    // one fixed cross-section per layer on a whole-voxel centre (even boles between voxels): the bole only ever shifts
    // by whole blocks, so it reads as a straight trunk with clean steps where it leans, never a lumpy column
    let pX = null, pZ = null; const snap = [];
    for (let y = y0; y <= Ht; y++) {
      const p = path[Math.max(0, y)], rr = y <= 0 ? prof(0) : prof(y / Ht);
      const X = half ? Math.floor(p[0]) : Math.round(p[0]), Z = half ? Math.floor(p[2]) : Math.round(p[2]);
      const h2 = half && rr >= 0.6;   // an even bole tapers to a single log near the top (a spire's tip, not a 2x2 stub)
      if (pX !== null && (X !== pX || Z !== pZ) && rr < 0.9 && !h2) { this.M.put(X, y - 1, Z, this.lid[0], P_LOG); if (X !== pX && Z !== pZ) this.M.put(pX, y - 1, Z, this.lid[0], P_LOG); }   // a thin trunk steps face to face
      this.stamp(X, y, Z, 0, rr, h2, this.lid[0]);
      pX = X; pZ = Z;
      if (y >= 0) snap.push(h2 ? [X + 0.5, Z + 0.5] : [X, Z]);
    }
    // limbs start from the snapped centre so they leave from inside the wood
    for (let y = 0; y < path.length; y++) { path[y][0] = snap[y][0]; path[y][2] = snap[y][1]; }
    if (Ht + 1 > this.top) this.top = Ht + 1;
    this.path = path;
    return path;
  }
}

// Cross-section offsets [u, v, ...] for a radius: odd widths centre on a voxel (1, plus, 3x3 round, 5 round, ...),
// even widths (half) between voxels (2x2, 4x4 round): the same radius always gives the same clean shape.
const DISCS = new Map();
function discOff(rr, half) {
  const key = Math.round(rr * 8) * 2 + (half ? 1 : 0);
  let d = DISCS.get(key);
  if (d) return d;
  d = [];
  const R = Math.ceil(rr) + 1, h = half ? 0.5 : 0, r2 = half ? Math.max(0.5, rr * rr) : rr < 0.9 ? 0 : rr < 1.35 ? 1 : rr < 1.75 ? 2 : rr * rr;
  for (let u = -R; u <= R + 1; u++) for (let v = -R; v <= R + 1; v++) { const a = u - h, b = v - h; if (a * a + b * b <= r2 + 1e-6) d.push(u, v); }
  if (!d.length) d.push(0, 0);
  DISCS.set(key, d);
  return d;
}

// thick class -> base radius and 2x2 offset
const TRUNK = { 1: [0.5, 0], 2: [0.78, 0.5], 3: [1.5, 0] };

// env: { az, leanK, curve, slope } from grow.js (lean direction for wind / slopes)
export function growArbor(M, S, r, env = {}) {
  const G = new Grower(M, S, r);
  const T = S.trunk, sh = S.shape, age = G.age;
  const H = Math.max(3, rint(r, T.h[0], T.h[1]));
  G.H = H;
  const thick = T.thick || 1, [rb0, off] = TRUNK[thick] || TRUNK[1];
  const az = env.az ?? r() * TAU, lean = env.leanK ?? T.lean, curve = env.curve ?? T.curve ?? 1.5;
  const base = { lx: Math.cos(az), lz: Math.sin(az), lean, curve, az, off, rb: rb0, twist: T.twist || 0 };
  G.wet = env.wet || 0;
  const fn = ARCH[sh] || ARCH.round;
  fn(G, S, r, H, base, thick, age);
  settleAxes(M);
  return { height: H, top: G.top, path: G.path, rb: rb0, off, thick };
}

// Log axes from the finished wood, not from the segment that laid each voxel. wood() gives every voxel of a segment
// the segment's axis, but its 6-connected staircase steps, the sphere sweep of thick limbs and short steep segments of
// a level limb leave voxels whose own axis has no wood on either side: a lying log then shows its ring (end) tile on
// what reads as the long side of a branch, an upright one rings along the top of a level limb. Each pillar voxel takes
// the axis whose open ends cost least, an open end weighted by how much it is seen (tops 0.25, inside the crown; sides and
// undersides 1), keeping its own axis on a tie: runs keep their axis and rings stay on real ends.
// Model keys: x = 64, y = 4096, z = 1 apart.
const STEP = [64, 4096, 1], DIR_OF_AXIS = [2, 0, 1], AXIS_OF_DIR = [1, 2, 0];   // pillar dir 0 upright, 1 along z, 2 along x
const END_W = [[1, 1], [0.25, 1], [1, 1]];   // per axis: [+ end, - end]
export function settleAxes(M) {
  const m = M.m;
  if (!m || !m.keys32) return;
  const keys = m.keys32(), isWood = (k) => { const v = m.get(k); return v !== undefined && (v & 7) >= P_LOG && pillar(v >> 3); };
  const cost = (k, a) => (isWood(k + STEP[a]) ? 0 : END_W[a][0]) + (isWood(k - STEP[a]) ? 0 : END_W[a][1]);
  const out = [];
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i], v = m.get(k), id = v >> 3;
    if ((v & 7) < P_LOG || !pillar(id)) continue;
    const cur = AXIS_OF_DIR[facingOf(id)] ?? 1;
    let best = cur, bc = cost(k, cur);
    for (let a = 0; a < 3; a++) { if (a === cur) continue; const c = cost(k, a); if (c < bc - 1e-6) { best = a; bc = c; } }
    if (best !== cur) { const nid = orientedId(baseOf(id), DIR_OF_AXIS[best]); if (nid !== id) out.push(k, nid << 3 | (v & 7)); }
  }
  for (let i = 0; i < out.length; i += 2) m.set(out[i], out[i + 1]);   // after the scan: every decision reads the wood as grown
}

// crown leaves at all tips (+ smaller ones along the last twigs)
function leafTips(G, R, Ry, dens, o = {}) {
  const r = G.r, sq = Math.sqrt(Math.min(1.25, Math.max(0.45, G.age)));
  for (const t of G.tips) {
    if (o.minY !== undefined && t.p[1] < o.minY) continue;
    const k = t.level === 0 ? 1 : 0.85 + 0.08 * Math.min(2, t.level);
    G.cluster([t.p[0] + t.d[0] * 0.5, t.p[1] + (o.lift ?? 0.6), t.p[2] + t.d[2] * 0.5], R * k * sq * rnd(r, 0.85, 1.15), Ry * k * sq * rnd(r, 0.85, 1.15), dens, o);
  }
  if (o.along !== 0) for (const p of G.nodes) if (r() < (o.along ?? 0.45)) G.cluster([p[0], p[1] + 0.4, p[2]], R * 0.62 * sq, Ry * 0.62 * sq, dens, o);
}
const limbCfg = (G, o) => Object.assign({ angle: 0.75, every: 1.5, start: 0.3, lenK: 0.62, photo: 0.1, gravi: G.F.heavy, gnarl: G.F.gnarl, pair: 1, taper: 0.55, minLen: 1, dead: G.age > 1.1 ? (G.age > 1.4 ? 0.3 : 0.18) : 0 }, o);

const ARCH = {
  // ---- broadleaf: decurrent (trunk splits into 2-5 leaders) or excurrent (leader with laterals)
  // Real broadleaf anatomy (Leif 2026-11-29: "make it look like an actual tree"): a clear bole, then a few scaffold
  // limbs (3-6; a decurrent oak forks into 2-5 leaders) that taper and rise out to the crown's edge, each with one to
  // three side branches in its outer half and NO deeper twig wood; leaf masses sit on the branch ends, so the crown is a
  // handful of distinct clumps with sky between them and the limbs visible underneath. Old trees and the dark woods can
  // grow gnarled: a squat flared bole, crooked heavy limbs that reach out level, sparse ragged leaf masses, deadwood.
  round(G, S, r, H, base, thick, age) {
    const F = G.F, giant = !!S.giant, ext = G.ext;
    const gk = S.gnarled ?? 0.2, gnarled = !!F.gnarled || (age >= 1.2 && r() < gk) || (giant && r() < gk * 0.8);
    if (gnarled) H = Math.max(6, Math.round(H * rnd(r, 0.72, 0.86)));
    const order = age < 0.45 ? 0 : age < 0.8 ? 1 : giant || gnarled || r() < 0.45 ? 2 : 1;
    const cR = (giant ? rnd(r, 3.2, 3.8) : rnd(r, 2.8, 3.35)) * (gnarled ? 0.88 : 1);
    const bole = clamp(F.bole * rnd(r, 0.85, 1.2) * (giant ? 1.1 : 1) * (gnarled ? 0.8 : 1), 0.18, 0.7);
    const Hb = Math.max(2, Math.round(H * bole));
    const flatC = !!(F.emergent || F.flat) || gnarled;
    const W = Math.min(ext - cR * 0.8, H * F.spread * (flatC ? rnd(r, 0.44, 0.56) : rnd(r, 0.33, 0.41)) * (giant ? 0.95 : 1) * (gnarled ? 1.15 : 1));
    const flat = gnarled ? 0.8 : F.flat ?? 1, cy = Hb + (H - Hb) * (F.emergent ? 0.62 : 0.52), ry = Math.max(F.emergent ? 3.5 : 2.5, (H - Hb) * 0.55 * flat + 1);
    const tall = gnarled ? 1 : F.tall ?? 1, sharp = flatC ? 0 : 0.45;   // ovoid crowns narrowing to a point above the middle
    const env = (x, y, z) => { const dx = x - base.off, dz = z - base.off, up = Math.max(0, (y - cy) / (ry * tall)), w = W * (1 - sharp * up); return (dx * dx + dz * dz) / (w * w) + ((y - cy) / (ry * tall)) ** 2 <= 1.05 && y > Hb - 1; };
    const rbT = base.rb * (gnarled && thick === 1 ? 1 : 1), rLead = giant ? (thick === 3 ? 1.4 : 1.0) : thick > 1 ? 0.95 : 0.5;
    const decurrent = gnarled || r() < F.decurrent;
    const cfg = limbCfg(G, { env, angle: rnd(r, 0.5, 0.75) * F.angle, every: giant ? 2.6 : 2.1, start: 0.4, lenK: rnd(r, 0.5, 0.62), kids: giant ? 3 : 2, childR: 0.7,
      photo: F.emergent ? 0.04 : gnarled ? 0.02 : 0.08, gnarl: gnarled ? Math.max(0.32, F.gnarl) : F.gnarl, gravi: gnarled ? 0.06 : F.heavy, taper: 0.65,
      dead: gnarled ? 0.3 : age > 1.1 ? (age > 1.4 ? 0.22 : 0.12) : 0 });
    if (decurrent) {
      const path = G.trunk(Hb, Object.assign({}, base, { rb: rbT, rt: Math.max(0.5, rbT * 0.85), wobble: gnarled ? 0.45 : base.wobble, profile: flare(rbT, 0.85, Hb, giant || gnarled) }));
      const top = path[Hb], k = giant ? rint(r, 3, 5) : age < 0.6 ? 2 : rint(r, gnarled ? 3 : 2, gnarled ? 5 : 4);
      const a0 = r() * TAU;
      for (let i = 0; i < k; i++) {
        const el = (gnarled ? rnd(r, 0.75, 1.15) : rnd(r, 0.35, 0.7)) * F.angle * (F.emergent ? 1.4 : 1), a = a0 + i * TAU / k + (r() - 0.5) * 0.7;
        const d = polar(Math.min(1.3, el), a);
        const L = G.fit(top, d, (H - Hb) * rnd(r, 0.85, 1.05) / Math.max(0.5, Math.cos(el)), env);
        G.limb(top, d, Math.max(2, L), rLead, order, cfg);
      }
    } else {
      const Ht = Math.round(H * 0.82);
      const path = G.trunk(Ht, Object.assign({}, base, { rb: rbT, rt: 0.5, profile: flare(rbT, 0.5, Ht, giant) }));
      let phyl = r() * TAU;
      for (let y = Hb; y < Ht - 1; y += Math.max(2, Math.round(rnd(r, 1.8, giant ? 3.4 : 2.8)))) {
        const t = (y - Hb) / Math.max(1, Ht - Hb), p = path[y];
        phyl += GOLD;
        const d = polar(clamp((1.25 - t * 0.6) * F.angle, 0.45, 1.4), phyl);
        const L = G.fit(p, d, W * rnd(r, 0.95, 1.25), env);
        if (L >= 1.5) G.limb(p, d, L, Math.max(0.5, (giant ? 0.95 : thick > 1 ? 0.9 : 0.5) * (1 - t * 0.5)), Math.max(0, order - (t > 0.6 ? 1 : 0)), cfg);
      }
      G.tips.push({ p: path[Ht], d: [0, 1, 0], level: 0, L: 2 }); G.leader = path[Ht];
    }
    leafTips(G, cR, cR * (flatC ? 0.7 : 0.85), gnarled ? 0.8 : rnd(r, 0.86, 0.93), { holes: gnarled ? 0.16 : rnd(r, 0.04, 0.08), bottom: 1.5, along: gnarled ? 0.15 : 0.45 });
    if (G.leader && !flatC) { const tp = G.leader; G.wood(tp, [tp[0], tp[1] + 1.6, tp[2]], 0.5, 0.5); G.cluster([tp[0], tp[1] + 2.2, tp[2]], cR * 0.62, cR * 0.95, 0.95, { holes: 0, bottom: 1.2 }); }   // the leader's tip closes the crown in a point
    if ((F.stilts || G.wet) && age >= 0.55) stilts(G, base, rint(r, 2, 4) + (giant ? 2 : 0) + G.wet);
  },
  // wild fruit tree: low bole, decurrent, wide rounded crown (fruit / blossom added by grow.js)
  orchard(G, S, r, H, base, thick, age) {
    G.F = Object.assign({}, G.F, { bole: 0.24, spread: 1.4, decurrent: 1, gnarl: Math.max(0.16, G.F.gnarl), flat: 0.85, heavy: 0.05, angle: 1.15 });
    return ARCH.round(G, S, r, H, base, thick, age);
  },
  giant(G, S, r, H, base, thick, age) {
    if (S.family === 'willow') return ARCH.weeping(G, S, r, H, base, thick, age);
    return ARCH.round(G, S, r, H, base, thick, age);
  },
  // ---- twisted ancient (magical): helix trunk, curling gnarly limbs
  spiral(G, S, r, H, base, thick, age) {
    const giant = !!S.giant, ext = G.ext, cR = giant ? rnd(r, 3, 3.8) : rnd(r, 2.2, 2.9);
    const Hb = Math.round(H * rnd(r, 0.45, 0.6));
    const W = Math.min(ext - cR * 0.7, H * rnd(r, 0.4, 0.5));
    const cy = Hb + (H - Hb) * 0.5, ry = (H - Hb) * 0.6 + 1;
    const env = (x, y, z) => ((x - base.off) ** 2 + (z - base.off) ** 2) / (W * W) + ((y - cy) / ry) ** 2 <= 1.05;
    const path = G.trunk(Hb, Object.assign({}, base, { twist: base.twist || 0.35, wobble: 0.5, rt: Math.max(0.5, base.rb * 0.8), profile: flare(base.rb, 0.8, Hb, giant) }));
    const top = path[Hb], k = giant ? rint(r, 4, 6) : rint(r, 3, 4), a0 = r() * TAU;
    const cfg = limbCfg(G, { env, angle: 0.75, every: 2, start: 0.35, lenK: 0.58, kids: giant ? 3 : 2, childR: 0.7, taper: 0.65, photo: 0.07, gnarl: 0.24, curl: rnd(r, 0.08, 0.16) * (r() < 0.5 ? -1 : 1) });
    for (let i = 0; i < k; i++) { const d = polar(rnd(r, 0.5, 0.95), a0 + i * TAU / k + (r() - 0.5) * 0.5); G.limb(top, d, G.fit(top, d, (H - Hb) * 1.1, env), giant ? 1.0 : 0.5, age < 0.6 ? 1 : 2, cfg); }
    leafTips(G, cR, cR * 0.72, 0.85, { holes: 0.12, along: 0.25 });
  },
  // ---- willow: short trunk, arching leaders, hanging curtains (added in deco)
  weeping(G, S, r, H, base, thick, age) {
    const giant = !!S.giant, ext = G.ext, cR = giant ? rnd(r, 3, 3.6) : rnd(r, 2.1, 2.7);
    const Hb = Math.max(2, Math.round(H * rnd(r, 0.3, 0.42)));
    const W = Math.min(ext - cR * 0.6, H * rnd(r, 0.55, 0.7));
    const cy = Hb + (H - Hb) * 0.6, ry = (H - Hb) * 0.6 + 1;
    const env = (x, y, z) => ((x - base.off) ** 2 + (z - base.off) ** 2) / (W * W) + ((y - cy) / ry) ** 2 <= 1.1;
    const path = G.trunk(Hb, Object.assign({}, base, { rt: Math.max(0.5, base.rb * 0.85), profile: flare(base.rb, 0.85, Hb, giant) }));
    const top = path[Hb], k = giant ? rint(r, 4, 6) : rint(r, 3, 5), a0 = r() * TAU;
    const cfg = limbCfg(G, { env, angle: rnd(r, 0.7, 0.95), every: 1.8, lenK: 0.65, kids: 3, childR: 0.7, taper: 0.65, photo: 0.02, gravi: 0.09, gnarl: 0.12 });
    for (let i = 0; i < k; i++) {
      const d = polar(rnd(r, 0.35, 0.65), a0 + i * TAU / k + (r() - 0.5) * 0.6);
      G.limb(top, d, G.fit(top, d, (H - Hb) * rnd(r, 0.9, 1.15), env), giant ? 1.0 : thick > 1 ? 0.95 : 0.5, age < 0.6 ? 1 : 2, cfg);
    }
    leafTips(G, cR, cR * 0.65, 0.8, { holes: 0.12, along: 0.6 });
    G.curtain = true;
    if ((G.F.stilts || G.wet) && age >= 0.55) stilts(G, base, rint(r, 2, 3) + G.wet);
  },
  // ---- dead tree (dark fantasy): a crooked bare trunk whose limbs fork and claw up and out at the sky; one in three
  // is a broken snag (jagged top, a few short stubs). No leaves; moss and fungi come from the deco pass.
  dead(G, S, r, H, base, thick, age) {
    const snag = r() < 0.25, Ht = Math.max(4, Math.round(H * (snag ? rnd(r, 0.5, 0.8) : rnd(r, 0.75, 1))));
    const path = G.trunk(Ht, Object.assign({}, base, { wobble: 0.5, rt: Math.max(0.5, base.rb * 0.8), profile: flare(base.rb, 0.8, Ht, thick > 1) }));
    const top = path[Ht];
    if (snag) {
      if (r() < 0.7) G.wood(top, [top[0] + (r() < 0.5 ? 1 : 0), top[1] + 1, top[2] + (r() < 0.5 ? 0 : 1)], 0.5, 0.5);   // jagged break
      const cfg = limbCfg(G, { angle: 0.7, every: 9, lenK: 0.5, photo: 0.06, gravi: 0.02, gnarl: 0.2, dead: 0 });
      for (let i = 0, k = rint(r, 1, 3); i < k; i++) { const p = path[Math.round(Ht * rnd(r, 0.35, 0.85))], d = polar(rnd(r, 0.8, 1.3), r() * TAU); G.limb(p, d, rnd(r, 1, 2.6), 0.5, 0, cfg); }
      G.hollowTop = Ht;
    } else {
      const cfg = limbCfg(G, { angle: rnd(r, 0.5, 0.7), every: 1.8, start: 0.35, lenK: 0.62, kids: 2, childR: 0.7, photo: 0.1, gravi: 0, gnarl: 0.28, taper: 0.7, dead: 0, minLen: 1, up: -0.2 });
      const k = rint(r, 3, 5);
      let phyl = r() * TAU;
      for (let i = 0; i < k; i++) {
        phyl += GOLD;
        const p = path[Math.round(Ht * rnd(r, 0.45, 0.92))], d = polar(rnd(r, 0.55, 1.05), phyl);
        G.limb(p, d, Math.max(3.5, H * rnd(r, 0.4, 0.6)), thick > 1 ? 0.95 : 0.5, r() < 0.6 ? 2 : 1, cfg);
      }
      G.limb(top, polar(rnd(r, 0.1, 0.4), r() * TAU), Math.max(2.5, H * rnd(r, 0.25, 0.4)), 0.5, 1, cfg);   // the crooked leader
    }
    G.tips.length = 0;
  },
  // ---- conifers: excurrent trunk, whorls of short level branches, drooping needle pads, spire
  conical(G, S, r, H, base, thick, age) {
    const fam = S.family, giant = !!S.giant, pine = fam === 'pine' || fam === 'juniper', larch = fam === 'larch', C = S.crown;
    const ext = G.ext;
    const scots = pine && age >= 1.2 && r() < 0.35;   // a few old pines lift their crown on a long red bole; the rest are tall cones
    const bole = scots ? rnd(r, 0.45, 0.6) : pine ? rnd(r, 0.14, 0.28) : giant ? rnd(r, 0.12, 0.22) : rnd(r, 0.06, 0.18);
    const Hb = Math.max(1, Math.round(H * bole));
    const W = Math.min(ext - 1.2, H * (pine ? 0.2 : larch ? 0.19 : 0.215) * rnd(r, 0.85, 1.12) * (giant ? 0.85 : 1) * G.F.spread + 0.7);   // narrow, sharp spires
    const pow = C.pow || 1, gap = C.tiers || (!pine && !larch && r() < 0.6) ? 2 : 1;   // spruce / fir: distinct drooping tiers with shade between them
    const path = G.trunk(H, Object.assign({}, base, { lean: base.lean * 0.5, wobble: pine ? 0.3 : 0.1, rt: 0.5, profile: flare(base.rb, 0.5, H, giant) }));
    const fir = !pine && !larch;
    const cfg = limbCfg(G, { angle: 1.0, every: 1, start: 0.35, lenK: 0.38, photo: pine ? 0.08 : 0.02, gravi: fir ? 0.12 : 0.03, gnarl: G.F.gnarl, dead: 0, minLen: 0.9 });
    let phyl = r() * TAU;
    const padR = giant ? 2.1 : 1.75;
    for (let y = Hb; y <= H - 1; y += gap + (gap === 1 && r() < 0.12 ? 1 : 0)) {
      const t = (y - Hb) / Math.max(1, H - Hb), p = path[y];
      const Rt = scots ? W * Math.pow(Math.sin(Math.PI * Math.min(1, t * 0.75 + 0.25)), 0.7) + 0.4 : W * Math.pow(1 - t, pow) * (0.88 + 0.12 * Math.sin(y * 2.1)) + 0.6;
      const m = Rt < 1.6 ? 2 : rint(r, 3, giant ? 6 : 5);
      phyl += GOLD;
      for (let k = 0; k < m; k++) {
        const a = phyl + k * TAU / m + (r() - 0.5) * 0.5, el = scots ? rnd(r, 1.0, 1.3) : pine ? rnd(r, 1.2, 1.55) : rnd(r, 1.4, 1.75);
        const d = polar(el, a), L = Rt * rnd(r, 0.8, 1.05);
        if (L < 1) continue;
        const n0 = G.nodes.length, t0 = G.tips.length;
        const Lw = Math.max(1, L * (pine ? 0.75 : 0.6));   // wood runs part way; needles carry the rest
        G.limb(p, d, Lw, giant && t < 0.35 ? 0.62 : 0.5, Lw > 2.6 ? 1 : 0, cfg);
        for (let i = t0; i < G.tips.length; i++) { const q = G.tips[i].p, e = L - Lw; if (e > 0.8) G.cluster([q[0] + d[0] * e * 0.6, q[1] - (fir ? 0.6 : 0.1), q[2] + d[2] * e * 0.6], padR * 1.05, 0.85, 0.9, { holes: 0.06, bottom: 1.1 }); }
        // needle pads along the branch, hanging a little below it
        for (let i = n0; i < G.nodes.length; i++) { const q = G.nodes[i]; G.cluster([q[0], q[1] - 0.2, q[2]], padR * (0.8 + Rt / W * 0.4), 0.95, 0.92, { holes: 0.06, bottom: 1.2 }); }
        for (let i = t0; i < G.tips.length; i++) { const q = G.tips[i].p; G.cluster([q[0], q[1] - (fir ? 0.5 : 0), q[2]], pine ? padR * 1.2 : padR * 1.15, pine ? 1.1 : 1, 0.9, { holes: 0.08, bottom: fir ? 0.9 : 1.3 }); }
        G.nodes.length = n0; G.tips.length = t0;
      }
      if (!scots || t > 0.2) G.cluster([p[0], y + 0.3, p[2]], 1.5, 1, 1, { holes: 0 });   // dense core around the stem
    }
    const tp = path[H];
    G.cluster([tp[0], H + 0.6, tp[2]], scots ? 1.6 : 1.05, scots ? 1.2 : 1.6, 1, { holes: 0, bottom: 1 });
    if (!scots) { G.M.put(Math.round(tp[0]), H + 2, Math.round(tp[2]), G.leafFor(H), P_LEAF); if (C.spike || giant) G.M.put(Math.round(tp[0]), H + 3, Math.round(tp[2]), G.leafFor(H), P_LEAF); }
  },
  // ---- fastigiate / poplar: steep short branches along the whole stem, spindle crown
  // (2026-12-03, Leif "fix the tree shapes, make them look like fantasy trees": the birch / aspen column grew as one solid
  // green capsule on a stick) a slender crooked bole, bare for its lower third, then separate drooping leaf pads that
  // wind up around it, each on its own limb with sky between, small toward the point.
  columnar(G, S, r, H, base, thick, age) {
    const ext = G.ext, W = Math.min(ext - 2, rnd(r, 3.4, 4.8) * Math.sqrt(Math.max(0.4, age)) * Math.sqrt(H / 14));
    const Hb = Math.max(1, Math.round(H * rnd(r, 0.24, 0.34)));
    const path = G.trunk(H, Object.assign({}, base, { lean: base.lean * 0.8 + 0.03, wobble: 0.35, profile: flare(base.rb, 0.5, H, false) }));
    const cfg = limbCfg(G, { angle: 0.5, every: 2, start: 0.5, lenK: 0.45, photo: 0.02, gravi: 0.16, gnarl: 0.18, dead: 0, minLen: 0.9 });
    let phyl = r() * TAU;
    for (let y = Hb; y < H - 1; y += 2) {
      const t = (y - Hb) / Math.max(1, H - Hb);
      phyl += GOLD + rnd(r, -0.3, 0.3);
      G.limb(path[y], polar(rnd(r, 0.95, 1.3), phyl), Math.max(1, W * (1.1 - 0.6 * t) * rnd(r, 0.85, 1.15)), 0.5, 0, cfg);
    }
    leafTips(G, 3.2, 2.4, 0.97, { holes: 0.03, along: 0.7, bottom: 1.8, lift: 0.3 });
    // (R333/R334, Leif: "more leaves and bigger trees", "the top ... bigger and more leaves") a full head under the point
    const hp = path[Math.max(Hb, H - 3)]; G.cluster([hp[0], H - 3, hp[2]], 3.3, 2.8, 0.92, { holes: 0.06 });
    const tp = path[H]; G.cluster([tp[0], H, tp[2]], 2.9, 3.6, 0.97, { holes: 0 });
  },
  // ---- tiered / pagoda: whorls of level limbs with flat leaf plates
  layered(G, S, r, H, base, thick, age) {
    const ext = G.ext, n = Math.max(2, Math.round((S.crown.tiers || 4) * Math.min(1, age + 0.2)));
    const Hb = Math.max(1, Math.round(H * rnd(r, 0.3, 0.45)));
    const W = Math.min(ext - 1.6, H * rnd(r, 0.38, 0.5) * G.F.spread);
    const path = G.trunk(H, Object.assign({}, base, { lean: base.lean * 0.6, wobble: 0.15, rb: base.rb, rt: 0.5 }));
    const cfg = limbCfg(G, { angle: 0.9, every: 1.3, start: 0.45, lenK: 0.4, photo: 0.03, gravi: 0.02, gnarl: 0.1, dead: 0 });
    for (let i = 0; i < n; i++) {
      const t = n === 1 ? 1 : i / (n - 1), y = Math.round(Hb + (H - 1 - Hb) * t), p = path[y];
      const Rt = W * (1 - t * 0.6) + 0.5, m = rint(r, 4, 6), a0 = r() * TAU;
      const t0 = G.tips.length, n0 = G.nodes.length;
      for (let k = 0; k < m; k++) { const d = polar(rnd(r, 1.35, 1.6), a0 + k * TAU / m + (r() - 0.5) * 0.4); G.limb(p, d, Rt * rnd(r, 0.85, 1.05), thick > 1 && t < 0.3 ? 0.62 : 0.5, 1, cfg); }
      for (let j = t0; j < G.tips.length; j++) { const q = G.tips[j].p; G.cluster([q[0], q[1] + 0.6, q[2]], rnd(r, 2.2, 2.9) * (1 - t * 0.25), 1.1, 0.9, { holes: 0.12, bottom: 2 }); }
      for (let j = n0; j < G.nodes.length; j++) { const q = G.nodes[j]; G.cluster([q[0], q[1] + 0.6, q[2]], 1.7, 0.9, 0.9, { holes: 0.1, bottom: 2 }); }
      G.tips.length = t0; G.nodes.length = n0;
    }
    const tp = path[H]; G.cluster([tp[0], H + 0.8, tp[2]], 1.5, 1.4, 1, { holes: 0 });
  },
  // ---- acacia / umbrella thorn: low fork, leaning limbs, flat-topped leaf plates
  umbrella(G, S, r, H, base, thick, age) {
    const ext = G.ext, Hf = Math.max(1, Math.round(H * (S.crown.fork || 0.45)));
    const W = Math.min(ext - 2, H * rnd(r, 0.55, 0.75));
    const path = G.trunk(Hf, Object.assign({}, base, { wobble: 0.3, rt: Math.max(0.5, base.rb * 0.8) }));
    const top = path[Hf], k = age < 0.6 ? 2 : rint(r, 2, 4), a0 = r() * TAU;
    const env = (x, y, z) => ((x - base.off) ** 2 + (z - base.off) ** 2) <= W * W && y <= H + 0.5;
    const cfg = limbCfg(G, { env, angle: rnd(r, 0.4, 0.6), every: 99, start: rnd(r, 0.45, 0.65), lenK: 0.75, photo: 0.07, gravi: 0, gnarl: 0.16, pair: 2, dead: 0 });
    for (let i = 0; i < k; i++) {
      const el = rnd(r, 0.45, 0.85), d = polar(el, a0 + i * TAU / k + (r() - 0.5) * 0.7);
      G.limb(top, d, Math.max(2, (H - Hf) / Math.max(0.5, Math.cos(el)) * rnd(r, 0.85, 1.05)), thick > 1 ? 0.7 : 0.5, age < 0.6 ? 0 : 1, cfg);
    }
    const sq = Math.sqrt(Math.max(0.5, Math.min(1.2, age)));
    for (const t of G.tips) G.cluster([t.p[0], t.p[1] + 0.7, t.p[2]], rnd(r, 2.9, 3.8) * sq, 1.15, 0.9, { holes: 0.14, bottom: 2.4 });
    for (const t of G.tips) if (r() < 0.5) G.cluster([t.p[0] - t.d[0], t.p[1] - 0.2, t.p[2] - t.d[2]], 2.1 * sq, 0.9, 0.85, { holes: 0.15, bottom: 2.4 });
  },
  // ---- baobab: swollen trunk, short stout limbs at the top, sparse small clusters
  bottle(G, S, r, H, base, thick, age) {
    const rb = base.rb, path = G.trunk(H, Object.assign({}, base, { lean: base.lean * 0.3, wobble: 0.1, profile: t => Math.max(0.5, rb * (1 + 0.35 * Math.sin(Math.PI * Math.min(1, t * 1.1))) * (1 - t * 0.45)) }));
    const top = path[H], k = rint(r, 4, 7), a0 = r() * TAU;
    const cfg = limbCfg(G, { angle: 0.6, every: 1.2, start: 0.5, lenK: 0.55, photo: 0.1, gravi: 0, gnarl: 0.18, dead: 0 });
    for (let i = 0; i < k; i++) { const d = polar(rnd(r, 0.6, 1.1), a0 + i * TAU / k); G.limb([top[0], H - 0.5, top[2]], d, rnd(r, 2.6, 4.2) + (S.giant ? 2.5 : 0), thick > 2 ? 0.9 : 0.62, S.giant ? 2 : 1, cfg); }
    leafTips(G, S.giant ? 2.8 : 2.3, 1.6, 0.8, { holes: 0.2, along: 0.4 });
  },
  palm(G, S, r, H, base, thick, age) {
    const path = G.trunk(H, Object.assign({}, base, { lean: Math.max(0.12, base.lean), curve: Math.max(1.6, base.curve), wobble: 0.1 }));
    const top = path[H], nf = rint(r, 8, 12), L = Math.min(6, (S.crown.rx || 5) * Math.sqrt(Math.min(1.2, age)) + 0.5), droop = S.branch.droop || 0.8;
    const tx = Math.round(top[0]), tz = Math.round(top[2]), L0 = G.leaves[0];
    G.M.put(tx, H + 1, tz, L0, P_LEAF);
    for (let f = 0; f < nf; f++) {
      const a = f * TAU / nf + r() * 0.35, ca = Math.cos(a), sa = Math.sin(a), len = L * rnd(r, 0.8, 1.05), up = rnd(r, 1.2, 2.2);
      let px = tx, pz = tz, py = H + 1;
      for (let s = 1; s <= len; s++) {
        const y = H + 1 + Math.round(up * Math.sin(s / len * 2.2) - droop * (s / len) ** 2.2 * len);
        const x = Math.round(top[0] + ca * s), z = Math.round(top[2] + sa * s);
        // connect face-to-face to the previous frond cell
        while (px !== x || pz !== z || py !== y) { if (py !== y) py += Math.sign(y - py); else if (px !== x) px += Math.sign(x - px); else pz += Math.sign(z - pz); G.M.put(px, py, pz, L0, P_LEAF); }
        if (s > 1 && s < len - 0.5 && r() < 0.85) { G.M.put(x - Math.round(sa), y - (r() < 0.5 ? 1 : 0), z + Math.round(ca), L0, P_LEAF); G.M.put(x + Math.round(sa), y - (r() < 0.5 ? 1 : 0), z - Math.round(ca), L0, P_LEAF); }
      }
    }
    if (S.fruitId && r() < 0.8) for (let k = 0; k < 3; k++) G.M.put(tx + (k - 1), H - 1, tz + ((k * 5) % 3 - 1), S.fruitId, P_DECO);
    G.top = H + 3;
  },
  // ---- bushes: a short stem or two, overlapping irregular clusters
  shrub(G, S, r, H, base, thick, age) {
    const R = rnd(r, 1.8, 2.8) * Math.sqrt(Math.max(0.6, Math.min(1.3, age))), Ry = R * rnd(r, 0.65, 0.85);
    G.M.put(0, 0, 0, G.lid[0], P_LOG); G.M.put(0, -1, 0, G.lid[0], P_LOG);
    const lobes = rint(r, 1, 3), a0 = r() * TAU;
    G.cluster([0, R * 0.45, 0], R, Ry, 0.88, { holes: 0.12, bottom: 0.8 });
    for (let k = 0; k < lobes; k++) {
      const a = a0 + k * TAU / lobes, d = R * rnd(r, 0.5, 0.8), c = [Math.cos(a) * d, rnd(r, 0.4, 1.1), Math.sin(a) * d];
      if (r() < 0.6) G.wood([0, 0, 0], [c[0] * 0.7, Math.max(0, c[1] - 0.5), c[2] * 0.7], 0.5, 0.5);
      G.cluster(c, R * rnd(r, 0.6, 0.8), Ry * 0.75, 0.85, { holes: 0.15, bottom: 0.9 });
    }
  },
};

// trunk radius profile with a root flare at the base (old trees and giants flare more)
function flare(rb, k, Ht, giant) {
  return t => {
    const y = t * Ht, f = giant ? Math.max(0, 1.6 - y * 0.45) : Math.max(0, 0.5 - y * 0.35);
    return Math.max(0.5, rb * (1 - (1 - k) * t) + f * (rb > 0.6 ? 1 : 0.3));
  };
}

// mangrove prop roots: arcs from the trunk out and down into the mud
function stilts(G, base, sy) {
  const r = G.r, n = rint(r, 5, 8), p0 = G.path ? G.path[0] : [base.off, 0, base.off];
  for (let k = 0; k < n; k++) {
    const a = k / n * TAU + r() * 0.5, len = rnd(r, 2.2, 4.2), h = sy * rnd(r, 0.7, 1.1);
    let prev = [p0[0], h, p0[2]];
    for (let i = 1; i <= 6; i++) {
      const t = i / 6, q = G.lim([p0[0] + Math.cos(a) * len * t, h * (1 - t * t) - 1.4 * t, p0[2] + Math.sin(a) * len * t]);
      G.wood(prev, q, 0.5, 0.5); prev = q;
    }
  }
}
