// Lived-in traces (src/villagers/livedin.js): worn paths, woodpiles burning and restacked, untended fields.
import test from 'node:test';
import assert from 'node:assert/strict';
await import('../src/gameplay_blocks.js');
const { BY_NAME: B } = await import('../src/blocks.js');
const L = await import('../src/villagers/livedin.js');
const { storeIdFor } = await import('../src/storepile.js');

function game(folk = true) {
  const blocks = new Map(), k = (x, y, z) => `${x},${y},${z}`, player = new Set(), mine = new Set();
  const world = { dim: 0, get: (x, y, z) => blocks.get(k(x, y, z)) ?? 0, set: (x, y, z, id) => blocks.set(k(x, y, z), id) };
  const claims = { free: (w, x, y, z) => !player.has(k(x, y, z)), edit: (w, x, y, z) => (player.has(k(x, y, z)) || mine.has(k(x, y, z)) ? 1 : undefined), mine: (x, y, z) => mine.has(k(x, y, z)), mark: (x, y, z) => mine.add(k(x, y, z)) };
  const g = { world, ticks: 0, time: 1000, blockEntities: new Map(), beKey: k, entities: { list: folk ? [{ folk: {}, pos: { x: 2, y: 11, z: 0 } }] : [] }, gen: { col: () => ({ T: 0.5, biome: 0 }), biomes: [{ name: 'plains' }] } };
  return { g, claims, player };
}

test('grass under many steps wears into a path; the player\'s own voxels never do', () => {
  const { g, claims, player } = game();
  g.world.set(0, 10, 0, B.grass); g.world.set(1, 10, 0, B.grass); player.add('1,10,0');
  g.world.set(0, 11, 0, B.tall_grass);
  for (let i = 0; i < L.LIVED.wear - 1; i++) assert.equal(L.tread(g.world, claims, 0, 10, 0), false);
  assert.equal(L.tread(g.world, claims, 0, 10, 0), true);
  assert.equal(g.world.get(0, 10, 0), B.trodden_path); assert.equal(g.world.get(0, 11, 0), 0);
  for (let i = 0; i < 99; i++) L.tread(g.world, claims, 1, 10, 0);
  assert.equal(g.world.get(1, 10, 0), B.grass);
});

test('a village woodpile burns down at night and is restacked by day, never below one log layer or higher than it was', () => {
  const { g, claims, player } = game(), at = [0, 11, 0];
  const tick = () => L.woodTick(g, claims, ...at, g.world.get(...at), () => 0);
  g.world.set(...at, storeIdFor('woodpile', 4, 1));
  g.time = 18000; for (let i = 0; i < 9; i++) tick();
  assert.equal(g.world.get(...at), storeIdFor('woodpile', 1, 1));
  g.time = 3000; for (let i = 0; i < 9; i++) tick();
  assert.equal(g.world.get(...at), storeIdFor('woodpile', 4, 1), 'no wood from nothing');
  g.time = 18000; g.blockEntities.set('0,11,0', {}); assert.equal(tick(), null, 'the player opened it');
  g.blockEntities.clear(); player.add('0,11,0'); assert.equal(tick(), null, 'the player placed it');
  const e = game(false); e.g.world.set(...at, storeIdFor('woodpile', 4, 0)); e.g.time = 18000;
  assert.equal(L.woodTick(e.g, e.claims, ...at, e.g.world.get(...at), () => 0), null, 'no folk, nobody burns it');
});

test('a village field with nobody near grows weeds; a tended or a player-tilled one does not', () => {
  const { g, claims, player } = game(false);
  g.world.set(0, 10, 0, B.farmland); g.world.set(1, 10, 0, B.farmland); player.add('1,10,0');
  assert.equal(L.weedTick(g, claims, 0, 10, 0, () => 0), true); assert.equal(g.world.get(0, 11, 0), B.tall_grass);
  assert.equal(L.weedTick(g, claims, 1, 10, 0, () => 0), false);
  const t = game(true); t.g.world.set(0, 10, 0, B.farmland);
  assert.equal(L.weedTick(t.g, t.claims, 0, 10, 0, () => 0), false);
});
