// Items: one kind, many properties (src/itemprops.js; README "Items: one kind, many properties"). Leif 2026-11-30:
// "only bread with the properties being blessed, and stack in the same stack". Slice 1: the stack model and food.
// Stacking, splitting, eating, save round trip, migration of the old variant ids, crafting, the pot, tooltips,
// multiplayer accounting, and the classic game unchanged. node --test test/itemprops.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import '../src/recipes.js';
import { BY_NAME as B, ITEMS } from '../src/blocks.js';
import { Effects } from '../src/effects.js';
import { Player } from '../src/player.js';
import * as ES from '../src/magic/essence.js';
import * as IP from '../src/itemprops.js';
import * as R from '../src/recipes.js';
import { migrateStack } from '../src/enchant.js';
import { itemLines } from '../src/tiplines.js';
import { flattenStacks, tally } from '../src/net/protocol.js';
import { computeProfile, groupInputs } from '../src/kitchen/profile.js';
import { matchRecipe } from '../src/kitchen/recipes.js';
import { onEatItem, soulOfItems } from '../src/kitchen/powers.js';
import * as K from '../src/kitchen/install.js';
import { lootFor } from '../src/kitchen/worldfood.js';

await K.loadKitchenRecipes();
R.finalizeRecipes(true);
const BL = { blessed: 1 }, CU = { cursed: 1 };
const grid = (...names) => { const g = Array(9).fill(null); names.forEach((x, i) => { if (x) g[i] = typeof x === 'string' ? { id: B[x], n: 1 } : x; }); return g; };
const core = (s) => s && { id: s.id, n: s.n, ...(s.pr ? { pr: s.pr } : {}) };   // the crafted stack without its freshness stamp (src/magic/freshness.js)
const eater = () => { const p = { food: 6, saturation: 0, health: 20, exhaustion: 0, pos: { x: 0, y: 64, z: 0 }, mode: 'survival' }; p.fx = new Effects(p); return p; };

test('the old variant ids are hidden aliases of the kind', () => {
  for (const [old, kind, pr] of [['blessed_bread', 'bread', BL], ['blessed_salt', 'salt', BL], ['grave_salt', 'salt', CU]]) {
    assert.ok(ITEMS[B[old]].hidden, old + ' hidden from creative');
    assert.deepEqual(IP.aliasOf(B[old]), { id: B[kind], pr }, old);
  }
  assert.equal(IP.aliasOf(B.bread), null); assert.equal(IP.aliasOf(B.sacred_loaf), null, 'sacred loaf stays its own food (open question)');
});

test('blessed bread stacks with bread: one stack, per-item properties, LIFO, splitting keeps each its own', () => {
  const p = new Player({});
  p.give(B.bread, 2); p.give(B.bread, 3, { pr: BL });
  const st = p.inv.filter(s => s?.id === B.bread);
  assert.equal(st.length, 1, 'one stack'); assert.equal(st[0].n, 5);
  assert.deepEqual(IP.propRuns(st[0]), [{ pr: null, n: 2 }, { pr: BL, n: 3 }]);
  assert.deepEqual(IP.topProps(st[0]), BL, 'the blessed ones went on top: they come out first');
  assert.equal(IP.countProp(st[0], 'blessed'), 3);
  // the old id given (a trade, a mod, an old drop) lands in the same stack as bread
  p.give(B.blessed_bread, 1);
  assert.equal(p.inv.filter(s => s?.id === B.bread).length, 1); assert.equal(st[0].n, 6); assert.equal(IP.countProp(st[0], 'blessed'), 4);
  assert.equal(p.inv.some(s => s?.id === B.blessed_bread), false, 'no blessed_bread stack exists');
  // split in half: the top 3 (blessed) go, the rest stays
  const half = ES.tailCopy(st[0], 3); st[0].n -= 3;
  assert.deepEqual(IP.propRuns(half), [{ pr: BL, n: 3 }]); assert.deepEqual(half.pr, BL); assert.equal(half.units, undefined, 'a uniform part is a plain blessed stack');
  assert.deepEqual(IP.propRuns(st[0]), [{ pr: null, n: 2 }, { pr: BL, n: 1 }]);
  // merging back restores it exactly
  ES.mixInto(st[0], half, 3); st[0].n += 3;
  assert.deepEqual(IP.propRuns(st[0]), [{ pr: null, n: 2 }, { pr: BL, n: 4 }]);
  // something that only lowers the count (eating, placing) uses the top; the next read is reconciled
  st[0].n -= 4; assert.equal(IP.topProps(st[0]), null, 'the blessed ones were used, plain bread is next'); assert.equal(st[0].units, undefined);
  assert.ok(ES.canMerge({ id: B.bread, n: 1, pr: BL }, { id: B.bread, n: 1 }), 'canMerge ignores properties for stackables');
  assert.ok(!ES.canMerge({ id: B.bread, n: 1, pr: BL }, { id: B.apple, n: 1 }));
});

test('runs stay bounded and never invent a property', () => {
  const big = { id: B.bread, n: 0 }; let bl = 0;
  for (let i = 0; i < 60; i++) { const one = { id: B.bread, n: 1, ...(i % 2 ? { pr: BL } : {}), ess: ES.originEss('holy', 1 + (i % 3)) }; if (i % 2) bl++; ES.mixInto(big, one, 1); big.n++; }
  const u = ES.unitsOf(big); assert.ok(u.length <= ES.MAX_RUNS); assert.equal(u.reduce((a, x) => a + x.n, 0), 60);
  assert.ok(IP.countProp(big, 'blessed') <= bl, 'joined runs keep only what they share');
});

test('eating: a blessed loaf gives the blessing and its mend; plain bread from the same stack does not', () => {
  const g = { player: eater() };
  onEatItem(g, B.bread, BL);
  assert.ok(g.player.fx.level('blessed') >= 1, 'blessed'); assert.ok(g.player.fx.level('mend') >= 1, 'mend');
  const h = { player: eater() };
  onEatItem(h, B.bread, null);
  assert.equal(h.player.fx.level('blessed'), 0); assert.equal(h.player.fx.level('mend'), 0);
  const c = { player: eater() };
  onEatItem(c, B.salt, CU);
  assert.ok(c.player.fx.level('craving') >= 1, 'cursed salt: the dark asks its price');
});

test('save round trip and migration of old saves (inventory, chests, nested containers, run lists)', () => {
  const st = { id: B.bread, n: 4, units: [{ ess: null, n: 1 }, { ess: null, n: 3, pr: BL }], pr: BL };
  const back = migrateStack(JSON.parse(JSON.stringify(st)));
  assert.deepEqual(back, st, 'saved and loaded unchanged');
  // an old save: blessed_bread, grave_salt in a bundle, blessed_salt with its own essence run list
  const ess = ES.originEss('holy', 2);
  const old = migrateStack({ id: B.blessed_bread, n: 2 });
  assert.deepEqual(old, { id: B.bread, n: 2, pr: BL });
  assert.ok(B.food_bunch !== undefined);
  const bundle = migrateStack({ id: B.food_bunch, n: 1, items: [{ id: B.bread, n: 1 }, { id: B.blessed_bread, n: 3 }] });
  assert.deepEqual(bundle.items, [{ id: B.bread, n: 1 }, { id: B.bread, n: 3, pr: BL }], 'inside a carried basket too');
  const mixed = migrateStack({ id: B.blessed_salt, n: 3, units: [{ ess, n: 1 }, { ess: null, n: 2 }] });
  assert.equal(mixed.id, B.salt); assert.equal(IP.countProp(mixed, 'blessed'), 3); assert.equal(ES.unitsOf(mixed)[0].ess.o, ess.o, 'essence kept per item');
  // the chest loot of holy and evil places hands out the property, never the old id
  const loot = lootFor({ evil: 0.9, holy: 0 }, () => 0.01);
  assert.ok(loot.some(([n]) => n === 'grave_salt'));
  assert.deepEqual(IP.variantStack('grave_salt', 2), { id: B.salt, n: 2, pr: CU });
});

test('crafting: different ways of making bread give properties, not new ids', () => {
  const salt = core(R.craftResult(grid('salt', 'angelica'), 3));
  assert.deepEqual(salt, { id: B.salt, n: 2, pr: BL }, 'salt and angelica bless salt');
  assert.equal(R.craftResult(grid('bread', 'angelica', 'salt'), 3), null, 'plain salt does not bless bread');
  const bread = core(R.craftResult(grid('bread', 'angelica', { id: B.salt, n: 1, pr: BL }), 3));
  assert.deepEqual(bread, { id: B.bread, n: 1, pr: BL }, 'blessed salt does');
  assert.equal(R.craftResult(grid('bread', 'honey_bottle', 'gold_nugget'), 3), null, 'a sacred loaf wants blessed bread');
  assert.equal(R.craftResult(grid({ id: B.bread, n: 1, pr: BL }, 'honey_bottle', 'gold_nugget'), 3)?.id, B.sacred_loaf);
  assert.equal(R.craftResult(grid('pale_husk', { id: B.salt, n: 1, pr: CU }, 'barley'), 3)?.id, B.raw_blood_pudding, 'cursed salt makes blood pudding');
  // pass-through: what every ingredient shares, the output keeps
  const wheat = { id: B.wheat, n: 1, pr: BL };
  assert.deepEqual(core(R.craftResult(grid(wheat, wheat, wheat), 3)), { id: B.bread, n: 1, pr: BL });
  assert.equal(R.craftResult(grid(wheat, 'wheat', wheat), 3).pr, undefined, 'not all blessed: plain bread');
});

test('the pot: a blessed ingredient brings its soul; recipes naming the old variant take the kind with it', () => {
  assert.equal(soulOfItems(groupInputs([{ id: B.bread, n: 2, pr: BL }, { id: B.salt, n: 1, pr: BL }])).pol, 1);
  assert.equal(soulOfItems(groupInputs([{ id: B.bread, n: 2 }])), null, 'plain bread has no soul');
  const g = groupInputs([{ id: B.bread, n: 1 }, { id: B.bread, n: 1, pr: BL }]);
  assert.equal(g.length, 2, 'bread and blessed bread are two groups in the pot');
  const items = [{ id: B.bread, n: 1, pr: BL }, { id: B.salt, n: 1, pr: BL }];
  assert.equal(matchRecipe(groupInputs(items), 0)?.key, 'blessed_bread_and_salt');
  assert.notEqual(matchRecipe(groupInputs([{ id: B.bread, n: 1 }, { id: B.salt, n: 1, pr: BL }]), 0)?.key, 'blessed_bread_and_salt', 'plain bread is not enough');
  const prof = computeProfile(items, { water: 0, kind: 'metal' }).profile;
  assert.equal(prof.soul?.pol, 1, 'the dish is holy');
  assert.deepEqual(IP.dishProps(prof), { blessed: prof.soul.tier });
});

test('names and tooltips: "Blessed Bread", "5 Bread (3 blessed)", the next one, what it does', () => {
  const d = ITEMS[B.bread];
  assert.equal(IP.propName({ id: B.bread, n: 2, pr: BL }), 'Blessed ' + d.display);
  assert.equal(IP.propName({ id: B.salt, n: 2, pr: { cursed: 2 } }), 'Cursed II ' + ITEMS[B.salt].display);
  const mixed = { id: B.bread, n: 5, units: [{ ess: null, n: 2 }, { ess: null, n: 3, pr: BL }], pr: BL };
  assert.equal(IP.propName(mixed), d.display, 'a mixed stack is named by its kind');
  const text = itemLines(mixed, d).map(l => l.text);
  assert.ok(text.includes(`5 ${d.display} (3 blessed)`), text.join(' | '));
  assert.ok(text.some(t => /next: blessed/.test(t)));
  assert.ok(text.some(t => /Blessed — holy/.test(t)));
  assert.equal(IP.markOf(mixed), 'blessed'); assert.equal(IP.markOf({ id: B.salt, n: 1, pr: CU }), 'cursed');
});

test('multiplayer accounting: moving a mixed stack is not duplication', () => {
  const before = [{ id: B.bread, n: 5, units: [{ ess: null, n: 2 }, { ess: null, n: 3, pr: BL }], pr: BL }];
  const after = [{ id: B.bread, n: 2 }, { id: B.bread, n: 3, pr: BL }];
  assert.deepEqual([...tally(before)], [...tally(after)], 'same tally before and after the split');
  assert.ok(flattenStacks(after).every(s => s.sig === String(B.bread)));
});

test('the classic game is unchanged: plain things carry no properties anywhere', () => {
  const p = new Player({});
  p.give(B.bread, 3); p.give(B.bread, 2); p.give(B.apple, 1);
  assert.deepEqual(p.inv.filter(Boolean), [{ id: B.bread, n: 5 }, { id: B.apple, n: 1 }], 'exact classic stacks');
  const cut = ES.tailCopy(p.inv[0], 2); assert.deepEqual(cut, { id: B.bread, n: 2 });
  const cb = R.craftResult(grid('wheat', 'wheat', 'wheat'), 3);
  assert.deepEqual(core(cb), { id: B.bread, n: 1 }, 'classic bread recipe, classic output'); assert.equal(cb.pr, undefined); assert.equal(cb.units, undefined);
  assert.deepEqual(migrateStack({ id: B.bread, n: 7 }), { id: B.bread, n: 7 });
  assert.equal(IP.propName({ id: B.bread, n: 1 }), ITEMS[B.bread].display);
  assert.deepEqual(IP.propLines({ id: B.bread, n: 4 }), []); assert.equal(IP.markOf({ id: B.bread, n: 4 }), null);
  const g = { player: eater() }; onEatItem(g, B.bread, null); assert.deepEqual(Object.keys(g.player.fx.on || {}), [], 'plain bread: no effects');
});
