// Tree builder: turns a TreeSpecies (pure parameters, see species.js) + rng into a voxel model in
// anchor-local coordinates. One general algorithm (trunk path, roots, recursive branches, leaf
// blobs) plus a crown routine per shape. Models are clipped to |dx|,|dz| <= EXTENT so a column
// only needs to scan anchors within EXTENT to see every tree reaching it.
import { BLOCKS } from '../blocks.js';

export const EXTENT = 8;
const P_DECO = 1, P_LEAF = 2, P_LOG = 4;
const K = (x, y, z) => ((y + 24) << 10) | ((x + 16) << 5) | (z + 16);

class Model {
  constructor() { this.m = new Map(); }
  put(x, y, z, id, p) {
    x = Math.round(x); y = Math.round(y); z = Math.round(z);
    if (x < -EXTENT || x > EXTENT || z < -EXTENT || z > EXTENT || y < -24 || y > 1000) return;
    const k = K(x, y, z), o = this.m.get(k);
    if (o !== undefined && (o & 7) >= p) return;
    this.m.set(k, id << 3 | p);
  }
  has(x, y, z) { return this.m.has(K(x, y, z)); }
  prio(x, y, z) { const o = this.m.get(K(x, y, z)); return o === undefined ? 0 : o & 7; }
}

const rnd = (r, a, b) => a + (b - a) * r();
const rint = (r, a, b) => Math.floor(a + (b - a + 1) * r());

function line(M, a, b, id, th = 1) {
  const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
  const n = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy), Math.abs(dz)) * 1.5));
  for (let i = 0; i <= n; i++) {
    const t = i / n, x = a[0] + dx * t, y = a[1] + dy * t, z = a[2] + dz * t;
    M.put(x, y, z, id, P_LOG);
    if (th > 1) { M.put(x + 1, y, z, id, P_LOG); M.put(x, y, z + 1, id, P_LOG); M.put(x + 1, y, z + 1, id, P_LOG); }
  }
}
let WIND = null;   // { x, z, k } while building a wind-swept tree
// crown blob with natural irregularity: occasional gaps, an offset side lobe, wind shear
function cblob(M, r, c, rx, ry, rz, dens, leaf, many) {
  if (many && r() < 0.1) return;
  blob(M, r, c, rx, ry, rz, dens, leaf);
  if (r() < 0.5) {
    const a = r() * 6.283, d = rx * (0.5 + r() * 0.4);
    blob(M, r, [c[0] + Math.cos(a) * d, c[1] + (r() - 0.6) * ry, c[2] + Math.sin(a) * d], rx * 0.6, ry * 0.7, rz * 0.6, dens, leaf);
  }
}
function blob(M, r, c, rx, ry, rz, dens, leaf) {
  if (WIND) { c = [c[0] + WIND.x * rx * 0.6 * WIND.k, c[1] - ry * 0.15 * WIND.k, c[2] + WIND.z * rx * 0.6 * WIND.k]; ry *= 1 - 0.35 * WIND.k; rx *= 1 + 0.15 * WIND.k; rz *= 1 + 0.15 * WIND.k; }
  // keep whole crowns inside the anchor footprint (no square clipping at EXTENT)
  const lim = (v, rr) => Math.max(-EXTENT + rr + 0.3, Math.min(EXTENT - rr - 0.3, v));
  rx = Math.min(rx, EXTENT - 1); rz = Math.min(rz, EXTENT - 1);
  c = [lim(c[0], rx), c[1], lim(c[2], rz)];
  const x0 = Math.floor(c[0] - rx), x1 = Math.ceil(c[0] + rx), y0 = Math.floor(c[1] - ry), y1 = Math.ceil(c[1] + ry);
  const z0 = Math.floor(c[2] - rz), z1 = Math.ceil(c[2] + rz);
  for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) {
    const d = ((x - c[0]) / rx) ** 2 + ((y - c[1]) / ry) ** 2 + ((z - c[2]) / rz) ** 2;
    if (d > 1) continue;
    if (d > 0.5 && r() > dens) continue;
    M.put(x, y, z, typeof leaf === 'function' ? leaf(y) : leaf, P_LEAF);
  }
}
function rotate(d, ang, r) {
  // tilt direction d by ang radians around a random perpendicular axis
  const up = Math.abs(d[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  let px = d[1] * up[2] - d[2] * up[1], py = d[2] * up[0] - d[0] * up[2], pz = d[0] * up[1] - d[1] * up[0];
  let l = Math.hypot(px, py, pz); px /= l; py /= l; pz /= l;
  const qx = d[1] * pz - d[2] * py, qy = d[2] * px - d[0] * pz, qz = d[0] * py - d[1] * px;
  const a = r() * 6.283, ca = Math.cos(a), sa = Math.sin(a);
  const ax = px * ca + qx * sa, ay = py * ca + qy * sa, az = pz * ca + qz * sa;
  const c = Math.cos(ang), s = Math.sin(ang);
  return norm([d[0] * c + ax * s, d[1] * c + ay * s, d[2] * c + az * s]);
}
const norm = v => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };

// species -> model. Returns { m: Map, top, height }
// age: scale a species (0.25 sapling .. 1.3 old); returns a shallow clone
export function ageSpecies(S, a) {
  if (a === 1) return S;
  const c = Object.assign({}, S, { trunk: Object.assign({}, S.trunk), branch: Object.assign({}, S.branch), crown: Object.assign({}, S.crown), deco: Object.assign({}, S.deco), age: a });
  const sq = Math.sqrt(a);
  c.trunk.h = S.trunk.h.map(v => Math.max(2, Math.round(v * a)));
  if (a < 0.7 && c.trunk.thick > 1) { c.trunk.thick = 1; c.trunk.roots = 'none'; }
  if (a > 1.1 && c.trunk.thick === 1 && S.shape !== 'palm' && S.shape !== 'columnar') c.trunk.roots = 'flare';
  c.branch.len *= sq; if (a < 0.7) { c.branch.count = Math.max(2, Math.round(S.branch.count * 0.7)); c.branch.depth = Math.min(1, S.branch.depth); }
  c.crown.rx = Math.max(1.2, S.crown.rx * (0.55 + 0.45 * sq)); c.crown.ry = Math.max(1, S.crown.ry * (0.6 + 0.4 * sq));
  if (a < 0.7) c.deco = { vines: 0, fruit: 0, fungi: 0, moss: 0 };
  else if (a > 1.1) { c.deco.moss = Math.max(c.deco.moss || 0, 0.06); c.deco.fungi = Math.max(c.deco.fungi || 0, 0.04); }
  return c;
}
// opts: { wind: { x, z, k } }  k 0..1 shears the crown downwind and leans the trunk
//       ground(dx, dz) -> ground height relative to the anchor's ground (roots follow terrain)
//       water(dx, dz) -> water surface relative to the anchor's ground, or null (bank roots)
//       rock: true -> a boulder at the base with roots wrapped over it
let TERR = null, LEAN = null, ROOTS = true;
// opts.lean: { x, z, k } lean out (slope) toward x,z; opts.roots === false: trunk/crown only
export function buildModel(S, r, opts) {
  WIND = opts && opts.wind && opts.wind.k > 0.05 ? opts.wind : null;
  TERR = opts && (opts.ground || opts.rock || opts.water) ? opts : null;
  LEAN = opts && opts.lean ? opts.lean : null; ROOTS = !(opts && opts.roots === false);
  try { return buildModelInner(S, r); } finally { WIND = null; TERR = null; LEAN = null; ROOTS = true; }
}
// roots (+ boulder) only, in the tree's own frame; terrain via opts.ground / water / rock / stone
export function buildRoots(S, r, opts) {
  TERR = opts; const M = new Model();
  try { if (S.trunk.roots === 'buttress') buttress(M, S, r); rootSystem(M, S, r, [0, 0, 0]); } finally { TERR = null; }
  return { m: M.m };
}
const gnd = (x, z) => TERR && TERR.ground ? TERR.ground(Math.round(x), Math.round(z)) : 0;

// buttress fins that follow the terrain (giants, rainforest trees)
function buttress(M, S, r) {
  const T = S.trunk, log = S.log, n = rint(r, 4, 6), rh = rint(r, 3, 6), off = T.thick === 2 ? 0.5 : 0;
  for (let k = 0; k < n; k++) {
    const a = k / n * 6.283 + r() * 0.6, len = rint(r, 3, 4 + T.thick), ex = T.thick / 2 + 0.2;
    for (let s = 0; s <= len; s++) {
      const hh = Math.round((1 - s / len) ** 1.4 * rh);
      const x = off + Math.cos(a) * (ex + s), z = off + Math.sin(a) * (ex + s), g0 = gnd(x, z);
      for (let y = g0 - 2; y <= g0 + hh; y++) M.put(x, y, z, log, P_LOG);
    }
  }
}
// Surface roots: random walks out from the trunk base that hug the terrain, run exposed on the
// downhill side, drop over banks into water, and climb over a boulder when there is one.
function rootSystem(M, S, r, base) {
  const T = S.trunk, age = S.age ?? 1;
  if (S.shape === 'mushroom' || S.shape === 'shrub' || age < 0.5) return;
  const big = T.thick > 1 || age > 1.1 || S.giant, log = S.rootId || S.log;   // root blocks: bark on every face
  const off = (T.thick - 1) / 2, cx0 = base[0] + off, cz0 = base[2] + off;
  // downhill direction and steepness from the ground function
  const gx = gnd(cx0 + 2, cz0) - gnd(cx0 - 2, cz0), gz = gnd(cx0, cz0 + 2) - gnd(cx0, cz0 - 2);
  const steep = Math.min(1, Math.hypot(gx, gz) / 4), dh = Math.atan2(-gz, -gx);
  // water within 6: direction of the nearest wet cell
  let wa = null;
  if (TERR && TERR.water) for (let d = 3; d <= 5 && wa === null; d += 2) for (let k = 0; k < 8; k++) { const a = k * 0.785; const w = TERR.water(Math.round(cx0 + Math.cos(a) * d), Math.round(cz0 + Math.sin(a) * d)); if (w !== null && w !== undefined) { wa = a; break; } }
  // boulder at the base
  const rockH = new Map();
  let rockA = 0;
  if (TERR && TERR.rock && TERR.stone) {
    const ra = (rockA = r() * 6.283), rd = T.thick / 2 + 1.6, bx = cx0 + Math.cos(ra) * rd, bz = cz0 + Math.sin(ra) * rd, R = 1.2 + r() * 0.7, Ry = 1 + r() * 0.8;
    for (let z = -2; z <= 2; z++) for (let x = -2; x <= 2; x++) {
      const X = Math.round(bx) + x, Z = Math.round(bz) + z, d2 = ((X - bx) / R) ** 2 + ((Z - bz) / R) ** 2;
      if (d2 > 1) continue;
      const g0 = gnd(X, Z), top = g0 + Math.round(Ry * Math.sqrt(1 - d2));
      for (let y = g0 - 1; y <= top; y++) M.put(X, y, Z, TERR.stone[(x * 7 + y * 3 + z * 5 + 99) % TERR.stone.length], P_LOG);
      rockH.set(X * 64 + Z, top);
    }
  }
  const surf = (x, z) => { const X = Math.round(x), Z = Math.round(z), rh = rockH.get(X * 64 + Z); return rh !== undefined ? rh + 1 : gnd(X, Z); };
  const n = S.giant ? rint(r, 5, 7) : big ? rint(r, 3, 5) : age > 0.9 ? rint(r, 2, 4) : rint(r, 1, 2);
  for (let k = 0; k < n; k++) {
    let a = k / n * 6.283 + r() * 0.7;
    const toW = wa !== null && k < 3, toR = rockH.size && k === n - 1;
    if (toR) a = rockA + (r() - 0.5) * 0.3;
    else if (toW) a = wa + (r() - 0.5) * 0.6;
    else if (steep > 0.25 && r() < steep) a = dh + (r() - 0.5) * 1.4;
    const L = (big ? rint(r, 3, 4) : age > 0.9 ? rint(r, 2, 3) : rint(r, 1, 2)) + (toW ? 3 : 0) + (steep > 0.4 && Math.cos(a - dh) > 0.3 ? 1 : 0);
    let x = cx0 + Math.cos(a) * (T.thick / 2 + 0.2), z = cz0 + Math.sin(a) * (T.thick / 2 + 0.2), prev = surf(x, z);
    for (let s = 0; s <= L; s++) {
      const gy = surf(x, z), down = Math.cos(a - dh) * steep;
      const exposed = (s === 0 && (big || r() < (T.roots === 'flare' ? 0.8 : 0.35))) || (big && s === 1) || down > 0.35 || rockH.has(Math.round(x) * 64 + Math.round(z)) || r() < 0.08;
      const y = exposed ? gy : s <= (big ? 3 : 1) ? gy - 1 : gy - 2;   // further out the root dives under the soil
      for (let yy = Math.max(Math.min(prev, y), y - 4); yy <= Math.max(prev - 1, y); yy++) M.put(x, yy, z, log, P_LOG);   // drops: banks, rock edges (max 4)
      M.put(x, y, z, log, P_LOG);
      if (exposed) M.put(x, gy - 1, z, log, P_LOG);
      if (big && s === 0) M.put(x - Math.sin(a), y, z + Math.cos(a), log, P_LOG);
      if (toW && TERR.water) { const w = TERR.water(Math.round(x), Math.round(z)); if (w !== null && w !== undefined) { for (let yy = gy - 1; yy <= w; yy++) M.put(x, yy, z, log, P_LOG); break; } }
      prev = y;
      a += (r() - 0.5) * 0.5;
      x += Math.cos(a); z += Math.sin(a);
    }
  }
  // downhill buttress wedge: fill under the trunk to the lowest ground of its footprint
  if (steep > 0.3) {
    const lo = Math.max(-4, Math.min(gnd(cx0 + 1, cz0), gnd(cx0 - 1, cz0), gnd(cx0, cz0 + 1), gnd(cx0, cz0 - 1)));
    for (let y = lo - 1; y < 0; y++) for (let a = 0; a < T.thick; a++) for (let b = 0; b < T.thick; b++) M.put(base[0] + a - (T.thick === 3 ? 1 : 0), y, base[2] + b - (T.thick === 3 ? 1 : 0), log, P_LOG);
  }
}
function buildModelInner(S, r) {
  if (S.age !== undefined && S.age < 0.35 && S.shape !== 'mushroom') return sprout(S, r);
  const M = new Model();
  const T = S.trunk, B = S.branch, C = S.crown;
  const log = S.log, leafIds = S.leaves;
  const H = rint(r, T.h[0], T.h[1]);
  const ly0 = Math.floor(H * 0.4), lspan = Math.max(1, H * 0.7 + 3);
  // several leaf ids (colour-shifting canopy): pick by height band
  const L0 = leafIds[0], leafAt = leafIds.length === 1 ? (() => L0) : (y => leafIds[Math.min(leafIds.length - 1, Math.max(0, Math.floor((y - ly0) / lspan * leafIds.length)))]);
  let az = r() * 6.283;
  let slopeK = 0, curve = T.curve;
  if (TERR && TERR.ground && S.shape !== 'mushroom') {   // on slopes: lean out downhill, then curve up to the light
    const gx = gnd(2, 0) - gnd(-2, 0), gz = gnd(0, 2) - gnd(0, -2);
    slopeK = Math.min(1, Math.hypot(gx, gz) / 4);
    if (slopeK > 0.25) { az = Math.atan2(-gz, -gx) + (r() - 0.5) * 0.6; curve = 0.6; }
  }
  if (LEAN && S.shape !== 'mushroom') { slopeK = LEAN.k; az = Math.atan2(LEAN.z, LEAN.x) + (r() - 0.5) * 0.5; curve = 0.6; }
  if (WIND) az = Math.atan2(WIND.z, WIND.x) + (r() - 0.5) * 0.5;
  const lx = Math.cos(az), lz = Math.sin(az), leanK = (WIND ? T.lean + 0.22 * WIND.k : T.lean) + (slopeK > 0.25 ? 0.1 * slopeK : 0);
  const path = [];
  const maxOff = EXTENT - 2 - T.thick;
  for (let y = 0; y <= H; y++) {
    const t = y / H;
    let ox = lx * leanK * H * Math.pow(t, curve), oz = lz * leanK * H * Math.pow(t, curve);
    if (T.twist) { ox += Math.cos(y * T.twist + az) * 1.3 - Math.cos(az) * 1.3; oz += Math.sin(y * T.twist + az) * 1.3 - Math.sin(az) * 1.3; }
    ox = Math.max(-maxOff, Math.min(maxOff, ox)); oz = Math.max(-maxOff, Math.min(maxOff, oz));
    path.push([ox, y, oz]);
  }
  const stem = S.shape === 'mushroom' ? S.stemId : log;
  // trunk with taper: thick 3 -> full 3x3 low, plus-shape high; thick 2 -> 2x2
  const trunkTop = S.shape === 'umbrella' ? Math.floor(H * C.fork) : S.shape === 'round' || S.shape === 'giant' || S.shape === 'weeping' || S.shape === 'spiral' ? Math.floor(H * 0.85) : H;
  for (let y = -3; y <= trunkTop; y++) {
    const p = path[Math.max(0, y)], cx = Math.round(p[0]), cz = Math.round(p[2]);
    const t3 = y < H * 0.55;
    if (T.thick === 1) M.put(cx, y, cz, stem, P_LOG);
    else if (T.thick === 2) for (let a = 0; a < 2; a++) for (let b = 0; b < 2; b++) M.put(cx + a, y, cz + b, stem, P_LOG);
    else for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) if (t3 || a === 0 || b === 0) M.put(cx + a, y, cz + b, stem, P_LOG);
  }
  const top = path[H];
  // roots
  if (T.roots === 'buttress') {   // terrain-following fins (also built by buildRoots for pooled trees)
    if (ROOTS) buttress(M, S, r);
  } else if (T.roots === 'stilts') {
    const n = rint(r, 5, 8), sy = rint(r, 3, 5);
    for (let k = 0; k < n; k++) {
      const a = k / n * 6.283 + r() * 0.5, len = rnd(r, 2.5, 4.5);
      for (let i = 0; i <= 12; i++) { const t = i / 12; M.put(Math.cos(a) * len * t, sy * (1 - t * t) - 1.5 * t, Math.sin(a) * len * t, log, P_LOG); }
    }
  }
  if (ROOTS) rootSystem(M, S, r, path[0]);
  const sh = S.shape;
  const tips = [];
  const branch = (p, d, len, depth) => {
    const e = [p[0] + d[0] * len, p[1] + d[1] * len, p[2] + d[2] * len];
    line(M, p, e, log, depth >= 2 && T.thick > 1 && B.thickLimbs ? 2 : 1);
    if (depth <= 0) { tips.push(e); return; }
    if (B.tipLeaves) tips.push(e);
    const k = B.fork;
    for (let i = 0; i < k; i++) {
      let nd = rotate(d, B.spread * (0.6 + r() * 0.6), r);
      nd = norm([nd[0], nd[1] - B.droop, nd[2]]);
      branch(e, nd, len * B.lenScale * (0.8 + r() * 0.4), depth - 1);
    }
  };
  const radial = (p, a, el) => norm([Math.cos(a) * Math.sin(el), Math.cos(el), Math.sin(a) * Math.sin(el)]);

  if (sh === 'round' || sh === 'giant' || sh === 'weeping' || sh === 'spiral' || sh === 'dead') {
    const n = B.count, ga = 2.39996;
    for (let i = 0; i < n; i++) {
      const t = n === 1 ? 1 : i / (n - 1), y = Math.round(H * (B.start + (0.86 - B.start) * t));
      const p = path[Math.min(H, y)], a = az + i * ga + (sh === 'spiral' ? y * 0.5 : 0);
      const el = B.angle * (1.15 - t * 0.35);
      branch([p[0] + (T.thick > 1 ? (T.thick - 1) / 2 : 0), y, p[2] + (T.thick > 1 ? (T.thick - 1) / 2 : 0)], radial(p, a, el), B.len * (1.1 - t * 0.4) * (0.7 + r() * 0.6), B.depth);
    }
    if (sh !== 'dead') {
      line(M, path[Math.floor(H * 0.85)], top, log, T.thick > 2 ? 2 : 1);
      tips.push([top[0], top[1] + 0.5, top[2]]);
      for (const t of tips) cblob(M, r, t, C.rx * rnd(r, 0.75, 1.2), C.ry * rnd(r, 0.8, 1.15), C.rx * rnd(r, 0.75, 1.2), C.density, leafAt, tips.length > 3);
    } else for (const t of tips) if (r() < 0.25) M.put(t[0], t[1] + 1, t[2], S.mossId, P_DECO);
    if (sh === 'weeping') {
      const list = [...M.m.entries()];
      for (const [k, v] of list) {
        if ((v & 7) !== P_LEAF) continue;
        const y = (k >> 10) - 24, x = ((k >> 5) & 31) - 16, z = (k & 31) - 16;
        if (M.has(x, y - 1, z) || Math.hypot(x - top[0], z - top[2]) < C.rx * 0.7 || r() > C.hang) continue;
        const L = rint(r, 2, C.hangLen);
        for (let s = 1; s <= L && y - s > 1; s++) M.put(x, y - s, z, v >> 3, P_LEAF);
      }
    }
  } else if (sh === 'conical') {
    const y0 = Math.max(1, Math.floor(H * B.start)), R = C.rx;
    for (let y = y0; y <= H + 1; y++) {
      const t = (y - y0) / (H + 1 - y0), p = path[Math.min(H, y)];
      let rad = R * Math.pow(1 - t, C.pow) + 0.6;
      if (C.tiers && (y - y0) % 2 === 1) rad *= 0.55;
      const rr = Math.ceil(rad);
      for (let z = -rr; z <= rr; z++) for (let x = -rr; x <= rr; x++) {
        const d = Math.hypot(x, z);
        if (d > rad) continue;
        if (d > rad - 1 && r() > C.density) continue;
        M.put(p[0] + x, y, p[2] + z, leafAt(y), P_LEAF);
        if (C.droop && d > rad - 1.2 && d > 1.5 && r() < C.droop) M.put(p[0] + x, y - 1, p[2] + z, leafAt(y), P_LEAF);
      }
      if (rad > 2.5 && (y - y0) % 3 === 0) for (let k = 0; k < 4; k++) { const a = az + k * 1.57; line(M, p, [p[0] + Math.cos(a) * (rad - 1), y, p[2] + Math.sin(a) * (rad - 1)], log); }
    }
    M.put(top[0], H + 2, top[2], leafAt(H), P_LEAF);
    if (C.spike) M.put(top[0], H + 3, top[2], leafAt(H), P_LEAF);
  } else if (sh === 'columnar') {
    // spindle / flame crown: radius follows sin(pi t)^0.8 with a slight bulge low, ragged edge
    const y0 = Math.max(1, Math.floor(H * B.start)), y1 = H + 2, bulge = 0.3 + r() * 0.3;
    for (let y = y0; y <= y1; y++) {
      const t = (y - y0) / (y1 - y0), p = path[Math.min(H, y)];
      const rad = C.rx * Math.pow(Math.sin(Math.PI * Math.min(1, t * (1 - bulge * 0.3) + 0.04)), 0.8) + 0.35;
      const rr = Math.ceil(rad);
      for (let z = -rr; z <= rr; z++) for (let x = -rr; x <= rr; x++) {
        const d = Math.hypot(x, z);
        if (d > rad || (d > rad - 1 && r() > C.density)) continue;
        M.put(p[0] + x, y, p[2] + z, leafAt(y), P_LEAF);
      }
    }
  } else if (sh === 'layered') {
    const n = C.tiers, y0 = Math.floor(H * B.start);
    for (let i = 0; i < n; i++) {
      const t = n === 1 ? 1 : i / (n - 1), y = Math.round(y0 + (H - y0) * t), p = path[Math.min(H, y)];
      const rad = C.rx * (1 - t * 0.55) + 0.5;
      for (let k = 0; k < 5; k++) { const a = az + k * 1.256 + i; line(M, p, [p[0] + Math.cos(a) * rad * 0.8, y + 0.5, p[2] + Math.sin(a) * rad * 0.8], log); }
      blob(M, r, [p[0], y + 1, p[2]], rad, C.ry, rad, C.density, leafAt);
    }
    blob(M, r, [top[0], H + 1, top[2]], 1.6, 1.6, 1.6, 1, leafAt);
  } else if (sh === 'umbrella' || sh === 'bottle') {
    const fy = trunkTop, fp = path[fy], n = B.count;
    for (let i = 0; i < n; i++) {
      const a = az + i * 6.283 / n + r() * 0.5, el = B.angle * rnd(r, 0.8, 1.2);
      const d = radial(fp, a, el), len = sh === 'bottle' ? B.len : (H - fy) / Math.max(0.3, Math.cos(el));
      const s = [fp[0] + (T.thick - 1) / 2, fy, fp[2] + (T.thick - 1) / 2];
      const e = [s[0] + d[0] * len, s[1] + d[1] * len, s[2] + d[2] * len];
      line(M, s, e, log, sh === 'bottle' && T.thick > 1 ? 2 : 1);
      tips.push(e);
      if (B.depth > 0) { const d2 = rotate(d, 0.6, r); const e2 = [e[0] + d2[0] * len * 0.4, e[1] + d2[1] * len * 0.4, e[2] + d2[2] * len * 0.4]; line(M, e, e2, log); tips.push(e2); }
    }
    for (const t of tips) cblob(M, r, [t[0], t[1] + 0.6, t[2]], C.rx * rnd(r, 0.75, 1.2), C.ry, C.rx * rnd(r, 0.75, 1.2), C.density, leafAt, false);
  } else if (sh === 'palm') {
    const nf = B.count, L = C.rx;
    M.put(top[0], H + 1, top[2], leafAt(H), P_LEAF);
    for (let f = 0; f < nf; f++) {
      const a = az + f * 6.283 / nf + r() * 0.3, ca = Math.cos(a), sa = Math.sin(a), len = L * rnd(r, 0.8, 1.1);
      for (let s = 1; s <= len; s++) {
        const y = H + 1 + Math.round(1.6 * Math.sin(s / len * 2.2) - B.droop * (s / len) ** 2.2 * len);
        M.put(top[0] + ca * s, y, top[2] + sa * s, leafAt(y), P_LEAF);
        if (s > 1 && s < len - 0.5) { M.put(top[0] + ca * s - sa, y - (r() < 0.5 ? 1 : 0), top[2] + sa * s + ca, leafAt(y), P_LEAF); M.put(top[0] + ca * s + sa, y - (r() < 0.5 ? 1 : 0), top[2] + sa * s - ca, leafAt(y), P_LEAF); }
      }
    }
    if (S.fruitId && r() < 0.8) for (let k = 0; k < 3; k++) M.put(top[0] + (k - 1), H - 1, top[2] + ((k * 5) % 3 - 1), S.fruitId, P_DECO);
  } else if (sh === 'mushroom') {
    const R = C.rx, ch = C.ry, cy = H + 1, cap = S.capId;
    for (let y = 0; y <= ch; y++) {
      const rr = C.flat ? (y === 0 ? R : y === 1 ? R - 1 : R * 0.5) : R * Math.sqrt(Math.max(0, 1 - (y / (ch + 0.6)) ** 2));
      const ir = rr - 1.2;
      for (let z = -Math.ceil(rr); z <= rr; z++) for (let x = -Math.ceil(rr); x <= rr; x++) {
        const d = Math.hypot(x, z);
        if (d > rr) continue;
        if (y < ch && d < ir && !C.flat) continue;   // hollow dome
        M.put(top[0] + x, cy + y, top[2] + z, cap, P_LOG);
      }
    }
    if (!C.flat) for (let a = 0; a < 6.28; a += 0.4) M.put(top[0] + Math.cos(a) * R, cy - 1, top[2] + Math.sin(a) * R, cap, P_LOG);  // rim
  } else if (sh === 'shrub') {
    blob(M, r, [0, Math.max(1, H), 0], C.rx, C.ry, C.rx, C.density, leafAt);
  }

  // decorations
  const D = S.deco;
  if (D.vines || D.fruit || D.fungi || D.moss) {
    const list = [...M.m.entries()];
    for (const [k, v] of list) {
      const y = (k >> 10) - 24, x = ((k >> 5) & 31) - 16, z = (k & 31) - 16, p = v & 7;
      if (p === P_LEAF && !M.has(x, y - 1, z)) {
        if (D.vines && r() < D.vines) { const L = rint(r, 1, D.vineLen); for (let s = 1; s <= L && y - s > 0; s++) { if (M.has(x, y - s, z)) break; M.put(x, y - s, z, S.vineId, P_DECO); } }
        else if (D.fruit && r() < D.fruit && y > 3) M.put(x, y - 1, z, S.fruitId, P_DECO);
      } else if (p === P_LOG && (v >> 3) === log) {
        if (D.moss && y > 1 && !M.has(x, y + 1, z) && r() < D.moss) M.put(x, y + 1, z, S.mossId, P_DECO);
        if (D.fungi && y > 0 && y < H * 0.6 && r() < D.fungi) {
          const s = rint(r, 0, 3), nx = x + [1, -1, 0, 0][s], nz = z + [0, 0, 1, -1][s];
          if (!M.has(nx, y, nz)) M.put(nx, y, nz, S.fungusId, P_DECO);
        }
      }
    }
  }
  return { m: M.m, height: H, top };
}

// a sapling-age tree: 1-2 logs and a small tuft of its leaves
function sprout(S, r) {
  const M = new Model(), h = 1 + (r() < 0.5 ? 1 : 0), L = S.leaves[0];
  if (!L) { for (let y = 0; y < h; y++) M.put(0, y, 0, S.log, P_LOG); return { m: M.m, height: h, top: [0, h, 0] }; }
  for (let y = 0; y < h; y++) M.put(0, y, 0, S.log, P_LOG);
  M.put(0, h, 0, L, P_LEAF);
  for (const [x, z] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (r() < 0.55) M.put(x, h - (r() < 0.3 ? 1 : 0), z, L, P_LEAF);
  if (r() < 0.5) M.put(0, h + 1, 0, L, P_LEAF);
  return { m: M.m, height: h, top: [0, h, 0] };
}

// Ground features: fallen log, stump, boulder. o = { log, moss, mush: [ids], stone: [ids], len }
export function featureModel(kind, o, r) {
  const M = new Model();
  if (kind === 'fallen') {
    const len = o.len, alongX = r() < 0.5, s0 = -Math.floor(len / 2);
    for (let i = 0; i < len; i++) {
      const x = alongX ? s0 + i : 0, z = alongX ? 0 : s0 + i;
      M.put(x, 0, z, o.log, P_LEAF);          // non-forced: rests on the ground, never cuts terrain/trunks
      const q = r();
      if (q < 0.4) M.put(x, 1, z, o.moss, P_DECO);
      else if (q < 0.55 && o.mush.length) M.put(x, 1, z, o.mush[(r() * o.mush.length) | 0], P_DECO);
    }
  } else if (kind === 'stump') {
    const h = r() < 0.6 ? 1 : 2;
    for (let y = -1; y < h; y++) M.put(0, y, 0, o.log, P_LOG);
    M.put(0, h, 0, r() < 0.6 ? o.moss : (o.mush[0] || o.moss), P_DECO);
    for (const [x, z] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (r() < 0.3 && o.mush.length) M.put(x, 0, z, o.mush[(r() * o.mush.length) | 0], P_DECO);
  } else if (kind === 'rock') {
    const rx = 0.9 + r() * 1.4, ry = 0.7 + r() * 0.9, rz = 0.9 + r() * 1.4;
    for (let y = -1; y <= Math.ceil(ry); y++) for (let z = -2; z <= 2; z++) for (let x = -2; x <= 2; x++) {
      const d = (x / rx) ** 2 + ((y + 0.3) / ry) ** 2 + (z / rz) ** 2;
      if (d > 1 + (r() - 0.5) * 0.3) continue;
      M.put(x, y, z, o.stone[Math.floor(r() * o.stone.length)], P_LOG);
      if (y >= 0 && o.moss && r() < 0.25) M.put(x, y + 1, z, o.moss, P_DECO);
    }
  }
  return { m: M.m };
}

// compile a model into per-column lists for fast column-wise writing
export function compileModel(model) {
  const cols = new Map();
  for (const [k, v] of model.m) {
    const y = (k >> 10) - 24, ck = k & 1023;
    let c = cols.get(ck);
    if (!c) cols.set(ck, c = []);
    c.push(y, v >> 3, (v & 7) >= P_LOG ? 1 : 0);
  }
  for (const [ck, c] of cols) cols.set(ck, Int32Array.from(c));
  return cols;   // key ((dx+16)<<5)|(dz+16) -> Int32Array [y, id, force]*
}
export const colKey = (dx, dz) => ((dx + 16) << 5) | (dz + 16);
// flat Int32Array [dx, dy, dz, id, force]* for pooling / re-orienting
export function flatModel(model) {
  const out = new Int32Array(model.m.size * 5); let i = 0;
  for (const [k, v] of model.m) { out[i++] = ((k >> 5) & 31) - 16; out[i++] = (k >> 10) - 24; out[i++] = (k & 31) - 16; out[i++] = v >> 3; out[i++] = (v & 7) >= P_LOG ? 1 : 0; }
  return out;
}
// per-column lists from flat models with an orientation: rot 0..3 quarter turns, mir = mirror z
export function compileFlat(flats, rot, mir) {
  const cols = new Map();
  for (const f of flats) for (let i = 0; i < f.length; i += 5) {
    let x = f[i], z = mir ? -f[i + 2] : f[i + 2];
    const X = rot === 0 ? x : rot === 1 ? -z : rot === 2 ? -x : z, Z = rot === 0 ? z : rot === 1 ? x : rot === 2 ? -z : -x;
    const ck = ((X + 16) << 5) | (Z + 16);
    let c = cols.get(ck); if (!c) cols.set(ck, c = []);
    c.push(f[i + 1], f[i + 3], f[i + 4]);
  }
  for (const [ck, c] of cols) cols.set(ck, Int32Array.from(c));
  return cols;
}
// inverse orientation: world offset -> model frame (for terrain probes in the model's frame)
export function unorient(X, Z, rot, mir) {
  const x = rot === 0 ? X : rot === 1 ? Z : rot === 2 ? -X : -Z, z = rot === 0 ? Z : rot === 1 ? -X : rot === 2 ? -Z : X;
  return [x, mir ? -z : z];
}

// Public: write a whole tree at (x,y,z) through the caller's set(); get() (optional) guards
// non-forced blocks so leaves never replace solid terrain.
export function growTree(set, get, x, y, z, species, rng) {
  const model = buildModel(species, rng);
  for (const [k, v] of model.m) {
    const dy = (k >> 10) - 24, dx = ((k >> 5) & 31) - 16, dz = (k & 31) - 16, id = v >> 3, force = (v & 7) >= P_LOG;
    if (!force && get) { const o = get(x + dx, y + dy, z + dz); if (o > 0 && !(BLOCKS[o] && BLOCKS[o].replaceable)) continue; }
    set(x + dx, y + dy, z + dz, id, force);
  }
  return model;
}
