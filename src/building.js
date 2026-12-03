// WP7 building: colours and dyes, block families (data), the id plan, block-state math and recipes.
// Pure module (no DOM, no three.js): content/building.js registers what PLAN allocates, tests import it.
//
// Ids: WP7 owns blocks 920-999 and items 1730-1799. Blocks are allocated from PLAN in order, first fit,
// over RANGES. PLAN and RANGES are APPEND ONLY: appending keeps every existing id where it is, and an
// entry that does not fit yet is simply not registered (allocate().cut) until a range is appended.
import { BY_NAME as B, BLOCKS, ITEMS } from './blocks.js';

export const RANGES = [[920, 999]];
export const ITEM_BASE = 1730, ITEM_MAX = 1799;

// ---- the 16 colours ----
export const COLORS = ['white', 'light_gray', 'gray', 'black', 'brown', 'red', 'orange', 'yellow', 'lime', 'green', 'cyan', 'light_blue', 'blue', 'purple', 'magenta', 'pink'];
export const HEX = {
  white: '#eef0f0', light_gray: '#9d9d97', gray: '#4c5458', black: '#1f1f25', brown: '#835432', red: '#b02e26', orange: '#f08020', yellow: '#f8d03d',
  lime: '#80c71f', green: '#5e7c16', cyan: '#169c9c', light_blue: '#3ab3da', blue: '#3c44aa', purple: '#8932b8', magenta: '#c74ebd', pink: '#f38baa',
};
// wool that blocks.js already has (ids 43-51)
export const OLD_WOOL = ['white', 'red', 'orange', 'yellow', 'lime', 'cyan', 'blue', 'purple', 'black'];
export const NEW_WOOL = COLORS.filter(c => !OLD_WOOL.includes(c));
export const woolName = c => c + '_wool';
export const dyeName = c => c + '_dye';

// dye sources: plants and minerals give the primaries, mixing gives the rest. [inputs (names), colour, count]
export const DYE_SOURCES = [
  [['red_flower'], 'red', 1], [['yellow_flower'], 'yellow', 1], [['azurite'], 'blue', 1], [['coal'], 'black', 1],
  [['ember_quartz'], 'white', 2], [['bone_meal'], 'white', 1], [['brown_mushroom'], 'brown', 1], [['hanging_vines'], 'green', 1],
  [['bluebell'], 'light_blue', 1], [['meadow_daisy'], 'light_gray', 1],
  [['red_dye', 'yellow_dye'], 'orange', 2], [['green_dye', 'white_dye'], 'lime', 2], [['red_dye', 'white_dye'], 'pink', 2],
  [['black_dye', 'white_dye'], 'gray', 2], [['gray_dye', 'white_dye'], 'light_gray', 2], [['blue_dye', 'green_dye'], 'cyan', 2],
  [['red_dye', 'blue_dye'], 'purple', 2], [['purple_dye', 'pink_dye'], 'magenta', 2], [['blue_dye', 'white_dye'], 'light_blue', 2],
];

// ---- items (fixed ids, append only) ----
export const ITEM_PLAN = [
  ...COLORS.map((c, i) => [ITEM_BASE + i, dyeName(c), { dye: c }]),
  [1746, 'brush', { durability: 64 }], [1747, 'sign', { maxStack: 16, decor: 'sign' }], [1748, 'banner', { maxStack: 16, decor: 'banner' }],
  [1749, 'item_frame', { decor: 'frame' }], [1750, 'painting', { decor: 'painting' }], [1751, 'armor_stand', { maxStack: 16, decor: 'stand', display: 'Armour Stand' }],
  [1752, 'honeycomb', {}], [1753, 'honey_bottle', { food: 6, maxStack: 16 }], [1754, 'copper_ingot', {}],
  [1755, 'disc_hush', { maxStack: 1, disc: 0, display: 'Disc of the Hush' }], [1756, 'disc_coin', { maxStack: 1, disc: 1, display: 'Disc of Old Coin' }],
  [1757, 'disc_ember', { maxStack: 1, disc: 2, display: 'Disc of Embers' }], [1758, 'disc_tide', { maxStack: 1, disc: 3, display: 'Disc of the Tide' }],
];

// ---- block families ----
// material -> [texture, tool, sound, hardness]
const MAT = {
  sandstone: ['sandstone', 'pick', 'stone', 0.8], bricks: ['bricks', 'pick', 'stone', 2], cobblestone: ['cobblestone', 'pick', 'stone', 2],
  birch: ['birch_planks', 'axe', 'wood', 2], pine: ['pine_planks', 'axe', 'wood', 2], duskstone_brick: ['duskstone_bricks', 'pick', 'stone', 2.5],
  polished_duskstone: ['polished_duskstone', 'pick', 'stone', 2.5], mud_brick: ['mud_bricks', 'pick', 'stone', 1.5], ember_brick: ['ember_bricks', 'pick', 'stone', 2],
  pale_brick: ['pale_bricks', 'pick', 'stone', 3], stone_brick: ['stone_bricks', 'pick', 'stone', 1.5], amberwood: ['amberwood_planks', 'axe', 'wood', 2],
  duskwood: ['duskwood_planks', 'axe', 'wood', 2], canopy: ['canopy_planks', 'axe', 'wood', 2], tidestone_brick: ['tidestone_bricks', 'pick', 'stone', 1.5],
  lumen_brick: ['lumen_bricks', 'pick', 'stone', 2], ashen_brick: ['ashen_bricks', 'pick', 'stone', 2], quartz: ['quartz_block', 'pick', 'stone', 0.8],
};
// block-crafting ingredient per material (name in BY_NAME)
const MAT_SRC = {
  sandstone: 'sandstone', bricks: 'bricks', cobblestone: 'cobblestone', birch: 'birch_planks', pine: 'pine_planks', duskstone_brick: 'duskstone_bricks',
  polished_duskstone: 'polished_duskstone', mud_brick: 'mud_bricks', ember_brick: 'ember_bricks', pale_brick: 'pale_bricks', stone_brick: 'stone_bricks',
  amberwood: 'amberwood_planks', duskwood: 'duskwood_planks', canopy: 'canopy_planks', tidestone_brick: 'tidestone_bricks', lumen_brick: 'lumen_bricks',
  ashen_brick: 'ashen_bricks', quartz: 'quartz_block',
};
const mo = (m, o = {}) => Object.assign({ tex: MAT[m][0], tool: MAT[m][1], sound: MAT[m][2], hardness: MAT[m][3] }, o);
const SLAB = [[0, 0, 0, 16, 8, 16]];
const stairBoxes = dir => [[0, 0, 0, 16, 8, 16], [[8, 8, 0, 16, 16, 16], [0, 8, 0, 8, 16, 16], [0, 8, 8, 16, 16, 16], [0, 8, 0, 16, 16, 8]][dir]];
const WALL = { shape: 'boxes', boxes: [[4, 0, 4, 12, 16, 12], [5, 0, 0, 11, 13, 16], [0, 0, 5, 16, 13, 11]], collide: [[4, 0, 4, 12, 24, 12], [5, 0, 0, 11, 24, 16], [0, 0, 5, 16, 24, 11]] };
// trapdoor: base = closed (lies on the floor), base+1+f = open against side f (0 +x, 1 -x, 2 +z, 3 -z)
const TRAP_OPEN = [[13, 0, 0, 16, 16, 16], [0, 0, 0, 3, 16, 16], [0, 0, 13, 16, 16, 16], [0, 0, 0, 16, 16, 3]];
// fence gate: base + axis*2 + open. axis 0 spans x, axis 1 spans z
const gateBoxes = (axis, open) => {
  const posts = axis === 0 ? [[0, 0, 7, 2, 16, 9], [14, 0, 7, 16, 16, 9]] : [[7, 0, 0, 9, 16, 2], [7, 0, 14, 9, 16, 16]];
  if (open) return { boxes: posts, collide: posts.map(b => [b[0], 0, b[2], b[3], 24, b[5]]) };
  const bar = axis === 0 ? [[2, 6, 7, 14, 9, 9], [2, 12, 7, 14, 15, 9]] : [[7, 6, 2, 9, 9, 14], [7, 12, 2, 9, 15, 14]];
  return { boxes: posts.concat(bar), collide: [axis === 0 ? [0, 0, 6, 16, 24, 10] : [6, 0, 0, 10, 24, 16]] };
};
// decor anchors: invisible holders for signs, frames, paintings, banners and stands. 0-3 wall (normal +x,-x,+z,-z), 4 floor
const ANCHOR = [[0, 0, 0, 2, 16, 16], [14, 0, 0, 16, 16, 16], [0, 0, 0, 16, 16, 2], [0, 0, 14, 16, 16, 16], [3, 0, 3, 13, 16, 13]];
export const COPPER_STAGES = ['copper_block', 'tarnished_copper', 'weathered_copper', 'verdigris_copper'];

// each entry: key, n ids, blocks(base) -> [[id, name, opts], ...]. opts.recipe === false marks blocks that are
// obtained by playing (states, aging, ore), not crafted; everything else must have a recipe (tested).
export const PLAN = [
  { key: 'wool16', n: NEW_WOOL.length, blocks: b => NEW_WOOL.map((c, i) => [b + i, woolName(c), { hardness: 0.8, sound: 'wool', tex: woolName(c), color: c, wool: true }]) },
  { key: 'buttons', n: 2, blocks: b => [[b, 'wooden_button', { tex: 'oak_planks', shape: 'boxes', boxes: [[5, 0, 6, 11, 2, 10]], solid: false, hardness: 0.5, tool: 'axe', sound: 'wood', button: { ticks: 30 } }],
    [b + 1, 'stone_button', { tex: 'stone', shape: 'boxes', boxes: [[5, 0, 6, 11, 2, 10]], solid: false, hardness: 0.5, tool: 'pick', button: { ticks: 20 } }]] },
  { key: 'plates', n: 4, blocks: b => ['wooden', 'stone', 'light_weighted', 'heavy_weighted'].map((m, i) => [b + i, m + '_pressure_plate',
    { tex: ['oak_planks', 'stone', 'gold_block', 'iron_block'][i], shape: 'boxes', boxes: [[1, 0, 1, 15, 1, 15]], solid: false, hardness: 0.5, tool: i === 0 ? 'axe' : 'pick', sound: i === 0 ? 'wood' : 'stone', plate: { kind: ['all', 'mobs', 'light', 'heavy'][i] } }]) },
  { key: 'trapdoor', n: 5, blocks: b => [[b, 'oak_trapdoor', { tex: 'oak_trapdoor', shape: 'boxes', boxes: [[0, 0, 0, 16, 3, 16]], hardness: 3, tool: 'axe', sound: 'wood', trapdoor: { open: 0, base: b } }],
    ...TRAP_OPEN.map((box, f) => [b + 1 + f, 'oak_trapdoor_open_' + f, { tex: 'oak_trapdoor', shape: 'boxes', boxes: [box], hardness: 3, tool: 'axe', sound: 'wood', drop: b, hidden: true, recipe: false, trapdoor: { open: 1, f, base: b }, climb: true }])] },
  { key: 'gate', n: 4, blocks: b => [0, 1].flatMap(axis => [0, 1].map(open => [b + axis * 2 + open, `oak_fence_gate_${axis}${open}`,
    Object.assign({ tex: 'oak_planks', shape: 'boxes', hardness: 2, tool: 'axe', sound: 'wood', drop: b, gate: { axis, open, base: b }, display: 'Oak Fence Gate', icon: 'oak_planks', hidden: axis + open > 0, recipe: axis + open > 0 ? false : undefined }, gateBoxes(axis, open))])) },
  { key: 'walls', n: 2, blocks: b => ['cobblestone', 'stone_brick'].map((m, i) => [b + i, m + '_wall', mo(m, Object.assign({}, WALL, { wall: true }))]) },
  { key: 'anchors', n: 5, blocks: b => ANCHOR.map((box, i) => [b + i, 'decor_anchor_' + i, { tex: 'decor_clear', shape: 'boxes', boxes: [box], solid: false, opaque: false, filter: 0, hardness: 0, sound: 'wood', drop: 0, hidden: true, recipe: false, anchor: i }]) },
  { key: 'decor_blocks', n: 4, blocks: b => [
    [b, 'flower_pot', { tex: 'flower_pot', shape: 'boxes', boxes: [[5, 0, 5, 11, 6, 11]], hardness: 0, sound: 'stone', pot: true }],
    [b + 1, 'candle', { tex: 'candle', icon: 'candle_icon', icon2d: true, shape: 'boxes', boxes: [[7, 0, 7, 9, 6, 9]], solid: false, hardness: 0.1, sound: 'wool', light: 7 }],
    [b + 2, 'jukebox', { tex: { top: 'jukebox_top', side: 'jukebox_side' }, hardness: 2, tool: 'axe', sound: 'wood', jukebox: true }],
    [b + 3, 'hive', { tex: { top: 'hive_top', side: 'hive_side', front: 'hive_front' }, hardness: 0.6, tool: 'axe', sound: 'wood', hive: true }]] },
  { key: 'copper', n: 5, blocks: b => [[b, 'copper_ore', { hardness: 3, tool: 'pick', tier: 1, recipe: false }],
    ...COPPER_STAGES.map((n, i) => [b + 1 + i, n, { hardness: 3, tool: 'pick', tier: 1, sound: 'stone', copper: i, recipe: i ? false : undefined }])] },
  { key: 'stained_glass', n: 16, blocks: b => COLORS.map((c, i) => [b + i, c + '_stained_glass', { tex: c + '_stained_glass', opaque: false, translucent: true, filter: 1, hardness: 0.3, sound: 'glass', drop: 0, color: c }]) },
  { key: 'carpets', n: 16, blocks: b => COLORS.map((c, i) => [b + i, c + '_carpet', { tex: woolName(c), shape: 'boxes', boxes: [[0, 0, 0, 16, 1, 16]], hardness: 0.1, sound: 'wool', color: c, carpet: true, icon: woolName(c) }]) },
  { key: 'slabs10', n: 10, blocks: b => ['sandstone', 'bricks', 'cobblestone', 'birch', 'pine', 'duskstone_brick', 'polished_duskstone', 'mud_brick', 'ember_brick', 'pale_brick']
    .map((m, i) => [b + i, m + '_slab', mo(m, { shape: 'boxes', boxes: SLAB, slab: m })]) },
  // ---- needs more ids (not registered until RANGES grows) ----
  { key: 'concrete_powder', n: 16, blocks: b => COLORS.map((c, i) => [b + i, c + '_concrete_powder', { tex: c + '_concrete_powder', hardness: 0.5, tool: 'shovel', sound: 'sand', gravity: true, color: c, powder: true }]) },
  { key: 'concrete', n: 16, blocks: b => COLORS.map((c, i) => [b + i, c + '_concrete', { tex: c + '_concrete', hardness: 1.8, tool: 'pick', color: c, concrete: true, recipe: false }]) },
  { key: 'glazed_tiles', n: 16, blocks: b => COLORS.map((c, i) => [b + i, c + '_glazed_tile', { tex: c + '_glazed_tile', hardness: 1.4, tool: 'pick', color: c, glazed: true }]) },
  { key: 'stairs8', n: 32, blocks: b => ['sandstone', 'bricks', 'birch', 'pine', 'duskstone_brick', 'mud_brick', 'ember_brick', 'pale_brick'].flatMap((m, mi) =>
    [0, 1, 2, 3].map(dir => [b + mi * 4 + dir, `${m}_stairs_${dir}`, mo(m, { shape: 'boxes', boxes: stairBoxes(dir), drop: b + mi * 4, stairsWP7: { base: b + mi * 4, dir }, display: title(m) + ' Stairs', hidden: dir > 0, recipe: dir > 0 ? false : undefined })])) },
];
function title(n) { return n.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase()); }

// first-fit allocation of PLAN over RANGES (deterministic; append-only stable)
export function allocate(plan = PLAN, ranges = RANGES) {
  const free = ranges.map(([a, b]) => [a, b]), placed = [], cut = [];
  for (const e of plan) {
    const r = free.find(([a, b]) => b - a + 1 >= e.n);
    if (!r) { cut.push(e.key); continue; }
    placed.push({ key: e.key, base: r[0], n: e.n }); r[0] += e.n;
  }
  return { placed, cut };
}
// every [id, name, opts] that the current plan registers
export function plannedBlocks(plan = PLAN, ranges = RANGES) {
  const { placed } = allocate(plan, ranges), out = [];
  for (const p of placed) for (const row of plan.find(e => e.key === p.key).blocks(p.base)) out.push(row);
  return out;
}

// ---- block state helpers (ids are state, as with doors and stairs) ----
export const def = id => BLOCKS[id];
export function trapToggle(id, facing) {
  const t = BLOCKS[id]?.trapdoor; if (!t) return id;
  return t.open ? t.base : t.base + 1 + (facing & 3);
}
export function gateToggle(id) { const g = BLOCKS[id]?.gate; return g ? g.base + g.axis * 2 + (1 - g.open) : id; }
export function gatePlace(base, xMajor) { return base + (xMajor ? 1 : 0) * 2; }  // looking along x: gate spans z
export function stairPlace(base, fx, fz) { return base + (Math.abs(fx) > Math.abs(fz) ? (fx > 0 ? 0 : 1) : (fz > 0 ? 2 : 3)); }
export const facingIndex = (fx, fz) => Math.abs(fx) > Math.abs(fz) ? (fx > 0 ? 0 : 1) : (fz > 0 ? 2 : 3);
export const normalToAnchor = n => n[1] > 0 ? 4 : n[0] > 0 ? 0 : n[0] < 0 ? 1 : n[2] > 0 ? 2 : n[2] < 0 ? 3 : -1;

// copper aging: chance per random tick to go one stage greener; waxed blocks never age
export const OXIDIZE_CHANCE = 0.05;
export function oxidizeStep(id, waxed, r = Math.random()) {
  const d = BLOCKS[id]; if (!d || d.copper === undefined || waxed || d.copper >= 3) return id;
  return r < OXIDIZE_CHANCE ? B[COPPER_STAGES[d.copper + 1]] : id;
}
export function scrapeStep(id) { const d = BLOCKS[id]; return d && d.copper > 0 ? B[COPPER_STAGES[d.copper - 1]] : id; }
// powder touching water sets into concrete
export function powderSets(id, neighbours) {
  const d = BLOCKS[id]; if (!d?.powder) return id;
  return neighbours.some(n => n === B.water || BLOCKS[n]?.name?.startsWith('water')) ? (B[d.color + '_concrete'] ?? id) : id;
}

// ---- recipes ----
// r: the recipes.js module ({ shaped, shapeless, RECIPES, SMELT, FUEL }). Idempotent.
export const SRC = 'wp7';
export function addRecipes(r) {
  if (r.RECIPES.some(x => x.src === SRC)) return 0;
  const S = (p, k, o, n = 1) => { if (o !== undefined && Object.values(k).every(v => v !== undefined && (!Array.isArray(v) || v.length))) r.shaped(p, k, o, n, SRC); };
  const L = (ins, o, n = 1) => { if (o !== undefined && ins.every(v => v !== undefined && (!Array.isArray(v) || v.length))) r.shapeless(ins, o, n, SRC); };
  const before = r.RECIPES.length;
  // every wood family: log -> 4 planks, and every planks counts as planks in the shared recipes
  const woods = woodFamilies();
  for (const [log, planks] of woods) if (!r.RECIPES.some(x => x.shapeless?.length === 1 && x.shapeless[0] === log)) L([log], planks, 4);
  const planks = woods.map(w => w[1]);
  for (const rec of r.RECIPES) for (const v of Object.values(rec.key || {})) if (Array.isArray(v) && v.includes(B.oak_planks) && v.includes(B.birch_planks)) for (const p of planks) if (!v.includes(p)) v.push(p);
  for (const [log, p] of woods) { r.FUEL[log] ??= 1.5; r.FUEL[p] ??= 1.5; }
  const PL = planksList(), WOOL = COLORS.map(c => B[woolName(c)]).filter(x => x !== undefined);
  for (const rec of r.RECIPES) for (const v of Object.values(rec.key || {})) if (Array.isArray(v) && v.includes(43) && v.includes(51)) for (const w of WOOL) if (!v.includes(w)) v.push(w);
  // dyes
  for (const [ins, c, n] of DYE_SOURCES) L(ins.map(i => B[i]), B[dyeName(c)], n);
  for (const c of COLORS) {
    const dye = B[dyeName(c)];
    L([WOOL, dye], B[woolName(c)]);
    S(['GGG', 'GDG', 'GGG'], { G: B.glass, D: dye }, B[c + '_stained_glass'], 8);
    S(['WW'], { W: B[woolName(c)] }, B[c + '_carpet'], 3);
    S(['SGS', 'GDG', 'SGS'], { S: B.sand, G: B.gravel, D: dye }, B[c + '_concrete_powder'], 8);
    if (B[c + '_glazed_tile'] !== undefined) r.SMELT[B[c + '_concrete']] ??= B[c + '_glazed_tile'];
  }
  // shapes
  L([PL], B.wooden_button); L([B.stone], B.stone_button);
  S(['PP'], { P: PL }, B.wooden_pressure_plate); S(['SS'], { S: B.stone }, B.stone_pressure_plate);
  S(['GG'], { G: B.gold_ingot }, B.light_weighted_pressure_plate); S(['II'], { I: B.iron_ingot }, B.heavy_weighted_pressure_plate);
  S(['PPP', 'PPP'], { P: PL }, B.oak_trapdoor, 2);
  S(['PSP', 'PSP'], { P: PL, S: B.stick }, B.oak_fence_gate_00);
  S(['P  ', 'PPP', 'S S'], { P: PL, S: B.stick }, B.chair_0, 2);   // cozy furniture (content/furniture.js)
  S(['PPP', 'S S'], { P: PL, S: B.stick }, B.table);
  S(['PPP', 'S S'], { P: B.oak_slab, S: B.stick }, B.stool, 2);
  S(['CCC', 'CCC'], { C: B.cobblestone }, B.cobblestone_wall, 6); S(['CCC', 'CCC'], { C: B.stone_bricks }, B.stone_brick_wall, 6);
  for (const e of PLAN) for (const [, name, o] of e.blocks(0)) {
    if (o.slab && MAT_SRC[o.slab]) S(['MMM'], { M: B[MAT_SRC[o.slab]] }, B[name], 6);
    if (o.stairsWP7 && name.endsWith('_0') && MAT_SRC[name.replace(/_stairs_0$/, '')]) S(['M  ', 'MM ', 'MMM'], { M: B[MAT_SRC[name.replace(/_stairs_0$/, '')]] }, B[name], 4);
  }
  // decoration
  S(['PPP', 'PPP', ' S '], { P: PL, S: B.stick }, B.sign, 3);
  S(['WWW', 'WWW', ' S '], { W: B.white_wool, S: B.stick }, B.banner);
  S(['SSS', 'SLS', 'SSS'], { S: B.stick, L: B.leather }, B.item_frame);
  S(['SSS', 'SWS', 'SSS'], { S: B.stick, W: WOOL }, B.painting);
  S(['SSS', ' S ', 'SPS'], { S: B.stick, P: B.stone_slab }, B.armor_stand);
  S(['B B', ' B '], { B: B.bricks }, B.flower_pot);
  S(['S', 'H'], { S: B.string, H: B.honeycomb }, B.candle);
  S(['PPP', 'PDP', 'PPP'], { P: PL, D: B.skycrystal }, B.jukebox);
  S(['PPP', 'HHH', 'PPP'], { P: PL, H: B.honeycomb }, B.hive);
  S(['F', 'C', 'S'], { F: B.feather, C: B.copper_ingot, S: B.stick }, B.brush);
  [['hush_echo', 'disc_hush'], ['old_coin', 'disc_coin'], ['ember_sigil', 'disc_ember'], ['tide_scale', 'disc_tide']].forEach(([k, d]) => S(['CCC', 'CKC', 'CCC'], { C: B.coal, K: B[k] }, B[d]));
  // copper
  S(['CC', 'CC'], { C: B.copper_ingot }, B.copper_block); L([B.copper_block], B.copper_ingot, 4);
  if (B.copper_ore !== undefined) r.SMELT[B.copper_ore] ??= B.copper_ingot;
  return r.RECIPES.length - before;
}
// [log, planks] for every wood family that has planks (built-in + procedural flora)
export function woodFamilies() {
  const out = [];
  for (const [n, id] of Object.entries(B)) if (n.endsWith('_log') && BLOCKS[id]) { const p = B[n.replace(/_log$/, '_planks')]; if (p !== undefined) out.push([id, p]); }
  return out;
}
export function planksList() { return Object.entries(B).filter(([n, id]) => n.endsWith('_planks') && BLOCKS[id]).map(([, id]) => id); }
export const isWp7Item = id => id >= ITEM_BASE && id <= ITEM_MAX && !!ITEMS[id];
