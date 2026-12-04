// Mob animation for the art models (src/entities.js render calls m.anim once a frame, before the light pass).
// Everything is driven by what the mob really does on screen and smoothed by real frame time, so it looks the same
// at 30 or 144 fps:
// - stride: the phase advances by the distance the rendered body actually moved this frame, divided by the stride a
//   leg of this length covers (4 L sin A), so feet stay planted (no sliding); swing grows with speed, a run swings
//   wider, a fast mount gallops (front and hind pairs together)
// - turning: body yaw eases toward the AI's heading; the head leads the turn and looks at you within its limits
// - idle: breathing, ear flicks, tail swish and wag (fast on a tamed pet), grazing with a chew, pecking, glances
// - attack: arm swing (bipeds), bite lunge (beasts), lowered head on a charge; hurt: recoil (the red flash is the
//   light pass); death: tip over, go limp, fade out
// - poses: swimming (head up, paddling) and fish flopping on land, flying (wings beat; perched birds fold them),
//   climbing crawlers turn up the wall, sitting pets, a ridden mount looks where it goes
// Rigid parts only (no stretching) so the pixels stay honest. Per-mob state lives in e.anim.
import * as THREE from '../../../vendor/three.module.js';
import { WOOL_HEX } from '../../animals.js';
import { applyLook, applyElite, applyEvil } from './individual.js';
import { AMBIENT_STYLE } from '../../audio/voices.js';
import { deathPose } from './death.js';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
const BACK_LEG = /^leg(B|Back)/, FRONT_LEG = /^leg(F|Front)/;
const CHARGERS = new Set(['cinder_boar', 'greyed_boar', 'wild_boar', 'ironhorn', 'craghorn']);

// how far a sitting four-legged body tips up so its front feet still reach the ground (rump at 15% of leg height)
function sitAngle(m) {
  if (m.sitTh !== undefined) return m.sitTh;
  const zs = m.legs.map(l => l.userData.p0.z), span = (Math.max(...zs) - Math.min(...zs)) * (m.inner?.scale.y || 1);
  return (m.sitTh = clamp(Math.asin(clamp(0.85 * (m.legLen || 0.4) / Math.max(0.05, span), 0, 1)), 0.3, 0.72));
}
export function animate(e, m, t, g, alpha = 1) {
  const sp = m.sp, root = m.root, inner = m.inner, id = e.id || 0;
  const U = e.anim || (e.anim = { spd: 0, dist: 0, hy: 0, hp: 0, graze: 0, bow: 0, atk: 0, cd: 0, aa: 0, sit: 0, swim: 0, climb: 0, baby: null, sheared: null, collar: null });
  const dt = U.t === undefined ? 1 / 60 : clamp(t - U.t, 0, 0.1); U.t = t;
  if (e.elite && !U.elite) { U.elite = true; applyElite(e, m); }   // named champions: crown, warm glow, pennant
  if (e.ind && U.ind !== e.ind) { U.ind = e.ind; applyLook(e, m); U.baby = null; m.evilS = 1; U.evil = undefined; }   // the individual: build, age, scars (individual.js)
  // evil places: e.evilK (src/magic/aura.js) -> brighter realm-coloured glow, +15% build, corrupted tint (individual.js)
  const ek = e.evilK > 0.05 ? e.evilK : 0;
  if (U.evil === undefined ? ek > 0 : Math.abs(ek - U.evil) > 0.04) { U.evil = ek; applyEvil(e, m, ek, g?.world?.dim || 0); }
  const k = rate => 1 - Math.exp(-dt * rate);   // frame-rate independent easing
  // ---- how far the body really moved on screen this frame
  const P0 = root.position;
  if (U.x !== undefined && dt > 0) {
    const d = Math.hypot(P0.x - U.x, P0.z - U.z);
    if (d < 1.5) { U.dist += d; U.spd += (d / dt - U.spd) * k(8); }
  }
  U.x = P0.x; U.z = P0.z;
  const dead = !!e.dead, sitting = !!e.sit && !dead;
  U.sit += ((sitting ? 1 : 0) - U.sit) * k(6);
  const wet = e.inW ?? false;
  U.swim += ((wet && !sp.swim && !sp.fly ? 1 : 0) - U.swim) * k(5);
  U.climb += ((e.climb > 0 ? 1 : 0) - U.climb) * k(8);
  // ---- stride
  const L = m.legLen || 0.4, Amax = sp.swing ?? 0.7;
  let A = clamp(U.spd / (sp.walkRef || 2.4), 0, 1) * Amax + clamp((U.spd - 3.5) / 4, 0, 1) * 0.2;
  let ph = U.dist * Math.PI * 2 / Math.max(0.15, 4 * L * Math.sin(Amax));
  if (e.walkPose !== undefined) { ph = e.walkPose; A = Amax; }   // galleries and tests pin a pose
  if (dead) A *= Math.max(0, 1 - e.dead / 4);
  if (U.climb > 0.5) { ph = t * 9; A = Amax * 0.8; }
  const air = !e.onGround && !sp.fly && !sp.swim && !wet;
  const gallop = sp.mount && U.spd > 5.5;
  // ---- turning: ease the body toward the heading
  const want = e.yaw ?? 0;
  U.yaw = U.yaw === undefined ? (e.ryaw ?? want) : U.yaw + wrap(want - U.yaw) * k(sp.turn || 9);
  e.ryaw = U.yaw; root.rotation.y = U.yaw;
  // ---- attacks: a fresh cooldown or attackAnim starts a swing (0.35 s)
  const cd = e.ai?.cd ?? 0;
  if ((cd > U.cd + 2 && (e.def?.hostile || e.def?.damage)) || (e.attackAnim || 0) > U.aa) U.atk = 1;
  U.cd = cd; U.aa = e.attackAnim || 0;
  U.atk = Math.max(0, U.atk - dt / 0.35);
  const swing = U.atk > 0 ? Math.sin((1 - U.atk) * Math.PI) : 0;
  // ---- what the player can hear of this mob (Leif: every step, plus ambient animation sounds; nothing sneaks)
  const pl = g?.player?.pos, pd = pl ? Math.hypot(pl.x - e.pos.x, pl.y - e.pos.y, pl.z - e.pos.z) : 1e9;
  const near = !!g?.events && !dead && e.walkPose === undefined && pd < 24;
  const snd = (style, leg, x, z, w) => g.events.emit('footfall', { e, leg, x, y: e.pos.y, z, weight: w, style });
  const W0 = (e.w || e.def?.w || 0.6) * (e.h || e.def?.h || 1), S0 = (sp.scale || 1) * (e.ind?.size || 1), weight = W0 * S0 * S0;
  const armour = sp.armourSound || AMBIENT_STYLE.armour[e.type];
  // approaching hostiles groan, breathe and rattle (src/audio.js mob(): the recorded or formant voice of the type)
  // the creeper's fuse (e.ai.fuse counts up while it swells): a clear hiss from where it stands, kept up until it goes off
  const fuse = e.ai?.fuse || 0;
  if (fuse > 0 && near && g.audio?.sfx) { if (!U.fuse || t - (U.fuseT || 0) > 1.05) { U.fuseT = t; if (U.fuse) g.audio.sfx('fuse', { pos: { x: e.pos.x, y: e.pos.y + 0.9, z: e.pos.z } }); } }
  U.fuse = fuse;
  if (near && e.def?.hostile && g.audio?.mob && !sp.quiet) {
    const closing = U.pd !== undefined && pd < U.pd - 0.01;
    U.voiceT = (U.voiceT ?? (1 + Math.random() * 2)) - dt;
    if (U.voiceT <= 0 && (closing || pd < 6) && U.spd > 0.3) { U.voiceT = (2.5 + Math.random() * 3) * (1 - 0.4 * ek); g.audio.mob(e.type, 'idle', pd); }
  }
  // the dark aura of an evil place: slow black motes drift up off the body (sky.js particles)
  if (ek > 0.15 && near && g.particles?.add && Math.random() < dt * 4 * ek) {
    const h = (e.h || 1) * S0, r = (e.w || 0.6) * S0 * 0.6, a = Math.random() * Math.PI * 2;
    if (g.particles.gloom) g.particles.gloom(e.pos.x + Math.cos(a) * r, e.pos.y + Math.random() * h, e.pos.z + Math.sin(a) * r, 1, 0.08 + 0.05 * ek);   // particles.js: dark smoke, lit (black in the dark)
    else { U.auraC ||= new THREE.Color(); U.auraC.setRGB(0.05 + 0.1 * (g.world?.dim === 1 ? 1 : 0), 0.02, 0.06 + 0.08 * (g.world?.dim === 2 ? 1 : 0));
      g.particles.add(e.pos.x + Math.cos(a) * r, e.pos.y + Math.random() * h, e.pos.z + Math.sin(a) * r, 0, 0.012 + Math.random() * 0.01, 0, U.auraC, 1.2 + Math.random() * 0.8, 0.07 + 0.05 * ek, null, -0.02); }
  }
  U.pd = pd;
  // ---- legs (and footfalls: a foot lands when its swing passes the front of its arc)
  const hear = near && e.onGround && A > Amax * 0.18 && U.climb < 0.5;
  const feet = U.feet || (U.feet = new Float32Array(m.legs.length));
  for (let i = 0; i < m.legs.length; i++) {
    const l = m.legs[i];
    const u = l.userData;
    let p = u.ph;
    if (gallop) p = FRONT_LEG.test(l.name) ? (u.side > 0 ? 0.35 : 0) : (u.side > 0 ? Math.PI + 0.35 : Math.PI);
    const c = Math.cos(ph + p);
    if (hear && feet[i] > 0 && c <= 0) {
      const lp = u.p0, sy = Math.sin(U.yaw), cy = Math.cos(U.yaw), S = S0;
      const x = e.pos.x + (lp.x * cy + lp.z * sy) * S, z = e.pos.z + (-lp.x * sy + lp.z * cy) * S;
      g.events.emit('footfall', { e, leg: i, x, y: e.pos.y, z, weight: weight * (m.legs.length > 4 ? 0.35 : 1) });
      if (armour && (i & 1)) snd(armour, i, e.pos.x, e.pos.z, weight * 0.6);   // mail and plate ring with every other step; bones rattle
    }
    feet[i] = c;
    const a = Math.sin(ph + p) * A * u.k * (m.limp && l === m.legs[m.legs.length - 1] ? 0.35 : 1);
    if (u.axis === 'y') { l.rotation.y = u.r0.y + a * 0.5; l.rotation.z = u.r0.z + (u.side || 1) * Math.max(0, Math.cos(ph + p)) * A * 0.35; continue; }
    let x = u.r0.x + a;
    if (sp.hop) x = air ? u.r0.x + (BACK_LEG.test(l.name) ? 0.9 : -0.6) : u.r0.x + a * 0.3;
    if ((sp.swim && !e.onGround && !sp.hop) || U.swim > 0.5) x = u.r0.x + Math.sin(t * 6 + u.ph) * 0.45;
    if (U.sit > 0.01 && m.legs.length === 4) { const th = sitAngle(m); x = x * (1 - U.sit) + U.sit * (BACK_LEG.test(l.name) ? Math.PI / 2 - th : -th); }
    if (U.sit > 0.01 && m.legs.length === 2) x = x * (1 - U.sit) + U.sit * (u.r0.x + Math.PI / 2);   // a seated person: the legs forward over the seat
    if (dead) x = u.r0.x + (e.dead > 3 ? (u.side || 1) * 0.15 : 0);
    l.rotation.x = x;
  }
  // ---- arms: swing against the legs; the risen hold theirs out; a strike swings down
  for (const a of m.arms) {
    const u = a.userData;
    // +x rotation swings a hanging arm forward (-z): the risen hold theirs out at +PI/2, a strike swings up and over
    let x = sp.armsForward ? u.r0.x + Math.sin(t * 2.6 + u.ph) * 0.05 + Math.sin(ph + u.ph) * A * 0.2 : u.r0.x + Math.sin(ph + u.ph) * A * 0.8;
    x += swing * (sp.armsForward ? 0.7 : (u.side < 0 ? 1.6 : 0.5));
    if (U.climb > 0.5) x = u.r0.x + 2.6 + Math.sin(t * 8 + u.ph) * 0.4;
    if (U.sit > 0.01 && m.legs.length === 2) x = x * (1 - U.sit) + U.sit * (u.r0.x + 0.9);   // hands in the lap
    a.rotation.x = x;
    a.rotation.z = u.r0.z + (u.side || 0) * (0.05 + Math.sin(t * 1.3 + id) * 0.03 + swing * 0.15);
  }
  if (m.bolt?.visible && m.arms[1]) m.arms[1].rotation.x = Math.PI / 2 - 0.1;   // the crossbow aims forward
  // ---- head: lead the turn, look at the player, glance about, graze; a bite lunges, a charge lowers the head
  const h = m.head;
  if (h && !dead) {
    let ty = 0, tp = 0, interested = false;
    const p = g?.player, ridden = !!(e.rider || (g && g.mount === e));
    if (p?.pos && !ridden && !sitting) {
      const dx = p.pos.x - e.pos.x, dz = p.pos.z - e.pos.z, dy = p.pos.y + 1.6 - (e.pos.y + (e.h || 1) * 0.85), d = Math.hypot(dx, dz);
      // a monster watches you; the folk glance when their gaze says so (e.look, src/villagers/gaze.js); an animal now and then
      interested = e.def?.hostile ? d < 16 : e.folk ? !!e.look : d < 7 && ((t * 0.07 + id * 0.37) % 1) < 0.3;
      if (interested) { const L = e.folk && e.look ? e.look : null, lx = L ? L.x - e.pos.x : dx, lz = L ? L.z - e.pos.z : dz, ly = L ? L.y - (e.pos.y + (e.h || 1) * 0.85) : dy;
        ty = wrap(Math.atan2(-lx, -lz) - U.yaw); tp = Math.atan2(ly, Math.hypot(lx, lz) || 1);
        if (e.folk) { const lim = e.lookMax ?? 0.6; ty = clamp(ty, -lim, lim); tp = clamp(tp, -0.35, 0.35); } }
    }
    if (!interested) { ty = ridden ? 0 : Math.sin(t * 0.37 + id * 1.3) * 0.4 * (U.spd < 0.5 ? 1 : 0.15); tp = Math.sin(t * 0.23 + id) * 0.08; }
    ty += wrap(want - U.yaw) * 0.6;   // the head leads a turn
    ty = clamp(ty, -1.1, 1.1); tp = clamp(tp, -0.6, 0.6);
    let gz = 0;
    if (sp.grazes && U.spd < 0.3 && !interested && !ridden && !sitting) { const q = (t * 0.06 + id * 0.611) % 1; gz = q < 0.16 ? 1 : 0; }
    if (sp.peck && U.spd < 0.3 && !interested && e.onGround) { const q = (t * 0.3 + id * 0.73) % 1; gz = q < 0.12 ? 1 : 0; }
    if (CHARGERS.has(e.type) && U.spd > 2.5 && (e.def?.hostile || e.ai?.angry > 0 || e.ai?.target)) { tp = -0.45; ty *= 0.3; }
    U.graze += (gz - U.graze) * k(3.5);
    U.bow = (U.bow || 0) + ((e.bow || 0) - (U.bow || 0)) * k(6);
    U.hy += (ty - U.hy) * k(7); U.hp += (tp - U.hp) * k(7);
    const u = h.userData, r0 = u.r0 || h.rotation, neck = m.parts?.neck;
    const chew = U.graze > 0.6 ? Math.sin(t * 14) * 0.06 : 0;
    const bite = m.arms.length ? 0 : swing;
    if (neck) {
      const nu = neck.userData;
      neck.rotation.x = nu.r0.x - U.graze * 1.05 + U.hp * 0.3 * (1 - U.graze) - bite * 0.3;
      neck.rotation.y = nu.r0.y + U.hy * 0.5 * (1 - U.graze);
      h.rotation.y = r0.y + U.hy * 0.5 * (1 - U.graze);
      h.rotation.x = r0.x + U.hp * 0.4 * (1 - U.graze) + chew - U.bow * 0.55;
    } else {
      h.rotation.y = r0.y + U.hy * (1 - U.graze);
      h.rotation.x = r0.x + U.hp * (1 - U.graze) - U.graze * (sp.peck ? 1.1 : 0.9) + chew - bite * 0.35 - U.bow * 0.55 - (U.sit > 0.01 && m.legs.length === 4 ? U.sit * sitAngle(m) * 0.85 : 0);   // a sitting pet keeps its head level
      if (u.p0) { h.position.y = u.p0.y - U.graze * (sp.peck ? 0.12 : 0.22) + Math.sin(t * 2.2 + id) * 0.008; h.position.z = u.p0.z - bite * 0.12; }
    }
    const baby = (e.age < 0) || !!e.folk?.baby || !!e.young;
    if (baby !== U.baby) { U.baby = baby; h.scale.setScalar(baby ? (sp.babyHead || 1.5) : (h.userData.size || 1)); }
  }
  // ---- breathing: the body rises and falls a hair (by position: pixels stay square)
  const body = m.parts?.body;
  if (body?.userData.p0 && !dead) body.position.y = body.userData.p0.y + Math.sin(t * 2.2 + id) * 0.012 * (1 - Math.min(1, A));
  // ---- ears
  for (const ear of m.ears) {
    const u = ear.userData, q = (t * 0.45 + id * 0.23 + (u.side || 0) * 0.17) % 3;
    ear.rotation.z = u.r0.z + (q < 0.1 ? 0.35 * (u.side || 1) * Math.sin(q / 0.1 * Math.PI) : 0);
    ear.rotation.x = u.r0.x - Math.min(1, U.spd / 4) * 0.25;
  }
  // ---- tails
  for (const tl of m.tails) {
    const u = tl.userData;
    if (sp.swim && sp.fish) { tl.rotation.y = u.r0.y + Math.sin(t * (6 + U.spd * 3) + id) * 0.55; continue; }
    if (sp.swim && !sp.fish) { tl.rotation.x = u.r0.x + Math.sin(t * 3.5 + id) * 0.3; continue; }
    const wag = (sp.tailWag ?? 0.12) * (e.tamed ? 1.8 : 1), fast = e.tamed && sp.tailWag ? 11 : 4;
    tl.rotation.y = u.r0.y + Math.sin(t * fast + id) * wag * 0.6;
    if (sp.tailSwish) tl.rotation.z = u.r0.z + Math.sin(t * 1.6 + id) * 0.18 * (1 - A * 0.5);
    tl.rotation.x = u.r0.x + (e.type === 'greymaw' ? (e.tamed ? 0.55 : 0) - (e.health < (e.maxHealth || e.def?.health || 1) * 0.4 ? 0.3 : 0) : 0) + A * 0.2 * (sp.tailWag ? 1 : 0) - U.sit * 0.5;
  }
  // ---- wings: buzz, beat, flap on a fall; perched birds fold
  for (const w of m.wings) {
    const u = w.userData, s = u.side || 1;
    let lift;
    if (sp.wingBuzz) lift = 0.25 + Math.sin(t * 46 + id) * 0.55;
    else if (sp.flapFall) lift = air ? Math.abs(Math.sin(t * 22)) * 1.1 : 0;
    else if (sp.fly && e.onGround && sp.peck) lift = 0;
    else lift = Math.sin(t * (sp.slowFlap ? 3 : 7) + id) * 0.55 + (e.vel?.y > 0.02 ? 0.2 : 0);
    if (dead) lift = 0.6;
    // the beat is heard: each downstroke a flap (big wings), a steady buzz for the small (src/audio/voices.js mobStep)
    if (near && s < 0 && !(sp.fly && e.onGround && sp.peck)) {
      const fs = sp.flapSound || AMBIENT_STYLE.wing[e.type];
      U.flapT = (U.flapT || 0) - dt;
      if (fs && U.flapT <= 0 && ((U.lift ?? lift) > lift ? true : fs === 'buzz')) { U.flapT = fs === 'buzz' ? 0.7 : 0.25; snd(fs, 0, e.pos.x, e.pos.z, weight); }
      U.lift = lift;
    }
    w.rotation.z = u.r0.z + s * lift;
    for (const c of w.children) if (c.userData?.role === 'wing2') c.rotation.z = c.userData.r0.z + s * lift * 0.6;
  }
  // a tail swish is heard close by when the mob stands (a wagging pet's faster)
  if (near && m.tails.length && pd < 12 && A < 0.3 && !sp.swim) {
    const ts = sp.tailSound || AMBIENT_STYLE.tail[e.type];
    U.tailT = (U.tailT ?? 1) - dt;
    if (ts && U.tailT <= 0) { U.tailT = (e.tamed && sp.tailWag ? 0.6 : 1.6) + Math.random() * 0.8; snd(ts, 0, e.pos.x, e.pos.z, weight * 0.5); }
  }
  for (const f of m.fins) { const u = f.userData; f.rotation.z = u.r0.z + (u.side || 1) * Math.sin(t * 4 + id) * 0.3; }
  if (m.tents.length) { const s = 0.15 + 0.35 * (0.5 + 0.5 * Math.sin(t * 2.2 + id)); for (const tn of m.tents) { const a = tn.userData.ph; tn.rotation.set(-s * Math.sin(a), 0, s * Math.cos(a)); } }
  for (const gl of m.gills) { const u = gl.userData; gl.rotation.y = u.r0.y + (u.side || 1) * Math.sin(t * 3 + u.ph + id) * 0.25; }
  // ---- the rest: spinning rings, floating shards, swaying hair, segments, a flag in the wind
  const Pt = m.parts;
  for (const key in Pt) {
    const o = Pt[key], u = o.userData; if (!u?.role) continue;
    switch (u.role) {
      case 'spin': o.rotation.y = t * (1.6 + (u.ph || 0) * 0.6) * ((u.ph || 0) % 2 ? -1 : 1); break;
      case 'float': o.position.y = u.p0.y + Math.sin(t * 2 + u.ph) * 0.03; o.rotation.y = t * 0.8 + u.ph; break;
      case 'hair': o.rotation.x = u.r0.x + Math.sin(t * 2.4 + u.ph) * 0.18 + A * 0.35; break;
      case 'seg': o.rotation.y = Math.sin(t * 9 + u.ph) * 0.22 * (0.3 + A); break;
      case 'flag': o.rotation.y = Math.sin(t * 1.8 + id) * 0.2; break;
    }
  }
  // ---- shearing, collar dye
  if (m.wool.length && U.sheared !== !!e.sheared) { U.sheared = !!e.sheared; for (const w of m.wool) w.visible = !U.sheared; }
  if (m.collar && m.meshes.collar) {
    const wantC = e.collar || 'red';
    if (U.collar !== wantC) { U.collar = wantC; const mm = m.meshes.collar.material; mm.userData.base = new THREE.Color(WOOL_HEX[wantC] ?? 0xc03030); mm.color.copy(mm.userData.base); e.shade = -1; }
  }
  // ---- whole-body poses: sit, swim, fly, climb, a fish out of water, the hurt recoil, death
  let rx = 0, rz = 0, iy = 0;
  if (sp.swim || sp.fly) rx += clamp((e.vel?.y || 0) * 3, -0.5, 0.5);
  if (U.swim > 0.01) { rx += U.swim * 0.3; iy += U.swim * Math.sin(t * 2 + id) * 0.03; }
  if (U.climb > 0.01) rx += U.climb * 1.3;
  if (sp.fish && !wet && e.onGround) { rz = Math.PI / 2; rx = 0; iy += Math.abs(Math.sin(t * 9 + id)) * 0.06; }
  if (m.limp && A > 0.05 && !dead) { rz += Math.max(0, Math.sin(ph)) * 0.07 * (A / Amax); iy -= Math.max(0, Math.sin(ph)) * 0.025 * (A / Amax); }
  if (e.hurt > 0 && !dead) rx -= 0.22 * clamp((e.hurt - alpha) / 10, 0, 1);
  if (dead) { const dp = deathPose(e, m, alpha); rz = dp.rz; rx += dp.rx; iy += dp.iy; }   // by body type: collapse, crumble, burn, dissolve (./death.js)
  root.rotation.x = rx; root.rotation.z = rz;
  if (inner) {
    // sitting: the body pivots on its hind hips, the rump comes down to the ground, the front legs stay planted
    let sy = 0, sz = 0, sr = 0;
    if (U.sit > 0.01 && m.legs.length === 4) {
      const th = sitAngle(m), s = inner.scale.y, hz = m.legs.reduce((a, l) => Math.max(a, l.userData.p0.z), -9) * s, H = m.legLen;
      const yh = H * Math.cos(th) - hz * Math.sin(th), zh = H * Math.sin(th) + hz * Math.cos(th);
      sr = th * U.sit; sy = (0.15 * H - yh) * U.sit; sz = (hz - zh) * U.sit;
    }
    if (U.sit > 0.01 && m.legs.length === 2) sy = -(m.legLen || 0.7) * 0.8 * U.sit;   // a seated person: the hips come down onto the seat (feet are at its top)
    if ((U.bow || 0) > 0.01 && U.sit < 0.05 && m.legs.length === 2) sr -= U.bow * 0.28;   // respectful bow toward a leader/protector
    inner.rotation.x = sr; inner.position.y = iy + (m.legOff || 0) + sy; inner.position.z = sz;
  }
  // a species' own motion on top of the shared rig (the bellward's weight, slow head and slam: species/golem.js)
  sp.anim?.(e, m, { U, t, dt, ph, A, Amax, swing, pd, near, g, dead });
}
