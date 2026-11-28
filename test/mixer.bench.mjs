// Benchmark of the WASM voice mixer (core/src/mixer.rs) in node: N looping voices in space, every one filtered,
// panned, ITD/head-shadowed, Doppler'd and sent to reverb A; prints ms per 128-frame block.
//   node test/mixer.bench.mjs [voices=1000] [wasm=src/core/pkg/core_bg.wasm] [blocks=2000]
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
const R = fileURLToPath(new URL('..', import.meta.url));
const { MixCore, P, F } = await import(R + 'src/audio/mixer.js');
const N = +process.argv[2] || 1000, wasm = process.argv[3] || R + 'src/core/pkg/core_bg.wasm', B = +process.argv[4] || 2000;
const { instance } = await WebAssembly.instantiate(readFileSync(wasm), {});
const m = new MixCore(instance.exports, 48000, 4096, 1024);
let seed = 7; const rnd = () => ((seed = (seed * 1103515245 + 12345) >>> 0) / 4294967296);
const ids = []; for (let k = 0; k < 8; k++) { const d = new Float32Array(48000 * 2); for (let i = 0; i < d.length; i++) d[i] = Math.sin(i * (0.01 + k * 0.003)) * 0.5 + (rnd() - 0.5) * 0.2; ids.push(m.addSample(d)); }
const st = m.addSample([new Float32Array(96000).fill(0.1), new Float32Array(96000).fill(-0.1)]);
m.listener([0, 64, 0, 0, 0, -1, 0, 0, 0]);
for (let i = 0; i < N; i++) {
  const h = m.start(i % 50 === 49 ? st : ids[i % 8], 1, F.loop | (i % 50 === 49 ? 0 : F.pos | F.air), 0, rnd());
  m.set(h, P.gain, 0.01); m.set(h, P.rate, 0.8 + rnd() * 0.4); m.set(h, P.lp, 2000 + rnd() * 8000); m.set(h, P.hp, i % 3 ? 0 : 120);
  m.set(h, P.x, (rnd() - 0.5) * 60); m.set(h, P.y, 64); m.set(h, P.z, (rnd() - 0.5) * 60); m.set(h, P.vx, rnd() * 10); m.set(h, P.maxD, 80); m.set(h, P.sendA, 0.3);
}
m.er([0.011, 0.3, 0.017, 0.25, 0.023, 0.2, 0.031, 0.15, 0.041, 0.1, 0.053, 0.08]);
for (let k = 0; k < 100; k++) m.process();
let bad = 0, pk = 0; const times = [];
for (let r = 0; r < 5; r++) {
  const t0 = performance.now();
  for (let k = 0; k < B / 5; k++) { const o = m.process(); if (k % 50 === 0) for (let i = 0; i < o.length; i++) { const v = o[i]; if (!Number.isFinite(v)) bad++; else if (Math.abs(v) > pk) pk = Math.abs(v); } }
  times.push((performance.now() - t0) / (B / 5));
}
times.sort((a, b) => a - b);
const ms = times[0], med = times[2];
console.log(`mixer simd ${instance.exports.mix_simd()} voices ${N}: best ${ms.toFixed(3)} ms, median ${med.toFixed(3)} ms per 128-frame block (${(med / (128 / 48)).toFixed(2)} of real time), stats ${JSON.stringify(m.stats())}, non-finite ${bad}, peak ${pk.toFixed(2)}`);
