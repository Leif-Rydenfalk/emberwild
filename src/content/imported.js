// World import (src/mcimport/): blocks that saves from the classic block game need and Emberwild did
// not have yet, under our own names and painters (blocks 2100-3999, items counted down from 3999).
// Registered in a fixed order on both threads (content/index.js imports this last).
//
// APPEND ONLY. Ids are given out in the order of the calls below (ids are what imported worlds
// store), so never reorder, never delete; add new entries at the end. A name that another package
// registered first is not registered again: its id is reused (the slot stays taken, so later ids
// never move). test/mcimport.test.mjs checks that no name here is also registered elsewhere.
//
// State lives in ids, like doors and stairs in blocks.js:
//   slab family     base+0 bottom half, base+1 top half (a double slab is the full block)
//   stairs family   base + half*4 + dir   (dir 0 +x high side, 1 -x, 2 +z, 3 -z; half 1 = upside down)
//   door family     base + axis*4 + open*2 + upper   (same as the oak door at 90)
//   trapdoor family base closed on the floor, base+1+f open against side f, base+5 closed at the top
//   gate family     base + axis*2 + open   (same as the oak fence gate)
// FAMILY[material] lists the ids of every shape of one material (existing ids are reused), and the
// mapper (src/mcimport/blockmap.js) reads it.
import { CAMPFIRE_BOXES } from './campfire_model.js';
import { orientedId } from '../orient.js';
// The packages content/index.js registers before this one, in the same order: imported.js reads their blocks
// (oak fence gate, slabs, walls, copper...) while it registers. Importing them here keeps that order whatever
// module reaches this file first (a bundle chunk, the import worker, a test); through index.js they are no-ops.
import './alchemy.js';
import './building.js';
import './mobs.js';
import './farming.js';
import './fluids.js';
import './medieval.js';
import './worldgen_extra.js';
import './kitchen.js';
import { registerBlock, registerItem, BY_NAME, BLOCKS, ITEMS, TEX } from '../blocks.js';
import * as TX from '../textures.js';
import { BE_TYPES, HOOKS } from '../registry.js';

export const IMPORT_BLOCK_BASE = 2100, IMPORT_ITEM_TOP = 3999;
let nextBlock = IMPORT_BLOCK_BASE, nextItem = IMPORT_ITEM_TOP;
export const IMPORTED = { blocks: [], items: [], tiles: [], tilesSkipped: [] };

export const REUSED = [];
export const CLASHES = [];   // ids in this range another package already held (left to them; tests fail on any)
function add(name, o = {}) {
  const id = nextBlock++;
  if (BY_NAME[name] !== undefined) { REUSED.push(name); return BY_NAME[name]; }
  if (BLOCKS[id] || ITEMS[id]) { CLASHES.push(id + ' ' + name + ' (held by ' + (ITEMS[id] || BLOCKS[id]).name + ')'); console.error('imported.js: id ' + id + ' taken, ' + name + ' not registered'); return 0; }
  registerBlock(id, name, o);
  IMPORTED.blocks.push(id);
  return id;
}
function addItem(name, o = {}) {
  const id = nextItem--;
  if (BY_NAME[name] !== undefined) { REUSED.push(name); return BY_NAME[name]; }
  if (BLOCKS[id] || ITEMS[id]) { CLASHES.push(id + ' ' + name + ' (held by ' + (ITEMS[id] || BLOCKS[id]).name + ')'); console.error('imported.js: id ' + id + ' taken, ' + name + ' not registered'); return 0; }
  registerItem(id, name, o);
  IMPORTED.items.push(id);
  return id;
}

// ---------- tiles: a fixed budget so the atlas keeps room for terrain variants ----------
// The atlas is COLS x COLS tiles (1024) and already full (2026-11-26: 943 base tiles, variants fill
// the rest to 1008). Until the engine grows it (textures.js exporting ATLAS_ROWS > 32), the import
// paints no new tiles: every new block falls back to a near existing texture (colours keep their
// colour through the wool tiles). With ATLAS_ROWS >= 64 every painter below is used.
// The cap is a constant (never measured at run time), so both threads choose the same textures.
let ROWS = 32;
try { ROWS = TX.ATLAS_ROWS || 32; } catch { /* textures.js still evaluating (circular import): keep 32 */ }
export const TILE_CAP = ROWS > 32 ? 4096 : 0;
let tilesUsed = 0;
function tile(name, painter, fallback) {
  if (tilesUsed >= TILE_CAP) { IMPORTED.tilesSkipped.push(name); return fallback; }
  tilesUsed++; IMPORTED.tiles.push(name);
  // textures.js STONES (shared calm chiselled stone kit) wins for stone tiles; read lazily at paint time
  const own = painter ? paint(painter) : null;
  // no stone painter and no own painter (yet): draw the fallback tile, never crash the atlas
  if (!own && !(TX.STONES && TX.STONES[name]) && !(TX.VALUABLE && TX.VALUABLE[name])) return fallback;
  TX.addPainter(name, (img, r, k) => { const f = (TX.STONES && TX.STONES[name]) || own || (TX.VALUABLE && TX.VALUABLE[name]); if (f) f(img, r, k); });
  return name;
}

// ---------- painter kit (16x16, medieval pixel style) ----------
const hex = h => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16), 255];
const sh = (c, f, a) => [Math.max(0, Math.min(255, c[0] * f)), Math.max(0, Math.min(255, c[1] * f)), Math.max(0, Math.min(255, c[2] * f)), a ?? c[3] ?? 255];
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t, 255];
function paint(fn) {
  return (img, r) => {
    for (let i = 0; i < img.length; i++) img[i] = 0;
    const px = (x, y, c) => { x |= 0; y |= 0; if (x < 0 || y < 0 || x > 15 || y > 15) return; const i = (y * 16 + x) * 4; img[i] = c[0]; img[i + 1] = c[1]; img[i + 2] = c[2]; img[i + 3] = c[3] ?? 255; };
    fn(px, r);
  };
}
const fill = (px, r, c, v = 0.1) => { for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) px(x, y, sh(c, 1 - v + r() * v * 2)); };
const speck = (px, r, c, n, s = 1) => { for (let k = 0; k < n; k++) { const x = r() * 16, y = r() * 16; for (let a = 0; a < s; a++) px(x + a, y, sh(c, 0.92 + r() * 0.16)); } };
const bevel = (px, c) => { for (let k = 0; k < 16; k++) { px(k, 0, sh(c, 1.18)); px(0, k, sh(c, 1.12)); px(k, 15, sh(c, 0.72)); px(15, k, sh(c, 0.78)); } };
const P = {
  rock: (c, a, b, v = 0.12) => (px, r) => { fill(px, r, c, v); speck(px, r, a, 22, 2); if (b) speck(px, r, b, 12); },
  polished: (c) => (px, r) => { fill(px, r, c, 0.05); bevel(px, c); for (let k = 3; k < 13; k++) px(k, 3 + ((k * 5) % 9), sh(c, 1.06)); },
  bricks: (c, m = sh(c, 0.6)) => (px, r) => {
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      const row = y >> 2, off = row & 1 ? 4 : 0, mort = (y & 3) === 3 || ((x + off) & 7) === 7;
      px(x, y, mort ? sh(m, 0.95 + r() * 0.1) : sh(c, 0.88 + r() * 0.2 + ((y & 3) === 0 ? 0.08 : 0)));
    }
  },
  tiles: (c) => (px, r) => { for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { const e = (x & 7) === 7 || (y & 7) === 7; px(x, y, e ? sh(c, 0.55) : sh(c, 0.9 + r() * 0.15 + ((x & 7) === 0 || (y & 7) === 0 ? 0.12 : 0))); } },
  plaster: (c) => (px, r) => { fill(px, r, c, 0.035); for (let k = 0; k < 5; k++) px(r() * 16, r() * 16, sh(c, 0.94)); },
  powder: (c) => (px, r) => { fill(px, r, c, 0.16); speck(px, r, sh(c, 1.2), 30); speck(px, r, sh(c, 0.75), 30); },
  clay: (c) => (px, r) => { for (let y = 0; y < 16; y++) { const band = 0.95 + ((y * 7) % 5) * 0.015; for (let x = 0; x < 16; x++) px(x, y, sh(c, band - 0.05 + r() * 0.1)); } },
  glazed: (c, d) => (px, r) => {
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      const u = Math.min(x, 15 - x), v = Math.min(y, 15 - y), ring = Math.abs(u - v) < 1.5 || (u > 4 && v > 4 && (u + v) % 6 < 2);
      px(x, y, ring ? sh(d, 0.95 + r() * 0.1) : sh(c, 0.95 + r() * 0.08 + (u === 0 || v === 0 ? 0.15 : 0)));
    }
  },
  planks: (c) => (px, r) => { for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { const seam = (y & 3) === 3, joint = (x + ((y >> 2) * 5)) % 16 === 0; px(x, y, seam || joint ? sh(c, 0.62) : sh(c, 0.88 + r() * 0.14 + (((x * 3 + y) % 7) === 0 ? -0.08 : 0))); } },
  bark: (c) => (px, r) => { for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { const g = ((x * 5 + (y >> 2) * 3) % 4) === 0; px(x, y, sh(c, g ? 0.68 : 0.9 + r() * 0.18)); } },
  ringtop: (c, b) => (px, r) => { for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { const d = Math.max(Math.abs(x - 7.5), Math.abs(y - 7.5)); px(x, y, d > 6.5 ? sh(b, 0.9 + r() * 0.1) : sh(c, (Math.floor(d) % 2 ? 0.86 : 1) + r() * 0.08)); } },
  ore: (stone, ore, v = 0.12) => (px, r) => { fill(px, r, stone, v); for (let k = 0; k < 5; k++) { const x = 2 + r() * 11, y = 2 + r() * 11; px(x, y, ore); px(x + 1, y, sh(ore, 0.8)); px(x, y + 1, sh(ore, 1.15)); } },
  turf: (top, spot) => (px, r) => { fill(px, r, top, 0.14); speck(px, r, spot, 14); },
  glow: (c, d) => (px, r) => { for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { const t = Math.hypot(x - 7.5, y - 7.5) / 10; px(x, y, mix(c, d, Math.min(1, t + r() * 0.15))); } },
  plant: (stem, bloom) => (px, r) => { for (let y = 6; y < 16; y++) px(7 + (y % 3 === 0 ? 1 : 0), y, stem); for (let k = 0; k < 3; k++) { px(5 + k * 3, 10 - k, stem); } for (const [x, y] of [[7, 3], [6, 4], [8, 4], [7, 5], [7, 4]]) px(x, y, bloom); },
  coral: (c) => (px, r) => { for (let k = 0; k < 4; k++) { let x = 3 + k * 3, y = 15; while (y > 3 + r() * 4) { px(x, y, sh(c, 0.9 + r() * 0.2)); y--; if (r() < 0.3) x += r() < 0.5 ? -1 : 1; } px(x, y, sh(c, 1.25)); } },
  rune: (c, g) => (px, r) => { fill(px, r, c, 0.08); bevel(px, c); for (const [x, y] of [[7, 3], [7, 4], [7, 5], [7, 6], [7, 7], [7, 8], [7, 9], [7, 10], [7, 11], [7, 12], [5, 5], [6, 6], [9, 5], [8, 6], [5, 10], [6, 9], [9, 10], [8, 9]]) px(x, y, g); },
};

// ---------- helpers over existing blocks ----------
const tname = (id, f) => TEX.names[BLOCKS[id].tiles[f]];
const texOf = id => { const d = BLOCKS[id]; return { top: tname(id, 'top'), bottom: tname(id, 'bottom'), side: tname(id, 'side'), front: tname(id, 'side') }; };
const sideTex = id => tname(id, 'side');
const like = (id, o = {}) => { const d = BLOCKS[id]; return Object.assign({ hardness: d.hardness, tool: d.tool, tier: d.tier, sound: d.sound }, o); };
const B = n => { const id = BY_NAME[n]; if (id === undefined) throw new Error('imported.js: missing base block ' + n); return id; };
const has = n => BY_NAME[n] !== undefined;

// FAMILY[material] = { full, slab: [bottom, top], stairs: [8], wall, fence, gate, door, trapdoor, pane }
export const FAMILY = {};
const fam = m => (FAMILY[m] ||= {});

const SLAB_B = [[0, 0, 0, 16, 8, 16]], SLAB_T = [[0, 8, 0, 16, 16, 16]];
const STAIR_HI = [[8, 0, 0, 16, 16, 16], [0, 0, 0, 8, 16, 16], [0, 0, 8, 16, 16, 16], [0, 0, 0, 16, 16, 8]];
const stairBoxes = (dir, top) => {
  const hi = STAIR_HI[dir];
  return top ? [[0, 8, 0, 16, 16, 16], [hi[0], 0, hi[2], hi[3], 8, hi[5]]] : [[0, 0, 0, 16, 8, 16], [hi[0], 8, hi[2], hi[3], 16, hi[5]]];
};
const WALL = { shape: 'boxes', boxes: [[4, 0, 4, 12, 16, 12], [5, 0, 0, 11, 13, 16], [0, 0, 5, 16, 13, 11]], collide: [[4, 0, 4, 12, 24, 12], [5, 0, 0, 11, 24, 16], [0, 0, 5, 16, 24, 11]] };
const FENCE = { shape: 'boxes', boxes: [[6, 0, 6, 10, 16, 10], [6, 12, 0, 10, 15, 16], [0, 12, 6, 16, 15, 10], [6, 6, 0, 10, 9, 16], [0, 6, 6, 16, 9, 10]], collide: [[6, 0, 6, 10, 24, 10]] };
const PANE = { shape: 'boxes', boxes: [[7, 0, 0, 9, 16, 16], [0, 0, 7, 16, 16, 9]], cutout: true };
const TRAP_OPEN = [[13, 0, 0, 16, 16, 16], [0, 0, 0, 3, 16, 16], [0, 0, 13, 16, 16, 16], [0, 0, 0, 16, 16, 3]];
const title = n => n.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase());

function slabs(m, fullId, base = m, existingBottom) {
  const f = fam(m); f.full ??= fullId;
  const t = texOf(fullId), o = like(fullId, { tex: t, shape: 'boxes' });
  const bottom = existingBottom ?? add(base + '_slab', Object.assign({}, o, { boxes: SLAB_B, slab: base }));
  const top = add(base + '_slab_top', Object.assign({}, o, { boxes: SLAB_T, slab: base, drop: bottom, hidden: true, display: title(base) + ' Slab' }));
  f.slab = [bottom, top];
}
function stairs(m, fullId, base = m, existingBase) {
  const f = fam(m); f.full ??= fullId;
  const t = texOf(fullId), ids = [];
  for (let dir = 0; dir < 4; dir++) ids.push(existingBase !== undefined ? existingBase + dir : add(`${base}_stairs_${dir}`, like(fullId, { tex: t, shape: 'boxes', boxes: stairBoxes(dir, 0), display: title(base) + ' Stairs', hidden: dir > 0, drop: dir ? ids[0] : undefined })));
  for (let dir = 0; dir < 4; dir++) ids.push(add(`${base}_stairs_top_${dir}`, like(fullId, { tex: t, shape: 'boxes', boxes: stairBoxes(dir, 1), display: title(base) + ' Stairs', hidden: true, drop: ids[0] })));
  f.stairs = ids;
}
function wall(m, fullId, base = m) { const f = fam(m); f.full ??= fullId; f.wall = add(base + '_wall', like(fullId, Object.assign({ tex: sideTex(fullId), wall: true }, WALL))); }
function fence(m, fullId, base = m) { const f = fam(m); f.full ??= fullId; f.fence = add(base + '_fence', like(fullId, Object.assign({ tex: sideTex(fullId), icon: sideTex(fullId) }, FENCE))); }
function gate(m, fullId, base = m) {
  const f = fam(m), t = sideTex(fullId), ids = [];
  for (let axis = 0; axis < 2; axis++) for (let open = 0; open < 2; open++) {
    const posts = axis === 0 ? [[0, 0, 7, 2, 16, 9], [14, 0, 7, 16, 16, 9]] : [[7, 0, 0, 9, 16, 2], [7, 0, 14, 9, 16, 16]];
    const bar = axis === 0 ? [[2, 6, 7, 14, 9, 9], [2, 12, 7, 14, 15, 9]] : [[7, 6, 2, 9, 9, 14], [7, 12, 2, 9, 15, 14]];
    const boxes = open ? posts : posts.concat(bar), collide = open ? posts.map(b => [b[0], 0, b[2], b[3], 24, b[5]]) : [axis === 0 ? [0, 0, 6, 16, 24, 10] : [6, 0, 0, 10, 24, 16]];
    ids.push(add(`${base}_fence_gate_${axis}${open}`, like(fullId, { tex: t, icon: t, shape: 'boxes', boxes, collide, drop: ids[0], hidden: axis + open > 0, display: title(base) + ' Fence Gate', gate: { axis, open, base: ids[0] ?? nextBlock } })));
  }
  f.gate = ids;
}
function door(m, texId, base = m, o = {}) {
  const f = fam(m), t = typeof texId === 'string' || (texId && typeof texId === 'object') ? texId : sideTex(texId), ids = [];
  const item = addItem(base + '_door', { places: nextBlock, display: title(base) + ' Door', icon: 'item_oak_door' });
  for (let axis = 0; axis < 2; axis++) for (let open = 0; open < 2; open++) for (let up = 0; up < 2; up++) {
    const panelX = (axis === 0) !== (open === 1), box = panelX ? [0, 0, 0, 16, 16, 3] : [0, 0, 0, 3, 16, 16];
    ids.push(add(`${base}_door_${axis}${open}${up}`, Object.assign({ tex: typeof t === 'object' ? (up ? t.up : t.down) : t, shape: 'boxes', boxes: [box], hardness: 3, tool: 'axe', sound: 'wood', drop: item, door: { axis, open, up }, display: title(base) + ' Door', icon: 'item_oak_door', hidden: true }, o)));
  }
  f.door = ids; f.doorItem = item;
}
function trapdoor(m, texId, base = m, o = {}, existing) {
  const f = fam(m), t = typeof texId === 'string' ? texId : sideTex(texId), ids = [];
  const b0 = existing ?? nextBlock;
  const mk = (n, box, extra) => add(n, Object.assign({ tex: t, shape: 'boxes', boxes: [box], hardness: 3, tool: 'axe', sound: 'wood', display: title(base) + ' Trapdoor' }, o, extra));
  if (existing !== undefined) for (let k = 0; k < 5; k++) ids.push(existing + k);
  else {
    ids.push(mk(base + '_trapdoor', [0, 0, 0, 16, 3, 16], { trapdoor: { open: 0, base: b0 } }));
    TRAP_OPEN.forEach((box, fi) => ids.push(mk(`${base}_trapdoor_open_${fi}`, box, { drop: b0, hidden: true, climb: true, trapdoor: { open: 1, f: fi, base: b0 } })));
  }
  ids.push(mk(base + '_trapdoor_top', [0, 13, 0, 16, 16, 16], { drop: b0, hidden: true, trapdoor: { open: 0, base: b0 } }));
  f.trapdoor = ids;
}
function pane(m, glassTex, base = m, o = {}) { fam(m).pane = add(base + '_pane', Object.assign({ tex: glassTex, icon: glassTex, hardness: 0.3, sound: 'glass', drop: 0 }, PANE, o)); }

// ================= 1. stones and other full blocks =================
const STONE = hex('#7c7c80');
const full = (name, painter, fallbackTex, o = {}) => add(name, Object.assign({ tex: tile(name, painter, fallbackTex), hardness: 1.5, tool: 'pick' }, o));
const granite = full('granite', P.rock(hex('#9a6a58'), hex('#c09080'), hex('#5a3a30')), 'rust_clay');
const polGranite = full('polished_granite', P.polished(hex('#a06e5c')), 'rust_clay');
const diorite = full('diorite', P.rock(hex('#c8c6c0'), hex('#8a8a88'), hex('#f0f0ec')), 'quartz_block');
const polDiorite = full('polished_diorite', P.polished(hex('#cfcdc8')), 'quartz_block');
const andesite = full('andesite', P.rock(hex('#86888a'), hex('#a8aaa8'), hex('#5a5c5e')), 'stone');
const polAndesite = full('polished_andesite', P.polished(hex('#8a8c8e')), 'stone');
const tuff = full('tuff', P.rock(hex('#6c6d66'), hex('#8a8a7c'), hex('#4c4d48'), 0.08), 'duskstone');
const polTuff = full('polished_tuff', P.polished(hex('#6e7068')), 'polished_duskstone');
const tuffBricks = full('tuff_bricks', P.bricks(hex('#6a6c64')), 'duskstone_bricks');
const calcite = full('calcite', P.rock(hex('#e0e0da'), hex('#c8c8c0'), null, 0.05), 'quartz_block', { hardness: 0.75 });
const dripstone = full('dripstone_block', P.rock(hex('#86684e'), hex('#a08064'), hex('#5e4836')), 'umber_clay');
const smoothStone = full('smooth_stone', P.polished(hex('#9e9ea0')), 'stone', { hardness: 2 });
const redSandstone = full('red_sandstone', P.bricks(hex('#b5622a'), hex('#94501f')), 'red_sand', { hardness: 0.8 });
const soot = full('soot_stone', P.rock(hex('#2e2a30'), hex('#423c44'), hex('#1a181c')), 'abyssal_basalt');
const polSoot = full('polished_soot_stone', P.polished(hex('#38343c')), 'abyssal_basalt');
const sootBricks = full('soot_bricks', P.bricks(hex('#3a363e'), hex('#1e1c20')), 'ashen_bricks');
const bloodBricks = full('blood_ember_bricks', P.bricks(hex('#5a1416'), hex('#2a0808')), 'ember_bricks', { hardness: 2 });
const violetTiles = full('violet_pale_tiles', P.tiles(hex('#a77ca8')), 'pale_bricks', { hardness: 1.5 });
const cutCopper = ['', 'tarnished_', 'weathered_', 'verdigris_'].map((s, i) => full(`cut_${s}copper`, P.tiles([hex('#c06c48'), hex('#a8826a'), hex('#6e9a7a'), hex('#4fa890')][i]), ['copper_block', 'tarnished_copper', 'weathered_copper', 'verdigris_copper'][i], { hardness: 3, tier: 1, copper: i }));
const caneMosaic = full('cane_mosaic', P.tiles(hex('#c8b450')), 'thatch', { tool: 'axe', sound: 'wood' });
const canePlanks = full('cane_planks', P.planks(hex('#c4ae4a')), 'thatch', { tool: 'axe', sound: 'wood', hardness: 2 });
// same-texture variants (no new tile): cut and smooth stone faces
// own tiles once the atlas grows (painted by textures.js STONES); until then the same fallbacks as before
const tSmoothSand = tile('smooth_sandstone', null, 'sandstone_top'), tSmoothRed = tile('smooth_red_sandstone', null, 'red_sand');
const smoothSandstone = add('smooth_sandstone', { tex: tSmoothSand, hardness: 2, tool: 'pick' });
const cutSandstone = add('cut_sandstone', { tex: { top: tSmoothSand, side: tile('cut_sandstone', null, 'carved_sandstone') }, hardness: 0.8, tool: 'pick' });
const smoothRedSandstone = add('smooth_red_sandstone', { tex: tSmoothRed, hardness: 2, tool: 'pick' });
const cutRedSandstone = add('cut_red_sandstone', { tex: { top: tSmoothRed, side: tile('cut_red_sandstone', null, sideTex(redSandstone)) }, hardness: 0.8, tool: 'pick' });
const smoothQuartz = add('smooth_quartz', { tex: tile('smooth_quartz', null, 'quartz_block'), hardness: 2, tool: 'pick' });
const quartzPillar = add('quartz_pillar', { tex: { top: tile('quartz_pillar_top', null, 'quartz_block'), side: tile('quartz_pillar', null, 'pale_pillar') }, hardness: 0.8, tool: 'pick' });
const quartzBricks = add('quartz_bricks', { tex: tile('quartz_bricks', null, 'pale_bricks'), hardness: 0.8, tool: 'pick' });
const carvedStoneBricks = add('carved_stone_bricks', { tex: tile('carved_stone_bricks', null, 'stone_bricks'), hardness: 1.5, tool: 'pick' });
const crackedDuskBricks = add('cracked_duskstone_bricks', { tex: tile('cracked_duskstone_bricks', null, 'duskstone_bricks'), hardness: 2.5, tool: 'pick' });
const polBasalt = add('polished_basalt', { tex: { top: tile('polished_basalt_top', null, 'abyssal_basalt_top'), side: tile('polished_basalt', null, 'abyssal_basalt_top') }, hardness: 1.25, tool: 'pick' });
const crackedSoot = add('cracked_soot_bricks', { tex: tile('cracked_soot_bricks', null, sideTex(sootBricks)), hardness: 1.5, tool: 'pick' });
const violetPillar = add('violet_pale_pillar', { tex: { top: tile('violet_pale_pillar_top', null, sideTex(violetTiles)), side: tile('violet_pale_pillar', null, 'pale_pillar') }, hardness: 1.5, tool: 'pick' });

// ================= 2. colour families (16 colours) =================
export const COLORS16 = ['white', 'light_gray', 'gray', 'black', 'brown', 'red', 'orange', 'yellow', 'lime', 'green', 'cyan', 'light_blue', 'blue', 'purple', 'magenta', 'pink'];
const HEX16 = {
  white: '#e9ecec', light_gray: '#8e8e86', gray: '#3e4447', black: '#141519', brown: '#724728', red: '#a12722', orange: '#f07613', yellow: '#f8c527',
  lime: '#70b919', green: '#546d1b', cyan: '#158991', light_blue: '#3aafd9', blue: '#35399d', purple: '#792aac', magenta: '#bd44b3', pink: '#ed8dac',
};
const CLAY16 = {   // fired clay is earthier than plaster
  white: '#d1b2a1', light_gray: '#876a61', gray: '#3a2a24', black: '#251610', brown: '#4d3323', red: '#8f3d2e', orange: '#a15325', yellow: '#ba8523',
  lime: '#677534', green: '#4c532a', cyan: '#575b5b', light_blue: '#716c89', blue: '#4a3b5b', purple: '#764656', magenta: '#95576c', pink: '#a14e4e',
};
export const COLOR_IDS = { plaster: {}, plaster_powder: {}, fired_clay: {}, glazed_tiles: {}, travel_chest: {}, pane: {} };
// tile priority: plaster, fired clay, powder, glazed (the colours most built with first)
for (const c of COLORS16) COLOR_IDS.plaster[c] = add(c + '_plaster', { tex: tile(c + '_plaster', P.plaster(hex(HEX16[c])), (has(c + '_wool') ? c + '_wool' : 'white_wool')), hardness: 1.8, tool: 'pick', color: c });
for (const c of COLORS16) COLOR_IDS.fired_clay[c] = add(c + '_fired_clay', { tex: tile(c + '_fired_clay', P.clay(hex(CLAY16[c])), sideTex(COLOR_IDS.plaster[c])), hardness: 1.25, tool: 'pick', color: c });
for (const c of COLORS16) COLOR_IDS.plaster_powder[c] = add(c + '_plaster_powder', { tex: tile(c + '_plaster_powder', P.powder(hex(HEX16[c])), sideTex(COLOR_IDS.plaster[c])), hardness: 0.5, tool: 'shovel', sound: 'sand', gravity: true, color: c, powder: true });
for (const c of COLORS16) COLOR_IDS.glazed_tiles[c] = add(c + '_glazed_tiles', { tex: tile(c + '_glazed_tiles', P.glazed(hex(HEX16[c]), sh(hex(HEX16[c]), c === 'white' ? 0.55 : 1.45)), sideTex(COLOR_IDS.fired_clay[c])), hardness: 1.4, tool: 'pick', color: c });
for (const c of COLORS16) { const g = c + '_stained_glass'; COLOR_IDS.pane[c] = add(g + '_pane', Object.assign({ tex: has(g) ? g : 'glass', icon: has(g) ? g : 'glass', hardness: 0.3, sound: 'glass', drop: 0, color: c, translucent: true, opaque: false, filter: 1 }, PANE)); }
const CHEST_BOX = [[1, 0, 1, 15, 14, 15]];
for (const c of ['plain', ...COLORS16]) COLOR_IDS.travel_chest[c] = add(c + '_travel_chest', { tex: { top: c === 'plain' ? 'pale_bricks' : sideTex(COLOR_IDS.plaster[c]), side: c === 'plain' ? 'pale_bricks' : sideTex(COLOR_IDS.plaster[c]), front: 'chest_front' }, hardness: 2, tool: 'pick', ui: 'chest', shape: 'boxes', boxes: CHEST_BOX, opaque: false, filter: 0, color: c === 'plain' ? undefined : c, keepsItems: true });
COLOR_IDS.fired_clay.plain = B('fired_clay');

// ================= 3. realms: ember (nether), void isles (end), deep (sculk), sea =================
const emberTurf = full('ember_turf', P.turf(hex('#8a1c1c'), hex('#c84a2a')), 'magma_rock', { hardness: 0.4 });
const glimmerTurf = full('glimmer_turf', P.turf(hex('#16786a'), hex('#3ab8a0')), 'glowmoss_block', { hardness: 0.4 });
const wartBlock = full('ember_wart_block', P.rock(hex('#7a0e0e'), hex('#a82020'), hex('#4a0606'), 0.18), 'magma_rock', { hardness: 1, tool: 'axe', sound: 'grass' });
const glimmerWart = full('glimmer_wart_block', P.rock(hex('#147a72'), hex('#22a89c'), hex('#0a4a44'), 0.18), 'glowmoss_block', { hardness: 1, tool: 'axe', sound: 'grass' });
const weepObsidian = full('weeping_obsidian', P.rock(hex('#1a0a2a'), hex('#7a2ae0'), hex('#3a1060')), 'obsidian', { hardness: 50, tier: 3, light: 10 });
const cinderGoldOre = full('cinder_gold_ore', P.ore(hex('#6a2a26'), hex('#f0c040'), 0.15), 'ember_quartz_ore', { hardness: 3, drop: 1003, dropN: [2, 6] });
const verdantOre = full('verdant_ore', P.ore(STONE, hex('#30c060')), 'skycrystal_ore', { hardness: 3, tier: 2, xp: 5 });
const glimmerOre = full('glimmer_ore', P.ore(STONE, hex('#e03028')), 'azurite_ore', { hardness: 3, tier: 2, light: 3, xp: 3 });
const duskVerdantOre = full('dusk_verdant_ore', P.ore(hex('#4a4a52'), hex('#30c060')), 'dusk_skycrystal_ore', { hardness: 4.5, tier: 2, xp: 5 });
const duskGlimmerOre = full('dusk_glimmer_ore', P.ore(hex('#4a4a52'), hex('#e03028')), 'dusk_azurite_ore', { hardness: 4.5, tier: 2, light: 3, xp: 3 });
const duskCopperOre = full('dusk_copper_ore', P.ore(hex('#4a4a52'), hex('#d07850')), 'copper_ore', { hardness: 4.5, tier: 1 });
const verdantBlock = full('verdant_block', P.polished(hex('#2ab860')), 'skycrystal_block', { hardness: 5, tier: 2 });
const glimmerBlock = full('glimmer_block', P.polished(hex('#c01810')), 'red_wool', { hardness: 5, light: 4 });
const coalBlock = full('coal_block', P.rock(hex('#18181a'), hex('#2a2a2e'), hex('#0a0a0a')), 'black_wool', { hardness: 5, fuel: 80 });
const rawIron = full('raw_iron_block', P.rock(hex('#a68a70'), hex('#d8c0a8'), hex('#6a5442')), 'iron_block', { hardness: 5, tier: 1 });
const rawGold = full('raw_gold_block', P.rock(hex('#c89a28'), hex('#f0d060'), hex('#8a6a10')), 'gold_block', { hardness: 5, tier: 2 });
const rawCopper = full('raw_copper_block', P.rock(hex('#a85a3a'), hex('#d88a60'), hex('#6a3420')), 'copper_block', { hardness: 5, tier: 1 });
const reef = {}, reefFan = {};
const REEF = { tube: '#3a5ae0', brain: '#d0508e', bubble: '#a020a8', fire: '#c82a2a', horn: '#d8c43a', dead: '#8a8480' };
for (const k of Object.keys(REEF)) reef[k] = full(k === 'dead' ? 'dead_reef_block' : k + '_reef_block', P.rock(hex(REEF[k]), sh(hex(REEF[k]), 1.3), sh(hex(REEF[k]), 0.7), 0.15), k === 'dead' ? 'gravel' : 'white_wool', { hardness: 1.5 });
for (const k of Object.keys(REEF)) reefFan[k] = add(k === 'dead' ? 'dead_reef_fan' : k + '_reef_fan', { shape: 'cross', tex: tile(k === 'dead' ? 'dead_reef_fan' : k + '_reef_fan', P.coral(hex(REEF[k])), 'kelp'), hardness: 0, sound: 'grass', anim: 1, replaceable: true });
const seaSponge = full('sea_sponge', P.powder(hex('#c8c040')), 'yellow_wool', { hardness: 0.6, tool: 'hoe', sound: 'grass' });
const wetSponge = add('wet_sea_sponge', { tex: sideTex(seaSponge), hardness: 0.6, sound: 'grass' });
const riftbloom = add('riftbloom', { tex: tile('riftbloom', P.glow(hex('#d8b8e8'), hex('#7a4a8a')), 'void_crystal'), hardness: 0.4, tool: 'axe', sound: 'wood', light: 2 });
const riftStalk = add('riftbloom_stalk', { tex: tile('riftbloom_stalk', P.bark(hex('#5a3a62')), 'pale_pillar'), shape: 'boxes', boxes: [[4, 0, 4, 12, 16, 12]], hardness: 0.4, tool: 'axe', sound: 'wood', drop: 0 });
const voidRod = add('void_rod', { tex: 'void_crystal', shape: 'boxes', boxes: [[7, 0, 7, 9, 16, 9]], solid: false, light: 14, hardness: 0, sound: 'glass' });
const voidEgg = add('void_egg', { tex: 'riftstone', shape: 'boxes', boxes: [[3, 0, 3, 13, 14, 13]], hardness: 3, light: 1, opaque: false, filter: 0 });
const soulAnchor = add('soul_anchor', { tex: { top: 'riftstone', side: sideTex(weepObsidian) }, hardness: 50, tool: 'pick', tier: 3 });
const lodestone = add('lodestone', { tex: { top: 'polished_duskstone', side: 'duskstone_bricks' }, hardness: 3.5, tool: 'pick' });
const hushFilm = add('hush_film', { tex: 'hush_vein', shape: 'boxes', boxes: [[0, 0, 0, 16, 1, 16]], solid: false, hardness: 0.2, sound: 'wool', replaceable: true });
const coarseDirt = add('coarse_dirt', { tex: 'dirt', hardness: 0.5, tool: 'shovel', sound: 'gravel' });
const packedMud = add('packed_mud', { tex: tile('packed_mud', null, 'mud_bricks'), hardness: 1, tool: 'pick' });
const smokedGlass = add('smoked_glass', { tex: 'black_stained_glass', opaque: false, translucent: true, filter: 15, hardness: 0.3, sound: 'glass' });
const gelBlock = add('gel_block', { tex: 'lime_stained_glass', opaque: false, translucent: true, filter: 1, hardness: 0, sound: 'wool', bounce: 0.8 });
const honeyBlock = add('honey_block', { tex: 'orange_stained_glass', opaque: false, translucent: true, filter: 1, hardness: 0, sound: 'wool', slow: 0.4 });
const combBlock = add('comb_block', { tex: { top: 'hive_top', side: 'hive_top' }, hardness: 0.6, sound: 'wood' });
const kelpBale = add('seaweed_bale', { tex: { top: 'straw_bale_top', side: 'straw_bale' }, hardness: 0.5, sound: 'grass' });
const dripSpike = add('dripstone_spike', { shape: 'cross', tex: sideTex(dripstone), hardness: 1.5, tool: 'pick', damage: 1 });
const carvedPumpkin = add('carved_pumpkin', { tex: { top: 'pumpkin_top', side: 'pumpkin_side', front: 'jack_front' }, hardness: 1, tool: 'axe', sound: 'wood' });
const scaffold = add('scaffold', { tex: { top: 'scaffold_top', side: 'scaffold_side' }, icon: 'scaffold_side', shape: 'boxes', boxes: [[0, 14, 0, 16, 16, 16], [0, 0, 0, 2, 14, 2], [14, 0, 0, 16, 14, 2], [0, 0, 14, 2, 14, 16], [14, 0, 14, 16, 14, 16]], hardness: 0, sound: 'wood', climb: true });
const targetBlock = add('target_block', { tex: { top: 'straw_bale_top', side: 'straw_bale_top' }, hardness: 0.5, sound: 'grass' });
const chimeBlock = add('chime_block', { tex: { top: 'jukebox_top', side: 'oak_planks' }, hardness: 0.8, tool: 'axe', sound: 'wood' });
const dripleaf = add('dripleaf', { tex: 'lily_pad', shape: 'boxes', boxes: [[0, 13, 0, 16, 15, 16], [7, 0, 7, 9, 13, 9]], hardness: 0.1, sound: 'grass', opaque: false, filter: 0 });

// ================= 4. glimmer circuits (redstone): inert for now, named and shaped =================
const glimmerTrace = add('glimmer_trace', { tex: 'red_wool', shape: 'boxes', boxes: [[0, 0, 0, 16, 1, 16]], solid: false, hardness: 0, sound: 'stone', replaceable: true, circuit: 'trace' });
const glimmerRelay = add('glimmer_relay', { tex: sideTex(smoothStone), shape: 'boxes', boxes: [[0, 0, 0, 16, 2, 16], [7, 2, 3, 9, 6, 5]], solid: false, hardness: 0, circuit: 'relay' });
const glimmerGauge = add('glimmer_gauge', { tex: sideTex(smoothStone), shape: 'boxes', boxes: [[0, 0, 0, 16, 2, 16], [3, 2, 3, 5, 5, 5], [11, 2, 3, 13, 5, 5], [7, 2, 11, 9, 5, 13]], solid: false, hardness: 0, circuit: 'gauge' });
const glimmerTorch = add('glimmer_torch', { tex: 'torch', icon: 'torch', shape: 'boxes', boxes: [[7, 0, 7, 9, 10, 9]], solid: false, light: 7, hardness: 0, sound: 'wood', circuit: 'torch' });
const glimmerLamp = add('glimmer_lamp', { tex: tile('glimmer_lamp', P.rune(hex('#5a3a28'), hex('#e0a050')), 'glow_lamp'), hardness: 0.3, sound: 'glass', circuit: 'lamp' });
const glimmerLampLit = add('glimmer_lamp_lit', { tex: 'glow_lamp', hardness: 0.3, sound: 'glass', light: 15, drop: glimmerLamp, hidden: true, circuit: 'lamp' });
const ram = add('ram_block', { tex: { top: 'oak_planks', side: 'cobblestone', front: 'oak_planks' }, hardness: 1.5, tool: 'pick', circuit: 'ram' });
const stickyRam = add('sticky_ram_block', { tex: { top: 'lime_wool', side: 'cobblestone', front: 'lime_wool' }, hardness: 1.5, tool: 'pick', circuit: 'ram' });
const watcher = add('watcher_block', { tex: { top: 'cobblestone', side: 'cobblestone', front: 'ember_bricks' }, hardness: 3, tool: 'pick', circuit: 'watcher' });
const sunGauge = add('sun_gauge', { tex: { top: 'glass', side: 'oak_planks' }, shape: 'boxes', boxes: [[0, 0, 0, 16, 6, 16]], hardness: 0.2, tool: 'axe', sound: 'wood', circuit: 'sun' });
const thrower = add('thrower', { tex: { top: 'cobblestone', side: 'cobblestone', front: 'kiln_front' }, hardness: 3.5, tool: 'pick', ui: 'chest', circuit: 'thrower' });
const funnel = add('funnel', { tex: { top: 'iron_block', side: 'iron_block' }, shape: 'boxes', boxes: [[0, 10, 0, 16, 16, 16], [4, 4, 4, 12, 10, 12], [6, 0, 6, 10, 4, 10]], hardness: 3, tool: 'pick', ui: 'chest', opaque: false, filter: 0, circuit: 'funnel' });
const snareWire = add('snare_wire', { tex: 'white_wool', shape: 'boxes', boxes: [[0, 1, 7, 16, 2, 9]], solid: false, hardness: 0, sound: 'wool', replaceable: true, circuit: 'snare' });
const snareHook = add('snare_hook', { tex: 'oak_planks', shape: 'boxes', boxes: [[6, 2, 0, 10, 10, 3]], solid: false, hardness: 0, sound: 'wood', circuit: 'snare' });
const stormRod = add('storm_rod', { tex: 'copper_block', shape: 'boxes', boxes: [[6, 0, 6, 10, 16, 10]], hardness: 3, tool: 'pick', circuit: 'rod' });
const foreign = add('foreign_block', { tex: tile('foreign_block', P.rune(hex('#4a3a5a'), hex('#c8a8f0')), 'lore_tablet'), hardness: 1.5, tool: 'pick' });

// ================= 5. wood families =================
// MC wood -> our family; `cane` (bamboo) is new
export const WOODS = { oak: 'oak', spruce: 'pine', birch: 'birch', jungle: 'kapok', acacia: 'acacia', dark_oak: 'duskwood', mangrove: 'mangrove', cherry: 'cherry', pale_oak: 'frostbirch', crimson: 'emberheart', warped: 'glimmerwood', bamboo: 'cane' };
const caneBundle = add('cane_bundle', { tex: { top: 'bamboo_top', side: 'bamboo' }, hardness: 2, tool: 'axe', sound: 'wood' });
const hewnCane = add('hewn_cane_bundle', { tex: { top: 'bamboo_top', side: sideTex(canePlanks) }, hardness: 2, tool: 'axe', sound: 'wood' });
export const WOOD_IDS = {};
const EXISTING = {   // shapes Emberwild already has (blocks.js and content/building.js register before this file)
  oak: { slab: B('oak_slab'), stairs: 100, fence: B('oak_fence'), gate: B('oak_fence_gate_00'), door: 90, trapdoor: B('oak_trapdoor') },
  birch: { slab: B('birch_slab') }, pine: { slab: B('pine_slab') },
};
// Flora families (src/flora) may register after this file depending on the import graph, so wood
// shapes use the flora naming convention for textures (<f>_planks, <f>_log, <f>_log_top) and fixed
// wood properties; the mapper resolves <f>_planks / <f>_log / <f>_leaves through BY_NAME at import time.
const WOOD_O = { hardness: 2, tool: 'axe', sound: 'wood' };
const DOOR_ART = new Set(['pine', 'birch', 'kapok', 'acacia', 'duskwood', 'emberheart', 'glimmerwood']);
const woodTex = f => f === 'cane' ? { planks: sideTex(canePlanks), log: 'bamboo', top: 'bamboo_top' } : { planks: f + '_planks', log: f + '_log', top: f + '_log_top' };
function woodShapes(f, ex) {
  const t = woodTex(f), F = fam(f), o = (x) => Object.assign({}, WOOD_O, x);
  const tp = { top: t.planks, bottom: t.planks, side: t.planks };
  F.slab = [ex.slab ?? add(f + '_slab', o({ tex: tp, shape: 'boxes', boxes: SLAB_B, slab: f }))];
  F.slab.push(add(f + '_slab_top', o({ tex: tp, shape: 'boxes', boxes: SLAB_T, slab: f, drop: F.slab[0], hidden: true, display: title(f) + ' Slab' })));
  const st = [];
  for (let dir = 0; dir < 4; dir++) st.push(ex.stairs !== undefined ? ex.stairs + dir : add(`${f}_stairs_${dir}`, o({ tex: tp, shape: 'boxes', boxes: stairBoxes(dir, 0), display: title(f) + ' Stairs', hidden: dir > 0, drop: dir ? st[0] : undefined })));
  for (let dir = 0; dir < 4; dir++) st.push(add(`${f}_stairs_top_${dir}`, o({ tex: tp, shape: 'boxes', boxes: stairBoxes(dir, 1), display: title(f) + ' Stairs', hidden: true, drop: st[0] })));
  F.stairs = st;
  F.fence = ex.fence ?? add(f + '_fence', o(Object.assign({ tex: t.planks, icon: t.planks }, FENCE)));
  if (ex.gate !== undefined) F.gate = [0, 1, 2, 3].map(k => ex.gate + k);
  else {
    const ids = [];
    for (let axis = 0; axis < 2; axis++) for (let open = 0; open < 2; open++) {
      const posts = axis === 0 ? [[0, 0, 7, 2, 16, 9], [14, 0, 7, 16, 16, 9]] : [[7, 0, 0, 9, 16, 2], [7, 0, 14, 9, 16, 16]];
      const bar = axis === 0 ? [[2, 6, 7, 14, 9, 9], [2, 12, 7, 14, 15, 9]] : [[7, 6, 2, 9, 9, 14], [7, 12, 2, 9, 15, 14]];
      const boxes = open ? posts : posts.concat(bar), collide = open ? posts.map(b => [b[0], 0, b[2], b[3], 24, b[5]]) : [axis === 0 ? [0, 0, 6, 16, 24, 10] : [6, 0, 0, 10, 24, 16]];
      ids.push(add(`${f}_fence_gate_${axis}${open}`, o({ tex: t.planks, icon: t.planks, shape: 'boxes', boxes, collide, drop: ids[0], hidden: axis + open > 0, display: title(f) + ' Fence Gate', gate: { axis, open, base: ids[0] ?? nextBlock } })));
    }
    F.gate = ids;
  }
  // the texture artist's door and trapdoor art where it exists (tile names <family>_door_top/_door_bottom/_trapdoor)
  const art = DOOR_ART.has(f);
  if (ex.door !== undefined) { F.door = [0, 1, 2, 3, 4, 5, 6, 7].map(k => ex.door + k); F.doorItem = BY_NAME.oak_door; } else door(f, art ? { up: f + '_door_top', down: f + '_door_bottom' } : t.planks);
  trapdoor(f, ex.trapdoor !== undefined ? 'oak_trapdoor' : art ? f + '_trapdoor' : t.planks, f, {}, ex.trapdoor);
  return t;
}
for (const [mc, f] of Object.entries(WOODS)) {
  const ex = EXISTING[f] || {}, t = woodTex(f), w = WOOD_IDS[mc] = { family: f };
  if (f === 'cane') { w.planks = canePlanks; w.log = caneBundle; }
  w.bark = f === 'cane' ? caneBundle : add(f + '_bark', Object.assign({ tex: t.log }, WOOD_O));
  w.hewn = f === 'cane' ? hewnCane : add('hewn_' + f + '_log', Object.assign({ tex: { top: t.top, side: t.planks } }, WOOD_O));
  w.hewnBark = f === 'cane' ? hewnCane : add('hewn_' + f + '_bark', Object.assign({ tex: t.planks }, WOOD_O));
  woodShapes(f, ex);
  Object.assign(w, FAMILY[f]);
}
door('iron', 'iron_block', 'iron', { tool: 'pick', sound: 'stone', hardness: 5 });
trapdoor('iron', 'iron_block', 'iron', { tool: 'pick', sound: 'stone', hardness: 5 });
door('copper', 'copper_block', 'copper', { tool: 'pick', sound: 'stone', hardness: 3 });
trapdoor('copper', 'copper_block', 'copper', { tool: 'pick', sound: 'stone', hardness: 3 });

// ================= 6. stone shape families =================
// [MC material prefix, our full block id, our base name, shapes 'sSw' (slab, Stairs, wall), existing]
const ST = (n) => BY_NAME[n];
export const STONE_MATS = [
  ['stone', B('stone'), 'plain_stone', 'sS'], ['cobblestone', B('cobblestone'), 'cobblestone', 'sSw', { slab: ST('cobblestone_slab'), stairs: 104, wall: ST('cobblestone_wall') }],
  ['mossy_cobblestone', B('mossy_cobblestone'), 'mossy_cobblestone', 'sSw'], ['smooth_stone', smoothStone, 'smooth_stone', 's'],
  ['stone_brick', B('stone_bricks'), 'stone_brick', 'sSw', { slab: ST('stone_slab'), stairs: 108, wall: ST('stone_brick_wall') }],
  ['mossy_stone_brick', B('mossy_stone_bricks'), 'mossy_stone_brick', 'sSw'],
  ['granite', granite, 'granite', 'sSw'], ['polished_granite', polGranite, 'polished_granite', 'sS'],
  ['diorite', diorite, 'diorite', 'sSw'], ['polished_diorite', polDiorite, 'polished_diorite', 'sS'],
  ['andesite', andesite, 'andesite', 'sSw'], ['polished_andesite', polAndesite, 'polished_andesite', 'sS'],
  ['cobbled_deepslate', B('cobbled_duskstone'), 'cobbled_duskstone', 'sSw'], ['polished_deepslate', B('polished_duskstone'), 'polished_duskstone', 'sSw', { slab: ST('polished_duskstone_slab') }],
  ['deepslate_brick', B('duskstone_bricks'), 'duskstone_brick', 'sSw', { slab: ST('duskstone_brick_slab') }], ['deepslate_tile', B('dusk_tiles'), 'dusk_tile', 'sSw'],
  ['brick', B('bricks'), 'bricks', 'sSw', { slab: ST('bricks_slab') }], ['mud_brick', B('mud_bricks'), 'mud_brick', 'sSw', { slab: ST('mud_brick_slab') }],
  ['sandstone', B('sandstone'), 'sandstone', 'sSw', { slab: ST('sandstone_slab') }], ['smooth_sandstone', smoothSandstone, 'smooth_sandstone', 'sS'], ['cut_sandstone', cutSandstone, 'cut_sandstone', 's'],
  ['red_sandstone', redSandstone, 'red_sandstone', 'sSw'], ['smooth_red_sandstone', smoothRedSandstone, 'smooth_red_sandstone', 'sS'], ['cut_red_sandstone', cutRedSandstone, 'cut_red_sandstone', 's'],
  ['prismarine', B('tidestone'), 'tidestone', 'sSw'], ['prismarine_brick', B('tidestone_bricks'), 'tidestone_brick', 'sS'], ['dark_prismarine', B('dark_tidestone'), 'dark_tidestone', 'sS'],
  ['nether_brick', B('ember_bricks'), 'ember_brick', 'sSw', { slab: ST('ember_brick_slab') }], ['red_nether_brick', bloodBricks, 'blood_ember_brick', 'sSw'],
  ['quartz', B('quartz_block'), 'quartz', 'sS'], ['smooth_quartz', smoothQuartz, 'smooth_quartz', 'sS'],
  ['purpur', violetTiles, 'violet_pale', 'sS'], ['end_stone_brick', B('pale_bricks'), 'pale_brick', 'sSw', { slab: ST('pale_brick_slab') }],
  ['blackstone', soot, 'soot_stone', 'sSw'], ['polished_blackstone', polSoot, 'polished_soot_stone', 'sSw'], ['polished_blackstone_brick', sootBricks, 'soot_brick', 'sSw'],
  ['cut_copper', cutCopper[0], 'cut_copper', 'sS'], ['exposed_cut_copper', cutCopper[1], 'cut_tarnished_copper', 'sS'],
  ['weathered_cut_copper', cutCopper[2], 'cut_weathered_copper', 'sS'], ['oxidized_cut_copper', cutCopper[3], 'cut_verdigris_copper', 'sS'],
  ['tuff', tuff, 'tuff', 'sSw'], ['polished_tuff', polTuff, 'polished_tuff', 'sSw'], ['tuff_brick', tuffBricks, 'tuff_brick', 'sSw'],
  ['bamboo_mosaic', caneMosaic, 'cane_mosaic', 'sS'],
];
for (const [mc, id, base, shapes, ex = {}] of STONE_MATS) {
  if (shapes.includes('s')) slabs(mc, id, base, ex.slab);
  if (shapes.includes('S')) stairs(mc, id, mc === 'stone' ? 'stone' : base, ex.stairs);   // plain stone: stone_stairs_N (stone_slab is the stone-brick slab, so its slab is plain_stone_slab)
  if (shapes.includes('w')) { if (ex.wall !== undefined) { fam(mc).wall = ex.wall; fam(mc).full ??= id; } else wall(mc, id, base); }
}
fence('nether_brick', B('ember_bricks'), 'ember_brick');

// ================= 7. items without an Emberwild equivalent =================
export const NEW_ITEMS = {
  emerald: addItem('verdant_gem', { icon: tile('item_verdant_gem', null, 'item_skycrystal'), display: 'Verdant Gem' }), redstone: addItem('glimmer_dust', { icon: tile('item_glimmer_dust', null, 'item_sunshard_dust'), display: 'Glimmer Dust', places: glimmerTrace }),
  ender_pearl: addItem('rift_pearl', { icon: 'item_void_eye', maxStack: 16, display: 'Rift Pearl' }), ghast_tear: addItem('wail_tear', { icon: 'item_lens_shard', display: 'Wail Tear' }),
  slime_ball: addItem('gel_ball', { icon: 'item_gel_bead', display: 'Gel Ball' }), blaze_rod: addItem('cinder_rod', { icon: 'item_stick', display: 'Cinder Rod', fuel: 120 }),
  prismarine_shard: addItem('tide_shard', { icon: 'item_tide_scale', display: 'Tide Shard' }), prismarine_crystals: addItem('tide_crystals', { icon: 'item_lens_shard', display: 'Tide Crystals' }),
  nautilus_shell: addItem('spiral_conch', { icon: 'item_spiral_shell', display: 'Spiral Conch' }), heart_of_the_sea: addItem('heart_of_the_tide', { icon: 'item_heartstone', display: 'Heart of the Tide' }),
  shulker_shell: addItem('travel_shell', { icon: 'item_spiral_shell', display: 'Travel Shell' }), phantom_membrane: addItem('night_membrane', { icon: 'item_dusk_membrane', display: 'Night Membrane' }),
  amethyst_shard: addItem('cave_crystal_shard', { icon: 'item_lens_shard', display: 'Cave Crystal Shard' }), echo_shard: addItem('hush_shard', { icon: 'item_hush_echo', display: 'Hush Shard' }),
  raw_iron: addItem('raw_iron', { icon: tile('item_raw_iron', null, 'item_iron_ingot') }), raw_gold: addItem('raw_gold', { icon: tile('item_raw_gold', null, 'item_gold_ingot') }), raw_copper: addItem('raw_copper', { icon: tile('item_raw_copper', null, 'item_copper_ingot') }),
  glowstone_dust: BY_NAME.sunshard_dust, charcoal: (nextItem--, undefined) /* charcoal is registered by another package after this file: mapped by name */, clay_ball: addItem('clay_lump', { icon: 'item_potsherd', display: 'Clay Lump' }),
  brick: addItem('brick', { icon: 'item_potsherd',}), nether_brick: addItem('ember_brick', { icon: 'item_potsherd', display: 'Ember Brick' }), gunpowder: addItem('blast_powder', { icon: 'item_sunshard_dust', display: 'Blast Powder' }),
  glowstone: BY_NAME.sunshard, ink_sac: addItem('ink_sac', { icon: 'item_black_dye',}), glow_ink_sac: addItem('glow_ink_sac', { icon: 'item_cyan_dye',}), map: addItem('chart', { icon: 'item_tide_chart', display: 'Blank Chart' }),
  compass: addItem('compass', { icon: 'item_tide_chart', maxStack: 1 }), clock: addItem('sun_dial', { icon: 'item_old_coin', maxStack: 1, display: 'Sun Dial' }), spyglass: addItem('spyglass', { icon: 'item_lens_shard', maxStack: 1 }),
  trident: addItem('tide_spear', { icon: 'item_tide_fork', durability: 250, damage: 8, display: 'Tide Spear' }), crossbow: addItem('crossbow', { icon: 'item_bow', durability: 465 }),
  shield: addItem('shield', { icon: 'item_keeper_token', durability: 336 }), firework_rocket: addItem('sky_rocket', { icon: 'item_arrow', display: 'Sky Rocket' }), experience_bottle: addItem('bottled_knowledge', { icon: 'item_glass_flask', display: 'Bottled Knowledge' }),
  writable_book: addItem('quill_book', { icon: 'item_book', maxStack: 1, display: 'Book and Quill' }), written_book: addItem('written_book', { icon: 'item_book', maxStack: 16 }),
  goat_horn: addItem('goat_horn', { icon: 'item_bone', maxStack: 1 }), carrot_on_a_stick: addItem('carrot_on_a_stick', { icon: 'item_fishing_rod', durability: 25 }), recovery_compass: addItem('echo_compass', { icon: 'item_tide_chart', maxStack: 1, display: 'Echo Compass' }),
  curio: addItem('foreign_curio', { icon: 'item_keeper_token', display: 'Foreign Curio' }),
};

// ================= 8. chiselled and finished stone forms (appended 2026-11-26) =================
// Painted by textures.js STONES (same tile name) once the atlas grows; until then a near tile.
// Classic hardness (balance.js holds the same numbers); none of these has slab/stairs/wall forms in the
// classic game, so they are full blocks only. Each drops itself (gilded: the classic nugget chance is
// left out, Emberwild has no gold nugget item).
const stoneForm = (name, fallback, o) => add(name, Object.assign({ tex: tile(name, null, fallback), tool: 'pick' }, o));
export const FORMS = {
  chiseledTuff: stoneForm('chiseled_tuff', sideTex(polTuff), { hardness: 1.5 }),
  chiseledSoot: stoneForm('chiseled_soot_stone', sideTex(polSoot), { hardness: 1.5 }),
  gildedSoot: stoneForm('gilded_soot_stone', 'gilded_ashen_bricks', { hardness: 1.5 }),
  smoothBasalt: stoneForm('smooth_basalt', 'abyssal_basalt_top', { hardness: 1.25 }),
  crackedDuskTiles: stoneForm('cracked_dusk_tiles', 'dusk_tiles', { hardness: 3.5 }),
  chiseledDusk: stoneForm('chiseled_duskstone', 'polished_duskstone', { hardness: 3.5 }),
  chiseledRedSandstone: stoneForm('chiseled_red_sandstone', sideTex(redSandstone), { hardness: 0.8 }),
  chiseledQuartz: stoneForm('chiseled_quartz', 'quartz_block', { hardness: 0.8 }),
  chiseledEmberBricks: stoneForm('chiseled_ember_bricks', 'ember_bricks', { hardness: 2 }),
};
// ================= 9. deep strata, realm stones and calcite: polished, bricks and shapes (appended 2026-11-26) =================
// Names follow the stonecutter (src/stonecut.js): polished_<x>, <x>_bricks (umbral_bricks, primeval_bricks), and per
// member <member>_slab, <member>_stairs_N, <member>_wall with '_bricks' cut to '_brick' (gloomrock_brick_slab).
// New tiles fall back to the base stone until the texture artist paints them (same tile names).
export const STRATA_FORMS = {};
const STRATA = [   // [base, polished name, bricks name, bricks hardness override]
  ['gloomrock', 'polished_gloomrock', 'gloomrock_bricks'], ['umbral_stone', 'polished_umbral_stone', 'umbral_bricks'],
  ['abyssal_basalt', 'polished_abyssal_basalt', 'abyssal_basalt_bricks'], ['primeval_stone', 'polished_primeval_stone', 'primeval_bricks'],
  ['cloudstone', 'polished_cloudstone', 'cloudstone_bricks'], ['cinderstone', 'polished_cinderstone', 'cinderstone_bricks', 2],
  ['calcite', 'polished_calcite', 'calcite_bricks'],
];
const shapes3 = (key, fullId, base, wallToo = true) => { slabs(key, fullId, base); stairs(key, fullId, base); if (wallToo) wall(key, fullId, base); };
for (const [b, pol, bri, briH] of STRATA) {
  const baseId = B(b), fb = sideTex(baseId), o = like(baseId);
  const polId = add(pol, Object.assign({}, o, { tex: tile(pol, null, fb) }));
  const briId = add(bri, Object.assign({}, o, { tex: tile(bri, null, fb) }, briH ? { hardness: briH } : {}));
  shapes3(b, baseId, b);
  shapes3(pol, polId, pol);
  const briStem = bri.replace(/_bricks$/, '_brick');
  shapes3(briStem, briId, briStem);
  STRATA_FORMS[b] = { polished: polId, bricks: briId, families: [FAMILY[b], FAMILY[pol], FAMILY[briStem]] };
}
STRATA_FORMS.polished_palestone = add('polished_palestone', like(B('palestone'), { tex: tile('polished_palestone', null, sideTex(B('palestone'))) }));
fam('dark_prismarine').wall = add('dark_tidestone_wall', like(B('dark_tidestone'), Object.assign({ tex: sideTex(B('dark_tidestone')), wall: true }, WALL)));
shapes3('deepslate', B('duskstone'), 'duskstone');   // classic deepslate has no shapes; Emberwild's stonecutter wants them

// ================= 10. cracked and chiselled brick forms (appended 2026-11-26) =================
// Full blocks only (classic has no shapes for them); tiles fall back to the bricks they come from.
const brickForm = (name, fromId) => add(name, like(fromId, { tex: tile(name, null, sideTex(fromId)) }));
export const BRICK_FORMS = {
  crackedGloomrockBricks: brickForm('cracked_gloomrock_bricks', B('gloomrock_bricks')),
  crackedUmbralBricks: brickForm('cracked_umbral_bricks', B('umbral_bricks')),
  crackedPrimevalBricks: brickForm('cracked_primeval_bricks', B('primeval_bricks')),
  chiseledTuffBricks: brickForm('chiseled_tuff_bricks', tuffBricks),
  crackedTuffBricks: brickForm('cracked_tuff_bricks', tuffBricks),
};

// ================= 11. lanterns, blue ice, chiseled bookshelf, per-wood signs; axe stripping (appended 2026-11-27) =================
// Lanterns: the texture artist's 'lantern' tile; the soul lantern is the same art with the flame turned pale blue.
const SOUL = (img, r, k) => {
  const f = TX.painterFor?.('lantern'); if (f) f(img, r, k);
  for (let i = 0; i < img.length; i += 4) { const R0 = img[i], G0 = img[i + 1], B0 = img[i + 2]; if (img[i + 3] && R0 > 150 && R0 > B0 * 1.4) { img[i] = Math.min(255, B0 * 0.6 + 40); img[i + 1] = Math.min(255, G0 * 0.9 + 40); img[i + 2] = Math.min(255, R0); } }
};
const tSoul = tilesUsed < TILE_CAP ? (tilesUsed++, IMPORTED.tiles.push('soul_lantern'), TX.addPainter('soul_lantern', SOUL), 'soul_lantern') : 'lantern';
const LANT = { shape: 'boxes', solid: false, opaque: false, filter: 0, hardness: 3.5, tool: 'pick', sound: 'stone' };
const STAND = [[5, 0, 5, 11, 7, 11], [6, 7, 6, 10, 9, 10]], HANG = [[5, 1, 5, 11, 8, 11], [6, 8, 6, 10, 10, 10], [7, 10, 7, 9, 16, 9]];
export const LANTERNS = {};
LANTERNS.lantern = add('lantern', Object.assign({ tex: 'lantern', icon: 'lantern', boxes: STAND, light: 15 }, LANT));
LANTERNS.hanging = add('hanging_lantern', Object.assign({ tex: 'lantern', icon: 'lantern', boxes: HANG, light: 15, drop: LANTERNS.lantern, hidden: true, hanging: true, display: 'Lantern' }, LANT));
LANTERNS.soul = add('soul_lantern', Object.assign({ tex: tSoul, icon: tSoul, boxes: STAND, light: 10 }, LANT));
LANTERNS.soulHanging = add('hanging_soul_lantern', Object.assign({ tex: tSoul, icon: tSoul, boxes: HANG, light: 10, drop: LANTERNS.soul, hidden: true, hanging: true, display: 'Soul Lantern' }, LANT));
for (const id of [LANTERNS.lantern, LANTERNS.soul]) BLOCKS[id].hangs = id === LANTERNS.lantern ? LANTERNS.hanging : LANTERNS.soulHanging;   // placement: under a block -> the hanging one
export const BLUE_ICE = add('blue_ice', { tex: 'blue_ice', hardness: 2.8, tool: 'pick', sound: 'glass', slip: 0.989, drop: 0 });

// chiseled bookshelf: one id per number of books (0-6), books shown on the front tile; the books live in a
// block entity (items, so breaking it drops them like a chest)
const BOOKISH = /^(book|enchanted_book|quill_book|written_book)$/;
const shelfPaint = (n) => ((px, r) => {
  const OAKC = hex('#a87a44'), DARKC = hex('#3a2a1a'), COLS3 = [hex('#7a2a24'), hex('#2a4a7a'), hex('#4a6a2a'), hex('#6a3a7a'), hex('#8a6a24'), hex('#2a6a6a')];
  fill(px, r, OAKC, 0.08); bevel(px, OAKC);
  for (let k = 0; k < 16; k++) { px(k, 7, DARKC); px(k, 8, sh(OAKC, 0.8)); px(5, k, DARKC); px(10, k, DARKC); }
  for (let slot = 0; slot < 6; slot++) {
    const sx = [1, 6, 11][slot % 3], sy = slot < 3 ? 1 : 9, full = slot < n;
    for (let y = sy; y < sy + 6; y++) for (let x = sx; x < sx + 4; x++) px(x, y, full ? sh(COLS3[(slot + x) % 6], 0.85 + ((x - sx) % 2) * 0.2 + r() * 0.08) : sh(DARKC, 0.7 + r() * 0.1));
  }
});
const shelfTop = tile('chiseled_bookshelf_top', P.planks(hex('#a87a44')), 'oak_planks');
export const SHELF = [];
for (let n = 0; n <= 6; n++) {
  const front = tile('chiseled_bookshelf_' + n, shelfPaint(n), 'bookshelf');
  SHELF.push(add(n ? 'chiseled_bookshelf_' + n : 'chiseled_bookshelf', { tex: { top: shelfTop, side: shelfTop, front }, hardness: 1.5, tool: 'axe', sound: 'wood', books: n, orient: true,
    drop: n ? SHELF[0] : undefined, hidden: n > 0, display: 'Chiseled Bookshelf' }));
}
BE_TYPES.bookshelf = () => ({ items: [] });
const withFacing = (base, dir) => dir ? orientedId(base, dir) : base;   // orient.js owns the facing ids
function shelfUse({ x, y, z, game, stack }) {
  const cur = BLOCKS[game.world.get(x, y, z)]; if (!cur) return false;
  const be = game.blockEntity(x, y, z, 'bookshelf'), books = be.items || (be.items = []);
  const p = game.player, held = stack && ITEMS[stack.id];
  let changed = false;
  // sneak with an empty hand: open the shelf like a chest (6 places): book stacks open, books read in place, taken out one by one
  if (!stack && game.ui?.chestScreen) {   // the bookshelf's own screen (src/shelfui.js)   // right-click with an empty hand opens it (Leif)
    const slots = [...books.slice(0, 6), ...new Array(Math.max(0, 6 - books.length)).fill(null)];
    (game.ui.shelfScreen || game.ui.chestScreen).call(game.ui, slots, cur.display || 'Shelf', { accepts: 'books', onClose: () => {
      be.items = slots.filter(Boolean);
      const now = BLOCKS[game.world.get(x, y, z)]; if (now?.books !== undefined) game.world.set(x, y, z, withFacing(SHELF[Math.min(6, be.items.length)], now.facing || 0));
    } });
    return true;
  }
  // a slot holds one book or a whole book stack, with all their data (never trimmed to a name and enchantments)
  if (held && (BOOKISH.test(held.name) || held.bookStack || held.bookKind) && books.length < 6) {
    if (held.bookStack) { books.push(JSON.parse(JSON.stringify(stack))); p.inv[p.sel] = null; }
    else { const one = JSON.parse(JSON.stringify(stack)); one.n = 1; books.push(one); p.consumeHeld(); }
    changed = true;
  }
  else if (!stack && books.length) {
    const b = books.pop(), { id: bid, n: bn, ...ex } = b; const left = p.give(bid, bn || 1, Object.keys(ex).length ? ex : null);
    if (left && !game.stash?.([{ ...b, n: left }])) game.entities.dropItem(bid, left, x + 0.5, y + 1, z + 0.5, Object.keys(ex).length ? ex : null);
    changed = true;
  }
  if (!changed) return false;
  game.world.set(x, y, z, withFacing(SHELF[books.length], cur.facing || 0));
  game.audio?.play?.('click'); game.ui?.refresh?.();
  return true;
}
for (const id of SHELF) BLOCKS[id].onUse = shelfUse;

// signs for every wood (the oak sign is WP7's 'sign'): decor anchors place and show them (decor.js), the item
// remembers the wood
export const SIGNS = { oak: BY_NAME.sign };
for (const [mc, f] of Object.entries(WOODS)) if (f !== 'oak') SIGNS[mc] = addItem(f + '_sign', { icon: 'item_sign', maxStack: 16, decor: 'sign', wood: f, family: f === 'cane' ? 'cane' : f, display: title(f) + ' Sign' });

// axe right-click strips a log or bark block into its hewn (stripped) form, keeping its facing (classic)
let STRIP = null;
const stripMap = () => {
  if (STRIP) return STRIP;
  STRIP = new Map();
  for (const [mc, w] of Object.entries(WOOD_IDS)) {
    const f = w.family, log = w.log ?? BY_NAME[f + '_log'];
    if (log !== undefined && w.hewn && log !== w.hewn) STRIP.set(log, w.hewn);
    if (w.bark && w.hewnBark && w.bark !== w.hewnBark) STRIP.set(w.bark, w.hewnBark);
  }
  return STRIP;
};
export function stripTarget(id) {
  const d = BLOCKS[id]; if (!d) return undefined;
  const base = d.orientBase ?? id, to = stripMap().get(base);
  return to === undefined ? undefined : withFacing(to, d.facing || 0);
}
// a lantern placed against the underside of a block hangs from it (classic)
HOOKS.place.push((game, o) => {
  const h = BLOCKS[o.place]?.hangs; if (h === undefined) return;
  if (o.hit?.n && o.hit.n[1] < 0) return h;
});
HOOKS.click.push((game, what) => {
  if (what !== 'use' || game.player?.sneak) return;
  const s = game.player?.held(), d = s && ITEMS[s.id];
  if (!d || d.isBlock || d.tool !== 'axe') return;
  const hit = game.target?.().hit, to = hit && stripTarget(hit.id ?? game.world.get(hit.x, hit.y, hit.z));
  if (to === undefined) return;
  game.world.set(hit.x, hit.y, hit.z, to); game.player.damageHeld?.(1); game.audio?.play?.('dig'); game.swing = 6;
  return true;
});

// ================= 12. the rest of the classic recipe list (appended 2026-11-27) =================
// Real names for real things (mutton, spider eye, copper nugget...), ours for invented ones (riftbloom fruit,
// hound armour, kiln cart...). Waxed copper looks like its copper and never ages (waxedCopper instead of copper).
export const CLASSIC_MORE = {};
const CM = CLASSIC_MORE;
// --- copper: waxed forms, chiseled copper, grates, bulbs, and doors / trapdoors per age ---
const STAGES = ['copper_block', 'tarnished_copper', 'weathered_copper', 'verdigris_copper'];
const CLASSIC_STAGE = ['', 'exposed_', 'weathered_', 'oxidized_'];
CM.waxed = STAGES.map((n, i) => add('waxed_' + n, like(B(n), { tex: sideTex(B(n)), waxedCopper: i })));
CM.waxedCut = cutCopper.map((id, i) => add('waxed_' + BLOCKS[id].name, like(id, { tex: sideTex(id), waxedCopper: i })));
CM.waxedCut.forEach((id, i) => { const k = 'waxed_' + CLASSIC_STAGE[i] + 'cut_copper', base = 'waxed_' + BLOCKS[cutCopper[i]].name; slabs(k, id, base); stairs(k, id, base); });
const COPPER_TINT = ['#c06c48', '#a8826a', '#6e9a7a', '#4fa890'].map(hex);
const copperForm = (name, i, kind, waxed) => add((waxed ? 'waxed_' : '') + name, like(cutCopper[i], {
  tex: tile(name, kind === 'grate' ? (px, r) => { fill(px, r, COPPER_TINT[i], 0.08); for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) if ((x % 4 > 0 && x % 4 < 3) && (y % 4 > 0 && y % 4 < 3)) px(x, y, [0, 0, 0, 0]); bevel(px, COPPER_TINT[i]); }
    : kind === 'bulb' ? (px, r) => { fill(px, r, COPPER_TINT[i], 0.08); bevel(px, COPPER_TINT[i]); for (let y = 4; y < 12; y++) for (let x = 4; x < 12; x++) px(x, y, sh(hex('#f0c070'), 0.7 + r() * 0.1)); }
    : (px, r) => { fill(px, r, COPPER_TINT[i], 0.08); bevel(px, COPPER_TINT[i]); for (let k = 3; k < 13; k++) { px(k, 3, sh(COPPER_TINT[i], 0.7)); px(k, 12, sh(COPPER_TINT[i], 0.7)); px(3, k, sh(COPPER_TINT[i], 0.7)); px(12, k, sh(COPPER_TINT[i], 0.7)); } },
    sideTex(cutCopper[i])),
  [waxed ? 'waxedCopper' : 'copper']: i, ...(kind === 'grate' ? { opaque: false, cutout: true, filter: 0 } : {}), ...(kind === 'bulb' ? { circuit: 'bulb' } : {}),
}));
for (const kind of ['chiseled', 'grate', 'bulb']) for (const waxed of [false, true]) {
  CM[(waxed ? 'waxed_' : '') + kind] = STAGES.map((n, i) => {
    const stage = ['', 'tarnished_', 'weathered_', 'verdigris_'][i];
    const name = kind === 'chiseled' ? 'chiseled_' + stage + 'copper' : stage + 'copper_' + kind;
    return copperForm(name, i, kind, waxed);
  });
}
const COPPER_DOOR_O = { tool: 'pick', sound: 'stone', hardness: 3 };
for (const waxed of [false, true]) STAGES.forEach((n, i) => {
  if (!waxed && i === 0) return;   // the plain copper door and trapdoor are section 5's
  const base = (waxed ? 'waxed_' : '') + (i ? ['', 'tarnished_', 'weathered_', 'verdigris_'][i] : '') + 'copper';
  door(base, n, base, COPPER_DOOR_O); trapdoor(base, n, base, COPPER_DOOR_O);
});
// --- resin ---
const RESIN = hex('#d0601e');
CM.resinBlock = add('resin_block', { tex: tile('resin_block', P.rock(RESIN, sh(RESIN, 1.25), sh(RESIN, 0.7), 0.1), 'umber_clay'), hardness: 0, sound: 'wool' });
CM.resinBricks = add('resin_bricks', { tex: tile('resin_bricks', P.bricks(RESIN, sh(RESIN, 0.55)), 'mud_bricks'), hardness: 1.5, tool: 'pick' });
CM.chiseledResin = add('chiseled_resin_bricks', { tex: tile('chiseled_resin_bricks', P.rune(RESIN, sh(RESIN, 1.4)), 'mud_bricks'), hardness: 1.5, tool: 'pick' });
slabs('resin_brick', CM.resinBricks, 'resin_brick'); stairs('resin_brick', CM.resinBricks, 'resin_brick'); wall('resin_brick', CM.resinBricks, 'resin_brick');
CM.resinClump = addItem('resin_clump', { icon: 'item_honeycomb' });
CM.resinBrick = addItem('resin_brick', { icon: 'item_potsherd' });
// --- per-wood buttons and pressure plates, polished soot stone ones ---
CM.buttons = {}; CM.plates = {};
for (const [mc, f] of Object.entries(WOODS)) {
  if (f === 'oak') continue;
  const pl = f === 'cane' ? sideTex(canePlanks) : f + '_planks';
  CM.buttons[mc] = add(f + '_button', { tex: pl, shape: 'boxes', boxes: [[5, 0, 6, 11, 2, 10]], solid: false, hardness: 0.5, tool: 'axe', sound: 'wood', button: { ticks: 30 } });
  CM.plates[mc] = add(f + '_pressure_plate', { tex: pl, shape: 'boxes', boxes: [[1, 0, 1, 15, 1, 15]], solid: false, hardness: 0.5, tool: 'axe', sound: 'wood', plate: { kind: 'all' } });
}
CM.sootButton = add('soot_stone_button', { tex: sideTex(polSoot), shape: 'boxes', boxes: [[5, 0, 6, 11, 2, 10]], solid: false, hardness: 0.5, tool: 'pick', button: { ticks: 20 } });
CM.sootPlate = add('soot_stone_pressure_plate', { tex: sideTex(polSoot), shape: 'boxes', boxes: [[1, 0, 1, 15, 1, 15]], solid: false, hardness: 0.5, tool: 'pick', plate: { kind: 'mobs' } });
// --- colours: candles (blocks), banners and bundles (items) ---
CM.candles = {}; CM.banners = {}; CM.bundles = {};
nextBlock += 16;   // (slots kept) dyed candles are parity's (content/parity.js, ids 29700+, with 1-4 candles lit and unlit); the mapper names them
for (const c of COLORS16) if (c !== 'white') CM.banners[c] = addItem(c + '_banner', { icon: 'item_banner', maxStack: 16, decor: 'banner', bannerBase: c, color: c, display: title(c) + ' Banner' });
for (const c of COLORS16) CM.bundles[c] = addItem(c + '_bundle', { icon: 'item_gathered_bundle', maxStack: 1, bundle: true, color: c, display: title(c) + ' Bundle' });
// --- hanging signs (every wood) ---
CM.hangingSigns = {};
for (const [mc, f] of Object.entries(WOODS)) CM.hangingSigns[mc] = addItem(f + '_hanging_sign', { icon: 'item_sign', maxStack: 16, decor: 'sign', hanging: true, wood: f, family: f, display: title(f) + ' Hanging Sign' });
// --- boats and rafts for every wood (oak: parity's boat / chest_boat); vehicles in systems/parity/vehicles.js ---
CM.boats = {}; CM.chestBoats = {};
for (const [mc, f] of Object.entries(WOODS)) {
  if (f === 'oak' || mc === 'crimson' || mc === 'warped') continue;   // nether woods float no boats (classic)
  const raft = f === 'cane';
  CM.boats[mc] = addItem(raft ? 'cane_raft' : f + '_boat', { icon: 'item_boat', maxStack: 1, vehicle: 'boat', wood: f, family: f, display: title(f) + (raft ? ' Raft' : ' Boat') });
  CM.chestBoats[mc] = addItem(raft ? 'cane_chest_raft' : f + '_chest_boat', { icon: 'item_chest_boat', maxStack: 1, vehicle: 'boat', boat: 'chest', wood: f, family: f, display: title(f) + (raft ? ' Raft with Chest' : ' Boat with Chest') });
}
CM.kilnCart = addItem('kiln_cart', { icon: 'item_mine_cart', maxStack: 1, vehicle: 'cart', cart: 'kiln', display: 'Mine Cart with Kiln' });
// --- golden and copper tools and armour (stats from balance.js by name) ---
CM.tools = {};
// golden tools and armour are parity's (1680-1688); their slots stay taken here so later ids never move
for (const t of ['golden', 'copper']) for (const k of ['pickaxe', 'axe', 'shovel', 'sword', 'hoe']) { if (t === 'golden') { nextItem--; continue; } CM.tools[t + '_' + k] = addItem(t + '_' + k, { icon: `tool_${k}_2`, maxStack: 1 }); }
for (const t of ['golden', 'copper']) ['helmet', 'chestplate', 'leggings', 'boots'].forEach((sl, si) => { if (t === 'golden') { nextItem--; return; } CM.tools[t + '_' + sl] = addItem(t + '_' + sl, { icon: `armor_${si}_0`, maxStack: 1, armor: { slot: si, points: 1 }, durability: 100 }); });
CM.copperNugget = addItem('copper_nugget', { icon: tile('item_copper_nugget', null, 'item_copper_ingot') });
// --- armour trim templates (the six Emberwild ones stay; these are the classic set) ---
export const TRIM_NAMES = { sentry: 'trim_sentry', vex: 'trim_specter', wild: 'trim_wild', coast: 'trim_coast', dune: 'trim_dune', wayfinder: 'trim_wayfinder', raiser: 'trim_raiser',
  shaper: 'trim_shaper', host: 'trim_host', ward: 'trim_ward', silence: 'trim_silence', tide: 'trim_tide', snout: 'trim_tusk', rib: 'trim_ribcage', eye: 'trim_eye', spire: 'trim_spire', flow: 'trim_flow', bolt: 'trim_bolt' };
CM.trims = {};
for (const [k, n] of Object.entries(TRIM_NAMES)) CM.trims[k] = BY_NAME[n] ?? addItem(n, { icon: 'item_upgrade_template', display: title(n.slice(5)) + ' Trim Template', trim: k });
// --- blocks and items from the rest of the list ---
CM.soulTorch = add('soul_torch', { shape: 'boxes', boxes: [[7, 0, 7, 9, 10, 9]], solid: false, light: 10, hardness: 0, sound: 'wood', tex: 'torch', icon: 'torch' });
CM.soulCampfire = add('soul_campfire', { tex: { top: 'soul_campfire_top', side: 'soul_campfire_side', bottom: 'campfire_out_top' }, shape: 'boxes', boxes: CAMPFIRE_BOXES, hardness: 2, tool: 'axe', sound: 'wood', light: 10, damage: 2, ui: 'campfire', drop: 1001, dropN: [1, 1] });
CM.trappedChest = add('trapped_chest', { tex: { top: 'chest_top', side: 'chest_side', front: 'chest_front' }, hardness: 2.5, tool: 'axe', sound: 'wood', ui: 'chest', shape: 'boxes', boxes: [[1, 0, 1, 15, 14, 15]], opaque: false, filter: 0, circuit: 'trapped' });
CM.heavyCore = add('heavy_core', { tex: 'iron_block', shape: 'boxes', boxes: [[4, 0, 4, 12, 8, 12]], hardness: 10, tool: 'pick', opaque: false, filter: 0 });
CM.seaPickle = add('sea_pickle', { tex: 'lime_wool', shape: 'boxes', boxes: [[6, 0, 6, 10, 6, 10]], solid: false, light: 6, hardness: 0, sound: 'wool', opaque: false, filter: 0 });
nextBlock++;   // (slot kept) the conduit is parity's (content/parity.js 366)
CM.wildflowers = add('wildflowers', { shape: 'boxes', boxes: [[0, 0, 0, 16, 1, 16]], tex: 'meadow_daisy', solid: false, hardness: 0, sound: 'grass', replaceable: true, opaque: false, filter: 0 });
CM.cactusFlower = add('cactus_flower', { shape: 'cross', tex: 'red_flower', hardness: 0, sound: 'grass', anim: 1 });
CM.glowFrame = addItem('glow_item_frame', { icon: 'item_item_frame', decor: 'frame', glow: true, display: 'Glow Item Frame' });
CM.riftCrystal = addItem('rift_crystal', { icon: 'item_void_eye', display: 'Rift Crystal' });
CM.spiderEye = addItem('spider_eye', { icon: 'item_soured_cap', food: 2, poison: true });
CM.mutton = addItem('mutton', { icon: 'item_raw_meat', food: 2 });
CM.cookedMutton = addItem('cooked_mutton', { icon: 'item_cooked_meat', food: 6 });
CM.riftFruit = addItem('riftbloom_fruit', { icon: 'item_apple', food: 4, display: 'Riftbloom Fruit' });
CM.poppedRiftFruit = addItem('popped_riftbloom_fruit', { icon: 'item_apple', display: 'Popped Riftbloom Fruit' });
nextItem--;   // (slot kept) ember_charge is registered by another package (29204)
CM.houndArmor = addItem('hound_armor', { icon: 'armor_1_0', maxStack: 1, durability: 64, display: 'Hound Armour' });
CM.armadilloScute = addItem('armadillo_scute', { icon: 'item_scute' });
nextItem -= 2;   // (slots kept) iron and golden barding are parity's (1699, 1700)

// totals for the import report / tests
IMPORTED.blockRange = [IMPORT_BLOCK_BASE, nextBlock - 1];
IMPORTED.itemRange = [nextItem + 1, IMPORT_ITEM_TOP];
if (nextBlock > nextItem) throw new Error('imported.js: block and item ranges collide');
export const NAMED = {
  granite, polGranite, diorite, polDiorite, andesite, polAndesite, tuff, polTuff, tuffBricks, calcite, dripstone, smoothStone, redSandstone, soot, polSoot, sootBricks, crackedSoot,
  bloodBricks, violetTiles, violetPillar, cutCopper, caneMosaic, canePlanks, smoothSandstone, cutSandstone, smoothRedSandstone, cutRedSandstone, smoothQuartz, quartzPillar, quartzBricks,
  carvedStoneBricks, crackedDuskBricks, polBasalt, emberTurf, glimmerTurf, wartBlock, glimmerWart, weepObsidian, cinderGoldOre, verdantOre, glimmerOre, duskVerdantOre, duskGlimmerOre,
  duskCopperOre, verdantBlock, glimmerBlock, coalBlock, rawIron, rawGold, rawCopper, reef, reefFan, seaSponge, wetSponge, riftbloom, riftStalk, voidRod, voidEgg, soulAnchor, lodestone,
  hushFilm, coarseDirt, packedMud, smokedGlass, gelBlock, honeyBlock, combBlock, kelpBale, dripSpike, carvedPumpkin, scaffold, targetBlock, chimeBlock, dripleaf, glimmerTrace, glimmerRelay,
  glimmerGauge, glimmerTorch, glimmerLamp, glimmerLampLit, ram, stickyRam, watcher, sunGauge, thrower, funnel, snareWire, snareHook, stormRod, foreign, caneBundle, hewnCane,
};
Object.assign(NAMED, FORMS);
Object.assign(NAMED, BRICK_FORMS);
