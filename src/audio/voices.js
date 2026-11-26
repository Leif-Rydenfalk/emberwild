// Mob voices: every mob type maps to an archetype (cow-like low moo, bleat, cluck, growl, meow, neigh, hums,
// groans, rattles, hisses, roars...). An archetype is a few synth parts per kind (idle / hurt / death /
// attack) plus a step style. Kinds that are missing are derived from idle (hurt: higher and shorter,
// death: lower and longer), so no mob is ever silent.
//
// Parts: V = voiced (oscillator through formant filters), N = noise, G = ring (bells, metal), all with `at`
// offset in seconds. Frequencies are for an adult; `pitch` scales them (babies, gel cube sizes).
const V = (at, o) => ({ k: 'v', at, ...o }), N = (at, o) => ({ k: 'n', at, ...o }), G = (at, o) => ({ k: 'r', at, ...o });
const SAW = 'sawtooth', TRI = 'triangle', SIN = 'sine', SQ = 'square';

export const ARCHETYPES = {
  moo: {
    idle: [[V(0, { f: 118, mid: [130, 0.3], to: 92, dur: 1.3, w: SAW, form: [[420, 5], [880, 6]], vib: [4.5, 2], att: 0.18, g: 0.5 })],
      [V(0, { f: 104, mid: [112, 0.5], to: 88, dur: 0.85, w: SAW, form: [[400, 5], [820, 6]], att: 0.12, g: 0.45 })]],
    hurt: [[V(0, { f: 150, to: 110, dur: 0.35, w: SAW, form: [[450, 5], [950, 6]], att: 0.02, g: 0.55 })]],
    death: [[V(0, { f: 122, to: 68, dur: 1.6, w: SAW, form: [[420, 5], [860, 6]], att: 0.05, g: 0.5 })]],
    step: 'hoof',
  },
  bleat: {
    idle: [[V(0, { f: 330, to: 300, dur: 0.65, w: SAW, form: [[700, 6], [1700, 8]], vib: [8, 22], am: [8, 0.45], att: 0.04, g: 0.38 })],
      [V(0, { f: 360, to: 310, dur: 0.45, w: SAW, form: [[720, 6], [1800, 8]], vib: [9, 26], am: [9, 0.5], att: 0.03, g: 0.34 })]],
    hurt: [[V(0, { f: 420, to: 340, dur: 0.25, w: SAW, form: [[760, 6], [1900, 8]], am: [11, 0.5], g: 0.42 })]],
    death: [[V(0, { f: 340, to: 210, dur: 0.95, w: SAW, form: [[680, 6], [1600, 8]], vib: [7, 20], am: [7, 0.5], g: 0.38 })]],
    step: 'hoof',
  },
  goat: {
    idle: [[V(0, { f: 255, mid: [290, 0.25], to: 230, dur: 0.75, w: SAW, form: [[620, 5], [1500, 6]], vib: [6, 30], am: [6, 0.5], att: 0.05, g: 0.36 }),
      N(0, { type: 'bandpass', f: 1800, q: 1, dur: 0.55, att: 0.06, g: 0.1 })]],
    hurt: [[V(0, { f: 330, to: 260, dur: 0.25, w: SAW, form: [[680, 5], [1600, 6]], am: [10, 0.4], g: 0.4 })]],
    step: 'hoof',
  },
  oink: {
    idle: [[V(0, { f: 140, to: 108, dur: 0.14, w: SAW, form: [[380, 4], [1100, 5]], am: [35, 0.6], att: 0.01, g: 0.45 }),
      V(0.19, { f: 150, to: 112, dur: 0.12, w: SAW, form: [[380, 4], [1100, 5]], am: [35, 0.6], att: 0.01, g: 0.4 })],
      [V(0, { f: 128, to: 100, dur: 0.22, w: SAW, form: [[360, 4], [1000, 5]], am: [30, 0.6], att: 0.02, g: 0.45 })]],
    hurt: [[V(0, { f: 600, mid: [820, 0.3], to: 500, dur: 0.3, w: SAW, form: [[900, 4], [2200, 6]], g: 0.38 })]],
    death: [[V(0, { f: 640, mid: [780, 0.2], to: 260, dur: 0.85, w: SAW, form: [[900, 4], [2000, 6]], g: 0.36 })]],
    step: 'paw',
  },
  cluck: {
    idle: [[V(0, { f: 520, to: 380, dur: 0.05, w: SQ, form: [[950, 5], [2400, 7]], g: 0.26 }), V(0.11, { f: 540, to: 390, dur: 0.05, w: SQ, form: [[950, 5], [2400, 7]], g: 0.24 }),
      V(0.19, { f: 500, to: 360, dur: 0.06, w: SQ, form: [[950, 5], [2400, 7]], g: 0.22 })],
      [V(0, { f: 480, mid: [640, 0.6], to: 560, dur: 0.22, w: SQ, form: [[1000, 5], [2500, 7]], g: 0.22 })]],
    hurt: [[V(0, { f: 900, to: 600, dur: 0.12, w: SQ, form: [[1200, 5], [2600, 7]], g: 0.3 }), N(0, { type: 'bandpass', f: 1400, q: 1, dur: 0.25, grains: 4, gap: 0.05, g: 0.25 })]],
    death: [[V(0, { f: 820, to: 420, dur: 0.3, w: SQ, form: [[1100, 5], [2500, 7]], g: 0.28 }), N(0.05, { type: 'bandpass', f: 1200, q: 1, dur: 0.4, grains: 6, gap: 0.05, g: 0.25 })]],
    step: 'tiny',
  },
  neigh: {
    idle: [[V(0, { f: 520, mid: [960, 0.18], to: 400, dur: 1.15, w: SAW, form: [[800, 4], [2000, 6]], vib: [11, 60], att: 0.05, g: 0.32 })],
      [N(0, { type: 'lowpass', f: 900, q: 0.6, dur: 0.38, att: 0.02, buf: 'pink', am: [32, 0.6], g: 0.5 })]],
    hurt: [[V(0, { f: 720, to: 480, dur: 0.3, w: SAW, form: [[900, 4], [2100, 6]], vib: [12, 40], g: 0.36 })]],
    death: [[V(0, { f: 640, mid: [800, 0.15], to: 230, dur: 1.5, w: SAW, form: [[800, 4], [1900, 6]], vib: [9, 50], g: 0.34 })]],
    step: 'hoof',
  },
  rabbit: {
    idle: [[N(0, { type: 'highpass', f: 2600, q: 0.8, dur: 0.18, grains: 3, gap: 0.06, g: 0.25 })]],
    hurt: [[V(0, { f: 1800, to: 1350, dur: 0.1, w: SIN, g: 0.25 })]],
    death: [[V(0, { f: 1900, to: 900, dur: 0.35, w: TRI, g: 0.22 })]],
    step: 'tiny',
  },
  wolf: {
    idle: [[N(0, { type: 'bandpass', f: 1100, q: 1, dur: 0.7, grains: 4, gap: 0.17, buf: 'pink', g: 0.28 })],
      [V(0, { f: 700, mid: [960, 0.5], to: 740, dur: 0.85, w: SIN, form: [[1000, 3]], vib: [6, 14], att: 0.08, g: 0.22 })],
      [V(0, { f: 330, to: 210, dur: 0.12, w: SAW, form: [[600, 3], [1500, 4]], g: 0.45 }), N(0, { type: 'bandpass', f: 900, q: 1, dur: 0.1, g: 0.25 })]],
    attack: [[V(0, { f: 86, to: 80, dur: 0.65, w: SAW, form: [[450, 3], [1100, 5]], am: [28, 0.7], att: 0.04, g: 0.45 })]],
    hurt: [[V(0, { f: 920, to: 600, dur: 0.16, w: SAW, form: [[1200, 3], [2400, 5]], g: 0.32 })]],
    death: [[V(0, { f: 820, mid: [900, 0.2], to: 300, dur: 1.1, w: SIN, form: [[1000, 3]], vib: [5, 18], g: 0.26 })]],
    step: 'paw',
  },
  cat: {
    idle: [[V(0, { f: 520, mid: [720, 0.4], to: 460, dur: 0.7, w: SAW, form: [[600, 5], [1900, 7]], formTo: [[1000, 5], [1300, 7]], att: 0.05, g: 0.28 })],
      [N(0, { type: 'lowpass', f: 320, q: 1, buf: 'brown', dur: 1.6, att: 0.2, am: [26, 0.85], g: 0.5 })]],
    attack: [[N(0, { type: 'highpass', f: 3400, q: 0.7, dur: 0.5, att: 0.03, g: 0.32 })]],
    hurt: [[V(0, { f: 800, to: 620, dur: 0.22, w: SAW, form: [[900, 5], [2000, 7]], g: 0.3 })]],
    death: [[V(0, { f: 640, mid: [700, 0.2], to: 330, dur: 0.9, w: SAW, form: [[700, 5], [1700, 7]], formTo: [[500, 5], [1200, 7]], g: 0.26 })]],
    step: 'paw',
  },
  fox: {
    idle: [[V(0, { f: 900, to: 680, dur: 0.12, w: SAW, form: [[1300, 4], [2600, 6]], g: 0.26 }), V(0.2, { f: 940, to: 700, dur: 0.11, w: SAW, form: [[1300, 4], [2600, 6]], g: 0.22 })],
      [V(0, { f: 1150, mid: [1500, 0.3], to: 900, dur: 0.5, w: SAW, form: [[1500, 4], [3000, 6]], vib: [9, 30], g: 0.2 })]],
    step: 'paw',
  },
  bee: {
    idle: [[V(0, { f: 205, to: 225, dur: 1.2, w: SAW, form: [[900, 1.5], [2200, 3]], vib: [9, 8], am: [52, 0.35], att: 0.25, g: 0.16 })]],
    hurt: [[V(0, { f: 300, to: 260, dur: 0.25, w: SAW, form: [[1000, 1.5]], am: [60, 0.4], g: 0.2 })]],
    death: [[V(0, { f: 260, to: 120, dur: 0.6, w: SAW, form: [[900, 1.5]], am: [50, 0.4], g: 0.18 })]],
    step: null,
  },
  fish: {
    idle: [[V(0, { f: 600, to: 1200, dur: 0.05, w: SIN, g: 0.14 }), V(0.12, { f: 700, to: 1350, dur: 0.045, w: SIN, g: 0.1 })]],
    hurt: [[N(0, { type: 'lowpass', f: 750, q: 1, dur: 0.08, buf: 'pink', g: 0.5 }), V(0, { f: 300, to: 180, dur: 0.06, w: SIN, g: 0.2 })]],
    death: [[N(0, { type: 'lowpass', f: 700, q: 1, dur: 0.3, grains: 3, gap: 0.1, buf: 'pink', g: 0.45 })]],
    step: null,
  },
  puffer: {
    idle: [[N(0, { type: 'lowpass', f: 450, to: 1600, q: 1, dur: 0.3, buf: 'pink', att: 0.1, g: 0.35 }), V(0.25, { f: 500, to: 900, dur: 0.06, w: SIN, g: 0.12 })]],
    hurt: [[N(0, { type: 'lowpass', f: 1600, to: 400, q: 1, dur: 0.35, buf: 'pink', g: 0.4 })]],
    step: null,
  },
  groan: {
    idle: [[V(0, { f: 82, mid: [96, 0.4], to: 70, dur: 1.4, w: SAW, form: [[380, 4], [750, 5]], vib: [3, 4], att: 0.25, g: 0.42 }),
      N(0.05, { type: 'bandpass', f: 900, q: 1, dur: 1.2, att: 0.3, g: 0.1 })],
      [V(0, { f: 92, mid: [80, 0.6], to: 84, dur: 0.9, w: SAW, form: [[400, 4], [800, 5]], am: [6, 0.4], att: 0.15, g: 0.4 })]],
    attack: [[V(0, { f: 104, mid: [132, 0.3], to: 86, dur: 0.5, w: SAW, form: [[420, 4], [880, 5]], am: [20, 0.4], att: 0.03, g: 0.45 })]],
    hurt: [[V(0, { f: 112, to: 80, dur: 0.3, w: SAW, form: [[420, 4], [860, 5]], att: 0.02, g: 0.45 })]],
    death: [[V(0, { f: 92, to: 44, dur: 1.8, w: SAW, form: [[380, 4], [720, 5]], vib: [3, 5], g: 0.42 }), N(0.1, { type: 'bandpass', f: 800, q: 1, dur: 1.4, g: 0.08 })]],
    step: 'shuffle',
  },
  husk: {
    idle: [[V(0, { f: 76, mid: [88, 0.4], to: 66, dur: 1.3, w: SAW, form: [[500, 3], [1000, 4]], vib: [3, 4], att: 0.2, g: 0.38 }),
      N(0, { type: 'highpass', f: 1800, q: 0.7, dur: 1.2, att: 0.3, g: 0.14 })]],
    step: 'shuffle',
  },
  drowned: {
    idle: [[V(0, { f: 88, mid: [98, 0.4], to: 74, dur: 1.3, w: SAW, form: [[360, 4], [700, 5]], am: [18, 0.55], att: 0.2, g: 0.38 }),
      V(0.4, { f: 500, to: 1000, dur: 0.05, w: SIN, g: 0.1 }), V(0.7, { f: 600, to: 1150, dur: 0.05, w: SIN, g: 0.08 })]],
    step: 'shuffle',
  },
  rattle: {
    idle: [[N(0, { type: 'bandpass', f: 2400, q: 4, dur: 0.42, grains: 7, gap: 0.045, g: 0.48 }), V(0, { f: 720, to: 600, dur: 0.04, w: TRI, g: 0.18 })]],
    hurt: [[N(0, { type: 'bandpass', f: 2600, q: 3, dur: 0.2, grains: 4, gap: 0.035, g: 0.55 }), V(0, { f: 820, to: 520, dur: 0.06, w: TRI, g: 0.22 })]],
    death: [[N(0, { type: 'bandpass', f: 2200, q: 3, dur: 0.9, grains: 14, gap: 0.055, g: 0.5 }), V(0.5, { f: 160, to: 80, dur: 0.12, w: SIN, g: 0.3 })]],
    step: 'bone',
  },
  frostbones: {
    idle: [[N(0, { type: 'bandpass', f: 2700, q: 4, dur: 0.4, grains: 6, gap: 0.045, g: 0.42 }), G(0.05, { f: 2800, ratios: [1, 1.5], dur: 0.35, g: 0.05 })]],
    step: 'bone',
  },
  bogbones: {
    idle: [[N(0, { type: 'bandpass', f: 1500, q: 2, dur: 0.42, grains: 6, gap: 0.05, g: 0.42 }), V(0.1, { f: 180, to: 90, dur: 0.14, w: SIN, g: 0.2 })]],
    step: 'bone',
  },
  charbones: {
    idle: [[N(0, { type: 'bandpass', f: 2100, q: 3, dur: 0.4, grains: 6, gap: 0.05, g: 0.42 }), N(0.05, { type: 'highpass', f: 3000, q: 0.7, dur: 0.4, grains: 5, gap: 0.06, g: 0.2 })]],
    step: 'bone',
  },
  spider: {
    idle: [[N(0, { type: 'bandpass', f: 3200, q: 2, dur: 0.7, att: 0.15, g: 0.3 }), N(0.25, { type: 'bandpass', f: 5000, q: 5, dur: 0.25, grains: 6, gap: 0.03, g: 0.26 })]],
    hurt: [[N(0, { type: 'bandpass', f: 3800, q: 2, dur: 0.25, att: 0.01, g: 0.4 })]],
    death: [[N(0, { type: 'bandpass', f: 3000, to: 1200, q: 2, dur: 1.1, att: 0.02, g: 0.35 }), N(0.3, { type: 'bandpass', f: 4500, q: 5, dur: 0.6, grains: 10, gap: 0.05, g: 0.22 })]],
    attack: [[N(0, { type: 'bandpass', f: 4200, q: 3, dur: 0.18, att: 0.01, g: 0.38 })]],
    step: 'claw',
  },
  mite: {
    idle: [[N(0, { type: 'bandpass', f: 5500, q: 6, dur: 0.3, grains: 9, gap: 0.025, g: 0.25 })]],
    hurt: [[N(0, { type: 'bandpass', f: 6000, q: 4, dur: 0.12, grains: 3, gap: 0.02, g: 0.3 })]],
    step: 'claw',
  },
  bloomer: {
    idle: [[N(0, { type: 'highpass', f: 2000, q: 0.7, dur: 0.45, grains: 3, gap: 0.12, buf: 'pink', g: 0.25 })]],
    hurt: [[N(0, { type: 'highpass', f: 1800, q: 0.7, dur: 0.2, grains: 2, gap: 0.05, g: 0.35 }), V(0, { f: 300, to: 200, dur: 0.06, w: SIN, g: 0.2 })]],
    death: [[N(0, { type: 'bandpass', f: 1500, to: 400, q: 0.8, dur: 0.9, buf: 'pink', g: 0.3 })]],
    step: 'grassy',
  },
  imp: {
    idle: [[V(0, { f: 640, mid: [900, 0.4], to: 700, dur: 0.6, w: TRI, form: [[1200, 2]], vib: [7, 30], att: 0.06, g: 0.24 }),
      N(0, { type: 'highpass', f: 3000, q: 0.7, dur: 0.5, grains: 5, gap: 0.08, g: 0.16 })]],
    hurt: [[V(0, { f: 1100, to: 760, dur: 0.2, w: TRI, form: [[1500, 2]], g: 0.28 })]],
    death: [[V(0, { f: 900, to: 220, dur: 0.9, w: TRI, form: [[1200, 2]], g: 0.24 }), N(0.1, { type: 'highpass', f: 2500, to: 600, q: 0.7, dur: 0.9, g: 0.16 })]],
    step: null,
  },
  slime: {
    idle: [[V(0, { f: 230, to: 120, dur: 0.15, w: SIN, g: 0.38 }), N(0, { type: 'lowpass', f: 650, q: 1.2, dur: 0.12, buf: 'pink', g: 0.36 })]],
    hurt: [[V(0, { f: 320, to: 170, dur: 0.12, w: SIN, g: 0.38 }), N(0, { type: 'lowpass', f: 800, q: 1.2, dur: 0.1, buf: 'pink', g: 0.36 })]],
    death: [[V(0, { f: 260, to: 70, dur: 0.4, w: SIN, g: 0.4 }), N(0, { type: 'lowpass', f: 900, to: 250, q: 1.2, dur: 0.35, buf: 'pink', g: 0.4 })]],
    step: 'slime',
  },
  magma: {
    idle: [[V(0, { f: 160, to: 80, dur: 0.18, w: SIN, g: 0.4 }), N(0, { type: 'lowpass', f: 450, q: 1.2, dur: 0.14, buf: 'brown', g: 0.4 }), N(0.05, { type: 'highpass', f: 4200, q: 0.6, dur: 0.25, g: 0.14 })]],
    step: 'slime',
  },
  warp: {
    idle: [[V(0, { f: 180, to: 540, dur: 0.7, w: SIN, vib: [14, 40], g: 0.26 }), V(0, { f: 184, to: 62, dur: 0.7, w: TRI, g: 0.18 })],
      [V(0, { f: 120, mid: [90, 0.5], to: 140, dur: 1.1, w: TRI, form: [[500, 3]], vib: [4, 12], att: 0.2, g: 0.22 })]],
    hurt: [[V(0, { f: 400, mid: [720, 0.2], to: 300, dur: 0.6, w: SAW, form: [[900, 3], [2500, 5]], vib: [20, 60], g: 0.28 })]],
    death: [[V(0, { f: 520, mid: [700, 0.1], to: 70, dur: 1.7, w: SAW, form: [[900, 3], [2200, 5]], vib: [18, 50], g: 0.28 })]],
    step: 'soft',
  },
  roar: {
    idle: [[V(0, { f: 52, mid: [62, 0.35], to: 44, dur: 2.6, w: SAW, form: [[300, 3], [620, 4]], vib: [5, 3], am: [13, 0.35], att: 0.4, g: 0.62 }),
      V(0, { f: 78, mid: [93, 0.35], to: 66, dur: 2.4, w: SAW, form: [[420, 4]], att: 0.45, g: 0.3 }),
      N(0, { type: 'lowpass', f: 480, q: 0.8, dur: 2.4, buf: 'brown', att: 0.4, g: 0.4 })]],
    hurt: [[V(0, { f: 70, to: 52, dur: 0.7, w: SAW, form: [[320, 3], [660, 4]], am: [16, 0.4], att: 0.05, g: 0.6 })]],
    death: [[V(0, { f: 64, mid: [74, 0.15], to: 28, dur: 4, w: SAW, form: [[300, 3], [600, 4]], vib: [3, 4], am: [9, 0.4], att: 0.1, g: 0.6 }),
      N(0.2, { type: 'lowpass', f: 300, to: 80, q: 0.8, dur: 4, buf: 'brown', g: 0.5 })]],
    step: 'heavy',
  },
  triad: {
    idle: [[V(0, { f: 70, mid: [78, 0.4], to: 62, dur: 1.8, w: SAW, form: [[350, 3]], am: [9, 0.4], att: 0.3, g: 0.34 }),
      V(0.08, { f: 105, mid: [118, 0.4], to: 93, dur: 1.7, w: SAW, form: [[480, 3]], am: [11, 0.4], att: 0.3, g: 0.26 }),
      V(0.16, { f: 140, mid: [158, 0.4], to: 124, dur: 1.6, w: SAW, form: [[620, 3]], am: [13, 0.4], att: 0.3, g: 0.2 })]],
    hurt: [[N(0, { type: 'bandpass', f: 1800, q: 1, dur: 0.5, att: 0.02, g: 0.35 }), V(0, { f: 95, to: 70, dur: 0.5, w: SAW, form: [[400, 3]], g: 0.4 })]],
    step: null,
  },
  listener: {
    idle: [[V(0, { f: 55, to: 40, dur: 0.14, w: SIN, g: 0.6 }), V(0.24, { f: 50, to: 38, dur: 0.16, w: SIN, g: 0.5 }),
      N(0.5, { type: 'bandpass', f: 900, q: 3, dur: 0.6, grains: 6, gap: 0.09, g: 0.22 })]],
    attack: [[V(0, { f: 70, mid: [84, 0.3], to: 55, dur: 1.1, w: SAW, form: [[320, 3], [700, 4]], am: [22, 0.45], att: 0.08, g: 0.6 }),
      N(0, { type: 'lowpass', f: 600, q: 0.8, dur: 1, buf: 'brown', att: 0.08, g: 0.4 })]],
    hurt: [[V(0, { f: 78, to: 58, dur: 0.5, w: SAW, form: [[320, 3], [700, 4]], am: [18, 0.4], g: 0.55 })]],
    step: 'heavy',
  },
  crone: {
    idle: [[V(0, { f: 330, mid: [390, 0.3], to: 300, dur: 0.9, w: SAW, form: [[700, 6], [1800, 8]], am: [7, 0.7], att: 0.03, g: 0.24 })],
      [V(0, { f: 260, mid: [300, 0.5], to: 250, dur: 1.1, w: SAW, form: [[600, 7], [2000, 9]], att: 0.15, g: 0.2 })]],
    hurt: [[V(0, { f: 500, to: 380, dur: 0.25, w: SAW, form: [[800, 6], [1900, 8]], g: 0.3 })]],
    step: 'shuffle',
  },
  screech: {
    idle: [[V(0, { f: 780, mid: [980, 0.3], to: 620, dur: 0.9, w: SAW, form: [[1500, 3], [3000, 5]], vib: [6, 25], att: 0.1, g: 0.18 }),
      N(0, { type: 'highpass', f: 2500, q: 0.7, dur: 0.8, att: 0.2, g: 0.08 })]],
    hurt: [[V(0, { f: 1100, to: 800, dur: 0.3, w: SAW, form: [[1700, 3], [3200, 5]], g: 0.24 })]],
    death: [[V(0, { f: 950, to: 300, dur: 1.4, w: SAW, form: [[1500, 3], [3000, 5]], vib: [5, 30], g: 0.2 })]],
    step: 'wing',
  },
  villager: {
    idle: [[V(0, { f: 170, mid: [212, 0.35], to: 158, dur: 0.45, w: SAW, form: [[300, 6], [2300, 10]], att: 0.05, g: 0.32 })],
      [V(0, { f: 175, to: 160, dur: 0.16, w: SAW, form: [[300, 6], [2300, 10]], att: 0.02, g: 0.3 }), V(0.22, { f: 185, mid: [205, 0.5], to: 168, dur: 0.24, w: SAW, form: [[300, 6], [2300, 10]], att: 0.02, g: 0.3 })],
      [V(0, { f: 160, to: 232, dur: 0.4, w: SAW, form: [[300, 6], [2300, 10]], att: 0.05, g: 0.3 })]],
    yes: [[V(0, { f: 180, to: 190, dur: 0.14, w: SAW, form: [[300, 6], [2300, 10]], g: 0.3 }), V(0.2, { f: 200, to: 240, dur: 0.26, w: SAW, form: [[300, 6], [2300, 10]], g: 0.3 })]],
    no: [[V(0, { f: 210, to: 140, dur: 0.45, w: SAW, form: [[300, 6], [2200, 10]], am: [9, 0.3], g: 0.3 })]],
    hurt: [[V(0, { f: 245, to: 180, dur: 0.2, w: SAW, form: [[320, 6], [2300, 10]], g: 0.34 })]],
    death: [[V(0, { f: 205, to: 110, dur: 0.85, w: SAW, form: [[300, 6], [2200, 10]], g: 0.32 })]],
    step: 'boot',
  },
  haggler: {
    idle: [[V(0, { f: 122, to: 96, dur: 0.3, w: SAW, form: [[400, 4], [1100, 5]], am: [30, 0.5], att: 0.02, g: 0.38 }), N(0.32, { type: 'lowpass', f: 900, q: 0.7, dur: 0.18, buf: 'pink', g: 0.35 })],
      [V(0, { f: 140, mid: [175, 0.4], to: 130, dur: 0.5, w: SAW, form: [[420, 5], [1500, 7]], att: 0.04, g: 0.32 })]],
    yes: [[V(0, { f: 150, to: 200, dur: 0.35, w: SAW, form: [[420, 5], [1500, 7]], g: 0.32 })]],
    step: 'boot',
  },
  golem: {
    idle: [[G(0, { f: 196, ratios: [1, 2, 2.76, 5.4], dur: 2.2, g: 0.11 }), V(0, { f: 60, to: 58, dur: 0.6, w: SAW, form: [[300, 6]], am: [12, 0.8], g: 0.14 })]],
    attack: [[N(0, { type: 'lowpass', f: 1200, to: 300, q: 0.8, dur: 0.3, buf: 'pink', g: 0.45 }), V(0.12, { f: 90, to: 45, dur: 0.2, w: SIN, g: 0.5 })]],
    hurt: [[G(0, { f: 330, ratios: [1, 2.71, 4.32], dur: 0.45, g: 0.26 }), N(0, { type: 'bandpass', f: 1800, q: 2, dur: 0.06, g: 0.4 })]],
    death: [[G(0, { f: 146, ratios: [1, 2, 2.76, 5.4], dur: 3, g: 0.22 }), N(0.05, { type: 'lowpass', f: 600, to: 120, q: 0.8, dur: 1.2, buf: 'brown', g: 0.55 }),
      G(0.4, { f: 400, ratios: [1, 2.71, 4.32], dur: 0.5, g: 0.18 })]],
    step: 'heavy',
  },
  raider: {
    idle: [[V(0, { f: 115, mid: [136, 0.4], to: 100, dur: 0.5, w: SAW, form: [[450, 5], [1300, 6]], am: [22, 0.3], att: 0.03, g: 0.34 })],
      [V(0, { f: 120, to: 105, dur: 0.18, w: SAW, form: [[460, 5], [1300, 6]], g: 0.3 }), V(0.26, { f: 128, to: 100, dur: 0.3, w: SAW, form: [[460, 5], [1300, 6]], am: [20, 0.3], g: 0.3 })]],
    attack: [[V(0, { f: 210, mid: [262, 0.3], to: 180, dur: 0.4, w: SAW, form: [[600, 4], [1600, 5]], att: 0.02, g: 0.38 })]],
    hurt: [[V(0, { f: 180, to: 130, dur: 0.2, w: SAW, form: [[500, 5], [1400, 6]], g: 0.38 })]],
    death: [[V(0, { f: 152, to: 80, dur: 0.9, w: SAW, form: [[450, 5], [1300, 6]], g: 0.36 })]],
    step: 'boot',
  },
  hexer: {
    idle: [[V(0, { f: 140, to: 150, dur: 0.95, w: SAW, form: [[500, 8], [1500, 9]], am: [9, 0.6], att: 0.1, g: 0.24 }), G(0.25, { f: 1400, ratios: [1, 1.5, 2], dur: 0.6, g: 0.05 })]],
    attack: [[G(0, { f: 880, ratios: [1, 1.5, 2.25, 3], dur: 1.1, g: 0.1 }), N(0, { type: 'bandpass', f: 600, to: 3000, q: 3, dur: 0.9, att: 0.3, g: 0.22 })]],
    hurt: [[V(0, { f: 190, to: 140, dur: 0.22, w: SAW, form: [[520, 6], [1500, 7]], g: 0.36 })]],
    step: 'boot',
  },
  wisp: {
    idle: [[V(0, { f: 1300, mid: [1700, 0.5], to: 1200, dur: 0.45, w: SIN, vib: [16, 80], g: 0.14 })]],
    hurt: [[V(0, { f: 1800, to: 1200, dur: 0.25, w: TRI, vib: [20, 90], g: 0.18 })]],
    death: [[V(0, { f: 1600, to: 500, dur: 0.8, w: TRI, vib: [12, 60], g: 0.16 }), G(0.3, { f: 2400, ratios: [1, 1.5], dur: 0.5, g: 0.05 })]],
    step: null,
  },
  ravager: {
    idle: [[N(0, { type: 'lowpass', f: 700, q: 0.7, dur: 0.5, buf: 'pink', att: 0.05, g: 0.5 }), V(0.1, { f: 70, to: 60, dur: 0.6, w: SAW, form: [[350, 4], [800, 5]], am: [18, 0.5], g: 0.42 })]],
    attack: [[V(0, { f: 90, mid: [112, 0.3], to: 70, dur: 1.2, w: SAW, form: [[380, 4], [850, 5]], am: [25, 0.4], att: 0.06, g: 0.55 }), N(0, { type: 'lowpass', f: 500, q: 0.8, dur: 1, buf: 'brown', g: 0.4 })]],
    hurt: [[V(0, { f: 98, to: 74, dur: 0.4, w: SAW, form: [[380, 4], [850, 5]], am: [20, 0.4], g: 0.5 })]],
    death: [[V(0, { f: 90, to: 38, dur: 2, w: SAW, form: [[350, 4], [800, 5]], am: [14, 0.4], g: 0.5 })]],
    step: 'heavy',
  },
  boar: {
    idle: [[V(0, { f: 100, to: 82, dur: 0.28, w: SAW, form: [[350, 4], [1000, 5]], am: [34, 0.6], att: 0.01, g: 0.45 }), N(0.3, { type: 'lowpass', f: 800, q: 0.7, dur: 0.2, buf: 'pink', g: 0.35 })]],
    hurt: [[V(0, { f: 420, mid: [560, 0.3], to: 360, dur: 0.3, w: SAW, form: [[700, 4], [1800, 6]], g: 0.38 })]],
    step: 'hoof',
  },
  strider: {
    idle: [[V(0, { f: 300, to: 280, dur: 0.7, w: TRI, form: [[800, 3]], vib: [15, 40], att: 0.05, g: 0.24 })]],
    hurt: [[V(0, { f: 520, to: 400, dur: 0.18, w: TRI, form: [[900, 3]], vib: [18, 40], g: 0.28 })]],
    step: 'hoof',
  },
  shell: {
    idle: [[V(0, { f: 220, to: 180, dur: 0.12, w: TRI, g: 0.2 }), N(0, { type: 'bandpass', f: 1200, q: 3, dur: 0.08, g: 0.3 })]],
    attack: [[N(0, { type: 'bandpass', f: 900, q: 2, dur: 0.1, g: 0.35 }), V(0, { f: 400, to: 800, dur: 0.1, w: SIN, g: 0.2 })]],
    hurt: [[N(0, { type: 'bandpass', f: 1500, q: 3, dur: 0.06, g: 0.4 }), V(0, { f: 260, to: 200, dur: 0.1, w: TRI, g: 0.24 })]],
    death: [[G(0, { f: 520, ratios: [1, 2.1, 3.3], dur: 0.6, g: 0.16 }), N(0, { type: 'bandpass', f: 1300, q: 2, dur: 0.3, grains: 4, gap: 0.06, g: 0.35 })]],
    step: null,
  },
  gale: {
    idle: [[N(0, { type: 'bandpass', f: 600, to: 2400, q: 2, dur: 0.9, att: 0.3, buf: 'pink', g: 0.35 }), V(0.1, { f: 900, mid: [1400, 0.5], to: 1000, dur: 0.8, w: SIN, g: 0.05 })]],
    attack: [[N(0, { type: 'bandpass', f: 2400, to: 500, q: 1.5, dur: 0.45, att: 0.02, buf: 'pink', g: 0.45 })]],
    death: [[N(0, { type: 'bandpass', f: 1500, to: 300, q: 1.5, dur: 1.4, att: 0.05, buf: 'pink', g: 0.4 })]],
    step: null,
  },
  sentinel: {
    idle: [[V(0, { f: 240, mid: [300, 0.5], to: 220, dur: 1.4, w: SIN, form: [[600, 3]], vib: [3, 10], att: 0.3, g: 0.22 })]],
    attack: [[V(0, { f: 400, to: 1400, dur: 1.5, w: TRI, vib: [8, 10], att: 0.2, g: 0.1 })]],
    hurt: [[V(0, { f: 320, to: 240, dur: 0.3, w: SIN, form: [[600, 3]], g: 0.28 }), N(0, { type: 'lowpass', f: 700, q: 1, dur: 0.1, buf: 'pink', g: 0.3 })]],
    step: null,
  },
  critter: {
    idle: [[V(0, { f: 900, to: 1100, dur: 0.1, w: TRI, g: 0.15 }), V(0.16, { f: 950, to: 1200, dur: 0.08, w: TRI, g: 0.12 })]],
    step: 'tiny',
  },
  beast: {
    idle: [[V(0, { f: 95, to: 85, dur: 0.7, w: SAW, form: [[420, 3], [1000, 5]], am: [24, 0.6], att: 0.05, g: 0.4 })]],
    step: 'paw',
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
  cinder_imp: ['imp', 1], magma_blob: ['magma', 1], gel_cube_s: ['slime', 1.45], gel_cube_m: ['slime', 1], gel_cube_l: ['slime', 0.65],
  voidling: ['warp', 1], hollow_warden: ['roar', 1], ashen_triad: ['triad', 1], listener: ['listener', 1],
  bog_crone: ['crone', 1], hushwing: ['screech', 1],
  hearthfolk: ['villager', 1], villager: ['villager', 1], wayfarer: ['villager', 0.88], ember_haggler: ['haggler', 1], bellward: ['golem', 1],
  reaver: ['raider', 1], reaver_captain: ['raider', 0.82], cleaver: ['raider', 1.06], hexwright: ['hexer', 1], rift_wisp: ['wisp', 1], ironhorn: ['ravager', 1],
  cinder_boar: ['boar', 1], ash_strider: ['strider', 1], pale_shell: ['shell', 1], gale_wisp: ['gale', 1],
  tide_sentinel: ['sentinel', 1], elder_sentinel: ['sentinel', 0.55],
};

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
// kind: idle | hurt | death | attack | yes | no; o: { vol, pos, pitch }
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
  const p = voice.pitch * (o.pitch || 1) * pm * (0.94 + Math.random() * 0.12), fs = Math.pow(p, 0.4), nf = Math.sqrt(p);
  const big = voice.name === 'roar' || voice.name === 'triad' || voice.name === 'listener' || voice.name === 'ravager';
  const v = A.voice(kind === 'idle' ? 0 : 1, o.pos, big ? 96 : 32, o.vol ?? 0.5);
  if (!v) return;
  for (const q of pick(parts)) {
    const t = v.t + q.at * dm, dur = q.dur * dm;
    if (q.k === 'v') A.osc(v, t, { ...q, f: q.f * p, to: q.to ? q.to * p * tm : 0, mid: q.mid ? [q.mid[0] * p, q.mid[1]] : null, dur,
      form: q.form ? q.form.map(([F, Q]) => [F * fs, Q]) : null, formTo: q.formTo ? q.formTo.map(([F, Q]) => [F * fs, Q]) : null, att: Math.min(q.att ?? 0.01, dur * 0.4) });
    else if (q.k === 'n') A.noise(v, t, { ...q, f: q.f * nf, to: q.to ? q.to * nf * tm : 0, dur, att: Math.min(q.att ?? 0.005, dur * 0.4) });
    else A.ring(v, t, { ...q, f: q.f * p, dur });
  }
  A.done(v);
}

// mob footsteps by style; fam is the material family under the mob (for boots and shuffles)
export function mobStep(A, style, o, materialSound, fam) {
  if (!style) return;
  const R = Math.random, vol = o.vol ?? 0.12;
  if (style === 'boot' || style === 'shuffle') return materialSound(A, fam || 'stone', 'step', { vol: vol * (style === 'shuffle' ? 0.9 : 0.75), pitch: style === 'shuffle' ? 0.85 : 1, pos: o.pos });
  const v = A.voice(0, o.pos, 20, vol);
  if (!v) return;
  const t = v.t, p = (o.pitch || 1) * (0.9 + R() * 0.2);
  switch (style) {
    case 'hoof': A.noise(v, t, { type: 'bandpass', f: 1000 * p, q: 3, dur: 0.04, g: 0.6 }); A.osc(v, t, { f: 320 * p, to: 240 * p, dur: 0.05, w: TRI, g: 0.3 }); break;
    case 'paw': A.noise(v, t, { type: 'lowpass', f: 900 * p, q: 0.8, dur: 0.06, buf: 'pink', g: 0.5 }); break;
    case 'tiny': A.noise(v, t, { type: 'highpass', f: 2600 * p, q: 0.8, dur: 0.03, g: 0.35 }); break;
    case 'grassy': A.noise(v, t, { type: 'bandpass', f: 2200 * p, q: 0.7, dur: 0.08, grains: 2, gap: 0.03, buf: 'pink', g: 0.4 }); break;
    case 'soft': A.noise(v, t, { type: 'lowpass', f: 600 * p, q: 0.7, dur: 0.08, buf: 'pink', g: 0.35 }); break;
    case 'bone': A.noise(v, t, { type: 'bandpass', f: 2200 * p, q: 4, dur: 0.08, grains: 2, gap: 0.03, g: 0.45 }); break;
    case 'claw': A.noise(v, t, { type: 'bandpass', f: 4200 * p, q: 5, dur: 0.06, grains: 3, gap: 0.018, g: 0.3 }); break;
    case 'slime': A.osc(v, t, { f: 200 * p, to: 110 * p, dur: 0.12, w: SIN, g: 0.4 }); A.noise(v, t, { type: 'lowpass', f: 600 * p, q: 1.2, dur: 0.1, buf: 'pink', g: 0.4 }); break;
    case 'heavy': A.osc(v, t, { f: 62 * p, to: 40 * p, dur: 0.2, w: SIN, g: 0.7 }); A.noise(v, t, { type: 'lowpass', f: 260 * p, q: 0.8, dur: 0.15, buf: 'brown', g: 0.6 }); break;
    case 'wing': A.noise(v, t, { type: 'lowpass', f: 500 * p, to: 200 * p, q: 0.8, dur: 0.18, att: 0.05, buf: 'pink', g: 0.45 }); break;
  }
  A.done(v);
}
