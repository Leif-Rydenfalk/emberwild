// Kitchen ingredient model. Anything can go into a pot; every item or block gets a property vector:
//   nut   hunger points it brings (before cooking)      sat   saturation modifier (the genre's food.sat)
//   cook  nutrition multiplier gained by cooking         raw   poison that cooking mostly removes
//   sweet + sweet / - bitter                              vol   how much it bulks a pot (portions)
//   cat   category (meat, fish, veg, grain, fruit, mushroom, flower, herb, mineral, bone, spore, sweet,
//         dairy, egg, misc)                               col   [r, g, b] colour it gives the slush
//   asp   aspect strengths (src/magic/aspects.js): warmth, poison, binding, mend, light, dark ...
// Vectors come from rules by name/category, then a seeded per-species wobble (each flower species differs a
// little and carries its own tiny aspect), then the item's hidden magic (magicOf) and the stack's own `.m`.
// Node-safe and deterministic: the same item gives the same vector on every machine.
import { ITEMS, BLOCKS } from '../blocks.js';
import { magicOf } from '../magic.js';
import { seedFromString, mulberry } from '../noise.js';
import { FLOWERS } from '../flora/plants.js';
import { magicToAspects } from '../magic/aspects.js';
import { PANTRY_RULES } from './pantry.js';

const hex = h => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
export function hslToRgb(h, s, l) {
  h = ((h % 360) + 360) % 360 / 360;
  const f = n => { const k = (n + h * 12) % 12, a = s * Math.min(l, 1 - l); return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)))); };
  return [f(0), f(8), f(4)];
}

// [test, category, vector]. First match wins. Names are the registry names (ITEMS[id].name).
const V = (cat, o) => ({ cat, nut: 0, sat: 0.3, cook: 1, raw: 0, sweet: 0, vol: 1, asp: {}, ...o, col: o.col ? hex(o.col) : [120, 110, 90] });
export const RULES = [
  ...PANTRY_RULES.map(([re, cat, o]) => [re, cat, V(cat, o)]),   // the new pantry first (src/kitchen/pantry.js)
  [/poisonous_potato|spinepuff|rotten|spoiled/, 'veg', V('veg', { nut: 1, sat: 0.2, asp: { poison: 0.55 }, col: '#a8b060', sweet: -0.4 })],
  [/^(raw_)?(beef|minced_beef)$/, 'meat', V('meat', { nut: 3, sat: 0.4, cook: 2.2, raw: 0.12, asp: { might: 0.05, warmth: 0.04, binding: 0.1 }, col: '#b04030' })],
  [/^raw_chicken$|chicken_cuts$/, 'meat', V('meat', { nut: 2, sat: 0.35, cook: 2.6, raw: 0.3, asp: { mend: 0.03, binding: 0.08 }, col: '#e8b0a0' })],
  [/^raw_(meat|rabbit|mutton|pork)$|^bacon$|^ham$/, 'meat', V('meat', { nut: 2.5, sat: 0.35, cook: 2.4, raw: 0.12, asp: { might: 0.03, warmth: 0.04, binding: 0.08 }, col: '#c06050' })],
  [/steak|cooked_(meat|chicken|rabbit|mutton|pork)|beef_patty|cooked_bacon|smoked_ham|cooked_chicken_cuts/, 'meat', V('meat', { nut: 6.5, sat: 0.75, asp: { might: 0.05, warmth: 0.06, binding: 0.1 }, col: '#7a4020' })],
  [/^cooked_.*(fin|fish)|cooked_fish_slice/, 'fish', V('fish', { nut: 5, sat: 0.6, asp: { breath: 0.06 }, col: '#c8a080' })],
  [/fin$|fish|fish_slice|glassfish/, 'fish', V('fish', { nut: 2, sat: 0.2, cook: 2.3, raw: 0.06, asp: { breath: 0.08 }, col: '#a8b8c8' })],
  [/^carrot$|golden_carrot/, 'veg', V('veg', { nut: 3, sat: 0.6, cook: 1.1, asp: { sight: 0.05, nourish: 0.04 }, col: '#f08a20', sweet: 0.2 })],
  [/^(baked_)?potato$/, 'veg', V('veg', { nut: 2.5, sat: 0.5, cook: 1.8, asp: { binding: 0.25, nourish: 0.03 }, col: '#d8c080', vol: 1.2 })],
  [/^beetroot$/, 'veg', V('veg', { nut: 1.5, sat: 0.6, cook: 1.3, asp: { mend: 0.03 }, col: '#a02040', sweet: 0.15 })],
  [/cabbage/, 'veg', V('veg', { nut: 2, sat: 0.5, cook: 1.2, asp: { ward: 0.03, nourish: 0.03 }, col: '#7ac050' })],
  [/onion/, 'veg', V('veg', { nut: 1.5, sat: 0.4, cook: 1.3, asp: { warmth: 0.05, ward: 0.02 }, col: '#e8d8b0', sweet: -0.1 })],
  [/tomato/, 'veg', V('veg', { nut: 1.5, sat: 0.4, cook: 1.2, asp: { mend: 0.02, warmth: 0.02 }, col: '#e03a28', sweet: 0.1 })],
  [/pumpkin/, 'veg', V('veg', { nut: 2, sat: 0.4, cook: 1.4, asp: { warmth: 0.05, nourish: 0.03 }, col: '#e08a20', sweet: 0.2, vol: 1.3 })],
  [/kelp/, 'veg', V('veg', { nut: 1, sat: 0.3, asp: { breath: 0.06 }, col: '#3a6a2a', sweet: -0.2 })],
  [/cinder_bulb/, 'veg', V('veg', { nut: 1.5, sat: 0.4, cook: 1.2, asp: { warmth: 0.18, might: 0.02 }, col: '#e05020' })],
  [/^(wheat|rice|rice_panicle|raw_pasta|dough)$/, 'grain', V('grain', { nut: 1.5, sat: 0.4, cook: 1.8, asp: { binding: 0.3, nourish: 0.05 }, col: '#e0d0a0', vol: 1.2 })],
  [/bread|pie_crust|cookie/, 'grain', V('grain', { nut: 3.5, sat: 0.5, asp: { binding: 0.2, nourish: 0.04 }, col: '#c89a50', sweet: 0.1 })],
  [/seeds/, 'grain', V('grain', { nut: 0.4, sat: 0.2, asp: { binding: 0.05, nourish: 0.02 }, col: '#b09060', vol: 0.3 })],
  [/^apple$|golden_apple|gilded_slice/, 'fruit', V('fruit', { nut: 3, sat: 0.3, asp: { mend: 0.03 }, col: '#d83a30', sweet: 0.5 })],
  [/melon|berr/, 'fruit', V('fruit', { nut: 1.5, sat: 0.2, asp: { swift: 0.02 }, col: '#d03050', sweet: 0.5 })],
  [/cocoa/, 'fruit', V('fruit', { nut: 0.8, sat: 0.2, asp: { haste: 0.05, warmth: 0.02 }, col: '#6a3a1a', sweet: -0.3 })],
  [/^red_mushroom$|soured_cap/, 'mushroom', V('mushroom', { nut: 1, sat: 0.3, asp: { poison: 0.3, dark: 0.03 }, col: '#c03030', sweet: -0.3 })],
  [/mushroom|_cap$|fungus|glowcap/, 'mushroom', V('mushroom', { nut: 2, sat: 0.5, cook: 1.3, asp: { nourish: 0.04, dark: 0.02 }, col: '#a08060' })],
  [/sugar|honey/, 'sweet', V('sweet', { nut: 0.6, sat: 0.1, asp: { haste: 0.03, binding: 0.05 }, col: '#f0e8d0', sweet: 1, vol: 0.3 })],
  [/milk/, 'dairy', V('dairy', { nut: 1.5, sat: 0.4, asp: { cleanse: 0.35, binding: 0.1 }, col: '#f0f0ec', vol: 2 })],
  [/egg/, 'egg', V('egg', { nut: 2, sat: 0.5, cook: 1.3, raw: 0.02, asp: { binding: 0.4, nourish: 0.03 }, col: '#f0d890' })],
  [/bone_meal|^bone$|ancient_bone/, 'bone', V('bone', { nut: 0.8, sat: 0.6, cook: 1.5, asp: { binding: 0.15, ward: 0.03, decay: 0.02 }, col: '#e8e0cc', vol: 0.6 })],
  [/spore|ash|soul|silt|hush|withered|blight/, 'spore', V('spore', { nut: 0.2, sat: 0.1, asp: { dark: 0.12, decay: 0.08, poison: 0.08 }, col: '#4a4048', sweet: -0.5, vol: 0.5 })],
  [/ember|magma|cinder|lava|blaze/, 'mineral', V('mineral', { nut: 0, sat: 0, asp: { warmth: 0.25, might: 0.03 }, col: '#ff7a20', vol: 0.4 })],
  [/sunshard|glow|lumen|dawn|skycrystal|crystal|quartz/, 'mineral', V('mineral', { nut: 0, sat: 0, asp: { light: 0.15, sight: 0.03 }, col: '#f0e8a0', vol: 0.3 })],
  [/azurite|tide|shell|scale/, 'mineral', V('mineral', { nut: 0, sat: 0, asp: { breath: 0.06, luck: 0.04 }, col: '#3a6ad0', vol: 0.3 })],
  [/void|rift|obsidian|gloom|umbral|abyss/, 'mineral', V('mineral', { nut: 0, sat: 0, asp: { dark: 0.2, levity: 0.03 }, col: '#2a1a3a', vol: 0.4 })],
  [/ingot|nugget|ore|coal|iron|gold|stone|cobble|gravel|sand|clay|brick|dirt|mud|_dust$/, 'mineral', V('mineral', { nut: 0, sat: 0, asp: { poison: 0.06, binding: 0.03 }, col: '#7a7470', sweet: -0.2, vol: 0.5 })],
  [/feather|string|wool|leather|hide|paper|book/, 'misc', V('misc', { nut: 0, sat: 0, asp: { levity: 0.03, binding: 0.05 }, col: '#d0c8b8', vol: 0.4 })],
  [/leaves|grass|tuft|fern|vine|moss|reed|straw|bamboo|sapling|shrub|litter|lily|plant/, 'herb', V('herb', { nut: 0.3, sat: 0.2, asp: { mend: 0.015 }, col: '#5a8a3a', sweet: -0.3, vol: 0.6 })],
  [/log|planks|wood|stick|bowl/, 'misc', V('misc', { nut: 0, sat: 0, asp: { binding: 0.04 }, col: '#8a6a40', sweet: -0.1, vol: 0.5 })],
];
// colour hue -> the flower's main aspect (each species also gets its own seeded side aspect)
const HUE_ASPECTS = [[15, { might: 0.05, warmth: 0.03 }], [45, { warmth: 0.07 }], [70, { light: 0.04, haste: 0.04 }], [160, { mend: 0.05 }], [200, { breath: 0.06 }],
  [250, { swift: 0.05, sight: 0.03 }], [290, { luck: 0.05, dark: 0.02 }], [345, { mend: 0.05, levity: 0.03 }], [361, { might: 0.05, warmth: 0.03 }]];
const SIDE = ['mend', 'swift', 'haste', 'sight', 'luck', 'levity', 'warmth', 'chill', 'ward', 'breath', 'light', 'dark', 'might', 'frailty'];

let flowerById = null;
function flowerOf(id) {
  if (!flowerById || flowerById.size < FLOWERS.length) { flowerById = new Map(); for (const f of FLOWERS) { flowerById.set(f.id, f); if (f.top) flowerById.set(f.top, f); } }
  return flowerById.get(id) || null;
}
function flowerVector(d) {
  const f = flowerOf(d.id), r = mulberry(seedFromString('kitchen:' + d.name));
  const hsl = f?.dna?.petal || (d.name === 'red_flower' ? [355, 0.8, 0.5] : d.name === 'yellow_flower' ? [52, 0.9, 0.55] : d.name === 'bluebell' ? [225, 0.6, 0.6] : d.name === 'meadow_daisy' ? [50, 0.15, 0.92] : [r() * 360, 0.6, 0.55]);
  const v = V('flower', { nut: 0.3, sat: 0.15, sweet: 0.1 - r() * 0.4, vol: 0.4 });
  v.col = hslToRgb(hsl[0], hsl[1], hsl[2]);
  const main = hsl[1] < 0.25 && hsl[2] > 0.8 ? { cleanse: 0.04, light: 0.03 } : HUE_ASPECTS.find(([h]) => hsl[0] < h)[1];
  v.asp = { ...main };
  const side = SIDE[(r() * SIDE.length) | 0];
  v.asp[side] = (v.asp[side] || 0) + 0.015 + r() * 0.03;
  if (r() < 0.22) v.asp.poison = 0.04 + r() * 0.16;      // some species are mildly poisonous
  if (f?.dna?.glow || f?.magic) v.asp.light = (v.asp.light || 0) + 0.08;
  return v;
}

// Precious ingredients amplify a dish (Leif: "adding gold to a hamburger gives greater effects, in a balanced way").
// [test, amp (adds to the dish's strength; summed with diminishing returns and capped in profile.js), side aspects]
export const PRECIOUS = [
  [/^gold_ingot$/, 0.5, { luck: 0.05, ward: 0.03 }], [/^gold_nugget$/, 0.18, { luck: 0.02 }], [/^golden_(apple|carrot)$|gilded_slice/, 0.4, { mend: 0.06, luck: 0.02 }],
  [/skycrystal|sunshard/, 0.35, { light: 0.06 }], [/azurite|emerald|diamond|lumen_gem/, 0.3, { luck: 0.04, sight: 0.03 }], [/honey_bottle|honeycomb/, 0.08, { mend: 0.02 }],
  [/ancient_|warlord|demon|riftbloom/, 0.25, { might: 0.03, dark: 0.02 }],
];
export const ampOf = name => { for (const [re, a, asp] of PRECIOUS) if (re.test(name || '')) return { amp: a, asp }; return null; };

const cache = new Map();
// the item's own vector (no stack deviation); cached per id
export function baseVector(id) {
  if (cache.has(id)) return cache.get(id);
  const d = ITEMS[id];
  let v;
  if (!d) v = V('misc', { vol: 0.5 });
  else if (d.flower || /_flower$|bluebell|meadow_daisy|^flower_|^tall_/.test(d.name) && d.isBlock && d.shape === 'cross' && !/grass|fern/.test(d.name)) v = flowerVector(d);
  else {
    const rule = RULES.find(([re]) => re.test(d.name));
    if (rule) v = { ...rule[2], col: [...rule[2].col], asp: { ...rule[2].asp } };
    else if (d.food) v = V('misc', { nut: d.food * 0.8, sat: d.sat ?? 0.4, col: '#a08060' });
    else v = V('misc', { nut: 0, sat: 0, vol: 0.5, asp: { binding: 0.02 } });   // neutral-ish: it still goes in
    // a non-food solid block is a lump of something hard: slightly bad for you
    if (!rule && d.isBlock && d.solid && !d.food) { v.asp.poison = (v.asp.poison || 0) + 0.03; v.cat = 'mineral'; }
    if (rule && d.food && v.nut < d.food * 0.6 && v.cat !== 'meat' && v.cat !== 'fish') v.nut = d.food * 0.8;
    for (const [eff, , , ch] of d.poison || []) v.asp.poison = (v.asp.poison || 0) + 0.15 * (ch ?? 1) * (eff === 'poison' ? 1.5 : 0.6);
  }
  // seeded per-species wobble: +-8% on the body, +-15% on each aspect, and a tiny own aspect
  const r = mulberry(seedFromString('kv:' + (d?.name || id)));
  v.nut = +(v.nut * (0.92 + r() * 0.16)).toFixed(4);
  v.sat = +(v.sat * (0.92 + r() * 0.16)).toFixed(4);
  for (const k in v.asp) v.asp[k] = +(v.asp[k] * (0.85 + r() * 0.3)).toFixed(4);
  const own = SIDE[(r() * SIDE.length) | 0];
  v.asp[own] = +((v.asp[own] || 0) + 0.004 + r() * 0.01).toFixed(4);
  const pr = ampOf(d?.name);
  if (pr) { v.amp = pr.amp; for (const k in pr.asp) v.asp[k] = (v.asp[k] || 0) + pr.asp[k]; if (v.cat === 'mineral') { delete v.asp.poison; v.sweet = 0; } }
  // hidden magic of the item itself, as aspects
  const m = magicOf(id);
  v.power = m.power; v.polarity = m.polarity;
  const ma = magicToAspects(m.power * 0.1, m.polarity);
  for (const k in ma) v.asp[k] = +((v.asp[k] || 0) + ma[k]).toFixed(4);
  cache.set(id, v);
  return v;
}
// vector for one stack: base + the stack's own magic deviation (.m, -0.1..0.1)
export function ingredientOf(stack) {
  const v = baseVector(stack.id), pr = stack.pr;
  if (!stack.m && !(pr?.blessed || pr?.cursed)) return v;
  const m = stack.m || 0;
  const o = { ...v, asp: { ...v.asp }, power: v.power + Math.abs(m), polarity: Math.max(-1, Math.min(1, v.polarity + m)) };
  if (m) { const k = m > 0 ? 'light' : 'dark'; o.asp[k] = (o.asp[k] || 0) + Math.abs(m) * 0.1; }
  // a blessed or cursed ingredient (src/itemprops.js) brings the light or the dark the old blessed / grave variants had
  if (pr?.blessed) { o.asp.light = (o.asp.light || 0) + 0.13 * pr.blessed; o.asp.cleanse = (o.asp.cleanse || 0) + 0.06 * pr.blessed; o.polarity = Math.min(1, o.polarity + 0.3); }
  if (pr?.cursed) { o.asp.dark = (o.asp.dark || 0) + 0.16 * pr.cursed; o.asp.decay = (o.asp.decay || 0) + 0.03 * pr.cursed; o.polarity = Math.max(-1, o.polarity - 0.3); }
  return o;
}
export const clearIngredientCache = () => cache.clear();
export const CATEGORIES = ['meat', 'fish', 'veg', 'grain', 'fruit', 'mushroom', 'flower', 'herb', 'mineral', 'bone', 'spore', 'sweet', 'dairy', 'egg', 'misc'];
export const FOODLIKE = new Set(['meat', 'fish', 'veg', 'grain', 'fruit', 'mushroom', 'egg', 'dairy', 'bone']);
