import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as core from '../src/core/core.js';
import * as mg from '../src/magic/procgen.js';
import * as ch from '../src/lore/chronicle.js';
import * as ip from '../src/itemprops.js';

await core.ready();

test('wasm exports present and counts line up with JS tables', () => {
  assert.ok(mg.available() && ch.available());
  const c = mg.counts();
  assert.equal(c.schools, mg.SCHOOLS.length); assert.equal(c.curses, mg.CURSE_NAMES.length);
  assert.equal(c.mods, mg.MOD_NAMES.length); assert.equal(c.catalysts, mg.CATALYSTS.length);
  assert.equal(ip.DEEP_NAMES.length, 56);
});
test('enchants are deterministic, world seed matters, forgotten ones are findable', () => {
  const a = mg.enchant(42, 9, { tier: 4, catalyst: 'relic dust' }), b = mg.enchant(42, 9, { tier: 4, catalyst: 'relic dust' });
  assert.deepEqual(a, b); assert.ok(a.runes.length >= 4);
  assert.notDeepEqual(mg.forgotten(1, 0), mg.forgotten(2, 0));
  for (let k = 0; k < 7; k++) assert.equal(mg.enchant(5, 1, { tier: 4, catalyst: 11, forceForgotten: k }).forgotten, k);
  assert.equal(mg.enchantBatch(3, 100, 10).length, 10);
});
test('abilities and trees', () => {
  const t = mg.abilityTree(7, 3, 30);
  assert.equal(t.length, 30); assert.ok(t.every((n, i) => n.prereq.every(p => p < i)));
  assert.ok(t.some(n => n.kind === 'passive') && t.some(n => n.kind === 'active'));
  assert.ok(t.at(-1).tier > t[0].tier);
});
test('lore: coherent history for many worlds, ruin matches dynasty, relic inside maker reign', () => {
  for (let ws = 1; ws < 60; ws++) assert.equal(ch.validate(ws * 7919, 12), 0);
  const d = ch.dynasty(11, 4), r = ch.ruin(11, 4), rl = ch.relic(11, 4, 1), rul = ch.ruler(11, 4, rl.makerRuler);
  assert.equal(r.fellYear, d.fell); assert.ok(rl.year >= rul.start && rl.year <= rul.end);
  assert.equal(ch.chronicle(11).length, 12);
  assert.ok(ch.relic(11, 4, 0).blurb.includes(d.name));
});
test('deep properties fold and affect trade/combat', () => {
  const holy = ip.foldDeep([24], { context: 'villager' }), dark = ip.foldDeep([32], { context: 'villager' });
  assert.ok(holy.mul.villagerRegard > 1 && dark.mul.villagerRegard < 1 && holy.score > dark.score);
  assert.ok(ip.deepPrice(100, [5]) > ip.deepPrice(100, [8]));
  assert.ok(ip.foldDeep([44], { school: 4 }).mul.damage > ip.foldDeep([44], { school: 0 }).mul.damage);
  const ids = ip.rollDeep(9, 3); assert.ok(ids.length >= 1 && ip.deepCat(ids[0]) === 'provenance');
  assert.equal(ip.foldDeep([]).score, 1);
});
test('on-demand generation is fast (no boot cost)', () => {
  const t = performance.now(); for (let i = 0; i < 2000; i++) { ch.relic(1, i % 12, i % 3); mg.enchant(1, i, { tier: 3 }); }
  assert.ok(performance.now() - t < 3000);
});
