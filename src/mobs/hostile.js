// WP5 hostile roster: biome variants (dune, frost, bog, tide walkers), the bog crone, the splitting gel cube,
// the night flyer, the stone mite and the vein crawler. Also the shared box-model builders and fight helpers
// that folk.js, raiders.js and realm.js use. Main thread only (three.js); registers into MOBS and AI.
import * as THREE from '../../vendor/three.module.js';
import { BLOCKS, BY_NAME as B } from '../blocks.js';
import { MOBS } from '../entities.js';
import { AI, system } from '../registry.js';
import { difficulty } from '../spawns.js';
import { hitFx } from '../effects.js';
import '../gameplay_blocks.js';                // workstation and shard ids (it also registers ../content/mobs.js)

// ---------- models (plain coloured boxes; one material per mesh so the hurt tint never bleeds between mobs) ----------
const GEO = {};
export function mat(c, glow, opacity) {
  const m = new THREE.MeshLambertMaterial({ color: c, emissive: glow ? new THREE.Color(c) : 0x000000, emissiveIntensity: glow ? 0.7 : 0 });
  if (opacity !== undefined) { m.transparent = true; m.opacity = opacity; m.depthWrite = false; }
  return m;
}
export function cube(w, h, d, c, glow, opacity) {
  const k = w + ',' + h + ',' + d;
  return new THREE.Mesh(GEO[k] ||= new THREE.BoxGeometry(w / 16, h / 16, d / 16), mat(c, glow, opacity));
}
function limb(w, h, d, c, x, y, z) {
  const piv = new THREE.Group(); piv.position.set(x / 16, y / 16, z / 16);
  const m = cube(w, h, d, c); m.position.y = -h / 32; piv.add(m); return piv;
}
// eyes on the front (-z) face of a head part
function eyes(head, y, half, col, glow, sep = 2, size = 1.4) {
  for (const sx of [-1, 1]) { const m = cube(size, 1, 0.6, col, glow); m.position.set(sx * sep / 16, y / 16, -(half + 0.3) / 16); head.add(m); }
}
// o: { skin, shirt, pants, eye, s, arm, robe, nose, hat, hatc, cap, glow, forward }
export function biped(o) {
  const g = new THREE.Group();
  const body = cube(8, o.robe ? 18 : 12, 4.5, o.shirt, o.glow); body.position.set(0, (o.robe ? 15 : 18) / 16, 0); g.add(body);
  const head = new THREE.Group(); head.position.set(0, 24 / 16, 0);
  const hm = cube(8, o.tall ? 10 : 8, 8, o.skin, o.glow); hm.position.y = (o.tall ? 5 : 4) / 16; head.add(hm);
  eyes(head, 4.5, 4, o.eye || '#101010', o.glow);
  if (o.nose) { const n = cube(2, 4, 2, o.skin); n.position.set(0, 2 / 16, -5 / 16); head.add(n); }
  if (o.hat) { const h = cube(10, 2, 10, o.hat); h.position.y = 8.5 / 16; head.add(h); if (o.hatc) { const c = cube(4, 4, 4, o.hatc); c.position.y = 11 / 16; head.add(c); } }
  if (o.cap) { const c = cube(8.6, 3, 8.6, o.cap); c.position.y = 7 / 16; head.add(c); }
  g.add(head);
  const legs = [limb(4, 12, 4, o.pants, -2, 12, 0), limb(4, 12, 4, o.pants, 2, 12, 0)];
  const aw = o.arm || 4;
  const arms = o.folded ? [] : [limb(aw, 12, aw, o.armc || o.skin, -6, 24, 0), limb(aw, 12, aw, o.armc || o.skin, 6, 24, 0)];
  if (o.folded) { const f = cube(12, 4, 4, o.armc || o.shirt); f.position.set(0, 18 / 16, -3 / 16); g.add(f); }
  legs.forEach(l => g.add(l)); arms.forEach(a => g.add(a));
  if (o.forward) arms.forEach(a => (a.rotation.x = -Math.PI / 2));
  if (o.held) { const h = cube(1.5, 1.5, 14, o.held); h.position.set(0, -10 / 16, -6 / 16); arms[1]?.add(h); }
  g.scale.setScalar(o.s || 1);
  return { root: g, head, legs, arms };
}
// o: { body, head, eye, bw, bh, bl, hw, hh, hd, leg, lw, legc, s, tusk, horn, legs6 }
export function quad(o) {
  const g = new THREE.Group();
  const body = cube(o.bw, o.bh, o.bl, o.body); body.position.set(0, (o.leg + o.bh / 2) / 16, 0); g.add(body);
  const head = new THREE.Group(); head.position.set(0, (o.leg + o.bh * 0.75) / 16, -o.bl / 32);
  const hm = cube(o.hw, o.hh, o.hd, o.head || o.body); hm.position.set(0, 0, -o.hd / 32); head.add(hm);
  eyes(head, o.hh / 6, o.hd, o.eye || '#101010', o.glowEye, o.hw / 4);
  head.children.slice(-2).forEach(m => (m.position.z -= o.hd / 32));
  if (o.tusk) for (const sx of [-1, 1]) { const t = cube(1, 3, 1, o.tusk); t.position.set(sx * o.hw / 40, -o.hh / 32, -o.hd / 16 - 0.03); head.add(t); }
  if (o.horn) for (const sx of [-1, 1]) { const t = cube(2, 6, 2, o.horn); t.position.set(sx * o.hw / 36, o.hh / 28, -o.hd / 32); t.rotation.z = sx * 0.5; head.add(t); }
  g.add(head);
  const legs = [], lx = o.bw / 2 - o.lw / 2, lz = o.bl / 2 - o.lw / 2;
  const rows = o.legs6 ? [-1, 0, 1] : [-1, 1];
  for (const sz of rows) for (const sx of [-1, 1]) { const l = limb(o.lw, o.leg, o.lw, o.legc || o.body, sx * lx, o.leg, sz * lz); g.add(l); legs.push(l); }
  g.scale.setScalar(o.s || 1);
  return { root: g, head, legs, arms: [] };
}
export function blobModel(px, col, core, eye) {
  const g = new THREE.Group();
  const outer = cube(px, px, px, col, false, 0.55); outer.position.y = px / 32; g.add(outer);
  const inner = cube(px * 0.6, px * 0.6, px * 0.6, core); inner.position.y = px / 32; g.add(inner);
  const head = new THREE.Group(); head.position.y = px / 32; eyes(head, px / 8, px * 0.3, eye || '#103010', false, px / 6, px / 8); g.add(head);
  return { root: g, head, legs: [], arms: [], body: outer };
}

// ---------- fight helpers ----------
export const isFolk = e => !!e.def.folk && !e.dead;
export function nearestMob(E, e, r, pred) {
  let best = null, bd = r;
  for (const o of E.list) {
    if (o === e || o.dead || !pred(o)) continue;
    const ex = o.pos.x - e.pos.x, ey = o.pos.y - e.pos.y, ez = o.pos.z - e.pos.z, d = Math.sqrt(ex * ex + ey * ey + ez * ez);   // (not Math.hypot: it allocates per call in V8; round 5)
    if (d < bd) { bd = d; best = o; }
  }
  return best ? { e: best, d: bd } : null;
}
// melee damage onto the player or another mob; `onHit` effects follow the blow
export function strike(E, e, t, dmg, knock = 0.4) {
  const g = E.game, p = g.player;
  if (t === p) { p.hurt(dmg, e.def.display, e.pos, e); if (e.def.onHit) hitFx(p, e.def.onHit, difficulty(g)); return; }
  t.lastHitBy = e; t.lastHitAt = g.ticks;
  E.damage(t, dmg, e.pos, knock);
  if (e.def.onHit && t.fx) for (const [n, [l, d]] of Object.entries(e.def.onHit)) t.fx.add(n, l, d);
}
// mob effects tick in entities.js tick now (the hook landed); kept so AI code and mods can still call it
export function tickFx(e) {}
export function wander(e, c, home, rad = 12, chance = 0.6) {
  const ai = e.ai;
  if (ai.t <= 0) {
    ai.t = 60 + Math.random() * 120;
    let a = Math.random() * 6.283;
    if (home && Math.hypot(home[0] - e.pos.x, home[2] - e.pos.z) > rad) a = Math.atan2(home[0] - e.pos.x, home[2] - e.pos.z);
    const go = Math.random() < chance; ai.wx = go ? Math.sin(a) : 0; ai.wz = go ? Math.cos(a) : 0;
  }
  // walked into a wall or fence: the stroll ends there and it stands a while (no shoving at it, no hopping)
  const mv = ai.wlx === undefined ? 1 : Math.hypot(e.pos.x - ai.wlx, e.pos.z - ai.wlz); ai.wlx = e.pos.x; ai.wlz = e.pos.z;
  ai.wblk = (ai.wx || ai.wz) && mv < 0.015 ? (ai.wblk || 0) + 1 : 0;
  if (ai.wblk > 8) { ai.wx = ai.wz = 0; ai.wblk = 0; ai.t = 40 + Math.random() * 80; }
  if (ai.wx || ai.wz) c.face(ai.wx, ai.wz);
  return { mx: ai.wx, mz: ai.wz };
}
// choose the closest of the player (when the built-in `target` says so) and any mob matching `prey`; walk to it, hit it
export function hunt(E, e, c, { prey, range = 16, reach, keep, cd } = {}) {
  const p = c.game.player, ai = e.ai;
  let t = null, td = 1e9;
  if (c.target) { t = p; td = c.dist; }
  if (prey) { const m = nearestMob(E, e, Math.min(td, range), prey); if (m) { t = m.e; td = m.d; } }
  if (!t) return null;
  const dx = t.pos.x - e.pos.x, dz = t.pos.z - e.pos.z, dy = t.pos.y - e.pos.y;
  c.face(dx, dz);
  const R = reach ?? 1.6 + e.def.w / 2;
  if (td < R && ai.cd === 0 && Math.abs(dy) < 2.2) { strike(E, e, t, e.def.damage, e.def.knock ?? 0.4); ai.cd = cd ?? e.def.atkCd ?? 20; e.attackAnim = 8; }
  if (keep && td < keep) return { mx: -dx, mz: -dz, t, td };
  return { mx: dx, mz: dz, t, td };
}
// ranged: bow arrows at the player (projectiles only hit the player until entities.js lets them hit mobs)
export function shootAt(E, e, c, power = 0.7, sound) {
  const from = e.pos.clone(); from.y += 1.5;
  const aim = new THREE.Vector3(c.dx, c.dy + 1.2 + c.dist * 0.06, c.dz);
  E.shoot('arrow', from, aim, e, power, sound);
  const pr = E.projectiles[E.projectiles.length - 1];
  if (pr && e.def.arrowFx) pr.fx = e.def.arrowFx;           // read by the projectile hit hook (see README WP5)
  return pr;
}
export const V3 = THREE.Vector3;

function def(name, o) { MOBS[name] = Object.assign({ display: name, w: 0.6, h: 1.95, health: 20, speed: 0.1, xp: 5, drops: [], dims: [0] }, o); return MOBS[name]; }

// ---------- generic AIs ----------
AI.hunter = (E, e, c) => { tickFx(e); return hunt(E, e, c, { prey: e.def.huntsFolk ? isFolk : null }) || wander(e, c); };
AI.archer2 = (E, e, c) => {
  tickFx(e);
  if (!c.target) return wander(e, c);
  c.face(c.dx, c.dz);
  if (e.ai.cd === 0 && c.dist < 16) { e.ai.cd = e.def.atkCd || 40; shootAt(E, e, c); }
  return c.dist > 10 ? { mx: c.dx, mz: c.dz } : c.dist < 6 ? { mx: -c.dx, mz: -c.dz } : { mx: 0, mz: 0 };
};

// ---------- biome variants ----------
def('dune_walker', { display: 'Dune Walker', health: 20, ai: 'hunter', damage: 3, hostile: true, undead: true, huntsFolk: true, onHit: { hunger: [1, 140] },
  drops: [[B.raw_meat, 0, 2, 1], [B.iron_ingot, 1, 1, 0.03], [B.sand, 0, 1, 0.3]],
  model: () => biped({ skin: '#b89a6a', shirt: '#8a6a40', pants: '#6a5030', eye: '#2a1a08', forward: true, s: 1.06 }) });
def('frost_archer', { display: 'Frost Archer', h: 1.99, ai: 'archer2', damage: 3, hostile: true, undead: true, burns: true, arrowFx: [['slow', 1, 600]],
  drops: [[B.bone, 0, 2, 1], [B.arrow, 0, 2, 1]],
  model: () => biped({ skin: '#d8e4e8', shirt: '#7a9aa8', pants: '#5a7a88', eye: '#1a2a3a', arm: 2, cap: '#9ab8c4' }) });
def('bog_archer', { display: 'Bog Archer', h: 1.99, ai: 'archer2', damage: 3, hostile: true, undead: true, burns: true, health: 16, arrowFx: [['poison', 1, 80]], atkCd: 50,
  drops: [[B.bone, 0, 2, 1], [B.arrow, 0, 2, 1], [B.brown_mushroom ?? B.bone, 0, 1, 0.3]],
  model: () => biped({ skin: '#a8b48a', shirt: '#4a6a3a', pants: '#3a5a2a', eye: '#203018', arm: 2, cap: '#3a6a2a' }) });
def('tidewalker', { display: 'Tide Walker', ai: 'swimmer', damage: 3, hostile: true, undead: true, burns: true, huntsFolk: true, speed: 0.09,
  drops: [[B.raw_meat, 0, 2, 1], [B.tide_scale, 0, 1, 0.08], [B.tide_fork, 1, 1, 0.03]],
  onSpawn: (E, e) => { if (Math.random() < 0.0625) { e.fork = true; const f = cube(1.5, 1.5, 16, '#4a8a8a'); f.position.set(0, -10 / 16, -6 / 16); e.model.arms[1]?.add(f); } },
  model: () => biped({ skin: '#5a8a8a', shirt: '#3a6a6a', pants: '#2a4a5a', eye: '#a0f0ff', forward: true }) });
AI.swimmer = (E, e, c) => {
  tickFx(e);
  const inW = E.inWater(e), h = hunt(E, e, c, { prey: isFolk, reach: e.fork ? 0 : undefined });
  if (h) {
    if (inW) e.vel.y += Math.sign(h.t.pos.y - e.pos.y) * 0.03;                  // swim up or down to the prey
    if (e.fork && h.t === c.game.player && h.td < 14 && h.td > 3 && e.ai.cd === 0) {
      e.ai.cd = 60; const pr = shootAt(E, e, c, 1.0); if (pr) pr.dmg = 8;
    }
    return h;
  }
  if (inW) e.vel.y += (Math.random() - 0.52) * 0.02;
  return wander(e, c);
};

// ---------- the bog crone: throws brews, drinks one when hurt ----------
const BREWS = [['slow', 1, 160, 0x6a7a9a], ['poison', 1, 120, 0x4a8a2a], ['weakness', 1, 400, 0x4a4a5a], ['decay', 1, 60, 0x2a2a2a]];
def('bog_crone', { display: 'Bog Crone', health: 26, ai: 'crone', damage: 0, hostile: true, speed: 0.08, xp: 5,
  drops: [[B.glass ?? B.stick, 0, 2, 0.6], [B.sunshard_dust, 0, 2, 0.5], [B.spore_sac, 0, 2, 0.5], [B.stick, 0, 2, 0.5]],
  model: () => biped({ skin: '#8a9a6a', shirt: '#3a2a4a', pants: '#2a1a3a', eye: '#40ff60', robe: true, nose: true, hat: '#1a1a24', hatc: '#2a2a34', folded: true }) });
AI.crone = (E, e, c) => {
  tickFx(e);
  const g = c.game, p = g.player, ai = e.ai;
  if (e.health < e.def.health * 0.6 && !(ai.drink > 0)) { ai.drink = 300; e.health = Math.min(e.def.health, e.health + 6); g.particles.burst(e.pos.x, e.pos.y + 1.8, e.pos.z, 0xff7ab0, 10); }
  if (ai.drink > 0) ai.drink--;
  if (!c.target) return wander(e, c);
  c.face(c.dx, c.dz);
  if (ai.cd === 0 && c.dist < 10) {
    ai.cd = 60 + Math.random() * 40; e.attackAnim = 8;
    const brew = c.dist < 3 ? BREWS[3] : p.fx?.level('slow') ? BREWS[1 + (Math.random() * 3 | 0)] : BREWS[0];
    g.particles.burst(p.pos.x, p.pos.y + 1, p.pos.z, brew[3], 18, 0.3);
    g.audio.play('glass');
    if (brew[0] === 'decay') p.hurt(4, e.def.display, e.pos); else p.fx?.add(brew[0], brew[1], brew[2]);
  }
  return c.dist > 8 ? { mx: c.dx, mz: c.dz } : c.dist < 4 ? { mx: -c.dx, mz: -c.dz } : { mx: 0, mz: 0 };
};

// ---------- the gel cube: hops, splits into smaller cubes when it dies ----------
const GEL = [['gel_cube_s', 8, 1, 0, 0.51], ['gel_cube_m', 16, 4, 2, 1.02], ['gel_cube_l', 32, 16, 4, 2.04]];
GEL.forEach(([name, px, hp, dmg, w], i) => def(name, { display: 'Gel Cube', w, h: w, health: hp, ai: 'hopper', damage: dmg, hostile: dmg > 0, speed: 0.1, xp: i + 1,
  splits: i ? GEL[i - 1][0] : null, drops: i ? [] : [[B.gel_bead, 0, 2, 1]],
  model: () => blobModel(px, '#6ad86a', '#3a9a3a') }));
// splitting: 2-4 smaller cubes where a bigger one died
export function splitCount(rand = Math.random) { return 2 + Math.floor(rand() * 3); }

// ---------- the night flyer: hunts players who have not slept for three days ----------
def('hushwing', { display: 'Hushwing', w: 0.9, h: 0.5, health: 20, ai: 'swooper', damage: 2, hostile: true, undead: true, burns: true, fly: true, speed: 0.12, xp: 5,
  drops: [[B.dusk_membrane, 0, 1, 1]],
  model: () => {
    const g = new THREE.Group(), body = cube(5, 3, 9, '#3a4a7a'); body.position.y = 0.2; g.add(body);
    const head = new THREE.Group(); head.position.set(0, 0.22, -0.32); const hm = cube(7, 3, 5, '#3a4a7a'); head.add(hm); eyes(head, 0.5, 2.5, '#80ff60', true, 2); g.add(head);
    const wings = [];
    for (const s of [-1, 1]) { const wp = new THREE.Group(); wp.position.set(s * 0.15, 0.25, 0); const w = cube(12, 1, 8, '#4a5a8a'); w.position.x = s * 0.4; wp.add(w); g.add(wp); wings.push(wp); }
    return { root: g, head, legs: [], arms: [], wings };
  } });
AI.swooper = (E, e, c) => {
  const ai = e.ai, p = c.game.player;
  if (!c.target) { e.vel.x += Math.sin(ai.t * 0.02) * 0.004; e.vel.z += Math.cos(ai.t * 0.02) * 0.004; e.vel.multiplyScalar(0.95); return; }
  ai.swoop = (ai.swoop ?? 140) - 1;
  const want = new V3(c.dx, c.dy + (ai.swoop > 0 ? 12 : 1), c.dz);
  if (ai.swoop > 0) { const a = ai.swoop * 0.05; want.x += Math.cos(a) * 10; want.z += Math.sin(a) * 10; }
  want.normalize().multiplyScalar(ai.swoop > 0 ? 0.025 : 0.06); e.vel.add(want); e.vel.multiplyScalar(0.93);
  c.face(e.vel.x, e.vel.z);
  if (ai.swoop <= 0 && c.dist < 1.5 && ai.cd === 0) { p.hurt(e.def.damage, e.def.display, e.pos); ai.cd = 20; ai.swoop = 120 + Math.random() * 100; }
  if (ai.swoop < -100) ai.swoop = 140;
};

// ---------- the stone mite (crawls out of hollow stone, wakes its kin) and the vein crawler (mines) ----------
def('stone_mite', { display: 'Stone Mite', w: 0.4, h: 0.3, health: 8, ai: 'mite', damage: 1, hostile: true, speed: 0.11, xp: 5,
  model: () => quad({ body: '#8a8f99', head: '#7a7f89', bw: 4, bh: 3, bl: 8, hw: 3, hh: 2, hd: 2, leg: 1, lw: 1, legs6: true, eye: '#202020' }) });
AI.mite = (E, e, c) => {
  const ai = e.ai;
  if (e.health < (ai.hp ?? e.def.health)) wakeKin(c.game, e);                      // hurt: wake the stone around it
  ai.hp = e.health;
  return hunt(E, e, c) || wander(e, c);
};
const HOLLOW = () => [B.hollow_stone, B.hollow_duskstone];
export function wakeKin(g, e, r = 5, max = 4) {
  const w = g.world, hs = HOLLOW(); let n = 0;
  for (let k = 0; k < 40 && n < max; k++) {
    const x = Math.floor(e.pos.x + (Math.random() - 0.5) * r * 2), y = Math.floor(e.pos.y + (Math.random() - 0.5) * r * 2), z = Math.floor(e.pos.z + (Math.random() - 0.5) * r * 2);
    if (hs.includes(w.get(x, y, z))) { w.set(x, y, z, 0); g.entities.spawn('stone_mite', x + 0.5, y, z + 0.5); n++; }
  }
  return n;
}
def('vein_crawler', { display: 'Vein Crawler', w: 0.7, h: 0.5, health: 12, ai: 'hunter', damage: 2, hostile: true, climbs: true, speed: 0.13, onHit: { poison: [1, 140] },
  drops: [[B.string, 0, 2, 1]],
  model: () => quad({ body: '#1a3a4a', head: '#10283a', bw: 7, bh: 4, bl: 8, hw: 6, hh: 5, hd: 5, leg: 5, lw: 1, legs6: true, eye: '#ff3030', glowEye: true }) });

// ---------- old roster: the crawler is calm in daylight, undead walkers hunt folk too ----------
if (MOBS.crawler && MOBS.crawler.ai === 'melee') MOBS.crawler.ai = 'climber';
AI.climber = (E, e, c) => {
  const g = c.game, ai = e.ai;
  if (e.health < (ai.hp ?? e.def.health)) ai.angry = 400;
  ai.hp = e.health;
  if (ai.angry > 0) ai.angry--;
  const lit = g.daylight > 0.5 && g.world.skyExposed(e.pos.x, e.pos.y + 1, e.pos.z);
  if (lit && !(ai.angry > 0)) return wander(e, c);
  return hunt(E, e, c) || wander(e, c);
};
if (MOBS.mirewalker && MOBS.mirewalker.ai === 'melee') Object.assign(MOBS.mirewalker, { ai: 'hunter', undead: true, huntsFolk: true });
if (MOBS.bone_archer) MOBS.bone_archer.undead = true;

// ---------- the system: gel splitting, mites from hollow stone, the sleepless and their flyers ----------
const S = { awake: 0, prevTime: null };
export const FLYER_AFTER = 72000;                        // three days without sleep
export function flyerOdds(awake, rand = Math.random) {   // per 60-second check at night, like the genre's night flyers
  if (awake < FLYER_AFTER) return false;
  return rand() < Math.min(1, (awake - FLYER_AFTER) / FLYER_AFTER + 0.25) * 0.5;
}
function hook(g) {
  if (g.__wp5h === g.events) return; g.__wp5h = g.events;
  g.events.on('kill', (e) => {
    if (e.def.splits) for (let k = splitCount(); k-- > 0;) g.entities.spawn(e.def.splits, e.pos.x + (Math.random() - 0.5) * e.w, e.pos.y + 0.2, e.pos.z + (Math.random() - 0.5) * e.w);
  });
  g.events.on('mine', (was, x, y, z) => {
    if (HOLLOW().includes(was) && g.player.mode !== 'creative') { g.entities.spawn('stone_mite', x + 0.5, y, z + 0.5); }
  });
}
system({
  name: 'wp5_hostile',
  tick(g) {
    hook(g);
    const p = g.player;
    if (S.prevTime !== null && g.time < S.prevTime && S.prevTime < 23900 && S.prevTime > 12000) S.awake = 0;   // slept through the night
    S.prevTime = g.time;
    if (p.dead) S.awake = 0; else S.awake++;
    if (g.ticks % 1200 !== 600 || g.world.dim !== 0 || difficulty(g) === 'peaceful') return;
    if (g.daylight < 0.35 && p.mode !== 'creative' && g.world.skyExposed(p.pos.x, p.pos.y + 1.6, p.pos.z) && flyerOdds(S.awake)) {
      const n = 1 + Math.floor(Math.random() * ({ easy: 1, normal: 2, hard: 3 }[difficulty(g)] || 2));
      for (let k = 0; k < n; k++) g.entities.spawn('hushwing', p.pos.x + (Math.random() - 0.5) * 10, p.pos.y + 20 + Math.random() * 10, p.pos.z + (Math.random() - 0.5) * 10);
    }
  },
  save() { return { awake: S.awake }; },
  load(o) { S.awake = o?.awake || 0; S.prevTime = null; },
});
export const HOSTILE_STATE = S;
