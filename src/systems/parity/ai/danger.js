// Danger with distance and depth (Leif 2026-11-28): the further from spawn and the deeper, the more monsters wear
// armour, grow bigger and stronger, gain abilities and magic; near the player's good home it falls off (its good
// power), and evil places add to it. On top of the classic regional difficulty (inhabited time, mobworld.js gear).
// The threat t (0..THREAT.max) of a spot: spawns.js dangerAt above 1 (1 = normal at ~3 km or 400 down), plus the
// place field's dark, minus a good home's energy near it. Applied once per hostile, after its individual roll
// (src/mobs/individual.js e.ind), all bounded:
//   size      ind.size x (1 + 0.08 t), at most x1.3          strength  ind.stats.damage x (1 + 0.2 t)
//   toughness ind.taken / (1 + 0.25 t) (a share of each hit)  armour    extra pieces (iron, then skycrystal: our diamond) on geared mobs
//   abilities one more ability with chance 0.12 t             magic     ward or swiftness for life, chance 0.15 t past t 1
import { system } from '../../../registry.js';
import { BY_NAME as BY } from '../../../blocks.js';
import { dangerAt } from '../../../spawns.js';
import { fitBody } from '../../../mobs/individual.js';
import { homeEnergy, HOME } from './home.js';

export const THREAT = { max: 2.5, size: 0.08, sizeMax: 1.3, dmg: 0.2, tough: 0.25, armor: 0.2, ability: 0.12, magic: 0.15, dark: 0.6, homeR: 2 };
// the threat at a spot: danger (0..3; 1 is the classic normal) above normal, dark places add, a good home takes off
export function threatOf(danger, dark = 0, homeGood = 0, homeDist = Infinity) {
  let t = Math.max(0, danger - 1) + THREAT.dark * Math.max(0, dark);
  if (homeGood > 0 && homeDist < HOME.r * THREAT.homeR) t *= 1 - Math.min(0.9, homeGood) * (1 - homeDist / (HOME.r * THREAT.homeR));
  return Math.min(THREAT.max, +t.toFixed(3));
}
const ABIL = { mirewalker: 'door_breaker', dune_walker: 'door_breaker', bone_archer: 'fire_arrows', frost_archer: 'fire_arrows', bog_archer: 'fire_arrows', crawler: 'webber', vein_crawler: 'webber' };
const SLOTS = ['helmet', 'chestplate', 'leggings', 'boots'];
// apply a threat to one mob (pure but for e: rnd is the roll)
export function empower(e, t, rnd = Math.random) {
  e.thr = t; if (!(t > 0)) return e;
  const ind = e.ind;
  if (ind) {
    ind.size = Math.min(THREAT.sizeMax, (ind.size || 1) * (1 + THREAT.size * t));
    ind.stats.damage = +(ind.stats.damage * (1 + THREAT.dmg * t)).toFixed(4);
    ind.taken = +((ind.taken || 1) / (1 + THREAT.tough * t)).toFixed(4);
    if (rnd() < THREAT.ability * t) { const a = ABIL[e.type] || 'regenerating'; if (!ind.abilities.includes(a)) ind.abilities.push(a); }
    fitBody(e);
  }
  if (e.gear) for (let s = 0; s < 4; s++) if (!e.gear.armor[s] && rnd() < THREAT.armor * t) {
    const mat = t > 1.5 && rnd() < 0.35 ? 'skycrystal' : 'iron', id = BY[mat + '_' + SLOTS[s]] ?? BY['iron_' + SLOTS[s]];
    if (id !== undefined) e.gear.armor[s] = { id, n: 1, dmg: 0 };
  }
  if (t > 1 && e.fx && rnd() < THREAT.magic * t) e.fx.add(rnd() < 0.5 ? 'ward' : 'swift', 1, 900000);
  return e;
}
function threatAt(g, e) {
  let danger = 1; try { danger = dangerAt(g, e.pos.x, e.pos.y, e.pos.z); } catch (err) { /* no generator */ }
  let dark = 0; try { dark = g.aura?.at?.(e.pos.x, e.pos.y + 1, e.pos.z)?.dark || 0; } catch (err) { /* no field */ }
  const bed = g.player?.spawn?.bed; let good = 0, d = Infinity;
  if (Array.isArray(bed)) { d = Math.hypot(e.pos.x - bed[0], e.pos.z - bed[2]); if (d < HOME.r * THREAT.homeR) try { good = homeEnergy(g.aura?.at?.(bed[0] + 0.5, bed[1] + 1, bed[2] + 0.5)).good; } catch (err) { good = 0; } }
  return threatOf(danger, dark, good, d);
}
system({
  name: 'danger_scaling',
  tick(g) {
    if ((g.ticks | 0) % 10 !== 5 || !g.entities?.list) return;
    for (const e of g.entities.list) {
      if (e.thr !== undefined || e.dead || !e.def?.hostile || e.def.boss || e.tamed) continue;
      if (!e.ind && (e.thrWait = (e.thrWait || 0) + 1) < 5) continue;   // after its individual roll (src/mobs/individual.js)
      empower(e, threatAt(g, e));
    }
  },
});
