// Tree <-> ground transitions as composable rules. Each rule is { id, stage, test(info), apply(info, api) }:
//   stage 'surface': may swap the ground block under a canopy (forest floor, needle mat, moss)
//   stage 'ground' : may place one thing in the air cell above ground; first rule that places wins
// plus two density modifiers (grass and understory) used by the generic ground pass. A composition
// framework can import TRANSITIONS, reorder / filter / extend it, and pass it back via ctx.transitions.
//
// info (built per column by place.js):
//   kind, sc ('fertile'|'snowy'|...), magic, wet, shade (leaves overhead), canopies (count),
//   near: { d, reach, conifer, age, log, leaves, sapling, dry, litter } nearest tree (or null), t = 1 - d/reach
//   (1 at the trunk, 0 at the crown rim), rim = d - reach (sunny band outside the crown), edge (forest edge)
//   h: [h0..h5] independent hashes in [0,1) for this column
import { BY_NAME } from '../blocks.js';
import { PLANTS } from './plants.js';
import { GROUND } from './ground.js';

const WET = new Set(['dark', 'rainforest', 'swamp', 'magical']);
const DRY = new Set(['savanna', 'desert', 'badlands']);

export const TRANSITIONS = [
  // composition belts (ctx.compose = { kind, weight } from src/terrain/compose): rims of scenes/elements
  { id: 'compose-edge', stage: 'ground',
    test: i => !!(i.compose && i.compose.weight > 0.05),
    apply(i, api) {
      const w = i.compose.weight, h = i.h[3], q = i.h[4];
      switch (i.compose.kind) {
        case 'bloom': return h < 0.4 * w ? api.flower() : false;
        case 'overgrowth': return h < 0.35 * w ? api.put(q < 0.35 ? PLANTS.fern : q < 0.55 ? PLANTS.berry_bush : q < 0.7 ? PLANTS.blossom_shrub : PLANTS.tuft_lush_tall) : false;
        case 'litter': return h < 0.3 * w ? api.put(q < 0.5 ? GROUND.twigs : GROUND.dry_litter) : false;
        case 'ash': return h < 0.4 * w ? api.put(q < 0.7 ? GROUND.ashen_tuft : GROUND.twigs) : false;
        case 'glow': return h < 0.25 * w ? api.put(q < 0.4 ? PLANTS.glowfern : q < 0.7 ? PLANTS.glow_moss : PLANTS.crystal_sprout) : false;
        case 'mud': return h < 0.3 * w ? api.put(q < 0.6 ? PLANTS.rush : PLANTS.tuft_lush_tall) : false;
        case 'bones': case 'rubble': case 'talus': case 'shingle': case 'path': return h < 0.6 * w;   // keep the rim bare
      }
      return false;
    } },
  { id: 'canopy-floor', stage: 'surface',
    test: i => i.near && i.t > 0 && (i.sc === 'fertile' || i.sc === 'snowy') && !DRY.has(i.kind),
    apply(i, api) {
      // dithered: dense mat near the trunk, speckled out to the crown rim
      if (i.h[0] > 0.2 + 0.75 * i.t) return false;
      let id;
      if (i.near.conifer) id = i.sc === 'snowy' ? (i.t > 0.35 ? GROUND.frosted_needle_floor : 0) : GROUND.needle_floor;
      else if (i.sc === 'snowy') id = 0;   // broadleaves keep their snow
      else if (WET.has(i.kind)) id = i.t > 0.55 ? (i.magic ? BY_NAME.glowmoss_block ?? BY_NAME.moss_block : i.h[1] < 0.5 ? BY_NAME.moss_block : GROUND.forest_floor) : BY_NAME.leaf_litter ?? GROUND.forest_floor;
      else id = i.t > 0.6 && i.h[1] < 0.6 ? GROUND.forest_floor : BY_NAME.leaf_litter ?? GROUND.forest_floor;
      if (!id) return false;
      api.setSurface(id);
      return true;
    } },
  { id: 'dry-litter', stage: 'ground',
    test: i => i.near && i.t > 0 && DRY.has(i.kind),
    apply: (i, api) => i.h[2] < 0.15 + 0.5 * i.t ? api.put(GROUND.dry_litter) : false },
  { id: 'leaf-carpet', stage: 'ground',          // fallen leaves / petals strewn under broadleaf crowns
    test: i => i.near && i.t > 0 && i.near.litter && i.sc === 'fertile' && !DRY.has(i.kind),
    apply: (i, api) => i.h[2] < 0.05 + 0.3 * i.t * (i.near.age >= 1 ? 1 : 0.5) ? api.put(i.near.litter) : false },
  { id: 'twigs', stage: 'ground',
    test: i => i.near && i.t > 0 && i.near.age >= 0.9,
    apply: (i, api) => i.h[2] < 0.012 + 0.05 * i.t ? api.put(GROUND.twigs) : false },
  { id: 'trunk-shade-plants', stage: 'ground',   // ferns / mushrooms / moss hug the trunk, fading outward
    test: i => i.near && i.t > 0.25 && i.sc === 'fertile' && !DRY.has(i.kind),
    apply(i, api) {
      if (i.h[3] > 0.05 + 0.3 * i.t * i.t) return false;
      const q = i.h[4];
      if (i.magic) return api.put(q < 0.4 ? PLANTS.glowfern : q < 0.7 ? PLANTS.glowshroom : PLANTS.glow_moss);
      if (i.near.conifer) return api.put(q < 0.45 ? PLANTS.fern : q < 0.65 ? PLANTS.bracken : q < 0.85 ? PLANTS.chanterelle : PLANTS.moss_carpet);
      return api.put(q < 0.5 ? PLANTS.fern : q < 0.65 ? PLANTS.tan_cap : q < 0.75 ? PLANTS.spotted_toadstool : q < 0.9 ? PLANTS.moss_carpet : PLANTS.berry_bush);
    } },
  { id: 'seedling-ring', stage: 'ground',        // saplings in the light just outside mature crowns
    test: i => i.near && i.near.age >= 0.9 && i.rim > -0.5 && i.rim < 3 && !i.shade && i.sc !== 'sandy',
    apply: (i, api) => i.h[3] < 0.018 ? api.seedling(i.near) : false },
  { id: 'rim-flowers', stage: 'ground',           // flowers crowd the sunny canopy rim
    test: i => i.near && i.rim >= 0 && i.rim < 2.5 && !i.shade && i.sc === 'fertile',
    apply: (i, api) => i.h[3] < 0.09 ? api.flower() : false },
  { id: 'edge-shrubs', stage: 'ground',           // shrubs and berry bushes where forest meets open ground
    test: i => i.edge && !i.shade && i.sc === 'fertile',
    apply: (i, api) => i.h[3] < 0.03 ? api.put(i.h[4] < 0.45 ? PLANTS.berry_bush : i.h[4] < 0.75 ? PLANTS.blossom_shrub : api.leafBush()) : false },
];

// grass thins in deep shade (and under conifer needle mats almost vanishes)
export function grassFactor(i) {
  if (!i.shade) return 1;
  const t = i.near ? Math.max(0, i.t) : 0.3;
  return Math.max(0.04, (i.canopies > 1 ? 0.25 : 0.55) - 0.45 * t) * (i.near && i.near.conifer ? 0.4 : 1);
}
// shade-tolerant understory is densest near trunks
export const understoryFactor = i => i.shade ? 1.2 + 2.2 * (i.near ? Math.max(0, i.t) : 0) : 0.25;
