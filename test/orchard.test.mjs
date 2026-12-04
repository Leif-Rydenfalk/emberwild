// Leif 2026-12-03: every fruit and berry its own plant with a story; placeable pies, cakes and boards eaten by the
// portion; crates, cupboards, net, tomato ropes, mushroom colonies, the knife. Nothing lost, nothing doubled.
import test from 'node:test';
import assert from 'node:assert/strict';
import '../src/drinks_game.js';
import { BLOCKS, ITEMS, BY_NAME as B } from '../src/blocks.js';
import { CROPS, CROP_BY, ITEMS_LIST } from '../src/kitchen/pantry.js';
import { FEASTS } from '../src/kitchen/recipes.js';
import { ORCHARD_FEASTS } from '../src/kitchen/orchard.js';
import { cropArt2 } from '../src/kitchen/menuart.js';
import { FRUIT_TALES, ledgerPages } from '../src/kitchen/tales.js';
import * as O from '../src/kitchen/orchardplay.js';
import { CRATES, SACKS, CUPBOARDS } from '../src/kitchen/larderblocks.js';
import { plantKitchen, pickCrop, feastUse, loadKitchenRecipes, menuCropTick } from '../src/kitchen/install.js';
import { wildSeedFor } from '../src/kitchen/worldfood.js';
import { SITE_RULES, ORCHARD_RULE, SITE_RULES_NOW } from '../src/siterules.js';
import '../src/worldgen.js';
import { wildFruit } from '../src/flora/wildfruit.js';
import { Player } from '../src/player.js';

function world(held) {
  const m = new Map(), k = (x, y, z) => x + ',' + y + ',' + z, drops = [];
  const inv = new Array(36).fill(null);
  const game = { world: { get: (x, y, z) => m.get(k(x, y, z)) || 0, set: (x, y, z, v) => m.set(k(x, y, z), v) },
    player: { mode: 'survival', pos: { x: 0, y: 64, z: 0 }, inv, tales: new Set(), consumeHeld() {}, held: () => held, give: (id, n) => { const i = inv.indexOf(null); if (i < 0) return n; inv[i] = { id, n }; return 0; } },
    entities: { dropItem: (id, n, x, y, z, ex) => drops.push([id, n, ex]) } };
  return { game, drops };
}
const orchard = CROPS.filter(c => c.soil === 'orchard');
const count = (drops, id) => drops.filter(d => d[0] === id).reduce((a, d) => a + d[1], 0);

test('every orchard plant is raised from its own sapling, cutting or seed; the fruit is only eaten', () => {
  assert.equal(new Set(orchard.map(c => c.plant)).size, orchard.length);
  for (const c of orchard) {
    assert.notEqual(c.plant, c.crop, c.name);
    assert.ok(ITEMS[B[c.plant]].onUse, c.plant + ' plants');
    assert.equal(ITEMS[B[c.crop]].kitchenPlants, undefined, c.crop);
    const { game, drops } = world();
    assert.ok(plantKitchen(game, { x: 0, y: 63, z: 0, id: B.grass, n: [0, 1, 0] }, { id: B[c.plant], n: 1 }), c.name);
    for (let s = 0; s < 4; s++) assert.equal(BLOCKS[B[`${c.name}_${s}`]].drop, B[c.plant], c.name + ' gives its planting back');
    game.world.set(0, 64, 0, B[c.name + '_3']);
    assert.ok(pickCrop(game, 0, 64, 0, () => 0), c.name);
    assert.equal(count(drops, B[c.crop]), c.n[0]);
    assert.equal(game.world.get(0, 64, 0), B[c.name + '_1']);
    assert.ok(FRUIT_TALES[c.crop], 'a tale for ' + c.crop);
  }
});

test('no two orchard plants look the same, and each ripens visibly', () => {
  const shot = (c, s) => { const img = new Uint8ClampedArray(1024); let seed = 7; const r = () => ((seed = (seed * 48271) % 2147483647) / 2147483647); cropArt2(s, c)((x, y, col) => { x |= 0; y |= 0; if (x >= 0 && y >= 0 && x < 16 && y < 16) img.set([col[0], col[1], col[2], 255], (y * 16 + x) * 4); }, r); return [...img.filter((_, i) => i % 4 === 3)].join(''); };
  const shapes = orchard.map(c => shot(c, 3));
  assert.equal(new Set(shapes).size, orchard.length, 'silhouettes differ');
  for (const c of orchard) assert.equal(new Set([0, 1, 3].map(s => shot(c, s))).size, 3, c.name + ' stages');
});

test('colonies: a mushroom set into rich soil, cut again and again, never more than put in when young', () => {
  const stack = { id: B.brown_mushroom, n: 1 }, { game, drops } = world(stack);
  game.world.set(0, 63, 0, B.rich_soil);
  assert.ok(BLOCKS[B.rich_soil].onUse({ game, x: 0, y: 63, z: 0, stack }));
  assert.equal(game.world.get(0, 64, 0), B.brown_colony_0);
  assert.equal(BLOCKS[B.brown_colony_0].drop, B.brown_mushroom);
  game.world.set(0, 64, 0, B.brown_colony_3);
  assert.ok(pickCrop(game, 0, 64, 0, () => 0));
  assert.equal(count(drops, B.brown_mushroom), 2);
  assert.ok(CROP_BY.brown_colony && menuCropTick);
});

test('tomatoes climb a rope, are picked from it, and the rope comes back', () => {
  const { game, drops } = world();
  game.world.set(0, 64, 0, B.tomatoes_3); game.world.set(0, 65, 0, B.rope);
  O.tomatoRopeTick(game, 0, 64, 0, B.tomatoes_3, () => 0);
  assert.equal(game.world.get(0, 65, 0), B.tomato_rope);
  O.tomatoRopeTick(game, 0, 65, 0, B.tomato_rope, () => 0);
  assert.equal(game.world.get(0, 65, 0), B.tomato_rope_ripe);
  assert.ok(O.pickTomatoRope({ game, x: 0, y: 65, z: 0 }));
  assert.equal(game.world.get(0, 65, 0), B.tomato_rope);
  drops.length = 0; BLOCKS[B.tomato_rope].onBreak({ game, x: 0, y: 65, z: 0 });
  assert.deepEqual(drops.map(d => [d[0], d[1]]), [[B.rope, 1]]);
});

test('orchard feasts: a slice leaves the block each serving; breaking a part-eaten one gives the rest', () => {
  for (const f of ORCHARD_FEASTS) {
    const { game, drops } = world(); game.audio = null;
    game.world.set(0, 64, 0, B[f.name + '_0']);
    let boxes = BLOCKS[B[f.name + '_0']].boxes.length;
    assert.ok(feastUse({ game, x: 0, y: 64, z: 0 }), f.name);
    assert.equal(game.world.get(0, 64, 0), B[f.name + '_1']);
    assert.equal(BLOCKS[B[f.name + '_1']].boxes.length, boxes - 1, f.name + ' looks eaten');
    const d = BLOCKS[B[f.name + '_1']]; d.onBreak({ game, x: 0, y: 64, z: 0 });
    assert.equal(count(game.player.inv.filter(Boolean).map(s => [s.id, s.n]).concat(drops), B[f.portion]), 4, f.name + ' four portions in all');
    assert.ok(B['placed_' + f.portion] !== undefined);
    for (const n of f.ingredients) assert.ok(B[n] !== undefined, n);
    for (let s = 0; s < 4; s++) { const t = BLOCKS[B[`${f.name}_${s}`]]; assert.ok(t && t.id >= 37100 && t.id < 37150); }
  }
  assert.ok(FEASTS.length >= 24);
  assert.equal(BLOCKS[B.apple_pie_1].boxes.length, 3, 'the old pies lose quarters too');
});

test('crates and sacks hold nine and give nine back', async () => {
  const m = await loadKitchenRecipes(); assert.ok(m);
  for (const [block, item] of [...CRATES, ...SACKS]) assert.ok(B[block] !== undefined && B[item] !== undefined, block);
  const got = []; O.addLarderRecipes({ shaped: (p, k, out, n) => got.push(['in', p.join('').replace(/ /g, '').length, out, n]), shapeless: (ins, out, n) => got.push(['out', ins[0], out, n]) });
  for (const [block, item] of [...CRATES, ...SACKS]) {
    assert.ok(got.some(g => g[0] === 'in' && g[1] === 9 && g[2] === B[block] && g[3] === 1), block);
    assert.ok(got.some(g => g[0] === 'out' && g[1] === B[block] && g[2] === B[item] && g[3] === 9), block);
  }
  for (const [name] of CUPBOARDS) assert.equal(BLOCKS[B[name]].ui, 'chest');
  assert.ok(BLOCKS[B.safety_net].noFall);
});

test('the knife: straw from grass, one more meat from a kill, none without a knife', () => {
  const knife = world({ id: B.iron_knife, n: 1 }), bare = world(null);
  O.knifeStraw({ game: knife.game, x: 0, y: 64, z: 0 }, () => 0); O.knifeStraw({ game: bare.game, x: 0, y: 64, z: 0 }, () => 0);
  assert.equal(count(knife.drops, B.straw), 1); assert.equal(bare.drops.length, 0);
  const e = { type: 'snoutling', playerHitAt: 1, deathLoot: [[B.raw_meat, 2]] };
  O.butcher(bare.game, e, () => 0); assert.equal(e.deathLoot.length, 1);
  O.butcher(knife.game, e, () => 0); assert.deepEqual(e.deathLoot.slice(1), [[B.raw_meat, 1], [B.ham, 1]]);
});

test('a tale is told once, kept in the ledger and saved with the player', () => {
  const { game } = world(); game.player.inv[0] = { id: B.fig, n: 1 };
  assert.equal(O.tellTales(game), 'fig');
  assert.equal(O.tellTales(game), null);
  assert.equal(game.player.inv.filter(s => s?.id === B.orchard_ledger).length, 1);
  assert.match(ledgerPages(game.player.tales)[0], /Hidden Flower/);
  const p = new Player(world().game); p.tales.add('fig');
  const q = new Player(world().game); q.load(JSON.parse(JSON.stringify(p.serialize())));
  assert.deepEqual([...q.tales], ['fig']);
});

test('every plant grows wild in some land of new worlds, none of the new ones in older worlds', () => {
  const was = SITE_RULES.v;
  const patches = (rule, biome) => {
    SITE_RULES.v = rule; const seen = new Set(), cols = Array.from({ length: 256 }, () => ({ biome: 0, h: 63, water: -1, settle: 0, road: false }));
    for (let cx = 0; cx < 1500; cx++) {
      const d = new Uint16Array(256 * 66); d.fill(B.grass, 256 * 63, 256 * 64);
      wildFruit({ seed: 31 }, d, cx, 5, cols, [{ name: biome }]);
      for (let i = 256 * 64; i < 256 * 65; i++) if (d[i]) seen.add(BLOCKS[d[i]].kitchenCrop || BLOCKS[d[i]].name.replace(/_\d$/, ''));
    }
    return seen;
  };
  try {
    const lands = ['plains', 'meadow', 'forest', 'birch_forest', 'flower_forest', 'dark_forest', 'taiga', 'swamp', 'river', 'savanna', 'badlands', 'desert', 'jungle', 'windswept_hills', 'cherry_grove', 'beach'];
    const now = new Set(lands.flatMap(b => [...patches(SITE_RULES_NOW, b)])), old = new Set(lands.flatMap(b => [...patches(ORCHARD_RULE - 1, b)]));
    for (const c of orchard) assert.ok(now.has(c.name), c.name + ' grows nowhere wild');
    for (const n of ['brown_colony', 'red_colony', 'tomatoes', 'onions', 'cabbages', 'rice', 'bramble_bush']) assert.ok(now.has(n), n);
    for (const c of CROPS.filter(c => c.since)) assert.ok(!old.has(c.name), c.name + ' in an old world');
    for (const n of ['tomatoes', 'bramble_bush']) assert.ok(!old.has(n));
    SITE_RULES.v = ORCHARD_RULE;
    for (let i = 0; i < 200; i++) assert.doesNotMatch(wildSeedFor('forest', null, () => i / 200), /chanterelle|morel/);
  } finally { SITE_RULES.v = was; }
});
