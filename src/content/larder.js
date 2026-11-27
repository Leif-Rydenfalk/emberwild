// Larder: rotten food (what spoiled food becomes; compost) and salt (preserves raw meat and fish). Items 2036-2037.
// Freshness itself: src/magic/freshness.js. Imported by content/index.js so the worker registers the same ids.
import { registerItem as I } from '../blocks.js';
import { addPainter } from '../textures.js';

const hex = h => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16), 255];
const shade = (c, f) => [Math.min(255, c[0] * f), Math.min(255, c[1] * f), Math.min(255, c[2] * f), c[3] ?? 255];
function paint(fn) { return (img, r) => { const px = (x, y, c) => { if (x < 0 || y < 0 || x > 15 || y > 15) return; const i = (y * 16 + x) * 4; img[i] = c[0]; img[i + 1] = c[1]; img[i + 2] = c[2]; img[i + 3] = c[3] ?? 255; }; for (let i = 0; i < img.length; i++) img[i] = 0; fn(px, r); }; }
const art = (rows, pal) => paint((px, r) => rows.forEach((row, y) => [...row].forEach((ch, x) => { if (pal[ch]) px(x, y, shade(pal[ch], 0.85 + r() * 0.3)); })));
addPainter('item_salt', art(['', '', '', '', '', '', '.....s.s', '....sSsSs', '...sSSsSSs', '..sSSSSSSSs', '..ssssssssss'], { s: hex('#d8d8d0'), S: hex('#f4f4ee') }));
addPainter('item_rotten_food', art(['', '', '', '', '.....gGg', '....gGbGg', '...gGbbGGg', '...GbbbGGg', '...gGGbGgg', '....gggGg', '.....ggg'], { g: hex('#4a5a2a'), G: hex('#6a7a3a'), b: hex('#3a2a1a') }));
I(2036, 'salt', { display: 'Salt' });
I(2037, 'rotten_food', { display: 'Rotten Food', food: 1, eatFx: [['hunger', 1, 600, 0.8]], compost: 0.65 });
