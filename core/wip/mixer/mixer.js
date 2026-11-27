// The WASM voice mixer (Leif: "the sound budget must be at least 10x ... using Rust and WASM"): one
// AudioWorkletNode runs core/src/mixer.rs, thousands of voices tracked, the loudest 1024 mixed per 128-frame
// block. Outputs: 0 the world (sfx/mobs) dry, 1 the ambience dry, 2 reverb send A, 3 reverb send B. The native
// ConvolverNodes, shelves, muffle and limiter stay on the output side. When AudioWorklet or wasm is missing the
// engine keeps its node-per-voice path (audio.js).
//
//   MixCore      the wasm exports as a small API (used inside the worklet and in node tests/benchmarks)
//   WasmMixer    the main-thread side: sends samples once, then play/set/stop messages batched per frame
export const P = { gain: 0, rate: 1, lp: 2, hp: 3, x: 4, y: 5, z: 6, vx: 7, vy: 8, vz: 9, pan: 10, maxD: 11, sendA: 12, sendB: 13, stop: 14, loop: 15 };
export const F = { loop: 1, pos: 2, amb: 4, noAtt: 8 };
export const BLOCK = 128, MAX_VOICES = 4096, AUDIBLE = 1024;

export class MixCore {
  constructor(exports, sr, max = MAX_VOICES, audible = AUDIBLE) {
    this.X = exports; this.X.mix_init(sr, max, audible); this.sr = sr;
  }
  f32(ptr, n) { return new Float32Array(this.X.memory.buffer, ptr, n); }
  addSample(data) { const id = this.X.mix_sample_alloc(data.length); this.f32(this.X.mix_sample_ptr(id), data.length).set(data); return id; }
  start(sample, prio = 1, flags = 0, delay = 0, offset = 0) { return this.X.mix_start(sample, prio, flags, delay, offset); }
  set(h, p, v, tc = 0) { this.X.mix_set(h, p, v, tc); }
  listener(a) { this.f32(this.X.mix_listener_ptr(), 9).set(a); }
  er(taps) { this.f32(this.X.mix_er_ptr(), 12).set(taps); }
  process() { this.X.mix_process(); return this.f32(this.X.mix_out_ptr(), BLOCK * 8); }
  stats() { const s = new Uint32Array(this.X.memory.buffer, this.X.mix_stats_ptr(), 4); return { active: s[0], mixed: s[1], virtual: s[2], steals: s[3] }; }
}

// the worklet: its own wasm instance (the module is compiled on the main thread and posted in)
function workletMain() {
  class Core {
    constructor(X, sr) { this.X = X; X.mix_init(sr, 4096, 1024); }
    f32(p, n) { return new Float32Array(this.X.memory.buffer, p, n); }
  }
  class EwMixer extends AudioWorkletProcessor {
    constructor() {
      super(); this.c = null; this.map = new Map(); this.q = [];
      this.port.onmessage = (e) => {
        const m = e.data;
        if (m.t === 'init') { WebAssembly.instantiate(m.module, {}).then(inst => { this.c = new Core(inst.exports, sampleRate); for (const x of this.q) this.msg(x); this.q = []; this.port.postMessage({ t: 'ready' }); }); return; }
        if (!this.c) { this.q.push(m); return; }
        this.msg(m);
      };
    }
    msg(m) {
      const X = this.c.X;
      if (m.t === 'sample') { const id = X.mix_sample_alloc(m.data.length); this.c.f32(X.mix_sample_ptr(id), m.data.length).set(m.data); return; }
      if (m.t === 'batch') for (const o of m.ops) {
        if (o[0] === 0) { const h = X.mix_start(o[2], o[3], o[4], Math.max(0, o[5] - currentTime), o[6]); if (h) this.map.set(o[1], h); for (let k = 7; k + 1 < o.length; k += 2) X.mix_set(h, o[k], o[k + 1], 0); }
        else if (o[0] === 1) { const h = this.map.get(o[1]); if (h) X.mix_set(h, o[2], o[3], o[4]); if (o[2] === 14) this.map.delete(o[1]); }
        else if (o[0] === 2) this.c.f32(X.mix_listener_ptr(), 9).set(o[1]);
        else if (o[0] === 3) this.c.f32(X.mix_er_ptr(), 12).set(o[1]);
      }
    }
    process(_in, outs) {
      if (!this.c) return true;
      const X = this.c.X; X.mix_process();
      const o = this.c.f32(X.mix_out_ptr(), 1024), N = 128;
      // out layout: dry L R, send A L R, send B L R, ambience L R
      const put = (out, a, b) => { if (out?.[0]) { out[0].set(o.subarray(a * N, a * N + N)); out[1]?.set(o.subarray(b * N, b * N + N)); } };
      put(outs[0], 0, 1); put(outs[1], 6, 7); put(outs[2], 2, 3); put(outs[3], 4, 5);
      if ((this.k = (this.k || 0) + 1) % 375 === 0) { const s = new Uint32Array(X.memory.buffer, X.mix_stats_ptr(), 4); this.port.postMessage({ t: 'stats', s: [...s] }); }
      return true;
    }
  }
  registerProcessor('ew-mixer', EwMixer);
}

// a proxy AudioParam: the bed and emitter code keeps calling setTargetAtTime on it; the mixer hears it
class MixParam {
  constructor(m, vid, p, v) { this.m = m; this.vid = vid; this.p = p; this.value = v; }
  setTargetAtTime(v, t, tc) { this.value = v; this.m.op([1, this.vid, this.p, v, tc]); return this; }
  setValueAtTime(v) { this.value = v; this.m.op([1, this.vid, this.p, v, 0]); return this; }
  linearRampToValueAtTime(v, t) { this.value = v; this.m.op([1, this.vid, this.p, v, Math.max(0.005, (t - this.m.now()) / 3)]); return this; }
  exponentialRampToValueAtTime(v, t) { return this.linearRampToValueAtTime(v, t); }
  cancelScheduledValues() { return this; }
}

export class WasmMixer {
  constructor(ctx) { this.ctx = ctx; this.node = null; this.ready = false; this.ids = new WeakMap(); this.nextSample = 0; this.vid = 1; this.ops = []; this.stats = null; }
  now() { return this.ctx.currentTime; }
  async init(module) {
    const c = this.ctx; if (!c.audioWorklet || typeof AudioWorkletNode === 'undefined' || !module) return false;
    const url = URL.createObjectURL(new Blob([`(${workletMain.toString()})()`], { type: 'application/javascript' }));
    await c.audioWorklet.addModule(url);
    this.node = new AudioWorkletNode(c, 'ew-mixer', { numberOfInputs: 0, numberOfOutputs: 4, outputChannelCount: [2, 2, 2, 2] });
    const ok = new Promise(res => { this.node.port.onmessage = (e) => { if (e.data.t === 'ready') res(true); else if (e.data.t === 'stats') this.stats = e.data.s; }; });
    this.node.port.postMessage({ t: 'init', module });
    this.ready = await Promise.race([ok, new Promise(r => setTimeout(() => r(false), 4000))]);
    return this.ready;
  }
  // the buffer's samples, once (mono: the beds and one-shots are mono; stereo is folded down)
  sampleId(buf) {
    let id = this.ids.get(buf); if (id !== undefined) return id;
    const n = buf.length, ch = buf.numberOfChannels || 1, d = new Float32Array(n + 1);
    for (let c = 0; c < Math.min(2, ch); c++) { const s = buf.getChannelData(c); for (let i = 0; i < n; i++) d[i] += s[i] / Math.min(2, ch); }
    if (buf.sampleRate && buf.sampleRate !== this.ctx.sampleRate) this.rateOf = this.rateOf || new WeakMap();
    id = this.nextSample++; this.ids.set(buf, id);
    this.node.port.postMessage({ t: 'sample', data: d }, [d.buffer]);
    return id;
  }
  op(o) { this.ops.push(o); if (this.ops.length === 1) queueMicrotask(() => this.flush()); }
  flush() { if (!this.ops.length || !this.node) return; this.node.port.postMessage({ t: 'batch', ops: this.ops }); this.ops = []; }
  // start a voice: params [p, v, p, v, ...]; returns its id
  play(buf, { prio = 1, flags = 0, at = 0, offset = 0, params = [] } = {}) {
    const vid = this.vid++, sid = this.sampleId(buf), sr = buf.sampleRate || this.ctx.sampleRate;
    const rateFix = sr / this.ctx.sampleRate;
    const ps = params.slice(); const ri = ps.findIndex((x, i) => i % 2 === 0 && x === P.rate);
    if (ri >= 0) ps[ri + 1] *= rateFix; else if (rateFix !== 1) ps.push(P.rate, rateFix);
    this.op([0, vid, sid, prio, flags, at, offset, ...ps]);
    return vid;
  }
  set(vid, p, v, tc = 0) { this.op([1, vid, p, v, tc]); }
  stop(vid, fade = 0.03) { this.op([1, vid, P.stop, fade, 0]); }
  listener(a) { this.op([2, a]); }
  er(taps) { this.op([3, taps]); }
  param(vid, p, v) { return new MixParam(this, vid, p, v); }
}
