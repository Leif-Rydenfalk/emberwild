// Enchanting and golden food content (items 33100-33109): the enchanted golden apple with its classic effects.
// Classic golden food (Leif 2026-11-28: "golden apples / golden food give classic effects"):
//   golden apple            4 food, 9.6 saturation, Regeneration II 5 s, Absorption I 2 min (balance.js + alchemy.js)
//   enchanted golden apple  4 food, 9.6 saturation, Regeneration II 20 s, Absorption IV 2 min, Resistance I 5 min,
//                           Fire Resistance 5 min; eaten even when full; found in loot; crafted the old classic way
//                           from 8 gold blocks around an apple
//   golden carrot           6 food, 14.4 saturation, no effect (balance.js)
import { registerItem as I, BY_NAME as B } from '../blocks.js';
import { HOOKS } from '../registry.js';
export const ENCHANTED_GOLDEN_APPLE_FX = [['mend', 2, 400, 1], ['absorption', 4, 2400, 1], ['ward', 1, 6000, 1], ['fire_ward', 1, 6000, 1]];
I(33100, 'enchanted_golden_apple', { icon: 'item_golden_apple', food: 4, sat: 1.2, regen: true, eatFx: ENCHANTED_GOLDEN_APPLE_FX, glint: true, rarity: 3, display: 'Enchanted Golden Apple',
  lore: 'Gold laid over an apple by an old and patient hand; the magic in it never fades.' });
HOOKS.recipes.push(({ shaped }) => {
  if (B.gold_block !== undefined && B.apple !== undefined) shaped(['GGG', 'GAG', 'GGG'], { G: B.gold_block, A: B.apple }, B.enchanted_golden_apple);
});

// ---- bookshelves that show their books (Leif: "become empty when emptied"): the plain shelf with 3+ books, a
// partly filled one (1-2 books, the lower board bare) and an empty one (bare boards). One kind of thing: the same
// item, the same behaviour (content/pile.js), shelves.js shelfLook swaps the block whenever the count changes.
import { registerBlock as RB, BLOCKS } from '../blocks.js';
import { addPainter } from '../textures.js';
const rgb = h => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const SPINES = ['#c24a48', '#3e78c0', '#4caa62', '#d8aa40', '#8a56b8', '#3eaaa6', '#c8743a'].map(rgb);
const shelfPaint = (rows) => (img, r) => {
  const put = (x, y, c, f = 1) => { const i = (y * 16 + x) * 4; img[i] = Math.min(255, c[0] * f); img[i + 1] = Math.min(255, c[1] * f); img[i + 2] = Math.min(255, c[2] * f); img[i + 3] = 255; };
  const wood = rgb('#b07d46'), back = rgb('#5a3c24');
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) put(x, y, back, 0.9 + r() * 0.15);
  [1, 9].forEach((y0, k) => {
    if (k < rows) { let x = 1; while (x < 15) { const w = Math.min(15 - x, 2 + (r() < 0.3 ? 1 : 0)), h = 5 + (r() < 0.55 ? 1 : 0), c = SPINES[(r() * SPINES.length) | 0];
      for (let s = 0; s < w; s++) for (let y = y0 + 6 - h; y < y0 + 6; y++) put(x + s, y, c, s === 0 ? 1.15 : s === w - 1 ? 0.8 : 1); x += w + (r() < 0.25 ? 1 : 0); } }
    for (let x = 0; x < 16; x++) { put(x, y0 - 1, wood, 1.1); put(x, y0 + 6, wood, 0.95); }
  });
  for (let x = 0; x < 16; x++) { put(x, 0, wood, 1.12); put(x, 7, wood, 0.85); put(x, 15, wood, 0.85); }
  for (let y = 0; y < 16; y++) { put(0, y, wood, 0.95); put(15, y, wood, 0.85); }
};
addPainter('bookshelf_bare', shelfPaint(0));
addPainter('bookshelf_few', shelfPaint(1));
export const SHELF_LOOK = [];
if (B.bookshelf !== undefined) {
  const base = BLOCKS[B.bookshelf];
  for (const [id, name, side] of [[33110, 'bookshelf_0', 'bookshelf_bare'], [33111, 'bookshelf_1', 'bookshelf_few']]) {
    const d = RB(id, name, { tex: { top: 'oak_planks', side }, hardness: base.hardness ?? 1.5, tool: 'axe', sound: 'wood', drop: B.bookshelf, display: 'Bookshelf', hidden: true });
    for (const k of ['onUse', 'onPlace', 'onBreak', 'sneakUse']) if (base[k] !== undefined) d[k] = base[k];
    SHELF_LOOK.push(id);
  }
}
