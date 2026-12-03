// Lore & realms: the classic roles of the Ember Realm's fallen people and beasts, under our own names and story
// (src/lore/saga.js). Numbers come from src/balance.js REALM (classic Java values). Main thread only.
//
//   ember_haggler   piglin: hostile unless you wear gold; barters a gold ingot for 6 s (classic 459-weight table);
//                   angry 30 s when gold is mined or a chest opened within 16; greys after 15 s out of the realm
//   cinder_thane    piglin brute: 50 hp, golden axe 13, always hostile, never barters; keeps the bastions
//   greyed_haggler  zombified piglin: neutral until hit, the whole band within 20 then hunts for 30 s
//   cinder_boar     hoglin: 40 hp, 3-8 and an upward toss; breeds on ember fungus; shuns glimmer fungus, gates and
//                   soul anchors within 7; greys after 15 s out of the realm
//   greyed_boar     zoglin: hunts everything that moves
//   lampwraith      blaze: hovers, a volley of three fire bolts (5), melee 6; drops 0-1 ember core; fortress spawners
//   cinder_imp      ghast: 10 hp, 0-1 wail tear, 0-2 blast powder (the classic drops; cores now come from wraiths)
//   cinder_skeleton wither skeleton: stone-sword 8, wither 10 s, skull 2.5%, coal 1/3
import * as THREE from '../../vendor/three.module.js';
import { BY_NAME as B, ITEMS } from '../blocks.js';
import '../gameplay_blocks.js';
import { MOBS } from '../entities.js';
import { AI, system } from '../registry.js';
import { REALM } from '../balance.js';
import { SPECIES, makeBaby } from '../animals.js';
import { HOOKS } from '../registry.js';
import { BLOCKS } from '../blocks.js';
import { rayAABB } from '../physics.js';
import { DISPENSE } from '../systems/parity/glimmer.js';
import { REALM_STATE } from './realm.js';
import { shapeless } from '../recipes.js';
import { SERVICES } from '../registry.js';
import '../systems/parity/ai/more.js';                                    // SERVICES.nav, fly3D (the parity AI package)
import { fly3D } from '../systems/parity/ai/more.js';
import { lineOfSight } from '../systems/parity/ai/brain.js';
import { addSpawn } from '../spawns.js';
import { code as potionCode } from '../brewing.js';
import { biped, quad, cube, hunt, wander, strike, nearestMob } from './hostile.js';
import { BARTER, barterRoll } from './realm.js';
import { depthFind } from '../deep/depth.js';
import './realm.js';

const H = REALM.haggler, BO = REALM.boar;
const def = (name, o) => (MOBS[name] = Object.assign({ display: name, w: 0.6, h: 1.95, health: 20, speed: 0.1, xp: 5, drops: [], dims: [1] }, o));
const drops = tbl => Object.entries(tbl).filter(([n]) => B[n] !== undefined).map(([n, [a, b, ch]]) => [B[n], a, b, ch]);

// ---------- the barter: classic table, ids resolved late (balance.js REALM.barter) ----------
export function barterStack(r) {
  if (!r) return null;
  const extra = {};
  if (r.ench) extra.ench = r.ench;
  return { id: r.id, n: r.n, dmg: r.dmg, extra: Object.keys(extra).length ? extra : undefined };
}
const GOLD_ARMOR = new Set(['golden_helmet', 'golden_chestplate', 'golden_leggings', 'golden_boots']);
export const wearsGold = p => !!p?.armor?.some(a => a && GOLD_ARMOR.has(ITEMS[a.id]?.name));
const GOLD_BLOCKS = () => new Set(['gold_block', 'gold_ore', 'deep_gold_ore', 'dusk_gold_ore', 'cinder_gold_ore', 'raw_gold_block', 'gilded_soot_stone', 'gilded_ashen_bricks'].map(n => B[n]).filter(v => v !== undefined));
let GOLD = null;
export const isGoldBlock = id => (GOLD ||= GOLD_BLOCKS()).has(id);

// anger the bands near (x,z): piglins within 16 of a mined gold block or an opened chest
export function angerNear(E, x, y, z, range = H.angerRange) {
  let n = 0;
  for (const o of E.list) if (!o.dead && (o.type === 'ember_haggler' || o.type === 'cinder_thane') && Math.hypot(o.pos.x - x, o.pos.y - y, o.pos.z - z) <= range) { o.ai.angry = H.angerTicks; o.ai.barter = 0; n++; }
  return n;
}

// ---------- greying: a realm-born creature out of its realm turns after 15 s ----------
function greyOut(E, e, into, ticks) {
  const g = E.game;
  if (g.world.dim === 1 || e.deep) { e.ai.away = 0; return false; }   // e.deep: born in the Deep (src/deep/living.js), the dark below is their realm
  if ((e.ai.away = (e.ai.away || 0) + 1) < ticks) return false;
  const n = E.spawn(into, e.pos.x, e.pos.y, e.pos.z);
  if (n) { n.yaw = e.yaw; if (e.age < 0) { n.age = e.age; n.w *= 0.5; n.h *= 0.5; n.mesh?.scale?.multiplyScalar?.(0.5); } n.persist = e.persist; }
  g.particles?.burst?.(e.pos.x, e.pos.y + 1, e.pos.z, 0x9a9a9a, 24, 0.25);
  E.remove(e);
  return true;
}

// ---------- movement on the shared navigation (SERVICES.nav, src/systems/parity/ai/nav.js) ----------
// go: walk a real path to a point (steps, gaps, no drops into lava); away: a point `d` blocks away from (fx, fz)
// that the path search can reach; roam: a slow wander with a home and a herd/band centre to keep near.
const NAVS = () => SERVICES.nav;
function turn(e, mx, mz) { if (!mx && !mz) return; const want = Math.atan2(-mx, -mz); let d = want - (e.yaw || 0); d = Math.atan2(Math.sin(d), Math.cos(d)); e.yaw = (e.yaw || 0) + Math.max(-0.35, Math.min(0.35, d)); }
export function go(c, e, tx, ty, tz, spd = 1) {
  const N = NAVS(); e.ai.spd = spd;
  if (!N) { const mx = tx - e.pos.x, mz = tz - e.pos.z; c.face(mx, mz); return { mx, mz }; }
  const r = N.navigate(c.game, e, tx, ty, tz);
  if (r.jump && e.onGround) e.vel.y = Math.max(e.vel.y, 0.42);
  turn(e, r.mx, r.mz);
  return { mx: r.mx, mz: r.mz, arrived: r.arrived };
}
export function away(c, e, fx, fz, d = 10, spd = 1.25) {
  let dx = e.pos.x - fx, dz = e.pos.z - fz; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
  const a = e.ai.fleeA ??= (e.id % 7 - 3) * 0.15;                          // each one veers a little its own way
  const x = e.pos.x + (dx * Math.cos(a) - dz * Math.sin(a)) * d, z = e.pos.z + (dx * Math.sin(a) + dz * Math.cos(a)) * d;
  return go(c, e, x, e.pos.y, z, spd);
}
const centreOf = (E, e, type, r) => { let n = 0, x = 0, z = 0; for (const o of E.list) if (o !== e && !o.dead && o.type === type && Math.hypot(o.pos.x - e.pos.x, o.pos.z - e.pos.z) < r) { n++; x += o.pos.x; z += o.pos.z; } return n ? { x: x / n, z: z / n, n } : null; };
export function roam(E, c, e, { home = null, rad = 10, herd = null, herdR = 12, spd = 0.8 } = {}) {
  const ai = e.ai, now = c.game.ticks || 0;
  if (!ai.goal || now > ai.goalT) {
    ai.goalT = now + 100 + ((e.id * 37) % 120);
    if (Math.random() < 0.4) { ai.goal = null; return { mx: 0, mz: 0 }; }
    let bx = e.pos.x, bz = e.pos.z;
    const hc = herd && centreOf(E, e, herd, herdR * 2);
    if (hc && Math.hypot(hc.x - bx, hc.z - bz) > herdR * 0.5) { bx = hc.x; bz = hc.z; }            // keep with the herd / band
    else if (home && Math.hypot(home[0] - bx, home[2] - bz) > rad) { bx = home[0]; bz = home[2]; } // drift home
    const an = Math.random() * 6.283, r = 3 + Math.random() * (rad * 0.6);
    ai.goal = [bx + Math.cos(an) * r, e.pos.y, bz + Math.sin(an) * r];
  }
  if (!ai.goal) return { mx: 0, mz: 0 };
  const r = go(c, e, ai.goal[0], ai.goal[1], ai.goal[2], spd);
  if (r.arrived) ai.goal = null;
  return r;
}
// a melee blow when the target is in reach (classic 20-tick swing)
function blow(E, e, t, dmg, knock = 0.4) {
  const R = 1.6 + (e.def.w || 0.6) / 2, d = Math.hypot(t.pos.x - e.pos.x, t.pos.z - e.pos.z);
  if (d < R && e.ai.cd === 0 && Math.abs(t.pos.y - e.pos.y) < 2.2) { strike(E, e, t, dmg, knock); e.ai.cd = 20; e.attackAnim = 8; return true; }
  return false;
}
const ableP = p => p && !p.dead && p.mode !== 'creative' && p.mode !== 'spectator';
const sight = (g, e, t) => lineOfSight(g, { x: e.pos.x, y: e.pos.y + (e.h || 1.8) * 0.85, z: e.pos.z }, { x: t.pos.x, y: t.pos.y + 1.5, z: t.pos.z });

// ---------- the ember haggler (piglin) ----------
AI.haggler = (E, e, c) => {
  const g = c.game, ai = e.ai, p = g.player, now = g.ticks || 0;
  if (!ai.init) initHaggler(e);
  if (greyOut(E, e, 'greyed_haggler', H.zombifyTicks)) return { mx: 0, mz: 0 };
  // admiring: it stands and turns the ingot over for 6 s, then gives what burns its hands
  if (ai.barter > 0) {
    c.face(c.dx, c.dz); e.look = { x: e.pos.x, y: e.pos.y + 0.6, z: e.pos.z - 0.6 };
    if (--ai.barter === 0) { const st = barterStack(barterRoll()); if (st) E.dropItem(st.id, st.n, e.pos.x, e.pos.y + 1, e.pos.z, st.dmg !== undefined ? Object.assign({ dmg: st.dmg }, st.extra) : st.extra); g.audio?.play?.('pop'); const more = B[depthFind(e.pos.y)]; if (more !== undefined) E.dropItem(more, 1, e.pos.x, e.pos.y + 1, e.pos.z); }
    return { mx: 0, mz: 0 };
  }
  // retreat: the cold flame (soul fire, torches, lanterns, campfires), the greyed, and boars that outnumber the band
  if ((now + e.id) % 20 === 0) {
    ai.fear = repelledAt(g.world, e.pos.x, e.pos.y, e.pos.z, H.soulRange, SOUL_IDS());
    if (!ai.fear) {
      let boars = 0, band = 1, grey = null, bx = 0, bz = 0;
      for (const o of E.list) { if (o === e || o.dead) continue; const d = Math.hypot(o.pos.x - e.pos.x, o.pos.z - e.pos.z); if (d > H.bandRange) continue;
        if (o.type === 'cinder_boar' && !(o.age < 0)) { boars++; bx = o.pos.x; bz = o.pos.z; } else if (o.type === 'ember_haggler' && !(o.age < 0)) band++;
        else if ((o.type === 'greyed_haggler' || o.type === 'greyed_boar') && d < H.greyFear) grey = [o.pos.x, o.pos.z]; }
      ai.fear = grey || (boars > band ? [bx, bz] : null);
    }
  }
  if (ai.fear) return away(c, e, ai.fear[0], ai.fear[1], 10, 1.2);
  // gold on the ground: walk to it (hagglersSeekGold picks it up)
  if (ai.seek && !(ai.angry > 0)) { const d = ai.seek; if (d.n > 0 && E.drops.includes(d)) return go(c, e, d.pos.x, d.pos.y, d.pos.z, 1.1); ai.seek = null; }
  if (e.age < 0) return roam(E, c, e, { herd: 'ember_haggler', rad: 8, spd: 1 });   // the young play near the band, never fight or trade
  // hit by the player: the whole band within 16 stands together
  if (e.health < (ai.hp ?? e.def.health) && !(e.lastHitAt >= now - 2) && c.dist < 8) angerNear(E, e.pos.x, e.pos.y, e.pos.z);
  ai.hp = e.health;
  if (ai.angry > 0) ai.angry--;
  const hostile = ableP(p) && c.dist < 16 && (ai.angry > 0 || !wearsGold(p)) && (ai.angry > 0 || sight(g, e, p));
  if (hostile) {
    if (!ai.called || now - ai.called > 100) { ai.called = now; callBand(E, e); }     // one that has seen you brings the band
    if (ai.bow) {                                                         // crossbow: keep 4-8 off, a bolt when it sees you
      c.face(c.dx, c.dz);
      if (ai.cd === 0 && sight(g, e, p)) { ai.cd = H.crossbowTicks; const from = e.pos.clone(); from.y += 1.5; E.shoot('arrow', from, new THREE.Vector3(c.dx, c.dy + 1.2 + c.dist * 0.04, c.dz), e, H.boltPower); e.attackAnim = 8; }
      if (c.dist > 8) return go(c, e, p.pos.x, p.pos.y, p.pos.z, 1);
      if (c.dist < 4) return away(c, e, p.pos.x, p.pos.z, 4, 1);
      return { mx: 0, mz: 0 };
    }
    blow(E, e, p, e.def.damage);
    return go(c, e, p.pos.x, p.pos.y, p.pos.z, 1.2);
  }
  // a gold ingot held near a calm haggler draws its eye (and it comes closer)
  if (ableP(p) && c.dist < 8 && p.held?.()?.id === B.gold_ingot) { c.face(c.dx, c.dz); return c.dist > 2.5 ? go(c, e, p.pos.x, p.pos.y, p.pos.z, 0.9) : { mx: 0, mz: 0 }; }
  return roam(E, c, e, { home: ai.home, herd: 'ember_haggler', rad: 12 });
};
// call the band: adults within 16 take up the same anger (classic piglins alert their kin)
export function callBand(E, e, range = H.angerRange) {
  let n = 0;
  for (const o of E.list) if (o !== e && !o.dead && (o.type === 'ember_haggler' || o.type === 'cinder_thane') && !(o.age < 0) && Math.hypot(o.pos.x - e.pos.x, o.pos.z - e.pos.z) <= range) { o.ai.angry = Math.max(o.ai.angry || 0, H.angerTicks / 2); n++; }
  return n;
}
function initHaggler(e) {
  const ai = e.ai; ai.init = 1;
  if (!e.persist && Math.random() < H.babyChance) { makeBaby(e); return; }  // classic: 20% are young, and never grow up
  ai.bow = Math.random() < H.crossbowChance;
  const m = e.model?.arms?.[0];
  if (m?.add) { const w = ai.bow ? cube(6, 2, 1, '#6a4a2a') : cube(1, 9, 1, '#f0c040', true); w.position.set(0, -0.5, -0.2); m.add(w); }
}
const haggler = MOBS.ember_haggler;
if (haggler) Object.assign(haggler, {
  health: H.health, damage: H.damage, drops: [],                         // classic: only what it holds (dropped on death below)
  onInteract: ({ game: g, ent: e, stack }) => {
    if (!stack || stack.id !== B.gold_ingot || e.ai.barter > 0 || e.ai.angry > 0 || e.age < 0) return;
    g.player.consumeHeld(); e.ai.barter = H.admireTicks; g.audio?.play?.('pop');
  },
});

// ---------- the cinder thane (piglin brute) ----------
AI.thane = (E, e, c) => {
  const g = c.game, p = g.player;
  if (greyOut(E, e, 'greyed_haggler', H.zombifyTicks)) return { mx: 0, mz: 0 };
  // it keeps the hoard: hunts what comes within 16 and does not stray far from it
  const home = e.ai.home, far = home && Math.hypot(home[0] - e.pos.x, home[2] - e.pos.z) > 24;
  if (ableP(p) && c.dist < 16 && !far && (c.dist < 6 || sight(g, e, p))) { callBand(E, e); blow(E, e, p, e.def.damage); return go(c, e, p.pos.x, p.pos.y, p.pos.z, 1.15); }
  return roam(E, c, e, { home, rad: 8, spd: 0.7 });
};
def('cinder_thane', { display: 'Cinder Thane', ai: 'thane', fireproof: true, w: 0.6, h: 1.95, health: REALM.thane.health, damage: REALM.thane.damage, speed: 0.1, xp: REALM.thane.xp,
  drops: [[B.golden_axe, 1, 1, 0.085]],
  model: () => {
    const m = biped({ skin: '#c8846a', shirt: '#3a1a10', pants: '#2a1608', eye: '#ffd040', nose: true, armc: '#c8846a', cap: '#d8a838', s: 1.05 });
    const axe = cube(1, 12, 1, '#7a5a2a'); axe.position.set(0, -0.55, -0.15); const head = cube(4, 4, 1, '#f0c040', true); head.position.set(0, -0.9, -0.25);
    m.arms?.[0]?.add?.(axe); m.arms?.[0]?.add?.(head);
    return m;
  } });

// ---------- greyed haggler (zombified piglin): neutral, a band's grudge ----------
AI.greyed = (E, e, c) => {
  const g = c.game, ai = e.ai, G = REALM.greyed_haggler, p = g.player;
  if (e.health < (ai.hp ?? e.def.health) && !(ai.angry > 0)) for (const o of E.list) if (o.type === e.type && !o.dead && o.pos.distanceTo(e.pos) < G.groupRange) o.ai.angry = G.angerTicks;
  ai.hp = e.health;
  if (ai.angry > 0) { ai.angry--; if (ableP(p) && c.dist < 40) { blow(E, e, p, e.def.damage); return go(c, e, p.pos.x, p.pos.y, p.pos.z, 1.2); } }
  return roam(E, c, e, { herd: 'greyed_haggler', rad: 12, spd: 0.6 });
};
def('greyed_haggler', { display: 'Greyed Haggler', ai: 'greyed', dims: [0, 1, 2], fireproof: true, health: REALM.greyed_haggler.health, damage: REALM.greyed_haggler.damage, speed: 0.1,
  drops: drops(REALM.greyed_haggler.drops),
  model: () => biped({ skin: '#a8908a', shirt: '#5a4a44', pants: '#3a3030', eye: '#e8e0c8', nose: true, armc: '#8a7a74', cap: '#8a7a5a' }) });

// ---------- the cinder boar (hoglin) ----------
const SOUL_IDS = () => (SOUL_IDS.s ||= new Set(H.soulRepel.map(n => B[n]).filter(v => v !== undefined)));
function repelledAt(w, x, y, z, r = BO.repelRange, only = null) {
  const ids = only || (repelledAt.ids ||= new Set(BO.repel.flatMap(n => [B[n], ...[1, 2, 3, 4].map(k => B[n + '_' + k])]).filter(v => v !== undefined)));
  const X = Math.floor(x), Y = Math.floor(y), Z = Math.floor(z);
  for (let dy = -2; dy <= 3; dy++) for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) if (ids.has(w.get(X + dx, Y + dy, Z + dz))) return [X + dx + 0.5, Z + dz + 0.5];   // the cell centre: flee from where the flame is, not its corner
  return null;
}
export { repelledAt };
AI.boar = (E, e, c) => {
  const g = c.game, ai = e.ai, p = g.player, now = g.ticks || 0;
  if (greyOut(E, e, 'greyed_boar', BO.zombifyTicks)) return { mx: 0, mz: 0 };
  // the herd: one boar hurt brings every adult within 16 (classic hoglin retaliation); the young panic instead
  if (e.hurt === 9) {
    if (e.age < 0) ai.panic = now + 100;
    else for (const o of E.list) if (o.type === 'cinder_boar' && !o.dead && !(o.age < 0) && Math.hypot(o.pos.x - e.pos.x, o.pos.z - e.pos.z) < BO.herdAlert) o.ai.angry = 400;
  }
  if (ai.panic > now) return away(c, e, p.pos.x, p.pos.z, 8, 1.4);
  if (e.age < 0) return roam(E, c, e, { herd: 'cinder_boar', herdR: 6, rad: 6, spd: 1 });   // the young keep close to the herd
  // flee rules: glimmer fungus, gates, soul anchors (within 7); hagglers that outnumber the herd (within 8)
  if ((now + e.id) % 20 === 0) ai.fear = repelledAt(g.world, e.pos.x, e.pos.y, e.pos.z);
  if ((now + e.id) % 20 === 10) {
    let hag = 0, kin = 1, near = null;
    for (const o of E.list) { if (o === e || o.dead) continue; const d = Math.hypot(o.pos.x - e.pos.x, o.pos.z - e.pos.z); if (d > BO.outnumberRange) continue; if (o.type === 'ember_haggler' && !(o.age < 0)) { hag++; near = o; } else if (o.type === 'cinder_boar' && !(o.age < 0)) kin++; }
    if (hag > kin && near) ai.retreat = [near.pos.x, near.pos.z, now + 100];
  }
  if (ai.fear) return away(c, e, ai.fear[0], ai.fear[1], BO.repelRange + 3, 1.2);
  if (ai.retreat && ai.retreat[2] > now) return away(c, e, ai.retreat[0], ai.retreat[1], 10, 1.2);
  if (e.love > 0) return roam(E, c, e, { herd: 'cinder_boar', herdR: 4, rad: 4 });
  if (ai.angry > 0) ai.angry--;
  if (ableP(p) && (c.dist < 16 && (ai.angry > 0 || sight(g, e, p)))) {
    const cd0 = ai.cd;
    if (cd0 === 0 && blow(E, e, p, BO.damageMin + Math.floor(Math.random() * (BO.damageMax - BO.damageMin + 1)), 0.6)) p.vel.y = Math.max(p.vel.y, BO.knockUp);   // the toss
    return go(c, e, p.pos.x, p.pos.y, p.pos.z, 1.2);
  }
  return roam(E, c, e, { herd: 'cinder_boar', herdR: BO.herdRange, rad: 12 });
};
const boar = MOBS.cinder_boar;
if (boar) Object.assign(boar, { ai: 'boar', health: BO.health, xp: BO.xp, drops: drops(BO.drops), knock: 0.6 });
if (SPECIES && !SPECIES.cinder_boar) SPECIES.cinder_boar = { breed: [BO.breed] };

// greyed boar (zoglin): everything that moves
AI.zoglin = (E, e, c) => {
  const g = c.game, p = g.player, now = g.ticks || 0, ai = e.ai;
  if (e.age < 0) return roam(E, c, e, { rad: 6 });
  if (!ai.preyT || now > ai.preyT) {                                        // the nearest thing that moves (the player too)
    ai.preyT = now + 10; let best = ableP(p) && c.dist < 16 ? p : null, bd = best ? c.dist : 16;
    for (const o of E.list) { if (o === e || o.dead || o.def.boss || o.type === 'greyed_boar' || o.type === 'greyed_haggler') continue; const d = Math.hypot(o.pos.x - e.pos.x, o.pos.y - e.pos.y, o.pos.z - e.pos.z); if (d < bd) { bd = d; best = o; } }
    ai.prey = best;
  }
  const t = ai.prey;
  if (t && !t.dead && (t !== p || ableP(p))) {
    if (blow(E, e, t, e.def.damage, 0.6) && t === p) p.vel.y = Math.max(p.vel.y, BO.knockUp);
    return go(c, e, t.pos.x, t.pos.y, t.pos.z, 1.2);
  }
  return roam(E, c, e, { rad: 12 });
};
def('greyed_boar', { display: 'Greyed Boar', ai: 'zoglin', dims: [0, 1, 2], hostile: true, fireproof: true, w: 1.4, h: 1.4, health: REALM.greyed_boar.health,
  damage: Math.round((REALM.greyed_boar.damageMin + REALM.greyed_boar.damageMax) / 2), knock: 0.6, speed: 0.09, xp: REALM.greyed_boar.xp,
  drops: drops(REALM.greyed_boar.drops),
  model: () => quad({ body: '#b8a8a0', head: '#a8988e', bw: 16, bh: 14, bl: 20, hw: 12, hh: 10, hd: 12, leg: 8, lw: 5, tusk: '#f0f0e0', eye: '#e8e8d8', glowEye: true }) });

// ---------- the lampwraith (blaze) ----------
AI.wraith = (E, e, c) => {
  const g = c.game, ai = e.ai, L = REALM.lampwraith, p = g.player, able = c.target, now = g.ticks || 0;
  if (Math.random() < 0.03) g.particles?.spark?.(e.pos.x, e.pos.y + 1, e.pos.z, 0xffa030);
  // it hovers: a 3D path (fly3D) to a station above the target and off to one side, rising and sinking slowly
  let tx, ty, tz;
  if (able) {
    const a = (e.id % 8) / 8 * 6.283 + now / 400, keep = c.dist < L.keepMin ? L.keepMax : Math.min(L.keepMax, Math.max(L.keepMin, c.dist));
    tx = p.pos.x + Math.cos(a) * keep; tz = p.pos.z + Math.sin(a) * keep; ty = p.pos.y + L.hover + Math.sin(now / 30 + e.id) * 1.2;
  } else {
    const h = ai.home ||= [e.pos.x, e.pos.y, e.pos.z];
    tx = h[0] + Math.sin((now + e.id * 31) / 90) * 4; tz = h[2] + Math.cos((now + e.id * 31) / 90) * 4; ty = h[1] + Math.sin((now + e.id * 13) / 40) * 1.5;
  }
  const d = fly3D(g, e, tx, ty, tz), l = Math.hypot(d.x, d.y, d.z) || 1, sp = e.def.speed * 0.35 * Math.min(1, l / 2);
  e.vel.x += d.x / l * sp; e.vel.y += d.y / l * sp; e.vel.z += d.z / l * sp;
  e.vel.multiplyScalar(0.88);
  if (!able) { ai.shots = 0; return { mx: 0, mz: 0 }; }
  c.face(c.dx, c.dz); e.look = { x: p.pos.x, y: p.pos.y + 1.6, z: p.pos.z };
  if (c.dist < 2) blow(E, e, p, L.damage);
  ai.vcd = (ai.vcd ?? L.volleyCooldown) - 1;
  const seen = sight(g, e, p);
  if (ai.vcd <= 0 && c.dist < 48 && !ai.shots && seen) { ai.shots = L.volley; ai.gap = L.windup; ai.vcd = L.volleyCooldown; e.burn = Math.max(e.burn || 0, L.windup + 20); }   // it flares, then fires
  if (ai.shots > 0 && --ai.gap <= 0) {
    if (seen) {
      const from = e.pos.clone().add(new THREE.Vector3(0, 1.3, 0)), spread = c.dist * 0.04;
      E.shoot('fire', from, new THREE.Vector3(c.dx + (Math.random() - 0.5) * spread, c.dy + 1.2 - 1.3, c.dz + (Math.random() - 0.5) * spread), e);
      const pr = E.projectiles?.[E.projectiles.length - 1]; if (pr) pr.dmg = L.fireball;
    }
    ai.shots--; ai.gap = L.volleyGap;
  }
  return { mx: 0, mz: 0 };
};
AI.wraith.paritySafe = true; AI.wraith.parityBody = true;                                            // a flyer: the walking safety layer does not apply
def('lampwraith', { display: 'Lampwraith', ai: 'wraith', hostile: true, fireproof: true, fly: true, w: 0.6, h: 1.8, health: REALM.lampwraith.health, damage: REALM.lampwraith.damage, speed: 0.08, xp: REALM.lampwraith.xp,
  drops: drops(REALM.lampwraith.drops),
  model: () => {
    const g = new THREE.Group(), head = new THREE.Group(); head.position.y = 1.45;
    head.add(cube(8, 8, 8, '#e8b040', true)); g.add(head);
    const eyes = cube(6, 1, 1, '#3a1a08', true); eyes.position.set(0, 0.02, -0.26); head.add(eyes);
    const rods = [];
    for (let k = 0; k < 8; k++) { const a = k / 8 * 6.283, r = cube(2, 8, 2, k % 2 ? '#c8781e' : '#ffd060', true); r.position.set(Math.cos(a) * 0.45, 0.75 + (k % 2) * 0.25, Math.sin(a) * 0.45); g.add(r); rods.push(r); }
    const lamp = cube(3, 3, 3, '#fff0a0', true); lamp.position.y = 0.95; g.add(lamp);
    return { root: g, head, legs: [], arms: [], body: lamp, rods };
  } });

// ---------- classic numbers for the older realm mobs (their defs stay in entities.js) ----------
// magma cube (classic): large 16 hp / 6, medium 4 hp / 4, small 1 hp / 3; each splits in 2-4 of the next size down; the
// small ones drop nothing and deal 3; large and medium may drop magma cream (our ember core, 0-1)
if (MOBS.magma_blob && !MOBS.magma_blob_m) {
  const big = MOBS.magma_blob, mk = (name, w, hp, dmg, xp, splits, dr) => (MOBS[name] = { ...big, display: 'Magma Blob', w, h: w, health: hp, damage: dmg, xp, splits, drops: dr });
  Object.assign(big, { w: 2.04, h: 2.04, health: 16, damage: 6, xp: 4, splits: 'magma_blob_m', drops: [[B.ember_core, 0, 1, 0.25]] });
  mk('magma_blob_m', 1.02, 4, 4, 2, 'magma_blob_s', [[B.ember_core, 0, 1, 0.25]]);
  mk('magma_blob_s', 0.51, 1, 3, 1, null, []);
}
if (MOBS.cinder_imp) Object.assign(MOBS.cinder_imp, { health: REALM.imp.health, xp: REALM.imp.xp, drops: drops(REALM.imp.drops) });
if (MOBS.cinder_skeleton) {
  const C = REALM.charred;
  Object.assign(MOBS.cinder_skeleton, { health: C.health, damage: C.damage, xp: C.xp, onHit: { decay: [1, C.witherTicks] },
    drops: [[B.coal, 1, 1, C.coal], [B.bone, 0, 2, 1], ...(B.ash_skull !== undefined ? [[B.ash_skull, 1, 1, C.skull]] : [])] });
}

// ---------- spawns: fortress bounds (classic weights), bastion residents, the greyed near gates ----------
for (const [type, w] of Object.entries(REALM.fortressSpawns)) if (MOBS[type]) for (const s of ['ember_fortress', 'ember_hall']) addSpawn('ember', 'monster', { type, w: w * 12, n: [1, type === 'lampwraith' ? 2 : 1], structure: s, solid: type !== 'lampwraith', cap: 4 });
addSpawn('ember', 'monster', { type: 'greyed_haggler', w: 20, n: [2, 4], solid: true, cap: 6 });
addSpawn('ember', 'monster', { type: 'cinder_thane', w: 30, n: [1, 1], solid: true, structure: 'bastion', cap: 2 });

// which mob a spawner cage in a realm structure holds (main.js tickCages); null: the caller's default
export function cageMob(dim, kind) {
  if (dim !== 1) return null;
  if (/fortress|ember_hall/.test(kind)) return 'lampwraith';
  if (/bastion/.test(kind)) return 'magma_blob';
  return null;
}

// ---------- events: gold mined and chests opened anger the bands ----------
function hook(g) {
  if (g.__realmFolk === g.events) return; g.__realmFolk = g.events;
  g.events.on('mine', (was, x, y, z) => { if (g.world.dim === 1 && isGoldBlock(was)) angerNear(g.entities, x + 0.5, y + 0.5, z + 0.5); });
  g.events.on('chest', () => { if (g.world.dim === 1) { const p = g.player.pos; angerNear(g.entities, p.x, p.y, p.z); } });
  g.events.on('kill', e => onKill(g, e));
}
// what a realm mob leaves that the drops table cannot say: a haggler's held weapon (8.5% + 1% per looting
// level), a pale shell's husk (50% + 6.25% per looting level), what a haggler had picked up
export function onKill(g, e, rand = Math.random) {
  const L = g.lootBonus || 0, E = g.entities;
  if (e.age < 0) return;
  if (e.type === 'ember_haggler') {
    const w = e.ai.bow ? B.crossbow : B.golden_sword;
    if (w !== undefined && rand() < H.weaponDrop + 0.01 * L) E.dropItem(w, 1, e.pos.x, e.pos.y + 0.5, e.pos.z);
    for (const st of e.ai.kept || []) E.dropItem(st.id, st.n, e.pos.x, e.pos.y + 0.5, e.pos.z, st.extra);
  }
  if (e.type === 'pale_shell' && B.pale_husk !== undefined && rand() < REALM.shell.shellChance + REALM.shell.perLooting * L) E.dropItem(B.pale_husk, 1, e.pos.x, e.pos.y + 0.5, e.pos.z);
}
if (MOBS.pale_shell) MOBS.pale_shell.drops = [];                           // the husk drops in onKill (looting-aware)

// hagglers notice gold on the ground: an ingot is bartered, other golden things are kept
const GOLD_ITEMS = () => (GOLD_ITEMS.s ||= new Set(['gold_ingot', 'gold_block', 'gold_nugget', 'golden_apple', 'golden_carrot', 'golden_sword', 'golden_axe', 'golden_pickaxe', 'golden_shovel', 'golden_hoe', 'golden_helmet', 'golden_chestplate', 'golden_leggings', 'golden_boots', 'gilded_slice', 'raw_gold', 'raw_gold_block', 'golden_barding'].map(n => B[n]).filter(v => v !== undefined)));
export function hagglersSeekGold(E) {
  const G = GOLD_ITEMS();
  for (const e of E.list) {
    if (e.type !== 'ember_haggler' || e.dead || e.age < 0 || e.ai.angry > 0 || e.ai.barter > 0) continue;
    let best = null, bd = 8;
    for (const d of E.drops) { if (!G.has(d.id) || d.n <= 0 || d.age < 20) continue; const dist = Math.hypot(d.pos.x - e.pos.x, d.pos.y - e.pos.y, d.pos.z - e.pos.z); if (dist < bd) { bd = dist; best = d; } }
    e.ai.seek = best;
    if (best && bd < 1.4) {
      if (best.id === B.gold_ingot) { best.n--; e.ai.barter = H.admireTicks; }
      else { (e.ai.kept ||= []).push({ id: best.id, n: best.n, extra: best.extra }); best.n = 0; }
      e.ai.seek = null; E.game.audio?.play?.('pop');
    }
  }
}

// ---------- the imp's fire: a blast on impact (power 1), struck back by a blow ----------
const IMP = REALM.imp;
function tagImpFire(E) {
  for (const pr of E.projectiles) if (!pr.tagged) { pr.tagged = 1; if (pr.kind === 'fire' && pr.owner?.type === 'cinder_imp') { pr.blast = IMP.blast; pr.dmg = IMP.impact; pr.mesh?.scale?.setScalar?.(1.6); } }
}
function burst(E, pr) {
  const i = E.projectiles.indexOf(pr); if (i < 0) return;
  E.projectiles.splice(i, 1); E.group.remove(pr.mesh);
  E.explode(pr.pos.x, pr.pos.y, pr.pos.z, pr.blast, true);
}
function tickImpFire(E) {
  const w = E.game.world;
  for (const pr of [...E.projectiles]) {
    if (!pr.blast) continue;
    const nx = pr.pos.x + pr.vel.x, ny = pr.pos.y + pr.vel.y, nz = pr.pos.z + pr.vel.z, b = w.get(nx, ny, nz);
    if (b > 0 && BLOCKS[b]?.solid) burst(E, pr);
  }
}
HOOKS.projectileHit.push((E, pr, hit) => {
  if (pr.glowT && hit.fx) hit.fx.add('glow', 1, pr.glowT);               // a glimmer arrow marks what it hits
  if (pr.blast) { if (pr.deflected && hit.type === 'cinder_imp') E.damage(hit, IMP.returnDamage, pr.pos, 0.5); burst(E, pr); return true; }
  return undefined;
});
// a blow at a fire bolt in reach sends it back where you look
HOOKS.click.push((g, what) => {
  if (what !== 'attack' || !g.camera || !g.entities) return undefined;
  const cam = g.camera, dir = new THREE.Vector3(0, 0, -1).applyQuaternion(cam.quaternion);
  for (const pr of g.entities.projectiles) {
    if (!pr.blast || pr.deflected) continue;
    const r = 0.6, h = rayAABB(cam.position, dir, [pr.pos.x - r, pr.pos.y - r, pr.pos.z - r], [pr.pos.x + r, pr.pos.y + r, pr.pos.z + r]);
    if (!h || h.t > 4.5) continue;
    pr.vel.copy(dir).multiplyScalar(pr.vel.length() * 1.2); pr.owner = g.player; pr.deflected = true; pr.dmg = IMP.impact;
    g.audio?.play?.('hit'); g.swing = 6;
    return true;
  }
  return undefined;
});

// ---------- glimmer arrows glow; glowing mobs show through walls ----------
function tickGlow(E) {
  for (const e of E.list) {
    const on = !!e.fx?.level?.('glow');
    if (on === !!e._glowing || !e.mesh) continue;
    e._glowing = on;
    e.mesh.traverse?.(o => { if (o.material) for (const m of [].concat(o.material)) { m.depthTest = !on; m.transparent = on || m.transparent; } o.renderOrder = on ? 999 : 0; });
  }
}
// tag fresh player arrows with the glow when the shot used a glimmer arrow (main.js / combat.js set g._glimmerShot)
export function markGlimmer(pr) { if (pr) { pr.glowT = REALM.glimmerArrow.glowTicks; pr.mesh?.material?.color?.setHex?.(0xffe080); } return pr; }

// ---------- the ember charge: a fire starter by hand, a fire bolt from a thrower ----------
const charge = ITEMS[B.ember_charge];
if (charge) charge.useOnBlock = ({ game: g, hit, stack }) => {
  const w = g.world, hd = hit.def;
  if (hd.explosive) { w.set(hit.x, hit.y, hit.z, 0); g.entities.prime(hit.x, hit.y, hit.z, hd.explosive); }
  else {
    const x = hit.x + hit.n[0], y = hit.y + hit.n[1], z = hit.z + hit.n[2];
    if (!g.tryPortal?.(x, y, z) && w.get(x, y, z) === 0 && B.fire !== undefined) w.set(x, y, z, B.fire);
  }
  g.audio?.play?.('ignite'); if (g.player.mode !== 'creative') g.player.consumeHeld();
  return true;
};
DISPENSE.ember_charge = (g, { tx, ty, tz, f, use }) => {
  if (!g.entities?.shoot) return false;
  g.entities.shoot('fire', new THREE.Vector3(tx + 0.5, ty + 0.5, tz + 0.5), new THREE.Vector3(f[0], f[1], f[2]), null);
  use(); return true;
};
DISPENSE.glimmer_arrow = (g, { tx, ty, tz, f, use }) => {
  if (!g.entities?.shoot) return false;
  g.entities.shoot('arrow', new THREE.Vector3(tx + 0.5, ty + 0.5, tz + 0.5), new THREE.Vector3(f[0], f[1] + 0.1, f[2]), null, 1.1);
  markGlimmer(g.entities.projectiles[g.entities.projectiles.length - 1]); use(); return true;
};
// fungi grow only on realm ground (and on what it would root in): placing elsewhere is refused
HOOKS.place.push((g, { place, x, y, z }) => {
  const d = BLOCKS[place]; if (!d?.onlyOn) return undefined;
  const below = BLOCKS[Math.max(0, g.world.get(x, y - 1, z))]?.name;
  return d.onlyOn.includes(below) || below === 'dirt' || below === 'grass' || below === 'farmland' ? undefined : true;
});

// residents: a bastion's bands and boars, a fortress's watch, set down once per structure when you first come near
const RES = { done: {} };
export function placeResidents(g, s, rand = Math.random) {
  const plan = g.gen?.st?.planOf?.(s), want = plan?.residents; if (!want) return 0;
  const w = g.world, y0 = s.y ?? 40, R = Math.max(6, Math.min(s.r || 16, 20) - 3);
  let n = 0;
  for (const [type, count] of Object.entries(want)) for (let k = 0; k < count; k++) for (let t = 0; t < 12; t++) {
    const x = Math.floor(s.x + (rand() - 0.5) * 2 * R), z = Math.floor(s.z + (rand() - 0.5) * 2 * R);
    let y = -1; for (const dy of [1, 10, 13, 19]) if (w.get(x, y0 + dy, z) === 0 && w.get(x, y0 + dy + 1, z) === 0 && w.get(x, y0 + dy - 1, z) > 0 && w.get(x, y0 + dy - 1, z) !== B.lava) { y = y0 + dy; break; }
    if (y < 0) continue;
    const e = g.entities.spawn(type, x + 0.5, y, z + 0.5); if (e) { e.persist = true; e.ai.home = [x, y, z]; n++; }
    break;
  }
  return n;
}
// the Pale City's shells sit where the plan put them (structgen/realm_void.js shellSpots), once per city
function voidResidents(g) {
  const p = g.player.pos, s = g.gen?.structureAt?.(2, Math.floor(p.x), Math.floor(p.z));
  if (!s || (s.kind || s.type) !== 'void_city' || Math.hypot(s.x - p.x, s.z - p.z) > 64) return;
  const plan = g.gen?.st?.planOf?.(s); if (!plan?.shellSpots) return;
  REALM_STATE.cities[s.id] = 1;                                           // the old random placement in realm.js stands down
  if (RES.done['v' + s.id] || !g.world.loadedAt?.(s.x, s.z, s.y ?? 80)) return;
  RES.done['v' + s.id] = 1;
  for (const [x, y, z] of plan.shellSpots) { const e = g.entities.spawn('pale_shell', x + 0.5, y, z + 0.5); if (e) { e.persist = true; e.ai.at = [x + 0.5, y, z + 0.5]; } }
}
system({
  name: 'realm_folk',
  tick(g) {
    hook(g);
    const E = g.entities;
    if (E?.projectiles) { tagImpFire(E); tickImpFire(E); }
    if (E?.list && g.ticks % 10 === 0) { tickGlow(E); if (g.world.dim === 1) hagglersSeekGold(E); }
    if (g.world.dim === 2 && g.ticks % 20 === 5) voidResidents(g);
    if (g.world.dim !== 1 || g.ticks % 100 !== 37) return;
    const p = g.player.pos, s = g.gen?.structureAt?.(1, Math.floor(p.x), Math.floor(p.z)), k = s && (s.kind || s.type);
    if (!s || (k !== 'bastion' && k !== 'ember_fortress') || RES.done[s.id] || Math.hypot(s.x - p.x, s.z - p.z) > 48) return;
    if (!g.world.loadedAt?.(s.x, s.z, s.y ?? 40)) return;
    RES.done[s.id] = 1;
    placeResidents(g, s);
  },
  save() { return RES; },
  load(o) { RES.done = o?.done || {}; },
});

export const REALM_BARTER = BARTER;
export { potionCode };

// easier eyes (Leif: finding eyes should be easier than classic): a rift pearl and one ember core make a void eye
// (classic: ender pearl + blaze powder), and a voidling now drops its pearl-eye 3 in 4 times instead of 1 in 4
if (B.rift_pearl !== undefined && B.ember_core !== undefined && B.void_eye !== undefined) shapeless([B.rift_pearl, B.ember_core], B.void_eye);
if (MOBS.voidling) MOBS.voidling.drops = [[B.void_eye, 0, 1, 0.75], ...(MOBS.voidling.drops || []).filter(d => d[0] !== B.void_eye)];

// ---------- the horror pass: the Ember Realm is never quiet ----------
// per biome, every 12-40 s a far-off cry from something you cannot see (the game audio plays the mob's own voice,
// src/audio/voices.js) and sometimes a whisper at your back ('creepy' ghost, the sound side whispers in sync).
// Nothing spawns: it is only the sound of the realm. [mob voice, kind, distance in blocks]
export const REALM_CRIES = {
  cinder_wastes: [['cinder_imp', 'idle', 45], ['cinder_imp', 'idle', 60], ['greyed_haggler', 'idle', 30], ['lampwraith', 'idle', 28]],
  ash_vale: [['cinder_skeleton', 'idle', 24], ['cinder_imp', 'idle', 55], ['voidling', 'idle', 22], ['cinder_skeleton', 'idle', 36]],
  emberwood: [['cinder_boar', 'idle', 26], ['ember_haggler', 'idle', 30], ['greyed_boar', 'idle', 22]],
  glimmerwood: [['voidling', 'idle', 34]],
  basalt_scar: [['cinder_imp', 'idle', 50], ['magma_blob', 'idle', 18], ['lampwraith', 'idle', 24]],
  soot_heights: [['cinder_imp', 'idle', 55], ['cinder_thane', 'idle', 30], ['cinder_skeleton', 'idle', 28]],
};
export const HORROR = { min: 12, span: 28, whisper: 0.25 };
let horrorT = 20;
function horror(g) {
  if (--horrorT > 0) return;
  horrorT = (HORROR.min + Math.random() * HORROR.span) * 20 / 20;   // checked once a second below
  const p = g.player.pos, biome = g.gen?.biomeAt?.(1, Math.floor(p.x), Math.floor(p.z)), set = REALM_CRIES[biome] || REALM_CRIES.cinder_wastes;
  const [type, kind, dist] = set[(Math.random() * set.length) | 0];
  try { g.audio?.mob?.(type, kind, dist); } catch { /* sound is optional */ }
  if (Math.random() < HORROR.whisper) {
    const a = Math.random() * 6.283;
    g.events?.emit?.('creepy', { kind: 'ghost', x: p.x + Math.cos(a) * 9, y: p.y, z: p.z + Math.sin(a) * 9 });
  }
}
system({ name: 'realm_horror', tick(g) { if (g.world?.dim === 1 && g.ticks % 20 === 3 && !g.player?.dead) horror(g); } });
