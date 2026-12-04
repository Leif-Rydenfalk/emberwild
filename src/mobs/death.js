// Death: bodies, not explosions (Leif 2026-12-01: "mobs just exploding when you kill them doesn't make much sense
// visually: we need a better death animation system and a loot system that makes sense"; README "Horror monsters" 4).
// Every mob dies by its body type, the loot spills where the body comes to rest, and something that vanishes or
// burns off by day leaves nothing.
//   styles      collapse (flesh: tip over, slump, sink), crumble (bone and stone: the parts drop apart), burn (chars,
//               shrinks, smoke and embers), dissolve (void and spirits: thins to see-through, rises, breaks into motes)
//   styleOf     def.death, else inferred from the body (and 'burn' for anything that dies on fire)
//   rollLoot    def.loot(e, ctx) when a mob has its own rule (the voidling family, the Nightfiend, ghosts), else the
//               drops table [id, min, max, chance, extra?] (extra: { pr } item properties: rotten flesh)
//   restPoint   where the torso lies after the fall (the loot spills there, never inside a wall)
//   deathTick   the per-tick part on the game side: particles by style, the loot at the right moment
//   vanish      a mob leaves without dying (daylight on a Nightfiend, a voidling with no dark to go to): no loot
// The pose itself is drawn by src/mobs/art/death.js (art models) and entities.js render (the old box models).
// Pure apart from the game object it is handed; node tests drive it with fakes.
import { BLOCKS } from '../blocks.js';

export const STYLES = ['collapse', 'crumble', 'burn', 'dissolve'];
// how long the body stays (ticks) and when its loot spills (the body has landed)
export const DEATH_TICKS = { collapse: 28, crumble: 30, burn: 32, dissolve: 34, vanish: 30 };
export const LOOT_AT = { collapse: 8, crumble: 7, burn: 16, dissolve: 20 };

const SPIRIT = /void|wisp|ghost|spirit|shade|wraith|phantom|specter|watcher|gaunt|rift|gale|lampwraith/;
const BONY = /skeleton|bone|archer|golem|mite|sentinel|stone|warden_of|bellward|shell|husk_knight|cinder_skel/;
// the body type a mob dies by
export function styleOf(def = {}, e = null) {
  if (e && e.burn > 0 && !def.fireproof && def.death !== 'dissolve') return 'burn';
  if (def.death && STYLES.includes(def.death)) return def.death;
  const t = String(def.id || def.type || e?.type || def.display || '').toLowerCase();
  if (def.teleports || def.ai === 'wisp' || def.ai === 'gale' || SPIRIT.test(t)) return 'dissolve';
  if (def.fireproof && (def.dims || []).includes(1) && !BONY.test(t)) return 'burn';
  if (BONY.test(t)) return 'crumble';
  return 'collapse';
}

// ---------------------------------------------------------------- loot
// ctx: { difficulty, looting, rng, game }. A drop row: [id, min, max, chance, extra]; the classic count and Looting
// rule (count + round(looting x U), chance + 1% a level) from enchant.js mobDropCount, passed in as dropCount.
export function rollLoot(def, e, ctx, dropCount) {
  const out = [];
  if (!def) return out;
  if (typeof def.loot === 'function') {
    for (const r of def.loot(e, ctx) || []) if (r && r[0] !== undefined && r[0] !== null && r[1] > 0) out.push([r[0], r[1] | 0, r[2]]);
    return out;
  }
  for (const row of def.drops || []) {
    const [id, a, b, ch, extra] = row; if (id === undefined || id === null) continue;
    const n = dropCount(a, b, ch, ctx.looting || 0, ctx.rng);
    if (n > 0) out.push([id, n, extra ? clone(extra) : undefined]);
  }
  return out;
}
const clone = (x) => JSON.parse(JSON.stringify(x));
// classic difficulty as a number: easy 0, normal 1, hard 2
export const diffRank = (d) => (d === 'hard' ? 2 : d === 'easy' || d === 'peaceful' ? 0 : 1);

// where the torso comes to rest after the fall: a collapse tips the body over sideways (root roll +90 deg: the head
// ends at the mob's local -x), so the middle of the body lies half its height out that way. Never inside a block.
export function restPoint(e, world, style = 'collapse') {
  const h = e.h || e.def?.h || 1.8, yaw = e.ryaw ?? e.yaw ?? 0;
  const out = { x: e.pos.x, y: e.pos.y + 0.3, z: e.pos.z };
  if (style === 'collapse' || style === 'crumble') {
    const r = Math.min(1.6, h * 0.45);
    const x = e.pos.x - Math.cos(yaw) * r, z = e.pos.z + Math.sin(yaw) * r;
    const solid = (x, y, z) => { const b = world?.get?.(Math.floor(x), Math.floor(y), Math.floor(z)); return b > 0 && !!BLOCKS[b]?.solid; };
    if (!solid(x, e.pos.y + 0.3, z)) { out.x = x; out.z = z; }
  } else if (style === 'dissolve') out.y = e.pos.y + Math.min(1.4, h * 0.45);
  return out;
}

// ---------------------------------------------------------------- the game side
// called by entities.js kill(): the style, the loot (rolled now, spilled later), the time the body stays
export function beginDeath(E, e, loot, xp) {
  const st = e.vanishing ? 'vanish' : styleOf(e.def, e);
  e.deathStyle = st; e.deathT = DEATH_TICKS[st] || 28;
  e.deathLoot = loot || []; e.deathXp = xp || 0;
  if (e.model) e.model.deathStyle = st;
  return st;
}
// a mob leaves without dying: no loot, no experience (how: 'burn' burns off in daylight, 'fade' thins away)
export function vanish(E, e, how = 'fade') {
  if (e.dead) return false;
  e.vanishing = how; e.health = 0; e.dead = 1; e.deathLoot = []; e.deathXp = 0;
  e.deathStyle = how === 'burn' ? 'burn' : 'dissolve'; e.deathT = DEATH_TICKS.vanish;
  if (e.model) e.model.deathStyle = e.deathStyle;
  E.game?.events?.emit?.('vanish', e);
  return true;
}
const BONE = 0xd8d0b8, STONE = 0x8a8a90, ASH = 0x3a3634, EMBER = 0xff7a28;
// one tick of a dying body (entities.js tick, while e.dead counts up): particles and the loot spill
export function deathTick(E, e) {
  const g = E.game, P = g?.particles, st = e.deathStyle || 'collapse', d = e.dead | 0, h = e.h || 1.8, w = e.w || 0.6;
  const rx = () => e.pos.x + (Math.random() - 0.5) * w, rz = () => e.pos.z + (Math.random() - 0.5) * w, ry = (k = 1) => e.pos.y + Math.random() * h * k;
  if (P) {
    if (st === 'collapse') { if (d === 8) for (let k = 0; k < 6; k++) P.emit?.({ x: rx(), y: e.pos.y + 0.1, z: rz(), vx: (Math.random() - 0.5) * 0.05, vy: 0.02, vz: (Math.random() - 0.5) * 0.05, c: 0x8a7a64, life: 0.9, size: 0.08, spr: 7, grav: 0.05, drag: 2 }); }
    else if (st === 'crumble') {
      const t = String(e.type || ''), c = /golem|stone|mite|sentinel|bellward/.test(t) ? STONE : BONE;
      if (d >= 6 && d <= 14 && d % 2 === 0) for (let k = 0; k < 3; k++) P.emit?.({ x: rx(), y: ry(0.6), z: rz(), vx: (Math.random() - 0.5) * 0.08, vy: 0.05, vz: (Math.random() - 0.5) * 0.08, c, life: 0.8, size: 0.06, spr: 0, grav: 0.9, nofade: true, shrink: true });
      if (d === 12) for (let k = 0; k < 5; k++) P.emit?.({ x: rx(), y: e.pos.y + 0.1, z: rz(), vx: (Math.random() - 0.5) * 0.04, vy: 0.015, vz: (Math.random() - 0.5) * 0.04, c: 0x9a948a, life: 1.1, size: 0.09, spr: 7, grav: 0.04, drag: 2 });
    } else if (st === 'burn') {
      if (d % 2 === 0) { P.smoke?.(rx(), ry(0.8), rz(), 0.6 + Math.random() * 0.4, 0.7); P.ember?.(rx(), ry(0.7), rz(), EMBER); }
      if (d < 18 && d % 3 === 0 && P.flame) P.flame(rx(), ry(0.6), rz(), 1, 0.8);
      if (d === 24) for (let k = 0; k < 8; k++) P.emit?.({ x: rx(), y: e.pos.y + 0.1, z: rz(), vx: (Math.random() - 0.5) * 0.03, vy: 0.01, vz: (Math.random() - 0.5) * 0.03, c: ASH, life: 1.6, size: 0.07, spr: 26, grav: 0.08, drag: 1.5 });
    } else if (st === 'dissolve') {
      const pale = /ghost|wisp|spirit|shade|candle/.test(String(e.type || ''));
      const c = pale ? 0xb8c8d0 : 0x2a1640;
      if (d >= 3 && d <= 28) for (let k = 0; k < 2; k++) {
        const i = P.emit?.({ x: rx(), y: ry(), z: rz(), vx: (Math.random() - 0.5) * 0.01, vy: 0.012 + Math.random() * 0.012, vz: (Math.random() - 0.5) * 0.01, c, life: 1.4 + Math.random() * 0.8, size: 0.06 + Math.random() * 0.04, spr: pale ? 33 : 31, em: pale, grav: -0.02, drag: 1, swirl: 0.6, ox: e.pos.x, oz: e.pos.z, frames: pale ? 2 : 0 });
        if (i === undefined && P.gloom) P.gloom(rx(), ry(), rz(), 1);
      }
      if (!pale && d % 4 === 0 && P.emit) P.emit({ x: rx(), y: ry(), z: rz(), vx: 0, vy: 0.02, vz: 0, c: 0xb060ff, life: 0.7, size: 0.05, spr: 33, em: true, grav: -0.05, drag: 1, frames: 2 });
    }
  }
  // the loot spills where the body lies, once it has landed; the experience rises from it at the same moment
  const at = LOOT_AT[st] ?? 8;
  if (d === at && !e.lootDone) spill(E, e, st);
  if (d >= (e.deathT || 28) - 1 && !e.lootDone) spill(E, e, st);   // never lost (a short-lived body)
}
export function spill(E, e, st = e.deathStyle) {
  e.lootDone = true;
  const g = E.game, loot = e.deathLoot || [], rp = restPoint(e, g?.world, st);
  for (const [id, n, extra] of loot) {
    const dr = E.dropItem(id, n, rp.x + (Math.random() - 0.5) * 0.3, rp.y, rp.z + (Math.random() - 0.5) * 0.3, extra);
    if (dr?.vel) { dr.vel.x *= 0.35; dr.vel.z *= 0.35; dr.vel.y = st === 'dissolve' ? 0.02 : 0.08; }   // a soft spill, not a pop
  }
  if (e.deathXp > 0) { if (g?.scene && E.spawnXp) E.spawnXp(g, rp.x, rp.y + 0.2, rp.z, e.deathXp); else g?.player?.addXp?.(e.deathXp); }
  e.deathLoot = []; e.deathXp = 0;
}
