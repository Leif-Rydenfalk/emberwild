// WP7 content: building families, colours, decoration blocks and items (blocks 920-999, items 1730-1799).
// Registered in a fixed order on both threads (imported through content/index.js). Behaviour lives in
// building.js / decor.js / rules.js / stats.js / xporbs.js, which register themselves as systems here.
import { registerBlock as R, registerItem as I } from '../blocks.js';
import { addPainter } from '../textures.js';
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
  P(c + '_stained_glass', (px, r) => {
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      const edge = x === 0 || y === 0 || x === 15 || y === 15, streak = (x - y === 4 || x - y === 5) && x > 3 && x < 12;
      px(x, y, edge ? shade(k, 0.8, 235) : streak ? shade(k, 1.35, 150) : shade(k, 1 + r() * 0.05, 110));
    }
  });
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
P('candle', (px, r) => { fill(px, r, hex('#efe2bc'), 0.06); px(7, 0, DARK); px(8, 0, DARK); });
P('jukebox_top', (px, r) => { fill(px, r, hex('#5a3a22'), 0.1); for (let y = 4; y < 12; y++) for (let x = 4; x < 12; x++) if (Math.hypot(x - 7.5, y - 7.5) < 3.6) px(x, y, hex('#141018')); px(7, 7, hex('#c0a060')); });
P('jukebox_side', (px, r) => { fill(px, r, hex('#6a4428'), 0.12); for (let k = 0; k < 16; k++) { px(k, 0, DARK); px(k, 15, DARK); px(0, k, DARK); px(15, k, DARK); } for (let x = 3; x < 13; x++) px(x, 8, hex('#c0a060')); });
P('hive_top', (px, r) => { fill(px, r, hex('#c89a4a'), 0.1); for (let y = 2; y < 16; y += 4) for (let x = 0; x < 16; x++) px(x, y, hex('#a87a34')); });
P('hive_side', (px, r) => { fill(px, r, hex('#d8aa5a'), 0.1); for (let x = 0; x < 16; x++) { px(x, 4, hex('#a87a34')); px(x, 11, hex('#a87a34')); } });
P('hive_front', (px, r) => { fill(px, r, hex('#d8aa5a'), 0.1); for (let x = 0; x < 16; x++) { px(x, 4, hex('#a87a34')); px(x, 11, hex('#a87a34')); } for (let x = 6; x < 10; x++) for (let y = 7; y < 10; y++) px(x, y, hex('#2a1a08')); });
P('copper_ore', (px, r) => { fill(px, r, STONE, 0.14); for (let n = 0; n < 6; n++) { const x = 2 + r() * 12, y = 2 + r() * 12; px(x, y, hex('#d8784a')); px(x + 1, y, hex('#f0a070')); px(x, y + 1, hex('#a85a30')); } });
['#c46e44', '#a8806a', '#6a9a80', '#4ab0a0'].forEach((h, i) => P(COPPER_STAGES[i], (px, r) => { const k = hex(h); fill(px, r, k, 0.08); for (let n = 0; n < 6 * i; n++) px(r() * 16, r() * 16, shade(hex('#4ab0a0'), 0.9 + r() * 0.3)); for (let k2 = 0; k2 < 16; k2++) { px(k2, 0, shade(k, 1.2)); px(0, k2, shade(k, 1.2)); } }));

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
['#7a5ac0', '#d0b040', '#e05a2a', '#2a8ab0'].forEach((h, i) => P('item_' + ['disc_hush', 'disc_coin', 'disc_ember', 'disc_tide'][i], (px) => {
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { const d = Math.hypot(x - 7.5, y - 7.5); if (d < 7) px(x, y, d < 2 ? hex(h) : d < 2.6 ? [10, 10, 14, 255] : shade([24, 22, 30, 255], 1 + ((d * 3) | 0) % 2 * 0.3)); }
}));

// ---- registration (order fixed: plan order, then items) ----
for (const [id, name, o] of plannedBlocks()) { const opts = Object.assign({}, o); delete opts.recipe; R(id, name, opts); }
for (const [id, name, o] of ITEM_PLAN) I(id, name, o);
