// Live glue for the empires and the world arc. Two systems:
//   'empires'       global (once per tick for the whole world, also on the MP server): the world arc's milestones,
//                   the strategic hour (src/empires/sim.js), live raids, patrols, garrisons, hearts, omens,
//                   the shadow's creep, dormant villages waking. Everything near players only; abstract elsewhere.
//   cleansing       HOOKS.click: bone meal or an Elixir of Dawn/Life used on corrupted ground turns it back.
// Respects the rules: peaceful or doMobSpawning off -> no raids, patrols or garrisons spawn; mobGriefing off ->
// no corruption and no banners. Saved per world (system save/load). Pure enough to run headless (MP server, tests).
import { BY_NAME as B, BLOCKS, ITEMS } from '../blocks.js';
import { system, HOOKS, SERVICES } from '../registry.js';
import { difficulty, dangerAt } from '../spawns.js';
import { hash3 } from '../noise.js';
import { planFor } from '../structgen/index.js';
import { sites } from '../sitescan.js';
import { EmpireSim, endRaid, campDestroyed, outpostDestroyed, seatBlow, killed, HOUR, threatOf } from './sim.js';
import { Arc, villageNeeds, lacks } from '../world/arc.js';
import { corruptPatch, cleanseAround, isCorrupt, CLEANSERS } from './corrupt.js';
import { FACTIONS, REALM_FACTIONS, SEAT_CELL } from './lore.js';
import { MOBS } from '../entities.js';
import { newSquad, intent, morale as squadMorale } from '../army/squad.js';
import { keyOfPlayer } from '../pets/index.js';
import { makeFolk, spawnFolk } from '../mobs/folk.js';
import { newSettlement } from '../villagers/index.js';
import '../mobs/empire.js';
import { HERO } from '../balance.js';
import { GIFTS } from '../villagers/trade.js';
import { RAID_STATE, villageOk } from '../raids.js';

export const LIVE = { gateR: 2400, hoursPerCall: 1, raidR: 96, raidAway: 1200, raidTimeout: 48000, pause: 300, garrisonR: 64, patrolR: 112, buildR: 128, omenR: 200, heartR: 40, discoverR: 9000, frontPerHour: 12, reviveEvery: 200 };
const S = { slow: new Map(), perf: { ticks: 0, worst: 0, sum: 0, jobsMax: 0 }, sim: new EmpireSim(), arc: new Arc(), sites: {}, live: {}, pending: [], seen: {}, queue: [], hook: null, sky: 0, skyWant: 0, hornT: 0, cache: new Map() };
export const EMPIRES = S;
export function resetEmpires() { S.sim = new EmpireSim(); S.arc = new Arc(); S.sites = {}; S.live = {}; S.pending = []; S.seen = {}; S.queue = []; S.cache = new Map(); S.slow = new Map(); S.perf = { ticks: 0, worst: 0, sum: 0, jobsMax: 0 }; }

// ---------- world access (single player or the MP server) ----------
const worldOf = (g, dim = 0) => g.worlds?.[dim] || ((g.world?.dim | 0) === dim ? g.world : null);
const entsOf = (g, dim = 0) => g.ents?.[dim] || ((g.world?.dim | 0) === dim ? g.entities : null);
const overworld = g => worldOf(g, 0);
const ents0 = g => entsOf(g, 0);
const nearDim = (g, dim, x, z, r) => playersOf(g).filter(q => q.dim === dim && Math.hypot(q.p.pos.x - x, q.p.pos.z - z) < r);
// the realms' troops (lore & realms builder's mobs, src/mobs/realm_folk.js; a missing one falls back to one that exists)
const has = t => !!MOBS[t];
export const REALM_TROOPS = {
  gilded_hoard: { ruler: ['cinder_thane', 'ember_haggler'], mage: ['lampwraith', 'ember_haggler'], captain: ['cinder_thane', 'ember_haggler'], reaver: ['ember_haggler'], cleaver: ['cinder_thane', 'ember_haggler'], ironhorn: ['cinder_boar'], hexwright: ['lampwraith', 'ember_haggler'], gloom_magus: ['lampwraith', 'ember_haggler'], bog_crone: ['ember_haggler'], reaver_captain: ['cinder_thane', 'ember_haggler'], warlord: ['cinder_thane', 'ember_haggler'] },
  silt_throne_vale: { ruler: ['cinder_skeleton'], mage: ['bog_crone', 'cinder_skeleton'], captain: ['greyed_haggler', 'cinder_skeleton'] },
  shuttered_court_isles: { ruler: ['pale_shell'], mage: ['mirror_magus', 'gloom_magus', 'voidling'], captain: ['pale_shell'] },
};
export function troopIn(faction, role, fallback) { const L = REALM_TROOPS[faction]?.[role]; if (L) for (const t of L) if (has(t)) return t; return fallback; }
export function playersOf(g) {
  if (g.sessions) return [...g.sessions].filter(s => s.player).map(s => ({ p: s.player, dim: s.dim ?? 0, id: String(s.id ?? s.name ?? 'p') }));
  return g.player ? [{ p: g.player, dim: g.world?.dim | 0, id: 'p' }] : [];
}
const near0 = (g, x, z, r) => playersOf(g).filter(q => q.dim === 0 && Math.hypot(q.p.pos.x - x, q.p.pos.z - z) < r);
const spawningOn = g => difficulty(g) !== 'peaceful' && g.rules?.doMobSpawning !== false;
const griefOn = g => g.rules?.mobGriefing !== false;
const editedBy = (w, x, y, z) => { const m = w.modified?.get?.((w.dim | 0) + '|' + (x >> 4) + ',' + (y >> 4) + ',' + (z >> 4)); return !!(m && m.has && m.has((x & 15) + ((z & 15) << 4) + ((y & 15) << 8))); };
const hourOf = g => Math.floor((g.ticks || 0) / HOUR);
function surfaceNear(w, x0, y0, z0, rmin, rmax, rand = Math.random) {
  for (let k = 0; k < 8; k++) {
    const a = rand() * 6.283, r = rmin + rand() * (rmax - rmin), x = Math.floor(x0 + Math.cos(a) * r), z = Math.floor(z0 + Math.sin(a) * r);
    if (!w.loadedAt(x, z)) continue;
    const y = w.top(x, z, y0 + 32);
    if (!(y > 0) || Math.abs(y - y0) > 24 || w.get(x, y + 1, z) !== 0 || w.get(x, y + 2, z) !== 0 || w.get(x, y, z) <= 0) continue;
    return [x + 0.5, y + 1, z + 0.5];
  }
  return null;
}

// ---------- the tick budget: every periodic job on its own tick offset (they never coincide), heavy work in idle
// time (game.idle, main.js) or, where there is none (the MP server, tests), one slow job every 20 ticks ----------
export const SCHEDULE = [['observe', 200, 3], ['strategic', 20, 7], ['omens', 20, 11], ['garrisons', 20, 15], ['patrols', 20, 17], ['heroGifts', 40, 23], ['applyPending', 100, 50], ['revive', 200, 130], ['raidBar', 10, 9], ['slow', 20, 1]];
export function jobsAt(t) { return SCHEDULE.filter(([, every, off]) => ((t % every) + every) % every === off).map(([n]) => n); }
function later(g, key, fn) {
  if (typeof g.idle === 'function' && !g.headless && typeof requestIdleCallback === 'function') { g.idle(fn, key); return; }
  S.slow.set(key, fn);
}
function runSlow(g) { const it = S.slow.entries().next(); if (it.done) return; const [k, fn] = it.value; S.slow.delete(k); try { fn(g); } catch (e) { console.error(e); } }

// ---------- discovery: the seats and outposts near players (deterministic sites of the world plan) ----------
function seatInfo(g, s, kind, pre = null) {
  const E = pre?.empire || g.gen.st.planOf(s).empire;   // pre: the facts from the sites worker (planQueued)
  return { id: s.id, kind, x: s.x, z: s.z, y: E.y ?? s.y, faction: E.faction, name: E.name, heart: E.heart, throne: E.throne, gate: E.gate, posts: E.posts.slice(0, 24), caged: E.caged || [], r: s.r || 60, alive: [], next: 0, rulerSpawned: false, destroyed: false, built: true };
}
function discover(g, px, pz, warmed = false) {
  const st = g.gen?.st; if (!st?._cell) return;
  const key = Math.floor(px / 3000) + ',' + Math.floor(pz / 3000);
  if (S.seen[key]) return;
  const R = LIVE.discoverR, OC = 3600, R2 = 6000;
  // round 4: the seat and outpost cells (cold, a 141 ms idle task on debian) are planned in the sites worker first, then
  // this runs again on the warm cache; without a worker, here as before
  if (!warmed) {
    const cells = [];
    for (let gx = Math.floor((px - R) / SEAT_CELL); gx <= Math.floor((px + R) / SEAT_CELL); gx++) for (let gz = Math.floor((pz - R) / SEAT_CELL); gz <= Math.floor((pz + R) / SEAT_CELL); gz++) cells.push(['empire_seat', gx, gz]);
    for (let gx = Math.floor((px - R2) / OC); gx <= Math.floor((px + R2) / OC); gx++) for (let gz = Math.floor((pz - R2) / OC); gz <= Math.floor((pz + R2) / OC); gz++) cells.push(['empire_outpost', gx, gz]);
    if (S.warming?.[key]) return;
    if (sites.cells(g, cells, () => { if (S.warming) delete S.warming[key]; later(g, 'empires.discover.w' + key, () => discover(g, px, pz, true)); })) { (S.warming ||= {})[key] = 1; return; }
  }
  S.seen[key] = 1;
  for (let gx = Math.floor((px - R) / SEAT_CELL); gx <= Math.floor((px + R) / SEAT_CELL); gx++) for (let gz = Math.floor((pz - R) / SEAT_CELL); gz <= Math.floor((pz + R) / SEAT_CELL); gz++) {
    let s = null; try { s = st._cell('empire_seat', gx, gz); } catch (e) { s = null; }
    if (s && !S.sites[s.id] && !S.queue.some(q => q.s.id === s.id)) S.queue.unshift({ s, kind: 'seat' });
  }
  // castles the host holds (structures builder: land.js state 'occupied', evil.js plan.occupied): holdings
  // (read off the main thread: src/sitescan.js; performance owner 2026-11-29: near() over this 5 km box planned every
  // structure cell in it, seconds of one frame when you entered a new 3 km cell). The site itself is then taken from
  // this thread's generator (a tiny box round it) so the holding plans from the very same site object as before.
  sites.scan(g, 'empires:holdings:' + key, 0, px - 2500, pz - 2500, px + 2500, pz + 2500, { kinds: ['castle'] }, (cs) => {
    for (const c of cs || []) {
      if (c.state !== 'occupied' || S.sites[c.id] || S.queue.some(q => q.s.id === c.id)) continue;
      let s = null; try { s = (st.near?.(0, c.x - 1, c.z - 1, c.x + 1, c.z + 1) || []).find(o => o.id === c.id && (o.kind || o.type) === 'castle') || null; } catch { s = null; }
      if (s && s.state === 'occupied') S.queue.push({ s, kind: 'holding' });
    }
  });
  for (let gx = Math.floor((px - R2) / OC); gx <= Math.floor((px + R2) / OC); gx++) for (let gz = Math.floor((pz - R2) / OC); gz <= Math.floor((pz + R2) / OC); gz++) {
    let s = null; try { s = st._cell('empire_outpost', gx, gz); } catch (e) { s = null; }
    if (s && !S.sites[s.id] && !S.queue.some(q => q.s.id === s.id)) S.queue.push({ s, kind: 'outpost' });
  }
}
// an occupied castle: an outpost-like holding of the nearest power (its garrison from the plan's post markers,
// its lieutenant on the keep's throne post); killing the lieutenant frees it (holdingFreed)
export const HOLD = { cap: 8, capFar: 12, near: 9000 };
function holding(g, s, pre = null) {
  let p = null; if (!pre) try { p = g.gen.st.planOf(s); } catch (e) { p = null; }
  const O = pre ? pre.occupied : p?.occupied; if (!O) return null;
  let emp = null, bd = HOLD.near;
  for (const e of S.sim.E.values()) { if (e.realm || e.fallen) continue; const d = Math.hypot(e.x - s.x, e.z - s.z); if (d < bd) { bd = d; emp = e; } }
  const info = { id: s.id, kind: 'holding', x: s.x, z: s.z, y: O.throne?.[1] ?? s.y, faction: emp?.faction || O.faction || 'unbelled_host', emp: emp?.id ?? null, name: O.name,
    posts: (O.posts || []).slice(0, 24).map(q => Object.assign({ room: q.tag }, q)), heart: null, throne: O.throne, danger: O.danger ?? 0.5, alive: [], next: 0, built: true, destroyed: false, composed: !emp, site: s };
  S.sites[s.id] = info;
  if (emp && !emp.outposts.some(o => o.id === s.id)) emp.outposts.push({ id: s.id, x: s.x, z: s.z, built: true, holding: true });
  return info;
}
export function holdingFreed(g, info, by = null) {
  if (!info || info.freed) return false;
  info.freed = true; info.destroyed = true; info.alive = [];
  const e = info.emp != null ? S.sim.E.get(info.emp) : null;
  if (e) { outpostDestroyed(e, info.id); S.arc.beatBack(e.id); }
  S.arc.event('outpost');
  const rec = { id: info.id, x: info.x, z: info.z, kind: 'castle', by: by ?? 'p', hour: S.arc.hours, from: info.faction };
  (S.arc.freed ||= {})[info.id] = rec;
  // the villagers' realm may take it as held (their builder listens: 'empire', 'freed', rec)
  g.events?.emit?.('empire', 'freed', rec);
  return true;
}

// in the Ember realm and the Void: the realm seats round the player (structures.js near, dims 1 and 2)
function discoverRealm(g, dim, px, pz) {
  const st = g.gen?.st; if (!st?.near) return;
  const key = 'd' + dim + ':' + Math.floor(px / 1000) + ',' + Math.floor(pz / 1000);
  if (S.seen[key]) return; S.seen[key] = 1;
  let list = []; try { list = st.near(dim, px - 1500, pz - 1500, px + 1500, pz + 1500).filter(s => (s.kind || s.type) === 'realm_seat'); } catch (e) { list = []; }
  for (const s of list) if (!S.sites[s.id] && !S.queue.some(q => q.s.id === s.id)) S.queue.push({ s, kind: 'realm' });
}
// planning a seat costs a few ms: one queued site is planned per strategic step (every 20 ticks), never a burst
// round 5: an overworld seat's, outpost's or holding's plan (a castle: up to ~1 s, the 'empires.plan' idle task) is made in
// the sites worker first; the queue's head waits for its facts (q.pre), then is placed here as before. A worker that
// cannot answer (null) or none at all: planned here.
export function planQueued(g, n = 1) {
  for (let k = 0; k < n && S.queue.length; k++) {
    const q0 = S.queue[0];
    if (q0.wait) return;
    if (q0.pre === undefined && q0.kind !== 'realm' && !S.sites[q0.s.id] && !g.headless && sites.seat(g, q0.s, (rec) => { q0.wait = false; q0.pre = rec && (rec.empire || rec.occupied || q0.kind === 'holding') ? rec : null; })) { q0.wait = true; return; }
    const { s, kind, composed, near, pre } = S.queue.shift();
    if (S.sites[s.id]) continue;
    if (kind === 'holding') { holding(g, s, pre); continue; }
    const info = seatInfo(g, s, kind === 'realm' ? 'seat' : kind, pre); if (composed) { info.composed = true; info.near = !!near; info.site = s; }
    if (kind === 'realm') {
      info.dim = s.dim; info.site = s;
      const R = REALM_FACTIONS[s.faction];
      // the Ash Vale ossuary is an outpost of the overworld Silt Throne when one is known
      const of = R?.of && [...S.sim.E.values()].filter(e => e.faction === R.of && !e.realm).sort((a, b) => Math.hypot(a.x, a.z) - Math.hypot(b.x, b.z))[0];
      if (of) { info.kind = 'outpost'; info.emp = of.id; S.sites[s.id] = info; of.outposts.push({ id: s.id, x: s.x * 8, z: s.z * 8, built: true }); continue; }
      S.sites[s.id] = info;
      const scale = s.dim === 1 ? 8 : 1;   // the Hoard's reach in overworld blocks (the Ember realm is the classic 1:8)
      S.sim.ensure({ id: s.id, x: s.x * scale, z: s.z * scale, y: info.y, faction: s.faction, name: info.name, realm: s.dim, noRaids: s.dim === 2 || s.faction === 'silt_throne_vale' });
      continue;
    }
    if (kind === 'seat') { S.sites[s.id] = info; S.sim.ensure({ id: s.id, x: s.x, z: s.z, y: info.y, faction: info.faction, name: info.name }); continue; }
    // the outpost serves the seat of its seat cell, or the nearest seat of its faction
    let emp = null, bd = 1e18;
    for (const e of S.sim.E.values()) { const d = Math.hypot(e.x - s.x, e.z - s.z); const same = Math.floor(e.x / SEAT_CELL) === Math.floor(s.x / SEAT_CELL) && Math.floor(e.z / SEAT_CELL) === Math.floor(s.z / SEAT_CELL); if ((same || e.faction === info.faction) && d < bd) { bd = d; emp = e; } }
    info.emp = emp?.id ?? null; S.sites[s.id] = info;
    if (emp && !emp.outposts.some(o => o.id === s.id)) emp.outposts.push({ id: s.id, x: s.x, z: s.z, built: true });
  }
}

// a site placed by a composition slot (the worldgen builder's scenes): { kind: 'empire_outpost' | 'war_camp', x, z, id,
// allowNearSpawn }. Its garrison is kept small near spawn (at most 2, no captain) and it is never a raid base there.
export function adoptSite(g, slot) {
  if (!slot || S.sites[slot.id] || S.queue.some(q => q.s.id === slot.id)) return false;
  const kind = slot.kind === 'war_camp' ? 'war_camp' : 'empire_outpost';
  const s = Object.assign({ type: kind, kind, r: 30 }, slot, { kind, type: kind });
  if (kind === 'war_camp') { S.sites[s.id] = { id: s.id, kind: 'camp', emp: null, x: s.x, z: s.z, y: null, faction: s.faction, alive: [], next: 0, built: true, destroyed: false, posts: [], composed: true, near: !!slot.allowNearSpawn, site: s };
    try { const p = planFor(s, g.gen.st.T, g.gen.st.seed); Object.assign(S.sites[s.id], { y: p.empire.y, heart: p.empire.heart, posts: p.empire.posts }); } catch (e) { /* planned on first visit */ } return true; }
  S.queue.push({ s, kind: 'outpost', composed: true, near: !!slot.allowNearSpawn });
  return true;
}

// ---------- targets: the players' homes and the hamlets, with their worth ----------
function fieldAt(g, x, y, z) { try { return g.aura?.at?.(x, y, z) || null; } catch (e) { return null; } }
function targetsOf(g) {
  const out = [], seen = new Set();
  for (const q of playersOf(g)) {
    const bed = q.p.spawn?.bed; if (!Array.isArray(bed) || seen.has(bed.join())) continue; seen.add(bed.join());
    const f = fieldAt(g, bed[0] + 0.5, bed[1] + 1, bed[2] + 0.5), worth = 0.6 + 1.2 * (f?.good || 0) + 1.5 * (f?.power || 0) + 0.2 * (f?.mag || 0);
    out.push({ id: 'home:' + bed.join(), kind: 'home', x: bed[0], y: bed[1], z: bed[2], worth, danger: safeDanger(g, bed[0], bed[1], bed[2]) });
  }
  const st = g.folk?.state?.settlements || {};
  for (const s of Object.values(st)) {
    const n = (s.folk || []).filter(v => v.alive).length; if (!n || !s.bell || !villageOk(s)) continue;
    out.push({ id: 'ham:' + s.id, kind: 'hamlet', sid: s.id, x: s.bell[0], y: s.bell[1], z: s.bell[2], worth: 0.4 + 0.15 * Math.min(10, n), danger: safeDanger(g, s.bell[0], s.bell[1], s.bell[2]) });
  }
  return out;
}
function safeDanger(g, x, y, z) { try { return dangerAt(g, x, y, z); } catch (e) { return 0; } }
// the players' power: armour, level, and the band at their side (sworn followers and tamed pets near them)
export function powerOf(p, g = null) {
  let armor = 0; for (const a of p.armor || []) if (a) armor += ITEMS[a.id]?.armor?.points ?? ITEMS[a.id]?.defense ?? 2;
  let band = 0;
  if (g) {
    const key = keyOfPlayer(p), E = ents0(g);
    for (const o of E?.list || []) if (!o.dead && (o.sworn === key || (o.tamed && (o.owner === key || o.owner === 'player' || o.owner === p))) && Math.hypot(o.pos.x - p.pos.x, o.pos.z - p.pos.z) < 48) band += o.sworn ? 0.12 : 0.06;
  }
  return Math.min(1, armor / 20) + Math.min(1, (p.level || 0) / 30) + Math.min(1, band);
}

// ---------- the world arc: milestones observed from the players ----------
function observe(g) {
  for (const q of playersOf(g)) {
    const p = q.p;
    if (Array.isArray(p.spawn?.bed)) S.arc.note('home', q.id);
    if ((p.inv || []).some(s => s && /^iron_|^raw_iron$/.test(ITEMS[s.id]?.name || ''))) S.arc.note('iron', q.id);
    if (q.dim === 1) S.arc.note('ember', q.id);
    if (q.dim === 2) S.arc.note('void', q.id);
  }
  if (g.flags?.bossDead) S.arc.note('boss');
}

// ---------- the strategic hour ----------
function strategic(g) {
  const hour = hourOf(g);
  if (hour <= S.sim.hour) return;
  // discovery reads the world plan (site selection, castles round the player): off the tick, in idle time
  for (const q of playersOf(g)) { const x = q.p.pos.x, z = q.p.pos.z, d = q.dim; later(g, 'empires.discover.' + q.id, () => { if (d === 0) discover(g, x, z); else discoverRealm(g, d, x, z); }); }
  const sp = g.worldSpawn || [0, 64, 0];
  // classic: raids fall on real villages only; a player's lone home is never a raid target (homes stay for safe-spacing)
  const all = targetsOf(g), targets = gateTargets(g, all.filter(t => t.kind !== 'home')), power = Math.max(0, ...playersOf(g).map(q => powerOf(q.p, g)));
  const homes = all.filter(t => t.kind === 'home');
  const diff = difficulty(g), rules = { spawning: g.rules?.doMobSpawning !== false, griefing: griefOn(g) };
  // a long absence: at most 72 hours are simulated (the rest skipped, like a long sleep), two hours per call, so a
  // catch-up is spread over a few seconds instead of one long tick
  if (hour - S.sim.hour > 72) { if (S.sim.hour === 0 && S.arc.hours === 0) S.arc.hours = hour - 72; S.sim.hour = hour - 72; }
  const steps = Math.min(LIVE.hoursPerCall, hour - S.sim.hour);
  for (let k = 0; k < steps; k++) {
    const h = S.sim.hour + 1;
    S.arc.hour([...S.sim.E.values()].map(e => ({ id: e.id, x: e.x, z: e.z, awake: e.woke >= 0, fallen: e.fallen })));
    const gates = S.arc.gates();
    const evs = S.sim.advance(h, () => ({ diff, gates, targets, power, shadow: S.arc.shadow, spawn: { x: sp[0], z: sp[2] }, homes, rules }), 1);
    for (const ev of evs) onEvent(g, ev);
    S.sim.hour = h;
  }
  if (S.sim.hour === hour) creep(g);
}
// the warlord gate (Leif 2026-11-29: "The warlords should start once I have my first 50 villagers in my own village I
// control / 50 workers. Not before"): while the world simulation says the dark is latent (SERVICES.warGate, set by
// src/realm/index.js), no empire marks a target in the players' area (within LIVE.gateR of a player or the home base),
// and a raid already set on one (not yet fought) is called off. Without the realm (a bare server) nothing changes.
export function gateTargets(g, list) {
  const gate = SERVICES.warGate?.(); if (!gate || gate.awake !== false) return list;
  const areas = playersOf(g).map(q => ({ x: q.p.pos.x, z: q.p.pos.z })); if (gate.home) areas.push(gate.home);
  const inArea = t => areas.some(a => Math.hypot(t.x - a.x, t.z - a.z) < LIVE.gateR);
  for (const e of S.sim.E.values()) if (e.raid && e.raid.state !== 'live' && e.raid.target && inArea(e.raid.target)) { e.raid = null; e.target = null; }
  return list.filter(t => !inArea(t));
}
function onEvent(g, ev) {
  const e = S.sim.E.get(ev.id);
  if (ev.t === 'camp') S.sites[ev.camp.id] = { id: ev.camp.id, kind: 'camp', emp: ev.id, x: ev.camp.x, z: ev.camp.z, y: null, faction: e?.faction, alive: [], next: 0, built: false, destroyed: false, posts: [] };
  else if (ev.t === 'omen' || ev.t === 'arrive') { const R = ev.raid; R.banners ||= []; }
  else if (ev.t === 'spoil') spoil(g, ev.raid.target, 24);
}
// the shadow creeps: players inside an awake seat's front see the land around them wither a little each hour
function creep(g) {
  if (!griefOn(g)) return;
  const w = overworld(g); if (!w) return;
  for (const q of playersOf(g)) {
    if (q.dim !== 0) continue;
    const v = S.arc.shadowAt(q.p.pos.x, q.p.pos.z); if (v < 0.15) continue;
    const n = Math.ceil(LIVE.frontPerHour * v), r = rnd(hourOf(g) * 7 + (q.p.pos.x | 0));
    const list = corruptPatch((x, y, z) => w.get(x, y, z), (x, z) => w.top(x, z, Math.floor(q.p.pos.y) + 24), q.p.pos.x, q.p.pos.z, 48, n, r, (x, y, z) => !editedBy(w, x, y, z), 0.04)
      .filter(([x, , z]) => Math.hypot(x - q.p.pos.x, z - q.p.pos.z) > 12 && w.loadedAt(x, z));
    if (list.length) { w.setMany(list); S.arc.event('corrupted', list.length); }
  }
}
function rnd(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
// a spoiled place: the raiders' marks on the ground (applied now if loaded, else when it loads)
function spoil(g, t, n) {
  S.arc.event('spoiled');
  if (!griefOn(g)) return;
  S.pending.push({ x: t.x, z: t.z, y: t.y ?? 64, n, k: 'spoil' });
}
function applyPending(g) {
  const w = overworld(g); if (!w || !S.pending.length) return;
  S.pending = S.pending.filter(pd => {
    if (!w.loadedAt(pd.x, pd.z) || !w.loadedAt(pd.x + 20, pd.z + 20) || !w.loadedAt(pd.x - 20, pd.z - 20)) return true;
    const list = corruptPatch((x, y, z) => w.get(x, y, z), (x, z) => w.top(x, z, pd.y + 24), pd.x, pd.z, 20, pd.n, rnd(pd.x * 31 + pd.z), (x, y, z) => !editedBy(w, x, y, z), 0.15)
      .filter(([x, , z]) => Math.hypot(x - pd.x, z - pd.z) > 5);
    if (list.length) { w.setMany(list); S.arc.event('corrupted', list.length); }
    return false;
  });
}

// ---------- omens, live raids and their rewards ----------
function omens(g) {
  const w = overworld(g); if (!w) return;
  let want = 0;
  const local = !g.sessions && g.player && g.world?.dim === 0 ? g.player : null;
  for (const e of S.sim.E.values()) {
    const R = e.raid; if (!R) continue;
    const t = R.target;
    if (local && (R.state === 'omen' || R.state === 'waiting' || R.state === 'live')) { const d = Math.hypot(local.pos.x - t.x, local.pos.z - t.z); if (d < LIVE.omenR) want = Math.max(want, R.state === 'omen' ? 0.45 : 0.7) * Math.min(1, 1.4 - d / LIVE.omenR); }
    if (R.state === 'omen' || R.state === 'waiting') {
      const here = near0(g, t.x, t.z, LIVE.omenR);
      if (here.length) {
        // distant horns from the seat's side, now and then
        if (g.ticks % 600 === (e.id & 511) && local) { const d = Math.hypot(e.x - t.x, e.z - t.z) || 1; g.audio?.sfx?.('raidhorn', { pos: { x: t.x + (e.x - t.x) / d * 60, y: (t.y ?? 64) + 10, z: t.z + (e.z - t.z) / d * 60 } }); }
        // black banners on posts round the target, once (they come down when the raid is beaten)
        if (!R.bannered && griefOn(g) && w.loadedAt(t.x, t.z)) { R.bannered = true; R.banners = placeBanners(g, w, t, e); }
      }
      if (R.state === 'waiting' && near0(g, t.x, t.z, 64).length && spawningOn(g) && w.loadedAt(t.x, t.z)) startLive(g, e);
    }
  }
  S.skyWant = want;
}
function placeBanners(g, w, t, e) {
  const out = [], r = rnd(e.id ^ (t.x * 7 + t.z));
  for (let k = 0; k < 5; k++) {
    const a = k / 5 * 6.283 + r(), d = 18 + r() * 8, x = Math.floor(t.x + Math.cos(a) * d), z = Math.floor(t.z + Math.sin(a) * d);
    if (!w.loadedAt(x, z)) continue;
    const y = w.top(x, z, (t.y ?? 64) + 24); if (!(y > 0) || w.get(x, y + 1, z) !== 0 || w.get(x, y + 2, z) !== 0 || w.get(x, y + 3, z) !== 0 || editedBy(w, x, y + 1, z)) continue;
    const pole = B.gloomrock_brick_wall ?? B.oak_fence, ban = B.banner_sable_x ?? B.black_wool;
    w.setMany([[x, y + 1, z, pole], [x, y + 2, z, pole], [x, y + 3, z, ban]]);
    out.push([x, y + 1, z]);
  }
  return out;
}
function startLive(g, e) {
  const R = e.raid; R.state = 'live';
  const t = R.target;
  S.live[R.id] = { emp: e.id, wave: 0, state: 'pause', timer: LIVE.pause, ids: [], pending: [], away: 0, age: 0, total: 0 };
  g.events?.emit?.('raid', 'start', { sid: t.id, empire: e.id, omen: R.omen });
}
function tickLive(g) {
  const E = ents0(g), w = overworld(g); if (!E || !w) return;
  for (const [rid, L] of Object.entries(S.live)) {
    const e = S.sim.E.get(L.emp), R = e?.raid;
    if (!R || String(R.id) !== rid) { delete S.live[rid]; continue; }
    const t = R.target;
    if (t.kind === 'home') { delete S.live[rid]; e.raid = null; e.target = null; continue; }   // old saves: homes are no longer raided
    L.age++;
    const here = near0(g, t.x, t.z, LIVE.raidR);
    L.away = here.length ? 0 : L.away + 1;
    // classic: a raider further than 112 blocks from the centre leaves the raid (no wave waits on a lost raider)
    const alive = () => (L.ids = L.ids.filter(id => { const o = E.list.find(q => q.id === id && !q.dead); if (!o) return false; if (Math.hypot(o.pos.x - t.x, o.pos.z - t.z) > 112) { o.raid = null; return false; } return true; })).length;
    if (L.age > LIVE.raidTimeout || L.away > LIVE.raidAway) { finish(g, e, rid, 'spoiled', alive()); continue; }
    if (t.kind === 'hamlet' && (g.folk?.count?.(t.sid) ?? 1) <= 0) { finish(g, e, rid, 'lost', alive()); continue; }
    if (!spawningOn(g)) continue;
    if (L.state === 'pause') {
      if (--L.timer <= 0) { L.pending = (R.waves[L.wave] || []).slice(); L.wave++; L.total = L.pending.length; L.state = 'wave'; }
      continue;
    }
    // the Hoard comes up through a ruined gate near the target when there is one (classic: piglins out of portals)
    if (e.realm === 1 && L.gate === undefined) { L.gate = null; try { const gs = g.gen?.st?.near?.(0, t.x - 300, t.z - 300, t.x + 300, t.z + 300).filter(q => (q.kind || q.type) === 'ruined_gate'); if (gs?.length) { const q = gs.reduce((a, b) => (Math.hypot(a.x - t.x, a.z - t.z) < Math.hypot(b.x - t.x, b.z - t.z) ? a : b)); L.gate = [q.x, q.y ?? t.y ?? 64, q.z]; } } catch (err) { L.gate = null; } }
    for (let k = 0; k < 3 && L.pending.length; k++) {
      const close = (L.fails || 0) > 200;
      const at = L.gate ? surfaceNear(w, L.gate[0], L.gate[1], L.gate[2], 3, 10) : surfaceNear(w, t.x, t.y ?? 64, t.z, close ? 6 : 28, close ? 20 : 44);
      if (!at) { if ((L.fails = (L.fails || 0) + 1) > 600) { L.pending = []; L.fails = 0; } break; }
      L.fails = 0;
      const kind = REALM_TROOPS[e.faction] ? troopIn(e.faction, L.pending[0], L.pending[0]) : L.pending[0];
      const m = E.spawn(kind, ...at); if (!m) break;
      L.pending.shift(); L.ids.push(m.id);
      m.raid = 'emp:' + rid; m.emp = e.id; m.faction = e.faction; m.ai.goal = [t.x, t.z];
      if (m.type === 'warlord') { m.health = m.def.health * 1.5; }
    }
    if ((g.ticks | 0) % 10 === 0) bandStep(g, E, L, t);
    if (!L.pending.length && !alive()) {
      if (L.wave >= R.waves.length) finish(g, e, rid, 'won', 0);
      else { L.state = 'pause'; L.timer = LIVE.pause; }
    }
  }
}
// the raid band moves as one squad (src/army/squad.js, the same rules followers use from the other side):
// order 'attack' anchored on the target, the captain or warlord leads, morale breaks under losses
function bandStep(g, E, L, t) {
  const sq = L.squad ||= newSquad({ id: 'raid', side: 'foe', order: 'attack', anchor: { x: t.x, y: t.y ?? 64, z: t.z } });
  const members = L.ids.map(id => E.list.find(o => o.id === id && !o.dead)).filter(Boolean);
  if (!members.length) return;
  const lead = members.find(m => m.def.captain || m.type === 'warlord') || members[0];
  const foes = [];
  for (const q of near0(g, t.x, t.z, LIVE.raidR)) foes.push({ id: 'p:' + q.id, x: q.p.pos.x, z: q.p.pos.z, hp: q.p.health ?? 20, maxHp: 20 });
  for (const o of E.list) if (!o.dead && (o.def?.folk || o.def?.golem || o.sworn || o.tamed) && Math.hypot(o.pos.x - t.x, o.pos.z - t.z) < LIVE.raidR) foes.push({ id: o.id, x: o.pos.x, z: o.pos.z, hp: o.health, maxHp: o.def?.health });
  L.lost = (L.lostBase ?? 0) + Math.max(0, (L.total || 0) - members.length - L.pending.length);
  const leader = { id: lead.id, x: lead.pos.x, z: lead.pos.z, yaw: lead.yaw };
  members.forEach((m, i) => {
    const mo = squadMorale({ leaderNear: Math.hypot(lead.pos.x - m.pos.x, lead.pos.z - m.pos.z) < 12, allies: members.length, foes: foes.length, lost: L.lost, health: m.health / (m.def.health || 20), bold: m.bold ? 0.1 : 0 });
    m.sqIntent = m === lead ? null : intent(sq, { id: m.id, x: m.pos.x, z: m.pos.z }, i, { leader, foes, morale: mo });
  });
}
function finish(g, e, rid, result, survivors) {
  const R = e.raid, t = R.target, w = overworld(g);
  delete S.live[rid];
  endRaid(e, hourOf(g), result, survivors);
  if (result === 'won') {
    S.arc.event('raidWon');
    for (const q of near0(g, t.x, t.z, LIVE.raidR)) q.p.fx?.add?.('hero', R.omen, 48000);
    // the dark lifts: its banners come down; the folk remember; flasks of the light it was fought with
    if (w) { const list = []; for (const [x, y, z] of R.banners || []) for (let k = 0; k < 3; k++) list.push([x, y + k, z, 0]); if (list.length) w.setMany(list); }
    if (t.sid) g.folk?.gossip?.(t.sid, 'major_positive', 10);
    const E = ents0(g); for (const n of ['elixir_dawn', 'elixir_life']) if (B[n] !== undefined) E?.dropItem?.(B[n], 1, t.x + 0.5, (t.y ?? 64) + 1.5, t.z + 0.5);
    g.events?.emit?.('raid', 'won', { sid: t.id, empire: e.id, omen: R.omen }); g.events?.emit?.('flag', 'raidWon');
  } else {
    S.arc.event(result === 'lost' ? 'raidLost' : 'spoiled');
    if (griefOn(g)) S.pending.push({ x: t.x, z: t.z, y: t.y ?? 64, n: 24, k: 'spoil' });
    g.events?.emit?.('raid', result === 'lost' ? 'lost' : 'stopped', { sid: t.id, empire: e.id });
  }
}

// ---------- garrisons, patrols, hearts, camps ----------
const TROOP = { ruler: 'warlord', mage: null, captain: 'reaver_captain', soldier: null, guard: 'cleaver', jailer: 'cleaver', gate: 'reaver', servant: 'reaver' };
function troopFor(info, post, r) {
  if (post.tag === 'mage') { const u = r(); return info.faction === 'shuttered_court' && u < 0.3 ? 'mirror_magus' : u < 0.5 ? 'hexwright' : 'gloom_magus'; }   // the mansion's evokers, our dark mages, the court's illusioners
  const t = TROOP[post.tag];
  if (t) return t;
  const T0 = (FACTIONS[info.faction] || REALM_FACTIONS[info.faction])?.troops || { reaver: 1, cleaver: 1 };
  const T = Object.fromEntries(Object.entries(T0).filter(([k]) => has(k))); if (!Object.keys(T).length) T.reaver = 1;
  let sum = 0; for (const k in T) sum += T[k]; let u = r() * sum;
  for (const k in T) { u -= T[k]; if (u <= 0) return k; }
  return 'reaver';
}
const CAP = { seat: 14, outpost: 5, camp: 4, holding: 8 };
function garrisons(g) {
  for (const info of Object.values(S.sites)) {
    if (info.destroyed) continue;
    const dim = info.dim | 0, E = entsOf(g, dim), w = worldOf(g, dim); if (!E || !w) continue;
    // a composed site with no empire found yet keeps a small band of its own (pool), so the valley is never empty
    const e = S.sim.E.get(info.kind === 'seat' ? info.id : info.emp) || (info.composed ? (info.pool ||= { id: info.id, army: 6, ruler: false, faction: info.faction || 'unbelled_host', pool: true }) : null);
    if (!e || e.fallen) continue;
    const here = nearDim(g, dim, info.x, info.z, info.kind === 'seat' ? LIVE.garrisonR + 40 : LIVE.buildR);
    if (!here.length) continue;
    // a camp is raised in the world the first time a player comes near (only on land no player has built on)
    if (info.kind === 'camp' && !info.built) { if (!info.building) { info.building = true; later(g, 'empires.camp.' + info.id, () => { info.building = false; buildCamp(g, w, info); }); } continue; }
    // the heart: the seat's summoning cage, the outpost's war standard, the camp's horn post
    if (info.heart && nearDim(g, dim, info.heart[0], info.heart[2], LIVE.heartR).length && w.loadedAt(info.heart[0], info.heart[2])) {
      if (info.want === undefined) { info.want = null; later(g, 'empires.heart.' + info.id, () => { info.want = heartBlock(g, info); }); }   // may plan the site: idle time
      const b = w.get(...info.heart);
      if (b >= 0 && info.want != null && b !== info.want) { if (e.pool) { info.destroyed = true; S.arc.event('outpost'); } else heartBroken(g, e, info); }
    }
    // the caged bellward of an outpost, once (free it and it fights for you, as the classic caged golem) and its gleaner (the caged allay)
    if (info.caged?.length && !info.cagedDone && w.loadedAt(info.caged[0][0], info.caged[0][2])) { info.cagedDone = true; for (const [cx, cy, cz, mob] of info.caged) E.spawn(mob || 'bellward', cx + 0.5, cy + (mob === 'gleaner' ? 0.3 : 0), cz + 0.5); }
    if (!spawningOn(g) || e.army <= 0) continue;
    info.alive = info.alive.filter(id => E.list.some(o => o.id === id && !o.dead));
    const cap = info.near ? 2 : info.kind === 'holding' ? Math.round(HOLD.cap + (HOLD.capFar - HOLD.cap) * (info.danger ?? 0.5)) : info.kind === 'seat' ? Math.min(CAP.seat, 4 + Math.floor(e.army / 8)) : CAP[info.kind];
    if (info.alive.length >= cap || (g.ticks || 0) < info.next) continue;
    if (!info.posts.length) continue;
    const r = rnd((g.ticks | 0) ^ info.id), k = (info.k = ((info.k || 0) + 1) % info.posts.length), post = info.posts[k];
    if (!w.loadedAt(post.x, post.z)) continue;
    let type = troopFor(info, post, r);
    if (REALM_TROOPS[info.faction]) type = troopIn(info.faction, post.tag === 'ruler' ? 'ruler' : post.tag === 'mage' ? 'mage' : post.tag === 'captain' ? 'captain' : type, has(type) ? type : 'voidling');
    if (info.near && type !== 'reaver' && type !== 'cleaver') type = 'reaver';   // a gentle composed camp near spawn
    const ruling = post.tag === 'ruler' && (type === 'warlord' || REALM_TROOPS[info.faction]);
    if (ruling && (info.rulerSpawned || (info.kind !== 'holding' && !e.ruler))) type = REALM_TROOPS[info.faction] ? troopIn(info.faction, 'captain', type) : 'cleaver';
    const m = E.spawn(type, post.x + 0.5, post.y, post.z + 0.5); if (!m) continue;
    m.emp = e.id; m.faction = e.faction; m.ai.home = [post.x, post.y, post.z];
    if (ruling && !info.rulerSpawned && info.kind === 'holding') { info.rulerSpawned = true; m.lieutenant = info.id; m.health = m.def.health * 1.5; }
    else if (ruling && !info.rulerSpawned && e.ruler) { info.rulerSpawned = true; m.empRuler = e.id; m.health = m.def.health * 2; }
    info.alive.push(m.id); info.next = (g.ticks || 0) + 200;
  }
}
function heartBlock(g, info) {
  try {
    const kind = info.kind === 'seat' ? 'empire_seat' : info.kind === 'outpost' ? 'empire_outpost' : 'war_camp';
    const site = info.site || g.gen.st.find(0, info.x, info.z);
    if (!site) return null;
    const p = planFor(site.kind ? site : Object.assign({ kind, type: kind }, site), g.gen.st.T, g.gen.st.seed);
    let v = null; const [x, y, z] = info.heart;
    p.emit({ set: (a, b2, c, val) => { v = val; }, get: () => 0 }, x, y, z, x, y, z);
    return v;
  } catch (err) { return null; }
}
function heartBroken(g, e, info) {
  info.destroyed = info.kind !== 'seat';
  if (info.kind === 'seat') { info.heart = null; if (seatBlow(e, 'heart')) fell(g, e); }
  else if (info.kind === 'outpost') { outpostDestroyed(e, info.id); S.arc.event('outpost'); S.arc.beatBack(e.id); }
  else { campDestroyed(e, info.id); S.arc.event('outpost', 0.5); S.arc.beatBack(e.id, 90); }
  g.particles?.burst?.(info.heart?.[0] ?? info.x, (info.heart?.[1] ?? 64) + 1, info.heart?.[2] ?? info.z, 0xfff0c0, 24, 0.3);
}
function fell(g, e) {
  S.arc.event('fallen'); S.arc.beatBack(e.id, 1e9);
  for (const info of Object.values(S.sites)) if (info.emp === e.id || info.id === e.id) info.alive = [];
  g.events?.emit?.('empire', 'fallen', e.id);
}
function buildCamp(g, w, info) {
  const T = g.gen?.st?.T; if (!T) return;
  for (const [dx, dz] of [[-16, -16], [16, -16], [-16, 16], [16, 16]]) if (!w.loadedAt(info.x + dx, info.z + dz)) return;
  const site = { kind: 'war_camp', type: 'war_camp', x: info.x, z: info.z, id: info.id, seatId: info.emp, faction: info.faction };
  site.y = T.ground(info.x, info.z);
  const p = planFor(site, T, g.gen.st.seed), b = p.bb, list = [];
  p.emit({ get: (x, y, z) => w.get(x, y, z), set: (x, y, z, v) => { if (!editedBy(w, x, y, z)) list.push([x, y, z, v]); } }, b.x0, Math.max(1, b.y0), b.z0, b.x1, b.y1, b.z1);
  if (list.length) w.setMany(list);
  Object.assign(info, { built: true, site, y: p.empire.y, heart: p.empire.heart, posts: p.empire.posts });
}
function patrols(g) {
  const E = ents0(g), w = overworld(g); if (!E || !w || !spawningOn(g)) return;
  for (const e of S.sim.E.values()) for (const pt of e.patrols) {
    if (pt.live) { pt.ids = (pt.ids || []).filter(id => E.list.some(o => o.id === id && !o.dead)); if (!pt.ids.length) pt.done = true; continue; }
    if (!near0(g, pt.x, pt.z, LIVE.patrolR).length) continue;
    const at = surfaceNear(w, pt.x, 64 + 40, pt.z, 0, 12) || (() => { const q = near0(g, pt.x, pt.z, LIVE.patrolR)[0]; return q && surfaceNear(w, q.p.pos.x, q.p.pos.y, q.p.pos.z, 26, 48); })();
    if (!at) continue;
    const cap = E.spawn('reaver_captain', ...at); if (!cap) continue;
    cap.emp = e.id; cap.ai.goal = [pt.gx, pt.gz]; pt.ids = [cap.id];
    for (let k = 1; k < pt.n; k++) { const m = E.spawn(k % 3 === 2 ? 'cleaver' : 'reaver', at[0] + (Math.random() - 0.5) * 3, at[1], at[2] + (Math.random() - 0.5) * 3); if (m) { m.ai.leader = cap.id; m.emp = e.id; pt.ids.push(m.id); } }
    pt.live = true;
  }
  for (const e of S.sim.E.values()) e.patrols = e.patrols.filter(p => !p.done);
}

// ---------- dormant villages: they wake when a player brings what they lack ----------
function revive(g) {
  if (g.villagers?.ownsRevival) return;                   // one wake rule: src/villagers runs it (staged, with this arc's needs)
  const w = overworld(g), st = g.gen?.st; if (!w || !st) return;
  for (const q of playersOf(g)) {
    if (q.dim !== 0) continue;
    const s = st.find?.(0, Math.floor(q.p.pos.x), Math.floor(q.p.pos.z));
    const kind = s && (s.kind || s.type);
    if (!s || !(kind === 'village_ruin' || (kind === 'settlement' && !s.living)) || S.arc.revived[s.id] !== undefined) continue;
    const cy = s.y ?? Math.floor(q.p.pos.y);
    const n = villageNeeds((x, y, z) => w.get(x, y, z), b => BLOCKS[b]?.name, Math.floor(q.p.pos.x), cy, Math.floor(q.p.pos.z), 20, 6);
    if (lacks(n).length) continue;
    wake(g, s, n.bell);
  }
}
export function wake(g, s, bell) {
  if (g.villagers?.wake) { const sett = g.villagers.wake(s, bell); S.arc.revived[s.id] ??= S.arc.hours; return sett; }   // src/villagers: survivors and the staged waking
  S.arc.revived[s.id] = S.arc.hours; S.arc.event('revived');
  const sett = g.folk?.settlementNear?.(bell[0], bell[2], 24) || newSettlement(g, 'rev:' + s.id, bell.slice(), 40);
  const w = overworld(g);
  for (let k = 0; k < 3; k++) {
    const v = makeFolk((s.id * 31 + k * 7919) >>> 0, null, sett.id); v.sid = sett.id;
    if (!sett.folk.includes(v)) sett.folk.push(v);
    const at = w && surfaceNear(w, bell[0], bell[1], bell[2], 3, 8); if (at) try { spawnFolk(g, v, [Math.floor(at[0]), Math.floor(at[1]) - 1, Math.floor(at[2])]); } catch (e) { /* headless without folk models */ }
  }
  g.particles?.burst?.(bell[0] + 0.5, bell[1] + 2, bell[2] + 0.5, 0xffc070, 30, 0.2);
  g.events?.emit?.('folk', 'revived', sett.id);
  return sett;
}

// ---------- the sky under a shadow or an omen ----------
function wrapSky(g) {
  const sky = g.sky; if (!sky || sky.__empires || typeof sky.update !== 'function' || !sky.u) return;
  sky.__empires = true;
  const orig = sky.update.bind(sky);
  sky.update = (time, dim, cam, dr) => {
    const out = orig(time, dim, cam, dr), k = dim === 0 ? S.sky : 0;
    if (k > 0.01 && out) {
      const u = sky.u, towards = (c, r, gg, b, t) => { if (!c) return; c.r += (r - c.r) * t; c.g += (gg - c.g) * t; c.b += (b - c.b) * t; };
      out.daylight *= 1 - 0.35 * k; out.skyLight?.multiplyScalar?.(1 - 0.3 * k);
      towards(u.top?.value, 0.12, 0.08, 0.16, 0.6 * k); towards(u.horizon?.value, 0.2, 0.14, 0.22, 0.5 * k); towards(out.fog, 0.18, 0.13, 0.2, 0.45 * k);
    }
    return out;
  };
}

// ---------- hooks ----------
function hook(g) {
  if (S.hook === g.events || !g.events) return; S.hook = g.events;
  g.events.on('kill', (m) => {
    if (m?.lieutenant != null && S.sites[m.lieutenant]) { const q = playersOf(g).filter(o => o.dim === 0).sort((a, b) => Math.hypot(a.p.pos.x - m.pos.x, a.p.pos.z - m.pos.z) - Math.hypot(b.p.pos.x - m.pos.x, b.p.pos.z - m.pos.z))[0]; holdingFreed(g, S.sites[m.lieutenant], q ? keyOfPlayer(q.p) : null); }
    if (!m || m.emp == null) return;
    const e = S.sim.E.get(m.emp); if (!e) { const pool = S.sites[m.emp]?.pool; if (pool) pool.army = Math.max(0, pool.army - 1); return; }
    killed(e);
    if (m.empRuler != null && seatBlow(e, 'ruler')) fell(g, e);
  });
  g.events.on('flag', (n) => { if (n === 'enchanted') S.arc.note('enchant'); if (n === 'boss') S.arc.note('boss'); });
  g.events.on('folk', (k) => { if (k === 'settled') S.arc.event('settled'); });
  g.events.on('trade', () => S.arc.event('trade'));
  g.events.on('empire', (k, n) => { if (k === 'corrupted') S.arc.event('corrupted', n || 1); });
}
// cleansing: bone meal or a light elixir used on corrupted ground (the click is taken only on corrupted blocks)
export function cleanseAt(g, x, y, z, r) {
  const w = g.world; if (!w || !isCorrupt(w.get(x, y, z))) return 0;
  const list = cleanseAround((a, b2, c) => w.get(a, b2, c), x, y, z, r);
  if (!list.length) return 0;
  w.setMany(list); S.arc.event('cleansed', list.length);
  const front = S.arc.inFront(x, z); if (front) S.arc.beatBack(front, list.length * 0.5);
  g.particles?.burst?.(x + 0.5, y + 1.2, z + 0.5, 0xfff6d0, 12 + list.length, 0.15);
  return list.length;
}
HOOKS.click.push((g, kind) => {
  if (kind !== 'use' || !g.player || typeof g.target !== 'function') return;
  const s = g.player.held?.(), name = s && ITEMS[s.id]?.name, r = name && CLEANSERS[name];
  if (!r) return;
  const { hit } = g.target(); if (!hit) return;
  const n = cleanseAt(g, hit.x, hit.y, hit.z, r);
  if (!n) return;
  if (g.player.mode !== 'creative') g.player.consumeHeld?.(1);
  g.swing = 6;
  return true;
});

// ---------- the hero: folk near a hero toss gifts (classic: within 5 blocks, every 600 + rand(6000) ticks) ----------
export function heroGifts(g, rand = Math.random) {
  const E = ents0(g); if (!E) return 0;
  let n = 0;
  for (const q of playersOf(g)) {
    if (q.dim !== 0 || !(q.p.fx?.level?.('hero') > 0)) continue;
    for (const f of E.list) {
      if (f.dead || !f.def?.folk || f.def.golem || Math.hypot(f.pos.x - q.p.pos.x, f.pos.z - q.p.pos.z) > HERO.giftR) continue;
      if ((f.heroGiftAt ?? 0) > (g.ticks | 0)) continue;
      const first = f.heroGiftAt === undefined;
      f.heroGiftAt = (g.ticks | 0) + HERO.giftCd[0] + Math.floor(rand() * (HERO.giftCd[1] - HERO.giftCd[0]));
      if (first) continue;   // the first sight of the hero starts the folk's cooldown, as classic
      const pool = GIFTS[f.folk?.prof] || GIFTS.none, [name, cnt] = pool[Math.floor(rand() * pool.length)];
      if (B[name] === undefined) continue;
      E.dropItem?.(B[name], cnt, (f.pos.x + q.p.pos.x) / 2, f.pos.y + 1, (f.pos.z + q.p.pos.z) / 2); n++;
    }
  }
  return n;
}
// ---------- the raid bar: a thin glyph bar at the top of the screen while a raid is on near you ----------
export function raidProgress(g) {
  const p = !g.sessions && g.player; if (!p || g.world?.dim !== 0) return null;
  for (const r of RAID_STATE.raids || []) if (r.state !== 'over' && Math.hypot(p.pos.x - r.x, p.pos.z - r.z) < 96) return { f: r.state === 'wave' ? r.progress() : 1, wave: r.wave, waves: r.waves };
  for (const [rid, L] of Object.entries(S.live)) {
    const e = S.sim.E.get(L.emp), t = e?.raid?.target; if (!t || Math.hypot(p.pos.x - t.x, p.pos.z - t.z) > LIVE.raidR) continue;
    return { f: L.state === 'wave' && L.total ? (L.ids.length + L.pending.length) / L.total : 1, wave: L.wave, waves: e.raid.waves.length, rid };
  }
  return null;
}
function raidBar(g) {
  if (typeof document === 'undefined' || g.headless) return;
  let el = S.bar;
  const st = raidProgress(g);
  if (!st) { if (el) el.style.display = 'none'; return; }
  if (!el) {
    el = S.bar = document.createElement('div');
    el.style.cssText = 'position:fixed;top:10px;left:50%;transform:translateX(-50%);display:flex;align-items:center;gap:6px;pointer-events:none;z-index:20;font:14px var(--font,monospace);color:#c04050;text-shadow:0 0 3px #000';
    el.innerHTML = '<span>ᛝ</span><div style="width:180px;height:5px;background:#1a1014;border:1px solid #000"><div style="height:100%;background:#a02838;width:100%"></div></div><span></span>';
    document.body.appendChild(el);
  }
  el.style.display = 'flex';
  el.children[1].firstChild.style.width = Math.round(Math.max(0, Math.min(1, st.f)) * 100) + '%';
  el.children[2].textContent = '·'.repeat(Math.max(0, st.waves - st.wave));   // waves still to come, as dots
}

// ---------- the system ----------
const RUN = { observe, strategic, omens, garrisons, patrols, heroGifts, applyPending, revive, raidBar, slow: runSlow };
export const empiresSystem = system({
  name: 'empires', perPlayer: false,
  tick(g) {
    hook(g); wrapSky(g);
    g.empires = { sim: S.sim, arc: S.arc, sites: S.sites, live: S.live, freed: S.arc.freed || {}, cleanse: (x, y, z, r = 2) => cleanseAt(g, x, y, z, r), threatOf };
    g.arc = S.arc;
    S.sky += (S.skyWant - S.sky) * 0.01;
    if (!g.gen) return;
    const ts = performance.now();
    sites.step();      // site scans without a worker (node): a slice a tick
    const t0 = performance.now(), BG = g.budget;
    BG?.rec('empires.sites', t0 - ts, true);
    tickLive(g);
    BG?.rec('empires.live', performance.now() - t0, true);   // (round 7) the parts into ctx.budget: a 184-191 ms empires tick on Leif's M1 had no name
    const t = g.ticks | 0, jobs = jobsAt(t);
    // seat planning: one queued site per slice, in idle time (or as the slow job)
    if (S.queue.length && !S.slow.has('empires.plan')) later(g, 'empires.plan', () => planQueued(g, 1));
    for (const j of jobs) { const a = performance.now(); RUN[j](g); const d = performance.now() - a; BG?.rec('empires.' + j, d, true); const J = (S.perf.jobs ||= {}); if (!(J[j] >= d)) J[j] = +d.toFixed(3); }
    { const d = performance.now() - t0; const J = (S.perf.jobs ||= {}); if (!jobs.length && !(J.live >= d)) J.live = +d.toFixed(3); }
    const ms = performance.now() - t0, P = S.perf;
    P.ticks++; P.sum += ms; if (ms > P.worst) P.worst = ms; if (jobs.length > P.jobsMax) P.jobsMax = jobs.length;
  },
  save() { return { sim: S.sim.save(), arc: S.arc.save(), sites: Object.fromEntries(Object.entries(S.sites).map(([k, v]) => [k, Object.assign({}, v, { alive: [], want: undefined, site: v.kind === 'camp' ? v.site : undefined })])), pending: S.pending, live: Object.keys(S.live) }; },
  load(o) {
    resetEmpires();
    if (!o) return;
    S.sim.load(o.sim); S.arc.load(o.arc); S.sites = o.sites || {}; S.pending = o.pending || [];
    // a raid fought when the world was saved resumes waiting at its target (its soldiers are back in the field)
    for (const e of S.sim.E.values()) if (e.raid?.state === 'live') { e.raid.state = 'waiting'; e.raid.hours = 24; }
  },
});
