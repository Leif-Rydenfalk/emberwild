// Density layers: what fills the land between the rare story sites. A landmark every ~640 blocks (a
// castle of some size, a hamlet / village / town / city, a manor) and a wayside place every ~128 (homes,
// vacant cottages to move into, inns and waystations by the roads, shrines, fishing huts by water, a
// lighthouse on the coast, ruined towers and halls, small keeps, camps and the marks of the war).
// Each cell draws its kind from the land it finds (biome, height, roads, water) and its own state
// (fallen, besieged, rebuilding, held / living); sites keep apart only enough not to overlap.
import { hash3 } from '../noise.js';
import { ESTATE_R } from './estate.js';
import { parentBiome, biomeGroup } from './palette.js';

const SEA = 120;
const pickW = (u, w) => { let t = 0; for (const [, x] of w) t += x; let v = u * t; for (const [k, x] of w) { v -= x; if (v <= 0) return k; } return w[w.length - 1][0]; };
const BIOME_OK = b => !/ocean|river/.test(b) && !['snowy_peaks', 'mushroom_isles', 'frozen_peaks', 'jagged_peaks'].includes(b) && !/ocean|river/.test(parentBiome(b));

// ---- realms: a region of 4 x 4 landmark cells under one power, a capital city, its towns and castles,
// one banner, one fate (fallen, or rebuilding), and the old roads between them ----
import { REALM } from './realm_grid.js';
export { REALM };
export function realmOf(st, rx, rz) {
  const key = 'realm' + rx + ',' + rz;
  if (st.sites.has(key)) return st.sites.get(key);
  let R = null;
  if (hash3(rx, 1, rz, st.seed + 9191) < 0.7) {
    const members = [];
    for (let i = 0; i < REALM; i++) for (let j = 0; j < REALM; j++) { const m = landmarkSite(st, rx * REALM + i, rz * REALM + j, true); if (m) members.push(m); }
    const towns = members.filter(m => m.kind === 'settlement' || m.kind === 'village_ruin');
    if (members.length >= 3) {
      const cxr = (rx + 0.5) * REALM * 640, czr = (rz + 0.5) * REALM * 640;
      const cap = (towns.length ? towns : members).reduce((a, b) => Math.hypot(a.x - cxr, a.z - czr) < Math.hypot(b.x - cxr, b.z - czr) ? a : b);
      R = { rx, rz, heraldry: Math.floor(hash3(rx, 2, rz, st.seed + 9191) * 4), state: hash3(rx, 3, rz, st.seed + 9191) < 0.15 ? 'fallen' : hash3(rx, 4, rz, st.seed + 9191) < 0.2 ? 'rebuilding' : 'held', capital: [cap.gx, cap.gz], members: members.map(m => [m.gx, m.gz, m.x, m.z]) };
    }
  }
  if (st.sites.size > 150000) st.sites.clear();   // same cap as structures.js SITE_CACHE
  st.sites.set(key, R);
  return R;
}
export function landmarkSite(st, gx, gz, raw = false) {
  const s = landmarkBase(st, gx, gz);
  if (!s || raw) return s;
  const R = realmOf(st, Math.floor(gx / REALM), Math.floor(gz / REALM));
  if (R) {
    s.realm = [R.rx, R.rz]; s.heraldry = R.heraldry;
    if (R.capital[0] === gx && R.capital[1] === gz) {   // the capital: a city, held or being rebuilt
      const near = Math.hypot(s.x, s.z) < 260; s.capital = true; s.size = near ? 'hamlet' : 'city'; s.state = R.state === 'fallen' ? 'rebuilding' : 'held'; s.living = true; s.kind = 'settlement'; s.r = near ? 40 : 130; s.foot = near ? 48 : 230;   // (a capital by the spawn stays a hamlet: SPAWN_CLEAR)
    } else if (s.state !== 'besieged') { s.state = R.state === 'fallen' && s.kind === 'castle' && hash3(gx, 6, gz, st.seed) < 0.4 ? 'occupied' : R.state; s.living = R.state === 'held' || (R.state === 'rebuilding' && hash3(gx, 5, gz, st.seed) < 0.6); if (s.kind === 'settlement' || s.kind === 'village_ruin') s.kind = s.living ? 'settlement' : 'village_ruin'; }
  }
  return s;
}
function landmarkBase(st, gx, gz) {
  const g = st.gen, C = 640, h = (k) => hash3(gx, k, gz, st.seed + 7777);
  if (h(1) > 0.9) return null;
  // scene director 2026-11-29 (Leif: "castles on commanding heights ... villages in valleys by rivers"): every
  // candidate of the cell is scored, not the first that fits; a castle takes the most commanding one (prominence over
  // a 50-block ring, a promontory over water counts double), a town the most sheltered by water on open low ground
  const cands = [];
  for (let k = 0; k < 6; k++) {
    const x = Math.round(gx * C + 80 + h(2 + k) * (C - 160)), z = Math.round(gz * C + 80 + h(20 + k) * (C - 160)), c = g.col(x, z);
    const bn = g.biomes[c.biome].name;
    if (c.water >= 0 || c.h <= SEA + 2 || !BIOME_OK(bn) || c.road) continue;
    const slope = g._slope(x, z, c.h);
    if (slope > 3) continue;
    let ring = 0, wet = 0; for (let a = 0; a < 6; a++) { const q = g.col(Math.round(x + Math.cos(a) * 50), Math.round(z + Math.sin(a) * 50)); ring += q.h; if (q.water >= 0) wet++; } ring /= 6;
    cands.push({ k, x, z, c, bn, prom: c.h - ring, wet, river: c.river ?? 99 });
  }
  if (cands.length) {
    // (gothic castles, castle.js / gothic.js, crown a crag: a promontory over a lake or a valley edge weighs most)
    const high = cands.reduce((a, b) => (b.prom + b.wet * 5 > a.prom + a.wet * 5 ? b : a));
    // a town keeps off the open ground round the world's spawn (structures.js SPAWN_CLEAR drops it there): from spawn you
    // look down on it instead
    const lowC = cands.filter(q => Math.hypot(q.x, q.z) > 250), low = (lowC.length ? lowC : cands).reduce((a, b) => (Math.abs(b.prom) + Math.min(b.river, 60) * 0.15 < Math.abs(a.prom) + Math.min(a.river, 60) * 0.15 ? b : a));
    const u = h(40 + cands[0].k);
    // high ground calls for a castle; open low land for a town
    // (every cell has a high and a low spot now, so the land only tilts the odds: a world of castles and villages both)
    const kind = high.prom > 8 ? pickW(u, [['castle', 55], ['town', 33], ['manor', 12]]) : pickW(u, [['castle', 30], ['town', 58], ['manor', 12]]);
    const pick = kind === 'town' ? low : high, { k, x, z, c, bn } = pick;
    const id = (gx * 92821 + gz * 68917 + 31) | 0, state = pickW(h(60), kind === 'town' ? [['fallen', 10], ['rebuilding', 15], ['besieged', 3], ['held', 72]] : [['fallen', 9], ['occupied', Math.hypot(x, z) > 2500 ? 8 : 2], ['rebuilding', 12], ['besieged', 4], ['held', 70]]);
    if (kind === 'castle') {
      const size = pickW(h(61), [['small', 20], ['medium', 35], ['large', 28], ['huge', 17]]);
      return { type: 'landmark', kind: 'castle', x, z, y: c.h, r: { small: 30, medium: 45, large: 70, huge: 120 }[size], foot: { small: 45, medium: 70, large: 100, huge: 160 }[size] + ESTATE_R[size], size, state, living: state === 'held', id, gx, gz, estate: true };   // the castle and its estate (estate.js)
    }
    if (kind === 'town') {
      // near the world's spawn only a hamlet fits outside its clear ground: the first lights you see from the waystone
      const size = Math.hypot(x, z) < 260 ? 'hamlet' : pickW(h(62), [['hamlet', 15], ['village', 40], ['town', 32], ['city', 13]]), living = state === 'held' || (state === 'rebuilding' && h(63) < 0.5);
      const type = living ? 'settlement' : 'village_ruin';
      return { type: 'landmark', kind: type, x, z, y: c.h, r: { hamlet: 40, village: 60, town: 90, city: 130 }[size], foot: { hamlet: 48, village: 70, town: 100, city: 140 }[size], size, state, living, id, gx, gz, biome: bn };
    }
    return { type: 'landmark', kind: 'manor', x, z, y: c.h, r: 45, foot: 72, state, living: state === 'held', id, gx, gz };
  }
  return null;
}

// how far a spot stands above the ground 24 blocks round it (a ridge, knoll or spur reads > 7)
function ridgeProm(g, x, z, y) { let r = 0; for (let a = 0; a < 6; a++) r += g.col(Math.round(x + Math.cos(a * 1.047) * 24), Math.round(z + Math.sin(a * 1.047) * 24)).h; return y - r / 6; }
export function waysideSite(st, gx, gz) {
  const g = st.gen, C = 112, h = (k) => hash3(gx, k, gz, st.seed + 8888);
  if (h(1) > 0.95) return null;
  for (let k = 0; k < 3; k++) {
    const x = Math.round(gx * C + 16 + h(2 + k) * (C - 32)), z = Math.round(gz * C + 16 + h(20 + k) * (C - 32)), c = g.col(x, z);
    const bn = g.biomes[c.biome].name, u = h(40 + k), id = (gx * 31337 + gz * 7919 + 77) | 0, living = h(70) < 0.95;   // wayside homes, inns, towers and halls are mostly lived in
    if ((bn === 'beach' || parentBiome(bn) === 'beach' || /beach|shore/.test(bn)) && c.water < 0) { if (u < 0.3) return { type: 'wayside', kind: 'lighthouse', x, z, y: c.h, r: 12, foot: 14, id, living, gx, gz }; continue; }
    if (c.water >= 0 || c.h <= SEA || !BIOME_OK(bn)) continue;
    if (g._slope(x, z, c.h) > 3) continue;
    const nearRoad = c.road || [[6, 0], [-6, 0], [0, 6], [0, -6]].some(([a, b]) => g.col(x + a, z + b).road);
    const nearWater = c.river < 6 || c.lake || [[10, 0], [-10, 0], [0, 10], [0, -10]].some(([a, b]) => g.col(x + a, z + b).water >= 0);
    if (c.road) continue;   // beside the road, not on it
    let kind;
    if (nearRoad) kind = pickW(u, [['inn', 22], ['waystation', 30], ['shrine', 25], ['homestead', 15], ['tower', 8]]);
    else if (nearWater) kind = pickW(u, [['fishing_hut', 40], ['homestead', 30], ['shrine', 10], ['waystation', 10], ['tower', 10]]);
    else if (ridgeProm(g, x, z, c.h) > 7) kind = pickW(u, [['tower', 45], ['castle', 14], ['shrine', 16], ['hall', 8], ['homestead', 10], ['battlefield', 2]]);   // scene director: watchtowers, keeps and shrines on ridges and knolls, seen from the valleys
    else kind = pickW(u, [['homestead', 28], ['tower', 12], ['hall', 6], ['castle', 6], ['shrine', 10], ['waystation', 8], ['burned_farmstead', 0.4], ['plague_pit', 0.2], ['battlefield', 0.3], ['siege_camp', 0.2], ['desert_well', biomeGroup(bn) === 'desert' ? 12 : 0]]);
    const s = { type: 'wayside', kind, x, z, y: c.h, r: 16, id, living, gx, gz };
    if (kind === 'homestead') { s.vacant = h(71) < 0.04; s.living = !s.vacant && living; s.foot = 34; }
    if (kind === 'castle') { s.size = 'small'; s.state = pickW(h(72), [['fallen', 10], ['occupied', Math.hypot(x, z) > 2500 ? 7 : 2], ['rebuilding', 13], ['held', 70]]); s.living = s.state === 'held'; s.foot = 45; s.r = 30; }
    if (kind === 'inn') s.foot = 30;
    if (kind === 'tower' || kind === 'hall') s.foot = 40;   // the hamlet or camp round it (settlement.js)
    return s;
  }
  return null;
}

// the realm's roads: from the capital to every member, bending a little on the way, ground-following lanes
export function realmRoadSite(st, rx, rz) {
  const R = realmOf(st, rx, rz); if (!R) return null;
  const w = st.waystone();
  return { type: 'realm', kind: 'realm_roads', x: Math.round((rx + 0.5) * REALM * 640), z: Math.round((rz + 0.5) * REALM * 640), y: 0, r: REALM * 640, foot: REALM * 640, realm: R, spawn: [w.x, w.z], id: (rx * 7741 + rz * 3301 + 99) | 0 };
}
import { Plan, Rand } from './core.js';
import { path } from './castle.js';
import { makePalette } from './palette.js';
export function planRealmRoads(site, T, seed) {
  const plan = new Plan(site, T), rng = new Rand(site.id, 9401, seed), R = site.realm;
  if (!R) { plan.story = { living: false, flags: {}, severity: 0, lines: [] }; return plan; }
  plan.story = { living: R.state === 'rebuilding', flags: {}, severity: 0.5, lines: [] };
  const P = makePalette(rng.sub(2), 'plains', plan.story, {}), cap = R.members.find(m => m[0] === R.capital[0] && m[1] === R.capital[1]);
  if (!cap) return plan;
  for (const m of R.members) {
    if (m === cap) continue;
    // a few bends between capital and member, then the lane in short legs (each leg one cheap op)
    const pts = [[cap[2], cap[3]]], n = Math.max(2, Math.round(Math.hypot(m[2] - cap[2], m[3] - cap[3]) / 160));
    for (let k = 1; k < n; k++) { const t = k / n; pts.push([Math.round(cap[2] + (m[2] - cap[2]) * t + (rng.f() - 0.5) * 60), Math.round(cap[3] + (m[3] - cap[3]) * t + (rng.f() - 0.5) * 60)]); }
    pts.push([m[2], m[3]]);
    for (let k = 0; k + 1 < pts.length; k++) {
      const [ax, az] = pts[k], [bx, bz] = pts[k + 1], L = Math.hypot(bx - ax, bz - az), legs = Math.ceil(L / 24);
      for (let q = 0; q < legs; q++) if (!site.spawn || Math.hypot(ax + (bx - ax) * (q + 0.5) / legs - site.spawn[0], az + (bz - az) * (q + 0.5) / legs - site.spawn[1]) > 60) path(plan, Math.round(ax + (bx - ax) * q / legs), Math.round(az + (bz - az) * q / legs), Math.round(ax + (bx - ax) * (q + 1) / legs), Math.round(az + (bz - az) * (q + 1) / legs), null, P, plan.story.living, 0);
    }
  }
  plan.realm = R;
  return plan;
}
