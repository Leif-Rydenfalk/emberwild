// Block and item registry. Pure data so both the main thread and the mesher worker import it
// and agree on ids and texture tile indices. Mods add entries through registerBlock/registerItem
// on both sides in the same order.

import { balanceBlock, balanceItem, TOOL_TIERS } from './balance.js';   // classic numbers win over the ones written here

export const TEX = { names: [], index: {} };
export function tex(name) {
  if (!(name in TEX.index)) { TEX.index[name] = TEX.names.length; TEX.names.push(name); }
  return TEX.index[name];
}

export const BLOCKS = [];      // id -> def (blocks 0..999)
export const ITEMS = {};       // id -> def (blocks and items)
export const BY_NAME = {};     // name -> id

const DEFAULTS = {
  shape: 'cube', solid: true, opaque: true, cutout: false, translucent: false, liquid: false,
  light: 0, filter: 15, hardness: 1, tool: null, tier: 0, sound: 'stone', anim: 0, boxes: null,
  replaceable: false, climb: false, maxStack: 64,
};

export function registerBlock(id, name, o = {}) {
  const d = Object.assign({}, DEFAULTS, o, { id, name, isBlock: true });
  if (d.shape === 'cross') Object.assign(d, { solid: o.solid ?? false, opaque: false, cutout: true, filter: 0 });
  if (d.shape === 'boxes' && o.opaque === undefined) { d.opaque = false; d.filter = o.filter ?? 0; }
  if (!d.opaque && o.filter === undefined && !d.liquid && d.shape === 'cube') d.filter = d.cutout ? 1 : 0;
  // glassy shading (world.js, water/snow builder): anim 9 = clear ice (blue depth, glinting cracks), 8 = glass and stained
  // glass (Fresnel sky / scene mirror, a crisp texel glint). Only for blocks with no animation or light of their own
  if (!d.anim && !d.light && !d.opaque && !d.liquid) {
    if (d.translucent && /(^|_)ice$/.test(name)) d.anim = 9;
    else if (/glass/.test(name) && !/flask|bottle|item_/.test(name)) d.anim = 8;
  }
  const t = o.tex || name;
  const faces = typeof t === 'string' ? { top: t, bottom: t, side: t } : { top: t.top || t.side, bottom: t.bottom || t.top || t.side, side: t.side, front: t.front };
  d.tiles = {
    top: tex(faces.top), bottom: tex(faces.bottom), side: tex(faces.side),
    front: tex(faces.front || faces.side),
  };
  d.icon = o.icon ? tex(o.icon) : d.tiles.side;
  d.display = shown(o.display || title(name));
  if (d.drop === undefined) d.drop = id;
  balanceBlock(d);
  BLOCKS[id] = d; ITEMS[id] = d; BY_NAME[name] = id;
  return d;
}

export function registerItem(id, name, o = {}) {
  const d = Object.assign({ maxStack: 64 }, o, { id, name, isBlock: false });
  d.icon = tex(o.icon || 'item_' + name);
  d.display = shown(o.display || title(name));
  balanceItem(d);
  if (d.durability) d.maxStack = 1;
  ITEMS[id] = d; BY_NAME[name] = id;
  return d;
}

function title(n) { return n.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase()); }
// the deep stone layer reads 'Darkstone' (Leif); internal names stay 'duskstone' so saves keep working
const shown = (t) => t.replace(/Duskstone/g, 'Darkstone').replace(/\bDusk (\w+) Ore\b/g, 'Darkstone $1 Ore')
  .replace(/Skycrystal/g, 'Diamond').replace(/^Arcane Table$/, 'Enchanting Table');   // classic names (Leif)

// ---- blocks ----
const R = registerBlock;
R(0, 'air', { shape: 'none', solid: false, opaque: false, filter: 0, replaceable: true, tex: 'stone' });
R(1, 'stone', { hardness: 1.5, tool: 'pick', drop: 4 });
R(2, 'grass', { tex: { top: 'grass_top', bottom: 'dirt', side: 'grass_side' }, hardness: 0.6, tool: 'shovel', sound: 'grass', drop: 3 });
R(3, 'dirt', { hardness: 0.5, tool: 'shovel', sound: 'gravel' });
R(4, 'cobblestone', { hardness: 2, tool: 'pick' });
R(5, 'oak_planks', { hardness: 2, tool: 'axe', sound: 'wood' });
R(6, 'bedrock', { hardness: -1 });
R(7, 'sand', { hardness: 0.5, tool: 'shovel', sound: 'sand', gravity: true });
R(8, 'gravel', { hardness: 0.6, tool: 'shovel', sound: 'gravel', gravity: true });
R(9, 'oak_log', { tex: { top: 'oak_log_top', side: 'oak_log' }, hardness: 2, tool: 'axe', sound: 'wood' });
R(10, 'oak_leaves', { opaque: false, cutout: true, filter: 1, hardness: 0.2, sound: 'grass', drop: 0, anim: 1 });
R(11, 'glass', { opaque: false, cutout: true, filter: 0, hardness: 0.3, sound: 'glass', drop: 0 });
R(12, 'water', { shape: 'liquid', liquid: true, solid: false, opaque: false, translucent: true, filter: 2, hardness: -1, replaceable: true, anim: 2, drop: 0 });
R(13, 'lava', { shape: 'liquid', liquid: true, solid: false, opaque: false, translucent: false, filter: 0, light: 15, hardness: -1, replaceable: true, anim: 3, drop: 0 });
R(14, 'coal_ore', { hardness: 3, tool: 'pick', drop: 1001, xp: 1 });
R(15, 'iron_ore', { hardness: 3, tool: 'pick', tier: 1 });
R(16, 'gold_ore', { hardness: 3, tool: 'pick', tier: 2 });
R(17, 'azurite_ore', { hardness: 3, tool: 'pick', tier: 1, drop: 1004, dropN: [3, 6], xp: 3 });
R(18, 'skycrystal_ore', { hardness: 3, tool: 'pick', tier: 2, drop: 1005, xp: 5 });
R(19, 'crafting_table', { tex: { top: 'crafting_top', bottom: 'oak_planks', side: 'crafting_side', front: 'crafting_front' }, hardness: 2.5, tool: 'axe', sound: 'wood', ui: 'craft' });
R(20, 'kiln', { tex: { top: 'kiln_top', side: 'kiln_side', front: 'kiln_front' }, hardness: 3.5, tool: 'pick', ui: 'kiln' });
R(21, 'kiln_lit', { tex: { top: 'kiln_top', side: 'kiln_side', front: 'kiln_front_lit' }, hardness: 3.5, tool: 'pick', light: 13, drop: 20, ui: 'kiln' });
R(22, 'chest', { tex: { top: 'chest_top', side: 'chest_side', front: 'chest_front' }, hardness: 2.5, tool: 'axe', sound: 'wood', ui: 'chest',
  shape: 'boxes', boxes: [[1, 0, 1, 15, 14, 15]], opaque: false, filter: 0 });
R(23, 'torch', { shape: 'boxes', boxes: [[7, 0, 7, 9, 10, 9]], solid: false, light: 14, hardness: 0, sound: 'wood', tex: 'torch', icon: 'torch' });
R(24, 'tall_grass', { shape: 'cross', hardness: 0, sound: 'grass', drop: 1017, dropChance: 0.15, replaceable: true, anim: 1, tint: true });
R(25, 'red_flower', { shape: 'cross', hardness: 0, sound: 'grass', anim: 1 });
R(26, 'yellow_flower', { shape: 'cross', hardness: 0, sound: 'grass', anim: 1 });
R(27, 'cactus', { tex: { top: 'cactus_top', side: 'cactus_side' }, shape: 'boxes', boxes: [[1, 0, 1, 15, 16, 15]], hardness: 0.4, sound: 'wool', damage: 1 });
R(28, 'snow_block', { hardness: 0.2, tool: 'shovel', sound: 'snow' });
R(29, 'snowy_grass', { tex: { top: 'snow_block', bottom: 'dirt', side: 'snowy_grass_side' }, hardness: 0.6, tool: 'shovel', sound: 'snow', drop: 3 });
R(30, 'ice', { opaque: false, translucent: true, filter: 2, hardness: 0.5, sound: 'glass', drop: 0, slip: 0.98 });
R(31, 'sandstone', { tex: { top: 'sandstone_top', side: 'sandstone' }, hardness: 0.8, tool: 'pick' });
R(32, 'clay', { hardness: 0.6, tool: 'shovel', sound: 'gravel' });
R(33, 'bricks', { hardness: 2, tool: 'pick' });
R(34, 'stone_bricks', { hardness: 1.5, tool: 'pick' });
R(35, 'mossy_cobblestone', { hardness: 2, tool: 'pick' });
R(36, 'obsidian', { hardness: 50, tool: 'pick', tier: 3 });
R(37, 'birch_log', { tex: { top: 'birch_log_top', side: 'birch_log' }, hardness: 2, tool: 'axe', sound: 'wood' });
R(38, 'birch_leaves', { opaque: false, cutout: true, filter: 1, hardness: 0.2, sound: 'grass', drop: 0, anim: 1 });
R(39, 'birch_planks', { hardness: 2, tool: 'axe', sound: 'wood' });
R(40, 'pine_log', { tex: { top: 'pine_log_top', side: 'pine_log' }, hardness: 2, tool: 'axe', sound: 'wood' });
R(41, 'pine_leaves', { opaque: false, cutout: true, filter: 1, hardness: 0.2, sound: 'grass', drop: 0, anim: 1 });
R(42, 'pine_planks', { hardness: 2, tool: 'axe', sound: 'wood' });
export const WOOL_COLORS = ['white', 'red', 'orange', 'yellow', 'lime', 'cyan', 'blue', 'purple', 'black'];
WOOL_COLORS.forEach((c, i) => R(43 + i, c + '_wool', { hardness: 0.8, sound: 'wool' }));
R(52, 'bookshelf', { tex: { top: 'oak_planks', side: 'bookshelf' }, hardness: 1.5, tool: 'axe', sound: 'wood', drop: 1027, dropN: [3, 3] });
R(53, 'glow_lamp', { hardness: 0.3, light: 15, sound: 'glass' });
R(54, 'farmland', { tex: { top: 'farmland', bottom: 'dirt', side: 'dirt' }, shape: 'boxes', boxes: [[0, 0, 0, 16, 15, 16]], opaque: true, filter: 15, hardness: 0.6, tool: 'shovel', sound: 'gravel', drop: 3 });
for (let s = 0; s < 4; s++) R(55 + s, 'wheat_' + s, { shape: 'cross', hardness: 0, sound: 'grass', tex: 'wheat_' + s, drop: s === 3 ? 1018 : 1017, crop: s, anim: 1, display: 'Wheat' });
R(59, 'oak_sapling', { shape: 'cross', hardness: 0, sound: 'grass', anim: 1 });
R(60, 'bed', { tex: { top: 'bed_foot_top', side: 'bed_side', bottom: 'oak_planks' }, icon: 'bed_icon', shape: 'boxes', boxes: [[0, 0, 0, 16, 9, 16]], hardness: 0.2, sound: 'wool', ui: 'bed' });
// A bed is two blocks like the classic one: the foot (id 60 is the item and the foot facing +z) and the
// head one block further along the facing. BED[part][dir]: part 0 foot, 1 head; dir 0 +z, 1 -z, 2 +x, 3 -x
// is the direction from foot to head. Old one-block beds (60) stay valid feet.
export const BED = [[60, 98, 99, 115], [116, 117, 118, 119]];
export const BED_DIRS = [[0, 0, 1], [0, 0, -1], [1, 0, 0], [-1, 0, 0]];
{
  const FACE = [4, 5, 0, 1], OPP = [5, 4, 1, 0], ROT = [0, 2, 3, 1];   // mesher face toward dir / away; top-texture turns (image bottom -> dir)
  const side = tex('bed_side'), wood = tex('oak_planks'), tops = [tex('bed_foot_top'), tex('bed_head_top')], ends = [tex('bed_foot_end'), tex('bed_head_end')];
  for (let part = 0; part < 2; part++) for (let dir = 0; dir < 4; dir++) {
    const id = BED[part][dir];
    const d = id === 60 ? BLOCKS[60] : registerBlock(id, `bed_${part ? 'head' : 'foot'}_${dir}`, { tex: { top: 'bed_foot_top', side: 'bed_side', bottom: 'oak_planks' }, shape: 'boxes', boxes: [[0, 0, 0, 16, 9, 16]], hardness: 0.2, sound: 'wool', ui: 'bed', drop: 60, display: 'Bed', creative: false, hidden: true });
    const ft = [side, side, tops[part], wood, side, side];
    ft[part ? FACE[dir] : OPP[dir]] = ends[part];
    Object.assign(d, { ftiles: ft, frot: ROT[dir], bed: { part, dir }, orient: false });
  }
}
R(61, 'arcane_table', { tex: { top: 'arcane_top', side: 'arcane_side', bottom: 'obsidian' }, shape: 'boxes', boxes: [[0, 0, 0, 16, 12, 16]], hardness: 5, tool: 'pick', light: 7, ui: 'enchant' });
R(62, 'lore_tablet', { tex: { top: 'stone_bricks', side: 'lore_tablet', front: 'lore_tablet' }, hardness: -1, light: 9, ui: 'lore' });
R(63, 'ember_portal', { shape: 'portal', solid: false, opaque: false, translucent: true, filter: 0, light: 11, hardness: -1, anim: 4, drop: 0 });
R(64, 'cinderstone', { hardness: 0.4, tool: 'pick' });
R(65, 'sunshard', { hardness: 0.3, light: 15, sound: 'glass', drop: 1028, dropN: [2, 4] });
R(66, 'ashsoil', { hardness: 0.5, tool: 'shovel', sound: 'sand', slow: 0.4 });
R(67, 'ember_quartz_ore', { tex: { top: 'ember_quartz_ore', side: 'ember_quartz_ore' }, hardness: 3, tool: 'pick', drop: 1006, xp: 2 });
R(68, 'ember_bricks', { hardness: 2, tool: 'pick' });
R(69, 'magma_rock', { hardness: 0.5, tool: 'pick', light: 6, damage: 1 });
R(70, 'palestone', { hardness: 3, tool: 'pick' });
R(71, 'riftstone', { hardness: 50, tool: 'pick', tier: 3, light: 4 });
R(72, 'void_portal', { shape: 'portal', solid: false, opaque: false, translucent: true, filter: 0, light: 13, hardness: -1, anim: 5, drop: 0 });
R(73, 'void_crystal', { hardness: 0.5, light: 15, sound: 'glass', drop: 0, opaque: false, cutout: true });
R(74, 'pumpkin', { tex: { top: 'pumpkin_top', side: 'pumpkin_side', front: 'pumpkin_side' }, hardness: 1, tool: 'axe', sound: 'wood' });
R(75, 'jack_lantern', { tex: { top: 'pumpkin_top', side: 'pumpkin_side', front: 'jack_front' }, hardness: 1, tool: 'axe', sound: 'wood', light: 15 });
R(76, 'blastkeg', { tex: { top: 'blastkeg_top', side: 'blastkeg_side' }, hardness: 0, sound: 'grass', explosive: 4 });
R(77, 'ladder', { shape: 'boxes', boxes: [[0, 0, 14, 16, 16, 16]], solid: true, hardness: 0.4, tool: 'axe', sound: 'wood', climb: true, tex: 'ladder' });
R(78, 'oak_fence', { tex: 'oak_planks', shape: 'boxes', boxes: [[6, 0, 6, 10, 16, 10], [6, 12, 0, 10, 15, 16], [0, 12, 6, 16, 15, 10]], collide: [[6, 0, 6, 10, 24, 10]], hardness: 2, tool: 'axe', sound: 'wood', icon: 'oak_planks' });
R(79, 'stone_slab', { tex: { top: 'stone_bricks', side: 'stone_bricks' }, shape: 'boxes', boxes: [[0, 0, 0, 16, 8, 16]], hardness: 2, tool: 'pick' });
R(80, 'oak_slab', { tex: 'oak_planks', shape: 'boxes', boxes: [[0, 0, 0, 16, 8, 16]], hardness: 2, tool: 'axe', sound: 'wood' });
R(81, 'iron_block', { hardness: 5, tool: 'pick', tier: 1 });
R(82, 'gold_block', { hardness: 3, tool: 'pick', tier: 2 });
R(83, 'skycrystal_block', { hardness: 5, tool: 'pick', tier: 2 });
R(84, 'azurite_block', { hardness: 3, tool: 'pick', tier: 1 });
R(85, 'quartz_block', { hardness: 0.8, tool: 'pick' });
R(86, 'red_mushroom', { shape: 'cross', hardness: 0, sound: 'grass' });
R(87, 'brown_mushroom', { shape: 'cross', hardness: 0, sound: 'grass', light: 1 });
R(88, 'reeds', { shape: 'cross', hardness: 0, sound: 'grass', anim: 1, drop: 1029 });
R(89, 'glass_pane', { tex: 'glass', shape: 'boxes', boxes: [[7, 0, 0, 9, 16, 16], [0, 0, 7, 16, 16, 9]], hardness: 0.3, sound: 'glass', drop: 0, cutout: true });

// doors: id = 90 + axis*4 + open*2 + upper
for (let axis = 0; axis < 2; axis++) for (let open = 0; open < 2; open++) for (let up = 0; up < 2; up++) {
  const id = 90 + axis * 4 + open * 2 + up;
  const panelX = (axis === 0) !== (open === 1);
  const box = panelX ? [0, 0, 0, 16, 16, 3] : [0, 0, 0, 3, 16, 16];
  R(id, `oak_door_${axis}${open}${up}`, { tex: up ? 'door_top' : 'door_bottom', shape: 'boxes', boxes: [box], hardness: 3, tool: 'axe', sound: 'wood',
    drop: 1030, door: { axis, open, up }, display: 'Oak Door', icon: 'item_oak_door', hidden: true });
}
// stairs: id = 100 + mat*4 + dir (dir: 0 +x high side, 1 -x, 2 +z, 3 -z)
const STAIR_MATS = [['oak', 'oak_planks', 'axe', 'wood'], ['cobblestone', 'cobblestone', 'pick', 'stone'], ['stone_brick', 'stone_bricks', 'pick', 'stone']];
STAIR_MATS.forEach(([m, t, tool, sound], mi) => {
  for (let dir = 0; dir < 4; dir++) {
    const top = [[8, 8, 0, 16, 16, 16], [0, 8, 0, 8, 16, 16], [0, 8, 8, 16, 16, 16], [0, 8, 0, 16, 16, 8]][dir];
    R(100 + mi * 4 + dir, `${m}_stairs_${dir}`, { tex: t, shape: 'boxes', boxes: [[0, 0, 0, 16, 8, 16], top], hardness: 2, tool, sound,
      drop: 100 + mi * 4, stairs: { mat: mi, dir }, display: title(m) + ' Stairs', hidden: dir > 0 });
  }
});

// v8 faint cave light (889-892, TENTATIVE: free gap between mobs 860-879 and building 920-999; 112-115 is taken by medieval chests); painters in src/content/worldgen_extra.js
R(889, 'faint_moss', { shape: 'boxes', boxes: [[0, 0, 0, 16, 1, 16]], solid: false, opaque: false, filter: 0, hardness: 0.1, sound: 'grass', light: 3, replaceable: true, drop: 0 });
R(890, 'pale_glowcap', { shape: 'cross', solid: false, hardness: 0, sound: 'grass', light: 4, anim: 1, replaceable: true, drop: 0 });
R(891, 'lantern_root', { shape: 'cross', solid: false, hardness: 0, sound: 'grass', light: 5, anim: 1, climb: true, drop: 0 });
R(892, 'wall_fungus', { shape: 'cross', solid: false, hardness: 0, sound: 'grass', light: 3, drop: 0 });
// ---- v3 worldgen blocks (120-199 worldgen; never renumber) ----
const leafO = { opaque: false, cutout: true, filter: 1, hardness: 0.2, sound: 'grass', drop: 0, anim: 1 };
const logT = (n, o = {}) => Object.assign({ tex: { top: n + '_top', side: n }, hardness: 2, tool: 'axe', sound: 'wood' }, o);
const plantO = { shape: 'cross', hardness: 0, sound: 'grass', anim: 1, replaceable: true };
R(120, 'duskstone', { hardness: 2.5, tool: 'pick', drop: 125 });
R(121, 'dusk_coal_ore', { hardness: 3.5, tool: 'pick', drop: 1001, xp: 1 });
R(122, 'dusk_iron_ore', { hardness: 3.5, tool: 'pick', tier: 1, drop: 15 });
R(123, 'dusk_gold_ore', { hardness: 3.5, tool: 'pick', tier: 2, drop: 16 });
R(124, 'dusk_azurite_ore', { hardness: 3.5, tool: 'pick', tier: 1, drop: 1004, dropN: [3, 6], xp: 3 });
R(125, 'cobbled_duskstone', { hardness: 2.5, tool: 'pick' });
R(126, 'dusk_skycrystal_ore', { hardness: 3.5, tool: 'pick', tier: 2, drop: 1005, xp: 5 });
R(127, 'red_sand', { hardness: 0.5, tool: 'shovel', sound: 'sand', gravity: true });
// wet shore sand (2026-11-30, Leif: "wet sand at the shore"): the top block of sand at the waterline (worldgen.js _wetShore);
// darker and smoother, digs to plain sand. 381: the free gap after the candles (374-380), below flora (400+).
R(381, 'wet_sand', { hardness: 0.6, tool: 'shovel', sound: 'sand', gravity: true, drop: 7, display: 'Wet Sand' });
R(128, 'fired_clay', { hardness: 1.2, tool: 'pick' });
R(129, 'rust_clay', { hardness: 1.2, tool: 'pick' });
R(130, 'cream_clay', { hardness: 1.2, tool: 'pick' });
R(131, 'umber_clay', { hardness: 1.2, tool: 'pick' });
R(132, 'rose_clay', { hardness: 1.2, tool: 'pick' });
R(133, 'mud', { hardness: 0.5, tool: 'shovel', sound: 'gravel', slow: 0.7 });
R(134, 'moss_block', { hardness: 0.3, tool: 'shovel', sound: 'grass' });
R(135, 'mossy_stone_bricks', { hardness: 1.5, tool: 'pick' });
R(136, 'cracked_stone_bricks', { hardness: 1.5, tool: 'pick' });
R(137, 'amberwood_log', logT('amberwood_log'));
R(138, 'amberwood_leaves', leafO);
R(139, 'amberwood_planks', { hardness: 2, tool: 'axe', sound: 'wood' });
R(140, 'duskwood_log', logT('duskwood_log'));
R(141, 'duskwood_leaves', leafO);
R(142, 'duskwood_planks', { hardness: 2, tool: 'axe', sound: 'wood' });
R(143, 'canopy_log', logT('canopy_log'));
R(144, 'canopy_leaves', leafO);
R(145, 'canopy_planks', { hardness: 2, tool: 'axe', sound: 'wood' });
R(146, 'hanging_vines', Object.assign({}, plantO, { climb: true, solid: false }));
R(147, 'leaf_litter', { tex: { top: 'leaf_litter', bottom: 'dirt', side: 'leaf_litter_side' }, hardness: 0.5, tool: 'shovel', sound: 'grass', drop: 3 });
R(148, 'withered_shrub', Object.assign({}, plantO, { drop: 1000 }));
R(149, 'wood_fern', Object.assign({}, plantO, { drop: 0 }));
R(150, 'bluebell', plantO);
R(151, 'meadow_daisy', plantO);
R(152, 'pond_lily', { shape: 'boxes', boxes: [[0, 0, 0, 16, 1, 16]], solid: true, hardness: 0, sound: 'grass', opaque: false, filter: 0 });
R(153, 'packed_ice', { hardness: 0.5, sound: 'glass', slip: 0.98 });
R(154, 'trodden_path', { tex: { top: 'trodden_path', bottom: 'dirt', side: 'trodden_path_side' }, hardness: 0.6, tool: 'shovel', sound: 'gravel', drop: 3 });
R(155, 'old_lantern', { shape: 'boxes', boxes: [[5, 0, 5, 11, 8, 11]], solid: false, light: 13, hardness: 0.5, tool: 'pick', sound: 'stone' });
R(156, 'dusk_bell', { shape: 'boxes', boxes: [[4, 2, 4, 12, 12, 12]], hardness: 3, tool: 'pick', sound: 'stone' });
R(157, 'reading_stand', { tex: { top: 'reading_stand_top', side: 'reading_stand', bottom: 'oak_planks' }, shape: 'boxes', boxes: [[3, 0, 3, 13, 12, 13]], hardness: -1, sound: 'wood', ui: 'lore' });
R(158, 'vault_seal', { hardness: 50, tool: 'pick', tier: 3, light: 3 });
R(159, 'lumen_bricks', { hardness: 2, tool: 'pick' });
R(160, 'cracked_lumen_bricks', { hardness: 2, tool: 'pick' });
R(161, 'mossy_lumen_bricks', { hardness: 2, tool: 'pick' });
R(162, 'lumen_pillar', { tex: { top: 'lumen_pillar_top', side: 'lumen_pillar' }, hardness: 2, tool: 'pick' });
R(163, 'cracked_ember_bricks', { hardness: 2, tool: 'pick' });
R(164, 'ember_lantern', { hardness: 0.5, light: 14, sound: 'glass' });
R(165, 'pale_bricks', { hardness: 3, tool: 'pick' });
R(166, 'cracked_pale_bricks', { hardness: 3, tool: 'pick' });
R(167, 'pale_pillar', { tex: { top: 'pale_pillar_top', side: 'pale_pillar' }, hardness: 3, tool: 'pick' });
R(168, 'thatch', { hardness: 0.5, sound: 'grass' });
R(169, 'mud_bricks', { hardness: 1.5, tool: 'pick' });
R(170, 'carved_sandstone', { tex: { top: 'sandstone_top', side: 'carved_sandstone' }, hardness: 0.8, tool: 'pick' });
R(171, 'straw_bale', { tex: { top: 'straw_bale_top', side: 'straw_bale' }, hardness: 0.5, sound: 'grass' });
R(172, 'dusk_tiles', { hardness: 3, tool: 'pick' });
R(173, 'cap_block', { hardness: 0.2, sound: 'wool', drop: 86 });
R(174, 'cap_stem', { hardness: 0.2, sound: 'wool', drop: 0 });
R(175, 'spore_turf', { tex: { top: 'spore_turf', bottom: 'dirt', side: 'spore_turf_side' }, hardness: 0.6, tool: 'shovel', sound: 'grass', drop: 3 });
R(176, 'glowmoss_block', { hardness: 0.3, tool: 'shovel', sound: 'grass', light: 7 });
R(177, 'violet_turf', { tex: { top: 'violet_turf', bottom: 'dirt', side: 'violet_turf_side' }, hardness: 0.6, tool: 'shovel', sound: 'grass', drop: 3 });
R(178, 'deep_moss', { tex: { top: 'deep_moss', bottom: 'dirt', side: 'deep_moss_side' }, hardness: 0.6, tool: 'shovel', sound: 'grass', drop: 3 });
R(179, 'glowcap', Object.assign({}, plantO, { light: 10 }));
R(180, 'gloam_log', logT('gloam_log', { light: 4 }));
R(181, 'gloam_leaves', Object.assign({}, leafO, { light: 8 }));
R(182, 'elder_log', logT('elder_log'));
R(183, 'elder_leaves', leafO);
R(184, 'veil_log', logT('veil_log'));
R(185, 'veil_leaves', leafO);
// v3 structure blocks (186-219)
R(186, 'spawner_cage', { opaque: false, cutout: true, filter: 0, hardness: 5, tool: 'pick', drop: 0, light: 2, xp: 8, spawner: true });
R(187, 'mine_track', { shape: 'boxes', boxes: [[0, 0, 0, 16, 1, 16]], solid: false, opaque: false, filter: 0, hardness: 0.7, tool: 'pick', sound: 'stone', replaceable: false });
R(188, 'silk_web', { shape: 'cross', solid: false, hardness: 4, tool: 'sword', drop: 1011, slow: 0.15, sound: 'wool' });
R(189, 'tidestone', { hardness: 1.5, tool: 'pick' });
R(190, 'tidestone_bricks', { hardness: 1.5, tool: 'pick' });
R(191, 'dark_tidestone', { hardness: 1.5, tool: 'pick' });
R(192, 'tide_lantern', { hardness: 0.3, light: 15, sound: 'glass' });
R(193, 'ashen_bricks', { hardness: 2, tool: 'pick' });
R(194, 'cracked_ashen_bricks', { hardness: 2, tool: 'pick' });
R(195, 'gilded_ashen_bricks', { hardness: 2, tool: 'pick', drop: 1003, dropN: [1, 3] });
R(196, 'hush_vein', { hardness: 0.5, tool: 'shovel', light: 4, sound: 'wool', xp: 1 });
R(197, 'hush_bloom', { shape: 'cross', hardness: 0.5, light: 6, sound: 'wool', drop: 0, hush: true });
R(198, 'duskstone_bricks', { hardness: 2.5, tool: 'pick' });
R(199, 'polished_duskstone', { hardness: 2.5, tool: 'pick' });
R(200, 'painted_tile', { hardness: 1, tool: 'pick' });
R(201, 'painted_urn', { shape: 'boxes', boxes: [[3, 0, 3, 13, 14, 13]], hardness: 0.3, sound: 'glass', drop: 1306, opaque: false, filter: 0 });
R(202, 'loose_gravel', { tex: 'gravel', hardness: 0.6, tool: 'shovel', sound: 'gravel', drop: 1306, dropChance: 0.35, brushable: true });
R(203, 'loose_sand', { tex: 'sand', hardness: 0.5, tool: 'shovel', sound: 'sand', drop: 1306, dropChance: 0.35, brushable: true });
R(204, 'rift_frame', { tex: { top: 'rift_frame_top', side: 'rift_frame_side', bottom: 'duskstone' }, hardness: -1, light: 1, riftFrame: true });
R(205, 'rift_frame_eyed', { tex: { top: 'rift_frame_eyed_top', side: 'rift_frame_side', bottom: 'duskstone' }, hardness: -1, light: 7, riftFrame: true, eyed: true });
R(206, 'pressure_tile', { tex: 'sandstone_top', shape: 'boxes', boxes: [[1, 0, 1, 15, 1, 15]], solid: false, opaque: false, filter: 0, hardness: 0.5, tool: 'pick', trap: true });
R(207, 'stone_lever', { shape: 'boxes', boxes: [[6, 0, 6, 10, 10, 10]], solid: false, opaque: false, filter: 0, hardness: 0.5, sound: 'stone', lever: true });
R(208, 'canvas', { hardness: 0.8, sound: 'wool' });
// v4 deep strata and sky isles (209-229)
R(209, 'gloomrock', { hardness: 3, tool: 'pick' });
R(210, 'umbral_stone', { hardness: 3.5, tool: 'pick' });
R(211, 'abyssal_basalt', { tex: { top: 'abyssal_basalt_top', side: 'abyssal_basalt' }, hardness: 4, tool: 'pick' });
R(212, 'primeval_stone', { hardness: 4.5, tool: 'pick', tier: 1 });
R(213, 'ancient_bone_block', { tex: { top: 'ancient_bone_top', side: 'ancient_bone_block' }, hardness: 2, tool: 'pick', drop: 1015, dropN: [3, 5] });
R(214, 'cave_crystal', { opaque: false, translucent: true, filter: 1, hardness: 1.5, tool: 'pick', light: 9, sound: 'glass', drop: 1005, dropChance: 0.25 });
R(215, 'crystal_cluster', { shape: 'cross', hardness: 0.5, light: 11, sound: 'glass', drop: 1005, dropChance: 0.5 });
R(216, 'fungal_turf', { tex: { top: 'fungal_turf', bottom: 'gloomrock', side: 'fungal_turf_side' }, hardness: 1, tool: 'shovel', sound: 'grass', drop: 209 });
R(217, 'giant_fungus_stem', { hardness: 1, tool: 'axe', sound: 'wood' });
R(218, 'giant_fungus_cap', { hardness: 0.3, sound: 'wool', light: 7, drop: 0 });
R(219, 'glow_fungus', { shape: 'cross', hardness: 0, light: 9, sound: 'grass', replaceable: true });
R(220, 'deep_coal_ore', { hardness: 4, tool: 'pick', drop: 1001, dropN: [1, 2], xp: 1 });
R(221, 'deep_iron_ore', { hardness: 4, tool: 'pick', tier: 1, drop: 15, dropN: [1, 2] });
R(222, 'deep_gold_ore', { hardness: 4, tool: 'pick', tier: 2, drop: 16, dropN: [1, 2] });
R(223, 'deep_azurite_ore', { hardness: 4, tool: 'pick', tier: 1, drop: 1004, dropN: [4, 8], xp: 4 });
R(224, 'deep_skycrystal_ore', { hardness: 4, tool: 'pick', tier: 2, drop: 1005, dropN: [1, 2], xp: 6 });
R(225, 'heartstone_ore', { hardness: 6, tool: 'pick', tier: 3, light: 5, drop: 1310, xp: 12 });
R(226, 'cloudstone', { hardness: 1.5, tool: 'pick' });
// v6 withered lands (253-255; 227-252 belong to content/medieval.js); painters in src/content/worldgen_extra.js
R(253, 'withered_grass', { tex: { top: 'withered_grass_top', bottom: 'dirt', side: 'withered_grass_side' }, hardness: 0.6, tool: 'shovel', sound: 'grass', drop: 3 });
R(254, 'scorched_earth', { hardness: 0.6, tool: 'shovel', sound: 'gravel', drop: 3 });
R(255, 'blighted_soil', { tex: { top: 'blighted_soil', bottom: 'dirt', side: 'blighted_soil_side' }, hardness: 0.6, tool: 'shovel', sound: 'gravel', drop: 3 });
// v7 lush caves (297-299; 256-296 belong to content/kitchen.js); painters in src/content/worldgen_extra.js
R(297, 'glowberry_vine', { shape: 'cross', solid: false, hardness: 0, sound: 'grass', climb: true, light: 12, anim: 1, replaceable: true, drop: 0 });
R(298, 'spore_bloom', { shape: 'cross', solid: false, hardness: 0, sound: 'grass', light: 6, anim: 1, drop: 0 });
R(299, 'cave_bush', { tex: { top: 'cave_bush_top', side: 'cave_bush' }, opaque: false, cutout: true, filter: 1, hardness: 0.3, sound: 'grass', drop: 0 });

// ---- items ----
const I = registerItem;
I(1000, 'stick'); I(1001, 'coal', { fuel: 8 }); I(1002, 'iron_ingot'); I(1003, 'gold_ingot');
I(1004, 'azurite'); I(1005, 'skycrystal'); I(1006, 'ember_quartz'); I(1007, 'ember_core', { display: 'Ember Core' });
I(1008, 'void_eye'); I(1009, 'flint'); I(1010, 'flint_striker', { durability: 64 }); I(1011, 'string'); I(1012, 'feather');
I(1013, 'arrow'); I(1014, 'bow', { durability: 384 }); I(1015, 'bone'); I(1016, 'leather');
I(1017, 'wheat_seeds', { places: 55 }); I(1018, 'wheat'); I(1019, 'bread', { food: 5 }); I(1020, 'apple', { food: 4 });
I(1021, 'raw_meat', { food: 2 }); I(1022, 'cooked_meat', { food: 8 }); I(1023, 'bucket', { maxStack: 16 });
I(1024, 'water_bucket', { maxStack: 1, places: 12 }); I(1025, 'lava_bucket', { maxStack: 1, places: 13, fuel: 100 });
I(1026, 'spore_sac'); I(1027, 'book'); I(1028, 'sunshard_dust'); I(1029, 'reed_stalk', { places: 88 });
I(1030, 'oak_door', { places: 90 }); I(1031, 'heart_of_dawn', { maxStack: 1 }); I(1032, 'raw_chicken', { food: 2 });
I(1033, 'cooked_chicken', { food: 6 }); I(1034, 'golden_apple', { food: 10, regen: true }); I(1035, 'paper');
// v3 relics found in ruins (1300+)
I(1300, 'keeper_token', { display: 'Worn Keeper Token' }); I(1301, 'old_coin', { display: 'Old Coin' });
I(1302, 'lens_shard', { display: 'Lumen Lens Shard' }); I(1303, 'ember_sigil', { display: 'Ember Sigil' });
I(1304, 'faded_letter', { display: 'Faded Letter' }); I(1305, 'tarnished_key', { display: 'Tarnished Key', maxStack: 1 });
I(1306, 'potsherd', { display: 'Painted Potsherd' }); I(1307, 'tide_scale', { display: 'Tide Scale' }); I(1308, 'drift_wings', { display: 'Drift Wings', maxStack: 1, durability: 432 });
I(1309, 'hush_echo', { display: 'Hush Echo' });
I(1310, 'heartstone', { display: 'Heartstone' });

export const TIERS = [
  { name: 'wooden', mat: 5, tier: 0 },
  { name: 'stone', mat: 4, tier: 1 },
  { name: 'iron', mat: 1002, tier: 2 },
  { name: 'skycrystal', mat: 1005, tier: 3 },
].map(t => Object.assign(t, { speed: TOOL_TIERS[t.name].speed, dur: TOOL_TIERS[t.name].durability }));   // numbers: src/balance.js
export const TOOL_KINDS = ['pickaxe', 'axe', 'shovel', 'sword', 'hoe'];
TIERS.forEach((t, ti) => TOOL_KINDS.forEach((k, ki) => {
  const tool = { pickaxe: 'pick', axe: 'axe', shovel: 'shovel', sword: 'sword', hoe: 'hoe' }[k];
  const base = { pickaxe: 2, axe: 3, shovel: 1.5, sword: 4, hoe: 1 }[k];
  I(1100 + ti * 10 + ki, `${t.name}_${k}`, { tool, speed: t.speed, tier: t.tier, durability: t.dur, damage: base + t.dmg, icon: `tool_${k}_${ti}` });
}));
export const ARMOR_SLOTS = ['helmet', 'chestplate', 'leggings', 'boots'];
[['iron', 2, 1002, 240], ['skycrystal', 3, 1005, 500]].forEach(([n, ti, mat, dur], ai) => ARMOR_SLOTS.forEach((s, si) => {
  I(1200 + ai * 10 + si, `${n}_${s}`, { armor: { slot: si, points: [[2, 6, 5, 2], [3, 8, 6, 3]][ai][si] }, durability: dur, icon: `armor_${si}_${ai}` });
}));

export function blockOf(id) { return BLOCKS[id] || BLOCKS[0]; }
export function itemOf(id) { return ITEMS[id]; }
export const AIR = 0;
