// Painters for worldgen blocks added after textures.js moved to the texture artist (v6 withered lands).
import { addPainter } from '../textures.js';
import { mulberry } from '../noise.js';

const hex = h => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16), 255];
const clamp = v => v < 0 ? 0 : v > 255 ? 255 : v;
const shade = (c, f) => [clamp(c[0] * f), clamp(c[1] * f), clamp(c[2] * f), 255];
function px(img, x, y, c) { if (x < 0 || y < 0 || x > 15 || y > 15) return; const i = (y * 16 + x) * 4; img[i] = c[0]; img[i + 1] = c[1]; img[i + 2] = c[2]; img[i + 3] = c[3] ?? 255; }
const noisy = (i, r, c, v) => { for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) px(i, x, y, shade(c, 1 - v + r() * v * 2)); };
const speck = (i, r, c, n) => { for (let k = 0; k < n; k++) px(i, (r() * 16) | 0, (r() * 16) | 0, shade(c, 0.85 + r() * 0.3)); };
const DIRT = hex('#8b5a35'), WITH = hex('#9a8f58'), BLIGHT = hex('#5e5a3e');
const dirt = (i, r) => { noisy(i, r, DIRT, 0.12); speck(i, r, shade(DIRT, 0.7), 10); };
const side = (top, h0) => (i, r) => { dirt(i, r); for (let x = 0; x < 16; x++) { const h = h0 + ((r() * 3) | 0); for (let y = 0; y < h; y++) px(i, x, y, shade(top, 0.8 + r() * 0.3)); } };

addPainter('withered_grass_top', (i, r) => { noisy(i, r, WITH, 0.16); speck(i, r, hex('#c0b070'), 8); speck(i, r, hex('#6a6040'), 8); });
addPainter('withered_grass_side', side(WITH, 2));
addPainter('scorched_earth', (i, r) => { noisy(i, r, hex('#3a3230'), 0.18); speck(i, r, hex('#1a1614'), 14); speck(i, r, hex('#6a5248'), 6); for (let k = 0; k < 3; k++) { let x = (r() * 16) | 0, y = (r() * 16) | 0; for (let s = 0; s < 5; s++) { px(i, x, y, hex('#141010')); x += r() < 0.5 ? 1 : -1; y += r() < 0.6 ? 1 : 0; } } });
addPainter('blighted_soil', (i, r) => { noisy(i, r, BLIGHT, 0.18); speck(i, r, hex('#8a8a3a'), 6); speck(i, r, hex('#3a3428'), 10); });
addPainter('blighted_soil_side', side(BLIGHT, 2));
void mulberry;
// v7 lush caves
addPainter('glowberry_vine', (i, r) => { for (let k = 0; k < i.length; k++) i[k] = 0; for (const x0 of [5, 10]) { let x = x0; for (let y = 0; y < 16; y++) { px(i, x, y, shade(hex('#3a7a2a'), 0.8 + r() * 0.3)); if (y % 4 === 2) { px(i, x + 1, y, hex('#ffb030')); px(i, x + 1, y + 1, hex('#ffd060')); } if (r() < 0.2) x += r() < 0.5 ? 1 : -1; } } });
addPainter('spore_bloom', (i, r) => { for (let k = 0; k < i.length; k++) i[k] = 0; for (let y = 0; y < 5; y++) px(i, 7, y, hex('#4a7a2a')); for (let y = 4; y < 12; y++) for (let x = 3; x < 13; x++) if ((x - 7.5) ** 2 / 20 + (y - 6) ** 2 / 9 < 1) px(i, x, y, shade(hex('#e070c0'), 0.8 + r() * 0.4)); for (let k = 0; k < 6; k++) px(i, 4 + (r() * 8) | 0, 12 + (r() * 4) | 0, hex('#f0a0e0')); });
addPainter('cave_bush', (i, r) => { for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { if (r() < 0.12) { px(i, x, y, [0, 0, 0, 0]); continue; } px(i, x, y, shade(hex('#4a8a2e'), 0.7 + r() * 0.5)); } for (let k = 0; k < 4; k++) px(i, (r() * 16) | 0, (r() * 16) | 0, hex('#e070c0')); });
addPainter('cave_bush_top', (i, r) => { for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) px(i, x, y, shade(hex('#5a9a36'), 0.75 + r() * 0.4)); for (let k = 0; k < 6; k++) px(i, (r() * 16) | 0, (r() * 16) | 0, hex('#f090d0')); });
// v8 faint cave light: soft pools, never bright
addPainter('faint_moss', (i, r) => { for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { if (r() < 0.35) { px(i, x, y, [0, 0, 0, 0]); continue; } px(i, x, y, shade(hex('#3a6a4a'), 0.7 + r() * 0.4)); } for (let k = 0; k < 7; k++) px(i, (r() * 16) | 0, (r() * 16) | 0, hex('#9ae8c0')); });
addPainter('pale_glowcap', (i, r) => { for (let k = 0; k < i.length; k++) i[k] = 0; for (const [cx, h, w] of [[5, 7, 3], [10, 10, 4]]) { for (let y = 15; y > 15 - h; y--) px(i, cx, y, hex('#d8d0c0')); for (let x = cx - w; x <= cx + w; x++) for (let y = 15 - h - 2; y <= 15 - h; y++) if (Math.abs(x - cx) + (15 - h - y) <= w) px(i, x, y, shade(hex('#cfe8e0'), 0.85 + r() * 0.25)); } });
addPainter('lantern_root', (i, r) => { for (let k = 0; k < i.length; k++) i[k] = 0; let x = 7; for (let y = 0; y < 16; y++) { px(i, x, y, shade(hex('#6a5038'), 0.8 + r() * 0.3)); if (y % 5 === 3) { px(i, x - 1, y, hex('#ffd88a')); px(i, x + 1, y, hex('#ffe0a0')); px(i, x, y + 1, hex('#ffcc70')); } if (r() < 0.25) x += r() < 0.5 ? 1 : -1; x = Math.max(3, Math.min(12, x)); } });
addPainter('wall_fungus', (i, r) => { for (let k = 0; k < i.length; k++) i[k] = 0; for (const [cy, w] of [[5, 5], [9, 4], [12, 3]]) for (let x = 8 - w; x <= 8 + w; x++) { px(i, x, cy, shade(hex('#a8c870'), 0.85 + r() * 0.2)); px(i, x, cy + 1, shade(hex('#6a8a40'), 0.9)); } for (let k = 0; k < 4; k++) px(i, 3 + (r() * 10) | 0, 4 + (r() * 9) | 0, hex('#e0ffb0')); });

// ---- road furniture and path stairs (ids 32300-32399, worldgen builder) ----
// Stairs follow the house convention (name_stairs_<dir>, dir 0 high side +x, 1 -x, 2 +z, 3 -z; the id is the facing),
// slabs the bottom/top pair. Tiles are the existing path, gravel and cobble tiles.
import { registerBlock as RB } from '../blocks.js';
const STAIR_HI = [[8, 8, 0, 16, 16, 16], [0, 8, 0, 8, 16, 16], [0, 8, 8, 16, 16, 16], [0, 8, 0, 16, 16, 8]];
const pathFamilies = [
  ['dirt_path', 32300, { top: 'trodden_path', side: 'trodden_path_side', bottom: 'dirt' }, 'shovel', 'gravel', 'Dirt Path'],
  ['gravel_path', 32306, 'gravel', 'shovel', 'gravel', 'Gravel Path'],
  ['cobble_path', 32312, 'cobblestone', 'pick', 'stone', 'Cobbled Path'],
];
for (const [m, b, tex, tool, sound, disp] of pathFamilies) {
  for (let dir = 0; dir < 4; dir++) RB(b + dir, `${m}_stairs_${dir}`, { tex, shape: 'boxes', boxes: [[0, 0, 0, 16, 8, 16], STAIR_HI[dir]], hardness: 0.8, tool, sound, orient: false, drop: b, display: disp + ' Stairs', hidden: dir > 0 });
  RB(b + 4, `${m}_slab`, { tex, shape: 'boxes', boxes: [[0, 0, 0, 16, 8, 16]], hardness: 0.6, tool, sound, orient: false, slab: m, display: disp + ' Slab' });
  RB(b + 5, `${m}_slab_top`, { tex, shape: 'boxes', boxes: [[0, 8, 0, 16, 16, 16]], hardness: 0.6, tool, sound, orient: false, slab: m, drop: b + 4, hidden: true, display: disp + ' Slab' });
}
// a signpost at a junction: names of the places its roads lead to (WorldGen.loreAt answers from the plan)
RB(32318, 'road_signpost', { tex: 'oak_planks', shape: 'boxes', boxes: [[7, 0, 7, 9, 16, 9], [1, 11, 7, 15, 14, 8], [7, 7, 1, 8, 10, 15]], hardness: 1, tool: 'axe', sound: 'wood', orient: false, ui: 'lore', display: 'Signpost' });
RB(32319, 'milestone', { tex: { top: 'cobblestone', side: 'mossy_cobblestone' }, shape: 'boxes', boxes: [[4, 0, 4, 12, 12, 12]], hardness: 2, tool: 'pick', orient: false, display: 'Milestone' });
RB(32320, 'boundary_stone', { tex: { top: 'stone_bricks', side: 'mossy_stone_bricks' }, shape: 'boxes', boxes: [[4, 0, 5, 12, 16, 11]], hardness: 2.5, tool: 'pick', orient: false, ui: 'lore', display: 'Boundary Stone' });
RB(32321, 'wayside_bench', { tex: 'oak_planks', shape: 'boxes', boxes: [[0, 6, 2, 16, 8, 14], [1, 0, 3, 3, 6, 13], [13, 0, 3, 15, 6, 13]], hardness: 1, tool: 'axe', sound: 'wood', orient: false, display: 'Wayside Bench' });
RB(32322, 'water_trough', { tex: { top: 'water', side: 'oak_planks', bottom: 'oak_planks' }, shape: 'boxes', boxes: [[0, 0, 2, 16, 8, 14]], hardness: 1, tool: 'axe', sound: 'wood', orient: false, display: 'Water Trough' });
RB(32323, 'broken_wheel', { tex: { top: 'oak_log_top', side: 'oak_log' }, shape: 'boxes', boxes: [[1, 0, 1, 15, 2, 15]], solid: false, hardness: 0.5, tool: 'axe', sound: 'wood', orient: false, display: 'Broken Wheel' });
