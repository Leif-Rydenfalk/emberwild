// Leif's enchanting and items rules (2026-11-28), one test per rule: classic names, special enchantments stack,
// crafted items still go on the table, power grows with play (never shown as a number), crafting enchants and
// inherits, stacks in crafting and smelting, bookshelves keep their books and place normally, the recipe book pulls
// from bundles, classic levels and golden food. node --test test/enchanting-rules.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import '../src/gameplay_blocks.js';
import { BY_NAME as B, ITEMS, BLOCKS } from '../src/blocks.js';
import * as R from '../src/recipes.js';
import * as EN from '../src/enchant.js';
import * as S from '../src/shelves.js';
import { Player } from '../src/player.js';

test('names: enchantments are called by their Minecraft names', () => {
  const want = { keen: 'Sharpness', gravebane: 'Smite', chitinbane: 'Bane of Arthropods', warding: 'Protection', emberward: 'Fire Protection',
    blastward: 'Blast Protection', shaftward: 'Projectile Protection', featherstep: 'Feather Falling', spoils: 'Looting', bounty: 'Fortune',
    gentlehand: 'Silk Touch', endurance: 'Unbreaking', rekindle: 'Mending', swiftdig: 'Efficiency', boundless: 'Infinity', clinging: 'Curse of Binding', fading: 'Curse of Vanishing' };
  for (const k in want) assert.equal(EN.ENCH_BY_KEY[k].name, want[k]);
  assert.equal(EN.enchantName('gravebane', 5), 'Smite V');
});

test('special enchantments stack: Smite and Bane with Sharpness, every Protection together (classic opposites stay)', () => {
  assert.ok(EN.canAdd({ id: B.iron_sword, ench: { keen: 5 } }, 'gravebane'));
  assert.ok(EN.canAdd({ id: B.iron_sword, ench: { keen: 5, gravebane: 5 } }, 'chitinbane'));
  assert.ok(EN.canAdd({ id: B.iron_chestplate, ench: { warding: 4, emberward: 4, blastward: 4 } }, 'shaftward'));
  assert.ok(EN.conflicts('gentlehand', 'bounty') && EN.conflicts('rekindle', 'boundless'));
  const r = EN.anvilCombine({ id: B.iron_sword, n: 1, ench: { keen: 5 } }, { id: B.enchanted_book, n: 1, ench: { gravebane: 5 } });
  assert.deepEqual(r.result.ench, { keen: 5, gravebane: 5 });
  // protection points add (classic EPF cap 20 = 80%)
  assert.ok(Math.abs(EN.protectionReduction([{ ench: { warding: 4, emberward: 4 } }], 'fire') - 0.48) < 1e-9);
});

test('a freshly crafted (even crafted-enchanted) item can still be enchanted at the table, once', () => {
  assert.ok(EN.canTable({ id: B.iron_sword, n: 1 }));
  const crafted = { id: B.iron_sword, n: 1, ench: { keen: 1 }, cench: { keen: 1 } };
  assert.ok(EN.canTable(crafted));
  const o = EN.rollEnchants(B.iron_sword, 15, 99).find(x => x.slot === 2);
  const done = EN.applyOffer(crafted, o);
  assert.ok(done.tabled && done.ench.keen >= 1); assert.ok(!EN.canTable(done), 'the table enchants once');
  assert.ok(!EN.canTable({ id: B.iron_sword, n: 1, ench: { keen: 2 } }), 'an old table-enchanted item stays as it was');
});

test('power grows with play: none at a bare table (classic), more with enchants made, levels and magic near', () => {
  assert.equal(EN.growthOf({}), 0);
  assert.equal(EN.growField(null, EN.growthOf({ level: 5 })), null, 'a small start changes nothing');
  const g = EN.growthOf({ enchants: 200, level: 50, magic: 80, pot: 0.5 });
  assert.ok(g > EN.growthOf({ enchants: 10, level: 10 }) && g <= 1);
  const sum = (f) => { let t = 0; for (let s = 1; s < 300; s++) for (const o of EN.rollEnchants(B.iron_sword, 15, s, f)) t += o.list.reduce((a, e) => a + e.lvl, 0); return t; };
  assert.ok(sum(EN.growField(null, g)) > sum(null), 'grown tables give stronger enchantments');
  assert.deepEqual(EN.rollEnchants(B.iron_sword, 15, 7, EN.growField(null, 0)), EN.rollEnchants(B.iron_sword, 15, 7), 'zero growth is exactly classic');
  assert.ok(EN.magicOf({ id: B.book_stack, n: 1, items: [{ id: B.enchanted_book, n: 1, ench: { keen: 3 } }, { id: B.enchanted_book, n: 2, ench: { warding: 2 } }] }) === 7);
});

test('no power numbers and no "... and more": the table speaks in words only', () => {
  for (const p of [0, 3, 8, 15]) for (const g of [0, 0.3, 0.9]) { const t = S.tableLore(p, p === 15 ? 0.4 : 0, g); assert.ok(t.length > 10); assert.ok(!/\d/.test(t), t); assert.ok(!/and more/.test(t)); }
  assert.notEqual(S.tableLore(0), S.tableLore(15));
});

test('crafting: enchanted inputs pass their enchantments on and cost a few levels; a powerful home enchants a stick', () => {
  const pl = (e) => ({ id: B.oak_planks, n: 1, ...(e ? { ench: e } : {}) });
  const sticks = R.craftResult([pl({ keen: 2 }), null, null, pl(), null, null, null, null, null], 3);
  assert.equal(sticks.id, B.stick); assert.equal(sticks.ench.keen, 2); assert.ok(sticks.cench.keen); assert.ok(sticks.craftCost >= 1 && sticks.craftCost <= 5);
  const stick = { id: B.stick, n: 1, ench: { keen: 2 }, cench: { keen: 1 } }, iron = { id: B.iron_ingot, n: 1 };
  const sword = R.craftResult([null, iron, null, null, iron, null, null, stick, null], 3);
  assert.equal(sword.id, B.iron_sword); assert.equal(sword.ench.keen, 2, 'the sword inherits the stick');
  let got = 0; for (let s = 0; s < 60; s++) { const st = EN.craftEnchant({ id: B.stick, n: 4 }, [], 1, { might: 1 }, s); if (st.ench) got++; }
  assert.ok(got > 20, 'a full-power home enchants most sticks');
  assert.equal(EN.craftEnchant({ id: B.stick, n: 4 }, [], 0.2, {}, 1).ench, undefined, 'a weak place does not');
  assert.equal(EN.craftEnchant({ id: B.bookshelf, n: 1 }, [{ id: B.enchanted_book, n: 1, ench: { keen: 3 } }], 1, {}, 1).ench, undefined, 'books go into shelves whole');
});

test('stacks in crafting: an enchanting table from a book stack takes one book from it', () => {
  const O = () => ({ id: B.obsidian, n: 1 }), D = () => ({ id: B.skycrystal, n: 1 });
  const bs = { id: B.book_stack, n: 1, items: [{ id: B.book, n: 1 }, { id: B.book, n: 2 }] };
  const grid = [null, bs, null, D(), O(), D(), O(), O(), O()];
  assert.equal(R.craftResult(grid, 3).id, B.arcane_table);
  const taken = R.consumeGrid(grid);
  assert.equal(taken.length, 7); assert.deepEqual(bs.items.map(x => x.n), [1, 1]); assert.equal(grid[1], bs, 'the stack stays in its slot');
  assert.equal(grid[4], null, 'plain inputs are used up');
});

test('smelting a bundle of ores: the top ore is smelted, one by one, each keeping its own record', () => {
  const ore = B.raw_iron ?? B.iron_ore, e = { v: 1, o: 'deep', t: 2, a: { dark: 0.02 } };
  const bag = { id: B.bundle ?? B.book_stack, n: 1, items: [{ id: ore, n: 2 }, { id: ore, n: 1, ess: e }] };
  const src = R.smeltSource(bag); assert.ok(src); assert.equal(src.st.ess, e, 'the top ore goes first');
  src.take(); assert.equal(bag.items.length, 1);
  assert.equal(R.smeltSource({ id: ore, n: 3 }).st.id, ore);
  assert.equal(R.smeltSource({ id: B.stick, n: 3 }), null);
});

test('bookshelves: crafted from enchanted books keep them; placing restores them; empty shelves place empty', () => {
  const P = () => ({ id: B.oak_planks, n: 1 }), eb = { id: B.enchanted_book, n: 1, ench: { keen: 3 } };
  assert.equal(R.craftResult([P(), P(), P(), eb, { id: B.book, n: 1 }, { id: B.book, n: 1 }, P(), P(), P()], 3).id, B.bookshelf);
  const books = S.shelfFromBooks([eb, { id: B.book, n: 1 }, { id: B.book, n: 1 }]);
  const bes = new Map(), game = { world: { dim: 0, get: () => B.bookshelf }, blockEntities: bes, beKey: (x, y, z) => `0:${x},${y},${z}`,
    blockEntity(x, y, z) { const k = this.beKey(x, y, z); if (!bes.has(k)) bes.set(k, { type: 'bookshelf', items: [] }); return bes.get(k); } };
  S.placedShelf(game, 0, 0, 0, { id: B.bookshelf, n: 1, books });
  assert.deepEqual(game.blockEntity(0, 0, 0).items[0].ench, { keen: 3 });
  S.placedShelf(game, 1, 0, 0, { id: B.bookshelf, n: 1, books: [] }); assert.equal(game.blockEntity(1, 0, 0).items.length, 0);
  S.placedShelf(game, 2, 0, 0, { id: B.bookshelf, n: 1 }); assert.equal(game.blockEntity(2, 0, 0).items[0].n, 3);
  assert.ok(S.bookValue(eb) > S.bookValue({ id: B.book, n: 1 }), 'an enchanted book weighs more at the table');
});

test('bookshelves open only with an empty hand or sneaking, so a held block places normally', () => {
  const d = BLOCKS[B.bookshelf]; assert.ok(d.onUse && d.sneakUse);
  let opened = 0; const game = { player: { sneak: false }, ui: { chestScreen: () => { opened++; } }, blockEntity: () => ({ items: [], filled: true }), world: { get: () => B.bookshelf } };
  assert.equal(d.onUse({ x: 0, y: 0, z: 0, game, stack: { id: B.bookshelf, n: 1 } }), false, 'holding a shelf: place');
  assert.equal(d.onUse({ x: 0, y: 0, z: 0, game, stack: null }), true); assert.equal(opened, 1);
  game.player.sneak = true; assert.equal(d.onUse({ x: 0, y: 0, z: 0, game, stack: { id: B.stone, n: 1 } }), true); assert.equal(opened, 2);
});

test('the recipe book pulls ingredients out of bundles, each keeping its data', () => {
  const p = new Player({ ui: null, audio: { play() {} } });
  const e = { v: 1, o: 'cave', t: 1, a: { dark: 0.01 } };
  p.inv[3] = { id: B.book_stack, n: 1, items: [{ id: B.book, n: 1 }, { id: B.paper, n: 2, ess: e }] };
  const u = p.takeOne(B.paper); assert.equal(u.id, B.paper); assert.deepEqual(u.ess, e); assert.equal(p.inv[3].items[1].n, 1);
  assert.equal(p.takeOne(B.book).id, B.book); assert.equal(p.takeOne(B.stick), null);
});

test('experience levels are classic: points per level, spending keeps the bar share', () => {
  assert.deepEqual([0, 15, 16, 30, 31].map(EN.xpNeed), [7, 37, 42, 112, 121]);
  assert.equal(EN.totalXpFor(30), 1395);
  const p = new Player({ ui: null, audio: { play() {} } }); p.level = 30; p.xp = 56;   // half of 112
  p.spendLevels(3); assert.equal(p.level, 27); assert.equal(p.xp, Math.floor(0.5 * p.xpNeed()));
});

test('golden food gives classic effects', () => {
  const ga = ITEMS[B.golden_apple], ega = ITEMS[B.enchanted_golden_apple];
  assert.equal(ga.food, 4); assert.deepEqual(ga.eatFx, [['mend', 2, 100, 1]]);   // + Absorption I 2 min (content/alchemy.js eat event)
  assert.equal(ega.food, 4); assert.ok(ega.regen);
  assert.deepEqual(ega.eatFx, [['mend', 2, 400, 1], ['absorption', 4, 2400, 1], ['ward', 1, 6000, 1], ['fire_ward', 1, 6000, 1]]);
  assert.equal(ITEMS[B.golden_carrot].food, 6); assert.equal(ITEMS[B.golden_carrot].sat, 1.2);
});
