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
export const isTown = st => !!st && (TOWN_KINDS.test(st.kind || st.type || '') || !!st.town);
export function townBuildings(st) {
  const list = st.town?.buildings || st.plan?.town?.buildings || st.buildings || (st.plan?.pieces || []).map(p => ({ role: p.tag, box: p, door: p.door }));
  const fromPieces = !(st.town?.buildings || st.plan?.town?.buildings || st.buildings);
  return list.map((b, i) => ({ role: b.role || b.tag || b.kind || 'house', box: b.box || (b.x0 !== undefined ? b : null), door: b.door || null, ruined: b.ruined, piece: fromPieces ? i : b.piece }));
}
export function townState(st) { return st.state || st.town?.state || st.plan?.town?.state || st.plan?.story?.townState || (st.living === false ? 'fallen' : 'thriving'); }
export function marketOf(st, buildings) {
  if (st.market) return st.market;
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
    const bx = w.b.box, door = w.b.door || [(bx.x0 + bx.x1) >> 1, (bx.y0 ?? bx.y ?? s.bell[1]), bx.z1 + 1];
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
export function departCaravan(A, B, sa, sb, ticks, HOUR) {
  const load = caravanLoad(A, B, CARAVAN.cap); if (!load) return null;
  A.stock[load.good] -= load.n;
  const d = Math.hypot(sb.bell[0] - sa.bell[0], sb.bell[2] - sa.bell[2]);
  return { id: sa.id + '>' + sb.id + '@' + ticks, from: sa.id, to: sb.id, a: sa.bell.slice(), b: sb.bell.slice(), good: load.good, n: load.n, t0: ticks, eta: ticks + travelHours(d) * HOUR, prog: 0, d };
}
export function arriveCaravan(A, B, c) {
  if (!B) return 0;
  B.stock[c.good] = (B.stock[c.good] || 0) + c.n;
  const v = c.n * GOODS[c.good].coin;
  B.coin = Math.max(0, B.coin - v); if (A) { A.coin += v * 1.1; A.caravans++; }
  return c.n;
}
export const caravanAt = c => [Math.round(c.a[0] + (c.b[0] - c.a[0]) * c.prog), c.a[1], Math.round(c.a[2] + (c.b[2] - c.a[2]) * c.prog)];
export { newEconomy };
