// Freshness: food ages per item from its making time (no per-tick cost), stages lower its worth, cold and closed
// places and preserving slow it, stacks keep every item's age (oldest eaten first), pots taste stale ingredients,
// whole rotten stacks become rotten food. node --test test/freshness.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import * as S from './aura-scenes.mjs';
import { fakeGame } from './fakeworld.mjs';
import { Player } from '../src/player.js';
import * as FR from '../src/magic/freshness.js';
import * as ES from '../src/magic/essence.js';
import * as AU from '../src/magic/aura.js';
import * as R from '../src/recipes.js';
import { computeProfile } from '../src/kitchen/profile.js';

const B = S.B, Y = S.G0 + 1, D = FR.DAY;
const fr = t => FR.stampOf(t);

test('stages by kind (balance.js FRESHNESS, gentle): meat 10 days, fruit 15, cooked 20, roots 40, preserved x4, honey and elixirs forever', () => {
  const st = (id, days, k) => FR.stageOf(B[id], { ...fr(0), ...(k ? { k } : {}) }, days * D).stage;
  assert.deepEqual([10, 20, 35, 50].map(d => st('apple', d)), [0, 1, 2, 3], 'apple: fresh 15 days, stale, spoiled, rotten');
  assert.equal(st('raw_beef', 9), 0, 'meat keeps 10 days'); assert.equal(st('raw_beef', 12), 1); assert.equal(st('steak', 19), 0);
  assert.equal(st('carrot', 39), 0); assert.equal(st('raw_beef', 39, 'salted'), 0, 'salted meat ~40 days'); assert.equal(st('raw_beef', 41, 'salted'), 1);
  assert.equal(st('honey_bottle', 1000), 0); assert.equal(FR.shelfLife(B.elixir_life), 0, 'elixirs are not perishable');
  assert.equal(FR.stageOf(B.apple, undefined, 1e9).stage, 0, 'unstamped food is fresh (classic until first seen)');
  // eating: stale feeds less, spoiled can hurt; fresh is classic
  assert.equal(FR.EAT[0].mul, 1); assert.equal(FR.EAT[1].mul, 0.9); assert.equal(FR.EAT[1].fx.length, 0, 'stale: small penalty, no effects');
  assert.equal(FR.EAT[2].mul, 0.7); assert.ok(FR.EAT[2].fx.length); assert.equal(FR.EAT[3].mul, 0.4);
});

test('stacks keep every item\'s age: different ages merge into one stack, the oldest is eaten first', () => {
  const p = new Player({});
  p.give(B.apple, 5, { fr: fr(0) }); p.give(B.apple, 3, { fr: fr(25 * D) });
  const st = p.inv.filter(s => s?.id === B.apple); assert.equal(st.length, 1); assert.equal(st[0].n, 8);
  assert.deepEqual(ES.unitsOf(st[0]).map(u => [u.n, u.fr.t]), [[5, 0], [3, 25 * D]]);
  const e = FR.eatPrep(st[0], 32 * D, true);
  assert.equal(FR.stageOf(B.apple, st[0].fr, 32 * D).stage, 2, 'the oldest (spoiled) comes up first'); assert.equal(e.mul, 0.7);
  st[0].n--; assert.deepEqual(ES.unitsOf(st[0]).map(u => [u.n, u.fr.t]), [[3, 25 * D], [4, 0]]);
  const top = { id: B.apple, n: 2, units: [{ ess: null, n: 1, fr: fr(0) }, { ess: null, n: 1, fr: fr(25 * D) }], fr: fr(25 * D) };
  assert.equal(FR.eatPrep(top, 32 * D, false).mul, 1, 'classic-like: the top one (fresh) when eatOldest is off');
  // no essence or age is invented when stacks are split and merged
  const half = ES.tailCopy(st[0], 4); st[0].n -= 4; assert.deepEqual(ES.unitsOf(half).map(u => u.fr.t), [0]);
});

test('preservation: a cold cellar with ice keeps food far longer than a plain chest; credited while away', () => {
  const run = (cold) => {
    const w = S.flatWorld(); AU.resetAura();
    const y = cold ? S.G0 - 20 : Y;
    if (cold) for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) w.set(dx, y, dz, B.packed_ice ?? B.ice);
    const g = fakeGame(w, { systems: [AU.AuraSystem] }); g.gen = { lodSample: () => ({ h: S.G0 }) };
    g.blockEntities = new Map([[`0:0,${y},0`, { type: 'chest', items: [{ id: B.apple, n: 10 }] }]]);
    g.player = { pos: { x: 0.5, y: Y, z: 0.5 }, held: () => null, inv: [] };
    g.run(400);                          // first look: stamped
    g.ticks += 32 * D; g.run(400);       // 32 days away, then back: the whole time is credited at the place's rate
    const st = g.blockEntities.get(`0:0,${y},0`).items[0];
    return { stage: FR.stageOf(st.id, st.fr, g.ticks).stage, id: st.id };
  };
  const plain = run(false), cellar = run(true);
  console.log('apples after 32 days: plain chest', JSON.stringify(plain), 'icy cellar', JSON.stringify(cellar));
  assert.equal(plain.stage, 2, 'spoiled in a plain chest'); assert.equal(cellar.stage, 0, 'still fresh in an icy cellar');
  assert.ok(FR.placeRate(S.flatWorld(), 0, Y, 0, { barrel: true }) < 1, 'barrels slow it too');
});

test('rotten stacks become rotten food; mixed stacks keep their fresher items', () => {
  const all = { id: B.apple, n: 4, fr: fr(0) }; assert.ok(FR.rotAway(all, 50 * D)); assert.deepEqual(all, { id: B.rotten_food, n: 4 });
  const mixed = { id: B.apple, n: 4, units: [{ ess: null, n: 2, fr: fr(0) }, { ess: null, n: 2, fr: fr(45 * D) }], fr: fr(45 * D) };
  assert.equal(FR.rotAway(mixed, 50 * D), false); assert.equal(mixed.id, B.apple);
});

test('the pot tastes its ingredients: stale food makes a poorer, less wholesome pot', () => {
  const ins = fz => [{ id: B.raw_beef, n: 2, ...(fz < 1 ? { fz } : {}) }, { id: B.carrot, n: 2, ...(fz < 1 ? { fz } : {}) }];
  const fresh = computeProfile(ins(1), { water: 1 }).profile, stale = computeProfile(ins(0.5), { water: 1 }).profile;
  console.log('pot: fresh', fresh.nutrition, fresh.aspects.poison || 0, 'stale', stale.nutrition, stale.aspects.poison || 0);
  assert.ok(stale.nutrition < fresh.nutrition && (stale.aspects.poison || 0) > (fresh.aspects.poison || 0));
});

test('salting and making: crafted food is as old as its oldest input; salt preserves it; tooltips mark the stage', () => {
  R.finalizeRecipes(true); AU.addAuraRecipes(R);
  const g = fakeGame(S.flatWorld(), { systems: [AU.AuraSystem] }); g.blockEntities = new Map(); g.player = { pos: { x: 0, y: Y, z: 0 }, held: () => null, inv: [] }; g.ticks = 3 * D; g.run(1);
  const raw = { id: B.raw_beef, n: 1, fr: fr(1 * D) }, salt = { id: B.salt, n: 1 };
  const out = R.craftResult([raw, salt, null, null, null, null, null, null, null], 3);
  assert.ok(out && out.id === B.raw_beef, 'salting recipe');
  assert.deepEqual(out.fr, { t: D, k: 'salted' });
  assert.equal(FR.stageOf(out.id, out.fr, 38 * D).stage, 0, 'salted beef keeps ~40 days');
  assert.ok(R.craftResult([{ id: B.dried_kelp, n: 1 }, { id: B.dried_kelp, n: 1 }, null, null, null, null, null, null, null], 3)?.id === B.salt, 'salt from dried kelp');
  assert.equal(FR.freshTip({ id: B.apple, n: 1, fr: fr(0) }, 10 * D), null);
  assert.equal(FR.freshTip({ id: B.apple, n: 1, fr: fr(0) }, 35 * D).stage, 'spoiled');
});
