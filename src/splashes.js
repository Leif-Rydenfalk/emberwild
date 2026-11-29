// Water splashes (2026-11-29; Leif: "I want Minecraft splashes in water when I jump in, and for items").
// Classic-style: whatever enters water from above throws a burst of little blue-white pixel drops up and out that
// fall back with gravity (count and height scaled by the impact), a ring and a few foam flecks on the surface and,
// for bodies, a few bubbles under it. Watched each frame (no hooks in the physics): the player, mobs, dropped and
// thrown items, arrows and other projectiles; falling blocks call fallInto() from main.js tickFalling. Swimming fast at
// the surface trails small drips; rain on open water makes tiny pips (ambientfx.js rain loop calls pip()).
// Particles go through the one renderer (particles.js waterSplash / waterPip / waterDrip: pixel sprites, lit by the
// scene). Sounds: the existing 'splash' / 'dive' recipes (src/audio/sfx.js) sized to the impact; the player's own entry
// sound stays in audio.js (feet) and ambientfx.js diving() (head under), so it is never doubled here.
// Pure logic (entered, impact, counts) is exported for test/splashes.test.mjs.
import { BLOCKS } from './blocks.js';

export const SPLASH = {
  minSpeed: 0.06,    // blocks per tick of downward (or half the sideways) speed below which nothing splashes
  fullSpeed: 1.0,    // the speed that makes a full-size splash (a fall of ~8 blocks)
  maxDist: 48,       // nothing is watched or splashed farther than this from the player
  soundGap: 0.06,    // seconds between two splash sounds
  dripSpeed: 0.11,   // horizontal speed (blocks per tick) at the surface that starts the trailing drips
  dripGap: 0.09,     // seconds between drips
  dryMin: 0.25,      // seconds out of the water before going back in splashes again (no splash per bob at the surface)
};
// how heavy each kind of thing reads in the water (scales the splash)
export const MASS = { player: 1, mob: 1, item: 0.35, arrow: 0.3, projectile: 0.4, block: 0.9 };

export const isWater = (id) => { const d = id > 0 ? BLOCKS[id] : null; return !!(d && d.liquid && (d.fluid ? d.fluid === 'water' : /water/.test(d.name))); };
// the edge: dry -> wet while moving down (or fast sideways); `was` undefined means "first seen", which never splashes
export function entered(was, now, vy, vh = 0) { return was === false && now === true && impactSpeed(vy, vh) >= SPLASH.minSpeed; }
export const impactSpeed = (vy, vh = 0) => Math.max(-(vy || 0), 0.5 * (vh || 0));
// 0..1.5 splash size from the impact speed and how heavy the thing is
export function impact(vy, vh = 0, mass = 1) {
  const s = Math.min(1, Math.max(0, impactSpeed(vy, vh) - SPLASH.minSpeed) / (SPLASH.fullSpeed - SPLASH.minSpeed));
  return Math.min(1.5, (0.15 + 0.85 * s) * mass);
}
// classic-modest counts for a splash of `size` at particle rate R (Options; phones half)
export function counts(size, R = 1) {
  const r = (k) => Math.max(0, Math.round(k * R));
  return { drops: Math.max(size > 0 ? 2 : 0, r(3 + 15 * size)), foam: r(2 + 5 * size), bubbles: size >= 0.3 ? r(2 + 6 * size) : 0, rings: size > 0.7 ? 2 : 1 };
}
// the top of the water column at (x, y, z): the surface the splash sits on (water tops are 7/8 of a block)
export function surfaceY(w, x, y, z) {
  const fx = Math.floor(x), fz = Math.floor(z); let sy = Math.floor(y);
  if (!isWater(w.get(fx, sy, fz))) { if (isWater(w.get(fx, sy - 1, fz))) sy--; else return y; }
  for (let k = 0; k < 8 && isWater(w.get(fx, sy + 1, fz)); k++) sy++;
  return sy + 0.875;
}

export class Splashes {
  constructor(game) { this.game = game; this.wet = new WeakMap(); this.sndT = 0; this.dripT = 0; this.t = 0; this.lastAt = -1; this.count = 0; this.dt = 0; }
  rate() { return this.game.ambientFx?.rate?.() ?? 1; }
  on() { return this.game.settings?.particles !== 'off'; }
  // one splash at (x, surf, z): particles + (optionally) a sound
  at(x, y, z, size, o = {}) {
    const g = this.game, P = g.particles; this.count++;
    if (o.player) this.lastAt = this.t;   // ambientfx.js diving() skips its own ring when the feet just splashed
    if (P?.waterSplash && this.on()) P.waterSplash(x, y, z, size, counts(size, this.rate()), { r: o.r ?? 0.3, under: o.under !== false });
    if (o.sound && g.audio?.sfx && this.t - this.sndT >= SPLASH.soundGap) {
      this.sndT = this.t;
      const pos = { x, y, z };
      if (size > 0.75) g.audio.sfx('dive', { pos, size: 1 + 2.5 * Math.min(1, size) });
      else g.audio.sfx('splash', { pos, size: Math.max(0.15, size * 2) });
    }
  }
  // one watched thing: splash on the dry -> wet edge
  watch(obj, x, y, z, vy, vh, kind, o = {}) {
    const w = this.game.world, now = isWater(w.get(Math.floor(x), Math.floor(y), Math.floor(z)));
    let st = this.wet.get(obj); if (!st) { this.wet.set(obj, st = { wet: now, dry: now ? 0 : SPLASH.dryMin }); return false; }   // first seen: never a splash
    const was = st.wet, dry = st.dry; st.wet = now; st.dry = now ? 0 : dry + this.dt;
    if (!entered(was, now, vy, vh) || dry < SPLASH.dryMin) return false;
    this.at(x, surfaceY(w, x, y, z) + 0.02, z, impact(vy, vh, MASS[kind] * (o.mass ?? 1)), { sound: o.sound !== false, player: kind === 'player', r: o.r, under: kind === 'player' || kind === 'mob' || kind === 'block' });
    return true;
  }
  update(dt) {
    const g = this.game, w = g.world, p = g.player; this.t += dt; this.dt = dt;
    if (!w || !p || !g.playing) return;
    const px = p.pos.x, py = p.pos.y, pz = p.pos.z, D2 = SPLASH.maxDist * SPLASH.maxDist;
    const near = (q) => { const dx = q.x - px, dy = q.y - py, dz = q.z - pz; return dx * dx + dy * dy + dz * dz < D2; };
    const vh = (v) => Math.hypot(v.x || 0, v.z || 0);
    // the player: the feet cross the surface (audio.js already plays the entry sound for the player)
    if (!p.flying) this.watch(p, px, py + 0.1, pz, p.vel?.y, vh(p.vel || {}), 'player', { sound: false, r: 0.45 });
    else this.wet.set(p, { wet: isWater(w.get(Math.floor(px), Math.floor(py + 0.1), Math.floor(pz))), dry: 1 });
    const E = g.entities;
    if (E) {
      for (const e of E.list || []) if (!e.dead && e.pos && near(e.pos) && !e.def?.fly) this.watch(e, e.pos.x, e.pos.y + 0.1, e.pos.z, e.vel?.y, vh(e.vel || {}), 'mob', { mass: Math.min(2, Math.max(0.4, (e.def?.w || e.w || 0.6) / 0.6)), r: Math.max(0.2, (e.def?.w || e.w || 0.6) * 0.6) });
      for (const d of E.drops || []) if (d.pos && near(d.pos)) this.watch(d, d.pos.x, d.pos.y, d.pos.z, d.vel?.y, vh(d.vel || {}), 'item', { r: 0.12 });
      for (const q of E.projectiles || []) if (q.pos && !q.stuck && near(q.pos)) this.watch(q, q.pos.x, q.pos.y, q.pos.z, q.vel?.y, vh(q.vel || {}), q.kind === 'arrow' ? 'arrow' : 'projectile', { r: 0.1 });
      for (const k of E.primed || []) if (k.pos && near(k.pos)) this.watch(k, k.pos.x, k.pos.y, k.pos.z, k.vel?.y, vh(k.vel || {}), 'block', { r: 0.45 });
    }
    // swimming fast at the surface: small trailing drips
    if (p.inWater && !p.headInWater && !p.onGround && this.on()) {
      const sp = vh(p.vel || {});
      if (sp > SPLASH.dripSpeed && (this.dripT -= dt) <= 0) {
        this.dripT = SPLASH.dripGap / Math.min(2, sp / SPLASH.dripSpeed);
        const s = surfaceY(w, px, py + 0.1, pz), ux = p.vel.x / sp, uz = p.vel.z / sp;
        if (Math.abs(s - py) < 1.4) g.particles?.waterDrip?.(px - ux * 0.35, s + 0.03, pz - uz * 0.35, -ux * 0.02, -uz * 0.02, Math.max(1, Math.round(2 * this.rate())));
      }
    } else this.dripT = 0;
  }
  // a falling block landed at yLand after falling from yFrom through the column at (x, z): splash where it met water
  fallInto(x, yFrom, yLand, z) {
    const w = this.game.world; if (!w || isWater(w.get(x, yFrom + 1, z))) return false;   // it fell inside the water: no splash
    for (let y = yFrom - 1; y >= yLand; y--) if (isWater(w.get(x, y, z)) && !isWater(w.get(x, y + 1, z))) {
      this.at(x + 0.5, y + 0.895, z + 0.5, impact(-Math.min(1.2, Math.sqrt(0.08 * (yFrom - y))), 0, MASS.block), { sound: true, r: 0.45 });
      return true;
    }
    return false;
  }
  // a rain drop on open water (ambientfx.js rain loop): a tiny pip
  pip(x, y, z) { if (this.on()) this.game.particles?.waterPip?.(x, y, z); }
}
