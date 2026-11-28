// Active empires: the coarse strategic simulation of the dark powers. Pure logic (no world, no entities, no
// DOM): the live glue (src/empires/index.js) feeds it targets and the world arc's gates once per in-game hour
// and turns its decisions into horns, banners, outposts, patrols and raid waves near players. Cheap and
// persistent: one small record per seat, a few numbers each, saved with the world.
//
// Per hour, per living empire (only once the arc wakes it):
//   gather    resources += income (seat + outposts), faster as the world's shadow grows
//   recruit   army grows from resources up to a cap that rises with the days since it woke (abstract soldiers)
//   notice    targets (hamlets, the players' homes) are scored by worth (field good + wealth + folk), nearness
//             and the players' power; the best one above NOTICE becomes the empire's target
//   expand    every OUTPOST_EVERY hours it founds a war camp a step toward the target (never near spawn/home)
//   patrol    outposts send patrols (abstract until a player is near them)
//   raid      prepare (march) -> omen (horns, a darkened sky, black banners at the target) -> raid (classic waves
//             when a player is there; if nobody comes the raiders spoil the place and leave) -> rest
//   setbacks  a raid beaten, an outpost destroyed or the seat's heart broken costs army, resources and morale;
//             an empire whose seat heart is broken and whose ruler falls is gone
import { waveCount, waveComposition } from '../raids.js';

export const HOUR = 1000, DAY = 24000;
// every number in one place (classic raid numbers come from raids.js: waves per difficulty, the mix per wave)
export const EMPIRE = {
  income: 1.0, incomeOutpost: 0.6, recruitCost: 3, armyBase: 8, armyPerDay: 4, armyMax: 160,
  notice: 0.35, noticeRange: 5000, outpostEvery: 36, maxCamps: 3, campStep: [420, 640], safeSpawn: 600, safeHome: 140, campToTarget: 200,
  patrolEvery: 8, patrolSize: [2, 5], patrolSpeed: 260,   // blocks per hour
  marchSpeed: 500, omenHours: 10, waitHours: 24, restHours: 72,
  raidArmyMul: 1.25,                                      // army needed: the raid's soldiers x this
  setback: { raidLost: 0.5, camp: 14, outpost: 20, heart: 0.6, morale: 0.25 },
};
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
export function mulberry(a) { a >>>= 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

// a fresh empire record for a seat (s: { id, x, z, y, faction, name })
export function newEmpire(s, hour = 0) {
  return { realm: s.realm || 0, noRaids: !!s.noRaids, id: s.id, x: s.x, z: s.z, y: s.y ?? 64, faction: s.faction, name: s.name || '', woke: -1, res: 0, army: 0, morale: 1, camps: [], outposts: [], patrols: [],
    target: null, raid: null, lastCamp: hour, lastRaid: -1e9, fallen: false, heart: true, ruler: true, raids: { won: 0, lost: 0 }, rng: (s.id * 2654435761) >>> 0 };
}
const rngOf = e => { const r = mulberry(e.rng); return () => { const v = r(); e.rng = (e.rng + 0x9E3779B9) >>> 0; return v; }; };

// the threat a raid on a target brings: 0 at spawn for a new, weak player; grows with the target's distance,
// the days since the empire woke, the players' power and the world's shadow. Classic omen levels 1..5 follow.
export function threatOf(ctx, t, e) {
  const days = Math.max(0, (ctx.hour - (e?.woke ?? ctx.hour)) / 24);
  return clamp((t.danger ?? 0) + days / 30 + (ctx.power ?? 0) * 0.5 + (ctx.shadow ?? 0) * 0.5, 0, 3);
}
export const omenOf = threat => clamp(1 + Math.floor(threat * 1.4), 1, 5);
// the soldiers of a whole raid (classic waves for the difficulty and omen) plus the empire's own: a dark mage in
// every wave from the third (two once the threat is high) and a warlord leading the last wave
export function raidPlan(diff, omen, threat, faction, rand = Math.random) {
  const n = waveCount(diff, omen), waves = [];
  for (let w = 1; w <= n; w++) {
    const list = waveComposition(w, diff, rand);
    if (w >= 3) { list.push('gloom_magus'); if (threat > 2) list.push('gloom_magus'); }
    if (faction === 'silt_throne' && w >= 2) list.push('bog_crone');
    if (w === n) { const i = list.indexOf('reaver_captain'); if (i >= 0) list[i] = 'warlord'; else list.push('warlord'); }
    waves.push(list);
  }
  return waves;
}
export const raidSoldiers = waves => waves.reduce((a, w) => a + w.length, 0);

// score of a target for an empire: worth (0..~3), discounted by distance from the empire's nearest foothold
export function targetScore(e, t, ctx) {
  const feet = [{ x: e.x, z: e.z }, ...e.camps, ...e.outposts];
  let d = 1e9; for (const f of feet) d = Math.min(d, dist(f, t));
  if (d > EMPIRE.noticeRange) return 0;
  const near = 1 - d / EMPIRE.noticeRange;
  const power = t.kind === 'home' ? 1 + (ctx.power ?? 0) * 0.5 : 1;
  return (t.worth ?? 0) * (0.35 + 0.65 * near) * power;
}

// one strategic hour for one empire. ctx: { hour, diff, gates: { wake, raids, campaign, war }, targets: [{id, kind, x, z, worth, danger}],
//   power, shadow, spawn: {x, z}, homes: [{x, z}], rules: { spawning, griefing } }. Returns the events of the hour.
export function hourTick(e, ctx) {
  const ev = [];
  if (e.fallen) return ev;
  const r = rngOf(e), G = ctx.gates || {};
  if (e.woke < 0) { if (!G.wake) return ev; e.woke = ctx.hour; ev.push({ t: 'woke', id: e.id }); }
  const days = (ctx.hour - e.woke) / 24;
  // gather and recruit
  e.res += (EMPIRE.income + EMPIRE.incomeOutpost * (e.outposts.length + e.camps.length)) * (1 + (ctx.shadow ?? 0)) * e.morale;
  const cap = Math.min(EMPIRE.armyMax, Math.floor(EMPIRE.armyBase + EMPIRE.armyPerDay * days * (G.campaign ? 2 : 1) * (G.war ? 1.5 : 1)));
  while (e.res >= EMPIRE.recruitCost && e.army < cap) { e.res -= EMPIRE.recruitCost; e.army++; }
  e.morale = Math.min(1, e.morale + 0.004);
  // notice: the best target above the threshold
  let best = null, bs = EMPIRE.notice;
  for (const t of ctx.targets || []) { const s = targetScore(e, t, ctx); if (s > bs) { bs = s; best = t; } }
  if (best && (!e.target || e.target.id !== best.id) && !e.raid) { e.target = { id: best.id, kind: best.kind, x: best.x, y: best.y, z: best.z, sid: best.sid }; ev.push({ t: 'notice', id: e.id, target: e.target }); }
  if (!best && e.target && !e.raid) e.target = null;
  // expand: a war camp a step toward the target
  if (!e.realm && e.target && G.raids && ctx.hour - e.lastCamp >= EMPIRE.outpostEvery && e.camps.length < EMPIRE.maxCamps + (G.war ? 2 : 0)) {
    const from = [{ x: e.x, z: e.z }, ...e.camps].reduce((m, f) => (dist(f, e.target) < dist(m, e.target) ? f : m));
    const d = dist(from, e.target), step = EMPIRE.campStep[0] + r() * (EMPIRE.campStep[1] - EMPIRE.campStep[0]);
    if (d > step + EMPIRE.campToTarget) {
      const k = step / d, side = (r() - 0.5) * 160;
      const ux = (e.target.x - from.x) / d, uz = (e.target.z - from.z) / d;
      const c = { id: (e.id * 31 + e.camps.length * 7919 + ctx.hour) | 0, x: Math.round(from.x + (e.target.x - from.x) * k - uz * side), z: Math.round(from.z + (e.target.z - from.z) * k + ux * side), built: false, garrison: 6 };
      const okSpawn = Math.hypot(c.x - (ctx.spawn?.x ?? 0), c.z - (ctx.spawn?.z ?? 0)) > EMPIRE.safeSpawn;
      const okHome = !(ctx.homes || []).some(h => dist(h, c) < EMPIRE.safeHome) && dist(c, e.target) > EMPIRE.campToTarget * 0.8;
      if (okSpawn && okHome && e.army >= 10) { e.camps.push(c); e.army -= 6; e.lastCamp = ctx.hour; ev.push({ t: 'camp', id: e.id, camp: c }); }
      else e.lastCamp = ctx.hour - EMPIRE.outpostEvery / 2;
    }
  }
  // patrols from the outposts and camps toward the target
  if (!e.realm && ctx.rules?.spawning !== false && ctx.diff !== 'peaceful') for (const c of e.camps.concat(e.outposts)) {
    if ((ctx.hour + (c.id & 7)) % EMPIRE.patrolEvery || e.army < 8 || e.patrols.length >= 4) continue;
    const n = EMPIRE.patrolSize[0] + Math.floor(r() * (EMPIRE.patrolSize[1] - EMPIRE.patrolSize[0] + 1));
    const goal = e.target || { x: c.x + (r() - 0.5) * 800, z: c.z + (r() - 0.5) * 800 };
    e.patrols.push({ id: (c.id * 13 + ctx.hour) | 0, x: c.x, z: c.z, gx: goal.x, gz: goal.z, n, age: 0, live: false });
    e.army -= n; ev.push({ t: 'patrol', id: e.id, n });
  }
  for (const p of e.patrols) {
    if (p.live) continue;
    const d = Math.hypot(p.gx - p.x, p.gz - p.z), s = Math.min(d, EMPIRE.patrolSpeed);
    if (d > 1) { p.x += (p.gx - p.x) / d * s; p.z += (p.gz - p.z) / d * s; }
    p.age++;
  }
  // patrols that wander too long go home (back into the army)
  e.patrols = e.patrols.filter(p => { if (!p.live && p.age > 24) { e.army += p.n; return false; } return true; });
  // raids: prepare, march, omen, strike or spoil, rest
  raidStep(e, ctx, r, ev);
  return ev;
}

function raidStep(e, ctx, r, ev) {
  const G = ctx.gates || {};
  const R = e.raid;
  if (!R) {
    if (!G.raids || !e.target || ctx.diff === 'peaceful' || ctx.rules?.spawning === false) return;
    if (e.noRaids || (e.realm && !G.campaign)) return;   // the isles only keep; the Hoard comes up through the gates once the Ember realm is known
    if (ctx.hour - e.lastRaid < EMPIRE.restHours / (G.war ? 2 : 1)) return;
    const t = (ctx.targets || []).find(q => q.id === e.target.id) || e.target;
    if (t.kind === 'home') { e.target = null; return; }    // classic: no raids on a lone home
    const threat = threatOf(ctx, t, e);
    if (threat < 0.4 && !G.campaign) return;                 // a new, weak player near spawn is left alone
    const omen = omenOf(threat), waves = raidPlan(ctx.diff || 'normal', omen, threat, e.faction, r), need = Math.ceil(raidSoldiers(waves) * EMPIRE.raidArmyMul);
    if (e.army < need) return;
    const from = [{ x: e.x, z: e.z }, ...e.camps].reduce((m, f) => (dist(f, t) < dist(m, t) ? f : m));
    e.army -= raidSoldiers(waves);
    e.raid = { id: (e.id * 17 + ctx.hour) | 0, target: { id: t.id, kind: t.kind, x: t.x, y: t.y, z: t.z, sid: t.sid }, state: 'march', hours: Math.ceil(dist(from, t) / EMPIRE.marchSpeed), omen, threat, waves, soldiers: raidSoldiers(waves), started: ctx.hour };
    ev.push({ t: 'raid_prepare', id: e.id, raid: e.raid });
    return;
  }
  if (R.target?.kind === 'home' && R.state !== 'live') { e.army += R.soldiers || 0; e.raid = null; e.target = null; return; }   // old saves: homes are no longer raided
  if (R.state === 'live') return;                           // the live glue runs the waves and reports the end
  if (--R.hours > 0) return;
  if (R.state === 'march') { R.state = 'omen'; R.hours = EMPIRE.omenHours; ev.push({ t: 'omen', id: e.id, raid: R }); return; }
  if (R.state === 'omen') { R.state = 'waiting'; R.hours = EMPIRE.waitHours; ev.push({ t: 'arrive', id: e.id, raid: R }); return; }
  if (R.state === 'waiting') {                                // nobody came: they spoil the place and go home
    ev.push({ t: 'spoil', id: e.id, raid: R });
    endRaid(e, ctx.hour, 'spoiled');
  }
}
// the live raid ended: 'won' (the players beat it), 'lost' (the target fell), 'spoiled' (nobody defended it)
export function endRaid(e, hour, result, survivors = null) {
  const R = e.raid; if (!R) return;
  const back = survivors ?? (result === 'won' ? 0 : Math.round(R.soldiers * 0.6));
  e.army += back;
  if (result === 'won') { e.raids.lost++; e.morale = Math.max(0.2, e.morale - EMPIRE.setback.morale); e.res *= 1 - EMPIRE.setback.raidLost; }
  else { e.raids.won++; e.res += R.soldiers; }
  e.lastRaid = hour; e.raid = null;
}
// setbacks
export function campDestroyed(e, campId) {
  const n = e.camps.length; e.camps = e.camps.filter(c => c.id !== campId);
  if (e.camps.length < n) { e.army = Math.max(0, e.army - EMPIRE.setback.camp); e.morale = Math.max(0.2, e.morale - EMPIRE.setback.morale * 0.5); return true; }
  return false;
}
export function outpostDestroyed(e, outpostId) {
  const n = e.outposts.length; e.outposts = e.outposts.filter(c => c.id !== outpostId);
  if (e.outposts.length < n) { e.army = Math.max(0, e.army - EMPIRE.setback.outpost); e.morale = Math.max(0.2, e.morale - EMPIRE.setback.morale); return true; }
  return false;
}
// the seat's heart (the summoning cage) broken, or its ruler slain; both and the empire falls
export function seatBlow(e, what) {
  if (e.fallen) return false;
  if (what === 'heart') e.heart = false; else if (what === 'ruler') e.ruler = false;
  e.army = Math.floor(e.army * (1 - EMPIRE.setback.heart)); e.res *= 0.5; e.morale = 0.2;
  if (!e.heart && !e.ruler) { e.fallen = true; e.raid = null; e.camps = []; e.patrols = []; e.target = null; return true; }
  return false;
}
// soldiers killed near a seat, camp or patrol come out of the army
export const killed = (e, n = 1) => { e.army = Math.max(0, e.army - n); };

// the whole simulation: a map of empires, one tick per in-game hour, bounded catch-up after a long absence
export class EmpireSim {
  constructor() { this.E = new Map(); this.hour = 0; }
  ensure(s) { if (!this.E.has(s.id)) this.E.set(s.id, newEmpire(s, this.hour)); return this.E.get(s.id); }
  // run every whole hour from the last one to `hour` (at most maxHours, the rest is skipped like a long sleep)
  advance(hour, ctxOf, maxHours = 72) {
    const out = [];
    if (hour <= this.hour) return out;
    const from = Math.max(this.hour + 1, hour - maxHours + 1);
    for (let h = from; h <= hour; h++) { this.hour = h; for (const e of this.E.values()) { const ctx = ctxOf(e, h); ctx.hour = h; for (const v of hourTick(e, ctx)) out.push(v); } }
    this.hour = hour;
    return out;
  }
  save() { return { hour: this.hour, E: [...this.E.values()] }; }
  load(o) { this.E = new Map(); this.hour = o?.hour || 0; for (const e of o?.E || []) this.E.set(e.id, Object.assign(newEmpire(e, this.hour), e)); }
}
