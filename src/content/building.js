// WP7 content: building families, colours, decoration blocks and items (blocks 920-999, items 1730-1799).
// Registered in a fixed order on both threads (imported through content/index.js). Behaviour lives in
// building.js / decor.js / rules.js / stats.js / xporbs.js, which register themselves as systems here.
import { registerBlock as R, registerItem as I } from '../blocks.js';
import { addPainter, MEDIEVAL, STONES } from '../textures.js';
import { plannedBlocks, ITEM_PLAN, COLORS, HEX, NEW_WOOL, COPPER_STAGES } from '../building.js';
import '../decor.js';
import '../rules.js';
import '../stats.js';
import '../xporbs.js';

const hex = h => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16), 255];
const shade = (c, f, a) => [Math.max(0, Math.min(255, c[0] * f)), Math.max(0, Math.min(255, c[1] * f)), Math.max(0, Math.min(255, c[2] * f)), a ?? c[3] ?? 255];
function paint(fn) {
  return (img, r) => {
    for (let i = 0; i < img.length; i++) img[i] = 0;
    const px = (x, y, c) => { x |= 0; y |= 0; if (x < 0 || y < 0 || x > 15 || y > 15) return; const i = (y * 16 + x) * 4; img[i] = c[0]; img[i + 1] = c[1]; img[i + 2] = c[2]; img[i + 3] = c[3] ?? 255; };
    fn(px, r);
  };
}
const fill = (px, r, c, v = 0.1) => { for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) px(x, y, shade(c, 1 - v + r() * v * 2)); };
const P = (n, fn) => addPainter(n, paint(fn));
const OAK = hex('#a87a44'), DARK = hex('#3a2a1a'), STONE = hex('#7c7c80');

// ---- colour families ----
for (const c of COLORS) {
  const k = hex(HEX[c]);
  if (NEW_WOOL.includes(c)) P(c + '_wool', (px, r) => { for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) px(x, y, shade(k, 0.86 + r() * 0.16 + (((x + y * 3) % 5) === 0 ? -0.08 : 0))); });
  addPainter(c + '_stained_glass', (i, r) => MEDIEVAL.leadedGlass(k)(i, r));   // leaded quarry glass
  P(c + '_concrete', (px, r) => fill(px, r, k, 0.03));
  P(c + '_concrete_powder', (px, r) => { fill(px, r, shade(k, 1.08), 0.16); for (let n = 0; n < 18; n++) px(r() * 16, r() * 16, shade(k, 0.75)); });
  P(c + '_glazed_tile', (px, r) => { fill(px, r, k, 0.05); for (let i = 0; i < 16; i++) { px(i, i, shade(k, 1.4)); px(15 - i, i, shade(k, 0.6)); } for (let i = 4; i < 12; i++) { px(i, 4, [240, 230, 200, 255]); px(4, i, [240, 230, 200, 255]); } });
  // dye: a small clay vial of pigment
  P('item_' + c + '_dye', (px, r) => {
    for (let y = 5; y < 15; y++) { const w = y < 7 ? 2 : 4; for (let x = 8 - w; x < 8 + w; x++) px(x, y, shade(k, 0.85 + r() * 0.25 + (x < 8 - w + 2 ? 0.25 : 0))); }
    for (let x = 6; x < 10; x++) { px(x, 3, shade(OAK, 0.8)); px(x, 4, shade(OAK, 0.7)); }
    px(6, 9, [255, 255, 255, 200]);
  });
}

// ---- shapes and decoration blocks ----
P('decor_clear', () => {});
P('oak_trapdoor', (px, r) => { fill(px, r, OAK, 0.1); for (let k = 0; k < 16; k++) { px(k, 0, DARK); px(k, 15, DARK); px(0, k, DARK); px(15, k, DARK); px(k, 7, shade(OAK, 0.6)); } for (const [x, y] of [[4, 3], [5, 3], [10, 3], [11, 3], [4, 11], [5, 11], [10, 11], [11, 11]]) px(x, y, [0, 0, 0, 0]); });
P('flower_pot', (px, r) => fill(px, r, hex('#9a4a2a'), 0.12));
// candle tile (Leif 2026-11-30: "candle block and icon look wrong"). A box face samples the tile at its block pixel
// coordinates with v flipped (side faces: x/z column, row 15 - y; top faces: column x, row z; the +x / -z faces mirror
// the column), so for CANDLE_BOXES (content/parity.js) the wax lives in columns 4..11, rows 9..15 (sides, y 0..6) and the
// tops in rows 5..10. The wax is a 2-column even/odd light/shade so it reads on every (mirrored) face. Exactly one wick
// pixel sits in each box top: (7,8) (5,6) (10,7) (9,5) (6,10) (9,10). lit: that pixel is the flame (the shader glows bright,
// saturated texels) and the wax around the wick is warm.
const CANDLE_WICK = [[7, 8], [5, 6], [10, 7], [9, 5], [6, 10], [9, 10]];
const candleTile = lit => (px, r) => {
  const wax = [hex('#f6ecc8'), hex('#d8c89c')];
  for (let y = 4; y < 16; y++) for (let x = 3; x < 13; x++) {
    const side = y >= 9, par = x & 1, rim = y === 9 || y === 10;
    let c = shade(wax[par], 0.96 + r() * 0.08);
    if (side && y === 15) c = shade(c, 0.78);                  // base in shade
    if (!side) c = lit ? mix2(shade(wax[0], 1.04), hex('#ffd890'), 0.35) : shade(wax[0], 1.04 + r() * 0.04);   // top: lit, pooled wax
    if (side && !rim && ((x * 5 + y * 3) % 11 === 0)) c = shade(wax[0], 1.06);   // a bead of wax running down
    px(x, y, c);
  }
  for (const [x, y] of CANDLE_WICK) {
    px(x, y, lit ? hex('#ffd23a') : hex('#3a2a20'));
    if (lit && y < 9) for (const [dx, dy] of [[1, 0], [0, 1]]) if (!CANDLE_WICK.some(([a, b]) => a === x + dx && b === y + dy)) px(x + dx, y + dy, hex('#ff9a24'));
  }
};
const mix2 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t, 255];
// inventory icon: a flat sprite (icon2d): wax candle in a brass dish, wick, and a flame when lit
const candleIcon = lit => (px, r) => {
  const W = [hex('#fff8dc'), hex('#f0e2b4'), hex('#d4c08c'), hex('#a8946a'), hex('#7a6a48')], B = [hex('#fff0a0'), hex('#e0b040'), hex('#a8741c'), hex('#6a4410')];
  for (let y = 7; y < 14; y++) for (let x = 6; x < 11; x++) px(x, y, W[x === 6 ? 0 : x === 7 ? 1 : x === 8 ? 1 : x === 9 ? 2 : 3]);
  for (let x = 6; x < 11; x++) px(x, 6, W[x < 8 ? 0 : 1]);
  px(9, 8, W[1]); px(9, 9, W[1]); px(7, 11, W[0]); px(8, 7, W[0]); px(7, 7, W[0]);   // wax runs and a glint
  for (let x = 4; x < 13; x++) { px(x, 14, B[x < 7 ? 0 : x > 10 ? 2 : 1]); px(x, 15, B[x > 10 ? 3 : 2]); }   // brass dish
  px(5, 13, B[1]); px(11, 13, B[2]); px(4, 14, B[1]); px(12, 14, B[2]);
  px(8, 5, hex('#2a1c14'));
  if (lit) {
    for (const [x, y, c] of [[8, 1, '#ff9a24'], [7, 2, '#ff9a24'], [8, 2, '#ffd23a'], [9, 2, '#ff7a18'], [7, 3, '#ffb830'], [8, 3, '#fff4a8'], [9, 3, '#ff9a24'], [7, 4, '#ff8a20'], [8, 4, '#ffe46a'], [9, 4, '#ff8a20']]) px(x, y, hex(c));
  }
};
P('candle', candleTile(true));        // the old lit candle (building.js) keeps its light
P('candle_lit', candleTile(true));
P('candle_unlit', candleTile(false));
P('candle_icon', candleIcon(true));
P('candle_icon_unlit', candleIcon(false));
P('jukebox_top', (px, r) => { fill(px, r, hex('#5a3a22'), 0.1); for (let y = 4; y < 12; y++) for (let x = 4; x < 12; x++) if (Math.hypot(x - 7.5, y - 7.5) < 3.6) px(x, y, hex('#141018')); px(7, 7, hex('#c0a060')); });
P('jukebox_side', (px, r) => { fill(px, r, hex('#6a4428'), 0.12); for (let k = 0; k < 16; k++) { px(k, 0, DARK); px(k, 15, DARK); px(0, k, DARK); px(15, k, DARK); } for (let x = 3; x < 13; x++) px(x, 8, hex('#c0a060')); });
P('hive_top', (px, r) => { fill(px, r, hex('#c89a4a'), 0.1); for (let y = 2; y < 16; y += 4) for (let x = 0; x < 16; x++) px(x, y, hex('#a87a34')); });
P('hive_side', (px, r) => { fill(px, r, hex('#d8aa5a'), 0.1); for (let x = 0; x < 16; x++) { px(x, 4, hex('#a87a34')); px(x, 11, hex('#a87a34')); } });
P('hive_front', (px, r) => { fill(px, r, hex('#d8aa5a'), 0.1); for (let x = 0; x < 16; x++) { px(x, 4, hex('#a87a34')); px(x, 11, hex('#a87a34')); } for (let x = 6; x < 10; x++) for (let y = 7; y < 10; y++) px(x, y, hex('#2a1a08')); });
addPainter('copper_ore', (img, r, k) => STONES.copper_ore(img, r, k));   // painted by textures.js (shared ore veins)
COPPER_STAGES.forEach((n, i) => addPainter(n, (img, r) => MEDIEVAL.copper(i)(img, r)));   // hammered sheet, verdigris by stage

// ---- item icons ----
P('item_brush', (px) => { for (let k = 3; k < 12; k++) px(k, 15 - k, OAK); for (let y = 1; y < 6; y++) for (let x = 10; x < 15; x++) if (x - (15 - y) > -3) px(x, y, hex('#e8d8b0')); px(9, 6, hex('#c46e44')); px(10, 5, hex('#c46e44')); });
P('item_sign', (px, r) => { for (let y = 2; y < 10; y++) for (let x = 1; x < 15; x++) px(x, y, shade(OAK, 0.9 + r() * 0.15)); for (let y = 10; y < 15; y++) { px(7, y, DARK); px(8, y, DARK); } for (const x of [4, 7, 10]) px(x, 5, DARK); px(5, 6, DARK); px(11, 6, DARK); });
P('item_banner', (px) => { for (let y = 1; y < 15; y++) for (let x = 4; x < 12; x++) px(x, y, y > 12 && (x % 2) ? [0, 0, 0, 0] : hex('#eef0f0')); for (let x = 2; x < 14; x++) px(x, 1, OAK); for (let y = 5; y < 10; y++) px(7, y, hex('#b02e26')); px(6, 7, hex('#b02e26')); px(8, 7, hex('#b02e26')); });
P('item_item_frame', (px) => { for (let y = 2; y < 14; y++) for (let x = 2; x < 14; x++) px(x, y, (x < 4 || x > 11 || y < 4 || y > 11) ? OAK : hex('#7a5a3a')); });
P('item_painting', (px, r) => { for (let y = 2; y < 14; y++) for (let x = 2; x < 14; x++) px(x, y, (x < 3 || x > 12 || y < 3 || y > 12) ? OAK : y > 9 ? shade(hex('#4a7a3a'), 0.9 + r() * 0.2) : shade(hex('#6aa0d0'), 0.9 + r() * 0.15)); px(9, 5, hex('#f8d03d')); px(10, 5, hex('#f8d03d')); });
P('item_armor_stand', (px) => { for (let y = 2; y < 15; y++) px(7, y, OAK); for (let x = 4; x < 12; x++) { px(x, 5, OAK); px(x, 9, OAK); } for (let x = 3; x < 13; x++) px(x, 15, shade(STONE, 0.9)); px(7, 1, OAK); px(8, 1, OAK); });
P('item_honeycomb', (px, r) => { for (let y = 3; y < 13; y++) for (let x = 3; x < 13; x++) px(x, y, ((x + (y % 2) * 2) % 4 === 0 || y % 3 === 0) ? hex('#b07818') : shade(hex('#f8b830'), 0.9 + r() * 0.2)); });
P('item_honey_bottle', (px) => { for (let y = 5; y < 15; y++) for (let x = 4; x < 12; x++) px(x, y, y < 8 ? [220, 230, 240, 150] : hex('#f8a820')); for (let x = 6; x < 10; x++) { px(x, 3, OAK); px(x, 4, [220, 230, 240, 180]); } });
P('item_copper_ingot', (px) => { for (let y = 6; y < 11; y++) for (let x = 2 + (y - 6); x < 14 - (10 - y) * 0; x++) px(x, y, shade(hex('#c46e44'), y === 6 ? 1.3 : 1)); });
// the music "discs" are fired clay roundels with a spiral groove and a glazed sigil
['#7a5ac0', '#d0b040', '#e05a2a', '#2a8ab0'].forEach((h, i) => addPainter('item_' + ['disc_hush', 'disc_coin', 'disc_ember', 'disc_tide'][i], (img, r) => MEDIEVAL.disc(hex(h))(img, r)));

// ---- registration (order fixed: plan order, then items) ----
for (const [id, name, o] of plannedBlocks()) { const opts = Object.assign({}, o); delete opts.recipe; R(id, name, opts); }
for (const [id, name, o] of ITEM_PLAN) I(id, name, o);
