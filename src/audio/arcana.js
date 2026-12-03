// Arcana: the magic places' own sounds (Leif 2026-11-29: "what's the high-pitch unpolished particle sound ... every
// two seconds ... sounds like a high-pitch laser or a mouse ... always playing near magic" and "change all of those
// sounds ... more in theme and better, with reverb and proper effects, not goofy").
// They replace the bright Aetherplant celesta that every glow block fired (emitters.js 'magic', ~1.5 kHz peak, 40 %
// of its energy over 2 kHz, every 2-4 s in a glowcap grove), the Glimmerwood Sprite bird (2.6-3.8 kHz trilled at
// 11 Hz: the "mouse"), and the magic places' mood sounds (mood.js shimmer_swell, strange_glow, glass_harmonics,
// canopy_call). Same family and toolkit as the moment sounds (moments.js): made from nothing, in D (dorian),
// soft curved attacks, a dark hall or forest tail baked in, the tail tape-warped and lightly crushed, dark low-pass.
// Nothing here has a pure tone over ~1.2 kHz or a fast attack; the timing (rare, irregular) is the callers' part
// (emitters.js gap, mood.js meters, ambience.js bird timer).
//
// Leif's second word: "make it horrifying, mysterious and scary, and play it sparingly": unresolved intervals
// (minor seconds, tritones), inhuman calls, whispers behind you; at most one at a time, then 25-90 s of hush.
//   mote    a glow block breathing: a low hum in D with a wrong note beating under it
//   sprite  something far off in an ancient wood: two or three hollow calls that sink a tritone, a shadow voice
//   swell   a far low choir in a cluster that drifts onto a tritone and never resolves
//   glow    a whisper with no source: uneven breathy syllables to one side, a sub under it
//   glass   bowed glass in the dark: near-unison beating, a tritone above
//
// renderArcana(name, k) -> { n, L, R } at SR (24 kHz), peak 1; arcanaBuffer(ctx, name, k) an AudioBuffer (the synth
// worker renders it in the browser: job kind 'arcana', see render.js pooled()); arcana(A, name) a ready buffer or
// null (the missing variants asked for).
import { SR, Track, tone, noise, choir, drone, rumble, bell, air, finish, seal, D2, D3, D4, D5 } from './moments.js';
import { pooled } from './render.js';
export { SR };

const semi = (f, s) => f * Math.pow(2, s / 12);
function rng(seed) { let a = (seed >>> 0) || 1; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const DORIAN = [0, 2, 3, 5, 7, 9, 10];                        // D dorian, semitones from D
const pick = (r, a) => a[(r() * a.length) | 0];
// the forest tail: a big dark space, long, the tail warped and crushed like the moments (tape), little room
const WOOD = (t60 = 4.5, mix = 0.7, lp = 1800) => ({ hall: { size: 1.7, t60, mix, damp: 1500, lp: 2600, pre: 0.05 }, room: { size: 0.4, t60: 0.7, mix: 0.08, damp: 2200 }, warp: { depth: 2.2, rate: 0.4, flutter: 0.2, frate: 5.7 }, crush: { bits: 10, hold: 2, mix: 0.2 }, drive: 1.25, lp, hp: 40 });

export const ARCANA = {
  // a glow block breathing: a low hum in D with a partner a semitone or tritone off beating against it, air over it
  mote: { sec: 4.2, fx: WOOD(4.2, 0.65, 1500), draw: (T, r) => {
    const f = semi(D3, pick(r, [0, 3, 5, 7, -2])), at = 0.05 + r() * 0.2, dur = 2.6 + r() * 1.2;
    tone(T, { t: at, dur, f, w: 'sin', g: 0.3, att: 1.0 + r() * 0.5, sh: 2.2, hold: dur * 0.25, dec: dur * 0.3, vib: [0.3 + r() * 0.4, 7], pan: r() * 0.8 - 0.4 });
    tone(T, { t: at + 0.3, dur, f: semi(f, pick(r, [1, 6, -1])), w: 'sin', g: 0.08, att: 1.4, sh: 2.4, hold: dur * 0.15, dec: dur * 0.25, vib: [0.5, 12], pan: r() * 0.8 - 0.4 });   // the wrong note under it
    tone(T, { t: at, dur, f: f / 2, w: 'sin', g: 0.14, att: 1.1, sh: 2, hold: dur * 0.2, dec: dur * 0.3 });
    noise(T, { t: at, dur: dur * 0.9, color: 'pink', type: 'bp', f: f * 3, f1: f * 2, q: 2.5, g: 0.04, att: 1.0, sh: 2, hold: dur * 0.2, dec: dur * 0.3, seed: (r() * 1e6) | 0 });
  } },
  // something far off in an ancient wood: two or three hollow, falling, inhuman calls (a "hoo" that bends a
  // tritone down, a shadow voice a minor second under it), breath in them, almost all reverb
  sprite: { sec: 3.6, fx: WOOD(5.5, 0.92, 1400), draw: (T, r) => {
    const calls = 2 + (r() < 0.45 ? 1 : 0); let t = 0.1, f = semi(D4, pick(r, [3, 5, 7]));    // F4..A4, never higher
    for (let k = 0; k < calls; k++) {
      const dur = 0.7 + r() * 0.4, f1 = semi(f, -pick(r, [3, 5, 6]));                             // each call sinks: a third, a fourth, a tritone
      tone(T, { t, dur, f, f1, glideAt: dur * 0.3, glide: dur * 0.55, w: 'tri', g: 0.22 * (k ? 0.75 : 1), att: 0.18 + r() * 0.1, sh: 1.8, hold: dur * 0.3, dec: dur * 0.25, vib: [3.6 + r(), 22], pan: 0.3 * (r() - 0.5) });
      tone(T, { t: t + 0.04, dur, f: semi(f, -1), f1: semi(f1, -1), glideAt: dur * 0.3, glide: dur * 0.55, w: 'sin', g: 0.07, att: 0.25, sh: 2, dec: dur * 0.3, vib: [2.9, 25] });   // the shadow voice
      noise(T, { t, dur: dur * 0.9, color: 'pink', type: 'bp', f: f * 1.5, f1: f1 * 1.5, q: 4, g: 0.05, att: 0.15, sh: 1.6, dec: dur * 0.3, seed: (r() * 1e6) | 0 });   // the breath in it
      t += dur + 0.4 + r() * 0.7; f = semi(f1, pick(r, [0, 1, 3]));
    }
  } },
  // a low choir far off that will not resolve: a cluster a semitone apart that drifts onto a tritone, a sub under it
  swell: { sec: 5.5, fx: WOOD(6, 0.8, 1800), draw: (T, r) => {
    const from = pick(r, [[0, 1, 7], [0, 6, 7], [0, 3, 6]]), to = pick(r, [[0, 1, 6], [-1, 0, 6], [0, 3, 7]]);
    choir(T, { t: 0.1, dur: 5.2, f: D3, notes: from, to, toAt: 2.4, toDur: 1.2, g: 0.16, att: 2.4 + r() * 0.6, sh: 2.4, rel: 1.8, vowel: pick(r, ['o', 'u']), voices: 3, det: 9, breath: 0.14, seed: (r() * 1e6) | 0 });
    tone(T, { t: 0, dur: 5.4, f: D2, w: 'sin', g: 0.12, att: 2, sh: 2, hold: 1.5, dec: 1.2 });
    tone(T, { t: 0.5, dur: 4.8, f: semi(D2, 1), w: 'sin', g: 0.05, att: 2.2, sh: 2, hold: 1.2, dec: 1.0 });
  } },
  // a whisper with no source: breathy formant noise in short, uneven syllables, close to the ear but behind you
  glow: { sec: 3.4, fx: WOOD(3.6, 0.55, 2200), draw: (T, r) => {
    let t = 0.05; const n = 3 + ((r() * 4) | 0), p = r() < 0.5 ? -0.8 : 0.8;
    for (let k = 0; k < n; k++) { const d = 0.12 + r() * 0.28, f = pick(r, [700, 1100, 1500, 900]);
      noise(T, { t, dur: d, color: 'pink', type: 'bp', f, f1: f * (0.7 + r() * 0.5), q: 2.2, g: 0.16 * (0.6 + r() * 0.4), att: 0.04 + r() * 0.04, sh: 1.5, hold: d * 0.3, dec: d * 0.3, pan: p + (r() - 0.5) * 0.3, seed: (r() * 1e6) | 0 });
      t += d + 0.04 + r() * 0.22; }
    tone(T, { t: 0, dur: 3.2, f: semi(D2, pick(r, [0, 1])), w: 'sin', g: 0.07, att: 1.2, sh: 2, hold: 0.8, dec: 0.7 });
  } },
  // bowed glass in the dark: near-unison tones beating slowly, a tritone above, very soft
  glass: { sec: 4.5, fx: WOOD(5, 0.7, 1500), draw: (T, r) => {
    const f = semi(D4, pick(r, [-5, 0, 3]));
    for (const [ff, g, p] of [[f, 0.16, -0.3], [f * 1.006, 0.14, 0.3], [semi(f, 6), 0.05, 0]]) tone(T, { t: 0.1, dur: 4.2, f: ff, w: 'sin', g, att: 1.5 + r() * 0.4, sh: 2.3, hold: 1, dec: 1, vib: [0.2, 6], pan: p });
    tone(T, { t: 0.1, dur: 4.2, f: f / 2, w: 'sin', g: 0.06, att: 1.6, sh: 2, hold: 1, dec: 1 });
  } },
  // ---- hell (evil and dark places): breathing, growls, a scream far off, a drone that will not resolve
  breath: { sec: 6, fx: WOOD(2.6, 0.45, 1600), draw: (T, r) => {
    let t = 0.1; const n = 2 + (r() < 0.5 ? 1 : 0), slow = 0.85 + r() * 0.4;
    for (let k = 0; k < n; k++) { const ins = 1.1 * slow + r() * 0.3, out = 1.5 * slow + r() * 0.4;
      noise(T, { t, dur: ins, color: 'pink', type: 'bp', f: 480, f1: 900, q: 1.3, g: 0.2, att: ins * 0.7, sh: 1.8, dec: ins * 0.15, seed: (r() * 1e6) | 0 });
      noise(T, { t: t + ins + 0.12, dur: out, color: 'pink', type: 'bp', f: 760, f1: 380, q: 1.1, g: 0.24, att: 0.25, sh: 1.4, hold: out * 0.2, dec: out * 0.3, seed: (r() * 1e6) | 0 });
      tone(T, { t: t + ins + 0.12, dur: out, f: 82 + r() * 10, f1: 70, w: 'saw', g: 0.025, att: 0.3, sh: 1.5, dec: out * 0.3, am: [23 + r() * 8, 0.6] });   // the rasp in the throat
      t += ins + out + 0.5 + r() * 0.9; }
  } },
  growl: { sec: 4, fx: WOOD(4.5, 0.6, 900), draw: (T, r) => {
    drone(T, { t: 0, dur: 3.8, f: semi(D2, pick(r, [0, 1, -2])), g: 0.26, att: 0.9, sh: 2, hold: 1.2, dec: 0.8, from: 6, to: 5, resolveAt: 2, resolve: 1.2, growl: [6 + r() * 3, 0.6], lp: 260 });
    rumble(T, { t: 0.2, dur: 3.4, g: 0.16, att: 1.0, seed: (r() * 1e6) | 0 });
  } },
  scream: { sec: 3, fx: WOOD(6, 0.96, 1300), draw: (T, r) => {
    const f = semi(D4, pick(r, [5, 7, 8]));
    choir(T, { t: 0.1, dur: 2.2, f, notes: [0], to: [-pick(r, [12, 13, 18])], toAt: 0.5, toDur: 1.5, g: 0.16, att: 0.35, sh: 1.6, rel: 0.9, vowel: pick(r, ['a', 'e']), voices: 2, det: 22, breath: 0.35, vib: [6.5, 45], seed: (r() * 1e6) | 0 });
    noise(T, { t: 0.1, dur: 2, color: 'pink', type: 'bp', f: 1100, f1: 500, q: 1.6, g: 0.05, att: 0.3, dec: 0.6, seed: (r() * 1e6) | 0 });
  } },
  hell: { sec: 6, fx: WOOD(6, 0.75, 1100), draw: (T, r) => {
    drone(T, { t: 0, dur: 5.8, f: D2, g: 0.22, att: 2, sh: 2.4, hold: 2, dec: 1.2, from: 1, to: 6, resolveAt: 2.8, resolve: 1.6, growl: [4.5, 0.4], lp: 380 });
    choir(T, { t: 0.6, dur: 5, f: D3, notes: [-12, -11, -6], g: 0.12, att: 2.4, sh: 2.4, rel: 1.6, vowel: 'u', voices: 3, det: 14, breath: 0.2, seed: (r() * 1e6) | 0 });
  } },
  // ---- heaven (holy places): choir fragments far off, a bell across the valley, an airy swell
  choir: { sec: 3.6, fx: WOOD(5.5, 0.8, 2400), draw: (T, r) => {
    choir(T, { t: 0.1, dur: 3.2, f: D4, notes: pick(r, [[0, 4, 7], [0, 7, 12], [-5, 0, 4], [0, 4, 9]]), g: 0.15, att: 1.1 + r() * 0.5, sh: 2.2, rel: 1.2, vowel: 'a', voices: 3, det: 8, seed: (r() * 1e6) | 0 });
    tone(T, { t: 0, dur: 3.4, f: D2, g: 0.06, att: 1.4, sh: 2, hold: 1, dec: 0.8 });
  } },
  bell: { sec: 6, fx: WOOD(6, 0.75, 2000), draw: (T, r) => {
    const f = semi(D3, pick(r, [0, 7, 12])), n = 1 + (r() < 0.6 ? 1 : 0) + (r() < 0.3 ? 1 : 0);
    for (let k = 0; k < n; k++) bell(T, 0.05 + k * (1.6 + r() * 0.6), { f, g: 0.22 * (1 - k * 0.2), dur: 4.5, strike: 0.25, pan: r() * 0.6 - 0.3 });
  } },
  heaven: { sec: 6, fx: WOOD(6.5, 0.8, 2600), draw: (T, r) => {
    choir(T, { t: 0.2, dur: 5.6, f: D3, notes: [12, 16, 19, 24], g: 0.15, att: 2.6, sh: 2.4, rel: 1.8, vowel: 'a', voices: 3, det: 7, seed: (r() * 1e6) | 0 });
    air(T, { t: 1, dur: 4.4, g: 0.012, att: 1.8, seed: (r() * 1e6) | 0 });
    for (let k = 0; k < 3; k++) tone(T, { t: 2 + r() * 3, dur: 2, f: semi(D5, pick(r, [0, 4, 7])), g: 0.02, att: 0.15, sh: 1.6, dec: 0.7, pan: r() * 1.4 - 0.7 });
  } },
};
export const ARCANA_NAMES = Object.keys(ARCANA);

export function renderArcana(name, k = 0) {
  const s = ARCANA[name]; if (!s) return null;
  const fx = s.fx, tail = Math.min(5.5, (fx.hall?.t60 ?? 4) * 1.05);
  const T = new Track(s.sec + tail), r = rng(7 + k * 7919 + name.length * 131);
  s.draw(T, r); finish(T, fx);
  return seal(T);
}
export function arcanaBuffer(ctx, name, k = 0) {
  const out = renderArcana(name, k); if (!out || !ctx) return null;
  const b = ctx.createBuffer(2, out.n, SR); b.getChannelData(0).set(out.L); b.getChannelData(1).set(out.R); return b;
}
// a ready variant (of 4) or null: the worker renders them in the browser (render.js pooled), node renders here
export function arcana(A, name) {
  if (!A?.ctx || !ARCANA[name]) return null;
  return pooled(A.ctx, { kind: 'arcana', key: name }, 4, (i) => arcanaBuffer(A.ctx, name, i));
}
// at most one at a time, then a long random hush (Leif 2026-11-29: "play it sparingly, not every second"): every
// caller asks arcanaGate(A, len) before it plays; true = go (and the gate closes for the sound plus gap)
export const GAP = [25, 90];
export function arcanaGate(A, len = 5) {
  const now = A?.now ? A.now() : (A?.ctx?.currentTime ?? 0);
  if (now < (A.arcanaUntil ?? 0)) return false;
  A.arcanaUntil = now + len + GAP[0] + Math.random() * (GAP[1] - GAP[0]); return true;
}

// ---------------------------------------------------------------- the soundscape of magic places
// What a place sounds like follows its magic (Leif 2026-11-29: "in high-magic places play sounds of breathing and
// evil sounds and mysterious scary sounds, and sounds from heaven and sounds from hell, based on the character of the
// magic"): ambientfx.js env (magic strength, evil, polarity = good - dark from the aura and the power model).
//   hell   evil > 0.35 or a dark field: breathing, growls, whispers, a scream far off, the unresolved drone
//   heaven a good field: choir fragments, a far bell, the airy swell
//   eerie  strong magic of no side: the hum, the far calls, the swell that will not resolve, whispers, bowed glass
//          (and now and then one from either side: both blended)
// Stronger magic = shorter hush (still 25-90 s scaled, never periodic) and a little louder; quieter with distance
// (a positioned voice: at a glow block the emitters offered, or somewhere around you).
export const SETS = {
  hell: ['breath', 'growl', 'glow', 'scream', 'hell', 'breath'],
  heaven: ['choir', 'bell', 'heaven', 'choir'],
  eerie: ['mote', 'sprite', 'swell', 'glow', 'glass', 'mote'],
};
const LEN = { breath: 7, growl: 5, scream: 6, hell: 8, choir: 6, bell: 9, heaven: 9, mote: 6, sprite: 7, swell: 9, glow: 5, glass: 7 };
const NEAR = { breath: [4, 9], glow: [3, 7], growl: [8, 20] };              // close ones; the rest are far
export function character(fx = {}) {
  const k = Math.tanh((fx.polarity || 0) / 4), magic = fx.magic || 0, evil = fx.evil || 0;
  const side = evil > 0.35 || k < -0.35 ? 'hell' : k > 0.35 ? 'heaven' : 'eerie';
  return { side, strength: Math.min(1, Math.max(magic, evil * 0.9, Math.abs(k))) };
}
export function pickArcana(side, rnd = Math.random) {
  let set = SETS[side] || SETS.eerie;
  if (side === 'eerie' && rnd() < 0.2) set = rnd() < 0.5 ? SETS.hell : SETS.heaven;
  return set[(rnd() * set.length) | 0];
}
export class ArcanaScape {
  constructor(A) { this.A = A; this.wait = 8 + Math.random() * 20; this.offers = []; this.n = 0; this.last = null; }
  offer(e) { this.offers.push({ x: e.x, y: e.y, z: e.z, at: this.A.now() }); if (this.offers.length > 8) this.offers.shift(); }   // a glow block near you (emitters.js)
  tick(game, dt = 0.05) {
    const A = this.A, e = A.ambience?.env; if (!A.ctx || !e || !game.player?.pos) return;
    const fx = game.ambientFx?.env || {}, c = character(fx), now = A.now();
    this.offers = this.offers.filter(o => now - o.at < 30);
    const s = Math.min(1, c.strength + this.offers.length * 0.05);
    if (s < 0.3 || e.home) return;                                     // only magic places; not at home by the fire
    if ((this.wait -= dt * (0.5 + s)) > 0) return;
    const name = pickArcana(c.side); if (name === this.last && Math.random() < 0.7) return;
    const buf = arcana(A, name); if (!buf) { this.wait = 1; return; }      // still rendering: try again in a moment
    if (!arcanaGate(A, LEN[name] || 6)) { this.wait = 2 + Math.random() * 4; return; }
    this.wait = (A.arcanaUntil - now) * (0.7 + Math.random() * 0.6);
    this.play(name, buf, s, fx);
  }
  play(name, buf, s = 0.6) {
    const A = this.A, near = NEAR[name], o = this.offers.length && !near ? this.offers[(Math.random() * this.offers.length) | 0] : null;
    const pos = o ? { x: o.x, y: o.y + 1, z: o.z } : near ? A.ambience.around(near[0], near[1], 0, 2) : A.ambience.around(16, 45, 2, 10);
    const v = A.voice(1, pos, 80, 0.018 + 0.022 * s, 'amb', { air: true });   // quiet: felt under the bed (a peak-1 buffer; ~-35 dB rms close)
    if (!v) return false;                                                // no free voice (the pool is full, or culled): skip (errors.jsonl "audio arcana ... reading 't'")
    A.sample(v, v.t, buf, { g: 1, rate: 0.97 + Math.random() * 0.06 }); A.done(v);
    this.last = name; this.n++; return true;
  }
  // a caller outside the scape (the ethereal birds of the magic woods) asks for one sound by name
  call(name, s = 0.5) { const A = this.A, buf = arcana(A, name); if (!buf || !arcanaGate(A, LEN[name] || 6)) return false; return this.play(name, buf, s); }
}
