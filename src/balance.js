// Balance: every number that decides how hard Emberwild is, in one table. The values are the classic game's
// (Java edition, current, Normal difficulty) mapped onto our names:
//   wood / stone / iron / gold / diamond / netherite  ->  wooden / stone / iron / golden / skycrystal / embersteel
//   deepslate -> duskstone, ancient debris -> buried slag / heartstone, lapis -> azurite, redstone -> glimmer,
//   emerald -> verdant, and so on. Invented blocks get the hardness of their nearest classic analogue.
// Pure data and pure functions: no imports, so blocks.js (main thread and mesher worker), player.js, main.js,
// spawns.js, recipes.js and the kitchen can all read it without import cycles.
// registerBlock / registerItem (blocks.js) call balanceBlock / balanceItem on every registration, so the
// table wins over the numbers written next to each block in the content packages, mods included.

export const TPS = 20;

// ---------------------------------------------------------------- tools
// speed: mining multiplier on the right tool; harvest: block.tier the tool can harvest (0 any, 1 iron-grade,
// 2 gold/skycrystal-grade, 3 obsidian/slag-grade, 4 above); durability in uses.
export const TOOL_TIERS = {
  wooden: { speed: 2, durability: 59, harvest: 0 },
  stone: { speed: 4, durability: 131, harvest: 1 },
  iron: { speed: 6, durability: 250, harvest: 2 },
  golden: { speed: 12, durability: 32, harvest: 0 },
  copper: { speed: 5, durability: 190, harvest: 1 },          // classic copper tools (1.21.9): between stone and iron
  skycrystal: { speed: 8, durability: 1561, harvest: 3 },
  embersteel: { speed: 9, durability: 2031, harvest: 4 },
};
const tierRow = (w, s, i, g, d, n, c) => ({ wooden: w, stone: s, iron: i, golden: g, skycrystal: d, embersteel: n, copper: c ?? s });
// attack damage (half-hearts, the full-charge hit) and attack speed (swings per second) per kind and tier
export const TOOL_DAMAGE = {
  sword: tierRow(4, 5, 6, 4, 7, 8, 5),
  axe: tierRow(7, 9, 9, 7, 9, 10, 9),
  pickaxe: tierRow(2, 3, 4, 2, 5, 6, 3),
  shovel: tierRow(2.5, 3.5, 4.5, 2.5, 5.5, 6.5, 3.5),
  hoe: tierRow(1, 1, 1, 1, 1, 1),
};
export const ATTACK_SPEED = {
  sword: tierRow(1.6, 1.6, 1.6, 1.6, 1.6, 1.6),
  axe: tierRow(0.8, 0.8, 0.9, 1.0, 1.0, 1.0),
  pickaxe: tierRow(1.2, 1.2, 1.2, 1.2, 1.2, 1.2),
  shovel: tierRow(1, 1, 1, 1, 1, 1),
  hoe: tierRow(1, 2, 3, 1, 4, 4),
};
export const HAND = { damage: 1, attackSpeed: 4 };
// other held things with classic numbers (name -> fields set on the item def)
export const ITEM_STATS = {
  bow: { durability: 384 }, crossbow: { durability: 465 }, shears: { durability: 238 }, flint_striker: { durability: 64 },
  fishing_rod: { durability: 64 }, shield: { durability: 336 }, carrot_on_a_stick: { durability: 25 }, brush: { durability: 64 },
  drift_wings: { durability: 432 },                                       // elytra
  tide_spear: { durability: 250, damage: 9, attackSpeed: 1.1 },           // trident
  tide_fork: { durability: 250, damage: 9, attackSpeed: 1.1 },            // the drowned's trident
  skillet: { attackSpeed: 1.0 },
  mace: { durability: 500, damage: 6, attackSpeed: 0.6 },                // mace
  spyglass: { maxStack: 1 },
};
// ---- parity package numbers (src/systems/parity): classic values
export const SHIELD = { raiseTicks: 5, arc: Math.PI / 2, wearMin: 3, axeDisable: 100 };      // blocks hits from the front half; 1 + floor(dmg) wear when dmg >= 3
export const CROSSBOW = { chargeTicks: 25, quickPer: 5, power: 3.15 / 3.0, damage: 9, multiAngle: 10 * Math.PI / 180 };   // power: classic 3.15 b/t over the bow's 3.0 (shoot() power units)
export const SPEAR = { minPull: 10, speed: 2.5, damage: 8, returnSpeed: 0.05, harpoonPer: 2.5, undertowPer: 1.2 };
export const PEARL = { fallDamage: 5, cooldown: 20, speed: 1.5, grav: 0.03 };
// mace smash: extra damage per block fallen beyond 1.5: +4 for the first 3, +2 for the next 5, +1 after that
export const MACE = { minFall: 1.5 };
export function maceBonus(fall) {
  if (!(fall > MACE.minFall)) return 0;
  const a = Math.min(fall, 3), b = Math.min(Math.max(fall - 3, 0), 5), c = Math.max(fall - 8, 0);
  return 4 * a + 2 * b + c;
}
export const KNIFE_ATTACK_SPEED = 2.0;   // our kitchen knives: quicker and lighter than a sword (no classic analogue)

// ---------------------------------------------------------------- armour
// points per slot [helmet, chest, legs, boots], toughness and knockback resistance per piece; durability per
// piece = ARMOR_BASE_DUR[slot] * material multiplier (leather 5, chain 15, iron 15, gold 7, diamond 33, netherite 37)
export const ARMOR_BASE_DUR = [11, 16, 15, 13];
export const ARMOR = {
  leather: { points: [1, 3, 2, 1], toughness: 0, knockResist: 0, durMul: 5 },
  chain: { points: [2, 5, 4, 1], toughness: 0, knockResist: 0, durMul: 15 },
  iron: { points: [2, 6, 5, 2], toughness: 0, knockResist: 0, durMul: 15 },
  golden: { points: [2, 5, 3, 1], toughness: 0, knockResist: 0, durMul: 7 },
  copper: { points: [2, 4, 3, 1], toughness: 0, knockResist: 0, durMul: 11 },   // classic copper armour (1.21.9)
  skycrystal: { points: [3, 8, 6, 3], toughness: 2, knockResist: 0, durMul: 33 },
  embersteel: { points: [3, 8, 6, 3], toughness: 3, knockResist: 0.1, durMul: 37 },
};
export const ARMOR_SLOT_NAMES = ['helmet', 'chestplate', 'leggings', 'boots'];
export const armorDurability = (mat, slot) => ARMOR_BASE_DUR[slot] * ARMOR[mat].durMul;
// damage causes armour does not reduce (classic bypasses_armor): falling, starving, drowning, the void, magic
// projectiles (fireballs, skulls, bullets, wind charges) are armour-reduced like arrows; 'magic' is only for
// potions and the sonic boom
export const projectileCause = kind => (kind === 'arrow' ? 'arrow' : 'projectile');
export const ARMOR_BYPASS = new Set(['starve', 'drown', 'void', 'fall', 'magic', 'poison', 'decay', 'wither', 'suffocate', 'freeze']);
// classic: damage * (1 - min(20, max(armor / 5, armor - 4 * damage / (toughness + 8))) / 25)
export function armorReduce(damage, armor, toughness = 0) {
  const eff = Math.min(20, Math.max(armor / 5, armor - 4 * damage / (toughness + 8)));
  return damage * (1 - eff / 25);
}
// each piece loses max(1, floor(damage / 4)) durability per armour-reduced hit
export const armorWear = damage => Math.max(1, Math.floor(damage / 4));
// protection enchantments: EPF summed over the pieces, capped at 20 (= 80% reduction), 4% per point
export const EPF_CAP = 20, EPF_PER_POINT = 0.04;
export const epfReduce = (damage, epf) => damage * (1 - Math.min(EPF_CAP, epf) * EPF_PER_POINT);
export const PLAYER_KNOCKBACK = 0.4;

// ---------------------------------------------------------------- combat
export const CRIT_MUL = 1.5;
export const CHARGE_FULL = 0.9;          // crits, sweeps and sprint knockback need more charge than this
export const SWEEP = { radius: 1, playerReach: 3, knock: 0.4 };
export const KNOCKBACK = { base: 0.4, sprint: 0.5, perLevel: 0.5 };
export const cooldownTicks = attackSpeed => TPS / attackSpeed;
// charge 0..1 after `ticks` since the last swing (or item switch)
export const attackCharge = (ticks, attackSpeed) => Math.max(0, Math.min(1, (ticks + 0.5) / cooldownTicks(attackSpeed)));
// classic: base * (0.2 + charge^2 * 0.8); enchantment bonus scales linearly with charge
export const chargedDamage = (base, charge, bonus = 0) => base * (0.2 + charge * charge * 0.8) + bonus * charge;
export const canCrit = ({ charge, onGround, falling, inWater, climbing, sprinting, flying }) =>
  charge > CHARGE_FULL && !onGround && falling && !inWater && !climbing && !sprinting && !flying;
export const canSweep = ({ tool, charge, onGround, sprinting, crit }) => tool === 'sword' && charge > CHARGE_FULL && onGround && !sprinting && !crit;
export const sweepDamage = (dmg, share) => 1 + share * dmg;           // share = Sweeping Edge (Wide Arc) l / (l + 1)
export const meleeKnock = (sprintHit, kbLevel = 0) => KNOCKBACK.base + KNOCKBACK.sprint * (sprintHit ? 1 : 0) + KNOCKBACK.perLevel * kbLevel;
export const sharpnessBonus = l => (l > 0 ? 0.5 * l + 0.5 : 0);       // Keen
// durability: weapons lose 1 per hit and 2 per block broken; tools the other way round; instant blocks cost nothing
export const hitWear = tool => (tool === 'sword' || tool === 'knife' || !tool ? 1 : 2);
export const breakWear = (tool, hardness) => (hardness <= 0 ? 0 : tool === 'sword' || tool === 'knife' ? 2 : 1);

// ---------------------------------------------------------------- mining
export const BREAK_DELAY = 5;            // classic survival: ticks between one block breaking and the next starting
// tool speed against a block (before efficiency/haste/penalties), `held` is the item def or undefined
export function toolSpeedFor(def, held) {
  const tool = held?.tool, n = def.name || '';
  const leaves = n.includes('leaves'), web = n === 'silk_web' || n === 'cobweb';
  if (tool === 'shears') return web || leaves ? 15 : /_wool$/.test(n) ? 5 : /vine/.test(n) ? 2 : 1;
  if (tool === 'sword') return web ? 15 : (leaves || n === 'cactus' || /pumpkin|melon|vine|cocoa|bamboo/.test(n) || def.shape === 'cross') ? 1.5 : 1;
  let s = 1;
  if (tool && def.tool && tool === def.tool) s = held.speed || 1;
  else if (tool === 'hoe' && (leaves || /moss|sponge|hay|straw|wart|sculk|hush|thatch/.test(n))) s = held.speed || 1;
  if (def.fastTools && held && (def.fastTools.includes(tool) || def.fastTools.includes(held.name))) s = Math.max(s, 8);
  return s;
}
// blocks that drop nothing without the right tool: every pick block, plus these
export const NEEDS_TOOL = { silk_web: ['sword', 'shears'], cobweb: ['sword', 'shears'], snow_block: ['shovel'] };
export const HARVEST_ANY = new Set(['mine_track']);   // rails: pick is fastest, but a hand still gets the drop
export function canHarvest(def, held) {
  if (HARVEST_ANY.has(def.name)) return true;
  const need = NEEDS_TOOL[def.name];
  if (need) return !!held && need.includes(held.tool);
  if (def.tool !== 'pick') return true;
  return held?.tool === 'pick' && (held.tier || 0) >= (def.tier || 0);
}
// classic break time: speed / hardness / (harvest ? 30 : 100) per tick, >= 1 breaks at once
// o: { hardness, speed, harvest, efficiency, haste (level), fatigueMul, headInWater, aqua, airborne }
export function breakTicks(o) {
  if (o.hardness < 0) return Infinity;
  if (o.hardness === 0) return 1;
  let speed = o.speed ?? 1;
  if (o.efficiency > 0 && speed > 1) speed += o.efficiency * o.efficiency + 1;
  if (o.digMul !== undefined) speed *= o.digMul; else speed *= (1 + 0.2 * (o.haste || 0)) * (o.fatigueMul ?? 1);
  if (o.headInWater && !o.aqua) speed /= 5;
  if (o.airborne) speed /= 5;
  const dmg = speed / o.hardness / (o.harvest ? 30 : 100);
  return dmg >= 1 ? 1 : Math.ceil(1 / dmg);
}

// ---------------------------------------------------------------- hardness (name -> hardness, or [hardness, tier])
// Only the entries that differ from what the packages register, or that must not drift. Classic analogues noted.
export const HARDNESS = {
  stone: 1.5, cobblestone: 2, dirt: 0.5, grass: 0.6, sand: 0.5, gravel: 0.6, oak_log: 2, oak_planks: 2, oak_leaves: 0.2,
  coal_ore: 3, iron_ore: [3, 1], gold_ore: [3, 2], azurite_ore: [3, 1], skycrystal_ore: [3, 2],
  obsidian: [50, 3], iron_block: [5, 1], gold_block: [3, 2], skycrystal_block: [5, 2], azurite_block: [3, 1],
  // deepslate family
  duskstone: 3, cobbled_duskstone: 3.5, duskstone_bricks: 3.5, polished_duskstone: 3.5, dusk_tiles: 3.5,
  duskstone_brick_slab: 3.5, polished_duskstone_slab: 3.5,
  dusk_coal_ore: 4.5, dusk_iron_ore: [4.5, 1], dusk_gold_ore: [4.5, 2], dusk_azurite_ore: [4.5, 1], dusk_skycrystal_ore: [4.5, 2],
  // the deep strata ores are deepslate ores too
  deep_coal_ore: 4.5, deep_iron_ore: [4.5, 1], deep_gold_ore: [4.5, 2], deep_azurite_ore: [4.5, 1], deep_skycrystal_ore: [4.5, 2],
  heartstone_ore: [30, 3],                 // ancient debris
  buried_slag: [30, 3],                    // ancient debris
  embersteel_block: [50, 3],               // netherite block
  moss_block: 0.1, glowmoss_block: 0.1,    // moss
  fired_clay: 1.25, rust_clay: 1.25, cream_clay: 1.25, umber_clay: 1.25, rose_clay: 1.25,   // terracotta
  trodden_path: 0.65,                      // dirt path
  old_lantern: 3.5,                        // lantern
  dusk_bell: 5,                            // bell
  hush_vein: 0.2,                          // sculk
  painted_urn: 0,                          // decorated pot
  loose_gravel: 0.25, loose_sand: 0.25,    // suspicious gravel / sand
  crystal_cluster: 1.5, cave_crystal: 1.5, // amethyst cluster / block
  fungal_turf: 0.4,                        // nylium
  giant_fungus_stem: 2,                    // nether stem
  giant_fungus_cap: 1,                     // wart block
  iron_chain: 5,                           // chain
  silk_web: 4, spawner_cage: 5, mine_track: 0.7,
  // world import stone forms (content/imported.js): chiseled tuff, chiseled / gilded blackstone, smooth basalt,
  // cracked deepslate tiles, chiseled deepslate, chiseled red sandstone, chiseled quartz, chiseled nether bricks
  chiseled_tuff: 1.5, chiseled_soot_stone: 1.5, gilded_soot_stone: 1.5, smooth_basalt: 1.25, cracked_dusk_tiles: 3.5,
  chiseled_duskstone: 3.5, chiseled_red_sandstone: 0.8, chiseled_quartz: 0.8, chiseled_ember_bricks: 2,
  // classic building blocks (content/imported.js section 11): lantern 3.5, blue ice 2.8, chiseled bookshelf 1.5, scaffolding 0
  lantern: 3.5, hanging_lantern: 3.5, soul_lantern: 3.5, hanging_soul_lantern: 3.5, blue_ice: 2.8, scaffold: 0,
};
// pattern rules after the exact names (first match wins)
export const HARDNESS_RULES = [
  [/^stone_brick_stairs_\d$/, 1.5],
  // world-import stone forms (content/imported.js): polished, bricks and shapes keep their stone's hardness
  // (classic: polished / brick forms of a stone share its hardness; nether bricks 2 against netherrack 0.4)
  [/^(polished_)?gloomrock(_bricks|_brick)?(_slab(_top)?|_stairs(_top)?_\d|_wall)?$/, 3],
  [/^(polished_umbral_stone|umbral_bricks?|umbral_stone)(_slab(_top)?|_stairs(_top)?_\d|_wall)?$/, 3.5],
  [/^(polished_)?abyssal_basalt(_bricks|_brick)?(_slab(_top)?|_stairs(_top)?_\d|_wall)?$/, 4],
  [/^(polished_primeval_stone|primeval_bricks?|primeval_stone)(_slab(_top)?|_stairs(_top)?_\d|_wall)?$/, [4.5, 1]],
  [/^(polished_)?cloudstone(_bricks|_brick)?(_slab(_top)?|_stairs(_top)?_\d|_wall)?$/, 1.5],
  [/^cinderstone_bricks?(_slab(_top)?|_stairs(_top)?_\d|_wall)?$/, 2],
  [/^(polished_)?cinderstone(_slab(_top)?|_stairs(_top)?_\d|_wall)?$/, 0.4],
  [/^(polished_)?calcite(_bricks|_brick)?(_slab(_top)?|_stairs(_top)?_\d|_wall)?$/, 0.75],
  [/^cracked_gloomrock_bricks$/, 3], [/^cracked_umbral_bricks$/, 3.5], [/^cracked_primeval_bricks$/, [4.5, 1]], [/^(chiseled|cracked)_tuff_bricks$/, 1.5],
  [/^chiseled_bookshelf(_\d)?$/, 1.5],
  [/^polished_palestone$/, 3], [/^dark_tidestone_wall$/, 1.5], [/^duskstone(_slab(_top)?|_stairs(_top)?_\d|_wall)$/, 3],
];
export function hardnessFor(name) {
  if (name in HARDNESS) return HARDNESS[name];
  for (const [re, v] of HARDNESS_RULES) if (re.test(name)) return v;
  return undefined;
}

// ---------------------------------------------------------------- food: [hunger, saturation modifier]
// saturation gained = hunger * modifier * 2, never above the hunger bar
export const FOOD = {
  bread: [5, 0.6], apple: [4, 0.3], golden_apple: [4, 1.2], golden_carrot: [6, 1.2],
  raw_meat: [3, 0.3], cooked_meat: [8, 0.8],                 // porkchop
  raw_chicken: [2, 0.3], cooked_chicken: [6, 0.6],
  raw_beef: [3, 0.3], steak: [8, 0.8], raw_rabbit: [3, 0.3], cooked_rabbit: [5, 0.6],
  cinder_pork: [3, 0.3], seared_cinder_pork: [8, 0.8],       // hoglin meat
  carrot: [3, 0.6], potato: [1, 0.3], baked_potato: [5, 0.6], poisonous_potato: [2, 0.3], beetroot: [1, 0.6],
  beetroot_soup: [6, 0.6], mushroom_stew: [6, 0.6], rabbit_stew: [10, 0.6], melon_slice: [2, 0.3], pumpkin_pie: [8, 0.3],
  bramble_berries: [2, 0.1], cookie: [2, 0.1], dried_kelp: [1, 0.3], honey_bottle: [6, 0.1],
  silverfin: [2, 0.1], cooked_silverfin: [5, 0.6], rosefin: [2, 0.1], cooked_rosefin: [6, 0.8], glassfish: [1, 0.1], spinepuff: [1, 0.1],
};
// effects on eating: [effect, level, ticks, chance] (classic; the golden apple's absorption is added by alchemy)
export const FOOD_EFFECTS = {
  golden_apple: [['mend', 2, 100, 1]],
  raw_chicken: [['hunger', 1, 600, 0.3]],
  poisonous_potato: [['poison', 1, 100, 0.6]],
  spinepuff: [['hunger', 3, 300, 1], ['poison', 2, 1200, 1]],
};
export const EXHAUSTION = { perPoint: 4, sprintPerM: 0.1, swimPerM: 0.01, jump: 0.05, sprintJump: 0.2, attack: 0.1, hurt: 0.1, mine: 0.005, regenHeal: 6 };
export const REGEN = { fastFood: 20, fastTicks: 10, slowFood: 18, slowTicks: 80, starveTicks: 80, starveFloor: 1 };
// the kitchen keeps its dynamic profiles; this sets their scale. A whole pot never yields more hunger than its
// ingredients would cooked one by one (times potYield), one bowl tops at a classic stew (rabbit stew 10) and
// the saturation modifier at the classic stews' 0.6 (a balanced meal may reach 0.66).
export const KITCHEN = { potYield: 1.0, maxNutrition: 10, satMod: 0.6, balancedSat: 1.1 };

// ---------------------------------------------------------------- mobs (Normal difficulty; only fields that differ
// from what the mob packages register). Classic analogue in the comment.
export const MOB_STATS = {
  mirewalker: { health: 20, damage: 3, xp: 5 },             // zombie
  bone_archer: { health: 20, damage: 3, xp: 5 },            // skeleton
  crawler: { health: 16, damage: 2, xp: 5 },                // spider
  bloomer: { health: 20, xp: 5 },                           // creeper
  cinder_imp: { health: 20, damage: 6, xp: 10 },            // blaze
  voidling: { health: 40, damage: 7, xp: 5 },               // enderman
  cinder_skeleton: { health: 20, damage: 8, xp: 5 },        // wither skeleton
  ashen_triad: { health: 300, damage: 8, xp: 50 },          // wither
  hollow_warden: { health: 200, damage: 10, xp: 500 },      // ender dragon
  listener: { health: 500, damage: 30 },                    // warden
  cleaver: { health: 24, damage: 13 },                      // vindicator
  reaver: { health: 24, damage: 4 },                        // pillager
  rift_wisp: { health: 14, damage: 9 },                     // vex
  ironhorn: { health: 100, damage: 12 },                    // ravager
  bellward: { health: 100, damage: 15 },                    // iron golem (7.5-21.5)
  hearthcat: { health: 10, damage: 3 },                     // cat
  greymaw: { health: 8, damage: 4 },                        // wolf
};
// our danger layer on top of classic Normal: danger 1 = Normal, each level above adds 60% health and damage
// ---- illagers, patrols, raids, the omen and the hero (classic Java numbers; our names in brackets) ----
// pillager [reaver]: 24 hp, crossbow 3.5-5 (Normal), drops its crossbow 8.5%; vindicator [cleaver] 24 hp, axe 13;
// evoker [hexwright] 24 hp, fangs 6, three vexes per cast, always drops the totem [undying knot]; vex [rift wisp]
// 14 hp, 9 damage, lives 30-119 s; ravager [ironhorn] 100 hp, 12; witch [bog crone] 26 hp; captain carries the banner.
export const ILLAGERS = {
  reaver: { classic: 'pillager', health: 24, crossbow: [3.5, 5], dropCrossbow: 0.085, charge: 25, hold: [20, 40], range: 8, power: 1.6 / 3.0 },
  cleaver: { classic: 'vindicator', health: 24, damage: 13 },
  hexwright: { classic: 'evoker', health: 24, fangs: 6, vexPerCast: 3, totem: 1, summonCd: 340, fangCd: 100 },
  rift_wisp: { classic: 'vex', health: 14, damage: 9, lifeTicks: [600, 2380] },
  ironhorn: { classic: 'ravager', health: 100, damage: 12 },
  bog_crone: { classic: 'witch', health: 26 },
};
// patrols (PatrolSpawner): first check after 12000 ticks, then every 12000 + rand(1200) (10-11 min); only from
// day 5, by day, one chance in five; not while the player is in a village; 24-48 blocks from the player; block
// light at the spot <= 8; size ceil(local difficulty) + 1, the first is the banner captain. Ours: never in the
// safe ring round spawn (spawns.js dangerAt 0), and at most 5.
export const PATROL = { first: 12000, every: 12000, jitter: 1200, minDays: 5, chance: 0.2, maxBlockLight: 8, dist: [24, 48], villageR: 64, maxSize: 5 };
export const localDifficulty = (diff, danger = 1) => ({ peaceful: 0, easy: 1, normal: 2, hard: 3 }[diff] ?? 2) * Math.min(2.25, 0.75 + 0.5 * Math.max(0, danger));
export const patrolSize = (diff, danger = 1) => Math.max(1, Math.min(PATROL.maxSize, Math.ceil(localDifficulty(diff, danger)) + 1));
// the omen (Bad Omen): 120000 ticks, levels 1-5 stack per captain; raids: waves easy 3, normal 5, hard 7, one more
// with omen > 1, 300 ticks between waves, given up after 48000; the hero (Hero of the Village) lasts 48000 ticks at
// the omen level: trades cost max(1, floor((0.3 + 0.0625 (level - 1)) x base)) less, and folk within 5 blocks toss
// a gift every 600 + rand(6000) ticks.
export const OMEN = { ticks: 120000, maxLevel: 5 };
export const RAID = { waves: { easy: 3, normal: 5, hard: 7 }, bonusWave: 1, pause: 300, timeout: 48000 };
export const HERO = { ticks: 48000, giftCd: [600, 6600], giftR: 5, cut: (level, base) => Math.max(1, Math.floor((0.3 + 0.0625 * (level - 1)) * base)) };
export const DANGER = { perLevel: 0.6, wardChance: 0.3 };
export const dangerMul = danger => (danger > 1 ? 1 + (danger - 1) * DANGER.perLevel : 1);
// monsters spawn only at block light 0 (classic since 1.18)
export const SPAWN_MAX_BLOCK_LIGHT = 0;

// ---------------------------------------------------------------- smelting and fuel
export const SMELT_TICKS = 200, FAST_SMELT_TICKS = 100, CAMPFIRE_TICKS = 600;
// fuel in items smelted (burn ticks / 200)
export const FUEL = {
  coal: 8, charcoal: 8, coal_block: 80, lava_bucket: 100, cinder_rod: 12, stick: 0.5, bamboo: 0.25, scaffolding: 0.25,
  dried_kelp_block: 20, bookshelf: 1.5, crafting_table: 1.5, chest: 1.5, ladder: 1.5, oak_fence: 1.5, bow: 1.5, fishing_rod: 1.5,
  oak_slab: 0.75, birch_slab: 0.75, pine_slab: 0.75, oak_door: 1, wooden_pickaxe: 1, wooden_axe: 1, wooden_shovel: 1,
  wooden_sword: 1, wooden_hoe: 1, white_wool: 0.5, oak_sapling: 0.5, bowl: 0.5, barrel: 1.5, loom: 1.5, composter: 1.5,
  cartography_table: 1.5, fletching_table: 1.5, smithing_table: 1.5, lectern: 1.5, jukebox: 1.5,
};
export const NOT_FUEL = ['blastkeg'];   // TNT is not fuel

// crafting yields that must stay classic (output name -> count); checked by the tests
export const YIELDS = { oak_planks: 4, stick: 4, torch: 4, oak_door: 3, ladder: 3, oak_fence: 3, oak_slab: 6, stone_slab: 6, oak_stairs_0: 4, glass_pane: 16, stone_bricks: 4, arrow: 4, paper: 3 };

// ---------------------------------------------------------------- apply
const TOOL_KIND_OF = { pickaxe: 'pick', axe: 'axe', shovel: 'shovel', sword: 'sword', hoe: 'hoe' };
// called by registerBlock with the finished def
export function balanceBlock(d) {
  const h = hardnessFor(d.name);
  if (h === undefined) return d;
  if (Array.isArray(h)) { d.hardness = h[0]; d.tier = h[1]; } else d.hardness = h;
  return d;
}
// called by registerItem before maxStack is settled
export function balanceItem(d) {
  const m = /^(wooden|stone|iron|golden|gold|copper|skycrystal|embersteel)_(pickaxe|axe|shovel|sword|hoe)$/.exec(d.name);
  if (m) {
    const t = m[1] === 'gold' ? 'golden' : m[1], k = m[2], T = TOOL_TIERS[t];
    Object.assign(d, { tool: TOOL_KIND_OF[k], speed: T.speed, tier: T.harvest, durability: T.durability, damage: TOOL_DAMAGE[k][t], attackSpeed: ATTACK_SPEED[k][t] });
    return d;
  }
  const a = /^(leather|chain|iron|golden|gold|copper|skycrystal|embersteel)_(helmet|chestplate|leggings|boots)$/.exec(d.name);
  if (a && d.armor) {
    const mat = a[1] === 'gold' ? 'golden' : a[1], slot = ARMOR_SLOT_NAMES.indexOf(a[2]), A = ARMOR[mat];
    d.armor = Object.assign({}, d.armor, { slot, points: A.points[slot], toughness: A.toughness, knockResist: A.knockResist });
    d.durability = armorDurability(mat, slot);
    return d;
  }
  if (ITEM_STATS[d.name]) Object.assign(d, ITEM_STATS[d.name]);
  if (d.tool === 'knife' && d.attackSpeed === undefined) d.attackSpeed = KNIFE_ATTACK_SPEED;
  const f = FOOD[d.name];
  if (f && d.food !== undefined && typeof d.food === 'number') {
    d.food = f[0]; d.sat = f[1];
    // bad effects ride the farming package's `poison` list (rolled on eating); good ones are read by main.js
    const fx = FOOD_EFFECTS[d.name];
    if (fx) { const bad = fx.filter(e => e[0] === 'hunger' || e[0] === 'poison'), good = fx.filter(e => !bad.includes(e)); if (bad.length && !d.poison) d.poison = bad; if (good.length) d.eatFx = good; }
  }
  return d;
}
// attack speed of a held item def (hand when nothing or a plain item)
export const attackSpeedOf = d => d?.attackSpeed ?? HAND.attackSpeed;
export const attackDamageOf = d => d?.damage ?? HAND.damage;
// mob stats onto MOBS (entities.js calls this once the roster is registered)
export function balanceMobs(MOBS) {
  for (const [k, v] of Object.entries(MOB_STATS)) if (MOBS[k]) Object.assign(MOBS[k], v);
  return MOBS;
}
// fuel table by name onto a FUEL map (id -> items)
export function balanceFuel(FUELMAP, byName) {
  for (const [n, v] of Object.entries(FUEL)) if (byName[n] !== undefined) FUELMAP[byName[n]] = v;
  for (const n of NOT_FUEL) if (byName[n] !== undefined) delete FUELMAP[byName[n]];
  return FUELMAP;
}

// ---------------------------------------------------------------- ore drops and experience
// name -> { drop (item name), n [lo, hi], fortune ('ore' multiplies, 'uniform' adds 0..level, cap), xp [lo, hi] }
// Classic (Java): iron/gold/copper drop raw metal and no XP (the kiln pays it); gems and dusts pay XP on the spot.
// The Gentlehand (Silk Touch) analogue takes the ore block itself and no XP (main.js breakBlock).
const ORE = (drop, n, fortune, xp) => ({ drop, n, fortune, xp });
export const ORE_DROPS = {};
for (const pre of ['', 'dusk_', 'deep_']) Object.assign(ORE_DROPS, {
  [pre + 'coal_ore']: ORE('coal', [1, 1], 'ore', [0, 2]),
  [pre + 'iron_ore']: ORE('raw_iron', [1, 1], 'ore', null),
  [pre + 'gold_ore']: ORE('raw_gold', [1, 1], 'ore', null),
  [pre + 'copper_ore']: ORE('raw_copper', [2, 5], 'ore', null),
  [pre + 'azurite_ore']: ORE('azurite', [4, 9], 'ore', [2, 5]),           // lapis
  [pre + 'skycrystal_ore']: ORE('skycrystal', [1, 1], 'ore', [3, 7]),     // diamond
  [pre + 'verdant_ore']: ORE('verdant_gem', [1, 1], 'ore', [3, 7]),       // emerald
  [pre + 'glimmer_ore']: ORE('glimmer_dust', [4, 5], 'uniform', [1, 5]),  // redstone
});
Object.assign(ORE_DROPS, {
  ember_quartz_ore: ORE('ember_quartz', [1, 1], 'ore', [2, 5]),           // nether quartz
  cinder_gold_ore: ORE('gold_nugget', [2, 6], 'ore', [0, 1]),             // nether gold ore
  sunshard: Object.assign(ORE('sunshard_dust', [2, 4], 'uniform', null), { cap: 4 }),   // glowstone
  heartstone_ore: ORE('heartstone', [1, 1], null, [7, 12]),
});
const rint = (lo, hi, rnd) => lo + Math.floor(rnd() * (hi - lo + 1));
// what an ore drops for this Fortune (Bounty) level: { name, n } or null when the block is not in the table
export function oreDrop(name, fortune = 0, rnd = Math.random) {
  const o = ORE_DROPS[name]; if (!o) return null;
  let n = rint(o.n[0], o.n[1], rnd);
  if (fortune > 0 && o.fortune === 'ore') n *= Math.max(0, Math.floor(rnd() * (fortune + 2)) - 1) + 1;
  if (fortune > 0 && o.fortune === 'uniform') n += Math.floor(rnd() * (fortune + 1));
  if (o.cap) n = Math.min(o.cap, n);
  return { name: o.drop, n };
}
export const oreXp = (name, rnd = Math.random) => { const x = ORE_DROPS[name]?.xp; return x ? rint(x[0], x[1], rnd) : 0; };
// raw metal and the ore blocks themselves (silk-touched) smelt to ingots
export const SMELT_EXTRA = {
  raw_iron: 'iron_ingot', raw_gold: 'gold_ingot', raw_copper: 'copper_ingot',
  dusk_iron_ore: 'iron_ingot', deep_iron_ore: 'iron_ingot', dusk_gold_ore: 'gold_ingot', deep_gold_ore: 'gold_ingot',
  copper_ore: 'copper_ingot', dusk_copper_ore: 'copper_ingot',
};
export function balanceSmelt(SMELT, byName) {
  for (const [a, b] of Object.entries(SMELT_EXTRA)) if (byName[a] !== undefined && byName[b] !== undefined && SMELT[byName[a]] === undefined) SMELT[byName[a]] = byName[b];
  return SMELT;
}
// experience: a mob gives XP only when the player hit it in the last 100 ticks (classic lastHurtByPlayer);
// passive animals 1-3
export const PLAYER_KILL_WINDOW = 100;
export const animalXp = (rnd = Math.random) => rint(1, 3, rnd);

// ---------------------------------------------------------------- orbs and drops (feel)
// classic orb colour cycle: red = (sin t + 1) / 2, green 1, blue = (sin(t + 4.19) + 1) * 0.1
export function orbColor(t) { return [(Math.sin(t) + 1) * 0.5, 1, (Math.sin(t + 4.18879) + 1) * 0.1]; }
export const ORB_PICKUP_AGE = 10;        // an orb flies a moment before it can be taken
export const ORB_BOUNCE = 0.9;           // orbs hop off the ground (classic: vy *= -0.9)
// a block's drop pops out: random spot within the block, small random hop
export const DROP_POP = { spread: 0.25, vx: 0.1, vy: 0.2 };
// classic stack rendering: how many models an item lying on the ground shows
export const stackModels = n => (n > 48 ? 5 : n > 32 ? 4 : n > 16 ? 3 : n > 1 ? 2 : 1);

// ---------------------------------------------------------------- explosions (classic ray model)
// blast resistance by name; everything else falls back by kind (pick stone-likes 6, others = hardness)
export const BLAST_RESISTANCE = {
  stone: 6, cobblestone: 6, mossy_cobblestone: 6, stone_bricks: 6, mossy_stone_bricks: 6, cracked_stone_bricks: 6, bricks: 6,
  duskstone: 6, cobbled_duskstone: 6, duskstone_bricks: 6, polished_duskstone: 6, dusk_tiles: 6,
  dirt: 0.5, grass: 0.6, sand: 0.5, red_sand: 0.5, gravel: 0.6, clay: 0.6, farmland: 0.6, snow_block: 0.2, ice: 0.5, packed_ice: 0.5,
  oak_planks: 3, birch_planks: 3, pine_planks: 3, amberwood_planks: 3, duskwood_planks: 3, canopy_planks: 3,
  oak_log: 2, glass: 0.3, glass_pane: 0.3, sandstone: 0.8, carved_sandstone: 0.8, quartz_block: 0.8, wool: 0.8,
  obsidian: 1200, embersteel_block: 1200, buried_slag: 1200, riftstone: 1200, vault_seal: 1200, arcane_table: 1200, anvil: 1200,
  iron_block: 6, gold_block: 6, skycrystal_block: 6, azurite_block: 3, copper_block: 6,
  coal_ore: 3, iron_ore: 3, gold_ore: 3, azurite_ore: 3, skycrystal_ore: 3, copper_ore: 3,
  cinderstone: 0.4, ember_bricks: 6, palestone: 9, pale_bricks: 9, magma_rock: 0.5, ashsoil: 0.5, sunshard: 0.3, glow_lamp: 0.3,
  crafting_table: 2.5, chest: 2.5, kiln: 3.5, kiln_lit: 3.5, bookshelf: 1.5, ladder: 0.4, torch: 0, oak_leaves: 0.2,
  water: 100, lava: 100, bedrock: 3600000, fired_clay: 4.2, rust_clay: 4.2, cream_clay: 4.2, umber_clay: 4.2, rose_clay: 4.2,
  spawner_cage: 5, iron_bars: 6, iron_chain: 6, oak_door: 3, mud_bricks: 3, tidestone: 6, tidestone_bricks: 6, dark_tidestone: 6,
};
export function blastResistance(def) {
  if (!def || def.id === 0) return -1;
  if (BLAST_RESISTANCE[def.name] !== undefined) return BLAST_RESISTANCE[def.name];
  if (def.liquid || def.fluid) return 100;
  if (def.hardness < 0) return 3600000;
  if (/_ore$/.test(def.name)) return 3;
  if (/_wool$|_carpet$/.test(def.name)) return def.hardness;
  if (/leaves/.test(def.name)) return 0.2;
  if (/_planks$|_slab$|_stairs_\d$|_fence/.test(def.name) && def.tool === 'axe') return 3;
  if (def.hardness >= 50) return 1200;
  if (def.tool === 'pick' && def.hardness >= 1.5) return Math.max(6, def.hardness);
  return def.hardness;
}
// classic: 16x16x16 rays from the cube's surface, intensity power * (0.7..1.3), step 0.3; each block costs
// (resistance + 0.3) * 0.3, each step 0.225. res(bx, by, bz) -> resistance or -1 for air. Returns unique cells.
export function explosionRays(x, y, z, power, res, rnd = Math.random) {
  const out = new Map();
  for (let i = 0; i < 16; i++) for (let j = 0; j < 16; j++) for (let k = 0; k < 16; k++) {
    if (i !== 0 && i !== 15 && j !== 0 && j !== 15 && k !== 0 && k !== 15) continue;
    let dx = i / 15 * 2 - 1, dy = j / 15 * 2 - 1, dz = k / 15 * 2 - 1;
    const l = Math.hypot(dx, dy, dz); dx /= l; dy /= l; dz /= l;
    let f = power * (0.7 + rnd() * 0.6), px = x, py = y, pz = z;
    for (; f > 0; f -= 0.22500001) {
      const bx = Math.floor(px), by = Math.floor(py), bz = Math.floor(pz), r = res(bx, by, bz);
      if (r >= 0) f -= (r + 0.3) * 0.3;
      if (f > 0 && r >= 0) { const key = bx + ',' + by + ',' + bz; if (!out.has(key)) out.set(key, [bx, by, bz]); }
      px += dx * 0.3; py += dy * 0.3; pz += dz * 0.3;
    }
  }
  return [...out.values()];
}
// exposure: share of sample points in the box [x0..x1] that see the centre without a solid block between
export function explosionExposure(cx, cy, cz, box, solid, steps = 2) {
  let seen = 0, all = 0;
  for (let a = 0; a <= steps; a++) for (let b = 0; b <= steps; b++) for (let c = 0; c <= steps; c++) {
    const px = box[0] + (box[3] - box[0]) * a / steps, py = box[1] + (box[4] - box[1]) * b / steps, pz = box[2] + (box[5] - box[2]) * c / steps;
    const d = Math.hypot(px - cx, py - cy, pz - cz), n = Math.ceil(d / 0.3);
    let hit = false;
    for (let s = 1; s < n && !hit; s++) { const t = s / n; if (solid(Math.floor(px + (cx - px) * t), Math.floor(py + (cy - py) * t), Math.floor(pz + (cz - pz) * t))) hit = true; }
    all++; if (!hit) seen++;
  }
  return all ? seen / all : 1;
}
// classic entity damage: impact = (1 - dist / 2p) * exposure; floor((impact^2 + impact) / 2 * 7 * 2p + 1)
export function explosionDamage(dist, power, exposure = 1) {
  const reach = power * 2; if (dist >= reach) return 0;
  const im = (1 - dist / reach) * exposure;
  return im <= 0 ? 0 : Math.floor((im * im + im) / 2 * 7 * reach + 1);
}
export const explosionKnock = (dist, power, exposure = 1) => Math.max(0, (1 - dist / (power * 2)) * exposure);
export const explosionDropChance = power => 1 / Math.max(1, power);   // classic decay: each block drops 1 in power

// ---------------------------------------------------------------- hazards and movement (classic)
export const SAFE_FALL = 3;                                   // blocks; damage = ceil(distance - 3)
export const fallDamage = dist => (dist > SAFE_FALL ? Math.ceil(dist - SAFE_FALL) : 0);
export const HAZARD = { lava: 4, inFire: 1, onFireEvery: 20, drown: 2, drownEvery: 20, airTicks: 300, starve: 1, starveEvery: 80, cactus: 1, hotFloor: 1, void: 4, suffocate: 1, suffocateEvery: 10 };
// Java movement: ground accel 0.1 * 0.16277 / f^3 with f = slip * 0.91, sprint x1.3, air 0.02, jump 0.42,
// sprint-jump +0.2, gravity 0.08 with 0.98 drag; terminal speeds in blocks per second
export const MOVE = { accel: 0.1, groundK: 0.16277136, slip: 0.6, airFric: 0.91, sprintMul: 1.3, airAccel: 0.02, jump: 0.42, sprintJump: 0.2, sneakMul: 0.3, swimAccel: 0.02, waterDrag: 0.8, lavaDrag: 0.5, ladderMax: 0.15 };
export function walkSpeed({ sprint = false, sneak = false, slip = MOVE.slip } = {}) {
  const f = slip * MOVE.airFric;
  const acc = MOVE.accel * (MOVE.groundK / (f * f * f)) * (sprint ? MOVE.sprintMul : 1) * (sneak ? MOVE.sneakMul : 1);
  return acc / (1 - f) * TPS;     // steady state: each tick moves v + a, then v = (v + a) * f -> a / (1 - f)
}
// growth (random ticks: 3 per 16^3 section per tick)
export const GROWTH = { randomTicksPerSection: 3, reedsPerTick: 1 / 16, cactusPerTick: 1 / 16, saplingStage: 1 / 7 };
export const cropGrowChance = points => 1 / (Math.floor(25 / points) + 1);

// ---------------------------------------------------------------- classic reference values other modules own
// The tests check the live modules against these, so a package that drifts from the classic number shows up.
export const CLASSIC = {
  animals: { LOVE_TICKS: 600, BREED_COOLDOWN: 6000, BABY_TICKS: 24000, EGG_MIN: 6000, EGG_MAX: 12000 },
  fishing: { biteMin: 100, biteMax: 600, lurePerLevel: 100, approach: [20, 80], nibble: [20, 40], junk: 10, treasure: 5, fishQuality: -1, junkQuality: -2, treasureQuality: 2, fish: { silverfin: 60, rosefin: 25, glassfish: 2, spinepuff: 13 } },
  brewing: { BREW_TICKS: 400, FUEL_CHARGES: 20, swift: [3600, 9600, 1800], might: [3600, 9600, 1800], mend: [900, 1800, 450], poison: [900, 1800, 432], leap: [3600, 9600, 1800] },
  trades: { TIER_XP: [0, 10, 70, 150, 250], tradePlayerXp: [3, 6], priceMultCommon: 0.05, priceMultGear: 0.2 },
  enchant: { xpNeed: [[0, 7], [15, 37], [16, 42], [30, 112], [31, 121]], maxShelves: 15, workPenalty: [0, 1, 3, 7, 15] },
  smeltXp: { iron_ingot: 0.7, copper_ingot: 0.7, gold_ingot: 1, skycrystal: 1, azurite: 0.2, coal: 0.1, glass: 0.1, stone: 0.1, cooked_meat: 0.35 },
  // spawn weights (overworld monsters; classic zombie 95, skeleton 100, spider 100, creeper 100, enderman 10, witch 5, slime 100)
  spawnWeights: { overworld: { monster: { mirewalker: 95, bone_archer: 100, crawler: 100, bloomer: 100, voidling: 10, bog_crone: 5 } } },
  // classic mob caps per player (we run smaller caps on purpose: browser budget; see spawns.js hostCap)
  mobCaps: { monster: 70, creature: 10, ambient: 15, water_creature: 5, water_ambient: 20, underground_water: 5, axolotls: 5 },
  // simple dungeon and mineshaft chests (classic, our names); structures own the tables in structgen/loot.js
  loot: {
    dungeon: [
      { rolls: [1, 3], e: [['saddle', 20], ['golden_apple', 15], ['name_tag', 20], ['enchanted_book', 10]] },
      { rolls: [1, 4], e: [['iron_ingot', 10, 1, 4], ['gold_ingot', 5, 1, 4], ['bread', 20, 1, 1], ['wheat', 20, 1, 4], ['bucket', 10, 1, 1], ['glimmer_dust', 15, 1, 4], ['coal', 15, 1, 4], ['melon_seeds', 10, 2, 4], ['pumpkin_seeds', 10, 2, 4], ['beetroot_seeds', 10, 2, 4]] },
      { rolls: [3, 3], e: [['bone', 10, 1, 8], ['blast_powder', 10, 1, 8], ['kitchen_slush', 10, 1, 8], ['string', 10, 1, 8]] },
    ],
    mine: [
      { rolls: [1, 1], e: [['golden_apple', 20], ['name_tag', 30], ['enchanted_book', 10], ['iron_pickaxe', 5]], empty: 5 },
      { rolls: [2, 4], e: [['iron_ingot', 10, 1, 5], ['gold_ingot', 5, 1, 3], ['glimmer_dust', 5, 4, 9], ['azurite', 5, 4, 9], ['skycrystal', 3, 1, 2], ['coal', 10, 3, 8], ['bread', 15, 1, 3]] },
      { rolls: [3, 3], e: [['mine_track', 20, 4, 8], ['torch', 15, 1, 16]] },
    ],
  },
};
// classic pack sizes (Java spawn table min/max; each member is placed and checked on its own, up to 6 blocks from the first)
export const SPAWN_PACKS = { overworld: { monster: { mirewalker: [4, 4], dune_walker: [4, 4], bone_archer: [4, 4], frost_archer: [4, 4], crawler: [4, 4], bloomer: [4, 4], voidling: [1, 4], bog_crone: [1, 1] } } };
export const PACK_SPREAD = 6;
// classic per-player mob caps (Java MobCategory), spawning every tick in the classic game: here every 2 ticks with
// one attempt per 24 loaded chunks; animals top up every 400 ticks (chunk-generation herds do the rest)
export const MOB_CAPS = { monster: 70, creature: 10, ambient: 15, water: 5, water_ambient: 20, axolotls: 5, underground_water: 5, every: 2, creatureEvery: 400, ambientShare: 0.2, attempts: chunks => 1 + Math.floor(chunks / 48) };
// chunk-generation animals (classic: a 10% chance per new chunk, rolled again after each pack)
export const CHUNK_SPAWN = { chance: 0.1, tries: 4 };
export function balanceSpawns(SPAWNS) {
  for (const [dim, cats] of Object.entries(CLASSIC.spawnWeights)) for (const [cat, ws] of Object.entries(cats))
    for (const en of SPAWNS[dim]?.[cat] || []) if (!en.added && !en.structure && !en.slimeChunk && ws[en.type] !== undefined) en.w = ws[en.type];
  for (const [dim, cats] of Object.entries(SPAWN_PACKS)) for (const [cat, ns] of Object.entries(cats)) for (const en of SPAWNS[dim]?.[cat] || []) if (!en.structure && ns[en.type]) en.n = ns[en.type].slice();
  return SPAWNS;
}

// ---------------------------------------------------------------- parity package tables (src/systems/parity/*): classic Java values
export const PARITY = {
  MAP: { size: 128, maxScale: 4, perTick: 96 },
  ANVIL: { perBlock: 2, max: 40, landWear: 0.05, useWear: 0.12 },
  BUNDLE: { cap: 64, nested: 4 },
  GEAR: { armorChance: 0.15, nextPiece: 0.75, weaponChance: 0.01, dropChance: 0.085, perSpoils: 0.01, pickChance: 0.55, tiers: [['leather', 0.3706], ['golden', 0.4867], ['chain', 0.1289], ['iron', 0.0127], ['skycrystal', 0.0011]] },
  HUSH: { catalystRange: 8, shriekRange: 8, darkTicks: 240, darkRange: 40, warnMax: 4, shriekCd: 200, warnDecay: 12000 },
  TRIAL: { range: 14, total: 6, perPlayer: 2, atOnce: 2, every: 40, cooldown: 36000 },
  HIVE: { max: 3, out: 600, honeyMax: 5 },
  GATEWAY: { ring: 96, count: 20, far: 1000, y: 75 },
  SCAFFOLD: { reach: 6 },
  CART: { max: 0.4, drag: 0.997, dragEmpty: 0.96, slope: 0.0078125, boost: 0.06, brake: 0.5, push: 0.006, kilnFuel: 3600, kilnSpeed: 0.2 },
  BOAT: { accel: 0.04, back: 0.005, turn: 0.05, water: 0.9, land: 0.45, w: 1.375, h: 0.5625 },
  GLIDE: { wearEvery: 20, rocket: 1.5, rocketTicks: 22 },
  GLIM: { maxWire: 4096, perTick: 4000, ramLimit: 12, funnelTicks: 8, torchBurn: 8, torchWindow: 60, torchRest: 160, plateDelay: 20, sensorRange: 8, sensorTicks: 30, sensorCooldown: 10, lampOff: 4 },
};

// ---------------------------------------------------------------- taming, pets and horses (classic Java values)
// src/animals.js (taming, feeding), src/pets/* (stats, bond, lineage on top) and src/army/* (followers) read these.
export const TAMING = {
  greymaw: { items: ['bone'], chance: 1 / 3, wildHealth: 8, tameHealth: 20, bite: 4 },   // wolf: 1 in 3 per bone; 8 -> 20 health when tamed
  hearthcat: { items: ['silverfin', 'rosefin'], chance: 1 / 3 },                         // cat: raw cod or salmon, 1 in 3
  follow: { start: 10, stop: 2, teleport: 12 },   // pets start following past 10 blocks, stop at 2, teleport to the owner past 12
  catScare: 6,                                    // creepers keep 6 blocks from a cat
  giftChance: 0.7,                                // a cat on its owner's bed brings a gift on 70% of mornings
  // cat morning gift (loot table weights; rotten flesh has no counterpart here, the phantom membrane is the night flyer's)
  gifts: [['rabbit_hide', 10], ['rabbit_foot', 10], ['raw_chicken', 10], ['feather', 10], ['string', 10], ['dusk_membrane', 2]],
};
export const HORSE = {
  maxTemper: 100, temperOnBuck: 5, rideCheck: 50,   // ridden untamed: each tick 1 in 50 it decides: rand(100) < temper tames, else +5 temper and a buck
  // feeding: [heal, temper, foal growth ticks]
  food: { wheat: [2, 3, 20], sugar: [1, 3, 30], apple: [3, 3, 60], golden_carrot: [4, 5, 60], golden_apple: [10, 10, 240], hay_bale: [20, 0, 180], straw_bale: [20, 0, 180] },   // straw bale: our hay block (blocks.js 171)
  donkey: { speed: 0.175, jump: 0.5 }, mule: { speed: 0.175, jump: 0.5 },   // donkeys and mules: fixed speed and jump, random health
  chestSlots: 15,
  // llamas: tamed by riding against a temper of 30; packs hold 3 x strength (1-3, rarely 4-5); fed wheat or hay
  llama: { maxTemper: 30, food: { wheat: [2, 3, 10], hay_bale: [10, 6, 90], straw_bale: [10, 6, 90] }, caravan: 9, caravanMax: 10, gap: 2.5 },
  pig: { speed: 0.25 },   // a saddled pig, steered with a carrot on a stick (boost costs the stick 7)
  baseSpeed: 0.225,   // the average horse; the riding code scales the mount's feel by speed / baseSpeed
};
// classic random rolls (generateMaxHealth, generateSpeed, generateJumpStrength)
export const horseHealth = (rnd = Math.random) => 15 + Math.floor(rnd() * 8) + Math.floor(rnd() * 9);          // 15..30
export const horseSpeed = (rnd = Math.random) => (0.45 + rnd() * 0.3 + rnd() * 0.3 + rnd() * 0.3) * 0.25;     // 0.1125..0.3375
export const horseJump = (rnd = Math.random) => 0.4 + rnd() * 0.2 + rnd() * 0.2 + rnd() * 0.2;               // 0.4..1.0
// a foal's stat: the average of both parents and one fresh random roll (classic before 1.20: (a + b + new) / 3)
export const inheritHorseStat = (a, b, fresh) => (a + b + fresh) / 3;
// blocks a horse clears with a jump strength (classic fit, about 1.1 at 0.5 and 5.3 at 1.0)
export const jumpBlocks = j => -0.1817584952 * j ** 3 + 3.689713992 * j ** 2 + 2.128599134 * j - 0.343930367;
// a held charge of t ticks (0..18+) as a share of the jump strength: 0.4 + 0.4 * t/18, full at 18 (classic 90% bar)
export const jumpCharge = t => (t >= 18 ? 1 : 0.4 + 0.4 * Math.max(0, t) / 18);

// ---------------------------------------------------------------- the realms (classic Java 1.20 values, our names)
// Lore & realms package (src/mobs/realm_folk.js, src/structgen/realm_*.js). Names: piglin = ember haggler,
// piglin brute = cinder thane, zombified piglin = greyed haggler, hoglin = cinder boar, zoglin = greyed boar,
// blaze = lampwraith, ghast = cinder imp, wither skeleton = charred skeleton, shulker = pale shell.
export const REALM = {
  // piglin: 16 hp, golden sword hit 8 (normal); admires gold 6 s; anger 30 s at 16 blocks; zombifies after 15 s outside its realm
  haggler: { health: 16, damage: 8, admireTicks: 120, angerTicks: 600, angerRange: 16, zombifyTicks: 300, goldArmorCalms: true,
    babyChance: 0.2, crossbowChance: 0.5, crossbowTicks: 40, boltPower: 1.4, weaponDrop: 0.085,           // 20% young (never grow), half carry crossbows; held weapon 8.5% (+1%/looting)
    bandRange: 8, greyFear: 6,                                                                            // a band counts its own against boars within 8; it backs from the greyed within 6
    soulRange: 8, soulRepel: ['soul_lantern', 'hanging_soul_lantern', 'soul_torch', 'soul_campfire', 'soul_fire', 'soul_wall_torch'] },
  thane: { health: 50, damage: 13, xp: 20 },                                  // brute: golden axe, always hostile, no barter
  greyed_haggler: { health: 20, damage: 8, angerTicks: 600, groupRange: 20, drops: { raw_meat: [0, 1, 1], gold_nugget: [0, 1, 1], gold_ingot: [1, 1, 0.025] } },
  // hoglin: 40 hp, 3-8 (normal), strong upward knock; breeds on crimson fungus; avoids warped fungus, portals, anchors within 7 blocks
  boar: { health: 40, damageMin: 3, damageMax: 8, knockUp: 0.5, repelRange: 7, outnumberRange: 8, herdAlert: 16, herdRange: 8, zombifyTicks: 300, breed: 'ember_fungus', repel: ['glimmer_fungus', 'ember_portal', 'soul_anchor'], drops: { cinder_pork: [2, 4, 1], leather: [0, 1, 1] }, xp: 5 },
  greyed_boar: { health: 40, damageMin: 3, damageMax: 8, drops: { raw_meat: [1, 3, 1] }, xp: 5 },
  // blaze: 20 hp, melee 6, a volley of 3 small fireballs (5 each), 0-1 rod (our ember core), 10 xp
  lampwraith: { health: 20, damage: 6, fireball: 5, volley: 3, volleyGap: 6, volleyCooldown: 100, windup: 60, hover: 3, keepMin: 6, keepMax: 12, drops: { ember_core: [0, 1, 1] }, xp: 10 },
  // ghast: 10 hp, fireball power 1, 0-2 gunpowder, 0-1 tear, 5 xp
  imp: { health: 10, blast: 1, impact: 6, returnDamage: 1000, drops: { wail_tear: [0, 1, 1], blast_powder: [0, 2, 1] }, xp: 5 },
  // wither skeleton: 20 hp, stone sword 8, wither 10 s, coal 0-1 (1/3), bones 0-2, skull 2.5%
  charred: { health: 20, damage: 8, witherTicks: 200, skull: 0.025, coal: 1 / 3, xp: 5 },
  // shulker: 30 hp, bullet 4, levitation 10 s, shell 50% (+6.25% per looting)
  shell: { health: 30, bullet: 4, levitationTicks: 200, shellChance: 0.5, perLooting: 0.0625 },
  glimmerArrow: { glowTicks: 200 },                                           // spectral arrow: glowing 10 s
  wings: { durability: 432, repair: 'dusk_membrane', mendPerMembrane: 108 },  // elytra: phantom membrane repairs 25% (108)
  // the piglin barter table (Java 1.16.2+): 18 entries, total weight 459
  barter: [
    ['enchanted_book', 5, 1, 1, { ench: 'soulstride' }], ['iron_boots', 8, 1, 1, { ench: 'soulstride' }],
    ['potion', 8, 1, 1, { potion: 'fire_ward' }], ['splash_potion', 8, 1, 1, { potion: 'fire_ward' }], ['potion', 10, 1, 1, { potion: 'water' }],
    ['iron_nugget', 10, 10, 36], ['rift_pearl', 10, 2, 4], ['string', 20, 3, 9], ['ember_quartz', 20, 5, 12],
    ['obsidian', 40, 1, 1], ['weeping_obsidian', 40, 1, 3], ['ember_charge', 40, 1, 1], ['leather', 40, 2, 4], ['ashsoil', 40, 2, 8],
    ['ember_brick', 40, 2, 8], ['glimmer_arrow', 40, 6, 12], ['gravel', 40, 8, 16], ['soot_stone', 40, 8, 16],
  ],
  // nether complexes: 27-chunk regions, 4 separation; fortress weight 2 : bastion 3. Bastion kinds equal
  complex: { region: 432, fortress: 2, bastion: 3, bastionKinds: ['housing', 'stables', 'treasure', 'bridge'] },
  // fortress-bounds spawns (classic): blaze 10, zombified piglin 5, wither skeleton 8, skeleton 2, magma cube 3
  fortressSpawns: { lampwraith: 10, greyed_haggler: 5, cinder_skeleton: 8, bone_archer: 2, magma_blob: 3 },
};

// ---- food freshness (src/magic/freshness.js; Leif: "food must last so much longer ... even meat like 10 days")
// in-game days each kind stays FRESH; it then stays stale as long again, spoiled as long again, then rots.
// First matching rule wins; Infinity keeps forever. Preservation multiplies the days.
export const FRESHNESS = {
  days: [
    [/^elixir_|^golden_|honey|hardtack|^dried_kelp$|^rotten_food$|^salt$/, Infinity],
    [/^raw_|^mutton$|^minced_|^chicken_cuts$|^fish_slice$|^silverfin$|^rosefin$|^glassfish$|^spinepuff$|^spider_eye$|^ham$|^bacon$|^cinder_pork$/, 10],
    [/^cooked_|^steak$|^seared_|^beef_patty$|^baked_potato$|^fried_egg$|^smoked_/, 20],
    [/stew|soup|^kitchen_|_portion$|feast/, 12],
    [/bread|cookie|pie|cake|crust/, 15],
    [/apple|berr|melon|pumpkin_slice|tomato|riftbloom|fruit/, 15],
    [/carrot|potato|beetroot|cabbage|onion/, 40],
  ],
  defaultDays: 15,
  keep: { smoked: 4, dried: 4, salted: 4 },       // preserved: x4 on top
  // Leif 2026-11-27: "food shouldn't expire ... it should give a buff beyond baseline when it's fresh and warm".
  // Classic nutrition is the floor forever; per stage (steaming, warm, fresh, plain) a bonus on top: extra saturation
  // and a short pleasant effect [effect, level, ticks, chance]. Nothing spoils or rots.
  eat: [{ mul: 1, sat: 1.2, fx: [['comfort', 1, 1200, 1], ['mend', 1, 100, 1]] }, { mul: 1, sat: 0.8, fx: [['comfort', 1, 800, 1]] }, { mul: 1, sat: 0.4, fx: [['nourishment', 1, 600, 1]] }, { mul: 1, sat: 0, fx: [] }],
  steamTicks: 1200, warmTicks: 4800, freshDays: 1.5,   // just cooked (1 min), still warm (4 min), fresh (1.5 in-game days)
};
