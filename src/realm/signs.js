// Signs, not UI: what a player sees and hears of the world simulation near them (Leif: "omens, refugees, burned
// villages, war drums, banners on the horizon"). Everything here is materialization of the model (src/realm/world.js)
// within a small radius, inside entity caps, and never places or breaks a block:
//   caravans    a caravan on a road within CARAVAN_R of you walks there as pack horses (dunrunner) along its road;
//               while you watch, the model's caravan moves as its lead horse does; strike one and the caravan
//               (and its goods) are lost, and the road remembers who did it (a theft).
//   hosts       a warlord's regiments within HOST_R stand in as real soldiers (materializePlan: a capped number of
//               mobs, each carrying count/n of the regiment); each one you kill costs it that many; a siege you
//               stand in is fought for real (the model pauses it); a warlord leading a siege or at his seat stands
//               there in person, and if he falls, he falls in the model too.
//   refugees    people fleeing a sacked place toward a settlement near you walk in on the road (villagers' survivors).
//   messengers  tribute, a pledge's gifts and pleas for help arrive as a walker who comes to you, gives emeralds and
//               a letter (a written book in the lore voice) and goes home.
//   sounds      a host marching on a place near you: war horns from its direction; a siege: bells over the hills.
//   the burned  a settlement sacked while you were away has lost people when you come (its villagers' records).
//   your own    a regiment of your realm garrisoned within MINE_R stands in as real soldiers of your band (levies,
//               src/army/followers.js spawnLevy: the follower AI, guarding a post by their camp; the war horn blown
//               near them calls them to your side); each one killed costs the regiment its share; out of reach,
//               in another realm, or sent back (sneak-horn), they go back into the model.
//   roads       caravans near you and messengers to you walk the generator's own roads (villagers/routes.js
//               requestRoute: the planned road splines, answered off the frame by a worldgen worker); no road near:
//               straight, as before.
//   marches     a dark host marching near you (not in sight) leaves its mark by the way: a cold campfire and a sable
//               banner on open ground (never on or near anything you built; at most SIGNS.traceDay a day). These are
//               the only blocks this file places.
// Entities made here carry e.realm* fields and are never saved (persist false); the model holds the truth.
import { AI } from '../registry.js';
import { MOBS } from '../entities.js';
import { BY_NAME as B, BLOCKS } from '../blocks.js';
import { R, onRealm, nameOf, pledgedSet } from './state.js';
import { FLAG } from './model.js';
import { ST, KINDS, materializePlan } from './armies.js';
import { fall, REALM } from './war.js';
import { spawnLevy } from '../army/followers.js';
import { requestRoute } from '../villagers/routes.js';
import { deed } from './standing.js';
import { letterFor } from './voice.js';
import { scoutChart } from './endgame.js';

export const SIGNS = { CARAVAN_R: 140, HOST_R: 200, HOST_OUT: 300, cap: 18, caravanCap: 6, every: 20, drumR: 1400, bellR: 900, refugeeR: 700,
  MINE_R: 120, MINE_OUT: 260, mineCap: 8, mineRest: 2400, routeMax: 48, traceR: 520, traceMin: 110, traceDay: 6, traceGapH: 6 };
const L = { caravans: new Map(), regs: new Map(), lords: new Map(), msgs: [], lastDrum: -1e9, lastBell: -1e9, mine: new Map(), mineCd: new Map(), trail: new Map(), traces: { day: -1, n: 0 } };
export const SIGN_STATE = L;
const cl = x => (x < 0 ? 0 : x > 1 ? 1 : x);

// ---------- walking to a goal: pack horses, messengers ----------
function walkTo(e, c, gx, gz, stop = 1.5) {
  const dx = gx - e.pos.x, dz = gz - e.pos.z, d = Math.hypot(dx, dz);
  if (d < stop) return { mx: 0, mz: 0 };
  c?.face?.(dx, dz);
  return { mx: dx / d, mz: dz / d };
}
for (const k of ['grazer', 'folk']) {
  const prev = AI[k];
  if (!prev || prev._realm) continue;
  AI[k] = Object.assign((E, e, c) => (e.realmGoal ? walkTo(e, c, e.realmGoal[0], e.realmGoal[1], e.realmStop || 1.5) : prev(E, e, c)), { _realm: true });
}

// ground at x,z near y0 (loaded columns only)
function ground(w, x, z, y0 = 80) {
  x = Math.floor(x); z = Math.floor(z);
  if (!w?.loadedAt?.(x, z)) return null;
  const y = w.top(x, z, Math.min(255, (y0 | 0) + 40));
  const open = b => b === 0 || (b > 0 && !BLOCKS[b]?.solid && !BLOCKS[b]?.liquid);     // grass, flowers, snow: room to stand
  if (!(y > 0) || !open(w.get(x, y + 1, z)) || !open(w.get(x, y + 2, z))) return null;
  return [x + 0.5, y + 1, z + 0.5];
}
function spotNear(w, x, z, y0, rmin, rmax, rand = Math.random) {
  for (let k = 0; k < 10; k++) { const a = rand() * 6.283, r = rmin + rand() * (rmax - rmin), s = ground(w, x + Math.cos(a) * r, z + Math.sin(a) * r, y0); if (s) return s; }
  return null;
}
const spawnAt = (g, type, at) => { if (!MOBS[type] || !at) return null; const e = g.entities.spawn(type, at[0], at[1], at[2]); if (e) e.persist = false; return e; };
const liveEnt = (g, id) => g.entities.list.find(e => e.id === id && !e.dead);

// ---------- caravans ----------
function caravans(g, W, p) {
  const C = W.C, S = W.S;
  const seen = new Set();
  for (let c = 0; c < C.n; c++) {
    if (!C.alive[c]) continue;
    const at = C.at(c, S); if (Math.abs(at.x - p.x) > SIGNS.CARAVAN_R || Math.abs(at.z - p.z) > SIGNS.CARAVAN_R) continue;
    const id = C.id[c]; seen.add(id);
    let rec = L.caravans.get(id);
    const tx = S.x[C.to[c]], tz = S.z[C.to[c]];
    if (!rec) {
      if (L.caravans.size >= SIGNS.caravanCap) continue;
      const n = Math.min(3, Math.max(1, Math.round(C.horses[c] / 3)));
      const ids = [];
      const dx = tx - at.x, dz = tz - at.z, d = Math.hypot(dx, dz) || 1;
      for (let k = 0; k < n; k++) {
        const s = ground(g.world, at.x - dx / d * k * 3, at.z - dz / d * k * 3, p.y); if (!s) continue;
        const e = spawnAt(g, 'dunrunner', s); if (!e) continue;
        e.realmCaravan = id; e.realmGoal = [tx, tz]; e.realmStop = 4; e.tag = e.tag || null; ids.push(e.id);
      }
      if (!ids.length) continue;
      L.caravans.set(id, rec = { ids, c, route: null, ri: 0 });
      const r0 = rec; requestRoute(g, at.x, at.z, tx, tz, r => { if (r?.pts?.length > 2) { r0.route = r.pts; r0.ri = nearestPt(r.pts, at.x, at.z); if (Math.hypot(r.pts[r0.ri][0] - at.x, r.pts[r0.ri][2] - at.z) > SIGNS.routeMax) r0.route = null; } });
    }
    // while you watch, the caravan is where its lead horse is
    const lead = rec.ids.map(i => liveEnt(g, i)).find(Boolean);
    if (lead && rec.route) { const q = rec.route; while (rec.ri < q.length - 1 && Math.hypot(q[rec.ri][0] + 0.5 - lead.pos.x, q[rec.ri][2] + 0.5 - lead.pos.z) < 4) rec.ri++; const k = Math.min(q.length - 1, rec.ri + 3); lead.realmGoal = [q[k][0] + 0.5, q[k][2] + 0.5]; lead.realmStop = k === q.length - 1 ? 4 : 1; }
    if (lead) {
      const a = C.from[c], ax = S.x[a], az = S.z[a], bx = tx - ax, bz = tz - az, L2 = bx * bx + bz * bz || 1;
      C.t[c] = cl(((lead.pos.x - ax) * bx + (lead.pos.z - az) * bz) / L2);
      rec.ids.forEach((i, k) => { const e = liveEnt(g, i); if (e && k > 0) e.realmGoal = [lead.pos.x - (bx / Math.sqrt(L2)) * 2.5 * k, lead.pos.z - (bz / Math.sqrt(L2)) * 2.5 * k]; });
    }
  }
  for (const [id, rec] of L.caravans) {
    if (seen.has(id) && rec.ids.some(i => liveEnt(g, i))) continue;
    for (const i of rec.ids) { const e = liveEnt(g, i); if (e) g.entities.remove(e); }
    L.caravans.delete(id);
  }
}

function nearestPt(pts, x, z) { let b = 0, bd = Infinity; for (let i = 0; i < pts.length; i++) { const d = (pts[i][0] - x) ** 2 + (pts[i][2] - z) ** 2; if (d < bd) { bd = d; b = i; } } return b; }

// ---------- your own regiments, as levies at your side ----------
function mine(g, W, p) {
  const A = W.A, S = W.S, t = g.ticks | 0, r = SIGNS.MINE_R;
  const near = [];
  for (let a = 0; a < A.n; a++) {
    if (!A.alive[a] || A.owner[a] !== REALM || L.mine.has(a)) continue;
    const st = A.state[a]; if (st !== ST.garrison && st !== ST.idle) continue;      // marching, besieging, fighting: the model has them
    if (Math.abs(A.x[a] - p.x) > r || Math.abs(A.z[a] - p.z) > r || (L.mineCd.get(a) ?? 0) > t) continue;
    near.push({ i: a, count: A.count[a] });
  }
  const used = [...L.mine.values()].reduce((n, rec) => n + rec.ids.length, 0);
  if (near.length && used < SIGNS.mineCap) for (const pl of materializePlan(near, SIGNS.mineCap - used)) {
    const a = pl.i, camp = A.camp[a], ids = [];
    for (let k = 0; k < pl.n; k++) {
      const s = spotNear(g.world, A.x[a], A.z[a], p.y, 2, 10); if (!s) continue;
      const e = spawnLevy(g, s, { reg: a, rep: pl.rep, post: { x: s[0], y: s[1], z: s[2] }, prosper: camp >= 0 && camp < S.n ? S.prosper[camp] : 0.5, wiz: !!KINDS[A.kind[a]]?.wiz, seed: a * 7919 + k * 31 });
      if (e) ids.push(e.id);
    }
    if (!ids.length) continue;
    L.mine.set(a, { ids, prev: A.state[a], dead: 0 });
    A.state[a] = ST.live;
  }
  for (const [a, rec] of L.mine) {
    const alive = rec.ids.map(i => liveEnt(g, i)).filter(Boolean);
    const far = !A.alive[a] || g.world.dim !== 0 || alive.every(e => Math.hypot(e.pos.x - p.x, e.pos.z - p.z) > SIGNS.MINE_OUT);
    if (alive.length && !far) { let x = 0, z = 0; for (const e of alive) { x += e.pos.x; z += e.pos.z; } A.x[a] = x / alive.length; A.z[a] = z / alive.length; continue; }
    for (const e of alive) g.entities.remove(e);
    L.mine.delete(a);
    if (!A.alive[a]) continue;
    A.state[a] = rec.prev === ST.live ? ST.garrison : rec.prev;
    L.mineCd.set(a, t + SIGNS.mineRest);
  }
}

// ---------- marches leave their marks: a cold campfire and a sable banner by the way, out of sight ----------
const OPEN_GROUND = /^(grass|dirt|coarse_dirt|podzol|sand|red_sand|snowy_grass|gravel|trodden_path|ashsoil)$/;
export function placeTrace(g, x, z, y0, rand = Math.random) {
  const w = g.world, claims = g.villagers?.claims;
  if (claims?.claimed?.(w, Math.floor(x), Math.floor(z), 16, g.ticks | 0)) return null;
  if (B.campfire_out === undefined) return null;
  for (let k = 0; k < 6; k++) {
    const s = ground(w, x + (rand() - 0.5) * 16, z + (rand() - 0.5) * 16, y0); if (!s) continue;
    const fx = Math.floor(s[0]), fy = s[1], fz = Math.floor(s[2]);
    if (w.get(fx, fy, fz) !== 0 || !OPEN_GROUND.test(BLOCKS[w.get(fx, fy - 1, fz)]?.name || '')) continue;
    if (claims?.touches?.(w, fx - 2, fy - 1, fz - 2, fx + 2, fy + 2, fz + 2)) continue;
    w.set(fx, fy, fz, B.campfire_out); claims?.mark?.(fx, fy, fz);
    const bn = B.banner_sable_x ?? B.black_banner;
    if (bn !== undefined && w.get(fx + 2, fy, fz) === 0 && w.get(fx + 2, fy + 1, fz) === 0 && OPEN_GROUND.test(BLOCKS[w.get(fx + 2, fy - 1, fz)]?.name || '')) { w.set(fx + 2, fy, fz, bn); claims?.mark?.(fx + 2, fy, fz); }
    return [fx, fy, fz];
  }
  return null;
}
function marches(g, W, p) {
  const A = W.A, day = Math.floor((g.ticks | 0) / 24000);
  if (L.traces.day !== day) { L.traces.day = day; L.traces.n = 0; }
  if (L.traces.n >= SIGNS.traceDay) return;
  const yaw = g.player?.yaw || 0, fx = -Math.sin(yaw), fz = -Math.cos(yaw);
  for (let a = 0; a < A.n && L.traces.n < SIGNS.traceDay; a++) {
    if (!A.alive[a] || A.owner[a] < 0 || A.state[a] !== ST.march) continue;
    const dx = A.x[a] - p.x, dz = A.z[a] - p.z, d = Math.hypot(dx, dz);
    if (d > SIGNS.traceR || d < SIGNS.traceMin) continue;
    if (d < 220 && (dx * fx + dz * fz) / d > 0.2) continue;                // in front of you and near: in sight
    const last = L.trail.get(a); if (last !== undefined && W.hour - last < SIGNS.traceGapH) continue;
    if (!g.world.loadedAt?.(Math.floor(A.x[a]), Math.floor(A.z[a]))) continue;
    if (placeTrace(g, A.x[a], A.z[a], p.y)) { L.trail.set(a, W.hour); L.traces.n++; }
  }
  if (L.trail.size > 400) L.trail.clear();
}

// ---------- hosts ----------
function hosts(g, W, p) {
  const A = W.A, S = W.S;
  const near = [];
  for (let a = 0; a < A.n; a++) if (A.alive[a] && A.owner[a] >= 0 && Math.abs(A.x[a] - p.x) < SIGNS.HOST_R && Math.abs(A.z[a] - p.z) < SIGNS.HOST_R) near.push({ i: a, count: A.count[a] });
  // already live: keep their share; new ones: plan within what is left of the cap
  const used = [...L.regs.values()].reduce((s, r) => s + r.ids.length, 0);
  const fresh = near.filter(r => !L.regs.has(r.i));
  if (fresh.length && used < SIGNS.cap) {
    for (const pl of materializePlan(fresh, SIGNS.cap - used)) {
      const a = pl.i, kind = KINDS[A.kind[a]], prev = A.state[a];
      const goal = prev === ST.siege && A.camp[a] >= 0 ? [S.x[A.camp[a]], S.z[A.camp[a]]] : [A.tx[a], A.tz[a]];
      const ids = [];
      for (let k = 0; k < pl.n; k++) {
        const s = spotNear(g.world, A.x[a], A.z[a], p.y, 4, 18); if (!s) continue;
        if (Math.hypot(s[0] - p.x, s[2] - p.z) < 20) continue;      // never on top of you
        const e = spawnAt(g, kind.mob, s); if (!e) continue;
        e.realmReg = a; e.realmRep = pl.rep; e.ai.goal = goal; e.realmHost = A.owner[a]; ids.push(e.id);
      }
      if (!ids.length) continue;
      L.regs.set(a, { ids, rep: pl.rep, prev, start: A.count[a], dead: 0, at: A.camp[a] });
      A.state[a] = ST.live;
      if (prev === ST.siege && A.camp[a] >= 0) (W.liveSiege ||= new Set()).add(A.camp[a]);
      // the warlord leads his siege (or holds his seat) in person
      const k = A.owner[a], lord = W.lords[k];
      if (lord && !lord.fallen && !L.lords.has(k) && (prev === ST.siege || (prev === ST.garrison && A.camp[a] === lord.sid))) {
        const s = spotNear(g.world, A.x[a], A.z[a], p.y, 8, 20);
        const e = s && spawnAt(g, MOBS.warlord ? 'warlord' : kind.mob, s);
        if (e) { e.realmLord = k; e.health = (e.health || 40) * 2; e.maxHealth = e.health; e.ai.goal = goal; L.lords.set(k, e.id); }
      }
    }
  }
  // gone out of range, or every soldier dead: back into the model
  for (const [a, rec] of L.regs) {
    const alive = rec.ids.map(i => liveEnt(g, i)).filter(Boolean);
    const far = !A.alive[a] || Math.hypot(A.x[a] - p.x, A.z[a] - p.z) > SIGNS.HOST_OUT || g.world.dim !== 0;
    if (alive.length && !far) { // the regiment is where its soldiers are
      let x = 0, z = 0; for (const e of alive) { x += e.pos.x; z += e.pos.z; } A.x[a] = x / alive.length; A.z[a] = z / alive.length;
      continue;
    }
    for (const e of alive) g.entities.remove(e);
    L.regs.delete(a);
    if (W.liveSiege && rec.at >= 0) W.liveSiege.delete(rec.at);
    if (!A.alive[a]) continue;
    const broken = rec.dead >= rec.ids.length * 0.6;
    A.state[a] = broken ? ST.rout : rec.prev;
    if (broken) {
      A.morale[a] = 0;
      const lord = W.lords[A.owner[a]]; if (lord) { A.tx[a] = lord.seat.x; A.tz[a] = lord.seat.z; }
      if (rec.at >= 0 && S.alive[rec.at] && !(S.flags[rec.at] & FLAG.evil)) { deed(g, 'defend', 1, 's:' + rec.at); g.events?.emit?.('realm', 'held', { i: rec.at, by: 'you' }); }
    }
  }
  for (const [k, id] of L.lords) if (!liveEnt(g, id)) L.lords.delete(k);
}

// ---------- the model's hour, as signs ----------
function hour(g, W, ev) {
  const p = g.player?.pos; if (!p || g.world?.dim !== 0) return;
  const S = W.S, t = g.ticks | 0;
  try { marches(g, W, p); } catch (err) { console.error(err); }
  for (const e of ev) {
    const i = e.i, at = i !== undefined && i >= 0 ? { x: S.x[i], z: S.z[i] } : null, d = at ? Math.hypot(at.x - p.x, at.z - p.z) : Infinity;
    if (e.t === 'march' && d < SIGNS.drumR && t - L.lastDrum > 2400) {
      L.lastDrum = t;
      const src = { x: S.x[e.from] ?? at.x, z: S.z[e.from] ?? at.z }, dd = Math.hypot(src.x - p.x, src.z - p.z) || 1;
      g.audio?.sfx?.('raidhorn', { pos: { x: p.x + (src.x - p.x) / dd * 60, y: p.y + 8, z: p.z + (src.z - p.z) / dd * 60 } });
    }
    if (e.t === 'siege' && d < SIGNS.bellR && t - L.lastBell > 1200) { L.lastBell = t; const dd = d || 1; g.audio?.sfx?.('bell', { pos: { x: p.x + (at.x - p.x) / dd * 48, y: p.y + 10, z: p.z + (at.z - p.z) / dd * 48 } }); }
    if (e.t === 'refugees' && d < SIGNS.refugeeR && e.n >= 1) refugeesWalkIn(g, W, e);
    if (e.t === 'sack' && S.link[i]) burned(g, W, i, e);
    if (e.t === 'post' && e.to === 'player') messenger(g, W, e);
    // the work queue near you: hands taking up an order, an order done (a warm glint over the hall, a soft sound)
    if (e.t === 'job' && d < 220 && (e.state === 'taken' || e.state === 'done')) { const y = (S.y[i] || p.y) + 4; g.particles?.glints?.(at.x, y, at.z, e.state === 'done' ? 0xe8c040 : 0xa0f0c0, e.state === 'done' ? 10 : 5); if (d < 96) g.audio?.play?.(e.state === 'done' ? 'level' : 'click'); }
    if (e.t === 'levy' && d < 220) g.particles?.glints?.(at.x, (S.y[i] || p.y) + 3, at.z, e.wizards ? 0x9a70ff : 0xc0c0c0, 12);
    if (e.t === 'fall') { const id = L.lords.get(e.lord); if (id === undefined) g.audio?.play?.('boss_down'); }
  }
}
function refugeesWalkIn(g, W, e) {
  const S = W.S, p = g.player.pos, link = S.link[e.i], fs = link && g.folk?.state?.settlements?.[link];
  if (!fs || !g.villagers?.spawnSurvivor) return;
  const from = { x: S.x[e.from], z: S.z[e.from] }, d = Math.hypot(from.x - p.x, from.z - p.z) || 1;
  const n = Math.min(3, Math.max(1, Math.round(e.n / 20)));
  for (let k = 0; k < n; k++) {
    const s = spotNear(g.world, p.x + (from.x - p.x) / d * 40, p.z + (from.z - p.z) / d * 40, p.y, 0, 10); if (!s) continue;
    try { g.villagers.spawnSurvivor([Math.floor(s[0]), Math.floor(s[1]) - 1, Math.floor(s[2])], { sid: link }); } catch (err) { console.error(err); }
  }
}
function burned(g, W, i, e) {
  const fs = g.folk?.state?.settlements?.[W.S.link[i]]; if (!fs) return;
  const p = g.player?.pos, b = fs.bell;
  if (p && b && Math.hypot(b[0] - p.x, b[2] - p.z) < 200) return;     // fought near you: what you saw is what happened
  const share = e.how === 'burn' ? 0.4 : 0.15;
  const live = (fs.folk || []).filter(v => v.alive && !v.eid);
  for (const v of live.slice(0, Math.floor(live.length * share))) v.alive = false;
  if (fs.vx) fs.vx.prosperity = (fs.vx.prosperity ?? 0.4) * (e.how === 'burn' ? 0.4 : 0.7);
}

// ---------- messengers ----------
function messenger(g, W, e) {
  const p = g.player.pos, S = W.S;
  // along the road from where they come: they appear on it a little way off and walk it to you
  if (e.from >= 0 && !e.noRoad) { let done = false; requestRoute(g, S.x[e.from], S.z[e.from], p.x, p.z, r => { if (done) return; done = true; messengerOn(g, W, e, r?.pts); }); setTimeout?.(() => { if (!done) { done = true; messengerOn(g, W, e, null); } }, 4000); return; }
  messengerOn(g, W, e, null);
}
function messengerOn(g, W, e, pts) {
  const p = g.player?.pos; if (!p || R.W !== W) return;
  let s = null, route = null;
  if (pts?.length > 4) {
    const end = pts[pts.length - 1];
    if (Math.hypot(end[0] - p.x, end[2] - p.z) < SIGNS.routeMax) for (let i = pts.length - 1; i >= 0; i--) { const d = Math.hypot(pts[i][0] - p.x, pts[i][2] - p.z); if (d < 26) continue; if (d > 44) break; const q = ground(g.world, pts[i][0], pts[i][2], p.y); if (q) { s = q; route = pts.slice(i); break; } }
  }
  s ||= spotNear(g.world, p.x, p.z, p.y, 18, 28); if (!s) { giveAtFeet(g, W, e); return; }
  const ent = spawnAt(g, 'hearthfolk', s);
  if (!ent) { giveAtFeet(g, W, e); return; }
  ent.realmMsg = { ...e, at: g.ticks, route, ri: 0 }; ent.realmGoal = [p.x, p.z]; ent.realmStop = 2.2;
  L.msgs.push(ent.id);
}
function giveAtFeet(g, W, e, at = g.player.pos) {
  const x = at.x, y = at.y + 0.5, z = at.z;
  if (e.emerald > 0 && B.lumen_shard !== undefined) { let n = Math.min(e.emerald, 64 * 9); while (n > 0) { const k = Math.min(64, n); g.entities.dropItem(B.lumen_shard, k, x, y, z); n -= k; } }   // (lumen_shard: the Emerald)
  if (e.kind === 'chart' && B.drawn_chart !== undefined) { const sc = (W.scouts || []).find(s => s.id === e.scout); const id = sc && scoutChart(g, W, sc); if (id) g.entities.dropItem(B.drawn_chart, 1, x, y, z, { map: id }); }
  const letter = letterFor(g, W, e);
  if (letter && B.written_book) g.entities.dropItem(B.written_book, 1, x, y, z, { title: letter.title, text: letter.text, pages: letter.pages, realm: { from: e.from, kind: e.kind } });
  g.particles?.glints?.(x, y + 1, z, 0x60e080, 6);
}
function messengers(g, W) {
  const p = g.player.pos;
  L.msgs = L.msgs.filter(id => {
    const e = liveEnt(g, id); if (!e) return false;
    const m = e.realmMsg;
    if (!m.given && Math.hypot(e.pos.x - p.x, e.pos.z - p.z) < 3) { m.given = g.ticks; giveAtFeet(g, W, m, e.pos); g.particles?.hearts?.(e.pos.x, e.pos.y + 1.8, e.pos.z, 2); const S = W.S; e.realmGoal = m.from >= 0 ? [S.x[m.from], S.z[m.from]] : [e.pos.x + 40, e.pos.z]; e.realmStop = 1; }
    else if (!m.given && m.route && m.ri < m.route.length - 1 && Math.hypot(e.pos.x - p.x, e.pos.z - p.z) > 10) { const q = m.route; while (m.ri < q.length - 1 && Math.hypot(q[m.ri][0] + 0.5 - e.pos.x, q[m.ri][2] + 0.5 - e.pos.z) < 3) m.ri++; const k = Math.min(q.length - 1, m.ri + 2); e.realmGoal = [q[k][0] + 0.5, q[k][2] + 0.5]; e.realmStop = 1; }
    else if (!m.given) { e.realmGoal = [p.x, p.z]; e.realmStop = 2.2; }
    if ((m.given && g.ticks - m.given > 400) || g.ticks - m.at > 2400) { if (!m.given) giveAtFeet(g, W, m); g.entities.remove(e); return false; }
    return true;
  });
}

// ---------- kills of what stands in for the model ----------
function killed(g, e, credit) {
  const W = R.W; if (!W) return;
  if (e.realmReg !== undefined) {
    const a = e.realmReg, A = W.A, rec = L.regs.get(a);
    if (A.alive[a]) { A.count[a] -= e.realmRep || 1; if (A.count[a] < 1) A.kill(a); }
    if (rec) rec.dead++;
    const mr = L.mine.get(a); if (mr) mr.dead++;
  }
  if (e.realmLord !== undefined && credit) { fall(W, e.realmLord, 'slain'); L.lords.delete(e.realmLord); deed(g, 'warlord_slain', 1, null); g.events?.emit?.('realm', 'fall', { lord: e.realmLord, how: 'slain', by: 'you' }); }
  if (e.realmCaravan !== undefined && credit) {
    const C = W.C; for (let c = 0; c < C.n; c++) if (C.alive[c] && C.id[c] === e.realmCaravan) { deed(g, 'theft', 2, 's:' + C.from[c]); C.kill(c); }
  }
}

onRealm((kind, a, b) => {
  const W = R.W; if (!W) return;
  if (kind === 'kill') return killed(R.game, a, b);
  if (kind === 'hour') return R.game && hour(R.game, W, a);
  if (kind === 'tick') {
    const g = a; R.game = g;
    if ((g.ticks | 0) % SIGNS.every || !g.player?.pos || g.world?.dim !== 0 || !g.entities) return;
    const p = g.player.pos;
    try { caravans(g, W, p); hosts(g, W, p); mine(g, W, p); messengers(g, W); } catch (err) { console.error(err); }
  }
});
export { pledgedSet, nameOf };
