// Power: your base sets the baseline, the pot is a small modifier, the process chains down the production line,
// outcomes are bounded and never worse than classic; every block does something. node --test test/power.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import * as S from './aura-scenes.mjs';
import { fakeGame } from './fakeworld.mjs';
import { BLOCKS, ITEMS } from '../src/blocks.js';
import { Player } from '../src/player.js';
import * as PW from '../src/magic/power.js';
import { BaseMap, blockValue } from '../src/magic/base.js';
import { emanationOf, strengthOf } from '../src/magic/emanation.js';
import { smeltedStack, craftedEss, chainP } from '../src/magic/essence.js';
import { statDef } from '../src/matstats.js';
import * as AU from '../src/magic/aura.js';
import * as R from '../src/recipes.js';

const B = S.B, Y = S.G0 + 1;
// a starter hut: one small room, a kiln, a bed, a chest
function starter(w, cx = 0, cz = 0) { S.room(w, cx, cz); w.set(cx + 1, Y, cz - 2, B.kiln); w.set(cx - 2, Y, cz + 1, B.bed); w.set(cx + 2, Y, cz + 2, B.chest); }
// a mega base: a hall of rooms, smelter arrays, libraries, a shrine, wealth, a monster cage farm
function mega(w) {
  for (let i = -24; i <= 24; i += 8) for (let j = -24; j <= 24; j += 8) { S.room(w, i, j, { wall: B.stone_bricks ?? B.cobblestone }); S.cozy(w, i, j); }
  for (let i = -20; i <= 20; i += 2) { w.set(i, Y, 30, B.blast_kiln ?? B.kiln); w.set(i, Y, 31, B.kiln); w.set(i, Y + 1, 31, B.smoke_oven ?? B.kiln); }
  for (let i = -20; i <= 20; i++) for (let h = 0; h < 3; h++) w.set(i, Y + h, -30, B.bookshelf);
  for (let i = -6; i <= 6; i += 3) { S.wealthHall(w, i * 4, 40); w.set(i, Y, 36, B.altar_stone); }
  for (let i = -8; i <= 8; i += 4) w.set(i, Y, -36, B.spawner_cage);
  w.set(2, Y, 2, B.anvil);
}
const baseOf = build => { const w = S.flatWorld(); build(w); const m = new BaseMap(); return m.at(w, 0, Y, 0, 0, 1e9); };

test('every block does something: 100% coverage, a sensible order of strengths, terrain only a trace', () => {
  let n = 0, missing = [];
  for (const id in BLOCKS) { const d = BLOCKS[id]; if (!d || +id <= 0 || d.name === 'air') continue; n++; if (!emanationOf(+id)) missing.push(d.name); }
  assert.deepEqual(missing, [], 'blocks without a profile'); assert.ok(n > 500);
  const order = ['dirt', 'oak_planks', 'iron_block', 'gold_block', 'skycrystal_block', 'embersteel_block'];
  const s = order.map(k => strengthOf(B[k]));
  console.log('strengths:', JSON.stringify(Object.fromEntries(order.map((k, i) => [k, s[i]]))));
  for (let i = 1; i < s.length; i++) assert.ok(s[i] > s[i - 1], order[i] + ' > ' + order[i - 1]);
  assert.ok(s[0] < 1e-3 && emanationOf(B.dirt).trace, 'dirt is a trace');
  const top = Object.keys(BLOCKS).filter(id => +id > 0).map(id => [BLOCKS[id].name, strengthOf(+id)]).sort((a, b) => b[1] - a[1]).slice(0, 8);
  console.log('strongest blocks:', JSON.stringify(top));
});

test('pot: grows forever, slowly (log curve); each player keeps their own', () => {
  const b = [0, 50, 500, 5000, 50000, 1e6, 1e9].map(PW.baselineOf);
  console.log('baseline by points:', JSON.stringify(b));
  for (let i = 1; i < b.length; i++) assert.ok(b[i] > b[i - 1]);
  assert.equal(b[0], 0); assert.ok(b[1] < 0.1 && b[3] < 0.45 && b[6] < 0.8);
  const a = new Player({}), c = new Player({});
  PW.addDeed(a, 'kill', 10); PW.addDeed(a, 'place', PW.placeValue(B.gold_block)); PW.addDeed(c, 'boss');
  assert.ok(a.pot.pts > 0 && c.pot.pts === 500 && a.pot.by.kill === 50, 'separate pots');
  const saved = JSON.parse(JSON.stringify(a.serialize())); const a2 = new Player({}); a2.load(saved); assert.deepEqual(a2.pot, a.pot, 'saved with the player');
});

test('base: a starter hut is about classic, a mega base is far stronger; activity raises it; incremental; capped', () => {
  const hut = baseOf(w => starter(w)), big = baseOf(mega);
  console.log('base power: starter', JSON.stringify(hut), 'mega', JSON.stringify(big));
  assert.ok(hut.power < 0.08, 'starter ~ classic ' + hut.power);
  assert.ok(big.power > 0.45 && big.power < 1, 'mega ' + big.power);
  // a farm killing every few seconds keeps the base busy
  const w = S.flatWorld(); starter(w); const m = new BaseMap(); m.at(w, 0, Y, 0, 0, 1e9);
  for (let t = 0; t < 6000; t += 40) m.bump(0, 4, Y, 4, 2, t);
  const busy = m.at(w, 0, Y, 0, 6000, 0);
  console.log('starter with a busy kill farm:', JSON.stringify(busy));
  assert.ok(busy.power > hut.power + 0.2 && busy.power < big.power, 'activity raises it (a farm lifts a base, it does not replace one)');
  assert.ok(m.at(w, 0, Y, 0, 6000 + 48000, 0).power < busy.power * 0.5, 'and decays when it stops');
  // incremental: a placed gold block adds exactly its value
  const v0 = m.at(w, 0, Y, 0, 0, 0).value; w.set(1, Y, 1, B.gold_block); m.change(0, 1, Y, 1, 0, B.gold_block);
  assert.ok(Math.abs(m.at(w, 0, Y, 0, 0, 0).value - v0 - blockValue(B.gold_block)) < 0.1);
});

test('process: fire, lava, a smith, magic and a big base beat a bare bench; chaining through smelt -> craft', () => {
  const bare = PW.processScore({});
  assert.equal(bare.s, 0, 'a bare bench, a new player: classic');
  const w = S.flatWorld(); const at = [0, Y, 0];
  w.set(2, Y, 0, B.campfire); w.set(-2, Y - 1, 0, B.lava ?? B.campfire); w.set(0, Y, 2, B.anvil); for (let i = -2; i <= 2; i++) w.set(i, Y, -3, B.bookshelf);
  const smith = { folk: { prof: 'weaponsmith' }, pos: { x: 1, y: Y, z: 1 } };
  const around = PW.surroundings(w, ...at, [smith]);
  assert.ok(around.fire && around.lava && around.smithy && around.smith && around.shelves === 5, JSON.stringify(around));
  const forge = PW.processScore({ around, field: { good: 0.5, dark: 0.1, power: 0.3 } });
  const home = PW.processScore({ around, field: { good: 0.5, dark: 0.1, power: 0.3 }, home: 0.6, base: 0.3 });
  console.log('process: bare', bare.s, 'forge', forge.s, 'forge in a mega base', home.s);
  assert.ok(forge.s > 0.3 && home.s > forge.s + 0.25 && home.s <= 1);
  assert.ok(PW.PROCESS.HOME > PW.PROCESS.BASE * 3, 'the base dominates, the pot is a modifier');
  // chain: ore smelted in a strong forge -> ingots carry it -> tools from them start higher
  const ore = { id: B.raw_iron, n: 3 }, ingot = smeltedStack(B.iron_ingot, ore, { proc: { s: home.s } });
  assert.ok(ingot.ess?.p >= 0.5, 'ingots carry the forge');
  const gearEss = craftedEss([ingot, ingot, ingot, { id: B.stick, n: 1 }, { id: B.stick, n: 1 }], true);
  assert.ok(gearEss.p > 0.2);
  assert.ok(chainP(forge.s, gearEss.p) > chainP(forge.s, 0), 'strong inputs make the same bench stronger');
  // plain ore at a bare kiln: plain ingots (classic, they stack with every other plain ingot)
  assert.deepEqual(smeltedStack(B.iron_ingot, ore, { proc: { s: 0 } }), { id: B.iron_ingot, n: 1 });
});

test('outcomes: bounded, never worse than classic, better and rarer things with more power', () => {
  const roll = (P, n = 3000) => {
    let dur = 0, deeds = 0, ab = 0, maxF = 1, minF = 9;
    for (let s = 0; s < n; s++) {
      const st = { id: B.iron_sword, n: 1, dmg: 0 };
      PW.rollOutcome(st, P, { around: { fire: 1, lava: 1, smith: 1, shelves: 8 }, field: { good: 0.6, dark: 0.5 }, aspects: { warmth: 0.8 } }, s * 7919 + 3);
      const f = st.ess?.f || {}; for (const k in f) { maxF = Math.max(maxF, f[k]); minF = Math.min(minF, f[k]); }
      dur += statDef(st).durability / ITEMS[B.iron_sword].durability; deeds += (st.ess?.d || []).length; if (st.ess?.k) ab++;
    }
    return { dur: +(dur / n).toFixed(4), deeds: +(deeds / n).toFixed(3), ability: +(ab / n).toFixed(4), maxF, minF };
  };
  const starterP = 0.05, megaP = 0.8;
  const lo = roll(starterP), hi = roll(megaP), top = roll(1);
  console.log('outcomes (iron sword): starter', JSON.stringify(lo), 'mega', JSON.stringify(hi), 'max', JSON.stringify(top));
  assert.ok(hi.dur > lo.dur + 0.05 && hi.deeds > lo.deeds * 3 && hi.ability > lo.ability, 'a mega base forges better');
  assert.ok(top.maxF <= 1.25 + 1e-9 && hi.minF >= 1, 'capped, never worse');
  assert.ok(top.ability < 0.2 && lo.ability < 0.01, 'abilities rare');
  const plain = { id: B.iron_sword, n: 1, dmg: 0 }; PW.rollOutcome(plain, 0, {}, 1); assert.equal(plain.ess, undefined, 'power 0 = classic');
  // abilities do what they say, within bounds
  const ember = { id: B.iron_sword, n: 1, ess: { v: 1, o: 'made', t: 0, a: {}, k: 'ember_edge' } };
  return import('../src/enchant.js').then(EN => { assert.equal(EN.damageBonus(ember, { name: 'zombie' }) - EN.damageBonus({ id: B.iron_sword }, { name: 'zombie' }), 1); assert.equal(EN.damageBonus(ember, { name: 'x', fireproof: true }), 0); });
});

test('crafting in a mega base vs a starter hut (real hooks): different outcome distributions, same recipes', () => {
  R.finalizeRecipes(true);
  const grid = [B.iron_ingot, B.iron_ingot, B.iron_ingot, 0, B.stick, 0, 0, B.stick, 0].map(id => id ? { id, n: 1 } : null);
  const run = build => {
    const w = S.flatWorld(); build(w); AU.resetAura();
    const g = fakeGame(w, { systems: [AU.AuraSystem] }); g.blockEntities = new Map(); g.entities.list = [];
    g.player = new Player(g); g.player.pos.set(0.5, Y, 0.5); g.run(2);
    for (let i = 0; i < 1500; i++) g.run(1);   // prewarm the base regions (one region per 10 ticks)
    let p = 0, n = 0, f = 0;
    for (let k = 0; k < 40; k++) { g.ticks += 6000; const st = R.craftResult(grid.map(s => s && { ...s }), 3); p += st.ess?.p || 0; if (st.ess?.f) f++; n++; }
    return { p: +(p / n).toFixed(3), withBonus: f / n };
  };
  const hut = run(w => starter(w)), big = run(mega);
  console.log('crafted iron pickaxes: starter', JSON.stringify(hut), 'mega', JSON.stringify(big));
  assert.ok(hut.p <= 0.1, 'starter ~ classic'); assert.ok(big.p >= hut.p + 0.25, 'mega base');
});
