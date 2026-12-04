import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as core from '../src/core/core.js';
import * as W from '../src/magic/wire.js';

test('neutral before load', () => {
  assert.equal(W.combatMul({ dp: [16] }), 1); assert.deepEqual(W.deepLines({ dp: [1] }), []);
  assert.equal(W.tradeCost(5, { take: { dp: [1] } }, {}), 5);
});
await core.ready(); await W.load();
const g = { seed: 777, enchantSeed: 99, ticks: 5, player: { pos: { x: 0, z: 0 }, held: () => null } };
test('enchant apply is deterministic, compact, with abilities; catalyst changes it', () => {
  const a = { id: 5 }, b = { id: 5 };
  const e = W.applyEnchant(g, a, 4, 3, { damage: 4 }); W.applyEnchant(g, b, 4, 3, { damage: 4 });
  assert.ok(e && a.pe.r.length >= 1 && a.ab.length >= 1); assert.deepEqual(a.pe, b.pe);
  assert.ok(JSON.stringify(a).length < 1500 && JSON.parse(JSON.stringify(a)).pe.t === a.pe.t);
  assert.ok(W.deepLines(a).some(l => l.text.startsWith('✦')));
  assert.ok(W.catalysts().length === 12 && W.enchantCost(e).levels >= 2);
});
test('loot, combat, trade, regard, abilities', () => {
  const ex = W.lootExtra(g, { x: 1 }, 7, 1, 2, 3, { evil: 1 }); assert.ok(ex.dp.length && ex.x === 1);
  assert.ok(Math.abs(W.combatMul({ dp: ex.dp }) - 1) < 3);
  const o = { take: { id: 9, n: 1 } }; W.tradeStock(g, { id: 3 }, o, 0, 1); assert.ok(o.take.dp);
  assert.ok(W.tradeCost(10, o, { rep: 5 }) >= 1);
  assert.equal(typeof W.regardBonus({ player: { held: () => ({ dp: ex.dp }) } }), 'number');
  const m = W.abilityModel(g, { pe: { s: 2 }, ab: [] }); assert.ok(m.ready && m.tree.length === 12);
  assert.equal(W.defenceMul([{ dp: ex.dp }, null]) > 0, true);
});
