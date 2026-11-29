// Great furnaces and empowered metal (src/magic/forge.js, src/magic/forgesys.js, src/cooking.js kilnTick; Leif
// 2026-11-29: "the furnace should actually work ... bigger furnaces by surrounding furnaces with lava and power ...
// legendary powerful evil and/or good ore" and "keep the core Minecraft normal"): a bare kiln is exactly classic;
// structures are detected, tiered and cached; heat speeds smelting and saves fuel; empowerment is rare at the top
// and takes the place's polarity; the chain (mined, smelted, made, enchanted) stacks under a diminishing cap;
// everything survives a save.
import test from 'node:test';
import assert from 'node:assert/strict';
import { BY_NAME as B, ITEMS } from '../src/blocks.js';
import '../src/gameplay_blocks.js';
import '../src/content/works.js';
import * as R from '../src/recipes.js';
import { BE_TICK, SERVICES } from '../src/registry.js';
import * as CK from '../src/cooking.js';
import * as FG from '../src/magic/forge.js';
import { GREAT_FURNACE_PLAN, forgeCache, kilnOpts } from '../src/magic/forgesys.js';
import { powerFactors, POWER_MAX, LEGEND_MAX } from '../src/magic/whisper.js';
import { craftedEss, originEss } from '../src/magic/essence.js';
import { statDef } from '../src/matstats.js';
import { itemRarity } from '../src/stacking.js';
import { itemLines } from '../src/tiplines.js';
import { insertOne } from '../src/systems/parity/glimmer.js';
import { FakeWorld } from './fakeworld.mjs';

R.finalizeRecipes(true);
const K0 = [8, 64, 8];
function gameWith(world) {
  const ls = {};
  return { world, ticks: 0, player: null, particles: null, events: { on: (k, f) => (ls[k] ||= []).push(f), emit: (k, ...a) => (ls[k] || []).forEach(f => f(...a)) }, gen: null };
}
function build(w, plan, at = K0) { for (const [dx, dy, dz, n] of plan) w.set(at[0] + dx, at[1] + dy, at[2] + dz, B[n]); }
const kilnBE = (inp, fuel) => ({ type: 'kiln', slots: [inp, fuel, null], burn: 0, burnMax: 0, progress: 0 });
function run(g, be, at, ticks) { let t = 0; for (; t < ticks; t++) { g.ticks++; BE_TICK.kiln(g, be, ...at); } return t; }

test('a bare kiln is exactly classic: 200 ticks an item, coal smelts 8, lava leaves the bucket, progress falls back unlit', () => {
  forgeCache().clear();
  const w = new FakeWorld(), g = gameWith(w); w.set(...K0, B.kiln);
  const be = kilnBE({ id: B.raw_iron, n: 9 }, { id: B.coal, n: 1 });
  run(g, be, K0, 199); assert.equal(be.slots[2], null);
  run(g, be, K0, 1); assert.equal(be.slots[2].n, 1);
  assert.equal(w.get(...K0), B.kiln_lit, 'lit while burning');
  run(g, be, K0, 1400); assert.equal(be.slots[2].n, 8, 'one coal = 8 items');
  assert.equal(be.slots[2].ess, undefined, 'plain ingots stay plain');
  assert.ok(be.xp > 0, 'experience stored');
  assert.equal(be.forge, undefined); assert.equal(be.need, undefined);
  run(g, be, K0, 120); assert.equal(be.progress, 0); assert.equal(w.get(...K0), B.kiln, 'out of fuel: unlit, no progress');
  be.slots[1] = { id: B.lava_bucket, n: 1 }; run(g, be, K0, 50); assert.equal(be.slots[1].id, B.bucket, 'a lava bucket leaves its bucket');
  assert.equal(be.burnMax, 100 * 200);
  const p0 = be.progress; be.slots[0] = null; run(g, be, K0, 1); assert.equal(be.progress, 0, 'a lit kiln with nothing to do loses its progress');
  assert.ok(p0 > 0);
});

test('dynamic strength: no pattern needed, anything sensible counts, bare stays classic, names are only labels', () => {
  const at = (w, place) => FG.forgeOf((a, b, c) => w.get(a, b, c), ...K0, place);
  let w = new FakeWorld(); w.set(...K0, B.kiln);
  const bare = at(w); assert.equal(bare.tier, 0, 'bare'); assert.equal(bare.S, 0); assert.equal(FG.forgeName(bare), 'Kiln');
  w.set(K0[0] + 1, K0[1], K0[2], B.lava); const hot = at(w); assert.equal(hot.tier, 1, 'one lava beside it'); assert.equal(FG.forgeName(hot), 'Hot kiln');
  // a room of any masonry with no fire is just a room
  const room = (name, fire) => { const v = new FakeWorld(); v.set(...K0, B.kiln); for (let dx = -2; dx <= 2; dx++) for (let dz = -2; dz <= 2; dz++) for (let dy = 0; dy <= 2; dy++) if (Math.max(Math.abs(dx), Math.abs(dz)) === 2 || dy === 2) v.set(K0[0] + dx, K0[1] + dy, K0[2] + dz, B[name]); if (fire) v.set(K0[0] + 1, K0[1], K0[2], B.lava); return at(v); };
  assert.equal(room('stone_bricks', false).S, 0, 'no fire: classic');
  const stone = room('stone_bricks', true), cobble = room('cobblestone', true), deep = room('obsidian', true), wood = room('oak_planks', true);
  for (const r of [stone, cobble, deep, wood]) assert.ok(r.S > hot.S, 'any room round a hot kiln makes it stronger: ' + r.S + ' > ' + hot.S);
  assert.ok(deep.S > stone.S && stone.S > wood.S, `obsidian ${deep.S} > stone ${stone.S} > wood ${wood.S}`);
  assert.ok(Math.abs(stone.S - cobble.S) < 0.01, 'brick or cobble: the same masonry');
  // build the great furnace block by block: it only ever grows, and grows less with each block (saturating)
  w = new FakeWorld(); w.set(...K0, B.kiln); let prev = 0, grew = 0;
  for (const [dx, dy, dz, n] of GREAT_FURNACE_PLAN(3)) { w.set(K0[0] + dx, K0[1] + dy, K0[2] + dz, B[n]); const S = at(w).S; assert.ok(S >= prev - 1e-9, `never weaker by adding ${n}: ${S} < ${prev}`); if (S > prev) grew++; prev = S; }
  assert.ok(grew > 20, 'most blocks count somewhat: ' + grew);
  const f3 = at(w); assert.equal(FG.forgeName(f3), 'Great furnace', 'the great furnace example: ' + f3.S);
  assert.ok(f3.s.chimney >= 5 && f3.s.smithy > 0 && f3.s.bellows >= 1);
  w.set(K0[0] + 2, K0[1], K0[2] + 3, 0); assert.ok(at(w).S < f3.S, 'take the anvil: a little weaker, still a furnace');
  assert.ok(at(w).S > f3.S - 0.1);
  // shelves round a forge (a library-forge): the same shelves the enchanting table reads
  w.set(K0[0] + 2, K0[1], K0[2] + 3, B.anvil); for (let d = -3; d <= 3; d++) w.set(K0[0] + d, K0[1], K0[2] + 4, B.bookshelf);
  assert.ok(at(w).S > f3.S, 'shelves make it stronger too');
  // the legend forge wants a place of power; its lean names it
  w = new FakeWorld(); w.set(...K0, B.kiln); build(w, GREAT_FURNACE_PLAN(4));
  assert.ok(at(w).tier < 4, 'an ordinary place: ' + at(w).S);
  const evil = at(w, { evil: 0.7, holy: 0, mag: 0.7, home: 0, pol: -0.5 }), holy = at(w, { evil: 0, holy: 0.7, mag: 0.7, home: 0, pol: 0.6 });
  assert.equal(evil.tier, 4); assert.equal(FG.forgeName(evil), 'Hellforge');
  assert.equal(holy.tier, 4); assert.equal(FG.forgeName(holy), 'Sunforge');
  // a place of power alone does not make a forge of a lone lava block
  const v = new FakeWorld(); v.set(...K0, B.kiln); v.set(K0[0] + 1, K0[1], K0[2], B.lava);
  assert.equal(at(v, { evil: 0.9, holy: 0, mag: 0.9, home: 0 }).tier, 1, 'evil ground amplifies what is built, it does not build');
  // cheap: one scan is under a thousand reads
  let reads = 0; FG.scanForge(() => { reads++; return 0; }, 0, 64, 0); assert.ok(reads < 900, `${reads} reads`);
});

test('the forge cache rescans when a block near it changes, not otherwise', () => {
  forgeCache().clear();
  const w = new FakeWorld(), g = gameWith(w); w.set(...K0, B.kiln); build(w, GREAT_FURNACE_PLAN(3));
  const be = kilnBE(null, null);
  run(g, be, K0, 1); assert.equal(be.forge.t, 3); assert.equal(be.forge.nm, 'Great furnace'); const S0 = be.forge.S;
  assert.ok(be.forge.m >= 0 && be.forge.m <= 1 && be.forge.nx, 'a meter and a next block for the screen');
  for (let dy = 3; dy <= 7; dy++) { w.set(K0[0], K0[1] + dy, K0[2] - 1, 0); g.events.emit('neighbor', K0[0], K0[1] + dy, K0[2] - 1); }
  run(g, be, K0, 1); assert.ok(be.forge.S < S0, 'the chimney went: rescanned at once');
  const S1 = be.forge.S;
  for (let dy = 3; dy <= 7; dy++) w.set(K0[0], K0[1] + dy, K0[2] - 1, B.bricks);
  w.set(100, 64, 100, B.lava); g.events.emit('neighbor', 100, 64, 100);
  run(g, be, K0, 1); assert.equal(be.forge.S, S1, 'a far change does not rescan');
  g.events.emit('neighbor', K0[0], K0[1] + 5, K0[2] - 1); run(g, be, K0, 1); assert.equal(be.forge.S, S0);
});

test('heat: a great furnace smelts faster, gets more items from a coal, a chance of more ingots, and what a kiln cannot', () => {
  forgeCache().clear();
  const w = new FakeWorld(), g = gameWith(w); w.set(...K0, B.kiln); build(w, GREAT_FURNACE_PLAN(3));
  const be = kilnBE({ id: B.raw_iron, n: 64 }, { id: B.coal, n: 6 });
  run(g, be, K0, 1); const need = be.need;
  assert.ok(need < 200 * 0.65 && need >= 40, 'need ' + need);
  run(g, be, K0, 20000);
  const made = be.slots[2].n; assert.ok(made > 6 * 8, `six coal made ${made} (> 48)`);
  assert.ok(be.made < made, 'some ore gave two ingots');
  // the curves are continuous in S, and nothing at a bare kiln
  const f = FG.forgeOf((a, b, c) => w.get(a, b, c), ...K0);
  assert.equal(FG.needOf({ tier: 0, S: 0 }), 200); assert.equal(FG.burnMulOf(null), 1); assert.equal(FG.yieldOf({ tier: 1, S: 0.2 }), 0); assert.equal(FG.xpMulOf(null), 1);
  assert.ok(FG.needOf({ tier: 4, S: 1, heat: 4 }) >= 40, 'never faster than 5x');
  assert.ok(FG.yieldOf({ tier: 4, S: 1 }) <= 0.35 && FG.yieldOf({ tier: 3, S: 0.6 }) < FG.yieldOf({ tier: 4, S: 0.8 }));
  // forge-only recipes: a raw iron block melts into nine ingots at a Forge, never in a bare kiln
  assert.equal(FG.greatRecipe(B.raw_iron_block, 1), null);
  const gr = FG.greatRecipe(B.raw_iron_block, 3); assert.equal(gr.out, B.iron_ingot); assert.equal(gr.n, 9);
  const be2 = { ...CK.newKiln(), slots: [{ id: B.raw_iron_block, n: 1 }, { id: B.coal, n: 1 }, null] };
  for (let i = 0; i < 400 && be2.slots[0]; i++) CK.kilnTick(be2, 'kiln', kilnOpts(f));
  assert.equal(be2.slots[2].id, B.iron_ingot); assert.ok(be2.slots[2].n >= 9);
  const be3 = { ...CK.newKiln(), slots: [{ id: B.raw_iron_block, n: 1 }, { id: B.coal, n: 1 }, null] };
  for (let i = 0; i < 400; i++) CK.kilnTick(be3, 'kiln', kilnOpts({ tier: 0, heat: 0 }));
  assert.equal(be3.slots[2], null, 'a plain kiln cannot');
});

test('empowerment: never below tier 2, rare at the top, the place decides dark or bright', () => {
  for (const t of [0, 1]) for (let i = 0; i < 100; i++) assert.equal(FG.gradeRoll(t, i / 100), 0);
  const dist = t => { const c = [0, 0, 0, 0, 0]; for (let i = 0; i < 10000; i++) c[FG.gradeRoll(t, (i + 0.5) / 10000)]++; return c; };
  const d2 = dist(2), d3 = dist(3), d4 = dist(4);
  assert.equal(d2[3] + d2[4], 0); assert.equal(d3[4], 0, 'grade 4 only at a legend forge (or with strong ore)');
  assert.ok(d4[4] > 2000 && d4[4] < 3200, 'top grade ~28% of ore at a legend forge: ' + d4[4]);
  assert.ok(d2[0] > 3000, 'most forge metal stays plain');
  assert.ok(FG.gradeRoll(3, 0.35, 3) === 3 && FG.gradeRoll(3, 0.35, 0) === 2, 'deep ore reaches higher');
  const hell = { tier: 4, heat: 2.5, lean: -0.8 }, sun = { tier: 4, heat: 2.5, lean: 0.8 };
  const eh = FG.empowerEss(null, originEss('deep', 2), hell, 0.01, B.iron_ingot), es = FG.empowerEss(null, null, sun, 0.01, B.gold_ingot);
  assert.equal(eh.fg, 4); assert.ok(eh.pol < 0); assert.deepEqual(eh.ch.map(s => s[0]), ['m', 's']);
  assert.equal(es.fg, 4); assert.ok(es.pol > 0);
  assert.equal(FG.empowerEss(null, null, hell, 0.01, B.cooked_meat ?? B.steak), null, 'food is never empowered');
  assert.equal(FG.empowerEss(null, null, { tier: 1, heat: 0.3, lean: 0 }, 0.01, B.iron_ingot), null);
  assert.ok(FG.forgePrice(eh) > 0, 'dark power has a price'); assert.equal(FG.forgePrice(es), 0);
  assert.equal(itemRarity({ id: B.iron_ingot, n: 1, ess: eh }), 4, 'legendary');
  assert.ok(itemLines({ id: B.iron_ingot, n: 1, ess: eh }, ITEMS[B.iron_ingot]).some(l => /hellforge/.test(l.text)), 'the lore line tells where');
});

test('the chain stacks with a diminishing cap: modest for most, extraordinary only at the very top', () => {
  const one = FG.legendOf([['s', 2, 0, 'forge']]);
  assert.ok(one > 0 && one <= 0.25, 'one forge step is modest: ' + one);
  const top = [['m', 3, -1, 'cursed'], ['s', 4, -1, 'hell'], ['c', 4, -1, 'cursed'], ['e', 4, -1, 'cursed']];
  let prev = 0; for (let i = 1; i <= top.length; i++) { const l = FG.legendOf(top.slice(0, i)); assert.ok(l > prev); prev = l; }
  assert.ok(prev > 0.8 && prev < 1, 'top chain ' + prev);
  assert.ok(FG.legendOf([...top, ...top]) <= 1);
  const pf = powerFactors({ f: { dmg: 1.25, dur: 1.25 }, L: 1 });
  assert.ok(pf.dmg <= (1 + POWER_MAX) * (1 + LEGEND_MAX) + 1e-9 && pf.dmg >= 1.9, 'the best of the best: ' + pf.dmg);
  assert.equal(powerFactors(null), null); assert.equal(powerFactors({ v: 1, a: {} }), null, 'plain stays classic');
});

test('crafting and enchanting steps: forge metal and a place of power carry into gear; plain stays classic', () => {
  const sword = B.iron_sword, d = ITEMS[sword];
  const plainSt = { id: sword, n: 1 };
  assert.equal(FG.craftStep(plainSt, [{ id: B.iron_ingot, n: 1 }, { id: B.stick, n: 1 }], 0.1, { evil: 0, holy: 0, home: 0 }), false);
  assert.equal(plainSt.ess, undefined); assert.equal(statDef(plainSt), d, 'a plain sword is the classic sword');
  const hellIngot = { id: B.iron_ingot, n: 1, ess: FG.empowerEss(null, originEss('deep', 3), { tier: 4, heat: 3, lean: -0.9 }, 0.01, B.iron_ingot) };
  const st = { id: sword, n: 1 };
  assert.ok(FG.craftStep(st, [hellIngot, hellIngot, { id: B.stick, n: 1 }], 0.9, { evil: 0.8, holy: 0, home: 0.5, pol: -0.6 }, 7));
  assert.deepEqual(st.ess.ch.map(s => s[0]), ['m', 's', 'c']);
  assert.ok(st.ess.L > 0.6, 'L ' + st.ess.L); assert.ok(st.ess.pol < 0);
  assert.match(st.name, /^Hellforged /); assert.ok(st.ess.k2, 'a stacked ability');
  const sd = statDef(st); assert.ok(sd.damage > d.damage * 1.3 && sd.damage <= d.damage * (1 + LEGEND_MAX) + 0.01, `damage ${d.damage} -> ${sd.damage}`);
  // enchanting in a cursed place lifts one enchantment, past its top at the very top
  st.ench = { sharpness: 5 };
  FG.enchantStep(st, 0.9, { evil: 0.8, holy: 0, home: 0.4, pol: -0.5 }, () => 5, 1);
  assert.equal(st.ess.ch.length, 4);
  // modest: a forge ingot crafted in an ordinary place
  const forgeIngot = { id: B.iron_ingot, n: 1, ess: FG.empowerEss(null, null, { tier: 2, heat: 0.8, lean: 0 }, 0.01, B.iron_ingot) };
  const st2 = { id: sword, n: 1 }; FG.craftStep(st2, [forgeIngot, { id: B.stick, n: 1 }], 0, { evil: 0, holy: 0, home: 0 });
  assert.ok(st2.ess.L > 0 && st2.ess.L < 0.3); assert.equal(st2.name, undefined, 'no name for a modest thing');
  // boats are faster
  const boat = { id: B.boat, n: 1 }; FG.craftStep(boat, [forgeIngot], 0.9, { evil: 0, holy: 0.8, home: 0.5, pol: 0.5 });
  assert.ok(boat.ess.L > 0);
});

test('save round trip: forge metal, its chain, a forged kiln and iron blocks keep it', () => {
  const e = FG.empowerEss(null, originEss('deep', 2), { tier: 3, heat: 1.6, lean: 0.6 }, 0.01, B.iron_ingot);
  const be = { type: 'kiln', slots: [null, null, { id: B.iron_ingot, n: 3, ess: e }], burn: 0, burnMax: 0, progress: 0, forge: { t: 3, nm: 'Great furnace', l: 0.6 } };
  const back = JSON.parse(JSON.stringify(be));
  assert.deepEqual(back.slots[2].ess, e); assert.equal(back.forge.t, 3);
  const block = craftedEss(Array.from({ length: 9 }, () => ({ id: B.iron_ingot, n: 1, ess: e })), false);
  assert.equal(block.fg, e.fg); assert.deepEqual(block.ch, e.ch); assert.equal(block.pol, e.pol);
});

test('hoppers: beside a kiln they feed only fuel (classic)', () => {
  const be = kilnBE(null, null);
  assert.equal(insertOne(be, { id: B.raw_iron, n: 4 }, 'side'), false);
  assert.equal(insertOne(be, { id: B.coal, n: 4 }, 'side'), true); assert.equal(be.slots[1].id, B.coal);
  assert.equal(insertOne(be, { id: B.raw_iron, n: 4 }, 'top'), true); assert.equal(be.slots[0].id, B.raw_iron);
});

test('hooks for other builders: SERVICES.forge', () => {
  assert.equal(typeof SERVICES.forge.at, 'function'); assert.equal(typeof SERVICES.forge.smithValue, 'function');
  assert.equal(SERVICES.forge.smithValue({ id: B.iron_ingot, n: 1 }), 1);
  assert.ok(SERVICES.forge.plan(4).length > 60); assert.ok(SERVICES.forge.plan(1).length >= 2);
  assert.ok(B.forge_bricks !== undefined);
  assert.ok(R.RECIPES.some(r => r.out === B.forge_bricks), 'forge brick recipe');
});
