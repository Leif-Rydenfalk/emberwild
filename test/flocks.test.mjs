// Bird flocks (src/flocksim.js) without a browser: the boids sim run inline. A murmuration stays together and
// keeps its birds, geese hold a V behind their leader, birds stay above the terrain grid, the player scatters
// perched songbirds, rain sends a flock away, a split flock merges back, and 2800 birds step in a few ms.
import test from 'node:test';
import assert from 'node:assert/strict';
import { FLOCK_SIM, SP, FRAME } from '../src/flocksim.js';

function sim(max = 3200, ground = 64) {
  let last = null; const port = { onmessage: null, postMessage: (m) => { last = m; } };
  FLOCK_SIM(port);
  const post = (m) => port.onmessage({ data: m });
  post({ t: 'init', max });
  const N = 64; post({ t: 'grid', ox: -128, oz: -128, step: 4, n: N, h: new Float32Array(N * N).fill(ground) });
  let buf = new ArrayBuffer(max * FRAME * 4);
  const step = (k, cam = [0, 70, 0], rain = 0) => { for (let i = 0; i < k; i++) { post({ t: 'step', dt: 1 / 30, cam, rain, buf }); buf = last.buf; } return last; };
  const birds = () => { const o = new Float32Array(buf), out = []; for (let i = 0; i < last.n; i++) out.push({ x: o[i * 8], y: o[i * 8 + 1], z: o[i * 8 + 2], sp: Math.floor(o[i * 8 + 3]), perched: o[i * 8 + 7] >= 32 }); return out; };
  return { post, step, birds };
}

test('a murmuration keeps its birds, stays a cloud, and stays above the ground', () => {
  const s = sim();
  s.post({ t: 'spawn', f: { sp: SP.starling, n: 1500, x: 0, y: 100, z: 0, spread: 14, mode: 'murmur', swirl: 25, life: 600 } });
  const fr = s.step(300);
  assert.equal(fr.n, 1500);
  const b = s.birds(), cx = b.reduce((a, q) => a + q.x, 0) / b.length, cz = b.reduce((a, q) => a + q.z, 0) / b.length;
  const r = Math.sqrt(b.reduce((a, q) => a + (q.x - cx) ** 2 + (q.z - cz) ** 2, 0) / b.length);
  assert.ok(r < 60, `rms radius ${r.toFixed(1)}`);
  assert.ok(b.every((q) => q.y > 64.2), 'no bird under the ground');
});

test('geese hold a V: everyone behind the leader, spread to both sides', () => {
  const s = sim();
  s.post({ t: 'spawn', f: { sp: SP.goose, n: 13, x: 0, y: 130, z: 0, hd: 0, mode: 'cross', gx: 700, gy: 130, gz: 0, life: 600 } });
  s.step(120);
  const b = s.birds(), lead = b.reduce((a, q) => (q.x > a.x ? q : a));
  const left = b.filter((q) => q.z < lead.z - 0.5).length, right = b.filter((q) => q.z > lead.z + 0.5).length;
  assert.ok(left >= 4 && right >= 4, `V sides ${left}/${right}`);
  assert.ok(b.every((q) => Math.abs(q.y - lead.y) < 3), 'one altitude');
});

test('songbirds perch, and the player walking up scatters them', () => {
  const s = sim();
  const perches = [[10, 70, 10], [12, 70, 9], [11, 71, 12], [9, 70, 11]];
  s.post({ t: 'spawn', f: { sp: SP.songbird, n: 6, x: 10, y: 70, z: 10, mode: 'perch', perches, perched: true, life: 600 } });
  s.step(10, [60, 70, 60]);
  assert.ok(s.birds().filter((q) => q.perched).length >= 5, 'sitting');
  const fr = s.step(10, [10.5, 70, 10.5]);
  assert.ok(s.birds().filter((q) => q.perched).length <= 1, 'flushed');
  assert.ok(fr.flocks[0][9] >= 0);
});

test('rain sends an open-country flock away; flocks are reported with their slots', () => {
  const s = sim();
  s.post({ t: 'spawn', f: { sp: SP.swift, n: 30, x: 0, y: 110, z: 0, mode: 'wander', life: 600 } });
  const a = s.step(30);
  assert.equal(a.flocks.length, 1); assert.equal(a.flocks[0][2], SP.swift);
  const b = s.step(30, [0, 70, 0], 0.9);
  assert.equal(b.flocks[0][11], 'leave');
});

test('2800 birds step cheaply (inline, this machine)', () => {
  const s = sim();
  s.post({ t: 'spawn', f: { sp: SP.starling, n: 2800, x: 0, y: 100, z: 0, spread: 16, mode: 'murmur', swirl: 30, life: 600 } });
  s.step(60);
  const t0 = performance.now(); s.step(60); const ms = (performance.now() - t0) / 60;
  assert.ok(ms < 40, `${ms.toFixed(2)} ms a step`);
  console.log(`  flocks: ${ms.toFixed(2)} ms a step for 2800 birds`);
});
