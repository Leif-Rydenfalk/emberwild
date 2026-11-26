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
function blob(M, r, c, rx, ry, rz, dens, leaf) {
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
export function buildModel(S, r) {
  const M = new Model();
  const T = S.trunk, B = S.branch, C = S.crown;
  const log = S.log, leafIds = S.leaves;
  const H = rint(r, T.h[0], T.h[1]);
  const ly0 = Math.floor(H * 0.4), lspan = Math.max(1, H * 0.7 + 3);
  // several leaf ids (colour-shifting canopy): pick by height band
  const L0 = leafIds[0], leafAt = leafIds.length === 1 ? (() => L0) : (y => leafIds[Math.min(leafIds.length - 1, Math.max(0, Math.floor((y - ly0) / lspan * leafIds.length)))]);
  const az = r() * 6.283, lx = Math.cos(az), lz = Math.sin(az);
  const path = [];
  const maxOff = EXTENT - 2 - T.thick;
  for (let y = 0; y <= H; y++) {
    const t = y / H;
    let ox = lx * T.lean * H * Math.pow(t, T.curve), oz = lz * T.lean * H * Math.pow(t, T.curve);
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
  if (T.roots === 'buttress' || T.roots === 'flare') {
    const n = T.roots === 'flare' ? rint(r, 2, 4) : rint(r, 4, 6), rh = T.roots === 'flare' ? 1 : rint(r, 3, 6);
    const off = T.thick === 2 ? 0.5 : 0;
    for (let k = 0; k < n; k++) {
      const a = k / n * 6.283 + r() * 0.6, len = T.roots === 'flare' ? 1 + T.thick * 0.5 : rint(r, 3, 4 + T.thick);
      const ex = T.thick / 2 + 0.2;
      for (let s = 0; s <= len; s++) {
        const hh = Math.round((1 - s / len) ** 1.4 * rh);
        const x = off + Math.cos(a) * (ex + s), z = off + Math.sin(a) * (ex + s);
        for (let y = -2; y <= hh; y++) M.put(x, y, z, log, P_LOG);
      }
    }
  } else if (T.roots === 'stilts') {
    const n = rint(r, 5, 8), sy = rint(r, 3, 5);
    for (let k = 0; k < n; k++) {
      const a = k / n * 6.283 + r() * 0.5, len = rnd(r, 2.5, 4.5);
      for (let i = 0; i <= 12; i++) { const t = i / 12; M.put(Math.cos(a) * len * t, sy * (1 - t * t) - 1.5 * t, Math.sin(a) * len * t, log, P_LOG); }
    }
  }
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
      branch([p[0] + (T.thick > 1 ? (T.thick - 1) / 2 : 0), y, p[2] + (T.thick > 1 ? (T.thick - 1) / 2 : 0)], radial(p, a, el), B.len * (1.1 - t * 0.4), B.depth);
    }
    if (sh !== 'dead') {
      line(M, path[Math.floor(H * 0.85)], top, log, T.thick > 2 ? 2 : 1);
      tips.push([top[0], top[1] + 0.5, top[2]]);
      for (const t of tips) blob(M, r, t, C.rx * rnd(r, 0.8, 1.15), C.ry * rnd(r, 0.8, 1.1), C.rx * rnd(r, 0.8, 1.15), C.density, leafAt);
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
    for (const t of tips) blob(M, r, [t[0], t[1] + 0.6, t[2]], C.rx * rnd(r, 0.8, 1.15), C.ry, C.rx * rnd(r, 0.8, 1.15), C.density, leafAt);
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
