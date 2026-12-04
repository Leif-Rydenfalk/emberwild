// Sparse voxel storage shared by the worker and the main thread.
// The world is made of independent 16x16x16 sections keyed (dim, cx, cy, cz) with cy any integer:
// there is no world height. A section is either
//   uniform  - one id, no array (all-air sky, all-stone deep rock cost a few bytes), or
//   palette  - a palette of ids plus a bit-packed index (1, 2, 4 or 8 bits per voxel), or
//   raw      - a Uint16Array(4096) when a section holds more than 256 distinct ids.
// Voxel index inside a section is x + (z << 4) + (y << 8) (local 0..15). Column (a stack of
// sections from a column-based generator) is kept only to slice such output into sections.

export const SV = 4096;
const SP = { 1: 3, 2: 2, 4: 1, 8: 0 };   // log2(voxels per byte)
import { wasmEncodeSection, wasmDecodeSection } from './core/chunkwasm.js';

export class Section {
  constructor(id = 0) { this.id = id; this.pal = null; this.n = 1; this.bits = 0; this.sp = 0; this.mask = 0; this.d = null; }
  get uniform() { return this.d === null; }
  get(i) {
    const d = this.d;
    if (d === null) return this.id;
    if (this.bits === 16) return d[i];
    return this.pal[(d[i >> this.sp] >> ((i & ((1 << this.sp) - 1)) * this.bits)) & this.mask];
  }
  _setBits(bits) {
    this.bits = bits; this.sp = SP[bits] ?? 0; this.mask = (1 << bits) - 1;
  }
  _write(i, p) {
    const b = this.bits, sh = (i & ((1 << this.sp) - 1)) * b, j = i >> this.sp;
    this.d[j] = (this.d[j] & ~(this.mask << sh)) | (p << sh);
  }
  // re-encode with a new bit width (or raw 16-bit)
  _repack(bits) {
    const flat = new Uint16Array(SV);
    this.decode(flat, 0);
    if (bits === 16) { this.d = flat; this.pal = null; this._setBits(16); return; }
    const pal = new Uint16Array(1 << bits); pal.set(this.pal.subarray(0, this.n));
    const map = new Map(); for (let k = 0; k < this.n; k++) map.set(pal[k], k);
    this.pal = pal; this._setBits(bits); this.d = new Uint8Array((SV * bits) >> 3);
    for (let i = 0; i < SV; i++) this._write(i, map.get(flat[i]));
  }
  set(i, v) {
    if (this.d === null) {
      if (v === this.id) return false;
      this.pal = new Uint16Array(2); this.pal[0] = this.id; this.pal[1] = v; this.n = 2;
      this._setBits(1); this.d = new Uint8Array(SV >> 3);
      this._write(i, 1);
      return true;
    }
    if (this.bits === 16) { if (this.d[i] === v) return false; this.d[i] = v; return true; }
    if (this.get(i) === v) return false;
    let p = -1;
    for (let k = 0; k < this.n; k++) if (this.pal[k] === v) { p = k; break; }
    if (p < 0) {
      if (this.n >= 256) { this._repack(16); this.d[i] = v; return true; }
      if (this.n >= (1 << this.bits)) this._repack(this.bits === 1 ? 2 : this.bits === 2 ? 4 : 8);
      p = this.n++; this.pal[p] = v;
    }
    this._write(i, p);
    return true;
  }
  // unpack into out[off .. off+4096)
  decode(out, off) {
    const d = this.d;
    if (d === null) { out.fill(this.id, off, off + SV); return; }
    if (this.bits === 16) { out.set(d, off); return; }
    if (wasmDecodeSection(this.bits, this.pal, d, out, off)) return;
    const pal = this.pal, b = this.bits, m = this.mask, per = 8 / b;
    if (b === 8) { for (let i = 0; i < SV; i++) out[off + i] = pal[d[i]]; return; }
    let i = off;
    for (let j = 0; j < d.length; j++) {
      let v = d[j];
      for (let k = 0; k < per; k++) { out[i++] = pal[v & m]; v >>= b; }
    }
  }
  // ids that may occur (palette; may hold stale ids after edits)
  ids() { return this.d === null ? [this.id] : this.bits === 16 ? [...new Set(this.d)] : Array.from(this.pal.subarray(0, this.n)); }
  bytes() { return this.d === null ? 2 : this.d.byteLength + (this.pal ? this.pal.byteLength : 0); }
  toMsg(tr) {
    if (this.d === null) return this.id;
    const d = this.d.slice(), pal = this.pal ? this.pal.slice(0, this.n) : null;
    if (tr) { tr.push(d.buffer); if (pal) tr.push(pal.buffer); }
    return { b: this.bits, n: this.n, pal, d };
  }
  static fromMsg(m) {
    if (typeof m === 'number') return new Section(m);
    const s = new Section(0);
    s._setBits(m.b); s.d = m.d; s.n = m.n;
    if (m.pal) { s.pal = new Uint16Array(m.b === 16 ? 0 : 1 << m.b); s.pal.set(m.pal); }
    return s;
  }
}

// stamp map for building palettes without clearing a 64k table each time
const seen = new Int32Array(65536), slot = new Uint16Array(65536);
let stamp = 0;
export function buildSection(flat, off = 0) {
  const w = wasmEncodeSection(flat, off);
  if (w) {
    if (w.bits === 0) return new Section(w.id);
    const s = new Section(0);
    if (w.bits === 16) { s._setBits(16); s.d = flat.slice(off, off + SV); s.pal = null; s.n = w.n; return s; }
    s._setBits(w.bits); s.n = w.n; s.pal = w.pal; s.d = w.d;
    return s;
  }
  const first = flat[off];
  let i = off + 1;
  const end = off + SV;
  while (i < end && flat[i] === first) i++;
  if (i === end) return new Section(first);
  stamp++;
  const pal = [];
  for (let k = off; k < end; k++) {
    const v = flat[k];
    if (seen[v] !== stamp) { seen[v] = stamp; slot[v] = pal.length; pal.push(v); }
  }
  const s = new Section(0);
  if (pal.length > 256) { s._setBits(16); s.d = flat.slice(off, end); s.pal = null; s.n = pal.length; return s; }
  const n = pal.length, bits = n <= 2 ? 1 : n <= 4 ? 2 : n <= 16 ? 4 : 8;
  s._setBits(bits); s.n = n;
  s.pal = new Uint16Array(1 << bits); s.pal.set(pal);
  const d = s.d = new Uint8Array((SV * bits) >> 3);
  if (bits === 8) { for (let k = 0; k < SV; k++) d[k] = slot[flat[off + k]]; return s; }
  const per = 8 / bits;
  for (let j = 0, k = off; j < d.length; j++) {
    let v = 0;
    for (let q = 0; q < per; q++) v |= slot[flat[k++]] << (q * bits);
    d[j] = v;
  }
  return s;
}

export class Column {
  constructor(ns) { this.ns = ns; this.secs = []; for (let s = 0; s < ns; s++) this.secs.push(new Section(0)); }
  static fromFlat(flat, ns) {
    const c = new Column(0); c.ns = ns;
    for (let s = 0; s < ns; s++) c.secs.push(buildSection(flat, s * SV));
    return c;
  }
  get(lx, y, lz) { return this.secs[y >> 4].get(lx + (lz << 4) + ((y & 15) << 8)); }
  set(lx, y, lz, v) { return this.secs[y >> 4].set(lx + (lz << 4) + ((y & 15) << 8), v); }
  getI(i) { return this.secs[i >> 12].get(i & 4095); }
  setI(i, v) { return this.secs[i >> 12].set(i & 4095, v); }
  bytes() { let n = 0; for (const s of this.secs) n += s.bytes(); return n; }
  // highest y <= from whose id passes test(id), skipping uniform sections that fail it in one step
  topWhere(lx, lz, from, test) {
    for (let y = from; y >= 0;) {
      const s = this.secs[y >> 4];
      if (s.d === null) { if (test(s.id)) return y; y = (y & ~15) - 1; continue; }
      if (test(s.get(lx + (lz << 4) + ((y & 15) << 8)))) return y;
      y--;
    }
    return -1;
  }
  toMsg(tr) { return { ns: this.ns, secs: this.secs.map(s => s.toMsg(tr)) }; }
  static fromMsg(m) { const c = new Column(0); c.ns = m.ns; c.secs = m.secs.map(Section.fromMsg); return c; }
}

// Section from a generator result: null / undefined = all air, { uniform: id }, a Section, or a
// Uint16Array(4096) in local index order.
export function sectionFrom(g) {
  if (g == null) return new Section(0);
  if (g instanceof Section) return g;
  if (typeof g.uniform === 'number') return new Section(g.uniform);
  return buildSection(g, 0);
}
export const secKey = (cx, cy, cz) => cx + ',' + cy + ',' + cz;
