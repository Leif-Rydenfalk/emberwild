// The item pickup pop (Leif 2026-12-04): the pickup code plays item_pop, a pitched-up recorded plop; a quick run of
// pickups climbs in pitch and resets after a pause.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import '../src/blocks.js';
import { SAMPLED, popRate } from '../src/audio/sfx.js';

test('pitched up, and a quick run climbs then resets', () => {
  const run = [0, 100, 200, 300].map(t => popRate(10000 + t, 0));
  assert.ok(run[0] > 1.4, 'bright');
  assert.ok(run.every((r, i) => !i || r > run[i - 1]), 'climbs ' + run);
  assert.equal(popRate(20000, 0), run[0]);
  for (let i = 0; i < 40; i++) popRate(20000 + i * 50, 1);
  assert.ok(popRate(22050, 1) < 2.6, 'bounded');
});
test('the pickup code asks for it', () => {
  assert.match(readFileSync(new URL('../src/entities.js', import.meta.url), 'utf8'), /play\('item_pop'\)[^\n]*emit\('pickup'/);
  assert.equal(SAMPLED.item_pop().l[0][0], 'pickup');
});
