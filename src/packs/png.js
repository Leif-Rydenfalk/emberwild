// PNG decoding and tile resampling for content packs, in plain JS (main thread, workers, node tests alike).
// Only data is read: no PNG chunk is ever executed or interpreted beyond pixels.
//   decodePNG(u8)              -> { width, height, data: Uint8ClampedArray RGBA }
//   toTile(img, { frame })     -> Uint8ClampedArray(1024): a 16x16 RGBA tile; animated strips (height a multiple of the
//                                 width) give their first frame (or `frame`); bigger tiles are box-filtered down
//                                 (alpha-weighted), smaller ones scaled up nearest
//   encodePNG(w, h, rgba)      -> Uint8Array (stored deflate, for test fixtures)
import { inflateZlib } from '../mcimport/inflate.js';

const be32 = (u, p) => ((u[p] << 24) | (u[p + 1] << 16) | (u[p + 2] << 8) | u[p + 3]) >>> 0;
export function decodePNG(u8) {
  if (!(u8 instanceof Uint8Array)) u8 = new Uint8Array(u8);
  if (u8[0] !== 0x89 || u8[1] !== 0x50 || u8[2] !== 0x4e || u8[3] !== 0x47) throw new Error('not a PNG');
  let p = 8, w = 0, h = 0, depth = 8, ct = 6, inter = 0, pal = null, trns = null; const idat = [];
  while (p + 8 <= u8.length) {
    const len = be32(u8, p), type = String.fromCharCode(u8[p + 4], u8[p + 5], u8[p + 6], u8[p + 7]), d = u8.subarray(p + 8, p + 8 + len);
    if (type === 'IHDR') { w = be32(d, 0); h = be32(d, 4); depth = d[8]; ct = d[9]; inter = d[12]; }
    else if (type === 'PLTE') pal = d; else if (type === 'tRNS') trns = d; else if (type === 'IDAT') idat.push(d); else if (type === 'IEND') break;
    p += 12 + len;
  }
  if (!w || !h || w * h > 4096 * 4096) throw new Error('PNG size');
  if (inter) throw new Error('interlaced PNG not supported');
  const ch = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[ct]; if (!ch) throw new Error('PNG colour type ' + ct);
  let n = 0; for (const d of idat) n += d.length;
  const z = new Uint8Array(n); { let o = 0; for (const d of idat) { z.set(d, o); o += d.length; } }
  const bpp = Math.max(1, (ch * depth) >> 3), stride = (w * ch * depth + 7) >> 3;
  const raw = inflateZlib(z, (stride + 1) * h), px = new Uint8Array(stride * h);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)], src = y * (stride + 1) + 1, o = y * stride;
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? px[o + x - bpp] : 0, b = y ? px[o - stride + x] : 0, c = x >= bpp && y ? px[o - stride + x - bpp] : 0, v = raw[src + x];
      let r;
      if (f === 0) r = v; else if (f === 1) r = v + a; else if (f === 2) r = v + b; else if (f === 3) r = v + ((a + b) >> 1);
      else { const pa = Math.abs(b - c), pb = Math.abs(a - c), pc = Math.abs(a + b - 2 * c); r = v + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c); }
      px[o + x] = r & 255;
    }
  }
  const out = new Uint8ClampedArray(w * h * 4);
  const sample = (y, i) => {   // the i-th sample of row y, scaled to 8 bits
    const o = y * stride;
    if (depth === 8) return px[o + i];
    if (depth === 16) return px[o + i * 2];
    const per = 8 / depth, byte = px[o + Math.floor(i / per)], sh = 8 - depth * ((i % per) + 1), v = (byte >> sh) & ((1 << depth) - 1);
    return ct === 3 ? v : Math.round(v * 255 / ((1 << depth) - 1));
  };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const k = (y * w + x) * 4;
    if (ct === 6) { for (let c = 0; c < 4; c++) out[k + c] = sample(y, x * 4 + c); }
    else if (ct === 2) { for (let c = 0; c < 3; c++) out[k + c] = sample(y, x * 3 + c); out[k + 3] = 255; }
    else if (ct === 0) { const g = sample(y, x); out[k] = out[k + 1] = out[k + 2] = g; out[k + 3] = 255; }
    else if (ct === 4) { const g = sample(y, x * 2); out[k] = out[k + 1] = out[k + 2] = g; out[k + 3] = sample(y, x * 2 + 1); }
    else { const i = sample(y, x); out[k] = pal?.[i * 3] ?? 0; out[k + 1] = pal?.[i * 3 + 1] ?? 0; out[k + 2] = pal?.[i * 3 + 2] ?? 0; out[k + 3] = trns && i < trns.length ? trns[i] : 255; }
  }
  return { width: w, height: h, data: out };
}

export function toTile(img, { frame = 0 } = {}) {
  const W = img.width, frames = img.height > W && img.height % W === 0 ? img.height / W : 1;
  const H = frames > 1 ? W : img.height, y0 = (Math.min(frame, frames - 1) | 0) * H;
  const out = new Uint8ClampedArray(1024);
  for (let ty = 0; ty < 16; ty++) for (let tx = 0; tx < 16; tx++) {
    const sx0 = Math.floor(tx * W / 16), sx1 = Math.max(sx0 + 1, Math.floor((tx + 1) * W / 16));
    const sy0 = Math.floor(ty * H / 16), sy1 = Math.max(sy0 + 1, Math.floor((ty + 1) * H / 16));
    let r = 0, g = 0, b = 0, a = 0, n = 0;
    for (let y = sy0; y < sy1; y++) for (let x = sx0; x < sx1; x++) {
      const k = ((y0 + y) * W + x) * 4, al = img.data[k + 3];
      r += img.data[k] * al; g += img.data[k + 1] * al; b += img.data[k + 2] * al; a += al; n++;
    }
    const o = (ty * 16 + tx) * 4;
    if (a > 0) { out[o] = r / a; out[o + 1] = g / a; out[o + 2] = b / a; }
    const al = a / n;
    out[o + 3] = al < 24 ? 0 : al > 232 ? 255 : al;   // clean edges: cutouts stay crisp
  }
  return out;
}

// a valid PNG with stored (uncompressed) deflate blocks: for fixtures and tests
export function encodePNG(w, h, rgba) {
  const raw = new Uint8Array((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) { raw[y * (w * 4 + 1)] = 0; raw.set(rgba.subarray(y * w * 4, (y + 1) * w * 4), y * (w * 4 + 1) + 1); }
  const blocks = []; for (let i = 0; i < raw.length; i += 65535) blocks.push(raw.subarray(i, Math.min(raw.length, i + 65535)));
  const z = [0x78, 0x01];
  blocks.forEach((b, i) => { z.push(i === blocks.length - 1 ? 1 : 0, b.length & 255, b.length >> 8, ~b.length & 255, (~b.length >> 8) & 255); for (const v of b) z.push(v); });
  let s1 = 1, s2 = 0; for (const v of raw) { s1 = (s1 + v) % 65521; s2 = (s2 + s1) % 65521; }
  z.push(s2 >> 8, s2 & 255, s1 >> 8, s1 & 255);
  const chunk = (t, d) => { const c = new Uint8Array(12 + d.length), dv = new DataView(c.buffer); dv.setUint32(0, d.length); for (let i = 0; i < 4; i++) c[4 + i] = t.charCodeAt(i); c.set(d, 8); dv.setUint32(8 + d.length, crc(c.subarray(4, 8 + d.length))); return c; };
  const ih = new Uint8Array(13), dv = new DataView(ih.buffer); dv.setUint32(0, w); dv.setUint32(4, h); ih[8] = 8; ih[9] = 6;
  const parts = [new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ih), chunk('IDAT', Uint8Array.from(z)), chunk('IEND', new Uint8Array(0))];
  const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0)); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}
let CRC = null;
function crc(u) { if (!CRC) { CRC = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; CRC[n] = c >>> 0; } } let c = 0xffffffff; for (const v of u) c = CRC[(c ^ v) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
