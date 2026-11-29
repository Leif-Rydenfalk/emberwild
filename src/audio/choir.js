// The heavenly choir of the callers (audio/callers.js; Leif 2026-11-29: "certain structures should call to you, with
// a heavenly harmony"). Every calling place has its own chord loop, seeded by the site, so places are known by ear:
//   chordSpec(seed, family)   the design: a mode (lydian for the magical, mixolydian / dorian / ionian for shrines and
//                             temples, aeolian / dorian for relics), a root, a slow modal progression of 4 chords (no
//                             V-I cadences, no diminished chords), voice-led four-part choir (bass, tenor, alto,
//                             soprano) over a quiet root pedal, vowels per voice, the chord length (7-10.5 s)
//   renderChoirSteps(ctx, spec)  a generator that synthesizes the seamless stereo loop in small steps (~3 ms each, run
//                             in game.idle; no samples, no files): each voice is three singers on a formant wavetable
//                             (ah / oh / oo, band-limited to its pitch), detuned a few cents, each with its own slow
//                             vibrato and breath; chords cross-fade over ~4 s; a high shimmer (the chord three octaves
//                             up, twinkling at loop-periodic rates); a diffuse built-in hall (Schroeder, run twice round
//                             the loop so the tail wraps without a seam). 16 kHz stereo, ~28-42 s, ~3-5 MB a loop.
// Pure but for ctx.createBuffer; tested in test/callers.test.mjs.
export const MODES = {
  ionian: [0, 2, 4, 5, 7, 9, 11], lydian: [0, 2, 4, 6, 7, 9, 11], mixolydian: [0, 2, 4, 5, 7, 9, 10],
  dorian: [0, 2, 3, 5, 7, 9, 10], aeolian: [0, 2, 3, 5, 7, 8, 10],
};
// modal progressions as scale degrees (0-based): plagal, modal and stepwise moves, never the pop I-V-vi-IV
export const PROGS = {
  ionian: [[0, 3, 0, 5], [0, 5, 3, 0], [0, 1, 3, 0], [0, 3, 5, 3]],
  lydian: [[0, 1, 0, 4], [0, 1, 5, 1], [0, 4, 1, 0], [0, 5, 1, 4]],
  mixolydian: [[0, 6, 3, 0], [0, 6, 0, 3], [0, 3, 6, 4]],
  dorian: [[0, 3, 0, 6], [0, 3, 2, 3], [0, 6, 3, 2]],
  aeolian: [[0, 5, 6, 0], [0, 5, 3, 6], [0, 6, 5, 3]],
};
export const FAMILY_MODES = {
  sacred: ['mixolydian', 'dorian', 'ionian', 'mixolydian'],
  arcane: ['lydian', 'lydian', 'ionian', 'dorian'],
  relic: ['aeolian', 'dorian', 'aeolian'],
  light: ['lydian', 'ionian'],
  beacon: ['lydian', 'mixolydian', 'ionian'],
};
// formants of the soft choir vowels: centre Hz, bandwidth Hz, level
export const VOWELS = {
  ah: [[730, 90, 1], [1090, 110, 0.5], [2440, 160, 0.22]],
  oh: [[570, 80, 1], [840, 90, 0.45], [2410, 160, 0.16]],
  oo: [[300, 60, 1], [870, 90, 0.3], [2240, 160, 0.08]],
};
const VOWEL_SETS = [['oh', 'ah', 'ah', 'oo'], ['ah', 'oo', 'ah', 'oo'], ['oh', 'oh', 'ah', 'ah'], ['oo', 'ah', 'oh', 'oo']];
// the four parts in semitones from the root (the root is a low male voice, ~82-156 Hz)
export const RANGES = [[-7, 7], [3, 16], [10, 22], [15, 28]];
const AMP = [0.75, 0.6, 0.6, 0.5];          // bass, tenor, alto, soprano (per part, split over its singers)

export function prng(seed) {
  let a = (seed | 0) ^ 0x6d2b79f5;
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
export function seedOf(...parts) {
  let h = 2166136261;
  for (const p of parts) { const s = String(p); for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } h ^= 0x2c; }
  return h | 0;
}
// a stacked-third triad on degree deg of the mode, in semitones from the root; a diminished fifth is made perfect
export function triad(mode, deg) {
  const at = (k) => mode[k % 7] + 12 * Math.floor(k / 7);
  const t = [at(deg), at(deg + 2), at(deg + 4)];
  if (t[2] - t[0] !== 7) t[2] = t[0] + 7;
  return t;
}
// four parts through the chords, each part moving to the nearest chord tone in its range, the upper three covering
// the triad's three pitch classes where they can, no crossing
export function voiceLead(chords) {
  const out = [[], [], [], []], prev = [0, 9, 16, 22];
  const mod = (n) => ((n % 12) + 12) % 12;
  for (const ch of chords) {
    const pcs = ch.map(mod), root = pcs[0];
    const cands = (lo, hi, ok) => { const c = []; for (let n = lo; n <= hi; n++) if (ok(mod(n))) c.push(n); return c; };
    const near = (c, p) => c.reduce((b, n) => (b === null || Math.abs(n - p) < Math.abs(b - p) ? n : b), null);
    const b = near(cands(RANGES[0][0], RANGES[0][1], (pc) => pc === root), prev[0]);
    const used = new Set();
    const pick = (v, hi) => {
      const [lo, h] = RANGES[v], top = Math.min(h, hi);
      const all = cands(lo, top, (pc) => pcs.includes(pc)), fresh = all.filter((n) => !used.has(mod(n)));
      let n = fresh.length ? near(fresh, prev[v]) : null;
      if (n === null || Math.abs(n - prev[v]) > 5) n = all.length ? near(all, prev[v]) : Math.min(top, Math.max(lo, prev[v]));   // a doubled tone beats a leap
      used.add(mod(n)); return n;
    };
    const s = pick(3, 99), a = pick(2, s - 1), t = pick(1, a - 1);
    const v = [b, t, a, s];
    for (let k = 0; k < 4; k++) { out[k].push(v[k]); prev[k] = v[k]; }
  }
  return out;
}
// the whole design of one place's harmony, deterministic from its seed
export function chordSpec(seed, family = 'sacred') {
  const rnd = prng(seed), pickOf = (a) => a[Math.floor(rnd() * a.length) % a.length];
  const fam = FAMILY_MODES[family] ? family : 'sacred';
  const mode = pickOf(FAMILY_MODES[fam]), prog = pickOf(PROGS[mode]);
  const rootSemi = Math.floor(rnd() * 12) - 5;                 // E2 .. D#3 (A2 = 110 Hz is 0)
  const root = 110 * Math.pow(2, rootSemi / 12);
  const seg = 7 + rnd() * 3.5;
  const chords = prog.map((d) => triad(MODES[mode], d));
  return { seed, family: fam, mode, prog, rootSemi, root, seg, chords, voices: voiceLead(chords), vowels: pickOf(VOWEL_SETS), shimmer: 0.6 + rnd() * 0.4 };
}

// one period of a vowel at pitch f0 (harmonics up to 4.8 kHz and under Nyquist), peak 1; summed from a sine table
// (integer harmonic steps through one period: no Math.sin per sample)
const TBL = 1024, SIN = new Float32Array(TBL);
for (let i = 0; i < TBL; i++) SIN[i] = Math.sin(2 * Math.PI * i / TBL);
export function vowelTable(f0, vowel, sr, rnd = Math.random) {
  const F = VOWELS[vowel] || VOWELS.ah, t = new Float32Array(TBL + 1);
  const maxH = Math.max(1, Math.floor(Math.min(4800, sr * 0.45) / f0));
  for (let h = 1; h <= maxH; h++) {
    const f = f0 * h; let a = 0.015;
    for (const [c, bw, lv] of F) a += lv / (1 + ((f - c) / bw) ** 2);
    a /= Math.sqrt(h);
    if (a < 0.004) continue;
    const off = (rnd() * TBL) | 0;
    for (let i = 0, p = off; i < TBL; i++, p = (p + h) & (TBL - 1)) t[i] += a * SIN[p];
  }
  let pk = 0; for (let i = 0; i < TBL; i++) pk = Math.max(pk, Math.abs(t[i]));
  if (pk > 0) for (let i = 0; i < TBL; i++) t[i] /= pk;
  t[TBL] = t[0];
  return t;
}
const sinT = (x) => SIN[((x * TBL / 6.283185) | 0) & (TBL - 1)];      // a cheap sine for control-rate wobbles
// the raised-cosine edge of a chord's span (j samples in, xn samples of fade)
const edge = (j, span, xn) => j < xn ? 0.5 - 0.5 * Math.cos(Math.PI * j / xn) : j > span - xn ? 0.5 - 0.5 * Math.cos(Math.PI * (span - j) / xn) : 1;

export const SR = 16000;
const BLK = 64;                    // control block: vibrato, breath and fades move every 4 ms
// the loop in steps: yields after every ~budget sample-writes (~1-2 ms), returns the AudioBuffer
export function* renderChoirSteps(ctx, spec, { sr = SR, budget = 24000 } = {}) {
  const K = spec.chords.length, L = spec.seg * K, n = Math.max(BLK, Math.round(L * sr));
  const buf = ctx.createBuffer(2, n, sr), outL = buf.getChannelData(0), outR = buf.getChannelData(1), Lt = n / sr;   // rendered in place
  const xf = Math.min(4, spec.seg * 0.45), rnd = prng(spec.seed ^ 0x9e3779b9);
  let work = 0;
  // the choir: every part of every chord, three singers each (the bass two)
  for (let k = 0; k < K; k++) {
    const i0 = Math.round((k * spec.seg - xf) * sr), i1 = Math.round(((k + 1) * spec.seg + xf) * sr), span = i1 - i0, xn = xf * sr;
    for (let v = 0; v < 4; v++) {
      const f0 = spec.root * Math.pow(2, spec.voices[v][k] / 12), tbl = vowelTable(f0, spec.vowels[v], sr, rnd), sing = v === 0 ? 2 : 3;
      yield;
      for (let s = 0; s < sing; s++) {
        const det = Math.pow(2, ((s - (sing - 1) / 2) * 7 + (rnd() - 0.5) * 3) / 1200), base = f0 * det * TBL / sr;
        const pan = (v - 1.5) * 0.18 + (s - 1) * 0.3 + (rnd() - 0.5) * 0.1, gl = Math.cos((pan + 1) * Math.PI / 4), gr = Math.sin((pan + 1) * Math.PI / 4);
        const vw = 6.283185 * (4.2 + rnd() * 1.3) / sr, vd = 0.0022 + rnd() * 0.0016, vp = rnd() * 6.28, bw = 6.283185 / (5 + rnd() * 4) / sr, bp = rnd() * 6.28;
        const amp = AMP[v] / sing;
        let ph = rnd() * TBL, idx = ((i0 % n) + n) % n;
        for (let j = 0; j < span; j += BLK) {
          const t = i0 + j, inc = base * (1 + vd * sinT(vw * t + vp)), g = amp * edge(j, span, xn) * (0.82 + 0.18 * sinT(bw * t + bp)), gL = g * gl, gR = g * gr;
          const m = Math.min(BLK, span - j);
          for (let q = 0; q < m; q++) {
            ph += inc; if (ph >= TBL) ph -= TBL;
            const pi = ph | 0, x = tbl[pi] + (tbl[pi + 1] - tbl[pi]) * (ph - pi);
            outL[idx] += x * gL; outR[idx] += x * gR;
            if (++idx === n) idx = 0;
          }
          work += m; if (work >= budget) { work = 0; yield; }
        }
      }
    }
  }
  // the pedal: half the root, a soft 'oo', the whole loop round (tuned to a whole number of cycles per loop)
  {
    const f = Math.round(spec.root / 2 * Lt) / Lt, tbl = vowelTable(spec.root / 2, 'oo', sr, rnd), inc = f * TBL / sr;
    let ph = 0;
    for (let i = 0; i < n; i++) {
      ph += inc; if (ph >= TBL) ph -= TBL;
      const pi = ph | 0, x = (tbl[pi] + (tbl[pi + 1] - tbl[pi]) * (ph - pi)) * 0.22;
      outL[i] += x; outR[i] += x;
      if (++work >= budget) { work = 0; yield; }
    }
  }
  // the shimmer: the chord three octaves up as pure tones, each twinkling at a loop-periodic rate
  for (let k = 0; k < K; k++) {
    const i0 = Math.round((k * spec.seg - xf) * sr), i1 = Math.round(((k + 1) * spec.seg + xf) * sr), span = i1 - i0, xn = xf * sr;
    for (const semi of spec.chords[k]) {
      const f = spec.root * Math.pow(2, (semi + 36) / 12); if (f > sr * 0.42) continue;
      const tw = 6.283185 * Math.max(1, Math.round((0.12 + rnd() * 0.2) * Lt)) / Lt / sr, tp = rnd() * 6.28, pan = (rnd() - 0.5) * 1.4;
      const gl = Math.cos((pan + 1) * Math.PI / 4), gr = Math.sin((pan + 1) * Math.PI / 4), inc = f * TBL / sr, a0 = 0.05 * spec.shimmer;
      let ph = rnd() * TBL, idx = ((i0 % n) + n) % n;
      for (let j = 0; j < span; j += BLK) {
        const s = 0.5 + 0.5 * sinT(tw * (i0 + j) + tp), g = a0 * edge(j, span, xn) * s * s * s, gL = g * gl, gR = g * gr, m = Math.min(BLK, span - j);
        for (let q = 0; q < m; q++) {
          ph += inc; if (ph >= TBL) ph -= TBL;
          const x = SIN[ph | 0]; outL[idx] += x * gL; outR[idx] += x * gR;
          if (++idx === n) idx = 0;
        }
        work += m; if (work >= budget) { work = 0; yield; }
      }
    }
  }
  // the hall: 4 damped combs + 2 allpasses per side, run twice round the loop (the second pass keeps the wrapped tail)
  {
    const combs = [1557, 1617, 1491, 1422].map((d) => Math.round(d * sr / 44100)), aps = [225, 556].map((d) => Math.round(d * sr / 44100));
    for (const [src, sp] of [[outL, 0], [outR, 23]]) {
      const cb = combs.map((d) => new Float32Array(d + sp)), ci = [0, 0, 0, 0], cf = [0, 0, 0, 0];
      const ab = aps.map((d) => new Float32Array(d + sp)), ai = [0, 0];
      const [c0, c1, c2, c3] = cb, [a0, a1] = ab;
      for (let pass = 0; pass < 2; pass++) for (let i = 0; i < n; i++) {
        const x = src[i] * 0.2; let y = 0, o;
        o = c0[ci[0]]; cf[0] = o * 0.6 + cf[0] * 0.4; c0[ci[0]] = x + cf[0] * 0.9; if (++ci[0] === c0.length) ci[0] = 0; y += o;
        o = c1[ci[1]]; cf[1] = o * 0.6 + cf[1] * 0.4; c1[ci[1]] = x + cf[1] * 0.9; if (++ci[1] === c1.length) ci[1] = 0; y += o;
        o = c2[ci[2]]; cf[2] = o * 0.6 + cf[2] * 0.4; c2[ci[2]] = x + cf[2] * 0.9; if (++ci[2] === c2.length) ci[2] = 0; y += o;
        o = c3[ci[3]]; cf[3] = o * 0.6 + cf[3] * 0.4; c3[ci[3]] = x + cf[3] * 0.9; if (++ci[3] === c3.length) ci[3] = 0; y += o;
        o = a0[ai[0]]; let z = y + o * 0.5; a0[ai[0]] = z; if (++ai[0] === a0.length) ai[0] = 0; y = o - z * 0.5;
        o = a1[ai[1]]; z = y + o * 0.5; a1[ai[1]] = z; if (++ai[1] === a1.length) ai[1] = 0; y = o - z * 0.5;
        if (pass === 1) src[i] = src[i] * 0.75 + y * 0.55;      // (src[i] was read above: the mix goes in place)
        if (++work >= budget * 3) { work = 0; yield; }
      }
    }
  }
  let pk = 0;
  for (let i = 0; i < n; i++) { const a = Math.abs(outL[i]), b = Math.abs(outR[i]); if (a > pk) pk = a; if (b > pk) pk = b; if (++work >= budget * 4) { work = 0; yield; } }
  const g = pk > 0 ? 0.6 / pk : 1;
  for (let i = 0; i < n; i++) { outL[i] *= g; outR[i] *= g; if (++work >= budget * 4) { work = 0; yield; } }
  buf.choir = { mode: spec.mode, seed: spec.seed, seconds: Lt };
  return buf;
}
// all at once (tests, offline reels)
export function renderChoir(ctx, spec, o) { const it = renderChoirSteps(ctx, spec, o); for (;;) { const r = it.next(); if (r.done) return r.value; } }
