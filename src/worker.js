// Chunk worker: generates terrain, floods sky and block light over a 3x3 chunk region and builds
// smooth-lit, ambient-occluded meshes. The main thread owns edits and sends them here.
import { WorldGen, CW, CH } from './worldgen.js';
import { BLOCKS, registerBlock, TEX } from './blocks.js';
import { COLS } from './textures.js';

let gen = null;
const chunks = [new Map(), new Map(), new Map()];
const key = (cx, cz) => cx + ',' + cz;
let OPQ, FILT, EMIT, SHAPE, CUT, TRANS, LIQ;

function tables() {
  const n = 1024;
  OPQ = new Uint8Array(n); FILT = new Uint8Array(n); EMIT = new Uint8Array(n); SHAPE = new Uint8Array(n);
  CUT = new Uint8Array(n); TRANS = new Uint8Array(n); LIQ = new Uint8Array(n);
  for (const d of BLOCKS) {
    if (!d) continue;
    OPQ[d.id] = d.opaque && d.shape === 'cube' ? 1 : 0;
    FILT[d.id] = d.opaque ? 15 : d.filter;
    EMIT[d.id] = d.light;
    SHAPE[d.id] = { none: 0, cube: 1, cross: 2, boxes: 3, liquid: 4, portal: 5 }[d.shape];
    CUT[d.id] = d.cutout ? 1 : 0; TRANS[d.id] = d.translucent ? 1 : 0; LIQ[d.id] = d.liquid ? 1 : 0;
  }
}

function getChunk(dim, cx, cz) {
  const m = chunks[dim];
  let c = m.get(key(cx, cz));
  if (!c) { c = gen.generate(dim, cx, cz); m.set(key(cx, cz), c); }
  return c;
}

// ---------- region + light ----------
const RW = 48, RA = RW * RW;
const region = new Uint16Array(RA * CH);
const sky = new Uint8Array(RA * CH), blk = new Uint8Array(RA * CH);
const queue = new Int32Array(RA * CH);
const ridx = (x, y, z) => (x + 16) + (z + 16) * RW + y * RA;

function fillRegion(dim, cx, cz) {
  for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
    const c = getChunk(dim, cx + dx, cz + dz);
    for (let y = 0; y < CH; y++) for (let z = 0; z < CW; z++) {
      const src = (z << 4) + (y << 8);
      const dst = (dx + 1) * 16 + ((dz + 1) * 16 + z) * RW + y * RA;
      region.set(c.subarray(src, src + 16), dst);
    }
  }
}

function flood(L, qn) {
  let head = 0;
  while (head < qn) {
    const i = queue[head++];
    const l = L[i];
    if (l <= 1) continue;
    const x = i % RW, z = ((i / RW) | 0) % RW, y = (i / RA) | 0;
    const tryN = (j) => {
      const b = region[j], f = FILT[b];
      if (f >= 15) return;
      const nl = l - 1 - f;
      if (nl > L[j]) { L[j] = nl; queue[qn++] = j; }
    };
    if (x > 0) tryN(i - 1); if (x < RW - 1) tryN(i + 1);
    if (z > 0) tryN(i - RW); if (z < RW - 1) tryN(i + RW);
    if (y > 0) tryN(i - RA); if (y < CH - 1) tryN(i + RA);
  }
}

function computeLight(dim) {
  sky.fill(0); blk.fill(0);
  const hasSky = dim !== 1;
  let qn = 0;
  if (hasSky) {
    for (let c = 0; c < RA; c++) {
      let l = 15;
      for (let y = CH - 1; y >= 0; y--) {
        const i = c + y * RA, f = FILT[region[i]];
        if (f >= 15) l = 0; else if (f) l = Math.max(0, l - f);
        sky[i] = l;
        if (l === 0) break;
      }
    }
    for (let i = 0; i < RA * CH; i++) {
      const l = sky[i];
      if (l < 2) continue;
      const x = i % RW, z = ((i / RW) | 0) % RW;
      if ((x > 0 && sky[i - 1] < l - 1 && FILT[region[i - 1]] < 15) || (x < RW - 1 && sky[i + 1] < l - 1 && FILT[region[i + 1]] < 15) ||
          (z > 0 && sky[i - RW] < l - 1 && FILT[region[i - RW]] < 15) || (z < RW - 1 && sky[i + RW] < l - 1 && FILT[region[i + RW]] < 15) ||
          (i >= RA && sky[i - RA] < l - 1 && FILT[region[i - RA]] < 15)) queue[qn++] = i;
    }
    flood(sky, qn);
  }
  qn = 0;
  for (let i = 0; i < RA * CH; i++) { const e = EMIT[region[i]]; if (e) { blk[i] = e; queue[qn++] = i; } }
  flood(blk, qn);
}

// ---------- mesher ----------
class Buf {
  constructor() { this.pos = new Float32Array(1 << 16); this.uv = new Float32Array(1 << 15); this.lt = new Float32Array(1 << 16); this.v = 0; }
  grow() {
    const g = (a, n) => { const b = new Float32Array(n); b.set(a); return b; };
    this.pos = g(this.pos, this.pos.length * 2); this.uv = g(this.uv, this.uv.length * 2); this.lt = g(this.lt, this.lt.length * 2);
  }
  vert(x, y, z, u, v, s, b, sh, an) {
    if ((this.v + 1) * 4 > this.pos.length) this.grow();
    const p = this.v * 3, q = this.v * 2, l = this.v * 4;
    this.pos[p] = x; this.pos[p + 1] = y; this.pos[p + 2] = z;
    this.uv[q] = u; this.uv[q + 1] = v;
    this.lt[l] = s; this.lt[l + 1] = b; this.lt[l + 2] = sh; this.lt[l + 3] = an;
    this.v++;
  }
  out() {
    const quads = this.v / 4, index = new Uint32Array(quads * 6);
    for (let k = 0; k < quads; k++) { const o = k * 4, j = k * 6; index[j] = o; index[j + 1] = o + 1; index[j + 2] = o + 2; index[j + 3] = o; index[j + 4] = o + 2; index[j + 5] = o + 3; }
    return { pos: this.pos.slice(0, this.v * 3), uv: this.uv.slice(0, this.v * 2), lt: this.lt.slice(0, this.v * 4), index };
  }
}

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
const FULL = [0, 0, 0, 16, 16, 16];
const lightAt = (i) => [sky[i], blk[i]];

function emitBox(buf, x, y, z, box, d, id, anim, liquidTop) {
  const lo = [box[0] / 16, box[1] / 16, box[2] / 16], hi = [box[3] / 16, box[4] / 16, box[5] / 16];
  if (liquidTop !== undefined) hi[1] = liquidTop;
  const ctr = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2];
  const half = [(hi[0] - lo[0]) / 2, (hi[1] - lo[1]) / 2, (hi[2] - lo[2]) / 2];
  const ri = ridx(x, y, z);
  const isCube = SHAPE[id] === 1 || SHAPE[id] === 4 || SHAPE[id] === 5;
  for (let f = 0; f < 6; f++) {
    const F = FACES[f], n = F.n;
    const axis = n[0] ? 0 : n[1] ? 1 : 2, dir = n[axis];
    const onEdge = dir > 0 ? hi[axis] >= 1 : lo[axis] <= 0;
    const nx = x + n[0], ny = y + n[1], nz = z + n[2];
    let nb = 0, ni = -1;
    if (ny >= 0 && ny < CH) { ni = ridx(nx, ny, nz); nb = region[ni]; } else if (ny < 0) nb = 6;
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
    const smooth = onEdge && isCube && ni >= 0;
    let base = null;
    if (!smooth) base = ni >= 0 && FILT[nb] < 15 && onEdge ? lightAt(ni) : lightAt(ri);
    for (let k = 0; k < 4; k++) {
      const [sr, su] = SIGNS[k];
      const px = ctr[0] + (n[0] + F.r[0] * sr + F.u[0] * su) * half[0];
      const py = ctr[1] + (n[1] + F.r[1] * sr + F.u[1] * su) * half[1];
      const pz = ctr[2] + (n[2] + F.r[2] * sr + F.u[2] * su) * half[2];
      let s, b, ao = 1;
      if (smooth) {
        const ox = F.r[0] * sr, oy = F.r[1] * sr, oz = F.r[2] * sr;
        const qx = F.u[0] * su, qy = F.u[1] * su, qz = F.u[2] * su;
        const sample = (ax, ay, az) => {
          const yy = ny + ay;
          if (yy < 0 || yy >= CH) return yy >= CH ? [15, 0, 0] : [0, 0, 1];
          const j = ridx(nx + ax, yy, nz + az);
          return [sky[j], blk[j], OPQ[region[j]]];
        };
        const c0 = [sky[ni], blk[ni], 0], c1 = sample(ox, oy, oz), c2 = sample(qx, qy, qz);
        const c3 = (c1[2] && c2[2]) ? [0, 0, 1] : sample(ox + qx, oy + qy, oz + qz);
        let ss = c0[0], bb = c0[1], cnt = 1;
        for (const c of [c1, c2, c3]) if (!c[2]) { ss += c[0]; bb += c[1]; cnt++; }
        s = ss / cnt; b = bb / cnt;
        const occ = c1[2] && c2[2] ? 3 : c1[2] + c2[2] + c3[2];
        ao = [1, 0.78, 0.6, 0.45][occ];
      } else { s = base[0]; b = base[1]; }
      const fu = sr < 0 ? fu0 : fu1, fv = su < 0 ? fv0 : fv1;
      const e = 0.0005;
      buf.vert(x + px, y + py, z + pz, (tc + e + fu * (1 - 2 * e)) / COLS, 1 - (tr + 1 - e - fv * (1 - 2 * e)) / COLS,
        s / 15, Math.max(b, EMIT[id]) / 15, F.sh * ao, anim);
    }
  }
}

function emitCross(buf, x, y, z, d, anim) {
  const tile = d.tiles.side, tc = tile % COLS, tr = Math.floor(tile / COLS);
  const i = ridx(x, y, z), s = sky[i] / 15, b = Math.max(blk[i], EMIT[d.id]) / 15;
  const u0 = tc / COLS, u1 = (tc + 1) / COLS, v0 = 1 - (tr + 1) / COLS, v1 = 1 - tr / COLS;
  const q = (ax, az, bx, bz) => {
    buf.vert(x + ax, y, z + az, u0, v0, s, b, 0.9, anim ? 0 : 0);
    buf.vert(x + bx, y, z + bz, u1, v0, s, b, 0.9, anim ? 0 : 0);
    buf.vert(x + bx, y + 1, z + bz, u1, v1, s, b, 0.9, anim);
    buf.vert(x + ax, y + 1, z + az, u0, v1, s, b, 0.9, anim);
  };
  q(0.15, 0.15, 0.85, 0.85); q(0.15, 0.85, 0.85, 0.15);
}

function mesh(dim, cx, cz) {
  fillRegion(dim, cx, cz);
  computeLight(dim);
  const op = new Buf(), cu = new Buf(), tr = new Buf();
  for (let y = 0; y < CH; y++) for (let z = 0; z < CW; z++) for (let x = 0; x < CW; x++) {
    const id = region[ridx(x, y, z)];
    if (!id) continue;
    const d = BLOCKS[id] || BLOCKS[1];
    const sh = SHAPE[id];
    const an = d.anim || (EMIT[id] >= 12 ? 6 : 0);
    if (sh === 1) emitBox(TRANS[id] ? tr : CUT[id] ? cu : op, x, y, z, FULL, d, id, an);
    else if (sh === 2) emitCross(cu, x, y, z, d, d.anim);
    else if (sh === 3) for (const b of d.boxes) emitBox(CUT[id] || !d.opaque ? cu : op, x, y, z, b, d, id, an);
    else if (sh === 4) {
      const above = y + 1 < CH ? region[ridx(x, y + 1, z)] : 0;
      emitBox(TRANS[id] ? tr : op, x, y, z, FULL, d, id, d.anim, LIQ[above] ? 1 : 0.875);
    } else if (sh === 5) emitBox(tr, x, y, z, FULL, d, id, d.anim);
  }
  return { opaque: op.out(), cutout: cu.out(), trans: tr.out() };
}

function transfer(m) {
  const t = [];
  for (const k of ['opaque', 'cutout', 'trans']) t.push(m[k].pos.buffer, m[k].uv.buffer, m[k].lt.buffer, m[k].index.buffer);
  return t;
}

// ---------- messages ----------
const pending = [];
let scheduled = false;
function schedule() {
  if (scheduled) return;
  scheduled = true;
  setTimeout(run, 0);
}
function run() {
  scheduled = false;
  const t0 = performance.now();
  while (pending.length && performance.now() - t0 < 30) {
    // nearest-first: main sends priority; pop the smallest
    let bi = 0;
    for (let i = 1; i < pending.length; i++) if (pending[i].p < pending[bi].p) bi = i;
    const job = pending.splice(bi, 1)[0];
    const { dim, cx, cz, withData, gen: g } = job;
    if (job.dim !== curDim) { postMessage({ t: 'skip' }); continue; }
    const t1 = performance.now();
    const m = mesh(dim, cx, cz);
    const ms = performance.now() - t1;
    const tr = transfer(m);
    let data = null;
    if (withData) { data = getChunk(dim, cx, cz).slice(); tr.push(data.buffer); }
    postMessage({ t: 'mesh', dim, cx, cz, mesh: m, data, gen: g, ms }, tr);
  }
  if (pending.length) schedule();
}
let curDim = 0;

onmessage = (e) => {
  const m = e.data;
  if (m.t === 'init') {
    gen = new WorldGen(m.seed);
    for (const def of m.extraBlocks || []) registerBlock(def.id, def.name, def.opts);
    tables();
    for (let d = 0; d < 3; d++) chunks[d].clear();
  } else if (m.t === 'register') {
    registerBlock(m.def.id, m.def.name, m.def.opts);
    tables();
  } else if (m.t === 'saved') {
    for (const [k, data] of m.chunks) chunks[m.dim].set(k, data);
  } else if (m.t === 'dim') {
    curDim = m.dim;
    pending.length = 0;
  } else if (m.t === 'load') {
    const ex = pending.find(j => j.dim === m.dim && j.cx === m.cx && j.cz === m.cz);
    if (ex) { ex.p = Math.min(ex.p, m.p); ex.withData = ex.withData || m.withData; ex.gen = m.gen; postMessage({ t: 'skip' }); }
    else pending.push({ dim: m.dim, cx: m.cx, cz: m.cz, p: m.p, withData: m.withData, gen: m.gen });
    schedule();
  } else if (m.t === 'set') {
    for (const s of m.list) {
      const cx = Math.floor(s[0] / 16), cz = Math.floor(s[2] / 16);
      const c = getChunk(m.dim, cx, cz);
      c[(s[0] & 15) + ((s[2] & 15) << 4) + (s[1] << 8)] = s[3];
    }
  } else if (m.t === 'unload') {
    const mm = chunks[m.dim];
    for (const k of m.keys) mm.delete(k);
  } else if (m.t === 'drop') {
    for (let d = 0; d < 3; d++) chunks[d].clear();
  }
};
