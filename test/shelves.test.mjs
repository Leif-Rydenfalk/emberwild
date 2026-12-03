// Bookshelves hold real books; the enchanting table counts them (src/shelves.js, content/pile.js).
import test from 'node:test';
import assert from 'node:assert/strict';
await import('../src/gameplay_blocks.js');
const { BY_NAME: B, BLOCKS, ITEMS } = await import('../src/blocks.js');
const S = await import('../src/shelves.js');
const { SHELF_OFFSETS } = await import('../src/enchant.js');

function game() {
  const blocks = new Map(), K = (x, y, z) => `${x},${y},${z}`, g = { seed: 7, blockEntities: new Map() };
  g.world = { get: (x, y, z) => blocks.get(K(x, y, z)) ?? 0, set: (x, y, z, id) => blocks.set(K(x, y, z), id) };
  g.beKey = (x, y, z) => '0:' + K(x, y, z);
  g.blockEntity = (x, y, z, type) => { const k = g.beKey(x, y, z); let b = g.blockEntities.get(k); if (!b) g.blockEntities.set(k, (b = { type, items: [] })); return b; };
  return g;
}
const tome = (r, q) => ({ id: B.written_book, n: 1, book: { v: 1, cat: 'lore', r, q, pages: ['a'] } });

test('a generated shelf fills with random books once; a placed one holds the 3 it was made from; breaking drops books and the shelf', () => {
  const g = game(); g.world.set(0, 64, 0, B.bookshelf);
  const a = S.shelfBooks(g, 0, 64, 0); assert.ok(a.length >= 2 && a.every(b => b.n >= 1 && ITEMS[b.id]));
  assert.equal(S.shelfBooks(g, 0, 64, 0), a, 'filled once');
  const g2 = game(); g2.world.set(5, 64, 0, B.bookshelf); assert.notDeepEqual(S.shelfBooks(g2, 5, 64, 0), a, 'another spot, other books');
  g.world.set(1, 64, 0, B.bookshelf); BLOCKS[B.bookshelf].onPlace({ x: 1, y: 64, z: 0, game: g });
  assert.deepEqual(S.shelfBooks(g, 1, 64, 0), [{ id: B.book, n: 3 }]);
  assert.equal(BLOCKS[B.bookshelf].drop, B.bookshelf, 'the shelf drops itself (its books come from its block entity)');
  g.world.set(2, 64, 0, B.bookshelf); assert.equal(BLOCKS[B.bookshelf].onBreak({ x: 2, y: 64, z: 0, game: g }), true); assert.ok(g.blockEntity(2, 64, 0).items.length >= 2, 'an unopened shelf gets its books before it breaks');
  assert.equal(ITEMS[B.arcane_table].display, 'Enchanting Table');
});

test('right-click opens a shelf (books only); what is put in or taken stays in its block entity', () => {
  const g = game(); g.world.set(0, 64, 0, B.bookshelf); BLOCKS[B.bookshelf].onPlace({ x: 0, y: 64, z: 0, game: g });
  let opened = null; g.ui = { chestScreen: (slots, title, o) => { opened = { slots, title, o }; } };
  assert.equal(BLOCKS[B.bookshelf].onUse({ x: 0, y: 64, z: 0, game: g, stack: null }), true);
  assert.equal(opened.title, 'Bookshelf'); assert.equal(opened.o.accepts, 'books'); assert.equal(opened.slots.length, 6);
  opened.slots[1] = tome(3, 3); opened.o.onClose(); assert.equal(g.blockEntity(0, 64, 0).items.length, 2);
  assert.equal(BLOCKS[B.bookshelf].onUse({ x: 0, y: 64, z: 0, game: g, stack: { id: B.dirt, n: 1 } }), false, 'a block in hand places as usual');
});

test('the enchanting table: a full ring of ordinary shelves is classic 15; empty shelves nothing; better books a little luck', () => {
  const g = game(), T = [0, 64, 0], ring = SHELF_OFFSETS.slice(0, 15);
  for (const [dx, dy, dz] of ring) g.world.set(T[0] + dx, T[1] + dy, T[2] + dz, B.bookshelf);
  assert.equal(S.enchantPower(g, ...T).power, 15, 'generated shelves nobody opened: classic');
  for (const [dx, dy, dz] of ring) { const be = g.blockEntity(T[0] + dx, T[1] + dy, T[2] + dz); be.items = []; be.filled = true; }
  assert.equal(S.enchantPower(g, ...T).power, 0, 'all emptied: nothing');
  for (const [dx, dy, dz] of ring) g.blockEntity(T[0] + dx, T[1] + dy, T[2] + dz).items = [{ id: B.book, n: 3 }];
  assert.equal(S.enchantPower(g, ...T).power, 15); assert.equal(S.enchantPower(g, ...T).luck, 0);
  for (const [dx, dy, dz] of ring) g.blockEntity(T[0] + dx, T[1] + dy, T[2] + dz).items = [tome(3, 3), tome(3, 3), tome(2, 3)];
  const best = S.enchantPower(g, ...T); assert.equal(best.power, 15); assert.ok(best.luck > 0, 'better books: some luck beyond classic');
  g.blockEntity(T[0] + ring[0][0], T[1] + ring[0][1], T[2] + ring[0][2]).items = [{ id: B.book, n: 1 }];
  const half = game(); for (const [dx, dy, dz] of ring.slice(0, 6)) { half.world.set(dx, 64 + dy, dz, B.bookshelf); const be = half.blockEntity(dx, 64 + dy, dz); be.items = [{ id: B.book, n: 1 }]; be.filled = true; }
  assert.equal(S.enchantPower(half, 0, 64, 0).power, 2, 'six shelves with one book each: a weak table');
});

test('golden and iron-bound bookshelves: the same shelf, their own looks, golden lends the table more', async () => {
  await import('../src/content/index.js'); const R = await import('../src/recipes.js'); R.finalizeRecipes?.();
  const { BY_NAME: N, BLOCKS } = await import('../src/blocks.js');
  const S = await import('../src/shelves.js');
  for (const k of ['golden_bookshelf', 'iron_bound_bookshelf']) {
    const id = N[k]; assert.ok(id !== undefined && S.isShelf(id) && S.isPlainShelf(N[k + '_0']));
    assert.equal(S.shelfBase(N[k + '_1']), id); assert.equal(S.shelfLookId(0, id), N[k + '_0']); assert.equal(S.shelfLookId(1, id), N[k + '_1']); assert.equal(S.shelfLookId(3, id), id);
    assert.equal(BLOCKS[N[k + '_0']].drop, id); assert.equal(BLOCKS[id].onUse, BLOCKS[N.bookshelf].onUse);
    assert.ok(R.RECIPES.some(r => r.out === id), k + ' can be crafted');
  }
  assert.equal(S.shelfBase(N.bookshelf), N.bookshelf);
  const val = (name) => S.shelfValue({ beKey: () => 'k', world: { get: () => N[name] }, blockEntities: new Map([['k', { filled: true, items: [{ id: N.book, n: 3 }] }]]) }, 0, 0, 0);
  assert.ok(val('golden_bookshelf') > val('bookshelf')); assert.equal(val('iron_bound_bookshelf'), val('bookshelf'));
});

test('the block on the wall shows enchanted books, more strongly the deeper their magic; every look is one thing', async () => {
  await import('../src/content/index.js');
  const { BY_NAME: N, BLOCKS } = await import('../src/blocks.js');
  const S = await import('../src/shelves.js');
  const { loreLines } = await import('../src/tiplines.js');
  const { painterFor } = await import('../src/textures.js');
  const paint = (name) => { const img = new Uint8ClampedArray(16 * 16 * 4); let s = 1; painterFor(name)(img, () => (s = (s * 16807) % 2147483647) / 2147483647, 0); return Buffer.from(img).toString('base64'); };
  const book = (lv) => ({ id: N.enchanted_book, n: 1, ench: { sharpness: lv } });
  for (const kind of ['bookshelf', 'golden_bookshelf', 'iron_bound_bookshelf']) {
    const id = N[kind];
    const look = (items) => { let cur = id; const g = { beKey: () => 'k', world: { get: () => cur, set: (x, y, z, v) => { cur = v; } }, blockEntities: new Map([['k', { filled: true, items }]]) }; S.shelfLook(g, 0, 0, 0); return BLOCKS[cur].name; };
    const plain = { id: N.book, n: 1 };
    assert.equal(look([plain, plain, plain]), kind); assert.equal(look([book(2)]), kind + '_2'); assert.equal(look([book(5), book(4)]), kind + '_3');
    assert.equal(look([plain, plain, book(2)]), kind + '_4'); assert.equal(look([plain, plain, book(9)]), kind + '_5');
    for (const n of [2, 3, 4, 5]) {
      const v = N[`${kind}_${n}`]; assert.ok(S.isShelf(v) && S.isPlainShelf(v)); assert.equal(S.shelfBase(v), id); assert.equal(BLOCKS[v].drop, id); assert.equal(BLOCKS[v].onUse, BLOCKS[id].onUse);
      const wood = n < 4 ? 'bookshelf_few' : 'bookshelf', under = kind === 'bookshelf' ? wood : kind + (n < 4 ? '_1' : '');
      assert.notEqual(paint(`${kind}_${n}`), paint(under), 'looks different from the unenchanted one');
    }
    assert.notEqual(paint(kind + '_4'), paint(kind + '_5'));
    assert.ok(loreLines({ id, n: 1, books: [] }, { name: kind }).some((l) => /empty/.test(l.text)), kind + ' tooltip');
  }
});
