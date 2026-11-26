# Emberwild v3 plan (2026-11-26)

Leif's words (2026-11-26, ops-1 session): "the world generation and story is so bad ... the main story has already happened ... you're just an environmental effect like everything else exploring the ruin of a past story ... building a house gives you so much ... don't make a typed quest system ... ambiguous, defined but not obvious ... upgrade the world generation and make a LOD system ... infinite field of view and see extremely far and see mountains and valleys and rivers and lakes, not just one block size, make many ... make a smarter chunk system than minecraft, make it possible to handle billions of voxels, make a proper illumination system ... make sure my progress and inventory is saved, do not save the current world gen because it's trash."

Boundary: same kind of game (genre mechanics, environmental storytelling), original content. Never copy Minecraft's names, art, structures or story one-to-one.

## File ownership (do not edit files you do not own; ask in your report instead)

| owner | files |
|---|---|
| engine | src/world.js, src/worker.js, src/physics.js, new src/chunkstore.js, new src/light.js; narrow edits in src/main.js / src/entities.js ONLY to replace hard-coded 128 heights and direct `c.data` access with the World API |
| worldgen | src/worldgen.js, new src/structures.js, src/blocks.js (append new blocks/items only, never renumber), src/textures.js (painters for new blocks) |
| lod | new src/lod.js, new src/lodworker.js; one hook in src/main.js marked `// LOD hook` |
| lead session | src/story.js -> src/advancements.js, src/ui.js, src/main.js (everything else), saves |

## Frozen interface: src/worldgen.js

```js
export const CW = 16;            // chunk width
export const WORLD_H = 384;      // world height, y in [0, 384)
export const SEA = 120;          // sea level (overworld)
export const GEN_VERSION = 3;    // bump whenever generation changes; saves from an older version keep the player, drop terrain
export const idx = (x, y, z) => x + (z << 4) + (y << 8);   // within a column
export const DIMS = ['overworld', 'ember', 'void'];
export class WorldGen {
  constructor(seed)
  generateColumn(dim, cx, cz) -> Uint16Array(16*16*WORLD_H)   // full column, layout idx()
  lodSample(dim, x, z) -> { h, r, g, b, water }  // h = surface height (float ok), rgb 0..1 surface colour, water = water surface y or -1; must be cheap (no 3D noise)
  column(x, z) -> { h, biome, ... }               // for debug overlay
  spawnPoint(dim) -> [x, y, z]
  shrineAt / structure queries are internal; structures.js exports placement used by generateColumn
}
```
Ember realm uses y 0..255 of the column, void isles may use the whole height. During the build the engine owner may keep calling the old `generate(dim,cx,cz)` name: worldgen keeps `generate` as an alias of `generateColumn`.

## Frozen interface: World (src/world.js), used by main.js, entities.js, physics.js, mods.js
get(x,y,z) (-1 = unloaded), def(x,y,z), set(x,y,z,b), setMany(list), top(x,z,from?), skyExposed(x,y,z), lightNear(x,y,z,r), loadedAt(x,z), key(cx,cz), chunks (Map key -> {cx,cz,...}), modified (persisted edits), remeshAll(), setDim(dim), update(px,pz), pump(ms), rd, rdCur, stats, worker.postMessage broadcast, blockListeners, uniforms, mats, setAtlas(tex), randomBlocks(cx,cz,n, fn(x,y,z,id)) [NEW: replaces main.js randomTicks reading c.data].
`modified` must persist only player edits (sparse) so a worldgen change can drop them cleanly.
