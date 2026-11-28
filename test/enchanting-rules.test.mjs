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

// ---------------------------------------------------------------- round 2: classic stats and RNG, table-driven
const seq = (...v) => { let i = 0; return () => v[i++ % v.length]; };   // a scripted random stream
const rn = (k, n) => (k + 0.5) / n;                                     // a draw that makes rand(n) return k

test('classic enchantability per material (Java ArmorMaterials / Tiers)', () => {
  const T = { wooden_sword: 15, stone_sword: 5, iron_sword: 14, golden_sword: 22, skycrystal_sword: 10, embersteel_sword: 15,
    leather_helmet: 15, chain_helmet: 12, iron_helmet: 9, golden_helmet: 25, skycrystal_helmet: 10, embersteel_helmet: 15, book: 1, bow: 1, fishing_rod: 1, shears: 0 };
  for (const [n, v] of Object.entries(T)) if (B[n] !== undefined) assert.equal(EN.enchantability(ITEMS[B[n]]), v, n);
});

test('classic bookshelf offer levels: base = rand(8) + 1 + b/2 + rand(b + 1); slots base/3 (min 1), base*2/3 + 1, max(base, 2b)', () => {
  const rows = [[15, 7, 15, [10, 21, 30]], [15, 0, 0, [2, 6, 30]], [0, 0, 0, [1, 1, 1]], [0, 7, 0, [2, 6, 8]], [8, 3, 4, [4, 9, 16]]];
  for (const [b, k8, kb, want] of rows) {
    const got = [0, 1, 2].map(s => EN.offerLevel(seq(rn(k8, 8), rn(kb, b + 1)), s, b));
    assert.deepEqual(got, want, `b=${b}`);
  }
  assert.equal(EN.offerLevel(seq(0.99, 0.99), 2, 40), 30, 'capped at 15 shelves');
});

test('classic modified level: + 1 + rand(e/4 + 1) twice, then x (1 + (U + U - 1) x 0.15), rounded, at least 1', () => {
  // iron sword (14): rand(4) twice; level 30 + 1 + 3 + 3 = 37; f = (1 + 1 - 1) * 0.15 -> 37 * 1.15 = 42.55 -> 43
  const d = ITEMS[B.iron_sword];
  const r = seq(rn(3, 4), rn(3, 4), 0.999999, 0.999999, 0);
  const avail = EN.available(d, 43).map(x => x.key);
  assert.ok(avail.includes('keen'));
  const pick = EN.selectEnchants(r, d, 30); assert.ok(pick.length >= 1);
  // the window: Sharpness V needs 45..65, IV 34..54: at 43 the highest fitting level is IV
  assert.equal(EN.available(d, 43).find(x => x.key === 'keen').lvl, 4);
  assert.equal(EN.available(d, 45).find(x => x.key === 'keen').lvl, 5);
});

test('classic weights and level windows (Java Enchantment min/max cost)', () => {
  const W = { warding: 10, emberward: 5, featherstep: 5, blastward: 2, shaftward: 5, gills: 2, tidehand: 2, bramblehide: 1, tidestride: 2, rimewalk: 2, clinging: 1,
    keen: 10, gravebane: 5, chitinbane: 5, thrust: 5, flamebrand: 2, spoils: 2, widearc: 2, swiftdig: 10, gentlehand: 1, endurance: 5, bounty: 2,
    power: 10, recoil: 2, flame: 2, boundless: 1, deepluck: 2, lurecall: 2, homing: 5, harpoon: 2, undertow: 2, stormcall: 1, triadshot: 2, quickdraw: 5, skewer: 10, rekindle: 2, fading: 1 };
  for (const [k, w] of Object.entries(W)) assert.equal(EN.ENCH_BY_KEY[k].weight, w, k);
  const M = [['warding', 4, 34, 45], ['keen', 5, 45, 65], ['gravebane', 5, 37, 57], ['swiftdig', 5, 41, 91], ['gentlehand', 1, 15, 61], ['endurance', 3, 21, 81],
    ['bounty', 3, 33, 81], ['power', 5, 41, 56], ['recoil', 2, 32, 57], ['thrust', 2, 25, 71], ['flamebrand', 2, 30, 71], ['spoils', 3, 33, 81], ['featherstep', 4, 23, 29],
    ['gills', 3, 30, 60], ['tidestride', 3, 30, 45], ['rekindle', 1, 25, 75], ['homing', 3, 26, 50], ['skewer', 4, 31, 50], ['quickdraw', 3, 52, 50], ['harpoon', 5, 33, 53]];
  for (const [k, l, mn, mx] of M) { const e = EN.ENCH_BY_KEY[k]; assert.equal(e.min(l), mn, k + ' min'); assert.equal(e.maxc(l), mx, k + ' max'); }
});

test('classic extra enchantments: another while rand(50) <= level, the level halving each time', () => {
  const d = ITEMS[B.iron_pickaxe];
  // modified level: rand(4)=0 twice -> 30 + 1 = 31; f = 0 (U+U-1 = 0) -> 31
  // first pick, then rand(50) = 31 (<= 31: yes), pick, level 15, rand(50) = 16 (> 15: stop)
  const r = seq(rn(0, 4), rn(0, 4), 0.5, 0.5, 0.01, rn(31, 50), 0.01, rn(16, 50));
  assert.equal(EN.selectEnchants(r, d, 30).length, 2);
  const r2 = seq(rn(0, 4), rn(0, 4), 0.5, 0.5, 0.01, rn(32, 50));
  assert.equal(EN.selectEnchants(r2, d, 30).length, 1, 'rand(50) = 32 > 31: one only');
});

test('classic anvil: rename-only is capped at 39, prior work 2^n - 1 from both sides, repair by material a quarter each', () => {
  const r = EN.anvilCombine({ id: B.iron_sword, n: 1, work: 6 }, null, 'Old Friend');
  assert.equal(r.cost, 39); assert.equal(r.result.work, 6, 'a rename alone adds no prior work');
  assert.deepEqual([0, 1, 2, 3, 4, 5].map(EN.workPenalty), [0, 1, 3, 7, 15, 31]);
  const dur = ITEMS[B.iron_pickaxe].durability, q = Math.floor(dur / 4);
  const m = EN.anvilCombine({ id: B.iron_pickaxe, n: 1, dmg: 3 * q }, { id: B.iron_ingot, n: 5 });
  assert.equal(m.use, 3); assert.equal(m.cost, 3); assert.equal(m.result.dmg, 0);
});

test('classic grindstone: refund ceil(sum of min costs / 2) + rand of that, curses stay, prior work = curse count', () => {
  const g = EN.grind({ id: B.iron_sword, n: 1, ench: { keen: 5, endurance: 3, clinging: 1 } }, null, () => 0);
  assert.equal(g.xp, Math.ceil((45 + 21) / 2)); assert.deepEqual(g.result.ench, { clinging: 1 }); assert.equal(g.result.work, 1);
  assert.equal(EN.grind({ id: B.iron_sword, n: 1, ench: { keen: 5, endurance: 3 } }, null, () => 0.9999).xp, 33 + 32);
});

test('classic Looting and Fortune', () => {
  assert.equal(EN.mobDropCount(1, 3, 1, 0, seq(0, 0)), 1); assert.equal(EN.mobDropCount(1, 3, 1, 3, seq(0, 0.99, 0.99)), 3 + 3);
  assert.equal(EN.lootingExtra(3, () => 0.5), 2); assert.equal(EN.lootingExtra(0, () => 0.9), 0);
  assert.equal(EN.lootingChance(0.025, 3), 0.055); assert.equal(EN.gearDropChance(3), 0.115);
  assert.equal(EN.mobDropCount(1, 1, 0.025, 0, seq(0.03)), 0, 'a rare drop misses without Looting');
  assert.equal(EN.mobDropCount(1, 1, 0.025, 1, seq(0.03, 0, 0)), 1, 'and hits with Looting I (3.5%)');
  // ore_drops: x (max(0, rand(F + 2) - 1) + 1): Fortune III gives x1 (rand 0 or 1), x2, x3, x4
  assert.deepEqual([0, 1, 2, 3, 4].map(k => EN.fortuneOre(1, 3, () => rn(k, 5))), [1, 1, 2, 3, 4]);
  assert.equal(EN.fortuneUniform(4, 3, () => 0.99), 7);
  assert.equal(EN.fortuneCrop(0, 3, () => 0.1), 6); assert.equal(EN.fortuneCrop(0, 0, () => 0.9), 0);
});

test('classic mob equipment: regional difficulty, the special multiplier and enchanted gear', () => {
  assert.equal(EN.regionalDifficulty(2, 0), 1.5); assert.equal(EN.specialMultiplier(1.5), 0, 'a fresh normal world: no armour');
  assert.equal(EN.specialMultiplier(EN.regionalDifficulty(3, 1e9, 1e9, 1)), 1);
  assert.equal(EN.specialMultiplier(EN.regionalDifficulty(2, 1e9, 0, 1)), 0.25);
  assert.equal(EN.regionalDifficulty(0, 1e9), 0);
  const sw = EN.mobGearEnchant({ id: B.iron_sword, n: 1 }, 1, true, seq(0.1, 0.5, 0.3, 0.5, 0.5, 0.2, 0.9));
  assert.ok(sw.ench && Object.keys(sw.ench).length >= 1);
  assert.equal(EN.mobGearEnchant({ id: B.iron_sword, n: 1 }, 1, true, () => 0.3).ench, undefined, 'a weapon: 25%');
  assert.equal(EN.mobGearEnchant({ id: B.iron_helmet, n: 1 }, 0, false, () => 0).ench, undefined);
});

test('classic XP: per level, totals, kills, orbs, death drop, smelting', async () => {
  assert.deepEqual([352, 1507, 2920], [16, 31, 40].map(EN.totalXpFor));
  for (let l = 0; l < 60; l++) assert.equal(EN.xpNeed(l), l < 16 ? 2 * l + 7 : l < 31 ? 5 * l - 38 : 9 * l - 158);
  assert.equal(EN.killXp({ hostile: true, xp: 5 }, 2, () => 0), 7); assert.equal(EN.killXp({ hostile: true }, 0), 5);
  assert.equal(EN.killXp({ hostile: true, xp: 5 }, 1, () => 0.99), 8);
  for (let k = 0; k < 3; k++) assert.equal(EN.killXp({ xp: 2 }, 0, () => rn(k, 3)), 1 + k, 'animals 1-3');
  assert.equal(EN.killXp({ hostile: true, xp: 0 }, 3), 0, 'no reward, no gear bonus');
  assert.equal(EN.killXp({ xpRange: [3, 3] }), 3);
  assert.equal(EN.breedXp(() => 0.99), 7); assert.equal(EN.fishXp(() => 0.99), 6); assert.equal(EN.fishXp(() => 0), 1);
  const { splitXp } = await import('../src/xporbs.js'); assert.deepEqual(splitXp(100), [73, 17, 7, 3]); assert.deepEqual(splitXp(2500), [2477, 17, 3, 3]);
  const { deathOutcome } = await import('../src/rules.js');
  assert.equal(deathOutcome({ level: 5, inv: [], armor: [] }, { get: () => false }).xp, 35); assert.equal(deathOutcome({ level: 40, inv: [], armor: [] }, { get: () => false }).xp, 100);
  assert.equal(EN.smeltXp('iron_ingot', 10, () => 0.99), 7); assert.equal(EN.smeltXp('gold_ingot', 3), 3); assert.equal(EN.smeltXp('coal', 1, () => 0.05), 1);
  // Mending: 2 durability per point, half the repaired amount (rounded down) is used
  const m = { id: B.iron_pickaxe, dmg: 1, ench: { rekindle: 1 } }; assert.equal(EN.mendWithXp(m, 1), 1); assert.equal(m.dmg, 0);
});

test('bookshelves look like their books: bare when empty, a few, full from three', () => {
  assert.ok(B.bookshelf_0 !== undefined && B.bookshelf_1 !== undefined);
  assert.equal(S.shelfLookId(0), B.bookshelf_0); assert.equal(S.shelfLookId(2), B.bookshelf_1); assert.equal(S.shelfLookId(3), B.bookshelf); assert.equal(S.shelfLookId(6), B.bookshelf);
  for (const id of [B.bookshelf_0, B.bookshelf_1]) { assert.equal(BLOCKS[id].drop, B.bookshelf); assert.ok(BLOCKS[id].onUse && BLOCKS[id].sneakUse); assert.ok(S.isShelf(id)); }
  let block = B.bookshelf; const bes = new Map();
  const game = { world: { get: () => block, set: (x, y, z, id) => { block = id; } }, blockEntities: bes, beKey: (x, y, z) => `0:${x},${y},${z}`,
    blockEntity(x, y, z) { const k = this.beKey(x, y, z); if (!bes.has(k)) bes.set(k, { type: 'bookshelf', items: [] }); return bes.get(k); } };
  S.placedShelf(game, 0, 0, 0, { id: B.bookshelf, n: 1, books: [] }); assert.equal(block, B.bookshelf_0);
  game.blockEntity(0, 0, 0).items = [{ id: B.book, n: 1 }]; S.shelfLook(game, 0, 0, 0); assert.equal(block, B.bookshelf_1);
  game.blockEntity(0, 0, 0).items = [{ id: B.book, n: 3 }]; S.shelfLook(game, 0, 0, 0); assert.equal(block, B.bookshelf);
});

test('chunk inhabited time: builds up within 128 blocks of a player, saved, clamped at 3,600,000 like Java, feeds mob gear', async () => {
  const I = await import('../src/inhabited.js'), { SYSTEMS } = await import('../src/registry.js');
  I.resetInhabited();
  const sys = SYSTEMS.find(s => s.name === 'inhabited'), g = { ticks: 0, world: { dim: 0 }, player: { pos: { x: 8, z: 8 } }, rules: { difficultyLevel: 3 } };
  for (let t = 0; t < 200; t++) { g.ticks = t; sys.tick(g); }
  assert.equal(I.inhabitedAt(0, 8, 8), 200); assert.equal(I.inhabitedAt(0, 8 + 128, 8), 200, 'the edge of the 8-chunk circle');
  assert.equal(I.inhabitedAt(0, 8 + 16 * 9, 8), 0); assert.equal(I.inhabitedAt(1, 8, 8), 0, 'per dimension');
  I.inhabit(0, 8, 8, 1e7); assert.equal(I.inhabitedAt(0, 8, 8), 3600000, 'clamped');
  const saved = JSON.parse(JSON.stringify(sys.save())); I.resetInhabited(); sys.load(saved); assert.equal(I.inhabitedAt(0, 8, 8), 3600000);
  // hard, 50 hours lived here, day factor and moon at their full: special multiplier 1; a fresh column far away less
  g.ticks = 2e6; g.weather = { moonPhase: 0 };
  assert.equal(I.specialAt(g, 8, 8), 1);
  assert.ok(I.specialAt(g, 5000, 5000) < 1);
  const { gearMultAt } = await import('../src/systems/parity/mobworld.js');
  assert.equal(gearMultAt(g, { pos: { x: 8, z: 8 } }), 1);
  sys.load(undefined); assert.equal(I.inhabitedAt(0, 8, 8), 0, 'a new world starts at zero');
});
