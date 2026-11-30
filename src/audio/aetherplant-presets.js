// Synced from repo:aetherplant/web/js/presets.js (86debce, 2026-11-28: + alphaPluck, moogBass, darkTapePad): voice patches, SFX presets and name tables for the Rust DSP in core/src/synth.rs.
// Universal Procedural Presets: Warm Felt Piano, Concert Grand, Symphonic Strings,
// Celestial Choir, Sub/Reese/Neuro/Acid Bass, Drums, 14 Bird Species, 24 Game SFX, and 9 Grand Reverb IRs.

export const WAVETABLE_NAMES = [
  'Pure Sine', 'Warm Analog Saw', 'Hollow Woodwind', 'Glass Crystal',
  'Warm Vocal Formant', 'Celestial Choir Halo', 'Bowed Symphonic Strings',
  'Ember Brass Horn', 'Warm Felt Piano Body', 'Neuro / Acid Reese',
];

export const REVERB_IR_NAMES = [
  'Long Concert Hall (11s Liquid Velvet)',
  'Endless Cosmic Space (13s Silk + Shimmer)',
  'Grand Stone Cathedral (9.5s Lush)',
  'Minecraft Warm Felt Hall (5.5s)',
  'Deep Stone Cavern (7.5s Dark Vast)',
  'Deep Northern Forest (48-Trunk Canopy)',
  'Ember Realm Vault (5.5s Warm Vast)',
  'Void Spire (10s Ethereal Floating)',
  'Vintage Studio Plate (4.5s Silky)',
];

export const DRUM_NAMES = [
  'Warm 808 Sub Kick', 'Hard Distorted Kick', 'Warm Acoustic Snare', 'Wood Rim / Clave',
  'Closed Hi-Hat', 'Open Shimmer Hat', 'Orchestral Timpani', 'Cathedral Anvil Strike',
];

export const MATERIAL_NAMES = [
  'Stone / Cobble', 'Duskstone / Slate', 'Wood / Oak Log', 'Planks / Bamboo',
  'Grass / Turf', 'Dirt / Mud', 'Gravel', 'Sand',
  'Snow', 'Ice', 'Glass', 'Metal / Iron',
  'Crystal / Amethyst', 'Leaves / Foliage', 'Wool / Cloth', 'Slime / Water',
];

export const MATERIAL_ACTIONS = ['Footstep', 'Dig / Mine', 'Break / Shatter', 'Place', 'Heavy Land'];

export const WEATHER_NAMES = [
  'Mountain Wind', 'Forest Breeze & Leaves', 'Soft Rain', 'Thunderstorm & Downpour',
  'Flowing River / Brook', 'Ocean Waves', 'Campfire Crackle', 'Bubbling Lava',
  'Cave Drips & Air', 'Night Crickets & Meadow',
];

export const PRESETS = {
  alphaPluck: {
    name: 'Dark Moll Pluck (Shadowy Mysterious 2011)',
    cat: 'Alpha Dark',
    harmLevel: 0.72, harmTilt: -0.58, wtLevel: 0.60, wtA: 2, wtB: 8, wtMorph: 0.38,
    unison: 3, detune: 11, fmDepth: 55, fmRatio: 2.0, fmDecay: 0.14,
    subLevel: 0.24, noiseLevel: 0.02, pianoHammer: 0.45, shimmer: 0.10, drive: 0.18,
    filterMode: 0, cutoff: 680, reso: 2.6, filterEnv: 1150,
    atk: 0.006, dec: 1.05, sus: 0.05, rel: 2.6,
    lfo1Rate: 0.42, lfo1Cut: 0.12, lfo1Vib: 0.08, lfo2Rate: 0.18, lfo2Morph: 0.28,
    width: 0.88, distMode: 0, harmOct: 0,
    harmonics: [1.0, 0.34, 0.42, 0.12, 0.16, 0.06, 0.08, 0.03, 0.04, 0.02, 0.02, 0.01, 0.01, 0, 0, 0],
  },
  moogBass: {
    name: 'Dark Subterranean Moog Bass (Deep Ladder)',
    cat: 'Alpha Dark',
    harmLevel: 0.84, harmTilt: -0.68, wtLevel: 0.90, wtA: 1, wtB: 9, wtMorph: 0.24,
    unison: 3, detune: 12, fmDepth: 18, fmRatio: 1.0, fmDecay: 0.25,
    subLevel: 0.98, noiseLevel: 0.01, pianoHammer: 0.0, shimmer: 0.0, drive: 0.42,
    filterMode: 0, cutoff: 195, reso: 3.1, filterEnv: 380,
    atk: 0.018, dec: 0.75, sus: 0.78, rel: 0.85,
    lfo1Rate: 0.35, lfo1Cut: 0.12, lfo1Vib: 0.02, lfo2Rate: 0.14, lfo2Morph: 0.15,
    width: 0.32, distMode: 0, harmOct: -1,
    harmonics: [1.0, 0.65, 0.42, 0.26, 0.16, 0.10, 0.06, 0.03, 0.02, 0.01, 0, 0, 0, 0, 0, 0],
  },
  darkTapePad: {
    name: 'Mysterious Dark Tape Pad (Alpha Fog)',
    cat: 'Alpha Dark',
    harmLevel: 0.48, harmTilt: -0.55, wtLevel: 0.86, wtA: 2, wtB: 6, wtMorph: 0.44,
    unison: 5, detune: 21, fmDepth: 24, fmRatio: 1.5, fmDecay: 1.4,
    subLevel: 0.38, noiseLevel: 0.045, pianoHammer: 0.0, shimmer: 0.18, drive: 0.16,
    filterMode: 0, cutoff: 980, reso: 1.8, filterEnv: 640,
    atk: 0.95, dec: 1.8, sus: 0.82, rel: 3.4,
    lfo1Rate: 0.32, lfo1Cut: 0.18, lfo1Vib: 0.11, lfo2Rate: 0.14, lfo2Morph: 0.42,
    width: 0.96, distMode: 0, harmOct: 0,
    harmonics: [1.0, 0.52, 0.44, 0.18, 0.22, 0.10, 0.08, 0.05, 0.04, 0.02, 0.02, 0.01, 0.01, 0, 0, 0],
  },
  feltPiano: {
    name: 'Nostalgic Felt Piano (C418 / Minecraft Style)',
    cat: 'Piano',
    harmLevel: 0.64, harmTilt: -0.45, wtLevel: 0.56, wtA: 8, wtB: 0, wtMorph: 0.25,
    unison: 3, detune: 3, fmDepth: 16, fmRatio: 2.0, fmDecay: 0.12,
    subLevel: 0.10, noiseLevel: 0.015, pianoHammer: 0.90, shimmer: 0.12, drive: 0.05,
    filterMode: 0, cutoff: 2600, reso: 0.7, filterEnv: 1800,
    atk: 0.008, dec: 2.6, sus: 0.14, rel: 2.4,
    lfo1Rate: 0.35, lfo1Cut: 0.02, lfo1Vib: 0.0, lfo2Rate: 0.18, lfo2Morph: 0.05,
    width: 0.72, distMode: 0, harmOct: 0,
    harmonics: [1.0, 0.44, 0.22, 0.12, 0.07, 0.04, 0.025, 0.015, 0.01, 0.006, 0.004, 0.003, 0.002, 0.001, 0.001, 0.0],
  },
  grandPiano: {
    name: 'Concert Grand Piano (Steinway Warmth)',
    cat: 'Piano',
    harmLevel: 0.72, harmTilt: -0.28, wtLevel: 0.42, wtA: 8, wtB: 3, wtMorph: 0.18,
    unison: 3, detune: 4, fmDepth: 28, fmRatio: 2.0, fmDecay: 0.14,
    subLevel: 0.12, noiseLevel: 0.018, pianoHammer: 0.80, shimmer: 0.18, drive: 0.06,
    filterMode: 0, cutoff: 3800, reso: 0.8, filterEnv: 2800,
    atk: 0.005, dec: 2.2, sus: 0.18, rel: 1.9,
    lfo1Rate: 0.4, lfo1Cut: 0.02, lfo1Vib: 0.0, lfo2Rate: 0.22, lfo2Morph: 0.06,
    width: 0.78, distMode: 0, harmOct: 0,
    harmonics: [1.0, 0.54, 0.32, 0.19, 0.12, 0.08, 0.05, 0.035, 0.022, 0.015, 0.01, 0.008, 0.006, 0.004, 0.003, 0.002],
  },
  heavenlyPiano: {
    name: 'Heavenly Shimmer Piano (Endless Glow)',
    cat: 'Heavenly',
    harmLevel: 0.65, harmTilt: -0.10, wtLevel: 0.48, wtA: 8, wtB: 5, wtMorph: 0.38,
    unison: 3, detune: 6, fmDepth: 36, fmRatio: 2.0, fmDecay: 0.20,
    subLevel: 0.15, noiseLevel: 0.015, pianoHammer: 0.75, shimmer: 0.62, drive: 0.05,
    filterMode: 0, cutoff: 4200, reso: 0.9, filterEnv: 2400,
    atk: 0.007, dec: 2.8, sus: 0.22, rel: 2.6,
    lfo1Rate: 0.35, lfo1Cut: 0.06, lfo1Vib: 0.02, lfo2Rate: 0.18, lfo2Morph: 0.22,
    width: 0.92, distMode: 0, harmOct: 0,
    harmonics: [1.0, 0.58, 0.35, 0.20, 0.14, 0.09, 0.06, 0.04, 0.03, 0.02, 0.015, 0.01, 0.008, 0.006, 0.004, 0.003],
  },
  symphonyStrings: {
    name: 'Lush Symphonic Strings & Cello',
    cat: 'Symphony',
    harmLevel: 0.45, harmTilt: -0.25, wtLevel: 0.88, wtA: 6, wtB: 5, wtMorph: 0.26,
    unison: 5, detune: 15, fmDepth: 14, fmRatio: 2.0, fmDecay: 0.9,
    subLevel: 0.26, noiseLevel: 0.03, pianoHammer: 0.0, shimmer: 0.24, drive: 0.08,
    filterMode: 0, cutoff: 2300, reso: 1.0, filterEnv: 1200,
    atk: 0.65, dec: 1.2, sus: 0.86, rel: 2.4,
    lfo1Rate: 4.5, lfo1Cut: 0.04, lfo1Vib: 0.14, lfo2Rate: 0.22, lfo2Morph: 0.32,
    width: 0.98, distMode: 0, harmOct: 0,
    harmonics: [0.95, 0.68, 0.50, 0.36, 0.28, 0.20, 0.15, 0.11, 0.08, 0.06, 0.05, 0.04, 0.03, 0.02, 0.015, 0.01],
  },
  celestialChoir: {
    name: 'Celestial Angelic Choir',
    cat: 'Heavenly',
    harmLevel: 0.38, harmTilt: -0.18, wtLevel: 0.94, wtA: 4, wtB: 5, wtMorph: 0.55,
    unison: 5, detune: 18, fmDepth: 12, fmRatio: 1.0, fmDecay: 1.4,
    subLevel: 0.20, noiseLevel: 0.04, pianoHammer: 0.0, shimmer: 0.72, drive: 0.06,
    filterMode: 0, cutoff: 2800, reso: 1.2, filterEnv: 1100,
    atk: 0.85, dec: 1.4, sus: 0.90, rel: 3.0,
    lfo1Rate: 4.9, lfo1Cut: 0.06, lfo1Vib: 0.12, lfo2Rate: 0.20, lfo2Morph: 0.42,
    width: 1.0, distMode: 0, harmOct: 0,
    harmonics: [1.0, 0.74, 0.44, 0.24, 0.30, 0.16, 0.11, 0.07, 0.05, 0.04, 0.03, 0.02, 0.015, 0.01, 0.01, 0.008],
  },
  heavenlyHarp: {
    name: 'Golden Medieval Harp',
    cat: 'Symphony',
    harmLevel: 0.72, harmTilt: -0.05, wtLevel: 0.45, wtA: 8, wtB: 3, wtMorph: 0.38,
    unison: 2, detune: 6, fmDepth: 75, fmRatio: 3.0, fmDecay: 0.14,
    subLevel: 0.08, noiseLevel: 0.015, pianoHammer: 0.58, shimmer: 0.32, drive: 0.04,
    filterMode: 0, cutoff: 4600, reso: 1.0, filterEnv: 2200,
    atk: 0.004, dec: 1.5, sus: 0.08, rel: 1.9,
    lfo1Rate: 2.0, lfo1Cut: 0.03, lfo1Vib: 0.02, lfo2Rate: 0.35, lfo2Morph: 0.18,
    width: 0.76, distMode: 0, harmOct: 0,
    harmonics: [1.0, 0.50, 0.34, 0.18, 0.12, 0.08, 0.06, 0.04, 0.03, 0.02, 0.015, 0.01, 0.008, 0.005, 0.004, 0.002],
  },
  heavenlyBell: {
    name: 'Heavenly Crystal Bell',
    cat: 'Heavenly',
    harmLevel: 0.74, harmTilt: 0.30, wtLevel: 0.56, wtA: 3, wtB: 5, wtMorph: 0.34,
    unison: 3, detune: 9, fmDepth: 340, fmRatio: 3.5, fmDecay: 0.38,
    subLevel: 0.06, noiseLevel: 0.02, pianoHammer: 0.22, shimmer: 0.70, drive: 0.04,
    filterMode: 0, cutoff: 7200, reso: 1.2, filterEnv: 2600,
    atk: 0.004, dec: 1.8, sus: 0.12, rel: 2.8,
    lfo1Rate: 1.4, lfo1Cut: 0.06, lfo1Vib: 0.05, lfo2Rate: 0.30, lfo2Morph: 0.28,
    width: 0.92, distMode: 0, harmOct: 1,
    harmonics: [0.92, 0.12, 0.72, 0.07, 0.14, 0.44, 0.05, 0.12, 0.30, 0.04, 0.06, 0.18, 0.03, 0.03, 0.12, 0.02],
  },
  glimmerCelesta: {
    name: 'Glimmerwood Celesta',
    cat: 'Emberwild',
    harmLevel: 0.68, harmTilt: 0.18, wtLevel: 0.50, wtA: 3, wtB: 8, wtMorph: 0.32,
    unison: 2, detune: 5, fmDepth: 150, fmRatio: 4.0, fmDecay: 0.16,
    subLevel: 0.04, noiseLevel: 0.015, pianoHammer: 0.62, shimmer: 0.48, drive: 0.04,
    filterMode: 0, cutoff: 6400, reso: 0.9, filterEnv: 2000,
    atk: 0.004, dec: 1.2, sus: 0.10, rel: 1.9,
    lfo1Rate: 2.0, lfo1Cut: 0.04, lfo1Vib: 0.02, lfo2Rate: 0.4, lfo2Morph: 0.18,
    width: 0.80, distMode: 0, harmOct: 1,
    harmonics: [1.0, 0.36, 0.20, 0.42, 0.09, 0.12, 0.07, 0.18, 0.04, 0.03, 0.02, 0.06, 0.02, 0.015, 0.01, 0.01],
  },
  forestFlute: {
    name: 'Woodland Breath Flute',
    cat: 'Emberwild',
    harmLevel: 0.56, harmTilt: -0.38, wtLevel: 0.62, wtA: 0, wtB: 2, wtMorph: 0.24,
    unison: 2, detune: 5, fmDepth: 24, fmRatio: 2.0, fmDecay: 0.25,
    subLevel: 0.0, noiseLevel: 0.12, pianoHammer: 0.0, shimmer: 0.22, drive: 0.04,
    filterMode: 0, cutoff: 2800, reso: 1.2, filterEnv: 1000,
    atk: 0.12, dec: 0.5, sus: 0.78, rel: 0.9,
    lfo1Rate: 5.2, lfo1Cut: 0.05, lfo1Vib: 0.16, lfo2Rate: 0.5, lfo2Morph: 0.18,
    width: 0.55, distMode: 0, harmOct: 0,
    harmonics: [1.0, 0.30, 0.15, 0.06, 0.04, 0.02, 0.01, 0.01, 0, 0, 0, 0, 0, 0, 0, 0],
  },
  cathedralOrgan: {
    name: 'Grand Cathedral Pipe Organ',
    cat: 'Symphony',
    harmLevel: 0.90, harmTilt: 0.06, wtLevel: 0.36, wtA: 5, wtB: 2, wtMorph: 0.38,
    unison: 3, detune: 8, fmDepth: 10, fmRatio: 2.0, fmDecay: 0.5,
    subLevel: 0.58, noiseLevel: 0.04, pianoHammer: 0.0, shimmer: 0.36, drive: 0.12,
    filterMode: 0, cutoff: 4200, reso: 0.9, filterEnv: 500,
    atk: 0.08, dec: 0.3, sus: 0.92, rel: 1.5,
    lfo1Rate: 1.0, lfo1Cut: 0.03, lfo1Vib: 0.03, lfo2Rate: 0.25, lfo2Morph: 0.14,
    width: 0.88, distMode: 0, harmOct: 0,
    harmonics: [1.0, 0.82, 0.66, 0.78, 0.10, 0.44, 0.05, 0.50, 0.04, 0.03, 0.02, 0.18, 0.02, 0.02, 0.02, 0.12],
  },
  emberBrass: {
    name: 'Ember Forge Brass Horn',
    cat: 'Emberwild',
    harmLevel: 0.62, harmTilt: 0.15, wtLevel: 0.86, wtA: 7, wtB: 1, wtMorph: 0.30,
    unison: 4, detune: 14, fmDepth: 120, fmRatio: 1.0, fmDecay: 0.45,
    subLevel: 0.50, noiseLevel: 0.03, pianoHammer: 0.0, shimmer: 0.05, drive: 0.36,
    filterMode: 0, cutoff: 1350, reso: 2.0, filterEnv: 2800,
    atk: 0.18, dec: 0.75, sus: 0.74, rel: 1.0,
    lfo1Rate: 4.0, lfo1Cut: 0.08, lfo1Vib: 0.10, lfo2Rate: 0.4, lfo2Morph: 0.24,
    width: 0.78, distMode: 0, harmOct: -1,
    harmonics: [1.0, 0.86, 0.72, 0.58, 0.46, 0.36, 0.28, 0.20, 0.15, 0.11, 0.08, 0.06, 0.04, 0.03, 0.02, 0.015],
  },
  voidCrystal: {
    name: 'Void Spire Endless Pad',
    cat: 'Emberwild',
    harmLevel: 0.58, harmTilt: 0.36, wtLevel: 0.78, wtA: 3, wtB: 5, wtMorph: 0.62,
    unison: 5, detune: 22, fmDepth: 260, fmRatio: 2.5, fmDecay: 1.5,
    subLevel: 0.32, noiseLevel: 0.06, pianoHammer: 0.0, shimmer: 0.88, drive: 0.12,
    filterMode: 0, cutoff: 3400, reso: 2.8, filterEnv: 1800,
    atk: 0.9, dec: 1.6, sus: 0.78, rel: 3.6,
    lfo1Rate: 0.55, lfo1Cut: 0.24, lfo1Vib: 0.12, lfo2Rate: 0.15, lfo2Morph: 0.60,
    width: 1.0, distMode: 0, harmOct: 0,
    harmonics: [0.9, 0.20, 0.60, 0.10, 0.44, 0.16, 0.32, 0.09, 0.24, 0.07, 0.18, 0.05, 0.12, 0.04, 0.09, 0.03],
  },
  // Bass & Electronic Sound Design
  subWarmBass: {
    name: 'Deep Analog Sub Bass',
    cat: 'Bass',
    harmLevel: 0.55, harmTilt: -0.6, wtLevel: 0.75, wtA: 0, wtB: 1, wtMorph: 0.22,
    unison: 2, detune: 6, fmDepth: 45, fmRatio: 1.0, fmDecay: 0.18,
    subLevel: 0.92, noiseLevel: 0.0, pianoHammer: 0.0, shimmer: 0.0, drive: 0.28,
    filterMode: 0, cutoff: 420, reso: 1.4, filterEnv: 680,
    atk: 0.008, dec: 0.45, sus: 0.78, rel: 0.38,
    lfo1Rate: 1.2, lfo1Cut: 0.05, lfo1Vib: 0.0, lfo2Rate: 0.3, lfo2Morph: 0.12,
    width: 0.2, distMode: 0, harmOct: -1,
    harmonics: [1.0, 0.45, 0.22, 0.10, 0.05, 0.02, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  },
  reeseBass: {
    name: 'Cinematic Reese Bass',
    cat: 'Bass',
    harmLevel: 0.78, harmTilt: 0.10, wtLevel: 0.85, wtA: 9, wtB: 1, wtMorph: 0.42,
    unison: 5, detune: 26, fmDepth: 180, fmRatio: 1.0, fmDecay: 0.35,
    subLevel: 0.78, noiseLevel: 0.04, pianoHammer: 0.0, shimmer: 0.0, drive: 0.52,
    filterMode: 0, cutoff: 820, reso: 3.4, filterEnv: 1800,
    atk: 0.025, dec: 0.6, sus: 0.82, rel: 0.55,
    lfo1Rate: 0.85, lfo1Cut: 0.22, lfo1Vib: 0.03, lfo2Rate: 0.35, lfo2Morph: 0.45,
    width: 0.82, distMode: 0, harmOct: -1,
    harmonics: [1.0, 0.88, 0.76, 0.64, 0.54, 0.44, 0.36, 0.28, 0.22, 0.18, 0.14, 0.10, 0.08, 0.06, 0.04, 0.03],
  },
  aetherBass: {
    name: 'Hard Wavefold Neuro Bass',
    cat: 'Bass',
    harmLevel: 0.95, harmTilt: 0.35, wtLevel: 0.62, wtA: 9, wtB: 7, wtMorph: 0.38,
    unison: 5, detune: 28, fmDepth: 820, fmRatio: 1.5, fmDecay: 0.24,
    subLevel: 0.85, noiseLevel: 0.06, pianoHammer: 0.0, shimmer: 0.0, drive: 0.78,
    filterMode: 0, cutoff: 1200, reso: 6.2, filterEnv: 4600,
    atk: 0.005, dec: 0.28, sus: 0.55, rel: 0.32,
    lfo1Rate: 2.8, lfo1Cut: 0.35, lfo1Vib: 0.05, lfo2Rate: 0.65, lfo2Morph: 0.4,
    width: 0.72, distMode: 1, harmOct: -1,
    harmonics: [1.0, 0.95, 0.88, 0.72, 0.65, 0.54, 0.46, 0.38, 0.32, 0.25, 0.21, 0.18, 0.14, 0.12, 0.10, 0.08],
  },
  cyberCrystal: {
    name: 'Celestial Aether Lead (Overdrive)',
    cat: 'Lead',
    harmLevel: 0.85, harmTilt: 0.28, wtLevel: 0.72, wtA: 3, wtB: 5, wtMorph: 0.46,
    unison: 5, detune: 18, fmDepth: 240, fmRatio: 2.0, fmDecay: 0.30,
    subLevel: 0.20, noiseLevel: 0.04, pianoHammer: 0.0, shimmer: 0.52, drive: 0.26,
    filterMode: 0, cutoff: 5400, reso: 2.0, filterEnv: 3000,
    atk: 0.006, dec: 0.45, sus: 0.42, rel: 1.25,
    lfo1Rate: 1.8, lfo1Cut: 0.16, lfo1Vib: 0.07, lfo2Rate: 0.35, lfo2Morph: 0.45,
    width: 0.92, distMode: 0, harmOct: 0,
    harmonics: [1.0, 0.42, 0.78, 0.25, 0.45, 0.18, 0.34, 0.12, 0.22, 0.09, 0.15, 0.08, 0.09, 0.04, 0.07, 0.03],
  },
  crystal: {
    name: 'Aether Crystal Pluck',
    cat: 'Lead',
    harmLevel: 0.78, harmTilt: 0.15, wtLevel: 0.62, wtA: 3, wtB: 5, wtMorph: 0.34,
    unison: 3, detune: 14, fmDepth: 200, fmRatio: 2.0, fmDecay: 0.26,
    subLevel: 0.24, noiseLevel: 0.04, pianoHammer: 0.22, shimmer: 0.40, drive: 0.14,
    filterMode: 0, cutoff: 4200, reso: 2.0, filterEnv: 3200,
    atk: 0.008, dec: 0.42, sus: 0.34, rel: 1.0,
    lfo1Rate: 1.6, lfo1Cut: 0.14, lfo1Vib: 0.05, lfo2Rate: 0.35, lfo2Morph: 0.35,
    width: 0.82, distMode: 0, harmOct: 0,
    harmonics: [1.0, 0.58, 0.42, 0.28, 0.22, 0.16, 0.24, 0.14, 0.12, 0.08, 0.05, 0.10, 0.04, 0.03, 0.05, 0.02],
  },
};

export function packParams64(p) {
  const o = new Float32Array(64);
  o[0] = p.harmLevel ?? 0.65; o[1] = p.harmTilt ?? 0; o[2] = p.wtLevel ?? 0.5;
  o[3] = p.wtA ?? 8; o[4] = p.wtB ?? 5; o[5] = p.wtMorph ?? 0.3;
  o[6] = p.unison ?? 3; o[7] = p.detune ?? 8; o[8] = p.fmDepth ?? 40;
  o[9] = p.fmRatio ?? 2; o[10] = p.fmDecay ?? 0.25; o[11] = p.subLevel ?? 0.15;
  o[12] = p.noiseLevel ?? 0.02; o[13] = p.pianoHammer ?? 0; o[14] = p.shimmer ?? 0.2;
  o[15] = p.drive ?? 0.08; o[16] = p.filterMode ?? 0; o[17] = p.cutoff ?? 3800;
  o[18] = p.reso ?? 1.2; o[19] = p.filterEnv ?? 2000; o[20] = p.atk ?? 0.01;
  o[21] = p.dec ?? 1.2; o[22] = p.sus ?? 0.3; o[23] = p.rel ?? 1.6;
  o[24] = p.lfo1Rate ?? 1.2; o[25] = p.lfo1Cut ?? 0.06; o[26] = p.lfo1Vib ?? 0.04;
  o[27] = p.lfo2Rate ?? 0.3; o[28] = p.lfo2Morph ?? 0.2; o[29] = p.width ?? 0.8;
  o[30] = p.distMode ?? 0; o[31] = p.harmOct ?? 0;
  const h = p.harmonics || [];
  for (let i = 0; i < 16; i++) o[32 + i] = h[i] ?? (1 / (i + 1));
  return o;
}

export const BIRD_CONTOURS = ['Up-Sweep', 'Down-Sweep', 'Arch', 'Dip', 'Warble', 'Double-Chirp', 'Cascade', 'Ethereal Glide'];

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

export const SFX_PRESETS = {
  stoneMine:    { name: 'Stone Mine Hit',      cat: 'Blocks', kind: 0, pitch: 1.0,  dur: 0.24, resonance: 0.28, grit: 0.65, brightness: 0.45 },
  stoneBreak:   { name: 'Stone Crumble',       cat: 'Blocks', kind: 0, pitch: 0.78, dur: 0.42, resonance: 0.35, grit: 0.85, brightness: 0.40 },
  woodChop:     { name: 'Wood Chop',           cat: 'Blocks', kind: 1, pitch: 1.05, dur: 0.22, resonance: 0.42, grit: 0.45, brightness: 0.48 },
  woodPlace:    { name: 'Timber Thunk',        cat: 'Blocks', kind: 1, pitch: 0.82, dur: 0.18, resonance: 0.38, grit: 0.30, brightness: 0.35 },
  glassShatter: { name: 'Glass Shatter',       cat: 'Blocks', kind: 2, pitch: 1.35, dur: 0.65, resonance: 0.62, grit: 0.78, brightness: 0.92 },
  crystalChime: { name: 'Cave Crystal Chime',  cat: 'Blocks', kind: 2, pitch: 1.15, dur: 1.45, resonance: 0.88, grit: 0.12, brightness: 0.85 },
  metalClank:   { name: 'Iron Clank',          cat: 'Blocks', kind: 3, pitch: 1.0,  dur: 0.58, resonance: 0.72, grit: 0.35, brightness: 0.75 },
  anvilForge:   { name: 'Anvil Hammer Forge',  cat: 'Combat', kind: 3, pitch: 1.24, dur: 1.25, resonance: 0.92, grit: 0.42, brightness: 0.88 },
  bellToll:     { name: 'Settlement Bell',     cat: 'World',  kind: 3, pitch: 0.56, dur: 2.60, resonance: 0.96, grit: 0.10, brightness: 0.62 },
  swordSlash:   { name: 'Sword Slash',         cat: 'Combat', kind: 4, pitch: 1.15, dur: 0.28, resonance: 0.45, grit: 0.50, brightness: 0.78 },
  heavyCrit:    { name: 'Critical Strike',     cat: 'Combat', kind: 4, pitch: 0.85, dur: 0.36, resonance: 0.72, grit: 0.75, brightness: 0.90 },
  bowTwang:     { name: 'Bow Twang & Arrow',   cat: 'Combat', kind: 5, pitch: 1.0,  dur: 0.38, resonance: 0.55, grit: 0.25, brightness: 0.62 },
  explosion:    { name: 'TNT / Blast Boom',    cat: 'Combat', kind: 6, pitch: 0.92, dur: 1.85, resonance: 0.65, grit: 0.85, brightness: 0.55 },
  thunderClap:  { name: 'Storm Thunder',       cat: 'World',  kind: 6, pitch: 0.58, dur: 2.90, resonance: 0.82, grit: 0.60, brightness: 0.38 },
  enchantGlow:  { name: 'Enchantment Shimmer', cat: 'Magic',  kind: 7, pitch: 1.0,  dur: 1.75, resonance: 0.85, grit: 0.08, brightness: 0.82 },
  heavenlyBless:{ name: 'Heavenly 528Hz Aura', cat: 'Magic',  kind: 7, pitch: 1.0,  dur: 2.40, resonance: 0.94, grit: 0.05, brightness: 0.92 },
  portalHum:    { name: 'Ember Portal Hum',    cat: 'Magic',  kind: 8, pitch: 0.95, dur: 2.20, resonance: 0.78, grit: 0.22, brightness: 0.52 },
  beaconPower:  { name: 'Beacon Activate',     cat: 'Magic',  kind: 8, pitch: 1.65, dur: 1.90, resonance: 0.88, grit: 0.12, brightness: 0.86 },
  waterSplash:  { name: 'Water Splash',        cat: 'World',  kind: 9, pitch: 1.0,  dur: 0.68, resonance: 0.45, grit: 0.35, brightness: 0.62 },
  potionBubble: { name: 'Alchemy Brew Pop',    cat: 'Magic',  kind: 9, pitch: 1.55, dur: 0.42, resonance: 0.68, grit: 0.15, brightness: 0.72 },
  xpOrb:        { name: 'XP Orb Chime',        cat: 'UI',     kind: 10, pitch: 1.85, dur: 0.52, resonance: 0.74, grit: 0.05, brightness: 0.82 },
  levelUp:      { name: 'Level Up Fanfare',    cat: 'UI',     kind: 10, pitch: 1.0,  dur: 1.45, resonance: 0.88, grit: 0.08, brightness: 0.86 },
  uiClick:      { name: 'UI Stone Click',      cat: 'UI',     kind: 11, pitch: 1.25, dur: 0.08, resonance: 0.25, grit: 0.35, brightness: 0.65 },
  itemPop:      { name: 'Item Pickup Pop',     cat: 'UI',     kind: 11, pitch: 0.92, dur: 0.11, resonance: 0.45, grit: 0.12, brightness: 0.55 },
};
