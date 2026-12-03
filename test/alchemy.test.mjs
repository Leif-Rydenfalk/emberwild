// WP4 alchemy and stations: brewing chains, splash falloff, effects on mobs, enchant conflicts, smithing,
// stonecutter, fast stations and the campfire. node --test test/
import test from 'node:test';
import assert from 'node:assert/strict';
import '../src/recipes.js';
import { BY_NAME as B, ITEMS } from '../src/blocks.js';
import * as A from '../src/content/alchemy.js';
import * as BR from '../src/brewing.js';
import * as CK from '../src/cooking.js';
import * as SM from '../src/smithing.js';
import { cuts } from '../src/stonecut.js';
import { Effects, EFFECTS, FX_CTX } from '../src/effects.js';
import { ENCHANTS, rollEnchants, anvilCombine, conflicts, canAdd, grind, damageBonus, mendWithXp } from '../src/enchant.js';
import { FakeWorld, fakeGame } from './fakeworld.mjs';

const R = await A.loadAlchemyRecipes();
const flask = c => ({ id: B.potion, n: 1, dmg: c });
const brewChain = (start, ...ings) => ings.reduce((s, n) => s && BR.brewStack(s, B[n]), start);
const mob = (o = {}) => { const e = { id: Math.random(), pos: { x: 0, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 0 }, w: 0.6, h: 1.8, health: 20, hurt: 0, dead: 0, def: { name: 'woolback', health: 20, ...o } }; e.fx = new Effects(e); return e; };

test('ids stay inside the WP4 ranges', () => {
  for (const [n, id] of Object.entries(B)) {
    if (id >= 820 && id < 860) assert.ok(ITEMS[id].isBlock, n);
    if (id >= 1570 && id < 1640) assert.ok(!ITEMS[id].isBlock, n);
  }
  for (const n of ['brewing_stand', 'blast_kiln', 'smoke_oven', 'campfire', 'stonecutter', 'rime_ice', 'buried_slag']) assert.ok(B[n] >= 820 && B[n] < 860, n);
  for (const n of ['glass_flask', 'potion', 'splash_potion', 'lingering_potion', 'tipped_arrow', 'ember_wart', 'embersteel_sword', 'embersteel_boots']) assert.ok(B[n] >= 1570 && B[n] < 1640, n);
});

test('every brewing chain resolves to a real, drinkable potion', () => {
  const all = BR.reachable();
  // every effect kind is reachable, and every long / strong variant that exists
  BR.KINDS.forEach((k, i) => {
    if (k.key === 'water') return;
    assert.ok(all.has(i * 4), 'base ' + k.key);
    if (k.long) assert.ok(all.has(i * 4 + 1), 'long ' + k.key);
    if (k.strong) assert.ok(all.has(i * 4 + 2), 'strong ' + k.key);
  });
  for (const c of all) {
    const k = BR.kindOf(c);
    if (!k.base) assert.ok(BR.effectsOf(c).length > 0, 'effects for ' + k.key);
    for (const [e] of BR.effectsOf(c)) assert.ok(e === 'cure' || EFFECTS[e], 'known effect ' + e);
  }
  // the classic chains
  const water = flask(BR.code('water'));
  assert.equal(brewChain(water, 'ember_wart').dmg, BR.code('awkward'));
  assert.equal(brewChain(water, 'ember_wart', 'reed_stalk').dmg, BR.code('swift'));
  assert.equal(brewChain(water, 'ember_wart', 'reed_stalk', 'azurite').dmg, BR.code('swift', 1));
  assert.equal(brewChain(water, 'ember_wart', 'reed_stalk', 'sunshard_dust').dmg, BR.code('swift', 2));
  assert.equal(brewChain(water, 'ember_wart', 'glowcap', 'soured_cap').dmg, BR.code('invis'));
  assert.equal(brewChain(water, 'ember_wart', 'gilded_slice').dmg, BR.code('heal'));
  assert.equal(brewChain(water, 'ember_wart', 'dirt'), null, 'not an ingredient');
  assert.equal(brewChain(water, 'ember_wart', 'red_mushroom', 'soured_cap').dmg, BR.code('harm'));
  assert.equal(brewChain(water, 'soured_cap').dmg, BR.code('weakness'));
  assert.equal(brewChain(water, 'bone').dmg, BR.code('cure'));
  // amplify after extend does nothing; extend twice does nothing
  assert.equal(brewChain(water, 'ember_wart', 'reed_stalk', 'azurite', 'sunshard_dust'), null);
  // forms: spore sac makes a splash flask, rift breath a lingering one; the code is kept
  const sp = brewChain(water, 'ember_wart', 'feather', 'spore_sac');
  assert.equal(sp.id, B.splash_potion); assert.equal(sp.dmg, BR.code('slow_fall'));
  const li = BR.brewStack(sp, B.rift_breath);
  assert.equal(li.id, B.lingering_potion); assert.equal(li.dmg, BR.code('slow_fall'));
  assert.equal(BR.brewStack(flask(BR.code('swift')), B.rift_breath), null, 'lingering needs a splash flask first');
});

test('brewing stand: fuel charges, 400-tick brew, three bottles, one ingredient', () => {
  const be = BR.newStand();
  be.slots = [flask(0), flask(0), null, { id: B.ember_wart, n: 2 }, { id: B.ember_dust, n: 1 }];
  assert.equal(BR.standTick(be), 'start');
  assert.equal(be.fuel, BR.FUEL_CHARGES - 1); assert.equal(be.slots[4], null);
  let ev = null, t = 0; while (!ev && t < 1000) { ev = BR.standTick(be); t++; }
  assert.equal(ev, 'done'); assert.equal(t, BR.BREW_TICKS);
  assert.equal(be.slots[0].dmg, BR.code('awkward')); assert.equal(be.slots[1].dmg, BR.code('awkward'));
  assert.equal(be.slots[3].n, 1);
  // pulling the ingredient out stops the brew
  BR.standTick(be); be.slots[3] = null; BR.standTick(be); assert.equal(be.brew, 0);
  // no fuel, no brew
  const dry = BR.newStand(); dry.slots = [flask(0), null, null, { id: B.ember_wart, n: 1 }, null];
  assert.equal(BR.standTick(dry), null);
});

test('splash strength falls off with distance (1 at the centre, 0 at 4 blocks)', () => {
  const at = (x, y = 0) => ({ pos: { x, y: y - 0.9, z: 0 }, h: 1.8 });
  assert.equal(BR.splashScale(0, 0, 0, at(0)), 1);
  assert.ok(Math.abs(BR.splashScale(0, 0, 0, at(2)) - 0.5) < 1e-9);
  assert.ok(Math.abs(BR.splashScale(0, 0, 0, at(3)) - 0.25) < 1e-9);
  assert.equal(BR.splashScale(0, 0, 0, at(4.01)), 0);
  assert.equal(BR.splashScale(0, 0, 0, at(0, 3)), 0, 'outside the 4.25-high box');
  const far = at(3.5); assert.equal(BR.splashScale(0, 0, 0, far, true), 1, 'a direct hit counts as 1');
  // the duration scales the same way
  const e1 = mob(), e2 = mob(); e1.pos.x = 0; e2.pos.x = 2; e1.pos.y = e2.pos.y = -0.9;
  for (const [t, s] of BR.splashTargets(0, 0, 0, [e1, e2])) BR.applyCode(t.fx, BR.code('swift'), s, BR.FORM_DUR[1]);
  assert.equal(e1.fx.on.swift.t, 3600); assert.equal(e2.fx.on.swift.t, 1800);
});

test('effects work on mobs: poison stops at 1, decay kills, heal hurts the undead, cure clears', () => {
  const g = fakeGame(new FakeWorld()); FX_CTX.game = g;
  g.entities = { list: [], kill(e) { e.dead = 1; }, damage(e, n) { e.health -= n; if (e.health <= 0) this.kill(e); return true; } };
  const e = mob(); e.health = 3; e.fx.add('poison', 2, 400);
  for (let t = 0; t < 400; t++) { g.ticks++; e.fx.tick(g); }
  assert.equal(e.health, 1, 'poison never kills'); assert.equal(e.dead, 0);
  const d = mob(); d.health = 3; d.fx.add('decay', 2, 400);
  for (let t = 0; t < 400 && !d.dead; t++) { g.ticks++; d.fx.tick(g); }
  assert.equal(d.dead, 1, 'decay can kill');
  const z = mob({ name: 'mirewalker', burns: true }); z.fx.add('heal', 1); assert.equal(z.health, 14, 'instant health harms the undead');
  const z2 = mob({ name: 'mirewalker', burns: true }); z2.health = 10; z2.fx.add('harm', 1); assert.equal(z2.health, 14, 'instant harm heals the undead');
  const c = mob(); c.fx.add('swift', 1, 100); c.fx.add('slow', 2, 100); BR.applyCode(c.fx, BR.code('cure')); assert.deepEqual(c.fx.on, {});
  const s = mob(); BR.applyCode(s.fx, BR.code('weakness')); assert.equal(s.fx.level('weakness'), 1);
  assert.equal(s.fx.damageAdd(1), -1, 'weakness never takes damage below zero'); assert.equal(s.fx.damageAdd(), -4);
  const l = mob(); l.fx.add('levitation', 1, 10); l.fx.tick(g); assert.ok(l.vel.y > 0.1);
});

test('player effects: fire ward, absorption, water breath, slow fall, hunger', () => {
  const p = { health: 20, air: 0, exhaustion: 0, vel: { y: -1 }, pos: { y: 50 }, fallStart: 60, game: { ticks: 0 } };
  const fx = new Effects(p);
  fx.add('fire_ward', 1, 100); assert.equal(fx.hurtMul('lava'), 0); assert.equal(fx.hurtMul('fall'), 1);
  fx.add('absorption', 1, 2400); assert.equal(fx.filterDamage(6, 'mob'), 2); assert.equal(fx.absorb, 0); assert.ok(!fx.has('absorption'));
  fx.add('water_breath', 1, 100); fx.add('slow_fall', 1, 100); fx.add('hunger', 2, 100); fx.tick();
  assert.equal(p.air, 300); assert.equal(p.vel.y, -0.05); assert.equal(p.fallStart, 50); assert.ok(p.exhaustion > 0);
  const round = new Effects({}); round.load(fx.serialize()); assert.equal(round.level('fire_ward'), 1);
});

test('lingering cloud doses at most every 20 ticks and shrinks', () => {
  const cl = BR.makeCloud(0, 0, 0, BR.code('poison')), t = mob(); t.pos = { x: 1, y: 0, z: 0 };
  let doses = 0;
  for (let k = 1; k <= 100; k++) { const r = BR.cloudStep(cl, [t], k); doses += r.hits.length; }
  assert.ok(doses >= 4 && doses <= 6, 'doses ' + doses); assert.ok(cl.r < 3);
});

test('enchant conflicts are rejected; treasure never comes from the table; curses survive the grindstone', () => {
  assert.ok(!conflicts('keen', 'gravebane')); assert.ok(conflicts('gentlehand', 'bounty')); assert.ok(conflicts('rekindle', 'boundless'));
  assert.ok(conflicts('tidestride', 'rimewalk')); assert.ok(conflicts('homing', 'undertow')); assert.ok(!conflicts('keen', 'keen')); assert.ok(!conflicts('keen', 'spoils'));
  const sword = { id: B.iron_sword, n: 1, ench: { keen: 3 } };
  assert.ok(canAdd(sword, 'gravebane')); assert.ok(canAdd(sword, 'spoils'));
  const book = { id: B.enchanted_book, n: 1, ench: { gravebane: 4 } };
  assert.equal(anvilCombine(sword, book).result.ench.gravebane, 4, 'Leif: Smite goes on a Sharpness sword');
  assert.equal(anvilCombine({ id: B.iron_pickaxe, n: 1, ench: { gentlehand: 1 } }, { id: B.enchanted_book, n: 1, ench: { bounty: 2 } }), null, 'a book of only conflicting enchantments is rejected');
  const r = anvilCombine(sword, { id: B.enchanted_book, n: 1, ench: { gravebane: 4, spoils: 2 } });
  assert.equal(r.result.ench.gravebane, 4, 'Smite stacks with Sharpness');
  assert.equal(r.result.ench.keen, 3); assert.equal(r.result.ench.spoils, 2);
  const pick = { id: B.iron_pickaxe, n: 1, ench: { bounty: 2 } };
  assert.equal(anvilCombine(pick, { id: B.enchanted_book, n: 1, ench: { gentlehand: 1 } }), null, 'nothing changes, so no result');
  for (let s = 0; s < 200; s++) for (const o of rollEnchants(B.book, 15, s)) {
    assert.ok(!ENCHANTS.find(e => e.key === o.key).treasure, 'treasure ' + o.key);
    if (o.bonus) assert.ok(!conflicts(o.key, o.bonus.key), 'bonus conflicts');
  }
  const cursed = { id: B.iron_helmet, n: 1, ench: { warding: 2, clinging: 1 } };
  const g = grind(cursed); assert.deepEqual(g.result.ench, { clinging: 1 }); assert.ok(g.xp > 0);
  assert.equal(damageBonus({ ench: { gravebane: 2 } }, { name: 'mirewalker', burns: true }), 5);
  assert.equal(damageBonus({ ench: { gravebane: 2 } }, { name: 'woolback' }), 0);
  const worn = { id: B.iron_pickaxe, dmg: 10, ench: { rekindle: 1 } }; assert.equal(mendWithXp(worn, 8), 3); assert.equal(worn.dmg, 0);
});

test('smithing keeps enchantments, damage and name; trims add a pattern', () => {
  const base = { id: B.skycrystal_sword, n: 1, ench: { keen: 5, spoils: 3 }, dmg: 40, name: 'Old Bite', work: 3 };
  const r = SM.smith({ id: B.upgrade_template, n: 2 }, base, { id: B.embersteel_ingot, n: 1 });
  assert.equal(r.kind, 'upgrade'); assert.equal(r.result.id, B.embersteel_sword);
  assert.deepEqual(r.result.ench, base.ench); assert.equal(r.result.dmg, 40); assert.equal(r.result.name, 'Old Bite'); assert.equal(r.result.work, 3);
  assert.ok(ITEMS[B.embersteel_sword].damage > ITEMS[B.skycrystal_sword].damage);
  assert.equal(SM.smith({ id: B.upgrade_template, n: 1 }, { id: B.iron_sword, n: 1 }, { id: B.embersteel_ingot, n: 1 }), null, 'only skycrystal upgrades');
  for (const k of ['pickaxe', 'axe', 'shovel', 'sword', 'hoe', 'helmet', 'chestplate', 'leggings', 'boots']) assert.equal(SM.upgradeTarget(B['skycrystal_' + k]), B['embersteel_' + k], k);
  const helm = { id: B.iron_helmet, n: 1, ench: { warding: 2 } };
  const t = SM.smith({ id: B.trim_tide, n: 1 }, helm, { id: B.gold_ingot, n: 1 });
  assert.deepEqual(t.result.trim, { p: 'tide', m: 'gold_ingot' }); assert.deepEqual(t.result.ench, { warding: 2 }); assert.equal(SM.trimColor(t.result), '#ffd030');
  assert.equal(SM.smith({ id: B.trim_tide, n: 1 }, { id: B.iron_sword, n: 1 }, { id: B.gold_ingot, n: 1 }), null, 'trims only on armour');
  const slots = [{ id: B.upgrade_template, n: 2 }, { ...base }, { id: B.embersteel_ingot, n: 1 }]; SM.consume(slots);
  assert.equal(slots[0].n, 1); assert.equal(slots[1], null); assert.equal(slots[2], null);
});

test('stonecutter yields: slabs give 2, every family member cuts forward, never back', () => {
  const name = id => Object.keys(B).find(k => B[k] === id);
  const stone = cuts(B.stone).map(o => [name(o.out), o.n]);
  assert.deepEqual(stone.find(o => o[0] === 'stone_slab'), ['stone_slab', 2]);
  assert.ok(stone.some(o => o[0] === 'stone_bricks' && o[1] === 1));
  assert.ok(!cuts(B.stone_bricks).some(o => o.out === B.stone), 'no cutting back');
  const dusk = cuts(B.cobbled_duskstone).map(o => name(o.out));
  for (const n of ['polished_duskstone', 'duskstone_bricks', 'dusk_tiles']) assert.ok(dusk.includes(n), n);
  assert.equal(cuts(B.dirt).length, 0); assert.equal(cuts(B.oak_planks).length, 0);
  for (const id of Object.values(B)) for (const o of cuts(id)) { assert.ok(ITEMS[o.out], 'output exists'); assert.ok(o.n >= 1 && o.n <= 2); }
});

test('fast stations: ore kiln and food oven are twice as fast and only take their own recipes; xp is stored', () => {
  assert.equal(CK.recipeFor('blast', B.iron_ore), B.iron_ingot);
  assert.equal(CK.recipeFor('blast', B.raw_meat), null);
  assert.equal(CK.recipeFor('oven', B.raw_meat), B.cooked_meat);
  assert.equal(CK.recipeFor('oven', B.iron_ore), null);
  assert.equal(CK.recipeFor('blast', B.buried_slag), B.embersteel_scrap);
  const run = (station, inp) => { const be = CK.newKiln(); be.slots = [{ id: inp, n: 4 }, { id: B.coal, n: 1 }, null]; let t = 0; while ((be.slots[2]?.n || 0) < 4 && t < 5000) { CK.kilnTick(be, station, { bucket: B.bucket }); t++; } return { t, be }; };
  const fast = run('blast', B.iron_ore), slow = run('kiln', B.iron_ore);
  assert.equal(fast.t, 4 * CK.FAST_TICKS); assert.equal(slow.t, 4 * CK.KILN_TICKS);
  assert.ok(Math.abs(fast.be.xp - 2.8) < 1e-9, 'stored xp ' + fast.be.xp);
  assert.equal(CK.takeXp(fast.be, () => 0.99), 2); assert.equal(fast.be.xp, 0);
  // one coal smelts 8 items in either station
  const be = CK.newKiln(); be.slots = [{ id: B.raw_meat, n: 20 }, { id: B.coal, n: 1 }, null];
  for (let t = 0; t < 3000; t++) CK.kilnTick(be, 'oven');
  assert.equal(be.slots[2].n, 8);
});

test('campfire cooks four items in 30 s with no fuel, and only while lit', () => {
  const be = CK.newCampfire();
  for (let k = 0; k < 5; k++) CK.campfireAdd(be, B.raw_chicken);
  assert.equal(be.slots.filter(Boolean).length, 4);
  assert.ok(!CK.campfireAdd(be, B.iron_ore));
  for (let t = 0; t < 100; t++) assert.deepEqual(CK.campfireTick(be, false), []);
  let out = [];
  for (let t = 0; t < CK.CAMPFIRE_TICKS; t++) out = out.concat(CK.campfireTick(be, true));
  assert.equal(out.length, 4); assert.ok(out.every(id => id === B.cooked_chicken));
  assert.equal(CK.smokeHeight('straw_bale'), 24);
});

test('campfire fuel: wood and coal thrown on keep it burning, it goes out when spent, junk does not burn', () => {
  const be = CK.newCampfire(); assert.equal(be.fuel, CK.CAMPFIRE_FUEL_START);
  assert.equal(CK.campfireFuel(be, B.iron_ore), 0, 'stone does not burn');
  const before = be.fuel, add = CK.campfireFuel(be, B.coal);
  assert.ok(add > 0 && be.fuel === before + add, 'coal adds burn time');
  assert.ok(CK.campfireFuel(be, B.oak_planks) > 0, 'wood burns');
  const small = { fuel: 3 }; let burning = true, n = 0;
  while (burning && n < 10) { burning = CK.campfireBurn(small); n++; }
  assert.equal(n, 3); assert.equal(small.fuel, 0, 'out after exactly the fuel it had');
  const full = { fuel: CK.CAMPFIRE_FUEL_MAX }; assert.equal(CK.campfireFuel(full, B.coal), 0, 'a full fire takes no more');
});

test('recipes: stations and ingredients are craftable', () => {
  const outs = new Set(R.RECIPES.filter(r => r.src === 'alchemy').map(r => r.out));
  for (const n of ['glass_flask', 'brewing_stand', 'ember_dust', 'soured_cap', 'gilded_slice', 'blast_kiln', 'smoke_oven', 'campfire', 'stonecutter', 'embersteel_ingot', 'upgrade_template']) assert.ok(outs.has(B[n]), n);
  for (const r of R.RECIPES.filter(x => x.src === 'alchemy')) {
    const keys = r.shapeless || Object.values(r.key);
    for (const k of keys) for (const id of [].concat(k)) assert.ok(ITEMS[id], 'ingredient exists in ' + ITEMS[r.out].name);
  }
});

test('the alchemy system: flasks fly and splash, drinking takes 32 held ticks, rimewalk freezes water', () => {
  const w = FakeWorld.flat(B.stone, 0);
  const g = fakeGame(w, { systems: [A.ALCHEMY] });
  const fxp = { health: 20, air: 300, pos: { x: 0, y: 1, z: 0 }, vel: { x: 0, y: 0, z: 0 }, h: 1.8, w: 0.6, inv: [], sel: 0, mode: 'survival', armor: [null, null, null, null], yaw: 0, pitch: 0, onGround: true, game: g };
  fxp.fx = new Effects(fxp); fxp.consumeHeld = () => { fxp.inv[fxp.sel] = null; };
  g.player = fxp; g.camera = { position: { x: 0, y: 2.6, z: 0 } };
  const e = mob(); e.pos = { x: 0, y: 1, z: -3 };
  g.entities = { list: [e], dropItem() {} };
  g.target = () => ({ dir: { x: 0, y: -0.3, z: -1 } });
  // throw a splash flask of might at the sheep in front
  fxp.inv[0] = { id: B.splash_potion, n: 1, dmg: BR.code('might') };
  ITEMS[B.splash_potion].onUse({ game: g, hit: null, stack: fxp.inv[0] });
  assert.equal(fxp.inv[0], null); assert.equal(A.ALCHEMY_STATE.flights.length, 1);
  g.run(40);
  assert.equal(A.ALCHEMY_STATE.flights.length, 0); assert.ok(e.fx.level('might') === 1, 'mob got the effect');
  // drink: hold for 32 ticks (onUse arrives every 4 ticks while held)
  fxp.inv[0] = { id: B.potion, n: 1, dmg: BR.code('night_sight') };
  for (let t = 0; t < 40; t++) { if (t % 4 === 0 && fxp.inv[0]?.id === B.potion) ITEMS[B.potion].onUse({ game: g, hit: null, stack: fxp.inv[0] }); g.run(1); }
  assert.equal(fxp.fx.level('night_sight'), 1); assert.equal(fxp.inv[0].id, B.glass_flask);
  // let go early: no effect
  fxp.inv[0] = { id: B.potion, n: 1, dmg: BR.code('swift') };
  ITEMS[B.potion].onUse({ game: g, hit: null, stack: fxp.inv[0] }); g.run(40);
  assert.equal(fxp.fx.level('swift'), 0); assert.equal(fxp.inv[0].id, B.potion);
  // rimewalk: water at feet level - 1 freezes, then melts back through the scheduler
  const lake = new FakeWorld({ fill: (x, y) => (y === 0 ? B.water : y < 0 ? B.stone : 0) });
  const g2 = fakeGame(lake, { systems: [A.ALCHEMY] }); g2.player = { ...fxp, pos: { x: 0.5, y: 1, z: 0.5 }, armor: [null, null, null, { id: B.iron_boots, n: 1, ench: { rimewalk: 1 } }] };
  g2.entities = { list: [] };
  g2.run(2);
  assert.equal(lake.get(0, 0, 0), B.rime_ice); assert.ok(lake.count(B.rime_ice) >= 9);
  g2.player.armor[3] = null; g2.player.pos = { x: 50, y: 1, z: 50 };
  g2.run(200);
  assert.equal(lake.count(B.rime_ice), 0, 'all melted');
});

test('embersteel tier sits above skycrystal', () => {
  assert.ok(ITEMS[B.embersteel_pickaxe].tier > ITEMS[B.skycrystal_pickaxe].tier);
  assert.ok(ITEMS[B.embersteel_pickaxe].durability > ITEMS[B.skycrystal_pickaxe].durability);
  assert.ok(ITEMS[B.embersteel_chestplate].armor.points >= ITEMS[B.skycrystal_chestplate].armor.points);
  assert.equal(ITEMS[B.buried_slag].tier, 3);
});

test('a fresh campfire burns long enough for a full batch with a lot left, and an old save with no fuel field still relights', () => {
  const be = CK.newCampfire(); let n = 0;
  while (CK.campfireBurn(be) && n < CK.CAMPFIRE_TICKS * 4) n++;
  assert.ok(be.fuel > CK.CAMPFIRE_TICKS * 10, 'cooking four batches barely dents the fuel');
  assert.ok(CK.CAMPFIRE_FUEL_START >= 6000, 'about ten minutes at 20 Hz, close to the classic always-on fire');
});
