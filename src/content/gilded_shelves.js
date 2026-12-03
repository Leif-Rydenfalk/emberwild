// Bookshelves of other materials (Leif 2026-11-30: "i should be able to build golden bookshelves adn out of other
// materials then just wood. its the same item jsut differnet proerppties and looks based on the properties"):
// golden and iron-bound shelves (blocks 37500-37505). The same shelf with the same books, screen and rules; golden
// ones lend the enchanting table more (shelves.js shelfPower), iron-bound ones are hard to break and blast.
// Each has the three looks of the plain shelf: full, a few books (_1), bare (_0). Imported after content/pile.js.
// All three kinds also show enchanted books (blocks 37510-37521): glowing spines, brighter the deeper their magic
// (_2 few, _3 few and deep, _4 full, _5 full and deep; shelves.js shelfLookId).
import { registerBlock as RB, BLOCKS, BY_NAME as B } from '../blocks.js';
import { addPainter, painterFor } from '../textures.js';
import { HOOKS } from '../registry.js';

const KINDS = [
  { base: 37500, name: 'golden_bookshelf', display: 'Golden Bookshelf', metal: [232, 188, 64], hardness: 2, blast: 6, power: 1.25 },
  { base: 37503, name: 'iron_bound_bookshelf', display: 'Iron-bound Bookshelf', metal: [150, 150, 164], hardness: 4, blast: 12, power: 1 },
];
// the wooden shelf's own painting, its boards sheathed in the metal
const sheathed = (tile, metal) => (img, r, k) => {
  painterFor(tile)?.(img, r, k);
  const put = (x, y, f) => { const i = (y * 16 + x) * 4; for (let c = 0; c < 3; c++) img[i + c] = Math.min(255, metal[c] * f); img[i + 3] = 255; };
  for (let x = 0; x < 16; x++) { put(x, 0, 1.15); put(x, 7, 0.75); put(x, 8, 1.05); put(x, 15, 0.65); }
  for (let y = 0; y < 16; y++) { put(0, y, y % 4 === 1 ? 1.3 : 0.95); put(15, y, y % 4 === 1 ? 1.1 : 0.7); }
};
export const MATERIAL_SHELVES = [];
const plain = BLOCKS[B.bookshelf];
if (plain) for (const k of KINDS) {
  const looks = [['', 'bookshelf'], ['_1', 'bookshelf_few'], ['_0', 'bookshelf_bare']];
  for (const [suffix, tile] of looks) addPainter(k.name + suffix, sheathed(tile, k.metal));
  looks.forEach(([suffix], i) => {
    const painted = k.name + suffix;
    const d = RB(k.base + i, painted, { tex: { top: k.name + '_0', side: painted }, hardness: k.hardness, blast: k.blast, tool: 'axe', sound: 'wood', display: k.display, shelfPower: k.power, hidden: i > 0, drop: k.base });
    for (const f of ['onUse', 'onPlace', 'onBreak', 'sneakUse']) if (plain[f] !== undefined) d[f] = plain[f];
  });
  MATERIAL_SHELVES.push(k.base);
}
// enchanted books on the shelf: some spines burn violet with a pale rune; deep magic burns more of them, white-gold,
// and lights the boards behind
const glowing = (under, deep, few) => (img, r, k) => {
  under(img, r, k);
  const set = (x, y, c) => { const i = (y * 16 + x) * 4; img[i] = c[0]; img[i + 1] = c[1]; img[i + 2] = c[2]; img[i + 3] = 255; };
  const lit = (x, y, c, a) => { const i = (y * 16 + x) * 4; for (let n = 0; n < 3; n++) img[i + n] = img[i + n] * (1 - a) + c[n] * a; };
  const spines = deep ? (few ? [[3, 9], [8, 9], [12, 9]] : [[2, 1], [7, 1], [12, 1], [4, 9], [10, 9]]) : (few ? [[5, 9]] : [[4, 1], [10, 9]]);
  const [body, rune] = deep ? [[255, 214, 120], [255, 255, 244]] : [[150, 90, 220], [226, 196, 255]];
  for (const [x, y0] of spines) {
    for (let y = y0; y < y0 + 6; y++) { set(x, y, body); set(x + 1, y, body); if (deep) { lit(x - 1, y, [190, 110, 255], 0.65); lit(x + 2, y, [190, 110, 255], 0.65); } }
    set(x, y0 + 1, rune); set(x + 1, y0 + 3, rune); set(x, y0 + 4, rune);
  }
};
export const ENCHANTED_SHELF_LOOKS = [];
['bookshelf', 'golden_bookshelf', 'iron_bound_bookshelf'].forEach((kind, k) => {
  const like = BLOCKS[B[kind]]; if (!like) return;
  for (let i = 0; i < 4; i++) {
    const few = i < 2, deep = i % 2 === 1, name = `${kind}_${i + 2}`;
    const wood = few ? 'bookshelf_few' : 'bookshelf', metal = KINDS.find((m) => m.name === kind)?.metal;
    const under = metal ? sheathed(wood, metal) : (img, r, n) => painterFor(wood)?.(img, r, n);
    addPainter(name, glowing(under, deep, few));
    const d = RB(37510 + k * 4 + i, name, { tex: { top: metal ? kind + '_0' : 'oak_planks', side: name }, hardness: like.hardness, ...(like.blast !== undefined && { blast: like.blast }), tool: 'axe', sound: 'wood', display: like.display, ...(like.shelfPower !== undefined && { shelfPower: like.shelfPower }), hidden: true, drop: B[kind] });
    for (const f of ['onUse', 'onPlace', 'onBreak', 'sneakUse']) if (like[f] !== undefined) d[f] = like[f];
    ENCHANTED_SHELF_LOOKS.push(B[name]);
  }
});

// recipes: the bookshelf's own, ingots for planks (recipes.js runs this hook: it cannot be imported from here)
HOOKS.recipes.push(({ shaped, recipes }) => {
  const books = B.enchanted_book !== undefined ? [B.book, B.enchanted_book] : B.book;
  // the wooden shelf takes enchanted books too: recipes.js read B.enchanted_book before it was registered
  for (const r of recipes) if (r.out === B.bookshelf && r.key?.B !== undefined) r.key.B = books;
  for (const [shelf, ingot] of [[B.golden_bookshelf, B.gold_ingot], [B.iron_bound_bookshelf, B.iron_ingot]]) if (shelf !== undefined && ingot !== undefined) shaped(['PPP', 'BBB', 'PPP'], { P: ingot, B: books }, shelf);
});
