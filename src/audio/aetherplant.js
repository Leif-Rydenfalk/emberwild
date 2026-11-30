// Aetherplant Rust+JS Parametric Modular Synth Bridge
// Renders Phase Plant-style voices (Concert Grand Piano, Symphonic Strings, Celestial Choir,
// Heavenly Bells, Harp, Brass, Flute, Neuro Bass), Bio-Acoustic Bird Chirps, Game SFX, and
// Heavenly Shimmer Reverb IRs using the compiled Rust/WASM kernel in core/src/synth.rs
// (with an automatic JS fallback if WASM is unavailable).
//
// In Emberwild, every rendered voice plays through 1 AudioBufferSourceNode (2 Web Audio nodes),
// giving studio-quality symphonies, piano sequences, and birdsong inside the 63-node budget.

import * as core from '../core/core.js';
import { PRESETS as SYNCED_PRESETS } from './aetherplant-presets.js';
export { MATERIAL_NAMES, MATERIAL_ACTIONS, WEATHER_NAMES, DRUM_NAMES, SFX_PRESETS as SYNCED_SFX_PRESETS } from './aetherplant-presets.js';

// Ensure WASM is loaded asynchronously when running in browser or Node
let wasmInitStarted = false;
export function initAetherWasm() {
  if (!wasmInitStarted) {
    wasmInitStarted = true;
    core.ready().catch(() => {});
  }
  return core.ready();
}

// =========================================================================
// 1. PARAMETRIC PRESETS (Phase Plant-style 64-float voice patches)
// =========================================================================
// Indices:
//  0: harmLevel   1: harmTilt    2: wtLevel     3: wtA (0..7)
//  4: wtB (0..7)  5: wtMorph     6: unison      7: detuneCents
//  8: fmDepth     9: fmRatio    10: fmDecay    11: subLevel
// 12: noiseLevel 13: pianoHammer 14: shimmer   15: drive
// 16: filterMode 17: cutoff     18: reso       19: filterEnv
// 20: atk        21: dec        22: sus        23: rel
// 24: lfo1Rate   25: lfo1Cut    26: lfo1Vib    27: lfo2Rate
// 28: lfo2Morph  29: width      30: distMode   31: harmOct
// 32..47: 16 harmonic partials

export const WAVETABLE_NAMES = [
  'Pure Sine', 'Warm Analog Saw', 'Hollow Square', 'Glass Crystal',
  'Vocal Formant', 'Celestial Choir', 'Bowed Strings', 'Ember Brass',
];

export const REVERB_IR_NAMES = [
  // order matches render_reverb_ir in core/src/synth.rs (synced from repo:aetherplant 86debce: 0 is now the Long Concert Hall, 2 the Cathedral)
  'Long Concert Hall', 'Endless Cosmic Space', 'Grand Stone Cathedral', 'Minecraft Warm Felt Hall',
  'Deep Stone Cavern', 'Deep Northern Forest', 'Ember Realm Vault', 'Void Spire', 'Vintage Studio Plate',
];

export const AETHER_PRESETS = {
  grandPiano: {
    name: 'Concert Grand Piano',
    cat: 'Symphony',
    harmLevel: 0.72, harmTilt: -0.25, wtLevel: 0.36, wtA: 0, wtB: 3, wtMorph: 0.22,
    unison: 3, detune: 5, fmDepth: 38, fmRatio: 2.0, fmDecay: 0.14,
    subLevel: 0.14, noiseLevel: 0.02, pianoHammer: 0.82, shimmer: 0.16, drive: 0.08,
    filterMode: 0, cutoff: 4200, reso: 0.9, filterEnv: 3600,
    atk: 0.004, dec: 1.65, sus: 0.18, rel: 1.35,
    lfo1Rate: 0.6, lfo1Cut: 0.02, lfo1Vib: 0.0, lfo2Rate: 0.25, lfo2Morph: 0.08,
    width: 0.65, distMode: 0, harmOct: 0,
    harmonics: [1.0, 0.56, 0.34, 0.22, 0.15, 0.10, 0.07, 0.05, 0.035, 0.025, 0.018, 0.014, 0.01, 0.008, 0.006, 0.004],
  },
  heavenlyPiano: {
    name: 'Heavenly Shimmer Piano (528Hz Glow)',
    cat: 'Heavenly',
    harmLevel: 0.68, harmTilt: 0.05, wtLevel: 0.45, wtA: 3, wtB: 5, wtMorph: 0.35,
    unison: 3, detune: 8, fmDepth: 52, fmRatio: 2.0, fmDecay: 0.22,
    subLevel: 0.18, noiseLevel: 0.02, pianoHammer: 0.72, shimmer: 0.58, drive: 0.06,
    filterMode: 0, cutoff: 5200, reso: 1.1, filterEnv: 3200,
    atk: 0.005, dec: 2.1, sus: 0.24, rel: 1.9,
    lfo1Rate: 0.45, lfo1Cut: 0.08, lfo1Vib: 0.04, lfo2Rate: 0.22, lfo2Morph: 0.25,
    width: 0.88, distMode: 0, harmOct: 0,
    harmonics: [1.0, 0.62, 0.40, 0.24, 0.18, 0.12, 0.10, 0.07, 0.05, 0.04, 0.03, 0.025, 0.018, 0.012, 0.01, 0.008],
  },
  symphonyStrings: {
    name: 'Lush Symphonic Strings',
    cat: 'Symphony',
    harmLevel: 0.52, harmTilt: -0.15, wtLevel: 0.85, wtA: 6, wtB: 5, wtMorph: 0.28,
    unison: 5, detune: 17, fmDepth: 22, fmRatio: 2.0, fmDecay: 0.8,
    subLevel: 0.28, noiseLevel: 0.04, pianoHammer: 0.0, shimmer: 0.26, drive: 0.12,
    filterMode: 0, cutoff: 2900, reso: 1.2, filterEnv: 1600,
    atk: 0.42, dec: 0.95, sus: 0.84, rel: 1.75,
    lfo1Rate: 4.8, lfo1Cut: 0.05, lfo1Vib: 0.16, lfo2Rate: 0.28, lfo2Morph: 0.35,
    width: 0.95, distMode: 0, harmOct: 0,
    harmonics: [0.95, 0.72, 0.58, 0.42, 0.34, 0.26, 0.21, 0.16, 0.13, 0.10, 0.08, 0.06, 0.05, 0.04, 0.03, 0.02],
  },
  celestialChoir: {
    name: 'Celestial Angelic Choir',
    cat: 'Heavenly',
    harmLevel: 0.42, harmTilt: -0.10, wtLevel: 0.92, wtA: 4, wtB: 5, wtMorph: 0.55,
    unison: 5, detune: 20, fmDepth: 18, fmRatio: 1.0, fmDecay: 1.2,
    subLevel: 0.22, noiseLevel: 0.05, pianoHammer: 0.0, shimmer: 0.72, drive: 0.08,
    filterMode: 0, cutoff: 3400, reso: 1.5, filterEnv: 1400,
    atk: 0.55, dec: 1.1, sus: 0.88, rel: 2.2,
    lfo1Rate: 5.2, lfo1Cut: 0.08, lfo1Vib: 0.14, lfo2Rate: 0.24, lfo2Morph: 0.45,
    width: 1.0, distMode: 0, harmOct: 0,
    harmonics: [1.0, 0.78, 0.48, 0.26, 0.34, 0.20, 0.14, 0.09, 0.07, 0.05, 0.04, 0.03, 0.02, 0.015, 0.01, 0.01],
  },
  heavenlyHarp: {
    name: 'Emberwild Golden Harp',
    cat: 'Symphony',
    harmLevel: 0.76, harmTilt: 0.05, wtLevel: 0.44, wtA: 0, wtB: 3, wtMorph: 0.42,
    unison: 2, detune: 7, fmDepth: 95, fmRatio: 3.0, fmDecay: 0.16,
    subLevel: 0.10, noiseLevel: 0.02, pianoHammer: 0.55, shimmer: 0.35, drive: 0.06,
    filterMode: 0, cutoff: 5400, reso: 1.1, filterEnv: 2800,
    atk: 0.003, dec: 1.15, sus: 0.08, rel: 1.45,
    lfo1Rate: 2.2, lfo1Cut: 0.04, lfo1Vib: 0.02, lfo2Rate: 0.4, lfo2Morph: 0.2,
    width: 0.72, distMode: 0, harmOct: 0,
    harmonics: [1.0, 0.52, 0.36, 0.20, 0.14, 0.09, 0.08, 0.05, 0.04, 0.025, 0.02, 0.015, 0.01, 0.008, 0.005, 0.004],
  },
  heavenlyBell: {
    name: 'Heavenly Crystal Bell',
    cat: 'Heavenly',
    harmLevel: 0.78, harmTilt: 0.38, wtLevel: 0.58, wtA: 3, wtB: 5, wtMorph: 0.32,
    unison: 3, detune: 11, fmDepth: 420, fmRatio: 3.5, fmDecay: 0.42,
    subLevel: 0.08, noiseLevel: 0.03, pianoHammer: 0.25, shimmer: 0.68, drive: 0.06,
    filterMode: 0, cutoff: 8200, reso: 1.4, filterEnv: 3400,
    atk: 0.003, dec: 1.45, sus: 0.14, rel: 2.2,
    lfo1Rate: 1.6, lfo1Cut: 0.08, lfo1Vib: 0.06, lfo2Rate: 0.35, lfo2Morph: 0.3,
    width: 0.9, distMode: 0, harmOct: 1,
    harmonics: [0.92, 0.14, 0.74, 0.08, 0.16, 0.48, 0.06, 0.14, 0.34, 0.05, 0.07, 0.22, 0.03, 0.04, 0.14, 0.03],
  },
  glimmerCelesta: {
    name: 'Glimmerwood Celesta',
    cat: 'Emberwild',
    harmLevel: 0.70, harmTilt: 0.22, wtLevel: 0.52, wtA: 3, wtB: 0, wtMorph: 0.25,
    unison: 2, detune: 6, fmDepth: 190, fmRatio: 4.0, fmDecay: 0.18,
    subLevel: 0.05, noiseLevel: 0.02, pianoHammer: 0.65, shimmer: 0.50, drive: 0.04,
    filterMode: 0, cutoff: 7400, reso: 1.0, filterEnv: 2400,
    atk: 0.003, dec: 0.95, sus: 0.10, rel: 1.5,
    lfo1Rate: 2.4, lfo1Cut: 0.05, lfo1Vib: 0.03, lfo2Rate: 0.5, lfo2Morph: 0.2,
    width: 0.78, distMode: 0, harmOct: 1,
    harmonics: [1.0, 0.38, 0.22, 0.45, 0.10, 0.14, 0.08, 0.20, 0.05, 0.04, 0.03, 0.08, 0.02, 0.02, 0.02, 0.01],
  },
  emberBrass: {
    name: 'Ember Forge Brass Horn',
    cat: 'Emberwild',
    harmLevel: 0.65, harmTilt: 0.18, wtLevel: 0.88, wtA: 7, wtB: 1, wtMorph: 0.32,
    unison: 4, detune: 15, fmDepth: 140, fmRatio: 1.0, fmDecay: 0.45,
    subLevel: 0.52, noiseLevel: 0.04, pianoHammer: 0.0, shimmer: 0.05, drive: 0.42,
    filterMode: 0, cutoff: 1450, reso: 2.2, filterEnv: 3200,
    atk: 0.14, dec: 0.65, sus: 0.72, rel: 0.85,
    lfo1Rate: 4.2, lfo1Cut: 0.10, lfo1Vib: 0.12, lfo2Rate: 0.45, lfo2Morph: 0.28,
    width: 0.75, distMode: 0, harmOct: -1,
    harmonics: [1.0, 0.88, 0.76, 0.62, 0.50, 0.40, 0.32, 0.24, 0.18, 0.14, 0.10, 0.08, 0.06, 0.04, 0.03, 0.02],
  },
  forestFlute: {
    name: 'Woodland Breath Flute',
    cat: 'Emberwild',
    harmLevel: 0.58, harmTilt: -0.35, wtLevel: 0.64, wtA: 0, wtB: 2, wtMorph: 0.24,
    unison: 2, detune: 6, fmDepth: 32, fmRatio: 2.0, fmDecay: 0.25,
    subLevel: 0.0, noiseLevel: 0.14, pianoHammer: 0.0, shimmer: 0.22, drive: 0.05,
    filterMode: 0, cutoff: 3200, reso: 1.3, filterEnv: 1200,
    atk: 0.09, dec: 0.4, sus: 0.78, rel: 0.65,
    lfo1Rate: 5.4, lfo1Cut: 0.06, lfo1Vib: 0.18, lfo2Rate: 0.6, lfo2Morph: 0.2,
    width: 0.5, distMode: 0, harmOct: 0,
    harmonics: [1.0, 0.34, 0.18, 0.08, 0.05, 0.03, 0.02, 0.01, 0.01, 0, 0, 0, 0, 0, 0, 0],
  },
  cathedralOrgan: {
    name: 'Cathedral Pipe Organ',
    cat: 'Symphony',
    harmLevel: 0.92, harmTilt: 0.10, wtLevel: 0.35, wtA: 5, wtB: 2, wtMorph: 0.4,
    unison: 3, detune: 9, fmDepth: 12, fmRatio: 2.0, fmDecay: 0.5,
    subLevel: 0.58, noiseLevel: 0.05, pianoHammer: 0.0, shimmer: 0.32, drive: 0.14,
    filterMode: 0, cutoff: 4800, reso: 0.9, filterEnv: 600,
    atk: 0.06, dec: 0.25, sus: 0.92, rel: 1.1,
    lfo1Rate: 1.2, lfo1Cut: 0.03, lfo1Vib: 0.04, lfo2Rate: 0.3, lfo2Morph: 0.15,
    width: 0.85, distMode: 0, harmOct: 0,
    harmonics: [1.0, 0.85, 0.70, 0.82, 0.12, 0.48, 0.06, 0.56, 0.05, 0.04, 0.03, 0.22, 0.02, 0.02, 0.03, 0.16],
  },
  voidCrystal: {
    name: 'Void Spire Ethereal Pad',
    cat: 'Emberwild',
    harmLevel: 0.60, harmTilt: 0.42, wtLevel: 0.76, wtA: 3, wtB: 5, wtMorph: 0.62,
    unison: 5, detune: 24, fmDepth: 310, fmRatio: 2.5, fmDecay: 1.4,
    subLevel: 0.36, noiseLevel: 0.07, pianoHammer: 0.0, shimmer: 0.85, drive: 0.16,
    filterMode: 0, cutoff: 3800, reso: 3.2, filterEnv: 2200,
    atk: 0.65, dec: 1.4, sus: 0.76, rel: 2.8,
    lfo1Rate: 0.75, lfo1Cut: 0.28, lfo1Vib: 0.14, lfo2Rate: 0.18, lfo2Morph: 0.65,
    width: 1.0, distMode: 0, harmOct: 0,
    harmonics: [0.9, 0.22, 0.64, 0.12, 0.48, 0.18, 0.36, 0.10, 0.28, 0.08, 0.20, 0.06, 0.14, 0.05, 0.10, 0.04],
  },
  // Original Aetherplant signature presets
  cyberCrystal: {
    name: 'Celestial Aether Lead (Overdrive)',
    cat: 'Aetherplant',
    harmLevel: 0.85, harmTilt: 0.30, wtLevel: 0.72, wtA: 3, wtB: 5, wtMorph: 0.46,
    unison: 5, detune: 18, fmDepth: 260, fmRatio: 2.0, fmDecay: 0.32,
    subLevel: 0.22, noiseLevel: 0.05, pianoHammer: 0.0, shimmer: 0.48, drive: 0.30,
    filterMode: 0, cutoff: 5800, reso: 2.0, filterEnv: 3200,
    atk: 0.006, dec: 0.45, sus: 0.42, rel: 1.15,
    lfo1Rate: 1.8, lfo1Cut: 0.18, lfo1Vib: 0.08, lfo2Rate: 0.35, lfo2Morph: 0.45,
    width: 0.9, distMode: 0, harmOct: 0,
    harmonics: [1.0, 0.42, 0.78, 0.25, 0.45, 0.18, 0.34, 0.12, 0.22, 0.09, 0.15, 0.08, 0.09, 0.04, 0.07, 0.03],
  },
  aetherBass: {
    name: 'Hard Wavefold Neuro Bass',
    cat: 'Aetherplant',
    harmLevel: 0.95, harmTilt: 0.35, wtLevel: 0.55, wtA: 1, wtB: 7, wtMorph: 0.35,
    unison: 5, detune: 28, fmDepth: 840, fmRatio: 1.5, fmDecay: 0.24,
    subLevel: 0.85, noiseLevel: 0.08, pianoHammer: 0.0, shimmer: 0.0, drive: 0.78,
    filterMode: 0, cutoff: 1200, reso: 6.2, filterEnv: 4800,
    atk: 0.005, dec: 0.28, sus: 0.55, rel: 0.32,
    lfo1Rate: 2.8, lfo1Cut: 0.35, lfo1Vib: 0.05, lfo2Rate: 0.65, lfo2Morph: 0.4,
    width: 0.7, distMode: 1, harmOct: -1,
    harmonics: [1.0, 0.95, 0.88, 0.72, 0.65, 0.54, 0.46, 0.38, 0.32, 0.25, 0.21, 0.18, 0.14, 0.12, 0.10, 0.08],
  },
  crystal: {
    name: 'Aether Crystal Pluck',
    cat: 'Aetherplant',
    harmLevel: 0.78, harmTilt: 0.15, wtLevel: 0.62, wtA: 3, wtB: 5, wtMorph: 0.34,
    unison: 3, detune: 14, fmDepth: 220, fmRatio: 2.0, fmDecay: 0.28,
    subLevel: 0.28, noiseLevel: 0.05, pianoHammer: 0.22, shimmer: 0.38, drive: 0.16,
    filterMode: 0, cutoff: 4200, reso: 2.2, filterEnv: 3400,
    atk: 0.008, dec: 0.38, sus: 0.36, rel: 0.9,
    lfo1Rate: 1.8, lfo1Cut: 0.15, lfo1Vib: 0.06, lfo2Rate: 0.35, lfo2Morph: 0.35,
    width: 0.8, distMode: 0, harmOct: 0,
    harmonics: [1.0, 0.58, 0.42, 0.28, 0.22, 0.16, 0.24, 0.14, 0.12, 0.08, 0.05, 0.10, 0.04, 0.03, 0.05, 0.02],
  },
  neuro: {
    name: 'Phase FM Neuro Bass',
    cat: 'Aetherplant',
    harmLevel: 0.92, harmTilt: 0.25, wtLevel: 0.45, wtA: 1, wtB: 2, wtMorph: 0.25,
    unison: 4, detune: 26, fmDepth: 680, fmRatio: 1.5, fmDecay: 0.22,
    subLevel: 0.78, noiseLevel: 0.06, pianoHammer: 0.0, shimmer: 0.0, drive: 0.65,
    filterMode: 0, cutoff: 950, reso: 5.8, filterEnv: 4200,
    atk: 0.008, dec: 0.32, sus: 0.48, rel: 0.35,
    lfo1Rate: 3.2, lfo1Cut: 0.3, lfo1Vib: 0.04, lfo2Rate: 0.55, lfo2Morph: 0.4,
    width: 0.65, distMode: 1, harmOct: -1,
    harmonics: [1.0, 0.92, 0.85, 0.74, 0.65, 0.58, 0.48, 0.42, 0.35, 0.30, 0.24, 0.20, 0.16, 0.14, 0.11, 0.09],
  },
};
// the synced patch set from repo:aetherplant replaces and extends these (new felt piano, strings, choir, ...)
Object.assign(AETHER_PRESETS, SYNCED_PRESETS);

export function packParams64(p) {
  const out = new Float32Array(64);
  out[0] = p.harmLevel ?? 0.7;
  out[1] = p.harmTilt ?? 0;
  out[2] = p.wtLevel ?? 0.5;
  out[3] = p.wtA ?? 0;
  out[4] = p.wtB ?? 3;
  out[5] = p.wtMorph ?? 0.35;
  out[6] = p.unison ?? 3;
  out[7] = p.detune ?? 12;
  out[8] = p.fmDepth ?? 120;
  out[9] = p.fmRatio ?? 2.0;
  out[10] = p.fmDecay ?? 0.35;
  out[11] = p.subLevel ?? 0.2;
  out[12] = p.noiseLevel ?? 0.03;
  out[13] = p.pianoHammer ?? 0.0;
  out[14] = p.shimmer ?? 0.2;
  out[15] = p.drive ?? 0.12;
  out[16] = p.filterMode ?? 0;
  out[17] = p.cutoff ?? 4200;
  out[18] = p.reso ?? 1.5;
  out[19] = p.filterEnv ?? 2400;
  out[20] = p.atk ?? 0.01;
  out[21] = p.dec ?? 0.5;
  out[22] = p.sus ?? 0.45;
  out[23] = p.rel ?? 0.9;
  out[24] = p.lfo1Rate ?? 1.5;
  out[25] = p.lfo1Cut ?? 0.1;
  out[26] = p.lfo1Vib ?? 0.05;
  out[27] = p.lfo2Rate ?? 0.35;
  out[28] = p.lfo2Morph ?? 0.25;
  out[29] = p.width ?? 0.8;
  out[30] = p.distMode ?? 0;
  out[31] = p.harmOct ?? 0;
  const h = p.harmonics || [];
  for (let i = 0; i < 16; i++) out[32 + i] = h[i] ?? (1 / (i + 1));
  return out;
}

// =========================================================================
// 2. BIO-ACOUSTIC BIRD SPECIES PRESETS (14 parametric species)
// =========================================================================
export const BIRD_CONTOURS = [
  'Up-Sweep', 'Down-Sweep', 'Arch', 'Dip', 'Warble', 'Double-Chirp', 'Cascade', 'Ethereal Glide',
];

export const BIRD_SPECIES = {
  robin:       { name: 'Woodland Robin',      baseFreq: 2750, sweep: 1.38, contour: 2, trillRate: 22, trillDepth: 0.35, syllables: 4, spacing: 0.16, sylDur: 0.11, brightness: 0.32, breath: 0.06, biome: 'forest' },
  warbler:     { name: 'Forest Warbler',      baseFreq: 3500, sweep: 1.32, contour: 4, trillRate: 38, trillDepth: 0.55, syllables: 8, spacing: 0.075, sylDur: 0.055, brightness: 0.42, breath: 0.04, biome: 'forest' },
  thrush:      { name: 'Song Thrush',         baseFreq: 2150, sweep: 1.28, contour: 5, trillRate: 26, trillDepth: 0.42, syllables: 4, spacing: 0.22, sylDur: 0.15, brightness: 0.28, breath: 0.05, biome: 'forest' },
  skylark:     { name: 'Meadow Skylark',      baseFreq: 3900, sweep: 1.45, contour: 4, trillRate: 48, trillDepth: 0.65, syllables: 12, spacing: 0.055, sylDur: 0.042, brightness: 0.52, breath: 0.03, biome: 'plains' },
  nightingale: { name: 'Nightingale Cascade', baseFreq: 3100, sweep: 1.52, contour: 6, trillRate: 32, trillDepth: 0.48, syllables: 7, spacing: 0.11, sylDur: 0.095, brightness: 0.36, breath: 0.05, biome: 'glimmerwood' },
  dove:        { name: 'Mourning Dove',       baseFreq: 520,  sweep: 1.12, contour: 2, trillRate: 7,  trillDepth: 0.12, syllables: 3, spacing: 0.48, sylDur: 0.36, brightness: 0.08, breath: 0.14, biome: 'plains' },
  owl:         { name: 'Great Horned Owl',    baseFreq: 385,  sweep: 0.92, contour: 1, trillRate: 5,  trillDepth: 0.08, syllables: 4, spacing: 0.44, sylDur: 0.30, brightness: 0.06, breath: 0.18, biome: 'night' },
  finch:       { name: 'Meadow Finch',        baseFreq: 3250, sweep: 1.24, contour: 0, trillRate: 30, trillDepth: 0.38, syllables: 5, spacing: 0.09, sylDur: 0.065, brightness: 0.35, breath: 0.04, biome: 'meadow' },
  seagull:     { name: 'Coastal Seagull',     baseFreq: 1480, sweep: 1.46, contour: 2, trillRate: 14, trillDepth: 0.24, syllables: 2, spacing: 0.32, sylDur: 0.26, brightness: 0.68, breath: 0.22, biome: 'beach' },
  crow:        { name: 'Raven / Crow Caw',    baseFreq: 690,  sweep: 0.86, contour: 1, trillRate: 55, trillDepth: 0.85, syllables: 3, spacing: 0.36, sylDur: 0.22, brightness: 0.88, breath: 0.35, biome: 'dark_forest' },
  woodpecker:  { name: 'Woodpecker Drum',     baseFreq: 1120, sweep: 0.72, contour: 1, trillRate: 18, trillDepth: 0.15, syllables: 9, spacing: 0.055, sylDur: 0.024, brightness: 0.75, breath: 0.45, biome: 'forest' },
  frostJay:    { name: 'Frost Spire Jay',     baseFreq: 3850, sweep: 1.35, contour: 3, trillRate: 20, trillDepth: 0.28, syllables: 3, spacing: 0.18, sylDur: 0.12, brightness: 0.62, breath: 0.08, biome: 'snow' },
  glimmerbird: { name: 'Glimmerwood Sprite',  baseFreq: 560, sweep: 0.78, contour: 7, trillRate: 3.5, trillDepth: 0.08, syllables: 2, spacing: 0.85, sylDur: 0.6, brightness: 0.1, breath: 0.3, biome: 'magic' },   // a far, low, sinking call (was 2560 Hz x1.5 trilled at 11 Hz: Leif's "mouse")
  voidPhoenix: { name: 'Void Phoenix Call',   baseFreq: 1760, sweep: 1.62, contour: 7, trillRate: 8,  trillDepth: 0.32, syllables: 2, spacing: 0.55, sylDur: 0.52, brightness: 0.58, breath: 0.12, biome: 'void' },
};

// =========================================================================
// 3. EMBERWILD PARAMETRIC SFX PRESETS (for Rust synthRenderSfx)
// =========================================================================
export const SFX_PRESETS = {
  stoneMine:    { name: 'Stone Mine Hit',     cat: 'Blocks', kind: 0, pitch: 1.0,  dur: 0.24, resonance: 0.28, grit: 0.65, brightness: 0.45 },
  stoneBreak:   { name: 'Stone Crumble',      cat: 'Blocks', kind: 0, pitch: 0.78, dur: 0.42, resonance: 0.35, grit: 0.85, brightness: 0.40 },
  woodChop:     { name: 'Wood Chop',          cat: 'Blocks', kind: 1, pitch: 1.05, dur: 0.22, resonance: 0.42, grit: 0.45, brightness: 0.48 },
  woodPlace:    { name: 'Timber Thunk',       cat: 'Blocks', kind: 1, pitch: 0.82, dur: 0.18, resonance: 0.38, grit: 0.30, brightness: 0.35 },
  glassShatter: { name: 'Glass Shatter',      cat: 'Blocks', kind: 2, pitch: 1.35, dur: 0.65, resonance: 0.62, grit: 0.78, brightness: 0.92 },
  crystalChime: { name: 'Cave Crystal Chime', cat: 'Blocks', kind: 2, pitch: 1.15, dur: 1.45, resonance: 0.88, grit: 0.12, brightness: 0.85 },
  metalClank:   { name: 'Iron Clank',         cat: 'Blocks', kind: 3, pitch: 1.0,  dur: 0.58, resonance: 0.72, grit: 0.35, brightness: 0.75 },
  anvilForge:   { name: 'Anvil Hammer Forge', cat: 'Combat', kind: 3, pitch: 1.24, dur: 1.25, resonance: 0.92, grit: 0.42, brightness: 0.88 },
  bellToll:     { name: 'Settlement Bell',    cat: 'World',  kind: 3, pitch: 0.56, dur: 2.60, resonance: 0.96, grit: 0.10, brightness: 0.62 },
  swordSlash:   { name: 'Sword Slash',        cat: 'Combat', kind: 4, pitch: 1.15, dur: 0.28, resonance: 0.45, grit: 0.50, brightness: 0.78 },
  heavyCrit:    { name: 'Critical Strike',    cat: 'Combat', kind: 4, pitch: 0.85, dur: 0.36, resonance: 0.72, grit: 0.75, brightness: 0.90 },
  bowTwang:     { name: 'Bow Twang & Arrow',  cat: 'Combat', kind: 5, pitch: 1.0,  dur: 0.38, resonance: 0.55, grit: 0.25, brightness: 0.62 },
  explosion:    { name: 'TNT / Blast Boom',   cat: 'Combat', kind: 6, pitch: 0.92, dur: 1.85, resonance: 0.65, grit: 0.85, brightness: 0.55 },
  thunderClap:  { name: 'Storm Thunder',      cat: 'World',  kind: 6, pitch: 0.58, dur: 2.90, resonance: 0.82, grit: 0.60, brightness: 0.38 },
  enchantGlow:  { name: 'Enchantment Shimmer',cat: 'Magic',  kind: 7, pitch: 1.0,  dur: 1.75, resonance: 0.85, grit: 0.08, brightness: 0.82 },
  heavenlyBless:{ name: 'Heavenly 528Hz Aura',cat: 'Magic',  kind: 7, pitch: 1.0,  dur: 2.40, resonance: 0.94, grit: 0.05, brightness: 0.92 },
  portalHum:    { name: 'Ember Portal Hum',   cat: 'Magic',  kind: 8, pitch: 0.95, dur: 2.20, resonance: 0.78, grit: 0.22, brightness: 0.52 },
  beaconPower:  { name: 'Beacon Activate',    cat: 'Magic',  kind: 8, pitch: 1.65, dur: 1.90, resonance: 0.88, grit: 0.12, brightness: 0.86 },
  waterSplash:  { name: 'Water Splash',       cat: 'World',  kind: 9, pitch: 1.0,  dur: 0.68, resonance: 0.45, grit: 0.35, brightness: 0.62 },
  potionBubble: { name: 'Alchemy Brew Pop',   cat: 'Magic',  kind: 9, pitch: 1.55, dur: 0.42, resonance: 0.68, grit: 0.15, brightness: 0.72 },
  xpOrb:        { name: 'XP Orb Chime',       cat: 'UI',     kind: 10, pitch: 1.85, dur: 0.52, resonance: 0.74, grit: 0.05, brightness: 0.82 },
  levelUp:      { name: 'Level Up (Iron Shield Cathedral)', cat: 'UI', kind: 3, pitch: 0.80, dur: 0.62, resonance: 0.82, grit: 0.56, brightness: 0.66 },
  uiClick:      { name: 'UI Stone Click',     cat: 'UI',     kind: 11, pitch: 1.25, dur: 0.08, resonance: 0.25, grit: 0.35, brightness: 0.65 },
  itemPop:      { name: 'Item Pickup Pop',    cat: 'UI',     kind: 11, pitch: 0.92, dur: 0.11, resonance: 0.45, grit: 0.12, brightness: 0.55 },
};

// =========================================================================
// 4. STEREO BUFFER CREATION + LRU CACHE (WASM + JS FALLBACK)
// =========================================================================
function stereoToAudioBuffer(ctx, stereo, sr) {
  if (!stereo || !stereo.left.length) return null;
  const n = stereo.left.length;
  const buf = ctx.createBuffer(2, n, sr);
  buf.getChannelData(0).set(stereo.left);
  buf.getChannelData(1).set(stereo.right);
  return buf;
}

const voiceCache = new Map();
const MAX_CACHE = 72;

function cacheGet(key) {
  const v = voiceCache.get(key);
  if (v) {
    voiceCache.delete(key);
    voiceCache.set(key, v);
  }
  return v;
}
function cacheSet(key, val) {
  if (voiceCache.size >= MAX_CACHE) {
    voiceCache.delete(voiceCache.keys().next().value);
  }
  voiceCache.set(key, val);
}

/**
 * Render a parametric synth voice into a stereo AudioBuffer via Rust/WASM.
 * Returns null if WASM is not yet loaded (caller can gracefully fall back to Web Audio osc).
 */
export function renderVoiceBuffer(ctx, presetOrKey, freq, dur, vel = 0.82, seed = 1, useCache = true) {
  if (!ctx || !core.hasSynth()) return null;
  const preset = typeof presetOrKey === 'string' ? AETHER_PRESETS[presetOrKey] : presetOrKey;
  if (!preset) return null;
  const sr = ctx.sampleRate || 44100;
  // Quantize cache key gently so repeated symphony/piano notes hit cache instantaneously
  const qf = Math.round(freq * 4);
  const qd = Math.round(dur * 10);
  const key = useCache && typeof presetOrKey === 'string' ? `${presetOrKey}:${sr}:${qf}:${qd}` : null;
  if (key) {
    const hit = cacheGet(key);
    if (hit) return hit;
  }
  const p64 = packParams64(preset);
  const stereo = core.synthRenderVoice(p64, sr, freq, dur, vel, seed);
  const buf = stereoToAudioBuffer(ctx, stereo, sr);
  if (key && buf) cacheSet(key, buf);
  return buf;
}

/**
 * Render a bio-acoustic parametric bird chirp into a stereo AudioBuffer via Rust/WASM.
 */
export function renderBirdBuffer(ctx, specOrKey, seed = (Math.random() * 1e9) | 0) {
  if (!ctx || !core.hasSynth()) return null;
  const b = typeof specOrKey === 'string' ? BIRD_SPECIES[specOrKey] : specOrKey;
  if (!b) return null;
  const sr = ctx.sampleRate || 44100;
  const stereo = core.synthRenderBird(
    sr, b.baseFreq, b.sweep, b.contour,
    b.trillRate, b.trillDepth, b.syllables, b.spacing,
    b.sylDur, b.brightness, b.breath, seed,
  );
  return stereoToAudioBuffer(ctx, stereo, sr);
}

/**
 * Render a parametric game SFX into a stereo AudioBuffer via Rust/WASM.
 */
export function renderSfxBuffer(ctx, sfxOrKey, seed = (Math.random() * 1e9) | 0) {
  if (!ctx || !core.hasSynth()) return null;
  const s = typeof sfxOrKey === 'string' ? SFX_PRESETS[sfxOrKey] : sfxOrKey;
  if (!s) return null;
  const sr = ctx.sampleRate || 44100;
  const stereo = core.synthRenderSfx(
    sr, s.kind, s.pitch, s.dur, s.resonance, s.grit, s.brightness, seed,
  );
  return stereoToAudioBuffer(ctx, stereo, sr);
}

/**
 * Render a stereo Heavenly Shimmer / Acoustic Reverb IR via Rust/WASM.
 */
export function renderReverbIRBuffer(ctx, preset = 0, dur = 3.6, damp = 0.68, shimmer = 0.65) {
  if (!ctx || !core.hasSynth()) return null;
  const sr = ctx.sampleRate || 44100;
  const stereo = core.synthRenderReverbIR(sr, preset, dur, damp, shimmer);
  return stereoToAudioBuffer(ctx, stereo, sr);
}

/**
 * Encode stereo Float32Arrays to a 16-bit PCM WAV Blob (for 1-click download in Aetherplant Studio).
 */
export function encodeWav(left, right, sampleRate = 44100) {
  const n = left.length;
  const numChannels = right ? 2 : 1;
  const bytesPerSample = 2;
  const dataSize = n * numChannels * bytesPerSample;
  const buf = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buf);
  const writeStr = (off, str) => { for (let i = 0; i < str.length; i++) view.setUint8(off + i, str.charCodeAt(i)); };
  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * numChannels * bytesPerSample, true);
  view.setUint16(32, numChannels * bytesPerSample, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);
  let off = 44;
  for (let i = 0; i < n; i++) {
    const l = Math.max(-1, Math.min(1, left[i]));
    view.setInt16(off, l < 0 ? l * 0x8000 : l * 0x7fff, true);
    off += 2;
    if (right) {
      const r = Math.max(-1, Math.min(1, right[i]));
      view.setInt16(off, r < 0 ? r * 0x8000 : r * 0x7fff, true);
      off += 2;
    }
  }
  return new Blob([buf], { type: 'audio/wav' });
}

export function clearVoiceCache() { voiceCache.clear(); }
export const hasWasmSynth = () => core.hasSynth();
