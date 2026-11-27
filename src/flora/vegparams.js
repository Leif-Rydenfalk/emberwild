// Per-instance vegetation parameters: no two plants alike, nothing stored per block.
// Every small plant (grass tufts, tall grass, ferns, flowers, bushes, reeds, cattails, seagrass, kelp,
// vines, mushrooms) has a SPECIES spec (a row of ranges, from its block and the flower DNA) and an
// INSTANCE drawn from vegSeed(x, y, z): height, blade count, lean, curl, width, colour jitter, flower head
// size and petal count, sway. The mesher rebuilds the instance from the position whenever it meshes.
//
// Format agreed with the renderer (VEGF v1; the mesher and shaders are the renderer's):
//   vegSeed(x, y, z)        uint32, integer hash below (same arithmetic in JS and wasm)
//   vegSpec(id)             species row or null; vegTable() packs every row into a Float32Array
//                           (SPEC_STRIDE floats per block id) for the worker / wasm core
//   vegInstance(id, x, y, z, out)  Float32Array(VEG_STRIDE): see I_* indices
//   vegBlades(id, x, y, z, out)    blades for the mesher, BLADE_STRIDE floats each:
//       [ox, oz]   base position in pixels inside the block (0..16)
//       h          height in pixels (16 = one block; tall plants up to 32 from their bottom block, the
//                  top half block draws nothing of its own)
//       tx, tz     tip offset in pixels (lean); the blade bends along t^(1 + curl)
//       curl       0 straight .. 1 strongly arched
//       w          width in pixels (1-3)
//       shade      -1..1 colour shift along the palette (tile row) for this blade
//       head       flower head size in pixels (0: none), petals: petal count
//       part       0 blade / leaf, 1 stem (flower), 2 frond (fern), 3 twig (bush), 4 ribbon (water)
//   Geometry: each blade is a column of 1-pixel segments; segment k spans t0 = k/h .. t1 = (k+1)/h, its
//   centre at (ox + tx * t^(1+curl), k, oz + tz * t^(1+curl)), w pixels wide, drawn as a pixel quad (or
//   a 1/16 box) turned to the blade's facing. Wind: per-vertex weight = t^1.5 * sway (block units at the
//   tip) * (1 - 0.7 * stiffness); water plants (I_WATER) sway with the current, both phase-shifted by
//   I_PHASE. bladeSegments() is the reference implementation of this geometry.
import { BLOCKS, BY_NAME } from '../blocks.js';
import { FLOWERS, PLANTS } from './plants.js';

export const VEG_STRIDE = 16, SPEC_STRIDE = 16, BLADE_STRIDE = 12;
export const I_KIND = 0, I_H = 1, I_BLADES = 2, I_LEAN = 3, I_DIR = 4, I_CURL = 5, I_W = 6, I_HUE = 7, I_LIGHT = 8, I_HEAD = 9, I_PETALS = 10, I_STIFF = 11, I_SWAY = 12, I_PHASE = 13, I_ROT = 14, I_WATER = 15;
export const KIND = { grass: 1, tallgrass: 2, fern: 3, flower: 4, tallflower: 5, bush: 6, reed: 7, seagrass: 8, kelp: 9, vine: 10, mushroom: 11 };
const PART = { grass: 0, tallgrass: 0, fern: 2, flower: 1, tallflower: 1, bush: 3, reed: 0, seagrass: 4, kelp: 4, vine: 4, mushroom: 1 };

// integer position hash (documented for the wasm side): murmur3-style finaliser over x, y, z
export function vegSeed(x, y, z) {
  let h = Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul(y | 0, 0x165667b1) ^ Math.imul(z | 0, 0x9e3779b1);
  h ^= h >>> 15; h = Math.imul(h, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16;
  return h >>> 0;
}
// a small stream of [0,1) values from a seed (xorshift32)
function stream(seed) { let s = seed || 0x9e3779b9; return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; }; }

// ---- species rows: { kind, h:[lo,hi] px, blades:[lo,hi], lean (max, radians-ish), curl, w:[lo,hi] px,
//      jitter, head:[lo,hi] px, petals:[lo,hi], stiff 0..1, sway (block units at the tip), water, tall }
const SPECS = new Map();
let built = false;
function S(id, o) { if (id !== undefined && BLOCKS[id]) SPECS.set(id, Object.assign({ blades: [1, 1], lean: 0.2, curl: 0.2, w: [1, 1], jitter: 0.5, head: [0, 0], petals: [0, 0], stiff: 0.4, sway: 0.04, water: 0, tall: 0 }, o)); }
function build() {
  if (built) return; built = true;
  const B = BY_NAME, P = PLANTS;
  // grass tufts: short 3-7 px, mid 6-11, tall 10-16; palettes differ in stiffness (frost and dry are wiry)
  for (const pal of ['lush', 'meadow', 'dry', 'frost']) {
    const st = pal === 'dry' ? 0.35 : pal === 'frost' ? 0.4 : 0.2;
    S(P[`tuft_${pal}_short`], { kind: 'grass', h: [3, 7], blades: [5, 9], lean: 0.35, curl: 0.35, stiff: st, sway: 0.035 });
    S(P[`tuft_${pal}_mid`], { kind: 'grass', h: [6, 11], blades: [6, 11], lean: 0.4, curl: 0.4, stiff: st, sway: 0.05 });
    S(P[`tuft_${pal}_tall`], { kind: 'grass', h: [10, 16], blades: [7, 12], lean: 0.45, curl: 0.45, stiff: st, sway: 0.07 });
  }
  S(B.tall_grass, { kind: 'grass', h: [7, 14], blades: [6, 11], lean: 0.4, curl: 0.4, stiff: 0.2, sway: 0.055 });
  for (const g of ['lush', 'golden']) {
    S(P['tallgrass_' + g], { kind: 'tallgrass', h: [20, 32], blades: [6, 10], lean: 0.5, curl: 0.5, stiff: g === 'golden' ? 0.3 : 0.15, sway: 0.11, tall: 1 });
    S(P[`tallgrass_${g}_top`], { kind: 'tallgrass', top: 1 });
  }
  S(P.ashen_tuft, { kind: 'grass', h: [4, 11], blades: [5, 9], lean: 0.5, curl: 0.2, stiff: 0.5, sway: 0.03, jitter: 0.3 });
  // ferns: arching fronds
  for (const [n, h] of [['fern', [7, 13]], ['bracken', [9, 15]], ['glowfern', [7, 12]], ['wood_fern', [7, 13]]]) S(P[n] ?? B[n], { kind: 'fern', h, blades: [4, 7], lean: 0.7, curl: 0.7, w: [2, 3], stiff: 0.35, sway: 0.045 });
  // flowers: stem height, head size and petal count from the flower's own DNA, varied per instance
  for (const f of FLOWERS) {
    const d = f.dna || {}, stem = d.stem || 6, size = d.size || 1, pet = d.petals || 5;
    if (f.tall) { S(f.id, { kind: 'tallflower', h: [18, 30], blades: [2, 4], lean: 0.2, curl: 0.2, head: [Math.round(3 * size), Math.round(5 * size)], petals: [Math.max(3, pet - 1), pet + 2], stiff: 0.45, sway: 0.07, tall: 1 }); S(f.top, { kind: 'tallflower', top: 1 }); }
    else S(f.id, { kind: 'flower', h: [Math.max(3, stem + 2), Math.min(15, stem + 7)], blades: [1, 3], lean: 0.25, curl: 0.25, head: [Math.max(1, Math.round(2 * size)), Math.round(4 * size)], petals: [Math.max(3, pet - 1), pet + 2], stiff: 0.45, sway: 0.045, heads: d.heads || 1 });
  }
  // bushes and shrubs: many stiff twigs, little sway
  for (const n of ['berry_bush', 'blossom_shrub', 'dry_shrub', 'dead_bush', 'desert_sage', 'blossom_shrub_bare', 'shrub_stump', 'prickly_pear', 'prickly_pear_bare', 'crystal_sprout', 'withered_shrub'])
    S(P[n] ?? B[n], { kind: 'bush', h: n === 'shrub_stump' ? [4, 8] : [8, 15], blades: [6, 10], lean: 0.5, curl: 0.3, w: [1, 2], stiff: /prickly|crystal/.test(n) ? 1 : 0.7, sway: /prickly|crystal/.test(n) ? 0 : 0.02 });
  for (let s = 0; s < 4; s++) S(B.bramble_bush_0 + s, { kind: 'bush', h: [4 + s * 3, 7 + s * 3], blades: [4 + s, 7 + s], lean: 0.5, curl: 0.3, w: [1, 2], stiff: 0.7, sway: 0.02 });
  // reeds, rushes, cattails
  S(B.reeds, { kind: 'reed', h: [14, 16], blades: [3, 5], lean: 0.12, curl: 0.1, w: [1, 2], stiff: 0.6, sway: 0.04 });
  S(P.rush, { kind: 'reed', h: [10, 16], blades: [4, 7], lean: 0.2, curl: 0.15, stiff: 0.45, sway: 0.05 });
  S(P.cattail, { kind: 'reed', h: [22, 32], blades: [3, 5], lean: 0.12, curl: 0.1, w: [1, 2], head: [3, 5], stiff: 0.55, sway: 0.07, tall: 1 }); S(P.cattail_top, { kind: 'reed', top: 1 });
  // water plants sway with the current
  S(B.seagrass, { kind: 'seagrass', h: [6, 14], blades: [3, 6], lean: 0.3, curl: 0.6, w: [1, 2], stiff: 0.1, sway: 0.08, water: 1 });
  S(B.tall_seagrass, { kind: 'seagrass', h: [20, 32], blades: [3, 5], lean: 0.3, curl: 0.6, stiff: 0.1, sway: 0.12, water: 1, tall: 1 });
  S(B.kelp, { kind: 'kelp', h: [16, 16], blades: [1, 2], lean: 0.15, curl: 0.3, w: [2, 3], stiff: 0.15, sway: 0.06, water: 1 });
  // hanging vines (drawn downward from the top of the block)
  for (const n of ['hanging_vine', 'hanging_vines', 'glow_vine', 'glowberry_vine', 'glowberry_vine_bare']) S(P[n] ?? B[n], { kind: 'vine', h: [10, 16], blades: [2, 4], lean: 0.1, curl: 0.2, stiff: 0.5, sway: 0.03, hang: 1 });
  // mushrooms: rigid
  for (const n of ['tan_cap', 'spotted_toadstool', 'ink_cap', 'chanterelle', 'glowshroom', 'violet_glowcap', 'pale_glowcap', 'red_mushroom', 'brown_mushroom', 'glowcap'])
    S(P[n] ?? B[n], { kind: 'mushroom', h: [3, 9], blades: [1, 3], lean: 0.15, curl: 0, head: [3, 6], stiff: 1, sway: 0 });
}
export function vegSpec(id) { build(); return SPECS.get(id) || null; }
export const vegSpecs = () => { build(); return SPECS; };

// ---- one instance
const lerp = (a, b, t) => a + (b - a) * t;
const irange = (r, lo, hi) => lo + Math.floor(r() * (hi - lo + 1));
export function vegInstance(id, x, y, z, out = new Float32Array(VEG_STRIDE)) {
  const s = vegSpec(id); if (!s || s.top) return null;
  const r = stream(vegSeed(x, y, z) ^ (id * 0x2545f491));
  // a slow field so neighbours share a tendency (patches of taller grass, a common lean)
  const patch = stream(vegSeed(x >> 3, y, z >> 3) ^ 0x51ed27)();
  const tH = Math.min(1, Math.max(0, 0.65 * r() + 0.35 * patch));
  out[I_KIND] = KIND[s.kind];
  out[I_H] = Math.round(lerp(s.h[0], s.h[1], tH));
  out[I_BLADES] = irange(r, s.blades[0], s.blades[1]);
  out[I_LEAN] = s.lean * (0.3 + 0.7 * r());
  out[I_DIR] = (patch * 0.6 + r() * 0.4) * Math.PI * 2;
  out[I_CURL] = s.curl * (0.4 + 0.6 * r());
  out[I_W] = irange(r, s.w[0], s.w[1]);
  out[I_HUE] = (r() - 0.5) * 24 * s.jitter;
  out[I_LIGHT] = (r() - 0.5) * 0.16 * s.jitter;
  out[I_HEAD] = s.head[1] ? irange(r, s.head[0], s.head[1]) : 0;
  out[I_PETALS] = s.petals[1] ? irange(r, s.petals[0], s.petals[1]) : 0;
  out[I_STIFF] = Math.min(1, s.stiff * (0.85 + 0.3 * r()));
  out[I_SWAY] = s.sway * (0.75 + 0.5 * r());
  out[I_PHASE] = r();
  out[I_ROT] = r() * Math.PI;
  out[I_WATER] = s.water;
  return out;
}

// ---- blades of one instance (reference for the mesher); returns the number of blades written
const INST = new Float32Array(VEG_STRIDE);
export function vegBlades(id, x, y, z, out = []) {
  const s = vegSpec(id), I = vegInstance(id, x, y, z, INST); if (!I) return 0;
  const r = stream(vegSeed(x, y, z) ^ 0x7f4a7c15 ^ id);
  const n = I[I_BLADES], H = I[I_H], part = PART[s.kind];
  let k = 0;
  for (let b = 0; b < n; b++) {
    // tufts spread from a centre, bushes fill the block, single-stem plants stay near the middle
    const spread = s.kind === 'bush' ? 6 : s.kind === 'flower' || s.kind === 'tallflower' || s.kind === 'mushroom' ? 1.5 : s.kind === 'kelp' ? 1 : 4.5;
    const a = r() * Math.PI * 2, d = Math.sqrt(r()) * spread;
    const ox = Math.max(0.5, Math.min(15.5, 8 + Math.cos(a) * d)), oz = Math.max(0.5, Math.min(15.5, 8 + Math.sin(a) * d));
    const main = b === 0 && (s.kind === 'flower' || s.kind === 'tallflower' || s.kind === 'mushroom' || s.kind === 'reed' && s.head[1]);
    const h = main ? H : Math.max(2, Math.round(H * (s.kind === 'flower' || s.kind === 'tallflower' ? 0.35 + 0.3 * r() : 0.6 + 0.4 * r())));
    // lean: the instance's common direction plus a blade's own, outward from the tuft centre (ferns arch out)
    const outward = s.kind === 'fern' || s.kind === 'bush' ? 1 : 0.4;
    const dir = I[I_DIR] * (1 - outward) + a * outward + (r() - 0.5) * 0.8, lean = I[I_LEAN] * (main ? 0.4 : 0.7 + 0.6 * r());
    const o = k * BLADE_STRIDE;
    out[o] = ox; out[o + 1] = oz; out[o + 2] = h;
    out[o + 3] = Math.cos(dir) * lean * h; out[o + 4] = Math.sin(dir) * lean * h;
    out[o + 5] = Math.min(1, I[I_CURL] * (0.7 + 0.6 * r()));
    out[o + 6] = main ? I[I_W] : Math.max(1, I[I_W] - (r() < 0.6 ? 1 : 0));
    out[o + 7] = Math.max(-1, Math.min(1, (r() - 0.5) * 1.4 * s.jitter + I[I_LIGHT] * 4));
    out[o + 8] = main || s.kind === 'mushroom' ? I[I_HEAD] : 0;
    out[o + 9] = main ? I[I_PETALS] : 0;
    out[o + 10] = main ? 1 : part;
    out[o + 11] = s.hang ? -1 : 1;   // grows up (1) or hangs down (-1)
    k++;
  }
  return k;
}
// reference geometry: the pixel segments of blade b (centre x, y, z in block units and the wind weight)
export function bladeSegments(blades, b, inst, out = []) {
  const o = b * BLADE_STRIDE, h = blades[o + 2], curl = blades[o + 5], up = blades[o + 11];
  let n = 0;
  for (let k = 0; k < h; k++) {
    const t = (k + 0.5) / h, bend = Math.pow(t, 1 + curl);
    out[n++] = (blades[o] + blades[o + 3] * bend) / 16;
    out[n++] = up > 0 ? (k + 0.5) / 16 : 1 - (k + 0.5) / 16;
    out[n++] = (blades[o + 1] + blades[o + 4] * bend) / 16;
    out[n++] = Math.pow(t, 1.5) * inst[I_SWAY] * (1 - 0.7 * inst[I_STIFF]);   // wind weight (block units)
  }
  return n / 4;
}
// packed species table for the worker / wasm: SPEC_STRIDE floats per block id
//   [kind, hLo, hHi, bladesLo, bladesHi, lean, curl, wLo, wHi, jitter, headLo, headHi, petalsLo, petalsHi, stiff, sway]
//   kind < 0: the top half of a two-block plant (draws nothing; the bottom instance is 2 blocks tall)
export function vegTable(n = BLOCKS.length) {
  build();
  const T = new Float32Array(n * SPEC_STRIDE);
  for (const [id, s] of SPECS) {
    if (id >= n) continue;
    const o = id * SPEC_STRIDE;
    if (s.top) { T[o] = -KIND[s.kind]; continue; }
    T.set([KIND[s.kind], s.h[0], s.h[1], s.blades[0], s.blades[1], s.lean, s.curl, s.w[0], s.w[1], s.jitter, s.head[0], s.head[1], s.petals[0], s.petals[1], s.stiff, s.sway], o);
  }
  return T;
}
