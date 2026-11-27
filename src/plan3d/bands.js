// Depth bands of the underworld and the theme rotation that keeps the endless deep new.
//   depth = blocks below the local surface (gen.col(x, z).h - y)
//   shallow   0-200   survivors' villages, old mines, catacombs, nests, lakes with docks, prisons
//   deep    200-800   Aurwright holds, lost cities, labyrinths, temples to the Hunger, quarries, forges, chasms, fortresses
//   abyss   800-1600  the gilded lost cities of Orlhame, roots of the Ember, the Hush deep, colossal pillared halls
//   endless  1600+    every 500 blocks a new stratum: a rotated pool of site kinds, a stone family, a light, a twist
// Pure data + small pure functions; deterministic from (seed, band index).
import { hash3 } from '../noise.js';

export const BANDS = [
  { key: 'shallow', d0: 0, d1: 200, p: 0.75, kinds: { survivor_village: 3, mine_works: 2.2, catacomb: 2, monster_nest: 2, lake_dock: 1.4, prison: 1, hold_town: 0.6 } },
  { key: 'deep', d0: 200, d1: 800, p: 0.8, kinds: { hold_town: 3, lost_city: 2, labyrinth: 2, hunger_temple: 1.5, prison: 0.8, quarry: 1.5, lava_forge: 1.4, chasm_bridge: 1.4, lake_dock: 0.8, dark_fortress: 1.5, brood_nest: 1.4, lich_tomb: 1, survivor_village: 1 } },
  { key: 'abyss', d0: 800, d1: 1600, p: 0.85, kinds: { lost_city: 2.5, ember_roots: 2, hush_deep: 2, dark_fortress: 2, lich_tomb: 1.5, chasm_bridge: 1.6, labyrinth: 1.4, hold_town: 0.9, brood_nest: 1.4, pillared_hall: 2, hunger_temple: 1 } },
];
export const ENDLESS_D0 = 1600, ENDLESS_STEP = 500;
export const ALL_KINDS = ['survivor_village', 'mine_works', 'catacomb', 'monster_nest', 'lake_dock', 'prison', 'hold_town', 'lost_city', 'labyrinth', 'hunger_temple', 'quarry', 'lava_forge', 'chasm_bridge', 'dark_fortress', 'brood_nest', 'lich_tomb', 'ember_roots', 'hush_deep', 'pillared_hall'];
// who lives there: folk (trade, food), evil (garrisons, raids), beasts (nests), none (ruins, mazes)
export const KIND_ROLE = {
  survivor_village: 'folk', hold_town: 'folk', lake_dock: 'folk', mine_works: 'ruin', quarry: 'ruin', lava_forge: 'folk',
  catacomb: 'ruin', labyrinth: 'ruin', lost_city: 'ruin', pillared_hall: 'ruin', chasm_bridge: 'ruin', ember_roots: 'beast',
  monster_nest: 'beast', brood_nest: 'beast', prison: 'evil', hunger_temple: 'evil', dark_fortress: 'evil', lich_tomb: 'evil', hush_deep: 'evil',
};
// stone families and lights for the endless rotation (block names; resolved by the planner)
export const FAMILIES = [
  { name: 'primeval', rock: 'primeval_stone', wall: 'hold_bricks', trim: 'gilded_hold_trim', floor: 'polished_duskstone', light: 'deep_lantern' },
  { name: 'basalt', rock: 'abyssal_basalt', wall: 'duskstone_bricks', trim: 'polished_duskstone', floor: 'dusk_tiles', light: 'old_lantern' },
  { name: 'gilded', rock: 'umbral_stone', wall: 'ashen_bricks', trim: 'gilded_ashen_bricks', floor: 'polished_duskstone', light: 'deep_lantern' },
  { name: 'ember', rock: 'abyssal_basalt', wall: 'ember_bricks', trim: 'ember_root', floor: 'magma_rock', light: 'ember_lantern' },
  { name: 'hush', rock: 'umbral_stone', wall: 'hush_bricks', trim: 'pale_pillar', floor: 'pale_bricks', light: 'hush_bloom' },
  { name: 'crystal', rock: 'gloomrock', wall: 'lumen_bricks', trim: 'lumen_pillar', floor: 'polished_duskstone', light: 'crystal_cluster' },
  { name: 'bone', rock: 'gloomrock', wall: 'bone_bricks', trim: 'ancient_bone_block', floor: 'bone_bricks', light: 'candle_4_lit' },
  { name: 'hunger', rock: 'abyssal_basalt', wall: 'hunger_stone', trim: 'obsidian', floor: 'hunger_stone', light: 'magma_rock' },
];
export const TWISTS = ['none', 'flooded', 'lava_lit', 'crystal_grown', 'rooted', 'bone_built', 'gilded', 'silent', 'vast'];

// band of a depth (blocks below the surface); endless bands carry their own pool, family and twist
const ENDLESS = new Map();
export function bandOf(depth, seed = 0) {
  if (depth < ENDLESS_D0) { for (let i = 0; i < BANDS.length; i++) if (depth < BANDS[i].d1) return Object.assign({ index: i }, BANDS[i], BANDS[i].fam ? null : { fam: famFor(i) }); return BANDS[2]; }
  const k = Math.floor((depth - ENDLESS_D0) / ENDLESS_STEP), key = seed + ':' + k;
  let b = ENDLESS.get(key);
  if (b) return b;
  b = endlessBand(k, seed);
  if (ENDLESS.size > 512) ENDLESS.clear();
  ENDLESS.set(key, b);
  return b;
}
const famFor = i => [FAMILIES[0], FAMILIES[1], FAMILIES[2]][i];
// endless band k: a pool of 5 kinds taken from a rotation (stride 7 over 19 kinds, coprime, so neighbours never
// repeat the pool), one stone family, one twist; never the same (family, twist) as the band above
export function endlessBand(k, seed = 0) {
  const n = ALL_KINDS.length, start = (k * 7 + Math.floor(hash3(0, 3, 9, seed + 911) * n)) % n, kinds = {};   // stride 7 over 19: a stratum never repeats the pool above it
  for (let j = 0; j < 5; j++) kinds[ALL_KINDS[(start + j * 4) % n]] = 1 + hash3(k, j, 5, seed + 913) * 2;
  const f = (k * 3 + Math.floor(hash3(k, 1, 1, seed + 917) * 2)) % FAMILIES.length;
  const t = 1 + ((k * 5 + Math.floor(hash3(k, 2, 2, seed + 919) * 3)) % (TWISTS.length - 1));
  return { key: 'endless', index: 3 + k, k, d0: ENDLESS_D0 + k * ENDLESS_STEP, d1: ENDLESS_D0 + (k + 1) * ENDLESS_STEP, p: Math.min(0.9, 0.8 + k * 0.01), kinds, fam: FAMILIES[f], twist: TWISTS[t], scale: Math.min(1.6, 1 + k * 0.06) };
}
// danger 0..3 and loot tier 0..4 by depth (matches spawns.js dangerAt's depth terms: 1 at 400 down, more past it)
export function dangerOfDepth(depth) { const deep = Math.min(1, depth / 400), below = depth > 400 ? Math.min(1, (depth - 400) / 2000) : 0; return Math.min(3, deep + below + (depth > 2400 ? Math.min(1, (depth - 2400) / 4000) : 0)); }
export function lootTier(depth) { return depth < 200 ? 0 : depth < 800 ? 1 : depth < 1600 ? 2 : depth < 3600 ? 3 : 4; }
