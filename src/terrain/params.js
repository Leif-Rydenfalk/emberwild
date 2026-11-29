// Terrain experiment switches (v6). Every experiment sits behind a flag so before/after renders are one toggle.
export const TP = {
  naturalWater: true,    // ragged, breathing river banks and lake shores (coves, shelves, islands, bars, patchy beds, reeds)
  warpClimate: true,     // two-scale domain warp of the climate fields -> lobed, interlocking biome borders
  ecotones: true,        // fine ragged jitter on climate -> interleaved patches along borders
  riparian: true,        // river woods through dry biomes, oases around desert water
  aspectSnow: true,      // snow reaches lower on cold-facing slopes
  erosionHills: true,    // derivative-damped fbm: smooth valleys, sharp crests, drainage-like gullies
  landmarkPeaks: true,   // rare lone peaks on the thirds of 6.4 km cells
  canyons: true,         // stepped canyons through dry uplands and mesas
  fjords: true,          // deep sea-filled river valleys on cold mountain coasts
  seaStacks: true,       // rock stacks off the coast
  withering: true,       // war (ash fields, craters) and plague (blighted woods) zones
  features: true,
  compose: true,
  crystal: true,
  caves: true,
  valley: true,          // the guarded valley near spawn (compose/valley.js)
  details: true,         // detail layer: roads, waterfalls, decals, story details (compose/detail.js)           // caves v7 (terrain/caves.js)         // the Lumen Growth crystal networks         // composition layer: scenes, story elements, transition belts
  deep: true,            // src/deep: the bedrock floor at y -1025 and the endless Deep below (levels, caverns, abysses, cities, roads, shafts)
  underworld: true,      // plan3d: underground sites (holds, villages, lost cities, mazes, fortresses) and their route network
  vegetation: true,      // debug: false renders bare terrain + features        // 3D natural-feature registry (arches, spires, geodes, ...)
};
