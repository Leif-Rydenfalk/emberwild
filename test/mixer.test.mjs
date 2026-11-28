// The WASM voice mixer end to end in node: core/src/mixer.rs (the shipped src/core/pkg/core_bg.wasm), the real
// AudioWorkletProcessor (src/audio/mixer-worklet.js) run in-process behind a fake port, the main-thread
// WasmMixer protocol (src/audio/mixer.js), and audio.js routing sample voices and beds into it with no nodes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import './fakeaudio.mjs';
import { MixCore, WasmMixer, P, F, NOUT } from '../src/audio/mixer.js';
import { processorMain } from '../src/audio/mixer-worklet.js';
import { Audio } from '../src/audio.js';

const WASM = readFileSync(new URL('../src/core/pkg/core_bg.wasm', import.meta.url));
const rms = (a) => Math.sqrt(a.reduce((s, x) => s + x * x, 0) / a.length);
const tone = (n, f, sr) => { const d = new Float32Array(n); for (let i = 0; i < n; i++) d[i] = Math.sin(2 * Math.PI * f * i / sr) * 0.5; return d; };
const fakeBuf = (chs, sr) => ({ length: chs[0].length, numberOfChannels: chs.length, sampleRate: sr, duration: chs[0].length / sr, getChannelData: (c) => chs[c] });

test('MixCore: 1000 voices mix cleanly, the rest go virtual', async () => {
  const { instance } = await WebAssembly.instantiate(WASM, {});
  const m = new MixCore(instance.exports, 48000, 2048, 1024);
  const s = m.addSample(tone(48000, 440, 48000));
  m.listener([0, 0, 0, 0, 0, -1, 0, 0, 0]);
  for (let i = 0; i < 1500; i++) { const h = m.start(s, 1, F.loop | F.pos | F.air, 0, i / 1500); m.set(h, P.gain, 0.002); m.set(h, P.rate, 0.7 + (i % 17) * 0.037); m.set(h, P.x, (i % 40) - 20); m.set(h, P.z, -((i * 7) % 40)); m.set(h, P.lp, 3000); m.set(h, P.sendA, 0.2); m.set(h, P.maxD, 80); }
  let o; for (let k = 0; k < 20; k++) o = m.process();
  const st = m.stats();
  assert.equal(st.active, 1500); assert.equal(st.mixed, 1024); assert.equal(st.virtual, 476);
  assert.ok(o.every(Number.isFinite)); assert.ok(rms(o.subarray(0, 128)) > 0.001, 'world bus has sound');
  assert.ok(rms(o.subarray(5 * 256, 5 * 256 + 128)) > 0.0001, 'send A has sound');
  assert.equal(instance.exports.mix_simd(), 1, 'built with simd128');
});

// the real processor behind a fake port
async function worklet(sr) {
  let Proc = null; const fromProc = [];
  globalThis.sampleRate = sr; globalThis.currentTime = 0;
  globalThis.AudioWorkletProcessor = class { constructor() { this.port = { postMessage: (m) => fromProc.push(m), onmessage: null }; } };
  globalThis.registerProcessor = (name, cls) => { assert.equal(name, 'ew-mixer'); Proc = cls; };
  processorMain();
  const proc = new Proc();
  proc.port.onmessage({ data: { t: 'init', bytes: WASM, max: 1024, audible: 256 } });
  for (let k = 0; k < 50 && !fromProc.some(m => m.t === 'ready'); k++) await new Promise(r => setTimeout(r, 10));
  assert.ok(fromProc.some(m => m.t === 'ready' && m.outs === NOUT), 'the processor is up');
  const outs = Array.from({ length: NOUT }, () => [new Float32Array(128), new Float32Array(128)]);
  const run = (blocks = 1) => { for (let k = 0; k < blocks; k++) { proc.process([], outs); globalThis.currentTime += 128 / sr; } return outs; };
  return { proc, run, fromProc };
}
function wire(ctx, proc) {
  const m = new WasmMixer(ctx);
  m.node = { port: { postMessage: (msg) => proc.port.onmessage({ data: msg }) }, connect() {}, disconnect() {} };
  m.ready = true; m.now = () => globalThis.currentTime;
  return m;
}

test('worklet protocol: a buffer goes in once, plays, glides and stops', async () => {
  const sr = 4000, { proc, run } = await worklet(sr);
  const m = wire({ sampleRate: sr, currentTime: 0 }, proc);
  const buf = fakeBuf([tone(4000, 300, sr)], sr);
  const a = m.play(buf, { params: [[P.gain, 0.5], [P.bus, 2]] }), b = m.play(buf, { params: [[P.gain, 0.25]] });
  assert.equal(m.sampleId(buf), 1, 'one sample id for the buffer'); assert.equal(proc.sids.size, 1);
  m.flush(); let o = run(2);
  assert.ok(rms(o[2][0]) > 0.15 && rms(o[0][0]) > 0.07, `ambience ${rms(o[2][0])} world ${rms(o[0][0])}`);
  m.set(a, P.gain, 0, 0.01); m.stop(b, 0.01); m.flush(); o = run(40);
  assert.ok(rms(o[2][0]) < 1e-3 && rms(o[0][0]) < 1e-6, 'glided out and stopped');
  // a stereo bed keeps its sides; a play due later waits, and so do its params
  const st = fakeBuf([new Float32Array(4000).fill(0.4), new Float32Array(4000).fill(-0.2)], sr);
  const bed = m.bed(st, { bus: 'music', gain: 1 }); bed.gain.gain.setTargetAtTime(1, 0, 0); m.flush(); o = run(2);
  assert.ok(Math.abs(o[4][0][64] - 0.4) < 0.01 && Math.abs(o[4][1][64] + 0.2) < 0.01, `stereo ${o[4][0][64]} ${o[4][1][64]}`);
  const later = m.play(buf, { at: globalThis.currentTime + 1, params: [[P.gain, 1], [P.bus, 3]] }); m.set(later, P.lp, 500); m.flush();
  o = run(4); assert.ok(rms(o[3][0]) < 1e-6, 'not yet'); assert.equal(proc.later.length, 2);
  o = run(Math.ceil(1.1 * sr / 128)); assert.ok(rms(o[3][0]) > 0.05, 'started on time'); assert.equal(proc.later.length, 0);
});

test('audio.js: sample voices and beds play in the mixer with no nodes; synth parts still get their chain', async () => {
  const a = new Audio(); a.start(); const ctx = a.ctx;
  const { proc, run } = await worklet(ctx.sampleRate);
  const m = wire(ctx, proc); m.now = () => ctx.currentTime;
  a.mixer = m; a.mixBus = new Map([[a.sfxBus, 0], [a.nearBus, 1], [a.ambBus, 2], [a.uiBus, 3], [a.musicBus, 4]]);
  const buf = ctx.createBuffer(1, 4000, ctx.sampleRate); buf.getChannelData(0).set(tone(4000, 200, ctx.sampleRate)); buf.numberOfChannels = 1;
  const made = a.made;
  for (let i = 0; i < 300; i++) { const v = a.voice(1, { x: (i % 20) - 10, y: 64, z: 5 + (i % 7) }, 40, 0.4, 'sfx', { air: true, wet: 0.2 }); assert.ok(v, 'never refused for nodes'); a.sample(v, v.t, buf, { rate: 1, lp: 3000 }); a.done(v); }
  assert.equal(a.made, made, 'no nodes for 300 sample voices'); assert.equal(a.mixN, 300);
  a.updateListener({ player: { pos: { x: 0, y: 62.4, z: 0 }, yaw: 0, pitch: 0, vel: { x: 0, y: 0, z: 0 } } });
  m.flush(); run(3);
  const st = Array.from(new Uint32Array(proc.X.memory.buffer, proc.X.mix_stats_ptr(), 8));
  assert.equal(st[0], 300, `300 voices in the mixer (${st})`);
  // a synth part on a mixer voice builds its panner/air/send chain on demand
  const v = a.voice(1, { x: 20, y: 64, z: 0 }, 40, 0.4, 'sfx', { air: true, wet: 0.2 });
  assert.ok(a.osc(v, v.t, { f: 440, dur: 0.2 })); assert.ok(a.made - made >= 5, 'chain + osc nodes'); assert.equal(ctx.created, a.made);
  // a song's own gain (v.dest set by the caller) stays on nodes
  const w = a.voice(1, null, 0, 0.5, 'music'); w.dest = a.musicBus; const n0 = a.made; a.sample(w, w.t, buf, {}); assert.ok(a.made > n0, 'custom dest: node path');
  // an ambience bed: a mixer voice, driven by the same param calls
  const bed = a.ambience.makeBed('test', { buf, pos: { x: 4, y: 64, z: 0 }, f: 3000 });
  assert.ok(bed?.mix && bed.n === 0, 'bed in the mixer'); bed.gain.gain.setTargetAtTime(0.5, ctx.currentTime, 0.1); bed.filt.frequency.setTargetAtTime(1500, ctx.currentTime, 0.1); a.setPos(bed.pan, { x: 5, y: 64, z: 1 }, 0.5);
  for (const s of bed.srcs) s.stop(ctx.currentTime);
  m.flush(); run(2);
  assert.ok(a.report({}).mixer.ready);
});
