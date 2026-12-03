// Physical-model foley: wood breaking and a crossbow's mechanics. Pure functions: (sampleRate, seed) -> Float32Array mono.
// Leif 2026-11-28: "make better sounds crossbows by simulating the mechancis of a crossbow and the hybrid reverb anc
// convulution profile of a crossbow + dstorsion" and "they are not sound effects and the sound of breaking wood. at all."
// So nothing here is a tone with an envelope: every sound is struck bodies. Impacts (impulses, noise bursts, stick-slip
// pulses) excite resonators tuned like wood or steel, the string is a plucked-string loop, and the mix runs through a
// short body response and soft saturation. The game's room reverb is applied by the caller, not here.

function rng(seed) { let s = (seed >>> 0) || 1; return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; }; }

// body = list of [hz, decaySeconds, gain]; adds the struck response of `exc` (at sample `at`) into `out`
function strike(out, sr, at, exc, body, amp = 1, detune = 1) {
  for (const [hz, dec, g] of body) {
    const f = hz * detune; if (f >= sr * 0.45) continue;
    const r = Math.exp(-1 / (dec * sr)), w = 2 * Math.PI * f / sr, a1 = 2 * r * Math.cos(w), a2 = -r * r, norm = Math.sin(w) * g * amp;
    const len = Math.min(out.length - at, exc.length + Math.ceil(dec * 7 * sr));
    let y1 = 0, y2 = 0;
    for (let i = 0; i < len; i++) { const y = (i < exc.length ? exc[i] : 0) + a1 * y1 + a2 * y2; y2 = y1; y1 = y; out[at + i] += y * norm; }
  }
}
// a hit: a very short noise burst with a fast decay (hardness = how short)
function click(sr, R, seconds) { const n = Math.max(2, Math.floor(seconds * sr)), e = new Float32Array(n); for (let i = 0; i < n; i++) e[i] = (R() * 2 - 1) * Math.pow(1 - i / n, 2); e[0] += 1; return e; }
// band-limited noise swept from f0 to f1 (state-variable filter), with a given envelope(0..1)
function sweptNoise(out, sr, R, at, seconds, f0, f1, q, amp, env) {
  const n = Math.min(out.length - at, Math.floor(seconds * sr)); let low = 0, band = 0;
  for (let i = 0; i < n; i++) {
    const k = i / n, f = f0 * Math.pow(f1 / f0, k), F = 2 * Math.sin(Math.PI * Math.min(f, sr / 6) / sr);
    low += F * band; const high = (R() * 2 - 1) - low - band / q; band += F * high;
    out[at + i] += band * amp * env(k);
  }
}
function finish(buf, sr, drive, peak = 0.9) {
  let dc = 0, prev = 0;
  for (let i = 0; i < buf.length; i++) { const x = buf[i]; dc = x - prev + 0.995 * dc; prev = x; buf[i] = dc; }   // DC out
  let max = 1e-9; for (const x of buf) max = Math.max(max, Math.abs(x));
  const k = drive, t = Math.tanh(k);
  for (let i = 0; i < buf.length; i++) buf[i] = Math.tanh(k * buf[i] / max) / t * peak;                            // soft saturation
  const fade = Math.floor(0.01 * sr); for (let i = 0; i < fade; i++) buf[buf.length - 1 - i] *= i / fade;
  return buf;
}

// dry plank / log modes: low, inharmonic, heavily damped (wood rings for tens of milliseconds, not seconds)
const LOG = [[142, 0.075, 1.0], [317, 0.055, 0.85], [586, 0.038, 0.7], [953, 0.026, 0.55], [1610, 0.016, 0.42], [2730, 0.009, 0.3], [4300, 0.005, 0.18]];
const SPLINTER = [[1180, 0.009, 0.8], [2240, 0.006, 1.0], [3650, 0.004, 0.8], [5900, 0.003, 0.5]];
const STEEL = [[2210, 0.045, 0.7], [3740, 0.03, 1.0], [5880, 0.018, 0.7], [8300, 0.01, 0.4]];
const STOCK = [[96, 0.09, 1.0], [238, 0.06, 0.8], [512, 0.035, 0.55], [1040, 0.018, 0.35]];

/** Wood giving way: fibres creak and tick, the grain snaps, splinters tear, pieces drop. size 0.5 (twig-like) .. 2 (trunk). */
export function woodBreak(sr = 44100, seed = 1, { size = 1 } = {}) {
  const R = rng(seed * 2654435761), out = new Float32Array(Math.floor(sr * (0.62 + 0.18 * size))), low = 1 / Math.pow(size, 0.6);
  // 1. the strain: stick-slip ticks that speed up into the failure
  let t = 0.002;
  for (let gap = 0.016; t < 0.07; gap *= 0.78, t += Math.max(0.003, gap * (0.7 + 0.6 * R()))) strike(out, sr, Math.floor(t * sr), click(sr, R, 0.0008), LOG, 0.05 + 0.5 * t, low * (0.9 + 0.3 * R()));
  const snap = Math.floor(0.074 * sr);
  // 2. the snap: one hard fracture, then a second one a few ms behind it (grain never lets go all at once)
  strike(out, sr, snap, click(sr, R, 0.0028), LOG, 2.6, low);
  strike(out, sr, snap + Math.floor((0.006 + 0.008 * R()) * sr), click(sr, R, 0.0018), LOG, 1.5, low * 1.17);
  sweptNoise(out, sr, R, snap, 0.045, 5200, 1400, 0.9, 0.55, (k) => Math.pow(1 - k, 3));
  // 3. tearing fibres: dense irregular cracks that thin out
  for (let u = 0.004; u < 0.24; u += -Math.log(1 - R() * 0.98) * (0.004 + u * 0.075)) {
    const g = (0.35 + 0.65 * R()) * Math.exp(-u / 0.09);
    strike(out, sr, snap + Math.floor(u * sr), click(sr, R, 0.0005 + 0.0012 * R()), R() < 0.62 ? SPLINTER : LOG, 1.2 * g, (0.75 + 0.6 * R()) * (R() < 0.5 ? low : 1));
  }
  // 4. the pieces land
  const pieces = 3 + Math.floor(R() * 3 * size);
  for (let i = 0; i < pieces; i++) {
    const at = 0.2 + 0.3 * R() + i * 0.025, d = (1.1 + R() * 0.9) * low, g = 0.5 * (1 - i / (pieces + 2));
    strike(out, sr, Math.floor(at * sr), click(sr, R, 0.0015), LOG, g, d);
    strike(out, sr, Math.floor((at + 0.025 + 0.02 * R()) * sr), click(sr, R, 0.001), LOG, g * 0.4, d * 1.04);   // one bounce
  }
  return finish(out, sr, 2.2);
}

/** The shot: sear click, the string slams forward (plucked-string loop), limbs and stock thump, the bolt leaves. */
export function crossbowFire(sr = 44100, seed = 1) {
  const R = rng(seed * 2246822519), out = new Float32Array(Math.floor(sr * 0.75));
  strike(out, sr, 0, click(sr, R, 0.0006), STEEL, 0.55, 0.97 + 0.06 * R());                       // sear lets go
  const rel = Math.floor(0.014 * sr);
  // string: Karplus-Strong, pitch falls as the tension drops, damped hard by the serving and the stirrup
  { const base = 112 * (0.97 + 0.06 * R()), line = new Float32Array(Math.ceil(sr / 60)); let n = Math.round(sr / (base * 1.35));
    for (let i = 0; i < n; i++) line[i] = (R() * 2 - 1) * (i < n * 0.3 ? 1 : 0.35);
    let p = 0, lp = 0; const len = Math.floor(0.3 * sr), target = Math.round(sr / base);
    for (let i = 0; i < len; i++) {
      if (i % 220 === 0 && n < target) { line[n] = line[p]; n++; }
      const x = line[p], y = line[(p + 1) % n]; lp += 0.55 * ((x + y) * 0.5 - lp); line[p] = lp * 0.988; p = (p + 1) % n;
      out[rel + i] += x * 0.75 * Math.exp(-i / (0.085 * sr));
    } }
  strike(out, sr, rel, click(sr, R, 0.003), STOCK, 2.4);                                           // limbs stop dead
  strike(out, sr, rel + Math.floor(0.004 * sr), click(sr, R, 0.0012), LOG, 0.9, 1.35);            // string slaps the stock
  strike(out, sr, rel + Math.floor(0.021 * sr), click(sr, R, 0.0005), STEEL, 0.22, 0.81);         // stirrup rattles
  strike(out, sr, rel + Math.floor(0.047 * sr), click(sr, R, 0.0004), STEEL, 0.12, 1.12);
  sweptNoise(out, sr, R, rel + Math.floor(0.008 * sr), 0.3, 3400, 700, 2.2, 0.2, (k) => Math.sin(Math.PI * Math.min(1, k * 3)) * Math.pow(1 - k, 2));   // the bolt
  return finish(out, sr, 2.6);
}

/** Spanning it: the stock creaks under load, the ratchet clicks, faster at first, heavier at the end, the latch catches. */
export function crossbowLoad(sr = 44100, seed = 1, { seconds = 1.25 } = {}) {
  const R = rng(seed * 3266489917), out = new Float32Array(Math.floor(sr * (seconds + 0.28)));
  for (let t = 0.02; t < seconds - 0.04;) {                                                        // creak: stick-slip, rate and force rise
    const k = t / seconds; strike(out, sr, Math.floor(t * sr), click(sr, R, 0.0006), STOCK, 0.1 + 0.3 * k * k, 1.6 + 0.9 * k + 0.2 * R());
    t += (1 / (28 + 55 * k)) * (0.75 + 0.5 * R());
  }
  for (let i = 0, t = 0.08; t < seconds - 0.1; i++) {                                              // ratchet pawl
    const k = t / seconds, at = Math.floor(t * sr);
    strike(out, sr, at, click(sr, R, 0.0007), STEEL, 0.28 + 0.2 * k, 0.9 + 0.08 * R());
    strike(out, sr, at, click(sr, R, 0.001), LOG, 0.3, 1.5);
    t += 0.085 + 0.12 * k * k;
  }
  const latch = Math.floor(seconds * sr);                                                          // the nut catches the string
  strike(out, sr, latch, click(sr, R, 0.0012), STEEL, 1.1, 0.74);
  strike(out, sr, latch, click(sr, R, 0.0025), STOCK, 2.0, 1.15);
  strike(out, sr, latch + Math.floor(0.035 * sr), click(sr, R, 0.0005), STEEL, 0.35, 1.05);
  return finish(out, sr, 1.9);
}

export const FOLEY = { woodBreak, crossbowFire, crossbowLoad };
