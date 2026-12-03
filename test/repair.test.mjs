// Classic repair in the crafting grid (Leif 2026-12-01: "i cant join two items in my ivnentoyr by placingthem in the
// crafting grid like ai can in minecraft like hte shovels and bows"). src/recipes.js repairResult via craftResult.
// Classic numbers: what is left of both + 5% of full durability (capped), every enchantment off except curses, no XP.
// node --test test/repair.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import '../src/recipes.js';
import { BY_NAME as B, ITEMS } from '../src/blocks.js';
import * as R from '../src/recipes.js';
import { statDef } from '../src/matstats.js';

R.finalizeRecipes(true);
const full = (id) => statDef({ id, n: 1 }).durability;

test('two damaged iron shovels anywhere in the grid make one: left of both + 5%', () => {
  const D = full(B.iron_shovel), a = { id: B.iron_shovel, n: 1, dmg: 200 }, b = { id: B.iron_shovel, n: 1, dmg: 150 };
  for (const [g, w] of [[[a, null, null, b], 2], [[null, a, null, null, null, null, null, b, null], 3], [[b, a, null, null], 2]]) {
    const out = R.craftResult(g.map(s => s && { ...s }), w);
    assert.ok(out, 'a result'); assert.equal(out.id, B.iron_shovel); assert.equal(out.n, 1);
    const keep = (D - 200) + (D - 150) + Math.floor(D * 5 / 100);
    assert.equal(out.dmg, Math.max(0, D - keep));
  }
});

test('bows too; the sum is capped at full durability', () => {
  const out = R.craftResult([{ id: B.bow, n: 1, dmg: 10 }, { id: B.bow, n: 1, dmg: 20 }, null, null], 2);
  assert.equal(out.id, B.bow); assert.equal(out.dmg, 0);
});

test('enchantments come off, curses stay (the higher level); the first item keeps its record', () => {
  const a = { id: B.iron_pickaxe, n: 1, dmg: 100, ench: { swiftdig: 3, fading: 1 }, name: 'Old Faithful', deeds: { dig: 10 } };
  const b = { id: B.iron_pickaxe, n: 1, dmg: 100, ench: { endurance: 2 }, deeds: { dig: 5, kill: 1 } };
  const out = R.craftResult([a, b, null, null], 2);
  assert.deepEqual(out.ench, { fading: 1 }, 'only the curse rides along');
  assert.equal(out.name, 'Old Faithful'); assert.deepEqual(out.deeds, { dig: 15, kill: 1 });
  const plain = R.craftResult([{ id: B.iron_pickaxe, n: 1, dmg: 5, ench: { swiftdig: 1 } }, { id: B.iron_pickaxe, n: 1, dmg: 5 }, null, null], 2);
  assert.equal(plain.ench, undefined, 'no enchantment left');
});

test('no repair: different kinds, three items, an extra ingredient, things without durability', () => {
  const s = (n, dmg = 50) => ({ id: B[n], n: 1, dmg });
  assert.equal(R.craftResult([s('iron_shovel'), s('stone_shovel'), null, null], 2), null, 'different kinds');
  assert.equal(R.craftResult([s('iron_shovel'), s('iron_shovel'), s('iron_shovel'), null], 2), null, 'three');
  const st = R.craftResult([s('iron_shovel'), s('iron_shovel'), { id: B.stick, n: 1 }, null], 2);
  assert.ok(!st || st.id !== B.iron_shovel || st.dmg === 50, 'an extra stick is no repair');
  assert.equal(R.repairResult([{ id: B.stick, n: 1 }, { id: B.stick, n: 1 }]), null, 'sticks have no durability');
  assert.ok(ITEMS[B.iron_shovel].durability > 0);
});
