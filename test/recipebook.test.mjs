// The recipe book (src/recipebook.js): entries per station, unlock by holding an ingredient, what can be made now.
import test from 'node:test';
import assert from 'node:assert/strict';
await import('../src/gameplay_blocks.js');
const { BY_NAME: B } = await import('../src/blocks.js');
const R = await import('../src/recipes.js'); R.finalizeRecipes?.();
const RB = await import('../src/recipebook.js');

test('crafting: a recipe appears once you have held one of its ingredients; craftable now when you carry enough', () => {
  const all = RB.craftEntries(3), planks = all.find(e => e.out === B.oak_planks);
  assert.ok(planks && all.find(e => e.out === B.crafting_table));
  const fresh = RB.bookList(all, { seenIds: new Set(), known: new Set(), have: new Map() });
  assert.ok(fresh.length > 0 && fresh.every(e => RB.BASICS.has(e.out)), 'a fresh world: only the basics (planks, table, sticks)'); assert.ok(fresh.some(e => e.out === B.crafting_table));
  const seen = new Set([B.oak_log]), list = RB.bookList(all, { seenIds: seen, known: new Set(), have: RB.haveOf([{ id: B.oak_log, n: 1 }]) });
  assert.ok(list.some(e => e.out === B.oak_planks && e.ok), 'planks: can make now');
  const table = RB.bookList(all, { seenIds: new Set([B.oak_planks]), known: new Set(), have: RB.haveOf([{ id: B.oak_planks, n: 2 }]), query: 'crafting' });
  const t = table.find(e => e.out === B.crafting_table); assert.ok(t && !t.ok, 'seen but short'); assert.ok(t.parts.some(g => g.got < g.n), 'the missing part is marked');
  assert.ok(!RB.bookList(all, { seenIds: new Set([B.oak_planks]), known: new Set(), have: RB.haveOf([{ id: B.oak_planks, n: 2 }]), craftableOnly: true }).some(e => e.out === B.crafting_table), 'can-make-now hides it');
  assert.ok(RB.craftEntries(2).every(e => e.r.shapeless ? e.r.shapeless.length <= 4 : e.r.pattern.length <= 2), 'the 2x2 book only lists what fits');
  assert.ok(RB.bookList(all, { seenIds: seen, known: new Set(), have: new Map(), tab: 'Blocks' }).every(e => e.cat === 'Blocks'));
});

test('furnace and cooking pot books: smelting with a fuel hint; named dishes with what goes in and what eating gives', () => {
  const sm = RB.smeltEntries(); const iron = sm.find(e => e.groups[0].ids.includes(B.raw_iron ?? B.iron_ore)); assert.ok(iron && iron.fuel.length);
  const pot = RB.potEntries(); const stew = pot.find(e => e.name === 'Beef Stew');
  assert.ok(stew && stew.groups.length >= 3 && stew.effects.some(t => /Comfort/.test(t)));
  const have = RB.haveOf([{ id: B.raw_beef, n: 1 }, { id: B.carrot, n: 1 }, { id: B.potato, n: 1 }]);
  assert.ok(RB.bookList(pot, { seenIds: new Set([B.carrot]), known: new Set(), have }).find(e => e.name === 'Beef Stew').ok, 'beef, carrot and potato make the stew');
  assert.ok(RB.haveOf([{ id: B.food_bunch, n: 1, items: [{ id: B.carrot, n: 3 }] }]).get(B.carrot) === 3, 'what is in a bunch counts');
});

test('collecting unlocks: newlyUnlocked reports what a new thing opened up, once', () => {
  const done = new Set(), seen = new Set();
  const first = RB.newlyUnlocked(done, seen, new Set()); assert.ok(first.every(e => RB.BASICS.has(e.out)));
  assert.deepEqual(RB.newlyUnlocked(done, seen, new Set()), [], 'nothing new');
  seen.add(B.cobblestone); const fresh = RB.newlyUnlocked(done, seen, new Set());
  assert.ok(fresh.some(e => e.out === B.stone_pickaxe || e.out === B.furnace || e.out === B.kiln || /cobble/.test(e.name.toLowerCase())), 'cobblestone opens its recipes');
  assert.deepEqual(RB.newlyUnlocked(done, seen, new Set()), [], 'and only once');
});

const CK = await import('../src/cooking.js');
const EN = await import('../src/enchant.js');
test('the blast kiln and smoke oven books list only what each can cook', () => {
  CK.useTables(R.SMELT, R.FUEL);   // what content/alchemy.js hands over in the game
  const of = (st) => RB.smeltEntries().filter(e => CK.recipeFor(st, e.groups[0].ids[0]) !== null).map(e => e.groups[0].ids[0]);
  const blast = of('blast'), oven = of('oven'), ore = B.raw_iron ?? B.iron_ore;
  assert.ok(blast.includes(ore) && !blast.includes(B.raw_beef)); assert.ok(oven.includes(B.raw_beef) && !oven.includes(ore));
});
test('book luck reaches the enchant roll: no luck changes nothing, luck deepens the place', () => {
  const f = { asp: {}, mag: 0, power: 0 };
  assert.equal(EN.luckField(f, 0), f); assert.equal(EN.luckField(null, 0), null);
  const l = EN.luckField(null, 1); assert.ok(l.power >= 0.5 && EN.placeBias(l).levelAdd >= 0 && EN.placeBias(l).flatten > 0);
  assert.ok(EN.placeBias(l).curse === 0, 'luck never curses');
  const total = (field) => { let t = 0; for (let s = 0; s < 400; s++) for (const o of EN.rollEnchants(B.diamond_sword ?? B.iron_sword, 15, s, field)) for (const e of o.list) t += e.lvl; return t; };
  assert.ok(total(l) > total(null), 'lucky tables roll more enchantment levels');
});
