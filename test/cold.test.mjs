import test from 'node:test';
import assert from 'node:assert/strict';
import { coldStep, coldSlow, COLD } from '../src/systems/cold.js';

const run = (ctx, n) => { let c = 0, hurts = 0; for (let t = 0; t < n; t++) { const r = coldStep(c, { ...ctx, tick: t }); c = r.chill; if (r.hurt) hurts++; } return { c, hurts }; };
test('open rain with nothing on freezes you; damage is paced, not every tick', () => {
  const a = run({ raining: true }, COLD.max + 600);
  assert.equal(a.c, COLD.max); assert.ok(a.hurts >= 5 && a.hurts <= 12, 'hurts ' + a.hurts);
});
test('shelter, a fire or dry weather stop it and warm you back up', () => {
  for (const ctx of [{ raining: true, sheltered: true }, { raining: true, nearFire: true }, { raining: false }]) assert.equal(run(ctx, 900).hurts, 0);
  assert.equal(coldStep(100, { raining: false }).chill, 100 - COLD.coolPerTick);
});
test('armour slows the chill; a torch in open rain hisses and does not warm', () => {
  assert.ok(run({ raining: true, armourPieces: 4 }, 300).c < run({ raining: true }, 300).c);
  const t = coldStep(0, { raining: true, torchHeld: true }); assert.ok(t.hiss && t.chill > 0);
  assert.ok(coldSlow(COLD.max) < 1 && coldSlow(0) === 1);
});
