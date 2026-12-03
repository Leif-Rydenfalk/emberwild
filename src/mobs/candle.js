// The Corpse Candle: on some quiet nights a small pale flame stands out in the dark and waits. Walk to it and it goes
// on a little way, waits again, and so leads to a place where it stops. Speak to it there (use): it goes out and leaves
// what was under it. It never hurts anyone and never leads over a drop or into water: the whole way is walked over in
// thought before it appears. Strike it, leave it far behind or let the night end and it is gone. One in a night at
// most. One look every five seconds; while it burns, one small entity.
import { MOBS } from '../entities.js';
import { AI, system } from '../registry.js';
import { BY_NAME as B, BLOCKS } from '../blocks.js';
import { hash3 } from '../noise.js';
import { W } from '../weather.js';
import { biped } from './hostile.js';
import { vanish } from './death.js';
import { nightOf } from '../systems/rarenights.js';
import { walksOn } from './procession.js';
import { MOB_VOICES } from '../audio/voices.js';

export const CANDLE = { chance: 1 / 5, first: 1, from: 13500, to: 21500, near: 11, step: 2, way: 34, climb: 2, wait: 7, lost: 40, life: 3600, pace: 0.008 };
export const STOPS = [
  '"Here. I set it down here and did not come back."',
  '"This is where the light was needed. It is a little late."',
  '"Someone walked behind me once all the way. You are the second."',
  '"Dig no deeper. What I owed is above the ground."',
];
export const burnsOn = (seed, day) => day >= CANDLE.first && !nightOf(seed, day) && !walksOn(seed, day) && hash3(day | 0, 613, 17, seed | 0) < CANDLE.chance;

// only the flame: a biped's head, floating
const model = () => { const m = biped({ skin: '#d8f6ff', shirt: '#d8f6ff', pants: '#d8f6ff', eye: '#d8f6ff', glow: true, s: 0.45 }); for (const c of m.root.children) if (c !== m.head) c.visible = false; return m; };
MOBS.corpse_candle = { display: 'Corpse Candle', w: 0.3, h: 0.6, health: 4, speed: 0.1, xp: 0, drops: [], dims: [0], fly: true, ai: 'candle', death: 'dissolve', model, onInteract: take };
Object.assign(MOB_VOICES, { corpse_candle: ['wisp', 1.9] });

// the way it would lead from (x, y, z) along (hx, hz): the points, or null where there is a drop, a wall or water
export function wayFrom(w, x, y, z, hx, hz) {
  const out = [];
  let prev = y;
  for (let d = 0; d <= CANDLE.way; d += CANDLE.step) {
    const px = x + hx * d, pz = z + hz * d, bx = Math.floor(px), bz = Math.floor(pz);
    const top = w.top(bx, bz, prev + 8);
    if (!(top > 0) || Math.abs(top - prev) > (d ? CANDLE.climb : 16)) return null;
    if (BLOCKS[Math.max(0, w.get(bx, top, bz))]?.liquid || BLOCKS[Math.max(0, w.get(bx, top + 1, bz))]?.liquid) return null;
    out.push([px, top, pz]); prev = top;
  }
  return out;
}
export function take({ game: g, ent: e }) {
  if (e.dead) return;
  if (!e.ai.arrived) { g.ui?.toast?.('The flame leans away from your hand. It has not got there yet.'); return; }
  g.ui?.toast?.(STOPS[(e.skin >>> 0) % STOPS.length], 'lore');
  g.entities?.dropItem?.(B.lumen_shard, 2, e.pos.x, e.pos.y, e.pos.z);
  g.entities?.dropItem?.(B.gold_ingot, 1, e.pos.x, e.pos.y, e.pos.z);
  g.particles?.burst?.(e.pos.x, e.pos.y + 0.3, e.pos.z, 0xd8f6ff, 18, 0.06);
  vanish(g.entities, e);
}
AI.candle = (E, e, c) => {
  const g = c.game, ai = e.ai, t = g.time | 0, still = { mx: 0, mz: 0 };
  ai.age = (ai.age || 0) + 1;
  if (!ai.way || ai.age > CANDLE.life || e.hurt > 0 || c.dist > CANDLE.lost || t < CANDLE.from - 600 || t > CANDLE.to + 1200) { vanish(E, e); return still; }
  const to = ai.way[ai.i];
  const dx = to[0] - e.pos.x, dz = to[2] - e.pos.z, d = Math.hypot(dx, dz);
  e.vel.y += Math.max(-0.015, Math.min(0.015, (to[1] + 2.1 + Math.sin(ai.age * 0.07) * 0.2 - e.pos.y) * 0.015));
  if (d < 0.8) {
    if (ai.i < ai.way.length - 1) { if (c.dist < CANDLE.wait) ai.i++; }
    else ai.arrived = true;
  } else if (c.dist < CANDLE.wait + 2 || ai.i > 0 && d < CANDLE.step) { e.vel.x += dx / d * CANDLE.pace; e.vel.z += dz / d * CANDLE.pace; }
  e.vel.multiplyScalar?.(0.9);
  if (ai.age % 12 === 0) g.particles?.glints?.(e.pos.x, e.pos.y + 0.2, e.pos.z, 0xbfeaff, 1, 0.25);
  return still;
};
AI.candle.paritySafe = true;
export const AI_step = AI.candle;

// set one down near the player where a whole way lies open -> the entity or null
export function lightCandle(g, rng = Math.random) {
  const E = g.entities, w = g.world, p = g.player?.pos;
  if (!E?.spawn || !w?.top || !p || (E.list || []).some(e => e.type === 'corpse_candle' && !e.dead)) return null;
  for (let tries = 0; tries < 6; tries++) {
    const a = rng() * Math.PI * 2, hx = Math.sin(a), hz = Math.cos(a);
    const way = wayFrom(w, p.x + hx * CANDLE.near, p.y, p.z + hz * CANDLE.near, hx, hz);
    if (!way) continue;
    const e = E.spawn('corpse_candle', way[0][0], way[0][1] + 2.1, way[0][2]); if (!e) return null;
    Object.assign(e.ai, { way, i: 0, arrived: false });
    return e;
  }
  return null;
}
let done = -1;
export function tickCandle(g, day = W.day, rng = Math.random) {
  const t = g.time | 0, p = g.player?.pos;
  if (done === day || t < CANDLE.from || t >= CANDLE.to || (g.world?.dim | 0) !== 0 || g.rules?.rareNights === false || !p) return null;
  if (!burnsOn((g.gen?.seed ?? g.seed ?? 0) | 0, day)) return null;
  if (g.world.skyExposed && !g.world.skyExposed(Math.floor(p.x), Math.floor(p.y) + 1, Math.floor(p.z))) return null;
  const e = lightCandle(g, rng); if (!e) return null;
  done = day;
  g.audio?.play?.('whisper');
  g.ui?.toast?.('A small pale flame stands in the dark. It seems to be waiting for you.', 'lore');
  return e;
}
export const corpseCandle = system({
  name: 'corpse_candle',
  tick(g) { if (g.ticks % 100 === 0) tickCandle(g); },
  save: () => ({ done }),
  load(o) { done = o?.done ?? -1; },
});
