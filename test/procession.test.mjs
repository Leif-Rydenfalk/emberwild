// the Long Walk: some quiet nights only, once a night, harmless, only the last one stays to be spoken to
import test from 'node:test';
import assert from 'node:assert/strict';
import '../src/content/index.js';
const { MOBS } = await import('../src/entities.js');
const { AI } = await import('../src/registry.js');
const { WALK, walksOn, tickWalk, ask } = await import('../src/mobs/procession.js');
const { nightOf } = await import('../src/systems/rarenights.js');

const vel = () => ({ x: 0, y: 0, z: 0, multiplyScalar() {} });
function setup() {
  const list = [], drops = [];
  const E = { list, spawn(type, x, y, z) { const e = { id: list.length + 1, type, def: MOBS[type], pos: { x, y, z }, vel: vel(), ai: {}, skin: 1 }; list.push(e); return e; }, dropItem: (id, n) => drops.push(n) };
  const g = { entities: E, time: WALK.from, seed: 9, player: { pos: { x: 0, y: 65, z: 0 } }, world: { dim: 0, top: () => 64, skyExposed: () => true } };
  return { g, E, list, drops };
}
const day = [...Array(400).keys()].find(d => walksOn(9, d));

test('walking nights are quiet ones, now and then', () => {
  const days = [...Array(700).keys()].filter(d => walksOn(9, d));
  assert.ok(days.length > 50 && days.length < 150, String(days.length));
  assert.ok(days.every(d => !nightOf(9, d)));
});
test('one line of six, far off, once; it leaves the last to be asked', () => {
  const { g, E, list, drops } = setup();
  assert.equal(tickWalk(g, day), WALK.count);
  assert.equal(tickWalk(g, day), 0);
  assert.ok(list.every(e => Math.hypot(e.pos.x, e.pos.z) >= WALK.off - 0.1));
  assert.equal(list.filter(e => e.ai.last).length, 1);
  const near = (e, dist) => AI.pilgrim(E, e, { game: g, dist, dx: 1, dz: 0, face() {} });
  const first = list[0], last = list.find(e => e.ai.last);
  near(first, 3); near(last, 3);
  assert.ok(first.dead); assert.ok(!last.dead);
  ask({ game: g, ent: list[1] }); assert.equal(drops.length, 0);   // only the last speaks
  ask({ game: g, ent: last }); assert.ok(last.dead); assert.deepEqual(drops, [2]);
});
test('they are gone after their time', () => {
  const { g, E, list } = setup(); tickWalk(g, day + 0);
  // the day was already walked in this module: walk another
  const d2 = [...Array(400).keys()].find(d => d > day && walksOn(9, d));
  tickWalk(g, d2);
  const e = list[0]; e.ai.age = WALK.life; AI.pilgrim(E, e, { game: g, dist: 30, dx: 1, dz: 0, face() {} }); assert.ok(e.dead);
});
