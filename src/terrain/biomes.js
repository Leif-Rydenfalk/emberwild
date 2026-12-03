// Biomes v9: the full classic biome set, placed the classic way (multi-noise climate tables), with our
// terrain. Owns: the new biome definitions (appended to worldgen's BIOMES), the climate classifier that
// worldgen._compute calls, the extra 2D shaping (windswept hills, jagged peaks, eroded hoodoos, ocean
// trenches and ravines), surface and filler rules, the per-chunk biome decoration pass (ocean floor life,
// reefs, icebergs, ice spires, sunflowers, bamboo, petals, boulders, snow cover, sugar cane), and the Ember
// Realm and Void Isles biomes. Worldgen keeps only one-line hooks into this file.
//
// Classic placement (Java 1.18+ overworld): five temperature and five humidity levels pick a biome from the
// middle / plateau / shattered tables; weirdness > 0 picks the table's variant; continentalness and erosion
// say whether a column is ocean, coast, lowland, plateau, slope or peak. Here the terrain itself (height,
// mountain mask, plateau mask, coast) answers that last question, so every biome sits on land that looks
// like it. Thresholds are quantiles of our own climate noises matched to classic level shares
// (temperature 10/23/39/22/6 %, humidity 16/39/61/80 % cumulative); v9.1 widens hot and warm so deserts,
// badlands, savannas and warm seas reach their classic shares after our magical and withered lands take their part.
// Names: real names for real things (plains, desert, savanna, taiga, mangrove swamp); ours where the classic
// name is an invention (mushroom fields -> mushroom isles, ice spikes -> frost spires, jungle -> rainforest,
// bamboo jungle -> bamboo thicket, grove -> fir grove, nether biomes -> Emberwood, Glimmerwood, Ash Vale,
// Basalt Scar, Cinder Wastes, end biomes -> Void Heart / Highlands / Midlands / Barrens / Shards).
import { Simplex, hash3 } from '../noise.js';
import { BY_NAME as B, BLOCKS } from '../blocks.js';
import { SITE_RULES } from '../siterules.js';
import { wildFruit } from '../flora/wildfruit.js';
import '../content/biome_blocks.js';
import { PROFILES, addKindRule } from '../flora/species.js';
import { FLOWERS } from '../flora/plants.js';

const SEA = 120, WH = 384;
const sstep = (e0, e1, x) => { let t = (x - e0) / (e1 - e0); t = t < 0 ? 0 : t > 1 ? 1 : t; return t * t * (3 - 2 * t); };
const hexf = h => [parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255];

// ---------------------------------------------------------------- definitions
// classic: the classic biome this one plays; parent: the older biome whose rules (spawns, structures, terrain
// fill) it inherits; temp: classic temperature (sky colour); grass: classic grass colour; water: classic water.
// col: far (LOD) ground colour; canopy/dens/tree: as worldgen's own biomes.
export const NEW_BIOMES = [
  { name: 'warm_ocean', classic: 'warm_ocean', parent: 'ocean', temp: 0.5, water: '#43d5ee', col: [0.86, 0.80, 0.56] },
  { name: 'lukewarm_ocean', classic: 'lukewarm_ocean', parent: 'ocean', temp: 0.5, water: '#45adf2', col: [0.78, 0.72, 0.50] },
  { name: 'deep_lukewarm_ocean', classic: 'deep_lukewarm_ocean', parent: 'deep_ocean', temp: 0.5, water: '#45adf2', col: [0.34, 0.33, 0.36] },
  { name: 'cold_ocean', classic: 'cold_ocean', parent: 'ocean', temp: 0.5, water: '#3d57d6', col: [0.56, 0.54, 0.50] },
  { name: 'deep_cold_ocean', classic: 'deep_cold_ocean', parent: 'deep_ocean', temp: 0.5, water: '#3d57d6', col: [0.28, 0.28, 0.32] },
  { name: 'frozen_ocean', classic: 'frozen_ocean', parent: 'ocean', temp: 0, water: '#3938c9', col: [0.66, 0.78, 0.96] },
  { name: 'deep_frozen_ocean', classic: 'deep_frozen_ocean', parent: 'deep_ocean', temp: 0.5, water: '#3938c9', col: [0.50, 0.60, 0.80] },
  { name: 'frozen_river', classic: 'frozen_river', parent: 'river', temp: 0, water: '#3938c9', col: [0.70, 0.80, 0.96] },
  { name: 'snowy_beach', classic: 'snowy_beach', parent: 'beach', temp: 0.05, water: '#3d57d6', col: [0.94, 0.94, 0.90] },
  { name: 'stony_shore', classic: 'stony_shore', parent: 'beach', temp: 0.2, col: [0.56, 0.57, 0.58] },
  { name: 'sunflower_plains', classic: 'sunflower_plains', parent: 'plains', temp: 0.8, grass: '#91bd59', col: [0.50, 0.70, 0.28], dens: 0.004, tree: 'oak' },
  { name: 'frost_spires', classic: 'ice_spikes', parent: 'snowy_tundra', temp: 0, grass: '#80b497', col: [0.70, 0.84, 0.98] },
  { name: 'mangrove_swamp', classic: 'mangrove_swamp', parent: 'swamp', temp: 0.8, grass: '#8db127', water: '#3a7a6a', col: [0.30, 0.42, 0.22], canopy: [0.22, 0.40, 0.16], dens: 0.09, tree: 'swampoak' },
  { name: 'flower_forest', classic: 'flower_forest', parent: 'forest', temp: 0.7, grass: '#79c05a', col: [0.42, 0.62, 0.28], canopy: [0.26, 0.54, 0.20], dens: 0.05, tree: 'oak' },
  { name: 'old_birch_forest', classic: 'old_growth_birch_forest', parent: 'birch_forest', temp: 0.6, grass: '#88bb67', col: [0.42, 0.66, 0.28], canopy: [0.44, 0.68, 0.28], dens: 0.08, tree: 'birch' },
  { name: 'old_pine_taiga', classic: 'old_growth_pine_taiga', parent: 'pine_taiga', temp: 0.3, grass: '#86b87f', col: [0.40, 0.34, 0.22], canopy: [0.14, 0.32, 0.22], dens: 0.09, tree: 'pine' },
  { name: 'old_spruce_taiga', classic: 'old_growth_spruce_taiga', parent: 'pine_taiga', temp: 0.25, grass: '#86b87f', col: [0.40, 0.34, 0.22], canopy: [0.12, 0.30, 0.22], dens: 0.09, tree: 'pine' },
  { name: 'snowy_taiga', classic: 'snowy_taiga', parent: 'pine_taiga', temp: -0.5, grass: '#80b497', col: [0.88, 0.92, 0.96], canopy: [0.20, 0.36, 0.30], dens: 0.07, tree: 'pine' },
  { name: 'savanna_plateau', classic: 'savanna_plateau', parent: 'savanna', temp: 2, grass: '#bfb755', col: [0.62, 0.62, 0.32], canopy: [0.45, 0.52, 0.22], dens: 0.006, tree: 'amberwood' },
  { name: 'windswept_savanna', classic: 'windswept_savanna', parent: 'savanna', temp: 2, grass: '#bfb755', col: [0.60, 0.58, 0.36], dens: 0.004, tree: 'amberwood' },
  { name: 'windswept_hills', classic: 'windswept_hills', parent: 'plains', temp: 0.2, grass: '#8ab689', col: [0.44, 0.58, 0.36], dens: 0.004, tree: 'pine' },
  { name: 'windswept_gravel', classic: 'windswept_gravelly_hills', parent: 'plains', temp: 0.2, grass: '#8ab689', col: [0.52, 0.52, 0.50], dens: 0.002, tree: 'pine' },
  { name: 'windswept_forest', classic: 'windswept_forest', parent: 'forest', temp: 0.2, grass: '#8ab689', col: [0.36, 0.52, 0.32], canopy: [0.18, 0.40, 0.24], dens: 0.06, tree: 'pine' },
  { name: 'sparse_rainforest', classic: 'sparse_jungle', parent: 'rainforest', temp: 0.95, grass: '#64c73f', col: [0.32, 0.60, 0.20], canopy: [0.16, 0.48, 0.12], dens: 0.03, tree: 'canopy' },
  { name: 'bamboo_thicket', classic: 'bamboo_jungle', parent: 'rainforest', temp: 0.95, grass: '#59c93c', col: [0.40, 0.58, 0.16], canopy: [0.40, 0.60, 0.14], dens: 0.06, tree: 'canopy' },
  { name: 'eroded_badlands', classic: 'eroded_badlands', parent: 'badlands', temp: 2, grass: '#90814d', col: [0.78, 0.44, 0.26] },
  { name: 'wooded_badlands', classic: 'wooded_badlands', parent: 'badlands', temp: 2, grass: '#90814d', col: [0.58, 0.46, 0.28], canopy: [0.34, 0.46, 0.20], dens: 0.02, tree: 'oak' },
  { name: 'cherry_grove', classic: 'cherry_grove', parent: 'meadow', temp: 0.5, grass: '#b6db61', water: '#5db7ef', col: [0.62, 0.72, 0.40], canopy: [0.92, 0.66, 0.78], dens: 0.04, tree: 'birch' },
  { name: 'fir_grove', classic: 'grove', parent: 'pine_taiga', temp: -0.2, grass: '#80b497', col: [0.90, 0.93, 0.96], canopy: [0.16, 0.34, 0.26], dens: 0.05, tree: 'pine' },
  { name: 'snowy_slopes', classic: 'snowy_slopes', parent: 'snowy_peaks', temp: -0.3, grass: '#80b497', col: [0.94, 0.96, 0.99] },
  { name: 'jagged_peaks', classic: 'jagged_peaks', parent: 'snowy_peaks', temp: -0.7, grass: '#80b497', col: [0.92, 0.94, 0.98] },
];
// name -> parent name (spawns, weather and structures treat a variant like its parent unless they list it)
export const FAMILY = Object.fromEntries(NEW_BIOMES.map(b => [b.name, b.parent]));
// classic roles of the biomes worldgen already had (for the audit, sky and water colours)
export const EXISTING = {
  deep_ocean: { classic: 'deep_ocean', temp: 0.5, water: '#3f76e4' }, ocean: { classic: 'ocean', temp: 0.5, water: '#3f76e4' }, beach: { classic: 'beach', temp: 0.8 },
  plains: { classic: 'plains', temp: 0.8 }, meadow: { classic: 'meadow', temp: 0.5, water: '#0e4ecf' }, forest: { classic: 'forest', temp: 0.7 },
  birch_forest: { classic: 'birch_forest', temp: 0.6 }, dark_forest: { classic: 'dark_forest', temp: 0.7 }, pine_taiga: { classic: 'taiga', temp: 0.25 },
  snowy_tundra: { classic: 'snowy_plains', temp: 0 }, snowy_peaks: { classic: 'frozen_peaks', temp: -0.7 }, desert: { classic: 'desert', temp: 2 },
  badlands: { classic: 'badlands', temp: 2 }, savanna: { classic: 'savanna', temp: 2 }, swamp: { classic: 'swamp', temp: 0.8, water: '#617b64' },
  rainforest: { classic: 'jungle', temp: 0.95 }, mushroom_isles: { classic: 'mushroom_fields', temp: 0.9 }, river: { classic: 'river', temp: 0.5 },
  stony_peaks: { classic: 'stony_peaks', temp: 1 },
};
// Ember Realm and Void Isles biomes (no columns in BIOMES: they are queried by gen.biomeAt(dim, x, z))
export const EMBER_BIOMES = { cinder_wastes: 'nether_wastes', emberwood: 'crimson_forest', glimmerwood: 'warped_forest', ash_vale: 'soul_sand_valley', basalt_scar: 'basalt_deltas', soot_heights: '(ours: blackstone uplands)' };
export const VOID_BIOMES = { void_heart: 'the_end', void_highlands: 'end_highlands', void_midlands: 'end_midlands', void_shards: 'small_end_islands', void_barrens: 'end_barrens' };
// Ember/Void air colours (classic fog of each nether biome; the end's purple-black sky)
export const REALM_AIR = {
  cinder_wastes: { fog: '#330808' }, emberwood: { fog: '#330303' }, glimmerwood: { fog: '#1a051a' }, ash_vale: { fog: '#1b4745' }, basalt_scar: { fog: '#685f70' }, soot_heights: { fog: '#2a2228' },
  void_heart: { fog: '#0a0610', sky: '#181020' }, void_highlands: { fog: '#0a0610', sky: '#181020' }, void_midlands: { fog: '#0a0610', sky: '#181020' }, void_shards: { fog: '#0a0610', sky: '#181020' }, void_barrens: { fog: '#0a0610', sky: '#181020' },
};
// structures each biome allows (classic list, our structure roles named in classic terms for the structures builder)
export const STRUCTURES = {
  village: ['plains', 'sunflower_plains', 'meadow', 'savanna', 'savanna_plateau', 'desert', 'pine_taiga', 'snowy_tundra', 'snowy_taiga'],
  outpost: ['plains', 'sunflower_plains', 'desert', 'savanna', 'savanna_plateau', 'snowy_tundra', 'pine_taiga', 'meadow', 'cherry_grove', 'fir_grove', 'snowy_slopes', 'jagged_peaks', 'snowy_peaks', 'stony_peaks'],
  desert_temple: ['desert'], jungle_temple: ['rainforest', 'bamboo_thicket'], witch_hut: ['swamp'], igloo: ['snowy_tundra', 'snowy_taiga', 'snowy_slopes'],
  mansion: ['dark_forest'], monument: ['deep_ocean', 'deep_lukewarm_ocean', 'deep_cold_ocean', 'deep_frozen_ocean'],
  ocean_ruin: ['ocean', 'deep_ocean', 'warm_ocean', 'lukewarm_ocean', 'deep_lukewarm_ocean', 'cold_ocean', 'deep_cold_ocean', 'frozen_ocean', 'deep_frozen_ocean'],
  shipwreck: ['ocean', 'deep_ocean', 'warm_ocean', 'lukewarm_ocean', 'deep_lukewarm_ocean', 'cold_ocean', 'deep_cold_ocean', 'frozen_ocean', 'deep_frozen_ocean', 'beach', 'snowy_beach'],
  buried_treasure: ['beach', 'snowy_beach', 'stony_shore'],
  trail_ruins: ['pine_taiga', 'snowy_taiga', 'old_pine_taiga', 'old_spruce_taiga', 'old_birch_forest', 'rainforest'],
  mesa_mineshaft: ['badlands', 'eroded_badlands', 'wooded_badlands'],
  fortress: ['cinder_wastes', 'emberwood', 'glimmerwood', 'ash_vale', 'basalt_scar', 'soot_heights'], bastion: ['cinder_wastes', 'emberwood', 'glimmerwood', 'ash_vale'],
  fossil: ['desert', 'swamp', 'mangrove_swamp', 'ash_vale'], void_city: ['void_highlands', 'void_midlands'],
};

// classic sky colour from temperature (HSV hue 0.622 - t*0.05, sat 0.5 + t*0.1)
function skyOf(temp) {
  const t = Math.max(-1, Math.min(1, temp / 3)), h = 0.62222 - t * 0.05, s = 0.5 + t * 0.1, v = 1;
  const i = Math.floor(h * 6), f = h * 6 - i, p = v * (1 - s), q = v * (1 - f * s), u = v * (1 - (1 - f) * s);
  return [[v, u, p], [q, v, p], [p, v, u], [p, q, v], [u, p, v], [v, p, q]][i % 6];
}
// the worker's grass colours were tuned darker than classic (plains #91bd59 -> [0.47, 0.67, 0.26]); new biomes keep that ratio
const TUNE = [0.47 / 0.569, 0.67 / 0.741, 0.26 / 0.349];

export const PARENT = [];      // biome index -> parent biome index (itself for the old ones)
export const IDX = {};         // name -> index
let ALL = null;
// called once by worldgen with its BIOMES array (before it builds its name index)
export function install(BIOMES) {
  if (ALL) return;
  for (const nb of NEW_BIOMES) BIOMES.push(Object.assign({}, nb));
  BIOMES.forEach((b, i) => { IDX[b.name] = i; });
  BIOMES.forEach((b, i) => {
    const ex = EXISTING[b.name] || {};
    b.classic ||= ex.classic || b.name; b.family = b.parent || b.name;
    PARENT[i] = IDX[b.parent] ?? i;
    const temp = b.temp ?? ex.temp ?? 0.7;
    b.sky = skyOf(temp); b.fog = [0.75, 0.85, 1.0];
    b.waterCol = hexf(b.water || ex.water || '#3f76e4');
    if (typeof b.grass === 'string') { const g = hexf(b.grass); b.grass = [g[0] * TUNE[0], g[1] * TUNE[1], g[2] * TUNE[2]]; }
  });
  ALL = BIOMES;
}

// ---------------------------------------------------------------- noises
function N(g) {
  if (g._bgN) return g._bgN;
  const S = k => new Simplex(g.seed + 61000 + k * 7907);
  return (g._bgN = { ws: S(1), ho: S(2), tr: S(3), rv: S(4), fl: S(5), kp: S(6), rf: S(7), pt: S(8), ef: S(9), ev: S(10), ice: S(11), sn: S(12) });
}

// ---------------------------------------------------------------- climate levels
export const T_LEVELS = [-0.55, -0.2, 0.2, 0.5];      // frozen | cold | temperate | warm | hot (v9.1: hot and warm widened toward classic shares)
export const H_LEVELS = [-0.35, -0.1, 0.1, 0.35];     // arid .. humid
export const tLevel = T => T < T_LEVELS[0] ? 0 : T < T_LEVELS[1] ? 1 : T < T_LEVELS[2] ? 2 : T < T_LEVELS[3] ? 3 : 4;
export const hLevel = H => H < H_LEVELS[0] ? 0 : H < H_LEVELS[1] ? 1 : H < H_LEVELS[2] ? 2 : H < H_LEVELS[3] ? 3 : 4;
// terrain masks worldgen._baseRaw shapes with (hot: desert/badlands; swamp: flat humid lowland, classic erosion 6)
export const hotMask = T => sstep(0.44, 0.56, T);
export const swampMask = (T, Hm, E, C) => sstep(-0.25, -0.12, T) * sstep(-0.15, 0.05, Hm) * sstep(0.46, 0.6, E) * sstep(0.55, 0.25, C);

// classic tables [temperature][humidity]; null = no variant
const MIDDLE = [
  ['snowy_tundra', 'snowy_tundra', 'snowy_tundra', 'snowy_taiga', 'pine_taiga'],
  ['plains', 'plains', 'forest', 'pine_taiga', 'old_spruce_taiga'],
  ['flower_forest', 'plains', 'forest', 'birch_forest', 'dark_forest'],
  ['savanna', 'savanna', 'forest', 'rainforest', 'rainforest'],
];
const MIDDLE_V = [
  ['frost_spires', null, 'snowy_taiga', null, null],
  [null, null, null, null, 'old_pine_taiga'],
  ['sunflower_plains', null, null, 'old_birch_forest', null],
  [null, null, 'plains', 'sparse_rainforest', 'bamboo_thicket'],
];
const PLATEAU = [
  ['snowy_tundra', 'snowy_tundra', 'snowy_tundra', 'snowy_taiga', 'snowy_taiga'],
  ['meadow', 'meadow', 'forest', 'pine_taiga', 'old_spruce_taiga'],
  ['meadow', 'meadow', 'meadow', 'meadow', 'dark_forest'],
  ['savanna_plateau', 'savanna_plateau', 'forest', 'forest', 'rainforest'],
];
const PLATEAU_V = [
  ['frost_spires', null, null, null, null],
  ['cherry_grove', null, 'meadow', 'meadow', 'old_pine_taiga'],
  ['cherry_grove', 'cherry_grove', 'forest', 'birch_forest', null],
  [null, null, null, null, null],
];
const SHATTERED = [
  ['windswept_gravel', 'windswept_gravel', 'windswept_hills', 'windswept_forest', 'windswept_forest'],
  ['windswept_gravel', 'windswept_gravel', 'windswept_hills', 'windswept_forest', 'windswept_forest'],
  ['windswept_hills', 'windswept_hills', 'windswept_hills', 'windswept_forest', 'windswept_forest'],
];
const OCEANS = [['frozen_ocean', 'cold_ocean', 'ocean', 'lukewarm_ocean', 'warm_ocean'], ['deep_frozen_ocean', 'deep_cold_ocean', 'deep_ocean', 'deep_lukewarm_ocean', 'warm_ocean']];
const pickT = (tab, vtab, t, h, weird) => { const tt = Math.min(3, t); return (weird && vtab[tt][h]) || tab[tt][h]; };
export const middleBiome = (t, h, weird) => pickT(MIDDLE, MIDDLE_V, t, h, weird);
export const plateauBiome = (t, h, weird) => pickT(PLATEAU, PLATEAU_V, t, h, weird);
export const oceanBiome = (t, deep) => OCEANS[deep ? 1 : 0][t];

// the classifier: b = worldgen._base column, hi = final height, water/lake as _compute has them,
// Te = temperature cooled by altitude, magic = the magical-forest field. Returns a biome index.
export function classify(g, b, hi, water, lake, Te, magic) {
  return IDX[classifyName(b, hi, water, lake, Te, magic)];
}
export function classifyName(b, hi, water, lake, Te, magic) {
  const t = tLevel(Te), h = hLevel(b.Hm), weird = b.V > 0;
  if (b.isle > 0.4 && hi >= SEA) return 'mushroom_isles';
  const sea = water === SEA && hi < SEA;
  if (sea && b.C < -0.1) return oceanBiome(t, hi < SEA - 28);
  if (sea && b.rt < 2.5) return t === 0 ? 'frozen_river' : 'river';
  if (sea && hi < SEA - 1) return oceanBiome(t, hi < SEA - 28);
  // peaks (classic: frozen or jagged when cold, stony when warm)
  if (hi > 245 + b.T * 45) return b.V < 0 ? 'jagged_peaks' : 'snowy_peaks';
  if (hi > 205 && b.mtn > 0.45) return t <= 2 ? (b.V < 0 ? 'jagged_peaks' : 'snowy_peaks') : 'stony_peaks';
  // coast
  if (hi <= SEA + 2 && b.C < 0.02 && b.sw < 0.4 && !lake) {
    if (t === 0) return 'snowy_beach';
    if (b.mtn > 0.1 || b.E < -0.5) return 'stony_shore';
    return b.dw > 0.4 ? 'desert' : 'beach';
  }
  // mountain slopes below the peaks
  if (b.mtn > 0.35 && hi > 178) return t <= 2 ? (h <= 1 ? 'snowy_slopes' : 'fir_grove') : plateauBiome(t, h, weird);
  if (b.bw > 0.5) return h <= 1 && b.V > 0.55 ? 'eroded_badlands' : (h >= 3 || hi > 170) ? 'wooded_badlands' : 'badlands';
  if (b.dw > 0.4) return 'desert';
  if (b.sw > 0.45) return t >= 3 ? 'mangrove_swamp' : 'swamp';
  if (magic > 0.5 && b.Hm > -0.25 && t >= 1) return Te > 0.2 ? 'veilwood' : b.Hm > 0.15 ? 'gloamwood' : 'elderwood';
  if ((b.ws || 0) > 0.5) return t >= 3 ? (h < 4 && weird ? 'windswept_savanna' : middleBiome(t, h, weird)) : SHATTERED[t][h];
  if ((b.pl > 0.35 || hi > 168) && b.mtn < 0.45) return plateauBiome(t, h, weird);
  return middleBiome(t, h, weird);
}

// ---------------------------------------------------------------- 2D shaping (inside _baseRaw, before rivers)
// windswept hills: rugged, bare uplands where erosion is middling and the land is inland (classic erosion 5);
// jagged peaks: sharper ridges where weirdness < 0; eroded badlands: hoodoo spires; deep ocean trenches and
// shallower submarine ravines. Sets g._bgWs (the windswept mask) for the classifier.
export function shape(g, x, z, wx, wz, h, C, E, T, Hm, V, mtn, rid, land, bw, pl) {
  const n = N(g);
  let ws = 0;
  if (land > 0.5 && mtn < 0.6) ws = sstep(0.16, 0.24, E) * sstep(0.5, 0.42, E) * sstep(0.1, 0.28, C) * (1 - mtn) * (1 - pl) * land * (1 - hotMask(T));
  if (ws > 0.01) { const r = 1 - Math.abs(n.ws.fbm2(wx / 170, wz / 170, 3)); h += ws * (r * r * 46 + n.ws.n2(wx / 31, wz / 31) * 4); }
  g._bgWs = ws;
  if (mtn > 0.3 && V < 0 && rid > 0.3) h += sstep(0.3, 0.7, mtn) * sstep(0, -0.35, V) * Math.pow(rid, 3) * 55;
  if (bw > 0.3) {
    const er = bw * sstep(0.45, 0.6, V) * sstep(-0.05, -0.2, Hm);
    if (er > 0.05) {
      const p = Math.abs(n.ho.n2(wx / 10, wz / 10));
      if (p > 0.42) h += er * Math.min(1, (p - 0.42) / 0.1) * (12 + 14 * Math.abs(n.ho.n2(wx / 70, wz / 70)) + n.ho.n2(wx / 3, wz / 3) * 3);
    }
  }
  if (C < -0.15) {
    const tr = 1 - Math.abs(n.tr.fbm2(wx / 1100, wz / 1100, 2)), dz = sstep(-0.3, -0.55, C);
    if (dz > 0 && tr > 0.93) h -= dz * sstep(0.93, 0.985, tr) * 24;
    const rv = Math.abs(n.rv.n2(wx / 420, wz / 420));
    if (rv < 0.02 && C < -0.2) { const f = 1 - rv / 0.02; h -= sstep(-0.2, -0.3, C) * Math.min(1, f / 0.35) * (9 + 9 * Math.abs(n.rv.n2(wx / 90, wz / 90))); }
    if (h < 40) h = 40;
  }
  return h;
}

// ---------------------------------------------------------------- surface and filler
const FROZEN_W = new Set(['frozen_ocean', 'deep_frozen_ocean', 'frozen_river']);
// does this column's water freeze at the top? (frozen oceans freeze in patches, as classic)
export function frozenWater(g, c) {
  const name = ALL[c.biome].name;
  if (FROZEN_W.has(name)) return name === 'frozen_river' || N(g).ice.n2(c.x / 22, c.z / 22) > -0.35;
  return c.T < -0.62 && !(ALL[PARENT[c.biome]].name === 'ocean' || ALL[PARENT[c.biome]].name === 'deep_ocean');
}
const r01 = (g, x, z, k) => hash3(x, k, z, g.seed + 6100);
// top block for the new biomes (and the ocean floors of all oceans); undefined = worldgen's own rule
export function surface(g, c, slope) {
  const name = ALL[c.biome].name, h = c.h, under = c.water > h;
  if (under) {
    const fam = ALL[PARENT[c.biome]].name;
    if (fam !== 'ocean' && fam !== 'deep_ocean') return undefined;
    const p = N(g).fl.n2(c.x / 26, c.z / 26), deep = h < SEA - 28;
    if (name === 'warm_ocean') return p < -0.7 ? B.gravel : B.sand;
    if (name.includes('lukewarm')) return p > 0.6 ? B.clay : p < -0.6 ? B.gravel : deep && p < 0 ? B.gravel : B.sand;
    if (name.includes('frozen') || name.includes('cold')) return p > 0.55 && !SITE_RULES.v ? B.sand : p < -0.65 ? B.clay : B.gravel;
    return p > 0.6 ? B.clay : p < -0.55 ? B.sand : deep ? B.gravel : (h > SEA - 12 ? B.sand : B.gravel);
  }
  if (c.road) return undefined;
  const R = r01(g, c.x, c.z, 1);
  switch (name) {
    case 'snowy_beach': return !SITE_RULES.v ? B.sand : h <= SEA ? B.gravel : B.snow_block;   // R177: cold shores are snow down to a gravel waterline, no sand
    case 'stony_shore': return slope > 1 || R < 0.7 ? B.stone : B.gravel;
    case 'frost_spires': return N(g).ice.n2(c.x / 18, c.z / 18) > 0.25 ? B.packed_ice : B.snow_block;
    case 'snowy_taiga': return slope > 3 ? B.stone : B.snowy_grass;
    case 'fir_grove': return slope > 3 ? B.stone : B.snow_block;
    case 'snowy_slopes': return slope > 3 ? B.stone : slope > 2 && R < 0.5 ? B.packed_ice : B.snow_block;
    case 'jagged_peaks': return slope > 2 ? B.stone : B.snow_block;
    case 'old_pine_taiga': case 'old_spruce_taiga': if (slope > 3) return B.stone; return N(g).pt.n2(c.x / 9, c.z / 9) > -0.1 ? B.podzol : R < 0.5 ? B.coarse_dirt : B.grass;
    case 'bamboo_thicket': return slope > 3 ? B.stone : N(g).pt.n2(c.x / 11, c.z / 11) > 0 ? B.podzol : B.grass;
    case 'windswept_gravel': return slope > 2 || N(g).pt.n2(c.x / 14, c.z / 14) > -0.2 ? B.gravel : slope > 1 ? B.stone : B.grass;
    case 'windswept_hills': case 'windswept_forest': return slope > 2 ? B.stone : B.grass;
    case 'windswept_savanna': return slope > 2 ? B.stone : N(g).pt.n2(c.x / 12, c.z / 12) > 0.1 ? B.coarse_dirt : B.grass;
    case 'savanna_plateau': return slope > 3 ? B.stone : N(g).pt.n2(c.x / 12, c.z / 12) > 0.45 ? B.coarse_dirt : B.grass;
    case 'mangrove_swamp': return h <= SEA + 2 ? B.mud : R < 0.4 ? B.mud : B.grass;
    case 'eroded_badlands': return slope > 0 || h > SEA + 20 ? g._clayBand(h) : B.red_sand;
    case 'wooded_badlands': return slope > 1 ? g._clayBand(h) : h > 150 ? (R < 0.55 ? B.coarse_dirt : B.grass) : B.red_sand;
    case 'stony_peaks': return slope > 2 ? (((h + (N(g).pt.n2(c.x / 30, c.z / 30) * 6 | 0)) >> 2) % 5 === 0 ? B.calcite : B.stone) : R < 0.3 ? B.gravel : B.stone;
    case 'snowy_peaks': return slope > 4 ? B.stone : slope > 1 && R < 0.45 ? B.packed_ice : R < 0.06 ? B.ice : B.snow_block;
    case 'sunflower_plains': case 'flower_forest': case 'old_birch_forest': case 'cherry_grove': case 'sparse_rainforest': return slope > 4 ? B.stone : undefined;
  }
  return undefined;
}
// [filler, depth] for the new tops; null = worldgen's own rule
export function filler(c, top, slope) {
  const name = ALL[c.biome].name;
  if (name === 'eroded_badlands' || (name === 'wooded_badlands' && top !== B.red_sand && top !== B.grass && top !== B.coarse_dirt)) return [top, 0];
  if (name === 'wooded_badlands') return [B.coarse_dirt, 2];
  if (top === B.podzol || top === B.coarse_dirt) return [B.dirt, 3];
  if (top === B.calcite) return [B.calcite, 2];
  if (name === 'snowy_beach' && !SITE_RULES.v) return [B.sand, 3];
  if (name === 'stony_shore' && top === B.gravel) return [B.stone, 0];
  return null;
}

// ---------------------------------------------------------------- the decoration pass (after flora)
const SNOWY = new Set(['snowy_tundra', 'frost_spires', 'snowy_taiga', 'fir_grove', 'snowy_slopes', 'snowy_beach', 'jagged_peaks', 'snowy_peaks', 'frozen_river', 'frozen_ocean', 'deep_frozen_ocean']);
const KELP = new Set(['ocean', 'deep_ocean', 'cold_ocean', 'deep_cold_ocean', 'deep_lukewarm_ocean', 'river']);
const GRASSY = new Set(['ocean', 'deep_ocean', 'cold_ocean', 'deep_cold_ocean', 'lukewarm_ocean', 'deep_lukewarm_ocean', 'warm_ocean', 'river', 'swamp', 'mangrove_swamp']);
const REEF_KINDS = ['tube', 'brain', 'bubble', 'fire', 'horn'];
let REEF = null;
function reefIds() {
  if (REEF) return REEF;
  REEF = { block: REEF_KINDS.map(k => B[k + '_reef_block']), fan: REEF_KINDS.map(k => B[k + '_reef_fan']), sprig: REEF_KINDS.map(k => B[k + '_reef_sprig']), deadBlock: B.dead_reef_block, deadFan: B.dead_reef_fan, deadSprig: B.dead_reef_sprig };
  return REEF;
}
let FLOWER_IDS = null;
const flowerIds = () => FLOWER_IDS || (FLOWER_IDS = FLOWERS.filter(f => !f.magic && !f.tall).map(f => f.id));
const isCube = id => { const d = BLOCKS[id]; return !!d && d.shape === 'cube' && d.solid !== false && !d.liquid; };
const isLeaf = id => { const d = BLOCKS[id]; return !!d && /leaves/.test(d.name); };
const cellRand = (g, gx, gz, k, s) => hash3(gx, k, gz, g.seed + s);

// candidates in cells of size S whose footprint (radius <= pad) can reach chunk (cx, cz)
function* cells(cx, cz, S, pad) {
  const x0 = Math.floor((cx * 16 - pad) / S), x1 = Math.floor((cx * 16 + 15 + pad) / S), z0 = Math.floor((cz * 16 - pad) / S), z1 = Math.floor((cz * 16 + 15 + pad) / S);
  for (let gz = z0; gz <= z1; gz++) for (let gx = x0; gx <= x1; gx++) yield [gx, gz];
}

export function decorate(g, d, cx, cz, cols) {
  wildFruit(g, d, cx, cz, cols, ALL);
  const ox = cx * 16, oz = cz * 16, n = N(g), RF = reefIds();
  const at = (lx, y, lz) => d[lx + (lz << 4) + (y << 8)];
  const put = (lx, y, lz, id) => { if (id !== undefined && y > 0 && y < WH) d[lx + (lz << 4) + (y << 8)] = id; };
  for (let lz = 0; lz < 16; lz++) for (let lx = 0; lx < 16; lx++) {
    const c = cols[lx + lz * 16], wx = ox + lx, wz = oz + lz, name = ALL[c.biome].name, h = c.h;
    const R = r01(g, wx, wz, 11), R2 = r01(g, wx, wz, 12);
    if (c.water > h) {
      // ---- under water
      const depth = c.water - h, floor = at(lx, h, lz);
      if (at(lx, h + 1, lz) !== B.water || depth < 2) continue;
      if (name === 'warm_ocean') {
        const rp = n.rf.n2(wx / 26, wz / 26) + n.rf.n2(wx / 7, wz / 7) * 0.25;
        if (rp > 0.12 && depth >= 4) {   // reef: lumpy towers of one kind per patch, dead patches, life on top
          const k = Math.floor((n.rf.n2(wx / 13 + 50, wz / 13) * 0.5 + 0.5) * 4.999), dead = n.rf.n2(wx / 40 - 30, wz / 40) > 0.55;
          const hh = Math.min(depth - 2, 1 + Math.floor((rp - 0.12) * 6 + Math.abs(n.rf.n2(wx / 2.5, wz / 2.5)) * 3.5));
          for (let y = 1; y <= hh; y++) put(lx, h + y, lz, dead || r01(g, wx, wz, 20 + y) < 0.07 ? RF.deadBlock : RF.block[k]);
          const tp = h + hh + 1;
          if (tp < c.water) { const q = r01(g, wx, wz, 13); if (q < 0.3) put(lx, tp, lz, dead ? RF.deadFan : RF.fan[(k + (q < 0.08 ? 1 : 0)) % 5]); else if (q < 0.55) put(lx, tp, lz, dead ? RF.deadSprig : RF.sprig[(k + (q < 0.35 ? 2 : 0)) % 5]); else if (q < 0.6) put(lx, tp, lz, B.sea_pickle); }
          continue;
        }
        if (R < 0.012 && floor === B.sand) { put(lx, h + 1, lz, B.sea_pickle); continue; }
      }
      // kelp forests: tall columns in patches, a block of water left above
      if (KELP.has(name) && depth >= 4 && n.kp.n2(wx / 34, wz / 34) > (name === 'river' ? 0.45 : 0.05) && R < 0.32) {
        const len = Math.min(depth - 1, 2 + Math.floor(R2 * R2 * 22) + (name === 'river' ? 0 : 3));
        for (let y = 1; y <= len; y++) put(lx, h + y, lz, B.kelp);
        continue;
      }
      // seagrass meadows: short and tall
      if (GRASSY.has(name) && n.kp.n2(wx / 15 + 70, wz / 15) > -0.25 && R < 0.42) {
        if (depth >= 3 && R2 < 0.25 && B.tall_seagrass !== undefined) { put(lx, h + 1, lz, B.tall_seagrass); put(lx, h + 2, lz, B.tall_seagrass_top); }
        else put(lx, h + 1, lz, B.seagrass);
        continue;
      }
      // magma vents on the deep floors
      if (name.startsWith('deep_') && h < SEA - 30 && hash3(wx >> 1, 15, wz >> 1, g.seed + 6111) < 0.006) {   // magma vents (bubble columns form over them)
        put(lx, h, lz, B.magma_rock); if (R < 0.5) put(lx, h - 1, lz, B.magma_rock);
        // the water above stays plain: the game's own bubble columns form over magma (parity builder)
        continue;
      }
      if (name === 'mangrove_swamp' && R < 0.05) { for (let y = 1; y <= depth + 1; y++) put(lx, h + y, lz, B.mangrove_roots); continue; }
      continue;
    }
    // ---- dry land
    const above = at(lx, h + 1, lz), top = at(lx, h, lz);
    // sugar cane on banks: next to water at the same level
    if (above === 0 && (top === B.grass || top === B.sand || top === B.dirt || top === B.podzol || top === B.mud || top === B.red_sand) && R < 0.16 && n.kp.n2(wx / 9, wz / 9 + 40) > 0) {
      let wet = false;
      for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const o = g.col(wx + a, wz + b); if (o.water > o.h && o.water === h && !(o.T < -0.55)) { wet = true; break; } }
      if (wet) { const k = 1 + Math.floor(R2 * 3); for (let y = 1; y <= k; y++) put(lx, h + y, lz, B.reeds); continue; }
    }
    if (above === 0) {
      if (name === 'sunflower_plains' && top === B.grass && n.pt.n2(wx / 20, wz / 20) > -0.2 && R < 0.2 && at(lx, h + 2, lz) === 0) { put(lx, h + 1, lz, B.sunflower); put(lx, h + 2, lz, B.sunflower_top); continue; }
      if (name === 'flower_forest' && top === B.grass && R < 0.32) { const F = flowerIds(); if (F.length) { const k = Math.floor((n.pt.n2(wx / 6, wz / 6) * 0.5 + 0.5) * F.length * 0.999 + (R2 < 0.25 ? 1 : 0)) % F.length; put(lx, h + 1, lz, F[k]); continue; } }
      if (name === 'cherry_grove' && top === B.grass && R < 0.16 && n.pt.n2(wx / 8, wz / 8) > -0.3) { put(lx, h + 1, lz, B.fallen_petals); continue; }
      if ((name === 'bamboo_thicket' && R < 0.11 && n.pt.n2(wx / 10 - 20, wz / 10) > -0.35) || (name === 'rainforest' && R < 0.0025)) {
        if (top === B.grass || top === B.podzol) { const k = 5 + Math.floor(R2 * 11); let y = 1; for (; y <= k && at(lx, h + y, lz) === 0; y++) put(lx, h + y, lz, B.bamboo); continue; }
      }
      if ((name === 'desert' && top === B.sand && R < 0.0045) || ((name === 'badlands' || name === 'eroded_badlands') && top === B.red_sand && R < 0.002)) {
        let free = true;
        for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const qa = lx + a, qb = lz + b; if (qa >= 0 && qa < 16 && qb >= 0 && qb < 16 && at(qa, h + 1, qb) !== 0) free = false; }
        if (free) { const k = 1 + Math.floor(R2 * 3); for (let y = 1; y <= k; y++) put(lx, h + y, lz, B.cactus); continue; }
      }
      if ((name === 'fir_grove' || name === 'snowy_slopes') && top === B.snow_block && B.drift_snow !== undefined && n.sn.n2(wx / 7, wz / 7) > 0.5) put(lx, h, lz, B.drift_snow);
    }
  }
  // ---- placed shapes that cross chunk borders (candidates from the neighbouring cells too)
  spikes(g, d, cx, cz);
  icebergs(g, d, cx, cz);
  boulders(g, d, cx, cz);
  // ---- snow cover last (on ground, leaves and the new shapes)
  for (let lz = 0; lz < 16; lz++) for (let lx = 0; lx < 16; lx++) {
    const c = cols[lx + lz * 16];
    if (c.water > c.h) continue;
    const name = ALL[c.biome].name;
    if (!SNOWY.has(name) && !(c.T < -0.55)) continue;
    for (let y = Math.min(WH - 2, c.h + 48); y >= c.h; y--) {
      const id = at(lx, y, lz);
      if (id === 0) continue;
      if ((isCube(id) || isLeaf(id)) && id !== B.ice && id !== B.packed_ice && id !== B.blue_ice && id !== B.snow_block && id !== B.drift_snow && at(lx, y + 1, lz) === 0) put(lx, y + 1, lz, B.snow_layer_1);
      break;
    }
  }
}

// frost spires: tall thin spikes of packed ice, a few very tall (classic ice spikes)
function spikes(g, d, cx, cz) {
  const ox = cx * 16, oz = cz * 16;
  for (const [gx, gz] of cells(cx, cz, 12, 5)) {
    if (cellRand(g, gx, gz, 1, 6201) > 0.35) continue;
    const x = gx * 12 + Math.floor(cellRand(g, gx, gz, 2, 6201) * 12), z = gz * 12 + Math.floor(cellRand(g, gx, gz, 3, 6201) * 12), c = g.col(x, z);
    if (ALL[c.biome].name !== 'frost_spires' || c.water > c.h) continue;
    const big = cellRand(g, gx, gz, 4, 6201) < 0.06, r = big ? 2.5 + cellRand(g, gx, gz, 5, 6201) * 1.5 : 1.2 + cellRand(g, gx, gz, 5, 6201) * 1.8, H = big ? 30 + cellRand(g, gx, gz, 6, 6201) * 20 : 7 + cellRand(g, gx, gz, 6, 6201) * 12;
    for (let dz = -5; dz <= 5; dz++) for (let dx = -5; dx <= 5; dx++) {
      const lx = x + dx - ox, lz = z + dz - oz;
      if (lx < 0 || lx > 15 || lz < 0 || lz > 15) continue;
      const q = Math.hypot(dx, dz) / r;
      if (q >= 1) continue;
      const top = c.h + Math.round(H * Math.pow(1 - q, 1.6)), base = lx + (lz << 4);
      for (let y = c.h - 2; y <= Math.min(WH - 2, top); y++) d[base + (y << 8)] = B.packed_ice;
    }
  }
}
// icebergs in frozen oceans: packed ice with a blue-ice heart and a snow cap, most of it below the water
function icebergs(g, d, cx, cz) {
  const ox = cx * 16, oz = cz * 16;
  for (const [gx, gz] of cells(cx, cz, 64, 20)) {
    if (cellRand(g, gx, gz, 1, 6301) > 0.55) continue;
    const x = gx * 64 + 14 + Math.floor(cellRand(g, gx, gz, 2, 6301) * 36), z = gz * 64 + 14 + Math.floor(cellRand(g, gx, gz, 3, 6301) * 36), c = g.col(x, z);
    const nm = ALL[c.biome].name;
    if ((nm !== 'frozen_ocean' && nm !== 'deep_frozen_ocean') || c.h > SEA - 6) continue;
    const tall = cellRand(g, gx, gz, 6, 6301) < 0.22, r = 7 + cellRand(g, gx, gz, 4, 6301) * 8 + (tall ? 2 : 0), H = tall ? 18 + cellRand(g, gx, gz, 5, 6301) * 16 : 5 + cellRand(g, gx, gz, 5, 6301) * 9;
    const n = N(g);
    for (let dz = -20; dz <= 20; dz++) for (let dx = -20; dx <= 20; dx++) {
      const lx = x + dx - ox, lz = z + dz - oz;
      if (lx < 0 || lx > 15 || lz < 0 || lz > 15) continue;
      const q = (Math.hypot(dx, dz) + n.ice.n2((x + dx) / 6, (z + dz) / 6) * 3) / r;
      if (q >= 1) continue;
      const f = 1 - q * q, top = SEA + Math.round(H * Math.pow(f, tall ? 2.2 : 1.3) * (0.8 + 0.4 * Math.abs(n.ice.n2((x + dx) / 3, (z + dz) / 3)))), bot = Math.max(SEA - 30, SEA - Math.round(H * 1.6 * f) - 2), base = lx + (lz << 4);
      for (let y = bot; y <= top; y++) { const i = base + (y << 8); if (d[i] === B.water || d[i] === B.ice || d[i] === 0) d[i] = q < 0.35 && y < top - 2 ? B.blue_ice : y === top && top > SEA + 1 ? B.snow_block : B.packed_ice; }
    }
  }
}
// mossy boulders in the old-growth taigas
function boulders(g, d, cx, cz) {
  const ox = cx * 16, oz = cz * 16;
  for (const [gx, gz] of cells(cx, cz, 16, 4)) {
    if (cellRand(g, gx, gz, 1, 6401) > 0.4) continue;
    const x = gx * 16 + 3 + Math.floor(cellRand(g, gx, gz, 2, 6401) * 10), z = gz * 16 + 3 + Math.floor(cellRand(g, gx, gz, 3, 6401) * 10), c = g.col(x, z);
    const nm = ALL[c.biome].name;
    if ((nm !== 'old_pine_taiga' && nm !== 'old_spruce_taiga' && nm !== 'windswept_forest') || c.water > c.h) continue;
    const r = 1.4 + cellRand(g, gx, gz, 4, 6401) * 1.4;
    for (let dy = -2; dy <= 3; dy++) for (let dz = -3; dz <= 3; dz++) for (let dx = -3; dx <= 3; dx++) {
      const lx = x + dx - ox, lz = z + dz - oz;
      if (lx < 0 || lx > 15 || lz < 0 || lz > 15 || Math.hypot(dx, dy * 1.2, dz) > r) continue;
      d[lx + (lz << 4) + ((c.h + 1 + dy) << 8)] = hash3(x + dx, c.h + dy, z + dz, g.seed + 6402) < 0.6 ? B.mossy_cobblestone : B.cobblestone;
    }
  }
}

// ---------------------------------------------------------------- Ember Realm
// The same regional fields genEmber already uses for its basalt deltas and soot country, plus two of ours
// for the fungus forests and the ash vale, so the realm's look and its biome names always agree.
export function emberBiome(g, x, z) {
  if (B.smooth_basalt !== undefined && g.e1.n2(x / 90 - 50, z / 90) > 0.22) return 'basalt_scar';
  if (B.soot_stone !== undefined && g.e2.n2(x / 140 + 31, z / 140) + g.e2.n2(x / 23, z / 23 + 9) * 0.15 > 0.18) return 'soot_heights';
  const n = N(g), f = n.ef.fbm2(x / 260, z / 260, 2) + n.ef.n2(x / 24, z / 24) * 0.05;
  if (f > 0.26) return 'emberwood';
  if (f < -0.3) return 'glimmerwood';
  if (n.ev.n2(x / 300 + 11, z / 300) + n.ev.n2(x / 30, z / 30) * 0.06 > 0.28) return 'ash_vale';
  return 'cinder_wastes';
}
// the Ember Realm's solid/air field for one column, exactly as genEmber interpolates it (4-block grid,
// bilinear in x/z, linear in y): lets features plan across chunk borders without the neighbour's blocks
function emberSolidCol(g, x, z, H) {
  const m = g._emCol || (g._emCol = new Map()), k = x * 65536 + z;
  let col = m.get(k);
  if (col) return col;
  const ny = H / 4 + 1, x0 = Math.floor(x / 4) * 4, z0 = Math.floor(z / 4) * 4, fx = (x - x0) / 4, fz = (z - z0) / 4;
  const cv = new Float32Array(ny);
  for (const [cx, cz, w] of [[x0, z0, (1 - fx) * (1 - fz)], [x0 + 4, z0, fx * (1 - fz)], [x0, z0 + 4, (1 - fx) * fz], [x0 + 4, z0 + 4, fx * fz]]) {
    if (w === 0) continue;
    for (let gy = 0; gy < ny; gy++) {
      const y = gy * 4, bias = (y < 30 ? (30 - y) / 30 * 0.9 : 0) + (y > 190 ? (y - 190) / 60 * 1.1 : 0) - (y > 50 && y < 150 ? 0.12 : 0);
      cv[gy] += w * (g.e0.fbm3(cx / 80, y / 50, cz / 80, 3) + g.e1.n3(cx / 24, y / 20, cz / 24) * 0.18 + bias);
    }
  }
  col = new Uint8Array(H);
  for (let y = 1; y < H - 1; y++) { const gy = y >> 2; col[y] = cv[gy] + (cv[gy + 1] - cv[gy]) * ((y & 3) / 4) > 0.14 ? 1 : 0; }
  if (m.size > 4096) m.clear();
  m.set(k, col);
  return col;
}
// one huge-fungus plan per 7-block cell (cached): anchor, floor, stem height, cap radius
function fungusAt(g, gx, gz, H) {
  const c = g._fgC || (g._fgC = new Map()), k = gx * 65536 + gz;
  if (c.has(k)) return c.get(k);
  let f = null;
  const rr = s => hash3(gx, s, gz, g.seed + 6510);
  if (rr(0) < 0.42) {
    const x = gx * 7 + 1 + Math.floor(rr(1) * 5), z = gz * 7 + 1 + Math.floor(rr(2) * 5), bio = emberBiome(g, x, z);
    // keep clear of the realm's old bridges (a corridor every 256 blocks, structures.js _ember_bridges) and its halls
    const mx = ((x - 4) % 256 + 256) % 256, mz = ((z - 4) % 256 + 256) % 256, bridge = mx <= 7 || mx >= 249 || mz <= 7 || mz >= 249;
    if ((bio === 'emberwood' || bio === 'glimmerwood') && !bridge && !(g.st?.near?.(1, x - 5, z - 5, x + 5, z + 5)?.length)) {
      const col = emberSolidCol(g, x, z, H);
      for (let y = 34; y < H - 20 && !f; y++) {
        if (!col[y] || col[y + 1]) continue;
        let room = 0; while (room < 16 && !col[y + 1 + room]) room++;
        const hh = Math.min(room - 3, 4 + Math.floor(rr(3 + y) * 9));
        if (hh >= 4) f = { x, z, y, hh, R: 2 + (hh > 8 ? 1 : 0), em: bio === 'emberwood' };
      }
    }
  }
  if (c.size > 8192) c.clear();
  c.set(k, f);
  return f;
}
let EGT = null;   // id -> 1 ember ground (cinderstone, ashsoil, soot), 2 loose growth that may sit on it (warts, mushrooms)
function emberTables() {
  if (EGT && EGT.n === BLOCKS.length) return EGT.t;
  const t = new Uint8Array(Math.max(BLOCKS.length, 65536));
  for (const n of ['cinderstone', 'ashsoil', 'soot_stone', 'polished_soot_stone']) if (B[n] !== undefined) t[B[n]] = 1;
  for (const n of ['ember_wart_0', 'ember_wart_1', 'ember_wart_2', 'ember_wart_3', 'brown_mushroom']) if (B[n] !== undefined) t[B[n]] = 2;
  EGT = { n: BLOCKS.length, t };
  return t;
}
const EMBER_GROUND = id => EGT.t[id] === 1;
export function decorateEmber(g, d, cx, cz, H) {
  const ox = cx * 16, oz = cz * 16, seed = g.seed, GT = emberTables();
  const at = (lx, y, lz) => (lx < 0 || lz < 0 || lx > 15 || lz > 15 || y < 0 || y >= H) ? -1 : d[lx + (lz << 4) + (y << 8)];
  const put = (lx, y, lz, id) => { if (lx >= 0 && lz >= 0 && lx <= 15 && lz <= 15 && y > 0 && y < H - 1 && id !== undefined) d[lx + (lz << 4) + (y << 8)] = id; };
  const wart = id => id >= (B.ember_wart_0 ?? -9) && id <= (B.ember_wart_3 ?? -9);
  const bios = new Array(256);
  for (let lz = 0; lz < 16; lz++) for (let lx = 0; lx < 16; lx++) {
    const wx = ox + lx, wz = oz + lz, bio = bios[lx + lz * 16] = emberBiome(g, wx, wz);
    if (bio === 'cinder_wastes' || bio === 'soot_heights') continue;
    const base = lx + (lz << 4);
    for (let y = 2; y < H - 2; y++) {
      const id = d[base + (y << 8)], up = d[base + ((y + 1) << 8)], gi = GT[id], gu = GT[up];
      const floor = gi === 1 && (up === 0 || gu === 2), ceil = id === 0 && gu === 1;
      if (!floor && !ceil) continue;   // inside rock or open air: nothing to dress
      const r = hash3(wx, y, wz, seed + 6500);
      if (floor) {
        if (gu === 2) put(lx, y + 1, lz, 0);
        if (bio === 'emberwood' || bio === 'glimmerwood') {
          const em = bio === 'emberwood';
          put(lx, y, lz, em ? B.ember_turf : B.glimmer_turf);
          if (r < 0.14) put(lx, y + 1, lz, em ? B.ember_roots : (r < 0.08 ? B.glimmer_roots : B.glimmer_sprouts));
          else if (r < 0.17) put(lx, y + 1, lz, em ? B.ember_fungus : B.glimmer_fungus);
          else if (!em && r < 0.19) { const k = 1 + Math.floor(hash3(wx, y, wz, seed + 6501) * 6); for (let q = 1; q <= k && at(lx, y + q, lz) === 0; q++) put(lx, y + q, lz, B.glimmer_tendrils); }
        } else if (bio === 'ash_vale') {
          put(lx, y, lz, g.e2.n2(wx / 17 + 5, wz / 17) > 0 ? B.ashsoil : B.soul_silt);
          if (r < 0.004 && B.pale_flame !== undefined) put(lx, y + 1, lz, B.pale_flame);
        } else if (bio === 'basalt_scar') {
          put(lx, y, lz, r < 0.3 ? B.soot_stone : r < 0.36 ? B.magma_rock : B.smooth_basalt);
          if (r > 0.985) { const k = 2 + Math.floor(hash3(wx, y, wz, seed + 6502) * 7); for (let q = 1; q <= k && at(lx, y + q, lz) === 0; q++) put(lx, y + q, lz, B.polished_basalt); }
        }
      } else if (ceil && (bio === 'emberwood' && r < 0.05)) {
        const k = 1 + Math.floor(hash3(wx, y, wz, seed + 6503) * 6); for (let q = 0; q < k && at(lx, y - q, lz) === 0; q++) put(lx, y - q, lz, B.ember_tendrils);
      } else if (ceil && bio === 'basalt_scar' && r < 0.04) put(lx, y + 1, lz, B.smooth_basalt);
    }
  }
  // huge fungi: planned on a jittered 7-block grid from the realm's own density field, so a fungus whose cap
  // crosses a chunk border is drawn the same from both sides (radius <= 3 + hanging tendrils)
  for (const [gx, gz] of cells(cx, cz, 7, 4)) {
    const f = fungusAt(g, gx, gz, H);
    if (!f) continue;
    const em = f.em, stem = em ? B.ember_stalk : B.glimmer_stalk, cap = em ? B.ember_wart_block : B.glimmer_wart_block;
    const lx = f.x - ox, lz = f.z - oz, top = f.y + f.hh, R = f.R;
    const soft = id => id === 0 || BLOCKS[id]?.shape === 'cross';
    if (lx >= 0 && lz >= 0 && lx <= 15 && lz <= 15 && (GT[at(lx, f.y, lz)] === 1 || at(lx, f.y, lz) === B.magma_rock || at(lx, f.y, lz) === B.ember_quartz_ore)) put(lx, f.y, lz, em ? B.ember_turf : B.glimmer_turf);   // the fungus makes its own floor
    for (let q = 1; q <= f.hh; q++) if (soft(at(lx, f.y + q, lz))) put(lx, f.y + q, lz, stem);
    for (let dy = -2; dy <= 1; dy++) for (let dz = -R; dz <= R; dz++) for (let dx = -R; dx <= R; dx++) {
      const dist = Math.hypot(dx, dz), rad = dy === 1 ? R - 1 : R;
      if (dist > rad + 0.4) continue;
      if (dy < 0 && dist < rad - 0.6) continue;   // a hat: open underneath, hanging rim
      const qx = lx + dx, qz = lz + dz;
      if (qx < 0 || qz < 0 || qx > 15 || qz > 15) continue;
      const hx = hash3(f.x + dx, top + dy, f.z + dz, seed + 6511);
      if (!soft(at(qx, top + dy, qz))) continue;
      put(qx, top + dy, qz, hx < 0.08 ? B.emberlight : cap);
      if (dy === -2 && em && hx > 0.7) for (let q = 1; q <= 1 + Math.floor(hx * 4); q++) if (at(qx, top + dy - q, qz) === 0) put(qx, top + dy - q, qz, B.ember_tendrils);
    }
  }
  // ash vale: bone spines rising from the ash
  if (hash3(cx, 7, cz, seed + 6520) < 0.22) {
    const lx = 4 + Math.floor(hash3(cx, 8, cz, seed + 6520) * 8), lz = 4 + Math.floor(hash3(cx, 9, cz, seed + 6520) * 8);
    if (bios[lx + lz * 16] === 'ash_vale') for (let y = 33; y < H - 20; y++) {
      const id = at(lx, y, lz);
      if ((id !== B.ashsoil && id !== B.soul_silt) || at(lx, y + 1, lz) !== 0) continue;
      const hh = 5 + Math.floor(hash3(cx, y, cz, seed + 6521) * 8), lean = hash3(cx, 10, cz, seed + 6520) < 0.5 ? 1 : 0;
      for (let q = 1; q <= hh; q++) { const sx = lx + (q > hh * 0.6 ? lean : 0); if (at(sx, y + q, lz) === 0) put(sx, y + q, lz, B.ancient_bone_block); }
      break;
    }
  }
}

// ---------------------------------------------------------------- Void Isles
// heart: the main isle; shards: the small isles; outer isles: highlands on their crowns, midlands on the
// flanks, barrens on the rims (classic end highlands/midlands/barrens follow height the same way)
export function voidBiome(g, x, z) {
  if (Math.hypot(x, z) < 130) return 'void_heart';
  let best = null, bd = 9;
  for (const is of g._isles(x - 1, z - 1, 48, x + 1, z + 1)) { if (is.main) continue; const q = Math.hypot(x - is.x, z - is.z) / is.r; if (q < bd) { bd = q; best = is; } }
  if (!best || bd >= 1.05) return 'void_barrens';
  if (best.r < 16) return 'void_shards';
  return bd < 0.45 ? 'void_highlands' : bd < 0.8 ? 'void_midlands' : 'void_barrens';
}
// pale stalks (the chorus role) on the outer isles' highlands and midlands
export function decorateVoid(g, d, cx, cz) {
  const ox = cx * 16, oz = cz * 16, seed = g.seed, STALK = B.pale_stalk, BLOOM = B.pale_bloom;
  if (STALK === undefined) return;
  const at = (lx, y, lz) => d[lx + (lz << 4) + (y << 8)];
  for (let lz = 1; lz < 15; lz++) for (let lx = 1; lx < 15; lx++) {
    const wx = ox + lx, wz = oz + lz, r = hash3(wx, 1, wz, seed + 6600);
    if (r > 0.012) continue;
    const t = g._voidTop(wx, wz);
    if (t < 0 || at(lx, t, lz) !== B.palestone || at(lx, t + 1, lz) !== 0) continue;
    const bio = voidBiome(g, wx, wz);
    if (bio !== 'void_highlands' && (bio !== 'void_midlands' || r > 0.005)) continue;
    const hh = 3 + Math.floor(hash3(wx, 2, wz, seed + 6600) * 6);
    for (let q = 1; q <= hh; q++) d[lx + (lz << 4) + ((t + q) << 8)] = STALK;
    const side = Math.floor(hash3(wx, 3, wz, seed + 6600) * 4), [ax, az] = [[1, 0], [-1, 0], [0, 1], [0, -1]][side], by = t + 2 + Math.floor(hh / 2);
    if (at(lx + ax, by, lz + az) === 0) { d[lx + ax + ((lz + az) << 4) + (by << 8)] = STALK; d[lx + ax + ((lz + az) << 4) + ((by + 1) << 8)] = BLOOM; }
    d[lx + (lz << 4) + ((t + hh + 1) << 8)] = BLOOM;
  }
}

// underwater cave mouths (for terrain/caves.js, owned by the worldgen builder): true where a cave may break
// through the sea floor; carved cells there should fill with water up to the sea, never air under water
export function seaCaveMouth(g, x, z) {
  const c = g.col(x, z), fam = ALL[PARENT[c.biome]].name;
  if ((fam !== 'ocean' && fam !== 'deep_ocean') || c.water - c.h < 8) return false;
  return N(g).rv.n2(x / 60 + 300, z / 60) > 0.55 && hash3(x >> 5, 17, z >> 5, g.seed + 6120) < 0.5;
}
// biome name at a point in any realm (spawns, debug overlay)
export function biomeAt(g, dim, x, z) {
  if (dim === 1) return emberBiome(g, Math.floor(x), Math.floor(z));
  if (dim === 2) return voidBiome(g, Math.floor(x), Math.floor(z));
  return ALL[g.col(Math.floor(x), Math.floor(z)).biome].name;
}
// sky / fog / water colours at a point (for the renderer; classic values)
export function airAt(g, dim, x, z) {
  if (dim !== 0) { const n = biomeAt(g, dim, x, z), a = REALM_AIR[n]; return { biome: n, fog: hexf(a.fog), sky: a.sky ? hexf(a.sky) : null, water: null }; }
  const b = ALL[g.col(Math.floor(x), Math.floor(z)).biome];
  return { biome: b.name, fog: b.air?.fog || b.fog, sky: b.sky, water: b.waterCol };
}

// ---------------------------------------------------------------- flora profiles for the new kinds
const P = PROFILES;
Object.assign(P, {
  flower_forest: { density: 0.42, glade: 0.35, giant: 0.06, trees: [[4, 'round', ['oak', 'beech', 'linden']], [2.5, 'conical', ['pine', 'fir']], [2, 'columnar', ['birch', 'aspen']], [0.6, 'shrub', ['linden']]], giants: [[1, 'giant', ['oak', 'beech']]],
    ground: { grass: 0.35, tall: 0.04, flowers: 0.06, patch: 0.4, patchDens: 0.8, mixed: 0.5, fern: 0.02 } },
  old_birch: { density: 0.78, glade: 0.22, giant: 0.18, trees: [[6, 'columnar', ['birch']], [2, 'columnar', ['frostbirch', 'aspen']], [2.5, 'conical', ['pine', 'fir']], [0.6, 'round', ['birch']]], giants: [[1, 'giant', ['birch', 'aspen']], [1, 'conical_giant', ['pine']]],
    ground: { grass: 0.4, tall: 0.04, flowers: 0.015, patch: 0.15, patchDens: 0.35, fern: 0.05, bracken: 0.02 } },
  old_taiga: { density: 0.8, glade: 0.2, giant: 0.62, trees: [[6, 'conical', ['fir', 'pine', 'larch']], [1.5, 'columnar', ['fir', 'pine']], [0.5, 'dead', ['pine']]], giants: [[3, 'conical_giant', ['fir', 'pine']]],
    ground: { grass: 0.2, fern: 0.16, bracken: 0.07, mush: 0.04, moss: 0.08, flowers: 0.003, bush: 0.012 }, deco: { moss: 0.08 } },
  grove: { density: 0.42, glade: 0.35, giant: 0.06, trees: [[6, 'conical', ['fir']], [1, 'columnar', ['fir']]], giants: [[1, 'conical_giant', ['fir']]], ground: { grass: 0.08, lichen: 0.06 } },
  snow_barren: { density: 0, glade: 1, giant: 0, trees: [], giants: [], ground: { lichen: 0.03 } },
  sparse_jungle: { density: 0.22, glade: 0.45, giant: 0.06, trees: [[4, 'round', ['mahogany', 'kapok']], [2, 'shrub', ['kapok', 'mahogany']], [1, 'palm', ['palm']]], giants: [[1, 'giant', ['kapok']]],
    ground: { grass: 0.45, fern: 0.12, flowers: 0.02, patch: 0.08, patchDens: 0.3, bush: 0.02 }, deco: { vines: 0.1 } },
  bamboo: { density: 0.3, glade: 0.3, giant: 0.2, trees: [[3, 'round', ['mahogany', 'kapok']], [2, 'shrub', ['kapok']]], giants: [[1, 'giant', ['kapok', 'mahogany']]],
    ground: { grass: 0.3, fern: 0.2, flowers: 0.01, moss: 0.04 }, deco: { vines: 0.14 } },
  mangrove: { density: 0.5, glade: 0.3, giant: 0.1, trees: [[5, 'round', ['mangrove']], [1.5, 'weeping', ['mangrove']]], giants: [[1, 'giant', ['mangrove']]],
    ground: { grass: 0.2, reeds: 0.12, lily: 0.14, moss: 0.08, fern: 0.03 }, deco: { vines: 0.14, moss: 0.06 } },
  cherry: { density: 0.3, glade: 0.4, giant: 0.06, trees: [[4, 'round', ['cherry']], [2, 'weeping', ['cherry']], [1, 'layered', ['cherry']]], giants: [[1, 'giant', ['cherry']]],
    ground: { grass: 0.5, tall: 0.04, flowers: 0.04, patch: 0.3, patchDens: 0.6, mixed: 0.3 } },
  windswept: { density: 0.07, glade: 0.6, giant: 0, trees: [[4, 'conical', ['fir', 'pine']], [1.5, 'round', ['oak']], [1, 'shrub', ['fir']]], giants: [], ground: { grass: 0.3, flowers: 0.004 } },
  windswept_forest: { density: 0.6, glade: 0.28, giant: 0.08, trees: [[6, 'conical', ['fir', 'pine']], [2.5, 'round', ['oak', 'beech']]], giants: [[1, 'conical_giant', ['fir']]], ground: { grass: 0.3, fern: 0.06, moss: 0.03 } },
  wooded_badlands: { density: 0.28, glade: 0.45, giant: 0, trees: [[3, 'conical', ['pine', 'juniper']], [2.5, 'round', ['oak']], [2, 'shrub', ['oak', 'juniper']]], giants: [], ground: { grass: 0.25, desert: 0.01 } },
});
// rules are tried newest first, so the most specific go last here
for (const [re, k] of [
  [/^wooded_badlands/, 'wooded_badlands'], [/^windswept_forest/, 'windswept_forest'], [/^windswept_(hills|gravel)/, 'windswept'],
  [/^cherry_grove/, 'cherry'], [/^mangrove/, 'mangrove'], [/^bamboo/, 'bamboo'], [/^sparse_rainforest/, 'sparse_jungle'],
  [/^(frost_spires|snowy_slopes)/, 'snow_barren'], [/^fir_grove/, 'grove'], [/^old_(pine|spruce)_taiga/, 'old_taiga'], [/^old_birch/, 'old_birch'],
  [/^flower_forest/, 'flower_forest'], [/^sunflower_plains/, 'plains'], [/^(snowy_beach|stony_shore)/, 'beach'],
]) addKindRule(re, k);

// ---------------------------------------------------------------- spawns (classic per-biome rows, our mobs)
// parent biomes pass their rows on (spawns.js matches biome or family); these are the classic extras
export const SPAWN_ROWS = [
  ['monster', { type: 'frost_archer', w: 80, n: [1, 1], biomes: ['frost_spires', 'snowy_taiga', 'fir_grove', 'snowy_slopes', 'frozen_river', 'frozen_ocean', 'jagged_peaks'], cave: false }],
  ['monster', { type: 'dune_walker', w: 80, n: [1, 1], biomes: ['desert'], cave: false }],
  ['monster', { type: 'gel_cube_l', w: 40, n: [1, 1], biomes: ['mangrove_swamp'], cave: false, moon: true, cap: 3 }],
  ['water', { type: 'tidewalker', w: 10, n: [1, 1], biomes: ['warm_ocean', 'lukewarm_ocean', 'deep_lukewarm_ocean', 'cold_ocean', 'deep_cold_ocean', 'frozen_ocean', 'deep_frozen_ocean', 'frozen_river'], cap: 3 }],
  ['water', { type: 'tidesong', w: 2, n: [1, 2], biomes: ['warm_ocean', 'lukewarm_ocean', 'deep_lukewarm_ocean'], anyLight: true, cap: 3 }],
  ['water', { type: 'inkling', w: 6, n: [2, 4], biomes: ['cold_ocean', 'deep_cold_ocean', 'lukewarm_ocean', 'deep_lukewarm_ocean'], anyLight: true, cap: 6 }],
  ['water', { type: 'spinepuff', w: 4, n: [1, 1], biomes: ['warm_ocean', 'lukewarm_ocean', 'deep_lukewarm_ocean'], anyLight: true, cap: 2 }],
  ['water', { type: 'glassfish', w: 6, n: [2, 4], biomes: ['warm_ocean', 'lukewarm_ocean'], anyLight: true, cap: 8 }],
  ['creature', { type: 'frostbear', w: 2, n: [1, 2], ground: ['snow_block', 'snowy_grass', 'ice', 'packed_ice'], biomes: ['frost_spires', 'frozen_ocean', 'deep_frozen_ocean'], cap: 2 }],
  ['creature', { type: 'craghorn', w: 6, n: [1, 3], ground: ['snow_block', 'stone', 'packed_ice', 'snowy_grass', 'grass'], biomes: ['jagged_peaks', 'snowy_slopes', 'fir_grove'] }],
  ['creature', { type: 'duskfox', w: 6, n: [1, 3], ground: ['grass', 'snowy_grass', 'snow_block', 'podzol', 'coarse_dirt'], biomes: ['fir_grove', 'snowy_taiga', 'old_pine_taiga', 'old_spruce_taiga'], cap: 3 }],
  ['creature', { type: 'greymaw', w: 4, n: [2, 4], ground: ['grass', 'snowy_grass', 'podzol', 'coarse_dirt'], biomes: ['old_pine_taiga', 'old_spruce_taiga', 'snowy_taiga', 'windswept_forest'], cap: 4 }],
  ['creature', { type: 'dunrunner', w: 5, n: [2, 6], ground: ['grass', 'coarse_dirt'], biomes: ['sunflower_plains', 'savanna_plateau', 'windswept_savanna'] }],
  ['creature', { type: 'burrowkit', w: 4, n: [2, 3], ground: ['grass', 'snowy_grass', 'snow_block', 'sand'], biomes: ['frost_spires', 'snowy_taiga', 'fir_grove', 'cherry_grove', 'flower_forest', 'old_birch_forest'] }],
  ['creature', { type: 'packhorn', w: 3, n: [2, 4], ground: ['grass', 'stone', 'gravel'], biomes: ['windswept_hills', 'windswept_gravel', 'windswept_forest', 'windswept_savanna'], cap: 6 }],
  ['creature', { type: 'shellback', w: 3, n: [2, 4], ground: ['sand'], biomes: ['beach'], cap: 5 }],
  ['creature', { type: 'croaker', w: 6, n: [2, 4], ground: ['grass', 'mud', 'clay'], biomes: ['mangrove_swamp'], cap: 5 }],
  ['creature', { type: 'hearthcat', w: 2, n: [1, 1], ground: ['grass', 'podzol'], biomes: ['sparse_rainforest', 'bamboo_thicket'], cap: 2 }],
  ['creature', { type: 'bloomwing', w: 4, n: [1, 2], ground: ['grass'], biomes: ['flower_forest', 'cherry_grove', 'sunflower_plains'], cap: 3 }],
];
export const EMBER_SPAWN_ROWS = [
// classic Nether rows per biome (nether_wastes, soul_sand_valley, crimson_forest, warped_forest, basalt_deltas); the base realm table keeps only structure rows
  ['monster', { type: 'cinder_imp', w: 50, n: [1, 1], biomes: ['cinder_wastes'], cap: 2 }],
  ['monster', { type: 'greyed_haggler', w: 100, n: [4, 4], solid: true, biomes: ['cinder_wastes'], cap: 6 }],
  ['monster', { type: 'magma_blob', w: 2, n: [4, 4], solid: true, biomes: ['cinder_wastes'], cap: 4 }],
  ['monster', { type: 'voidling', w: 1, n: [4, 4], solid: true, biomes: ['cinder_wastes'], cap: 4 }],
  ['monster', { type: 'ember_haggler', w: 15, n: [4, 4], solid: true, biomes: ['cinder_wastes'], cap: 4 }],
  ['lava', { type: 'ash_strider', w: 60, n: [1, 1], biomes: ['cinder_wastes'], cap: 4 }],
  ['monster', { type: 'cinder_skeleton', w: 20, n: [5, 5], solid: true, biomes: ['ash_vale'], cap: 5 }],
  ['monster', { type: 'cinder_imp', w: 50, n: [1, 1], biomes: ['ash_vale'], cap: 2 }],
  ['monster', { type: 'voidling', w: 1, n: [4, 4], solid: true, biomes: ['ash_vale'], cap: 4 }],
  ['lava', { type: 'ash_strider', w: 120, n: [1, 1], biomes: ['ash_vale'], cap: 4 }],
  ['monster', { type: 'cinder_boar', w: 9, n: [4, 4], solid: true, biomes: ['emberwood'], cap: 4 }],
  ['monster', { type: 'ember_haggler', w: 5, n: [4, 4], solid: true, biomes: ['emberwood'], cap: 4 }],
  ['monster', { type: 'greyed_haggler', w: 1, n: [4, 4], solid: true, biomes: ['emberwood'], cap: 4 }],
  ['monster', { type: 'voidling', w: 1, n: [4, 4], solid: true, biomes: ['glimmerwood'], cap: 4 }],
  ['monster', { type: 'cinder_imp', w: 40, n: [1, 1], biomes: ['basalt_scar'], cap: 2 }],
  ['monster', { type: 'magma_blob', w: 100, n: [4, 4], solid: true, biomes: ['basalt_scar'], cap: 5 }],
  ['lava', { type: 'ash_strider', w: 60, n: [1, 1], biomes: ['basalt_scar'], cap: 4 }],
  ['monster', { type: 'cinder_imp', w: 20, n: [1, 1], biomes: ['soot_heights'], cap: 2 }],
  ['monster', { type: 'magma_blob', w: 20, n: [2, 2], solid: true, biomes: ['soot_heights'], cap: 4 }],
  ['monster', { type: 'greyed_haggler', w: 40, n: [3, 3], solid: true, biomes: ['soot_heights'], cap: 5 }],
  ['lava', { type: 'ash_strider', w: 30, n: [1, 1], biomes: ['soot_heights'], cap: 3 }],
];
// worldgen-independent: which ember rows stay out of a biome (the glimmerwood is the quiet wood)
export const EMBER_QUIET = ['glimmerwood'];
export { fungusAt as _fungusAt, emberSolidCol as _emberSolidCol };
