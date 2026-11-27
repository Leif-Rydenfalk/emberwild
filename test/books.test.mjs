// Knowledge books: categories the table can write by place, rarity and quality from process power, reading
// unlocks the knowledge gates, loot by place, librarians, classic enchanted books untouched. node --test test/books.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import * as S from './aura-scenes.mjs';
import { fakeGame } from './fakeworld.mjs';
import { ITEMS } from '../src/blocks.js';
import { mulberry } from '../src/noise.js';
import { HOOKS } from '../src/registry.js';
import { Player } from '../src/player.js';
import * as BK from '../src/magic/books.js';
import * as AU from '../src/magic/aura.js';
import * as EN from '../src/enchant.js';
import { offersFor } from '../src/trades.js';

const B = S.B, Y = S.G0 + 1;
BK.setPool('bestiary', () => ['grave_walker', 'web_crawler', 'boar', 'wraith', 'haggler']);

test('the table writes what its place knows: a bare table only craft books; a library, a garden, a dark or rich place more', () => {
  assert.deepEqual(BK.tableCategories({}), ['recipes']);
  const lib = BK.tableCategories({ shelves: 15, field: { asp: { lore: 0.8 } } });
  for (const c of ['enchant', 'lore', 'recipes', 'charts', 'bestiary', 'alchemy']) assert.ok(lib.includes(c), c);
  assert.ok(BK.tableCategories({ field: { asp: { life: 0.4 } } }).includes('herbalism'));
  assert.ok(BK.tableCategories({ field: { asp: {}, dark: 0.5 } }).includes('bestiary'));
  assert.ok(BK.tableCategories({ power: 0.5 }).includes('aspects') && !BK.tableCategories({}).includes('aspects'));
});

test('rarity and quality follow process power; pages by rarity and quality; costs classic-like', () => {
  const dist = P => { const r = [0, 0, 0, 0], q = [0, 0, 0, 0]; for (let s = 0; s < 4000; s++) { const b = BK.makeBook('lore', P, s).book; r[b.r]++; q[b.q]++; } return { r, q }; };
  const lo = dist(0), hi = dist(1);
  console.log('book rarity / quality: plain table', JSON.stringify(lo), 'mega base', JSON.stringify(hi));
  assert.equal(lo.r[3], 0, 'no legendary from a plain table'); assert.ok(lo.r[0] > 2400);
  assert.ok(hi.r[3] > 100 && hi.r[2] > lo.r[2] * 3 && hi.q[3] > lo.q[3] + 300);
  assert.ok(BK.pageCount(3, 3) > BK.pageCount(2, 2) && BK.pageCount(2, 2) > BK.pageCount(0, 0));
  for (let s = 0; s < 500; s++) { const f = BK.fillBook('bestiary', { P: s / 500, seed: s }); assert.ok(f.levels >= 1 && f.levels <= 5 && f.lapis >= 1 && f.lapis <= 2); assert.ok(f.result.book.pages.length <= 24); }
  assert.deepEqual(BK.makeBook('herbalism', 0.4, 77), BK.makeBook('herbalism', 0.4, 77), 'deterministic');
});

test('reading teaches: bestiary, herbal, tomes and craft books open the knowledge gates; saved with the player', () => {
  const p = new Player({});
  const best = BK.makeBook('bestiary', 1, 3, { r: 3 }).book;
  assert.ok(BK.readBook(p, best) > 0); assert.ok(BK.knowsMob(p, best.pages[0]));
  assert.equal(BK.readBook(p, best), 0, 'reading twice teaches nothing new');
  const herb = BK.makeBook('herbalism', 0.5, 9).book; BK.readBook(p, herb);
  assert.ok(herb.pages.length && herb.pages.every(id => p.tried.eat.has(id) && BK.knowsHerb(p, id)), 'a plant\'s effects show without eating it');
  const tome = BK.makeBook('enchant', 0.5, 4, { fam: 'blades' }).book; BK.readBook(p, tome);
  assert.ok(tome.pages.every(k => p.knownEnch.has(k) && BK.FAMILIES.blades.includes(k)), 'a tome names its enchantments');
  const craft = BK.makeBook('recipes', 0.5, 5).book; BK.readBook(p, craft); assert.ok(craft.pages.every(id => p.known.has(id)));
  const asp = BK.makeBook('aspects', 0.8, 6).book; BK.readBook(p, asp); assert.ok(BK.knowsAspect(p, asp.pages[0]));
  const p2 = new Player({}); p2.load(JSON.parse(JSON.stringify(p.serialize()))); assert.deepEqual(p2.knowledge, p.knowledge);
  // the item itself: each category is a registered individual book with a tooltip mark
  for (const k of BK.CAT_KEYS) { const d = ITEMS[BK.CATEGORIES[k].id]; assert.equal(d.maxStack, 1); assert.equal(typeof d.onUse, 'function'); assert.ok(d.tipOf({ book: { cat: k, r: 2, q: 1 } }).glyphs); }
});

test('classic enchanted books keep classic numbers; librarians also sell knowledge books', () => {
  for (let s = 0; s < 200; s++) { const o = EN.rollEnchants(B.book, 15, s); for (const x of o) for (const e of x.list) assert.ok(e.lvl <= EN.ENCH_BY_KEY[e.key].max); }
  let classic = 0, know = 0;
  for (let s = 0; s < 600; s++) { const t = EN.tradeBook(mulberry(s)); if (t.id !== undefined) { know++; assert.ok(t.book?.cat && t.price >= 4 && t.price <= 64); } else { classic++; assert.ok(Object.keys(t.ench).length === 1); } }
  console.log('librarian books: classic', classic, 'knowledge', know);
  assert.ok(know > 100 && classic > 300);
  const r = mulberry(1); for (let s = 0; s < 100; s++) assert.equal(EN.tradeBook(r, 0).id, undefined, 'knowledge 0: the classic librarian');
  // through the trade table: the offer gives the book item with its data
  const v = { prof: 'librarian', tier: 4, seed: 0 };
  let seen = false;
  for (let s = 0; s < 60 && !seen; s++) { v.seed = s; for (const o of offersFor(v, (id, t, rr, sp) => sp === 'book' ? EN.tradeBook(rr, 1) : undefined)) if (o.take.book) { seen = true; assert.equal(ITEMS[o.take.id].knowledge, o.take.book.cat); assert.equal(o.take.ench, undefined); } }
  assert.ok(seen, 'a librarian offer carries a knowledge book');
});

test('loot: generated chests hold books by place, rarer in deep and strange places', () => {
  const gen = { lodSample: () => ({ h: S.G0 }), structureAt: () => null };
  const g = fakeGame(S.flatWorld(), { seed: 3 }); g.gen = gen; AU.resetAura();
  const roll = y => { let n = 0, r = 0; for (let i = 0; i < 1500; i++) { const be = { items: new Array(27).fill(null) }; for (const f of HOOKS.loot) f(g, be, i * 3, y, i * 7); const b = be.items.find(Boolean); if (b) { n++; r += b.book.r; } } return { n, avgR: +(r / Math.max(1, n)).toFixed(3) }; };
  const surf = roll(S.G0 + 1), deep = roll(S.G0 - 120);
  console.log('chest books: surface', JSON.stringify(surf), 'deep', JSON.stringify(deep));
  assert.ok(surf.n > 300 && surf.n < 600, 'about a third of chests');
  assert.ok(deep.avgR > surf.avgR + 0.15, 'deeper is rarer');
});

test('table offers for an empty book come from the place (API for the UI)', () => {
  const w = S.flatWorld(); for (let i = -2; i <= 2; i++) { w.set(i, Y, -2, B.bookshelf); w.set(i, Y + 1, -2, B.bookshelf); w.set(i, Y, 2, B.bookshelf); }
  AU.resetAura(); const g = fakeGame(w, { systems: [AU.AuraSystem] }); g.blockEntities = new Map(); g.player = new Player(g); g.player.pos.set(0.5, Y, 0.5); g.run(2);
  const offers = AU.bookOffersAt(g, 0, Y, 0, 15, 1);
  console.log('library table can write:', offers.map(o => o.cat + ':' + BK.RARITY[o.result.book.r]).join(' '));
  assert.ok(offers.some(o => o.cat === 'lore') && offers.some(o => o.cat === 'enchant'));
  for (const o of offers) assert.ok(o.result.id === BK.CATEGORIES[o.cat].id && o.levels >= 1);
});

test('builders: bookFor and libraryBooks give real book items (royal rooms, great libraries)', () => {
  const b = BK.bookFor({ cat: 'bestiary', rarity: 'legendary', quality: 'masterwork', seed: 5 });
  assert.equal(b.id, BK.CATEGORIES.bestiary.id); assert.equal(b.book.r, 3); assert.equal(b.book.q, 3); assert.ok(b.book.pages.length >= 5);
  assert.deepEqual(BK.bookFor({ cat: 'lore', rarity: 2, seed: 9 }), BK.bookFor({ cat: 'lore', rarity: 2, seed: 9 }), 'deterministic');
  const shelf = BK.libraryBooks({ n: 12, seed: 77, minRarity: 'rare', cats: ['lore', 'enchant', 'charts'] });
  assert.equal(shelf.length, 12);
  for (const s of shelf) { assert.ok(s.book.r >= 2 && ['lore', 'enchant', 'charts'].includes(s.book.cat)); assert.equal(ITEMS[s.id].maxStack, 1); assert.ok(s.book.pages.length >= 1); }
  const p = new Player({}); for (const s of shelf) BK.readBook(p, s.book); assert.ok(p.knowledge.lore.length + p.knowledge.charts.length + p.knownEnch.size > 0, 'they read like any book');
});
