// Estates: every base keeps producing while you are away, at the rate it really produced while you were there (Leif
// 2026-11-29: "The point is that you automate and become irrelevant and fight the bigger kingdom. You need millions of
// workers to feed your armies ... People in Minecraft already create insane farms, and here they are extremely
// valuable to grow your kingdom." and "it's very efficiently calculated with averages and available resources when you
// leave, so you can have basically as many bases as you wish").
//
//   yours     only chests that were placed after the world was made (world.modified: you, or your folk's stores)
//             count; a generated chest of a structure near a base (loot you opened, junk you left in it) is never
//             measured, never caught up and never refilled (Leif 2026-12-01: "these are just chests I've looted").
//   measure   near a base (loaded), every ESTATE.every ticks: the items in the chests within ESTATE.R of it (any
//             design: hopper lines, water streams, villagers' stores, a kitchen) against the last count, less what
//             your own inventory gave or took in between (putting your mined stone away is not production; a hopper
//             filling a chest from a farm is). Per item a rate per game hour (a slow average), and the chest it lands in.
//   away      when you leave (another dimension or ESTATE.away blocks off), the hour is noted; when you come back and
//             the base is loaded again, rate x hours (at most ESTATE.maxH) goes into those chests, as much as fits
//             (a full chest is a full chest), so an automatic farm counts fully while it is unloaded.
//   kingdom   food produced at a base feeds its settlement in the world model (W.S.food of the settlement nearest the
//             base) every hour whether you are near or not: farms feed people, people feed armies.
// Cost: one pass over the block entities near a base every ~half game hour (idle time), a few small maps; nothing per
// frame. State per player in standing's bucket (B.estates), plain JSON.
import { ITEMS, BLOCKS } from '../blocks.js';
import { editedAt } from '../villagers/claims.js';

export const ESTATE = { R: 40, away: 192, every: 600, maxH: 72, keep: 16, ema: 0.35, minRate: 0.05, hourTicks: 1000 };
// what feeds people (food points per item): classic foods by their hunger value, crops a little
const FOOD = new Map();
export function foodOf(id) {
  let f = FOOD.get(id); if (f !== undefined) return f;
  const d = ITEMS[id] || BLOCKS[id], n = d?.name || '';
  f = Number.isFinite(d?.food) ? d.food : /^(wheat|carrot|potato|beetroot|melon_slice|sweet_berries|apple)$/.test(n) ? 1 : /^hay_bale$/.test(n) ? 9 : 0;
  FOOD.set(id, f); return f;
}
// what a standing order (src/realm/orders.js) put into chests is not the base's own production: it is caught up by the
// order itself (with its real constraints), so the estates leave it out of their rates (no counting it twice)
const ORDERED = new Map();
export function notProduced(id, n) { if (n > 0) ORDERED.set(id, (ORDERED.get(id) || 0) + n); }
function lessOrdered(prod) { if (!ORDERED.size) return prod; for (const id in prod) { const k = ORDERED.get(+id) || 0; if (k) prod[id] = Math.max(0, prod[id] - k); if (!(prod[id] > 0)) delete prod[id]; } ORDERED.clear(); return prod; }
export const estateKey = b => Math.floor(b.x / 16) + ',' + Math.floor(b.z / 16);

// ---- pure: one measurement. prev/now: { id: count } in the chests; inv0/inv1: the player's inventory counts
// -> production { id: n } (only what the chests gained that your inventory did not give)
export function produced(prev, now, inv0 = {}, inv1 = {}) {
  const out = {};
  for (const id in now) {
    const dc = now[id] - (prev[id] || 0); if (dc <= 0) continue;
    const di = (inv1[id] || 0) - (inv0[id] || 0);        // negative: you put it there
    const p = Math.min(dc, dc + di);
    if (p > 0) out[id] = p;
  }
  return out;
}
// fold production over h hours into the rates (per hour, slow average; what stopped decays away)
export function foldRates(rates, prod, h) {
  if (!(h > 0)) return rates;
  const a = ESTATE.ema;
  for (const id in rates) if (!(id in prod)) { rates[id] *= (1 - a); if (rates[id] < ESTATE.minRate) delete rates[id]; }
  for (const id in prod) rates[id] = +(((rates[id] || 0) * (1 - a) + a * prod[id] / h)).toFixed(4);
  return rates;
}
// what is owed after h hours away -> { id: n } (whole items)
export function owed(rates, h) {
  const out = {}, H = Math.min(ESTATE.maxH, Math.max(0, h));
  for (const id in rates) { const n = Math.floor(rates[id] * H); if (n > 0) out[id] = n; }
  return out;
}
// put n of id into a chest's items (27 slots), as much as fits -> how many went in
export function fill(items, id, n) {
  const max = ITEMS[id]?.maxStack || BLOCKS[id]?.maxStack || 64; let left = n;
  for (const s of items) { if (!left) break; if (s && s.id === id && !s.ench && !s.ess && s.n < max) { const k = Math.min(max - s.n, left); s.n += k; left -= k; } }
  for (let i = 0; i < items.length && left > 0; i++) if (!items[i]) { const k = Math.min(max, left); items[i] = { id, n: k }; left -= k; }
  return n - left;
}
export const foodRate = rates => { let f = 0; for (const id in rates) f += rates[id] * foodOf(+id); return f; };

// ---------- live ----------
const RE = /^0:(-?\d+),(-?\d+),(-?\d+)$/;
function chestsNear(g, b) {
  const out = [];
  for (const [k, be] of g.blockEntities || []) {
    const items = be?.items; if (!Array.isArray(items)) continue;
    const m = RE.exec(k); if (!m) continue;
    const x = +m[1], y = +m[2], z = +m[3];
    if (Math.abs(x - b.x) > ESTATE.R || Math.abs(z - b.z) > ESTATE.R || Math.abs(y - b.y) > 48) continue;
    if (editedAt(g.world, x, y, z) === false) continue;   // a generated chest (loot you found) is not your storage (Leif 2026-12-01)
    out.push([k, items]);
  }
  return out;
}
function countsOf(list, where = null) {
  const c = {};
  for (const [k, items] of list) for (const s of items) if (s && s.n > 0 && !s.ench) { c[s.id] = (c[s.id] || 0) + s.n; if (where) where[s.id] = k; }
  return c;
}
function invCounts(p) { const c = {}; for (const s of p?.inv || []) if (s && s.n > 0) c[s.id] = (c[s.id] || 0) + s.n; return c; }

// e = { x, y, z, rates {}, sink {}, last {} | null, inv {} | null, at tick, away hour | null, food }
export function tickEstates(g, list, bases, W, nearestOwn) {
  const p = g.player, t = g.ticks | 0, hour = t / ESTATE.hourTicks, dim = g.world?.dim | 0;
  for (const b of bases) { const k = estateKey(b); if (!list[k]) list[k] = { x: b.x, y: b.y, z: b.z, rates: {}, sink: {}, last: null, inv: null, at: t, away: null, food: 0 }; }
  const keys = Object.keys(list);
  if (keys.length > ESTATE.keep) { keys.sort((a, b) => (list[a].at || 0) - (list[b].at || 0)); for (const k of keys.slice(0, keys.length - ESTATE.keep)) delete list[k]; }
  const out = [];
  for (const k in list) {
    const e = list[k], d = p?.pos && dim === 0 ? Math.hypot(p.pos.x - e.x, p.pos.z - e.z) : Infinity;
    const loaded = d < ESTATE.away && g.world?.loadedAt?.(Math.floor(e.x), Math.floor(e.z));
    if (!loaded) { if (e.away == null) { e.away = hour; e.last = null; } continue; }
    const chests = chestsNear(g, e);
    if (e.away != null) {                                   // home again: what it made while you were gone
      const hours = hour - e.away, due = owed(e.rates, hours), got = {};
      const byKey = new Map(chests);
      for (const id in due) { const items = byKey.get(e.sink[id]) || chests[0]?.[1]; if (!items) continue; const n = fill(items, +id, due[id]); if (n) got[id] = n; }
      e.away = null; e.last = null;
      if (Object.keys(got).length) out.push({ t: 'estate', k, got, hours: Math.round(hours) });
    }
    if (e.last && t - e.at < ESTATE.every) continue;
    const where = {}, now = countsOf(chests, where), inv = invCounts(p);
    if (e.last) { const prod = lessOrdered(produced(e.last, now, e.inv || {}, inv)); foldRates(e.rates, prod, (t - e.at) / ESTATE.hourTicks); for (const id in prod) e.sink[id] = where[id]; }
    e.last = now; e.inv = inv; e.at = t;
    e.food = +foodRate(e.rates).toFixed(3);
  }
  // the kingdom: every hour, what the estates feed goes to the settlement each stands in (a farm feeds people)
  if (W && nearestOwn && t % ESTATE.hourTicks === 50) for (const k in list) { const e = list[k]; if (!(e.food > 0)) continue; const i = nearestOwn(e.x, e.z); if (i >= 0) W.S.food[i] += e.food; }
  return out;
}
