// WP7 experience orbs (drawn as soul motes: pixel particles, no meshes): split into genre orb sizes, drift to the player within 8 blocks,
// merge with neighbours, picked up one every 2 ticks, despawn after 5 minutes. Pure step functions are
// exported for node tests; the system draws them through game.particles at runtime.
import { system } from './registry.js';
import { BLOCKS } from './blocks.js';
import { orbColor, ORB_PICKUP_AGE, ORB_BOUNCE } from './balance.js';

export const ORB_SIZES = [2477, 1237, 617, 307, 149, 73, 37, 17, 7, 3, 1];
export const ATTRACT = 8, PICKUP = 1.2, MERGE = 0.6, LIFE = 6000, PICK_DELAY = 2;
export const PICKUP_HOOKS = [];   // (game, orbValue) -> value left; mending-style repair plugs in here (WP4)

export function splitXp(n) {
  const out = []; n = Math.max(0, Math.floor(n));
  for (const s of ORB_SIZES) while (n >= s) { out.push(s); n -= s; }
  return out;
}
export function makeOrb(x, y, z, value, rnd = Math.random) {
  return { x, y, z, vx: (rnd() - 0.5) * 0.2, vy: 0.2 + rnd() * 0.1, vz: (rnd() - 0.5) * 0.2, value, age: 0, mesh: null };
}
// merge orbs closer than MERGE (orders by list position; the earlier orb keeps the value)
export function mergeOrbs(orbs, r = MERGE) {
  for (let i = 0; i < orbs.length; i++) {
    const a = orbs[i]; if (!a || a.dead) continue;
    for (let j = i + 1; j < orbs.length; j++) {
      const b = orbs[j]; if (!b || b.dead) continue;
      if (Math.abs(a.x - b.x) < r && Math.abs(a.y - b.y) < r && Math.abs(a.z - b.z) < r) { a.value += b.value; a.age = Math.min(a.age, b.age); b.dead = true; }
    }
  }
  return orbs.filter(o => !o.dead);
}
// one tick of motion: gravity, ground (solid(x,y,z)), pull toward target {x,y,z} within ATTRACT
export function stepOrb(o, target, solid = () => false) {
  o.age++;
  const dx = target.x - o.x, dy = target.y + 0.6 - o.y, dz = target.z - o.z, d = Math.hypot(dx, dy, dz);
  if (target && d < ATTRACT && d > 0.001) { const f = (1 - d / ATTRACT) ** 2 * 0.1; o.vx += dx / d * f; o.vy += dy / d * f; o.vz += dz / d * f; }
  o.vy -= 0.03;
  const ny = o.y + o.vy;
  if (solid(Math.floor(o.x), Math.floor(ny - 0.1), Math.floor(o.z))) { o.vy = o.vy < -0.06 ? -o.vy * ORB_BOUNCE * 0.5 : 0; o.vx *= 0.7; o.vz *= 0.7; } else o.y = ny;   // a small hop off the ground
  o.x += o.vx; o.z += o.vz; o.vx *= 0.98; o.vz *= 0.98; o.vy *= 0.98;
  return d;
}
// tick a list of orbs against a collector { pos:{x,y,z}, addXp(v), pickCd }; returns the surviving orbs
export function tickOrbs(orbs, collector, solid, onPickup) {
  if (collector.pickCd > 0) collector.pickCd--;
  for (const o of orbs) {
    const d = stepOrb(o, collector.pos, solid);
    if (o.age > LIFE) { o.dead = true; continue; }
    if (d < PICKUP && o.age >= 0 && !collector.dead && !(collector.pickCd > 0)) {
      let v = o.value; for (const h of PICKUP_HOOKS) v = h(collector.game, v) ?? v;
      if (v > 0) collector.addXp(v);
      collector.pickCd = PICK_DELAY; o.dead = true; onPickup?.(o);
    }
  }
  return orbs.filter(o => !o.dead);
}

// ---------------------------------------------------------------- runtime
export const ORBS = [];
// soul motes (Leif 2026-12-01: "the experience particles need to look a lot more mysterious and magical and good";
// README "Horror monsters" XP): no meshes; each orb is a pale point with a few pixel motes swirling slowly round it, drawn
// by the one particle system (src/particles.js emit), colours drifting cold pale teal to faint gold, muted. The bigger
// the orb, the more motes. On pickup a short rising glint. Bounded: at most MOTE_CAP particles a tick for all orbs.
export const MOTE_CAP = 48;
const SPR_MOTE = 33, SPR_GLINT = 30, SPR_STAR = 12;
// the colour at phase t: pale teal (0.55, 0.85, 0.8) to faint gold (0.95, 0.85, 0.5), dim (HDR emissive near 1)
export function moteColor(t, out = { r: 0, g: 0, b: 0 }) { const k = 0.5 + 0.5 * Math.sin(t); out.r = 0.5 + 0.45 * k; out.g = 0.82 + 0.03 * k; out.b = 0.78 - 0.3 * k; return out; }
export function emitOrb(P, o, t, budget) {
  if (!P?.emit || budget <= 0) return 0;
  const C = moteColor(t * 0.05 + (o.phase || 0)), y = o.y + 0.18 + Math.sin((t + o.value) * 0.15) * 0.04;
  let n = 0;
  P.emit({ x: o.x, y, z: o.z, c: C, life: 0.22, size: 0.16 + Math.min(0.12, Math.log2(o.value + 1) * 0.016), spr: SPR_STAR, em: true, grav: 0, nofade: true }); n++;   // the pale point
  const motes = Math.min(4, 1 + Math.floor(Math.log2(o.value + 1) / 2));
  if (t % 3 === 0) for (let k = 0; k < motes && n < budget; k++) {
    const a = (o.phase || 0) * 7 + t * 0.12 + k * 6.283 / motes, r = 0.16 + 0.05 * Math.sin(t * 0.07 + k);
    P.emit({ x: o.x + Math.cos(a) * r, y: y + Math.sin(a * 1.7) * 0.08, z: o.z + Math.sin(a) * r, vx: -Math.sin(a) * 0.004, vy: 0.003, vz: Math.cos(a) * 0.004, c: moteColor(t * 0.05 + k + (o.phase || 0)), life: 0.5 + 0.3 * ((k * 0.37) % 1), size: 0.09, spr: SPR_MOTE, em: true, grav: -0.02, drag: 1, swirl: 0.8, ox: o.x, oz: o.z, frames: 2 }); n++;
  }
  return n;
}
function glint(P, x, y, z) {
  if (!P?.emit) return;
  for (let k = 0; k < 5; k++) P.emit({ x: x + (Math.random() - 0.5) * 0.3, y: y + 0.6 + Math.random() * 0.4, z: z + (Math.random() - 0.5) * 0.3, vx: 0, vy: 0.03 + Math.random() * 0.02, vz: 0, c: moteColor(Math.random() * 6), life: 0.6, size: 0.04, spr: SPR_GLINT, em: true, grav: -0.1, drag: 1 });
}
export function spawnXp(game, x, y, z, amount) {
  // orbs in the world fly a moment before they can be taken (age counts up from -ORB_PICKUP_AGE)
  for (const v of splitXp(amount)) { const o = makeOrb(x, y, z, v); o.age = -ORB_PICKUP_AGE; o.phase = Math.random() * 6.283; ORBS.push(o); }
}
system({
  name: 'wp7.xporbs',
  tick(game) {
    const w = game.world, p = game.player;
    if (!ORBS.length) { ORBS.dim = w.dim; return; }
    const solid = (x, y, z) => { const id = w.get(x, y, z); return id > 0 && !!BLOCKS[id]?.solid; };
    if (ORBS.dim !== w.dim) { ORBS.length = 0; ORBS.dim = w.dim; return; }
    if (game.ticks % 10 === 0) { const keep = mergeOrbs(ORBS); ORBS.length = 0; ORBS.push(...keep); }
    const col = { pos: p.pos, addXp: v => p.addXp(v), get pickCd() { return p._orbCd || 0; }, set pickCd(v) { p._orbCd = v; }, dead: p.dead, game };
    const P = game.particles;
    const keep = tickOrbs(ORBS, col, solid, () => glint(P, p.pos.x, p.pos.y, p.pos.z));
    ORBS.length = 0; ORBS.push(...keep);
    if (!P) return;
    const t = game.ticks | 0; let budget = MOTE_CAP;
    for (const o of ORBS) { if (budget <= 0) break; if ((o.x - p.pos.x) ** 2 + (o.z - p.pos.z) ** 2 > 64 * 64) continue; budget -= emitOrb(P, o, t, budget); }
  },
  load() { ORBS.length = 0; },
});
