// Mob brains with classic goal priorities (float, panic, breed/tempt/follow parent, attack, flee, search, wander,
// look), perception (sight with line of sight, hearing footsteps and breaking blocks, memory of the last place
// seen, alerting kin), and movement through nav.js (paths, no walking off drops, turning rate, pace).
// AIs: passive (sheep/pig/chicken roles), zombie, skeleton, spider, creeper, enderman; a safety layer for every other
// AI keeps mobs off drops and out of fire. Far mobs think less often.
import { BLOCKS, BY_NAME as B } from '../../../blocks.js';
import { system, AI } from '../../../registry.js';
import { navigate, unsafeStep, NAV, resetBudget, cachedGet } from './nav.js';
import { MOBS } from '../../../entities.js';
import { hitFx } from '../../../effects.js';

export const BRAIN = { follow: { zombie: 35, skeleton: 16, spider: 16, creeper: 16, enderman: 64 }, hear: { step: 8, mine: 16 }, memory: 200, turn: 0.35, far: 48, farEvery: 4, alert: 16,
  skeleton: { range: 15, shootEvery: 40, strafeEvery: 20, strafeChance: 0.3 }, creeper: { swell: 3, cancel: 7, fuse: 30, cat: 6 }, spider: { leapMin: 2, leapMax: 4, leap: 0.4 },
  panic: [60, 100], wanderEvery: 120, dwell: [40, 160], tempt: 10, herd: 8, doorBreak: 240 };

// ---------------------------------------------------------------- perception
export function lineOfSight(g, a, b) {
  const get = cachedGet(g.world), dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z, l = Math.hypot(dx, dy, dz), n = Math.ceil(l / 0.4);
  for (let i = 1; i < n; i++) { const t = i / n, id = get(a.x + dx * t, a.y + dy * t, a.z + dz * t); if (id > 0 && BLOCKS[id]?.opaque && BLOCKS[id].solid) return false; }
  return true;
}
const eye = o => ({ x: o.pos.x, y: o.pos.y + (o.h || 1.8) * 0.85, z: o.pos.z });
// individuals (src/mobs/individual.js): traits, defects and abilities on e.ind
export const has = (e, k) => !!e?.ind && (e.ind.traits?.includes(k) || e.ind.defects?.includes(k) || e.ind.abilities?.includes(k));
export function sees(g, e, range) {
  const p = g.player; if (!p || p.dead || p.mode === 'creative' || p.mode === 'spectator') return false;
  const d = Math.hypot(p.pos.x - e.pos.x, p.pos.y - e.pos.y, p.pos.z - e.pos.z);
  range *= e.ind?.sight || 1;   // keen-eyed see further, half-blind less far
  if (d > range || (p.fx?.hidden?.() && d > 2.5)) return false;
  const now = g.ticks || 0, c = e.sight;   // classic sensing is cached: a fresh look every few ticks (staggered per mob)
  if (c && now - c.t < 4) return c.v;
  const v = lineOfSight(g, eye(e), { x: p.pos.x, y: p.pos.y + (p.eye || 1.6), z: p.pos.z });
  e.sight = { t: now, v }; return v;
}
const remember = (e, x, y, z, t) => { e.mem = { x, y, z, t }; };
export const NOISE = [];   // { x, y, z, r, t }
export function hear(g, x, y, z, r) { NOISE.push({ x, y, z, r, t: g.ticks || 0 }); if (NOISE.length > 32) NOISE.shift(); }
function heard(g, e) { const now = g.ticks || 0; for (let i = NOISE.length - 1; i >= 0; i--) { const s = NOISE[i]; if (now - s.t > 10) break; if (Math.hypot(s.x - e.pos.x, s.y - e.pos.y, s.z - e.pos.z) < s.r) return s; } return null; }
// a hurt mob calls its kin (classic zombies, wolves, pigmen): they come for the one who did it
export function alertKin(E, e, x, y, z, now) { for (const o of E.list) if (o !== e && !o.dead && o.type === e.type && Math.hypot(o.pos.x - e.pos.x, o.pos.z - e.pos.z) < BRAIN.alert) { remember(o, x, y, z, now); o.ai.angry = Math.max(o.ai.angry || 0, 400); } }

// ---------------------------------------------------------------- movement
function turnTo(e, mx, mz) { if (!mx && !mz) return; const want = Math.atan2(-mx, -mz); let d = want - (e.yaw || 0); d = Math.atan2(Math.sin(d), Math.cos(d)); e.yaw = (e.yaw || 0) + Math.max(-BRAIN.turn, Math.min(BRAIN.turn, d)); }
function go(c, e, tx, ty, tz, spd = 1) {
  e.ai.home ||= [e.pos.x, e.pos.y, e.pos.z];   // where it came from: it drifts back there once it gives up
  const r = navigate(c.game, e, tx, ty, tz);
  e.ai.spd = spd * (has(e, 'limp') ? 0.85 : 1);   // a limping mob chases slower
  // no path (or the path ran out): a straight step only when it does not lead off a drop or into fire
  if ((r.nopath || r.stuck) && unsafeStep(c.game, e, r.mx, r.mz)) { e.ai.spd = 1; return { mx: 0, mz: 0, arrived: false }; }
  if (r.jump && e.onGround) e.vel.y = Math.max(e.vel.y, 0.42);
  if (r.door) breakDoor(c, e, r.door);
  turnTo(e, r.mx, r.mz);
  return { mx: r.mx, mz: r.mz, arrived: r.arrived, jump: !!r.climb };   // jump: the body wants up (entities.js: climbs a ladder or vine only then)
}
// a pack does not queue behind one another: each member closes on its own side of the target until it is near
function flank(e, tx, tz, dist) {
  if (dist < 4) return [tx, tz];
  const a = ((e.id || 0) * 2.399963) % 6.283, r = Math.min(3, dist * 0.25);   // golden-angle sides, a ring that shrinks as they close
  return [tx + Math.cos(a) * r, tz + Math.sin(a) * r];
}
function stay(e) { e.ai.spd = 1; return { mx: 0, mz: 0 }; }
function lookAt(e, x, z) { turnTo(e, x - e.pos.x, z - e.pos.z); }
// zombies on hard break a closed door they push against for 12 s (classic 240 ticks)
function breakDoor(c, e, w0) {
  const g = c.game, [x, y, z] = w0, id = g.world.get(x, y, z), d = BLOCKS[id]?.door;
  if (!d || d.open || e.def.doors !== 'break') return;
  if ((g.rules?.difficulty || 'normal') !== 'hard' && !has(e, 'door_breaker')) return;   // door breakers on any difficulty
  if (Math.hypot(x + 0.5 - e.pos.x, z + 0.5 - e.pos.z) > 1.5) return;
  e.ai.door = (e.ai.door || 0) + 1;
  if (e.ai.door % 20 === 0) g.audio?.play?.('door_bang');
  if (e.ai.door >= BRAIN.doorBreak) { e.ai.door = 0; const oy = d.up ? y - 1 : y + 1; g.world.setMany([[x, y, z, 0], [x, oy, z, 0]]); g.entities?.dropItem?.(BLOCKS[id].drop, 1, x + 0.5, y + 0.5, z + 0.5); }
}
function rest(e, now) { e.ai.wt = null; e.ai.dwell = now + BRAIN.dwell[0] + Math.floor(Math.random() * (BRAIN.dwell[1] - BRAIN.dwell[0])); return stay(e); }
function wander(c, e, rad = 10, spd = 1) {
  const ai = e.ai, now = c.game.ticks || 0;
  if (ai.home && Math.hypot(ai.home[0] - e.pos.x, ai.home[2] - e.pos.z) > 24) { const r = go(c, e, ai.home[0], ai.home[1], ai.home[2], 1); if (!r.arrived) return r; }   // gave up the chase: back where it came from
  // a stroll, then a rest (classic RandomStrollGoal): after each walk it stands a few seconds (dwell), and a spot it
  // cannot reach is cut to where the path does get to, so it never paces to and fro at a fence (Leif 2026-11-29: "spin around")
  if (ai.dwell > now) return stay(e);
  if (!ai.wt || (ai.wt.until < now)) {
    if (Math.random() < 1 / BRAIN.wanderEvery * 4 || !ai.wt) {
      const a = Math.random() * 6.283, r = 3 + Math.random() * rad, h = ai.home;
      let x = e.pos.x + Math.sin(a) * r, z = e.pos.z + Math.cos(a) * r;
      if (h && Math.hypot(h[0] - x, h[2] - z) > rad * 2) { x = h[0]; z = h[2]; }
      const f = ai.flock; if (f && Math.hypot(f.x - x, f.z - z) > BRAIN.herd) { x = (x + f.x) / 2; z = (z + f.z) / 2; }   // a herd animal strolls within its herd (no stroll out, herd back, stroll out)
      ai.wt = { x, z, until: now + 200, fresh: true };
    } else return stay(e);
  }
  const r = go(c, e, ai.wt.x, e.pos.y, ai.wt.z, spd);
  const N = e.nav;
  if (ai.wt.fresh && N?.at === now) {   // the first plan: an unreachable spot becomes the end of the partial path
    ai.wt.fresh = false;
    if (!N.done) { const q = N.path?.[N.path.length - 1]; if (q && Math.hypot(q[0] + 0.5 - e.pos.x, q[2] + 0.5 - e.pos.z) > 1.5) { ai.wt.x = q[0] + 0.5; ai.wt.z = q[2] + 0.5; } else return rest(e, now); }
  }
  if (r.arrived || r.nopath || r.stuck || unsafeStep(c.game, e, r.mx, r.mz)) return rest(e, now);
  return r;
}

// ---------------------------------------------------------------- shared hostile core
function targetFor(c, e, range) {
  const g = c.game, p = g.player, now = g.ticks || 0;
  if (e.allied > now) return null;                       // an evil home's monsters are the owner's side (ai/home.js)
  if (sees(g, e, range)) { remember(e, p.pos.x, p.pos.y, p.pos.z, now); return 'seen'; }
  const s = heard(g, e); if (s) remember(e, s.x, s.y, s.z, now);
  if (e.mem && now - e.mem.t < BRAIN.memory) return 'remembered';
  return null;
}
function melee(c, e, reach = 1.6 + (e.def.w || 0.6) / 2) {
  const p = c.game.player;
  if (c.dist < reach && e.ai.cd === 0 && Math.abs(c.dy) < 2) { p.hurt(e.def.damage + (e.fx?.damageAdd?.(e.def.damage) || 0), e.def.display, e.pos, e); e.ai.cd = 20; e.attackAnim = 8; /* classic timing for everyone (frenzied only never retreats) */ if (e.def.onHit) hitFx(p, e.def.onHit, (c.game.rules?.difficulty ?? c.game.difficulty ?? 'normal')); }
}
function search(c, e, spd = 1) {
  const m = e.mem; if (!m) return null;
  const r = go(c, e, m.x, m.y, m.z, spd);
  if (r.arrived) { e.mem = null; e.ai.look = (c.game.ticks || 0) + 60; }
  return r;
}
function shade(c, e) {   // burning in the sun: find a covered cell within 10
  const g = c.game, w = g.world;
  if (!(e.burn > 0) || !e.def.burns || !(g.daylight > 0.5)) return null;
  if (!e.ai.shade || (g.ticks - e.ai.shadeT) > 100) {
    e.ai.shadeT = g.ticks; e.ai.shade = null;
    for (let k = 0; k < 24 && !e.ai.shade; k++) { const x = Math.floor(e.pos.x + (Math.random() - 0.5) * 20), z = Math.floor(e.pos.z + (Math.random() - 0.5) * 20), y = Math.floor(e.pos.y); if (!w.skyExposed?.(x, y + 1, z)) e.ai.shade = [x, y, z]; }
  }
  return e.ai.shade ? go(c, e, e.ai.shade[0] + 0.5, e.ai.shade[1], e.ai.shade[2] + 0.5, 1) : null;   // classic FleeSunGoal 1.0
}
const isFolk = o => !!o?.def?.folk || o?.def?.ai === 'folk';
function prey(c, e, range = 16) { const now = c.game.ticks || 0; if (e.ai.preyT > now) return e.ai.prey && !e.ai.prey.dead ? e.ai.prey : null; e.ai.preyT = now + 10; e.ai.prey = preyScan(c, e, range); return e.ai.prey; }
function preyScan(c, e, range) { let best = null, bd = range; for (const o of c.game.entities?.list || []) { if (o === e || o.dead || !isFolk(o)) continue; const d = Math.hypot(o.pos.x - e.pos.x, o.pos.z - e.pos.z); if (d < bd) { bd = d; best = o; } } return best; }

// ---------------------------------------------------------------- the brains
AI.zombie = (E, e, c) => {
  const g = c.game, now = g.ticks || 0;
  const sh = shade(c, e); if (sh && !(c.dist < 4)) return sh;
  const t = targetFor(c, e, BRAIN.follow.zombie);
  if (t === 'seen' || (e.ai.angry > 0 && e.mem)) { if (e.ai.angry > 0) e.ai.angry--; melee(c, e); const m = e.mem, [fx, fz] = flank(e, m.x, m.z, c.dist); return go(c, e, fx, m.y, fz, 1); }   // classic MeleeAttackGoal 1.0
  if (e.def.huntsFolk !== false) { const f = prey(c, e); if (f) { const d = Math.hypot(f.pos.x - e.pos.x, f.pos.z - e.pos.z); if (d < 1.8 && e.ai.cd === 0) { E.damage(f, e.def.damage, e.pos, 0.4); e.ai.cd = 20; e.attackAnim = 8; } return go(c, e, f.pos.x, f.pos.y, f.pos.z, 1); } }
  if (t === 'remembered') return search(c, e) || stay(e);
  if (e.ai.look > now) { lookAt(e, e.pos.x + Math.sin(now / 10), e.pos.z + Math.cos(now / 10)); return stay(e); }
  return wander(c, e);
};
AI.skeleton = (E, e, c) => {
  const g = c.game, S = BRAIN.skeleton, now = g.ticks || 0, p = g.player;
  const sh = shade(c, e); if (sh) return sh;
  const t = targetFor(c, e, BRAIN.follow.skeleton);
  if (t !== 'seen') return t === 'remembered' ? search(c, e) || stay(e) : wander(c, e);
  lookAt(e, p.pos.x, p.pos.z);
  if (e.ai.cd === 0 && c.dist < S.range && E.shoot) {   // shoot with lead: where the target will be when the arrow arrives
    e.ai.cd = S.shootEvery;
    const T = g.THREE, lead = c.dist / 2.2, tx = c.dx + (p.vel?.x || 0) * lead, tz = c.dz + (p.vel?.z || 0) * lead;
    const from = T ? new T.Vector3(e.pos.x, e.pos.y + 1.5, e.pos.z) : { x: e.pos.x, y: e.pos.y + 1.5, z: e.pos.z, clone() { return { ...this }; } };
    const aim = T ? new T.Vector3(tx, c.dy + 1.2 + c.dist * 0.06, tz) : { x: tx, y: c.dy + 1.2 + c.dist * 0.06, z: tz };
    E.shoot('arrow', from, aim, e, 0.7); const pr = E.projectiles?.[E.projectiles.length - 1]; if (pr && e.def.arrowFx) pr.fx = e.def.arrowFx;
  }
  // classic: close in to the range, back off inside 3/4 of it, strafe sideways, flipping now and then
  if (now % S.strafeEvery === 0 && Math.random() < S.strafeChance) e.ai.strafe = -(e.ai.strafe || 1);
  e.ai.strafe ||= 1;
  const l = c.dist || 1, fx = c.dx / l, fz = c.dz / l, side = e.ai.strafe;
  let f = c.dist > S.range ? 1 : c.dist < S.range * 0.75 && !has(e, 'frenzied') ? -0.5 : 0;   // frenzied: never backs off
  if (c.dist > S.range) return go(c, e, p.pos.x, p.pos.y, p.pos.z, 1);
  let mx = fx * f + -fz * side * 0.5, mz = fz * f + fx * side * 0.5;
  if (unsafeStep(g, e, mx, mz)) { e.ai.strafe = -side; mx = fx * f; mz = fz * f; if (unsafeStep(g, e, mx, mz)) return stay(e); }
  e.ai.spd = 0.6; return { mx, mz };
};
AI.spider = (E, e, c) => {
  const g = c.game, S = BRAIN.spider;
  const day = (g.daylight ?? 0) > 0.5 && g.world.skyExposed?.(e.pos.x, e.pos.y + 1, e.pos.z);
  if (e.hurt > 8) e.ai.angry = 600;
  if (day && !(e.ai.angry > 0)) return wander(c, e);   // classic: neutral in daylight unless provoked
  if (e.ai.angry > 0) e.ai.angry--;
  const t = targetFor(c, e, BRAIN.follow.spider);
  if (t !== 'seen') return t === 'remembered' ? search(c, e, 1) || stay(e) : wander(c, e);
  melee(c, e);
  if (e.onGround && c.dist > S.leapMin && c.dist < S.leapMax && Math.random() < 0.1) { const l = c.dist || 1; e.vel.y = S.leap; e.vel.x += c.dx / l * 0.4; e.vel.z += c.dz / l * 0.4; }   // the leap
  return go(c, e, g.player.pos.x, g.player.pos.y, g.player.pos.z, 1);
};
AI.creeper = (E, e, c) => {
  const g = c.game, C = BRAIN.creeper, ai = e.ai;
  // cats scare it off (classic: creepers flee ocelots and cats within 6)
  const cat = (g.entities?.list || []).find(o => !o.dead && o.type === 'hearthcat' && Math.hypot(o.pos.x - e.pos.x, o.pos.z - e.pos.z) < C.cat);
  if (cat) { ai.fuse = 0; scale(e, 1); const dx = e.pos.x - cat.pos.x, dz = e.pos.z - cat.pos.z, l = Math.hypot(dx, dz) || 1; return go(c, e, e.pos.x + dx / l * 8, e.pos.y, e.pos.z + dz / l * 8, 1.2); }   // classic AvoidEntityGoal(cat, 6, 1.0, 1.2)
  const t = targetFor(c, e, BRAIN.follow.creeper);
  if (t === 'seen' && c.dist < C.swell || (ai.fuse > 0 && (c.dist < C.cancel || has(e, 'frenzied')) && t === 'seen')) {
    if (!ai.fuse) g.audio?.play?.('fuse', e.pos);   // positional: you hear which way it hisses from
    ai.fuse = (ai.fuse || 0) + 1; scale(e, 1 + ai.fuse / 60 + Math.sin(ai.fuse) * 0.05);
    if (ai.fuse >= C.fuse) { E.explode(e.pos.x, e.pos.y + 0.8, e.pos.z, e.charged ? 6 : 3, true); e.dead = 1; e.health = 0; E.remove?.(e); }
    lookAt(e, g.player.pos.x, g.player.pos.z); return stay(e);
  }
  if (ai.fuse > 0) { ai.fuse = Math.max(0, ai.fuse - 1); scale(e, 1 + ai.fuse / 60); }
  if (t === 'seen') return go(c, e, g.player.pos.x, g.player.pos.y, g.player.pos.z, 1);
  if (t === 'remembered') return search(c, e) || stay(e);
  return wander(c, e);
};
function scale(e, s) { e.mesh?.scale?.setScalar?.(s); }
AI.enderman = (E, e, c) => {
  const g = c.game, p = g.player, ai = e.ai;
  if (e.hurt > 8) ai.angry = 600;
  // a stare: the player looks straight at its head within 64 and can see it
  if (!(ai.angry > 0) && p && !p.dead && c.dist < 64 && p.pitch !== undefined) {
    const L = { x: -Math.sin(p.yaw) * Math.cos(p.pitch), y: Math.sin(p.pitch), z: -Math.cos(p.yaw) * Math.cos(p.pitch) }, h = eye(e), o = { x: p.pos.x, y: p.pos.y + (p.eye || 1.6), z: p.pos.z };
    const vx = h.x - o.x, vy = h.y - o.y, vz = h.z - o.z, vl = Math.hypot(vx, vy, vz) || 1, dot = (L.x * vx + L.y * vy + L.z * vz) / vl;
    if (dot > 1 - 0.025 / vl && lineOfSight(g, o, h)) { ai.angry = 600; g.audio?.play?.('teleport'); }
  }
  const wet = BLOCKS[g.world.get(e.pos.x, e.pos.y + 0.5, e.pos.z)]?.liquid;
  if (wet && Math.random() < 0.2) E.teleport?.(e);
  if (!(ai.angry > 0)) return wander(c, e);
  ai.angry--;
  if (c.dist > 16 && Math.random() < 0.02) E.teleport?.(e);   // closes in by teleporting
  remember(e, p.pos.x, p.pos.y, p.pos.z, g.ticks || 0); melee(c, e);
  return go(c, e, p.pos.x, p.pos.y, p.pos.z, 1);
};
// farm animals: panic when hurt, follow food, follow the parent, keep near the herd, wander without walking off drops
const TEMPT = { woolback: ['wheat'], snoutling: ['carrot', 'potato', 'beetroot'], cluckling: ['wheat_seeds', 'melon_seeds', 'pumpkin_seeds', 'beetroot_seeds'] };
AI.passive = (E, e, c) => {
  const g = c.game, ai = e.ai, now = g.ticks || 0, p = g.player;
  if (e.hurt > 8 || ai.flee > 0) { if (!ai.panic || ai.panic.until < now) { const a = Math.random() * 6.283; ai.panic = { x: e.pos.x + Math.sin(a) * 8, z: e.pos.z + Math.cos(a) * 8, until: now + BRAIN.panic[0] + Math.random() * (BRAIN.panic[1] - BRAIN.panic[0]) }; } ai.flee = 0; }
  if (ai.panic && ai.panic.until > now) return go(c, e, ai.panic.x, e.pos.y, ai.panic.z, 1.25);
  const held = p?.held?.(), food = held && (TEMPT[e.type] || ['wheat']).some(n => B[n] === held.id);
  if (food && c.dist < BRAIN.tempt && !p.sneak) { lookAt(e, p.pos.x, p.pos.z); if (c.dist < 2.5) return stay(e); return go(c, e, p.pos.x, p.pos.y, p.pos.z, 1.1); }
  if (e.age < 0) { const par = (g.entities?.list || []).find(o => o !== e && o.type === e.type && !(o.age < 0) && !o.dead); if (par && Math.hypot(par.pos.x - e.pos.x, par.pos.z - e.pos.z) > 3) return go(c, e, par.pos.x, par.pos.y, par.pos.z, 1.1); }
  // herding: wandered off from its kind? drift back
  if (now % 40 === (e.id || 0) % 40) { let n = 0, sx = 0, sz = 0, near = 1e9; for (const o of g.entities?.list || []) if (o !== e && o.type === e.type && !o.dead) { const d = Math.hypot(o.pos.x - e.pos.x, o.pos.z - e.pos.z); if (d < 32) { n++; sx += o.pos.x; sz += o.pos.z; near = Math.min(near, d); } } ai.flock = n ? { x: sx / n, z: sz / n } : null; const was = ai.herd; ai.herd = n && near > BRAIN.herd && !(ai.herdT > now) ? ai.flock : null; if (ai.herd && !was) ai.wt = null; }   // herdT: just rejoined (or could not): not again at once
  if (ai.herd) { const r = go(c, e, ai.herd.x, e.pos.y, ai.herd.z, 1); if (Math.hypot(ai.herd.x - e.pos.x, ai.herd.z - e.pos.z) < 4 || r.nopath || r.stuck) { ai.herd = null; ai.herdT = now + 400; return rest(e, now); } return r; }
  if (c.dist < 6 && Math.random() < 0.02) lookAt(e, p.pos.x, p.pos.z);
  return wander(c, e, 8);
};

// ---------------------------------------------------------------- install: roles onto the roster, a safety layer for the rest
export const ROLES = { mirewalker: 'zombie', dune_walker: 'zombie', cinder_skeleton: 'zombie', bone_archer: 'skeleton', frost_archer: 'skeleton', bog_archer: 'skeleton', crawler: 'spider', bloomer: 'creeper', voidling: 'enderman' };
const SAFE_SKIP = new Set(['fish', 'bee', 'flyer', 'boss', 'triad', 'hopper', 'shell', 'strider', 'swimmer', 'wisp', 'gale', 'swooper', 'sentinel', 'folk', 'zombie', 'skeleton', 'spider', 'creeper', 'enderman', 'passive']);
export function installBrains(MOBS) {
  for (const [type, role] of Object.entries(ROLES)) if (MOBS[type]) { MOBS[type].ai = role; if (role === 'zombie') MOBS[type].doors ??= 'break'; }
  for (const [name, f] of Object.entries(AI)) {   // every other walking AI: never step off a drop it cannot take, or into fire
    if (SAFE_SKIP.has(name) || f.paritySafe) continue;
    const w = (E, e, c) => { const r = f(E, e, c); if (r && (r.mx || r.mz) && !e.def?.fly && unsafeStep(c.game, e, r.mx, r.mz)) return { mx: 0, mz: 0 }; return r; };
    w.paritySafe = true; AI[name] = w;
  }
}
// far mobs think every few ticks (the last answer is reused in between); kin are alerted when a mob is hurt
const think = new WeakMap();
for (const role of ['zombie', 'skeleton', 'spider', 'creeper', 'enderman', 'passive']) {
  const f = AI[role];
  AI[role] = (E, e, c) => {
    const g = c.game, now = g.ticks || 0;
    if (e.hurt === 9 && g.player && c.dist < 32 && role !== 'passive') alertKin(E, e, g.player.pos.x, g.player.pos.y, g.player.pos.z, now);
    if (c.dist > BRAIN.far && (now + (e.id || 0)) % BRAIN.farEvery) { const last = think.get(e); if (last) return last; }
    if (role !== 'passive' && has(e, 'cowardly')) { const r = coward(E, e, c, now); if (r) { think.set(e, r); return r; } }
    if (role === 'spider' && has(e, 'webber')) webber(c, e, now);
    const r = f(E, e, c) || { mx: 0, mz: 0 }; think.set(e, r); return r;
  };
}
// cowardly: below a third of its health it runs from you and calls its kind
function coward(E, e, c, now) {
  const max = e.maxHealth || e.def.health || 20; if (!(e.health < max / 3)) return null;
  const p = c.game.player; if (!p) return null;
  if (!e.ai.called) { e.ai.called = true; alertKin(E, e, p.pos.x, p.pos.y, p.pos.z, now); }
  const dx = e.pos.x - p.pos.x, dz = e.pos.z - p.pos.z, l = Math.hypot(dx, dz) || 1;
  return go(c, e, e.pos.x + dx / l * 10, e.pos.y, e.pos.z + dz / l * 10, 1.2);
}
// webber: at 3-8 blocks it throws silk at your feet (a web cell), every 5 s
function webber(c, e, now) {
  const g = c.game, p = g.player, web = B.silk_web ?? B.cobweb; if (!p || web === undefined) return;
  if (c.dist < 3 || c.dist > 8 || (e.ai.webT || 0) > now || !sees(g, e, 8)) return;
  e.ai.webT = now + 100;
  const x = Math.floor(p.pos.x), y = Math.floor(p.pos.y), z = Math.floor(p.pos.z);
  if (g.world.get(x, y, z) === 0) { g.world.set(x, y, z, web); g.particles?.burst?.(x + 0.5, y + 0.5, z + 0.5, 0xeeeeee, 8); }
}
let installed = null, lastWalk = 0;
system({
  name: 'parity_brains',
  tick(g) {
    resetBudget(g.ticks || 0, g);
    if (installed !== g) {
      installed = g;
      installBrains(MOBS);
      g.events?.on?.('mine', (id, x, y, z) => hear(g, x, y, z, BRAIN.hear.mine));
    }
    const p = g.player;   // footsteps (not sneaking) carry 8 blocks
    if (p && !p.sneak && !p.dead && p.walkDist - lastWalk > 1.6) { lastWalk = p.walkDist; hear(g, p.pos.x, p.pos.y, p.pos.z, BRAIN.hear.step); }
  },
});
export { NAV };
