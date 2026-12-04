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
import { biped, cube } from './hostile.js';
import { vanish } from './death.js';
import { nightOf } from '../systems/rarenights.js';
import { walksOn } from './procession.js';
import { MOB_VOICES } from '../audio/voices.js';

export const CANDLE = {
  chance: 1 / 5, first: 1, from: 13500, to: 21500,
  near: 11, step: 2, way: 34, climb: 1, drop: 2,
  wait: 7, hurry: 4.5, lost: 40, life: 3600,
  pace: 0.016, fastPace: 0.03, damp: 0.86,
  hover: 1.75, stopHover: 1.45,
};
export const STOPS = [
  '"Here. I set it down here and did not come back."',
  '"This is where the light was needed. It is a little late."',
  '"Someone walked behind me once all the way. You are the second."',
  '"Dig no deeper. What I owed is above the ground."',
];
export const burnsOn = (seed, day) => day >= CANDLE.first && !nightOf(seed, day) && !walksOn(seed, day) && hash3(day | 0, 613, 17, seed | 0) < CANDLE.chance;

// only the flame: a pale glowing head centered inside the hitbox (w: 0.75, h: 0.85) so aiming at the flame hits its AABB
const FLAME_SCALE = 0.5;
const FLAME_W = 0.75;
const FLAME_H = 0.85;
const model = () => {
  const m = biped({ skin: '#d8f6ff', shirt: '#d8f6ff', pants: '#d8f6ff', eye: '#d8f6ff', glow: true, s: FLAME_SCALE });
  for (const c of m.root.children) if (c !== m.head) c.visible = false;
  // biped places head at local y=1.5 with an 8/16 cube centered at +0.25; shift head so the flame sits dead-center in [0, h]
  m.head.position.set(0, (FLAME_H / 2) / FLAME_SCALE - 0.25, 0);
  m.head.traverse?.(o => { if (o.material) for (const mm of [].concat(o.material)) mm.emissiveIntensity = 1.15; });
  const core = cube(4, 5, 4, '#ffffff', true); core.position.set(0, 4.2 / 16, 0);
  const halo = cube(11, 11, 11, '#9ce8ff', true, 0.24); halo.position.set(0, 4 / 16, 0);
  m.head.add(core); m.head.add(halo);
  return m;
};
MOBS.corpse_candle = {
  display: 'Corpse Candle', w: FLAME_W, h: FLAME_H, health: 4, speed: 0.1, xp: 0, drops: [],
  dims: [0], fly: true, ethereal: true, ai: 'candle', death: 'dissolve', model, onInteract: take,
};
Object.assign(MOB_VOICES, { corpse_candle: ['wisp', 1.9] });

const HAZARDS = new Set([
  'lava', 'fire', 'soul_fire', 'ember_fire', 'cactus', 'magma_rock',
  'berry_bush', 'bramble', 'campfire', 'dripstone_spike', 'silk_web',
  'cobweb', 'black_thorns', 'thin_ice',
]);
function isHazard(b) {
  if (b < 0) return true;
  if (b === 0) return false;
  const d = BLOCKS[b];
  return !!d && !!(d.liquid || d.damage || HAZARDS.has(d.name) || d.fluid === 'lava');
}
function isBadFloor(b) {
  if (b < 0) return true;
  if (b === 0) return false;
  const d = BLOCKS[b];
  if (!d) return false;
  if (isHazard(b)) return true;
  return /leaves|fence|_wall$|trapdoor|door|pane|bars/.test(d.name || '');
}
function isBlockedHead(b) {
  if (b < 0) return true;
  if (b === 0) return false;
  const d = BLOCKS[b];
  if (!d) return false;
  if (isHazard(b)) return true;
  if (!d.solid) return false;
  if (d.shape === 'boxes' && (d.boxes || []).length && d.boxes.every(q => q[4] <= 2)) return false;
  return true;
}

// walkable solid ground at column (bx, bz) within [-maxDrop, +maxRise] of prev, stepping under tree canopies, with 2 clear blocks above
export function groundAt(w, bx, bz, prev, maxRise = CANDLE.climb, maxDrop = CANDLE.drop) {
  if (!w?.top) return null;
  let top = w.top(bx, bz, Math.floor(prev) + maxRise);
  let guard = 0;
  while (top > 0 && w.get && /leaves/.test(BLOCKS[Math.max(0, w.get(bx, top, bz))]?.name || '') && guard++ < 6) {
    top = w.top(bx, bz, top - 1);
  }
  if (!(top > 0)) return null;
  if (top - prev > maxRise || prev - top > maxDrop) return null;
  if (w.get) {
    if (isBadFloor(w.get(bx, top, bz))) return null;
    if (isBlockedHead(w.get(bx, top + 1, bz)) || isBlockedHead(w.get(bx, top + 2, bz))) return null;
  }
  return top;
}

// safe step from (prevBx, prevBz, prev) to (bx, bz), guarding diagonal corner clips across chasms or walls
function stepTo(w, prevBx, prevBz, prev, bx, bz) {
  const next = groundAt(w, bx, bz, prev);
  if (next === null) return null;
  if (bx !== prevBx && bz !== prevBz) {
    if (groundAt(w, prevBx, bz, prev) === null || groundAt(w, bx, prevBz, prev) === null) return null;
  }
  return next;
}

// check 1-block orthogonal footing around the final stop so the player can reach it and drops never roll off a cliff or into water
function safeStop(w, bx, top, bz) {
  for (const [ox, oz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    if (groundAt(w, bx + ox, bz + oz, top, 2, 2) === null) return false;
  }
  return true;
}

const STEERS = [0, 0.35, -0.35, 0.7, -0.7];
// the way it would lead from (x, y, z) along (hx, hz): dense safe-stepped waypoints, gently curving around obstacles,
// or null where there is a drop, a wall, water or a hazard. opts: { len, startAt }
export function wayFrom(w, x, y, z, hx, hz, opts = null) {
  const hl = Math.hypot(hx, hz);
  if (!w?.top || !(hl > 1e-6)) return null;
  const bhx = hx / hl, bhz = hz / hl;
  const total = opts?.len ?? CANDLE.way;
  const startAt = opts?.startAt ?? 0;
  let cx = x, cz = z, bx = Math.floor(cx), bz = Math.floor(cz);
  let curY = groundAt(w, bx, bz, Math.floor(y), 2, 2);
  if (curY === null) return null;

  let chx = bhx, chz = bhz, turns = 0;
  const out = [];
  let nextEmit = startAt;
  const emit = (px, py, pz) => { out.push([px, py, pz]); };
  if (startAt <= 0) { emit(cx, curY, cz); nextEmit = CANDLE.step; }

  const probeStep = 0.5;
  const steps = Math.round(total / probeStep);
  for (let s = 1; s <= steps; s++) {
    let chosen = null;
    for (const off of STEERS) {
      const ca = Math.cos(off), sa = Math.sin(off);
      const nhx = chx * ca - chz * sa, nhz = chx * sa + chz * ca;
      // keep heading inside a forward cone so the flame never loops back toward the player
      if (nhx * bhx + nhz * bhz < 0.55) continue;
      // look 1.0 block (2 micro-steps) ahead on each steer so we do not enter 1-block dead ends
      const p1x = cx + nhx * probeStep, p1z = cz + nhz * probeStep;
      const b1x = Math.floor(p1x), b1z = Math.floor(p1z);
      const y1 = (b1x === bx && b1z === bz) ? curY : stepTo(w, bx, bz, curY, b1x, b1z);
      if (y1 === null) continue;
      if (s < steps) {
        const p2x = p1x + nhx * probeStep, p2z = p1z + nhz * probeStep;
        const b2x = Math.floor(p2x), b2z = Math.floor(p2z);
        const y2 = (b2x === b1x && b2z === b1z) ? y1 : stepTo(w, b1x, b1z, y1, b2x, b2z);
        if (y2 === null) continue;
      }
      chosen = { px: p1x, pz: p1z, bx: b1x, bz: b1z, y: y1, hx: nhx, hz: nhz, off };
      break;
    }
    if (!chosen) return null;
    if (chosen.off !== 0) turns++;
    cx = chosen.px; cz = chosen.pz; bx = chosen.bx; bz = chosen.bz; curY = chosen.y;
    // gently relax steered heading back toward the base direction when clear
    const rx = chosen.hx * 0.85 + bhx * 0.15, rz = chosen.hz * 0.85 + bhz * 0.15, rl = Math.hypot(rx, rz) || 1;
    chx = rx / rl; chz = rz / rl;

    const walked = s * probeStep;
    if (walked + 1e-6 >= nextEmit) {
      emit(cx, curY, cz);
      nextEmit = walked + CANDLE.step;
    }
  }
  const end = out[out.length - 1];
  if (!end || Math.hypot(end[0] - cx, end[2] - cz) > 0.25) emit(cx, curY, cz);
  const stop = out[out.length - 1];
  if (out.length < 2 || !safeStop(w, Math.floor(stop[0]), stop[1], Math.floor(stop[2]))) return null;
  if (Math.hypot(stop[0] - out[0][0], stop[2] - out[0][2]) < (total - startAt) * 0.65) return null;
  out.turns = turns;
  return out;
}

function arrive(g, e) {
  e.ai.arrived = true;
  g.audio?.play?.('whisper');
  g.particles?.burst?.(e.pos.x, e.pos.y + FLAME_H * 0.5, e.pos.z, 0xd8f6ff, 10, 0.04);
}
export function take({ game: g, ent: e }) {
  if (e.dead) return;
  if (!e.ai.arrived) {
    if (e.ai.way && e.ai.i < e.ai.way.length - 1) {
      e.ai.i = Math.min(e.ai.way.length - 1, e.ai.i + 1);
      e.ai.lean = 20;
    }
    g.particles?.burst?.(e.pos.x, e.pos.y + FLAME_H * 0.5, e.pos.z, 0xbfeaff, 6, 0.03);
    g.ui?.toast?.('The flame leans away from your hand. It has not got there yet.');
    return;
  }
  g.ui?.toast?.(STOPS[(e.skin >>> 0) % STOPS.length], 'lore');
  g.audio?.play?.('whisper');
  const stop = e.ai.way?.[e.ai.way.length - 1];
  const dx = stop ? stop[0] : e.pos.x, dy = stop ? stop[1] + 1.15 : e.pos.y, dz = stop ? stop[2] : e.pos.z;
  g.entities?.dropItem?.(B.lumen_shard, 2, dx, dy, dz);
  g.entities?.dropItem?.(B.gold_ingot, 1, dx, dy, dz);
  g.particles?.burst?.(e.pos.x, e.pos.y + FLAME_H * 0.5, e.pos.z, 0xd8f6ff, 18, 0.06);
  vanish(g.entities, e);
}
AI.candle = (E, e, c) => {
  const g = c.game, ai = e.ai, t = g.time | 0, still = { mx: 0, mz: 0 };
  ai.age = (ai.age || 0) + 1;
  if (!ai.way || !ai.way.length || ai.age > CANDLE.life || e.hurt > 0 || c.dist > CANDLE.lost || t < CANDLE.from - 600 || t > CANDLE.to + 1200) { vanish(E, e); return still; }
  const w = g.world, p = g.player?.pos;
  const dist = c.dist ?? (p ? Math.hypot(p.x - e.pos.x, p.y - e.pos.y, p.z - e.pos.z) : 0);
  const last = ai.way.length - 1;
  ai.i = Math.max(0, Math.min(last, ai.i | 0));

  // if the player walked ahead of the candle along its own path, advance cleanly so it keeps leading rather than stalling behind
  if (!ai.arrived && p && ai.i < last && dist < CANDLE.wait + 4) {
    const cur0 = ai.way[ai.i], nxt0 = ai.way[ai.i + 1];
    if (Math.hypot(p.x - nxt0[0], p.z - nxt0[2]) + 1 < Math.hypot(p.x - cur0[0], p.z - cur0[2])) ai.i++;
  }

  const to = ai.way[ai.i];
  const dx = to[0] - e.pos.x, dz = to[2] - e.pos.z, d = Math.hypot(dx, dz);
  const under = w?.top ? w.top(Math.floor(e.pos.x), Math.floor(e.pos.z), Math.floor(e.pos.y) + 1) : -1;
  const ground = under > 0 && Math.abs(under - to[1]) <= 3 ? Math.max(to[1], under) : to[1];
  const bob = ai.arrived ? Math.sin(ai.age * 0.05) * 0.08 : Math.sin(ai.age * 0.07) * 0.14;
  const wantY = ground + (ai.arrived ? CANDLE.stopHover : CANDLE.hover) + bob;
  e.vel.y += Math.max(-0.03, Math.min(0.03, (wantY - e.pos.y) * 0.04));

  let moving = false;
  if (d < 0.85) {
    if (ai.i < last) {
      if (dist < CANDLE.wait) {
        const nxt = ai.way[ai.i + 1];
        if (!w?.top || groundAt(w, Math.floor(nxt[0]), Math.floor(nxt[2]), to[1], CANDLE.climb + 1, CANDLE.drop + 1) !== null) {
          ai.i++;
        } else if (ai.i >= 3) {
          ai.way = ai.way.slice(0, ai.i + 1);
          arrive(g, e);
        } else {
          vanish(E, e);
          return still;
        }
      }
    } else if (!ai.arrived) {
      arrive(g, e);
    }
    if (ai.arrived && d > 0.05) { e.vel.x += dx * 0.02; e.vel.z += dz * 0.02; }
  } else if (!ai.arrived && (dist < CANDLE.wait + 2 || (ai.i > 0 && d < CANDLE.step + 0.5) || ai.lean > 0)) {
    const pace = (dist < CANDLE.hurry || ai.lean > 0) ? CANDLE.fastPace : CANDLE.pace;
    e.vel.x += dx / d * pace;
    e.vel.z += dz / d * pace;
    moving = true;
  } else if (ai.arrived && d > 0.1) {
    e.vel.x += dx / d * 0.012;
    e.vel.z += dz / d * 0.012;
  }

  if (ai.lean > 0) ai.lean--;

  if (moving) {
    const moved = Math.hypot(e.pos.x - (ai.lx ?? e.pos.x), e.pos.z - (ai.lz ?? e.pos.z));
    ai.stuck = moved < 0.015 ? (ai.stuck || 0) + 1 : 0;
    if (ai.stuck > 12) e.vel.y += 0.04;
    if (ai.stuck > 30) { e.pos.x += dx / d * 0.35; e.pos.z += dz / d * 0.35; e.pos.y = Math.max(e.pos.y, wantY); ai.stuck = 0; }
  } else ai.stuck = 0;
  ai.lx = e.pos.x; ai.lz = e.pos.z;

  e.vel.x *= CANDLE.damp; e.vel.y *= CANDLE.damp; e.vel.z *= CANDLE.damp;
  if (ai.arrived) {
    if (ai.age % 10 === 0) g.particles?.glints?.(to[0], to[1] + 1.08, to[2], 0xbfeaff, 1, 0.22);
    if (ai.age % 18 === 0) g.particles?.glints?.(e.pos.x, e.pos.y + FLAME_H * 0.5, e.pos.z, 0xd8f6ff, 1, 0.18);
  } else if (ai.age % (moving ? 7 : 14) === 0) {
    g.particles?.glints?.(e.pos.x, e.pos.y + FLAME_H * 0.5, e.pos.z, 0xbfeaff, 1, 0.25);
  }
  return still;
};
AI.candle.paritySafe = true;
AI.candle.parityBody = true;
export const AI_step = AI.candle;

// set one down near the player where a whole safe way from the player's feet to the stop lies open -> the entity or null
export function lightCandle(g, rng = Math.random) {
  const E = g.entities, w = g.world, p = g.player?.pos;
  if (!E?.spawn || !w?.top || !p || (E.list || []).some(e => e.type === 'corpse_candle' && !e.dead)) return null;
  const pGround = groundAt(w, Math.floor(p.x), Math.floor(p.z), Math.floor(p.y), 2, 2);
  if (pGround === null) return null;

  const hasYaw = typeof g.player?.yaw === 'number';
  const fx = hasYaw ? -Math.sin(g.player.yaw) : 0, fz = hasYaw ? -Math.cos(g.player.yaw) : 0;
  const baseA = hasYaw ? Math.atan2(fx, fz) + (rng() - 0.5) * 0.7 : rng() * Math.PI * 2;
  const offsets = [0, 0.45, -0.45, 0.9, -0.9, 1.45, -1.45, 2.0, -2.0, 2.6, -2.6, Math.PI];

  let bestWay = null, bestScore = -Infinity;
  for (const off of offsets) {
    const a = baseA + off, hx = Math.sin(a), hz = Math.cos(a);
    const way = wayFrom(w, p.x, pGround, p.z, hx, hz, { startAt: CANDLE.near, len: CANDLE.near + CANDLE.way });
    if (!way) continue;
    const stop = way[way.length - 1], sbx = Math.floor(stop[0]), sbz = Math.floor(stop[2]);
    let score = -(way.turns || 0) * 0.1;
    if (w.blockLightAt) score -= (w.blockLightAt(sbx, stop[1] + 1, sbz) ?? 0) * 2;
    if (w.skyExposed) score += w.skyExposed(sbx, stop[1] + 1, sbz) ? 3 : -2;
    if (hasYaw) score += (hx * fx + hz * fz) * 2.5;
    if (score > bestScore) { bestScore = score; bestWay = way; }
  }
  if (!bestWay) return null;
  const e = E.spawn('corpse_candle', bestWay[0][0], bestWay[0][1] + CANDLE.hover, bestWay[0][2]);
  if (!e) return null;
  Object.assign(e.ai, { way: bestWay, i: 0, arrived: false, stuck: 0, lean: 0, lx: bestWay[0][0], lz: bestWay[0][2] });
  return e;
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
