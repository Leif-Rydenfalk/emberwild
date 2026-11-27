// Classic recipe parity (Leif: "exactly the same systems as Minecraft"): every recipe of the classic game
// (src/classic/recipes_ref.js: crafting, furnace / blast furnace / smoker / campfire, stonecutter, smithing, fuel)
// mapped to our names must work in our real tables with the exact pattern, ingredients (tags where the classic
// game uses tags) and output count. Recipes whose items we do not have yet are listed for the importer.
// node --test test/classic.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import * as R from '../src/recipes.js';
import { ITEMS, BY_NAME as B } from '../src/blocks.js';
import '../src/flora.js';
import { addRecipes as farmingRecipes } from '../src/farming.js';
import { registerAlchemyRecipes } from '../src/content/alchemy.js';
import { addKitchenRecipes } from '../src/kitchen/install.js';
import '../src/mcimport/recipes.js';
import * as P from '../src/classic/parity.js';
import { REF } from '../src/classic/recipes_ref.js';
import { cuts } from '../src/stonecut.js';
import { recipeFor, xpFor } from '../src/cooking.js';
import { smeltXp } from '../src/enchant.js';

// boot order of the game: finalize, then the packages that load late (their recipes are checked on the next call)
R.finalizeRecipes(true);
farmingRecipes(R); registerAlchemyRecipes(R); addKitchenRecipes(R);
R.finalizeRecipes(true);
const A = P.audit(R);
const line = r => `${r.t} ${r.o || ''} <- ${JSON.stringify(r.p || r.i || r.base)}`;

test('classic parity: every classic recipe we have the items for works exactly; coverage is reported', () => {
  const mapped = A.total - A.unmapped.length;
  console.log(`classic recipes: ${A.total}; mapped ${mapped}; ok ${A.ok} (${(A.ok / A.total * 100).toFixed(1)}% of all, ${(A.ok / mapped * 100).toFixed(1)}% of mapped); `
    + Object.entries(A.byKind).map(([k, v]) => `${k} ${v.ok}/${v.total}`).join(', ') + `; fuel ${A.fuel.ok}/${A.fuel.total}`);
  assert.deepEqual(A.missing.map(x => line(x.r)), [], 'missing');
  assert.deepEqual(A.wrong.map(x => line(x.r) + ' got ' + (x.got ? ITEMS[x.got.out]?.name + ' x' + x.got.n : JSON.stringify(x.bad))), [], 'wrong');
  assert.deepEqual(A.fuel.wrong, [], 'fuel');
  assert.ok(A.ok >= 964, 'coverage never drops: ' + A.ok);
  assert.ok(A.total >= 1300, 'the reference list is complete: ' + A.total);
});

test('classic parity: the items we still lack are listed (for the importer), and only those block recipes', () => {
  const items = [...A.items].sort((a, b) => b[1] - a[1]);
  console.log('missing classic items (recipes blocked): ' + items.map(([n, c]) => `${n}:${c}`).join(' '));
  for (const x of A.unmapped) assert.ok(x.miss.length > 0);
  assert.ok(A.unmapped.length <= 356, 'unmapped recipes never grow: ' + A.unmapped.length);
});

test('storage blocks go both ways 9:9 (raw iron block, copper block), the bug Leif hit', () => {
  const m = ids => R.matchRecipe(ids, 3);
  for (const [i, b] of [['raw_iron', 'raw_iron_block'], ['raw_gold', 'raw_gold_block'], ['raw_copper', 'raw_copper_block'], ['copper_ingot', 'copper_block'], ['iron_ingot', 'iron_block'], ['coal', 'coal_block']]) {
    if (B[b] === undefined) continue;
    assert.equal(m(Array(9).fill(B[i]))?.out, B[b], b);
    const back = m([B[b], 0, 0, 0, 0, 0, 0, 0, 0]); assert.equal(back?.out, B[i], b + ' -> ' + i); assert.equal(back.n, 9, b + ' gives 9');
  }
});

test('smelting: classic xp and stations per recipe; blast furnace takes ores only, smoker and campfire food only', () => {
  assert.deepEqual(R.SMELT_INFO[B.iron_ore], { xp: 0.7, s: 'fb' });
  assert.equal(recipeFor('blast', B.iron_ore), B.iron_ingot); assert.equal(recipeFor('blast', B.sand), null);
  assert.equal(recipeFor('oven', B.raw_beef), B.steak); assert.equal(recipeFor('campfire', B.raw_beef), B.steak); assert.equal(recipeFor('oven', B.iron_ore), null);
  assert.equal(R.SMELT[B.stone], B.smooth_stone, 'stone smelts to smooth stone (classic)');
  assert.equal(R.SMELT[B.cactus], B.green_dye);
  assert.equal(xpFor(B.gold_ingot), 1); assert.equal(xpFor(B.green_dye), 1); assert.equal(xpFor(B.glass), 0.1);
  let x = 0; for (let i = 0; i < 1000; i++) x += smeltXp('iron_ingot', 1, Math.random); assert.ok(x > 600 && x < 800, 'furnace xp 0.7 per iron: ' + x);
  for (const r of REF.filter(r => r.t === 'cook')) {
    const want = P.idOf(r.o, 'out'), i = r.i[0] === '#' ? null : P.idOf(r.i); if (!want || !i) continue;
    assert.equal(R.SMELT_INFO[i].xp, r.xp, r.i);
    for (const [st, c] of [['blast', 'b'], ['oven', 'k'], ['campfire', 'c']]) assert.equal(recipeFor(st, i) === want, r.s.includes(c), `${r.i} in ${st}`);
  }
});

test('stonecutter and fuel: classic counts', () => {
  assert.ok(cuts(B.granite).some(c => c.out === B.granite_slab && c.n === 2));
  assert.equal(R.FUEL[B.coal], 8); assert.equal(R.FUEL[B.stick], 0.5); assert.equal(R.FUEL[B.lava_bucket], 100);
  if (B.coal_block !== undefined) assert.equal(R.FUEL[B.coal_block], 80);
});

test('the parity pass is cheap after boot: a late package only re-checks the grids its recipes take', () => {
  R.shapeless([B.dirt, B.dirt, B.dirt, B.dirt, B.dirt, B.dirt, B.dirt, B.dirt, B.dirt], B.dirt, 1, 'test');
  const t = performance.now(); R.finalizeRecipes(true); const ms = performance.now() - t;
  assert.ok(ms < 150, 'late finalize ' + ms.toFixed(0) + ' ms');
  // and a package that breaks a classic recipe is overruled
  R.shapeless([B.raw_iron_block ?? B.iron_block], B.dirt, 1, 'test-bad');
  R.finalizeRecipes(true);
  const back = R.matchRecipe([B.raw_iron_block ?? B.iron_block, 0, 0, 0, 0, 0, 0, 0, 0], 3);
  assert.notEqual(back?.out, B.dirt, 'classic wins over a later exact recipe for the same grid');
});
