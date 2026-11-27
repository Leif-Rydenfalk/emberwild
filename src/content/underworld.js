// The underworld (ids 32600-32999, orient: false): the blocks and food of the folk and things that live below
// (src/plan3d builds the places). Worker-safe: no three.js, no document.
//   32600 glow_lichen      floor lichen of the deep folk's gardens, faint light; drops lichen tufts (food chain)
//   32601-32604            Aurwright hold stone: rough, bricks, pillar, gilded trim (the holds carved by Orlhame's heirs)
//   32605 deep_lantern     the hanging iron lanterns of inhabited halls
//   32606 hunger_stone     32607 hunger_altar   temples to the Hunger (the Ember's hunger, worshipped below)
//   32608 brood_resin      32609 brood_sac      monster nests and broods
//   32610 maze_stone       32611 bone_bricks    labyrinths and catacombs
//   32612 ember_root       roots of the Ember Realm reaching up through the abyss
//   32613 hush_bricks      the pale stone of the Hush deep (where the Hush seeps down)
//   32614 fungus_bed       tilled loam of underground mushroom farms
// Items 32700-32703: lichen tuft, lichen bread (3 tufts, the bread role), cave fish and cooked cave fish (the cod
// role: classic food 2/0.1 and 5/0.6).
import { registerBlock as R, registerItem as I, BY_NAME as B } from '../blocks.js';
import { addPainter } from '../textures.js';
import { HOOKS } from '../registry.js';

const hex = h => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16), 255];
const sh = (c, f) => [Math.max(0, Math.min(255, c[0] * f)), Math.max(0, Math.min(255, c[1] * f)), Math.max(0, Math.min(255, c[2] * f)), c[3] ?? 255];
function paint(fn) {
  return (img, r) => {
    for (let i = 0; i < img.length; i++) img[i] = 0;
    const px = (x, y, c) => { if (x < 0 || y < 0 || x > 15 || y > 15) return; const i = (y * 16 + x) * 4; img[i] = c[0]; img[i + 1] = c[1]; img[i + 2] = c[2]; img[i + 3] = c[3] ?? 255; };
    fn(px, r);
  };
}
// grain: speckled stone from three tones
const grainAt = (pal, r, k = 0.55) => { const v = r(); return sh(pal[v < k ? 0 : v < 0.88 ? 1 : 2], 0.9 + r() * 0.16); };
const grain = (pal, k) => paint((px, r) => { for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) px(x, y, grainAt(pal, r, k)); });
// bricks: courses of `h` rows, staggered, mortar darker
const bricks = (pal, mortar, w = 8, h = 4) => paint((px, r) => {
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    const row = Math.floor(y / h), off = (row & 1) ? w >> 1 : 0, edge = y % h === h - 1 || (x + off) % w === w - 1;
    px(x, y, edge ? sh(mortar, 0.9 + r() * 0.15) : grainAt(pal, r));
  }
});
// carved: a frame with a cut groove pattern (labyrinth key / hold runes)
const carved = (pal, groove, pattern) => paint((px, r) => {
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    const frame = x === 0 || y === 0 || x === 15 || y === 15, g = pattern(x, y);
    px(x, y, frame ? sh(pal[2], 0.85) : g ? sh(groove, 0.9 + r() * 0.15) : grainAt(pal, r));
  }
});
const KEY = (x, y) => (y === 3 && x >= 3 && x <= 12) || (x === 12 && y >= 3 && y <= 9) || (y === 9 && x >= 6 && x <= 12) || (x === 6 && y >= 6 && y <= 12) || (y === 12 && x >= 3 && x <= 6);
const RUNE = (x, y) => (x === 7 || x === 8) && y >= 3 && y <= 12 || (Math.abs(x - 7.5) === Math.abs(y - 6.5) + 0.5 && y < 7 && y > 2);
const BAND = (x, y) => y === 7 || y === 8;

const P = {
  hold: [hex('#4a4440'), hex('#3c3632'), hex('#5c5450')], holdM: hex('#26201c'),
  hunger: [hex('#3a1414'), hex('#2a0e10'), hex('#5a1c18')], hungerV: hex('#c0281c'),
  resin: [hex('#6a4a1c'), hex('#553a14'), hex('#8a6428')],
  maze: [hex('#58585c'), hex('#4a4a50'), hex('#6a6a70')], mazeG: hex('#2a2a30'),
  bone: [hex('#d8d0b4'), hex('#c4baa0'), hex('#ece4cc')], boneM: hex('#8a8068'),
  root: [hex('#3a1410'), hex('#2a0c0a'), hex('#4a1c14')], rootG: hex('#e06020'),
  hush: [hex('#a8b8b4'), hex('#94a6a2'), hex('#c0d0cc')], hushM: hex('#6a7c7a'),
  bed: [hex('#4a3a2c'), hex('#3a2c20'), hex('#5a4834')],
};
addPainter('glow_lichen', paint((px, r) => {
  for (let k = 0; k < 9; k++) { const x = 1 + Math.floor(r() * 14), h = 2 + Math.floor(r() * 6); for (let s = 0; s < h; s++) px(x + (s > 2 && r() < 0.3 ? 1 : 0), 15 - s, sh(s === h - 1 ? hex('#c8f0a0') : hex('#6aa05a'), 0.85 + r() * 0.25)); }
}));
addPainter('hold_stone', grain(P.hold));
addPainter('hold_bricks', bricks(P.hold, P.holdM, 8, 4));
addPainter('hold_pillar_side', paint((px, r) => { for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) px(x, y, x === 0 || x === 15 || x === 4 || x === 11 ? sh(P.holdM, 0.95) : grainAt(P.hold, r)); }));
addPainter('hold_pillar_top', carved(P.hold, P.holdM, (x, y) => Math.abs(Math.hypot(x - 7.5, y - 7.5) - 4.5) < 0.7));
addPainter('gilded_hold_trim', carved(P.hold, hex('#e0b040'), BAND));
addPainter('deep_lantern', paint((px, r) => {
  const iron = hex('#3a3a40'), glow = hex('#ffc860'), core = hex('#fff0b0');
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    if (x < 4 || x > 11 || y < 3 || y > 14) continue;
    const cage = x === 4 || x === 11 || y === 3 || y === 14 || y === 8, inner = Math.hypot(x - 7.5, y - 9) < 2;
    px(x, y, cage ? sh(iron, 0.9 + r() * 0.2) : inner ? core : sh(glow, 0.9 + r() * 0.15));
  }
  for (let y = 0; y < 3; y++) px(7, y, iron), px(8, y, iron);
}));
addPainter('hunger_stone', paint((px, r) => { for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { const v = Math.sin(x * 0.9 + y * 0.5) + Math.sin(y * 1.3 - x * 0.4); px(x, y, Math.abs(v) < 0.18 ? sh(P.hungerV, 0.85 + r() * 0.3) : grainAt(P.hunger, r)); } }));
addPainter('hunger_altar_top', carved(P.hunger, P.hungerV, (x, y) => Math.hypot(x - 7.5, y - 7.5) < 3.2));
addPainter('hunger_altar_side', carved(P.hunger, P.hungerV, (x, y) => y === 4 || (y > 8 && (x === 4 || x === 11))));
addPainter('brood_resin', grain(P.resin, 0.5));
addPainter('brood_sac', paint((px, r) => { for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { const d = Math.hypot(x - 7.5, (y - 9) * 1.15); if (d > 6.8) continue; px(x, y, d < 2.4 ? sh(hex('#e8d040'), 0.9 + r() * 0.2) : sh(d > 5.6 ? P.resin[1] : hex('#a87a30'), 0.85 + r() * 0.25)); } }));
addPainter('maze_stone', carved(P.maze, P.mazeG, KEY));
addPainter('bone_bricks', bricks(P.bone, P.boneM, 8, 4));
addPainter('ember_root_side', paint((px, r) => { for (let x = 0; x < 16; x++) { const vein = r() < 0.22; for (let y = 0; y < 16; y++) px(x, y, vein && r() < 0.7 ? sh(P.rootG, 0.8 + r() * 0.3) : grainAt(P.root, r)); } }));
addPainter('ember_root_top', paint((px, r) => { for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { const d = Math.hypot(x - 7.5, y - 7.5); px(x, y, d < 3 ? sh(P.rootG, 0.9 + r() * 0.2) : grainAt(P.root, r)); } }));
addPainter('hush_bricks', bricks(P.hush, P.hushM, 16, 8));
addPainter('fungus_bed_top', paint((px, r) => { for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) px(x, y, (y % 4 === 1 && r() < 0.6) ? sh(hex('#c8b8a0'), 0.9 + r() * 0.2) : grainAt(P.bed, r)); }));
addPainter('fungus_bed_side', grain(P.bed));
const art = (rows, pal) => paint((px, r) => rows.forEach((row, y) => [...row].forEach((ch, x) => { if (pal[ch]) px(x, y, sh(pal[ch], 0.92 + r() * 0.16)); })));
addPainter('item_lichen_tuft', art(['', '', '', '', '......g', '.....gGg.g', '....gGLGgG', '...gGLLLGg', '...gGGLGGg', '....ggGgg', '.....g.g'], { g: hex('#4a7a3a'), G: hex('#6aa05a'), L: hex('#c8f0a0') }));
addPainter('item_lichen_bread', art(['', '', '', '', '....bbbbbbb', '...bBBBgBBBb', '..bBgBBBBgBBb', '..bBBBBgBBBBb', '..bbBBBBBBBbb', '...bbbbbbbbb'], { b: hex('#5a4a2a'), B: hex('#8a7a48'), g: hex('#7ab05a') }));
const FISH = ['', '', '', '', '', '...ff.....ff', '..fFFff..fFf', '.fFeFFFffFFf', '.fFFFFFFFFf', '..fFFff..fFf', '...ff.....ff'];
addPainter('item_cave_fish', art(FISH, { f: hex('#5a6a78'), F: hex('#a8b8c8'), e: hex('#e8f0ff') }));
addPainter('item_cooked_cave_fish', art(FISH, { f: hex('#6a4024'), F: hex('#b88050'), e: hex('#3a2010') }));

const STONE = { hardness: 1.5, tool: 'pick', sound: 'stone', orient: false };
R(32600, 'glow_lichen', { orient: false, shape: 'cross', hardness: 0, sound: 'grass', light: 7, display: 'Glow Lichen', icon2d: true, drop: 32700, replaceable: true });
R(32601, 'hold_stone', { ...STONE, display: 'Hold Stone' });
R(32602, 'hold_bricks', { ...STONE, display: 'Hold Bricks' });
R(32603, 'hold_pillar', { ...STONE, tex: { top: 'hold_pillar_top', side: 'hold_pillar_side' }, display: 'Hold Pillar' });
R(32604, 'gilded_hold_trim', { ...STONE, display: 'Gilded Hold Trim' });
R(32605, 'deep_lantern', { orient: false, shape: 'boxes', boxes: [[5, 1, 5, 11, 10, 11], [6, 10, 6, 10, 12, 10], [7, 12, 7, 9, 16, 9]], light: 14, hardness: 0.5, tool: 'pick', sound: 'stone', display: 'Deep Lantern', icon2d: true });
R(32606, 'hunger_stone', { ...STONE, light: 2, display: 'Hunger Stone' });
R(32607, 'hunger_altar', { ...STONE, tex: { top: 'hunger_altar_top', side: 'hunger_altar_side' }, light: 5, hardness: 3, display: 'Hunger Altar' });
R(32608, 'brood_resin', { orient: false, hardness: 0.8, sound: 'wool', display: 'Brood Resin' });
R(32609, 'brood_sac', { orient: false, shape: 'boxes', boxes: [[2, 0, 2, 14, 12, 14]], light: 4, hardness: 0.3, sound: 'wool', drop: 0, display: 'Brood Sac', icon2d: true });
R(32610, 'maze_stone', { ...STONE, display: 'Maze Stone' });
R(32611, 'bone_bricks', { ...STONE, hardness: 2, display: 'Bone Bricks' });
R(32612, 'ember_root', { orient: false, tex: { top: 'ember_root_top', side: 'ember_root_side' }, light: 5, hardness: 2, tool: 'axe', sound: 'wood', display: 'Ember Root' });
R(32613, 'hush_bricks', { ...STONE, display: 'Hush Bricks' });
R(32614, 'fungus_bed', { orient: false, tex: { top: 'fungus_bed_top', side: 'fungus_bed_side', bottom: 'fungus_bed_side' }, hardness: 0.6, tool: 'shovel', sound: 'gravel', display: 'Fungus Bed' });

// food: hunger points and saturation modifier (classic roles: bread 5/0.6, raw cod 2/0.1, cooked cod 5/0.6)
I(32700, 'lichen_tuft', { food: 1, sat: 0.3, display: 'Lichen Tuft' });
I(32701, 'lichen_bread', { food: 5, sat: 0.6, display: 'Lichen Bread' });
I(32702, 'cave_fish', { food: 2, sat: 0.1, display: 'Cave Fish' });
I(32703, 'cooked_cave_fish', { food: 5, sat: 0.6, display: 'Cooked Cave Fish' });

// recipes (finalizeRecipes runs HOOKS.recipes once): lichen bread like bread, hold bricks like stone bricks;
// smelting: cave fish cooks like cod
HOOKS.recipes.push(({ shaped }) => {
  shaped(['LLL'], { L: B.lichen_tuft }, B.lichen_bread, 1, 'underworld');
  shaped(['SS', 'SS'], { S: B.hold_stone }, B.hold_bricks, 4, 'underworld');
});
export function registerUnderworldSmelting(SMELT) { if (SMELT && SMELT[B.cave_fish] === undefined) SMELT[B.cave_fish] = B.cooked_cave_fish; }
if (typeof document !== 'undefined') queueMicrotask(() => import('../recipes.js').then(m => registerUnderworldSmelting(m.SMELT)).catch(e => console.error('underworld smelting', e)));
