// WP3 farming, food, animals, fishing: node tests against test/fakeworld.mjs (no browser, no three.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FakeWorld, fakeGame } from './fakeworld.mjs';
import { BLOCKS, ITEMS, BY_NAME as B } from '../src/blocks.js';
import '../src/gameplay_blocks.js';
import '../src/flora.js';              // the worldgen side registers flora woods (as in the game)
import * as F from '../src/farming.js';
import * as A from '../src/animals.js';
import * as Fi from '../src/fishing.js';
import { SYSTEMS, AI } from '../src/registry.js';

const seq = (vals) => { let i = 0; return () => vals[i++ % vals.length]; };
function rng(seed = 1) { let s = seed >>> 0; return () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function vec(x, y, z) { return { x, y, z, set(a, b, c) { this.x = a; this.y = b; this.z = c; }, copy(o) { this.x = o.x; this.y = o.y; this.z = o.z; } }; }
function mkGame(world, systems = []) {
  const g = fakeGame(world, { systems });
  g.drops = [];
  g.entities = {
    list: [], drops: g.drops,
    dropItem(id, n, x, y, z) { g.drops.push({ id, n, x, y, z }); },
    spawn(type, x, y, z) { const e = { type, def: { health: 8, ai: 'passive' }, pos: vec(x, y, z), vel: vec(0, 0, 0), w: 0.9, h: 1.3, health: 8, ai: { t: 0, cd: 0 }, onGround: true }; g.entities.list.push(e); return e; },
    remove(e) { g.entities.list.splice(g.entities.list.indexOf(e), 1); },
  };
  g.player = { pos: vec(0, 10, 0), mode: 'survival', food: 10, saturation: 0, exhaustion: 0, inv: [], xp: 0, held() { return this.inv[0]; }, consumeHeld() { const s = this.inv[0]; if (s && !--s.n) this.inv[0] = null; }, give(id, n = 1) { this.gave = (this.gave || []).concat([[id, n]]); return 0; }, addXp(n) { this.xp += n; }, damageHeld() {}, fx: { on: {}, add(n, l, t) { this.on[n] = { level: l, t }; }, level(n) { return this.on[n]?.level || 0; } } };
  g.blockEntities = new Map(); g.beKey = (x, y, z) => `0:${x},${y},${z}`;
  g.blockEntity = (x, y, z, type) => { const k = g.beKey(x, y, z); if (!g.blockEntities.has(k)) g.blockEntities.set(k, { type }); return g.blockEntities.get(k); };
  return g;
}
// flat dirt world with a farm: farmland at y=0 for |x|,|z| <= r, crops at y=1
function farm({ wet = true, water = null, r = 1 } = {}) {
  const w = FakeWorld.flat(B.dirt, 0);
  for (let x = -r; x <= r; x++) for (let z = -r; z <= r; z++) w.set(x, 0, z, wet ? B.farmland_wet : B.farmland);
  if (water) w.set(water[0], water[1], water[2], B.water);
  return w;
}

test('ids stay in the WP3 ranges and register on both sides', () => {
  for (const d of Object.values(ITEMS)) {
    if (!d) continue;
    const wp3 = /carrots|potatoes|beetroots|cinder_bulbs|_stem_|bramble_bush|cocoa_|bamboo|kelp|farmland_wet|composter_\d|cake_|_sapling$|rooted_seedling|^melon$/.test(d.name) && d.id >= 700;
    if (wp3 && d.isBlock) assert.ok(d.id >= 760 && d.id <= 819, d.name + ' ' + d.id);
  }
  for (const n of ['carrot', 'bone_meal', 'fishing_rod', 'spinepuff_bucket', 'fir_sapling', 'moonpetal_sapling']) assert.ok(B[n] >= 1500 && B[n] <= 1569, n);
  assert.equal(B.carrots_0, 760); assert.equal(B.rooted_seedling, 819); assert.equal(B.cake_0, 804);
  assert.ok(SYSTEMS.some(s => s.name === 'wp3.farming') && SYSTEMS.some(s => s.name === 'wp3.animals') && SYSTEMS.some(s => s.name === 'wp3.fishing'));
  for (const k of ['grazer', 'pet', 'fox', 'bee', 'fish']) assert.equal(typeof AI[k], 'function');
});

test('hydration: water within 4 blocks wets farmland, 5 does not; dry bare farmland turns to dirt', () => {
  const w = farm({ wet: false, water: [4, 0, 0] }), g = mkGame(w);
  F.farmlandTick(g, 0, 0, 0, B.farmland);
  assert.equal(w.get(0, 0, 0), B.farmland_wet);
  const w2 = farm({ wet: false, water: [5, 0, 0] }), g2 = mkGame(w2);
  w2.set(0, 1, 0, B.carrots_0);
  F.farmlandTick(g2, 0, 0, 0, B.farmland);
  assert.equal(w2.get(0, 0, 0), B.farmland, 'a crop keeps dry farmland');
  w2.set(0, 1, 0, 0);
  F.farmlandTick(g2, 0, 0, 0, B.farmland);
  assert.equal(w2.get(0, 0, 0), B.dirt);
  // water one block above the farmland level counts too, at any y (no world height)
  const w3 = farm({ wet: false }); w3.set(-3, 1, 2, B.water);
  assert.ok(F.hydrated(w3, 0, 0, 0)); assert.ok(!F.hydrated(w3, 0, 5000, 0));
});

test('growth points and odds follow the genre rule (wet 3x3 field, rows, dry soil)', () => {
  const w = farm({ wet: true });
  w.set(0, 1, 0, B.carrots_0);
  assert.equal(F.growthPoints(w, 0, 1, 0, B.carrots_0), 1 + 3 + 8 * 0.75);
  w.set(1, 1, 0, B.carrots_0); w.set(0, 1, 1, B.carrots_0);              // same crop on both axes halves it
  assert.equal(F.growthPoints(w, 0, 1, 0, B.carrots_0), 5);
  const dry = farm({ wet: false }); dry.set(0, 1, 0, B.wheat_0);
  assert.equal(F.growthPoints(dry, 0, 1, 0, B.wheat_0), 1 + 1 + 8 * 0.25);
  // Monte Carlo against the closed form: 4-stage ids use half the 8-age odds
  const N = 20000, R = rng(7);
  for (const [world, want] of [[farm({ wet: true }), F.growChance(10, 0.5)], [farm({ wet: false }), F.growChance(4, 0.5)]]) {
    const g = mkGame(world); let grown = 0;
    for (let i = 0; i < N; i++) { world.set(0, 1, 0, B.carrots_0); F.cropTick(g, 0, 1, 0, B.carrots_0, R); if (world.get(0, 1, 0) === B.carrots_1) grown++; }
    assert.ok(Math.abs(grown / N - want) < 0.01, `rate ${grown / N} vs ${want}`);
  }
  assert.ok(F.growChance(10, 0.5) > F.growChance(4, 0.5), 'wet farmland grows faster than dry');
});

test('growth needs light 9+: dark under cover never grows, a torch nearby lets it grow', () => {
  const w = farm({ wet: true }), g = mkGame(w);
  w.set(0, 3, 0, B.stone);                     // roof
  w.set(0, 1, 0, B.potatoes_0);
  for (let i = 0; i < 2000; i++) F.cropTick(g, 0, 1, 0, B.potatoes_0, () => 0);
  assert.equal(w.get(0, 1, 0), B.potatoes_0);
  assert.equal(F.lightAt(w, 0, 1, 0), 0);
  w.set(2, 1, 0, B.torch);                      // light 14, 2 away -> 12
  assert.equal(F.lightAt(w, 0, 1, 0), 12);
  F.cropTick(g, 0, 1, 0, B.potatoes_0, () => 0);
  assert.equal(w.get(0, 1, 0), B.potatoes_1);
  // the engine's light value wins when the World exposes one
  w.lightAt = () => 3; w.set(0, 1, 0, B.potatoes_0); F.cropTick(g, 0, 1, 0, B.potatoes_0, () => 0); assert.equal(w.get(0, 1, 0), B.potatoes_0);
});

test('crops on the wrong soil do not grow; stems set fruit beside themselves; trampling', () => {
  const w = FakeWorld.flat(B.grass, 0), g = mkGame(w);
  w.set(0, 1, 0, B.carrots_0); F.cropTick(g, 0, 1, 0, B.carrots_0, () => 0); assert.equal(w.get(0, 1, 0), B.carrots_0);
  const f = farm({ wet: true }), gf = mkGame(f);
  f.set(0, 1, 0, B.melon_stem_3); f.set(1, 0, 0, B.dirt);
  F.cropTick(gf, 0, 1, 0, B.melon_stem_3, () => 0);
  assert.equal(f.get(1, 1, 0), B.melon);
  f.set(0, 1, 0, B.wheat_3); assert.ok(F.trample(gf, 0, 0, 0));
  assert.equal(f.get(0, 0, 0), B.dirt); assert.equal(f.get(0, 1, 0), 0); assert.ok(gf.drops.some(d => d.id === B.wheat));
});

test('bone meal stages: 8-age crops jump 1 or 2 stages evenly, beetroot 1 stage 3/4 of the time', () => {
  const R = rng(3), N = 10000, hist = [0, 0, 0, 0];
  for (let i = 0; i < N; i++) hist[F.boneMealStage('wheat', 0, 4, R)]++;
  assert.equal(hist[0] + hist[3], 0);
  assert.ok(Math.abs(hist[1] / N - 0.5) < 0.02 && Math.abs(hist[2] / N - 0.5) < 0.02, hist.join());
  let up = 0; for (let i = 0; i < N; i++) if (F.boneMealStage('beetroots', 0, 4, R) === 1) up++;
  assert.ok(Math.abs(up / N - 0.75) < 0.02, String(up / N));
  // doses to mature from stage 0 (genre: 2-3 for wheat)
  let doses = 0; for (let i = 0; i < 2000; i++) { let s = 0; while (s < 3) { s = F.boneMealStage('carrots', s, 4, R); doses++; } }
  assert.ok(doses / 2000 > 2 && doses / 2000 < 3, String(doses / 2000));
  // world use: consumes on a growing crop, not on a ripe one; bramble +1; cinder bulbs refuse it
  const w = farm({ wet: true }), g = mkGame(w);
  w.set(0, 1, 0, B.carrots_3); assert.equal(F.applyBoneMeal(g, 0, 1, 0, R), false);
  w.set(0, 1, 0, B.carrots_0); assert.equal(F.applyBoneMeal(g, 0, 1, 0, R), true); assert.ok(w.get(0, 1, 0) > B.carrots_0);
  w.set(2, 1, 2, B.bramble_bush_1); F.applyBoneMeal(g, 2, 1, 2, R); assert.equal(w.get(2, 1, 2), B.bramble_bush_2);
  w.set(-2, 1, -2, B.cinder_bulbs_0); assert.equal(F.applyBoneMeal(g, -2, 1, -2, R), false);
});

test('bone meal on saplings grows a tree 45% of the time; flora seedlings keep their family', () => {
  let grew = 0;
  for (let i = 0; i < 400; i++) {
    const w = FakeWorld.flat(B.grass, 0), g = mkGame(w); g.seed = 42;
    w.set(0, 1, 0, B.birch_sapling);
    F.applyBoneMeal(g, 0, 1, 0, seq([i % 100 / 100, 0.3]));
    if (w.get(0, 1, 0) !== B.birch_sapling) grew++;
  }
  assert.equal(grew, 180);
  const w = FakeWorld.flat(B.grass, 0), g = mkGame(w); g.seed = 42;
  w.set(0, 1, 0, B.rooted_seedling); g.blockEntity(0, 1, 0, 'seedling').family = 'maple';
  assert.equal(F.saplingFamily(g, 0, 1, 0), 'maple');
  assert.ok(F.growSapling(g, 0, 1, 0, rng(5)));
  let logs = 0; for (let y = 1; y < 12; y++) if (F.isLog(w.get(0, y, 0))) logs++;
  assert.ok(logs >= 2, 'a maple trunk grew');
  assert.ok([...w.m.values()].some(id => BLOCKS[id]?.family === 'maple'), 'maple wood used');
});

test('composter: level 0 always fills, per-item odds after that, ready after 7, bone meal out', () => {
  assert.equal(F.composterAdd(0, 0.3, () => 0.99), 1);
  assert.equal(F.composterAdd(3, 0.3, () => 0.29), 4);
  assert.equal(F.composterAdd(3, 0.3, () => 0.31), 3);
  assert.equal(F.composterAdd(7, 1, () => 0), 7);
  assert.equal(F.compostChance(B.wheat_seeds), 0.3); assert.equal(F.compostChance(B.melon_slice), 0.5);
  assert.equal(F.compostChance(B.carrot), 0.65); assert.equal(F.compostChance(B.bread), 0.85); assert.equal(F.compostChance(B.pumpkin_pie), 1);
  assert.equal(F.compostChance(B.stone), 0);
  // items to fill 0 -> 7 with 30% items: 1 + 6 / 0.3 = 21 on average
  const R = rng(11); let total = 0;
  for (let k = 0; k < 3000; k++) { let l = 0; while (l < 7) { l = F.composterAdd(l, 0.3, R); total++; } }
  assert.ok(Math.abs(total / 3000 - 21) < 0.6, String(total / 3000));
  // in the world
  const w = FakeWorld.flat(B.dirt, 0), g = mkGame(w, [F.farmingSystem]);
  w.set(0, 1, 0, B.composter_6);
  g.player.inv[0] = { id: B.pumpkin_pie, n: 2 };
  assert.ok(F.useComposter(g, 0, 1, 0, g.player.held()));
  assert.equal(w.get(0, 1, 0), B.composter_7); assert.equal(g.player.inv[0].n, 1);
  g.run(20);
  assert.equal(w.get(0, 1, 0), B.composter_8);
  assert.ok(F.useComposter(g, 0, 1, 0, null));
  assert.equal(w.get(0, 1, 0), B.composter); assert.ok(g.drops.some(d => d.id === B.bone_meal));
});

test('leaf decay: leaves cut off from logs decay after the log is gone; connected ones stay', () => {
  const w = FakeWorld.flat(B.grass, 0), g = mkGame(w, [F.farmingSystem]);
  for (let y = 1; y <= 4; y++) w.set(0, y, 0, B.oak_log);
  for (let dx = -2; dx <= 2; dx++) for (let dz = -2; dz <= 2; dz++) if (dx || dz) w.set(dx, 4, dz, B.oak_leaves);
  w.set(0, 5, 0, B.oak_leaves);
  w.set(9, 1, 9, B.oak_log); w.set(9, 2, 9, B.oak_leaves);       // another tree
  assert.ok(F.logWithin(w, 2, 4, 2));
  for (let y = 1; y <= 4; y++) w.set(0, y, 0, 0);
  g.run(120);
  let left = 0; for (const v of w.m.values()) if (v === B.oak_leaves) left++;
  assert.equal(left, 1, 'only the other tree keeps its leaf');
  assert.equal(w.get(9, 2, 9), B.oak_leaves);
  // unloaded voxels count as support (never decay across a section edge)
  const u = new FakeWorld({ loaded: (x) => x < 3 }); u.set(2, 0, 0, B.oak_leaves);
  assert.ok(F.logWithin(u, 2, 0, 0));
});

test('food: saturation by item, bowls come back, poisoning odds, cake has 7 bites', () => {
  const w = FakeWorld.flat(B.dirt, 0), g = mkGame(w), p = g.player;
  p.food = 13; F.onEat(g, B.steak, 0); assert.ok(Math.abs(p.saturation - 8 * 0.8 * 2) < 1e-9);
  p.gave = []; F.onEat(g, B.beetroot_soup, 0); assert.deepEqual(p.gave[0], [B.bowl, 1]);
  let n = 0; for (let i = 0; i < 4000; i++) { p.fx.on = {}; F.onEat(g, B.poisonous_potato, 0); if (p.fx.on[F.poisonName()]) n++; }
  assert.ok(Math.abs(n / 4000 - 0.6) < 0.03);
  p.fx.on = {}; F.onEat(g, B.spinepuff, 0);
  assert.equal(p.fx.on[F.poisonName()].level, 2); assert.equal(p.fx.on[F.hungerName()].level, 3);
  F.onEat(g, B.honey_bottle, 0); assert.equal(p.fx.on[F.poisonName()], undefined, 'honey cures poison');
  w.set(0, 1, 0, B.cake_0); p.food = 0; let bites = 0;
  while (w.get(0, 1, 0) !== 0 && bites < 10) { assert.ok(F.eatCake(g, 0, 1, 0)); bites++; }
  assert.equal(bites, 7); assert.equal(p.food, 14);
});

test('breeding: love mode, one baby, 5-minute cooldown, babies grow up in 20 minutes', () => {
  const w = FakeWorld.flat(B.grass, 0), g = mkGame(w);
  const a = g.entities.spawn('woolback', 0, 1, 0), b = g.entities.spawn('woolback', 1, 1, 0);
  assert.equal(A.feed(g, a, B.carrot), null, 'sheep do not take carrots');
  assert.equal(A.feed(g, a, B.wheat), 'love'); assert.equal(A.feed(g, a, B.wheat), null, 'already in love');
  assert.equal(A.feed(g, b, B.wheat), 'love');
  for (let t = 0; t < 5; t++) for (const e of [...g.entities.list]) A.tickAnimal(g, e, g.entities.list, rng(1));
  const babies = g.entities.list.filter(e => e.age < 0);
  assert.equal(babies.length, 1); assert.equal(babies[0].age, -A.BABY_TICKS + 4);
  assert.ok(a.breedCd > A.BREED_COOLDOWN - 6 && b.breedCd > A.BREED_COOLDOWN - 6);
  assert.equal(A.feed(g, a, B.wheat), null, 'cooldown');
  for (let t = 0; t < A.BREED_COOLDOWN; t++) A.tickAnimal(g, a, g.entities.list);
  assert.equal(A.feed(g, a, B.wheat), 'love', 'cooldown over after 6000 ticks (5 min)');
  const c = babies[0]; assert.equal(c.w, 0.45);
  assert.equal(A.feed(g, c, B.wheat), 'grow');
  assert.equal(c.age, -Math.floor((A.BABY_TICKS - 4) * 0.9));
  while (c.age < 0) A.tickAnimal(g, c, []);
  assert.equal(c.w, 0.9, 'grown up');
  assert.equal(A.LOVE_TICKS, 600); assert.equal(A.BABY_TICKS, 20 * 60 * 20);
  // breeding foods per species
  assert.ok(A.isBreedFood('snoutling', B.carrot) && A.isBreedFood('cluckling', B.melon_seeds) && A.isBreedFood('greymaw', B.steak) && A.isBreedFood('duskfox', B.bramble_berries));
});

test('taming: greymaw takes bones at 1/3, then breeds on meat; dunrunner tames by temper', () => {
  const w = FakeWorld.flat(B.grass, 0), g = mkGame(w), R = rng(9);
  let tamed = 0;
  for (let i = 0; i < 3000; i++) { const e = { type: 'greymaw', def: { health: 8 }, health: 8, pos: vec(0, 1, 0) }; if (A.feed(g, e, B.bone, R) === 'tame') tamed++; }
  assert.ok(Math.abs(tamed / 3000 - 1 / 3) < 0.03);
  const wolf = { type: 'greymaw', def: { health: 8 }, health: 8, pos: vec(0, 1, 0) };
  assert.equal(A.feed(g, wolf, B.steak, R), null, 'wild wolves do not breed');
  wolf.tamed = true; assert.equal(A.feed(g, wolf, B.steak, R), 'love');
  wolf.health = 3; wolf.love = 0; wolf.breedCd = 10; assert.equal(A.feed(g, wolf, B.raw_beef, R), 'heal'); assert.equal(wolf.health, 6);
  // classic: feeding only raises a horse's temper; riding tames it (1 in 50 ticks it decides: rand(100) < temper)
  const horse = { type: 'dunrunner', def: { health: 22 }, health: 22, pos: vec(0, 1, 0), h: 1.6 };
  for (let k = 0; k < 40; k++) A.feed(g, horse, B.apple, R);
  assert.ok(!horse.tamed && horse.temper === 100, 'apples: +3 temper each, capped, never tamed by food');
  let k = 0; while (!horse.tamed && k++ < 5000) A.rideTameStep(g, horse, R);
  assert.ok(horse.tamed, 'tamed by riding');
  assert.ok(A.interact(g, Object.assign(wolf, { sit: false })) && wolf.sit === true, 'empty hand sits a tamed pet');
});

test('shearing, regrowth from grazing, dyeing, milking, eggs, leads, name tags', () => {
  const w = FakeWorld.flat(B.grass, 0), g = mkGame(w);
  const s = g.entities.spawn('woolback', 0, 1, 0);
  assert.ok(A.shear(g, s, () => 0.99) === 3 && s.sheared); assert.equal(g.drops[0].id, B.white_wool);
  assert.equal(A.shear(g, s), 0, 'nothing to shear');
  let ticks = 0; while (s.sheared && ticks++ < 100000) A.graze(g, s, rng(ticks));
  assert.ok(!s.sheared && ticks > 50, 'regrows after eating grass'); assert.equal(w.get(0, 0, 0), B.dirt);
  A.dye(s, 'red'); A.shear(g, s, () => 0); assert.equal(g.drops.at(-1).id, B.red_wool);
  // milking
  const cow = g.entities.spawn('lowhorn', 3, 1, 0); g.player.inv[0] = { id: B.bucket, n: 2 };
  assert.ok(A.useOnAnimal(g, cow, g.player.held())); assert.deepEqual(g.player.gave.at(-1), [B.milk_bucket, 1]); assert.equal(g.player.inv[0].n, 1);
  // eggs every 5-10 minutes
  const R = rng(4); for (let i = 0; i < 500; i++) { const d = A.nextEggDelay(R); assert.ok(d >= 6000 && d <= 12000); }
  const hen = g.entities.spawn('cluckling', 5, 1, 0); hen.eggT = 1; A.tickAnimal(g, hen, []); assert.equal(g.drops.at(-1).id, B.egg);
  let h = 0; for (let i = 0; i < 16000; i++) h += A.hatchCount(R) > 0 ? 1 : 0; assert.ok(Math.abs(h / 16000 - 1 / 8) < 0.01);
  // leads: follow, break past 10 blocks and drop the lead
  g.player.inv[0] = { id: B.lead, n: 1 };
  assert.ok(A.useOnAnimal(g, cow, g.player.held())); assert.equal(cow.leash.holder, 'player');
  g.player.pos = vec(9, 1, 0); A.tickLeash(g, cow); assert.ok(cow.vel.x > 0, 'pulled toward the player');
  g.player.pos = vec(30, 1, 0); A.tickLeash(g, cow); assert.equal(cow.leash, null); assert.equal(g.drops.at(-1).id, B.lead);
  // name tags need a name (from the anvil)
  g.player.inv[0] = { id: B.name_tag, n: 1 }; assert.equal(A.useOnAnimal(g, cow, g.player.held()), false);
  g.player.inv[0] = { id: B.name_tag, n: 1, name: 'Bess' }; assert.ok(A.useOnAnimal(g, cow, g.player.held())); assert.equal(cow.tag, 'Bess');
  // persistence round trip of tamed/named animals
  const snap = A.snapshot(g.entities.list); assert.ok(snap.some(o => o.type === 'lowhorn' && o.tag === 'Bess'));
  const g2 = mkGame(w); const back = A.restore(g2, snap.find(o => o.tag === 'Bess')); assert.equal(back.tag, 'Bess');
});

test('fishing: loot over 10k rolls is 85/10/5 and luck shifts it; bite timing 5-30 s', () => {
  const N = 10000;
  for (const [luck, want] of [[0, { fish: 85, junk: 10, treasure: 5 }], [3, { fish: 84.5, junk: 4.15, treasure: 11.3 }]]) {
    const R = rng(100 + luck), c = { fish: 0, junk: 0, treasure: 0 };
    for (let i = 0; i < N; i++) { const r = Fi.rollCatch(R, luck); assert.ok(r.id !== undefined, 'loot resolves to a real item'); c[r.cat]++; }
    for (const k of Object.keys(c)) assert.ok(Math.abs(c[k] / N * 100 - want[k]) < 1.2, `${k} luck ${luck}: ${c[k] / N * 100}`);
  }
  const odds = Fi.categoryOdds(1); assert.ok(Math.abs(odds.junk - 8.05) < 0.1 && Math.abs(odds.treasure - 7.1) < 0.01);
  const R = rng(2); let lo = 1e9, hi = 0;
  for (let i = 0; i < 5000; i++) { const d = Fi.biteDelay(R); lo = Math.min(lo, d); hi = Math.max(hi, d); }
  assert.ok(lo >= 100 && hi <= 600 && lo < 110 && hi > 590);
  assert.ok(Fi.biteDelay(() => 0, 3) < Fi.biteDelay(() => 0, 0), 'lure shortens the wait');
  // a bobber cast over water floats, then bites within the delay, then the bite window closes
  const w = new FakeWorld({ fill: (x, y) => (y < -3 ? B.sand : y <= 0 ? B.water : 0) });
  const b = new Fi.Bobber(0, 3, 0, 0.2, 0.1, 0, { rng: () => 0.5 });
  let t = 0; while (b.state === 'fly' && t++ < 100) b.step(w);
  assert.equal(b.state, 'float'); const wait = b.wait; assert.equal(wait, 350);
  for (let i = 0; i < wait; i++) b.step(w);
  assert.equal(b.state, 'bite');
  for (let i = 0; i < 40; i++) b.step(w);
  assert.equal(b.state, 'float');
  const land = new Fi.Bobber(0, 3, 0, 0, 0, 0); const dry = FakeWorld.flat(B.grass, 0);
  for (let i = 0; i < 60; i++) land.step(dry); assert.equal(land.state, 'ground');
});

test('planting from items and the eating-safe block use', () => {
  const w = farm({ wet: true }), g = mkGame(w);
  g.player.inv[0] = { id: B.carrot, n: 3 };
  const hit = { x: 0, y: 0, z: 0, n: [0, 1, 0], id: w.get(0, 0, 0), def: BLOCKS[w.get(0, 0, 0)] };
  assert.ok(F.useOnBlock(g, hit, g.player.held())); assert.equal(w.get(0, 1, 0), B.carrots_0); assert.equal(g.player.inv[0].n, 2);
  assert.equal(F.useOnBlock(g, hit, g.player.held()), false, 'occupied');
  const grass = FakeWorld.flat(B.grass, 0), gg = mkGame(grass);
  gg.player.inv[0] = { id: B.carrot, n: 1 };
  assert.equal(F.useOnBlock(gg, { x: 0, y: 0, z: 0, n: [0, 1, 0], id: B.grass }, gg.player.held()), false, 'carrots need farmland');
  gg.player.inv[0] = { id: B.fir_sapling, n: 1 };
  assert.ok(F.useOnBlock(gg, { x: 0, y: 0, z: 0, n: [0, 1, 0], id: B.grass }, gg.player.held()));
  assert.equal(grass.get(0, 1, 0), B.rooted_seedling); assert.equal(F.saplingFamily(gg, 0, 1, 0), 'fir');
  // every flora leaves block maps to a sapling for drops
  F.buildSaplings();
  for (const d of BLOCKS) if (d?.leaves && d.family && d.family !== 'oak') { assert.ok(F.SAPLING_OF_LEAVES[d.id] !== undefined, d.name); assert.equal(F.leafSapling(d.id), B[d.family + '_sapling'] ?? F.SAPLING_OF_LEAVES[d.id]); }
});
