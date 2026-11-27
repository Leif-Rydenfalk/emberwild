// Towns and cities in the world (the structures builder's procedural towns) as running economies (economy.js):
// discovery from the world plan, the town's settlement record (shared with the folk system so its people trade
// and walk like any folk), live workers per building near players, caravans on the roads between towns, and the
// bridge from a town's shortages to the classic offers' demand. DOM-free.
//
// The town planner's output is read by duck typing (it was being written alongside):
//   site.kind | site.type in TOWN_KINDS, or site.town
//   buildings: site.town.buildings | plan.town.buildings | site.buildings | plan.pieces  ([{ role | tag, box, door }])
//   state: site.state | site.town.state | plan.town.state | plan.story.townState  ('fallen' | 'rebuilding' | 'thriving')
//   market: site.market | the centre of the first market piece | the site centre
import { BY_NAME as B } from '../blocks.js';
import { newEconomy, economyHour, economyDay, econDemand, caravanLoad, travelHours, JOBS, STALL_PROFS, ITEM, GOODS, CARAVAN } from './economy.js';
import { setProfession, makeFolk } from '../mobs/folk.js';

export const TOWN_KINDS = /^(town|city|market_town|walled_town|hamlet_town|port_town)$/;
// the structures builder's towns (src/structgen/town.js) are settlement / village_ruin sites with site.size
// 'town' | 'city' (villages: 'village' | 'hamlet') and a site.town record { size, state, buildings: [{ role, box: [x0, y0, z0, x1, y1, z1],
// door: [dir, doorAt] }], centre: [x, y, z] }; villages carry a town record too but stay villages here
const BIG = /^(town|city)$/;
// every lived-in settlement with a town record runs as one (Leif: most settlements are alive from the start; villages
// get the same life at their own scale, LIVE_MAX.village)
export const isTown = st => !!st && (TOWN_KINDS.test(st.kind || st.type || '') || BIG.test(st.size || '') || !!st.town || !!st.plan?.town);
const DIRS4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];
// a box as {x0, y0, z0, x1, y1, z1} from either form
export function boxOf(b) {
  if (!b) return null;
  if (Array.isArray(b)) return { x0: Math.min(b[0], b[3]), y0: Math.min(b[1], b[4]), z0: Math.min(b[2], b[5]), x1: Math.max(b[0], b[3]), y1: Math.max(b[1], b[4]), z1: Math.max(b[2], b[5]) };
  return b.x0 !== undefined ? { x0: b.x0, y0: b.y0 ?? b.y, z0: b.z0, x1: b.x1, y1: b.y1 ?? (b.y0 ?? b.y) + 6, z1: b.z1 } : null;
}
// where a worker stands: outside the door (door: [dir, ...] on the wall's middle), else beside the box
export function doorOf(box, door) {
  if (!box) return null;
  const y = box.y0 + 1, mx = (box.x0 + box.x1) >> 1, mz = (box.z0 + box.z1) >> 1;
  const dir = Array.isArray(door) ? door[0] : typeof door === 'number' ? door : null;
  if (Array.isArray(door) && door.length === 3 && typeof door[0] === 'number' && typeof door[2] === 'number' && door[1] > 8) return door;   // a world position
  if (dir === null || dir === undefined || !DIRS4[dir]) return [mx, y, box.z1 + 1];
  const [dx, dz] = DIRS4[dir];
  return [dx ? (dx > 0 ? box.x1 + 1 : box.x0 - 1) : mx, y, dz ? (dz > 0 ? box.z1 + 1 : box.z0 - 1) : mz];
}
export function townBuildings(st) {
  const T = st.town || st.plan?.town;
  const list = T?.buildings || st.buildings || (st.plan?.pieces || []).map(p => ({ role: p.tag, box: p }));
  return list.map(b => { const box = boxOf(b.box || (b.x0 !== undefined ? b : null)); return { role: String(b.role || b.tag || b.kind || 'house'), type: b.type, box, door: doorOf(box, b.door), doorDir: Array.isArray(b.door) && b.door.length <= 2 ? b.door[0] : undefined, ruined: b.ruined }; });
}
export function townState(st) { return st.town?.state || st.plan?.town?.state || st.state || st.plan?.story?.townState || (st.living === false ? 'fallen' : 'thriving'); }
export function marketOf(st, buildings) {
  if (st.market) return st.market;
  const c = st.town?.centre || st.plan?.town?.centre; if (c) return c.slice();
  const m = buildings.find(b => /market|square|plaza/.test(b.role) && b.box);
  if (m) { const x = (m.box.x0 + m.box.x1) >> 1, z = (m.box.z0 + m.box.z1) >> 1; return [x, (m.box.y0 ?? m.box.y ?? st.y ?? 64), z]; }
  return [st.x, st.y ?? 64, st.z];
}
const GOOD_OF = new Map();
export function goodOfItem(id) {
  if (!GOOD_OF.size) for (const [g, n] of Object.entries(ITEM)) if (B[n] !== undefined && !GOOD_OF.has(B[n])) GOOD_OF.set(B[n], g);
  return id == null ? null : GOOD_OF.get(id) || null;
}
// a town's shortages on a folk's offers after a restock (raised only, bounded: economy.js econDemand)
export function applyEconDemand(E, v) { for (const o of v.offers || []) { const d = econDemand(E, o, goodOfItem); if (d > (o.demand || 0)) o.demand = d; } }
// the hour, by daylight; a day's growth every 24 hours
export function townHour(E, hourOfDay) {
  economyHour(E, hourOfDay >= 6 && hourOfDay < 18);
  if (E.hours % 24 === 0) economyDay(E);
  return E;
}
// live workers near players: one folk per job slot of the standing buildings closest to a player (bounded)
export const LIVE_CAP = 24;
export function staffLive(s, E, near, seed = 1) {
  const live = s.folk.filter(v => v.alive && v.econJob);
  const want = [];
  for (const b of E.b) {
    if (b.ruined || !b.job || !b.box) continue;
    const cx = (b.box.x0 + b.box.x1) >> 1, cz = (b.box.z0 + b.box.z1) >> 1;
    const d = near(cx, cz); if (d > 64) continue;
    for (let k = 0; k < JOBS[b.job].slots; k++) want.push({ b, k, d });
  }
  want.sort((a, c) => a.d - c.d);
  const cap = Math.min(LIVE_CAP, E.pop);
  const keep = new Set();
  for (const w of want.slice(0, cap)) {
    const key = w.b.i + ':' + w.k; keep.add(key);
    if (live.some(v => v.econKey === key)) continue;
    const v = makeFolk(Math.imul(seed + w.b.i * 31 + w.k, 2654435761) >>> 0, null, s.id);
    v.econJob = w.b.job; v.econKey = key; v.bld = w.b.i;
    const prof = w.b.job === 'merchant' ? STALL_PROFS[w.b.i % STALL_PROFS.length] : JOBS[w.b.job].prof;
    setProfession(v, prof);
    const bx = w.b.box, door = w.b.door || doorOf(bx, null);
    v.work = [door[0], door[1], door[2]]; v.want = null;
    s.folk.push(v);
  }
  // workers whose building is far from everyone, or more than the town has people: back into the town's count
  const gone = live.filter(v => !keep.has(v.econKey));
  for (const v of gone) { v.alive = false; v.gone = true; }
  s.folk = s.folk.filter(v => v.alive || !v.gone);
  return gone;
}
// caravans: the record of one on the road
// a caravan loads and waits at the gate for its way along the roads (gen.roadRoute, asked off the frame); it sets
// out when the way is known, or straight across the land when there is no road between the towns
export function departCaravan(A, B, sa, sb, ticks, HOUR) {
  const load = caravanLoad(A, B, CARAVAN.cap); if (!load) return null;
  A.stock[load.good] -= load.n;
  const d = Math.hypot(sb.bell[0] - sa.bell[0], sb.bell[2] - sa.bell[2]);
  return { id: sa.id + '>' + sb.id + '@' + ticks, from: sa.id, to: sb.id, a: sa.bell.slice(), b: sb.bell.slice(), good: load.good, n: load.n, t0: ticks, eta: ticks + travelHours(d) * HOUR, prog: 0, d, wait: true, asked: ticks };
}
// the way is known: the caravan sets out along it (len: blocks of road)
export function setOut(c, route, ticks, HOUR) {
  c.wait = false; c.t0 = ticks; c.ri = 0;
  if (route?.pts?.length > 1) { ROUTES.set(c.id, route.pts); c.d = route.len || route.pts.length; c.roads = true; }
  c.eta = ticks + travelHours(c.d) * HOUR;
  return c;
}
// routes are kept here, not in the save (a few thousand points each); after a load they are asked again
export const ROUTES = new Map();
export function caravanAt(c) {
  const P = ROUTES.get(c.id);
  if (P) return P[Math.min(P.length - 1, Math.max(0, Math.round(c.prog * (P.length - 1))))].slice();
  return [Math.round(c.a[0] + (c.b[0] - c.a[0]) * c.prog), c.a[1], Math.round(c.a[2] + (c.b[2] - c.a[2]) * c.prog)];
}
// a walking caravan: where along the road it is (the nearest point a little ahead of the last), and the point to
// walk to (a few blocks further on, so it follows the road's bends without stepping on every block)
export function routeStep(c, x, z, ahead = 6) {
  const P = ROUTES.get(c.id); if (!P) return { target: c.b, prog: null };
  let i = c.ri || 0, best = i, bd = Infinity;
  for (let k = Math.max(0, i - 4); k < Math.min(P.length, i + 40); k++) { const d = (P[k][0] - x) ** 2 + (P[k][2] - z) ** 2; if (d < bd) { bd = d; best = k; } }
  if (bd > 36) for (let k = 0; k < P.length; k++) { const d = (P[k][0] - x) ** 2 + (P[k][2] - z) ** 2; if (d < bd) { bd = d; best = k; } }   // lost the road (just appeared, pushed off): find it again
  c.ri = best;
  return { target: P[Math.min(P.length - 1, best + ahead)], prog: best / (P.length - 1), off: Math.sqrt(bd) };
}
export function arriveCaravan(A, B, c) {
  if (!B) return 0;
  B.stock[c.good] = (B.stock[c.good] || 0) + c.n;
  const v = c.n * GOODS[c.good].coin;
  B.coin = Math.max(0, B.coin - v); if (A) { A.coin += v * 1.1; A.caravans++; }
  return c.n;
}
export { newEconomy };
