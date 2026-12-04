// The item pickup pop (Leif 2026-12-04): the pickup code plays item_pop, a pitched-up recorded plop; a quick run of
// pickups climbs in pitch and resets after a pause.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import '../src/blocks.js';
import { SAMPLED, popRate } from '../src/audio/sfx.js';

test('pitched up, and a quick run climbs then resets', () => {
  const run = [0, 100, 200, 300].map(t => popRate(10000 + t, 0.5, 0.5));
  assert.ok(run[0] > 1.4, 'bright');
  assert.ok(run.every((r, i) => !i || r > run[i - 1]), 'climbs ' + run);
  assert.equal(popRate(20000, 0.5, 0.5), run[0]);
  const spread = Array.from({ length: 200 }, (_, i) => popRate(30000 + i * 1000));
  assert.ok(Math.max(...spread) - Math.min(...spread) > 0.8, 'randomised');
  for (let i = 0; i < 40; i++) popRate(40000 + i * 50, 1, 0);
  assert.ok(popRate(42050, 0.5, 0.5) < 2.4, 'bounded');
});
test('the pickup code asks for it', () => {
  assert.match(readFileSync(new URL('../src/entities.js', import.meta.url), 'utf8'), /play\('item_pop'\)[^\n]*emit\('pickup'/);
  assert.equal(SAMPLED.item_pop().l[0][0], 'pickup');
});
