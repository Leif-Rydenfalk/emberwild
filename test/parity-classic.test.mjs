// Haunted making (probability curve) and exact classic tool tiers, harvest levels and block hardness (table-driven).
import test from 'node:test';
import assert from 'node:assert/strict';
import { BY_NAME as B, BLOCKS, ITEMS } from '../src/blocks.js';
import '../src/gameplay_blocks.js';
import '../src/systems/parity/index.js';
import { chanceAt, rollBonus, carryScore, strengthOf, HAUNT } from '../src/systems/parity/haunt.js';
import * as BAL from '../src/balance.js';
import { MATERIAL_FLAGS, statDef } from '../src/materials.js';

function rng(a) { return () => { a = (a + 0x6D2B79F5) | 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
test('haunted making: ~2% bare, rising steeply to ~45% when well haunted; levels and specials grow with it; curses only from haunted sources', () => {
  assert.equal(chanceAt(0), HAUNT.base); assert.ok(Math.abs(chanceAt(1) - 0.45) < 1e-9);
  for (let h = 0; h < 1; h += 0.1) assert.ok(chanceAt(h + 0.1) > chanceAt(h), 'rises');
  const rate = (H, cursed = false, n = 6000) => { const r = rng(7 + Math.round(H * 100)); let hit = 0, high = 0, curse = 0; for (let i = 0; i < n; i++) { const st = { id: B.iron_sword, n: 1 }; const o = rollBonus(st, H, cursed, r); if (o) hit++; if (o?.ench?.[1] >= 3) high++; if (o?.curse) curse++; } return { p: hit / n, high: high / n, curse: curse / n }; };
  const bare = rate(0), mid = rate(0.5), full = rate(1, true);
  assert.ok(bare.p > 0.01 && bare.p < 0.035, 'bare: ' + bare.p);
  assert.ok(mid.p > 0.12 && mid.p < 0.3, 'half: ' + mid.p);
  assert.ok(full.p > 0.35 && full.p < 0.55, 'well haunted: ' + full.p);
  assert.ok(full.high > bare.high, 'higher levels come with it'); assert.equal(rate(1, false).curse, 0, 'no curses without a haunted source'); assert.ok(full.curse > 0, 'a small curse risk');
  const pick = { id: B.iron_pickaxe, n: 1 }; assert.equal(rollBonus({ id: B.cobblestone, n: 1 }, 1, false, () => 0), null, 'blocks get nothing');
  void pick;
  const none = carryScore([]), some = carryScore([{ id: B.stick, n: 1, ess: { o: 'haunted', t: 2, a: {} } }]), many = carryScore(Array.from({ length: 6 }, () => ({ id: B.stick, n: 8, ess: { o: 'haunted', t: 3, a: {} } })));
  assert.equal(none, 0); assert.ok(some > 0.15 && many > some && many <= HAUNT.carryMax, `carry ${some} ${many}`);
  assert.ok(strengthOf(0.5, 0.5) > 0.7);
});

// Java Edition values
const TIERS = { wooden: [2, 59, 0, 15], stone: [4, 131, 1, 5], iron: [6, 250, 2, 14], golden: [12, 32, 0, 22], skycrystal: [8, 1561, 3, 10], embersteel: [9, 2031, 4, 15] };   // speed, uses, harvest, enchantability
const DMG = { sword: [4, 5, 6, 4, 7, 8], axe: [7, 9, 9, 7, 9, 10], pickaxe: [2, 3, 4, 2, 5, 6], shovel: [2.5, 3.5, 4.5, 2.5, 5.5, 6.5], hoe: [1, 1, 1, 1, 1, 1] };
const SPD = { sword: [1.6, 1.6, 1.6, 1.6, 1.6, 1.6], axe: [0.8, 0.8, 0.9, 1.0, 1.0, 1.0], pickaxe: [1.2, 1.2, 1.2, 1.2, 1.2, 1.2], shovel: [1, 1, 1, 1, 1, 1], hoe: [1, 2, 3, 1, 4, 4] };
test('tools: every tier and kind has exact Java speed, durability, harvest level, damage and attack speed; no material variance', () => {
  // variance is on (Leif: every unit its own make) but the reference material is exactly classic; the bounded make is checked below
  const names = Object.keys(TIERS);
  for (const [ti, t] of names.entries()) for (const k of Object.keys(DMG)) {
    const id = B[`${t}_${k}`]; assert.ok(id !== undefined, `${t}_${k} exists`);
    const d = statDef({ id, n: 1, mat: { f: { dur: 1, spd: 1, dmg: 1, ench: 1, tough: 0 } } });
    assert.equal(d.speed, TIERS[t][0], `${t}_${k} speed`); assert.equal(d.durability, TIERS[t][1], `${t}_${k} uses`); assert.equal(d.tier, TIERS[t][2], `${t}_${k} harvest`);
    assert.equal(d.damage, DMG[k][ti], `${t}_${k} damage`); assert.equal(d.attackSpeed, SPD[k][ti], `${t}_${k} attack speed`);
  }
});
// [block, hardness, harvest level needed (0 any pick / -1 none)]
const BLOCKS_JAVA = [['stone', 1.5, 0], ['cobblestone', 2, 0], ['dirt', 0.5, -1], ['grass', 0.6, -1], ['sand', 0.5, -1], ['gravel', 0.6, -1], ['oak_planks', 2, -1], ['oak_log', 2, -1],
  ['obsidian', 50, 3], ['coal_ore', 3, 0], ['iron_ore', 3, 1], ['gold_ore', 3, 2], ['skycrystal_ore', 3, 2], ['azurite_ore', 3, 1], ['glass', 0.3, -1], ['oak_leaves', 0.2, -1],
  ['white_wool', 0.8, -1], ['crafting_table', 2.5, -1], ['kiln', 3.5, 0], ['chest', 2.5, -1], ['bookshelf', 1.5, -1], ['bricks', 2, 0], ['sandstone', 0.8, 0], ['clay', 0.6, -1],
  ['snow_block', 0.2, -1], ['ice', 0.5, -1], ['ladder', 0.4, -1], ['torch', 0, -1], ['cactus', 0.4, -1], ['iron_block', 5, 1], ['gold_block', 3, 2], ['skycrystal_block', 5, 2], ['anvil', 5, 0], ['stone_bricks', 1.5, 0], ['mossy_cobblestone', 2, 0], ['bedrock', -1, -1]];
test('blocks: classic hardness and the harvest level the right pick needs (table-driven)', () => {
  for (const [n, h, lvl] of BLOCKS_JAVA) {
    const d = BLOCKS[B[n]]; assert.ok(d, n + ' exists'); assert.equal(d.hardness, h, n + ' hardness');
    if (lvl >= 0) { assert.equal(d.tier || 0, lvl, n + ' harvest level'); const need = ['wooden', 'stone', 'iron', 'skycrystal'][lvl]; assert.ok(BAL.canHarvest(d, ITEMS[B[need + '_pickaxe']]), n + ' with a ' + need + ' pick'); if (lvl > 0) assert.ok(!BAL.canHarvest(d, ITEMS[B[['wooden', 'stone', 'iron'][lvl - 1] + '_pickaxe']]), n + ' not with a lesser pick'); }
  }
});

test('cozy and warm: roofed and lit is cozy, near fire is warm, regeneration speeds up inside the classic food gates', async () => {
  const S = await import('../src/systems/parity/souls.js'), { FakeWorld } = await import('./fakeworld.mjs');
  const w = FakeWorld.flat(B.stone, 64); w.skyExposed = () => false; w.blockLightAt = () => 12;
  assert.deepEqual(S.comfortAt(w, 0.5, 65, 0.5), { cozy: true, warm: false });
  w.set(2, 65, 0, B.campfire); assert.equal(S.comfortAt(w, 0.5, 65, 0.5).warm, true);
  const p = { food: 20, health: 10, regenTimer: 0 }; assert.equal(S.comfortRegen(p, { cozy: true, warm: true }), 20, 'both: twice the pace'); assert.equal(S.comfortRegen(p, { cozy: true }), 10, 'one: half again');
  const hungry = { food: 10, health: 10, regenTimer: 0 }; assert.equal(S.comfortRegen(hungry, { cozy: true, warm: true }), 0, 'classic food gates hold');
  w.skyExposed = () => true; assert.equal(S.comfortAt(w, 10.5, 65, 10.5).cozy, false, 'outdoors is not cozy');
});
test('souls and loot luck: monsters give souls (elites and bosses more, animals none); luck rises with depth, underground, haunted places, the home and souls', async () => {
  const S = await import('../src/systems/parity/souls.js');
  assert.equal(S.soulsFor({ def: { hostile: false, xp: 5 } }), 0); const z = S.soulsFor({ def: { hostile: true, xp: 5 } }); assert.ok(z > 0);
  assert.equal(S.soulsFor({ def: { hostile: true, xp: 5 }, elite: true }), z * 5); assert.ok(S.soulsFor({ def: { hostile: true, xp: 50, boss: true } }) > 1000);
  S.STATE.souls = 0; const surf = S.lootLuck(null, { depth: 0 }), deep = S.lootLuck(null, { depth: 400, underground: true }), haunted = S.lootLuck(null, { depth: 400, underground: true, place: 'haunted' });
  assert.equal(surf, 0); assert.ok(deep > 0.4 && haunted > deep); assert.ok(S.lootLuck(null, { depth: 100 }) < S.lootLuck(null, { depth: 200 }), 'deeper is luckier');
  const withSouls = S.lootLuck(null, { depth: 0, souls: 3000 }); assert.ok(withSouls > 0.3, 'souls alone help');
  let hits = 0; const r = rng(3); for (let i = 0; i < 4000; i++) if (S.luckyLoot({ id: B.iron_sword, n: 1 }, haunted, r)) hits++;
  assert.ok(hits / 4000 > 0.15, 'lucky finds carry effects: ' + hits / 4000);
});
test('remains: a deep elite skeleton bone is dark, strong and says so in words; a sheep hide is wild and light; bone meal from it grows more', async () => {
  const R = await import('../src/systems/parity/remains.js');
  const sk = R.remainsOf({ type: 'bone_archer', def: { display: 'Bone Archer', hostile: true, undead: true, xp: 5 }, elite: true, ind: { age: 'old', scars: ['missing_armor'], traits: [] }, pos: { y: -200 } }, { y: -200, dim: 0 });
  assert.ok(sk.a.dark > 0 && sk.pol < 0 && sk.t >= 2, 'dark and strong'); assert.match(sk.w, /restless/); assert.match(sk.w, /old/); assert.match(sk.from, /deep/);
  const sh = R.remainsOf({ type: 'woolback', def: { display: 'Woolback', xp: 1 }, pos: { y: 130 } }, { y: 130, biome: 'plains' });
  assert.ok(sh.a.life > 0 && sh.pol > 0 && sh.t === 0); assert.match(sh.w, /wild/); assert.match(sh.from, /plains/);
  const drops = [{ id: B.bone, n: 2, pos: { x: 0, y: 64, z: 0 }, age: 0 }, { id: B.arrow, n: 1, pos: { x: 0, y: 64, z: 0 }, age: 0 }];
  const g = { ticks: 5, world: { dim: 0 }, entities: { drops } };
  assert.equal(R.markDrops(g, { type: 'bone_archer', def: { hostile: true, undead: true, xp: 5, display: 'Bone Archer' }, pos: { x: 0, y: 64, z: 0 }, playerHitAt: 4 }), 1);
  assert.equal(drops[0].extra.ess.o, 'remains'); assert.ok(!drops[1].extra, 'arrows are not remains');
});

test('every unit its own make: a bell of five levels with mean exactly plain, bounded to 15%; gear takes it from its head inputs; bones work as sticks; magic sticks carry their tree', async () => {
  const Q = await import('../src/systems/parity/quality.js'), { RECIPES, matchRecipe } = await import('../src/recipes.js');
  const r = rng(11); let sum = 0, n = 20000, lo = 0, hi = 0; for (let i = 0; i < n; i++) { const q = Q.rollQuality(r); sum += q; if (q <= -2) lo++; if (q >= 2) hi++; }
  assert.ok(Math.abs(sum / n) < 0.02, 'mean plain: ' + sum / n); assert.ok(lo / n < 0.08 && hi / n < 0.08 && hi > 0, 'rare extremes');
  const st = Q.applyQuality({ id: B.iron_pickaxe, n: 1 }, 2); assert.ok(Math.abs(st.mat.f.dur - 1.15) < 1e-9, 'at most +15%');
  const lowSt = Q.applyQuality({ id: B.iron_pickaxe, n: 1 }, -2); assert.ok(Math.abs(lowSt.mat.f.dur - 0.85) < 1e-9);
  assert.equal(Q.craftQuality([{ id: B.iron_ingot, n: 1, ess: { q: 2 } }, { id: B.stick, n: 1, ess: { q: -2 } }]), 2, 'the handle does not set the make');
  Q.bonesForSticks();
  const grid = [B.cobblestone, B.cobblestone, B.cobblestone, 0, B.bone, 0, 0, B.bone, 0];
  assert.equal(matchRecipe(grid, 3)?.out, B.stone_pickaxe, 'a bone-handled pick');
  const tool = { id: B.stone_pickaxe, n: 1 }; Q.qualityCraft(tool, [{ id: B.cobblestone, n: 1 }, { id: B.bone, n: 1, ess: { v: 1, o: 'remains', t: 2, a: { dark: 0.02 }, w: 'restless, old' } }]);
  assert.equal(tool.handle, 'bone'); assert.equal(tool.ess.a.dark, 0.02); assert.equal(tool.ess.w, 'restless, old');
  if (B.glimmerwood_planks !== undefined) { const stk = { id: B.stick, n: 4 }; Q.qualityCraft(stk, [{ id: B.glimmerwood_planks, n: 1 }]); assert.ok(stk.ess?.a?.light > 0, 'a glimmerwood stick'); }
  const oak = { id: B.stick, n: 4 }; Q.qualityCraft(oak, [{ id: B.oak_planks, n: 1 }]); assert.ok(!oak.ess, 'oak sticks stay plain');
  void RECIPES;
});
