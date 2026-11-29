// Places of power. Leif 2026-11-29: "every location like this should showcase one ability of the power system or
// more. Lots of abilities. Powerful buildings like this have powerful warriors and workers and abilities and
// enchanting stations and libraries with extremely powerful books. BUT they are so well defended that stealing from
// there is almost impossible at the start without you having the abilities and power yourself, or a small army. Evil
// castles aren't just for anyone to explore."
//   identity   every significant settlement of the model (a castle, a city, a warlord's seat, a city of the Deep)
//              has a power identity, deterministic by its seed: one or two aspects of the magic system
//              (src/magic/aspects.js: their status effects and enchantments) and an ability (src/magic/power.js
//              ABILITIES) its people wield, and a tier (how far its craft goes) from its kind.
//   strength   how well it is defended right now, from the simulation: its watch, walls, wizards, prosperity,
//              the garrison a warlord keeps there, less harm and a siege's weariness (a besieged or burned castle is
//              easier). 0..1.
//   gate       by power, never UI: open a chest or break a block inside a place that is not yours (not pledged to
//              you, or held by the dark) and the alarm goes up: its defenders come, as many and as strong as its
//              strength says (src/realm/signs.js); taking from a free place is theft (standing). Strong enough
//              yourself (power, gear) or with followers, you can take it; pledged, you are welcome.
//   granted    revered there (talk.js), its people share their art: a while of its aspect's effect. Its chests
//              hold books of its craft, the stronger the place the rarer (HOOKS.loot, src/realm/endgame.js).
// Pure: the model in, plain records out.
import { rngOf, pick } from '../lore/fragments.js';
import { ASPECTS } from '../magic/aspects.js';
import { ABILITIES } from '../magic/power.js';
import { KIND, FLAG } from './model.js';

const GOOD = ['ward', 'light', 'mend', 'might', 'sight', 'swift', 'haste', 'luck', 'levity', 'warmth', 'cleanse', 'nourish', 'breath'].filter(k => ASPECTS[k]);
const DARK = ['dark', 'decay', 'poison', 'chill', 'frailty', 'might', 'sight', 'binding'].filter(k => ASPECTS[k]);
const ABIL = Object.keys(ABILITIES);
export const PLACE = { radius: [0, 40, 60, 70, 110], significant: s => s >= KIND.town };
export const isSignificant = (W, i) => !!W && W.S.alive[i] && (W.S.kind[i] >= KIND.town || W.S.flags[i] & (FLAG.seat | FLAG.deep));
export function identity(W, i) {
  const S = W.S, r = rngOf((S.seed[i] ^ 0x5eed) | 0), evil = !!(S.flags[i] & (FLAG.evil | FLAG.seat));
  const pool = evil ? DARK : GOOD;
  const a = pick(r, pool), b = r() < 0.5 ? pick(r, pool.filter(k => k !== a)) : null;
  const abil = ABIL.find(k => ABILITIES[k].from.some(f => f === a || f === b)) || pick(r, ABIL);
  const tier = Math.min(1, (S.kind[i] === KIND.city ? 0.7 : S.kind[i] === KIND.castle ? 0.6 : 0.4) + (S.flags[i] & FLAG.seat ? 0.3 : 0) + (S.flags[i] & FLAG.deep ? 0.2 : 0));
  return { aspects: b ? [a, b] : [a], fx: ASPECTS[a].fx[0] || null, ench: ASPECTS[a].ench || [], ability: abil, tier, evil };
}
// how well defended settlement i is now (0..1); garrison: soldiers a warlord keeps there (from war.js)
export function strength(W, i) {
  const S = W.S, pop = Math.max(1, S.pop(i));
  let gar = 0; const A = W.A; for (let a = 0; a < A.n; a++) if (A.alive[a] && A.camp[a] === i && A.owner[a] >= 0 && A.state[a] !== 4 && A.state[a] !== 5) gar += A.count[a];
  const watch = Math.min(1, S.militia[i] / pop * 6), wiz = Math.min(1, S.wizard[i] / pop * 30), walls = Math.min(1, S.walls[i]);
  const base = 0.3 * watch + 0.2 * walls + 0.15 * wiz + 0.1 * S.prosper[i] + Math.min(0.45, gar / 3000) + (S.flags[i] & FLAG.seat ? 0.15 : 0);
  const weak = 0.5 * S.harm[i] + 0.25 * Math.min(1, S.threat[i]) * (S.flags[i] & FLAG.evil ? 0 : 1);
  return Math.max(0, Math.min(1, base - weak));
}
// the defenders an alarm brings: how many and how hard they hit (health multiplier)
export function defenders(W, i, cap = 10) {
  const s = strength(W, i), id = identity(W, i);
  return { n: Math.max(1, Math.round(cap * (0.25 + 0.75 * s))), hp: 1 + 2 * s * id.tier, s, evil: id.evil };
}
export const radiusOf = (W, i) => PLACE.radius[W.S.kind[i]] || 50;
export { ASPECTS };
