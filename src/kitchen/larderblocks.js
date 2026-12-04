// The larder (blocks and painters, node-safe, runs on both threads from content/kitchen.js): produce crates and sacks,
// larder cupboards, the straw mat, the safety net, tomatoes climbing a rope, and the orchard feasts' slices.
// Every block here is orient: false so no existing facing id moves. Blocks 37040-37099 and 37150+, items 37200+.
import { registerBlock as R, registerItem as I, BY_NAME as B } from '../blocks.js';
import { addPainter } from '../textures.js';
import { ITEM_ART } from './menuart.js';
import { ball } from './dishart.js';
import { ORCHARD_FEASTS } from './orchard.js';

const hex = h => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16), 255];
const sh = (c, f) => [Math.min(255, c[0] * f), Math.min(255, c[1] * f), Math.min(255, c[2] * f), 255];
const P = (name, fn) => addPainter(name, (img, r) => { img.fill(0); fn((x, y, c) => { x |= 0; y |= 0; if (x < 0 || y < 0 || x > 15 || y > 15) return; const i = (y * 16 + x) * 4; img[i] = c[0]; img[i + 1] = c[1]; img[i + 2] = c[2]; img[i + 3] = c[3] ?? 255; }, r); });
const all = (px, fn) => { for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { const c = fn(x, y); if (c) px(x, y, c); } };
const title = n => n.split('_').map(w => w[0].toUpperCase() + w.slice(1)).join(' ');
const WOOD = hex('#a87a44'), DARK = hex('#5a3c22'), CLOTH = hex('#c8b080'), STRAW = hex('#d8bc68'), ROPE = hex('#c8a870');
const plain = { orient: false, waterlog: false };

// [block, item stored (9 of them), colour of the heap on top]
export const CRATES = [['apple_crate', 'apple', '#d0302a'], ['pear_crate', 'pear', '#d8d050'], ['plum_crate', 'plum', '#6a2a6a'], ['quince_crate', 'quince', '#e8c838'], ['tomato_crate', 'tomato', '#e03a28'],
  ['onion_crate', 'onion', '#d8b878'], ['carrot_crate', 'carrot', '#f08020'], ['potato_crate', 'potato', '#c8a060'], ['beetroot_crate', 'beetroot', '#a02040'], ['cabbage_crate', 'cabbage', '#8ad060']];
export const SACKS = [['rice_sack', 'rice', '#f0ecdc'], ['bean_sack', 'beans', '#7ab848'], ['flour_sack', 'wheat_flour', '#f8f4ea'], ['sugar_sack', 'sugar', '#ffffff']];
export const CUPBOARDS = [['oak_larder_cupboard', 'oak_planks', '#a87a44'], ['pine_larder_cupboard', 'pine_planks', '#8a6a48'], ['duskwood_larder_cupboard', 'duskwood_planks', '#4a3030']];

let done = false;
export function registerLarder() {
  if (done) return; done = true;
  P('kcrate_side', (px, r) => all(px, (x, y) => y % 5 === 4 ? sh(DARK, 0.5) : sh(x < 2 || x > 13 ? DARK : WOOD, 0.85 + r() * 0.2 + (y % 5 === 0 ? 0.15 : 0))));
  CRATES.forEach(([name, , col], i) => {
    P('k' + name, (px, r) => { all(px, (x, y) => (x < 2 || x > 13 || y < 2 || y > 13) ? sh(WOOD, 0.9 + r() * 0.2) : sh(DARK, 0.6)); for (const y of [4, 8, 12]) for (const x of [4, 8, 12]) ball(px, r, hex(col), x - 0.5 + (y === 8 ? 0.5 : 0), y - 0.5, 2.2, 2.2); });
    R(37040 + i, name, { ...plain, tex: { top: 'k' + name, side: 'kcrate_side', bottom: 'kcrate_side' }, hardness: 1.2, tool: 'axe', sound: 'wood', display: title(name) });
  });
  SACKS.forEach(([name, , col], i) => {
    P('k' + name + '_side', (px, r) => { all(px, (x, y) => y < 2 ? null : sh(CLOTH, 0.8 + r() * 0.15 + ((x + y) % 2 ? 0.08 : 0) - (x > 12 || x < 3 ? 0.12 : 0))); for (let x = 1; x < 15; x++) px(x, 4, DARK); for (let y = 7; y < 12; y++) for (let x = 5; x < 11; x++) if (Math.hypot(x - 7.5, y - 9) < 2.6) px(x, y, hex(col)); });
    P('k' + name + '_top', (px, r) => all(px, (x, y) => Math.hypot(x - 7.5, y - 7.5) < 5 ? sh(hex(col), 0.8 + r() * 0.3) : sh(CLOTH, 0.8 + r() * 0.25)));
    R(37052 + i, name, { ...plain, tex: { top: 'k' + name + '_top', side: 'k' + name + '_side', bottom: 'k' + name + '_side' }, shape: 'boxes', boxes: [[2, 0, 2, 14, 13, 14]], opaque: false, hardness: 0.8, sound: 'wool', display: title(name) });
  });
  CUPBOARDS.forEach(([name, , col], i) => {
    const c = hex(col);
    P('k' + name, (px, r) => { all(px, (x, y) => sh(c, 0.85 + r() * 0.18)); for (let y = 1; y < 15; y++) for (const x of [1, 7, 8, 14]) px(x, y, sh(c, 0.55)); for (let x = 1; x < 15; x++) for (const y of [1, 14]) px(x, y, sh(c, 0.55)); for (const x of [3, 5, 10, 12]) for (let y = 4; y < 9; y++) px(x, y, sh(c, 0.35)); for (const x of [6, 9]) { px(x, 10, hex('#d8c080')); px(x, 11, hex('#8a7040')); } });
    P('k' + name + '_top', (px, r) => all(px, (x, y) => sh(c, 0.9 + r() * 0.2 - (y % 4 === 0 ? 0.2 : 0))));
    R(37060 + i, name, { ...plain, tex: { top: 'k' + name + '_top', side: 'k' + name, bottom: 'k' + name + '_top' }, hardness: 2.5, tool: 'axe', sound: 'wood', ui: 'chest', display: title(name) });
  });
  P('kstraw_mat', (px, r) => all(px, (x, y) => (x < 1 || x > 14) ? sh(hex('#7a3028'), 0.9 + r() * 0.2) : sh(STRAW, ((x >> 1) + y) % 2 ? 0.82 + r() * 0.1 : 1 + r() * 0.12)));
  R(37063, 'straw_mat', { ...plain, tex: 'kstraw_mat', shape: 'boxes', boxes: [[0, 0, 0, 16, 1, 16]], opaque: false, hardness: 0.2, sound: 'grass', display: 'Straw Mat' });
  P('ksafety_net', (px) => all(px, (x, y) => x % 4 === 0 || y % 4 === 0 || x === 15 || y === 15 ? sh(ROPE, (x + y) % 3 ? 1 : 0.75) : null));
  R(37064, 'safety_net', { ...plain, tex: 'ksafety_net', shape: 'boxes', boxes: [[0, 0, 0, 16, 1, 16]], opaque: false, cutout: true, filter: 0, hardness: 0.3, sound: 'wool', noFall: true, display: 'Safety Net' });
  for (const [id, name, ripe] of [[37065, 'tomato_rope', false], [37066, 'tomato_rope_ripe', true]]) {
    P('k' + name, (px, r) => { for (let y = 0; y < 16; y++) { px(7, y, sh(ROPE, y % 3 ? 1 : 0.75)); px(8, y, sh(ROPE, 0.8)); const x = 7 + Math.round(Math.sin(y * 0.8) * 2); px(x, y, hex('#4a8a30')); } for (const [x, y] of [[4, 2], [11, 5], [3, 9], [12, 12], [5, 14], [10, 1]]) for (const [a, b] of [[0, 0], [1, 0], [-1, 0], [0, -1], [1, 1]]) px(x + a, y + b, sh(hex('#4a9a3a'), 0.8 + r() * 0.4)); for (const [x, y] of [[5, 5], [10, 8], [6, 11], [11, 2]]) ball(px, r, hex(ripe ? '#e03a28' : '#9ac848'), x, y, ripe ? 1.7 : 1, ripe ? 1.7 : 1, ripe); });
    R(id, name, { ...plain, shape: 'cross', solid: false, climb: true, hardness: 0.2, sound: 'grass', tex: 'k' + name, drop: 0, hidden: true, display: 'Tomato Vine' });
  }
  // slices and handfuls of the orchard feasts, and each one set down on a block (sneak + use, as every plated dish)
  ORCHARD_FEASTS.forEach((f, i) => {
    const [crust, fill] = f.col;
    P('item_' + f.portion, f.look === 'pie' || f.look === 'cake'
      ? (px, r) => { for (let y = 5; y < 14; y++) for (let x = 2; x < 2 + (y - 4) * 1.5 && x < 15; x++) px(x, y, y > 11 ? sh(hex('#c8883c'), 0.9 + r() * 0.15) : y < 8 ? sh(hex(f.look === 'cake' ? '#fff8ee' : fill), 1.05) : sh(hex(f.look === 'cake' ? crust : fill), 0.75 + r() * 0.3)); for (const [x, y] of [[4, 5], [7, 7], [10, 9]]) ball(px, r, hex(fill), x, y - 1, 1.5, 1.4); }
      : ITEM_ART.pile([hex(fill), hex(crust)]));
    I(37200 + i, f.portion, { maxStack: 1, kitchenFood: true, servedIn: null, plated: true, feastPortion: f.name, display: title(f.portion) });
    R(37150 + i, 'placed_' + f.portion, { ...plain, tex: { top: 'item_' + f.portion, side: 'kboard_side', bottom: 'kboard_side' }, shape: 'boxes', boxes: [[2, 0, 2, 14, 3, 14]], hardness: 0.3, sound: 'wool', drop: 0, ui: 'kitchen_plate', placedDish: f.portion, hidden: true, display: 'Served ' + f.portion.replace(/_/g, ' ') });
  });
}
// top and side of an orchard feast at stage st (content/kitchen.js registers the blocks)
export function orchardFeastArt(f, st) {
  const [a, b] = f.col.map(hex);
  const top = (px, r) => {
    if (f.look === 'pie') { all(px, (x, y) => { const d = Math.hypot(x - 7.5, y - 7.5); if (d > 5.6) return sh(a, d > 7 ? 0.7 : (x + y) % 3 ? 1.15 : 0.9); return sh(b, 0.75 + r() * 0.35 + (x < 7 && y < 7 ? 0.15 : 0)); }); for (let k = 2; k < 14; k += 4) for (let t = 3; t < 13; t++) { px(k + 1, t, sh(a, 1.1)); px(t, k + 1, sh(a, 0.95)); } }
    else if (f.look === 'cake') { all(px, (x, y) => sh(hex('#fff8ee'), 0.93 + r() * 0.07)); for (const [x, y] of [[4, 4], [11, 4], [11, 11], [4, 11], [8, 8]]) { ball(px, r, b, x, y, 2, 2); px(x, y - 2, hex('#4a9a3a')); } }
    else { all(px, (x, y) => sh(a, 0.85 + r() * 0.2 - (f.look === 'basket' ? ((x >> 1) + (y >> 1)) % 2 * 0.25 : y % 5 === 0 ? 0.15 : 0))); const heaps = f.look === 'basket' ? [['#e02838'], ['#34408a'], ['#2a1430'], ['#d03060']] : [['#d0302a'], ['#d8d050'], ['#f0b830'], ['#6a2a6a']]; [[4, 4], [11, 4], [11, 11], [4, 11]].forEach(([x, y], i) => { if (i < st) return; for (const [dx, dy] of [[-1, -1], [2, 0], [0, 2]]) ball(px, r, hex(heaps[i][0]), x + dx, y + dy, 1.9, 1.9); }); }
  };
  const side = (px, r) => {
    if (f.look === 'cake') all(px, (x, y) => y < 9 ? null : y < 11 ? sh(hex('#fff8ee'), 0.95) : y === 13 ? sh(b, 0.9 + r() * 0.2) : sh(a, 0.82 + r() * 0.15));
    else if (f.look === 'pie') all(px, (x, y) => sh(y < 12 && x % 4 === 0 ? b : a, 0.75 + r() * 0.25 + (y % 16 === 11 ? 0.2 : 0)));
    else all(px, (x, y) => f.look === 'basket' ? sh(a, ((x >> 1) + (y >> 1)) % 2 ? 0.7 : 1.05) : y < 15 ? sh(x % 3 ? b : a, 0.8 + r() * 0.3) : sh(a, 0.7));
  };
  return { top, side };
}
