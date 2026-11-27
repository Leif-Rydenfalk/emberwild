// Isometric voxel renderer (bench: structgen galleries) for structgen plans: real atlas painters, per-face texture sampling, box shapes
// (stairs, slabs, panes, fences), cross sprites, translucent water, z-buffer. PNG via node:zlib.
import zlib from 'node:zlib';
import fs from 'node:fs';
import { BLOCKS, TEX } from '../src/blocks.js';
import '../src/gameplay_blocks.js';
import { buildAtlas, COLS } from '../src/textures.js';

let ATLAS = null, AW = 0;
export function atlas() {
  if (ATLAS) return ATLAS;
  const rows = Math.max(Math.ceil(TEX.names.length / COLS), 32);
  AW = COLS * 16; const buf = new Uint8ClampedArray(AW * rows * 16 * 4);
  const ctx = { clearRect() {}, createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h }),
    putImageData(id, x, y) { for (let j = 0; j < 16; j++) for (let i = 0; i < 16; i++) { const s = (j * 16 + i) * 4, d = ((y + j) * AW + x + i) * 4; buf[d] = id.data[s]; buf[d + 1] = id.data[s + 1]; buf[d + 2] = id.data[s + 2]; buf[d + 3] = id.data[s + 3]; } } };
  buildAtlas({ getContext: () => ctx, width: 0, height: 0 });
  ATLAS = buf; return buf;
}
function tex(t, u, v) { // u,v in [0,16)
  const tx = (t % COLS) * 16 + Math.min(15, Math.max(0, u | 0)), ty = Math.floor(t / COLS) * 16 + Math.min(15, Math.max(0, v | 0));
  const i = (ty * AW + tx) * 4; return [ATLAS[i], ATLAS[i + 1], ATLAS[i + 2], ATLAS[i + 3]];
}
const FULL = [[0, 0, 0, 16, 16, 16]];
// vox: Map key "x,y,z" -> id, or a function get(x,y,z); bounds {x0..z1}
export function render(get, bb, file, o = {}) {
  atlas();
  const S = o.S || 6;
  const W = Math.ceil(((bb.x1 - bb.x0 + 1) + (bb.z1 - bb.z0 + 1)) * S) + 4 * S, Hh = Math.ceil(((bb.x1 - bb.x0 + 1) + (bb.z1 - bb.z0 + 1)) * S / 2 + (bb.y1 - bb.y0 + 2) * S) + 4 * S;
  const img = new Uint8ClampedArray(W * Hh * 4), zb = new Float32Array(W * Hh).fill(-1e9);
  // background: soft vertical gradient
  for (let y = 0; y < Hh; y++) for (let x = 0; x < W; x++) { const i = (y * W + x) * 4, t = y / Hh; img[i] = 26 + 30 * t; img[i + 1] = 30 + 34 * t; img[i + 2] = 40 + 36 * t; img[i + 3] = 255; }
  const ox = (bb.z1 - bb.z0 + 2) * S + 2 * S, oy = (bb.y1 - bb.y0 + 3) * S;
  const proj = (x, y, z) => [ox + (x - bb.x0 - (z - bb.z0)) * S, oy + ((x - bb.x0) + (z - bb.z0)) * S / 2 - (y - bb.y0) * S];
  const plot = (px, py, d, c, sh, alpha = 1) => {
    if (px < 0 || py < 0 || px >= W || py >= Hh || c[3] < 100) return;
    const k = py * W + px; if (d < zb[k]) return;
    const i = k * 4;
    if (alpha < 1) { img[i] = img[i] * (1 - alpha) + c[0] * sh * alpha; img[i + 1] = img[i + 1] * (1 - alpha) + c[1] * sh * alpha; img[i + 2] = img[i + 2] * (1 - alpha) + c[2] * sh * alpha; zb[k] = d - 0.01; return; }
    zb[k] = d; img[i] = c[0] * sh; img[i + 1] = c[1] * sh; img[i + 2] = c[2] * sh;
  };
  const solid = (x, y, z) => { const id = get(x, y, z); const d = BLOCKS[id]; return id > 0 && d && d.opaque && d.shape === 'cube'; };
  const fog = o.fog ?? 0;
  for (let x = bb.x0; x <= bb.x1; x++) for (let z = bb.z0; z <= bb.z1; z++) for (let y = bb.y0; y <= bb.y1; y++) {
    const id = get(x, y, z); if (!id) continue;
    const d = BLOCKS[id]; if (!d || d.shape === 'none') continue;
    const tint = d.tint || id === 2 || /leaves/.test(d.name) ? [0.62, 0.92, 0.42] : null;
    // ambient: darken blocks that have solid blocks above (cheap AO)
    let ao = 1; for (let k = 1; k <= 3; k++) if (solid(x, y + k, z)) { ao -= 0.12; }
    const sh0 = Math.max(0.55, ao) * (1 - fog * 0);
    if (d.shape === 'cross') {
      const [cx, cy] = proj(x + 0.5, y, z + 0.5);
      for (let v = 0; v < 16; v++) for (let u = 0; u < 16; u++) { const c = tex(d.tiles.side, u, v); if (tint) { c[0] *= tint[0]; c[1] *= tint[1]; c[2] *= tint[2]; } const px = Math.round(cx - S + u * S * 2 / 16), py = Math.round(cy - S * 1.0 - (16 - v) * S / 16 + S * 0.5); for (let a = 0; a < Math.ceil(S / 8); a++) plot(px + a, py, x + y + z + 1.5, c, sh0); }
      continue;
    }
    const liquid = d.liquid, boxes = d.shape === 'boxes' && d.boxes ? d.boxes : liquid ? [[0, 0, 0, 16, 14, 16]] : FULL;
    const occl = (dx, dy, dz) => d.shape === 'cube' && d.opaque && solid(x + dx, y + dy, z + dz);
    for (const b of boxes) {
      const [bx0, by0, bz0, bx1, by1, bz1] = b.map(v => v / 16);
      // top face (y + by1): skip if covered by a full opaque cube above
      if (!(by1 === 1 && occl(0, 1, 0))) faceTop(x, y, z, bx0, bz0, bx1, bz1, by1, d.tiles.top, tint, sh0 * 1.0, liquid);
      if (!(bx1 === 1 && occl(1, 0, 0))) faceX(x, y, z, bx1, by0, bz0, by1, bz1, d.tiles.side, tint, sh0 * 0.8, liquid);
      if (!(bz1 === 1 && occl(0, 0, 1))) faceZ(x, y, z, bz1, bx0, by0, bx1, by1, d.tiles.side, tint, sh0 * 0.64, liquid);
    }
  }
  function col(t, u, v, tint) { const c = tex(t, u, v); if (tint) { c[0] *= tint[0]; c[1] *= tint[1]; c[2] *= tint[2]; } return c; }
  function faceTop(x, y, z, u0, v0, u1, v1, h, t, tint, sh, liq) {
    const n = Math.ceil(S * 2 * Math.max(u1 - u0, v1 - v0)) + 2;
    for (let i = 0; i <= n * 2; i++) for (let j = 0; j <= n * 2; j++) {
      const u = u0 + (u1 - u0) * i / (n * 2), v = v0 + (v1 - v0) * j / (n * 2);
      const [px, py] = proj(x + u, y + h, z + v);
      plot(Math.floor(px), Math.floor(py), x + u + y + h + z + v, col(t, u * 16, v * 16, tint), sh, liq ? 0.7 : 1);
    }
  }
  function faceX(x, y, z, xf, y0, z0, y1, z1, t, tint, sh, liq) {
    const n = Math.ceil(S * 2) + 2;
    for (let i = 0; i <= n; i++) for (let j = 0; j <= n; j++) {
      const v = z0 + (z1 - z0) * i / n, yy = y0 + (y1 - y0) * j / n;
      const [px, py] = proj(x + xf, y + yy, z + v);
      plot(Math.floor(px), Math.floor(py), x + xf + y + yy + z + v, col(t, v * 16, (1 - yy) * 16, tint), sh, liq ? 0.7 : 1);
    }
  }
  function faceZ(x, y, z, zf, x0, y0, x1, y1, t, tint, sh, liq) {
    const n = Math.ceil(S * 2) + 2;
    for (let i = 0; i <= n; i++) for (let j = 0; j <= n; j++) {
      const u = x0 + (x1 - x0) * i / n, yy = y0 + (y1 - y0) * j / n;
      const [px, py] = proj(x + u, y + yy, z + zf);
      plot(Math.floor(px), Math.floor(py), x + u + y + yy + z + zf, col(t, u * 16, (1 - yy) * 16, tint), sh, liq ? 0.7 : 1);
    }
  }
  // crop to content
  let mnx = W, mny = Hh, mxx = 0, mxy = 0;
  for (let k = 0; k < W * Hh; k++) if (zb[k] > -1e9) { const x = k % W, y = (k / W) | 0; if (x < mnx) mnx = x; if (x > mxx) mxx = x; if (y < mny) mny = y; if (y > mxy) mxy = y; }
  mnx = Math.max(0, mnx - 8); mny = Math.max(0, mny - 8); mxx = Math.min(W - 1, mxx + 8); mxy = Math.min(Hh - 1, mxy + 8);
  const cw = mxx - mnx + 1, ch = mxy - mny + 1, out = new Uint8ClampedArray(cw * ch * 4);
  for (let y = 0; y < ch; y++) out.set(img.subarray(((y + mny) * W + mnx) * 4, ((y + mny) * W + mnx + cw) * 4), y * cw * 4);
  if (file) writePNG(file, cw, ch, out);
  return { w: cw, h: ch, data: out };
}
export function writePNG(file, w, h, rgba) {
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) { raw[y * (w * 4 + 1)] = 0; Buffer.from(rgba.buffer, rgba.byteOffset + y * w * 4, w * 4).copy(raw, y * (w * 4 + 1) + 1); }
  const crc = (buf) => { let c, crcT = []; for (let n = 0; n < 256; n++) { c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crcT[n] = c >>> 0; } let x = 0xffffffff; for (const b of buf) x = crcT[(x ^ b) & 255] ^ (x >>> 8); return (x ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  fs.writeFileSync(file, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 6 })), chunk('IEND', Buffer.alloc(0))]));
}
// the average colour of a block's top face (for top-down maps)
const AVG = new Map();
export function blockColour(id) {
  if (AVG.has(id)) return AVG.get(id);
  atlas(); const d = BLOCKS[id]; let c = [0, 0, 0];
  if (d && d.tiles) { let n = 0; for (let v = 0; v < 16; v += 2) for (let u = 0; u < 16; u += 2) { const t = tex(d.tiles.top ?? d.tiles.side, u, v); if (t[3] < 100) continue; c[0] += t[0]; c[1] += t[1]; c[2] += t[2]; n++; } if (n) c = c.map(v => v / n); const tint = d.tint || id === 2 || /leaves|grass/.test(d.name) ? [0.62, 0.92, 0.42] : null; if (tint) c = c.map((v, i) => v * tint[i]); }
  AVG.set(id, c); return c;
}
