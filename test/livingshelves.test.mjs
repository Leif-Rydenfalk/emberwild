// Living bookshelves (src/systems/livingshelves.js).
import test from 'node:test';
import assert from 'node:assert/strict';
await import('../src/gameplay_blocks.js');
const { BY_NAME: B } = await import('../src/blocks.js');
const { makeBook, CATEGORIES } = await import('../src/magic/books.js');
const S = await import('../src/systems/livingshelves.js');

function game(folk = false) {
  const log = { motes: [], sounds: [], said: [] };
  const g = { ticks: 0, world: { dim: 0, get: () => B.bookshelf }, blockEntities: new Map(), player: { pos: { x: 0, y: 64, z: 0 } },
    entities: { list: folk ? [{ folk: {}, pos: { x: 3, y: 64, z: 3 } }] : [] },
    particles: { glints: (x, y, z, c) => log.motes.push(c) }, audio: { play: (n) => log.sounds.push(n), mob: (a, b) => log.sounds.push(a + ':' + b) }, ui: { toast: (m) => log.said.push(m) } };
  g.shelf = (k, books, o = {}) => g.blockEntities.set(k, { type: 'bookshelf', filled: true, items: books, ...o });
  return { g, log };
}
const book = (cat) => makeBook(cat, 0.5, 11);

test('a shelf reads as its books: the colour of the most, how strong by rarity, and whether two disagree', () => {
  assert.equal(S.moodOf([{ id: B.book, n: 1 }]), null);
  const m = S.moodOf([book('lore'), book('lore'), book('alchemy')]);
  assert.equal(m.cat, 'lore'); assert.equal(m.color, parseInt(CATEGORIES.lore.color.slice(1), 16)); assert.equal(m.argue, null);
  assert.deepEqual(S.moodOf([book('bestiary'), book('herbalism')]).argue, ['bestiary', 'herbalism']);
});

test('near shelves glow and whisper, quarrelling ones say so once; far ones are silent', () => {
  const { g, log } = game();
  g.shelf('0:2,64,0', [book('bestiary'), book('herbalism')]); g.shelf('0:90,64,0', [book('lore')]); g.shelf('1:1,64,1', [book('lore')]);
  S.resetShelves();
  for (let i = 0; i < 6; i++) S.tickShelves(g, () => 0);
  assert.ok(log.motes.length >= 6); assert.ok(log.sounds.includes('page'));
  assert.equal(log.said.length, 1); assert.match(log.said[0], /do not agree/);
  assert.ok(!log.motes.includes(parseInt(CATEGORIES.lore.color.slice(1), 16)), 'not the far one, not another dimension');
});

test('a book taken from a village shelf cries out; from your own it does not', () => {
  const { g, log } = game(true);
  const theirs = [book('lore'), book('recipes')], yours = [book('lore'), book('recipes')];
  g.shelf('0:2,64,0', theirs); g.shelf('0:-2,64,0', yours, { mine: true });
  S.resetShelves(); S.tickShelves(g, () => 1);
  yours.pop(); S.tickShelves(g, () => 1); assert.equal(log.said.length, 0);
  theirs.pop(); S.tickShelves(g, () => 1);
  assert.match(log.said[0], /cries out/); assert.match(log.said[0], /Put it back/);
});
