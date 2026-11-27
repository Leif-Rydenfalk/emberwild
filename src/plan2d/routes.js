// plan2d routes and points of interest: how everything connects.
//   pois       - every surface and underground site structures.js places (ruins, shrines, battlefields,
//                waystations, inns, mines, dungeons, camps, homesteads, ...), the composed scenes, natural
//                landmarks, the guarded valley; each linked to its province burg and state, war and plague sites
//                to the state's war / plague events (tile 512)
//   routes     - the road network (moved here from compose/detail.js, same graph): per 512 tile a graph between
//                the places people walked to, routed on a 16-block grid for gentle grades, joined to the
//                neighbour tiles at shared edge portals. Each route is typed (road between towns, castles and
//                portals; trail to small places) and split into segments: way, bridge (deep or wide water) or ford
//                (a shallow river). Junctions carry their degree (crossroads get shrines) (tile 512)
//   trunk      - the long lines of the atlas (tile 2560): each state's capital to its burgs (the realm roads
//                structgen builds), capital to neighbouring capitals, and sea routes between coastal burgs
// The 3D detail layer draws routes from here (compose/detail.js roadsNear reads gen.plan).
import { hash3 } from '../noise.js';
import { scenesIn } from '../terrain/compose/planner.js';
import { element } from './el.js';
import { featuresNear } from '../terrain/features.js';
import { valleyPlan } from '../terrain/compose/valley.js';
import { REALM } from '../structgen/realm_grid.js';
// roads are planned lazily per 512 tile (only tiles a column touches); tiles meet at shared edge portals so the
// network still runs on across the world. Routing grid is 16 blocks.
const SEA = 120, REG = 512, CELL = 16, NC = REG / CELL, OFF = 256;   // tiles start at 256 (spawn sits in a tile's middle)
// places people walked to: only these get roads (underground rooms, wrecks, fossils, buried caches never do)
const ROADED = new Set(['settlement', 'village', 'village_ruin', 'castle', 'manor', 'tower', 'hall', 'homestead', 'burned_farmstead', 'battlefield',
  'siege_camp', 'plague_pit', 'shrine', 'waystation', 'watchtower', 'ruined_watchtower', 'inn', 'empire_seat', 'empire_outpost', 'war_camp',
  'pillager_outpost', 'ruined_gate', 'desert_well', 'fishing_hut', 'hermit_hut', 'lighthouse', 'jungle_shrine', 'raider_camp', 'trail_ruin', 'tomb', 'waystone']);

// ---------------- the road graph of one region ----------------
function portal(g, ex, ez, horiz) {
  // a crossing point on the shared edge between two tiles (both sides compute the same point)
  const s = g.seed + 81001 + (horiz ? 0 : 7);
  if (hash3(ex, horiz ? 1 : 2, ez, s) > 0.5) return null;
  const t = 0.2 + 0.6 * hash3(ex, horiz ? 3 : 4, ez, s);
  const x = Math.round(horiz ? ex * REG + OFF + t * REG : ex * REG + OFF), z = Math.round(horiz ? ez * REG + OFF : ez * REG + OFF + t * REG);
  const c = g.col(x, z);
  return c.water < 0 && c.h > SEA + 1 ? { x, z, kind: 'portal' } : null;
}
// The road network of one tile. Every wanted connection (MST + a few loops + the realm's trunk roads) is routed
// on the 16-block grid (4-connected, so routes that cross share a cell); the routes are merged into one graph of
// cells, and the roads are the chains between its junctions: the places themselves and every cell where routes
// meet, part or cross. A shared stretch is one road carrying the traffic of every route on it; crossings are
// real junctions (all roads there are pinned to one height by the grading).
export function roadNet(g, rx, rz) {
  const m = g._roadNets || (g._roadNets = new Map()), key = rx * 65537 + rz;
  let R = m.get(key);
  if (R) return R;
  R = { roads: [], nodes: [] };
  m.set(key, R);
  if (m.size > 1024) m.delete(m.keys().next().value);
  const x0 = rx * REG + OFF, z0 = rz * REG + OFF, x1 = x0 + REG, z1 = z0 + REG, nodes = [];
  let sites = [];
  try {
    for (const s of (sites = g.st.near(0, x0 - 24, z0 - 24, x1 + 23, z1 + 23))) if (ROADED.has(s.kind || s.type) && s.x >= x0 && s.x < x1 && s.z >= z0 && s.z < z1) nodes.push({ x: s.x, z: s.z, kind: s.kind || s.type, size: s.size || null, capital: !!s.capital, living: s.living !== false && s.state !== 'fallen', state: s.state || null, foot: s.foot || s.r || 0 });
    for (const sc of scenesIn(g, x0, z0, x1 - 1, z1 - 1)) for (const e of sc.elements) if (e.renderer === 'structgen' && e.x >= x0 && e.x < x1 && e.z >= z0 && e.z < z1) nodes.push({ x: e.x, z: e.z, kind: e.name, theme: sc.template, foot: (e.r || 16) + 6 });   // the road stops at the scene building's edge
  } catch (err) { /* planning must never break generation */ }
  // an imported world's gates (plan2d/imported.js): roads join its fixed regions there
  if (g.imp) for (const e of g.plan.tile('imported', rx, rz)) if (e.type === 'gate') nodes.push({ x: e.geom.x, z: e.geom.z, kind: 'imported_gate' });
  for (const p of [portal(g, rx, rz, true), portal(g, rx, rz + 1, true), portal(g, rx, rz, false), portal(g, rx + 1, rz, false)]) if (p) nodes.push(p);
  if (g.imp) for (let i = nodes.length - 1; i >= 0; i--) if (nodes[i].kind !== 'imported_gate' && g.imp.has(0, nodes[i].x >> 4, nodes[i].z >> 4)) nodes.splice(i, 1);   // nothing generated stands in an import
  // the trunk's realm roads (capital -> member burgs, plan2d trunk layer) through this tile: where each line crosses
  // the tile's edge (both tiles compute the same point) or ends at a burg inside it; a forced edge joins each pair,
  // so the one road system routes, grades and draws the realm's roads with the rest
  const forced = [];
  try {
    // realm roads run from a realm's capital to its own burgs: only the realms this tile overlaps (their burgs are
    // all that is needed; not the whole trunk layer with its 3 x 3 realms of states and capitals)
    const realmLines = [];
    for (let rx = Math.floor(x0 / RS); rx <= Math.floor((x1 - 1) / RS); rx++) for (let rz = Math.floor(z0 / RS); rz <= Math.floor((z1 - 1) / RS); rz++) {
      const burgs = g.plan.tile('burgs', rx, rz), cap = burgs.find(b => b.params.capital);
      if (cap) for (const b of burgs) if (b !== cap) realmLines.push({ geom: { pts: [[cap.geom.x, cap.geom.z], [b.geom.x, b.geom.z]] } });
    }
    for (const e of realmLines) {
      const P = e.geom.pts; for (let k = 0; k < P.length - 1; k++) {
        const cl = clipSeg(P[k], P[k + 1], x0, z0, x1, z1); if (!cl) continue;
        const ends = cl.map(([x, z]) => { const near = nodes.findIndex(nd => Math.hypot(nd.x - x, nd.z - z) < 40); if (near >= 0) return near; const c = g.col(Math.round(x), Math.round(z)); if (c.water >= 0 && Math.hypot(x - cl[0][0], z - cl[0][1]) > 1) return -1; nodes.push({ x: Math.round(x), z: Math.round(z), kind: 'trunk', trunk: true }); return nodes.length - 1; });
        if (ends[0] >= 0 && ends[1] >= 0 && ends[0] !== ends[1]) forced.push(ends);
      }
    }
  } catch (err) { /* the trunk is an extra: never break the tile's own roads */ }
  if (nodes.length < 2) return R;
  // minimum spanning tree (Prim) plus a few loops
  const n = nodes.length, inT = new Uint8Array(n), best = new Float64Array(n).fill(1e18), par = new Int32Array(n).fill(-1), edges = [];
  inT[0] = 1; for (let j = 1; j < n; j++) { best[j] = Math.hypot(nodes[j].x - nodes[0].x, nodes[j].z - nodes[0].z); par[j] = 0; }
  for (let k = 1; k < n; k++) {
    let bj = -1; for (let j = 0; j < n; j++) if (!inT[j] && (bj < 0 || best[j] < best[bj])) bj = j;
    inT[bj] = 1; edges.push([par[bj], bj]);
    for (let j = 0; j < n; j++) if (!inT[j]) { const d = Math.hypot(nodes[j].x - nodes[bj].x, nodes[j].z - nodes[bj].z); if (d < best[j]) { best[j] = d; par[j] = bj; } }
  }
  const has = new Set(edges.map(([a, b]) => Math.min(a, b) * n + Math.max(a, b)));
  for (let i = 0; i < n; i++) if (hash3(rx * 31 + i, 5, rz, g.seed + 81003) < 0.2) {
    let bj = -1, bd = 1e18; for (let j = 0; j < n; j++) { if (j === i || has.has(Math.min(i, j) * n + Math.max(i, j))) continue; const d = Math.hypot(nodes[j].x - nodes[i].x, nodes[j].z - nodes[i].z); if (d < bd) { bd = d; bj = j; } }
    if (bj >= 0 && bd < 400) { edges.push([i, bj]); has.add(Math.min(i, bj) * n + Math.max(i, bj)); }
  }
  for (const [a, b] of forced) { const k = Math.min(a, b) * n + Math.max(a, b); if (!has.has(k)) { edges.push([a, b]); has.add(k); } }
  // coarse terrain of the tile for routing
  const H = new Float32Array(NC * NC).fill(NaN), Wt = new Uint8Array(NC * NC);
  const hAt = (i, j) => { const k = i + j * NC; if (Number.isNaN(H[k])) { const c = g.col(x0 + i * CELL + (CELL >> 1), z0 + j * CELL + (CELL >> 1)); H[k] = c.h; Wt[k] = c.water >= 0 ? 1 : 0; if (g.imp && g.imp.has(0, (x0 + i * CELL + (CELL >> 1)) >> 4, (z0 + j * CELL + (CELL >> 1)) >> 4)) Wt[k] = 2; } return H[k]; };
  // buildings stand where they stand: cells under any site's footprint (and scene buildings) are kept for it;
  // a road reaches a building only when that building is one of its ends
  const OB = new Uint8Array(NC * NC);
  const block = (x, z, r) => { for (let j = Math.max(0, Math.floor((z - r - z0) / CELL)); j <= Math.min(NC - 1, Math.floor((z + r - z0) / CELL)); j++) for (let i = Math.max(0, Math.floor((x - r - x0) / CELL)); i <= Math.min(NC - 1, Math.floor((x + r - x0) / CELL)); i++) { const cx = x0 + i * CELL + (CELL >> 1), cz = z0 + j * CELL + (CELL >> 1); if (Math.hypot(cx - x, cz - z) < r + CELL * 0.5) OB[i + j * NC] = 1; } };
  for (const s of sites) if (!UNDER.has(s.kind || s.type) && s.type !== 'realm' && (s.foot || s.r) && (s.foot || s.r) < 400) block(s.x, s.z, (s.foot || s.r) * 0.8);
  for (const nd of nodes) if (nd.theme && nd.foot) block(nd.x, nd.z, nd.foot * 0.8);
  // route every connection and merge them into one cell graph (vertex ids: 'n'+node, 'c'+cell)
  const adj = new Map(), routes = [];
  const link = (p, q, ri) => { if (p === q) return; for (const [u, v] of [[p, q], [q, p]]) { let a = adj.get(u); if (!a) adj.set(u, a = new Map()); let s2 = a.get(v); if (!s2) a.set(v, s2 = new Set()); s2.add(ri); } };
  for (const [a, b] of edges) {
    const cells = routeCells(nodes[a], nodes[b], x0, z0, hAt, Wt, OB);
    if (!cells) continue;
    const ri = routes.length;
    routes.push({ a, b, tr: traffic(nodes[a]) + traffic(nodes[b]), decay: (decayOf(nodes[a]) + decayOf(nodes[b])) / 2, theme: nodes[a].theme || nodes[b].theme || null });
    const path = ['n' + a, ...cells.map(k => 'c' + k), 'n' + b];
    for (let q = 0; q < path.length - 1; q++) link(path[q], path[q + 1], ri);
  }
  const isKey = v => v[0] === 'n' || (adj.get(v)?.size ?? 0) !== 2;
  const cellXZ = k => { const i = k % NC, j = (k - i) / NC; return [x0 + i * CELL + (CELL >> 1), z0 + j * CELL + (CELL >> 1)]; };
  const junction = new Map(), allNodes = nodes.slice();
  const nodeOf = v => {
    if (v[0] === 'n') return +v.slice(1);
    let i = junction.get(v);
    if (i === undefined) {
      const [x, z] = cellXZ(+v.slice(1));
      // a junction inside a place's footprint keeps what is left of it (roads stop at the building's edge)
      let foot = 0; for (const nd of nodes) if (nd.foot) foot = Math.max(foot, nd.foot - Math.hypot(nd.x - x, nd.z - z));
      i = allNodes.length; allNodes.push({ x, z, kind: 'junction', foot: Math.round(foot) }); junction.set(v, i);
    }
    return i;
  };
  const posOf = v => v[0] === 'n' ? [nodes[+v.slice(1)].x, nodes[+v.slice(1)].z] : cellXZ(+v.slice(1));
  const hOf = p => hAt(Math.max(0, Math.min(NC - 1, Math.floor((p[0] - x0) / CELL))), Math.max(0, Math.min(NC - 1, Math.floor((p[1] - z0) / CELL))));
  const seen = new Set(), deg = new Map(), fineH = new Map();
  for (const v of [...adj.keys()].sort()) {
    if (!isKey(v)) continue;
    for (const w0 of [...adj.get(v).keys()].sort()) {
      if (seen.has(v + '|' + w0)) continue;
      const chain = [v, w0], rs = new Set(adj.get(v).get(w0));
      seen.add(v + '|' + w0); seen.add(w0 + '|' + v);
      let prev = v, cur = w0;
      while (!isKey(cur)) {
        const nx = [...adj.get(cur).keys()].find(x => x !== prev);
        if (nx === undefined || seen.has(cur + '|' + nx)) break;
        for (const r2 of adj.get(cur).get(nx)) rs.add(r2);
        seen.add(cur + '|' + nx); seen.add(nx + '|' + cur);
        chain.push(nx); prev = cur; cur = nx;
      }
      const A = nodeOf(chain[0]), Bi = nodeOf(chain[chain.length - 1]);
      if (A === Bi && chain.length < 3) continue;
      let pts = chain.map(posOf).filter((p, q, arr) => q === 0 || p[0] !== arr[q - 1][0] || p[1] !== arr[q - 1][1]);
      if (pts.length < 2) continue;
      // steep chains are re-routed on the fine grid along the contours (switchbacks come out of the search itself)
      let steep = false; for (let q = 0; q < pts.length - 1 && !steep; q++) { const L = Math.hypot(pts[q + 1][0] - pts[q][0], pts[q + 1][1] - pts[q][1]) || 1; if (Math.abs(hOf(pts[q + 1]) - hOf(pts[q])) / L > 0.25) steep = true; }
      const fine = steep ? fineRoute(g, pts, x0, z0, Wt, OB, fineH) : null;
      pts = fine ? smoothFine(fine) : shapeLine(pts, hOf);
      const fineRouted = !!fine;
      deg.set(A, (deg.get(A) || 0) + 1); deg.set(Bi, (deg.get(Bi) || 0) + 1);
      const id = (hash3(rx * 97 + A, rz * 13 + Bi, 9 + chain.length, g.seed + 81005) * 2147483647) | 0;
      const cum = [0]; for (let k = 1; k < pts.length; k++) cum.push(cum[k - 1] + Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]));
      let bx0 = 1e9, bz0 = 1e9, bx1 = -1e9, bz1 = -1e9; for (const p of pts) { bx0 = Math.min(bx0, p[0]); bx1 = Math.max(bx1, p[0]); bz0 = Math.min(bz0, p[1]); bz1 = Math.max(bz1, p[1]); }
      // importance: the traffic of every route that runs along this stretch (busy trunks become highways)
      const rl = [...rs].map(r2 => routes[r2]), tr = rl.reduce((s2, r2) => s2 + r2.tr, 0), decay = rl.reduce((s2, r2) => s2 + r2.decay, 0) / rl.length;
      // a stretch's class: its busiest route, plus a share of the rest (several small paths joining make a road)
      const peak = Math.max(...rl.map(r2 => r2.tr)), load = peak + 0.35 * (tr - peak);
      const cls = load >= 8 ? 'highway' : load >= 4 ? 'road' : 'trail';
      const w = (cls === 'highway' ? 2.4 : cls === 'road' ? 1.55 : 0.85) + hash3(id, 1, 2, 3) * 0.3;   // half width: 5, 3, 1-2 wide
      const wood = cls === 'trail' || (cls === 'road' && hash3(id, 2, 3, 4) < 0.4);
      const town = nd => !!nd && nd.living !== false && traffic(nd) >= 2.5;
      R.roads.push({ fine: fineRouted, footA: allNodes[A].foot || 0, footB: allNodes[Bi].foot || 0, townA: town(allNodes[A]), townB: town(allNodes[Bi]), from: A, to: Bi, pts, cum, len: cum[cum.length - 1], id, w, wood, cls, traffic: +load.toFixed(1), decay: +decay.toFixed(2), theme: rl.find(r2 => r2.theme)?.theme || null, x0: bx0 - 6, x1: bx1 + 6, z0: bz0 - 6, z1: bz1 + 6 });
    }
  }
  allNodes.forEach((nd, i) => { nd.deg = deg.get(i) || 0; nd.i = i; nd.tile = [rx, rz]; });
  R.nodes = allNodes;
  return R;
}
// ---------------- the fine router (4-block cells) ----------------
// A* between a chain's ends inside a corridor (28 blocks) round its coarse line. A step's cost grows fast with its
// grade, so a climb turns along the contours and zigzags (switchbacks) rather than going straight up; buildings,
// imported land and water cost as on the coarse grid. Deterministic: only the tile's own terrain is read.
// binary min-heap of (f, k) on typed arrays: the same sift steps (and so the same pop order, ties included) as the
// array-of-pairs heap it replaces, without an allocation per push. One per search (planning may nest).
class Heap {
  constructor() { this.f = new Float64Array(256); this.k = new Int32Array(256); this.n = 0; }
  push(k, f) {
    if (this.n === this.f.length) { const f2 = new Float64Array(this.n * 2), k2 = new Int32Array(this.n * 2); f2.set(this.f); k2.set(this.k); this.f = f2; this.k = k2; }
    const F = this.f, K = this.k;
    let i = this.n++; F[i] = f; K[i] = k;
    while (i > 0) { const p = (i - 1) >> 1; if (F[p] <= F[i]) break; const tf = F[p], tk = K[p]; F[p] = F[i]; K[p] = K[i]; F[i] = tf; K[i] = tk; i = p; }
  }
  pop() {
    const F = this.f, K = this.k, top = K[0], n = --this.n;
    if (n) {
      F[0] = F[n]; K[0] = K[n];
      let i = 0;
      for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < n && F[l] < F[m]) m = l; if (r < n && F[r] < F[m]) m = r; if (m === i) break; const tf = F[m], tk = K[m]; F[m] = F[i]; K[m] = K[i]; F[i] = tf; K[i] = tk; i = m; }
    }
    return top;
  }
}
const N8 = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]], N4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const FC = 4, CORR = 40;
function fineRoute(g, line, x0, z0, Wt, OB, fineH) {
  const A = line[0], Bp = line[line.length - 1];
  let bx0 = 1e9, bz0 = 1e9, bx1 = -1e9, bz1 = -1e9; for (const p of line) { bx0 = Math.min(bx0, p[0]); bx1 = Math.max(bx1, p[0]); bz0 = Math.min(bz0, p[1]); bz1 = Math.max(bz1, p[1]); }
  const gx0 = Math.floor((bx0 - CORR) / FC), gz0 = Math.floor((bz0 - CORR) / FC), W = Math.floor((bx1 + CORR) / FC) - gx0 + 1, D = Math.floor((bz1 + CORR) / FC) - gz0 + 1;
  if (W * D > 60000) return null;
  const cx = i => (gx0 + i) * FC + FC / 2, cz = j => (gz0 + j) * FC + FC / 2;
  const segD = (x, z) => { let d = 1e9; for (let q = 0; q < line.length - 1; q++) { const a = line[q], b = line[q + 1], vx = b[0] - a[0], vz = b[1] - a[1], L2 = vx * vx + vz * vz || 1; let t = ((x - a[0]) * vx + (z - a[1]) * vz) / L2; t = t < 0 ? 0 : t > 1 ? 1 : t; d = Math.min(d, Math.hypot(x - a[0] - vx * t, z - a[1] - vz * t)); } return d; };
  const N2 = W * D, inC = new Int8Array(N2).fill(-1);
  const ok = k => { if (inC[k] < 0) { const i = k % W, j = (k - i) / W; inC[k] = segD(cx(i), cz(j)) <= CORR ? 1 : 0; } return inC[k] === 1; };
  const hAt = k => { const i = k % W, j = (k - i) / W, x = cx(i), z = cz(j), key = x * 65537 + z; let v = fineH.get(key); if (v === undefined) { const c = g.col(x, z); v = c.water > c.h ? -1000 - c.water : c.h; fineH.set(key, v); } return v; };
  const coarse = k => { const i = k % W, j = (k - i) / W, ci = Math.floor((cx(i) - x0) / CELL), cj = Math.floor((cz(j) - z0) / CELL); return ci < 0 || cj < 0 || ci >= NC || cj >= NC ? -1 : ci + cj * NC; };
  const kOf = p => Math.max(0, Math.min(W - 1, Math.floor(p[0] / FC) - gx0)) + Math.max(0, Math.min(D - 1, Math.floor(p[1] / FC) - gz0)) * W;
  const s0 = kOf(A), t0 = kOf(Bp), ti = t0 % W, tj = (t0 - ti) / W;
  const gS = new Float32Array(N2).fill(1e9), came = new Int32Array(N2).fill(-1), closed = new Uint8Array(N2);
  const H = new Heap(), push = (k, f) => H.push(k, f);
  gS[s0] = 0; push(s0, 0);
  let steps = 0;
  while (H.n && steps++ < 90000) {
    const k = H.pop();
    if (closed[k]) continue; closed[k] = 1;
    if (k === t0) break;
    const i = k % W, j = (k - i) / W, h0 = hAt(k);
    for (let q = 0; q < 8; q++) {
      const di = N8[q][0], dj = N8[q][1], ni = i + di, nj = j + dj; if (ni < 0 || nj < 0 || ni >= W || nj >= D) continue;
      const nk = ni + nj * W; if (closed[nk] || (!ok(nk) && nk !== t0)) continue;
      const h1 = hAt(nk), len = FC * Math.hypot(di, dj), ck = coarse(nk);
      const wet = h1 < -999 || h0 < -999, gr = wet ? 0 : Math.abs(h1 - h0) / len;
      if (ck >= 0 && Wt[ck] === 2 && nk !== t0) continue;
      const c = gS[k] + len * (1 + 40 * gr * gr + (gr > 0.6 ? 25 : 0) + (gr > 0.9 ? 900 : 0)) + (wet ? 60 : 0) + (ck >= 0 && OB[ck] && nk !== t0 && k !== s0 ? 220 : 0);
      if (c < gS[nk]) { gS[nk] = c; came[nk] = k; push(nk, c + Math.hypot(ti - ni, tj - nj) * FC); }
    }
  }
  if (came[t0] < 0 && t0 !== s0) return null;
  const out = []; for (let k = t0; k >= 0; k = came[k]) { const i = k % W, j = (k - i) / W; out.push([cx(i), cz(j)]); if (k === s0) break; }
  out.reverse();
  out[0] = A.slice(); out[out.length - 1] = Bp.slice();   // exact ends: chains meet at their junctions
  return out;
}
// a fine path to a road line: one Chaikin pass, which rounds the switchbacks without cutting them (ends stay put)
function smoothFine(pts) {
  const o = [pts[0]];
  for (let q = 0; q < pts.length - 1; q++) { const a = pts[q], b = pts[q + 1]; o.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25], [a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]); }
  o.push(pts[pts.length - 1]);
  return o;
}
// a chain of cell centres to a road line: the 4-connected staircase relaxed to straight runs, switchbacks where a
// leg climbs too steeply, Chaikin curves (end points stay exactly where they are: chains meet at their junctions)
function shapeLine(pts, hOf) {
  for (let it = 0; it < 2; it++) { const o = pts.map(p => p.slice()); for (let q = 1; q < pts.length - 1; q++) { o[q][0] = (pts[q - 1][0] + pts[q][0] + pts[q + 1][0]) / 3; o[q][1] = (pts[q - 1][1] + pts[q][1] + pts[q + 1][1]) / 3; } pts = o; }
  const zz = [pts[0]];
  for (let q = 0; q < pts.length - 1; q++) {
    const a = pts[q], b = pts[q + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, dh = Math.abs(hOf(b) - hOf(a));
    if (dh / L > 0.3 && L > 8) {
      // at most two turns per leg, never wider than half the leg: the zigzag cannot fold back over itself
      const n = Math.min(2, Math.ceil(dh / (L * 0.3))), px = -(b[1] - a[1]) / L, pz = (b[0] - a[0]) / L, amp = Math.min(10, 4 + dh * 0.6, L * 0.45);
      for (let k = 1; k <= n; k++) { const f = k / (n + 1), sgn = (k + q) % 2 ? 1 : -1; zz.push([a[0] + (b[0] - a[0]) * f + px * amp * sgn, a[1] + (b[1] - a[1]) * f + pz * amp * sgn]); }
    }
    zz.push(b);
  }
  pts = zz;
  for (let it = 0; it < 2; it++) {
    const o = [pts[0]];
    for (let q = 0; q < pts.length - 1; q++) { const a = pts[q], b = pts[q + 1]; o.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25], [a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]); }
    o.push(pts[pts.length - 1]); pts = o;
  }
  return pts;
}
// a segment clipped to the box [x0, x1) x [z0, z1) (Liang-Barsky); null when it misses
function clipSeg(A, B2, x0, z0, x1, z1) {
  let t0 = 0, t1 = 1; const dx = B2[0] - A[0], dz = B2[1] - A[1];
  for (const [p, q] of [[-dx, A[0] - x0], [dx, x1 - A[0]], [-dz, A[1] - z0], [dz, z1 - A[1]]]) {   // edges inclusive: both tiles find the same crossing
    if (p === 0) { if (q < 0) return null; continue; }
    const r = q / p; if (p < 0) { if (r > t1) return null; if (r > t0) t0 = r; } else { if (r < t0) return null; if (r < t1) t1 = r; }
  }
  return [[A[0] + dx * t0, A[1] + dz * t0], [A[0] + dx * t1, A[1] + dz * t1]];
}
// A* on the 32-block grid: distance + grade + water (bridges are allowed but costly)
// traffic a place draws (the plan's burgs: size, capital, living); decay of what no one keeps up
const SIZE_T = { city: 5, town: 4, village: 2.5, hamlet: 1.5, huge: 4, large: 3, medium: 2, small: 1.5 };
function traffic(n) {
  if (!n) return 0.5;
  let t = n.capital ? 6 : n.kind === 'trunk' ? 2 : n.kind === 'portal' ? 2 : n.kind === 'imported_gate' ? 3 : SIZE_T[n.size] ?? ({ settlement: 4, village_ruin: 2, castle: 2, manor: 1.5, inn: 1.2, waystation: 1.2, empire_seat: 4, empire_outpost: 1.5 })[n.kind] ?? 0.5;
  if (n.living === false) t *= 0.5;
  return t;
}
const decayOf = n => !n || n.state === null ? 0.5 : ({ fallen: 0.85, besieged: 0.6, rebuilding: 0.35, held: 0.1 })[n.state] ?? 0.5;
// A* on the 16-block grid, 4-connected: distance + grade + water (bridges allowed but costly); imported chunks closed
function routeCells(A, Bn, x0, z0, hAt, Wt, OB) {
  const ci = p => Math.max(0, Math.min(NC - 1, Math.floor((p.x - x0) / CELL))), cj = p => Math.max(0, Math.min(NC - 1, Math.floor((p.z - z0) / CELL)));
  const si = ci(A), sj = cj(A), ti = ci(Bn), tj = cj(Bn), N2 = NC * NC;
  const gS = new Float32Array(N2).fill(1e9), came = new Int32Array(N2).fill(-1), closed = new Uint8Array(N2);
  const H = new Heap(), push = (k, f) => H.push(k, f);
  const s0 = si + sj * NC, t0 = ti + tj * NC;
  gS[s0] = 0; push(s0, 0);
  let steps = 0;
  while (H.n && steps++ < 6000) {
    const k = H.pop();
    if (closed[k]) continue; closed[k] = 1;
    if (k === t0) break;
    const i = k % NC, j = (k - i) / NC, h0 = hAt(i, j);
    for (let q = 0; q < 4; q++) {
      const di = N4[q][0], dj = N4[q][1], ni = i + di, nj = j + dj; if (ni < 0 || nj < 0 || ni >= NC || nj >= NC) continue;
      const nk = ni + nj * NC; if (closed[nk]) continue;
      const h1 = hAt(ni, nj), grade = Math.abs(h1 - h0) / CELL;
      if (Wt[nk] === 2 && nk !== t0) continue;   // imported chunks are fixed: roads go round them
      // steep cells cost a great deal: routes go along the contours and round the hills, not straight up them
      const c = gS[k] + CELL * (1 + 60 * grade * grade + (grade > 0.3 ? 20 : 0) + (grade > 0.7 ? 60 : 0)) + (Wt[nk] ? 260 : 0) + (OB && OB[nk] && nk !== t0 && k !== s0 ? 900 : 0);   // through a building only to reach it
      if (c < gS[nk]) { gS[nk] = c; came[nk] = k; push(nk, c + (Math.abs(ti - ni) + Math.abs(tj - nj)) * CELL); }
    }
  }
  if (came[t0] < 0 && t0 !== s0) return null;
  const cells = []; for (let k = t0; k >= 0; k = came[k]) { cells.push(k); if (k === s0) break; }
  return cells.reverse();
}
// ---------------- plan layers ----------------
const UNDER = new Set(['mine', 'dungeon', 'sanctum', 'deep_city', 'vault', 'dungeon_room', 'fossil', 'buried_treasure']);
const WAR = new Set(['battlefield', 'siege_camp', 'burned_farmstead', 'war_camp', 'ruined_gate', 'raider_camp']), PLAGUE = new Set(['plague_pit', 'plague_village']);
const MAJOR = new Set(['imported_gate', 'settlement', 'village', 'village_ruin', 'castle', 'manor', 'portal', 'waystone', 'inn', 'empire_seat', 'empire_outpost', 'citadel']);
function provinceLinks(plan, x, z) {
  try { const a = plan.atlas(x, z); return { a, links: [a.province?.id, a.state.id].filter(Boolean) }; } catch (e) { return { a: null, links: [] }; }
}
function buildPois(plan, tx, tz) {
  const g = plan.gen, out = [], x0 = tx * REG, z0 = tz * REG, x1 = x0 + REG - 1, z1 = z0 + REG - 1;
  const inT = (x, z) => x >= x0 && x <= x1 && z >= z0 && z <= z1;
  let sites = [];
  try { sites = g.st.near(0, x0, z0, x1, z1); } catch (e) { sites = []; }
  for (const s of sites) {
    if (!inT(s.x, s.z) || s.type === 'landmark' || s.type === 'settlement' || s.type === 'realm') continue;   // burgs live in the burgs layer
    const kind = s.kind || s.type;
    const { a, links } = provinceLinks(plan, s.x, s.z);
    const ev = a && (WAR.has(kind) ? a.history.find(e => e.kind === 'war') : PLAGUE.has(kind) ? a.history.find(e => e.kind === 'plague') : null);
    if (ev) links.push(ev.id);
    out.push(element('pois', kind, s.x + ',' + s.z, { kind: 'circle', x: s.x, z: s.z, r: s.foot || s.r || 12 },
      { kind, importBand: g.imp ? g.importDist(s.x, s.z) < 48 : false, type: s.type, living: !!s.living, state: s.state || null, vacant: !!s.vacant, under: UNDER.has(kind), siteId: s.id, y: s.y },
      a ? { people: a.fragmentCtx.people, era: a.fragmentCtx.era, topic: WAR.has(kind) ? 'war' : PLAGUE.has(kind) ? 'plague' : a.fragmentCtx.topic, event: ev ? ev.id : null } : null, links));
  }
  try {
    for (const sc of scenesIn(g, x0, z0, x1, z1)) if (inT(sc.x, sc.z)) {
      const { a, links } = provinceLinks(plan, sc.x, sc.z);
      out.push(element('pois', 'scene', sc.template + ':' + sc.id, { kind: 'circle', x: sc.x, z: sc.z, r: 60 },
        { template: sc.template, theme: sc.theme, parts: sc.elements.filter(Boolean).map(e => ({ name: e.name, x: e.x, z: e.z, r: e.r, renderer: e.renderer })) },
        { scene: sc.id, story: sc.story ? { who: sc.story.who, what: sc.story.what } : null, people: a?.fragmentCtx.people }, links));
    }
  } catch (e) { /* planning never breaks generation */ }
  try {
    for (const f of featuresNear(g, x0, z0, x1, z1)) if (inT(f.x, f.z)) out.push(element('pois', 'landform', (f.type || f.kind) + ':' + f.x + ',' + f.z, { kind: 'circle', x: f.x, z: f.z, r: f.r || 10 }, { kind: f.type || f.kind }));
  } catch (e) { /* none */ }
  return out;
}
function buildRoutes(plan, tx, tz) {
  const g = plan.gen, R = roadNet(g, tx, tz), out = [];
  R.roads.forEach((r, k) => {
    const a = R.nodes[r.from], b = R.nodes[r.to];
    const major = r.cls !== 'trail';
    // segments over water (a ford where a shallow river crosses, a bridge over deep or wide water): computed when
    // first read (the review map), not when the tile is planned
    const segsOf = () => {
      const segs = []; let cur = null;
      for (let s2 = 0; s2 <= r.len; s2 += 4) {
        const p = pointAlong(r, s2), c = g.col(Math.round(p[0]), Math.round(p[1]));
        const kind = c.water > c.h ? (c.water - c.h <= 1 && c.river < 1.5 ? 'ford' : 'bridge') : 'way';
        if (!cur || cur.kind !== kind) { if (cur) cur.u1 = s2; cur = { kind, u0: s2, u1: s2 }; segs.push(cur); }
      }
      if (cur) cur.u1 = r.len;
      for (const sg of segs) if (sg.kind === 'ford' && sg.u1 - sg.u0 > 10) sg.kind = 'bridge';
      return segs;
    };
    const e = element('routes', r.cls === 'highway' ? 'highway' : major ? 'road' : 'trail', tx + ',' + tz + ':' + k, { kind: 'polyline', pts: r.pts, w: r.w },
      { legacy: r, kind: r.cls, traffic: r.traffic, decay: r.decay, len: Math.round(r.len), w: +r.w.toFixed(2), wood: r.wood, theme: r.theme, get segs() { return this._segs || (this._segs = segsOf()); }, from: a ? a.kind : null, to: b ? b.kind : null },
      r.theme ? { theme: r.theme } : null, []);
    e.bbox = [r.x0, r.z0, r.x1, r.z1];
    out.push(e);
  });
  R.nodes.forEach((n, k) => out.push(element('routes', 'junction', tx + ',' + tz + ':' + k, { kind: 'point', x: n.x, z: n.z }, { kind: n.kind, deg: n.deg || 0, theme: n.theme || null, node: n })));
  return out;
}
function pointAlong(r, s) {
  let i = 1; while (i < r.cum.length - 1 && r.cum[i] < s) i++;
  const a = r.pts[i - 1], b = r.pts[i], L = r.cum[i] - r.cum[i - 1] || 1, f = Math.max(0, Math.min(1, (s - r.cum[i - 1]) / L));
  return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
}
const RS = REALM * 640;
function buildTrunk(plan, rx, rz) {
  const g = plan.gen, out = [], burgs = plan.tile('burgs', rx, rz), state = plan.tile('atlas', rx, rz)[0];
  const cap = burgs.find(b => b.id === state.params.capital);
  if (!cap) return out;
  const wetFrac = (a, b) => { let w = 0, n = 0; for (let t = 0.1; t < 0.95; t += 0.1) { const c = g.col(Math.round(a[0] + (b[0] - a[0]) * t), Math.round(a[1] + (b[1] - a[1]) * t)); n++; if (c.water > c.h) w++; } return w / n; };
  for (const b of burgs) if (b !== cap && state.params.realm) out.push(element('trunk', 'realm_road', cap.id + '>' + b.id, { kind: 'polyline', pts: [[cap.geom.x, cap.geom.z], [b.geom.x, b.geom.z]], w: 2 }, { kind: 'realm_road', approx: true }, null, [cap.id, b.id, state.id]));
  // to the capitals east and south (each pair once), by land or by sea
  for (const [dx, dz] of [[1, 0], [0, 1], [1, 1], [1, -1]]) {
    const S2 = plan.tile('atlas', rx + dx, rz + dz)[0], c2 = S2 && plan.tile('burgs', rx + dx, rz + dz).find(b => b.id === S2.params.capital);
    if (!c2) continue;
    const A = [cap.geom.x, cap.geom.z], B = [c2.geom.x, c2.geom.z], wf = wetFrac(A, B);
    if (wf > 0.3 && cap.params.coast && c2.params.coast) out.push(element('trunk', 'sea_route', cap.id + '~' + c2.id, { kind: 'polyline', pts: [A, B], w: 3 }, { kind: 'sea_route' }, null, [cap.id, c2.id]));
    else if (wf < 0.25) out.push(element('trunk', 'highway', cap.id + '=' + c2.id, { kind: 'polyline', pts: [A, B], w: 3 }, { kind: 'highway', approx: true }, null, [cap.id, c2.id]));
  }
  if (cap.params.coast) {
    let best = null, bd = 1e18;
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) if (dx || dz) for (const b of plan.tile('burgs', rx + dx, rz + dz)) {
      if (!b.params.coast || !b.params.living) continue;
      const d = Math.hypot(b.geom.x - cap.geom.x, b.geom.z - cap.geom.z);
      if (d < bd && wetFrac([cap.geom.x, cap.geom.z], [b.geom.x, b.geom.z]) > 0.5) { bd = d; best = b; }
    }
    if (best) out.push(element('trunk', 'sea_route', cap.id + '~' + best.id, { kind: 'polyline', pts: [[cap.geom.x, cap.geom.z], [best.geom.x, best.geom.z]], w: 3 }, { kind: 'sea_route' }, null, [cap.id, best.id]));
  }
  return out;
}
function buildValley(plan) {
  let V = null; try { V = valleyPlan(plan.gen); } catch (e) { V = null; }
  if (!V) return [];
  const H = V.pts[V.pts.length - 1];
  const e = element('pois', 'valley', 'guarded', { kind: 'polyline', pts: V.pts, w: 120 }, { name: 'the guarded valley', castle: { x: Math.round(H[0]), z: Math.round(H[1]) }, len: Math.round(V.len), forestFrom: V.forestFrom }, { legend: 'the castle at the head of the valley was never taken. it was given' });
  e.id = 'plan:valley';
  return [e];
}

export const LAYERS = [
  { name: 'pois', tile: REG, pad: 160, keep: 1024, build: buildPois },
  { name: 'routes', tile: REG, off: OFF, pad: 16, keep: 1024, build: buildRoutes },
  { name: 'trunk', tile: RS, pad: RS, keep: 512, build: buildTrunk },
  { name: 'valley', tile: 0, build: buildValley },
];

// ---------------- route lookups (caravans, travellers) ----------------
// roadRoute(g, ax, az, bx, bz) -> { pts: [[x, y, z]...] (one point per block, y = the road surface), len, roads: [ids] }
// or null: the shortest way along the planned roads from the road nearest A to the road nearest B. The search
// plans the road tiles of the corridor between them (lazy; cached per world), so call it off the frame (a worker,
// or once per caravan departure) for long trips.
function nearestOn(r, x, z) {
  let bd = 1e18, bu = 0;
  for (let k = 0; k < r.pts.length - 1; k++) {
    const a = r.pts[k], b = r.pts[k + 1], vx = b[0] - a[0], vz = b[1] - a[1], L2 = vx * vx + vz * vz || 1;
    let t = ((x - a[0]) * vx + (z - a[1]) * vz) / L2; t = t < 0 ? 0 : t > 1 ? 1 : t;
    const d = Math.hypot(x - a[0] - vx * t, z - a[1] - vz * t);
    if (d < bd) { bd = d; bu = r.cum[k] + t * Math.sqrt(L2); }
  }
  return { d: bd, u: bu };
}
const ptAt = (r, s) => { let i = 1; while (i < r.cum.length - 1 && r.cum[i] < s) i++; const a = r.pts[i - 1], b = r.pts[i], L = r.cum[i] - r.cum[i - 1] || 1, f = Math.max(0, Math.min(1, (s - r.cum[i - 1]) / L)); return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]; };
export function roadRoute(g, ax, az, bx, bz, profileOf = null) {
  const m = g._roadRoutes || (g._roadRoutes = new Map()), ck = [ax, az, bx, bz].map(Math.round).join(',');
  if (m.has(ck)) return m.get(ck);
  const pad = 384, roads = new Map();
  for (const e of g.plan.query('routes', Math.min(ax, bx) - pad, Math.min(az, bz) - pad, Math.max(ax, bx) + pad, Math.max(az, bz) + pad)) if (e.type !== 'junction') roads.set(e.id, e.params.legacy);
  const vk = p => Math.round(p[0]) + ',' + Math.round(p[1]), G = new Map();
  const edge = (a, b, w, ref) => { for (const [p, q] of [[a, b], [b, a]]) { if (!G.has(p)) G.set(p, []); G.get(p).push({ to: q, w, ref }); } };
  for (const [id, r] of roads) edge(vk(r.pts[0]), vk(r.pts[r.pts.length - 1]), r.len, { id, r, dir: 1 });
  const near = (x, z) => { let best = null; for (const [id, r] of roads) { if (x < r.x0 - 300 || x > r.x1 + 300 || z < r.z0 - 300 || z > r.z1 + 300) continue; const q = nearestOn(r, x, z); if (!best || q.d < best.d) best = { id, r, ...q }; } return best; };
  const A = near(ax, az), Bq = near(bx, bz);
  if (!A || !Bq) { m.set(ck, null); return null; }
  // virtual start and goal on their roads
  for (const [v, q] of [['S', A], ['T', Bq]]) { edge(v, vk(q.r.pts[0]), q.u, { id: q.id, r: q.r, part: [q.u, 0] }); edge(v, vk(q.r.pts[q.r.pts.length - 1]), q.r.len - q.u, { id: q.id, r: q.r, part: [q.u, q.r.len] }); }
  if (A.id === Bq.id) edge('S', 'T', Math.abs(A.u - Bq.u), { id: A.id, r: A.r, part: [A.u, Bq.u] });
  // Dijkstra (the graph is small: the corridor's roads)
  const dist = new Map([['S', 0]]), prev = new Map(), done = new Set(), Q = [['S', 0]];
  while (Q.length) {
    Q.sort((a, b) => a[1] - b[1]); const [v, dv] = Q.shift();
    if (done.has(v)) continue; done.add(v); if (v === 'T') break;
    for (const e of G.get(v) || []) { const nd = dv + e.w; if (nd < (dist.get(e.to) ?? 1e18)) { dist.set(e.to, nd); prev.set(e.to, { from: v, e }); Q.push([e.to, nd]); } }
  }
  if (!prev.has('T')) { m.set(ck, null); return null; }
  const legs = []; for (let v = 'T'; v !== 'S';) { const p = prev.get(v); legs.push({ ...p, to: v }); v = p.from; }
  legs.reverse();
  const out = [], ids = [];
  for (const L of legs) {
    const r = L.e.ref.r; ids.push(L.e.ref.id);
    let u0, u1;
    if (L.e.ref.part) { const [p0, p1] = L.e.ref.part; [u0, u1] = L.from === 'S' ? [p0, p1] : L.to === 'T' ? [p1, p0] : [p0, p1]; if (L.from === 'S' && L.to === 'T') [u0, u1] = [A.u, Bq.u]; }
    else { const fwd = vk(r.pts[0]) === L.from; [u0, u1] = fwd ? [0, r.len] : [r.len, 0]; }
    const P = profileOf ? profileOf(g, r) : null, step = u1 >= u0 ? 1 : -1;
    for (let u = u0; step > 0 ? u <= u1 : u >= u1; u += step) { const p = ptAt(r, u); out.push([Math.round(p[0]), P ? P.P[Math.min(P.n - 1, Math.max(0, Math.round(u)))] + 1 : g.col(Math.round(p[0]), Math.round(p[1])).h + 1, Math.round(p[1])]); }
  }
  const res = { pts: out, len: dist.get('T'), roads: [...new Set(ids)] };
  m.set(ck, res); if (m.size > 256) m.delete(m.keys().next().value);
  return res;
}
