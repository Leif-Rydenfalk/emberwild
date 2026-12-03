// Ghost voices (Leif 2026-11-30: "Ghosts should look horrifying and with a lot more creepy sounds"; README "Horror
// monsters" 3). Same family and toolkit as the moments and the arcana (src/audio/moments.js: made from nothing, in D,
// soft curved attacks, a dark hall tail tape-warped and crushed); the whisper and the breath are the arcana's own.
//   moan     a low hollow "oo" that sinks a semitone, then a tritone, a breathy shadow under it
//   wail     a thin voice that rises a minor sixth and falls an octave past where it began: the warning before the touch
//   whisper  the arcana whisper, close and behind you
//   breath   the arcana breathing
//   sigh     a long falling exhale with a fading "ah": what is left when it dissolves
//   shriek   two voices a minor second apart, a fast rise and a falling scream (when it is hurt)
//   toll / dread / rift   the evil castles: a far bell, a swell that will not resolve, the rift trap's plunge
// renderGhost(name, k) -> { n, L, R } peak 1 at SR; ghostBuffer(ctx, name, k) an AudioBuffer (the synth worker renders
// it in the browser: job kind 'ghost'); playGhost(game, name, pos, vol) plays one, positioned, through the amb bus.
import { SR, Track, tone, noise, choir, drone, rumble, bell, finish, seal, D2, D3, D4 } from './moments.js';
import { ARCANA } from './arcana.js';
import { pooled } from './render.js';
export { SR };

const semi = (f, s) => f * Math.pow(2, s / 12);
function rng(seed) { let a = (seed >>> 0) || 1; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const pick = (r, a) => a[(r() * a.length) | 0];
const HALL = (t60 = 4.5, mix = 0.8, lp = 1600) => ({ hall: { size: 1.6, t60, mix, damp: 1400, lp: 2400, pre: 0.04 }, room: { size: 0.45, t60: 0.8, mix: 0.1, damp: 2000 }, warp: { depth: 2.6, rate: 0.35, flutter: 0.25, frate: 5.3 }, crush: { bits: 9, hold: 2, mix: 0.25 }, lp });

export const GHOST = {
  moan: { sec: 4.2, fx: HALL(4.8, 0.82, 1300), draw: (T, r) => {
    const f = semi(D3, pick(r, [-2, 0, 3]));
    choir(T, { t: 0.1, dur: 3.6, f, notes: [0], to: [-pick(r, [1, 6])], toAt: 1.2, toDur: 2.2, g: 0.2, att: 0.9, sh: 2, rel: 1.2, vowel: pick(r, ['u', 'o']), voices: 2, det: 18, breath: 0.45, vib: [4.5, 18], seed: (r() * 1e6) | 0 });
    choir(T, { t: 0.4, dur: 3.2, f: f / 2, notes: [0], to: [-1], toAt: 1.4, toDur: 1.8, g: 0.07, att: 1.2, sh: 2, rel: 1.2, vowel: 'u', voices: 1, det: 10, breath: 0.6, seed: (r() * 1e6) | 0 });
    noise(T, { t: 0.1, dur: 3.4, color: 'pink', type: 'bp', f: 420, f1: 300, q: 1.4, g: 0.05, att: 1.0, sh: 2, hold: 0.8, dec: 1.2, seed: (r() * 1e6) | 0 });
  } },
  wail: { sec: 3.4, fx: HALL(5.5, 0.9, 1800), draw: (T, r) => {
    const f = semi(D4, pick(r, [0, 2, 3]));
    choir(T, { t: 0.05, dur: 1.4, f, notes: [0], to: [8], toAt: 0.1, toDur: 1.2, g: 0.15, att: 0.6, sh: 1.6, rel: 0.3, vowel: 'e', voices: 2, det: 28, breath: 0.4, vib: [6, 40], seed: (r() * 1e6) | 0 });
    choir(T, { t: 1.3, dur: 1.8, f: semi(f, 8), notes: [0], to: [-20], toAt: 0.1, toDur: 1.6, g: 0.15, att: 0.08, sh: 1.4, rel: 0.9, vowel: 'a', voices: 2, det: 30, breath: 0.4, vib: [7, 55], seed: (r() * 1e6) | 0 });
    noise(T, { t: 0.05, dur: 3, color: 'pink', type: 'bp', f: 1300, f1: 600, q: 1.6, g: 0.05, att: 0.6, dec: 1.2, seed: (r() * 1e6) | 0 });
  } },
  whisper: { sec: ARCANA.glow.sec, fx: ARCANA.glow.fx, draw: ARCANA.glow.draw },
  breath: { sec: ARCANA.breath.sec, fx: ARCANA.breath.fx, draw: ARCANA.breath.draw },
  sigh: { sec: 3.6, fx: HALL(5, 0.85, 1500), draw: (T, r) => {
    noise(T, { t: 0.05, dur: 2.8, color: 'pink', type: 'bp', f: 900, f1: 300, q: 1.2, g: 0.24, att: 0.3, sh: 1.5, hold: 0.5, dec: 1.6, seed: (r() * 1e6) | 0 });
    choir(T, { t: 0.15, dur: 2.8, f: semi(D3, 7), notes: [0], to: [-12], toAt: 0.2, toDur: 2.4, g: 0.09, att: 0.4, sh: 1.8, rel: 1.4, vowel: 'a', voices: 2, det: 16, breath: 0.6, seed: (r() * 1e6) | 0 });
    tone(T, { t: 0, dur: 3.2, f: semi(D2, 1), w: 'sin', g: 0.06, att: 1.0, sh: 2, hold: 0.6, dec: 1.2 });
  } },
  // ---- dread in evil castles (README "Horror monsters" 6): a far toll, a swell, and the trap's own
  toll: { sec: 6, fx: HALL(6.5, 0.85, 1400), draw: (T, r) => {
    const f = semi(D2, pick(r, [12, 11, 6])), n = 1 + (r() < 0.5 ? 1 : 0) + (r() < 0.25 ? 1 : 0);
    for (let k = 0; k < n; k++) bell(T, 0.05 + k * (2 + r() * 0.5), { f, g: 0.26 * (1 - k * 0.15), dur: 5, strike: 0.3, pan: r() * 0.6 - 0.3 });
    tone(T, { t: 0.05, dur: 5, f: semi(f, -11), w: 'sin', g: 0.05, att: 0.4, sh: 2, hold: 1, dec: 2.5 });
  } },
  dread: { sec: 6, fx: HALL(6, 0.8, 1000), draw: (T, r) => {
    drone(T, { t: 0, dur: 5.6, f: D2, g: 0.24, att: 2.2, sh: 2.4, hold: 1.6, dec: 1.4, from: 1, to: 6, resolveAt: 3, resolve: 1.4, growl: [3.5, 0.5], lp: 320 });
    choir(T, { t: 0.8, dur: 4.6, f: D3, notes: [-1, 0, 6], g: 0.13, att: 2.2, sh: 2.4, rel: 1.5, vowel: 'u', voices: 3, det: 16, breath: 0.3, seed: (r() * 1e6) | 0 });
    rumble(T, { t: 0.4, dur: 5, g: 0.12, att: 2, seed: (r() * 1e6) | 0 });
  } },
  rift: { sec: 3.2, fx: HALL(7, 0.9, 900), draw: (T, r) => {
    drone(T, { t: 0, dur: 2.6, f: D2, g: 0.3, att: 1.4, sh: 1.6, hold: 0.6, dec: 0.5, from: 1, to: 6, resolveAt: 1.2, resolve: 1, growl: [7, 0.7], lp: 400 });
    choir(T, { t: 0.2, dur: 2.4, f: D4, notes: [0, 1, 6], to: [-24, -23, -18], toAt: 0.4, toDur: 1.9, g: 0.12, att: 0.9, sh: 1.6, rel: 0.4, vowel: 'a', voices: 2, det: 30, breath: 0.4, seed: (r() * 1e6) | 0 });
    noise(T, { t: 1.6, dur: 1.4, color: 'pink', type: 'lp', f: 600, f1: 80, q: 0.8, g: 0.3, att: 0.2, dec: 1, seed: (r() * 1e6) | 0 });
  } },
  shriek: { sec: 2.2, fx: HALL(4, 0.75, 2200), draw: (T, r) => {
    const f = semi(D4, pick(r, [5, 7]));
    for (const [d, p] of [[0, -0.3], [1, 0.3]]) choir(T, { t: 0.02, dur: 1.4, f: semi(f, d), notes: [0], to: [-pick(r, [7, 12])], toAt: 0.25, toDur: 1.1, g: 0.12, att: 0.06, sh: 1.3, rel: 0.6, vowel: 'e', voices: 2, det: 35, breath: 0.35, vib: [8, 60], pan: p, seed: (r() * 1e6) | 0 });
  } },
};
export const GHOST_NAMES = Object.keys(GHOST);
export function renderGhost(name, k = 0) {
  const s = GHOST[name]; if (!s) return null;
  const fx = s.fx, tail = Math.min(5.5, (fx.hall?.t60 ?? 4) * 1.05);
  const T = new Track(s.sec + tail), r = rng(13 + k * 7919 + name.length * 977);
  s.draw(T, r); finish(T, fx);
  return seal(T);
}
export function ghostBuffer(ctx, name, k = 0) {
  const out = renderGhost(name, k); if (!out || !ctx) return null;
  const b = ctx.createBuffer(2, out.n, SR); b.getChannelData(0).set(out.L); b.getChannelData(1).set(out.R); return b;
}
// a ready variant (of 3) or null while it renders
export function ghostSound(A, name) { if (!A?.ctx || !GHOST[name]) return null; return pooled(A.ctx, { kind: 'ghost', key: name }, 3, (i) => ghostBuffer(A.ctx, name, i)); }
// play one at a position (vol about the arcana's level, louder close by: they are meant to be heard)
export function playGhost(game, name, pos, vol = 0.05) {
  const A = game?.audio; if (!A?.ctx || !A.voice) return false;
  const buf = ghostSound(A, name); if (!buf) return false;
  const v = A.voice(1, pos, 48, vol, 'amb', { air: true }); if (!v) return false;
  A.sample(v, v.t, buf, { g: 1, rate: 0.94 + Math.random() * 0.1 }); A.done(v);
  return true;
}
