// Essence: every stack and block an individual. Natural essence by location (deterministic), placed -> mined round
// trip, stack merge rules, migration of old fields, charging places, save/load and perf.
// node --test test/essence.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import * as S from './aura-scenes.mjs';
import { fakeGame } from './fakeworld.mjs';
import { HOOKS } from '../src/registry.js';
import { Player } from '../src/player.js';
import * as AU from '../src/magic/aura.js';
import * as ES from '../src/magic/essence.js';
import { CAP_EACH, CAP_SUM } from '../src/magic/whisper.js';
import { AuraField } from '../src/magic/field.js';
import { migrateStack } from '../src/enchant.js';
import { statDef } from '../src/matstats.js';
import * as R from '../src/recipes.js';

const B = S.B, Y = S.G0 + 1;
// a world generator stand-in: flat surface at 64, a sanctum around (500, 500), a crystal network under (-500, 0)
const fakeGen = {
  lodSample: () => ({ h: S.G0 }),
  structureAt: (dim, x, z) => Math.hypot(x - 500, z - 500) < 40 ? { kind: 'sanctum', x: 500, z: 500, r: 30 } : null,
  crystalNetworksIn: (x0, z0, x1, z1) => x1 >= -520 && x0 <= -480 && z1 >= -20 && z0 <= 20 ? [{ x0: -520, x1: -480, z0: -20, z1: 20 }] : [],
};
function world(dim = 0) {
  const w = new (S.flatWorld().constructor)({ fill: (x, y) => (y <= S.G0 ? B.stone : 0), dim });
  return w;
}
function gameFor(w) { AU.resetAura(); const g = fakeGame(w, { systems: [AU.AuraSystem], seed: 7 }); g.gen = fakeGen; g.blockEntities = new Map(); g.player = { pos: { x: 0.5, y: Y, z: 0.5 }, held: () => null }; return g; }

test('natural essence: deterministic by location; surface plain, caves dark, deep deeper, sites and realms their own', () => {
  const g = gameFor(world());
  const at = (x, y, z, id = B.iron_ore) => AU.blockEssence(g, x, y, z, id);
  assert.equal(at(3, S.G0, 3), null, 'surface ore is classic');
  assert.equal(at(10, S.G0 - 30, 4, B.stone), null, 'plain cave stone stays plain (one stack for a day of digging)');
  assert.equal(at(500, S.G0 - 2, 505, B.stone)?.o, 'holy', 'stone from a sanctum carries it');
  const cave = at(10, S.G0 - 30, 4), deep = at(10, S.G0 - 300, 4), holy = at(500, S.G0 - 2, 505), crys = at(-500, S.G0 - 30, 0);
  console.log('natural essence:', JSON.stringify({ cave, deep, holy, crys }));
  for (const e of [cave, deep, holy, crys]) if (e) { let s = 0; for (const k in e.a) { assert.ok(e.a[k] <= CAP_EACH + 1e-9); s += e.a[k]; } assert.ok(s <= CAP_SUM + 1e-9); }
  const origins = (fn, n = 200) => { const m = {}; for (let i = 0; i < n; i++) { const e = fn(i); const k = e ? e.o + e.t : 'none'; m[k] = (m[k] || 0) + 1; } return m; };
  const caves = origins(i => at(i * 3, S.G0 - 30, i)), deeps = origins(i => at(i * 3, S.G0 - 300, i));
  console.log('cave tiers', JSON.stringify(caves), 'deep tiers', JSON.stringify(deeps));
  assert.ok(Object.keys(caves).every(k => k === 'none' || k.startsWith('cave')));
  assert.ok(Object.keys(deeps).every(k => k.startsWith('deep')));
  const mean = m => { let s = 0, n = 0; for (const k in m) { s += (+k.slice(-1) || 0) * m[k]; n += m[k]; } return s / n; };
  assert.ok(mean(deeps) > mean(caves), 'the deep holds more');
  assert.equal(holy?.o, 'holy'); assert.equal(crys?.o, 'crystal');
  const g1 = gameFor(world(1)); assert.equal(AU.blockEssence(g1, 0, 40, 0, B.stone)?.o, 'ember');
  // deterministic: the same place twice, and in a fresh game
  assert.deepEqual(at(10, S.G0 - 30, 4), cave);
  const g2 = gameFor(world()); assert.deepEqual(AU.blockEssence(g2, 10, S.G0 - 300, 4, B.iron_ore), deep);
  // quantized: same origin and tier are the very same record (so they stack)
  const c2 = Array.from({ length: 60 }, (_, i) => AU.blockEssence(g2, i, S.G0 - 30, 9, B.iron_ore)).filter(e => e && e.t === cave?.t);
  assert.ok(c2.every(e => ES.sameEss(e, c2[0])));
  // a block written after generation (a player's) has no natural essence
  g2.world.set(20, S.G0 - 30, 20, B.iron_ore); assert.equal(AU.blockEssence(g2, 20, S.G0 - 30, 20, B.iron_ore), null);
});

test('placed blocks keep their item essence, give it back when mined, and radiate it', () => {
  const g = gameFor(S.flatWorld()), w = g.world;
  const ess = ES.originEss('haunted', 3), stack = { id: B.cobblestone, n: 5, ess };
  const place = (x, y, z) => { for (const h of HOOKS.place) h(g, { stack, x, y, z, place: B.cobblestone }); w.set(x, y, z, B.cobblestone); };
  place(2, Y, 0);
  assert.deepEqual(AU.blockEssence(g, 2, Y, 0, B.cobblestone), ess, 'round trip');
  assert.equal(AU.essenceMap().size, 1);
  // the field reads the block's own essence
  const withEss = new AuraField(w); withEss.ess = AU.essenceMap();
  const plain = new AuraField(w);
  assert.ok(withEss.at(0, Y, 0).dark > 0.1 && plain.at(0, Y, 0).mag === 0, 'a charged block radiates, a plain one is silent');
  // a block transformed in place keeps it; mined (air) the record goes with the drop
  w.set(2, Y, 0, B.mossy_cobblestone); assert.deepEqual(AU.blockEssence(g, 2, Y, 0, B.mossy_cobblestone), ess);
  w.set(2, Y, 0, 0); assert.equal(AU.essenceMap().size, 0);
  // the drop hook gives the extra fields a mined block's drop carries
  place(3, Y, 0);
  const extra = HOOKS.blockDrop.map(f => f(g, 3, Y, 0, B.cobblestone)).find(Boolean);
  assert.deepEqual(extra, { ess });
  // a plain stack placed leaves nothing behind
  const plainStack = { id: B.cobblestone, n: 1 }; for (const h of HOOKS.place) h(g, { stack: plainStack, x: 4, y: Y, z: 0 }); w.set(4, Y, 0, B.cobblestone);
  assert.equal(AU.blockEssence(g, 4, Y, 0, B.cobblestone), null);
});

test('migration: stack.aura and stack.m become one essence record; stats unchanged; idempotent', () => {
  const old = { id: B.iron_pickaxe, n: 1, dmg: 0, aura: { v: 1, a: { lore: 0.012, warmth: 0.01 } }, m: 0.042 };
  const before = statDef({ ...old }).durability;
  const st = migrateStack(JSON.parse(JSON.stringify(old)));
  assert.equal(st.aura, undefined); assert.deepEqual(st.ess.a, { lore: 0.012, warmth: 0.01 }); assert.equal(st.ess.q, 0.042); assert.equal(st.m, 0.042, 'legacy mirror kept');
  assert.equal(statDef(st).durability, before);
  assert.deepEqual(migrateStack(JSON.parse(JSON.stringify(st))), st, 'idempotent');
  const plain = { id: B.stone, n: 64 }; assert.deepEqual(migrateStack({ ...plain }), plain, 'plain stacks untouched');
});

test('places charge over time: kept and mined things there carry it, bounded; crafting and save/load carry essence', () => {
  const w = S.flatWorld(); const at = (() => { const c = S.room(w, 0, 0); S.cozy(w, 0, 0); return c; })();
  const g = gameFor(w); g.player.pos = { x: at[0] + 0.5, y: at[1], z: at[2] + 0.5 };
  g.blockEntities.set(`0:1,${Y},1`, { type: 'chest', items: [{ id: B.cobblestone, n: 32 }, { id: B.cobblestone, n: 32 }, null] });
  g.run(1);
  assert.equal(AU.chargeAt(g, 0, Y, 0), 0);
  g.run(40000);   // ~33 minutes in a strong home
  const c = AU.chargeAt(g, 0, Y, 0);
  console.log('charge after 40000 ticks in the cozy room:', c);
  assert.ok(c >= 0.3 && c <= 1, 'charged ' + c);
  const items = g.blockEntities.get(`0:1,${Y},1`).items;
  assert.ok(items[0].ess?.o === 'charged' && ES.sameEss(items[0].ess, items[1].ess), 'kept stackables charge alike (still stack)');
  const mined = AU.blockEssence(g, 2, S.G0, 2, B.oak_planks);
  assert.equal(mined?.o, 'charged'); let s = 0; for (const k in mined.a) s += mined.a[k]; assert.ok(s <= CAP_SUM + 1e-9);
  // crafting: planks of one charged log keep its essence; mixed inputs do not
  R.finalizeRecipes(true);
  const log = { id: B.oak_log, n: 1, ess: mined };
  const planks = R.craftResult([log, null, null, null, null, null, null, null, null], 3);
  assert.ok(planks && ES.sameEss(planks.ess, mined), 'planks from a charged log');
  // save / load: the sparse block map and the charges come back; the field cache rebuilds
  const ess = ES.originEss('holy', 2); for (const h of HOOKS.place) h(g, { stack: { id: B.stone, n: 1, ess }, x: 30, y: Y, z: 30 }); w.set(30, Y, 30, B.stone);
  const saved = JSON.parse(JSON.stringify(AU.AuraSystem.save()));
  AU.resetAura(); assert.equal(AU.essenceMap().size, 0);
  AU.AuraSystem.load(saved);
  assert.deepEqual(AU.essenceMap().get(0, 30, Y, 30), ess); assert.ok(Math.abs(AU.chargeAt(g, 0, Y, 0) - c) < 1e-3);
});

test('perf: natural essence at mine time is cheap; the sparse map costs nothing where it is empty', () => {
  const g = gameFor(world());
  const t0 = performance.now(); let n = 0;
  for (let i = 0; i < 20000; i++) { if (AU.blockEssence(g, (i * 7) % 300, S.G0 - 20 - (i % 200), (i * 13) % 300, i & 1 ? B.stone : B.iron_ore)) n++; }
  const per = (performance.now() - t0) / 20000;
  console.log('blockEssence:', (per * 1000).toFixed(2), 'us per mined block,', n, 'carried essence');
  assert.ok(per < 0.05, per + ' ms');
  const m = new ES.EssenceMap(), e = ES.originEss('deep', 2);
  for (let i = 0; i < 5000; i++) m.set(0, i % 64, 20 + (i >> 6) % 16, i >> 10, e);
  const json = JSON.stringify(m.save());
  console.log('EssenceMap 5000 placed blocks:', json.length, 'bytes saved,', m.m.size, 'sections');
  const m2 = new ES.EssenceMap(); m2.load(JSON.parse(json)); assert.equal(m2.size, m.size);
  assert.equal(m2.get(0, 5, 20, 0), m2.get(0, 6, 20, 0), 'equal records shared after load');
});

test('stations: essence travels through the ore kiln and smoke oven, mixing into the output', async () => {
  const CK = await import('../src/cooking.js');
  R.finalizeRecipes(true);
  const e = ES.originEss('deep', 2), raw = B.raw_iron, fuel = { [B.coal]: 8 }, opt = { fuel, smelt: R.SMELT };
  const be = { ...CK.newKiln(), slots: [{ id: raw, n: 2, ess: e }, { id: B.coal, n: 4 }, null] };
  let made = 0; for (let i = 0; i < 2000 && made < 2; i++) if (CK.kilnTick(be, 'blast', opt).done) made++;
  assert.equal(made, 2); assert.equal(be.slots[2].n, 2); assert.ok(ES.sameEss(be.slots[2].ess, e));
  be.slots[0] = { id: raw, n: 1 };   // a plain ore joins the deep ingots (similar things bundle; each keeps its own)
  for (let i = 0; i < 2000 && be.slots[0]; i++) CK.kilnTick(be, 'blast', opt);
  assert.equal(be.slots[2].n, 3); assert.deepEqual(be.slots[2].units, [{ ess: e, n: 2 }, { ess: null, n: 1 }]);
  // a mixed input stack smelts top first, each ingot with its own ore's essence
  const cave = ES.originEss('cave', 1), mixed = { id: raw, n: 3, units: [{ ess: e, n: 1 }, { ess: cave, n: 2 }], ess: cave };
  const be2 = { ...CK.newKiln(), slots: [mixed, { id: B.coal, n: 4 }, null] };
  for (let i = 0; i < 4000 && be2.slots[0]; i++) CK.kilnTick(be2, 'blast', opt);
  assert.deepEqual(ES.unitsOf(be2.slots[2]), [{ ess: cave, n: 2 }, { ess: e, n: 1 }], 'LIFO: the cave ore (top) smelted first');
});

test('similar things always bundle and every item keeps its own essence: runs, LIFO splits, no averaging', () => {
  const deep = ES.originEss('deep', 3), cave = ES.originEss('cave', 1);
  const p = new Player({});
  p.give(B.raw_iron, 6, { ess: deep }); p.give(B.raw_iron, 2, { ess: cave }); p.give(B.raw_iron, 4);
  const st = p.inv.filter(s => s?.id === B.raw_iron);
  assert.equal(st.length, 1, 'one stack'); assert.equal(st[0].n, 12);
  assert.deepEqual(st[0].units, [{ ess: deep, n: 6 }, { ess: cave, n: 2 }, { ess: null, n: 4 }], 'three runs, exact');
  assert.equal(st[0].ess, undefined, 'the top items are plain');
  // splitting takes the top items with their own essences
  const top5 = ES.tailCopy(st[0], 5); st[0].n -= 5;
  assert.deepEqual(ES.unitsOf(top5), [{ ess: cave, n: 1 }, { ess: null, n: 4 }]);
  assert.deepEqual(ES.unitsOf(st[0]), [{ ess: deep, n: 6 }, { ess: cave, n: 1 }]);
  assert.deepEqual(ES.topEss(st[0]), cave, 'the next one out is a cave ore');
  // merging back restores the runs exactly (no information lost)
  ES.mixInto(st[0], top5, 5); st[0].n += 5;
  assert.deepEqual(ES.unitsOf(st[0]), [{ ess: deep, n: 6 }, { ess: cave, n: 2 }, { ess: null, n: 4 }]);
  // consuming one by count alone (any unaware site) trims the top, never invents; adding by count adds plain
  st[0].n -= 4; assert.deepEqual(ES.topEss(st[0]), cave); st[0].n += 1; assert.deepEqual(ES.unitsOf(st[0]).at(-1), { ess: null, n: 1 });
  // merge helpers: stackables merge whatever their essence; gear (maxStack 1) keeps its own; plain stays plain
  assert.ok(ES.canMerge({ id: B.raw_iron, n: 3, ess: deep }, { id: B.raw_iron, n: 3 }));
  assert.ok(!ES.canMerge({ id: B.iron_sword, n: 1, ess: deep }, { id: B.iron_sword, n: 1 }));
  const a = { id: B.stone, n: 5 }; ES.mixInto(a, { id: B.stone, n: 5 }, 5); assert.deepEqual(a, { id: B.stone, n: 5 });
  // bounded: many distinct essences stay within MAX_RUNS and the total never grows
  const big = { id: B.raw_iron, n: 0 }; let total = 0;
  for (let i = 0; i < 40; i++) { const e = ES.originEss(['cave', 'deep', 'crystal', 'ruin', 'holy'][i % 5], 1 + (i % 3)); const one = { id: B.raw_iron, n: 1, ess: e }; ES.mixInto(big, one, 1); big.n++; total += ES.essPower(e); }
  const runs = ES.unitsOf(big); assert.ok(runs.length <= ES.MAX_RUNS); assert.equal(runs.reduce((x, u) => x + u.n, 0), 40);
  assert.ok(runs.reduce((x, u) => x + ES.essPower(u.ess) * u.n, 0) <= total + 1e-9, 'no essence invented');
  // a placed block takes the top item's essence
  const g = gameFor(S.flatWorld()); const stack = { id: B.cobblestone, n: 3, units: [{ ess: deep, n: 2 }, { ess: cave, n: 1 }], ess: cave };
  for (const h of HOOKS.place) h(g, { stack, x: 5, y: Y, z: 5 }); g.world.set(5, Y, 5, B.cobblestone);
  assert.deepEqual(AU.blockEssence(g, 5, Y, 5, B.cobblestone), cave);
});
