// Kitchen tables: classic cooking-pot recipes (Leif's rule: every recipe still accepts any extra ingredients,
// which shift the profile a little), cutting-board cuts, skillet results, feasts and crafting recipes.
// Names are registry names; ids are resolved lazily through BY_NAME so this module loads before content.
import { BY_NAME as B, ITEMS } from '../blocks.js';

const MEAT_BEEF = ['raw_beef', 'steak', 'minced_beef', 'beef_patty'];
const CHICKEN = ['raw_chicken', 'cooked_chicken', 'chicken_cuts', 'cooked_chicken_cuts'];
const FISH = ['silverfin', 'rosefin', 'fish_slice', 'cooked_silverfin', 'cooked_rosefin', 'cooked_fish_slice'];
const CABBAGE = ['cabbage', 'cabbage_leaf'];
const POTATO = ['potato', 'baked_potato'];
const COMFORT = [{ key: 'comfort', ticks: 2400, base: 6 }], NOURISH = [{ key: 'nourishment', ticks: 3600, base: 8 }];
// needs: each entry is a list of names (one distinct ingredient from it) or { any: [...], n } (n of them)
export const POT_RECIPES = [
  { key: 'beef_stew', needs: [MEAT_BEEF, ['carrot'], POTATO], effects: COMFORT },
  { key: 'chicken_soup', needs: [CHICKEN, ['carrot'], CABBAGE, ['onion']], effects: COMFORT },
  { key: 'vegetable_soup', needs: [['carrot'], POTATO, ['beetroot'], CABBAGE], effects: COMFORT },
  { key: 'fish_stew', needs: [FISH, ['tomato', 'tomato_sauce'], ['onion']], effects: COMFORT },
  { key: 'pumpkin_soup', needs: [['pumpkin_slice', 'pumpkin'], CABBAGE, ['onion'], ['milk_bucket']], effects: COMFORT },
  { key: 'fried_rice', needs: [['rice'], ['egg'], ['carrot'], ['onion']], effects: NOURISH },
  { key: 'mushroom_rice', needs: [['rice'], ['brown_mushroom', 'red_mushroom'], ['onion', 'carrot', 'potato']], effects: NOURISH },
  { key: 'pasta_with_meatballs', needs: [['raw_pasta'], ['minced_beef', 'beef_patty'], ['tomato', 'tomato_sauce']], effects: NOURISH },
  { key: 'noodle_soup', needs: [['raw_pasta'], FISH, ['kelp', 'dried_kelp'], ['egg']], effects: NOURISH },
  { key: 'ratatouille', needs: [['tomato'], ['onion'], ['beetroot'], CABBAGE], effects: NOURISH },
  { key: 'wheat_porridge', needs: [{ any: ['wheat', 'rice'], n: 2 }, ['sugar', 'bramble_berries', 'apple', 'milk_bucket']], effects: COMFORT },
  { key: 'cabbage_rolls', needs: [CABBAGE, ['minced_beef', 'raw_beef', 'rice', 'bacon', 'fish_slice', 'chicken_cuts', 'brown_mushroom', 'carrot']], container: null, portions: p => Math.max(2, p), effects: [] },
  { key: 'tomato_sauce', needs: [{ any: ['tomato'], n: 2 }], effects: [] },
].map(r => ({ mult: 1.2, ...r }));
export const RECIPE_BY_KEY = Object.fromEntries(POT_RECIPES.map(r => [r.key, r]));

// greedy match of one recipe against grouped pot contents; returns true when every need is met
function meets(r, groups) {
  const left = new Map(groups.map(g => [g.id, g.n]));
  for (const need of r.needs) {
    const names = Array.isArray(need) ? need : need.any, n = Array.isArray(need) ? 1 : need.n;
    let got = 0;
    for (const nm of names) { const id = B[nm]; if (id === undefined) continue; const have = left.get(id) || 0; const k = Math.min(have, n - got); if (k > 0) { left.set(id, have - k); got += k; } if (got >= n) break; }
    if (got < n) return false;
  }
  return true;
}
// the most specific recipe the contents satisfy (extra ingredients never block a recipe); needs water
export function matchRecipe(groups, water = 1) {
  if (!(water > 0)) return null;
  let best = null;
  for (const r of POT_RECIPES) if (meets(r, groups) && (!best || r.needs.length > best.needs.length)) best = r;
  return best;
}

// cutting board: input name -> outputs [[name, n], ...]. Matched by exact name, then by pattern.
export const CUTS = {
  cabbage: [['cabbage_leaf', 2]], raw_beef: [['minced_beef', 2]], raw_meat: [['ham', 1]], ham: [['bacon', 2], ['bone', 1]],
  raw_chicken: [['chicken_cuts', 2]], cooked_chicken: [['cooked_chicken_cuts', 2]],
  silverfin: [['fish_slice', 2]], rosefin: [['fish_slice', 2]], cooked_silverfin: [['cooked_fish_slice', 2]], cooked_rosefin: [['cooked_fish_slice', 2]],
  pumpkin: [['pumpkin_slice', 4]], melon: [['melon_slice', 9]], tall_grass: [['straw', 1]], wheat: [['straw', 1], ['wheat_seeds', 1]],
  rice_panicle: [['rice', 1], ['straw', 1]], dough: [['raw_pasta', 2]], cake_0: [['cookie', 3]], tomato: [['tomato_seeds', 2]],
};
export const CUT_PATTERNS = [[/^tuft_|_grass$|hay|^straw_bale$/, [['straw', 1]]]];
export function cutsFor(id) {
  const n = ITEMS[id]?.name; if (!n) return null;
  if (CUTS[n]) return CUTS[n];
  for (const [re, out] of CUT_PATTERNS) if (re.test(n) && n !== 'straw') return out;
  return null;
}
// knife tiers: [name, material, durability, damage, bonus chance of one extra of the first output]
export const KNIVES = [['flint_knife', 'flint', 120, 3, 0], ['iron_knife', 'iron_ingot', 250, 4, 0.1], ['gold_knife', 'gold_ingot', 60, 3, 0.15], ['skycrystal_knife', 'skycrystal', 1500, 5, 0.25]];
export function cutResult(id, knifeBonus = 0, rng = Math.random) {
  const out = cutsFor(id); if (!out) return null;
  return out.map(([nm, n], i) => [B[nm], n + (i === 0 && rng() < knifeBonus ? 1 : 0)]).filter(([x]) => x !== undefined);
}

// skillet: fast single-item cooking over heat. Falls back to the smelting table for food.
export const SKILLET = { minced_beef: 'beef_patty', bacon: 'cooked_bacon', ham: 'smoked_ham', chicken_cuts: 'cooked_chicken_cuts', fish_slice: 'cooked_fish_slice', egg: 'fried_egg' };
export const SKILLET_TICKS = 40;
export function skilletResult(id, smelt = {}) {
  const n = ITEMS[id]?.name; if (!n) return null;
  if (SKILLET[n] && B[SKILLET[n]] !== undefined) return B[SKILLET[n]];
  const out = smelt[id];
  return out !== undefined && ITEMS[out]?.food ? out : null;
}

// feasts: placeable, served by portions. Their portion profile comes from the fixed ingredient list.
export const FEASTS = [
  { name: 'roast_feast', portion: 'roast_portion', servings: 4, container: 'bowl', ingredients: ['cooked_chicken', 'bread', 'carrot', 'baked_potato', 'onion'], effects: NOURISH },
  { name: 'stuffed_pumpkin', portion: 'stuffed_pumpkin_portion', servings: 4, container: 'bowl', ingredients: ['pumpkin', 'rice', 'onion', 'brown_mushroom', 'potato', 'cabbage_leaf'], effects: COMFORT },
  { name: 'apple_pie', portion: 'apple_pie_slice', servings: 4, container: null, ingredients: ['pie_crust', 'apple', 'apple', 'apple', 'sugar', 'sugar'], effects: [] },
  { name: 'berry_pie', portion: 'berry_pie_slice', servings: 4, container: null, ingredients: ['pie_crust', 'bramble_berries', 'bramble_berries', 'bramble_berries', 'milk_bucket', 'sugar'], effects: [] },
];

// crafting recipes (applied once recipes.js is loaded): [kind, pattern|list, key|null, out, n]
export function craftingList() {
  const PL = ['oak_planks', 'birch_planks', 'pine_planks', 'amberwood_planks', 'duskwood_planks', 'canopy_planks'].map(n => B[n]).filter(x => x !== undefined);
  const L = [
    ['shaped', ['S S', 'P P', 'PPP'], { S: B.stick, P: PL }, 'wooden_pot', 1],
    ['shaped', ['ISI', 'I I', 'III'], { I: B.iron_ingot, S: B.stick }, 'cooking_pot', 1],
    ['shaped', ['III', 'BCB', 'BBB'], { I: B.iron_ingot, B: B.bricks, C: B.campfire ?? B.coal }, 'stove', 1],
    ['shaped', ['SPP'], { S: B.stick, P: PL }, 'cutting_board', 1],
    ['shaped', ['II ', 'II ', '  S'], { I: B.iron_ingot, S: B.stick }, 'skillet', 1],
    ['shaped', ['P', 'P', 'S'], { P: PL, S: B.stick }, 'wooden_spoon', 1],
    ['shaped', ['S', 'S', 'S'], { S: B.straw }, 'rope', 4],
    ['shaped', ['SSS', 'SSS', 'SSS'], { S: B.straw }, 'straw_bale', 1],
    ['shaped', ['SS', 'SS'], { S: B.straw }, 'canvas', 1],
    ['shapeless', [B.straw_bale], null, 'straw', 9],
    ['shapeless', [B.dirt, B.straw, B.straw, B.straw, B.bone_meal, B.bone_meal, B.wheat_seeds], null, 'organic_compost', 1],
    ['shapeless', [B.wheat, B.wheat, B.egg], null, 'dough', 2],
    ['shapeless', [B.wheat, B.wheat, B.wheat, B.egg], null, 'pie_crust', 1],
    ['shapeless', [B.cabbage], null, 'cabbage_seeds', 1],
    ['shapeless', [B.tomato], null, 'tomato_seeds', 1],
  ];
  for (const [nm, mat] of KNIVES.map(k => [k[0], k[1]])) L.push(['shaped', [' M', 'S '], { M: B[mat], S: B.stick }, nm, 1]);
  for (const f of FEASTS) L.push(['shapeless', f.ingredients.map(n => B[n]), null, f.name, 1]);
  return L.filter(([, p, k]) => (Array.isArray(p) ? p : []).every(x => typeof x === 'string' || x !== undefined) && (!k || Object.values(k).every(v => v !== undefined && (!Array.isArray(v) || v.length))));
}
