// Survivors and where they settle. Pure parts (no DOM): the home field, the score of a place, the ranking,
// the move-in or settle-near decision and the rare survivor roll.
//
// Living people are rare after the Sundering and the Greying. A survivor walks the land alone and is drawn to
// places that feel alive: a warm, lit, comforting home field (the aura of what you built), free beds, light,
// no monsters about and food. A free bed in your house is claimed (the survivor moves in); otherwise it camps
// near, and once enough of them gather they found a hamlet beside your home.
import { BLOCKS } from '../blocks.js';

// ---------- the home field ----------
// game.aura.at(x, y, z) (src/magic/field.js) returns the place field (good, dark, lit, enclosure, life and the
// aspect strengths); or a bare aspect map. Fold what folk feel into one
// comfort number in [0, 1]. Without it, a cheap local reading of what stands around: light, beds, chests,
// fires, crops and flowers.
const GOOD = { warmth: 1, light: 1, ward: 0.8, mend: 0.8, nourish: 0.6, luck: 0.4, comfort: 1, life: 0.8 };
const BAD = { decay: 1, dark: 0.8, chill: 0.7, poison: 0.8, frailty: 0.5 };
export function foldAura(a) {
  if (!a || typeof a !== 'object') return null;
  if (typeof a.good === 'number') {                // src/magic/field.js: { asp, good, dark, lit, enclosure, life, ... }
    const w = a.asp?.warmth || 0, x = 0.55 * a.good + 0.2 * (a.lit || 0) + 0.15 * (a.enclosure || 0) * (a.lit || 0) + 0.2 * w + 0.15 * (a.life || 0) - 0.8 * (a.dark || 0);
    return Math.max(0, Math.min(1, 0.5 + x / 2));
  }
  let g = 0, b = 0;
  for (const k in GOOD) if (typeof a[k] === 'number') g += Math.max(0, a[k]) * GOOD[k];
  for (const k in BAD) if (typeof a[k] === 'number') b += Math.max(0, a[k]) * BAD[k];
  const x = g - b;
  return Math.max(0, Math.min(1, 0.5 + x / (2 * (1 + Math.abs(x)))));   // 0.5 is neutral land
}
// local reading: block names tell what they give (sampled every other block in a small box)
export function localField(get, x, y, z, r = 6) {
  let warm = 0, light = 0, life = 0, home = 0, gloom = 0;
  for (let dy = -1; dy <= 2; dy++) for (let dx = -r; dx <= r; dx += 2) for (let dz = -r; dz <= r; dz += 2) {
    const id = get(x + dx, y + dy, z + dz); if (id <= 0) continue;
    const d = BLOCKS[id]; if (!d) continue;
    const n = d.name;
    if (d.light > 0) light += d.light / 14;
    if (/campfire|kiln_lit|hearth|furnace_lit|stove|kitchen_pot|fire$/.test(n)) warm += 1;
    if (d.bed || /chest|barrel|bookshelf|carpet|wool|table|lectern|pot/.test(n)) home += 0.5;
    if (/_[3-7]$/.test(n) && /wheat|carrot|potato|beet/.test(n) || /flower|daisy|bluebell|sapling/.test(n)) life += 0.4;
    if (/bone|skull|grey_|withered|cobweb|soul_|ash/.test(n)) gloom += 0.5;
  }
  return foldAura({ warmth: warm * 0.4, light: Math.min(3, light) * 0.4, comfort: Math.min(3, home) * 0.4, life: Math.min(2, life) * 0.5, decay: gloom * 0.4 });
}
export function fieldAt(g, x, y, z) {
  try { const a = g.aura?.at?.(x, y, z); const f = foldAura(a); if (f !== null) return f; } catch (e) { /* the aura builder is optional */ }
  return localField((a, b, c) => g.world.get(a, b, c), Math.floor(x), Math.floor(y), Math.floor(z));
}

// ---------- the score of a place ----------
// p: { field (0..1), freeBeds, light (0..15), safety (0..1), food (stock), dist (blocks from the survivor),
//      folk (people already there) }
export function placeScore(p) {
  const field = p.field ?? 0.5;
  return 4 * (field - 0.5) * 2                     // the home field: from -4 (gloom) to +4 (warm and alive)
    + 2.2 * Math.min(2, p.freeBeds || 0)          // a bed waiting
    + 1.5 * Math.min(15, p.light || 0) / 15
    + 2.5 * ((p.safety ?? 1) - 0.5) * 2
    + 1.5 * Math.min(24, p.food || 0) / 24
    + 0.6 * Math.min(4, p.folk || 0)              // people draw people
    + (p.lure || 0)                                // a thriving or stirring place draws people, a still ruin does not
    - Math.min(3, (p.dist || 0) / 120);
}
export const SETTLE_MIN = 2.5;                     // below this a survivor walks on
export function rankPlaces(list) { return list.map(p => ({ ...p, score: placeScore(p) })).sort((a, b) => b.score - a.score); }
// on arrival: a free bed in the house -> move in; a good place without one -> settle near; else walk on
export function decideSettle(place) {
  if (!place || placeScore(place) < SETTLE_MIN) return 'leave';
  return (place.freeBeds || 0) > 0 ? 'move_in' : 'settle_near';
}
export const HAMLET_AT = 3;                        // settlers near a home before they raise a bell and build

// ---------- the rare survivor ----------
// once a day per 256-block region near the player: a small chance, higher far from the world's heart and near
// old settlements, homesteads and ruins (where people once lived, a few still do)
export function survivorChance(dist, near = {}) {
  let p = 0.06 + 0.08 * Math.min(1, dist / 2500);
  if (near.settlement) p += 0.08;
  if (near.ruin) p += 0.05;
  if (near.home) p += 0.04;                        // the player's warm home is a beacon in the grey
  return Math.min(0.3, p);
}
export function survivorRoll(seed, day, rx, rz, p) {
  const h = (Math.imul((seed ^ Math.imul(day + 1, 0x9e3779b1) ^ Math.imul(rx, 73856093) ^ Math.imul(rz, 19349663)) >>> 0, 2654435761) >>> 0) / 4294967296;
  return h < p;
}
