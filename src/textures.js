// Procedural 16x16 pixel-art atlas. Every texture is painted in code from a seeded RNG, so the
// game ships no image files and a mod can add a texture by giving a painter.
// Art rules (v5): stylised pixel art. Each material uses a short hue-shifted ramp (cool shadows,
// warm highlights), features are deliberate pixel clusters (cells, bricks, boards, flecks) rather
// than per-pixel noise, light always comes from the top-left, and every block tiles seamlessly
// (all noise and cell fields wrap at 16). Items and tools get crisp dark outlines.
import { TEX, tex, BLOCKS, ITEMS } from './blocks.js';
import { mulberry, seedFromString } from './noise.js';
import { calm, barkPlates as barkPlatesRGB, barkKit, woodPlanks, woodRings, vineStrands } from './flora/paint.js';
import { ruggedFor, RUGGED_VARIANT } from './rugged_set.js';   // rugged masonry (cobble, bricks, roof slates): darker, damaged, 8 variants   // shared low-contrast post-process (hoisted fn, cycle-safe)
import { wasmVnoise, wasmFbm, wasmCells, wasmRelief, wasmRock, wasmFinish, wasmSealAlpha, wasmIconVibrance, wasmHarmonisePack, wasmLeafKit, wasmDirt, wasmAshlar, wasmCrack, wasmLeafUnder, wasmOreClusters } from './core/texwasm.js';
// licensed pack tiles (assets/textures/LICENSES.md) load on demand: loadTexturePack() below (src/texture_pack_data.js)

export const TILE = 16, COLS = 32;
// atlas rows (the atlas is COLS x ATLAS_ROWS tiles; v coordinates divide by this, u by COLS)
export const ATLAS_ROWS = 128;   // 2026-11-29: 64 -> 128 for 8 variants per masonry / log block (4096 tiles, 512 x 2048 px)
const painters = {};

function px(img, x, y, c) {
  if (x < 0 || y < 0 || x > 15 || y > 15) return;
  const i = (y * 16 + x) * 4;
  img[i] = c[0]; img[i + 1] = c[1]; img[i + 2] = c[2]; img[i + 3] = c[3] ?? 255;
}
const pxw = (img, x, y, c) => px(img, x & 15, y & 15, c);
const get = (img, x, y) => { const i = (((y & 15) << 4) | (x & 15)) * 4; return [img[i], img[i + 1], img[i + 2], img[i + 3]]; };
const clamp = v => v < 0 ? 0 : v > 255 ? 255 : v;
const shade = (c, f) => [clamp(c[0] * f), clamp(c[1] * f), clamp(c[2] * f), c[3] ?? 255];
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t, 255];
const hex = h => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16), 255];
const alpha = (c, a) => [c[0], c[1], c[2], a];
const clear = img => img.fill(0);
const lerp = (a, b, t) => a + (b - a) * t;
const sm = t => t * t * (3 - 2 * t);
const at = (x, y) => ((y & 15) << 4) | (x & 15);

// ---------- palettes ----------
const COOL = [34, 36, 78], WARM = [255, 236, 190];
// hue-shifted ramp dark -> light: shadows drift cool/blue, highlights drift warm/yellow
function ramp(base, n = 5, lo = 0.5, hi = 1.3, cool = COOL, warm = WARM) {
  if (typeof base === 'string') base = hex(base);
  const out = [];
  for (let k = 0; k < n; k++) {
    const t = k / (n - 1);
    let c = shade(base, lo + (hi - lo) * t);
    if (t < 0.5) c = mix(c, cool, (0.5 - t) * 0.42); else c = mix(c, warm, (t - 0.5) * 0.34);
    out.push(c.map(Math.round));
  }
  return out;
}
const R = (...h) => h.map(hex);
const pick = (rp, t) => rp[Math.max(0, Math.min(rp.length - 1, Math.floor(t * rp.length)))];

// ---------- wrapping fields ----------
function vnoise(r, gx, gy = gx) {
  const w = wasmVnoise(r, gx, gy); if (w) return w;
  const v = new Float32Array(gx * gy).map(() => r()), o = new Float32Array(256);
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    const fx = x * gx / 16, fy = y * gy / 16, ix = Math.floor(fx), iy = Math.floor(fy), tx = sm(fx - ix), ty = sm(fy - iy);
    const g = (a, b) => v[(b % gy) * gx + (a % gx)];
    o[y * 16 + x] = lerp(lerp(g(ix, iy), g(ix + 1, iy), tx), lerp(g(ix, iy + 1), g(ix + 1, iy + 1), tx), ty);
  }
  return o;
}
function fbm(r, specs = [[2, 2, 0.4], [4, 4, 0.35], [8, 8, 0.25]]) {
  const w = wasmFbm(r, specs); if (w) return w;
  const o = new Float32Array(256); let tw = 0;
  for (const [gx, gy, w] of specs) { const n = vnoise(r, gx, gy); for (let i = 0; i < 256; i++) o[i] += n[i] * w; tw += w; }
  for (let i = 0; i < 256; i++) o[i] /= tw;
  // stretch to roughly 0..1
  let mn = 1, mx = 0; for (const v of o) { mn = Math.min(mn, v); mx = Math.max(mx, v); }
  for (let i = 0; i < 256; i++) o[i] = (o[i] - mn) / (mx - mn || 1);
  return o;
}
// toroidal Voronoi: id, nearest and second-nearest distance per pixel
function cells(r, n, minD = 3) {
  const w = wasmCells(r, n, minD); if (w) return w;
  const pts = [];
  const td = (ax, ay, bx, by) => { let dx = Math.abs(ax - bx), dy = Math.abs(ay - by); dx = Math.min(dx, 16 - dx); dy = Math.min(dy, 16 - dy); return Math.hypot(dx, dy); };
  for (let tries = 0; pts.length < n && tries < 400; tries++) { const p = [r() * 16, r() * 16, r()]; if (pts.every(q => td(p[0], p[1], q[0], q[1]) >= minD)) pts.push(p); }
  const id = new Int16Array(256), d1 = new Float32Array(256), d2 = new Float32Array(256);
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    let a = 99, b = 99, k = 0;
    pts.forEach((p, j) => { const d = td(x + 0.5, y + 0.5, p[0], p[1]); if (d < a) { b = a; a = d; k = j; } else if (d < b) b = d; });
    id[y * 16 + x] = k; d1[y * 16 + x] = a; d2[y * 16 + x] = b;
  }
  return { id, d1, d2, pts, tone: pts.map(p => p[2]) };
}
// top-left light: positive where the surface rises away from the light
const lightOf = (H, x, y) => H[at(x, y)] - H[at(x - 1, y - 1)];
// quantise a height field onto a ramp with emboss lighting (no per-pixel noise)
function relief(img, H, rp, k = 1.6, c = 1, o = 0) {
  if (wasmRelief(img, H, rp, k, c, o)) return;
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) px(img, x, y, pick(rp, o + (H[at(x, y)] - 0.5) * c + 0.5 + lightOf(H, x, y) * k));
}
// a short random walk; calls f(x, y, step) for each pixel (wraps)
function walk(r, x, y, len, f, dirX = 1) {
  for (let s = 0; s < len; s++) { f(x & 15, y & 15, s); if (r() < 0.55) x += dirX; else y += r() < 0.7 ? 1 : -1; }
}
// engraved crack: dark line with a lit lower-right lip
function crack(img, r, dark, lip, n = 2, len = 6) {
  if (wasmCrack(img, r, dark, lip, n, len)) return;
  for (let k = 0; k < n; k++) walk(r, (r() * 16) | 0, (r() * 16) | 0, len + ((r() * 3) | 0), (x, y) => { pxw(img, x, y, dark); if (lip) { const c = get(img, x + 1, y + 1); if (c[0] + c[1] + c[2] > dark[0] + dark[1] + dark[2] + 30) pxw(img, x + 1, y + 1, lip); } }, r() < 0.5 ? 1 : -1);
}

// carved runes (3x5 glyphs): a dark groove with a lit lower-right lip, optional faint glow fill
const RUNES = [
  ['#.#', '##.', '#..', '##.', '#.#'], ['#..', '##.', '#.#', '#..', '#..'], ['.#.', '#.#', '.#.', '#.#', '#.#'],
  ['##.', '#.#', '##.', '#.#', '#.#'], ['#.#', '#.#', '.#.', '#.#', '#.#'], ['.#.', '###', '.#.', '.#.', '.#.'],
];
function carveRune(img, x0, y0, k, groove, lip, glow) {
  const g = RUNES[k % RUNES.length], on = (x, y) => g[y] && g[y][x] === '#';
  g.forEach((row, y) => [...row].forEach((ch, x) => { if (ch === '#' && !on(x + 1, y + 1)) pxw(img, x0 + x + 1, y0 + y + 1, lip); }));
  g.forEach((row, y) => [...row].forEach((ch, x) => { if (ch === '#') pxw(img, x0 + x, y0 + y, glow && (x + y) % 2 === 0 ? glow : groove); }));
}
// dressed stone with a chiselled (drafted) margin and tool marks: medieval ashlar, not a bevel panel
function ashlar(img, r, rp) {
  if (wasmAshlar(img, r, rp)) return;
  const H = fbm(r, [[4, 4, 0.6], [8, 8, 0.4]]);
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    const m = x === 0 || y === 0 || x === 15 || y === 15, d = x === 1 || y === 1;
    const tool = ((x * 3 + y * 5) % 11 === 0) ? -0.12 : 0;
    px(img, x, y, m ? rp[x === 15 || y === 15 ? 0 : 1] : pick(rp, (d ? 0.72 : 0.4 + H[at(x, y)] * 0.3) + tool));
  }
  for (let k = 0; k < 3; k++) { const x = 1 + ((r() * 14) | 0); px(img, x, 0, rp[2]); px(img, 0, x, rp[2]); }
}

// ---------- sprites ----------
const OUTLINE = [22, 16, 30];
// shade sprite edges toward the light and wrap it in a hue-keeping dark outline
function finish(img, o = {}) {
  const edge = o.edge ?? true, line = o.outline ?? true;
  if (wasmFinish(img, edge, line)) return;
  const a = (x, y) => x >= 0 && y >= 0 && x < 16 && y < 16 && img[((y << 4) | x) * 4 + 3] > 40;
  const src = new Uint8ClampedArray(img);
  const sg = (x, y) => { const i = ((y << 4) | x) * 4; return [src[i], src[i + 1], src[i + 2], src[i + 3]]; };
  if (edge) for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    if (!a(x, y)) continue;
    const c = sg(x, y);
    if (!a(x - 1, y) || !a(x, y - 1)) px(img, x, y, alpha(mix(shade(c, 1.14), WARM, 0.12), c[3]));
    else if (!a(x + 1, y) || !a(x, y + 1)) px(img, x, y, alpha(mix(shade(c, 0.78), COOL, 0.1), c[3]));
  }
  if (line) {
    const cur = new Uint8ClampedArray(img);
    const ca = (x, y) => x >= 0 && y >= 0 && x < 16 && y < 16 && cur[((y << 4) | x) * 4 + 3] > 40;
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      if (ca(x, y)) continue;
      let nb = null;
      for (const [dx, dy] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) if (ca(x + dx, y + dy)) { const i = (((y + dy) << 4) | (x + dx)) * 4; nb = [cur[i], cur[i + 1], cur[i + 2]]; break; }
      if (nb) px(img, x, y, mix(shade(nb, 0.42), OUTLINE, 0.38));   // gentle outline: a deep shade of the neighbour, never pure black
    }
  }
}
function itemShape(pattern, cols, o) {
  return (img) => {
    clear(img);
    pattern.forEach((row, y) => [...row].forEach((ch, x) => { if (cols[ch]) px(img, x, y, cols[ch]); }));
    finish(img, o);
  };
}
// a lit sphere-ish lump with optional spots and a specular glint
function blob(col, spots, rx = 5.2, ry = 5) {
  const rp = ramp(col, 5, 0.5, 1.35);
  return (img, r) => {
    clear(img);
    for (let y = 1; y < 15; y++) for (let x = 1; x < 15; x++) {
      const nx = (x + 0.5 - 8) / rx, ny = (y + 0.5 - 8.2) / ry, d = nx * nx + ny * ny;
      if (d >= 1) continue;
      const nz = Math.sqrt(1 - d), lit = (-nx * 0.55 - ny * 0.6 + nz * 0.6);
      px(img, x, y, pick(rp, 0.15 + lit * 0.75));
    }
    if (spots) for (let k = 0; k < 4; k++) { const x = 5 + ((r() * 6) | 0), y = 6 + ((r() * 5) | 0); px(img, x, y, spots); if (r() < 0.5) px(img, x + 1, y, shade(spots, 0.85)); }
    px(img, 5, 5, mix(rp[4], [255, 255, 255], 0.6));
    finish(img, { edge: false });
  };
}

// ---------- materials ----------
// near-neutral ramps for tinted tiles (multiplied by a biome colour in the shader); slight cool
// shadows / warm highlights survive the multiply so the hue shift is kept after tinting
const NEUTRAL = Ls => Ls.map((L, k) => { const t = k / (Ls.length - 1); return [L * (0.9 + 0.14 * t), L, L * (1.08 - 0.22 * t)].map(v => Math.round(clamp(v))).concat(255); });
// 2026-12-03 (Leif: "grass is not saturated enough", "foliage grass merges with the grass block"): the block's blades are painted
// deeper and more saturated (less red / blue), the loose tall grass warmer and yellower, so the tuft stands apart from the turf
const N_GRASS = NEUTRAL([136, 149, 161, 173, 186, 204]).map(c => [Math.round(c[0] * 0.88), c[1], Math.round(c[2] * 0.9), 255]);
// leaves (art direction 2026-11-29): a wide value range so the bunches read as clear lit / shaded clusters
const N_LEAF = NEUTRAL([58, 88, 124, 166, 214]);
const N_LEAF_LIGHT = NEUTRAL([86, 120, 156, 194, 234]);
const N_LEAF_DARK = NEUTRAL([46, 70, 100, 136, 178]);
const N_PLANT = NEUTRAL([128, 146, 164, 184]);
const PAL = {
  stone: R('#3a3d4c', '#565a68', '#71757f', '#8a8e96', '#a6a8aa', '#c4c2b8'),
  dirt: R('#5a3923', '#664128', '#72492d', '#7e5132', '#8a5a38', '#9a6742'),
  grass: R('#1d5034', '#2c7232', '#3f9634', '#58b93a', '#7fd548', '#b4ea6a'),
  sand: R('#b48d5a', '#cfac6c', '#e2c47e', '#efd890', '#f8e8ae', '#fff6d2'),
  snow: R('#9cb0d8', '#c4d4ee', '#dfe9f8', '#f2f7fd', '#ffffff'),
  oak: ramp('#b07d46', 6, 0.72, 1.12),
  oakBark: ramp('#6e4a2a', 5, 0.8, 1.15),
  dusk: R('#1c1c2a', '#2a2a3a', '#3a3a4c', '#4c4b5e', '#625f70'),
};

function rock(rp, o = {}) {
  return (img, r) => {
    if (wasmRock(img, r, rp, o)) return;
    const H = fbm(r, o.aniso ? [[2, 1, 0.3], [4, 2, 0.4], [8, 4, 0.3]] : [[2, 2, 0.3], [4, 4, 0.45], [8, 8, 0.25]]);
    // a few chunky inset pebbles so the face has readable clusters
    const C = cells(r, o.cells ?? 6, 4.5);
    for (let i = 0; i < 256; i++) { const e = C.d2[i] - C.d1[i]; H[i] = H[i] * 0.6 + (e < 0.7 ? 0 : 0.25 + C.tone[C.id[i]] * 0.35) * (o.cellW ?? 0.4); }
    relief(img, H, rp, o.k ?? 2.2, o.c ?? 1.7, o.o ?? 0);
    if (o.cracks) crack(img, r, rp[0], rp[Math.min(rp.length - 1, 3)], o.cracks, 5);
  };
}
// Stone (art direction 2026-11-29, Leif: "like Minecraft but more realistic; our own art"): broad soft tonal zones in
// three steps (no per-pixel noise), embossed from the top-left; then believable material detail inside the grid: pores
// (a dark pit with a lit lower-right wall), chipped facets (a lit 2x2 face with a dark lower lip), a faint stratum line
// and one hairline crack. rp: 6 tones dark .. light (cool shadows, warm lights).
function stoneP(rp) {
  return (img, r) => {
    const H = fbm(r, [[2, 2, 0.45], [4, 4, 0.4], [8, 8, 0.15]]);
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      const h = H[at(x, y)], L = lightOf(H, x, y);
      let t = h < 0.33 ? 2 : h < 0.68 ? 3 : 4;                 // three broad zones
      if (L > 0.1) t++; else if (L < -0.1) t--;                  // embossed rims of the zones
      px(img, x, y, rp[Math.max(2, Math.min(5, t))]);
    }
    // a faint stratum: a wavy 1 px darker line across the face (wraps)
    { const y0 = (r() * 16) | 0, ph = r() * 6.283; for (let x = 0; x < 16; x++) { const y = y0 + Math.round(Math.sin(x / 16 * 6.283 + ph)); const c = get(img, x, y); if (r() < 0.8) pxw(img, x, y, mix(c, rp[1], 0.55).map(Math.round)); } }
    // pores
    for (let k = 0, n = 4 + ((r() * 3) | 0); k < n; k++) { const x = (r() * 16) | 0, y = (r() * 16) | 0; pxw(img, x, y, rp[1]); pxw(img, x + 1, y + 1, rp[4]); }
    // chipped facets
    for (let k = 0, n = 2 + ((r() * 2) | 0); k < n; k++) {
      const x = (r() * 16) | 0, y = (r() * 16) | 0;
      pxw(img, x, y, rp[5]); pxw(img, x + 1, y, rp[4]); pxw(img, x, y + 1, rp[4]); pxw(img, x + 1, y + 1, rp[3]);
      pxw(img, x + 2, y + 1, rp[1]); pxw(img, x + 1, y + 2, rp[1]); pxw(img, x + 2, y + 2, rp[0]);
    }
    crack(img, r, rp[0], rp[4], 1, 5);
  };
}
function flecks(img, r, rp, n, size = 2) { // deliberate 2-3 px flecks with a lit corner
  for (let k = 0; k < n; k++) {
    const x = (r() * 16) | 0, y = (r() * 16) | 0;
    pxw(img, x, y, rp[1]); if (size > 1) { pxw(img, x + 1, y, rp[0]); pxw(img, x, y - 1, rp[2]); }
  }
}
// ore clusters: lit top-left, dark bottom-right, embedded shadow in the host rock, one glint
// ore veins: chunky hand-shaped clusters (classic readable silhouette), lit top-left, dark lower-right,
// a dark rim cut into the host rock and one glint; placement wraps so tiles stay seamless.
const VEIN_SHAPES = [
  ['.##', '###', '##.'], ['##.', '###', '.##'], ['###', '##.'], ['.#.', '###', '##.'], ['##', '###', '.#'],
  ['#..', '###', '.##'], ['.##', '##.'], ['##', '##'], ['.###', '###.'], ['##.', '.##', '.#.'],
];
function oreClusters(img, r, rp, n = 4, sz = 5, glint = true) {
  const wp = wasmOreClusters(img, r, rp, n, sz, glint);
  if (wp) return wp;
  const pts = [];
  for (let tries = 0; pts.length < n && tries < 120; tries++) {
    const cx = (r() * 16) | 0, cy = (r() * 16) | 0;
    if (pts.every(([a, b]) => { const dx = Math.min(Math.abs(a - cx), 16 - Math.abs(a - cx)), dy = Math.min(Math.abs(b - cy), 16 - Math.abs(b - cy)); return dx + dy >= 6; })) pts.push([cx, cy]);
  }
  for (const [cx, cy] of pts) {
    const small = sz < 5, shape = VEIN_SHAPES[small ? 6 + ((r() * 2) | 0) : (r() * VEIN_SHAPES.length) | 0], fx = r() < 0.5, fy = r() < 0.3;
    const m = new Set(), H = shape.length, W = shape[0].length;
    shape.forEach((row, y) => [...row].forEach((ch, x) => { if (ch === '#') m.add(at(cx + (fx ? W - 1 - x : x), cy + (fy ? H - 1 - y : y))); }));
    const has = (x, y) => m.has(at(x, y));
    // rim: darken the host rock around the vein, deeper below/right than above/left
    for (const k of m) { const X = k & 15, Y = k >> 4; for (const [dx, dy, f] of [[1, 0, 0.6], [0, 1, 0.6], [1, 1, 0.66], [-1, 0, 0.8], [0, -1, 0.8]]) if (!has(X + dx, Y + dy)) pxw(img, X + dx, Y + dy, shade(get(img, X + dx, Y + dy), f)); }
    let first = null;
    for (const k of m) {
      const X = k & 15, Y = k >> 4, lit = !has(X - 1, Y) || !has(X, Y - 1), dk = !has(X + 1, Y) || !has(X, Y + 1);
      pxw(img, X, Y, rp.glossy ? (lit ? rp[2] : dk ? rp[0] : rp[1]) : lit && !dk ? rp[2] : dk && !lit ? rp[0] : rp[1]);
      if (lit && !dk && (!first || X + Y < first[0] + first[1])) first = [X, Y];
    }
    if (glint && first) pxw(img, first[0], first[1], rp[3]);
  }
  return pts;
}
const oreRamp = col => { const c = typeof col === 'string' ? hex(col) : col; return [mix(shade(c, 0.55), COOL, 0.2), c, mix(shade(c, 1.25), WARM, 0.25), [255, 255, 245, 255]].map(v => v.map(Math.round)); };
const COAL = R('#141418', '#2a2a32', '#44444e', '#70707e');
const ORE_RAMPS = {
  coal: R('#141418', '#2a2a32', '#44444e', '#70707e'), iron: R('#7e5038', '#c08a64', '#e2b48c', '#fadcbe'),
  gold: R('#9a5e0a', '#e0a01c', '#ffd448', '#fff4b4'), copper: R('#7e3a1c', '#c86a40', '#ec9466', '#ffd2b0'),
};
const VERDI = R('#2a6a58', '#46a084', '#7ccaae');
function oreOn(baseName, col, n = 5) {
  const rp = col === 'coal' && baseName !== 'stone' ? Object.assign(R('#060608', '#121216', '#6e6e86', '#d0d0e0'), { glossy: true }) : ORE_RAMPS[col] || oreRamp(col);   // glossier coal on dark hosts
  return (img, r) => {
    painters[baseName](img, r);
    const pts = oreClusters(img, r, rp, n, 6);
    if (col === 'copper') for (const [x, y] of pts) if (r() < 0.75) { pxw(img, x + 1, y + 1, VERDI[1]); if (r() < 0.5) pxw(img, x + 2, y + 1, VERDI[0]); }
  };
}
function ore(base, col) { return oreOn('stone', col); }

function dirtP(rp = PAL.dirt, pebbles = true) {
  // 2026-12-03 (Leif: "the texture obviously repeats"): soil with almost no broad blobs (those are what the eye
  // locks onto when a 16 px tile repeats) and the character in fine grain: a tight fbm, per-pixel jitter, small
  // dark clods with a lit lip, grit, roots and a few stones. Wrapping, so blocks tile without a seam.
  return (img, r) => {
    if (wasmDirt(img, r, rp, pebbles)) return;
    const H = fbm(r, [[2, 2, 0.1], [4, 4, 0.3], [8, 8, 0.6]]), n = rp.length;
    const t = new Float32Array(256);
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      const i = at(x, y); t[i] = 0.46 + (H[i] - 0.5) * 0.5 + lightOf(H, x, y) * 0.55 + (r() - 0.5) * 0.3;
    }
    // clods: a 2x2 dark mass with a lit upper-left lip and a deeper shadow lower-right
    for (let k = 0, m = 5 + ((r() * 3) | 0); k < m; k++) {
      const x = (r() * 16) | 0, y = (r() * 16) | 0;
      t[at(x, y)] += 0.3; t[at(x + 1, y)] -= 0.05; t[at(x, y + 1)] -= 0.05; t[at(x + 1, y + 1)] -= 0.3; t[at(x + 2, y + 1)] -= 0.12; t[at(x + 1, y + 2)] -= 0.12;
    }
    for (let i = 0; i < 256; i++) px(img, i & 15, i >> 4, rp[Math.max(0, Math.min(n - 1, Math.floor(t[i] * n)))]);
    // a root fibre (pale, curved, 4-6 px) in about a third of the tiles
    if (r() < 0.34) { let x = (r() * 16) | 0, y = (r() * 16) | 0; const dx = r() < 0.5 ? 1 : -1; for (let s = 0, L = 4 + ((r() * 3) | 0); s < L; s++) { pxw(img, x, y, mix(rp[n - 2], [190, 160, 118], 0.35).map(Math.round)); pxw(img, x, y + 1, rp[0]); x += dx; if (r() < 0.5) y += r() < 0.5 ? 1 : -1; } }
    if (pebbles) for (let k = 0, m = 1 + ((r() * 2) | 0); k < m; k++) {
      const x = (r() * 16) | 0, y = (r() * 16) | 0;   // a small stone: lit top-left, shadow below-right
      pxw(img, x, y, hex('#b0a08c')); pxw(img, x + 1, y, hex('#8a7a68')); pxw(img, x, y + 1, hex('#7a6a58')); pxw(img, x + 1, y + 1, hex('#3e3024'));
    }
    for (let k = 0; k < 5; k++) pxw(img, (r() * 16) | 0, (r() * 16) | 0, rp[n - 1]);   // grit
  };
}
function turfTop(rp) {
  return (img, r) => {
    const H = fbm(r, [[2, 2, 0.3], [4, 4, 0.4], [8, 8, 0.3]]);
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) px(img, x, y, pick(rp, 0.1 + H[at(x, y)] * 0.72 + lightOf(H, x, y) * 1.4));
    // blade tufts: short vertical strokes, bright tip, dark root
    for (let k = 0; k < 16; k++) { const x = (r() * 16) | 0, y = (r() * 16) | 0; pxw(img, x, y, rp[rp.length - 1]); pxw(img, x, y + 1, rp[rp.length - 2]); pxw(img, x, y + 2, rp[1]); }
  };
}
// grass seen from above: many short blades (dark root -> light tip) over a shadowed floor, drawn
// back-to-front so nearer blades overlap; each variant leans its blades a little differently
function grassBlades(rp) {
  return (img, r) => {
    const N = vnoise(r, 4), C = vnoise(r, 8);
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) px(img, x, y, rp[N[at(x, y)] > 0.45 ? 2 : N[at(x, y)] > 0.12 ? 1 : 0]);
    const lean = r() < 0.4 ? 0 : r() < 0.5 ? 1 : -1, blades = [];
    for (let k = 0; k < 60; k++) blades.push([(r() * 16) | 0, (r() * 16) | 0, 3 + ((r() * 3) | 0), lean && r() < 0.6 ? lean : r() < 0.15 ? (r() < 0.5 ? -1 : 1) : 0]);
    blades.sort((a, b) => a[1] - b[1]);
    for (const [x0, y0, len, dx] of blades) {
      const lit = C[at(x0, y0)] > 0.78 ? 1 : 0, shade0 = C[at(x0, y0)] < 0.3 ? -1 : 0;
      for (let s = 0; s < len; s++) {
        const t = s / (len - 1), x = x0 + Math.round(dx * s * 0.5), y = y0 - s;
        pxw(img, x, y, rp[Math.max(1, Math.min(5, 2 + Math.round(t * 2) + shade0 + (s === len - 1 ? lit : 0)))]);
      }
    }
  };
}
// irregular overhang of grass blades over the top of a side face, with a soft shadow into the
// block below. tint: multiply (baked tile) or null (neutral overlay). shadow(x, y) darkens below.
function grassFringe(img, r, rp, tint, shadow) {
  const col = c => tint ? [clamp(c[0] * tint[0]), clamp(c[1] * tint[1]), clamp(c[2] * tint[2]), 255] : c;
  const M = new Uint8Array(256), N = vnoise(r, 4, 1);
  for (let x = 0; x < 16; x++) {
    const h = 2 + ((N[x] * 2.2) | 0) + (r() < 0.35 ? 1 : 0);
    for (let y = 0; y < h; y++) { px(img, x, y, col(rp[y === 0 ? ((x * 5) % 7 ? 4 : 5) : y === h - 1 ? 2 : 3 + (((x * 3 + y) % 5) === 0 ? 1 : 0)])); M[at(x, y)] = 1; }
  }
  // a few short hanging tufts, darker as they curl under
  for (let k = 0; k < 5; k++) {
    let x = (r() * 16) | 0; const len = 1 + ((r() * 2) | 0);
    let y = 0; while (y < 15 && M[at(x, y)]) y++;
    for (let s = 0; s < len; s++, y++) { px(img, x & 15, y, col(rp[2 - (s >> 1)])); M[at(x, y)] = 1; }
  }
  for (let x = 0; x < 16; x++) { let y = 0; while (y < 15 && M[at(x, y)]) y++; shadow(x, y, 0.8); shadow(x, y + 1, 0.92); }
}
// side of a turf block: base below, top material hanging over with drips and a shadow lip
function turfSide(top, h0 = 3, baseName = 'dirt') {
  const rp = Array.isArray(top) && Array.isArray(top[0]) ? top : ramp(top, 5, 0.55, 1.3);
  return (img, r) => {
    painters[baseName](img, r);
    const hs = []; for (let x = 0; x < 16; x++) hs.push(h0 + ((r() * 2) | 0) + (r() < 0.18 ? 2 + ((r() * 2) | 0) : 0));
    for (let x = 0; x < 16; x++) {
      const h = hs[x];
      for (let y = 0; y < h; y++) px(img, x, y, y === 0 ? rp[rp.length - 1] : y === h - 1 ? rp[1] : pick(rp, 0.35 + ((x * 7 + y * 3) % 5) * 0.1 - y * 0.03));
      px(img, x, h, shade(get(img, x, h), 0.62));
    }
  };
}
// sand (2026-11-30, Leif: "sand is ugly ... make it more natural, look different and better and more detailed"): a fine
// grain of single-pixel quartz and mineral grains over soft dune mottling, on a close 7-step ramp of the sand's own colour
// (no near-white, no pink shells), so a beach reads as one calm surface from afar and as grains up close. Each variant
// (vk) is its own seamless tile: plain grain, soft wind ripples (wavy bands lit on the crest, wrap at 16), rain pits /
// dimples, a dusting of darker heavy-mineral grains. o.wet: wet shore sand (darker, cooler, smoother, a few sheen grains).
function sandP(base, o = {}) {
  // warm ramp: shadows sink toward umber, not blue (the shared cool ramp turned sand grey)
  const b0 = hex8(base), T = [];
  for (let k = 0; k < 7; k++) { const f = (o.wet ? 0.62 : 0.82) + k * (o.wet ? 0.045 : 0.045), c = shade(b0, f); T.push(mix(c, o.wet ? [70, 66, 62] : [138, 98, 58], Math.max(0, 3 - k) * 0.06).map(Math.round)); }
  const mineral = o.mineral || [[96, 88, 80, 255], [70, 62, 58, 255], [128, 92, 64, 255]];
  return (img, r, vk = 0) => {
    const N = fbm(r, [[2, 2, 0.08], [4, 4, 0.3], [8, 8, 0.62]]), D = vnoise(r, 4);   // 2026-12-03: no broad blobs, they made the tile's repeat obvious
    const kind = o.wet ? 0 : [0, 1, 0, 2, 1, 3, 0, 2][vk & 7];   // 0 plain, 1 ripples, 2 pits, 3 mineral dusting
    const cyc = 2 + ((r() * 2) | 0), amp = 1 + r() * 1.6, ph = r() * 6.283, lean = r() < 0.5 ? 1 : -1;
    const t = new Float32Array(256);
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      const i = at(x, y), g = r();
      let v = 3.2 + (N[i] - 0.5) * (o.wet ? 0.9 : 0.95) + lightOf(N, x, y) * 1.5;
      v += g < 0.1 ? -1 : g > 0.93 ? 0.9 : (g - 0.5) * (o.wet ? 0.35 : 0.7);   // grains: most pixels jitter, a few step a whole tone
      if (kind === 1) {   // wind ripples: crest lit (top-left light), lee in shade, a thin dark trough
        const p = 6.283 * (cyc * y + lean * amp * Math.sin(6.283 * x / 16 + ph)) / 16, s = Math.sin(p);
        v += s * 0.55 + (Math.cos(p) > 0.88 ? -0.6 : 0) + (D[i] - 0.5) * 0.4;
      }
      t[i] = v;
    }
    if (kind === 2) for (let k = 0, m = 3 + ((r() * 3) | 0); k < m; k++) {   // rain pits: shaded on the upper-left lip, lit lower-right rim
      const x = (r() * 16) | 0, y = (r() * 16) | 0;
      t[at(x, y)] -= 1.4; t[at(x + 1, y)] -= 0.6; t[at(x, y + 1)] -= 0.6; t[at(x + 1, y + 1)] += 0.8;
    }
    for (let i = 0; i < 256; i++) px(img, i & 15, i >> 4, T[Math.max(0, Math.min(6, Math.round(t[i])))]);
    // heavy-mineral grains (dark, single pixels) and quartz glints (light, single pixels), never in clumps
    const nm = (kind === 3 ? 12 : 4) + ((r() * 3) | 0);
    for (let k = 0; k < nm; k++) { const x = (r() * 16) | 0, y = (r() * 16) | 0; pxw(img, x, y, mix(get(img, x, y), mineral[(r() * mineral.length) | 0], o.wet ? 0.35 : 0.42).map(Math.round)); }
    for (let k = 0, m = o.wet ? 5 : 3; k < m; k++) { const x = (r() * 16) | 0, y = (r() * 16) | 0; pxw(img, x, y, o.wet ? mix(T[6], [214, 226, 232], 0.5).map(Math.round) : T[6]); }
  };
}
function gravelP(rps) {
  return (img, r) => {
    const C = cells(r, 16, 3);
    const H = new Float32Array(256);
    for (let i = 0; i < 256; i++) { const e = C.d2[i] - C.d1[i]; H[i] = e < 0.6 ? 0 : Math.min(1, 0.35 + e * 0.25); }
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      const i = at(x, y), rp = rps[Math.floor(C.tone[C.id[i]] * rps.length)];
      px(img, x, y, H[i] === 0 ? rps[0][0] : pick(rp, 0.2 + H[i] * 0.45 + lightOf(H, x, y) * 1.3 + C.tone[C.id[i]] * 0.1));
    }
  };
}
function cobbleP(rp, n = 7, minD = 4.6, mortar) {
  return (img, r) => {
    const C = cells(r, n, minD), N = fbm(r, [[4, 4, 0.5], [8, 8, 0.5]]);
    const H = new Float32Array(256);
    for (let i = 0; i < 256; i++) { const e = C.d2[i] - C.d1[i]; H[i] = e < 1.05 ? 0 : 0.4 + Math.min(1, (e - 1) / 3) * 0.35 + C.tone[C.id[i]] * 0.15 + N[i] * 0.12; }
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      const i = at(x, y);
      px(img, x, y, H[i] === 0 ? (mortar ? pick(mortar, 0.3 + lightOf(H, x, y)) : rp[0]) : pick(rp, 0.05 + H[i] * 0.9 + lightOf(H, x, y) * 1.4));
    }
  };
}
// bricks with per-brick tone, bevel light from the top-left and sunk mortar
// classic readable cobble: rounded stones domed toward the top-left light, a mid-dark (never black) mortar,
// stones never near-white, so it survives the screen grade (ACES + S-curve) without turning harsh or muddy
const COBBLE = R('#62646d', '#73757f', '#84868f', '#93959e', '#a2a4ac'), COBBLE_M = R('#50515a', '#585962');
function cobbleClassic(rp = COBBLE, mortar = COBBLE_M, n = 7) {
  // Leif 2026-11-28 ("cobblestone needs a lot better texture"): fewer, rounder stones, each with one flat base tone,
  // a lit top-left rim and a shaded bottom-right rim, a single glint, 1 px of dark mortar between; cartoony and crisp
  return (img, r) => {
    const C = cells(r, n, 4.6), np = C.pts.length, base = new Float32Array(np);
    for (let k = 0; k < np; k++) base[k] = [0.38, 0.5, 0.62, 0.5][(r() * 4) | 0];
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      const i = at(x, y), e = C.d2[i] - C.d1[i], id = C.id[i];
      if (e < 1.0) { px(img, x, y, mortar[(x * 7 + y * 3) % 5 === 0 ? 1 : 0]); continue; }
      const p = C.pts[id]; let dx = x + 0.5 - p[0]; dx -= Math.round(dx / 16) * 16; let dy = y + 0.5 - p[1]; dy -= Math.round(dy / 16) * 16;
      const dir = -(dx + dy) / (Math.abs(dx) + Math.abs(dy) + 0.6);   // +1 toward the top-left of the stone
      let t = base[id] + dir * 0.06;
      if (e < 2.0) t += dir > 0.25 ? 0.22 : dir < -0.25 ? -0.2 : 0;   // rim: lit above-left, shaded below-right
      px(img, x, y, pick(rp, t));
    }
    // one glint per stone near its lit corner
    for (let k = 0; k < np; k++) { const p = C.pts[k], x = Math.round(p[0] - 1.2), y = Math.round(p[1] - 1.2); const c = get(img, x & 15, y & 15); if (c[0] > mortar[1][0] + 10) pxw(img, x, y, rp[rp.length - 1]); }
  };
}
// the furnace (kiln): cobble body in a smooth stone frame; crisp front with lintel, sooty mouth, iron grate
const KSTONE = R('#5c5d66', '#757781', '#8d8f98', '#a3a5ad', '#b8b9c0'), KIRON = R('#1e1d22', '#34333a', '#55545c', '#7a7880');
function kilnBody(img, r) {
  cobbleClassic()(img, r);
  for (let x = 0; x < 16; x++) { px(img, x, 0, KSTONE[4]); px(img, x, 1, KSTONE[3]); px(img, x, 2, KSTONE[1]); px(img, x, 14, KSTONE[3]); px(img, x, 15, KSTONE[1]); }
  for (let x = 0; x < 16; x += 8) { px(img, x, 1, KSTONE[1]); px(img, x, 14, KSTONE[1]); }
}
function kilnMouth(img, fire) {
  // stone jambs and lintel around a 8x6 mouth
  for (let y = 5; y <= 13; y++) for (let x = 3; x <= 12; x++) {
    const jamb = x === 3 || x === 12, lintel = y === 5 || y === 6;
    if (jamb || lintel) px(img, x, y, KSTONE[lintel ? (y === 5 ? 4 : 2) : x === 3 ? 3 : 1]);
  }
  for (let y = 7; y <= 13; y++) for (let x = 4; x <= 11; x++) {
    if (!fire) { px(img, x, y, y < 9 ? hex('#3a322c') : y < 12 ? hex('#463b34') : hex('#52463c')); continue; }
    const cx = Math.abs(x - 7.5), h = 13 - y, tongue = ((x * 5) % 3 === 0 ? 1 : 0);
    const t = h < 2 ? 3 : h < 4 - (cx > 2 ? 1 : 0) + tongue ? 2 : h < 5 - cx * 0.6 + tongue ? 1 : -1;
    px(img, x, y, t < 0 ? hex('#2a120a') : FIRE[Math.min(3, t + (cx < 1.5 && h < 3 ? 1 : 0))]);
  }
  for (let x = 4; x <= 11; x += 2) px(img, x, 13, fire ? KIRON[3] : KIRON[2]);   // grate
  for (const x of [6, 9]) { px(img, x, 3, KSTONE[0]); px(img, x + 1, 3, KSTONE[0]); px(img, x, 4, KSTONE[4]); }   // vent slits
  if (fire) { for (let y = 6; y <= 13; y++) { px(img, 3, y, mix(get(img, 3, y), FIRE[1], 0.35)); px(img, 12, y, mix(get(img, 12, y), FIRE[1], 0.35)); } for (let x = 4; x <= 11; x++) px(img, x, 6, mix(get(img, x, 6), FIRE[2], 0.3)); }
}

function bricks(col, mortar, bw = 8, bh = 4, o = {}) {
  // Leif 2026-11-28 ("bricks need a lot better texture"): every brick one flat tone out of four, a lit top row and
  // left edge, a shaded bottom row and right edge (bevel), faint grain, 1 px light mortar, a small chip now and then
  const rp = Array.isArray(col[0]) ? col : ramp(col, 5, 0.55, 1.3), mp = Array.isArray(mortar[0]) ? mortar : ramp(mortar, 4, 0.7, 1.15);
  const TONES = [0.4, 0.5, 0.6, 0.72];
  return (img, r) => {
    const rows = 16 / bh, perRow = 16 / bw + 1, tones = Array.from({ length: rows * perRow }, () => TONES[(r() * 4) | 0]), N = fbm(r, [[4, 4, 0.5], [8, 8, 0.5]]);
    const M = new Uint8Array(256);
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      const row = Math.floor(y / bh), off = row % 2 ? bw / 2 : 0, bx = (x + off) % bw, by = y % bh;
      const m = by === bh - 1 || bx === bw - 1;
      const i = at(x, y);
      if (m) { M[i] = 1; px(img, x, y, pick(mp, 0.5 + (N[i] - 0.5) * 0.35 + ((x * 3 + y * 5) % 11 === 0 ? -0.25 : 0))); continue; }
      let t = tones[row * perRow + Math.floor(((x + off) % 16) / bw)] + (N[i] - 0.5) * (o.rough ?? 0.14);
      if (by === 0 || bx === 0) t += 0.16;                              // lit top / left edge
      if (by === bh - 2 || bx === bw - 2) t -= bh > 3 ? 0.17 : 0.1;    // shaded bottom / right edge (next to the mortar)
      px(img, x, y, pick(rp, t));
    }
    // chips: a corner knocked off a brick (dark notch with a light lip below it)
    for (let k = 0; k < 2; k++) {
      if (r() < 0.4) continue;
      const x = (r() * 16) | 0, y = (r() * 16) | 0; if (M[at(x, y)] || M[at(x + 1, y)]) continue;
      pxw(img, x, y, rp[0]); pxw(img, x + 1, y, rp[1]); pxw(img, x, y + 1, rp[Math.min(rp.length - 1, 4)]);
    }
    if (o.after) o.after(img, r, M);
  };
}
// planks / log tops: the shared wood kit (src/flora/paint.js woodPlanks / woodRings, 2026-11-29): dark aged boards
function planks(col, o = {}) {
  const mid = Array.isArray(col[0]) ? col[Math.floor(col.length / 2)] : col, L = mid[0] * 0.3 + mid[1] * 0.59 + mid[2] * 0.11;
  return woodPlanks(mid.slice(0, 3), { light: L > 175 ? 150 : 92, nails: o.nails });
}
function planksOld(col, o = {}) {
  const rp = Array.isArray(col[0]) ? col : ramp(col, 6, 0.72, 1.12);
  return (img, r) => {
    const G = vnoise(r, 2, 16), G2 = vnoise(r, 4, 16);
    for (let b = 0; b < 4; b++) {
      const jx = (r() * 16) | 0, tone = (r() - 0.5) * 0.12;
      for (let by = 0; by < 4; by++) for (let x = 0; x < 16; x++) {
        const y = b * 4 + by, g = G[at(x, y)] * 0.65 + G2[at(x, y)] * 0.35;
        let t = 0.32 + tone + (g > 0.62 ? 0.2 : g < 0.36 ? -0.12 : 0.06) + (by === 0 ? 0.22 : 0);
        if (by === 3) t = 0.02;
        else if (x === jx) t = 0.08;
        else if (x === ((jx + 1) & 15) && by < 3) t += 0.12;
        px(img, x, y, pick(rp, t));
      }
      if (o.nails !== false) { pxw(img, jx - 1, b * 4 + 1, rp[0]); pxw(img, jx + 2, b * 4 + 1, rp[0]); }
    }
  };
}
// bark (2026-11-29, Leif: "still hate this shitty log texture ... natural procedural generation and different"): every
// log side is the procedural bark kit (src/flora/paint.js barkKit): furrowed by default, plated pine, chalky birch; dark =
// moss colour (moss in the fissures). The old hand-painted plates stay as barkPlatesRGB for anything that asks for them.
function logSide(bark, dark, birch, style, o = {}) {
  if (birch) { const b = hex8(bark); return barkKit('birch', [b[0] * 0.95, b[1] * 0.95, b[2] * 0.95], Object.assign({ innerCol: mix(b, [120, 96, 76], 0.6).map(Math.round) }, o)); }
  const rp = Array.isArray(bark[0]) ? bark : ramp(bark, 5, 0.8, 1.14);
  return barkKit(style || 'furrow', rp[Math.floor(rp.length / 2)].slice(0, 3), Object.assign({ moss: !!dark }, o));
}
// barkPlates (src/flora/paint.js): the hand-painted bark shared by every wood family
const hex8 = c => (typeof c === 'string' ? hex(c) : c);
function logTop(ring, bark) {
  const rc = Array.isArray(ring[0]) ? ring[Math.floor(ring.length / 2)] : ring, bc = Array.isArray(bark[0]) ? bark[Math.floor(bark.length / 2)] : bark;
  return woodRings(rc.slice(0, 3), bc.slice(0, 3), { light: rc[0] * 0.3 + rc[1] * 0.59 + rc[2] * 0.11 > 175 ? 150 : 110 });
}
function logTopOld(ring, bark) {
  const rp = ramp(ring, 5, 0.82, 1.12), bp = ramp(bark, 4, 0.78, 1.1);
  return (img, r) => {
    const N = vnoise(r, 4);
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      const dx = x - 7.5, dy = y - 7.5, m = Math.max(Math.abs(dx), Math.abs(dy));
      if (m > 6.5) { px(img, x, y, pick(bp, 0.25 + ((x * 5 + y * 3) % 4) * 0.18 + (x === 0 || y === 0 ? 0.2 : 0))); continue; }
      if (m > 5.5) { px(img, x, y, rp[0]); continue; }
      const d = Math.hypot(dx, dy) * 0.92 + (N[at(x, y)] - 0.5) * 1.6;
      const ringT = Math.floor(d) % 2 ? 0.3 : 0.62;
      px(img, x, y, pick(rp, ringT + (d < 1.2 ? -0.35 : 0) + (dx + dy < 0 ? 0.1 : 0)));
    }
    // radial check crack
    const dir = r() < 0.5 ? 1 : -1;
    for (let s = 2; s < 6; s++) px(img, 8 + s * dir, 8 - (s >> 1), rp[0]);
  };
}
function leaves(col, o = {}) {
  const rp = o.ramp || ramp(col, 5, 0.42, 1.32);
  return (img, r) => {
    const C = cells(r, 14, 3.2);
    const H = new Float32Array(256);
    for (let i = 0; i < 256; i++) { const e = C.d2[i] - C.d1[i]; H[i] = Math.min(1, e / 2.4) * 0.6 + C.tone[C.id[i]] * 0.35; }
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      const i = at(x, y), e = C.d2[i] - C.d1[i];
      if (e < 0.5 && ((x * 3 + y * 5 + C.id[i]) % 3 === 0)) { px(img, x, y, [0, 0, 0, 0]); continue; }
      px(img, x, y, pick(rp, 0.1 + H[i] * 0.75 + lightOf(H, x, y) * 1.6));
    }
    if (o.dots) for (let k = 0; k < (o.n ?? 6); k++) { const x = (r() * 16) | 0, y = (r() * 16) | 0; if (get(img, x, y)[3]) { pxw(img, x, y, o.dots); } }
  };
}
// hand-drawn quick shapes for cross plants
function plant(stem, flower, kind) {
  let sp = Array.isArray(stem[0]) ? stem : ramp(stem, 4, 0.55, 1.25);
  if (kind === 'grass' && stem === N_PLANT) sp = sp.map(c => [Math.min(255, Math.round(c[0] * 1.16)), Math.round(c[1] * 1.03), Math.round(c[2] * 0.78), 255]);
  return (img, r) => {
    clear(img);
    if (kind === 'grass') {
      for (let b = 0; b < 8; b++) {
        let x = 1 + b * 2 - (b > 3 ? 1 : 0); const h = 6 + ((r() * 9) | 0), lean = r() < 0.5 ? -1 : 1;
        for (let s = 0; s < h; s++) { const y = 15 - s; if (s > h * 0.55 && s % 3 === 0) x += lean; px(img, x, y, s > h - 3 ? sp[3] : s < 3 ? sp[0] : sp[s % 2 ? 1 : 2]); }
      }
      return;
    }
    const fp = flower ? ramp(flower, 4, 0.55, 1.25) : null;
    for (let y = 7; y < 16; y++) px(img, 7 + (y > 11 ? 0 : y % 4 === 0 ? 1 : 0), y, sp[y > 12 ? 0 : 1]);
    px(img, 6, 11, sp[2]); px(img, 5, 10, sp[2]); px(img, 4, 10, sp[3]); px(img, 8, 12, sp[1]); px(img, 9, 11, sp[2]); px(img, 10, 10, sp[3]);
    if (kind === 'flower') {
      const petals = [[7, 2], [6, 3], [8, 3], [5, 4], [9, 4], [6, 5], [8, 5], [7, 6], [6, 4], [8, 4], [7, 3], [7, 5]];
      for (const [x, y] of petals) px(img, x, y, fp[x + y < 11 ? 3 : x + y > 12 ? 0 : 2]);
      px(img, 5, 5, fp[1]); px(img, 9, 3, fp[2]);
      px(img, 7, 4, [255, 226, 110, 255]);
      finish(img, { edge: false });
    } else if (kind === 'mushroom') {
      for (let y = 9; y < 16; y++) { px(img, 7, y, [236, 226, 206, 255]); px(img, 8, y, [196, 184, 166, 255]); }
      for (let y = 3; y < 10; y++) for (let x = 2; x < 14; x++) {
        const d = (x - 7.5) ** 2 / 30 + (y - 9) ** 2 / 30;
        if (d < 1 && y < 10) px(img, x, y, y === 9 ? fp[0] : pick(fp, 0.95 - d * 0.6 - (x - 7.5) * 0.04 - (y - 3) * 0.03));
      }
      if (flower[0] > 150 && flower[1] < 120) for (const [x, y] of [[5, 5], [9, 4], [11, 7], [7, 7], [4, 8]]) px(img, x, y, [250, 246, 236, 255]);
      finish(img, { edge: false });
    }
  };
}
// 2026-12-03 (Leif: "more beautiful flower variations", "what does it look like in real life"): flower species, not one
// daisy recoloured. Each plant tile has several variants (VARIANT_PLAN, picked per block), each a real silhouette:
// poppy cup, closed tulip, layered rose, dandelion puff, buttercup, sunflower, tall spike of bells (foxglove / lupine),
// drooping bluebell bells, cornflower star, daisy, and a clump of tiny blooms. Stems differ in height and lean.
// species per variant index (variant k of the tile is species k); src/plantmodels.js gives the near 3D flower the same set
export const FLOWER_KINDS = {
  red_flower: ['poppy', 'tulip', 'rose', 'spike', 'cluster'], yellow_flower: ['dandelion', 'buttercup', 'sunflower', 'spike', 'cluster'],
  bluebell: ['bells', 'star', 'spike', 'cluster'], meadow_daisy: ['daisy', 'star', 'cluster', 'buttercup'],
};
function flowerP(stemHex, fHex, species) {
  const sp = ramp(stemHex, 4, 0.5, 1.3), fp = ramp(fHex, 5, 0.5, 1.35);
  const DARK = [36, 22, 28, 255], GOLD = [255, 214, 90, 255], BROWN = [92, 56, 30, 255];
  return (img, r, vk = 0) => {
    clear(img);
    const kind = species[vk % species.length], lean = r() < 0.5 ? -1 : 1;
    const top = kind === 'spike' ? 1 : kind === 'cluster' ? 7 : 3 + ((r() * 3) | 0), cx = 7 + (r() < 0.4 ? lean : 0);
    // stem: from the ground up to the head, leaning a texel or two, thin and darker at the foot
    let x = 7; const sx = [];
    for (let y = 15; y >= top; y--) { sx[y] = x; px(img, x, y, sp[y > 12 ? 0 : y % 3 === 0 ? 2 : 1]); if (y < 12 && x !== cx && (15 - y) % 3 === 0) x += Math.sign(cx - x); }
    // leaves: a pair of pointed blades low on the stem (a spike gets leaves up its whole length)
    const lf = (x0, y0, dir, len) => { for (let k = 0; k < len; k++) px(img, x0 + dir * (k + 1), y0 - (k > 1 ? 1 : 0) - (k > 3 ? 1 : 0) + (k === 0 ? 0 : 0), sp[k === len - 1 ? 3 : k < 2 ? 1 : 2]); };
    lf(7, 13, -1, 4); lf(7, 12, 1, 3 + ((r() * 2) | 0));
    if (kind === 'spike') lf(sx[8] ?? 7, 8, lean, 3);
    const hx = sx[top] ?? 7, L = fp[3], M = fp[2], D = fp[0], Dd = fp[1], T = fp[4];
    const set = (dx, dy, c) => px(img, hx + dx, top + dy, c);
    if (kind === 'poppy') {
      for (const [dx, dy, c] of [[-2, 0, M], [-1, -1, L], [0, -1, L], [1, -1, M], [2, 0, D], [-2, 1, M], [-1, 0, T], [0, 0, DARK], [1, 0, M], [2, 1, D], [-1, 1, M], [0, 1, M], [1, 1, D], [-1, 2, Dd], [0, 2, Dd], [1, 2, D]]) set(dx, dy, c);
    } else if (kind === 'tulip') {
      for (const [dx, dy, c] of [[-2, -1, L], [0, -2, T], [2, -1, M], [-2, 0, L], [-1, 0, T], [0, 0, L], [1, 0, M], [2, 0, D], [-2, 1, M], [-1, 1, L], [0, 1, M], [1, 1, M], [2, 1, D], [-1, 2, M], [0, 2, M], [1, 2, D], [0, 3, Dd]]) set(dx, dy, c);
    } else if (kind === 'rose') {
      for (const [dx, dy, c] of [[-1, -2, M], [0, -2, L], [1, -2, M], [-2, -1, L], [-1, -1, T], [0, -1, M], [1, -1, L], [2, -1, D], [-2, 0, M], [-1, 0, D], [0, 0, L], [1, 0, Dd], [2, 0, D], [-2, 1, Dd], [-1, 1, M], [0, 1, Dd], [1, 1, M], [2, 1, D], [-1, 2, D], [0, 2, Dd], [1, 2, D]]) set(dx, dy, c);
      px(img, hx + 1, top + 4, sp[2]); px(img, hx - 1, top + 5, sp[2]);   // sepals
    } else if (kind === 'dandelion') {
      for (const [dx, dy] of [[-2, -1], [-1, -2], [0, -2], [1, -2], [2, -1], [-3, 0], [3, 0], [-2, 1], [2, 1], [-1, 2], [0, 2], [1, 2]]) set(dx, dy, dx + dy < 0 ? L : M);
      for (const [dx, dy] of [[-1, -1], [0, -1], [1, -1], [-2, 0], [-1, 0], [0, 0], [1, 0], [2, 0], [-1, 1], [0, 1], [1, 1]]) set(dx, dy, dx + dy < 0 ? T : L);
      px(img, hx - 1, top - 1, [255, 255, 255, 255]);
    } else if (kind === 'buttercup') {
      for (const [dx, dy] of [[-1, -1], [0, -1], [1, -1], [-2, 0], [2, 0], [-1, 1], [0, 1], [1, 1]]) set(dx, dy, dx + dy < 0 ? T : M);
      set(0, 0, GOLD); set(-1, 0, L); set(1, 0, L); px(img, hx, top + 2, D);
    } else if (kind === 'sunflower') {
      for (let a = 0; a < 12; a++) { const t = a / 12 * 6.283; set(Math.round(Math.cos(t) * 3.4), Math.round(Math.sin(t) * 3.4), a % 2 ? M : L); set(Math.round(Math.cos(t) * 2.6), Math.round(Math.sin(t) * 2.6), a % 2 ? L : T); }
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) set(dx, dy, dx + dy < 0 ? [140, 90, 44, 255] : BROWN);
      px(img, hx - 3, top + 3, sp[2]); px(img, hx + 3, top + 3, sp[2]);
    } else if (kind === 'spike') {
      // a tall spike of bells: pairs of drooping bells up the top 9 rows, shrinking to buds at the tip
      for (let y = 2, k = 0; y <= 9; y += 2, k++) {
        const w = Math.max(0, 2 - (k >> 1)), xx = sx[y] ?? 7;
        for (let dx = -w; dx <= w; dx++) { px(img, xx + dx + (k & 1), y, dx < 0 ? L : M); if (w > 0 && Math.abs(dx) === w) px(img, xx + dx + (k & 1), y + 1, D); }
        if (k === 0) px(img, xx, y - 1, T);
      }
    } else if (kind === 'bells') {
      // an arched stem with three nodding bells, each with a pale lip
      for (let k = 0; k < 3; k++) {
        const bx = hx + (k - 1) * 2 + (k > 0 ? 1 : 0), by = top + k * 2;
        px(img, bx, by, sp[2]); px(img, bx - 1, by + 1, L); px(img, bx, by + 1, M); px(img, bx + 1, by + 1, D); px(img, bx - 1, by + 2, T); px(img, bx + 1, by + 2, Dd);
      }
    } else if (kind === 'star') {
      for (const [dx, dy] of [[0, -3], [-3, 0], [3, 0], [-2, -2], [2, -2], [-2, 2], [2, 2], [0, 3]]) set(dx, dy, dx + dy < 0 ? L : M);
      for (const [dx, dy] of [[0, -2], [-2, 0], [2, 0], [0, 2], [-1, -1], [1, -1], [-1, 1], [1, 1]]) set(dx, dy, dx + dy < 0 ? T : M);
      set(0, 0, DARK);
    } else if (kind === 'cluster') {
      // a clump of tiny 2x2 blooms on short stems (forget-me-nots, pimpernel)
      for (const [dx, h] of [[-3, 8], [0, 6], [3, 9], [-1, 10], [2, 11]]) {
        const bx = 7 + dx; for (let y = 15; y > h; y--) px(img, bx, y, sp[y > 12 ? 0 : 1]);
        px(img, bx, h, T); px(img, bx + 1, h, L); px(img, bx, h - 1, M); px(img, bx + 1, h - 1, D); px(img, bx - 1, h, M); px(img, bx, h + 1, M);
        px(img, bx, h, dx === 0 ? GOLD : T);
      }
    } else {   // daisy: white-ish ring, gold eye
      for (let a = 0; a < 8; a++) { const t = a / 8 * 6.283; set(Math.round(Math.cos(t) * 2.8), Math.round(Math.sin(t) * 2.8), a % 2 ? M : L); }
      for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) set(dx, dy, dx + dy < 0 ? T : L);
      set(0, 0, GOLD);
    }
    finish(img, { edge: false });
  };
}
// metal storage block: bevelled frame, rivets, a diagonal sheen band
function metalBlock(rp, o = {}) {
  return (img, r) => {
    // hammered plate: shallow dimples from a cell field, lit from the top-left
    const C2 = cells(r, 9, 3.6), Hm = new Float32Array(256), Fm = fbm(r, [[2, 2, 0.6], [4, 4, 0.4]]);
    for (let k = 0; k < 256; k++) Hm[k] = Math.min(1, C2.d1[k] / 3);
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      let t = 0.46 + Fm[at(x, y)] * 0.2 + (Hm[at(x, y)] < 0.18 ? -0.14 : 0);
      if (x === 0 || y === 0) t = 0.95; else if (x === 15 || y === 15) t = 0.05;
      else if (x === 1 || y === 1) t = 0.72; else if (x === 14 || y === 14) t = 0.25;
      px(img, x, y, pick(rp, t));
    }
    for (const [x0, y0] of C2.pts.map(p => [p[0] | 0, p[1] | 0])) if (x0 > 1 && y0 > 1 && x0 < 14 && y0 < 14) px(img, x0 - 1, y0 - 1, rp[Math.min(rp.length - 1, 4)]);
    if (o.rivets !== false) for (const [x, y] of [[3, 3], [12, 3], [3, 12], [12, 12]]) { px(img, x, y, rp[rp.length - 1]); px(img, x + 1, y + 1, rp[0]); px(img, x + 1, y, rp[2]); px(img, x, y + 1, rp[2]); }
    if (o.after) o.after(img, r);
  };
}
function crystalBlock(rp) {
  return (img, r) => {
    const C = cells(r, 6, 5);
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      const i = at(x, y), e = C.d2[i] - C.d1[i];
      const p = C.pts[C.id[i]]; let dx = x + 0.5 - p[0]; dx -= Math.round(dx / 16) * 16; let dy = y + 0.5 - p[1]; dy -= Math.round(dy / 16) * 16;
      // facets: each cell split into lit (toward top-left) and shaded halves
      const facet = dx + dy < 0 ? 0.62 : dx < dy ? 0.42 : 0.3;
      px(img, x, y, e < 0.7 ? rp[0] : pick(rp, facet + C.tone[C.id[i]] * 0.2));
    }
    for (let k = 0; k < 4; k++) { const x = (r() * 16) | 0, y = (r() * 16) | 0; pxw(img, x, y, rp[rp.length - 1]); }
  };
}
function strata(col, vein, v = 0.14) {
  const rp = ramp(col, 5, 0.6, 1.3 + v);
  return (img, r) => {
    const H = fbm(r, [[2, 1, 0.3], [4, 2, 0.4], [8, 4, 0.3]]), oy = (r() * 8) | 0, ox = (r() * 16) | 0;
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      const band = ((y + oy + Math.round(Math.sin((x + ox) * Math.PI / 8) * 1.2)) & 7) === 0;
      px(img, x, y, band ? rp[0] : pick(rp, 0.15 + H[at(x, y)] * 0.7 + lightOf(H, x, y) * 1.8));
    }
    if (vein) { const vp = ramp(vein, 3, 0.7, 1.4); for (let k = 0; k < 4; k++) { const x = (r() * 16) | 0, y = (r() * 16) | 0; pxw(img, x, y, vp[1]); pxw(img, x + 1, y, vp[0]); pxw(img, x, y - 1, vp[2]); } }
  };
}
function cracked(baseFn, dark) {
  return (i, r) => { baseFn(i, r); crack(i, r, dark, null, 3, 7); };
}
function mossy(baseFn) {
  const mp = R('#2c5a2a', '#3e7c30', '#56a03a', '#82c450');
  return (i, r) => {
    baseFn(i, r);
    // moss pools in the top and the dark crevices, in clumps
    const N = vnoise(r, 4);
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      const c = get(i, x, y), dark = c[0] + c[1] + c[2] < 300;
      if (N[at(x, y)] > (dark ? 0.45 : 0.68)) px(i, x, y, mp[N[at(x, y - 1)] <= (dark ? 0.45 : 0.68) ? 3 : N[at(x, y)] > 0.8 ? 2 : (x + y) & 1 ? 1 : 2]);
    }
  };
}
function pillar(col, edge) {
  const rp = ramp(col, 5, 0.6, 1.2), ep = ramp(edge, 4, 0.6, 1.2);
  const prof = [0.15, 0.85, 0.55, 0.62, 0.7, 0.25, 0.85, 0.62, 0.62, 0.62, 0.25, 0.85, 0.62, 0.5, 0.35, 0.1];
  return (i, r) => {
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      const cap = y < 2 || y > 13;
      if (cap) px(i, x, y, pick(ep, y === 0 ? 0.9 : y === 1 ? 0.5 : y === 14 ? 0.7 : 0.1));
      else px(i, x, y, pick(rp, prof[x] + ((x * 3 + y * 7) % 11 === 0 ? -0.15 : 0)));
    }
  };
}
function pillarTop(col, edge) {
  const rp = ramp(col, 5, 0.6, 1.2), ep = ramp(edge, 4, 0.6, 1.2);
  return (i) => {
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      const d = Math.max(Math.abs(x - 7.5), Math.abs(y - 7.5)) | 0, tl = x < 8 && y < 8 ? 0.12 : x > 7 && y > 7 ? -0.12 : 0;
      px(i, x, y, d >= 7 ? pick(ep, x === 0 || y === 0 ? 0.9 : 0.2) : d === 6 ? pick(rp, 0.1) : d === 3 ? pick(rp, 0.3 + tl) : pick(rp, 0.6 + tl));
    }
  };
}
// banded clay / mesa rock (R366 "unnatural looking texture ... natural and have a procedural element"): soft, wavy beds
// that run on unbroken from block to block (the same on every variant of a colour), with each variant's own fine grain,
// short bedding cracks and a pebble or two. No blobs, no ruled lines that stop at the block edge.
function clayBand(col) {
  const rp = ramp(col, 7, 0.8, 1.14);
  const B = mulberry(seedFromString('strata ' + col)), tone = [], p1 = B() * 6.283, p2 = B() * 6.283;
  for (let y = 0; y < 16;) { const h = 2 + (B() * 4 | 0), t = (B() - 0.5) * 0.26; for (let k = 0; k < h && y < 16; k++, y++) tone.push(t + (k === 0 ? -0.07 : 0)); }
  return (i, r) => {
    const G = vnoise(r, 8);
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      const w = Math.round(Math.sin(x / 16 * 6.283 + p1) * 1.1 + Math.sin(x / 16 * 12.566 + p2) * 0.6);
      px(i, x, y, pick(rp, 0.5 + tone[(y + w) & 15] + (G[at(x, y)] - 0.5) * 0.22 + (r() - 0.5) * 0.14));
    }
    for (let k = 0, n = 1 + (r() * 3 | 0); k < n; k++) { const x = r() * 16 | 0, y = r() * 16 | 0, l = 2 + (r() * 4 | 0); for (let q = 0; q < l; q++) px(i, (x + q) & 15, (y + (q > l / 2 ? 1 : 0)) & 15, pick(rp, 0.14)); }
    for (let k = 0, n = r() * 3 | 0; k < n; k++) { const x = r() * 15 | 0, y = r() * 15 | 0; px(i, x, y, pick(rp, 0.95)); px(i, x + 1, y, pick(rp, 0.75)); px(i, x, y + 1, pick(rp, 0.25)); px(i, x + 1, y + 1, pick(rp, 0.12)); }
  };
}
function smallPlant(fn) { return (i, r) => { clear(i); fn(i, r); }; }
function framed(img, rp, w = 1) { // bevelled frame on the tile border (light top-left)
  for (let k = 0; k < 16; k++) for (let s = 0; s < w; s++) { px(img, k, s, rp[rp.length - 1]); px(img, s, k, rp[rp.length - 1]); px(img, k, 15 - s, rp[0]); px(img, 15 - s, k, rp[0]); }
}
function glowField(img, r, rp, cx = 7.5, cy = 7.5, rad = 8) {
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) px(img, x, y, pick(rp, 1 - Math.hypot(x - cx, y - cy) / rad));
}

const C = {
  stone: hex('#8a8f99'), dirt: hex('#8b5a35'), grass: hex('#5bbf3c'), sand: hex('#f0d98a'), water: hex('#2f7fff'),
  oak: hex('#c4924f'), birch: hex('#e8d9a6'), pine: hex('#7a5232'), snow: hex('#f4fbff'), cinder: hex('#9a3a3a'),
  pale: hex('#ece6b4'),
};
const WOOD = { oak: PAL.oak, birch: ramp('#e6d4a0', 6, 0.78, 1.06), pine: ramp('#7a5232', 6, 0.74, 1.14) };
const IRON = R('#4a4c5c', '#7a7c8c', '#a8aab6', '#cfd0d8', '#eeeef2', '#ffffff');
// ---- doors (2026-11-30, Leif "door texture needs to be better", report 101032-295): a heavy plank door in the dark-fantasy
// house style: four vertical boards with their own tone, grain and a sunk seam; wrought-iron strap hinges with rivets and a
// spear tip; a ring pull on the lower leaf; the upper leaf has a small barred window with smoky glass and a faint warm
// glow behind it (opaque: no see-through holes). The wood ramp comes from the family's own planks, so every wood family
// gets the same door in its colour. Ours wins over the baked pack's door art (OURS below).
const DOOR_IRON = R('#141317', '#24222a', '#3a3740', '#56525a', '#7c7680');
const doorRamp = (fam) => {
  if (fam === 'oak') return ramp('#8a5a32', 7, 0.5, 1.12);
  const p = painterFor(fam + '_planks'); if (!p) return ramp('#8a5a32', 7, 0.5, 1.12);
  const img = new Uint8ClampedArray(1024); p(img, mulberry(seedFromString(fam + '_planks')), 0);
  const m = [0, 0, 0]; for (let k = 0; k < 256; k++) for (let c = 0; c < 3; c++) m[c] += img[k * 4 + c] / 256;
  return ramp(m.map(Math.round).concat(255), 7, 0.5, 1.12);
};
function doorP(fam, top) {
  let W = null;
  return (i, r) => {
    W = W || doorRamp(fam);
    const I = DOOR_IRON, G = torusNoiseT(r);
    const tone = [r() - 0.5, r() - 0.5, r() - 0.5, r() - 0.5];
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      const b = x >> 2, bx = x & 3;
      let t = 3.2 + tone[b] * 1.1 + (G(x * 4, y) - 0.5) * 1.6 + (bx === 0 ? 0.6 : bx === 3 ? -1.4 : 0);
      if (!top) t -= Math.max(0, y - 11) * 0.22;              // grime toward the threshold
      if (top && y === 0) t -= 1.2;                           // lintel shadow
      px(i, x, y, W[Math.max(0, Math.min(6, Math.round(t)))]);
    }
    for (let b = 0; b < 4; b++) for (let k = 0, m = 1 + ((r() * 2) | 0); k < m; k++) {   // knots and dark grain checks
      const x = b * 4 + 1 + ((r() * 2) | 0), y = (r() * 14) | 0; px(i, x, y, W[1]); px(i, x, y + 1, W[r() < 0.5 ? 0 : 2]);
    }
    const strap = (y) => {   // wrought-iron strap hinge: lit upper edge, rivets, a spear tip
      for (let x = 0; x < 13; x++) { px(i, x, y, I[3]); px(i, x, y + 1, I[1]); px(i, x, y + 2, shade(get(i, x, y + 2), 0.7)); }
      px(i, 13, y, I[2]); px(i, 13, y + 1, I[1]); px(i, 14, y, I[1]);
      for (const x of [1, 5, 9]) { px(i, x, y, I[4]); px(i, x, y + 1, I[0]); }
    };
    if (!top) {
      strap(11);
      const ring = [[12, 2], [13, 2], [11, 3], [14, 3], [11, 4], [14, 4], [12, 5], [13, 5]];   // ring pull on its plate
      px(i, 12, 1, I[3]); px(i, 13, 1, I[2]);
      for (const [x, y] of ring) px(i, x, y, y === 5 || x === 14 ? I[1] : I[3]);
      for (const [x, y] of ring) px(i, x + 1, y + 1, shade(get(i, x + 1, y + 1), 0.72));
      for (let x = 0; x < 16; x++) px(i, x, 15, W[0]);
    } else {
      strap(2);
      const x0 = 4, x1 = 11, y0 = 7, y1 = 12;
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        const edge = x === x0 || x === x1 || y === y0 || y === y1;
        if (edge) { px(i, x, y, x === x0 || y === y0 ? W[0] : W[5]); continue; }
        const bar = x === 6 || x === 9, rail = y === 9;
        if (bar || rail) { px(i, x, y, bar && rail ? I[4] : bar ? I[3] : I[2]); continue; }
        const glow = y >= 10 && x > 6 && x < 9;
        px(i, x, y, glow ? [104, 66, 34, 255] : (x + y) % 5 === 0 ? [58, 62, 70, 255] : [30, 30, 38, 255]);
      }
    }
  };
}
function torusNoiseT(r) {   // smooth vertical grain field: period 16 in y, 64 in x (x is scaled by 4 so boards differ)
  const g = 16, v = Float32Array.from({ length: g * 4 }, () => r());
  return (x, y) => { const fx = ((x % 64) + 64) % 64 / 4, ix = Math.floor(fx), fy = ((y % 16) + 16) % 16 / 4, iy = Math.floor(fy), tx = fx - ix, ty = sm(fy - iy);
    const q = (a, b) => v[(b & 3) * g + (a % g)];
    return lerp(lerp(q(ix, iy), q(ix + 1, iy), tx), lerp(q(ix, iy + 1), q(ix + 1, iy + 1), tx), ty); };
}
// ---- lantern (2026-11-30, Leif "lantern texture and look is still bad", report 101050-443): the pack's pale-grey lantern
// glowed like a white box. Ours is blackened wrought iron around warm smoky glass. Tile layout follows the block boxes
// (src/content/imported.js STAND / HANG; a box face samples the tile at its block coordinates, v flipped):
//   rows 0..5  x7..8   the hanging chain              rows 5..10 x5..10  the top / bottom plate (and the cap knob sides)
//   rows 8..10 x5..10  the cap band                   rows 11..13 x5..10 the glass with the flame, iron corner posts
//   rows 14..15 x5..10 the foot band
function lanternP(i, r) {
  clear(i);
  const M = R('#09080b', '#141217', '#1f1c22', '#302c32', '#4a444a'), F = R('#a8400c', '#e07a1c', '#ffb03c', '#ffe08a', '#fff6d8');
  for (let y = 0; y < 6; y++) { px(i, 7, y, M[y & 1 ? 1 : 3]); px(i, 8, y, M[y & 1 ? 2 : 0]); }                // chain links
  for (let y = 5; y < 11; y++) for (let x = 5; x < 11; x++) {
    const rim = x === 5 || y === 5 || x === 10 || y === 10;
    px(i, x, y, rim ? M[x === 5 || y === 5 ? 3 : 1] : M[(x + y) % 3 === 0 ? 1 : 2]);
  }
  for (let y = 6; y < 9; y++) for (let x = 6; x < 10; x++) px(i, x, y, M[x === 6 ? 4 : x === 9 ? 1 : 3]);   // cap knob (its sides show here)
  for (const [x, y] of [[6, 6], [9, 6], [6, 9], [9, 9]]) px(i, x, y, M[4]);                                   // rivets on the plate
  for (let x = 5; x < 11; x++) { px(i, x, 10, M[x === 5 ? 3 : 1]); }                                           // cap underside
  for (let y = 11; y < 14; y++) {
    px(i, 5, y, M[3]); px(i, 10, y, M[1]);                                                                       // corner posts
    for (let x = 6; x < 10; x++) {
      const c = x === 7 || x === 8, k = y === 12 && c ? 4 : y === 12 || (y === 13 && c) ? 3 : c ? 2 : 1;
      px(i, x, y, F[k]);
    }
  }
  px(i, 6, 11, mix(F[1], M[2], 0.5).map(Math.round)); px(i, 9, 13, mix(F[0], M[1], 0.45).map(Math.round));     // soot on the glass
  for (let x = 5; x < 11; x++) { px(i, x, 14, M[x === 5 ? 4 : x === 10 ? 1 : 3]); px(i, x, 15, M[x === 5 || x === 10 ? 0 : 2]); }
}
// tiles where our painter wins over the baked licensed pack (a user content pack still wins over both)
const OURS = new Set(['lantern', 'door_top', 'door_bottom']);
const GOLD = R('#7a4410', '#b8741a', '#e0a424', '#f8cc38', '#ffe874', '#fffbd0');
const SKY = R('#0e5a6e', '#1a94a8', '#38cce0', '#6ff0ff', '#c4fcff');
const AZURE = R('#0c1a6a', '#1a34b0', '#2a5cff', '#5a8cff', '#a8c4ff');

Object.assign(painters, {
  stone: stoneP(PAL.stone),
  cobblestone: cobbleClassic(),
  mossy_cobblestone: (i, r) => mossy(painters.cobblestone)(i, r),
  dirt: dirtP(),
  grass_top: grassBlades(N_GRASS),
  grass_side: (i, r) => { painters.dirt(i, r); grassFringe(i, r, N_GRASS, TINT_PLAN.grass_top[1], (x, y, f) => { if (y < 16) px(i, x, y, shade(get(i, x, y), f)); }); },
  snowy_grass_side: turfSide(PAL.snow, 4),
  snow_block: (i, r) => {
    // 2026-12-03 (Leif: "I don't want the one pixel snow features ... maybe 2x2"): soft drifts quantised to 2x2 cells
    // (snow reads as packed powder, not pixel noise), cool blue shade in the hollows, a few 2x2 glints
    const H = fbm(r, [[2, 2, 0.3], [4, 4, 0.7]]), c2 = vnoise(r, 8);
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      const q = at(x, y), j = at(x & ~1, y & ~1);
      px(i, x, y, pick(PAL.snow, 0.56 + (H[j] - 0.5) * 0.3 + (c2[j] - 0.5) * 0.1 + (H[j] - H[at((x & ~1) - 2, (y & ~1) - 2)]) * 0.5));
    }
    for (let k = 0; k < 3; k++) { const x = ((r() * 8) | 0) * 2, y = ((r() * 8) | 0) * 2; for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) pxw(i, x + dx, y + dy, [255, 255, 255, 255]); }
    for (let k = 0; k < 2; k++) { const x = ((r() * 8) | 0) * 2, y = ((r() * 8) | 0) * 2; for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) pxw(i, x + dx, y + dy, PAL.snow[0]); }
  },
  ice: (i, r) => {
    // clear ice (Leif 2026-11-29: "ice looks like shit"): a see-through blue body (alpha ~0.55, deeper toward the
    // bottom-left), two diagonal sheen streaks, crisp white fracture lines and a few frost pixels; the shader adds the
    // blue depth, Fresnel mirror and the glints on the bright texels
    // 2026-12-03 (Leif: "fix the spiky ice texture ... large natural cracks"): no diagonal streaks or hooked marks (they
    // repeated and read spiky); instead a soft cloudy body and long wandering fractures that wrap round the tile and
    // fork once, so the crack carries on into the neighbouring block
    const rp = R('#4f86da', '#6c9ee8', '#8cb8f4', '#b4d4fc', '#e4f2ff');
    const H = fbm(r, [[2, 2, 0.5], [4, 4, 0.5]]);
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      const h = H[at(x, y)], L = lightOf(H, x, y);
      px(i, x, y, alpha(pick(rp, 0.18 + h * 0.42 + L * 1.1), Math.round(122 + h * 34 + (L > 0.08 ? 28 : 0))));
    }
    const fracture = (x, y, dx, dy, len, depth) => {
      for (let s = 0; s < len; s++) {
        pxw(i, x, y, alpha(hex('#f4faff'), 238)); pxw(i, x + 1, y + 1, alpha(hex('#7aa8e8'), 170));   // bright seam, blue shadow lip
        const u = r(); if (u < 0.45) x += dx; else if (u < 0.6) y += dy; else { x += dx; y += dy; }
        if (depth && s === (len >> 1) && r() < 0.8) fracture(x, y, -dx, dy, len >> 1, 0);
      }
    };
    fracture((r() * 16) | 0, (r() * 16) | 0, r() < 0.5 ? 1 : -1, r() < 0.5 ? 1 : -1, 18 + ((r() * 8) | 0), 1);
    for (let k = 0; k < 3; k++) { const x = (r() * 15) | 0, y = (r() * 16) | 0; pxw(i, x, y, [250, 253, 255, 240]); pxw(i, x + 1, y, [220, 238, 255, 220]); }   // 2x1 frost
  },
  sand: sandP('#e8c890'), wet_sand: sandP('#a68a68', { wet: true }),
  gravel: gravelP([R('#6a6c76', '#7a7c86', '#8a8c95', '#9a9ca4'), R('#6e6258', '#7e7166', '#8e8174', '#9e9084'), R('#5c5c66', '#686872', '#74747e', '#80808a')]),
  clay: (i, r) => {
    const rp = R('#6c7088', '#868ca4', '#a0a6bc', '#b8bdd0', '#d0d4e0');
    const H = fbm(r, [[2, 2, 0.15], [4, 4, 0.45], [8, 8, 0.4]]);   // 2026-12-03: smooth clay, the broad octave eased so the tile does not read as a repeat
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) px(i, x, y, pick(rp, 0.42 + (H[at(x, y)] - 0.5) * 0.34 + lightOf(H, x, y) * 0.3));
    for (let k = 0; k < 5; k++) { const x = (r() * 16) | 0, y = (r() * 16) | 0; pxw(i, x, y, rp[1]); pxw(i, x + 1, y, rp[1]); pxw(i, x, y - 1, rp[4]); }
  },
  sandstone: (i, r) => {
    const rp = R('#a88850', '#c4a464', '#dcbe7c', '#ead096', '#f6e2b0');
    const H = fbm(r, [[4, 2, 0.5], [8, 4, 0.5]]);
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      const band = y === 4 || y === 11 ? 0.0 : y === 5 || y === 12 ? 0.85 : y < 4 ? 0.62 : 0.3 + H[at(x, y)] * 0.45;
      px(i, x, y, pick(rp, band));
    }
    for (let k = 0; k < 5; k++) { const x = (r() * 16) | 0, y = 6 + ((r() * 4) | 0); px(i, x, y, rp[1]); }
  },
  sandstone_top: (i, r) => {
    const rp = R('#c4a464', '#dcbe7c', '#ead096', '#f2dca4', '#f8e8bc');   // 2026-12-03: fine grain, no broad squiggles (they made the repeat obvious)
    const H = fbm(r, [[2, 2, 0.08], [4, 4, 0.3], [8, 8, 0.62]]);
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) px(i, x, y, pick(rp, 0.42 + (H[at(x, y)] - 0.5) * 0.5 + lightOf(H, x, y) * 0.55 + (r() - 0.5) * 0.18));
  },
  bedrock: (i, r) => {
    const rp = R('#0c0c10', '#24242a', '#3c3c44', '#5c5c66', '#868690');
    const C2 = cells(r, 10, 3.5);
    const H = new Float32Array(256);
    for (let k = 0; k < 256; k++) { const e = C2.d2[k] - C2.d1[k]; H[k] = e < 0.9 ? 0 : 0.3 + C2.tone[C2.id[k]] * 0.6; }
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) px(i, x, y, pick(rp, H[at(x, y)] * 0.9 + lightOf(H, x, y) * 1.4));
  },
  obsidian: (i, r) => {
    const rp = R('#08060e', '#160f24', '#24183a', '#3a2660', '#6a48a8', '#b89af0');
    const C2 = cells(r, 7, 4.2);
    const H = new Float32Array(256);
    for (let k = 0; k < 256; k++) { const e = C2.d2[k] - C2.d1[k]; H[k] = Math.min(1, e / 3) * 0.5 + C2.tone[C2.id[k]] * 0.3; }
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { const L = lightOf(H, x, y); px(i, x, y, pick(rp, 0.12 + H[at(x, y)] * 0.5 + (L > 0.12 ? 0.45 : L * 1.2))); }
  },
  oak_planks: planks(WOOD.oak), birch_planks: planks(WOOD.birch), pine_planks: planks(WOOD.pine),
  oak_log: logSide(hex('#85542e'), null, false, 'furrow', { hi: 1.3 }),   // 2026-11-30: deeper, richer brown (was a grey #5e5044 close to the leaves' value)
  oak_log_top: logTop(C.oak, hex('#6b4a2b')),
  birch_log: logSide(hex('#ece8dc'), hex('#3a3632'), true), birch_log_top: logTop(C.birch, hex('#e4e0d4')),
  pine_log: logSide(hex('#664429'), null, false, 'plated', { inner: 1, hi: 1.3 }), pine_log_top: logTop(C.pine, hex('#4a3020')),
  oak_leaves: leaves(null, { ramp: N_LEAF }), birch_leaves: leaves(null, { ramp: N_LEAF_LIGHT }), pine_leaves: leaves(null, { ramp: N_LEAF_DARK }),
  glass: (i) => {
    clear(i);
    const fr = R('#7ea4c4', '#b4d4ec', '#e6f4ff', '#ffffff');
    for (let k = 0; k < 16; k++) { px(i, k, 0, fr[2]); px(i, 0, k, fr[2]); px(i, k, 15, fr[0]); px(i, 15, k, fr[0]); }
    px(i, 0, 0, fr[3]); px(i, 15, 15, shade(fr[0], 0.8)); px(i, 1, 1, fr[1]); px(i, 14, 14, fr[0]);
    for (const [x0, y0, l] of [[3, 7, 5], [4, 8, 3], [9, 3, 3], [10, 12, 2]]) for (let s = 0; s < l; s++) px(i, x0 + s, y0 - s, [236, 248, 255, 200]);
  },
  water: (i, r) => {
    const rp = R('#1c4ab4', '#2462d0', '#2f7fff', '#58a4ff', '#a8d4ff').map(c => alpha(c, 170));
    const H = fbm(r, [[2, 2, 0.5], [4, 4, 0.5]]), ph = (r() * 16) | 0;
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      const w = Math.sin((x + 2 * y + ph) * Math.PI / 8 + H[at(x, y)] * 4);
      px(i, x, y, pick(rp, 0.3 + H[at(x, y)] * 0.4 + (w > 0.85 ? 0.4 : w < -0.6 ? -0.2 : 0)));
    }
  },
  lava: (i, r) => {
    const rp = R('#6a1408', '#a82a0a', '#e05010', '#ff8a1a', '#ffc840', '#fff4b0');
    const C2 = cells(r, 8, 4);
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { const k = at(x, y), e = C2.d2[k] - C2.d1[k]; px(i, x, y, pick(rp, e < 1 ? 0.92 : e < 2 ? 0.62 : 0.15 + C2.tone[C2.id[k]] * 0.35 + (e > 3.5 ? -0.12 : 0))); }
  },
  coal_ore: oreOn('stone', 'coal'), iron_ore: oreOn('stone', 'iron'), gold_ore: oreOn('stone', 'gold'),
  azurite_ore: oreOn('stone', hex('#2a5cff')), skycrystal_ore: oreOn('stone', hex('#4ae8f8')),
  crafting_top: (i, r) => {
    planks(WOOD.oak)(i, r);
    const D = R('#3a2414', '#5a3a1e', '#8a6038', '#c89860');
    for (let k = 1; k < 15; k++) { px(i, k, 1, D[0]); px(i, k, 14, D[1]); px(i, 1, k, D[0]); px(i, 14, k, D[1]); px(i, k, 2, D[3]); px(i, 2, k, D[3]); }
    for (let k = 3; k < 14; k++) { px(i, 5, k, D[1]); px(i, 10, k, D[1]); px(i, k, 5, D[1]); px(i, k, 10, D[1]); px(i, 6, k, D[2]); px(i, 11, k, D[2]); px(i, k, 6, D[2]); px(i, k, 11, D[2]); }
  },
  crafting_side: (i, r) => {
    planks(WOOD.oak)(i, r);
    const top = R('#6a4628', '#8a6038', '#b88a56');
    for (let x = 0; x < 16; x++) { px(i, x, 0, top[2]); px(i, x, 1, top[1]); px(i, x, 2, top[0]); }
    // saw
    for (let y = 4; y < 11; y++) for (let x = 3; x < 6; x++) px(i, x, y, x === 3 ? IRON[4] : IRON[2]);
    for (let y = 5; y < 11; y += 2) px(i, 6, y, IRON[1]);
    for (let y = 11; y < 14; y++) { px(i, 3, y, hex('#6a3a1a')); px(i, 4, y, hex('#8a5028')); px(i, 5, y, hex('#6a3a1a')); }
    // hammer
    for (let y = 6; y < 14; y++) px(i, 11, y, hex('#8a5028'));
    for (let x = 9; x < 14; x++) { px(i, x, 4, IRON[3]); px(i, x, 5, IRON[1]); }
  },
  crafting_front: (i, r) => {
    painters.crafting_side(i, r);
    for (let y = 4; y < 14; y++) for (let x = 2; x < 7; x++) px(i, x, y, get(i, x + 7, y)); // swap tool rack
    for (let x = 8; x < 14; x++) for (let y = 4; y < 13; y++) if ((x + y) % 4 === 0) px(i, x, y, hex('#4a2c16'));
    for (let x = 8; x < 14; x++) { px(i, x, 4, hex('#c89860')); px(i, x, 13, hex('#3a2414')); }
  },
  kiln_side: (i, r) => kilnBody(i, r),
  kiln_top: (i, r) => {
    // smooth stone slab in a chiselled frame with a sooty flue
    const H = fbm(r, [[4, 4, 1]]);
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      const e = Math.min(x, y, 15 - x, 15 - y);
      px(i, x, y, e === 0 ? KSTONE[x === 15 || y === 15 ? 1 : 4] : e === 1 ? KSTONE[x === 14 || y === 14 ? 3 : 1] : pick(KSTONE, 0.45 + H[at(x, y)] * 0.2));
    }
    for (let y = 5; y < 11; y++) for (let x = 5; x < 11; x++) { const d = Math.hypot(x - 7.5, y - 7.5); if (d < 3) px(i, x, y, d > 2.3 ? (x + y < 15 ? KSTONE[0] : KSTONE[4]) : hex(d < 1.3 ? '#141214' : '#2a2628')); }
  },
  kiln_front: (i, r) => { kilnBody(i, r); kilnMouth(i, false); },
  kiln_front_lit: (i, r) => { kilnBody(i, r); kilnMouth(i, true); },
  chest_side: (i, r) => {
    planks(ramp('#b07a3a', 6, 0.45, 1.25), { nails: false })(i, r);
    const B = R('#2a1a10', '#4a2e18', '#6a4424');
    for (let x = 0; x < 16; x++) { px(i, x, 0, B[2]); px(i, x, 15, B[0]); px(i, x, 5, B[0]); px(i, x, 6, B[1]); }
    for (let y = 0; y < 16; y++) { px(i, 0, y, B[2]); px(i, 15, y, B[0]); }
  },
  chest_top: (i, r) => {
    planks(ramp('#b07a3a', 6, 0.45, 1.25), { nails: false })(i, r);
    framed(i, R('#2a1a10', '#6a4424'));
    for (let k = 1; k < 15; k++) { px(i, k, 1, hex('#c89050')); px(i, 1, k, hex('#c89050')); }
  },
  chest_front: (i, r) => {
    painters.chest_side(i, r);
    const L = R('#3a3a46', '#9a9aa8', '#dcdce6', '#ffffff');
    for (let y = 3; y < 9; y++) for (let x = 6; x < 10; x++) px(i, x, y, x === 6 || y === 3 ? L[2] : x === 9 || y === 8 ? L[0] : L[1]);
    px(i, 7, 5, L[0]); px(i, 8, 5, L[0]); px(i, 7, 6, L[0]); px(i, 6, 3, L[3]);
  },
  torch: (i) => {
    // medieval torch (Leif 2026-11-28): a tar-wrapped head bound with cord, a bright 3-tone flame; the block shows
    // tile x 7..8 rows 6..15 (boxes [7,0,7,9,10,9]), the icon the whole sprite
    clear(i);
    const W = R('#4a2c12', '#7a4c22', '#a8703a'), C = R('#5a3818', '#9a6a2a', '#c89a4a'), F = [[255, 252, 224, 255], [255, 220, 90, 255], [255, 150, 40, 255], [220, 70, 20, 255]];
    for (let y = 10; y < 16; y++) { px(i, 7, y, W[y === 15 ? 0 : 2]); px(i, 8, y, W[y === 15 ? 0 : 1]); }
    px(i, 7, 8, C[2]); px(i, 8, 8, C[1]); px(i, 7, 9, C[1]); px(i, 8, 9, C[0]);           // cord-bound, tarred head
    px(i, 7, 7, F[2]); px(i, 8, 7, F[3]); px(i, 7, 6, F[1]); px(i, 8, 6, F[2]);           // flame base
    px(i, 7, 5, F[0]); px(i, 8, 5, F[1]); px(i, 7, 4, F[1]); px(i, 8, 3, F[2]);           // tongue of flame
  },
  tall_grass: plant(N_PLANT, null, 'grass'),
  red_flower: flowerP('#3f9a2a', '#e8283a', FLOWER_KINDS.red_flower), yellow_flower: flowerP('#3f9a2a', '#ffd82a', FLOWER_KINDS.yellow_flower),
  red_mushroom: plant(hex('#3f9a2a'), hex('#e0302e'), 'mushroom'), brown_mushroom: plant(hex('#3f9a2a'), hex('#a8784e'), 'mushroom'),
  reeds: (i, r) => {
    // sugar cane (Leif 2026-11-29 214312: "a lot more detail ... like actual grass at the base"): three jointed stalks
    // (yellow-green, a pale waxy node ring and a dark band under it every five texels), long arching blade leaves from the
    // upper nodes, a tuft of grass blades and a few dry straw sheaths at the foot. The 3D model (plantmodels.js) takes its
    // colours from here: leaves = the green texels, stalk = the lower rows, accent = the straw.
    clear(i);
    const st = R('#5e7a24', '#84a238', '#a8c454', '#d4e48c'), lf = R('#24581c', '#2f7224', '#3e8a2c', '#5aa83a'), dry = R('#8a7440', '#b89a58', '#d8c080');
    const stalks = [[3, 1, 0], [8, 0, 2], [12, 3, 4]];
    for (const [x, top, ph] of stalks) for (let y = top; y < 16; y++) {
      const k = (y + ph) % 5, ring = k === 0, band = k === 1;
      px(i, x, y, ring ? st[3] : band ? st[0] : st[2]); px(i, x + 1, y, ring ? st[2] : band ? st[0] : st[1]);
    }
    const blade = (pts, c) => { for (let j = 0; j < pts.length; j += 2) px(i, pts[j], pts[j + 1], c[j / 2 % c.length]); };
    blade([2, 3, 1, 4, 0, 5, 0, 6], [lf[3], lf[2], lf[1], lf[0]]);          // arching leaves off the upper nodes
    blade([5, 2, 6, 1, 7, 1], [lf[3], lf[2], lf[2]]);
    blade([10, 1, 11, 0], [lf[2], lf[3]]);
    blade([10, 5, 11, 6, 12, 7], [lf[3], lf[2], lf[1]]);
    blade([14, 2, 15, 3, 15, 4, 15, 5], [lf[3], lf[2], lf[1], lf[0]]);
    blade([7, 6, 6, 7, 5, 8], [lf[2], lf[1], lf[0]]);
    blade([1, 9, 0, 10], [lf[2], lf[1]]);
    blade([14, 8, 15, 9], [lf[2], lf[1]]);
    blade([0, 13, 1, 12, 1, 14, 2, 15], [lf[1], lf[2], lf[0], lf[1]]);    // grass round the foot
    blade([6, 12, 6, 13, 7, 14, 5, 15], [lf[2], lf[1], lf[2], lf[0]]);
    blade([10, 11, 10, 12, 11, 15], [lf[3], lf[2], lf[1]]);
    blade([14, 12, 15, 11, 14, 13, 15, 15], [lf[2], lf[3], lf[1], lf[0]]);
    blade([2, 11, 2, 12, 9, 13, 13, 14], [dry[1], dry[2], dry[0], dry[1]]); // dry sheaths
  },
  oak_sapling: (i, r) => {
    clear(i); const lp = ramp('#3fae2a', 4, 0.5, 1.3);
    for (let y = 9; y < 16; y++) { px(i, 7, y, hex('#7a5030')); px(i, 8, y, hex('#4a2e18')); }
    for (let y = 2; y < 11; y++) for (let x = 3; x < 13; x++) { const d = (x - 7.5) ** 2 + (y - 6) ** 2; if (d < 17 && ((x * 7 + y * 3) % 5 !== 0)) px(i, x, y, pick(lp, 0.9 - d / 22 - (x + y - 13) * 0.04)); }
    finish(i, { edge: false });
  },
  cactus_side: (i, r) => {
    const rp = R('#14502a', '#1e6e30', '#2a8c38', '#3caa44', '#62c858');
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { const rib = [0.0, 0.3, 0.55, 0.7, 0.55, 0.3, 0.55, 0.75, 0.62, 0.4, 0.55, 0.72, 0.6, 0.4, 0.3, 0.0][x]; px(i, x, y, pick(rp, rib)); }
    for (let y = 0; y < 16; y += 4) for (const x of [3, 8, 12]) { const yy = (y + x) & 15; px(i, x, yy, hex('#f4f0c8')); px(i, x + 1, yy, hex('#a8a070')); }
  },
  cactus_top: (i, r) => {
    const rp = R('#14502a', '#2a8c38', '#3caa44', '#62c858', '#8adc70');
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { const d = Math.max(Math.abs(x - 7.5), Math.abs(y - 7.5)) | 0; px(i, x, y, d === 7 ? rp[0] : pick(rp, 0.3 + (d % 3 === 0 ? 0.3 : 0) + (x < y ? 0.1 : 0))); }
    for (const [x, y] of [[4, 4], [11, 4], [4, 11], [11, 11], [7, 7]]) px(i, x, y, hex('#f4f0c8'));
  },
  bricks: bricks(R('#6a2a1e', '#8e3a28', '#b24c32', '#cc6640', '#e48a5c'), R('#9a8e82', '#b8aca0', '#d0c4b6', '#e4dacc')),
  stone_bricks: bricks(PAL.stone.slice(1), R('#2e303a', '#40424e', '#4e5260'), 8, 8),
  ember_bricks: bricks(R('#1e080e', '#341018', '#4a1820', '#64222a', '#82343a'), R('#120408', '#1e080c', '#2a0c10'), 8, 4, {
    after: (img, r, M) => { for (let k = 0; k < 5; k++) { const x = (r() * 16) | 0, y = (r() * 16) | 0; if (M[at(x, y)]) pxw(img, x, y, hex(k & 1 ? '#ff6a20' : '#c03a14')); } },
  }),
  bookshelf: (i, r) => {
    // cartoony shelf: chunky colourful spines with soft two-tone shading on clean wooden boards, no black gaps
    const W = ramp('#b07d46', 4, 0.78, 1.12), back = hex('#6e4a2c');
    const books = [R('#9a3438', '#c24a48', '#d86a5e'), R('#2e5c9a', '#3e78c0', '#5e96d6'), R('#3a8a4e', '#4caa62', '#6cc47c'), R('#b88a2c', '#d8aa40', '#ecc664'), R('#6e3e9a', '#8a56b8', '#a676cc'), R('#2e8a8a', '#3eaaa6', '#64c4bc'), R('#a85a2a', '#c8743a', '#de9256')];
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) px(i, x, y, back);
    for (const y0 of [1, 9]) {
      let x = 1;
      while (x < 15) {
        const w = Math.min(15 - x, 2 + (r() < 0.3 ? 1 : 0)), h = 5 + (r() < 0.55 ? 1 : 0), B = books[(r() * books.length) | 0];
        for (let s = 0; s < w; s++) for (let y = y0 + 6 - h; y < y0 + 6; y++) px(i, x + s, y, B[s === 0 ? 2 : s === w - 1 ? 0 : 1]);
        px(i, x, y0 + 6 - h, B[2]);
        for (let s = 0; s < w; s++) px(i, x + s, y0 + 3, mix(B[1], [255, 240, 200], 0.35));   // label band
        x += w;
      }
      for (let x2 = 0; x2 < 16; x2++) { px(i, x2, y0 - 1, W[3]); px(i, x2, y0 + 6, W[2]); }
    }
    for (let x = 0; x < 16; x++) { px(i, x, 0, W[3]); px(i, x, 7, W[1]); px(i, x, 15, W[1]); }
    for (let y = 0; y < 16; y++) { px(i, 0, y, W[2]); px(i, 15, y, W[1]); }
  },
  glow_lamp: (i, r) => {
    const F = R('#c87818', '#f0a830', '#ffd060', '#ffec9a', '#fffbe0'), W = R('#3a2410', '#6a4420', '#9a6a38');
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      const d = Math.max(Math.abs(x - 7.5), Math.abs(y - 7.5));
      px(i, x, y, d > 6.5 ? W[x === 0 || y === 0 ? 2 : x === 15 || y === 15 ? 0 : 1] : (x === 5 || x === 10 || y === 5 || y === 10) ? W[1] : pick(F, 1 - Math.hypot(x - 7.5, y - 7.5) / 9));
    }
  },
  farmland: (i, r) => {
    const rp = R('#24140a', '#3a2214', '#4e3020', '#644028', '#7a5034');
    const H = fbm(r, [[4, 4, 1]]);
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { const fy = y & 3; px(i, x, y, fy === 0 ? rp[0] : fy === 1 ? rp[4] : pick(rp, 0.35 + H[at(x, y)] * 0.35)); }
  },
  wheat_0: (i, r) => crop(i, r, 0), wheat_1: (i, r) => crop(i, r, 1), wheat_2: (i, r) => crop(i, r, 2), wheat_3: (i, r) => crop(i, r, 3),
  // two-block bed (blocks.js BED): on top tiles the image bottom (y 15) points from foot to head;
  // the box is 9/16 high, so only rows 7..15 of the side and end tiles show
  bed_foot_top: (i, r) => {
    const Rd = R('#7e1a22', '#9a2430', '#ac2c36', '#bc3a40'), H = fbm(r, [[4, 4, 1]]);
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      const edge = x === 0 || x === 15;
      px(i, x, y, y < 2 ? Rd[y === 0 ? 1 : 3] : edge ? Rd[0] : Rd[(x + 2 * y) % 7 === 0 ? 1 : H[at(x, y)] > 0.62 ? 3 : 2]);
    }
  },
  bed_head_top: (i, r) => {
    const Rd = R('#7e1a22', '#9a2430', '#ac2c36', '#bc3a40'), Wt = R('#bcbfc8', '#d2d4dc', '#e2e3e8', '#eeeef2'), H = fbm(r, [[4, 4, 1]]);
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      const edge = x === 0 || x === 15;
      let c;
      if (y < 6) c = edge ? Rd[0] : Rd[(x + 2 * y) % 7 === 0 ? 1 : H[at(x, y)] > 0.62 ? 3 : 2];   // blanket, continued from the foot
      else if (y < 8) c = Wt[y === 6 ? 3 : 1];                                                     // folded sheet
      else if (x >= 2 && x <= 13 && y >= 9 && y <= 14) c = Wt[y === 9 || x === 2 ? 3 : y === 14 || x === 13 ? 0 : 2];   // pillow
      else c = Wt[edge || y === 15 ? 0 : 1];
      px(i, x, y, c);
    }
  },
  bed_side: (i, r) => {
    const Rd = R('#7e1a22', '#9a2430', '#ac2c36', '#bc3a40'), W = WOOD.oak;
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++)
      px(i, x, y, y < 8 ? Rd[y === 7 ? 3 : 2] : y < 11 ? Rd[y === 10 ? 1 : (x * 5 + y) % 9 === 0 ? 3 : 2] : y === 11 ? hex('#d2d4dc') : y < 14 ? W[y === 12 ? 4 : 3] : W[1]);
  },
  bed_foot_end: (i, r) => {
    const Rd = R('#7e1a22', '#9a2430', '#ac2c36', '#bc3a40'), W = WOOD.oak;
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      const leg = x < 3 || x > 12;
      px(i, x, y, y < 8 ? Rd[y === 7 ? 3 : 2] : y < 12 ? Rd[y === 11 ? 1 : 2] : y < 14 ? W[y === 12 ? 4 : 3] : leg ? W[2] : W[0]);
    }
  },
  bed_head_end: (i, r) => {
    const W = WOOD.oak;
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      const leg = x < 3 || x > 12;
      px(i, x, y, y < 8 ? W[3] : y === 8 ? W[4] : y < 11 ? hex(y === 9 ? '#e2e3e8' : '#c8cad2') : y < 14 ? W[((x >> 2) & 1) ? 3 : 2] : leg ? W[2] : W[0]);
    }
  },
  bed_icon: (i, r) => {
    const Rd = R('#7e1a22', '#9a2430', '#ac2c36', '#bc3a40'), W = WOOD.oak;
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) px(i, x, y, [0, 0, 0, 0]);
    for (let x = 1; x < 15; x++) { for (let y = 6; y < 10; y++) px(i, x, y, x < 5 ? hex(y === 6 ? '#eeeef2' : '#d2d4dc') : Rd[y === 6 ? 3 : y === 9 ? 1 : 2]); for (let y = 10; y < 12; y++) px(i, x, y, W[y === 10 ? 4 : 2]); }
    for (const x of [1, 2, 13, 14]) px(i, x, 12, W[1]);
    for (let y = 3; y < 10; y++) { px(i, 1, y, W[3]); px(i, 2, y, W[2]); }
  },
  arcane_top: (i, r) => {
    const Rd = R('#5a1020', '#8a1c2c', '#c0303a', '#e0544c'), Ob = R('#120c1c', '#2a1838', '#46305e');
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) px(i, x, y, pick(Rd, 0.5 + ((x * 3 + y * 5) % 7 === 0 ? -0.3 : 0) + (x + y < 8 ? 0.2 : 0)));
    framed(i, [Ob[0], Ob[2]]);
    for (let k = 1; k < 15; k++) { px(i, k, 1, Ob[1]); px(i, 1, k, Ob[1]); px(i, k, 14, Ob[1]); px(i, 14, k, Ob[1]); }
    const G = R('#c08a20', '#ffd060', '#fff4c0');
    for (const [x, y] of [[7, 4], [8, 4], [6, 5], [9, 5], [5, 7], [10, 7], [5, 8], [10, 8], [6, 10], [9, 10], [7, 11], [8, 11]]) px(i, x, y, G[1]);
    px(i, 7, 7, G[2]); px(i, 8, 8, G[0]); px(i, 8, 7, G[1]); px(i, 7, 8, G[1]);
  },
  arcane_side: (i, r) => {
    const Ob = R('#0c0814', '#1a1028', '#2a1838', '#46305e', '#6a4a8a'), Rd = R('#5a1020', '#8a1c2c', '#c0303a', '#e0544c');
    painters.obsidian(i, r);
    for (let x = 0; x < 16; x++) { for (let y = 0; y < 4; y++) px(i, x, y, Rd[y === 0 ? 3 : y === 3 ? 0 : 2]); px(i, x, 4, Ob[0]); }
    for (const [x, y] of [[3, 9], [8, 11], [12, 8]]) { px(i, x, y, hex('#e8c060')); px(i, x + 1, y + 1, hex('#6a4a1a')); }
    void Ob;
  },
  lore_tablet: (i, r) => {
    painters.stone_bricks(i, r);
    const S = R('#3a342c', '#544c40', '#6e6454', '#8a806c', '#a89c84');
    for (let y = 2; y < 14; y++) for (let x = 2; x < 14; x++) px(i, x, y, x === 2 || y === 2 ? S[0] : x === 13 || y === 13 ? S[4] : pick(S, 0.45 + ((x * 3 + y * 7) % 10 === 0 ? -0.15 : 0)));
    // carved rune lines, a little gold left in the grooves
    for (let row = 0; row < 2; row++) for (let k = 0; k < 3; k++) carveRune(i, 3 + k * 4, 3 + row * 5, (k + row * 3), S[0], S[4], hex('#c09a44'));
  },
  ember_portal: (i, r) => {
    // swirling gate (Leif 2026-11-28): violet vortex arms around an off-centre eye, bright filaments, a few sparks;
    // the chunk shader may rotate / scroll it (anim 4) - the art already reads as motion when still
    const rp = R('#1a0636', '#3a0e72', '#6420b4', '#9a48e8', '#cc88ff', '#f4d8ff').map(c => alpha(c, 215));
    const H = fbm(r, [[2, 2, 0.5], [4, 4, 0.5]]), cx = 7.5 + (r() - 0.5) * 3, cy = 7.5 + (r() - 0.5) * 3;
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      const dx = x + 0.5 - cx, dy = y + 0.5 - cy, d = Math.hypot(dx, dy), a = Math.atan2(dy, dx);
      const sw = Math.sin(a * 2 + d * 0.9 - H[at(x, y)] * 4.5);                   // two spiral arms
      let t = 0.28 + H[at(x, y)] * 0.3 + (sw > 0.55 ? 0.3 : sw > 0.2 ? 0.12 : 0) - Math.min(0.25, d * 0.03);
      if (d < 1.6) t = 0.95;                                                         // the bright eye
      px(i, x, y, pick(rp, t));
    }
    for (let k = 0; k < 5; k++) { const x = (r() * 16) | 0, y = (r() * 16) | 0; pxw(i, x, y, alpha([255, 240, 255], 240)); pxw(i, x + 1, y, rp[4]); }
  },
  void_portal: (i, r) => {
    // the void: near-black blue depths with a faint nebula and pin-sharp stars (white, cyan, violet) with dim halos
    const rp = R('#02040a', '#05101e', '#0a1c30', '#123048', '#1c4660').map(c => alpha(c, 244));
    const H = fbm(r, [[2, 2, 0.6], [4, 4, 0.4]]);
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) px(i, x, y, pick(rp, H[at(x, y)] * 0.8));
    for (let k = 0; k < 9; k++) {
      const x = (r() * 16) | 0, y = (r() * 16) | 0, c = k < 3 ? [255, 255, 255, 255] : k < 6 ? [130, 230, 255, 255] : [200, 150, 255, 255];
      pxw(i, x, y, c); if (k < 4) { const h = alpha(mix(c, rp[2], 0.6), 250); pxw(i, x + 1, y, h); pxw(i, x - 1, y, h); pxw(i, x, y + 1, h); pxw(i, x, y - 1, h); }
    }
  },
  cinderstone: rock(R('#3a1014', '#5a1c1e', '#7a2a28', '#9a3a34', '#b8564a', '#d4786a'), { cracks: 1 }),
  sunshard: (i, r) => crystalBlock(R('#a86418', '#e09a30', '#ffcc60', '#ffe8a0', '#fffbe8'))(i, r),
  ashsoil: (i, r) => {
    dirtP(R('#1e1614', '#322622', '#463630', '#5a4438', '#725a4c', '#8c7262'), false)(i, r);
    for (let k = 0; k < 3; k++) { const x = (r() * 16) | 0, y = (r() * 16) | 0; pxw(i, x, y, hex('#ff6a20')); pxw(i, x + 1, y, hex('#8a2a10')); }
  },
  ember_quartz_ore: (i, r) => { painters.cinderstone(i, r); oreClusters(i, r, R('#a89a8a', '#e8e0d2', '#fffaf0', '#ffffff'), 4, 5); },
  quartz_block: (i, r) => ashlar(i, r, R('#a8a090', '#c8c0b0', '#dcd6c8', '#ece8de', '#faf8f2')),
  magma_rock: (i, r) => {
    const rp = R('#1e0806', '#3a120a', '#5a2010', '#7a3018'), F = R('#c02a0a', '#ff7a14', '#ffc040', '#fff0a0');
    const C2 = cells(r, 7, 4.5);
    const H = new Float32Array(256);
    for (let k = 0; k < 256; k++) { const e = C2.d2[k] - C2.d1[k]; H[k] = e < 1.2 ? 0 : 0.4 + C2.tone[C2.id[k]] * 0.4; }
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { const k = at(x, y), e = C2.d2[k] - C2.d1[k]; px(i, x, y, e < 0.6 ? F[2] : e < 1.2 ? F[1] : pick(rp, 0.2 + H[k] * 0.7 + lightOf(H, x, y) * 1.2)); }
  },
  palestone: rock(R('#8a8468', '#aca688', '#c8c2a2', '#dcd6b6', '#ece6c8', '#f8f4e0'), { cracks: 1 }),
  riftstone: (i, r) => {
    const rp = R('#1a2222', '#283232', '#364242', '#465454', '#5a6a68');
    rock(rp, { cellW: 0.12, c: 0.6, k: 0.9 })(i, r);
    // carved ring with four runes and a faint jade glow in the grooves
    for (let a = 0; a < 40; a++) { const x = Math.round(7.5 + Math.cos(a / 40 * 6.283) * 6), y = Math.round(7.5 + Math.sin(a / 40 * 6.283) * 6); px(i, x, y, a % 4 === 0 ? hex('#5aa88a') : hex('#0c1010')); if (x < 15 && y < 15 && a % 2) px(i, x + 1, y + 1, rp[4]); }
    carveRune(i, 6, 5, 3, hex('#0a0e0e'), rp[4], hex('#4e8a74'));
  },
  void_crystal: (i, r) => {
    clear(i); const rp = R('#4a1880', '#7a30c0', '#b060f0', '#d890ff', '#f8e0ff');
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      const dx = x - 7.5, dy = y - 7.5, d = Math.abs(dx) + Math.abs(dy);
      if (d < 7.5) px(i, x, y, d > 6.5 ? rp[0] : pick(rp, (dx < 0 ? 0.25 : 0) + (dy < 0 ? 0.35 : 0) + 0.2 + (Math.abs(dx) < 1 || Math.abs(dy) < 1 ? 0.2 : 0)));
    }
    px(i, 5, 5, rp[4]); px(i, 6, 4, rp[4]);
  },
  pumpkin_side: (i, r) => {
    const rp = R('#8a3a08', '#c05a10', '#e87a18', '#f89a30', '#ffc060');
    const rib = [0.05, 0.45, 0.7, 0.78, 0.6, 0.3, 0.6, 0.78, 0.72, 0.45, 0.25, 0.55, 0.75, 0.7, 0.45, 0.2];
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) px(i, x, y, pick(rp, rib[x] + (y === 0 ? 0.15 : y === 15 ? -0.2 : 0)));
  },
  pumpkin_top: (i, r) => {
    const rp = R('#8a3a08', '#c05a10', '#e87a18', '#f89a30', '#ffc060');
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { const d = Math.hypot(x - 7.5, y - 7.5), a = Math.atan2(y - 7.5, x - 7.5); px(i, x, y, pick(rp, 0.55 + Math.cos(a * 6) * 0.18 - d * 0.02 + (x + y < 15 ? 0.1 : -0.05))); }
    const S = R('#2a3a10', '#4a6a1e', '#6a9a2a');
    for (let y = 6; y < 10; y++) for (let x = 6; x < 10; x++) px(i, x, y, S[x === 6 || y === 6 ? 2 : x === 9 || y === 9 ? 0 : 1]);
  },
  jack_front: (i, r) => {
    painters.pumpkin_side(i, r);
    const F = R('#c86a10', '#ffb030', '#ffe070', '#fffbd0');
    const face = ['', '', '', '', '...##....##.', '..#ff#..#ff#', '..#ff#..#ff#', '...##....##.', '', '..##########', '..#ffffffff#', '...#ff##ff#.', '....##..##..'];
    face.forEach((row, y) => [...row].forEach((ch, x) => { if (ch === 'f') px(i, x + 1, y, y > 9 ? F[1] : F[2]); else if (ch === '#') px(i, x + 1, y, F[0]); }));
    px(i, 4, 5, F[3]); px(i, 10, 5, F[3]);
  },
  blastkeg_side: (i, r) => {
    const Rd = R('#6a1010', '#9a1c1c', '#c83030', '#e85046'), Wt = R('#a8a49a', '#d8d4ca', '#f4f2ea');
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      const stick = x % 4, base = stick === 0 ? 0.1 : stick === 1 ? 0.85 : 0.55;
      px(i, x, y, y > 5 && y < 10 ? Wt[y === 6 ? 2 : y === 9 ? 0 : 1] : pick(Rd, base));
    }
    const B = hex('#28242a');
    for (let x = 3; x < 13; x++) if (x % 3 !== 2) { px(i, x, 7, B); px(i, x, 8, x % 3 === 0 ? B : Wt[1]); }
  },
  blastkeg_top: (i, r) => {
    const Rd = R('#6a1010', '#9a1c1c', '#c83030', '#e85046');
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { const cx = (x & 3) - 1.5, cy = (y & 3) - 1.5; px(i, x, y, cx * cx + cy * cy > 3.5 ? Rd[0] : pick(Rd, 0.6 - (cx + cy) * 0.12)); }
    for (const [x, y] of [[7, 7], [8, 7], [7, 8], [8, 8]]) px(i, x, y, hex('#28242a'));
    px(i, 8, 6, hex('#c8a060')); px(i, 9, 5, hex('#c8a060'));
  },
  ladder: (i) => {
    clear(i); const W = WOOD.oak;
    for (let y = 0; y < 16; y++) { px(i, 2, y, W[4]); px(i, 3, y, W[2]); px(i, 12, y, W[4]); px(i, 13, y, W[2]); }
    for (const y of [2, 6, 10, 14]) for (let x = 2; x < 14; x++) { px(i, x, y, W[5]); px(i, x, y + 1, W[1]); }
    for (const y of [2, 6, 10, 14]) { px(i, 3, y, W[0]); px(i, 12, y, W[0]); }
  },
  door_bottom: doorP('oak', false), door_top: doorP('oak', true),
  iron_block: metalBlock(IRON), gold_block: metalBlock(GOLD),
  skycrystal_block: crystalBlock(SKY),
  azurite_block: (i, r) => {
    bricks(AZURE, R('#081248', '#0c1a6a'), 8, 8, { rough: 0.15 })(i, r);
    for (let k = 0; k < 6; k++) { const x = (r() * 16) | 0, y = (r() * 16) | 0; pxw(i, x, y, hex('#f0e090')); }
  },
  // ---- items ----
  item_stick: itemShape(['', '', '', '............ws', '...........ws', '..........ws', '.........ws', '........ws', '.......ws', '......ws', '.....ws', '....ws', '...ws'], { w: hex('#b4844a'), s: hex('#6a4420') }, { edge: false }),
  item_coal: (i, r) => {
    clear(i);
    const pat = ['', '', '', '.....##.', '....#ll##..', '...#lh#ll##.', '...##l#####d', '..##l####ldd', '..#l####l#dd', '..######dddd', '...####dddd', '....##ddd', '.....dd'];
    pat.forEach((row, y) => [...row].forEach((ch, x) => { const c = { '#': COAL[1], l: COAL[2], h: COAL[3], d: COAL[0] }[ch]; if (c) px(i, x + 1, y, c); }));
    finish(i, { edge: false });
  },
  item_iron_ingot: ingot(IRON), item_gold_ingot: ingot(GOLD),
  item_azurite: gem(hex('#2a5cff')), item_skycrystal: gem(hex('#4ae8f8')), item_ember_quartz: gem(hex('#ece4d4')),
  item_ember_core: blob(hex('#ff8a20'), [255, 244, 160, 255]), item_void_eye: (i, r) => {
    blob(hex('#2fd0a0'))(i, r);
    for (let y = 6; y < 11; y++) { px(i, 8, y, hex('#06140f')); if (y > 6 && y < 10) px(i, 7, y, hex('#0e2a22')); }
  },
  item_flint: itemShape(['', '', '', '.......##', '......#ll#', '.....#lh###', '....#l#####', '....#l######', '...#l#######d', '...#######ddd', '....####dddd', '.....##ddd', '......dd'],
    { '#': hex('#4a4a56'), l: hex('#767684'), h: hex('#b0b0c0'), d: hex('#2a2a34') }, { edge: false }),
  item_spore_sac: blob(hex('#7adf4a'), [40, 120, 30, 255]), item_sunshard_dust: (i, r) => {
    clear(i); const rp = R('#c08a20', '#ffcc50', '#ffe890', '#fffbe0');
    for (let y = 6; y < 14; y++) for (let x = 2; x < 14; x++) { const d = (x - 7.5) ** 2 / 30 + (y - 13.5) ** 2 / 50; if (d < 1 && y > 13 - (6 - Math.abs(x - 7.5) * 0.9)) px(i, x, y, pick(rp, 1 - d - (x - 7.5) * 0.03)); }
    for (const [x, y] of [[4, 4], [10, 3], [7, 2], [12, 6]]) px(i, x, y, rp[3]);
    finish(i, { edge: false });
  },
  item_flint_striker: (i, r) => { tool('shovel', [70, 70, 80, 255])(i, r); },
  item_string: itemShape(['', '', '...##.......', '....l##.....', '.......#....', '.......#....', '......#.....', '.....l......', '.....#......', '......##....', '........#...', '........l...', '.......#....', '', '', ''], { '#': [236, 236, 240, 255], l: [190, 190, 204, 255] }, { edge: false, outline: true }),
  item_feather: itemShape(['', '...........##.', '..........#ll#', '.........#lll#', '........#lls#', '.......#lls#', '......#lls#', '.....#lls#', '....#lls#', '...#ls#', '..#s#', '.s#', 's'],
    { '#': [248, 248, 250, 255], l: [216, 220, 232, 255], s: [150, 150, 170, 255] }, { edge: false }),
  item_arrow: itemShape(['', '', '..........hhh', '...........Hh', '..........w.h', '.........w', '........w', '.......w', '......w', '.....w', '..f.w', '..ffw', '..fff', ''],
    { w: hex('#9a6a38'), h: hex('#a8a8b8'), H: hex('#e8e8f0'), f: hex('#f0f0f4') }, { edge: false }),
  item_bow: (i) => {
    // a recurve stave bowing to the top right, lit along its outer edge, a cord-wrapped grip, horn nocks, a pale string
    clear(i);
    const B = R('#4a2c12', '#7a4c22', '#a8703a', '#cc9a5e');
    const arc = [[3, 1], [4, 1], [5, 1], [6, 2], [7, 2], [8, 3], [9, 4], [10, 5], [11, 6], [12, 7], [12, 8], [13, 9], [13, 10], [14, 11], [14, 12], [14, 13]];
    arc.forEach(([x, y], k) => { px(i, x, y, B[k % 5 === 0 ? 3 : 2]); px(i, x - 1, y + 1, B[k < 3 || k > 12 ? 0 : 1]); });
    for (let n = 0; n < 12; n++) px(i, 3 + n, 2 + n, [232, 232, 236, 255]);   // the string
    for (const [x, y] of [[10, 5], [11, 6], [12, 7]]) { px(i, x, y, WRAP[1]); px(i, x - 1, y + 1, WRAP[0]); }   // the grip
    px(i, 3, 1, [236, 228, 208, 255]); px(i, 14, 13, [236, 228, 208, 255]);   // horn nocks
    finish(i, { edge: false });
  },
  item_bone: itemShape(['', '', '..........#l', '.........#lll', '..........##d', '........##d', '.......##d', '......##d', '.....##d', '....##d', '..##d', '.ll#d', '.l##', '..#'], { '#': [236, 228, 208, 255], l: [252, 250, 240, 255], d: [180, 168, 144, 255] }, { edge: false }),
  item_leather: itemShape(['', '', '', '...########', '..#llllllll#', '..#l######l#.', '.##l######l##', '.##l######l##', '..#l######l#', '..#l######l#', '..#llllllll#', '...###..###'], { '#': hex('#8a5030'), l: hex('#b0704a') }),
  item_wheat_seeds: (i, r) => {
    clear(i);
    for (const [x, y] of [[5, 6], [9, 5], [7, 8], [11, 8], [4, 10], [8, 11], [10, 12], [6, 13]]) { px(i, x, y, hex('#8acc4a')); px(i, x + 1, y, hex('#4a8a2a')); px(i, x, y - 1, hex('#c0e880')); }
    finish(i, { edge: false });
  },
  item_wheat: (i) => {
    clear(i); const G = R('#8a6a1c', '#c89a30', '#e8c45a', '#fff0a0');
    for (let n = 0; n < 13; n++) { px(i, 2 + n, 14 - n, n < 6 ? hex('#8aa040') : G[1]); if (n > 5) { px(i, 3 + n, 14 - n, G[2]); px(i, 1 + n, 13 - n, G[2]); if (n % 2) { px(i, 4 + n, 13 - n, G[3]); px(i, n, 13 - n, G[1]); } } }
    finish(i, { edge: false });
  },
  item_bread: itemShape(['', '', '', '', '', '....######....', '..##llllll##..', '.#lllhlllhll#.', '.#l##l##l###d.', '.############d', '.d##########d', '..dddddddddd', '', '', '', ''], { '#': hex('#c0843a'), l: hex('#e0a858'), h: hex('#f8d090'), d: hex('#8a5424') }),
  item_apple: itemShape(['', '.......s', '.......sLL', '....##.s##', '..##ll####', '.##lh#######', '.#lh########', '.#l#########', '.###########', '..#########d', '...#######d', '....##.##'], { '#': hex('#d82a2a'), l: hex('#f06060'), h: hex('#ffd0d0'), d: hex('#901818'), s: hex('#5a3818'), L: hex('#4ab03a') }),
  item_golden_apple: itemShape(['', '.......s', '.......sLL', '....##.s##', '..##ll####', '.##lh#######', '.#lh########', '.#l#########', '.###########', '..#########d', '...#######d', '....##.##'], { '#': hex('#f0c030'), l: hex('#ffe070'), h: hex('#fffbe0'), d: hex('#b07a14'), s: hex('#5a3818'), L: hex('#4ab03a') }),
  item_raw_meat: (i, r) => meat(i, hex('#e05a6a'), hex('#fff0e8')), item_cooked_meat: (i, r) => meat(i, hex('#9a522a'), hex('#e0b080')),
  item_raw_chicken: (i, r) => drumstick(i, hex('#f0b8a8')), item_cooked_chicken: (i, r) => drumstick(i, hex('#d08a40')),
  item_bucket: bucket(null), item_water_bucket: bucket(hex('#3a7aff')), item_lava_bucket: bucket(hex('#ff8a1a')),
  item_book: itemShape(['', '', '...#########', '..#rrrrrrrrr#', '..#rgrrrrrrr#', '..#rrrrrrrrr#', '..#rr#####rr#', '..#rrrrrrrrr#', '..#rrrrrrrrr#', '..#rrrrrrrrr#', '..#rrrrrrrrr#', '..#ppppppppp#', '...#########'], { '#': hex('#6a2418'), r: hex('#a8382a'), g: hex('#f0c040'), p: hex('#f0e8d0') }),
  item_paper: itemShape(['', '', '...########', '...#llllll#', '...#l####l#', '...#llllll#', '...#l###ll#', '...#llllll#', '...#l####l#', '...#llllll#', '...########'], { '#': [222, 218, 204, 255], l: [250, 248, 240, 255] }),
  item_reed_stalk: (i, r) => {
    clear(i); const rp = R('#3e7a26', '#5ea03a', '#86c850', '#b8e478');
    for (let n = 0; n < 12; n++) { px(i, 3 + n, 13 - n, n % 4 === 0 ? rp[3] : rp[2]); px(i, 4 + n, 13 - n, rp[1]); }
    finish(i, { edge: false });
  },
  item_oak_door: (i, r) => {
    painters.door_top(i, r); const top = new Uint8ClampedArray(i); painters.door_bottom(i, r); const bot = new Uint8ClampedArray(i);
    clear(i);
    for (let y = 0; y < 16; y++) for (let x = 0; x < 8; x++) { const src = y < 8 ? top : bot, sy = (y % 8) * 2, sx = x * 2; const k = (sy * 16 + sx) * 4; px(i, x + 4, y, [src[k], src[k + 1], src[k + 2], 255]); }
    finish(i, { edge: false });
  },
  item_heart_of_dawn: (i, r) => {
    clear(i); const rp = R('#c05a10', '#ff9a30', '#ffc860', '#fff0b0', '#ffffff');
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { const d = Math.hypot(x - 7.5, y - 7.5); if (d < 5.8) px(i, x, y, pick(rp, 1 - d / 6 - (x + y - 15) * 0.03)); }
    for (const [x, y] of [[7, 0], [8, 0], [0, 7], [15, 8], [7, 15], [2, 2], [13, 13], [13, 2], [2, 13]]) px(i, x, y, rp[2]);
    finish(i, { edge: false });
  },
});
function meat(img, col, fat) {
  clear(img); const rp = ramp(col, 4, 0.6, 1.25);
  const pat = ['', '', '', '.....####', '...##llll##', '..#ll####ll#', '..#l######l#', '.#l###ff###d', '.#l##ffff##d', '.#l###ff###d', '..#l######d', '..##dddddd', '....###'];
  pat.forEach((row, y) => [...row].forEach((ch, x) => { const c = { '#': rp[2], l: rp[3], d: rp[0], f: fat }[ch]; if (c) px(img, x + 1, y, c); }));
  finish(img, { edge: false });
}
function drumstick(img, col) {
  clear(img); const rp = ramp(col, 4, 0.6, 1.25), bone = [240, 234, 220, 255];
  const pat = ['', '', '...####', '..#llll#', '.#ll####', '.#l######', '.#l#######', '.#########d', '..#######dd', '...#####dd', '....##ddd.b', '.......d.bb', '..........bb', '.........b..b'];
  pat.forEach((row, y) => [...row].forEach((ch, x) => { const c = { '#': rp[2], l: rp[3], d: rp[1], b: bone }[ch]; if (c) px(img, x + 1, y, c); }));
  finish(img, { edge: false });
}
function bucket(fill) {
  const M = R('#4a4c5c', '#7a7c8c', '#a8aab6', '#d0d2dc', '#f4f4f8');
  return (img) => {
    clear(img);
    for (let y = 4; y < 14; y++) { const w = y < 6 ? 6 : 6 - Math.floor((y - 6) / 3); for (let x = 8 - w; x < 8 + w; x++) px(img, x, y, x === 8 - w ? M[3] : x === 7 + w ? M[0] : (x - (8 - w)) < 3 ? M[2] : M[1]); }
    for (let x = 2; x < 14; x++) { px(img, x, 4, M[4]); px(img, x, 5, fill ? (x === 2 || x === 13 ? M[2] : fill) : (x === 2 || x === 13 ? M[2] : M[0])); }
    if (fill) for (let x = 4; x < 9; x++) px(img, x, 5, shade(fill, 1.3));
    for (let x = 4; x < 12; x++) px(img, x, 2 - (x > 5 && x < 10 ? 1 : 0), M[1]);
    px(img, 3, 3, M[1]); px(img, 12, 3, M[1]);
    finish(img, { edge: false });
  };
}
function crop(img, r, s) {
  // wheat, four stages (Leif 2026-11-28: crops must look edible): sprouts, blades, green ears forming, golden ears
  // heavy with grain (2-px heads with alternating bright kernels and pale awns), each stalk its own height
  clear(img);
  const G = R('#2e7a22', '#3f9e2c', '#62c83c', '#9ae868', '#d0ff9a'), Y = R('#8a5a18', '#b8842a', '#dcae3a', '#f2d258', '#ffee9c');
  const stalks = s === 0 ? [1, 4, 7, 10, 13] : [1, 3, 6, 8, 11, 13];
  for (let k = 0; k < stalks.length; k++) {
    const x0 = stalks[k], j = (k * 5 + 3) % 3, h = s === 0 ? 2 + j : s === 1 ? 5 + j : s === 2 ? 9 + j : 12 + j;
    const lean = k & 1 ? 1 : -1;
    for (let y = 0; y < h; y++) {
      const t = y / h, x = x0 + (t > 0.6 ? lean : 0), yy = 15 - y;
      if (s === 3 && y >= h - 5) {   // golden ear: two columns, alternating kernels, a dark seam between
        const top = y === h - 1, left = (y & 1) ? Y[4] : Y[3], right = (y & 1) ? Y[2] : Y[3];
        if (top) { px(img, x, yy, Y[3]); px(img, x + 1, yy - 1, Y[4]); px(img, x - 1, yy - 1, Y[4]); px(img, x, yy - 2, Y[4]); }   // awns
        else { px(img, x, yy, left); px(img, x + 1, yy, right); if ((y & 1) === 0) px(img, x - 1, yy, Y[1]); }
        continue;
      }
      if (s === 2 && y >= h - 4) { px(img, x, yy, (y & 1) ? G[3] : G[4]); px(img, x + 1, yy, G[2]); continue; }   // green ear forming
      const p = s === 3 ? Y : G;
      px(img, x, yy, y < 2 ? p[1] : p[2]);
      if (s >= 1 && y > 1 && y % 3 === (k & 1) && y < h - 4) { px(img, x - lean, yy, p[3]); px(img, x - lean * 2, yy + 1, p[1]); }   // a blade off the stem
    }
  }
}
// ---- tools: hand-placed geometry with a two-tone handle, ramped head and outline ----
// chunky polished tools: bevelled heads from shape fields (bright edge line, light, mid, dark inner edge),
// a two-tone wooden handle with a leather wrap; same geometry for every tier, tier colours from the ramp
const HANDLE = R('#5a3818', '#8a5a2c', '#b07c44', '#cc9a5e'), WRAP = R('#4a2c18', '#7a4a2a');
// ---- tools and armour (Leif 2026-11-28: "pixel art all the way ... swords and armour need a revamp"): classic
// silhouettes as 16x16 templates, auto-shaded from the material ramp (top-left edge lit, bottom-right edge dark, one
// specular pixel), a 2-px wrapped haft, brass fittings, and a dark outline from finish().
const TBRASS = R('#7a4a10', '#d8a030'), V_LEATHER = R('#3e2010', '#7a4424', '#a8663a');
const TOOL_HEADS = {
  pickaxe: ['................', '......########..', '.....##########.', '....####...#####', '....###.....####', '....##.......###', '.............###', '..............##', '..............##', '...............#'],
  axe: ['................', '........####....', '......#######...', '.....########...', '....#########...', '....#########...', '....######.###..', '.....####..###..', '......##........'],
  shovel: ['...........##...', '..........####..', '.........######.', '.........######.', '........######..', '........#####...', '.........###....'],
  hoe: ['................', '......#######...', '.....########...', '.....##..###....', '.....##.........', '.....#..........'],
  sword: ['..............#.', '.............##.', '............###.', '...........###..', '..........###...', '.........###....', '........###.....', '.......###......', '......###.......', '.....##.........'],
};
const TOOL_HAFT = { pickaxe: [1, 14, 10], axe: [1, 14, 8], shovel: [2, 13, 7], hoe: [1, 14, 9] };   // base x, base y, steps up-right
function shadeShape(img, rows, H, extra = {}) {   // '#' cells shaded from the ramp; letters from extra
  // 4-5 tones (Leif 2026-12-01: item icons must match the game's graphics): a bright rim on the lit (top / left)
  // edges, a light body toward the light, a mid body, a dark body toward the shadow and a deep rim on the lower-right
  // edges; plus a bevel line one pixel in from the lit rim and two specular pixels (a streak) at the lit corner
  const has = (x, y) => x >= 0 && y >= 0 && x < 16 && y < 16 && rows[y]?.[x] === '#';
  const run = (x, y, dx, dy) => { let n = 0; while (has(x + dx * (n + 1), y + dy * (n + 1)) && n < 4) n++; return n; };
  const rim = mix(H[3], H[4], 0.4), deep = mix(H[1], H[0], 0.5), lowBody = mix(H[2], H[1], 0.5);
  let glint = null;
  rows.forEach((row, y) => [...row].forEach((ch, x) => {
    if (ch === '#') {
      const l = run(x, y, -1, 0), u = run(x, y, 0, -1), r = run(x, y, 1, 0), d = run(x, y, 0, 1);
      const lit = l === 0 || u === 0, dark = r === 0 || d === 0;
      const score = Math.min(l, u) - Math.min(r, d);
      let c;
      if (lit && !dark) c = rim; else if (dark && !lit) c = deep; else if (lit && dark) c = H[2];
      else c = score > 0 ? H[3] : score === 0 ? H[2] : lowBody;
      px(img, x, y, c);
      if (!glint && l === 0 && u === 0) glint = [x, y];
    } else if (extra[ch]) px(img, x, y, extra[ch]);
  }));
  if (glint) { px(img, glint[0], glint[1], H[4]); if (has(glint[0] + 1, glint[1] + 1) && run(glint[0] + 1, glint[1] + 1, -1, 0) >= 1) px(img, glint[0] + 1, glint[1] + 1, mix(H[3], H[4], 0.7)); }
}
function tool(kind, headCol, ramp5) {
  const H = ramp5 || ramp(headCol, 5, 0.5, 1.35);
  return (img) => {
    clear(img);
    const haft = TOOL_HAFT[kind];
    if (haft) for (let k = 0; k <= haft[2]; k++) {   // the haft: lit left pixel, mid right pixel, cord-wrapped at the base
      const x = haft[0] + k, y = haft[1] - k, w = k < 3;
      px(img, x, y, w ? WRAP[1] : k % 4 === 2 ? HANDLE[3] : HANDLE[2]); px(img, x + 1, y, w ? WRAP[0] : HANDLE[1]);
    }
    if (kind === 'shovel') { px(img, 1, 14, HANDLE[1]); px(img, 0, 15, HANDLE[1]); px(img, 1, 15, HANDLE[0]); px(img, 2, 14, HANDLE[0]); }   // the T grip
    shadeShape(img, TOOL_HEADS[kind] || [], H);
    if (kind === 'sword') {
      for (const [x, y] of [[3, 8], [4, 9], [5, 10], [6, 11], [7, 12]]) { px(img, x, y, TBRASS[1]); px(img, x + 1, y, TBRASS[0]); }   // the cross guard
      px(img, 3, 7, TBRASS[1]); px(img, 8, 13, TBRASS[0]);
      px(img, 3, 11, WRAP[1]); px(img, 4, 11, WRAP[0]); px(img, 2, 12, WRAP[1]); px(img, 3, 12, WRAP[0]); px(img, 1, 13, WRAP[1]); px(img, 2, 13, WRAP[0]);   // the grip
      px(img, 0, 14, TBRASS[1]); px(img, 1, 14, TBRASS[1]); px(img, 0, 15, TBRASS[0]); px(img, 1, 15, TBRASS[0]);   // the pommel
    }
    finish(img, { edge: false });
  };
}
const ARMOR_SHAPES = [
  // helmet: a domed Norman helm with a nasal bar and a brow band
  ['................', '......####......', '....########....', '...##########...', '..############..', '..############..', '..############..', '..###..##..###..', '..###..##..###..', '..###..##..###..', '..##...##...##..'],
  // chestplate: a cuirass with pauldrons and a belt
  ['................', '.####......####.', '######....######', '################', '################', '####.######.####', '....########....', '....########....', '....########....', '....bbbbbbbb....', '....########....', '.....######.....'],
  // leggings: a belt and two greaves
  ['................', '................', '...bbbbbbbbbb...', '...bBBBBBBBBb...', '...##########...', '...####..####...', '...####..####...', '...####..####...', '...####..####...', '...####..####...', '...####..####...', '...####..####...', '...####..####...'],
  // boots: two strapped sabatons
  ['................', '................', '................', '................', '................', '................', '...###....###...', '...###....###...', '...bbb....bbb...', '..####...####...', '.#####..#####...', '.#####..#####...'],
];
function armor(slot, col, ramp5) {
  const rp = ramp5 || ramp(col, 5, 0.5, 1.3);
  return (img) => {
    clear(img);
    shadeShape(img, ARMOR_SHAPES[slot], rp, { b: V_LEATHER[1], B: V_LEATHER[0] });
    if (slot === 0) { px(img, 4, 6, rp[0]); px(img, 11, 6, rp[0]); px(img, 7, 2, rp[4]); }                  // brow rivets, a crest glint
    if (slot === 1) { px(img, 7, 9, TBRASS[1]); px(img, 8, 9, TBRASS[0]); px(img, 7, 4, rp[1]); px(img, 8, 4, rp[1]); px(img, 7, 7, rp[1]); px(img, 8, 7, rp[1]); }   // buckle, a centre seam
    if (slot === 2) { px(img, 7, 2, TBRASS[1]); px(img, 8, 3, TBRASS[0]); }                                   // the buckle
    if (slot === 3) { px(img, 5, 8, TBRASS[0]); px(img, 12, 8, TBRASS[0]); }                                  // strap buckles
    finish(img, { edge: false });
  };
}
function gem(col) {
  const rp = ramp(col, 5, 0.5, 1.35);
  return itemShape([
    '', '', '', '.....444333', '....44333222', '...4433322221', '...3333222211', '....33222211', '.....322211', '......3221', '.......21', '', '',
  ], { 1: rp[0], 2: rp[1], 3: rp[2], 4: rp[3], 5: rp[4] }, { edge: false });
}
function ingot(rp) {
  return itemShape([
    '', '', '', '', '', '', '.....55444444', '....5444444433', '...54444444332', '..2222222222221', '..2222222222211', '..1111111111111', '', '',
  ], { 1: rp[0], 2: rp[2], 3: rp[1], 4: rp[3], 5: rp[5] || rp[4] }, { edge: false });
}

['pickaxe', 'axe', 'shovel', 'sword', 'hoe'].forEach(k => [[200, 150, 90], [130, 130, 140], [230, 230, 240], [95, 242, 255]].forEach((c, ti) => { painters[`tool_${k}_${ti}`] = tool(k, [...c, 255]); }));
[0, 1, 2, 3].forEach(s => [[220, 220, 230], [95, 242, 255]].forEach((c, ai) => { painters[`armor_${s}_${ai}`] = armor(s, [...c, 255]); }));
['white', 'red', 'orange', 'yellow', 'lime', 'cyan', 'blue', 'purple', 'black'].forEach((n, k) => {
  const col = ['#ececf0', '#c8283a', '#f08a24', '#f8d838', '#74d044', '#22aab8', '#2e48c8', '#8a38c4', '#2a2a32'][k];
  const rp = n === 'black' ? R('#121216', '#1e1e26', '#2a2a34', '#3a3a46', '#4c4c5a') : n === 'white' ? R('#a8acbc', '#c8ccd8', '#e2e4ea', '#f2f2f4', '#ffffff') : ramp(col, 5, 0.6, 1.25);
  // felted wool: soft lit tufts with sparse diagonal stitch marks
  painters[n + '_wool'] = (i, r) => {
    const H = fbm(r, [[4, 4, 0.6], [8, 8, 0.4]]);
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      const st = (y & 1) && ((x + (y >> 1) * 2) & 3) === 0 ? -0.22 : 0;
      px(i, x, y, pick(rp, 0.38 + H[at(x, y)] * 0.3 + lightOf(H, x, y) * 1.1 + st));
    }
  };
});

// ---- v3 worldgen blocks and relics ----
const LUMEN = hex('#d8c99a'), LUMEN_M = hex('#8a7a58'), PALE = hex('#e6e0c0'), PALE_M = hex('#a8a080'), DUSK = hex('#3c3c48');

Object.assign(painters, {
  duskstone: (i, r) => {
    const rp = PAL.dusk;
    const H = fbm(r, [[2, 1, 0.3], [4, 2, 0.4], [8, 4, 0.3]]), oy = (r() * 4) | 0, ox = (r() * 16) | 0;
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) px(i, x, y, ((y + oy) & 3) === 0 && ((x + ox + (y >> 2) * 5) % 9) > 1 ? rp[0] : pick(rp, 0.15 + H[at(x, y)] * 0.7 + lightOf(H, x, y) * 2));
    flecks(i, r, R('#2a2a3a', '#55556a', '#76748a'), 3);
  },
  cobbled_duskstone: cobbleP(PAL.dusk, 9, 4),
  dusk_coal_ore: oreOn('duskstone', 'coal'), dusk_iron_ore: oreOn('duskstone', 'iron'), dusk_gold_ore: oreOn('duskstone', 'gold'),
  dusk_azurite_ore: oreOn('duskstone', hex('#3a6cff')), dusk_skycrystal_ore: oreOn('duskstone', hex('#5ff2ff')),
  red_sand: sandP('#c87440', { mineral: [[96, 54, 40, 255], [70, 44, 36, 255], [150, 118, 96, 255]] }),
  fired_clay: clayBand('#a46a48'), rust_clay: clayBand('#a84a2c'), cream_clay: clayBand('#dcc29a'), umber_clay: clayBand('#6a4a36'), rose_clay: clayBand('#c0766a'),
  mud: (i, r) => {
    const rp = R('#221a18', '#2e2420', '#3c302a', '#4a3e36', '#5e5046');
    const H = fbm(r, [[2, 2, 0.08], [4, 4, 0.3], [8, 8, 0.62]]);   // 2026-12-03: wet fine silt, a sheen on the odd ridge; no broad squiggles
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) px(i, x, y, pick(rp, 0.34 + (H[at(x, y)] - 0.5) * 0.5 + lightOf(H, x, y) * 1.1 + (r() - 0.5) * 0.2));
    for (let k = 0; k < 3; k++) { const x = (r() * 16) | 0, y = (r() * 16) | 0; pxw(i, x, y, rp[4]); pxw(i, x + 1, y, hex('#786a5c')); }
  },
  // moss (2026-11-30, Leif "moss should look better", report 142712; "it's too perfect", 142737): a carpet of rounded
  // cushions of different sizes, each domed toward the top-left light with yellow-green tips, deep dark gaps between them,
  // the odd brown dead patch and a few red-brown spore stalks; tones wander per cushion so no two tiles match.
  moss_block: (i, r) => {
    const rp = R('#14301a', '#1e4420', '#2c5e26', '#3e7a2e', '#56983a', '#78b84a', '#a0c860');
    const C2 = cells(r, 9 + ((r() * 6) | 0), 2.6), N = fbm(r, [[2, 2, 0.6], [4, 4, 0.4]]);
    const H = new Float32Array(256);
    for (let k = 0; k < 256; k++) { const e = C2.d2[k] - C2.d1[k], dome = Math.max(0, 1 - C2.d1[k] / (2.2 + C2.tone[C2.id[k]] * 1.6)); H[k] = e < 0.5 ? 0 : 0.25 + dome * 0.75; }
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      const k = at(x, y), g = r();
      let t = H[k] === 0 ? 0.04 : 0.14 + H[k] * 0.5 + lightOf(H, x, y) * 1.2 + (N[k] - 0.5) * 0.25 + (g < 0.1 ? -0.14 : g > 0.94 ? 0.14 : 0);
      px(i, x, y, pick(rp, t));
    }
    if (r() < 0.45) { const cx = (r() * 16) | 0, cy = (r() * 16) | 0; for (let k = 0; k < 7; k++) { const x = cx + ((r() * 4) | 0) - 1, y = cy + ((r() * 3) | 0) - 1; pxw(i, x, y, mix(get(i, x, y), [104, 84, 42], 0.55).map(Math.round)); } }   // a dead, browned patch
    for (let k = 0, m = (r() * 4) | 0; k < m; k++) { const x = (r() * 16) | 0, y = (r() * 16) | 0; pxw(i, x, y, hex('#8a3a22')); pxw(i, x, y + 1, hex('#4a2a14')); }   // spore stalks
  },
  mossy_stone_bricks: (i, r) => mossy(painters.stone_bricks)(i, r),
  cracked_stone_bricks: (i, r) => { painters.stone_bricks(i, r); crack(i, r, hex('#2a2c36'), PAL.stone[4], 3, 7); },
  amberwood_log: logSide(ramp('#87552a', 5, 0.8, 1.14)), amberwood_log_top: logTop(hex('#d0803a'), hex('#87552a')),
  amberwood_planks: planks(hex('#c8703a')), amberwood_leaves: leaves(hex('#c09030'), { dots: hex('#ffd060') }),
  duskwood_log: logSide(ramp('#3e2c1e', 5, 0.8, 1.14)), duskwood_log_top: logTop(hex('#5a4028'), hex('#3e2c1e')),
  duskwood_planks: planks(hex('#4e3520')), duskwood_leaves: leaves(null, { ramp: N_LEAF_DARK }),
  canopy_log: logSide(ramp('#5a4a2a', 5, 0.8, 1.14), hex('#3a6a20')), canopy_log_top: logTop(hex('#b08a50'), hex('#5a4a2a')),
  canopy_planks: planks(hex('#b07850')), canopy_leaves: leaves(null, { ramp: N_LEAF }),
  gloam_log: (i, r) => { logSide(ramp('#2a3a4a', 5, 0.8, 1.14))(i, r); for (let k = 0; k < 5; k++) { const x = (r() * 16) | 0, y = (r() * 16) | 0; pxw(i, x, y, hex('#8afff0')); pxw(i, x, y + 1, hex('#3ab8b0')); } },
  gloam_log_top: logTop(hex('#3a5a6a'), hex('#2a3a4a')),
  gloam_leaves: leaves(hex('#38a0b4'), { dots: hex('#c8fff4'), n: 7 }),
  elder_log: logSide(ramp('#5a4630', 5, 0.8, 1.14), hex('#3a6a2a')), elder_log_top: logTop(hex('#8a6a40'), hex('#5a4630')), elder_leaves: leaves(null, { ramp: N_LEAF_DARK }),
  veil_log: logSide(hex('#d8d0e8'), hex('#6a5a8a'), true), veil_log_top: logTop(hex('#c8b8e0'), hex('#d8d0e8')),
  veil_leaves: leaves(hex('#9a68d0'), { dots: hex('#f8d0ff'), n: 5 }),
  hanging_vines: smallPlant((i, r) => vineStrands(i, r, R('#33301a', '#254a1e', '#3a6a2a', '#5c8c3a'))),
  leaf_litter: (i, r) => {
    painters.dirt(i, r);
    const cols = [R('#7a3a14', '#a8682a', '#d09040'), R('#8a5a18', '#c89038', '#f0c060'), R('#4a5a1a', '#7a8a30', '#a8b450'), R('#6a2a10', '#9a4a20', '#c06a30')];
    for (let k = 0; k < 20; k++) { const c = cols[(r() * 4) | 0], x = (r() * 16) | 0, y = (r() * 16) | 0; pxw(i, x, y, c[2]); pxw(i, x + 1, y, c[1]); pxw(i, x, y + 1, c[1]); pxw(i, x + 1, y + 1, c[0]); }
  },
  leaf_litter_side: turfSide(R('#5a3010', '#8a5420', '#a8682a', '#c89038', '#e0b058'), 2),
  withered_shrub: smallPlant((i, r) => {
    const c = R('#4a3018', '#7a5a30', '#a8844e');
    for (let y = 8; y < 16; y++) px(i, 7, y, c[1]);
    for (let k = 0; k < 4; k++) { let x = 7, y = 9 + k; const dx = k % 2 ? 1 : -1; for (let s = 0; s < 4 + (k % 2) * 2; s++) { x += dx; y -= s % 2 ? 1 : 0; px(i, x, y, c[s === 0 ? 0 : 2 - (s & 1)]); } }
  }),
  wood_fern: smallPlant((i, r) => {
    const c = N_PLANT;
    for (const [x0, dx] of [[7, -1], [8, 1], [7, 0]]) { let x = x0; for (let y = 15; y > 3; y--) { px(i, x, y, c[1]); if (y % 2) { px(i, x - 1, y, c[3]); px(i, x + 1, y, c[2]); } if (y % 3 === 0) x += dx; } }
  }),
  bluebell: flowerP('#3f9a2a', '#4a62f0', FLOWER_KINDS.bluebell), meadow_daisy: flowerP('#3f9a2a', '#f4f4f0', FLOWER_KINDS.meadow_daisy),
  pond_lily: (i, r) => {
    clear(i); const rp = R('#14501e', '#1e6e26', '#2e8a2a', '#4aa83a', '#78c858');
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      const d = Math.hypot(x - 7.5, y - 7.5), notch = x > 7 && Math.abs(y - 7.5) < 1.2;
      if (d < 7.5 && !notch) px(i, x, y, d > 6.6 ? rp[0] : pick(rp, 0.5 + (Math.abs(Math.atan2(y - 7.5, x - 7.5) * 3) % 1 < 0.15 ? -0.25 : 0) - (x + y - 15) * 0.03));
    }
  },
  packed_ice: (i, r) => {
    // glacier ice (Leif: "the ice texture needs to fix the spike ice texture"): the old cell net with white borders read
    // as a chain-link lattice up a whole frost spire. Now: a dense cloudy body in soft sideways pressure bands, close
    // tones (calm from far off), and one or two short pale healed cracks
    const rp = R('#6f93cc', '#7ea2d8', '#8cb0e2', '#9bbeea', '#aecdf0');
    const H = fbm(r, [[2, 4, 0.6], [4, 8, 0.4]]);
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) px(i, x, y, pick(rp, 0.12 + H[at(x, y)] * 0.76 + lightOf(H, x, y) * 0.7));
    for (let k = 0; k < 2; k++) walk(r, (r() * 16) | 0, (r() * 16) | 0, 4 + ((r() * 4) | 0), (x, y) => pxw(i, x, y, hex('#c6dcf6')), k ? -1 : 1);
  },
  trodden_path: (i, r) => {
    const rp = R('#5a4228', '#74583a', '#8a6c48', '#a08260', '#b89a78');
    const H = fbm(r, [[4, 4, 0.5], [8, 8, 0.5]]);
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) px(i, x, y, pick(rp, 0.2 + H[at(x, y)] * 0.6 + lightOf(H, x, y) * 2));
    for (let k = 0; k < 4; k++) { const x = (r() * 16) | 0, y = (r() * 16) | 0; pxw(i, x, y, PAL.stone[4]); pxw(i, x + 1, y, PAL.stone[2]); pxw(i, x + 1, y + 1, PAL.stone[1]); }
  },
  trodden_path_side: turfSide(R('#5a4228', '#74583a', '#8a6c48', '#a08260', '#b89a78'), 2),
  old_lantern: (i, r) => {
    // medieval cage lantern (Leif 2026-11-28): iron cap with a hanging ring, four bars, a warm candle glow in the
    // cage, an iron foot. Sides show tile x 5..10 rows 8..15; top and bottom show x 5..10 rows 5..10 (an iron plate).
    clear(i);
    const M = R('#16141a', '#2e2a30', '#4a4448', '#6a6468', '#8c8688'), F = R('#c05a10', '#f09020', '#ffc040', '#ffe890', '#fffbe0');
    for (let y = 5; y < 8; y++) for (let x = 5; x < 11; x++) px(i, x, y, M[x === 5 || y === 5 ? 3 : x === 10 || y === 7 ? 0 : 1]);   // plate (top / bottom faces)
    px(i, 7, 7, M[2]); px(i, 8, 7, M[2]);                                            // ring stub
    px(i, 7, 8, M[3]); px(i, 8, 8, M[2]);                                            // ring
    for (let x = 5; x < 11; x++) { px(i, x, 9, M[x === 5 ? 4 : x === 10 ? 1 : 3]); px(i, x, 10, M[x === 5 ? 2 : 0]); }   // cap, its dark underside
    for (let y = 11; y < 14; y++) {
      px(i, 5, y, M[2]); px(i, 10, y, M[0]);                                          // corner bars
      px(i, 6, y, F[y === 12 ? 2 : 1]); px(i, 7, y, F[y === 12 ? 4 : 3]); px(i, 8, y, F[y === 12 ? 3 : 2]); px(i, 9, y, F[y === 12 ? 1 : 0]);   // the glow, brightest at the heart
    }
    px(i, 7, 11, M[1]); px(i, 8, 13, M[1]);                                          // the middle bar, seen through the glow
    for (let x = 5; x < 11; x++) { px(i, x, 14, M[x === 5 ? 3 : x === 10 ? 0 : 1]); px(i, x, 15, M[x === 5 || x === 10 ? 0 : x === 6 ? 3 : 2]); }   // band and foot
  },
  dusk_bell: (i, r) => {
    clear(i); const rp = R('#3a3020', '#5a4a30', '#7a6a4a', '#a8946a', '#d8c89a');
    for (let y = 2; y < 14; y++) { const w = 2 + ((y - 2) * 0.42) | 0; for (let x = 8 - w; x < 8 + w; x++) px(i, x, y, pick(rp, 0.8 - (x - (8 - w)) / (2 * w) * 0.75 + (y === 11 ? -0.3 : 0))); }
    for (let x = 2; x < 14; x++) px(i, x, 14, rp[0]);
    px(i, 7, 1, rp[1]); px(i, 8, 1, rp[1]); px(i, 6, 4, rp[4]);
  },
  reading_stand: (i, r) => {
    planks(WOOD.oak, { nails: false })(i, r);
    for (let y = 0; y < 16; y++) { px(i, 4, y, WOOD.oak[0]); px(i, 5, y, WOOD.oak[4]); px(i, 11, y, WOOD.oak[0]); px(i, 12, y, WOOD.oak[4]); }
  },
  reading_stand_top: (i, r) => {
    planks(WOOD.oak, { nails: false })(i, r);
    const P = R('#b8a888', '#e0d4b8', '#f4ecd8');
    for (let y = 3; y < 13; y++) for (let x = 2; x < 14; x++) px(i, x, y, x === 7 ? hex('#4a2418') : x === 8 ? hex('#6a3a2a') : y === 3 || y === 12 ? P[0] : P[x < 7 ? 2 : 1]);
    for (let y = 5; y < 12; y += 2) for (let x = 3; x < 13; x++) if (x !== 7 && x !== 8 && x !== 2 && (x * 5 + y * 3) % 7 > 1) px(i, x, y, hex('#7a6a5a'));
  },
  vault_seal: (i, r) => {
    // a heavy slab with a carved seal: ring groove, inner runes, worn gold-and-violet inlay
    const rp = R('#16141e', '#221e2a', '#2e2a38', '#3c3848', '#4e4a5a');
    ashlar(i, r, rp);
    const Inl = [hex('#a88a4a'), hex('#6a5a9a')];
    for (let a = 0; a < 36; a++) { const x = Math.round(7.5 + Math.cos(a / 36 * 6.283) * 5), y = Math.round(7.5 + Math.sin(a / 36 * 6.283) * 5); px(i, x, y, a % 3 === 0 ? Inl[(a / 3) & 1] : hex('#0c0a12')); if (a % 2) px(i, x + 1, y + 1, rp[4]); }
    carveRune(i, 6, 5, 5, hex('#0c0a12'), rp[4], Inl[0]);
    crack(i, r, rp[0], rp[3], 1, 5);
  },
  lumen_bricks: bricks(LUMEN, LUMEN_M), cracked_lumen_bricks: (i, r) => { bricks(LUMEN, LUMEN_M)(i, r); crack(i, r, shade(LUMEN_M, 0.6), shade(LUMEN, 1.12), 3, 7); },
  mossy_lumen_bricks: (i, r) => mossy(bricks(LUMEN, LUMEN_M))(i, r),
  lumen_pillar: pillar(LUMEN, LUMEN_M), lumen_pillar_top: pillarTop(LUMEN, LUMEN_M),
  cracked_ember_bricks: (i, r) => {
    painters.ember_bricks(i, r);
    for (let k = 0; k < 3; k++) walk(r, (r() * 16) | 0, (r() * 16) | 0, 6, (x, y, s) => pxw(i, x, y, hex(s % 3 === 0 ? '#ffc040' : '#ff6a20')), r() < 0.5 ? 1 : -1);
  },
  ember_lantern: (i, r) => {
    const F = R('#c03a10', '#ff7a20', '#ffb040', '#ffe090'), M = R('#200a0e', '#3a1418', '#5a2228');
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      const e = x < 2 || x > 13 || y < 2 || y > 13;
      px(i, x, y, e ? M[x === 0 || y === 0 ? 2 : x === 15 || y === 15 ? 0 : 1] : (x === 7 || x === 8 || y === 7 || y === 8) ? M[1] : pick(F, 1 - Math.hypot(x - 7.5, y - 7.5) / 8));
    }
  },
  pale_bricks: bricks(PALE, PALE_M), cracked_pale_bricks: (i, r) => { bricks(PALE, PALE_M)(i, r); crack(i, r, shade(PALE_M, 0.6), shade(PALE, 1.1), 3, 7); },
  pale_pillar: pillar(PALE, PALE_M), pale_pillar_top: pillarTop(PALE, PALE_M),
  thatch: (i, r) => {
    const rp = R('#6a4a1a', '#9a7428', '#c8a04a', '#e0c068', '#f4dc90');
    const N = vnoise(r, 16, 2);
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { const yy = y & 3; px(i, x, y, yy === 3 ? rp[0] : pick(rp, 0.25 + N[at(x, y)] * 0.55 + (yy === 0 ? 0.2 : 0) + ((x * 3 + (y >> 2) * 5) % 4 === 0 ? -0.2 : 0))); }
  },
  mud_bricks: bricks(hex('#9a6a4a'), hex('#c8a88a'), 8, 4),
  carved_sandstone: (i, r) => {
    painters.sandstone_top(i, r);
    const rp = R('#8a6a3a', '#a88850', '#f6e2b0');
    for (let y = 3; y < 13; y++) for (let x = 3; x < 13; x++) {
      const ring = x === 3 || x === 12 || y === 3 || y === 12, eye = (x === 7 || x === 8) && (y === 7 || y === 8), inner = (x === 5 || x === 10) && y > 4 && y < 11 || (y === 5 || y === 10) && x > 4 && x < 11;
      if (ring || eye || inner) px(i, x, y, rp[0]); if ((ring || inner) && (x === 12 || y === 12 || x === 10 || y === 10)) px(i, x, y, rp[2]);
    }
    px(i, 7, 7, hex('#3aa8c0'));
  },
  straw_bale: (i, r) => {
    const rp = R('#8a6418', '#b8902a', '#d8b448', '#ecd070', '#f8e8a0');
    const N = vnoise(r, 16, 2);
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) px(i, x, y, pick(rp, 0.2 + N[at(x, y)] * 0.7));
    const B = R('#4a2a10', '#8a5a2a', '#b07a40');
    for (let x = 0; x < 16; x++) { px(i, x, 3, B[2]); px(i, x, 4, B[1]); px(i, x, 5, B[0]); px(i, x, 10, B[2]); px(i, x, 11, B[1]); px(i, x, 12, B[0]); }
  },
  straw_bale_top: (i, r) => {
    const rp = R('#8a6418', '#b8902a', '#d8b448', '#ecd070', '#f8e8a0');
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { const d = Math.hypot(x - 7.5, y - 7.5), a = Math.atan2(y - 7.5, x - 7.5); px(i, x, y, pick(rp, 0.45 + Math.sin(d * 1.6 + a * 2) * 0.25 + (x + y < 15 ? 0.1 : -0.1))); }
  },
  dusk_tiles: (i, r) => {
    // flagstones of uneven sizes, chiselled joints, a faint silver inlay knot on one slab
    const rp = PAL.dusk, H = fbm(r, [[4, 4, 0.6], [8, 8, 0.4]]);
    const rows = [[0, 6, [0, 9]], [6, 5, [4, 12]], [11, 5, [2, 8]]];
    for (const [y0, h, cuts] of rows) for (let y = y0; y < y0 + h; y++) for (let x = 0; x < 16; x++) {
      const joint = y === y0 + h - 1 || cuts.includes(x), lip = y === y0 || cuts.includes(x - 1);
      const tone = ((cuts.filter(c => c <= x).length + y0) % 3) * 0.08;
      px(i, x, y, joint ? rp[0] : pick(rp, 0.35 + tone + H[at(x, y)] * 0.3 + (lip ? 0.25 : 0) + ((x * 5 + y * 3) % 13 === 0 ? -0.15 : 0)));
    }
    const In = hex('#8a84a0');
    for (const [x, y] of [[5, 2], [6, 3], [7, 2], [6, 1], [6, 2]]) px(i, x, y, (x + y) % 2 ? In : shade(In, 0.75));
    crack(i, r, rp[0], rp[3], 1, 4);
  },
  cap_block: (i, r) => {
    const rp = R('#6a1414', '#9a2020', '#c83030', '#e04a40', '#f07a60'), S = R('#c8beb0', '#ece6da', '#ffffff');
    const H = fbm(r, [[2, 2, 0.5], [4, 4, 0.5]]);
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) px(i, x, y, pick(rp, 0.2 + H[at(x, y)] * 0.6 + lightOf(H, x, y) * 2));
    for (const [x, y] of [[2, 2], [10, 4], [5, 10], [13, 12], [8, 15]]) { pxw(i, x, y, S[2]); pxw(i, x + 1, y, S[1]); pxw(i, x, y + 1, S[1]); pxw(i, x + 1, y + 1, S[0]); }
  },
  cap_stem: (i, r) => {
    const rp = R('#a89a80', '#c8bca4', '#e0d6c0', '#f0ead8');
    const N = vnoise(r, 8, 2);
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) px(i, x, y, pick(rp, 0.3 + N[at(x, y)] * 0.6));
  },
  spore_turf: turfTop(R('#4a3450', '#6a4e72', '#8a6a8a', '#a888a8', '#c8a8cc', '#e4c8ea')),
  spore_turf_side: turfSide(R('#4a3450', '#6a4e72', '#8a6a8a', '#a888a8', '#c8a8cc')),
  glowmoss_block: (i, r) => {
    painters.moss_block(i, r);
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { const c = get(i, x, y); px(i, x, y, [c[0] * 0.5, c[1] * 0.85, c[2] * 1.2 + 30, 255].map(clamp)); }
    for (let k = 0; k < 8; k++) { const x = (r() * 16) | 0, y = (r() * 16) | 0; pxw(i, x, y, [190, 255, 236, 255]); pxw(i, x + 1, y, [90, 220, 200, 255]); }
  },
  violet_turf: turfTop(R('#3a2458', '#5a3a7e', '#7a50a0', '#9a6ac0', '#c090e0', '#e0c0f4')),
  violet_turf_side: turfSide(R('#3a2458', '#5a3a7e', '#7a50a0', '#9a6ac0', '#c090e0')),
  deep_moss: turfTop(R('#10281a', '#1a3a20', '#24502a', '#306a30', '#448a3a', '#64aa4a')),
  deep_moss_side: turfSide(R('#10281a', '#1a3a20', '#24502a', '#306a30', '#448a3a'), 4),
  glowcap: plant(hex('#4a8a8a'), hex('#4ae0d0'), 'mushroom'),
  item_keeper_token: itemShape(['', '', '.....######', '....#llllll#', '...#ll#hh#ll#', '...#l#hHHh#l#', '...#l#hHhh#l#', '...#ll#hh#ll#', '....#llllll#', '.....######'], { '#': hex('#7a6a3a'), l: hex('#c8b070'), h: hex('#3ad0e0'), H: hex('#c0fcff') }),
  item_old_coin: itemShape(['', '', '', '', '.....#####', '....#lllll#', '...#ll###ll#', '...#l#hhh#l#', '...#ll###ll#', '....#lllll#', '.....#####'], { '#': hex('#8a6a2a'), l: hex('#d8b858'), h: hex('#f8e8a0') }),
  item_lens_shard: itemShape(['', '', '........##', '.......#hl#', '......#llh#', '.....#llll#', '....#llll#', '...#lll#', '..#ll#', '..##'], { '#': hex('#b8a060'), l: [150, 220, 250, 255], h: [255, 255, 255, 255] }),
  item_ember_sigil: itemShape(['', '', '......##', '.....#ll#', '....#lhhl#', '...#lhHHhl#', '...#lhHhhl#', '....#lhhl#', '.....#ll#', '......##'], { '#': hex('#4a1820'), l: hex('#c84a20'), h: hex('#ffa030'), H: hex('#fff0a0') }),
  item_faded_letter: itemShape(['', '', '..##########', '..#llllllll#', '..#l##.#l#l#', '..#llllllll#', '..#l#.##l.l#', '..#llllllll#', '..#lll.rr.l#', '..##########'], { '#': hex('#a89878'), l: hex('#ece2c8'), r: hex('#a02828') }),
  item_tarnished_key: itemShape(['', '', '', '..###', '.#lhl#', '.#l.l##########', '.#lll#.#.#..##', '..###..#.#', '', ''], { '#': hex('#6a5a3a'), l: hex('#a8946a'), h: hex('#e0cc98') }),
});

// ---- v3 structure blocks ----
const TIDE = hex('#4aa89a'), ASH = hex('#2e2a30');
const TIDES = R('#123a44', '#1e5a62', '#2e7a7e', '#4aa89a', '#74c8b4', '#a8e8d0');
Object.assign(painters, {
  spawner_cage: (i, r) => {
    // wrought iron cage, rust-flecked, a dim ember smouldering inside
    const M = R('#14120f', '#2e2a26', '#4c4640', '#6e665c'), rust = hex('#7a4424');
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      const bx = x === 0 || x === 15 || x === 5 || x === 10, by = y === 0 || y === 15 || y === 7;
      px(i, x, y, bx || by ? ((x * 7 + y * 11) % 13 === 0 ? rust : M[bx && by ? 3 : bx ? (y % 4 === 0 ? 3 : 2) : 1]) : [30, 16, 10, 90]);
    }
    for (const [x, y, c] of [[7, 10, '#ff8a30'], [8, 10, '#c04a14'], [7, 11, '#c04a14'], [8, 11, '#6a2a10'], [7, 9, '#ffc070']]) px(i, x, y, hex(c));
  },
  mine_track: (i, r) => {
    // timber trackway: split-log sleepers under two oak runner beams pegged with iron
    clear(i); const W = R('#2e1c10', '#4a2e18', '#6a4426', '#8a5c34', '#a8784a'), B = R('#24160c', '#3a2414', '#563820', '#704a2c');
    for (const y of [1, 5, 9, 13]) { const off = (y * 3) % 3; for (let x = 1 + (off & 1); x < 15 - (off & 1); x++) { px(i, x, y, W[(x * 7 + y) % 5 === 0 ? 2 : 4]); px(i, x, y + 1, W[(x + y) % 4 === 0 ? 1 : 3]); px(i, x, y + 2, W[0]); } }
    for (let y = 0; y < 16; y++) for (const x of [3, 11]) { px(i, x, y, B[3]); px(i, x + 1, y, B[(y & 3) === 0 ? 1 : 2]); px(i, x + 2, y, B[0]); }
    for (const y of [2, 6, 10, 14]) { px(i, 4, y, hex('#8a8690')); px(i, 12, y, hex('#8a8690')); }
  },
  silk_web: (i) => {
    clear(i); const c = [236, 236, 244, 220], d = [190, 190, 206, 200];
    for (let k = 0; k < 16; k++) { px(i, k, k, c); px(i, 15 - k, k, c); px(i, 7, k, d); px(i, k, 8, d); }
    for (const rr of [3, 6]) for (let a = 0; a < 28; a++) px(i, Math.round(7.5 + Math.cos(a / 28 * 6.283) * rr), Math.round(7.5 + Math.sin(a / 28 * 6.283) * rr), c);
  },
  tidestone: (i, r) => {
    const H = fbm(r, [[2, 2, 0.4], [4, 4, 0.6]]);
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      const w = Math.sin((x + y * 2) * Math.PI / 8 + H[at(x, y)] * 5);
      px(i, x, y, w > 0.75 ? TIDES[5] : w > 0.3 ? TIDES[4] : pick(TIDES, 0.2 + H[at(x, y)] * 0.45 + lightOf(H, x, y) * 2));
    }
  },
  tidestone_bricks: bricks(TIDES.slice(1), R('#0c262c', '#123a44', '#1a4c54'), 8, 8),
  dark_tidestone: (i, r) => {
    // sea-worn dark stone, pitted, with a few pale barnacles
    rock(R('#101c1e', '#182828', '#203434', '#2a4242', '#365252'), { cellW: 0.2, c: 0.7, k: 1.0 })(i, r);
    for (let k = 0; k < 4; k++) { const x = (r() * 16) | 0, y = (r() * 16) | 0; pxw(i, x, y, hex('#c8c4b4')); pxw(i, x + 1, y, hex('#8a887c')); pxw(i, x, y + 1, hex('#5e5e56')); }
  },
  tide_lantern: (i, r) => {
    // sea glass panes (muted, uneven) held in a hammered iron cage
    const I = R('#16181c', '#2c2c32', '#4a4848', '#6e6a66'), panes = [R('#4a7a70', '#6a9e90', '#8cc0aa', '#c4e4d2'), R('#567a62', '#78a07e', '#9cc4a0', '#d0e8cc'), R('#3e6e72', '#5e9498', '#84b8b8', '#c0e0dc')];
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      const bar = x < 2 || x > 13 || y < 2 || y > 13 || x === 7 + (y > 9 ? 1 : 0) || y === 8;
      if (bar) { px(i, x, y, I[x === 0 || y === 0 ? 3 : x === 15 || y === 15 ? 0 : (x * 7 + y * 3) % 6 === 0 ? 1 : 2]); continue; }
      const q = (x > 7 ? 1 : 0) + (y > 8 ? 1 : 0), P = panes[q % 3], g = 1 - Math.hypot(x - 7.5, y - 8) / 9;
      px(i, x, y, pick(P, g * 0.8 + ((x * 5 + y * 3) % 7 === 0 ? 0.2 : 0)));
    }
    for (const [x, y] of [[1, 1], [14, 1], [1, 14], [14, 14], [7, 1], [7, 14], [1, 8], [14, 8]]) px(i, x, y, I[3]);
    for (let k = 0; k < 3; k++) { const x = 3 + ((r() * 10) | 0), y = 3 + ((r() * 10) | 0); if (get(i, x, y)[1] > 90) px(i, x, y, hex('#eef8f0')); }
  },
  ashen_bricks: bricks(R('#16141a', '#221e26', '#2e2a30', '#3e3a40', '#524c52'), R('#08070a', '#100e12', '#18161a'), 8, 4),
  cracked_ashen_bricks: (i, r) => { painters.ashen_bricks(i, r); crack(i, r, hex('#050406'), hex('#4a444a'), 3, 7); },
  gilded_ashen_bricks: (i, r) => {
    painters.ashen_bricks(i, r);
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { if ((y & 3) === 0 && get(i, x, y)[0] > 25) { px(i, x, y, GOLD[(x & 1) ? 3 : 4]); } }
    for (let k = 0; k < 4; k++) { const x = (r() * 16) | 0, y = 1 + (((r() * 4) | 0) * 4); pxw(i, x, y, GOLD[2]); }
  },
  hush_vein: (i, r) => {
    // dark slate shot through with soft verdigris veins that branch and fade
    rock(R('#16191c', '#20252a', '#2c3236', '#383f42', '#464e50'), { cellW: 0.12, c: 0.6, k: 0.9 })(i, r);
    const V = R('#203a36', '#335e54', '#4e8676', '#78ae98');
    for (let k = 0; k < 3; k++) {
      let x = (r() * 16) | 0, y = (r() * 16) | 0; const dir = r() < 0.5 ? 1 : -1;
      for (let s = 0; s < 11; s++) {
        const core = s > 2 && s < 8;
        pxw(i, x, y, V[core ? 2 : 1]); if (core && s % 3 === 1) pxw(i, x, y - 1, V[3]); pxw(i, x + 1, y + 1, V[0]);
        if (r() < 0.6) x += dir; else y += r() < 0.75 ? 1 : -1;
        if (s === 5 && r() < 0.6) { let bx = x, by = y; for (let t = 0; t < 3; t++) { by++; bx -= dir; pxw(i, bx, by, V[1]); } }
      }
    }
  },
  hush_bloom: (i, r) => {
    clear(i); const G = R('#0e6a80', '#20b0c8', '#5af0ff', '#d0ffff');
    for (let y = 8; y < 16; y++) px(i, 7, y, hex('#1a3a4a'));
    px(i, 6, 12, hex('#2a5a6a')); px(i, 8, 11, hex('#2a5a6a'));
    for (let y = 2; y < 9; y++) for (let x = 3; x < 13; x++) { const d = (x - 7.5) ** 2 / 20 + (y - 5.5) ** 2 / 9; if (d < 1) px(i, x, y, pick(G, 1 - d * 0.7 - (x + y - 13) * 0.04)); }
    finish(i, { edge: false });
  },
  duskstone_bricks: bricks(PAL.dusk, R('#121218', '#1a1a22', '#22222c'), 8, 8),
  polished_duskstone: (i, r) => ashlar(i, r, PAL.dusk),
  painted_tile: (i, r) => {
    const T = R('#5a2a14', '#8a4424', '#b86a40', '#d8925e', '#ecc08a'), I = hex('#2a1a3a'), Bl = hex('#2a6aa0');
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      const d = Math.abs(x - 7.5) + Math.abs(y - 7.5), k = d | 0;
      px(i, x, y, k % 4 === 0 ? I : d < 2 ? T[4] : k % 4 === 2 ? (k === 6 ? Bl : T[3]) : T[2]);
    }
    framed(i, [T[0], T[3]]);
  },
  painted_urn: (i, r) => {
    clear(i); const T = R('#5a2a14', '#8a4424', '#b86a40', '#d8925e', '#ecc08a'), I = hex('#2a1a3a');
    for (let y = 2; y < 16; y++) { const w = y < 4 ? 3 : y < 13 ? 5 - Math.abs(y - 8) * 0.3 : 3; const x0 = Math.round(8 - w), x1 = Math.round(8 + w); for (let x = x0; x < x1; x++) px(i, x, y, (y === 7 || y === 10) ? I : y === 2 ? T[4] : pick(T, 0.85 - (x - x0) / (x1 - x0) * 0.75)); }
    for (let x = 5; x < 11; x += 2) px(i, x, 8, T[4]);
  },
  rift_frame_side: (i, r) => {
    // the portal frame (Leif 2026-11-28: "must look a lot better"): pale sea-green ancient stone, a raised lit cornice,
    // a carved groove, three glowing runes in a sunken band, a dark plinth
    const rp = R('#24352c', '#3a5244', '#51705c', '#6c8e74', '#8aaa8e');
    rock(rp, { cellW: 0.1, c: 0.5, k: 0.8 })(i, r);
    for (let x = 0; x < 16; x++) { px(i, x, 0, rp[4]); px(i, x, 1, rp[3]); px(i, x, 2, rp[1]); px(i, x, 3, rp[0]); px(i, x, 4, rp[3]); px(i, x, 13, rp[0]); px(i, x, 14, rp[1]); px(i, x, 15, rp[0]); }
    for (let y = 5; y < 13; y++) for (let x = 0; x < 16; x++) if (x % 5 === 0) px(i, x, y, y === 5 ? rp[4] : rp[0]);   // pilasters between the rune panels
    for (let k = 0; k < 3; k++) carveRune(i, 1 + k * 5, 6, (k * 2 + 1), hex('#0c1612'), rp[4], hex('#7ae0b0'));
  },
  rift_frame_top: (i, r) => {
    const rp = R('#24352c', '#3a5244', '#51705c', '#6c8e74', '#8aaa8e');
    rock(rp, { cellW: 0.1, c: 0.5, k: 0.8 })(i, r);
    // a raised ring (lit above-left, dark below-right) around a deep socket with four claws waiting for the eye
    for (let y = 2; y < 14; y++) for (let x = 2; x < 14; x++) {
      const d = Math.max(Math.abs(x - 7.5), Math.abs(y - 7.5));
      if (d > 5.5) px(i, x, y, (x === 2 || y === 2) ? rp[4] : (x === 13 || y === 13) ? rp[0] : rp[3]);
      else if (d > 4.5) px(i, x, y, (x === 3 || y === 3) ? rp[0] : rp[1]);
      else px(i, x, y, hex((x + y) & 1 ? '#0a120e' : '#0e1a14'));
    }
    for (const [x, y] of [[5, 5], [10, 5], [5, 10], [10, 10]]) { px(i, x, y, rp[2]); px(i, x + (x < 8 ? 1 : -1), y, rp[1]); px(i, x, y + (y < 8 ? 1 : -1), rp[1]); }   // claws
    for (const [x, y, k] of [[6, 0, 0], [0, 6, 2], [13, 6, 4]]) carveRune(i, x, y, k, hex('#0c1612'), rp[4], null);
  },
  rift_frame_eyed_top: (i, r) => {
    painters.rift_frame_top(i, r);
    // the eye set in the socket: a green iris with a bright rim, a black slit pupil, one specular glint
    const G = R('#0e3a2c', '#1e7a56', '#3ec080', '#9cf0c0', '#e8fff0');
    for (let y = 4; y < 12; y++) for (let x = 4; x < 12; x++) {
      const dx = x - 7.5, dy = y - 7.5, d = Math.hypot(dx * 0.9, dy * 1.15);
      if (d > 3.6) continue;
      px(i, x, y, d > 3.0 ? G[0] : d > 2.4 ? G[1] : Math.abs(dx) < 0.8 && Math.abs(dy) < 2.6 ? hex('#040a08') : pick(G, 0.78 - d * 0.1 - (dx + dy) * 0.05));
    }
    px(i, 6, 5, G[4]); px(i, 9, 9, G[3]);
  },
  canvas: (i, r) => {
    const rp = R('#a89878', '#c4b494', '#d8ccb0', '#e8dec6');
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) px(i, x, y, (y & 3) === 0 ? rp[1] : (x & 3) === 0 ? rp[2] : pick(rp, 0.6 + ((x + y) & 1) * 0.2));
  },
  stone_lever: (i, r) => {
    clear(i);
    for (let y = 0; y < 12; y++) { const x = 7 + (y < 4 ? 1 : 0); px(i, x, y, hex('#9a6a38')); px(i, x + 1, y, hex('#5a3a1c')); }
    px(i, 8, 0, hex('#c89058'));
    for (let y = 11; y < 16; y++) for (let x = 4; x < 12; x++) px(i, x, y, PAL.stone[y === 11 || x === 4 ? 5 : y === 15 || x === 11 ? 1 : 3]);
  },
  item_potsherd: itemShape(['', '', '', '....#####', '...#lllll#', '..#ll#l#ll#', '..#l#l#l#l#', '..#ll###ll#', '...#lllll#', '....#####'], { '#': hex('#6a3a20'), l: hex('#c87a48') }),
  item_tide_scale: gem(hex('#4ad8c0')),
  item_drift_wings: itemShape(['', '.##........##.', '#ll#......#ll#', '#lll#....#lll#', '#llll#..#llll#', '.#llll##llll#.', '..#lll##lll#', '...#ll##ll#', '....#l##l#', '.....####'], { '#': hex('#6a4a8a'), l: hex('#d8c0f0') }),
  item_hush_echo: blob(hex('#20a8c0'), [10, 30, 40, 255]),
});

// ---- v4 deep strata and sky isles ----
const DEEP = hex('#2a2630');
Object.assign(painters, {
  gloomrock: strata(hex('#3a3846'), hex('#6a5a8a')), umbral_stone: strata(hex('#2c2434'), hex('#8a4aa0'), 0.18),
  abyssal_basalt: (i, r) => {
    const rp = R('#0e1014', '#181a22', '#20242c', '#2c3240', '#3c4454');
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { const c = x & 3; px(i, x, y, c === 0 ? rp[0] : c === 1 ? rp[4] : rp[c === 2 ? 3 : 2]); }
    for (let x = 0; x < 16; x += 4) { const y = (x * 5 + 3) & 15; for (let s = 0; s < 4; s++) px(i, x + s, y, rp[0]); }
  },
  abyssal_basalt_top: (i, r) => {
    const rp = R('#0e1014', '#181a22', '#20242c', '#2c3240', '#3c4454');
    const C2 = cells(r, 7, 4.5);
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { const k = at(x, y), e = C2.d2[k] - C2.d1[k]; px(i, x, y, e < 0.8 ? rp[0] : pick(rp, 0.3 + C2.tone[C2.id[k]] * 0.4 + (e < 1.6 ? 0.2 : 0))); }
  },
  primeval_stone: (i, r) => { strata(hex('#4a3a2e'), hex('#c0803a'), 0.16)(i, r); oreClusters(i, r, R('#7a4a1a', '#d8a050', '#f8d890', '#fffbe0'), 2, 3, false); },
  ancient_bone_block: (i, r) => {
    const rp = R('#9a9078', '#c0b498', '#dcd2b8', '#ece4cc', '#f8f4e4');
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) px(i, x, y, pick(rp, x === 0 ? 0.95 : x === 15 ? 0.05 : x === 1 ? 0.7 : x === 14 ? 0.25 : 0.55 + ((y * 3 + x) % 9 === 0 ? -0.2 : 0)));
  },
  ancient_bone_top: (i, r) => {
    const rp = R('#7a705a', '#9a9078', '#c0b498', '#dcd2b8', '#ece4cc');
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { const d = Math.hypot(x - 7.5, y - 7.5); px(i, x, y, d < 2.5 ? rp[0] : d < 3.5 ? rp[1] : pick(rp, 0.6 + (Math.max(Math.abs(x - 7.5), Math.abs(y - 7.5)) > 6.5 ? -0.2 : 0) + (x + y < 15 ? 0.1 : 0))); }
  },
  cave_crystal: (i, r) => {
    const rp = R('#3a68c0', '#5a90e8', '#80b8ff', '#b0dcff', '#e8f8ff').map(c => alpha(c, 215));
    crystalBlock(rp)(i, r);
  },
  crystal_cluster: (i, r) => {
    clear(i); const rp = R('#4a78c8', '#70a4f0', '#a8d4ff', '#e0f4ff');
    for (const [cx, h] of [[4, 9], [8, 14], [12, 7]]) for (let y = 15; y > 15 - h; y--) {
      const w = Math.max(0, Math.round((y - (15 - h)) / h * 2));
      for (let x = cx - w; x <= cx + w; x++) px(i, x, y, rp[x < cx ? 2 : x === cx ? 3 : 1]);
      if (y === 16 - h) px(i, cx, y, rp[3]);
    }
  },
  fungal_turf: turfTop(R('#24142e', '#36203e', '#4a2a5a', '#663a78', '#8a50a0', '#b070d0')),
  fungal_turf_side: turfSide(R('#24142e', '#36203e', '#4a2a5a', '#663a78', '#8a50a0'), 2, 'gloomrock'),
  giant_fungus_stem: (i, r) => {
    const rp = R('#8a7a98', '#a898b4', '#c4b4d0', '#d8c8e0', '#ece0f0');
    const N = vnoise(r, 8, 2);
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) px(i, x, y, x % 5 === 0 ? rp[0] : pick(rp, 0.3 + N[at(x, y)] * 0.6 + (x % 5 === 1 ? 0.2 : 0)));
  },
  giant_fungus_cap: (i, r) => {
    const rp = R('#36184e', '#4e2470', '#6a3290', '#8a44b0', '#a868c8'), G = R('#30a088', '#70f0d0', '#d0fff4');
    const H = fbm(r, [[2, 2, 0.5], [4, 4, 0.5]]);
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) px(i, x, y, pick(rp, 0.2 + H[at(x, y)] * 0.6 + lightOf(H, x, y) * 2));
    for (let k = 0; k < 7; k++) { const x = (r() * 16) | 0, y = (r() * 16) | 0; pxw(i, x, y, G[2]); pxw(i, x + 1, y, G[1]); pxw(i, x, y + 1, G[0]); }
  },
  glow_fungus: plant(hex('#5a3a6a'), hex('#50e0c0'), 'mushroom'),
  deep_coal_ore: oreOn('gloomrock', 'coal'), deep_iron_ore: oreOn('gloomrock', 'iron'), deep_gold_ore: oreOn('gloomrock', 'gold'),
  deep_azurite_ore: oreOn('gloomrock', hex('#3a7aff')), deep_skycrystal_ore: oreOn('gloomrock', hex('#7ff8ff')),
  heartstone_ore: (i, r) => { painters.umbral_stone(i, r); oreClusters(i, r, R('#8a1a30', '#e03a58', '#ff8aa0', '#fff0f4'), 4, 5); },
  cloudstone: (i, r) => {
    const rp = R('#a8b4cc', '#c4cee0', '#dce2ee', '#eef2f8', '#ffffff');
    const C2 = cells(r, 6, 5);
    const H = new Float32Array(256);
    for (let k = 0; k < 256; k++) H[k] = Math.min(1, (C2.d2[k] - C2.d1[k]) / 4) * 0.7 + C2.tone[C2.id[k]] * 0.2;
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) px(i, x, y, pick(rp, 0.25 + H[at(x, y)] * 0.7 + lightOf(H, x, y) * 1.5));
  },
  item_heartstone: (i, r) => {
    clear(i); const rp = R('#8a1a30', '#c82a48', '#ff4a6a', '#ff9ab0', '#ffe8ee');
    for (let y = 2; y < 14; y++) for (let x = 2; x < 14; x++) { const d = Math.abs(x - 7.5) + Math.abs(y - 7.5) * 1.2; if (d < 6.5) px(i, x, y, pick(rp, 0.95 - d / 7 - (x + y - 15) * 0.04 + (x < 8 && y < 8 ? 0.1 : 0))); }
    px(i, 6, 5, rp[4]);
    finish(i, { edge: false });
  },
});
void DEEP; void DUSK; void TIDE; void ASH; void mix;


// ---- shared calm pass (Leif: low contrast, soft clusters, rare accents), same as flora ----
// Art direction 2026-11-29 (Leif: "the tree textures are horrible ... depressing"): logs and log tops are hand-painted
// with clear light / dark clusters (barkPlates) and skip the calm pass, which flattened them to mud.
// stone (stoneP), dirt and the grass side keep their painted pebbles / pores / chips too (Leif: "more realistic")
for (const [n, k] of [['grass_top', 0.5], ['oak_leaves', 0.42], ['birch_leaves', 0.42],
  ['pine_leaves', 0.42]]) {
  painters[n] = calm(painters[n], { k });
}

// ================= dynamic textures: variants, tint masks, overlays =================
// Natural blocks get K seamless variants painted by the same painter with another seed (same
// palette, clusters in other places), plus a few rarer "feature" variants. They are registered as
// name, name#1 .. name#(K-1) by registerTextureVariants(), which BOTH threads must call at the same
// point (after every block/item/mod registration that should get a tile index before them), so
// tile indices agree between main thread and mesher worker.

// [base name, total variants (incl. base), how many of the last ones are feature variants, orient]
// orient: 0 never rotate, 1 transpose only (keeps the top-left light), 2 any of 8 (flat, low relief)
const VARIANT_PLAN = [
  ['grass_top', 8, 2, 1], ['dirt', 8, 2, 1], ['stone', 8, 2, 1], ['sand', 8, 2, 2], ['snow_block', 8, 1, 2], ['water', 8, 0, 2],
  ['grass_side_overlay', 6, 0, 0], ['gravel', 6, 1, 2], ['red_sand', 6, 1, 2], ['wet_sand', 6, 0, 2], ['duskstone', 6, 1, 1], ['gloomrock', 6, 1, 1],
  ['oak_leaves', 6, 0, 1], ['deep_moss', 6, 0, 1], ['moss_block', 8, 0, 2],
  ['copper_ore', 4, 0, 1], ['dusk_copper_ore', 3, 0, 1], ['deep_copper_ore', 3, 0, 1], ['raw_copper_block', 3, 0, 1], ['raw_iron_block', 3, 0, 1], ['raw_gold_block', 3, 0, 1],
  ['needle_carpet', 4, 0, 2], ['red_flower', 5, 0, 0], ['yellow_flower', 5, 0, 0], ['bluebell', 4, 0, 0], ['meadow_daisy', 4, 0, 0],
  ['granite', 8, 0, 2], ['diorite', 8, 0, 1], ['andesite', 8, 0, 1], ['tuff', 8, 0, 1], ['soot_stone', 6, 0, 1], ['calcite', 4, 0, 2], ['dripstone_block', 4, 0, 0],
  ...['grass_side', 'snowy_grass_side', 'coal_ore', 'iron_ore', 'gold_ore', 'azurite_ore', 'skycrystal_ore', 'clay', 'oak_log', 'birch_log', 'pine_log',
    'birch_leaves', 'pine_leaves', 'umbral_stone', 'cinderstone', 'ashsoil', 'palestone', 'mud', 'leaf_litter', 'trodden_path', 'spore_turf',
    'violet_turf', 'fungal_turf', 'packed_ice', 'cloudstone', 'bedrock', 'deep_moss_side', 'canopy_leaves', 'elder_leaves', 'duskwood_leaves']
    .map(n => [n, 4, 0, /_side|_log$/.test(n) ? 0 : /clay|mud|ice|cloud/.test(n) ? 2 : 1]),
  ...['dusk_coal_ore', 'dusk_iron_ore', 'dusk_gold_ore', 'dusk_azurite_ore', 'dusk_skycrystal_ore', 'deep_coal_ore', 'deep_iron_ore', 'deep_gold_ore',
    'deep_azurite_ore', 'deep_skycrystal_ore', 'magma_rock', 'primeval_stone', 'abyssal_basalt_top', 'heartstone_ore', 'ember_quartz_ore', 'glowmoss_block',
    'amberwood_leaves', 'gloam_leaves', 'veil_leaves', 'canopy_log', 'elder_log', 'duskwood_log', 'amberwood_log', 'gloam_log', 'veil_log',
    'spore_turf_side', 'violet_turf_side', 'fungal_turf_side', 'leaf_litter_side', 'trodden_path_side', 'obsidian', 'hush_vein']
    .map(n => [n, 3, 0, /_side|_log$/.test(n) ? 0 : 1]),
  // R268 / R373 ("the texture obviously repeats"): the natural ground, rock and fungus that still had one face each
  ...['sandstone', 'sandstone_top', 'fired_clay', 'rust_clay', 'cream_clay', 'umber_clay', 'rose_clay', 'forest_floor', 'forest_floor_side',
    'needle_floor', 'needle_floor_side', 'frosted_needle_floor', 'frosted_needle_floor_side', 'podzol_top', 'podzol_side', 'scorched_earth', 'blighted_soil',
    'blighted_soil_side', 'rich_soil', 'withered_grass_top', 'withered_grass_side', 'soul_silt', 'packed_mud', 'mushroom_stem', 'cap_stem', 'cap_block', 'cap_red', 'cap_tan', 'cap_glow',
    'giant_fungus_stem', 'giant_fungus_cap', 'marble', 'black_marble', 'smooth_basalt', 'tidestone', 'dark_tidestone', 'riftstone', 'deep_rock', 'colossus_stone', 'spire_stone']
    .map(n => [n, 4, 0, /_side|_stem|sandstone$/.test(n) ? 0 : 1]),
];
// 2026-11-29 (Leif: "so many more variations"): every rugged masonry tile and every bark side gets 8 (the shader's
// maximum); the last two masonry variants are the rare battered ones. Appended at registration (see ruggedPlan()).
const RUGGED_FEAT = 2;
function ruggedPlan() {
  const out = [];
  for (const n of TEX.names) {
    if (n.includes('#')) continue;
    if (RUGGED_VARIANT(n)) out.push([n, 8, RUGGED_FEAT, /cobble/.test(n) ? 1 : 0]);
    else if (/_log(_mossy)?$|_planks$/.test(n)) out.push([n, 8, 0, 0]);
  }
  return out;
}
export const OVERLAYS = ['grass_side_overlay', 'snow_overlay', 'snow_side_overlay', 'moss_overlay', 'crack_overlay'];
export const VARIANT_WEIGHTS = { normal: 8, feature: 2 };
export const ATLAS_RESERVE = 16;       // tiles kept free for mods registered later

// tint kinds: 1 grass (biome grass colour), 2 foliage (biome foliage colour), 3 fixed (species colour only)
const tintOf = (target, neutral) => { const t = hex8(target); return [0, 1, 2].map(c => +(t[c] / Math.max(1, neutral[c])).toFixed(3)); };
const TINT_PLAN = {
  grass_top: [1, tintOf('#5ea83c', N_GRASS[2])], grass_side_overlay: [1, tintOf('#5ea83c', N_GRASS[2])],
  tall_grass: [1, tintOf(ramp('#5fcf3a', 4, 0.55, 1.25)[2], N_PLANT[2])], wood_fern: [1, tintOf('#46a03c', N_PLANT[2])],
  oak_leaves: [2, tintOf(ramp('#336f24', 5, 0.42, 1.32)[2], N_LEAF[2])], canopy_leaves: [2, tintOf(ramp('#2c6a22', 5, 0.42, 1.32)[2], N_LEAF[2])],   // deep greens (Leif 2026-11-29: "a lot deeper greens")
  elder_leaves: [2, tintOf(ramp('#1f5c27', 5, 0.42, 1.32)[2], N_LEAF_DARK[2])], duskwood_leaves: [2, tintOf(ramp('#245a22', 5, 0.42, 1.32)[2], N_LEAF_DARK[2])],
  birch_leaves: [3, tintOf(ramp('#4f8836', 5, 0.42, 1.32)[2], N_LEAF_LIGHT[2])], pine_leaves: [3, tintOf(ramp('#21543a', 5, 0.42, 1.32)[2], N_LEAF_DARK[2])],
};
export const TINT_DEFAULTS = Object.fromEntries(Object.entries(TINT_PLAN).map(([k, v]) => [k, { kind: v[0], rgb: v[1] }]));

// rare feature stamps, painted on top of the normal painter for the last `feat` variants
const UNTINT = 254;  // alpha 254 inside a TINTED opaque tile = "do not tint this pixel" (flowers etc.)
const FEATURES = {
  grass_top: [
    (i, r) => { for (let k = 0; k < 2; k++) { const x = (r() * 16) | 0, y = (r() * 16) | 0; pxw(i, x, y, alpha(PAL.stone[4], UNTINT)); pxw(i, x + 1, y, alpha(PAL.stone[2], UNTINT)); pxw(i, x, y + 1, alpha(PAL.stone[2], UNTINT)); pxw(i, x + 1, y + 1, alpha(PAL.stone[1], UNTINT)); } },
    (i, r) => { const cols = [R('#f4f4f0', '#ffe060'), R('#ffd030', '#e08a10'), R('#7a8aff', '#f4f4f0')]; for (let k = 0; k < 3; k++) { const c = cols[(r() * 3) | 0], x = (r() * 16) | 0, y = (r() * 16) | 0; pxw(i, x, y - 1, alpha(c[0], UNTINT)); pxw(i, x - 1, y, alpha(c[0], UNTINT)); pxw(i, x + 1, y, alpha(c[0], UNTINT)); pxw(i, x, y + 1, alpha(c[0], UNTINT)); pxw(i, x, y, alpha(c[1], UNTINT)); } },
  ],
  dirt: [
    (i, r) => { let x = (r() * 16) | 0, y = (r() * 16) | 0; const c = R('#3a2014', '#a87850', '#d8a878'); for (let s = 0; s < 9; s++) { pxw(i, x, y, c[s % 4 === 0 ? 2 : 1]); pxw(i, x, y + 1, c[0]); x += 1; if (r() < 0.4) y += r() < 0.5 ? 1 : -1; } },
    (i, r) => { for (let k = 0; k < 3; k++) { const x = (r() * 16) | 0, y = (r() * 16) | 0; pxw(i, x, y, PAL.stone[5]); pxw(i, x + 1, y, PAL.stone[3]); pxw(i, x, y + 1, PAL.stone[3]); pxw(i, x + 1, y + 1, PAL.stone[1]); pxw(i, x + 2, y + 1, PAL.dirt[0]); } },
  ],
  stone: [
    (i, r) => crack(i, r, PAL.stone[0], PAL.stone[5], 2, 9),
    (i, r) => { const C2 = R('#5a5a66', '#a09890', '#d8d0c4'); for (let k = 0; k < 2; k++) { const x = (r() * 16) | 0, y = (r() * 16) | 0; pxw(i, x, y, C2[2]); pxw(i, x + 1, y, C2[1]); pxw(i, x, y + 1, C2[1]); pxw(i, x + 1, y + 1, C2[0]); pxw(i, x + 2, y, C2[1]); pxw(i, x + 2, y + 1, C2[0]); } },
  ],
  sand: [
    (i, r) => { const x = (r() * 16) | 0, y = (r() * 16) | 0, c = R('#8a7c68', '#c8bca4', '#e6dcc6'); pxw(i, x, y, c[2]); pxw(i, x + 1, y, c[1]); pxw(i, x + 1, y + 1, c[0]); },   // a weathered shell chip (bone, not pink)
    (i, r) => { const P = R('#5e554c', '#8a8076', '#b0a698'); for (let k = 0; k < 2; k++) { const x = (r() * 16) | 0, y = (r() * 16) | 0; pxw(i, x, y, P[2]); pxw(i, x + 1, y, P[1]); pxw(i, x + 1, y + 1, P[0]); } },   // small worn pebbles, warm grey
  ],
  snow_block: [(i, r) => { let x = (r() * 16) | 0, y = (r() * 16) | 0; for (let s = 0; s < 5; s++) { pxw(i, x, y, hex('#5a3a22')); x++; if (s === 2) pxw(i, x, y - 1, hex('#7a5232')); } }],
  gravel: [(i, r) => { const x = (r() * 16) | 0, y = (r() * 16) | 0; pxw(i, x, y, hex('#e8e0d4')); pxw(i, x + 1, y, hex('#a8a098')); pxw(i, x, y + 1, hex('#787068')); }],
  red_sand: [(i, r) => { for (let k = 0; k < 2; k++) { const x = (r() * 16) | 0, y = (r() * 16) | 0; pxw(i, x, y, hex('#e8c8a0')); pxw(i, x + 1, y, hex('#8a4a24')); } }],
  duskstone: [(i, r) => { const x = (r() * 16) | 0, y = (r() * 16) | 0; pxw(i, x, y, hex('#c0a0ff')); pxw(i, x + 1, y, hex('#6a4ab0')); pxw(i, x, y + 1, hex('#6a4ab0')); }],
  gloomrock: [(i, r) => { const x = (r() * 16) | 0, y = (r() * 16) | 0; pxw(i, x, y, hex('#a0f0ff')); pxw(i, x + 1, y + 1, hex('#3a8aa0')); }],
};

// overlay tiles: transparent except the overlay itself
Object.assign(painters, {
  // grass fringe for the side of any dirt-like block; neutral, tinted like grass_top
  grass_side_overlay: (i, r) => { clear(i); grassFringe(i, r, N_GRASS, null, (x, y, f) => { if (y < 16) px(i, x, y, [0, 0, 0, f < 0.85 ? 52 : 22]); }); },
  snow_overlay: (i, r) => {
    clear(i); const H = fbm(r, [[2, 2, 0.5], [4, 4, 0.5]]);
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { const v = H[at(x, y)]; if (v > 0.5) px(i, x, y, v > 0.56 ? pick(PAL.snow, 0.4 + v * 0.5 + lightOf(H, x, y) * 2) : alpha(PAL.snow[1], 160)); }
  },
  snow_side_overlay: (i, r) => {
    clear(i);
    for (let x = 0; x < 16; x++) { const h = 2 + ((r() * 2) | 0) + (r() < 0.15 ? 2 : 0); for (let y = 0; y < h; y++) px(i, x, y, PAL.snow[y === 0 ? 4 : y === h - 1 ? 1 : 3]); px(i, x, h, [0, 0, 0, 70]); }
  },
  moss_overlay: (i, r) => {
    clear(i); const mp = R('#2c5a2a', '#3e7c30', '#56a03a', '#82c450'), N = vnoise(r, 4), N2 = vnoise(r, 8);
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { const v = N[at(x, y)] * 0.7 + N2[at(x, y)] * 0.3; if (v > 0.58) px(i, x, y, mp[v > 0.72 ? 3 - (lightOf(N, x, y) < 0 ? 1 : 0) : v > 0.64 ? 2 : 1]); }
  },
  crack_overlay: (i, r) => { clear(i); crack(i, r, [20, 18, 26, 210], [255, 250, 240, 70], 3, 8); },
});

export let VARIANT_FIRST = new Uint16Array(0);  // tile -> index of its first extra variant (variants are consecutive)
export let VARIANT_COUNT = new Uint8Array(0);   // tile -> total variants incl. the tile itself (1 = none)
export let VARIANT_WEIGHT = new Uint8Array(0);  // tile (any variant) -> pick weight
export let VARIANT_ORIENT = new Uint8Array(0);  // tile -> 0 no rotation, 1 transpose only, 2 any of 8 (top/bottom faces)
export let TINT_KIND = new Uint8Array(0);       // tile -> 0 none, 1 grass, 2 foliage, 3 fixed species tint
export let TINT_RGB = new Float32Array(0);      // tile*3 -> default multiplier when no climate colour is known
export const TINTED = new Set();
const VINFO = {};   // base name -> { n, feat }
let PLAN_ORIENT = null;

export function registerTextureVariants({ maxTiles = COLS * atlasRows() - ATLAS_RESERVE } = {}) {
  for (const o of OVERLAYS) tex(o);
  // the fixed plan first (stable order), then the rugged / bark upgrades (they raise n to 8 for blocks already listed)
  const rp = ruggedPlan(), plan = [...VARIANT_PLAN.map(e => { const u = rp.find(q => q[0] === e[0]); return u ? [e[0], Math.max(e[1], u[1]), e[2], e[3]] : e; }),
    ...rp.filter(q => !VARIANT_PLAN.some(e => e[0] === q[0]))];
  PLAN_ORIENT = Object.fromEntries(plan.map(q => [q[0], q[3]]));
  for (const [name, n, feat] of plan) {
    if (!(name in TEX.index) || !painters[name]) continue;
    const have = VINFO[name]?.n || 1;
    let want = n;
    while (want > have && !(`${name}#${want - 1}` in TEX.index) && TEX.names.length + (want - have) > maxTiles) want--;
    for (let k = have; k < want; k++) tex(`${name}#${k}`);
    VINFO[name] = { n: Math.max(have, want), feat: Math.min(feat, Math.max(0, want - 2)) };
  }
  return variantTables();
}
// (re)builds the per-tile tables; cheap, call again after more textures are registered
export function variantTables() {
  const N = TEX.names.length;
  VARIANT_FIRST = new Uint16Array(N); VARIANT_COUNT = new Uint8Array(N).fill(1); VARIANT_WEIGHT = new Uint8Array(N).fill(VARIANT_WEIGHTS.normal);
  VARIANT_ORIENT = new Uint8Array(N); TINT_KIND = new Uint8Array(N); TINT_RGB = new Float32Array(N * 3).fill(1); TINTED.clear();
  const orient = PLAN_ORIENT || Object.fromEntries(VARIANT_PLAN.map(p => [p[0], p[3]]));
  for (const [name, { n, feat }] of Object.entries(VINFO)) {
    const t = TEX.index[name]; if (t == null) continue;
    VARIANT_COUNT[t] = n; VARIANT_FIRST[t] = n > 1 ? TEX.index[`${name}#1`] : t;
    for (let k = 0; k < n; k++) { const v = k ? TEX.index[`${name}#${k}`] : t; VARIANT_ORIENT[v] = orient[name] || 0; VARIANT_COUNT[v] = n; VARIANT_FIRST[v] = VARIANT_FIRST[t]; if (k >= n - feat) VARIANT_WEIGHT[v] = VARIANT_WEIGHTS.feature; }
  }
  TEX.names.forEach((nm, t) => {
    const base = nm.split('#')[0], tp = TINT_PLAN[base] || TINT_PLAN[base.replace(/_(under|fruit)$/, '')];   // undersides tint like their leaves
    if (!tp) return;
    TINT_KIND[t] = tp[0]; TINT_RGB.set(tp[1], t * 3); TINTED.add(t);
  });
  return { VARIANT_FIRST, VARIANT_COUNT, VARIANT_WEIGHT, VARIANT_ORIENT, TINT_KIND, TINT_RGB, TINTED: [...TINTED] };
}
// all variant tile indices of a tile (base first)
export function variantsOf(t) {
  const n = VARIANT_COUNT[t] || 1; if (n === 1) return [t];
  const first = VARIANT_FIRST[t], base = TEX.index[TEX.names[t].split('#')[0]];
  return [base, ...Array.from({ length: n - 1 }, (_, k) => first + k)];
}
// deterministic per-position choice: weighted hash pick that re-rolls when it would equal the
// plain pick of the -x, -z or -y neighbour (blue-noise-like: identical neighbours become rare)
export function hash32(x, y, z, s = 0) {
  let h = Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul(y | 0, 0x165667b1) ^ Math.imul(z | 0, 0x9e3779b1) ^ Math.imul(s | 0, 0x85ebca77);
  h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); h ^= h >>> 12; h = Math.imul(h, 0x297a2d39); h ^= h >>> 15;
  return h >>> 0;
}
function weightedPick(vs, x, y, z, s) {
  let tot = 0; for (const v of vs) tot += VARIANT_WEIGHT[v];
  let k = hash32(x, y, z, s) % tot;
  for (const v of vs) { k -= VARIANT_WEIGHT[v]; if (k < 0) return v; }
  return vs[0];
}
// axis = the face normal axis: 1 for top/bottom faces (neighbours in the xz plane), 0 for faces
// facing +-x (yz plane), 2 for faces facing +-z (xy plane). Only same-plane neighbours compete.
export function pickVariant(t, x, y, z, axis = 1) {
  if ((VARIANT_COUNT[t] || 1) === 1) return t;
  return finalPick(variantsOf(t), x, y, z, 3, PLANE[axis]);
}
// provisional pick = weighted hash. A cell whose provisional pick equals a neighbour's and whose
// priority is lower "moves": it re-rolls avoiding all neighbour provisional picks and the final
// picks of neighbours that also move and outrank it (depth-limited, so cost stays bounded).
const PLANE = [[[0, -1, 0], [0, 1, 0], [0, 0, -1], [0, 0, 1]], [[-1, 0, 0], [1, 0, 0], [0, 0, -1], [0, 0, 1]], [[-1, 0, 0], [1, 0, 0], [0, -1, 0], [0, 1, 0]]];
function finalPick(vs, x, y, z, depth, NB) {
  const salt = vs[0] * 0x9e37, prov = (a, b, c) => weightedPick(vs, a, b, c, salt), prio = (a, b, c) => hash32(a, b, c, salt ^ 0x7f4a);
  const mine = prov(x, y, z), pr = prio(x, y, z);
  const n = NB.map(([dx, dy, dz]) => [x + dx, y + dy, z + dz]), picks = n.map(p => prov(...p));
  if (!n.some((p, k) => picks[k] === mine && prio(...p) > pr)) return mine;
  const avoid = new Set(picks);
  if (depth > 0) n.forEach(p => { if (prio(...p) > pr) avoid.add(finalPick(vs, p[0], p[1], p[2], depth - 1, NB)); });
  avoid.add(mine);
  for (let s = 1; s < 10; s++) { const v = weightedPick(vs, x, y, z, salt + s); if (!avoid.has(v)) return v; }
  return vs.find(v => !avoid.has(v)) ?? vs.find(v => v !== mine) ?? mine;
}
// orientation for top/bottom faces: 0..7 = (bit0,1: quarter turns, bit2: mirror); respects VARIANT_ORIENT
export function pickOrient(t, x, y, z) {
  const o = VARIANT_ORIENT[t], h = hash32(x, y, z, 0x5bd1);
  return o === 2 ? h & 7 : o === 1 ? ((h & 1) ? 5 : 0) : 0;   // 5 = quarter turn + mirror = transpose
}

// ================= medieval painters used by other modules (content/alchemy.js, content/building.js) ==========
// Exported so those files keep their names/ids and simply call these; same pixel-art + calm palette rules.
const BRICK_K = R('#3e2218', '#5a3020', '#6e3c28', '#804a32', '#90583c'), MORT_K = R('#3a3430', '#4a4440', '#5a5450');
const IRON_D = R('#18171a', '#2a282c', '#3c393c', '#524e4e', '#6a6460'), CLAY = R('#7a5a44', '#8a6850', '#98765c', '#a68468', '#b49276');
const BRASS = R('#5a3e14', '#8a6424', '#b08a3a', '#d0ae5a', '#ecd49a'), FIRE = R('#a8320c', '#e0661a', '#ffa236', '#ffd890');
function ironDoor(img, x0, y0, x1, y1, vent) {
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const edge = x === x0 || y === y0 || x === x1 || y === y1;
    px(img, x, y, edge ? IRON_D[x === x0 || y === y0 ? 3 : 0] : IRON_D[(x * 3 + y * 5) % 7 === 0 ? 1 : 2]);
  }
  for (const y of [y0 + 2, y1 - 2]) { px(img, x0 + 1, y, IRON_D[4]); px(img, x0 + 2, y, IRON_D[4]); }  // hinges
  for (const [x, y] of [[x1 - 1, y0 + 1], [x1 - 1, y1 - 1], [x0 + 1, y0 + 1], [x0 + 1, y1 - 1]]) px(img, x, y, IRON_D[4]);
  if (vent) for (let y = y0 + 2; y < y0 + 5; y++) for (let x = x0 + 3; x <= x1 - 3; x++) px(img, x, y, (x & 1) ? IRON_D[3] : vent(x, y));
}
function engrave(img, pts, groove, lip) { for (const [x, y] of pts) { px(img, x + 1, y + 1, lip); } for (const [x, y] of pts) px(img, x, y, groove); }
const TRIM_MOTIF = {
  tide: [[5, 6], [6, 5], [7, 6], [8, 7], [9, 6], [10, 5], [5, 9], [6, 8], [7, 9], [8, 10], [9, 9], [10, 8]],
  ember: [[8, 4], [7, 5], [8, 6], [9, 6], [7, 7], [9, 7], [6, 8], [10, 8], [6, 9], [10, 9], [7, 10], [8, 10], [9, 10], [8, 8]],
  hush: [[8, 7], [9, 7], [9, 8], [8, 9], [7, 9], [6, 8], [6, 7], [6, 6], [7, 5], [8, 5], [9, 5], [10, 6], [11, 7]],
  keeper: [[6, 7], [7, 6], [8, 6], [9, 6], [10, 7], [9, 8], [8, 8], [7, 8], [8, 7], [8, 10], [8, 11]],
  dusk: [[7, 4], [6, 5], [5, 6], [5, 7], [5, 8], [6, 9], [7, 10], [8, 10], [7, 5], [6, 6], [6, 7], [6, 8]],
  vault: [[8, 5], [7, 6], [9, 6], [7, 7], [9, 7], [8, 8], [8, 9], [8, 10], [7, 10], [9, 10]],
};
export const MEDIEVAL = {
  // brick kiln with iron bands and an iron door
  blast_top: (i, r) => {
    ashlar(i, r, PAL.stone.slice(1));
    for (let y = 4; y < 12; y++) for (let x = 4; x < 12; x++) px(i, x, y, (x === 4 || y === 4) ? hex('#141214') : (x & 1) && y > 4 ? IRON_D[3] : hex('#201c1c'));
  },
  blast_side: (i, r) => { bricks(BRICK_K, MORT_K, 8, 4)(i, r); for (let x = 0; x < 16; x++) { px(i, x, 0, IRON_D[4]); px(i, x, 1, IRON_D[2]); px(i, x, 14, IRON_D[3]); px(i, x, 15, IRON_D[1]); } for (const x of [3, 12]) { px(i, x, 1, IRON_D[4]); px(i, x, 14, IRON_D[4]); } },
  blast_front: (i, r) => { MEDIEVAL.blast_side(i, r); ironDoor(i, 3, 4, 12, 13, () => hex('#0e0c0c')); },
  blast_front_lit: (i, r) => {
    MEDIEVAL.blast_side(i, r); ironDoor(i, 3, 4, 12, 13, (x, y) => FIRE[(x + y) % 3 + 1]);
    for (let x = 4; x < 12; x++) px(i, x, 14, mix(get(i, x, 14), FIRE[1], 0.5));
  },
  // clay smoke oven: plastered dome, soot near the top, arched mouth
  oven_top: (i, r) => {
    const H = fbm(r, [[4, 4, 0.6], [8, 8, 0.4]]);
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { const d = Math.hypot(x - 7.5, y - 7.5); px(i, x, y, d < 2.2 ? hex('#1a1412') : d < 3.4 ? mix(pick(CLAY, 0.2), [30, 24, 20], 0.5) : pick(CLAY, 0.3 + H[at(x, y)] * 0.4 - (d < 5 ? 0.15 : 0))); }
  },
  oven_side: (i, r) => {
    const H = fbm(r, [[4, 2, 0.6], [8, 4, 0.4]]);
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) px(i, x, y, y > 12 ? PAL.stone[y === 13 ? 4 : 2] : pick(CLAY, 0.3 + H[at(x, y)] * 0.45 - (y < 3 ? 0.25 : 0) + (y % 4 === 3 ? -0.1 : 0)));
    crack(i, r, CLAY[0], CLAY[4], 1, 5);
  },
  oven_front: (i, r) => { MEDIEVAL.oven_side(i, r); MEDIEVAL._mouth(i, null); },
  oven_front_lit: (i, r) => { MEDIEVAL.oven_side(i, r); MEDIEVAL._mouth(i, FIRE); },
  _mouth: (i, F) => {
    for (let y = 5; y < 13; y++) for (let x = 3; x < 13; x++) {
      const inArch = y >= 8 || Math.hypot(x - 7.5, y - 8) < 4.6;
      const rim = !(y >= 8 ? x > 3 && x < 12 : Math.hypot(x - 7.5, y - 8) < 3.6);
      if (!inArch) continue;
      px(i, x, y, rim ? CLAY[4] : F ? F[Math.max(0, Math.min(3, Math.round((y - 7) / 1.7) + ((x + y) & 1)))] : hex(y > 10 ? '#2a1e18' : '#140e0c'));
    }
  },
  // alembic stand: brass column and arms, two glass bulbs, stone foot (cutout sprite)
  brewing_top: (i, r) => {
    clear(i);
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { const d = Math.hypot(x - 7.5, y - 7.5); if (d < 7) px(i, x, y, d > 6 ? BRASS[1] : d > 5.2 ? BRASS[x + y < 15 ? 4 : 2] : pick(PAL.stone, 0.45 + ((x * 3 + y * 5) % 7 === 0 ? -0.15 : 0))); }
    for (let y = 5; y < 11; y++) for (let x = 5; x < 11; x++) { const d = Math.hypot(x - 7.5, y - 7.5); if (d < 2.8) px(i, x, y, d < 1.2 ? BRASS[3] : [200, 226, 236, 200]); }
  },
  brewing_side: (i, r) => {
    clear(i);
    for (let y = 1; y < 14; y++) { px(i, 7, y, BRASS[3]); px(i, 8, y, BRASS[1]); }
    px(i, 7, 0, BRASS[4]); px(i, 8, 0, BRASS[2]);
    for (let x = 3; x < 13; x++) px(i, x, 7, BRASS[x < 8 ? 3 : 2]);
    for (const cx of [3, 12]) for (let y = 8; y < 14; y++) for (let x = cx - 2; x <= cx + 2; x++) {
      const d = Math.hypot(x - cx, y - 11.2); if (y > 8 && d > 2.6) continue; if (y === 8 && x !== cx) continue;
      px(i, x, y, y === 8 ? [210, 232, 240, 220] : y > 11 ? alpha(cx < 8 ? hex('#a03a5a') : hex('#3a7a6a'), 235) : x < cx ? [230, 244, 250, 210] : [176, 206, 220, 190]);
    }
    for (let x = 1; x < 15; x++) { px(i, x, 14, PAL.stone[4]); px(i, x, 15, PAL.stone[1]); }
  },
  // smith's template: dark iron plate with an inlaid hammer-and-anvil
  upgrade_template: (i) => {
    clear(i);
    for (let y = 2; y < 14; y++) for (let x = 3; x < 13; x++) { if ((x === 3 || x === 12) && (y === 2 || y === 13)) continue; px(i, x, y, IRON_D[(x + y) % 5 === 0 ? 2 : 3]); }
    for (let x = 4; x < 12; x++) px(i, x, 3, IRON_D[4]);
    const G = GOLD[3], g = GOLD[1];
    for (let x = 5; x < 11; x++) px(i, x, 10, G); for (let x = 6; x < 10; x++) px(i, x, 11, g); px(i, 7, 9, G); px(i, 8, 9, G);
    for (let y = 5; y < 8; y++) px(i, 8, y, BRASS[1]); for (let x = 6; x < 10; x++) px(i, x, 5, G);
    finish(i, { edge: false });
  },
  // trim template: an engraved bronze plaque with a muted inlay motif
  trim: (kind, col) => (i) => {
    clear(i);
    const B = R('#4a3418', '#6e5026', '#8e6c36', '#ac8a4c', '#c8a868'), inl = mix(hex(col), [120, 110, 100], 0.35);
    for (let y = 2; y < 14; y++) for (let x = 3; x < 13; x++) {
      const notch = (y > 10 && Math.abs(x - 7.5) > 14 - y) || ((x === 3 || x === 12) && y === 2);
      if (!notch) px(i, x, y, B[x === 3 || y === 2 ? 4 : x === 12 || y === 13 || Math.abs(x - 7.5) > 13.5 - y ? 1 : 2 + ((x * 3 + y) % 6 === 0 ? 1 : 0)]);
    }
    engrave(i, TRIM_MOTIF[kind] || TRIM_MOTIF.vault, inl.map(Math.round), B[4]);
    finish(i, { edge: false });
  },
  // the music "discs": fired clay roundels with a spiral groove and a glazed sigil
  disc: (col) => (i) => {
    clear(i);
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      const dx = x - 7.5, dy = y - 7.5, d = Math.hypot(dx, dy); if (d > 6.6) continue;
      const a = Math.atan2(dy, dx), groove = Math.abs(((d - a * 0.32) % 1.6 + 1.6) % 1.6 - 0.8) < 0.22 && d > 2.6 && d < 6;
      px(i, x, y, d < 2.2 ? col : groove ? CLAY[0] : pick(CLAY, 0.65 - (dx + dy) * 0.04));
    }
    px(i, 7, 7, mix(col, WARM, 0.5)); finish(i, { edge: false });
  },
  // leaded quarry glass: diamond panes in lead cames, gentle tone shifts per pane
  leadedGlass: (k) => (i) => {
    const lead = R('#2a2a30', '#44444c', '#5a5a62');
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      const a = (x + y) & 7, b = (x - y + 16) & 7, border = x === 0 || y === 0 || x === 15 || y === 15;
      if (border) { px(i, x, y, lead[x === 0 || y === 0 ? 2 : 0]); continue; }
      if (a === 0 || b === 0) { px(i, x, y, lead[1]); continue; }
      const pane = (((x + y) >> 3) * 3 + ((x - y + 16) >> 3)) % 3, f = [0.92, 1.0, 1.1][pane] + (a === 1 || b === 1 ? 0.12 : 0);
      px(i, x, y, alpha(shade(k, f).map(Math.round), 130 + pane * 12));
    }
    for (const [x, y] of [[3, 5], [4, 4], [10, 11], [11, 10]]) px(i, x, y, [250, 252, 255, 200]);
  },
  // hammered copper sheet; verdigris creeps in from the seams with each stage
  copper: (stage) => (i, r) => {
    const Cu = [R('#7a3a20', '#9a4c2a', '#b45e36', '#c87044', '#dc8a5a'), R('#6e4a36', '#8a5e44', '#a07052', '#b48262', '#c49478'), R('#4e5e4a', '#64745a', '#7a8466', '#8e9472', '#a0a07e'), R('#2e6a5e', '#3e8070', '#509482', '#64a894', '#7cbaa6')][stage];
    metalBlock(Cu, { rivets: true })(i, r);
    if (stage > 0) {
      const V = R('#2e6a5e', '#3e8a76', '#5aa48e', '#7cc0a8'), N = vnoise(r, 4), th = [1, 0.66, 0.5, 0.25][stage];
      for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { const v = N[at(x, y)] + ((x === 0 || y === 0 || x === 15 || y === 15) ? 0.15 : 0); if (v > th) px(i, x, y, V[v > th + 0.15 ? 2 : v > th + 0.07 ? 1 : 0 + ((x + y) & 1)]); }
    }
  },
};

// ================= stone families (tile names as registered by content/imported.js) =================
// Same calm chiselled kit as stone / polished duskstone: short ramps (~5-7 L* steps), soft clusters,
// deliberate flecks, chiselled margins on dressed forms, carved emblems on chiseled forms.
const cr = (h, lo = 0.8, hi = 1.14) => ramp(h, 5, lo, hi);
// raw ore lump item: a few overlapping knobs, faceted, lit top-left, outlined
function rawLump(rp, verdi) {
  return (i, r) => {
    clear(i);
    const knobs = [[8, 9, 4.3], [5.2 + r(), 6.6 + r(), 2.9], [10.8 - r(), 6.4 + r(), 3.0], [6.5, 11.5, 2.6]];
    const inside = (x, y) => knobs.some(([cx, cy, rad]) => Math.hypot(x + 0.5 - cx, y + 0.5 - cy) < rad);
    const C2 = cells(r, 5, 3.5);
    for (let y = 1; y < 15; y++) for (let x = 1; x < 15; x++) {
      if (!inside(x, y)) continue;
      const lit = !inside(x - 1, y) || !inside(x, y - 1), dk = !inside(x + 1, y) || !inside(x, y + 1), e = C2.d2[at(x, y)] - C2.d1[at(x, y)];
      px(i, x, y, lit && !dk ? rp[2] : dk && !lit ? rp[0] : e < 0.7 ? rp[0] : rp[C2.tone[C2.id[at(x, y)]] > 0.5 ? 2 : 1]);
    }
    for (const [x, y] of [[5, 5], [10, 5], [7, 7]]) if (inside(x, y) && inside(x + 1, y + 1)) px(i, x, y, rp[3]);
    if (verdi) for (const [x, y] of [[9, 10], [6, 9], [11, 8]]) if (inside(x, y) && inside(x + 1, y)) { px(i, x, y, VERDI[1]); px(i, x + 1, y, VERDI[0]); }
    finish(i, { edge: false });
  };
}
// raw ore block: compressed chunks with dark crevices and a few bright facets
function rawBlock(rp, verdi) {
  return (i, r) => {
    cobbleP(rp, 9, 4, [shade(rp[0], 0.7), shade(rp[0], 0.82), rp[0]])(i, r);
    for (let k = 0; k < 4; k++) { const x = (r() * 16) | 0, y = (r() * 16) | 0; if (get(i, x, y)[0] > rp[1][0]) pxw(i, x, y, rp[4]); }
    if (verdi) for (let k = 0; k < 5; k++) { const x = (r() * 16) | 0, y = (r() * 16) | 0; pxw(i, x, y, VERDI[1]); pxw(i, x + 1, y, VERDI[0]); pxw(i, x, y - 1, VERDI[2]); }
  };
}
const naturalStone = (rp, extra, o = {}) => (i, r) => { calm(rock(rp, Object.assign({ cellW: 0.3, cracks: 1, c: 0.9, k: 1.2 }, o)), { k: 0.6 })(i, r); if (extra) extra(i, r); };
const pits = (n, dark, lip) => (i, r) => { for (let k = 0; k < n; k++) { const x = (r() * 16) | 0, y = (r() * 16) | 0; pxw(i, x, y, dark); pxw(i, x + 1, y + 1, lip); } };
const dressed = rp => (i, r) => ashlar(i, r, rp);
const smoothFace = rp => (i, r) => {
  const H = fbm(r, [[2, 2, 0.5], [4, 4, 0.5]]);
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) px(i, x, y, pick(rp, 0.38 + H[at(x, y)] * 0.28));
  for (let k = 0; k < 16; k++) { px(i, k, 0, rp[3]); px(i, 0, k, rp[3]); px(i, k, 15, rp[1]); px(i, 15, k, rp[1]); }
};
function tilesForm(rp, s = 8) {
  return (i, r) => {
    const H = fbm(r, [[4, 4, 0.6], [8, 8, 0.4]]), n = 16 / s, tones = Array.from({ length: n * n }, () => r());
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      const tx = x % s, ty = y % s, joint = tx === s - 1 || ty === s - 1, lip = tx === 0 || ty === 0;
      px(i, x, y, joint ? rp[0] : pick(rp, 0.38 + tones[((y / s) | 0) * n + ((x / s) | 0)] * 0.18 + H[at(x, y)] * 0.18 + (lip ? 0.22 : 0)));
    }
  };
}
function chiseled(rp, kind, glow) {
  return (i, r) => {
    ashlar(i, r, rp);
    const g = rp[0], lip = rp[rp.length - 1];
    if (kind === 'ring') { for (let a = 0; a < 28; a++) { const x = Math.round(7.5 + Math.cos(a / 28 * 6.283) * 4), y = Math.round(7.5 + Math.sin(a / 28 * 6.283) * 4); px(i, x + 1, y + 1, lip); } for (let a = 0; a < 28; a++) px(i, Math.round(7.5 + Math.cos(a / 28 * 6.283) * 4), Math.round(7.5 + Math.sin(a / 28 * 6.283) * 4), glow && a % 4 === 0 ? glow : g); px(i, 7, 7, g); px(i, 8, 8, lip); }
    else if (kind === 'bands') { for (const y of [3, 12]) for (let x = 2; x < 14; x++) { px(i, x, y, g); px(i, x, y + 1, lip); } carveRune(i, 6, 5, 3, g, lip, glow); }
    else carveRune(i, 6, 5, kind === 'rune2' ? 4 : 1, g, lip, glow);
  };
}
const cutForm = (rp) => (i, r) => {   // cut sandstone: two dressed courses with a carved band
  const H = fbm(r, [[4, 2, 0.6], [8, 4, 0.4]]);
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { const yy = y & 7; px(i, x, y, yy === 7 ? rp[0] : yy === 0 ? rp[4] : pick(rp, 0.35 + H[at(x, y)] * 0.3 + (yy === 1 ? 0.15 : 0))); }
  for (let x = 0; x < 16; x++) if ((x & 3) === 0) { px(i, x, 3, rp[1]); px(i, x, 11, rp[1]); }
};
const SANDS = R('#c8aa6c', '#d6b97a', '#e2c78a', '#ecd49a', '#f4e0ac'), REDS = R('#9a4e22', '#a85a2a', '#b66632', '#c4723c', '#d08248');
const QUARTZ = R('#cfc8ba', '#ddd6c8', '#e8e2d6', '#f0ece2', '#f8f6f0'), SOOT = cr('#34303a', 0.78, 1.2), BASALT = cr('#3a3e48', 0.8, 1.16);
const TUFF = cr('#6c6d66'), DUSKS = PAL.dusk, PURP = cr('#a77ca8', 0.84, 1.12), EMB = R('#3a0c10', '#4e1216', '#62181c', '#761f22', '#8a282a');
export const STONES = {
  // granite (2026-12-01, Leif "bad and unnatural looking texture", report 172125): an interlocking mosaic of crystals as in
  // real granite - salmon feldspar, glassy grey quartz, black mica flakes - each crystal its own size and tone, lit on its
  // top-left facet; the mineral mix and grain size wander per variant
  granite: (i, r) => {
    const FS = R('#6e4436', '#8a5848', '#a06a58', '#b47c68', '#c8927c'), QZ = R('#5a5658', '#767274', '#928c8c', '#aaa4a2'), MI = R('#1c1618', '#2e2628', '#463c3c');
    const C2 = cells(r, 18 + ((r() * 10) | 0), 1.9), qz = 0.22 + r() * 0.12, mi = 0.05 + r() * 0.05;
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      const k = at(x, y), id = C2.id[k], tn = C2.tone[id], e = C2.d2[k] - C2.d1[k];
      const kind = tn < mi ? MI : tn < mi + qz ? QZ : FS, edge = e < 0.35;
      const lit = (C2.d1[at(x - 1, y - 1)] > C2.d1[k] ? 0.12 : -0.08);
      px(i, x, y, edge ? shade(pick(kind, 0.25), 0.88) : pick(kind, 0.3 + ((tn * 7.3) % 1) * 0.45 + lit));
    }
    for (let k = 0; k < 3; k++) { const x = (r() * 16) | 0, y = (r() * 16) | 0; pxw(i, x, y, hex('#e0d0c8')); }   // quartz glints
  },
  polished_granite: dressed(cr('#a06e5c', 0.86, 1.1)),
  diorite: naturalStone(cr('#c4c2bc', 0.84, 1.08), (i, r) => flecks(i, r, R('#46464a', '#626266', '#8a8a8e'), 9)),
  polished_diorite: dressed(cr('#cfcdc8', 0.88, 1.06)),
  andesite: naturalStone(cr('#86888a'), (i, r) => flecks(i, r, R('#6c6e70', '#a6a8a8', '#bebfbe'), 6)),
  polished_andesite: dressed(cr('#8a8c8e', 0.86, 1.1)),
  tuff: naturalStone(TUFF, pits(9, hex('#44453f'), hex('#8a8b80'))),
  polished_tuff: dressed(cr('#6e7068', 0.86, 1.1)),
  tuff_bricks: bricks(TUFF, R('#3a3b36', '#46473f', '#50524a'), 8, 4),
  chiseled_tuff: chiseled(cr('#6e7068', 0.86, 1.1), 'bands'),
  calcite: crystalBlock(R('#c8c8c0', '#d8d8d0', '#e4e4dc', '#eeeee8', '#f8f8f4')),
  dripstone_block: (i, r) => {
    const rp = cr('#86684e'), H = vnoise(r, 8, 2), H2 = vnoise(r, 16, 4);
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { const h = H[at(x, y)] * 0.7 + H2[at(x, y)] * 0.3; px(i, x, y, pick(rp, 0.25 + h * 0.55 + ((y + ((x * 5) & 7)) % 8 === 0 ? -0.12 : 0))); }
  },
  smooth_stone: smoothFace(cr('#9e9ea0', 0.9, 1.06)),
  red_sandstone: (i, r) => { for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) px(i, x, y, y === 4 || y === 11 ? REDS[0] : y === 5 || y === 12 ? REDS[4] : pick(REDS, y < 4 ? 0.65 : 0.35 + ((x * 7 + y * 3) % 9 === 0 ? -0.15 : 0.1))); },
  smooth_red_sandstone: smoothFace(REDS), cut_red_sandstone: cutForm(REDS), chiseled_red_sandstone: chiseled(REDS, 'rune'),
  smooth_sandstone: smoothFace(SANDS), cut_sandstone: cutForm(SANDS),
  soot_stone: naturalStone(SOOT, (i, r) => crack(i, r, hex('#141216'), SOOT[3], 1, 5), { aniso: true }),
  polished_soot_stone: dressed(cr('#38343c', 0.82, 1.16)),
  soot_bricks: bricks(SOOT, R('#141216', '#1c1a1e', '#242226'), 8, 4),
  cracked_soot_bricks: cracked(bricks(SOOT, R('#141216', '#1c1a1e', '#242226'), 8, 4), hex('#0c0a0e')),
  chiseled_soot_stone: chiseled(cr('#38343c', 0.82, 1.16), 'rune2', hex('#a8863a')),
  gilded_soot_stone: (i, r) => { STONES.soot_stone(i, r); oreClusters(i, r, R('#8a5a14', '#d8a634', '#f6d470', '#fff2c0'), 3, 5); },
  blood_ember_bricks: bricks(EMB, R('#1a0406', '#24080a', '#2e0c0e'), 8, 4),
  chiseled_ember_bricks: chiseled(cr('#5a1a1e', 0.82, 1.16), 'ring', hex('#e0662a')),
  violet_pale_tiles: tilesForm(PURP, 8),
  violet_pale_pillar: pillar(hex('#a77ca8'), hex('#8a6090')), violet_pale_pillar_top: pillarTop(hex('#a77ca8'), hex('#8a6090')),
  smooth_quartz: smoothFace(QUARTZ), quartz_bricks: bricks(QUARTZ, R('#b8b0a2', '#c6beb0', '#d2cabc'), 8, 8),
  quartz_pillar: pillar(hex('#e8e2d6'), hex('#c8c0b0')), quartz_pillar_top: pillarTop(hex('#e8e2d6'), hex('#c8c0b0')),
  chiseled_quartz: chiseled(QUARTZ, 'ring'),
  carved_stone_bricks: chiseled(PAL.stone.slice(1), 'ring'),
  cracked_duskstone_bricks: (i, r) => { painters.duskstone_bricks(i, r); crack(i, r, hex('#0e0e14'), DUSKS[3], 3, 7); },
  cracked_dusk_tiles: (i, r) => { painters.dusk_tiles(i, r); crack(i, r, hex('#0e0e14'), DUSKS[3], 2, 7); },
  chiseled_duskstone: chiseled(DUSKS, 'rune', hex('#6a5a8a')),
  polished_basalt: (i, r) => { for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { const c = x % 5; px(i, x, y, c === 0 ? BASALT[0] : c === 1 ? BASALT[3] : BASALT[((y * 3 + x) % 11 === 0) ? 1 : 2]); } },
  polished_basalt_top: (i, r) => { for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { const d = Math.max(Math.abs(x - 7.5), Math.abs(y - 7.5)) | 0; px(i, x, y, d === 7 ? BASALT[x === 0 || y === 0 ? 4 : 0] : BASALT[d % 3 === 0 ? 1 : (x < y ? 3 : 2)]); } },
  smooth_basalt: smoothFace(BASALT),
  packed_mud: (i, r) => {
    const rp = cr('#8a6a50', 0.86, 1.1), H = fbm(r, [[4, 4, 0.6], [8, 8, 0.4]]);
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) px(i, x, y, pick(rp, 0.3 + H[at(x, y)] * 0.4));
    for (let k = 0; k < 7; k++) { const x = (r() * 16) | 0, y = (r() * 16) | 0; pxw(i, x, y, hex('#c8aa5a')); pxw(i, x + 1, y, hex('#a88a44')); }
  },
  // deep strata, realm stones, calcite and palestone: dressed + bricks (tile names from imported.js STRATA)
  ...Object.fromEntries([['gloomrock', '#3e3c4a'], ['umbral_stone', '#32293a', 'umbral_bricks'], ['abyssal_basalt', '#3a3e48'], ['primeval_stone', '#4e3e30', 'primeval_bricks'],
    ['cloudstone', '#dde2ec'], ['cinderstone', '#8e3a36'], ['calcite', '#dcdcd4'], ['palestone', '#e0daaa', null]].flatMap(([b, c, bri]) => {
    const rp = cr(c, 0.82, 1.12), mort = ramp(c, 3, 0.58, 0.74);
    const out = [['polished_' + b, dressed(cr(c, 0.86, 1.1))]];
    if (bri !== null) out.push([bri || b + '_bricks', bricks(rp, mort, 8, 4)]);
    return out;
  })),
  // ores and raw ore (copper: warm salmon with verdigris; iron, gold match)
  copper_ore: oreOn('stone', 'copper'), dusk_copper_ore: oreOn('duskstone', 'copper'), deep_copper_ore: oreOn('gloomrock', 'copper'),
  raw_copper_block: rawBlock(R('#6e3018', '#9a4a26', '#c06a40', '#dc8a5c', '#f0aa80'), true), raw_iron_block: rawBlock(R('#6e5444', '#94745c', '#b49478', '#cdb094', '#e2cab0')),
  raw_gold_block: rawBlock(R('#8a5a0a', '#b8841a', '#dcaa2c', '#f0c84a', '#fde27a')),
  item_raw_copper: rawLump(R('#7e3a1c', '#c86a40', '#ec9466', '#ffd2b0'), true), item_raw_iron: rawLump(R('#7a5a46', '#b08c70', '#d2b294', '#f0dcc4')),
  item_raw_gold: rawLump(R('#9a5e0a', '#e0a01c', '#ffd448', '#fff4b4')),
  weeping_obsidian: (i, r) => {
    painters.obsidian(i, r);
    const T = R('#5a1e9a', '#8a3ad8', '#b878f4', '#e4c4ff');
    for (let k = 0; k < 4; k++) { const x = (r() * 16) | 0, y0 = (r() * 16) | 0, len = 2 + ((r() * 3) | 0); for (let s = 0; s < len; s++) pxw(i, x, y0 + s, T[s === len - 1 ? 3 : s === 0 ? 0 : 2]); }
  },
};
// rows available in the atlas: the engine exports ATLAS_ROWS from this module when it grows the atlas
const atlasRows = () => { try { return typeof ATLAS_ROWS === 'number' ? ATLAS_ROWS : 32; } catch { return 32; } };   // eslint-disable-line no-undef

// ================= imported pack tiles: per-tile source switch + harmoniser =================
// TILE_SOURCE[tileName] = 'pack' uses the baked pack tile (src/texture_pack_data.js), 'proc' our painter.
// Default: pack where a tile was baked (only families where ours was weak or missing); flip any entry to
// 'proc' to go back. Pack tiles are harmonised at atlas build: calm() palette compression + our lighting
// curve (cool shadows, warm highlights, a little less saturation) so mixed sources read as one pack.
// The pack data (src/texture_pack_data.js, ~14 KB gz) is not in the boot download: the main thread calls
// loadTexturePack() after its first atlas and repaintPack(canvas) when it lands. The first atlas records which
// tile names each tile's painter asked painterFor about, so repaintPack redraws exactly the tiles a pack tile
// feeds (the pack tiles and anything derived from them); the result is the atlas a build with the pack gives.
let PACK_TILES = {};
// content packs (src/packs/index.js): tile name -> Uint8ClampedArray(1024) RGBA, painted as is (variants share their base)
export const TILE_OVERRIDE = {};
export function setTileOverrides(map) { for (const k of Object.keys(TILE_OVERRIDE)) delete TILE_OVERRIDE[k]; Object.assign(TILE_OVERRIDE, map || {}); }
const overridePainter = (px) => (img) => { for (let i = 0; i < 1024; i++) img[i] = px[i]; };
// the baked licensed tiles (PPCE) as one switch for the packs screen: false paints ours everywhere
export function setBakedPack(on) { for (const n in PACK_TILES) if (n !== 'composter_top') TILE_SOURCE[n] = on ? 'pack' : 'proc'; }
export const bakedTiles = () => Object.keys(PACK_TILES);
export const PACK_SOURCES = {};
export const TILE_SOURCE = { composter_top: 'proc' };   // the pack's composter top has a see-through hole; on a solid block that showed the world through it
let packLoad = null, ASKED_ARR = null, ASKED_K = -1;
function recordAsked(base) {
  const cur = ASKED_ARR[ASKED_K];
  if (cur === undefined) { ASKED_ARR[ASKED_K] = base; return; }
  if (typeof cur === 'string') { if (cur !== base) ASKED_ARR[ASKED_K] = [cur, base]; return; }
  if (!cur.includes(base)) cur.push(base);
}
export const texturePackLoaded = () => packLoad?.done === true;
export function loadTexturePack() {
  if (packLoad) return packLoad.p;
  const L = packLoad = { done: false };
  L.p = import('./texture_pack_data.js').then((m) => {
    PACK_TILES = m.PACK_TILES; Object.assign(PACK_SOURCES, m.PACK_SOURCES);
    for (const n in PACK_TILES) if (!(n in TILE_SOURCE)) TILE_SOURCE[n] = 'pack';   // an entry flipped to 'proc' before the load stays
    L.done = true; return true;
  }, (e) => { packLoad = null; throw e; });
  return L.p;
}
const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
function b64bytes(s) {
  const out = []; let buf = 0, bits = 0;
  for (const ch of s) { if (ch === '=') break; buf = (buf << 6) | B64.indexOf(ch); bits += 6; if (bits >= 8) { bits -= 8; out.push((buf >> bits) & 255); } }
  return out;
}
function harmonise(img) {
  for (let k = 0; k < 256; k++) {
    const i = k * 4; if (img[i + 3] < 8) continue;
    let c = [img[i], img[i + 1], img[i + 2]];
    const L = (0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2]) / 255, g = L * 255;
    c = c.map(v => v + (g - v) * 0.1);                                   // a little less saturation
    if (L < 0.4) c = mix(c, COOL, (0.4 - L) * 0.18); else if (L > 0.6) c = mix(c, WARM, (L - 0.6) * 0.15);
    img[i] = clamp(c[0]); img[i + 1] = clamp(c[1]); img[i + 2] = clamp(c[2]);
  }
}
// harmoniser strength per family: concrete reads flat, powder keeps its grain, the rest is calmed lightly
const packCalm = name => /_plaster$/.test(name) ? 0.3 : /_plaster_powder$/.test(name) ? 0.95 : 0.78;
const packPainter = name => {
  const isPlaster = /_plaster$/.test(name), ck = packCalm(name);
  const jsFallback = calm((img, r) => {
    const t = PACK_TILES[name], idx = b64bytes(t.i);
    for (let k = 0; k < 256; k++) { const h = t.p.substr(idx[k] * 8, 8); img[k * 4] = parseInt(h.slice(0, 2), 16); img[k * 4 + 1] = parseInt(h.slice(2, 4), 16); img[k * 4 + 2] = parseInt(h.slice(4, 6), 16); img[k * 4 + 3] = parseInt(h.slice(6, 8), 16); }
    harmonise(img);
    if (isPlaster) {   // concrete: the pack colour, laid nearly flat with faint soft clusters
      const m = [0, 1, 2].map(c => { let s = 0; for (let k = 0; k < 256; k++) s += img[k * 4 + c]; return s / 256; }), N = vnoise(r, 4);
      for (let k = 0; k < 256; k++) { const f = 0.985 + (N[k] > 0.62 ? 0.03 : N[k] < 0.3 ? -0.025 : 0); img[k * 4] = clamp(m[0] * f); img[k * 4 + 1] = clamp(m[1] * f); img[k * 4 + 2] = clamp(m[2] * f); }
    }
  }, { k: ck });
  return (img, r, vk) => {
    const t = PACK_TILES[name];
    if (wasmHarmonisePack(img, r, b64bytes(t.i), t.p, isPlaster, ck)) return;
    jsFallback(img, r, vk);
  };
};
painters.lantern = lanternP;
for (const f of ['pine', 'birch', 'kapok', 'acacia', 'duskwood', 'emberheart', 'glimmerwood']) for (const top of [true, false]) {
  const n = `${f}_door_${top ? 'top' : 'bottom'}`; painters[n] = doorP(f, top); OURS.add(n);
}
// the painter actually used for a tile name (variants share their base's source)
export function painterFor(n) {
  const hashAt = n.indexOf('#'), base = hashAt > 0 ? n.slice(0, hashAt) : n;
  if (ASKED_ARR) recordAsked(base);
  const ov = TILE_OVERRIDE[base]; if (ov) return overridePainter(ov);   // content packs (src/packs): a 16x16 RGBA tile
  if (TILE_SOURCE[base] === 'pack' && PACK_TILES[base] && !(OURS.has(base) && painters[base])) return packPainter(base);
  const vp = valuableFor(base); if (vp) return vp;
  if (LEAF_KIT.on && /_leaves(_\d+)?$/.test(base)) return leafKit(base);
  const p = painters[n] || (hashAt > 0 ? painters[base] : null);
  const rg = ruggedFor(base, painters[base]); if (rg) return rg;
  if (p) return p;
  // derived tree tiles for any wood family: <wood>_leaves_under, <wood>_needle_carpet
  let m;
  if ((m = /^(.+_leaves)_under$/.exec(base))) return leafUnder(m[1]);
  if (base === 'needle_carpet') return needleCarpet(null);
  if ((m = /^(.+)_needle_carpet$/.exec(base))) return needleCarpet(m[1]);
  return null;
}
// shaded underside of a leaf tile: the same leaves, darker and cooler, highlights pulled down
function leafUnder(leafName) {
  return (img, r, k) => {
    const p = painterFor(leafName) || painters.oak_leaves;
    p(img, r, k);
    if (wasmLeafUnder(img)) return;
    for (let q = 0; q < 256; q++) {
      const i = q * 4; if (img[i + 3] < 8) continue;
      const c = mix(shade([img[i], img[i + 1], img[i + 2]], 0.86), COOL, 0.06);
      img[i] = clamp(c[0]); img[i + 1] = clamp(c[1]); img[i + 2] = clamp(c[2]);
    }
  };
}
// fallen needles: rusty dead needles over dark litter with some of the wood's own fresh needles mixed in
const NEEDLE_BROWN = R('#43301f', '#523a26', '#61452c', '#705034', '#7f5b3c');
function needleCarpet(wood) {
  return (img, r) => {
    let fresh = R('#3e5a3a', '#4a6a44', '#577a4e');
    const lp = wood && (painterFor(wood + '_leaves'));
    if (lp) {   // derive the fresh-needle colour from the wood's leaves (larch reads golden, fir blue-green)
      const tmp = new Uint8ClampedArray(1024); lp(tmp, mulberry(seedFromString(wood + '_leaves')));
      let n = 0; const m = [0, 0, 0]; for (let q = 0; q < 256; q++) if (tmp[q * 4 + 3] > 8) { n++; for (let c = 0; c < 3; c++) m[c] += tmp[q * 4 + c]; }
      if (n) fresh = ramp(m.map(v => v / n), 3, 0.86, 1.08);
    }
    const N = vnoise(r, 4);
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) px(img, x, y, NEEDLE_BROWN[N[at(x, y)] > 0.55 ? 1 : 0]);
    const DIRS = [[1, 0], [1, 1], [0, 1], [-1, 1], [1, -1]], needles = [];
    for (let k = 0; k < 46; k++) needles.push([(r() * 16) | 0, (r() * 16) | 0, DIRS[(r() * DIRS.length) | 0], 2 + ((r() * 2) | 0), r() < 0.26]);
    needles.sort((a, b) => a[1] - b[1]);
    for (const [x0, y0, [dx, dy], len, isFresh] of needles) for (let s = 0; s < len; s++) {
      const P = isFresh ? fresh : NEEDLE_BROWN, t = s === len - 1 ? P.length - 1 : Math.min(P.length - 2, 2 + (s & 1));
      pxw(img, x0 + dx * s, y0 + dy * s, P[Math.min(P.length - 1, t)]);
    }
    for (let k = 0; k < 2; k++) { const x = (r() * 16) | 0, y = (r() * 16) | 0; for (let s = 0; s < 4; s++) pxw(img, x + s, y + (s >> 1), hex('#2e2014')); }
  };
}

// ================= VALUABLES: bold, saturated, shiny (Leif: "shiny and attractive, cartoony") =================
// A deliberate exception to the calm palette: anything of value pops (high-contrast 5-tone ramps ending in white,
// crisp outlines, specular glints). Ordinary blocks keep the calm stone/medieval style; ore hosts stay calm so
// the ore pops. VALUABLE[name] wins over every other painter (see painterFor); set USE_VALUABLES[name] = false
// to fall back.
const V = {   // dark .. light .. specular white
  iron: R('#3e3e4c', '#7e7e90', '#bcbccc', '#e6e6f0', '#ffffff'), gold: R('#6e3e04', '#c87c0a', '#ffc21e', '#fff07a', '#ffffff'),
  copper: R('#5e240e', '#b85224', '#ec8044', '#ffb888', '#fff4e6'), ember: R('#34080c', '#86181a', '#d23c26', '#ff8a48', '#ffe6c0'),
  sky: R('#08505e', '#14a6be', '#40e4f2', '#b2fcff', '#ffffff'), verdant: R('#063e1c', '#119838', '#34de5a', '#a6ffb6', '#ffffff'),
  azurite: R('#081664', '#1834c2', '#3a68ff', '#9ab6ff', '#ffffff'), glimmer: R('#400404', '#a40e0e', '#ff2a18', '#ff9c7c', '#ffffff'),
  coal: R('#08080c', '#1c1c24', '#363644', '#76768a', '#d6d6e2'), quartz: R('#8a7c6c', '#d4ccbe', '#f2eee6', '#ffffff', '#ffffff'),
  heart: R('#560a1e', '#bc183e', '#ff466a', '#ffb0c2', '#ffffff'), wood: R('#3e2410', '#7a4c22', '#b07c40', '#d8a868', '#f4d8a8'),
  stone: R('#2e2e36', '#5e5e6a', '#8c8c98', '#b6b6c0', '#e2e2ea'), leather: R('#3e2010', '#7a4424', '#a8663a', '#c88a5a', '#e8b890'),
};
const W1 = [255, 255, 255, 255];
function sprite(rows, rp, extra) {   // digits = ramp index (1 darkest .. 5 white); letters from extra palette
  return (img) => {
    clear(img);
    rows.forEach((row, y) => [...row].forEach((ch, x) => { const c = ch >= '1' && ch <= '5' ? rp[ch - 1] : extra && extra[ch]; if (c) px(img, x, y, c); }));
    finish(img, { edge: false });
  };
}
const sparkle = (img, x, y) => { px(img, x, y, W1); for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const c = get(img, x + dx, y + dy); if (c[3] < 40) px(img, x + dx, y + dy, [255, 255, 255, 170]); } };
// ---- ore (Leif 2026-12-01: "ores must shine beautifully and look natural"): the calm host is kept; each ore has its own
// 5-tone ramp (OREV) and a style. 'metal' = chunky nugget veins (tan-pink iron, warm gold, copper with verdigris),
// 'coal' = glossy black lumps with a blue-white sheen, 'gem' = faceted crystal shards (lit left facet, dark right
// facet, bright tip, one white specular pixel). Every vein is lit top-left, has a dark rim cut into the rock (deeper
// below / right), a rust / oxide stain or glow halo in the host, and one specular pixel; all writes wrap (seamless).
const OREV = {
  iron: R('#2a1e2c', '#7a5450', '#c8a08a', '#f4e6d8', '#ffffff'), gold: V.gold, copper: V.copper,   // 2026-12-03 (Leif: iron ore must shine): cool dark core, wide steel-to-bone value range, white glint

  coal: R('#050507', '#13131a', '#2a2a38', '#5c6486', '#eef2ff'),
};
const METAL_SHAPES = [
  ['.##.', '####', '.###'], ['##.', '###', '.##', '..#'], ['.###', '####', '##..'], ['.##', '###', '###'], ['###.', '####', '.##.'],
  ['##', '###', '.##'], ['.#.', '###', '##.'],
];
const COAL_SHAPES = [['.###.', '#####', '#####', '.###.'], ['.##.', '####', '####', '.##.'], ['###', '####', '.###'], ['##.', '###', '###']];
// crystals: l lit facet, m body, d shadow facet, t bright tip
const GEM_SHAPES = [
  ['.t.', 'lmd', 'lmd', 'lmd', 'ldd'], ['.tm', 'lmd', 'lmd', 'ldd'], ['t.', 'lm', 'ld', '.d'], ['..tm', '.lmd', 'lmd.', 'ldd.'],
  ['.tt.', 'lmmd', 'lmmd', 'lddd'],
];
function valOre(host, rp, o = {}) {
  const style = o.style || (o.gem ? 'gem' : 'metal');
  return (img, r, k) => {
    (painterFor(host) || painters.stone)(img, r, k);
    const pts = [], n = o.n || (style === 'gem' ? 3 : style === 'coal' ? 4 : 4);
    for (let t = 0; pts.length < n && t < 160; t++) { const cx = (r() * 16) | 0, cy = (r() * 16) | 0; if (pts.every(([a, b]) => Math.min(Math.abs(a - cx), 16 - Math.abs(a - cx)) + Math.min(Math.abs(b - cy), 16 - Math.abs(b - cy)) >= 6)) pts.push([cx, cy]); }
    const stain = o.stain;
    for (const [cx, cy] of pts) {
      const set = style === 'gem' ? GEM_SHAPES : style === 'coal' ? COAL_SHAPES : METAL_SHAPES;
      const shape = set[(r() * set.length) | 0], fx = style !== 'gem' && r() < 0.5, H = shape.length, m = new Map();
      shape.forEach((row, y) => [...row].forEach((ch, x) => { if (ch !== '.') m.set(at(cx + (fx ? row.length - 1 - x : x), cy + y), ch); }));
      const has = (x, y) => m.has(at(x, y));
      if (style === 'gem' && r() < 0.8) {   // a small companion shard leaning on the big one
        const ox = cx + (r() < 0.5 ? -2 : 3), oy = cy + 2 + ((r() * 2) | 0);
        for (const [dx, dy, ch] of [[0, 0, 't'], [0, 1, 'l'], [1, 1, 'd'], [0, 2, 'l'], [1, 2, 'd']]) { const q = at(ox + dx, oy + dy); if (!m.has(q)) m.set(q, ch); }
      }
      // halo / stain in the host, then the rim: dark below and right, lighter above and left
      if (stain) for (const q of m.keys()) { const X = q & 15, Y = q >> 4; for (const [dx, dy] of [[1, 1], [0, 1], [1, 0], [-1, 1], [0, 2], [2, 1]]) if (!has(X + dx, Y + dy)) pxw(img, X + dx, Y + dy, mix(get(img, X + dx, Y + dy), stain, 0.28)); }
      for (const q of m.keys()) { const X = q & 15, Y = q >> 4; for (const [dx, dy] of [[1, 0], [0, 1], [-1, 0], [0, -1], [1, 1]]) if (!has(X + dx, Y + dy)) pxw(img, X + dx, Y + dy, mix(shade(rp[0], 0.5), get(img, X + dx, Y + dy), dx < 0 || dy < 0 ? 0.45 : 0.1)); }
      let best = null;
      for (const [q, ch] of m) {
        const X = q & 15, Y = q >> 4, lit = !has(X - 1, Y) || !has(X, Y - 1), dk = !has(X + 1, Y) || !has(X, Y + 1);
        let c;
        if (style === 'gem') c = ch === 't' ? 4 : ch === 'l' ? 3 : ch === 'd' ? 1 : 2;
        else {
          c = lit && !dk ? 3 : dk && !lit ? 1 : 2;
          if (c === 2 && !has(X - 1, Y - 1)) c = 3; else if (c === 2 && !has(X + 1, Y + 1)) c = 1;
          if (!lit && !dk && (X * 7 + Y * 3) % 5 === 0) c = Math.min(3, c + 1);                  // mottled metal surface
          if (style === 'coal' && lit && dk) c = 2;
        }
        if (style === 'gem' && ch === 'd' && !has(X, Y + 1)) c = 0;                                // dark base of the shard
        pxw(img, X, Y, rp[c]);
        if (ch === 't' || (lit && !dk && (!best || X + Y < best[0] + best[1]))) best = best && ch !== 't' ? best : [X, Y];
      }
      if (best) { pxw(img, best[0], best[1], rp[4]); if (style === 'coal') pxw(img, best[0] + 1, best[1], rp[3]); }
      if (style === 'gem') { const tp = [...m].find(([, ch]) => ch === 'l'); if (tp && r() < 0.6) pxw(img, (tp[0] & 15) + 1, (tp[0] >> 4) + 1, rp[3]); }
      if (o.verdi) for (const [q] of m) { const X = q & 15, Y = q >> 4; if (!has(X + 1, Y) && !has(X, Y + 1) && r() < 0.8) pxw(img, X, Y, o.verdi[1]); else if (!has(X + 1, Y + 1) && !has(X, Y + 1) && r() < 0.5) pxw(img, X, Y, o.verdi[0]); }
      if (o.glow) for (const q of m.keys()) { const X = q & 15, Y = q >> 4; if (has(X - 1, Y) && has(X + 1, Y) && has(X, Y - 1) && has(X, Y + 1)) pxw(img, X, Y, rp[4]); }
    }
    // loose flecks of the ore scattered through the rock (dust, never in clumps)
    if (style === 'metal') for (let q = 0, f = 3; q < f; q++) { const x = (r() * 16) | 0, y = (r() * 16) | 0; if (pts.every(([a, b]) => Math.hypot(a - x, b - y) > 4)) { pxw(img, x, y, rp[2]); pxw(img, x + 1, y + 1, shade(rp[0], 0.8)); if (r() < 0.5) pxw(img, x, y - 1 + 0, rp[3]); } }
  };
}
// ---- ingot: chunky bevelled bar, bright top facet, white sheen line and glint
function valIngot(rp) {
  return (img) => {
    clear(img);
    for (let y = 5; y <= 7; y++) { const x0 = 7 - (y - 5) * 2, x1 = 13 - (y - 5); for (let x = x0; x <= x1; x++) px(img, x, y, rp[y === 5 ? 4 : 3]); }
    for (let y = 8; y <= 10; y++) for (let x = 2 + (y === 10 ? 0 : 0); x <= 11; x++) px(img, x, y, rp[x === 2 ? 3 : 2]);
    for (let y = 6; y <= 10; y++) for (let x = 12; x <= 13; x++) if (x - 12 <= 10 - y && y + x >= 18) px(img, x, y, rp[1]);
    px(img, 12, 6, rp[2]); px(img, 13, 5, rp[3]); px(img, 12, 7, rp[1]); px(img, 13, 6, rp[1]);
    for (let x = 2; x <= 11; x++) px(img, x, 11, rp[0]);
    for (const [x, y] of [[10, 5], [9, 6], [8, 7]]) px(img, x, y, W1);                   // sheen line across the top facet
    for (let x = 4; x <= 9; x++) px(img, x, 9, rp[3]);                                   // bevel highlight on the face
    finish(img, { edge: false }); sparkle(img, 13, 3);
  };
}
const valNugget = rp => sprite(['', '', '', '', '', '......44', '.....4543', '....233332', '.....2222', '', '..44', '.45431', '.33332.....44', '..222.....4543', '..........3332', '...........22'], rp);
// ---- gem: faceted crystal with a white table and a sparkle
const valGem = rp => (img) => {
  sprite(['', '', '', '....44444433', '...4555443333', '..44554443332', '..222222222211', '...222332211', '....2233221', '.....22321', '......221', '.......21'], rp)(img);
  sparkle(img, 13, 2);
};
// ---- storage blocks: polished bevel + shine (metals) or a grid of faceted gems (crystals)
function valMetalBlock(rp) {
  return (img) => {
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      const e = Math.min(x, y, 15 - x, 15 - y), d = (x + y) % 16;
      let t = e === 0 ? (x === 15 || y === 15 ? 0 : 4) : e === 1 ? (x === 14 || y === 14 ? 1 : 3) : (d === 5 || d === 6 || d === 12 ? 3 : 2);
      if (e > 1 && (x + y === 9 || x + y === 10)) t = 4;
      px(img, x, y, rp[t]);
    }
    for (const [x, y] of [[3, 3], [12, 3], [3, 12], [12, 12]]) { px(img, x, y, rp[4]); px(img, x + 1, y + 1, rp[1]); }
  };
}
function valGemBlock(rp) {
  return (img) => {
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      const cx = x & 7, cy = y & 7, d = Math.abs(cx - 3.5) + Math.abs(cy - 3.5);
      let t = cx === 7 || cy === 7 ? 0 : d > 3.6 ? 1 : (cx < 4 && cy < 4) ? 3 : (cx >= 4 && cy >= 4) ? 1 : 2;
      if (d <= 1.2) t = 3; px(img, x, y, rp[t]);
    }
    for (const [x, y] of [[2, 2], [10, 2], [2, 10], [10, 10]]) { px(img, x, y, rp[4]); px(img, x + 1, y, rp[3]); }
    for (let k = 0; k < 16; k++) { px(img, k, 0, rp[3]); px(img, 0, k, rp[3]); }
  };
}
// ---- tools and armour with tier colours and a glint
function valTool(kind, head) {
  return (img) => {
    tool(kind, head[2], head)(img);
    const glint = { pickaxe: [7, 1], axe: [6, 1], shovel: [11, 1], sword: [13, 1], hoe: [7, 2] }[kind];
    if (glint && get(img, glint[0], glint[1])[3]) px(img, glint[0], glint[1], W1);
  };
}
function valArmor(slot, rp, chain) {
  return (img) => {
    armor(slot, rp[2], rp)(img);
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      const c = get(img, x, y); if (c[3] < 40 || c[0] + c[1] + c[2] < 120) continue;
      if (chain && (x + y) % 2 === 0) px(img, x, y, rp[1]);
    }
    const g = [[5, 4], [3, 4], [4, 3], [3, 8]][slot]; if (get(img, g[0], g[1])[3] > 40) px(img, g[0], g[1], W1);
  };
}
// ---- food: tasty, glossy
const FOOD = {
  apple: R('#6a0a0a', '#b81616', '#ec3030', '#ff8a7a', '#ffffff'), crust: R('#5a2e0e', '#a0581c', '#d88a34', '#f4bc62', '#fff0c8'),
  meat: R('#3a160a', '#7a3416', '#b05a2a', '#d88a4a', '#ffe0b8'), cream: R('#b0a090', '#e6dccc', '#fff8ee', '#ffffff', '#ffffff'),
};
const LEAF = [hex('#2a6a1a'), hex('#4ab02a')], STEM = hex('#4a2a12');
const appleShape = ['', '.......s', '.......sLL', '....33.s33', '..3344333333', '.334544333332', '.34543333332', '.33433333332', '.3333333332', '..33333322', '...333322', '....3..32'];
const valApple = (rp, glow) => (img) => {
  sprite(appleShape, rp, { s: STEM, L: LEAF[1] })(img);
  if (glow) { sparkle(img, 2, 2); sparkle(img, 13, 12); }
};
const valPotion = liquid => (img) => {
  clear(img); const G = R('#6a8aa8', '#b4d0e6', '#e8f6ff'), Lq = ramp(liquid, 4, 0.55, 1.35);
  for (let y = 5; y < 15; y++) for (let x = 3; x < 13; x++) {
    const d = Math.hypot(x - 7.5, y - 10); if (d > 4.6) continue;
    px(img, x, y, d > 4 ? G[x + y < 18 ? 2 : 0] : y < 8 ? alpha(G[1], 180) : Lq[Math.min(3, Math.max(0, Math.round(2.6 - (d / 4) * 1.4 - (x + y - 17) * 0.12)))]);
  }
  for (let y = 2; y < 6; y++) { px(img, 7, y, G[2]); px(img, 8, y, G[0]); }
  px(img, 7, 1, hex('#a8763a')); px(img, 8, 1, hex('#7a4e22')); px(img, 7, 2, hex('#c8955a')); px(img, 8, 2, hex('#8a5a2a'));
  px(img, 5, 9, W1); px(img, 5, 10, W1); px(img, 6, 8, [255, 255, 255, 200]);
  finish(img, { edge: false });
};
export const USE_VALUABLES = {};
export const VALUABLE = {
  // ores (hosts stay calm)
  ...Object.fromEntries([['', 'stone'], ['dusk_', 'duskstone'], ['deep_', 'gloomrock']].flatMap(([p, host]) => [
    [p + 'coal_ore', valOre(host, OREV.coal, { style: 'coal', n: 4 })], [p + 'iron_ore', valOre(host, OREV.iron, { stain: [170, 96, 64] })], [p + 'gold_ore', valOre(host, OREV.gold, { stain: [190, 130, 40] })],
    [p + 'copper_ore', (i, r, k) => { valOre(host, OREV.copper, { n: 4, verdi: R('#2a8a72', '#4cc8a6') })(i, r, k); }],
    [p + 'azurite_ore', valOre(host, V.azurite, { gem: true })], [p + 'skycrystal_ore', valOre(host, V.sky, { gem: true })],
    [p + 'verdant_ore', valOre(host, V.verdant, { gem: true })], [p + 'glimmer_ore', valOre(host, V.glimmer, { glow: true })],
  ])),
  cinder_gold_ore: valOre('cinderstone', V.gold), ember_quartz_ore: valOre('cinderstone', V.quartz, { gem: true }), heartstone_ore: valOre('umbral_stone', V.heart, { gem: true }),
  // ingots, nuggets, gems, raw
  item_iron_ingot: valIngot(V.iron), item_gold_ingot: valIngot(V.gold), item_copper_ingot: valIngot(V.copper), item_embersteel_ingot: valIngot(V.ember),
  item_iron_nugget: valNugget(V.iron), item_gold_nugget: valNugget(V.gold), item_copper_nugget: valNugget(V.copper),
  item_skycrystal: valGem(V.sky), item_verdant_gem: valGem(V.verdant), item_azurite: valGem(V.azurite), item_ember_quartz: valGem(V.quartz), item_tide_scale: valGem(R('#0a4a44', '#16a090', '#3ae0c4', '#b0fff0', '#ffffff')),
  item_glimmer_dust: (img) => { sprite(['', '', '', '', '', '', '.......4', '......545', '.....33433', '...3343343343', '..23332433332', '.2222223222221', '..11111111111'], V.glimmer)(img); sparkle(img, 4, 5); sparkle(img, 12, 6); },
  item_coal: sprite(['', '', '', '.....44', '....4553', '...445333', '..4453333322', '..33333333222', '.233333322221', '.22223322221', '..2222222211', '...11111111'], V.coal),
  item_raw_iron: rawLump(V.iron.slice(0, 4)), item_raw_gold: rawLump(V.gold.slice(0, 4)), item_raw_copper: rawLump(V.copper.slice(0, 4), true),
  // storage blocks
  iron_block: valMetalBlock(V.iron), gold_block: valMetalBlock(V.gold), copper_block: valMetalBlock(V.copper), embersteel_block: valMetalBlock(V.ember),
  skycrystal_block: valGemBlock(V.sky), verdant_block: valGemBlock(V.verdant), azurite_block: valGemBlock(V.azurite),
  glimmer_block: (img) => { valGemBlock(V.glimmer)(img); for (const [x, y] of [[3, 3], [11, 3], [3, 11], [11, 11]]) px(img, x, y, W1); },
  coal_block: valGemBlock(V.coal),
  // tools: tiers 0 wood, 1 stone, 2 iron, 3 skycrystal; golden and embersteel sets
  ...Object.fromEntries(['pickaxe', 'axe', 'shovel', 'sword', 'hoe'].flatMap(kd => [
    ...[V.wood, V.stone, V.iron, V.sky].map((rp, t) => [`tool_${kd}_${t}`, valTool(kd, rp)]),
    [`item_golden_${kd}`, valTool(kd, V.gold)], [`item_embersteel_${kd}`, valTool(kd, V.ember)],
  ])),
  // armour: armor_<slot>_0 iron, _1 skycrystal; golden, embersteel, leather, chain
  ...Object.fromEntries(['helmet', 'chestplate', 'leggings', 'boots'].flatMap((sl, s) => [
    [`armor_${s}_0`, valArmor(s, V.iron)], [`armor_${s}_1`, valArmor(s, V.sky)], [`item_golden_${sl}`, valArmor(s, V.gold)],
    [`item_embersteel_${sl}`, valArmor(s, V.ember)], [`item_leather_${sl}`, valArmor(s, V.leather)], [`item_chain_${sl}`, valArmor(s, V.iron, true)],
  ])),
  // food
  item_apple: valApple(FOOD.apple), item_golden_apple: valApple(V.gold, true),
  item_golden_carrot: (img) => { sprite(['', '', '..........LL', '.........LsL', '........345', '.......3454', '......34543', '.....34543', '....34543', '...3443', '..343', '..33', '.2'], V.gold, { L: LEAF[1], s: LEAF[0] })(img); sparkle(img, 3, 4); sparkle(img, 12, 9); },
  item_bread: sprite(['', '', '', '', '', '.....3333333', '...33455445433', '..3445544554443', '..3444444444443', '..2333333333332', '...22222222222', '....111111111'], FOOD.crust),
  item_cooked_meat: sprite(['', '', '', '....33333', '..334554433', '.33455444333', '.3444444443332', '.34ff4444f3332', '.344444444333.', '..222222222211', '...11111111'], FOOD.meat, { f: hex('#f4d8b0') }),
  item_cooked_chicken: sprite(['', '', '...3333', '..345543', '.34554443', '.344444433', '.3444444432', '..33444443322', '...223333222.ww', '.....22222..www', '..........wwww', '.........ww..w'], FOOD.crust, { w: hex('#f4ece0') }),
  item_cooked_bacon: sprite(['', '', '', '', '...33333333333', '..3fff4444fff43', '..44444fff44443', '..3fff4444fff43', '..22222222222', '', ''], FOOD.meat, { f: hex('#f6d6c0') }),
  item_cookie: sprite(['', '', '', '....333333', '...34455443', '..3455c4c443', '..344c44444c3', '..3c4444c4443', '..3444c44443', '...234444c32', '....2222222', '.....11111'], FOOD.crust, { c: hex('#3a1e0e') }),
  item_pumpkin_pie: sprite(['', '', '', '', '....ccccccccc', '..ccooooooooocc', '.cooOOOOooooooc', '.cooooooooooooc', '.c222222222222c', '..1111111111111'], FOOD.crust, { c: FOOD.crust[3], o: hex('#e08420'), O: hex('#ffb850') }),
  item_apple_pie_slice: sprite(['', '', '', '', '........cc', '......ccooc', '....ccoOoooc', '..ccooooooooc', '.c3333333333c', '.c22222222222', '..1111111111'], FOOD.crust, { c: FOOD.crust[3], o: hex('#e0b060'), O: hex('#fff0a8') }),
  item_berry_pie_slice: sprite(['', '', '', '', '........cc', '......ccbbc', '....ccbBbbbc', '..ccbbbbbbbbc', '.c3333333333c', '.c22222222222', '..1111111111'], FOOD.crust, { c: FOOD.crust[3], b: hex('#8a1a4a'), B: hex('#e04a8a') }),
  cake_top: (img) => { for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) px(img, x, y, FOOD.cream[(x + y) % 7 === 0 ? 1 : x === 0 || y === 0 ? 3 : 2]); for (const [x, y] of [[4, 4], [11, 4], [4, 11], [11, 11], [7, 7]]) { px(img, x, y, hex('#e01a2a')); px(img, x + 1, y, hex('#a00e1a')); px(img, x, y - 1, W1); } },
  cake_side: (img) => { for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) px(img, x, y, y < 3 ? FOOD.cream[y === 0 ? 3 : 2] : y === 3 ? FOOD.cream[(x & 1) ? 2 : 1] : y === 8 ? hex('#e01a2a') : y > 13 ? FOOD.crust[1] : FOOD.crust[y === 4 || y === 9 ? 3 : 2]); },
  cake_bottom: (img) => { for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) px(img, x, y, FOOD.crust[(x * 3 + y) % 5 === 0 ? 1 : 2]); },
  // potions: glossy glass, bright liquid
  item_potion: valPotion(hex('#e0308a')), item_splash_potion: valPotion(hex('#3a78ff')), item_lingering_potion: valPotion(hex('#9a3ae0')),
  item_glass_flask: (img) => { valPotion(hex('#c8e0f0'))(img); for (let y = 8; y < 15; y++) for (let x = 4; x < 12; x++) { const c = get(img, x, y); if (c[3] === 255 && Math.hypot(x - 7.5, y - 10) < 4) px(img, x, y, [210, 232, 248, 120]); } },
  item_honey_bottle: valPotion(hex('#f0a020')),
  // coins, books, relics
  item_old_coin: (img) => { sprite(['', '', '', '', '.....44444', '....4555443', '...44433333', '...4433c3332', '...4433c3332', '...3333c3322', '....3333322', '.....22222'], V.gold, { c: V.gold[1] })(img); sparkle(img, 12, 3); },
  item_book: sprite(['', '', '...gbbbbbbbbg', '..gbbbbbbbbbbg', '..bb44444444bb', '..bb4bbbbbb4bb', '..bb4b5555b4bb', '..bb4bbbbbb4bb', '..bb44444444bb', '..bbbbbbbbbbbb', '..ppppppppppp', '..gbbbbbbbbbg'], V.gold, { b: hex('#8a1e1e'), p: hex('#f4ecd8'), g: V.gold[2] }),
  item_enchanted_book: (img) => { sprite(['', '', '...gbbbbbbbbg', '..gbbbbbbbbbbg', '..bb44444444bb', '..bb4bbbbbb4bb', '..bb4b5555b4bb', '..bb4bbbbbb4bb', '..bb44444444bb', '..bbbbbbbbbbbb', '..ppppppppppp', '..gbbbbbbbbbg'], V.gold, { b: hex('#5a2a9a'), p: hex('#f4ecd8'), g: hex('#c8a0ff') })(img); sparkle(img, 1, 1); sparkle(img, 14, 9); sparkle(img, 13, 2); },
  item_lens_shard: (img) => { sprite(['', '', '........33', '.......3553', '......35543', '.....354432', '....35443', '...3443', '..3432', '..332', '..2'], V.sky)(img); sparkle(img, 13, 1); },
  item_heartstone: valGem(V.heart), item_heart_of_dawn: (img) => { valGem(V.gold)(img); sparkle(img, 2, 3); },
};
// ================= LEAVES: clusters of individual leaves with real gaps (cutout) =================
// Two layers per tile: dark inner leaves (depth), then lit outer leaves; stamping stops near 66% coverage so
// ~34% of the tile is see-through. Shapes per family; tinted woods stay neutral (biome tint), others keep the
// hue their family painter gives them. Wraps at 16 so canopies tile seamlessly. LEAF_KIT.on = false disables.
export const LEAF_KIT = { on: true };   // set LEAF_KIT.on = false to use the family painters again
const LEAF_STYLE = {
  oak: 'broad', canopy: 'broad', elder: 'broad', duskwood: 'broad', amberwood: 'broad', gloam: 'glow', veil: 'broad', beech: 'broad', linden: 'broad',
  mahogany: 'broad', kapok: 'broad', mangrove: 'broad', bottlewood: 'broad', acacia: 'small', maple: 'maple',
  birch: 'small', aspen: 'small', frostbirch: 'small', pine: 'needle', fir: 'needle', larch: 'needle', juniper: 'scale',
  palm: 'frond', willow: 'frond', cherry: 'blossom', jacaranda: 'blossom', moonpetal: 'blossom',
  glimmerwood: 'glow', prism: 'glow', emberheart: 'glow', crystalbark: 'shard',
};
const BLOSSOM = { cherry: R('#c8608a', '#f4a8c8', '#ffe4f0'), jacaranda: R('#6a48b0', '#a878e0', '#e4d0ff'), moonpetal: R('#9aa8d8', '#dce4ff', '#ffffff') };
const LEAF_FIXED = { amberwood: '#c08a2c', gloam: '#3a9aae', veil: '#9466cc' };
const LEAF_SPRITES = {
  broad: [['.33.', '3322', '3221', '.21.'], ['.3.', '332', '321', '.1.'], ['33.', '3221', '.21']],
  maple: [['.3.', '323', '3221', '.1.'], ['3.3', '322', '.21']],
  small: [['32', '21'], ['3', '2'], ['.3', '32', '1.']],
  blossom: [['.33.', '3322', '3221', '.21.'], ['.3.', '332', '321']],
  glow: [['.33.', '3322', '3221', '.21.'], ['33', '21']],
  shard: [['.3.', '332', '321', '.1.']],
};
const LEAF_COL_CACHE = new Map();
function leafColour(base, wood) {
  if (TINT_PLAN[base]) return null;                       // tinted family: neutral base
  if (LEAF_FIXED[wood]) return hex(LEAF_FIXED[wood]);
  if (LEAF_COL_CACHE.has(base)) return LEAF_COL_CACHE.get(base);
  const p = painters[base]; if (!p) return hex('#4a8a3a');
  const tmp = new Uint8ClampedArray(1024); p(tmp, mulberry(seedFromString(base)));
  const m = [0, 0, 0]; let n = 0;
  for (let q = 0; q < 256; q++) if (tmp[q * 4 + 3] > 40) { const c = [tmp[q * 4], tmp[q * 4 + 1], tmp[q * 4 + 2]]; if (BLOSSOM[wood] && c[0] > c[1] + 30) continue; n++; for (let k = 0; k < 3; k++) m[k] += c[k]; }
  const out = n ? m.map(v => v / n) : hex('#4a8a3a');
  LEAF_COL_CACHE.set(base, out);
  return out;
}
function leafKit(base) {
  // Leif 2026-11-28 ("leaves look opaque / repeating; rethink the leaf artwork"): a tile is a few bunches of leaf
  // sprites, each bunch lit from above (light tones on top, dark below), with two or three real sky-gaps grouped
  // into clumps rather than scattered pinholes; coverage ~0.62. Every variant (name#k) is another tile.
  const wood = base.replace(/_leaves(_\d+)?$/, ''), style = LEAF_STYLE[wood] || 'broad';
  return (img, r) => {
    const col = leafColour(base, wood);
    const base5 = col ? ramp(col, 5, 0.58, 1.22) : (wood === 'birch' ? N_LEAF_LIGHT : wood === 'pine' || wood === 'elder' || wood === 'duskwood' ? N_LEAF_DARK : N_LEAF);
    // (R358 "why is it so black? the foliage", R317 "little contrast between the logs and the leaves") the shadow tones
    // are lifted toward the body of the leaf and the tips are brighter: no near-black seams, leaves stand off the bark
    const toward = (a, b, t) => [0, 1, 2].map(c => Math.round(a[c] + (b[c] - a[c]) * t)).concat(255);
    const rp = [toward(base5[0], base5[1], 0.8), toward(base5[1], base5[2], 0.4), base5[2], base5[3], toward(base5[4], [255, 255, 215], 0.12)];
    if (wasmLeafKit(img, r, style, rp, BLOSSOM[wood])) return;
    clear(img);
    // sky gaps: 2-3 clumps (toroidal), an irregular radius each
    const gaps = []; for (let k = 0, n = 1 + (r() < 0.6 ? 1 : 0); k < n; k++) gaps.push([r() * 16, r() * 16, 1.1 + r() * 1.0, r() * 6.283]);   // fewer, smaller sky gaps: coherent leaf masses (Leif 2026-11-29: "so noisy trees")
    const open = new Uint8Array(256);
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) for (const [gx, gy, gr, ga] of gaps) {
      let dx = x + 0.5 - gx; dx -= Math.round(dx / 16) * 16; let dy = y + 0.5 - gy; dy -= Math.round(dy / 16) * 16;
      if (Math.hypot(dx, dy) < gr + 0.6 * Math.sin(Math.atan2(dy, dx) * 2 + ga)) { open[at(x, y)] = 1; break; }
    }
    let filled = 0; const cov = () => filled / 256;
    const put = (x, y, c) => { x &= 15; y &= 15; const i = at(x, y); if (open[i]) return; if (!img[i * 4 + 3]) filled++; px(img, x, y, c); };
    const needle = style === 'needle' || style === 'scale', frond = style === 'frond';
    const spray = (x0, y0, tone) => {   // needle / scale spray: a short twig with paired needles, light tips
      const dx = r() < 0.5 ? 1 : -1, len = 3 + ((r() * 3) | 0);
      for (let q = 0; q < len; q++) {
        const x = x0 + q * dx, y = y0 + (q >> 1);
        put(x, y, tone[0]);
        if (style === 'needle') { put(x, y - 1, tone[q & 1 ? 1 : 2]); if (q % 2) put(x, y + 1, tone[1]); } else put(x + 1, y, tone[q & 1 ? 1 : 2]);
      }
      if (r() < 0.4) put(x0 + len * dx, y0 + (len >> 1), rp[4]);
    };
    const leaf = (x0, y0, tone) => {   // one leaf sprite, mirrored / transposed at random
      const set = LEAF_SPRITES[style] || LEAF_SPRITES.broad, spr = set[(r() * set.length) | 0], fx = r() < 0.5, tr = r() < 0.5;
      spr.forEach((row, y) => [...row].forEach((ch, x) => {
        if (ch === '.') return;
        let X = fx ? row.length - 1 - x : x, Y = y; if (tr) [X, Y] = [Y, X];
        put(x0 + X, y0 + Y, tone[3 - (+ch)]);
      }));
    };
    const frondRib = (x0, y0, tone) => { let x = x0, y = y0; const dx = r() < 0.5 ? 1 : -1; for (let q = 0; q < 7; q++) { put(x, y, tone[1]); if (q % 2 === 0) { put(x, y - 1, tone[2]); put(x, y + 1, tone[0]); } x += dx; if (q > 3) y++; } };
    // Art direction 2026-11-29 (Leif: "tree textures horrible ... not artistic"): broadleaf canopies are painted as a few
    // big round leaf clumps, each lit like a ball from the top-left (bright crown, mid body, deep cool underside) with a
    // scalloped leafy edge and a dark seam where clumps overlap: readable masses with clear light / dark clusters, not
    // confetti. Small-leaf woods (birch, aspen) get smaller clumps; needles and fronds keep their sprays below.
    if (!needle && !frond) {
      const small = style === 'small', nb = small ? 11 : 8, R0 = small ? 2.6 : 3.6, R1 = small ? 3.4 : 4.8;
      const bl = []; for (let k = 0; k < nb; k++) bl.push([r() * 16, r() * 16, R0 + r() * (R1 - R0), r() * 6.283, 4 + ((r() * 3) | 0)]);
      bl.sort((a, b) => a[1] - b[1]);                           // lower clumps in front
      const own = new Int8Array(256).fill(-1), sh = new Float32Array(256);
      bl.forEach(([bx, by, br, ph, lobes], j) => {
        for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
          let dx = x + 0.5 - bx; dx -= Math.round(dx / 16) * 16; let dy = y + 0.5 - by; dy -= Math.round(dy / 16) * 16;
          const d = Math.hypot(dx, dy), R = br + 0.75 * Math.sin(Math.atan2(dy, dx) * lobes + ph);
          if (d > R) continue;
          own[at(x, y)] = j; sh[at(x, y)] = (-(dx * 0.62 + dy * 0.78) / R) * 0.5 + 0.5 - (d / R > 0.82 ? 0.18 : 0);   // ball light + darker rim
        }
      });
      for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
        const i = at(x, y), j = own[i]; if (j < 0) continue;
        // seam: a pixel whose upper / left neighbour belongs to a clump in front of it is in that clump's shadow
        const up = own[at(x, y - 1)], lf = own[at(x - 1, y)], under = (up >= 0 && up !== j && up > j) || (lf >= 0 && lf !== j && lf > j);
        let t = sh[i]; if (under) t -= 0.35;
        const k = t > 0.8 ? 4 : t > 0.58 ? 3 : t > 0.36 ? 2 : t > 0.16 ? 1 : 0;
        put(x, y, rp[k]);
      }
      // leaf glints on each crown and a few dark leaf notches inside the bodies, so the clump reads as leaves
      for (const [bx, by, br] of bl) {
        for (let q = 0; q < 2; q++) { const x = Math.round(bx - br * 0.35 + (r() - 0.5) * 2), y = Math.round(by - br * 0.45 + (r() - 0.5) * 1.5); if (img[at(x & 15, y & 15) * 4 + 3]) { put(x, y, rp[4]); if (r() < 0.6) put(x + 1, y, rp[3]); } }
        for (let q = 0; q < 2; q++) { const x = Math.round(bx + (r() - 0.3) * br), y = Math.round(by + (r() - 0.2) * br * 0.8); if (img[at(x & 15, y & 15) * 4 + 3]) { put(x, y, rp[1]); put(x + 1, y + 1, rp[0]); } }
      }
    }
    // back layer: the shaded depth of the canopy
    const back = [rp[0], rp[0], rp[1], rp[1]];
    if (needle || frond) for (let g = 0; cov() < 0.38 && g < 400; g++) { const x = (r() * 16) | 0, y = (r() * 16) | 0; needle ? spray(x, y, back) : frond ? frondRib(x, y, back) : leaf(x, y, back); }
    // bunches: 3-5 sprites round a centre; the top of the bunch catches the light, the bottom sits in shade
    if (needle || frond) for (let g = 0; cov() < 0.72 && g < 100; g++) {
      const cx = r() * 16, cy = r() * 16, n = 3 + ((r() * 3) | 0);
      for (let q = 0; q < n; q++) {
        const a = r() * 6.283, d = r() * 2.4, x = Math.round(cx + Math.cos(a) * d), y = Math.round(cy + Math.sin(a) * d * 0.8);
        const up = y < cy - 0.4, down = y > cy + 1.2;
        const tone = up ? [rp[2], rp[3], rp[4], rp[4]] : down ? [rp[0], rp[1], rp[2], rp[2]] : [rp[1], rp[2], rp[3], rp[3]];
        needle ? spray(x, y, tone) : frond ? frondRib(x, y, tone) : leaf(x, y, tone);
      }
      if (!needle && r() < 0.6) put(Math.round(cx), Math.round(cy - 2), rp[4]);   // a sunlit tip on the crown of the bunch
    }
    if (style === 'blossom') { const B = BLOSSOM[wood]; for (let k = 0; k < 5; k++) { const x = (r() * 16) | 0, y = (r() * 16) | 0; put(x, y - 1, B[1]); put(x - 1, y, B[1]); put(x + 1, y, B[0]); put(x, y + 1, B[0]); put(x, y, B[2]); } }
    if (style === 'glow') { const g = mix(rp[4], [255, 255, 255], 0.5); for (let k = 0; k < 6; k++) put((r() * 16) | 0, (r() * 16) | 0, g); }
    if (style === 'shard') for (let k = 0; k < 5; k++) { const x = (r() * 16) | 0, y = (r() * 16) | 0; put(x, y, [230, 250, 255, 255]); put(x, y + 1, rp[3]); put(x, y + 2, rp[2]); }
  };
}

const valuableFor = base => USE_VALUABLES[base] !== false && VALUABLE[base];

export function addPainter(name, fn) { painters[name] = fn; LEAF_COL_CACHE.delete(name); }

export const ATLAS_CACHE_VER = 2;
// Deterministic 64-bit FNV-1a fingerprint covering all inputs that affect synthesized atlas pixels.
export function atlasFingerprint(packBaked = false) {
  let h1 = 0x811c9dc5, h2 = 0x9e3779b9;
  const mixInt = (v) => {
    h1 = Math.imul(h1 ^ (v & 0xffff), 0x01000193);
    h2 = Math.imul(h2 ^ ((v >>> 16) ^ (v & 0xff)), 0x85ebca6b);
  };
  const mixStr = (s) => {
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i);
      h1 = Math.imul(h1 ^ c, 0x01000193);
      h2 = Math.imul(h2 ^ (c + i), 0x85ebca6b);
    }
    mixInt(0xff);
  };
  mixInt(ATLAS_CACHE_VER); mixInt(TILE); mixInt(COLS); mixInt(atlasRows());
  mixInt(TEX.names.length);
  mixInt(ICON_VIBRANCE.on ? 1 : 0);
  mixInt(Math.round(ICON_VIBRANCE.sat * 1000));
  mixInt(Math.round(ICON_VIBRANCE.con * 1000));
  mixInt(LEAF_KIT.on ? 1 : 0);
  mixInt(packBaked ? 1 : 0);
  for (let i = 0; i < TEX.names.length; i++) mixStr(TEX.names[i]);
  for (const k in TILE_OVERRIDE) { mixStr('ov:' + k); }
  for (const k in USE_VALUABLES) { if (USE_VALUABLES[k] === false) mixStr('nv:' + k); }
  for (const k in TILE_SOURCE) { if (TILE_SOURCE[k] === 'proc') mixStr('pr:' + k); }
  return ((h1 >>> 0).toString(16).padStart(8, '0')) + ((h2 >>> 0).toString(16).padStart(8, '0'));
}

// Paints every registered texture name into the atlas canvas; returns the canvas.
// When `cached` ({ width, height, data, packBaked, asked }) is supplied from IndexedDB (ew-atlas-cache),
// blits the cached RGBA buffer directly without re-running 3,437 procedural tile painters.
export function buildAtlas(canvas, cached = null) {
  const rows = Math.ceil(TEX.names.length / COLS) || 1;
  canvas = canvas || document.createElement('canvas');
  canvas.width = COLS * TILE; canvas.height = Math.max(rows, atlasRows()) * TILE;
  const ctx = canvas.getContext('2d');
  const full = ctx.createImageData(canvas.width, canvas.height);
  const dst = full.data, stride = canvas.width * 4, tileBytes = TILE * 4;
  SOLID_ONLY = solidOnlyTiles(); ICON_ONLY = iconOnlyTiles(); ICON_STYLED.clear();
  if (cached && cached.data && cached.width === canvas.width && cached.height === canvas.height && cached.data.byteLength === dst.byteLength) {
    dst.set(cached.data);
    if (ICON_VIBRANCE.on && ICON_ONLY.size) {
      for (let k = 0; k < TEX.names.length; k++) {
        const n = TEX.names[k], hashAt = n.indexOf('#'), base = hashAt > 0 ? n.slice(0, hashAt) : n;
        if (!SOLID_ONLY.has(base) && ICON_ONLY.has(base)) ICON_STYLED.add(base);
      }
    }
    ctx.putImageData(full, 0, 0);
    canvas.ewAtlasData = dst;
    canvas.ewPackBaked = !!cached.packBaked;
    canvas.ewPackAsked = cached.packBaked ? null : (cached.asked || null);
    canvas.ewFromCache = true;
    return canvas;
  }
  const tileImg = new Uint8ClampedArray(1024);
  const asked = packLoad?.done ? null : new Array(TEX.names.length);   // before the pack lands: which names each tile's painter consulted
  for (let k = 0; k < TEX.names.length; k++) {
    const n = TEX.names[k];
    if (asked) { ASKED_ARR = asked; ASKED_K = k; }
    try {
      paintTileData(tileImg, n, k);
      const bx = (k % COLS) * tileBytes, by = Math.floor(k / COLS) * TILE;
      for (let y = 0; y < TILE; y++) dst.set(tileImg.subarray(y * tileBytes, (y + 1) * tileBytes), (by + y) * stride + bx);
    } finally { ASKED_ARR = null; ASKED_K = -1; }
  }
  ctx.putImageData(full, 0, 0);
  canvas.ewAtlasData = dst;
  canvas.ewPackBaked = !!packLoad?.done;
  canvas.ewPackAsked = asked;
  canvas.ewFromCache = false;
  return canvas;
}
// after loadTexturePack(): redraw the tiles of an atlas built before the pack landed that the pack changes.
// Returns how many tiles were redrawn (0: nothing to do).
export function repaintPack(canvas) {
  const asked = canvas?.ewPackAsked; if (!asked || !packLoad?.done) return 0;
  canvas.ewPackAsked = null;
  const ctx = canvas.getContext('2d'), id = ctx.createImageData(16, 16);
  const dst = canvas.ewAtlasData, stride = canvas.width * 4, tileBytes = TILE * 4;
  SOLID_ONLY = solidOnlyTiles(); ICON_ONLY = iconOnlyTiles();
  let n = 0;
  for (let k = 0; k < TEX.names.length; k++) {
    const a = asked[k];
    if (!a) continue;   // a tile registered after that atlas: the next full build paints it
    let hit = false;
    if (typeof a === 'string') { hit = TILE_SOURCE[a] === 'pack' && !!PACK_TILES[a]; }
    else { for (let i = 0; i < a.length; i++) if (TILE_SOURCE[a[i]] === 'pack' && PACK_TILES[a[i]]) { hit = true; break; } }
    if (hit) {
      paintTile(ctx, id, TEX.names[k], k);
      if (dst) {
        const bx = (k % COLS) * tileBytes, by = Math.floor(k / COLS) * TILE;
        for (let y = 0; y < TILE; y++) dst.set(id.data.subarray(y * tileBytes, (y + 1) * tileBytes), (by + y) * stride + bx);
      }
      n++;
    }
  }
  canvas.ewPackBaked = true;
  return n;
}
// x-ray guard: a tile drawn only on opaque blocks must have no see-through pixels (an opaque block culls the
// faces behind it, so a hole shows the void). Holes are filled with a shadowed tone of the tile itself.
let SOLID_ONLY = new Set();
function solidOnlyTiles() {
  const op = new Set(), non = new Set();
  for (let i = 0; i < BLOCKS.length; i++) {
    const d = BLOCKS[i]; if (!d || !d.tiles) continue;
    const t = d.tiles, target = d.opaque ? op : non;
    if (t.top != null) target.add(TEX.names[t.top]);
    if (t.bottom != null) target.add(TEX.names[t.bottom]);
    if (t.side != null) target.add(TEX.names[t.side]);
    if (t.front != null) target.add(TEX.names[t.front]);
  }
  for (const n of non) op.delete(n);
  return op;
}
function sealAlpha(img) {
  if (wasmSealAlpha(img)) return;
  const m = [0, 0, 0]; let n = 0;
  for (let i = 0; i < 1024; i += 4) if (img[i + 3] >= 250) { n++; m[0] += img[i]; m[1] += img[i + 1]; m[2] += img[i + 2]; }
  const f = n ? m.map(v => v / n * 0.55) : [40, 36, 34];
  for (let i = 0; i < 1024; i += 4) { const a = img[i + 3] / 255; if (a >= 1) continue; for (let c = 0; c < 3; c++) img[i + c] = img[i + c] * a + f[c] * (1 - a); img[i + 3] = 255; }
}
export const alphaSealed = () => SOLID_ONLY;

// ---- icon vibrance (Leif: "the UI and icons need to look and feel more vibrant") ----
// Tiles that are only item icons (never a block face) get one bake-time pass: saturation lift (muted colours more
// than vivid ones), mid-tone contrast, warm top-left highlights, cool lower-right shading and a crisp hue-tinted
// dark outline where the icon has none. Valuables are already styled. ICON_STYLED lists every tile that left the
// atlas styled, so a renderer-side icon post-process must skip those (no double outline / saturation).
export const ICON_VIBRANCE = { on: true, sat: 1, con: 1 };   // colour (saturation/contrast) is left to ui.js vividPixels; the bake adds form only
export const ICON_STYLED = new Set();
let ICON_ONLY = new Set();
function iconOnlyTiles() {
  const face = new Set();
  for (let i = 0; i < BLOCKS.length; i++) {
    const d = BLOCKS[i]; if (!d || !d.tiles) continue;
    const t = d.tiles;
    if (t.top != null) face.add(TEX.names[t.top]);
    if (t.bottom != null) face.add(TEX.names[t.bottom]);
    if (t.side != null) face.add(TEX.names[t.side]);
    if (t.front != null) face.add(TEX.names[t.front]);
  }
  const out = new Set();
  for (const k in ITEMS) { const d = ITEMS[k]; if (d && d.icon != null) { const n = TEX.names[d.icon]; if (n && !face.has(n)) out.add(n); } }
  return out;
}
const lum = (r, g, b) => 0.3 * r + 0.59 * g + 0.11 * b;
function iconVibrance(img) {
  if (wasmIconVibrance(img, ICON_VIBRANCE.sat, ICON_VIBRANCE.con)) return;
  const a = (x, y) => x >= 0 && y >= 0 && x < 16 && y < 16 && img[((y << 4) | x) * 4 + 3] > 40;
  let sprite = false; for (let i = 3; i < 1024; i += 4) if (img[i] < 40) { sprite = true; break; }
  // colour: saturation (more for muted pixels) and mid-tone contrast
  for (let i = 0; i < 1024; i += 4) {
    if (img[i + 3] < 40) continue;
    const c = [img[i], img[i + 1], img[i + 2]], L = lum(...c), s0 = (Math.max(...c) - Math.min(...c)) / 255;
    const k = 1 + (ICON_VIBRANCE.sat - 1) * (1.2 - s0);
    const L2 = 128 + (L - 128) * ICON_VIBRANCE.con;
    for (let j = 0; j < 3; j++) img[i + j] = clamp(L2 + (c[j] - L) * k);
  }
  if (!sprite) return;
  // has it an outline already? (most silhouette pixels next to a hole are dark)
  let edge = 0, dark = 0;
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    if (!a(x, y)) continue;
    if (!a(x - 1, y) || !a(x + 1, y) || !a(x, y - 1) || !a(x, y + 1)) { edge++; const i = ((y << 4) | x) * 4; if (lum(img[i], img[i + 1], img[i + 2]) < 60) dark++; }
  }
  const outlined = edge && dark / edge > 0.55;
  // light: warm highlight on the lit rim, cool shade on the far rim (inside the outline when there is one)
  const src = new Uint8ClampedArray(img);
  const sa = (x, y) => x >= 0 && y >= 0 && x < 16 && y < 16 && src[((y << 4) | x) * 4 + 3] > 40 && lum(src[((y << 4) | x) * 4], src[((y << 4) | x) * 4 + 1], src[((y << 4) | x) * 4 + 2]) >= (outlined ? 60 : 0);
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    if (!sa(x, y)) continue; const i = ((y << 4) | x) * 4, c = [src[i], src[i + 1], src[i + 2]];
    let o = null;
    if (!sa(x - 1, y) || !sa(x, y - 1)) o = mix(shade(c, 1.18), WARM, 0.14); else if (!sa(x + 1, y) || !sa(x, y + 1)) o = mix(shade(c, 0.8), COOL, 0.1);
    if (o) { img[i] = clamp(o[0]); img[i + 1] = clamp(o[1]); img[i + 2] = clamp(o[2]); }
  }
  if (!outlined) finish(img, { edge: false });
}
function paintTileData(img, n, k) {
  img.fill(255);
  const r = mulberry(seedFromString(n));
  const hashAt = n.indexOf('#'), base = hashAt > 0 ? n.slice(0, hashAt) : n, vk = hashAt > 0 ? +n.slice(hashAt + 1) : 0;
  const p = painterFor(n);
  const info = VINFO[base], feats = FEATURES[base];
  if (p) {
    p(img, r, vk);
    if (info && feats && vk >= info.n - info.feat) feats[(vk - (info.n - info.feat)) % feats.length](img, r);
  } else noisy(img, r, [(seedFromString(n) & 255), (seedFromString(n) >> 8) & 255, (seedFromString(n) >> 16) & 255, 255], 0.2);
  if (SOLID_ONLY.has(base)) sealAlpha(img);
  else if (ICON_VIBRANCE.on && ICON_ONLY.has(base)) { if (!valuableFor(base)) iconVibrance(img); ICON_STYLED.add(base); }
}
function paintTile(ctx, id, n, k) {
  paintTileData(id.data, n, k);
  ctx.putImageData(id, (k % COLS) * TILE, Math.floor(k / COLS) * TILE);
}
function noisy(img, r, base, v = 0.12) {
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) px(img, x, y, shade(base, 1 - v + r() * v * 2));
}
export function tileUV(t) {
  return [(t % COLS) / COLS, Math.floor(t / COLS)];
}
