// Round 4: the festival calendar and its one shared task (src/realm/festivals.js). node --test test/realm-festivals.test.mjs
import './dom-stub.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import '../src/recipes.js';
import '../src/gameplay_blocks.js';
import '../src/kitchen/powers.js';
import { BY_NAME as B } from '../src/blocks.js';
import { SYSTEMS, SERVICES } from '../src/registry.js';
import { FakeWorld } from './fakeworld.mjs';
import * as F from '../src/realm/festivals.js';
import { bucket, pkeyOf } from '../src/realm/standing.js';

const vec = (x, y, z) => ({ x, y, z });
const BELL = [100, 65, 100];
function town(pop = 10, stock = {}) {
  return { id: 'town:1', bell: BELL.slice(), folk: [], vx: { prosperity: 0.9, townSite: { id: 7, centre: BELL.slice() }, econ: { pop, state: 'ok', prosperity: 0.9, stock: { wheat: 100, bread: 100, log: 100, torch: 100, glow: 100, meal: 100, coal: 100, ...stock } } } };
}
function game(s) {
  const world = FakeWorld.flat(B.grass, 64);
  const g = {
    world, ticks: 0, time: 3000, meta: {}, blockEntities: new Map(), beKey: (x, y, z) => `0:${x},${y},${z}`,
    player: { pos: vec(98, 65, 98), pid: 'p1' },
    folk: { state: { settlements: { [s.id]: s } } },
    events: { log: [], emit(...a) { this.log.push(a); } },
    entities: { list: [], drops: [], dropItem(id, n, x, y, z) { g.entities.drops.push({ id, n, pos: vec(x, y, z), age: 0, gift: 1 }); } },
    sounds: [], bursts: 0,
    audio: { sfx(n, o) { g.sounds.push([n, o]); } }, particles: { burst() { g.bursts++; } },
  };
  return g;
}
// the first day this town keeps a festival (optionally of a kind)
function festDay(s, kind = null, from = 1) {
  for (let d = from; d < 2000; d++) { const f = F.festivalOn({ ticks: 0 }, s, d); if (f && (!kind || f.kind === kind)) return d; }
  throw new Error('no festival day');
}
function setDay(g, d, time = 3000) { g.ticks = d * 24000 + time; g.time = time; }
const sys = () => SYSTEMS.find(x => x.name === 'realm_festivals');
function pass(g) { g.ticks = Math.ceil(g.ticks / F.FEST.every) * F.FEST.every; sys().tick(g); }

test('the calendar is deterministic, pure, and keeps all five festivals', () => {
  F.resetFestivals();
  const s = town(), seen = new Set(), days = [];
  for (let d = 1; d < 400; d++) { const a = F.festivalOn({ ticks: 0 }, s, d), b = F.festivalOn({ ticks: 99 }, s, d); assert.deepEqual(a, b); if (a) { seen.add(a.kind); days.push(d); } }
  assert.deepEqual([...seen].sort(), ['dead', 'harvest', 'lamp', 'midsummer', 'sowing']);
  assert.ok(days.length > 30 && days.length < 120, 'about one day in six: ' + days.length);
  assert.deepEqual(F.festivalOn({ ticks: 0 }, town(), days[0]), F.festivalOn({ ticks: 0 }, town(), days[0]));
  const poor = town(); poor.vx.prosperity = 0.2; for (let d = 1; d < 100; d++) assert.equal(F.festivalOn({ ticks: 0 }, poor, d), null, 'a poor town keeps none');
  assert.equal(Object.keys(F.FS.tasks).length, 0, 'the pure function wrote nothing');
});

test('one task per festival: items, need and the town goods follow the kind', () => {
  const s = town(20);
  for (const kind of ['sowing', 'midsummer', 'harvest', 'lamp', 'dead']) {
    const f = F.festivalOn({ ticks: 0 }, s, festDay(s, kind));
    assert.equal(f.kind, kind); assert.equal(f.task.need, 20); assert.ok(f.task.items.length >= 3 && f.task.goods.length >= 2);
  }
  assert.equal(F.needFor(1), F.FEST.minNeed); assert.equal(F.needFor(500), F.FEST.maxNeed);
  const g = game(s), d = festDay(s, 'harvest'); setDay(g, d); pass(g); pass(g);
  assert.equal(Object.keys(F.FS.tasks).length, 1, 'one record for the town');
  assert.equal(F.FS.tasks[s.id].kind, 'harvest');
});

test('the bell rings once at the start, the town carries from its stock, you add by dropping and by the chest', () => {
  F.resetFestivals();
  const s = town(20), g = game(s), d = festDay(s, 'harvest'); setDay(g, d, 3000);
  pass(g); assert.equal(g.sounds.filter(x => x[0] === 'bell').length, 1);
  pass(g); assert.equal(g.sounds.filter(x => x[0] === 'bell').length, 1, 'once');
  const t = F.FS.tasks[s.id]; assert.equal(t.town, 0, 'nothing carried at the very start');
  const stock0 = s.vx.econ.stock.wheat + s.vx.econ.stock.bread;
  setDay(g, d, 7000); pass(g);
  assert.ok(t.town > 0 && t.town <= 12, 'the town carried its share: ' + t.town);
  assert.equal(s.vx.econ.stock.wheat + s.vx.econ.stock.bread, stock0 - t.town, 'it came out of the stock');
  assert.equal(t.you, 0);
  // you: a pumpkin on the ground by the bell (4 points), and bread in a chest beside it
  g.entities.drops.push({ id: B.pumpkin, n: 1, pos: vec(101.5, 65, 99.5), age: 0 });
  g.entities.drops.push({ id: B.diamond ?? B.stick, n: 5, pos: vec(101.5, 65, 99.5), age: 0 });   // not wanted: stays
  g.world.set(102, 65, 100, B.chest);
  const items = new Array(27).fill(null); items[0] = { id: B.bread, n: 2 }; items[1] = { id: B.torch, n: 3 };
  g.blockEntities.set(g.beKey(102, 65, 100), { items });
  const before = t.got; pass(g);
  assert.equal(t.you, 4 + 4, 'pumpkin 4 + two loaves 2 each');
  assert.equal(t.got - before, 8);
  assert.equal(g.entities.drops[0].n, 0); assert.equal(g.entities.drops[1].n, 5, 'unwanted drops are left');
  assert.equal(items[0], null); assert.equal(items[1].n, 3, 'torches are not for the harvest');
});

test('completion: the feast once, the deed once, joy up, a gift at the bell', () => {
  F.resetFestivals();
  const s = town(10), g = game(s), d = festDay(s, 'harvest'); setDay(g, d, 8000);
  let fed = 0; const real = SERVICES.food.shareFeast; SERVICES.food.shareFeast = (...a) => { fed++; return 0; };
  try {
    const p0 = s.vx.econ.prosperity = 0.6;
    pass(g);
    const t = F.FS.tasks[s.id]; assert.ok(!t.done);
    g.entities.drops.push({ id: B.pumpkin, n: 5, pos: vec(100.5, 65, 100.5), age: 0 });   // 20 points
    pass(g);
    assert.equal(t.done, 1); assert.equal(fed, 1);
    assert.ok(s.vx.econ.prosperity > p0, 'joy');
    assert.equal(g.events.log.filter(e => e[1] === 'festival').length, 1);
    assert.ok(g.entities.drops.some(x => x.gift), 'a gift lies by the bell');
    const gifts = bucket(g, pkeyOf(g)).deeds.gift;
    assert.ok(gifts > 0, 'the deed was counted');
    for (let k = 0; k < 5; k++) { g.entities.drops.push({ id: B.pumpkin, n: 5, pos: vec(100.5, 65, 100.5), age: 0 }); pass(g); }
    assert.equal(fed, 1, 'no second feast'); assert.equal(bucket(g, pkeyOf(g)).deeds.gift, gifts, 'no second deed');
  } finally { SERVICES.food.shareFeast = real; }
});

test('the real kitchen feast feeds the folk at the bell', () => {
  F.resetFestivals();
  const s = town(10), g = game(s), d = festDay(s, 'sowing'); setDay(g, d, 8000);
  const v = { n: { food: 0, comfort: 0, company: 0 } };
  g.entities.list.push({ folk: v, pos: { x: 100.5, y: 65, z: 100.5 } });
  pass(g); g.entities.drops.push({ id: B.bread, n: 20, pos: vec(100.5, 65, 100.5), age: 0 }); pass(g);
  assert.equal(F.FS.tasks[s.id].done, 1); assert.equal(v.n.food, 1, 'the villager ate'); assert.ok(v.feasted > 0 || v.feasted === g.ticks);
});

test('an unfinished festival is thin: no feast, and the record is dropped the next day', () => {
  F.resetFestivals();
  const s = town(60, { wheat: 0, bread: 0 }), g = game(s), d = festDay(s, 'harvest'); setDay(g, d, 8000);
  pass(g); const t = F.FS.tasks[s.id]; assert.ok(t && !t.done);
  setDay(g, d, 20000); pass(g); assert.ok(!t.done, 'dusk passed');
  setDay(g, d + 1, 1000); pass(g); assert.equal(F.FS.tasks[s.id], undefined);
});

test('a town far away does nothing, and a poor day does nothing', () => {
  F.resetFestivals();
  const s = town(), g = game(s), d = festDay(s); setDay(g, d, 8000); g.player.pos = vec(2000, 65, 2000);
  assert.equal(F.tickFestivals(g), 0); assert.equal(Object.keys(F.FS.tasks).length, 0);
  g.player.pos = vec(98, 65, 98); setDay(g, d + 1 === festDay(s, null, d + 1) ? d + 2 : d + 1, 8000);
  const none = (() => { for (let k = d + 1; k < d + 50; k++) if (!F.festivalOn({ ticks: 0 }, s, k)) return k; })();
  setDay(g, none, 8000); F.FS.tasks = {}; assert.equal(F.tickFestivals(g), 0);
});

test('save and load keep the progress; the system ticks every FEST.every', () => {
  F.resetFestivals();
  const s = town(20), g = game(s), d = festDay(s, 'lamp'); setDay(g, d, 8000);
  pass(g); g.entities.drops.push({ id: B.candle, n: 2, pos: vec(100.5, 65, 100.5), age: 0 }); pass(g);
  const snap = JSON.parse(JSON.stringify(sys().save())); const t = { ...F.FS.tasks[s.id] };
  assert.ok(t.you === 4);
  F.resetFestivals(); assert.equal(Object.keys(F.FS.tasks).length, 0);
  sys().load(snap); assert.deepEqual(F.FS.tasks[s.id], t);
  sys().load(null); assert.equal(Object.keys(F.FS.tasks).length, 0);
  sys().load(snap); const got = F.FS.tasks[s.id].got; g.ticks += 1; sys().tick(g); assert.equal(F.FS.tasks[s.id].got, got, 'off-beat ticks do nothing');
});

test('cost: an idle pass over many far towns, and a festival pass, stay tiny', () => {
  F.resetFestivals();
  const s = town(30), g = game(s); const sets = g.folk.state.settlements;
  for (let i = 0; i < 40; i++) { const o = town(); o.id = 'far:' + i; o.bell = [5000 + i * 300, 65, 0]; sets[o.id] = o; }
  const d = festDay(s); setDay(g, d, 8000);
  for (let i = 0; i < 300; i++) g.entities.drops.push({ id: B.stick, n: 1, pos: vec(100 + (i % 20), 65, 100 + (i % 7)), age: 0 });
  const N = 2000, t0 = process.hrtime.bigint();
  for (let i = 0; i < N; i++) { F.FS.tasks = {}; F.tickFestivals(g); }
  const us = Number(process.hrtime.bigint() - t0) / 1000 / N;
  console.log('festival pass (town + 40 far towns + 300 drops): ' + us.toFixed(1) + ' us');
  assert.ok(us < 300, 'a pass is ' + us + 'us');
  assert.ok(Object.keys(F.FS.tasks).length <= 1, 'no growth');
  const sy = sys(); const t1 = process.hrtime.bigint();
  for (let i = 0; i < 100000; i++) { g.ticks = i * 7 + 1; sy.tick(g); }
  const per = Number(process.hrtime.bigint() - t1) / 1000 / 100000;
  console.log('off-beat tick: ' + per.toFixed(3) + ' us');
  assert.ok(per < 2);
});
