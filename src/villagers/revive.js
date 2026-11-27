// Dormant villages. Leif: "In the beginning it's mostly still and dead everywhere. Then forces start rising. You as
// the player revive colonies and trade and kick them into life."
//
// Every generated village ruin is a dormant settlement: a few survivors hide in it, fearful, or none at all. What
// it lacks follows its fate (burned: light, beds, food; plague: cleansed ground, food, light; besieged: defence,
// a bell, light; withered: food, cleansed ground, beds; abandoned: light, a bell, beds). It wakes as players supply
// those, gradually, and trade quickens it:
//   0 still       nothing stirs; the hidden stay hidden
//   1 stirring    survivors come out, wary: they keep their distance and will not trade
//   2 trading     they take up their stations and trade (classic offers and prices)
//   3 rebuilding  they rebuild the ruined houses block by block from the village's own plan (structgen, as it stood)
//   4 alive       a living settlement: it grows, plans new houses, draws survivors, lays roads
// Under spreading shadow an undefended place declines: stock and food go, folk leave, and with nobody left it
// falls still again. Pure parts here; index.js runs them.
import { BLOCKS, ITEMS, BY_NAME as B } from '../blocks.js';

export const NEEDS = ['light', 'food', 'bed', 'bell', 'cleansed', 'defence'];
export const LACKS = {
  burned: ['light', 'bed', 'food'], plague: ['cleansed', 'food', 'light'], besieged: ['defence', 'bell', 'light'],
  withered: ['food', 'cleansed', 'bed'], haunted: ['light', 'cleansed', 'bell'], abandoned: ['light', 'bell', 'bed'],
};
const FATE_ALIAS = { burnt: 'burned', fire: 'burned', plagued: 'plague', greying: 'plague', siege: 'besieged', battle: 'besieged', blight: 'withered', withering: 'withered', flood: 'abandoned', collapse: 'abandoned', ritual: 'haunted' };
const h32 = (a, b) => (Math.imul((a ^ Math.imul(b + 1, 0x9e3779b1)) >>> 0, 2654435761) >>> 0) / 4294967296;
export function lacksFor(fate, id = 0) {
  const f = FATE_ALIAS[fate] || fate;
  if (LACKS[f]) return LACKS[f].slice();
  const keys = Object.keys(LACKS); return LACKS[keys[Math.floor(h32(id, 3) * keys.length)]].slice();
}
// how many hide in the ruin: none in about a third of them, else one to three
export function hiddenCount(id) { const h = h32(id, 11); return h < 0.35 ? 0 : 1 + Math.floor(h32(id, 12) * 3); }
export const STAGES = ['still', 'stirring', 'trading', 'rebuilding', 'alive'];
// wake score: the share of what it lacks that is met, plus what trade adds (up to a third)
export function wakeScore(met, lacks, trades = 0) {
  const n = lacks.length || 1, m = lacks.filter(k => met[k]).length;
  return Math.min(1.34, m / n + Math.min(0.34, trades * 0.034));
}
export function stageFor(score, rebuilt = 0) {
  if (score >= 1 && rebuilt >= 0.5) return 4;
  return score >= 0.99 ? 3 : score >= 0.66 ? 2 : score >= 0.33 ? 1 : 0;
}
// the stage only moves one step per look, so waking is seen to happen (and a lost need lets it slip back one)
export const nextStage = (cur, want) => (want > cur ? cur + 1 : want < cur ? cur - 1 : cur);
// food offered: worth of a stack to a hungry ruin
export function foodWorth(id) { const d = ITEMS[id]; return d?.kitchenFood ? 6 : d?.food > 0 ? d.food : 0; }
// light near the plaza: block light sources (a 21 x 21 x 5 look, every 200 ticks)
export function lightAround(get, at, r = 10) {
  let n = 0;
  for (let dx = -r; dx <= r; dx++) for (let dz = -r; dz <= r; dz++) for (let dy = -1; dy <= 3; dy++) if ((BLOCKS[get(at[0] + dx, at[1] + dy, at[2] + dz)]?.light || 0) >= 10) n++;
  return n;
}
export const LIGHTS_NEEDED = 3;
// decline under shadow: pressure beyond what the place resists; returns what is lost this hour
export function declineHour(shadow, resist) {
  const p = shadow - 0.45 - resist;
  return p > 0 ? { food: 3 * p * 4, stock: 0.08 * p * 4, leave: p > 0.25 } : null;
}
export const isHearthBell = id => id > 0 && id === B.hearth_bell;
