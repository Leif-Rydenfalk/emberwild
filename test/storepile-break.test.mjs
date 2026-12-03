// Breaking store piles with the real Game.breakBlock and the real blast: what comes out is what was in, whatever the
// tool (Silk Touch used to give the goods and the full shape too), and a full shape placed by hand starts empty.
import test from 'node:test';
import assert from 'node:assert/strict';
await import('../server-mp/lib/hooks.js');
await import('../src/gameplay_blocks.js');
const { Game } = await import('../src/main.js');
const { BLOCKS, BY_NAME: B } = await import('../src/blocks.js');
const S = await import('../src/storepile.js');
const { explode } = await import('../src/systems/parity/mobworld.js');

function game(held) {
  const blocks = new Map(), k = (x, y, z) => `${x},${y},${z}`, nop = () => {}, drops = [];
  const g = Object.create(Game.prototype);
  const set = (x, y, z, id) => blocks.set(k(x, y, z), id);
  Object.assign(g, {
    drops, blockEntities: new Map(), beKey: k, mods: { hooks: { break: [] } }, events: { emit: nop }, particles: { chips: nop, puff: nop, burst: nop }, audio: { brk: nop, play: nop },
    world: { dim: 0, get: (x, y, z) => blocks.get(k(x, y, z)) ?? 0, set, setMany: (l) => l.forEach((e) => set(...e)) },
    player: { mode: 'survival', held: () => held, damageHeld: nop, tried: null, exhaustion: 0, pos: { x: 99, y: 99, z: 99 }, hurt: nop },
    entities: { list: [], dropItem: (id, n) => drops.push({ id, n }) },
    dropStack: (s) => drops.push({ id: s.id, n: s.n }), popDrops: (id, n) => drops.push({ id, n }), breakInfo: () => ({ harvest: true }),
    gen: {},
  });
  g.entities.game = g;
  return g;
}
const count = (g, id) => g.drops.filter((d) => d.id === id).reduce((a, d) => a + d.n, 0);
const silk = { id: B.iron_axe, n: 1, ench: { gentlehand: 1 } };

test('Silk Touch on any shape of any pile gives the goods and one empty pile, never the full shape', () => {
  for (const kind of S.KIND_NAMES) for (let level = 0; level <= 8; level++) for (const axis of [0, 1]) {
    const g = game(silk), id = S.storeIdFor(kind, level, axis);
    g.world.set(0, 0, 0, id);
    g.breakBlock(0, 0, 0, true);
    assert.equal(count(g, B[kind]), 1, `${kind} ${level}: the empty pile`);
    assert.equal(g.drops.filter((d) => BLOCKS[d.id]?.store && d.id !== B[kind]).length, 0, `${kind} ${level}: a full shape dropped`);
    assert.equal(g.drops.filter((d) => d.id !== B[kind]).reduce((a, d) => a + d.n, 0), level ? S.LEVEL_AT[level - 1] : 0);
  }
});

test('a full shape placed by hand starts empty: break and place rounds make nothing', () => {
  for (const kind of S.KIND_NAMES) for (const axis of [0, 1]) {
    const g = game(null);
    g.facing = () => null;
    g.world.set(0, 0, 0, S.storeIdFor(kind, 8, axis));
    BLOCKS[S.storeIdFor(kind, 8, axis)].onPlace({ x: 0, y: 0, z: 0, game: g });
    assert.equal(g.world.get(0, 0, 0), S.storeIdFor(kind, 0, axis));
    g.breakBlock(0, 0, 0, true);
    assert.deepEqual(g.drops, [{ id: B[kind], n: 1 }]);
  }
});

test('a blast on a woodpile nobody opened spills its logs', () => {
  const g = game(null);
  g.world.set(0, 0, 0, S.storeIdFor('woodpile', 5, 0));
  explode(g.entities, 0.5, 0.5, 0.5, 3, false);
  assert.equal(g.world.get(0, 0, 0), 0);
  assert.equal(count(g, B.oak_log), S.LEVEL_AT[4]);
});
