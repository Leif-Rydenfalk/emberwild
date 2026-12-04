// WP5 Hearthfolk: the settlement folk. They live around a hearth bell, claim beds and workstations (the
// station sets the trade), keep a day schedule, gather at the bell, breed when there are free beds and food,
// level up by trading (trades.js), restock twice a day and remember how they were treated (gossip that decays).
// Turned folk can be cured; a bellward golem guards bigger settlements; a wayfarer trader roams.
// Pure parts (schedule, gossip, levelling, wayfarer offers) are exported for node tests.
import { BLOCKS, BY_NAME as B } from '../blocks.js';
import { MOBS } from '../entities.js';
import { AI, UI_SCREENS, system } from '../registry.js';
import { offersFor, restock, needsRestock, profOf, TIER_XP, PROFESSIONS } from '../trades.js';
import { rollEnchants, tradeBook } from '../enchant.js';
import { WORKSTATIONS } from '../gameplay_blocks.js';
import { mulberry } from '../noise.js';
import { difficulty } from '../spawns.js';
import { biped, cube, hunt, wander, nearestMob, tickFx, isFolk } from './hostile.js';
import { isSeat, isWarm } from '../villagers/rest.js';

// ---------- schedule ----------
// 0-2000 wake, 2000-9000 work, 9000-11000 gather at the bell, 11000-12000 wander, 12000-24000 sleep
export function folkPhase(time) {
  const t = ((time % 24000) + 24000) % 24000;
  return t < 2000 ? 'wake' : t < 9000 ? 'work' : t < 11000 ? 'gather' : t < 12000 ? 'wander' : 'sleep';
}
export const RESTOCK_AT = [2500, 6500];                  // twice a day, while at the workstation
export function restockDue(v, time, day) {
  const t = ((time % 24000) + 24000) % 24000;
  v.restocked ||= [-1, -1];
  for (let i = 0; i < RESTOCK_AT.length; i++) if (t >= RESTOCK_AT[i] && t < 9000 && v.restocked[i] !== day) { v.restocked[i] = day; return true; }
  return false;
}

// ---------- gossip and reputation (per settlement, the folk share it) ----------
// weight in the reputation sum, cap, decay per day (24000 ticks)
export const GOSSIP = {
  major_negative: { weight: -5, max: 100, decay: 10 },
  minor_negative: { weight: -1, max: 200, decay: 20 },
  minor_positive: { weight: 1, max: 200, decay: 1 },
  major_positive: { weight: 5, max: 20, decay: 0 },
  trading: { weight: 1, max: 25, decay: 2 },
};
export class Gossip {
  constructor(o) { this.v = Object.assign({}, o || {}); }
  add(kind, n) { const k = GOSSIP[kind]; if (!k) return; this.v[kind] = Math.max(0, Math.min(k.max, (this.v[kind] || 0) + n)); }
  decay(days = 1) { for (const [kind, k] of Object.entries(GOSSIP)) if (this.v[kind]) this.v[kind] = Math.max(0, this.v[kind] - k.decay * days); }
  rep() { let r = 0; for (const [kind, k] of Object.entries(GOSSIP)) r += (this.v[kind] || 0) * k.weight; return r; }
  toJSON() { return this.v; }
}
// what a teller loses when it passes gossip on (classic): a cure stays with the one cured
export const GOSSIP_SHARE = { major_negative: 10, minor_negative: 20, minor_positive: 1, trading: 20 };
// gossip spreads when folk meet at the bell: the listener keeps the larger of its own and the told value
export function spreadGossip(from, to) {
  const a = from instanceof Gossip ? from : new Gossip(from), b = to instanceof Gossip ? to : new Gossip(to);
  for (const [kind, loss] of Object.entries(GOSSIP_SHARE)) {
    const told = (a.v[kind] || 0) - loss;
    if (told > (b.v[kind] || 0)) b.v[kind] = Math.min(GOSSIP[kind].max, told);
  }
  return b;
}
// per player in multiplayer: pid = the player's session key (pidOf); single player (pid null) keeps the one record
export const pidOf = g => { const ss = g?.player?._session; return ss ? (ss.key ?? ss.name ?? null) : (g?.player?.pid ?? null); };
const wrapG = (o, k) => (o[k] instanceof Gossip ? o[k] : (o[k] = new Gossip(o[k])));
export const gossipV = (v, pid = null) => (pid == null ? wrapG(v, 'g') : wrapG(v.gp || (v.gp = {}), pid));
// what one folk thinks of the player: its own memory plus what the hamlet says (gossip, raids won)
export function tradeRep(s, v, pid = null) { return gossipV(v, pid).rep() + (s ? gossipOf(s, pid).rep() : 0); }
// breeding: two adults, a free bed for the child, 12 food points, daylight, no raid
export const BREED_FOOD = 12;
export const FOOD_VALUE = { bread: 4, carrot: 1, potato: 1, beetroot: 1, baked_potato: 1 };
export function canBreed({ adults, alive, beds, food, phase, raid }) {
  return adults >= 2 && alive < beds && food >= BREED_FOOD && phase !== 'sleep' && !raid;
}
// a simpleton (the green-robed fool) never takes a trade; about one folk in twelve
export const simpletonRoll = seed => (Math.imul(seed >>> 0, 2654435761) >>> 0) % 12 === 0;
export const isLocked = v => !!(v.locked || v.xp > 0);

// ---------- walking: a small A* over standable cells (feet and head free, solid floor) ----------
const isDoor = id => BLOCKS[id]?.name?.startsWith('oak_door') || BLOCKS[id]?.name?.includes('trapdoor');
const blocks = id => id < 0 || (!!BLOCKS[id]?.solid && !isDoor(id)) || !!BLOCKS[id]?.liquid;
// a floor is a full block or a shape with a box over its whole footprint (beds, slabs); not a bell, a post or a fence
const fullBox = d => d.shape !== 'boxes' || (d.boxes || []).some(b => b[0] <= 0 && b[2] <= 0 && b[3] >= 16 && b[5] >= 16);
const floorOk = id => id > 0 && !!BLOCKS[id]?.solid && !BLOCKS[id]?.liquid && fullBox(BLOCKS[id]) && !/fence|wall/.test(BLOCKS[id].name);
export function standable(get, x, y, z) { return !blocks(get(x, y, z)) && !blocks(get(x, y + 1, z)) && floorOk(get(x, y - 1, z)); }
// path from the cell `from` (feet) to any cell within reach of `goal` (a block, often solid: a station, a bell, a
// bed); returns waypoints (feet cells, from excluded) or null when nothing is found inside `max` expansions
export function findPath(get, from, goal, max = 1200, reach = 1.5) {
  const [gx, gy, gz] = goal, K = (x, y, z) => x + ',' + y + ',' + z;
  const done = (x, y, z) => Math.max(Math.abs(x - gx), Math.abs(z - gz)) <= reach && Math.abs(y - gy) <= 2;
  const h = (x, y, z) => Math.abs(x - gx) + Math.abs(z - gz) + Math.abs(y - gy);
  const open = [[h(...from), 0, from]], came = new Map([[K(...from), null]]), cost = new Map([[K(...from), 0]]);
  let n = 0;
  while (open.length && n++ < max) {
    let bi = 0; for (let i = 1; i < open.length; i++) if (open[i][0] < open[bi][0]) bi = i;
    const [, g0, cur] = open.splice(bi, 1)[0], [x, y, z] = cur;
    if (done(x, y, z)) { const out = []; for (let k = K(x, y, z), c = cur; c; c = came.get(k), k = c && K(...c)) out.unshift(c); out.shift(); return out; }
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, nz = z + dz;
      for (const dy of [0, 1, -1, -2]) {
        const ny = y + dy;
        if (dy === 1 && blocks(get(x, y + 2, z))) continue;           // no head room to step up
        if (!standable(get, nx, ny, nz)) continue;
        const k = K(nx, ny, nz), c = g0 + 1 + (dy ? 0.5 : 0);
        if (c < (cost.get(k) ?? Infinity)) { cost.set(k, c); came.set(k, cur); open.push([c + h(nx, ny, nz), c, [nx, ny, nz]]); }
        break;
      }
    }
  }
  return null;
}
// pick a free workstation for a folk: any free one for the jobless, its own kind once it is locked in
export function pickStation(s, v, ticks = 0, at = null) {
  if (v.work || v.baby || v.simple) return null;
  const key = p => p.join(), prof = v.prof && profOf(v.prof);
  const free = s.stations.filter(st => !s.folk.some(o => o !== v && o.alive && o.work && key(o.work) === key(st.p))
    && (!prof || !isLocked(v) || st.prof === prof) && !((v.skip || {})[key(st.p)] > ticks));
  const o = at || s.bell;
  free.sort((a, b) => dist2(a.p, o[0], o[2]) - dist2(b.p, o[0], o[2]));
  return free[0] || null;
}
// reaching the station: the job is taken (or kept); returns true when the trade changed
export function takeJob(v) {
  if (!v.want) return false;
  const changed = profOf(v.prof) !== v.want;
  if (changed) setProfession(v, v.want);
  v.want = null;
  return changed;
}

// ---------- records ----------
let nextFolk = 1;
export function makeFolk(seed, prof = null, sid = null, simple = false) {
  const v = { fid: nextFolk++, seed: seed >>> 0, prof, tier: 0, xp: 0, offers: [], rep: 0, sid, alive: true, bed: null, work: null };
  if (simple) v.simple = true;
  return v;
}
export function enchantRoll(seed) {
  return (id, tier, r, special) => {
    if (special === 'book') return tradeBook(r);   // librarian books: any tradeable enchantment, classic price
    const opts = rollEnchants(special === 'book' ? B.book : id, 5 + tier * 3, (seed + Math.floor(r() * 1e6)) | 0);
    const o = opts[opts.length - 1]; if (!o) return undefined;
    const e = { [o.key]: o.lvl }; if (o.bonus) e[o.bonus.key] = o.bonus.lvl; return e;
  };
}
export function setProfession(v, prof) {
  prof = prof && profOf(prof);
  v.prof = prof; v.tier = 0; v.xp = v.xp || 0; v.locked = false;
  v.offers = prof ? offersFor(v, enchantRoll(v.seed)) : [];
}
// called after each trade (ui.js tradeScreen -> entities.villagerLevel): next tier when the XP is there
export function villagerLevel(v) {
  if (!v || v.wayfarer || !v.prof) return false;
  let up = false;
  while (v.tier < TIER_XP.length - 1 && (v.xp || 0) >= TIER_XP[v.tier + 1]) {
    v.tier++; up = true;
    const all = offersFor(v, enchantRoll(v.seed));
    for (const o of all) if (o.tier === v.tier) v.offers.push(o);
  }
  return up;
}

// ---------- the wayfarer's goods (one visit, a few of each) ----------
const WARES = [
  ['oak_sapling', 1, 5], ['birch_sapling', 1, 5], ['pine_sapling', 1, 5], ['red_flower', 1, 4], ['yellow_flower', 1, 4],
  ['reed_stalk', 1, 8], ['sand', 1, 8], ['red_sand', 1, 6], ['glow_lamp', 3, 2], ['ice', 1, 6], ['packed_ice', 3, 3],
  ['cactus', 3, 4], ['pumpkin', 1, 4], ['wheat_seeds', 1, 10], ['glowcap', 1, 3], ['moss_block', 1, 4], ['gel_bead', 4, 1],
  ['clay', 1, 6], ['hanging_vines', 1, 6], ['dusk_membrane', 5, 1],
  ['mug', 1, 4], ['red_wine', 4, 1], ['aged_wine', 10, 1], ['grapes', 1, 6],   // what the road carries (drinks)
];
export function wayfarerOffers(seed) {
  const r = mulberry(seed >>> 0), pool = WARES.filter(w => B[w[0]] !== undefined), out = [];
  for (let k = 0; k < 6 && pool.length; k++) {
    const [name, cost, n] = pool.splice(Math.floor(r() * pool.length), 1)[0];
    out.push({ give: { id: B.lumen_shard, n: cost }, take: { id: B[name], n }, uses: 0, max: k < 5 ? 4 + Math.floor(r() * 4) : 2, xp: 1, demand: 0, tier: 0 });
  }
  return out;
}
export const WAYFARER_STAY = 48000;
// the chance a wayfarer comes, checked once a day: 2.5%, growing by 2.5% each miss up to 7.5%
export function wayfarerRoll(misses, rand = Math.random) { return rand() < Math.min(0.075, 0.025 * (1 + misses)); }

// ---------- models ----------
const ROBE = { farmer: '#8a6a3a', smith: '#3a3a3a', fletcher: '#5a7a3a', shepherd: '#a03a4a', cartographer: '#c8bc98', librarian: '#6a2a2a', fisherman: '#3a5a7a',
  armorer: '#2a2a30', butcher: '#d8d0c0', cleric: '#6a2a7a', leatherworker: '#6a3a1a', mason: '#7a7a80', toolsmith: '#4a3a2a', weaponsmith: '#202024', simple: '#3a7a2a' };
const HAT = { farmer: '#d8c060', fletcher: '#6a8a3a', fisherman: '#2a4a6a', cartographer: '#e8dcb8', librarian: '#3a2a1a', armorer: '#5a5a66', butcher: '#a02020',
  leatherworker: '#8a5a2a', shepherd: '#e8e0d0', weaponsmith: '#1a1a1a', cleric: '#c8a040' };
export function dress(e, prof) {
  prof = prof && profOf(prof);
  const m = e.model; if (!m?.head || e.dressed === prof) return;
  // art models (src/mobs/art/species/people.js): the trade is a painted outfit and its hat, swapped in place
  if (m.art && m.reskin) { e.dressed = prof; m.reskin(e.skin ?? m.skin ?? 0, prof && m.sp.outfits?.includes(prof) ? prof : ''); e.dressing = m.parts.hat || null; e.apron = null; return; }
  if (e.dressing) { m.head.remove(e.dressing); m.root.remove(e.apron); }
  e.dressed = prof;
  e.dressing = cube(9, 2, 9, HAT[prof] || '#7a5a3a'); e.dressing.position.y = 8.5 / 16; e.dressing.visible = !!HAT[prof]; m.head.add(e.dressing);
  e.apron = cube(8.4, 10, 1, ROBE[prof] || '#7a5a3a'); e.apron.position.set(0, 16 / 16, -2.5 / 16); e.apron.visible = !!prof; m.root.add(e.apron);
}
// beds: the foot half of any two-block bed (and the old one-block bed, which is the same id as a +z foot)
export const isBedFoot = id => id > 0 && (BLOCKS[id]?.bed?.part === 0 || BLOCKS[id]?.bedPart === 0);   // the 16 coloured cots (content/parity.js) mark the foot with bedPart
// the villagers package (src/villagers) plugs in here: rep(s, v) -> extra reputation for prices, restock(s, v)
export const FOLK_HOOKS = { rep: null, restock: null, canTrade: null, trade: null, openTrade: null, hurt: null };   // canTrade(s, v, g) -> false: not yet; trade(s, v, g) after each trade; openTrade(s, v, g) before trade UI; hurt(g, e) when player strikes a folk
export const folkEntity = fid => ents.get(fid);
const def = (name, o) => (MOBS[name] = Object.assign({ display: name, w: 0.6, h: 1.7, health: 20, speed: 0.07, xp: 0, dims: [0], drops: [] }, o));

// ---------- live state ----------
const S = { settlements: {}, homeless: [], wayfarer: null, misses: 0, wayT: 0 };
const ents = new Map();                                  // fid -> live entity
const STATIONS = () => Object.keys(WORKSTATIONS).map(n => B[n]).filter(x => x !== undefined);
const dist2 = (a, x, z) => Math.hypot(a[0] - x, a[2] - z);
export function settlementNear(x, z, r = 64) {
  let best = null, bd = r;
  for (const s of Object.values(S.settlements)) { const d = dist2(s.bell, x, z); if (d < Math.max(bd, 0) && d < s.r + 16) { bd = d; best = s; } }
  return best;
}
export function gossipOf(s, pid = null) { return pid == null ? (s.gossip instanceof Gossip ? s.gossip : (s.gossip = new Gossip(s.gossip))) : wrapG(s.gp || (s.gp = {}), pid); }
export function repFor(s, g) { return (s ? gossipOf(s, pidOf(g)).rep() : 0) + 10 * (g?.player?.fx?.level('hero') || 0); }
// natural settlements come with folk; a bell the player sets down gathers only folk that arrive (cured, born)
export function addSettlement(g, id, bell, r, natural = false) {
  if (S.settlements[id]) return S.settlements[id];
  return (S.settlements[id] = { id, bell, r, folk: [], beds: [], stations: [], scan: 0, seeded: !natural, gossip: new Gossip(), food: 6, lastBreed: g.ticks, golem: null });
}
// scan a slice of the settlement for beds and workstations (spread over ticks; relative to the bell's y)
function scanStep(g, s, budget = 3000) {
  const w = g.world, [bx, by, bz] = s.bell, R = s.r, H = 14, side = 2 * R + 1;
  const total = side * side * H, st = STATIONS();
  if (s.scan === 0) { s.beds = []; s.seats = []; s.warm = []; s.stations = s.stations.filter(x => x.keep); }
  for (let n = 0; n < budget && s.scan < total; n++, s.scan++) {
    const i = s.scan, x = bx - R + (i % side), z = bz - R + (Math.floor(i / side) % side), y = by - 6 + Math.floor(i / (side * side));
    const b = w.get(x, y, z);
    if (b < 0) { s.scan = 0; return false; }            // not loaded yet: start over later
    if (isBedFoot(b)) s.beds.push([x, y, z]);
    else if (isSeat(b)) s.seats.push([x, y, z, b]);          // chairs and stools: where folk sit (villagers/rest.js)
    else if (isWarm(b)) s.warm.push([x, y, z]);               // a lit fire: where they warm themselves
    else if (st.includes(b)) s.stations.push({ p: [x, y, z], prof: WORKSTATIONS[BLOCKS[b].name], by: null });
  }
  return s.scan >= total;
}
// beds and workstations: a claimed station is walked to; the trade is taken on arrival (AI.folk -> takeJob)
function claim(s, v, ticks = 0) {
  if (!v.bed) { const b = s.beds.find(b => !s.folk.some(o => o.alive && o.bed && o.bed.join() === b.join()) && !(s.reserved || []).some(r => r.join() === b.join())); if (b) v.bed = b; }
  const e = ents.get(v.fid);
  const st = pickStation(s, v, ticks, e ? [e.pos.x, e.pos.y, e.pos.z] : null);
  if (st) { v.work = st.p; v.want = profOf(v.prof) === st.prof ? null : st.prof; v.claimAt = ticks; }
}
// the folk walk around walls, up steps and through doors to their goal; straight at it when no path is found
function steer(g, e, c, goal) {
  const ai = e.ai, key = goal.join();
  const moved = ai.lx === undefined ? 1 : Math.hypot(e.pos.x - ai.lx, e.pos.z - ai.lz);
  ai.lx = e.pos.x; ai.lz = e.pos.z; ai.stuck = moved < 0.01 ? (ai.stuck || 0) + 1 : 0;
  const off = ai.path && ai.pi < ai.path.length && Math.hypot(ai.path[ai.pi][0] + 0.5 - e.pos.x, ai.path[ai.pi][2] + 0.5 - e.pos.z) > 1.6;
  if (ai.pk !== key || ai.stuck > 40 || off || g.ticks - (ai.pt ?? 0) > 80) {         // new goal, stuck, pushed off the way
    ai.pk = key; ai.stuck = 0; ai.pi = 0; ai.pt = g.ticks;
    ai.path = findPath((x, y, z) => g.world.get(x, y, z), [Math.floor(e.pos.x), Math.floor(e.pos.y + 0.01), Math.floor(e.pos.z)], goal);
  }
  let tx = goal[0] + 0.5, tz = goal[2] + 0.5;
  while (ai.path && ai.pi < ai.path.length) {
    const w = ai.path[ai.pi];
    if (Math.hypot(w[0] + 0.5 - e.pos.x, w[2] + 0.5 - e.pos.z) < 0.4) { ai.pi++; ai.pt = g.ticks; continue; }
    tx = w[0] + 0.5; tz = w[2] + 0.5; break;
  }
  const dx = tx - e.pos.x, dz = tz - e.pos.z;
  c.face(dx, dz);
  return { mx: dx, mz: dz };
}
export function spawnFolk(g, v, at) {
  const e = g.entities.spawn(v.wayfarer ? 'wayfarer' : 'hearthfolk', at[0] + 0.5, at[1] + 1, at[2] + 0.5);
  if (!e) return null;
  e.folk = v; v.eid = e.id; ents.set(v.fid, e);
  e.skin = v.seed;   // the same face, hair and skin every time this one is seen (src/mobs/art)
  if (v.baby) e.mesh.scale.setScalar(0.55);
  if (!v.wayfarer) dress(e, v.simple ? 'simple' : v.prof);
  return e;
}
// a free place to stand near `at` (the block below the feet), so no folk appears inside the bell or a wall
function openSpot(g, at) {
  const get = (x, y, z) => g.world.get(x, y, z);
  for (const dy of [0, -1, 1, -2, 2]) for (let r = 0; r <= 3; r++) for (let dx = -r; dx <= r; dx++) for (let dz = -r; dz <= r; dz++) {
    if (Math.max(Math.abs(dx), Math.abs(dz)) === r && standable(get, at[0] + dx, at[1] + 1 + dy, at[2] + dz)) return [at[0] + dx, at[1] + dy, at[2] + dz];
  }
  return at;
}
function inList(g, e) { return g.entities.list.includes(e); }

// a grown-up leaves its settlement to follow a player (src/army/followers.js) and comes back when sent home; the
// record (name, trade, gossip) goes with it. leave -> its live entity (the caller removes it); rejoin -> the new entity
export function leaveSettlement(v) {
  const s = S.settlements[v.sid]; if (s) s.folk = s.folk.filter(o => o !== v);
  const e = ents.get(v.fid) || null; ents.delete(v.fid);
  v.bed = null; v.work = null; v.want = null; v.eid = null; v.trading = 0;
  return e;
}
export function rejoinSettlement(g, v, at) {
  const s = S.settlements[v.sid]; if (!s || s.dormant || !v.alive) return null;
  if (!s.folk.includes(v)) s.folk.push(v);
  delete v.sworn;
  return spawnFolk(g, v, at);
}
export function countFolk(sid) { const s = S.settlements[sid]; return s ? s.folk.filter(v => v.alive).length : 0; }
export function gossipAdd(sid, kind, n, pid = null) { const s = S.settlements[sid]; if (s) gossipOf(s, pid).add(kind, n); }

// ---------- AI: hearthfolk ----------
AI.folk = (E, e, c) => {
  tickFx(e);
  const g = c.game, v = e.folk, ai = e.ai, p = g.player;
  if (!v) return wander(e, c);
  if (e.health < (ai.hp ?? e.health)) {                                   // hurt: by a mob, or by the player
    if (!(e.lastHitAt >= g.ticks - 2) && (c.dist < 6 || e.playerHitAt >= g.ticks - 4)) {
      const pid = pidOf(g); gossipV(v, pid).add('minor_negative', 25); if (v.sid) gossipAdd(v.sid, 'minor_negative', 5, pid);
      FOLK_HOOKS.hurt?.(g, e);
    }
    ai.panic = 120;
  }
  ai.hp = e.health;
  if (v.baby && g.ticks >= v.grow) { v.baby = false; e.mesh.scale.setScalar(1); }
  if (e.mesh.rotation.x) e.mesh.rotation.x = 0;
  if (v.trading > g.ticks) { c.face(c.dx, c.dz); return { mx: 0, mz: 0 }; }
  const threat = nearestMob(E, e, 10, o => o.def.hostile && !o.dead);
  if (threat || ai.panic > 0) {
    if (ai.panic > 0) ai.panic--;
    if (threat) { v.panicAt = g.ticks; const dx = e.pos.x - threat.e.pos.x, dz = e.pos.z - threat.e.pos.z; c.face(dx, dz); return { mx: dx, mz: dz }; }
  }
  if (v.wayfarer) return wander(e, c, v.home, 10, 0.5);
  const s = S.settlements[v.sid];
  if (!s) return wander(e, c);
  const raid = g.raids?.active?.(s.id), rung = s.rungAt && g.ticks - s.rungAt < 1200;
  const phase = raid || rung ? 'hide' : folkPhase(g.time);
  let goal = null;
  const seek = v.want && v.work && phase !== 'sleep' && phase !== 'hide';   // a claimed station not yet reached
  if (seek && g.ticks - (v.claimAt ?? g.ticks) > 2400) {                    // cannot get there: give it up for a while
    (v.skip ||= {})[v.work.join()] = g.ticks + 6000; v.work = null; v.want = null;
  }
  if (phase === 'sleep' || phase === 'hide') goal = v.bed || s.bell;
  else if ((phase === 'work' || seek) && v.work) goal = v.work;
  else if (phase === 'gather') goal = s.bell;
  if (!goal) return wander(e, c, s.bell, Math.min(24, s.r), 0.5);
  const dx = goal[0] + 0.5 - e.pos.x, dz = goal[2] + 0.5 - e.pos.z, d = Math.hypot(dx, dz);
  const near = phase === 'gather' && !seek ? 3 + (v.fid % 3) : v.work && goal === v.work ? 1.9 : 1.4;
  if (d > near) return steer(g, e, c, goal);
  if (goal === v.work && v.want) {                                          // the station is reached: the job is taken
    if (takeJob(v)) { dress(e, v.prof); g.particles.glints?.(e.pos.x, e.pos.y + 2.1, e.pos.z, 0xa0f0c0, 5, 0.4); g.events.emit('folk', 'job', v); }
  }
  // arrived
  if (phase === 'sleep' && v.bed) { e.mesh.rotation.x = -Math.PI / 2; e.vel.x *= 0.5; e.vel.z *= 0.5; return { mx: 0, mz: 0 }; }
  if (phase === 'work' && v.work) {
    const day = Math.floor(g.ticks / 24000);
    if (v.prof && !v.want && restockDue(v, g.time, day) && needsRestock(v)) { restock(v); FOLK_HOOKS.restock?.(s, v); g.particles.glints?.(e.pos.x, e.pos.y + 2.1, e.pos.z, 0xa0f0c0, 3, 0.4); }
    if (v.prof === 'farmer' && v.fed !== day) { v.fed = day; s.food = Math.min(48, s.food + 3); }
    c.face(dx, dz);
    return { mx: 0, mz: 0 };
  }
  return wander(e, c, goal, near + 2, 0.3);
};
function interact({ game: g, ent: e, stack }) {
  const v = e.folk; if (!v || v.baby) { g.particles.hearts?.(e.pos.x, e.pos.y + 1.2, e.pos.z, 3); return; }
  const s = S.settlements[v.sid];
  const food = stack && FOOD_VALUE[BLOCKS[stack.id]?.name];
  if (food && s) { g.player.consumeHeld(); s.food = Math.min(48, s.food + food); g.particles.hearts?.(e.pos.x, e.pos.y + 2, e.pos.z, 4); return; }
  if (!v.offers?.length || v.simple || v.want) { g.audio.play('click'); g.particles.burst(e.pos.x, e.pos.y + 2.1, e.pos.z, 0x606060, 4); return; }
  if (!v.wayfarer && FOLK_HOOKS.canTrade && !FOLK_HOOKS.canTrade(s, v, g)) { g.audio.play('click'); g.particles.burst(e.pos.x, e.pos.y + 2.1, e.pos.z, 0x606060, 4); return; }   // a fearful survivor will not trade yet
  v.rep = v.wayfarer ? 0 : tradeRep(s, v, pidOf(g)) + (FOLK_HOOKS.rep?.(s, v) || 0);
  const hero = v.wayfarer ? 0 : (g.player?.fx?.level?.('hero') || 0);
  for (const o of v.offers) o.hero = hero;
  FOLK_HOOKS.openTrade?.(s, v, g);
  v.trading = g.ticks + 600;
  g.ui.tradeScreen(v);
}
def('hearthfolk', { display: 'Hearthfolk', ai: 'folk', folk: true, onInteract: interact,
  model: () => biped({ skin: '#c8987a', shirt: '#7a5a3a', pants: '#5a4030', eye: '#3a6a2a', robe: true, nose: true, folded: true }) });
def('wayfarer', { display: 'Wayfarer', ai: 'folk', folk: true, onInteract: interact, speed: 0.06,
  model: () => biped({ skin: '#c8987a', shirt: '#2a4a8a', pants: '#1a3a6a', eye: '#3a6a2a', robe: true, nose: true, folded: true, armc: '#c8987a', cap: '#2a4a8a' }) });

// ---------- turned folk and their cure ----------
export const CURE_TICKS = [3600, 6000];
def('hollowed_folk', { display: 'Hollowed Folk', ai: 'hollowed', hostile: true, undead: true, burns: true, huntsFolk: true, damage: 3, speed: 0.09, xp: 5,
  drops: [[B.raw_meat, 0, 2, 1]],
  onInteract: ({ game: g, ent: e, stack }) => {
    if (!stack || stack.id !== B.golden_apple || !(e.fx?.level('weakness') > 0) || e.ai.cure > 0) return;
    g.player.consumeHeld();
    e.ai.cure = CURE_TICKS[0] + Math.floor(Math.random() * (CURE_TICKS[1] - CURE_TICKS[0]));
    e.curedBy = true; g.audio.play('enchant');
  },
  model: () => biped({ skin: '#5a8a5a', shirt: '#5a4a3a', pants: '#3a3020', eye: '#ff3030', robe: true, nose: true, forward: true }) });
AI.hollowed = (E, e, c) => {
  tickFx(e);
  const g = c.game, ai = e.ai;
  if (ai.cure > 0) {
    e.burn = 0;
    if (g.ticks % 10 === 0) g.particles.spark(e.pos.x, e.pos.y + 1.5 + Math.random() * 0.5, e.pos.z, 0xffd050);
    if (--ai.cure <= 0) { cureFolk(g, e); return { mx: 0, mz: 0 }; }
    return wander(e, c);
  }
  return hunt(E, e, c, { prey: isFolk }) || wander(e, c);
};
function cureFolk(g, e) {
  const v = e.folkRec || makeFolk((Math.random() * 2 ** 32) >>> 0, null, null);
  v.alive = true; v.baby = false;
  const s = settlementNear(e.pos.x, e.pos.z, 96);
  if (s && v.sid !== s.id) { const old = S.settlements[v.sid]; if (old) old.folk = old.folk.filter(o => o !== v); v.sid = s.id; v.bed = v.work = null; if (!s.folk.includes(v)) s.folk.push(v); }
  if (!s && !S.homeless.includes(v)) S.homeless.push(v);
  const pid = pidOf(g);
  if (v.sid) gossipAdd(v.sid, 'minor_positive', 10, pid);
  gossipV(v, pid).add('major_positive', 20); gossipV(v, pid).add('minor_positive', 25);   // the cured one remembers: a deep discount
  g.entities.remove(e);
  const n = spawnFolk(g, v, [Math.floor(e.pos.x), Math.floor(e.pos.y) - 1, Math.floor(e.pos.z)]);
  if (n) g.particles.glints?.(n.pos.x, n.pos.y + 1, n.pos.z, 0xffd050, 8, 0.5);
  g.events.emit('flag', 'cured');
}
// the chance a slain folk rises again, by difficulty
export const TURN_CHANCE = { peaceful: 0, easy: 0, normal: 0.5, hard: 1 };

// ---------- the bellward: the settlement's iron guardian ----------
AI.golem = (E, e, c) => {
  tickFx(e);
  const g = c.game, ai = e.ai, p = g.player;
  if (e.health < (ai.hp ?? e.def.health) && !(e.lastHitAt >= g.ticks - 2) && c.dist < 6) ai.angry = 600;
  ai.hp = e.health;
  if (ai.angry > 0) ai.angry--;
  const s = e.sid && S.settlements[e.sid];
  const hate = !e.playerBuilt && s && repFor(s, g) < -15;
  const cc = { ...c, target: (ai.angry > 0 || hate) && !p.dead && p.mode !== 'creative' && c.dist < 20 };
  const h = hunt(E, e, cc, { prey: o => o.def.hostile && !o.dead && o.type !== 'bloomer', range: 16, cd: 25 });
  if (h) { if (h.td < 2.5 && ai.cd === 24) h.t.vel && (h.t.vel.y = 0.5); return h; }
  return wander(e, c, s ? s.bell : null, 16, 0.25);
};
def('bellward', { display: 'Bellward', ai: 'golem', golem: true, w: 1.4, h: 2.98, health: 100, damage: 15, knock: 1.2, speed: 0.06, xp: 0,
  drops: [[B.iron_ingot, 3, 5, 1], [B.red_flower, 0, 2, 1]],
  model: () => {
    const m = biped({ skin: '#c8c4b8', shirt: '#b8b4a8', pants: '#a8a498', eye: '#802010', arm: 5, nose: true, s: 1.35 });
    const vine = cube(8.6, 4, 4.8, '#4a7a2a'); vine.position.set(0, 20 / 16, 0); m.root.add(vine);
    return m;
  } });
// classic golem summoning (Villager.spawnGolemIfNeeded): gossip needs 5 villagers, panic 3, no golem seen for
// 600 ticks; gossip is tried once a minute (the 1200-tick gossip cooldown). Our balance on top: a settlement keeps
// at most 1 + adults/10 golems, and one or two frightened villagers call one only rarely (1 in 8 a minute).
export const GOLEM_RULES = { gossip: 5, panic: 3, seen: 600, every: 1200, perTen: 10, lone: 1 / 8 };
export function golemWanted(o, rand = Math.random) {
  const R = GOLEM_RULES;
  if (o.sinceSeen < R.seen || o.sinceTry < R.every) return false;
  if (o.golems >= 1 + Math.floor(o.adults / R.perTen)) return false;
  if (o.panicking >= R.panic) return true;
  if (o.gossip && o.adults >= R.gossip) return true;
  return o.panicking >= 1 && rand() < R.lone;
}
// ten tries in the classic 16x13x16 box round the bell for a spot a golem fits (solid below, 3 free above)
function spawnGolemNear(g, s) {
  const w = g.world;
  for (let k = 0; k < 10; k++) {
    const x = Math.floor(s.bell[0] + (Math.random() - 0.5) * 16), z = Math.floor(s.bell[2] + (Math.random() - 0.5) * 16);
    for (let y = s.bell[1] + 6; y >= s.bell[1] - 6; y--) {
      const b = w.get(x, y, z); if (b < 0) break;
      if (b > 0 && w.get(x, y + 1, z) === 0 && w.get(x, y + 2, z) === 0 && w.get(x, y + 3, z) === 0 && !(B.water !== undefined && b === B.water)) {
        return g.entities.spawn('bellward', x + 0.5, y + 1, z + 0.5);
      }
    }
  }
  return null;
}
// T of four iron blocks with a pumpkin or lantern head on top (head is the block just placed)
export function golemShape(get, x, y, z) {
  const I = B.iron_block;
  if (get(x, y - 1, z) !== I || get(x, y - 2, z) !== I) return null;
  if (get(x - 1, y - 1, z) === I && get(x + 1, y - 1, z) === I) return [[x, y, z], [x, y - 1, z], [x, y - 2, z], [x - 1, y - 1, z], [x + 1, y - 1, z]];
  if (get(x, y - 1, z - 1) === I && get(x, y - 1, z + 1) === I) return [[x, y, z], [x, y - 1, z], [x, y - 2, z], [x, y - 1, z - 1], [x, y - 1, z + 1]];
  return null;
}

// ---------- the bell ----------
UI_SCREENS.bell = (g, be, x, y, z) => {
  g.events.emit('bell', x, y, z);
  g.audio.play('chapter');
  g.particles.glints?.(x + 0.5, y + 0.8, z + 0.5, 0xffd870, 6, 0.4);
  const s = settlementNear(x, z, 48) || addSettlement(g, `bell:${x},${y},${z}`, [x, y, z], 32);
  s.rungAt = g.ticks;
  for (const e of g.entities.list) if (e.def.raider && !e.dead && Math.hypot(e.pos.x - x, e.pos.z - z) < 48) { e.fx?.add('glow', 1, 60); e.glowUntil = g.ticks + 60; }
};

// ---------- system ----------
function hook(g) {
  if (g.__wp5f === g.events) return; g.__wp5f = g.events;
  g.entities.villagerLevel = (v) => {
    const s = S.settlements[v.sid];
    const pid = pidOf(g);
    if (!v.wayfarer) { v.locked = true; gossipV(v, pid).add('trading', 2); }       // traded with once: the trade is for life
    if (s) { gossipOf(s, pid).add('trading', 2); v.rep = tradeRep(s, v, pid) + (FOLK_HOOKS.rep?.(s, v) || 0); FOLK_HOOKS.trade?.(s, v, g); }
    const e = ents.get(v.fid);
    if (villagerLevel(v) && e) { g.particles.glints?.(e.pos.x, e.pos.y + 2, e.pos.z, 0xa0f0c0, 8, 0.5); g.audio.play('level'); }
  };
  g.folk = { settlementNear, count: countFolk, gossip: gossipAdd, state: S, leave: leaveSettlement, rejoin: rejoinSettlement };
  g.events.on('kill', (e) => {
    if (e.def.golem && e.sid && S.settlements[e.sid]) S.settlements[e.sid].golem = null;
    const v = e.folk; if (!v || v.wayfarer) { if (v?.wayfarer) S.wayfarer = null; return; }
    v.alive = false; ents.delete(v.fid);
    const byMob = e.lastHitAt >= g.ticks - 2 ? e.lastHitBy : null;
    if (!byMob && v.sid && g.player.pos.distanceTo(e.pos) < 8) gossipAdd(v.sid, 'major_negative', 25, pidOf(g));
    if (byMob?.def.undead && Math.random() < (TURN_CHANCE[difficulty(g)] ?? 0.5)) {
      const z = g.entities.spawn('hollowed_folk', e.pos.x, e.pos.y, e.pos.z);
      if (z) z.folkRec = v;
    }
  });
}
function tickSettlement(g, s, lap = () => {}) {
  const w = g.world, p = g.player;
  const near = Math.hypot(s.bell[0] - p.pos.x, s.bell[2] - p.pos.z) < 96 && Math.abs(s.bell[1] - p.pos.y) < 48;
  if (!near) return;
  const bb = w.get(s.bell[0], s.bell[1], s.bell[2]);
  if (bb < 0) return;                                    // its section is not loaded yet
  if (bb !== B.hearth_bell && s.id.startsWith('bell:')) { delete S.settlements[s.id]; return; }
  lap('settle'); if (s.scan >= 0 && !s.scanned) { const done = scanStep(g, s); lap('scan'); if (done) { s.scanned = true; s.scan = -1; } else return; }
  if (!s.seeded) {                                       // first visit: one folk per bed (at least two, at most ten)
    s.seeded = true;
    const n = Math.max(2, Math.min(10, s.beds.length));
    for (let k = 0; k < n; k++) { const seed = (g.seed * 31 + k * 7919 + s.bell[0] * 13 + s.bell[2]) >>> 0; s.folk.push(makeFolk(seed, null, s.id, k >= 2 && simpletonRoll(seed))); }
  }
  for (const v of s.folk) if (v.alive && (!v.bed || !v.work) && (g.ticks + v.fid) % 10 === 0) claim(s, v, g.ticks);   // only the bedless or jobless look, now and then
  // gossip passes between folk who meet at the bell
  if (folkPhase(g.time) === 'gather' && g.ticks % 200 === 0) {
    const here = s.folk.filter(v => v.alive && !v.baby && (e => e && Math.hypot(e.pos.x - s.bell[0], e.pos.z - s.bell[2]) < 8)(ents.get(v.fid)));
    for (let i = 0; i + 1 < here.length; i += 2) for (const pid of [null, ...new Set([...Object.keys(here[i].gp || {}), ...Object.keys(here[i + 1].gp || {})])]) { spreadGossip(gossipV(here[i], pid), gossipV(here[i + 1], pid)); spreadGossip(gossipV(here[i + 1], pid), gossipV(here[i], pid)); }
  }
  // bring them to life near the player: within the tick's budget (one at least), the rest on the next ticks (round 5:
  // a town's folk all at once built every mob model in one tick, 21-67 ms)
  const inReach = Math.hypot(s.bell[0] - p.pos.x, s.bell[2] - p.pos.z) < 80;
  if ((g.ticks % 20 === 0 || s.spawnMore) && inReach) {
    s.spawnMore = false;
    const dl = g.budget?.deadline ? g.budget.deadline(2) : Infinity; let made = 0;
    for (const v of s.folk) {
      if (!v.alive || v.hidden) continue;                  // hidden survivors of a dormant village stay out of sight
      const e = ents.get(v.fid);
      if (e && inList(g, e) && !e.dead) continue;
      if (made && performance.now() > dl) { s.spawnMore = true; break; }
      const at = folkPhase(g.time) === 'sleep' && v.bed ? v.bed : openSpot(g, [s.bell[0] + (v.fid % 5) - 2, s.bell[1] - 1, s.bell[2] + ((v.fid >> 2) % 5) - 2]);
      lap('settle'); spawnFolk(g, v, at); lap('spawn'); made++;
    }
  } else if (!inReach) s.spawnMore = false;
  if (g.ticks % 20 === 0 && inReach) {
    // bellwards (iron golems) by the classic rules: villagers who meet and gossip (five or more) or who panic
    // (three or more) summon one when none has been seen near them for 30 s; a lone villager rarely calls one
    const adults = s.folk.filter(v => v.alive && !v.baby).length;
    const gols = g.entities.list.filter(e => e.def?.golem && !e.dead && !e.playerBuilt && Math.hypot(e.pos.x - s.bell[0], e.pos.z - s.bell[2]) < (s.r || 32) + 16);
    if (gols.length) s.golemSeen = g.ticks;
    const gol = s.golem && gols.find(e => e.id === s.golem);
    if (!gol) s.golem = gols[0]?.id ?? null;
    const panicking = s.folk.filter(v => v.alive && !v.baby && g.ticks - (v.panicAt ?? -1e9) < 100).length;
    const gossip = folkPhase(g.time) === 'gather' || folkPhase(g.time) === 'work';
    if (golemWanted({ adults, panicking, gossip, sinceSeen: g.ticks - (s.golemSeen ?? -1e9), sinceTry: g.ticks - (s.golemTry ?? -1e9), golems: gols.length }, Math.random)) {
      s.golemTry = g.ticks;
      lap('settle'); const e = spawnGolemNear(g, s); lap('golem');
      if (e) { e.sid = s.id; s.golem = e.id; s.golemSeen = g.ticks; }
    }
  }
  // folk breeding: free beds and enough food
  if (g.ticks - s.lastBreed > 1200) {
    s.lastBreed = g.ticks;
    const alive = s.folk.filter(v => v.alive), adults = alive.filter(v => !v.baby);
    // a town's people are counted by its economy (src/villagers/economy.js), so it does not breed here
    if (!s.dormant && !s.abstract && canBreed({ adults: adults.length, alive: alive.length, beds: s.beds.length, food: s.food, phase: folkPhase(g.time), raid: g.raids?.active?.(s.id) })) {
      s.food -= BREED_FOOD;
      const seed = Math.imul(g.ticks, 2654435761) >>> 0;
      const v = makeFolk(seed, null, s.id, simpletonRoll(seed)); v.baby = true; v.grow = g.ticks + 24000;
      s.folk.push(v); claim(s, v, g.ticks);
    }
  }
}
system({
  name: 'folk',
  tick(g) {
    hook(g);
    if (g.world.dim !== 0) return;
    const p = g.player, TB = g.tickBy; let tq = TB ? performance.now() : 0;
    const lap = TB ? (k) => { const t = performance.now(); TB['folk.' + k] = (TB['folk.' + k] || 0) + t - tq; g.budget?.rec?.('folk.' + k, t - tq, true); tq = t; } : () => {};   // the parts (round 5: a 1.1 s folk tick in flight had no breakdown)
    // settlements from the world plan (the hearth bell sits on the plaza)
    if (g.ticks % 40 === 0) {
      const st = (g.gen?.structureAtSoft || g.gen?.structureAt)?.call(g.gen, 0, Math.floor(p.pos.x), Math.floor(p.pos.z));   // soft: undefined while the spot is cold (asked again in 2 s)
      if (st && st.type === 'settlement') addSettlement(g, 'set:' + st.id, [st.x, st.y + 1, st.z], Math.min(48, st.r), true);
    }
    lap('find');
    for (const s of Object.values(S.settlements)) tickSettlement(g, s, lap);
    lap('settle');
    // gossip fades a little each day
    if (g.ticks % 24000 === 0) for (const s of Object.values(S.settlements)) { gossipOf(s).decay(1); for (const pid of Object.keys(s.gp || {})) gossipOf(s, pid).decay(1); }
    // raiders revealed by the bell
    if (g.ticks % 8 === 0) for (const e of g.entities.list) if (e.glowUntil > g.ticks) g.particles.spark(e.pos.x, e.pos.y + e.h + 0.2, e.pos.z, 0xffffff);
    // the wayfarer
    if (++S.wayT >= 24000) {
      S.wayT = 0;
      if (!S.wayfarer && g.daylight > 0.5) {
        if (wayfarerRoll(S.misses)) {
          S.misses = 0;
          const a = Math.random() * 6.283, x = Math.floor(p.pos.x + Math.cos(a) * 24), z = Math.floor(p.pos.z + Math.sin(a) * 24), y = g.world.top(x, z, p.pos.y + 32);
          if (y > -Infinity && Math.abs(y - p.pos.y) < 24 && !BLOCKS[g.world.get(x, y, z)]?.liquid) {
            const v = makeFolk((Math.random() * 2 ** 32) >>> 0); v.wayfarer = true; v.offers = wayfarerOffers(v.seed); v.leave = g.ticks + WAYFARER_STAY; v.home = [x, y, z];
            S.wayfarer = v; spawnFolk(g, v, [x, y, z]);
          }
        } else S.misses++;
      }
    }
    const wf = S.wayfarer;
    if (wf && g.ticks > wf.leave) { const e = ents.get(wf.fid); if (e && inList(g, e)) { g.particles.burst(e.pos.x, e.pos.y + 1, e.pos.z, 0x9ab8ff, 16); g.entities.remove(e); } S.wayfarer = null; }
  },
  onNeighbor(g, x, y, z, old, b, side) {
    if (side) return;
    if (b === B.hearth_bell && !settlementNear(x, z, 48)) addSettlement(g, `bell:${x},${y},${z}`, [x, y, z], 32);
    const st = STATIONS();
    const same = st.includes(b) && st.includes(old) && WORKSTATIONS[BLOCKS[b].name] === WORKSTATIONS[BLOCKS[old].name];  // a kiln lighting up
    for (const s of Object.values(S.settlements)) {
      if (same) continue;
      if (Math.abs(s.bell[0] - x) > s.r || Math.abs(s.bell[2] - z) > s.r || Math.abs(s.bell[1] - y) > 12) continue;
      if (isSeat(b)) (s.seats ||= []).push([x, y, z, b]);
      if (isSeat(old) && s.seats) s.seats = s.seats.filter(q => q[0] !== x || q[1] !== y || q[2] !== z);
      if (isBedFoot(b)) s.beds.push([x, y, z]);
      if (isBedFoot(old)) { s.beds = s.beds.filter(q => q.join() !== [x, y, z].join()); for (const v of s.folk) if (v.bed?.join() === [x, y, z].join()) v.bed = null; }
      if (st.includes(b)) s.stations.push({ p: [x, y, z], prof: WORKSTATIONS[BLOCKS[b].name], keep: true });
      if (st.includes(old)) {
        s.stations = s.stations.filter(q => q.p.join() !== [x, y, z].join());
        for (const v of s.folk) if (v.work?.join() === [x, y, z].join()) { v.work = null; v.want = null; if (!isLocked(v)) setProfession(v, null); }
      }
    }
    // the bellward rises from iron and a carved head
    if (b === B.pumpkin || b === B.jack_lantern) {
      const shape = golemShape((a, c, d) => g.world.get(a, c, d), x, y, z);
      if (shape) {
        g.world.setMany(shape.map(([a, c, d]) => [a, c, d, 0]));
        const e = g.entities.spawn('bellward', x + 0.5, y - 2, z + 0.5);
        if (e) { e.playerBuilt = true; const s = settlementNear(x, z, 64); if (s) e.sid = s.id; g.particles.burst(x + 0.5, y - 1, z + 0.5, 0xd8d4c8, 24); }
      }
    }
  },
  save() {
    const strip = v => { const { eid, ...rest } = v; return rest; };
    return {
      settlements: Object.fromEntries(Object.entries(S.settlements).map(([k, s]) => [k, { ...s, golem: null, gossip: gossipOf(s).toJSON(), scan: s.scanned ? -1 : 0, folk: s.folk.map(strip) }])),
      homeless: S.homeless.map(strip), misses: S.misses, wayT: S.wayT, nextFolk,
    };
  },
  load(o) {
    ents.clear();
    S.settlements = {}; S.homeless = o?.homeless || []; S.misses = o?.misses || 0; S.wayT = o?.wayT || 0; S.wayfarer = null;
    nextFolk = Math.max(nextFolk, o?.nextFolk || 1);
    for (const [k, s] of Object.entries(o?.settlements || {})) {
      S.settlements[k] = { ...s, gossip: new Gossip(s.gossip) };
      for (const v of s.folk || []) { if (v.prof) v.prof = profOf(v.prof); if (v.xp > 0) v.locked = true; }
    }
  },
});
export const FOLK_STATE = S;
export { PROFESSIONS };
