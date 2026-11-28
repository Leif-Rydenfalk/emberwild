// Kitchen: ingredient vectors, pot profiles, heat, burning, portions, eating, recipes, cutting, rich soil,
// and the shared aspect table. node --test test/kitchen.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import '../src/recipes.js';
import '../src/flora.js';
import { BY_NAME as B, ITEMS, BLOCKS } from '../src/blocks.js';
import { FLOWERS } from '../src/flora/plants.js';
import { EFFECTS, Effects } from '../src/effects.js';
import { ENCHANTS } from '../src/enchant.js';
import { ASPECTS, ASPECT_KEYS, aspectsToEffects, magicOfAspects } from '../src/magic/aspects.js';
import { baseVector, ingredientOf } from '../src/kitchen/ingredients.js';
import { computeProfile, effN, profileOf, applyProfile } from '../src/kitchen/profile.js';
import * as POT from '../src/kitchen/pot.js';
import { cutResult, matchRecipe } from '../src/kitchen/recipes.js';
import { groupInputs } from '../src/kitchen/profile.js';
import * as K from '../src/kitchen/install.js';
import { slushPixels } from '../src/kitchen/paint.js';
import { CROP } from '../src/farming.js';
import { FakeWorld } from './fakeworld.mjs';

const S = (n, c = 1) => ({ id: B[n], n: c });
const prof = (stacks, o = { water: 1 }) => computeProfile(stacks, o);
const stew = () => [S('raw_beef'), S('carrot')];
const flowers = () => FLOWERS.slice(0, 6).map(f => ({ id: f.id, n: 1 }));
const seq = (vals) => { let i = 0; return () => vals[i++ % vals.length]; };
const recipes = await K.loadKitchenRecipes();

test('ids stay inside the kitchen ranges', () => {
  for (const [n, id] of Object.entries(B)) {
    if (id >= 256 && id < 300) assert.ok(ITEMS[id].isBlock, n);
    if (id >= 1800 && id < 2000) assert.ok(!ITEMS[id].isBlock, n);
  }
  for (const n of ['wooden_pot', 'cooking_pot', 'stove', 'cutting_board', 'rich_soil', 'rope', 'tomatoes_0', 'rice_3', 'roast_feast_0']) assert.ok(B[n] >= 256 && B[n] < 300, n);
  for (const n of ['flint_knife', 'skillet', 'straw', 'kitchen_slush', 'kitchen_stew', 'beef_stew', 'roast_portion']) assert.ok(B[n] >= 1800 && B[n] < 2000, n);
  assert.ok(recipes.RECIPES.some(r => r.out === B.wooden_pot) && recipes.RECIPES.some(r => r.out === B.roast_feast_0));
});

test('every aspect maps to real effects and enchantments', () => {
  const ench = new Set(ENCHANTS.map(e => e.key));
  for (const k of ASPECT_KEYS) {
    for (const f of ASPECTS[k].fx) assert.ok(EFFECTS[f], `${k} -> effect ${f}`);
    for (const e of ASPECTS[k].ench) assert.ok(ench.has(e), `${k} -> enchant ${e}`);
    assert.ok(Math.abs(ASPECTS[k].polarity) <= 1);
  }
  const fx = aspectsToEffects({ swift: 0.5, binding: 2 });
  assert.equal(fx.length, 1); assert.equal(fx[0].key, 'swift'); assert.ok(fx[0].chance < 1);
  assert.ok(magicOfAspects({ light: 1 }).polarity > 0 && magicOfAspects({ dark: 1 }).polarity < 0);
});

test('profiles are deterministic; flower species differ slightly', () => {
  assert.deepEqual(prof(stew()), prof(stew()));
  assert.deepEqual(prof(flowers()), prof([...flowers()].reverse()));
  const a = baseVector(FLOWERS[0].id), b = baseVector(FLOWERS[1].id);
  assert.notDeepEqual(a.asp, b.asp);
  assert.ok(a.nut < 0.5 && b.nut < 0.5);
  // anything goes in: a block nobody planned for still has a vector
  const odd = baseVector(B.bookshelf); assert.ok(odd && odd.asp && Number.isFinite(odd.nut));
  // a stack's own magic deviation shifts its vector
  assert.ok(ingredientOf({ id: B.carrot, n: 1, m: 0.08 }).polarity > baseVector(B.carrot).polarity);
});

test('carrot + beef + water is a real stew, a flower slush is not', () => {
  const s = prof(stew()).profile, f = prof(flowers()).profile;
  assert.equal(s.name, 'stew');
  assert.equal(f.name, 'slush');
  assert.ok(s.nutrition >= 5 && s.nutrition <= 8, 'stew-level nutrition ' + s.nutrition);
  assert.ok(f.nutrition <= 1);
  assert.ok(s.saturation > f.saturation * 5);
  assert.ok(f.effects.length > 0 && f.effects.every(e => e.chance < 0.3), 'tiny random effects');
  assert.ok(Math.abs(s.power) >= 0 && Number.isFinite(s.polarity) && s.aspects);
});

test('poisonous ingredients make it mildly poisonous; cooking calms raw meat', () => {
  const p = prof([S('poisonous_potato', 2), S('red_mushroom', 2)]).profile;
  assert.ok(p.toxicity > 0.2, 'toxicity ' + p.toxicity);
  assert.ok(p.effects.some(e => e.key === 'poison'));
  assert.ok(prof(stew()).profile.toxicity < 0.05);
  const pl = { food: 10, saturation: 0, fx: new Effects({ health: 20 }) };
  applyProfile(pl, p, () => 0);   // every roll lands
  assert.ok(pl.fx.has('poison'));
});

test('diminishing returns: more of the same adds less each time', () => {
  assert.ok(effN(1) === 1 && effN(2) < 2 && effN(40) < 4.01);
  const tot = n => { const r = prof([S('carrot', n)], { water: 3 }); return r.profile.saturation * r.portions; };   // whole-pot value
  const t2 = tot(2), t4 = tot(4), t8 = tot(8);
  assert.ok(t4 > t2 && t8 > t4);
  assert.ok(t8 - t4 < t4 - t2, `${t2} ${t4} ${t8}`);
});

test('an extra arbitrary ingredient changes the result only slightly', () => {
  const base = prof(stew()).profile;
  for (const extra of ['red_flower', 'cobblestone', 'feather', 'bookshelf']) {
    const r = prof([...stew(), S(extra)]);
    const p = r.profile;
    assert.equal(r.portions, prof(stew()).portions, extra);
    assert.ok(Math.abs(p.nutrition - base.nutrition) <= 1, extra);
    assert.ok(Math.abs(p.saturation - base.saturation) / base.saturation < 0.12, `${extra} ${p.saturation} ${base.saturation}`);
    assert.notDeepEqual(p.aspects, base.aspects, extra);
  }
});

test('a pot needs heat from below', () => {
  const w = new FakeWorld();
  w.set(0, 0, 0, B.oak_planks); w.set(0, 1, 0, B.wooden_pot);
  assert.equal(POT.heatBelow(w, 0, 1, 0), 0);
  const be = POT.newPot(); be.slots[0] = S('raw_beef'); be.slots[1] = S('carrot'); POT.addWater(be, 'wood');
  for (let t = 0; t < 2000; t++) POT.potTick(be, POT.heatBelow(w, 0, 1, 0), 'wood');
  assert.equal(be.cooked, null);
  for (const heat of ['campfire', 'stove_lit', 'lava']) { w.set(0, 0, 0, B[heat]); assert.ok(POT.heatBelow(w, 0, 1, 0) > 0, heat); }
  w.set(0, 0, 0, B.campfire);
  let done = false;
  for (let t = 0; t < 2000 && !done; t++) done = POT.potTick(be, POT.heatBelow(w, 0, 1, 0), 'wood').ev === 'done';
  assert.ok(done && be.cooked && be.portions >= 1);
  assert.equal(POT.currentProfile(be).name, 'stew');
  assert.ok(be.slots.slice(0, 9).every(s => !s), 'ingredients used up');
  // the metal pot is faster
  const m = POT.newPot(); m.slots[0] = S('carrot'); POT.addWater(m, 'metal');
  let tw = 0, tm = 0; const wp = POT.newPot(); wp.slots[0] = S('carrot'); POT.addWater(wp, 'wood');
  while (!wp.cooked) { POT.potTick(wp, 1, 'wood'); tw++; } while (!m.cooked) { POT.potTick(m, 1, 'metal'); tm++; }
  assert.ok(tm < tw);
});

test('overheating burns the food; stirring holds it back; dry pots scorch', () => {
  const cook = (stirEvery = 0) => {
    const be = POT.newPot(); be.slots[0] = S('raw_beef'); be.slots[1] = S('carrot'); POT.addWater(be, 'wood');
    let t = 0; while (!be.cooked) POT.potTick(be, 1, 'wood', t++);
    const fresh = POT.currentProfile(be);
    let burntAt = -1;
    for (let k = 0; k < 3000 && burntAt < 0; k++, t++) { if (stirEvery && k % stirEvery === 0) POT.stir(be, t); if (POT.potTick(be, 1, 'wood').ev === 'burnt') burntAt = k; }
    return { be, fresh, burntAt };
  };
  const a = cook(), b = cook(20);
  assert.ok(a.burntAt > 0);
  assert.ok(b.burntAt < 0 || b.burntAt > a.burntAt, 'stirring delays burning');
  const burnt = POT.currentProfile(a.be);
  assert.equal(burnt.name, 'char');
  assert.ok(burnt.nutrition < a.fresh.nutrition && burnt.toxicity > a.fresh.toxicity);
  const dry = POT.newPot(); dry.slots[0] = S('carrot');
  while (!dry.cooked) POT.potTick(dry, 1, 'wood');
  assert.ok(dry.burn > 0.5, 'a wooden pot without water scorches ' + dry.burn);
  assert.equal(POT.currentProfile(dry).consistency, dry.burn >= 1 ? 'char' : 'mash');
});

test('portions are served by volume, one bowl each', () => {
  const p1 = prof(stew(), { water: 1 }).portions, p2 = prof(stew(), { water: 2 }).portions, p3 = prof([S('raw_beef', 3), S('carrot', 3)], { water: 2 }).portions;
  assert.ok(p2 > p1 && p3 > p2, `${p1} ${p2} ${p3}`);
  assert.ok(prof(stew(), { water: 2 }).profile.nutrition < prof(stew(), { water: 1 }).profile.nutrition, 'more water dilutes');
  const be = POT.newPot(); be.slots[0] = S('raw_beef'); be.slots[1] = S('carrot'); POT.addWater(be); POT.addWater(be);
  assert.equal(POT.addWater(be), false, 'a wooden pot holds two buckets');
  while (!be.cooked) POT.potTick(be, 1, 'wood');
  const n = be.portions, bowls = { id: B.bowl, n: 64 };
  assert.equal(POT.serve(be, null), null, 'no bowl, no food');
  const got = []; let s; while ((s = POT.serve(be, bowls))) got.push(s);
  assert.equal(got.length, n); assert.equal(bowls.n, 64 - n); assert.equal(be.cooked, null);
  assert.ok(got.every(g => g.id === B.kitchen_soup && profileOf(g)?.nutrition >= 2), 'two buckets thin a stew into soup');
  // the container slot feeds the output slot
  const be2 = POT.newPot(); be2.slots[0] = S('wheat', 3); POT.addWater(be2); while (!be2.cooked) POT.potTick(be2, 1, 'wood');
  be2.slots[POT.BOWL_SLOT] = { id: B.bowl, n: 1 };
  assert.ok(POT.autoServe(be2)); assert.equal(be2.slots[POT.BOWL_SLOT], null); assert.equal(ITEMS[be2.slots[POT.OUT_SLOT].id].name, 'kitchen_porridge');
});

test('eating uses the stack profile and gives the bowl back', () => {
  const pl = { food: 4, saturation: 0, health: 20, mode: 'survival', sel: 0, inv: new Array(36).fill(null), tried: { eat: new Set() }, give() { return 0; } };
  pl.fx = new Effects(pl);
  const { profile } = prof(stew());
  pl.inv[0] = { id: B.kitchen_stew, n: 1, food: profile };
  const game = { player: pl, ticks: 0, events: { emit() {} } };
  K.eatStack(game, 0, () => 0.99);
  assert.equal(pl.food, 4 + profile.nutrition);
  assert.ok(pl.saturation > 0);
  assert.equal(pl.inv[0].id, B.bowl);
  assert.ok(pl.tried.eat.has(B.kitchen_stew));
  assert.ok(ITEMS[B.kitchen_stew].tintOf({ food: profile }) === profile.color);
  assert.equal(slushPixels(profile).length, 1024);
});

test('cooking pot recipes: classic meals that still take anything extra', () => {
  const g = groupInputs([S('raw_beef'), S('carrot'), S('potato')]);
  assert.equal(matchRecipe(g, 1).key, 'beef_stew');
  assert.equal(matchRecipe(g, 0), null, 'needs water');
  assert.equal(matchRecipe(groupInputs([S('raw_beef'), S('carrot'), S('potato'), S('red_flower', 3), S('cobblestone')]), 1).key, 'beef_stew');
  const cook = (items, kind) => { const be = POT.newPot(); items.forEach((s, i) => (be.slots[i] = s)); POT.addWater(be, kind); while (!be.cooked) POT.potTick(be, 1, kind); return POT.serve(be, { id: B.bowl, n: 9 }); };
  const meal = cook([S('raw_beef'), S('carrot'), S('potato')], 'metal');
  assert.equal(meal.id, B.beef_stew);
  assert.ok(meal.food.effects.some(e => e.key === 'comfort' && e.chance === 1));
  const plus = cook([S('raw_beef'), S('carrot'), S('potato'), S('meadow_daisy')], 'metal');
  assert.equal(plus.id, B.beef_stew); assert.notDeepEqual(plus.food.aspects, meal.food.aspects);
  assert.ok(Math.abs(plus.food.nutrition - meal.food.nutrition) <= 1);
  assert.equal(cook([S('raw_beef'), S('carrot'), S('potato')], 'wood').id, B.kitchen_stew, 'the wooden pot only makes slush-stews');
});

test('cutting board cuts, knife tiers add a little', () => {
  assert.deepEqual(cutResult(B.raw_beef, 0, () => 0.5), [[B.minced_beef, 2]]);
  assert.deepEqual(cutResult(B.cabbage, 0.25, () => 0.1), [[B.cabbage_leaf, 3]]);
  assert.deepEqual(cutResult(B.tall_grass, 0), [[B.straw, 1]]);
  assert.equal(cutResult(B.cobblestone, 0), null);
  for (const k of ['flint_knife', 'iron_knife', 'gold_knife', 'skycrystal_knife']) assert.ok(ITEMS[B[k]].knife && ITEMS[B[k]].durability > 0, k);
});

test('new crops grow; rich farmland grows faster; rice needs water', () => {
  const run = (soil, n = 4000) => {
    let grown = 0; const r = seq([0.01, 0.2, 0.4, 0.6, 0.8, 0.95, 0.05, 0.33, 0.77]);
    for (let i = 0; i < n; i++) {
      const w = new FakeWorld(); w.skyExposed = () => true; w.set(0, 0, 0, soil); w.set(0, 1, 0, B.tomatoes_0);
      const game = { world: w };
      if (soil === B.rich_farmland) K.richGrow(game, 0, 1, 0, B.tomatoes_0, r); else K.kitchenSystem.randomTick(game, 0, 1, 0, B.tomatoes_0) && 0;
      if (w.get(0, 1, 0) !== B.tomatoes_0) grown++;
    }
    return grown;
  };
  assert.ok(CROP[B.tomatoes_0] && CROP[B.rice_0]);
  assert.ok(run(B.rich_farmland) > run(B.farmland_wet), 'rich soil beats wet farmland');
  const w = new FakeWorld(); w.skyExposed = () => true; w.set(0, 0, 0, B.dirt); w.set(0, 1, 0, B.rice_0);
  for (let i = 0; i < 300; i++) K.riceTick({ world: w }, 0, 1, 0, w.get(0, 1, 0), () => 0);
  assert.equal(w.get(0, 1, 0), B.rice_0, 'dry rice never grows');
  w.set(1, 1, 0, B.water);
  for (let i = 0; i < 10; i++) K.riceTick({ world: w }, 0, 1, 0, w.get(0, 1, 0), () => 0);
  assert.equal(w.get(0, 1, 0), B.rice_3);
  assert.ok(K.WILD_CROPS.every(c => B[c.block] !== undefined));
  // compost turns into rich soil
  const c = new FakeWorld(); c.set(0, 0, 0, B.organic_compost); K.compostTick({ world: c }, 0, 0, 0, () => 0); assert.equal(c.get(0, 0, 0), B.rich_soil);
});

test('feasts serve portions; Nourishment stops hunger drain, Comfort sheds slowness', () => {
  const fp = K.feastProfile(0);
  assert.ok(fp.nutrition >= 4 && fp.effects.some(e => e.key === 'nourishment'));
  const p = { health: 20, food: 15, exhaustion: 3, fx: null }; p.fx = new Effects(p);
  p.fx.add('nourishment', 1, 100); p.fx.add('comfort', 1, 100); p.fx.add('slow', 1, 100);
  K.tickFoodEffects(p);
  assert.equal(p.exhaustion, 0); assert.ok(!p.fx.has('slow'));
  assert.ok(EFFECTS.nourishment && EFFECTS.comfort);
});

test('pot food tooltip shows the first portion, the next one in line, and every effect', () => {
  const id = B.kitchen_slush, d = ITEMS[id];
  const a = { name: 'slush', nutrition: 4, saturation: 2.4, effects: [{ key: 'swift', level: 1, ticks: 600, chance: 0.5 }], color: '#a08060' };
  const b = { name: 'slush', nutrition: 2, saturation: 1, effects: [{ key: 'slow', level: 1, ticks: 200, chance: 1 }], cures: 0.3, color: '#608040' };
  const lines = d.tipOf({ id, n: 5, food: a, dishes: [{ food: b, n: 2 }, { food: a, n: 3 }] }).lines.map(l => l.text);
  assert.match(lines[0], /^First \(×3\): slush {2}\+4 food/);
  assert.ok(lines.some(l => /swift 30s \(50%\)/.test(l)));
  assert.ok(lines.some(l => /^Next \(×2\): slush {2}\+2 food/.test(l)));
  assert.ok(lines.some(l => /slow 10s/.test(l)) && lines.some(l => /cures poison/.test(l)));
  const one = d.tipOf({ id, n: 2, food: a }).lines.map(l => l.text);
  assert.match(one[0], /^slush {2}\+4 food/);
});

test('dynamic dishes: recipes, gold amplifies within caps, home aura lends abilities', () => {
  const g = (n, c = 1) => ({ id: B[n], n: c });
  const burger = [g('bun'), g('beef_patty'), g('tomato')];
  assert.equal(matchRecipe(groupInputs(burger), 0).key, 'hamburger');
  assert.equal(matchRecipe(groupInputs([g('bread'), g('cooked_bacon')]), 0).key, 'sandwich');
  const plain = computeProfile(burger, { water: 0, kind: 'metal' }).profile;
  const gold = computeProfile([...burger, g('gold_ingot')], { water: 0, kind: 'metal' }).profile;
  const lots = computeProfile([...burger, g('gold_ingot', 9)], { water: 0, kind: 'metal' }).profile;
  assert.ok(gold.effects.length >= plain.effects.length && gold.gilded > 0 && lots.gilded <= 1);
  assert.ok(lots.effects.every(e => e.level <= 2 && e.ticks <= 6000));
  const home = computeProfile(burger, { water: 0, kind: 'metal', home: { mag: 0.6, asp: { might: 0.5 } } }).profile;
  assert.ok(home.home?.includes('might'));
  for (const k of ['tomato_soup', 'carbonara', 'cheeseburger', 'shepherds_pie_portion', 'burger_platter_burger_0'.replace('_0', '')]) assert.ok(B[k] >= 1800 && B[k] < 2000, k);
  assert.ok(B.burger_platter_0 >= 30200 && ITEMS[B.burger_platter_0].isBlock);
});

test('placed dishes keep their profile; wild crops chooser', () => {
  assert.ok(B.placed_hamburger >= 30260 && BLOCKS[B.placed_hamburger].placedDish === 'hamburger');
  const world = new FakeWorld();
  world.set(0, 5, 0, B.stone);
  const be = { stack: null }; const game = { world, player: { sneak: true, food: 5, consumeHeld() {}, held() {} }, blockEntity: () => be, audio: {}, events: { emit() {} } };
  const food = { v: 1, name: 'hamburger', nutrition: 8, saturation: 6, effects: [], toxicity: 0, cures: 0 };
  assert.ok(K.placeDish(game, { x: 0, y: 5, z: 0, n: [0, 1, 0] }, { id: B.hamburger, n: 1, food }));
  assert.equal(world.get(0, 6, 0), B.placed_hamburger);
  assert.ok(K.plateUse({ game, x: 0, y: 6, z: 0 }) && game.player.food >= 13 && world.get(0, 6, 0) === 0);
  assert.equal(K.wildCropAt(0.8, 0.5, 'grass', false, () => 0), 'tomatoes_3');
});
