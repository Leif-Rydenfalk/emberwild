// Best-effort table for pre-1.13 worlds (numeric block id + 4-bit data) -> modern name + properties,
// which then go through the normal mapper. Covers the vanilla 1.12 id space (0-255).
const COL = ['white', 'orange', 'magenta', 'light_blue', 'yellow', 'lime', 'pink', 'gray', 'light_gray', 'cyan', 'purple', 'blue', 'brown', 'green', 'red', 'black'];
const WOOD = ['oak', 'spruce', 'birch', 'jungle', 'acacia', 'dark_oak'];
const STAIR_FACE = ['east', 'west', 'south', 'north'];
const FACE4 = ['south', 'west', 'north', 'east'];   // doors, gates (data & 3)
const FACE_PISTON = ['down', 'up', 'north', 'south', 'west', 'east'];
const AXIS = ['y', 'x', 'z', 'y'];
const S = (name, props) => ({ name, props: props || {} });
const stairs = n => d => S(n, { facing: STAIR_FACE[d & 3], half: d & 4 ? 'top' : 'bottom' });
const slab = (names) => d => S(names[d & 7] || names[0], { type: d & 8 ? 'top' : 'bottom' });
const dslab = (names) => d => S(names[d & 7] || names[0], { type: 'double' });
const door = n => d => S(n, d & 8 ? { half: 'upper' } : { half: 'lower', facing: FACE4[d & 3], open: d & 4 ? 'true' : 'false' });
const trap = n => d => S(n, { facing: ['north', 'south', 'west', 'east'][d & 3], open: d & 4 ? 'true' : 'false', half: d & 8 ? 'top' : 'bottom' });
const gate = n => d => S(n, { facing: FACE4[d & 3], open: d & 4 ? 'true' : 'false' });
const crop = (n, max = 7) => d => S(n, { age: String(Math.min(max, d)) });
const color = suf => d => S(COL[d & 15] + suf);
const log = names => d => S(names[d & 3], { axis: AXIS[(d >> 2) & 3] });
const SLABS1 = ['smooth_stone_slab', 'sandstone_slab', 'oak_slab', 'cobblestone_slab', 'brick_slab', 'stone_brick_slab', 'nether_brick_slab', 'quartz_slab'];
const WSLABS = WOOD.map(w => w + '_slab');
const T = {
  0: 'air', 1: d => S(['stone', 'granite', 'polished_granite', 'diorite', 'polished_diorite', 'andesite', 'polished_andesite'][d] || 'stone'),
  2: 'grass_block', 3: d => S(['dirt', 'coarse_dirt', 'podzol'][d] || 'dirt'), 4: 'cobblestone', 5: d => S(WOOD[d] ? WOOD[d] + '_planks' : 'oak_planks'),
  6: d => S(WOOD[d & 7] ? WOOD[d & 7] + '_sapling' : 'oak_sapling'), 7: 'bedrock',
  8: d => S('water', { level: String(d) }), 9: d => S('water', { level: String(d) }), 10: d => S('lava', { level: String(d) }), 11: d => S('lava', { level: String(d) }),
  12: d => S(d ? 'red_sand' : 'sand'), 13: 'gravel', 14: 'gold_ore', 15: 'iron_ore', 16: 'coal_ore',
  17: log(['oak_log', 'spruce_log', 'birch_log', 'jungle_log']), 18: d => S(['oak_leaves', 'spruce_leaves', 'birch_leaves', 'jungle_leaves'][d & 3]),
  19: d => S(d ? 'wet_sponge' : 'sponge'), 20: 'glass', 21: 'lapis_ore', 22: 'lapis_block', 23: 'dispenser',
  24: d => S(['sandstone', 'chiseled_sandstone', 'cut_sandstone'][d] || 'sandstone'), 25: 'note_block', 26: 'red_bed', 27: 'powered_rail', 28: 'detector_rail',
  29: 'sticky_piston', 30: 'cobweb', 31: d => S(['dead_bush', 'grass', 'fern'][d] || 'grass'), 32: 'dead_bush', 33: d => S('piston', { facing: FACE_PISTON[d & 7] }), 34: 'piston_head',
  35: color('_wool'), 37: 'dandelion',
  38: d => S(['poppy', 'blue_orchid', 'allium', 'azure_bluet', 'red_tulip', 'orange_tulip', 'white_tulip', 'pink_tulip', 'oxeye_daisy'][d] || 'poppy'),
  39: 'brown_mushroom', 40: 'red_mushroom', 41: 'gold_block', 42: 'iron_block', 43: dslab(SLABS1), 44: slab(SLABS1), 45: 'bricks', 46: 'tnt', 47: 'bookshelf',
  48: 'mossy_cobblestone', 49: 'obsidian', 50: 'torch', 51: 'fire', 52: 'spawner', 53: stairs('oak_stairs'), 54: 'chest', 55: 'redstone_wire', 56: 'diamond_ore',
  57: 'diamond_block', 58: 'crafting_table', 59: crop('wheat'), 60: d => S('farmland', { moisture: String(d) }), 61: 'furnace', 62: d => S('furnace', { lit: 'true' }),
  63: d => S('oak_sign', { rotation: String(d) }), 64: door('oak_door'), 65: 'ladder', 66: 'rail', 67: stairs('cobblestone_stairs'),
  68: d => S('oak_wall_sign', { facing: ['north', 'north', 'north', 'south', 'west', 'east'][d] || 'north' }), 69: 'lever', 70: 'stone_pressure_plate', 71: door('iron_door'),
  72: 'oak_pressure_plate', 73: 'redstone_ore', 74: d => S('redstone_ore', { lit: 'true' }), 75: 'redstone_torch', 76: 'redstone_torch', 77: 'stone_button',
  78: d => S('snow', { layers: String((d & 7) + 1) }), 79: 'ice', 80: 'snow_block', 81: 'cactus', 82: 'clay', 83: 'sugar_cane', 84: 'jukebox', 85: 'oak_fence',
  86: 'carved_pumpkin', 87: 'netherrack', 88: 'soul_sand', 89: 'glowstone', 90: 'nether_portal', 91: 'jack_o_lantern', 92: d => S('cake', { bites: String(d) }),
  93: 'repeater', 94: 'repeater', 95: color('_stained_glass'), 96: trap('oak_trapdoor'),
  97: d => S(['stone', 'cobblestone', 'stone_bricks', 'mossy_stone_bricks', 'cracked_stone_bricks', 'chiseled_stone_bricks'][d] || 'stone'),
  98: d => S(['stone_bricks', 'mossy_stone_bricks', 'cracked_stone_bricks', 'chiseled_stone_bricks'][d] || 'stone_bricks'),
  99: 'brown_mushroom_block', 100: 'red_mushroom_block', 101: 'iron_bars', 102: 'glass_pane', 103: 'melon', 104: crop('pumpkin_stem'), 105: crop('melon_stem'),
  106: 'vine', 107: gate('oak_fence_gate'), 108: stairs('brick_stairs'), 109: stairs('stone_brick_stairs'), 110: 'mycelium', 111: 'lily_pad', 112: 'nether_bricks',
  113: 'nether_brick_fence', 114: stairs('nether_brick_stairs'), 115: crop('nether_wart', 3), 116: 'enchanting_table', 117: 'brewing_stand', 118: 'cauldron',
  119: 'end_portal', 120: d => S('end_portal_frame', { eye: d & 4 ? 'true' : 'false' }), 121: 'end_stone', 122: 'dragon_egg', 123: 'redstone_lamp',
  124: d => S('redstone_lamp', { lit: 'true' }), 125: dslab(WSLABS), 126: slab(WSLABS), 127: crop('cocoa', 2), 128: stairs('sandstone_stairs'), 129: 'emerald_ore',
  130: 'ender_chest', 131: 'tripwire_hook', 132: 'tripwire', 133: 'emerald_block', 134: stairs('spruce_stairs'), 135: stairs('birch_stairs'), 136: stairs('jungle_stairs'),
  137: 'command_block', 138: 'beacon', 139: d => S(d ? 'mossy_cobblestone_wall' : 'cobblestone_wall'), 140: 'flower_pot', 141: crop('carrots'), 142: crop('potatoes'),
  143: 'oak_button', 144: 'skeleton_skull', 145: 'anvil', 146: 'trapped_chest', 147: 'light_weighted_pressure_plate', 148: 'heavy_weighted_pressure_plate',
  149: 'comparator', 150: 'comparator', 151: 'daylight_detector', 152: 'redstone_block', 153: 'nether_quartz_ore', 154: 'hopper',
  155: d => S(d === 1 ? 'chiseled_quartz_block' : d >= 2 ? 'quartz_pillar' : 'quartz_block'), 156: stairs('quartz_stairs'), 157: 'activator_rail', 158: 'dropper',
  159: color('_terracotta'), 160: color('_stained_glass_pane'), 161: d => S(['acacia_leaves', 'dark_oak_leaves'][d & 1]), 162: log(['acacia_log', 'dark_oak_log', 'acacia_log', 'dark_oak_log']),
  163: stairs('acacia_stairs'), 164: stairs('dark_oak_stairs'), 165: 'slime_block', 166: 'barrier', 167: trap('iron_trapdoor'),
  168: d => S(['prismarine', 'prismarine_bricks', 'dark_prismarine'][d] || 'prismarine'), 169: 'sea_lantern', 170: 'hay_block', 171: color('_carpet'), 172: 'terracotta',
  173: 'coal_block', 174: 'packed_ice', 175: d => S(['sunflower', 'lilac', 'tall_grass', 'large_fern', 'rose_bush', 'peony'][d & 7] || 'sunflower', { half: d & 8 ? 'upper' : 'lower' }),
  176: d => S('white_banner', { rotation: String(d) }), 177: d => S('white_wall_banner', { facing: ['north', 'north', 'north', 'south', 'west', 'east'][d] || 'north' }),
  178: 'daylight_detector', 179: d => S(['red_sandstone', 'chiseled_red_sandstone', 'cut_red_sandstone'][d] || 'red_sandstone'), 180: stairs('red_sandstone_stairs'),
  181: d => S('red_sandstone_slab', { type: 'double' }), 182: d => S('red_sandstone_slab', { type: d & 8 ? 'top' : 'bottom' }),
  183: gate('spruce_fence_gate'), 184: gate('birch_fence_gate'), 185: gate('jungle_fence_gate'), 186: gate('dark_oak_fence_gate'), 187: gate('acacia_fence_gate'),
  188: 'spruce_fence', 189: 'birch_fence', 190: 'jungle_fence', 191: 'dark_oak_fence', 192: 'acacia_fence',
  193: door('spruce_door'), 194: door('birch_door'), 195: door('jungle_door'), 196: door('acacia_door'), 197: door('dark_oak_door'),
  198: 'end_rod', 199: 'chorus_plant', 200: 'chorus_flower', 201: 'purpur_block', 202: 'purpur_pillar', 203: stairs('purpur_stairs'),
  204: d => S('purpur_slab', { type: 'double' }), 205: d => S('purpur_slab', { type: d & 8 ? 'top' : 'bottom' }), 206: 'end_stone_bricks', 207: crop('beetroots', 3),
  208: 'dirt_path', 209: 'end_gateway', 210: 'repeating_command_block', 211: 'chain_command_block', 212: 'frosted_ice', 213: 'magma_block', 214: 'nether_wart_block',
  215: 'red_nether_bricks', 216: 'bone_block', 217: 'structure_void', 218: 'observer',
  219: d => S('white_shulker_box'), 220: d => S('orange_shulker_box'), 221: d => S('magenta_shulker_box'), 222: d => S('light_blue_shulker_box'), 223: d => S('yellow_shulker_box'),
  224: d => S('lime_shulker_box'), 225: d => S('pink_shulker_box'), 226: d => S('gray_shulker_box'), 227: d => S('light_gray_shulker_box'), 228: d => S('cyan_shulker_box'),
  229: d => S('purple_shulker_box'), 230: d => S('blue_shulker_box'), 231: d => S('brown_shulker_box'), 232: d => S('green_shulker_box'), 233: d => S('red_shulker_box'),
  234: d => S('black_shulker_box'), 235: 'white_glazed_terracotta', 236: 'orange_glazed_terracotta', 237: 'magenta_glazed_terracotta', 238: 'light_blue_glazed_terracotta',
  239: 'yellow_glazed_terracotta', 240: 'lime_glazed_terracotta', 241: 'pink_glazed_terracotta', 242: 'gray_glazed_terracotta', 243: 'light_gray_glazed_terracotta',
  244: 'cyan_glazed_terracotta', 245: 'purple_glazed_terracotta', 246: 'blue_glazed_terracotta', 247: 'brown_glazed_terracotta', 248: 'green_glazed_terracotta',
  249: 'red_glazed_terracotta', 250: 'black_glazed_terracotta', 251: color('_concrete'), 252: color('_concrete_powder'), 255: 'structure_block',
};
export function legacyState(id, data) {
  const t = T[id];
  if (t === undefined) return S('legacy_' + id);
  return typeof t === 'string' ? S(t) : t(data);
}
// 1.12 item ids in inventories are already strings ("minecraft:stone") with Damage as the variant
const ITEM_VARIANT = {
  wool: d => COL[d & 15] + '_wool', stained_glass: d => COL[d & 15] + '_stained_glass', stained_hardened_clay: d => COL[d & 15] + '_terracotta', carpet: d => COL[d & 15] + '_carpet',
  concrete: d => COL[d & 15] + '_concrete', concrete_powder: d => COL[d & 15] + '_concrete_powder', stained_glass_pane: d => COL[d & 15] + '_stained_glass_pane',
  planks: d => (WOOD[d] || 'oak') + '_planks', log: d => ['oak', 'spruce', 'birch', 'jungle'][d & 3] + '_log', log2: d => ['acacia', 'dark_oak'][d & 1] + '_log',
  sapling: d => (WOOD[d] || 'oak') + '_sapling', dye: d => ['black', 'red', 'green', 'brown', 'blue', 'purple', 'cyan', 'light_gray', 'gray', 'pink', 'lime', 'yellow', 'light_blue', 'magenta', 'orange', 'white'][d & 15] + '_dye',
  stone: d => ['stone', 'granite', 'polished_granite', 'diorite', 'polished_diorite', 'andesite', 'polished_andesite'][d] || 'stone', coal: d => d ? 'charcoal' : 'coal',
  red_flower: d => ['poppy', 'blue_orchid', 'allium', 'azure_bluet', 'red_tulip', 'orange_tulip', 'white_tulip', 'pink_tulip', 'oxeye_daisy'][d] || 'poppy', yellow_flower: () => 'dandelion',
  wooden_slab: d => (WOOD[d] || 'oak') + '_slab', stone_slab: d => SLABS1[d & 7], bed: d => COL[d & 15] + '_bed', banner: d => ['black', 'red', 'green', 'brown', 'blue', 'purple', 'cyan', 'light_gray', 'gray', 'pink', 'lime', 'yellow', 'light_blue', 'magenta', 'orange', 'white'][d & 15] + '_banner',
  fish: d => ['cod', 'salmon', 'tropical_fish', 'pufferfish'][d] || 'cod', cooked_fish: d => d ? 'cooked_salmon' : 'cooked_cod', golden_apple: d => d ? 'enchanted_golden_apple' : 'golden_apple',
  sandstone: d => ['sandstone', 'chiseled_sandstone', 'cut_sandstone'][d] || 'sandstone', stonebrick: d => ['stone_bricks', 'mossy_stone_bricks', 'cracked_stone_bricks', 'chiseled_stone_bricks'][d] || 'stone_bricks',
  leaves: d => ['oak', 'spruce', 'birch', 'jungle'][d & 3] + '_leaves', leaves2: d => ['acacia', 'dark_oak'][d & 1] + '_leaves', tallgrass: d => ['dead_bush', 'grass', 'fern'][d] || 'grass',
  double_plant: d => ['sunflower', 'lilac', 'tall_grass', 'large_fern', 'rose_bush', 'peony'][d] || 'sunflower', prismarine: d => ['prismarine', 'prismarine_bricks', 'dark_prismarine'][d] || 'prismarine',
  sand: d => d ? 'red_sand' : 'sand', dirt: d => ['dirt', 'coarse_dirt', 'podzol'][d] || 'dirt', quartz_block: d => ['quartz_block', 'chiseled_quartz_block', 'quartz_pillar'][d] || 'quartz_block',
  skull: () => 'skeleton_skull', spawn_egg: () => 'spawn_egg', hardened_clay: () => 'terracotta', grass: () => 'grass_block', reeds: () => 'sugar_cane', web: () => 'cobweb',
  wooden_door: () => 'oak_door', fence: () => 'oak_fence', fence_gate: () => 'oak_fence_gate', trapdoor: () => 'oak_trapdoor', boat: () => 'oak_boat', sign: () => 'oak_sign',
  netherbrick: () => 'nether_brick', melon_block: () => 'melon', wooden_button: () => 'oak_button', wooden_pressure_plate: () => 'oak_pressure_plate',
  fireworks: () => 'firework_rocket', record_mall: () => 'music_disc_mall', record_13: () => 'music_disc_13', record_cat: () => 'music_disc_cat', golden_rail: () => 'powered_rail', melon: () => 'melon_slice', speckled_melon: () => 'glistering_melon_slice', lit_pumpkin: () => 'jack_o_lantern', pumpkin: () => 'carved_pumpkin',
};
export function legacyItem(name, damage) {
  const n = name.startsWith('minecraft:') ? name.slice(10) : name, f = ITEM_VARIANT[n];
  return f ? f(damage | 0) : n;
}
