import test from 'node:test';
import assert from 'node:assert/strict';
import { boltPath, fogFor, farTick, FAR } from '../src/farstorm.js';

test('a far bolt runs from the clouds to the ground with a fork', () => {
  let a = 7; const rnd = () => ((a = (a * 48271) % 2147483647) / 2147483647);
  const p = boltPath(rnd);
  assert.ok(p.length > 60 && p.length < 600, 'cubes ' + p.length);
  assert.equal(p[0][1], FAR.height); assert.ok(Math.min(...p.map(q => q[1])) < 3);
});
test('fog: never on the first day, some mornings, rarely all day, and the noon of a misty morning is clear', () => {
  assert.equal(fogFor(7, 0, 1000), 0);
  let morning = 0, all = 0;
  for (let d = 1; d <= 400; d++) { const m = fogFor(7, d, 500), n = fogFor(7, d, 8000); if (n === 1) all++; else { assert.equal(n, 0); if (m > 0) morning++; } }
  assert.ok(all > 10 && all < 60, 'whole days ' + all); assert.ok(morning > 70 && morning < 160, 'mornings ' + morning);
});
test('a far strike flashes, thunders far away, shows briefly and goes; nothing in clear weather', () => {
  const added = [], heard = [];
  const g = { player: { pos: { x: 0, y: 70, z: 0 }, health: 20 }, audio: { ambience: { thunder: (p) => heard.push(p) } }, scene: { add(m) { m.parent = this; added.push(m); }, remove(m) { added.splice(added.indexOf(m), 1); } } };
  let flash = 0;
  assert.equal(farTick(g, false, false, () => {}, () => 0), null);
  const pos = farTick(g, true, true, (k) => { flash = k; }, () => 0.001);
  assert.ok(Math.hypot(pos.x, pos.z) >= FAR.min - 1); assert.ok(flash > 0); assert.equal(heard.length, 1); assert.equal(added.length, 1);
  for (let i = 0; i < FAR.frames; i++) farTick(g, false, false, () => {});
  assert.equal(added.length, 0); assert.equal(g.player.health, 20);
});
