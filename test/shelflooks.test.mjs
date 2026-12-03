// R347 follow-up: an enchanted book on a shelf only changes its look; every system that knows shelves by name must
// still see the same shelf (full looks as 'bookshelf', few-book looks as 'bookshelf_1').
import assert from 'node:assert/strict';
import { BLOCKS, BY_NAME as B } from '../src/blocks.js';
import '../src/content/enchanting.js';
import '../src/content/pile.js';
import '../src/content/gilded_shelves.js';
import { shelfLike, shelfLikeId } from '../src/shelflook.js';
import { roleOf, ROLE } from '../src/works/surround.js';
import { blockValue } from '../src/magic/base.js';
import { emanationOf } from '../src/magic/emanation.js';
import { surroundings } from '../src/magic/power.js';
import { flammability } from '../src/fire.js';

const pairs = [['bookshelf_4', 'bookshelf'], ['bookshelf_5', 'bookshelf'], ['bookshelf_2', 'bookshelf_1'], ['bookshelf_3', 'bookshelf_1']];
for (const [look, like] of pairs) {
  const a = B[look], b = B[like];
  assert.ok(a && b, look);
  assert.equal(shelfLikeId(a), b);
  assert.deepEqual(roleOf(a), roleOf(b), 'station role ' + look);
  assert.equal(blockValue(a), blockValue(b), 'base value ' + look);
  assert.deepEqual(emanationOf(a), emanationOf(b), 'emanation ' + look);
  assert.deepEqual(flammability(a), flammability(b), 'burns like ' + like);
}
assert.equal(roleOf(B.bookshelf_4).r, ROLE.SHELF);
assert.ok(blockValue(B.bookshelf_4) > 3);
const one = (id) => surroundings({ get: (x, y, z) => (x === 1 && y === 0 && z === 0 ? id : 0) }, 0, 0, 0, null).shelves;
assert.equal(one(B.bookshelf_4), 1);
assert.equal(one(B.bookshelf), 1);
assert.equal(shelfLike('golden_bookshelf_5'), 'golden_bookshelf');
assert.equal(shelfLike('chiseled_bookshelf_3'), 'chiseled_bookshelf_3', 'chiseled shelves keep their own looks');
assert.equal(shelfLike('bookshelf_0'), 'bookshelf_0');
assert.ok(BLOCKS[B.bookshelf_4]);
console.log('ok shelf looks');
