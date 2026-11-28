// Enchanting, classic rules on our names: bookshelf ring, offer levels, selection, exclusions, anvil and grindstone
// math, xp curve and migration of old keys. node --test test/enchant.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import '../src/recipes.js';
import { BY_NAME as B, ITEMS } from '../src/blocks.js';
import { mulberry } from '../src/noise.js';
import * as EN from '../src/enchant.js';
import { ASPECTS } from '../src/magic/aspects.js';

const { ENCHANTS, ENCH_BY_KEY, conflicts } = EN;

test('bookshelves: classic ring, two high, needs open space between, capped at 15', () => {
  const blocks = new Map(), SH = 1, ST = 2;
  const get = (x, y, z) => blocks.get(`${x},${y},${z}`) || 0;
  const set = (x, y, z, id) => blocks.set(`${x},${y},${z}`, id);
  const count = () => EN.countBookshelves(get, 0, 0, 0, id => id === SH);
  assert.equal(EN.SHELF_OFFSETS.length, 32);
  set(2, 0, 0, SH); assert.equal(count(), 1);
  set(2, 1, 0, SH); assert.equal(count(), 2, 'one block above counts');
  set(2, 2, 0, SH); assert.equal(count(), 2, 'two above does not');
  set(3, 0, 0, SH); set(1, 0, 1, SH); assert.equal(count(), 2, 'three away and adjacent ring do not count');
  set(1, 0, 0, ST); assert.equal(count(), 1, 'a block between hides the low shelf');
  blocks.clear();
  for (const [dx, dy, dz] of EN.SHELF_OFFSETS) set(dx, dy, dz, SH);
  assert.equal(count(), 15, 'full ring caps at 15');
  // the corner shelf at (2,0,2) looks through (1,0,1)
  blocks.clear(); set(2, 0, 2, SH); assert.equal(count(), 1); set(1, 0, 1, ST); assert.equal(count(), 0);
  // the classic 15 setup: 8 + 7 in a ring
  blocks.clear(); let n = 0;
  for (const [dx, dy, dz] of EN.SHELF_OFFSETS) if (dy === 0 || n < 15) { set(dx, dy, dz, SH); n++; }
  assert.equal(count(), 15);
});

test('offer levels stay in the classic ranges over many seeds', () => {
  for (const b of [0, 1, 4, 8, 10, 15, 20]) {
    const bb = Math.min(15, b);
    for (let s = 0; s < 400; s++) {
      const r = mulberry(s * 7919 + b);
      const [t, m, w] = [0, 1, 2].map(k => EN.offerLevel(r, k, b));
      const maxBase = 8 + (bb >> 1) + bb;
      assert.ok(t >= 1 && t <= Math.max(1, Math.floor(maxBase / 3)), `top ${t} b${b}`);
      assert.ok(m >= Math.floor((1 + (bb >> 1)) * 2 / 3) + 1 && m <= Math.floor(maxBase * 2 / 3) + 1, `mid ${m} b${b}`);
      assert.ok(w >= Math.max(1 + (bb >> 1), bb * 2) && w <= Math.max(maxBase, bb * 2), `bottom ${w} b${b}`);
    }
  }
  // 15 shelves: bottom is always 30; 0 shelves: bottom never above 8
  for (let s = 0; s < 300; s++) {
    const o = EN.rollEnchants(B.iron_sword, 15, s);
    assert.equal(o.find(x => x.slot === 2).level, 30);
    for (const x of EN.rollEnchants(B.iron_sword, 0, s)) assert.ok(x.level <= 8);
  }
});

test('offers: seed fixes them, costs 1/2/3, only fitting non-treasure enchantments, no conflicts, max levels', () => {
  assert.deepEqual(EN.rollEnchants(B.iron_pickaxe, 12, 77), EN.rollEnchants(B.iron_pickaxe, 12, 77), 'same seed, same offers');
  let differs = 0;
  for (let s = 0; s < 50; s++) if (JSON.stringify(EN.rollEnchants(B.iron_pickaxe, 12, s)) !== JSON.stringify(EN.rollEnchants(B.iron_pickaxe, 12, EN.nextSeed(s)))) differs++;
  assert.ok(differs > 40, 'enchanting (next seed) changes the offers');
  let multi = 0, books = 0;
  const items = [B.iron_sword, B.wooden_pickaxe, B.stone_axe, B.skycrystal_shovel, B.iron_helmet, B.iron_boots, B.skycrystal_chestplate, B.bow, B.fishing_rod, B.book, B.leather_boots, B.embersteel_sword].filter(Boolean);
  for (const id of items) for (let s = 0; s < 300; s++) for (const o of EN.rollEnchants(id, 15, s * 13 + id)) {
    assert.equal(o.cost, o.slot + 1);
    assert.ok(o.list.length >= 1);
    assert.ok(o.list.some(e => e.key === o.hint.key && e.lvl === o.hint.lvl), 'hint is one of the real enchantments');
    if (o.list.length > 1) multi++;
    for (const e of o.list) {
      const E = ENCH_BY_KEY[e.key];
      assert.ok(!E.treasure, 'no treasure from the table: ' + e.key);
      assert.ok(e.lvl >= 1 && e.lvl <= E.max, `${e.key} ${e.lvl} within max`);
      if (ITEMS[id].name !== 'book') assert.ok(E.table(ITEMS[id]), `${e.key} fits ${ITEMS[id].name}`);
      else books++;
    }
    for (let i = 0; i < o.list.length; i++) for (let j = i + 1; j < o.list.length; j++) {
      assert.notEqual(o.list[i].key, o.list[j].key); assert.ok(!conflicts(o.list[i].key, o.list[j].key), 'conflict in one offer');
    }
  }
  assert.ok(multi > 100, 'extra enchantments come by the halving chance: ' + multi);
  assert.ok(books > 0);
  // books can get enchantments of every kind
  const seen = new Set();
  for (let s = 0; s < 3000; s++) for (const o of EN.rollEnchants(B.book, 15, s)) for (const e of o.list) seen.add(e.key);
  for (const e of ENCHANTS) if (!e.treasure) assert.ok(seen.has(e.key), 'book never offered ' + e.key);
  // unenchantable things get nothing
  assert.deepEqual(EN.rollEnchants(B.stick, 15, 1), []);
  assert.deepEqual(EN.rollEnchants(B.shears, 15, 1), []);
});

test('enchantability follows the classic materials', () => {
  const e = n => EN.enchantability(ITEMS[B[n]]);
  assert.equal(e('wooden_sword'), 15); assert.equal(e('stone_sword'), 5); assert.equal(e('iron_sword'), 14);
  assert.equal(e('skycrystal_sword'), 10); assert.equal(e('embersteel_sword'), 15);
  assert.equal(e('iron_helmet'), 9); assert.equal(e('skycrystal_helmet'), 10); assert.equal(e('leather_boots'), 15); assert.equal(e('chain_boots'), 12);
  assert.equal(e('book'), 1); assert.equal(e('bow'), 1); assert.equal(e('fishing_rod'), 1); assert.equal(e('stick'), 0);
  // higher enchantability -> more enchantments on average (stone 5 vs wooden 15 at level 30)
  const avg = id => { let t = 0; for (let s = 0; s < 2000; s++) t += EN.selectEnchants(mulberry(s), ITEMS[id], 30).length; return t / 2000; };
  assert.ok(avg(B.wooden_pickaxe) > avg(B.stone_pickaxe));
});

test('compatibility: classic exclusions', () => {
  for (const [a, b] of [['gentlehand', 'bounty'], ['boundless', 'rekindle'], ['tidestride', 'rimewalk'], ['homing', 'undertow'],
    ['undertow', 'stormcall'], ['triadshot', 'skewer']]) { assert.ok(conflicts(a, b), a + ' x ' + b); assert.ok(conflicts(b, a)); }
  for (const [a, b] of [['keen', 'spoils'], ['warding', 'featherstep'], ['homing', 'stormcall'], ['swiftdig', 'bounty'], ['endurance', 'rekindle'], ['keen', 'keen']])
    assert.ok(!conflicts(a, b), a + ' + ' + b);
  // Leif: special enchantments stack ("it's magic, it shouldn't be limited")
  for (const [a, b] of [['keen', 'gravebane'], ['keen', 'chitinbane'], ['gravebane', 'chitinbane'], ['warding', 'emberward'], ['warding', 'blastward'], ['warding', 'shaftward'], ['emberward', 'shaftward']])
    assert.ok(!conflicts(a, b), a + ' + ' + b + ' stack');
  assert.ok(EN.canAdd({ id: B.iron_sword, ench: { keen: 1 } }, 'gravebane'), 'Smite goes on a Sharpness sword');
  assert.ok(EN.canAdd({ id: B.iron_chestplate, ench: { warding: 4 } }, 'emberward'));
  assert.ok(EN.canAdd({ id: B.iron_sword, ench: { keen: 1 } }, 'spoils'));
  assert.ok(!EN.canAdd({ id: B.iron_sword }, 'featherstep'));
  assert.ok(EN.canAdd({ id: B.iron_axe }, 'keen'), 'axes take damage kinds at the anvil');
  assert.ok(!ENCH_BY_KEY.keen.table(ITEMS[B.iron_axe]), 'but not at the table');
});

test('every enchantment has a role, an aspect from the shared vocabulary and sane costs', () => {
  const roles = new Set(Object.values(EN.CLASSIC));
  for (const e of ENCHANTS) {
    assert.ok(roles.has(e.key), 'classic role for ' + e.key);
    assert.ok(e.aspects.length >= 1, 'aspect for ' + e.key);
    for (const a of e.aspects) assert.ok(ASPECTS[a], `${e.key} -> ${a}`);
    assert.ok(e.min(1) <= e.maxc(1), e.key);
    assert.ok([1, 2, 5, 10].includes(e.weight));
  }
  assert.equal(Object.keys(EN.CLASSIC).length, ENCHANTS.length);
});

test('anvil: classic cost math', () => {
  const book = ench => ({ id: B.enchanted_book, n: 1, ench });
  // same level combines to +1; common enchant from a book costs 1/level
  let r = EN.anvilCombine({ id: B.iron_sword, n: 1, ench: { keen: 2 } }, book({ keen: 2 }));
  assert.equal(r.result.ench.keen, 3); assert.equal(r.cost, 3); assert.equal(r.result.work, 1);
  // two swords: item multiplier, not halved
  r = EN.anvilCombine({ id: B.iron_sword, n: 1, ench: { keen: 2 } }, { id: B.iron_sword, n: 1, ench: { keen: 2 } });
  assert.equal(r.cost, 3, 'common x1 from an item too');
  r = EN.anvilCombine({ id: B.iron_sword, n: 1 }, { id: B.iron_sword, n: 1, ench: { spoils: 3 } });
  assert.equal(r.cost, 12, 'rare (weight 2) from an item: 4 x 3');
  r = EN.anvilCombine({ id: B.iron_sword, n: 1 }, book({ spoils: 3 }));
  assert.equal(r.cost, 6, 'rare from a book: halved to 2 x 3');
  r = EN.anvilCombine({ id: B.iron_pickaxe, n: 1 }, book({ gentlehand: 1 }));
  assert.equal(r.cost, 4, 'very rare from a book: 8/2 x 1');
  // max level holds
  r = EN.anvilCombine({ id: B.iron_sword, n: 1, ench: { keen: 5 } }, book({ keen: 5 }));
  assert.equal(r, null, 'already at max: nothing changes');
  // prior work penalty doubles: 2^work - 1 from both sides
  r = EN.anvilCombine({ id: B.iron_sword, n: 1, work: 3 }, { ...book({ keen: 1 }), work: 2 });
  assert.equal(r.cost, 1 + 7 + 3); assert.equal(r.result.work, 4);
  // too expensive at 40 in survival, not in creative
  r = EN.anvilCombine({ id: B.iron_sword, n: 1, work: 5, ench: { keen: 4 } }, book({ keen: 4, spoils: 3 }));
  assert.ok(r.cost >= 40 && r.tooExpensive); assert.ok(!EN.anvilCombine({ id: B.iron_sword, n: 1, work: 5, ench: { keen: 4 } }, book({ keen: 4, spoils: 3 }), undefined, true).tooExpensive);
  // rename alone costs 1 + penalty, never shows too expensive, and adds no work
  r = EN.anvilCombine({ id: B.iron_sword, n: 1, work: 6 }, null, 'Bite');
  assert.equal(r.cost, 39); assert.ok(!r.tooExpensive); assert.equal(r.result.work, 6); assert.equal(r.result.name, 'Bite');
  // material repair: a quarter per unit, 1 level each
  const dur = ITEMS[B.iron_pickaxe].durability;
  r = EN.anvilCombine({ id: B.iron_pickaxe, n: 1, dmg: dur - 1 }, { id: B.iron_ingot, n: 10 });
  assert.equal(r.use, 5, 'the last unit mends the rest'); assert.equal(r.cost, 5); assert.equal(r.result.dmg, 0);
  r = EN.anvilCombine({ id: B.iron_pickaxe, n: 1, dmg: dur - 1 }, { id: B.iron_ingot, n: 2 }); assert.equal(r.use, 2); assert.equal(r.result.dmg, dur - 1 - 2 * Math.floor(dur / 4));
  assert.equal(EN.anvilCombine({ id: B.iron_pickaxe, n: 1 }, { id: B.iron_ingot, n: 3 }), null, 'nothing to repair');
  assert.equal(EN.anvilCombine({ id: B.wooden_pickaxe, n: 1, dmg: 30 }, { id: B.oak_planks, n: 1 }).use, 1);
  // item + item repair: both durabilities + 12%, +2
  r = EN.anvilCombine({ id: B.iron_pickaxe, n: 1, dmg: 200 }, { id: B.iron_pickaxe, n: 1, dmg: 200 });
  assert.equal(r.result.dmg, Math.max(0, dur - ((dur - 200) * 2 + Math.floor(dur * 12 / 100)))); assert.equal(r.cost, 2);
  // incompatible enchantments: +1 each and dropped; all incompatible -> no result
  r = EN.anvilCombine({ id: B.iron_pickaxe, n: 1, ench: { gentlehand: 1 } }, book({ bounty: 2, endurance: 2 }));
  assert.equal(r.result.ench.bounty, undefined); assert.equal(r.cost, 1 + 1 * 2);
  assert.equal(EN.anvilCombine({ id: B.iron_pickaxe, n: 1, ench: { gentlehand: 1 } }, book({ bounty: 2 })), null);
  // Leif: special enchantments stack: Smite from a book onto a Sharpness sword (uncommon x2 halved = 1 per level)
  r = EN.anvilCombine({ id: B.iron_sword, n: 1, ench: { keen: 3 } }, book({ gravebane: 4, spoils: 2 }));
  assert.equal(r.result.ench.gravebane, 4); assert.equal(r.result.ench.keen, 3); assert.equal(r.cost, 4 + 2 * 2);
  // books merge into books at book rates
  r = EN.anvilCombine(book({ warding: 3 }), book({ warding: 3, featherstep: 1 }));
  assert.deepEqual(r.result.ench, { warding: 4, featherstep: 1 });
  assert.equal(EN.anvilMult('keen'), 1); assert.equal(EN.anvilMult('thrust'), 2); assert.equal(EN.anvilMult('flame'), 4); assert.equal(EN.anvilMult('bramblehide'), 8);
  assert.equal(EN.anvilMult('bramblehide', true), 4); assert.equal(EN.anvilMult('keen', true), 1);
});

test('grindstone: strips all but curses, refunds half to full of the minimum levels, merges two', () => {
  const r0 = () => 0, r1 = () => 0.999;
  const st = { id: B.iron_helmet, n: 1, ench: { warding: 4, gills: 2, clinging: 1 }, work: 3 };
  const t = ENCH_BY_KEY.warding.min(4) + ENCH_BY_KEY.gills.min(2), h = Math.ceil(t / 2);
  const lo = EN.grind(st, null, r0), hi = EN.grind(st, null, r1);
  assert.deepEqual(lo.result.ench, { clinging: 1 }); assert.equal(lo.result.work, 1);
  assert.equal(lo.xp, h); assert.equal(hi.xp, h + h - 1);
  const b = EN.grind({ id: B.enchanted_book, n: 1, ench: { keen: 5 } }, null, r0);
  assert.equal(b.result.id, B.book); assert.equal(b.result.ench, undefined);
  assert.equal(EN.grind({ id: B.iron_helmet, n: 1, ench: { clinging: 1 } }), null, 'only a curse: nothing to take');
  const dur = ITEMS[B.iron_sword].durability;
  const m = EN.grind({ id: B.iron_sword, n: 1, dmg: 200 }, { id: B.iron_sword, n: 1, dmg: 200, ench: { fading: 1 } }, r0);
  assert.equal(m.result.dmg, Math.max(0, dur - ((dur - 200) * 2 + Math.floor(dur * 5 / 100)))); assert.deepEqual(m.result.ench, { fading: 1 });
  assert.equal(EN.grind({ id: B.iron_sword, n: 1 }, { id: B.iron_axe, n: 1 }), null, 'different items do not merge');
});

test('migration: old and classic keys translate, current keys stay, unknown kept', () => {
  assert.deepEqual(EN.migrateEnch({ lure: 2, luck: 1 }), { lurecall: 2, deepluck: 1 });
  assert.deepEqual(EN.migrateEnch({ sharpness: 3, mending: 1, keen: 1 }), { keen: 3, rekindle: 1 });
  assert.deepEqual(EN.migrateEnch({ power: 4, flame: 1, swiftdig: 5 }), { power: 4, flame: 1, swiftdig: 5 });
  assert.deepEqual(EN.migrateEnch({ mod_glow: 2 }), { mod_glow: 2 });
  const st = { id: B.fishing_rod, n: 1, ench: { lure: 3 } }; EN.migrateStack(st); assert.deepEqual(st.ench, { lurecall: 3 });
  for (const to of Object.values(EN.ENCH_RENAMES)) assert.ok(ENCH_BY_KEY[to], 'rename target exists: ' + to);
  // old keys on the anvil are read through the migration
  const r = EN.anvilCombine({ id: B.fishing_rod, n: 1, ench: { lure: 2 } }, { id: B.enchanted_book, n: 1, ench: { lurecall: 2 } });
  assert.deepEqual(r.result.ench, { lurecall: 3 });
});

test('xp: classic level curve and orb values', () => {
  assert.equal(EN.xpNeed(0), 7); assert.equal(EN.xpNeed(15), 37); assert.equal(EN.xpNeed(16), 42); assert.equal(EN.xpNeed(30), 112); assert.equal(EN.xpNeed(31), 121);
  assert.equal(EN.totalXpFor(16), 352); assert.equal(EN.totalXpFor(31), 1507); assert.equal(EN.totalXpFor(30), 1395);
  for (let s = 0; s < 50; s++) { const r = mulberry(s); const b = EN.breedXp(r); assert.ok(b >= 1 && b <= 7); }
  assert.equal(EN.killXp({ hostile: true }, 0), 5); assert.equal(EN.killXp({ xp: 50 }), 50);
  assert.equal(EN.smeltXp('gold_ingot', 3), 3);
});

test('applying an offer: books become enchanted books, seed steps', () => {
  const [o] = EN.rollEnchants(B.book, 15, 5);
  const out = EN.applyOffer({ id: B.book, n: 1 }, o, B.enchanted_book);
  assert.equal(out.id, B.enchanted_book); assert.deepEqual(out.ench, o.ench);
  assert.notEqual(EN.nextSeed(5), 5); assert.ok(EN.nextSeed(5) >= 0);
  assert.ok(EN.protectionReduction([{ ench: { warding: 4 } }, { ench: { warding: 4 } }, { ench: { warding: 4 } }, { ench: { featherstep: 4, warding: 4 } }], 'fall') <= 0.8);
  assert.equal(EN.protectionReduction([{ ench: { emberward: 4 } }], 'fire'), 0.32);
});
