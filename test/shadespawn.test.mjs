// Leif v0.53.60, on a ravine floor at noon: "there should spawn monsters here ... light fights evil". Tested through
// findSpot -> spotLight on a fake world whose sky light is the real kind (straight down: an open floor reads 15)
import test from 'node:test';
import assert from 'node:assert/strict';
import { findSpot, spotLight, deepShade, pickSpawn, SPAWNS } from '../src/spawns.js';

// height(x, z) = top solid block; sky light 15 above it
const world = (height, torch = 0) => ({
  dim: 0,
  get: (x, y, z) => (y <= height(Math.floor(x), Math.floor(z)) ? 1 : 0),
  top: (x, z, from) => Math.min(height(Math.floor(x), Math.floor(z)), Math.floor(from)),
  skyExposed: (x, y, z) => y > height(Math.floor(x), Math.floor(z)),
  skyLightAt: () => 15, blockLightAt: () => torch,
});
const noon = (w, y) => ({ world: w, player: { pos: { x: 0, y, z: 0 } }, daylight: 1 });
const at = (g, x, z) => { const s = findSpot(g, x, z, () => 0.9); assert.ok(s && !s.cave, 'a surface spot'); return spotLight(g, x, z, s); };
const ravine = (x) => (Math.abs(x) <= 6 ? 100 : 130);

test('noon on a ravine floor is dark and a monster can be picked there', () => {
  const ctx = at(noon(world(ravine), 101), 0, 5);
  assert.equal(ctx.dark, true);
  assert.ok(pickSpawn(SPAWNS.overworld.monster, { ...ctx, cat: 'monster', biome: 'plains', danger: 1 }, () => 0.3));
});
test('a torch clears the ravine floor', () => assert.equal(at(noon(world(ravine, 12), 101), 0, 5).dark, false));
test('open ground, the ravine rim, a lone cliff, a wide valley and a village street stay safe at noon', () => {
  assert.equal(at(noon(world(() => 100), 101), 0, 5).dark, false, 'flat');
  assert.equal(at(noon(world(ravine), 131), 12, 5).dark, false, 'rim');
  assert.equal(at(noon(world(x => (x < -2 ? 140 : 100)), 101), 0, 5).dark, false, 'one cliff');
  assert.equal(at(noon(world(x => (Math.abs(x) <= 30 ? 100 : 130)), 101), 0, 5).dark, false, 'wide valley');
  assert.equal(at(noon(world(x => (Math.abs(x) <= 2 ? 100 : 106)), 101), 0, 5).dark, false, 'street');
});
test('a deep pit is shade', () => assert.equal(deepShade(world((x, z) => (Math.hypot(x, z) < 5 ? 100 : 125)), 0, 101, 0), true));
