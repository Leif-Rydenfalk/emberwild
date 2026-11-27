// Bookshelves hold real books (Leif: "books in bookshelves ... should be random, and it should be possible to open
// bookshelves and edit and take out and insert books. The more and the better books you have in them, the higher
// level the enchanting table becomes"). Every bookshelf (plain and chiseled) keeps its books in a block entity
// (type 'bookshelf', items). Shelves the world generated are filled lazily the first time they are opened or broken;
// shelves a player places start with the 3 books they were made from. Pure logic: the game passes itself in.
import { BLOCKS, BY_NAME as B } from './blocks.js';
import { lootBook } from './magic/books.js';
import { SHELF_OFFSETS } from './enchant.js';
import { bookMeta, leafCount } from './stacking.js';
import { hash3 } from './noise.js';

export const SHELF_SLOTS = 6;
export const isShelf = (id) => /^(chiseled_)?bookshelf(_\d)?$/.test(BLOCKS[id]?.name || '');
const key = (g, x, y, z) => g.beKey(x, y, z);
// the books of the shelf at (x, y, z), generating them once for a shelf the world made
export function shelfBooks(game, x, y, z) {
  const be = game.blockEntity(x, y, z, 'bookshelf'); be.items ||= [];
  if (!be.filled) {
    be.filled = true;
    if (!be.items.length && BLOCKS[game.world.get(x, y, z)]?.name === 'bookshelf') {   // a generated plain shelf: random books
      const seed = (game.seed | 0) ^ 0x5be1f, r = (k) => hash3(x * 7 + k, y, z * 13 - k, seed);
      const deep = y < 40 ? 1 : 0, n = 2 + Math.floor(r(0) * 5);
      for (let k = 0; k < n; k++) { const b = lootBook(r(k + 1), deep + (r(k + 9) < 0.15 ? 1 : 0), (seed + k * 7919 + x * 31 + z) | 0); be.items.push(b ? { ...b, n: 1 } : { id: B.book, n: 1 }); }
    }
  }
  return be.items;
}
// a player placed one: the 3 books it was crafted from
export function placedShelf(game, x, y, z) { const be = game.blockEntity(x, y, z, 'bookshelf'); be.items = [{ id: B.book, n: 3 }]; be.filled = true; }
// what one book (or a stack of books) adds: ordinary 1, rarer and better more
export function bookValue(st) {
  if (!st) return 0;
  if (Array.isArray(st.items)) return st.items.reduce((t, x) => t + bookValue(x), 0);
  const m = bookMeta(st); return (st.n || 1) * (1 + 0.3 * m.rarity + 0.2 * m.quality);
}
// a shelf's worth to the enchanting table: three ordinary books make one classic shelf (1); better ones up to 1.5;
// an empty shelf nothing; a generated shelf nobody opened yet counts as a classic full one
export function shelfValue(game, x, y, z) {
  const be = game.blockEntities?.get(key(game, x, y, z));
  if (!be?.filled) return 1;
  return Math.min(1.5, (be.items || []).reduce((t, s) => t + bookValue(s), 0) / 3);
}
// the table's power: the classic ring (two out, one gap, two high), each shelf by its books; 15 = classic level 30.
// Returns { power (0..15, what the offers use), luck (0..1: good books beyond the classic count), shelves }
export function enchantPower(game, x, y, z) {
  const get = (a, b, c) => game.world.get(a, b, c), open = (id) => id === 0 || !!BLOCKS[id]?.replaceable;
  let sum = 0, shelves = 0;
  for (const [dx, dy, dz] of SHELF_OFFSETS) {
    if (!isShelf(get(x + dx, y + dy, z + dz)) || !open(get(x + Math.trunc(dx / 2), y + dy, z + Math.trunc(dz / 2)))) continue;
    shelves++; sum += shelfValue(game, x + dx, y + dy, z + dz);
  }
  return { power: Math.min(15, Math.round(sum * 10) / 10), luck: Math.max(0, Math.min(1, (sum - 15) / 7.5)), shelves };
}
export const shelfCount = (be) => leafCount({ items: be?.items || [] });
