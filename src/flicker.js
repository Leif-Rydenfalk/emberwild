// Light flicker: layered, band-limited noise per light source, never a sine wave (Leif 2026-11-29: "the weird
// unrealistic light flickering with the dim lights like lanterns needs to be revised with more noise and less
// sine-wave look"). One signal, identical bits in JS and GLSL, so a flame's own glow (chunk shader, emissive) and
// the light it throws (traced point lights, render/vibrant/lights.js; the held torch, main.js) pulse together.
//   signal = 1 + a.x*drift(0.37 Hz) + a.y*flutter(1.9 Hz) + a.z*crackle(8.3 + 14.9 Hz) - a.w*gust
// every layer is 1D value noise (quintic, C2) in time, seeded by a hash of the block position, so neighbours
// never pulse in sync; gust = an occasional dip (a slow noise past a soft threshold: a breath of air on the
// flame). Profiles by kind: candles gentle, lanterns very subtle (the glass shields the flame), torches livelier,
// campfires / fire strongest, coals and lava a slow churn, magic / crystal a slow breathing, lamps steady.
// Amplitudes stay small (about +-5-12 %) and the fastest layer is tiny: it reads as a living flame, never a strobe.
// The light grid (flood light, no source position) gets the same signal on an 8-block lattice: FlickerField
// fills a 16x16 wrapped texture per frame (1 bilinear fetch per fragment in the chunk shader; the pattern repeats
// every 128 blocks, far past where a flicker is visible; 256 cells: ~0.1 ms of JS a frame on a phone).
import * as THREE from '../vendor/three.module.js';

// kinds and their amplitudes [drift, flutter, crackle, gust], time rate
export const FK = { STEADY: 0, LANTERN: 1, CANDLE: 2, TORCH: 3, FIRE: 4, COALS: 5, LAVA: 6, MAGIC: 7 };
export const PROFILES = [
  [0, 0, 0, 0, 1],                 // steady: lamps, beacons, conduits
  [0.035, 0.016, 0.004, 0.0, 1],   // lantern: the glass shields the flame
  [0.04, 0.03, 0.01, 0.10, 1],     // candle: gentle, now and then a gutter
  [0.07, 0.08, 0.035, 0.16, 1],    // torch: livelier (round 15: was 0.055/0.04/0.02/0.12, invisible after the tone curve)
  [0.08, 0.10, 0.05, 0.18, 1],     // campfire, fire, brazier: strongest
  [0.06, 0.02, 0.0, 0.0, 0.6],     // coals (lit kilns, ovens, embers): a slow glow
  [0.07, 0.015, 0.0, 0.0, 0.4],    // lava: a slow churn
  [0.06, 0.0, 0.0, 0.0, 0.35],     // magic / crystal / glowing plants: slow breathing (~0.13 Hz)
];
const RULES = [
  [/^lava|magma/, FK.LAVA],
  [/^fire_|campfire|brazier|^pale_flame/, FK.FIRE],
  [/candle|chandelier|jack_lantern|hearth_bell/, FK.CANDLE],
  [/torch/, FK.TORCH],
  [/lantern/, FK.LANTERN],
  [/_lit$|kiln|oven|furnace|stove|ember_root|emberheart|heartstone|athanor/, FK.COALS],
  [/glow_lamp|glimmer_lamp|beacon|conduit|sunshard|void_rod/, FK.STEADY],
];
export function flickerKind(def) {
  if (!def) return FK.STEADY;
  if (def.flicker !== undefined) return def.flicker;   // a block def may set its own kind
  for (const [re, k] of RULES) if (re.test(def.name)) return k;
  return FK.MAGIC;   // portals, crystals, glowing plants and fungi, rift and void things: they breathe
}

// ---- the noise (keep in step with FLICKER_GLSL: same constants, same order) ----
function h32(x) {
  x = (x ^ (x >>> 16)) >>> 0; x = Math.imul(x, 0x7feb352d) >>> 0;
  x = (x ^ (x >>> 15)) >>> 0; x = Math.imul(x, 0x846ca68b) >>> 0;
  return (x ^ (x >>> 16)) >>> 0;
}
export function flickerSeed(x, y, z) {   // block coordinates (integers)
  return h32(((Math.imul((x + 1048576) | 0, 0x27d4eb2d) ^ Math.imul((y + 4096) | 0, 0x165667b1) ^ Math.imul((z + 1048576) | 0, 0x9e3779b1)) >>> 0));
}
function n1(x, s) {   // value noise in [-1, 1]
  const i = Math.floor(x), f = x - i, u = f * f * f * (f * (f * 6 - 15) + 10);
  const a = h32(((i >>> 0) ^ s) >>> 0), b = h32((((i + 1) >>> 0) ^ s) >>> 0);
  return (a + (b - a) * u) * (2 / 4294967295) - 1;
}
export function flicker(kind, seed, t) { return flickerP(PROFILES[kind] || PROFILES[0], seed, t); }
export function flickerP(P, seed, t) {
  if (!P[0] && !P[1]) return 1;
  t *= P[4];
  const d = n1(t * 0.37, seed), fl = P[1] ? n1(t * 1.9, (seed + 0x9e3779b9) >>> 0) : 0;
  const cr = P[2] ? n1(t * 8.3, (seed + 0x3c6ef372) >>> 0) * 0.67 + n1(t * 14.9, (seed + 0xdaa66d2b) >>> 0) * 0.33 : 0;
  const gs = P[3] ? n1(t * 0.23, (seed + 0x78dde6e4) >>> 0) : -1, x = Math.min(1, Math.max(0, (gs - 0.45) / 0.5)), g = x * x * (3 - 2 * x);
  return 1 + P[0] * d + P[1] * fl + P[2] * cr - P[3] * g;
}

// The Dying Wick (dark fantasy): under high dread or an unseen horror nearby, open flames suffer uneasy cold-draft
// gutters (still strictly band-limited C2 value noise, never a strobe). Glass-shielded lanterns resist better than
// bare torches or candles; steady lamps and magic glow do not gutter. At dread <= 0 this is bit-for-bit identical
// to flicker() / flickerP().
const DREAD_WEIGHT = [0, 0.35, 1.0, 1.0, 0.85, 0.2, 0.15, 0];   // indexed by FK
export function dreadFlickerP(P, seed, t, dread = 0, weight = 1) {
  const base = flickerP(P, seed, t);
  if (!(dread > 0.001) || !(weight > 0) || (!P[0] && !P[1])) return base;
  const d = Math.min(1, dread) * weight;
  // slow cold-draft swell that occasionally pulls the flame down, plus a slight nervous flutter
  const raw = n1(t * 0.41, (seed + 0x51a7f31d) >>> 0);
  const u = Math.min(1, Math.max(0, (raw - 0.1) / 0.8)), gutter = u * u * (3 - 2 * u);
  const shiver = n1(t * 3.1, (seed + 0x2b992dd7) >>> 0) * 0.045 * d;
  return Math.max(0.52, Math.min(1.35, base - 0.34 * d * gutter + shiver));
}
export function dreadFlicker(kind, seed, t, dread = 0) {
  return dreadFlickerP(PROFILES[kind] || PROFILES[0], seed, t, dread, DREAD_WEIGHT[kind] ?? 0);
}
// subtle perceptual colour cooling when a flame gutters under dread (at dread <= 0.05: exact [1, 1, 1])
export function dreadColorShift(dread = 0, flick = 1) {
  if (!(dread > 0.05)) return [1, 1, 1];
  const d = Math.min(1, (dread - 0.05) / 0.95);
  const dip = Math.min(1, Math.max(0, (0.96 - flick) / 0.36));
  const k = d * (0.28 + 0.72 * dip);
  return [1 - 0.11 * k, 1 - 0.04 * k, 1 + 0.16 * k];
}

// GLSL ES 3.0 (uint): ewFlick(seed, t, amp, rate); ewFlickSeed(ivec3 block)
export const FLICKER_GLSL = `
uint ewFH(uint x){ x ^= x >> 16; x *= 0x7feb352du; x ^= x >> 15; x *= 0x846ca68bu; x ^= x >> 16; return x; }
uint ewFlickSeed(ivec3 b){ return ewFH(uint(b.x + 1048576) * 0x27d4eb2du ^ uint(b.y + 4096) * 0x165667b1u ^ uint(b.z + 1048576) * 0x9e3779b1u); }
float ewN1(float x, uint s){ float i = floor(x), f = x - i, u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  float a = float(ewFH(uint(i) ^ s)), b = float(ewFH(uint(i + 1.0) ^ s)); return mix(a, b, u) * (2.0 / 4294967295.0) - 1.0; }
float ewFlick(uint s, float t, vec4 a, float rate){
  t *= rate;
  float d = ewN1(t * 0.37, s), fl = a.y > 0.0 ? ewN1(t * 1.9, s + 0x9e3779b9u) : 0.0;
  float cr = a.z > 0.0 ? ewN1(t * 8.3, s + 0x3c6ef372u) * 0.67 + ewN1(t * 14.9, s + 0xdaa66d2bu) * 0.33 : 0.0;
  float g = a.w > 0.0 ? smoothstep(0.45, 0.95, ewN1(t * 0.23, s + 0x78dde6e4u)) : 0.0;
  return 1.0 + a.x * d + a.y * fl + a.z * cr - a.w * g;
}
const vec4 FL_TORCH = vec4(${PROFILES[3].slice(0, 4).join(', ')}), FL_LANTERN = vec4(${PROFILES[1].slice(0, 4).join(', ')});
const vec4 FL_LAVA = vec4(${PROFILES[6].slice(0, 4).join(', ')}), FL_MAGIC = vec4(${PROFILES[7].slice(0, 4).join(', ')});
const vec4 FL_CANDLE = vec4(${PROFILES[2].slice(0, 4).join(', ')}), FL_FIRE = vec4(${PROFILES[4].slice(0, 4).join(', ')}), FL_COALS = vec4(${PROFILES[5].slice(0, 4).join(', ')});
`;

// The light grid's flicker: an 8-block lattice on xz around the camera in a 16x16 wrapped texture, r = a flame
// (between lantern and torch: the grid cannot tell which emitter lit a texel), g = magic breathing; the chunk
// shader mixes them by the light's warmth. Encoded v in [0.6, 1.4] as bytes.
export const FIELD_N = 16, FIELD_CELL = 8;   // world.js samples (xz / FIELD_CELL + 0.5) / FIELD_N
export class FlickerField {
  constructor() {
    this.data = new Uint8Array(FIELD_N * FIELD_N * 4).fill(128);
    const t = this.tex = new THREE.DataTexture(this.data, FIELD_N, FIELD_N, THREE.RGBAFormat, THREE.UnsignedByteType);
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = t.minFilter = THREE.LinearFilter; t.generateMipmaps = false; t.needsUpdate = true;
    // round 15 (Leif 12-01 214949: "light must flicker"): the grid's pools hid a +-7 % signal after the tone curve; the
    // grid flame now breathes at torch strength x1.5 and gusts deeper (still slow noise, 0.4-8 Hz, never a strobe)
    this.amp = [PROFILES[3][0], PROFILES[3][1], PROFILES[3][2] * 1.2, PROFILES[3][3], 1];
  }
  update(t, cx, cz, dread = 0) {   // camera position in blocks; dread 0..1 deepens open-flame gutters
    const D = this.data, N = FIELD_N, ox = Math.floor(cx / FIELD_CELL) - N / 2, oz = Math.floor(cz / FIELD_CELL) - N / 2;
    const A = this.amp, M = PROFILES[FK.MAGIC], dr = dread > 0.001 ? Math.min(1, dread) : 0;
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const gx = ox + i, gz = oz + j, s = flickerSeed(gx * FIELD_CELL, 7, gz * FIELD_CELL);
      const o = ((((gz % N) + N) % N) * N + (((gx % N) + N) % N)) * 4;
      const fv = dr > 0 ? dreadFlickerP(A, s, t, dr, 0.8) : flickerP(A, s, t);
      D[o] = Math.max(0, Math.min(255, Math.round((fv - 0.6) * 318.75)));
      D[o + 1] = Math.max(0, Math.min(255, Math.round((flickerP(M, s, t) - 0.6) * 318.75)));
    }
    this.tex.needsUpdate = true;
  }
}
