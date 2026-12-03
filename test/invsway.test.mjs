// The inventory moves with you (src/invsway.js): the spring swings and comes to rest, a hard stop is told from a slow one.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spring, swing, stopDetector, liquidColor } from '../src/invsway.js';

test('a push swings it, bounded, and it comes fully to rest', () => {
  const s = spring(); let max = 0;
  swing(s, -90, 1 / 60); for (let i = 0; i < 30; i++) max = Math.max(max, Math.abs(swing(s, 0, 1 / 60)));
  assert.ok(max > 3 && max <= 28);
  for (let i = 0; i < 600; i++) swing(s, 0, 1 / 60);
  assert.deepEqual([s.a, s.v], [0, 0]);
  assert.ok(Math.abs(swing(spring(), 1e6, 1)) <= 28);
});
test('a sudden stop spills once; slowing down gently or standing does not', () => {
  const d = stopDetector(), dt = 1 / 60;
  assert.equal(d(0, dt), false); assert.equal(d(0.25, dt), false);
  assert.equal(d(0.02, dt), true); assert.equal(d(0, dt), false);
  const g = stopDetector(); let hit = false;
  for (let v = 0.25; v > 0; v -= 0.002) hit ||= g(v, dt);
  assert.equal(hit, false);
});
test('which things hold a liquid', () => {
  assert.equal(liquidColor('bucket'), ''); assert.equal(liquidColor('iron_sword'), '');
  assert.equal(liquidColor('water_bucket'), '#3a7aff'); assert.equal(liquidColor('lava_bucket'), '#ff8a1a'); assert.equal(liquidColor('cod_bucket'), '#3a7aff');
});

test('through the frame loop: a blow jolts a carried thing; at rest nothing is written', async () => {
  const { startSway } = await import('../src/invsway.js');
  let frame; globalThis.requestAnimationFrame = (f) => { frame = f; };
  const img = { tagName: 'IMG', style: {} }, el = { firstElementChild: img, classList: { contains: () => false } };
  const p = { vel: { x: 0, y: 0, z: 0 }, yaw: 0, hurtTime: 0 }, ui = { game: { player: p }, cursor: null };
  startSway(ui, { querySelectorAll: () => [el] });
  let t = performance.now(); const run = (n) => { for (let i = 0; i < n; i++) frame(t += 16); };
  run(10); assert.equal(img.style.rotate, undefined);
  p.hurtTime = 10; let seen = false; for (let i = 0; i < 20; i++) { run(1); seen ||= !!img.style.rotate; }
  assert.ok(seen, 'jolted');
  run(600); assert.equal(img.style.rotate, '', 'and settles');
  delete globalThis.requestAnimationFrame;
});
