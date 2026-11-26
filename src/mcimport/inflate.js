// Decompression for world files: DEFLATE (raw, zlib, gzip) in pure JS (synchronous, so a worker
// can stream chunks without a promise per chunk), the native DecompressionStream as an async fast
// path, and LZ4 (raw blocks and the lz4-java "LZ4Block" framing that Minecraft 1.20.5+ region files
// use for compression type 4).

// ---------- DEFLATE ----------
const LBASE = new Uint16Array([3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258]);
const LEXT = new Uint8Array([0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0]);
const DBASE = new Uint16Array([1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577]);
const DEXT = new Uint8Array([0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13]);
const CLORD = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];

// canonical Huffman decode table: a 2^maxBits lookup of (symbol << 4 | length), codes bit-reversed
function huff(lengths, n) {
  let max = 0;
  for (let i = 0; i < n; i++) if (lengths[i] > max) max = lengths[i];
  const count = new Uint16Array(16), next = new Uint16Array(16);
  for (let i = 0; i < n; i++) count[lengths[i]]++;
  count[0] = 0;
  let code = 0;
  for (let b = 1; b <= 15; b++) { code = (code + count[b - 1]) << 1; next[b] = code; }
  const size = 1 << Math.max(1, max), t = new Int32Array(size).fill(-1);
  for (let s = 0; s < n; s++) {
    const len = lengths[s]; if (!len) continue;
    let c = next[len]++, r = 0;
    for (let k = 0; k < len; k++) { r = (r << 1) | (c & 1); c >>= 1; }
    for (let j = r; j < size; j += 1 << len) t[j] = (s << 4) | len;
  }
  return { t, bits: Math.max(1, max) };
}
let FIXED_L = null, FIXED_D = null;
function fixed() {
  if (FIXED_L) return;
  const l = new Uint8Array(288);
  for (let i = 0; i < 144; i++) l[i] = 8; for (let i = 144; i < 256; i++) l[i] = 9; for (let i = 256; i < 280; i++) l[i] = 7; for (let i = 280; i < 288; i++) l[i] = 8;
  FIXED_L = huff(l, 288);
  const d = new Uint8Array(30).fill(5); FIXED_D = huff(d, 30);
}

// raw DEFLATE stream at src[pos..]; sizeHint pre-sizes the output. Returns { out, end }.
export function inflateRaw(src, pos = 0, sizeHint = 0) {
  let out = new Uint8Array(Math.max(1024, sizeHint || src.length * 4)), op = 0;
  let bitbuf = 0, bitcnt = 0, p = pos, pad = 0;
  const len = src.length;
  const grow = (n) => { if (op + n <= out.length) return; let m = out.length * 2; while (m < op + n) m *= 2; const o = new Uint8Array(m); o.set(out.subarray(0, op)); out = o; };
  // past the end, zero bits are fed (a table lookup may peek beyond the last code); too many is an error
  const need = (n) => { while (bitcnt < n) { if (p >= len) { if (++pad > 4) throw new Error('inflate: truncated'); bitcnt += 8; continue; } bitbuf |= src[p++] << bitcnt; bitcnt += 8; } };
  const bits = (n) => { if (!n) return 0; need(n); const v = bitbuf & ((1 << n) - 1); bitbuf >>>= n; bitcnt -= n; return v; };
  const sym = (h) => {
    need(h.bits);
    const e = h.t[bitbuf & ((1 << h.bits) - 1)];
    if (e < 0) throw new Error('inflate: bad code');
    const l = e & 15; bitbuf >>>= l; bitcnt -= l;
    return e >> 4;
  };
  let final = 0;
  while (!final) {
    final = bits(1);
    const type = bits(2);
    if (type === 0) {
      p -= Math.max(0, (bitcnt >> 3) - pad); bitbuf = 0; bitcnt = 0; pad = 0;   // byte align: un-read whole buffered bytes
      if (p + 4 > len) throw new Error('inflate: truncated stored block');
      const n = src[p] | (src[p + 1] << 8); p += 4;
      if (p + n > len) throw new Error('inflate: truncated stored block');
      grow(n); out.set(src.subarray(p, p + n), op); op += n; p += n;
      continue;
    }
    let L, D;
    if (type === 1) { fixed(); L = FIXED_L; D = FIXED_D; }
    else if (type === 2) {
      const hlit = bits(5) + 257, hdist = bits(5) + 1, hclen = bits(4) + 4;
      const cl = new Uint8Array(19);
      for (let i = 0; i < hclen; i++) cl[CLORD[i]] = bits(3);
      const ch = huff(cl, 19), lens = new Uint8Array(hlit + hdist);
      for (let i = 0; i < hlit + hdist;) {
        const s = sym(ch);
        if (s < 16) lens[i++] = s;
        else if (s === 16) { if (!i) throw new Error('inflate: bad repeat'); const v = lens[i - 1]; for (let r = 3 + bits(2); r > 0; r--) lens[i++] = v; }
        else if (s === 17) i += 3 + bits(3);
        else i += 11 + bits(7);
      }
      L = huff(lens.subarray(0, hlit), hlit); D = huff(lens.subarray(hlit), hdist);
    } else throw new Error('inflate: bad block type');
    for (;;) {
      const s = sym(L);
      if (s < 256) { if (op >= out.length) grow(1); out[op++] = s; continue; }
      if (s === 256) break;
      const li = s - 257; if (li >= 29) throw new Error('inflate: bad length');
      const n = LBASE[li] + bits(LEXT[li]);
      const ds = sym(D); if (ds >= 30) throw new Error('inflate: bad distance');
      const d = DBASE[ds] + bits(DEXT[ds]);
      if (d > op) throw new Error('inflate: distance too far');
      grow(n);
      let from = op - d;
      if (d >= n) { out.copyWithin(op, from, from + n); op += n; }
      else for (let k = 0; k < n; k++) out[op++] = out[from++];
    }
  }
  // give back whole bytes still sitting in the bit buffer
  p -= Math.max(0, (bitcnt >> 3) - pad);
  return { out: out.subarray(0, op), end: p };
}
export function inflateZlib(src, sizeHint) {
  if (src.length < 2 || (src[0] & 15) !== 8 || ((src[0] << 8) | src[1]) % 31) throw new Error('inflate: not a zlib stream');
  return inflateRaw(src, 2, sizeHint).out;
}
export function gunzip(src) {
  if (src[0] !== 0x1f || src[1] !== 0x8b) throw new Error('gunzip: bad magic');
  const flg = src[3]; let p = 10;
  if (flg & 4) p += 2 + (src[p] | (src[p + 1] << 8));
  if (flg & 8) { while (src[p++]); }
  if (flg & 16) { while (src[p++]); }
  if (flg & 2) p += 2;
  const isize = src.length >= 4 ? (src[src.length - 4] | (src[src.length - 3] << 8) | (src[src.length - 2] << 16) | (src[src.length - 1] << 24)) >>> 0 : 0;
  return inflateRaw(src, p, isize).out;
}
// gzip, zlib or raw NBT (level.dat and player files are gzip; some tools write them uncompressed)
export function unpackAny(u8) {
  if (u8[0] === 0x1f && u8[1] === 0x8b) return gunzip(u8);
  if ((u8[0] & 15) === 8 && ((u8[0] << 8) | u8[1]) % 31 === 0 && u8[0] !== 10) return inflateZlib(u8);
  return u8;
}

// native async fast path ('deflate' = zlib, 'deflate-raw', 'gzip'); falls back to the JS inflater
export async function inflateNative(u8, format = 'deflate') {
  if (typeof DecompressionStream === 'undefined') return format === 'gzip' ? gunzip(u8) : format === 'deflate' ? inflateZlib(u8) : inflateRaw(u8).out;
  const ds = new DecompressionStream(format);
  const w = ds.writable.getWriter(); w.write(u8).catch(() => {}); w.close().catch(() => {});
  const r = ds.readable.getReader(), parts = []; let n = 0;
  for (;;) { const { value, done } = await r.read(); if (done) break; parts.push(value); n += value.length; }
  const out = new Uint8Array(n); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

// ---------- LZ4 ----------
// one raw LZ4 block into dst (size known); returns bytes written
export function lz4Block(src, sp, send, dst, dp0 = 0) {
  let dp = dp0;
  while (sp < send) {
    const tok = src[sp++];
    let lit = tok >> 4;
    if (lit === 15) { let b; do { b = src[sp++]; lit += b; } while (b === 255); }
    if (dp + lit > dst.length) throw new Error('lz4: output overflow');
    dst.set(src.subarray(sp, sp + lit), dp); dp += lit; sp += lit;
    if (sp >= send) break;
    const off = src[sp] | (src[sp + 1] << 8); sp += 2;
    if (!off || off > dp) throw new Error('lz4: bad offset');
    let m = tok & 15;
    if (m === 15) { let b; do { b = src[sp++]; m += b; } while (b === 255); }
    m += 4;
    if (dp + m > dst.length) throw new Error('lz4: output overflow');
    let from = dp - off;
    if (off >= m) { dst.copyWithin(dp, from, from + m); dp += m; }
    else for (let k = 0; k < m; k++) dst[dp++] = dst[from++];
  }
  return dp - dp0;
}
// lz4-java LZ4BlockOutputStream framing: repeated [ "LZ4Block" | token | compLen LE | rawLen LE | checksum LE | data ]
export function lz4Java(src) {
  const parts = []; let total = 0, p = 0;
  const le = (q) => (src[q] | (src[q + 1] << 8) | (src[q + 2] << 16) | (src[q + 3] << 24)) >>> 0;
  while (p + 21 <= src.length) {
    if (String.fromCharCode(...src.subarray(p, p + 8)) !== 'LZ4Block') throw new Error('lz4: bad block magic');
    const token = src[p + 8], method = token & 0xf0, clen = le(p + 9), rlen = le(p + 13);
    p += 21;
    if (rlen === 0) break;   // end mark
    let part;
    if (method === 0x10) part = src.slice(p, p + clen);
    else if (method === 0x20) { part = new Uint8Array(rlen); lz4Block(src, p, p + clen, part, 0); }
    else throw new Error('lz4: unknown method ' + method);
    parts.push(part); total += part.length; p += clen;
  }
  if (parts.length === 1) return parts[0];
  const out = new Uint8Array(total); let o = 0; for (const q of parts) { out.set(q, o); o += q.length; }
  return out;
}
