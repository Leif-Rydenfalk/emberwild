// Mob voices: every mob type maps to an archetype, an archetype is a few parts per kind (idle / hurt / death /
// attack / yes / no) plus a step style. Animals are voiced: a sawtooth glottal source through a pair of vowel
// formants (bandpass F1/F2, moving from one vowel to another) with a pitch contour and a breath of noise.
// The undead are mostly filtered breath. Nothing is a bare oscillator beep. Missing kinds derive from idle
// (hurt: higher and shorter, death: lower and longer), so no mob is silent.
//
// Parts: V = voiced { f, mid [f, frac], to, dur, vo, voTo (vowels), breath, vib [rate, Hz], am [rate, depth] },
//        N = noise { type, f, to, q, dur, grains, gap, buf, am }, G = ring (bells, metal), all with `at` offset.
const V = (at, o) => ({ k: 'v', at, ...o }), N = (at, o) => ({ k: 'n', at, ...o }), G = (at, o) => ({ k: 'r', at, ...o });

// adult vowel formants [F1, F2]; `size` in speak() shifts them (small creatures have higher formants)
export const VOWELS = { a: [760, 1250], e: [520, 1800], i: [300, 2250], o: [520, 880], u: [330, 800], ae: [660, 1700], er: [480, 1350], m: [260, 1900], aw: [600, 1000] };

export const ARCHETYPES = {
  moo: {
    idle: [[V(0, { f: 112, mid: [126, 0.3], to: 90, dur: 1.3, vo: 'm', voTo: 'o', breath: 0.25, vib: [4.5, 1.5], att: 0.2, g: 0.5 })],
      [V(0, { f: 100, mid: [108, 0.5], to: 86, dur: 0.85, vo: 'm', voTo: 'u', breath: 0.2, att: 0.12, g: 0.45 })]],
    hurt: [[V(0, { f: 150, to: 108, dur: 0.35, vo: 'o', voTo: 'u', breath: 0.3, att: 0.02, g: 0.5 })]],
    death: [[V(0, { f: 120, to: 66, dur: 1.5, vo: 'o', voTo: 'u', breath: 0.35, att: 0.05, g: 0.45 })]],
    size: 0.8, step: 'hoof',
  },
  bleat: {
    idle: [[V(0, { f: 300, to: 270, dur: 0.6, vo: 'e', voTo: 'ae', breath: 0.25, vib: [7.5, 14], am: [7.5, 0.4], att: 0.04, g: 0.38 })],
      [V(0, { f: 330, to: 290, dur: 0.42, vo: 'ae', voTo: 'e', breath: 0.25, vib: [8, 16], am: [8, 0.45], att: 0.03, g: 0.34 })]],
    hurt: [[V(0, { f: 380, to: 300, dur: 0.24, vo: 'ae', voTo: 'e', breath: 0.3, am: [10, 0.4], g: 0.4 })]],
    death: [[V(0, { f: 320, to: 200, dur: 0.9, vo: 'e', voTo: 'u', breath: 0.3, vib: [6, 14], am: [6, 0.4], g: 0.36 })]],
    size: 1, step: 'hoof',
  },
  goat: {
    idle: [[V(0, { f: 240, mid: [275, 0.25], to: 215, dur: 0.75, vo: 'ae', voTo: 'e', breath: 0.4, vib: [6, 20], am: [6, 0.45], att: 0.05, g: 0.36 })]],
    hurt: [[V(0, { f: 310, to: 240, dur: 0.25, vo: 'ae', breath: 0.4, am: [9, 0.35], g: 0.4 })]],
    size: 0.95, step: 'hoof',
  },
  oink: {
    idle: [[V(0, { f: 130, to: 104, dur: 0.15, vo: 'u', voTo: 'er', breath: 0.4, am: [32, 0.55], att: 0.01, g: 0.45 }),
      V(0.2, { f: 140, to: 108, dur: 0.12, vo: 'u', voTo: 'er', breath: 0.4, am: [32, 0.55], att: 0.01, g: 0.4 })],
      [V(0, { f: 120, to: 96, dur: 0.24, vo: 'o', voTo: 'u', breath: 0.45, am: [28, 0.55], att: 0.02, g: 0.45 })]],
    hurt: [[V(0, { f: 520, mid: [700, 0.3], to: 430, dur: 0.3, vo: 'i', voTo: 'e', breath: 0.3, g: 0.36 })]],
    death: [[V(0, { f: 560, mid: [660, 0.2], to: 230, dur: 0.85, vo: 'i', voTo: 'u', breath: 0.3, g: 0.34 })]],
    size: 1, step: 'paw',
  },
  cluck: {
    idle: [[V(0, { f: 420, to: 330, dur: 0.06, vo: 'aw', breath: 0.35, g: 0.28, env: 'perc' }), V(0.12, { f: 440, to: 340, dur: 0.06, vo: 'aw', breath: 0.35, g: 0.25, env: 'perc' }),
      V(0.21, { f: 410, to: 320, dur: 0.07, vo: 'aw', breath: 0.35, g: 0.22, env: 'perc' })],
      [V(0, { f: 400, mid: [560, 0.6], to: 500, dur: 0.24, vo: 'aw', voTo: 'ae', breath: 0.3, g: 0.24 })]],
    hurt: [[V(0, { f: 720, to: 500, dur: 0.14, vo: 'ae', voTo: 'aw', breath: 0.35, g: 0.3 }), N(0, { type: 'bandpass', f: 1200, q: 0.8, dur: 0.3, grains: 4, gap: 0.06, buf: 'pink', g: 0.25 })]],
    death: [[V(0, { f: 640, to: 340, dur: 0.32, vo: 'ae', voTo: 'u', breath: 0.35, g: 0.28 }), N(0.05, { type: 'bandpass', f: 1100, q: 0.8, dur: 0.45, grains: 6, gap: 0.06, buf: 'pink', g: 0.25 })]],
    size: 1.6, step: 'tiny',
  },
  neigh: {
    idle: [[V(0, { f: 480, mid: [860, 0.18], to: 380, dur: 1.15, vo: 'i', voTo: 'ae', breath: 0.35, vib: [10, 40], att: 0.05, g: 0.32 })],
      [N(0, { type: 'lowpass', f: 900, q: 0, dur: 0.38, att: 0.02, buf: 'pink', am: [30, 0.6], g: 0.5 })]],
    hurt: [[V(0, { f: 660, to: 440, dur: 0.3, vo: 'i', voTo: 'e', breath: 0.35, vib: [12, 30], g: 0.36 })]],
    death: [[V(0, { f: 600, mid: [740, 0.15], to: 220, dur: 1.5, vo: 'i', voTo: 'o', breath: 0.4, vib: [8, 35], g: 0.34 })]],
    size: 0.85, step: 'hoof',
  },
  rabbit: {
    idle: [[N(0, { type: 'highpass', f: 2600, q: 0, dur: 0.18, grains: 3, gap: 0.07, buf: 'pink', g: 0.22 })]],
    hurt: [[V(0, { f: 900, to: 720, dur: 0.1, vo: 'i', breath: 0.4, g: 0.25 })]],
    death: [[V(0, { f: 950, to: 520, dur: 0.32, vo: 'i', voTo: 'e', breath: 0.4, g: 0.22 })]],
    size: 2, step: 'tiny',
  },
  wolf: {
    idle: [[N(0, { type: 'bandpass', f: 1100, q: 1, dur: 0.7, grains: 4, gap: 0.17, buf: 'pink', g: 0.28 })],
      [V(0, { f: 560, mid: [760, 0.5], to: 600, dur: 0.85, vo: 'i', voTo: 'u', breath: 0.35, vib: [6, 10], att: 0.08, g: 0.24 })],
      [V(0, { f: 300, to: 200, dur: 0.13, vo: 'aw', voTo: 'u', breath: 0.5, g: 0.45, env: 'perc' })]],
    attack: [[V(0, { f: 82, to: 78, dur: 0.65, vo: 'er', voTo: 'aw', breath: 0.5, am: [26, 0.65], att: 0.04, g: 0.45 })]],
    hurt: [[V(0, { f: 760, to: 520, dur: 0.16, vo: 'i', voTo: 'e', breath: 0.4, g: 0.32 })]],
    death: [[V(0, { f: 680, mid: [740, 0.2], to: 260, dur: 1.1, vo: 'i', voTo: 'u', breath: 0.4, vib: [5, 12], g: 0.26 })]],
    size: 1.05, step: 'paw',
  },
  cat: {
    idle: [[V(0, { f: 480, mid: [660, 0.4], to: 420, dur: 0.7, vo: 'i', voTo: 'aw', breath: 0.25, att: 0.05, g: 0.28 })],
      [N(0, { type: 'lowpass', f: 320, q: 0, buf: 'brown', dur: 1.6, att: 0.2, am: [26, 0.85], g: 0.5 })]],
    attack: [[N(0, { type: 'highpass', f: 3200, q: 0, dur: 0.5, att: 0.03, buf: 'pink', g: 0.3 })]],
    hurt: [[V(0, { f: 700, to: 560, dur: 0.22, vo: 'ae', voTo: 'aw', breath: 0.3, g: 0.3 })]],
    death: [[V(0, { f: 580, mid: [640, 0.2], to: 300, dur: 0.9, vo: 'i', voTo: 'u', breath: 0.3, g: 0.26 })]],
    size: 1.4, step: 'paw',
  },
  fox: {
    idle: [[V(0, { f: 760, to: 580, dur: 0.12, vo: 'ae', voTo: 'aw', breath: 0.4, g: 0.26, env: 'perc' }), V(0.2, { f: 790, to: 600, dur: 0.11, vo: 'ae', voTo: 'aw', breath: 0.4, g: 0.22, env: 'perc' })],
      [V(0, { f: 980, mid: [1250, 0.3], to: 760, dur: 0.5, vo: 'i', voTo: 'ae', breath: 0.45, vib: [9, 20], g: 0.2 })]],
    size: 1.4, step: 'paw',
  },
  bee: {
    idle: [[V(0, { f: 205, to: 225, dur: 1.2, vo: 'er', breath: 0.15, vib: [9, 6], am: [48, 0.3], att: 0.25, g: 0.14 })]],
    hurt: [[V(0, { f: 290, to: 250, dur: 0.25, vo: 'er', am: [56, 0.35], g: 0.18 })]],
    death: [[V(0, { f: 250, to: 120, dur: 0.6, vo: 'er', voTo: 'u', am: [48, 0.35], g: 0.16 })]],
    size: 1.6, step: null,
  },
  fish: {
    idle: [[N(0, { type: 'bandpass', f: 500, to: 1150, q: 12, dur: 0.06, g: 0.25 }), N(0.13, { type: 'bandpass', f: 600, to: 1300, q: 12, dur: 0.05, g: 0.18 })]],
    hurt: [[N(0, { type: 'lowpass', f: 750, q: 0, dur: 0.08, buf: 'pink', g: 0.5 })]],
    death: [[N(0, { type: 'lowpass', f: 700, q: 0, dur: 0.3, grains: 3, gap: 0.1, buf: 'pink', g: 0.45 })]],
    step: null,
  },
  puffer: {
    idle: [[N(0, { type: 'lowpass', f: 450, to: 1600, q: 0, dur: 0.3, buf: 'pink', att: 0.1, g: 0.35 }), N(0.25, { type: 'bandpass', f: 500, to: 900, q: 12, dur: 0.06, g: 0.2 })]],
    hurt: [[N(0, { type: 'lowpass', f: 1600, to: 400, q: 0, dur: 0.35, buf: 'pink', g: 0.4 })]],
    step: null,
  },
  // the undead: breath through a mouth shape, a low rough voice underneath
  groan: {
    idle: [[N(0, { type: 'bandpass', f: 520, to: 420, q: 3, dur: 1.4, att: 0.3, buf: 'pink', hold: true, g: 0.55 }), N(0, { type: 'bandpass', f: 880, to: 780, q: 4, dur: 1.3, att: 0.35, buf: 'pink', hold: true, g: 0.3 }),
      V(0.05, { f: 80, mid: [92, 0.4], to: 68, dur: 1.3, vo: 'o', voTo: 'u', breath: 0.3, vib: [3, 3], am: [11, 0.4], att: 0.3, g: 0.22 })],
      [N(0, { type: 'bandpass', f: 480, q: 3, dur: 0.9, att: 0.2, buf: 'pink', am: [6, 0.5], hold: true, g: 0.55 }), V(0, { f: 88, mid: [78, 0.6], to: 82, dur: 0.9, vo: 'aw', voTo: 'o', am: [9, 0.4], att: 0.15, g: 0.2 })]],
    attack: [[N(0, { type: 'bandpass', f: 650, q: 2.5, dur: 0.5, att: 0.03, buf: 'pink', g: 0.5 }), V(0, { f: 100, mid: [126, 0.3], to: 84, dur: 0.5, vo: 'aw', breath: 0.4, am: [18, 0.4], att: 0.03, g: 0.3 })]],
    hurt: [[N(0, { type: 'bandpass', f: 600, q: 2.5, dur: 0.3, att: 0.02, buf: 'pink', g: 0.5 }), V(0, { f: 108, to: 78, dur: 0.3, vo: 'aw', breath: 0.4, g: 0.3 })]],
    death: [[N(0, { type: 'bandpass', f: 560, to: 300, q: 3, dur: 1.8, att: 0.05, buf: 'pink', hold: true, g: 0.55 }), V(0.1, { f: 88, to: 42, dur: 1.7, vo: 'o', voTo: 'u', breath: 0.3, vib: [3, 4], g: 0.25 })]],
    size: 0.9, step: 'shuffle',
  },
  husk: {
    idle: [[N(0, { type: 'bandpass', f: 1400, to: 1100, q: 2, dur: 1.3, att: 0.3, buf: 'white', hold: true, g: 0.3 }), N(0, { type: 'bandpass', f: 560, q: 3, dur: 1.3, att: 0.3, buf: 'pink', hold: true, g: 0.4 }),
      V(0, { f: 72, mid: [84, 0.4], to: 62, dur: 1.2, vo: 'aw', breath: 0.5, am: [10, 0.4], att: 0.25, g: 0.18 })]],
    size: 0.9, step: 'shuffle',
  },
  drowned: {
    idle: [[N(0, { type: 'bandpass', f: 460, q: 3, dur: 1.3, att: 0.25, buf: 'pink', am: [16, 0.55], hold: true, g: 0.5 }), V(0, { f: 86, mid: [96, 0.4], to: 72, dur: 1.2, vo: 'u', breath: 0.3, am: [18, 0.5], att: 0.2, g: 0.2 }),
      N(0.45, { type: 'bandpass', f: 500, to: 1000, q: 12, dur: 0.06, g: 0.2 }), N(0.75, { type: 'bandpass', f: 600, to: 1150, q: 12, dur: 0.05, g: 0.16 })]],
    size: 0.9, step: 'shuffle',
  },
  rattle: {
    idle: [[N(0, { type: 'bandpass', f: 2200, q: 3, dur: 0.42, grains: 7, gap: 0.045, buf: 'pink', g: 0.45 }), N(0, { type: 'lowpass', f: 900, q: 0, dur: 0.05, g: 0.25 })]],
    hurt: [[N(0, { type: 'bandpass', f: 2400, q: 2.5, dur: 0.2, grains: 4, gap: 0.035, buf: 'pink', g: 0.5 }), N(0, { type: 'lowpass', f: 1100, q: 0, dur: 0.06, g: 0.3 })]],
    death: [[N(0, { type: 'bandpass', f: 2000, q: 2.5, dur: 0.9, grains: 14, gap: 0.055, buf: 'pink', g: 0.45 }), N(0.5, { type: 'lowpass', f: 300, q: 0, dur: 0.15, buf: 'brown', g: 0.5 })]],
    step: 'bone',
  },
  frostbones: {
    idle: [[N(0, { type: 'bandpass', f: 2600, q: 3, dur: 0.4, grains: 6, gap: 0.045, buf: 'pink', g: 0.4 }), G(0.05, { f: 2800, ratios: [1, 1.5], dur: 0.3, g: 0.03 })]],
    step: 'bone',
  },
  bogbones: {
    idle: [[N(0, { type: 'bandpass', f: 1400, q: 2, dur: 0.42, grains: 6, gap: 0.05, buf: 'pink', g: 0.42 }), N(0.1, { type: 'lowpass', f: 500, q: 0, dur: 0.14, buf: 'brown', g: 0.35 })]],
    step: 'bone',
  },
  charbones: {
    idle: [[N(0, { type: 'bandpass', f: 2000, q: 2.5, dur: 0.4, grains: 6, gap: 0.05, buf: 'pink', g: 0.4 }), N(0.05, { type: 'highpass', f: 3000, q: 0, dur: 0.4, grains: 5, gap: 0.06, g: 0.15 })]],
    step: 'bone',
  },
  spider: {
    idle: [[N(0, { type: 'bandpass', f: 3000, q: 1.5, dur: 0.7, att: 0.15, buf: 'pink', hold: true, g: 0.28 }), N(0.25, { type: 'bandpass', f: 4500, q: 4, dur: 0.25, grains: 6, gap: 0.03, g: 0.22 })]],
    hurt: [[N(0, { type: 'bandpass', f: 3500, q: 1.5, dur: 0.25, att: 0.01, buf: 'pink', g: 0.38 })]],
    death: [[N(0, { type: 'bandpass', f: 2800, to: 1100, q: 1.5, dur: 1.1, att: 0.02, buf: 'pink', g: 0.34 }), N(0.3, { type: 'bandpass', f: 4200, q: 4, dur: 0.6, grains: 10, gap: 0.05, g: 0.2 })]],
    attack: [[N(0, { type: 'bandpass', f: 3800, q: 2, dur: 0.18, att: 0.01, buf: 'pink', g: 0.36 })]],
    step: 'claw',
  },
  mite: {
    idle: [[N(0, { type: 'bandpass', f: 5000, q: 5, dur: 0.3, grains: 9, gap: 0.025, g: 0.22 })]],
    hurt: [[N(0, { type: 'bandpass', f: 5500, q: 3, dur: 0.12, grains: 3, gap: 0.02, g: 0.28 })]],
    step: 'claw',
  },
  bloomer: {
    idle: [[N(0, { type: 'highpass', f: 2000, q: 0, dur: 0.45, grains: 3, gap: 0.12, buf: 'pink', g: 0.25 })]],
    hurt: [[N(0, { type: 'highpass', f: 1800, q: 0, dur: 0.2, grains: 2, gap: 0.05, buf: 'pink', g: 0.35 }), N(0, { type: 'lowpass', f: 400, q: 0, dur: 0.06, buf: 'brown', g: 0.3 })]],
    death: [[N(0, { type: 'bandpass', f: 1500, to: 400, q: 0.8, dur: 0.9, buf: 'pink', g: 0.3 })]],
    step: 'grassy',
  },
  imp: {
    idle: [[V(0, { f: 560, mid: [780, 0.4], to: 620, dur: 0.6, vo: 'i', voTo: 'e', breath: 0.5, vib: [7, 20], att: 0.06, g: 0.22 }),
      N(0, { type: 'highpass', f: 3000, q: 0, dur: 0.5, grains: 5, gap: 0.08, g: 0.14 })]],
    hurt: [[V(0, { f: 900, to: 640, dur: 0.2, vo: 'i', breath: 0.5, g: 0.26 })]],
    death: [[V(0, { f: 780, to: 200, dur: 0.9, vo: 'i', voTo: 'u', breath: 0.5, g: 0.22 }), N(0.1, { type: 'highpass', f: 2500, to: 600, q: 0, dur: 0.9, g: 0.14 })]],
    size: 1.3, step: 'wing',
  },
  slime: {
    idle: [[N(0, { type: 'lowpass', f: 650, to: 300, q: 4, dur: 0.14, buf: 'pink', g: 0.45 }), N(0.02, { type: 'bandpass', f: 260, to: 140, q: 6, dur: 0.12, buf: 'brown', g: 0.4 })]],
    hurt: [[N(0, { type: 'lowpass', f: 900, to: 380, q: 4, dur: 0.12, buf: 'pink', g: 0.45 }), N(0, { type: 'bandpass', f: 340, to: 180, q: 6, dur: 0.1, buf: 'brown', g: 0.4 })]],
    death: [[N(0, { type: 'lowpass', f: 900, to: 200, q: 4, dur: 0.4, buf: 'pink', g: 0.45 }), N(0.05, { type: 'bandpass', f: 280, to: 80, q: 6, dur: 0.35, buf: 'brown', g: 0.4 })]],
    step: 'slime',
  },
  magma: {
    idle: [[N(0, { type: 'lowpass', f: 450, to: 220, q: 4, dur: 0.16, buf: 'brown', g: 0.45 }), N(0.05, { type: 'highpass', f: 4200, q: 0, dur: 0.25, g: 0.12 })]],
    step: 'slime',
  },
  warp: {
    idle: [[V(0, { f: 150, to: 260, dur: 0.75, vo: 'o', voTo: 'u', breath: 0.4, vib: [12, 25], g: 0.26 }), N(0, { type: 'bandpass', f: 400, to: 1600, q: 5, dur: 0.75, att: 0.2, buf: 'pink', g: 0.25 })],
      [V(0, { f: 110, mid: [86, 0.5], to: 130, dur: 1.1, vo: 'u', voTo: 'o', breath: 0.35, vib: [4, 8], att: 0.2, g: 0.22 })]],
    hurt: [[V(0, { f: 340, mid: [600, 0.2], to: 260, dur: 0.6, vo: 'ae', voTo: 'i', breath: 0.4, vib: [18, 40], g: 0.28 })]],
    death: [[V(0, { f: 440, mid: [600, 0.1], to: 70, dur: 1.7, vo: 'ae', voTo: 'u', breath: 0.4, vib: [16, 35], g: 0.28 })]],
    size: 0.85, step: 'soft',
  },
  roar: {
    idle: [[V(0, { f: 50, mid: [60, 0.35], to: 42, dur: 2.6, vo: 'aw', voTo: 'o', breath: 0.5, vib: [5, 2], am: [12, 0.35], att: 0.4, g: 0.55 }),
      V(0, { f: 75, mid: [90, 0.35], to: 64, dur: 2.4, vo: 'o', breath: 0.2, att: 0.45, g: 0.28 }),
      N(0, { type: 'lowpass', f: 480, q: 0, dur: 2.4, buf: 'brown', att: 0.4, hold: true, g: 0.4 })]],
    hurt: [[V(0, { f: 68, to: 50, dur: 0.7, vo: 'aw', breath: 0.5, am: [15, 0.4], att: 0.05, g: 0.55 })]],
    death: [[V(0, { f: 62, mid: [72, 0.15], to: 28, dur: 4, vo: 'aw', voTo: 'u', breath: 0.5, vib: [3, 3], am: [9, 0.4], att: 0.1, g: 0.55 }),
      N(0.2, { type: 'lowpass', f: 300, to: 80, q: 0, dur: 4, buf: 'brown', hold: true, g: 0.5 })]],
    size: 0.6, step: 'heavy',
  },
  triad: {
    idle: [[V(0, { f: 70, mid: [78, 0.4], to: 62, dur: 1.8, vo: 'o', breath: 0.4, am: [9, 0.4], att: 0.3, g: 0.3 }),
      V(0.08, { f: 105, mid: [118, 0.4], to: 93, dur: 1.7, vo: 'aw', breath: 0.4, am: [11, 0.4], att: 0.3, g: 0.24 }),
      V(0.16, { f: 140, mid: [158, 0.4], to: 124, dur: 1.6, vo: 'u', breath: 0.4, am: [13, 0.4], att: 0.3, g: 0.18 })]],
    hurt: [[N(0, { type: 'bandpass', f: 1600, q: 1, dur: 0.5, att: 0.02, buf: 'pink', g: 0.35 }), V(0, { f: 95, to: 70, dur: 0.5, vo: 'aw', breath: 0.4, g: 0.35 })]],
    size: 0.7, step: null,
  },
  listener: {
    idle: [[N(0, { type: 'lowpass', f: 120, q: 0, dur: 0.14, buf: 'brown', g: 0.8 }), N(0.26, { type: 'lowpass', f: 110, q: 0, dur: 0.16, buf: 'brown', g: 0.7 }),
      N(0.5, { type: 'bandpass', f: 900, q: 3, dur: 0.6, grains: 6, gap: 0.09, g: 0.2 })]],
    attack: [[V(0, { f: 68, mid: [82, 0.3], to: 54, dur: 1.1, vo: 'aw', voTo: 'o', breath: 0.5, am: [20, 0.45], att: 0.08, g: 0.55 }),
      N(0, { type: 'lowpass', f: 600, q: 0, dur: 1, buf: 'brown', att: 0.08, g: 0.4 })]],
    hurt: [[V(0, { f: 76, to: 56, dur: 0.5, vo: 'aw', breath: 0.5, am: [16, 0.4], g: 0.5 })]],
    size: 0.6, step: 'heavy',
  },
  crone: {
    idle: [[V(0, { f: 300, mid: [360, 0.3], to: 280, dur: 0.9, vo: 'e', voTo: 'ae', breath: 0.4, am: [7, 0.65], att: 0.03, g: 0.24 })],
      [V(0, { f: 240, mid: [280, 0.5], to: 230, dur: 1.1, vo: 'm', voTo: 'u', breath: 0.3, att: 0.15, g: 0.2 })]],
    hurt: [[V(0, { f: 440, to: 340, dur: 0.25, vo: 'ae', breath: 0.4, g: 0.3 })]],
    size: 1.1, step: 'shuffle',
  },
  screech: {
    idle: [[V(0, { f: 640, mid: [820, 0.3], to: 520, dur: 0.9, vo: 'i', voTo: 'ae', breath: 0.6, vib: [6, 18], att: 0.1, g: 0.16 }),
      N(0, { type: 'highpass', f: 2500, q: 0, dur: 0.8, att: 0.2, g: 0.07 })]],
    hurt: [[V(0, { f: 900, to: 660, dur: 0.3, vo: 'i', breath: 0.6, g: 0.22 })]],
    death: [[V(0, { f: 800, to: 260, dur: 1.4, vo: 'i', voTo: 'u', breath: 0.6, vib: [5, 20], g: 0.18 })]],
    size: 1.3, step: 'wing',
  },
  villager: {
    idle: [[V(0, { f: 160, mid: [200, 0.35], to: 148, dur: 0.45, vo: 'm', voTo: 'er', breath: 0.15, att: 0.05, g: 0.32 })],
      [V(0, { f: 165, to: 150, dur: 0.16, vo: 'm', breath: 0.15, att: 0.02, g: 0.3 }), V(0.22, { f: 175, mid: [195, 0.5], to: 158, dur: 0.24, vo: 'm', voTo: 'er', breath: 0.15, att: 0.02, g: 0.3 })],
      [V(0, { f: 150, to: 218, dur: 0.4, vo: 'er', voTo: 'm', breath: 0.15, att: 0.05, g: 0.3 })]],
    yes: [[V(0, { f: 170, to: 180, dur: 0.14, vo: 'm', breath: 0.15, g: 0.3 }), V(0.2, { f: 190, to: 228, dur: 0.26, vo: 'm', voTo: 'er', breath: 0.15, g: 0.3 })]],
    no: [[V(0, { f: 200, to: 132, dur: 0.45, vo: 'er', voTo: 'm', breath: 0.2, am: [9, 0.3], g: 0.3 })]],
    hurt: [[V(0, { f: 230, to: 170, dur: 0.2, vo: 'aw', breath: 0.3, g: 0.34 })]],
    death: [[V(0, { f: 195, to: 104, dur: 0.85, vo: 'aw', voTo: 'u', breath: 0.3, g: 0.32 })]],
    size: 0.9, step: 'boot',
  },
  haggler: {
    idle: [[V(0, { f: 115, to: 92, dur: 0.3, vo: 'u', voTo: 'er', breath: 0.45, am: [28, 0.5], att: 0.02, g: 0.38 }), N(0.32, { type: 'lowpass', f: 900, q: 0, dur: 0.18, buf: 'pink', g: 0.35 })],
      [V(0, { f: 132, mid: [165, 0.4], to: 122, dur: 0.5, vo: 'aw', voTo: 'er', breath: 0.3, att: 0.04, g: 0.32 })]],
    yes: [[V(0, { f: 140, to: 190, dur: 0.35, vo: 'er', voTo: 'aw', breath: 0.3, g: 0.32 })]],
    size: 0.85, step: 'boot',
  },
  golem: {
    idle: [[G(0, { f: 196, ratios: [1, 2, 2.76, 5.4], dur: 2.2, g: 0.09 }), N(0, { type: 'bandpass', f: 300, q: 4, dur: 0.6, buf: 'brown', am: [11, 0.8], g: 0.3 })]],
    attack: [[N(0, { type: 'lowpass', f: 1200, to: 300, q: 0, dur: 0.3, buf: 'pink', g: 0.45 }), N(0.12, { type: 'lowpass', f: 160, q: 0, dur: 0.2, buf: 'brown', g: 0.6 })]],
    hurt: [[G(0, { f: 330, ratios: [1, 2.71, 4.32], dur: 0.45, g: 0.2 }), N(0, { type: 'bandpass', f: 1800, q: 2, dur: 0.06, g: 0.35 })]],
    death: [[G(0, { f: 146, ratios: [1, 2, 2.76, 5.4], dur: 3, g: 0.18 }), N(0.05, { type: 'lowpass', f: 600, to: 120, q: 0, dur: 1.2, buf: 'brown', g: 0.55 }),
      G(0.4, { f: 400, ratios: [1, 2.71, 4.32], dur: 0.5, g: 0.14 })]],
    step: 'heavy',
  },
  raider: {
    idle: [[V(0, { f: 110, mid: [130, 0.4], to: 96, dur: 0.5, vo: 'er', voTo: 'aw', breath: 0.35, am: [20, 0.3], att: 0.03, g: 0.34 })],
      [V(0, { f: 115, to: 100, dur: 0.18, vo: 'aw', breath: 0.35, g: 0.3 }), V(0.26, { f: 122, to: 96, dur: 0.3, vo: 'er', voTo: 'u', breath: 0.35, am: [18, 0.3], g: 0.3 })]],
    attack: [[V(0, { f: 190, mid: [240, 0.3], to: 165, dur: 0.4, vo: 'a', voTo: 'aw', breath: 0.45, att: 0.02, g: 0.38 })]],
    hurt: [[V(0, { f: 170, to: 124, dur: 0.2, vo: 'aw', breath: 0.4, g: 0.38 })]],
    death: [[V(0, { f: 145, to: 76, dur: 0.9, vo: 'aw', voTo: 'u', breath: 0.4, g: 0.36 })]],
    size: 0.9, step: 'boot',
  },
  hexer: {
    idle: [[V(0, { f: 135, to: 145, dur: 0.95, vo: 'm', voTo: 'u', breath: 0.4, am: [8, 0.55], att: 0.1, g: 0.24 }), G(0.25, { f: 1400, ratios: [1, 1.5, 2], dur: 0.6, g: 0.035 })]],
    attack: [[G(0, { f: 880, ratios: [1, 1.5, 2.25, 3], dur: 1.1, g: 0.07 }), N(0, { type: 'bandpass', f: 600, to: 3000, q: 3, dur: 0.9, att: 0.3, buf: 'pink', g: 0.2 })]],
    hurt: [[V(0, { f: 180, to: 132, dur: 0.22, vo: 'aw', breath: 0.4, g: 0.36 })]],
    size: 0.9, step: 'boot',
  },
  wisp: {
    idle: [[N(0, { type: 'bandpass', f: 1800, to: 2400, q: 8, dur: 0.45, att: 0.1, am: [14, 0.6], g: 0.22 }), V(0, { f: 900, mid: [1100, 0.5], to: 820, dur: 0.45, vo: 'i', breath: 0.6, g: 0.08 })]],
    hurt: [[N(0, { type: 'bandpass', f: 2400, to: 1500, q: 8, dur: 0.25, att: 0.01, g: 0.28 })]],
    death: [[N(0, { type: 'bandpass', f: 2200, to: 600, q: 6, dur: 0.8, att: 0.02, am: [10, 0.5], g: 0.24 }), G(0.3, { f: 2400, ratios: [1, 1.5], dur: 0.5, g: 0.03 })]],
    size: 1.8, step: null,
  },
  ravager: {
    idle: [[N(0, { type: 'lowpass', f: 700, q: 0, dur: 0.5, buf: 'pink', att: 0.05, g: 0.5 }), V(0.1, { f: 68, to: 58, dur: 0.6, vo: 'aw', voTo: 'o', breath: 0.5, am: [16, 0.5], g: 0.4 })]],
    attack: [[V(0, { f: 88, mid: [108, 0.3], to: 68, dur: 1.2, vo: 'a', voTo: 'aw', breath: 0.5, am: [22, 0.4], att: 0.06, g: 0.5 }), N(0, { type: 'lowpass', f: 500, q: 0, dur: 1, buf: 'brown', g: 0.4 })]],
    hurt: [[V(0, { f: 95, to: 72, dur: 0.4, vo: 'aw', breath: 0.5, am: [18, 0.4], g: 0.48 })]],
    death: [[V(0, { f: 88, to: 38, dur: 2, vo: 'aw', voTo: 'u', breath: 0.5, am: [13, 0.4], g: 0.48 })]],
    size: 0.65, step: 'heavy',
  },
  boar: {
    idle: [[V(0, { f: 98, to: 80, dur: 0.28, vo: 'u', voTo: 'er', breath: 0.5, am: [32, 0.55], att: 0.01, g: 0.45 }), N(0.3, { type: 'lowpass', f: 800, q: 0, dur: 0.2, buf: 'pink', g: 0.35 })]],
    hurt: [[V(0, { f: 380, mid: [500, 0.3], to: 320, dur: 0.3, vo: 'i', voTo: 'e', breath: 0.4, g: 0.36 })]],
    size: 0.85, step: 'hoof',
  },
  strider: {
    idle: [[V(0, { f: 280, to: 260, dur: 0.7, vo: 'u', voTo: 'o', breath: 0.3, vib: [14, 30], att: 0.05, g: 0.24 })]],
    hurt: [[V(0, { f: 480, to: 370, dur: 0.18, vo: 'e', breath: 0.3, vib: [16, 30], g: 0.28 })]],
    size: 1, step: 'hoof',
  },
  shell: {
    idle: [[N(0, { type: 'bandpass', f: 1100, q: 3, dur: 0.08, g: 0.3 }), N(0.06, { type: 'lowpass', f: 500, q: 0, dur: 0.1, buf: 'pink', g: 0.3 })]],
    attack: [[N(0, { type: 'bandpass', f: 900, q: 2, dur: 0.1, g: 0.35 }), N(0, { type: 'bandpass', f: 400, to: 800, q: 8, dur: 0.1, g: 0.2 })]],
    hurt: [[N(0, { type: 'bandpass', f: 1500, q: 3, dur: 0.06, g: 0.4 }), N(0, { type: 'lowpass', f: 600, q: 0, dur: 0.1, buf: 'pink', g: 0.3 })]],
    death: [[G(0, { f: 520, ratios: [1, 2.1, 3.3], dur: 0.6, g: 0.12 }), N(0, { type: 'bandpass', f: 1300, q: 2, dur: 0.3, grains: 4, gap: 0.06, g: 0.35 })]],
    step: null,
  },
  gale: {
    idle: [[N(0, { type: 'bandpass', f: 600, to: 2400, q: 2, dur: 0.9, att: 0.3, buf: 'pink', g: 0.35 }), N(0.1, { type: 'bandpass', f: 900, to: 1300, q: 14, dur: 0.8, att: 0.3, g: 0.1 })]],
    attack: [[N(0, { type: 'bandpass', f: 2400, to: 500, q: 1.5, dur: 0.45, att: 0.02, buf: 'pink', g: 0.45 })]],
    death: [[N(0, { type: 'bandpass', f: 1500, to: 300, q: 1.5, dur: 1.4, att: 0.05, buf: 'pink', g: 0.4 })]],
    step: null,
  },
  sentinel: {
    idle: [[V(0, { f: 210, mid: [260, 0.5], to: 195, dur: 1.4, vo: 'u', voTo: 'o', breath: 0.3, vib: [3, 6], att: 0.3, g: 0.22 })]],
    attack: [[N(0, { type: 'bandpass', f: 400, to: 1400, q: 10, dur: 1.5, att: 0.2, g: 0.18 })]],
    hurt: [[V(0, { f: 280, to: 210, dur: 0.3, vo: 'u', breath: 0.3, g: 0.28 }), N(0, { type: 'lowpass', f: 700, q: 0, dur: 0.1, buf: 'pink', g: 0.3 })]],
    size: 0.9, step: null,
  },
  frog: {
    idle: [[V(0, { f: 120, to: 100, dur: 0.18, vo: 'er', voTo: 'u', breath: 0.3, am: [32, 0.7], att: 0.01, g: 0.32 }), V(0.24, { f: 128, to: 104, dur: 0.14, vo: 'er', breath: 0.3, am: [32, 0.7], att: 0.01, g: 0.28 })]],
    hurt: [[V(0, { f: 300, to: 220, dur: 0.12, vo: 'e', breath: 0.4, g: 0.28 })]],
    size: 1.2, step: 'slime',
  },
  critter: {
    idle: [[V(0, { f: 700, to: 860, dur: 0.1, vo: 'i', breath: 0.4, g: 0.15, env: 'perc' }), V(0.16, { f: 740, to: 900, dur: 0.08, vo: 'i', breath: 0.4, g: 0.12, env: 'perc' })]],
    size: 1.8, step: 'tiny',
  },
  beast: {
    idle: [[V(0, { f: 92, to: 82, dur: 0.7, vo: 'aw', voTo: 'u', breath: 0.5, am: [22, 0.55], att: 0.05, g: 0.4 })]],
    size: 0.9, step: 'paw',
  },
};

// mob type -> [archetype, pitch]; packages may also set def.voice = 'archetype' (and def.voicePitch)
export const MOB_VOICES = {
  woolback: ['bleat', 1], snoutling: ['oink', 1], cluckling: ['cluck', 1], lowhorn: ['moo', 1], craghorn: ['goat', 1], dunrunner: ['neigh', 1],
  burrowkit: ['rabbit', 1], greymaw: ['wolf', 1], hearthcat: ['cat', 1], duskfox: ['fox', 1], bloomwing: ['bee', 1],
  silverfin: ['fish', 1], rosefin: ['fish', 0.85], glassfish: ['fish', 1.25], spinepuff: ['puffer', 1],
  mirewalker: ['groan', 1], hollowed_folk: ['groan', 1.15], dune_walker: ['husk', 1], tidewalker: ['drowned', 1],
  bone_archer: ['rattle', 1], frost_archer: ['frostbones', 1], bog_archer: ['bogbones', 1], cinder_skeleton: ['charbones', 0.85],
  crawler: ['spider', 1], vein_crawler: ['spider', 0.8], stone_mite: ['mite', 1], bloomer: ['bloomer', 1],
  cinder_imp: ['imp', 1], magma_blob: ['magma', 1], magma_blob_m: ['magma', 1.3], magma_blob_s: ['magma', 1.6], gel_cube_s: ['slime', 1.45], gel_cube_m: ['slime', 1], gel_cube_l: ['slime', 0.65],
  voidling: ['warp', 1], hollow_warden: ['roar', 1], ashen_triad: ['triad', 1], listener: ['listener', 1],
  bog_crone: ['crone', 1], hushwing: ['screech', 1],
  hearthfolk: ['villager', 1], villager: ['villager', 1], wayfarer: ['villager', 0.88], ember_haggler: ['haggler', 1], bellward: ['golem', 1],
  reaver: ['raider', 1], reaver_captain: ['raider', 0.82], cleaver: ['raider', 1.06], hexwright: ['hexer', 1], rift_wisp: ['wisp', 1], ironhorn: ['ravager', 1],
  cinder_boar: ['boar', 1], ash_strider: ['strider', 1], pale_shell: ['shell', 1], gale_wisp: ['gale', 1],
  tide_sentinel: ['sentinel', 1], elder_sentinel: ['sentinel', 0.55],
  duskbat: ['screech', 1.7], warlord: ['raider', 0.8], gloom_magus: ['hexer', 0.9], mirror_magus: ['hexer', 1.1], mirror_image: ['hexer', 1.2],
  gleaner: ['bee', 1.25], longear: ['neigh', 0.78], muleling: ['neigh', 0.85], sworn: ['villager', 0.85], frostbear: ['beast', 0.72],
  packhorn: ['goat', 0.8], tidesong: ['critter', 1.4], inkling: ['fish', 0.8], shellback: ['shell', 0.8], mireling: ['critter', 1.5],
  croaker: ['frog', 1], bog_body: ['drowned', 0.9], grave_knight: ['groan', 0.85], bone_rider: ['rattle', 0.85], burrower: ['mite', 0.7],
  glow_crawler: ['spider', 1.1], deep_stalker: ['listener', 1.1], fallow_deer: ['goat', 1.2], wild_boar: ['boar', 1], songbird: ['critter', 2],
  barn_owl: ['critter', 0.8], firefly: ['mite', 1.8],
};
// recorded CC0 calls where one fits the animal (idle; hurt and death pitch it): mob type -> sample
// every mob a recording (CC0, assets/sfx/mobs and town): a name, or { s, attack, burst, gap, rate, lp } per type;
// pitch and darkness follow the mob's size in the engine; the formant synthesis only plays until they load
const R_ = (s, o = {}) => ({ s, ...o });
export const MOB_SAMPLES = {
  // the night swooper, the rift's wisp and the dusk bat (other lanes' mobs, 2026-11-29): a screech, a ghost's breath, a small screech
  hushwing: R_('mob_screech', { rate: 0.9, attack: 'mob_hiss' }), rift_wisp: R_('mob_ghost', { rate: 1.2 }), duskbat: R_('mob_screech', { rate: 1.3 }),
  woolback: 'sheep', lowhorn: 'town_cow', cluckling: 'town_chicken', snoutling: 'town_pig', dunrunner: 'town_horse', longear: R_('town_horse', { rate: 0.8 }), muleling: R_('town_horse', { rate: 0.88 }),
  greymaw: R_('wolf', { attack: 'mob_growl' }), barn_owl: 'owl', songbird: 'bird', wild_boar: 'town_pig', cinder_boar: R_('town_pig', { rate: 0.8, attack: 'mob_growl' }), ember_haggler: R_('mob_grunt', { rate: 0.9 }),
  craghorn: 'mob_goat', packhorn: R_('mob_goat', { rate: 0.8 }), fallow_deer: R_('mob_goat', { rate: 1.15 }), burrowkit: 'mob_squeak', mireling: R_('mob_squeak', { rate: 0.8 }),
  hearthcat: R_('mob_cat', { idle2: 'mob_purr', attack: 'mob_hiss' }), duskfox: 'mob_fox', bloomwing: 'mob_bee', gleaner: R_('mob_bee', { rate: 1.2 }), firefly: R_('mob_bee', { rate: 1.6, lp: 3000 }),
  silverfin: R_('water_step', { rate: 1.2 }), rosefin: R_('water_step', { rate: 1.1 }), glassfish: R_('water_step', { rate: 1.35 }), spinepuff: R_('water_splash', { rate: 1.3 }), inkling: R_('water_stroke', { rate: 0.8 }),
  tidesong: 'mob_dolphin', shellback: R_('box_open', { rate: 0.8 }), croaker: 'mob_frog', ash_strider: R_('mob_frog', { rate: 0.7 }),
  mirewalker: 'mob_zombie', hollowed_folk: R_('mob_zombie', { rate: 1.1 }), dune_walker: R_('mob_zombie', { rate: 0.9, lp: 3000 }), tidewalker: R_('mob_zombie', { rate: 0.85, lp: 1800 }),
  bog_body: R_('mob_zombie', { rate: 0.8, lp: 2000 }), grave_knight: R_('mob_zombie', { rate: 0.75 }),
  bone_archer: R_('dig_wood', { rate: 1.9, burst: 5, gap: 0.05 }), frost_archer: R_('dig_wood', { rate: 2.1, burst: 5, gap: 0.05 }), bog_archer: R_('dig_wood', { rate: 1.6, burst: 5, gap: 0.06, lp: 2500 }),
  cinder_skeleton: R_('dig_wood', { rate: 1.5, burst: 6, gap: 0.05 }), bone_rider: R_('dig_wood', { rate: 1.4, burst: 7, gap: 0.05 }),
  crawler: R_('mob_hiss', { attack: 'mob_chitter' }), vein_crawler: R_('mob_hiss', { rate: 0.85, attack: 'mob_chitter' }), glow_crawler: R_('mob_chitter', { rate: 1.1 }), stone_mite: R_('mob_chitter', { rate: 1.4 }), burrower: R_('mob_chitter', { rate: 0.9 }),
  bloomer: R_('step_leaves', { rate: 0.8, burst: 2, gap: 0.09, lp: 5000 }),   // a plant: it rustles; the hiss is the fuse alone (classic: silent but for steps) cinder_imp: R_('mob_screech', { rate: 1.2 }), rift_wisp: R_('mob_screech', { rate: 1.4, lp: 5000 }), hushwing: R_('mob_screech', { rate: 0.8 }), duskbat: R_('mob_squeak', { rate: 1.7 }),
  magma_blob: R_('slime', { rate: 0.7 }), magma_blob_m: R_('slime', { rate: 1 }), magma_blob_s: R_('slime', { rate: 1.3 }), gel_cube_s: R_('slime', { rate: 1.3 }), gel_cube_m: 'slime', gel_cube_l: R_('slime', { rate: 0.65 }),
  voidling: 'mob_ghost', hollow_warden: R_('mob_roar', { rate: 0.7 }), ashen_triad: R_('mob_roar', { rate: 0.85, burst: 3, gap: 0.12 }), listener: R_('mob_growl', { rate: 0.6, attack: 'mob_roar' }),
  ironhorn: R_('mob_roar', { rate: 0.8, attack: 'mob_roar' }), frostbear: R_('mob_growl', { rate: 0.75, attack: 'mob_roar' }), deep_stalker: R_('mob_growl', { rate: 0.65, attack: 'mob_roar' }),
  bog_crone: 'mob_cackle', hearthfolk: 'mob_hum', villager: 'mob_hum', wayfarer: R_('mob_hum', { rate: 0.9 }), sworn: R_('mob_grunt', { rate: 0.95 }),
  reaver: 'mob_grunt', reaver_captain: R_('mob_grunt', { rate: 0.85 }), cleaver: R_('mob_grunt', { rate: 1.05 }), warlord: R_('mob_grunt', { rate: 0.8 }),
  hexwright: R_('mob_ghost', { rate: 1.1 }), gloom_magus: R_('mob_ghost', { rate: 0.95 }), mirror_magus: R_('mob_ghost', { rate: 1.2 }), mirror_image: R_('mob_ghost', { rate: 1.3, lp: 4000 }),
  bellward: R_('metal_gear', { rate: 0.6, attack: 'anvil' }), pale_shell: R_('box_open', { rate: 1.1 }), gale_wisp: R_('whoosh', { rate: 0.8 }),
  tide_sentinel: R_('mob_dolphin', { rate: 0.7, lp: 1800 }), elder_sentinel: R_('mob_dolphin', { rate: 0.5, lp: 1400 }),
};
export const mobSample = (type) => { const r = MOB_SAMPLES[type]; return !r ? null : typeof r === 'string' ? { s: r } : r; };

// type + def -> { arche, pitch, name, explicit }; never null
export function voiceOf(type, def = {}) {
  if (def.voice && ARCHETYPES[def.voice]) return { name: def.voice, arche: ARCHETYPES[def.voice], pitch: def.voicePitch || 1, explicit: true };
  const m = MOB_VOICES[type];
  if (m) return { name: m[0], arche: ARCHETYPES[m[0]], pitch: m[1], explicit: true };
  const n = def.boss ? 'roar' : def.undead ? 'groan' : def.raider ? 'raider' : def.folk ? 'villager' : def.golem ? 'golem'
    : def.fishItem ? 'fish' : def.fly ? (def.hostile ? 'wisp' : 'bee') : def.hostile ? 'beast' : 'critter';
  const size = Math.max(0.4, Math.min(2.5, (def.h || 1) * (def.w || 0.6)));
  return { name: n, arche: ARCHETYPES[n], pitch: Math.max(0.6, Math.min(1.6, 1 / Math.sqrt(size))), explicit: false };
}

// ---------------------------------------------------------------- synth
const pick = l => l[(Math.random() * l.length) | 0];
export const vowel = (k, fs) => { const w = VOWELS[k] || VOWELS.er; return [[w[0] * fs, 6], [w[1] * fs, 9]]; };
// kind: idle | hurt | death | attack | yes | no; o: { vol, pos, pitch, prio, wet }
export function speak(A, voice, kind, o = {}) {
  const ar = voice.arche;
  let parts = ar[kind], pm = 1, dm = 1, tm = 1;
  if (!parts) {
    parts = ar.idle;
    if (kind === 'hurt') { pm = 1.25; dm = 0.45; }
    else if (kind === 'death') { pm = 0.85; dm = 1.5; tm = 0.7; }
    else if (kind === 'attack') { pm = 1.1; dm = 0.7; }
    else if (kind === 'no') { pm = 0.9; tm = 0.8; }
  }
  const jit = 0.95 + Math.random() * 0.1, p = voice.pitch * (o.pitch || 1) * pm * jit;
  const fs = (ar.size || 1) * Math.pow(voice.pitch * (o.pitch || 1), 0.5) * (0.97 + Math.random() * 0.06), nf = Math.sqrt(p);
  const big = voice.name === 'roar' || voice.name === 'triad' || voice.name === 'listener' || voice.name === 'ravager';
  // the far field by size (echoes.js): a roar or a golem's slam carries off the cliffs, a hen's cluck stays put
  const far = kind === 'idle' ? (big ? 0.25 : 0) : big ? 0.55 : voice.name === 'golem' ? 0.45 : 0;   // the rest ride the bus send (audio.js FAR_BUS)
  const v = A.voice(o.prio ?? (kind === 'idle' ? 0 : 1), o.pos, big ? 96 : 32, o.vol ?? 0.5, 'mob', o.wet ? { big: far, wet: o.wet } : { big: far });   // o.wet: a faint room (the villagers' voice, audio/folk.js)
  if (!v) return;
  for (const q of pick(parts)) {
    const t = v.t + q.at * dm, dur = q.dur * dm;
    if (q.k === 'v') {
      const form = q.vo ? vowel(q.vo, fs) : null, formTo = q.voTo ? vowel(q.voTo, fs) : null, att = Math.min(q.att ?? 0.01, dur * 0.4);
      A.osc(v, t, { ...q, w: 'sawtooth', f: q.f * p, to: q.to ? q.to * p * tm : 0, mid: q.mid ? [q.mid[0] * p, q.mid[1]] : null, dur, form, formTo, att });
      if (q.breath) { const F = (form || vowel('er', fs))[1][0]; A.noise(v, t, { type: 'bandpass', f: F, to: formTo ? formTo[1][0] : 0, q: 1.6, dur, att: Math.max(att, 0.015), buf: 'pink', hold: q.env !== 'perc' && dur > 0.2, g: q.g * q.breath * 0.8 }); }
    }
    else if (q.k === 'n') A.noise(v, t, { ...q, f: q.f * nf, to: q.to ? q.to * nf * tm : 0, dur, att: Math.min(q.att ?? 0.005, dur * 0.4) });
    else A.ring(v, t, { ...q, f: q.f * p, dur });
  }
  A.done(v);
}

// mob footsteps by style; fam is the material family under the mob (for boots and shuffles). Leif: "every step mobs
// take should make a sound, for all mobs ... they can't sneak around silently": a step is near the player's own step
// level, scaled by the mob's weight in the caller; a shuffle drags the foot after the fall; styles beyond feet are the
// ambient animation sounds a mob's rig sends (src/mobs/art/anim.js): flap (wing beat), swish (a tail), clank (armour),
// rattle (bones), drip (the drowned)
export function mobStep(A, style, o, materialSound, fam) {
  if (!style) return;
  const R = Math.random, vol = o.vol ?? 0.1, pos = o.pos, prio = o.prio ?? 0;
  if (style === 'boot' || style === 'shuffle') {
    materialSound(A, fam || 'stone', 'step', { vol: vol * (style === 'shuffle' ? 1.3 : 1.25), pitch: style === 'shuffle' ? 0.82 : 0.95, pos, prio, bus: 'mob' });
    if (style === 'shuffle') A.later(A.now() + 0.06 + R() * 0.04, () => materialSound(A, fam || 'stone', 'step', { vol: vol * 0.7, pitch: 0.6, pos, prio, bus: 'mob' }));   // the drag
    return;
  }
  const v = A.voice(prio, pos, 24, vol * 1.6, 'mob');
  if (!v) return;
  const t = v.t, p = (o.pitch || 1) * (0.9 + R() * 0.2);
  switch (style) {
    case 'hoof': A.noise(v, t, { type: 'bandpass', f: 900 * p, q: 2, dur: 0.045, buf: 'pink', g: 0.6 }); A.noise(v, t, { type: 'lowpass', f: 350 * p, q: 0, dur: 0.05, buf: 'brown', g: 0.5 }); break;
    case 'paw': A.noise(v, t, { type: 'lowpass', f: 800 * p, q: 0, dur: 0.05, buf: 'pink', g: 0.45 }); break;
    case 'tiny': A.noise(v, t, { type: 'bandpass', f: 2400 * p, q: 0.8, dur: 0.03, buf: 'pink', g: 0.3 }); break;
    case 'grassy': A.noise(v, t, { type: 'bandpass', f: 1800 * p, q: 0.7, dur: 0.07, grains: 2, gap: 0.025, buf: 'pink', g: 0.35 }); break;
    case 'soft': A.noise(v, t, { type: 'lowpass', f: 550 * p, q: 0, dur: 0.07, buf: 'pink', g: 0.35 }); break;
    case 'bone': A.noise(v, t, { type: 'bandpass', f: 2000 * p, q: 3, dur: 0.07, grains: 2, gap: 0.03, buf: 'pink', g: 0.4 }); A.noise(v, t, { type: 'lowpass', f: 420 * p, q: 0, dur: 0.05, buf: 'brown', g: 0.35 }); break;
    case 'claw': A.noise(v, t, { type: 'bandpass', f: 3800 * p, q: 4, dur: 0.06, grains: 3, gap: 0.018, g: 0.3 }); break;
    case 'slime': A.noise(v, t, { type: 'lowpass', f: 600 * p, to: 260 * p, q: 4, dur: 0.11, buf: 'pink', g: 0.45 }); break;
    case 'heavy': A.noise(v, t, { type: 'lowpass', f: 160 * p, q: 0, dur: 0.2, buf: 'brown', g: 0.8 }); A.noise(v, t, { type: 'lowpass', f: 500 * p, q: 0, dur: 0.08, buf: 'pink', g: 0.3 }); break;
    case 'wing': A.noise(v, t, { type: 'lowpass', f: 500 * p, to: 200 * p, q: 0, dur: 0.18, att: 0.05, buf: 'pink', g: 0.4 }); break;
    // ---- ambient animation sounds
    case 'flap': A.noise(v, t, { type: 'lowpass', f: 700 * p, to: 180 * p, q: 0, dur: 0.16, att: 0.04, buf: 'pink', g: 0.45 }); A.noise(v, t + 0.02, { type: 'bandpass', f: 1600 * p, q: 1, dur: 0.05, buf: 'pink', g: 0.15 }); break;   // the beat, the feathers snap
    case 'buzz': A.noise(v, t, { type: 'bandpass', f: 230 * p, q: 8, dur: 0.25, att: 0.05, buf: 'pink', g: 0.3 }); break;
    case 'swish': A.noise(v, t, { type: 'bandpass', f: 900 * p, to: 2200 * p, q: 0.8, dur: 0.22, att: 0.08, buf: 'pink', g: 0.3 }); break;
    case 'clank': A.ring?.(v, t, { f: 1900 * p, ratios: [1, 1.42, 2.3], dur: 0.14, g: 0.05 }); A.noise(v, t, { type: 'bandpass', f: 2600 * p, q: 3, dur: 0.05, buf: 'pink', g: 0.35 }); A.noise(v, t, { type: 'lowpass', f: 300 * p, q: 0, dur: 0.06, buf: 'brown', g: 0.3 }); break;
    case 'rattle': A.noise(v, t, { type: 'bandpass', f: 2200 * p, q: 3, dur: 0.2, grains: 4, gap: 0.04, buf: 'pink', g: 0.3 }); break;
    case 'drip': A.noise(v, t, { type: 'bandpass', f: 1400 * p, to: 2600 * p, q: 10, dur: 0.05, g: 0.3 }); A.noise(v, t + 0.12, { type: 'bandpass', f: 1200 * p, to: 2200 * p, q: 10, dur: 0.04, g: 0.2 }); break;
    case 'crackle': A.noise(v, t, { type: 'highpass', f: 3500 * p, q: 0, dur: 0.2, grains: 5, gap: 0.03, g: 0.2 }); break;
    case 'rustle': A.noise(v, t, { type: 'bandpass', f: 2600 * p, q: 0.7, dur: 0.14, grains: 3, gap: 0.03, buf: 'pink', g: 0.3 }); break;
  }
  A.done(v);
}
// ambient animation sounds per mob: which style a rig's 'footfall' events carry for wings, tails and armour
// (anim.js reads these; a species may also set sp.flapSound / sp.tailSound / sp.armourSound)
export const AMBIENT_STYLE = {
  wing: { hushwing: 'flap', barn_owl: 'flap', songbird: 'flap', cinder_imp: 'flap', hollow_warden: 'flap', duskbat: 'flap', bloomwing: 'buzz', gleaner: 'buzz', rift_wisp: 'buzz', firefly: 'buzz' },
  tail: { greymaw: 'swish', hearthcat: 'swish', duskfox: 'swish', dunrunner: 'swish', lowhorn: 'swish', ironhorn: 'swish', cinder_boar: 'swish', frostbear: 'swish', hollow_warden: 'swish', fallow_deer: 'swish' },
  armour: { grave_knight: 'clank', warlord: 'clank', sworn: 'clank', bellward: 'clank', reaver_captain: 'clank', cinder_thane: 'clank', bone_rider: 'rattle', bone_archer: 'rattle', frost_archer: 'rattle', bog_archer: 'rattle', cinder_skeleton: 'crackle', tidewalker: 'drip', bog_body: 'drip', bloomer: 'rustle' },
};

// ---- the Ember Realm's own voices (horror pass): every Nether mob has a sound set, none silent ----
// the ghast's cry: a long, falling child-like wail (idle), a shriek when it charges, a drawn-out sob on death
ARCHETYPES.wail = {
  idle: [[V(0, { f: 420, mid: [640, 0.35], to: 300, dur: 1.4, vo: 'i', voTo: 'o', breath: 0.4, vib: [5, 40], att: 0.15, g: 0.3 })],
    [V(0, { f: 360, mid: [520, 0.5], to: 240, dur: 1.8, vo: 'e', voTo: 'u', breath: 0.45, vib: [4, 50], att: 0.2, g: 0.28 })]],
  attack: [[V(0, { f: 700, to: 1100, dur: 0.45, vo: 'i', breath: 0.5, g: 0.34 }), N(0, { type: 'highpass', f: 2800, q: 0, dur: 0.45, g: 0.18 })]],
  hurt: [[V(0, { f: 900, to: 500, dur: 0.35, vo: 'i', voTo: 'o', breath: 0.5, g: 0.3 })]],
  death: [[V(0, { f: 520, mid: [700, 0.2], to: 110, dur: 2.2, vo: 'i', voTo: 'u', breath: 0.5, vib: [6, 30], g: 0.3 })]],
  size: 2.2, step: 'wing',
};
// the blaze: a dry rasping breath and crackling
ARCHETYPES.blazebreath = {
  idle: [[N(0, { type: 'bandpass', f: 700, to: 1400, q: 1.5, dur: 0.9, buf: 'pink', am: [14, 0.6], g: 0.35 }), N(0.1, { type: 'highpass', f: 3500, q: 0, dur: 0.8, grains: 9, gap: 0.07, g: 0.14 })]],
  attack: [[N(0, { type: 'bandpass', f: 500, to: 1800, q: 1, dur: 0.4, buf: 'pink', g: 0.4 })]],
  hurt: [[N(0, { type: 'bandpass', f: 1500, to: 600, q: 2, dur: 0.25, g: 0.4 })]],
  death: [[N(0, { type: 'bandpass', f: 1200, to: 200, q: 1.2, dur: 1.1, buf: 'pink', g: 0.4 })]],
  size: 1, step: 'wing',
};
Object.assign(MOB_VOICES, {
  cinder_imp: ['wail', 1], lampwraith: ['blazebreath', 1], cinder_thane: ['haggler', 0.7], greyed_haggler: ['groan', 0.8],
  greyed_boar: ['boar', 0.75], magma_blob_m: ['magma', 1.3], magma_blob_s: ['magma', 1.6],
});
Object.assign(MOB_SAMPLES, {
  cinder_imp: R_('mob_screech', { rate: 0.55 }), lampwraith: R_('mob_hiss', { rate: 0.6 }), cinder_thane: R_('mob_grunt', { rate: 0.65, attack: 'mob_growl' }),
  greyed_haggler: R_('mob_groan', { rate: 0.7 }), greyed_boar: R_('town_pig', { rate: 0.65, attack: 'mob_growl' }),
});
