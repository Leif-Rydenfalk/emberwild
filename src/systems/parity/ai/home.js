// Home energy (Leif 2026-11-28): a good house rarely draws monsters (its good energy fights them off), an evil
// house makes the monsters your side. Bounded and local to the player's home (the bed they sleep in):
//   good  hostile spawns within HOME.r of the bed are cut by up to HOME.maxCut (HOOKS.spawnMul), raids too
//         (src/raids.js homeGuard)
//   evil  hostiles within HOME.r of the bed, or following the owner near it, stay neutral to the owner
//         (e.allied: entities.js skips them as attackers) until the owner hits one (it then fights back)
// The field is read from game.aura (src/magic/field.js: good / dark 0..1). Pure helpers plus one small system.
import { system, HOOKS } from '../../../registry.js';

export const HOME = { r: 40, maxCut: 0.8, evilMin: 0.35, goodMin: 0.2, every: 10, provoked: 600 };
// the home's energy: { good, evil } 0..1 from the field at the bed (net of each other)
export function homeEnergy(f) {
  if (!f) return { good: 0, evil: 0 };
  const g = f.good || 0, d = f.dark || 0;
  return { good: Math.max(0, g - d), evil: Math.max(0, d - g) };
}
// spawn multiplier for a monster at distance `dist` from a home of this energy (1 = classic)
export function homeSpawnMul(en, dist) {
  if (!en || en.good < HOME.goodMin || dist > HOME.r) return 1;
  const near = 1 - Math.max(0, dist - HOME.r * 0.5) / (HOME.r * 0.5);   // full in the inner half, fading out
  return 1 - HOME.maxCut * Math.min(1, en.good) * near;
}
export const evilHome = en => !!en && en.evil >= HOME.evilMin;

const C = { at: -1, bed: null, en: { good: 0, evil: 0 } };
function energyOf(g) {
  const bed = g.player?.spawn?.bed;
  if (!Array.isArray(bed) || g.world?.dim !== 0) { C.bed = null; C.en = { good: 0, evil: 0 }; return C; }
  if (C.at !== (g.ticks | 0) - ((g.ticks | 0) % 200) || C.bed !== bed) {
    C.at = (g.ticks | 0) - ((g.ticks | 0) % 200); C.bed = bed;
    try { C.en = homeEnergy(g.aura?.at?.(bed[0] + 0.5, bed[1] + 1, bed[2] + 0.5)); } catch (e) { C.en = { good: 0, evil: 0 }; }
  }
  return C;
}
HOOKS.spawnMul.push((g, x, y, z) => {
  const c = energyOf(g); if (!c.bed) return 1;
  return homeSpawnMul(c.en, Math.hypot(x - c.bed[0], z - c.bed[2]));
});
system({
  name: 'home_energy',
  tick(g) {
    if ((g.ticks | 0) % HOME.every !== 0 || !g.entities?.list) return;
    const c = energyOf(g), p = g.player;
    const on = c.bed && evilHome(c.en);
    const pNear = on && Math.hypot(p.pos.x - c.bed[0], p.pos.z - c.bed[2]) < HOME.r;
    for (const e of g.entities.list) {
      if (!e.def?.hostile || e.dead) continue;
      if (!on || e.def.boss || e.raid) { if (e.allied) e.allied = 0; continue; }
      const provoked = e.playerHitAt !== undefined && (g.ticks | 0) - e.playerHitAt < HOME.provoked;
      const inHome = Math.hypot(e.pos.x - c.bed[0], e.pos.z - c.bed[2]) < HOME.r;
      if (provoked && e.allied) e.mem = { x: p.pos.x, y: p.pos.y, z: p.pos.z, t: g.ticks | 0 };   // struck: it turns on you (revenge, classic)
      e.allied = !provoked && (inHome || pNear) ? (g.ticks | 0) + HOME.every * 2 : 0;
    }
  },
});
// entities.js asks this before a hostile targets the player
export const alliedNow = (e, g) => !!e.allied && e.allied > (g.ticks | 0);
