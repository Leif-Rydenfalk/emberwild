import test from 'node:test';
import assert from 'node:assert/strict';
import { iceStep, isThin, noteNewIce, ICE_MSG } from '../src/systems/thinice.js';
import { BY_NAME as B } from '../src/blocks.js';

function lake() {
  const cells = new Map(), key = (x, y, z) => x + ',' + y + ',' + z;
  const world = { get: (x, y, z) => cells.get(key(x, y, z)) ?? (y === 63 ? B.water : y === 64 ? B.ice : 0), set: (x, y, z, id) => cells.set(key(x, y, z), id) };
  const said = [];
  return { world, said, game: { world, ticks: 100, seed: 1, ui: { toast: m => said.push(m) }, player: { pos: { x: 0.5, y: 65, z: 0.5 }, onGround: true, mode: 'survival' } } };
}
const jump = (g, st, ticks = 20) => { g.ticks += ticks; g.player.onGround = false; g.player.pos.y = 66.2; iceStep(g, st); g.player.pos.y = 65; g.player.onGround = true; return iceStep(g, st); };

test('new ice warns on the first step, breaks under a later jump into a 3 x 3 hole', () => {
  const { game, world, said } = lake(), st = {};
  noteNewIce(0, 64, 0);
  assert.equal(iceStep(game, st), 'warn'); assert.deepEqual(said, [ICE_MSG]);
  assert.equal(world.get(0, 64, 0), B.ice);
  assert.equal(jump(game, st), 'break');
  for (const [x, z] of [[0, 0], [1, 1], [-1, -1]]) assert.equal(world.get(x, 64, z), B.water);
  assert.equal(world.get(2, 64, 0), B.ice);
});
test('a first jump onto it only warns; sneaking and ice on stone never break', () => {
  const a = lake(); noteNewIce(0, 64, 0);
  assert.equal(jump(a.game, {}), 'warn'); assert.equal(a.world.get(0, 64, 0), B.ice);
  const s = lake(), st = {}; iceStep(s.game, st); s.game.player.sneak = true; assert.notEqual(jump(s.game, st), 'break');
  const g = lake(); g.world.set(0, 63, 0, B.stone); assert.equal(isThin(g.world, 0, 64, 0, 1), false);
});
test('only some frozen water is thin', () => {
  const { world } = lake(); let thin = 0;
  for (let x = 100; x < 500; x += 4) for (let z = 100; z < 500; z += 4) if (isThin(world, x, 64, z, 1)) thin++;
  assert.ok(thin > 600 && thin < 1800, String(thin));
});
