// Emberwild procedural flora: data-driven wood families, flowers and ground plants (blocks 400-599,
// compound multi-plant cells 680-759),
// a species generator that gives every biome a family of 3-8 tree species per world seed, a tree
// builder covering 12 crown shapes, and the column planter worldgen calls.
//
// Usage from worldgen (per column, after terrain):
//   import { plantColumn } from './flora.js';
//   plantColumn({ seed, dim: 'overworld', wx, wz, lx, lz, surfaceY, surfaceBlock, biome,
//     climate: { temp, humid, magic }, set: (x, y, z, id, force) => ..., get: (x, y, z) => id,
//     rand: k => hash3(wx, k, wz, seed), sample: (wx, wz) => ({ surfaceY, biome, climate, surfaceBlock, water }) });
// `sample` is optional but strongly recommended: trees anchored in neighbouring columns use it for
// their ground height / biome, so a tree crossing a chunk border is identical on both sides.
//
// Load order matters: importing this module registers every flora block and painter. Import it in
// the same place on the main thread and in the worker (worldgen.js imports it) so ids agree.
import { registerFamilies, FAMILIES, FAMILY, FAMILY_DEFS, floraVariantPlan } from './flora/materials.js';
import { registerPlants, FLOWERS, PLANTS, BLOCKS_TALL } from './flora/plants.js';
import { floraIdsUsed, compoundIdsUsed, FLORA_IDS } from './flora/ids.js';
import { finalizeDrops, dropsOf } from './flora/drops.js';
import { registerCompounds, COMPOUNDS, compoundOf } from './flora/compound.js';
import { registerGround, GROUND } from './flora/ground.js';
import { registerLitter, registerTreeTiles, LITTER } from './flora/litter.js';
import { registerPlantStates, installPlantActions } from './flora/interact.js';

registerFamilies();     // 400..
registerPlants();       // ..587
registerGround();       // 588..592 forest floors, needle mats, litter, twigs
registerLitter();       // 30700..30704 strewn leaves / petals under broadleaf crowns
finalizeDrops();        // drop / dropChance / dropN / drops on every flora block
registerTreeTiles();    // 30705..30709 needle carpets, 30710.. leaf undersides (after finalizeDrops)
registerPlantStates();  // 30740..30760 picked/bare plant states, fruiting leaves, glow berries (flora/interact.js)
installPlantActions();  // right-click harvest, shears, resin, prickly bushes, extra bone meal
registerCompounds();    // 680..759 multi-plant cells (`parts`, `drops` = every part's drops)

export { FAMILIES, FAMILY, FAMILY_DEFS, FLOWERS, PLANTS, BLOCKS_TALL, FLORA_IDS, floraIdsUsed, compoundIdsUsed, COMPOUNDS, compoundOf, dropsOf, GROUND, LITTER, floraVariantPlan };
export { TRANSITIONS } from './flora/transitions.js';
export { harvest, extraBoneMeal, buildActions, ACT as PLANT_ACTIONS } from './flora/interact.js';
// plug into the composition layer (scene elements with renderer 'flora': bloom_glade, dead_grove)
import { registerRenderer } from './terrain/compose/registry.js';
import { FLORA_RENDERER } from './flora/place.js';
registerRenderer('flora', FLORA_RENDERER);
export { plantColumn, lodTint, lodCanopy, lodLeaves, lodLog, prewarmFlora, treesIn, treesFar } from './flora/place.js';
export { speciesFor, familySize, biomeKind, PROFILES } from './flora/species.js';
export { growTree, buildModel, ageSpecies, featureModel, EXTENT, GEXTENT, UEXTENT, AGES } from './flora/grow.js';
export { FLORA_PAINTERS } from './flora/paint.js';
export { vegSeed, vegSpec, vegInstance, vegBlades, bladeSegments, vegTable, VEG_STRIDE, SPEC_STRIDE, BLADE_STRIDE } from './flora/vegparams.js';
