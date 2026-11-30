// The kingdom: content only (items 34000-34049 are this package's). Imported by content/index.js so the worker
// registers the same ids. Behaviour: src/realm/items.js (sealing, empowering, delivery), src/realm/law.js (what a
// law does). Papers to write on are the Pile's own (note, scroll) and the Book and Quill.
import { registerItem as I } from '../blocks.js';
import { addPainter } from '../textures.js';

const hex = h => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16), 255];
const shade = (c, f) => [Math.min(255, c[0] * f), Math.min(255, c[1] * f), Math.min(255, c[2] * f), c[3] ?? 255];
function paint(fn) { return (img, r) => { const px = (x, y, c) => { if (x < 0 || y < 0 || x > 15 || y > 15) return; const i = (y * 16 + x) * 4; img[i] = c[0]; img[i + 1] = c[1]; img[i + 2] = c[2]; img[i + 3] = c[3] ?? 255; }; for (let i = 0; i < img.length; i++) img[i] = 0; fn(px, r); }; }
const GOLD = hex('#e8c040'), GOLD_D = hex('#a07818'), GEM = hex('#7ae8e0'), GEM_D = hex('#2aa0a8'), WAX = hex('#a02020'), WAX_D = hex('#601010');
// the sigil: a gold signet ring with a diamond set in its face
addPainter('item_sigil', paint((px, r) => {
  for (let a = 0; a < 28; a++) { const t = a / 28 * Math.PI * 2, x = Math.round(8 + Math.cos(t) * 5), y = Math.round(9 + Math.sin(t) * 4.5); px(x, y, shade(y > 9 ? GOLD_D : GOLD, 0.9 + r() * 0.2)); }
  for (let x = 5; x <= 10; x++) for (let y = 2; y <= 6; y++) px(x, y, shade((x + y) % 3 ? GOLD : GOLD_D, 0.9 + r() * 0.15));
  for (let x = 6; x <= 9; x++) for (let y = 3; y <= 5; y++) px(x, y, (x + y) % 2 ? GEM : GEM_D);
  px(7, 3, hex('#ffffff'));
}));
const paper = (px, r, x0, y0, x1, y1) => { for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) px(x, y, shade(hex('#e8dcc0'), 0.88 + r() * 0.12)); };
const seal = (px, x, y) => { for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) px(x + dx, y + dy, Math.abs(dx) + Math.abs(dy) === 2 ? WAX_D : WAX); px(x, y, GOLD); };
// a sealed writ: a folded paper with ink lines and a red wax seal
addPainter('item_sealed_writ', paint((px, r) => {
  paper(px, r, 2, 3, 13, 12);
  for (const y of [5, 7, 9]) for (let x = 4; x <= 11; x++) if (r() < 0.8) px(x, y, hex('#4a4038'));
  seal(px, 11, 11);
}));
// a sealed scroll: a rolled parchment tied with a cord and sealed
addPainter('item_sealed_scroll', paint((px, r) => {
  for (let k = 0; k < 10; k++) { const x = 3 + k, y = 12 - k; for (let j = -1; j <= 1; j++) px(x, y + j, shade(hex('#e0d0a8'), j ? 0.85 : 1)); }
  px(2, 13, hex('#b0a080')); px(13, 2, hex('#b0a080'));
  seal(px, 8, 7);
}));
// a book of law: dark leather, gold corners and the sigil's diamond on its face
addPainter('item_law_book', paint((px, r) => {
  for (let x = 3; x <= 12; x++) for (let y = 2; y <= 13; y++) px(x, y, shade(hex('#3a1a28'), 0.85 + r() * 0.2));
  for (let y = 2; y <= 13; y++) px(13, y, hex('#e8dcc0'));
  for (const [x, y] of [[3, 2], [12, 2], [3, 13], [12, 13], [4, 2], [3, 3], [11, 2], [12, 3]]) px(x, y, GOLD);
  for (let x = 6; x <= 9; x++) for (let y = 6; y <= 9; y++) px(x, y, (x === 6 || x === 9 || y === 6 || y === 9) ? GOLD : GEM);
}));
I(34000, 'sigil', { maxStack: 1, display: 'Sigil' });
I(34001, 'sealed_writ', { maxStack: 1, display: 'Sealed Writ' });
I(34002, 'sealed_scroll', { maxStack: 1, display: 'Sealed Scroll' });
I(34003, 'law_book', { maxStack: 1, display: 'Book of Law' });
// a torn map: one ragged quarter of a chart of a forgotten place (src/realm/maps.js; the tear is on the stack, ids 34010-34019)
addPainter('item_torn_map', paint((px, r) => {
  const PAPER = hex('#e8dcc0'), INK = hex('#4a4038'), EDGE = hex('#b8a478');
  for (let x = 2; x <= 13; x++) for (let y = 3; y <= 12; y++) {
    const rag = (x === 2 || x === 13 || y === 3 || y === 12) ? r() < 0.4 : (x + y > 20 ? r() < 0.55 : true);   // torn along one corner
    if (rag) px(x, y, shade(x + y > 19 ? EDGE : PAPER, 0.88 + r() * 0.12));
  }
  for (const [x, y] of [[4, 5], [5, 6], [6, 6], [7, 7], [8, 8], [5, 9], [6, 10], [9, 5], [10, 6]]) px(x, y, INK);
  px(10, 9, WAX); px(9, 8, WAX); px(11, 10, WAX_D);
}));
I(34010, 'torn_map', { maxStack: 1, display: 'Torn Map' });
