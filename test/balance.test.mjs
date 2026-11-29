// Balance: the classic game's numbers (Java, Normal) on our names, read from src/balance.js by the registry,
// combat, mining, armour, food, mobs and fuel. node --test test/balance.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { RECIPES, FUEL } from '../src/recipes.js';
import { BY_NAME as B, ITEMS, BLOCKS } from '../src/blocks.js';
import { MOBS } from '../src/entities.js';
import '../src/mobs/hostile.js';
import '../src/mobs/realm.js';
import '../src/mobs/raiders.js';
import { computeProfile } from '../src/kitchen/profile.js';
import * as BAL from '../src/balance.js';

const blk = n => BLOCKS[B[n]], itm = n => ITEMS[B[n]];
// the same call main.js breakInfo makes, on the ground, dry, no effects
function mine(blockName, toolName, o = {}) {
  const def = blk(blockName), t = toolName ? itm(toolName) : undefined;
  const harvest = BAL.canHarvest(def, t);
  const ticks = BAL.breakTicks({ hardness: def.hardness, speed: BAL.toolSpeedFor(def, t), harvest, ...o });
  return { ticks, seconds: ticks / 20, harvest };
}
const near = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps, `${a} != ${b}`);

test('mining: classic break times and harvest tiers', () => {
  assert.deepEqual(mine('stone', 'stone_pickaxe'), { ticks: 12, seconds: 0.6, harvest: true });
  assert.deepEqual(mine('iron_ore', 'iron_pickaxe'), { ticks: 15, seconds: 0.75, harvest: true });
  const hand = mine('stone');
  assert.equal(hand.harvest, false, 'hand on stone drops nothing'); assert.equal(hand.ticks, 150);   // 7.5 s
  assert.equal(mine('iron_ore', 'wooden_pickaxe').harvest, false);
  assert.equal(mine('iron_ore', 'stone_pickaxe').harvest, true);
  assert.equal(mine('gold_ore', 'stone_pickaxe').harvest, false);
  assert.equal(mine('skycrystal_ore', 'iron_pickaxe').harvest, true);
  assert.equal(mine('obsidian', 'iron_pickaxe').harvest, false);
  assert.deepEqual(mine('obsidian', 'skycrystal_pickaxe'), { ticks: 188, seconds: 9.4, harvest: true });
  assert.equal(mine('heartstone_ore', 'iron_pickaxe').harvest, false, 'ancient-debris analogue needs skycrystal');
  assert.equal(mine('dirt').ticks, 15);                      // 0.75 s by hand
  assert.equal(mine('oak_log').ticks, 60);                   // 3 s by hand, drops anyway
  assert.equal(mine('oak_log').harvest, true);
  assert.equal(mine('oak_log', 'stone_axe').ticks, 15);
  assert.equal(mine('silk_web').harvest, false, 'webs need a sword or shears');
  assert.equal(mine('silk_web', 'iron_sword').harvest, true);
  // penalties stack: underwater x5 and floating x5
  assert.equal(mine('stone', 'stone_pickaxe', { headInWater: true }).ticks, 57);         // ceil(56.25)
  assert.equal(mine('stone', 'stone_pickaxe', { headInWater: true, airborne: true }).ticks, 282);   // ceil(281.25)
  assert.equal(mine('stone', 'stone_pickaxe', { headInWater: true, aqua: true }).ticks, 12);
  // efficiency V on an iron pick: 6 + 26 = 32 -> stone breaks almost at once; haste II x1.4
  assert.equal(mine('stone', 'iron_pickaxe', { efficiency: 5 }).ticks, 2);
  assert.equal(mine('stone', 'iron_pickaxe', { haste: 2 }).ticks, Math.ceil(1 / (6 * 1.4 / 1.5 / 30)));
});

test('hardness: classic values and analogues for our blocks', () => {
  const H = { stone: 1.5, cobblestone: 2, dirt: 0.5, grass: 0.6, sand: 0.5, gravel: 0.6, oak_log: 2, oak_planks: 2, oak_leaves: 0.2,
    obsidian: 50, iron_block: 5, gold_block: 3, skycrystal_block: 5, coal_ore: 3, iron_ore: 3, duskstone: 3, dusk_iron_ore: 4.5,
    cobbled_duskstone: 3.5, heartstone_ore: 30, moss_block: 0.1, fired_clay: 1.25 };
  for (const [n, h] of Object.entries(H)) assert.equal(blk(n).hardness, h, n);
  assert.equal(blk('gold_ore').tier, 2); assert.equal(blk('iron_ore').tier, 1); assert.equal(blk('obsidian').tier, 3);
  for (const d of BLOCKS) if (d) assert.ok(Number.isFinite(d.hardness), d.name);
});

test('tools: classic damage, attack speed and durability per tier', () => {
  const T = { wooden_sword: [4, 1.6, 59], stone_sword: [5, 1.6, 131], iron_sword: [6, 1.6, 250], skycrystal_sword: [7, 1.6, 1561], embersteel_sword: [8, 1.6, 2031],
    wooden_axe: [7, 0.8, 59], stone_axe: [9, 0.8, 131], iron_axe: [9, 0.9, 250], skycrystal_axe: [9, 1, 1561], embersteel_axe: [10, 1, 2031],
    wooden_pickaxe: [2, 1.2, 59], stone_pickaxe: [3, 1.2, 131], iron_pickaxe: [4, 1.2, 250], skycrystal_pickaxe: [5, 1.2, 1561], embersteel_pickaxe: [6, 1.2, 2031],
    stone_shovel: [3.5, 1, 131], skycrystal_shovel: [5.5, 1, 1561], stone_hoe: [1, 2, 131], iron_hoe: [1, 3, 250], skycrystal_hoe: [1, 4, 1561] };
  for (const [n, [dmg, spd, dur]] of Object.entries(T)) {
    const d = itm(n); assert.ok(d, n);
    assert.deepEqual([d.damage, d.attackSpeed, d.durability], [dmg, spd, dur], n);
  }
  assert.equal(itm('stone_pickaxe').speed, 4); assert.equal(itm('iron_pickaxe').speed, 6); assert.equal(itm('skycrystal_pickaxe').speed, 8);
  for (const [n, dur] of Object.entries({ bow: 384, shears: 238, flint_striker: 64, fishing_rod: 64, shield: 336, crossbow: 465 })) assert.equal(itm(n).durability, dur, n);
});

test('combat: cooldown, charge-scaled damage, crits and sweeps', () => {
  near(BAL.cooldownTicks(1.6), 12.5); near(BAL.cooldownTicks(BAL.HAND.attackSpeed), 5);
  assert.equal(BAL.attackCharge(100, 1.6), 1);
  near(BAL.chargedDamage(6, 1), 6);                           // iron sword, fully charged
  near(BAL.chargedDamage(6, 0.5), 6 * 0.4);
  near(BAL.chargedDamage(6, 0), 1.2);
  // click-spamming a stone pickaxe: one tick between swings is barely a fifth of the hit
  const spam = BAL.chargedDamage(itm('stone_pickaxe').damage, BAL.attackCharge(1, itm('stone_pickaxe').attackSpeed));
  assert.ok(spam < 0.65, 'spam ' + spam);
  // sustained damage: charged sword beats a charged pickaxe
  const dps = n => itm(n).damage * itm(n).attackSpeed;
  assert.ok(dps('stone_sword') > dps('stone_pickaxe'));
  const air = { onGround: false, falling: true, inWater: false, climbing: false, sprinting: false };
  assert.equal(BAL.canCrit({ charge: 1, ...air }), true);
  assert.equal(BAL.canCrit({ charge: 0.8, ...air }), false, 'no crit on an uncharged swing');
  assert.equal(BAL.canCrit({ charge: 1, ...air, sprinting: true }), false);
  assert.equal(BAL.canSweep({ tool: 'sword', charge: 1, onGround: true, sprinting: false, crit: false }), true);
  assert.equal(BAL.canSweep({ tool: 'axe', charge: 1, onGround: true, sprinting: false, crit: false }), false);
  near(BAL.sweepDamage(7, 0), 1); near(BAL.sweepDamage(7, 3 / 4), 1 + 5.25);
  near(BAL.meleeKnock(false), 0.4); near(BAL.meleeKnock(true), 0.9); near(BAL.meleeKnock(false, 2), 1.4);
  near(BAL.sharpnessBonus(5), 3);
});

test('armour: classic points, toughness, durability and the reduction formula', () => {
  const sum = (mat, k) => ['helmet', 'chestplate', 'leggings', 'boots'].reduce((a, s) => a + (itm(`${mat}_${s}`).armor[k] || 0), 0);
  assert.equal(sum('leather', 'points'), 7); assert.equal(sum('chain', 'points'), 12); assert.equal(sum('iron', 'points'), 15);
  assert.equal(sum('skycrystal', 'points'), 20); assert.equal(sum('skycrystal', 'toughness'), 8); assert.equal(sum('embersteel', 'toughness'), 12);
  assert.deepEqual(['helmet', 'chestplate', 'leggings', 'boots'].map(s => itm('iron_' + s).durability), [165, 240, 225, 195]);
  assert.deepEqual(['helmet', 'chestplate', 'leggings', 'boots'].map(s => itm('skycrystal_' + s).durability), [363, 528, 495, 429]);
  assert.equal(itm('embersteel_boots').durability, 481); assert.equal(itm('embersteel_boots').armor.knockResist, 0.1);
  near(BAL.armorReduce(10, 15, 0), 6);                        // full iron: 40% off a 10-point hit
  near(BAL.armorReduce(10, 20, 8), 3);                        // full skycrystal: 70%
  near(BAL.armorReduce(20, 15, 0), 16);                       // big hits break through: 15 - 80/8 = 5 points
  near(BAL.armorReduce(50, 15, 0), 50 * (1 - 3 / 25));        // ... down to the armor/5 floor
  near(BAL.armorReduce(10, 20, 12), 10 * (1 - 18 / 25));      // embersteel
  near(BAL.armorReduce(4, 7, 0), 4 * (1 - (7 - 16 / 8) / 25)); // leather
  near(BAL.epfReduce(10, 40), 2);                             // EPF caps at 20 = 80%
  assert.ok(BAL.ARMOR_BYPASS.has('fall') && BAL.ARMOR_BYPASS.has('starve') && !BAL.ARMOR_BYPASS.has('lava'));
  assert.equal(BAL.armorWear(3), 1); assert.equal(BAL.armorWear(9), 2);
});

test('food: classic hunger and saturation; the kitchen stays near a classic stew', () => {
  const F = { bread: [5, 0.6], steak: [8, 0.8], cooked_meat: [8, 0.8], apple: [4, 0.3], golden_apple: [4, 1.2], raw_chicken: [2, 0.3], rabbit_stew: [10, 0.6] };
  for (const [n, [h, s]] of Object.entries(F)) { assert.equal(itm(n).food, h, n); assert.equal(itm(n).sat, s, n); }
  near(itm('steak').food * itm('steak').sat * 2, 12.8); near(itm('golden_apple').food * itm('golden_apple').sat * 2, 9.6);
  assert.ok(itm('golden_apple').eatFx.some(e => e[0] === 'mend' && e[1] === 2 && e[2] === 100));
  assert.ok(itm('raw_chicken').poison.some(e => e[0] === 'hunger' && e[3] === 0.3));
  const S = (n, c = 1) => ({ id: B[n], n: c });
  const big = computeProfile([S('raw_beef', 3), S('carrot', 2), S('potato', 2), S('brown_mushroom')], { water: 1 });
  assert.ok(big.profile.nutrition >= 6 && big.profile.nutrition <= 10, 'good stew bowl ' + big.profile.nutrition);
  assert.ok(big.profile.saturation <= big.profile.nutrition * 2 * 0.66 + 1e-6);
  // a whole pot never yields more hunger than its ingredients cooked one by one
  const pot = big.profile.nutrition * big.portions, alone = 3 * 8 + 2 * 3 + 2 * 5 + 1;
  assert.ok(pot <= alone + big.portions, `pot ${pot} vs ${alone}`);
  const slush = computeProfile([S('dirt', 3)], { water: 1 }).profile;
  assert.ok(slush.nutrition <= 1);
});

test('mobs: classic Normal health, damage and xp; danger layers on top', () => {
  BAL.balanceMobs(MOBS);
  const M = { mirewalker: [20, 3], crawler: [16, 2], voidling: [40, 7], cinder_skeleton: [20, 8], cinder_imp: [20, 6], cleaver: [24, 13], hollow_warden: [200, 10] };
  for (const [n, [hp, dmg]] of Object.entries(M)) if (MOBS[n]) assert.deepEqual([MOBS[n].health, MOBS[n].damage], [hp, dmg], n);
  assert.equal(BAL.dangerMul(1), 1); assert.equal(BAL.dangerMul(0.4), 1); near(BAL.dangerMul(3), 2.2);
  assert.equal(BAL.SPAWN_MAX_BLOCK_LIGHT, 0);
});

test('smelting, fuel and crafting yields', () => {
  assert.equal(BAL.SMELT_TICKS, 200);
  assert.equal(FUEL[B.coal], 8); assert.equal(FUEL[B.oak_planks], 1.5); assert.equal(FUEL[B.stick], 0.5); assert.equal(FUEL[B.lava_bucket], 100);
  if (B.charcoal) assert.equal(FUEL[B.charcoal], 8);
  assert.equal(FUEL[B.blastkeg], undefined, 'TNT is not fuel');
  for (const [n, k] of Object.entries(BAL.YIELDS)) {
    const r = RECIPES.find(r => r.out === B[n] && (r.src || 'core') === 'core');
    assert.ok(r, n); assert.equal(r.n, k, n);
  }
});

test('damage causes: projectiles are armour-reduced, magic bypasses armour', async () => {
  const { Player } = await import('../src/player.js');
  const { Effects } = await import('../src/effects.js');
  assert.equal(BAL.projectileCause('arrow'), 'arrow');
  for (const k of ['fireball', 'void', 'skull', 'bullet']) assert.equal(BAL.projectileCause(k), 'projectile', k);
  assert.ok(!BAL.ARMOR_BYPASS.has('projectile') && BAL.ARMOR_BYPASS.has('magic'));
  // the real Player.hurt on a stand-in wearing full iron (15 points)
  const hit = (cause, amount = 10) => {
    const p = { mode: 'survival', dead: false, invuln: 0, health: 20, exhaustion: 0, vel: { x: 0, y: 0, z: 0 }, pos: { x: 0, y: 0, z: 0 },
      armor: ['helmet', 'chestplate', 'leggings', 'boots'].map(s => ({ id: B['iron_' + s], n: 1, dmg: 0 })), tried: { wear: new Set() },
      game: { audio: { play() {} }, ui: { hurtFlash() {} }, onDeath() {}, entities: { damage() {} } }, useKnot: () => false };
    p.fx = new Effects(p);
    Object.setPrototypeOf(p, Player.prototype);
    p.hurt(amount, cause);
    return 20 - p.health;
  };
  near(hit('projectile'), 6, 1e-9);       // 40% off, like any other armour-reduced hit
  near(hit('arrow'), 6, 1e-9);
  near(hit('magic'), 10, 1e-9);           // potions and the sonic boom ignore armour
});

test('ores: classic drop counts, Fortune and XP; raw metal smelts', async () => {
  const { SMELT } = await import('../src/recipes.js');
  const seq = vals => { let i = 0; return () => vals[i++ % vals.length]; };
  const range = (name, f = 0) => { let lo = 1e9, hi = 0; for (let i = 0; i < 4000; i++) { const n = BAL.oreDrop(name, f).n; lo = Math.min(lo, n); hi = Math.max(hi, n); } return [lo, hi]; };
  assert.deepEqual(range('copper_ore'), [2, 5]);
  assert.deepEqual(range('copper_ore', 3), [2, 20]);           // Fortune III multiplies up to x4
  assert.deepEqual(range('azurite_ore'), [4, 9]);
  assert.deepEqual(range('glimmer_ore'), [4, 5]); assert.deepEqual(range('glimmer_ore', 3), [4, 8]);   // uniform +0..3
  assert.deepEqual(range('sunshard', 3), [2, 4], 'glowstone caps at 4');
  for (const n of ['iron_ore', 'gold_ore', 'coal_ore', 'skycrystal_ore', 'verdant_ore', 'ember_quartz_ore']) assert.deepEqual(range(n), [1, 1], n);
  assert.equal(BAL.oreDrop('iron_ore').name, 'raw_iron'); assert.equal(BAL.oreDrop('dusk_copper_ore').name, 'raw_copper');
  assert.equal(BAL.oreDrop('stone'), null);
  // fortune multiplier: rand(f + 2) - 1, at least 0, plus one
  assert.equal(BAL.oreDrop('coal_ore', 3, seq([0, 0.99])).n, 4);
  assert.equal(BAL.oreDrop('coal_ore', 3, seq([0, 0])).n, 1);
  const xr = n => { let lo = 1e9, hi = -1; for (let i = 0; i < 4000; i++) { const x = BAL.oreXp(n); lo = Math.min(lo, x); hi = Math.max(hi, x); } return [lo, hi]; };
  assert.deepEqual(xr('coal_ore'), [0, 2]); assert.deepEqual(xr('azurite_ore'), [2, 5]); assert.deepEqual(xr('skycrystal_ore'), [3, 7]);
  assert.deepEqual(xr('verdant_ore'), [3, 7]); assert.deepEqual(xr('glimmer_ore'), [1, 5]); assert.deepEqual(xr('ember_quartz_ore'), [2, 5]);
  for (const n of ['iron_ore', 'gold_ore', 'copper_ore']) assert.deepEqual(xr(n), [0, 0], n + ' pays in the kiln');
  // every ore in the table that exists drops an item that exists (gold nuggets are not in the game yet)
  for (const [n, o] of Object.entries(BAL.ORE_DROPS)) if (B[n] !== undefined && o.drop !== 'gold_nugget') assert.ok(B[o.drop] !== undefined, `${n} -> ${o.drop}`);
  for (const [a, b] of [['raw_iron', 'iron_ingot'], ['raw_gold', 'gold_ingot'], ['raw_copper', 'copper_ingot']]) if (B[a] !== undefined) assert.equal(SMELT[B[a]], B[b], a);
});

test('experience orbs: classic sizes, pickup delay, mending hook, colour cycle', async () => {
  const X = await import('../src/xporbs.js');
  assert.deepEqual(X.splitXp(20), [17, 3]); assert.deepEqual(X.splitXp(7), [7]);
  const orb = X.makeOrb(0, 0, 0, 3, () => 0.5); orb.age = -BAL.ORB_PICKUP_AGE;   // as spawnXp makes them
  const col = { pos: { x: 0, y: -0.6, z: 0 }, got: 0, addXp(v) { this.got += v; }, pickCd: 0, dead: false };
  let left = [orb];
  for (let t = 0; t < BAL.ORB_PICKUP_AGE - 1; t++) left = X.tickOrbs(left, col, () => false);
  assert.equal(col.got, 0, 'no pickup in the first ticks'); assert.equal(left.length, 1);
  for (let t = 0; t < 40 && left.length; t++) { col.pos = { x: left[0].x, y: left[0].y - 0.6, z: left[0].z }; left = X.tickOrbs(left, col, () => false); }
  assert.equal(col.got, 3);
  // mending-style hooks take value first
  X.PICKUP_HOOKS.push((g, v) => v - 1);
  const c2 = { pos: { x: 0, y: -0.6, z: 0 }, got: 0, addXp(v) { this.got += v; }, pickCd: 0 };
  const o2 = X.makeOrb(0, 0, 0, 7, () => 0.5); o2.age = 50; o2.vx = o2.vy = o2.vz = 0;
  X.tickOrbs([o2], c2, () => true);
  X.PICKUP_HOOKS.pop();
  assert.equal(c2.got, 6);
  const [r, g, b] = BAL.orbColor(0); assert.equal(g, 1); assert.ok(r > 0 && r <= 1 && b <= 0.2);
  assert.deepEqual([1, 2, 16, 17, 33, 49, 64].map(BAL.stackModels), [1, 2, 2, 3, 4, 5, 5]);
  assert.equal(BAL.PLAYER_KILL_WINDOW, 100);
});

test('explosions: classic rays with blast resistance, damage formula, exposure', () => {
  // TNT (4) on a stone floor: stone (6) holds, dirt (0.5) goes; obsidian never
  const world = res => (x, y, z) => (y < 0 ? res : -1);
  const stone = BAL.explosionRays(0.5, 0.5, 0.5, 4, world(6), () => 0.5).length;
  const dirt = BAL.explosionRays(0.5, 0.5, 0.5, 4, world(0.5), () => 0.5).length;
  const obs = BAL.explosionRays(0.5, 0.5, 0.5, 4, world(1200), () => 0.5).length;
  assert.ok(dirt > stone * 2 && stone > 0 && obs === 0, `${dirt} ${stone} ${obs}`);
  // water shields everything beyond it
  assert.equal(BAL.explosionRays(0.5, 0.5, 0.5, 4, (x, y, z) => (Math.max(Math.abs(x), Math.abs(y), Math.abs(z)) === 1 ? 100 : x === 0 && y === 0 && z === 0 ? -1 : 0.5), () => 0.5).length, 0);
  assert.equal(BAL.blastResistance(blk('stone')), 6); assert.equal(BAL.blastResistance(blk('obsidian')), 1200);
  assert.equal(BAL.blastResistance(blk('oak_planks')), 3); assert.equal(BAL.blastResistance(blk('dirt')), 0.5);
  assert.equal(BAL.blastResistance(blk('water')), 100); assert.equal(BAL.blastResistance(blk('bedrock')), 3600000);
  assert.equal(BAL.explosionDamage(0, 4), 57);            // TNT point blank
  assert.equal(BAL.explosionDamage(0, 3), 43);            // creeper (Normal)
  assert.equal(BAL.explosionDamage(8, 4), 0);
  assert.equal(BAL.explosionDamage(0, 4, 0), 0, 'behind a wall');
  const wall = (x, y, z) => x === 2;
  near(BAL.explosionExposure(0.5, 0.5, 0.5, [4, 0, 0, 4.6, 1.8, 0.6], wall), 0);
  near(BAL.explosionExposure(0.5, 0.5, 0.5, [4, 0, 0, 4.6, 1.8, 0.6], () => false), 1);
  near(BAL.explosionDropChance(4), 0.25);
});

test('hazards and movement: classic falls, lava, drowning, walk and sprint speeds', () => {
  assert.equal(BAL.fallDamage(3), 0); assert.equal(BAL.fallDamage(3.25), 1); assert.equal(BAL.fallDamage(4), 1); assert.equal(BAL.fallDamage(23), 20);
  assert.equal(BAL.HAZARD.lava, 4); assert.equal(BAL.HAZARD.drown, 2); assert.equal(BAL.HAZARD.airTicks, 300);
  near(BAL.walkSpeed(), 4.4, 0.05); near(BAL.walkSpeed({ sprint: true }), 5.7, 0.05); near(BAL.walkSpeed({ sneak: true }), 1.3, 0.05);
  near(BAL.cropGrowChance(4), 1 / 7); near(BAL.GROWTH.reedsPerTick, 1 / 16);
});

test('classic reference: animals, fishing, brewing, trades, enchanting, smelting XP, spawn weights', async () => {
  const A = await import('../src/animals.js'), F = await import('../src/fishing.js'), BR = await import('../src/brewing.js');
  const T = await import('../src/trades.js'), EN = await import('../src/enchant.js'), SP = await import('../src/spawns.js'), FA = await import('../src/farming.js');
  const C = BAL.CLASSIC;
  for (const [k, v] of Object.entries(C.animals)) assert.equal(A[k], v, k);
  assert.equal(F.biteDelay(() => 0), C.fishing.biteMin); assert.equal(F.biteDelay(() => 0.9999), C.fishing.biteMax);
  assert.equal(F.biteDelay(() => 0.5, 1), F.biteDelay(() => 0.5) - C.fishing.lurePerLevel);
  const o0 = F.categoryOdds(0), o3 = F.categoryOdds(3);
  near(o0.junk, C.fishing.junk); near(o0.treasure, C.fishing.treasure);
  const w3 = [85 + 3 * C.fishing.fishQuality, C.fishing.junk + 3 * C.fishing.junkQuality, C.fishing.treasure + 3 * C.fishing.treasureQuality], t3 = w3[0] + w3[1] + w3[2];   // weight + quality x luck
  near(o3.junk, w3[1] / t3 * 100); near(o3.treasure, w3[2] / t3 * 100); assert.deepEqual(F.FISH.approach, C.fishing.approach); assert.deepEqual(F.FISH.nibble, C.fishing.nibble);
  for (const [n, w] of F.LOOT.fish) assert.equal(C.fishing.fish[n], w, n);
  assert.equal(BR.BREW_TICKS, C.brewing.BREW_TICKS); assert.equal(BR.FUEL_CHARGES, C.brewing.FUEL_CHARGES);
  assert.deepEqual(T.TIER_XP, C.trades.TIER_XP);
  for (const [lvl, need] of C.enchant.xpNeed) assert.equal(EN.xpNeed(lvl), need, 'level ' + lvl);
  assert.deepEqual([0, 1, 2, 3, 4].map(EN.workPenalty), C.enchant.workPenalty);
  for (const [n, x] of Object.entries(C.smeltXp)) assert.equal(EN.SMELT_XP[n], x, n);
  near(FA.growChance(4), BAL.cropGrowChance(4));
  const mon = SP.SPAWNS.overworld.monster.filter(e => !e.added && !e.structure && !e.slimeChunk);
  for (const [n, w] of Object.entries(C.spawnWeights.overworld.monster)) { const e = mon.find(x => x.type === n); if (e) assert.equal(e.w, w, n); }
});
