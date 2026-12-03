// the corpse candle: only on its nights, only along a safe way, waits for you, gives once at the end
import test from 'node:test';
import assert from 'node:assert/strict';
import '../src/content/index.js';
const { BY_NAME: B } = await import('../src/blocks.js');
const { MOBS } = await import('../src/entities.js');
const C = await import('../src/mobs/candle.js');

function world(top = () => 64, get = () => 0) {
  const list = [], drops = [];
  const E = { list, spawn(type, x, y, z) { const e = { id: list.length + 1, type, def: MOBS[type], pos: { x, y, z }, vel: { x: 0, y: 0, z: 0 }, ai: {}, skin: 1, hurt: 0 }; list.push(e); return e; }, dropItem: (id, n) => drops.push([id, n]) };
  const g = { entities: E, time: 15000, seed: 7, player: { pos: { x: 0, y: 65, z: 0 } }, world: { dim: 0, top, get, skyExposed: () => true } };
  return { g, E, list, drops };
}
const night = () => { for (let d = 1; d < 400; d++) if (C.burnsOn(7, d)) return d; };

test('no way over a drop or through water, so none is lit there', () => {
  const cliff = world((x, z) => (Math.hypot(x, z) > 24 ? 40 : 64));
  assert.equal(C.lightCandle(cliff.g), null);
  const sea = world(() => 64, () => B.water);
  assert.equal(C.lightCandle(sea.g), null);
});
test('once a night, only at night on its day', () => {
  C.corpseCandle.load(null);
  const { g, list } = world(), day = night();
  g.time = 1000; assert.equal(C.tickCandle(g, day), null);
  g.time = 15000; assert.ok(C.tickCandle(g, day));
  list[0].dead = 1; assert.equal(C.tickCandle(g, day), null);
  C.corpseCandle.load(C.corpseCandle.save()); assert.equal(C.tickCandle(g, day), null);
});
test('it waits, leads when followed, stops at the end and gives once', () => {
  const { g, E, drops } = world(), e = C.lightCandle(g, () => 0.25);
  const step = () => {
    const p = g.player.pos, dx = p.x - e.pos.x, dz = p.z - e.pos.z;
    C.AI_step(E, e, { game: g, dist: Math.hypot(dx, dz) });
    e.pos.x += e.vel.x; e.pos.y += e.vel.y; e.pos.z += e.vel.z;
  };
  const x0 = e.pos.x; for (let k = 0; k < 100; k++) step();
  assert.ok(Math.abs(e.pos.x - x0) < 0.1 && !e.dead, 'waits while you stand off');
  C.take({ game: g, ent: e }); assert.equal(drops.length, 0);
  for (let k = 0; k < 2000 && !e.ai.arrived; k++) { g.player.pos.x = e.pos.x - 3; g.player.pos.z = e.pos.z; step(); }
  assert.ok(e.ai.arrived && !e.dead); assert.ok(e.pos.x - x0 > C.CANDLE.way - 2, 'went the whole way');
  C.take({ game: g, ent: e }); C.take({ game: g, ent: e }); assert.equal(drops.length, 2); assert.ok(e.dead);
});
test('struck or left behind, it goes out', () => {
  for (const [hurt, dist] of [[5, 3], [0, 60]]) {
    const { g, E } = world(), e = C.lightCandle(g); e.hurt = hurt; C.AI_step(E, e, { game: g, dist }); assert.ok(e.dead);
  }
});
test('only the flame shows', () => {
  const m = MOBS.corpse_candle.model(1);
  assert.deepEqual(m.root.children.filter(c => c.visible), [m.head]);
});
