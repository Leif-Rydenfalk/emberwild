// The Pile (src/pile.js, src/content/pile.js) and the stacking rules (src/stacking.js): overflow becomes a pile at
// the feet, piles merge within 2 blocks, death without keepInventory leaves a pile, one family per bundle,
// mixed bundles from old saves come apart without losing anything, dishes of different recipes stack.
import test from 'node:test';
import assert from 'node:assert/strict';
await import('../src/gameplay_blocks.js');
const { BY_NAME: B, ITEMS } = await import('../src/blocks.js');
const { stashAt, addToPile, pileNear, pileCount, tidyPile, PILE_PAGE } = await import('../src/pile.js');
const { familyOf, bundleAccepts, splitMixed, dishRuns, joinDish, splitDish, reconcileDish } = await import('../src/stacking.js');

function world() {
  const blocks = new Map(), bes = new Map(), k = (x, y, z) => `${x},${y},${z}`;
  const w = {
    get: (x, y, z) => (y < 0 ? B.stone : blocks.get(k(x, y, z)) ?? 0),
    set: (x, y, z, id) => blocks.set(k(x, y, z), id),
    peek: (x, y, z) => bes.get(k(x, y, z)),
    be: (x, y, z) => { let b = bes.get(k(x, y, z)); if (!b) bes.set(k(x, y, z), (b = { type: 'pile', items: new Array(27).fill(null) })); return b; },
  };
  w.piles = () => [...blocks].filter(([, id]) => id === B.pile).map(([key]) => key);
  return w;
}
const things = (arr) => arr.reduce((a, s) => a + (!s ? 0 : s.items ? s.items.reduce((b, x) => b + x.n, 0) : s.n), 0);

test('the pile block is registered: low heap, walk-over, opens like a chest, drops nothing itself', () => {
  const d = ITEMS[B.pile]; assert.equal(B.pile, 32400); assert.equal(d.ui, 'pile'); assert.equal(d.solid, false); assert.equal(d.drop, 0); assert.equal(typeof d.onBreak, 'function');
});
test('overflow makes a pile at the feet on the ground; a second overflow nearby joins it; far away makes another', () => {
  const w = world();
  const at = stashAt(w, [{ id: B.dirt, n: 40 }, { id: B.iron_sword, n: 1, dmg: 3 }], 0.5, 0, 0.5);
  assert.deepEqual(at, [0, 0, 0]); assert.equal(w.get(0, 0, 0), B.pile); assert.equal(pileCount(w.peek(0, 0, 0)), 41);
  const at2 = stashAt(w, [{ id: B.dirt, n: 30 }], 2, 0, 1);
  assert.deepEqual(at2, [0, 0, 0], 'within 2 blocks: the same pile'); assert.equal(pileCount(w.peek(0, 0, 0)), 71);
  assert.equal(w.peek(0, 0, 0).items.filter(s => s?.id === B.dirt).map(s => s.n).join(), '64,6', 'plain stacks merge');
  stashAt(w, [{ id: B.stick, n: 1 }], 10, 0, 10); assert.equal(w.piles().length, 2);
  assert.equal(stashAt(w, [], 0, 0, 0), null);
});
test('a pile holds any number of stacks, a page of 27 at a time', () => {
  const be = { items: [] }; addToPile(be, Array.from({ length: 70 }, (_, i) => ({ id: B.iron_sword, n: 1, dmg: i })));
  assert.equal(be.items.filter(Boolean).length, 70); assert.equal(be.items.length % PILE_PAGE, 0); assert.equal(be.items.length, 81);
  be.items.fill(null, 27); tidyPile(be); assert.equal(be.items.length, 27);
});
test('death without keepInventory leaves a pile at the death spot and remembers it', async () => {
  const { install, RULES } = await import('../src/rules.js');
  const w = world(), inv = new Array(36).fill(null); inv[0] = { id: B.dirt, n: 12 }; inv[5] = { id: B.iron_sword, n: 1, dmg: 2 };
  const dropped = [];
  const g = {
    mods: { commands: {} }, events: { on() {}, emit() {} }, meta: {}, world: { dim: 0 }, ui: { chat() {} },
    player: { pos: { x: 3.4, y: 0, z: -2.2 }, inv, armor: [null, null, null, null], offhand: [null], mode: 'survival', level: 0, xp: 0 },
    entities: { dropItem: (...a) => dropped.push(a), kill() {}, damage() {}, list: [] },
    onDeath() { return 'orig'; }, breakBlock() {}, attackOrMine() {}, use() {}, tick() {},
    stash(stacks, at) { return stashAt(w, stacks, at.x, at.y, at.z); },
  };
  try { install(g); } catch (e) { /* other wiring may need more of a game; the death wrap comes first */ }
  assert.ok(g.onDeath.wp7, 'the death wrap is installed');
  {
    RULES.set('keepInventory', false);
    try { g.onDeath('fall'); } finally { RULES.set('keepInventory', true); }
    assert.equal(dropped.filter(a => a[0] === B.dirt || a[0] === B.iron_sword).length, 0, 'nothing thrown on the ground');
    assert.deepEqual(g.meta.deathPile, { dim: 0, x: 3, y: 0, z: -3 }); assert.equal(pileCount(w.peek(3, 0, -3)), 13);
    assert.ok(g.player.inv.every(s => !s));
  }
});
test('families: a bundle holds one family, fixed by its first thing; beds, blocks, tools never go in', () => {
  assert.equal(familyOf(B.raw_iron), 'ores'); assert.equal(familyOf(B.iron_ingot), 'ingots'); assert.equal(familyOf(B.red_flower), 'flowers');
  assert.equal(familyOf(B.bed), null); assert.equal(familyOf(B.dirt), null); assert.equal(familyOf(B.iron_pickaxe), null); assert.equal(familyOf(B.gathered_bundle), null);
  const b = { id: B.gathered_bundle, n: 1, items: [{ id: B.raw_iron, n: 3 }] };
  assert.ok(bundleAccepts(b, { id: B.raw_gold, n: 1 })); assert.ok(!bundleAccepts(b, { id: B.iron_ingot, n: 1 })); assert.ok(!bundleAccepts(b, { id: B.bed, n: 1 }));
  assert.ok(bundleAccepts({ id: B.gathered_bundle, n: 1, items: [] }, { id: B.copper_ingot ?? B.iron_ingot, n: 1 }));
});
test('an old mixed bundle (iron ore, copper ingots and a bed) comes apart: the main family stays, every other thing is returned', () => {
  const b = { id: B.gathered_bundle, n: 1, items: [{ id: B.raw_iron, n: 10 }, { id: B.iron_ingot, n: 3 }, { id: B.bed, n: 1 }, { id: B.raw_gold, n: 4 }] };
  const before = things([b]), out = splitMixed(b);
  assert.deepEqual(b.items.map(x => x.id), [B.raw_iron, B.raw_gold]);
  assert.ok(out.some(x => x.id === B.bed), 'the bed comes back'); assert.equal(things([b]) + things(out), before);
});
test('dishes of one kind stack whatever their recipe; each portion keeps its own profile, the top is eaten first', () => {
  const id = B.kitchen_slush; assert.equal(ITEMS[id].maxStack, 64, 'slush stacks to 64 (Leif: every stack 64)');
  assert.equal(ITEMS[B.mushroom_stew].maxStack, 64); assert.equal(ITEMS[B.potion].maxStack, 64); assert.equal(ITEMS[B.water_bucket].maxStack, 64); assert.equal(ITEMS[B.egg].maxStack, 64);
  assert.equal(ITEMS[B.iron_sword].maxStack, 1); assert.equal(ITEMS[B.iron_chestplate].maxStack, 1);
  const A = { nutrition: 4, color: '#a0' }, C = { nutrition: 9, color: '#c0' };
  const a = { id, n: 2, food: A }, c = { id, n: 3, food: C };
  joinDish(a, c, 3);
  assert.equal(a.n, 5); assert.deepEqual(dishRuns(a).map(r => [r.food.nutrition, r.n]), [[4, 2], [9, 3]]); assert.equal(a.food, C, 'stack.food is the top portion');
  const one = splitDish(a, 1); assert.equal(one.food.nutrition, 9); assert.equal(a.n, 4);
  a.n -= 3; reconcileDish(a); assert.equal(a.n, 1); assert.equal(a.food.nutrition, 4, 'eating took the top three (LIFO)'); assert.equal(a.dishes, undefined);
});
