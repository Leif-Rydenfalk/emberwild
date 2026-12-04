// Kitchen tables: classic cooking-pot recipes (Leif's rule: every recipe still accepts any extra ingredients,
// which shift the profile a little), cutting-board cuts, skillet results, feasts and crafting recipes.
// Names are registry names; ids are resolved lazily through BY_NAME so this module loads before content.
import { needOf, meetsProps } from '../itemprops.js';
import { BY_NAME as B, ITEMS } from '../blocks.js';
import { MENU_RECIPES, MENU_SKILLET, MENU_CUTS, MENU_FEASTS } from './menu.js';
import { ORCHARD_FEASTS } from './orchard.js';

const MEAT_BEEF = ['raw_beef', 'steak', 'minced_beef', 'beef_patty'];
const CHICKEN = ['raw_chicken', 'cooked_chicken', 'chicken_cuts', 'cooked_chicken_cuts'];
const FISH = ['silverfin', 'rosefin', 'fish_slice', 'cooked_silverfin', 'cooked_rosefin', 'cooked_fish_slice'];
const CABBAGE = ['cabbage', 'cabbage_leaf'];
const POTATO = ['potato', 'baked_potato'];
const VEG_RE = /^(tomato|onion|cabbage|cabbage_leaf|carrot|beetroot|potato|baked_potato|pumpkin_slice|brown_mushroom|red_mushroom|kelp|dried_kelp)$/;
const MEATY_RE = /^(raw_beef|steak|minced_beef|beef_patty|raw_chicken|cooked_chicken|chicken_cuts|cooked_chicken_cuts|bacon|cooked_bacon|ham|smoked_ham|mutton|cooked_mutton|raw_rabbit|cooked_rabbit|raw_meat|cooked_meat|fried_egg|egg|fish_slice|cooked_fish_slice|cooked_silverfin|cooked_rosefin|cheese)$/;
const BUNS = ['bun', 'bread'], PATTY = ['beef_patty', 'steak', 'cooked_chicken_cuts', 'cooked_meat'];
const SALAD = ['tomato', 'cabbage_leaf', 'cabbage', 'onion', 'carrot', 'beetroot'];
const SWEET = ['sugar', 'honey_bottle', 'honeycomb'];
const COMFORT = [{ key: 'comfort', ticks: 2400, base: 6 }], NOURISH = [{ key: 'nourishment', ticks: 3600, base: 8 }];
// Dynamic dishes (Leif 2026-11-28): `dry: true` assembles without water (served by hand, no bowl); the generic
// ones at the end take any ingredient of a kind (re), so unplanned combinations still make a named dish.
// need entries: [names] | { any: [names], n } | { re: RegExp, n }
const GOOD = [{ key: 'comfort', ticks: 2400, base: 6 }], HEARTY = [{ key: 'nourishment', ticks: 3600, base: 8 }];
const D = { dry: true, container: null };
const EXTRA_RECIPES = [
  { key: 'hamburger', needs: [['bun'], PATTY, SALAD], ...D, effects: HEARTY },
  { key: 'cheeseburger', needs: [['bun'], PATTY, ['cheese'], SALAD], ...D, effects: HEARTY },
  { key: 'chicken_sandwich', needs: [BUNS, ['cooked_chicken', 'cooked_chicken_cuts'], SALAD], ...D, effects: [] },
  { key: 'bacon_sandwich', needs: [BUNS, ['cooked_bacon', 'bacon'], ['tomato', 'cabbage_leaf', 'onion']], ...D, effects: [] },
  { key: 'ham_sandwich', needs: [BUNS, ['smoked_ham', 'ham'], ['cheese', 'tomato']], ...D, effects: [] },
  { key: 'egg_sandwich', needs: [BUNS, ['fried_egg', 'egg'], SALAD], ...D, effects: [] },
  { key: 'mutton_wrap', needs: [['bread', 'dough'], ['cooked_mutton', 'mutton'], ['onion', 'cabbage_leaf', 'cabbage']], ...D, effects: HEARTY },
  { key: 'fish_roll', needs: [['rice'], ['cooked_fish_slice', 'fish_slice', 'cooked_silverfin'], ['kelp', 'dried_kelp']], ...D, effects: HEARTY },
  { key: 'egg_roll', needs: [['dough'], ['egg', 'fried_egg'], ['cabbage_leaf', 'cabbage', 'carrot']], ...D, effects: [] },
  { key: 'meat_pie', needs: [['pie_crust'], MEAT_BEEF.concat(CHICKEN, ['mutton']), ['potato', 'baked_potato', 'onion']], ...D, effects: COMFORT },
  { key: 'fruit_salad', needs: [['apple'], ['melon_slice'], ['bramble_berries', 'glow_berries']], ...D, effects: [] },
  { key: 'garden_salad', needs: [{ re: VEG_RE, n: 3 }], ...D, effects: [] },
  { key: 'bacon_and_eggs', needs: [['cooked_bacon'], ['fried_egg']], ...D, effects: HEARTY },
  { key: 'steak_and_potatoes', needs: [['steak', 'beef_patty'], ['baked_potato']], ...D, effects: HEARTY },
  { key: 'stuffed_potato', needs: [['baked_potato'], ['cheese', 'minced_beef', 'cooked_bacon'], ['onion']], ...D, effects: COMFORT },
  { key: 'tomato_soup', needs: [{ any: ['tomato'], n: 2 }, ['onion'], ['milk_bucket']], effects: GOOD },
  { key: 'onion_soup', needs: [{ any: ['onion'], n: 2 }, ['bread', 'cheese']], effects: GOOD },
  { key: 'cabbage_soup', needs: [['cabbage', 'cabbage_leaf'], POTATO, ['carrot']], effects: GOOD },
  { key: 'mutton_stew', needs: [['mutton', 'cooked_mutton'], POTATO, ['onion']], effects: GOOD },
  { key: 'rabbit_hotpot', needs: [['raw_rabbit', 'cooked_rabbit'], ['carrot'], ['brown_mushroom', 'red_mushroom']], effects: GOOD },
  { key: 'bone_broth', needs: [['bone'], ['onion'], ['carrot']], effects: GOOD },
  { key: 'fish_chowder', needs: [FISH, POTATO, ['milk_bucket']], effects: GOOD },
  { key: 'spaghetti', needs: [['raw_pasta'], ['tomato', 'tomato_sauce']], effects: HEARTY },
  { key: 'carbonara', needs: [['raw_pasta'], ['bacon', 'cooked_bacon'], ['egg'], ['cheese']], effects: HEARTY },
  { key: 'veggie_pasta', needs: [['raw_pasta'], ['tomato'], ['onion', 'carrot', 'cabbage_leaf']], effects: HEARTY },
  { key: 'mac_and_cheese', needs: [['raw_pasta'], ['cheese'], ['milk_bucket']], effects: GOOD },
  { key: 'rice_pudding', needs: [['rice'], ['milk_bucket'], SWEET], effects: GOOD },
  { key: 'hot_cocoa', needs: [['cocoa_beans'], ['milk_bucket'], ['sugar']], effects: GOOD },
  { key: 'spiced_curry', needs: [['rice'], ['onion'], ['tomato'], { re: MEATY_RE, n: 1 }], effects: HEARTY },
  // generic invention: any bread with a filling, any three vegetables, any pasta with one thing
  { key: 'sandwich', needs: [BUNS, { re: MEATY_RE, n: 1 }], ...D, effects: [], generic: true },
  { key: 'pasta_dish', needs: [['raw_pasta'], { re: new RegExp(MEATY_RE.source.slice(0, -2) + '|' + VEG_RE.source.slice(2, -2) + ')$'), n: 1 }], effects: HEARTY, generic: true },
];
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
  ...EXTRA_RECIPES,
  ...MENU_RECIPES,   // the new menu (src/kitchen/menu.js): appended, so the older dishes keep their ids
].map(r => ({ mult: 1.2, ...r }));
export const RECIPE_BY_KEY = Object.fromEntries(POT_RECIPES.map(r => [r.key, r]));

// greedy match of one recipe against grouped pot contents; returns true when every need is met
// A need may name an old variant (blessed_bread, blessed_salt): it means the kind with that property (src/itemprops.js)
function meets(r, groups) {
  const left = groups.map(g => g.n);
  for (const need of r.needs) {
    const names = Array.isArray(need) ? need : need.any, n = Array.isArray(need) ? 1 : need.n;
    let got = 0;
    if (need.re) { for (let i = 0; i < groups.length; i++) { const g = groups[i], have = left[i]; if (!have || !need.re.test(ITEMS[g.id]?.name || '')) continue; const k = Math.min(have, n - got); left[i] = have - k; got += k; if (got >= n) break; } if (got < n) return false; continue; }
    for (const nm of names) {
      const q = needOf(nm); if (!q) continue;
      for (let i = 0; i < groups.length && got < n; i++) { const g = groups[i]; if (g.id !== q.id || !left[i] || !meetsProps(g.pr, q.pr)) continue; const k = Math.min(left[i], n - got); left[i] -= k; got += k; }
      if (got >= n) break;
    }
    if (got < n) return false;
  }
  return true;
}
// the most specific recipe the contents satisfy (extra ingredients never block a recipe); needs water
export function matchRecipe(groups, water = 1) {
  let best = null;
  for (const r of POT_RECIPES) {
    if (!r.dry && !(water > 0)) continue;
    if (r.dry && water > 0) continue;
    if (meets(r, groups) && (!best || (best.generic && !r.generic) || (!r.generic === !best.generic && r.needs.length > best.needs.length))) best = r;
  }
  return best;
}

// cutting board: input name -> outputs [[name, n], ...]. Matched by exact name, then by pattern.
export const CUTS = {
  cabbage: [['cabbage_leaf', 2]], raw_beef: [['minced_beef', 2]], raw_meat: [['ham', 1]], ham: [['bacon', 2], ['bone', 1]],
  raw_chicken: [['chicken_cuts', 2]], cooked_chicken: [['cooked_chicken_cuts', 2]],
  silverfin: [['fish_slice', 2]], rosefin: [['fish_slice', 2]], cooked_silverfin: [['cooked_fish_slice', 2]], cooked_rosefin: [['cooked_fish_slice', 2]],
  pumpkin: [['pumpkin_slice', 4]], melon: [['melon_slice', 9]], tall_grass: [['straw', 1]], wheat: [['straw', 1], ['wheat_seeds', 1]],
  rice_panicle: [['rice', 1], ['straw', 1]], mutton: [['minced_beef', 2]], cooked_mutton: [['cooked_chicken_cuts', 2]], bone: [['bone_meal', 2]], beetroot: [['sugar', 1]], dough: [['raw_pasta', 2]], cake_0: [['cookie', 3]], tomato: [['tomato_seeds', 2]],
};
for (const [k, v] of Object.entries(MENU_CUTS)) CUTS[k] ??= v;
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
export const SKILLET = { minced_beef: 'beef_patty', bacon: 'cooked_bacon', ham: 'smoked_ham', chicken_cuts: 'cooked_chicken_cuts', fish_slice: 'cooked_fish_slice', egg: 'fried_egg', ...MENU_SKILLET };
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
  { name: 'shepherds_pie', portion: 'shepherds_pie_portion', servings: 4, container: 'bowl', ingredients: ['mutton', 'potato', 'carrot', 'onion', 'milk_bucket', 'cheese'], effects: COMFORT, col: ['#d8b070', '#7a4a28'] },
  { name: 'honey_ham', portion: 'honey_ham_slice', servings: 4, container: null, ingredients: ['smoked_ham', 'honey_bottle', 'honey_bottle', 'baked_potato', 'carrot'], effects: NOURISH, col: ['#c0683a', '#f0b040'] },
  { name: 'rice_roll_medley', portion: 'rice_roll_piece', servings: 4, container: null, ingredients: ['rice', 'rice', 'cooked_fish_slice', 'cooked_fish_slice', 'kelp', 'kelp', 'carrot'], effects: NOURISH, col: ['#f0ecdc', '#2a4a2a'] },
  { name: 'burger_platter', portion: 'burger_platter_burger', servings: 4, container: null, ingredients: ['bun', 'bun', 'bun', 'bun', 'beef_patty', 'beef_patty', 'cheese', 'tomato', 'cabbage_leaf'], effects: NOURISH, col: ['#d8963a', '#e8c040'] },
  { name: 'pumpkin_pie_feast', portion: 'pumpkin_pie_wedge', servings: 4, container: null, ingredients: ['pie_crust', 'pumpkin_slice', 'pumpkin_slice', 'pumpkin_slice', 'milk_bucket', 'sugar', 'egg'], effects: COMFORT, col: ['#e0a050', '#f0c070'] },
  ...MENU_FEASTS,   // the new feasts (src/kitchen/menu.js), blocks 36120+
  ...ORCHARD_FEASTS,   // the orchard table (src/kitchen/orchard.js), blocks 37100+
];
// feast blocks: the first four in 281-296, later ones in 30200+ (kitchen's second range; 4 stages each)
export const OLD_FEASTS = 9;
export const feastBase = fi => fi < 4 ? 281 + fi * 4 : fi < OLD_FEASTS ? 30200 + (fi - 4) * 4 : fi < OLD_FEASTS + MENU_FEASTS.length ? 36120 + (fi - OLD_FEASTS) * 4 : 37100 + (fi - OLD_FEASTS - MENU_FEASTS.length) * 4;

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
    ['shapeless', [B.dough, B.dough], null, 'bun', 2],
    ['shapeless', [B.milk_bucket, B.salt], null, 'cheese', 2],
    ['shaped', ['W', 'W'], { W: B.wheat }, 'wheat_flour', 1],
    ['shapeless', [B.rice_panicle], null, 'rice', 2],
  ];
  for (const [nm, mat] of KNIVES.map(k => [k[0], k[1]])) L.push(['shaped', [' M', 'S '], { M: B[mat], S: B.stick }, nm, 1]);
  // a feast that names an old variant (blessed_salt) takes the kind with that property (src/itemprops.js)
  for (const f of FEASTS) { const want = {}; const ids = f.ingredients.map(n => { const q = needOf(n); if (q?.pr) want[ITEMS[q.id].name] = q.pr; return q?.id; }); L.push(['shapeless', ids, null, f.name, 1, Object.keys(want).length ? { want } : undefined]); }
  return L.filter(([, p, k]) => (Array.isArray(p) ? p : []).every(x => typeof x === 'string' || x !== undefined) && (!k || Object.values(k).every(v => v !== undefined && (!Array.isArray(v) || v.length))));
}
