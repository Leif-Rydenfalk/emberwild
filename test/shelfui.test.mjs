// The open bookshelf (src/shelfui.js): the look of a spine follows the book.
import test from 'node:test';
import assert from 'node:assert/strict';
await import('../src/gameplay_blocks.js');
const { BY_NAME: B } = await import('../src/blocks.js');
const { spineSpec } = await import('../src/shelfui.js');

test('plain books are leather; enchantment power shows in four steps', () => {
  const plain = spineSpec({ id: B.book, n: 1 });
  assert.equal(plain.power, 0); assert.equal(plain.books.length, 1);
  const of = (ench) => spineSpec({ id: B.enchanted_book ?? B.book, n: 1, ench });
  assert.equal(of({ keen: 1 }).power, 1); assert.equal(of({ keen: 4 }).power, 2); assert.equal(of({ keen: 5, mend: 3 }).power, 3);
  assert.equal(spineSpec(null), null);
});
test('a stack of books stands as several spines; different books differ', () => {
  const st = spineSpec({ id: B.book, n: 3 }); assert.equal(st.books.length, 3);
  const looks = new Set(['a', 'b', 'c', 'd', 'e', 'f'].map(title => { const b = spineSpec({ id: B.book, n: 1, title }).books[0]; return b.color + b.h; }));
  assert.ok(looks.size > 2);
});
