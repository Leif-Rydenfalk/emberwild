import { readFileSync } from 'node:fs';
const R = './';
const { MixCore, P, F } = await import(R + 'src/audio/mixer.js');
const { instance } = await WebAssembly.instantiate(readFileSync(R + 'src/core/pkg/core_bg.wasm'), {});
const m = new MixCore(instance.exports, 48000);
const ids = []; for (let k = 0; k < 8; k++) { const d = new Float32Array(48000 * 2); for (let i = 0; i < d.length; i++) d[i] = Math.sin(i * (0.01 + k * 0.003)) * 0.5 + (Math.random() - 0.5) * 0.2; ids.push(m.addSample(d)); }
m.listener([0, 64, 0, 0, 0, -1, 0, 0, 0]);
const N = +process.argv[2] || 1000;
for (let i = 0; i < N; i++) {
  const h = m.start(ids[i % 8], 1, F.loop | F.pos, 0, Math.random());
  m.set(h, P.gain, 0.01); m.set(h, P.rate, 0.8 + Math.random() * 0.4); m.set(h, P.lp, 2000 + Math.random() * 8000); m.set(h, P.hp, i % 3 ? 0 : 120);
  m.set(h, P.x, (Math.random() - 0.5) * 60); m.set(h, P.y, 64); m.set(h, P.z, (Math.random() - 0.5) * 60); m.set(h, P.vx, Math.random() * 10); m.set(h, P.maxD, 80); m.set(h, P.sendA, 0.3);
}
m.er([0.011, 0.3, 0.017, 0.25, 0.023, 0.2, 0.031, 0.15, 0.041, 0.1, 0.053, 0.08]);
for (let k = 0; k < 50; k++) m.process();
const B = 2000, t0 = performance.now(); let bad = 0, pk = 0;
for (let k = 0; k < B; k++) { const o = m.process(); for (let i = 0; i < o.length; i += 7) { const v = o[i]; if (!Number.isFinite(v)) bad++; else if (Math.abs(v) > pk) pk = Math.abs(v); } }
const ms = (performance.now() - t0) / B;
console.log(`voices ${N}: ${ms.toFixed(3)} ms per 128-frame block (${(ms / (128 / 48)).toFixed(2)} of real time), stats ${JSON.stringify(m.stats())}, non-finite ${bad}, peak ${pk.toFixed(2)}`);
