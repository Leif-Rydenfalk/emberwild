// Freshness. Leif 2026-11-27 changed it: "I don't like that food expires. It shouldn't. It should however give a buff
// beyond baseline when it's fresh and warm". Every item still keeps its making time; that only ever adds a bonus.
// (Earlier: "apples and food expire over long periods of time and degrade in quality".) On top of the
// per-item run lists (src/magic/essence.js units): every food item carries when it was made or gathered
// (fr = { t: world tick, k?: preservation }); its age against a shelf life per kind of food gives its stage:
// fresh -> stale -> spoiled -> rotten. Nothing ticks per item: age is read from the timestamp when it matters
// (eating, a tooltip, a chest visit). Preservation shifts the timestamp forward: a cold cellar, ice or snow near,
// a cold biome or a barrel slow decay (credited when the container is visited, for all the time since the last
// visit, so it works while you are away); smoking, drying and salting make preserved items that keep for weeks.
// Pure logic.
import { ITEMS, BY_NAME as B, BLOCKS } from '../blocks.js';
import { mapFresh, unitsOf, setUnits, bringToTop } from './essence.js';
import { FRESHNESS } from '../balance.js';

export const DAY = 24000, BUCKET = 1000;           // making times are kept to the in-game hour (so stacks stay few runs)
export const CLOCK = { now: 0 };                   // the world tick (aura.js keeps it current; kitchen reads it)
// shelf life (in-game days fresh) by kind, preservation and what eating gives per stage: src/balance.js FRESHNESS
export const SHELF = FRESHNESS.days.map(([re, d]) => [re, d === Infinity ? Infinity : d * DAY]);
export const DEFAULT_SHELF = FRESHNESS.defaultDays * DAY;
export const KEEP = FRESHNESS.keep;   // preservation multiplies shelf life
// Leif 2026-11-27: food never expires; it is better when fresh and warm (src/balance.js FRESHNESS.eat)
export const STAGES = ['still steaming', 'warm', 'fresh', 'plain'];
export const STAGE_GLYPH = ['♨', '♨', '❀', ''];
export const STAGE_TINT = ['#ffb070', '#ffc890', '#a8f0a0', ''];
const WARMS = /^cooked_|steak|seared|baked|fried|roast|smoked|^kitchen_|stew|soup|broth|porridge|_portion$|feast|bread|pie$|cookie/;
const shelfCache = new Map();
export function shelfLife(id) {
  if (shelfCache.has(id)) return shelfCache.get(id);
  const d = ITEMS[id]; let v = 0;
  if (d?.food && !d.elixir) { const r = SHELF.find(([re]) => re.test(d.name)); v = r ? r[1] : DEFAULT_SHELF; }
  shelfCache.set(id, v); return v;
}
export const perishable = id => { const s = shelfLife(id); return s > 0 && s !== Infinity; };
// stage 0..3 and the age fraction of one item (fr) of kind id at `now`
// stage 0 still steaming, 1 warm (cooked things just made), 2 fresh (anything within a day and a half), 3 plain;
// x = age in days. Food never gets worse than plain: classic value is the floor.
export function stageOf(id, fr, now = CLOCK.now) {
  const span = shelfLife(id); if (!fr || !(span > 0) || span === Infinity) return { stage: 3, x: 0 };
  const age = Math.max(0, now - fr.t), warmKind = WARMS.test(ITEMS[id]?.name || '');
  const stage = warmKind && age < FRESHNESS.steamTicks ? 0 : warmKind && age < FRESHNESS.warmTicks ? 1 : age < FRESHNESS.freshDays * DAY ? 2 : 3;
  return { stage, x: +(age / DAY).toFixed(3) };
}
// what eating one item gives at this stage: hunger and saturation multiplier, and a chance of a bad effect
export const EAT = FRESHNESS.eat;
// the stamp for a new item made or first seen now (k: how it was preserved)
export const stampOf = (now, k) => ({ t: Math.floor((now | 0) / BUCKET) * BUCKET, ...(k ? { k } : {}) });
// give every unstamped item of a food stack its making time (and a preservation, when made that way)
export function stamp(st, now = CLOCK.now, k) {
  if (!st || !perishable(st.id)) return false;
  let ch = false;
  mapFresh(st, fr => { if (fr) { if (k && !fr.k) { ch = true; return { ...fr, k }; } return fr; } ch = true; return stampOf(now, k); });
  return ch;
}
// time kept in a preserving place counts only in part: shift every making time forward by dt x (1 - rate)
export function preserve(st, dt, rate) {
  if (!st || !perishable(st.id) || !(dt > 0) || !(rate < 1)) return false;
  const gain = Math.floor(dt * (1 - Math.max(0, rate)));
  if (gain <= 0) return false;
  mapFresh(st, fr => fr ? { ...fr, t: fr.t + gain } : fr);
  return true;
}
// how fast food ages at (x, y, z): 1 = normal; ice or snow close by, underground cellars, cold biomes and
// barrels slow it (multiplying, never below 0.15)
const COLD = /^(ice|packed_ice|blue_ice|snow|snow_block|powder_snow|rime_ice)$|_ice$/;
export function placeRate(world, x, y, z, { surf = null, cold = false, barrel = false } = {}) {
  let r = 1, ice = 0;
  for (let dy = -1; dy <= 1; dy++) for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) { const b = world.get(x + dx, y + dy, z + dz); if (b > 0 && COLD.test(BLOCKS[b]?.name || '')) ice++; }
  if (ice) r *= ice >= 4 ? 0.35 : 0.6;
  if (surf !== null && y < surf - 6) r *= 0.6;          // a cellar: cool and dark
  if (cold) r *= 0.7;
  if (barrel) r *= 0.7;
  return Math.max(0.15, +r.toFixed(3));
}
// eating: the item that will be eaten (the oldest first when `oldest`, else the top as classic), its effect
// eating: the freshest item first (its bonus while it lasts; nothing ever goes off), and what it gives on top
export function eatPrep(st, now = CLOCK.now, freshest = true) {
  if (!st || !perishable(st.id)) return EAT[3];
  if (freshest && st.units) { const r = unitsOf(st); let iMax = -1, tMax = -Infinity; r.forEach((u, i) => { const t = u.fr?.t ?? -Infinity; if (t > tMax) { tMax = t; iMax = i; } }); if (iMax >= 0) bringToTop(st, iMax); }
  return EAT[stageOf(st.id, st.fr, now).stage];
}
// a whole stack gone rotten becomes rotten food (compost); mixed stacks keep their fresher items
export function rotAway() { return false; }   // food never rots (Leif 2026-11-27); kept for callers
// the freshness factor of a stack for a cooking pot (count-weighted eat multiplier of its items)
export function freshFactor() { return 1; }   // no stale ingredients any more: a pot is as good as its recipe
// tooltip glyph of the top item's stage ('' when fresh or not food)
export const freshTip = (st, now = CLOCK.now) => { const s = stageOf(st?.id, st?.fr, now).stage; return s < 3 ? { glyphs: STAGE_GLYPH[s], tint: STAGE_TINT[s], stage: STAGES[s] } : null; };
export { setUnits };
