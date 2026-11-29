// Adaptive quality controller (src/perf.js): lowers quality only when GPU-bound, climbs back with hysteresis.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Adaptive as A0, LEVELS } from '../src/perf.js';
// the controller's mechanics on a test ladder (the game's own ladder is a single level: one look, nothing ever lowered)
const TL = [0, 1, 2, 3, 4].map(k => ({ scaleMul: 1, fx: k >> 1 }));
class Adaptive extends A0 { constructor(o = {}) { super(Object.assign({ levels: TL }, o)); } }
test('the game ladder never lowers looks (a single level)', () => { assert.equal(LEVELS.length, 1); assert.equal(new A0().max, 0); });

const run = (a, ms, frameMs, workMs) => { let changed = 0; for (let t = 0; t < ms; t += frameMs) if (a.push(frameMs, workMs)) changed++; return changed; };

test('steady 60 fps keeps full quality', () => {
  const a = new Adaptive(); run(a, 30000, 16.7, 6); assert.equal(a.level, 0);
});
test('GPU-bound 30 fps steps down fast (two levels when far over budget) and stops at the floor', () => {
  const a = new Adaptive(); run(a, 3000, 33.3, 6); assert.ok(a.level >= 2);
  run(a, 60000, 33.3, 6); assert.equal(a.level, TL.length - 1);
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

// spike tracker (src/perf.js): names the top causes of a long frame, nothing on normal frames
import { SpikeTracker } from '../src/perf.js';
test('spike tracker: tick time split by system, outside-frame time and gc', () => {
  const s = new SpikeTracker(), tb = { n: 0, empires: 0, entities: 0 };
  s.begin(tb); s.lap('pump', 1); s.lap('tick', 2); s.lap('render', 5); assert.equal(s.end(16.7, 8, tb, 300), null);
  s.begin(tb); s.lap('pump', 1); tb.empires += 30; tb.entities += 4; s.lap('tick', 36); s.lap('render', 6);
  const sp = s.end(60, 43, tb, 250);
  assert.deepEqual(sp.top.map(c => c[0]), ['tick:empires', 'render', 'tick:entities']);
  assert.ok(s.causes.gc !== undefined, 'a 50 MB heap drop marks gc');
  s.begin(tb); s.lap('render', 3); const idle = s.end(90, 4, tb, 250);
  assert.equal(idle.top[0][0], 'outside');
  const out = s.sample(); assert.equal(out.n, 2); assert.equal(out.worst.length, 2); assert.equal(s.n, 0);
});
