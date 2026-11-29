// Pure-JS section mesher: worker.js meshRegion (emitCube / emitBox / emitCross) lifted into a
// factory over caller-owned region arrays, so the engine can switch per call between this and
// the wasm mesher (src/core/core.js) and tests can compare the two byte for byte.
// Keep in step with core/src/mesh.rs.

// worker.js tables(): per-id flags the mesher needs besides light.js lightTables
// leaves get 'fancy' rendering: cutout cubes named *leaves* (or def.leaves)
export const isLeaf = (d) => !!d && d.shape === 'cube' && !!d.cutout && (d.leaves === true || /leaves/.test(d.name));
// tile of face f (mesher order +x, -x, +y, -y, +z, -z): orientable variants carry ftiles
const FACE_KEY = ['side', 'side', 'top', 'bottom', 'front', 'side'];
// TILE_MAP (worker only): this thread's tile index -> the main thread's (its atlas and tile info), by name.
// The two threads register texture names in different orders (main adds icons, mods, imported content,
// packs, extruded items), so a tile index from the worker's own table can name another texture on main
// (moss drawn with the apple texture). worker.js setTileMap() builds it from main's TEX.names.
let TILE_MAP = null;
export function setTileMap(m) { TILE_MAP = m; }
const rawTile = (d, f) => d.ftiles ? d.ftiles[f] : d.tiles?.[FACE_KEY[f]] ?? 0;
export const mapTile = (t) => TILE_MAP && t < TILE_MAP.length ? TILE_MAP[t] : t;   // any tile index the worker writes goes through this
export const faceTile = (d, f) => mapTile(rawTile(d, f));
// quarter turns of a tile-local uv, (u, v) -> (1 - v, u) (same arithmetic as core/ rotuv)
export function rotuv(u, v, rot) { for (let k = 0; k < (rot & 3); k++) { const t = u; u = 1 - v; v = t; } return [u, v]; }
export function blockTables(BLOCKS, n = 1024) {
  const OPQ = new Uint8Array(n), SHAPE = new Uint8Array(n), CUT = new Uint8Array(n), TRANS = new Uint8Array(n), LIQ = new Uint8Array(n), LEAF = new Uint8Array(n);
  for (const d of BLOCKS) {
    if (!d) continue;
    OPQ[d.id] = d.opaque && d.shape === 'cube' ? 1 : 0;
    SHAPE[d.id] = { none: 0, cube: 1, cross: 2, boxes: 3, liquid: 4, portal: 5 }[d.shape];
    CUT[d.id] = d.cutout ? 1 : 0; TRANS[d.id] = d.translucent ? 1 : 0; LIQ[d.id] = d.liquid ? 1 : 0; LEAF[d.id] = isLeaf(d) ? 1 : 0;
  }
  return { OPQ, SHAPE, CUT, TRANS, LIQ, LEAF };
}

class Buf {
  constructor() { this.alloc(1 << 14); }
  alloc(n) { this.cap = n; this.pos = new Float32Array(n * 3); this.uv = new Float32Array(n * 2); this.lt = new Uint8Array(n * 4); this.fx = new Uint8Array(n * 2); this.tile = new Uint16Array(n); this.ct = 65535; this.lvAny = false; this.v = 0; }
  grow() {
    const o = this; const n = this.cap * 2;
    const g = (a, m) => { const b = new a.constructor(n * m); b.set(a); return b; };
    this.pos = g(o.pos, 3); this.uv = g(o.uv, 2); this.lt = g(o.lt, 4); this.fx = g(o.fx, 2); this.tile = g(o.tile, 1); this.cap = n;
  }
  vert(x, y, z, u, v, s, r, g, b, sh, an) {
    if (this.v >= this.cap) this.grow();
    const k = this.v++;
    let p = k * 3; this.pos[p] = x; this.pos[p + 1] = y; this.pos[p + 2] = z;
    p = k * 2; this.uv[p] = u; this.uv[p + 1] = v; this.tile[k] = this.ct;
    this.fx[p] = sh * 255 + 0.5; this.fx[p + 1] = an;
    p = k * 4; this.lt[p] = s * 17 + 0.5; this.lt[p + 1] = r * 17 + 0.5; this.lt[p + 2] = g * 17 + 0.5; this.lt[p + 3] = b * 17 + 0.5;
  }
  out() {
    if (!this.v) return null;
    const v = this.v;
    const o = { v, pos: this.pos.slice(0, v * 3), uv: this.uv.slice(0, v * 2), lt: this.lt.slice(0, v * 4), fx: this.fx.slice(0, v * 2) };
    if (this.lvAny) o.tile = this.tile.slice(0, v);   // LV faces: tile id per vertex (65535 = atlas uv)
    return o;
  }
}

// n, r (right), u (up), shade
const FACES0 = [
  { n: [1, 0, 0], r: [0, 0, -1], u: [0, 1, 0], sh: 0.62, tile: 'side' },
  { n: [-1, 0, 0], r: [0, 0, 1], u: [0, 1, 0], sh: 0.62, tile: 'side' },
  { n: [0, 1, 0], r: [1, 0, 0], u: [0, 0, -1], sh: 1.0, tile: 'top' },
  { n: [0, -1, 0], r: [1, 0, 0], u: [0, 0, 1], sh: 0.5, tile: 'bottom' },
  { n: [0, 0, 1], r: [1, 0, 0], u: [0, 1, 0], sh: 0.8, tile: 'front' },
  { n: [0, 0, -1], r: [-1, 0, 0], u: [0, 1, 0], sh: 0.8, tile: 'side' },
];
const SIGNS = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
const AO = [1, 0.78, 0.6, 0.45];
const FULL = [0, 0, 0, 16, 16, 16];
const UVE = 0.0005;

// R = { region: Uint16Array, sky, LR, LG, LB: Uint8Array, RX, RZ, RY }; tb = { BLOCKS, T (light.js lightTables), COLS, ...blockTables }
// returns meshRegion(base, y0) -> { opaque, cutout, trans } | null, base = region index of section voxel (0,0,0)
export function createMesher(R, tb) {
  const { RX, RZ } = R, RA = RX * RZ;
  const { BLOCKS, T, COLS, OPQ, SHAPE, CUT, TRANS, LIQ, LEAF = new Uint8Array(OPQ.length) } = tb;
  const ROWS = tb.ROWS || COLS;   // atlas rows (v), COLS = tiles per row (u)
  const D6 = [1, -1, RA, -RA, RX, -RX];
  const exposed = (i) => { for (let f = 0; f < 6; f++) { const n = region[i + D6[f]]; if (n === 0 || (!OPQ[n] && !LEAF[n])) return true; } return false; };
  const bufs = { opaque: new Buf(), cutout: new Buf(), trans: new Buf() };
  const off = (v) => v[0] + v[2] * RX + v[1] * RA;
  const FACES = FACES0.map(F0 => {
    const F = { ...F0 };
    F.dn = off(F.n);
    F.c = SIGNS.map(([sr, su]) => {
      const o1 = off(F.r) * sr, o2 = off(F.u) * su;
      const p = [0, 1, 2].map(a => 0.5 + 0.5 * (F.n[a] + F.r[a] * sr + F.u[a] * su));
      return { o1, o2, o3: o1 + o2, px: p[0], py: p[1], pz: p[2], fu: sr < 0 ? 0 : 1, fv: su < 0 ? 0 : 1, sr, su };
    });
    return F;
  });
  const cl = new Float32Array(5);
  const q4 = new Float32Array(4 * 5);
  let region, sky, LR, LG, LB;

  function corner(ni, c) {
    const j1 = ni + c.o1, j2 = ni + c.o2;
    const p1 = OPQ[region[j1]], p2 = OPQ[region[j2]];
    const j3 = ni + c.o3, p3 = p1 && p2 ? 1 : OPQ[region[j3]];
    let s = sky[ni], r = LR[ni], g = LG[ni], b = LB[ni], n = 1;
    if (!p1) { s += sky[j1]; r += LR[j1]; g += LG[j1]; b += LB[j1]; n++; }
    if (!p2) { s += sky[j2]; r += LR[j2]; g += LG[j2]; b += LB[j2]; n++; }
    if (!p3) { s += sky[j3]; r += LR[j3]; g += LG[j3]; b += LB[j3]; n++; }
    cl[0] = s / n; cl[1] = r / n; cl[2] = g / n; cl[3] = b / n;
    cl[4] = AO[p1 && p2 ? 3 : p1 + p2 + p3];
  }

  function emitCube(buf, x, y, z, ri, d, id, anim) {
    const er = T.ER[id], eg = T.EG[id], eb = T.EB[id];
    for (let f = 0; f < 6; f++) {
      const F = FACES[f], ni = ri + F.dn, nb = region[ni];
      if (OPQ[nb]) continue;
      // fancy leaves: leaf-leaf faces are drawn when either cell touches open air
      if (nb === id && (!LEAF[id] || (f & 1) || !(exposed(ri) || exposed(ni)))) continue;   // one double-sided quad per leaf pair
      const tile = faceTile(d, f), tc = tile % COLS, tr = Math.floor(tile / COLS), rot = (f === 2 || f === 3) ? d.frot || 0 : d.frotSide?.[f] || 0;
      if (R.lv && buf !== bufs.trans) {
        // volume-lit face, the worker's LV encoding (worker.js emitCube): tile-local uv, tile id, shade 0; light and
        // AO come from the section's light volume, so an instant edit looks exactly like the worker's mesh
        buf.ct = tile; buf.lvAny = true;
        for (let k = 0; k < 4; k++) { const C = F.c[k], [fu, fv] = rot ? rotuv(C.fu, C.fv, rot) : [C.fu, C.fv]; buf.vert(x + C.px, y + C.py, z + C.pz, fu, fv, 0, 0, 0, 0, 0, anim); }
        buf.ct = 65535;
        continue;
      }
      for (let k = 0; k < 4; k++) {
        corner(ni, F.c[k]);
        const o = k * 5; q4[o] = cl[0]; q4[o + 1] = cl[1]; q4[o + 2] = cl[2]; q4[o + 3] = cl[3]; q4[o + 4] = cl[4];
      }
      const flip = q4[4] + q4[14] < q4[9] + q4[19];
      if (R.flv && buf !== bufs.trans) {
        // far detail (src/lod/farmesh.js): the LV encoding (tile id, tile-local uv: the chunk shader's per-block
        // variants, turns and tints, greedy-mergeable) with this vertex light and shade x AO (non-zero: no volume)
        buf.ct = tile; buf.lvAny = true;
        for (let kk = 0; kk < 4; kk++) {
          const k = flip ? (kk + 1) & 3 : kk, C = F.c[k], o = k * 5;
          const [fu, fv] = rot ? rotuv(C.fu, C.fv, rot) : [C.fu, C.fv];
          buf.vert(x + C.px, y + C.py, z + C.pz, fu, fv, q4[o], q4[o + 1] > er ? q4[o + 1] : er, q4[o + 2] > eg ? q4[o + 2] : eg, q4[o + 3] > eb ? q4[o + 3] : eb, F.sh * q4[o + 4], anim);
        }
        buf.ct = 65535;
        continue;
      }
      for (let kk = 0; kk < 4; kk++) {
        const k = flip ? (kk + 1) & 3 : kk, C = F.c[k], o = k * 5;
        const [fu, fv] = rot ? rotuv(C.fu, C.fv, rot) : [C.fu, C.fv];
        buf.vert(x + C.px, y + C.py, z + C.pz,
          (tc + UVE + fu * (1 - 2 * UVE)) / COLS, 1 - (tr + 1 - UVE - fv * (1 - 2 * UVE)) / ROWS,
          q4[o], q4[o + 1] > er ? q4[o + 1] : er, q4[o + 2] > eg ? q4[o + 2] : eg, q4[o + 3] > eb ? q4[o + 3] : eb, F.sh * q4[o + 4], anim);
      }
    }
  }

  function emitBox(buf, x, y, z, ri, box, d, id, anim, liquidTop) {
    const lo = [box[0] / 16, box[1] / 16, box[2] / 16], hi = [box[3] / 16, box[4] / 16, box[5] / 16];
    if (liquidTop !== undefined) hi[1] = liquidTop;
    const ctr = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2];
    const half = [(hi[0] - lo[0]) / 2, (hi[1] - lo[1]) / 2, (hi[2] - lo[2]) / 2];
    const isCube = SHAPE[id] === 1 || SHAPE[id] === 4 || SHAPE[id] === 5;
    const er = T.ER[id], eg = T.EG[id], eb = T.EB[id];
    for (let f = 0; f < 6; f++) {
      const F = FACES[f], n = F.n;
      const axis = n[0] ? 0 : n[1] ? 1 : 2, dir = n[axis];
      const onEdge = dir > 0 ? hi[axis] >= 1 : lo[axis] <= 0;
      const ni = ri + F.dn, nb = region[ni];
      if (onEdge || (liquidTop !== undefined && f === 2)) {
        if (OPQ[nb] && onEdge) continue;
        if (nb === id && (isCube || LIQ[id])) continue;
        if (LIQ[id] && f === 2 && liquidTop !== undefined && LIQ[nb]) continue;
      }
      const tile = faceTile(d, f), rot = (f === 2 || f === 3) ? d.frot || 0 : d.frotSide?.[f] || 0;
      const tc = tile % COLS, tr = Math.floor(tile / COLS);
      const ra = F.r[0] ? 0 : F.r[1] ? 1 : 2, ua = F.u[0] ? 0 : F.u[1] ? 1 : 2;
      const rs = F.r[ra], us = F.u[ua];
      const fu0 = rs > 0 ? lo[ra] : 1 - hi[ra], fu1 = rs > 0 ? hi[ra] : 1 - lo[ra];
      const fv0 = us > 0 ? lo[ua] : 1 - hi[ua], fv1 = us > 0 ? hi[ua] : 1 - lo[ua];
      const smooth = onEdge && isCube;
      const li = T.FILT[nb] < 15 ? ni : ri;
      for (let k = 0; k < 4; k++) {
        const [sr, su] = SIGNS[k];
        const px = ctr[0] + (n[0] + F.r[0] * sr + F.u[0] * su) * half[0];
        const py = ctr[1] + (n[1] + F.r[1] * sr + F.u[1] * su) * half[1];
        const pz = ctr[2] + (n[2] + F.r[2] * sr + F.u[2] * su) * half[2];
        let s, r, g, b, ao = 1;
        if (smooth) { corner(ni, F.c[k]); s = cl[0]; r = cl[1]; g = cl[2]; b = cl[3]; ao = cl[4]; }
        else { s = sky[li]; r = LR[li]; g = LG[li]; b = LB[li]; }
        let fu = sr < 0 ? fu0 : fu1, fv = su < 0 ? fv0 : fv1;
        if (rot) [fu, fv] = rotuv(fu, fv, rot);
        buf.vert(x + px, y + py, z + pz, (tc + UVE + fu * (1 - 2 * UVE)) / COLS, 1 - (tr + 1 - UVE - fv * (1 - 2 * UVE)) / ROWS,
          s, Math.max(r, er), Math.max(g, eg), Math.max(b, eb), F.sh * ao, anim);
      }
    }
  }

  function emitCross(buf, x, y, z, ri, d, id, anim) {
    const tile = mapTile(d.tiles.side), tc = tile % COLS, tr = Math.floor(tile / COLS);
    const s = sky[ri], r = Math.max(LR[ri], T.ER[id]), g = Math.max(LG[ri], T.EG[id]), b = Math.max(LB[ri], T.EB[id]);
    const u0 = tc / COLS, u1 = (tc + 1) / COLS, v0 = 1 - (tr + 1) / ROWS, v1 = 1 - tr / ROWS;
    const q = (ax, az, bx, bz) => {
      buf.vert(x + ax, y, z + az, u0, v0, s, r, g, b, 0.9, 0);
      buf.vert(x + bx, y, z + bz, u1, v0, s, r, g, b, 0.9, 0);
      buf.vert(x + bx, y + 1, z + bz, u1, v1, s, r, g, b, 0.9, anim);
      buf.vert(x + ax, y + 1, z + az, u0, v1, s, r, g, b, 0.9, anim);
    };
    q(0.15, 0.15, 0.85, 0.85); q(0.15, 0.85, 0.85, 0.15);
  }

  return function meshRegion(base, y0 = 0) {
    region = R.region; sky = R.sky; LR = R.LR; LG = R.LG; LB = R.LB;
    const op = bufs.opaque, cu = bufs.cutout, tr = bufs.trans;
    op.v = cu.v = tr.v = 0; op.lvAny = cu.lvAny = tr.lvAny = false;
    for (let y = 0; y < 16; y++) for (let z = 0; z < 16; z++) {
      let ri = base + z * RX + y * RA;
      for (let x = 0; x < 16; x++, ri++) {
        const id = region[ri];
        if (!id) continue;
        const sh = SHAPE[id];
        if (sh === 0) continue;
        const d = BLOCKS[id] || BLOCKS[1];
        const wy = y0 + y;
        if (sh === 1) emitCube(TRANS[id] ? tr : CUT[id] ? cu : op, x, wy, z, ri, d, id, d.anim || (T.EMIT[id] >= 12 ? 6 : T.EMIT[id] > 0 ? 7 : 0));
        else if (sh === 2) emitCross(cu, x, wy, z, ri, d, id, d.anim);
        else if (sh === 3) { const an = d.anim || (T.EMIT[id] >= 12 ? 6 : T.EMIT[id] > 0 ? 7 : 0), si = R.shape ? R.shape[ri] : 0, bx = si && tb.SHAPES ? tb.SHAPES[si] : d.boxes; for (const b of bx) emitBox(TRANS[id] ? tr : CUT[id] || !d.opaque ? cu : op, x, wy, z, ri, b, d, id, an); }   // R.shape: src/shapes.js index per cell
        else if (sh === 4) emitBox(TRANS[id] ? tr : op, x, wy, z, ri, FULL, d, id, d.anim, LIQ[region[ri + RA]] ? 1 : 0.875);
        else if (sh === 5) emitBox(tr, x, wy, z, ri, FULL, d, id, d.anim);
      }
    }
    const o = op.out(), c = cu.out(), t = tr.out();
    return o || c || t ? { opaque: o, cutout: c, trans: t } : null;
  };
}
