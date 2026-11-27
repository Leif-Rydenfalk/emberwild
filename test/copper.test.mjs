// Copper is common in our worlds (Leif): copper tier tools and armour reachable from the ore, copper as an
// alternative metal in common recipes, the whole copper building set (cut, chiseled, grates, bulbs, stages,
// waxing), and copper in villager trades. node --test test/copper.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import * as R from '../src/recipes.js';
import { ITEMS, BLOCKS, BY_NAME as B } from '../src/blocks.js';
import '../src/flora.js';
import * as P from '../src/classic/parity.js';
import { TOOL_TIERS, ARMOR, canHarvest, armorDurability } from '../src/balance.js';
import { TRADES } from '../src/trades.js';

R.finalizeRecipes(true);
const g3 = rows => [0, 1, 2].flatMap(y => [0, 1, 2].map(x => rows[y]?.[x] || 0));
const match = rows => R.matchRecipe(g3(rows), 3);
const C = B.copper_ingot, S = B.stick;

test('copper tier: tools and armour craft from copper ingots with the classic copper numbers', () => {
  const T = { pickaxe: [[C, C, C], [0, S, 0], [0, S, 0]], axe: [[C, C], [C, S], [0, S]], shovel: [[C], [S], [S]], hoe: [[C, C], [0, S], [0, S]], sword: [[C], [C], [S]] };
  for (const k in T) {
    const id = B['copper_' + k]; assert.ok(id, 'copper_' + k);
    assert.equal(match(T[k])?.out, id, 'copper_' + k + ' recipe');
    assert.equal(ITEMS[id].durability, TOOL_TIERS.copper.durability); assert.equal(ITEMS[id].tier, TOOL_TIERS.copper.harvest);
  }
  assert.ok(TOOL_TIERS.copper.speed > TOOL_TIERS.stone.speed && TOOL_TIERS.copper.speed < TOOL_TIERS.iron.speed, 'between stone and iron');
  const A = { helmet: [[C, C, C], [C, 0, C]], chestplate: [[C, 0, C], [C, C, C], [C, C, C]], leggings: [[C, C, C], [C, 0, C], [C, 0, C]], boots: [[C, 0, C], [C, 0, C]] };
  Object.keys(A).forEach((k, si) => {
    const id = B['copper_' + k]; assert.equal(match(A[k])?.out, id, 'copper_' + k);
    assert.equal(ITEMS[id].armor.points, ARMOR.copper.points[si]); assert.equal(ITEMS[id].durability, armorDurability('copper', si));
  });
});

test('copper is reachable: a stone pickaxe mines the ore, raw copper smelts to ingots, nuggets and blocks go both ways', () => {
  for (const n of ['copper_ore', 'dusk_copper_ore']) if (B[n] !== undefined) {
    assert.equal(canHarvest(BLOCKS[B[n]], ITEMS[B.stone_pickaxe]), true, n + ' with stone');
    assert.equal(canHarvest(BLOCKS[B[n]], ITEMS[B.wooden_pickaxe]), false, n + ' not with wood');
  }
  assert.equal(R.SMELT[B.raw_copper], C); assert.equal(R.SMELT[B.copper_ore], C);
  assert.equal(R.matchRecipe([C, 0, 0, 0, 0, 0, 0, 0, 0], 3)?.n, 9, 'ingot -> 9 nuggets'); assert.equal(R.matchRecipe([C, 0, 0, 0, 0, 0, 0, 0, 0], 3)?.out, B.copper_nugget);
  assert.equal(R.matchRecipe(Array(9).fill(B.copper_nugget), 3)?.out, C);
  assert.equal(R.matchRecipe(Array(9).fill(C), 3)?.out, B.copper_block);
});

test('copper alternatives in common metal recipes (the classic iron ones stay)', () => {
  const val = v => v[0] === '#' ? P.tagOf(v).members[0] : P.idOf(v);
  let n = 0;
  for (const [p, k, o, cnt] of R.COPPER_ALT) {
    const out = P.idOf(o, 'out'); if (!out) continue;
    let grid;
    if (p) { const key = Object.fromEntries(Object.entries(k).map(([c, v]) => [c, val(v)])); if (Object.values(key).some(v => !v)) continue; grid = g3(p.map(r => [...r].map(ch => ch === ' ' ? 0 : key[ch]))); }
    else { const ins = k.map(val); if (ins.some(v => !v)) continue; grid = [...ins, ...Array(9 - ins.length).fill(0)]; }
    const r = R.matchRecipe(grid, 3); assert.equal(r?.out, out, o + ' from copper'); assert.equal(r.n, cnt, o + ' count'); n++;
  }
  assert.ok(n >= 12, 'copper alternatives live: ' + n);
  const I = B.iron_ingot; assert.equal(match([[I, 0, I], [0, I, 0]])?.out, B.bucket, 'the iron bucket is still classic');
  if (B.cooking_pot !== undefined) assert.equal(match([[C, S, C], [C, 0, C], [C, C, C]])?.out, B.cooking_pot, 'a copper cooking pot');
});

test('copper building set: cut, chiseled, grates, bulbs for every stage, waxing with honeycomb, doors and trapdoors', () => {
  const stages = ['copper_block', 'tarnished_copper', 'weathered_copper', 'verdigris_copper'], H = B.honeycomb;
  for (const [i, b] of stages.entries()) {
    const stem = i ? b : 'copper', cut = B[i ? 'cut_' + b : 'cut_copper'], X = B[b];
    assert.equal(match([[X, X], [X, X]])?.out, cut, 'cut ' + b);
    assert.equal(match([[0, X, 0], [X, 0, X], [0, X, 0]])?.out, B[stem + '_grate'], b + ' grate');
    assert.ok(B[stem + '_bulb'] !== undefined && R.RECIPES.some(r => r.out === B[stem + '_bulb']), b + ' bulb');
    const slab = B[(i ? 'cut_' + b : 'cut_copper') + '_slab']; assert.equal(match([[slab], [slab]])?.out, B['chiseled_' + (i ? b : 'copper')], b + ' chiseled');
    for (const form of [b, i ? 'cut_' + b : 'cut_copper', stem + '_grate', stem + '_bulb', 'chiseled_' + (i ? b : 'copper')]) {
      const w = B['waxed_' + form]; if (w === undefined) continue;
      assert.equal(R.matchRecipe([B[form], H, 0, 0, 0, 0, 0, 0, 0], 3)?.out, w, 'wax ' + form);
    }
  }
  assert.equal(match([[C, C], [C, C], [C, C]])?.out, B.copper_door, 'copper door'); assert.equal(match([[C, C], [C, C]])?.out, B.copper_trapdoor, 'copper trapdoor');
  if (B.storm_rod !== undefined) assert.equal(match([[C], [C], [C]])?.out, B.storm_rod, 'the lightning rod analogue');
});

test('villagers trade copper: the smiths and the mason buy ingots and sell copper gear and blocks; coins ride the food trades', () => {
  const has = (prof, item, buy) => TRADES[prof].some(t => t.some(e => (buy ? e.give : e.take) === item && (!!e.buy === buy)));
  for (const p of ['armorer', 'toolsmith', 'weaponsmith', 'mason']) assert.ok(has(p, 'copper_ingot', true), p + ' buys copper');
  assert.ok(has('toolsmith', 'copper_pickaxe', false) && has('weaponsmith', 'copper_sword', false) && has('armorer', 'copper_chestplate', false) && has('mason', 'cut_copper', false));
  for (const p of ['farmer', 'butcher', 'fisherman']) assert.ok(has(p, 'copper_coin', true), p + ' takes copper coins');
});

test('coins: 3 nuggets mint 4 coins and back; chests hold a few; folk take and give them', async () => {
  const { TABLES, rollTable, CLASSIC_KINDS } = await import('../src/structgen/loot.js');
  const { offersFor } = await import('../src/trades.js');
  for (const [c, n] of [['copper_coin', 'copper_nugget'], ['gold_coin', 'gold_nugget']]) {
    assert.ok(B[c] >= 32500 && B[c] <= 32599, c + ' id');
    const mint = R.matchRecipe([B[n], B[n], B[n], 0, 0, 0, 0, 0, 0], 3); assert.equal(mint?.out, B[c]); assert.equal(mint.n, 4);
    const melt = R.matchRecipe([B[c], B[c], B[c], B[c], 0, 0, 0, 0, 0], 3); assert.equal(melt?.out, B[n]); assert.equal(melt.n, 3);
  }
  const withCoins = Object.entries(TABLES).filter(([, t]) => Array.isArray(t) && t.some(p => p.entries.some(e => e[0] === 'copper_coin'))).map(([k]) => k);
  assert.ok(withCoins.length >= 10, 'tables with coins: ' + withCoins.join(','));
  for (const k of withCoins) assert.ok(!CLASSIC_KINDS.has(k), 'classic tables stay exact: ' + k);
  let got = 0, total = 0;
  for (let s = 0; s < 400; s++) { const r = (() => { let x = s * 2654435761 >>> 0; return () => ((x = Math.imul(x ^ x >>> 15, 0x2c1b3c6d) >>> 0) / 4294967296); })();
    for (const st of rollTable(TABLES.house ?? TABLES.cache, r, { group: 'temperate', y: 100, dist: 300, flags: {}, kind: 'house', living: true })) if (st.id === B.copper_coin) { got++; total += st.n; } }
  assert.ok(got > 20 && total / got <= 4, `coins in houses: ${got} stacks, avg ${(total / got).toFixed(1)}`);
  // trades: food folk take coins
  let take = 0; for (let seed = 0; seed < 60; seed++) for (const o of offersFor({ prof: 'farmer', tier: 0, seed })) if (o.give.id === B.copper_coin) take++;
  assert.ok(take > 0, 'farmers take copper coins');
  let give = 0; for (let seed = 0; seed < 60; seed++) for (const p of ['farmer', 'butcher', 'fisherman']) for (const o of offersFor({ prof: p, tier: 0, seed })) if (o.take.id === B.copper_coin) give++;
  assert.ok(give > 0, 'folk pay in copper coins');
});
