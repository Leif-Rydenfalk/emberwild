// The one world simulation: civilization, warlords, caravans, armies, laws and the beacons in one state W and one
// aggregated hour. Everything in the world lives here whether or not anyone is near; the live glue
// (src/realm/index.js) only materializes the little a player can see, and feeds what players do back in.
//
//   W = { v, seed, spawn, hour,
//         S (settlements, model.js), R (roads), C (caravans), G (grid),
//         lords (warlords.js records), A (regiments, armies.js), nextLordAt,
//         beacons (beacons.js), banished,
//         laws { i: [law] }, jobs [job], posts [post], scouts [scout] (law.js),
//         ev [rows of what happened this hour] }
//   worldHour(W, ctx)   one hour of all of it, in order: civ (people, work, growth, caravans), war (rising, muster,
//                       campaigns, sieges, threat), the work queue, messengers and scouts, the beacons; once a day
//                       the laws are reviewed (obedience -> the lawgiver's power) and tithes and levies sent.
//       ctx: { power 0..1, pledgedSet Set<i>, pledged n, willing(i, order) -> 0..1, home {x,z}, player {x,z} }
//   registerSettlement(W, { x, z, y?, kind, faction?: 'folk'|'evil', deep?, pop?, link?, seed? }) -> i
//       for any generator that places a settlement (the real villages near players, the Deep's evil cities with
//       their tunnel roads): it joins the one model (an existing settlement within `snap` blocks is reused).
//   saveWorld(W) -> plain JSON; loadWorld(o) -> W (null when the save is from another model version).
// Pure: no DOM, no world; the hour of 2-5k settlements and a million soldiers is a few milliseconds.
import { MODEL_VERSION, generate, Settlements, Roads, Caravans, Grid, KIND, FLAG, seedPeople, connect, nearest, GEN } from './model.js';
import { tickCiv, civTail } from './civ.js';
import { initWar, tickWar, REALM } from './war.js';
import { Regiments, ST } from './armies.js';
import { makeBeacons, tickBeacons, wards, wardAt, wizardsOf } from './beacons.js';
import { tickJobs, tickPosts, reviewLaws, lawDay } from './law.js';
import { rngOf } from '../lore/fragments.js';
import { makeWarlord } from './warlords.js';

export const WORLD_VERSION = 1;
export function createWorld(seed, { spawn = { x: 0, z: 0 }, radius, sites, awake = false } = {}) {
  const { S, R } = generate(seed, { spawn, radius, sites });
  const W = { v: WORLD_VERSION, mv: MODEL_VERSION, seed: seed | 0, spawn, hour: 0, S, R, C: new Caravans(), G: null, ev: [], laws: {}, jobs: [], posts: [], scouts: [], banished: false };
  initWar(W, seed, spawn);
  if (awake) W.awakeAt = 0;                 // tests and dev: the dark awake from the first hour (as before the gate)
  W.beacons = makeBeacons(seed, spawn);
  W.G = Grid.of(S);
  W.wardAt = (x, z) => wardAt(W, x, z);
  return W;
}
export function worldHour(W, ctx = {}) {
  const ph = hourPhases(W);
  for (let k = 0; k < ph; k++) worldPhase(W, ctx, k);
  return W.ev;
}
// one hour in phases (the live glue runs one phase a game tick): civ in slices, the daughters and caravans, then the
// war, then the rest. Same order and results as one whole hour; performance owner 2026-11-29: slices of 250 (was 800)
// and the whole-world daughters/caravans pass on its own phase keep each tick's share near 1-2 ms on an M1
export const CIV_SLICE = 250;
export const hourPhases = W => Math.max(1, Math.ceil(W.S.n / CIV_SLICE)) + 3;
export function worldPhase(W, ctx, k) {
  const nc = Math.max(1, Math.ceil(W.S.n / CIV_SLICE));
  if (k === 0) { W.ev.length = 0; W.hour++; ctx.wards = wards(W); }
  if (k < nc) { tickCiv(W, 1, k * CIV_SLICE, k === nc - 1 ? Infinity : (k + 1) * CIV_SLICE, false); return false; }
  if (k === nc) { civTail(W, 1); return false; }
  if (k === nc + 1) { tickWar(W, 1, ctx); return false; }
  tickJobs(W, 1, ctx);
  tickPosts(W, 1, ctx);
  ctx.wizards = wizardsOf(W, ctx.pledgedSet);
  tickBeacons(W, ctx);
  W.obeyed = 0;
  if (W.hour % 24 === 0) { W.obeyed = reviewLaws(W, ctx); lawDay(W, ctx); }
  return true;      // the hour is done
}
// catch up hours (after loading, or a long sleep): coarse but bounded
export function catchUp(W, hours, ctx = {}, max = 72) {
  const n = Math.min(max, Math.max(0, hours | 0)), all = [];
  for (let h = 0; h < n; h++) { worldHour(W, ctx); for (const e of W.ev) if (e.t !== 'depart' && e.t !== 'caravan') all.push(e); }
  return all;
}

export function registerSettlement(W, o) {
  const S = W.S, snap = o.snap ?? 260;
  const j = nearest(S, W.G, o.x, o.z, snap, i => !(S.flags[i] & FLAG.seat) && (!!(S.flags[i] & FLAG.deep) === !!o.deep));
  const flags = (o.faction === 'evil' ? FLAG.evil : 0) | (o.deep ? FLAG.deep : 0) | (o.real ? FLAG.real : 0);
  const kind = typeof o.kind === 'string' ? (KIND[o.kind] ?? KIND.village) : (o.kind ?? KIND.village);
  if (j >= 0) {
    // the generator knows better where it stands and what it is
    const px = S.x[j], pz = S.z[j];
    S.x[j] = o.x; S.z[j] = o.z; if (o.y !== undefined) S.y[j] = o.y;
    if (o.kind !== undefined && !(S.flags[j] & FLAG.visited)) S.kind[j] = kind;
    S.flags[j] |= flags; if (o.link) S.link[j] = o.link;
    if (o.state === 'fallen' && !(S.flags[j] & FLAG.visited)) { S.flags[j] |= FLAG.ruined; S.child[j] = S.student[j] = S.adult[j] = S.elder[j] = 0; }
    if (!W.G?.move?.(j, px, pz, o.x, o.z)) rebuildGrid(W);   // (moved in place: the grid Grid.of would build)
    return j;
  }
  const r = rngOf(o.seed ?? ((o.x * 73856093) ^ (o.z * 19349663)));
  const ppl = o.pop ? { child: o.pop * 0.22, student: o.pop * 0.08, adult: o.pop * 0.55, elder: o.pop * 0.15 } : seedPeople(kind, r);
  const pop = ppl.child + ppl.student + ppl.adult + ppl.elder;
  const i = S.add({ x: o.x, z: o.z, y: o.y ?? 0, kind, flags, link: o.link ?? null, seed: o.seed ?? ((o.x * 31 + o.z * 17) | 0), ...ppl,
    food: pop * 6, wood: pop * 2, stone: pop * 2, goods: pop * 1.5, emerald: pop * 0.5, houses: Math.ceil(pop / 4.2), school: kind >= 1 ? Math.ceil(ppl.student * 1.2) : 0, fields: Math.ceil(ppl.adult * 0.45),
    walls: kind >= KIND.castle ? 0.8 : 0.1, militia: ppl.adult * 0.08, prosper: 0.45, light: o.faction === 'evil' ? 0 : 0.4, founded: W.hour, owner: -1 });
  W.G.put(i, o.x, o.z);
  connect(S, W.R, i, W.G);   // (W.G is Grid.of(S) here: every cell's list ascending, i the last)
  return i;
}
export function rebuildGrid(W) { W.G = Grid.of(W.S); }
// a save from before the gate (round 1: warlords rose on day five whatever you did): the dark goes back to sleep. Its
// lords and hosts are gone (they rise again, in order, once your village has 50), their seats are empty, what they
// held is free; the settlements, roads, laws and your standing are kept.
export function latent(W) {
  const S = W.S, A = W.A;
  for (const l of W.lords) if (l.sid >= 0 && l.sid < S.n) S.alive[l.sid] = 0;
  for (let a = 0; a < A.n; a++) if (A.alive[a] && A.owner[a] >= 0) A.kill(a);
  for (let i = 0; i < S.n; i++) if (S.owner[i] >= 0) S.owner[i] = -1;
  W.lords = []; W.awakeAt = null; W.nextLordAt = 0;
  return W;
}

// ---------- what the kingdom is ----------
export function realmTotals(W, pledgedSet) {
  const S = W.S, A = W.A; let people = 0, wizards = 0, soldiers = 0, settlements = 0;
  for (const i of pledgedSet || []) if (S.alive[i]) { settlements++; people += S.pop(i); wizards += S.wizard[i]; }
  for (let a = 0; a < A.n; a++) if (A.alive[a] && A.owner[a] === REALM) soldiers += A.count[a];
  return { settlements, people: Math.round(people), wizards: Math.round(wizardsOf(W, pledgedSet)), soldiers: Math.round(soldiers) };
}

// ---------- save / load ----------
export function saveWorld(W) {
  return {
    v: WORLD_VERSION, mv: MODEL_VERSION, seed: W.seed, spawn: W.spawn, hour: W.hour,
    S: W.S.save(), R: W.R.save(), C: W.C.save(), A: W.A.save(),
    lords: W.lords.map(l => ({ id: l.id, seat: { x: l.seat.x, z: l.seat.z, site: l.seat.site || null }, risen: l.risen, fallen: l.fallen, banished: l.banished, fell: l.fell, wrath: l.wrath, deeds: l.deeds, muster: Math.round(l.muster), war: l.war, rest: l.rest, won: l.won, lost: l.lost, sid: l.sid, lieutenants: l.lieutenants.map(x => x.alive) })),
    nextLordAt: W.nextLordAt, awakeAt: W.awakeAt ?? null, beacons: W.beacons, banished: W.banished,
    laws: W.laws, jobs: W.jobs, posts: W.posts, scouts: W.scouts, nextJob: W.nextJob || 0, nextCaravan: W.nextCaravan || 0, colonies: W.colonies || [],
  };
}
export function loadWorld(o) {
  if (!o || o.v !== WORLD_VERSION || o.mv !== MODEL_VERSION || !o.S) return null;
  const W = { v: WORLD_VERSION, mv: MODEL_VERSION, seed: o.seed | 0, spawn: o.spawn || { x: 0, z: 0 }, hour: o.hour | 0, S: Settlements.load(o.S), R: Roads.load(o.R), C: Caravans.load(o.C), ev: [],
    laws: o.laws || {}, jobs: o.jobs || [], posts: o.posts || [], scouts: o.scouts || [], banished: o.banished || false, nextJob: o.nextJob || 0, nextCaravan: o.nextCaravan || 0, colonies: o.colonies || [] };
  initWar(W, W.seed, W.spawn);
  W.A = Regiments.load(o.A);
  // regiments that stood in as real soldiers when the game was saved are back in the model (they were never again
  // ticked before: ST.live is the live glue's, and the glue starts empty): yours garrison, a host marches on
  for (let a = 0; a < W.A.n; a++) if (W.A.alive[a] && W.A.state[a] === ST.live) W.A.state[a] = W.A.owner[a] === REALM ? ST.garrison : ST.march;
  W.nextLordAt = o.nextLordAt ?? W.nextLordAt;
  W.awakeAt = o.awakeAt === undefined ? 'migrate' : o.awakeAt;
  // the warlords are regenerated from the seed; their live state comes from the save
  return finishLoad(W, o);
}
function finishLoad(W, o) {
  W.lords = (o.lords || []).map(s => { const l = makeWarlord(W.seed, s.id, W.spawn); if (s.seat) Object.assign(l.seat, s.seat); Object.assign(l, { risen: s.risen, fallen: s.fallen, banished: s.banished, fell: s.fell, wrath: s.wrath || 0, deeds: s.deeds || [], muster: s.muster || 0, war: s.war || null, rest: s.rest || 0, won: s.won || 0, lost: s.lost || 0, sid: s.sid }); (s.lieutenants || []).forEach((a, k) => { if (l.lieutenants[k]) l.lieutenants[k].alive = a; }); return l; });
  W.beacons = Array.isArray(o.beacons) && o.beacons.length ? o.beacons : makeBeacons(W.seed, W.spawn);
  if (W.awakeAt === 'migrate') latent(W);
  W.G = Grid.of(W.S);
  W.wardAt = (x, z) => wardAt(W, x, z);
  return W;
}
export { GEN, KIND, FLAG, REALM };
