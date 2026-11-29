// structgen: the structure and dungeon generator system.
//
//   core.js      Plan (ordered, layered paint ops with world boxes, a chunk-bucket index, markers),
//                Ctx (clipped painter), Occ (occupancy grid), Rand (seeded by instance id + world seed)
//   jigsaw.js    piece grammar: connectors, rotation/mirroring, collision, depth/count/size limits
//   dungeon.js   BSP rooms + tree corridors + loop edges, roles by graph distance
//   arch.js      terrain adaptation (levelling, terracing, foundations), roofs, towers, curtain walls
//   palette.js   biome x age material palettes, Decay (broken tops, holes, missing blocks)
//   interior.js  furniture sets per room type; chest / lore / cage markers
//   story.js     lore-driven story per instance (src/lore), mapped to builder flags
//   castle.js village.js houses.js manor.js mine.js ruins.js sites.js   the kinds
//
// A plan is built once per instance and cached; plan.emit(sink, box) writes only what lies inside a
// query box (a 16^3 section or a column), so a structure crossing many chunks is cut identically.
// Each kind is also a composable scene element (ELEMENTS) that a region planner can place directly.
import { RUIN_KINDS, fateFor, applyFate } from './evil.js';
import { planCastle } from './castle.js';
import { planVillage } from './village.js';
import { planManor } from './manor.js';
import { planMine } from './mine.js';
import { planDungeon } from './dungeon.js';
import { planRuin } from './ruins.js';
import { planHomestead, planBattlefield, planSiegeCamp, planPlaguePit } from './sites.js';
import { hash3 } from '../noise.js';
import { planWarBeast } from './warbeast.js';
import { planShrine, planWaystation, planInn, planFishingHut, planLighthouse } from './wayside.js';
import { planCitadel, planShipwreck } from './sea.js';
import { planRealmRoads } from './land.js';
import { planRuinedGate, planOceanRuin, planBuriedTreasure, planDesertWell, planFossil, planValleyGate, planDungeonRoom } from './classic.js';
import { EMPIRE_PLANNERS, EMPIRE_ELEMENTS, EMPIRE_SCENE } from './empire.js';   // empire seats, outposts, war camps (empires builder)
import { RELIC_PLANNERS, RELIC_ELEMENTS } from './relics.js';
import { ARCANE_PLANNERS, ARCANE_ELEMENTS } from './arcane.js';   // magical architecture: flying castles, levitating rings, obelisks, portals, gothic march gates   // dark-fantasy set pieces: colossi, god bones, spires, belfries, ossuaries, crags, chasms

export const PLANNERS = {
  castle: planCastle, settlement: planVillage, village_ruin: planVillage, manor: planManor, mine: planMine, dungeon: planDungeon,
  tower: planRuin, hall: planRuin, homestead: planHomestead, burned_farmstead: planHomestead,
  battlefield: planBattlefield, siege_camp: planSiegeCamp, plague_pit: planPlaguePit, ruined_gate: planRuinedGate,
  ocean_ruin: planOceanRuin, buried_treasure: planBuriedTreasure, desert_well: planDesertWell, fossil: planFossil, valley_gate: planValleyGate, dungeon_room: planDungeonRoom, citadel: planCitadel, shipwreck: planShipwreck, realm_roads: planRealmRoads,
  shrine: planShrine, waystation: planWaystation, inn: planInn, fishing_hut: planFishingHut, lighthouse: planLighthouse,
  war_beast: planWarBeast,
  ...EMPIRE_PLANNERS,
  ...RELIC_PLANNERS,
  ...ARCANE_PLANNERS,
};
export const isStructgenKind = k => k in PLANNERS;

// ---- plan cache (by kind + id + seed); plans are small closures, a few dozen fit easily ----
const CACHE = new Map();
export function planFor(site, terrain, seed) {
  const kind = site.kind || site.type;
  if (site.plan && site.plan._seed === seed) return site.plan;
  const key = kind + ':' + site.id + ':' + seed + ':' + site.x + ':' + site.z;
  let p = CACHE.get(key);
  if (!p) {
    p = PLANNERS[kind](site, terrain, seed);
    if (RUIN_KINDS.has(kind) && !p.story?.ruin) applyFate(p, site, fateFor(site, p.story));   // looted, or held by evil (evil.js)
    p._seed = seed;
    CACHE.set(key, p);
    if (CACHE.size > 192) CACHE.delete(CACHE.keys().next().value);   // dense layers: a chunk's neighbourhood holds many plans
  } else { CACHE.delete(key); CACHE.set(key, p); if (p.site !== site && p.site.r) site.r = p.site.r; }
  site.plan = p;
  return p;
}

// ---- composable scene elements (for a region planner such as src/terrain/compose) ----
// footprint: radius range in blocks (the max is the true extent of everything a build writes, tested); needs: what the land must offer; relations it can take part in;
// joins: how its edges blend into neighbours.
export const ELEMENTS = {
  castle: { footprint: [40, 100], needs: { dry: true, prominence: 'prefer', slope: 'hill ok', biomes: 'any but ocean' }, relations: ['overlooks', 'guards', 'frames', 'leads-to'], joins: { road: 'gate', rubbleFan: true, overgrowth: 'forest', moat: 'flat land' }, living: 0.1 },
  settlement: { footprint: [30, 80], needs: { dry: true, flat: 14, biomes: ['plains', 'meadow', 'forest', 'birch_forest', 'pine_taiga', 'snowy_tundra', 'desert', 'savanna'] }, relations: ['near-water', 'leads-to', 'below'], joins: { road: 'lanes', fields: true, overgrowth: 'fields' }, living: 1 },
  village_ruin: { footprint: [30, 80], needs: { dry: true, flat: 14 }, relations: ['near-water', 'leads-to', 'below'], joins: { road: 'lanes', fields: true, overgrowth: 'forest' }, living: 0 },
  manor: { footprint: [28, 72], needs: { dry: true, flat: 10 }, relations: ['secluded', 'overlooks', 'leads-to'], joins: { road: 'drive', garden: true, overgrowth: 'forest' }, living: 0.05 },
  homestead: { footprint: [14, 32], needs: { dry: true, flat: 4 }, relations: ['near-water', 'secluded', 'leads-to'], joins: { road: 'path', fields: true }, living: 0.15 },
  burned_farmstead: { footprint: [14, 32], needs: { dry: true, flat: 4 }, relations: ['near-road'], joins: { ashField: true }, living: 0 },
  mine: { footprint: [60, 102], needs: { dry: true, depth: 24 }, relations: ['in-hill', 'below'], joins: { spoil: 'downhill', road: 'path' }, living: 0 },
  dungeon: { footprint: [16, 30], needs: { depth: 14 }, relations: ['below', 'guards'], joins: { entrance: 'surface stair' }, living: 0 },
  tower: { footprint: [8, 40], needs: { dry: true }, relations: ['overlooks', 'marks'], joins: { rubbleFan: true }, living: 0 },
  hall: { footprint: [12, 40], needs: { dry: true, flat: 3 }, relations: ['secluded', 'marks'], joins: { rubbleFan: true, overgrowth: 'forest' }, living: 0 },
  battlefield: { footprint: [18, 36], needs: { dry: true, open: true }, relations: ['below', 'near-road'], joins: { churned: true }, living: 0 },
  siege_camp: { footprint: [16, 26], needs: { dry: true }, relations: ['faces'], joins: { trampled: true }, living: 0 },
  ocean_ruin: { footprint: [8, 30], needs: { water: 'ocean floor' }, relations: ['below', 'near-shore'], joins: { kelp: true }, living: 0 },
  buried_treasure: { footprint: [1, 4], needs: { beach: true }, relations: ['hidden', 'charted'], joins: {}, living: 0 },
  desert_well: { footprint: [3, 4], needs: { desert: true }, relations: ['near-road'], joins: {}, living: 0 },
  fossil: { footprint: [4, 14], needs: { depth: 9 }, relations: ['below'], joins: {}, living: 0 },
  war_beast: { footprint: [24, 50], needs: { dry: true }, relations: ['guards'], joins: {}, living: 0 },
  realm_roads: { footprint: [0, 2560], needs: {}, relations: ['leads-to'], joins: { road: true }, living: 0 },
  shipwreck: { footprint: [10, 32], needs: { coast: true }, relations: ['near-shore', 'charted'], joins: { kelp: true }, living: 0 },
  citadel: { footprint: [30, 36], needs: { water: 'deep ocean' }, relations: ['below', 'guards'], joins: { kelp: true }, living: 0 },
  dungeon_room: { footprint: [4, 6], needs: { depth: 10 }, relations: ['below'], joins: {}, living: 0 },
  shrine: { footprint: [3, 6], needs: {}, relations: ['near-road'], joins: {}, living: 0 },
  waystation: { footprint: [5, 8], needs: {}, relations: ['near-road'], joins: {}, living: 0.25 },
  inn: { footprint: [14, 30], needs: { road: 'near' }, relations: ['near-road'], joins: { road: 'yard' }, living: 0.25 },
  fishing_hut: { footprint: [6, 16], needs: { water: 'shore' }, relations: ['near-water'], joins: { jetty: true }, living: 0.25 },
  lighthouse: { footprint: [5, 12], needs: { coast: true }, relations: ['overlooks'], joins: {}, living: 0.25 },
  valley_gate: { footprint: [20, 40], needs: { slot: 'valley mouth' }, relations: ['guards', 'frames'], joins: { rubbleFan: true }, living: 0 },
  ruined_gate: { footprint: [8, 16], needs: { any: 'land or shallow sea' }, relations: ['marks', 'near-road'], joins: { scorch: true }, living: 0 },
  ...EMPIRE_ELEMENTS,
  ...RELIC_ELEMENTS,
  ...ARCANE_ELEMENTS,
  plague_pit: { footprint: [8, 24], needs: { dry: true }, relations: ['outside', 'near-road'], joins: { fence: true }, living: 0 },
};
// place an element chosen by a scene planner: element { kind, x, z, y?, id?, living?, biome? }, ctx { terrain, seed }
export function placeFromScene(element, ctx) {
  const kind = element.kind;
  if (!PLANNERS[kind]) return null;
  const T = ctx.terrain, seed = ctx.seed | 0;
  const id = element.id ?? ((hash3(element.x | 0, 31, element.z | 0, seed) * 2147483647) | 0);
  const site = { type: kind, kind, x: element.x | 0, z: element.z | 0, y: element.y ?? T.ground(element.x | 0, element.z | 0), r: (ELEMENTS[kind]?.footprint?.[1]) || 30, id, living: !!element.living, biome: element.biome, scene: element };
  if (kind === 'mine') site.y = Math.min(site.y - 22, 34 + ((id >>> 3) % 40));
  if (kind === 'dungeon') site.y = Math.min(site.y - 14, 14 + ((id >>> 3) % 60));
  const plan = planFor(site, T, seed);
  return { site, plan };
}

// ---- loot by piece type (rooms and places); story loot hints are mixed in by lootAt ----
export const LOOT_ROOM = {
  armoury: [['iron_sword', 1], ['bow', 1], ['arrow', 16], ['iron_ingot', 4], ['iron_helmet', 1], ['iron_chestplate', 1], ['shield', 1], ['flint', 4]],
  barracks: [['bread', 4], ['arrow', 10], ['leather', 3], ['old_coin', 3], ['torch', 6], ['string', 3], ['iron_ingot', 2]],
  treasury: [['gold_ingot', 6], ['old_coin', 10], ['skycrystal', 2], ['golden_apple', 1], ['gold_block', 1], ['tarnished_key', 1], ['book', 2]],
  kitchen: [['bread', 6], ['apple', 4], ['wheat', 6], ['raw_meat', 3], ['bowl', 2], ['sugar', 3]],
  store: [['coal', 8], ['wheat', 8], ['string', 4], ['torch', 8], ['flint', 3], ['leather', 2], ['bread', 3]],
  cellar: [['coal', 8], ['apple', 4], ['potato', 6], ['carrot', 6], ['bread', 3]],
  cell: [['bone', 6], ['string', 2], ['old_coin', 1], ['faded_letter', 1]],
  crypt: [['bone', 8], ['old_coin', 6], ['gold_ingot', 2], ['book', 1], ['keeper_token', 1], ['candle', 2]],
  smithy: [['iron_ingot', 6], ['coal', 10], ['iron_pickaxe', 1], ['iron_axe', 1], ['flint', 3], ['gold_ingot', 1]],
  house: [['bread', 3], ['apple', 3], ['wheat_seeds', 5], ['torch', 4], ['string', 3], ['old_coin', 2], ['faded_letter', 1]],
  bedroom: [['book', 2], ['old_coin', 4], ['gold_ingot', 1], ['faded_letter', 1], ['candle', 2], ['string', 2]],
  library: [['book', 4], ['enchanted_book', 1], ['faded_letter', 2], ['candle', 3]],
  mine: [['torch', 12], ['coal', 8], ['iron_ingot', 4], ['bread', 3], ['gold_ingot', 2], ['azurite', 4], ['iron_pickaxe', 1], ['blastkeg', 2]],
  siege_camp: [['arrow', 16], ['bread', 4], ['iron_ingot', 3], ['old_coin', 6], ['iron_sword', 1], ['bow', 1]],
  ruin: [['torch', 4], ['bone', 3], ['old_coin', 3], ['keeper_token', 1], ['lens_shard', 1], ['iron_ingot', 2], ['book', 1], ['azurite', 3]],
};

// ---- adapter for the composition layer (src/terrain/compose): registerRenderer('structgen', sceneRenderer())
// maps its structure elements to structgen kinds; elements it does not know are left to others.
export const SCENE_KIND = { castle_ruin: 'castle', siege_camp: 'siege_camp', burned_village: 'village_ruin', ruined_watchtower: 'tower', hermitage: 'homestead', ...EMPIRE_SCENE };
export function sceneRenderer(terrainOf) {
  return {
    build(cv, el, scene, gen) {
      if (el.slot) { const f = fillSlot(el.slot, { terrain: terrainOf(gen), seed: gen.seed }); if (f) f.plan.emit(cv, cv.ox, 1, cv.oz, cv.ox + 15, 383, cv.oz + 15); return; }
      const kind = SCENE_KIND[el.name] || (PLANNERS[el.kind] ? el.kind : null);
      if (!kind) return;
      const r = placeFromScene({ kind, x: el.x, z: el.z, y: kind === 'castle' || kind === 'village_ruin' ? undefined : el.y, id: el.id, living: false }, { terrain: terrainOf(gen), seed: gen.seed });
      if (r) r.plan.emit(cv, cv.ox, 1, cv.oz, cv.ox + 15, 383, cv.oz + 15);
    },
  };
}

// ---- slots from region compositions (src/terrain/compose; e.g. the guarded valley) ----
// The worldgen builder plans the landscape and hands structgen slots; structgen fills each with a unique,
// story-driven build. A slot: { kind, x, z, y?, id?, facing (dir 0..3 the approach comes from / the valley
// opens toward), span? (half-width of a valley mouth), approach? ([[x, z], ...] path to follow), river?
// ([[x, z], ...] to lay a village along), story? (lore kind or event hint), dark? (a dark power holds it) }.
// Kinds: dark_castle | castle (on the overlook), valley_gate | gatehouse_ruin (across the mouth),
// village_ruin (along the river), mine_mouth (an adit in a slope facing `facing`), and any PLANNERS kind.
export const SLOT_KIND = { dark_castle: 'castle', castle: 'castle', valley_gate: 'valley_gate', gatehouse_ruin: 'valley_gate', village_ruin: 'village_ruin', village: 'village_ruin', mine_mouth: 'mine', mine: 'mine', monastery: 'hall', watchtower: 'tower' };
export function fillSlot(slot, ctx) {
  const kind = SLOT_KIND[slot.kind] || (PLANNERS[slot.kind] ? slot.kind : null);
  if (!kind) return null;
  const T = ctx.terrain, seed = ctx.seed | 0, id = slot.id ?? ((hash3(slot.x | 0, 37, slot.z | 0, seed) * 2147483647) | 0);
  const site = { type: kind, kind, x: slot.x | 0, z: slot.z | 0, y: slot.y ?? T.ground(slot.x | 0, slot.z | 0), id, r: (ELEMENTS[kind]?.footprint?.[1]) || 30, living: false, slot,
    dark: slot.dark || slot.kind === 'dark_castle', facing: slot.facing, approach: slot.approach, span: slot.span, river: slot.river };
  if (kind === 'mine') {
    // the adit faces out of the slope; the workings lie 14 blocks into the hill at the mouth's level
    const [fx, fz] = [[1, 0], [-1, 0], [0, 1], [0, -1]][slot.facing ?? 0], my = slot.y ?? T.ground(slot.x | 0, slot.z | 0) + 1;
    site.adit = { x: slot.x | 0, z: slot.z | 0, facing: slot.facing ?? 0 }; site.x = (slot.x | 0) - fx * 14; site.z = (slot.z | 0) - fz * 14; site.y = my; site.r = 70;
  }
  if (kind === 'hall' || kind === 'tower') site.kind = site.type = kind;
  return { site, plan: planFor(site, T, seed) };
}
