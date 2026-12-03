import test from 'node:test';
import assert from 'node:assert/strict';
import { spotLight, pickSpawn, SPAWNS, DEEP_SHADE } from '../src/spawns.js';

const game = (sky, block) => ({ daylight: 1, world: { dim: 0, skyLightAt: () => sky, blockLightAt: () => block } });
const spot = { y: 120, cave: false, water: false };
test('at noon: open ground is safe, deep shade is dark, a torch in the shade clears it', () => {
  assert.equal(spotLight(game(15, 0), 0, 0, spot).dark, false);
  assert.equal(spotLight(game(DEEP_SHADE + 1, 0), 0, 0, spot).dark, false);
  assert.equal(spotLight(game(DEEP_SHADE, 0), 0, 0, spot).dark, true);
  assert.equal(spotLight(game(0, 12), 0, 0, spot).dark, false);
  assert.equal(spotLight(game(-1, 0), 0, 0, spot).dark, false, 'no light data yet: not dark');
});
test('a monster can be picked for that shade at noon', () => {
  const ctx = { ...spotLight(game(2, 0), 0, 0, spot), cat: 'monster', biome: 'plains', danger: 1 };
  assert.ok(pickSpawn(SPAWNS.overworld.monster, ctx, () => 0.3));
});
