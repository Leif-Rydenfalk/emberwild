// "Sand in the cold biomes doesnt look good it looks random" (Leif v0.53.64): in worlds made since (siteRules), snowy
// shores are snow with a gravel waterline and frozen/cold sea beds have no sand; older worlds keep their terrain
import test from 'node:test';
import assert from 'node:assert/strict';
import '../src/blocks.js';
import '../src/gameplay_blocks.js';
import { WorldGen, BIOMES } from '../src/worldgen.js';
import { BY_NAME as B } from '../src/blocks.js';
import { SITE_RULES } from '../src/siterules.js';
import { seedFromString } from '../src/noise.js';

// the coast in his screenshot's world
const tops = (v) => {
  SITE_RULES.v = v;
  const g = new WorldGen(seedFromString('728256663')), out = { shore: 0, shoreSand: 0, sea: 0, seaSand: 0 };
  for (let x = 104; x < 1304; x += 8) for (let z = -1481; z < -281; z += 8) {
    const c = g._compute(x, z), name = BIOMES[c.biome].name, sand = g._surface(c, 0) === B.sand;
    if (name === 'snowy_beach' && c.water <= c.h) { out.shore++; if (sand) out.shoreSand++; }
    if (/frozen|cold/.test(name) && /ocean/.test(name) && c.water > c.h) { out.sea++; if (sand) out.seaSand++; }
  }
  SITE_RULES.v = 0;
  return out;
};
test('no sand on snowy shores or cold sea beds in new worlds; old worlds unchanged', () => {
  const now = tops(1), old = tops(0);
  assert.ok(now.shore > 50 && now.sea > 50, JSON.stringify(now));
  assert.equal(now.shoreSand, 0);
  assert.equal(now.seaSand, 0);
  assert.equal(old.shoreSand, old.shore);
  assert.ok(old.seaSand > 0);
});
