// Acoustics: where you stand decides how the world sounds. Every half second the probe casts 24 rays from the
// player's head through world.get and measures enclosure (rays that hit something within reach), mean free
// path (room size), openness to the sky, and how much the surfaces it hit absorb (per material family).
// From that come reverb parameters (pre-delay, decay, wet level, high-frequency damping), and the impulse
// response is generated procedurally, cached per bucketed parameter set.
// Pure (no Web Audio here) so it can be tested on fake worlds.
import { BLOCKS } from '../blocks.js';
import { familyOf } from './materials.js';

// how much of the sound a surface swallows (0 = mirror, 1 = sponge)
export const ABSORB = {
  stone: 0.08, duskstone: 0.06, cinder: 0.15, brick: 0.1, ice: 0.04, glass: 0.05, metal: 0.07, crystal: 0.05, bone: 0.15, cloudstone: 0.5,
  wood: 0.3, planks: 0.32, bamboo: 0.3,
  dirt: 0.55, sand: 0.6, gravel: 0.5, mud: 0.5, soulsilt: 0.6, fungal: 0.6,
  wool: 0.9, leaves: 0.8, moss: 0.8, snow: 0.85, grass: 0.6, plant: 0.7,
  water: 0.05, lava: 0.2, fire: 0.5,
};
const MAX = 24;                 // blocks a ray travels
// 24 directions spread evenly over the sphere (Fibonacci)
export const RAYS = Array.from({ length: 24 }, (_, i) => {
  const y = 1 - (i + 0.5) / 12, r = Math.sqrt(Math.max(0, 1 - y * y)), a = i * 2.399963;
  return [Math.cos(a) * r, y, Math.sin(a) * r];
});
const absorbCache = new Map();
function absorbOf(id) {
  let a = absorbCache.get(id);
  if (a === undefined) { const d = BLOCKS[id]; a = ABSORB[familyOf(d)] ?? 0.3; absorbCache.set(id, a); }
  return a;
}
const solid = (id) => { if (id <= 0) return false; const d = BLOCKS[id]; return !!d && (!!d.solid || !!d.liquid); };

// one probe: { enclosure 0..1, free (mean free path, blocks), open (sky 0..1), absorb 0..1, up (ceiling hit) }
export function probe(world, x, y, z) {
  let hits = 0, dsum = 0, asum = 0, upHits = 0, ups = 0, near = MAX;
  for (const [dx, dy, dz] of RAYS) {
    let hit = 0;
    for (let s = 1; s <= MAX * 2; s++) {
      const t = s * 0.5, id = world.get(x + dx * t, y + dy * t, z + dz * t);
      if (id < 0) break;                       // unloaded: treat as open
      if (solid(id)) { hit = t; asum += absorbOf(id); if (t < near) near = t; break; }
    }
    if (dy > 0.3) { ups++; if (hit) upHits++; }
    if (hit) { hits++; dsum += hit; } else dsum += MAX;
  }
  const n = RAYS.length;
  let open = ups ? 1 - upHits / ups : 0;
  try { if (world.skyExposed) open = Math.max(open * 0.7, world.skyExposed(x, y, z) ? Math.max(open, 0.6) : 0); } catch {}
  return { enclosure: hits / n, free: dsum / n, open, absorb: hits ? asum / hits : 1, near };
}

// probe -> reverb parameters
export function reverbParams(p, { deep = 0 } = {}) {
  const size = Math.max(1, p.free), refl = 1 - p.absorb;
  // Sabine-like: bigger and harder rooms ring longer; open sky lets the sound go
  let decay = 0.15 + size * 0.16 * (0.25 + refl * refl * 1.6);
  decay *= 1 - p.open * 0.8;
  decay = Math.min(6, Math.max(0.15, decay * (1 + deep * 0.7)));
  const wet = Math.min(0.55, Math.pow(p.enclosure, 1.6) * (1 - p.open * 0.9) * (0.25 + refl * 0.75) * 0.6 + deep * 0.12);
  const predelay = Math.min(0.09, size * 2 / 340);                     // first reflections: there and back
  // soft surfaces swallow the highs; big spaces lose them in the air (long, dark caverns); the deep city darker still
  const damp = Math.max(700, 800 + 9000 * Math.pow(refl, 1.4) / (1 + size / 8) * (1 - deep * 0.5));
  return { decay, wet, predelay, damp };
}

// buckets so impulse responses are reused: decay in ~18% steps, damping in octave thirds
export function irKey(decay, damp) { return `${Math.round(Math.log(decay) / 0.17)}:${Math.round(Math.log2(damp) * 3)}`; }
export function bucketed(decay, damp) {
  const d = Math.exp(Math.round(Math.log(decay) / 0.17) * 0.17), f = Math.pow(2, Math.round(Math.log2(damp) * 3) / 3);
  return { decay: d, damp: f };
}
// a stereo impulse response: sparse early reflections, then decorrelated noise with an exponential T60 decay
// that also darkens over time (high frequencies die first, more so when damp is low)
export function makeIR(ctx, decay, damp) {
  const sr = ctx.sampleRate, n = Math.max(1, Math.floor(sr * Math.min(6, decay * 1.1 + 0.05))), b = ctx.createBuffer(2, n, sr);
  const k = Math.log(1000) / (decay * sr);         // -60 dB at `decay`
  for (let ch = 0; ch < 2; ch++) {
    const d = b.getChannelData(ch);
    let lp = 0, seed = ch ? 0x2f6b : 0x1a3c;
    const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff * 2 - 1; };
    for (let i = 0; i < n; i++) {
      const t = i / sr, cut = damp * Math.exp(-t * 2.2 / Math.max(0.3, decay)), a = Math.min(1, 2 * Math.PI * cut / sr);
      lp += a * (rnd() - lp);
      d[i] = lp * Math.exp(-k * i) * (t < 0.005 ? t / 0.005 : 1);
    }
    for (let e = 0; e < 6; e++) { const i = Math.floor(sr * (0.004 + e * 0.007 + ch * 0.0013) * (1 + decay * 0.3)); if (i < n) d[i] += (0.5 - e * 0.06) * (e & 1 ? -1 : 1); }
  }
  b.t60 = decay;
  return b;
}
