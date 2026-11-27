// Classic (Java) resource pack texture paths -> our atlas tile names, and pack sounds -> our sample names.
//   mcTileTargets(kind, name) -> [our tile names]   kind 'block' | 'item'; name without .png ('oak_log_top')
//   mcSoundTarget(path)       -> our sample name or null ('dig/stone2.ogg' -> 'dig_stone')
// Blocks: the names we baked from PPCE (assets/textures/bake.mjs MAP, kept in step here), then a tile of the same
// name, then the importer's block map (src/mcimport/blockmap.js): '<block>[_top|_side|_bottom|_front|_end]' -> that
// face of the block the classic name maps to. Items: the importer's item map -> that item's icon tile.
import { BLOCKS, ITEMS, TEX } from '../blocks.js';
import { mapState, mapItem } from '../mcimport/blockmap.js';

const COLORS16 = ['white', 'light_gray', 'gray', 'black', 'brown', 'red', 'orange', 'yellow', 'lime', 'green', 'cyan', 'light_blue', 'blue', 'purple', 'magenta', 'pink'];
const WOOD_ALIAS = { pine: 'spruce', birch: 'birch', kapok: 'jungle', acacia: 'acacia', duskwood: 'dark_oak', emberheart: 'crimson', glimmerwood: 'warped' };
// our tile -> classic texture (the same table the PPCE bake uses)
export const BAKED = {
  ...Object.fromEntries(COLORS16.flatMap(c => [[`${c}_wool`, `${c}_wool`], [`${c}_fired_clay`, `${c}_terracotta`], [`${c}_glazed_tiles`, `${c}_glazed_terracotta`], [`${c}_plaster`, `${c}_concrete`], [`${c}_plaster_powder`, `${c}_concrete_powder`]])),
  fired_clay: 'terracotta', door_top: 'oak_door_top', door_bottom: 'oak_door_bottom', oak_trapdoor: 'oak_trapdoor',
  ...Object.fromEntries(Object.entries(WOOD_ALIAS).flatMap(([o, m]) => [[`${o}_door_top`, `${m}_door_top`], [`${o}_door_bottom`, `${m}_door_bottom`], [`${o}_trapdoor`, `${m}_trapdoor`], [`${o}_planks`, `${m}_planks`], [`${o}_log`, `${m}_log`], [`${o}_log_top`, `${m}_log_top`], [`${o}_leaves`, `${m}_leaves`]])),
  ladder: 'ladder', iron_bars: 'iron_bars', iron_chain: 'chain', coal_block: 'coal_block', scaffold_side: 'scaffolding_side', scaffold_top: 'scaffolding_top',
  barrel_top: 'barrel_top', barrel_side: 'barrel_side', composter_top: 'composter_top', composter_side: 'composter_side',
  loom_top: 'loom_top', loom_side: 'loom_side', cauldron_top: 'cauldron_top', cauldron_side: 'cauldron_side',
  jukebox_top: 'jukebox_top', jukebox_side: 'jukebox_side', anvil_top: 'anvil_top', anvil_side: 'anvil',
  chipped_anvil_top: 'chipped_anvil_top', damaged_anvil_top: 'damaged_anvil_top', lectern_top: 'lectern_top', lectern_side: 'lectern_sides',
  grindstone_side: 'grindstone_side', stonecutter_top: 'stonecutter_top', stonecutter_side: 'stonecutter_side',
  lantern: 'lantern', blue_ice: 'blue_ice', item_frame: 'item_frame',
  grass_top: 'grass_block_top', grass_side: 'grass_block_side', crafting_top: 'crafting_table_top', crafting_side: 'crafting_table_side', crafting_front: 'crafting_table_front',
};
let REV = null;
function rev() { if (!REV) { REV = new Map(); for (const [o, m] of Object.entries(BAKED)) { if (!REV.has(m)) REV.set(m, []); REV.get(m).push(o); } } return REV; }
const has = (n) => n in TEX.index;
const FACE = { top: ['top'], bottom: ['bottom'], side: ['side'], front: ['front'], end: ['top', 'bottom'] };

const state = (n, props = {}) => { try { const r = mapState('minecraft:' + n, props); return r && !r.foreign && r.id > 0 ? BLOCKS[r.id] : null; } catch { return null; } };
const tilesOf = (d, faces) => { const out = []; if (!d?.tiles) return out; const side = TEX.names[d.tiles.side]; for (const f of faces) { const t = TEX.names[d.tiles[f]]; if (t && (faces.length === 1 || f === 'side' || t === side || f === 'front')) out.push(t); } return out; };
// one classic block texture -> the faces of our blocks it draws: '<block>[_face]', crop stages, two-tall halves,
// doors, lit variants (_on / _lit), still / flowing liquids, '<block>' as every face that shares the side tile
// texture names that are not their block's name
const ALIAS = { farmland_moist: ['farmland', { moisture: '7' }, 'top'], magma: ['magma_block'], campfire_log: ['campfire'], bell_body: ['bell'], grass_block_snow: ['grass_block', { snowy: 'true' }, 'side'], snow: ['snow_block'] };
function blockFaces(name) {
  let m;
  const al = ALIAS[name]; if (al) { const d = state(al[0], al[1] || {}); if (d) return tilesOf(d, al[2] ? [al[2]] : ['side', 'top', 'bottom']); }
  if ((m = /^(water|lava)_(still|flow)$/.exec(name))) return tilesOf(state(m[1]), ['side', 'top']);
  if ((m = /^(.+)_stage_?(\d+)$/.exec(name))) { const d = state(m[1], { age: m[2] }) || state(m[1] + 's', { age: m[2] }); if (d) return tilesOf(d, ['side']); }
  if ((m = /^(.+_door)_(top|bottom)$/.exec(name))) { const d = state(m[1], { half: m[2] === 'top' ? 'upper' : 'lower', facing: 'north', hinge: 'left', open: 'false' }); if (d) return tilesOf(d, ['side']); }
  if ((m = /^(.+)_(top|bottom)$/.exec(name))) { const d = state(m[1], { half: m[2] === 'top' ? 'upper' : 'lower' }); if (d && d.tiles && state(m[1], { half: 'upper' }) !== state(m[1], { half: 'lower' })) return tilesOf(d, ['side']); }
  if ((m = /^(.+?)(?:_(top|bottom|side|front|end|back))?_(on|lit)$/.exec(name))) { const d = state(m[1], { lit: 'true', powered: 'true' }); if (d) return tilesOf(d, m[2] ? FACE[m[2]] || ['side'] : ['side']); }
  m = /^(.*?)(?:_(top|bottom|side|front|end))?$/.exec(name);
  const d = (m[2] && state(m[1])) || state(name);
  if (d && d === state(name) && !m[2]) return tilesOf(d, ['side', 'top', 'bottom']);
  if (d) return tilesOf(d, m[2] ? FACE[m[2]] : ['side', 'top', 'bottom']);
  return [];
}
// how much of our block art a pack draws: { covered, total, pct } over the tile names our blocks use
export function coverage(tileNames) {
  const all = new Set(); for (const d of BLOCKS) if (d?.tiles && d.id > 0 && !d.hidden) for (const f of ['top', 'side', 'bottom', 'front']) { const t = TEX.names[d.tiles[f]]; if (t) all.add(t.split('#')[0]); }
  let covered = 0; for (const t of all) if (tileNames.has(t)) covered++;
  return { covered, total: all.size, pct: all.size ? +(100 * covered / all.size).toFixed(1) : 0 };
}
export function mcTileTargets(kind, name) {
  const out = new Set();
  if (kind === 'block') {
    for (const o of rev().get(name) || []) if (has(o)) out.add(o);
    if (!out.size && has(name)) out.add(name);
    if (!out.size) for (const t of blockFaces(name)) out.add(t);
  } else if (kind === 'item') {
    if (has('item_' + name)) out.add('item_' + name);
    else { let r = null; try { r = mapItem('minecraft:' + name); } catch {} const d = r && !r.curio ? ITEMS[r.id] : null; if (d && !d.isBlock && d.icon != null) out.add(TEX.names[d.icon]); }
  }
  return [...out];
}

// classic sound folders -> our sample families (assets/sfx/manifest.json names)
const MAT = { stone: 'stone', wood: 'wood', gravel: 'gravel', grass: 'grass', sand: 'sand', snow: 'snow', cloth: 'wool', wool: 'wool', ladder: 'wood', glass: 'glass', mud: 'mud', moss: 'leaves', leaves: 'leaves' };
const DIG = { stone: 'stone', wood: 'wood', glass: 'glass', gravel: 'soft', grass: 'soft', sand: 'soft', snow: 'soft', cloth: 'soft', wool: 'soft' };
export function mcSoundTarget(path) {
  const p = path.replace(/^.*?sounds\//, '').replace(/\.ogg$/i, '').replace(/\d+$/, '');
  let m;
  if ((m = /^step\/(\w+)$/.exec(p)) && MAT[m[1]]) return 'step_' + MAT[m[1]];
  if ((m = /^dig\/(\w+)$/.exec(p)) && DIG[m[1]]) return 'dig_' + DIG[m[1]];
  if ((m = /^block\/(\w+)\/(step|break|place|hit)$/.exec(p))) { const k = m[1] === 'wood' ? 'wood' : m[1] === 'stone' ? 'stone' : null; if (k) return (m[2] === 'step' ? 'step_' : m[2] === 'place' ? 'place_' : m[2] === 'break' ? 'break_' : 'dig_') + k; }
  const R = { 'random/explode': 'explosion', 'random/door_open': 'door_open', 'random/door_close': 'door_close', 'random/chestopen': 'box_open', 'random/orb': 'orb', 'random/pop': 'pickup',
    'random/anvil_use': 'anvil', 'random/glass': 'break_glass', 'random/splash': 'splash', 'liquid/splash': 'splash', 'random/bow': null, 'mob/sheep/say': 'sheep', 'note/bell': 'bell',
    'ambient/weather/rain': 'loop_rain', 'random/click': 'ui_tick', 'random/wood_click': 'ui_tick' };
  return R[p] ?? null;
}
