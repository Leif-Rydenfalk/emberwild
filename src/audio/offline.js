// A tiny offline Web Audio renderer for node: enough of the API that src/audio.js uses (gain, biquad, oscillator,
// buffer source, equal-power panner, compressor, convolver) to render the real engine's graph to samples, so
// the sound can be listened to and measured without a browser. Block based (128 frames), a-rate gains and
// frequencies, k-rate filter coefficients. The convolver is a Schroeder reverb of about the same decay
// (direct convolution would take minutes); everything else follows the spec closely enough to judge timbre and level.
const BLOCK = 128;

class Param {
  constructor(ctx, v) { this.ctx = ctx; this.v = v; this.ev = []; this.i = 0; this.pt = 0; this.pv = v; this.mode = null; this.inputs = []; this.buf = new Float32Array(BLOCK); }
  get value() { return this.v; }
  set value(x) { if (!this.ev.length) { this.v = this.pv = x; } else this.setValueAtTime(x, this.ctx.currentTime); }
  push(e) {
    const ev = this.ev; let p = ev.length;
    while (p > this.i && ev[p - 1].t > e.t) p--;
    ev.splice(p, 0, e); return this;
  }
  setValueAtTime(v, t) { return this.push({ k: 's', v, t }); }
  linearRampToValueAtTime(v, t) { return this.push({ k: 'l', v, t }); }
  exponentialRampToValueAtTime(v, t) { return this.push({ k: 'e', v, t }); }
  setTargetAtTime(v, t, c) { return this.push({ k: 't', v, t, c: Math.max(1e-4, c) }); }
  cancelScheduledValues(t) { this.ev = this.ev.filter((e, j) => j < this.i || e.t < t); return this; }
  at(t) {
    const n = this.ev[this.i];
    if (n && n.k === 'l') return this.pv + (n.v - this.pv) * Math.min(1, (t - this.pt) / Math.max(1e-9, n.t - this.pt));
    if (n && n.k === 'e' && this.pv > 0 && n.v > 0) return this.pv * Math.pow(n.v / this.pv, Math.min(1, (t - this.pt) / Math.max(1e-9, n.t - this.pt)));
    if (this.mode) return this.mode.v + (this.mode.v0 - this.mode.v) * Math.exp(-(t - this.mode.t) / this.mode.c);
    return this.pv;
  }
  // value for each frame of the current block, plus audio-rate inputs
  fill(t0, dt) {
    const b = this.buf, ev = this.ev;
    if (!ev.length || (this.i >= ev.length && !this.mode)) b.fill(this.pv);
    else for (let s = 0; s < BLOCK; s++) {
      const t = t0 + s * dt;
      while (this.i < ev.length && ev[this.i].t <= t) {
        const e = ev[this.i];
        if (e.k === 't') { const v0 = this.at(e.t); this.mode = { v: e.v, v0, t: e.t, c: e.c }; this.pv = v0; }
        else { this.pv = e.v; this.mode = null; }
        this.pt = e.t; this.i++;
      }
      b[s] = this.at(t);
    }
    this.v = b[BLOCK - 1];
    if (this.i > 64) { ev.splice(0, this.i); this.i = 0; }
    for (const n of this.inputs) { const o = n.pull()[0]; for (let s = 0; s < BLOCK; s++) b[s] += o[s]; }
    if (this.inputs.length) this.inputs = this.inputs.filter(n => !n.dead);
    return b;
  }
}

class Node {
  constructor(ctx) { this.ctx = ctx; this.inputs = []; this.L = new Float32Array(BLOCK); this.R = new Float32Array(BLOCK); this.out = [this.L, this.R]; this.stamp = -1; this.dead = false; this.persist = !ctx.rendering; this.idle = 0; ctx.created++; }
  connect(n) { if (n instanceof Param) n.inputs.push(this); else n.inputs.push(this); return n; }
  disconnect() { this.dead = true; }
  mix() {       // sum of inputs into L/R
    const L = this.L, R = this.R; L.fill(0); R.fill(0);
    let live = false;
    for (const n of this.inputs) { const [a, b] = n.pull(); for (let s = 0; s < BLOCK; s++) { L[s] += a[s]; R[s] += b[s]; } live = true; }
    if (this.inputs.some(n => n.dead)) this.inputs = this.inputs.filter(n => !n.dead);
    if (!this.persist) { if (!this.inputs.length && !this.source) { if ((this.idle += BLOCK) > this.ctx.sampleRate * 0.1) this.dead = true; } else this.idle = 0; }
    return live;
  }
  pull() { if (this.stamp !== this.ctx.frame) { this.stamp = this.ctx.frame; this.process(); } return this.out; }
  process() { this.mix(); }
}
class Gain extends Node {
  constructor(c) { super(c); this.gain = new Param(c, 1); }
  process() { this.mix(); const g = this.gain.fill(this.ctx.t0, this.ctx.dt); for (let s = 0; s < BLOCK; s++) { this.L[s] *= g[s]; this.R[s] *= g[s]; } }
}
class Biquad extends Node {
  constructor(c) { super(c); this.type = 'lowpass'; this.frequency = new Param(c, 350); this.Q = new Param(c, 1); this.gain = new Param(c, 0); this.z = [0, 0, 0, 0, 0, 0, 0, 0]; }
  process() {
    this.mix();
    const sr = this.ctx.sampleRate, f = Math.min(sr * 0.49, Math.max(10, this.frequency.fill(this.ctx.t0, this.ctx.dt)[0])), q = this.Q.fill(this.ctx.t0, this.ctx.dt)[0];
    const w = 2 * Math.PI * f / sr, cw = Math.cos(w), sw = Math.sin(w);
    let b0, b1, b2, a0, a1, a2;
    if (this.type === 'lowshelf') {           // RBJ low shelf, S = 1
      const A = Math.pow(10, this.gain.fill(this.ctx.t0, this.ctx.dt)[0] / 40), al = sw / 2 * Math.SQRT2, sa = 2 * Math.sqrt(A) * al;
      b0 = A * ((A + 1) - (A - 1) * cw + sa); b1 = 2 * A * ((A - 1) - (A + 1) * cw); b2 = A * ((A + 1) - (A - 1) * cw - sa);
      a0 = (A + 1) + (A - 1) * cw + sa; a1 = -2 * ((A - 1) + (A + 1) * cw); a2 = (A + 1) + (A - 1) * cw - sa;
    } else if (this.type === 'bandpass') { const al = sw / (2 * Math.max(1e-4, q)); b0 = al; b1 = 0; b2 = -al; a0 = 1 + al; a1 = -2 * cw; a2 = 1 - al; }
    else { const al = sw / (2 * Math.pow(10, q / 20)); a0 = 1 + al; a1 = -2 * cw; a2 = 1 - al;
      if (this.type === 'highpass') { b0 = (1 + cw) / 2; b1 = -(1 + cw); b2 = (1 + cw) / 2; } else { b0 = (1 - cw) / 2; b1 = 1 - cw; b2 = (1 - cw) / 2; } }
    b0 /= a0; b1 /= a0; b2 /= a0; a1 /= a0; a2 /= a0;
    const z = this.z;
    for (const [ch, o] of [[this.L, 0], [this.R, 4]]) {
      let x1 = z[o], x2 = z[o + 1], y1 = z[o + 2], y2 = z[o + 3];
      for (let s = 0; s < BLOCK; s++) { const x = ch[s], y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2; x2 = x1; x1 = x; y2 = y1; y1 = Math.abs(y) < 1e-25 ? 0 : y; ch[s] = y1; }
      z[o] = x1; z[o + 1] = x2; z[o + 2] = y1; z[o + 3] = y2;
    }
  }
}
class Source extends Node {
  constructor(c) { super(c); this.source = true; this.t1 = -1; this.t2 = Infinity; }
  start(t = 0) { this.t1 = Math.max(t, 0); }
  stop(t = 0) { this.t2 = t; }
  gate(s) { const t = this.ctx.t0 + s * this.ctx.dt; return t >= this.t1 && t < this.t2 && this.t1 >= 0; }
  process() {
    const L = this.L, R = this.R;
    if (this.t1 < 0 || this.ctx.t0 + BLOCK * this.ctx.dt < this.t1) { L.fill(0); R.fill(0); return; }
    if (this.ctx.t0 >= this.t2) { L.fill(0); R.fill(0); this.dead = true; return; }
    this.gen(L); R.set(L);
  }
}
const blep = (t, dt) => t < dt ? (t /= dt, t + t - t * t - 1) : t > 1 - dt ? (t = (t - 1) / dt, t * t + t + t + 1) : 0;
class Osc extends Source {
  constructor(c) { super(c); this.type = 'sine'; this.frequency = new Param(c, 440); this.detune = new Param(c, 0); this.ph = 0; this.tri = 0; }
  gen(o) {
    const f = this.frequency.fill(this.ctx.t0, this.ctx.dt), sr = this.ctx.sampleRate, ty = this.type;
    for (let s = 0; s < BLOCK; s++) {
      if (!this.gate(s)) { o[s] = 0; continue; }
      const inc = Math.min(0.49, Math.abs(f[s]) / sr), p = this.ph;
      let v;
      if (ty === 'sine') v = Math.sin(2 * Math.PI * p);
      else if (ty === 'sawtooth') v = 2 * p - 1 - blep(p, inc);
      else { let sq = p < 0.5 ? 1 : -1; sq += blep(p, inc) - blep((p + 0.5) % 1, inc);
        if (ty === 'square') v = sq; else { this.tri = inc * 4 * sq + (1 - inc * 4 * 0.01) * this.tri; v = this.tri; } }
      o[s] = v; this.ph = (p + inc) % 1;
    }
  }
}
class BufSrc extends Source {
  constructor(c) { super(c); this.buffer = null; this.loop = false; this.playbackRate = new Param(c, 1); this.pos = 0; this.off = 0; this.dur = Infinity; this.began = false; }
  start(t = 0, off = 0, dur) { super.start(t); this.off = off; if (dur !== undefined) this.dur = dur; }
  gen(o) {
    const d = this.buffer?.getChannelData(0), n = d?.length || 0, rate = this.playbackRate.fill(this.ctx.t0, this.ctx.dt)[0] * (this.buffer ? this.buffer.sampleRate / this.ctx.sampleRate : 1);
    for (let s = 0; s < BLOCK; s++) {
      if (!this.gate(s) || !n) { o[s] = 0; continue; }
      if (!this.began) { this.began = true; this.pos = this.off * this.buffer.sampleRate; this.stopAt = this.t1 + this.dur; }
      if (this.ctx.t0 + s * this.ctx.dt >= this.stopAt) { o[s] = 0; continue; }
      let p = this.pos;
      if (p >= n) { if (this.loop) p %= n; else { o[s] = 0; continue; } }
      const i = p | 0, fr = p - i; o[s] = d[i] + (d[(i + 1) % n] - d[i]) * fr; this.pos = p + rate;
    }
  }
}
class Panner extends Node {
  constructor(c) { super(c); for (const k of ['positionX', 'positionY', 'positionZ', 'orientationX', 'orientationY', 'orientationZ']) this[k] = new Param(c, k === 'orientationX' ? 1 : 0); }
  setPosition(x, y, z) { this.positionX.value = x; this.positionY.value = y; this.positionZ.value = z; }
  process() {
    this.mix();
    const t0 = this.ctx.t0, dt = this.ctx.dt, l = this.ctx.listener;
    const x = this.positionX.fill(t0, dt)[0] - l.positionX.fill(t0, dt)[0], z = this.positionZ.fill(t0, dt)[0] - l.positionZ.fill(t0, dt)[0];
    const fx = l.forwardX.fill(t0, dt)[0], fz = l.forwardZ.fill(t0, dt)[0];
    const rx = -fz, rz = fx, len = Math.hypot(x, z) || 1, side = (x * rx + z * rz) / len;    // -1 left .. 1 right
    const a = (side + 1) / 2, gl = Math.cos(a * Math.PI / 2), gr = Math.sin(a * Math.PI / 2);
    for (let s = 0; s < BLOCK; s++) { const m = (this.L[s] + this.R[s]) / 2; this.L[s] = m * gl * Math.SQRT2; this.R[s] = m * gr * Math.SQRT2; }
  }
}
class Comp extends Node {
  constructor(c) { super(c); for (const [k, v] of [['threshold', -24], ['knee', 30], ['ratio', 12], ['attack', 0.003], ['release', 0.25]]) this[k] = new Param(c, v); this.env = 0; this.reduction = 0; }
  process() {
    this.mix();
    const sr = this.ctx.sampleRate, th = this.threshold.value, kn = this.knee.value, ra = this.ratio.value;
    const ca = Math.exp(-1 / (sr * Math.max(1e-4, this.attack.value))), cr = Math.exp(-1 / (sr * Math.max(1e-3, this.release.value)));
    // the spec's (and Chrome's) automatic make-up gain: (1 / the curve's gain at 0 dBFS) ^ 0.6. Without it this renderer
    // played every compressed mix ~9 dB under the browser (the close leveler alone adds +7 dB), which hid the clipping
    // Leif heard (2026-11-29: "the footsteps are heavily distorted")
    // the static curve (the soft knee from the threshold up, as audio/tape.js leveler() and the browser's): dB in -> reduction dB
    const curve = (x) => { const o = x - th; if (o <= 0) return 0; if (o <= kn) return (1 - 1 / ra) * o * o / (2 * Math.max(1e-6, kn)); return o - (kn / 2 + kn / (2 * ra) + (o - kn) / ra); };
    const mk = Math.pow(10, 0.6 * curve(0) / 20);
    for (let s = 0; s < BLOCK; s++) {
      const lv = Math.max(Math.abs(this.L[s]), Math.abs(this.R[s]));
      this.env = lv > this.env ? ca * this.env + (1 - ca) * lv : cr * this.env + (1 - cr) * lv;
      const db = 20 * Math.log10(this.env + 1e-9), over = db - th;
      const red = curve(db);
      const g = Math.pow(10, -red / 20) * mk; this.L[s] *= g; this.R[s] *= g;
    }
  }
}
class Shaper extends Node {
  constructor(c) { super(c); this.curve = null; this.oversample = 'none'; }
  process() {
    this.mix(); const cv = this.curve; if (!cv) return; const n = cv.length - 1;
    for (const ch of [this.L, this.R]) for (let s = 0; s < BLOCK; s++) { const x = Math.max(-1, Math.min(1, ch[s])), p = (x + 1) / 2 * n, i = Math.floor(p), f = p - i; ch[s] = cv[i] + ((cv[Math.min(n, i + 1)] - cv[i]) * f); }
  }
}
class Delay extends Node {
  constructor(c, max = 1) { super(c); this.delayTime = new Param(c, 0); this.n = Math.ceil(max * c.sampleRate) + BLOCK; this.b = [new Float32Array(this.n), new Float32Array(this.n)]; this.w = 0; }
  process() {
    this.mix();
    // a-rate and interpolated, as in the browser: a delay rounded to whole samples once a block stepped a sample every
    // few blocks while the tape's wow swept it (audio/tape.js), a click each time: the burst of hiss every 10 s (the
    // wow's 0.1 Hz cycle) heard in every reel until 2026-11-30
    const dt = this.delayTime.fill(this.ctx.t0, this.ctx.dt), sr = this.ctx.sampleRate, top = this.n - BLOCK - 2;
    for (let s = 0; s < BLOCK; s++) {
      const d = Math.max(0, Math.min(top, dt[s] * sr)), di = Math.floor(d), fr = d - di;
      for (let k = 0; k < 2; k++) { const ch = k ? this.R : this.L, b = this.b[k]; b[this.w] = ch[s]; const i0 = (this.w - di + this.n) % this.n, i1 = (i0 - 1 + this.n) % this.n; ch[s] = b[i0] * (1 - fr) + b[i1] * fr; }
      this.w = (this.w + 1) % this.n;
    }
  }
}
class Convolver extends Node {      // Schroeder: four combs and two allpasses per channel; decay follows the impulse's t60
  constructor(c) {
    super(c); this._buf = null; const sr = c.sampleRate;
    const mk = (ms) => ({ d: new Float32Array(Math.floor(sr * ms / 1000)), i: 0, f: 0 });
    this.ch = [0, 1].map(k => ({ combs: [29.7, 37.1, 41.1, 43.7].map(ms => mk(ms + k * 1.3)), aps: [5, 1.7].map(ms => mk(ms + k * 0.4)) }));
    this.fb = Math.pow(10, -3 * 0.04 / 2.6);      // about a 2.6 s decay
  }
  get buffer() { return this._buf; }
  set buffer(b) { this._buf = b; const t60 = b?.t60 || b?.duration || 2.6; this.fb = Math.pow(10, -3 * 0.04 / Math.max(0.1, t60)); }
  process() {
    this.mix();
    for (let k = 0; k < 2; k++) {
      const x = k ? this.R : this.L, c = this.ch[k];
      for (let s = 0; s < BLOCK; s++) {
        let y = 0; const inp = x[s] * 0.25;
        for (const cb of c.combs) { const o = cb.d[cb.i]; cb.f = o * 0.7 + cb.f * 0.3; cb.d[cb.i] = inp + cb.f * this.fb; cb.i = (cb.i + 1) % cb.d.length; y += o; }
        for (const ap of c.aps) { const o = ap.d[ap.i], v = y + o * 0.5; ap.d[ap.i] = v; ap.i = (ap.i + 1) % ap.d.length; y = o - v * 0.5; }
        x[s] = y;
      }
    }
  }
}

export class OfflineAudioContext {
  constructor({ sampleRate = 32000 } = {}) {
    this.sampleRate = sampleRate; this.dt = 1 / sampleRate; this.currentTime = 0; this.t0 = 0; this.frame = 0; this.created = 0; this.rendering = false;
    this.destination = new Node(this); this.destination.persist = true;
    this.listener = {}; for (const k of ['positionX', 'positionY', 'positionZ', 'forwardX', 'forwardY', 'forwardZ', 'upX', 'upY', 'upZ']) this.listener[k] = new Param(this, k === 'forwardZ' ? -1 : k === 'upY' ? 1 : 0);
    this.listener.setPosition = (x, y, z) => { this.listener.positionX.value = x; this.listener.positionY.value = y; this.listener.positionZ.value = z; };
  }
  resume() {}
  createBuffer(ch, n, sr) { const d = Array.from({ length: ch }, () => new Float32Array(n)); return { length: n, sampleRate: sr, numberOfChannels: ch, duration: n / sr, getChannelData: (c) => d[c] }; }
  createGain() { return new Gain(this); }
  createBiquadFilter() { return new Biquad(this); }
  createOscillator() { return new Osc(this); }
  createBufferSource() { return new BufSrc(this); }
  createPanner() { return new Panner(this); }
  createDynamicsCompressor() { return new Comp(this); }
  createConvolver() { return new Convolver(this); }
  createDelay(max) { return new Delay(this, max); }
  createWaveShaper() { return new Shaper(this); }
  // render `sec` seconds; every `step` seconds of audio time, onStep(time) runs (the game tick)
  render(sec, onStep, step = 0.05) {
    this.rendering = true;
    const n = Math.ceil(sec * this.sampleRate / BLOCK), L = new Float32Array(n * BLOCK), R = new Float32Array(n * BLOCK);
    let next = 0;
    for (let b = 0; b < n; b++) {
      this.t0 = this.currentTime = b * BLOCK * this.dt;
      while (onStep && this.currentTime >= next) { onStep(next); next += step; }
      this.frame++;
      const [l, r] = this.destination.pull();
      L.set(l, b * BLOCK); R.set(r, b * BLOCK);
    }
    return [L, R];
  }
}

export function wav(L, R, sr) {
  const n = L.length, buf = Buffer.alloc(44 + n * 4);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + n * 4, 4); buf.write('WAVE', 8); buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(2, 22); buf.writeUInt32LE(sr, 24); buf.writeUInt32LE(sr * 4, 28); buf.writeUInt16LE(4, 32); buf.writeUInt16LE(16, 34);
  buf.write('data', 36); buf.writeUInt32LE(n * 4, 40);
  for (let i = 0; i < n; i++) { buf.writeInt16LE(Math.round(Math.max(-1, Math.min(1, L[i])) * 32767), 44 + i * 4); buf.writeInt16LE(Math.round(Math.max(-1, Math.min(1, R[i])) * 32767), 46 + i * 4); }
  return buf;
}
