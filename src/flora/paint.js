// Flora paint kit: tiny colour + pixel helpers shared by every flora painter, and a local copy of
// each painter so tools (atlas proof sheet, voxel previews) can paint flora tiles without a canvas.
// Painter signature is the textures.js one: fn(img: Uint8ClampedArray(16*16*4), rng: () => [0,1)).
import { addPainter } from '../textures.js';

export const FLORA_PAINTERS = {};   // texture name -> painter (only flora textures)
export function paint(name, fn) {
  if (FLORA_PAINTERS[name]) return name;
  FLORA_PAINTERS[name] = fn;
  addPainter(name, fn);
  return name;
}

export const clamp = v => v < 0 ? 0 : v > 255 ? 255 : v;
export function px(img, x, y, c) {
  x &= 15; y &= 15;                      // wrap: painters tile seamlessly
  const i = (y * 16 + x) * 4;
  img[i] = c[0]; img[i + 1] = c[1]; img[i + 2] = c[2]; img[i + 3] = c[3] ?? 255;
}
export function pxc(img, x, y, c) {      // clipped (no wrap), for sprites
  if (x < 0 || y < 0 || x > 15 || y > 15) return;
  const i = (y * 16 + x) * 4;
  img[i] = c[0]; img[i + 1] = c[1]; img[i + 2] = c[2]; img[i + 3] = c[3] ?? 255;
}
export function getpx(img, x, y) { const i = (((y & 15) * 16) + (x & 15)) * 4; return [img[i], img[i + 1], img[i + 2], img[i + 3]]; }
export function alphaAt(img, x, y) { if (x < 0 || y < 0 || x > 15 || y > 15) return 0; return img[(y * 16 + x) * 4 + 3]; }
export function clear(img) { for (let i = 0; i < img.length; i++) img[i] = 0; }
export const shade = (c, f) => [clamp(c[0] * f), clamp(c[1] * f), clamp(c[2] * f), c[3] ?? 255];
export const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t, 255];
// hue in [0,360), s/l in [0,1]
export function hsl(h, s, l, a = 255) {
  h = ((h % 360) + 360) % 360; s = Math.max(0, Math.min(1, s)); l = Math.max(0, Math.min(1, l));
  const k = n => (n + h / 30) % 12, q = s * Math.min(l, 1 - l);
  const f = n => l - q * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1));
  return [Math.round(f(0) * 255), Math.round(f(8) * 255), Math.round(f(4) * 255), a];
}
// shift a hsl triple: base = [h,s,l]
export const hs = (b, dh = 0, ds = 0, dl = 0) => hsl(b[0] + dh, b[1] + ds, b[2] + dl);

// outline: darken opaque pixels that border transparency (crisp pixel-art sprite edges)
export function outline(img, f = 0.7) {
  const a = new Uint8Array(256);
  for (let i = 0; i < 256; i++) a[i] = img[i * 4 + 3];
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    if (!a[y * 16 + x]) continue;
    const edge = (x > 0 && !a[y * 16 + x - 1]) || (x < 15 && !a[y * 16 + x + 1]) || (y < 15 && !a[(y + 1) * 16 + x]);
    if (edge) { const i = (y * 16 + x) * 4; img[i] *= f; img[i + 1] *= f; img[i + 2] *= f; }
  }
}
