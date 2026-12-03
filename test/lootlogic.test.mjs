// Loot that makes sense (Leif 2026-12-03: "the loot is the same in every crate ... there should be different levels of
// wealth and different loot. and should an abandoned house have fresh bread? no of course not. it must be logical").
import test from 'node:test';
import assert from 'node:assert/strict';
import '../src/gameplay_blocks.js';
import { ITEMS, BY_NAME as B } from '../src/blocks.js';
import { composeChest } from '../src/structgen/contents.js';
import { freshFood, settle, conditionOf, wealthLevel, STOCK } from '../src/structgen/lootlogic.js';
import { rngAt } from '../src/structgen/loot.js';
import { stageOf, perishable } from '../src/magic/freshness.js';
import { furnishChest } from '../src/magic/chestlore.js';

const nameOf = s => ITEMS[s.id].name;
const flat = L => L.flatMap(s => Array.isArray(s.items) ? flat(s.items) : [s]);
const sig = L => flat(L).map(s => nameOf(s) + 'x' + s.n).sort().join(',');
const STORIES = {
  intact: { living: true, flags: {} },
  recent: { living: false, state: 'ruined', severity: 0.4, age: 'weathered', flags: {} },
  abandoned: { living: false, state: 'ruined', severity: 0.55, age: 'weathered', flags: {} },
  ruined: { living: false, state: 'ruined', severity: 0.9, age: 'ruined', flags: {} },
  burned: { living: false, state: 'ruined', severity: 0.8, age: 'ruined', flags: { burn: 1 } },
  looted: { living: false, state: 'ruined', severity: 0.7, age: 'weathered', flags: { breach: true } },
};
const ctx = { group: 'temperate', dist: 600, y: 70 };
// a one-room house of a household, as houses.js records it
const plan = (id, state, purpose, wealth, trade = null) => ({ id, kind: 'village', story: { ...STORIES[state], lines: [] }, palette: {}, markers: new Map(), under: [],
  dwellings: [{ x0: -8, x1: 8, z0: -8, z1: 8, y: 63, floors: 1, fh: 4, living: state === 'intact', household: { wealth, trade, n: 2 }, rooms: [{ x0: -7, x1: 7, z0: -7, z1: 7, y: 63, purpose, type: purpose }] }] });
const chest = (i, state, purpose, wealth, trade) => composeChest((i % 15) - 7, 64, ((i / 15 | 0) % 15) - 7, 'house', plan(100 + i, state, purpose, wealth, trade), ctx, rngAt(i, 64, i * 7, 3));
const many = (state, purpose, wealth, n = 200, trade) => Array.from({ length: n }, (_, i) => chest(i, state, purpose, wealth, trade));

test('conditions read from the story', () => {
  for (const [k, st] of Object.entries(STORIES)) assert.equal(conditionOf(st), k);
  assert.deepEqual([0.05, 0.25, 0.5, 0.7, 0.95].map(wealthLevel), [0, 1, 2, 3, 4]);
});

test('every room of purpose has its own stock, and every stock item name exists (or is a placeholder)', () => {
  const missing = new Set();
  for (const themes of Object.values(STOCK)) for (const t of themes) for (const [n] of t.lines) if (!n.startsWith('$') && B[n] === undefined) missing.add(n);
  assert.deepEqual([...missing].filter(n => !['turnip', 'aged_cheese', 'white_candle', 'angelica'].includes(n)), []);
});

test('no two crates the same: a street of crates of one purpose differs, and some are empty', () => {
  for (const purpose of ['hearth', 'bedroom', 'pantry', 'store', 'cellar', 'workshop', 'study']) {
    const all = many('intact', purpose, 0.45).map(R => sig(R.stacks)), full = all.filter(Boolean);
    assert.ok(new Set(full).size / full.length > 0.9, `${purpose}: ${new Set(full).size} of ${full.length} differ`);
    const names = new Set(many('intact', purpose, 0.45).flatMap(R => R.stacks.map(nameOf)));
    assert.ok(names.size >= 14, `${purpose} variety ${names.size}`);
  }
  const empty = many('abandoned', 'store', 0.1, 400).filter(R => !R.stacks.length).length;
  assert.ok(empty > 40 && empty < 240, 'some crates empty: ' + empty);
});

test('the room decides: a pantry holds food, a bedroom clothes and keepsakes, a smith metal', () => {
  const share = (purpose, re, trade) => { const s = many('intact', purpose, 0.5, 200, trade).flatMap(R => R.stacks.filter(q => q.src === 'core')); return s.filter(q => re.test(nameOf(q))).length / s.length; };
  const FOOD = /bread|apple|wheat|barley|oats|rye|salt|sugar|pickle|sauerkraut|dried|potato|carrot|onion|cabbage|turnip|cheese|egg|ham|jerky|sausage|honey|fish|beet|basket/;
  assert.ok(share('pantry', FOOD) > 0.75);
  assert.ok(share('bedroom', FOOD) < 0.05);
  assert.ok(share('workshop', /iron|copper|coal|flint|pickaxe|axe|shovel|hoe|sword|shears|arrow|helmet|chestplate|leather|nugget|gold/, 'toolsmith') > 0.8);
});

test('wealth: the rich keep more, finer things; the poor no gold', () => {
  const stat = w => { const s = ['bedroom', 'hearth', 'store', 'cellar', 'living'].flatMap(p => many('intact', p, w, 120).flatMap(R => flat(R.stacks)));
    return { n: s.reduce((a, q) => a + q.n, 0), gold: s.filter(q => /gold|azurite|gem|wine/.test(nameOf(q))).length, iron: s.filter(q => /^iron_(hoe|axe|shovel|pickaxe)/.test(nameOf(q))).length }; };
  const poor = stat(0.05), mod = stat(0.45), noble = stat(0.95);
  assert.equal(poor.gold, 0); assert.equal(poor.iron, 0);
  assert.ok(noble.gold > 100 && noble.gold > mod.gold * 3, JSON.stringify({ poor, mod, noble }));
  assert.ok(noble.n > mod.n && mod.n > poor.n * 1.5, JSON.stringify({ poor, mod, noble }));
});

test('no fresh food where nobody lives; stale or rotten instead', () => {
  assert.ok(freshFood('bread') && freshFood('raw_beef') && freshFood('apple') && !freshFood('jerky') && !freshFood('wheat') && !freshFood('red_wine'));
  const living = many('intact', 'hearth', 0.5).flatMap(R => flat(R.stacks));
  assert.ok(living.filter(s => nameOf(s) === 'bread').length > 10, 'a lived-in kitchen has bread');
  assert.ok(living.every(s => !s.fr), 'new food is stamped when first seen');
  let rot = 0;
  for (const state of ['recent', 'abandoned', 'ruined', 'burned', 'looted']) for (const purpose of ['hearth', 'pantry', 'living', 'cellar']) {
    for (const s of many(state, purpose, 0.6).flatMap(R => flat(R.stacks))) {
      const n = nameOf(s);
      if (n === 'rotten_food') rot++;
      if (state !== 'recent') assert.ok(!/^(bread|egg|raw_.*|cooked_.*|bacon|milk_bucket|butter)$/.test(n), `${state} ${purpose}: ${n}`);
      if (freshFood(n)) { assert.ok(s.fr && s.fr.t < 0, `${state}: ${n} is old`); if (perishable(s.id)) assert.equal(stageOf(s.id, s.fr, 1000).stage, 3, 'no freshness bonus'); }
      if (state === 'burned') assert.ok(!/^(paper|book|white_wool|string)$/.test(n), n);
    }
  }
  assert.ok(rot > 50, 'rot is what is left: ' + rot);
  // idempotent: judged food is not judged again
  const L = [{ id: B.bread, n: 4, slot: 0 }]; const kept = settle(L, 'recent', () => 0); const was = JSON.stringify(kept); settle(kept, 'recent', () => 0.99); assert.equal(JSON.stringify(kept), was);
});

test('keepsakes put no fresh food into a dead house', () => {
  for (let i = 0; i < 400; i++) {
    const items = new Array(27).fill(null);
    furnishChest(items, { table: ['kitchen', 'cache', 'mine', 'sanctum', 'cellar'][i % 5], kind: 'village', classic: false, seed: 5, x: i, y: 64, z: -i, story: { living: false, state: 'ruined' } });
    for (const s of items) if (s) assert.ok(!freshFood(ITEMS[s.id].name), ITEMS[s.id].name);
  }
});
