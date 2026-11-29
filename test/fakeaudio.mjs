// A fake Web Audio for the audio tests (audio.test.mjs, music.test.mjs): checks every parameter call the real one
// would reject (non-finite values, exponential ramps to zero) and counts every node. Importing it installs
// globalThis.AudioContext.
const fin = (v, what) => { if (typeof v !== 'number' || !Number.isFinite(v)) throw new TypeError(`${what}: non-finite ${v}`); };
class Param {
  constructor(v = 0) { this.value = v; }
  setValueAtTime(v, t) { fin(v, 'setValueAtTime'); fin(t, 'time'); this.value = v; return this; }
  linearRampToValueAtTime(v, t) { fin(v, 'linearRamp'); fin(t, 'time'); this.value = v; return this; }
  exponentialRampToValueAtTime(v, t) { fin(v, 'expRamp'); fin(t, 'time'); if (v <= 0) throw new RangeError('expRamp to ' + v); this.value = v; return this; }
  setTargetAtTime(v, t, c) { fin(v, 'setTarget'); fin(t, 'time'); fin(c, 'tc'); return this; }
  cancelScheduledValues() { return this; }
}
class Node {
  constructor(ctx) { this.ctx = ctx; ctx.created++; }
  connect(n) { if (!n) throw new Error('connect to nothing'); return n; }
  disconnect() {}
}
class Src extends Node {
  start(t = 0, o = 0, d) { fin(t, 'start'); fin(o, 'offset'); if (d !== undefined) fin(d, 'duration'); this.started = true; }
  stop(t = 0) { fin(t, 'stop'); if (!this.started) throw new Error('stop before start'); }
}
class Ctx {
  constructor() { this.created = 0; this.currentTime = 0; this.sampleRate = 4000; this.destination = { connect() {} };
    this.listener = { positionX: new Param(), positionY: new Param(), positionZ: new Param(), forwardX: new Param(), forwardY: new Param(), forwardZ: new Param(-1), upX: new Param(), upY: new Param(1), upZ: new Param() }; }
  resume() {}
  createBuffer(ch, n, sr = 4000) { const d = Array.from({ length: ch }, () => new Float32Array(n)); return { length: n, sampleRate: sr, duration: n / sr, getChannelData: (c) => d[c] }; }
  createGain() { const n = new Node(this); n.gain = new Param(1); return n; }
  createBiquadFilter() { const n = new Node(this); n.type = 'lowpass'; n.frequency = new Param(350); n.Q = new Param(1); n.gain = new Param(0); return n; }
  createOscillator() { const n = new Src(this); n.type = 'sine'; n.frequency = new Param(440); n.detune = new Param(0); n.setPeriodicWave = (w) => { if (!w) throw new Error('no wave'); n.type = 'custom'; n.wave = w; }; return n; }
  createPeriodicWave(re, im, o) { if (re.length !== im.length) throw new Error('wave lengths'); return { re, im, o }; }
  createBufferSource() { const n = new Src(this); n.buffer = null; n.loop = false; n.playbackRate = new Param(1); return n; }
  createPanner() { const n = new Node(this); for (const k of ['positionX', 'positionY', 'positionZ']) n[k] = new Param(); return n; }
  createDynamicsCompressor() { const n = new Node(this); for (const k of ['threshold', 'knee', 'ratio', 'attack', 'release']) n[k] = new Param(); return n; }
  createConvolver() { return new Node(this); }
  createDelay() { const n = new Node(this); n.delayTime = new Param(0); return n; }
  createWaveShaper() { const n = new Node(this); n.curve = null; n.oversample = 'none'; return n; }
}
globalThis.AudioContext = Ctx;
export { fin, Param, Node, Src, Ctx };
