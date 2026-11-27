// Pets and followers: content only (item 28700 the war horn; the 28700-29199 range is this package's, above the
// facing variants). Imported by content/index.js so the worker registers the same ids. Behaviour: src/army/followers.js.
import { registerItem as I } from '../blocks.js';
import { addPainter } from '../textures.js';

const hex = h => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16), 255];
const shade = (c, f) => [Math.min(255, c[0] * f), Math.min(255, c[1] * f), Math.min(255, c[2] * f), c[3] ?? 255];
function paint(fn) { return (img, r) => { const px = (x, y, c) => { if (x < 0 || y < 0 || x > 15 || y > 15) return; const i = (y * 16 + x) * 4; img[i] = c[0]; img[i + 1] = c[1]; img[i + 2] = c[2]; img[i + 3] = c[3] ?? 255; }; for (let i = 0; i < img.length; i++) img[i] = 0; fn(px, r); }; }
// a curved horn with an iron band and a leather cord
addPainter('item_war_horn', paint((px, r) => {
  const H = hex('#d8c8a0'), D = hex('#8a7450'), I_ = hex('#8a8a94'), L = hex('#6a4220');
  for (let k = 0; k < 11; k++) { const x = 3 + k, y = 11 - Math.round(Math.sin(k / 10 * 2.4) * 5), w = 1 + Math.floor(k / 4); for (let j = 0; j < w; j++) px(x, y + j, shade(k > 8 ? D : H, 0.85 + r() * 0.2)); }
  for (let j = 0; j < 3; j++) px(8, 6 + j, I_);
  for (let k = 0; k < 6; k++) px(4 + k, 13 + (k % 2), L);
  px(13, 9, hex('#3a2a1a')); px(14, 10, hex('#3a2a1a'));
}));
I(28700, 'war_horn', { maxStack: 1, display: 'War Horn' });
