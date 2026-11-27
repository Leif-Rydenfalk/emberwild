// Freshness (Leif: "apples and food expire over long periods of time and degrade in quality"). On top of the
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
export const STAGES = ['fresh', 'stale', 'spoiled', 'rotten'];
export const STAGE_GLYPH = ['', 'ᛁ', 'ᛞ', 'ᛟ'];
const shelfCache = new Map();
export function shelfLife(id) {
  if (shelfCache.has(id)) return shelfCache.get(id);
  const d = ITEMS[id]; let v = 0;
  if (d?.food && !d.elixir) { const r = SHELF.find(([re]) => re.test(d.name)); v = r ? r[1] : DEFAULT_SHELF; }
  shelfCache.set(id, v); return v;
}
export const perishable = id => { const s = shelfLife(id); return s > 0 && s !== Infinity; };
// stage 0..3 and the age fraction of one item (fr) of kind id at `now`
export function stageOf(id, fr, now = CLOCK.now) {
  const span = shelfLife(id); if (!fr || !(span > 0) || span === Infinity) return { stage: 0, x: 0 };
  const x = Math.max(0, now - fr.t) / (span * (KEEP[fr.k] || 1));
  return { stage: x < 1 ? 0 : x < 2 ? 1 : x < 3 ? 2 : 3, x: +x.toFixed(3) };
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
export function eatPrep(st, now = CLOCK.now, oldest = true) {
  if (!st || !perishable(st.id)) return EAT[0];
  if (oldest && st.units) { const r = unitsOf(st); let iMin = -1, tMin = Infinity; r.forEach((u, i) => { const t = (u.fr?.t ?? Infinity) / (KEEP[u.fr?.k] || 1); if (t < tMin) { tMin = t; iMin = i; } }); bringToTop(st, iMin); }
  return EAT[stageOf(st.id, st.fr, now).stage];
}
// a whole stack gone rotten becomes rotten food (compost); mixed stacks keep their fresher items
export function rotAway(st, now = CLOCK.now) {
  if (!st || !perishable(st.id) || B.rotten_food === undefined) return false;
  const runs = unitsOf(st); if (!runs.length || !runs.every(u => stageOf(st.id, u.fr, now).stage === 3)) return false;
  const n = st.n; for (const k of Object.keys(st)) delete st[k]; st.id = B.rotten_food; st.n = n;
  return true;
}
// the freshness factor of a stack for a cooking pot (count-weighted eat multiplier of its items)
export function freshFactor(st, now = CLOCK.now) {
  if (!st || !perishable(st.id)) return 1;
  const runs = unitsOf(st); let m = 0, n = 0; for (const u of runs) { m += EAT[stageOf(st.id, u.fr, now).stage].mul * u.n; n += u.n; }
  return n ? +(m / n).toFixed(3) : 1;
}
// tooltip glyph of the top item's stage ('' when fresh or not food)
export const freshTip = (st, now = CLOCK.now) => { const s = stageOf(st?.id, st?.fr, now).stage; return s ? { glyphs: STAGE_GLYPH[s], tint: ['#fff', '#c8b870', '#8a7a3a', '#5a4a2a'][s], stage: STAGES[s] } : null; };
export { setUnits };
