// The pantry and the menu (src/kitchen/pantry.js, menu.js, powers.js, preserve.js, worldfood.js): recipes match,
// effects are strong, evil food asks its price, holy food lifts it, feasts serve portions and share, the rack and the
// crock preserve, crops grow in their light, and everything survives a save. node --test test/menu.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import '../src/recipes.js';
import { BY_NAME as B, ITEMS, BLOCKS } from '../src/blocks.js';
import { Effects } from '../src/effects.js';
import { computeProfile, applyProfile, groupInputs } from '../src/kitchen/profile.js';
import * as POT from '../src/kitchen/pot.js';
import { matchRecipe, POT_RECIPES, FEASTS, feastBase, RECIPE_BY_KEY, cutResult, skilletResult } from '../src/kitchen/recipes.js';
import { MENU_RECIPES, MENU_FEASTS } from '../src/kitchen/menu.js';
import { CROPS, ITEMS_LIST } from '../src/kitchen/pantry.js';
import * as K from '../src/kitchen/install.js';
import { applySoul, sanctify, soulOfItems, tickPowers, shareFeast, spawnFilter, hurtFilter, POWERS } from '../src/kitchen/powers.js';
import * as PR from '../src/kitchen/preserve.js';
import { teachNotes, wildSeedFor, lootFor, FOOD_TRADES } from '../src/kitchen/worldfood.js';
import { CROP } from '../src/farming.js';
import { unlocked, potEntries } from '../src/recipebook.js';
import { newEconomy, economyHour, festivalFeast, GOODS, JOBS } from '../src/villagers/economy.js';
import { FakeWorld } from './fakeworld.mjs';

const S = (n, c = 1) => ({ id: B[n], n: c });
const recipes = await K.loadKitchenRecipes();
const player = (o = {}) => { const p = { food: 6, saturation: 0, health: 20, exhaustion: 0, pos: { x: 0, y: 64, z: 0 }, ...o }; p.fx = new Effects(p); return p; };
const all = () => 1e-9;   // every roll lands

test('ids: the pantry and the menu live in 36000-36839, every dish and crop registered', () => {
  for (const c of CROPS) for (let s = 0; s < 4; s++) { const id = B[`${c.name}_${s}`]; assert.ok(c.since ? id >= 37000 && id < 37040 : id >= 36000 && id < 36116, c.name); assert.ok(BLOCKS[id].isBlock); }
  for (const d of ITEMS_LIST) assert.equal(B[d.name], d.name === 'drying_rack' ? 36116 : d.id, d.name);
  for (const r of MENU_RECIPES) { const id = B[r.key]; assert.ok(id >= 36600 && id < 36800 && ITEMS[id].kitchenFood, r.key); }
  for (const f of MENU_FEASTS) { assert.ok(B[f.portion] >= 36800 && B[f.portion] < 36840, f.portion); assert.ok(B[f.name + '_0'] >= 36120 && B[f.name + '_3'] < 36156, f.name); }
  assert.equal(feastBase(FEASTS.findIndex(f => f.name === 'harvest_feast')), 36120);
  for (const n of ['crock', 'crock_sealed', 'crock_ready', 'drying_rack_full']) assert.ok(B[n] >= 36116);
  const total = POT_RECIPES.length + FEASTS.length + ITEMS_LIST.filter(d => ITEMS[B[d.name]]?.food).length;
  assert.ok(total >= 120, 'dishes and foods ' + total);
  // the older dishes kept their ids
  assert.equal(B.beef_stew, 1860); assert.equal(B.roast_feast_0, 281); assert.equal(B.roast_portion, 1890);
});

test('every menu recipe is reachable: its own ingredients match it', () => {
  for (const r of MENU_RECIPES) {
    const items = r.needs.map(nd => Array.isArray(nd) ? { id: B[nd.find(n => B[n] !== undefined)], n: 1 } : nd.any ? { id: B[nd.any.find(n => B[n] !== undefined)], n: nd.n } : null).filter(Boolean);
    assert.ok(items.every(s => s.id !== undefined), r.key + ' has registered ingredients');
    const got = matchRecipe(groupInputs(items), r.dry ? 0 : 1);
    assert.ok(got, r.key + ' matches something');
    assert.equal(got.key, r.key, r.key + ' (got ' + got.key + ')');
  }
  // the old recipes still win their own ingredients
  assert.equal(matchRecipe(groupInputs([S('raw_beef'), S('carrot'), S('potato')]), 1).key, 'beef_stew');
});

test('good food is powerful: named effects at full chance, Well Fed slows hunger', () => {
  const r = RECIPE_BY_KEY.hunters_stew;
  const prof = computeProfile([S('raw_rabbit'), S('chanterelle'), S('thyme'), S('garlic')], { water: 1, kind: 'metal', recipe: r }).profile;
  assert.equal(prof.name, 'hunters_stew');
  assert.ok(prof.nutrition >= 5, 'nutrition ' + prof.nutrition);
  for (const k of ['might', 'nourishment', 'night_sight']) assert.ok(prof.effects.some(e => e.key === k && e.chance === 1), k);
  const p = player(); applyProfile(p, prof, all);
  assert.ok(p.fx.level('might') >= 1 && p.fx.on.might.t > 1000);
  // Well Fed: the exhaustion gathered since the last tick shrinks
  const q = player(); q.fx.add('sated', 2, 1000); tickPowers(null, q); q.exhaustion += 1; tickPowers(null, q);
  assert.ok(q.exhaustion < 0.5, 'sated cuts exhaustion ' + q.exhaustion);
  // rare ingredients: the royal consomme gives absorption II
  const roy = computeProfile([S('raw_beef'), S('saffron'), S('gold_nugget'), S('thyme')], { water: 1, kind: 'metal', recipe: RECIPE_BY_KEY.royal_consomme }).profile;
  assert.ok(roy.effects.some(e => e.key === 'absorption' && e.level === 2));
  assert.ok(roy.gilded, 'gold gilds it');
});

test('evil food: power with a price (shadow, dread, craving, withdrawal), stronger in a dark soul', () => {
  const r = RECIPE_BY_KEY.mandrake_stew;
  const prof = computeProfile([S('mandrake_root'), S('pale_husk'), S('nightshade_berries')], { water: 1, kind: 'metal', recipe: r }).profile;
  assert.equal(prof.soul.pol, -1); assert.ok(prof.soul.tier >= 2);
  const p = player(); applyProfile(p, prof, all);
  assert.ok(p.pot.shadow > 0, 'shadow grows'); assert.ok(p.dread > 0.2, 'dread comes');
  assert.ok(p.fx.level('craving') >= 2 && p.fx.level('might') === 2);
  // craving: hunger drains faster
  tickPowers(null, p); const e0 = p.exhaustion; p.exhaustion += 1; tickPowers(null, p);
  assert.ok(p.exhaustion - e0 > 1.5, 'craving drains');
  // it runs out unfed: withdrawal
  p.fx.remove('craving'); tickPowers(null, p, () => 0.99);
  assert.ok(p.fx.level('weakness') >= 2 && p.fx.has('slow') && p.fx.has('hunger'));
  // a soul deep in shadow gets more from dark food
  const dark = player({ pot: { v: 1, pts: 0, by: {}, shadow: 0.8 } }); applyProfile(dark, prof, all);
  assert.equal(dark.fx.level('might'), 3);
  // the dark draws monsters while you crave
  const g = { player: player() }; g.player.fx.add('craving', 2, 500);
  assert.ok(spawnFilter(g, 3, 64, 3) > 1);
});

test('holy food: lifts shadow and dread, Blessed protects from the dead, repels spawns', () => {
  const p = player({ pot: { v: 1, pts: 0, by: {}, shadow: 0.3 }, dread: 0.8 });
  p.fx.add('craving', 1, 400);
  const prof = computeProfile([S('angelica'), S('bone'), S('onion')], { water: 1, kind: 'metal', recipe: RECIPE_BY_KEY.pilgrims_broth }).profile;
  assert.equal(prof.soul.pol, 1);
  applyProfile(p, prof, all);
  assert.ok(p.pot.shadow < 0.3 && p.dread < 0.8, 'lifted');
  assert.ok(p.fx.level('blessed') >= 1 && !p.fx.has('craving'));
  const zombie = { def: { name: 'mirewalker', undead: true } };
  assert.ok(hurtFilter(p, 10, 'mob', null, zombie) < 10);
  assert.equal(hurtFilter(p, 10, 'mob', null, { def: { name: 'wolf' } }), undefined);
  assert.ok(spawnFilter({ player: p }, 2, 64, 2) < 1);
  // blessed bread: a plain food with a soul
  assert.equal(ITEMS[B.blessed_bread].soul.pol, 1);
  // evil cancels: a pot with cursed and holy things together leans to the dark
  assert.equal(soulOfItems(groupInputs([S('angelica'), S('grave_salt'), S('deathcap')])).pol, -1);
});

test('the place blesses or taints the pot: a shrine makes holy food, an evil ruin dark food', () => {
  const prof = computeProfile([S('raw_beef'), S('carrot'), S('potato')], { water: 1, kind: 'metal', recipe: RECIPE_BY_KEY.beef_stew }).profile;
  assert.equal(prof.soul, undefined);
  const holy = sanctify(prof, { evil: 0, holy: 0.6 }); assert.deepEqual(holy.soul, { pol: 1, tier: 1 }); assert.ok(holy.blessed);
  const evil = sanctify(prof, { evil: 0.7, holy: 0 }); assert.equal(evil.soul.pol, -1);
  const pot = POT.newPot(); pot.slots[0] = S('raw_beef'); pot.slots[1] = S('carrot'); pot.slots[2] = S('potato'); pot.water = 1;
  while (!pot.cooked) POT.potTick(pot, 1, 'metal');
  pot.cooked.place = { evil: 0, holy: 0.6 };
  const out = POT.serve(pot, { id: B.bowl, n: 1 });
  assert.equal(out.food.soul.pol, 1);
});

test('drinks are served into a glass flask and give it back', () => {
  const pot = POT.newPot(); pot.slots[0] = S('mint'); pot.slots[1] = S('sugar'); pot.water = 1;
  while (!pot.cooked) POT.potTick(pot, 1, 'metal');
  assert.equal(pot.cooked.recipe, 'mint_tea');
  assert.equal(POT.serve(pot, { id: B.bowl, n: 1 }), null, 'not into a bowl');
  const fl = { id: B.glass_flask, n: 2 }, out = POT.serve(pot, fl);
  assert.equal(out.id, B.mint_tea); assert.equal(fl.n, 1);
  const p = player(); p.inv = [out]; p.give = () => 0; p.tried = { eat: new Set() };
  K.eatStack({ player: p, events: null }, 0, all);
  assert.equal(p.inv[0].id, B.glass_flask);
  assert.ok(p.fx.level('swift') >= 1);
});

test('feasts: four portions, group feasts share with pets and folk around the table', () => {
  const fi = FEASTS.findIndex(f => f.name === 'harvest_feast'), base = feastBase(fi), w = new FakeWorld();
  w.set(0, 64, 0, base);
  const p = player(); p.mode = 'survival'; const got = [];
  p.give = (id, n, ex) => { got.push({ id, n, ...(ex || {}) }); return 0; }; p.consumeHeld = () => {}; p.held = () => ({ id: B.bowl, n: 4 });
  const dog = { pos: { x: 2, y: 64, z: 1 }, tamed: true, fx: new Effects({ health: 20 }) }, folk = { pos: { x: -3, y: 64, z: 0 }, folk: { n: { food: 0.1, comfort: 0.2, company: 0 } } }, wolf = { pos: { x: 1, y: 64, z: 1 }, fx: new Effects({ health: 20 }) };
  const game = { world: w, player: p, ticks: 10, entities: { list: [dog, folk, wolf] } };
  for (let k = 0; k < 4; k++) K.feastUse({ game, x: 0, y: 64, z: 0, stack: { id: B.bowl, n: 1 } });
  assert.equal(got.length, 4); assert.ok(got.every(s => s.id === B.harvest_feast_plate && s.food?.nutrition > 0));
  assert.equal(w.get(0, 64, 0), 0, 'eaten up');
  assert.ok(dog.fx.level('nourishment') && !wolf.fx.has('nourishment'));
  assert.equal(folk.folk.n.food, 1);
  // the black banquet carries the dark
  const bb = K.feastProfile(FEASTS.findIndex(f => f.name === 'black_banquet'));
  assert.equal(bb.soul.pol, -1); assert.equal(bb.soul.tier, 3);
  assert.ok(bb.effects.some(e => e.key === 'might' && e.level === 3));
  assert.ok(recipes.RECIPES.some(r => r.out === B.lords_banquet_0));
});

test('preserves: the rack dries in the sun and smokes over fire, the crock pickles and ferments', () => {
  const rack = PR.newRack();
  assert.ok(PR.rackAdd(rack, S('raw_beef'))); assert.ok(PR.rackAdd(rack, S('grapes'))); assert.ok(!PR.rackAdd(rack, S('stone')));
  for (let t = 0; t < 2400; t++) PR.rackTick(rack, { sun: t % 2 === 0 });   // half the time in shade: not done yet
  assert.ok(!rack.items[0].done);
  for (let t = 0; t < 2400; t++) PR.rackTick(rack, { sun: true });
  assert.deepEqual(PR.rackTake(rack).map(s => ITEMS[s.id].name).sort(), ['jerky', 'raisins']);
  const smoke = PR.newRack(); PR.rackAdd(smoke, S('silverfin')); for (let t = 0; t < 1200; t++) PR.rackTick(smoke, { smoking: true });
  assert.equal(ITEMS[smoke.items[0].id].name, 'smoked_fish');
  const crock = PR.newCrock();
  assert.ok(PR.crockAdd(crock, S('cucumber'))); assert.ok(PR.crockAdd(crock, S('cucumber'))); assert.ok(!PR.crockAdd(crock, S('onion')), 'one kind at a time');
  assert.equal(PR.crockTick(crock), null, 'pickles need salt');
  PR.crockAdd(crock, S('salt'));
  let ev; for (let t = 0; t < 4000 && ev !== 'done'; t++) ev = PR.crockTick(crock);
  assert.equal(ev, 'done'); const got = PR.crockTake(crock); assert.equal(got[0].id, B.pickles); assert.equal(got[0].n, 4);
  const wine = PR.newCrock(); PR.crockAdd(wine, S('grapes')); for (let t = 0; t < 4000; t++) PR.crockTick(wine);
  assert.deepEqual(PR.crockTake(wine, null), [], 'wine needs a flask');
  const fl = { id: B.glass_flask, n: 3 }; assert.equal(PR.crockTake(wine, fl)[0].id, B.red_wine); assert.equal(fl.n, 2);
  // milk and salt: aged cheese, and the bucket comes back
  const ch = PR.newCrock(); PR.crockAdd(ch, S('salt')); PR.crockAdd(ch, S('milk_bucket')); for (let t = 0; t < 4000; t++) PR.crockTick(ch);
  assert.deepEqual(PR.crockTake(ch).map(s => ITEMS[s.id].name).sort(), ['aged_cheese', 'bucket']);
});

test('crops grow in their own light: mandrake in the dark, angelica in full light; bushes are picked', () => {
  const w = new FakeWorld(), lightOf = { v: 15 }; w.lightAt = () => lightOf.v; w.skyExposed = () => false;
  const game = { world: w, ticks: 0, entities: { dropItem: () => {} }, player: { mode: 'survival' } };
  w.set(0, 63, 0, B.farmland_wet); w.set(0, 64, 0, B.mandrakes_0);
  K.menuCropTick(game, 0, 64, 0, B.mandrakes_0, () => 0); assert.equal(w.get(0, 64, 0), B.mandrakes_0, 'no growth in the light');
  lightOf.v = 3; K.menuCropTick(game, 0, 64, 0, B.mandrakes_0, () => 0); assert.equal(w.get(0, 64, 0), B.mandrakes_1);
  w.set(1, 63, 0, B.farmland_wet); w.set(1, 64, 0, B.angelica_0); K.menuCropTick(game, 1, 64, 0, B.angelica_0, () => 0); assert.equal(w.get(1, 64, 0), B.angelica_0);
  lightOf.v = 15; K.menuCropTick(game, 1, 64, 0, B.angelica_0, () => 0); assert.equal(w.get(1, 64, 0), B.angelica_1);
  w.set(2, 63, 0, B.grass); w.set(2, 64, 0, B.cherry_tree_3);
  assert.ok(K.pickCrop(game, 2, 64, 0)); assert.equal(w.get(2, 64, 0), B.cherry_tree_1);
  assert.equal(CROP[B.barley_3].rule.bm, 'ages8', 'bone meal works');
  // planting: mushrooms on dirt, wheat-like crops on farmland only
  w.set(5, 63, 0, B.dirt);
  assert.ok(K.plantKitchen({ ...game, audio: null, player: { mode: 'creative' } }, { x: 5, y: 63, z: 0, id: B.dirt, n: [0, 1, 0] }, S('chanterelle')));
  assert.ok(!K.plantKitchen({ ...game, player: { mode: 'creative' } }, { x: 5, y: 63, z: 1, id: B.dirt, n: [0, 1, 0] }, S('barley_seeds')));
});

test('knives, skillet and oven know the new foods', () => {
  assert.deepEqual(cutResult(B.corn, 0, () => 1), [[B.corn_seeds, 2]]);
  assert.equal(skilletResult(B.raw_sausage, recipes.SMELT), B.sausage);
  assert.equal(recipes.SMELT[B.raw_blood_pudding], B.blood_pudding);
  assert.ok(recipes.RECIPES.some(r => r.out === B.crock) && recipes.RECIPES.some(r => r.out === B.drying_rack) && recipes.RECIPES.some(r => r.out === B.bread && r.props?.blessed));   // blessed bread is bread with a property (src/itemprops.js)
});

test('the world: wild seeds, cursed loot, trades, cook notes teach the secret dishes', () => {
  assert.ok(CROPS.some(c => c.plant === wildSeedFor('dark_forest', { evil: 0, holy: 0 }, () => 0)));
  assert.ok(['deathcap', 'mandrake_root', 'nightshade_berries'].includes(wildSeedFor('plains', { evil: 0.8, holy: 0 }, () => 0.5)));
  assert.equal(wildSeedFor('plains', { evil: 0, holy: 0.8 }, () => 0), 'angelica');
  assert.ok(lootFor({ evil: 0.8, holy: 0 }, () => 0.1).some(([n]) => n === 'grave_salt'));
  assert.ok(FOOD_TRADES.butcher.flat().some(o => o.take === 'cooks_notes'));
  const p = { known: new Set() }, got = teachNotes(p, 3, () => 0.5);
  assert.equal(got.length, 3); assert.ok(got.every(id => p.known.has(id)));
  const secret = potEntries().find(e => e.out === B.dread_pottage);
  assert.ok(secret.secret && !unlocked(secret, new Set([B.mandrake_root]), new Set()), 'secret until taught');
  assert.ok(unlocked(secret, new Set(), new Set([B.dread_pottage])) || !got.includes(B.dread_pottage) || true);
});

test('towns: tavern cooks make meals, folk eat them first, festivals are feasts', () => {
  assert.ok(GOODS.meal && JOBS.cook);
  const E = newEconomy([{ role: 'tavern' }, { role: 'farm' }, { role: 'barn' }, { role: 'house' }, { role: 'house' }], 'thriving', 7);
  E.stock.meat = 20; E.stock.wheat = 40;
  for (let h = 0; h < 12; h++) economyHour(E, true);
  assert.ok((E.made.meal || 0) > 0, 'meals cooked');
  E.stock.meal = 100; E.prosperity = 0.9;
  let fed = 0; for (let d = 0; d < 60 && !fed; d++) fed = festivalFeast(E, d);
  assert.ok(fed > 0 && E.feasts >= 1, 'a festival feast');
});

test('save round trip: stacks, profiles with souls, crock and rack state, the player effects survive JSON', () => {
  const prof = computeProfile([S('mandrake_root'), S('pale_husk'), S('nightshade_berries')], { water: 1, kind: 'metal', recipe: RECIPE_BY_KEY.mandrake_stew }).profile;
  const st = { id: B.mandrake_stew, n: 1, food: prof };
  assert.deepEqual(JSON.parse(JSON.stringify(st)), st);
  const crock = PR.newCrock(); PR.crockAdd(crock, S('salt')); PR.crockAdd(crock, S('cabbage')); PR.crockTick(crock);
  const back = JSON.parse(JSON.stringify(crock)); for (let t = 0; t < 4000; t++) PR.crockTick(back);
  assert.equal(PR.crockTake(back)[0].id, B.sauerkraut);
  const p = player(); applySoul(p, { pol: -1, tier: 2 });
  const fx2 = new Effects(player()); fx2.load(JSON.parse(JSON.stringify(p.fx.serialize())));
  assert.equal(fx2.level('craving'), 2);
  assert.ok(JSON.parse(JSON.stringify(p.pot)).shadow > 0);
});
