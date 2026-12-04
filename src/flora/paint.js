// Flora paint kit: tiny colour + pixel helpers shared by every flora painter, and a local copy of
// each painter so tools (atlas proof sheet, voxel previews) can paint flora tiles without a canvas.
// Painter signature is the textures.js one: fn(img: Uint8ClampedArray(16*16*4), rng: () => [0,1)).
import { addPainter } from '../textures.js';
import { mulberry } from '../noise.js';
import { wasmCalm, wasmBarkRaw, wasmWoodPlanks, wasmBarkPlates, wasmWoodRings, wasmVineStrands } from '../core/texwasm.js';

export const FLORA_PAINTERS = {};   // texture name -> painter (only flora textures)
// Every flora painter is post-processed by calm(): Leif wants discrete, low-contrast natural tiles.
// logs (art direction 2026-11-29) are hand-painted with clear light / dark clusters and skip calm (it flattened them to mud)
const STRONG = /_leaves(_\d+)?$|^tuft_|^tallgrass_|^fern$|^bracken$|_bush$|_shrub$|^forest_floor|needle_floor|^ashen_tuft|^root_|^moss_carpet|^dry_litter|^twigs/;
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
    if (wasmCalm(img, k, wrap, step)) return;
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
    if (wasmBarkPlates(img, r, base, moss)) return;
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

// ---- bark kit (2026-11-29, Leif: "still hate this shitty log texture ... it could look 10x better with natural procedural
// generation and different"): one procedural painter per real bark type, every variant (name#k) a different seamless tile.
// Fields live on the 16x16 torus (wrap in x and y, so a trunk's grain runs unbroken up the column); light comes from the
// top-left (the right wall of a fissure catches it, the left wall falls into shadow); tones are a close 7-step ramp of
// the wood's own colour, cool in the shadows, warm in the lights. No orange knot eyes, no repeating stamps.
//   furrow  oak / maple / linden / willow / mahogany: thick corky ridges split by deep fissures that wander, fork and
//           rejoin into long diamonds; a few cross-checks; grey lichen in clumps
//   plated  pine / larch: irregular vertical plates (stretched cells) parted by black fissures, each plate its own
//           tone with a lit, flaking upper rim; the odd plate shed to the warm inner bark
//   scaly   spruce / fir: small rounded scales, each lit at its top-left, thin dark seams, a resin bead now and then
//   smooth  beech / kapok / cherry / bottlewood: smooth skin with soft mottling, faint ring wrinkles and lenticels
//           (horizontal on cherry), a pale lichen patch, rarely a branch-scar chevron
//   birch   birch / aspen / frostbirch: chalky white with soft grey shading, horizontal lenticel dashes, papery curls
//           with a warm underside, black fissured diamonds (aspen: dark 'eyes'), darker rough base patches
function torusNoise(r, g, gy = g) {   // smooth value noise with period 16 on both axes, g x gy lattice (gy < g: vertical streaks)
  const v = Float32Array.from({ length: g * gy }, () => r()), sm = t => t * t * (3 - 2 * t);
  return (x, y) => {
    const fx = (((x % 16) + 16) % 16) * g / 16, fy = (((y % 16) + 16) % 16) * gy / 16, ix = Math.floor(fx), iy = Math.floor(fy), tx = sm(fx - ix), ty = sm(fy - iy);
    const a = v[(iy % gy) * g + ix % g], b = v[(iy % gy) * g + (ix + 1) % g], c = v[((iy + 1) % gy) * g + ix % g], d = v[((iy + 1) % gy) * g + (ix + 1) % g];
    return (a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + d * tx) * ty;
  };
}
function barkTones(b, n = 7, lo = 0.36, hi = 1.22, cool = [26, 24, 36], warm = [236, 214, 176]) {
  const out = [];
  for (let k = 0; k < n; k++) {
    const t = k / (n - 1), f = lo + (hi - lo) * Math.pow(t, 0.9);
    let c = shade(b, f);
    if (t < 0.5) c = mix(c, cool, (0.5 - t) * 0.35); else c = mix(c, warm, (t - 0.5) * 0.12);
    out.push(c.map(v => Math.round(clamp(v))));
  }
  return out;
}
const wrapD = d => { d = Math.abs(d) % 16; return Math.min(d, 16 - d); };
// (R307, Leif: "Same texture and repeating") a bark side picks its variant per block UP the trunk too (world.js), so all
// variants of a bark must stack: the top and bottom rows come from one shared tile, feathered in raggedly over 2 more rows.
export function barkKit(style, base, o = {}) {
  const raw = barkRaw(style, base, o); let edge = null;
  return (img, r) => {
    raw(img, r);
    if (!edge) { edge = new Uint8ClampedArray(1024).fill(255); raw(edge, mulberry(0x5ea7 + style.length * 977 + Math.round(base[0] * 31 + base[1] * 7 + base[2]))); }
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      const d = Math.min(y, 15 - y);
      if (d === 0 || (d < 3 && (Math.imul(x * 31 + y * 131 + 7, 0x9e3779b1) >>> 29) >= 2 + d * 2)) { const i = (y * 16 + x) * 4; for (let c = 0; c < 4; c++) img[i + c] = edge[i + c]; }
    }
  };
}
function barkRaw(style, base, o) {
  let TN = null;
  return (img, r) => {
    if (wasmBarkRaw(img, r, style, base, o)) return;
    TN = TN || barkTones(base, 7, o.lo ?? 0.36, o.hi ?? 1.22);
    const T = new Float32Array(256);   // tone index (0..6, fractional) per pixel
    const at = (x, y) => (y & 15) * 16 + (x & 15);
    const low = torusNoise(r, 4), mid = torusNoise(r, 8), fib = torusNoise(r, 16, 2);   // fib: long vertical fibres
    const lichen = o.lichen ?? 0.5, put = (i, c) => px(img, i & 15, i >> 4, c);
    if (style === 'furrow') {
      // fissures: n wandering strands x_i(y) = c + a1 sin(2pi y/16 + p1) + a2 sin(4pi y/16 + p2); neighbours lean toward each
      // other so strands meet and part (long diamonds). Distance to the nearest strand gives the ridge profile.
      const n = 3 + (r() < 0.55 ? 1 : 0), S = [];
      for (let k = 0; k < n; k++) S.push([k * 16 / n + (r() - 0.5) * 2.2, (0.55 + r() * 1.05) * (k & 1 ? 1 : -1), r() * 6.283, 0.15 + r() * 0.45, r() * 6.283, 0.5 + r() * 0.55]);
      const fx = (s, y) => s[0] + s[1] * Math.sin(y / 16 * 6.283 + s[2]) + s[3] * Math.sin(y / 16 * 12.566 + s[4]);
      const checks = []; for (let k = 0, m = (r() * 3) | 0; k < m; k++) checks.push([(r() * 16) | 0, (r() * 16) | 0, 2 + ((r() * 3) | 0)]);
      for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
        let d = 9, side = 0, w = 0.6;
        for (const s of S) { const dx = x + 0.5 - fx(s, y + 0.5); const dd = wrapD(dx); if (dd < d) { d = dd; w = s[5]; side = ((dx % 16) + 24) % 16 - 8 > 0 ? 1 : -1; } }
        const ridge = Math.min(1, Math.max(0, (d - w) / 2.6));         // 0 in the fissure, 1 on the ridge crown
        let t = d < w ? 0.3 : 1.6 + ridge * 3.1 + (side > 0 && d < w + 1.2 ? 0.9 : 0) - (side < 0 && d < w + 1.2 ? 0.8 : 0);
        t += (fib(x, y) - 0.5) * 1.4 + (mid(x, y) - 0.5) * 0.5 + (low(x, y) - 0.5) * 0.9;
        T[at(x, y)] = t;
      }
      for (const [cx, cy, l] of checks) for (let q = 0; q < l; q++) { const i = at(cx + q, cy); if (T[i] > 2) { T[i] = 0.9; const j = at(cx + q, cy - 1); T[j] = Math.min(6, T[j] + 0.7); } }
    } else if (style === 'plated' || style === 'scaly') {
      const scaly = style === 'scaly', N = scaly ? 14 + ((r() * 6) | 0) : 6 + ((r() * 4) | 0), ax = scaly ? 1.15 : 1.9, ay = scaly ? 0.85 : 0.42;
      const P = []; for (let k = 0; k < N; k++) P.push([r() * 16, r() * 16, (r() - 0.5) * 1.6, r() < (o.shed ?? (scaly ? 0 : 0.12))]);
      for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
        let a = 99, b = 99, ia = 0, ox = 0, oy = 0;
        for (let k = 0; k < N; k++) {
          const p = P[k]; let dx = x + 0.5 - p[0]; dx -= Math.round(dx / 16) * 16; let dy = y + 0.5 - p[1]; dy -= Math.round(dy / 16) * 16;
          const dd = Math.sqrt(dx * dx * ax + dy * dy * ay);
          if (dd < a) { b = a; a = dd; ia = k; ox = dx; oy = dy; } else if (dd < b) b = dd;
        }
        const e = b - a, p = P[ia];
        let t;
        if (scaly ? e < 0.6 && oy > -0.4 : e < 0.7) t = scaly ? 0.9 : 0.15;     // fissure; scales: a dark crescent under each (shingles)
        else {
          t = 3.2 + p[2] + (scaly ? (-ox - oy) * 0.5 : -oy * 0.22 - ox * 0.12);  // lit toward the top-left of each plate / scale
          if (e < 1.5) t += scaly ? -0.5 : (oy < 0 ? 1.0 : -0.7);                   // plate rims: lit upper edge, shadowed lower
          if (p[3]) t += 1.2;                                                        // shed plate: pale inner bark
          t += (fib(x, y) - 0.5) * (scaly ? 0.5 : 1.0) + (mid(x, y) - 0.5) * 0.4;
        }
        T[at(x, y)] = t;
      }
      if (o.inner) for (let k = 0; k < 256; k++) if (T[k] > 4.6 && low(k & 15, k >> 4) > 0.62) T[k] = 7;   // warm flakes (7 = inner colour)
      if (scaly && r() < 0.35) { const i = at((r() * 16) | 0, (r() * 16) | 0); T[i] = 8; }                       // resin bead (8)
    } else if (style === 'birch') {
      const aspen = !!o.aspen;
      for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) T[at(x, y)] = 4.7 + (low(x, y) - 0.5) * 1.8 + (fib(x, y) - 0.5) * 0.5;
      // lenticels: thin horizontal dashes, dark with a lit lip underneath
      const nl = 4 + ((r() * 6) | 0);
      for (let k = 0; k < nl; k++) { const x0 = (r() * 16) | 0, y0 = (r() * 16) | 0, l = 2 + ((r() * (aspen ? 2 : 5)) | 0); for (let q = 0; q < l; q++) { T[at(x0 + q, y0)] = q === 0 || q === l - 1 ? 2.2 : 1.2; T[at(x0 + q, y0 + 1)] = Math.max(T[at(x0 + q, y0 + 1)], 5.4); } }
      // papery curls: a lighter strip with a warm shadow line (inner bark) below
      for (let k = 0, m = 1 + ((r() * 2) | 0); k < m; k++) { const x0 = (r() * 16) | 0, y0 = (r() * 16) | 0, l = 3 + ((r() * 4) | 0); for (let q = 0; q < l; q++) { T[at(x0 + q, y0)] = 6; T[at(x0 + q, y0 + 1)] = 7; } }
      // black fissured diamonds / eyes
      // (2026-11-30, Leif "repeating textures": the same black eye on every block read as a grid; birch now has one on
      // about a third of its tiles, smaller, charcoal rather than black, placed anywhere)
      for (let k = 0, m = aspen ? 1 + ((r() * 2) | 0) : (r() < 0.35 ? 1 : 0); k < m; k++) {
        const cx = (r() * 16) | 0, cy = (r() * 16) | 0, hw = aspen ? 2 : 1 + ((r() * 2) | 0), hh = aspen ? 1 : 2 + ((r() * 2) | 0);
        for (let dy = -hh; dy <= hh; dy++) { const w = Math.round(hw * (1 - Math.abs(dy) / (hh + 1)) + (aspen && dy === 0 ? 1 : 0)); for (let dx = -w; dx <= w; dx++) T[at(cx + dx, cy + dy)] = Math.abs(dx) === w || Math.abs(dy) === hh ? 1.8 : (dy === 0 || r() < 0.3 ? 0.6 : 1.1); }
      }
    } else {   // smooth
      const lent = o.lenticels ?? 0;
      // (Leif: "this shitty log texture ... could look 10x better with natural procedural generation"): the grain runs UP the
      // trunk (long fibre streaks and a few wandering creases, lit on their right wall), not square camouflage blotches
      for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) T[at(x, y)] = 3.5 + (low(x, 0) - 0.5) * 1.2 + (fib(x, y) - 0.5) * 1.5 + (mid(x, y) - 0.5) * 0.3;
      for (let k = 0, m = 3 + ((r() * 2) | 0); k < m; k++) {
        let x = Math.round(k * 16 / m + r() * 3); const y0 = (r() * 16) | 0, l = 7 + ((r() * 9) | 0);
        for (let q = 0; q < l; q++) { const end = q === 0 || q === l - 1; if (q % 4 === 3 && r() < 0.6) x += r() < 0.5 ? -1 : 1; T[at(x, y0 + q)] = end ? 2.4 : 1.4; T[at(x + 1, y0 + q)] += end ? 0.5 : 1.1; }
      }
      for (let k = 0, m = 2 + ((r() * 3) | 0); k < m; k++) { const x0 = (r() * 16) | 0, y0 = (r() * 16) | 0, l = 3 + ((r() * 5) | 0); for (let q = 0; q < l; q++) { T[at(x0 + q, y0)] -= 0.7; T[at(x0 + q, y0 + 1)] += 0.35; } }   // ring wrinkles
      for (let k = 0; k < lent; k++) { const x0 = (r() * 16) | 0, y0 = (r() * 16) | 0, l = 2 + ((r() * 3) | 0); for (let q = 0; q < l; q++) T[at(x0 + q, y0)] = 1.3; }
      if (r() < 0.22) { const cx = (r() * 16) | 0, cy = (r() * 16) | 0; for (let q = -3; q <= 3; q++) { T[at(cx + q, cy + (Math.abs(q) >> 1))] = 1.1; T[at(cx + q, cy + (Math.abs(q) >> 1) + 1)] += 0.5; } }   // branch scar chevron
    }
    // paint: tone ramp, then lichen / moss clumps on the ridges (2x2 cells, coherent)
    const inner = o.innerCol || mix(TN[4], [190, 110, 60], 0.45).map(Math.round), resin = [214, 160, 70, 255];
    for (let i = 0; i < 256; i++) {
      const t = T[i];
      if (t === 7) { put(i, inner); continue; }
      if (t === 8) { put(i, resin); continue; }
      const k = Math.max(0, Math.min(6, t)), k0 = Math.floor(k), f = k - k0;
      put(i, f < 0.5 || k0 === 6 ? TN[k0] : TN[k0 + 1]);
    }
    // natural colour drift (2026-12-01, Leif "bad texture ... unnatural without any variation", reports 173819 / 173844 /
    // 173857): a soft warm/cool hue wander and a value wander across the tile, different on every variant, so a trunk
    // is never one flat colour repeated block after block (pale barks get only the value part)
    if (o.drift !== 0) {
      const HN = torusNoise(r, 2), VN = torusNoise(r, 4), dr = o.drift ?? 1, pale = (TN[3][0] + TN[3][1] + TN[3][2]) / 3 > 150;
      const shift = (r() - 0.5) * 0.08;   // the variant's own small offset
      for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
        const i = at(x, y) * 4, w = (HN(x, y) - 0.5) * 0.34 * dr + shift, v = 1 + (VN(x, y) - 0.5) * 0.2 * dr;
        const hw = pale ? 0 : w;
        img[i] = Math.max(0, Math.min(255, img[i] * v * (1 + hw * 0.5)));
        img[i + 1] = Math.max(0, Math.min(255, img[i + 1] * v * (1 + hw * 0.12)));
        img[i + 2] = Math.max(0, Math.min(255, img[i + 2] * v * (1 - hw * 0.4)));
      }
    }
    if (lichen > 0) {
      const L = torusNoise(r, 4), M = torusNoise(r, 8), thr = 1 - 0.22 * lichen, lc = o.lichenCol || [124, 134, 112];
      for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
        const v = L(x, y) * 0.7 + M(x & 14, y & 14) * 0.3, i = at(x, y);
        if (v > thr && T[i] > 2.2) put(i, mix(lc, [img[i * 4], img[i * 4 + 1], img[i * 4 + 2]], (v - thr) < 0.04 ? 0.55 : 0.25).map(Math.round));
        else if (o.moss && T[i] < 1.2 && v > thr - 0.12) put(i, (y & 1) ? [52, 74, 38] : [62, 88, 44]);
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
    if (wasmWoodPlanks(img, r, base, o)) return;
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
    if (wasmWoodRings(img, r, ring, bark, o.light ?? 110)) return;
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
// A hanging vine tile (Leif: "vines should look a lot better and more natural"; the old strings of single pixels read as
// rows of the letter I): two woody stems that wander and meet themselves top to bottom (so a stack of blocks hangs as one),
// dense pointed leaves on both sides in three tones, and a shorter young shoot between them. ramp: [stem, dark, mid, light].
export function vineStrands(img, r, ramp, glow) {
  if (wasmVineStrands(img, r, ramp, glow)) return;
  const [STEM, D, M, L] = ramp, LEAF = [[[1, -1, L], [0, 0, M], [1, 0, M], [2, 0, D], [1, 1, D]], [[0, 0, M], [1, 0, L], [0, 1, D], [1, 1, M]]];
  const leaf = (x, y, side, k) => { for (const [dx, dy, c] of LEAF[k]) pxc(img, x + side * (dx + 1), y + dy, c); };
  const strand = (x0, y0, len, phase) => {
    const at = (y) => x0 + Math.round(Math.sin((y + phase) * Math.PI / 8) * 1.1);   // period 16: tiles vertically
    for (let y = y0; y < y0 + len; y++) pxc(img, at(y), y, STEM);
    let side = r() < 0.5 ? 1 : -1;
    for (let y = y0 + ((r() * 2) | 0); y < y0 + len - 1; y += 2 + ((r() * 2) | 0), side = -side) leaf(at(y), y, side, r() < 0.65 ? 0 : 1);
    if (len < 16) { pxc(img, at(y0 + len), y0 + len, L); pxc(img, at(y0 + len - 1) + 1, y0 + len - 1, M); }
  };
  strand(3 + ((r() * 2) | 0), 0, 16, (r() * 16) | 0);
  strand(11 + ((r() * 2) | 0), 0, 16, (r() * 16) | 0);
  strand(7 + ((r() * 2) | 0), 0, 6 + ((r() * 7) | 0), (r() * 16) | 0);
  if (glow) for (let k = 0, n = 0; k < 60 && n < 4; k++) { const x = (r() * 16) | 0, y = (r() * 16) | 0; if (img[(y * 16 + x) * 4 + 3]) { pxc(img, x, y, glow); n++; } }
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
