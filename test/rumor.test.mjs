// Beacons of rumour (src/villagers/rumor.js).
import test from 'node:test';
import assert from 'node:assert/strict';
await import('../src/gameplay_blocks.js');
const { BY_NAME: B } = await import('../src/blocks.js');
const R = await import('../src/villagers/rumor.js');
const S = await import('../src/realm/standing.js');

test('only a village that has heard well of you lights a lantern, once, on free ground by its bell', () => {
  S.resetStanding();
  const m = new Map(), said = [], mine = new Set();
  const world = { dim: 0, get: (x, y, z) => m.get(`${x},${y},${z}`) ?? (y > 10 ? 0 : B.grass), set: (x, y, z, id) => m.set(`${x},${y},${z}`, id) };
  const claims = { free: (w, x, y, z) => !mine.has(`${x},${z}`), mark() {} };
  const s = { id: 'v9', bell: [0, 11, 0], vx: {} };
  world.set(0, 11, 0, B.cobblestone);
  const g = { world, ticks: 0, player: { pos: { x: 5, y: 11, z: 5 } }, folk: { state: { settlements: { v9: s } } }, ui: { toast: (t) => said.push(t) } };
  R.tickRumor(g, claims); assert.equal(s.vx.lantern, undefined, 'nobody there has heard of you');
  const B9 = S.bucket(g, S.pkeyOf(g));
  B9.recs['s:v9'] = { r: 0.05, t: 0.2, f: 0.5, k: 0.5 }; R.tickRumor(g, claims); assert.equal(s.vx.lantern, undefined, 'they heard ill');
  B9.recs['s:v9'] = { r: 0.4, t: 0.3, f: 0, k: 0.3 }; mine.add('2,0');   // the first spot is yours
  R.tickRumor(g, claims);
  assert.ok(s.vx.lantern, 'lit'); assert.deepEqual(s.vx.lantern, [0, 13, 2]);
  assert.equal(world.get(0, 11, 2), B.oak_fence); assert.equal(world.get(0, 13, 2), B.old_lantern ?? B.lantern);
  assert.equal(world.get(2, 11, 0), 0);
  R.tickRumor(g, claims); assert.equal(said.length, 1);
});
