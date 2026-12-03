import test from 'node:test';
import assert from 'node:assert/strict';
import { coldStep, coldSlow, shelteredAt, COLD } from '../src/systems/cold.js';
import { BY_NAME as B } from '../src/blocks.js';

const run = (ctx, n, health = 20) => { let s = null, hurts = 0, h = health; const warns = [], first = { hurt: -1 };
  for (let t = 0; t < n; t++) { const r = coldStep(s, { ...ctx, tick: t, health: h }); s = r.state; if (r.warn) warns.push([r.warn, t]); if (r.hurt) { hurts++; h--; if (first.hurt < 0) first.hurt = t; } }
  return { s, hurts, warns, h, first: first.hurt }; };
test('open rain: warned twice, a grace after the second warning, then paced damage that never goes under the floor', () => {
  const a = run({ wet: true }, COLD.max + 4000);
  assert.deepEqual(a.warns.map(w => w[0]), ['cold', 'freezing']);
  assert.ok(a.first - a.warns[1][1] >= COLD.grace, 'grace ' + (a.first - a.warns[1][1]));
  assert.ok(a.warns[1][1] - a.warns[0][1] > 200, 'time to find cover between the warnings');
  assert.equal(a.h, COLD.floor, 'frost never kills');
  assert.equal(run({ wet: true, peaceful: true }, COLD.max + 4000).hurts, 0);
});
test('shelter, a fire or dry weather stop it and warm you back up', () => {
  for (const ctx of [{ wet: true, sheltered: true }, { wet: true, nearFire: true }, { wet: false }]) assert.equal(run(ctx, 900).s.chill, 0);
  assert.equal(coldStep({ chill: 100 }, { wet: false }).state.chill, 100 - COLD.coolPerTick);
});
test('armour slows the chill; a torch in open rain hisses and slows it; full chill slows you', () => {
  assert.ok(run({ wet: true, armourPieces: 4 }, 300).s.chill < run({ wet: true }, 300).s.chill);
  const t = coldStep(null, { wet: true, torchHeld: true }); assert.ok(t.hiss && t.state.chill > 0 && t.state.chill < coldStep(null, { wet: true }).state.chill);
  assert.ok(coldSlow(COLD.max) < 1 && coldSlow(0) === 1);
});
test('glass and leaves overhead shelter you', () => {
  for (const name of ['glass', 'oak_leaves', 'stone']) {
    const world = { skyExposed: () => true, get: (x, y) => (y === 70 ? B[name] : 0) };
    assert.ok(B[name] > 0, name); assert.ok(shelteredAt(world, 0, 64, 0), name);
  }
  assert.ok(!shelteredAt({ skyExposed: () => true, get: () => 0 }, 0, 64, 0));
});

test('in a real game: a storm in the open chills the player, warns, slows; a roof thaws; frost never kills', async () => {
  const { FakeWorld, fakeGame } = await import('./fakeworld.mjs');
  const { Player } = await import('../src/player.js');
  const { setWeather } = await import('../src/weather.js');
  const world = FakeWorld.flat(B.stone, 64);
  const get = world.get.bind(world); world.get = (x, y, z) => get(Math.floor(x), Math.floor(y), Math.floor(z)); world.skyExposed = null;
  const g = fakeGame(world, { systems: [] }), said = [];
  g.audio = { play() {} }; g.ui = { toast: m => said.push(m), hurtFlash() {}, refresh() {}, close() {} }; g.onDeath = () => {};
  const p = g.player = new Player(g); p.pos.set(0.5, 65, 0.5); g.seed = 7; setWeather(g, 'rain', 1e9);
  for (g.ticks = 1; g.ticks < 3000; g.ticks++) { p.invuln = 0; p.coldTick(); }
  assert.equal(said.length, 2, said.join(' | ')); assert.equal(p.chill, COLD.max); assert.equal(p.health, COLD.floor);
  world.set(0, 68, 0, B.glass);
  for (; g.ticks < 3300; g.ticks++) p.coldTick();
  assert.equal(p.chill, 0); setWeather(g, 'clear');
});

test('a lit fire block of any kind warms (fire_0..fire_3, pale_flame, campfire); a torch block does not', async () => {
  const { comfortAt } = await import('../src/systems/parity/souls.js');
  for (const name of ['fire_0', 'fire_3', 'pale_flame', 'campfire', 'torch']) {
    assert.ok(B[name] > 0, name);
    const world = { get: (x, y, z) => (x === 1 && y === 64 && z === 0 ? B[name] : 0) };
    assert.equal(comfortAt(world, 0.5, 64, 0.5).warm, name !== 'torch', name);
  }
});

test('after any relief both warnings come again before frost may bite', () => {
  let s = null; for (let t = 0; t < COLD.max + 50; t++) s = coldStep(s, { wet: true, tick: t }).state;
  for (let t = 0; t < 40; t++) s = coldStep(s, { wet: true, sheltered: true }).state;
  const warns = []; let hurtAt = -1;
  for (let t = 0; t < 2000 && hurtAt < 0; t++) { const r = coldStep(s, { wet: true, tick: t }); s = r.state; if (r.warn) warns.push([r.warn, t]); if (r.hurt) hurtAt = t; }
  assert.deepEqual(warns.map(w => w[0]), ['cold', 'freezing']);
  assert.ok(hurtAt - warns[1][1] >= COLD.grace);
});

test('frost damage stops at the floor on hard too, also from fractional health; an offhand torch counts', async () => {
  const { FakeWorld, fakeGame } = await import('./fakeworld.mjs');
  const { Player } = await import('../src/player.js');
  const { setWeather } = await import('../src/weather.js');
  const { ENV_CAUSES } = await import('../src/rules.js');
  assert.ok(ENV_CAUSES.has('freeze'), 'difficulty scaling skips frost');
  const world = FakeWorld.flat(B.stone, 64);
  const get = world.get.bind(world); world.get = (x, y, z) => get(Math.floor(x), Math.floor(y), Math.floor(z)); world.skyExposed = null;
  const g = fakeGame(world, { systems: [] });
  g.audio = { play() {} }; g.ui = { toast() {}, hurtFlash() {}, refresh() {}, close() {} }; g.onDeath = () => {};
  let quits = 0; g.quitToTitle = () => quits++;
  const p = g.player = new Player(g); p.pos.set(0.5, 65, 0.5); g.seed = 7; setWeather(g, 'rain', 1e9);
  p.health = 19.5;
  for (g.ticks = 1; g.ticks < 4000; g.ticks++) { p.invuln = 0; p.coldTick(); }
  assert.equal(p.health, COLD.floor);
  const rate = () => { p.chill = 0; g.ticks = 10; p.coldTick(); return p.chill; };
  const bare = rate(); p.offhand[0] = { id: B.torch, n: 1 }; assert.ok(rate() < bare, 'offhand torch');
  g.quitToTitle(); assert.equal(quits, 1); assert.equal(p.chill, 0); setWeather(g, 'clear');
});

test('patchy cover: a roof flickering every 10 ticks does not repeat the toast at every gap', () => {
  let s = null; for (let t = 0; t < 300; t++) s = coldStep(s, { wet: true, tick: t }).state;
  let toasts = 0;
  for (let t = 0; t < 600; t++) { const r = coldStep(s, { wet: true, sheltered: (t / 10 | 0) % 2 === 1, tick: t }); s = r.state; if (r.warn) toasts++; }
  assert.ok(toasts <= 2, 'toasts in 30 s: ' + toasts);
});
