// idea 10: the rare nights' own creatures: only on their night, in the open dark, bounded, gone with it
import test from 'node:test';
import assert from 'node:assert/strict';
import '../src/content/index.js';
const { MOBS } = await import('../src/entities.js');
await import('../src/mobs/forest.js');
const { NIGHTKIN, tickKin, speak, touch, DARK } = await import('../src/mobs/nightfolk.js');
const { state } = await import('../src/systems/rarenights.js');

function world({ light = 0 } = {}) {
  const list = [], drops = [];
  const E = { list, spawn(type, x, y, z) { const e = { id: list.length + 1, type, def: MOBS[type], pos: { x, y, z }, ai: {}, skin: 3, health: 10 }; list.push(e); return e; }, dropItem: (id, n) => drops.push([id, n]) };
  const g = { entities: E, player: { pos: { x: 0, y: 65, z: 0 } }, world: { dim: 0, top: () => 64, get: () => 0, skyExposed: () => true, blockLightAt: () => light } };
  return { g, list, drops };
}
const live = (list) => list.filter(e => !e.dead);

test('each night calls its own kind up to its cap, and they leave with the night', () => {
  for (const [kind, K] of Object.entries(NIGHTKIN)) {
    const { g, list } = world();
    state.on = kind; for (let k = 0; k < 8; k++) tickKin(g);
    assert.equal(live(list).length, K.cap); assert.ok(list.every(e => e.type === K.type));
    for (const e of list) assert.ok(Math.hypot(e.pos.x, e.pos.z) >= 20, 'never close by');
    state.on = null; tickKin(g); assert.equal(live(list).length, 0);
  }
});
test('nothing rises in lit ground or by day, and no redmaw on peaceful', () => {
  state.on = 'red';
  const lit = world({ light: DARK + 1 }); tickKin(lit.g); assert.equal(lit.list.length, 0);
  const calm = world(); calm.g.difficulty = 'peaceful'; tickKin(calm.g); assert.equal(calm.list.length, 0);
  state.on = null; const day = world(); tickKin(day.g); assert.equal(day.list.length, 0);
});
test('the mourner speaks and leaves a shard; the moonstag only for one who creeps', () => {
  const { g, drops } = world(), m = g.entities.spawn('mourner', 0, 65, 0), s = g.entities.spawn('moonstag', 0, 65, 0);
  speak({ game: g, ent: m }); assert.ok(m.dead); assert.equal(drops.length, 1);
  touch({ game: g, ent: s }); assert.ok(!s.dead && s.ai.shy > 0); assert.equal(drops.length, 1);
  g.player.sneak = true; touch({ game: g, ent: s }); assert.ok(s.dead); assert.equal(drops[1][1], 3);
});
