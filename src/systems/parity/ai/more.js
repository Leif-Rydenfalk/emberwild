// More mob behaviour: 3D paths for fliers (A* over open air), fish schools (cohesion, alignment, separation),
// wolf packs (a hurt wild wolf brings the pack), head look, group spacing, knockback recovery; and the nav service
// for other packages (src/army/squad.js, folk): registry SERVICES.nav.
import { BLOCKS } from '../../../blocks.js';
import { system, AI, HOOKS, SERVICES } from '../../../registry.js';
import { navigate, findPath, profileOf, unsafeStep, standable, cachedGet, BUDGET, resetBudget } from './nav.js';
import { lineOfSight, alertKin, BRAIN } from './brain.js';

SERVICES.nav = { navigate, findPath, profileOf, unsafeStep, standable, cachedGet };

// ---------------------------------------------------------------- 3D paths through the air
export const FLY = { perSearch: 200, hover: 4, keep: 8, shootEvery: 60, repath: 30 };
const air = (get, x, y, z, h) => { for (let k = 0; k < h; k++) { const b = get(x, y + k, z); if (b < 0 || (b > 0 && (BLOCKS[b].solid || BLOCKS[b].liquid))) return false; } return true; };
export function findPath3D(get, from, goal, h = 1, max = FLY.perSearch) {
  const lim = Math.min(max, Math.max(30, BUDGET.left)), [gx, gy, gz] = goal, H = (x, y, z) => Math.abs(x - gx) + Math.abs(y - gy) + Math.abs(z - gz);
  const K = (x, y, z) => ((x & 0x3ff) * 1024 + (z & 0x3ff)) * 4096 + ((y + 2048) & 0xfff), open = [{ x: from[0], y: from[1], z: from[2], g: 0, f: H(...from), up: null }], seen = new Map([[K(...from), 0]]);
  let n = 0, best = open[0];
  while (open.length && n < lim) {
    let bi = 0; for (let i = 1; i < open.length; i++) if (open[i].f < open[bi].f) bi = i;
    const c = open.splice(bi, 1)[0]; n++;
    if (H(c.x, c.y, c.z) < H(best.x, best.y, best.z)) best = c;
    if (H(c.x, c.y, c.z) <= 1) { best = c; break; }
    for (const [dx, dy, dz] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) {
      const x = c.x + dx, y = c.y + dy, z = c.z + dz; if (!air(get, x, y, z, h)) continue;
      const k = K(x, y, z), g = c.g + 1; if (g < (seen.get(k) ?? Infinity)) { seen.set(k, g); open.push({ x, y, z, g, f: g + H(x, y, z), up: c }); }
    }
  }
  BUDGET.left -= n;
  const out = []; for (let c = best; c && c.up; c = c.up) out.unshift([c.x, c.y, c.z]);
  return out.length ? out : null;
}
export function fly3D(g, e, tx, ty, tz) {
  const get = cachedGet(g.world), now = g.ticks || 0, N = e.fnav ||= { path: null, i: 0, at: -1e9 };
  resetBudget(now, g);
  const clear = lineOfSight(g, { x: e.pos.x, y: e.pos.y + 0.5, z: e.pos.z }, { x: tx, y: ty, z: tz });
  if (clear) { N.path = null; return { x: tx - e.pos.x, y: ty - e.pos.y, z: tz - e.pos.z }; }
  if (!N.path || now - N.at > FLY.repath) { N.path = findPath3D(get, [Math.floor(e.pos.x), Math.floor(e.pos.y), Math.floor(e.pos.z)], [Math.floor(tx), Math.floor(ty), Math.floor(tz)], Math.ceil(e.h || 1)); N.i = 0; N.at = now + ((e.id || 0) % 9); }
  const P = N.path; if (!P) return { x: tx - e.pos.x, y: ty - e.pos.y, z: tz - e.pos.z };
  while (N.i < P.length && Math.hypot(P[N.i][0] + 0.5 - e.pos.x, P[N.i][1] + 0.5 - e.pos.y, P[N.i][2] + 0.5 - e.pos.z) < 0.6) N.i++;
  const w = P[Math.min(N.i, P.length - 1)]; return { x: w[0] + 0.5 - e.pos.x, y: w[1] + 0.5 - e.pos.y, z: w[2] + 0.5 - e.pos.z };
}
// the flying shooter (cinder imp role): hovers above and off from its target, keeps its distance, shoots fire
AI.flyer = (E, e, c) => {
  const g = c.game, p = g.player, ai = e.ai;
  if (c.target) {
    const d = fly3D(g, e, p.pos.x, p.pos.y + (e.def.flyHover ?? FLY.hover), p.pos.z), l = Math.hypot(d.x, d.y, d.z) || 1, away = c.dist < (e.def.flyKeep ?? FLY.keep) ? -0.5 : 1;
    e.vel.x += d.x / l * e.def.speed * 0.5 * away; e.vel.y += d.y / l * e.def.speed * 0.5; e.vel.z += d.z / l * e.def.speed * 0.5 * away;
    e.yaw = Math.atan2(-c.dx, -c.dz);
    if (ai.cd === 0 && c.dist < (e.def.flyRange ?? 24) && lineOfSight(g, { x: e.pos.x, y: e.pos.y + 0.8, z: e.pos.z }, { x: p.pos.x, y: p.pos.y + 1.5, z: p.pos.z }) && E.shoot) {
      ai.cd = e.def.shootEvery ?? FLY.shootEvery; const T = g.THREE;
      E.shoot('fire', T ? new T.Vector3(e.pos.x, e.pos.y + 0.8, e.pos.z) : { x: e.pos.x, y: e.pos.y + 0.8, z: e.pos.z, clone() { return { ...this }; } }, T ? new T.Vector3(c.dx, c.dy + 1.5, c.dz) : { x: c.dx, y: c.dy + 1.5, z: c.dz }, e);
    }
  } else { e.vel.x += (Math.random() - 0.5) * 0.02; e.vel.y += (Math.random() - 0.5) * 0.02; e.vel.z += (Math.random() - 0.5) * 0.02; }
  e.vel.x *= 0.92; e.vel.y *= 0.92; e.vel.z *= 0.92;
  return { mx: 0, mz: 0 };
};

// ---------------------------------------------------------------- fish schools
export const SCHOOL = { r: 6, cohesion: 0.004, align: 0.05, separate: 0.02, every: 4 };
export function school(E, e) {
  let n = 0, cx = 0, cy = 0, cz = 0, vx = 0, vz = 0, sx = 0, sz = 0;
  for (const o of E.list) { if (o === e || o.dead || o.type !== e.type) continue; const dx = o.pos.x - e.pos.x, dy = o.pos.y - e.pos.y, dz = o.pos.z - e.pos.z, d = Math.hypot(dx, dy, dz); if (d > SCHOOL.r) continue; n++; cx += dx; cy += dy; cz += dz; vx += o.vel.x; vz += o.vel.z; if (d < 0.8) { sx -= dx / (d || 1); sz -= dz / (d || 1); } }
  if (!n) return false;
  e.vel.x += cx / n * SCHOOL.cohesion + (vx / n - e.vel.x) * SCHOOL.align + sx * SCHOOL.separate;
  e.vel.y += cy / n * SCHOOL.cohesion;
  e.vel.z += cz / n * SCHOOL.cohesion + (vz / n - e.vel.z) * SCHOOL.align + sz * SCHOOL.separate;
  return true;
}

// ---------------------------------------------------------------- spacing, knockback, head look
export const BODY = { space: 0.9, push: 0.02, stun: 4, headMax: 1.2 };
function spacing(E, e) {   // mobs of a group keep a little apart instead of stacking in one spot
  for (const o of E.list) { if (o === e || o.dead || o.def?.fly) continue; const dx = e.pos.x - o.pos.x, dz = e.pos.z - o.pos.z, d = Math.hypot(dx, dz); if (d > 0 && d < BODY.space && Math.abs(e.pos.y - o.pos.y) < 1) { e.vel.x += dx / d * BODY.push; e.vel.z += dz / d * BODY.push; } }
}
function wrapAll() {
  for (const [name, f] of Object.entries(AI)) {
    if (f.parityBody) continue;
    const fly = name === 'flyer' || name === 'fish';
    const w = (E, e, c) => {
      if (e.hurt > 10 - BODY.stun && !fly) { e.ai.spd = 1; f(E, e, c); return { mx: 0, mz: 0 }; }   // knocked back: let it fly a moment before steering again
      const r = f(E, e, c);
      if (name === 'fish' && ((c.game.ticks || 0) + (e.id || 0)) % SCHOOL.every === 0) school(E, e);
      if (!fly && ((c.game.ticks || 0) + (e.id || 0)) % 4 === 0) spacing(E, e);
      if (c.dist < 8 && !c.target && !e.def?.hostile) e.look = { x: c.game.player.pos.x, y: c.game.player.pos.y + 1.6, z: c.game.player.pos.z }; else if (c.target) e.look = { x: c.game.player.pos.x, y: c.game.player.pos.y + 1.6, z: c.game.player.pos.z }; else e.look = null;
      return r;
    };
    w.parityBody = true; w.paritySafe = f.paritySafe; AI[name] = w;
  }
  // wolf packs: a hurt wild wolf brings the wolves near it; wild wolves chase with real paths
  const pet = AI.pet;
  if (pet && !pet.parityPack) {
    const wp = (E, e, c) => {
      if (e.type === 'greymaw' && !e.tamed && e.hurt === 9 && c.game.player) for (const o of E.list) if (o !== e && o.type === 'greymaw' && !o.tamed && !o.dead && Math.hypot(o.pos.x - e.pos.x, o.pos.z - e.pos.z) < BRAIN.alert) o.ai.angry = 400;
      const r = pet(E, e, c);
      if (e.ai.angry > 0 && !e.tamed) { const p = c.game.player, n = navigate(c.game, e, p.pos.x, p.pos.y, p.pos.z); e.ai.spd = 1; if (n.jump && e.onGround) e.vel.y = 0.42; return { mx: n.mx, mz: n.mz }; }
      return r;
    };
    wp.parityPack = true; wp.parityBody = true; AI.pet = wp;
  }
}
// head look: the head turns toward what the mob watches (within 70 degrees), the body follows slowly
HOOKS.render.push((g) => {
  for (const e of g.entities?.list || []) {
    const head = e.model?.head; if (!head) continue;
    let yaw = 0, pitch = 0;
    if (e.look) { const dx = e.look.x - e.pos.x, dy = e.look.y - (e.pos.y + (e.h || 1.6) * 0.85), dz = e.look.z - e.pos.z; let a = Math.atan2(-dx, -dz) - (e.ryaw ?? e.yaw ?? 0); a = Math.atan2(Math.sin(a), Math.cos(a)); yaw = Math.max(-BODY.headMax, Math.min(BODY.headMax, a)); pitch = Math.max(-0.8, Math.min(0.8, Math.atan2(dy, Math.hypot(dx, dz)))); }
    head.rotation.y += (yaw - head.rotation.y) * 0.3; head.rotation.x += (pitch - head.rotation.x) * 0.3;
  }
});
let done = false;
system({ name: 'parity_ai_more', tick() { if (!done) { done = true; wrapAll(); } } });
export { alertKin, standable, unsafeStep };
