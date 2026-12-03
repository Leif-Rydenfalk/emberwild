// Followers: folk of a woken settlement who take up arms for you. Leif: "I want to be able to also recruit armies
// and people fighting for me reliably - the same system as you use monsters to fight for you but changed."
//   recruit   the war horn used on a grown-up of a settlement in your realm: that person takes up arms and leaves
//             the settlement (its record, name and trade memory go along; src/mobs/folk.js leaveSettlement), for
//             lumen shards; sent home it walks back as the folk it was. The band's size is capped by your realm
//             (2, +2 for each settlement in it, at most 12)
//   gear      the settlement issues gear by its prosperity (src/villagers/realm.js GEAR, never dropped); a
//             weapon or armour you drop at its feet is taken up when it is better, and given back when it falls
//             or is sent home: nothing of yours is lost
//   command   the horn: blow it (use) to cycle follow -> hold here -> guard here; sneak and blow to fall back;
//             blow it at a creature to send them at it; at one of your own to stand it at a post (or let it go),
//             sneaking at it sends it home. Glyph-coloured motes answer, no text.
//   fight     src/army/squad.js (the same rules raid bands use): formation behind you, targets that hurt you or
//             that you hit, a leash, morale (you near, a horn, a thriving home, the odds, the losses); far behind
//             it steps to you like a tamed wolf, and it follows you through a portal when it was following
// Persisted by this system (with the realm it is in). Ownership per player. Pure logic (no three.js, no document).
import { BY_NAME as B, ITEMS } from '../blocks.js';
import { system, AI, HOOKS } from '../registry.js';
import { armorReduce, attackDamageOf } from '../balance.js';
import { GEAR, tierOf, guardStats } from '../villagers/realm.js';
import { newSquad, setOrder, intent, morale, SQUAD, steer } from './squad.js';
import { ownerOf, keyOfPlayer, ownerKey } from '../pets/index.js';
import { shaped } from '../recipes.js';
import { isHomeFood } from '../systems/homebread.js';

export const FED = { steps: 1200, dmg: 1.2, nerve: 0.15, reach: 10 };   // a day of 20-tick steps (src/systems/homebread.js)
export const FOL = {
  cost: 6, minFolk: 3,                      // lumen shards; a settlement needs 3 grown-ups to spare one
  base: 2, perSettlement: 2, max: 12,       // band size by realm
  hornCd: 100, hornT: 600, retreatT: 200,   // horn cooldown, its lift to morale, how long a fall-back lasts
  pickR: 1.6, look: 24,
};
const ISSUED_ARMOR = { leather: 7, chain: 12, iron: 15, skycrystal: 20 };   // full sets, classic points
const ORDER_TINT = { follow: 0x6ad060, hold: 0xe8d030, guard: 0x6aa8e0, attack: 0xc03030, retreat: 0xa0a0a0 };
export const F = { squads: {}, pending: [], roster: new Map(), lastDim: null, follow: [], uid: 1 };
export function resetFollowers() { F.squads = {}; F.pending = []; F.roster = new Map(); F.lastDim = null; F.follow = []; F.uid = 1; }
export const squadOf = key => (F.squads[key] ||= newSquad({ id: key, side: 'friend' }));
export const followersOf = (E, key) => (E?.list || []).filter(e => e.sworn === key && !e.dead);
// the band you raised by hand (levies of your realm's regiments, below, do not count against its size)
export const bandOf = (E, key) => followersOf(E, key).filter(e => !e.fol?.levy);
const settlements = g => g.folk?.state?.settlements || {};
export function realmSize(g, key) { let n = 0; for (const s of Object.values(settlements(g))) if (s.vx?.realm?.[key] || (key === 'p' && s.vx?.realm?.p)) n++; return n; }
export const capFor = (g, key) => Math.min(FOL.max, FOL.base + FOL.perSettlement * realmSize(g, key));
const prosperityOf = (g, sid) => settlements(g)[sid]?.vx?.prosperity ?? 0.3;

// ---------- stats: issued gear by prosperity, your gear on top ----------
const piecePoints = st => (st ? ITEMS[st.id]?.armor?.points ?? 0 : 0);
const weaponDamage = st => (st ? attackDamageOf(ITEMS[st.id]) : 0);
export function applyFollower(g, e) {
  const f = e.fol, p = f.prosper ?? prosperityOf(g, f.sid), t = tierOf(p), gs = guardStats(p);
  f.tier = t;
  const given = (f.gear.armor || []).reduce((a, s) => a + piecePoints(s), 0);
  f.armor = Math.max(ISSUED_ARMOR[GEAR[t].armor] || 0, given);
  f.dmg = Math.max(gs.damage, weaponDamage(f.gear.weapon));
  const mh = gs.health; if (e.maxHealth !== mh) { const share = e.maxHealth ? e.health / e.maxHealth : 1; e.maxHealth = mh; e.health = Math.max(1, Math.round(share * mh)); }
  return f;
}
const better = (st, cur, val) => val(st) > val(cur);
const isWeapon = d => d && !d.isBlock && (d.tool === 'sword' || d.tool === 'axe') && (d.damage || 0) > 0;
const armorSlot = d => d?.armor?.slot;
// take up a better weapon or armour piece lying at its feet (classic mobs pick up loot); the old one is put down
export function pickUpGear(g, e) {
  const E = g.entities; if (!E?.drops?.length) return false;
  for (let i = E.drops.length - 1; i >= 0; i--) {
    const d = E.drops[i]; if (Math.hypot(d.pos.x - e.pos.x, d.pos.z - e.pos.z) > FOL.pickR || Math.abs(d.pos.y - e.pos.y) > 2 || (d.age ?? 99) < 20) continue;
    const def = ITEMS[d.id], st = { id: d.id, n: 1, ...(d.extra || {}) }, gear = e.fol.gear;
    let old = null, took = false;
    if (isWeapon(def) && better(st, gear.weapon, weaponDamage)) { old = gear.weapon; gear.weapon = st; took = true; }
    else if (armorSlot(def) !== undefined && better(st, gear.armor[armorSlot(def)], piecePoints)) { old = gear.armor[armorSlot(def)]; gear.armor[armorSlot(def)] = st; took = true; }
    if (!took) continue;
    if (d.n > 1) d.n--; else { E.drops.splice(i, 1); E.group?.remove?.(d.mesh); }
    if (old) { const { id, n, ...x } = old; E.dropItem?.(id, n, e.pos.x, e.pos.y + 0.5, e.pos.z, Object.keys(x).length ? x : undefined); }
    applyFollower(g, e); g.audio?.play?.('equip_iron');
    return true;
  }
  return false;
}
export function dropGear(g, e) {
  const gear = e.fol?.gear; if (!gear) return;
  const kit = [gear.weapon, ...(gear.armor || [])].filter(Boolean);
  if (kit.length && g.giveOrStash) { for (const st of kit) g.giveOrStash(st, e.pos); e.fol.gear = { weapon: null, armor: [null, null, null, null] }; return; }   // returned gear: inventory, else a pile
  for (const st of [gear.weapon, ...(gear.armor || [])]) if (st) { const { id, n, ...x } = st; g.entities?.dropItem?.(id, n, e.pos.x, e.pos.y + 0.5, e.pos.z, Object.keys(x).length ? x : undefined); }
  e.fol.gear = { weapon: null, armor: [null, null, null, null] };
}

// ---------- recruiting: the folk you call takes up arms (its record goes with it) ----------
// opts.paid: a sealed order did it (src/realm/orders.js: "join my army"): no lumen, and opts.extra more room in the band
export function recruit(g, folkEnt, rng = Math.random, opts = {}) {
  const v = folkEnt?.folk, p = g.player; if (!v || v.baby || v.wayfarer || v.simple || !p || !g.folk?.leave) return 'no';
  const s = settlements(g)[v.sid]; if (!s || s.dormant) return 'no';
  if ((s.folk || []).filter(x => x.alive && !x.baby).length < FOL.minFolk) return 'few';
  const key = ownerKey(g);
  if (bandOf(g.entities, key).length >= capFor(g, key) + (opts.extra | 0)) return 'cap';
  const free = p.mode === 'creative' || !!opts.paid;
  if (!free && (p.count?.(B.lumen_shard) || 0) < FOL.cost) return 'pay';
  const at = { x: folkEnt.pos.x, y: folkEnt.pos.y, z: folkEnt.pos.z };
  const e = g.entities.spawn('sworn', at.x, at.y, at.z); if (!e) return 'no';
  if (!free) p.take?.(B.lumen_shard, FOL.cost);
  const old = g.folk.leave(v) || folkEnt;
  g.entities.remove?.(old);
  v.sworn = key;
  e.sworn = key; e.persist = true; e.dim = g.world?.dim ?? 0; e.tag = folkEnt.tag || v.name || undefined;
  e.fol = { uid: F.uid++, sid: s.id, seed: v.seed >>> 0, folk: v, gear: { weapon: null, armor: [null, null, null, null] }, morale: 0.6 };
  applyFollower(g, e); e.health = e.maxHealth;
  g.particles?.burst?.(e.pos.x, e.pos.y + 2, e.pos.z, ORDER_TINT.follow, 10, 0.08);
  g.events?.emit?.('followers', 'sworn', e);
  return 'ok';
}
// ---------- levies: soldiers of your realm's regiments near you (src/realm/signs.js stands them in) ----------
// The same follower AI and horn. Each carries rep soldiers of regiment reg (killed: the regiment loses that many, by
// e.realmReg in signs.js); never saved (the world model holds the regiment). Raised at a post by their camp they
// guard it; your horn (blown near them) calls them to your side; sneak-blown at one, it goes back to the camp.
export const LEVY = { callR: 48 };
export function spawnLevy(g, at, o = {}) {
  const key = ownerKey(g), e = g.entities?.spawn?.('sworn', at[0], at[1], at[2]); if (!e) return null;
  e.sworn = key; e.persist = false; e.dim = g.world?.dim ?? 0; e.realmReg = o.reg; e.realmRep = o.rep || 1;
  e.fol = { uid: F.uid++, sid: null, seed: (o.seed ?? (Math.random() * 2 ** 31)) >>> 0, folk: null, levy: { reg: o.reg, rep: o.rep || 1, wiz: !!o.wiz }, prosper: o.prosper ?? 0.5, gear: { weapon: null, armor: [null, null, null, null] }, morale: 0.7 };
  e.post = o.post || null;
  applyFollower(g, e); e.health = e.maxHealth;
  return e;
}
// sent home: gives your gear back, walks home as the folk it was (when its settlement still stands; else it stays)
export function dismiss(g, e) {
  const v = e.fol?.folk;
  if (v && !g.folk?.rejoin) return false;
  dropGear(g, e);
  if (v) { const back = g.folk.rejoin(g, v, [Math.floor(e.pos.x), Math.floor(e.pos.y) - 1, Math.floor(e.pos.z)]); if (!back) return false; }
  F.roster.delete(e.fol?.uid);
  g.particles?.burst?.(e.pos.x, e.pos.y + 1.5, e.pos.z, 0xa0a0a0, 8, 0.06);
  e.dead = 1; e.health = 0; g.entities?.remove?.(e);
  return true;
}

// ---------- the horn ----------
const CYCLE = { follow: 'hold', hold: 'guard', guard: 'follow', attack: 'follow', retreat: 'follow' };
function answer(g, key, order) { for (const e of followersOf(g.entities, key)) g.particles?.burst?.(e.pos.x, e.pos.y + 2.2, e.pos.z, ORDER_TINT[order] ?? 0xffffff, 5, 0.05); }
export function blowHorn(g, { ent = null, sneak = false } = {}) {
  const p = g.player, key = ownerKey(g), sq = squadOf(key), t = g.ticks | 0;
  if (t - (sq.hornAt ?? -1e9) < FOL.hornCd) return null;
  sq.hornAt = t; sq.hornT = FOL.hornT;
  g.audio?.play?.('bell');
  let order;
  if (ent && ent.sworn === key) {
    if (sneak) { if (ent.fol?.levy) { ent.fol.levy.home = true; } return dismiss(g, ent) ? 'dismiss' : 'stay'; }
    ent.post = ent.post ? null : { x: ent.pos.x, y: ent.pos.y, z: ent.pos.z };
    g.particles?.burst?.(ent.pos.x, ent.pos.y + 2.2, ent.pos.z, ent.post ? ORDER_TINT.hold : ORDER_TINT.follow, 6, 0.05);
    return ent.post ? 'post' : 'free';
  }
  if (ent && ent.folk && ent.def?.folk) return recruit(g, ent);
  if (ent && ((ent.sworn && ent.sworn !== key) || (ent.tamed && ent.owner !== key && ent.owner !== 'player'))) return null;   // another player's band or pet: the horn does not turn yours on them
  if (ent && !ent.dead && !(ent.tamed && ent.owner === key)) { setOrder(sq, 'attack', null, ent.id); order = 'attack'; }
  else if (sneak) { setOrder(sq, 'retreat'); sq.retreatUntil = t + FOL.retreatT; order = 'retreat'; }
  else {
    // levies standing at their camp's post come to your side first; then the horn cycles the band's order
    let called = 0;
    for (const e of followersOf(g.entities, key)) if (e.fol?.levy && e.post && Math.hypot(e.pos.x - p.pos.x, e.pos.z - p.pos.z) < LEVY.callR) { e.post = null; called++; }
    if (called) { order = 'follow'; setOrder(sq, order, p.pos); }
    else { order = CYCLE[sq.order] || 'follow'; setOrder(sq, order, p.pos); }
  }
  answer(g, key, order);
  return order;
}

// ---------- AI ----------
const view = e => ({ id: e.id, x: e.pos.x, y: e.pos.y, z: e.pos.z, hp: e.health, maxHp: e.maxHealth || e.def?.health || 20, dead: !!e.dead });
function standableNear(w, x, y, z) {
  for (const dy of [0, 1, -1, 2]) { const yy = Math.floor(y) + dy, xx = Math.floor(x), zz = Math.floor(z); if ((w.get(xx, yy, zz) | 0) <= 0 && (w.get(xx, yy + 1, zz) | 0) <= 0 && w.get(xx, yy - 1, zz) > 0) return [xx + 0.5, yy, zz + 0.5]; }
  return null;
}
export function foesFor(g, E, e, key, o) {
  const pf = g._petFoes?.[key], t = g.ticks | 0, out = [];
  for (const m of E.list) {
    if (m === e || m.dead || m.type === 'bloomer' || m.sworn || (m.tamed && m.owner === key)) continue;
    const hurtMe = pf && ((pf.attacker === m && t - pf.attackedAt < 200) || (pf.target === m && t - pf.targetAt < 200));
    const ordered = m.id === squadOf(key).target;
    if (!m.def?.hostile && !hurtMe && !ordered) continue;
    if (m.def?.boss && !hurtMe && !ordered) continue;
    if (Math.hypot(m.pos.x - e.pos.x, m.pos.z - e.pos.z) > FOL.look) continue;
    const v = view(m); if (hurtMe && pf.attacker === m) v.targetId = 'leader'; out.push(v);
  }
  return out;
}
export function tickFollower(E, e, c) {
  const g = c.game, key = e.sworn, sq = squadOf(key), ai = e.ai, w = g.world;
  if (!e.fol) return { mx: 0, mz: 0 };
  const o = ownerOf(g, key), same = o && !o.dead && (e.dim ?? 0) === (w?.dim ?? 0);
  const leader = same ? { id: 'leader', x: o.pos.x, y: o.pos.y, z: o.pos.z, yaw: o.yaw || 0, onGround: !!o.onGround } : null;
  if (sq.order === 'retreat' && (g.ticks | 0) > (sq.retreatUntil ?? 0)) setOrder(sq, 'follow');
  // a creeper close by: step away from it
  for (const m of E.list) if (m.type === 'bloomer' && !m.dead && Math.hypot(m.pos.x - e.pos.x, m.pos.z - e.pos.z) < 4) { const dx = e.pos.x - m.pos.x, dz = e.pos.z - m.pos.z; c.face(dx, dz); return { mx: dx, mz: dz }; }
  const foes = foesFor(g, E, e, key, o);
  const mine = followersOf(E, key), i = Math.max(0, mine.indexOf(e));
  const own = e.post ? { ...sq, order: e.fol.levy ? 'guard' : 'hold', anchor: e.post } : sq;
  const it = intent(own, { id: e.id, x: e.pos.x, z: e.pos.z, broken: e.fol.broken }, i, { leader, foes, morale: e.fol.morale ?? 0.6 });
  e.fol.broken = it.kind === 'flee' || (e.fol.morale ?? 0.6) < SQUAD.breakMorale ? true : (e.fol.morale ?? 0.6) > SQUAD.rallyMorale ? false : e.fol.broken;
  if (it.kind === 'teleport') {
    const at = standableNear(w, it.x, o.pos.y, it.z) || (o.onGround ? [o.pos.x, o.pos.y, o.pos.z] : null);
    if (at) { e.pos.x = at[0]; e.pos.y = at[1]; e.pos.z = at[2]; e.prev?.copy?.(e.pos); if (e.vel) { e.vel.x = e.vel.z = 0; } }
    return { mx: 0, mz: 0 };
  }
  if (it.kind === 'hold') { if (leader) c.face(leader.x - e.pos.x, leader.z - e.pos.z); return { mx: 0, mz: 0 }; }
  let tx = it.x, tz = it.z;
  if (it.kind === 'attack') {
    const t = E.list.find(m => m.id === it.target.id);
    if (t) {
      const d = Math.hypot(t.pos.x - e.pos.x, t.pos.z - e.pos.z), reach = SQUAD.reach + (t.w || 0.6) / 2;
      if (d < reach && ai.cd === 0 && Math.abs(t.pos.y - e.pos.y) < 2.2) { ai.cd = SQUAD.hit; e.attackAnim = 8; t.lastHitBy = e; t.lastHitAt = g.ticks | 0; E.damage?.(t, e.fol.dmg * (e.fol.fed > 0 ? FED.dmg : 1), e.pos, 0.4); }
      { const r = steer(g, e, t.pos.x, t.pos.y, t.pos.z, { doors: 'open' }); if (r) { c.face(r.mx, r.mz); return r; } }   // paths through doors, up stairs, round walls (squad.js steer: SERVICES.nav)
    }
  } else if (it.kind === 'move' && Math.hypot(tx - e.pos.x, tz - e.pos.z) > 3) {
    { const r = steer(g, e, tx, o?.pos.y ?? e.pos.y, tz, { doors: 'open' }); if (r) { c.face(r.mx, r.mz); return r; } }
  }
  const dx = tx - e.pos.x, dz = tz - e.pos.z; c.face(dx, dz);
  return { mx: dx, mz: dz };
}
AI.sworn = (E, e, c) => tickFollower(E, e, c);
// every 20 ticks: morale, gear, the roster (portals, saving)
export function stepFollower(g, e) {
  const key = e.sworn, o = ownerOf(g, key), sq = squadOf(key), E = g.entities;
  const near = o && Math.hypot(o.pos.x - e.pos.x, o.pos.z - e.pos.z) < 16;
  let allies = 1, foes = 0;
  for (const m of E.list) { if (m.dead) continue; const d = Math.hypot(m.pos.x - e.pos.x, m.pos.z - e.pos.z); if (d > 16) continue; if (m.sworn === key || (m.tamed && m.owner === key)) allies++; else if (m.def?.hostile) foes++; }
  e.fol.morale = morale({ leaderNear: !!near, horn: (sq.hornT || 0) > 0, prosperity: e.fol.prosper ?? prosperityOf(g, e.fol.sid), allies: allies + (near ? 1 : 0), foes, lost: sq.lost || 0, health: e.health / (e.maxHealth || 20) });
  if (e.fol.fed > 0) { e.fol.fed--; e.fol.morale = Math.min(1, e.fol.morale + FED.nerve); }
  pickUpGear(g, e);
  if (!e.fol.levy) F.roster.set(e.fol.uid, { snap: snapOne(e), follow: !e.post && sq.order !== 'hold' && sq.order !== 'guard' && !!near, owner: key, dim: e.dim ?? 0 });
}
export function snapOne(e) { return { type: 'sworn', x: +e.pos.x.toFixed(2), y: +e.pos.y.toFixed(2), z: +e.pos.z.toFixed(2), dim: e.dim ?? 0, health: e.health, maxHealth: e.maxHealth, sworn: e.sworn, fol: e.fol, post: e.post || null }; }
export function restoreFollower(g, o) {
  const e = g.entities.spawn('sworn', o.x, o.y, o.z); if (!e) return null;
  Object.assign(e, { sworn: o.sworn, fol: o.fol, post: o.post || null, persist: true, dim: o.dim ?? 0, maxHealth: o.maxHealth });
  e.fol.gear ||= { weapon: null, armor: [null, null, null, null] };
  if (e.fol.uid >= F.uid) F.uid = e.fol.uid + 1;
  applyFollower(g, e); if (o.health) e.health = Math.min(e.maxHealth, o.health);
  return e;
}
// Home-grown food in your hand: this one eats; sneaking, every sworn within reach eats one each -> how many ate
export function feed(g, ent, all = false) {
  const p = g.player, key = ownerKey(g);
  const mouths = (all ? followersOf(g.entities, key).filter(m => Math.hypot(m.pos.x - ent.pos.x, m.pos.z - ent.pos.z) <= FED.reach) : [ent]).filter(m => m.fol && !(m.fol.fed > FED.steps / 2));
  let n = 0;
  for (const m of mouths) {
    if (!isHomeFood(p.held?.())) break;
    if (p.mode !== 'creative') p.consumeHeld();
    m.fol.fed = FED.steps; m.health = m.maxHealth || m.health; n++;
    g.particles?.burst?.(m.pos.x, m.pos.y + 2.2, m.pos.z, 0xc8d07a, 8, 0.06);
  }
  if (n) { g.audio?.play?.('eat'); g.ui?.toast?.(n > 1 ? `Your own bread goes round: ${n} of your sworn will fight the harder for a day.` : 'It eats what you grew, and stands taller for a day.'); g.events?.emit?.('followers', 'fed', n); }
  return n;
}
function onInteract({ game: g, ent: e }) {
  const key = ownerKey(g); if (e.sworn !== key) return;
  if (isHomeFood(g.player?.held?.()) && feed(g, e, !!g.player.sneak)) return;
  const f = e.fol, rows = [['♥', '●'.repeat(Math.round(5 * e.health / (e.maxHealth || 20))).padEnd(5, '○'), '#e05060'], ['ᛏ', '●'.repeat(Math.round(5 * (f.morale ?? 0.6))).padEnd(5, '○'), '#e8d030'], ['ᚦ', '●'.repeat(Math.min(5, f.tier + 1)).padEnd(5, '○'), '#ff5a3a'], ['ᛒ', '●'.repeat(Math.min(5, Math.round(f.armor / 4))).padEnd(5, '○'), '#c0c0d8']];
  g.ui?.companionPanel?.(rows, e);
}
export const FOLLOWER_DEF = { display: 'Sworn', ai: 'sworn', folk: true, sworn: true, health: 20, speed: 0.1, xp: 0, dims: [0, 1, 2], w: 0.6, h: 1.95, drops: [], onInteract };

// ---------- the system ----------
let bound = null;
function bind(g) {
  if (bound === g) return; bound = g;
  const E = g.entities;
  if (E?.damage && !E.damage.swornArmor) { const d0 = E.damage.bind(E); E.damage = (e, amt, ...r) => d0(e, e?.sworn && e.fol ? armorReduce(amt, e.fol.armor || 0) : amt, ...r); E.damage.swornArmor = true; }
  g.events?.on?.('kill', e => { if (!e?.sworn) return; dropGear(g, e); if (e.fol?.folk) e.fol.folk.alive = false; F.roster.delete(e.fol?.uid); const sq = squadOf(e.sworn); sq.lost = (sq.lost || 0) + 1; });
}
function travelled(g) {
  const live = new Set((g.entities?.list || []).filter(e => e.sworn && !e.dead && e.fol).map(e => e.fol.uid));   // (was an undefined name: a dimension change with a band threw)
  for (const [uid, r] of F.roster) {
    if (live.has(uid)) continue;
    F.roster.delete(uid);
    if (r.follow && r.dim !== g.world.dim && ownerOf(g, r.owner)) F.follow.push(r); else F.pending.push(r.snap);
  }
}
export const followersSystem = system({
  name: 'followers',
  tick(g) {
    const E = g.entities; if (!E?.list || !g.world) return;
    bind(g);
    const t = g.ticks | 0, dim = g.world.dim | 0;
    if (F.lastDim !== null && F.lastDim !== dim) travelled(g);
    F.lastDim = dim;
    if (F.follow.length) { const keep = []; for (const r of F.follow) { const o = ownerOf(g, r.owner); if (!o || o.frozen || !o.onGround) { keep.push(r); continue; } const e = restoreFollower(g, { ...r.snap, x: o.pos.x + (Math.random() - 0.5) * 2, y: o.pos.y, z: o.pos.z + (Math.random() - 0.5) * 2, dim }); if (e) e.dim = dim; } F.follow = keep; }
    if (F.pending.length && t % 20 === 0) { const keep = []; for (const o of F.pending) { if ((o.dim ?? 0) !== dim || g.world.loadedAt?.(o.x, o.z, o.y) === false || !restoreFollower(g, o)) keep.push(o); } F.pending = keep; }
    for (const sq of Object.values(F.squads)) if (sq.hornT > 0) sq.hornT--;
    if (t % 20 === 0) for (const e of E.list) if (e.sworn && !e.dead && e.fol) stepFollower(g, e);
    if (t % 24000 === 0) for (const sq of Object.values(F.squads)) sq.lost = Math.max(0, (sq.lost || 0) - 1);
  },
  save() {
    const live = (bound?.entities?.list || []).filter(e => e.sworn && !e.dead && e.fol && !e.fol.levy).map(snapOne), ids = new Set(live.map(o => o.fol.uid));
    const away = [...F.pending, ...F.follow.map(r => r.snap), ...[...F.roster.values()].map(r => r.snap)].filter(o => !ids.has(o.fol?.uid) && (ids.add(o.fol?.uid), true));
    return { uid: F.uid, squads: Object.fromEntries(Object.entries(F.squads).map(([k, s]) => [k, { order: s.order === 'attack' || s.order === 'retreat' ? 'follow' : s.order, anchor: s.anchor }])), list: [...live, ...away] };
  },
  load(o) {
    resetFollowers();
    F.uid = Math.max(1, o?.uid | 0);
    for (const [k, s] of Object.entries(o?.squads || {})) { const sq = squadOf(k); sq.order = s.order || 'follow'; sq.anchor = s.anchor || null; }
    F.pending = Array.isArray(o?.list) ? o.list.slice() : [];
  },
});
// the horn: war horn (and an imported goat horn) command the band; crafted from a bone, iron and leather
for (const n of ['war_horn', 'goat_horn']) if (B[n] !== undefined && ITEMS[B[n]]) {
  ITEMS[B[n]].onUse = ({ game }) => { blowHorn(game, { sneak: !!game.player?.sneak }); };
  ITEMS[B[n]].onUseEntity = ({ game, ent }) => { blowHorn(game, { ent, sneak: !!game.player?.sneak }); };
}
if (B.war_horn !== undefined) shaped(['B  ', ' IB', ' LB'], { B: B.bone, I: B.iron_ingot, L: B.leather }, B.war_horn, 1, 'companions');
export { keyOfPlayer };
