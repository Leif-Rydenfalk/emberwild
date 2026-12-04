// UI, item and world one-shots: every name the game passes to audio.play(), plus the new ones (equip,
// bell, beacon, craft, trade, note blocks). Each recipe is (A, o) with o = { pos, size, ... }; A is the engine.
// Soft and earthy on purpose: no cartoon boings, no laser zaps.
import { materialSound } from './materials.js';

const R = Math.random, SAW = 'sawtooth', TRI = 'triangle', SIN = 'sine', SQ = 'square';
const PENTA = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24];
const semi = (f, s) => f * Math.pow(2, s / 12);

function creak(A, v, t, f, dur, g) {      // a wooden hinge: a slow, rough saw through a narrow band
  A.osc(v, t, { f, mid: [f * 1.25, 0.5], to: f * 0.9, dur, w: SAW, form: [[700, 6]], am: [38, 0.6], att: dur * 0.3, g });
}
function latch(A, v, t, g = 0.4, f = 2600) { A.noise(v, t, { type: 'bandpass', f, q: 4, dur: 0.025, g }); }
function thud(A, v, t, f = 120, g = 0.5) { A.osc(v, t, { f, to: f * 0.55, dur: 0.1, w: SIN, g }); A.noise(v, t, { type: 'lowpass', f: 500, q: 0.8, dur: 0.09, buf: 'pink', g: g * 0.8 }); }
function bellRing(A, v, t, f, dur, g) { A.ring(v, t, { f, ratios: [0.5, 1, 1.19, 1.5, 2, 2.52, 3.01], dur, g }); }

const uiTock = (A, f, g = 0.5, dur = 0.03) => { const v = A.voice(2, null, 0, 0.2, 'ui'); if (!v) return; A.osc(v, v.t, { f, to: f * 0.7, dur, w: 'triangle', g, att: 0.002, env: 'perc' }); A.noise(v, v.t, { type: 'bandpass', f: f * 3, q: 2, dur: 0.012, buf: 'pink', g: g * 0.5 }); A.done(v); };
export const SFX = {
  ui_click: (A) => uiTock(A, 620 * (0.95 + Math.random() * 0.1)),
  ui_toggle: (A, o) => uiTock(A, o.on ? 820 : 470),
  slot_pick: (A, o) => uiTock(A, 380 * (UI_FAMILY_RATE[o.family] ?? 1), 0.35, 0.04),
  slot_place: (A, o) => uiTock(A, 300 * (UI_FAMILY_RATE[o.family] ?? 1), 0.4, 0.045),
  ui_open: (A) => uiTock(A, 520, 0.4), ui_close: (A) => uiTock(A, 420, 0.35),
  click: (A, o) => { const v = A.voice(2, o.pos, 16, 0.22); if (!v) return; A.noise(v, v.t, { type: 'bandpass', f: 1900, q: 1.5, dur: 0.018, buf: 'pink', g: 0.5 }); A.done(v); },
  pop: (A, o) => { const v = A.voice(2, o.pos, 16, 0.28); if (!v) return; const f = 520 + R() * 160; A.osc(v, v.t, { f, to: f * 1.5, dur: 0.06, w: SIN, g: 0.3, att: 0.006, env: 'perc' }); A.noise(v, v.t, { type: 'lowpass', f: 1400, q: 0, dur: 0.03, buf: 'pink', g: 0.25 }); A.done(v); },
  hurt: (A, o) => {
    const a = Math.min(1, (o.size ?? 3) / 8), v = A.voice(2, null, 0, 0.55 + a * 0.4); if (!v) return;
    thud(A, v, v.t, 110, 0.5);
    A.osc(v, v.t + 0.01, { f: 165 - a * 30, to: 112 - a * 20, dur: 0.16 + a * 0.08, w: SAW, form: [[520, 5], [1400, 6]], att: 0.01, g: 0.3 });
    A.done(v);
  },
  hit: (A, o) => { const v = A.voice(2, o.pos, 24, 0.55); if (!v) return; A.noise(v, v.t, { type: 'lowpass', f: 900, q: 0.8, dur: 0.08, buf: 'pink', g: 0.6 }); A.osc(v, v.t, { f: 140, to: 70, dur: 0.09, w: SIN, g: 0.45 }); A.done(v); },
  crit: (A, o) => {
    const v = A.voice(2, o.pos, 24, 0.55); if (!v) return;
    A.noise(v, v.t, { type: 'lowpass', f: 1200, q: 0.8, dur: 0.07, buf: 'pink', g: 0.5 }); A.noise(v, v.t + 0.02, { type: 'highpass', f: 5000, q: 0.8, dur: 0.18, grains: 3, gap: 0.04, g: 0.2 });
    A.ring(v, v.t + 0.01, { f: 1760, ratios: [1, 1.5], dur: 0.3, g: 0.06 }); A.done(v);
  },
  xp: (A, o) => {
    const n = o.size ?? 1, notes = n >= 10 ? 3 : n >= 3 ? 2 : 1, v = A.voice(2, null, 0, 0.16 + Math.min(0.12, n / 80)); if (!v) return;
    const base = 1318 * (0.95 + R() * 0.1), deg = (R() * 4) | 0;
    for (let k = 0; k < notes; k++) A.osc(v, v.t + k * 0.06, { f: semi(base, PENTA[deg + k * 2]), dur: 0.35 + k * 0.1, w: SIN, g: 0.2 / (1 + k * 0.3), env: 'perc' });
    if (n >= 10) A.noise(v, v.t, { type: 'highpass', f: 6500, q: 0.7, dur: 0.4, att: 0.1, g: 0.05 });
    A.done(v);
  },
  level: (A, o) => {
    const big = (o.size ?? 1) % 5 === 0, v = A.voice(2, null, 0, 0.3); if (!v) return;
    const root = 523.25, seq = big ? [0, 4, 7, 12, 16] : [0, 7, 12];
    seq.forEach((s, i) => A.osc(v, v.t + i * 0.11, { f: semi(root, s), dur: 0.9, w: TRI, g: 0.12, att: 0.006, env: 'perc' }));
    if (big) bellRing(A, v, v.t, 261.6, 2.4, 0.06);
    A.done(v);
  },
  eat: (A, o) => {
    if (o.drink) return SFX.gulp(A, o);
    const v = A.voice(2, null, 0, 0.42); if (!v) return;
    A.noise(v, v.t, { type: 'bandpass', f: 1300 + R() * 500, q: 1, dur: 0.16, grains: 3, gap: 0.05, g: 0.4 });
    A.noise(v, v.t, { type: 'lowpass', f: 400, q: 0.8, dur: 0.07, buf: 'pink', g: 0.3 }); A.done(v);
  },
  gulp: (A, o) => {
    const v = A.voice(2, null, 0, 0.4); if (!v) return;
    A.osc(v, v.t, { f: 320 + R() * 60, to: 170, dur: 0.09, w: SIN, g: 0.35 });
    A.noise(v, v.t, { type: 'lowpass', f: 700, to: 300, q: 2, dur: 0.12, buf: 'pink', g: 0.3 }); A.done(v);
  },
  burp: (A) => {      // the swallow at the end of a meal: a gulp and a soft breath out
    const v = A.voice(2, null, 0, 0.4); if (!v) return;
    A.osc(v, v.t, { f: 280, to: 160, dur: 0.1, w: SIN, g: 0.3 });
    A.noise(v, v.t + 0.14, { type: 'lowpass', f: 900, q: 0.6, dur: 0.35, att: 0.1, buf: 'pink', g: 0.14 }); A.done(v);
  },
  splash: (A, o) => {
    const s = o.size ?? 1, v = A.voice(2, o.pos, 32, 0.45 + 0.15 * s); if (!v) return;
    A.noise(v, v.t, { type: 'lowpass', f: 2400, to: 380, q: 0.7, dur: 0.5, buf: 'pink', g: 0.6 });
    A.noise(v, v.t + 0.05, { type: 'highpass', f: 2500, q: 0.6, dur: 0.35, grains: 5, gap: 0.05, g: 0.2 });
    for (let k = 0; k < 3; k++) A.osc(v, v.t + 0.08 + R() * 0.3, { f: 400 + R() * 500, to: 900 + R() * 900, dur: 0.05, w: SIN, g: 0.1 });
    A.done(v);
  },
  // the water builder's three (coverage.js WATER_SOUNDS, src/ambientfx.js)
  dive: (A, o) => {       // a heavy plunge: the deep splash, a low body thump, a trail of bubbles; size 1.5..3.5 by fall speed
    const s = Math.min(3.5, Math.max(1, o.size ?? 2)), v = A.voice(2, o.pos, 40, Math.min(1, 0.5 + 0.14 * s), { loud: s > 2.5 }); if (!v) return;
    A.osc(v, v.t, { f: 90 + 20 * s, to: 38, dur: 0.22 + 0.05 * s, w: SIN, g: 0.55, env: 'perc' });
    A.noise(v, v.t, { type: 'lowpass', f: 1800 + 300 * s, to: 260, q: 0.8, dur: 0.55 + 0.12 * s, buf: 'pink', g: 0.75 });
    A.noise(v, v.t + 0.04, { type: 'highpass', f: 2200, q: 0.6, dur: 0.4, grains: 4 + (s | 0), gap: 0.05, g: 0.22 });
    for (let k = 0; k < 2 + (s | 0); k++) { const f = 300 + R() * 500; A.osc(v, v.t + 0.3 + k * 0.11 + R() * 0.08, { f, to: f * 1.9, dur: 0.05, w: SIN, g: 0.09 }); }   // the bubble trail
    A.done(v);
  },
  surface: (A, o) => {    // breaking the surface: a gasp of air, water running off, a few drips
    const v = A.voice(2, o.pos, 24, 0.42); if (!v) return;
    A.noise(v, v.t, { type: 'bandpass', f: 700, to: 1400, q: 1.2, dur: 0.32, att: 0.03, buf: 'pink', g: 0.45 });   // the gasp
    A.noise(v, v.t + 0.05, { type: 'lowpass', f: 2200, to: 500, q: 0.6, dur: 0.5, buf: 'pink', g: 0.35 });        // water running off
    for (let k = 0; k < 3; k++) { const f = 900 + R() * 900; A.osc(v, v.t + 0.3 + k * 0.14 + R() * 0.1, { f: f * 1.4, to: f * 0.7, dur: 0.06, w: SIN, g: 0.1 }); }   // drips
    A.done(v);
  },
  bubble: (A, o) => {     // one small bubble popping by the ear
    const v = A.voice(1, o.pos, 8, o.vol ?? 0.15); if (!v) return;
    const f = 450 + R() * 350; A.osc(v, v.t, { f, to: f * 1.9, dur: 0.05, w: SIN, g: 0.5, att: 0.004, env: 'perc' }); A.done(v);
  },
  swim: (A, o) => {
    if (o.drink) return SFX.gulp(A, o);
    const v = A.voice(1, null, 0, 0.3); if (!v) return;
    A.noise(v, v.t, { type: 'bandpass', f: 900, to: 450, q: 0.8, dur: 0.35, att: 0.08, buf: 'pink', g: 0.4 }); A.done(v);
  },
  door: (A, o) => {
    const d = o.def || {}, open = !!(d.door?.open ?? d.trapdoor?.open ?? d.gate?.open), kind = d.trapdoor ? 'trap' : d.gate ? 'gate' : 'door';
    const p = kind === 'trap' ? 1.3 : kind === 'gate' ? 1.15 : 1, v = A.voice(2, o.pos, 24, 0.5); if (!v) return;
    if (open) { creak(A, v, v.t, 95 * p * (0.9 + R() * 0.2), 0.38 / p, 0.07); latch(A, v, v.t, 0.25, 2200 * p); }
    else { thud(A, v, v.t, 120 * p, 0.45); latch(A, v, v.t + 0.02, 0.35, 2600 * p); }
    A.done(v);
  },
  bowdraw: (A) => { const v = A.voice(1, null, 0, 0.28); if (!v) return; A.noise(v, v.t, { type: 'bandpass', f: 700, to: 1500, q: 6, dur: 0.8, att: 0.5, g: 0.25 }); creak(A, v, v.t, 70, 0.7, 0.04); A.done(v); },
  bow: (A, o) => {
    const v = A.voice(2, o.pos, 24, 0.45); if (!v) return;
    A.osc(v, v.t, { f: 210, to: 175, dur: 0.22, w: TRI, g: 0.35, env: 'perc' });
    A.noise(v, v.t, { type: 'bandpass', f: 2600, to: 700, q: 1.2, dur: 0.22, att: 0.01, g: 0.3 }); A.done(v);
  },
  arrowhit: (A, o) => {
    const v = A.voice(1, o.pos, 24, 0.45); if (!v) return;
    A.noise(v, v.t, { type: 'bandpass', f: 650, q: 2, dur: 0.06, g: 0.55 }); A.osc(v, v.t, { f: 260, to: 150, dur: 0.08, w: TRI, g: 0.3 }); A.done(v);
  },
  explode: (A, o) => {
    const d = o.dist ?? 6, r = o.size ?? 3, v = A.voice(2, o.pos, 160, 0.9 + r * 0.03, 'sfx', { air: true, delay: d / 220, loud: true }); if (!v) return;
    const t = v.t;
    A.osc(v, t, { f: 72, to: 26, dur: 1.3, w: SIN, g: 0.8, env: 'perc' });
    A.noise(v, t, { type: 'lowpass', f: 1100, to: 110, q: 0.7, dur: 2.4, buf: 'brown', g: 0.9 });
    A.noise(v, t, { type: 'lowpass', f: 5000, to: 900, q: 0.7, dur: 0.3, g: 0.55 });
    A.noise(v, t + 0.3, { type: 'bandpass', f: 1500, q: 1, dur: 1, grains: 8, gap: 0.1, g: 0.2 });
    A.done(v);
  },
  // the ghast's charge: a rough, rising shriek over a swelling fire-breath, then the fireball's whoomph
  ghast_charge: (A, o) => { const v = A.voice(2, o.pos, 60, 0.4); if (!v) return; const t = v.t;
    A.osc(v, t, { f: 380, mid: [900, 0.7], to: 1250, dur: 0.9, w: SAW, form: [[1100, 5], [2600, 3]], am: [31, 0.5], att: 0.15, g: 0.3 });
    A.noise(v, t, { type: 'bandpass', f: 1400, q: 0.8, dur: 0.95, att: 0.5, buf: 'pink', g: 0.22 });
    A.osc(v, t + 0.85, { f: 110, to: 45, dur: 0.4, w: SIN, g: 0.35 }); A.done(v); },
  fuse: (A, o) => { const v = A.voice(1, o.pos, 24, 0.35); if (!v) return; A.noise(v, v.t, { type: 'highpass', f: 3500, q: 0.6, dur: 1.1, att: 0.05, am: [22, 0.4], g: 0.35 }); A.done(v); },
  portal: (A, o) => {
    const v = A.voice(1, o.pos, 32, 0.32); if (!v) return;
    A.osc(v, v.t, { f: 55, to: 110, dur: 2.5, w: SAW, form: [[400, 1]], att: 0.8, g: 0.3 });
    A.noise(v, v.t, { type: 'bandpass', f: 400, to: 1800, q: 2, dur: 2.5, att: 1, buf: 'pink', g: 0.25 }); A.done(v);
  },
  travel: (A) => {
    const v = A.voice(2, null, 0, 0.42); if (!v) return;
    A.osc(v, v.t, { f: 110, to: 880, dur: 1.8, w: SIN, att: 0.6, g: 0.3 });
    A.noise(v, v.t, { type: 'bandpass', f: 300, to: 3000, q: 1.5, dur: 1.8, att: 0.8, buf: 'pink', g: 0.35 });
    A.ring(v, v.t + 1.2, { f: 1320, ratios: [1, 1.5, 2], dur: 1.2, g: 0.05 }); A.done(v);
  },
  ignite: (A, o) => {
    const v = A.voice(2, o.pos, 24, 0.45); if (!v) return;
    A.noise(v, v.t, { type: 'highpass', f: 3500, q: 1, dur: 0.05, g: 0.5 });
    A.noise(v, v.t + 0.05, { type: 'lowpass', f: 300, to: 1500, q: 0.8, dur: 0.5, att: 0.05, buf: 'pink', g: 0.4 }); A.done(v);
  },
  enchant: (A) => {
    const v = A.voice(2, null, 0, 0.22); if (!v) return;
    const base = 880 * (0.97 + R() * 0.06);
    for (let k = 0; k < 4; k++) A.osc(v, v.t + k * 0.08, { f: semi(base, PENTA[k * 2 + ((R() * 2) | 0)]), dur: 1.3 - k * 0.15, w: SIN, vib: [5 + k, 4], att: 0.05, g: 0.12 });
    A.noise(v, v.t, { type: 'highpass', f: 6000, q: 0.6, dur: 1.2, att: 0.4, g: 0.06 }); A.done(v);
  },
  chapter: (A) => {
    const v = A.voice(2, null, 0, 0.4, 'music'); if (!v) return;
    [0, 7, 12, 16].forEach((s, i) => A.osc(v, v.t + i * 0.22, { f: semi(261.6, s), dur: 2.4, w: TRI, g: 0.12, env: 'perc' }));
    A.done(v);
  },
  lore: (A) => {       // an old phrase, three bell notes over a low drone
    const v = A.voice(2, null, 0, 0.4, 'music'); if (!v) return;
    A.osc(v, v.t, { f: 73.4, dur: 5, w: SAW, form: [[300, 1]], att: 1.5, g: 0.14 });
    [[587.3, 0], [440, 0.7], [698.5, 1.4]].forEach(([f, at]) => A.ring(v, v.t + at, { f, ratios: [1, 2, 3.01], dur: 2.6, g: 0.07 }));
    A.done(v);
  },
  chest: (A, o) => {
    const barrel = /barrel/.test(o.def?.name || ''), v = A.voice(2, o.pos, 24, 0.45); if (!v) return;
    if (barrel) { A.osc(v, v.t, { f: 150, to: 110, dur: 0.14, w: TRI, g: 0.35 }); A.noise(v, v.t, { type: 'lowpass', f: 600, q: 1, dur: 0.12, buf: 'pink', g: 0.4 }); }
    else { creak(A, v, v.t, 105 * (0.9 + R() * 0.2), 0.45, 0.06); latch(A, v, v.t, 0.3, 2100); }
    if (o.fresh) A.ring(v, v.t + 0.25, { f: 1568, ratios: [1, 1.5, 2], dur: 0.9, g: 0.04 });
    A.done(v);
  },
  chestclose: (A, o) => { const v = A.voice(2, o.pos, 24, 0.42); if (!v) return; thud(A, v, v.t, /barrel/.test(o.def?.name || '') ? 140 : 105, 0.45); A.done(v); },
  kiln: (A, o) => SFX.grind(A, o),
  grind: (A, o) => {
    const v = A.voice(2, o.pos, 20, 0.4); if (!v) return;
    A.noise(v, v.t, { type: 'bandpass', f: 1800, q: 1.5, dur: 0.9, att: 0.1, am: [14, 0.6], g: 0.4 });
    A.osc(v, v.t, { f: 62, dur: 0.9, w: SAW, form: [[300, 1]], att: 0.1, g: 0.1 }); A.done(v);
  },
  anvil: (A, o) => {
    const v = A.voice(2, o.pos, 32, 0.5); if (!v) return;
    A.ring(v, v.t, { f: 440 * (0.97 + R() * 0.06), ratios: [1, 2.76, 5.4, 8.93], dur: 1.1, g: 0.22 });
    A.noise(v, v.t, { type: 'bandpass', f: 2500, q: 2, dur: 0.04, g: 0.5 }); A.osc(v, v.t, { f: 160, to: 90, dur: 0.12, w: SIN, g: 0.35 }); A.done(v);
  },
  shoot: (A, o) => {
    const v = A.voice(2, o.pos, 32, 0.4); if (!v) return;
    A.noise(v, v.t, { type: 'bandpass', f: 500, to: 1900, q: 1.2, dur: 0.4, att: 0.05, buf: 'pink', g: 0.4 });
    A.osc(v, v.t, { f: 190, to: 80, dur: 0.35, w: SAW, form: [[500, 1]], g: 0.18 });
    A.noise(v, v.t + 0.05, { type: 'highpass', f: 3200, q: 0.7, dur: 0.35, grains: 4, gap: 0.07, g: 0.16 }); A.done(v);
  },
  boss: (A, o) => {      // an ominous horn from far away
    const v = A.voice(2, o.pos, 200, 0.45); if (!v) return;
    A.osc(v, v.t, { f: 55, mid: [58, 0.5], to: 52, dur: 3.2, w: SAW, form: [[300, 2], [700, 3]], att: 0.7, g: 0.34 });
    A.osc(v, v.t + 0.1, { f: 82.4, mid: [87, 0.5], to: 78, dur: 3, w: SAW, form: [[420, 3]], att: 0.8, g: 0.2 });
    A.noise(v, v.t, { type: 'lowpass', f: 200, q: 0.7, dur: 3, att: 1, buf: 'brown', g: 0.3 }); A.done(v);
  },
  raidhorn: (A) => {
    const v = A.voice(2, null, 0, 0.45); if (!v) return;
    A.osc(v, v.t, { f: 146.8, dur: 1.6, w: SAW, form: [[500, 3], [1200, 4]], vib: [4, 2], att: 0.25, g: 0.3 });
    A.osc(v, v.t + 1.7, { f: 110, mid: [116, 0.3], to: 104, dur: 2.6, w: SAW, form: [[480, 3], [1100, 4]], vib: [4, 2], att: 0.3, g: 0.3 }); A.done(v);
  },
  victory: (A) => { const v = A.voice(2, null, 0, 0.4, 'music'); if (!v) return; [0, 4, 7, 12].forEach((s, i) => bellRing(A, v, v.t + i * 0.5, semi(196, s), 2.5, 0.05)); A.done(v); },
  teleport: (A, o) => {
    const v = A.voice(2, o.pos, 32, 0.38); if (!v) return;
    A.osc(v, v.t, { f: 900, to: 300, dur: 0.35, w: SIN, vib: [30, 60], g: 0.25 }); A.osc(v, v.t, { f: 300, to: 900, dur: 0.35, w: SIN, g: 0.18 }); A.done(v);
  },
  glass: (A, o) => materialSound(A, 'glass', 'break', { pos: o.pos }),
  death: (A) => {
    const v = A.voice(2, null, 0, 0.5); if (!v) return;
    thud(A, v, v.t, 90, 0.6); A.osc(v, v.t + 0.2, { f: 220, to: 110, dur: 1.6, w: TRI, g: 0.12 });
    A.ring(v, v.t + 0.4, { f: 146.8, ratios: [1, 2, 3.01], dur: 3, g: 0.06 }); A.done(v);
  },
  craft: (A) => {
    const v = A.voice(2, null, 0, 0.26); if (!v) return;
    A.noise(v, v.t, { type: 'bandpass', f: 1800, q: 2, dur: 0.04, g: 0.4 }); A.osc(v, v.t, { f: 420, to: 300, dur: 0.05, w: TRI, g: 0.22 });
    A.noise(v, v.t + 0.07, { type: 'highpass', f: 2500, q: 0.7, dur: 0.12, grains: 2, gap: 0.05, buf: 'pink', g: 0.18 }); A.done(v);
  },
  smelt: (A) => { const v = A.voice(1, null, 0, 0.3); if (!v) return; A.ring(v, v.t, { f: 1800, ratios: [1, 2.4], dur: 0.35, g: 0.12 }); A.done(v); },
  coins: (A, o) => {
    const v = A.voice(2, o.pos, 16, 0.4); if (!v) return;
    for (let k = 0; k < 2; k++) A.ring(v, v.t + k * 0.07 + R() * 0.03, { f: 2600 * (0.95 + R() * 0.1), ratios: [1, 1.34, 2.1], dur: 0.35, g: 0.08 });
    A.done(v);
  },
  equip: (A, o) => {
    const m = o.material || 'cloth', v = A.voice(2, null, 0, 0.28); if (!v) return;
    if (m === 'iron') { A.noise(v, v.t, { type: 'bandpass', f: 3000, q: 3, dur: 0.18, grains: 4, gap: 0.04, g: 0.4 }); A.ring(v, v.t, { f: 1200, ratios: [1, 2.7], dur: 0.25, g: 0.08 }); }
    else if (m === 'skycrystal') { A.ring(v, v.t, { f: semi(1046.5, PENTA[(R() * 5) | 0]), ratios: [1, 2, 3.01], dur: 0.8, g: 0.09 }); A.noise(v, v.t, { type: 'bandpass', f: 3500, q: 3, dur: 0.1, grains: 2, gap: 0.04, g: 0.25 }); }
    else if (m === 'embersteel') { A.ring(v, v.t, { f: 300, ratios: [1, 2.71, 4.32], dur: 0.5, g: 0.14 }); A.noise(v, v.t + 0.04, { type: 'highpass', f: 3000, q: 0.7, dur: 0.3, grains: 4, gap: 0.06, g: 0.15 }); }
    else if (m === 'gold') { A.ring(v, v.t, { f: 1500, ratios: [1, 2.3, 3.6], dur: 0.4, g: 0.09 }); A.noise(v, v.t, { type: 'bandpass', f: 3200, q: 3, dur: 0.12, grains: 3, gap: 0.04, g: 0.25 }); }
    else A.noise(v, v.t, { type: 'lowpass', f: 1300, q: 0.7, dur: 0.22, grains: 3, gap: 0.06, buf: 'pink', g: 0.4 });
    A.done(v);
  },
  bell: (A, o) => { const v = A.voice(2, o.pos, 96, 0.6, 'sfx', { big: 0.65 }); if (!v) return; bellRing(A, v, v.t, 233 * (o.pitch || 1), 5.5, 0.16); A.noise(v, v.t, { type: 'bandpass', f: 1500, q: 2, dur: 0.03, g: 0.25 }); A.done(v); },
  beacon_on: (A, o) => {
    const v = A.voice(2, o.pos, 48, 0.4); if (!v) return;
    A.osc(v, v.t, { f: 220, to: 440, dur: 1.6, w: SIN, att: 0.5, g: 0.25 }); A.osc(v, v.t, { f: 330, to: 660, dur: 1.6, w: TRI, att: 0.6, g: 0.1 });
    A.ring(v, v.t + 1.2, { f: 1760, ratios: [1, 1.5, 2], dur: 1.4, g: 0.05 }); A.done(v);
  },
  beacon_off: (A, o) => { const v = A.voice(2, o.pos, 48, 0.4); if (!v) return; A.osc(v, v.t, { f: 440, to: 165, dur: 1.4, w: SIN, g: 0.22 }); A.done(v); },
  gate: (A, o) => {      // a realm gate wakes: a long swell under a ring
    const v = A.voice(2, o.pos, 64, 0.45); if (!v) return;
    A.osc(v, v.t, { f: 41.2, to: 55, dur: 3.5, w: SAW, form: [[260, 1]], att: 1.2, g: 0.3 });
    A.noise(v, v.t, { type: 'bandpass', f: 200, to: 1400, q: 1.5, dur: 3.5, att: 2, buf: 'pink', g: 0.25 });
    A.ring(v, v.t + 2.4, { f: 659, ratios: [1, 1.5, 2.01], dur: 2.5, g: 0.06 }); A.done(v);
  },
  boss_down: (A) => { const v = A.voice(2, null, 0, 0.5, 'music'); if (!v) return; A.osc(v, v.t, { f: 55, to: 41, dur: 1.2, w: SIN, g: 0.5 }); [0, 7, 12, 16, 19].forEach((s, i) => A.ring(v, v.t + 0.3 + i * 0.3, { f: semi(196, s), ratios: [1, 2, 3.01], dur: 3.5, g: 0.06 })); A.done(v); },
};

// ---------------------------------------------------------------- note blocks
// instrument name -> synth; pitch is 0..24 semitones like the classic note block (F#3 .. F#5)
export const NOTE_INSTRUMENTS = ['harp', 'bass', 'bell', 'flute', 'chime', 'guitar', 'xylophone', 'pling', 'basedrum', 'snare', 'hat', 'banjo', 'didgeridoo', 'bit', 'iron_xylophone', 'cow_bell'];
export function playNote(A, inst, pitch = 12, pos) {
  const f = 185 * Math.pow(2, (pitch - 0) / 12), v = A.voice(2, pos, 48, 0.45); if (!v) return;
  const t = v.t;
  switch (inst) {
    case 'bass': A.osc(v, t, { f: f / 4, dur: 0.6, w: TRI, g: 0.4, env: 'perc' }); A.osc(v, t, { f: f / 2, dur: 0.3, w: SIN, g: 0.15, env: 'perc' }); break;
    case 'bell': A.ring(v, t, { f: f * 2, ratios: [1, 2, 2.76, 5.4], dur: 2, g: 0.14 }); break;
    case 'flute': A.osc(v, t, { f, dur: 0.7, w: SIN, vib: [5, 4], att: 0.06, g: 0.3 }); A.noise(v, t, { type: 'bandpass', f: f * 2, q: 4, dur: 0.6, att: 0.06, g: 0.06 }); break;
    case 'chime': A.ring(v, t, { f: f * 4, ratios: [1, 2.01, 3.02], dur: 1.6, g: 0.12 }); break;
    case 'guitar': A.osc(v, t, { f: f / 2, dur: 0.9, w: SAW, form: [[f * 2, 1]], g: 0.3, env: 'perc' }); break;
    case 'xylophone': A.osc(v, t, { f: f * 2, dur: 0.3, w: SIN, g: 0.35, env: 'perc' }); A.osc(v, t, { f: f * 6, dur: 0.08, w: SIN, g: 0.1, env: 'perc' }); break;
    case 'iron_xylophone': A.ring(v, t, { f, ratios: [1, 2.76, 5.4], dur: 0.6, g: 0.16 }); break;
    case 'cow_bell': A.ring(v, t, { f: f * 2, ratios: [1, 1.48], dur: 0.35, g: 0.18 }); break;
    case 'pling': A.osc(v, t, { f, dur: 1, w: TRI, g: 0.3, env: 'perc' }); A.osc(v, t, { f: f * 2, dur: 0.6, w: SIN, g: 0.12, env: 'perc' }); break;
    case 'basedrum': A.osc(v, t, { f: 120, to: 45, dur: 0.25, w: SIN, g: 0.6, env: 'perc' }); break;
    case 'snare': A.noise(v, t, { type: 'bandpass', f: 1800, q: 0.8, dur: 0.15, g: 0.5 }); A.osc(v, t, { f: 190, to: 140, dur: 0.08, w: TRI, g: 0.25 }); break;
    case 'hat': A.noise(v, t, { type: 'highpass', f: 7000, q: 0.7, dur: 0.05, g: 0.4 }); break;
    case 'banjo': A.osc(v, t, { f, dur: 0.45, w: SQ, form: [[f * 3, 1]], g: 0.25, env: 'perc' }); break;
    case 'didgeridoo': A.osc(v, t, { f: f / 4, dur: 1, w: SAW, form: [[400, 4], [1100, 5]], am: [6, 0.4], att: 0.05, g: 0.3 }); break;
    case 'bit': A.osc(v, t, { f, dur: 0.3, w: SQ, g: 0.12, env: 'perc' }); break;
    default: A.osc(v, t, { f, dur: 1.2, w: TRI, g: 0.32, env: 'perc' }); A.osc(v, t, { f: f * 2, dur: 0.5, w: SIN, g: 0.08, env: 'perc' });
  }
  A.done(v);
}

// ---------------------------------------------------------------- recorded samples first
// name -> (o) => { l: layers [sample, rate, gain, at], v: volume, bus, maxD, loud, air }; the synth recipes above
// are the fallback until the samples have loaded (or for sounds that have no fitting recording)
const L = (l, v, x = {}) => ({ l, v, ...x });
// slot thumps: heavier things sound lower (metal, stone), light things higher (paper, cloth, plants)
export const UI_FAMILY_RATE = { ores: 0.78, ingots: 0.8, gems: 1.15, coins: 1.2, keys: 1.25, books: 0.92, papers: 1.25, flowers: 1.2, seeds: 1.18, fibres: 1.15, food: 1, flasks: 1.2, arrows: 1.1, scraps: 0.9, block: 0.85, tool: 0.9 };
let popAt = -1e9, popRun = 0;
export function popRate(now = performance.now(), r = Math.random(), r2 = Math.random()) {
  popRun = now - popAt < 450 ? Math.min(8, popRun + 1) : 0; popAt = now;
  // classic-style randomness: a triangular spread round the middle, so no two pops sound quite alike (about 1.0 .. 2.4)
  return 1.7 * (1 + 0.4 * (r - r2)) * Math.pow(2, popRun / 18);
}
export const SAMPLED = {
  // the item pickup pop (Leif 2026-12-04: "a satisfying item pickup sound like in minecraft the classic *pop*"): the
  // recorded plop pitched well up (a short bright pop), louder than UI ticks; a quick run of pickups climbs in pitch
  item_pop: () => L([['pickup', popRate(), 1]], 0.29 + 0.1 * Math.random(), { bus: 'ui' }),
  click: () => L([['ui_tick', 1, 1]], 0.12, { bus: 'ui' }),
  pop: () => L([['pickup', 1.1 * (1 + (Math.random() - Math.random()) * 0.35), 1]], 0.14, { bus: 'ui' }),   // classic: pickup pitch wanders
  xp: (o) => L([['orb', 1.15 * (0.55 + Math.random() * 0.7), 1]], 0.08 + Math.min(0.05, (o.size ?? 1) / 200), { bus: 'ui' }),   // classic: a bright chime, pitch 0.55-1.25
  level: () => L([['ui_confirm', 1, 1]], 0.16, { bus: 'ui' }),
  chapter: () => L([['ui_confirm', 0.85, 1]], 0.16, { bus: 'ui' }),
  whisper: () => L([['mob_ghost', 0.8 + Math.random() * 0.15, 1]], 0.07, { bus: 'amb', lp: 2200 }),   // a soul's whisper (parity/souls.js): breathy, soft, through the room
  hurt: (o) => L([['hit_heavy', 0.92, 1], ['hit_heavy', 0.55, 0.6, 0.004], ['hit', 1.1, 0.35]], 0.24 + Math.min(0.2, (o.size ?? 3) / 30)),   // a punchy thud, a low body, a crack
  hit: () => L([['hit', 1, 1], ['hit_heavy', 0.6, 0.55, 0.003]], 0.32),
  crit: () => L([['hit_heavy', 1.08, 1], ['hit_heavy', 0.55, 0.7, 0.004], ['hit', 1.25, 0.5, 0.012]], 0.38),   // an extra impact, no glassy ping
  splash: (o) => L([['water_splash', 1, 1]], 0.2 + 0.05 * (o.size ?? 1)),
  dive: (o) => { const s = Math.min(3.5, Math.max(1, o.size ?? 2)); return L([['water_splash', 0.72 - 0.06 * s, 1], ['water_splash', 0.5, 0.6, 0.03], ['hit_heavy', 0.45, 0.5 * s / 2, 0.01]], Math.min(0.6, 0.26 + 0.09 * s), { maxD: 40, loud: s > 2.5, lp: 3500 }); },   // the recorded splash slowed and doubled, a low thump under
  surface: () => L([['water_splash', 1.35, 0.7], ['water_stroke', 1.1, 1, 0.06], ['water_splash', 1.9, 0.35, 0.3]], 0.2, { lp: 6000 }),   // the break, the water running off, a drip
  bubble: (o) => L([['water_splash', 2.5 + Math.random() * 0.7, 0.5]], o.vol ?? 0.15, { maxD: 8, lp: 3200 }),   // one tiny plip of the recorded splash by the ear
  swim: (o) => o.under ? L([['water_stroke', 0.8, 1], ['uw_bubble', 1.1, 0.5, 0.08]], 0.09, { lp: 1200 }) : L([['water_stroke', 1, 1]], 0.07),   // under water: the stroke muffled, a bubble off the hand (underwater.js)
  door: (o) => { const d = o.def || {}, open = !!(d.door?.open ?? d.trapdoor?.open ?? d.gate?.open), r = d.trapdoor ? 1.3 : d.gate ? 1.15 : 1;
    return L(open ? [['door_open', r, 1]] : [['door_close', r, 1]], 0.26); },
  arrowhit: () => L([['chop', 1, 1], ['hit_heavy', 0.6, 0.45, 0.003]], 0.3),   // a thunk with body
  // explosions are world sounds (room reverb + air absorption); a big nearby blast is the near crack with the far
  // rumble rolling out behind it, a distant one only the far rumble
  explode: (o) => (o.dist ?? 6) > 24 ? L([['explosion_far', 1, 1]], 0.75, { maxD: 160, loud: true, air: true })
    : L((o.size ?? 3) >= 3 ? [['explosion', 0.94, 1], ['explosion_far', 0.8, 0.55, 0.08], ['rumble', 0.85, 0.5, 0.05]] : [['explosion', 1.0, 1], ['rumble', 0.9, 0.35, 0.04]], 0.9, { maxD: 160, loud: true, air: true }),
  thunder: (o) => L([['explosion_far', 0.7, 1], ['rumble', 0.6, 0.6, 0.12]], (o.dist ?? 100) < 60 ? 0.75 : 0.42, { maxD: 400, loud: true, air: true, bus: 'amb', big: 0.9 }),   // rolls off the land (echoes.js)
  chest: (o) => /barrel/.test(o.def?.name || '') ? L([['box_open', 1, 1]], 0.24) : L([['creak', 1.15, 1], ['latch', 1, 0.7, 0.05]], 0.2),
  chestclose: (o) => L([['door_close', /barrel/.test(o.def?.name || '') ? 1.5 : 1.4, 1]], 0.2),
  anvil: () => L([['anvil', 1, 1]], 0.26),
  bell: (o) => L([['bell', o.pitch || 1, 1]], 0.38, { maxD: 96 }),
  coins: () => L([['coins', 1, 1]], 0.24),
  equip: (o) => { const m = o.material;
    return m === 'iron' ? L([['metal_gear', 1.1, 0.8], ['cloth', 1, 0.6]], 0.2) : m === 'embersteel' ? L([['metal_gear', 0.85, 1], ['cloth', 0.9, 0.5]], 0.22)
      : m === 'gold' ? L([['metal_gear', 1.25, 0.8], ['cloth', 1, 0.5]], 0.18) : m === 'skycrystal' ? L([['cloth', 1, 0.8], ['ui_glass', 1, 0.3]], 0.2) : L([['cloth', 1, 1]], 0.22); },
  craft: () => L([['book', 1, 1]], 0.18, { bus: 'ui' }),
  glass: () => L([['break_glass', 1, 1]], 0.3),
  smelt: () => L([['metal_gear', 1.3, 1]], 0.08, { bus: 'ui' }),
  bowdraw: () => L([['creak', 0.75, 1]], 0.12),
  ignite: () => L([['latch', 1.5, 0.8]], 0.18),
  kiln: () => L([['step_gravel', 0.55, 1], ['step_gravel', 0.6, 1, 0.15], ['step_gravel', 0.58, 1, 0.3]], 0.18, { bus: 'ui' }),
  grind: () => L([['step_gravel', 0.55, 1], ['step_gravel', 0.6, 1, 0.15], ['step_gravel', 0.58, 1, 0.3]], 0.18, { bus: 'ui' }),
  lore: () => L([['bell', 0.7, 1]], 0.2),
  victory: () => L([['bell', 1, 1], ['bell', 1.26, 1, 0.5], ['bell', 1.5, 1, 1]], 0.26),
  boss_down: () => L([['bell', 0.6, 1]], 0.32),
  death: () => L([['hit_heavy', 0.7, 1]], 0.32),
  gate: () => L([['bell', 0.5, 1]], 0.3),
  // eating and drinking by what it is (real recordings), the end of a meal a soft swallow
  // eating: full and close (the player's own mouth: the near bus, proximity bass, little room), a soft jaw thump
  // under every bite, the crunch a little lower and darker; gulps deeper
  eat: (o) => o.drink ? L([['drink_gulp', 0.86, 1], ['eat_swallow', 0.7, 0.4, 0.05]], 0.24, { lp: 5000 })
    : L([[{ crunchy: 'eat_crunch', soft: 'eat_soft', meat: 'eat_meat', soup: 'eat_slurp' }[o.food] || 'eat_crunch', 0.92, 1], ['hit', 0.5, 0.3]], 0.24, { lp: 5500 }),
  gulp: () => L([['drink_gulp', 0.86, 1], ['eat_swallow', 0.7, 0.4, 0.05]], 0.24, { lp: 5000 }),
  burp: () => L([['eat_swallow', 0.85, 1]], 0.18),
  fuse: () => L([['fx_fuse', 1, 1]], 0.46, { maxD: 28 }),   // Leif: the creeper's hiss must be clear and positional
  ghast_charge: () => L([['whoosh', 0.55, 0.9], ['wolf', 1.7, 0.5, 0.15], ['hit_heavy', 0.45, 0.8, 0.8]], 0.3),
  shoot: () => L([['whoosh', 0.8, 1], ['creak', 0.6, 0.35], ['hit_heavy', 0.5, 0.35]], 0.28),   // a bassy twang: the release, the bow wood, a low body
  boss: () => L([['fx_horn', 0.7, 1]], 0.3, { maxD: 200 }),
  raidhorn: () => L([['fx_horn', 1, 1]], 0.32),
  teleport: () => L([['fx_teleport', 1, 1]], 0.22),
  beacon_off: () => L([['fx_teleport', 0.6, 1]], 0.2),
  // names other packages play
  equip_leather: () => L([['cloth', 1, 1]], 0.22), equip_iron: () => L([['metal_gear', 1.1, 0.8], ['cloth', 1, 0.6]], 0.2),
  equip_gold: () => L([['metal_gear', 1.25, 0.8], ['cloth', 1, 0.5]], 0.18), equip_diamond: () => L([['cloth', 1, 0.8], ['ui_glass', 1, 0.3]], 0.2),
  equip_skycrystal: () => L([['cloth', 1, 0.8], ['ui_glass', 1, 0.3]], 0.2), equip_embersteel: () => L([['metal_gear', 0.85, 1], ['cloth', 0.9, 0.5]], 0.22),
  equip_chain: () => L([['metal_gear', 1.3, 0.6], ['latch', 1.2, 0.4]], 0.2), equip_turtle: () => L([['cloth', 0.85, 1]], 0.22),
  anvil_break: () => L([['break_metal', 0.8, 1], ['anvil', 0.7, 0.6]], 0.32),
  break: () => L([['break_wood', 0.9, 1]], 0.3),
  dig: () => L([['dig_stone', 1, 1]], 0.2),
  dig_grass: () => L([['dig_soft', 1.05, 1], ['step_grass', 1, 0.6]], 0.2),   // a worker cutting grass (realm/orders.js)
  door_bang: () => L([['door_close', 0.85, 1]], 0.3),
  fizz: () => L([['splash_small', 1.7, 0.5]], 0.08),
  page: () => L([['book', 1, 1]], 0.16, { bus: 'ui' }),
  // menus and slots (Leif: "sounds for clicks in the UI menus"): a dry wooden/stone tock with a small pitch wander,
  // toggles high for on and low for off, slot pick and place as soft thumps pitched by what the thing is made of
  ui_click: () => L([['ui_tick', 0.95 + Math.random() * 0.1, 1]], 0.13, { bus: 'ui' }),
  ui_toggle: (o) => L([['ui_tick', o.on ? 1.25 : 0.8, 1], ['ui_tick', o.on ? 1.5 : 0.7, 0.4, 0.035]], 0.13, { bus: 'ui' }),
  slot_pick: (o) => L([['ui_drop', (UI_FAMILY_RATE[o.family] ?? 1) * (1.05 + Math.random() * 0.06), 0.8]], 0.09, { bus: 'ui' }),
  slot_place: (o) => L([['ui_drop', (UI_FAMILY_RATE[o.family] ?? 1) * (0.88 + Math.random() * 0.06), 1]], 0.1, { bus: 'ui' }),
  ui_open: () => L([['ui_tick', 0.9, 1], ['ui_drop', 1.1, 0.5, 0.03]], 0.12, { bus: 'ui' }),
  ui_close: () => L([['ui_drop', 0.95, 0.7], ['ui_tick', 0.78, 0.6, 0.03]], 0.11, { bus: 'ui' }),
  piston_out: () => L([['place_metal', 0.8, 1], ['dig_wood', 0.7, 0.5]], 0.22),
  piston_in: () => L([['place_metal', 0.7, 1]], 0.18),
  shield: () => L([['hit_heavy', 0.85, 0.9], ['place_wood', 0.7, 0.6], ['dig_metal', 0.55, 0.5]], 0.36),   // heavy wood and metal
  unlock: () => L([['latch', 1.1, 1], ['coins', 1.3, 0.3]], 0.2),
  shriek: () => L([['owl', 1.8, 1], ['wolf', 1.4, 0.4]], 0.2, { maxD: 64 }),
  // machines and the world's own events
  funnel: () => L([['place_metal', 1.4, 0.6], ['ui_drop', 0.8, 0.4, 0.04]], 0.07),
  rail: () => L([['step_gravel', 0.5, 1], ['dig_metal', 0.6, 0.4, 0.12]], 0.14),
  whoosh: () => L([['whoosh', 1.2, 1]], 0.08),
  cheer: () => L([['town_crowd', 1.1, 1]], 0.12),
  catch: () => L([['splash_small', 1.2, 1], ['ui_drop', 1, 0.5]], 0.2),
  mill: () => L([['creak', 0.6, 1]], 0.2),
  hammer: () => L([['town_smithy', 1, 1]], 0.16),
  hush: () => L([['ui_tick', 0.6, 1]], 0.06),
  brush: () => L([['step_sand', 1.2, 1]], 0.14),
  pile: () => L([['cloth', 0.9, 0.8], ['place_wood', 1.1, 0.5]], 0.18),
  bundle_in: () => L([['cloth', 1.2, 1]], 0.14, { bus: 'ui' }), bundle_out: () => L([['cloth', 0.9, 1]], 0.14, { bus: 'ui' }),
  sort: () => L([['ui_drop', 0.9, 1], ['ui_drop', 1.1, 0.7, 0.06]], 0.12, { bus: 'ui' }),
};
// the crossbow: the physical model plays first (foleyplay.js); these recordings stand in while it renders
SAMPLED.crossbow_fire = () => L([['place_wood', 0.8, 1], ['dig_wood', 1.3, 0.6]], 0.3);
SAMPLED.crossbow_load = () => L([['dig_wood', 1.2, 0.8]], 0.18);

// The blast (Leif 2026-11-29: "make the creeper explosion louder; explosions and loud sounds need more reverb"): one
// creeper, TNT or fireball explosion as layers on one loud voice that sends fully into the far field (echoes.js), so it
// blooms into the place (open land: a long low rumble; valleys and mountains: the echoes off the faces; caves: the huge
// cavern tail). A sharp crack (near only: the air takes it from far blasts), a deep sub boom, the body, the debris
// rattling down, a ringing rumble rolling off; the recordings under it once they load. The rest of the world dips
// for a moment (A.slam). Heard to 256 blocks, later (343 m/s) and darker (air) the farther it is.
// o: { pos, size (blast radius: creeper 3, TNT 4, charged 6), dist }
export const BLAST = { maxD: 256, vol: 1.7, loud: 1.7 };   // vs 0.9 before: +5.5 dB, the limiter (-1 dBFS) holds the peak, the duck and the layers carry the rest
export function blast(A, o = {}) {
  const d = o.dist ?? (o.pos ? A.dist(o.pos) : 4), r = o.size ?? 3, sz = Math.min(2, Math.max(0.7, r / 3)), near = Math.max(0, 1 - d / 48);
  const v = A.voice(2, o.pos, BLAST.maxD, BLAST.vol * (0.85 + 0.15 * sz), 'sfx', { air: true, loud: BLAST.loud, big: 1, delay: Math.min(0.8, d / 343) }); if (!v) return null;
  const t = v.t, b = A.bank;
  if (b) b.layers(v, d > 40 ? [['explosion_far', 0.9, 1], ['rumble', 0.75, 0.7, 0.05]]
    : [['explosion', 0.94 / Math.sqrt(sz), 1], ['explosion_far', 0.78, 0.7, 0.06], ['rumble', 0.82, 0.65, 0.04]]);
  A.osc(v, t, { f: 62 / Math.sqrt(sz), to: 22, dur: 1.5 * sz, w: SIN, g: 0.75, att: 0.004, env: 'perc' });                       // the sub boom
  A.noise(v, t, { type: 'lowpass', f: 1400, to: 90, q: 0.7, dur: 2.2 * sz, buf: 'brown', g: 0.95, att: 0.003 });                    // the body
  if (near > 0) A.noise(v, t, { type: 'highpass', f: 2400, q: 0.7, dur: 0.07, g: 0.9 * near, att: 0.001 });                          // the crack
  if (d < 60) A.noise(v, t + 0.16, { type: 'bandpass', f: 2300, q: 1.1, dur: 1.4 * sz, grains: 16, gap: 0.085, g: 0.28 * Math.max(0.3, near) });   // debris
  A.noise(v, t + 0.12, { type: 'lowpass', f: 300, to: 55, q: 0.6, dur: 3.6 * sz, att: 0.35, buf: 'brown', g: 0.42 });               // the ringing roll
  A.done(v);
  A.slam?.(sz * Math.max(0, 1 - d / 90));
  // the ears ring a little after a blast right by you (Options: A.earRing; off by default, never a tinnitus whine)
  if (A.earRing && d < 7) { const e = A.voice(1, null, 0, 0.06, 'ui'); if (e) { A.osc(e, t + 0.15, { f: 2900 + R() * 400, dur: 2.2, w: SIN, g: 0.12 * (1 - d / 7), att: 0.08, env: 'perc' }); A.done(e); } }
  return v;
}
