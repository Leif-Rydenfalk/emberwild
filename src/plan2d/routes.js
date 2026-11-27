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
import { REALM } from '../structgen/land.js';
// roads are planned lazily per 512 tile (only tiles a column touches); tiles meet at shared edge portals so the
// network still runs on across the world. Routing grid is 16 blocks.
const SEA = 120, REG = 512, CELL = 16, NC = REG / CELL;
// places people walked to: only these get roads (underground rooms, wrecks, fossils, buried caches never do)
const ROADED = new Set(['settlement', 'village', 'village_ruin', 'castle', 'manor', 'tower', 'hall', 'homestead', 'burned_farmstead', 'battlefield',
  'siege_camp', 'plague_pit', 'shrine', 'waystation', 'watchtower', 'ruined_watchtower', 'inn', 'empire_seat', 'empire_outpost', 'war_camp',
  'pillager_outpost', 'ruined_gate', 'desert_well', 'fishing_hut', 'hermit_hut', 'lighthouse', 'jungle_shrine', 'raider_camp', 'trail_ruin', 'tomb', 'waystone']);

// ---------------- the road graph of one region ----------------
function portal(g, ex, ez, horiz) {
  // a crossing point on the shared edge between two regions (both sides compute the same point)
  const s = g.seed + 81001 + (horiz ? 0 : 7);
  if (hash3(ex, horiz ? 1 : 2, ez, s) > 0.5) return null;
  const t = 0.2 + 0.6 * hash3(ex, horiz ? 3 : 4, ez, s);
  const x = Math.round(horiz ? ex * REG + t * REG : ex * REG), z = Math.round(horiz ? ez * REG : ez * REG + t * REG);
  const c = g.col(x, z);
  return c.water < 0 && c.h > SEA + 1 ? { x, z, kind: 'portal' } : null;
}
export function roadNet(g, rx, rz) {
  const m = g._roadNets || (g._roadNets = new Map()), key = rx * 65537 + rz;
  let R = m.get(key);
  if (R) return R;
  R = { roads: [], nodes: [] };
  m.set(key, R);
  if (m.size > 1024) m.delete(m.keys().next().value);
  const x0 = rx * REG, z0 = rz * REG, x1 = x0 + REG, z1 = z0 + REG, nodes = [];
  try {
    for (const s of g.st.near(0, x0, z0, x1 - 1, z1 - 1)) if (ROADED.has(s.kind || s.type) && s.x >= x0 && s.x < x1 && s.z >= z0 && s.z < z1) nodes.push({ x: s.x, z: s.z, kind: s.kind || s.type });
    for (const sc of scenesIn(g, x0, z0, x1 - 1, z1 - 1)) for (const e of sc.elements) if (e.renderer === 'structgen' && e.x >= x0 && e.x < x1 && e.z >= z0 && e.z < z1) nodes.push({ x: e.x, z: e.z, kind: e.name, theme: sc.template });
  } catch (err) { /* planning must never break generation */ }
  for (const p of [portal(g, rx, rz, true), portal(g, rx, rz + 1, true), portal(g, rx, rz, false), portal(g, rx + 1, rz, false)]) if (p) nodes.push(p);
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
  // coarse terrain of the region for routing
  const H = new Float32Array(NC * NC).fill(NaN), Wt = new Uint8Array(NC * NC);
  const hAt = (i, j) => { const k = i + j * NC; if (Number.isNaN(H[k])) { const c = g.col(x0 + i * CELL + (CELL >> 1), z0 + j * CELL + (CELL >> 1)); H[k] = c.h; Wt[k] = c.water >= 0 ? 1 : 0; } return H[k]; };
  const deg = new Int32Array(n);
  for (const [a, b] of edges) {
    const pts = route(nodes[a], nodes[b], x0, z0, hAt, Wt);
    if (!pts) continue;
    deg[a]++; deg[b]++;
    const id = (hash3(rx * 97 + a, rz * 13 + b, 9, g.seed + 81005) * 2147483647) | 0;
    const cum = [0]; for (let k = 1; k < pts.length; k++) cum.push(cum[k - 1] + Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]));
    let bx0 = 1e9, bz0 = 1e9, bx1 = -1e9, bz1 = -1e9; for (const p of pts) { bx0 = Math.min(bx0, p[0]); bx1 = Math.max(bx1, p[0]); bz0 = Math.min(bz0, p[1]); bz1 = Math.max(bz1, p[1]); }
    const theme = nodes[a].theme || nodes[b].theme || null;
    R.roads.push({ from: a, to: b, pts, cum, len: cum[cum.length - 1], id, w: 1.6 + hash3(id, 1, 2, 3) * 0.9, wood: hash3(id, 2, 3, 4) < 0.4, theme, x0: bx0 - 6, x1: bx1 + 6, z0: bz0 - 6, z1: bz1 + 6 });
  }
  nodes.forEach((nd, i) => { nd.deg = deg[i]; });
  R.nodes = nodes;
  return R;
}
// A* on the 32-block grid: distance + grade + water (bridges are allowed but costly)
function route(A, Bn, x0, z0, hAt, Wt) {
  const ci = p => Math.max(0, Math.min(NC - 1, Math.floor((p.x - x0) / CELL))), cj = p => Math.max(0, Math.min(NC - 1, Math.floor((p.z - z0) / CELL)));
  const si = ci(A), sj = cj(A), ti = ci(Bn), tj = cj(Bn), N2 = NC * NC;
  const gS = new Float32Array(N2).fill(1e9), came = new Int32Array(N2).fill(-1), closed = new Uint8Array(N2), open = [];
  const push = (k, f) => { open.push([f, k]); let i = open.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (open[p][0] <= open[i][0]) break; [open[p], open[i]] = [open[i], open[p]]; i = p; } };
  const pop = () => { const top = open[0], last = open.pop(); if (open.length) { open[0] = last; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < open.length && open[l][0] < open[m][0]) m = l; if (r < open.length && open[r][0] < open[m][0]) m = r; if (m === i) break; [open[m], open[i]] = [open[i], open[m]]; i = m; } } return top; };
  const s0 = si + sj * NC, t0 = ti + tj * NC;
  gS[s0] = 0; push(s0, 0);
  let steps = 0;
  while (open.length && steps++ < 6000) {
    const [, k] = pop();
    if (closed[k]) continue; closed[k] = 1;
    if (k === t0) break;
    const i = k % NC, j = (k - i) / NC, h0 = hAt(i, j);
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
      if (!di && !dj) continue;
      const ni = i + di, nj = j + dj; if (ni < 0 || nj < 0 || ni >= NC || nj >= NC) continue;
      const nk = ni + nj * NC; if (closed[nk]) continue;
      const h1 = hAt(ni, nj), dl = Math.hypot(di, dj) * CELL, grade = Math.abs(h1 - h0) / dl;
      const c = gS[k] + dl * (1 + 30 * grade * grade + (grade > 0.35 ? 8 : 0)) + (Wt[nk] ? 260 : 0);
      if (c < gS[nk]) { gS[nk] = c; came[nk] = k; push(nk, c + Math.hypot(ti - ni, tj - nj) * CELL); }
    }
  }
  if (came[t0] < 0 && t0 !== s0) return null;
  const cells = []; for (let k = t0; k >= 0; k = came[k]) { cells.push(k); if (k === s0) break; }
  cells.reverse();
  let pts = [[A.x, A.z]];
  for (let q = 1; q < cells.length - 1; q++) { const k = cells[q], i = k % NC, j = (k - i) / NC; pts.push([x0 + i * CELL + (CELL >> 1), z0 + j * CELL + (CELL >> 1)]); }
  pts.push([Bn.x, Bn.z]);
  for (let it = 0; it < 2; it++) {   // Chaikin smoothing: curves instead of grid corners
    const o = [pts[0]];
    for (let q = 0; q < pts.length - 1; q++) { const a = pts[q], b = pts[q + 1]; o.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25], [a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]); }
    o.push(pts[pts.length - 1]); pts = o;
  }
  return pts;
}
// ---------------- plan layers ----------------
const UNDER = new Set(['mine', 'dungeon', 'sanctum', 'deep_city', 'vault', 'dungeon_room', 'fossil', 'buried_treasure']);
const WAR = new Set(['battlefield', 'siege_camp', 'burned_farmstead', 'war_camp', 'ruined_gate', 'raider_camp']), PLAGUE = new Set(['plague_pit', 'plague_village']);
const MAJOR = new Set(['settlement', 'village', 'village_ruin', 'castle', 'manor', 'portal', 'waystone', 'inn', 'empire_seat', 'empire_outpost', 'citadel']);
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
      { kind, type: s.type, living: !!s.living, state: s.state || null, vacant: !!s.vacant, under: UNDER.has(kind), siteId: s.id, y: s.y },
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
    const major = a && b && (MAJOR.has(a.kind) || MAJOR.has(b.kind));
    // segments over water: a ford where a shallow river crosses, a bridge over deep or wide water
    const segs = []; let cur = null;
    for (let s = 0; s <= r.len; s += 4) {
      const p = pointAlong(r, s), c = g.col(Math.round(p[0]), Math.round(p[1]));
      const kind = c.water > c.h ? (c.water - c.h <= 1 && c.river < 1.5 ? 'ford' : 'bridge') : 'way';
      if (!cur || cur.kind !== kind) { if (cur) cur.u1 = s; cur = { kind, u0: s, u1: s }; segs.push(cur); }
    }
    if (cur) cur.u1 = r.len;
    for (const sg of segs) if (sg.kind === 'ford' && sg.u1 - sg.u0 > 10) sg.kind = 'bridge';
    const e = element('routes', major ? 'road' : 'trail', tx + ',' + tz + ':' + k, { kind: 'polyline', pts: r.pts, w: r.w },
      { legacy: r, kind: major ? 'road' : 'trail', len: Math.round(r.len), w: +r.w.toFixed(2), wood: r.wood, theme: r.theme, segs, from: a ? a.kind : null, to: b ? b.kind : null },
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
  { name: 'routes', tile: REG, pad: 16, keep: 1024, build: buildRoutes },
  { name: 'trunk', tile: RS, pad: RS, keep: 512, build: buildTrunk },
  { name: 'valley', tile: 0, build: buildValley },
];
