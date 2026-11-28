// Cooking stations: fast ore kiln (blast furnace analog), food oven (smoker analog), campfire, stored kiln XP.
// Pure (node-safe). Recipes come from the shared SMELT table, split by what goes in and comes out, so a mod
// or package that adds a smelt recipe gets the fast stations for free. recipes.js is not imported here (it sits
// in an import cycle with content/); the alchemy content hands its SMELT / FUEL over through useTables().
import { ITEMS } from './blocks.js';
import { addSmelted, joinsOutput, fuelBonus } from './magic/essence.js';   // essence and the station's power travel through it

// info: input id -> { xp, s } from the classic list (s: f furnace, b blast furnace, k smoker, c campfire; src/classic)
// xp: output name -> classic experience (the furnace's table in src/enchant.js)
export const TABLES = { smelt: {}, fuel: {}, info: null, xp: null };
export function useTables(smelt, fuel) { TABLES.smelt = smelt; TABLES.fuel = fuel; }

export const KILN_TICKS = 200, FAST_TICKS = 100, CAMPFIRE_TICKS = 600;
const name = id => ITEMS[id]?.name || '';
const isFood = id => !!ITEMS[id]?.food;
// ore-like: ores, raw metal, scrap and the hot-realm slag; output an ingot, gem or scrap
export const isOreRecipe = (inp, out) => /(_ore|slag|scrap)$|^raw_(iron|gold|copper|tin)/.test(name(inp)) || /_ingot$|_scrap$/.test(name(out));
export const isFoodRecipe = (inp, out) => isFood(out) && inp !== out;

export function recipeFor(station, id, smelt = TABLES.smelt) {
  const out = smelt[id];
  if (out === undefined || !id) return null;
  if (station === 'kiln') return out;
  const info = TABLES.info?.[id];
  if (info) return (station === 'blast' ? info.s.includes('b') : station === 'oven' ? info.s.includes('k') : station === 'campfire' ? info.s.includes('c') : false) ? out : null;
  if (station === 'blast') return isOreRecipe(id, out) ? out : null;
  if (station === 'oven' || station === 'campfire') return isFoodRecipe(id, out) ? out : null;
  return null;
}
// experience stored per item smelted (the genre's values)
export function xpFor(out) {
  const n = name(out);
  if (TABLES.xp?.[n] !== undefined) return TABLES.xp[n];
  if (/embersteel_scrap/.test(n)) return 2;
  if (/gold_ingot|skycrystal|azurite|lumen/.test(n)) return 1;
  if (/_ingot$/.test(n)) return 0.7;
  if (isFood(out)) return 0.35;
  return 0.1;
}

// ---- kiln-style stations: slots [input, fuel, output], burn / burnMax, progress, xp stored until taken ----
export const newKiln = () => ({ slots: [null, null, null], burn: 0, burnMax: 0, progress: 0, xp: 0 });
// one tick; returns { lit, done } (done = id produced this tick or 0). `fuel` maps id -> smelts per item.
export function kilnTick(be, station, opt = {}) {
  const fuel = opt.fuel || TABLES.fuel, total = station === 'kiln' ? KILN_TICKS : FAST_TICKS;
  const [inp, f, out] = be.slots;
  const res = inp ? recipeFor(station, inp.id, opt.smelt) : null;
  // essence travels through the station (src/magic/essence.js); different essences never share the output slot
  const canOut = res !== null && (!out || (out.n < (ITEMS[res]?.maxStack || 64) && joinsOutput(out, res)));
  let done = 0;
  if (be.burn > 0) be.burn--;
  if (be.burn === 0 && canOut && f && fuel[f.id]) {
    // fast stations burn fuel twice as fast, so each item still costs the same fuel
    be.burn = be.burnMax = Math.max(1, Math.round(fuel[f.id] * total * fuelBonus(f)));   // deep coal and fire-born fuel burn longer (src/magic/provenance.js)
    if (ITEMS[f.id]?.name === 'lava_bucket' && opt.bucket) be.slots[1] = { id: opt.bucket, n: 1 };
    else if (--f.n <= 0) be.slots[1] = null;
  }
  if (be.burn > 0 && canOut) {
    if (++be.progress >= total) {
      be.progress = 0;
      addSmelted(be, 2, res, inp);   // the top input item's own essence goes into its product
      if (--inp.n <= 0) be.slots[0] = null;
      be.made = (be.made || 0) + 1;
      be.xp = (be.xp || 0) + xpFor(res);
      done = res;
    }
  } else be.progress = Math.max(0, be.progress - 2);
  return { lit: be.burn > 0, done };
}
// taking the output pays the stored experience: whole points, the fraction by chance
export function takeXp(be, rnd = Math.random) {
  const x = be.xp || 0, whole = Math.floor(x), frac = x - whole;
  be.xp = 0;
  return whole + (rnd() < frac ? 1 : 0);
}

// ---- campfire: four slots, no fuel, 30 s per item, the cooked item pops out ----
export const newCampfire = () => ({ slots: [null, null, null, null], cook: [0, 0, 0, 0] });
// put one raw food item into the first free slot; returns true when it was taken
export function campfireAdd(be, id) {
  if (recipeFor('campfire', id) === null) return false;
  const i = be.slots.findIndex(s => !s);
  if (i < 0) return false;
  be.slots[i] = { id, n: 1 }; be.cook[i] = 0;
  return true;
}
// one tick while lit; returns the ids that finished (the caller drops them in the world)
export function campfireTick(be, lit) {
  const done = [];
  for (let i = 0; i < 4; i++) {
    const s = be.slots[i]; if (!s) continue;
    if (!lit) { be.cook[i] = Math.max(0, be.cook[i] - 2); continue; }
    if (++be.cook[i] >= CAMPFIRE_TICKS) { const r = recipeFor('campfire', s.id); be.slots[i] = null; be.cook[i] = 0; if (r !== null) done.push(r); }
  }
  return done;
}
// smoke column height: a hay bale under the fire makes it a signal you see from far away
export const smokeHeight = (blockBelowName) => (blockBelowName === 'straw_bale' ? 24 : 8);
