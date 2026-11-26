// NBT (named binary tag) reader and writer. Big-endian (Java edition files); pure JS, no DOM, runs in
// a worker or in node. Values:
//   byte/short/int/float/double -> number, long -> BigInt, string -> string, list -> Array,
//   compound -> plain object, byte array -> Int8Array, int array -> Int32Array,
//   long array -> LongArray (the 64-bit words kept as hi/lo Uint32 pairs, so bit unpacking stays in
//   fast 32-bit integer math instead of BigInt).
// The writer is used by tests (synthetic worlds) and by anything that wants to emit NBT; it takes
// typed wrappers (tag.int(5), tag.list(TAG.STRING, [...]) ...) or infers from plain JS values.
export const TAG = { END: 0, BYTE: 1, SHORT: 2, INT: 3, LONG: 4, FLOAT: 5, DOUBLE: 6, BYTE_ARRAY: 7, STRING: 8, LIST: 9, COMPOUND: 10, INT_ARRAY: 11, LONG_ARRAY: 12 };

export class LongArray {
  constructor(u32) { this.u32 = u32; this.length = u32.length >> 1; }   // [hi0, lo0, hi1, lo1, ...]
  hi(i) { return this.u32[i << 1]; }
  lo(i) { return this.u32[(i << 1) | 1]; }
  get(i) { return BigInt.asIntN(64, (BigInt(this.hi(i)) << 32n) | BigInt(this.lo(i))); }
  static from(bigints) {
    const u = new Uint32Array(bigints.length * 2);
    for (let i = 0; i < bigints.length; i++) { const v = BigInt.asUintN(64, BigInt(bigints[i])); u[i * 2] = Number(v >> 32n); u[i * 2 + 1] = Number(v & 0xffffffffn); }
    return new LongArray(u);
  }
}

// modified UTF-8 (Java): ASCII fast path, 2/3-byte forms, surrogate pairs come as two 3-byte forms
function mutf8(u8, p, n) {
  let s = '', end = p + n, ascii = true;
  for (let i = p; i < end; i++) if (u8[i] & 0x80) { ascii = false; break; }
  if (ascii) {
    for (let i = p; i < end; i += 4096) s += String.fromCharCode.apply(null, u8.subarray(i, Math.min(end, i + 4096)));
    return s;
  }
  const out = [];
  for (let i = p; i < end;) {
    const a = u8[i++];
    if (a < 0x80) out.push(a);
    else if ((a & 0xe0) === 0xc0) out.push(((a & 0x1f) << 6) | (u8[i++] & 0x3f));
    else if ((a & 0xf0) === 0xe0) { const b = u8[i++], c = u8[i++]; out.push(((a & 0x0f) << 12) | ((b & 0x3f) << 6) | (c & 0x3f)); }
    else if ((a & 0xf8) === 0xf0) {   // plain UTF-8 4-byte form (some third-party writers)
      const cp = ((a & 7) << 18) | ((u8[i++] & 0x3f) << 12) | ((u8[i++] & 0x3f) << 6) | (u8[i++] & 0x3f), v = cp - 0x10000;
      out.push(0xd800 | (v >> 10), 0xdc00 | (v & 0x3ff));
    } else out.push(0xfffd);
    if (out.length > 4096) { s += String.fromCharCode.apply(null, out); out.length = 0; }
  }
  return s + String.fromCharCode.apply(null, out);
}

class Reader {
  constructor(u8) { this.u8 = u8; this.dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength); this.p = 0; }
  need(n) { if (this.p + n > this.u8.length) throw new Error('NBT: truncated at ' + this.p); }
  u8_() { this.need(1); return this.u8[this.p++]; }
  str() { this.need(2); const n = this.dv.getUint16(this.p); this.p += 2; this.need(n); const s = mutf8(this.u8, this.p, n); this.p += n; return s; }
  payload(t, depth) {
    const dv = this.dv;
    switch (t) {
      case 1: this.need(1); return dv.getInt8(this.p++);
      case 2: { this.need(2); const v = dv.getInt16(this.p); this.p += 2; return v; }
      case 3: { this.need(4); const v = dv.getInt32(this.p); this.p += 4; return v; }
      case 4: { this.need(8); const v = dv.getBigInt64(this.p); this.p += 8; return v; }
      case 5: { this.need(4); const v = dv.getFloat32(this.p); this.p += 4; return v; }
      case 6: { this.need(8); const v = dv.getFloat64(this.p); this.p += 8; return v; }
      case 7: { const n = this.len(1); const a = new Int8Array(n); a.set(new Int8Array(this.u8.buffer, this.u8.byteOffset + this.p, n)); this.p += n; return a; }
      case 8: return this.str();
      case 9: {
        if (depth > 512) throw new Error('NBT: nesting too deep');
        const et = this.u8_(), n = this.len(0), a = new Array(n);
        for (let i = 0; i < n; i++) a[i] = this.payload(et, depth + 1);
        return a;
      }
      case 10: {
        if (depth > 512) throw new Error('NBT: nesting too deep');
        const o = {};
        for (;;) {
          const ct = this.u8_();
          if (ct === 0) return o;
          const k = this.str();
          o[k] = this.payload(ct, depth + 1);
        }
      }
      case 11: { const n = this.len(4); const a = new Int32Array(n); for (let i = 0; i < n; i++, this.p += 4) a[i] = dv.getInt32(this.p); return a; }
      case 12: { const n = this.len(8); const u = new Uint32Array(n * 2); for (let i = 0; i < n * 2; i++, this.p += 4) u[i] = dv.getUint32(this.p); return new LongArray(u); }
      default: throw new Error('NBT: bad tag ' + t + ' at ' + (this.p - 1));
    }
  }
  len(sz) {
    this.need(4); const n = this.dv.getInt32(this.p); this.p += 4;
    if (n < 0) return 0;
    if (sz && this.p + n * sz > this.u8.length) throw new Error('NBT: array past end');
    return n;
  }
}

// root tag: { name, value } (value is the root compound for normal files)
export function readNBT(u8) {
  const r = new Reader(u8);
  const t = r.u8_();
  if (t === 0) return { name: '', value: null, size: 1 };
  const name = r.str();
  const value = r.payload(t, 0);
  return { name, value, size: r.p };
}

// ---------- writer ----------
const W = (t, v) => ({ __t: t, v });
export const tag = {
  byte: v => W(1, v), short: v => W(2, v), int: v => W(3, v), long: v => W(4, BigInt(v)), float: v => W(5, v), double: v => W(6, v),
  bytes: v => W(7, v instanceof Int8Array ? v : Int8Array.from(v)), str: v => W(8, v), list: (et, a) => W(9, { et, a }), comp: o => W(10, o),
  ints: v => W(11, v instanceof Int32Array ? v : Int32Array.from(v)), longs: v => W(12, v instanceof LongArray ? v : LongArray.from(v)),
};
const enc = new TextEncoder();
function infer(v) {
  if (v && v.__t !== undefined) return v.__t;
  if (typeof v === 'string') return 8;
  if (typeof v === 'bigint') return 4;
  if (typeof v === 'boolean') return 1;
  if (typeof v === 'number') return Number.isInteger(v) && v >= -2147483648 && v <= 2147483647 ? 3 : 6;
  if (v instanceof Int8Array || v instanceof Uint8Array) return 7;
  if (v instanceof Int32Array) return 11;
  if (v instanceof LongArray) return 12;
  if (Array.isArray(v)) return 9;
  return 10;
}
class Writer {
  constructor() { this.buf = new Uint8Array(1024); this.dv = new DataView(this.buf.buffer); this.p = 0; }
  room(n) {
    if (this.p + n <= this.buf.length) return;
    let m = this.buf.length * 2; while (m < this.p + n) m *= 2;
    const b = new Uint8Array(m); b.set(this.buf); this.buf = b; this.dv = new DataView(b.buffer);
  }
  u8(v) { this.room(1); this.buf[this.p++] = v; }
  str(s) { const b = enc.encode(s); this.room(2 + b.length); this.dv.setUint16(this.p, b.length); this.p += 2; this.buf.set(b, this.p); this.p += b.length; }
  payload(t, x) {
    const v = x && x.__t !== undefined ? x.v : x;
    switch (t) {
      case 1: this.room(1); this.dv.setInt8(this.p, typeof v === 'boolean' ? +v : v); this.p += 1; break;
      case 2: this.room(2); this.dv.setInt16(this.p, v); this.p += 2; break;
      case 3: this.room(4); this.dv.setInt32(this.p, v); this.p += 4; break;
      case 4: this.room(8); this.dv.setBigInt64(this.p, BigInt(v)); this.p += 8; break;
      case 5: this.room(4); this.dv.setFloat32(this.p, v); this.p += 4; break;
      case 6: this.room(8); this.dv.setFloat64(this.p, v); this.p += 8; break;
      case 7: this.room(4 + v.length); this.dv.setInt32(this.p, v.length); this.p += 4; this.buf.set(new Uint8Array(v.buffer, v.byteOffset, v.length), this.p); this.p += v.length; break;
      case 8: this.str(v); break;
      case 9: {
        const a = Array.isArray(v) ? v : v.a, et = Array.isArray(v) ? (a.length ? infer(a[0]) : 0) : v.et;
        this.u8(et); this.room(4); this.dv.setInt32(this.p, a.length); this.p += 4;
        for (const e of a) this.payload(et, e);
        break;
      }
      case 10:
        for (const k of Object.keys(v)) { if (v[k] === undefined) continue; const ct = infer(v[k]); this.u8(ct); this.str(k); this.payload(ct, v[k]); }
        this.u8(0); break;
      case 11: this.room(4 + v.length * 4); this.dv.setInt32(this.p, v.length); this.p += 4; for (const e of v) { this.dv.setInt32(this.p, e); this.p += 4; } break;
      case 12: this.room(4 + v.length * 8); this.dv.setInt32(this.p, v.length); this.p += 4; for (let i = 0; i < v.u32.length; i++) { this.dv.setUint32(this.p, v.u32[i]); this.p += 4; } break;
      default: throw new Error('NBT write: bad tag ' + t);
    }
  }
}
export function writeNBT(value, name = '') {
  const w = new Writer();
  w.u8(10); w.str(name); w.payload(10, value);
  return w.buf.slice(0, w.p);
}
