// Emberwild procedural flora: data-driven wood families, flowers and ground plants (blocks 400-599),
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
import { registerFamilies, FAMILIES, FAMILY, FAMILY_DEFS } from './flora/materials.js';
import { registerPlants, FLOWERS, PLANTS, BLOCKS_TALL } from './flora/plants.js';
import { floraIdsUsed, FLORA_IDS } from './flora/ids.js';

registerFamilies();
registerPlants();

export { FAMILIES, FAMILY, FAMILY_DEFS, FLOWERS, PLANTS, BLOCKS_TALL, FLORA_IDS, floraIdsUsed };
export { plantColumn, lodTint } from './flora/place.js';
export { speciesFor, familySize, biomeKind, PROFILES } from './flora/species.js';
export { growTree, buildModel, EXTENT } from './flora/grow.js';
export { FLORA_PAINTERS } from './flora/paint.js';
