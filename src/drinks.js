// Brewing and drinks, the rules (pure, node-safe; items: src/content/drinks.js; the blocks: src/drinks_game.js).
//   Ale   water in a cauldron, six barley (or wheat), a fire under it; boiled, it is ladled into an empty barrel beside it.
//   Wine  a dry cauldron, twelve grapes, trodden three times; ladled into an empty barrel beside it.
// A barrel holds eight measures and ages them by WORLD time (src/growth.js), never frame time:
//   ale   1 day to work; good to day 6; flat to day 12; then vinegar
//   wine  2 days to work; young to day 7; red to day 21; aged to day 60; vintage after
// Tapping a barrel stops its ageing, and a tapped barrel turns to vinegar after six days (air gets in).
// Nothing is made or lost by pouring: one vessel in, one drink out, and back again.
import { DAY } from './magic/freshness.js';

export const MEASURES = 8, SOUR_AFTER = 6, BOIL_TICKS = 2400, TREADS = 3;
export const NEED = { beer: 6, wine: 12 };
export const GRAIN = ['barley', 'wheat'];
export const AGES = { beer: [[1, 'ale'], [6, 'flat_ale'], [12, 'vinegar']], wine: [[2, 'young_wine'], [7, 'red_wine'], [21, 'aged_wine'], [60, 'vintage_wine']] };
export const LABEL = { ale: 'Ale', flat_ale: 'Flat Ale', young_wine: 'Young Wine', red_wine: 'Red Wine', aged_wine: 'Aged Wine', vintage_wine: 'Vintage Wine', vinegar: 'Vinegar' };
export const DRINKS = Object.keys(LABEL);
export const kindOfDrink = g => g === 'ale' || g === 'flat_ale' ? 'beer' : g === 'vinegar' || /wine/.test(g) ? 'wine' : null;
export const vesselOf = g => g === 'ale' || g === 'flat_ale' ? 'mug' : 'glass_flask';

// ---------------------------------------------------------------- the barrel: { kind, n, t0, tap, sour }
export const ageDays = (d, now) => Math.max(0, ((d.tap ?? now) - d.t0) / DAY);
// what a draw gives now: an item name, or null while it is still working
export function gradeOf(d, now) {
  if (!d) return null;
  if (d.sour || (d.tap != null && now - d.tap >= SOUR_AFTER * DAY)) return 'vinegar';
  const age = ageDays(d, now);
  let g = null; for (const [from, name] of AGES[d.kind]) if (age >= from) g = name;
  return g;
}
export const fillBarrel = (kind, now) => ({ kind, n: MEASURES, t0: now, tap: null });
// draw one measure into a vessel: -> { drink (item name) | null, why, left: the barrel's new state or null when empty }
export function draw(d, vessel, now) {
  const g = gradeOf(d, now);
  if (!g) return { drink: null, why: 'It is still working', left: d };
  if (vessel !== vesselOf(g)) return { drink: null, why: vesselOf(g) === 'mug' ? 'Ale goes in a mug' : `${LABEL[g]} goes in a glass flask`, left: d };
  const n = d.n - 1, tap = d.tap ?? now;
  return { drink: g, why: null, left: n > 0 ? { ...d, n, tap, ...(g === 'vinegar' ? { sour: true } : {}) } : null };
}
// pour a drink back: into the same drink with room, or into an empty barrel (d null): -> { ok, why, barrel }
export function pour(d, name, now) {
  const kind = kindOfDrink(name); if (!kind) return { ok: false, why: 'That does not go in a barrel', barrel: d };
  if (!d) {
    const from = (AGES[kind].find(a => a[1] === name) || [AGES[kind][0][0]])[0];
    return { ok: true, why: null, barrel: { kind, n: 1, t0: now - from * DAY, tap: now, ...(name === 'vinegar' ? { sour: true } : {}) } };
  }
  if (d.n >= MEASURES) return { ok: false, why: 'The barrel is full', barrel: d };
  if (gradeOf(d, now) !== name) return { ok: false, why: 'A different drink is in this barrel', barrel: d };
  return { ok: true, why: null, barrel: { ...d, n: d.n + 1 } };
}
export function describeBarrel(d, now) {
  if (!d) return 'An empty barrel';
  const g = gradeOf(d, now), age = ageDays(d, now);
  if (!g) return `${d.kind === 'beer' ? 'Ale' : 'Wine'} working (${d.n}/${MEASURES}), ready in ${(AGES[d.kind][0][0] - age).toFixed(1)} days`;
  const next = d.tap == null && !d.sour ? AGES[d.kind].find(a => a[0] > age) : null;
  const tail = g === 'vinegar' ? ' - draw it with a glass flask' : d.tap != null ? ` - tapped, sours in ${Math.max(0, SOUR_AFTER - (now - d.tap) / DAY).toFixed(1)} days`
    : next ? ` - ${LABEL[next[1]]} in ${(next[0] - age).toFixed(1)} days` : ' - at its best';
  return `Barrel of ${LABEL[g]} (${d.n}/${MEASURES})${tail}`;
}

// ---------------------------------------------------------------- the cauldron: { water, kind, n, boil, treads }
export const emptyPot = () => ({ water: false, kind: null, n: 0, boil: null, treads: 0 });
export const potReady = (c, now) => c.kind === 'beer' ? c.boil != null && now - c.boil >= BOIL_TICKS : c.kind === 'wine' && c.treads >= TREADS;
export const potRaw = c => c.kind ? (c.kind === 'beer' ? c.boil == null : c.treads === 0) : false;
// a heated, full mash starts to boil (asked whenever the cauldron is looked at)
export function potHeat(c, heated, now) {
  if (c.kind === 'beer' && c.n >= NEED.beer && c.boil == null && heated) c.boil = now;
  return c;
}
// what goes in: item name held, count held -> { took (how many of it), gives (item given back) | null, why }
export function potAdd(c, name, count) {
  if (name === 'water_bucket') {
    if (c.water || c.kind) return { took: 0, why: c.water ? 'It already holds water' : 'There is something in it already' };
    c.water = true; return { took: 1, gives: 'bucket', why: null };
  }
  const kind = GRAIN.includes(name) ? 'beer' : name === 'grapes' ? 'wine' : null;
  if (!kind) return null;
  if (c.kind && c.kind !== kind) return { took: 0, why: 'There is something else in it' };
  if (kind === 'beer' && !c.water) return { took: 0, why: 'Ale needs water first: pour in a bucket' };
  if (kind === 'wine' && c.water) return { took: 0, why: 'Grapes go into a dry cauldron' };
  if (c.n >= NEED[kind]) return { took: 0, why: 'It is full' };
  const took = Math.min(count, NEED[kind] - c.n);
  c.kind = kind; c.n += took; c[kind === 'beer' ? 'grain' : 'fruit'] = name;
  return { took, gives: null, why: null };
}
export function describePot(c, heated, now) {
  if (!c.kind) return c.water ? `Water. Add ${NEED.beer} barley or wheat for ale` : `Empty cauldron. Ale: a water bucket, then ${NEED.beer} barley. Wine: ${NEED.wine} grapes, dry`;
  if (c.n < NEED[c.kind]) return c.kind === 'beer' ? `Mash: ${c.n}/${NEED.beer} grain` : `Grapes: ${c.n}/${NEED.wine}`;
  if (c.kind === 'wine') return c.treads >= TREADS ? 'The must is ready: stand an empty barrel beside it and use it' : `Use it with an empty hand to tread the grapes (${c.treads}/${TREADS})`;
  if (c.boil == null) return heated ? 'Starting to boil' : 'Light a fire under it (campfire, fire or lava)';
  const left = BOIL_TICKS - (now - c.boil);
  return left > 0 ? `Boiling: ${Math.ceil(left / 1200)} min to go` : 'The wort is ready: stand an empty barrel beside it and use it';
}

// ---------------------------------------------------------------- drinking, mildly
export const TIPSY_WINDOW = 2400, TIPSY_AT = 3;
// p.sips: world ticks of the recent drinks. -> null, 'warn' (the one before too many) or 'tipsy'
export function sip(p, now) {
  p.sips = (p.sips || []).filter(t => now - t < TIPSY_WINDOW && t <= now); p.sips.push(now);
  return p.sips.length >= TIPSY_AT ? 'tipsy' : p.sips.length === TIPSY_AT - 1 ? 'warn' : null;
}

// ---------------------------------------------------------------- barrels the world made
// ctx: { role (cellar, pantry, tavern, store), level 0..4, cond }; u: () -> [0, 1). -> barrel state or null
const CHANCE = { cellar: 0.65, tavern: 0.65, pantry: 0.3, store: 0.1 };
export function seedBarrel(ctx, u, now) {
  const { role, level = 2, cond = 'intact' } = ctx || {};
  if (!CHANCE[role] || level < 1 || cond === 'burned' || cond === 'looted') return null;
  const lived = cond === 'intact';
  if (u() > CHANCE[role] * (lived ? 1 : 0.45)) return null;
  const kind = u() < (level >= 3 ? 0.7 : 0.2) ? 'wine' : 'beer';
  const n = 1 + Math.floor(u() * MEASURES);
  if (lived) {
    const age = kind === 'beer' ? 1 + u() * 5 : 3 + u() * (level >= 4 ? 90 : level >= 3 ? 40 : 15);
    return { kind, n, t0: now - Math.floor(age * DAY), tap: null };
  }
  // left behind: ale has turned; a rich cellar's wine may have aged into something fine
  if (kind === 'wine' && level >= 3 && u() < 0.55) return { kind, n, t0: now - Math.floor((25 + u() * 70) * DAY), tap: null };
  return { kind, n, t0: now - 100 * DAY, tap: null, sour: true };
}

// ---------------------------------------------------------------- trade (lumen shards): worth by quality and age
// what the folk pay: [drink, how many of it, shards, uses before restock]
export const SELLS_FOR = [['flat_ale', 6, 1, 8], ['ale', 3, 1, 12], ['young_wine', 3, 1, 12], ['red_wine', 2, 1, 12], ['aged_wine', 1, 3, 8], ['vintage_wine', 1, 8, 4], ['vinegar', 8, 1, 8]];
// who buys what (and sells it dearer than they pay: no money from passing it back and forth), by trade and tier
const buy = name => { const [item, gn, tn, max] = SELLS_FOR.find(r => r[0] === name); return { give: item, gn, take: 'lumen_shard', tn, max, mult: 0.05, buy: true }; };
const sell = (cost, item, n = 1, max = 12) => ({ give: 'lumen_shard', gn: cost, take: item, tn: n, max, mult: 0.05 });
export const DRINK_TRADES = {
  butcher: [[buy('ale')], [buy('red_wine'), sell(1, 'ale', 1)], [buy('aged_wine')], [], []],
  farmer: [[buy('ale')], [sell(1, 'grapes', 6), sell(1, 'mug', 4)], [buy('vinegar')], [], []],
  fisherman: [[buy('ale'), buy('flat_ale')], [sell(1, 'mug', 4)], [buy('young_wine')], [], []],
  cleric: [[buy('red_wine'), buy('young_wine')], [buy('aged_wine')], [sell(4, 'red_wine', 1)], [buy('vintage_wine')], []],
  librarian: [[], [buy('red_wine')], [buy('aged_wine')], [buy('vintage_wine')], []],
  cartographer: [[], [buy('aged_wine')], [buy('vintage_wine'), sell(12, 'aged_wine', 1, 4)], [], []],
};
export function addDrinkTrades(TRADES) {
  for (const [prof, tiers] of Object.entries(DRINK_TRADES)) {
    const T = TRADES[prof]; if (!T || T._drinks) continue; T._drinks = true;
    tiers.forEach((offers, i) => { if (T[i]) T[i].push(...offers); });
  }
}
