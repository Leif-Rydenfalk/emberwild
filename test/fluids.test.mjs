// WP1 tests: fluids, fire, weather. Run with `node --test test/`.
import test from 'node:test';
import assert from 'node:assert/strict';
import { FakeWorld, fakeGame } from './fakeworld.mjs';
import { BY_NAME as B, BLOCKS } from '../src/blocks.js';
import '../src/content/fluids.js';
import { Fluids, idFor, fluidOf, levelOf, setWaterlogged, isWaterlogged, waterlogged, flowVector, applyCurrent, maxLevel } from '../src/fluids.js';
import { Fire, ignite, flammability, tickFire } from '../src/fire.js';
import { Weather, WeatherClock, W, moonPhase, moonBrightness, precipAt, setWeather, strike, CONVERT } from '../src/weather.js';

function mulberry(a) { return () => { a = (a + 0x6D2B79F5) | 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const Y = 64;   // floor height; y is unbounded so any value works
const flat = (b = B.stone, y0 = Y, opts) => FakeWorld.flat(b, y0, opts);
function fluidGame(world, extra = {}) { waterlogged.clear(); return fakeGame(world, { systems: [Fluids], ...extra }); }
const L = (w, x, y, z) => { const id = w.get(x, y, z); return fluidOf(id) ? levelOf(id) : null; };

test('fakeworld: unbounded y, -1 outside the loaded area, top searches down', () => {
  const w = flat(B.stone, -5000, { loaded: (x) => x < 100 });
  assert.equal(w.get(0, -5000, 0), B.stone); assert.equal(w.get(0, 9000, 0), 0);
  assert.equal(w.get(200, 0, 0), -1);
  w.set(3, 12345, 3, B.dirt); assert.equal(w.top(3, 3), 12345); assert.equal(w.top(3, 3, -4000), -5000);
});

test('a water source on flat ground spreads exactly 7 blocks', () => {
  const w = flat(), g = fluidGame(w);
  w.set(0, Y + 1, 0, B.water);
  g.settle();
  for (let d = 1; d <= 7; d++) assert.equal(L(w, d, Y + 1, 0), d, `level at distance ${d}`);
  assert.equal(L(w, 8, Y + 1, 0), null);
  assert.equal(L(w, 4, Y + 1, 3), 7);    // manhattan distance 7
  assert.equal(L(w, 4, Y + 1, 4), null);
  assert.equal(L(w, 0, Y + 2, 0), null); // never flows up
});

test('lava spreads 3 in the overworld and 7 in the ember realm', () => {
  for (const [dim, n] of [[0, 3], [1, 7]]) {
    const w = flat(B.stone, Y, { dim }), g = fluidGame(w);
    w.set(0, Y + 1, 0, B.lava);
    g.settle(20000);
    assert.equal(maxLevel('lava', dim), n);
    assert.equal(L(w, n, Y + 1, 0), n);
    assert.equal(L(w, n + 1, Y + 1, 0), null);
  }
});

test('removing the source drains the flow', () => {
  const w = flat(), g = fluidGame(w);
  w.set(0, Y + 1, 0, B.water); g.settle();
  w.set(0, Y + 1, 0, 0); g.settle();
  for (let d = 0; d <= 8; d++) assert.equal(L(w, d, Y + 1, 0), null);
});

test('water falls down a cliff as a falling column, then spreads at the bottom', () => {
  const w = new FakeWorld({ fill: (x, y) => (y <= Y || (x <= 0 && y <= Y + 10) ? B.stone : 0) }), g = fluidGame(w);
  w.set(0, Y + 11, 0, B.water); g.settle();
  assert.equal(L(w, 1, Y + 11, 0), 1);
  for (let y = Y + 1; y <= Y + 10; y++) assert.equal(L(w, 1, y, 0), 8, `fall at ${y}`);
  assert.equal(L(w, 2, Y + 1, 0), 1);
  assert.equal(L(w, 8, Y + 1, 0), 7);
});

test('two adjacent sources over solid ground make a new source (infinite water)', () => {
  const w = flat(), g = fluidGame(w);
  // a 3x1 trench walled in, sources at both ends
  for (let x = -1; x <= 3; x++) for (const z of [-1, 1]) w.set(x, Y + 1, z, B.stone);
  w.set(-1, Y + 1, 0, B.stone); w.set(3, Y + 1, 0, B.stone);
  w.set(0, Y + 1, 0, B.water); w.set(2, Y + 1, 0, B.water); g.settle();
  assert.equal(w.get(1, Y + 1, 0), B.water, 'middle became a source');
  // the rule does not apply over air
  const w2 = new FakeWorld({ fill: (x, y) => (y <= Y && x !== 1 ? B.stone : 0) }), g2 = fluidGame(w2);
  for (let x = -1; x <= 3; x++) for (const z of [-1, 1]) w2.set(x, Y + 1, z, B.stone);
  w2.set(-1, Y + 1, 0, B.stone); w2.set(3, Y + 1, 0, B.stone);
  w2.set(0, Y + 1, 0, B.water); w2.set(2, Y + 1, 0, B.water); g2.run(200);
  assert.notEqual(w2.get(1, Y + 1, 0), B.water);
  // lava has no infinite rule
  const w3 = flat(), g3 = fluidGame(w3);
  for (let x = -1; x <= 3; x++) for (const z of [-1, 1]) w3.set(x, Y + 1, z, B.stone);
  w3.set(-1, Y + 1, 0, B.stone); w3.set(3, Y + 1, 0, B.stone);
  w3.set(0, Y + 1, 0, B.lava); w3.set(2, Y + 1, 0, B.lava); g3.settle(20000);
  assert.equal(L(w3, 1, Y + 1, 0), 1);
});

test('lava and water products: obsidian, cobblestone, stone, basalt', () => {
  { // water next to a lava source -> obsidian
    const w = flat(), g = fluidGame(w);
    w.set(0, Y + 1, 0, B.lava); w.set(1, Y + 1, 0, B.water);
    assert.equal(w.get(0, Y + 1, 0), B.obsidian);
  }
  { // water reaching flowing lava -> cobblestone
    const w = flat(), g = fluidGame(w);
    for (let x = -1; x <= 6; x++) for (const z of [-1, 1]) w.set(x, Y + 1, z, B.stone);
    w.set(-1, Y + 1, 0, B.stone); w.set(6, Y + 1, 0, B.stone);
    w.set(0, Y + 1, 0, B.lava); g.settle(20000);
    assert.equal(L(w, 2, Y + 1, 0), 2);
    w.set(5, Y + 1, 0, B.water); g.settle(20000);
    assert.equal(w.get(3, Y + 1, 0), B.cobblestone);
    assert.equal(w.get(0, Y + 1, 0), B.lava);
  }
  { // lava falling onto water -> stone
    const w = flat(), g = fluidGame(w);
    w.set(0, Y + 1, 0, B.water); w.set(0, Y + 2, 0, B.stone); g.settle();
    w.set(0, Y + 2, 0, 0); w.set(0, Y + 3, 0, B.lava);
    g.settle(20000);
    assert.equal(w.get(0, Y + 1, 0), B.stone);
  }
  { // lava over ashsoil beside packed ice -> abyssal basalt
    const w = flat(B.ashsoil), g = fluidGame(w);
    w.set(1, Y + 1, 0, B.packed_ice); w.set(0, Y + 1, 0, B.lava);
    assert.equal(w.get(0, Y + 1, 0), B.abyssal_basalt);
  }
});

test('flow prefers the way down (slope finding)', () => {
  const w = flat(), g = fluidGame(w);
  w.set(3, Y, 0, 0); // a hole 3 east
  w.set(0, Y + 1, 0, B.water); g.settle();
  assert.equal(L(w, 1, Y + 1, 0), 1);
  assert.equal(L(w, -1, Y + 1, 0), null, 'does not spread away from the hole');
  assert.equal(L(w, 3, Y, 0), 8);
});

test('flowing water washes plants away and drops them; never flows into stone', () => {
  const w = flat(), g = fluidGame(w);
  w.set(2, Y + 1, 0, B.red_flower);
  w.set(0, Y + 2, 2, B.stone); w.set(0, Y + 1, 2, B.stone);
  w.set(0, Y + 1, 0, B.water); g.settle();
  assert.equal(L(w, 2, Y + 1, 0), 2);
  assert.ok(g.entities.dropped.some(d => d[0] === BLOCKS[B.red_flower].drop), 'the flower dropped');
  assert.equal(w.get(0, Y + 1, 2), B.stone);
});

test('unloaded neighbours stop the flood and it resumes when they load', () => {
  let edge = 3;
  const w = flat(B.stone, Y, { loaded: (x) => x < edge }), g = fluidGame(w);
  w.set(0, Y + 1, 0, B.water); g.run(200);
  assert.equal(L(w, 2, Y + 1, 0), 2);
  edge = 100; g.run(400);
  assert.equal(L(w, 5, Y + 1, 0), 5);
});

test('waterlogging: side table, acts as a source, breaking leaves water, save/load', () => {
  const w = flat(), g = fluidGame(w);
  const stair = BLOCKS.find(d => d && d.stairs)?.id;
  w.set(0, Y + 1, 0, stair);
  assert.ok(setWaterlogged(g, 0, Y + 1, 0, true));
  assert.ok(isWaterlogged(g, 0, Y + 1, 0));
  assert.equal(setWaterlogged(g, 5, Y, 5, true), false, 'stone cannot be waterlogged');
  g.settle();
  assert.equal(L(w, 1, Y + 1, 0), 1);
  const saved = Fluids.save();
  Fluids.load(saved); assert.ok(isWaterlogged(g, 0, Y + 1, 0));
  w.set(0, Y + 1, 0, 0);
  assert.equal(w.get(0, Y + 1, 0), B.water);
  assert.ok(!isWaterlogged(g, 0, Y + 1, 0));
});

test('currents push along the flow; bubble columns lift and sink', () => {
  const w = flat(), g = fluidGame(w);
  w.set(0, Y + 1, 0, B.water); g.settle();
  const v = flowVector(g, 3, Y + 1, 0);
  assert.ok(v.x > 0.9, 'flows away from the source');
  const body = { pos: { x: 3.5, y: Y + 1, z: 0.5 }, vel: { x: 0, y: 0, z: 0 } };
  assert.ok(applyCurrent(g, body)); assert.ok(body.vel.x > 0);
  // bubble columns
  const w2 = flat(B.ashsoil), g2 = fluidGame(w2);
  for (let y = Y + 1; y <= Y + 4; y++) { for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) w2.set(dx, y, dz, B.stone); }
  for (let y = Y + 1; y <= Y + 4; y++) w2.set(0, y, 0, B.water);
  g2.settle();
  for (let y = Y + 1; y <= Y + 4; y++) assert.equal(w2.get(0, y, 0), B.bubble_rise, `rise at ${y}`);
  const b = { pos: { x: 0.5, y: Y + 2, z: 0.5 }, vel: { x: 0, y: 0, z: 0 } };
  applyCurrent(g2, b); assert.ok(b.vel.y > 0);
  w2.set(0, Y, 0, B.magma_rock); g2.settle();
  assert.equal(w2.get(0, Y + 4, 0), B.bubble_sink);
  const s = { pos: { x: 0.5, y: Y + 2, z: 0.5 }, vel: { x: 0, y: 0, z: 0 } };
  applyCurrent(g2, s); assert.ok(s.vel.y < 0);
  w2.set(0, Y, 0, B.stone); g2.settle();
  assert.equal(w2.get(0, Y + 4, 0), B.water);
});

// ---------- fire ----------
function fireGame(world, seed = 7) { return fakeGame(world, { systems: [Fluids, Fire], rand: mulberry(seed) }); }

test('fire never spreads into stone', () => {
  const w = flat(), g = fireGame(w);
  for (let x = -3; x <= 3; x++) for (let z = -3; z <= 3; z++) for (let y = Y + 1; y <= Y + 4; y++) if (x || z || y > Y + 1) w.set(x, y, z, B.stone);
  assert.ok(ignite(g, 0, Y + 1, 0));
  g.run(3000);
  assert.equal(w.count(B.stone) > 0, true);
  for (let x = -3; x <= 3; x++) for (let z = -3; z <= 3; z++) for (let y = Y + 1; y <= Y + 4; y++) if (x || z || y > Y + 1) assert.equal(w.get(x, y, z), B.stone);
  assert.equal(flammability(B.stone), null);
  assert.equal(flammability(B.cobblestone), null);
  assert.ok(flammability(B.oak_planks)); assert.ok(flammability(B.oak_leaves)); assert.ok(flammability(B.white_wool ?? (B.oak_log)));
});

test('fire spreads through planks, burns them away and goes out', () => {
  const w = flat(), g = fireGame(w, 3);
  for (let x = 0; x < 8; x++) w.set(x, Y + 1, 0, B.oak_planks);
  assert.ok(ignite(g, 0, Y + 2, 0));
  g.run(12000);
  let planks = 0; for (let x = 0; x < 8; x++) if (w.get(x, Y + 1, 0) === B.oak_planks) planks++;
  assert.ok(planks < 8, `some planks burned (${planks} left)`);
  let fires = 0; for (const [k, v] of w.m) if (BLOCKS[v]?.fire) fires++;
  g.run(20000);
  let left = 0; for (const [k, v] of w.m) if (BLOCKS[v]?.fire) left++;
  assert.equal(left, 0, 'all fire burned out');
});

test('fire needs support; rain puts it out; doFireTick off stops spread; pale flame lives on ashsoil', () => {
  const w = flat(), g = fireGame(w);
  assert.equal(ignite(g, 0, Y + 5, 0), false, 'no fire in mid air');
  assert.ok(ignite(g, 0, Y + 1, 0));
  w.set(0, Y, 0, 0); assert.equal(w.get(0, Y + 1, 0), 0, 'support removed');
  // rain
  const w2 = flat(), g2 = fireGame(w2, 11); g2.seed = 5;
  W.clock = null; W.pending = null;
  setWeather(g2, 'rain', 100000);
  for (let x = 0; x < 3; x++) w2.set(x, Y + 1, 0, B.oak_log);
  ignite(g2, 0, Y + 2, 0);
  g2.run(2000);
  assert.equal(BLOCKS[w2.get(0, Y + 2, 0)]?.fire ? 1 : 0, 0, 'rain put it out');
  setWeather(g2, 'clear', 100000);
  // game rule
  const w3 = flat(), g3 = fireGame(w3); g3.rules.doFireTick = false;
  for (let x = 0; x < 8; x++) w3.set(x, Y + 1, 0, B.oak_leaves);
  ignite(g3, 0, Y + 2, 0); g3.run(3000);
  let n = 0; for (const [, v] of w3.m) if (BLOCKS[v]?.fire) n++;
  assert.equal(n, 1); for (let x = 0; x < 8; x++) assert.equal(w3.get(x, Y + 1, 0), B.oak_leaves);
  // pale flame
  const w4 = flat(B.ashsoil), g4 = fireGame(w4);
  ignite(g4, 0, Y + 1, 0); assert.equal(w4.get(0, Y + 1, 0), B.pale_flame);
  g4.run(5000); assert.equal(w4.get(0, Y + 1, 0), B.pale_flame, 'burns forever');
  // water puts fire out
  const w5 = flat(), g5 = fireGame(w5);
  ignite(g5, 2, Y + 1, 0); w5.set(0, Y + 1, 0, B.water); g5.settle(500);
  assert.ok(!BLOCKS[w5.get(2, Y + 1, 0)].fire);
});

// ---------- weather and sky ----------
test('weather clock is deterministic by seed and saves its state', () => {
  const seq = (seed) => { const c = new WeatherClock(seed), out = []; for (let i = 0; i < 40; i++) { c.step(25000); out.push(c.state); } return out.join(','); };
  assert.equal(seq(42), seq(42));
  assert.notEqual(seq(42), seq(43));
  assert.ok(seq(42).includes('rain'));
  const a = new WeatherClock(9); a.step(123456);
  const b = new WeatherClock(1); b.load(a.serialize());
  for (let i = 0; i < 30; i++) { a.step(7000); b.step(7000); assert.equal(a.state, b.state); }
  const c = new WeatherClock(1); c.set('thunder', 500); assert.equal(c.state, 'thunder'); c.step(501); assert.notEqual(c.state, 'thunder');
});

test('rain or snow by biome temperature; deserts stay dry', () => {
  const g = fakeGame(flat(), { seed: 3 });
  const T = { x0: 0.5 };
  g.gen = { biomes: [{ name: 'plains' }, { name: 'snowy_tundra' }, { name: 'desert' }], col: (x) => (x < 100 ? { T: 0.5, biome: 0, h: 70 } : x < 200 ? { T: -0.8, biome: 1, h: 70 } : { T: 0.9, biome: 2, h: 70 }) };
  W.clock = null; W.pending = null;
  setWeather(g, 'clear', 1000); assert.equal(precipAt(g, 0, 71, 0), 'none');
  setWeather(g, 'rain', 1000);
  assert.equal(precipAt(g, 0, 71, 0), 'rain');
  assert.equal(precipAt(g, 150, 71, 0), 'snow');
  assert.equal(precipAt(g, 250, 71, 0), 'none');
  assert.equal(precipAt(g, 0, 700, 0), 'snow', 'cold high up');
  void T;
});

test('snow layers build up and water freezes in the cold', () => {
  const w = flat(B.grass), g = fakeGame(w, { seed: 3, systems: [Weather] });
  g.gen = { biomes: [{ name: 'snowy_tundra' }], col: () => ({ T: -0.8, biome: 0, h: Y }) };
  W.clock = null; W.pending = null; setWeather(g, 'rain', 100000);
  for (let i = 0; i < 400; i++) Weather.randomTick(g, 0, Y, 0, w.get(0, Y, 0)), Weather.randomTick(g, 0, Y + 1, 0, w.get(0, Y + 1, 0));
  assert.equal(BLOCKS[w.get(0, Y + 1, 0)].snowLayer, 2);
  w.set(5, Y, 5, B.water);
  for (let i = 0; i < 400 && w.get(5, Y, 5) === B.water; i++) Weather.randomTick(g, 5, Y, 5, B.water);
  assert.equal(w.get(5, Y, 5), B.ice);
});

test('moon has 8 phases that follow the days and set the slime odds', () => {
  const g = fakeGame(flat(), { seed: 2, systems: [Weather] });
  Weather.load({ day: 0 });
  const phases = new Set();
  for (let d = 0; d < 9; d++) { g.time = 23990; g.run(20); phases.add(moonPhase(g)); }
  assert.equal(phases.size, 8);
  W.day = 0; assert.equal(moonBrightness(g), 1);
  W.day = 4; assert.equal(moonBrightness(g), 0);
  W.day = 10; assert.equal(moonPhase(g), 2);
  const s = Weather.save(); assert.equal(s.day, 10);
});

test('lightning sets fire, hurts and changes mobs', () => {
  const w = flat(), g = fakeGame(w, { systems: [Fire], rand: mulberry(1) });
  const hits = [];
  g.entities.damage = (e, n, from, kb, fire) => { hits.push([e.type, n, fire]); };
  const bloomer = { type: 'bloomer', pos: { x: 0.5, y: Y + 1, z: 0.5 }, def: {} };
  const far = { type: 'woolback', pos: { x: 30, y: Y + 1, z: 0 }, def: {} };
  g.entities.list.push(bloomer, far);
  W.clock = null; setWeather(g, 'clear', 1000);
  strike(g, 0, Y, 0);
  assert.ok(BLOCKS[w.get(0, Y + 1, 0)]?.fire, 'fire at the strike');
  assert.equal(bloomer.charged, true);
  assert.deepEqual(hits.map(h => h[0]), ['bloomer']);
  assert.ok(typeof CONVERT === 'object');
});
