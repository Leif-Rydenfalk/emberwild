// Cooking stations: fast ore kiln (blast furnace analog), food oven (smoker analog), campfire, stored kiln XP.
// Pure (node-safe). Recipes come from the shared SMELT table, split by what goes in and comes out, so a mod
// or package that adds a smelt recipe gets the fast stations for free. recipes.js is not imported here (it sits
// in an import cycle with content/); the alchemy content hands its SMELT / FUEL over through useTables().
import { ITEMS } from './blocks.js';
import { joinsOutput, fuelBonus, smeltedStack, mixInto } from './magic/essence.js';   // essence and the station's power travel through it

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
// One tick for every kiln (the kiln, the fast ore kiln, the food oven), classic first: fuel lights only when the
// input smelts and the output has room; coal burns 8 items' time, a lava bucket 100 and leaves the bucket; the
// progress falls back 2 a tick while unlit and drops to 0 when the input is taken out of a burning kiln; experience
// is stored and paid when the output is taken. A great furnace (src/magic/forge.js; opt.forge) only adds: faster
// (be.need), more items per fuel, a chance of one more ingot, more experience, recipes a kiln cannot do, and
// empowered metal. opt.forge null = exactly classic.
//   opt: { smelt, fuel, bucket, source(inp) -> { st, take() } (bundles), xpOf(out), forge, roll() 0..1, great(inId, tier) -> { out, n } }
export const newKiln = () => ({ slots: [null, null, null], burn: 0, burnMax: 0, progress: 0, xp: 0 });
// returns { lit, done, n } (done = id produced this tick or 0, n = how many)
export function kilnTick(be, station, opt = {}) {
  const fuel = opt.fuel || TABLES.fuel, base = station === 'kiln' ? KILN_TICKS : FAST_TICKS, F = opt.forge && opt.forge.tier > 0 ? opt.forge : null;
  const need = F ? opt.need?.(F, base) ?? base : base;
  if (F) be.need = need; else delete be.need;
  const [inp0, f, out] = be.slots;
  const src = inp0 ? (opt.source?.(inp0) || (Array.isArray(inp0.items) ? null : { st: inp0, take() { inp0.n--; return inp0.n > 0; } })) : null, inp = src?.st || null;   // a bundle smelts its top ore
  let res = inp ? recipeFor(station, inp.id, opt.smelt) : null, count = 1;
  if (res === null && inp && F && opt.great) { const g = opt.great(inp.id, F.tier); if (g) { res = g.out; count = g.n; } }
  // essence travels through the station (src/magic/essence.js); similar things always bundle in the output slot
  const max = ITEMS[res]?.maxStack || 64;
  const canOut = res !== null && res !== undefined && (!out || (out.n + count <= max && joinsOutput(out, res)));
  let done = 0, n = 0;
  if (be.burn > 0) be.burn--;
  if (be.burn === 0 && canOut && f && fuel[f.id]) {
    // fast stations burn fuel twice as fast, so each item still costs the same fuel; a hot forge wastes less
    be.burn = be.burnMax = Math.max(1, Math.round(fuel[f.id] * need * fuelBonus(f) * (F ? opt.burnMul?.(F) ?? 1 : 1)));   // deep coal and fire-born fuel burn longer (src/magic/provenance.js)
    if (ITEMS[f.id]?.name === 'lava_bucket' && opt.bucket !== undefined) be.slots[1] = { id: opt.bucket, n: 1 };
    else if (--f.n <= 0) be.slots[1] = null;
  }
  if (be.burn > 0 && canOut) {
    if (++be.progress >= need) {
      be.progress = 0;
      const roll = opt.roll || Math.random;
      // one more ingot from ore in a hot forge (never past the stack)
      if (F && count === 1 && isOreRecipe(inp.id, res) && roll() < (opt.yieldOf?.(F) || 0) && (!out || out.n + 2 <= max)) count = 2;
      for (let i = 0; i < count; i++) {   // the top input item's own essence goes into its product; a forge may empower it
        const st = smeltedStack(res, inp, be); if (F && opt.empower) opt.empower(st, inp, F, roll());
        const o = be.slots[2]; if (!o) be.slots[2] = st; else { mixInto(o, st, 1); o.n++; }
      }
      if (!src.take()) be.slots[0] = null;
      be.made = (be.made || 0) + 1;
      be.xp = (be.xp || 0) + (opt.xpOf ? opt.xpOf(res) : xpFor(res)) * (F ? opt.xpMul?.(F) ?? 1 : 1);
      done = res; n = count;
    }
  } else if (be.burn > 0 || (f && inp && !canOut)) be.progress = 0;   // classic: a kiln that could burn but has nothing to do loses its progress
  else be.progress = Math.max(0, be.progress - 2);
  return { lit: be.burn > 0, done, n };
}
// taking the output pays the stored experience: whole points, the fraction by chance
export function takeXp(be, rnd = Math.random) {
  const x = be.xp || 0, whole = Math.floor(x), frac = x - whole;
  be.xp = 0;
  return whole + (rnd() < frac ? 1 : 0);
}

// ---- campfire: four slots, fuel burns down, 30 s per item, the cooked item pops out ----
// Fuel (Leif 2026-11-29: "you throw wood or coal or fuel on it to light it and keep it burning"): a fire burns one fuel a tick,
// wood and coal thrown on add burn time (a share of what the same item gives a kiln), and it goes out when the fuel is spent.
export const CAMPFIRE_FUEL_START = 12000, CAMPFIRE_FUEL_MAX = 24000, CAMPFIRE_FUEL_SHARE = 0.75;
export const newCampfire = () => ({ slots: [null, null, null, null], cook: [0, 0, 0, 0], fuel: CAMPFIRE_FUEL_START });
// throw one item on the fire: the ticks it adds (0 when it does not burn or the fire is full)
export function campfireFuel(be, id) {
  const per = TABLES.fuel[id]; if (!per || (be.fuel ?? 0) >= CAMPFIRE_FUEL_MAX) return 0;
  const add = Math.max(1, Math.round(per * CAMPFIRE_FUEL_SHARE)), had = be.fuel ?? 0;
  be.fuel = Math.min(CAMPFIRE_FUEL_MAX, had + add);
  return be.fuel - had;
}
// one tick of a lit fire's burn; true while it still burns, false the tick it goes out
export function campfireBurn(be) { be.fuel = Math.max(0, (be.fuel ?? CAMPFIRE_FUEL_START) - 1); return be.fuel > 0; }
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
