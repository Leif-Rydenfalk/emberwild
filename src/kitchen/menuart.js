// Art for the new pantry and menu (src/kitchen/pantry.js, menu.js): every painter is (px, r) on a 16x16 tile,
// node-safe and deterministic, in the kitchen's look (light from the top left, a lit rim, a dark underside, a glint).
//   ITEM_ART[kind](cols)   ingredients, preserves, breads, drinks, tools
//   DISH_ART2[kind](cols)  plated dishes and drinks of the menu (bowls use the shared bowl painter)
//   cropArt2(stage, crop)  the four growth stages of the new crops
//   BLOCK_ART              the drying rack and the crock
import { ball, cropArt } from './dishart.js';

const hex = h => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16), 255];
const sh = (c, f) => [Math.min(255, c[0] * f), Math.min(255, c[1] * f), Math.min(255, c[2] * f), 255];
const C = cols => cols.map(hex);
const WOOD = hex('#a87a44'), WOOD_DK = hex('#6a4a2a'), GLASS = hex('#c8e0e8'), GLASS_DK = hex('#7a98a8'), PLATE = hex('#ece6da'), PLATE_DK = hex('#b8b0a2'), STEM = hex('#5a8a30');
const line = (px, x0, y0, x1, y1, c) => { const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1); for (let k = 0; k <= n; k++) px(Math.round(x0 + (x1 - x0) * k / n), Math.round(y0 + (y1 - y0) * k / n), c); };
function plate(px) { for (let y = 10; y < 15; y++) for (let x = 1; x < 15; x++) { const d = ((x - 7.5) / 7) ** 2 + ((y - 12) / 2.6) ** 2; if (d < 1) px(x, y, d > 0.7 ? PLATE_DK : sh(PLATE, 1 - (y - 10) * 0.03)); } }
function leaf(px, x, y, c, dx = 1) { px(x, y, c); px(x + dx, y - 1, sh(c, 1.15)); px(x + dx * 2, y - 1, sh(c, 0.9)); }

export const ITEM_ART = {
  cutting: ([a, b]) => (px) => { const w = hex('#4e3420'); line(px, 3, 14, 11, 4, a); line(px, 4, 14, 12, 4, w); for (const [x, y] of [[5, 11], [8, 8]]) { px(x - 1, y, a); px(x - 1, y - 1, sh(b, 1.2)); } for (const [x, y] of [[10, 3], [11, 2], [12, 2], [9, 3], [11, 3], [13, 3], [12, 4], [10, 2], [11, 1]]) px(x, y, sh(b, y < 3 ? 1.2 : 0.9)); },
  sapling: ([a, b]) => (px, r) => { line(px, 8, 15, 8, 6, WOOD_DK); line(px, 8, 10, 4, 6, WOOD); line(px, 8, 8, 12, 5, WOOD); for (const [x, y] of [[4, 5], [12, 4], [8, 4]]) ball(px, r, a, x, y, 2.4, 2.2, false); px(4, 6, b); px(12, 5, b); px(9, 3, b); for (let x = 5; x < 12; x++) px(x, 15, hex('#4a3020')); },
  strawberry: ([a, b]) => (px, r) => { for (let y = 5; y < 15; y++) for (let x = 3; x < 13; x++) { const w = 5 - Math.max(0, y - 8) * 0.75; if (Math.abs(x - 7.5) < w) px(x, y, sh(a, 1.15 - (x - 3) * 0.04 - (y - 5) * 0.025)); } for (const [x, y] of [[5, 8], [9, 7], [7, 10], [11, 8], [8, 12], [6, 6]]) px(x, y, b); for (let x = 5; x < 11; x++) px(x, 4, STEM); px(4, 5, STEM); px(11, 5, STEM); px(7, 2, STEM); px(7, 3, STEM); },
  raspberry: ([a]) => (px, r) => { for (const [x, y] of [[6, 7], [9, 7], [5, 10], [8, 9], [11, 10], [6, 12], [10, 12], [8, 13]]) ball(px, r, a, x, y, 1.8, 1.8, true); for (const [x, y] of [[5, 5], [7, 4], [8, 3], [9, 4], [11, 5], [8, 5]]) px(x, y, STEM); },
  fig: ([a, b]) => (px, r) => { ball(px, r, a, 6, 10.5, 4.4, 4.2); ball(px, r, a, 6, 6.5, 1.8, 2.2, false); px(6, 3, STEM); px(6, 2, STEM); for (let y = 8; y < 15; y++) for (let x = 9; x < 15; x++) { const d = Math.hypot(x - 11.5, (y - 11.5) * 0.9); if (d < 3) px(x, y, d > 2.2 ? a : d > 1.4 ? hex('#f0e0c8') : sh(b, 0.85 + r() * 0.3)); } },
  seeds: ([a]) => (px, r) => { for (let k = 0; k < 9; k++) { const x = 4 + (r() * 8 | 0), y = 5 + (r() * 7 | 0); px(x, y, sh(a, 1.1)); px(x + 1, y, sh(a, 0.75)); px(x, y + 1, sh(a, 0.6)); } },
  bulb: ([a, b]) => (px, r) => { ball(px, r, a, 8, 10, 4.5, 4); for (let y = 2; y < 7; y++) px(8 + (y % 2), y, b); },
  sheaf: ([a, b]) => (px, r) => { for (let k = 0; k < 7; k++) { const x0 = 4 + k; line(px, x0, 14, 6 + k * 0.6, 5, sh(b, 0.9 + r() * 0.2)); for (let t = 0; t < 4; t++) px(5 + k * 0.6 + (t % 2), 2 + t * 1.2, sh(a, 0.9 + r() * 0.25)); } for (let x = 4; x < 12; x++) px(x, 10, hex('#8a6a30')); },
  cob: ([a, b]) => (px, r) => { for (let y = 2; y < 14; y++) for (let x = 5; x < 11; x++) { const d = Math.abs(x - 7.5) / 3 + (y < 4 || y > 12 ? 0.4 : 0); if (d < 1) px(x, y, sh(a, ((x + y) % 2 ? 1.05 : 0.85) - (x > 8 ? 0.12 : 0))); } for (let y = 6; y < 16; y++) { px(4 - (y > 12 ? 1 : 0), y, b); px(11 + (y > 12 ? 1 : 0), y, sh(b, 0.8)); } },
  garlic: ([a, b]) => (px, r) => { ball(px, r, a, 8, 10, 5, 4.5); for (const x of [6, 8, 10]) for (let y = 7; y < 14; y++) px(x, y, sh(b, 0.95)); for (let y = 3; y < 6; y++) px(8, y, b); },
  leek: ([a, b]) => (px, r) => { for (let k = 0; k < 13; k++) { const x = 3 + k * 0.7, y = 14 - k; for (let t = -1; t <= 1; t++) px(x + t, y, sh(k < 6 ? a : b, 0.9 + (t < 0 ? 0.2 : 0))); } for (let x = 2; x < 5; x++) px(x, 15, hex('#e8e0c8')); },
  root: ([a, b, c]) => (px, r) => { ball(px, r, a, 8, 9, 5, 4.5); for (let x = 3; x < 13; x++) for (let y = 4; y < 8; y++) if (Math.hypot(x - 8, (y - 8) * 1.3) < 5) px(x, y, sh(b, 0.9 + r() * 0.2)); px(8, 14, a); px(8, 15, sh(a, 0.8)); if (c) for (let y = 1; y < 5; y++) { px(7, y, c); px(9, y - 1, c); } },
  pepper: ([a, b]) => (px, r) => { for (let y = 4; y < 15; y++) for (let x = 3; x < 13; x++) { const d = ((x - 8) / (4.6 - (y - 4) * 0.25)) ** 2 + ((y - 8.5) / 6) ** 2; if (d < 1) px(x, y, sh(a, 1.1 - d * 0.35 - (x > 9 ? 0.15 : 0))); } px(6, 6, sh(a, 1.6)); for (let y = 1; y < 4; y++) px(8, y, b); px(7, 3, b); px(9, 3, b); },
  pod: ([a, b]) => (px, r) => { for (let k = 0; k < 11; k++) { const x = 3 + k, y = 12 - Math.sin(k / 10 * 3) * 4; for (let t = -1; t <= 1; t++) px(x, y + t, sh(a, 0.95 + (t < 0 ? 0.2 : 0))); if (k % 3 === 1) px(x, y, sh(b, 1.3)); } },
  cucumber: ([a, b]) => (px, r) => { for (let k = 0; k < 12; k++) { const x = 2 + k, y = 12 - k * 0.6; for (let t = -2; t <= 2; t++) px(x, y + t, sh(a, 0.85 + (t < 0 ? 0.25 : 0) + ((k + t) % 3 === 0 ? 0.15 : 0))); } px(14, 4, b); },
  sprig: ([a, b]) => (px, r) => { line(px, 5, 15, 10, 2, STEM); for (let k = 0; k < 6; k++) { const y = 13 - k * 2, x = 5 + k; leaf(px, x - 2, y, sh(a, 0.9 + r() * 0.2), -1); leaf(px, x + 1, y - 1, sh(a, 0.9 + r() * 0.2)); } px(10, 2, b); px(11, 1, b); px(9, 1, b); },
  threads: ([a, b]) => (px, r) => { for (let k = 0; k < 7; k++) line(px, 4 + k, 13, 6 + k + (k % 3), 4 + (k % 2), sh(k % 2 ? a : b, 0.9 + r() * 0.2)); },
  shroom: ([a, b]) => (px, r) => { for (let y = 9; y < 15; y++) for (let x = 7; x < 10; x++) px(x, y, sh(b, x === 7 ? 1.05 : 0.85)); for (let y = 3; y < 10; y++) for (let x = 2; x < 15; x++) { const d = ((x - 8.5) / 6) ** 2 + ((y - 9) / 5.5) ** 2; if (d < 1 && y < 10) px(x, y, sh(a, 1.12 - d * 0.3 - (y > 8 ? 0.2 : 0))); } px(6, 5, sh(a, 1.5)); },
  morel: ([a, b]) => (px, r) => { for (let y = 11; y < 15; y++) for (let x = 6; x < 10; x++) px(x, y, hex('#e8dcc0')); for (let y = 2; y < 12; y++) for (let x = 4; x < 12; x++) { const d = ((x - 8) / 4) ** 2 + ((y - 7) / 5) ** 2; if (d < 1) px(x, y, (x * 3 + y * 5) % 4 === 0 ? b : sh(a, 1.05 - d * 0.3)); } },
  berries: ([a, b]) => (px, r) => { line(px, 8, 2, 8, 6, STEM); for (const [x, y] of [[6, 8], [10, 8], [8, 11], [5, 12], [11, 12], [8, 7]]) ball(px, r, sh(a, 0.95 + r() * 0.1), x, y, 2.1, 2.1); px(5, 7, b); },
  grapes: ([a, b]) => (px, r) => { line(px, 8, 1, 9, 4, STEM); leaf(px, 9, 3, hex('#5a9a3a')); for (let row = 0; row < 5; row++) for (let k = 0; k <= 4 - row; k++) ball(px, r, sh(a, 0.92 + r() * 0.12), 4 + k * 2 + row, 5 + row * 2, 1.4, 1.4, k === 0); },
  pear: ([a, b]) => (px, r) => { ball(px, r, a, 8, 11, 5, 4); ball(px, r, a, 8, 6.5, 3, 3); px(8, 2, WOOD_DK); px(8, 3, WOOD_DK); leaf(px, 9, 3, STEM); for (let k = 0; k < 4; k++) px(5 + k * 2, 12 + (k % 2), sh(b, 0.9)); },
  fruit: ([a, b]) => (px, r) => { ball(px, r, a, 8, 9.5, 5.4, 5); px(8, 4, WOOD_DK); leaf(px, 9, 4, STEM); px(6, 7, sh(b, 1.2)); },
  cherries: ([a, b]) => (px, r) => { line(px, 9, 2, 5, 9, STEM); line(px, 9, 2, 11, 10, STEM); leaf(px, 9, 2, STEM); ball(px, r, a, 5, 11, 2.6, 2.6); ball(px, r, a, 11, 12, 2.6, 2.6); px(4, 10, b); px(10, 11, b); },
  mandrake: ([a, b]) => (px, r) => { for (let y = 5; y < 14; y++) for (let x = 5; x < 11; x++) { const d = ((x - 8) / 3) ** 2 + ((y - 9) / 4.5) ** 2; if (d < 1) px(x, y, sh(a, 1.05 - d * 0.3)); } line(px, 6, 12, 4, 15, a); line(px, 10, 12, 12, 15, a); line(px, 5, 9, 3, 11, a); line(px, 11, 9, 13, 11, a); px(7, 8, hex('#1a0e08')); px(9, 8, hex('#1a0e08')); px(8, 10, hex('#2a1610')); for (let y = 1; y < 5; y++) { px(7, y, b); px(9, y + 1, b); px(8, y, sh(b, 1.2)); } },
  butter: ([a]) => (px, r) => { for (let y = 7; y < 13; y++) for (let x = 3; x < 13; x++) px(x, y, sh(a, (y === 7 ? 1.15 : 0.95) - (x > 10 ? 0.1 : 0) + (r() - 0.5) * 0.05)); for (let x = 2; x < 14; x++) px(x, 13, hex('#d8d0c0')); },
  sausage: ([a]) => (px, r) => { for (let k = 0; k < 12; k++) { const x = 2 + k, y = 11 - Math.sin(k / 11 * 3.1) * 4; for (let t = -2; t <= 1; t++) px(x, y + t, sh(a, 0.85 + (t < -1 ? 0.35 : t < 0 ? 0.15 : 0) + (r() - 0.5) * 0.06)); } px(1, 11, sh(a, 0.6)); px(14, 11, sh(a, 0.6)); },
  flat: ([a]) => (px, r) => { ball(px, r, a, 8, 10, 6.8, 3.4, false); for (let k = 0; k < 7; k++) px(3 + (r() * 10 | 0), 8 + (r() * 4 | 0), hex('#a86a2a')); },
  loaf: ([a, b]) => (px, r) => { for (let y = 5; y < 14; y++) for (let x = 1; x < 15; x++) { const d = ((x - 7.5) / 7) ** 2 + ((y - 10) / 4.5) ** 2; if (d < 1 && y < 14) px(x, y, sh(a, 1.1 - d * 0.3 - (y > 11 ? 0.2 : 0))); } for (const x of [4, 7, 10]) { px(x, 7, sh(b || a, 1.25)); px(x + 1, 8, sh(b || a, 1.25)); } },
  cakes: ([a]) => (px, r) => { for (const [cx, cy] of [[5, 11], [11, 11], [8, 7]]) { ball(px, r, a, cx, cy, 3.4, 2.4); px(cx - 1, cy - 1, hex('#f0e0b0')); } },
  pile: ([a, b]) => (px, r) => { for (let k = 0; k < 14; k++) ball(px, r, sh(k % 3 ? a : b, 0.9 + r() * 0.2), 4 + (r() * 8), 8 + (r() * 5), 1.5, 1.2, k % 4 === 0); },
  jerky: ([a]) => (px, r) => { for (let k = 0; k < 3; k++) for (let x = 2 + k; x < 13 + k; x++) for (let t = 0; t < 2; t++) px(x, 5 + k * 3 + t + Math.round(Math.sin(x * 0.6 + k)), sh(a, 0.85 + t * 0.2 + (r() - 0.5) * 0.12)); },
  fillet: ([a]) => (px, r) => { for (let y = 5; y < 12; y++) for (let x = 2; x < 14; x++) { const d = ((x - 8) / 6) ** 2 + ((y - 8.5) / (3.5 - Math.abs(x - 8) * 0.15)) ** 2; if (d < 1) px(x, y, (x + y * 2) % 5 === 0 ? sh(a, 1.3) : sh(a, 1.05 - d * 0.3)); } for (let y = 6; y < 11; y++) px(1, y, sh(a, 0.7)); },
  rings: ([a, b]) => (px, r) => { for (const [cx, cy] of [[5, 7], [11, 8], [7, 12]]) for (let y = -3; y <= 3; y++) for (let x = -3; x <= 3; x++) { const d = Math.hypot(x, y); if (d < 3.2 && d > 1.2) px(cx + x, cy + y, d > 2.6 ? b : sh(a, 1 - (y > 0 ? 0.15 : 0))); } },
  bundle: ([a, b]) => (px, r) => { for (let k = 0; k < 8; k++) line(px, 8, 13, 3 + k * 1.4, 2 + (k % 2), sh(k % 2 ? a : b, 0.9 + r() * 0.2)); for (let x = 6; x < 11; x++) px(x, 10, hex('#c8a870')); },
  jar: ([a, b]) => (px, r) => { for (let y = 4; y < 15; y++) for (let x = 3; x < 13; x++) { const edge = x === 3 || x === 12 || y === 14; px(x, y, edge ? GLASS_DK : y < 6 ? sh(b, 1.1) : (x * 7 + y * 3) % 5 < 2 ? sh(a, 1.15) : sh(a, 0.85 + (x < 6 ? 0.2 : 0))); } for (let x = 4; x < 12; x++) { px(x, 2, WOOD); px(x, 3, WOOD_DK); } px(4, 7, GLASS); px(4, 8, GLASS); },
  wedge: ([a, b]) => (px, r) => { for (let y = 5; y < 14; y++) for (let x = 2; x < 2 + (y - 4) * 1.35 && x < 15; x++) px(x, y, y > 12 ? b : sh(a, (y < 7 ? 1.12 : 0.95) + (r() - 0.5) * 0.06)); for (let x = 2; x < 14; x++) px(x, 13, b); for (const [x, y] of [[5, 9], [8, 11], [9, 8]]) px(x, y, sh(a, 0.7)); },
  bottle: ([a]) => (px, r) => { for (let y = 6; y < 15; y++) for (let x = 4; x < 12; x++) { const d = ((x - 7.5) / 4) ** 2 + ((y - 10.5) / 4.6) ** 2; if (d < 1) px(x, y, d > 0.75 ? GLASS_DK : y < 8 ? GLASS : sh(a, 1 - d * 0.3 + (x < 6 ? 0.25 : 0))); } for (let y = 2; y < 6; y++) { px(7, y, GLASS); px(8, y, GLASS_DK); } px(7, 1, WOOD); px(8, 1, WOOD_DK); px(5, 9, sh(GLASS, 1.2)); },
  salt: ([a, b]) => (px, r) => { for (let y = 7; y < 14; y++) for (let x = 3; x < 13; x++) if (Math.hypot((x - 8) / 5, (y - 13) / 6) < 1) px(x, y, sh(r() < 0.25 ? b : a, 0.85 + r() * 0.3)); },
  truffle: ([a, b]) => (px, r) => { ball(px, r, a, 8, 9.5, 5.5, 4.8); for (let k = 0; k < 18; k++) px(3 + (r() * 10 | 0), 5 + (r() * 9 | 0), r() < 0.5 ? b : sh(a, 0.6)); },
  notes: ([a, b]) => (px, r) => { for (let y = 2; y < 15; y++) for (let x = 3; x < 13; x++) px(x, y, sh(a, 0.92 + (x === 3 ? -0.15 : 0) + (r() - 0.5) * 0.05)); for (let y = 4; y < 14; y += 2) for (let x = 5; x < 11 - (y % 4 ? 2 : 0); x++) px(x, y, b); px(10, 11, hex('#c03a30')); },
  rack: () => (px) => { for (let y = 2; y < 15; y++) { px(2, y, WOOD_DK); px(13, y, WOOD_DK); } for (let x = 2; x < 14; x++) { px(x, 3, WOOD); px(x, 8, WOOD); } for (const x of [4, 7, 10]) for (let y = 4; y < 8; y++) px(x, y, hex('#c06050')); for (const x of [5, 9]) for (let y = 9; y < 12; y++) px(x, y, hex('#7a9a48')); },
};

// ---- plated menu dishes and drinks
export const DISH_ART2 = {
  flask: ([a]) => ITEM_ART.bottle([a]),
  plate: (cols) => (px, r) => { plate(px); const spots = [[5, 10, 3.2, 2.4], [10, 10, 3, 2.4], [8, 7, 2.8, 2.2], [11, 7, 1.8, 1.6]]; cols.forEach((c, i) => { const [x, y, rx, ry] = spots[i % spots.length]; ball(px, r, c, x, y, rx, ry, i < 2); }); for (let k = 0; k < 4; k++) px(4 + (r() * 8 | 0), 8 + (r() * 3 | 0), sh(cols[0], 0.6)); },
  skewer: ([a, b, c]) => (px, r) => { line(px, 1, 14, 14, 1, WOOD); for (let k = 0; k < 4; k++) ball(px, r, [a, b, a, c][k], 4 + k * 2.6, 11 - k * 2.6, 1.9, 1.9, k % 2 === 0); },
  toast: ([a, b, c]) => (px, r) => { plate(px); for (let y = 5; y < 12; y++) for (let x = 3; x < 13; x++) px(x, y, (x === 3 || x === 12 || y === 5) ? sh(a, 0.7) : sh(a, 1 + (r() - 0.5) * 0.1)); for (let k = 0; k < 6; k++) ball(px, r, k % 2 ? b : c, 5 + (k % 3) * 2.5, 7 + (k >> 1) * 1.6, 1.3, 1, false); },
  pie: ([a, b]) => (px, r) => { for (let y = 5; y < 14; y++) for (let x = 1; x < 15; x++) { const d = ((x - 7.5) / 7) ** 2 + ((y - 9.5) / 4.4) ** 2; if (d < 1) px(x, y, d > 0.65 ? sh(a, 0.85) : (x * 3 + y) % 5 < 2 ? sh(a, 1.2) : sh(b, 0.9 + (r() - 0.5) * 0.2)); } },
  loaf: ([a, b]) => ITEM_ART.loaf([a, b]),
  roll: ([a, b]) => (px, r) => { plate(px); for (const cx of [5, 10]) { for (let y = 6; y < 12; y++) for (let x = cx - 3; x <= cx + 3; x++) if (Math.hypot((x - cx) / 3.2, (y - 9) / 3) < 1) px(x, y, sh(a, 1.05 - (y - 6) * 0.05)); px(cx, 9, sh(b, 1)); px(cx - 1, 8, sh(a, 1.35)); } },
};

// ---- crops: grain / bulb / bush reuse the kitchen's crop art; the new kinds are drawn here
// a woody vine on a trellis: two posts and two wires, a twisted trunk, lobed leaves, bunches hanging from the wires
function vineArt(px, r, s, leafC, fruitC) {
  for (let y = 3; y < 16; y++) for (const x of [1, 14]) px(x, y, y === 3 ? WOOD : WOOD_DK);
  for (let x = 2; x < 14; x++) { px(x, 5, hex('#8a8478')); px(x, 10, hex('#8a8478')); }
  const top = [11, 8, 5, 4][s];
  for (let y = 15; y >= top; y--) { const x = 7 + [0, 0, 1, 1, 0, -1][(15 - y) % 6]; px(x, y, hex('#7a5230')); px(x + 1, y, hex('#4e3420')); }
  const vineLeaf = (x, y) => { const c = sh(leafC, 0.8 + r() * 0.35); for (const [a, b, f] of [[0, 0, 1], [1, 0, 0.85], [-1, 0, 1.1], [0, -1, 1.2], [0, 1, 0.7], [1, -1, 1], [-1, 1, 0.8]]) px(x + a, y + b, sh(c, f)); };
  for (let x = 3; x < 13; x++) { if (s >= 2) px(x, 5, hex('#6a4a2a')); if (s >= 3) px(x, 10, hex('#6a4a2a')); }
  for (const [x, y] of [[[6, 11], [9, 12]], [[6, 9], [10, 8], [9, 12], [4, 10]], [[4, 4], [8, 4], [12, 5], [5, 9], [11, 10]], [[3, 4], [7, 3], [11, 4], [13, 8], [3, 9], [8, 8]]][s]) vineLeaf(x, y);
  if (s < 2) return;
  const grape = s === 3 ? fruitC : hex('#c8dc68');
  for (const [x, y, rows] of s === 3 ? [[4, 6, [3, 3, 2, 2, 1]], [11, 6, [3, 3, 2, 2, 1]], [10, 11, [3, 2, 1]], [4, 11, [3, 2, 1]]] : [[4, 6, [3, 2, 1]], [11, 6, [3, 2, 1]]]) {
    px(x, y - 1, hex('#6a4a2a'));
    rows.forEach((w, q) => { for (let k = 0; k < w; k++) { const gx = x - (w >> 1) + k; px(gx, y + q, sh(grape, (k + q) % 2 ? 0.75 : 1.05)); } });
    px(x - 1, y, sh(grape, s === 3 ? 1.7 : 1.15));
  }
}

export function cropArt2(s, c) {
  const leafC = hex(c.leaf), fruitC = hex(c.fruit), k = c.art;
  if (ORCHARD_ART[k]) return (px, r) => ORCHARD_ART[k](px, r, s, leafC, fruitC);
  if (k === 'grain' || k === 'bulb' || k === 'bush') return cropArt(s, leafC, fruitC, k);
  return (px, r) => {
    const h = 4 + s * 3;
    if (k === 'stalk') {   // corn, leeks, beans: tall straight stalks
      for (const x0 of [4, 8, 12]) { for (let y = 15; y > 15 - h - 1; y--) px(x0, y, sh(leafC, 0.85 + r() * 0.3)); for (let t = 0; t < s + 1; t++) leaf(px, x0 + (t % 2 ? 1 : -3), 13 - t * 3, sh(leafC, 0.9 + r() * 0.2), t % 2 ? 1 : 1); }
      if (s === 3) for (const x0 of [4, 12]) ball(px, r, fruitC, x0 + 1, 15 - h + 3, 1.3, 2.4);
    } else if (k === 'herb') {   // low leafy tufts with flowers when ripe
      for (let q = 0; q < 4 + s * 2; q++) { const x = 2 + (r() * 12 | 0), top = 15 - (2 + s * 2) - (r() * 2 | 0); line(px, x, 15, x + (r() < 0.5 ? -1 : 1), top, sh(leafC, 0.85 + r() * 0.3)); if (s === 3 && q % 2 === 0) px(x, top - 1, fruitC); }
    } else if (k === 'shroom') {   // a cluster of caps
      const n = 1 + s; for (let q = 0; q < n; q++) { const x = 3 + q * 3.2 + (q % 2), R = 1.2 + s * 0.6 - q * 0.2, y = 14 - R; for (let yy = Math.round(y); yy < 16; yy++) px(Math.round(x), yy, hex('#e8dcc0')); ball(px, r, fruitC, x, y, R + 0.8, R * 0.7 + 0.4); }
    } else if (k === 'vine') {
      vineArt(px, r, s, leafC, fruitC);
    } else if (k === 'shrub') {   // a round berry bush
      ball(px, r, sh(leafC, 0.9), 8, 15 - (2 + s * 1.6), 3 + s * 1.4, 2 + s * 1.3, false);
      for (let q = 0; q < 10 + s * 6; q++) px(8 + (r() - 0.5) * (6 + s * 3), 15 - (2 + s * 1.6) + (r() - 0.5) * (4 + s * 2.5), sh(leafC, 0.7 + r() * 0.5));
      if (s >= 2) for (let q = 0; q < (s === 3 ? 7 : 3); q++) ball(px, r, s === 3 ? fruitC : sh(leafC, 1.3), 8 + (r() - 0.5) * (5 + s * 2), 15 - (2 + s * 1.6) + (r() - 0.5) * (3 + s * 2), 1, 1, false);
    } else {   // dwarf fruit tree: a trunk and a round crown, fruit when ripe, blossom before
      for (let y = 15; y > 15 - (3 + s * 2); y--) { px(7, y, WOOD_DK); px(8, y, WOOD); }
      if (s >= 1) { const cy = 15 - (4 + s * 2.4); ball(px, r, sh(leafC, 0.95), 8, cy, 2 + s * 1.7, 1.6 + s * 1.4, false); for (let q = 0; q < 12 + s * 6; q++) px(8 + (r() - 0.5) * (4 + s * 3.4), cy + (r() - 0.5) * (3 + s * 2.8), sh(leafC, 0.7 + r() * 0.5)); if (s === 2) for (let q = 0; q < 6; q++) px(8 + (r() - 0.5) * 9, cy + (r() - 0.5) * 6, hex('#f8e8f0')); if (s === 3) for (let q = 0; q < 6; q++) ball(px, r, fruitC, 8 + (r() - 0.5) * 9, cy + (r() - 0.3) * 6, 1.1, 1.1, true); }
      else leaf(px, 8, 11, leafC);
    }
  };
}

// ---- the orchard (2026-12-03): every plant its own silhouette; stage 0 a sprout, 1 grown, 2 in flower, 3 in fruit
const BARK = hex('#6a4a30'), BLOOM = hex('#f8e8f0');
const clump = (px, r, c, x, y, rx, ry, n) => { ball(px, r, sh(c, 0.9), x, y, rx, ry, false); for (let q = 0; q < n; q++) px(x + (r() - 0.5) * rx * 2.2, y + (r() - 0.5) * ry * 2.2, sh(c, 0.7 + r() * 0.55)); };
const dots = (px, c, list) => { for (const [x, y] of list) px(x, y, c); };
const pair = (px, c, list) => { for (const [x, y] of list) { px(x, y, sh(c, 1.35)); px(x + 1, y, c); px(x, y + 1, c); px(x + 1, y + 1, sh(c, 0.7)); } };
const bloomOr = (px, s, f, list, flower = BLOOM) => { if (s === 2) dots(px, flower, list); else if (s === 3) f(); };
export const ORCHARD_ART = {
  appletree(px, r, s, L, F) {   // short gnarled leaning trunk, a broad round head
    if (s === 0) { line(px, 8, 15, 8, 12, BARK); leaf(px, 8, 12, L); leaf(px, 7, 13, L, -1); return; }
    line(px, 7, 15, 6, 12, BARK); line(px, 8, 15, 8, 11, sh(BARK, 1.2)); line(px, 8, 11, 11, 8, BARK); line(px, 7, 11, 4, 9, BARK);
    clump(px, r, L, 8, 7, 3 + s * 1.3, 2.5 + s * 0.9, 20 + s * 10);
    bloomOr(px, s, () => pair(px, F, [[3, 7], [9, 4], [11, 8], [6, 9]]), [[4, 6], [10, 5], [8, 8], [12, 7], [6, 4]]);
  },
  peartree(px, r, s, L, F) {   // tall and narrow, a pointed crown, long pears hanging
    const top = [11, 6, 2, 1][s]; line(px, 8, 15, 8, top + 2, BARK);
    for (let y = top; y < 13; y++) { const w = Math.min(4, 0.5 + (y - top) * (s ? 0.55 : 0.4)); for (let x = Math.round(8 - w); x <= Math.round(8 + w); x++) if (r() > 0.12) px(x, y, sh(L, 0.75 + r() * 0.35 + (x < 8 ? 0.15 : 0))); }
    bloomOr(px, s, () => { for (const [x, y] of [[5, 8], [10, 6], [9, 10]]) { px(x, y, sh(F, 0.85)); px(x, y + 1, F); px(x - 1, y + 2, sh(F, 1.15)); px(x, y + 2, F); px(x + 1, y + 2, sh(F, 0.75)); } }, [[7, 4], [9, 7], [6, 9], [10, 11]]);
  },
  plumtree(px, r, s, L, F) {   // a forked trunk and two spreading heads
    if (s === 0) { line(px, 8, 15, 7, 12, BARK); line(px, 8, 13, 10, 11, BARK); leaf(px, 7, 12, L, -1); leaf(px, 10, 11, L); return; }
    line(px, 8, 15, 8, 12, BARK); line(px, 8, 12, 4, 6, BARK); line(px, 8, 12, 12, 5, sh(BARK, 1.2));
    clump(px, r, L, 4, 6, 1.8 + s * 0.7, 1.5 + s * 0.5, 8 + s * 4); clump(px, r, sh(L, 0.85), 11.5, 4.5, 1.8 + s * 0.8, 1.5 + s * 0.5, 8 + s * 4);
    bloomOr(px, s, () => pair(px, F, [[2, 8], [5, 7], [10, 6], [13, 5]]), [[3, 5], [5, 7], [11, 3], [13, 6]]);
  },
  cherrytree(px, r, s, L, F) {   // flat tiers on level limbs, cherries in pairs on long stalks
    line(px, 8, 15, 8, [11, 7, 3, 3][s], sh(BARK, 0.9));
    for (const [y, w] of [[11, 6], [7, 5], [3, 3]].slice(0, Math.max(1, s))) { line(px, 8 - w, y, 8 + w, y, BARK); for (let x = 8 - w; x <= 8 + w; x++) { px(x, y - 1, sh(L, 0.8 + r() * 0.4)); if (r() > 0.45) px(x, y - 2, sh(L, 1.1)); } }
    bloomOr(px, s, () => { for (const [x, y] of [[3, 12], [11, 12], [5, 8], [11, 8]]) { line(px, x + 1, y, x, y + 1, STEM); line(px, x + 1, y, x + 2, y + 1, STEM); px(x, y + 2, F); px(x + 2, y + 2, sh(F, 1.3)); } }, [[3, 9], [6, 5], [10, 9], [12, 6], [8, 1], [5, 9], [11, 5]], hex('#ffb8d0'));
  },
  quince(px, r, s, L, F) {   // crooked, twice-bent trunk; downy grey-green head to one side; fat lumpy fruit
    line(px, 6, 15, 9, 11, BARK); line(px, 9, 11, 6, [11, 8, 6, 6][s], BARK);
    if (s === 0) { leaf(px, 8, 11, L); return; }
    clump(px, r, L, 6, 6, 2.4 + s, 2 + s * 0.7, 14 + s * 6); if (s >= 2) clump(px, r, sh(L, 1.15), 11, 9, 2.6, 2, 8);
    bloomOr(px, s, () => { for (const [x, y] of [[3, 7], [8, 5], [11, 10]]) ball(px, r, F, x + 0.5, y + 1, 1.8, 2); }, [[4, 5], [8, 4], [10, 9]], hex('#f8c8d8'));
  },
  fig(px, r, s, L, F) {   // pale smooth limbs from the ground, a few huge lobed leaves, purple drops
    const pale = hex('#a8a090'); line(px, 8, 15, 4, 15 - 3 - s * 2, pale); line(px, 8, 15, 12, 15 - 4 - s * 2, pale); if (s > 0) line(px, 8, 15, 8, 15 - 5 - s * 2, sh(pale, 0.85));
    const big = (x, y) => { const c = sh(L, 0.8 + r() * 0.4); dots(px, c, [[x, y], [x - 1, y], [x + 1, y], [x, y - 1], [x - 2, y - 1], [x + 2, y - 1], [x, y - 2], [x, y + 1], [x - 1, y + 1], [x + 1, y + 1]]); px(x, y, sh(c, 1.35)); };
    for (const [x, y] of [[4, 10], [12, 9], [8, 6], [3, 5], [13, 4], [9, 2]].slice(0, 2 + s * 2)) big(x, y);
    if (s === 3) pair(px, F, [[6, 9], [10, 11], [5, 12]]); else if (s === 2) dots(px, sh(L, 1.5), [[6, 9], [10, 11]]);
  },
  currant(px, r, s, L, F) {   // upright canes with hanging strings of black beads
    const top = [11, 8, 4, 4][s];
    for (const x of [4, 8, 12].slice(0, s + 1)) { line(px, 8, 15, x, top, BARK); for (let y = top; y < 14; y += 3) { leaf(px, x - 1, y, L, -1); leaf(px, x + 1, y + 1, L); px(x, y, sh(L, 1.2)); } }
    for (const [x, y] of [[3, 7], [7, 9], [11, 6], [13, 10]]) if (s === 3) for (let k = 0; k < 4; k++) { px(x, y + k, k % 2 ? sh(F, 2.2) : F); if (k < 3) px(x + 1, y + k, F); } else if (s === 2) { px(x, y, hex('#c8e078')); px(x, y + 2, hex('#c8e078')); }
  },
  gooseberry(px, r, s, L, F) {   // low arching thorny canes, striped globes hanging under the arches
    const arch = (x1, h) => { for (let k = 0; k <= 10; k++) { const t = k / 10, x = 8 + (x1 - 8) * t, y = 15 - Math.sin(t * 2.4) * h; px(x, y, BARK); if (k % 2) { px(x, y - 1, sh(L, 0.8 + r() * 0.4)); px(x + 1, y - 1, sh(L, 1.2)); } if (k % 3 === 0) px(x, y + 1, hex('#d8c8a0')); } };
    arch(1, 4 + s * 2); arch(14, 3 + s * 2); if (s) arch(11, 5 + s * 2);
    for (const [x, y] of [[3, 10], [11, 9], [7, 12], [13, 12]]) if (s === 3) { pair(px, F, [[x, y]]); px(x, y - 1, STEM); px(x + 1, y, sh(F, 1.5)); } else if (s === 2) px(x, y, hex('#e0a0a0'));
  },
  nightshade(px, r, s, L, F) {   // spindly forked stems, drooping bells, single black eyes in star cups
    const st = hex('#4a2a4a'), top = [11, 8, 4, 3][s]; line(px, 8, 15, 8, 11, st); line(px, 8, 11, 3, top + 1, st); line(px, 8, 11, 12, top, st); if (s >= 2) line(px, 8, 11, 9, 4, st);
    for (const [x, y] of [[3, top + 2], [12, top + 1], [6, 10], [11, 8]].slice(0, s + 1)) { leaf(px, x, y, L, x < 8 ? -1 : 1); leaf(px, x, y + 1, sh(L, 0.8)); }
    if (s === 2) for (const [x, y] of [[3, 6], [12, 4], [9, 5]]) dots(px, hex('#7a3a9a'), [[x, y], [x - 1, y + 1], [x, y + 1], [x + 1, y + 1]]);
    if (s === 3) for (const [x, y] of [[2, 5], [11, 3], [8, 5], [11, 10]]) { dots(px, STEM, [[x - 1, y], [x + 2, y], [x, y - 1], [x + 1, y - 1]]); pair(px, F, [[x, y]]); px(x, y, hex('#e8e0ff')); }
  },
  strawberry(px, r, s, L, F) {   // a rosette hugging the ground, runners, red hearts resting by the leaves
    for (const [x, y] of [[8, 12], [4, 13], [12, 13], [6, 10], [10, 10]].slice(0, 2 + s)) { line(px, 8, 15, x, y, sh(L, 0.7)); dots(px, sh(L, 0.85 + r() * 0.35), [[x, y], [x - 1, y], [x + 1, y], [x, y - 1], [x - 1, y - 1]]); px(x, y - 1, sh(L, 1.3)); }
    if (s >= 2) line(px, 1, 15, 5, 14, hex('#a04a38'));
    if (s === 2) dots(px, BLOOM, [[3, 11], [13, 11], [8, 9]]);
    if (s === 3) for (const [x, y] of [[2, 12], [12, 11], [7, 13]]) { dots(px, F, [[x, y], [x + 1, y], [x + 2, y], [x, y + 1], [x + 1, y + 1], [x + 2, y + 1], [x + 1, y + 2]]); px(x, y, sh(F, 1.5)); px(x + 1, y - 1, STEM); px(x + 1, y + 1, hex('#f8e070')); }
  },
  raspberry(px, r, s, L, F) {   // tall pale canes bowing over at the tips, knobbled red drops
    const cane = hex('#9a8a58'), top = [10, 6, 3, 3][s];
    for (const [x, bend] of [[4, -3], [9, 4], [7, -1]].slice(0, s + 1)) { line(px, x, 15, x, top, cane); line(px, x, top, x + bend, top + 2, cane); for (let y = top + 1; y < 14; y += 3) { leaf(px, x - 1, y, L, -1); leaf(px, x + 1, y + 1, sh(L, 1.2)); } }
    bloomOr(px, s, () => { for (const [x, y] of [[1, 6], [12, 6], [6, 8], [10, 11]]) { pair(px, F, [[x, y]]); px(x, y + 2, sh(F, 0.8)); px(x + 1, y + 1, sh(F, 1.4)); } }, [[2, 5], [12, 5], [7, 7]]);
  },
  bilberry(px, r, s, L, F) {   // a knee-high mat of tiny leaves, blue beads dusted pale
    const h = 3 + s; for (let x = 0; x < 16; x++) { const top = 15 - h + Math.abs((x % 5) - 2); for (let y = top; y < 16; y++) if (r() > 0.28) px(x, y, sh(L, 0.65 + r() * 0.55)); }
    if (s === 2) dots(px, hex('#f0a8b8'), [[2, 11], [7, 10], [12, 11], [10, 13]]);
    if (s === 3) for (const [x, y] of [[1, 10], [5, 9], [9, 11], [13, 9], [3, 13], [11, 13], [7, 13]]) { px(x, y, hex('#a8b8e8')); px(x + 1, y, F); px(x, y + 1, F); px(x + 1, y + 1, sh(F, 0.7)); }
  },
  elder(px, r, s, L, F) {   // a tall hollow-stemmed bush crowned with flat plates of flowers, then black fruit
    const top = [11, 8, 5, 5][s]; line(px, 7, 15, 5, top, BARK); line(px, 8, 15, 11, top, sh(BARK, 1.2)); if (s) line(px, 8, 13, 8, top - 1, BARK);
    for (const [x, y] of [[4, 11], [11, 10], [3, 7], [12, 7], [8, 9]].slice(0, s * 2 + 1)) for (let k = -2; k <= 2; k++) { px(x + k, y + (Math.abs(k) === 2 ? 1 : 0), sh(L, 0.8 + r() * 0.4)); if (!(k % 2)) px(x + k, y - 1, sh(L, 1.2)); }
    for (const [x, y] of [[4, 4], [11, 3], [8, 2]]) if (s >= 2) { const c = s === 2 ? hex('#f4f0d8') : F; for (let k = -3; k <= 3; k++) { if (s === 2 || r() > 0.2) px(x + k, y, k % 2 ? c : sh(c, s === 2 ? 0.85 : 2)); if (Math.abs(k) < 3) px(x + k, y + 1, sh(c, 0.8)); } line(px, x, y + 2, x, y + 3, hex('#8a3a4a')); }
  },
  cinder(px, r, s, L, F) {   // a black angular thorn, bare as burnt wire, with berries that still glow
    const h = 4 + s * 3, c = hex('#1a1210');
    line(px, 8, 15, 7, 15 - h, c); line(px, 8, 13, 2, 15 - h * 0.7, c); line(px, 8, 11, 14, 15 - h * 0.9, sh(L, 0.8)); if (s >= 2) { line(px, 4, 10, 3, 5, c); line(px, 11, 8, 10, 3, c); }
    dots(px, hex('#8a6a60'), [[5, 11], [11, 10], [6, 8], [9, 7]].slice(0, s + 1));
    if (s === 2) dots(px, hex('#a03018'), [[3, 6], [10, 4], [13, 7], [7, 5]]);
    if (s === 3) for (const [x, y] of [[2, 5], [9, 2], [12, 6], [6, 4], [4, 9], [10, 9]]) { pair(px, F, [[x, y]]); px(x, y, hex('#fff0a0')); }
  },
  pepperplant(px, r, s, L, F) {   // one upright stem, pointed leaves, long pods hanging
    const top = [12, 9, 6, 5][s]; line(px, 8, 15, 8, top, STEM); for (let y = top; y < 15; y += 2) { const w = 2 + (s > 1 ? 1 : 0); line(px, 8, y + 1, 8 - w, y, sh(L, 0.85 + r() * 0.3)); line(px, 8, y + 1, 8 + w, y, sh(L, 1.05 + r() * 0.2)); }
    if (s === 2) dots(px, BLOOM, [[5, 8], [11, 10]]);
    if (s === 3) for (const [x, y] of [[4, 8], [11, 7], [10, 11]]) { px(x, y - 1, STEM); for (let k = 0; k < 4; k++) { px(x + (k === 3 ? 1 : 0), y + k, sh(F, 1.2 - k * 0.1)); if (k < 3) px(x + 1, y + k, sh(F, 0.8)); } }
  },
  cucumbervine(px, r, s, L, F) {   // sprawling on the soil, round leaves, tendrils, long green fruit lying flat
    for (let x = 2; x < 4 + s * 4; x++) px(x, 13 + Math.round(Math.sin(x * 1.1)), STEM);
    for (const [x, y] of [[4, 11], [9, 10], [13, 12], [7, 8]].slice(0, s + 1)) clump(px, r, L, x, y, 2.2, 1.7, 6);
    if (s >= 2) { dots(px, sh(L, 1.4), [[2, 8], [3, 7], [4, 8], [12, 7], [13, 6]]); dots(px, hex('#f0d838'), [[6, 9], [11, 10]]); }
    if (s === 3) for (const [x, y] of [[2, 14], [9, 13]]) for (let k = 0; k < 5; k++) { px(x + k, y, sh(F, k % 2 ? 1.5 : 1.15)); px(x + k, y + 1, F); }
  },
  colony(px, r, s, L, F) {   // from one cap to a shelf of them crowding each other
    const caps = [[8, 12, 2.4], [4, 13, 2], [12, 11, 2.8], [6, 8, 3.2], [11, 6, 2.6], [3, 9, 2], [9, 13, 1.8]].slice(0, [1, 3, 5, 7][s]);
    for (const [x, y, R] of caps.sort((a, b) => a[1] - b[1])) { for (let yy = y; yy < 16; yy++) { px(x, yy, hex('#e8dcc0')); px(x + 1, yy, hex('#b8ac90')); } ball(px, r, F, x + 0.5, y - 0.5, R, R * 0.62, true); }
  },
};

// ---- blocks
export const BLOCK_ART = {
  rack_side: (px, r) => { for (let y = 0; y < 16; y++) { px(1, y, WOOD_DK); px(14, y, WOOD_DK); px(2, y, WOOD); px(13, y, WOOD); } for (let x = 1; x < 15; x++) { px(x, 2, WOOD); px(x, 3, WOOD_DK); px(x, 9, WOOD); px(x, 10, WOOD_DK); } for (let x = 3; x < 13; x += 3) for (let y = 4; y < 8; y++) px(x, y, hex('#c8a870')); },
  rack_top: (px, r) => { for (let x = 0; x < 16; x++) for (const y of [1, 5, 10, 14]) px(x, y, sh(WOOD, 0.9 + r() * 0.2)); for (let y = 0; y < 16; y++) { px(1, y, WOOD_DK); px(14, y, WOOD_DK); } },
  crock_side: (fill) => (px, r) => { for (let y = 2; y < 16; y++) for (let x = 2; x < 14; x++) { const bulge = Math.abs(y - 9) > 5 ? 1 : 0; if (x < 2 + bulge || x > 13 - bulge) continue; px(x, y, sh(hex('#a8643a'), 0.8 + r() * 0.15 + (x < 6 ? 0.18 : 0) - (y > 13 ? 0.15 : 0))); } for (let x = 3; x < 13; x++) px(x, 5, hex('#d8c8a0')); if (fill) for (let x = 3; x < 13; x++) px(x, 4, hex(fill)); },
  crock_top: (state) => (px, r) => { for (let y = 2; y < 14; y++) for (let x = 2; x < 14; x++) { const d = Math.hypot(x - 7.5, y - 7.5); if (d < 6) px(x, y, d > 4.8 ? hex('#8a4a2a') : state === 0 ? sh(hex('#2a1a10'), 0.8 + r() * 0.2) : sh(hex(state === 2 ? '#e8c860' : '#c8b898'), 0.85 + r() * 0.2)); } if (state) { px(7, 7, WOOD_DK); px(8, 7, WOOD_DK); px(7, 8, WOOD); px(8, 8, WOOD); } },
};
