// Live glue for the empires and the world arc. Two systems:
//   'empires'       global (once per tick for the whole world, also on the MP server): the world arc's milestones,
//                   the strategic hour (src/empires/sim.js), live raids, patrols, garrisons, hearts, omens,
//                   the shadow's creep, dormant villages waking. Everything near players only; abstract elsewhere.
//   cleansing       HOOKS.click: bone meal or an Elixir of Dawn/Life used on corrupted ground turns it back.
// Respects the rules: peaceful or doMobSpawning off -> no raids, patrols or garrisons spawn; mobGriefing off ->
// no corruption and no banners. Saved per world (system save/load). Pure enough to run headless (MP server, tests).
import { BY_NAME as B, BLOCKS, ITEMS } from '../blocks.js';
import { system, HOOKS } from '../registry.js';
import { difficulty, dangerAt } from '../spawns.js';
import { hash3 } from '../noise.js';
import { planFor } from '../structgen/index.js';
import { EmpireSim, endRaid, campDestroyed, outpostDestroyed, seatBlow, killed, HOUR, threatOf } from './sim.js';
import { Arc, villageNeeds, lacks } from '../world/arc.js';
import { corruptPatch, cleanseAround, isCorrupt, CLEANSERS } from './corrupt.js';
import { FACTIONS, SEAT_CELL } from './lore.js';
import { makeFolk, spawnFolk } from '../mobs/folk.js';
import { newSettlement } from '../villagers/index.js';
import '../mobs/empire.js';

export const LIVE = { raidR: 96, raidAway: 1200, raidTimeout: 48000, pause: 300, garrisonR: 64, patrolR: 112, buildR: 128, omenR: 200, heartR: 40, discoverR: 9000, frontPerHour: 12, reviveEvery: 200 };
const S = { sim: new EmpireSim(), arc: new Arc(), sites: {}, live: {}, pending: [], seen: {}, hook: null, sky: 0, skyWant: 0, hornT: 0, cache: new Map() };
export const EMPIRES = S;
export function resetEmpires() { S.sim = new EmpireSim(); S.arc = new Arc(); S.sites = {}; S.live = {}; S.pending = []; S.seen = {}; S.cache = new Map(); }

// ---------- world access (single player or the MP server) ----------
const overworld = g => g.worlds?.[0] || (g.world?.dim === 0 ? g.world : null);
const ents0 = g => g.ents?.[0] || (g.world?.dim === 0 ? g.entities : null);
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

// ---------- discovery: the seats and outposts near players (deterministic sites of the world plan) ----------
function seatInfo(g, s, kind) {
  const p = g.gen.st.planOf(s), E = p.empire;
  return { id: s.id, kind, x: s.x, z: s.z, y: E.y ?? s.y, faction: E.faction, name: E.name, heart: E.heart, throne: E.throne, gate: E.gate, posts: E.posts.slice(0, 24), r: s.r || 60, alive: [], next: 0, rulerSpawned: false, destroyed: false, built: true };
}
function discover(g, px, pz) {
  const st = g.gen?.st; if (!st?._cell) return;
  const key = Math.floor(px / 3000) + ',' + Math.floor(pz / 3000);
  if (S.seen[key]) return; S.seen[key] = 1;
  const R = LIVE.discoverR;
  for (let gx = Math.floor((px - R) / SEAT_CELL); gx <= Math.floor((px + R) / SEAT_CELL); gx++) for (let gz = Math.floor((pz - R) / SEAT_CELL); gz <= Math.floor((pz + R) / SEAT_CELL); gz++) {
    let s = null; try { s = st._cell('empire_seat', gx, gz); } catch (e) { s = null; }
    if (!s || S.sites[s.id]) continue;
    const info = seatInfo(g, s, 'seat'); S.sites[s.id] = info;
    S.sim.ensure({ id: s.id, x: s.x, z: s.z, y: info.y, faction: info.faction, name: info.name });
  }
  const OC = 3600, R2 = 6000;
  for (let gx = Math.floor((px - R2) / OC); gx <= Math.floor((px + R2) / OC); gx++) for (let gz = Math.floor((pz - R2) / OC); gz <= Math.floor((pz + R2) / OC); gz++) {
    let s = null; try { s = st._cell('empire_outpost', gx, gz); } catch (e) { s = null; }
    if (!s || S.sites[s.id]) continue;
    const info = seatInfo(g, s, 'outpost');
    // the outpost serves the seat of its seat cell, or the nearest seat of its faction
    let emp = null, bd = 1e18;
    for (const e of S.sim.E.values()) { const d = Math.hypot(e.x - s.x, e.z - s.z); if ((Math.floor(e.x / SEAT_CELL) === Math.floor(s.x / SEAT_CELL) && Math.floor(e.z / SEAT_CELL) === Math.floor(s.z / SEAT_CELL)) || (e.faction === info.faction && d < bd)) { if (d < bd) { bd = d; emp = e; } } }
    info.emp = emp?.id ?? null; S.sites[s.id] = info;
    if (emp && !emp.outposts.some(o => o.id === s.id)) emp.outposts.push({ id: s.id, x: s.x, z: s.z, built: true });
  }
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
    const n = (s.folk || []).filter(v => v.alive).length; if (!n || !s.bell) continue;
    out.push({ id: 'ham:' + s.id, kind: 'hamlet', sid: s.id, x: s.bell[0], y: s.bell[1], z: s.bell[2], worth: 0.4 + 0.15 * Math.min(10, n), danger: safeDanger(g, s.bell[0], s.bell[1], s.bell[2]) });
  }
  return out;
}
function safeDanger(g, x, y, z) { try { return dangerAt(g, x, y, z); } catch (e) { return 0; } }
// the players' power: armour, level, the best weapon (0 .. ~2)
export function powerOf(p) {
  let armor = 0; for (const a of p.armor || []) if (a) armor += ITEMS[a.id]?.armor?.points ?? ITEMS[a.id]?.defense ?? 2;
  return Math.min(1, armor / 20) + Math.min(1, (p.level || 0) / 30);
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
  for (const q of playersOf(g)) if (q.dim === 0) discover(g, q.p.pos.x, q.p.pos.z);
  const sp = g.worldSpawn || [0, 64, 0];
  const targets = targetsOf(g), power = Math.max(0, ...playersOf(g).map(q => powerOf(q.p)));
  const homes = targets.filter(t => t.kind === 'home');
  const diff = difficulty(g), rules = { spawning: g.rules?.doMobSpawning !== false, griefing: griefOn(g) };
  const steps = Math.min(72, hour - S.sim.hour);
  if (S.sim.hour === 0 && S.arc.hours === 0 && hour > 72) S.arc.hours = hour - steps;   // an old world: its time counts
  for (let k = 0; k < steps; k++) {
    const h = hour - steps + 1 + k;
    S.arc.hour([...S.sim.E.values()].map(e => ({ id: e.id, x: e.x, z: e.z, awake: e.woke >= 0, fallen: e.fallen })));
    const gates = S.arc.gates();
    const evs = S.sim.advance(h, () => ({ diff, gates, targets, power, shadow: S.arc.shadow, spawn: { x: sp[0], z: sp[2] }, homes, rules }), 1);
    for (const ev of evs) onEvent(g, ev);
  }
  S.sim.hour = hour;
  creep(g);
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
    L.age++;
    const here = near0(g, t.x, t.z, LIVE.raidR);
    L.away = here.length ? 0 : L.away + 1;
    const alive = () => (L.ids = L.ids.filter(id => E.list.some(o => o.id === id && !o.dead))).length;
    if (L.age > LIVE.raidTimeout || L.away > LIVE.raidAway) { finish(g, e, rid, 'spoiled', alive()); continue; }
    if (t.kind === 'hamlet' && (g.folk?.count?.(t.sid) ?? 1) <= 0) { finish(g, e, rid, 'lost', alive()); continue; }
    if (!spawningOn(g)) continue;
    if (L.state === 'pause') {
      if (--L.timer <= 0) { L.pending = (R.waves[L.wave] || []).slice(); L.wave++; L.total = L.pending.length; L.state = 'wave'; }
      continue;
    }
    for (let k = 0; k < 3 && L.pending.length; k++) {
      const at = surfaceNear(w, t.x, t.y ?? 64, t.z, 28, 44); if (!at) break;
      const m = E.spawn(L.pending[0], ...at); if (!m) break;
      L.pending.shift(); L.ids.push(m.id);
      m.raid = 'emp:' + rid; m.emp = e.id; m.faction = e.faction; m.ai.goal = [t.x, t.z];
      if (m.type === 'warlord') { m.health = m.def.health * 1.5; }
    }
    if (!L.pending.length && !alive()) {
      if (L.wave >= R.waves.length) finish(g, e, rid, 'won', 0);
      else { L.state = 'pause'; L.timer = LIVE.pause; }
    }
  }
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
const TROOP = { ruler: 'warlord', mage: 'gloom_magus', captain: 'reaver_captain', soldier: null, guard: 'cleaver', jailer: 'cleaver', gate: 'reaver', servant: 'reaver' };
function troopFor(info, post, r) {
  const t = TROOP[post.tag];
  if (t) return t;
  const T = FACTIONS[info.faction]?.troops || { reaver: 1, cleaver: 1 };
  let sum = 0; for (const k in T) sum += T[k]; let u = r() * sum;
  for (const k in T) { u -= T[k]; if (u <= 0) return k; }
  return 'reaver';
}
const CAP = { seat: 14, outpost: 5, camp: 4 };
function garrisons(g) {
  const E = ents0(g), w = overworld(g); if (!E || !w) return;
  for (const info of Object.values(S.sites)) {
    if (info.destroyed) continue;
    const e = S.sim.E.get(info.kind === 'seat' ? info.id : info.emp); if (!e || e.fallen) continue;
    const here = near0(g, info.x, info.z, info.kind === 'seat' ? LIVE.garrisonR + 40 : LIVE.buildR);
    if (!here.length) continue;
    // a camp is raised in the world the first time a player comes near (only on land no player has built on)
    if (info.kind === 'camp' && !info.built) { buildCamp(g, w, info); continue; }
    // the heart: the seat's summoning cage, the outpost's war standard, the camp's horn post
    if (info.heart && near0(g, info.heart[0], info.heart[2], LIVE.heartR).length && w.loadedAt(info.heart[0], info.heart[2])) {
      info.want ??= heartBlock(g, info);
      const b = w.get(...info.heart);
      if (b >= 0 && info.want != null && b !== info.want) heartBroken(g, e, info);
    }
    if (!spawningOn(g) || e.army <= 0) continue;
    info.alive = info.alive.filter(id => E.list.some(o => o.id === id && !o.dead));
    const cap = info.kind === 'seat' ? Math.min(CAP.seat, 4 + Math.floor(e.army / 8)) : CAP[info.kind];
    if (info.alive.length >= cap || (g.ticks || 0) < info.next) continue;
    if (!info.posts.length) continue;
    const r = rnd((g.ticks | 0) ^ info.id), k = (info.k = ((info.k || 0) + 1) % info.posts.length), post = info.posts[k];
    if (!w.loadedAt(post.x, post.z)) continue;
    let type = troopFor(info, post, r);
    if (type === 'warlord') { if (info.rulerSpawned || !e.ruler) type = 'cleaver'; }
    const m = E.spawn(type, post.x + 0.5, post.y, post.z + 0.5); if (!m) continue;
    m.emp = e.id; m.faction = e.faction; m.ai.home = [post.x, post.y, post.z];
    if (type === 'warlord') { info.rulerSpawned = true; m.empRuler = e.id; m.health = m.def.health * 2; }
    info.alive.push(m.id); info.next = (g.ticks || 0) + 200;
  }
}
function heartBlock(g, info) {
  try {
    const kind = info.kind === 'seat' ? 'empire_seat' : info.kind === 'outpost' ? 'empire_outpost' : 'war_camp';
    const site = info.kind === 'camp' ? info.site : g.gen.st.find(0, info.x, info.z);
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
    if (!m || m.emp == null) return;
    const e = S.sim.E.get(m.emp); if (!e) return;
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

// ---------- the system ----------
export const empiresSystem = system({
  name: 'empires', perPlayer: false,
  tick(g) {
    hook(g); wrapSky(g);
    g.empires = { sim: S.sim, arc: S.arc, sites: S.sites, live: S.live, cleanse: (x, y, z, r = 2) => cleanseAt(g, x, y, z, r), threatOf };
    g.arc = S.arc;
    S.sky += (S.skyWant - S.sky) * 0.01;
    if (!g.gen) return;
    tickLive(g);
    const t = g.ticks | 0;
    if (t % 200 === 0) observe(g);
    if (t % 20 === 0) { strategic(g); omens(g); garrisons(g); patrols(g); }
    if (t % 100 === 50) applyPending(g);
    if (t % LIVE.reviveEvery === 100) revive(g);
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
