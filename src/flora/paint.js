// Flora paint kit: tiny colour + pixel helpers shared by every flora painter, and a local copy of
// each painter so tools (atlas proof sheet, voxel previews) can paint flora tiles without a canvas.
// Painter signature is the textures.js one: fn(img: Uint8ClampedArray(16*16*4), rng: () => [0,1)).
import { addPainter } from '../textures.js';

export const FLORA_PAINTERS = {};   // texture name -> painter (only flora textures)
// Every flora painter is post-processed by calm(): Leif wants discrete, low-contrast natural tiles.
// logs (art direction 2026-11-29) are hand-painted with clear light / dark clusters and skip calm (it flattened them to mud)
const STRONG = /_leaves(_\d+)?$|^tuft_|^tallgrass_|^fern$|^bracken$|_bush$|_shrub$|_vine$|^forest_floor|needle_floor|^ashen_tuft|^root_|^moss_carpet|^dry_litter|^twigs/;
const MILD = /^flower_|^tall_|^cattail|^rush|^lily|^frost_lichen|^desert_sage|^prickly/;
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

// Bark (Leif 2026-11-29: the plated bark "stands out the most; it's really disgusting" - a busy chocolate-chip / scale
// pattern with harsh light cells). Now calm, readable bark in the "realistic pixel" language: vertical fibrous grain in
// a few close dark tones (long streaks, never single-pixel speckle), sparse deep fissures that run most of the tile
// with a faint lit right wall, an occasional shallow cross-check, and a little moss in the fissures. Every strand wraps
// at 16 so a trunk reads as one continuous column. Same signature as before, so every wood family gets it.
// Hoisted: textures.js imports it through the textures <-> paint cycle (consts are read at paint time only).
function barkRamp(b) {
  const SH = [30, 20, 40], LI = [236, 200, 150], out = [];
  { const L0 = b[0] * 0.3 + b[1] * 0.59 + b[2] * 0.11; if (L0 > 90) b = shade(b, 90 / L0); }   // dark, aged wood: light barks sink (never flat orange)
  const f = [0.44, 0.62, 0.76, 0.88, 0.99, 1.1];   // close tones: the grain reads by value steps of ~12%, no harsh light cells
  for (let k = 0; k < 6; k++) {
    let c = shade(b, f[k]);
    if (k < 3) c = mix(c, SH, (3 - k) * 0.07); else if (k > 3) c = mix(c, LI, (k - 3) * 0.05);
    const L = (c[0] + c[1] + c[2]) / 3; c = c.map((v, i) => i < 3 ? clamp(L + (v - L) * 1.1) : v);
    out.push(c.map(Math.round));
  }
  return out;
}
// base: [r, g, b] (the wood's mid bark tone); moss: [r, g, b] or null
export function barkPlates(base, moss) {
  let B = null;
  return (img, r) => {
    B = B || barkRamp(base);
    const sm = t => t * t * (3 - 2 * t);
    // 1-D wrapping noise helpers
    const n1 = (g) => { const v = Array.from({ length: g }, () => r()); return (u) => { const f = u * g / 16, i = Math.floor(f), t = sm(f - i); return v[((i % g) + g) % g] * (1 - t) + v[(((i + 1) % g) + g) % g] * t; }; };
    const colTone = n1(8), sway = n1(2), swayAmp = 0.6 + r() * 0.6;
    // per column: a streak field along y (period 16, 2-4 segments) so strands brighten / darken in long runs
    const streak = Array.from({ length: 16 }, () => n1(2 + ((r() * 3) | 0)));
    const T = new Int8Array(256);
    for (let y = 0; y < 16; y++) {
      const off = Math.round((sway(y) - 0.5) * 2 * swayAmp);
      for (let x = 0; x < 16; x++) {
        const cx = (x - off + 16) & 15, c = colTone(cx), s = streak[cx](y);
        let t = c < 0.3 ? 2 : c < 0.66 ? 3 : 4;            // three strand tones
        if (s > 0.74) t++; else if (s < 0.24) t--;          // long lighter / darker runs
        T[y * 16 + x] = Math.max(1, Math.min(4, t));
      }
    }
    // fissures: 2-3 deep 1 px furrows, long, wandering a pixel; the right wall catches a little light, the left sinks
    const nf = 2 + (r() < 0.55 ? 1 : 0), used = [];
    for (let k = 0; k < nf; k++) {
      let x = (r() * 16) | 0; for (let t = 0; t < 6 && used.some(u => Math.min(Math.abs(u - x), 16 - Math.abs(u - x)) < 4); t++) x = (r() * 16) | 0;
      used.push(x);
      const y0 = (r() * 16) | 0, len = 9 + ((r() * 8) | 0);
      for (let s = 0; s < len; s++) {
        const y = (y0 + s) & 15, end = s === 0 || s === len - 1;
        const i = y * 16 + (x & 15);
        T[i] = end ? 1 : 0;
        if (!end) { const L = y * 16 + ((x - 1) & 15), Rr = y * 16 + ((x + 1) & 15); T[L] = Math.max(1, T[L] - 1); if (T[Rr] < 4 && T[Rr] > 0) T[Rr] = Math.min(4, T[Rr] + 1); }
        if (r() < 0.14) x += r() < 0.5 ? 1 : -1;
      }
    }
    // a shallow cross-check: a short horizontal dark notch with a lit row below (old bark splits across too)
    if (r() < 0.6) { const x0 = (r() * 16) | 0, y = (r() * 16) | 0, w = 2 + ((r() * 2) | 0); for (let q = 0; q < w; q++) { const i = y * 16 + ((x0 + q) & 15); if (T[i] > 0) T[i] = 1; const j = ((y + 1) & 15) * 16 + ((x0 + q) & 15); if (T[j] > 0 && T[j] < 4) T[j]++; } }
    for (let i = 0; i < 256; i++) px(img, i & 15, i >> 4, B[T[i]]);
    // moss: low, dark, desaturated clumps in the fissures (never bright green)
    if (moss) {
      const M = [shade(moss, 0.45), shade(moss, 0.58), shade(moss, 0.72)];
      for (let q = 0; q < 2; q++) {
        let x = used[(r() * used.length) | 0], y = (r() * 16) | 0; const h = 2 + ((r() * 3) | 0);
        for (let s = 0; s < h; s++) { px(img, x, y + s, M[s === 0 ? 2 : 1]); if (r() < 0.5) px(img, x + 1, y + s, M[0]); }
      }
    }
  };
}

// ---- wood kit (2026-11-29, Leif: "the wood texture and look is bad"): rich, dark, aged wood ----------------------
// woodPlanks: four boards (seams at rows 3, 7, 11, 15 so every block lines up) with a deep seam shadow and a lit top
// arris, per-board tone (some boards weathered darker), long horizontal grain runs in 3 close tones (no speckle), a
// darker grain line or two, an end joint per board with an iron nail head either side, a rare knot and a split along
// the grain. Each variant reshuffles joints, grain and knots. o: { light: luminance cap (birch / pale woods), glow }
function woodRamp(b, cap) {
  const L0 = b[0] * 0.3 + b[1] * 0.59 + b[2] * 0.11; if (L0 > cap) b = shade(b, cap / L0);
  const SH = [28, 18, 36], LI = [240, 206, 150], f = [0.42, 0.62, 0.76, 0.88, 1.0, 1.12], out = [];
  for (let k = 0; k < 6; k++) { let c = shade(b, f[k]); if (k < 3) c = mix(c, SH, (3 - k) * 0.09); else if (k > 3) c = mix(c, LI, (k - 3) * 0.05); const g = c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11; c = c.map((v, i) => i < 3 ? g + (v - g) * 0.86 : v); out.push(c.map(Math.round)); }
  return out;
}
export function woodPlanks(base, o = {}) {
  let W = null;
  return (img, r) => {
    W = W || woodRamp(base, o.light ?? 92);
    const sm = t => t * t * (3 - 2 * t);
    const n1 = (g) => { const v = Array.from({ length: g }, () => r()); return (u) => { const f = u * g / 16, i = Math.floor(f), t = sm(f - i); return v[((i % g) + g) % g] * (1 - t) + v[(((i + 1) % g) + g) % g] * t; }; };
    const T = new Int8Array(256), NAIL = [[34, 30, 34], [86, 82, 88]];
    const nails = [];
    for (let b = 0; b < 4; b++) {
      const y0 = b * 4, bt = r() < 0.25 ? -1 : r() < 0.2 ? 1 : 0, jx = (r() * 16) | 0;
      const rows = [n1(4), n1(3), n1(4)], line = r() < 0.7 ? [(r() * 3) | 0, (r() * 16) | 0, 4 + ((r() * 7) | 0)] : null;
      for (let ry = 0; ry < 3; ry++) for (let x = 0; x < 16; x++) {
        const g = rows[ry](x + ry * 3);
        let t = (g < 0.32 ? 2 : g < 0.68 ? 3 : 4) + bt;
        if (ry === 0) t++;                                     // lit top arris
        if (line && ry === line[0] && ((x - line[1] + 16) & 15) < line[2]) t--;   // a darker grain line
        T[(y0 + ry) * 16 + x] = Math.max(1, Math.min(5, t));
      }
      for (let x = 0; x < 16; x++) T[(y0 + 3) * 16 + x] = 0;   // seam
      // end joint: dark cut, the next board's end catches light; worn (lighter) ends, nail heads either side
      for (let ry = 0; ry < 3; ry++) { T[(y0 + ry) * 16 + jx] = 0; const k = (y0 + ry) * 16 + ((jx + 1) & 15); T[k] = Math.min(5, T[k] + 1); }
      if (o.nails !== false && r() < 0.45) nails.push([(jx + (r() < 0.5 ? 2 : -2)) & 15, y0 + 1]);
      // split along the grain
      if (r() < 0.35) { const sy = y0 + 1 + ((r() * 2) | 0), sx = (r() * 16) | 0, sl = 3 + ((r() * 4) | 0); for (let q = 0; q < sl; q++) { const k = sy * 16 + ((sx + q) & 15); if (T[k] > 0) T[k] = 1; } }
    }
    // a rare knot: dark heart, a darker ring of grain bent around it
    if (r() < 0.45) { const b = (r() * 4) | 0, x = (r() * 16) | 0, y = b * 4 + 1; for (const [dx, dy, t] of [[-1, 0, 2], [2, 0, 2], [0, -1, 2], [1, -1, 2], [0, 1, 2], [1, 1, 2], [0, 0, 1], [1, 0, 1]]) { const yy = y + dy; if ((yy & 3) !== 3) T[(yy & 15) * 16 + ((x + dx) & 15)] = t; } }
    for (let i = 0; i < 256; i++) px(img, i & 15, i >> 4, W[T[i]]);
    for (const [x, y] of nails) { px(img, x, y, NAIL[0]); px(img, x, y - 1 < 0 ? 15 : y - 1, W[Math.min(5, T[((y + 15) & 15) * 16 + x])]); px(img, x - 1, y, mix(W[2], NAIL[1], 0.5).map(Math.round)); }
    // grime: water-dark stains in broad zones
    { const g = n1(3), h = n1(2); for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { const v = g(x) * 0.6 + h(y) * 0.4; if (v < 0.3) { const i = (y * 16 + x) * 4; img[i] = img[i] * 0.86; img[i + 1] = img[i + 1] * 0.86; img[i + 2] = img[i + 2] * 0.9; } } }
    if (o.glow) for (let k = 0; k < 3; k++) px(img, (r() * 16) | 0, ((r() * 4) | 0) * 4 + 1, o.glow);
  };
}
// woodRings: log end grain. A dark bark rim (the bark's tones), a pale sapwood ring, close concentric growth rings that
// wobble, a darker heartwood core, a pith and a radial drying check or two.
export function woodRings(ring, bark, o = {}) {
  let Rr = null, Bk = null;
  return (img, r) => {
    Rr = Rr || woodRamp(ring, o.light ?? 110); Bk = Bk || barkRamp(bark);
    const ph = r() * 6.283, wob = 0.5 + r() * 0.6, cx = 7.5 + (r() - 0.5), cy = 7.5 + (r() - 0.5);
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      const dx = x - 7.5, dy = y - 7.5, m = Math.max(Math.abs(dx), Math.abs(dy));
      if (m > 6.6) { px(img, x, y, Bk[(x === 0 || y === 0) ? 3 : ((x * 5 + y * 3) % 3 === 0 ? 1 : 2)]); continue; }
      if (m > 5.6) { px(img, x, y, Rr[4]); continue; }              // sapwood
      const ex = x - cx, ey = y - cy, a = Math.atan2(ey, ex);
      const d = Math.max(Math.abs(ex), Math.abs(ey)) * 0.4 + Math.hypot(ex, ey) * 0.6 + Math.sin(a * 3 + ph) * wob * 0.35;
      let t = Math.floor(d * 0.9) % 2 ? 2 : 3;
      if (d < 2.6) t--;                                              // heartwood core
      if (d < 0.9) t = 0;                                            // pith
      px(img, x, y, Rr[Math.max(0, t)]);
    }
    for (let q = 0, n = r() < 0.75 ? 1 : 0; q < n; q++) {     // a drying check
      const a = r() * 6.283, l = 2 + ((r() * 2) | 0);
      for (let s = 3; s < 3 + l; s++) px(img, Math.round(cx + Math.cos(a) * s), Math.round(cy + Math.sin(a) * s), Rr[0]);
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
