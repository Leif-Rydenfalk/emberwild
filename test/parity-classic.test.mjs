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
  assert.equal(MATERIAL_FLAGS.variance, false, 'vanilla tools take no material variance');
  const names = Object.keys(TIERS);
  for (const [ti, t] of names.entries()) for (const k of Object.keys(DMG)) {
    const id = B[`${t}_${k}`]; assert.ok(id !== undefined, `${t}_${k} exists`);
    const d = statDef({ id, n: 1, mat: { f: { dur: 1.2, spd: 1.2, dmg: 1.2, ench: 1, tough: 0 } } });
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
