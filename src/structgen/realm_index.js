// Lore & realms: realm structures for structgen (Ember Realm dim 1). Registers through structgen's exported
// tables (PLANNERS, TABLES, CLASSIC_KINDS) instead of editing the core:
//   bastion        four classic kinds (housing / stables / treasure / bridge), realm_bastion.js
//   ember_fortress the hall-and-bridge fortress of the Keeper host (lampwraith balcony, wart garden), realm_fortress.js
//   ember_fossil   bones of the Unlit in the Ash Vale, realm_fortress.js
//   void_city      the Pale City (end city: towers, bridges, crown rooms, a moored drift ship), realm_void.js (Void Isles dim 2)
// Loot is the classic Java table of each place under our names (exact roll, no story weathering). Each plan
// carries a story (structgen/story.js) whose lines lead with the saga's lines for that place (src/lore/saga.js).
import { PLANNERS } from './index.js';
import { TABLES, CLASSIC_KINDS } from './loot.js';
import { planBastion } from './realm_bastion.js';
import { planEmberFortress, planEmberFossil } from './realm_fortress.js';
import { planVoidCity } from './realm_void.js';
import { planEmberBoneyard } from './realm_horror.js';
import { planVoidGrove, planVoidHenge, planVoidGateway } from './realm_end.js';

Object.assign(PLANNERS, { bastion: planBastion, ember_fortress: planEmberFortress, ember_fossil: planEmberFossil, void_city: planVoidCity, ember_boneyard: planEmberBoneyard, void_grove: planVoidGrove, void_henge: planVoidHenge, void_gateway: planVoidGateway });
export const REALM_KINDS = new Set(['bastion', 'ember_fortress', 'ember_fossil', 'void_city', 'ember_boneyard', 'void_grove', 'void_henge', 'void_gateway']);
// largest extent (blocks from the site centre) a realm plan writes (test/saga.test.mjs keeps it honest)
export const REALM_FOOT = { bastion: 40, ember_fortress: 46, ember_fossil: 10, void_city: 64, ember_boneyard: 24, void_grove: 20, void_henge: 12, void_gateway: 7 };

const P = (rolls, entries, empty = 0) => ({ rolls, entries, empty });
// classic Java 1.20 tables; our names: netherite = embersteel, ancient debris = buried slag, diamond = skycrystal,
// crying obsidian = weeping obsidian, gilded blackstone = gilded soot stone, quartz = ember quartz, magma cream =
// gel bead, spectral arrow = glimmer arrow, soul sand = ashsoil, crimson nylium = ember turf, crimson fungus /
// roots = ember fungus, porkchop = cinder pork, horse armour = barding, enchanted golden apple = golden apple,
// snout trim = trim_ember, pigstep = disc_ember, flint and steel = flint striker, nether wart = ember wart,
// emerald = old coin, glowstone = sunshard.
const TEMPLATE = P([1, 1], [['upgrade_template', 1, 1, 1]], 9);   // the 10% upgrade template pool of the other bastion chests
const SNOUT = P([1, 1], [['trim_ember', 1, 1, 1]], 10);
Object.assign(TABLES, {
  bastion_treasure: [
    P([3, 3], [['embersteel_ingot', 15, 1, 1], ['buried_slag', 10, 1, 1], ['embersteel_scrap', 8, 1, 1], ['buried_slag', 4, 2, 2], ['skycrystal_sword', 6, 1, 1], ['skycrystal_chestplate', 6, 1, 1], ['skycrystal_helmet', 6, 1, 1], ['skycrystal_leggings', 6, 1, 1], ['skycrystal_boots', 6, 1, 1], ['skycrystal', 5, 2, 6], ['golden_apple', 2, 1, 1]]),
    P([1, 1], [['upgrade_template', 1, 1, 1]]),
    P([1, 1], [['trim_ember', 1, 1, 1]]),
    P([3, 4], [['glimmer_arrow', 1, 12, 25], ['gold_block', 1, 2, 5], ['gold_ingot', 1, 3, 9], ['iron_ingot', 1, 3, 9], ['weeping_obsidian', 1, 3, 5], ['ember_quartz', 1, 8, 23], ['gilded_soot_stone', 1, 5, 15], ['gel_bead', 1, 3, 8]]),
  ],
  bastion_other: [
    P([1, 1], [['skycrystal_pickaxe', 6, 1, 1], ['skycrystal_shovel', 6, 1, 1], ['crossbow', 6, 1, 1], ['buried_slag', 12, 1, 1], ['embersteel_scrap', 4, 1, 1], ['glimmer_arrow', 10, 10, 22], ['banner', 9, 1, 1], ['disc_ember', 5, 1, 1], ['golden_carrot', 12, 6, 17], ['golden_apple', 9, 1, 1], ['enchanted_book', 10, 1, 1]]),
    P([2, 2], [['iron_sword', 2, 1, 1], ['iron_block', 2, 1, 1], ['golden_boots', 1, 1, 1], ['golden_axe', 1, 1, 1], ['gold_block', 2, 1, 1], ['crossbow', 1, 1, 1], ['gold_ingot', 2, 1, 6], ['iron_ingot', 2, 1, 6], ['golden_sword', 2, 1, 1], ['golden_chestplate', 2, 1, 1], ['golden_helmet', 2, 1, 1], ['golden_leggings', 2, 1, 1], ['golden_boots', 2, 1, 1], ['weeping_obsidian', 2, 1, 5]]),
    P([3, 4], [['string', 1, 1, 6], ['leather', 1, 1, 3], ['arrow', 1, 5, 17], ['iron_nugget', 1, 2, 6], ['gold_nugget', 1, 2, 6], ['weeping_obsidian', 1, 1, 5]]),
    TEMPLATE, SNOUT,
  ],
  bastion_bridge: [
    P([1, 1], [['lodestone', 1, 1, 1]]),
    P([1, 2], [['crossbow', 1, 1, 1], ['glimmer_arrow', 1, 10, 28], ['gilded_soot_stone', 1, 8, 12], ['weeping_obsidian', 1, 3, 8], ['gold_block', 1, 1, 1], ['gold_ingot', 1, 4, 9], ['iron_ingot', 1, 4, 9], ['golden_sword', 1, 1, 1], ['golden_chestplate', 1, 1, 1], ['golden_helmet', 1, 1, 1], ['golden_leggings', 1, 1, 1], ['golden_boots', 1, 1, 1], ['golden_axe', 1, 1, 1]]),
    P([2, 4], [['string', 1, 1, 6], ['leather', 1, 1, 3], ['arrow', 1, 5, 17], ['iron_nugget', 1, 2, 6], ['gold_nugget', 1, 2, 6]]),
    TEMPLATE, SNOUT,
  ],
  bastion_hoglin_stable: [
    P([1, 1], [['skycrystal_shovel', 15, 1, 1], ['skycrystal_pickaxe', 12, 1, 1], ['embersteel_scrap', 8, 1, 1], ['buried_slag', 12, 1, 1], ['buried_slag', 5, 2, 2], ['saddle', 12, 1, 1], ['gold_block', 16, 2, 4], ['golden_carrot', 10, 8, 17], ['golden_apple', 5, 1, 1]]),
    P([3, 4], [['golden_axe', 2, 1, 1], ['weeping_obsidian', 1, 1, 5], ['sunshard', 1, 3, 6], ['gilded_soot_stone', 1, 2, 5], ['ashsoil', 1, 2, 7], ['ember_turf', 1, 2, 7], ['gold_nugget', 1, 2, 8], ['leather', 1, 1, 3], ['arrow', 1, 5, 17], ['string', 1, 3, 8], ['cinder_pork', 1, 2, 5], ['seared_cinder_pork', 1, 2, 5], ['ember_fungus', 1, 2, 7], ['ember_fungus', 1, 2, 7]]),
    TEMPLATE, SNOUT,
  ],
  // nether fortress chest (nether_bridge) + the rib trim pool (1 in 15)
  ember_fortress: [
    P([2, 4], [['skycrystal', 5, 1, 3], ['iron_ingot', 5, 1, 5], ['gold_ingot', 15, 1, 3], ['golden_sword', 5, 1, 1], ['golden_chestplate', 5, 1, 1], ['flint_striker', 5, 1, 1], ['ember_wart', 5, 3, 7], ['saddle', 10, 1, 1], ['golden_barding', 8, 1, 1], ['iron_barding', 5, 1, 1], ['skycrystal_barding', 3, 1, 1], ['obsidian', 2, 2, 4]]),
    P([1, 1], [['trim_ember', 1, 1, 1]], 14),
  ],
  ember_fossil: [P([0, 0], [['bone', 1, 1, 1]])],
});
// the Void Isles: the classic end_city_treasure table for the Pale City; a drift ship's chest always holds the
// ship's one pair of drift wings (the classic end ship's elytra) and then rolls the same treasure. The older
// tables stay as void_city_v1 / void_ship_v1.
const END_TREASURE = P([2, 6], [['skycrystal', 5, 2, 7], ['iron_ingot', 10, 4, 8], ['gold_ingot', 15, 2, 7], ['old_coin', 2, 2, 6], ['beetroot_seeds', 5, 1, 10], ['saddle', 3, 1, 1],
  ['iron_barding', 1, 1, 1], ['golden_barding', 1, 1, 1], ['skycrystal_barding', 1, 1, 1], ['skycrystal_sword', 3, 1, 1], ['skycrystal_boots', 3, 1, 1], ['skycrystal_chestplate', 3, 1, 1],
  ['skycrystal_leggings', 3, 1, 1], ['skycrystal_helmet', 3, 1, 1], ['skycrystal_pickaxe', 3, 1, 1], ['skycrystal_shovel', 3, 1, 1], ['iron_sword', 3, 1, 1], ['iron_boots', 3, 1, 1],
  ['iron_chestplate', 3, 1, 1], ['iron_leggings', 3, 1, 1], ['iron_helmet', 3, 1, 1], ['iron_pickaxe', 3, 1, 1], ['iron_shovel', 3, 1, 1]]);
const SPIRE = P([1, 1], [['trim_vault', 1, 1, 1]], 14);
TABLES.void_city_v1 = TABLES.void_city; TABLES.void_ship_v1 = TABLES.void_ship;
TABLES.void_city = [END_TREASURE, SPIRE];
TABLES.void_ship = [P([1, 1], [['drift_wings', 1, 1, 1]]), END_TREASURE, SPIRE];
for (const k of ['bastion_treasure', 'bastion_other', 'bastion_bridge', 'bastion_hoglin_stable', 'ember_fortress']) CLASSIC_KINDS.add(k);
export const BASTION_TABLE = { housing: 'bastion_other', stables: 'bastion_hoglin_stable', treasure: 'bastion_treasure', bridge: 'bastion_bridge' };
