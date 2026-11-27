// Villagers: the autonomous layer over the hearthfolk (mobs/folk.js keeps the classic baseline: trades from
// workstations, levels, restock, gossip, beds and breeding, the bellward, the cure, the wayfarer).
//
//   needs.js   six needs and the utility scheduler          settle.js  survivors, the home field, where to settle
//   build.js   houses from structgen, built step by step    work.js    fields, trees, quarry, torches, hearth
//   claims.js  player voxels are never touched              sim.js     coarse hours for far settlements
//   path.js    budgeted A* and steering                     trade.js   prosperity, gifts, the home's field
//
// Leif: "villagers can come to move into your house / town and build their own houses and trade with you ...
// a lot more autonomous than in normal Minecraft." Living people are rare: a lone survivor walks in from the
// grey, drawn by a warm, lit, safe home with food and a free bed. It moves in (claims the bed) or camps near;
// when three have gathered they raise a hearth bell beside your home, dig a well, lay fields, fell trees,
// quarry stone and build their own houses from the land's own materials, block by block over days, and the
// hamlet grows with its people and its prosperity, also while you are away. No text: glyphs, gestures, sounds.
// DOM-free: the multiplayer server runs this as is.
import { BLOCKS, BY_NAME as B } from '../blocks.js';
import { AI, system } from '../registry.js';
import { FOLK_STATE as S, makeFolk, Gossip, spawnFolk, dress, takeJob, restockDue, folkPhase, folkEntity, FOLK_HOOKS, isBedFoot, gossipV, tradeRep, simpletonRoll } from '../mobs/folk.js';
import { restock, needsRestock } from '../trades.js';
import { nearestMob, wander } from '../mobs/hostile.js';
import { freshNeeds, tickNeeds, chooseAction, isGuard } from './needs.js';
import { fieldAt, rankPlaces, decideSettle, SETTLE_MIN, HAMLET_AT, survivorChance, survivorRoll } from './settle.js';
import { Claims } from './claims.js';
import { PathBudget, steerTo } from './path.js';
import { planHouse, planWell, makeJob, beginSteps, stepSome, isPlanning, findSite, advance, damaged, groundAt, FOOT, pending, nextMat, canPay, pay } from './build.js';
import { fieldTask, countFieldWork, doField, fieldSiteOk, findTree, fellTree, findRock, quarry, darkSpot, isHearth, COOK_RAW, COOK_FOOD } from './work.js';
import { coarseHour, catchUp, HOUR, MAX_HOURS, needOf } from './sim.js';
import { prosperity, repBonus, restockBonus, giftFor, homeMood } from './trade.js';
import { syncStore, isChest, storeAllowed, putItem, tendPot, potKind } from './store.js';
import { reportLight, shadowAt, LIGHT, arcLight, wakeOpen } from './arc.js';
import { villageNeeds, lacks as arcLacks } from '../world/arc.js';
import { lacksFor, hiddenCount, wakeScore, stageFor, nextStage, foodWorth, lightAround, LIGHTS_NEEDED, declineHour, STAGES } from './revive.js';
import { tierOf, gearOf, guards, guardStats, houseRole, palettePick, tradeSlots, apprenticeTier, realmStrength, resistance, wantsDaughter, DAUGHTER } from './realm.js';
import { planVillage } from '../structgen/village.js';
import { PLANNERS } from '../structgen/index.js';
import { isTown, townBuildings, townState, marketOf, applyEconDemand, townHour, staffLive, departCaravan, arriveCaravan, caravanAt, newEconomy } from './towns.js';
import { CARAVAN } from './economy.js';
import { equip } from './gear.js';
import { wayfarerOffers } from '../mobs/folk.js';
import { worldTerrain } from '../structgen/terrain.js';
import { WORKSTATIONS } from '../gameplay_blocks.js';
import { TIER_XP, profOf } from '../trades.js';
import { villagerLevel, pidOf, isLocked } from '../mobs/folk.js';

// the clock the budget is kept by: wall time in the game; a test can count only this thread's CPU time
const wall = () => (globalThis.performance?.now?.() ?? Date.now());
const now = () => (VS.perf.calls++, VS.clock());
// one meter per game tick for everything the villagers do (the folk's thinking and the settlements' upkeep)
const spent = () => VS.perf.tickMs + (VS.sysT0 ? now() - VS.sysT0 : 0);
function meter(g) { const P = VS.perf; if (P.t !== g.ticks) { P.t = g.ticks; P.tickMs = 0; } return P; }
export const BUDGET_MS = 0.25;                       // the villagers' own time per tick (all folk); measured below
export const VS = { caravans: [], realm: {}, realmDay: -1, lastTick: -1, survivors: [], day: -1, claims: new Claims(), budget: new PathBudget(1, 200), perf: { ms: 0, ticks: 0, worst: 0, tickMs: 0, t: -1, calls: 0 }, clock: wall };
const NEAR = 96;
const NO_SEARCH = { take: () => false, max: 0 };   // follow a path already found, search no new one
const hyp = (a, b) => Math.sqrt(a * a + b * b);
const dist2 = (a, x, z) => hyp(a[0] - x, a[2] - z);

// ---------- settlement extension ----------
export function vxOf(s, ticks = 0) {
  return s.vx || (s.vx = { stock: { wood: 6, stone: 6, craft: 0, raw: 0 }, jobs: [], fields: [], quarry: null, hearths: [], stores: [], pots: [], roads: [], camp: null, lights: 0,
    kind: s.id.startsWith('ham:') ? 'hamlet' : s.id.startsWith('set:') ? 'natural' : s.id.startsWith('ruin:') ? 'ruin' : 'bell', realm: {}, trades: 0, boost: 0, home: null, founded: !s.id.startsWith('ham:'), last: ticks,
    prosperity: 0.3, field: 0.5, homeField: 0.5, survey: { trees: [], rocks: [], dark: [], damaged: [], fieldWork: 0, k: 0 }, nextJob: 0 });
}
const settlements = () => Object.values(S.settlements);
const alive = s => s.folk.filter(v => v.alive);
const adults = s => s.folk.filter(v => v.alive && !v.baby);
const freeBeds = s => s.beds.filter(b => !s.folk.some(o => o.alive && o.bed && o.bed.join() === b.join()) && !(s.reserved || []).some(r => r.join() === b.join())).length;
const taken = vx => vx.jobs.filter(j => j.box).map(j => j.box).concat(vx.fields.map(f => ({ x0: f.x - 2, z0: f.z - 2, x1: f.x + 2, z1: f.z + 2 })));
export function newSettlement(g, id, bell, r, extra = {}) {
  if (S.settlements[id]) return S.settlements[id];
  const s = S.settlements[id] = { id, bell, r, folk: [], beds: [], stations: [], scan: 0, seeded: true, gossip: new Gossip(), food: 8, lastBreed: g.ticks, golem: null, ...extra };
  vxOf(s, g.ticks);
  return s;
}

// ---------- the player's home ----------
// the bed the player sleeps in (classic respawn point), in the overworld
export function homeOf(g) { const b = g.player?.spawn?.bed; return Array.isArray(b) && (g.world.dim | 0) === 0 ? b : null; }
function bedsNear(g, at, r = 8) {
  const out = [], w = g.world;
  for (let x = at[0] - r; x <= at[0] + r; x++) for (let z = at[2] - r; z <= at[2] + r; z++) for (let y = at[1] - 3; y <= at[1] + 3; y++) if (isBedFoot(w.get(x, y, z))) out.push([x, y, z]);
  return out;
}
export function homeSettlement(g, home) {
  for (const s of settlements()) if (s.vx?.home && dist2(s.vx.home, home[0], home[2]) < 10) return s;
  const get = (x, y, z) => g.world.get(x, y, z);
  const site = findSite(get, home, 7, { claims: VS.claims, world: g.world, ticks: g.ticks, r0: 14, r1: 34, claimR: 6, seed: g.seed });
  const plaza = site ? [site.x, site.y + 1, site.z] : [home[0] + 18, home[1], home[2]];
  const s = newSettlement(g, `ham:${plaza.join()}`, plaza, 44, { reserved: [home] });
  s.vx.home = home.slice(); s.vx.founded = false; s.vx.realm[pkey(g)] = true;
  return s;
}

// ---------- survivors ----------
function spawnSurvivor(g, at, seed) {
  const v = makeFolk(seed >>> 0, null, null, simpletonRoll(seed)); v.survivor = true; v.n = freshNeeds(seed); v.n.food = 0.35; v.n.company = 0.1;
  v.inv = { wood: 0, stone: 0, raw: 0 };
  const rec = { v, pos: at.slice(), goal: null, place: null, tried: [], born: g.ticks, think: 0 };
  VS.survivors.push(rec);
  try { spawnFolk(g, v, at); } catch (e) { /* headless without folk models: it walks unseen */ }
  return rec;
}
// ---------- for other systems (the world arc, empires): one way to bring people into the world ----------
// spawnSurvivor(g, at, { seed, sid, settle, hidden }): a lone survivor at `at` (feet block below), walking and
// choosing a home by itself; with sid it belongs to that settlement at once ('folk'/'settled' is emitted), with
// hidden it waits unseen in a dormant village. Returns the folk record.
export function spawnSurvivorAt(g, at, o = {}) {
  const seed = (o.seed ?? Math.imul(g.ticks + VS.survivors.length * 977, 2654435761) ^ (g.seed | 0)) >>> 0;
  const s = o.sid && S.settlements[o.sid];
  if (!s) return spawnSurvivor(g, at, seed).v;
  const v = makeFolk(seed, null, s.id); v.n = freshNeeds(seed); v.inv = { wood: 0, stone: 0, raw: 0 };
  if (o.hidden) v.hidden = true;
  s.folk.push(v);
  if (!o.hidden) { try { spawnFolk(g, v, at); } catch (e) { /* headless without folk models */ } g.events?.emit?.('folk', 'settled', v, 'arrived'); }
  return v;
}
// the arc wakes a village (or anything that wants folk somewhere): the dormant settlement there, n folk in it
export function wakeVillage(g, site, bell, n = 3) {
  const s = site ? dormantSettlement(g, site) : (g.folk?.settlementNear?.(bell[0], bell[2], 24) || newSettlement(g, 'rev:' + bell.join(), bell.slice(), 40));
  for (let k = alive(s).length; k < n; k++) spawnSurvivorAt(g, [bell[0] + (k % 3) - 1, bell[1] - 1, bell[2] + 2], { sid: s.id, seed: ((site?.id ?? 0) * 31 + k * 7919) >>> 0 });
  if (s.vx?.dorm) { for (const v of s.folk) v.hidden = false; s.vx.dueWake = 0; }
  return s;
}

// places a survivor knows of: the player's home and every settlement
function placesFor(g, rec) {
  const out = [], E = g.entities, home = homeOf(g);
  const safety = at => { let n = 0; for (const o of E.list) if (o.def?.hostile && !o.dead && hyp(o.pos.x - at[0], o.pos.z - at[2]) < 20) n++; return Math.max(0, 1 - n * 0.35); };
  if (home && !rec.tried.includes('home')) {
    const hs = settlements().find(s => s.vx?.home && dist2(s.vx.home, home[0], home[2]) < 10);
    const used = new Set((hs?.folk || []).filter(v => v.alive && v.bed).map(v => v.bed.join()));
    const beds = bedsNear(g, home).filter(b => b.join() !== home.join() && !used.has(b.join()));
    const field = cachedField(g, 'home', home);
    out.push({ key: 'home', at: home, field, freeBeds: beds.length, beds, light: field * 15, safety: safety(home), food: hs ? hs.food : 6, folk: hs ? alive(hs).length : 1, dist: dist2(home, rec.pos[0], rec.pos[2]) });
  }
  for (const s of settlements()) {
    if (s.vx?.home || rec.tried.includes(s.id)) continue;
    const field = cachedField(g, s.id, s.bell);
    const lure = s.dormant ? ((s.vx?.dorm?.stage ?? 0) >= 1 ? 1 : -2) : Math.min(2, (s.vx?.prosperity || 0) * 3);
    out.push({ key: s.id, at: s.bell, s, field, freeBeds: freeBeds(s), light: field * 15, safety: safety(s.bell), food: s.food, folk: alive(s).length, dist: dist2(s.bell, rec.pos[0], rec.pos[2]), lure });
  }
  return out;
}
const FIELD_CACHE = new Map();
function cachedField(g, key, at) {
  const c = FIELD_CACHE.get(key);
  if (c && g.ticks - c.t < 2400) return c.f;
  const f = fieldAt(g, at[0] + 0.5, at[1] + 1, at[2] + 0.5); FIELD_CACHE.set(key, { f, t: g.ticks });
  return f;
}
// arrival: move in, settle near, or walk on
export function settleSurvivor(g, rec, place) {
  const v = rec.v, choice = decideSettle(place);
  if (choice === 'leave') { rec.tried.push(place.key); rec.goal = null; return 'leave'; }
  const s = place.key === 'home' ? homeSettlement(g, place.at) : place.s;
  vxOf(s, g.ticks);
  if (choice === 'move_in' && place.beds?.length) v.bed = place.beds[0];
  v.survivor = false; v.sid = s.id; v.home = choice === 'move_in' ? 'player' : null;
  if (s.dormant) { v.hidden = false; v.fearful = (s.vx.dorm?.stage ?? 0) <= 1; }
  if (!s.folk.includes(v)) s.folk.push(v);
  if (choice === 'settle_near' && s.vx.kind === 'hamlet' && !s.vx.founded) camp(g, s, v);
  VS.survivors = VS.survivors.filter(r => r !== rec);
  const e = folkEntity(v.fid);
  if (e) g.particles?.burst(e.pos.x, e.pos.y + 2.1, e.pos.z, 0xffc070, 14, 0.12);   // a warm glyph: it stays
  g.events?.emit?.('folk', 'settled', v, choice);
  return choice;
}
function tickSurvivors(g) {
  const p = g.player;
  // the rare roll, once a game day, for the region the player stands in
  const day = Math.floor(g.ticks / 24000);
  if (day !== VS.day && g.daylight > 0.3) {
    VS.day = day;
    const rx = Math.floor(p.pos.x / 256), rz = Math.floor(p.pos.z / 256), home = homeOf(g);
    const st = g.gen?.structureAt?.(0, Math.floor(p.pos.x), Math.floor(p.pos.z));
    const near = { settlement: st?.type === 'settlement', ruin: !!st && st.type !== 'settlement', home: !!home && dist2(home, p.pos.x, p.pos.z) < 96 };
    const chance = Math.min(0.45, survivorChance(hyp(p.pos.x, p.pos.z), near) + 0.25 * arcLight(g));   // the more light in the world, the more come out of the grey
    if (VS.survivors.length < 2 && survivorRoll(g.seed | 0, day, rx, rz, chance)) {
      const a = (g.ticks * 0.618) % 6.283, r = 40 + (day % 3) * 6;
      const x = Math.floor(p.pos.x + Math.cos(a) * r), z = Math.floor(p.pos.z + Math.sin(a) * r);
      const y = groundAt((a, b, c) => g.world.get(a, b, c), x, z, p.pos.y + 24);
      if (y > -Infinity && !BLOCKS[g.world.get(x, y + 1, z)]?.liquid) spawnSurvivor(g, [x, y, z], Math.imul(day + 7, 2654435761) ^ (g.seed | 0));
    }
  }
  // the cured who belong nowhere (mobs/folk.js homeless) walk as survivors too
  if (S.homeless?.length) for (const v of S.homeless.splice(0)) if (v.alive && !VS.survivors.some(r => r.v === v)) { const e = folkEntity(v.fid); v.survivor = true; v.n ||= freshNeeds(v.seed); VS.survivors.push({ v, pos: e ? [Math.floor(e.pos.x), Math.floor(e.pos.y) - 1, Math.floor(e.pos.z)] : [Math.floor(p.pos.x), Math.floor(p.pos.y) - 1, Math.floor(p.pos.z)], goal: null, place: null, tried: [], born: g.ticks, think: 0 }); }
  // (called every 20 ticks: an unseen survivor walks a block per call)
  for (const rec of [...VS.survivors]) {
    if (rec.v.alive === false) { VS.survivors = VS.survivors.filter(r => r !== rec); continue; }
    const e0 = folkEntity(rec.v.fid), e = e0 && !e0.dead && g.entities.list.includes(e0) ? e0 : null;
    if (e) rec.pos = [Math.floor(e.pos.x), Math.floor(e.pos.y) - 1, Math.floor(e.pos.z)];
    else if (rec.goal) {                                  // unseen: walks on, a block a second
      { const dx = rec.goal[0] - rec.pos[0], dz = rec.goal[2] - rec.pos[2], d = hyp(dx, dz) || 1; rec.pos[0] += Math.round(dx / d); rec.pos[2] += Math.round(dz / d); }
      if (hyp(p.pos.x - rec.pos[0], p.pos.z - rec.pos[2]) < 64 && (rec.seen = (rec.seen || 0) + 1) % 2 === 0) {
        const y = groundAt((a, b, c) => g.world.get(a, b, c), rec.pos[0], rec.pos[2], p.pos.y + 24);
        if (y > -Infinity) { rec.pos[1] = y; try { spawnFolk(g, rec.v, rec.pos); } catch (err) { /* headless */ } }
      }
    }
    if (g.ticks - rec.born > 3 * 24000) { VS.survivors = VS.survivors.filter(r => r !== rec); if (e) g.entities.remove(e); continue; }   // found nothing: walks on into the grey
    if (g.ticks >= rec.think) {
      rec.think = g.ticks + 400;
      const best = rankPlaces(placesFor(g, rec))[0];
      rec.place = best && best.score >= SETTLE_MIN ? best : null;
      rec.goal = rec.place ? rec.place.at : null;
    }
    if (rec.place && dist2(rec.place.at, rec.pos[0], rec.pos[2]) < 6) settleSurvivor(g, rec, rec.place);
  }
}

// ---------- settlement upkeep: survey, plan, prosper ----------
function survey(g, s) {
  const vx = s.vx, sv = vx.survey, w = g.world, at = s.bell, c = VS.claims;
  const avoid = taken(vx);
  switch (sv.k++ % 5) {
    case 0: { if (sv.trees.length < 4) { const t = findTree(w, c, at, 26, 16); if (t && !sv.trees.some(q => q.join() === t.join())) sv.trees.push(t); } break; }
    case 1: { if (!vx.quarry || sv.rocks.length < 2) { const r = findRock(w, c, at, 26, 14, Math.random, avoid); if (r) { sv.rocks.push(r); vx.quarry ||= r; } } break; }
    case 2: sv.fieldWork = countFieldWork((x, y, z) => w.get(x, y, z), vx.fields); break;
    case 3: { const spots = lampSpots(s); const d = darkSpot((x, y, z) => w.get(x, y, z), spots); sv.dark = d ? [d] : []; break; }
    case 4: { sv.damaged = []; for (const j of vx.jobs) if (j.done && j.kind === 'house') { sv.damaged.push(...damaged(j, w, c, 2, (g.ticks / 7) | 0)); if (sv.damaged.length > 3) break; } break; }
  }
  // a quarry pit where the land shows no stone: dig at a free spot near the edge
  if (!vx.quarry && sv.k > 15) { const q = findSite((x, y, z) => w.get(x, y, z), at, 3, { taken: avoid, claims: c, world: w, ticks: g.ticks, r0: 16, r1: 30, seed: 5 }); if (q) vx.quarry = [q.x, q.y, q.z]; }
}
function lampSpots(s) {
  const b = s.bell, out = [[b[0] + 2, b[1], b[2] + 2], [b[0] - 2, b[1], b[2] - 2]];
  for (const j of s.vx.jobs) if (j.done && j.door) out.push([j.door[0], j.door[1], j.door[2]]);
  return out.slice(0, 16);
}
function biomeAt(g, x, z) { try { return g.gen?.column?.(x, z)?.biome || 'plains'; } catch (e) { return 'plains'; } }
// what to build next: a well and a bell when the hamlet is founded, a house when folk sleep without a bed or
// the place thrives, fields as the folk grow, a path from each new door to the plaza
function planNext(g, s) {
  const vx = s.vx, w = g.world, get = (x, y, z) => w.get(x, y, z), ad = adults(s).length;
  if (vx.econ) { if (s.dormant && (vx.dorm?.stage ?? 0) >= 3) { vx.econ.state = 'rebuilding'; } return; }   // a town's building is its economy's (townRepair)
  if (s.dormant) { if ((vx.dorm?.stage ?? 0) >= 3) planRepair(g, s); return; }   // a dormant village rebuilds its own houses first
  if (vx.kind === 'hamlet' && !vx.founded && ad >= HAMLET_AT) {
    vx.founded = true;
    const [bx, by, bz] = s.bell, gy = groundAt(get, bx, bz, by + 8);
    if (gy > -Infinity && w.get(bx, gy + 1, bz) === 0 && B.hearth_bell !== undefined) { VS.claims.mark(bx, gy + 1, bz); w.set(bx, gy + 1, bz, B.hearth_bell); s.bell = [bx, gy + 1, bz]; }
    const wx = bx + 3, wy = groundAt(get, wx, bz, by + 8);
    if (wy > -Infinity) { const params = { x: wx, z: bz, y: wy, biome: biomeAt(g, wx, bz), seed: g.seed | 0 }; vx.jobs.push(makeJob('well:' + s.id, 'well', planWell(params), get, { lazy: true, params })); }
    if (!vx.camp) camp(g, s, null);
    const cf = vx.camp?.fire;
    if (cf && w.get(cf[0], cf[1] + 1, cf[2]) === 0 && B.cooking_pot !== undefined) { setOwn(g, cf[0], cf[1] + 1, cf[2], B.cooking_pot); g.blockEntity?.(cf[0], cf[1] + 1, cf[2], 'kitchen_pot'); vx.pots.push([cf[0], cf[1] + 1, cf[2]]); }
    // roads: to your home, and to every settlement within reach
    if (vx.home) vx.roads.push(road(s.bell, vx.home, true));
    for (const o of settlements()) if (o !== s && dist2(o.bell, s.bell[0], s.bell[2]) < 240 && !o.vx?.roads?.some(r => r.to.join() === s.bell.join())) vx.roads.push(road(s.bell, o.bell, false));
    reportLight(g, LIGHT.founded, s.bell, 'founded');
    g.events?.emit?.('folk', 'founded', s.id);
  }
  if (vx.kind === 'hamlet' && !vx.founded) return;
  // fields: one per three folk (at most six), near the plaza
  if (vx.fields.length < Math.min(6, 1 + Math.floor(ad / 3))) {
    for (let k = 0; k < 6; k++) {
      const a = k * 1.047 + vx.fields.length, r = 9 + vx.fields.length * 3, x = Math.round(s.bell[0] + Math.cos(a) * r), z = Math.round(s.bell[2] + Math.sin(a) * r);
      const y = groundAt(get, x, z, s.bell[1] + 8);
      if (y === -Infinity || taken(vx).some(t => x + 3 >= t.x0 && x - 3 <= t.x1 && z + 3 >= t.z0 && z - 3 <= t.z1)) continue;
      if (VS.claims.claimed(w, x, z, 4, g.ticks) || !fieldSiteOk(w, VS.claims, x, y, z)) continue;
      vx.fields.push({ x, y, z }); break;
    }
  }
  const open = vx.jobs.filter(j => !j.done && j.kind === 'house');
  if (open.length >= 1 + Math.floor(ad / 5)) return;
  const homeless = adults(s).filter(v => !v.bed || v.bedroll).length, beds = freeBeds(s);
  const houses = vx.jobs.filter(j => j.kind === 'house').length;
  const thrive = vx.prosperity > 0.55 && s.food >= 20 && alive(s).length < 16 && houses < 10 && beds === 0;
  if (!((homeless > 0 && beds === 0) || thrive) || g.ticks < vx.nextJob) return;
  const role = houseRole(vx.prosperity, houses);       // bigger houses as the place thrives (realm.js)
  const so = { taken: taken(vx).concat([{ x0: s.bell[0] - 4, z0: s.bell[2] - 4, x1: s.bell[0] + 4, z1: s.bell[2] + 4 }]), claims: VS.claims, world: w, ticks: g.ticks, r0: 10, r1: 36, seed: houses * 7 + (g.seed | 0), from: vx.siteAt || 0, tries: 10 };
  const site = findSite(get, s.bell, FOOT[role], so);
  vx.siteAt = so.next;                                  // a few candidates per look, the next look goes on from there
  if (!site) { if (!so.next) vx.nextJob = g.ticks + 1200; else vx.duePlan = g.ticks + 20; return; }
  vx.nextJob = g.ticks + 1200; vx.siteAt = 0;
  const params = { x: site.x, z: site.z, y: site.y, biome: biomeAt(g, site.x, site.z), seed: (g.seed | 0) + houses * 101, role, door: site.door, pal: palettePick(vx.prosperity) };
  vx.jobs.push(makeJob(`house:${s.id}:${houses}`, 'house', planHouse({ ...params, get }), get, { lazy: true, params }));
}
function pathJob(g, s, job) {
  const w = g.world, get = (x, y, z) => w.get(x, y, z), steps = [];
  const [x0, , z0] = job.door, [x1, , z1] = s.bell, n = Math.max(Math.abs(x1 - x0), Math.abs(z1 - z0));
  for (let i = 1; i < n - 1; i++) {
    const x = Math.round(x0 + (x1 - x0) * i / n), z = Math.round(z0 + (z1 - z0) * i / n), y = groundAt(get, x, z, s.bell[1] + 8);
    if (y === -Infinity) continue;
    if (/^(grass|dirt|snowy_grass|coarse_dirt)$/.test(BLOCKS[get(x, y, z)]?.name || '') && !BLOCKS[get(x, y + 1, z)]?.solid) steps.push([x, y, z, B.trodden_path ?? B.gravel]);
  }
  return { id: 'path:' + job.id, kind: 'path', box: null, y: s.bell[1], steps, i: 0, ap: 0, placed: 0, skipped: 0, scaffold: [], done: false, door: null, beds: 0 };
}
function upkeep(g, s) {
  const vx = vxOf(s, g.ticks), get = (x, y, z) => g.world.get(x, y, z);
  // a house plan being rasterised: a few columns in what is left of the tick's budget (planned again after a load)
  for (const j of vx.jobs) if (j.planning) {
    if (!isPlanning(j)) { if (!j.params) { j.planning = false; j.done = true; continue; } const pl = j.kind === 'repair' ? restoredPiece(g, j.params) : j.kind === 'well' ? planWell(j.params) : planHouse({ ...j.params, get }); if (!pl) { j.planning = false; j.done = true; continue; } beginSteps(j, pl, get); }
    stepSome(j, get, Math.max(0.03, Math.min(0.08, BUDGET_MS - spent()))); break;   // a slice, not the whole remainder
  }
  if (spent() > BUDGET_MS) return;           // the rest can wait for a quieter tick
  if (g.ticks >= (vx.dueSurvey || 0)) { vx.dueSurvey = g.ticks + 40; survey(g, s); }
  if (g.ticks >= (vx.duePlan || 0)) { vx.duePlan = g.ticks + 200; planNext(g, s); }
  if (g.ticks >= (vx.dueField || 0)) {
    vx.dueField = g.ticks + 1200;
    vx.field = fieldAt(g, s.bell[0] + 0.5, s.bell[1] + 1, s.bell[2] + 0.5);
    if (vx.home) vx.homeField = fieldAt(g, vx.home[0] + 0.5, vx.home[1] + 1, vx.home[2] + 0.5);
    if (!vx.econ) vx.prosperity = prosperity(s, vx.field);   // a town's comes from its economy (townHourly)
  }
  if (vx.econ && g.ticks >= (vx.dueTown || 0)) { vx.dueTown = g.ticks + 100; townLive(g, s); }
  if (s.dormant && vx.dorm && g.ticks >= (vx.dueWake || 0)) { vx.dueWake = g.ticks + 15; assess(g, s); }   // a layer of the wake scan each time
  if (g.ticks >= (vx.dueRealm || 0)) { vx.dueRealm = g.ticks + 1200; realmTick(g, s); if (!s.dormant && wantsDaughter(s, g.ticks)) daughter(g, s); }
  if (g.ticks >= (vx.dueStore || 0)) { vx.dueStore = g.ticks + 40; const ch = storeChests(g, s); if (ch) syncStore(vx, s, ch); }
  if (g.ticks >= (vx.dueRoad || 0)) { vx.dueRoad = g.ticks + 20; for (const r of vx.roads) if (!r.done) { layRoad(g, r); break; } }
  if (g.ticks >= (vx.dueCamp || 0)) { vx.dueCamp = g.ticks + 400; leaveBedrolls(g, s); }
  // steps paid for while far away go in now, a few per tick, so the hamlet is seen to have grown
  for (const j of vx.jobs) if (pending(j) > 0) { advance(j, g.world, VS.claims, vx.stock, 24); break; }
  // finished houses: their hearths and a path to the plaza
  for (const j of vx.jobs) if (j.done && !j.after) {
    j.after = true;
    if (j.kind === 'house') {
      for (const [x, y, z, b] of j.steps) if (potKind(b)) vx.pots.push([x, y, z]); else if (isHearth(b)) vx.hearths.push([x, y, z]); else if (isChest(b)) vx.stores.push([x, y, z]);
      if (j.door) vx.jobs.push(pathJob(g, s, j));
      g.events?.emit?.('folk', 'built', s.id, j.id);
    }
  }
  if (vx.jobs.length > 40) vx.jobs = vx.jobs.filter(j => !j.done || j.kind === 'house');
}

// ---------- store chests, the camp, roads ----------
const CROP_ITEM = { wheat: 'wheat', carrots: 'carrot', potatoes: 'potato', beetroots: 'beetroot' };
function setOwn(g, x, y, z, b) { VS.claims.mark(x, y, z); g.world.set(x, y, z, b); }
// the item lists of the store chests that still stand (their own, or inside a house they built); null without
// block entities (a bare test world): the ledger then stays abstract
function storeChests(g, s) {
  if (!g.blockEntity) return null;
  const vx = s.vx, w = g.world, boxes = vx.jobs.filter(j => j.done && j.kind === 'house').map(j => j.box);
  vx.stores = vx.stores.filter(p => { const id = w.get(...p); return id < 0 || (isChest(id) && storeAllowed(p, VS.claims.mine(...p), boxes)); });
  const out = [];
  for (const p of vx.stores) if (w.get(...p) > 0) { const be = g.blockEntity(p[0], p[1], p[2], 'chest'); if (be?.items) out.push(be.items); }
  return out.length ? out : null;
}
// before a hamlet: the survivors' camp, a fire with a pot-to-be, a chest and a bedroll each around it
const BEDROLL = () => B.brown_carpet ?? B.white_carpet;
function camp(g, s, v) {
  const vx = s.vx, w = g.world, get = (x, y, z) => w.get(x, y, z), [bx, by, bz] = s.bell;
  const spot = (dx, dz) => { const x = bx + dx, z = bz + dz, y = groundAt(get, x, z, by + 8); return y > -Infinity && w.get(x, y + 1, z) === 0 && !VS.claims.player(w, x, y + 1, z) && BLOCKS[w.get(x, y, z)]?.solid ? [x, y + 1, z] : null; };
  if (!vx.camp) {
    vx.camp = { fire: null, rolls: [] };
    const f = spot(-3, 0); if (f && B.campfire !== undefined) { setOwn(g, ...f, B.campfire); vx.camp.fire = f; vx.hearths.push(f); }
    const c = spot(-3, 2); if (c) { setOwn(g, ...c, B.chest); g.blockEntity?.(c[0], c[1], c[2], 'chest'); vx.stores.push(c); }
  }
  if (!v || v.bed) return;
  const ring = [[-5, -1], [-1, -1], [-5, 1], [-1, 1], [-3, -2], [-5, 3], [-1, 3], [-6, 0]];
  for (const [dx, dz] of ring) {
    const r = spot(dx, dz); if (!r || vx.camp.rolls.some(q => q.join() === r.join())) continue;
    setOwn(g, ...r, BEDROLL()); vx.camp.rolls.push(r); v.bed = r; v.bedroll = true; return;
  }
}
// a bedroll is given up for a real bed as soon as one is free, and taken off the ground
function leaveBedrolls(g, s) {
  const vx = s.vx; if (!vx.camp) return;
  for (const v of s.folk) if (v.alive && v.bedroll && freeBeds(s) > 0) {
    const r = v.bed; v.bed = null; v.bedroll = false;
    if (r && g.world.get(...r) === BEDROLL() && VS.claims.mine(...r)) setOwn(g, ...r, 0);
    vx.camp.rolls = vx.camp.rolls.filter(q => !r || q.join() !== r.join());
  }
}
// a road: a trodden path along a gently bending line, laid a few cells at a time where the land is loaded;
// toward your home it stops short of your builds
export function road(from, to, home) { return { from: from.slice(), to: to.slice(), k: 4, n: Math.ceil(dist2(to, from[0], from[2])), home, done: false, laid: 0 }; }
function layRoad(g, r) {
  const w = g.world, get = (x, y, z) => w.get(x, y, z), PATH = B.trodden_path ?? B.gravel;
  for (let c = 0; c < 3 && !r.done; c++) {
    if (r.k >= r.n - 3) { r.done = true; break; }
    const t = r.k / r.n, bend = Math.sin(t * Math.PI) * Math.sin(r.n * 0.37) * Math.min(6, r.n / 10);
    const dx = r.to[0] - r.from[0], dz = r.to[2] - r.from[2], L = hyp(dx, dz) || 1;
    const x = Math.round(r.from[0] + dx * t - dz / L * bend), z = Math.round(r.from[2] + dz * t + dx / L * bend);
    const y = groundAt(get, x, z, Math.max(r.from[1], r.to[1]) + 16);
    if (y === -Infinity) return;                         // not loaded: the road waits here
    if (r.home && VS.claims.touches(w, x - 2, y - 1, z - 2, x + 2, y + 3, z + 2)) { r.done = true; break; }   // at your door it ends
    r.k++;
    const top = w.get(x, y, z), up = w.get(x, y + 1, z);
    if (!/^(grass|dirt|snowy_grass|coarse_dirt|podzol)$/.test(BLOCKS[top]?.name || '') || !VS.claims.free(w, x, y, z)) continue;
    if (up > 0 && (BLOCKS[up]?.solid || !VS.claims.free(w, x, y + 1, z))) continue;
    if (up > 0) setOwn(g, x, y + 1, z, 0);              // a tuft of grass in the way
    setOwn(g, x, y, z, PATH); r.laid++;
  }
}

// ---------- players (one in single player, every session on the server) ----------
export function playersOf(g) {
  if (g.sessions?.size) { const out = []; for (const ss of g.sessions) if (ss.player && (ss.dim ?? 0) === 0) out.push(ss.player); if (out.length) return out; }
  return g.player ? [g.player] : [];
}
const pkey = g => pidOf(g) ?? 'p';                       // realm and credit key: the session key, or 'p' alone
function nearestPlayer(g, x, z) { let best = null; for (const p of playersOf(g)) { const d = hyp(p.pos.x - x, p.pos.z - z); if (!best || d < best.d) best = { p, d }; } return best; }

// ---------- dormant villages (revive.js) ----------
// the wake rule's five needs, and the monsters cleared for a ruin that fell to siege or battle
export function wakeLacks(fate, id) { const extra = lacksFor(fate, id).includes('defence') ? ['defence'] : []; return WAKE_NEEDS.concat(extra); }
export function dormantSettlement(g, st, id = 'ruin:' + st.id) {
  if (S.settlements[id]) return S.settlements[id];
  const get = (x, y, z) => g.world.get(x, y, z);
  const y = st.y ?? groundAt(get, st.x, st.z, 200);
  const s = newSettlement(g, id, [st.x, (y > -Infinity ? y : 64) + 1, st.z], Math.min(48, st.r || 40), { dormant: true });
  const fate = st.plan?.story?.fate || st.fate || null;
  s.vx.founded = true; s.vx.stock = { wood: 2, stone: 4, craft: 0, raw: 0 }; s.food = 0;
  s.vx.dorm = { stage: 0, lacks: wakeLacks(fate, st.id), met: {}, kills: 0, rebuilt: 0, site: { type: st.type, kind: st.kind || st.type, id: st.id, x: st.x, z: st.z, y: st.y, r: st.r, biome: st.biome, living: false }, repairs: null, bell: null };
  for (let k = 0, n = hiddenCount(st.id); k < n; k++) {   // (a town's hidden survivors too)
    if (k >= 3) break; const v = makeFolk(Math.imul(st.id + k * 7919, 2654435761) >>> 0, null, id); v.hidden = true; v.n = freshNeeds(v.seed); v.n.safety = 0.1; s.folk.push(v); }
  return s;
}
// what the ruin lacks that players have now supplied
// one wake rule for the world (src/world/arc.js REVIVE / villageNeeds / lacks): a hearth bell, a bed, three lights,
// four crops or tilled plots and no blight near the centre; a besieged ruin also wants its monsters cleared.
// The arc's scan is spread here a layer a call (13 layers of 41 x 41), so it never costs a whole tick.
const NEED_KEYS = { bell: 'bell', bed: 'bed', light: 'light', food: 'food', 'cleansed ground': 'cleansed' };
export const WAKE_NEEDS = ['bell', 'bed', 'light', 'food', 'cleansed'];
function scanLayer(g, s) {
  const D = s.vx.dorm, at = s.bell, w = g.world, k = D.scanY ?? 0;
  if (k === 0) D.acc = { bell: null, beds: 0, light: 0, food: 0, blight: 0 };
  const n = villageNeeds((x, y, z) => w.get(x, y, z), b => BLOCKS[b]?.name, at[0], at[1] - 6 + k, at[2], 20, 0);
  const a = D.acc; a.bell ||= n.bell; a.beds += n.beds; a.light += n.light; a.food += n.food; a.blight += n.blight;
  D.scanY = (k + 1) % 13;
  if (D.scanY === 0) { D.needs = a; return true; }
  return false;
}
function assess(g, s) {
  const vx = s.vx, D = vx.dorm, at = s.bell;
  if (!scanLayer(g, s) && D.needs) return;                // a full look every 13 calls
  // food thrown down near the well or the bell is taken in (a gesture, no screen) and counts as food brought
  for (const d of g.entities.drops || []) if (d.n > 0 && hyp(d.pos.x - at[0], d.pos.z - at[2]) < 7) { const f = foodWorth(d.id); if (f) { s.food = Math.min(64, s.food + f * d.n); d.n = 0; } }
  const n = D.needs || { beds: 0, light: 0, food: 0, blight: 0 };
  const missing = arcLacks({ ...n, food: n.food + Math.floor((s.food || 0) / 3) }).map(k => NEED_KEYS[k] || k);
  const hostile = (g.entities.list || []).some(o => o.def?.hostile && !o.dead && hyp(o.pos.x - at[0], o.pos.z - at[2]) < 20);
  const guard = (s.golem && (g.entities.list || []).some(o => o.id === s.golem && !o.dead)) || s.folk.some(v => v.alive && !v.hidden && isGuard(v));
  D.met = Object.fromEntries(WAKE_NEEDS.map(k => [k, !missing.includes(k)]));
  if (D.met.cleansed && shadowAt(g, at[0], at[2]) >= 0.5) D.met.cleansed = false;      // deep in a shadow front it is not clean
  D.met.defence = !hostile && (D.kills >= 2 || guard);
  if (n.bell) D.bell = n.bell;
  const done = vx.jobs.filter(j => j.kind === 'repair'), rebuilt = D.repairs?.length ? done.filter(j => j.done).length / D.repairs.length : 0;
  D.rebuilt = rebuilt;
  let want = stageFor(wakeScore(D.met, D.lacks, vx.trades), rebuilt), was = D.stage;
  if (want >= 2 && !wakeOpen(g)) want = 1;               // the world has not begun to stir: they only stir
  D.stage = nextStage(was, alive(s).length ? want : Math.min(want, 1));   // with nobody here it stirs at most
  if (D.stage !== was) onStage(g, s, was, D.stage);
}
function onStage(g, s, was, now) {
  const vx = s.vx, D = vx.dorm, at = s.bell, up = now > was;
  g.particles?.burst?.(at[0] + 0.5, at[1] + 2, at[2] + 0.5, up ? 0xffc070 : 0x606060, up ? 24 : 10, 0.15);
  if (now >= 2 && !D.woken) { D.woken = true; reportLight(g, LIGHT.wake, at, 'wake'); const a = g.arc; if (a?.revived && D.site) a.revived[D.site.id] = a.hours ?? 0; g.events?.emit?.('folk', 'revived', s.id); }   // the arc's 'revived', once
  if (up) { g.audio?.play?.('chapter'); const q = nearestPlayer(g, at[0], at[2]); if (q && q.d < NEAR) vx.realm[q.p._session?.key ?? q.p._session?.name ?? q.p.pid ?? 'p'] = true; }
  for (const v of s.folk) { if (now >= 1) v.hidden = false; v.fearful = now === 1; if (now === 0 && was > 0 && v.alive) v.hidden = true; }
  if (vx.econ && now >= 2 && vx.econ.state === 'fallen') { vx.econ.state = 'rebuilding'; vx.econ.pop = Math.max(2, alive(s).length); s.dormant = false; }   // a fallen town wakes into rebuilding
  if (now >= 4) { s.dormant = false; vx.kind = vx.econ ? 'town' : 'revived'; vx.founded = true; addRoads(s); }
  if (now >= 2 && !vx.roadsAt) addRoads(s);
  g.events?.emit?.('folk', 'stage', s.id, STAGES[now]);
}
function addRoads(s) {
  const vx = s.vx; vx.roadsAt = 1;
  const home = settlements().find(o => o.vx?.home);
  if (home?.vx.home && dist2(home.vx.home, s.bell[0], s.bell[2]) < 300 && !vx.roads.some(r => r.home)) vx.roads.push(road(s.bell, home.vx.home, true));
  for (const o of settlements()) if (o !== s && !o.dormant && dist2(o.bell, s.bell[0], s.bell[2]) < 240 && !vx.roads.some(r => r.to.join() === o.bell.join()) && !o.vx?.roads?.some(r => r.to.join() === s.bell.join())) vx.roads.push(road(s.bell, o.bell, false));
}
// the village as it stood: the same structgen plan with every house restored (village.js site.restore)
const RESTORED = new Map();
function restoredPlan(g, site) {
  let p = RESTORED.get(site.id); if (p) return p;
  const T = g.gen?.st?.T || (g.gen?.col ? worldTerrain(g.gen) : null); if (!T) return null;
  try { p = planVillage({ ...site, restore: true }, T, g.gen?.st?.seed ?? g.gen?.seed ?? g.seed); } catch (e) { return null; }
  RESTORED.set(site.id, p); if (RESTORED.size > 8) RESTORED.delete(RESTORED.keys().next().value);
  return p;
}
function restoredPiece(g, { site, i, town }) {
  const plan = town ? townRestored(g, site) : restoredPlan(g, site), pc = plan?.pieces?.[i]; if (!pc) return null;
  return { plan, box: { x0: pc.x0, z0: pc.z0, x1: pc.x1, z1: pc.z1, y: pc.y0 }, clip: { x0: pc.x0 - 1, z0: pc.z0 - 1, x1: pc.x1 + 1, z1: pc.z1 + 1 }, role: pc.tag };
}
const HOUSE_TAGS = /^(house|hut|cottage|longhouse|townhouse|farmhouse|smithy|tavern|granary|barn|shop|chapel)$/;
function planRepair(g, s) {
  const vx = s.vx, D = vx.dorm, get = (x, y, z) => g.world.get(x, y, z);
  if (!D.repairs) { const plan = restoredPlan(g, D.site); if (!plan) return; D.repairs = plan.pieces.map((p, i) => [p, i]).filter(([p]) => HOUSE_TAGS.test(p.tag) && p.x1 - p.x0 < 24 && p.z1 - p.z0 < 24).map(([, i]) => i); }
  if (vx.jobs.some(j => j.kind === 'repair' && !j.done)) return;
  const next = D.repairs.find(i => !vx.jobs.some(j => j.kind === 'repair' && j.params.i === i));
  if (next === undefined) return;
  const pl = restoredPiece(g, { site: D.site, i: next }); if (!pl) return;
  vx.jobs.push(makeJob(`repair:${s.id}:${next}`, 'repair', pl, get, { lazy: true, params: { site: D.site, i: next } }));
}
// ---------- towns and cities (towns.js, economy.js) ----------
export function townSettlement(g, st) {
  const id = 'town:' + st.id;
  if (S.settlements[id]) return S.settlements[id];
  const buildings = townBuildings(st), state = townState(st), bell = marketOf(st, buildings);
  const get = (x, y, z) => g.world.get(x, y, z);
  if (st.y === undefined && bell[1] === 64) { const y = groundAt(get, bell[0], bell[2], 200); if (y > -Infinity) bell[1] = y; }
  const site = { type: st.type, kind: st.kind || st.type, id: st.id, x: st.x, z: st.z, y: st.y, r: st.r, biome: st.biome, living: st.living, state };
  const s = state === 'fallen' ? dormantSettlement(g, st, id) : newSettlement(g, id, [bell[0], bell[1] + 1, bell[2]], Math.min(64, st.r || 48));
  s.abstract = true;
  Object.assign(s.vx, { kind: 'town', founded: true, townSite: site, econ: newEconomy(buildings, state, st.id) });
  if (s.vx.dorm) s.vx.dorm.site = site;
  return s;
}
// the town plan as its builders mean it to stand again: the town planner run with site.restore, used only when it
// keeps the same buildings in the same places (checked against the plan as generated)
function townRestored(g, site) {
  let p = RESTORED.get('t' + site.id); if (p !== undefined) return p;
  const T = g.gen?.st?.T, seed = g.gen?.st?.seed ?? g.seed, plan = PLANNERS[site.kind];
  p = null;
  if (T && plan) try {
    const a = plan({ ...site }, T, seed), b = plan({ ...site, restore: true }, T, seed);
    const sig = q => JSON.stringify(q.pieces.map(x => [x.tag, x.x0, x.z0, x.x1, x.z1]));
    if (sig(a) === sig(b)) p = b;
  } catch (e) { p = null; }
  RESTORED.set('t' + site.id, p);
  return p;
}
// near a rebuilding town: a building the builders have raised (economy) is put up in blocks, one at a time
function townRepair(g, s) {
  const vx = s.vx, E = vx.econ, get = (x, y, z) => g.world.get(x, y, z);
  if (vx.jobs.some(j => j.kind === 'repair' && !j.done)) return;
  const b = E.b.find(x => !x.ruined && !x.built && x.piece !== undefined && (E.state === 'rebuilding' || x.progress > 0)); if (!b) return;
  const plan = townRestored(g, vx.townSite); if (!plan) { b.built = true; return; }
  const pc = plan.pieces[b.piece]; if (!pc) { b.built = true; return; }
  b.built = true;
  vx.jobs.push(makeJob(`repair:${s.id}:${b.piece}`, 'repair', { plan, box: { x0: pc.x0, z0: pc.z0, x1: pc.x1, z1: pc.z1, y: pc.y0 }, clip: { x0: pc.x0 - 1, z0: pc.z0 - 1, x1: pc.x1 + 1, z1: pc.z1 + 1 }, role: pc.tag }, get, { lazy: true, params: { site: vx.townSite, i: b.piece, town: true } }));
}
function townLive(g, s) {
  const E = s.vx.econ; if (!E || E.state === 'fallen') return;
  const players = playersOf(g), near = (x, z) => Math.min(...players.map(p => hyp(p.pos.x - x, p.pos.z - z)));
  const gone = staffLive(s, E, near, s.id.length * 7919);
  for (const v of gone) { const e = folkEntity(v.fid); if (e && g.entities.list.includes(e)) g.entities.remove(e); }
  if (E.b.some(x => !x.ruined && !x.built && x.piece !== undefined && x.progress > 0)) townRepair(g, s);
}
function townHourly(g, s) {
  const vx = s.vx, E = vx.econ; if (!E) return;
  townHour(E, Math.floor(((g.time % 24000) + 24000) % 24000 / HOUR + 6) % 24);
  vx.prosperity = Math.min(1, E.prosperity + Math.min(0.25, vx.boost || 0));
  if (E.state === 'fallen' && !s.dormant && alive(s).length === 0 && E.pop === 0) { s.dormant = true; }
  // caravans: now and then the town sends what it can spare to a town that lacks it
  if (E.state !== 'fallen' && E.hours % CARAVAN.every === (s.bell[0] & 7)) {
    for (const o of settlements()) {
      if (o === s || !o.vx?.econ || o.vx.econ.state === 'fallen' || dist2(o.bell, s.bell[0], s.bell[2]) > 700) continue;
      const c = departCaravan(E, o.vx.econ, s, o, g.ticks, HOUR); if (!c) continue;
      VS.caravans.push(c);
      if (!vx.roads.some(r => r.to.join() === o.bell.join()) && !o.vx.roads?.some(r => r.to.join() === s.bell.join())) vx.roads.push(road(s.bell, o.bell, false));
      g.events?.emit?.('folk', 'caravan', s.id, o.id);
      break;
    }
  }
}
// caravans on the road: coarse when nobody watches, a trader with pack walking the road when a player is near
function tickCaravans(g) {
  for (const c of [...VS.caravans]) {
    const e0 = c.v && folkEntity(c.v.fid), e = e0 && !e0.dead && g.entities.list.includes(e0) ? e0 : null;
    if (e) c.prog = Math.max(c.prog, 1 - hyp(c.b[0] - e.pos.x, c.b[2] - e.pos.z) / Math.max(1, c.d));
    else c.prog = Math.max(c.prog, Math.min(1, (g.ticks - c.t0) / Math.max(1, c.eta - c.t0)));
    if (c.prog >= 0.98) {
      const A = S.settlements[c.from]?.vx?.econ, Bt = S.settlements[c.to]?.vx?.econ;
      arriveCaravan(A, Bt, c); VS.caravans = VS.caravans.filter(x => x !== c);
      if (e) g.entities.remove(e);
      g.events?.emit?.('folk', 'caravanIn', c.to, c.good, c.n);
      continue;
    }
    if (!e) {
      const at = caravanAt(c), q = nearestPlayer(g, at[0], at[2]);
      if (q && q.d < 72) {
        const y = groundAt((a, b2, c2) => g.world.get(a, b2, c2), at[0], at[2], q.p.pos.y + 24);
        if (y > -Infinity) {
          if (!c.v) { const seed = (Math.imul(c.t0 + c.n, 2654435761) ^ c.d) >>> 0; c.v = makeFolk(seed); c.v.wayfarer = true; c.v.caravan = c.id; c.v.offers = wayfarerOffers(seed); }
          try { spawnFolk(g, c.v, [at[0], y, at[2]]); } catch (err) { /* headless */ }
        }
      }
    }
  }
}

// ---------- the realm (realm.js) ----------
function train(s, v) {
  const t = apprenticeTier(s.vx?.prosperity || 0);
  if (t > 0 && !isLocked(v) && !v.trained) { v.trained = true; v.xp = Math.max(v.xp || 0, TIER_XP[t]); villagerLevel(v); }
}
export function realmOf(key) { return settlements().filter(s => s.vx?.realm?.[key]); }
function realmTick(g, s) {
  const vx = s.vx, p = vx.prosperity || 0, ad = adults(s).filter(v => !v.hidden);
  vx.gear = gearOf(p); vx.tier = tierOf(p);
  // guards: the strongest few keep watch (the trades that fight first)
  const n = guards(p, ad.filter(v => !v.simple).length);
  const order = ad.filter(v => !v.simple).sort((a, b) => (isGuard(b) ? 1 : 0) - (isGuard(a) ? 1 : 0) || a.fid - b.fid);
  order.forEach((v, i) => { v.guard = i < n; });
  // room for more trades: a station of a trade the place lacks, by the plaza
  if (!s.dormant && s.stations.length < tradeSlots(p) && ad.some(v => !v.prof && !v.simple && !v.work) && canPay(vx.stock, 'craft')) {
    const have = new Set(s.stations.map(q => q.prof)), name = Object.keys(WORKSTATIONS).find(nm => !nm.endsWith('_lit') && B[nm] !== undefined && !have.has(WORKSTATIONS[nm]));
    const k = s.stations.length, a = k * 0.9 + 0.4, x = Math.round(s.bell[0] + Math.cos(a) * 6), z = Math.round(s.bell[2] + Math.sin(a) * 6);
    const y = groundAt((a2, b2, c2) => g.world.get(a2, b2, c2), x, z, s.bell[1] + 6);
    if (name && y > -Infinity && g.world.get(x, y + 1, z) === 0 && !VS.claims.player(g.world, x, y + 1, z)) { pay(vx.stock, 'craft'); setOwn(g, x, y + 1, z, B[name]); }
  }
}
function daughter(g, s) {
  const vx = s.vx, get = (x, y, z) => g.world.get(x, y, z);
  const so = { taken: settlements().map(o => ({ x0: o.bell[0] - 30, z0: o.bell[2] - 30, x1: o.bell[0] + 30, z1: o.bell[2] + 30 })), claims: VS.claims, world: g.world, ticks: g.ticks, r0: DAUGHTER.min, r1: DAUGHTER.max, seed: s.folk.length, from: vx.dAt || 0, tries: 12, pad: 0 };
  const site = findSite(get, s.bell, 9, so); vx.dAt = so.next;
  if (!site) { if (!so.next) vx.daughterAt = g.ticks - DAUGHTER.gap + 6000; return null; }
  const d = newSettlement(g, `ham:${site.x},${site.y + 1},${site.z}`, [site.x, site.y + 1, site.z], 44);
  d.vx.founded = false; d.vx.parent = s.id; d.vx.realm = { ...vx.realm };
  const go = adults(s).filter(v => !v.guard && !v.simple && !isLocked(v)).slice(0, DAUGHTER.folk);
  for (const v of go) { s.folk = s.folk.filter(o => o !== v); v.sid = d.id; v.bed = null; v.work = null; v.want = null; v.act = null; d.folk.push(v); camp(g, d, v); }
  for (const m of ['wood', 'stone']) { const k = Math.floor((vx.stock[m] || 0) / 4); vx.stock[m] -= k; d.vx.stock[m] += k; }
  vx.daughterAt = g.ticks; vx.roads.push(road(s.bell, d.bell, false));
  reportLight(g, LIGHT.founded, d.bell, 'daughter');
  g.events?.emit?.('folk', 'daughter', s.id, d.id);
  return d;
}
// ---------- neglect and shadow ----------
function shadowHour(g, s, near) {
  const vx = s.vx, sh = shadowAt(g, s.bell[0], s.bell[2]); if (sh <= 0) return;
  const key = Object.keys(vx.realm || {})[0], strength = key ? (VS.realm[key] || 0) : 0;
  const res = resistance(vx.prosperity || 0, adults(s).length, strength);
  const d = declineHour(sh, res); if (!d) return;
  if (near && g.raids?.start && !s.dormant && g.ticks - (vx.raidAt ?? -1e9) > 2 * 24000) { vx.raidAt = g.ticks; g.raids.start(s, 1); return; }
  s.food = Math.max(0, (s.food || 0) - d.food);
  for (const m of ['wood', 'stone', 'raw']) vx.stock[m] = Math.floor((vx.stock[m] || 0) * (1 - d.stock));
  vx.boost = Math.max(0, (vx.boost || 0) - 0.02); vx.decline = (vx.decline || 0) + 1;
  if (d.leave && vx.decline % 6 === 0) { const v = alive(s).filter(o => !o.baby).pop() || alive(s).pop(); if (v) { v.alive = false; v.left = true; g.events?.emit?.('folk', 'left', s.id); } }
  if (!alive(s).length && (vx.kind === 'revived' || vx.dorm)) { s.dormant = true; vx.dorm ||= { stage: 0, lacks: lacksFor(null, s.id.length), met: {}, kills: 0, rebuilt: 0, site: null, repairs: null }; vx.dorm.stage = 0; vx.kind = 'ruin'; }
}

// ---------- the autonomous folk ----------
const base = AI.folk;
function threatNear(E, e) { const t = nearestMob(E, e, 12, o => o.def.hostile && !o.dead); return t; }
function ctxFor(g, s, v, e, E) {
  const vx = s.vx, sv = vx.survey, inv = v.inv || (v.inv = { wood: 0, stone: 0, raw: 0 });
  const job = vx.jobs.find(j => !j.done && j.ap < j.steps.length);
  const t = e.vai?.threat;
  const m = job ? nextMat(job) : undefined, lack = job ? needOf(job, vx.stock) : null;
  return {
    time: g.time, threat: t ? Math.max(0, 1 - t.d / 12) : 0, inside: false, dusk: ((g.time % 24000) > 10500 && (g.time % 24000) < 13500) || g.daylight < 0.35,
    food: s.food, wood: vx.stock.wood, stone: vx.stock.stone, build: job && canPay(vx.stock, m ?? null) ? job : null, buildNeeds: lack, carry: !!lack && (inv[lack] || 0) >= 2,
    fields: sv.fieldWork, trees: sv.trees.length, rocks: sv.rocks.length + (vx.quarry ? 1 : 0), dark: sv.dark.length, torches: vx.stock.wood >= 1,
    damaged: sv.damaged.length, pot: vx.pots.length + vx.hearths.length > 0, raw: vx.stock.raw + (vx.potReady ? 3 : 0), full: (inv.wood + inv.stone + inv.raw) / 24, others: e.vai?.others || 0,
  };
}
// a goal for an action (a block to walk to) and its arrival distance
function goalFor(g, s, v, act) {
  const vx = s.vx, sv = vx.survey, store = vx.stores[0] || vx.pots[0] || vx.hearths[0] || s.bell;
  switch (act.name) {
    case 'sleep': case 'shelter': return [v.bed || s.bell, 1.4];
    case 'eat': case 'haul': return [store, 2];
    case 'work': return v.work ? [v.work, 1.9] : null;
    case 'farm': { for (const f of vx.fields) { const t = fieldTask((x, y, z) => g.world.get(x, y, z), f); if (t) { act.t = t; act.f = vx.fields.indexOf(f); return [t.at, 2.2]; } } return null; }
    case 'chop': { const t = sv.trees.shift(); if (!t) return null; act.at = t; return [t, 2.4]; }
    case 'mine': { const r = sv.rocks.shift() || vx.quarry; if (!r) return null; act.at = r; return [r, 2.6]; }
    case 'build': { const j = vx.jobs.find(j => !j.done && j.ap < j.steps.length); if (!j) return null; act.job = j.id; const st = j.steps[j.ap]; return [[st[0], st[1], st[2]], j.kind === 'house' ? 6 : 3]; }
    case 'cook': { const at = vx.pots[0] || vx.hearths[0]; return at ? [at, 2] : null; }
    case 'repair': { const d = sv.damaged.shift(); if (!d) return null; act.step = d; return [[d[0], d[1], d[2]], 3]; }
    case 'light': { const d = sv.dark.shift(); if (!d) return null; act.at = d; return [d, 2]; }
    case 'socialize': case 'trade_folk': return [s.bell, 3 + (v.fid % 3)];
    case 'gift': return act.to ? [act.to, 2.2] : null;
    default: return null;
  }
}
function doAct(g, s, v, e, act, c) {
  const w = g.world, vx = s.vx, inv = v.inv, P = g.particles;
  const swing = () => { e.attackAnim = 6; };
  switch (act.name) {
    case 'sleep': if (v.bed) { e.mesh && (e.mesh.rotation.x = -Math.PI / 2); e.vel.x *= 0.5; e.vel.z *= 0.5; } return 'stay';
    case 'shelter': return 'stay';
    case 'eat': if (s.food >= 1) { s.food -= 1; v.n.food = Math.min(1, v.n.food + 0.45); P?.burst(e.pos.x, e.pos.y + 1.6, e.pos.z, 0xd8a060, 5, 0.06); } return 'done';
    case 'haul': {
      // crops go into a store chest as what they are (the pot needs carrots, not 'raw'); the ledger folds the rest in
      const ch = storeChests(g, s);
      if (ch && inv.crops) for (const [name, n] of Object.entries(inv.crops)) { if (!n || B[name] === undefined) continue; const put = n - putItem(ch, B[name], n); if (vx.last$) vx.last$.raw += put; vx.stock.raw += put; inv.raw -= put; inv.crops[name] -= put; }
      vx.stock.wood += inv.wood; vx.stock.stone += inv.stone; vx.stock.raw += Math.max(0, inv.raw); inv.wood = inv.stone = inv.raw = 0; inv.crops = {}; g.audio?.play?.('click'); return 'done';
    }
    case 'work': {
      if (v.want && takeJob(v)) { dress(e, v.prof); e.gearKey = null; train(s, v); P?.burst(e.pos.x, e.pos.y + 2.1, e.pos.z, 0x4af0a0, 10, 0.1); g.events?.emit?.('folk', 'job', v); }
      const day = Math.floor(g.ticks / 24000);
      if (v.prof && restockDue(v, g.time, day) && needsRestock(v)) { restock(v); restocked(s, v); P?.burst(e.pos.x, e.pos.y + 2.1, e.pos.z, 0x4af0a0, 6, 0.1); }
      if (v.prof === 'farmer' && v.fed !== day) { v.fed = day; s.food = Math.min(48, s.food + 3); }
      return 'stay';
    }
    case 'farm': { if (wait(act, g, 30)) return 'busy'; swing(); const f = vx.fields[act.f]; if (f && act.t) { const r = doField(w, VS.claims, f, act.t, v.fid); inv.raw += r.raw; if (r.raw && act.t.crop) { const k = CROP_ITEM[act.t.crop]; (inv.crops ||= {})[k] = (inv.crops[k] || 0) + r.raw; } if (r.food) s.food = Math.min(64, s.food + r.food); } return 'done'; }
    case 'chop': { if (wait(act, g, 50)) return 'busy'; swing(); inv.wood += fellTree(w, VS.claims, act.at); return 'done'; }
    case 'mine': { if (wait(act, g, 30)) return 'busy'; swing(); const k = quarry(w, VS.claims, act.at); if (k > 0) inv.stone += k + 1; if (k < 0 && vx.quarry === act.at) vx.quarry = null; return (act.n = (act.n || 0) + 1) < 4 && k >= 0 ? (act.w0 = undefined, 'busy') : 'done'; }
    case 'build': {
      const j = vx.jobs.find(x => x.id === act.job); if (!j || j.done) return 'done';
      if (wait(act, g, 10)) return 'busy';
      act.w0 = undefined; swing();
      const k = advance(j, w, VS.claims, vx.stock, 1);
      if (!k && !j.done) { const m = nextMat(j); if (!canPay(vx.stock, m ?? null)) return 'done'; }
      const st = j.steps[Math.min(j.ap, j.steps.length - 1)];
      return st && hyp(st[0] + 0.5 - e.pos.x, st[2] + 0.5 - e.pos.z) > 9 ? 'done' : j.done ? 'done' : 'busy';
    }
    case 'cook': {
      if (wait(act, g, 40)) return 'busy';
      const pk = vx.pots[0] && potKind(w.get(...vx.pots[0])), ch = storeChests(g, s);
      if (pk && g.blockEntity && ch) {                    // the kitchen pot, by its own recipes
        const be = g.blockEntity(...vx.pots[0], 'kitchen_pot');
        const r = tendPot(be, pk, ch, { water: true, ticks: g.ticks, makeBowls: () => vx.stock.wood >= 1 && (vx.stock.wood--, true) });
        vx.potReady = !!(be.cooked || be.slots[10]);
        if (r.filled || r.served) P?.burst(e.pos.x, e.pos.y + 1.8, e.pos.z, 0xc0c0c0, 8, 0.05);
        syncStore(vx, s, ch);
        return 'done';
      }
      if (vx.stock.raw >= COOK_RAW) { vx.stock.raw -= COOK_RAW; s.food = Math.min(64, s.food + COOK_FOOD); P?.burst(e.pos.x, e.pos.y + 1.8, e.pos.z, 0xc0c0c0, 8, 0.05); } return 'done'; }
    case 'repair': { const [x, y, z, b] = act.step; if (w.get(x, y, z) === 0 && !VS.claims.player(w, x, y, z) && pay(vx.stock, matOfStep(b))) { VS.claims.mark(x, y, z); w.set(x, y, z, b); swing(); } return 'done'; }
    case 'light': { const [x, y, z] = act.at; if (w.get(x, y, z) === 0 && !VS.claims.player(w, x, y, z) && vx.stock.wood >= 1 && vx.lights < 24) { vx.stock.wood--; vx.lights++; VS.claims.mark(x, y, z); w.set(x, y, z, B.torch); swing(); } return 'done'; }
    case 'trade_folk': {
      // a swap at the bell: what one carries most of for what the other carries most of
      const o = e.vai?.peer?.folk; if (!o || !o.inv) return 'stay';
      const mine = Object.keys(inv).sort((a, b) => inv[b] - inv[a])[0], theirs = Object.keys(o.inv).sort((a, b) => o.inv[b] - o.inv[a])[0];
      if (mine !== theirs && inv[mine] > 0 && o.inv[theirs] > 0) { inv[mine]--; o.inv[mine] = (o.inv[mine] || 0) + 1; o.inv[theirs]--; inv[theirs]++; v.n.company = Math.min(1, v.n.company + 0.2); o.n && (o.n.company = Math.min(1, o.n.company + 0.2)); P?.burst(e.pos.x, e.pos.y + 2.1, e.pos.z, 0x4af0a0, 4, 0.05); }
      return 'done';
    }
    case 'gift': {
      const [id, n] = act.item; if (B[id] !== undefined) g.entities.dropItem(B[id], n, e.pos.x, e.pos.y + 1, e.pos.z);
      P?.burst(e.pos.x, e.pos.y + 2, e.pos.z, 0xff9ab8, 10, 0.1); v.gift = Math.floor(g.ticks / 24000); return 'done';
    }
    default: return 'stay';
  }
}
import { matOf as matOfStep } from './build.js';
function wait(act, g, n) { if (act.w0 === undefined) act.w0 = g.ticks; return g.ticks - act.w0 < n; }
function restocked(s, v) { const b = restockBonus(s.vx?.prosperity ?? 0); if (b) for (const o of v.offers) o.uses = -b; if (s.vx?.econ) applyEconDemand(s.vx.econ, v); }

function live(E, e, c, g, v) {
  if (v.caravan && !(v.trading > g.ticks)) { const cv = VS.caravans.find(x => x.id === v.caravan); if (cv) { const m = steerTo(g, e, cv.b, VS.budget); c.face(m.mx, m.mz); return m; } }   // a caravan walks its road
  if (v.trading > g.ticks || v.wayfarer) return null;
  const ai = e.vai || (e.vai = {});
  const used = meter(g).tickMs, late = used > BUDGET_MS, tight = used > BUDGET_MS * 0.4;   // tight: no new path searches                // over budget this tick: keep going as before
  if (v.survivor) {
    const rec = VS.survivors.find(r => r.v === v);
    if (rec?.goal) { const d = dist2(rec.goal, e.pos.x, e.pos.z); if (d > 3) return tight ? { mx: rec.goal[0] - e.pos.x, mz: rec.goal[2] - e.pos.z } : steerTo(g, e, rec.goal, VS.budget); }
    return wander(e, c, rec?.goal, 12, 0.5);
  }
  const s = S.settlements[v.sid]; if (!s) return null;
  if (g.raids?.active?.(s.id) || (s.rungAt && g.ticks - s.rungAt < 1200)) { v.act = null; return null; }   // a raid or the bell: the classic hiding (mobs/folk.js)
  vxOf(s, g.ticks);
  if (v.fearful) { const q = nearestPlayer(g, e.pos.x, e.pos.z); if (q && q.d < 7) { const dx = e.pos.x - q.p.pos.x, dz = e.pos.z - q.p.pos.z; c.face(dx, dz); return { mx: dx, mz: dz }; } }   // wary: keeps away
  v.n ||= freshNeeds(v.seed); v.inv ||= { wood: 0, stone: 0, raw: 0 };
  if (!v.baby && (g.ticks + v.fid) % 40 === 0) equip(e, s.vx.prosperity || 0, !!v.guard);   // the place's wealth in their hands (gear.js)
  const slot = (g.ticks + v.fid) % 10 === 0;
  if (slot && !late) {
    const t = threatNear(E, e); ai.threat = t ? { d: t.d, e: t.e } : null;
    let others = 0, peer = null; for (const o of E.list) if (o !== e && o.folk && !o.dead && Math.abs(o.pos.x - e.pos.x) < 4 && Math.abs(o.pos.z - e.pos.z) < 4) { others++; peer = o; }
    ai.others = others; ai.peer = peer;
    const field = v.home === 'player' ? s.vx.homeField : s.vx.field;
    const place = 0.35 + 0.25 * (v.bed && dist2(v.bed, e.pos.x, e.pos.z) < 6 ? 1 : 0) + 0.4 * (field ?? 0.5);
    tickNeeds(v.n, { act: v.act?.name, threat: ai.threat ? 1 - ai.threat.d / 12 : 0, place, others }, 10);
  }
  if ((g.ticks + v.fid) % 20 === 0 && !late) think(g, s, v, e, E);
  const act = v.act || (v.act = { name: 'wander' });
  if (act.name !== 'sleep' && e.mesh?.rotation?.x) e.mesh.rotation.x = 0;
  if (act.name === 'flee') return null;               // the classic flight (mobs/folk.js) runs
  if (act.name === 'defend') {
    const t = ai.threat?.e; if (!t || t.dead) { v.act = null; return null; }
    const dx = t.pos.x - e.pos.x, dz = t.pos.z - e.pos.z, d = hyp(dx, dz);
    if (d < 2.2 && !(ai.cd > g.ticks)) { ai.cd = g.ticks + 20; t.lastHitBy = e; t.lastHitAt = g.ticks; E.damage(t, guardStats(s.vx.prosperity).damage, e.pos, 0.5); e.attackAnim = 8; }
    c.face(dx, dz); return { mx: dx, mz: dz };
  }
  if (act.name === 'wander') return wander(e, c, s.bell, Math.min(20, s.r), 0.45);
  if (!act.goal) { const gl = goalFor(g, s, v, act); if (!gl) { if (act.name === 'sleep' || act.name === 'shelter' || act.name === 'socialize') return null; v.act = { name: 'wander' }; return wander(e, c, s.bell, 16, 0.45); } act.goal = gl[0]; act.r = gl[1]; act.since = g.ticks; }
  const d = hyp(act.goal[0] + 0.5 - e.pos.x, act.goal[2] + 0.5 - e.pos.z);
  if (d > act.r) {
    if (g.ticks - act.since > 2400) { if (act.name === 'work' && v.want && v.work) { (v.skip ||= {})[v.work.join()] = g.ticks + 6000; v.work = null; v.want = null; } v.act = null; return null; }   // cannot get there
    const m = tight && !e.vai?.path ? { mx: act.goal[0] + 0.5 - e.pos.x, mz: act.goal[2] + 0.5 - e.pos.z } : steerTo(g, e, act.goal, tight ? NO_SEARCH : VS.budget);
    c.face(m.mx, m.mz); return m;
  }
  if (late && act.name !== 'sleep') { c.face(act.goal[0] + 0.5 - e.pos.x, act.goal[2] + 0.5 - e.pos.z); return { mx: 0, mz: 0 }; }   // the chore waits a tick
  const r = doAct(g, s, v, e, act, c);
  if (r === 'done') v.act = null;
  if (act.name === 'socialize') return wander(e, c, s.bell, 4, 0.3);
  c.face(act.goal[0] + 0.5 - e.pos.x, act.goal[2] + 0.5 - e.pos.z);
  return { mx: 0, mz: 0 };
}
function think(g, s, v, e, E) {
  const ctx = ctxFor(g, s, v, e, E);
  const pick = chooseAction(v, ctx);
  // a gift now and then for the one they think well of
  const p = g.player, day = Math.floor(g.ticks / 24000);
  if (p && v.gift !== day && !v.baby && pick.name !== 'flee' && pick.name !== 'defend' && g.daylight > 0.5 && hyp(p.pos.x - e.pos.x, p.pos.z - e.pos.z) < 10) {
    v.gift = day;                                         // one roll a day
    const item = giftFor(tradeRep(s, v) + repBonus(s.vx.prosperity), v.prof || 'none', s.vx.stock, Math.random());
    if (item) { v.act = { name: 'gift', item, to: [Math.floor(p.pos.x), Math.floor(p.pos.y), Math.floor(p.pos.z)] }; return; }
  }
  if (v.act && v.act.name === pick.name) return;
  // the home's field: in a warm one they hum (a warm glyph); a cold, grim one they leave in the end, and the
  // hamlet builds them a house of their own
  const mood = v.home === 'player' ? homeMood(s.vx.homeField) : null;
  if (mood === 'warm' && Math.random() < 0.05) g.particles?.burst(e.pos.x, e.pos.y + 2.1, e.pos.z, 0xffc070, 3, 0.04);
  if (mood === 'cold' && v.n.comfort < 0.3) { v.bed = null; v.home = null; g.particles?.burst(e.pos.x, e.pos.y + 2.1, e.pos.z, 0x606060, 6, 0.05); }
  v.act = { name: pick.name };
}
AI.folk = (E, e, c) => {
  const v = e.folk; if (!v) return base(E, e, c);
  const t0 = now();
  let r = null;
  try { r = live(E, e, c, c.game, v); } finally { const dt = now() - t0, P = meter(c.game); P.ms += dt; P.tickMs += dt; if (P.tickMs > P.worst) P.worst = P.tickMs; }
  return r || base(E, e, c);
};

// ---------- hooks into trade (mobs/folk.js) ----------
FOLK_HOOKS.rep = (s) => (s?.vx ? repBonus(s.vx.prosperity) : 0);
FOLK_HOOKS.restock = (s, v) => restocked(s, v);
// a fearful survivor, or a ruin not yet woken to trading, will not trade
FOLK_HOOKS.canTrade = (s, v) => !(v.fearful || (s?.dormant && (s.vx?.dorm?.stage ?? 0) < 2));
// trade kicks life: each trade adds to the place's prosperity (bounded in trade.js), joins it to the trader's realm
// and is light for the world arc. Classic prices and XP are untouched.
FOLK_HOOKS.trade = (s, v, g) => {
  const vx = vxOf(s, g?.ticks || 0);
  vx.trades = (vx.trades || 0) + 1; vx.boost = Math.min(0.25, (vx.boost || 0) + 0.01); vx.realm[pkey(g)] = true;
  if (vx.econ) { vx.econ.coin += 2; vx.econ.sold++; }
  reportLight(g, LIGHT.trade, s.bell, 'trade');
  g?.events?.emit?.('trade', s.id, v);                  // the arc counts trades by this event
};

// every realm's strength (per player key): it is light for the world arc and how well its places hold
function tickRealms(g) {
  const keys = new Set(); for (const s of settlements()) for (const k of Object.keys(s.vx?.realm || {})) keys.add(k);
  for (const k of keys) {
    const list = realmOf(k).map(s => ({ pop: alive(s).length, prosperity: s.vx.prosperity || 0, trades: s.vx.trades || 0 }));
    const home = settlements().find(s => s.vx?.home && s.vx.realm?.[k]);
    let wealth = 0; try { wealth = g.aura?.at?.(...(home?.vx.home || [0, 0, 0]))?.power || 0; } catch (e) { /* optional */ }
    VS.realm[k] = realmStrength(list, { field: home?.vx.homeField ?? 0.5, wealth });
  }
  const day = Math.floor(g.ticks / 24000);
  if (day !== VS.realmDay) { VS.realmDay = day; for (const k of keys) reportLight(g, Math.round(VS.realm[k] / 10) * LIGHT.day, null, 'realm'); }
}

// ---------- system ----------
function hook(g) {
  if (g.__vill === g.events) return; g.__vill = g.events;
  g.villagers = { state: VS, claims: VS.claims, homeOf: () => homeOf(g), settle: settleSurvivor, survivors: () => VS.survivors,
    spawnSurvivor: (at, o) => spawnSurvivorAt(g, at, o), wake: (site, bell, n) => wakeVillage(g, site, bell, n), ownsRevival: true };
  g.events?.on?.('mine', (was, x, y, z) => VS.claims.unmark(x, y, z));                  // the player's hand: theirs now
  g.events?.on?.('kill', (e) => { if (!e?.def?.hostile) return; for (const s of settlements()) if (s.dormant && s.vx?.dorm && hyp(s.bell[0] - e.pos.x, s.bell[2] - e.pos.z) < s.r) s.vx.dorm.kills++; });
  g.mods?.hooks?.place?.push?.((x, y, z, id) => { VS.claims.unmark(x, y, z); if (id === B.hearth_bell) VS.claims.invite(x, y, z, 32); });
}
export const villagersSystem = system({
  name: 'villagers',
  tick(g) {
    hook(g);
    if ((g.world.dim | 0) !== 0 || !g.player) return;
    const t0 = now(), P = meter(g);
    P.ticks++; VS.sysT0 = t0;
    const p = g.player;
    // ruins near any player become dormant settlements (every player's tick looks around that player)
    if (g.ticks % 40 === 11) { const st = g.gen?.structureAt?.(0, Math.floor(p.pos.x), Math.floor(p.pos.z)); const kd = st && (st.kind || st.type); if (isTown(st) && hyp(st.x - p.pos.x, st.z - p.pos.z) < 160) townSettlement(g, st); else if (st && (kd === 'village_ruin' || (kd === 'settlement' && !st.living)) && !(g.arc?.revived?.[st.id] !== undefined && !S.settlements['ruin:' + st.id]) && hyp(st.x - p.pos.x, st.z - p.pos.z) < 80) dormantSettlement(g, st); }
    // on the server this system ticks once per player: the settlements are shared and run once a game tick
    if (VS.lastTick === g.ticks) { VS.sysT0 = 0; const dt0 = now() - t0; P.ms += dt0; P.tickMs += dt0; return; }
    VS.lastTick = g.ticks;
    if (g.ticks % 20 === 3) tickSurvivors(g);
    if (VS.caravans.length && g.ticks >= (VS.caravanAt || 0)) { VS.caravanAt = g.ticks + 20; tickCaravans(g); }
    const players = playersOf(g);
    if (g.ticks % 1200 === 600) tickRealms(g);
    for (const s of settlements()) {
      const vx = vxOf(s, g.ticks);
      const near = players.some(q => hyp(s.bell[0] - q.pos.x, s.bell[2] - q.pos.z) < NEAR && Math.abs(s.bell[1] - q.pos.y) < 48);
      if (g.ticks >= (vx.hourAt || 0)) { vx.hourAt = g.ticks + HOUR; shadowHour(g, s, near); if (vx.econ) townHourly(g, s); }
      if (VS.offline && vx.offAt !== VS.loadStamp) { vx.offAt = VS.loadStamp; vx.last -= VS.offline; }
      if (!near) { const h = Math.floor((g.ticks - vx.last) / HOUR); if (h >= 1) { catchUp(s, vx.last, g.ticks); vx.last += h * HOUR; } continue; }
      if (g.ticks - vx.last > 2 * HOUR) catchUp(s, vx.last, g.ticks);
      vx.last = g.ticks;
      if (g.world.get(s.bell[0], s.bell[1], s.bell[2]) < 0) continue;
      upkeep(g, s);
    }
    VS.sysT0 = 0;
    const dt = now() - t0; P.ms += dt; P.tickMs += dt; if (P.tickMs > P.worst) P.worst = P.tickMs;
  },
  onNeighbor(g, x, y, z, old, b, side) {
    if (side) return;
    if (b === B.hearth_bell && !VS.claims.mine(x, y, z)) for (const s of settlements()) if (s.dormant && s.vx?.dorm && hyp(s.bell[0] - x, s.bell[2] - z) < s.r) s.vx.dorm.bell = [x, y, z];   // a bell rung back into a dead village
    if (BLOCKS[b]?.bed && !VS.claims.mine(x, y, z)) for (const s of settlements()) if (s.dormant && s.vx?.dorm && hyp(s.bell[0] - x, s.bell[2] - z) < s.r) s.vx.dorm.beds = (s.vx.dorm.beds || 0) + 1;
    if (old === B.hearth_bell && b !== B.hearth_bell) VS.claims.uninvite(x, y, z);
  },
  save() {
    return { day: VS.day, realm: VS.realm, caravans: VS.caravans.map(({ v, ...c }) => c), savedAt: Date.now(), claims: VS.claims.toJSON(), survivors: VS.survivors.map(r => { const { eid, ...v } = r.v; return { ...r, v, place: null }; }) };
  },
  load(o) {
    VS.day = o?.day ?? -1; VS.claims.load(o?.claims); VS.realm = o?.realm || {}; VS.lastTick = -1; VS.caravans = o?.caravans || [];
    // the game was closed: that real time passes for every settlement as coarse hours (bounded by sim.js MAX_HOURS)
    VS.offline = o?.savedAt ? offlineTicks(o.savedAt, Date.now()) : 0; VS.loadStamp = o?.savedAt || 0; VS.survivors = (o?.survivors || []).map(r => ({ ...r, think: 0 }));
    FIELD_CACHE.clear();
  },
});
// for tests and tools
// real milliseconds while the game was closed -> game ticks (20 a second), at most MAX_HOURS of the folk's hours
export function offlineTicks(savedAt, nowMs) { return Math.max(0, Math.min(MAX_HOURS * HOUR, Math.floor((nowMs - savedAt) / 50))); }
export function resetVillagers() { VS.caravans = []; VS.caravanAt = 0; VS.realm = {}; VS.realmDay = -1; VS.lastTick = -1; RESTORED.clear(); VS.offline = 0; VS.loadStamp = 0; VS.clock = wall; VS.survivors = []; VS.day = -1; VS.claims = new Claims(); VS.perf = { ms: 0, ticks: 0, worst: 0, tickMs: 0, t: -1, calls: 0 }; FIELD_CACHE.clear(); }
export { chooseAction, prosperity };
