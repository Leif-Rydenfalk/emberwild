// Leif v0.53.60, on a ravine floor at noon: "there should spawn monsters here ... light fights evil". Tested through
// findSpot -> spotLight on a fake world whose sky light is the real kind (straight down: an open floor reads 15)
import test from 'node:test';
import assert from 'node:assert/strict';
import { findSpot, spotLight, deepShade, pickSpawn, SPAWNS } from '../src/spawns.js';
import { BY_NAME, blockOf } from '../src/blocks.js';
const STONE = BY_NAME.stone?.id ?? BY_NAME.stone, LEAVES = BY_NAME.oak_leaves?.id ?? BY_NAME.oak_leaves;

// height(x, z) = top solid block; sky light 15 above it
const world = (height, torch = 0) => ({
  dim: 0,
  get: (x, y, z) => (y <= height(Math.floor(x), Math.floor(z)) ? STONE : 0),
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

// the real land (round 3 review: trunks and canopies counted as walls; half of a rainforest floor was dark at noon)
const { genWorld } = await import('./genworld.mjs');
const W = genWorld(42);
const darkShare = (px, pz) => {
  let dark = 0, all = 0;
  for (let x = px - 24; x < px + 24; x += 4) for (let z = pz - 24; z < pz + 24; z += 4) {
    const y = W.top(x, z), name = blockOf(W.get(x, y, z)).name;
    if (/leaves|_log/.test(name)) continue;
    all++; if (deepShade(W, x, y + 1, z)) dark++;
  }
  return [dark, all];
};
test('real worldgen: forest floors are not dark at noon', () => {
  for (const [name, x, z] of [['dark_forest', -71, 65], ['rainforest', -125, -145], ['forest', -439, -509], ['birch_forest', 893, -727], ['pine_taiga', -719, 1571]]) {
    const [dark, all] = darkShare(x, z);
    assert.ok(all > 20, name + ' has ground to judge');
    assert.equal(dark, 0, `${name}: ${dark}/${all} dark`);
  }
});
test('trees as tall as cliffs shade nothing, stone as tall does', () => {
  const ring = (id) => ({ get: (x, y, z) => (y <= 100 ? STONE : Math.hypot(x, z) >= 5 && y <= 125 ? id : 0), top(x, z, from) { for (let y = Math.floor(from); y > 90; y--) if (this.get(x, y, z)) return y; return -1; } });
  assert.equal(deepShade(ring(LEAVES), 0, 101, 0), false);
  assert.equal(deepShade(ring(STONE), 0, 101, 0), true);
});

test('an unloaded column below y = 0 answers and ends (it looped for ever and froze the game)', () => {
  const w = { ...world(() => -40), top: () => -1, get: () => -1 };
  assert.equal(deepShade(w, 0, -39, 0), false);
  const near = { ...world(() => -40), top: (x, z, from) => (x === 0 && z === 0 ? -40 : -1), get: (x, y, z) => (x === 0 && z === 0 && y <= -40 ? STONE : -1) };
  assert.equal(deepShade(near, 0, -39, 0), false);
});
