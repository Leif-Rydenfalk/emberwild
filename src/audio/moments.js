// The interface and the moments (Leif 2026-11-29: "the way stones and effects like achievements need to sound retro
// and better, with more reverb, and swell up and sound like heaven and hell mixed"). Every menu click and hover, page
// turn, book, letter, toast, level-up, advancement, a station's new name in the Book of Works, a pledge, a kingdom,
// the first warlord omen and the title screen's ambience: one family, made here from nothing (no recordings).
//
// How it sounds
//   small moments (clicks, hovers, toggles, slots, pages, toasts): short and tactile, a stone or iron plate struck
//     (inharmonic plate modes over a 3-6 ms grit burst), in a short stone room with a hint of the big hall behind it
//   big moments (advancement, level x5, works tier, pledge, kingdom, omen, chapter): a stone strike, then a 2-4 s
//     bloom that swells (slow, curved attacks): heaven above (a formant "aah" choir, church-bell partials, shimmer
//     pings an octave or two up, air) and hell below (a sub rumble, a growling saw drone, a dissonant undertone a
//     semitone or tritone off that glides into the fifth and resolves), into a long dark cathedral tail
//   retro: rendered at 24 kHz (the old-sampler air), the wet tail tape-warped (wow + flutter) and lightly
//     bit-crushed (sample-and-hold + 9-10 bit steps, mixed under), a soft saturator, dark low-pass
//   all in D (D dorian for the dark, D major for the light) so the moments sit together and with the score
//
// How it works
//   each recipe renders once (a few ms for a click, 10-40 ms for a bloom) into a stereo AudioBuffer: the reverb is
//   our own 8-line feedback delay network baked into the buffer, so a moment costs 2 nodes (or none in the WASM
//   mixer) and the ear hears the same thing in the browser, the node reel and the tests. Renders are warmed in idle
//   time after the audio starts (small ones first); a cold play renders on the spot.
//   They play on the UI bus (no tape stage, no world muffle, straight to the limiter), so the master volume
//   slider and the -1 dBFS limiter hold them. While a fight is on (A.duckUntil) or fear is high, big moments come
//   in at half level and never sit on top of the danger sounds.
// Names (audio.sfx / audio.play): MOMENTS below. The game's hooks: ui.js clickSfx (ui_click, ui_toggle, slot_pick,
// slot_place, ui_open, ui_close, page), ui.toast (wrapped in attach), button hovers (a document listener), the
// advancement toast (adv_task / adv_goal / adv_challenge), works announce (tier), the 'standing' events (pledge,
// unpledge, kingdom), the first 'realm' omen (omen), story chapters (chapter), level-ups (level) and the title.
import { asyncRenders, requestRender } from './render.js';
export const SR = 24000;
const TAU = Math.PI * 2;
const semi = (f, s) => f * Math.pow(2, s / 12);
export const D2 = 73.42, D3 = 146.83, D4 = 293.66, D5 = 587.33, D6 = 1174.66;

function rng(seed) { let a = (seed >>> 0) || 1; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

export class Track {
  constructor(sec) { this.n = Math.max(1, Math.ceil(sec * SR)); this.L = new Float32Array(this.n); this.R = new Float32Array(this.n); }
}
const panG = (p = 0) => { const a = (Math.max(-1, Math.min(1, p)) + 1) * Math.PI / 4; return [Math.cos(a) * Math.SQRT2, Math.sin(a) * Math.SQRT2]; };

// ---------------------------------------------------------------- sources
// one oscillator voice: t, dur, f, f1 (glide target) from glideAt over glide s, w (sin|tri|saw|sq), g, att (s),
// sh (attack curve power: 1 linear, 2-3 a slow swell that blooms late), hold (s at full), dec (s, e-fold after),
// vib [rate Hz, cents], pan, am [rate Hz, depth 0..1] (the growl), loop (no edge fades: a loop's drones)
export function tone(T, s) {
  const i0 = Math.max(0, Math.round(s.t * SR)); let n = Math.min(T.n - i0, Math.round(s.dur * SR)); if (n <= 0) return;
  const [pl, pr] = panG(s.pan), g = s.g ?? 0.3, w = s.w || 'sin', loop = !!s.loop;
  const att = loop ? 0 : Math.max(1, Math.round((s.att ?? 0.004) * SR)), hold = Math.round((s.hold || 0) * SR), decN = Math.max(1, (s.dec ?? s.dur / 4) * SR), dk = Math.exp(-1 / decN);
  if (!loop) n = Math.min(n, att + hold + Math.ceil(decN * 9.3));        // past -80 dB nothing is heard: stop there
  const fade = loop ? 0 : Math.min(n >> 1, Math.round(0.015 * SR)), sh = s.sh ?? 1;
  const gs = Math.round((s.glideAt || 0) * SR), gl = Math.max(1, Math.round((s.glide ?? s.dur) * SR)), fr = s.f1 ? Math.pow(s.f1 / s.f, 1 / gl) : 1;
  const vd = s.vib ? Math.pow(2, s.vib[1] / 1200) - 1 : 0, ad = s.am ? s.am[1] : 0;
  // slow modulators as rotating phasors (no sin per sample)
  let vc = 1, vs = 0, ac = 1, as = 0; const vcw = s.vib ? Math.cos(TAU * s.vib[0] / SR) : 1, vsw = s.vib ? Math.sin(TAU * s.vib[0] / SR) : 0, acw = s.am ? Math.cos(TAU * s.am[0] / SR) : 1, asw = s.am ? Math.sin(TAU * s.am[0] / SR) : 0;
  let f = s.f, p = s.ph ?? 0, e = 1, inc = f / SR;
  const varying = fr !== 1 || vd !== 0;
  // the sine itself: a rotating phasor too, its step re-aimed every 16 samples when the pitch moves
  let sc = Math.cos(TAU * p), ss = Math.sin(TAU * p), cw = Math.cos(TAU * inc), sw = Math.sin(TAU * inc);
  const L = T.L, R = T.R;
  for (let i = 0; i < n; i++) {
    if (fr !== 1 && i >= gs && i < gs + gl) f *= fr;
    if (vd) { const t = vc * vcw - vs * vsw; vs = vs * vcw + vc * vsw; vc = t; }
    if (varying && (i & 15) === 0) { inc = f * (1 + vd * vs) / SR; if (w === 'sin') { cw = Math.cos(TAU * inc); sw = Math.sin(TAU * inc); const m = 1 / Math.hypot(sc, ss); sc *= m; ss *= m; } }
    let v;
    if (w === 'sin') { v = ss; const t = sc * cw - ss * sw; ss = ss * cw + sc * sw; sc = t; if ((i & 4095) === 4095) { const m = 1 / Math.hypot(sc, ss); sc *= m; ss *= m; } }
    else {
      if (w === 'tri') v = 1 - 4 * Math.abs(p - 0.5);
      else if (w === 'saw') { v = 2 * p - 1; if (p < inc) { const x = p / inc; v -= x + x - x * x - 1; } else if (p > 1 - inc) { const x = (p - 1) / inc; v -= x * x + x + x + 1; } }
      else v = p < 0.5 ? 1 : -1;
      p += inc; if (p >= 1) p -= 1;
    }
    let a;
    if (i < att) { const x = i / att; a = sh === 1 ? x : Math.pow(x, sh); }
    else if (i < att + hold) a = 1;
    else a = (e *= dk);
    if (fade && i > n - fade) a *= (n - i) / fade;
    if (ad) { const t = ac * acw - as * asw; as = as * acw + ac * asw; ac = t; a *= 1 - ad * (0.5 + 0.5 * as); }
    const y = v * a * g, k = i0 + i;
    L[k] += y * pl; R[k] += y * pr;
  }
}
// a state-variable filter (TPT), per channel state in st
function svf(st, x, g, k) {
  const a1 = 1 / (1 + g * (g + k)), a2 = g * a1, a3 = g * a2;
  const v3 = x - st[1], v1 = a1 * st[0] + a2 * v3, v2 = st[1] + a2 * st[0] + a3 * v3;
  st[0] = 2 * v1 - st[0]; st[1] = 2 * v2 - st[1]; st[2] = v1; st[3] = x - k * v1 - v2; return v2;
}
const svfG = (f) => Math.tan(Math.PI * Math.min(SR * 0.45, Math.max(20, f)) / SR);
// filtered noise: t, dur, g, att, sh, hold, dec, color (white|pink|brown), type (lp|bp|hp|none), f, f1 (sweep), q,
// pan, grains [n, gap s, len s] (a rustle: short bursts), seed
export function noise(T, s) {
  const i0 = Math.max(0, Math.round(s.t * SR)), n = Math.min(T.n - i0, Math.round(s.dur * SR)); if (n <= 0) return;
  const r = rng(s.seed ?? 7), [pl, pr] = panG(s.pan), g = s.g ?? 0.3, type = s.type || 'bp', col = s.color || 'white';
  const att = Math.max(1, Math.round((s.att ?? 0.002) * SR)), hold = Math.round((s.hold || 0) * SR), dk = Math.exp(-1 / Math.max(1, (s.dec ?? s.dur / 4) * SR)), sh = s.sh ?? 1;
  const fade = Math.min(n >> 1, Math.round(0.01 * SR)), k = 1 / Math.max(0.3, s.q ?? 0.8), st = [0, 0, 0, 0];
  const f0 = s.f || 1000, f1 = s.f1 || f0;
  let gg = svfG(f0), b0 = 0, b1 = 0, b2 = 0, br = 0, e = 1;
  const gr = s.grains, glen = gr ? Math.round(gr[2] * SR) : 0, ggap = gr ? Math.round(gr[1] * SR) : 0;
  const L = T.L, R = T.R;
  for (let i = 0; i < n; i++) {
    if (f1 !== f0 && (i & 15) === 0) gg = svfG(f0 * Math.pow(f1 / f0, i / n));
    const wv = r() * 2 - 1; let x;
    if (col === 'pink') { b0 = 0.99765 * b0 + wv * 0.099046; b1 = 0.963 * b1 + wv * 0.2965164; b2 = 0.57 * b2 + wv * 1.0526913; x = (b0 + b1 + b2 + wv * 0.1848) * 0.2; }
    else if (col === 'brown') { br = (br + 0.02 * wv) / 1.02; x = br * 3.5; }
    else x = wv;
    let y = type === 'none' ? x : (svf(st, x, gg, k), type === 'lp' ? st[1] : type === 'bp' ? st[2] : st[3]);
    let a;
    if (i < att) { const q = i / att; a = sh === 1 ? q : Math.pow(q, sh); } else if (i < att + hold) a = 1; else a = (e *= dk);
    if (i > n - fade) a *= (n - i) / fade;
    if (gr) { const ph = i % (ggap || 1), gi = Math.floor(i / (ggap || 1)); if (gi >= gr[0] || ph >= glen) a = 0; else a *= Math.sin(Math.PI * ph / glen) * (0.6 + 0.4 * ((gi * 7919) % 5) / 4); }
    y *= a * g; const j = i0 + i; L[j] += y * pl; R[j] += y * pr;
  }
}
// an inharmonic struck plate: stone (low, dull) or iron (bright, ringing); ratios [ratio, amp, decay multiplier]
export const PLATE = {
  stone: [[1, 1, 1], [1.59, 0.55, 0.7], [2.14, 0.35, 0.5], [2.92, 0.2, 0.35]],
  iron: [[1, 1, 1], [2.76, 0.5, 0.8], [5.4, 0.25, 0.55], [8.93, 0.12, 0.4]],
  bell: [[0.5, 0.45, 1.6], [1, 1, 1], [1.19, 0.5, 0.9], [1.5, 0.35, 0.8], [2, 0.4, 0.7], [2.52, 0.2, 0.5], [3.01, 0.15, 0.4], [4.1, 0.06, 0.3]],
};
export function plate(T, t, { f, g = 0.3, dec = 0.05, kind = 'stone', pan = 0, grit = 1, gf = 0 }) {
  for (const [r, a, d] of PLATE[kind]) if (f * r < SR * 0.45) tone(T, { t, dur: Math.min(8, dec * d * 7 + 0.02), f: f * r, g: g * a, att: 0.0015, dec: dec * d, pan, ph: (r * 0.37) % 1 });
  if (grit) noise(T, { t, dur: 0.008, f: gf || Math.min(9000, f * 3.2), q: 1.2, g: g * 0.9 * grit, att: 0.0005, dec: 0.002, pan, seed: (f * 13) | 0 });
}
export function bell(T, t, { f, g = 0.2, dur = 3, pan = 0, strike = 0.6 }) {
  for (const [r, a, d] of PLATE.bell) if (f * r < SR * 0.45) tone(T, { t, dur, f: f * r, g: g * a, att: 0.002, dec: dur * 0.22 * d, pan: pan + (r - 1.5) * 0.15 });
  if (strike) noise(T, { t, dur: 0.02, f: f * 4, q: 2, g: g * strike, att: 0.0005, dec: 0.006, pan });
}
// a formant choir: voices x detuned saws through three vowel formants; notes [semitones from f]
export const VOWEL = { a: [[800, 1, 9], [1150, 0.5, 11], [2900, 0.25, 14]], o: [[450, 1, 8], [800, 0.45, 10], [2830, 0.15, 14]], u: [[325, 1, 7], [700, 0.25, 9], [2530, 0.08, 14]], e: [[400, 1, 9], [1900, 0.4, 12], [2600, 0.25, 14]] };
export function choir(T, s) {
  const i0 = Math.max(0, Math.round(s.t * SR)), n = Math.min(T.n - i0, Math.round(s.dur * SR)); if (n <= 0) return;
  const fm = VOWEL[s.vowel || 'a'], att = Math.max(1, Math.round((s.att ?? 0.8) * SR)), rel = Math.max(1, Math.round((s.rel ?? 0.8) * SR)), sh = s.sh ?? 2;
  const nv = s.voices ?? 3, det = s.det ?? 9, g = (s.g ?? 0.1) / Math.sqrt(nv * s.notes.length), vib = s.vib || [5.2, 14];
  const buf = new Float32Array(n), r = rng(s.seed ?? 3);
  for (const note of s.notes) for (let v = 0; v < nv; v++) {
    const f = semi(s.f, note) * Math.pow(2, (det * (v - (nv - 1) / 2) / Math.max(1, nv - 1) * 2) / 1200), vr = TAU * vib[0] * (0.9 + r() * 0.2) / SR, vd = Math.pow(2, vib[1] / 1200) - 1;
    const glide = s.to ? Math.pow(semi(s.f, s.to[s.notes.indexOf(note)] ?? note) / semi(s.f, note), 1 / Math.max(1, Math.round((s.toDur || 0.6) * SR))) : 1, ga = Math.round((s.toAt || 0) * SR), gb = ga + Math.round((s.toDur || 0.6) * SR);
    let p = r(), ff = f, vc = Math.cos(r() * TAU), vs = Math.sqrt(1 - vc * vc); const cw = Math.cos(vr), sw = Math.sin(vr);
    for (let i = 0; i < n; i++) {
      if (glide !== 1 && i >= ga && i < gb) ff *= glide;
      const t = vc * cw - vs * sw; vs = vs * cw + vc * sw; vc = t;
      const inc = ff * (1 + vd * vs) / SR;
      let x = 2 * p - 1; if (p < inc) { const q = p / inc; x -= q + q - q * q - 1; } else if (p > 1 - inc) { const q = (p - 1) / inc; x -= q * q + q + q + 1; }
      p += inc; if (p >= 1) p -= 1; buf[i] += x;
    }
  }
  const sts = fm.map(() => [0, 0, 0, 0]), gs = fm.map(([f]) => svfG(f)), ks = fm.map(([, , q]) => 1 / q), [pl, pr] = panG(s.pan), L = T.L, R = T.R;
  const breath = s.breath ?? 0.15, nr = rng((s.seed ?? 3) + 1);
  for (let i = 0; i < n; i++) {
    const x = buf[i] + (nr() * 2 - 1) * breath;
    let y = 0; for (let k = 0; k < fm.length; k++) { svf(sts[k], x, gs[k], ks[k]); y += sts[k][2] * fm[k][1]; }
    let a = i < att ? Math.pow(i / att, sh) : 1; if (i > n - rel) a *= Math.pow((n - i) / rel, 1.5);
    y *= a * g; L[i0 + i] += y * pl; R[i0 + i] += y * pr;
  }
}
// hell under it: a sub sine, a growling saw drone (low-passed, amplitude-growled), and a dissonant partner that
// glides into the fifth (from: semitones, e.g. 1 a minor second, 6 a tritone; to: 7) at resolveAt over resolve s
export function drone(T, s) {
  const tmp = new Track(s.t + s.dur + 0.05), g = s.g ?? 0.2;
  tone(tmp, { t: s.t, dur: s.dur, f: s.f / 2, w: 'sin', g: g * 1.1, att: s.att ?? 0.6, sh: s.sh ?? 2, hold: s.hold ?? s.dur * 0.4, dec: s.dec ?? s.dur * 0.25, loop: s.loop });
  tone(tmp, { t: s.t, dur: s.dur, f: s.f, w: 'saw', g: g * 0.9, att: s.att ?? 0.6, sh: s.sh ?? 2, hold: s.hold ?? s.dur * 0.4, dec: s.dec ?? s.dur * 0.25, am: s.growl || [9, 0.45], loop: s.loop, vib: [0.3, 6] });
  if (s.from != null) tone(tmp, { t: s.t, dur: s.dur, f: semi(s.f, s.from), f1: semi(s.f, s.to ?? 7), glideAt: s.resolveAt ?? s.dur * 0.4, glide: s.resolve ?? 0.5, w: 'saw', g: g * 0.6, att: s.att ?? 0.6, sh: s.sh ?? 2, hold: s.hold ?? s.dur * 0.4, dec: s.dec ?? s.dur * 0.25, am: [s.growl ? s.growl[0] * 1.3 : 11, 0.35], loop: s.loop });
  lowpass(tmp, s.lp ?? 320, 2);
  const i0 = 0, L = T.L, R = T.R; for (let i = i0; i < Math.min(T.n, tmp.n); i++) { L[i] += tmp.L[i]; R[i] += tmp.R[i]; }
}
// a sub rumble: brown noise below ~110 Hz swelling, a sine an octave under the drone
export function rumble(T, { t, dur, g = 0.25, att = 0.8, f = D2 / 2, seed = 11 }) {
  noise(T, { t, dur, color: 'brown', type: 'lp', f: 110, q: 0.7, g: g * 1.4, att, sh: 2, hold: dur * 0.3, dec: dur * 0.3, seed });
  tone(T, { t, dur, f, g: g * 0.8, att, sh: 2, hold: dur * 0.3, dec: dur * 0.3 });
}
// shimmer: high bell pings from the D major pentatonic, an octave or two up, scattered over [t, t + span]
export function shimmer(T, { t, span = 1.5, n = 6, g = 0.05, f = D6, seed = 5 }) {
  const r = rng(seed), P = [0, 2, 4, 7, 9, 12, 14, 16, 19];
  for (let k = 0; k < n; k++) { const at = t + span * (k / n) + r() * span / n, ff = semi(f, P[(r() * P.length) | 0]);
    tone(T, { t: at, dur: 1.4, f: ff, g: g * (0.6 + 0.4 * r()), att: 0.004, dec: 0.35, pan: r() * 1.6 - 0.8 }); tone(T, { t: at, dur: 0.8, f: ff * 2.76, g: g * 0.15, att: 0.002, dec: 0.12, pan: r() - 0.5 }); }
}
// heaven's air: bright breath swelling above it all
export const air = (T, { t, dur, g = 0.04, att = 1, seed = 17 }) => noise(T, { t, dur, type: 'hp', f: 5200, q: 0.6, g, att, sh: 2, hold: dur * 0.2, dec: dur * 0.3, seed });

// ---------------------------------------------------------------- processing (in place)
export function lowpass(T, f, poles = 1) { const a = Math.exp(-TAU * f / SR); for (const ch of [T.L, T.R]) for (let p = 0; p < poles; p++) { let z = 0; for (let i = 0; i < T.n; i++) ch[i] = z = ch[i] * (1 - a) + z * a; } }
export function highpass(T, f) { const a = Math.exp(-TAU * f / SR); for (const ch of [T.L, T.R]) { let z = 0; for (let i = 0; i < T.n; i++) { z = ch[i] * (1 - a) + z * a; ch[i] -= z; } } }
const th = (x) => (x > 3 ? 1 : x < -3 ? -1 : x * (27 + x * x) / (27 + 9 * x * x));   // a smooth tanh (Pade), exact at 0 and +-3
export function saturate(T, drive = 1.5) { let pk = 1e-9; for (const ch of [T.L, T.R]) for (let i = 0; i < T.n; i++) { const v = Math.abs(ch[i]); if (v > pk) pk = v; }
  const d = drive / pk, k = pk / th(drive); for (const ch of [T.L, T.R]) for (let i = 0; i < T.n; i++) ch[i] = th(ch[i] * d) * k; }   // relative to the track's peak: the same colour at any level
// the old sampler: hold every `hold` samples, quantise to 2^bits steps (relative to the track peak), mixed under
export function crush(T, { bits = 10, hold = 2, mix = 0.3 } = {}) {
  let pk = 1e-9; for (const ch of [T.L, T.R]) for (let i = 0; i < T.n; i++) { const v = Math.abs(ch[i]); if (v > pk) pk = v; }
  const q = Math.pow(2, bits - 1) / pk;
  for (const ch of [T.L, T.R]) { let h = 0; for (let i = 0; i < T.n; i++) { if (i % hold === 0) h = Math.round(ch[i] * q) / q; ch[i] = ch[i] * (1 - mix) + h * mix; } }
}
// tape warp: a fractional delay swung by wow (slow) and flutter (fast); depth in ms
export function wow(T, { depth = 1.6, rate = 0.55, flutter = 0.25, frate = 6.3 } = {}) {
  const base = Math.ceil((depth + flutter + 1) * SR / 1000);
  for (const [c, ch] of [[0, T.L], [1, T.R]]) {
    const src = ch.slice(), k = SR / 1000, c1 = Math.cos(TAU * rate / SR), s1 = Math.sin(TAU * rate / SR), c2 = Math.cos(TAU * frate / SR), s2 = Math.sin(TAU * frate / SR);
    let a = Math.cos(c * 0.7), b = Math.sin(c * 0.7), u = Math.cos(c), v = Math.sin(c);
    for (let i = 0; i < T.n; i++) {
      const ta = a * c1 - b * s1; b = b * c1 + a * s1; a = ta; const tu = u * c2 - v * s2; v = v * c2 + u * s2; u = tu;
      const d = base + (depth * b + flutter * v) * k, p = i - d;
      if (p < 0) { ch[i] = 0; continue; } const j = p | 0, fr = p - j; ch[i] = src[j] + (src[Math.min(T.n - 1, j + 1)] - src[j]) * fr;
    }
  }
}
// our reverb: an 8-line feedback delay network (Hadamard mixing, damped lines) after four input diffusers and a
// pre-delay; size scales the lines (0.25 a stone room, 1 a hall, 1.6 a cathedral); t60 in s; damp the line low-pass
// (Hz: lower = darker tail); returns a wet track (the dry is left alone)
const LINES = [29.7, 37.1, 41.1, 43.7, 53.3, 59.9, 67.1, 73.7];
export function reverb(T, { size = 1, t60 = 3, damp = 4200, pre = 0.02, width = 1, mod = 0 } = {}) {
  const W = new Track(T.n / SR), n = T.n, N = 8;
  const len = LINES.map((ms, k) => Math.max(8, Math.round(ms * size * SR / 1000) + k)), gain = len.map(l => Math.pow(10, -3 * l / (t60 * SR)));
  const bufs = len.map(l => new Float32Array(l)), idx = new Int32Array(N), z = new Float64Array(N), da = Math.exp(-TAU * damp / SR);
  const dif = [4.7, 3.6, 12.7, 9.3].map(ms => new Float32Array(Math.max(4, Math.round(ms * Math.min(1.2, Math.max(0.4, size)) * SR / 1000)))), di = new Int32Array(4);
  const pd = Math.max(1, Math.round(pre * SR)), pbuf = new Float32Array(pd); let pi = 0;
  const o = new Float64Array(N), L = T.L, R = T.R, WL = W.L, WR = W.R, s8 = 1 / Math.sqrt(8);
  for (let i = 0; i < n; i++) {
    let x = pbuf[pi]; pbuf[pi] = (L[i] + R[i]) * 0.5; if (++pi === pd) pi = 0;
    for (let k = 0; k < 4; k++) { const b = dif[k], j = di[k], d = b[j], v = x + d * 0.6; b[j] = v; x = d - v * 0.6; di[k] = j + 1 === b.length ? 0 : j + 1; }
    for (let k = 0; k < N; k++) { const v = bufs[k][idx[k]]; z[k] = v * (1 - da) + z[k] * da; o[k] = z[k]; }
    // fast Walsh-Hadamard on o
    for (let h = 1; h < N; h <<= 1) for (let a = 0; a < N; a += h << 1) for (let b = a; b < a + h; b++) { const u = o[b], v = o[b + h]; o[b] = u + v; o[b + h] = u - v; }
    let yl = 0, yr = 0;
    for (let k = 0; k < N; k++) { const b = bufs[k], v = z[k]; b[idx[k]] = x + o[k] * s8 * gain[k]; if (++idx[k] === b.length) idx[k] = 0; if (k & 1) yr += v; else yl += v; }
    WL[i] = (yl + (yr - yl) * (1 - width) * 0.5) * 0.5; WR[i] = (yr + (yl - yr) * (1 - width) * 0.5) * 0.5;
  }
  void mod; return W;
}
const addTo = (T, W, g) => { for (let i = 0; i < T.n; i++) { T.L[i] += W.L[i] * g; T.R[i] += W.R[i] * g; } };
// the family's finish: a stone room and/or the hall, the hall's tail warped and crushed, a little saturation, dark
export function finish(T, o = {}) {
  if (o.hall) { const W = reverb(T, { size: o.hall.size ?? 1.5, t60: o.hall.t60 ?? 4, damp: o.hall.damp ?? 3200, pre: o.hall.pre ?? 0.035 });
    if (o.warp !== false) wow(W, o.warp || {}); if (o.crush !== false) crush(W, o.crush || { bits: 10, hold: 2, mix: 0.25 }); lowpass(W, o.hall.lp ?? 6000, 2); addTo(T, W, o.hall.mix ?? 0.5); }   // two poles after the crush: the grit stays dark
  if (o.room) { const W = reverb(T, { size: o.room.size ?? 0.22, t60: o.room.t60 ?? 0.4, damp: o.room.damp ?? 5200, pre: o.room.pre ?? 0.006 }); addTo(T, W, o.room.mix ?? 0.2); }
  if (o.dryCrush) crush(T, o.dryCrush);
  saturate(T, o.drive ?? 1.3);
  lowpass(T, o.lp ?? 9000);
  highpass(T, o.hp ?? 22);     // no DC, nothing under hearing
}
// peak-normalise to 1 and trim what falls under -72 dB at the end
export function seal(T) {
  let pk = 1e-9; for (const ch of [T.L, T.R]) for (let i = 0; i < T.n; i++) { const v = Math.abs(ch[i]); if (v > pk) pk = v; }
  const k = 1 / pk, th = 2.5e-4 * pk; let end = T.n; while (end > 1 && Math.abs(T.L[end - 1]) < th && Math.abs(T.R[end - 1]) < th) end--;
  end = Math.min(T.n, end + Math.round(0.02 * SR)); const f = Math.round(0.02 * SR);
  const out = { n: end, L: T.L.subarray(0, end), R: T.R.subarray(0, end), peak: pk };
  for (const ch of [out.L, out.R]) for (let i = 0; i < end; i++) ch[i] *= k * (i > end - f ? (end - i) / f : 1);
  return out;
}

// ---------------------------------------------------------------- the recipes
// small: a stone strike at f (the click family). big: the bloom. Each recipe (T, r, o) draws into T; spec: sec (the
// track before the tail), vol (voice gain, the UI bus caps at 0.6), big, vars (variants), key(o) (what changes the
// sound itself; rate(o) only repitches at playback), fx (finish options)
const ROOM = { size: 0.22, t60: 0.45, mix: 0.24 }, HINT = { size: 1.2, t60: 1.5, mix: 0.08, damp: 2600, lp: 4200 };
const strike = (T, t, f, g, kind = 'stone', dec = 0.045) => { plate(T, t, { f, g, dec, kind }); tone(T, { t, dur: 0.12, f: f * 0.5, f1: f * 0.38, w: 'sin', g: g * 0.5, att: 0.001, dec: 0.025 }); };
const bloomFx = (t60 = 4.2, mix = 0.55, extra = {}) => ({ hall: { size: 1.6, t60, mix, damp: 3000, lp: 5600 }, room: { size: 0.3, t60: 0.6, mix: 0.12 }, drive: 1.5, lp: 8000, ...extra });

export const MOMENTS = {
  // -- small: tactile and stony
  ui_click: { sec: 0.15, vol: 0.16, vars: 4, fx: { room: ROOM, hall: HINT, drive: 1.2 }, draw: (T, r) => strike(T, 0.002, 640 * (0.94 + r() * 0.12), 0.5) },
  click: { alias: 'ui_click' },
  ui_hover: { sec: 0.08, vol: 0.05, vars: 3, fx: { room: { ...ROOM, mix: 0.3 }, hall: { ...HINT, mix: 0.05 }, lp: 7000 }, draw: (T, r) => {
    noise(T, { t: 0.002, dur: 0.03, f: 2600 + r() * 600, q: 1.5, g: 0.35, att: 0.006, dec: 0.008, seed: (r() * 1e6) | 0 }); plate(T, 0.004, { f: 1320 * (0.96 + r() * 0.08), g: 0.12, dec: 0.02, kind: 'stone', grit: 0 }); } },
  ui_toggle: { sec: 0.3, vol: 0.16, vars: 2, key: (o) => (o.on ? 'on' : 'off'), fx: { room: ROOM, hall: HINT, drive: 1.3 }, draw: (T, r, o) => {
    if (o.on) { strike(T, 0.002, 560, 0.45, 'stone'); plate(T, 0.04, { f: 980 * (0.98 + r() * 0.04), g: 0.32, dec: 0.12, kind: 'iron' }); }
    else { plate(T, 0.002, { f: 760, g: 0.25, dec: 0.08, kind: 'iron' }); strike(T, 0.035, 410 * (0.98 + r() * 0.04), 0.45, 'stone'); } } },
  slot_pick: { sec: 0.12, vol: 0.12, vars: 3, rate: (o) => (UI_RATE[o.family] ?? 1), fx: { room: ROOM, hall: { ...HINT, mix: 0.04 } }, draw: (T, r) => {
    tone(T, { t: 0.002, dur: 0.07, f: 300 * (0.97 + r() * 0.06), f1: 360, w: 'tri', g: 0.4, att: 0.002, dec: 0.018 }); noise(T, { t: 0.001, dur: 0.03, f: 1500, q: 1, color: 'pink', g: 0.35, dec: 0.008, seed: (r() * 1e6) | 0 }); } },
  slot_place: { sec: 0.14, vol: 0.13, vars: 3, rate: (o) => (UI_RATE[o.family] ?? 1), fx: { room: ROOM, hall: { ...HINT, mix: 0.04 } }, draw: (T, r) => {
    strike(T, 0.002, 330 * (0.96 + r() * 0.08), 0.45, 'stone', 0.035); noise(T, { t: 0.001, dur: 0.05, type: 'lp', f: 700, q: 0.7, color: 'pink', g: 0.5, dec: 0.012, seed: (r() * 1e6) | 0 }); } },
  // a stone slab drawn open / set down
  ui_open: { sec: 0.3, vol: 0.15, vars: 2, fx: { room: { ...ROOM, mix: 0.3 }, hall: { ...HINT, mix: 0.1 } }, draw: (T, r) => {
    noise(T, { t: 0.0, dur: 0.16, type: 'bp', f: 500, f1: 1500, q: 1.1, color: 'pink', g: 0.45, att: 0.08, sh: 2, dec: 0.03, seed: (r() * 1e6) | 0 }); strike(T, 0.12, 470 * (0.97 + r() * 0.06), 0.45); } },
  ui_close: { sec: 0.3, vol: 0.15, vars: 2, fx: { room: { ...ROOM, mix: 0.3 }, hall: { ...HINT, mix: 0.1 } }, draw: (T, r) => {
    noise(T, { t: 0.0, dur: 0.1, type: 'bp', f: 1300, f1: 500, q: 1.1, color: 'pink', g: 0.35, att: 0.04, dec: 0.03, seed: (r() * 1e6) | 0 }); strike(T, 0.07, 360 * (0.97 + r() * 0.06), 0.5); tone(T, { t: 0.07, dur: 0.15, f: 95, f1: 70, g: 0.35, att: 0.002, dec: 0.04 }); } },
  // parchment: a dry rustle that lifts and a soft flap as the page lands
  page: { sec: 0.35, vol: 0.17, vars: 4, fx: { room: { ...ROOM, mix: 0.2 }, hall: { ...HINT, mix: 0.08 }, lp: 8000 }, draw: (T, r) => {
    const s = (r() * 1e6) | 0;
    noise(T, { t: 0.0, dur: 0.2, type: 'bp', f: 2400 + r() * 900, f1: 4200, q: 0.9, g: 0.5, att: 0.06, sh: 1.5, dec: 0.06, grains: [9, 0.02, 0.016], seed: s });
    noise(T, { t: 0.03, dur: 0.16, type: 'hp', f: 3000, q: 0.7, g: 0.12, att: 0.05, dec: 0.05, seed: s + 1 });
    noise(T, { t: 0.19 + r() * 0.03, dur: 0.07, type: 'lp', f: 650, q: 0.7, color: 'pink', g: 0.55, att: 0.004, dec: 0.018, seed: s + 2 }); } },
  // a book or a found note opened: the leather cover creaks, the pages flutter, a faint bell answers in the hall
  book_open: { sec: 0.9, vol: 0.2, vars: 2, fx: { room: { ...ROOM, mix: 0.22 }, hall: { size: 1.4, t60: 2.6, mix: 0.3, damp: 2800, lp: 5000 } }, draw: (T, r) => {
    const s = (r() * 1e6) | 0;
    tone(T, { t: 0, dur: 0.22, f: 82, f1: 70, w: 'saw', g: 0.18, att: 0.05, dec: 0.08, am: [34, 0.6] }); lowpass(T, 1400);
    strike(T, 0.18, 280, 0.35); noise(T, { t: 0.2, dur: 0.3, type: 'bp', f: 3000, q: 0.8, g: 0.35, att: 0.02, dec: 0.08, grains: [7, 0.035, 0.022], seed: s });
    bell(T, 0.3, { f: D5 * (r() < 0.5 ? 1 : semi(1, 7)), g: 0.05, dur: 1.8, strike: 0.2 }); } },
  // a letter: the wax seal cracks, the parchment unfolds, a low note under it (it is from someone)
  letter: { sec: 1, vol: 0.2, vars: 2, fx: { room: { ...ROOM, mix: 0.22 }, hall: { size: 1.4, t60: 2.8, mix: 0.32, damp: 2600, lp: 4800 } }, draw: (T, r) => {
    const s = (r() * 1e6) | 0;
    noise(T, { t: 0, dur: 0.012, type: 'hp', f: 2500, g: 0.6, dec: 0.003, seed: s }); tone(T, { t: 0.003, dur: 0.06, f: 520, f1: 300, w: 'sin', g: 0.25, dec: 0.015 });
    noise(T, { t: 0.08, dur: 0.45, type: 'bp', f: 1800, f1: 3600, q: 0.8, g: 0.4, att: 0.1, dec: 0.12, grains: [12, 0.035, 0.026], seed: s + 1 });
    tone(T, { t: 0.15, dur: 1.4, f: D3, w: 'tri', g: 0.07, att: 0.4, sh: 2, dec: 0.4 }); bell(T, 0.5, { f: semi(D5, 5), g: 0.035, dur: 1.6, strike: 0.1 }); } },
  // a toast: one small iron bell in the far hall
  toast: { sec: 0.6, vol: 0.12, vars: 3, fx: { room: ROOM, hall: { size: 1.4, t60: 2.4, mix: 0.35, damp: 3000, lp: 5000 } }, draw: (T, r) => {
    plate(T, 0.002, { f: semi(D6, [0, 7, 4][(r() * 3) | 0]) * 0.5, g: 0.35, dec: 0.25, kind: 'iron', grit: 0.4 }); strike(T, 0.002, 520, 0.2); } },
  // -- the level-up: three struck bells rising over a stone strike; every 5th a small bloom
  level: { sec: 1.4, vol: 0.3, vars: 2, key: (o) => ((o.size ?? 1) % 5 === 0 ? 'big' : 'small'), big: (o) => (o.size ?? 1) % 5 === 0,
    fx: (o) => ((o.size ?? 1) % 5 === 0 ? bloomFx(3.4, 0.45) : { room: { ...ROOM, mix: 0.18 }, hall: { size: 1.4, t60: 2.8, mix: 0.35, damp: 3000, lp: 5200 }, drive: 1.4 }),
    draw: (T, r, o) => {
      const big = (o.size ?? 1) % 5 === 0;
      strike(T, 0, 330, 0.5);
      [0, 4, 7].forEach((s, i) => { bell(T, 0.06 + i * 0.12, { f: semi(D5, s), g: 0.09, dur: 1.6, strike: 0.15, pan: (i - 1) * 0.35 }); });
      if (big) { tone(T, { t: 0.4, dur: 1.4, f: D6, g: 0.03, att: 0.05, dec: 0.4 }); choir(T, { t: 0.2, dur: 1.8, f: D4, notes: [0, 4, 7, 12], g: 0.12, att: 0.7, rel: 0.7, vowel: 'a', seed: 21 }); drone(T, { t: 0, dur: 2, f: D2, g: 0.12, att: 0.5, from: 1, to: 0, resolveAt: 0.6, resolve: 0.5 }); shimmer(T, { t: 0.5, span: 1.2, n: 5, g: 0.03 }); }
    } },
  // -- advancements: task (a small bloom), goal (bigger), challenge (heaven and hell in full)
  adv_task: { sec: 1.8, vol: 0.3, vars: 2, big: true, fx: bloomFx(3.2, 0.45), draw: (T, r) => {
    strike(T, 0, 300, 0.35); bell(T, 0.7, { f: D5, g: 0.08, dur: 2.2 });
    choir(T, { t: 0.05, dur: 1.7, f: D4, notes: [0, 7, 12], g: 0.17, att: 0.7, sh: 2, rel: 0.8, vowel: 'a', seed: 31 });
    drone(T, { t: 0, dur: 1.8, f: D2, g: 0.13, att: 0.4, from: 1, to: 0, resolveAt: 0.5, resolve: 0.5 }); shimmer(T, { t: 0.5, span: 1, n: 4, g: 0.025, seed: (r() * 99) | 0 }); } },
  adv_goal: { sec: 2.6, vol: 0.36, vars: 2, big: true, fx: bloomFx(3.8, 0.55), draw: (T, r) => {
    strike(T, 0, 260, 0.6); rumble(T, { t: 0, dur: 2.4, g: 0.16, att: 0.9 });
    drone(T, { t: 0, dur: 2.6, f: D2, g: 0.16, att: 0.9, sh: 2, from: 6, to: 7, resolveAt: 1.1, resolve: 0.6 });
    choir(T, { t: 0.1, dur: 2.5, f: D4, notes: [0, 5, 7, 12], to: [0, 4, 7, 12], toAt: 1.1, toDur: 0.5, g: 0.17, att: 1.2, sh: 2.2, rel: 1, vowel: 'a', seed: 41 });
    bell(T, 1.25, { f: D5, g: 0.08, dur: 2.6 }); bell(T, 1.27, { f: semi(D5, 7), g: 0.05, dur: 2.4, strike: 0.2 });
    shimmer(T, { t: 1.1, span: 1.4, n: 7, g: 0.03, seed: (r() * 99) | 0 }); air(T, { t: 0.4, dur: 2.2, g: 0.025, att: 1.1 }); } },
  adv_challenge: { sec: 3.4, vol: 0.4, vars: 1, big: true, fx: bloomFx(4.6, 0.6), draw: (T, r) => {
    strike(T, 0, 220, 0.6); strike(T, 0.002, 440, 0.25, 'iron', 0.12); rumble(T, { t: 0, dur: 3.2, g: 0.2, att: 1.4 });
    drone(T, { t: 0, dur: 3.4, f: D2, g: 0.18, att: 1.3, sh: 2.2, from: 1, to: 7, resolveAt: 1.6, resolve: 0.7, growl: [7.5, 0.5] });
    choir(T, { t: 0.1, dur: 3.3, f: D3, notes: [12, 17, 19, 24], to: [12, 16, 19, 24], toAt: 1.6, toDur: 0.6, g: 0.2, att: 1.6, sh: 2.4, rel: 1.2, vowel: 'a', seed: 51 });
    choir(T, { t: 0.2, dur: 3.2, f: D3, notes: [-12, -5], g: 0.1, att: 1.4, sh: 2, rel: 1.2, vowel: 'u', seed: 52 });
    bell(T, 1.75, { f: D4, g: 0.1, dur: 3.2 }); bell(T, 1.78, { f: semi(D5, 4), g: 0.05, dur: 2.8, strike: 0.2 });
    shimmer(T, { t: 1.6, span: 1.7, n: 9, g: 0.035, seed: (r() * 99) | 0 }); air(T, { t: 0.6, dur: 2.8, g: 0.03, att: 1.4 }); } },
  // a station's new name in the Book of Works: the anvil-bell (iron) and the stone, a rising fifth; higher tiers fuller
  tier: { sec: 2.3, vol: 0.34, vars: 1, big: true, key: (o) => String(Math.min(4, o.tier | 0)), fx: bloomFx(3.6, 0.5), draw: (T, r, o) => {
    const k = Math.min(4, o.tier | 0), root = semi(D4, [0, 2, 3, 5, 7][k]);
    strike(T, 0, 250, 0.55); plate(T, 0.003, { f: 523 * Math.pow(2, k / 24), g: 0.3, dec: 0.4, kind: 'iron' });
    choir(T, { t: 0.1, dur: 2.1, f: root, notes: [-12, 0, 7], to: [-12, 0, 12], toAt: 0.9, toDur: 0.4, g: 0.14 + k * 0.015, att: 0.9, sh: 2, rel: 0.9, vowel: 'o', seed: 61 + k });
    drone(T, { t: 0, dur: 2.2, f: semi(D2, [0, 2, 3, 5, 7][k]), g: 0.13, att: 0.7, from: 6, to: 7, resolveAt: 0.9, resolve: 0.4 });
    bell(T, 0.95, { f: root * 2, g: 0.07, dur: 2.2 }); if (k >= 2) shimmer(T, { t: 1, span: 1.1, n: 3 + k, g: 0.03, seed: 7 + k }); } },
  // a settlement pledges to you: an oath drone, a warm chord swelling, a bell tolled once far off
  pledge: { sec: 3, vol: 0.38, vars: 1, big: true, fx: bloomFx(4.4, 0.55), draw: (T) => {
    strike(T, 0, 200, 0.5); rumble(T, { t: 0, dur: 2.8, g: 0.15, att: 1.2 });
    drone(T, { t: 0, dur: 3, f: D2, g: 0.16, att: 1, sh: 2, from: 3, to: 4, resolveAt: 1.3, resolve: 0.6, growl: [6, 0.4] });
    choir(T, { t: 0.15, dur: 2.9, f: D4, notes: [-5, 0, 3, 7], to: [-5, 0, 4, 7], toAt: 1.3, toDur: 0.6, g: 0.18, att: 1.5, sh: 2.3, rel: 1.1, vowel: 'o', seed: 71 });
    bell(T, 1.5, { f: D3, g: 0.12, dur: 3.4 }); shimmer(T, { t: 1.6, span: 1.2, n: 5, g: 0.025, seed: 72 }); air(T, { t: 0.8, dur: 2, g: 0.02 }); } },
  unpledge: { sec: 2.2, vol: 0.3, vars: 1, big: true, fx: bloomFx(4, 0.5), draw: (T) => {
    strike(T, 0, 180, 0.45); drone(T, { t: 0, dur: 2.2, f: D2, g: 0.16, att: 0.6, from: 7, to: 6, resolveAt: 0.6, resolve: 0.9 });
    choir(T, { t: 0.05, dur: 2, f: D4, notes: [0, 3, 7], to: [-1, 3, 6], toAt: 0.6, toDur: 0.9, g: 0.13, att: 0.7, rel: 0.9, vowel: 'u', seed: 81 }); bell(T, 0.2, { f: semi(D3, -2), g: 0.08, dur: 2.6 }); } },
  // a kingdom: the biggest; two bells tolled, the full choir, the deep below resolving into the open fifth
  kingdom: { sec: 4, vol: 0.42, vars: 1, big: true, fx: bloomFx(5, 0.6), draw: (T) => {
    strike(T, 0, 180, 0.6); strike(T, 0.003, 360, 0.3, 'iron', 0.2); rumble(T, { t: 0, dur: 3.8, g: 0.22, att: 1.6 });
    drone(T, { t: 0, dur: 4, f: D2, g: 0.18, att: 1.5, sh: 2.3, from: 6, to: 7, resolveAt: 1.9, resolve: 0.8, growl: [6.5, 0.5] });
    choir(T, { t: 0.1, dur: 3.9, f: D3, notes: [12, 17, 19, 24, 28], to: [12, 16, 19, 24, 28], toAt: 1.9, toDur: 0.6, g: 0.22, att: 1.9, sh: 2.4, rel: 1.4, vowel: 'a', seed: 91 });
    choir(T, { t: 0.2, dur: 3.8, f: D3, notes: [-12, -5, 0], g: 0.11, att: 1.6, rel: 1.3, vowel: 'o', seed: 92 });
    bell(T, 2.0, { f: D3, g: 0.13, dur: 4 }); bell(T, 2.9, { f: semi(D3, 7), g: 0.1, dur: 3.5 }); shimmer(T, { t: 1.9, span: 2, n: 11, g: 0.035, seed: 93 }); air(T, { t: 0.8, dur: 3.2, g: 0.03, att: 1.6 }); } },
  // the first warlord omen: hell first (a tritone rumble rising from the deep), a cold bell, heaven only as frost
  omen: { sec: 4, vol: 0.4, vars: 1, big: true, fx: bloomFx(5.2, 0.62, { lp: 6500 }), draw: (T) => {
    rumble(T, { t: 0, dur: 3.9, g: 0.3, att: 2, f: D2 / 2 });
    drone(T, { t: 0, dur: 4, f: semi(D2, -2), g: 0.2, att: 1.8, sh: 2.4, from: 6, to: 7, resolveAt: 2.3, resolve: 1.0, growl: [5, 0.55], lp: 260 });
    choir(T, { t: 0.3, dur: 3.7, f: D3, notes: [-12, -6, 0], to: [-12, -5, 0], toAt: 2.3, toDur: 1, g: 0.16, att: 2, sh: 2.4, rel: 1.3, vowel: 'u', seed: 101 });
    choir(T, { t: 1.2, dur: 2.8, f: D4, notes: [12, 19], g: 0.06, att: 1.4, sh: 2, rel: 1.2, vowel: 'e', vib: [4.5, 18], seed: 102 });
    bell(T, 2.4, { f: semi(D2, 10), g: 0.14, dur: 4 }); shimmer(T, { t: 2.5, span: 1.4, n: 5, g: 0.02, f: D6, seed: 103 }); } },
  // a story chapter: heaven-leaning, a slow open-fifth choir and three bells
  chapter: { sec: 3, vol: 0.36, vars: 1, big: true, fx: bloomFx(4.4, 0.55), draw: (T) => {
    strike(T, 0, 240, 0.45); drone(T, { t: 0, dur: 3, f: D2, g: 0.12, att: 1.2, from: 5, to: 7, resolveAt: 1.2, resolve: 0.7 });
    choir(T, { t: 0.1, dur: 2.9, f: D4, notes: [0, 7, 12, 16], g: 0.16, att: 1.4, sh: 2.2, rel: 1.1, vowel: 'a', seed: 111 });
    [0, 7, 12].forEach((s, i) => bell(T, 0.9 + i * 0.35, { f: semi(D4, s), g: 0.07, dur: 2.6, pan: (i - 1) * 0.4 })); shimmer(T, { t: 1.3, span: 1.5, n: 6, g: 0.03, seed: 112 }); air(T, { t: 0.6, dur: 2.2, g: 0.025 }); } },
};
// slot thumps by what the thing is made of (as sfx.js UI_FAMILY_RATE)
const UI_RATE = { ores: 0.78, ingots: 0.8, gems: 1.15, coins: 1.2, keys: 1.25, books: 0.92, papers: 1.25, flowers: 1.2, seeds: 1.18, fibres: 1.15, food: 1, flasks: 1.2, arrows: 1.1, scraps: 0.9, block: 0.85, tool: 0.9 };
export const MOMENT_NAMES = Object.keys(MOMENTS);
export const isBig = (name, o = {}) => { const s = MOMENTS[MOMENTS[name]?.alias || name]; return !!s && (typeof s.big === 'function' ? s.big(o) : !!s.big); };

// render one moment variant: { n, L, R, peak, ms }
export function renderMoment(name, o = {}, k = 0) {
  const s = MOMENTS[MOMENTS[name]?.alias || name]; if (!s) return null;
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const fx = typeof s.fx === 'function' ? s.fx(o) : s.fx || {}, tail = fx.hall ? Math.min(5.5, (fx.hall.t60 ?? 4) * 1.05) : fx.room ? 0.6 : 0.1;
  const T = new Track(s.sec + tail), r = rng(1 + k * 977 + name.length * 31);
  s.draw(T, r, o); finish(T, fx);
  const out = seal(T); out.ms = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0; return out;
}

// the title screen: a 24 s seamless loop, very low: a drone in D with its fifth and a sub, a breath of wind, two slow
// choir swells (one dark and one light), two far bell tolls and a few frost pings, all in the cathedral
export const TITLE = { sec: 24, vol: 0.2, fadeIn: 4, fadeOut: 2.5 };
export function renderTitle() {
  const P = TITLE.sec, q = (f) => Math.round(f * P) / P;   // whole cycles per loop: no seam
  const T = new Track(P + 6);
  tone(T, { t: 0, dur: P, f: q(D2), w: 'saw', g: 0.06, loop: true, am: [q(1 / 6), 0.5] });
  tone(T, { t: 0, dur: P, f: q(D2 / 2), w: 'sin', g: 0.09, loop: true });
  tone(T, { t: 0, dur: P, f: q(D2 * 1.5), w: 'tri', g: 0.035, loop: true, am: [q(1 / 8), 0.7] });
  lowpass(T, 420, 2);
  choir(T, { t: 2, dur: 9, f: D3, notes: [0, 7, 12], g: 0.07, att: 4, sh: 2, rel: 4, vowel: 'o', seed: 201 });
  choir(T, { t: 13, dur: 9, f: D3, notes: [10, 14, 17], to: [9, 14, 16], toAt: 5, toDur: 2, g: 0.055, att: 4, sh: 2, rel: 3.5, vowel: 'a', seed: 202 });
  bell(T, 0.8, { f: D3, g: 0.06, dur: 5, strike: 0.15 }); bell(T, 12.6, { f: semi(D2, 7), g: 0.07, dur: 5, strike: 0.15 });
  shimmer(T, { t: 7, span: 3, n: 3, g: 0.012, seed: 203 }); shimmer(T, { t: 19, span: 2, n: 2, g: 0.01, seed: 204 });
  // the wind: its own track, crossfaded round the loop point
  const Wn = new Track(P + 1); noise(Wn, { t: 0, dur: P + 1, color: 'pink', type: 'bp', f: 380, q: 0.6, g: 0.05, att: 0.01, hold: P + 1, seed: 205 });
  const X = SR; for (let i = 0; i < Wn.n; i++) { const m = 0.55 + 0.45 * Math.sin(TAU * i / (SR * 12)); Wn.L[i] *= m; Wn.R[i] *= m; }
  const N = Math.round(P * SR);
  for (let i = 0; i < X; i++) { const a = Math.sin(Math.PI / 2 * i / X), b = Math.cos(Math.PI / 2 * i / X); Wn.L[i] = Wn.L[i] * a + Wn.L[N + i] * b; Wn.R[i] = Wn.R[i] * a + Wn.R[N + i] * b; }
  for (let i = 0; i < N; i++) { T.L[i] += Wn.L[i]; T.R[i] += Wn.R[i]; }
  finish(T, { hall: { size: 1.7, t60: 5, mix: 0.7, damp: 2600, lp: 4800 }, warp: { depth: 2.2, rate: q(0.25), flutter: 0.15, frate: q(5.5) }, drive: 1.3, lp: 6500 });
  // fold everything past the loop back onto its start (the tails of the last swell and the hall)
  for (let i = N; i < T.n; i++) { T.L[i - N] += T.L[i]; T.R[i - N] += T.R[i]; }
  let pk = 1e-9; for (let i = 0; i < N; i++) pk = Math.max(pk, Math.abs(T.L[i]), Math.abs(T.R[i]));
  const L = T.L.slice(0, N), R = T.R.slice(0, N); for (let i = 0; i < N; i++) { L[i] /= pk; R[i] /= pk; }
  return { n: N, L, R, peak: pk };
}

// the synth worker's entry (src/synthworker.js, job.kind 'moment'): a buffer-like from its context
export function momentBuffer(ctx, job) { const out = job.name === 'title' ? renderTitle() : renderMoment(job.name, job.o || {}, job.k | 0); return out ? toBuffer(ctx, out) : null; }
function toBuffer(ctx, out) { const b = ctx.createBuffer(2, out.n, SR); b.getChannelData(0).set(out.L); b.getChannelData(1).set(out.R); return b; }
const PENDING = Symbol('rendering');

// ---------------------------------------------------------------- the player (one per Audio)
const HOVER_SEL = 'button, .btn, .ench-btn, .ctab, .sort-btn, .pile-pg, .book-btn, .creative-btn, .title-hardcore, .trade-row, .beacon-fx, .crumb';
export class Moments {
  constructor(A) { this.A = A; this.cache = new Map(); this.lastBig = -9; this.lastToast = -9; this.title = null; this.omenHeard = false; this.warmQ = null; this.stats = { renders: 0, ms: 0 }; }
  // the AudioBuffer for a variant: cached; in the browser rendered in the synth worker (null until it is back, the old
  // sound plays meanwhile), in node rendered here
  buffer(name, o = {}, k = 0) {
    const s = MOMENTS[name], key = name + '|' + (s.key ? s.key(o) : '') + '|' + k;
    const b = this.cache.get(key); if (b) return b === PENDING ? null : b;
    const c = this.A.ctx;
    if (asyncRenders()) { this.cache.set(key, PENDING); requestRender(c, { kind: 'moment', name, o: { size: o.size, on: o.on, tier: o.tier }, k }, (buf) => { if (buf) { this.stats.renders++; this.cache.set(key, buf); } else this.cache.delete(key); }); return null; }
    const out = renderMoment(name, o, k); if (!out) return null;
    this.stats.renders++; this.stats.ms += out.ms;
    const nb = toBuffer(c, out); this.cache.set(key, nb); return nb;
  }
  // true when handled (also when the voice was dropped: nothing else should play in its place)
  play(name, o = {}) {
    const A = this.A; if (!A.ctx) return false;
    const nm = MOMENTS[name]?.alias || name, s = MOMENTS[nm]; if (!s) return false;
    const now = A.ctx.currentTime, big = isBig(nm, o);
    if (nm === 'toast' && (now - this.lastToast < 0.6 || now - this.lastBig < 1.5)) return true;   // never a toast chime on top of a bloom
    const k = (Math.random() * (s.vars || 1)) | 0, buf = this.buffer(nm, o, k); if (!buf) return false;
    let vol = s.vol;
    if (big) { this.lastBig = now; if ((A.duckUntil || 0) > now || (A.horror?.fear || 0) > 0.5) vol *= 0.5; }   // a fight on: the bloom stays under the danger
    if (nm === 'toast') this.lastToast = now;
    const v = A.voice(2, null, 0, vol, 'ui'); if (!v) return true;
    const rate = (s.rate ? s.rate(o) : 1) * (big ? 0.985 + Math.random() * 0.03 : 0.97 + Math.random() * 0.06);
    A.sample(v, v.t, buf, { rate, g: 1 }); A.done(v);
    return true;
  }
  // warm the cache in idle time, small ones first (browser only)
  warm(game) {
    if (this.warmQ || typeof document === 'undefined') return;
    const q = this.warmQ = [];
    for (const n of MOMENT_NAMES) { const s = MOMENTS[n]; if (s.alias || s.key) continue; if (!s.big) for (let k = 0; k < (s.vars || 1); k++) q.push([n, {}, k]); }
    q.push(['level', { size: 1 }, 0], ['ui_toggle', { on: true }, 0], ['ui_toggle', { on: false }, 0], ['adv_task', {}, 0], ['adv_goal', {}, 0], ['level', { size: 5 }, 0], ['tier', { tier: 0 }, 0], ['tier', { tier: 1 }, 0], ['adv_challenge', {}, 0], ['chapter', {}, 0], ['pledge', {}, 0]);
    // with the worker every render is off the main thread: ask for them all after a moment; without it (a broken
    // worker: asyncRenders stays true and nothing renders), one per idle slot
    const step = () => {
      const it = q.shift(); if (!it || !this.A.ctx) return;
      try { this.buffer(it[0], it[1], it[2]); } catch (e) { this.A.initErrors?.push('moments: ' + (e?.message || e)); }
      const g = game || this.A.game || globalThis.game;
      setTimeout(() => (g?.idle ? g.idle(step, 'audio-moments') : step()), 40);
    };
    setTimeout(step, 1500);
  }
  // once a second (audio watchdog): the title screen ambience in and out
  tick(game) {
    const A = this.A, c = A.ctx; if (!c || (c.state && c.state !== 'running')) return;
    const on = !!game?.ui?.screen?.titleScreen, now = c.currentTime, T = this.title;
    if (on && !T) {
      const b = this.titleBuf(); if (!b || !A.bedAlloc(2)) return;
      const src = A.mk('src'), g = A.mk('gain'); src.buffer = b; src.loop = true; g.gain.value = 0.0001;
      g.gain.setValueAtTime(0.0001, now); g.gain.linearRampToValueAtTime(TITLE.vol * (A.BUS?.ui ?? 1), now + TITLE.fadeIn);
      src.connect(g); g.connect(A.uiBus); src.start(now);
      this.title = { src, g };
    } else if (!on && T && !T.out) {
      T.out = true; T.g.gain.cancelScheduledValues?.(now); T.g.gain.setTargetAtTime(0.0001, now, TITLE.fadeOut / 4);
      try { T.src.stop(now + TITLE.fadeOut + 0.5); } catch {}
      setTimeout(() => { try { T.g.disconnect(); } catch {} A.bedFree(2); if (this.title === T) { this.title = null; this.cache.delete('title'); } }, (TITLE.fadeOut + 0.7) * 1000);
    }
  }
  titleBuf() {
    const t = this.cache.get('title'); if (t) return t === PENDING ? null : t;
    if (asyncRenders()) { this.cache.set('title', PENDING); requestRender(this.A.ctx, { kind: 'moment', name: 'title' }, (buf) => { if (buf) this.cache.set('title', buf); else this.cache.delete('title'); }); return null; }
    const b = toBuffer(this.A.ctx, renderTitle()); this.cache.set('title', b); return b;
  }
  // the game's hooks that are not a play name: toasts, button hovers, standing and the first omen
  attach(game) {
    if (this.attachedTo === game) return; this.attachedTo = game;   // once per game: the title attaches early (ui.title), audio.attach again later
    const A = this.A, ui = game.ui;
    if (ui?.toast && !ui.toast.audioWrapped) { const f = ui.toast; const w = function (msg, cls) { try { A.sfx('toast', {}); } catch {} return f.call(this, msg, cls); }; w.audioWrapped = true; ui.toast = w; }
    const ev = game.events;
    ev?.on?.('standing', (kind) => { if (kind === 'pledge' || kind === 'kingdom' || kind === 'unpledge') A.sfx(kind, {}); });
    ev?.on?.('realm', (kind) => { if (kind === 'omen' && !this.omenHeard) { this.omenHeard = true; A.sfx('omen', {}); } });
    const d = globalThis.document;
    if (d?.addEventListener && !this.hoverOn) {
      this.hoverOn = true; let last = null, at = 0;
      d.addEventListener('pointerover', (e) => {
        if (e.pointerType && e.pointerType !== 'mouse') return;
        const el = e.target?.closest?.(HOVER_SEL); if (el === last) return; last = el; if (!el || el.disabled) return;
        const t = performance.now(); if (t - at < 70) return; at = t; A.sfx('ui_hover', {});
      }, true);
    }
  }
}
