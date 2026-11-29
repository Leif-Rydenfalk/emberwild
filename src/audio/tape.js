// The tape character (Leif 2026-11-29: "retro VHS vignette effects on the audio so it sounds close and personal, like
// very loud with a compressor, like how the ear does it: every sound is loud, plus a filter plus noise to make it
// sound like an old VHS tape, but still very high quality, just to hide the bad audio quality, and it fits the dark
// fantasy vibe so much" ... "discreet, composed well, well thought out and very good"): felt rather than heard. The
// closeness comes from the leveler; the tape colour is a whisper on top of it.
//
// Where it sits (audio.js): buses -> muffle -> CLOSE (the leveler) -> glue (GLUE) -> TAPE -> limiter -> soft clip -> master.
// UI sounds skip both and go straight to the limiter (clean clicks). Native nodes only, on the output side like the
// convolvers and the limiter, so the WASM mixer path and the node-per-voice fallback hear the identical stage.
//
//   CLOSE  a slow, ear-like leveler on the music + world sum: 2:1 over a 16 dB knee from -32 dBFS (the compressor's
//          detector reads peaks: a bed's peaks sit ~10 dB over its RMS, CREST), the slowest attack and release the
//          Web Audio compressor allows (1 s each: about 10 dB per second). It rides the scene, not the sounds, like the
//          ear adapting: a quiet night comes up +7 dB, a storm or a cave about +5, and a single step (50-100 ms) moves
//          it by about half a dB, so the foreground/bed balance (test/mix.test.mjs) holds inside a scene while the
//          whole world feels near and loud. The glue after it then works a little on loud transients (1.5:1).
//          Nominal gain by peak level: leveler().
//   TAPE   warmth (low shelf 120 Hz), presence (peak 2.5 kHz, Q 0.6), wow + flutter (a 0.1 Hz periodic wave on a
//          1 ms delay: 0.3 + 0.5 Hz wow, 5.7 Hz flutter), a saturator with a touch of even harmonics (WaveShaper,
//          4x oversampled: no aliasing; unit slope at 0, drive in / 1/drive out, so it never changes the level of
//          quiet sounds), a soft 12 dB/oct low-pass, a hiss floor (an 8 s seamless loop, hiss-shaped) and rare
//          tiny dropouts (off at the default amount).
// Nodes: 13 static ones (none per voice). They live outside the voice budget (BUDGET in audio.js) like any output stage:
// they are built once and never churn, and the budget's room is kept for sounds (Leif: never cut sound content).
// Toggle (Options "Tape character", settings.tape, on by default) and amount (settings.tapeAmt, 0..1, default 0.5):
// every change glides (setTargetAtTime, 0.15 s): no clicks, no level jumps; off = every node neutral (ratio 1, 0 dB,
// filter at Nyquist, drive ~0, hiss 0), which is the old clean chain.
export const TAPE = {
  close: { threshold: -32, knee: 16, attack: 1, release: 1 }, CREST: 10,
  shelf: { f: 120, db: 2.4 }, presence: { f: 2500, q: 0.6, db: 2 },
  lp: { top: 16500, span: 8000, q: 0.5 },          // cutoff = top - span * amt: 12.5 kHz at the default
  drive: { base: 0.3, span: 1.0 }, bias: 0.12,     // drive 0.8 at the default
  wow: [[3, 0.0004], [5, 0.0007]], flutter: [[57, 0.0003]],   // [harmonic of 0.1 Hz, peak pitch deviation at amt 1]
  hiss: { floor: -78, span: 16 },                  // RMS dBFS before the master gain: -70 at the default
  dropout: { from: 0.6, perMin: 0.7, db: -4 },     // only above amt 0.6; at amt 1 about 0.7 a minute
  tc: 0.15, ramp: 0.4, base: 0.001, trim: -1,                // trim: a dB of headroom for the limiter when on
  AMT: 0.5,
};
const DB = (d) => Math.pow(10, d / 20);
// the ratio follows the amount: 2:1 at the default, 3:1 at full, none at 0
export const closeRatio = (amt) => 1 + 2 * amt;

// the leveler's nominal static gain (dB) for a sum at x dBFS, as the Web Audio compressor shapes it (knee from the
// threshold up, the spec's auto make-up of 0.6 x the full-range reduction)
export function leveler(x, amt = TAPE.AMT, c = TAPE.close) {
  const R = closeRatio(amt), T = c.threshold, W = c.knee;
  const y = (v) => v <= T ? v : v <= T + W ? v + (1 / R - 1) * (v - T) ** 2 / (2 * W) : T + W / 2 + W / (2 * R) + (v - T - W) / R;
  return y(x) - x - 0.6 * y(0);
}

// the saturator: unit slope at 0, a small bias for even harmonics, DC-free at rest; sat(x) for |x| <= range
export function sat(x, b = TAPE.bias) { const t = Math.tanh(b); return (Math.tanh(x + b) - t) / (1 - t * t); }
export function satCurve(n = 4097, range = 4) { const c = new Float32Array(n); for (let i = 0; i < n; i++) c[i] = sat(range * (2 * i / (n - 1) - 1)); return c; }

// the hiss: white noise through a 1st-order high-pass (~1.8 kHz) and low-pass (~9 kHz), filtered twice round the
// loop so it has no seam, normalised to RMS 1 (the gain node sets the level); left and right independent
export function hissData(sr, sec = 8, rand = Math.random) {
  const n = Math.round(sr * sec), out = [];
  const ah = Math.exp(-2 * Math.PI * 1800 / sr), al = Math.exp(-2 * Math.PI * 9000 / sr);
  for (let ch = 0; ch < 2; ch++) {
    const w = new Float32Array(n); for (let i = 0; i < n; i++) w[i] = rand() * 2 - 1;
    const d = new Float32Array(n); let hp = 0, px = 0, lp = 0;
    for (let pass = 0; pass < 2; pass++) for (let i = 0; i < n; i++) { const x = w[i]; hp = ah * (hp + x - px); px = x; lp = (1 - al) * hp + al * lp; d[i] = lp; }
    let s = 0; for (let i = 0; i < n; i++) s += d[i] * d[i]; const k = 1 / Math.sqrt(s / n || 1); for (let i = 0; i < n; i++) d[i] *= k;
    out.push(d);
  }
  return out;
}

// every parameter for a state: on/off and the amount (0..1)
export function tapeParams(on, amt = TAPE.AMT, sr = 48000) {
  const a = on ? Math.max(0, Math.min(1, amt)) : 0, T = TAPE;
  return {
    ratio: on ? closeRatio(a) : 1,
    shelf: T.shelf.db * a, presence: T.presence.db * a,
    lp: on && a > 0 ? Math.min(sr / 2, T.lp.top - T.lp.span * a) : sr / 2,
    drive: on ? T.drive.base + T.drive.span * a : 0.05,
    wow: on ? a : 0,                                   // the LFO depth (the wave carries the deviations at amt 1)
    hiss: on && a > 0 ? DB(T.hiss.floor + T.hiss.span * a) : 0,
    trim: on ? DB(T.trim * Math.min(1, a / T.AMT)) : 1,
    dropPerMin: on && a > T.dropout.from ? T.dropout.perMin * (a - T.dropout.from) / (1 - T.dropout.from) : 0,
  };
}

// the wow/flutter wave: sine partials of a 0.1 Hz fundamental, as delay seconds (a partial at f Hz with peak pitch
// deviation p needs a delay swing of p / (2 pi f)); not normalised, so the LFO gain is the amount directly
export function wowWave() {
  const N = 64, re = new Float32Array(N), im = new Float32Array(N);
  for (const [h, p] of [...TAPE.wow, ...TAPE.flutter]) im[h] = p / (2 * Math.PI * 0.1 * h);
  return { re, im };
}

// build the stage: input -> shelf -> presence -> wow delay -> drive -> shaper -> undrive -> low-pass -> out (+ hiss)
export function buildTape(A, mk, out) {
  const c = A.ctx, sr = c.sampleRate || 48000, g = (v) => { const n = mk('gain'); n.gain.value = v; return n; };
  const T = { on: true, amt: TAPE.AMT, nextDrop: 0 };
  T.shelf = mk('filter'); T.shelf.type = 'lowshelf'; T.shelf.frequency.value = TAPE.shelf.f; T.shelf.gain.value = 0;
  T.pres = mk('filter'); T.pres.type = 'peaking'; T.pres.frequency.value = TAPE.presence.f; T.pres.Q.value = TAPE.presence.q; T.pres.gain.value = 0;
  T.wow = mk('delay'); T.wow.delayTime.value = TAPE.base;
  const n0 = tapeParams(false, 0, sr); T.drive = g(n0.drive / 4); T.shaper = mk('shaper'); T.shaper.curve = satCurve(); T.shaper.oversample = '4x'; T.undrive = g(n0.trim / n0.drive);   // born neutral (unity), set() glides to the state
  T.lp = mk('filter'); T.lp.type = 'lowpass'; T.lp.frequency.value = sr / 2; T.lp.Q.value = TAPE.lp.q;
  T.out = g(1);
  T.shelf.connect(T.pres); T.pres.connect(T.wow); T.wow.connect(T.drive); T.drive.connect(T.shaper); T.shaper.connect(T.undrive); T.undrive.connect(T.lp); T.lp.connect(T.out); T.out.connect(out);
  T.in = T.shelf;
  // wow + flutter: one oscillator, one depth gain into the delay time
  T.lfo = mk('osc'); T.lfoDepth = g(0);
  try { if (c.createPeriodicWave) { const w = wowWave(); T.lfo.setPeriodicWave(c.createPeriodicWave(w.re, w.im, { disableNormalization: true })); } } catch {}
  T.lfo.frequency.value = 0.1; T.lfo.connect(T.lfoDepth); T.lfoDepth.connect(T.wow.delayTime); try { T.lfo.start(); } catch {}
  // the hiss floor
  T.hiss = mk('src'); T.hissG = g(0);
  try { const h = hissData(sr), b = c.createBuffer(2, h[0].length, sr); b.getChannelData(0).set(h[0]); b.getChannelData(1).set(h[1]); T.hiss.buffer = b; } catch {}
  T.hiss.loop = true; T.hiss.connect(T.hissG); T.hissG.connect(out); try { T.hiss.start(); } catch {}
  T.set = (on, amt, close) => {
    T.on = !!on; if (typeof amt === 'number' && isFinite(amt)) T.amt = Math.max(0, Math.min(1, amt));
    const p = tapeParams(T.on, T.amt, sr), t = c.currentTime, tc = TAPE.tc, to = (prm, v) => { try { prm.setTargetAtTime(v, t, tc); } catch { prm.value = v; } };
    if (close) to(close.ratio, p.ratio);
    to(T.shelf.gain, p.shelf); to(T.pres.gain, p.presence); to(T.lp.frequency, p.lp);
    // the shaper sees drive x (its curve is sat(4u) over u in +-1: drive / 4 in gives sat(drive x); 1 / drive out x the
    // trim). Both glide on exponential ramps over the same span, so their product (the stage's small-signal gain) moves
    // monotonically from the old gain to the new one; two setTargetAtTime glides would overshoot by up to 14 dB on
    // the way (measured in Chrome before this fix)
    const ramp = (prm, v) => { try { prm.cancelScheduledValues(t); prm.setValueAtTime(Math.max(1e-4, prm.value), t); prm.exponentialRampToValueAtTime(v, t + TAPE.ramp); } catch { prm.value = v; } };
    ramp(T.drive.gain, p.drive / 4); ramp(T.undrive.gain, p.trim / p.drive);
    to(T.lfoDepth.gain, p.wow); to(T.hissG.gain, p.hiss);
    T.p = p; return p;
  };
  // the rare dropout: a 30-70 ms dip of a few dB with the highs lost, then back (called once a second)
  T.tick = (rand = Math.random) => {
    const p = T.p; if (!p || !p.dropPerMin || rand() > p.dropPerMin / 60) return false;
    const t = c.currentTime, len = 0.03 + rand() * 0.04, d = TAPE.dropout.db * (0.5 + rand() * 0.5);
    try { T.out.gain.setTargetAtTime(DB(d), t, 0.008); T.out.gain.setTargetAtTime(1, t + len, 0.02); T.lp.frequency.setTargetAtTime(Math.min(p.lp, 5000), t, 0.008); T.lp.frequency.setTargetAtTime(p.lp, t + len, 0.03); } catch {}
    return true;
  };
  return T;
}
