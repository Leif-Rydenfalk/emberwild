// Mob moves over cells whose sections are not loaded ask the generator (lodSample) for the ground: the mob loop has a
// few ms a tick of those cold lookups (PHYS.lodLeft, entities.js); the player's moves are never capped, and answers are
// the same as before once the lookups are allowed.
import './dom-stub.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { FakeWorld } from './fakeworld.mjs';
import { move, PHYS } from '../src/physics.js';

function setup() {
  const w = new FakeWorld({ fill: () => 0, loaded: () => false }); w.dim = 0;
  let calls = 0;
  w.game = { gen: { lodSample: (d, x, z) => { calls++; const t = performance.now(); while (performance.now() - t < 0.4); return { h: 60 + (x & 3) }; } } };
  const mk = (x) => ({ pos: { x, y: 100, z: 0 }, w: 0.2, h: 0.2 });
  return { w, mk, calls: () => calls };
}
test('uncapped: every unloaded column is sampled, the firefly flies on', () => {
  const { w, mk, calls } = setup(); PHYS.lodLeft = Infinity;
  const e = mk(5000.5), r = move(w, e, 0.1, 0.05, 0.1);
  assert.ok(calls() > 0); assert.ok(!r.hitX && !r.hitY && !r.hitZ); assert.ok(Math.abs(e.pos.x - 5000.6) < 1e-9);
});
test('capped: lookups stop once the share is spent, the answer is solid and not cached; the next tick resolves it', () => {
  const { w, mk, calls } = setup(); PHYS.lodLeft = 1;
  const a = mk(9000.5); move(w, a, 0.1, 0.05, 0.1); const n1 = calls();
  assert.ok(n1 <= 4, 'bounded by the share: ' + n1);
  assert.ok(PHYS.lodLeft <= 0);
  PHYS.lodLeft = Infinity;
  const b = mk(9000.5), r2 = move(w, b, 0.1, 0.05, 0.1);
  assert.ok(calls() > n1, 'asked again'); assert.ok(!r2.hitX && !r2.hitY && !r2.hitZ, 'free once answered');
});
