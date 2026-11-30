// The realm: live glue of the one world simulation (src/realm/world.js) and the game. One system, 'world_sim':
//   time       the model's hour follows the game's (1000 ticks); each game tick runs one phase of the hour
//              (worldPhase: civ in slices, the war, the rest), so no tick carries more than a few milliseconds;
//              after a load or a long sleep it catches up at most CATCHUP hours.
//   the land   settlements are guessed from the generator's landmark grid at once (model.js guessSite) and refined
//              to the real site (st._cell('landmark')) before a player comes near; every settlement the villagers
//              package makes near a player (g.folk.state.settlements) is joined to the model (registerSettlement,
//              by its bell), so the village you walk into is the one the world has been simulating.
//   standing   src/realm/standing.js is bound to the model (HOOK: places, roads, folk ids); deeds come in from the
//              game's events (kills by a settlement, trades, raids won, bosses, cures, gifts and orders in talk.js);
//              once a game day pledges are reviewed: a pledged settlement joins your realm (its villagers' vx.realm,
//              so the war horn's band grows), sends gifts, and, threatened, asks for help.
//   signs      src/realm/signs.js: what a player can see and hear of the model near them (caravans as horses on the
//              road, a host as real soldiers, refugees, messengers with emeralds and letters, drums and bells).
//   talk       src/realm/talk.js: sneak-use a villager (gestures, a short line, gifts, spoken orders).
//   items      src/realm/items.js: the sigil, writs, scrolls and sealed laws, the lectern, scouts' charts.
// Events: g.events.emit('realm', kind, payload) for every row of the model's hour that matters (rise, march, siege,
// sack, held, freed, fall, refugees, founded, grown, famine, law, job, levy, tribute, beacon, dawn, scouted ...).
// API on g.realm: { W, near(x, z, r), at(x, z), nameOf(i), pledged(), totals(), willing(i, order), deliver(i, item) }.
// Saved in meta.systems.world_sim: { world (saveWorld), standing (saveStanding) }; a save from another model version is
// dropped and the world regenerated (the player's world and inventory are never touched by this system).
import { system, HOOKS, SERVICES } from '../registry.js';
import { createWorld, worldPhase, hourPhases, saveWorld, loadWorld, registerSettlement, realmTotals, rebuildGrid, catchUp } from './world.js';
import { FLAG, KIND, KIND_NAMES, nameOfSettlement, nearest, GEN } from './model.js';
import { HOOK, standing, willing, deed, tickStanding, reviewPledges, pledges, saveStanding, loadStanding, resetStanding, bucket, pkeyOf, kingdomOf } from './standing.js';
import { baseline } from '../magic/power.js';
import { BY_NAME } from '../blocks.js';
import { lordAlive } from './war.js';
import { tickHome, resetHome, HS, baseOf, fameNow, attraction, homeRec, xpEarned } from './home.js';

export const REALM_LIVE = { SAVE_EVERY: 2400, hourTicks: 1000, CATCHUP: 72, linkEvery: 40, refineR: 1400, refineEvery: 30, pledgeEvery: 1200, quiet: new Set(['depart', 'caravan', 'born', 'built']) };
import { R, onRealm, emitRealm, pledgedSet, nameOf } from './state.js';
export { R, onRealm, pledgedSet, nameOf };
export function resetRealm() { R.snap = null; R.snapAt = 0; R.dirty = false; R.refined = null; R.W = null; R.saved = null; R.phase = 0; R.base = null; R.links = new Map(); R.ctx = {}; R.lastPledge = 0; R.ready = false; R.seed = null; resetStanding(); resetHome(); }

// ---------- the model bound to standing ----------
function bind(W) {
  HOOK.simOf = sid => { const i = R.links.get(String(sid)); return i === undefined ? null : i; };
  HOOK.placeOf = id => { const i = +String(id).replace(/^s:/, ''); return Number.isInteger(i) && i >= 0 && i < W.S.n && W.S.alive[i] ? { x: W.S.x[i], z: W.S.z[i] } : null; };
  HOOK.placesNear = (x, z, r) => { const out = []; for (const i of W.G.near(x, z, r)) if (W.S.alive[i] && !(W.S.flags[i] & FLAG.evil) && Math.hypot(W.S.x[i] - x, W.S.z[i] - z) <= r) out.push('s:' + i); return out; };
  HOOK.neighbours = id => { const i = +String(id).replace(/^s:/, ''); if (!(i >= 0 && i < W.S.n)) return []; return Array.from(W.R.neighbours(i, W.S.n), j => 's:' + j); };
  for (let i = 0; i < W.S.n; i++) if (typeof W.S.link[i] === 'string') R.links.set(W.S.link[i], i);
}
function makeCtx(g) {
  const p = g.player, W = R.W, ps = pledgedSet(g);
  // the kingdom grows from your home base (src/realm/home.js: the works package's homeBase, else your bed), not a button
  const hb = HS.base || baseOf(g);
  const home = hb ? { x: hb.x, z: hb.z } : g.meta?.homes?.[0] ? { x: g.meta.homes[0][0] ?? g.meta.homes[0].x, z: g.meta.homes[0][2] ?? g.meta.homes[0].z } : null;
  Object.assign(R.ctx, {
    power: baseline(p), pledgedSet: ps, pledged: ps.size,
    willing: (i, order) => willing(g, 's:' + i, order),
    player: p?.pos ? { x: p.pos.x, z: p.pos.z } : null,
    home: home && Number.isFinite(home.x) ? home : (p?.pos ? { x: p.pos.x, z: p.pos.z } : null),
  });
  return R.ctx;
}

// ---------- start / load ----------
function ensure(g) {
  if (R.W && R.seed === (g.gen?.seed | 0)) return R.W;
  if (!g.gen) return null;
  const seed = g.gen.seed | 0, spawn = g.worldSpawn ? { x: g.worldSpawn.x ?? g.worldSpawn[0] ?? 0, z: g.worldSpawn.z ?? g.worldSpawn[2] ?? 0 } : { x: 0, z: 0 };
  let W = null;
  if (R.saved?.world && (R.saved.world.seed | 0) === seed) { try { W = loadWorld(R.saved.world); } catch (e) { console.error(e); W = null; } }
  if (W && R.saved.standing) loadStanding(R.saved.standing); else resetStanding();
  if (!W) W = createWorld(seed, { spawn: { x: Math.round(spawn.x) || 0, z: Math.round(spawn.z) || 0 } });
  R.W = W; R.seed = seed; R.phase = 0; R.links = new Map();
  R.base = null;
  bind(W);
  listen(g);
  if (!W.deep) deepCities(g, W);
  W.lords.forEach((l, k) => { if (!l.seat.site) seatOnCastle(g, W, k); });
  R.ready = true;
  return W;
}
// the Deep's cities (src/deep/living.js) join the one model as evil, deep settlements with their tunnels as roads
export const DEEP_BOX = 6000;
function deepCities(g, W) {
  W.deep = true;
  import('../deep/living.js').then(m => {
    if (R.W !== W || !m.registerDeepCities) return;
    const sp = W.spawn || { x: 0, z: 0 };
    try { const idx = m.registerDeepCities(W.S, W.R, g.gen, { x0: sp.x - DEEP_BOX, z0: sp.z - DEEP_BOX, x1: sp.x + DEEP_BOX, z1: sp.z + DEEP_BOX }); for (const i of idx) W.S.founded[i] = W.hour; rebuildGrid(W); W.R.dirty = true; R.dirty = true; }
    catch (e) { console.error(e); }
  }).catch(() => {});
}
const gameHour = g => Math.floor((g.ticks || 0) / REALM_LIVE.hourTicks);

// ---------- linking the real settlements near players ----------
const bellOf = s => (Array.isArray(s.bell) ? { x: s.bell[0], y: s.bell[1], z: s.bell[2] } : s.bell && Number.isFinite(s.bell.x) ? s.bell : null);
function kindOfFolk(s) {
  const k = s.vx?.kind, size = s.vx?.townSite?.size || s.size;
  if (size === 'city') return KIND.city; if (size === 'town') return KIND.town; if (size === 'village') return KIND.village;
  if (k === 'town') return KIND.town; if (k === 'ruin') return KIND.village;
  return s.folk?.length > 6 ? KIND.village : KIND.hamlet;
}
// deadline (performance.now() ms): new settlements are registered while it lasts (always one), the rest on the next
// tick (R.linkMore; round 4: a flight past many villages registered them all in one tick, world_sim.link 58 ms)
export function linkFolk(g, deadline = Infinity) {
  const W = R.W, all = g.folk?.state?.settlements; if (!W || !all) return 0;
  let n = 0; R.linkMore = false;
  for (const s of Object.values(all)) {
    if (!s) continue;
    if (R.links.has(String(s.id))) {
      // a ruin the villagers woke (or a village emptied) is the same place in the model
      const i = R.links.get(String(s.id));
      if (W.S.flags[i] & FLAG.ruined && !s.dormant) { let alive = 0; for (const v of s.folk || []) if (v.alive) alive++; if (alive >= 2) { W.S.flags[i] &= ~FLAG.ruined; W.S.adult[i] += alive * 4; W.S.child[i] += alive; W.S.food[i] += alive * 30; W.S.houses[i] = Math.max(W.S.houses[i], alive); } }
      continue;
    }
    if (n > 0 && performance.now() > deadline) { R.linkMore = true; continue; }
    const b = bellOf(s); if (!b) continue;
    const i = registerSettlement(W, { x: b.x, z: b.z, y: b.y, kind: s.vx ? kindOfFolk(s) : undefined, link: String(s.id), real: true, snap: 300, pop: (s.folk?.length || 3) * 6 });
    W.S.flags[i] |= FLAG.visited; R.links.set(String(s.id), i); n++;
    if (s.vx?.kind === 'ruin' || s.dormant) { W.S.flags[i] |= FLAG.ruined; }
  }
  return n;
}
// refine guessed cells near the player to the generator's real landmark sites
export function refineNear(g, x, z, budget = 1) {
  const W = R.W, st = g.gen?.st; if (!W || !st?._cell) return 0;
  const S = W.S, C = GEN.cell; let done = 0;
  R.refined ||= new Set();
  for (const i of W.G.near(x, z, REALM_LIVE.refineR)) {
    if (done >= budget) break;
    if (!S.alive[i] || S.cx[i] < -1e8 || S.flags[i] & (FLAG.visited | FLAG.real | FLAG.seat)) continue;
    const key = S.cx[i] + ',' + S.cz[i]; if (R.refined.has(key)) continue;
    R.refined.add(key); done++;
    let site = null; try { site = st._cell('landmark', S.cx[i], S.cz[i]); } catch { site = null; }
    if (!site) { S.alive[i] = 0; continue; }       // no settlement there after all (water, rock): it was never seen
    const kind = site.kind === 'castle' ? KIND.castle : site.kind === 'manor' ? KIND.hamlet : ({ hamlet: KIND.hamlet, village: KIND.village, town: KIND.town, city: KIND.city })[site.size] ?? S.kind[i];
    S.x[i] = site.x; S.z[i] = site.z; S.y[i] = site.y || 0; S.kind[i] = kind; S.flags[i] |= FLAG.real;
    if (site.state === 'fallen' || site.kind === 'village_ruin') { S.flags[i] |= FLAG.ruined; S.child[i] = S.student[i] = S.adult[i] = S.elder[i] = S.wizard[i] = 0; }
    if (site.state === 'besieged') S.threat[i] = Math.max(S.threat[i], 0.8);
  }
  if (done) rebuildGrid(W);
  return done;
}

// a risen warlord takes a real stronghold near where the model put him: a castle of the generator's landmark grid
// (an occupied or fallen one first), so his seat is a place you can find, see and storm
export function seatOnCastle(g, W, k, cells = 2) {
  const l = W.lords[k], st = g.gen?.st; if (!l || l.seat.site || !st?._cell) return false;
  const gx0 = Math.floor(l.seat.x / GEN.cell), gz0 = Math.floor(l.seat.z / GEN.cell), list = [];
  for (let dx = -cells; dx <= cells; dx++) for (let dz = -cells; dz <= cells; dz++) list.push([gx0 + dx, gz0 + dz]);
  let best = null, bs = -Infinity;
  const step = () => {
    for (let n = 0; n < 2 && list.length; n++) {
      const [gx, gz] = list.shift(); let s = null; try { s = st._cell('landmark', gx, gz); } catch { s = null; }
      if (!s || s.kind !== 'castle') continue;
      const sc = (s.state === 'occupied' ? 3 : s.state === 'fallen' ? 2 : 0) + (s.size === 'huge' ? 1 : s.size === 'large' ? 0.5 : 0) - Math.hypot(s.x - l.seat.x, s.z - l.seat.z) / 1500;
      if (sc > bs) { bs = sc; best = s; }
    }
    if (list.length) { if (g.idle) g.idle(step, 'realm-seat-' + k); else step(); return; }
    if (!best || R.W !== W) return;
    const dx = best.x - l.seat.x, dz = best.z - l.seat.z;
    l.seat.x = best.x; l.seat.z = best.z; l.seat.site = best.id ?? true; l.domain.x = best.x; l.domain.z = best.z;
    if (l.sid >= 0) { W.S.x[l.sid] = best.x; W.S.z[l.sid] = best.z; W.S.y[l.sid] = best.y || 0; W.S.flags[l.sid] |= FLAG.real; }
    const A = W.A; for (let a = 0; a < A.n; a++) if (A.alive[a] && A.owner[a] === k && A.camp[a] === l.sid && A.state[a] === 6) { A.x[a] += dx; A.z[a] += dz; }
    rebuildGrid(W); R.dirty = true;
  };
  if (g.idle) g.idle(step, 'realm-seat-' + k); else step();
  return true;
}

// ---------- deeds from the game ----------
function listen(g) {
  if (!g.events?.on || R.listeners.has(g.events)) return;
  R.listeners.add(g.events);
  const near = (x, z, r = 96) => { const W = R.W; if (!W) return -1; return nearest(W.S, W.G, x, z, r, i => !(W.S.flags[i] & FLAG.evil)); };
  g.events.on('kill', e => {
    if (!e || !R.W) return;
    const credit = e.playerHitAt !== undefined && (g.ticks ?? 0) - e.playerHitAt <= 100;
    emitRealm('kill', e, credit);
    if (!credit) return;
    if (e.def?.boss) { deed(g, e.type === 'hollow_warden' ? 'warden' : 'boss', 1, null); return; }
    if (e.folk && e.def?.folk) { deed(g, 'murder', 1, e); return; }
    if (e.def?.hostile) { const i = near(e.pos.x, e.pos.z, 96); if (i >= 0) deed(g, e.raid || e.realmReg !== undefined ? 'raid_won' : 'protect', e.raid || e.realmReg !== undefined ? 0.2 : 1, 's:' + i); }
  });
  g.events.on('trade', v => { if (v?.sid) deed(g, 'trade', 1, v); });
  g.events.on('raid', (k, r) => { if (k === 'won' && r?.sid) deed(g, 'raid_won', 1, String(r.sid)); });
  g.events.on('empire', (k, o) => { if (k === 'freed' && o && Number.isFinite(o.x)) deed(g, 'defend', 1, { x: o.x, z: o.z }); });
  g.events.on('flag', k => { if (k === 'cured') deed(g, 'heal', 1, null); });
  g.events.on('folk', (k, a) => { if (k === 'settled' && a?.sid) deed(g, 'answered', 0.3, a); });
}

// ---------- the hour's events: signs, rumour, the bus ----------
function onHour(g) {
  const W = R.W, ev = W.ev, p = g.player?.pos;
  for (const e of ev) {
    if (REALM_LIVE.quiet.has(e.t) && !(p && e.i !== undefined && Math.hypot(W.S.x[e.i] - p.x, W.S.z[e.i] - p.z) < 600)) continue;
    g.events?.emit?.('realm', e.t, e);
  }
  for (const e of ev) if (e.t === 'rise') seatOnCastle(g, W, e.lord);
  emitRealm('hour', ev);
  if (ev.some(e => e.t === 'fall' || e.t === 'beacon' || e.t === 'dawn' || e.t === 'levy' || e.t === 'rise')) R.dirty = true;
  // the realm's own answers: obedience feeds power back; pleas from the threatened; tribute to the realm
  if (W.obeyed > 0 && g.player) { try { const pot = g.player.pot ||= { v: 1, pts: 0, by: {} }; const add = W.obeyed * 2; pot.pts += add; pot.by.law = (pot.by.law || 0) + add; } catch {} }
}

function daily(g) {
  const W = R.W; if (!W) return;
  ownVillagePledge(g, W);
  const changed = reviewPledges(g, pkeyOf(g), sid => { const i = +sid; return W.S.alive[i] ? Math.round(W.S.pop(i)) : 0; });
  const key = pkeyOf(g);
  for (const [kind, sid] of changed) {
    if (sid == null) continue;
    const i = +sid, link = W.S.link[i], fs = link && g.folk?.state?.settlements?.[link];
    if (fs) { fs.vx ||= {}; fs.vx.realm ||= {}; if (kind === 'pledge') fs.vx.realm[key] = true; else delete fs.vx.realm[key]; }
    if (kind === 'pledge') { (W.posts ||= []).push({ kind: 'pledge', from: i, to: 'player', emerald: Math.max(3, Math.round(W.S.emerald[i] * 0.1)), at: W.hour, t: 0 }); W.S.emerald[i] *= 0.9; }
    emitRealm(kind, i);
  }
  // the pledged who are threatened ask you for help (a letter and a gift on the road to you)
  const B = bucket(g, key);
  for (const sid of pledges(g)) {
    const i = +sid; if (!W.S.alive[i] || W.S.threat[i] < 0.45 || B.pleas[sid] && W.hour - B.pleas[sid] < 24 * 4) continue;
    B.pleas[sid] = W.hour;
    (W.posts ||= []).push({ kind: 'plea', from: i, to: 'player', emerald: Math.max(2, Math.round(W.S.emerald[i] * 0.05)), at: W.hour, t: 0 });
  }
}

// your own village (src/realm/home.js) is yours from the start: pledged in the model, never unpledged by a review
function ownVillagePledge(g, W) {
  const B = bucket(g); B.own = null;
  for (const sid of HS.sids) {
    const i = R.links.get(String(sid)); if (i === undefined) continue;
    const fs = g.folk?.state?.settlements?.[sid]; if (!fs?.vx?.home) continue;
    B.own = String(i); if (!B.pledged[B.own]) B.pledged[B.own] = g.ticks || 1;
    break;
  }
}
// ---------- the system ----------
export const realmSystem = system({
  name: 'world_sim',
  tick(g) {
    if (!g.player || !g.gen || (g.world && g.world.dim !== 0 && !R.W)) return;
    R.game = g;
    let tq = performance.now(); const lap = (k) => { const t = performance.now(); g.budget?.rec?.('world_sim.' + k, t - tq, true); tq = t; };   // the parts in the budget report (round 4)
    const W = ensure(g); lap('ensure'); if (!W) return;
    if (!g.realm) g.realm = realmApi(g);
    listen(g);
    const t = g.ticks | 0;
    if (R.base === null) R.base = W.hour - gameHour(g);
    // after a long absence (or a sleep) the model catches up coarsely; then one phase a tick
    let behind = gameHour(g) + R.base - W.hour;
    if (behind > REALM_LIVE.CATCHUP) { R.base -= behind - REALM_LIVE.CATCHUP; behind = REALM_LIVE.CATCHUP; }
    // behind (a sleep, a load stall, a void hold: the game's hours run on while systems wait) the hours are caught up one
    // phase per tick, back to back, never several whole hours in one tick (performance owner 2026-11-29: six hours at
    // once was a 40-220 ms world_sim tick); one hour is ~5 phases, so six hours take ~1.5 s
    if (behind >= 1 || R.phase > 0) {
      const ctx = R.phase === 0 ? makeCtx(g) : R.ctx;
      if (worldPhase(W, ctx, R.phase++)) { R.phase = 0; lap('phase'); onHour(g); lap('onHour'); }
    }
    lap('phase');
    if (t % REALM_LIVE.linkEvery === 0 || R.linkMore) { linkFolk(g, g.budget?.deadline ? g.budget.deadline(1) : Infinity); lap('link'); }
    if (t % REALM_LIVE.refineEvery === 0 && g.player.pos) { const x = g.player.pos.x, z = g.player.pos.z; if (g.idle) g.idle(() => refineNear(g, x, z, 1), 'realm-refine'); else refineNear(g, x, z, 1); }   // (a landmark cell costs ~10 ms: idle time)
    if (t % 20 === 0) { tickStanding(g, t); lap('standing'); }
    tickHome(g, W, t); lap('home');
    if (t - R.lastPledge >= REALM_LIVE.pledgeEvery) { R.lastPledge = t; daily(g); lap('daily'); }
    emitRealm('tick', g); lap('emit');
  },
  // the world is saved every SAVE_EVERY ticks at most (the game saves every 30 s; a few hundred KB each time would
  // be wasted): between, the last snapshot is handed back
  save() {
    if (!R.W) return R.saved || null;
    const t = R.game?.ticks | 0;
    if (!R.snap || t - R.snapAt >= REALM_LIVE.SAVE_EVERY || t < R.snapAt || R.dirty) { R.snap = { v: 1, world: saveWorld(R.W), standing: saveStanding() }; R.snapAt = t; R.dirty = false; }
    return R.snap;
  },
  load(o) {
    resetRealm();
    R.saved = o && typeof o === 'object' ? o : null;
  },
});

// ---------- API ----------
export function settlementAt(x, z, r = 160) { const W = R.W; if (!W) return -1; return nearest(W.S, W.G, x, z, r); }
export function simOfFolk(sid) { const i = R.links.get(String(sid)); return i === undefined ? -1 : i; }
// names of the settlements a player may write to (known to you or near): [[name, i]]
export function knownNames(g, x, z, r = 6000) {
  const W = R.W; if (!W) return [];
  const B = bucket(g), out = [];
  for (const i of W.G.near(x, z, r)) if (W.S.alive[i] && (B.recs['s:' + i] || W.S.flags[i] & FLAG.visited || Math.hypot(W.S.x[i] - x, W.S.z[i] - z) < 1500)) out.push([nameOf(i), i]);
  out.sort((a, b) => b[0].length - a[0].length);
  return out;
}
// the warlord gate for the other war systems (src/empires): { awake: true | false (latent: before 50 of your villagers), home }
SERVICES.warGate = () => (R.W ? { awake: R.W.awakeAt != null, home: HS.base ? { x: HS.base.x, z: HS.base.z } : null } : null);
export function realmApi(g) {
  return {
    get W() { return R.W; },
    near: (x, z, r) => (R.W ? R.W.G.near(x, z, r).filter(i => R.W.S.alive[i]) : []),
    at: (x, z, r) => settlementAt(x, z, r),
    nameOf, simOfFolk,
    pledged: () => [...pledgedSet(g)],
    totals: () => (R.W ? realmTotals(R.W, pledgedSet(g)) : null),
    willing: (i, order) => willing(g, 's:' + i, order),
    standing: who => standing(g, who),
    kingdom: () => kingdomOf(g),
    // dev and tests: run the world on by h hours at once (bounded)
    advance: (h = 24) => { if (!R.W) return 0; const ctx = makeCtx(g); const n = Math.min(24 * 30, h | 0); for (let k = 0; k < n; k++) { const ph = hourPhases(R.W); for (let q = 0; q < ph; q++) worldPhase(R.W, ctx, q); onHour(g); } R.base += n; R.phase = 0; return R.W.hour; },
    // your own village and how it fares: { count, gate, awake, path, share, power, fame, perDay, pending, talent }
    home: () => { const H = homeRec(g), a = attraction({ ...HS.power, fame: fameNow(g), share: HS.share, path: HS.path, count: HS.count });
      return { base: HS.base, count: HS.count, gate: 50, awake: R.W?.awakeAt ?? null, path: HS.path, share: +HS.share.toFixed(3), power: HS.power, fame: +fameNow(g).toFixed(3), xp: Math.round(xpEarned(g)), perDay: a.perDay, talent: a.talent, pending: H.pending, arrived: H.arrived, talents: H.talent }; },
    // standing orders (src/realm/orders.js): post one at a block as a sealed order would, list them; id(name) for dev tools
    orders: { post: (o, hit) => postOrder(g, o, hit), list: () => O.list, id: n => BY_NAME[n] },
    lords: () => (R.W ? R.W.lords.filter(lordAlive).map(l => ({ id: l.id, name: l.name, styled: l.styled, temper: l.temper, seat: l.seat, host: Math.round(l.hostSize || 0) })) : []),
  };
}
export { deed, standing, willing };
// the parts (each registers itself with onRealm / the game's hooks)
import './signs.js';
import './talk.js';
import './items.js';
import './endgame.js';
import { postOrder, O } from './orders.js';
import './colonies.js';
import './festivals.js';
import './maps.js';
import './wantwall.js';     // round 4: the want wall (towns' shortages in item frames, paid in emeralds)
import './heirlooms.js';    // round 4: heirlooms living families recognise
