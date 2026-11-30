// Torn maps and tavern rumours (round 4). No words, no quest log.
//   quarters   a generated chest (HOOKS.loot) rarely holds one ragged quarter of a chart of a forgotten place: a fallen
//              castle, a manor, a ruined village or (failing those) an old beacon. The place is the one the generator
//              made for the chest's 1920-block region (a 3x3 block of landmark cells), so it is the same from the world
//              seed alone; which quarter a chest holds follows from its position, so the four lie in different chests
//              all over the region and you have to explore for them. Rarer away from ruins (CHEST.far) than near a
//              landmark (CHEST.near).
//   the table  at the cartography table two quarters of the same place join into a half, two halves (or half and quarter)
//              into the whole, and a whole becomes a drawn chart centred on the place with an X, sketching the land
//              (the explorer charts' way, parity navigate.js). Quarters of different places do not join. Registered with
//              navigate.js CARTO_OPS; the classic table operations are untouched.
//   rumours    stand a while (8-15 s) with two or more villagers about you in a tavern (or in a town in the evening)
//              holding a chart: the folk lean together and the chart learns one thing the world knows (src/realm): the
//              nearest warlord host (black banner), a caravan on the road (yellow), a ruin where people are lost
//              (white), a warlord's seat (black). A drawn chart gets the mark when it covers the spot; a blank chart
//              becomes a drawn chart centred on the rumour. Once per subject, and a cooldown per town.
// Data lives on the stack as stack.tear = { p: placeKey, x, z, kind, q: bitmask 1|2|4|8 } behind quarterOf / makeQuarter
// so it can move into item properties later (one item kind: 'torn_map').
import { BY_NAME as B } from '../blocks.js';
import { system, HOOKS } from '../registry.js';
import { hash3 } from '../noise.js';
import { MAPS, newMap, CARTO_OPS } from '../systems/parity/navigate.js';
import { townBuildings, isTown } from '../villagers/towns.js';
import { R } from './state.js';
import { FLAG } from './model.js';
import { lordAlive } from './war.js';

export const TEAR = { region: 1920, cell: 640, near: 0.06, far: 0.02, nearR: 140, full: 15 };
export const RUMOUR = { every: 20, dwellMin: 8, dwellSpan: 8, hostR: 1500, caravanR: 1500, ruinR: 1500, seatR: 3000, cooldown: 12000, folkR: 6, townR: 140, eveningFrom: 12500, eveningTo: 18500 };
const salt = g => ((g.gen?.seed ?? g.seed) | 0);
const FORGOTTEN = s => !!s && (s.kind === 'castle' || s.kind === 'manor' || s.kind === 'village_ruin' || s.state === 'fallen');

// ---------------------------------------------------------------- places
const placeCache = new Map();   // regionKey -> place | null
export function placeFor(g, x, z) {
  const rx = Math.floor(x / TEAR.region), rz = Math.floor(z / TEAR.region), sd = salt(g), key = sd + ':' + rx + ',' + rz;
  if (placeCache.has(key)) return placeCache.get(key);
  let place = null; const st = g.gen?.st, per = TEAR.region / TEAR.cell;   // 3 x 3 landmark cells
  if (st?._cell) {
    const start = Math.floor(hash3(rx, 7, rz, sd + 34012) * 9);
    for (let i = 0; i < 9 && !place; i++) {
      const k = (start + i * 4) % 9, gx = rx * per + (k % per), gz = rz * per + Math.floor(k / per);
      let s = null; try { s = st._cell('landmark', gx, gz); } catch { s = null; }
      if (FORGOTTEN(s)) place = { p: 'L' + rx + ',' + rz, x: Math.round(s.x), z: Math.round(s.z), kind: s.kind === 'castle' ? 'castle' : s.kind === 'manor' ? 'manor' : 'ruin' };
    }
  }
  if (!place) {   // an old beacon site of the region
    const cx = (rx + 0.5) * TEAR.region, cz = (rz + 0.5) * TEAR.region;
    let best = null, bd = Infinity;
    for (const b of R.W?.beacons || []) { const d = Math.hypot(b.x - cx, b.z - cz); if (d < TEAR.region && d < bd) { bd = d; best = b; } }
    if (best) place = { p: 'B' + best.id, x: best.x, z: best.z, kind: 'beacon' };
  }
  if (!place && !st?._cell) return null;   // no generator yet: not cached
  if (placeCache.size > 256) placeCache.clear();
  placeCache.set(key, place); return place;
}
// the quarter a chest at (x, y, z) may hold: { place, q (bitmask) } | null. Deterministic from the seed and position.
export function quarterAtChest(g, x, y, z) {
  const sd = salt(g), u = hash3(x, y, z, sd + 34010);
  if (u >= TEAR.near) return null;
  if (u >= TEAR.far) {   // the commoner chest rolls only near a landmark of a forgotten kind
    const st = g.gen?.st; let s = null; try { s = st?._cell?.('landmark', Math.floor(x / TEAR.cell), Math.floor(z / TEAR.cell)); } catch { s = null; }
    if (!FORGOTTEN(s) || Math.hypot(s.x - x, s.z - z) > TEAR.nearR) return null;
  }
  // the place itself is found later (placeFor reads up to 9 landmark cells, ~10 ms each when cold): a cached region
  // gives it now, else the quarter carries its region and the place is read in idle time / when the chart is made
  const rx = Math.floor(x / TEAR.region), rz = Math.floor(z / TEAR.region), key = sd + ':' + rx + ',' + rz;
  let place = placeCache.get(key);
  if (place === undefined) { place = null; if (g.idle) g.idle(() => placeFor(g, x, z), 'realm-tear-' + key); }
  if (place === null && placeCache.has(key) && !(R.W?.beacons?.length)) return null;   // a region known to hold no forgotten place
  return { place: place || { p: 'R' + rx + ',' + rz, rx, rz }, q: 1 << Math.floor(hash3(x, y, z, sd + 34011) * 4) };
}

// ---------------------------------------------------------------- the stack (one item kind, data behind these)
export const quarterOf = st => (st && st.id === B.torn_map && st.tear && st.tear.p ? { place: { p: st.tear.p, x: st.tear.x, z: st.tear.z, kind: st.tear.kind }, q: st.tear.q | 0 } : null);
export const makeQuarter = (place, q) => ({ id: B.torn_map, n: 1, tear: { p: place.p ?? ('R' + place.rx + ',' + place.rz), x: place.x, z: place.z, kind: place.kind, q } });
// the place a quarter's region holds (resolved late: a quarter made before its region was read carries only 'R<rx>,<rz>')
export function resolvePlace(g, place) {
  if (Number.isFinite(place?.x)) return place;
  const m = /^R(-?\d+),(-?\d+)$/.exec(place?.p || ''); if (!m) return null;
  const cx = (+m[1] + 0.5) * TEAR.region, cz = (+m[2] + 0.5) * TEAR.region;
  return placeFor(g, cx, cz) || { p: place.p, x: Math.round(cx), z: Math.round(cz), kind: 'old' };
}
export const partsOf = q => (q & 1) + ((q >> 1) & 1) + ((q >> 2) & 1) + ((q >> 3) & 1);

// ---------------------------------------------------------------- joining and the filled chart
const placeMaps = new Map();   // placeKey -> map id (a place's chart is one map; rumours mark it too)
export function chartOfPlace(g, place) {
  let id = placeMaps.get(place.p);
  if (id !== undefined && MAPS[id]) return id;
  id = newMap(g, place.x - 127, place.z - 127, 1, 0); const m = MAPS[id];
  m.x0 = place.x - 128; m.z0 = place.z - 128;   // centred on the place, as the explorers' charts
  m.marks.push({ x: place.x, z: place.z, c: 'x' }); m.sketch = 0;
  placeMaps.set(place.p, id); return id;
}
// two torn pieces of one place: the joined piece, or (all four) the filled chart. null: they do not go together.
export function joinTears(g, a, b) {
  const qa = quarterOf(a), qb = quarterOf(b);
  if (!qa || !qb || qa.place.p !== qb.place.p || (qa.q & qb.q)) return null;
  const q = qa.q | qb.q;
  if (q === TEAR.full) return { out: [{ id: B.drawn_chart, n: 1, map: chartOfPlace(g, resolvePlace(g, qa.place)) }], op: 'join' };
  return { out: [makeQuarter(qa.place, q)], op: 'join' };
}
const joinOp = (g, a, b) => (B.torn_map !== undefined && B.drawn_chart !== undefined && a?.id === B.torn_map && b?.id === B.torn_map ? joinTears(g, a, b) : null);
if (!CARTO_OPS.includes(joinOp)) CARTO_OPS.push(joinOp);

// ---------------------------------------------------------------- chests
export function lootHook(g, be, x, y, z) {
  const items = be?.items; if (!Array.isArray(items) || B.torn_map === undefined) return;
  const t = quarterAtChest(g, x, y, z); if (!t) return;
  const at = items.indexOf(null); if (at < 0) return;
  items[at] = makeQuarter(t.place, t.q);
}
if (!HOOKS.loot.includes(lootHook)) HOOKS.loot.push(lootHook);

// ---------------------------------------------------------------- rumours
const RS = { told: new Set(), cd: new Map(), dwell: 0, need: 0, buildings: new WeakMap() };
export const rumourState = RS;
const bellOf = st => (Array.isArray(st.bell) ? { x: st.bell[0], z: st.bell[2] } : st.bell && Number.isFinite(st.bell.x) ? st.bell : Number.isFinite(st.x) ? { x: st.x, z: st.z } : null);
const TAVERN = /tavern|\binn\b/;
// the town whose tavern the player stands in, or a town in the evening: { key, st } | null
export function tavernTown(g) {
  const p = g.player?.pos, all = g.folk?.state?.settlements; if (!p || !all) return null;
  const hour = (g.time || 0) % 24000, evening = hour >= RUMOUR.eveningFrom && hour <= RUMOUR.eveningTo;
  for (const st of Object.values(all)) {
    if (!st) continue;
    const b = bellOf(st); if (!b) continue;
    const d = Math.hypot(b.x - p.x, b.z - p.z); if (d > RUMOUR.townR) continue;
    if (evening && d < 60 && isTown(st)) return { key: String(st.id), st };
    let list = RS.buildings.get(st); if (!list) { try { list = townBuildings(st).filter(x => x.box && TAVERN.test(x.role)); } catch { list = []; } RS.buildings.set(st, list); }
    for (const t of list) if (p.x >= t.box.x0 - 1 && p.x <= t.box.x1 + 2 && p.z >= t.box.z0 - 1 && p.z <= t.box.z1 + 2) return { key: String(st.id), st };
  }
  return null;
}
export function folkAround(g, r = RUMOUR.folkR) {
  const p = g.player.pos, out = [];
  for (const e of g.entities?.list || []) if (e.folk && !e.dead && e.pos && Math.abs(e.pos.y - p.y) < 3 && Math.hypot(e.pos.x - p.x, e.pos.z - p.z) <= r) out.push(e);
  return out;
}
const covers = (m, x, z) => { const k = 128 << m.scale; return x >= m.x0 && z >= m.z0 && x < m.x0 + k && z < m.z0 + k; };
// what the world says near (x, z): the nearest untold subject [{ k, x, z, c, d }] (best first), only those inside `ok`
export function rumoursNear(g, ok = null) {
  const W = R.W, p = g.player.pos, out = [];
  if (!W) return out;
  const add = (k, x, z, c, r) => { if (RS.told.has(k)) return; const d = Math.hypot(x - p.x, z - p.z); if (d > r || (ok && !ok(x, z))) return; out.push({ k, x: Math.round(x), z: Math.round(z), c, d }); };
  const A = W.A, nearHost = new Map();
  if (A) for (let a = 0; a < A.n; a++) if (A.alive[a] && A.owner[a] >= 0) { const d = Math.hypot(A.x[a] - p.x, A.z[a] - p.z), o = A.owner[a]; if (d <= RUMOUR.hostR && (!nearHost.has(o) || nearHost.get(o).d > d)) nearHost.set(o, { x: A.x[a], z: A.z[a], d }); }
  for (const [o, h] of nearHost) add('h:' + o, h.x, h.z, 'black', RUMOUR.hostR);
  const C = W.C;
  if (C) for (let i = 0; i < C.n; i++) if (C.alive[i]) { const q = C.at(i, W.S); add('c:' + C.id[i], q.x, q.z, 'yellow', RUMOUR.caravanR); }
  const S = W.S;
  if (S && W.G) for (const i of W.G.near(p.x, p.z, RUMOUR.ruinR)) if (S.alive[i] && S.flags[i] & FLAG.ruined) add('r:' + i, S.x[i], S.z[i], 'white', RUMOUR.ruinR);
  for (const l of W.lords || []) if (lordAlive(l) && l.risen >= 0) add('s:' + l.id, l.seat.x, l.seat.z, 'black', RUMOUR.seatR);
  out.sort((a, b) => a.d - b.d);
  return out;
}
// the held chart learns one rumour: true when it did. A drawn chart takes a mark where it covers; a blank chart becomes a
// drawn chart centred on the rumour.
export function learnRumour(g, stack) {
  if (!stack || B.chart === undefined) return false;
  const p = g.player, m = stack.id === B.drawn_chart ? MAPS[stack.map] : null;
  if (stack.id === B.drawn_chart && !m) return false;
  if (m && m.locked) return false;
  if (!m && stack.id !== B.chart) return false;
  const r = rumoursNear(g, m ? (x, z) => covers(m, x, z) : null)[0]; if (!r) return false;
  RS.told.add(r.k);
  if (m) { if (!m.marks.some(k => k.x === r.x && k.z === r.z)) m.marks.push({ x: r.x, z: r.z, c: r.c }); return true; }
  const id = newMap(g, r.x - 127, r.z - 127, 1, 0), nm = MAPS[id]; nm.x0 = r.x - 128; nm.z0 = r.z - 128; nm.marks.push({ x: r.x, z: r.z, c: r.c }); nm.sketch = 0;
  if (stack.n > 1) { stack.n--; const left = p.give?.(B.drawn_chart, 1, { map: id }); if (left) g.entities?.dropItem?.(B.drawn_chart, 1, p.pos.x, p.pos.y + 1, p.pos.z, { map: id }); }
  else { stack.id = B.drawn_chart; stack.map = id; }
  g.ui?.refresh?.();
  return true;
}
// the folk lean together: face the player and one another, a little dust of talk; no text
function lean(g, folk) {
  const p = g.player.pos;
  for (const e of folk) {
    e.yaw = Math.atan2(-(p.x - e.pos.x), -(p.z - e.pos.z));
    g.particles?.burst?.(e.pos.x, e.pos.y + (e.h || 1.8) + 0.2, e.pos.z, 0xe8dcb8, 4, 0.3);
  }
  g.audio?.play?.('page');
}
// one check (every RUMOUR.every ticks): returns true when a rumour was told
export function checkTavern(g) {
  const p = g.player, held = p?.held?.();
  if (!held || (held.id !== B.chart && held.id !== B.drawn_chart)) { RS.dwell = 0; return false; }
  const town = tavernTown(g), folk = town ? folkAround(g) : [];
  if (!town || folk.length < 2 || g.ticks - (RS.cd.get(town.key) ?? -1e9) < RUMOUR.cooldown) { RS.dwell = 0; return false; }
  if (RS.dwell === 0) RS.need = RUMOUR.dwellMin + Math.floor(hash3(g.ticks | 0, 3, 5, salt(g) + 34013) * RUMOUR.dwellSpan);
  RS.dwell += RUMOUR.every / 20;
  if (RS.dwell < RS.need) return false;
  RS.dwell = 0;
  if (!learnRumour(g, held)) return false;
  RS.cd.set(town.key, g.ticks | 0);
  lean(g, folk);
  return true;
}

system({
  name: 'realm_maps',
  tick(g) { if (g.player && g.ticks % RUMOUR.every === 0) checkTavern(g); },
  save() { return { told: [...RS.told], cd: [...RS.cd], maps: [...placeMaps] }; },
  load(o) {
    RS.told = new Set(Array.isArray(o?.told) ? o.told : []); RS.cd = new Map(Array.isArray(o?.cd) ? o.cd : []); RS.dwell = 0;
    placeMaps.clear(); for (const [k, v] of Array.isArray(o?.maps) ? o.maps : []) placeMaps.set(k, v);
    placeCache.clear();
  },
});
