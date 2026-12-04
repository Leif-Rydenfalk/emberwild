// WP3 content: farming, food, animals, fishing (blocks 760-819, items 1500-1569). Pure data plus painters,
// registered in a fixed order (the worker imports this too). Behaviour lives in src/farming.js,
// src/animals.js and src/fishing.js, which attach handlers to these defs and register systems.
import { registerBlock as R, registerItem as I } from '../blocks.js';
import { addPainter } from '../textures.js';
import { FAMILY_DEFS } from '../flora/materials.js';

const hex = h => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16), 255];
const shade = (c, f) => [Math.min(255, c[0] * f), Math.min(255, c[1] * f), Math.min(255, c[2] * f), c[3] ?? 255];
function paint(fn) { return (img, r) => { const px = (x, y, c) => { x |= 0; y |= 0; if (x < 0 || y < 0 || x > 15 || y > 15) return; const i = (y * 16 + x) * 4; img[i] = c[0]; img[i + 1] = c[1]; img[i + 2] = c[2]; img[i + 3] = c[3] ?? 255; }; for (let i = 0; i < img.length; i++) img[i] = 0; fn(px, r); }; }
const P = (name, fn) => addPainter(name, paint(fn));
const fill = (px, r, c, v = 0.12) => { for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) px(x, y, shade(c, 1 - v + r() * v * 2)); };
const blob = (px, r, c, cx, cy, rx, ry, hl = true) => { for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { const d = ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2; if (d < 1) px(x, y, shade(c, 0.8 + r() * 0.2 + (hl && x < cx && y < cy ? 0.25 : 0) - (d > 0.7 ? 0.2 : 0))); } };
const GREEN = hex('#4aa83a'), DGREEN = hex('#2f7a2a'), OAK = hex('#a87a44'), WHITE = [240, 240, 236, 255], DARK = hex('#3a2a1a');

// ---------- crop sprites ----------
function cropSprite(s, leaf, fruit, kind) {
  return (px, r) => {
    const h = 3 + s * 3;
    for (let k = 0; k < 5; k++) {
      const x0 = 1 + k * 3;
      for (let y = 15; y > 15 - h - (k % 2); y--) px(x0 + (((y + k) % 4) === 0 ? 1 : 0), y, shade(leaf, 0.75 + r() * 0.4));
      if (s >= 2) px(x0 + 1, 15 - h, shade(leaf, 1.2));
    }
    if (s === 3 && fruit) for (let k = 0; k < 4; k++) {
      const x0 = 2 + k * 4;
      if (kind === 'root') { px(x0, 14, fruit); px(x0 + 1, 14, fruit); px(x0, 15, shade(fruit, 0.8)); }
      else if (kind === 'tuber') { px(x0, 15, fruit); px(x0 + 1, 15, fruit); px(x0, 14, shade(fruit, 1.1)); }
      else if (kind === 'head') { px(x0, 13, fruit); px(x0 + 1, 13, fruit); px(x0, 14, fruit); px(x0 + 1, 14, shade(fruit, 0.8)); }
      else { px(x0, 9 + (k % 2) * 3, fruit); px(x0 + 1, 9 + (k % 2) * 3, shade(fruit, 1.2)); }
    }
  };
}
const CROPS = [
  // [base id, name, display, leaf, fruit, kind, drop item, mature drop item]
  [760, 'carrots', 'Carrots', hex('#5ab83a'), hex('#f08a20'), 'root', 1500],
  [764, 'potatoes', 'Potatoes', hex('#4aa040'), hex('#d8b060'), 'tuber', 1501],
  [768, 'beetroots', 'Beetroots', hex('#5aa848'), hex('#a02040'), 'head', 1505],
  [788, 'cinder_bulbs', 'Cinder Bulbs', hex('#c0402a'), hex('#ff9030'), 'head', 1518],
];
for (const [base, name, , leaf, fruit, kind] of CROPS) for (let s = 0; s < 4; s++) P(`${name}_${s}`, cropSprite(s, leaf, fruit, kind));
for (const [base, name, display, , , , drop] of CROPS) for (let s = 0; s < 4; s++) {
  const mature = s === 3;
  const dropMap = { 1500: [1500, mature ? [2, 5] : null], 1501: [1501, mature ? [2, 5] : null], 1505: [mature ? 1504 : 1505, null], 1518: [1518, mature ? [2, 4] : null] }[drop];
  R(base + s, `${name}_${s}`, { shape: 'cross', hardness: 0, sound: 'grass', tex: `${name}_${s}`, drop: dropMap[0], dropN: dropMap[1] || undefined, crop: s, anim: 1, display, hidden: s > 0, wp3crop: name });
}

// the melon vine: low, creeping, broad lobed leaves and curling tendrils (the pumpkin keeps the upright stem)
for (let s = 0; s < 4; s++) P('mstem_' + s, (px, r) => { const c = s === 3 ? hex('#8aa838') : hex('#5ab048'), w = 4 + s * 3; for (let x = 8 - (w >> 1); x <= 7 + (w >> 1); x++) px(x, 14 + (x % 3 === 0 ? 1 : 0), shade(hex('#4a7a28'), 0.9 + r() * 0.2)); for (const [lx, ly] of [[7, 12], [4, 13], [11, 12], [2, 11], [13, 13]].slice(0, s + 2)) { for (const [a, b] of [[0, 0], [-1, 0], [1, 0], [0, -1], [-1, -1], [1, 1]]) px(lx + a, ly + b, shade(c, 0.85 + r() * 0.35 + (b < 0 ? 0.15 : 0))); } if (s >= 2) { px(9, 9, c); px(10, 8, c); px(11, 9, c); } if (s === 3) { px(5, 10, hex('#f0d838')); px(6, 10, hex('#f0d838')); px(5, 9, hex('#f8ec70')); } });
// stems: shared sprites (melon and pumpkin), 4 stages; stage 3 can set fruit beside itself
for (let s = 0; s < 4; s++) P('stem_' + s, (px, r) => { const h = 4 + s * 3, c = s === 3 ? hex('#b0a040') : hex('#6ab040'); for (let y = 15; y > 15 - h; y--) { px(7 + (y % 3 === 0 ? 1 : 0), y, shade(c, 0.8 + r() * 0.3)); if (y % 4 === 0) { px(6, y, shade(c, 0.9)); px(9, y - 1, shade(c, 0.9)); } } });
for (let s = 0; s < 4; s++) R(772 + s, 'melon_stem_' + s, { shape: 'cross', hardness: 0, sound: 'grass', tex: 'mstem_' + s, drop: 1508, crop: s, anim: 1, display: 'Melon Stem', hidden: true, wp3crop: 'melon_stem' });
for (let s = 0; s < 4; s++) R(776 + s, 'pumpkin_stem_' + s, { shape: 'cross', hardness: 0, sound: 'grass', tex: 'stem_' + s, drop: 1509, crop: s, anim: 1, display: 'Pumpkin Stem', hidden: true, wp3crop: 'pumpkin_stem' });
P('melon_side', (px, r) => { for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) px(x, y, shade((x + (y >> 2)) % 4 < 2 ? hex('#5aa030') : hex('#3a7a20'), 0.85 + r() * 0.25)); });
P('melon_top', (px, r) => { fill(px, r, hex('#4a9028'), 0.15); for (let k = 0; k < 16; k++) { px(k, 7, hex('#3a6a1a')); px(7, k, hex('#3a6a1a')); } });
R(780, 'melon', { tex: { top: 'melon_top', side: 'melon_side' }, hardness: 1, tool: 'axe', sound: 'wood', drop: 1507, dropN: [3, 7] });

// bramble berry bush: 0 sprout, 1 bush, 2 some berries, 3 heavy
for (let s = 0; s < 4; s++) P('bramble_' + s, (px, r) => { const rad = 3 + s * 1.6; for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { const d = Math.hypot(x - 7.5, (y - 15) * 1.2); if (d < rad && r() > 0.3) px(x, y, shade(DGREEN, 0.7 + r() * 0.5)); } if (s >= 2) for (let k = 0; k < s * 3; k++) { const x = 3 + (r() * 10) | 0, y = 16 - rad + (r() * rad * 0.9) | 0; px(x, y, hex('#c02040')); px(x + 1, y, hex('#e04060')); } });
for (let s = 0; s < 4; s++) R(781 + s, 'bramble_bush_' + s, { shape: 'cross', hardness: 0, sound: 'grass', tex: 'bramble_' + s, drop: 1511, dropN: s >= 2 ? [1, s] : undefined, anim: 1, slow: 0.5, display: 'Bramble Bush', hidden: s > 0, wp3crop: 'bramble' });

// cocoa pods (3 stages), hang on canopy-family logs
for (let s = 0; s < 3; s++) P('cocoa_' + s, (px, r) => { const c = [hex('#7a9a30'), hex('#b08030'), hex('#8a4a1a')][s]; for (let y = 4; y < 12 + s; y++) for (let x = 5 - s; x < 11 + s; x++) px(x, y, shade(c, 0.8 + r() * 0.3 - (y % 3 === 0 ? 0.15 : 0))); });
for (let s = 0; s < 3; s++) { const w = 2 + s; R(785 + s, 'cocoa_' + s, { tex: 'cocoa_' + s, shape: 'boxes', boxes: [[8 - w, 7 - s * 2, 8 - w, 8 + w, 12, 8 + w]], solid: false, hardness: 0.2, tool: 'axe', sound: 'wood', drop: 1512, dropN: s === 2 ? [2, 3] : undefined, display: 'Cocoa', hidden: s > 0, wp3crop: 'cocoa' }); }

// bamboo stalk + shoot, kelp, hydrated farmland
P('bamboo', (px, r) => { for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) px(x, y, shade(y % 8 === 0 ? hex('#7a9a30') : hex('#9ac040'), 0.85 + r() * 0.2 + (x < 5 ? 0.15 : 0))); });
P('bamboo_top', (px, r) => { fill(px, r, hex('#c8d890'), 0.1); for (let k = 0; k < 16; k++) { px(k, 0, hex('#7a9a30')); px(k, 15, hex('#7a9a30')); px(0, k, hex('#7a9a30')); px(15, k, hex('#7a9a30')); } });
P('bamboo_shoot', (px, r) => { for (let y = 8; y < 16; y++) px(7 + (y % 3 === 0 ? 1 : 0), y, shade(hex('#8ab838'), 0.8 + r() * 0.3)); px(6, 9, GREEN); px(9, 11, GREEN); });
R(792, 'bamboo', { tex: { top: 'bamboo_top', side: 'bamboo' }, shape: 'boxes', boxes: [[6, 0, 6, 10, 16, 10]], hardness: 1, tool: 'axe', sound: 'wood', icon: 'bamboo', fuel: 0.25 });
R(793, 'bamboo_shoot', { shape: 'cross', hardness: 0, sound: 'grass', drop: 792, display: 'Bamboo Shoot', hidden: true, wp3crop: 'bamboo' });
P('kelp', (px, r) => { for (let y = 0; y < 16; y++) { const x = 7 + Math.round(Math.sin(y * 0.7) * 2); px(x, y, shade(hex('#3a8a3a'), 0.8 + r() * 0.3)); px(x + 1, y, shade(hex('#2a6a2a'), 0.9)); if (y % 5 === 2) { px(x - 1, y, hex('#4aa04a')); px(x + 2, y + 1, hex('#4aa04a')); } } });
R(794, 'kelp', { shape: 'cross', hardness: 0, sound: 'grass', anim: 1, climb: true, wp3crop: 'kelp' });
P('farmland_wet', (px, r) => { for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) px(x, y, shade(y % 4 === 0 ? hex('#2a1a0e') : hex('#4a3020'), 0.85 + r() * 0.25)); });
R(795, 'farmland_wet', { tex: { top: 'farmland_wet', bottom: 'dirt', side: 'dirt' }, shape: 'boxes', boxes: [[0, 0, 0, 16, 15, 16]], opaque: true, filter: 15, hardness: 0.6, tool: 'shovel', sound: 'gravel', drop: 3, display: 'Farmland', hidden: true });

// composter fill levels 1-7 and ready (8); level 0 is the existing composter (605)
for (let l = 1; l <= 8; l++) P('composter_top_' + l, (px, r) => { const lvl = 2 + Math.round((l / 8) * 11); for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { const rim = x < 2 || x > 13 || y < 2 || y > 13; px(x, y, rim ? shade(OAK, 0.8) : l === 8 ? shade(hex('#e8e0c0'), 0.8 + r() * 0.3) : shade(hex('#4a7a20'), (0.5 + lvl / 26) * (0.8 + r() * 0.4))); } });
for (let l = 1; l <= 8; l++) R(795 + l, 'composter_' + l, { tex: { top: 'composter_top_' + l, side: 'composter_side' }, hardness: 0.6, tool: 'axe', sound: 'wood', ui: 'composter', drop: 605, display: 'Composter', hidden: true, compost: l });

// cake: 7 bites (804 full ... 810 one slice left)
P('cake_top', (px, r) => { fill(px, r, hex('#f4f0f0'), 0.05); for (let k = 0; k < 6; k++) { const x = 2 + (r() * 12) | 0, y = 2 + (r() * 12) | 0; px(x, y, hex('#d02030')); } });
P('cake_side', (px, r) => { for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) px(x, y, y < 6 ? shade(hex('#f4f0f0'), 0.95 + r() * 0.05) : y < 7 ? hex('#d02030') : shade(hex('#c08040'), 0.85 + r() * 0.2)); });
P('cake_bottom', (px, r) => fill(px, r, hex('#a06830'), 0.1));
for (let b = 0; b < 7; b++) R(804 + b, 'cake_' + b, { tex: { top: 'cake_top', side: 'cake_side', bottom: 'cake_bottom' }, shape: 'boxes', boxes: [[1 + b * 2, 0, 1, 15, 8, 15]], hardness: 0.5, sound: 'wool', drop: 0, maxStack: 1, display: 'Cake', hidden: b > 0, cake: b });

// saplings: the eight core woods get their own block; every flora family uses the rooted seedling (819)
// with its family kept in a block entity, and has its own item (1548-1569).
const sapling = (leaf, stem = hex('#6e4b28')) => (px, r) => { for (let y = 9; y < 16; y++) px(7, y, stem); for (let y = 2; y < 11; y++) for (let x = 3; x < 13; x++) if ((x - 7.5) ** 2 + (y - 6) ** 2 < 16 && r() > 0.25) px(x, y, shade(leaf, 0.8 + r() * 0.4)); };
export const CORE_SAPLINGS = [
  // [id, wood, leaf colour, log id, leaves id]
  [811, 'birch', '#80b050', 37, 38], [812, 'pine', '#2e5a3a', 40, 41], [813, 'amberwood', '#d89a30', 137, 138],
  [814, 'duskwood', '#5a4a7a', 140, 141], [815, 'canopy', '#3a8a2a', 143, 144], [816, 'gloam', '#40c0a0', 180, 181],
  [817, 'elder', '#6a8a4a', 182, 183], [818, 'veil', '#a0b8d8', 184, 185],
];
for (const [id, wood, c] of CORE_SAPLINGS) { P(wood + '_sapling', sapling(hex(c))); R(id, wood + '_sapling', { shape: 'cross', hardness: 0, sound: 'grass', anim: 1, saplingOf: wood }); }
P('rooted_seedling', sapling(hex('#5ab04a'), hex('#4a3a2a')));
R(819, 'rooted_seedling', { shape: 'cross', hardness: 0, sound: 'grass', anim: 1, drop: 0, saplingOf: 'flora', display: 'Seedling', hidden: true });

// ---------- item icons ----------
const ITEM_ART = {
  carrot: (px, r) => { for (let k = 0; k < 10; k++) for (let w = -1; w <= 1 - (k > 6 ? 1 : 0); w++) px(4 + k + w, 13 - k + w, shade(hex('#f08a20'), 0.85 + r() * 0.3)); px(13, 2, GREEN); px(14, 3, GREEN); px(12, 1, DGREEN); px(14, 1, GREEN); },
  golden_carrot: (px, r) => { for (let k = 0; k < 10; k++) for (let w = -1; w <= 1 - (k > 6 ? 1 : 0); w++) px(4 + k + w, 13 - k + w, shade(hex('#ffd040'), 0.85 + r() * 0.3)); px(13, 2, hex('#e0b020')); px(14, 3, hex('#fff0a0')); },
  potato: (px, r) => blob(px, r, hex('#d8b060'), 8, 8, 6, 5),
  baked_potato: (px, r) => { blob(px, r, hex('#c08a40'), 8, 8, 6, 5); px(6, 6, hex('#f0e0a0')); px(8, 7, hex('#f0e0a0')); },
  poisonous_potato: (px, r) => { blob(px, r, hex('#a8b060'), 8, 8, 6, 5); px(6, 7, hex('#4a6a20')); px(9, 9, hex('#4a6a20')); },
  beetroot: (px, r) => { blob(px, r, hex('#a02040'), 8, 10, 5, 5); px(8, 3, GREEN); px(7, 4, GREEN); px(9, 4, DGREEN); },
  beetroot_seeds: (px, r) => { for (let k = 0; k < 5; k++) { const x = 4 + (r() * 8) | 0, y = 5 + (r() * 7) | 0; px(x, y, hex('#a06a3a')); px(x + 1, y, hex('#7a4a2a')); } },
  melon_seeds: (px, r) => { for (let k = 0; k < 5; k++) { const x = 4 + (r() * 8) | 0, y = 5 + (r() * 7) | 0; px(x, y, hex('#2a2018')); px(x, y + 1, hex('#4a3a28')); } },
  pumpkin_seeds: (px, r) => { for (let k = 0; k < 5; k++) { const x = 4 + (r() * 8) | 0, y = 5 + (r() * 7) | 0; px(x, y, hex('#f0e0b0')); px(x, y + 1, hex('#d8c890')); } },
  melon_slice: (px, r) => { for (let y = 4; y < 14; y++) for (let x = 2; x < 14; x++) { const d = Math.hypot(x - 8, y - 4); if (d < 9 && y > 4) px(x, y, d > 7.6 ? hex('#3a8a2a') : d > 6.8 ? hex('#e8f0c0') : shade(hex('#e83a40'), 0.9 + r() * 0.2)); } px(6, 7, DARK); px(9, 8, DARK); },
  bramble_berries: (px) => { for (const [x, y] of [[6, 6], [9, 7], [7, 9], [10, 10], [5, 10]]) { px(x, y, hex('#c02040')); px(x + 1, y, hex('#e04060')); px(x, y + 1, hex('#a01830')); } px(8, 3, DGREEN); px(8, 4, DGREEN); },
  cocoa_beans: (px, r) => { blob(px, r, hex('#6a3a1a'), 6, 9, 3, 4); blob(px, r, hex('#7a4420'), 10, 7, 3, 4); },
  cookie: (px, r) => { blob(px, r, hex('#c88a40'), 8, 8, 6, 6, false); for (const [x, y] of [[6, 6], [9, 8], [7, 10], [10, 5]]) px(x, y, hex('#4a2a10')); },
  pumpkin_pie: (px, r) => { blob(px, r, hex('#d07a20'), 8, 9, 7, 5, false); for (let x = 1; x < 16; x++) px(x, 6, hex('#f0c080')); },
  bowl: (px) => { for (let y = 8; y < 13; y++) for (let x = 2 + (y - 8); x < 14 - (y - 8); x++) px(x, y, shade(OAK, y === 8 ? 1.2 : 0.9)); },
  sugar: (px, r) => { for (let k = 0; k < 24; k++) px(4 + r() * 8, 8 + r() * 5, WHITE); },
  cinder_bulb: (px, r) => { blob(px, r, hex('#e05020'), 8, 9, 5, 5); px(8, 3, hex('#ffb040')); px(8, 4, hex('#ff8030')); },
  dried_kelp: (px, r) => { for (let y = 3; y < 14; y++) for (let x = 6; x < 10; x++) px(x + Math.round(Math.sin(y) * 0.6), y, shade(hex('#3a4a2a'), 0.8 + r() * 0.3)); },
  raw_beef: (px, r) => { blob(px, r, hex('#c03a3a'), 8, 8, 6, 5); for (let x = 4; x < 12; x++) px(x, 9, hex('#f0d0d0')); },
  steak: (px, r) => { blob(px, r, hex('#7a4020'), 8, 8, 6, 5); for (let x = 4; x < 12; x++) px(x, 9, hex('#c0a070')); },
  raw_rabbit: (px, r) => blob(px, r, hex('#e8a0a0'), 8, 9, 5, 4),
  cooked_rabbit: (px, r) => blob(px, r, hex('#b07040'), 8, 9, 5, 4),
  rabbit_hide: (px, r) => blob(px, r, hex('#b08a60'), 8, 8, 5, 6, false),
  rabbit_foot: (px, r) => { blob(px, r, hex('#c8a070'), 8, 10, 3, 4); for (let y = 3; y < 7; y++) px(8, y, hex('#a07a50')); },
  spiral_shell: (px, r) => { for (let t = 0; t < 18; t += 0.2) { const rr = t * 0.35; px(8 + Math.cos(t) * rr, 8 + Math.sin(t) * rr, shade(hex('#f0d8c0'), 0.8 + (t % 2) * 0.15)); } },
  bone_meal: (px, r) => { for (let k = 0; k < 30; k++) px(3 + r() * 10, 7 + r() * 7, shade(WHITE, 0.85 + r() * 0.15)); },
  shears: (px) => { for (let k = 0; k < 7; k++) { px(3 + k, 3 + k, hex('#c0c0c8')); px(12 - k, 3 + k, hex('#a0a0a8')); } for (const [x, y] of [[10, 10], [11, 11], [5, 10], [4, 11]]) px(x, y, hex('#6a3a1a')); },
  milk_bucket: (px) => { for (let y = 4; y < 14; y++) for (let x = 3 + (y > 10 ? 1 : 0); x < 13 - (y > 10 ? 1 : 0); x++) px(x, y, y < 6 ? WHITE : hex('#8a8a92')); },
  egg: (px, r) => blob(px, r, hex('#f0dcc0'), 8, 9, 4, 5),
  lead: (px) => { for (let t = 0; t < 6.28 * 1.5; t += 0.1) px(8 + Math.cos(t) * (3 + t * 0.3), 8 + Math.sin(t) * (3 + t * 0.3), hex('#a08050')); },
  fishing_rod: (px) => { for (let k = 0; k < 12; k++) px(2 + k, 14 - k, hex('#6a4a2a')); for (let y = 3; y < 13; y++) px(13, y, [220, 220, 220, 255]); px(13, 13, hex('#c02020')); },
};
const fish = (body, fin) => (px, r) => { blob(px, r, body, 7, 8, 5, 3); px(13, 6, fin); px(13, 10, fin); px(12, 7, fin); px(12, 9, fin); px(13, 8, fin); px(4, 7, DARK); };
const FISH_COL = { silverfin: ['#a8b8c8', '#7a8a9a'], rosefin: ['#e07a6a', '#a04a3a'], glassfish: ['#f0e060', '#40a0e0'], spinepuff: ['#e8c050', '#6a8a30'] };
for (const [n, [b, f]] of Object.entries(FISH_COL)) {
  ITEM_ART[n] = fish(hex(b), hex(f));
  ITEM_ART['cooked_' + n] = fish(shade(hex(b), 0.6), shade(hex(f), 0.6));
  ITEM_ART[n + '_bucket'] = (px, r) => { for (let y = 4; y < 14; y++) for (let x = 3 + (y > 10 ? 1 : 0); x < 13 - (y > 10 ? 1 : 0); x++) px(x, y, y < 6 ? hex('#3a6ad0') : hex('#8a8a92')); px(7, 8, hex(b)); px(8, 8, hex(b)); px(9, 8, hex(f)); };
}
const stew = c => (px, r) => { ITEM_ART.bowl(px, r); for (let x = 4; x < 12; x++) px(x, 8, shade(hex(c), 0.9 + r() * 0.2)); for (let x = 5; x < 11; x++) px(x, 7, shade(hex(c), 1.1)); };
ITEM_ART.beetroot_soup = stew('#a02040'); ITEM_ART.mushroom_stew = stew('#c09060'); ITEM_ART.rabbit_stew = stew('#a06a30');
for (const [n, f] of Object.entries(ITEM_ART)) P('item_' + n, f);

// ---------- items ----------
// food: hunger points; sat: saturation modifier (saturation gain = food * sat * 2, the genre's rule)
I(1500, 'carrot', { food: 3, sat: 0.6, plants: 760 });
I(1501, 'potato', { food: 1, sat: 0.3, plants: 764 });
I(1502, 'baked_potato', { food: 5, sat: 0.6 });
I(1503, 'poisonous_potato', { food: 2, sat: 0.3, poison: [['poison', 1, 100, 0.6]] });
I(1504, 'beetroot', { food: 1, sat: 0.6 });
I(1505, 'beetroot_seeds', { plants: 768 });
I(1506, 'beetroot_soup', { food: 6, sat: 0.6, maxStack: 1, bowl: true });
I(1507, 'melon_slice', { food: 2, sat: 0.3 });
I(1508, 'melon_seeds', { plants: 772 });
I(1509, 'pumpkin_seeds', { plants: 776 });
I(1510, 'pumpkin_pie', { food: 8, sat: 0.3 });
I(1511, 'bramble_berries', { food: 2, sat: 0.1, plants: 781, display: 'Bramble Berries' });
I(1512, 'cocoa_beans', { plants: 785 });
I(1513, 'cookie', { food: 2, sat: 0.1 });
I(1514, 'bowl');
I(1515, 'mushroom_stew', { food: 6, sat: 0.6, maxStack: 1, bowl: true });
I(1516, 'rabbit_stew', { food: 10, sat: 0.6, maxStack: 1, bowl: true });
// 1517 spare (honey bottle is WP7's 1753; install() adds its saturation and poison cure)
I(1518, 'cinder_bulb', { plants: 788 });
I(1519, 'dried_kelp', { food: 1, sat: 0.3, fastEat: true });
I(1520, 'golden_carrot', { food: 6, sat: 1.2 });
I(1521, 'raw_beef', { food: 3, sat: 0.3, meat: true });
I(1522, 'steak', { food: 8, sat: 0.8, meat: true });
I(1523, 'raw_rabbit', { food: 3, sat: 0.3, meat: true });
I(1524, 'cooked_rabbit', { food: 5, sat: 0.6, meat: true });
I(1525, 'silverfin', { food: 2, sat: 0.1, fish: true });
I(1526, 'cooked_silverfin', { food: 5, sat: 0.6 });
I(1527, 'rosefin', { food: 2, sat: 0.1, fish: true });
I(1528, 'cooked_rosefin', { food: 6, sat: 0.8 });
I(1529, 'glassfish', { food: 1, sat: 0.1 });
I(1530, 'spinepuff', { food: 1, sat: 0.1, poison: [['poison', 2, 1200, 1], ['hunger', 3, 300, 1]] });
I(1531, 'bone_meal');
I(1532, 'shears', { durability: 238, tool: 'shears' });
I(1533, 'milk_bucket', { maxStack: 1 });
I(1534, 'egg', { maxStack: 16 });
I(1535, 'lead');
I(1536, 'fishing_rod', { durability: 64 });
I(1537, 'silverfin_bucket', { maxStack: 1, fishMob: 'silverfin' });
I(1538, 'rosefin_bucket', { maxStack: 1, fishMob: 'rosefin' });
I(1539, 'glassfish_bucket', { maxStack: 1, fishMob: 'glassfish' });
I(1540, 'spinepuff_bucket', { maxStack: 1, fishMob: 'spinepuff' });
I(1541, 'sugar');
I(1542, 'rabbit_hide');
I(1543, 'rabbit_foot');
I(1544, 'spiral_shell', { display: 'Spiral Shell' });
// 1545-1547 spare
export const FLORA_SAPLING_BASE = 1548;
FAMILY_DEFS.slice(0, 22).forEach((f, i) => {
  P('item_' + f.name + '_sapling', sapling(hex('#' + [0, 1, 2].map(k => Math.round(80 + 120 * Math.abs(Math.sin((i + 1) * (k + 2)))).toString(16).padStart(2, '0')).join(''))));
  I(FLORA_SAPLING_BASE + i, f.name + '_sapling', { floraSapling: f.name });
});

// behaviour (node-safe; no three.js, no document). The imports are hoisted, so the modules only define
// functions and systems at load; install() attaches handlers once the ids above exist.
import { install as installFarming } from '../farming.js';
import { install as installAnimals } from '../animals.js';
import { install as installFishing } from '../fishing.js';
installFarming(); installAnimals(); installFishing();
