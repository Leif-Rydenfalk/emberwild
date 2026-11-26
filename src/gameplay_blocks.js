// Workstations, trading and upgrade blocks/items (ids 600-649 blocks, 1400-1449 items).
// Imported by structures.js (so the worker knows them) and by main.js; registration order is fixed.
import { registerBlock as R, registerItem as I, BY_NAME } from './blocks.js';
import { addPainter } from './textures.js';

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

I(1400, 'lumen_shard', { display: 'Lumen Shard' });
I(1401, 'enchanted_book', { maxStack: 1 });
I(1402, 'name_tag');

// villager professions: workstation block name -> profession id (used by entities/trading)
export const WORKSTATIONS = {
  anvil: 'smith', smithing_table: 'smith', grindstone: 'smith', fletching_table: 'fletcher', loom: 'weaver',
  composter: 'farmer', cartography_table: 'cartographer', lectern: 'scribe', barrel: 'fisher',
};
export const GAMEPLAY_BLOCKS = Object.keys(WORKSTATIONS).concat(['hearth_bell']).map(n => BY_NAME[n]);
