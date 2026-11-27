// Classic block state (namespaced name + properties) -> Emberwild block id (state in the id), and
// classic item ids -> Emberwild item ids. Our names for everything invented by the classic game;
// real-world nouns keep theirs. Anything without an equivalent maps to foreign_block / foreign_curio
// (so nothing is lost: the original name stays in the import report and, for items, on the stack).
// Pure: needs only the block registry (BY_NAME), so it runs in the import worker and in node tests.
import { BY_NAME, BLOCKS, ITEMS, BED } from '../blocks.js';
import { FAMILY, WOODS, WOOD_IDS, COLOR_IDS, COLORS16, NAMED, NEW_ITEMS, LANTERNS, BLUE_ICE, SHELF, SIGNS, CLASSIC_MORE as CM } from '../content/imported.js';
import { CLASSIC } from '../enchant.js';
import { registerOrientations, orientable, orientedId, pillar } from '../orient.js';
// classic 'facing' (the side the front looks at) -> orient.js dir
const FACE_DIR = { south: 0, north: 1, east: 2, west: 3, up: 4, down: 5 };

let ready = false;
const N = (n) => BY_NAME[n];
const req = (n) => { const id = BY_NAME[n]; if (id === undefined) throw new Error('blockmap: no block ' + n); return id; };

// facing -> our stair/trapdoor direction index (0 +x, 1 -x, 2 +z, 3 -z)
const DIR = { east: 0, west: 1, south: 2, north: 3 };
const OPP = { east: 1, west: 0, south: 3, north: 2 };
// wall anchors (decor.js): 0-3 wall with normal +x, -x, +z, -z; 4 floor
const ANCHOR = { east: 0, west: 1, south: 2, north: 3 };

let D = null;           // direct name -> id | (props) -> id
let WOOD_KEYS = null;   // classic wood prefixes, longest first
let STONE_KEYS = null;
const REEF_COL = ['tube', 'brain', 'bubble', 'fire', 'horn'];

function init() {
  if (ready) return;
  ready = true;
  registerOrientations();
  const n = N, r = req, NM = NAMED;
  const crop = (pre, max, div = 1) => p => n(pre + Math.min(max, ((+p.age || 0) / div) | 0));
  const lit = (off, on) => p => p.lit === 'true' ? on : off;
  const halfOf = (lo, hi) => p => p.half === 'upper' ? hi : lo;
  const fluid = (src, flowPre, fall) => p => { const l = +p.level || 0; return l === 0 ? src : l >= 8 ? fall : n(flowPre + l) ?? src; };
  D = {
    air: 0, cave_air: 0, void_air: 0, structure_void: 0, light: 0, barrier: r('bedrock'), moving_piston: 0,
    stone: r('stone'), cobblestone: r('cobblestone'), mossy_cobblestone: r('mossy_cobblestone'), bedrock: r('bedrock'),
    granite: NM.granite, polished_granite: NM.polGranite, diorite: NM.diorite, polished_diorite: NM.polDiorite, andesite: NM.andesite, polished_andesite: NM.polAndesite,
    deepslate: r('duskstone'), cobbled_deepslate: r('cobbled_duskstone'), polished_deepslate: r('polished_duskstone'), deepslate_bricks: r('duskstone_bricks'),
    cracked_deepslate_bricks: NM.crackedDuskBricks, deepslate_tiles: r('dusk_tiles'), cracked_deepslate_tiles: NM.crackedDuskTiles, chiseled_deepslate: NM.chiseledDusk, reinforced_deepslate: r('vault_seal'),
    tuff: NM.tuff, polished_tuff: NM.polTuff, tuff_bricks: NM.tuffBricks, chiseled_tuff: NM.chiseledTuff, chiseled_tuff_bricks: NM.chiseledTuffBricks,
    calcite: NM.calcite, dripstone_block: NM.dripstone, pointed_dripstone: NM.dripSpike, smooth_stone: NM.smoothStone,
    stone_bricks: r('stone_bricks'), mossy_stone_bricks: r('mossy_stone_bricks'), cracked_stone_bricks: r('cracked_stone_bricks'), chiseled_stone_bricks: NM.carvedStoneBricks,
    bricks: r('bricks'), mud_bricks: r('mud_bricks'), mud: r('mud'), packed_mud: NM.packedMud, muddy_mangrove_roots: r('mud'), mangrove_roots: n('root_dark') ?? r('mud'),
    sandstone: r('sandstone'), chiseled_sandstone: r('carved_sandstone'), cut_sandstone: NM.cutSandstone, smooth_sandstone: NM.smoothSandstone,
    red_sandstone: NM.redSandstone, chiseled_red_sandstone: NM.chiseledRedSandstone, carved_red_sandstone: NM.chiseledRedSandstone, cut_red_sandstone: NM.cutRedSandstone, smooth_red_sandstone: NM.smoothRedSandstone,
    sand: r('sand'), red_sand: r('red_sand'), gravel: r('gravel'), suspicious_sand: r('loose_sand'), suspicious_gravel: r('loose_gravel'), clay: r('clay'),
    grass_block: p => p.snowy === 'true' ? r('snowy_grass') : r('grass'), dirt: r('dirt'), coarse_dirt: NM.coarseDirt, rooted_dirt: r('dirt'),
    podzol: n('needle_floor') ?? r('dirt'), mycelium: r('spore_turf'), dirt_path: r('trodden_path'), grass_path: r('trodden_path'),
    farmland: p => (+p.moisture || 0) > 0 ? (n('farmland_wet') ?? r('farmland')) : r('farmland'),
    moss_block: r('moss_block'), moss_carpet: n('moss_carpet') ?? r('moss_block'), pale_moss_block: r('moss_block'), pale_moss_carpet: n('moss_carpet') ?? r('moss_block'),
    snow: p => { const l = +p.layers || 1; return l >= 8 ? r('snow_block') : n('snow_layer_' + l) ?? r('snow_block'); }, snow_block: r('snow_block'), powder_snow: r('snow_block'),
    ice: r('ice'), frosted_ice: r('ice'), packed_ice: r('packed_ice'), blue_ice: BLUE_ICE,
    water: fluid(r('water'), 'water_flow_', n('water_fall') ?? r('water')), lava: fluid(r('lava'), 'lava_flow_', n('lava_fall') ?? r('lava')),
    bubble_column: p => p.drag === 'true' ? (n('bubble_sink') ?? r('water')) : (n('bubble_rise') ?? r('water')),
    obsidian: r('obsidian'), crying_obsidian: NM.weepObsidian, glowstone: r('sunshard'), shroomlight: r('ember_lantern'),
    // ores and storage blocks
    coal_ore: r('coal_ore'), iron_ore: r('iron_ore'), gold_ore: r('gold_ore'), copper_ore: r('copper_ore'), lapis_ore: r('azurite_ore'), diamond_ore: r('skycrystal_ore'),
    emerald_ore: NM.verdantOre, redstone_ore: NM.glimmerOre, nether_quartz_ore: r('ember_quartz_ore'), nether_gold_ore: NM.cinderGoldOre, ancient_debris: r('buried_slag'),
    deepslate_coal_ore: r('dusk_coal_ore'), deepslate_iron_ore: r('dusk_iron_ore'), deepslate_gold_ore: r('dusk_gold_ore'), deepslate_lapis_ore: r('dusk_azurite_ore'),
    deepslate_diamond_ore: r('dusk_skycrystal_ore'), deepslate_emerald_ore: NM.duskVerdantOre, deepslate_redstone_ore: NM.duskGlimmerOre, deepslate_copper_ore: NM.duskCopperOre,
    coal_block: NM.coalBlock, iron_block: r('iron_block'), gold_block: r('gold_block'), diamond_block: r('skycrystal_block'), lapis_block: r('azurite_block'),
    emerald_block: NM.verdantBlock, redstone_block: NM.glimmerBlock, netherite_block: r('embersteel_block'), quartz_block: r('quartz_block'),
    raw_iron_block: NM.rawIron, raw_gold_block: NM.rawGold, raw_copper_block: NM.rawCopper,
    amethyst_block: r('cave_crystal'), budding_amethyst: r('cave_crystal'), amethyst_cluster: r('crystal_cluster'), large_amethyst_bud: r('crystal_cluster'),
    medium_amethyst_bud: r('crystal_cluster'), small_amethyst_bud: r('crystal_cluster'),
    chiseled_quartz_block: NM.chiseledQuartz, quartz_pillar: NM.quartzPillar, quartz_bricks: NM.quartzBricks, smooth_quartz: NM.smoothQuartz,
    // ember realm (nether)
    netherrack: r('cinderstone'), soul_sand: r('ashsoil'), soul_soil: r('ashsoil'), magma_block: r('magma_rock'), nether_bricks: r('ember_bricks'),
    cracked_nether_bricks: r('cracked_ember_bricks'), chiseled_nether_bricks: NM.chiseledEmberBricks, red_nether_bricks: NM.bloodBricks,
    basalt: r('abyssal_basalt'), polished_basalt: NM.polBasalt, smooth_basalt: NM.smoothBasalt, blackstone: NM.soot, polished_blackstone: NM.polSoot,
    polished_blackstone_bricks: NM.sootBricks, cracked_polished_blackstone_bricks: NM.crackedSoot, chiseled_polished_blackstone: NM.chiseledSoot, gilded_blackstone: NM.gildedSoot,
    crimson_nylium: NM.emberTurf, warped_nylium: NM.glimmerTurf, nether_wart_block: NM.wartBlock, warped_wart_block: NM.glimmerWart,
    crimson_roots: n('ashen_tuft') ?? r('withered_shrub'), warped_roots: n('ashen_tuft') ?? r('withered_shrub'), nether_sprouts: n('ashen_tuft') ?? r('withered_shrub'),
    crimson_fungus: r('red_mushroom'), warped_fungus: n('glowshroom') ?? r('glowcap'), weeping_vines: n('hanging_vine') ?? r('hanging_vines'), weeping_vines_plant: n('hanging_vine') ?? r('hanging_vines'),
    twisting_vines: n('glow_vine') ?? r('hanging_vines'), twisting_vines_plant: n('glow_vine') ?? r('hanging_vines'),
    nether_portal: r('ember_portal'), fire: r('fire_0'), soul_fire: n('pale_flame') ?? r('fire_0'), respawn_anchor: NM.soulAnchor, lodestone: NM.lodestone,
    nether_wart: crop('ember_wart_', 3),
    // void isles (end)
    end_stone: r('palestone'), end_stone_bricks: r('pale_bricks'), purpur_block: NM.violetTiles, purpur_pillar: NM.violetPillar,
    end_rod: NM.voidRod, chorus_plant: NM.riftStalk, chorus_flower: NM.riftbloom, dragon_egg: NM.voidEgg, end_portal: r('void_portal'), end_gateway: r('void_portal'),
    end_portal_frame: p => p.eye === 'true' ? r('rift_frame_eyed') : r('rift_frame'),
    // deep dark: the hush
    sculk: r('hush_vein'), sculk_vein: NM.hushFilm, sculk_catalyst: r('hush_bloom'), sculk_shrieker: r('hush_bloom'), sculk_sensor: r('hush_bloom'), calibrated_sculk_sensor: r('hush_bloom'),
    // sea
    prismarine: r('tidestone'), prismarine_bricks: r('tidestone_bricks'), dark_prismarine: r('dark_tidestone'), sea_lantern: r('tide_lantern'), conduit: r('tide_lantern'),
    sponge: NM.seaSponge, wet_sponge: NM.wetSponge, kelp: r('kelp'), kelp_plant: r('kelp'), seagrass: r('kelp'), tall_seagrass: r('kelp'), sea_pickle: r('tide_lantern'),
    dried_kelp_block: NM.kelpBale, lily_pad: n('lily_pad') ?? r('pond_lily'),
    // plants
    short_grass: r('tall_grass'), grass: r('tall_grass'), fern: n('fern') ?? r('wood_fern'), dead_bush: n('dead_bush') ?? r('withered_shrub'),
    tall_grass: halfOf(n('tallgrass_lush') ?? r('tall_grass'), n('tallgrass_lush_top') ?? r('tall_grass')),
    large_fern: halfOf(n('tall_plumegrass') ?? r('wood_fern'), n('tall_plumegrass_top') ?? r('wood_fern')),
    sunflower: halfOf(n('tall_sun_crown'), n('tall_sun_crown_top')), lilac: halfOf(n('tall_foxspire'), n('tall_foxspire_top')),
    rose_bush: halfOf(n('tall_tiger_lily'), n('tall_tiger_lily_top')), peony: halfOf(n('tall_giant_globe'), n('tall_giant_globe_top')),
    pitcher_plant: halfOf(n('tall_hollycup'), n('tall_hollycup_top')), torchflower: n('flower_ember_puffball') ?? r('yellow_flower'),
    dandelion: r('yellow_flower'), poppy: r('red_flower'), blue_orchid: n('flower_azure_tulip') ?? r('bluebell'), allium: n('flower_magenta_bellflower') ?? r('red_flower'),
    azure_bluet: r('bluebell'), red_tulip: n('flower_scarlet_tulip') ?? r('red_flower'), orange_tulip: n('flower_tangerine_tulip') ?? r('red_flower'),
    white_tulip: n('flower_snow_orchid') ?? r('meadow_daisy'), pink_tulip: n('flower_coral_tulip') ?? r('red_flower'), oxeye_daisy: r('meadow_daisy'),
    cornflower: n('flower_indigo_daisy') ?? r('bluebell'), lily_of_the_valley: n('flower_ivory_orchid') ?? r('meadow_daisy'), wither_rose: n('flower_wine_spirelet') ?? r('red_flower'),
    pink_petals: n('flower_blush_spirelet') ?? r('red_flower'), closed_eyeblossom: n('flower_plum_spirelet') ?? r('red_flower'), open_eyeblossom: n('flower_amber_orchid') ?? r('yellow_flower'),
    spore_blossom: n('glow_fruit') ?? r('glowcap'), cave_vines: n('glow_vine') ?? r('hanging_vines'), cave_vines_plant: n('glow_vine') ?? r('hanging_vines'),
    glow_lichen: n('glow_moss') ?? r('glowmoss_block'), hanging_roots: n('root_brown') ?? r('hanging_vines'), vine: r('hanging_vines'),
    small_dripleaf: n('fern') ?? r('wood_fern'), big_dripleaf: NM.dripleaf, big_dripleaf_stem: n('rush') ?? r('reeds'),
    azalea: n('berry_bush') ?? r('oak_leaves'), flowering_azalea: n('blossom_shrub') ?? r('oak_leaves'), azalea_leaves: r('oak_leaves'), flowering_azalea_leaves: n('cherry_leaves') ?? r('oak_leaves'),
    sugar_cane: r('reeds'), cactus: r('cactus'), bamboo: n('bamboo') ?? r('reeds'), bamboo_sapling: n('bamboo_shoot') ?? r('reeds'),
    brown_mushroom: r('brown_mushroom'), red_mushroom: r('red_mushroom'), red_mushroom_block: n('cap_red') ?? r('cap_block'), brown_mushroom_block: n('cap_tan') ?? r('cap_block'),
    mushroom_stem: n('mushroom_stem') ?? r('cap_stem'), cobweb: r('silk_web'), frogspawn: 0, mangrove_propagule: r('oak_sapling'),
    sweet_berry_bush: crop('bramble_bush_', 3), cocoa: crop('cocoa_', 2),
    wheat: crop('wheat_', 3, 2), carrots: crop('carrots_', 3, 2), potatoes: crop('potatoes_', 3, 2), beetroots: crop('beetroots_', 3),
    melon_stem: crop('melon_stem_', 3, 2), pumpkin_stem: crop('pumpkin_stem_', 3, 2), attached_melon_stem: n('melon_stem_3'), attached_pumpkin_stem: n('pumpkin_stem_3'),
    torchflower_crop: crop('wheat_', 3), pitcher_crop: crop('wheat_', 3, 2),
    pumpkin: r('pumpkin'), carved_pumpkin: NM.carvedPumpkin, jack_o_lantern: r('jack_lantern'), melon: r('melon'), hay_block: r('straw_bale'),
    bone_block: r('ancient_bone_block'), honeycomb_block: NM.combBlock, honey_block: NM.honeyBlock, slime_block: NM.gelBlock,
    // workstations and containers
    crafting_table: r('crafting_table'), crafter: r('crafting_table'), furnace: lit(r('kiln'), r('kiln_lit')), blast_furnace: lit(r('blast_kiln'), r('blast_kiln_lit')),
    smoker: lit(r('smoke_oven'), r('smoke_oven_lit')), chest: r('chest'), trapped_chest: r('chest'), ender_chest: r('chest'), barrel: r('barrel'),
    hopper: NM.funnel, dispenser: NM.thrower, dropper: NM.thrower, shulker_box: COLOR_IDS.travel_chest.plain,
    anvil: r('anvil'), chipped_anvil: r('anvil'), damaged_anvil: r('anvil'), grindstone: r('grindstone'), smithing_table: r('smithing_table'), fletching_table: r('fletching_table'),
    loom: r('loom'), cartography_table: r('cartography_table'), lectern: r('lectern'), stonecutter: r('stonecutter'), brewing_stand: r('brewing_stand'),
    cauldron: r('cauldron'), water_cauldron: r('cauldron'), lava_cauldron: r('cauldron'), powder_snow_cauldron: r('cauldron'),
    enchanting_table: r('arcane_table'), beacon: r('beacon'), jukebox: r('jukebox'), note_block: NM.chimeBlock, bell: r('hearth_bell'),
    composter: p => { const l = +p.level || 0; return l ? n('composter_' + l) ?? r('composter') : r('composter'); }, beehive: r('hive'), bee_nest: r('hive'),
    bookshelf: r('bookshelf'), chiseled_bookshelf: p => SHELF[[0, 1, 2, 3, 4, 5].filter(k => p['slot_' + k + '_occupied'] === 'true').length], target: NM.targetBlock, scaffolding: NM.scaffold, ladder: r('ladder'),
    torch: r('torch'), wall_torch: r('torch'), soul_torch: r('torch'), soul_wall_torch: r('torch'), lantern: p => p.hanging === 'true' ? LANTERNS.hanging : LANTERNS.lantern, soul_lantern: p => p.hanging === 'true' ? LANTERNS.soulHanging : LANTERNS.soul,
    chain: r('iron_chain'), iron_bars: r('iron_bars'), glass: r('glass'), tinted_glass: NM.smokedGlass, glass_pane: r('glass_pane'),
    campfire: lit(r('campfire_out'), r('campfire')), soul_campfire: lit(r('campfire_out'), r('campfire')), spawner: r('spawner_cage'), trial_spawner: r('spawner_cage'), vault: r('vault_seal'),
    decorated_pot: r('painted_urn'), heavy_core: r('iron_block'), lightning_rod: NM.stormRod, flower_pot: r('flower_pot'),
    skeleton_skull: r('ash_skull'), skeleton_wall_skull: r('ash_skull'), wither_skeleton_skull: r('ash_skull'), wither_skeleton_wall_skull: r('ash_skull'), zombie_head: r('ash_skull'),
    zombie_wall_head: r('ash_skull'), player_head: r('ash_skull'), player_wall_head: r('ash_skull'), creeper_head: r('ash_skull'), creeper_wall_head: r('ash_skull'),
    dragon_head: r('ash_skull'), dragon_wall_head: r('ash_skull'), piglin_head: r('ash_skull'), piglin_wall_head: r('ash_skull'),
    cake: p => n('cake_' + Math.min(6, +p.bites || 0)) ?? r('cake_0'), candle: r('candle'), candle_cake: r('cake_0'), tnt: r('blastkeg'),
    // glimmer circuits (redstone): our inert blocks for now
    redstone_wire: NM.glimmerTrace, repeater: NM.glimmerRelay, comparator: NM.glimmerGauge, redstone_torch: NM.glimmerTorch, redstone_wall_torch: NM.glimmerTorch,
    redstone_lamp: lit(NM.glimmerLamp, NM.glimmerLampLit), lever: r('stone_lever'), piston: NM.ram, sticky_piston: NM.stickyRam, piston_head: NM.ram,
    observer: NM.watcher, daylight_detector: NM.sunGauge, tripwire: NM.snareWire, tripwire_hook: NM.snareHook,
    rail: r('mine_track'), powered_rail: r('mine_track'), detector_rail: r('mine_track'), activator_rail: r('mine_track'),
    stone_button: r('stone_button'), polished_blackstone_button: r('stone_button'), stone_pressure_plate: r('stone_pressure_plate'),
    polished_blackstone_pressure_plate: r('stone_pressure_plate'), light_weighted_pressure_plate: r('light_weighted_pressure_plate'), heavy_weighted_pressure_plate: r('heavy_weighted_pressure_plate'),
    command_block: r('obsidian'), chain_command_block: r('obsidian'), repeating_command_block: r('obsidian'), structure_block: r('obsidian'), jigsaw: r('obsidian'),
    // copper
    copper_block: r('copper_block'), exposed_copper: r('tarnished_copper'), weathered_copper: r('weathered_copper'), oxidized_copper: r('verdigris_copper'),
    cut_copper: NM.cutCopper[0], exposed_cut_copper: NM.cutCopper[1], weathered_cut_copper: NM.cutCopper[2], oxidized_cut_copper: NM.cutCopper[3],
    // froglights
    ochre_froglight: r('glow_lamp'), verdant_froglight: n('lumen_block') ?? r('glow_lamp'), pearlescent_froglight: r('glow_lamp'),
    petrified_oak_slab: p => slabOf(FAMILY.oak, p), bamboo_block: NM.caneBundle, stripped_bamboo_block: NM.hewnCane, bamboo_planks: NM.canePlanks, bamboo_mosaic: NM.caneMosaic,
    creaking_heart: n('frostbirch_log') ?? r('oak_log'), pale_hanging_moss: r('hanging_vines'), firefly_bush: n('berry_bush') ?? r('oak_leaves'),
    leaf_litter: n('dry_litter') ?? r('leaf_litter'), wildflowers: r('meadow_daisy'), bush: n('tuft_lush_mid') ?? r('tall_grass'), cactus_flower: r('red_flower'),
    short_dry_grass: n('tuft_dry_short') ?? r('tall_grass'), tall_dry_grass: n('tuft_dry_tall') ?? r('tall_grass'), dried_ghast: r('ash_skull'), test_block: r('obsidian'), test_instance_block: r('obsidian'), resin_block: r('umber_clay'), resin_bricks: r('mud_bricks'), chiseled_resin_bricks: r('mud_bricks'), resin_clump: 0,
  };
  // copper variants of decorative shapes (chiseled, grate, bulb) map onto the cut copper of that age
  ['', 'exposed_', 'weathered_', 'oxidized_'].forEach((a, i) => { for (const s of ['chiseled_copper', 'copper_grate', 'copper_bulb']) D[a + s] = NM.cutCopper[i]; });
  // coral
  REEF_COL.forEach(c => {
    D[c + '_coral_block'] = NM.reef[c]; D['dead_' + c + '_coral_block'] = NM.reef.dead;
    for (const s of ['_coral', '_coral_fan', '_coral_wall_fan']) { D[c + s] = NM.reefFan[c]; D['dead_' + c + s] = NM.reefFan.dead; }
  });
  // the rest of the classic list (content/imported.js section 12 and parity's blocks): later entries win
  const STG = ['', 'exposed_', 'weathered_', 'oxidized_'], STB = ['copper_block', 'exposed_copper', 'weathered_copper', 'oxidized_copper'];
  STG.forEach((a, i) => {
    D['waxed_' + STB[i]] = CM.waxed[i]; D['waxed_' + a + 'cut_copper'] = CM.waxedCut[i];
    D[a + 'chiseled_copper'] = CM.chiseled[i]; D['waxed_' + a + 'chiseled_copper'] = CM.waxed_chiseled[i];
    D[a + 'copper_grate'] = CM.grate[i]; D['waxed_' + a + 'copper_grate'] = CM.waxed_grate[i];
    D[a + 'copper_bulb'] = CM.bulb[i]; D['waxed_' + a + 'copper_bulb'] = CM.waxed_bulb[i];
  });
  Object.assign(D, {
    resin_block: CM.resinBlock, resin_bricks: CM.resinBricks, chiseled_resin_bricks: CM.chiseledResin,
    soul_torch: CM.soulTorch, soul_wall_torch: CM.soulTorch, soul_campfire: p => p.lit === 'false' ? r('campfire_out') : CM.soulCampfire, trapped_chest: CM.trappedChest,
    ender_chest: n('rift_chest') ?? r('chest'), heavy_core: CM.heavyCore, sea_pickle: CM.seaPickle, conduit: n('conduit') ?? r('tide_lantern'), wildflowers: CM.wildflowers, cactus_flower: CM.cactusFlower,
    crafter: n('auto_crafter') ?? r('crafting_table'), dropper: n('dropper') ?? NM.thrower, dispenser: NM.thrower,
    powered_rail: n('gilded_track') ?? r('mine_track'), detector_rail: n('detector_track') ?? r('mine_track'), activator_rail: n('trigger_track') ?? r('mine_track'),
    polished_blackstone_button: CM.sootButton, polished_blackstone_pressure_plate: CM.sootPlate,
  });
  for (const c of COLORS16) if (n(c + '_candle') !== undefined) D[c + '_candle'] = n(c + '_candle');   // parity's dyed candles
  WOOD_KEYS = Object.keys(WOODS).sort((a, b) => b.length - a.length);
  // a double wood slab is the planks block (flora planks are resolved now, after every registration)
  for (const [w, f] of Object.entries(WOODS)) if (FAMILY[f]) FAMILY[f].full ??= WOOD_IDS[w].planks ?? N(f + '_planks');
  STONE_KEYS = Object.keys(FAMILY).sort((a, b) => b.length - a.length);
}

// beds: the red bed is blocks.js BED[part][dir]; the other colours are parity's cots (orient.js facings):
// the foot faces away from the head, the head faces the way the bed points. Classic facing = foot -> head.
const BED_DIR = { south: 0, north: 1, east: 2, west: 3 }, OPP_DIR = [1, 0, 3, 2];
function bedId(c, p) {
  const d = BED_DIR[p.facing] ?? 0, part = p.part === 'head' ? 1 : 0;
  if (c === 'red' || BY_NAME[c + '_cot'] === undefined) return BED[part][d];
  const base = BY_NAME[part ? c + '_cot_head' : c + '_cot'];
  return orientable(base) ? orientedId(base, part ? d : OPP_DIR[d]) : base;
}

// ---------- shape families ----------
function slabOf(F, p) { if (!F) return -1; if (p.type === 'double') return F.full ?? F.slab[0]; return p.type === 'top' ? F.slab[1] : F.slab[0]; }
function stairsOf(F, p) { if (!F?.stairs) return -1; const d = DIR[p.facing] ?? 0; return F.stairs[(p.half === 'top' ? 4 : 0) + d]; }
function doorOf(F, p) { if (!F?.door) return -1; const axis = p.facing === 'east' || p.facing === 'west' ? 1 : 0; return F.door[axis * 4 + (p.open === 'true' ? 2 : 0) + (p.half === 'upper' ? 1 : 0)]; }
function trapOf(F, p) { if (!F?.trapdoor) return -1; if (p.open === 'true') return F.trapdoor[1 + (OPP[p.facing] ?? 0)]; return p.half === 'top' ? F.trapdoor[5] : F.trapdoor[0]; }
function gateOf(F, p) { if (!F?.gate) return -1; const axis = p.facing === 'east' || p.facing === 'west' ? 1 : 0; return F.gate[axis * 2 + (p.open === 'true' ? 1 : 0)]; }
const SHAPES = [['_slab', slabOf], ['_stairs', stairsOf], ['_fence_gate', gateOf], ['_trapdoor', trapOf], ['_door', doorOf], ['_wall', (F) => F?.wall ?? -1], ['_fence', (F) => F?.fence ?? -1]];
// material prefix -> family
function familyOf(mat) {
  if (FAMILY[mat]) return FAMILY[mat];
  const w = WOODS[mat]; if (w) return FAMILY[w];
  if (mat === 'stone_brick' || mat === 'stone_bricks') return FAMILY.stone_brick;
  if (mat === 'iron') return FAMILY.iron;
  const cu = /^(waxed_)?(exposed_|weathered_|oxidized_)?copper$/.exec(mat);
  if (cu) return FAMILY[(cu[1] || '') + ({ exposed_: 'tarnished_', weathered_: 'weathered_', oxidized_: 'verdigris_' }[cu[2]] || '') + 'copper'];
  if (mat === 'nether_brick') return FAMILY.nether_brick;
  return null;
}

// ---------- the mapper ----------
// returns { id, wl (waterlogged), decor ({ kind, a, rot, color } for signs/banners/pots), foreign }
const cache = new Map();
export const stats = { states: 0, unmapped: new Map() };
export function stateKey(name, props) {
  if (!props) return name;
  const ks = Object.keys(props); if (!ks.length) return name;
  ks.sort(); let s = name + '['; for (const k of ks) s += k + '=' + props[k] + ','; return s;
}
export function mapState(name, props = {}) {
  init();
  const key = stateKey(name, props);
  let m = cache.get(key);
  if (m) return m;
  m = resolve(name.startsWith('minecraft:') ? name.slice(10) : name, props || {});
  if (props.waterlogged === 'true') m.wl = true;
  // furnaces, chests, pumpkins, ...: keep the facing (orientable blocks, src/orient.js)
  if (m.oriented) { /* facing already in the id (beds) */ }
  else if (props.facing in FACE_DIR && orientable(m.id)) m = { ...m, id: orientedId(m.id, FACE_DIR[props.facing]) };
  // logs, hewn logs, pillars, basalt, bone, hay ...: lying along x or z (orient.js pillar dirs: 1 along z, 2 along x)
  else if ((props.axis === 'x' || props.axis === 'z') && pillar(m.id)) m = { ...m, id: orientedId(m.id, props.axis === 'x' ? 2 : 1) };
  cache.set(key, m); stats.states++;
  if (m.foreign) stats.unmapped.set(name, (stats.unmapped.get(name) || 0) + 1);
  return m;
}
const res = (id, extra) => Object.assign({ id, wl: false, decor: null, foreign: false }, extra);
function resolve(n, p) {
  if (n.startsWith('waxed_')) { const w = resolve0(n, p); if (!w.foreign) return w; n = n.slice(6); }
  return resolve0(n, p);
}
function resolve0(n, p) {
  if (n.startsWith('infested_')) n = n.slice(9);
  let d = D[n];
  if (d !== undefined) { const id = typeof d === 'function' ? d(p) : d; if (id !== undefined && id >= 0) return res(id); }
  // colours
  for (const c of COLORS16) {
    if (!n.startsWith(c + '_')) continue;
    const rest = n.slice(c.length + 1);
    const C = COLOR_IDS;
    switch (rest) {
      case 'wool': return res(N(c + '_wool') ?? N('white_wool'));
      case 'carpet': return res(N(c + '_carpet') ?? N('white_carpet'));
      case 'stained_glass': return res(N(c + '_stained_glass') ?? N('glass'));
      case 'stained_glass_pane': return res(C.pane[c]);
      case 'concrete': return res(C.plaster[c]);
      case 'concrete_powder': return res(C.plaster_powder[c]);
      case 'terracotta': return res(C.fired_clay[c]);
      case 'glazed_terracotta': return res(C.glazed_tiles[c]);
      case 'shulker_box': return res(C.travel_chest[c]);
      case 'bed': return res(bedId(c, p), { oriented: true });
      case 'candle': return res(N('candle'));
      case 'candle_cake': return res(N('cake_0'));
      case 'banner': return res(N('decor_anchor_4'), { decor: { kind: 'banner', a: 4, rot: +p.rotation || 0, color: c } });
      case 'wall_banner': { const a = ANCHOR[p.facing] ?? 2; return res(N('decor_anchor_' + a), { decor: { kind: 'banner', a, color: c } }); }
    }
  }
  if (n === 'terracotta') return res(N('fired_clay'));
  // signs (all woods): decor anchors carry the text (decor.js)
  let mSign = /^(.*?)_(wall_hanging_sign|hanging_sign|wall_sign|sign)$/.exec(n);
  if (mSign) {
    const wall = mSign[2].startsWith('wall'), a = wall ? (ANCHOR[p.facing] ?? 2) : 4;
    return res(N('decor_anchor_' + a), { decor: { kind: 'sign', a, rot: +p.rotation || 0, hanging: mSign[2].includes('hanging'), item: SIGNS[mSign[1]] ?? N('sign') } });
  }
  if (n.startsWith('potted_')) return res(N('flower_pot'), { decor: { kind: 'pot', plant: n.slice(7) } });
  // wood families
  for (const w of WOOD_KEYS) {
    if (!n.includes(w)) continue;
    const W = WOOD_IDS[w], f = WOODS[w];
    const logId = W.log ?? N(f + '_log'), planks = W.planks ?? N(f + '_planks');
    if (n === w + '_planks') return res(planks);
    if (n === w + '_log' || n === w + '_stem') return res(logId);   // lying logs: mapState turns them by axis
    if (n === w + '_wood' || n === w + '_hyphae') return res(W.bark);
    if (n === 'stripped_' + w + '_log' || n === 'stripped_' + w + '_stem') return res(W.hewn);
    if (n === 'stripped_' + w + '_wood' || n === 'stripped_' + w + '_hyphae') return res(W.hewnBark);
    if (n === w + '_leaves') return res(N(f + '_leaves') ?? N('oak_leaves'));
    if (n === w + '_sapling') return res(N(f + '_sapling') ?? N('oak_sapling'));
    if (n === w + '_pressure_plate') return res(CM.plates[w] ?? N('wooden_pressure_plate'));
    if (n === w + '_button') return res(CM.buttons[w] ?? N('wooden_button'));
  }
  // copper-age variants of everyday things (1.21.9+): chest, lantern, torch, bars, chain, rod; and shelves
  const cu = /^(exposed_|weathered_|oxidized_)?(copper_chest|copper_lantern|copper_torch|copper_wall_torch|copper_bars|copper_chain|copper_golem_statue|lightning_rod)$/.exec(n);
  if (cu) return res({ copper_chest: N('chest'), copper_lantern: N('old_lantern'), copper_torch: N('torch'), copper_wall_torch: N('torch'), copper_bars: N('iron_bars'), copper_chain: N('iron_chain'), copper_golem_statue: N('copper_block'), lightning_rod: NAMED.stormRod }[cu[2]]);
  if (n.endsWith('_shelf')) return res(N('bookshelf'));
  // shapes (slab, stairs, door, trapdoor, gate, wall, fence) of every material
  for (const [suf, fn] of SHAPES) {
    if (!n.endsWith(suf)) continue;
    const mat = n.slice(0, -suf.length);
    const id = fn(familyOf(mat), p);
    if (id !== undefined && id >= 0) return res(id);
  }
  return res(NAMED.foreign, { foreign: true });
}

// ---------- items ----------
const IT = () => ({
  stick: 'stick', coal: 'coal', charcoal: 'charcoal', iron_ingot: 'iron_ingot', gold_ingot: 'gold_ingot', copper_ingot: 'copper_ingot', diamond: 'skycrystal',
  lapis_lazuli: 'azurite', quartz: 'ember_quartz', netherite_ingot: 'embersteel_ingot', netherite_scrap: 'embersteel_scrap', emerald: NEW_ITEMS.emerald, redstone: NEW_ITEMS.redstone,
  ender_eye: 'void_eye', ender_pearl: NEW_ITEMS.ender_pearl, flint: 'flint', flint_and_steel: 'flint_striker', string: 'string', feather: 'feather', arrow: 'arrow',
  spectral_arrow: 'arrow', tipped_arrow: 'tipped_arrow', bow: 'bow', bone: 'bone', leather: 'leather', wheat_seeds: 'wheat_seeds', wheat: 'wheat', bread: 'bread', apple: 'apple',
  porkchop: 'raw_meat', cooked_porkchop: 'cooked_meat', beef: 'raw_beef', cooked_beef: 'steak', chicken: 'raw_chicken', cooked_chicken: 'cooked_chicken',
  mutton: 'raw_meat', cooked_mutton: 'cooked_meat', rabbit: 'raw_rabbit', cooked_rabbit: 'cooked_rabbit', cod: 'silverfin', cooked_cod: 'cooked_silverfin',
  salmon: 'rosefin', cooked_salmon: 'cooked_rosefin', tropical_fish: 'glassfish', pufferfish: 'spinepuff', cod_bucket: 'silverfin_bucket', salmon_bucket: 'rosefin_bucket',
  tropical_fish_bucket: 'glassfish_bucket', pufferfish_bucket: 'spinepuff_bucket', bucket: 'bucket', water_bucket: 'water_bucket', lava_bucket: 'lava_bucket', milk_bucket: 'milk_bucket',
  powder_snow_bucket: 'bucket', axolotl_bucket: 'water_bucket', tadpole_bucket: 'water_bucket', golden_apple: 'golden_apple', enchanted_golden_apple: 'golden_apple',
  carrot: 'carrot', potato: 'potato', baked_potato: 'baked_potato', poisonous_potato: 'poisonous_potato', beetroot: 'beetroot', beetroot_seeds: 'beetroot_seeds',
  beetroot_soup: 'beetroot_soup', melon_slice: 'melon_slice', melon_seeds: 'melon_seeds', pumpkin_seeds: 'pumpkin_seeds', pumpkin_pie: 'pumpkin_pie',
  sweet_berries: 'bramble_berries', glow_berries: 'bramble_berries', cocoa_beans: 'cocoa_beans', cookie: 'cookie', bowl: 'bowl', mushroom_stew: 'mushroom_stew',
  rabbit_stew: 'rabbit_stew', suspicious_stew: 'mushroom_stew', dried_kelp: 'dried_kelp', golden_carrot: 'golden_carrot', bone_meal: 'bone_meal', shears: 'shears', egg: 'egg',
  lead: 'lead', fishing_rod: 'fishing_rod', sugar: 'sugar', rabbit_hide: 'rabbit_hide', rabbit_foot: 'rabbit_foot', book: 'book', paper: 'paper', enchanted_book: 'enchanted_book',
  name_tag: 'name_tag', saddle: 'saddle', glass_bottle: 'glass_flask', potion: 'potion', splash_potion: 'splash_potion', lingering_potion: 'lingering_potion',
  nether_wart: 'ember_wart', blaze_powder: 'ember_dust', blaze_rod: NEW_ITEMS.blaze_rod, ghast_tear: NEW_ITEMS.ghast_tear, magma_cream: 'gel_bead', slime_ball: NEW_ITEMS.slime_ball,
  fermented_spider_eye: 'soured_cap', spider_eye: 'soured_cap', glistering_melon_slice: 'gilded_slice', dragon_breath: 'rift_breath', glowstone_dust: 'sunshard_dust',
  nether_star: 'heart_of_dawn', elytra: 'drift_wings', totem_of_undying: 'undying_knot', phantom_membrane: NEW_ITEMS.phantom_membrane, honeycomb: 'honeycomb', honey_bottle: 'honey_bottle',
  brush: 'brush', item_frame: 'item_frame', glow_item_frame: 'item_frame', painting: 'painting', armor_stand: 'armor_stand', oak_sign: 'sign', banner: 'banner',
  music_disc_13: 'disc_hush', music_disc_cat: 'disc_coin', music_disc_blocks: 'disc_ember', music_disc_chirp: 'disc_tide', heart_of_the_sea: NEW_ITEMS.heart_of_the_sea,
  nautilus_shell: NEW_ITEMS.nautilus_shell, prismarine_shard: NEW_ITEMS.prismarine_shard, prismarine_crystals: NEW_ITEMS.prismarine_crystals, shulker_shell: NEW_ITEMS.shulker_shell,
  amethyst_shard: NEW_ITEMS.amethyst_shard, echo_shard: NEW_ITEMS.echo_shard, disc_fragment_5: 'potsherd', raw_iron: NEW_ITEMS.raw_iron, raw_gold: NEW_ITEMS.raw_gold,
  raw_copper: NEW_ITEMS.raw_copper, clay_ball: NEW_ITEMS.clay_ball, brick: NEW_ITEMS.brick, nether_brick: NEW_ITEMS.nether_brick, gunpowder: NEW_ITEMS.gunpowder,
  ink_sac: NEW_ITEMS.ink_sac, glow_ink_sac: NEW_ITEMS.glow_ink_sac, map: NEW_ITEMS.map, filled_map: NEW_ITEMS.map, compass: NEW_ITEMS.compass, clock: NEW_ITEMS.clock,
  spyglass: NEW_ITEMS.spyglass, trident: NEW_ITEMS.trident, crossbow: NEW_ITEMS.crossbow, shield: NEW_ITEMS.shield, firework_rocket: NEW_ITEMS.firework_rocket,
  experience_bottle: NEW_ITEMS.experience_bottle, writable_book: NEW_ITEMS.writable_book, written_book: NEW_ITEMS.written_book, goat_horn: NEW_ITEMS.goat_horn,
  carrot_on_a_stick: NEW_ITEMS.carrot_on_a_stick, recovery_compass: NEW_ITEMS.recovery_compass, netherite_upgrade_smithing_template: 'upgrade_template',
  minecart: 'mine_track', chest_minecart: 'chest', oak_boat: 'oak_planks', redstone_torch: NEW_ITEMS.redstone, repeater: 'glimmer_relay', comparator: 'glimmer_gauge',
  wooden_pickaxe: 'wooden_pickaxe', wooden_axe: 'wooden_axe', wooden_shovel: 'wooden_shovel', wooden_sword: 'wooden_sword', wooden_hoe: 'wooden_hoe',
});
const TOOL_TIER = { wooden: 'wooden', stone: 'stone', iron: 'iron', golden: 'golden', copper: 'copper', diamond: 'skycrystal', netherite: 'embersteel' };
const ARMOR_TIER = { leather: 'leather', chainmail: 'chain', iron: 'iron', golden: 'golden', copper: 'copper', diamond: 'skycrystal', netherite: 'embersteel', turtle: 'leather' };
let ITEM_T = null;
// classic items that now have one of ours each (section 12, parity's vehicles and mobs)
function itemOverride(n) {
  const T = {
    minecart: 'mine_cart', chest_minecart: 'chest_cart', hopper_minecart: 'funnel_cart', tnt_minecart: 'blastkeg_cart', furnace_minecart: CM.kilnCart,
    oak_boat: 'boat', oak_chest_boat: 'chest_boat', redstone_torch: 'glimmer_torch', spectral_arrow: 'glimmer_arrow', turtle_helmet: 'turtle_shell', turtle_scute: 'scute',
    armadillo_scute: CM.armadilloScute, wolf_armor: CM.houndArmor, warped_fungus_on_a_stick: 'fungus_on_a_stick', breeze_rod: 'gust_core', fire_charge: 'ember_charge',
    end_crystal: CM.riftCrystal, chorus_fruit: CM.riftFruit, popped_chorus_fruit: CM.poppedRiftFruit, spider_eye: CM.spiderEye, mutton: CM.mutton, cooked_mutton: CM.cookedMutton,
    iron_horse_armor: 'iron_barding', golden_horse_armor: 'golden_barding', diamond_horse_armor: 'skycrystal_barding', copper_nugget: CM.copperNugget, bundle: 'gathered_bundle',
    glow_item_frame: CM.glowFrame, resin_clump: CM.resinClump, resin_brick: CM.resinBrick, white_banner: 'banner',
  };
  let v = T[n];
  if (v === undefined) {
    let m;
    if ((m = /^(.*)_banner$/.exec(n)) && CM.banners[m[1]] !== undefined) v = CM.banners[m[1]];
    else if ((m = /^(.*)_bundle$/.exec(n)) && CM.bundles[m[1]] !== undefined) v = CM.bundles[m[1]];
    else if ((m = /^(.*)_hanging_sign$/.exec(n)) && CM.hangingSigns[m[1]] !== undefined) v = CM.hangingSigns[m[1]];
    else if ((m = /^(.*)_chest_(boat|raft)$/.exec(n)) && CM.chestBoats[m[1]] !== undefined) v = CM.chestBoats[m[1]];
    else if ((m = /^(.*)_(boat|raft)$/.exec(n)) && CM.boats[m[1]] !== undefined) v = CM.boats[m[1]];
    else if ((m = /^(.*)_armor_trim_smithing_template$/.exec(n)) && CM.trims[m[1]] !== undefined) v = CM.trims[m[1]];
  }
  return typeof v === 'string' ? BY_NAME[v] : v;
}
export const itemStats = { unmapped: new Map() };
// classic item name -> { id, curio } (curio: kept as a Foreign Curio with the original name on it)
export function mapItem(name) {
  init();
  if (!ITEM_T) ITEM_T = IT();
  const n = name.startsWith('minecraft:') ? name.slice(10) : name;
  const o = itemOverride(n); if (o !== undefined) return { id: o };
  let v = ITEM_T[n];
  if (typeof v === 'string') v = BY_NAME[v];
  if (v !== undefined) return { id: v };
  let m = /^(wooden|stone|iron|golden|copper|diamond|netherite)_(pickaxe|axe|shovel|sword|hoe)$/.exec(n);
  if (m) { const id = BY_NAME[TOOL_TIER[m[1]] + '_' + m[2]]; if (id !== undefined) return { id }; }
  m = /^(leather|chainmail|iron|golden|copper|diamond|netherite|turtle)_(helmet|chestplate|leggings|boots)$/.exec(n);
  if (m) { const id = BY_NAME[ARMOR_TIER[m[1]] + '_' + m[2]]; if (id !== undefined) return { id }; }
  if (n === 'turtle_helmet') return { id: BY_NAME.leather_helmet };
  m = /^(.*)_dye$/.exec(n); if (m && BY_NAME[n] !== undefined) return { id: BY_NAME[n] };
  const sw = /^(.*?)_(hanging_sign|sign)$/.exec(n);
  if (sw) return { id: SIGNS[sw[1]] ?? BY_NAME.sign };
  if (/_banner$/.test(n)) { const c = n.slice(0, -7); return { id: BY_NAME.banner, banner: { base: COLORS16.includes(c) ? c : 'white', layers: [] } }; }
  if (/_door$/.test(n)) { const F = familyOf(n.slice(0, -5)); if (F?.doorItem !== undefined) return { id: F.doorItem }; }
  if (/_boat$|_raft$|_chest_boat$|_chest_raft$/.test(n)) return { id: BY_NAME.oak_planks };
  if (/^music_disc_/.test(n)) return { id: BY_NAME.disc_hush };
  if (/_spawn_egg$|_pottery_sherd$|_armor_trim_smithing_template$|_banner_pattern$|_horse_armor$/.test(n)) {
    if (/_pottery_sherd$/.test(n)) return { id: BY_NAME.potsherd };
    if (/_armor_trim_smithing_template$/.test(n)) return { id: BY_NAME.upgrade_template };
  }
  // a block item: the block's base state (stairs facing +x, closed doors become the door item ...)
  const b = mapState(n, {});
  if (!b.foreign) {
    let id = b.id;
    const d = BLOCKS[id];
    if (d?.drop !== undefined && d.drop !== 0 && d.drop !== id && (d.hidden || d.door || d.trapdoor || d.gate)) id = d.drop;
    if (b.decor?.kind === 'sign') id = BY_NAME.sign;
    if (b.decor?.kind === 'banner') return { id: BY_NAME.banner, banner: { base: b.decor.color, layers: [] } };
    if (id === 0) return { id: NEW_ITEMS.curio, curio: true };
    return { id };
  }
  itemStats.unmapped.set(n, (itemStats.unmapped.get(n) || 0) + 1);
  return { id: NEW_ITEMS.curio, curio: true };
}
export const enchantKey = (mcName) => { const n = mcName.startsWith('minecraft:') ? mcName.slice(10) : mcName; return CLASSIC[n] || n; };
export function resetStats() { stats.states = 0; stats.unmapped.clear(); itemStats.unmapped.clear(); cache.clear(); }
