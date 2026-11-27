// Detail layer (composition framework): the small things that make the land feel lived in and lived through.
//   roads      - ancient roads planned lazily per 512 tile as a graph between sites (structures, scene buildings,
//                the waystone, tile-edge crossings shared with the neighbour tile so roads continue),
//                routed on a coarse grid for gentle grades, then drawn per column: worn cobble/gravel/path,
//                collapsed and overgrown stretches, milestones, stone or broken wooden bridges, crossroad shrines,
//                abandoned carts and warning posts by the roadside
//   waterfalls - cliff falls and mountain springs: a source in a notch feeding falling water (the engine flows it)
//                into a plunge pool; waterfallsNear() lists them for spray particles
//   decals     - per-column details from noise: rock outcrops, scree, moss patches, fallen leaves, puddles,
//                animal trails, campfire remains, carved standing stones
//   story      - the local story picks the details: battlefields (war zones) get bones, broken spears and graves;
//                plague zones get burned house remains and warning posts; pilgrim scenes get shrines
// All deterministic and section-local: planning is 2D and cached per region; drawing touches one chunk column.
import { hash3 } from '../../noise.js';
import { BY_NAME as B } from '../../blocks.js';
import { scenesIn } from './planner.js';

// roads are planned lazily per 512 tile (only tiles a column touches); tiles meet at shared edge portals so the
// network still runs on across the world. Routing grid is 16 blocks.
const SEA = 120, REG = 512, CELL = 16, NC = REG / CELL;
// places people walked to: only these get roads (underground rooms, wrecks, fossils, buried caches never do)
const ROADED = new Set(['settlement', 'village', 'village_ruin', 'castle', 'manor', 'tower', 'hall', 'homestead', 'burned_farmstead', 'battlefield',
  'siege_camp', 'plague_pit', 'shrine', 'waystation', 'watchtower', 'ruined_watchtower', 'inn', 'empire_seat', 'empire_outpost', 'war_camp',
  'pillager_outpost', 'ruined_gate', 'desert_well', 'fishing_hut', 'hermit_hut', 'lighthouse', 'jungle_shrine', 'raider_camp', 'trail_ruin', 'tomb', 'waystone']);
const sstep = (e0, e1, x) => { let t = (x - e0) / (e1 - e0); t = t < 0 ? 0 : t > 1 ? 1 : t; return t * t * (3 - 2 * t); };
function vnoise2(x, z, s) {
  const xi = Math.floor(x), zi = Math.floor(z), fx = x - xi, fz = z - zi, ux = fx * fx * (3 - 2 * fx), uz = fz * fz * (3 - 2 * fz);
  const a = hash3(xi, 0, zi, s), b = hash3(xi + 1, 0, zi, s), c = hash3(xi, 0, zi + 1, s), d = hash3(xi + 1, 0, zi + 1, s);
  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}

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
    R.roads.push({ pts, cum, len: cum[cum.length - 1], id, w: 1.6 + hash3(id, 1, 2, 3) * 0.9, wood: hash3(id, 2, 3, 4) < 0.4, theme, x0: bx0 - 6, x1: bx1 + 6, z0: bz0 - 6, z1: bz1 + 6 });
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
export function roadsNear(g, x0, z0, x1, z1) {
  const out = [];
  for (let rx = Math.floor((x0 - 16) / REG); rx <= Math.floor((x1 + 16) / REG); rx++) for (let rz = Math.floor((z0 - 16) / REG); rz <= Math.floor((z1 + 16) / REG); rz++)
    for (const r of roadNet(g, rx, rz).roads) if (r.x1 >= x0 && r.x0 <= x1 && r.z1 >= z0 && r.z0 <= z1) out.push(r);
  return out;
}
export function roadNodesNear(g, x0, z0, x1, z1) {
  const out = [];
  for (let rx = Math.floor(x0 / REG); rx <= Math.floor(x1 / REG); rx++) for (let rz = Math.floor(z0 / REG); rz <= Math.floor(z1 / REG); rz++) for (const nd of roadNet(g, rx, rz).nodes) if (nd.x >= x0 - 8 && nd.x <= x1 + 8 && nd.z >= z0 - 8 && nd.z <= z1 + 8) out.push(nd);
  return out;
}
// nearest point of a road to (x, z): { d, u (distance along), side (signed), tx, tz (direction) }
function roadDist(r, x, z) {
  let bd = 1e9, bu = 0, side = 0, tx = 1, tz = 0;
  for (let k = 0; k < r.pts.length - 1; k++) {
    const a = r.pts[k], b = r.pts[k + 1], vx = b[0] - a[0], vz = b[1] - a[1], L2 = vx * vx + vz * vz || 1;
    if (x < Math.min(a[0], b[0]) - 8 || x > Math.max(a[0], b[0]) + 8 || z < Math.min(a[1], b[1]) - 8 || z > Math.max(a[1], b[1]) + 8) continue;
    let t = ((x - a[0]) * vx + (z - a[1]) * vz) / L2; t = t < 0 ? 0 : t > 1 ? 1 : t;
    const ex = x - a[0] - vx * t, ez = z - a[1] - vz * t, d = Math.hypot(ex, ez);
    if (d < bd) { bd = d; const L = Math.sqrt(L2); bu = r.cum[k] + t * L; tx = vx / L; tz = vz / L; side = Math.sign(ex * tz - ez * tx) || 1; }
  }
  return { d: bd, u: bu, side, tx, tz };
}

// ---------------- waterfalls ----------------
const WFC = 260;
export function springAt(g, gx, gz) {
  const m = g._springs || (g._springs = new Map()), k = gx * 65537 + gz;
  if (m.has(k)) return m.get(k);
  let v = null;
  const s = g.seed + 82001;
  if (hash3(gx, 0, gz, s) < 0.5) {
    for (let t = 0; t < 8 && !v; t++) {
      const x = Math.round(gx * WFC + 20 + hash3(gx, 1 + t, gz, s) * (WFC - 40)), z = Math.round(gz * WFC + 20 + hash3(gx, 20 + t, gz, s) * (WFC - 40)), c = g.col(x, z);
      if (c.water >= 0 || c.h < SEA + 25 || c.road || c.settle > 0) continue;
      // a cliff: the lowest neighbour 4+ below, the others at or above (the notch holds the source)
      let lo = null, hi = 0;
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const n = g.col(x + dx, z + dz); if (!lo || n.h < lo.h) lo = { x: x + dx, z: z + dz, h: n.h, dx, dz }; if (n.h >= c.h) hi++; }
      if (lo && c.h - lo.h >= 4 && hi >= 2 && lo.h >= SEA) v = { x, z, y: c.h, lo, drop: c.h - lo.h };
    }
  }
  if (m.size > 20000) m.clear();
  m.set(k, v);
  return v;
}
export function waterfallsNear(g, x0, z0, x1, z1) {
  const out = [];
  for (let gx = Math.floor((x0 - 4) / WFC); gx <= Math.floor((x1 + 4) / WFC); gx++) for (let gz = Math.floor((z0 - 4) / WFC); gz <= Math.floor((z1 + 4) / WFC); gz++) {
    const v = springAt(g, gx, gz);
    if (v && v.x >= x0 - 4 && v.x <= x1 + 4 && v.z >= z0 - 4 && v.z <= z1 + 4) out.push({ x: v.x, y: v.y, z: v.z, baseX: v.lo.x, baseY: v.lo.h, baseZ: v.lo.z, drop: v.drop });
  }
  return out;
}

// ---------------- drawing into one base column ----------------
export function detailPass(g, d, cx, cz, cols) {
  const ox = cx * 16, oz = cz * 16, seed = g.seed;
  const roads = roadsNear(g, ox, oz, ox + 15, oz + 15);
  const I = (lx, y, lz) => lx + (lz << 4) + (y << 8);
  const inC = (x, z) => x >= ox && x < ox + 16 && z >= oz && z < oz + 16;
  const SOFT = new Set([B.grass, B.dirt, B.sand, B.red_sand, B.snowy_grass, B.leaf_litter, B.withered_grass, B.blighted_soil, B.scorched_earth, B.ashsoil, B.gravel, B.moss_block, B.deep_moss, B.violet_turf, B.mud, B.coarse_dirt, B.trodden_path, B.spore_turf].filter(v => v !== undefined));
  const clearUp = (lx, y, lz, n) => { for (let k = 0; k < n; k++) { const i = I(lx, y + k, lz); if (y + k < 384 && d[i] !== 0 && !SOFT.has(d[i])) { const nm = d[i]; if (nm === B.water) break; } if (y + k < 384) d[i] = 0; } };
  for (let lz = 0; lz < 16; lz++) for (let lx = 0; lx < 16; lx++) {
    const c = cols[lx + lz * 16], x = ox + lx, z = oz + lz, h = c.h;
    if (c.settle > 0) continue;
    const top = d[I(lx, h, lz)], wet = c.water > h;
    // ---- roads ----
    let rd = null, rr = null;
    for (const r of roads) { if (x < r.x0 || x > r.x1 || z < r.z0 || z > r.z1) continue; const q = roadDist(r, x, z); if (q.d < r.w + 3.5 && (!rd || q.d < rd.d)) { rd = q; rr = r; } }
    if (rd && rd.d < rr.w) {
      if (wet) {   // bridge over the water
        const deck = c.water + 2, wood = rr.wood, gap = wood && hash3(Math.floor(rd.u / 3), rr.id, 3, seed) < 0.12;
        if (!gap && deck < 380) {
          d[I(lx, deck, lz)] = wood ? B.oak_planks : (hash3(x, deck, z, seed) < 0.25 ? B.cracked_stone_bricks : B.stone_bricks);
          for (let k = 1; k <= 3; k++) d[I(lx, deck + k, lz)] = 0;
          if (rd.d > rr.w - 0.7) d[I(lx, deck + 1, lz)] = wood ? B.oak_fence : (B.cobblestone_slab ?? B.stone_slab);
          if (!wood && (Math.floor(rd.u) % 10 === 0) && rd.d < 1) for (let y = h; y < deck; y++) d[I(lx, y, lz)] = B.stone_bricks;   // piers
        }
        c.road = true;
      } else if (h >= SEA && SOFT.has(top)) {
        const collapsed = hash3(Math.floor(rd.u / 14), rr.id, 7, seed) < 0.1, over = vnoise2(rd.u / 45, rr.id % 97, seed + 2) > 0.62;
        if (!collapsed) {
          const r2 = hash3(x, 11, z, seed);
          let b = rd.d < rr.w * 0.55 ? (r2 < 0.55 ? B.cobblestone : r2 < 0.8 ? B.gravel : B.mossy_cobblestone) : (r2 < 0.5 ? B.trodden_path : r2 < 0.75 ? B.gravel : (B.coarse_dirt ?? B.dirt));
          if (over && r2 < 0.55) b = r2 < 0.3 ? B.mossy_cobblestone : B.moss_block;
          d[I(lx, h, lz)] = b; c.top = b; c.fv = null; c.road = true;
          const a = I(lx, h + 1, lz); if (d[a] !== 0 && !SOFT.has(d[a])) d[a] = 0;
        }
      }
    } else if (rd && !wet && h >= SEA && rd.d < rr.w + 1.8) {
      // roadside: milestones, carts, warning posts (story), shrines handled at nodes
      const u = rd.u, sideOk = rd.side > 0;
      if (sideOk && u % 128 < 1 && u > 20) { d[I(lx, h + 1, lz)] = B.cobblestone; d[I(lx, h + 2, lz)] = B.stone_slab; }
      if (!sideOk && Math.floor(u / 310) !== Math.floor((u - 1) / 310) && hash3(Math.floor(u / 310), rr.id, 5, seed) < 0.45) {   // an abandoned cart
        d[I(lx, h + 1, lz)] = B.oak_planks; if (h + 2 < 384) d[I(lx, h + 2, lz)] = hash3(x, 3, z, seed) < 0.5 ? (B.barrel ?? B.oak_planks) : (B.straw_bale ?? B.oak_planks);
      }
      if (c.blight > 0.4 && !c.war && sideOk && u % 200 < 1) { d[I(lx, h + 1, lz)] = B.oak_fence; d[I(lx, h + 2, lz)] = B.oak_fence; d[I(lx, h + 3, lz)] = B.ancient_bone_block; }   // a warning post
    }
    if (c.road || wet || h < SEA) continue;
    // ---- decals (story first) ----
    const bn = g.biomes[c.biome].name, r = hash3(x, 901, z, seed), slope = c.slope ?? 0;
    if (c.blight > 0.4 && c.war) {   // old battlefield
      if (r < 0.004) d[I(lx, h + 1, lz)] = B.ancient_bone_block;
      else if (r < 0.007) { d[I(lx, h + 1, lz)] = B.oak_fence; if (r < 0.0045 + 0.0025 * 0.5) d[I(lx, h + 2, lz)] = B.oak_fence; }   // broken spears
      else if (r < 0.009) { d[I(lx, h + 1, lz)] = B.stone_slab; }   // a grave marker
      continue;
    }
    if (c.blight > 0.4 && !c.war) {   // plague land: burned house remains
      const hx = Math.floor(x / 96), hz = Math.floor(z / 96);
      if (hash3(hx, 3, hz, seed + 83001) < 0.5) {
        const bx = hx * 96 + 20 + Math.floor(hash3(hx, 4, hz, seed + 83001) * 56), bz = hz * 96 + 20 + Math.floor(hash3(hx, 5, hz, seed + 83001) * 56), ex = x - bx, ez = z - bz;
        if (Math.abs(ex) <= 3 && Math.abs(ez) <= 3) {
          d[I(lx, h, lz)] = B.scorched_earth ?? B.gravel;
          if ((Math.abs(ex) === 3 || Math.abs(ez) === 3) && hash3(x, 6, z, seed) < 0.7) { const n = 1 + Math.floor(hash3(x, 7, z, seed) * 2); for (let k = 1; k <= n; k++) d[I(lx, h + k, lz)] = B.charred_planks ?? B.duskwood_planks; }
          continue;
        }
      }
    }
    // rock outcrops and scree
    const out = vnoise2(x / 7, z / 7, seed + 84001);
    if (out > 0.9 - Math.min(0.08, slope * 0.02) && bn !== 'desert' && bn !== 'beach') { d[I(lx, h + 1, lz)] = out > 0.95 ? B.mossy_cobblestone : (B.andesite ?? B.stone); continue; }
    if (slope >= 2 && c.mtn > 0.2 && vnoise2(x / 5, z / 5, seed + 84002) > 0.6) { d[I(lx, h, lz)] = hash3(x, 12, z, seed) < 0.6 ? B.gravel : B.cobblestone; c.top = d[I(lx, h, lz)]; c.fv = null; continue; }
    const forest = /forest|wood|taiga|rainforest/.test(bn);
    if (forest && top === B.grass) {
      const mn = vnoise2(x / 8, z / 8, seed + 84003);
      if (mn > 0.72) { d[I(lx, h, lz)] = B.moss_block; c.top = B.moss_block; c.fv = null; }
      else if (mn < 0.18) { d[I(lx, h, lz)] = B.leaf_litter; c.top = B.leaf_litter; c.fv = null; }
    }
    // puddles in flat, damp ground (always held by the ground around)
    if (slope === 0 && c.Hm > 0 && top === B.grass && vnoise2(x / 9, z / 9, seed + 84004) > 0.86) {
      let held = true; for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const n = g.col(x + dx, z + dz); if (n.h < h) { held = false; break; } }
      if (held) { d[I(lx, h, lz)] = B.water; c.top = B.water; c.fv = null; c.puddle = true; continue; }
    }
    // animal trails
    if ((forest || /plains|meadow|savanna|taiga/.test(bn)) && Math.abs(vnoise2(x / 60, z / 60, seed + 84005) - 0.5) < 0.012) { d[I(lx, h, lz)] = B.trodden_path; c.top = B.trodden_path; c.fv = null; continue; }
    // campfire remains and carved standing stones (rare)
    if (r > 0.99975 && slope === 0) { d[I(lx, h, lz)] = B.scorched_earth ?? B.gravel; d[I(lx, h + 1, lz)] = B.campfire ?? B.cobblestone; continue; }
    if (r > 0.9996 && r <= 0.99975 && slope <= 1) { const n = 2 + Math.floor(hash3(x, 9, z, seed) * 3); for (let k = 1; k <= n; k++) d[I(lx, h + k, lz)] = k === n ? B.cracked_stone_bricks : B.mossy_stone_bricks; continue; }
  }
  // crossroad shrines at road junctions and pilgrim roads
  for (const nd of roadNodesNear(g, ox, oz, ox + 15, oz + 15)) {
    if (!((nd.kind === 'portal' && nd.deg >= 2) || nd.deg >= 3)) continue;
    const sx = nd.x + 4, sz = nd.z + 3;
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
      const x = sx + dx, z = sz + dz; if (!inC(x, z)) continue;
      const lx = x - ox, lz = z - oz, h = cols[lx + lz * 16].h;
      d[I(lx, h, lz)] = B.cobblestone;
      if (!dx && !dz) { d[I(lx, h + 1, lz)] = B.stone_bricks; d[I(lx, h + 2, lz)] = B.mossy_stone_bricks; d[I(lx, h + 3, lz)] = B.old_lantern; }
      else if (dx === 0 && dz === 1) d[I(lx, h + 1, lz)] = B.lore_tablet;
    }
  }
  // waterfalls: a source in the cliff notch, falling water down the face, a plunge pool at the foot
  for (const w of waterfallsNear(g, ox, oz, ox + 15, oz + 15)) {
    if (inC(w.x, w.z)) d[I(w.x - ox, w.y, w.z - oz)] = B.water;
    if (inC(w.baseX, w.baseZ) && B.water_fall !== undefined) for (let y = w.y; y > w.baseY; y--) { const i = I(w.baseX - ox, y, w.baseZ - oz); if (d[i] === 0) d[i] = B.water_fall; }
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
      const x = w.baseX + dx, z = w.baseZ + dz; if (!inC(x, z)) continue;
      const lx = x - ox, lz = z - oz, h = cols[lx + lz * 16].h;
      if (Math.abs(h - w.baseY) > 1) continue;
      // pool: water in a basin held by the ground around it
      d[I(lx, h, lz)] = B.water; d[I(lx, h - 1, lz)] = B.gravel;
    }
  }
}
