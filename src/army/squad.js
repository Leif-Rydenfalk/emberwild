// The common squad: one module for every band that fights together, friendly or hostile. A squad has a leader
// (a player, a captain), members, one order and a morale. Each member asks `intent` what to do this tick: take a
// formation slot behind the leader, hold a post, guard an area, go for a target, fall back, or (friendly,
// following) step to the leader when it is far, like a tamed wolf. Followers (src/army/followers.js) use it;
// raid bands use the same rules from the other side (order 'attack', the captain leads, the bell or home is the
// anchor), and `skirmish` runs both sides headless for balance tests and abstract fights far from players.
// Pure logic: no three.js, no document.
import { armorReduce, TAMING } from '../balance.js';
import { SERVICES, HOOKS } from '../registry.js';

// ---------- moving a member: one path service for both sides ----------
// SERVICES.nav (src/systems/parity/ai/nav.js: A* over a shared section block cache, doors by the body's profile,
// stairs, falls, hazards) when it is loaded, else the mobSteer hooks, else null (walk straight). doors: 'open'
// (followers, raiders in a raid) or 'break' (a vindicator-like raider on Hard) - nav plans through them.
export function steer(g, e, tx, ty, tz, { doors = null, repath } = {}) {
  const nav = SERVICES.nav;
  if (nav?.navigate && g?.world) {
    if (doors !== null) { const p = e.prof ||= nav.profileOf(e); if (p.doors !== doors) { p.doors = doors; if (e.nav) e.nav.at = -1e9; } }
    const r = nav.navigate(g, e, tx, ty, tz, repath ? { repath } : {});
    if (r && Number.isFinite(r.mx)) return r;
  }
  for (const h of HOOKS.mobSteer) { const r = h(g, e, tx, ty, tz); if (r) return r; }
  return null;
}
export const sharedGet = g => (SERVICES.nav?.cachedGet && g?.world ? SERVICES.nav.cachedGet(g.world) : (x, y, z) => g.world.get(x, y, z));

export const ORDERS = ['follow', 'hold', 'guard', 'attack', 'retreat'];
export const SQUAD = {
  spacing: 1.8,       // between formation slots
  perRow: 3,
  engage: 12,         // a member takes on a foe this close to it (following: this close to the leader)
  guardR: 10,         // guarding: foes inside this radius of the post
  holdR: 4,           // holding: it leaves its post at most this far
  leash: 24,          // it gives up a chase this far from its leader or post
  teleport: TAMING.follow.teleport,   // following and far behind: steps to the leader (classic wolf: 12)
  breakMorale: 0.25,  // below this a member falls back to the leader (or flees, without one)
  rallyMorale: 0.45,  // ... and comes back to the fight above this
  hit: 20, reach: 1.6, // melee cooldown and reach
};
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const d2 = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

export function newSquad(o = {}) { return { id: o.id ?? 'sq', side: o.side || 'friend', order: o.order || 'follow', anchor: o.anchor || null, target: o.target ?? null, hornT: 0, lost: 0, size: 0 }; }
export function setOrder(sq, order, at = null, target = null) {
  if (!ORDERS.includes(order)) return false;
  sq.order = order; sq.target = order === 'attack' ? target : null;
  sq.anchor = order === 'hold' || order === 'guard' ? (at ? { x: at.x, y: at.y, z: at.z } : sq.anchor) : null;
  return true;
}
// rows of three behind the leader (yaw: classic, facing -z at 0)
export function formationSlot(i, leader, spacing = SQUAD.spacing) {
  const yaw = leader.yaw || 0, fx = -Math.sin(yaw), fz = -Math.cos(yaw), rx = Math.cos(yaw), rz = -Math.sin(yaw);
  const row = Math.floor(i / SQUAD.perRow) + 1, col = (i % SQUAD.perRow) - 1;
  return { x: leader.x - fx * row * spacing + rx * col * spacing, z: leader.z - fz * row * spacing + rz * col * spacing };
}
// morale 0..1: a leader near, a horn blown, a thriving home, the odds, the losses, its own wounds
export function morale({ leaderNear = false, horn = false, prosperity = 0, allies = 1, foes = 0, lost = 0, health = 1, bold = 0 } = {}) {
  const odds = Math.tanh((allies - foes) / 4);
  return +clamp(0.5 + 0.12 * (leaderNear ? 1 : 0) + 0.1 * (horn ? 1 : 0) + 0.1 * prosperity + 0.18 * odds - 0.06 * lost + 0.25 * (health - 0.6) + bold, 0, 1).toFixed(3);
}
// the foe worth taking on: near, hurting the leader or this member, already wounded
export function pickTarget(m, foes, { leader = null, centre = null, radius = SQUAD.engage } = {}) {
  const c = centre || m; let best = null, bs = Infinity;
  for (const f of foes) {
    if (f.dead || f.hp <= 0) continue;
    const onUs = f.targetId != null && (f.targetId === m.id || (leader && f.targetId === leader.id));
    const dc = d2(f, c); if (dc > (onUs ? Math.max(radius, SQUAD.leash) : radius)) continue;   // whoever shoots at us is taken on
    let s = d2(f, m);
    if (leader && f.targetId != null && f.targetId === leader.id) s -= 6;
    if (f.targetId != null && f.targetId === m.id) s -= 4;
    s -= 2 * (1 - (f.hp / (f.maxHp || f.hp || 1)));
    if (s < bs) { bs = s; best = f; }
  }
  return best;
}
// what member m (index i in the squad) does now: { kind: 'move'|'attack'|'hold'|'teleport'|'flee', x, z, target }
export function intent(sq, m, i, { leader = null, foes = [], morale: mo = 0.6 } = {}) {
  const friend = sq.side === 'friend';
  if (m.broken ? mo > SQUAD.rallyMorale : false) m.broken = false;
  if (!m.broken && mo < SQUAD.breakMorale) m.broken = true;
  const retreat = sq.order === 'retreat' || m.broken;
  const home = sq.anchor || leader;
  if (retreat) {
    if (leader) {
      const s = formationSlot(i, leader);
      if (friend && d2(m, leader) > SQUAD.teleport && leader.onGround !== false) return { kind: 'teleport', x: s.x, z: s.z };
      return d2(m, s) > 1 ? { kind: 'move', x: s.x, z: s.z } : { kind: 'hold', x: m.x, z: m.z };
    }
    const f = foes.length ? foes.reduce((a, b) => (d2(a, m) < d2(b, m) ? a : b)) : null;
    return f ? { kind: 'flee', x: m.x * 2 - f.x, z: m.z * 2 - f.z } : { kind: 'hold', x: m.x, z: m.z };
  }
  let t = null;
  if (sq.order === 'attack' && sq.target) t = foes.find(f => f.id === sq.target && !f.dead && f.hp > 0) || null;
  if (!t) {
    if (sq.order === 'hold') t = pickTarget(m, foes, { centre: sq.anchor || m, radius: SQUAD.holdR + SQUAD.reach });
    else if (sq.order === 'guard') t = pickTarget(m, foes, { leader, centre: sq.anchor || m, radius: SQUAD.guardR });
    else t = pickTarget(m, foes, { leader, centre: leader || m, radius: SQUAD.engage });
  }
  // never chase beyond the leash (from the post, or from the leader); a marching band has no leash
  if (t && home && !(sq.order === 'attack' && sq.side === 'foe') && d2(t, home) > SQUAD.leash) t = null;
  if (!t && sq.order === 'attack' && sq.anchor) t = pickTarget(m, foes, { centre: m, radius: SQUAD.engage });   // a raid band marching on its goal
  if (t) return { kind: 'attack', x: t.x, z: t.z, target: t };
  if (sq.order === 'attack' && sq.anchor) {
    if (leader && d2(m, leader) > SQUAD.spacing * 4) { const s = formationSlot(i, leader); return { kind: 'move', x: s.x, z: s.z }; }
    return { kind: 'move', x: sq.anchor.x, z: sq.anchor.z };
  }
  if (sq.order === 'hold' || sq.order === 'guard') {
    const a = sq.anchor || m, s = sq.order === 'hold' ? { x: a.x, z: a.z } : formationSlot(i, { x: a.x, z: a.z, yaw: 0 });
    return d2(m, s) > 1.2 ? { kind: 'move', x: s.x, z: s.z } : { kind: 'hold', x: m.x, z: m.z };
  }
  if (!leader) return { kind: 'hold', x: m.x, z: m.z };
  const s = formationSlot(i, leader);
  if (friend && d2(m, leader) > SQUAD.teleport && leader.onGround !== false) return { kind: 'teleport', x: s.x, z: s.z };
  return d2(m, s) > 1.5 ? { kind: 'move', x: s.x, z: s.z } : { kind: 'hold', x: m.x, z: m.z };
}

// ---------- skirmish: both sides headless (balance tests; fights far from any player) ----------
// unit: { id, side: 'a'|'b', x, z, hp, maxHp?, dmg, armor?, speed (blocks/tick), ranged?: { range, chance, cd }, leader? }
export function skirmish(units, { orderA = 'follow', orderB = 'attack', maxTicks = 2400, rng = Math.random, anchorB = { x: 0, z: 0 } } = {}) {
  const U = units.map(u => ({ maxHp: u.hp, cd: 0, armor: 0, ...u })), sides = { a: newSquad({ side: 'friend', order: orderA }), b: newSquad({ side: 'foe', order: orderB, anchor: anchorB }) };
  const start = { a: U.filter(u => u.side === 'a').length, b: U.filter(u => u.side === 'b').length };
  let t = 0;
  for (; t < maxTicks; t++) {
    const alive = s => U.filter(u => u.side === s && u.hp > 0 && !u.routed);
    for (const u of U) if (u.broken && u.hp > 0 && !u.routed && !U.some(v => v.side !== u.side && v.hp > 0 && Math.hypot(v.x - u.x, v.z - u.z) < 40)) u.routed = true;   // fled the field
    const A = alive('a'), Bs = alive('b'); if (!A.length || !Bs.length) break;
    for (const s of ['a', 'b']) {
      const mine = s === 'a' ? A : Bs, theirs = s === 'a' ? Bs : A, sq = sides[s];
      const leader = mine.find(u => u.leader) || null;
      const mo = morale({ leaderNear: !!leader, allies: mine.length, foes: theirs.length, lost: start[s] - mine.length, health: mine.reduce((a, u) => a + u.hp / u.maxHp, 0) / mine.length });
      let i = 0;
      for (const u of mine) {
        if (u.cd > 0) u.cd--;
        const it = u.leader && s === 'a'
          ? (() => { const f = pickTarget(u, theirs, { radius: 6 }); return f ? { kind: 'attack', x: f.x, z: f.z, target: f } : { kind: 'hold', x: u.x, z: u.z }; })()   // the player fights
          : intent(sq, u, u.leader ? 0 : i++, { leader: u.leader ? null : leader, foes: theirs, morale: u.leader ? 1 : mo });
        if (it.kind === 'teleport') { u.x = it.x; u.z = it.z; continue; }
        const tx = it.kind === 'flee' ? it.x : it.x, tz = it.z, d = Math.hypot(tx - u.x, tz - u.z);
        const reach = it.target ? (u.ranged ? u.ranged.range : SQUAD.reach) : 0.5;
        if (it.kind !== 'hold' && d > reach) { const k = Math.min(u.speed, d - reach * 0.9) / d; u.x += (tx - u.x) * k; u.z += (tz - u.z) * k; }
        if (it.target && u.cd === 0 && Math.hypot(it.target.x - u.x, it.target.z - u.z) <= reach + 0.01) {
          u.cd = u.ranged ? u.ranged.cd : (u.hitCd || SQUAD.hit);
          if (!u.ranged || rng() < u.ranged.chance) { const v = it.target; v.hp -= armorReduce(u.dmg, v.armor || 0); v.targetId = u.id; if (v.hp <= 0) v.dead = true; }
          u.targetId = it.target.id;
        }
      }
    }
  }
  const left = s => U.filter(u => u.side === s && u.hp > 0 && !u.routed);
  const a = left('a'), b = left('b');
  return { winner: a.length && !b.length ? 'a' : b.length && !a.length ? 'b' : 'none', ticks: t, a: a.length, b: b.length, leaderAlive: U.some(u => u.leader && u.side === 'a' && u.hp > 0), units: U };
}
