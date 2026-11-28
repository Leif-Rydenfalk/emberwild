// Attraction (Leif 2026-11-28): the more a player lives, builds and engages in a place, the more life comes to it:
// wanderers settle near them (the villagers' survivors, who found hamlets that build real houses, farms, wells and
// paths: src/villagers), wild wolves come wanting to be tamed, animals wander in. Engagement is the inhabited time
// of the area (src/inhabited.js, the classic regional difficulty clock) round the player's home. Bounded, gradual:
// one roll every ATTRACT.every ticks by day, a cap of each kind near the home, nothing in the first day lived there.
import { system, SERVICES, HOOKS } from '../../../registry.js';
import { inhabitedAt } from '../../../inhabited.js';
import { BLOCKS } from '../../../blocks.js';

export const ATTRACT = { every: 1200, full: 24000 * 10, builtFull: 800, keptFull: 8, min: 0.1, r: 64, spawnR: [24, 40], wolves: 2, animals: 6, chance: 0.25,
  kinds: ['woolback', 'cluckling', 'snoutling', 'lowhorn', 'burrowkit'] };
// engagement 0..1: time lived round here (10 game days of it is full) and what the player built there (blocks
// placed, valuable ones counting more, crops and saplings planted) and the animals they keep; either alone can
// fill it, together they fill it sooner: 1 - (1 - time) (1 - built) (1 - kept)
export const engagementOf = (ticks, built = 0, kept = 0) => {
  const t = Math.max(0, Math.min(1, (ticks || 0) / ATTRACT.full)), b = Math.max(0, Math.min(1, built / ATTRACT.builtFull)), k = Math.max(0, Math.min(1, kept / ATTRACT.keptFull));
  return +(1 - (1 - t) * (1 - b) * (1 - k)).toFixed(4);
};
// placed-block score per 32-block cell (saved with the world)
const BUILT = new Map();
const cellKey = (dim, x, z) => dim + ':' + (Math.floor(x) >> 5) + ',' + (Math.floor(z) >> 5);
const VALUABLE = /^(gold_block|iron_block|diamond_block|skycrystal_block|emerald_block|lapis_block|enchanting_table|beacon|bookshelf|lantern|old_lantern|anvil|brewing_stand|jukebox|banner)/;
const PLANTED = /sapling|seeds|crop|wheat|carrot|potato|beetroot|melon_stem|pumpkin_stem|berry|flower|farmland/;
export function blockWorth(name) { return VALUABLE.test(name || '') ? 5 : PLANTED.test(name || '') ? 1.5 : 1; }
export function noteBuilt(dim, x, z, name) { const k = cellKey(dim, x, z); BUILT.set(k, Math.min(ATTRACT.builtFull * 4, (BUILT.get(k) || 0) + blockWorth(name))); }
export function builtNear(dim, x, z, r = 48) { let s = 0; for (let dx = -r; dx <= r; dx += 32) for (let dz = -r; dz <= r; dz += 32) s += BUILT.get(cellKey(dim, x + dx, z + dz)) || 0; return s; }
export function engagementAt(g, x, z) {
  let t = 0; const dim = g.world?.dim | 0;
  try { for (const [dx, dz] of [[0, 0], [16, 0], [-16, 0], [0, 16], [0, -16]]) t = Math.max(t, inhabitedAt(dim, x + dx, z + dz)); } catch (e) { t = 0; }
  let kept = 0; for (const e of g.entities?.list || []) if (!e.dead && (e.tamed || e.owner || e.bred || e.leashed) && Math.hypot(e.pos.x - x, e.pos.z - z) < 48) kept++;
  return engagementOf(t, builtNear(dim, x, z), kept);
}
HOOKS.place.push((g, o) => { try { if (o && Number.isFinite(o.x) && g.player?.mode !== 'creative') noteBuilt(g.world?.dim | 0, o.x, o.z, BLOCKS[o.place]?.name); } catch (e) { /* never block a placement */ } return undefined; });
SERVICES.engagementAt = engagementAt;   // read by src/villagers (settlers come to a lived-in home)
// what comes this roll: 'wolf' | 'animal' | null (pure: counts of each kind near the home, the roll)
export function attractRoll(eng, near, rand = Math.random) {
  if (eng < ATTRACT.min || rand() >= ATTRACT.chance * eng) return null;
  if (near.wolves < ATTRACT.wolves && rand() < 0.35) return 'wolf';
  return near.animals < ATTRACT.animals ? 'animal' : null;
}
function groundSpot(g, x0, z0, y0) {
  const w = g.world;
  for (let k = 0; k < 8; k++) {
    const a = Math.random() * 6.283, r = ATTRACT.spawnR[0] + Math.random() * (ATTRACT.spawnR[1] - ATTRACT.spawnR[0]);
    const x = Math.floor(x0 + Math.cos(a) * r), z = Math.floor(z0 + Math.sin(a) * r);
    if (w.loadedAt && !w.loadedAt(x, z)) continue;
    const y = w.top?.(x, z, y0 + 20); if (!(y > -Infinity) || Math.abs(y - y0) > 12) continue;
    const b = BLOCKS[w.get(x, y, z)]; if (!b?.solid || b.liquid || w.get(x, y + 1, z) !== 0 || w.get(x, y + 2, z) !== 0) continue;
    return [x + 0.5, y + 1, z + 0.5];
  }
  return null;
}
system({
  name: 'attraction',
  save() { return { built: [...BUILT].slice(-4000) }; },
  load(o) { BUILT.clear(); for (const [k, v] of o?.built || []) BUILT.set(k, v); },
  tick(g) {
    if ((g.ticks | 0) % ATTRACT.every !== 77 || !g.entities?.list || (g.world?.dim | 0) !== 0) return;
    const p = g.player, bed = p?.spawn?.bed; if (!Array.isArray(bed) || (g.daylight ?? 1) < 0.5) return;
    if (g.rules?.doMobSpawning === false || Math.hypot(p.pos.x - bed[0], p.pos.z - bed[2]) > ATTRACT.r) return;
    const eng = engagementAt(g, bed[0], bed[2]);
    const near = { wolves: 0, animals: 0 };
    for (const e of g.entities.list) { if (e.dead || Math.hypot(e.pos.x - bed[0], e.pos.z - bed[2]) > ATTRACT.r) continue; if (e.type === 'greymaw' && !e.tamed) near.wolves++; else if (ATTRACT.kinds.includes(e.type)) near.animals++; }
    const what = attractRoll(eng, near); if (!what) return;
    const at = groundSpot(g, bed[0], bed[2], bed[1]); if (!at) return;
    if (what === 'wolf') { const e = g.entities.spawn('greymaw', ...at); if (e) { e.seeksOwner = true; e.attracted = true; } }
    else { const k = ATTRACT.kinds[Math.floor(Math.random() * ATTRACT.kinds.length)], e = g.entities.spawn(k, ...at); if (e) e.attracted = true; }
  },
});
