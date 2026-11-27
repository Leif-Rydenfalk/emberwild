// The classic game's recipe list (Java edition, current release), in the classic game's own names, as data.
// Leif: "Start building a Minecraft-balanced game with exactly the same systems as Minecraft, then we build the
// advanced systems." src/classic/parity.js maps every name to ours (through the world importer's item map) and
// both checks and fills our tables from this list. Pure data and generators; no imports.
//
// Entry kinds:
//   { t: 'shaped', p: [rows], k: { ch: name | '#tag' }, o: name, n }
//   { t: 'shapeless', i: [name | '#tag'], o, n }
//   { t: 'cook', i: name | '#tag', o, xp, s: 'f' furnace, 'b' blast furnace, 'k' smoker, 'c' campfire (letters) }
//   { t: 'cut', i, o, n }                                         stonecutter
//   { t: 'smith', tpl, base, add, o }                              smithing upgrade (o: null = trim, keeps the item)
// '#tag' names are the classic item tags; parity.js maps them to our material tags (src/materials.js).
export const REF = [];
const S = (p, k, o, n = 1) => REF.push({ t: 'shaped', p, k, o, n });
const L = (i, o, n = 1) => REF.push({ t: 'shapeless', i, o, n });
const F = (i, o, xp, s = 'f') => REF.push({ t: 'cook', i, o, xp, s });
const C = (i, o, n = 1) => REF.push({ t: 'cut', i, o, n });
const M = (tpl, base, add, o) => REF.push({ t: 'smith', tpl, base, add, o });
const rep = (x, n) => Array(n).fill(x);

// ---------------------------------------------------------------- woods
const WOODS = ['oak', 'spruce', 'birch', 'jungle', 'acacia', 'dark_oak', 'mangrove', 'cherry', 'pale_oak', 'crimson', 'warped'];
for (const w of WOODS) {
  const P = w + '_planks', nether = w === 'crimson' || w === 'warped';
  const log = nether ? w + '_stem' : w + '_log', wood = nether ? w + '_hyphae' : w + '_wood';
  L(['#' + w + (nether ? '_stems' : '_logs')], P, 4);
  S(['##', '##'], { '#': log }, wood, 3);
  S(['##', '##'], { '#': 'stripped_' + log }, 'stripped_' + wood, 3);
  S(['###'], { '#': P }, w + '_slab', 6);
  S(['#  ', '## ', '###'], { '#': P }, w + '_stairs', 4);
  S(['W#W', 'W#W'], { W: P, '#': 'stick' }, w + '_fence', 3);
  S(['#W#', '#W#'], { '#': 'stick', W: P }, w + '_fence_gate');
  S(['##', '##', '##'], { '#': P }, w + '_door', 3);
  S(['###', '###'], { '#': P }, w + '_trapdoor', 2);
  S(['##'], { '#': P }, w + '_pressure_plate');
  L([P], w + '_button');
  S(['###', '###', ' X '], { '#': P, X: 'stick' }, w + '_sign', 3);
  S(['X X', '###', '###'], { X: 'chain', '#': 'stripped_' + log }, w + '_hanging_sign', 6);
  if (!nether) { S(['# #', '###'], { '#': P }, w + '_boat'); L(['chest', w + '_boat'], w + '_chest_boat'); }
}
// bamboo
L(['#bamboo_blocks'], 'bamboo_planks', 2);
S(['###', '###', '###'], { '#': 'bamboo' }, 'bamboo_block');
S(['#', '#'], { '#': 'bamboo' }, 'stick');
S(['#', '#'], { '#': 'bamboo_slab' }, 'bamboo_mosaic');
for (const [base, full] of [['bamboo', 'bamboo_planks'], ['bamboo_mosaic', 'bamboo_mosaic']]) { S(['###'], { '#': full }, base + '_slab', 6); S(['#  ', '## ', '###'], { '#': full }, base + '_stairs', 4); }
{ const P = 'bamboo_planks';
  S(['W#W', 'W#W'], { W: P, '#': 'stick' }, 'bamboo_fence', 3); S(['#W#', '#W#'], { '#': 'stick', W: P }, 'bamboo_fence_gate');
  S(['##', '##', '##'], { '#': P }, 'bamboo_door', 3); S(['###', '###'], { '#': P }, 'bamboo_trapdoor', 2);
  S(['##'], { '#': P }, 'bamboo_pressure_plate'); L([P], 'bamboo_button'); S(['###', '###', ' X '], { '#': P, X: 'stick' }, 'bamboo_sign', 3);
  S(['X X', '###', '###'], { X: 'chain', '#': 'stripped_bamboo_block' }, 'bamboo_hanging_sign', 6);
  S(['# #', '###'], { '#': P }, 'bamboo_raft'); L(['chest', 'bamboo_raft'], 'bamboo_chest_raft'); }

// ---------------------------------------------------------------- wood things
S(['#', '#'], { '#': '#planks' }, 'stick', 4);
S(['##', '##'], { '#': '#planks' }, 'crafting_table');
S(['###', '# #', '###'], { '#': '#planks' }, 'chest');
S(['PSP', 'P P', 'PSP'], { P: '#planks', S: '#wooden_slabs' }, 'barrel');
S(['# #', ' # '], { '#': '#planks' }, 'bowl', 4);
S(['# #', '###', '# #'], { '#': 'stick' }, 'ladder', 3);
S(['###', 'XXX', '###'], { '#': '#planks', X: 'book' }, 'bookshelf');
S(['###', 'XXX', '###'], { '#': '#planks', X: '#wooden_slabs' }, 'chiseled_bookshelf');
S(['SSS', ' B ', ' S '], { S: '#wooden_slabs', B: 'bookshelf' }, 'lectern');
S(['# #', '# #', '###'], { '#': '#wooden_slabs' }, 'composter');
S(['@@', '##', '##'], { '@': 'paper', '#': '#planks' }, 'cartography_table');
S(['@@', '##', '##'], { '@': 'flint', '#': '#planks' }, 'fletching_table');
S(['@@', '##', '##'], { '@': 'iron_ingot', '#': '#planks' }, 'smithing_table');
S(['@@', '##'], { '@': 'string', '#': '#planks' }, 'loom');
S(['###', '#X#', '###'], { '#': '#planks', X: 'diamond' }, 'jukebox');
S(['###', '#X#', '###'], { '#': '#planks', X: 'redstone' }, 'note_block');
S(['PPP', 'HHH', 'PPP'], { P: '#planks', H: 'honeycomb' }, 'beehive');
S(['I-I', '# #'], { I: 'stick', '-': 'stone_slab', '#': '#planks' }, 'grindstone');
S([' S ', 'SCS', 'LLL'], { S: 'stick', C: '#coals', L: '#logs' }, 'campfire');
S([' S ', 'S#S', 'LLL'], { S: 'stick', '#': '#soul_fire_base_blocks', L: '#logs' }, 'soul_campfire');
S(['X', '#'], { X: '#coals', '#': 'stick' }, 'torch', 4);
S(['X', '#', 'S'], { X: '#coals', '#': 'stick', S: '#soul_fire_base_blocks' }, 'soul_torch', 4);
S(['X', '#'], { X: 'redstone', '#': 'stick' }, 'redstone_torch');
S(['XXX', 'X#X', 'XXX'], { X: 'iron_nugget', '#': 'torch' }, 'lantern');
S(['XXX', 'X#X', 'XXX'], { X: 'iron_nugget', '#': 'soul_torch' }, 'soul_lantern');
S(['I', 'S', '#'], { I: 'iron_ingot', S: 'stick', '#': '#planks' }, 'tripwire_hook', 2);
S(['###', '#X#', '###'], { '#': 'stick', X: 'leather' }, 'item_frame');
L(['item_frame', 'glow_ink_sac'], 'glow_item_frame');
S(['###', '#X#', '###'], { '#': 'stick', X: '#wool' }, 'painting');
S(['///', ' / ', '/_/'], { '/': 'stick', _: 'smooth_stone_slab' }, 'armor_stand');
S(['I~I', 'I I', 'I I'], { I: 'bamboo', '~': 'string' }, 'scaffolding', 6);
L(['chest', 'tripwire_hook'], 'trapped_chest');

// ---------------------------------------------------------------- tools, weapons, armour
const TOOLS = { pickaxe: ['XXX', ' # ', ' # '], axe: ['XX', 'X#', ' #'], shovel: ['X', '#', '#'], hoe: ['XX', ' #', ' #'], sword: ['X', 'X', '#'] };
const TOOL_MAT = { wooden: '#wooden_tool_materials', stone: '#stone_tool_materials', copper: 'copper_ingot', iron: 'iron_ingot', golden: 'gold_ingot', diamond: 'diamond' };
for (const [t, m] of Object.entries(TOOL_MAT)) for (const [k, p] of Object.entries(TOOLS)) S(p, { X: m, '#': 'stick' }, `${t}_${k}`);
const ARMOR = { helmet: ['XXX', 'X X'], chestplate: ['X X', 'XXX', 'XXX'], leggings: ['XXX', 'X X', 'X X'], boots: ['X X', 'X X'] };
for (const [t, m] of Object.entries({ leather: 'leather', copper: 'copper_ingot', iron: 'iron_ingot', golden: 'gold_ingot', diamond: 'diamond' })) for (const [k, p] of Object.entries(ARMOR)) S(p, { X: m }, `${t}_${k}`);
S(['XXX', 'X X'], { X: 'turtle_scute' }, 'turtle_helmet');
S(['X  ', 'XXX', 'X X'], { X: 'armadillo_scute' }, 'wolf_armor');
S([' #X', '# X', ' #X'], { '#': 'stick', X: 'string' }, 'bow');
S(['#$#', 'X&X', ' # '], { '#': 'stick', $: 'iron_ingot', X: 'string', '&': 'tripwire_hook' }, 'crossbow');
S(['X', '#', 'Y'], { X: 'flint', '#': 'stick', Y: 'feather' }, 'arrow', 4);
S([' # ', '#X#', ' # '], { '#': 'glowstone_dust', X: 'arrow' }, 'spectral_arrow', 2);
S(['WoW', 'WWW', ' W '], { W: '#planks', o: 'iron_ingot' }, 'shield');
S(['  #', ' #X', '# X'], { '#': 'stick', X: 'string' }, 'fishing_rod');
S(['# ', ' X'], { '#': 'fishing_rod', X: 'carrot' }, 'carrot_on_a_stick');
S(['# ', ' X'], { '#': 'fishing_rod', X: 'warped_fungus' }, 'warped_fungus_on_a_stick');
S([' #', '# '], { '#': 'iron_ingot' }, 'shears');
L(['iron_ingot', 'flint'], 'flint_and_steel');
S([' # ', '#X#', ' # '], { '#': 'iron_ingot', X: 'redstone' }, 'compass');
S(['###', '#X#', '###'], { '#': 'echo_shard', X: 'compass' }, 'recovery_compass');
S([' # ', '#X#', ' # '], { '#': 'gold_ingot', X: 'redstone' }, 'clock');
S([' # ', ' X ', ' X '], { '#': 'amethyst_shard', X: 'copper_ingot' }, 'spyglass');
S(['~~ ', '~O ', '  ~'], { '~': 'string', O: 'slime_ball' }, 'lead', 2);
S(['# #', ' # '], { '#': 'iron_ingot' }, 'bucket');
S(['X', '#', 'I'], { X: 'feather', '#': 'copper_ingot', I: 'stick' }, 'brush');
S(['#', 'I'], { '#': 'heavy_core', I: 'breeze_rod' }, 'mace');
S(['-', '#'], { '-': 'string', '#': 'leather' }, 'bundle');
S(['###', '#X#', '###'], { '#': 'paper', X: 'compass' }, 'map');
L(['paper', 'paper', 'paper', 'leather'], 'book');
L(['book', 'ink_sac', 'feather'], 'writable_book');
S(['###'], { '#': 'sugar_cane' }, 'paper', 3);
L(['sugar_cane'], 'sugar'); L(['honey_bottle'], 'sugar', 3);
L(['paper', 'gunpowder'], 'firework_rocket', 3);
L(['gunpowder', 'blaze_powder', '#coals'], 'fire_charge', 3);

// ---------------------------------------------------------------- workstations and redstone
S(['###', '# #', '###'], { '#': '#stone_crafting_materials' }, 'furnace');
S([' # ', '#X#', ' # '], { '#': '#logs', X: 'furnace' }, 'smoker');
S(['III', 'IXI', '###'], { I: 'iron_ingot', X: 'furnace', '#': 'smooth_stone' }, 'blast_furnace');
S([' I ', '###'], { I: 'iron_ingot', '#': 'stone' }, 'stonecutter');
S([' B ', 'D#D', '###'], { B: 'book', D: 'diamond', '#': 'obsidian' }, 'enchanting_table');
S(['III', ' i ', 'iii'], { I: 'iron_block', i: 'iron_ingot' }, 'anvil');
S([' B ', '###'], { B: 'blaze_rod', '#': '#stone_crafting_materials' }, 'brewing_stand');
S(['# #', '# #', '###'], { '#': 'iron_ingot' }, 'cauldron');
S(['I I', 'ICI', ' I '], { I: 'iron_ingot', C: 'chest' }, 'hopper');
S(['###', '# #', '#R#'], { '#': 'cobblestone', R: 'redstone' }, 'dropper');
S(['###', '#X#', '#R#'], { '#': 'cobblestone', X: 'bow', R: 'redstone' }, 'dispenser');
S(['###', 'RRQ', '###'], { '#': 'cobblestone', R: 'redstone', Q: 'quartz' }, 'observer');
S(['TTT', '#X#', '#R#'], { T: '#planks', '#': 'cobblestone', X: 'iron_ingot', R: 'redstone' }, 'piston');
L(['slime_ball', 'piston'], 'sticky_piston');
S(['#X#', 'III'], { '#': 'redstone_torch', X: 'redstone', I: 'stone' }, 'repeater');
S([' # ', '#X#', 'III'], { '#': 'redstone_torch', X: 'quartz', I: 'stone' }, 'comparator');
S(['X', '#'], { X: 'stick', '#': 'cobblestone' }, 'lever');
S(['GGG', 'QQQ', 'WWW'], { G: 'glass', Q: 'quartz', W: '#wooden_slabs' }, 'daylight_detector');
S([' R ', 'RHR', ' R '], { R: 'redstone', H: 'hay_block' }, 'target');
S([' R ', 'RGR', ' R '], { R: 'redstone', G: 'glowstone' }, 'redstone_lamp');
S(['X#X', '#X#', 'X#X'], { X: 'gunpowder', '#': '#sand' }, 'tnt');
S(['X X', 'X#X', 'X X'], { X: 'iron_ingot', '#': 'stick' }, 'rail', 16);
S(['X X', 'X#X', 'XRX'], { X: 'gold_ingot', '#': 'stick', R: 'redstone' }, 'powered_rail', 6);
S(['X X', 'X#X', 'XRX'], { X: 'iron_ingot', '#': 'stone_pressure_plate', R: 'redstone' }, 'detector_rail', 6);
S(['XSX', 'X#X', 'XSX'], { X: 'iron_ingot', '#': 'redstone_torch', S: 'stick' }, 'activator_rail', 6);
S(['# #', '###'], { '#': 'iron_ingot' }, 'minecart');
for (const x of ['chest', 'furnace', 'hopper', 'tnt']) L([x, 'minecart'], x + '_minecart');
S(['#', '#', '#'], { '#': 'copper_ingot' }, 'lightning_rod');
S(['III', 'IXI', 'RDR'], { I: 'iron_ingot', X: 'crafting_table', R: 'redstone', D: 'dropper' }, 'crafter');
S(['GGG', 'GSG', 'OOO'], { G: 'glass', S: 'nether_star', O: 'obsidian' }, 'beacon');
S(['XXX', 'X#X', 'XXX'], { X: 'nautilus_shell', '#': 'heart_of_the_sea' }, 'conduit');
S(['GGG', 'GEG', 'GTG'], { G: 'glass', E: 'ender_eye', T: 'ghast_tear' }, 'end_crystal');
L(['ender_pearl', 'blaze_powder'], 'ender_eye');
S(['/', '#'], { '/': 'blaze_rod', '#': 'popped_chorus_fruit' }, 'end_rod', 4);
S(['OOO', 'GGG', 'OOO'], { O: 'crying_obsidian', G: 'glowstone' }, 'respawn_anchor');
S(['SSS', 'S#S', 'SSS'], { S: 'chiseled_stone_bricks', '#': 'netherite_ingot' }, 'lodestone');
S(['###', '#E#', '###'], { '#': 'obsidian', E: 'ender_eye' }, 'ender_chest');
S(['-', '#', '-'], { '-': 'shulker_shell', '#': 'chest' }, 'shulker_box');
S(['N', 'I', 'N'], { N: 'iron_nugget', I: 'iron_ingot' }, 'chain');
S(['###', '###'], { '#': 'iron_ingot' }, 'iron_bars', 16);
S(['##', '##', '##'], { '#': 'iron_ingot' }, 'iron_door', 3);
S(['##', '##'], { '#': 'iron_ingot' }, 'iron_trapdoor');
S(['##'], { '#': 'iron_ingot' }, 'heavy_weighted_pressure_plate');
S(['##'], { '#': 'gold_ingot' }, 'light_weighted_pressure_plate');
S(['##'], { '#': 'stone' }, 'stone_pressure_plate');
S(['##'], { '#': 'polished_blackstone' }, 'polished_blackstone_pressure_plate');
L(['stone'], 'stone_button'); L(['polished_blackstone'], 'polished_blackstone_button');
S(['# #', ' # '], { '#': 'glass' }, 'glass_bottle', 3);
S(['###', '###'], { '#': 'glass' }, 'glass_pane', 16);
S([' S ', 'SGS', ' S '], { S: 'amethyst_shard', G: 'glass' }, 'tinted_glass', 2);
S(['S', 'H'], { S: 'string', H: 'honeycomb' }, 'candle');
S(['# #', ' # '], { '#': 'brick' }, 'flower_pot');
S([' # ', '# #', ' # '], { '#': 'brick' }, 'decorated_pot');

// ---------------------------------------------------------------- storage blocks and their way back
for (const [i, b] of [['coal', 'coal_block'], ['iron_ingot', 'iron_block'], ['gold_ingot', 'gold_block'], ['diamond', 'diamond_block'], ['emerald', 'emerald_block'],
  ['lapis_lazuli', 'lapis_block'], ['redstone', 'redstone_block'], ['netherite_ingot', 'netherite_block'], ['raw_iron', 'raw_iron_block'], ['raw_gold', 'raw_gold_block'],
  ['raw_copper', 'raw_copper_block'], ['copper_ingot', 'copper_block'], ['slime_ball', 'slime_block'], ['wheat', 'hay_block'], ['dried_kelp', 'dried_kelp_block'],
  ['bone_meal', 'bone_block'], ['iron_nugget', 'iron_ingot'], ['gold_nugget', 'gold_ingot'], ['copper_nugget', 'copper_ingot'], ['resin_clump', 'resin_block']]) {
  S(['###', '###', '###'], { '#': i }, b); L([b], i, 9);
}
L(['waxed_copper_block'], 'copper_ingot', 9);
L(['bone'], 'bone_meal', 3);
S(['##', '##'], { '#': 'honey_bottle' }, 'honey_block'); L(['honey_block', ...rep('glass_bottle', 4)], 'honey_bottle', 4);
S(['##', '##'], { '#': 'honeycomb' }, 'honeycomb_block');
S(['##', '##'], { '#': 'snowball' }, 'snow_block'); S(['###'], { '#': 'snow_block' }, 'snow', 6);
S(['###', '###', '###'], { '#': 'ice' }, 'packed_ice'); S(['###', '###', '###'], { '#': 'packed_ice' }, 'blue_ice');
S(['##', '##'], { '#': 'clay_ball' }, 'clay'); S(['##', '##'], { '#': 'brick' }, 'bricks');
S(['##', '##'], { '#': 'glowstone_dust' }, 'glowstone'); S(['##', '##'], { '#': 'magma_cream' }, 'magma_block');
S(['###', '###', '###'], { '#': 'nether_wart' }, 'nether_wart_block');
S(['##', '##'], { '#': 'quartz' }, 'quartz_block'); S(['##', '##'], { '#': 'amethyst_shard' }, 'amethyst_block');
S(['##', '##'], { '#': 'pointed_dripstone' }, 'dripstone_block');
S(['###', '###', '###'], { '#': 'melon_slice' }, 'melon'); L(['melon_slice'], 'melon_seeds'); L(['pumpkin'], 'pumpkin_seeds', 4);
S(['##', '##'], { '#': 'rabbit_hide' }, 'leather'); S(['##', '##'], { '#': 'string' }, 'white_wool');
L(['mud', 'wheat'], 'packed_mud'); S(['##', '##'], { '#': 'packed_mud' }, 'mud_bricks', 4);
S(['##', '##'], { '#': 'resin_brick' }, 'resin_bricks'); S(['#', '#'], { '#': 'resin_brick_slab' }, 'chiseled_resin_bricks');

// ---------------------------------------------------------------- food and brewing ingredients
S(['###'], { '#': 'wheat' }, 'bread');
S(['#X#'], { '#': 'wheat', X: 'cocoa_beans' }, 'cookie', 8);
S(['AAA', 'BEB', 'CCC'], { A: 'milk_bucket', B: 'sugar', E: '#eggs', C: 'wheat' }, 'cake');
L(['pumpkin', 'sugar', '#eggs'], 'pumpkin_pie');
S(['###', '#X#', '###'], { '#': 'gold_ingot', X: 'apple' }, 'golden_apple');
S(['###', '#X#', '###'], { '#': 'gold_nugget', X: 'carrot' }, 'golden_carrot');
S(['###', '#X#', '###'], { '#': 'gold_nugget', X: 'melon_slice' }, 'glistering_melon_slice');
L(['brown_mushroom', 'red_mushroom', 'bowl'], 'mushroom_stew');
for (const m of ['brown_mushroom', 'red_mushroom']) L(['baked_potato', 'cooked_rabbit', 'bowl', 'carrot', m], 'rabbit_stew');
L(['bowl', ...rep('beetroot', 6)], 'beetroot_soup');
L(['spider_eye', 'brown_mushroom', 'sugar'], 'fermented_spider_eye');
L(['blaze_powder', 'slime_ball'], 'magma_cream');
L(['blaze_rod'], 'blaze_powder', 2);
L(['netherite_scrap', 'netherite_scrap', 'netherite_scrap', 'netherite_scrap', 'gold_ingot', 'gold_ingot', 'gold_ingot', 'gold_ingot'], 'netherite_ingot');

// ---------------------------------------------------------------- dyes and colours
const COLORS = ['white', 'light_gray', 'gray', 'black', 'brown', 'red', 'orange', 'yellow', 'lime', 'green', 'cyan', 'light_blue', 'blue', 'purple', 'magenta', 'pink'];
for (const [i, c, n] of [['dandelion', 'yellow', 1], ['poppy', 'red', 1], ['blue_orchid', 'light_blue', 1], ['allium', 'magenta', 1], ['azure_bluet', 'light_gray', 1],
  ['red_tulip', 'red', 1], ['orange_tulip', 'orange', 1], ['white_tulip', 'light_gray', 1], ['pink_tulip', 'pink', 1], ['oxeye_daisy', 'light_gray', 1],
  ['cornflower', 'blue', 1], ['lily_of_the_valley', 'white', 1], ['wither_rose', 'black', 1], ['torchflower', 'orange', 1], ['sunflower', 'yellow', 2],
  ['lilac', 'magenta', 2], ['rose_bush', 'red', 2], ['peony', 'pink', 2], ['pitcher_plant', 'cyan', 2], ['beetroot', 'red', 1], ['cocoa_beans', 'brown', 1],
  ['ink_sac', 'black', 1], ['bone_meal', 'white', 1], ['lapis_lazuli', 'blue', 1], ['pink_petals', 'pink', 1], ['open_eyeblossom', 'orange', 1],
  ['closed_eyeblossom', 'gray', 1], ['wildflowers', 'yellow', 1], ['cactus_flower', 'pink', 1]]) L([i], c + '_dye', n);
for (const [ins, c, n] of [[['red_dye', 'yellow_dye'], 'orange', 2], [['green_dye', 'white_dye'], 'lime', 2], [['red_dye', 'white_dye'], 'pink', 2], [['black_dye', 'white_dye'], 'gray', 2],
  [['gray_dye', 'white_dye'], 'light_gray', 2], [['black_dye', 'white_dye', 'white_dye'], 'light_gray', 3], [['blue_dye', 'green_dye'], 'cyan', 2], [['blue_dye', 'red_dye'], 'purple', 2],
  [['purple_dye', 'pink_dye'], 'magenta', 2], [['blue_dye', 'red_dye', 'pink_dye'], 'magenta', 3], [['blue_dye', 'red_dye', 'red_dye', 'white_dye'], 'magenta', 4], [['blue_dye', 'white_dye'], 'light_blue', 2]]) L(ins, c + '_dye', n);
F('cactus', 'green_dye', 1); F('sea_pickle', 'lime_dye', 0.1);
for (const c of COLORS) {
  const d = c + '_dye';
  L([d, '#wool'], c + '_wool');
  S(['##'], { '#': c + '_wool' }, c + '_carpet', 3);
  L([d, '#wool_carpets'], c + '_carpet');
  S(['###', 'XXX'], { '#': c + '_wool', X: '#planks' }, c + '_bed');
  L([d, '#beds'], c + '_bed');
  S(['###', '###', ' | '], { '#': c + '_wool', '|': 'stick' }, c + '_banner');
  S(['###', '#X#', '###'], { '#': 'glass', X: d }, c + '_stained_glass', 8);
  S(['###', '###'], { '#': c + '_stained_glass' }, c + '_stained_glass_pane', 16);
  S(['###', '#X#', '###'], { '#': 'glass_pane', X: d }, c + '_stained_glass_pane', 8);
  S(['###', '#X#', '###'], { '#': 'terracotta', X: d }, c + '_terracotta', 8);
  L([d, 'sand', 'sand', 'sand', 'sand', 'gravel', 'gravel', 'gravel', 'gravel'], c + '_concrete_powder', 8);
  L(['candle', d], c + '_candle');
  L(['#shulker_boxes', d], c + '_shulker_box');
  L(['#bundles', d], c + '_bundle');
  F(c + '_terracotta', c + '_glazed_terracotta', 0.1);
}

// ---------------------------------------------------------------- stone
// [shape prefix, full block, shapes: s slab, S stairs, w wall]
export const STONE_SHAPES = [
  ['stone', 'stone', 'sS'], ['cobblestone', 'cobblestone', 'sSw'], ['mossy_cobblestone', 'mossy_cobblestone', 'sSw'], ['smooth_stone', 'smooth_stone', 's'],
  ['stone_brick', 'stone_bricks', 'sSw'], ['mossy_stone_brick', 'mossy_stone_bricks', 'sSw'], ['granite', 'granite', 'sSw'], ['polished_granite', 'polished_granite', 'sS'],
  ['diorite', 'diorite', 'sSw'], ['polished_diorite', 'polished_diorite', 'sS'], ['andesite', 'andesite', 'sSw'], ['polished_andesite', 'polished_andesite', 'sS'],
  ['cobbled_deepslate', 'cobbled_deepslate', 'sSw'], ['polished_deepslate', 'polished_deepslate', 'sSw'], ['deepslate_brick', 'deepslate_bricks', 'sSw'], ['deepslate_tile', 'deepslate_tiles', 'sSw'],
  ['tuff', 'tuff', 'sSw'], ['polished_tuff', 'polished_tuff', 'sSw'], ['tuff_brick', 'tuff_bricks', 'sSw'], ['brick', 'bricks', 'sSw'], ['mud_brick', 'mud_bricks', 'sSw'],
  ['sandstone', 'sandstone', 'sSw'], ['smooth_sandstone', 'smooth_sandstone', 'sS'], ['cut_sandstone', 'cut_sandstone', 's'],
  ['red_sandstone', 'red_sandstone', 'sSw'], ['smooth_red_sandstone', 'smooth_red_sandstone', 'sS'], ['cut_red_sandstone', 'cut_red_sandstone', 's'],
  ['prismarine', 'prismarine', 'sSw'], ['prismarine_brick', 'prismarine_bricks', 'sS'], ['dark_prismarine', 'dark_prismarine', 'sS'],
  ['nether_brick', 'nether_bricks', 'sSw'], ['red_nether_brick', 'red_nether_bricks', 'sSw'], ['blackstone', 'blackstone', 'sSw'], ['polished_blackstone', 'polished_blackstone', 'sSw'],
  ['polished_blackstone_brick', 'polished_blackstone_bricks', 'sSw'], ['end_stone_brick', 'end_stone_bricks', 'sSw'], ['purpur', 'purpur_block', 'sS'],
  ['quartz', 'quartz_block', 'sS'], ['smooth_quartz', 'smooth_quartz', 'sS'], ['resin_brick', 'resin_bricks', 'sSw'],
  ['cut_copper', 'cut_copper', 'sS'], ['exposed_cut_copper', 'exposed_cut_copper', 'sS'], ['weathered_cut_copper', 'weathered_cut_copper', 'sS'], ['oxidized_cut_copper', 'oxidized_cut_copper', 'sS'],
  ['waxed_cut_copper', 'waxed_cut_copper', 'sS'], ['waxed_exposed_cut_copper', 'waxed_exposed_cut_copper', 'sS'], ['waxed_weathered_cut_copper', 'waxed_weathered_cut_copper', 'sS'], ['waxed_oxidized_cut_copper', 'waxed_oxidized_cut_copper', 'sS'],
];
for (const [b, full, sh] of STONE_SHAPES) {
  if (sh.includes('s')) S(['###'], { '#': full }, b + '_slab', 6);
  if (sh.includes('S')) S(['#  ', '## ', '###'], { '#': full }, b + '_stairs', 4);
  if (sh.includes('w')) S(['###', '###'], { '#': full }, b + '_wall', 6);
}
S(['W#W', 'W#W'], { W: 'nether_bricks', '#': 'nether_brick' }, 'nether_brick_fence', 6);
S(['##', '##'], { '#': 'stone' }, 'stone_bricks', 4);
S(['#', '#'], { '#': 'stone_brick_slab' }, 'chiseled_stone_bricks');
L(['stone_bricks', 'vine'], 'mossy_stone_bricks'); L(['stone_bricks', 'moss_block'], 'mossy_stone_bricks');
L(['cobblestone', 'vine'], 'mossy_cobblestone'); L(['cobblestone', 'moss_block'], 'mossy_cobblestone');
for (const x of ['granite', 'diorite', 'andesite']) S(['##', '##'], { '#': x }, 'polished_' + x, 4);
S(['##', '##'], { '#': 'basalt' }, 'polished_basalt', 4);
S(['##', '##'], { '#': 'blackstone' }, 'polished_blackstone', 4);
S(['##', '##'], { '#': 'polished_blackstone' }, 'polished_blackstone_bricks', 4);
S(['#', '#'], { '#': 'polished_blackstone_slab' }, 'chiseled_polished_blackstone');
S(['CQ', 'QC'], { C: 'cobblestone', Q: 'quartz' }, 'diorite', 2);
L(['diorite', 'cobblestone'], 'andesite', 2); L(['diorite', 'quartz'], 'granite');
S(['##', '##'], { '#': 'cobbled_deepslate' }, 'polished_deepslate', 4);
S(['##', '##'], { '#': 'polished_deepslate' }, 'deepslate_bricks', 4);
S(['##', '##'], { '#': 'deepslate_bricks' }, 'deepslate_tiles', 4);
S(['#', '#'], { '#': 'cobbled_deepslate_slab' }, 'chiseled_deepslate');
S(['##', '##'], { '#': 'tuff' }, 'polished_tuff', 4); S(['##', '##'], { '#': 'polished_tuff' }, 'tuff_bricks', 4);
S(['#', '#'], { '#': 'tuff_slab' }, 'chiseled_tuff'); S(['#', '#'], { '#': 'tuff_brick_slab' }, 'chiseled_tuff_bricks');
S(['##', '##'], { '#': 'sand' }, 'sandstone'); S(['##', '##'], { '#': 'red_sand' }, 'red_sandstone');
S(['##', '##'], { '#': 'sandstone' }, 'cut_sandstone', 4); S(['##', '##'], { '#': 'red_sandstone' }, 'cut_red_sandstone', 4);
S(['#', '#'], { '#': 'sandstone_slab' }, 'chiseled_sandstone'); S(['#', '#'], { '#': 'red_sandstone_slab' }, 'chiseled_red_sandstone');
S(['##', '##'], { '#': 'quartz_block' }, 'quartz_bricks', 4); S(['#', '#'], { '#': 'quartz_block' }, 'quartz_pillar', 2); S(['#', '#'], { '#': 'quartz_slab' }, 'chiseled_quartz_block');
S(['##', '##'], { '#': 'prismarine_shard' }, 'prismarine'); S(['###', '###', '###'], { '#': 'prismarine_shard' }, 'prismarine_bricks');
S(['SSS', 'SIS', 'SSS'], { S: 'prismarine_shard', I: 'black_dye' }, 'dark_prismarine');
S(['SCS', 'CCC', 'SCS'], { S: 'prismarine_shard', C: 'prismarine_crystals' }, 'sea_lantern');
S(['##', '##'], { '#': 'nether_brick' }, 'nether_bricks'); S(['NW', 'WN'], { N: 'nether_brick', W: 'nether_wart' }, 'red_nether_bricks');
S(['#', '#'], { '#': 'nether_brick_slab' }, 'chiseled_nether_bricks');
S(['##', '##'], { '#': 'end_stone' }, 'end_stone_bricks', 4);
S(['##', '##'], { '#': 'popped_chorus_fruit' }, 'purpur_block', 4); S(['#', '#'], { '#': 'purpur_slab' }, 'purpur_pillar');
// copper: 4 oxidation stages, plain and waxed
const OX = ['', 'exposed_', 'weathered_', 'oxidized_'];
for (const w of ['', 'waxed_']) for (const o of OX) {
  const block = w + (o ? o + 'copper' : 'copper_block'), cut = w + o + 'cut_copper';
  S(['##', '##'], { '#': block }, cut, 4);
  S(['#', '#'], { '#': cut + '_slab' }, w + o + 'chiseled_copper');
  S([' M ', 'M M', ' M '], { M: block }, w + o + 'copper_grate', 4);
  S([' C ', 'CBC', ' R '], { C: block, B: 'blaze_rod', R: 'redstone' }, w + o + 'copper_bulb', 4);
  if (w) for (const x of [o ? o + 'copper' : 'copper_block', o + 'cut_copper', o + 'cut_copper_slab', o + 'cut_copper_stairs', o + 'chiseled_copper', o + 'copper_grate', o + 'copper_bulb', o + 'copper_door', o + 'copper_trapdoor'])
    L([x, 'honeycomb'], 'waxed_' + x);
}
S(['##', '##', '##'], { '#': 'copper_ingot' }, 'copper_door', 3);
S(['##', '##'], { '#': 'copper_ingot' }, 'copper_trapdoor');

// ---------------------------------------------------------------- smelting, blasting, smoking, campfire
for (const [ins, o, xp] of [[['iron_ore', 'deepslate_iron_ore', 'raw_iron'], 'iron_ingot', 0.7], [['gold_ore', 'deepslate_gold_ore', 'nether_gold_ore', 'raw_gold'], 'gold_ingot', 1],
  [['copper_ore', 'deepslate_copper_ore', 'raw_copper'], 'copper_ingot', 0.7], [['coal_ore', 'deepslate_coal_ore'], 'coal', 0.1], [['lapis_ore', 'deepslate_lapis_ore'], 'lapis_lazuli', 0.2],
  [['redstone_ore', 'deepslate_redstone_ore'], 'redstone', 0.7], [['diamond_ore', 'deepslate_diamond_ore'], 'diamond', 1], [['emerald_ore', 'deepslate_emerald_ore'], 'emerald', 1],
  [['nether_quartz_ore'], 'quartz', 0.2], [['ancient_debris'], 'netherite_scrap', 2]]) for (const i of ins) F(i, o, xp, 'fb');
for (const [i, o] of [['beef', 'cooked_beef'], ['porkchop', 'cooked_porkchop'], ['chicken', 'cooked_chicken'], ['mutton', 'cooked_mutton'], ['rabbit', 'cooked_rabbit'],
  ['cod', 'cooked_cod'], ['salmon', 'cooked_salmon'], ['potato', 'baked_potato']]) F(i, o, 0.35, 'fkc');
F('kelp', 'dried_kelp', 0.1, 'fkc');
for (const [i, o, xp] of [['sand', 'glass', 0.1], ['red_sand', 'glass', 0.1], ['cobblestone', 'stone', 0.1], ['stone', 'smooth_stone', 0.1], ['sandstone', 'smooth_sandstone', 0.1],
  ['red_sandstone', 'smooth_red_sandstone', 0.1], ['quartz_block', 'smooth_quartz', 0.1], ['clay_ball', 'brick', 0.3], ['clay', 'terracotta', 0.35], ['netherrack', 'nether_brick', 0.1],
  ['stone_bricks', 'cracked_stone_bricks', 0.1], ['nether_bricks', 'cracked_nether_bricks', 0.1], ['deepslate_bricks', 'cracked_deepslate_bricks', 0.1], ['deepslate_tiles', 'cracked_deepslate_tiles', 0.1],
  ['polished_blackstone_bricks', 'cracked_polished_blackstone_bricks', 0.1], ['cobbled_deepslate', 'deepslate', 0.1], ['basalt', 'smooth_basalt', 0.1], ['wet_sponge', 'sponge', 0.15],
  ['chorus_fruit', 'popped_chorus_fruit', 0.1], ['resin_clump', 'resin_brick', 0.1]]) F(i, o, xp);
F('#logs_that_burn', 'charcoal', 0.15);
for (const i of ['iron_pickaxe', 'iron_shovel', 'iron_axe', 'iron_hoe', 'iron_sword', 'iron_helmet', 'iron_chestplate', 'iron_leggings', 'iron_boots', 'iron_horse_armor',
  'chainmail_helmet', 'chainmail_chestplate', 'chainmail_leggings', 'chainmail_boots']) F(i, 'iron_nugget', 0.1, 'fb');
for (const i of ['golden_pickaxe', 'golden_shovel', 'golden_axe', 'golden_hoe', 'golden_sword', 'golden_helmet', 'golden_chestplate', 'golden_leggings', 'golden_boots', 'golden_horse_armor']) F(i, 'gold_nugget', 0.1, 'fb');

// ---------------------------------------------------------------- stonecutter
// [input, outputs...]; slabs come out 2 per block, cut copper 4 and its slabs 8, everything else 1
const CUTS = [
  ['stone', 'stone_slab', 'stone_stairs', 'stone_bricks', 'stone_brick_slab', 'stone_brick_stairs', 'stone_brick_wall', 'chiseled_stone_bricks'],
  ['stone_bricks', 'stone_brick_slab', 'stone_brick_stairs', 'stone_brick_wall', 'chiseled_stone_bricks'],
  ['cobblestone', 'cobblestone_slab', 'cobblestone_stairs', 'cobblestone_wall'], ['mossy_cobblestone', 'mossy_cobblestone_slab', 'mossy_cobblestone_stairs', 'mossy_cobblestone_wall'],
  ['mossy_stone_bricks', 'mossy_stone_brick_slab', 'mossy_stone_brick_stairs', 'mossy_stone_brick_wall'], ['smooth_stone', 'smooth_stone_slab'],
  ...['granite', 'diorite', 'andesite'].flatMap(x => [[x, x + '_slab', x + '_stairs', x + '_wall', 'polished_' + x, 'polished_' + x + '_slab', 'polished_' + x + '_stairs'], ['polished_' + x, 'polished_' + x + '_slab', 'polished_' + x + '_stairs']]),
  ['cobbled_deepslate', 'cobbled_deepslate_slab', 'cobbled_deepslate_stairs', 'cobbled_deepslate_wall', 'polished_deepslate', 'polished_deepslate_slab', 'polished_deepslate_stairs', 'polished_deepslate_wall',
    'deepslate_bricks', 'deepslate_brick_slab', 'deepslate_brick_stairs', 'deepslate_brick_wall', 'deepslate_tiles', 'deepslate_tile_slab', 'deepslate_tile_stairs', 'deepslate_tile_wall', 'chiseled_deepslate'],
  ['polished_deepslate', 'polished_deepslate_slab', 'polished_deepslate_stairs', 'polished_deepslate_wall', 'deepslate_bricks', 'deepslate_brick_slab', 'deepslate_brick_stairs', 'deepslate_brick_wall',
    'deepslate_tiles', 'deepslate_tile_slab', 'deepslate_tile_stairs', 'deepslate_tile_wall'],
  ['deepslate_bricks', 'deepslate_brick_slab', 'deepslate_brick_stairs', 'deepslate_brick_wall', 'deepslate_tiles', 'deepslate_tile_slab', 'deepslate_tile_stairs', 'deepslate_tile_wall'],
  ['deepslate_tiles', 'deepslate_tile_slab', 'deepslate_tile_stairs', 'deepslate_tile_wall'],
  ['tuff', 'tuff_slab', 'tuff_stairs', 'tuff_wall', 'chiseled_tuff', 'polished_tuff', 'polished_tuff_slab', 'polished_tuff_stairs', 'polished_tuff_wall', 'tuff_bricks', 'tuff_brick_slab', 'tuff_brick_stairs', 'tuff_brick_wall', 'chiseled_tuff_bricks'],
  ['polished_tuff', 'polished_tuff_slab', 'polished_tuff_stairs', 'polished_tuff_wall', 'tuff_bricks', 'tuff_brick_slab', 'tuff_brick_stairs', 'tuff_brick_wall', 'chiseled_tuff_bricks'],
  ['tuff_bricks', 'tuff_brick_slab', 'tuff_brick_stairs', 'tuff_brick_wall', 'chiseled_tuff_bricks'],
  ['bricks', 'brick_slab', 'brick_stairs', 'brick_wall'], ['mud_bricks', 'mud_brick_slab', 'mud_brick_stairs', 'mud_brick_wall'],
  ['sandstone', 'sandstone_slab', 'sandstone_stairs', 'sandstone_wall', 'cut_sandstone', 'cut_sandstone_slab', 'chiseled_sandstone'], ['cut_sandstone', 'cut_sandstone_slab'], ['smooth_sandstone', 'smooth_sandstone_slab', 'smooth_sandstone_stairs'],
  ['red_sandstone', 'red_sandstone_slab', 'red_sandstone_stairs', 'red_sandstone_wall', 'cut_red_sandstone', 'cut_red_sandstone_slab', 'chiseled_red_sandstone'], ['cut_red_sandstone', 'cut_red_sandstone_slab'], ['smooth_red_sandstone', 'smooth_red_sandstone_slab', 'smooth_red_sandstone_stairs'],
  ['prismarine', 'prismarine_slab', 'prismarine_stairs', 'prismarine_wall'], ['prismarine_bricks', 'prismarine_brick_slab', 'prismarine_brick_stairs'], ['dark_prismarine', 'dark_prismarine_slab', 'dark_prismarine_stairs'],
  ['nether_bricks', 'nether_brick_slab', 'nether_brick_stairs', 'nether_brick_wall', 'chiseled_nether_bricks'], ['red_nether_bricks', 'red_nether_brick_slab', 'red_nether_brick_stairs', 'red_nether_brick_wall'],
  ['blackstone', 'blackstone_slab', 'blackstone_stairs', 'blackstone_wall', 'polished_blackstone', 'polished_blackstone_slab', 'polished_blackstone_stairs', 'polished_blackstone_wall',
    'chiseled_polished_blackstone', 'polished_blackstone_bricks', 'polished_blackstone_brick_slab', 'polished_blackstone_brick_stairs', 'polished_blackstone_brick_wall'],
  ['polished_blackstone', 'polished_blackstone_slab', 'polished_blackstone_stairs', 'polished_blackstone_wall', 'chiseled_polished_blackstone', 'polished_blackstone_bricks',
    'polished_blackstone_brick_slab', 'polished_blackstone_brick_stairs', 'polished_blackstone_brick_wall'],
  ['polished_blackstone_bricks', 'polished_blackstone_brick_slab', 'polished_blackstone_brick_stairs', 'polished_blackstone_brick_wall'],
  ['basalt', 'polished_basalt'], ['end_stone', 'end_stone_bricks', 'end_stone_brick_slab', 'end_stone_brick_stairs', 'end_stone_brick_wall'], ['end_stone_bricks', 'end_stone_brick_slab', 'end_stone_brick_stairs', 'end_stone_brick_wall'],
  ['purpur_block', 'purpur_slab', 'purpur_stairs', 'purpur_pillar'],
  ['quartz_block', 'quartz_slab', 'quartz_stairs', 'quartz_pillar', 'chiseled_quartz_block', 'quartz_bricks'], ['smooth_quartz', 'smooth_quartz_slab', 'smooth_quartz_stairs'],
  ['resin_bricks', 'resin_brick_slab', 'resin_brick_stairs', 'resin_brick_wall', 'chiseled_resin_bricks'],
];
for (const w of ['', 'waxed_']) for (const o of OX) {
  const block = w + (o ? o + 'copper' : 'copper_block'), cut = w + o + 'cut_copper';
  CUTS.push([block, cut, cut + '_slab', cut + '_stairs', w + o + 'chiseled_copper', w + o + 'copper_grate'], [cut, cut + '_slab', cut + '_stairs', w + o + 'chiseled_copper']);
}
for (const [i, ...outs] of CUTS) for (const o of outs) {
  const fromBlock = /copper(_block)?$/.test(i) && !/cut_copper$/.test(i);
  C(i, o, /_slab$/.test(o) ? (fromBlock && /cut_copper_slab$/.test(o) ? 8 : 2) : fromBlock && /cut_copper$/.test(o) ? 4 : 1);
}

// ---------------------------------------------------------------- smithing
for (const x of ['sword', 'shovel', 'pickaxe', 'axe', 'hoe', 'helmet', 'chestplate', 'leggings', 'boots']) M('netherite_upgrade_smithing_template', 'diamond_' + x, 'netherite_ingot', 'netherite_' + x);
export const TRIMS = { sentry: 'cobblestone', vex: 'cobblestone', wild: 'mossy_cobblestone', coast: 'cobblestone', dune: 'sandstone', wayfinder: 'terracotta', raiser: 'terracotta',
  shaper: 'terracotta', host: 'terracotta', ward: 'cobbled_deepslate', silence: 'cobbled_deepslate', tide: 'prismarine', snout: 'blackstone', rib: 'netherrack', eye: 'end_stone',
  spire: 'purpur_block', flow: 'breeze_rod', bolt: 'copper_block' };
for (const [t, mat] of Object.entries(TRIMS)) {
  const tpl = t + '_armor_trim_smithing_template';
  M(tpl, '#trimmable_armor', '#trim_materials', null);
  S(['#S#', '#C#', '###'], { '#': 'diamond', S: tpl, C: mat }, tpl, 2);
}
S(['#S#', '#C#', '###'], { '#': 'diamond', S: 'netherite_upgrade_smithing_template', C: 'netherrack' }, 'netherite_upgrade_smithing_template', 2);

// ---------------------------------------------------------------- fuel (burn time in items smelted = ticks / 200)
export const FUEL_REF = {
  lava_bucket: 100, coal_block: 80, dried_kelp_block: 20, blaze_rod: 12, coal: 8, charcoal: 8, '#logs': 1.5, '#planks': 1.5, '#wooden_slabs': 0.75, '#wooden_stairs': 1.5,
  '#wooden_fences': 1.5, '#fence_gates': 1.5, '#wooden_trapdoors': 1.5, '#wooden_pressure_plates': 1.5, crafting_table: 1.5, bookshelf: 1.5, chest: 1.5, trapped_chest: 1.5,
  lectern: 1.5, jukebox: 1.5, note_block: 1.5, barrel: 1.5, composter: 1.5, cartography_table: 1.5, fletching_table: 1.5, smithing_table: 1.5, loom: 1.5, ladder: 1.5,
  daylight_detector: 1.5, bow: 1.5, crossbow: 1.5, fishing_rod: 1.5, '#banners': 1.5, '#wooden_doors': 1, '#signs': 1, '#hanging_signs': 4, '#boats': 6, '#wooden_buttons': 0.5,
  wooden_pickaxe: 1, wooden_shovel: 1, wooden_axe: 1, wooden_hoe: 1, wooden_sword: 1, stick: 0.5, '#saplings': 0.5, bowl: 0.5, '#wool': 0.5, '#wool_carpets': 0.335,
  bamboo: 0.25, scaffolding: 0.25, dead_bush: 0.5, azalea: 0.5,
};
export const SMELT_TICKS_REF = { f: 200, b: 100, k: 100, c: 600 };
