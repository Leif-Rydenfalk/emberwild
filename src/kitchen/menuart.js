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

// ---- blocks
export const BLOCK_ART = {
  rack_side: (px, r) => { for (let y = 0; y < 16; y++) { px(1, y, WOOD_DK); px(14, y, WOOD_DK); px(2, y, WOOD); px(13, y, WOOD); } for (let x = 1; x < 15; x++) { px(x, 2, WOOD); px(x, 3, WOOD_DK); px(x, 9, WOOD); px(x, 10, WOOD_DK); } for (let x = 3; x < 13; x += 3) for (let y = 4; y < 8; y++) px(x, y, hex('#c8a870')); },
  rack_top: (px, r) => { for (let x = 0; x < 16; x++) for (const y of [1, 5, 10, 14]) px(x, y, sh(WOOD, 0.9 + r() * 0.2)); for (let y = 0; y < 16; y++) { px(1, y, WOOD_DK); px(14, y, WOOD_DK); } },
  crock_side: (fill) => (px, r) => { for (let y = 2; y < 16; y++) for (let x = 2; x < 14; x++) { const bulge = Math.abs(y - 9) > 5 ? 1 : 0; if (x < 2 + bulge || x > 13 - bulge) continue; px(x, y, sh(hex('#a8643a'), 0.8 + r() * 0.15 + (x < 6 ? 0.18 : 0) - (y > 13 ? 0.15 : 0))); } for (let x = 3; x < 13; x++) px(x, 5, hex('#d8c8a0')); if (fill) for (let x = 3; x < 13; x++) px(x, 4, hex(fill)); },
  crock_top: (state) => (px, r) => { for (let y = 2; y < 14; y++) for (let x = 2; x < 14; x++) { const d = Math.hypot(x - 7.5, y - 7.5); if (d < 6) px(x, y, d > 4.8 ? hex('#8a4a2a') : state === 0 ? sh(hex('#2a1a10'), 0.8 + r() * 0.2) : sh(hex(state === 2 ? '#e8c860' : '#c8b898'), 0.85 + r() * 0.2)); } if (state) { px(7, 7, WOOD_DK); px(8, 7, WOOD_DK); px(7, 8, WOOD); px(8, 8, WOOD); } },
};
