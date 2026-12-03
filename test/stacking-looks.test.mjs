// What looks the same stacks (Leif 2026-12-01: "Why dont these wood types stack in the inventory? they should. they
// look exactly the same") and every book goes in a book stack (Leif 2026-11-30: "book of works and all books should be
// able to be put in book stacks inthe invneotry"). src/itemprops.js WOOD_LOOKS, src/stacking.js familyOf.
// node --test test/stacking-looks.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import './dom-stub.mjs';
import '../src/recipes.js';
import '../src/flora.js';
import '../src/content/works.js';
import { BY_NAME as B, ITEMS } from '../src/blocks.js';
import { Player } from '../src/player.js';
import * as IP from '../src/itemprops.js';
import * as R from '../src/recipes.js';
import * as S from '../src/stacking.js';
import { migrateStack } from '../src/enchant.js';
import { HOOKS } from '../src/registry.js';
import { painterFor } from '../src/textures.js';
import { mulberry, seedFromString } from '../src/noise.js';
import { applyNames } from '../src/names.js';

R.finalizeRecipes(true); applyNames();   // the shown names (Spruce Planks), as the game's boot
const FIR = { wood: 'fir' };

test('fir planks are spruce-kind planks of fir wood: they stack with spruce planks', () => {
  assert.deepEqual(IP.aliasOf(B.fir_planks), { id: B.pine_planks, pr: FIR });
  const p = new Player({});
  p.give(B.pine_planks, 10); p.give(B.fir_planks, 11);
  const st = p.inv.filter(Boolean);
  assert.equal(st.length, 1, 'one stack'); assert.equal(st[0].id, B.pine_planks); assert.equal(st[0].n, 21);
  assert.deepEqual(IP.propRuns(st[0]), [{ pr: null, n: 10 }, { pr: FIR, n: 11 }]);
  assert.equal(IP.propName(st[0]), 'Spruce Planks', 'a mixed stack shows the kind');
  const lines = IP.propLines(st[0]).map(l => l.text);
  assert.ok(lines.some(t => /21 Spruce Planks \(10 spruce, 11 fir\)/.test(t)), lines.join(' | '));
  assert.ok(lines.some(t => /next: fir/.test(t)));
  const q = new Player({}); q.give(B.fir_planks, 4);
  assert.equal(IP.propName(q.inv[0]), 'Fir Planks', 'all fir: its own name');
});

test('an old save: a fir planks stack loads as spruce-kind of fir and joins', () => {
  const old = { id: B.fir_planks, n: 11 };
  migrateStack(old);
  assert.equal(old.id, B.pine_planks); assert.deepEqual(old.pr, FIR);
  assert.ok(R.gridUnit && old.id === B.pine_planks);
});

test('classic woods never merge with each other; only the look-alike table does', () => {
  for (const n of ['oak_planks', 'pine_planks', 'birch_planks', 'kapok_planks', 'acacia_planks', 'duskwood_planks', 'mangrove_planks', 'cherry_planks', 'frostbirch_planks', 'emberheart_planks', 'glimmerwood_planks', 'cane_planks'])
    assert.equal(IP.aliasOf(B[n]), null, n + ' stays its own kind');
  for (const w in IP.WOOD_LOOKS) assert.ok(IP.aliasOf(B[w + '_planks']), w);
  assert.equal(IP.aliasOf(B.beech_planks), null, 'beech looks greyer: its own');
});

test('crafting: the fir item is fir again in the grid; fir logs give fir planks that stack with spruce', () => {
  const unit = R.gridUnit({ id: B.pine_planks, n: 5, pr: FIR });
  assert.equal(unit.id, B.fir_planks); assert.equal(unit.pr, undefined, 'the wood is no property of what it makes');
  const out = R.craftResult([{ id: B.fir_log, n: 1 }, null, null, null], 2);
  assert.equal(out.id, B.pine_planks); assert.deepEqual(out.pr, FIR); assert.equal(out.n, 4);
  const sticks = R.craftResult([{ id: B.pine_planks, n: 1, pr: FIR }, null, { id: B.pine_planks, n: 1, pr: FIR }, null], 2);
  assert.equal(sticks.id, B.stick); assert.equal(sticks.pr, undefined, 'sticks do not carry "fir"');
});

test('placing: the block set is the item\'s own wood (the world keeps its fir)', () => {
  const h = HOOKS.place[0];
  const mixed = { id: B.pine_planks, n: 3, units: [{ ess: null, n: 1 }, { ess: null, n: 2, pr: FIR }], pr: FIR };
  assert.equal(h(null, { stack: mixed, place: B.pine_planks }), B.fir_planks, 'top item fir');
  assert.equal(h(null, { stack: { id: B.pine_planks, n: 1 }, place: B.pine_planks }), undefined, 'plain spruce untouched');
});

test('the pairs still look alike (mean RGB colour within 11 of each other): when the art makes one different, take it out', () => {
  const mean = (n) => { const img = new Uint8ClampedArray(1024).fill(255); painterFor(n)(img, mulberry(seedFromString(n)), 0); const m = [0, 0, 0]; for (let i = 0; i < 1024; i += 4) for (let c = 0; c < 3; c++) m[c] += img[i + c] / 256; return m; };
  for (const [w, to] of Object.entries(IP.WOOD_LOOKS)) {
    const a = mean(w + '_planks'), b = mean(to + '_planks'), d = Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
    assert.ok(d < 11, `${w} vs ${to}: ${d.toFixed(1)}`);
  }
});

test('every book is a book: the Book of Works, the Book of Law go in a book stack and stay single', () => {
  for (const n of ['book_of_works', 'law_book', 'book', 'enchanted_book', 'tome_lore', 'written_book', 'quill_book']) {
    assert.equal(S.familyOf(B[n]), 'books', n);
    assert.ok(S.bundleAccepts({ id: B.book_stack, n: 1, items: [] }, { id: B[n], n: 1 }), n + ' into a book stack');
  }
  assert.equal(ITEMS[B.book_of_works].maxStack, 1, 'a book is an individual (it was wrongly made 64 by the stack policy)');
  for (const n of ['book_stack', 'bookshelf', 'herbal_tea', 'scroll']) assert.notEqual(S.familyOf(B[n]), 'books', n);
});
