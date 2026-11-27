// Biome blocks (ids 31200-31699, the range lead gave the biomes package). Worker-safe: no three.js, no document.
// The blocks a full set of classic biomes needs that the game had no role for yet. Our names for invented
// things, real names for real things (sunflower, seagrass, podzol, mangrove roots).
//   Ember Realm forests: ember/glimmer stalks (huge-fungus stems), emberlight (the glowing lump in their caps),
//     ember tendrils (hang down), glimmer tendrils (climb up), ember/glimmer roots, glimmer sprouts
//   Ash Vale: soul silt (soul-soil role, Soulstride works on it; ashsoil keeps the soul-sand role)
//   Overworld: sunflower, seagrass (short/tall), podzol, fallen petals (blossom groves), drift snow (powder-snow
//     role: you sink through it), mangrove roots, reef sprigs (the five living reef plants and a dead one)
//   Void Isles: pale stalk + pale bloom (the chorus role)
// Aquatic plants carry `aquatic: true`: the mesher draws water around them (they are waterlogged from birth).
import { registerBlock as R, BLOCKS, BY_NAME as B } from '../blocks.js';
import { addPainter } from '../textures.js';

const hex = h => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16), 255];
const sh = (c, f) => [Math.max(0, Math.min(255, c[0] * f)), Math.max(0, Math.min(255, c[1] * f)), Math.max(0, Math.min(255, c[2] * f)), c[3] ?? 255];
function paint(fn) {
  return (img, r) => {
    for (let i = 0; i < img.length; i++) img[i] = 0;
    const px = (x, y, c) => { if (x < 0 || y < 0 || x > 15 || y > 15) return; const i = (y * 16 + x) * 4; img[i] = c[0]; img[i + 1] = c[1]; img[i + 2] = c[2]; img[i + 3] = c[3] ?? 255; };
    fn(px, r);
  };
}
// speckled solid tile from a palette (pixel-art grain, small clusters)
const grain = (pal, k = 0.5) => paint((px, r) => { for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { const v = r(); px(x, y, sh(pal[v < k ? 0 : v < 0.85 ? 1 : 2], 0.9 + r() * 0.18)); } });
// stalk side: vertical fibres
const fibres = (a, b, c) => paint((px, r) => { for (let x = 0; x < 16; x++) { const base = r() < 0.3 ? b : a; for (let y = 0; y < 16; y++) px(x, y, sh(r() < 0.08 ? c : base, 0.88 + r() * 0.2)); } });
// stalk top: rings
const rings = (a, b, c) => paint((px, r) => { for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { const d = Math.max(Math.abs(x - 7.5), Math.abs(y - 7.5)); px(x, y, sh(d > 6.5 ? c : (Math.floor(d) % 2 ? a : b), 0.92 + r() * 0.14)); } });
// hanging / climbing strands
const strands = (a, b, up) => paint((px, r) => { for (let k = 0; k < 4; k++) { let x = 2 + Math.floor(r() * 12); const len = 9 + Math.floor(r() * 7); for (let s = 0; s < len; s++) { const y = up ? 15 - s : s; px(x, y, sh(s % 3 === 0 ? b : a, 0.9 + r() * 0.2)); if (r() < 0.25) x += r() < 0.5 ? 1 : -1; } } });
// small cross plant: tufts
const tufts = (a, b, h = 10, n = 6) => paint((px, r) => { for (let k = 0; k < n; k++) { const x = 1 + Math.floor(r() * 14), hh = 4 + Math.floor(r() * h); for (let s = 0; s < hh; s++) px(x + (s > hh / 2 && r() < 0.3 ? (r() < 0.5 ? 1 : -1) : 0), 15 - s, sh(s > hh - 3 ? b : a, 0.85 + r() * 0.25)); } });
// branching reef sprig
const sprig = (a, b) => paint((px, r) => { const br = (x, y, len, dx) => { for (let s = 0; s < len; s++) { px(x, y, sh(s === len - 1 ? b : a, 0.9 + r() * 0.2)); y--; if (r() < 0.35) x += dx; } if (len > 3) { br(x, y, len - 3, -dx); } }; br(7, 15, 11, 1); br(8, 15, 9, -1); br(4, 15, 6, -1); br(11, 15, 7, 1); });

const C = {
  ember: [hex('#6a1410'), hex('#8e2418'), hex('#c04428')], emberCore: [hex('#a83a1a'), hex('#d46a2a'), hex('#5a1008')],
  glim: [hex('#10544e'), hex('#1a7a6c'), hex('#2aa890')], glimCore: [hex('#1c6a5c'), hex('#2e9a80'), hex('#0c3a34')],
};
addPainter('ember_stalk', fibres(C.ember[1], C.ember[0], hex('#e07040')));
addPainter('ember_stalk_top', rings(C.emberCore[0], C.emberCore[1], C.ember[0]));
addPainter('glimmer_stalk', fibres(C.glim[1], C.glim[0], hex('#ff9a3a')));
addPainter('glimmer_stalk_top', rings(C.glimCore[0], C.glimCore[1], C.glim[0]));
addPainter('emberlight', paint((px, r) => { for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { const v = r(); const ring = (x % 5 === 0 || y % 5 === 0); px(x, y, sh(ring ? hex('#c8501c') : v < 0.4 ? hex('#ffd070') : v < 0.85 ? hex('#ffb040') : hex('#fff0b0'), 0.92 + r() * 0.12)); } }));
addPainter('ember_tendrils', strands(hex('#a8261a'), hex('#e0583a'), false));
addPainter('glimmer_tendrils', strands(hex('#1a8a78'), hex('#4ad0b0'), true));
addPainter('ember_roots', tufts(hex('#8e1e16'), hex('#d0402a'), 8));
addPainter('glimmer_roots', tufts(hex('#167a6a'), hex('#3ac0a0'), 8));
addPainter('glimmer_sprouts', tufts(hex('#1e9a82'), hex('#6ae0c0'), 3, 9));
addPainter('soul_silt', grain([hex('#4a3a30'), hex('#5c4a3c'), hex('#2e241e')], 0.45));
addPainter('podzol_top', grain([hex('#5a3a1c'), hex('#7a5228'), hex('#3a2410')], 0.4));
addPainter('podzol_side', paint((px, r) => { for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { const top = y < 3 + (r() < 0.4 ? 1 : 0); px(x, y, sh(top ? hex('#6a4420') : r() < 0.5 ? hex('#8b5a35') : hex('#6e4426'), 0.88 + r() * 0.2)); } }));
addPainter('drift_snow', grain([hex('#eef4fa'), hex('#f8fbff'), hex('#d4e0ec')], 0.5));
addPainter('fallen_petals', paint((px, r) => { for (let k = 0; k < 22; k++) { const x = Math.floor(r() * 16), y = Math.floor(r() * 16); px(x, y, sh(r() < 0.5 ? hex('#f4a8c8') : hex('#ffd0e0'), 0.9 + r() * 0.15)); if (r() < 0.5) px(x + 1, y, hex('#e080a8')); } }));
addPainter('sunflower_bottom', tufts(hex('#3a8a2a'), hex('#5aaa3a'), 10, 3));
addPainter('sunflower_top', paint((px, r) => { for (let y = 8; y < 16; y++) px(7, y, sh(hex('#3a8a2a'), 0.9 + r() * 0.2)); px(6, 12, hex('#4a9a30')); px(9, 11, hex('#4a9a30'));
  for (let y = 1; y < 9; y++) for (let x = 3; x < 12; x++) { const d = Math.hypot(x - 7, y - 4.5); if (d < 2) px(x, y, sh(hex('#5a3a14'), 0.9 + r() * 0.2)); else if (d < 4.2) px(x, y, sh(r() < 0.5 ? hex('#ffd020') : hex('#f0b010'), 0.92 + r() * 0.12)); } }));
addPainter('seagrass', tufts(hex('#2e7a3a'), hex('#4aa04a'), 9, 7));
addPainter('tall_seagrass_bottom', tufts(hex('#2a7034'), hex('#3a8a40'), 12, 6));
addPainter('tall_seagrass_top', tufts(hex('#3a8a40'), hex('#5ab050'), 8, 5));
addPainter('pale_stalk', paint((px, r) => { for (let y = 0; y < 16; y++) for (let x = 4; x < 12; x++) px(x, y, sh(x === 4 || x === 11 ? hex('#5a4a6a') : (x + y) % 5 === 0 ? hex('#9a86aa') : hex('#7a6888'), 0.9 + r() * 0.15)); }));
addPainter('pale_bloom', paint((px, r) => { for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { const d = Math.max(Math.abs(x - 7.5), Math.abs(y - 7.5)); px(x, y, sh(d > 6.5 ? hex('#8a6aa0') : d > 3 ? hex('#d8c0e8') : hex('#f4ecf8'), 0.9 + r() * 0.15)); } }));
addPainter('mangrove_roots', paint((px, r) => { for (let k = 0; k < 6; k++) { let x = Math.floor(r() * 16); for (let y = 0; y < 16; y++) { px(x, y, sh(hex('#5a3e2a'), 0.85 + r() * 0.25)); px(x + 1, y, sh(hex('#3e2a1c'), 0.9)); if (r() < 0.3) x += r() < 0.5 ? 1 : -1; } } }));
const REEF = { tube: ['#2a4ad0', '#5a7aff'], brain: ['#c03a8a', '#f070b8'], bubble: ['#9a2ac0', '#d060f0'], fire: ['#c02a2a', '#f05a3a'], horn: ['#c8b02a', '#f0d84a'], dead: ['#7a726a', '#9a928a'] };
for (const [k, [a, b]] of Object.entries(REEF)) addPainter(k + '_reef_sprig', sprig(hex(a), hex(b)));
addPainter('bubble_column', paint((px, r) => { for (let k = 0; k < 14; k++) { const x = 2 + Math.floor(r() * 12), y = Math.floor(r() * 16), big = r() < 0.3; px(x, y, [220, 240, 255, 200]); if (big) { px(x + 1, y, [190, 220, 250, 180]); px(x, y + 1, [190, 220, 250, 180]); px(x + 1, y + 1, [255, 255, 255, 220]); } } }));

const cross = (o) => Object.assign({ orient: false, shape: 'cross', hardness: 0, sound: 'grass', replaceable: true, icon2d: true }, o);
R(31200, 'ember_stalk', { orient: false, tex: { top: 'ember_stalk_top', side: 'ember_stalk' }, hardness: 2, tool: 'axe', sound: 'wood', fuel: 0 });
R(31201, 'glimmer_stalk', { orient: false, tex: { top: 'glimmer_stalk_top', side: 'glimmer_stalk' }, hardness: 2, tool: 'axe', sound: 'wood', fuel: 0 });
R(31202, 'emberlight', { orient: false, hardness: 1, tool: 'hoe', sound: 'grass', light: 15 });
R(31203, 'ember_tendrils', cross({ climb: true, light: 0, replaceable: false }));
R(31204, 'glimmer_tendrils', cross({ climb: true, light: 0, replaceable: false }));
R(31205, 'ember_roots', cross({}));
R(31206, 'glimmer_roots', cross({}));
R(31207, 'glimmer_sprouts', cross({ drop: 0, shears: true }));
R(31208, 'soul_silt', { orient: false, hardness: 0.5, tool: 'shovel', sound: 'sand' });
R(31209, 'sunflower', cross({ tex: 'sunflower_bottom', tall: 'bottom', flower: true, replaceable: false }));
R(31210, 'sunflower_top', cross({ tex: 'sunflower_top', tall: 'top', drop: 31209, flower: true, replaceable: false }));
R(31211, 'seagrass', cross({ aquatic: true, drop: 0, shears: true }));
R(31212, 'tall_seagrass', cross({ tex: 'tall_seagrass_bottom', tall: 'bottom', aquatic: true, drop: 0, shears: true }));
R(31213, 'tall_seagrass_top', cross({ tex: 'tall_seagrass_top', tall: 'top', aquatic: true, drop: 0, shears: true }));
R(31214, 'podzol', { orient: false, tex: { top: 'podzol_top', side: 'podzol_side', bottom: 'dirt' }, hardness: 0.5, tool: 'shovel', sound: 'gravel', drop: B.dirt });
R(31215, 'fallen_petals', { orient: false, shape: 'boxes', boxes: [[0, 0, 0, 16, 1, 16]], solid: false, hardness: 0, sound: 'grass', replaceable: true, icon2d: true });
R(31216, 'drift_snow', { orient: false, solid: false, hardness: 0.25, tool: 'shovel', sound: 'snow', slow: 0.3, climb: true, drop: 0 });
R(31217, 'pale_stalk', { orient: false, shape: 'boxes', boxes: [[4, 0, 4, 12, 16, 12]], hardness: 0.4, tool: 'axe', sound: 'wood' });
R(31218, 'pale_bloom', { orient: false, hardness: 0.4, tool: 'axe', sound: 'wood', light: 3 });
let id = 31219;
for (const k of Object.keys(REEF)) R(id++, k + '_reef_sprig', cross({ aquatic: true, drop: 0, shears: true }));
// bubble column (classic role): stands in water over a magma vent; `bubbles: 'down'` pulls swimmers and boats
// down (magma), 'up' would lift them (the soul-sand role). The push itself is the fluids/parity builder's.
R(31226, 'bubble_column', cross({ aquatic: true, bubbles: 'down', drop: 0, replaceable: true, solid: false, anim: 1 }));
R(31225, 'mangrove_roots', { orient: false, opaque: false, cutout: true, hardness: 0.7, tool: 'axe', sound: 'wood' });

// existing water plants are aquatic too (kelp, reef fans, sea pickles)
for (const n of ['kelp', 'tube_reef_fan', 'brain_reef_fan', 'bubble_reef_fan', 'fire_reef_fan', 'horn_reef_fan', 'dead_reef_fan', 'sea_pickle'])
  if (B[n] !== undefined && BLOCKS[B[n]]) BLOCKS[B[n]].aquatic = true;
export const BIOME_BLOCK_IDS = [31200, 31226];
