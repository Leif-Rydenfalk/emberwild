// Beer and wine made by hand (Leif 2026-12-03: "i want beer and brewery and drinks in the game made in cauldrons and
// barrels to hold it. also wine. for trade. and grapes"): the rules, then the real blocks with a player; nothing is
// made or lost by pouring.
import test from 'node:test';
import assert from 'node:assert/strict';
import '../src/drinks_game.js';
import * as D from '../src/drinks.js';
import { ITEMS, BLOCKS, BY_NAME as B } from '../src/blocks.js';
import { HOOKS, BE_TYPES } from '../src/registry.js';
import { DAY } from '../src/magic/freshness.js';
import { settle } from '../src/structgen/lootlogic.js';
import { writing } from '../src/structgen/contents.js';
import { CROPS } from '../src/kitchen/pantry.js';
import { wildSeedFor } from '../src/kitchen/worldfood.js';

test('grape vines: planted, picked, and found wild', () => {
  assert.ok(CROPS.some(c => JSON.stringify(c).includes('grapevine') || c.name === 'grapevine'));
  assert.ok(ITEMS[B.grapes] && (ITEMS[B.grapes].useOnBlock || ITEMS[B.grapes].onUse), 'grapes plant');
  const got = new Set(); for (let i = 0; i < 200; i++) got.add(wildSeedFor('plains', null, () => i / 200));
  assert.ok(got.has('grapes'), 'grapes in the wild of the plains');
});

test('a barrel ages by world time: ale turns, wine improves; tapped, it sours', () => {
  const beer = D.fillBarrel('beer', 0), wine = D.fillBarrel('wine', 0), at = (d, days) => D.gradeOf(d, days * DAY);
  assert.deepEqual([0.5, 2, 8, 20].map(x => at(beer, x)), [null, 'ale', 'flat_ale', 'vinegar']);
  assert.deepEqual([1, 3, 10, 30, 70].map(x => at(wine, x)), [null, 'young_wine', 'red_wine', 'aged_wine', 'vintage_wine']);
  const r = D.draw(wine, 'glass_flask', 30 * DAY);
  assert.equal(r.drink, 'aged_wine'); assert.equal(r.left.n, 7);
  assert.equal(D.gradeOf(r.left, 35 * DAY), 'aged_wine', 'tapped: no better');
  assert.equal(D.gradeOf(r.left, 37 * DAY), 'vinegar', 'tapped: soured');
  assert.equal(D.draw(wine, 'mug', 30 * DAY).drink, null); assert.equal(D.draw(beer, 'mug', 100).drink, null, 'still working');
  for (const g of D.DRINKS) { assert.ok(B[g] !== undefined, g); const p = D.pour(null, g, 500 * DAY); assert.equal(D.gradeOf(p.barrel, 500 * DAY), g, g + ' poured stays itself'); }
  assert.equal(D.pour(D.draw(wine, 'glass_flask', 30 * DAY).left, 'ale', 30 * DAY).ok, false, 'no mixing');
});

test('drinking is mild: a warning before the third, no harmful effect but a spinning head', () => {
  const p = {};
  assert.deepEqual([0, 100, 200, 9000].map(t => D.sip(p, t)), [null, 'warn', 'tipsy', null]);
  for (const g of D.DRINKS) for (const [fx] of ITEMS[B[g]].eatFx || []) assert.ok(['comfort', 'ward', 'slow'].includes(fx), g + ' ' + fx);
  assert.match(ITEMS[B.ale].tipOf().lines.map(l => l.text).join(' '), /head swim/);
});

// a small world with a player's hands
function world() {
  const cells = new Map(), bes = new Map(), k = (x, y, z) => x + ',' + y + ',' + z, said = [];
  const p = { inv: new Array(36).fill(null), sel: 0, sneak: false, mode: 'survival',
    held() { return this.inv[this.sel]; },
    consumeHeld(n = 1) { const s = this.held(); s.n -= n; if (s.n <= 0) this.inv[this.sel] = null; },
    give(id, n) { for (const s of this.inv) if (s && s.id === id && s.n < (ITEMS[id].maxStack || 64)) { const m = Math.min(n, (ITEMS[id].maxStack || 64) - s.n); s.n += m; n -= m; } for (let i = 1; i < 36 && n > 0; i++) if (!this.inv[i]) { this.inv[i] = { id, n: Math.min(n, ITEMS[id].maxStack || 64) }; n -= this.inv[i].n; } return n; } };
  const game = { player: p, seed: 7, meta: { growth: { v: 1, now: 0, n: 0, cols: {} } }, blockEntities: bes, ui: { toast: t => said.push(t) },
    world: { dim: 0, get: (x, y, z) => cells.get(k(x, y, z)) || 0, set: (x, y, z, id) => cells.set(k(x, y, z), id) },
    beKey: (x, y, z) => k(x, y, z),
    blockEntity(x, y, z, type) { let be = bes.get(k(x, y, z)); if (!be) bes.set(k(x, y, z), be = BE_TYPES[type] ? Object.assign({ type }, BE_TYPES[type]()) : { type, items: new Array(27).fill(null) }); return be; } };
  const use = (x, name, n = 1) => { if (name !== undefined) p.inv[0] = name ? { id: B[name], n } : null; p.sel = 0; const id = game.world.get(x, 1, 0); return BLOCKS[id].onUse({ x, y: 1, z: 0, game, stack: p.held() }); };
  const count = name => p.inv.reduce((a, s) => a + (s && s.id === B[name] ? s.n : 0), 0);
  const pass = days => { game.meta.growth.now += days * DAY; };
  return { game, p, use, count, pass, said, bes };
}

test('ale by hand: water, barley, fire, ladled into a barrel, drawn into mugs, poured back; nothing lost', () => {
  const W = world(), { game, use, count } = W;
  game.world.set(0, 0, 0, B.campfire ?? B.fire); game.world.set(0, 1, 0, B.cauldron); game.world.set(1, 1, 0, B.barrel);
  assert.ok(use(0, 'barley', 10)); assert.match(W.said.at(-1), /water first/); assert.equal(count('barley'), 10);
  use(0, 'water_bucket'); assert.equal(count('bucket'), 1); assert.equal(count('water_bucket'), 0);
  W.p.inv.fill(null); use(0, 'barley', 10); assert.equal(count('barley'), 4, 'six went in');
  use(0, null); assert.match(W.said.at(-1), /Boiling/);
  W.pass(0.2); use(0, null);
  assert.equal(game.blockEntity(1, 1, 0, 'chest').drink.n, 8);
  assert.match(use(0, null) && W.said.at(-1), /Empty cauldron/);
  W.p.inv.fill(null); use(1, 'mug', 3); assert.match(W.said.at(-1), /working/); assert.equal(count('mug'), 3);
  W.pass(2); use(1); use(1); use(1);
  assert.equal(count('ale'), 3); assert.equal(count('mug'), 0); assert.equal(game.blockEntity(1, 1, 0, 'chest').drink.n, 5);
  W.p.sel = 0; W.p.inv = W.p.inv.map(() => null); use(1, 'ale', 2); use(1);
  assert.equal(game.blockEntity(1, 1, 0, 'chest').drink.n, 7); assert.equal(count('ale'), 0); assert.equal(count('mug'), 2);
  // a barrel with drink is not broken by a stray blow
  assert.equal(BLOCKS[B.barrel].onBreak({ x: 1, y: 1, z: 0, game }), false);
  W.p.sneak = true; assert.equal(BLOCKS[B.barrel].onBreak({ x: 1, y: 1, z: 0, game }), true);
});

test('wine by hand: twelve grapes in a dry cauldron, trodden, barrelled; raw makings come back', () => {
  const W = world(), { game, use, count } = W;
  game.world.set(0, 1, 0, B.cauldron); game.world.set(0, 1, 1, 0); game.world.set(1, 1, 0, B.barrel);
  use(0, 'grapes', 5); W.p.sneak = true; use(0, null); W.p.sneak = false; assert.equal(count('grapes'), 5, 'taken back out');
  W.p.inv.fill(null); use(0, 'grapes', 20); assert.equal(count('grapes'), 8);
  W.p.inv.fill(null); use(0, null); use(0, null); use(0, null); assert.match(W.said.at(-1), /ready/);
  game.blockEntity(1, 1, 0, 'chest').items[0] = { id: B.stick, n: 1 };
  use(0, null); assert.match(W.said.at(-1), /empty barrel/); assert.equal(game.blockEntity(1, 1, 0, 'chest').drink, undefined, 'a barrel of goods is not filled');
  assert.equal(BLOCKS[B.cauldron].onBreak({ x: 0, y: 1, z: 0, game }), false, 'a brew is not lost by a blow');
  game.blockEntity(1, 1, 0, 'chest').items[0] = null; use(0, null);
  W.pass(25); use(1, 'glass_flask', 1); assert.equal(count('aged_wine'), 1);
  // an ordinary barrel still opens as before
  game.world.set(5, 1, 0, B.barrel); assert.equal(use(5, 'stick'), false); assert.equal(use(5, 'mug'), false);
});

test('village cellars and taverns have drink by wealth and condition; ruins have vinegar or old wine', () => {
  const seq = a => { let i = 0; return () => a[i++ % a.length]; };
  let wineRich = 0, winePoor = 0, none = 0;
  const rnd = (i, j) => { let s = i * 7919 + j; return () => { s = (s * 16807 + 11) % 2147483647; return s / 2147483647; }; };
  for (let i = 1; i < 600; i++) {
    const a = D.seedBarrel({ role: 'cellar', level: 4, cond: 'intact' }, rnd(i, 3), 0), b = D.seedBarrel({ role: 'cellar', level: 1, cond: 'intact' }, rnd(i, 9), 0);
    if (a?.kind === 'wine') wineRich++; if (b?.kind === 'wine') winePoor++;
    const c = D.seedBarrel({ role: 'cellar', level: 2, cond: 'abandoned' }, rnd(i, 5), 0); if (c) { assert.ok(['vinegar', 'aged_wine', 'vintage_wine'].includes(D.gradeOf(c, 0))); } else none++;
  }
  assert.ok(wineRich > winePoor * 2); assert.ok(none > 300);
  assert.equal(D.seedBarrel({ role: 'bedroom', level: 4 }, seq([0]), 0), null);
  assert.equal(D.seedBarrel({ role: 'cellar', level: 0 }, seq([0]), 0), null);
  const W = world(); W.game.world.set(0, 1, 0, B.barrel);
  W.game.gen = { chestStoryAt: () => ({ role: 'cellar', level: 4, cond: 'intact', classic: false }) };
  let seeded = 0; for (let x = 0; x < 20; x++) { W.game.world.set(x, 1, 0, B.barrel); const be = W.game.blockEntity(x, 1, 0, 'chest'); be.items[0] = { id: B.apple, n: 1 }; for (const f of HOOKS.loot) f(W.game, be, x, 1, 0); if (be.drink) { seeded++; assert.ok(be.items.every(s => !s)); } }
  assert.ok(seeded > 5);
});

test('loot: ale left standing turns; the brewer leaves his instructions', () => {
  const L = Array.from({ length: 60 }, (_, i) => ({ id: B.ale, n: 1, slot: i % 27 }));
  let i = 0; settle(L, 'ruined', () => (i++ % 10) / 10);
  assert.ok(L.every(s => s.id === B.flat_ale || s.id === B.vinegar));
  assert.match(writing('brew', { lines: [] }, 0.3).join(' '), /barley/);
  assert.match(writing('vintner', { lines: [] }, 0.3).join(' '), /grapes/);
});

test('trade: the folk pay by quality and age, never less than they charge, and the wayfarer carries wine', async () => {
  const { TRADES, offersFor } = await import('../src/trades.js');
  const { wayfarerOffers } = await import('../src/mobs/folk.js');
  const worth = Object.fromEntries(D.SELLS_FOR.map(([n, gn, tn]) => [n, tn / gn]));
  assert.ok(worth.flat_ale < worth.ale && worth.young_wine < worth.red_wine && worth.red_wine < worth.aged_wine && worth.aged_wine < worth.vintage_wine);
  for (const tiers of Object.values(D.DRINK_TRADES)) for (const o of tiers.flat()) if (!o.buy && worth[o.take]) assert.ok(o.gn / o.tn > worth[o.take], o.take + ' sold dearer than bought');
  for (const prof of Object.keys(D.DRINK_TRADES)) assert.ok(TRADES[prof]._drinks, prof);
  const sold = new Set();
  for (let seed = 0; seed < 200; seed++) for (const prof of Object.keys(D.DRINK_TRADES)) for (const o of offersFor({ prof, seed, tier: 4 }, () => undefined)) if (o.take.id === B.lumen_shard && ITEMS[o.give.id].drink) sold.add(ITEMS[o.give.id].name);
  assert.deepEqual([...sold].sort(), D.SELLS_FOR.map(r => r[0]).sort(), 'every drink can be sold somewhere');
  let wine = 0; for (let s = 0; s < 100; s++) if (wayfarerOffers(s).some(o => /wine/.test(ITEMS[o.take.id].name))) wine++;
  assert.ok(wine > 20, 'wine on the road: ' + wine);
});
