// Bookshelves hold real books (Leif: "books in bookshelves ... should be random, and it should be possible to open
// bookshelves and edit and take out and insert books. The more and the better books you have in them, the higher
// level the enchanting table becomes"). Every bookshelf (plain and chiseled) keeps its books in a block entity
// (type 'bookshelf', items). Shelves the world generated are filled lazily the first time they are opened or broken;
// shelves a player places start with the 3 books they were made from. Pure logic: the game passes itself in.
import { BLOCKS, BY_NAME as B } from './blocks.js';
import { lootBook } from './magic/books.js';
import { SHELF_OFFSETS, magicOf } from './enchant.js';
import { bookMeta, leafCount } from './stacking.js';
import { hash3 } from './noise.js';

export const SHELF_SLOTS = 6;
export const isShelf = (id) => /^((chiseled|golden|iron_bound)_)?bookshelf(_\d)?$/.test(BLOCKS[id]?.name || '');
const key = (g, x, y, z) => g.beKey(x, y, z);
// the books of the shelf at (x, y, z), generating them once for a shelf the world made
export function shelfBooks(game, x, y, z) {
  const be = game.blockEntity(x, y, z, 'bookshelf'); be.items ||= [];
  if (!be.filled) {
    be.filled = true;
    if (!be.items.length && BLOCKS[game.world.get(x, y, z)]?.name === 'bookshelf') {   // a generated plain shelf: random books (only wooden ones are generated)
      const seed = (game.seed | 0) ^ 0x5be1f, r = (k) => hash3(x * 7 + k, y, z * 13 - k, seed);
      const deep = y < 40 ? 1 : 0, n = 2 + Math.floor(r(0) * 5);
      for (let k = 0; k < n; k++) { const b = lootBook(r(k + 1), deep + (r(k + 9) < 0.15 ? 1 : 0), (seed + k * 7919 + x * 31 + z) | 0); be.items.push(b ? { ...b, n: 1 } : { id: B.book, n: 1 }); }
    }
  }
  return be.items;
}
// a player placed one: the books it was crafted from (Leif: "bookshelves crafted from enchanted books keep those
// books with their stats"): the placed stack carries them in stack.books; a plain one holds 3 plain books.
// A shelf stack that was emptied before it was broken places empty.
export function placedShelf(game, x, y, z, stack = null) {
  const be = game.blockEntity(x, y, z, 'bookshelf');
  be.items = Array.isArray(stack?.books) ? JSON.parse(JSON.stringify(stack.books)) : [{ id: B.book, n: 3 }]; be.filled = true; be.mine = true;   // yours: it never guards itself against you
  shelfLook(game, x, y, z);
}
// the plain shelf shows its books: 3 or more the full shelf, 1-2 the partly filled look, none the bare boards
// (content/enchanting.js bookshelf_0 / bookshelf_1); chiseled shelves keep their own per-book looks
// (golden and iron-bound ones too: content/gilded_shelves.js)
const PLAIN = /^((?:golden_|iron_bound_)?bookshelf)(_[0-5])?$/;
export const isPlainShelf = (id) => PLAIN.test(BLOCKS[id]?.name || '');
export const shelfBase = (id) => B[PLAIN.exec(BLOCKS[id]?.name || '')?.[1] ?? 'bookshelf'];
// magic = the enchantment levels the books hold: any makes them glow (_2 few, _4 full), DEEP_MAGIC and more burns
// brighter (_3, _5). Looks: content/gilded_shelves.js
export const DEEP_MAGIC = 8;
export function shelfLookId(n, base = B.bookshelf, magic = 0) {
  const name = BLOCKS[base]?.name || 'bookshelf';
  if (n <= 0) return B[name + '_0'] ?? base;
  const plain = n < 3 ? B[name + '_1'] ?? base : base;
  return magic > 0 ? B[name + '_' + ((n < 3 ? 2 : 4) + (magic >= DEEP_MAGIC ? 1 : 0))] ?? plain : plain;
}
export function shelfLook(game, x, y, z) {
  const cur = game.world?.get?.(x, y, z); if (!isPlainShelf(cur)) return cur;
  const be = game.blockEntities?.get?.(game.beKey(x, y, z)); if (!be?.filled) return cur;
  const books = be.items || [], magic = books.reduce((t, s) => t + (s ? Math.max(magicOf(s), s.id === B.enchanted_book ? 1 : 0) : 0), 0);
  const want = shelfLookId(leafCount({ items: books }), shelfBase(cur), magic);
  if (want !== cur && want !== undefined && game.world.set) game.world.set(x, y, z, want);
  return want;
}
// the books a crafted bookshelf keeps (recipes: 6 planks + 3 books): every book unit taken from the grid, all data kept
export function shelfFromBooks(books) {
  const out = [];
  for (const b of books || []) { if (!b) continue; const one = JSON.parse(JSON.stringify(b)); one.n = 1; out.push(one); }
  return out;
}
// what one book (or a stack of books) adds: ordinary 1, rarer and better more
export function bookValue(st) {
  if (!st) return 0;
  if (Array.isArray(st.items)) return st.items.reduce((t, x) => t + bookValue(x), 0);
  const m = bookMeta(st), ench = st.ench ? Object.values(st.ench).reduce((t, l) => t + (l | 0), 0) : 0;   // an enchanted book weighs more
  return (st.n || 1) * (1 + 0.3 * m.rarity + 0.2 * m.quality + 0.1 * Math.min(5, ench));
}
// a shelf's worth to the enchanting table: three ordinary books make one classic shelf (1); better ones up to 1.5;
// an empty shelf nothing; a generated shelf nobody opened yet counts as a classic full one
export function shelfValue(game, x, y, z) {
  const be = game.blockEntities?.get(key(game, x, y, z));
  const own = BLOCKS[game.world?.get?.(x, y, z)]?.shelfPower || 1;   // a golden shelf lends its books more
  if (!be?.filled) return 1;
  return Math.min(1.5, own * (be.items || []).reduce((t, s) => t + bookValue(s), 0) / 3);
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
  return { power: Math.min(15, Math.round(sum * 10) / 10), luck: Math.max(0, Math.min(1, (sum - 15) / 7.5)), shelves, magic: magicNear(game, x, y, z) };
}
// enchantment levels gathered near (x, y, z): enchanted books and gear in shelves, chests, racks and other block
// entities within MAGIC_R, and what the player carries (half). Feeds enchant.js growthOf (Leif: power grows with play).
export const MAGIC_R = 6;
export function magicNear(game, x, y, z) {
  let m = 0; const dim = game.world?.dim ?? 0;
  for (const [k, be] of game.blockEntities || []) {
    const mt = /^(-?\d+):(-?\d+),(-?\d+),(-?\d+)$/.exec(k); if (!mt || +mt[1] !== dim) continue;
    if (Math.abs(+mt[2] - x) > MAGIC_R || Math.abs(+mt[3] - y) > MAGIC_R || Math.abs(+mt[4] - z) > MAGIC_R) continue;
    for (const st of be?.items || []) m += magicOf(st);
  }
  const p = game.player; let own = 0;
  if (p) for (const st of [...(p.inv || []), ...(p.armor || []), ...(p.offhand || [])]) own += magicOf(st);
  return m + own / 2;
}
// how the table feels, in words only (Leif: never a power number; no "... and more"): the classic ring strength and
// what has grown around it
const LORE = ['The table is silent. No books stand near it.', 'A few books murmur somewhere near.', 'The pages around it stir.',
  'The books around it whisper together.', 'The whole room listens. The books speak as one.'];
export function tableLore(power = 0, luck = 0, growth = 0) {
  const k = power <= 0 ? 0 : power < 5 ? 1 : power < 10 ? 2 : power < 15 ? 3 : 4;
  const tail = growth >= 0.5 ? ' Old magic is gathered here; it knows your hand.' : growth >= 0.2 ? ' Something here remembers what you have made.' : '';
  return LORE[k] + (luck > 0 ? ' Rare old volumes lend it a deeper voice.' : '') + tail;
}
export const shelfCount = (be) => leafCount({ items: be?.items || [] });
