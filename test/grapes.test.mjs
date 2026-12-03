// Leif 2026-12-03: "grape sohuld not drop from tall grass that doesnt make any sense." / "grapes should have their own
// plant." Grass gives small field seeds only; vines grow from cuttings, are picked and kept, and stand in new worlds.
import test from 'node:test';
import assert from 'node:assert/strict';
import '../src/drinks_game.js';
import { ITEMS, BLOCKS, BY_NAME as B } from '../src/blocks.js';
import { CROPS, CROP_BY } from '../src/kitchen/pantry.js';
import { wildSeedFor, FOOD_TRADES } from '../src/kitchen/worldfood.js';
import { plantKitchen, pickCrop } from '../src/kitchen/install.js';
import { SITE_RULES, WILD_FRUIT_RULE, SITE_RULES_NOW } from '../src/siterules.js';
import { WorldGen } from '../src/worldgen.js';
import { vineyard } from '../src/structgen/vineyard.js';
import { Plan } from '../src/structgen/core.js';

const vine = CROP_BY.grapevine;
const orchard = new Set(CROPS.filter(c => c.soil === 'orchard').map(c => c.plant));

test('tall grass never gives grapes, vine cuttings, fruit, bushes or trees', () => {
  const places = [null, { evil: 0.8, holy: 0 }, { evil: 0, holy: 0.8 }];
  for (const biome of ['plains', 'savanna', 'windswept_hills', 'forest', 'taiga', 'meadow', 'cherry_grove', 'desert', 'nowhere'])
    for (const place of places) for (let i = 0; i < 300; i++) {
      const s = wildSeedFor(biome, place, () => i / 300);
      assert.ok(s && !orchard.has(s) && s !== 'grapes', biome + ' gave ' + s);
    }
});

function world() {
  const m = new Map(), k = (x, y, z) => x + ',' + y + ',' + z, drops = [];
  const game = { world: { get: (x, y, z) => m.get(k(x, y, z)) || 0, set: (x, y, z, v) => m.set(k(x, y, z), v) },
    player: { mode: 'survival', consumeHeld() {} }, entities: { dropItem: (id, n) => drops.push([id, n]) } };
  return { game, drops };
}

test('a cutting plants the vine; grapes do not; picking keeps the vine; breaking returns a cutting', () => {
  const cut = B.grapevine_cutting;
  assert.ok(cut !== undefined && ITEMS[cut].onUse, 'cutting plants');
  assert.equal(vine.plant, 'grapevine_cutting');
  assert.equal(ITEMS[B.grapes].kitchenPlants, undefined);
  assert.ok(!ITEMS[B.grapes].useOnBlock, 'grapes are only eaten');
  assert.equal(B.grapevine_0, vine.base, 'planted vines of old worlds keep their ids');
  const { game, drops } = world();
  assert.ok(plantKitchen(game, { x: 0, y: 63, z: 0, id: B.grass, n: [0, 1, 0] }, { id: cut, n: 1 }));
  assert.equal(game.world.get(0, 64, 0), B.grapevine_0);
  for (let s = 0; s < 4; s++) assert.equal(BLOCKS[B['grapevine_' + s]].drop, cut, 'stage ' + s);
  game.world.set(0, 64, 0, B.grapevine_3);
  assert.ok(pickCrop(game, 0, 64, 0, () => 0));
  assert.deepEqual(drops, [[B.grapes, 2]]);
  assert.equal(game.world.get(0, 64, 0), B.grapevine_1);
  drops.length = 0;
  BLOCKS[B.grapevine_3].onBreak({ game, x: 0, y: 64, z: 0 });
  assert.equal(drops[0][0], B.grapes, 'a ripe vine broken still gives its grapes');
  assert.ok(FOOD_TRADES.farmer.flat().some(o => o.take === 'grapevine_cutting' || o.give === 'grapevine_cutting' || JSON.stringify(o).includes('grapevine_cutting')), 'farmers sell cuttings');
});

// count wild fruit over the first chunks that hold vine biomes
function scan(rule) {
  const was = SITE_RULES.v; SITE_RULES.v = rule;
  try {
    const g = new WorldGen(31), seen = {};
    let n = 0;
    for (let cx = -60; cx <= 60 && n < 160; cx += 3) for (let cz = -60; cz <= 60 && n < 160; cz += 3) {
      if (!/savanna|windswept_hills|plains|meadow/.test(g.column(cx * 16 + 8, cz * 16 + 8).biome)) continue;
      n++;
      for (const id of g.generate(0, cx, cz)) { const name = BLOCKS[id]?.kitchenCrop; if (name && CROP_BY[name]?.soil === 'orchard') seen[name] = (seen[name] || 0) + 1; }
    }
    return { n, seen };
  } finally { SITE_RULES.v = was; }
}

test('wild vines grow in new worlds only', () => {
  assert.ok(SITE_RULES_NOW >= WILD_FRUIT_RULE);
  const now = scan(SITE_RULES_NOW), old = scan(WILD_FRUIT_RULE - 1);
  console.log('wild fruit over', now.n, 'chunks', now.seen);
  assert.ok(now.seen.grapevine >= 3, 'vines in sunny land');
  assert.ok(!old.seen.grapevine, 'older worlds keep their land');
});

test('an old vineyard: rows of vines on grass with end posts', () => {
  const plan = new Plan({ id: 1, x: 0, z: 0 }, { ground: () => 63, water: () => -1 });
  vineyard(plan, { x0: 0, z0: 0, rows: 3, len: 7, along: true, living: true, seed: 5 });
  const m = new Map(), sink = { set: (x, y, z, v) => m.set(x + ',' + y + ',' + z, v), get: (x, y, z) => m.get(x + ',' + y + ',' + z) ?? (y === 63 ? B.grass : y < 63 ? B.dirt : 0) };
  plan.emit(sink, -4, 0, -4, 20, 128, 20);
  const ids = [...m.values()];
  assert.ok(ids.filter(v => BLOCKS[v]?.kitchenCrop === 'grapevine').length >= 12);
  assert.ok(ids.includes(B.oak_fence), 'posts');
});
