// Structures package content: medieval building blocks for castles, villages, manors, mines and dungeons.
// Blocks 227-252 (TENTATIVE range, see README id table: 227-299 sat unused between the core blocks and the
// mod range at 300; the lead confirms or moves BASE before release; every user refers to blocks by name).
// Registered in a fixed order on both threads through content/index.js. Painters follow the atlas rules:
// short hue-shifted ramps, deliberate clusters, light from the top-left.
import { registerBlock as R } from '../blocks.js';
import { addPainter } from '../textures.js';

export const MEDIEVAL_BASE = 227;
const hex = h => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16), 255];
const shade = (c, f, a) => [Math.max(0, Math.min(255, c[0] * f)), Math.max(0, Math.min(255, c[1] * f)), Math.max(0, Math.min(255, c[2] * f)), a ?? c[3] ?? 255];
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t, 255];
function paint(fn) {
  return (img, r) => {
    for (let i = 0; i < img.length; i++) img[i] = 0;
    const px = (x, y, c) => { x |= 0; y |= 0; if (x < 0 || y < 0 || x > 15 || y > 15) return; const i = (y * 16 + x) * 4; img[i] = c[0]; img[i + 1] = c[1]; img[i + 2] = c[2]; img[i + 3] = c[3] ?? 255; };
    fn(px, r);
  };
}
const P = (n, fn) => addPainter(n, paint(fn));
const IRON = hex('#4a4a52'), IRON_HI = hex('#8a8a96'), IRON_LO = hex('#26262c');
const OAK = hex('#9a6c3a'), OAK_DK = hex('#4a3018');

// ---- iron work ----
P('iron_bars', (px) => {
  for (const x of [1, 5, 9, 13]) for (let y = 0; y < 16; y++) { px(x, y, IRON); px(x + 1, y, y % 5 === 0 ? IRON_HI : shade(IRON, 0.8)); }
  for (const y of [2, 13]) for (let x = 0; x < 16; x++) { px(x, y, IRON_LO); px(x, y - 1, IRON); }
});
P('iron_chain', (px) => { for (let y = 0; y < 16; y++) { const k = (y >> 2) & 1; px(6 + k, y, IRON_HI); px(8 + k, y, IRON); if (y % 4 === 0) { px(7, y, IRON_LO); px(8, y, IRON_LO); } } });
P('chandelier', (px) => {
  for (let x = 1; x < 15; x++) { px(x, 9, IRON); px(x, 10, IRON_LO); }
  for (let y = 0; y < 9; y++) px(7, y, IRON);
  for (const x of [2, 7, 12]) { px(x, 8, hex('#efe2bc')); px(x, 7, hex('#efe2bc')); px(x, 6, hex('#ffd860')); px(x, 5, hex('#fff0a0')); }
  for (const x of [3, 11]) for (let y = 11; y < 13; y++) px(x, y, IRON);
});
P('weapon_rack', (px) => {
  for (let x = 0; x < 16; x++) { px(x, 3, OAK); px(x, 12, OAK); px(x, 13, OAK_DK); }
  for (const [x, c] of [[3, hex('#c0c4cc')], [8, hex('#a8acb4')], [12, OAK]]) for (let y = 1; y < 15; y++) px(x, y, y < 3 && x !== 12 ? hex('#e0e4ea') : c);
  px(2, 10, OAK_DK); px(4, 10, OAK_DK); px(7, 10, OAK_DK); px(9, 10, OAK_DK); px(11, 1, hex('#d8dce0')); px(13, 1, hex('#d8dce0'));
});

// ---- heraldry: four field colours, each with its own charge ----
const BANNERS = [['crimson', '#9a1e24', '#e8c050'], ['azure', '#22427e', '#e8e4d8'], ['gold', '#c89a28', '#5a1a14'], ['sable', '#26242a', '#c8ccd4']];
BANNERS.forEach(([n, f, c], k) => P('banner_' + n, (px, r) => {
  const F = hex(f), C = hex(c);
  for (let y = 0; y < 16; y++) for (let x = 1; x < 15; x++) {
    if (y > 12 && (y - 12) > Math.abs(x - 7.5) - 3 && Math.abs(x - 7.5) < 3.5) continue;      // swallow-tail notch
    let col = shade(F, 0.9 + r() * 0.12 - (x > 11 ? 0.12 : 0) + (x < 3 ? 0.08 : 0));
    const dx = x - 7.5, dy = y - 7;
    const charge = k === 0 ? Math.abs(dx) + Math.abs(dy) < 3.2                              // lozenge
      : k === 1 ? (Math.abs(dx) < 1 && y > 3 && y < 12) || (Math.abs(dy) < 1 && x > 3 && x < 12) // cross
      : k === 2 ? y > 4 && y < 10 && Math.abs(dx) < (y - 4) * 0.9 + 0.5 && Math.abs(dx) > (y - 4) * 0.9 - 1.5 // chevron
      : (dx * dx + dy * dy < 9 && dx * dx + dy * dy > 3);                                      // ring
    if (charge) col = shade(C, 0.95 + r() * 0.1);
    if (y === 0 || y === 1) col = shade(OAK, 0.9);
    px(x, y, col);
  }
}));

// ---- roofs and walls ----
const slate = (px, r) => {
  const A = hex('#3e4656'), Bc = hex('#525c70'), Hc = hex('#6c7890');
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    const row = y >> 2, off = (row & 1) * 3, cx = ((x + off) % 6 + 6) % 6, ly = y & 3;
    let c = mix(A, Bc, ((Math.floor((x + off) / 6) * 7 + row * 13) % 5) / 5);
    if (ly === 3) c = shade(A, 0.62); else if (cx === 0) c = shade(c, 0.78); else if (ly === 0 && cx < 4) c = mix(c, Hc, 0.6);
    px(x, y, shade(c, 0.94 + r() * 0.1));
  }
};
P('slate_tiles', slate);
const clayTiles = (px, r) => {
  const A = hex('#8a3a24'), Bc = hex('#b0522e'), Hc = hex('#d4784a');
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    const row = y >> 2, off = (row & 1) * 2, cx = ((x + off) % 4 + 4) % 4, ly = y & 3;
    let c = mix(A, Bc, cx === 1 || cx === 2 ? 0.8 : 0.2);
    if (cx === 1 && ly < 2) c = mix(c, Hc, 0.7);
    if (ly === 3) c = shade(A, 0.6);
    px(x, y, shade(c, 0.93 + r() * 0.12));
  }
};
P('clay_tiles', clayTiles);
P('wattle_daub', (px, r) => {
  const W = hex('#d8ccb0'), BEAM = hex('#4a3420');
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) px(x, y, shade(W, 0.9 + r() * 0.12 - (((x * 3 + y * 5) % 11) === 0 ? 0.1 : 0)));
  for (let k = 0; k < 16; k++) { px(k, 0, BEAM); px(k, 15, shade(BEAM, 0.8)); px(0, k, BEAM); px(15, k, shade(BEAM, 0.8)); }
  for (let k = 1; k < 15; k++) { px(k, k, BEAM); px(k + 1, k, shade(BEAM, 1.2)); }
});
P('charred_planks', (px, r) => {
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    const seam = (y & 3) === 3, ember = r() < 0.025;
    px(x, y, ember ? hex('#a8401a') : seam ? hex('#0e0c0c') : shade(hex('#2c2420'), 0.8 + r() * 0.4 + ((x * 7 + (y >> 2) * 5) % 9 === 0 ? 0.3 : 0)));
  }
});
P('bone_pile', (px, r) => {
  const BN = hex('#d8d0b8');
  for (let k = 0; k < 7; k++) { const x0 = Math.floor(r() * 12), y0 = 6 + Math.floor(r() * 9), L = 3 + Math.floor(r() * 4); for (let t = 0; t < L; t++) px(x0 + t, y0, shade(BN, 0.8 + r() * 0.3)); px(x0 - 1, y0, BN); px(x0 + L, y0, BN); }
  for (let y = 1; y < 7; y++) for (let x = 5; x < 11; x++) px(x, y, shade(BN, 0.95));
  px(6, 3, hex('#2a2420')); px(9, 3, hex('#2a2420')); px(7, 5, hex('#5a5040')); px(8, 5, hex('#5a5040'));
});
P('altar_stone', (px, r) => {
  const S = hex('#5c5a62');
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) px(x, y, shade(S, 0.85 + r() * 0.12 - (y > 12 ? 0.15 : 0) + (y < 2 ? 0.2 : 0)));
  for (let x = 2; x < 14; x++) px(x, 3, shade(S, 0.6));
  for (let y = 5; y < 11; y++) for (let x = 5; x < 11; x++) { const d = Math.hypot(x - 7.5, y - 7.5); if (d < 3) px(x, y, d < 1.4 ? hex('#3a1e4a') : hex('#1c1820')); }
});

// ---- registration (order fixed) ----
const b = MEDIEVAL_BASE;
const thin = { shape: 'boxes', opaque: false, cutout: true, filter: 0 };
R(b + 0, 'iron_bars', Object.assign({ tex: 'iron_bars', boxes: [[7, 0, 0, 9, 16, 16], [0, 0, 7, 16, 16, 9]], hardness: 5, tool: 'pick', sound: 'stone' }, thin));
R(b + 1, 'iron_chain', Object.assign({ tex: 'iron_chain', boxes: [[6, 0, 6, 10, 16, 10]], solid: false, climb: true, hardness: 3, tool: 'pick' }, thin));
R(b + 2, 'chandelier', Object.assign({ tex: 'chandelier', boxes: [[1, 2, 1, 15, 7, 15], [7, 7, 7, 9, 16, 9]], solid: false, light: 14, hardness: 1, tool: 'pick' }, thin));
BANNERS.forEach(([n], k) => {
  R(b + 3 + k * 2, `banner_${n}_x`, Object.assign({ tex: 'banner_' + n, boxes: [[0, 0, 7, 16, 16, 9]], solid: false, hardness: 0.8, sound: 'wool', display: n[0].toUpperCase() + n.slice(1) + ' Banner' }, thin));
  R(b + 4 + k * 2, `banner_${n}_z`, Object.assign({ tex: 'banner_' + n, boxes: [[7, 0, 0, 9, 16, 16]], solid: false, hardness: 0.8, sound: 'wool', drop: b + 3 + k * 2, hidden: true, display: n[0].toUpperCase() + n.slice(1) + ' Banner' }, thin));
});
const stairBoxes = d => [[0, 0, 0, 16, 8, 16], [[8, 8, 0, 16, 16, 16], [0, 8, 0, 8, 16, 16], [0, 8, 8, 16, 16, 16], [0, 8, 0, 16, 16, 8]][d]];
R(b + 11, 'slate_tiles', { tex: 'slate_tiles', hardness: 2, tool: 'pick' });
for (let d = 0; d < 4; d++) R(b + 12 + d, `slate_stairs_${d}`, { tex: 'slate_tiles', shape: 'boxes', boxes: stairBoxes(d), hardness: 2, tool: 'pick', drop: b + 12, roofStairs: { base: b + 12, dir: d }, display: 'Slate Stairs', hidden: d > 0 });
R(b + 16, 'clay_tiles', { tex: 'clay_tiles', hardness: 1.5, tool: 'pick' });
for (let d = 0; d < 4; d++) R(b + 17 + d, `clay_tile_stairs_${d}`, { tex: 'clay_tiles', shape: 'boxes', boxes: stairBoxes(d), hardness: 1.5, tool: 'pick', drop: b + 17, roofStairs: { base: b + 17, dir: d }, display: 'Clay Tile Stairs', hidden: d > 0 });
R(b + 21, 'wattle_daub', { tex: 'wattle_daub', hardness: 1.2, tool: 'axe', sound: 'wood' });
R(b + 22, 'weapon_rack', Object.assign({ tex: 'weapon_rack', boxes: [[0, 0, 6, 16, 16, 10]], hardness: 1.5, tool: 'axe', sound: 'wood' }, thin));
R(b + 23, 'charred_planks', { tex: 'charred_planks', hardness: 1.5, tool: 'axe', sound: 'wood' });
R(b + 24, 'bone_pile', Object.assign({ tex: 'bone_pile', boxes: [[1, 0, 1, 15, 5, 15]], solid: false, hardness: 0.5, sound: 'gravel', drop: 1014 }, thin));
R(b + 25, 'altar_stone', { tex: 'altar_stone', hardness: 4, tool: 'pick' });
export const MEDIEVAL_COUNT = 26;

// ---- old chests in bad state (ruins): weathered, rotten and mossy, broken lid. They open like any chest
// (ui 'chest'); worn loot comes from structures.js lootAt. Rotten and broken ones fall apart when broken:
// their contents spill (onBreak materialises the generated loot first) and a few planks drop.
// Ids 112-114 (TENTATIVE: the free stair-family slots after stone_brick_stairs; the lead confirms).
export const ROTTEN_BASE = 112;
const WOOD_OLD = hex('#6e5434'), WOOD_ROT = hex('#4e4030'), BAND = hex('#3e3a36'), RUST = hex('#7a4a2a'), MOSS = hex('#4e6a2a');
const boards = (px, r, base, rot, moss) => {
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    const seam = (y % 4) === 3, knot = r() < 0.03, hole = rot > 0 && r() < rot * 0.08;
    let c = shade(base, 0.82 + r() * 0.2 - (seam ? 0.3 : 0) - (knot ? 0.2 : 0));
    if (moss && r() < moss * (y > 9 ? 1.4 : 0.6)) c = shade(MOSS, 0.8 + r() * 0.4);
    px(x, y, hole ? [18, 14, 10, 255] : c);
  }
};
const bands = (px, rust) => { for (let k = 0; k < 16; k++) { px(0, k, rust ? RUST : BAND); px(15, k, rust ? RUST : BAND); px(k, 0, BAND); px(k, 15, shade(BAND, 0.8)); } };
P('old_chest_side', (px, r) => { boards(px, r, WOOD_OLD, 0.3, 0.15); bands(px, true); });
P('old_chest_top', (px, r) => { boards(px, r, shade(WOOD_OLD, 1.05), 0.2, 0.25); bands(px, true); });
P('old_chest_front', (px, r) => { boards(px, r, WOOD_OLD, 0.3, 0.15); bands(px, true); for (let y = 5; y < 9; y++) for (let x = 6; x < 10; x++) px(x, y, y === 5 || x === 6 ? hex('#8a7a5a') : RUST); });
P('rotten_chest_side', (px, r) => { boards(px, r, WOOD_ROT, 1, 0.55); bands(px, true); for (let k = 0; k < 4; k++) px(Math.floor(r() * 16), 12 + Math.floor(r() * 4), shade(MOSS, 1.2)); });
P('rotten_chest_top', (px, r) => { boards(px, r, WOOD_ROT, 1, 0.8); bands(px, true); });
P('rotten_chest_front', (px, r) => { boards(px, r, WOOD_ROT, 1, 0.5); bands(px, true); for (let y = 5; y < 8; y++) px(8, y, RUST); });
P('broken_chest_top', (px, r) => { boards(px, r, WOOD_ROT, 0.6, 0.3); bands(px, true); for (let y = 2; y < 14; y++) for (let x = 3 + (y & 1); x < 12 - (y % 3); x++) px(x, y, shade([28, 22, 16, 255], 0.8 + r() * 0.4)); });
P('broken_chest_side', (px, r) => { boards(px, r, WOOD_ROT, 0.6, 0.3); bands(px, true); for (let x = 0; x < 16; x++) for (let y = 0; y < 3 + ((x * 7) % 4); y++) px(x, y, [0, 0, 0, 0]); });
const CH = [[1, 0, 1, 15, 14, 15]];
const onBreak = ({ x, y, z, game }) => { try { game.blockEntity?.(x, y, z, 'chest'); } catch (e) { /* the loot is optional */ } };
const rb = ROTTEN_BASE;
R(rb + 0, 'old_chest', { tex: { top: 'old_chest_top', side: 'old_chest_side', front: 'old_chest_front' }, hardness: 2, tool: 'axe', sound: 'wood', ui: 'chest', shape: 'boxes', boxes: CH, opaque: false, filter: 0, onBreak, display: 'Old Chest', rotten: 1 });
R(rb + 1, 'rotten_chest', { tex: { top: 'rotten_chest_top', side: 'rotten_chest_side', front: 'rotten_chest_front' }, hardness: 1, tool: 'axe', sound: 'wood', ui: 'chest', shape: 'boxes', boxes: CH, opaque: false, filter: 0, onBreak, drop: 5, dropN: [1, 3], display: 'Rotten Chest', rotten: 2 });
R(rb + 2, 'broken_chest', { tex: { top: 'broken_chest_top', side: 'broken_chest_side', front: 'rotten_chest_front' }, hardness: 0.8, tool: 'axe', sound: 'wood', ui: 'chest', shape: 'boxes', boxes: [[1, 0, 1, 15, 11, 15]], opaque: false, filter: 0, onBreak, drop: 5, dropN: [0, 2], display: 'Broken Chest', rotten: 3 });

// ---- tide sponge (classic sponge): ids 31700-31701, orient: false. A dry sponge drinks the water round it
// (taxicab range 7, up to 65 blocks) and turns wet; a wet one dries in a kiln, or at once in the Ember Realm.
const SPONGE = hex('#c8b45a'), SPONGE_WET = hex('#8a8a3a');
const spongeP = (base) => (px, r) => { for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { const hole = ((x * 7 + y * 13) % 11 === 0) || ((x * 3 + y * 5) % 17 === 0); px(x, y, hole ? shade(base, 0.55) : shade(base, 0.85 + r() * 0.25)); } };
P('tide_sponge', spongeP(SPONGE)); P('wet_tide_sponge', spongeP(SPONGE_WET));
const isWater = d => d && d.liquid && (d.fluid === 'water' || /water|bubble/.test(d.name));
export function spongeAbsorb(get, x, y, z, limit = 65, range = 7) {
  const out = [], seen = new Set([x + ',' + y + ',' + z]), q = [[x, y, z, 0]];
  while (q.length && out.length < limit) {
    const [a, b, c, d] = q.shift();
    for (const [dx, dy, dz] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) {
      const nx = a + dx, ny = b + dy, nz = c + dz, k = nx + ',' + ny + ',' + nz;
      if (seen.has(k) || d + 1 > range) continue; seen.add(k);
      if (!isWater(BLOCKS_REF[get(nx, ny, nz)])) continue;
      out.push([nx, ny, nz]); if (out.length >= limit) break;
      q.push([nx, ny, nz, d + 1]);
    }
  }
  return out;
}
import { BLOCKS as BLOCKS_REF } from '../blocks.js';
R(31700, 'tide_sponge', { orient: false, tex: 'tide_sponge', hardness: 0.6, sound: 'grass', display: 'Tide Sponge',
  onPlace: ({ x, y, z, game }) => { const w = game.world, cells = spongeAbsorb((a, b, c) => w.get(a, b, c), x, y, z); if (!cells.length) return; w.setMany(cells.map(([a, b, c]) => [a, b, c, 0]).concat([[x, y, z, 31701]])); game.audio?.play?.('splash'); } });
R(31701, 'wet_tide_sponge', { orient: false, tex: 'wet_tide_sponge', hardness: 0.6, sound: 'grass', display: 'Wet Tide Sponge',
  onPlace: ({ x, y, z, game }) => { if (game.world.dim === 1) { game.world.setMany([[x, y, z, 31700]]); game.particles?.burst?.(x + 0.5, y + 1, z + 0.5, 0xdddddd, 10); game.audio?.play?.('fuse'); } } });
// a wet sponge dries in a kiln (the recipe tables load after all content)
import('../recipes.js').then(m => { if (m.SMELT) m.SMELT[31701] = 31700; }).catch(() => {});

// ---- pantry shelf: id 31702 (orient: true). Open shelves of baskets and crates in kitchens and cellars; it opens
// like a chest for the food family (baskets, provision crates, food; ui 'chest' with accepts: 'food' for the
// container UI). Structures fill it with the house's provisions (structgen interior.js, table 'pantry').
const PANTRY = hex('#7a5a36');
P('pantry_shelf_side', (px, r) => { boards(px, r, PANTRY, 0, 0); for (const y of [4, 10]) for (let x = 0; x < 16; x++) px(x, y, shade(PANTRY, 0.6)); });
P('pantry_shelf_front', (px, r) => {
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) px(x, y, shade(PANTRY, y === 0 || y === 5 || y === 10 || y === 15 || x === 0 || x === 15 ? 0.7 : 0.35));
  // baskets (wicker) and a crate on the shelves
  for (const [x0, y0, c] of [[2, 1, '#b08a4a'], [8, 1, '#c89a52'], [2, 6, '#9a7a42'], [9, 6, '#6e5434'], [3, 11, '#b08a4a'], [9, 11, '#c86a3a']]) for (let y = y0; y < y0 + 4; y++) for (let x = x0; x < x0 + 5; x++) px(x, y, shade(hex(c), 0.8 + 0.3 * ((x + y) & 1)));
});
R(31702, 'pantry_shelf', { tex: { top: 'pantry_shelf_side', side: 'pantry_shelf_side', front: 'pantry_shelf_front' }, hardness: 2, tool: 'axe', sound: 'wood', ui: 'chest', accepts: 'food', display: 'Pantry Shelf' });
