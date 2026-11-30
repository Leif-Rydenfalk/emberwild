// The underworld plan (plan3d): a 3D layer of the world plan under the surface, deterministic and lazy per cell.
//
// The deep is cut into cells of 256 x 128 x 256 blocks. Each cell holds one node: a site (a hold-town, a
// village of survivors, a lost city, a labyrinth, a fortress of the dark empires ...) or, where none was drawn,
// a small carved junction. Which kinds can appear, how dense they are, their stone and their light come from
// the depth band (plan3d/bands.js); past 1600 blocks down every 500 blocks brings a new stratum, so going
// deeper always brings something new, forever.
//
// Every site lives inside its own cell's vertical slab, so sites never overlap. Nodes link into one network:
//   x / z   neighbours in the same layer (tunnels, paved roads between inhabited places, rail lines, flooded
//           passages), most of the time (bond percolation 0.8: one huge connected web)
//   down    the node below (spiral stair shafts and switchback stairways), half of the time
//   surface the highest node of each column climbs a stair shaft to a well-head on dry land
//   cave    a passage to the nearest planned natural chamber (terrain/caves.js chambersNear)
//   mine    the highest node digs through to a nearby mine's deepest gallery (structures.js mines)
// Where a route meets open air (a natural cave, a cavern, a chasm) its floor becomes a bridge.
//
// Emission is section-local (underSection): a section asks only the nodes of the 3x3x3 cells around it and
// the column's surface links; plans (structgen Plans: clipped paint ops) are built once per node / route
// and cached. Lights only where folk live. Sound emitters (plan.sounds) for the sound builder.
import { hash3 } from '../noise.js';
import { Plan, Rand } from '../structgen/core.js';
import { BY_NAME as B } from '../blocks.js';
import { bandOf, dangerOfDepth, lootTier, KIND_ROLE } from './bands.js';
import { planSite } from './sites.js';
import { planRoute } from './routes.js';
import { chambersNear } from '../terrain/caves.js';

export const CX = 256, CY = 128;
const DEEP_FLOOR_GY = -8;   // cell gy -8 spans y -1024..-897: the last layer above the bedrock floor of the world
const SEA = 120;
// sizes per kind: [rmin, rmax, hmin, hmax, below]
const SIZE = {
  junction: [4, 4, 5, 5, 2], survivor_village: [22, 34, 14, 22, 4], hold_town: [40, 58, 26, 40, 3], lake_dock: [26, 40, 16, 26, 9],
  lava_forge: [18, 26, 14, 20, 3], mine_works: [24, 40, 4, 6, 18], quarry: [28, 44, 18, 24, 32], catacomb: [20, 30, 5, 6, 3],
  labyrinth: [26, 42, 5, 6, 8], lost_city: [44, 60, 30, 50, 3], pillared_hall: [36, 56, 34, 56, 3], chasm_bridge: [30, 44, 14, 22, 66],
  hunger_temple: [20, 30, 16, 24, 7], prison: [22, 32, 10, 12, 3], dark_fortress: [34, 48, 22, 32, 3], lich_tomb: [22, 30, 9, 11, 3],
  hush_deep: [30, 46, 18, 30, 3], monster_nest: [16, 24, 10, 14, 3], brood_nest: [26, 38, 14, 22, 3], ember_roots: [30, 46, 24, 38, 3],
};
const UNDER_KINDS = /^(mine|dungeon|sanctum|deep_city|dungeon_room)$/;

function cacheOf(g) { return g._u3d || (g._u3d = { nodes: new Map(), plans: new Map(), tops: new Map(), edges: new Map() }); }
const k3 = (a, b, c) => a + ',' + b + ',' + c;
function lru(m, k, v, max) { if (m.size >= max) m.delete(m.keys().next().value); m.set(k, v); return v; }
const groundAt = (g, x, z) => g.col(Math.round(x), Math.round(z)).h;

// ---------------- nodes ----------------
export function nodeAt(g, gx, gy, gz) {
  const C = cacheOf(g), k = k3(gx, gy, gz);
  if (C.nodes.has(k)) return C.nodes.get(k);
  return lru(C.nodes, k, makeNode(g, gx, gy, gz), 20000);
}
function makeNode(g, gx, gy, gz) {
  if (gy < DEEP_FLOOR_GY) return null;   // below the bedrock floor of the world (y -1025) the Deep takes over (src/deep)
  const seed = g.seed, rng = new Rand((hash3(gx, gy, gz, seed + 32601) * 2147483647) | 0, 3, seed);
  const x0 = Math.round(gx * CX + 64 + rng.f() * 128), z0 = Math.round(gz * CX + 64 + rng.f() * 128);
  const base = gy * CY, ground = Math.min(groundAt(g, x0, z0), groundAt(g, x0 + 40, z0), groundAt(g, x0 - 40, z0), groundAt(g, x0, z0 + 40), groundAt(g, x0, z0 - 40));
  if (base + 40 > ground - 30) return null;   // too near the surface: this column's layer ends above
  const yMid = base + 64, depth = groundAt(g, x0, z0) - yMid, band = bandOf(depth, seed);
  const want = rng.chance(band.p) ? rng.wpick(band.kinds) : 'junction';
  const sc = band.scale || 1;
  let x = x0, z = z0, y = 0, kind = 'junction', rx = 4, rz = 4, h = 5, below = 2;
  // up to six placements: the drawn spot, then other spots in the cell, a little smaller each time. A site that
  // would cut a colossal cavern, a big planned chamber's heart or an old under-place (mine, dungeon, the deep
  // city) moves aside instead of giving up; only when nothing fits does the cell keep a junction
  if (want !== 'junction') for (let t = 0; t < 6; t++) {
    const [r0, r1, h0, h1, bl] = SIZE[want], f = [1, 1, 0.85, 0.85, 0.72, 0.6][t];
    const px = t ? Math.round(gx * CX + 40 + rng.f() * 176) : x0, pz = t ? Math.round(gz * CX + 40 + rng.f() * 176) : z0;
    let qx = Math.max(Math.round(r0 * 0.6), Math.min(62, Math.round(rng.range(r0, r1) * sc * f))), qz = Math.max(Math.round(r0 * 0.6), Math.min(62, Math.round(qx * rng.range(0.75, 1.15))));
    let qh = Math.max(Math.round(h0 * 0.7), Math.min(60, Math.round(rng.range(h0, h1) * (sc > 1 ? Math.sqrt(sc) : 1) * (f < 1 ? 0.9 : 1))));
    // the slab: the whole site (mantle included) stays in [base, base + CY - 1]
    const ylo = base + bl + 4; let yhi = base + CY - 5 - qh;
    if (yhi < ylo) { qh = Math.max(4, base + CY - 5 - ylo); yhi = ylo; }
    // rock above: a site keeps 24 blocks of ground over its vault (shallow sites sink to fit under the land)
    const roof = Math.min(groundAt(g, px - qx, pz - qz), groundAt(g, px + qx, pz - qz), groundAt(g, px - qx, pz + qz), groundAt(g, px + qx, pz + qz), groundAt(g, px, pz));
    yhi = Math.min(yhi, roof - 24 - qh);
    if (yhi < ylo) continue;
    const qy = Math.round(ylo + rng.f() * (yhi - ylo));
    let ok = true;
    for (const ch of chambersNear(g, px, qy, pz, Math.max(qx, qz) + 40)) {
      if (ch.kind === 'room') continue;
      const inY = Math.abs(ch.y - (qy + qh / 2)) < ch.ry + qh / 2 + 4;
      if (ch.kind === 'colossal' ? (Math.abs(ch.x - px) < qx + ch.rx + 4 && Math.abs(ch.z - pz) < qz + ch.rz + 4 && inY)
        : (Math.abs(ch.x - px) < qx + ch.rx * 0.4 && Math.abs(ch.z - pz) < qz + ch.rz * 0.4 && inY)) { ok = false; break; }
    }
    if (ok && g.st && qy > -64) for (const st of g.st.near(0, px - qx - 40, pz - qz - 40, px + qx + 40, pz + qz + 40)) {
      if (!UNDER_KINDS.test(st.kind || st.type)) continue;
      const sr = Math.min(st.r || 40, 48) + 6;   // a mine's r is its search reach; its galleries keep near the centre
      if (Math.abs(st.x - px) < qx + sr && Math.abs(st.z - pz) < qz + sr && Math.abs((st.y ?? 40) - (qy + qh / 2)) < qh / 2 + 20) { ok = false; break; }
    }
    if (!ok) continue;
    x = px; z = pz; y = qy; rx = qx; rz = qz; h = qh; below = bl; kind = want; break;
  }
  if (kind === 'junction') {
    const roof = Math.min(groundAt(g, x, z), ground);
    y = Math.round(base + 6 + rng.f() * (CY - 20));
    y = Math.min(y, roof - 32, base + CY - 12);
    if (y - below - 3 < base) return null;
  }
  const d = groundAt(g, x, z) - y;
  const id = (hash3(gx, gy, gz, seed + 32611) * 2147483647) | 0;
  const n = { gx, gy, gz, x, y, z, rx, rz, h, below, kind, depth: d, band, role: KIND_ROLE[kind] || 'none', danger: dangerOfDepth(d), tier: lootTier(d), id, base, yMin: base + 4 };
  n.gates = { px: [x + rx + 1, y, z], nx: [x - rx - 1, y, z], pz: [x, y, z + rz + 1], nz: [x, y, z - rz - 1] };
  n.bb = { x0: x - rx - 5, y0: y - below - 3, z0: z - rz - 5, x1: x + rx + 5, y1: y + h + 3, z1: z + rz + 5 };   // the gate passages reach 5 out
  return n;
}
// the highest node of the column (gx, gz): the one that climbs to the surface
export function topNode(g, gx, gz) {
  const C = cacheOf(g), k = gx + ',' + gz;
  if (C.tops.has(k)) return C.tops.get(k);
  let t = null;
  for (let gy = 3; gy >= -3 && !t; gy--) t = nodeAt(g, gx, gy, gz);
  return lru(C.tops, k, t, 8000);
}

// ---------------- edges ----------------
const HSH = (n, s, g) => hash3(n.gx * 3 + s, n.gy * 7 + s, n.gz * 5 + s, g.seed + 32621);
// the edges a node owns (each link belongs to exactly one node): [{ key, kind, style, a, b, from, to, ... }]
export function edgesOf(g, n) {
  if (!n) return [];
  const C = cacheOf(g), k = k3(n.gx, n.gy, n.gz);
  if (C.edges.has(k)) return C.edges.get(k);
  const out = [];
  const folk = m => m.role === 'folk';
  const horiz = (m, axis) => {
    const r = HSH(n, axis === 'x' ? 11 : 13, g);
    let style = 'tunnel';
    if (folk(n) && folk(m)) style = 'road';
    else if (n.band.key === 'shallow') style = r < 0.25 ? 'road' : 'tunnel';
    else if (n.band.key === 'deep') style = r < 0.3 ? 'rail' : r < 0.42 || n.band.twist === 'flooded' ? 'flooded' : 'tunnel';
    else style = r < 0.2 ? 'rail' : r < 0.35 || n.band.twist === 'flooded' ? 'flooded' : 'carved';
    return style;
  };
  const nx = nodeAt(g, n.gx + 1, n.gy, n.gz);
  if (nx && HSH(n, 1, g) < 0.8) out.push({ kind: 'x', style: horiz(nx, 'x'), a: n, b: nx, from: n.gates.px, to: nx.gates.nx, dirA: [1, 0], dirB: [-1, 0] });
  const nz = nodeAt(g, n.gx, n.gy, n.gz + 1);
  if (nz && HSH(n, 2, g) < 0.8) out.push({ kind: 'z', style: horiz(nz, 'z'), a: n, b: nz, from: n.gates.pz, to: nz.gates.nz, dirA: [0, 1], dirB: [0, -1] });
  const nd = nodeAt(g, n.gx, n.gy - 1, n.gz);
  if (nd && HSH(n, 3, g) < 0.5) {
    const gi = Math.floor(HSH(n, 4, g) * 4), names = ['px', 'nx', 'pz', 'nz'], dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    const fromG = n.gates[names[gi]], dir = dirs[gi];
    // the lower gate nearest the upper one
    let best = 0, bd = 1e9; for (let i = 0; i < 4; i++) { const p = nd.gates[names[i]], dd = Math.hypot(p[0] - fromG[0], p[2] - fromG[2]); if (dd < bd) { bd = dd; best = i; } }
    out.push({ kind: 'down', style: HSH(n, 5, g) < 0.55 ? 'shaft' : 'stairway', a: n, b: nd, from: fromG, to: nd.gates[names[best]], dirA: dir, dirB: dirs[best] });
  }
  if (topNode(g, n.gx, n.gz) === n) {
    const e = surfaceLink(g, n); if (e) out.push(e);
    const m = mineLink(g, n); if (m) out.push(m);
  }
  if (HSH(n, 6, g) < 0.55) { const e = caveLink(g, n); if (e) out.push(e); }
  for (const e of out) { e.key = k + ':' + e.kind; e.id = (hash3(n.gx, n.gy, n.gz, g.seed + 32631 + e.kind.charCodeAt(0)) * 2147483647) | 0; e.bb = routeBox(e); }
  return lru(C.edges, k, out, 20000);
}
function routeBox(e) {
  const pts = [e.from, e.to, ...(e.via || [])], pad = 12;
  let x0 = 1e9, y0 = 1e9, z0 = 1e9, x1 = -1e9, y1 = -1e9, z1 = -1e9;
  for (const p of pts) { x0 = Math.min(x0, p[0]); y0 = Math.min(y0, p[1]); z0 = Math.min(z0, p[2]); x1 = Math.max(x1, p[0]); y1 = Math.max(y1, p[1]); z1 = Math.max(z1, p[2]); }
  const jit = e.kind === 'x' || e.kind === 'z' ? 34 : e.style === 'stairway' ? 30 : 8;
  return { x0: x0 - pad - jit, y0: y0 - 4, z0: z0 - pad - jit, x1: x1 + pad + jit, y1: y1 + (e.kind === 'surface' ? 8 : 8), z1: z1 + pad + jit };
}
// a dry point near the node, outside its footprint, where a stair shaft rises to a well-head
function surfaceLink(g, n) {
  const names = ['px', 'nx', 'pz', 'nz'], dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  for (let t = 0; t < 8; t++) {
    const gi = (Math.floor(HSH(n, 20 + t, g) * 4) + t) % 4, gate = n.gates[names[gi]], [dx, dz] = dirs[gi];
    const dist = 10 + Math.floor(HSH(n, 30 + t, g) * 22), side = Math.round((HSH(n, 40 + t, g) - 0.5) * 30);
    const sx = gate[0] + dx * dist + (dz ? side : 0), sz = gate[2] + dz * dist + (dx ? side : 0), c = g.col(sx, sz);
    if (c.water >= 0 || c.h <= SEA + 1 || c.road) continue;
    let ok = true; for (const [a, b] of [[3, 0], [-3, 0], [0, 3], [0, -3]]) { const q = g.col(sx + a, sz + b); if (q.water >= 0 || Math.abs(q.h - c.h) > 3) ok = false; }
    if (!ok) continue;
    return { kind: 'surface', style: 'entrance', a: n, b: null, from: gate, to: [sx, c.h + 1, sz], shaft: [sx, sz], top: c.h, dirA: [dx, dz] };
  }
  return null;
}
// the nearest mine whose deepest gallery lies within reach: dig through to it
function mineLink(g, n) {
  if (!g.st || n.y < -40) return null;
  let best = null, bd = 1e9;
  for (const s of g.st.near(0, n.x - 150, n.z - 150, n.x + 150, n.z + 150)) {
    if ((s.kind || s.type) !== 'mine') continue;
    let tgt = [s.x, s.y ?? 40, s.z];
    try { const P = g.st.planOf(s), u = (P.under || []).find(r => r.targets?.length); if (u) tgt = u.targets[0]; } catch (e) { void e; }
    const dd = Math.hypot(tgt[0] - n.x, tgt[2] - n.z);
    if (dd < bd && dd < 150 && tgt[1] > n.y + 4) { bd = dd; best = { s, tgt }; }
  }
  if (!best) return null;
  const [tx, ty, tz] = best.tgt, a = Math.atan2(n.z - tz, n.x - tx), sx = Math.round(tx + Math.cos(a) * 9), sz = Math.round(tz + Math.sin(a) * 9);
  const names = ['px', 'nx', 'pz', 'nz']; let gi = 0, gd = 1e9; for (let i = 0; i < 4; i++) { const p = n.gates[names[i]], dd = Math.hypot(p[0] - sx, p[2] - sz); if (dd < gd) { gd = dd; gi = i; } }
  return { kind: 'mine', style: 'shaft', a: n, b: null, mine: best.s.id, from: n.gates[names[gi]], to: [Math.round(tx), Math.round(ty), Math.round(tz)], shaft: [sx, sz], dirA: [[1, 0], [-1, 0], [0, 1], [0, -1]][gi] };
}
// a passage to the nearest planned natural chamber (the network and the natural caves are one)
function caveLink(g, n) {
  let best = null, bd = 1e9;
  for (const ch of chambersNear(g, n.x, n.y, n.z, 140)) {
    if (ch.kind === 'colossal') continue;
    const dd = Math.hypot(ch.x - n.x, ch.z - n.z);
    if (dd < bd && dd > Math.max(n.rx, n.rz) + 12 && dd < 130 && Math.abs(ch.floorY - n.y) < 50) { bd = dd; best = ch; }
  }
  if (!best) return null;
  const names = ['px', 'nx', 'pz', 'nz'], dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  let gi = 0, gd = 1e9; for (let i = 0; i < 4; i++) { const p = n.gates[names[i]], dd = Math.hypot(p[0] - best.x, p[2] - best.z); if (dd < gd) { gd = dd; gi = i; } }
  const a = Math.atan2(n.z - best.z, n.x - best.x), ex = Math.round(best.x + Math.cos(a) * best.rx * 0.55), ez = Math.round(best.z + Math.sin(a) * best.rz * 0.55);
  return { kind: 'cave', style: n.band.key === 'shallow' ? 'tunnel' : 'carved', a: n, b: null, chamber: best, from: n.gates[names[gi]], to: [ex, best.floorY + 1, ez], dirA: dirs[gi], open: true };
}

// ---------------- plans ----------------
export function sitePlan(g, n) {
  const C = cacheOf(g), k = 's' + k3(n.gx, n.gy, n.gz);
  let p = C.plans.get(k);
  if (p) return p;
  const T = siteTerrain(g);
  p = new Plan({ id: n.id, kind: n.kind, type: n.kind, x: n.x, z: n.z, y: n.y }, T);
  const ctx = { kind: n.kind, x: n.x, y: n.y, z: n.z, rx: n.rx, rz: n.rz, h: n.h, below: n.below, yMin: n.yMin, band: n.band, fam: n.band.fam, twist: n.band.twist || 'none',
    danger: n.danger, tier: n.tier, id: n.id, seed: (g.seed + n.id) | 0, rng: new Rand(n.id, 32641, g.seed) };
  planSite(p, ctx);
  p.node = n;
  return lru(C.plans, k, p, 600);
}
export function routePlanOf(g, e) {
  const C = cacheOf(g), k = 'r' + e.key;
  let p = C.plans.get(k);
  if (p) return p;
  p = new Plan({ id: e.id, kind: 'route_' + e.style, type: 'route' }, siteTerrain(g));
  planRoute(p, e, g);
  p.edge = e;
  return lru(C.plans, k, p, 1200);
}
function siteTerrain(g) { return g._u3dT || (g._u3dT = { ground: (x, z) => g.col(x, z).h, water: () => -1, biome: () => 'cave' }); }

// every plan that may touch the box, in a fixed global order (routes first, then sites; by cell)
const ovl = (a, x0, y0, z0, x1, y1, z1) => a.x0 <= x1 && a.x1 >= x0 && a.y0 <= y1 && a.y1 >= y0 && a.z0 <= z1 && a.z1 >= z0;
export function plansIn(g, x0, y0, z0, x1, y1, z1) {
  const routes = [], sites = [];
  const gx0 = Math.floor((x0 - 200) / CX), gx1 = Math.floor((x1 + 200) / CX), gz0 = Math.floor((z0 - 200) / CX), gz1 = Math.floor((z1 + 200) / CX);
  const gy0 = Math.floor(y0 / CY) - 1, gy1 = Math.floor(y1 / CY) + 1;
  for (let gx = gx0; gx <= gx1; gx++) for (let gz = gz0; gz <= gz1; gz++) {
    const top = topNode(g, gx, gz);
    if (!top) continue;
    for (let gy = Math.min(gy1, top.gy); gy >= gy0; gy--) {
      const n = nodeAt(g, gx, gy, gz); if (!n) continue;
      if (ovl(n.bb, x0, y0, z0, x1, y1, z1)) sites.push(n);
      for (const e of edgesOf(g, n)) if (ovl(e.bb, x0, y0, z0, x1, y1, z1)) routes.push(e);
    }
    // the top node's links climb past the window
    if (top.gy < gy0) for (const e of edgesOf(g, top)) if ((e.kind === 'surface' || e.kind === 'mine') && ovl(e.bb, x0, y0, z0, x1, y1, z1)) routes.push(e);
  }
  return { routes, sites };
}
// the highest y any underworld build reaches over a chunk column (surface well-heads included): quick reject
function colTop(g, cx, cz) {
  const C = cacheOf(g), k = 'T' + cx + ',' + cz;
  if (C.tops.has(k)) return C.tops.get(k);
  let t = -1e9;
  const x0 = cx * 16, z0 = cz * 16, gx0 = Math.floor((x0 - 200) / CX), gx1 = Math.floor((x0 + 215) / CX), gz0 = Math.floor((z0 - 200) / CX), gz1 = Math.floor((z0 + 215) / CX);
  for (let gx = gx0; gx <= gx1; gx++) for (let gz = gz0; gz <= gz1; gz++) {
    const top = topNode(g, gx, gz); if (!top) continue;
    t = Math.max(t, top.bb.y1);
    for (const e of edgesOf(g, top)) if (e.bb.x0 <= x0 + 15 && e.bb.x1 >= x0 && e.bb.z0 <= z0 + 15 && e.bb.z1 >= z0) t = Math.max(t, e.bb.y1);
  }
  return lru(C.tops, k, t, 20000);
}

// ---------------- emission ----------------
export const U3D_STATS = { sections: 0, touched: 0, ms: 0, plans: 0 };
class SecSink {
  constructor() { this.d = null; this.base = 0; this.ox = 0; this.oy = 0; this.oz = 0; this.n = 0; }
  set(x, y, z, b) { this.d[this.base + (x - this.ox) + ((z - this.oz) << 4) + ((y - this.oy) << 8)] = b; this.n++; }
  get(x, y, z) { return this.d[this.base + (x - this.ox) + ((z - this.oz) << 4) + ((y - this.oy) << 8)]; }
}
const SINK = new SecSink();
// write the underworld into one 16^3 section (d[base + lx + lz*16 + ly*256]); returns blocks written
export function underSection(g, d, base, ox, oy, oz) {
  if (oy > colTop(g, ox >> 4, oz >> 4)) return 0;
  const t0 = performance.now();
  const { routes, sites } = plansIn(g, ox, oy, oz, ox + 15, oy + 15, oz + 15);
  U3D_STATS.sections++;
  if (!routes.length && !sites.length) { U3D_STATS.ms += performance.now() - t0; return 0; }
  const s = SINK; s.d = d; s.base = base; s.ox = ox; s.oy = oy; s.oz = oz; s.n = 0;
  for (const e of routes) { routePlanOf(g, e).emit(s, ox, oy, oz, ox + 15, oy + 15, oz + 15); U3D_STATS.plans++; }
  for (const n of sites) { sitePlan(g, n).emit(s, ox, oy, oz, ox + 15, oy + 15, oz + 15); U3D_STATS.plans++; }
  s.d = null;
  if (s.n) U3D_STATS.touched++;
  U3D_STATS.ms += performance.now() - t0;
  return s.n;
}

// ---------------- queries (game, tests, renders, the other builders) ----------------
// the site (node) whose envelope holds the point, else null
export function siteAt(g, x, y, z) {
  const gx = Math.floor((x - 0) / CX), gy = Math.floor(y / CY), gz = Math.floor(z / CX);
  for (let a = gx - 1; a <= gx + 1; a++) for (let b = gz - 1; b <= gz + 1; b++) {
    const n = nodeAt(g, a, gy, b);
    if (n && x >= n.bb.x0 && x <= n.bb.x1 && y >= n.bb.y0 && y <= n.bb.y1 && z >= n.bb.z0 && z <= n.bb.z1) return n;
  }
  return null;
}
// sites near a point (radius in blocks, xz; dy within CY)
export function sitesNear(g, x, y, z, r = 256) {
  const out = [];
  for (let gx = Math.floor((x - r) / CX); gx <= Math.floor((x + r) / CX); gx++) for (let gz = Math.floor((z - r) / CX); gz <= Math.floor((z + r) / CX); gz++) for (let gy = Math.floor((y - CY) / CY); gy <= Math.floor((y + CY) / CY); gy++) {
    const n = nodeAt(g, gx, gy, gz); if (n && n.kind !== 'junction' && Math.hypot(n.x - x, n.z - z) <= r) out.push(n);
  }
  return out;
}
// sitesNear when every node it reads is already in this thread's cache (the sites worker's warm-up), else undefined: nothing
// is made here (round 5: villagers' towns below, a cold node 250 ms in one tick of a flight)
export function sitesNearKnown(g, x, y, z, r = 256) {
  const C = cacheOf(g);
  for (let gx = Math.floor((x - r) / CX); gx <= Math.floor((x + r) / CX); gx++) for (let gz = Math.floor((z - r) / CX); gz <= Math.floor((z + r) / CX); gz++) for (let gy = Math.floor((y - CY) / CY); gy <= Math.floor((y + CY) / CY); gy++) if (!C.nodes.has(k3(gx, gy, gz))) return undefined;
  return sitesNear(g, x, y, z, r);
}
// the nodes sitesNear(x, y, z, r) reads, as [key, node | null] (round 4: the sites worker makes them, warmNodes puts them in
// this thread's cache: a cold node is the generator's ground, caves and structure cells, 272 ms in one villagers tick)
// ry: the height round y (round 6: the warm-up covers y +- (CY + 48), so a player who climbs or sinks a little within the
// warm-up's 32-block tolerance does not read a cold layer; that made the 8 s fallback plan a town here, 250-364 ms on the M1)
export function nodesFor(g, x, y, z, r = 256, ry = CY) {
  const out = [];
  for (let gx = Math.floor((x - r) / CX); gx <= Math.floor((x + r) / CX); gx++) for (let gz = Math.floor((z - r) / CX); gz <= Math.floor((z + r) / CX); gz++) for (let gy = Math.floor((y - ry) / CY); gy <= Math.floor((y + ry) / CY); gy++) out.push([k3(gx, gy, gz), nodeAt(g, gx, gy, gz)]);
  return out;
}
export function warmNodes(g, list) { const C = cacheOf(g); let n = 0; for (const [k, v] of list || []) if (!C.nodes.has(k)) { lru(C.nodes, k, v, 20000); n++; } return n; }
// a living record for the villagers / mobs / empires systems: residents, town (folk), garrison (evil), food
export function siteRecord(g, n) {
  const p = sitePlan(g, n);
  return { kind: n.kind, under: true, id: n.id, x: n.x, y: n.y, z: n.z, r: Math.max(n.rx, n.rz), depth: n.depth, band: n.band.key, role: n.role, danger: n.danger, tier: n.tier,
    residents: p.residents || null, town: p.town || null, garrison: p.garrison || null, food: p.food || null, sounds: p.sounds || [], plan: p };
}
// ambience at a point for the sound builder: the nearest emitter's tag inside its radius, the hall size, depth
export function ambienceAt(g, x, y, z) {
  const n = siteAt(g, x, y, z); if (!n || n.kind === 'junction') return null;
  const p = sitePlan(g, n); let best = null, bd = 1e9;
  for (const s of p.sounds || []) { const dd = Math.hypot(s.x - x, s.y - y, s.z - z); if (dd < s.r && dd < bd) { bd = dd; best = s; } }
  return { kind: n.kind, tag: best ? best.tag : 'still', size: Math.max(n.rx, n.rz, n.h), depth: n.depth, lit: n.role === 'folk' };
}
// chest loot for a generated chest underground: the table the planner marked, and how deep it lies
export function underLootAt(g, x, y, z) {
  const n = siteAt(g, x, y, z); if (!n) return null;
  const m = sitePlan(g, n).markerAt(x, y, z); if (!m || m.t !== 'chest') return null;
  return { table: m.table, tier: n.tier, kind: n.kind, depth: n.depth, danger: n.danger, living: n.role === 'folk' };
}
// graph for tests and maps: nodes and links over a cell window
export function networkIn(g, gx0, gx1, gy0, gy1, gz0, gz1) {
  const nodes = [], links = [];
  for (let gx = gx0; gx <= gx1; gx++) for (let gz = gz0; gz <= gz1; gz++) for (let gy = gy1; gy >= gy0; gy--) {
    const n = nodeAt(g, gx, gy, gz); if (!n) continue;
    nodes.push(n);
    for (const e of edgesOf(g, n)) links.push(e);
  }
  return { nodes, links };
}
export { bandOf } from './bands.js';
void B;
