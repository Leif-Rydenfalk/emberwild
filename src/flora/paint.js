// Flora paint kit: tiny colour + pixel helpers shared by every flora painter, and a local copy of
// each painter so tools (atlas proof sheet, voxel previews) can paint flora tiles without a canvas.
// Painter signature is the textures.js one: fn(img: Uint8ClampedArray(16*16*4), rng: () => [0,1)).
import { addPainter } from '../textures.js';

export const FLORA_PAINTERS = {};   // texture name -> painter (only flora textures)
// Every flora painter is post-processed by calm(): Leif wants discrete, low-contrast natural tiles.
// logs (art direction 2026-11-29) are hand-painted with clear light / dark clusters and skip calm (it flattened them to mud)
const STRONG = /_leaves(_\d+)?$|^tuft_|^tallgrass_|^fern$|^bracken$|_bush$|_shrub$|_vine$|^forest_floor|needle_floor|^ashen_tuft|^root_|^moss_carpet|^dry_litter|^twigs/;
const MILD = /^flower_|^tall_|_planks$|^cattail|^rush|^lily|^frost_lichen|^desert_sage|^prickly/;
const SPRITE = /^tuft_|^tallgrass_|^fern$|^bracken$|^glowfern|^flower_|^tall_|_bush$|_shrub$|_vine$|^cattail|^rush|^ashen_tuft|^desert_sage|^prickly|^dead_bush/;
export function paint(name, fn) {
  if (FLORA_PAINTERS[name]) return name;
  const k = STRONG.test(name) ? 0.42 : MILD.test(name) ? 0.7 : 0;
  const f = k ? calm(fn, { k, wrap: !SPRITE.test(name) }) : fn;
  FLORA_PAINTERS[name] = f;
  addPainter(name, f);
  return name;
}

// ---- calm: 3-4 close tones per hue group, soft clusters, rare accents ------------------------
// Per hue group (blossoms, leaves, twigs stay separate): lightness is blurred with same-group
// neighbours (soft clusters instead of per-pixel speckle), compressed toward the group mean by k,
// and snapped to steps of ~5 L units (4 tones within +-0.075); only the ~4% most extreme pixels keep
// an accent tone at +-0.12. Saturation and hue are pulled toward the group mean as well.
function rgb2hsl(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2;
  if (mx === mn) return [0, 0, l];
  const d = mx - mn, s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
  const h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s, l];
}
export function calm(fn, { k = 0.45, wrap = true, step = 0.05 } = {}) {
  return (img, r, vk) => {
    fn(img, r, vk);
    const H = new Float32Array(256), S = new Float32Array(256), L = new Float32Array(256), G = new Int16Array(256).fill(-1);
    const sums = new Map();
    for (let i = 0; i < 256; i++) {
      if (img[i * 4 + 3] < 8) continue;
      const [h, s, l] = rgb2hsl(img[i * 4], img[i * 4 + 1], img[i * 4 + 2]);
      H[i] = h; S[i] = s; L[i] = l;
      const g = s < 0.12 ? 99 : Math.round(h / 36) % 10;
      G[i] = g;
      let a = sums.get(g); if (!a) sums.set(g, a = { n: 0, l: 0, s: 0, hx: 0, hy: 0 });
      a.n++; a.l += l; a.s += s; a.hx += Math.cos(h * Math.PI / 180) * s; a.hy += Math.sin(h * Math.PI / 180) * s;
    }
    for (const a of sums.values()) { a.l /= a.n; a.s /= a.n; a.h = Math.atan2(a.hy, a.hx) * 180 / Math.PI; }
    // soft clusters: blend with same-group neighbours
    const B = new Float32Array(256);
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      const i = y * 16 + x; if (G[i] < 0) continue;
      let t = L[i] * 2, n = 2;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        let X = x + dx, Y = y + dy;
        if (wrap) { X &= 15; Y &= 15; } else if (X < 0 || Y < 0 || X > 15 || Y > 15) continue;
        const j = Y * 16 + X; if (G[j] !== G[i]) continue;
        t += L[j]; n++;
      }
      B[i] = t / n;
    }
    // accent thresholds: the ~4% most extreme pixels per group keep a stronger tone
    for (const [g, a] of sums) {
      const dev = [];
      for (let i = 0; i < 256; i++) if (G[i] === g) dev.push(B[i] - a.l);
      dev.sort((p, q) => p - q);
      a.lo = dev[Math.floor(dev.length * 0.02)] ?? 0; a.hi = dev[Math.ceil(dev.length * 0.98) - 1] ?? 0;
    }
    for (let i = 0; i < 256; i++) {
      const g = G[i]; if (g < 0) continue;
      const a = sums.get(g), dev = B[i] - a.l;
      let l;
      if (a.n > 6 && (dev <= a.lo || dev >= a.hi) && Math.abs(dev) > 0.1) l = a.l + Math.sign(dev) * 0.12;   // rare accent
      else l = a.l + Math.max(-0.075, Math.min(0.075, Math.round(dev * k / step) * step + (dev * k > 0 ? 0.025 : -0.025)));
      const s2 = a.s + (S[i] - a.s) * 0.55;
      let dh = ((H[i] - a.h + 540) % 360) - 180;
      const c = hsl(g === 99 ? H[i] : a.h + dh * 0.5, s2, l);
      img[i * 4] = c[0]; img[i * 4 + 1] = c[1]; img[i * 4 + 2] = c[2];
    }
  };
}

// Art direction (README "Look", 2026-11-29): hand-painted bark. Vertical plates split by deep cool crevices that wander
// a pixel; each plate is lit from the left (warm 1 px rim), falls off to its shaded right edge, and breaks into segments
// with a lit top row and a shadowed bottom row. Six hue-shifted tones (violet-brown crevice .. warm honey rim) drawn
// from the given ramp's middle, so every wood family (oak, pine, duskwood, elder ...) gets the same readable language.
// moss (optional): a lichen / moss colour; a clump or two creeps up from the crevices. Hoisted: textures.js imports it
// through the textures <-> paint cycle.
function barkRamp(b) {
  const BARK_SHADOW = [38, 22, 44], BARK_LIGHT = [255, 214, 150], out = [];
  const f = [0.36, 0.62, 0.86, 1.08, 1.32, 1.58];
  for (let k = 0; k < 6; k++) {
    let c = shade(b, f[k]);
    if (k < 3) c = mix(c, BARK_SHADOW, (3 - k) * 0.12); else if (k > 3) c = mix(c, BARK_LIGHT, (k - 3) * 0.14);
    // a little extra chroma in the mids so the wood reads warm, not mud
    const L = (c[0] + c[1] + c[2]) / 3; c = c.map((v, i) => i < 3 ? clamp(L + (v - L) * 1.18) : v);
    out.push(c.map(Math.round));
  }
  return out;
}
// base: [r, g, b] (the wood's mid bark tone); moss: [r, g, b] or null
export function barkPlates(base, moss) {
  let B = null;   // built on first paint: this runs at textures.js load, before paint.js's consts exist
  return (img, r) => {
    B = B || barkRamp(base);
    // crevices: 4 columns, spacing 3..5 px, each wanders by a periodic offset (wraps at 16 down the trunk)
    const n = 4, xs = []; let x0 = (r() * 16) | 0;
    for (let k = 0; k < n; k++) { xs.push(x0); x0 += k === n - 1 ? 0 : 3 + ((r() * 2) | 0); }
    const span = xs[n - 1] - xs[0]; if (span > 13) xs[n - 1] = xs[0] + 13;
    const ph = xs.map(() => r() * 6.283), fq = xs.map(() => (r() < 0.5 ? 1 : 2));
    const cx = (k, y) => xs[k] + Math.round(Math.sin(y / 16 * 6.283 * fq[k] + ph[k]) * 0.9);
    // segment breaks per plate
    const brk = xs.map(() => { const s = new Set(); if (r() < 0.75) s.add((r() * 16) | 0); return s; });   // long plates: at most one crack per plate
    const tone = xs.map(() => (r() < 0.3 ? -1 : r() < 0.3 ? 1 : 0));
    for (let y = 0; y < 16; y++) {
      for (let k = 0; k < n; k++) {
        const a = cx(k, y), b = cx((k + 1) % n, y) + (k === n - 1 ? 16 : 0), w = Math.max(1, b - a - 1);
        px(img, a, y, B[0]);                                            // crevice
        for (let x = a + 1; x < b; x++) {
          const u = (x - a - 1) / Math.max(1, w - 1);
          let t = w === 1 ? 2 : u < 0.01 ? 4 : u > 0.99 ? 2 : u < 0.55 ? 3 : 3 - (((x + y * 3) & 3) === 0 ? 1 : 0);   // lit rim, body, shaded right edge
          if (brk[k].has(y)) t = 0;                                       // segment crack
          else if (brk[k].has((y + 15) & 15)) t = Math.min(5, t + 1);     // lit top row under the crack
          else if (brk[k].has((y + 1) & 15)) t = Math.max(1, t - 1);      // shadowed bottom row above it
          t = Math.max(0, Math.min(5, t + tone[k]));
          px(img, x, y, B[t]);
        }
      }
    }
    // a few warm glints on rims and one knot
    for (let q = 0; q < 3; q++) { const k = (r() * n) | 0, y = (r() * 16) | 0; px(img, cx(k, y) + 1, y, B[5]); }
    { const k = (r() * n) | 0, y = (r() * 16) | 0, x = cx(k, y) + 2; px(img, x, y, B[0]); px(img, x, y + 1, B[1]); px(img, x - 1, y, B[4]); px(img, x, y - 1, B[3]); }
    if (moss) {
      const M = [0.7, 0.95, 1.15, 1.4].map(f => shade(moss, f));
      for (let q = 0; q < 2; q++) {
        const k = (r() * n) | 0, y0 = (r() * 16) | 0, h = 2 + ((r() * 3) | 0);
        for (let s = 0; s < h; s++) { const x = cx(k, y0 + s); px(img, x, y0 + s, M[s === 0 ? 2 : 1]); px(img, x + 1, y0 + s, M[s === 0 ? 3 : 2]); if (s === h - 1) px(img, x - 1, y0 + s, M[0]); }
      }
    }
  };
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
