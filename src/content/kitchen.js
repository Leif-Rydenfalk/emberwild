// Kitchen content (blocks 256-299, items 1800-1999): pots, stove, cutting board, knives, skillet, new crops,
// rich soil, rope, feasts and the dynamic pot foods. Pure data plus painters in a fixed order (the worker
// imports this too); behaviour lives in src/kitchen/*.js and is attached by install().
import { registerBlock as R, registerItem as I } from '../blocks.js';
import { addPainter } from '../textures.js';
import { bowlPainter } from '../kitchen/paint.js';
import { DISH_ART, BOWL_FILL, FOOD_ART, cropArt } from '../kitchen/dishart.js';
import { POT_RECIPES, FEASTS, KNIVES, feastBase } from '../kitchen/recipes.js';
import { feastBoxes } from '../kitchen/orchard.js';
import { registerLarder, orchardFeastArt } from '../kitchen/larderblocks.js';

const hex = h => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16), 255];
const shade = (c, f) => [Math.min(255, c[0] * f), Math.min(255, c[1] * f), Math.min(255, c[2] * f), c[3] ?? 255];
function paint(fn) { return (img, r) => { const px = (x, y, c) => { x |= 0; y |= 0; if (x < 0 || y < 0 || x > 15 || y > 15) return; const i = (y * 16 + x) * 4; img[i] = c[0]; img[i + 1] = c[1]; img[i + 2] = c[2]; img[i + 3] = c[3] ?? 255; }; for (let i = 0; i < img.length; i++) img[i] = 0; fn(px, r); }; }
const P = (name, fn) => addPainter(name, paint(fn));
const fill = (px, r, c, v = 0.12) => { for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) px(x, y, shade(c, 1 - v + r() * v * 2)); };
const blob = (px, r, c, cx, cy, rx, ry) => { for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { const d = ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2; if (d < 1) px(x, y, shade(c, 0.8 + r() * 0.2 + (x < cx && y < cy ? 0.2 : 0) - (d > 0.7 ? 0.2 : 0))); } };
const OAK = hex('#a87a44'), DOAK = hex('#6a4a2a'), IRON = hex('#8a8a92'), DIRON = hex('#4a4a52'), BRICK = hex('#9a4a32'), GREEN = hex('#4aa83a'), DGREEN = hex('#2f7a2a');

// ---------------------------------------------------------------- block painters
P('kpot_wood_side', (px, r) => { for (let y = 7; y < 16; y++) for (let x = 3; x < 13; x++) px(x, y, shade(x % 3 === 0 ? DOAK : OAK, 0.8 + r() * 0.3 - (y === 7 ? -0.2 : 0))); for (let x = 3; x < 13; x++) { px(x, 9, DOAK); px(x, 14, DOAK); } });
P('kpot_wood_top', (px, r) => { for (let y = 3; y < 13; y++) for (let x = 3; x < 13; x++) { const rim = x === 3 || x === 12 || y === 3 || y === 12; px(x, y, rim ? shade(OAK, 1.1) : shade(hex('#3a2a1a'), 0.8 + r() * 0.3)); } });
P('kpot_metal_side', (px, r) => { for (let y = 6; y < 16; y++) for (let x = 2; x < 14; x++) px(x, y, shade(IRON, 0.75 + r() * 0.2 + (x < 5 ? 0.15 : 0))); for (let x = 1; x < 15; x++) px(x, 6, shade(IRON, 1.2)); px(0, 8, DIRON); px(15, 8, DIRON); px(1, 8, DIRON); px(14, 8, DIRON); });
P('kpot_metal_top', (px, r) => { for (let y = 2; y < 14; y++) for (let x = 2; x < 14; x++) { const rim = x === 2 || x === 13 || y === 2 || y === 13; px(x, y, rim ? shade(IRON, 1.15) : shade(DIRON, 0.7 + r() * 0.2)); } });
P('kstove_side', (px, r) => { fill(px, r, BRICK, 0.12); for (let y = 0; y < 16; y += 4) for (let x = 0; x < 16; x++) px(x, y, hex('#c8b8a8')); for (let y = 0; y < 16; y++) px(((y >> 2) % 2) * 8, y, hex('#c8b8a8')); });
P('kstove_top', (px, r) => { fill(px, r, DIRON, 0.1); for (const [cx, cy] of [[4, 4], [11, 4], [4, 11], [11, 11]]) for (let a = 0; a < 6.3; a += 0.4) px(cx + Math.cos(a) * 2.5, cy + Math.sin(a) * 2.5, IRON); });
P('kstove_front', (px, r) => { fill(px, r, BRICK, 0.12); for (let y = 8; y < 14; y++) for (let x = 3; x < 13; x++) px(x, y, hex('#1a1612')); for (let x = 0; x < 16; x++) px(x, 0, IRON); });
P('kstove_front_lit', (px, r) => { fill(px, r, BRICK, 0.12); for (let y = 8; y < 14; y++) for (let x = 3; x < 13; x++) px(x, y, shade(hex('#ff7a20'), 0.7 + r() * 0.6)); for (let x = 0; x < 16; x++) px(x, 0, IRON); });
P('kboard_top', (px, r) => { for (let y = 3; y < 13; y++) for (let x = 2; x < 14; x++) px(x, y, shade(hex('#c89a60'), 0.85 + r() * 0.2 - (y % 4 === 0 ? 0.08 : 0))); for (let x = 5; x < 9; x++) px(x, 7, hex('#8a6a40')); });
P('kboard_side', (px, r) => { for (let y = 14; y < 16; y++) for (let x = 2; x < 14; x++) px(x, y, shade(hex('#a87a44'), 0.85 + r() * 0.2)); });
P('rich_soil', (px, r) => { fill(px, r, hex('#3a2416'), 0.2); for (let k = 0; k < 10; k++) px(r() * 16, r() * 16, hex('#6a4a2a')); for (let k = 0; k < 4; k++) px(r() * 16, r() * 16, hex('#5a7a3a')); });
P('rich_farmland', (px, r) => { for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) px(x, y, shade(y % 4 === 0 ? hex('#1a100a') : hex('#3a2416'), 0.85 + r() * 0.25)); });
P('organic_compost', (px, r) => { fill(px, r, hex('#4a3a24'), 0.2); for (let k = 0; k < 14; k++) px(r() * 16, r() * 16, k % 2 ? hex('#c8b060') : hex('#6a5a30')); });
P('krope', (px, r) => { for (let y = 0; y < 16; y++) { px(7, y, shade(hex('#c8a870'), (y % 3 === 0 ? 0.75 : 1) + r() * 0.1)); px(8, y, shade(hex('#a88850'), (y % 3 === 1 ? 0.75 : 1))); } });
export const KITCHEN_CROPS = [
  // [base id, kind name, seed/plant item, mature drop, leaf, fruit, art kind]
  [265, 'tomatoes', 'tomato_seeds', 'tomato', hex('#4a9a3a'), hex('#e03a28'), 'bush'],
  [269, 'onions', 'onion', 'onion', hex('#5ab84a'), hex('#e8d8a0'), 'bulb'],
  [273, 'cabbages', 'cabbage_seeds', 'cabbage', hex('#6ab050'), hex('#8ad060'), 'head'],
  [277, 'rice', 'rice', 'rice_panicle', hex('#7ac060'), hex('#e0d090'), 'grain'],
];
for (const [base, name, , , leaf, fruit, kind] of KITCHEN_CROPS) for (let s = 0; s < 4; s++) P(`k${name}_${s}`, cropArt(s, leaf, fruit, kind));
const FEAST_COL = { roast_feast: ['#b0683a', '#e0c070'], stuffed_pumpkin: ['#e08a20', '#8a6a40'], apple_pie: ['#d0a050', '#c03a30'], berry_pie: ['#f0e8d8', '#c02040'] };
for (const f of FEASTS) {
  if (f.look) { for (let s = 0; s < 4; s++) { const a = orchardFeastArt(f, s); P(`kfeast_${f.name}_${s}_top`, a.top); P(`kfeast_${f.name}_${s}_side`, a.side); } continue; }
  const [a, b] = FEAST_COL[f.name] || f.col;
  P('kfeast_' + f.name + '_top', (px, r) => { for (let y = 1; y < 15; y++) for (let x = 1; x < 15; x++) { const d = Math.hypot(x - 7.5, y - 7.5); if (d < 6.8) px(x, y, shade(d < 4 ? hex(b) : hex(a), 0.8 + r() * 0.35)); else if (d < 7.5) px(x, y, hex('#e8e4dc')); } });
  P('kfeast_' + f.name + '_side', (px, r) => { for (let y = 10; y < 16; y++) for (let x = 1; x < 15; x++) px(x, y, y > 13 ? hex('#e8e4dc') : shade(hex(a), 0.75 + r() * 0.3)); });
}

// ---------------------------------------------------------------- blocks (256-299)
const noLog = { waterlog: false };
R(256, 'wooden_pot', { ...noLog, tex: { top: 'kpot_wood_top', side: 'kpot_wood_side', bottom: 'oak_planks' }, shape: 'boxes', boxes: [[3, 0, 3, 13, 9, 13]], hardness: 1, tool: 'axe', sound: 'wood', ui: 'kitchen_pot', potKind: 'wood', display: 'Wooden Pot' });
R(257, 'cooking_pot', { ...noLog, tex: { top: 'kpot_metal_top', side: 'kpot_metal_side', bottom: 'kpot_metal_top' }, shape: 'boxes', boxes: [[2, 0, 2, 14, 10, 14]], hardness: 2, tool: 'pick', sound: 'stone', ui: 'kitchen_pot', potKind: 'metal', display: 'Cooking Pot' });
R(258, 'stove', { ...noLog, tex: { top: 'kstove_top', side: 'kstove_side', front: 'kstove_front' }, hardness: 3, tool: 'pick', ui: 'kitchen_stove', heat: 0, display: 'Stove' });
R(259, 'stove_lit', { ...noLog, tex: { top: 'kstove_top', side: 'kstove_side', front: 'kstove_front_lit' }, hardness: 3, tool: 'pick', ui: 'kitchen_stove', heat: 1.3, light: 13, drop: 258, display: 'Stove', hidden: true });
R(260, 'cutting_board', { ...noLog, tex: { top: 'kboard_top', side: 'kboard_side', bottom: 'kboard_top' }, shape: 'boxes', boxes: [[2, 0, 3, 14, 1, 13]], hardness: 0.6, tool: 'axe', sound: 'wood', ui: 'kitchen_board', display: 'Cutting Board' });
R(261, 'rich_soil', { hardness: 0.6, tool: 'shovel', sound: 'gravel', display: 'Rich Soil' });
R(262, 'rich_farmland', { tex: { top: 'rich_farmland', bottom: 'rich_soil', side: 'rich_soil' }, shape: 'boxes', boxes: [[0, 0, 0, 16, 15, 16]], opaque: true, filter: 15, hardness: 0.6, tool: 'shovel', sound: 'gravel', drop: 261, display: 'Rich Farmland', richSoil: true, hidden: true });
R(263, 'organic_compost', { hardness: 0.8, tool: 'shovel', sound: 'gravel', display: 'Organic Compost' });
R(264, 'rope', { ...noLog, tex: 'krope', shape: 'boxes', boxes: [[7, 0, 7, 9, 16, 9]], solid: false, climb: true, hardness: 0.2, sound: 'wool', icon: 'item_rope', icon2d: true, display: 'Rope' });
for (const [base, name, seed, , , , kind] of KITCHEN_CROPS) for (let s = 0; s < 4; s++) {
  const m = s === 3;
  R(base + s, `${name}_${s}`, { shape: 'cross', hardness: 0, sound: 'grass', tex: `k${name}_${s}`, crop: s, anim: 1, display: name[0].toUpperCase() + name.slice(1), hidden: s > 0, kitchenCrop: name, kcKind: kind, kcSeed: seed });
}
FEASTS.forEach((f, fi) => {
  for (let s = 0; s < 4; s++) R(feastBase(fi) + s, `${f.name}_${s}`, { ...noLog, tex: ((k) => ({ top: k + '_top', side: k + '_side', bottom: k + '_side' }))(f.look ? `kfeast_${f.name}_${s}` : 'kfeast_' + f.name), shape: 'boxes', boxes: feastBoxes(f, s) || [[1, 0, 1 + s * 3, 15, 8, 15]], ...(f.look ? { opaque: false } : {}), hardness: 0.5, sound: 'wool', drop: s === 0 ? feastBase(fi) : 0, maxStack: 1, orient: false, ui: 'kitchen_feast', feast: fi, feastStage: s, display: f.name.split('_').map(w => w[0].toUpperCase() + w.slice(1)).join(' '), hidden: s > 0 });
});
// ---------------------------------------------------------------- item painters
const ART = {
  straw: (px, r) => { for (let k = 0; k < 9; k++) for (let y = 3; y < 14; y++) if (r() > 0.15) px(4 + k + (y > 8 ? 1 : 0), y, shade(hex('#e0c870'), 0.8 + r() * 0.3)); for (let x = 4; x < 13; x++) px(x, 9, hex('#a08040')); },
  cabbage: (px, r) => { blob(px, r, hex('#8ad060'), 8, 9, 6, 5); for (let y = 5; y < 14; y++) px(8, y, hex('#d8f0b0')); },
  cabbage_leaf: (px, r) => { for (let y = 3; y < 14; y++) for (let x = 3; x < 13; x++) if (Math.hypot(x - 8, (y - 8) * 0.8) < 5) px(x, y, shade(hex('#8ad060'), 0.8 + r() * 0.3)); for (let y = 4; y < 14; y++) px(8, y, hex('#d8f0b0')); },
  cabbage_seeds: (px, r) => { for (let k = 0; k < 6; k++) { const x = 4 + (r() * 8) | 0, y = 5 + (r() * 7) | 0; px(x, y, hex('#5a6a2a')); } },
  tomato: (px, r) => { blob(px, r, hex('#e03a28'), 8, 9, 5, 5); px(8, 3, GREEN); px(7, 4, DGREEN); px(9, 4, DGREEN); },
  tomato_seeds: (px, r) => { for (let k = 0; k < 6; k++) { const x = 4 + (r() * 8) | 0, y = 5 + (r() * 7) | 0; px(x, y, hex('#e8d090')); } },
  onion: (px, r) => { blob(px, r, hex('#d8b878'), 8, 10, 5, 4.5); for (let y = 2; y < 6; y++) px(8, y, GREEN); },
  rice: (px, r) => { for (let k = 0; k < 14; k++) px(4 + r() * 8, 6 + r() * 7, shade(hex('#f0ecdc'), 0.85 + r() * 0.15)); },
  rice_panicle: (px, r) => { for (let y = 2; y < 15; y++) px(6 + (y > 8 ? 1 : 0), y, hex('#a0a050')); for (let k = 0; k < 10; k++) px(7 + r() * 4, 2 + r() * 7, hex('#e0d090')); },
  minced_beef: (px, r) => { for (let k = 0; k < 40; k++) px(4 + r() * 8, 5 + r() * 7, shade(hex('#c04a40'), 0.7 + r() * 0.5)); },
  beef_patty: (px, r) => blob(px, r, hex('#6a3a1e'), 8, 9, 6, 4),
  bacon: (px, r) => { for (let x = 2; x < 14; x++) for (let y = 6; y < 11; y++) px(x, y + Math.round(Math.sin(x * 0.8)), y % 2 ? hex('#e8b0a0') : hex('#c04a40')); },
  cooked_bacon: (px, r) => { for (let x = 2; x < 14; x++) for (let y = 6; y < 11; y++) px(x, y + Math.round(Math.sin(x * 0.8)), y % 2 ? hex('#c89060') : hex('#7a3020')); },
  ham: (px, r) => { blob(px, r, hex('#d06a5a'), 7, 8, 5, 5); for (let k = 0; k < 4; k++) px(12 + k * 0.5, 11 + k, hex('#f0e8d8')); },
  smoked_ham: (px, r) => { blob(px, r, hex('#8a4024'), 7, 8, 5, 5); for (let k = 0; k < 4; k++) px(12 + k * 0.5, 11 + k, hex('#f0e8d8')); },
  chicken_cuts: (px, r) => { blob(px, r, hex('#f0c0b0'), 6, 7, 3, 3); blob(px, r, hex('#e8b0a0'), 10, 10, 3, 3); },
  cooked_chicken_cuts: (px, r) => { blob(px, r, hex('#c08040'), 6, 7, 3, 3); blob(px, r, hex('#b07038'), 10, 10, 3, 3); },
  fish_slice: (px, r) => { for (let x = 3; x < 13; x++) for (let y = 6; y < 11; y++) px(x, y, (x + y) % 4 ? hex('#f0a080') : hex('#f8d0c0')); },
  cooked_fish_slice: (px, r) => { for (let x = 3; x < 13; x++) for (let y = 6; y < 11; y++) px(x, y, (x + y) % 4 ? hex('#d8a070') : hex('#f0d8b0')); },
  pumpkin_slice: (px, r) => { for (let y = 4; y < 13; y++) for (let x = 3; x < 13 - (y - 4) / 2; x++) px(x, y, y === 4 ? hex('#a06010') : shade(hex('#f0a030'), 0.85 + r() * 0.2)); },
  fried_egg: (px, r) => { blob(px, r, hex('#f8f4ec'), 8, 8, 6, 5); blob(px, r, hex('#f0b020'), 8, 8, 2.2, 2); },
  raw_pasta: (px, r) => { for (let k = 0; k < 5; k++) for (let x = 3; x < 13; x++) px(x, 4 + k * 2 + Math.round(Math.sin(x + k)), hex('#f0dca0')); },
  dough: (px, r) => blob(px, r, hex('#f0e0c0'), 8, 9, 6, 4.5),
  pie_crust: (px, r) => { for (let y = 5; y < 12; y++) for (let x = 2; x < 14; x++) if (Math.hypot(x - 7.5, (y - 8.5) * 1.6) < 6.3) px(x, y, shade(Math.hypot(x - 7.5, (y - 8.5) * 1.6) > 4.8 ? hex('#d8a860') : hex('#f0d8a0'), 0.85 + r() * 0.2)); },
  wooden_spoon: (px) => { for (let k = 0; k < 9; k++) px(3 + k, 13 - k, hex('#a87a44')); blob(px, () => 0.5, hex('#c89a60'), 12.5, 3.5, 2, 2); },
  skillet: (px) => { for (let y = 6; y < 12; y++) for (let x = 2; x < 10; x++) if (Math.hypot(x - 5.5, y - 8.5) < 3.8) px(x, y, Math.hypot(x - 5.5, y - 8.5) > 3 ? hex('#5a5a62') : hex('#2a2a30')); for (let x = 9; x < 15; x++) px(x, 8, hex('#6a4a2a')); },
  rope: (px) => { for (let t = 0; t < 12.5; t += 0.15) px(8 + Math.cos(t) * (2 + t * 0.4), 8 + Math.sin(t) * (2 + t * 0.4), hex('#c8a870')); },
};
const KNIFE_COL = { flint_knife: '#4a4a52', iron_knife: '#d8d8e0', gold_knife: '#f0d040', skycrystal_knife: '#60e0f0' };
for (const [n, c] of Object.entries(KNIFE_COL)) ART[n] = (px) => { for (let k = 0; k < 7; k++) { px(7 + k, 8 - k, hex(c)); px(8 + k, 8 - k, shade(hex(c), 0.8)); } for (let k = 0; k < 5; k++) px(2 + k, 13 - k, hex('#6a4a2a')); };
Object.assign(ART, FOOD_ART);   // remade, more edible art wins over the first drafts
for (const [n, f] of Object.entries(ART)) P('item_' + n, f);
// every pot food shares the rough bowl; the stack's own tint and (with the ui hook) its own icon do the rest
export const POT_FOODS = ['slush', 'stew', 'soup', 'broth', 'porridge', 'mash', 'char'];
export const DRY_ART = new Set(Object.keys(DISH_ART));   // dishes with their own plated icon (the stack tint/bowl icon is skipped)
for (const [n, f] of Object.entries(DISH_ART)) P('item_' + n, f);
const potFoodNames = [...POT_FOODS.map(n => 'kitchen_' + n), ...POT_RECIPES.filter(r => !r.menu).map(r => r.key), ...FEASTS.filter(f => !f.menu).map(f => f.portion)];   // the menu paints its own (src/kitchen/menureg.js)
for (const n of potFoodNames) if (!DRY_ART.has(n)) addPainter('item_' + n, bowlPainter(BOWL_FILL[n]));

// placed single-serve dishes (30260+): one plate block per plated dish; a block entity keeps the stack (profile included)
export const PLATED_DISHES = [...POT_RECIPES.filter(r => !r.menu && DRY_ART.has(r.key)).map(r => r.key), ...FEASTS.filter(f => !f.menu && DRY_ART.has(f.portion)).map(f => f.portion)];
PLATED_DISHES.forEach((n, i) => R(30260 + i, 'placed_' + n, { ...noLog, orient: false, tex: { top: 'item_' + n, side: 'kboard_side', bottom: 'kboard_side' }, shape: 'boxes', boxes: [[2, 0, 2, 14, 3, 14]], hardness: 0.3, sound: 'wool', drop: 0, ui: 'kitchen_plate', placedDish: n, hidden: true, display: 'Served ' + n.replace(/_/g, ' ') }));

// ---------------------------------------------------------------- items (1800-1999)
KNIVES.forEach(([n, , dur, dmg, bonus], i) => I(1800 + i, n, { durability: dur, damage: dmg, knife: true, knifeBonus: bonus, tool: 'knife' }));
I(1804, 'skillet', { durability: 500, damage: 4, display: 'Skillet' });
I(1805, 'straw');
I(1806, 'cabbage', { food: 2, sat: 0.4 });
I(1807, 'cabbage_leaf', { food: 1, sat: 0.4, display: 'Cabbage Leaf' });
I(1808, 'cabbage_seeds', { kitchenPlants: 273 });
I(1809, 'tomato', { food: 1, sat: 0.3 });
I(1810, 'tomato_seeds', { kitchenPlants: 265 });
I(1811, 'onion', { food: 1, sat: 0.3, kitchenPlants: 269 });
I(1812, 'rice', { kitchenPlants: 277 });
I(1813, 'rice_panicle', { display: 'Rice Panicle' });
I(1814, 'minced_beef', { food: 2, sat: 0.3, meat: true });
I(1815, 'beef_patty', { food: 4, sat: 0.8, meat: true });
I(1816, 'bacon', { food: 2, sat: 0.3, meat: true });
I(1817, 'cooked_bacon', { food: 4, sat: 0.8, meat: true });
I(1818, 'ham', { food: 5, sat: 0.3, meat: true });
I(1819, 'smoked_ham', { food: 10, sat: 0.8, meat: true });
I(1820, 'chicken_cuts', { food: 1, sat: 0.3, meat: true, poison: [['hunger', 1, 300, 0.3]] });
I(1821, 'cooked_chicken_cuts', { food: 3, sat: 0.6, meat: true });
I(1822, 'fish_slice', { food: 1, sat: 0.1, fish: true });
I(1823, 'cooked_fish_slice', { food: 3, sat: 0.6 });
I(1824, 'pumpkin_slice', { food: 3, sat: 0.3 });
I(1825, 'fried_egg', { food: 4, sat: 0.4 });
I(1826, 'raw_pasta');
I(1827, 'dough');
I(1828, 'pie_crust', { food: 2, sat: 0.2 });
I(1873, 'bun', { food: 4, sat: 0.4 });
I(1874, 'cheese', { food: 3, sat: 0.5 });
I(1875, 'wheat_flour', { display: 'Wheat Flour' });
I(1829, 'wooden_spoon', { durability: 64, display: 'Wooden Spoon' });
// dynamic pot foods: generic real words; the profile on the stack decides everything else
const FOOD = { maxStack: 1, kitchenFood: true, servedIn: 'bowl' };
const PLATED = n => DRY_ART.has(n) ? { plated: true } : {};
POT_FOODS.forEach((n, i) => I(1840 + i, 'kitchen_' + n, { ...FOOD, display: n[0].toUpperCase() + n.slice(1) }));
POT_RECIPES.forEach((r, i) => r.menu || I(i < 13 ? 1860 + i : 1900 + i - 13, r.key, { ...FOOD, servedIn: r.container === null ? null : 'bowl', maxStack: r.container === null ? 1 : 1, kitchenRecipe: r.key, ...PLATED(r.key), ...(r.dry ? { dry: true } : {}) }));
FEASTS.forEach((f, i) => f.menu || I(i < 4 ? 1890 + i : 1960 + i - 4, f.portion, { ...FOOD, servedIn: f.container ? 'bowl' : null, feastPortion: f.name, ...PLATED(f.portion) }));
export const KITCHEN_IDS = { blocks: [256, 299], items: [1800, 1999] };

// behaviour (node-safe): handlers, block entities, systems, screens
import { install } from '../kitchen/install.js';
import { registerMenu } from '../kitchen/menureg.js';
registerMenu();   // the pantry and the menu (blocks 36000-36259, items 36400-36839)
registerLarder();   // crates, cupboards, mat, net, tomato rope, orchard slices (37040-37299)
install();
