// Chunk worker: generates columns into sparse section storage (chunkstore.js), lights and meshes
// them one 16^3 section at a time and sends the main thread one merged mesh per column.
//   - all-air sections and sections buried in opaque/uniform neighbours are never meshed;
//   - light (sky + RGB block light, light.js) is computed over the section plus a margin wide
//     enough for light to cross section and column borders, so seams match exactly;
//   - every section mesh is cached, so an edit re-meshes only the sections it can reach and a
//     section whose light did not change keeps its mesh.
// The main thread owns edits and sends them here.
import * as W from './worldgen.js';
import { BLOCKS, BY_NAME, registerBlock } from './blocks.js';
import { COLS } from './textures.js';
import { Column, SV } from './chunkstore.js';
import { lightTables, columnBeam, beamColumnXZ, skyLight, blockLight } from './light.js';

const CW = W.CW ?? 16;
const WORLD_H = W.WORLD_H ?? W.CH;
const NS = WORLD_H >> 4;
const MAX_COLS = 700;                 // LRU cap of columns kept per worker (meshes + data)

let gen = null;
const chunks = [new Map(), new Map(), new Map()];
const edits = [new Map(), new Map(), new Map()];   // key -> Map(voxelIndex -> id), player edits only
const key = (cx, cz) => cx + ',' + cz;
let OPQ, SHAPE, CUT, TRANS, LIQ, T;
let BEDROCK = 6;
let useClock = 0;

function tables() {
  const n = 1024;
  OPQ = new Uint8Array(n); SHAPE = new Uint8Array(n);
  CUT = new Uint8Array(n); TRANS = new Uint8Array(n); LIQ = new Uint8Array(n);
  for (const d of BLOCKS) {
    if (!d) continue;
    OPQ[d.id] = d.opaque && d.shape === 'cube' ? 1 : 0;
    SHAPE[d.id] = { none: 0, cube: 1, cross: 2, boxes: 3, liquid: 4, portal: 5 }[d.shape];
    CUT[d.id] = d.cutout ? 1 : 0; TRANS[d.id] = d.translucent ? 1 : 0; LIQ[d.id] = d.liquid ? 1 : 0;
  }
  T = lightTables(BLOCKS, n);
  BEDROCK = BY_NAME.bedrock ?? 6;
}

function genColumn(dim, cx, cz) {
  const f = gen.generateColumn || gen.generate;
  return f.call(gen, dim, cx, cz);
}
const timing = { genMs: 0, gens: 0 };
function getEntry(dim, cx, cz) {
  const m = chunks[dim], k = key(cx, cz);
  let e = m.get(k);
  if (!e) {
    const t0 = performance.now();
    const col = Column.fromFlat(genColumn(dim, cx, cz), NS);
    const ed = edits[dim].get(k);
    if (ed) for (const [i, id] of ed) col.setI(i, id);
    e = { cx, cz, col, beam: columnBeam(col, T.FILT, dim !== 1), sm: new Array(NS), lh: new Uint32Array(NS), full: false, used: 0 };
    m.set(k, e);
    timing.genMs += performance.now() - t0; timing.gens++;
    if (m.size > MAX_COLS) evict(m);
  }
  e.used = ++useClock;
  return e;
}
function evict(m) {
  const all = [...m.values()].sort((a, b) => a.used - b.used);
  for (const e of all.slice(0, all.length - Math.floor(MAX_COLS * 0.85))) { m.delete(key(e.cx, e.cz)); dropDecoded(e.col); }
}

// ---------- decoded-section cache (sections are re-read by neighbouring regions) ----------
const decoded = new Map();
function decodedOf(sec) {
  let a = decoded.get(sec);
  if (!a) {
    a = new Uint16Array(SV); sec.decode(a, 0);
    decoded.set(sec, a);
    if (decoded.size > 600) { const it = decoded.keys(); for (let k = 0; k < 150; k++) decoded.delete(it.next().value); }
  }
  return a;
}
function dropDecoded(col) { for (const s of col.secs) decoded.delete(s); }

// ---------- region: one section plus margins ----------
const M = 14, RX = 16 + 2 * M, RZ = RX, RY = 48, RA = RX * RZ, RN = RA * RY;
const region = new Uint16Array(RN);
const sky = new Uint8Array(RN), LR = new Uint8Array(RN), LG = new Uint8Array(RN), LB = new Uint8Array(RN);
const queue = new Int32Array(RN * 3), seeds = new Int32Array(RN);
const top = new Uint8Array(RA);
const BASE = M + M * RX + 16 * RA;          // region index of section voxel (0,0,0)

function hasEmitter(sec) {
  if (sec.d === null) return T.EMIT[sec.id] > 0;
  for (const id of sec.ids()) if (T.EMIT[id]) return true;
  return false;
}

// copy one section (or a uniform id) into region layers [ry0, ry0+16), column x range [x0,x1) -> rx0
function putSection(uni, flat, x0, x1, z0, z1, rx0, rz0, ry0) {
  const w = x1 - x0;
  for (let y = 0; y < 16; y++) for (let z = z0; z < z1; z++) {
    const dst = rx0 + (rz0 + z - z0) * RX + (ry0 + y) * RA;
    if (uni >= 0) { for (let x = 0; x < w; x++) region[dst + x] = uni; }
    else { const src = (z << 4) + (y << 8) + x0; for (let x = 0; x < w; x++) region[dst + x] = flat[src + x]; }
  }
}
let regionAt = '', editSeq = 0;
function fillRegion(dim, cx, cz, sy) {
  let emit = false;
  const hasSky = dim !== 1;
  // meshing a column bottom-up: the region for sy overlaps the one for sy-1 by two sections, so
  // shift it down one section and fill only the new top one
  const shift = regionAt === dim + ',' + cx + ',' + cz + ',' + (sy - 1) + ',' + editSeq;
  if (shift) region.copyWithin(0, 16 * RA);
  regionAt = dim + ',' + cx + ',' + cz + ',' + sy + ',' + editSeq;
  for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
    const e = getEntry(dim, cx + dx, cz + dz);
    const x0 = dx < 0 ? 16 - M : 0, x1 = dx > 0 ? M : 16, rx0 = dx < 0 ? 0 : dx === 0 ? M : M + 16;
    const z0 = dz < 0 ? 16 - M : 0, z1 = dz > 0 ? M : 16, rz0 = dz < 0 ? 0 : dz === 0 ? M : M + 16;
    for (let k = 0; k < 3; k++) {
      const s = sy - 1 + k;
      let uni = -1, flat = null;
      if (s < 0) uni = BEDROCK;
      else if (s >= NS) uni = 0;
      else {
        const sec = e.col.secs[s];
        if (!emit && hasEmitter(sec)) emit = true;
        if (shift && k < 2) continue;
        if (sec.d === null) uni = sec.id; else flat = decodedOf(sec);
      }
      if (shift && k < 2) continue;
      putSection(uni, flat, x0, x1, z0, z1, rx0, rz0, k * 16);
    }
    // sky entering the region's top row
    const ts = sy + 2;
    for (let z = z0; z < z1; z++) for (let x = x0; x < x1; x++) {
      top[rx0 + x - x0 + (rz0 + z - z0) * RX] = !hasSky ? 0 : ts >= NS ? 15 : e.beam[ts * 256 + x + (z << 4)];
    }
  }
  return emit;
}

function computeLight(dim, emit) {
  if (dim !== 1) skyLight(sky, region, top, T, queue, RX, RZ, RY);
  else sky.fill(0);
  if (emit) blockLight(LR, LG, LB, region, T, queue, seeds, RX, RZ, RY);
  else { LR.fill(0); LG.fill(0); LB.fill(0); }
}

// light over the section and its 1-block shell (what the mesh samples)
function lightHash() {
  let h = 2166136261;
  for (let y = 15; y < 33; y++) for (let z = M - 1; z < M + 17; z++) {
    let i = M - 1 + z * RX + y * RA;
    for (let x = 0; x < 18; x++, i++) h = Math.imul(h ^ (sky[i] | (LR[i] << 4) | (LG[i] << 8) | (LB[i] << 12)), 16777619);
  }
  return h >>> 0;
}

// ---------- mesher ----------
class Buf {
  constructor() { this.alloc(1 << 14); }
  alloc(n) { this.cap = n; this.pos = new Float32Array(n * 3); this.uv = new Float32Array(n * 2); this.lt = new Uint8Array(n * 4); this.fx = new Uint8Array(n * 2); this.v = 0; }
  grow() {
    const o = this; const n = this.cap * 2;
    const g = (a, m) => { const b = new a.constructor(n * m); b.set(a); return b; };
    this.pos = g(o.pos, 3); this.uv = g(o.uv, 2); this.lt = g(o.lt, 4); this.fx = g(o.fx, 2); this.cap = n;
  }
  vert(x, y, z, u, v, s, r, g, b, sh, an) {
    if (this.v >= this.cap) this.grow();
    const k = this.v++;
    let p = k * 3; this.pos[p] = x; this.pos[p + 1] = y; this.pos[p + 2] = z;
    p = k * 2; this.uv[p] = u; this.uv[p + 1] = v;
    this.fx[p] = sh * 255 + 0.5; this.fx[p + 1] = an;
    p = k * 4; this.lt[p] = s * 17 + 0.5; this.lt[p + 1] = r * 17 + 0.5; this.lt[p + 2] = g * 17 + 0.5; this.lt[p + 3] = b * 17 + 0.5;
  }
  out() {
    if (!this.v) return null;
    const v = this.v;
    return { v, pos: this.pos.slice(0, v * 3), uv: this.uv.slice(0, v * 2), lt: this.lt.slice(0, v * 4), fx: this.fx.slice(0, v * 2) };
  }
}
const bufs = { opaque: new Buf(), cutout: new Buf(), trans: new Buf() };

// n, r (right), u (up), shade
const FACES = [
  { n: [1, 0, 0], r: [0, 0, -1], u: [0, 1, 0], sh: 0.62, tile: 'side' },
  { n: [-1, 0, 0], r: [0, 0, 1], u: [0, 1, 0], sh: 0.62, tile: 'side' },
  { n: [0, 1, 0], r: [1, 0, 0], u: [0, 0, -1], sh: 1.0, tile: 'top' },
  { n: [0, -1, 0], r: [1, 0, 0], u: [0, 0, 1], sh: 0.5, tile: 'bottom' },
  { n: [0, 0, 1], r: [1, 0, 0], u: [0, 1, 0], sh: 0.8, tile: 'front' },
  { n: [0, 0, -1], r: [-1, 0, 0], u: [0, 1, 0], sh: 0.8, tile: 'side' },
];
const SIGNS = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
const off = (v) => v[0] + v[2] * RX + v[1] * RA;
for (const F of FACES) {
  F.dn = off(F.n);
  F.c = SIGNS.map(([sr, su]) => {
    const o1 = off(F.r) * sr, o2 = off(F.u) * su;
    const p = [0, 1, 2].map(a => 0.5 + 0.5 * (F.n[a] + F.r[a] * sr + F.u[a] * su));
    return { o1, o2, o3: o1 + o2, px: p[0], py: p[1], pz: p[2], fu: sr < 0 ? 0 : 1, fv: su < 0 ? 0 : 1, sr, su };
  });
}
const AO = [1, 0.78, 0.6, 0.45];
const FULL = [0, 0, 0, 16, 16, 16];
const UVE = 0.0005;

// smooth light + AO at one face corner; ni = region index of the cell in front of the face
const cl = new Float32Array(5);   // sky, r, g, b, ao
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
const q4 = new Float32Array(4 * 5);

// full cube fast path
function emitCube(buf, x, y, z, ri, d, id, anim) {
  const er = T.ER[id], eg = T.EG[id], eb = T.EB[id];
  for (let f = 0; f < 6; f++) {
    const F = FACES[f], ni = ri + F.dn, nb = region[ni];
    if (OPQ[nb] || nb === id) continue;
    const tile = d.tiles[F.tile], tc = tile % COLS, tr = Math.floor(tile / COLS);
    for (let k = 0; k < 4; k++) {
      corner(ni, F.c[k]);
      const o = k * 5; q4[o] = cl[0]; q4[o + 1] = cl[1]; q4[o + 2] = cl[2]; q4[o + 3] = cl[3]; q4[o + 4] = cl[4];
    }
    // flip the quad diagonal toward the brighter pair so AO gradients do not crease
    const flip = q4[4] + q4[14] < q4[9] + q4[19];
    for (let kk = 0; kk < 4; kk++) {
      const k = flip ? (kk + 1) & 3 : kk, C = F.c[k], o = k * 5;
      buf.vert(x + C.px, y + C.py, z + C.pz,
        (tc + UVE + C.fu * (1 - 2 * UVE)) / COLS, 1 - (tr + 1 - UVE - C.fv * (1 - 2 * UVE)) / COLS,
        q4[o], q4[o + 1] > er ? q4[o + 1] : er, q4[o + 2] > eg ? q4[o + 2] : eg, q4[o + 3] > eb ? q4[o + 3] : eb, F.sh * q4[o + 4], anim);
    }
  }
}

// general boxes, liquids and portals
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
    const tile = d.tiles[F.tile];
    const tc = tile % COLS, tr = Math.floor(tile / COLS);
    const ra = F.r[0] ? 0 : F.r[1] ? 1 : 2, ua = F.u[0] ? 0 : F.u[1] ? 1 : 2;
    const rs = F.r[ra], us = F.u[ua];
    const fu0 = rs > 0 ? lo[ra] : 1 - hi[ra], fu1 = rs > 0 ? hi[ra] : 1 - lo[ra];
    const fv0 = us > 0 ? lo[ua] : 1 - hi[ua], fv1 = us > 0 ? hi[ua] : 1 - lo[ua];
    const smooth = onEdge && isCube;
    // flat faces take the light of the cell in front of them (also for faces inside the block's own
    // cell, e.g. the top of farmland or a slab) unless that cell is a solid light blocker
    const li = T.FILT[nb] < 15 ? ni : ri;
    for (let k = 0; k < 4; k++) {
      const [sr, su] = SIGNS[k];
      const px = ctr[0] + (n[0] + F.r[0] * sr + F.u[0] * su) * half[0];
      const py = ctr[1] + (n[1] + F.r[1] * sr + F.u[1] * su) * half[1];
      const pz = ctr[2] + (n[2] + F.r[2] * sr + F.u[2] * su) * half[2];
      let s, r, g, b, ao = 1;
      if (smooth) { corner(ni, F.c[k]); s = cl[0]; r = cl[1]; g = cl[2]; b = cl[3]; ao = cl[4]; }
      else { s = sky[li]; r = LR[li]; g = LG[li]; b = LB[li]; }
      const fu = sr < 0 ? fu0 : fu1, fv = su < 0 ? fv0 : fv1;
      buf.vert(x + px, y + py, z + pz, (tc + UVE + fu * (1 - 2 * UVE)) / COLS, 1 - (tr + 1 - UVE - fv * (1 - 2 * UVE)) / COLS,
        s, Math.max(r, er), Math.max(g, eg), Math.max(b, eb), F.sh * ao, anim);
    }
  }
}

function emitCross(buf, x, y, z, ri, d, id, anim) {
  const tile = d.tiles.side, tc = tile % COLS, tr = Math.floor(tile / COLS);
  const s = sky[ri], r = Math.max(LR[ri], T.ER[id]), g = Math.max(LG[ri], T.EG[id]), b = Math.max(LB[ri], T.EB[id]);
  const u0 = tc / COLS, u1 = (tc + 1) / COLS, v0 = 1 - (tr + 1) / COLS, v1 = 1 - tr / COLS;
  const q = (ax, az, bx, bz) => {
    buf.vert(x + ax, y, z + az, u0, v0, s, r, g, b, 0.9, 0);
    buf.vert(x + bx, y, z + bz, u1, v0, s, r, g, b, 0.9, 0);
    buf.vert(x + bx, y + 1, z + bz, u1, v1, s, r, g, b, 0.9, anim);
    buf.vert(x + ax, y + 1, z + az, u0, v1, s, r, g, b, 0.9, anim);
  };
  q(0.15, 0.15, 0.85, 0.85); q(0.15, 0.85, 0.85, 0.15);
}

// mesh the section already loaded into the region; y0 = world y of the section bottom
function meshRegion(y0) {
  const op = bufs.opaque, cu = bufs.cutout, tr = bufs.trans;
  op.v = cu.v = tr.v = 0;
  for (let y = 0; y < 16; y++) for (let z = 0; z < 16; z++) {
    let ri = BASE + z * RX + y * RA;
    for (let x = 0; x < 16; x++, ri++) {
      const id = region[ri];
      if (!id) continue;
      const sh = SHAPE[id];
      if (sh === 0) continue;
      const d = BLOCKS[id] || BLOCKS[1];
      const wy = y0 + y;
      if (sh === 1) emitCube(TRANS[id] ? tr : CUT[id] ? cu : op, x, wy, z, ri, d, id, d.anim || (T.EMIT[id] >= 12 ? 6 : 0));
      else if (sh === 2) emitCross(cu, x, wy, z, ri, d, id, d.anim);
      else if (sh === 3) { const an = d.anim || (T.EMIT[id] >= 12 ? 6 : 0); for (const b of d.boxes) emitBox(CUT[id] || !d.opaque ? cu : op, x, wy, z, ri, b, d, id, an); }
      else if (sh === 4) emitBox(TRANS[id] ? tr : op, x, wy, z, ri, FULL, d, id, d.anim, LIQ[region[ri + RA]] ? 1 : 0.875);
      else if (sh === 5) emitBox(tr, x, wy, z, ri, FULL, d, id, d.anim);
    }
  }
  const o = op.out(), c = cu.out(), t = tr.out();
  return o || c || t ? { opaque: o, cutout: c, trans: t } : null;
}

// ---------- section culling ----------
function secOpaque(sec) {
  if (sec.d === null) return OPQ[sec.id] === 1;
  if (sec.bits === 16) return false;
  for (let k = 0; k < sec.n; k++) if (!OPQ[sec.pal[k]]) return false;
  return true;
}
// a section with nothing to draw: all air, or every face hidden by opaque / same-id uniform neighbours
function buried(dim, e, cx, cz, s) {
  const sec = e.col.secs[s];
  if (sec.d === null && sec.id === 0) return true;
  const op = secOpaque(sec);
  const uni = sec.d === null && (SHAPE[sec.id] === 1 || SHAPE[sec.id] === 4) ? sec.id : -1;
  if (!op && uni < 0) return false;
  const ok = (n) => n && (secOpaque(n) || (uni >= 0 && n.d === null && n.id === uni));
  if (s + 1 >= NS || !ok(e.col.secs[s + 1])) return false;
  if (s > 0 && !ok(e.col.secs[s - 1])) return false;
  for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (!ok(getEntry(dim, cx + dx, cz + dz).col.secs[s])) return false;
  return true;
}

const secTiming = { ms: 0, n: 0 };
// (re)mesh one section; returns true when its mesh changed
function meshSection(dim, e, s, force) {
  if (buried(dim, e, e.cx, e.cz, s)) {
    const had = e.sm[s] !== null && e.sm[s] !== undefined;
    e.sm[s] = null; e.lh[s] = 0;
    return had || force;
  }
  const t0 = performance.now();
  const emit = fillRegion(dim, e.cx, e.cz, s);
  computeLight(dim, emit);
  const h = lightHash();
  if (!force && e.sm[s] !== undefined && h === e.lh[s]) return false;
  e.lh[s] = h;
  e.sm[s] = meshRegion(s * 16);
  secTiming.ms += performance.now() - t0; secTiming.n++;
  return true;
}

// concatenate the cached section meshes of a column into one mesh per material
function merge(e) {
  const out = {}, tr = [];
  let y0 = 1e9, y1 = -1e9;
  for (const part of ['opaque', 'cutout', 'trans']) {
    let v = 0;
    for (let s = 0; s < NS; s++) { const m = e.sm[s]; if (m && m[part]) { v += m[part].v; y0 = Math.min(y0, s * 16); y1 = Math.max(y1, s * 16 + 16); } }
    const p = { v, pos: new Float32Array(v * 3), uv: new Float32Array(v * 2), lt: new Uint8Array(v * 4), fx: new Uint8Array(v * 2) };
    let o = 0;
    for (let s = 0; s < NS; s++) {
      const m = e.sm[s]?.[part]; if (!m) continue;
      p.pos.set(m.pos, o * 3); p.uv.set(m.uv, o * 2); p.lt.set(m.lt, o * 4); p.fx.set(m.fx, o * 2); o += m.v;
    }
    out[part] = p;
    tr.push(p.pos.buffer, p.uv.buffer, p.lt.buffer, p.fx.buffer);
  }
  if (y1 < y0) { y0 = 0; y1 = 16; }
  return { mesh: out, tr, y0, y1 };
}

// ---------- messages ----------
const pending = [];
let scheduled = false;
function schedule() {
  if (scheduled) return;
  scheduled = true;
  setTimeout(run, 0);
}
// Jobs are resumable: a column job meshes sections until the slice budget is spent and then
// yields, so an urgent edit job that arrives meanwhile is picked up within a few ms instead of
// waiting behind a whole column of streaming work.
const SLICE_MS = 8;
function run() {
  scheduled = false;
  const t0 = performance.now();
  while (pending.length && performance.now() - t0 < SLICE_MS) {
    // nearest-first: main sends priority; pick the smallest
    let bi = 0;
    for (let i = 1; i < pending.length; i++) if (pending[i].p < pending[bi].p) bi = i;
    const job = pending[bi];
    const { dim, cx, cz } = job;
    if (!job.started) {
      if (dim !== curDim) { pending.splice(bi, 1); postMessage({ t: 'skip' }); continue; }
      job.started = true;
      const g0 = performance.now(); timing.genMs = 0; timing.gens = 0;
      job.e = getEntry(dim, cx, cz);
      job.all = job.secs === null || !job.e.full;
      job.list = job.all ? Array.from({ length: NS }, (_, s) => s) : [...job.secs].filter(s => s >= 0 && s < NS);
      job.k = 0; job.changed = job.all; job.ms = performance.now() - g0; job.secMs = 0; job.nsec = 0; job.genMs = timing.genMs; job.gens = timing.gens;
    }
    const t1 = performance.now();
    timing.genMs = 0; timing.gens = 0; secTiming.ms = 0; secTiming.n = 0;
    const e = job.e;
    while (job.k < job.list.length) {
      const s = job.list[job.k++];
      if (meshSection(dim, e, s, job.all || job.geo.has(s))) job.changed = true;
      if (performance.now() - t0 >= SLICE_MS) break;
    }
    job.ms += performance.now() - t1; job.secMs += secTiming.ms; job.nsec += secTiming.n; job.genMs += timing.genMs; job.gens += timing.gens;
    if (job.k < job.list.length) continue;
    pending.splice(pending.indexOf(job), 1);
    if (job.all) e.full = true;
    if (!job.changed && !job.withData) { postMessage({ t: 'skip' }); continue; }
    const t2 = performance.now();
    const { mesh: m, tr, y0, y1 } = merge(e);
    let data = null;
    if (job.withData) data = e.col.toMsg(tr);
    postMessage({ t: 'mesh', dim, cx, cz, mesh: m, data, gen: job.gen, urgent: job.p <= -2, rt: job.rt, wt: performance.timeOrigin + performance.now(), ms: job.ms + performance.now() - t2, y0, y1,
      secMs: job.nsec ? job.secMs / job.nsec : 0, nsec: job.nsec, genMs: job.genMs, gens: job.gens, bytes: e.col.bytes() }, tr);
  }
  if (pending.length) schedule();
}
let curDim = 0;

function mergeJob(ex, m) {
  ex.p = Math.min(ex.p, m.p); ex.withData = ex.withData || m.withData; ex.gen = m.gen;
  if (ex.secs === null || m.secs == null) ex.secs = null;
  else for (const s of m.secs) ex.secs.add(s);
  for (const s of m.geo || []) ex.geo.add(s);
}

onmessage = (e) => {
  const m = e.data;
  if (m.t === 'init') {
    gen = new W.WorldGen(m.seed);
    for (const def of m.extraBlocks || []) registerBlock(def.id, def.name, def.opts);
    tables();
    for (let d = 0; d < 3; d++) { chunks[d].clear(); edits[d].clear(); }
    decoded.clear(); editSeq++;
  } else if (m.t === 'register') {
    registerBlock(m.def.id, m.def.name, m.def.opts);
    tables();
  } else if (m.t === 'saved') {
    // sparse player edits for this realm: [key, Uint32Array voxelIndex, Uint16Array id]
    const ed = edits[m.dim];
    ed.clear(); editSeq++;
    for (const [k, is, ids] of m.chunks) { const mm = new Map(); for (let j = 0; j < is.length; j++) mm.set(is[j], ids[j]); ed.set(k, mm); }
  } else if (m.t === 'dim') {
    curDim = m.dim;
    pending.length = 0;
  } else if (m.t === 'load') {
    const job = { rt: performance.timeOrigin + performance.now(), dim: m.dim, cx: m.cx, cz: m.cz, p: m.p, withData: m.withData, gen: m.gen, secs: m.secs ? new Set(m.secs) : null, geo: new Set(m.geo || []), urgent: m.p <= -3 };
    // an urgent single-section job is never folded into a bigger one, so it comes back first
    const ex = pending.find(j => !j.started && j.dim === m.dim && j.cx === m.cx && j.cz === m.cz && j.urgent === job.urgent);
    if (ex) { mergeJob(ex, job); postMessage({ t: 'skip' }); }
    else pending.push(job);
    schedule();
  } else if (m.t === 'set') {
    editSeq++;
    const hasSky = m.dim !== 1;
    for (const [x, y, z, b] of m.list) {
      const cx = Math.floor(x / 16), cz = Math.floor(z / 16), k = key(cx, cz), lx = x & 15, lz = z & 15;
      const i = lx + (lz << 4) + (y << 8);
      let ed = edits[m.dim].get(k);
      if (!ed) edits[m.dim].set(k, ed = new Map());
      ed.set(i, b);
      const en = chunks[m.dim].get(k);
      if (en) {
        const sec = en.col.secs[y >> 4];
        if (en.col.setI(i, b)) { decoded.delete(sec); beamColumnXZ(en.col, T.FILT, hasSky, en.beam, lx, lz); }
      }
    }
  } else if (m.t === 'unload') {
    const mm = chunks[m.dim];
    for (const k of m.keys) { const en = mm.get(k); if (en) { dropDecoded(en.col); mm.delete(k); } }
  } else if (m.t === 'drop') {
    for (let d = 0; d < 3; d++) chunks[d].clear();
    decoded.clear();
  }
};
