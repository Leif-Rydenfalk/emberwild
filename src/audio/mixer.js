// The WASM voice mixer (Leif: "the sound budget must be at least 10x ... using Rust and WASM"; never cut sound
// content for performance): one AudioWorkletNode runs core/src/mixer.rs, thousands of voices tracked, the
// loudest 1024 mixed per 128-frame block, in place of one Web Audio node chain per sound. Outputs (stereo):
//   0 world (sfxBus)  1 near (nearBus)  2 ambience (ambBus)  3 ui (uiBus)  4 music (musicBus)
//   5 send A (the room convolvers straight: gA/gB, an emitter's own room)  6 send B (verbSend: the probed room)
// The native ConvolverNodes, shelves, muffle and limiter stay on the output side (audio.js). When AudioWorklet
// or wasm is missing, or ?mixer=0 / EW_MIXER=0, the engine keeps its node-per-voice path.
//
//   MixCore     the wasm exports as a small API (node tests and the benchmark: test/mixer.bench.mjs)
//   WasmMixer   the main-thread side: each decoded buffer sent once (a SharedArrayBuffer when the page is
//               cross-origin isolated, else transferred), then play/set/stop records batched per tick
//   MixParam    a stand-in AudioParam (setTargetAtTime & co.) so node-style bed code drives mixer voices
import { compileModule } from '../core/core.js';
import { mixerWorkletURL } from './mixer-worklet.js';

export const P = { gain: 0, rate: 1, lp: 2, hp: 3, x: 4, y: 5, z: 6, vx: 7, vy: 8, vz: 9, pan: 10, maxD: 11, sendA: 12, sendB: 13, stop: 14, loop: 15, bus: 16, loopStart: 17, loopEnd: 18, prio: 19 };
export const F = { loop: 1, pos: 2, noAtt: 8, air: 16 };
export const BUSES = { world: 0, near: 1, amb: 2, ui: 3, music: 4 };
export const BLOCK = 128, NOUT = 7, MAX_VOICES = 4096, AUDIBLE = 1024;
const SAMPLE_CAP = 768 * 1024 * 1024;     // bytes of decoded audio inside the worklet before new buffers fall back to nodes

export class MixCore {
  constructor(exports, sr, max = MAX_VOICES, audible = AUDIBLE) { this.X = exports; this.X.mix_init(sr, max, audible); this.sr = sr; }
  f32(ptr, n) { return new Float32Array(this.X.memory.buffer, ptr, n); }
  // data: Float32Array (mono) or [left, right]
  addSample(data, rate = 1) {
    const chs = Array.isArray(data) ? data : [data], n = chs[0].length, id = this.X.mix_sample_alloc(n, chs.length, rate);
    const v = this.f32(this.X.mix_sample_ptr(id), (n + 1) * chs.length); chs.forEach((d, c) => v.set(d, c * (n + 1)));
    return id;
  }
  free(id) { this.X.mix_sample_free(id); }
  start(sample, prio = 1, flags = 0, delay = 0, offset = 0) { return this.X.mix_start(sample, prio, flags, delay, offset); }
  set(h, p, v, tc = 0) { this.X.mix_set(h, p, v, tc); }
  alive(h) { return !!this.X.mix_alive(h); }
  listener(a) { this.f32(this.X.mix_listener_ptr(), 9).set(a); }
  er(taps) { this.f32(this.X.mix_er_ptr(), 12).set(taps); }
  process() { this.X.mix_process(); return this.f32(this.X.mix_out_ptr(), BLOCK * 2 * NOUT); }
  stats() { const s = new Uint32Array(this.X.memory.buffer, this.X.mix_stats_ptr(), 8); return { active: s[0], mixed: s[1], virtual: s[2], steals: s[3], lanes: s[4], samples: s[5], sampleMB: s[6] / 100, starts: s[7] }; }
}

// a stand-in AudioParam: the bed and emitter code keeps calling setTargetAtTime on it; the mixer hears it
export class MixParam {
  constructor(m, vid, p, v, scale = 1) { this.m = m; this.vid = vid; this.p = p; this.v = v; this.scale = scale; this.defaultValue = v; }
  get value() { return this.v; }
  set value(v) { this.v = v; this.m.set(this.vid, this.p, v * this.scale, 0); }
  setTargetAtTime(v, t, tc) { this.v = v; this.m.set(this.vid, this.p, v * this.scale, Math.max(0, tc || 0), t); return this; }
  setValueAtTime(v, t) { this.v = v; this.m.set(this.vid, this.p, v * this.scale, 0, t); return this; }
  linearRampToValueAtTime(v, t) { this.v = v; this.m.set(this.vid, this.p, v * this.scale, Math.max(0.005, (t - this.m.now()) / 3)); return this; }
  exponentialRampToValueAtTime(v, t) { return this.linearRampToValueAtTime(v, t); }
  setValueCurveAtTime(c, t, d) { return c?.length ? this.linearRampToValueAtTime(c[c.length - 1], t + d) : this; }
  cancelScheduledValues() { return this; }
  cancelAndHoldAtTime() { return this; }
}

export function mixerWanted() {
  try {
    if (globalThis.EW_MIXER === 0 || globalThis.EW_MIXER === false) return false;
    const q = globalThis.location?.search ? new URLSearchParams(globalThis.location.search).get('mixer') : null;
    if (q === '0' || q === 'off') return false;
    if (globalThis.localStorage?.getItem?.('ew.mixer') === '0') return false;
  } catch {}
  return true;
}

export class WasmMixer {
  constructor(ctx) {
    this.ctx = ctx; this.node = null; this.ready = false; this.failed = null; this.ids = new WeakMap(); this.nextSample = 1; this.vid = 1;
    this.ops = []; this.queued = false; this.stats = null; this.bytes = 0; this.sizes = new Map(); this.simd = 0;
    this.shared = !!globalThis.crossOriginIsolated && typeof SharedArrayBuffer === 'function';
    this.fin = typeof FinalizationRegistry === 'function' ? new FinalizationRegistry((id) => this.freeSample(id)) : null;
  }
  now() { return this.ctx.currentTime; }
  // load the worklet and the wasm; false (and the node path stays) when anything is missing
  // (no timeout by default: a context made before the first gesture is suspended and its processor may only
  // answer once it runs; the node path plays meanwhile)
  async init({ max = MAX_VOICES, audible = AUDIBLE, timeout = 0 } = {}) {
    const c = this.ctx;
    try {
      if (!c?.audioWorklet || typeof AudioWorkletNode === 'undefined' || typeof WebAssembly === 'undefined')   // which one, and whether the page is a secure context (the metrics report carries it)
        // (round 7) the cause on Leif's Mac 2026-11-30..12-01: the page was http://127.0.0.1:8765 (ops-1's tailnet
        // address, plain http), not a secure context, and Chrome exposes AudioWorklet only to https / localhost pages.
        // On https://play.ce-net.com (from 2026-12-01 13:27) the mixer runs on his M1 (ready, simd 1).
        throw new Error(`no AudioWorklet/WebAssembly (worklet ${!!c?.audioWorklet}, node ${typeof AudioWorkletNode}, wasm ${typeof WebAssembly}, secure ${globalThis.isSecureContext}, ctx ${c?.constructor?.name}, ${globalThis.location?.protocol || ''}//${globalThis.location?.host || ''})` + (globalThis.isSecureContext === false ? ': not a secure context (plain http); AudioWorklet needs https or localhost' : ''));
      const url = mixerWorkletURL();
      await c.audioWorklet.addModule(url); try { URL.revokeObjectURL(url); } catch {}
      const module = await compileModule();
      if (!WebAssembly.Module.exports(module).some(e => e.name === 'mix_process')) throw new Error('core wasm has no mixer (npm run build:core)');
      this.node = new AudioWorkletNode(c, 'ew-mixer', { numberOfInputs: 0, numberOfOutputs: NOUT, outputChannelCount: new Array(NOUT).fill(2) });
      const ok = new Promise((res) => {
        this.node.port.onmessage = (e) => {
          const m = e.data;
          if (m.t === 'ready') { this.simd = m.simd; res(true); }
          else if (m.t === 'stats') this.stats = m;
          else if (m.t === 'error') { this.failed = m.msg; res(false); }
        };
      });
      this.node.onprocessorerror = (e) => { this.failed = 'processor error ' + (e?.message || ''); this.ready = false; };
      try { this.node.port.postMessage({ t: 'init', module, max, audible }); }
      catch { this.node.port.postMessage({ t: 'init', bytes: await (await fetch(new URL('../core/pkg/core_bg.wasm', import.meta.url))).arrayBuffer(), max, audible }); }   // a Module that cannot be posted: the bytes
      this.ready = await (timeout > 0 ? Promise.race([ok, new Promise(r => setTimeout(() => r(false), timeout))]) : ok);
      if (!this.ready) { this.failed ||= 'timeout'; try { this.node.disconnect(); } catch {} this.node = null; }
    } catch (e) { this.failed = String(e?.message || e); this.ready = false; this.node = null; }
    return this.ready;
  }
  // dests[k]: the node(s) output k feeds
  connect(dests) { dests.forEach((d, k) => { for (const n of [].concat(d || [])) if (n) this.node.connect(n, k, 0); }); }
  disconnect() { try { this.node?.disconnect(); } catch {} this.ready = false; }

  // ---------------------------------------------------------------- samples (each buffer once)
  sampleId(buf) {
    let id = this.ids.get(buf); if (id !== undefined) return id;
    const n = buf.length | 0, chans = Math.min(2, buf.numberOfChannels || 1); if (n < 2) return -1;
    const L = buf.getChannelData(0), R = chans > 1 ? buf.getChannelData(1) : null;
    let stereo = !!R; if (stereo) { stereo = false; for (let i = 0; i < n; i += 7) if (L[i] !== R[i]) { stereo = true; break; } }   // identical channels: one plane
    const ch = stereo ? 2 : 1, bytes = (n + 1) * ch * 4;
    if (this.bytes + bytes > SAMPLE_CAP) return -1;
    const data = new Float32Array(this.shared ? new SharedArrayBuffer(bytes) : new ArrayBuffer(bytes));
    data.set(L, 0); if (stereo) data.set(R, n + 1);
    id = this.nextSample++; this.ids.set(buf, id); this.bytes += bytes; this.sizes.set(id, bytes);
    const msg = { t: 'sample', id, frames: n, ch, rate: (buf.sampleRate || this.ctx.sampleRate) / this.ctx.sampleRate, data };
    this.flush();      // the sample before any play that uses it
    if (this.shared) this.node.port.postMessage(msg); else this.node.port.postMessage(msg, [data.buffer]);
    this.fin?.register(buf, id);
    return id;
  }
  freeSample(id) { this.bytes -= this.sizes.get(id) || 0; this.sizes.delete(id); try { this.node?.port.postMessage({ t: 'free', id }); } catch {} }

  // ---------------------------------------------------------------- records, one batch per tick
  push(...rec) { for (const x of rec) this.ops.push(x); if (!this.queued) { this.queued = true; queueMicrotask(() => this.flush()); } }
  flush() {
    this.queued = false; if (!this.ops.length || !this.node) { this.ops.length = 0; return; }
    const a = Float64Array.from(this.ops); this.ops.length = 0;
    this.node.port.postMessage({ t: 'batch', ops: a }, [a.buffer]);
  }
  // start a voice: params { [P.x]: v, ... } or [[p, v], ...]; returns its id (0 when the buffer could not go in)
  play(buf, { prio = 1, flags = 0, at = 0, offset = 0, params = null } = {}) {
    if (!this.ready) return 0;
    const sid = this.sampleId(buf); if (sid < 0) return 0;
    const vid = this.vid++, list = Array.isArray(params) ? params : params ? Object.entries(params).map(([k, v]) => [+k, v]) : [];
    this.push(0, vid, sid, prio, flags, at || this.now(), offset, list.length); for (const [p, v] of list) this.push(p, v);
    return vid;
  }
  set(vid, p, v, tc = 0, at = 0) { if (vid) this.push(1, vid, p, v, tc, at || 0); }
  stop(vid, fade = 0.03, at = 0) { if (vid) this.push(4, vid, fade, at || 0); }
  listener(x, y, z, fx, fy, fz, vx = 0, vy = 0, vz = 0) { this.push(2, x, y, z, fx, fy, fz, vx, vy, vz); }
  er(taps) { this.push(3, ...taps.slice(0, 12)); }
  param(vid, p, v, scale = 1) { return new MixParam(this, vid, p, v, scale); }

  // a looping bed shaped like the node chains the bed code builds (src -> filter -> gain [-> panner] -> bus,
  // [gain -> send]): { src.playbackRate, src.stop(t), filt.frequency, gain.gain, pan.positionX/Y/Z, wg.gain }
  // all stand-in params. o: { bus, pos, rate, lp, hp, gain, offset, loopStart, loopEnd, prio, att, air, maxD }
  bed(buf, o = {}) {
    const flags = F.loop | (o.pos ? F.pos : 0) | (o.att ? 0 : F.noAtt) | (o.air ? F.air : 0);
    const g0 = o.gain ?? 0.0001, lp = o.lp ?? 0, rate = o.rate ?? 1, sendA = o.sendA ?? 0;
    const params = [[P.bus, BUSES[o.bus || 'amb'] ?? 2], [P.gain, g0], [P.rate, rate], [P.lp, lp], [P.hp, o.hp || 0], [P.sendA, sendA], [P.maxD, o.maxD || 10000]];
    if (o.pos) params.push([P.x, o.pos.x], [P.y, o.pos.y], [P.z, o.pos.z]);
    if (o.loopStart) params.push([P.loopStart, o.loopStart]); if (o.loopEnd) params.push([P.loopEnd, o.loopEnd]);
    const vid = this.play(buf, { prio: o.prio ?? 1, flags, offset: o.offset || 0, params }); if (!vid) return null;
    const m = this, noop = () => {}, node = (x) => Object.assign({ connect: noop, disconnect: noop }, x);
    return {
      mix: true, vid,
      src: node({ buffer: buf, loop: true, playbackRate: this.param(vid, P.rate, rate), start: noop, stop(t) { m.stop(vid, 0.03, t); } }),
      filt: node({ type: 'lowpass', Q: { value: 0 }, frequency: this.param(vid, P.lp, lp || 20000) }),
      gain: node({ gain: this.param(vid, P.gain, g0) }),
      wg: node({ gain: this.param(vid, P.sendA, sendA) }),
      pan: o.pos ? node({ positionX: this.param(vid, P.x, o.pos.x), positionY: this.param(vid, P.y, o.pos.y), positionZ: this.param(vid, P.z, o.pos.z), setPosition(x, y, z) { m.set(vid, P.x, x); m.set(vid, P.y, y); m.set(vid, P.z, z); } }) : null,
      stop(t = 0, fade = 0.03) { m.stop(vid, fade, t); },
    };
  }
  report() {
    const s = this.stats?.s;
    return { ready: this.ready, simd: this.simd, failed: this.failed, shared: this.shared, mb: +(this.bytes / 1048576).toFixed(1),
      active: s?.[0] ?? 0, mixed: s?.[1] ?? 0, virtual: s?.[2] ?? 0, steals: s?.[3] ?? 0, lanes: s?.[4] ?? 0, samples: s?.[5] ?? 0, starts: s?.[7] ?? 0,
      ms: +(this.stats?.ms ?? 0).toFixed(3), peakMs: this.stats?.peak ?? 0 };
  }
}
