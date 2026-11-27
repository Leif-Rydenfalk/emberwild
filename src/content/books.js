// Knowledge books: one item per category (items 2028-2035, maxStack 1), painters, reading on use. The kinds, rolls
// and what reading teaches: src/magic/books.js. Imported by content/index.js so the worker registers the same ids.
import { registerItem as I } from '../blocks.js';
import { addPainter } from '../textures.js';
import { CATEGORIES, CAT_KEYS, readBook, bookTip } from '../magic/books.js';

const hex = h => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16), 255];
const shade = (c, f) => [Math.min(255, c[0] * f), Math.min(255, c[1] * f), Math.min(255, c[2] * f), c[3] ?? 255];
function paint(fn) { return (img, r) => { const px = (x, y, c) => { if (x < 0 || y < 0 || x > 15 || y > 15) return; const i = (y * 16 + x) * 4; img[i] = c[0]; img[i + 1] = c[1]; img[i + 2] = c[2]; img[i + 3] = c[3] ?? 255; }; for (let i = 0; i < img.length; i++) img[i] = 0; fn(px, r); }; }
const art = (rows, pal) => paint((px, r) => rows.forEach((row, y) => [...row].forEach((ch, x) => { if (pal[ch]) px(x, y, shade(pal[ch], 0.92 + r() * 0.16)); })));
// a closed book: coloured cover, pale page edge, a sigil on the front
const ROWS = ['', '...CCCCCCCCC', '..CCCCCCCCCP', '..CCCCCCCCCP', '..CCCSSSCCCP', '..CCCSCSCCCP', '..CCCSSSCCCP', '..CCCCSCCCCP', '..CCCCSCCCCP', '..CCCCCCCCCP', '..CCCCCCCCCP', '..CCCCCCCCCP', '..cccccccccP', '...PPPPPPPPP'];
for (const k of CAT_KEYS) {
  const C = CATEGORIES[k], col = hex(C.color);
  addPainter('item_' + C.item, art(ROWS, { C: col, c: shade(col, 0.6), P: hex('#e8dcc0'), S: hex('#e8c860') }));
  I(C.id, C.item, { display: C.display, maxStack: 1, knowledge: k, tipOf: bookTip,
    // reading teaches the pages; the first reading of a book also gives a little experience
    onUse({ game, stack }) {
      const p = game.player, b = stack?.book; if (!p || !b) return;
      const n = readBook(p, b);
      if (!b.read) { b.read = 1; p.addXp?.(1 + (b.r | 0) * 2 + (b.q | 0)); }
      game.audio?.play?.(n ? 'page' : 'click'); if (n) game.events?.emit?.('flag', 'read');
      game.ui?.refresh?.();
    } });
}
