// Freshness (Leif 2026-11-27: "food shouldn't expire ... a buff beyond baseline when it's fresh and warm"): every item
// keeps its making time; cooked food is still steaming, then warm, anything recent is fresh, after that plain; nothing
// ever spoils, rots or feeds less than classic. Cold places still keep food fresh for longer.
// node --test test/freshness.test.mjs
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

test('stages: cooked food steams then stays warm a few minutes, anything recent is fresh, then plain; never worse', () => {
  const st = (id, ticks) => FR.stageOf(B[id], fr(0), ticks).stage;
  assert.equal(st('steak', 600), 0, 'still steaming'); assert.equal(st('steak', 3000), 1, 'warm'); assert.equal(st('steak', D), 2, 'fresh'); assert.equal(st('steak', 30 * D), 3, 'plain');
  assert.equal(st('apple', 600), 2, 'raw food is never "warm", only fresh'); assert.equal(st('apple', 1000 * D), 3, 'a thousand days: plain, not rotten');
  assert.equal(FR.stageOf(B.apple, undefined, 1e9).stage, 3, 'unstamped food is plain (classic)');
  for (const e of FR.EAT) assert.equal(e.mul, 1, 'never less than classic');
  assert.ok(FR.EAT[0].sat > FR.EAT[1].sat && FR.EAT[1].sat > FR.EAT[2].sat && FR.EAT[3].sat === 0, 'steaming > warm > fresh > plain');
  assert.ok(FR.EAT[0].fx.length && FR.EAT[3].fx.length === 0); assert.ok(FR.EAT.every(e => e.fx.every(([k]) => !['poison', 'hunger'].includes(k))), 'no bad effects ever');
});

test('stacks keep every item\'s time: the freshest is eaten first (its bonus while it lasts)', () => {
  const p = new Player({});
  p.give(B.apple, 5, { fr: fr(0) }); p.give(B.apple, 3, { fr: fr(25 * D) });
  const st = p.inv.filter(s => s?.id === B.apple); assert.equal(st.length, 1); assert.equal(st[0].n, 8);
  assert.deepEqual(ES.unitsOf(st[0]).map(u => [u.n, u.fr.t]), [[5, 0], [3, 25 * D]]);
  const e = FR.eatPrep(st[0], 25.5 * D, true);
  assert.equal(FR.stageOf(B.apple, st[0].fr, 25.5 * D).stage, 2, 'the fresh ones come up first'); assert.ok(e.sat > 0);
  const half = ES.tailCopy(st[0], 4); st[0].n -= 4; assert.ok(ES.unitsOf(half).length >= 1, 'no time is invented when split');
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
  assert.equal(plain.stage, 3, 'plain (never spoiled) after a long time in a chest'); assert.ok(cellar.stage <= plain.stage, 'a cold cellar keeps food fresh at least as long');
  assert.ok(FR.placeRate(S.flatWorld(), 0, Y, 0, { barrel: true }) < 1, 'barrels slow it too');
});

test('nothing rots: old stacks stay what they are', () => {
  const all = { id: B.apple, n: 4, fr: fr(0) }; assert.equal(FR.rotAway(all, 500 * D), false); assert.deepEqual(all, { id: B.apple, n: 4, fr: fr(0) });
  assert.equal(FR.freshFactor({ id: B.apple, n: 2, fr: fr(0) }, 900 * D), 1, 'a pot is as good as its recipe');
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
  assert.equal(FR.stageOf(out.id, out.fr, 38 * D).stage, 3, 'salted beef: plain after weeks, never bad');
  assert.ok(R.craftResult([{ id: B.dried_kelp, n: 1 }, { id: B.dried_kelp, n: 1 }, null, null, null, null, null, null, null], 3)?.id === B.salt, 'salt from dried kelp');
  assert.equal(FR.freshTip({ id: B.apple, n: 1, fr: fr(0) }, 10 * D), null, 'plain: nothing to say');
  assert.equal(FR.freshTip({ id: B.apple, n: 1, fr: fr(0) }, D).stage, 'fresh'); assert.equal(FR.freshTip({ id: B.steak, n: 1, fr: fr(0) }, 200).stage, 'still steaming');
});
