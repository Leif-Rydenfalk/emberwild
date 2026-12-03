// Species generator + biome profiles. A biome profile lists weighted species TEMPLATES
// (shape + allowed wood families); speciesFor(seed, biome, climate, i) deterministically rolls the
// i-th species of that biome's family for this world seed, so every seed gets different trees.
import { BY_NAME } from '../blocks.js';
import { mulberry, seedFromString } from '../noise.js';
import { FAMILY } from './materials.js';
import { PLANTS } from './plants.js';
import { rootFor } from './ground.js';

// ---- biome name -> profile kind (substring rules, so worldgen can add variants freely)
const KIND_RULES = [
  [/blight|plague|dead_?grove|withered|rot/, 'blight'],
  [/ash_|ashen|burn|scorch|charred|war_?torn/, 'ash'],
  [/riparian|riverside|alder|floodplain/, 'riparian'],
  [/oasis/, 'oasis'],
  [/mushroom|fungal|spore/, 'mushroom'],
  [/magic|fae|arcane|enchant|crystal|glimmer|mystic|wild_?wood/, 'magical'],
  [/deep_ocean|ocean|sea\b|river|lake|pond/, 'water'],
  [/peak|mountain|alpine|summit|glacier/, 'peaks'],
  [/taiga|pine|spruce|conifer|boreal/, 'taiga'],
  [/snow|frozen|ice|tundra|frost/, 'tundra'],
  [/dark|shadow|gloom|old_?growth/, 'dark'],
  [/birch|aspen/, 'birch'],
  [/rain|jungle|tropic/, 'rainforest'],
  [/swamp|marsh|bog|mangrove|wetland|fen/, 'swamp'],
  [/savanna|steppe|shrub/, 'savanna'],
  [/badland|mesa|canyon/, 'badlands'],
  [/desert|dune|waste|arid/, 'desert'],
  [/beach|shore|coast|sand/, 'beach'],
  [/meadow|flower|bloom|glade/, 'meadow'],
  [/forest|wood|grove/, 'forest'],
  [/plain|grass|field|prairie|hill/, 'plains'],
];
const kindCache = new Map();
// more specific rules in front (biomes.js adds the classic variants: old-growth taiga, cherry grove, ...)
export function addKindRule(re, kind) { KIND_RULES.unshift([re, kind]); kindCache.clear(); }
export function biomeKind(biome) {
  let k = kindCache.get(biome);
  if (k) return k;
  k = 'plains';
  const s = String(biome || '').toLowerCase();
  for (const [re, kk] of KIND_RULES) if (re.test(s)) { k = kk; break; }
  kindCache.set(biome, k);
  return k;
}

// ---- profiles. density = chance a 3x3 anchor cell holds a tree (glade noise lowers it);
// giant = chance a 11x11 cell holds a giant. ground = cover chances.
const MAG = ['glimmerwood', 'crystalbark', 'prism', 'emberheart', 'moonpetal'];
export const PROFILES = {
  plains: { density: 0.035, glade: 0.6, giant: 0.025, trees: [[3, 'round', ['oak', 'beech', 'linden']], [2.5, 'conical', ['pine', 'fir']], [1.5, 'shrub', ['oak', 'beech', 'linden', 'fir']], [1, 'columnar', ['aspen', 'linden']]], giants: [[1, 'giant', ['oak', 'beech', 'linden']], [1, 'conical_giant', ['pine']]],
    ground: { grass: 0.45, tall: 0.06, flowers: 0.02, patch: 0.25, patchDens: 0.5, bush: 0.006, leafBush: 0.004 } },
  meadow: { density: 0.015, glade: 0.7, giant: 0.02, trees: [[3, 'round', ['linden', 'oak', 'cherry']], [2.5, 'conical', ['pine', 'fir']], [1, 'weeping', ['cherry', 'willow']], [2, 'shrub', ['cherry', 'linden']], [0.5, 'round', ['jacaranda']]], giants: [[1, 'giant', ['oak', 'linden']]],
    ground: { grass: 0.5, tall: 0.08, flowers: 0.06, patch: 0.5, patchDens: 0.75, mixed: 0.4, bush: 0.01 } },
  forest: { density: 0.72, glade: 0.25, giant: 0.22, trees: [[5.5, 'conical', ['pine', 'fir', 'pine', 'larch']], [4, 'round', ['oak', 'beech', 'maple', 'linden']], [1.2, 'columnar', ['linden', 'aspen', 'fir']], [1, 'layered', ['beech', 'maple']], [0.8, 'shrub', ['beech', 'oak', 'fir']], [0.4, 'dead', ['oak', 'pine']]], giants: [[3, 'conical_giant', ['pine', 'fir']], [2.5, 'giant', ['oak', 'beech', 'maple']], [0.3, 'mushroom', ['cap_red']]],
    ground: { grass: 0.35, tall: 0.03, flowers: 0.01, patch: 0.1, patchDens: 0.3, fern: 0.07, mush: 0.012, bush: 0.01, moss: 0.02 }, deco: { vines: 0.01, fungi: 0.02, moss: 0.03 } },
  birch: { density: 0.68, glade: 0.3, giant: 0.05, trees: [[5, 'columnar', ['birch', 'aspen', 'frostbirch']], [3, 'conical', ['pine', 'fir']], [2, 'round', ['birch', 'aspen']], [0.6, 'weeping', ['birch', 'frostbirch']], [0.8, 'shrub', ['aspen', 'fir']]], giants: [[1, 'giant', ['aspen', 'birch']], [1, 'conical_giant', ['pine']]],
    ground: { grass: 0.4, tall: 0.04, flowers: 0.015, patch: 0.18, patchDens: 0.35, fern: 0.04, bracken: 0.02 } },
  dark: { gnarled: 0.45, density: 0.92, glade: 0.12, giant: 0.55, trees: [[7, 'conical', ['fir', 'pine', 'fir']], [2.5, 'round', ['oak', 'beech']], [1, 'layered', ['beech', 'oak']], [0.8, 'dead', ['oak', 'pine']], [0.5, 'mushroom', ['cap_tan', 'cap_red']]], giants: [[5, 'conical_giant', ['fir', 'pine']], [2.5, 'giant', ['oak', 'beech']], [0.6, 'mushroom', ['cap_tan', 'cap_red']]],
    ground: { grass: 0.15, fern: 0.1, mush: 0.06, moss: 0.12, flowers: 0.002 }, deco: { vines: 0.05, fungi: 0.08, moss: 0.1 } },
  taiga: { density: 0.8, glade: 0.22, giant: 0.3, trees: [[8, 'conical', ['pine', 'fir', 'larch', 'fir']], [1.2, 'columnar', ['fir', 'pine']], [0.4, 'dead', ['pine', 'larch']], [0.5, 'shrub', ['fir']]], giants: [[1, 'conical_giant', ['fir', 'pine']]],
    ground: { grass: 0.25, fern: 0.08, bracken: 0.05, mush: 0.02, moss: 0.04, flowers: 0.006, patch: 0.06, patchDens: 0.25, bush: 0.01 }, deco: { moss: 0.05 } },
  tundra: { density: 0.07, glade: 0.55, giant: 0, trees: [[5, 'conical', ['fir', 'pine']], [2, 'columnar', ['frostbirch']], [1, 'shrub', ['fir', 'frostbirch']], [0.8, 'dead', ['pine']]], giants: [],
    ground: { grass: 0.12, lichen: 0.06, flowers: 0.006, patch: 0.05, patchDens: 0.2 } },
  peaks: { density: 0.04, glade: 0.6, giant: 0, trees: [[3, 'conical', ['fir', 'pine']], [0.5, 'shrub', ['juniper']]], giants: [], ground: { grass: 0.06, lichen: 0.05 } },
  desert: { density: 0.004, glade: 0.8, giant: 0, trees: [[3, 'palm', ['palm']], [1, 'dead', ['acacia']], [1, 'bottle', ['bottlewood']]], giants: [], sand: true, ground: { desert: 0.018 } },
  badlands: { density: 0.025, glade: 0.6, giant: 0, trees: [[3, 'umbrella', ['juniper']], [2, 'shrub', ['juniper']], [1, 'dead', ['juniper', 'acacia']]], giants: [], sand: true, ground: { grass: 0.08, desert: 0.02 } },
  savanna: { density: 0.05, glade: 0.5, giant: 0.06, trees: [[5, 'umbrella', ['acacia']], [1.5, 'bottle', ['bottlewood']], [1.5, 'shrub', ['acacia']], [0.5, 'round', ['jacaranda']]], giants: [[1, 'bottle_giant', ['bottlewood']]],
    ground: { grass: 0.55, tall: 0.12, tallPal: 'golden', flowers: 0.006, patch: 0.06, patchDens: 0.25, desert: 0.004, bush: 0.006 } },
  swamp: { density: 0.38, glade: 0.35, giant: 0.12, trees: [[4, 'weeping', ['willow']], [3, 'round', ['mangrove']], [1.5, 'conical', ['fir']], [1, 'dead', ['willow', 'mangrove']], [0.6, 'mushroom', ['cap_tan']]], giants: [[2, 'giant', ['willow', 'mangrove']], [0.6, 'mushroom', ['cap_tan', 'cap_red']]],
    ground: { grass: 0.3, reeds: 0.15, lily: 0.12, fern: 0.04, mush: 0.04, moss: 0.06, flowers: 0.006 }, deco: { vines: 0.12, moss: 0.06, fungi: 0.03 } },
  rainforest: { density: 0.88, glade: 0.15, giant: 0.55, trees: [[4, 'round', ['mahogany', 'kapok']], [2, 'palm', ['palm']], [2, 'columnar', ['mahogany']], [1.5, 'shrub', ['kapok', 'mahogany']], [1, 'umbrella', ['kapok']]], giants: [[4, 'giant', ['kapok', 'mahogany']]],
    ground: { grass: 0.35, fern: 0.18, flowers: 0.02, patch: 0.08, patchDens: 0.3, bush: 0.03, moss: 0.05 }, deco: { vines: 0.16, fungi: 0.03, moss: 0.05 } },
  // natural dark woods carry the magical forest; the magical woods are its accents (2026-11-29: garish neon patches)
  magical: { density: 0.82, glade: 0.2, giant: 0.6, magic: true, trees: [[4, 'round', ['oak', 'beech']], [3, 'conical', ['fir', 'pine']], [3, 'round', MAG], [2, 'weeping', ['moonpetal', 'glimmerwood', 'prism']], [2.5, 'spiral', MAG], [1.2, 'layered', ['prism', 'crystalbark']], [1, 'columnar', ['crystalbark', 'glimmerwood']], [1, 'mushroom', ['cap_glow']], [0.8, 'shrub', MAG]],
    giants: [[3, 'giant', ['oak', 'beech']], [4, 'giant', MAG], [1.5, 'mushroom', ['cap_glow', 'cap_red']], [1, 'spiral_giant', MAG]],
    ground: { grass: 0.3, flowers: 0.05, patch: 0.3, patchDens: 0.45, mixed: 0.5, fern: 0.05, glow: 0.08, mush: 0.02, moss: 0.05 }, deco: { vines: 0.035, fruit: 0.05, moss: 0.04 } },
  riparian: { density: 0.6, glade: 0.32, giant: 0.14, trees: [[3.5, 'weeping', ['willow']], [2, 'round', ['linden', 'beech', 'oak']], [2.5, 'conical', ['fir', 'pine']], [1.5, 'columnar', ['aspen', 'birch']], [0.8, 'shrub', ['willow', 'linden']]], giants: [[2, 'giant', ['willow', 'oak']]],
    ground: { grass: 0.5, tall: 0.1, reeds: 0.2, lily: 0.1, fern: 0.07, flowers: 0.02, patch: 0.2, patchDens: 0.45, moss: 0.03, bush: 0.01 }, deco: { vines: 0.05, moss: 0.05 } },
  oasis: { density: 0.22, glade: 0.5, giant: 0, sand: true, trees: [[5, 'palm', ['palm']], [1, 'shrub', ['acacia']], [0.6, 'bottle', ['bottlewood']]], giants: [],
    ground: { grass: 0.5, tall: 0.1, reeds: 0.25, lily: 0.12, flowers: 0.03, patch: 0.2, patchDens: 0.4, desert: 0.01 } },
  blight: { density: 0.32, glade: 0.4, giant: 0, blight: true, trees: [[5, 'dead', ['charred', 'oak', 'pine']], [1.2, 'conical', ['pine']], [0.8, 'shrub', ['acacia']]], giants: [],
    ground: { grass: 0.22, mush: 0.05, flowers: 0.002 }, deco: { fungi: 0.08 } },
  ash: { density: 0.03, glade: 0.6, giant: 0, blight: true, trees: [[4, 'dead', ['charred']], [1, 'dead', ['pine', 'oak']]], giants: [], ground: { grass: 0.12 } },
  mushroom: { density: 0.2, glade: 0.5, giant: 0.7, trees: [[3, 'mushroom', ['cap_red', 'cap_tan']], [1, 'mushroom', ['cap_glow']], [1, 'shrub', ['beech']]], giants: [[3, 'mushroom', ['cap_red', 'cap_tan', 'cap_glow']]],
    ground: { grass: 0.3, mush: 0.12, moss: 0.06, fern: 0.03 } },
  beach: { density: 0.02, glade: 0.6, giant: 0, trees: [[1, 'palm', ['palm']]], giants: [], sand: true, ground: { reeds: 0.03, grass: 0.04 } },
  water: { density: 0, glade: 1, giant: 0, trees: [], giants: [], ground: { reeds: 0.06, lily: 0.05 } },
};
PROFILES.default = PROFILES.plains;

// ---- materials lookup (flora families + the vanilla oak/birch/pine)
const VANILLA_BARK = { oak: [26, 0.3, 0.3], birch: [40, 0.1, 0.88], pine: [20, 0.3, 0.22], charred: [20, 0.1, 0.12] };
function mat(name) {
  if (FAMILY[name]) { const f = FAMILY[name]; return { log: f.log, leaves: [f.leaves, ...f.leafAlts], magic: f.magic, name }; }
  return { log: BY_NAME[name + '_log'], leaves: [BY_NAME[name + '_leaves']], magic: false, name };
}

const rnd = (r, a, b) => a + (b - a) * r();
const rint = (r, a, b) => Math.floor(a + (b - a + 1) * r());
function pickW(list, r) { let t = 0; for (const e of list) t += e[0]; let x = r() * t; for (const e of list) { x -= e[0]; if (x <= 0) return e; } return list[list.length - 1]; }

// shape -> parameter ranges. size: climate/variant scale
function params(shape, r, size, mt, prof) {
  const S = { shape, log: mt.log, leaves: mt.leaves, family: mt.name,
    trunk: { h: [5, 8], thick: 1, lean: 0, curve: 1.5, twist: 0, roots: 'none' },
    branch: { count: 4, angle: 0.8, droop: 0.05, depth: 1, len: 3, lenScale: 0.7, spread: 0.6, fork: 2, start: 0.5, tipLeaves: false, thickLimbs: false },
    crown: { rx: 2.5, ry: 2, density: 0.75, hang: 0, hangLen: 4, pow: 1, tiers: 0, droop: 0, spike: false, fork: 0.5, flat: false },
    deco: Object.assign({ vines: 0, vineLen: 4, fruit: 0, fungi: 0, moss: 0 }, prof.deco || {}),
    vineId: mt.magic ? PLANTS.glow_vine : PLANTS.hanging_vine, fruitId: PLANTS.glow_fruit, fungusId: PLANTS.shelf_fungus,
    mossId: mt.magic ? PLANTS.glow_moss : PLANTS.moss_carpet, mushIds: mt.magic ? [PLANTS.glowshroom, PLANTS.violet_glowcap] : [PLANTS.tan_cap, PLANTS.spotted_toadstool, PLANTS.ink_cap, PLANTS.chanterelle], stemId: PLANTS.mushroom_stem, capId: 0, rootId: rootFor(FAMILY[mt.name]?.def?.bark?.c || VANILLA_BARK[mt.name]) };
  const T = S.trunk, B = S.branch, C = S.crown;
  const H = (a, b) => [Math.round(a * size), Math.round(b * size)];
  switch (shape) {
    case 'round':
      T.h = H(rint(r, 10, 13), rint(r, 14, 19)); T.thick = size > 1.25 ? 2 : 1; T.lean = rnd(r, 0, 0.08); T.roots = r() < 0.4 ? 'flare' : 'none';   // taller, sharper broadleaves (Leif 2026-11-29)
      Object.assign(B, { count: rint(r, 3, 6), angle: rnd(r, 0.55, 1.05), droop: rnd(r, -0.05, 0.15), depth: rint(r, 1, 2), len: rnd(r, 2.2, 3.8) * Math.sqrt(size), lenScale: rnd(r, 0.55, 0.8), spread: rnd(r, 0.4, 0.8), start: rnd(r, 0.4, 0.65), tipLeaves: r() < 0.4 });
      Object.assign(C, { rx: rnd(r, 2.2, 3.2), ry: rnd(r, 1.7, 2.6), density: rnd(r, 0.68, 0.92) });
      break;
    case 'giant': case 'spiral_giant':
      T.h = H(rint(r, 22, 26), rint(r, 28, 36)); T.thick = r() < 0.55 ? 2 : 3; T.roots = 'buttress'; T.lean = rnd(r, 0, 0.06);
      if (shape === 'spiral_giant') { T.twist = rnd(r, 0.25, 0.45); S.shape = 'spiral'; }
      else S.shape = 'giant';
      Object.assign(B, { count: rint(r, 5, 8), angle: rnd(r, 0.95, 1.3), droop: rnd(r, 0.02, 0.2), depth: 2, len: rnd(r, 3.5, 5), lenScale: rnd(r, 0.5, 0.68), spread: rnd(r, 0.5, 0.8), start: rnd(r, 0.5, 0.68), thickLimbs: true, tipLeaves: r() < 0.5 });
      Object.assign(C, { rx: rnd(r, 2.3, 3.3), ry: rnd(r, 1.3, 2), density: rnd(r, 0.65, 0.85) });
      S.deco.vines = Math.max(S.deco.vines, rnd(r, 0.005, 0.03)); S.deco.vineLen = rint(r, 3, 8); S.deco.fungi = Math.max(S.deco.fungi, 0.03);
      break;
    case 'weeping':
      T.h = H(rint(r, 7, 9), rint(r, 10, 13)); T.thick = size > 1.3 ? 2 : 1; T.lean = rnd(r, 0, 0.15);
      Object.assign(B, { count: rint(r, 4, 7), angle: rnd(r, 0.9, 1.25), droop: rnd(r, 0.1, 0.3), depth: 1, len: rnd(r, 2.5, 4), lenScale: 0.6, start: rnd(r, 0.5, 0.7) });
      Object.assign(C, { rx: rnd(r, 2.2, 3.1), ry: rnd(r, 1.5, 2.2), density: rnd(r, 0.6, 0.85), hang: rnd(r, 0.4, 0.75), hangLen: rint(r, 3, 7) });
      break;
    case 'spiral':
      T.h = H(rint(r, 10, 12), rint(r, 13, 17)); T.thick = r() < 0.3 ? 2 : 1; T.twist = rnd(r, 0.3, 0.65);
      Object.assign(B, { count: rint(r, 5, 9), angle: rnd(r, 1, 1.35), droop: rnd(r, -0.1, 0.15), depth: 1, len: rnd(r, 2.2, 3.6), lenScale: 0.6, start: rnd(r, 0.35, 0.55), tipLeaves: true });
      Object.assign(C, { rx: rnd(r, 1.6, 2.6), ry: rnd(r, 1.2, 2), density: rnd(r, 0.6, 0.85) });
      S.deco.fruit = Math.max(S.deco.fruit, rnd(r, 0.03, 0.1));
      break;
    case 'dead':
      T.h = H(rint(r, 8, 11), rint(r, 12, 17)); T.lean = rnd(r, 0, 0.2); T.thick = size > 1.3 && r() < 0.5 ? 2 : 1;   // tall clawing dead trees (dark fantasy), not stubs
      Object.assign(B, { count: rint(r, 2, 4), angle: rnd(r, 0.6, 1.1), depth: rint(r, 0, 1), len: rnd(r, 1.5, 3), lenScale: 0.6, start: rnd(r, 0.4, 0.7) });
      S.deco.moss = 0.2; S.deco.fungi = 0.08;
      break;
    case 'conical': case 'conical_giant': {
      const giant = shape === 'conical_giant'; S.shape = 'conical';
      // tall dark conifers of every size (Leif 2026-11-29: "a lot of pine trees and that kind of shape"): young 10-15, tall 17-27, giants 30-42
      const tall = r() < 0.6;
      T.h = giant ? H(rint(r, 30, 34), rint(r, 36, 42)) : tall ? H(rint(r, 17, 20), rint(r, 22, 27)) : H(rint(r, 10, 12), rint(r, 13, 16)); T.thick = giant || (tall && size > 1.1) ? 2 : 1; T.roots = giant ? 'flare' : 'none';
      B.start = rnd(r, 0.12, 0.38);
      Object.assign(C, { rx: (giant ? rnd(r, 4.2, 5.8) : rnd(r, 2.2, 3.8)), pow: rnd(r, 0.85, 1.2), tiers: r() < 0.3 ? 1 : 0, droop: rnd(r, 0, 0.5), density: rnd(r, 0.85, 0.97), spike: r() < 0.75 });
      break;
    }
    case 'columnar':
      T.h = H(rint(r, 15, 18), rint(r, 20, 25)); B.start = rnd(r, 0.12, 0.32);
      Object.assign(C, { rx: rnd(r, 1.8, 2.8), density: rnd(r, 0.75, 0.95) });
      break;
    case 'layered':
      T.h = H(rint(r, 10, 12), rint(r, 13, 17)); T.thick = size > 1.3 ? 2 : 1; B.start = rnd(r, 0.3, 0.5);
      Object.assign(C, { tiers: rint(r, 3, 5), rx: rnd(r, 2.8, 4.4), ry: rnd(r, 0.8, 1.2), density: rnd(r, 0.75, 0.95) });
      break;
    case 'umbrella':
      T.h = H(rint(r, 7, 9), rint(r, 10, 13)); T.lean = rnd(r, 0, 0.18); T.curve = 1.2;
      Object.assign(B, { count: rint(r, 2, 4), angle: rnd(r, 0.45, 0.85), depth: r() < 0.5 ? 1 : 0 });
      Object.assign(C, { fork: rnd(r, 0.35, 0.6), rx: rnd(r, 2.4, 3.8), ry: rnd(r, 0.8, 1.2), density: rnd(r, 0.75, 0.95) });
      break;
    case 'bottle': case 'bottle_giant': {
      const giant = shape === 'bottle_giant'; S.shape = 'bottle';
      T.h = giant ? H(13, 17) : H(rint(r, 6, 8), rint(r, 9, 11)); T.thick = giant ? 3 : 2; T.roots = 'flare';
      Object.assign(B, { count: rint(r, 4, 7), angle: rnd(r, 0.55, 0.95), len: rnd(r, 2.5, 3.8) + (giant ? 1.5 : 0), depth: 0 });
      Object.assign(C, { fork: 1, rx: rnd(r, 2, 3) + (giant ? 0.6 : 0), ry: rnd(r, 1, 1.5), density: 0.85 });
      break;
    }
    case 'palm':
      T.h = H(rint(r, 8, 10), rint(r, 11, 15)); T.lean = rnd(r, 0.12, 0.4); T.curve = rnd(r, 1.6, 2.6);
      Object.assign(B, { count: rint(r, 7, 10), droop: rnd(r, 0.6, 1.1) });
      Object.assign(C, { rx: rnd(r, 4.6, 6.6) });
      break;
    case 'mushroom':
      S.capId = PLANTS[mt.name] || PLANTS.cap_red; S.log = PLANTS.mushroom_stem; S.leaves = [S.capId];
      T.h = H(rint(r, 4, 6), rint(r, 7, 11)); T.thick = size > 1.25 ? 2 : 1; T.lean = rnd(r, 0, 0.12);
      Object.assign(C, { rx: rnd(r, 2.6, 4.8) + (T.thick - 1), ry: rint(r, 1, 3), flat: r() < 0.4 });
      S.deco = { vines: 0, fruit: 0, fungi: 0, moss: 0 };
      break;
    case 'orchard':   // wild apple / cherry: short bole, low rounded spreading crown
      T.h = H(rint(r, 5, 7), rint(r, 8, 10)); T.thick = 1; T.lean = rnd(r, 0, 0.14); T.roots = r() < 0.5 ? 'flare' : 'none';
      Object.assign(B, { count: rint(r, 3, 5), angle: rnd(r, 0.8, 1.1), depth: 2, len: rnd(r, 2.5, 3.5) });
      Object.assign(C, { rx: rnd(r, 2.6, 3.4), ry: rnd(r, 1.8, 2.4), density: rnd(r, 0.8, 0.92) });
      break;
    case 'shrub':
      T.h = [1, 1 + (r() < 0.4 ? 1 : 0)];
      Object.assign(C, { rx: rnd(r, 1.9, 2.9), ry: rnd(r, 1.5, 2.2), density: rnd(r, 0.75, 0.92) });
      S.deco = { vines: 0, fruit: 0, fungi: 0, moss: 0 };
      break;
  }
  if (prof.gnarled !== undefined) S.gnarled = prof.gnarled;   // chance an old / giant broadleaf grows gnarled (arbor.js round)
  if (mt.magic && S.shape !== 'mushroom') S.deco.fruit = Math.max(S.deco.fruit, 0.02);
  if (mt.name === 'palm') S.fruitId = 0;
  return S;
}

// Fruit trees (Leif: "apple trees should be common"): one wild orchard species per wood per world seed,
// placed by place.js in temperate open land and forest edges (apples on oak, cherries in cherry groves).
export function orchardSpecies(seed, fam = 'oak', kind = 'plains') {
  const key = `${seed}|orchard|${fam}|${kind}`;   // kind is baked into the species: without it the first chunk decided every orchard tree (order-dependent)
  let S = spCache.get(key);
  if (S) return S;
  const r = mulberry(seedFromString(key));
  S = params('orchard', r, 0.9 + r() * 0.25, mat(fam), PROFILES[kind] || PROFILES.plains);
  S.key = key; S.kind = kind; S.variant = -1; S.giant = false; S.orchard = true; S.name = `${fam}_orchard`;
  spCache.set(key, S);
  return S;
}
// Deterministic: same (seed, biome-kind, climate bucket, variant) -> same species object.
const spCache = new Map();
export function familySize(seed, biome) {
  const k = biomeKind(biome), P = PROFILES[k];
  if (!P.trees.length) return 0;
  return 3 + Math.floor(mulberry(seedFromString(`${seed}|fam|${k}`))() * 6);   // 3..8
}
export function speciesFor(seed, biome, climate = {}, variantIndex = 0, giant = false) {
  const kind = biomeKind(biome), P = PROFILES[kind] || PROFILES.default;
  const list = giant ? P.giants : P.trees;
  if (!list.length) return null;
  const hb = Math.max(-2, Math.min(2, Math.round((climate.humid || 0) * 2)));   // 5 climate buckets
  const key = `${seed}|${kind}|${variantIndex}|${giant ? 1 : 0}|${hb}`;
  let S = spCache.get(key);
  if (S) return S;
  const r0 = mulberry(seedFromString(`${seed}|${kind}|${variantIndex}|${giant ? 'g' : 't'}`));
  // variant 0 is always the biome's dominant template (the forest's character: conifers in forests and taiga), the rest roll
  const tpl = variantIndex === 0 && !giant ? list.reduce((a, b) => (b[0] > a[0] ? b : a)) : pickW(list, r0);
  const fname = tpl[2][Math.floor(r0() * tpl[2].length)];
  const r = mulberry(seedFromString(key));
  const size = (0.85 + r0() * 0.35) * (1 + hb * 0.06);
  S = params(tpl[1], r, size, tpl[1] === 'mushroom' ? { name: fname, log: 0, leaves: [0] } : mat(fname), P);
  S.key = key; S.kind = kind; S.variant = variantIndex; S.giant = giant;
  S.name = `${fname}_${tpl[1]}_${variantIndex}`;
  if (spCache.size > 2000) spCache.clear();
  spCache.set(key, S);
  return S;
}
