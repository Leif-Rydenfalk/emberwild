// Adaptive quality controller (src/perf.js): lowers quality only when GPU-bound, climbs back with hysteresis.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Adaptive, LEVELS } from '../src/perf.js';

const run = (a, ms, frameMs, workMs) => { let changed = 0; for (let t = 0; t < ms; t += frameMs) if (a.push(frameMs, workMs)) changed++; return changed; };

test('steady 60 fps keeps full quality', () => {
  const a = new Adaptive(); run(a, 30000, 16.7, 6); assert.equal(a.level, 0);
});
test('GPU-bound 30 fps steps down fast (two levels when far over budget) and stops at the floor', () => {
  const a = new Adaptive(); run(a, 3000, 33.3, 6); assert.ok(a.level >= 2);
  run(a, 60000, 33.3, 6); assert.equal(a.level, LEVELS.length - 1);
  assert.ok(LEVELS.every(l => l.scaleMul >= 0.5));
});
test('CPU-bound slow frames never lower quality', () => {
  const a = new Adaptive(); run(a, 20000, 33.3, 30); assert.equal(a.level, 0);
});
test('recovers when frames are smooth again, and backs off after a failed climb', () => {
  const a = new Adaptive(); run(a, 6000, 33.3, 6); const low = a.level; assert.ok(low >= 2);
  run(a, 12000, 16.7, 6); assert.equal(a.level, low - 1);
  run(a, 3000, 33.3, 6); assert.ok(a.level >= low); assert.equal(a.failedUp, 1); assert.equal(a.retry, 16000);
});
test('long tab-switch frames are ignored', () => {
  const a = new Adaptive(); for (let i = 0; i < 50; i++) a.push(1000, 1); assert.equal(a.level, 0);
});
