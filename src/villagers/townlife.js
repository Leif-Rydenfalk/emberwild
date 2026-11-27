// Town life near players. Leif: "so much more life going on in towns, and mobs; towns should be sprawling."
// A town's people are counted by its economy; this decides who is out in the streets near a player, hour by hour,
// and where: workers at their buildings, a market crowd at midday, children playing on the squares, guards walking
// the walls and gates, merchants pushing between store and stall, revellers at the inns and fires in the evening,
// the whole town on its square on a festival day; animals in the pens and the streets (dogs, cats, hens, horses
// tied at the inns). Up to LIVE_MAX folk in a city, fewer in a town; those far from every player run a cheap AI
// (index.js LOD). Pure: slots in, slots out. activity() is the summary the town soundscape reads.

export const LIVE_MAX = { city: 80, town: 48, village: 24 };
export const NEAR = 72;                               // only buildings this close to a player get folk
export const ANIMALS_MAX = { city: 16, town: 10, village: 6 };
// the hour's routine from folk time (0 dawn .. 24000): shares of the live folk per role
export function routineAt(time, festival = false, market = false, famine = false) {
  const r = routine0(time, festival);
  if (market && r.phase === 'market') { r.shopper = 0.5; r.worker = 0.22; r.phase = 'market day'; }   // the market day: crowds and haggling
  if (famine) { r.shopper *= 0.3; r.child *= 0.5; r.reveller *= 0.3; r.festive = 0; }   // a hungry town keeps in
  return r;
}
function routine0(time, festival) {
  const t = ((time % 24000) + 24000) % 24000;
  // resident: someone at home (cooking at the hearth in the morning, eating at the table in the evening, asleep in
  // bed at night); the others are out
  if (festival && t >= 3000 && t < 11500) return { phase: 'festival', worker: 0.1, shopper: 0.2, child: 0.15, guard: 0.1, merchant: 0.05, reveller: 0.0, festive: 0.35, resident: 0.05 };
  if (t < 2000) return { phase: 'morning', worker: 0.35, shopper: 0.05, child: 0.08, guard: 0.12, merchant: 0.1, reveller: 0, festive: 0, resident: 0.3 };
  if (t < 4000) return { phase: 'work', worker: 0.45, shopper: 0.12, child: 0.12, guard: 0.1, merchant: 0.11, reveller: 0, festive: 0, resident: 0.1 };
  if (t < 8000) return { phase: 'market', worker: 0.32, shopper: 0.33, child: 0.12, guard: 0.08, merchant: 0.08, reveller: 0, festive: 0, resident: 0.07 };
  if (t < 9000) return { phase: 'work', worker: 0.45, shopper: 0.12, child: 0.12, guard: 0.1, merchant: 0.11, reveller: 0, festive: 0, resident: 0.1 };
  if (t < 12000) return { phase: 'evening', worker: 0.04, shopper: 0.03, child: 0.06, guard: 0.12, merchant: 0.02, reveller: 0.38, festive: 0, resident: 0.35 };
  return { phase: 'night', worker: 0, shopper: 0, child: 0, guard: 0.2, merchant: 0, reveller: 0.04, festive: 0, resident: 0.76 };   // most are home, asleep
}
// how many are out: a share of the people (more by day), capped by the town's size
export function liveCount(pop, size, time, famine = false) {
  const r = routineAt(time), cap = LIVE_MAX[size] || LIVE_MAX.town;
  const share = (r.phase === 'night' ? 0.14 : r.phase === 'evening' ? 0.22 : 0.28) * (famine ? 0.5 : 1);
  return Math.max(0, Math.min(cap, Math.round(pop * share)));
}
const centreOf = b => [(b.box.x0 + b.box.x1) >> 1, b.box.y0 + 1, (b.box.z0 + b.box.z1) >> 1];
const RX = { stall: /market|stall|shop|trader/, inn: /\binn\b|tavern|brew|hall/, square: /square|plaza|fountain|well|market/, wall: /wall|gate|tower|keep|barrack|watch/, store: /store|granary|warehouse|mill|barn/, pen: /barn|stable|pasture|fold|pen|farm/, house: /house|cottage|hut|home|townhouse/ };
// the town's places near players: buildings by kind, each with its spot and its distance to the nearest player
export function placesNear(b, near, centre) {
  const P = { stall: [], inn: [], square: [], wall: [], store: [], pen: [], house: [], work: [] };
  for (const x of b) {
    if (!x.box || x.ruined) continue;
    const c = centreOf(x), d = near(c[0], c[2]); if (d > NEAR) continue;
    const spot = x.door || c, it = { b: x, spot, d };
    for (const k in RX) if (RX[k].test(x.role)) P[k].push(it);
    if (x.job) P.work.push(it);
  }
  if (centre && near(centre[0], centre[2]) <= NEAR) P.square.push({ b: null, spot: [centre[0], centre[1] + 1, centre[2]], d: near(centre[0], centre[2]) });
  for (const k in P) P[k].sort((a, c) => a.d - c.d);
  return P;
}
// the slots wanted now: [{ key, role, spot, patrol?, job?, b? }]; keys are stable so the same folk stay out
export function slotsFor(E, size, time, near, centre, festival = false, market = false) {
  const n = liveCount(E.pop, size, time, !!E.famine), r = routineAt(time, festival, market, !!E.famine), P = placesNear(E.b, near, centre), out = [];
  if (!n) return out;
  const pick = (list, k) => list.length ? list[k % list.length] : null;
  const add = (role, count, from, extra = {}) => { for (let k = 0; k < count; k++) { const it = pick(from, k); if (!it) return; out.push({ key: role + ':' + (it.b?.i ?? 'c') + ':' + Math.floor(k / Math.max(1, from.length)), role, spot: it.spot, b: it.b, ...extra }); } };
  const share = k => Math.round(n * r[k]);
  // workers: one per job slot of the nearest buildings
  const wk = [];
  for (const it of P.work) for (let s = 0; s < (it.b.size || 1) && wk.length < share('worker'); s++) wk.push({ key: 'worker:' + it.b.i + ':' + s, role: 'worker', spot: it.spot, b: it.b, job: it.b.job });
  out.push(...wk);
  add('shopper', share('shopper'), P.stall.length ? P.stall : P.square);
  add('child', share('child'), P.square.length ? P.square : P.house);
  add('merchant', share('merchant'), P.store.length ? P.store : P.stall, { patrol: P.stall.slice(0, 4).map(x => x.spot) });
  add('reveller', share('reveller'), P.inn.length ? P.inn : P.square);
  add('festive', share('festive'), P.square);
  const walls = P.wall.length ? P.wall : P.house.slice(0, 6);
  add('guard', share('guard'), walls, { patrol: walls.slice(0, 6).map(x => x.spot) });
  // the people at home: a house each (its bed, hearth and table, found by index.js homeSpots), nearest houses first
  const homes = P.house.filter(it => it.b.home !== null);
  for (let k = 0; k < Math.min(share('resident'), homes.length * 2); k++) { const it = homes[k % homes.length]; out.push({ key: 'resident:' + it.b.i + ':' + Math.floor(k / homes.length), role: 'resident', spot: it.spot, b: it.b, home: it.b.home || null }); }
  return out.slice(0, LIVE_MAX[size] || LIVE_MAX.town);
}
// animals: in the pens (sheep, cows, pigs, hens, goats), dogs and cats in the streets, horses tied at the inns
export const PEN = ['woolback', 'lowhorn', 'snoutling', 'cluckling', 'craghorn'];
export function animalSlots(E, size, near, time) {
  const P = placesNear(E.b, near, null), cap = ANIMALS_MAX[size] || 8, pen = [], tied = [], yard = [], street = [];
  for (const [i, it] of P.pen.slice(0, 4).entries()) for (let k = 0; k < 2; k++) { const stable = /stable/.test(it.b.role); pen.push(stable ? { key: 'stable:' + it.b.i + ':' + k, type: 'dunrunner', spot: it.spot, tied: true } : { key: 'pen:' + it.b.i + ':' + k, type: PEN[(it.b.i + k + i) % PEN.length], spot: it.spot, pen: it.b.box }); }
  for (const it of P.inn.slice(0, 2)) tied.push({ key: 'horse:' + it.b.i, type: 'dunrunner', spot: it.spot, tied: true });
  for (const [i, it] of P.house.slice(0, 6).entries()) (i % 3 === 2 ? yard : street).push(i % 3 === 2 ? { key: 'hen:' + it.b.i, type: 'cluckling', spot: it.spot, street: true } : { key: (i & 1 ? 'cat:' : 'dog:') + it.b.i, type: i & 1 ? 'hearthcat' : 'greymaw', spot: it.spot, street: true });
  const night = routineAt(time).phase === 'night';
  const mix = [];   // take from each kind in turn so a small cap still shows pens, horses, hens and the dogs and cats
  for (let k = 0; mix.length < cap && k < 12; k++) for (const l of [pen, tied, yard, street]) if (l[k] && mix.length < cap) mix.push(l[k]);
  return mix.filter(a => !night || !a.street || a.type === 'hearthcat');
}
// a festival: a thriving town holds one now and then (about one day in six), from mid-morning into the evening
export function festivalDay(seed, day, prosperity) { const h = (Math.imul((seed ^ Math.imul(day + 3, 0x9e3779b1)) >>> 0, 2654435761) >>> 0) / 4294967296; return prosperity > 0.55 && h < 0.17; }
// what is going on, for the town soundscape: counts by role and building, and where the crowds are
export function activity(slots, live, phase) {
  const counts = {}, byBuilding = {}, cells = new Map();
  for (const s of slots) { counts[s.role] = (counts[s.role] || 0) + 1; if (s.b) byBuilding[s.b.i] = { role: s.b.role, n: (byBuilding[s.b.i]?.n || 0) + 1 }; }
  for (const p of live) { const k = (p[0] >> 3) + ',' + (p[2] >> 3); const c = cells.get(k) || { x: 0, y: 0, z: 0, n: 0, kind: p[3] }; c.x += p[0]; c.y += p[1]; c.z += p[2]; c.n++; cells.set(k, c); }
  const crowds = [...cells.values()].filter(c => c.n >= 3).map(c => ({ x: c.x / c.n, y: c.y / c.n, z: c.z / c.n, n: c.n, kind: c.kind })).sort((a, b) => b.n - a.n);
  return { phase, counts, byBuilding, crowds, out: live.length };
}
// market days: every third day (by the town), the stalls draw crowds from mid-morning to mid-afternoon
export const marketDay = (id, day) => ((day + (id | 0)) % 3 + 3) % 3 === 0;
// windmills of a town (type windmill, or a tall mill): the hub and the face its sails turn on (structgen/buildings.js
// windmill: sails on the face opposite the door, hub one below the tower top), for the art side's turning sails
const D4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];
export function millsOf(b) {
  const out = [];
  for (const x of b) {
    if (!x.box || x.ruined || !/windmill|\bmill\b/.test(x.role + ' ' + (x.type || '')) || (x.type && x.type !== 'windmill')) continue;
    if (!x.type && x.box.y1 - x.box.y0 < 12) continue;     // a watermill or a low mill house: no sails
    const cx = (x.box.x0 + x.box.x1) >> 1, cz = (x.box.z0 + x.box.z1) >> 1, dir = x.doorDir ?? 2, [dx, dz] = D4[dir] || D4[2];
    const fh = x.box.y1 - x.box.y0 - 4;
    out.push({ i: x.i, hub: [cx - dx * 4, x.box.y0 + fh - 1, cz - dz * 4], face: [-dx || 0, -dz || 0], working: false });
  }
  return out;
}
