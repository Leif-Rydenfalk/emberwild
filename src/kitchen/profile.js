// Pot math: a list of ingredient stacks + water + heat history -> one portion's food profile and how many
// portions the pot holds. Deterministic (no Math.random): the same pot always gives the same food.
// Everything effect-like is an aspect (src/magic/aspects.js); eating turns aspects into tiny, chance-based
// status effects. The profile is stored on the stack as `stack.food` and read through profileOf().
import { aliasOf } from '../itemprops.js';
import { ingredientOf, FOODLIKE } from './ingredients.js';
import { ASPECTS, cancelOpposed, aspectsToEffects, roundAspects, magicOfAspects } from '../magic/aspects.js';
import { seedFromString } from '../noise.js';
import { KITCHEN } from '../balance.js';
import { reconcileDish } from '../stacking.js';
import { soulOfItems, scaledEffects, applySoul } from './powers.js';   // good and evil food (src/kitchen/powers.js)
import { shadowOf } from '../magic/dread.js';

export const DIM = 0.75;                                   // each extra unit of the same thing counts 75% of the one before
export const effN = n => (1 - DIM ** n) / (1 - DIM);      // 1, 1.75, 2.31, 2.73 ... never above 4
export const MAX_PORTIONS = 12;
// precious ingredients and a powerful home amplify a dish, within caps so no meal beats a flask-sized dose
export const AMP = { dur: 5, cap: 0.9, home: 0.45, homeMin: 0.15, maxLevel: 2, maxTicks: 6000 };
const WATER_COL = [96, 120, 140];
const CHAR_COL = [34, 26, 20];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const toHex = c => '#' + c.map(v => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0')).join('');

// merge stacks of the same id and properties (counts add, the magic deviation averages); blessed bread and bread
// are two groups (src/itemprops.js: the property carries its soul into the pot)
export function groupInputs(stacks) {
  const by = new Map();
  for (let s of stacks) {
    if (!s || !(s.n > 0)) continue;
    { const a = aliasOf(s.id); if (a) s = { ...s, id: a.id, pr: { ...a.pr, ...(s.pr || {}) } }; }   // an old variant id (blessed_salt) is the kind with its property
    const key = s.pr ? s.id + JSON.stringify(s.pr) : s.id;
    const g = by.get(key) || (s.pr ? { id: s.id, n: 0, m: 0, pr: s.pr } : { id: s.id, n: 0, m: 0 });
    g.m = (g.m * g.n + (s.m || 0) * s.n) / (g.n + s.n);
    if (s.fz !== undefined || g.fz !== undefined) g.fz = ((g.fz ?? 1) * g.n + (s.fz ?? 1) * s.n) / (g.n + s.n);   // freshness of what went in
    g.n += s.n;
    by.set(key, g);
  }
  return [...by.values()].sort((a, b) => a.id - b.id || (a.pr ? 1 : 0) - (b.pr ? 1 : 0));
}

// portions are set by the water and by how much real food went in (not by garnish), so a pinch of anything
// never changes the serving count
export function portionsFor(groups, water) {
  let food = 0;
  for (const g of groups) { const v = ingredientOf(g); if (v.nut >= 1) food += g.n * v.vol; }
  if (water > 0) return clamp(Math.round(water * 2 + Math.floor(food / 3)), 1, MAX_PORTIONS);
  return clamp(Math.floor(food / 2), 1, 4);
}

// opts: { water (buckets), stirs, kind ('wood' | 'metal'), burn 0..1, recipe ({ key, mult, effects }), portions (override) }
export function computeProfile(stacks, opts = {}) {
  const water = opts.water || 0, stirs = opts.stirs || 0, burn = clamp(opts.burn || 0, 0, 1), kind = opts.kind || 'wood';
  const groups = groupInputs(stacks);
  let budget = 0;   // hunger the ingredients would give cooked one by one (the pot never beats that by much)
  let amp = 0, nut = 0, satPts = 0, sweet = 0, mass = 0, foodMass = 0, junkMass = 0, power = 0, polW = 0, bulk = 0;
  const asp = {}, cat = {}, col = [0, 0, 0];
  let colW = 0, foodKinds = 0;
  for (const g of groups) {
    const v = ingredientOf(g), w = effN(g.n);
    if (v.amp) amp += v.amp * effN(g.n);
    const cooked = v.nut * v.cook;
    budget += cooked * g.n;
    nut += cooked * w; satPts += cooked * v.sat * w; sweet += v.sweet * w; mass += w; bulk += g.n * v.vol;
    for (const k in v.asp) asp[k] = (asp[k] || 0) + v.asp[k] * w;
    if (v.raw) asp.poison = (asp.poison || 0) + v.raw * w * 0.1;        // heat kills most of what raw food carries
    cat[v.cat] = (cat[v.cat] || 0) + w * Math.max(0.2, cooked);
    if (FOODLIKE.has(v.cat) && v.nut >= 0.8) { foodMass += w; foodKinds++; } else junkMass += w;
    const cw = w * v.vol; for (let i = 0; i < 3; i++) col[i] += v.col[i] * cw; colW += cw;
    power += (v.power + Math.abs(g.m || 0)) * g.n; polW += (v.power * v.polarity + (g.m || 0)) * g.n;
  }
  // freshness: stale and spoiled ingredients feed less and taste of it (src/magic/freshness.js)
  let fzW = 0, fzN = 0; for (const g of groups) if (g.fz !== undefined) { fzW += g.fz * g.n; fzN += g.n; }
  const fresh = fzN ? fzW / fzN : 1;
  const has = c => (cat[c] || 0) > 0.5;
  const meat = has('meat') || has('fish'), veg = has('veg') || has('mushroom'), grain = has('grain');
  // balance: real meals work together, garnish dilutes, a pot of weeds stays weeds
  let mult = 1;
  if (meat && veg) mult *= has('fish') && !has('meat') ? 1.25 : 1.3;
  if (meat && veg && grain) mult *= 1.1;
  if (grain && water > 0 && !meat) mult *= 1.15;
  if (has('mushroom') && (has('meat') || grain)) mult *= 1.05;
  if (has('egg') && grain) mult *= 1.05;
  const purity = mass ? foodMass / mass : 0;
  if (!foodMass) mult *= 0.6;
  mult *= 0.85 + 0.15 * purity;
  mult *= 1 + 0.03 * Math.min(4, Math.max(0, foodKinds - 2));
  if (!water && !opts.recipe?.dry) mult *= 0.8;
  if (kind === 'metal') mult *= 1.1;
  mult *= 1 + 0.015 * Math.min(6, stirs) - 0.02 * Math.max(0, stirs - 12);
  const balanced = meat && veg || grain && water > 0 && foodMass >= 1.5;
  if (balanced) { asp.warmth = (asp.warmth || 0) + 0.04 * foodMass; asp.nourish = (asp.nourish || 0) + 0.03 * foodMass; }
  // interactions: opposites cancel, cleansing and binding calm poison, light helps mending
  cancelOpposed(asp);
  if (asp.poison) asp.poison /= 1 + 2 * (asp.cleanse || 0) + 0.15 * (asp.binding || 0);
  if (asp.mend && asp.light) asp.mend *= 1.2;
  const bitter = Math.max(0, -sweet);
  satPts /= 1 + 0.1 * bitter;
  // burning: food turns to ash and a little worse than nothing
  if (burn > 0) {
    mult *= 1 - 0.85 * burn;
    asp.poison = (asp.poison || 0) + 0.45 * burn; asp.dark = (asp.dark || 0) + 0.12 * burn; asp.decay = (asp.decay || 0) + 0.08 * burn;
  }
  if (opts.recipe) mult *= opts.recipe.mult || 1.15;
  if (fresh < 1) { mult *= 0.4 + 0.6 * fresh; asp.poison = (asp.poison || 0) + 0.15 * (1 - fresh); }
  const portions = opts.portions || portionsFor(groups, water);
  const conc = water || opts.recipe?.dry ? 1 : 1.3;
  const boost = 1 + Math.min(AMP.cap, amp * (foodMass ? 1 : 0.4));      // gold in a burger: up to +90%, diminishing per unit
  if (boost > 1) for (const k in asp) if (k !== 'poison' && k !== 'decay' && k !== 'dark' && k !== 'frailty' && asp[k] > 0) asp[k] *= boost;
  const aspPer = {}; for (const k in asp) if (asp[k] > 0) aspPer[k] = asp[k] / portions * conc;
  // classic scale (src/balance.js KITCHEN): a bowl tops at a rabbit stew, the pot as a whole yields at most
  // potYield of what its ingredients give cooked one by one, saturation at the classic stews' modifier
  const nutF = Math.min(nut * mult / portions, budget * KITCHEN.potYield / portions, KITCHEN.maxNutrition);
  const nutrition = clamp(Math.round(nutF), 0, KITCHEN.maxNutrition);
  const satMod = nut ? satPts / nut : 0;
  const saturation = +clamp(nutF * satMod * 2 * (balanced ? KITCHEN.balancedSat : 1), 0, nutF * 2 * KITCHEN.satMod * (balanced ? KITCHEN.balancedSat : 1)).toFixed(2);
  // the powerful home lends the meal its own strongest aspects (src/magic/aura.js field: { mag, asp })
  let homeKinds = [];
  if (opts.home?.asp && (opts.home.mag || 0) >= AMP.homeMin) {
    const top = Object.entries(opts.home.asp).filter(([k, v]) => v >= AMP.homeMin && k !== 'poison').sort((a, b) => b[1] - a[1]).slice(0, 2);
    for (const [k, v] of top) { aspPer[k] = (aspPer[k] || 0) + Math.min(0.6, v * AMP.home); homeKinds.push(k); }
  }
  // colour: what went in, the water, and soot when burnt
  let c = colW ? col.map(v => v / colW) : [...WATER_COL];
  if (water) { const ww = water * 0.5 / (water * 0.5 + colW * 0.6 + 0.001); c = c.map((v, i) => v * (1 - ww) + WATER_COL[i] * ww); }
  c = c.map((v, i) => v * (1 - burn) + CHAR_COL[i] * burn);
  const thick = bulk / (water * 4 + bulk || 1);
  const consistency = burn >= 0.999 ? 'char' : !water ? 'mash' : thick < 0.3 ? 'thin' : thick < 0.6 ? 'soupy' : 'thick';
  // name by what dominates (real words, never a polished dish)
  const top = Object.entries(cat).sort((a, b) => b[1] - a[1])[0]?.[0];
  const total = Object.values(cat).reduce((a, b) => a + b, 0) || 1;
  let name;
  if (burn >= 0.999) name = 'char';
  else if (opts.recipe) name = opts.recipe.key;
  else if (!water) name = 'mash';
  else if (top === 'grain' && cat.grain / total >= 0.4) name = 'porridge';
  else if (meat && veg) name = thick < 0.3 ? 'soup' : 'stew';
  else if ((top === 'meat' || top === 'fish') && foodMass) name = thick < 0.45 ? 'broth' : 'stew';
  else if (top === 'bone') name = 'broth';
  else if ((top === 'veg' || top === 'mushroom') && foodMass) name = 'soup';
  else name = 'slush';
  // eating: aspects -> tiny effects; poison -> mild poisoning and hunger
  const effects = aspectsToEffects(aspPer, { skip: ['binding', 'cleanse'] });
  for (const e of effects) { e.level = Math.min(e.level, AMP.maxLevel); e.ticks = Math.min(Math.round(e.ticks * AMP.dur), AMP.maxTicks); if (homeKinds.length && homeKinds.some(k => ASPECTS[k]?.fx?.[0] === e.key)) e.chance = Math.max(e.chance, 0.7); }
  const toxicity = +(aspPer.poison || 0).toFixed(3);
  if (toxicity > 0.08) effects.push({ key: 'hunger', level: 1, ticks: Math.round(200 + toxicity * 600), chance: +Math.min(0.9, toxicity * 1.2).toFixed(3) });
  if (opts.recipe?.effects) for (const e of opts.recipe.effects) effects.push({ key: e.key, level: e.level || 1, ticks: Math.round(e.ticks * clamp(nutF / (e.base || 6), 0.6, 1.3)), chance: 1 });
  const cures = Math.max(opts.recipe?.cures || 0, (aspPer.cleanse || 0) > 0.08 ? +Math.min(0.9, aspPer.cleanse * 2).toFixed(3) : 0);
  const soul = burn >= 0.999 ? null : soulOfItems(groups, opts.recipe?.soul || null);   // holy or cursed: what it does to the eater's soul
  const am = magicOfAspects(aspPer);
  const key = groups.map(g => g.id + 'x' + g.n).join('.') + `|w${water}|s${Math.min(stirs, 30)}|${kind}|b${burn.toFixed(2)}|${opts.recipe?.key || ''}`;
  const profile = {
    v: 1, name, nutrition, saturation, effects, toxicity, cures,
    power: +(power / portions + am.power * 0.1).toFixed(4),
    polarity: +(power ? clamp(polW / power * 0.8 + am.polarity * 0.2, -1, 1) : am.polarity).toFixed(4),
    aspects: roundAspects(aspPer), ...(amp >= 0.15 ? { gilded: +Math.min(1, amp).toFixed(2) } : {}), ...(homeKinds.length ? { home: homeKinds } : {}), color: toHex(c), consistency, burn: +burn.toFixed(3), seed: seedFromString(key) >>> 0, ...(soul ? { soul } : {}),
  };
  return { profile, portions };
}

// the profile carried by a stack (pot food), or null for ordinary items
export function profileOf(stack) { if (stack?.dishes) reconcileDish(stack); return stack && stack.food && typeof stack.food === 'object' ? stack.food : null; }

// eat one portion: nutrition, saturation, effect rolls, poison. `p` is the player (food, saturation, fx).
export function applyProfile(p, prof, rng = Math.random) {
  if (!p || !prof) return [];
  p.food = Math.min(20, (p.food || 0) + prof.nutrition);
  p.saturation = Math.min(p.food, (p.saturation || 0) + prof.saturation);
  const got = [];
  for (const e of scaledEffects(prof.effects, prof.soul, shadowOf(p))) if (rng() < e.chance && p.fx?.add) { p.fx.add(e.key, e.level, e.ticks); got.push(e.key); }
  if (prof.cures && rng() < prof.cures && p.fx?.on) { delete p.fx.on.poison; delete p.fx.on.hunger; }
  if (prof.soul) applySoul(p, prof.soul, p.game || null);   // the dark asks its price, the light lifts it
  return got;
}
