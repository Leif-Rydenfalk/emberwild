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

export const SFX = {
  click: (A, o) => { const v = A.voice(2, o.pos, 16, 0.5); if (!v) return; A.noise(v, v.t, { type: 'bandpass', f: 2400, q: 3, dur: 0.02, g: 0.25 }); A.osc(v, v.t, { f: 1150, to: 900, dur: 0.025, w: TRI, g: 0.12 }); A.done(v); },
  pop: (A, o) => { const v = A.voice(2, o.pos, 16, 0.5); if (!v) return; const f = 380 + R() * 240; A.osc(v, v.t, { f, to: f * 1.9, dur: 0.08, w: SIN, g: 0.3, env: 'perc' }); A.noise(v, v.t, { type: 'bandpass', f: 1800, q: 1.5, dur: 0.03, g: 0.12 }); A.done(v); },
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
    const n = o.size ?? 1, notes = n >= 10 ? 3 : n >= 3 ? 2 : 1, v = A.voice(2, null, 0, 0.32 + Math.min(0.25, n / 60)); if (!v) return;
    const base = 1318 * (0.95 + R() * 0.1), deg = (R() * 4) | 0;
    for (let k = 0; k < notes; k++) A.osc(v, v.t + k * 0.06, { f: semi(base, PENTA[deg + k * 2]), dur: 0.35 + k * 0.1, w: SIN, g: 0.2 / (1 + k * 0.3), env: 'perc' });
    if (n >= 10) A.noise(v, v.t, { type: 'highpass', f: 6500, q: 0.7, dur: 0.4, att: 0.1, g: 0.05 });
    A.done(v);
  },
  level: (A, o) => {
    const big = (o.size ?? 1) % 5 === 0, v = A.voice(2, null, 0, 0.42); if (!v) return;
    const root = 523.25, seq = big ? [0, 4, 7, 12, 16] : [0, 7, 12];
    seq.forEach((s, i) => A.osc(v, v.t + i * 0.09, { f: semi(root, s), dur: 1.1, w: TRI, g: 0.16, env: 'perc' }));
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
    const d = o.dist ?? 6, r = o.size ?? 3, v = A.voice(2, o.pos, 160, 0.9 + r * 0.05, 'sfx', { air: true, delay: d / 220 }); if (!v) return;
    const t = v.t;
    A.osc(v, t, { f: 72, to: 26, dur: 1.3, w: SIN, g: 0.8, env: 'perc' });
    A.noise(v, t, { type: 'lowpass', f: 1100, to: 110, q: 0.7, dur: 2.4, buf: 'brown', g: 0.9 });
    A.noise(v, t, { type: 'lowpass', f: 5000, to: 900, q: 0.7, dur: 0.3, g: 0.55 });
    A.noise(v, t + 0.3, { type: 'bandpass', f: 1500, q: 1, dur: 1, grains: 8, gap: 0.1, g: 0.2 });
    A.done(v);
  },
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
    const v = A.voice(2, null, 0, 0.32); if (!v) return;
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
    const v = A.voice(2, null, 0, 0.42); if (!v) return;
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
    const m = o.material || 'cloth', v = A.voice(2, null, 0, 0.42); if (!v) return;
    if (m === 'iron') { A.noise(v, v.t, { type: 'bandpass', f: 3000, q: 3, dur: 0.18, grains: 4, gap: 0.04, g: 0.4 }); A.ring(v, v.t, { f: 1200, ratios: [1, 2.7], dur: 0.25, g: 0.08 }); }
    else if (m === 'skycrystal') { A.ring(v, v.t, { f: semi(1046.5, PENTA[(R() * 5) | 0]), ratios: [1, 2, 3.01], dur: 0.8, g: 0.09 }); A.noise(v, v.t, { type: 'bandpass', f: 3500, q: 3, dur: 0.1, grains: 2, gap: 0.04, g: 0.25 }); }
    else if (m === 'embersteel') { A.ring(v, v.t, { f: 300, ratios: [1, 2.71, 4.32], dur: 0.5, g: 0.14 }); A.noise(v, v.t + 0.04, { type: 'highpass', f: 3000, q: 0.7, dur: 0.3, grains: 4, gap: 0.06, g: 0.15 }); }
    else if (m === 'gold') { A.ring(v, v.t, { f: 1500, ratios: [1, 2.3, 3.6], dur: 0.4, g: 0.09 }); A.noise(v, v.t, { type: 'bandpass', f: 3200, q: 3, dur: 0.12, grains: 3, gap: 0.04, g: 0.25 }); }
    else A.noise(v, v.t, { type: 'lowpass', f: 1300, q: 0.7, dur: 0.22, grains: 3, gap: 0.06, buf: 'pink', g: 0.4 });
    A.done(v);
  },
  bell: (A, o) => { const v = A.voice(2, o.pos, 96, 0.6); if (!v) return; bellRing(A, v, v.t, 233 * (o.pitch || 1), 5.5, 0.16); A.noise(v, v.t, { type: 'bandpass', f: 1500, q: 2, dur: 0.03, g: 0.25 }); A.done(v); },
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
