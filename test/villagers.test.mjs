// Villagers (hearthfolk): the thirteen trades and their stations, job claiming, tiers, restock, prices, gossip,
// breeding and walking. Run: node --test test/villagers.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { FakeWorld } from './fakeworld.mjs';
import { BY_NAME as B, BLOCKS } from '../src/blocks.js';
import { WORKSTATIONS } from '../src/gameplay_blocks.js';
import { RECIPES } from '../src/recipes.js';
import { TRADES, PROFESSIONS, TIER_XP, offersFor, price, restock, needsRestock, bookPrice, profOf } from '../src/trades.js';
import { makeFolk, setProfession, villagerLevel, pickStation, takeJob, isLocked, Gossip, spreadGossip, gossipV, tradeRep,
  canBreed, simpletonRoll, findPath, standable, restockDue } from '../src/mobs/folk.js';

const roll = () => () => ({ sharpness: 3 });

test('thirteen trades, each with a station block that can be crafted', async () => {
  await (await import('../src/content/alchemy.js')).loadAlchemyRecipes();     // the kilns, stand and cutter (WP4)
  (await import('../src/recipes.js')).finalizeRecipes(true);                  // the classic table, as the game does at start
  assert.equal(PROFESSIONS.length, 13);
  for (const p of PROFESSIONS) {
    const st = Object.keys(WORKSTATIONS).filter(n => WORKSTATIONS[n] === p);
    assert.ok(st.length, p + ' has a station');
    for (const n of st) assert.ok(B[n] !== undefined && BLOCKS[B[n]], n + ' is a block');
    const base = st.find(n => !n.endsWith('_lit'));
    assert.ok(RECIPES.some(r => r.out === B[base]), base + ' has a recipe');
    assert.equal(TRADES[p].length, 5, p + ' five tiers');
    const v = { prof: p, tier: 4, seed: 99 };
    const o = offersFor(v, roll());
    for (let t = 0; t < 5; t++) assert.ok(o.some(x => x.tier === t), `${p} tier ${t} has an offer`);
    assert.equal(o.filter(x => x.tier === 0).length, 2, p + ' starts with two offers');
    assert.ok(o.every(x => x.give.n >= 1 && x.give.n <= 64 && x.max > 0 && x.xp > 0 && x.mult > 0));
  }
  assert.ok(RECIPES.some(r => r.out === B.leather_chestplate), 'leather armour is craftable');
  assert.equal(WORKSTATIONS.cauldron, 'leatherworker');
  assert.equal(WORKSTATIONS.blast_kiln_lit, WORKSTATIONS.blast_kiln, 'a lit kiln is the same station');
});

test('job claiming: the jobless take the nearest free station, the trade comes on arrival, locked once traded', () => {
  const s = { bell: [0, 0, 0], folk: [], stations: [{ p: [10, 0, 0], prof: 'librarian' }, { p: [4, 0, 0], prof: 'mason' }] };
  const a = makeFolk(1, null, 's'), b = makeFolk(2, null, 's'), fool = makeFolk(3, null, 's', true);
  s.folk.push(a, b, fool);
  const st = pickStation(s, a); assert.equal(st.prof, 'mason', 'nearest first');
  a.work = st.p; a.want = st.prof;
  assert.equal(pickStation(s, b).prof, 'librarian', 'a claimed station is not free');
  assert.equal(pickStation(s, fool), null, 'the simpleton never takes a trade');
  assert.equal(a.prof, null, 'no trade until the station is reached');
  assert.equal(takeJob(a), true); assert.equal(a.prof, 'mason'); assert.ok(a.offers.length === 2);
  assert.equal(isLocked(a), false);
  // station broken before any trade: jobless again and free to take any station
  a.work = null; setProfession(a, null);
  assert.equal(pickStation(s, a).prof, 'mason');
  setProfession(a, 'mason'); a.xp = 1; a.locked = true;
  s.stations = [{ p: [3, 0, 0], prof: 'librarian' }, { p: [30, 0, 0], prof: 'mason' }];
  assert.equal(pickStation(s, a).prof, 'mason', 'a locked folk only takes its own kind of station');
  assert.equal(profOf('scribe'), 'librarian'); assert.equal(profOf('weaver'), 'shepherd'); assert.equal(profOf('fisher'), 'fisherman');
  let fools = 0; for (let i = 0; i < 12000; i++) if (simpletonRoll(i * 7919 + 13)) fools++;
  assert.ok(fools > 600 && fools < 1400, 'about one in twelve: ' + fools);
});

test('levels: classic XP thresholds, two new offers per tier, enchanted books priced by level', () => {
  assert.deepEqual(TIER_XP, [0, 10, 70, 150, 250]);
  const v = makeFolk(4321); setProfession(v, 'armorer');
  assert.equal(v.offers.length, 2);
  v.xp = 9; assert.equal(villagerLevel(v), false);
  v.xp = 10; assert.equal(villagerLevel(v), true); assert.equal(v.tier, 1); assert.equal(v.offers.length, 4);
  v.xp = 150; villagerLevel(v); assert.equal(v.tier, 3); assert.equal(v.offers.length, 8);
  v.xp = 250; villagerLevel(v); assert.equal(v.tier, 4); assert.equal(v.offers.length, 10);
  assert.ok(v.offers.filter(o => o.tier >= 3).every(o => o.take.ench), 'expert and master armour comes enchanted');
  const same = makeFolk(4321); setProfession(same, 'armorer'); same.xp = 250; villagerLevel(same);
  assert.deepEqual(same.offers.map(o => o.take.id), v.offers.map(o => o.take.id), 'offers are fixed by the seed');
  const lib = makeFolk(77); setProfession(lib, 'librarian'); lib.xp = 999; villagerLevel(lib);
  for (const o of lib.offers.filter(o => o.take.id === B.enchanted_book)) {
    assert.equal(o.give2.id, B.book, 'a book trade also takes a book');
    assert.ok(o.give.n >= 5 && o.give.n <= 64);
  }
  const r = () => 0; assert.equal(bookPrice({ a: 1 }, r), 5); assert.equal(bookPrice({ a: 5 }, () => 0.999), 64);
});

test('restock: uses come back, demand rises after heavy use and falls after a glut of supply', () => {
  const o = { give: { id: 1, n: 20 }, take: { id: 2, n: 1 }, uses: 16, max: 16, demand: 0, mult: 0.05, xp: 2 };
  const v = { offers: [o] };
  assert.equal(needsRestock(v), true);
  restock(v); assert.equal(o.uses, 0); assert.equal(o.demand, 16, 'demand += uses - (max - uses)');
  assert.equal(price(o, 0), 20 + Math.floor(20 * 16 * 0.05), 'high demand raises the price');
  assert.equal(needsRestock(v), false);
  restock(v); assert.equal(o.demand, 0, 'unused: demand falls, never below zero');
  assert.equal(price(o, 0), 20);
  // twice a day, only in working hours
  const f = {}; assert.equal(restockDue(f, 2600, 3), true); assert.equal(restockDue(f, 2700, 3), false);
  assert.equal(restockDue(f, 6600, 3), true); assert.equal(restockDue(f, 9500, 3), false);
});

test('prices: reputation, the hero mark and a cure', () => {
  const tool = { give: { id: 1, n: 20 }, demand: 0, mult: 0.2 }, food = { give: { id: 1, n: 6 }, demand: 0, mult: 0.05 };
  assert.equal(price(tool, 0), 20);
  assert.equal(price(tool, 10), 18, 'good repute lowers prices by rep * multiplier');
  assert.equal(price(tool, -25), 25, 'harm raises them');
  assert.equal(price(tool, 0, 1), 20 - 6, 'hero I: 30% off');
  assert.equal(price(tool, 0, 5), 20 - Math.floor(0.55 * 20), 'hero V: 55% off');
  assert.equal(price(food, 0, 1), 5, 'the hero cut is at least one');
  assert.equal(price(tool, 999), 1, 'never below one');
  assert.equal(price({ give: { n: 60 }, demand: 50, mult: 0.2 }, 0), 64, 'never above a stack');
  // a cured folk remembers: major positive 20 and minor positive 25 -> rep 125
  const v = makeFolk(5); gossipV(v).add('major_positive', 20); gossipV(v).add('minor_positive', 25);
  assert.equal(tradeRep(null, v), 125);
  assert.equal(price(tool, tradeRep(null, v)), 1, 'cured: the deep discount');
  const s = { gossip: new Gossip({ trading: 10 }) };
  assert.equal(tradeRep(s, makeFolk(6)), 10, 'what the hamlet says counts for every folk');
});

test('gossip: hurting lowers, trading raises, it spreads at the bell with a loss and a cure stays personal', () => {
  const a = new Gossip(), b = new Gossip();
  a.add('minor_negative', 25); a.add('trading', 10); a.add('major_positive', 20);
  assert.ok(a.rep() > 0);
  spreadGossip(a, b);
  assert.equal(b.v.minor_negative, 5, 'minor negative loses 20 when told');
  assert.equal(b.v.trading || 0, 0, 'trading gossip loses 20 when told');
  assert.equal(b.v.major_positive || 0, 0, 'a cure is never passed on');
  const c = new Gossip({ major_negative: 30 }), d = new Gossip({ major_negative: 25 });
  spreadGossip(c, d); assert.equal(d.v.major_negative, 25, 'the listener keeps the larger');
  spreadGossip(new Gossip({ major_negative: 100 }), d); assert.equal(d.v.major_negative, 90);
  assert.ok(d.rep() < 0);
});

test('breeding: two adults, a free bed, twelve food, daylight, no raid', () => {
  const ok = { adults: 2, alive: 2, beds: 3, food: 12, phase: 'work', raid: false };
  assert.equal(canBreed(ok), true);
  assert.equal(canBreed({ ...ok, beds: 2 }), false, 'no free bed');
  assert.equal(canBreed({ ...ok, food: 11 }), false, 'not enough food');
  assert.equal(canBreed({ ...ok, adults: 1 }), false);
  assert.equal(canBreed({ ...ok, phase: 'sleep' }), false);
  assert.equal(canBreed({ ...ok, raid: true }), false);
});

test('walking: a path around a wall and up a step', () => {
  const w = FakeWorld.flat(B.grass, 0);
  for (let z = -3; z <= 3; z++) w.setMany([[3, 1, z, B.stone], [3, 2, z, B.stone]]);   // wall at x = 3
  w.set(6, 1, 0, B.stone);                                                             // a step
  const get = (x, y, z) => w.get(x, y, z);
  assert.equal(standable(get, 0, 1, 0), true); assert.equal(standable(get, 3, 1, 0), false);
  const path = findPath(get, [0, 1, 0], [8, 1, 0]);
  assert.ok(path && path.length > 8, 'found a way round');
  assert.ok(path.every(([x, y, z]) => standable(get, x, y, z)));
  assert.ok(path.some(([x, , z]) => x === 3 && Math.abs(z) > 3), 'goes round the end of the wall');
  assert.equal(findPath(get, [0, 1, 0], [500, 1, 0], 200), null, 'gives up beyond its budget');
});

test('live: folk walk to a lectern and a cauldron and take those trades; breaking an untraded station frees them', async () => {
  const THREE = await import('../vendor/three.module.js');
  const { Entities } = await import('../src/entities.js');
  const { SYSTEMS } = await import('../src/registry.js');
  const { Effects } = await import('../src/effects.js');
  await import('../src/mobs/raiders.js');
  const Y = 200;
  const w = FakeWorld.flat(B.grass, Y); w.dim = 0;
  w.setMany([[0, Y + 1, 0, B.hearth_bell], [6, Y + 1, 6, B.bed], [-6, Y + 1, 6, B.bed], [10, Y + 1, 0, B.lectern], [-10, Y + 1, 0, B.cauldron]]);
  for (let z = -3; z <= 3; z++) w.setMany([[7, Y + 1, z, B.stone], [7, Y + 2, z, B.stone]]);   // a wall before the lectern
  const h = {}; const events = { on: (e, f) => (h[e] ||= []).push(f), emit: (e, ...a) => (h[e] || []).forEach(f => f(...a)) };
  const player = { pos: new THREE.Vector3(3, Y + 1, 3), vel: new THREE.Vector3(), mode: 'survival', dead: false, sneak: false, hurts: 0,
    hurt() { return true; }, held: () => null, addXp() {}, consumeHeld() {} };
  player.fx = new Effects(player);
  const g = { scene: { add() {} }, world: w, player, events, ticks: 0, time: 2500, daylight: 1, seed: 3, rules: { difficulty: 'normal' },
    audio: { play() {}, mob() {} }, particles: { burst() {}, spark() {} }, ui: { tradeScreen(v) { g.traded = v; } },
    gen: { column: () => ({ biome: 'plains' }), structureAt: (d, x, z) => (d === 0 && Math.hypot(x, z) < 30 ? { type: 'settlement', x: 0, y: Y, z: 0, r: 20, id: 9 } : null) } };
  g.entities = new Entities(g); g.entities.spawning = () => {}; g.entities.dropItem = () => {};
  w.blockListeners.push((x, y, z, old, b) => { for (const s of SYSTEMS) s.onNeighbor?.(g, x, y, z, old, b); });
  const folkSys = SYSTEMS.find(s => s.name === 'folk');
  const step = n => { for (let i = 0; i < n; i++) { g.ticks++; g.time = (g.time + 1) % 24000; g.entities.tick(); folkSys.tick(g); } };
  step(60);
  const folk = () => g.entities.list.filter(e => e.type === 'hearthfolk');
  assert.ok(folk().length >= 2);
  assert.ok(folk().every(e => !e.folk.prof), 'nobody has a trade before reaching a station');
  for (let k = 0; k < 40 && !(folk().some(e => e.folk.prof === 'librarian') && folk().some(e => e.folk.prof === 'leatherworker')); k++) step(50);
  const lib = folk().find(e => e.folk.prof === 'librarian'), lw = folk().find(e => e.folk.prof === 'leatherworker');
  assert.ok(lib, 'walked round the wall to the lectern'); assert.ok(lw, 'the cauldron makes a leatherworker');
  // trading locks the librarian in; the leatherworker never traded and loses its trade with the cauldron
  lib.def.onInteract({ game: g, ent: lib, stack: null });
  assert.equal(g.traded, lib.folk);
  lib.folk.xp += lib.folk.offers[0].xp; g.entities.villagerLevel(lib.folk);
  assert.ok(lib.folk.locked);
  w.set(-10, Y + 1, 0, 0); w.set(10, Y + 1, 0, 0);
  assert.equal(lw.folk.prof, null, 'an untraded folk is jobless again');
  assert.equal(lib.folk.prof, 'librarian', 'a traded folk keeps its trade');
  // the hero mark shows on the offers it opens
  player.fx.add('hero', 2, 1000); lib.def.onInteract({ game: g, ent: lib, stack: null });
  assert.ok(lib.folk.offers.every(o => o.hero === 2));
  const saved = JSON.parse(JSON.stringify(folkSys.save()));
  const rec = Object.values(saved.settlements)[0].folk.find(v => v.prof === 'librarian');
  assert.ok(rec.g && rec.g.trading > 0, 'personal gossip is saved');
});
