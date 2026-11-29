// Classic-style loot tables. A table has several pools; each pool rolls a number of times (rolls range),
// and each roll picks one weighted entry (or the empty entry) and a count range. Entries can carry
// conditions (biome group, depth, distance from spawn, story flags) and modifiers (worn: a used tool,
// ench: an enchanted book roll). Modelled on the genre's tables (village houses per biome, dungeon,
// mineshaft, stronghold corridor/library, desert and jungle temples, shipwreck supply/treasure/map,
// ruined portal, bastion, end city) under our own names, plus the story items.
//
// entry: [item, weight, min, max, opts?]   opts: { when(ctx) -> bool, worn: true }
// ctx: { group (biome group), y, dist, flags (story), kind, living }
import { BY_NAME as B, ITEMS } from '../blocks.js';
import { mulberry, hash3 } from '../noise.js';
import { CLASSIC } from '../balance.js';

const deep = c => c.y < 40, far = c => c.dist > 1500, near = c => c.dist < 800;
const g = (...gs) => c => gs.includes(c.group);
const P = (rolls, entries, empty = 0) => ({ rolls, entries, empty });

const SEEDS = [['wheat_seeds', 4, 2, 6], ['beetroot_seeds', 2, 2, 5], ['pumpkin_seeds', 1, 1, 3], ['melon_seeds', 1, 1, 3], ['cabbage_seeds', 1, 1, 3], ['tomato_seeds', 1, 1, 3]];
const DYES = ['white', 'light_gray', 'gray', 'black', 'brown', 'red', 'orange', 'yellow', 'lime', 'green', 'cyan', 'light_blue', 'blue', 'purple', 'magenta', 'pink'].map(c => [c + '_dye', 1, 1, 3]);
const DISCS = [['disc_hush', 1, 1, 1], ['disc_coin', 1, 1, 1], ['disc_ember', 1, 1, 1], ['disc_tide', 1, 1, 1]];
const SAPLINGS = [['oak_sapling', 3, 1, 2], ['birch_sapling', 2, 1, 2], ['pine_sapling', 2, 1, 2], ['amberwood_sapling', 1, 1, 2], ['cherry_sapling', 1, 1, 1], ['maple_sapling', 1, 1, 1]];
const W = (name, w) => [name, w, 1, 1, { worn: true }];

export const TABLES = {
  // a relic place's cache (structgen/relics.js): the relics (src/content/relics.js) among the leavings of the dead
  relic: [
    P([1, 2], [['pilgrim_ash', 6, 1, 3], ['mourning_bell', 1.5, 1, 1], ['eclipse_lens', 1, 1, 1], ['thorn_circlet', 1, 1, 1], ['saints_knucklebone', 1, 1, 1]], 3),
    P([2, 4], [['candle', 3, 1, 3], ['bone', 4, 1, 4], ['old_coin', 4, 1, 6], ['faded_letter', 1, 1, 1], ['keeper_token', 1, 1, 1]]),
  ],
  // the hoard of an evil host that took a castle or a ruin (evil.js): dark arms and armour (darkened by structures.js
  // evilLoot with a shadow-tempered essence), elixirs of death, the overlord's gold; stronger far out (c.dist)
  evil_hoard: [
    P([2, 4], [['iron_sword', 6, 1, 1], ['iron_axe', 4, 1, 1], ['iron_chestplate', 4, 1, 1], ['iron_helmet', 4, 1, 1], ['chain_chestplate', 4, 1, 1], ['crossbow', 3, 1, 1],
      ['embersteel_sword', 3, 1, 1, { when: c => c.dist > 1500 }], ['embersteel_chestplate', 2, 1, 1, { when: c => c.dist > 1500 }], ['embersteel_helmet', 2, 1, 1, { when: c => c.dist > 1500 }],
      ['skycrystal_sword', 1.5, 1, 1, { when: c => c.dist > 3500 }], ['skycrystal_chestplate', 1, 1, 1, { when: c => c.dist > 3500 }], ['elixir_death', 4, 1, 2], ['potion', 2, 1, 2]]),
    P([1, 3], [['gold_ingot', 6, 2, 7], ['old_coin', 6, 4, 14], ['bone', 4, 2, 6], ['enchanted_book', 1.5, 1, 1, { when: c => c.dist > 1200 }], ['golden_apple', 0.8, 1, 1, { when: c => c.dist > 2000 }]]),
  ],
  // what plunderers leave in a looted ruin: junk, broken things
  plundered: [P([0, 2], [['bone', 4, 1, 3], ['string', 3, 1, 2], ['kitchen_slush', 2, 1, 1], ['bowl', 3, 1, 1], ['stick', 4, 1, 3], ['flint', 2, 1, 1], ['leather_boots', 1, 1, 1, { worn: true }], ['stone_sword', 1, 1, 1, { worn: true }], ['old_coin', 1, 1, 2]], 3)],
  // ---- villages: one house table with biome conditions (plains, desert, taiga, savanna, snowy) ----
  house: [
    P([2, 6], [['bread', 6, 1, 4], ['apple', 5, 1, 4], ['wheat', 4, 2, 6], ...SEEDS, ['potato', 3, 1, 5], ['carrot', 3, 1, 5], ['beetroot', 2, 1, 4], ['cooked_meat', 2, 1, 3], ['raw_chicken', 2, 1, 2],
      ['torch', 3, 1, 4], ['string', 2, 1, 3], ['feather', 2, 1, 3], ['leather', 2, 1, 2], ['bowl', 2, 1, 2], ['paper', 2, 1, 4], ['book', 1, 1, 1],
      ['cactus', 3, 1, 4, { when: g('desert') }], ['withered_shrub', 2, 1, 2, { when: g('desert') }], ['sand', 2, 2, 6, { when: g('desert') }],
      ['pine_log', 3, 1, 5, { when: g('north') }], ['snowball', 3, 2, 8, { when: g('north') }], ['bramble_berries', 4, 1, 7, { when: g('north', 'temperate') }],
      ['amberwood_log', 3, 1, 4, { when: g('savanna') }], ['amberwood_sapling', 2, 1, 2, { when: g('savanna') }], ['oak_sapling', 2, 1, 2, { when: g('temperate', 'birch') }],
      ...DYES.map(d => [d[0], 0.4, 1, 2]), ['candle', 1, 1, 3], ['old_coin', 1, 1, 3], ['faded_letter', 1, 1, 1]], 2),
  ],
  bedroom: [P([1, 4], [['book', 4, 1, 2], ['paper', 3, 1, 4], ['candle', 3, 1, 3], ['string', 2, 1, 3], ['white_wool', 2, 1, 3], ['old_coin', 3, 1, 5], ['faded_letter', 2, 1, 1], ['gold_ingot', 1, 1, 2],
    ['leather_helmet', 1, 1, 1, { worn: true }], ['leather_boots', 1, 1, 1, { worn: true }], ['flower_pot', 1, 1, 1], ['painting', 1, 1, 1], ['name_tag', 0.3, 1, 1], ...DYES.map(d => [d[0], 0.3, 1, 2])], 1)],
  kitchen: [P([2, 6], [['bread', 6, 1, 4], ['wheat', 4, 2, 6], ['potato', 4, 1, 5], ['carrot', 4, 1, 5], ['beetroot', 2, 1, 4], ['onion', 2, 1, 3], ['tomato', 2, 1, 3], ['cabbage', 2, 1, 2], ['egg', 3, 1, 4],
    ['sugar', 2, 1, 3], ['bowl', 3, 1, 3], ['milk_bucket', 1, 1, 1], ['raw_beef', 2, 1, 3], ['bacon', 2, 1, 3], ['dough', 1, 1, 2], ['wooden_spoon', 1, 1, 1], ['skillet', 0.5, 1, 1], ['flint_knife', 1, 1, 1], ['cookie', 1, 2, 6], ['pumpkin_pie', 1, 1, 2]], 1)],
  store: [P([2, 5], [['coal', 6, 2, 8], ['charcoal', 2, 1, 4], ['wheat', 4, 2, 8], ['straw', 3, 2, 6], ['string', 3, 1, 4], ['torch', 4, 2, 8], ['flint', 3, 1, 3], ['leather', 2, 1, 3], ['stick', 3, 2, 8],
    ['oak_planks', 2, 2, 8], ['bucket', 1, 1, 1], ['shears', 1, 1, 1], ['lead', 1, 1, 1], ['bone_meal', 2, 1, 4], ...SEEDS, ...SAPLINGS.map(s => [s[0], 0.5, 1, 2]), ['iron_ingot', 1, 1, 2], ['copper_ingot', 1, 1, 3]], 2)],
  cellar: [P([2, 5], [['potato', 5, 2, 6], ['carrot', 5, 2, 6], ['apple', 4, 2, 5], ['beetroot', 3, 1, 4], ['onion', 2, 1, 4], ['pumpkin', 1, 1, 1], ['melon_slice', 2, 1, 4], ['coal', 3, 1, 5], ['glass_flask', 1, 1, 2], ['honey_bottle', 1, 1, 1], ['dried_kelp', 1, 1, 4], ['smoked_ham', 0.5, 1, 1]], 2)],
  smithy: [ // the classic weaponsmith/toolsmith chests
    P([3, 6], [['iron_ingot', 6, 1, 4], ['coal', 5, 1, 4], ['gold_ingot', 2, 1, 2], ['bread', 2, 1, 3], ['apple', 2, 1, 3], ['flint', 2, 1, 3], ['iron_pickaxe', 2, 1, 1], ['iron_axe', 1, 1, 1], ['iron_shovel', 1, 1, 1],
      ['iron_sword', 2, 1, 1], ['iron_helmet', 1, 1, 1], ['iron_chestplate', 1, 1, 1], ['iron_leggings', 1, 1, 1], ['iron_boots', 1, 1, 1], ['stone_pickaxe', 2, 1, 1], ['stone_axe', 2, 1, 1], ['skycrystal', 0.4, 1, 2], ['obsidian', 1, 1, 3], ['oak_sapling', 1, 1, 2], ['saddle', 0.5, 1, 1], ['copper_ingot', 2, 1, 4]], 1),
  ],
  armoury: [ // stronghold corridor style
    P([2, 4], [['iron_sword', 3, 1, 1, { worn: true }], ['bow', 3, 1, 1, { worn: true }], ['arrow', 5, 4, 16], ['iron_helmet', 2, 1, 1], ['iron_chestplate', 1, 1, 1], ['iron_leggings', 1, 1, 1], ['iron_boots', 2, 1, 1],
      ['chain_helmet', 2, 1, 1], ['chain_chestplate', 1, 1, 1], ['shield', 2, 1, 1], ['mace', 0.3, 1, 1], ['iron_ingot', 4, 1, 4], ['flint', 2, 1, 3], ['golden_sword', 0.5, 1, 1], ['enchanted_book', 0.5, 1, 1, { when: far }], ['raider_pennant', 0.5, 1, 1], ['banner', 1, 1, 1]], 1),
  ],
  barracks: [P([2, 5], [['bread', 5, 1, 4], ['cooked_meat', 3, 1, 3], ['arrow', 4, 2, 10], ['leather', 3, 1, 3], ['string', 3, 1, 3], ['torch', 3, 2, 6], ['old_coin', 3, 1, 5], ['stone_sword', 2, 1, 1, { worn: true }],
    ['leather_chestplate', 2, 1, 1, { worn: true }], ['chain_boots', 1, 1, 1, { worn: true }], ['bowl', 1, 1, 2], ['flint', 2, 1, 2], ['iron_ingot', 1, 1, 2], ['faded_letter', 1, 1, 1]], 2)],
  library: [ // stronghold library style
    P([2, 5], [['book', 10, 1, 3], ['paper', 8, 2, 7], ['drawn_chart', 2, 1, 1], ['wild_chart', 1, 1, 1], ['enchanted_book', 2, 1, 1, { when: c => c.dist > 900 || deep(c) }], ['faded_letter', 3, 1, 2], ['candle', 3, 1, 3], ['lens_shard', 1, 1, 1], ['glass_flask', 1, 1, 2]], 1),
  ],
  cell: [P([1, 3], [['bone', 8, 1, 4], ['string', 4, 1, 3], ['kitchen_slush', 3, 1, 2], ['bowl', 2, 1, 1], ['old_coin', 2, 1, 2], ['faded_letter', 2, 1, 1], ['straw', 2, 1, 3], ['flint', 1, 1, 1], ['tarnished_key', 0.3, 1, 1]], 4)],
  crypt: [P([1, 4], [['bone', 8, 2, 6], ['old_coin', 5, 2, 8], ['candle', 4, 1, 4], ['gold_ingot', 2, 1, 3], ['potsherd', 2, 1, 2], ['book', 2, 1, 1], ['keeper_token', 1, 1, 1], ['golden_apple', 0.4, 1, 1], ['enchanted_book', 0.6, 1, 1], ['iron_sword', 1, 1, 1, { worn: true }], ['chain_helmet', 0.6, 1, 1, { worn: true }]], 2)],
  treasury: [
    P([2, 4], [['gold_ingot', 8, 2, 7], ['old_coin', 8, 4, 16], ['iron_ingot', 5, 2, 6], ['skycrystal', 2, 1, 3], ['gold_block', 1, 1, 1], ['golden_apple', 1.5, 1, 1], ['enchanted_book', 2, 1, 1], ['tarnished_key', 1, 1, 1], ['golden_helmet', 1, 1, 1], ['golden_sword', 1, 1, 1], ['name_tag', 1, 1, 1], ['saddle', 1, 1, 1]]),
    P([0, 1], [...DISCS, ['heart_of_dawn', 0.05, 1, 1, { when: far }], ['undying_knot', 0.2, 1, 1, { when: far }]], 6),
  ],
  // mine and dungeon: the classic tables exactly (src/balance.js CLASSIC.loot), our names
  mine: 'classic:mine',
  dungeon: 'classic:dungeon',
  dungeon_room: 'classic:dungeon',
  tomb: [ // desert temple
    P([2, 4], [['skycrystal', 5, 1, 3], ['iron_ingot', 15, 1, 5], ['gold_ingot', 15, 2, 7], ['old_coin', 15, 2, 8], ['bone', 25, 4, 6], ['kitchen_slush', 16, 3, 7], ['saddle', 20, 1, 1], ['golden_apple', 20, 1, 1], ['enchanted_book', 20, 1, 1], ['potsherd', 6, 1, 2], ['trim_keeper', 2, 1, 1]]),
    P([4, 4], [['bone', 10, 1, 8], ['string', 10, 1, 8], ['sand', 10, 1, 8], ['blastkeg', 10, 1, 2]]),
  ],
  jungle_shrine: [P([2, 6], [['skycrystal', 3, 1, 3], ['iron_ingot', 10, 1, 5], ['gold_ingot', 15, 2, 7], ['bamboo', 15, 1, 3], ['old_coin', 10, 1, 6], ['bone', 20, 4, 6], ['kitchen_slush', 16, 3, 7], ['saddle', 3, 1, 1], ['enchanted_book', 1, 1, 1], ['arrow', 8, 2, 8], ['lens_shard', 2, 1, 1]])],
  shipwreck: [ // supply + treasure + map
    P([3, 7], [['paper', 8, 1, 12], ['potato', 7, 2, 6], ['poisonous_potato', 7, 2, 6], ['carrot', 7, 4, 8], ['wheat', 7, 8, 21], ['coal', 6, 2, 8], ['kitchen_slush', 5, 5, 24], ['pumpkin', 2, 1, 3], ['dried_kelp', 4, 2, 10], ['leather_chestplate', 3, 1, 1, { worn: true }], ['leather_helmet', 3, 1, 1, { worn: true }], ['blastkeg', 3, 1, 2], ['tide_chart', 1, 1, 1]]),
    P([2, 5], [['iron_ingot', 90, 1, 5], ['gold_ingot', 10, 1, 5], ['skycrystal', 5, 1, 1], ['old_coin', 30, 2, 10], ['tide_scale', 4, 1, 1], ['trim_tide', 1, 1, 1], ['faded_letter', 5, 1, 1]], 30),
  ],
  waystone: [P([3, 6], [['bread', 5, 1, 3], ['apple', 5, 1, 3], ['torch', 5, 2, 8], ['wheat_seeds', 3, 2, 5], ['stick', 3, 2, 6], ['oak_planks', 3, 2, 6], ['stone_pickaxe', 2, 1, 1, { worn: true }], ['stone_axe', 2, 1, 1, { worn: true }], ['wooden_hoe', 1, 1, 1], ['coal', 2, 1, 4], ['oak_sapling', 2, 1, 2], ['cooked_meat', 2, 1, 2]])],
  ruin: [P([1, 4], [['torch', 4, 1, 4], ['bone', 4, 1, 4], ['old_coin', 5, 1, 5], ['keeper_token', 1, 1, 1], ['lens_shard', 1, 1, 1], ['iron_ingot', 2, 1, 2], ['book', 2, 1, 1], ['potsherd', 2, 1, 1], ['candle', 2, 1, 3], ['faded_letter', 2, 1, 1],
    ['stone_sword', 1, 1, 1, { worn: true }], ['flint', 2, 1, 2], ['gold_ingot', 1, 1, 2], ['enchanted_book', 0.3, 1, 1, { when: far }]], 2)],
  ruined_gate: [ // ruined portal
    P([4, 8], [['obsidian', 40, 1, 2], ['flint', 40, 1, 4], ['flint_striker', 40, 1, 1], ['ember_quartz', 40, 2, 6], ['golden_apple', 15, 1, 1], ['gold_ingot', 15, 2, 8], ['golden_sword', 15, 1, 1], ['golden_axe', 15, 1, 1], ['golden_helmet', 15, 1, 1], ['golden_boots', 15, 1, 1], ['golden_carrot', 15, 4, 12], ['gold_block', 1, 1, 2], ['gilded_slice', 5, 4, 12], ['ember_dust', 40, 1, 2], ['golden_pickaxe', 15, 1, 1], ['golden_shovel', 15, 1, 1], ['golden_hoe', 15, 1, 1], ['golden_leggings', 15, 1, 1], ['golden_chestplate', 15, 1, 1], ['light_weighted_pressure_plate', 5, 1, 1]]),   // classic ruined-portal weights
  ],
  ember_gate: 'ruined_gate',
  // classic shipwreck chests
  shipwreck_supply: [P([3, 10], [['paper', 8, 1, 12], ['potato', 7, 2, 6], ['poisonous_potato', 7, 2, 6], ['carrot', 7, 4, 8], ['wheat', 7, 8, 21], ['coal', 6, 2, 8], ['kitchen_slush', 5, 5, 24], ['pumpkin', 2, 1, 3], ['bamboo', 2, 1, 3], ['blast_powder', 3, 1, 5], ['blastkeg', 1, 1, 2], ['leather_helmet', 3, 1, 1], ['leather_chestplate', 3, 1, 1], ['leather_leggings', 3, 1, 1], ['leather_boots', 3, 1, 1], ['dried_kelp', 4, 2, 10]])],
  shipwreck_map: [P([1, 1], [['tide_chart', 1, 1, 1]]), P([3, 3], [['paper', 20, 1, 10], ['feather', 10, 1, 5], ['book', 5, 1, 5], ['drawn_chart', 10, 1, 1], ['faded_letter', 5, 1, 1]])],
  shipwreck_treasure: [P([3, 6], [['iron_ingot', 90, 1, 5], ['gold_ingot', 10, 1, 5], ['verdant_gem', 40, 1, 5], ['skycrystal', 5, 1, 1], ['old_coin', 30, 2, 10]]), P([2, 5], [['old_coin', 50, 1, 10], ['azurite', 20, 1, 10], ['tide_scale', 5, 1, 1]])],
  // classic ocean ruins (big / small) and buried treasure
  ocean_ruin_big: [P([2, 8], [['coal', 10, 1, 4], ['wheat', 10, 2, 3], ['gold_ingot', 10, 1, 3], ['verdant_gem', 10, 1, 1], ['golden_apple', 5, 1, 1], ['leather_chestplate', 1, 1, 1], ['golden_helmet', 1, 1, 1], ['fishing_rod', 5, 1, 1], ['enchanted_book', 5, 1, 1], ['tide_chart', 10, 1, 1]])],
  ocean_ruin_small: [P([2, 8], [['coal', 10, 1, 4], ['stone_axe', 2, 1, 1], ['kitchen_slush', 5, 1, 1], ['verdant_gem', 1, 1, 1], ['wheat', 10, 2, 3], ['gold_ingot', 5, 1, 3], ['tide_chart', 5, 1, 1]])],
  buried_treasure: [
    P([1, 1], [['heart_of_dawn', 1, 1, 1]]),
    P([5, 8], [['iron_ingot', 20, 1, 4], ['gold_ingot', 10, 1, 4], ['blastkeg', 5, 1, 2]]),
    P([1, 3], [['verdant_gem', 5, 4, 8], ['skycrystal', 5, 1, 2], ['tide_scale', 5, 1, 5]]),
    P([0, 1], [['leather_chestplate', 1, 1, 1], ['iron_sword', 1, 1, 1]]),
    P([2, 2], [['cooked_silverfin', 1, 2, 4], ['potion', 1, 1, 1]]),
  ],
  bastion: [
    P([1, 1], [['embersteel_ingot', 5, 1, 1], ['upgrade_template', 6, 1, 1], ['embersteel_scrap', 10, 1, 2], ['gold_block', 10, 1, 1], ['ember_sigil', 5, 1, 1], ['trim_ember', 4, 1, 1]]),
    P([2, 4], [['gold_ingot', 10, 3, 9], ['ember_quartz', 10, 4, 10], ['ember_core', 6, 1, 3], ['golden_carrot', 8, 3, 8], ['ember_wart', 8, 2, 6], ['obsidian', 6, 2, 5], ['golden_apple', 2, 1, 1], ['cinder_pork', 6, 2, 5], ['arrow', 6, 5, 16], ['golden_sword', 4, 1, 1]]),
  ],
  // the four bastion remnants (realm_bastion.js), each its classic table under our names: the Warrens (bastion_other), the Boar Pens
  // (hoglin stables), the Gilded Vault (treasure), the Gilded Span (bridge)
  bastion_other: [
    P([1, 1], [['embersteel_scrap', 8, 1, 1], ['upgrade_template', 6, 1, 1], ['ember_sigil', 4, 1, 1], ['disc_hush', 5, 1, 1], ['golden_carrot', 10, 6, 17], ['golden_apple', 10, 1, 1], ['enchanted_book', 10, 1, 1], ['golden_sword', 15, 1, 1], ['golden_chestplate', 15, 1, 1], ['golden_helmet', 15, 1, 1], ['golden_leggings', 15, 1, 1], ['golden_boots', 15, 1, 1], ['golden_axe', 15, 1, 1]]),
    P([2, 4], [['cinder_pork', 8, 2, 5], ['gold_ingot', 8, 1, 6], ['iron_ingot', 8, 1, 6], ['gold_block', 8, 1, 1], ['iron_block', 8, 1, 1], ['ember_core', 8, 1, 3], ['obsidian', 8, 2, 4], ['ember_wart', 8, 2, 6], ['gold_nugget', 8, 2, 8], ['arrow', 8, 5, 17], ['string', 8, 1, 6], ['crossbow', 6, 1, 1], ['iron_sword', 6, 1, 1], ['gilded_ashen_bricks', 8, 1, 5], ['ashen_bricks', 8, 1, 5]]),
  ],
  bastion_hoglin_stable: [
    P([1, 1], [['skycrystal_shovel', 12, 1, 1], ['skycrystal_pickaxe', 12, 1, 1], ['embersteel_scrap', 12, 1, 1], ['upgrade_template', 6, 1, 1], ['saddle', 12, 1, 1], ['gold_block', 12, 2, 4], ['golden_axe', 12, 1, 1], ['golden_helmet', 12, 1, 1], ['golden_leggings', 12, 1, 1], ['golden_boots', 12, 1, 1], ['golden_chestplate', 12, 1, 1], ['golden_sword', 12, 1, 1], ['ember_fungus', 12, 3, 7]]),
    P([3, 4], [['ember_fungus', 10, 3, 7], ['cinder_pork', 10, 2, 5], ['gold_nugget', 10, 2, 8], ['leather', 10, 1, 3], ['arrow', 10, 5, 17], ['string', 10, 3, 8], ['obsidian', 10, 2, 4], ['gold_ingot', 10, 2, 5], ['gilded_ashen_bricks', 10, 1, 5], ['ashen_bricks', 10, 1, 5], ['soul_silt', 10, 2, 7], ['cinderstone', 10, 2, 7], ['magma_rock', 10, 2, 7]]),
  ],
  bastion_treasure: [
    P([3, 3], [['embersteel_ingot', 15, 1, 1], ['upgrade_template', 10, 1, 1], ['skycrystal_sword', 6, 1, 1], ['skycrystal_chestplate', 6, 1, 1], ['skycrystal_helmet', 6, 1, 1], ['skycrystal_leggings', 6, 1, 1], ['skycrystal_boots', 6, 1, 1], ['skycrystal', 5, 2, 6], ['embersteel_scrap', 8, 1, 2], ['enchanted_golden_apple', 2, 1, 1], ['ember_sigil', 4, 1, 1], ['trim_ember', 3, 1, 1]]),
    P([3, 4], [['ember_core', 10, 1, 3], ['gold_block', 10, 2, 5], ['gold_ingot', 10, 3, 9], ['gold_nugget', 10, 4, 12], ['iron_block', 10, 1, 3], ['iron_ingot', 10, 3, 9], ['obsidian', 10, 3, 5], ['ember_quartz', 10, 8, 23], ['gilded_ashen_bricks', 10, 5, 15], ['magma_rock', 10, 2, 7]]),
  ],
  bastion_bridge: [
    P([1, 1], [['lodestone', 10, 1, 1], ['upgrade_template', 4, 1, 1], ['embersteel_scrap', 6, 1, 1]]),
    P([1, 2], [['gold_block', 6, 1, 1], ['golden_carrot', 6, 6, 17], ['golden_apple', 6, 1, 1], ['crossbow', 6, 1, 1], ['golden_sword', 6, 1, 1], ['golden_chestplate', 6, 1, 1], ['golden_helmet', 6, 1, 1], ['golden_leggings', 6, 1, 1], ['golden_boots', 6, 1, 1], ['golden_axe', 6, 1, 1]]),
    P([2, 4], [['string', 6, 1, 6], ['leather', 6, 1, 3], ['arrow', 6, 5, 17], ['iron_ingot', 6, 1, 6], ['gold_ingot', 6, 1, 6], ['iron_nugget', 6, 2, 6], ['gold_nugget', 6, 2, 6], ['gilded_ashen_bricks', 6, 1, 5], ['obsidian', 6, 2, 4]]),
  ],
  ember_hall: [P([2, 4], [['ember_sigil', 1, 1, 1], ['gold_ingot', 6, 1, 3], ['ember_quartz', 8, 2, 6], ['obsidian', 3, 1, 2], ['iron_ingot', 5, 1, 4], ['sunshard_dust', 4, 1, 3], ['trim_ember', 1, 1, 1], ['golden_sword', 2, 1, 1], ['saddle', 2, 1, 1], ['ember_wart', 4, 2, 5], ['golden_chestplate', 1, 1, 1]])],
  void_city: [ // end city
    P([2, 6], [['skycrystal', 5, 2, 7], ['iron_ingot', 10, 4, 8], ['gold_ingot', 15, 2, 7], ['old_coin', 5, 2, 8], ['saddle', 3, 1, 1], ['void_eye', 3, 1, 1], ['lens_shard', 4, 1, 2], ['skycrystal_sword', 3, 1, 1], ['skycrystal_helmet', 3, 1, 1], ['iron_chestplate', 3, 1, 1], ['enchanted_book', 3, 1, 1], ['keeper_token', 2, 1, 1]]),
  ],
  void_ship: [P([1, 3], [['drift_wings', 1, 1, 1], ['skycrystal', 4, 1, 3], ['void_eye', 3, 1, 1], ['golden_apple', 2, 1, 1], ['enchanted_book', 2, 1, 1]])],
  citadel: [P([2, 5], [['tide_scale', 8, 1, 4], ['gold_ingot', 8, 2, 6], ['skycrystal', 3, 1, 2], ['lens_shard', 3, 1, 2], ['golden_apple', 2, 1, 1], ['trim_tide', 1, 1, 1], ['tide_fork', 1, 1, 1], ['spiral_shell', 4, 1, 3], ['dried_kelp', 4, 2, 8]])],
  vault: [P([2, 5], [['skycrystal', 4, 1, 3], ['gold_ingot', 6, 2, 6], ['lens_shard', 4, 1, 2], ['keeper_token', 3, 1, 1], ['tarnished_key', 3, 1, 1], ['golden_apple', 2, 1, 1], ['book', 4, 1, 2], ['trim_vault', 1, 1, 1], ['enchanted_book', 2, 1, 1], ...DISCS.map(d => [d[0], 1, 1, 1])])],
  watchtower: [P([2, 5], [['arrow', 8, 4, 12], ['bow', 3, 1, 1, { worn: true }], ['torch', 6, 2, 8], ['bread', 5, 1, 3], ['iron_ingot', 3, 1, 3], ['flint', 4, 1, 3], ['cooked_meat', 3, 1, 3], ['wild_chart', 1, 1, 1], ['banner', 1, 1, 1], ['leather_boots', 2, 1, 1, { worn: true }]], 1)],
  hermit_hut: [P([2, 5], [['red_mushroom', 5, 1, 4], ['brown_mushroom', 5, 1, 4], ['spore_sac', 3, 1, 3], ['book', 3, 1, 2], ['glowcap', 3, 1, 3], ['faded_letter', 2, 1, 1], ['glass_flask', 3, 1, 3], ['potion', 2, 1, 1], ['ember_wart', 1, 1, 2], ['sugar', 2, 1, 3], ['soured_cap', 2, 1, 2]], 1)],
  snow_dome: [P([2, 5], [['bread', 5, 1, 3], ['coal', 6, 2, 6], ['leather', 4, 1, 4], ['golden_apple', 1, 1, 1], ['book', 2, 1, 1], ['faded_letter', 2, 1, 1], ['snowball', 4, 2, 8], ['rabbit_hide', 3, 1, 3], ['cooked_rabbit', 3, 1, 3], ['leather_boots', 2, 1, 1, { worn: true }], ['potion', 1, 1, 1]], 1)],
  raider_camp: [P([2, 5], [['arrow', 8, 4, 16], ['bow', 3, 1, 1], ['iron_ingot', 4, 1, 3], ['bread', 4, 1, 4], ['raw_meat', 4, 1, 4], ['old_coin', 4, 2, 6], ['iron_sword', 2, 1, 1], ['raider_pennant', 2, 1, 1], ['wheat', 4, 3, 7], ['carrot', 3, 3, 5], ['potato', 3, 2, 5], ['string', 3, 1, 4], ['enchanted_book', 0.5, 1, 1]], 1)],
  siege_camp: [P([2, 5], [['arrow', 8, 4, 16], ['bread', 5, 1, 4], ['iron_ingot', 3, 1, 3], ['old_coin', 4, 2, 6], ['iron_sword', 2, 1, 1, { worn: true }], ['bow', 2, 1, 1, { worn: true }], ['leather', 3, 1, 3], ['string', 3, 1, 3], ['flint', 3, 1, 4], ['banner', 1, 1, 1], ['wild_chart', 1, 1, 1], ['chain_helmet', 1, 1, 1, { worn: true }]], 1)],
  battlefield: [P([1, 4], [['arrow', 8, 2, 10], ['bone', 6, 2, 6], ['iron_ingot', 2, 1, 2], ['old_coin', 4, 1, 4], ['iron_sword', 2, 1, 1, { worn: true }], ['chain_chestplate', 1, 1, 1, { worn: true }], ['shield', 1, 1, 1, { worn: true }], ['raider_pennant', 1, 1, 1], ['banner', 1, 1, 1]], 2)],
  plague_pit: [P([1, 3], [['bone', 10, 2, 8], ['old_coin', 4, 1, 3], ['faded_letter', 3, 1, 1], ['candle', 2, 1, 2], ['kitchen_slush', 3, 1, 3], ['white_wool', 1, 1, 2]], 3)],
  sanctum: [P([2, 5], [['void_eye', 3, 1, 2], ['book', 5, 1, 3], ['skycrystal', 3, 1, 2], ['lens_shard', 3, 1, 2], ['keeper_token', 3, 1, 1], ['golden_apple', 2, 1, 1], ['iron_ingot', 4, 2, 5], ['trim_dusk', 1, 1, 1], ['enchanted_book', 3, 1, 1], ['drawn_chart', 1, 1, 1]])],
  deep_city: [P([2, 5], [['hush_echo', 4, 1, 3], ['skycrystal', 4, 1, 3], ['golden_apple', 3, 1, 2], ['lens_shard', 3, 1, 2], ['book', 3, 1, 2], ['skycrystal_pickaxe', 1, 1, 1], ['tarnished_key', 2, 1, 1], ['trim_hush', 1, 1, 1], ['disc_hush', 1, 1, 1], ['disc_coin', 1, 1, 1], ['enchanted_book', 3, 1, 1], ['candle', 3, 2, 5], ['skycrystal_leggings', 1, 1, 1]])],
  trail_ruin: [P([1, 3], [['potsherd', 5, 1, 3], ['old_coin', 4, 1, 3], ['keeper_token', 1, 1, 1], ['faded_letter', 2, 1, 1], ['lens_shard', 1, 1, 1], ['candle', 2, 1, 2], ['brush', 1, 1, 1]], 1)],
  desert_ruin: [P([2, 4], [['bone', 5, 2, 5], ['gold_ingot', 4, 1, 3], ['old_coin', 5, 2, 6], ['keeper_token', 1, 1, 1], ['azurite', 3, 2, 5], ['sunshard_dust', 2, 1, 3], ['trim_keeper', 1, 1, 1], ['sand', 3, 2, 6], ['potsherd', 3, 1, 2], ['kitchen_slush', 3, 1, 4]], 1)],
  jungle_ruin: [P([2, 4], [['bone', 4, 1, 4], ['old_coin', 4, 1, 4], ['lens_shard', 1, 1, 1], ['gold_ingot', 2, 1, 2], ['apple', 3, 1, 3], ['keeper_token', 1, 1, 1], ['cocoa_beans', 3, 1, 4], ['bamboo', 3, 1, 4], ['arrow', 2, 2, 6]], 1)],
  sunken: [P([2, 4], [['old_coin', 6, 2, 6], ['lens_shard', 2, 1, 1], ['iron_ingot', 3, 1, 3], ['keeper_token', 1, 1, 1], ['gold_ingot', 2, 1, 2], ['tide_scale', 1, 1, 1], ['spiral_shell', 3, 1, 2], ['dried_kelp', 3, 1, 5], ['tide_chart', 1, 1, 1]], 1)],
  manor: [P([2, 5], [['book', 4, 1, 3], ['gold_ingot', 4, 1, 4], ['skycrystal', 1, 1, 2], ['golden_apple', 1, 1, 1], ['iron_ingot', 4, 1, 4], ['old_coin', 5, 2, 8], ['tarnished_key', 1, 1, 1], ['bow', 1, 1, 1], ['trim_dusk', 0.5, 1, 1], ['candle', 3, 1, 4], ['painting', 1, 1, 1], ['enchanted_book', 1, 1, 1], ['name_tag', 1, 1, 1], ...DISCS.map(d => [d[0], 0.4, 1, 1])], 1)],
  castle: [P([2, 5], [['iron_ingot', 5, 1, 4], ['gold_ingot', 3, 1, 3], ['old_coin', 5, 2, 8], ['arrow', 4, 4, 12], ['bread', 4, 1, 3], ['book', 2, 1, 1], ['iron_sword', 2, 1, 1, { worn: true }], ['golden_apple', 0.5, 1, 1], ['banner', 1, 1, 1], ['shield', 1, 1, 1]], 1)],
  homestead: 'house', village_ruin: 'house', settlement: 'house', burned_farmstead: [P([1, 3], [['charcoal', 6, 1, 4], ['bone', 3, 1, 3], ['old_coin', 2, 1, 2], ['faded_letter', 2, 1, 1], ['kitchen_slush', 3, 1, 2], ['wheat_seeds', 2, 1, 3], ['iron_hoe', 1, 1, 1, { worn: true }]], 3)],
  // anything with no better home: a small mixed cache (never the ruin pool by default)
  cache: [P([2, 5], [['bread', 4, 1, 3], ['torch', 4, 2, 6], ['coal', 4, 1, 5], ['string', 3, 1, 3], ['stick', 3, 2, 5], ['flint', 2, 1, 2], ['leather', 2, 1, 2], ['iron_ingot', 1, 1, 2], ['old_coin', 2, 1, 3], ['apple', 3, 1, 3], ...SEEDS.map(s => [s[0], 1, 1, 3])], 1)],
};
// rooms of a kind that roll the kind's flavour on top of the room (villages: biome conditions already)
export const ROOM_ALIAS = { cottage: 'house', shop: 'house', stable: 'store', ritual: 'crypt', guard: 'barracks', spawner: 'dungeon', 'scene:forge': 'smithy' };
const fromClassic = (name) => (CLASSIC.loot?.[name] || []).map(p => P(p.rolls, p.e.map(([n, w, lo = 1, hi = 1]) => [n, w, lo, hi]), p.empty || 0));
// classic-analogue places roll their classic table exactly (no story core, no weathering): exact balancing
export const CLASSIC_KINDS = new Set(['evil_hoard', 'plundered', 'mine', 'dungeon', 'tomb', 'jungle_shrine', 'shipwreck', 'ruined_gate', 'bastion', 'bastion_other', 'bastion_hoglin_stable', 'bastion_treasure', 'bastion_bridge', 'void_city', 'void_ship', 'citadel', 'ember_gate', 'ocean_ruin', 'buried_treasure', 'dungeon_room']);
// coins (src/content/coins.js; Leif: copper is common): small change in every lived-in or story chest that holds old
// coins, gold, food or tools; gold coins where gold is. Classic-analogue places keep their exact classic tables.
// Missing items are skipped by rollTable, so this is safe before the coins are registered.
const COIN_FOOD = /^(bread|torch|coal|book|candle|string|arrow)$/;
for (const [name, t] of Object.entries(TABLES)) {
  if (!Array.isArray(t) || CLASSIC_KINDS.has(name)) continue;
  for (const pool of t) {
    const names = pool.entries.map(e => e[0]);
    if (names.includes('copper_coin')) continue;
    if (names.includes('old_coin') || names.some(n => COIN_FOOD.test(n))) pool.entries.push(['copper_coin', 4, 1, 4]);
    if (names.includes('gold_ingot')) pool.entries.push(['gold_coin', 1, 1, 2]);
  }
}
export function tableFor(name) { let t = TABLES[name] ?? TABLES[ROOM_ALIAS[name]]; while (typeof t === 'string') t = t.startsWith('classic:') ? fromClassic(t.slice(8)) : TABLES[t]; return t; }

// roll a table: returns [{id, n, slot, dmg?}]. rng: function. extra: story hints [[name, w]] (own pool)
export function rollTable(table, r, ctx, extra = [], exact = false) {
  const out = [], used = new Set();
  const add = (name, n, worn) => {
    const id = B[name]; if (id === undefined) return;
    const d = ITEMS[id], max = d?.maxStack ?? 64;
    const same = out.find(o => o.id === id && !o.dmg && o.n < max); if (same && !d?.durability) { same.n = Math.min(max, same.n + n); return; }
    let slot = Math.floor(r() * 27), k = 0; while (used.has(slot) && k++ < 27) slot = (slot + 1) % 27; if (used.has(slot)) return; used.add(slot);
    const st = { id, n: Math.min(n, max), slot };
    if (d && d.durability && (worn || (!exact && r() < 0.35))) st.dmg = Math.floor(d.durability * (worn ? 0.3 + r() * 0.6 : r() * 0.5));
    out.push(st);
  };
  const pools = extra.length ? table.concat([P([0, 1], extra.map(([n, w]) => [n, w, 1, 2]), 2)]) : table;
  for (const pool of pools) {
    const live = pool.entries.filter(e => e[1] > 0 && B[e[0]] !== undefined && (!e[4] || !e[4].when || e[4].when(ctx)));
    const total = live.reduce((a, e) => a + e[1], 0) + (pool.empty || 0);
    if (!total) continue;
    const rolls = pool.rolls[0] + Math.floor(r() * (pool.rolls[1] - pool.rolls[0] + 1));
    for (let k = 0; k < rolls; k++) {
      let u = r() * total; let pick = null;
      for (const e of live) { u -= e[1]; if (u <= 0) { pick = e; break; } }
      if (!pick) continue;   // the empty entry
      add(pick[0], pick[2] + Math.floor(r() * (pick[3] - pick[2] + 1)), pick[4]?.worn);
    }
  }
  return out;
}
// old chests in bad state: a classic roll, then time takes its share
const FOOD = new Set(['bread', 'apple', 'raw_meat', 'cooked_meat', 'wheat', 'carrot', 'potato', 'beetroot', 'sugar', 'egg', 'raw_beef', 'raw_chicken', 'bacon', 'cookie', 'pumpkin_pie', 'onion', 'tomato', 'cabbage', 'dough', 'melon_slice', 'cooked_rabbit', 'smoked_ham']);
const PERISHABLE = new Set(['bread', 'raw_beef', 'raw_meat', 'cooked_meat', 'raw_chicken', 'bacon', 'egg', 'dough', 'cookie', 'pumpkin_pie', 'melon_slice', 'cooked_rabbit', 'smoked_ham']);
export function weather(stacks, r) {
  const out = [];
  for (const s of stacks) {
    if (!s.text && (r() < 0.3 || out.length >= 5)) continue;
    const name = ITEMS[s.id]?.name;
    if (FOOD.has(name)) { if (PERISHABLE.has(name) && r() < 0.5) continue; out.push(Object.assign({}, s, { n: Math.max(1, s.n >> 1) })); continue; }   // food never spoils (Leif): an old chest just keeps less of it
    const d = ITEMS[s.id];
    if (d && d.durability) { out.push(Object.assign({}, s, { dmg: Math.min(d.durability - 1, Math.ceil(d.durability * (0.6 + r() * 0.37))) })); continue; }
    out.push(Object.assign({}, s, { n: s.text ? 1 : Math.max(1, Math.ceil(s.n * (0.3 + r() * 0.5))) }));
  }
  if (r() < 0.3) out.push({ id: B[['string', 'bone', 'stick', 'feather'][Math.floor(r() * 4)]], n: 1 + Math.floor(r() * 3), slot: (stacks[0]?.slot ?? 0) + 13 });
  return out.filter(s => s.id !== undefined);
}
export const rngAt = (x, y, z, seed) => mulberry((hash3(x, y, z, seed) * 4294967296) >>> 0);
