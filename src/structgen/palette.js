// Biome material palettes and age/decay. A palette is drawn per instance (so two castles in the same biome
// still differ in stone mix, roof, timber and trim), then an age (pristine / weathered / ruined) and the
// story's fate turn it into per-voxel choices: cracked and mossy variants, missing blocks, broken tops,
// charred timber, vines, rubble.
import { BY_NAME as B } from '../blocks.js';
import { H, SKIP } from './core.js';
import { FAMILY } from '../terrain/biomes.js';

// stair bases (id = base + dir; dir 0 +x high side, 1 -x, 2 +z, 3 -z)
export const STAIRS = () => ({ oak: 100, cobble: 104, brick: 108, slate: B.slate_stairs_0 ?? 108, clay: B.clay_tile_stairs_0 ?? 100 });
const ROOFS = {
  slate: () => ({ full: B.slate_tiles ?? B.cobblestone, stair: STAIRS().slate, slab: B.stone_slab, name: 'slate' }),
  clay: () => ({ full: B.clay_tiles ?? B.bricks, stair: STAIRS().clay, slab: B.bricks_slab ?? B.stone_slab, name: 'clay' }),
  thatch: () => ({ full: B.thatch, stair: -1, slab: B.thatch, name: 'thatch' }),
  shingle: () => ({ full: B.oak_planks, stair: 100, slab: B.oak_slab, name: 'shingle' }),
  stone: () => ({ full: B.cobblestone, stair: 104, slab: B.cobblestone_slab ?? B.stone_slab, name: 'stone' }),
  flat: () => ({ full: B.sandstone, stair: -1, slab: B.sandstone_slab ?? B.sandstone, name: 'flat' }),
  // copper by age: bright and waxed where it is kept, tarnished, weathered, verdigris green on old roofs
  copper: (stage = 0, waxed = false) => { const n = ['copper', 'tarnished_copper', 'weathered_copper', 'verdigris_copper'][stage], w = waxed ? 'waxed_' : ''; return { full: B[w + 'cut_' + n] ?? B.cut_copper ?? B.bricks, stair: B[w + 'cut_' + n + '_stairs_0'] ?? B.cut_copper_stairs_0 ?? 108, slab: B[w + 'cut_' + n + '_slab'] ?? B.cut_copper_slab ?? B.stone_slab, name: 'copper', stage }; },
};
// wood families present in the registry: planks, log, slab, fence
const WOOD = {
  oak: () => ({ planks: B.oak_planks, log: B.oak_log, slab: B.oak_slab, fence: B.oak_fence }),
  birch: () => ({ planks: B.birch_planks, log: B.birch_log, slab: B.birch_slab ?? B.oak_slab, fence: B.oak_fence }),
  pine: () => ({ planks: B.pine_planks, log: B.pine_log, slab: B.pine_slab ?? B.oak_slab, fence: B.oak_fence }),
  dusk: () => ({ planks: B.duskwood_planks, log: B.duskwood_log, slab: B.oak_slab, fence: B.oak_fence }),
  amber: () => ({ planks: B.amberwood_planks, log: B.amberwood_log, slab: B.oak_slab, fence: B.oak_fence }),
  canopy: () => ({ planks: B.canopy_planks, log: B.canopy_log, slab: B.oak_slab, fence: B.oak_fence }),
};
// stone families: [main, cracked, mossy], trims, foundation
const STONE = {
  grey: () => ({ main: [B.stone_bricks, B.cracked_stone_bricks, B.mossy_stone_bricks], rough: [B.cobblestone, B.cobblestone, B.mossy_cobblestone], trim: B.stone_bricks, slab: B.stone_slab, wall: B.stone_brick_wall ?? B.oak_fence, stair: 108, rstair: 104 }),
  rubble: () => ({ main: [B.cobblestone, B.cobblestone, B.mossy_cobblestone], rough: [B.cobblestone, B.gravel, B.mossy_cobblestone], trim: B.stone_bricks, slab: B.cobblestone_slab ?? B.stone_slab, wall: B.cobblestone_wall ?? B.oak_fence, stair: 104, rstair: 104 }),
  dusk: () => ({ main: [B.duskstone_bricks, B.cobbled_duskstone, B.mossy_stone_bricks], rough: [B.cobbled_duskstone, B.cobbled_duskstone, B.mossy_cobblestone], trim: B.polished_duskstone, slab: B.duskstone_brick_slab ?? B.stone_slab, wall: B.cobblestone_wall ?? B.oak_fence, stair: 108, rstair: 104 }),
  sand: () => ({ main: [B.sandstone, B.sandstone, B.carved_sandstone], rough: [B.sandstone, B.sand, B.sandstone], trim: B.carved_sandstone, slab: B.sandstone_slab ?? B.stone_slab, wall: B.cobblestone_wall ?? B.oak_fence, stair: 104, rstair: 104 }),
  mud: () => ({ main: [B.mud_bricks, B.mud_bricks, B.fired_clay], rough: [B.mud_bricks, B.mud, B.mud_bricks], trim: B.sandstone, slab: B.mud_brick_slab ?? B.stone_slab, wall: B.cobblestone_wall ?? B.oak_fence, stair: 104, rstair: 104 }),
  brick: () => ({ main: [B.bricks, B.bricks, B.mossy_stone_bricks], rough: [B.cobblestone, B.cobblestone, B.mossy_cobblestone], trim: B.stone_bricks, slab: B.bricks_slab ?? B.stone_slab, wall: B.stone_brick_wall ?? B.oak_fence, stair: 108, rstair: 104 }),
  keeper: () => ({ main: [B.lumen_bricks, B.cracked_lumen_bricks, B.mossy_lumen_bricks], rough: [B.mossy_cobblestone, B.cobblestone, B.mossy_lumen_bricks], trim: B.lumen_pillar, slab: B.stone_slab, wall: B.stone_brick_wall ?? B.oak_fence, stair: 108, rstair: 104 }),
};
// per-biome options (each instance draws one of each, weighted)
const BIOME_SETS = {
  temperate: { stone: { grey: 5, rubble: 2, brick: 1 }, wood: { oak: 4, birch: 1, pine: 1 }, roof: { clay: 3, slate: 3, thatch: 2, shingle: 2 }, plaster: 0.6 },
  birch: { stone: { grey: 4, brick: 2, rubble: 1 }, wood: { birch: 4, oak: 2 }, roof: { clay: 4, slate: 2, shingle: 2 }, plaster: 0.7 },
  north: { stone: { grey: 3, rubble: 4 }, wood: { pine: 5, oak: 1 }, roof: { slate: 5, shingle: 2, stone: 2 }, plaster: 0.3 },
  dark: { stone: { dusk: 4, grey: 2, rubble: 1 }, wood: { dusk: 5, oak: 1 }, roof: { slate: 5, shingle: 1 }, plaster: 0.45 },
  desert: { stone: { sand: 6, mud: 2 }, wood: { amber: 3, oak: 1 }, roof: { flat: 6, clay: 2 }, plaster: 0 },
  savanna: { stone: { mud: 4, sand: 2, rubble: 1 }, wood: { amber: 5 }, roof: { thatch: 4, clay: 3 }, plaster: 0.15 },
  jungle: { stone: { rubble: 4, grey: 2 }, wood: { canopy: 5 }, roof: { thatch: 5, shingle: 1 }, plaster: 0.1 },
  wet: { stone: { rubble: 3, dusk: 2 }, wood: { oak: 2, dusk: 2 }, roof: { thatch: 4, slate: 2 }, plaster: 0.3 },
};
const BIOME_GROUP = { plains: 'temperate', forest: 'temperate', meadow: 'birch', birch_forest: 'birch', pine_taiga: 'north', snowy_tundra: 'north', snowy_peaks: 'north', stony_peaks: 'north',
  snowy_beach: 'north', frozen_river: 'north', frozen_ocean: 'north', deep_frozen_ocean: 'north',
  dark_forest: 'dark', desert: 'desert', badlands: 'desert', savanna: 'savanna', rainforest: 'jungle', swamp: 'wet', gloamwood: 'dark', elderwood: 'temperate', veilwood: 'dark', mushroom_isles: 'wet', beach: 'temperate', river: 'temperate' };
// new biomes (src/terrain/biomes.js) name their parent in FAMILY: a cherry grove builds like a meadow
export const parentBiome = b => { let p = b, k = 0; while (!BIOME_GROUP[p] && FAMILY[p] && k++ < 4) p = FAMILY[p]; return p; };
export const biomeGroup = b => BIOME_GROUP[b] || BIOME_GROUP[parentBiome(b)] || 'temperate';

export const AGES = {
  pristine: { crack: 0.03, moss: 0.02, miss: 0, top: 0, vines: 0, rubble: 0, patch: 0.05 },
  weathered: { crack: 0.14, moss: 0.16, miss: 0.03, top: 0.06, vines: 0.05, rubble: 0.2, patch: 0.12 },
  ruined: { crack: 0.26, moss: 0.3, miss: 0.08, top: 0.2, vines: 0.16, rubble: 0.7, patch: 0.18 },
};

export const BANNER = ['crimson', 'azure', 'gold', 'sable'];

// draw a palette for one instance: rng = Rand, biome name, story, overrides {stone, wood, roof}
export function makePalette(rng, biome, story, o = {}) {
  const set = BIOME_SETS[o.group || biomeGroup(biome)];
  const stoneK = o.stone || rng.wpick(set.stone), woodK = o.wood || rng.wpick(set.wood), roofK = o.roof || rng.wpick(set.roof);
  const cuStage = roofK === 'copper' ? (story?.living ? (story?.age === 'pristine' ? 0 : 1) : story?.age === 'ruined' ? 3 : 2) : 0;
  const S = STONE[stoneK](), W = WOOD[woodK](), R = roofK === 'copper' ? ROOFS.copper(cuStage, !!story?.living) : ROOFS[roofK]();
  const age = AGES[o.age || story?.age || 'weathered'];
  const seed = (rng.id * 31 + 7) | 0;
  // instance-unique mix weights (how much rough stone shows in walls, how mossy this place is)
  const roughMix = rng.range(0, 0.35), mossBias = rng.range(0.6, 1.5), crackBias = rng.range(0.6, 1.4);
  const ban = BANNER[(story?.heraldry ?? rng.int(0, 3)) & 3];
  // the patch materials (drawn from the instance's own hash, not the stream: palettes stay as they were)
  const ph = H(rng.id | 0, 5, 7, 91), patchBias = 0.6 + ph * 0.9;
  const patchS = (['sand', 'mud', 'keeper', 'dusk'].includes(stoneK) ? [S.rough[0], S.main[2]] : [S.rough[0], STONE[ph < 0.33 ? 'rubble' : ph < 0.66 ? 'grey' : 'brick']().main[ph < 0.5 ? 0 : 1]]).filter(v => v !== undefined);
  const patchW = WOOD[Object.keys(WOOD)[Math.floor(H(rng.id | 0, 6, 8, 93) * 3)]]().planks;
  const P = {
    stoneK, woodK, roofK, S, W, R, age, seed, biome, story,
    plaster: rng.chance(set.plaster) ? (B.wattle_daub ?? B.white_wool) : 0,
    banner: (axisX) => B['banner_' + ban + (axisX ? '_x' : '_z')] ?? (B[ban === 'azure' ? 'blue_wool' : ban === 'gold' ? 'yellow_wool' : ban === 'sable' ? 'black_wool' : 'red_wool']),
    bannerName: ban,
    carpet: B[{ crimson: 'red_carpet', azure: 'blue_carpet', gold: 'yellow_carpet', sable: 'black_carpet' }[ban]] ?? B.red_wool,
    wool: B[{ crimson: 'red_wool', azure: 'blue_wool', gold: 'yellow_wool', sable: 'black_wool' }[ban]] ?? B.red_wool,
    glass: B.glass_pane, bars: B.iron_bars ?? B.oak_fence, chain: B.iron_chain ?? B.oak_fence,
    lantern: B.old_lantern, chandelier: B.chandelier ?? B.old_lantern,
    // wall stone at a voxel (main course), with age variants
    // repairs: coherent patches (2-3 blocks across) of another stone or another wood, more on older walls
    stone(x, y, z) {
      if (patchS && H(x >> 1, (y + (x & 1)) >> 1, z >> 1, seed + 31) < age.patch * patchBias) return patchS[H(x, y, z, seed + 32) < 0.5 ? 0 : 1];
      const h = H(x, y, z, seed);
      const m = h < age.moss * mossBias ? 2 : h < (age.moss * mossBias + age.crack * crackBias) ? 1 : 0;
      if (H(x, y, z, seed + 5) < roughMix) return S.rough[m];
      return S.main[m];
    },
    rough(x, y, z) { const h = H(x, y, z, seed + 1); return S.rough[h < age.moss * mossBias * 1.4 ? 2 : h < 0.5 ? 1 : 0]; },
    trim(x, y, z) { return H(x, y, z, seed + 2) < age.moss * 0.5 ? S.main[2] : S.trim; },
    plank(x, y, z) { if (patchW && H(x >> 1, y >> 1, z >> 1, seed + 33) < age.patch * patchBias * 0.8) return patchW; return story && story.flags.burn && H(x, y, z, seed + 3) < story.flags.burn * 0.35 * (story.severity || 0.5) ? (B.charred_planks ?? W.planks) : W.planks; },
    log(x, y, z) { return story && story.flags.burn && H(x, y, z, seed + 4) < story.flags.burn * 0.3 * (story.severity || 0.5) ? (B.charred_planks ?? W.log) : W.log; },
  };
  return P;
}

// ---------- decay ----------
// Decay decides, per voxel, whether an authored block survives. It combines a noisy broken top line
// (walls lose their upper courses), random missing blocks, planned collapse holes (spheres) and the
// story's breach. All pure functions of position.
export class Decay {
  constructor(P, rng, story) {
    this.P = P; this.a = P.age; this.seed = P.seed + 99; this.holes = []; this.story = story;
    this.on = P.age.miss > 0 || P.age.top > 0;
  }
  hole(x, y, z, r) { this.holes.push([x, y, z, r * r]); }
  // keep a block of a wall whose design top is `top` (y) at column (x,z); base = wall foot
  keep(x, y, z, top = 1e9, base = -1e9) {
    if (!this.on) return true;
    for (const [hx, hy, hz, r2] of this.holes) { const dx = x - hx, dy = y - hy, dz = z - hz; if (dx * dx + dy * dy * 0.7 + dz * dz < r2 * (0.75 + H(x, y, z, this.seed + 7) * 0.5)) return false; }
    if (top < 1e9) {
      const span = Math.max(1, top - base);
      // the top weathers back in a coherent, stepped line (old walls lose their crowns, not their middles)
      const lost = this.a.top * span * (0.25 + 0.75 * (0.5 + 0.5 * Math.sin(x * 0.37 + z * 0.29 + this.seed))) * (0.7 + 0.6 * H(x >> 1, 0, z >> 1, this.seed + 3));
      if (y > top - lost) return false;
    }
    // loose blocks go only from the top band (crumbled parapets and eaves); the load-bearing body of a wall stays
    const hf = top < 1e9 ? Math.max(0, Math.min(1, (y - base) / Math.max(1, top - base))) : 0.5;
    if (hf < 0.75) return true;
    return H(x, y, z, this.seed) >= this.a.miss * (hf - 0.5) * 3;
  }
  // wall paint: stone if it survives, else air
  wall(x, y, z, top, base, b) { return this.keep(x, y, z, top, base) ? b : 0; }
  vine(x, y, z) { return H(x, y, z, this.seed + 11) < this.a.vines; }
}
export { SKIP };
