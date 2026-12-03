// Powered builds and machinery: content only (blocks 34210-34219, items 34220-34229). Imported by content/index.js
// so the worker registers the same ids. The logic is src/works/ (surround.js the one surroundings model, machines.js
// the machines, book.js the Book of Works, index.js the game side, ui.js the screens).
//   millstone      a quern stone in a timber frame: grinds when running water or wind turns it (src/works/machines.js mill)
//   bellows        leather and oak: a forge beside it burns hotter
//   potion_shelf   flasks on boards: a brewing hall's shelf (and a little to any hall)
//   relic_shelf    bones, skulls and old things on boards: an enchanting hall's shelf, a little dark
//   crystal_shelf  skycrystal and lumen shards on boards: the strongest shelf for an enchanting hall, a little bright
//   book_of_works  the recipe book for larger builds (src/works/book.js)
import { registerBlock as R, registerItem as I } from '../blocks.js';
import { addPainter } from '../textures.js';

export const WORKS_IDS = { millstone: 34210, bellows: 34211, potion_shelf: 34212, relic_shelf: 34213, crystal_shelf: 34214, book_of_works: 34220 };
const rgb = h => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const painter = (fn) => (img, r) => {
  const put = (x, y, c, f = 1) => { if (x < 0 || y < 0 || x > 15 || y > 15) return; const i = (y * 16 + x) * 4; img[i] = Math.min(255, c[0] * f); img[i + 1] = Math.min(255, c[1] * f); img[i + 2] = Math.min(255, c[2] * f); img[i + 3] = 255; };
  fn(put, r, img);
};
const WOOD = rgb('#b07d46'), BACK = rgb('#4a3020');
// a shelf frame with two boards; things(put, r, y0) paints what stands on a board whose bottom is y0 + 6
const shelf = (things) => painter((put, r) => {
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) put(x, y, BACK, 0.85 + r() * 0.15);
  for (const y0 of [1, 9]) { things(put, r, y0); for (let x = 0; x < 16; x++) { put(x, y0 - 1, WOOD, 1.1); put(x, y0 + 6, WOOD, 0.95); } }
  for (let x = 0; x < 16; x++) { put(x, 0, WOOD, 1.12); put(x, 7, WOOD, 0.85); put(x, 15, WOOD, 0.85); }
  for (let y = 0; y < 16; y++) { put(0, y, WOOD, 0.95); put(15, y, WOOD, 0.85); }
});
const FLASK = ['#c04a6a', '#4a7ad0', '#5ac06a', '#d0a040', '#9a5ad0', '#e0e0f0'].map(rgb), GLASS = rgb('#cfe6ee');
addPainter('potion_shelf', shelf((put, r, y0) => {
  for (let x = 2; x < 14; x += 4) {
    const c = FLASK[(r() * FLASK.length) | 0], b = y0 + 6;
    for (let dx = 0; dx < 3; dx++) for (let dy = 1; dy <= 3; dy++) put(x + dx, b - dy, c, dx === 0 ? 1.2 : dx === 2 ? 0.8 : 1);
    put(x + 1, b - 4, GLASS); put(x + 1, b - 5, rgb('#8a6a4a'));
  }
}));
const BONE = rgb('#e0d8c0'), BONE_D = rgb('#a09878'), RUST = rgb('#8a5a3a'), GOLD = rgb('#d8b040');
addPainter('relic_shelf', shelf((put, r, y0) => {
  const b = y0 + 6;
  // a skull, a bone, an old cup
  for (let dx = 0; dx < 4; dx++) for (let dy = 1; dy <= 4; dy++) put(2 + dx, b - dy, BONE, dy === 4 ? 1.1 : 1);
  put(3, b - 3, BACK, 0.4); put(4, b - 3, BACK, 0.4); put(3, b - 1, BONE_D); put(5, b - 1, BONE_D);
  for (let dx = 0; dx < 4; dx++) put(7 + dx, b - 1, BONE_D, 1 + 0.05 * dx); put(7, b - 2, BONE); put(10, b - 2, BONE);
  const cup = r() < 0.5 ? GOLD : RUST; for (let dy = 1; dy <= 4; dy++) for (let dx = 0; dx < 3; dx++) if (dy > 1 || dx === 1) put(12 + dx, b - dy, cup, dx === 0 ? 1.2 : 0.9);
}));
const CRY = rgb('#7ad8ff'), CRY_H = rgb('#d8f6ff'), LUM = rgb('#ffe08a');
addPainter('crystal_shelf', shelf((put, r, y0) => {
  const b = y0 + 6;
  for (let x = 2; x < 14; x += 3) {
    const c = r() < 0.3 ? LUM : CRY, h = 3 + ((r() * 3) | 0);
    for (let dy = 1; dy <= h; dy++) { put(x, b - dy, c, 0.85); put(x + 1, b - dy, dy === h ? CRY_H : c, 1.15); }
  }
}));
const STONE = rgb('#8a8a86'), STONE_D = rgb('#5e5e5a'), OAK = rgb('#7a5430');
addPainter('millstone_top', painter((put, r) => {
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    const d = Math.hypot(x - 7.5, y - 7.5);
    if (d > 7.6) { put(x, y, OAK, 0.9 + r() * 0.1); continue; }
    const groove = Math.abs(((Math.atan2(y - 7.5, x - 7.5) / Math.PI * 4 + 8) % 1) - 0.5) < 0.08 && d > 2.5;
    put(x, y, d < 1.6 ? rgb('#3a3028') : groove ? STONE_D : STONE, 0.88 + r() * 0.18);
  }
}));
addPainter('millstone_side', painter((put, r) => {
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    const band = y < 3 || y > 12, post = x < 2 || x > 13;
    put(x, y, post ? OAK : band ? STONE_D : STONE, (post ? 0.9 : 0.85) + r() * 0.18);
  }
  for (let x = 2; x < 14; x++) { put(x, 7, STONE_D, 0.8); put(x, 8, STONE, 1.1); }
}));
const LEATHER = rgb('#6a3e24'), LEATHER_H = rgb('#8a5634'), IRON = rgb('#6a6a70');
addPainter('bellows_side', painter((put, r) => {
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) put(x, y, BACK, 0.6);
  for (let y = 2; y < 14; y++) { const w = 6 - Math.abs(y - 8) * 0.4; for (let x = Math.round(8 - w); x < Math.round(8 + w); x++) put(x, y, (y & 1) ? LEATHER : LEATHER_H, 0.9 + r() * 0.15); }
  for (let x = 1; x < 15; x++) { put(x, 1, OAK, 1.05); put(x, 14, OAK, 0.9); }
  for (let y = 6; y < 10; y++) put(15, y, IRON); put(14, 7, IRON, 1.2);
}));
addPainter('bellows_top', painter((put, r) => { for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) put(x, y, (x === 0 || x === 15 || y === 0 || y === 15) ? OAK : OAK, 0.85 + r() * 0.2 - ((x % 5 === 0) ? 0.15 : 0)); }));
// the Book of Works: a brown book with a gold anvil and flame on its cover
addPainter('item_book_of_works', painter((put, r, img) => {
  img.fill(0);   // an item icon: clear round the book (the tile starts white; it showed as a white square in the slot)
  const C = rgb('#6a4022'), C_D = rgb('#4a2a14'), P = rgb('#e8dcc0'), G = rgb('#e0b040'), F = rgb('#ff8a30');
  const art = ['', '', '...ddddddddd', '..dCCCCCCCCCp', '..dCCCCFCCCCp', '..dCCCFFCCCCp', '..dCCCCFCCCCp', '..dCCGGGGGCCp', '..dCCCGGGCCCp', '..dCCCCGCCCCp', '..dCCGGGGGCCp', '..dCCCCCCCCCp', '..dCCCCCCCCCp', '...ddddddddd'];
  const M = { d: C_D, C, p: P, G, F };
  art.forEach((row, y) => [...row].forEach((ch, x) => { if (M[ch]) put(x, y + 1, M[ch]); }));
}));

R(WORKS_IDS.millstone, 'millstone', { tex: { top: 'millstone_top', side: 'millstone_side', bottom: 'millstone_side' }, hardness: 2.5, tool: 'pick', ui: 'millstone', display: 'Millstone' });
R(WORKS_IDS.bellows, 'bellows', { tex: { top: 'bellows_top', side: 'bellows_side' }, hardness: 1.5, tool: 'axe', sound: 'wood', display: 'Bellows' });
for (const k of ['potion_shelf', 'relic_shelf', 'crystal_shelf']) R(WORKS_IDS[k], k, { tex: { top: 'oak_planks', side: k }, hardness: 1.5, tool: 'axe', sound: 'wood', display: k.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase()) });
I(WORKS_IDS.book_of_works, 'book_of_works', { icon: 'item_book_of_works', maxStack: 1, display: 'Book of Works', lore: 'Larger works, drawn by smiths and builders long dead: what makes a fire, a hall or a wheel stronger.' });
