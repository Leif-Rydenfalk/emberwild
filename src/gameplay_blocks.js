// Workstations, trading and upgrade blocks/items (ids 600-649 blocks, 1400-1449 items).
// Imported by structures.js (so the worker knows them) and by main.js; registration order is fixed.
import { registerBlock as R, registerItem as I, BY_NAME } from './blocks.js';
import { addPainter } from './textures.js';
import './content/index.js';

const hex = h => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16), 255];
const shade = (c, f) => [Math.min(255, c[0] * f), Math.min(255, c[1] * f), Math.min(255, c[2] * f), c[3] ?? 255];
function paint(fn) { return (img, r) => { const px = (x, y, c) => { if (x < 0 || y < 0 || x > 15 || y > 15) return; const i = (y * 16 + x) * 4; img[i] = c[0]; img[i + 1] = c[1]; img[i + 2] = c[2]; img[i + 3] = c[3] ?? 255; }; for (let i = 0; i < img.length; i++) img[i] = 0; fn(px, r); }; }
const fill = (px, r, c, v = 0.12) => { for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) px(x, y, shade(c, 1 - v + r() * v * 2)); };
const frame = (px, c) => { for (let k = 0; k < 16; k++) { px(k, 0, c); px(k, 15, c); px(0, k, c); px(15, k, c); } };
const IRON = hex('#5a5a66'), OAK = hex('#a87a44'), DARK = hex('#3a2a1a');

const P = {
  anvil_top: paint((px, r) => { fill(px, r, IRON, 0.08); for (let x = 2; x < 14; x++) px(x, 7, shade(IRON, 1.4)); }),
  anvil_side: paint((px, r) => { for (let y = 0; y < 16; y++) { const w = y < 5 ? 8 : y < 10 ? 3 : 6; for (let x = 8 - w; x < 8 + w; x++) px(x, y, shade(IRON, 0.85 + r() * 0.25 + (y === 0 ? 0.4 : 0))); } }),
  grindstone_side: paint((px, r) => { for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { const d = Math.hypot(x - 7.5, y - 6.5); if (d < 6.5) px(x, y, shade(hex('#9a9aa0'), 0.8 + r() * 0.3 - (d > 5.5 ? 0.25 : 0))); else if (y > 11 && (x < 4 || x > 11)) px(x, y, shade(OAK, 0.9)); } }),
  smithing_top: paint((px, r) => { fill(px, r, hex('#3a3a44'), 0.15); frame(px, hex('#1a1a20')); for (let x = 4; x < 12; x++) px(x, 8, hex('#c0c0d0')); }),
  smithing_side: paint((px, r) => { fill(px, r, DARK, 0.15); for (let x = 0; x < 16; x++) for (let y = 0; y < 4; y++) px(x, y, shade(hex('#3a3a44'), 0.9 + r() * 0.2)); px(4, 8, hex('#d0d0e0')); px(11, 8, hex('#d0d0e0')); }),
  fletching_top: paint((px, r) => { fill(px, r, hex('#d8c89a'), 0.08); for (let k = 3; k < 13; k++) px(k, 16 - k, hex('#7a5a3a')); px(3, 12, [255, 255, 255, 255]); }),
  fletching_side: paint((px, r) => { fill(px, r, hex('#c8b07a'), 0.1); for (let x = 0; x < 16; x++) px(x, 2, DARK); for (let y = 5; y < 12; y++) px(7, y, hex('#f0f0f0')); }),
  loom_top: paint((px, r) => { fill(px, r, OAK, 0.1); for (let x = 2; x < 14; x += 2) for (let y = 2; y < 14; y++) px(x, y, hex('#e8e0d0')); }),
  loom_side: paint((px, r) => { fill(px, r, OAK, 0.12); for (let y = 3; y < 13; y++) for (let x = 3; x < 13; x++) px(x, y, (x + y) % 2 ? hex('#d04050') : hex('#f0e0c0')); }),
  composter_side: paint((px, r) => { fill(px, r, OAK, 0.12); for (let y = 0; y < 16; y += 4) for (let x = 0; x < 16; x++) px(x, y, shade(OAK, 0.6)); }),
  composter_top: paint((px, r) => { for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) px(x, y, x < 2 || x > 13 || y < 2 || y > 13 ? shade(OAK, 0.8) : shade(hex('#4a3a20'), 0.8 + r() * 0.4)); }),
  cartography_top: paint((px, r) => { fill(px, r, hex('#e8dcb8'), 0.05); for (let k = 0; k < 6; k++) { const x = 3 + (r() * 10) | 0, y = 3 + (r() * 10) | 0; px(x, y, hex('#3a7ac0')); px(x + 1, y, hex('#4ab04a')); } frame(px, DARK); }),
  cartography_side: paint((px, r) => { fill(px, r, hex('#7a5232'), 0.12); for (let x = 3; x < 13; x++) px(x, 6, hex('#e8dcb8')); }),
  lectern_top: paint((px, r) => { fill(px, r, OAK, 0.1); for (let y = 3; y < 13; y++) for (let x = 2; x < 14; x++) px(x, y, x === 7 || x === 8 ? hex('#8a3a2a') : hex('#f0e8d0')); }),
  lectern_side: paint((px, r) => { fill(px, r, OAK, 0.12); for (let y = 0; y < 16; y++) { px(6, y, shade(OAK, 0.6)); px(9, y, shade(OAK, 0.6)); } }),
  barrel_top: paint((px, r) => { fill(px, r, hex('#8a6038'), 0.1); for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) if (Math.hypot(x - 7.5, y - 7.5) > 6.5) px(x, y, shade(IRON, 0.9)); }),
  barrel_side: paint((px, r) => { fill(px, r, hex('#8a6038'), 0.12); for (let x = 0; x < 16; x++) { px(x, 2, IRON); px(x, 13, IRON); } for (let y = 0; y < 16; y++) px(x4(y), y, shade(hex('#8a6038'), 0.7)); }),
  hearth_bell: paint((px, r) => { for (let y = 3; y < 14; y++) { const w = 2 + ((y - 3) * 0.45) | 0; for (let x = 8 - w; x < 8 + w; x++) px(x, y, shade(hex('#f0c030'), 0.8 + r() * 0.3 + (x < 8 - w + 2 ? 0.3 : 0))); } for (let x = 4; x < 12; x++) px(x, 14, hex('#c09020')); px(7, 2, IRON); px(8, 2, IRON); }),
  item_lumen_shard: paint((px, r) => { for (let y = 2; y < 14; y++) { const w = 6 - Math.abs(y - 8) * 0.8; for (let x = Math.round(8 - w); x < Math.round(8 + w); x++) px(x, y, shade(hex('#4af0a0'), 0.75 + r() * 0.3 + (x < 8 ? 0.25 : 0))); } px(6, 5, [255, 255, 255, 255]); }),
  item_enchanted_book: paint((px) => { for (let y = 2; y < 14; y++) for (let x = 2; x < 14; x++) px(x, y, x < 4 ? hex('#5a2a8a') : y === 2 || y === 13 ? hex('#3a1a5a') : hex('#8a3ac0')); for (let k = 5; k < 12; k++) px(k, 7, hex('#ffd870')); }),
  item_name_tag: paint((px) => { for (let y = 5; y < 11; y++) for (let x = 3; x < 14; x++) px(x, y, hex('#e8d8b0')); px(4, 8, DARK); for (let x = 1; x < 4; x++) px(x, 6, hex('#c0c0c0')); }),
  item_netherite_scrap: null,
};
function x4(y) { return (y * 5) % 16; }
for (const [n, f] of Object.entries(P)) if (f) addPainter(n, f);

R(600, 'anvil', { tex: { top: 'anvil_top', side: 'anvil_side', bottom: 'anvil_top' }, shape: 'boxes', boxes: [[2, 0, 2, 14, 4, 14], [5, 4, 4, 11, 10, 12], [0, 10, 3, 16, 16, 13]], hardness: 5, tool: 'pick', ui: 'anvil', gravity: true });
R(601, 'grindstone', { tex: { top: 'oak_planks', side: 'grindstone_side' }, shape: 'boxes', boxes: [[2, 0, 2, 14, 14, 14]], hardness: 2, tool: 'pick', ui: 'grindstone' });
R(602, 'smithing_table', { tex: { top: 'smithing_top', side: 'smithing_side', bottom: 'oak_planks' }, hardness: 2.5, tool: 'axe', sound: 'wood', ui: 'smithing' });
R(603, 'fletching_table', { tex: { top: 'fletching_top', side: 'fletching_side' }, hardness: 2.5, tool: 'axe', sound: 'wood' });
R(604, 'loom', { tex: { top: 'loom_top', side: 'loom_side' }, hardness: 2.5, tool: 'axe', sound: 'wood' });
R(605, 'composter', { tex: { top: 'composter_top', side: 'composter_side' }, hardness: 0.6, tool: 'axe', sound: 'wood', ui: 'composter' });
R(606, 'cartography_table', { tex: { top: 'cartography_top', side: 'cartography_side' }, hardness: 2.5, tool: 'axe', sound: 'wood' });
R(607, 'lectern', { tex: { top: 'lectern_top', side: 'lectern_side', bottom: 'oak_planks' }, shape: 'boxes', boxes: [[0, 0, 0, 16, 2, 16], [5, 2, 5, 11, 12, 11], [0, 12, 0, 16, 15, 16]], hardness: 2.5, tool: 'axe', sound: 'wood', ui: 'lore' });
R(608, 'barrel', { tex: { top: 'barrel_top', side: 'barrel_side' }, hardness: 2.5, tool: 'axe', sound: 'wood', ui: 'chest' });
R(609, 'hearth_bell', { shape: 'boxes', boxes: [[4, 2, 4, 12, 15, 12]], tex: 'hearth_bell', hardness: 5, tool: 'pick', sound: 'glass', ui: 'bell', light: 3 });

addPainter('ash_skull', paint((px, r) => { for (let y = 3; y < 15; y++) for (let x = 2; x < 14; x++) px(x, y, shade(hex('#3a3632'), 0.8 + r() * 0.3)); for (const [x, y] of [[4, 7], [5, 7], [10, 7], [11, 7], [4, 8], [11, 8]]) px(x, y, hex('#ff5020')); for (let x = 5; x < 11; x += 2) px(x, 12, hex('#d8d0c0')); }));
// medieval magic: an iron-banded brazier cradling a warm sun crystal
addPainter('beacon', paint((px, r) => {
  const I = ['#1c1a1e', '#3a363a', '#5a5458', '#847a76'].map(hex), G = ['#a8621c', '#e09a3a', '#ffd27a', '#fff2cc'].map(hex), smoke = [120, 84, 44, 150];
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    const band = y < 2 || y > 13 || y === 7 || x < 2 || x > 13;
    if (band) { px(x, y, I[x === 0 || y === 0 ? 3 : x === 15 || y === 15 ? 0 : (x + y) % 5 === 0 ? 1 : 2]); continue; }
    const dx = Math.abs(x - 7.5), dy = Math.abs(y - 7.5), d = dx + dy * 0.8;
    px(x, y, d < 3.2 ? G[Math.min(3, Math.max(0, Math.round(3.2 - d + (x < 8 && y < 8 ? 0.6 : -0.4))))] : smoke);
  }
  for (const [x, y] of [[2, 2], [13, 2], [2, 13], [13, 13], [7, 7], [8, 7]]) px(x, y, I[3]);
  px(6, 5, G[3]);
}));
// warm runic stone: pale sandstone ashlar with carved runes glowing amber
addPainter('lumen_block', paint((px, r) => {
  const S = ['#6a5638', '#8e7650', '#b49c6c', '#cdb886', '#e4d2a4'].map(hex), G = ['#8a4a10', '#e0902a', '#ffcc66', '#fff0c0'].map(hex);
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    const n = ((x * 7 + y * 13) ^ (x * y)) % 9;
    px(x, y, S[x === 0 || y === 0 ? 4 : x === 15 || y === 15 ? 0 : n === 0 ? 1 : n < 3 ? 3 : 2]);
  }
  const runes = [['#.#', '##.', '#..', '##.', '#.#'], ['#..', '##.', '#.#', '#..', '#..'], ['.#.', '#.#', '.#.', '#.#', '#.#']];
  runes.forEach((g, k) => g.forEach((row, y) => [...row].forEach((ch, x) => {
    if (ch !== '#') return;
    const X = 2 + k * 4 + x, Y = 5 + y + (k === 1 ? -1 : 0);
    px(X, Y, G[(X + Y) % 3 === 0 ? 3 : 2]); px(X + 1, Y + 1, G[0]);
  })));
  for (let x = 2; x < 14; x++) { px(x, 2, S[1]); px(x, 13, S[1]); }
}));
addPainter('item_triad_star', paint((px, r) => { for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { const dx = Math.abs(x - 7.5), dy = Math.abs(y - 7.5), d = Math.min(dx, dy) + Math.max(dx, dy) * 0.35; if (d < 3.4) px(x, y, shade(hex('#fff4c0'), 1.25 - d * 0.12 + r() * 0.1)); } px(7, 7, [255, 255, 255, 255]); px(8, 8, [255, 255, 255, 255]); }));
R(610, 'ash_skull', { shape: 'boxes', boxes: [[4, 0, 4, 12, 8, 12]], tex: 'ash_skull', hardness: 1, sound: 'stone' });
R(611, 'beacon', { tex: 'beacon', opaque: false, cutout: true, light: 15, hardness: 3, sound: 'glass', ui: 'beacon' });
R(612, 'lumen_block', { tex: 'lumen_block', hardness: 5, tool: 'pick', tier: 2 });
I(1410, 'triad_star', { maxStack: 64 });

I(1400, 'lumen_shard', { display: 'Lumen Shard' });
I(1401, 'enchanted_book', { maxStack: 1 });
I(1402, 'name_tag');
// a tied bundle of small loose things (flowers, plants, seeds): one slot, up to 64 items, no bundles inside
addPainter('item_gathered_bundle', paint((px, r) => {
  const stems = [hex('#4a8a3a'), hex('#3a7a2a'), hex('#5a9a3a')], heads = [hex('#ff5a6a'), hex('#ffe04a'), hex('#b07aff'), hex('#ffffff'), hex('#ff9a3a')];
  for (let k = 0; k < 7; k++) { const x = 4 + k; for (let y = 6; y < 15; y++) px(x + ((y < 9 ? (k - 3) * (9 - y) * 0.25 : 0) | 0), y, stems[k % 3]); }
  for (let k = 0; k < 7; k++) { const x = 3 + k * 1.5 | 0, y = 2 + (k % 3); px(x, y, heads[k % 5]); px(x + 1, y, heads[k % 5]); px(x, y + 1, shade(heads[k % 5], 0.8)); }
  for (let x = 4; x < 12; x++) { px(x, 10, hex('#c8a860')); px(x, 11, hex('#a8884a')); }
}));
I(2000, 'gathered_bundle', { maxStack: 1, display: 'Bundle' });
addPainter('item_charcoal', paint((px, r) => {
  for (let y = 3; y < 13; y++) for (let x = 3; x < 13; x++) { const d = Math.abs(x - 7.5) + Math.abs(y - 8) * 1.2; if (d < 6.2) px(x, y, shade(hex('#2e2620'), 0.8 + r() * 0.35 + (x + y < 13 ? 0.25 : 0))); }
  for (let k = 0; k < 3; k++) { const x = 5 + (r() * 6) | 0, y = 5 + (r() * 6) | 0; px(x, y, hex('#5a4a3e')); }
  for (let x = 6; x < 10; x++) px(x, 4, hex('#6a5a4a'));
}));
I(2001, 'charcoal', { fuel: 8, display: 'Charcoal' });

// villager professions: workstation block name -> profession id (used by entities/trading)
// the classic thirteen (one block each, lit kilns count as the same station) plus the old anvil blacksmith
export const WORKSTATIONS = {
  blast_kiln: 'armorer', blast_kiln_lit: 'armorer', smoke_oven: 'butcher', smoke_oven_lit: 'butcher',
  cartography_table: 'cartographer', brewing_stand: 'cleric', composter: 'farmer', barrel: 'fisherman',
  fletching_table: 'fletcher', cauldron: 'leatherworker', lectern: 'librarian', stonecutter: 'mason',
  loom: 'shepherd', smithing_table: 'toolsmith', grindstone: 'weaponsmith', anvil: 'smith',
};
export const GAMEPLAY_BLOCKS = Object.keys(WORKSTATIONS).concat(['hearth_bell']).map(n => BY_NAME[n]).filter(x => x !== undefined);

// ---------- villager stations and gear (blocks 613-649, items 1411-1449; Villager builder) ----------
// The cauldron is the leatherworker's station. Leather and chain armour, the saddle and the two explorer charts
// are what the folk sell; each registers only when no other package already has that name.
const CAUL = hex('#3a3a42');
const art = (rows, pal) => paint((px, r) => rows.forEach((row, y) => [...row].forEach((ch, x) => { if (pal[ch]) px(x, y, shade(pal[ch], 0.92 + r() * 0.16)); })));
const ARMOR_ART = [
  ['', '', '', '....mmmmmmmm', '...mddddddddm', '...md......dm', '...md......dm', '...m........m'],
  ['', '', '...mm......mm', '..mddm....mddm', '..mdddmmmmdddm', '...mddddddddm', '....mddddddm', '....mddddddm', '....mddddddm', '....mddddddm', '....mmmmmmmm'],
  ['', '', '', '....mmmmmmmm', '....mddddddm', '....mddmmddm', '....mdm..mdm', '....mdm..mdm', '....mdm..mdm', '....mmm..mmm'],
  ['', '', '', '', '', '', '', '...mdm....mdm', '...mdm....mdm', '..mddm....mddm', '..mmmm....mmmm'],
];
const SLOTS4 = ['helmet', 'chestplate', 'leggings', 'boots'];
const VP = {
  cauldron_side: paint((px, r) => { fill(px, r, CAUL, 0.1); for (let x = 0; x < 16; x++) { px(x, 0, shade(CAUL, 1.4)); px(x, 15, shade(CAUL, 0.7)); } for (let y = 12; y < 16; y++) for (let x = 4; x < 12; x++) px(x, y, [0, 0, 0, 0]); }),
  cauldron_top: paint((px, r) => { for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) px(x, y, x < 2 || x > 13 || y < 2 || y > 13 ? shade(CAUL, 1.2 + r() * 0.1) : shade(hex('#1a1a20'), 0.9 + r() * 0.2)); }),
  item_saddle: art(['', '', '', '....bbbbbb', '...bBBBBBBb', '..bBBBBBBBBb', '..bbbbbbbbbb', '....s....s', '....s....s', '...ii....ii'], { b: hex('#6a3a1a'), B: hex('#9a5a2a'), s: hex('#3a2a1a'), i: hex('#b0b0b8') }),
  item_tide_chart: art(['', '..pppppppppp', '..pwwwwwwwwp', '..pwwbbwwwwp', '..pwbbbbwwwp', '..pwwbbbbwwp', '..pwwwbbrwwp', '..pwwwwbbwwp', '..pwwwwwwwwp', '..pppppppppp'], { p: hex('#8a6a3a'), w: hex('#e8dcb8'), b: hex('#3a6ab0'), r: hex('#c03020') }),
  item_wild_chart: art(['', '..pppppppppp', '..pwwwwwwwwp', '..pwggwwwwwp', '..pwgGgwwggp', '..pwwggwgGgp', '..pwwwwrggwp', '..pwwwwwwwwp', '..pwwwwwwwwp', '..pppppppppp'], { p: hex('#8a6a3a'), w: hex('#e8dcb8'), g: hex('#3a7a2a'), G: hex('#1a4a1a'), r: hex('#c03020') }),
};
SLOTS4.forEach((s, i) => {
  VP['item_leather_' + s] = art(ARMOR_ART[i], { m: hex('#5a3418'), d: hex('#a0623a') });
  VP['item_chain_' + s] = art(ARMOR_ART[i].map(row => row.replace(/d/g, (c, k) => (k % 2 ? 'd' : 'c'))), { m: hex('#4a4a52'), d: hex('#8a8a96'), c: hex('#3a3a42') });
});
for (const [n, f] of Object.entries(VP)) addPainter(n, f);
const freeName = n => BY_NAME[n] === undefined;
if (freeName('cauldron')) R(613, 'cauldron', { tex: { top: 'cauldron_top', side: 'cauldron_side', bottom: 'cauldron_side' }, shape: 'boxes',
  boxes: [[0, 3, 0, 16, 5, 16], [0, 0, 0, 4, 16, 2], [12, 0, 0, 16, 16, 2], [0, 0, 14, 4, 16, 16], [12, 0, 14, 16, 16, 16], [0, 5, 0, 16, 16, 2], [0, 5, 14, 16, 16, 16], [0, 5, 2, 2, 16, 14], [14, 5, 2, 16, 16, 14]],
  hardness: 2, tool: 'pick', display: 'Cauldron' });
const LEATHER = { points: [1, 3, 2, 1], dur: [55, 80, 75, 65] }, CHAIN = { points: [2, 5, 4, 1], dur: [165, 240, 225, 195] };
SLOTS4.forEach((s, si) => {
  const cap = s[0].toUpperCase() + s.slice(1);
  if (freeName('leather_' + s)) I(1411 + si, 'leather_' + s, { armor: { slot: si, points: LEATHER.points[si], toughness: 0 }, durability: LEATHER.dur[si], display: 'Leather ' + ({ helmet: 'Cap', chestplate: 'Tunic', leggings: 'Pants', boots: 'Boots' })[s] });
  if (freeName('chain_' + s)) I(1415 + si, 'chain_' + s, { armor: { slot: si, points: CHAIN.points[si], toughness: 0 }, durability: CHAIN.dur[si], display: 'Chain ' + cap });
});
if (freeName('saddle')) I(1419, 'saddle', { maxStack: 1, display: 'Saddle' });
if (freeName('tide_chart')) I(1420, 'tide_chart', { maxStack: 1, display: 'Ocean Explorer Map', chart: 'tide' });
if (freeName('wild_chart')) I(1421, 'wild_chart', { maxStack: 1, display: 'Woodland Explorer Map', chart: 'wild' });
