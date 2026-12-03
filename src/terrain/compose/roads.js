// Roads drawn into the world from the 2D plan (src/plan2d/routes.js), walkable by construction.
//   class    highway (5 wide, paved, kerbs, stone bridges, milestones, lanterns near towns), road (3 wide,
//            gravel and packed earth, timber bridges), trail (1-2 wide dirt path, rope bridges): the plan's
//            traffic (burg sizes and capitals at both ends); a fallen state's roads decay (overgrown, broken)
//   grading  per road a centreline profile: the ground smoothed, pinned to the ground at both ends (so roads
//            meeting at a junction agree), projected onto slopes of at most 0.5 per block. The terrain is
//            shaped to it: cuttings (sloped sides, retaining walls on big roads), embankments (sloped sides,
//            walls), bridges over water and dips deeper than 4, tunnels where a cut would pass 7.
//            Half steps are slabs, or stairs (high side uphill) where the road climbs: never a rise > 0.5
//            between neighbouring road cells along the road (1 across a diagonal)
//   wear     width and line wander, ragged edges with grass, patched surfaces, potholes, ruts, overgrowth
//   life     signposts at junctions (names of the places the roads lead to), boundary stones where a road
//            crosses into another realm, milestones, benches, troughs, lanterns near towns, carts, wheels
//   clearing after the trees grow, the road and one block either side are cleared to 3 blocks of headroom
// Everything is a pure function of the 2D plan and terrain (no chunk-order effects).
import { hash3 } from '../../noise.js';
import { BY_NAME as B, BLOCKS } from '../../blocks.js';

const SEA = 120, SLOPE = 0.5, MAXH = 380;
const sstep = (e0, e1, x) => { let t = (x - e0) / (e1 - e0); t = t < 0 ? 0 : t > 1 ? 1 : t; return t * t * (3 - 2 * t); };
function vnoise(x, s) { const i = Math.floor(x), f = x - i, u = f * f * (3 - 2 * f); return hash3(i, 5, 9, s) * (1 - u) + hash3(i + 1, 5, 9, s) * u; }

// what grading may remove or replace: terrain, plants, trees, loose rock (never builds or fluids)
let CLEAR = null, SOFTTOP = null;
function tables() {
  if (CLEAR) return;
  CLEAR = new Uint8Array(65536); SOFTTOP = new Uint8Array(65536);
  for (const d of BLOCKS) {
    if (!d || d.liquid) continue;
    const n = d.name;
    if (d.shape === 'cross' || d.replaceable || /leaves|_log$|_wood$|stem|grass|dirt|^sand$|red_sand|gravel|stone$|^stone|andesite|granite|diorite|tuff|calcite|clay|mud|moss|snow|ice$|podzol|turf|litter|soil|scorched|ashsoil|cobblestone$|mossy_cobblestone|terracotta|sandstone|duskstone$|palestone$|umbral|cinderstone|boulder|mushroom|vine|root/.test(n)) CLEAR[d.id] = 1;
    if (/grass|dirt|^sand$|red_sand|gravel|moss|turf|litter|soil|scorched|ashsoil|mud|podzol|trodden_path|snow/.test(n) && d.shape !== 'cross') SOFTTOP[d.id] = 1;
  }
}

// ---------------- the profile of one road ----------------
function pointAlong(r, s) {
  let i = 1; while (i < r.cum.length - 1 && r.cum[i] < s) i++;
  const a = r.pts[i - 1], b = r.pts[i], L = r.cum[i] - r.cum[i - 1] || 1, f = Math.max(0, Math.min(1, (s - r.cum[i - 1]) / L));
  return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
}
export function profileOf(g, r) {
  if (r._prof) return r._prof;
  const n = Math.max(2, Math.ceil(r.len) + 1), G = new Float32Array(n), wet = new Uint8Array(n), water = new Int16Array(n).fill(-1);
  for (let u = 0; u < n; u++) {
    const p = roadCentre(r, u), c = g.col(Math.round(p[0]), Math.round(p[1]));   // the ground under the road's real (wandering) centre
    if (c.water > c.h) { wet[u] = 1; water[u] = c.water; G[u] = c.water + 2; } else G[u] = c.h;
  }
  // smooth (radius 5), pin both ends to the ground at the nodes (junctions agree), then the exact projection onto
  // slopes <= SLOPE: the mean of the upper and lower Lipschitz envelopes (each is SLOPE-Lipschitz, so is the mean)
  const S = new Float32Array(n);
  for (let u = 0; u < n; u++) { let a = 0, k = 0; for (let v = Math.max(0, u - 5); v <= Math.min(n - 1, u + 5); v++) { a += G[v]; k++; } S[u] = a / k; }
  const yA = G[0], yB = G[n - 1];
  for (let u = 0; u < n; u++) { const fa = Math.max(0, 1 - u / 8), fb = Math.max(0, 1 - (n - 1 - u) / 8); S[u] = S[u] * (1 - Math.max(fa, fb)) + (fa >= fb ? yA : yB) * Math.max(fa, fb); }
  // trails may climb a block per block (a path staircase); roads and highways half a block (slabs, gentle stairs)
  const SL = r.cls === 'trail' ? 1 : SLOPE;
  // where two stretches of this road pass within reach of each other (a switchback's legs, a hairpin), the road is
  // level between them: the cells between the legs belong to both, so both must stand at one height
  const sl = new Float32Array(n).fill(SL), C = new Array(n);
  for (let u = 0; u < n; u++) C[u] = pointAlong(r, u);
  const reach = 2 * r.w + 3;
  for (let u = 0; u < n; u += 2) for (let v = u + 8; v < n; v += 2) if (Math.abs(C[u][0] - C[v][0]) < reach && Math.abs(C[u][1] - C[v][1]) < reach && Math.hypot(C[u][0] - C[v][0], C[u][1] - C[v][1]) < reach) for (let k = u; k < v; k++) sl[k] = 0;
  // ends that the slope cannot join (a short piece between a valley junction and a hill one): the limit grows just
  // enough to join them, so junctions never jump (the piece is steeper than its class; the planner avoids these)
  { let tot = 0; for (let u = 0; u < n - 1; u++) tot += sl[u]; const need = Math.abs(yA - yB) + 0.5;
    if (need > tot) { if (tot < 1e-6) sl.fill(need / Math.max(1, n - 1)); else { const f = need / tot; for (let u = 0; u < n; u++) sl[u] *= f; } } }
  const hi = Float32Array.from(S), lo = Float32Array.from(S);
  for (let u = 1; u < n; u++) { hi[u] = Math.min(hi[u], hi[u - 1] + sl[u - 1]); lo[u] = Math.max(lo[u], lo[u - 1] - sl[u - 1]); }
  for (let u = n - 2; u >= 0; u--) { hi[u] = Math.min(hi[u], hi[u + 1] + sl[u]); lo[u] = Math.max(lo[u], lo[u + 1] - sl[u]); }
  // ends exactly at the junction heights (every road meeting there shares them): the profile is clamped into the
  // tube the slope allows from both pinned ends (clamping a slope-limited line between slope-limited bounds keeps it so)
  const cA = new Float32Array(n), cB = new Float32Array(n);
  for (let u = 1; u < n; u++) cA[u] = cA[u - 1] + sl[u - 1];
  for (let u = n - 2; u >= 0; u--) cB[u] = cB[u + 1] + sl[u];
  const P = new Float32Array(n);
  for (let u = 0; u < n; u++) {
    let v = (hi[u] + lo[u]) / 2;
    const top = Math.min(yA + cA[u], yB + cB[u]), bot = Math.max(yA - cA[u], yB - cB[u]);
    v = bot > top ? (bot + top) / 2 : Math.max(bot, Math.min(top, v));
    P[u] = Math.round(v * 2) / 2;   // on the half-block grid
  }
  // Leif: paths follow the mountain and the terrain. The slope-limited line P only finds where a structure is truly
  // needed: water, and short dips (ravines, gaps: up to 40 long) it passes more than 6 above (a bridge), short narrow
  // ridges it passes more than 7 below (a tunnel). Everywhere else the road hugs the ground, within 1.5 blocks
  // (stairs and slabs take the steps; the router keeps steep climbs to contours and switchbacks)
  const bridge = new Uint8Array(n), tunnel = new Uint8Array(n);
  const runs = (test, maxLen, deep, mark) => {
    for (let u = 0; u < n;) {
      if (!test(u)) { u++; continue; }
      let v = u, peak = 0; while (v < n && test(v)) { peak = Math.max(peak, deep(v)); v++; }
      if (v - u <= maxLen && peak > (mark === bridge ? 6 : 7)) for (let k = u; k < v; k++) mark[k] = 1;
      u = v;
    }
  };
  for (let u = 0; u < n; u++) if (wet[u]) bridge[u] = 1;
  runs(u => !wet[u] && P[u] - G[u] > 2, 40, u => P[u] - G[u], bridge);
  runs(u => !wet[u] && G[u] - P[u] > 2, 30, u => G[u] - P[u], tunnel);
  // runs of water are bridged with their approaches lifted on the slope-limited line; the rest hugs the ground
  for (let u = 0; u < n; u++) {
    if (bridge[u] || tunnel[u]) continue;
    let near = false; for (let k = Math.max(0, u - 4); k <= Math.min(n - 1, u + 4); k++) if (bridge[k] || tunnel[k]) near = true;
    if (!near) P[u] = Math.max(G[u] - 2, Math.min(G[u] + 2, P[u]));
  }
  // and never a step over 1: where the mountain is steeper than that, the path cuts its steps into it (a staircase)
  { const hi2 = Float32Array.from(P), lo2 = Float32Array.from(P);
    for (let u = 1; u < n; u++) { hi2[u] = Math.min(hi2[u], hi2[u - 1] + 1); lo2[u] = Math.max(lo2[u], lo2[u - 1] - 1); }
    for (let u = n - 2; u >= 0; u--) { hi2[u] = Math.min(hi2[u], hi2[u + 1] + 1); lo2[u] = Math.max(lo2[u], lo2[u + 1] - 1); }
    for (let u = 0; u < n; u++) if (!bridge[u]) P[u] = Math.round(hi2[u] + lo2[u]) / 2; }
  // a bridge's spans reach one block onto each bank
  for (let u = 0; u < n; u++) if (bridge[u]) { if (u > 0 && !bridge[u - 1]) bridge[u - 1] = 2; }
  for (let u = n - 1; u >= 0; u--) if (bridge[u] === 1 && u < n - 1 && !bridge[u + 1]) bridge[u + 1] = 2;
  return (r._prof = { n, P, G, wet, water, bridge, tunnel });
}

// ---------------- which road a column belongs to (deterministic, cached) ----------------
function roadSegs(r) {
  // per-segment constants, computed once per road (same arithmetic as the old inline loop: bit-identical)
  const n = r.pts.length - 1, S = new Float64Array(Math.max(0, n) * 9);
  for (let k = 0; k < n; k++) {
    const a = r.pts[k], b = r.pts[k + 1], vx = b[0] - a[0], vz = b[1] - a[1], L2 = vx * vx + vz * vz || 1, o = k * 9;
    S[o] = a[0]; S[o + 1] = a[1]; S[o + 2] = vx; S[o + 3] = vz; S[o + 4] = L2;
    S[o + 5] = Math.min(a[0], b[0]) - 14; S[o + 6] = Math.max(a[0], b[0]) + 14; S[o + 7] = Math.min(a[1], b[1]) - 14; S[o + 8] = Math.max(a[1], b[1]) + 14;
  }
  r._segs = S; r._segsN = n;
  return S;
}
function roadDist(r, x, z) {
  let bd = 1e9, bu = 0, side = 0, tx = 1, tz = 0;
  const n = r.pts.length - 1, S = (r._segs !== undefined && r._segsN === n) ? r._segs : roadSegs(r);
  for (let k = 0; k < n; k++) {
    const o = k * 9;
    if (x < S[o + 5] || x > S[o + 6] || z < S[o + 7] || z > S[o + 8]) continue;
    const ax = S[o], az = S[o + 1], vx = S[o + 2], vz = S[o + 3], L2 = S[o + 4];
    let t = ((x - ax) * vx + (z - az) * vz) / L2; t = t < 0 ? 0 : t > 1 ? 1 : t;
    const ex = x - ax - vx * t, ez = z - az - vz * t, d = Math.hypot(ex, ez);
    if (d < bd) { bd = d; const L = Math.sqrt(L2); bu = r.cum[k] + t * L; tx = vx / L; tz = vz / L; side = Math.sign(ex * tz - ez * tx) || 1; }
  }
  return { d: bd, u: bu, side, tx, tz };
}
const roadsOf = (g, x0, z0, x1, z1) => g.plan.query('routes', x0, z0, x1, z1).filter(e => e.type !== 'junction').map(e => e.params.legacy);
// the road cover of a column: { r, u, dd (from the wandering centre), we (local half width), sd (signed),
// zone: 'road' | 'side', P (profile height), prof, sideW } or null. Pure function of the plan.
export function roadAt(g, x, z) {
  // per-chunk record {cx, cz, cand, vals[256]}: no float-keyed Map lookups per column; the last chunk is remembered
  const cx = x >> 4, cz = z >> 4;
  let rec = g._roadRec;
  if (rec === undefined || rec.cx !== cx || rec.cz !== cz) {
    const m = g._roadAt || (g._roadAt = new Map()), ck = cx * 65536 + cz;
    rec = m.get(ck);
    if (rec === undefined) { if (m.size > 1200) m.clear(); rec = { cx, cz, cand: undefined, vals: new Array(256).fill(undefined) }; m.set(ck, rec); }
    g._roadRec = rec;
  }
  const slot = (x & 15) | ((z & 15) << 4);
  let v = rec.vals[slot];
  if (v !== undefined) return v;
  v = null;
  let best = 1e9, hits = null;
  // the roads that can reach this chunk, found once per chunk (flora asks for every column it samples)
  let cand = rec.cand;
  if (cand === undefined) { const bx = x & ~15, bz = z & ~15; cand = roadsOf(g, bx - 14, bz - 14, bx + 29, bz + 29).filter(r => !(bx + 15 < r.x0 - 10 || bx > r.x1 + 10 || bz + 15 < r.z0 - 10 || bz > r.z1 + 10)); rec.cand = cand; }
  for (const r of cand) {
    if (x < r.x0 - 10 || x > r.x1 + 10 || z < r.z0 - 10 || z > r.z1 + 10) continue;
    const q = roadDist(r, x, z); if (q.d > r.w + 12) continue;
    // the road ends at the edge of the place it serves (the structure's own ground and paths take over there)
    if ((r.footA && q.u < r.footA * 0.85) || (r.footB && r.len - q.u < r.footB * 0.85)) continue;
    const u = Math.max(0, Math.min(r.len, q.u)), wv = r.fine ? 0.25 : r.cls === 'trail' ? 1.1 : r.cls === 'road' ? 0.6 : 0.2;
    const wander = (vnoise(u / 29, r.id + 3) - 0.5) * 2 * wv, sd = q.d * q.side - wander, dd = Math.abs(sd);
    const we = r.w * (0.85 + 0.3 * vnoise(u / 17, r.id + 4));
    const prof = profileOf(g, r), ui = Math.min(prof.n - 1, Math.round(u)), P = prof.P[ui];
    const dev = Math.abs(P - prof.G[ui]), sideW = Math.min(8, Math.ceil(dev) + 1);
    if (dd >= we + sideW) continue;
    const score = dd - we;   // the road whose edge is nearest wins (road cells beat side cells)
    const o = { r, u, ui, q, sd, dd, we, P, prof, sideW, zone: dd < we ? 'road' : 'side' };
    if (o.zone === 'road') (hits || (hits = [])).push(o);
    if (score < best) { best = score; v = o; }
  }
  // roads crossing at different heights: the one nearest the ground is drawn, the others pass under it (tunnels)
  if (hits !== null && hits.length > 1) { const h = g.col(x, z).h; hits.sort((a, b) => Math.abs(a.P - h) - Math.abs(b.P - h)); v = hits[0]; v.under = hits.slice(1); }
  rec.vals[slot] = v;
  return v;
}

// ---------------- materials ----------------
const fam = cls => cls === 'highway' ? 'cobble_path' : cls === 'road' ? 'gravel_path' : 'dirt_path';
function surfaceOf(g, rr, x, z, dd, we, decay, oldTop) {
  const h1 = hash3(x, 11, z, g.seed), patch = hash3(x >> 2, 12, z >> 2, g.seed), seed = g.seed;
  const edge = we > 1.4 ? dd > we - 0.9 : dd > we - 0.45;
  if (edge && h1 < (we > 1.4 ? 0.3 : 0.22) + decay * 0.35 && SOFTTOP[oldTop]) return oldTop;    // ragged edges: the grass bites in
  if (rr.cls === 'highway') {
    if (decay > 0.5 && h1 < decay * 0.45) return h1 < 0.15 ? B.gravel : h1 < 0.3 ? (B.coarse_dirt ?? B.dirt) : B.mossy_cobblestone;   // broken paving
    if (edge) return B.cobblestone;
    return h1 < 0.5 ? B.stone_bricks : h1 < 0.72 ? B.cobblestone : h1 < 0.86 ? (B.cracked_stone_bricks ?? B.cobblestone) : B.mossy_stone_bricks ?? B.mossy_cobblestone;
  }
  if (rr.cls === 'road') {
    if (patch < 0.12) return B.mud ?? B.coarse_dirt;
    if (decay > 0.5 && h1 < decay * 0.4) return SOFTTOP[oldTop] ? oldTop : B.grass;
    return h1 < 0.45 ? B.gravel : h1 < 0.75 ? B.trodden_path : h1 < 0.9 ? (B.coarse_dirt ?? B.dirt) : B.cobblestone;
  }
  void seed;
  if (decay > 0.5 && h1 < decay * 0.35) return SOFTTOP[oldTop] ? oldTop : B.grass;
  return h1 < 0.6 ? B.trodden_path : h1 < 0.85 ? (B.coarse_dirt ?? B.dirt) : patch < 0.3 ? (B.mud ?? B.dirt) : B.trodden_path;
}
// stairs facing: the high side looks uphill along the road (dir 0 +x, 1 -x, 2 +z, 3 -z)
export function stairDir(tx, tz, up) { const ax = tx * up, az = tz * up; return Math.abs(ax) >= Math.abs(az) ? (ax > 0 ? 0 : 1) : (az > 0 ? 2 : 3); }

// ---------------- drawing one chunk column ----------------
// returns Float32Array(256) of road surface heights (NaN where no road): roadClearPass uses it after the trees
export function drawRoads(g, d, cx, cz, cols) {
  tables();
  const ox = cx * 16, oz = cz * 16, seed = g.seed, I = (lx, y, lz) => lx + (lz << 4) + (y << 8);
  const surf = new Float32Array(256).fill(NaN), mask = new Uint8Array(256), topId = new Uint16Array(256), halfId = new Uint16Array(256);
  const clearCol = (lx, lz, y0, y1) => { for (let y = Math.max(1, y0); y <= Math.min(MAXH, y1); y++) { const i = I(lx, y, lz); if (d[i] && CLEAR[d[i]]) d[i] = 0; } };
  for (let lz = 0; lz < 16; lz++) for (let lx = 0; lx < 16; lx++) {
    const c = cols[lx + lz * 16], x = ox + lx, z = oz + lz;
    if (c.settle > 0.3) continue;
    const ra = roadAt(g, x, z);
    if (!ra) continue;
    const { r, ui, prof, we, dd, P } = ra, h = c.h, base = Math.floor(P), half = P - base >= 0.5, decay = r.decay ?? 0.5;
    const ground = prof.G[ui], oldTop = d[I(lx, h, lz)];
    const up = (prof.P[Math.min(prof.n - 1, ui + 2)] - prof.P[Math.max(0, ui - 2)]) / 4;   // climb per block along the road
    if (ra.zone === 'side') {
      // the sides of cuttings and embankments: 1:1 slopes, or retaining walls on big roads
      if (prof.bridge[ui] || prof.tunnel[ui]) continue;
      const out = dd - we, big = r.cls !== 'trail';
      // worn verge: the path fades into the grass over a block or so (no hard straight border)
      if (out < 1.3 && Math.abs(h - base) <= 1 && SOFTTOP[oldTop] && oldTop !== B.trodden_path) {
        const hv = hash3(x, 25, z, seed), fade = 1 - out / 1.3;
        if (hv < 0.45 * fade) d[I(lx, h, lz)] = hv < 0.2 * fade ? B.trodden_path : (B.coarse_dirt ?? B.dirt);
      }
      if (h > base + 1) {   // cutting
        const wall = big && h - base > 3 && out < 1;
        if (wall) { for (let y = base + 1; y <= h; y++) d[I(lx, y, lz)] = hash3(x, y, z, seed) < 0.3 ? B.mossy_cobblestone : B.cobblestone; }
        else { const top = Math.max(base + 1 + Math.floor(out), base); if (top < h) { clearCol(lx, lz, top + 1, h + 12); d[I(lx, top, lz)] = SOFTTOP[oldTop] ? oldTop : B.dirt; } }
      } else if (h < base - 0) {   // embankment
        const wall = big && base - h > 2 && out < 1;
        if (wall) { for (let y = h + 1; y <= base; y++) d[I(lx, y, lz)] = r.cls === 'highway' ? B.stone_bricks : B.cobblestone; if (r.cls === 'highway') d[I(lx, base + 1, lz)] = B.cobblestone_slab ?? B.stone_slab; }
        else { const top = Math.min(base - Math.floor(out), base); for (let y = h + 1; y <= top; y++) d[I(lx, y, lz)] = y === top ? (SOFTTOP[oldTop] ? oldTop : B.grass) : B.dirt; }
      }
      continue;
    }
    mask[lx + lz * 16] = 1;
    // roads passing beneath this one keep their way open (a tunnel under the crossing)
    if (ra.under) for (const o of ra.under) { const b2 = Math.floor(o.P); if (b2 + 3 < base) { clearCol(lx, lz, b2 + 1, b2 + 3); d[I(lx, b2, lz)] = B.trodden_path; } }
    // ---- the road itself ----
    if (prof.bridge[ui]) {
      const deck = Math.max(base, (prof.water[ui] >= 0 ? prof.water[ui] + 1 : base)), edge = we > 1.2 && dd > we - 0.8;   // rails only on decks wider than 2
      const mat = r.cls === 'highway' ? B.stone_bricks : B.oak_planks;
      if (deck > MAXH - 4) continue;
      for (let y = h + 1; y < deck; y++) { const i = I(lx, y, lz); if (d[i] && CLEAR[d[i]]) d[i] = 0; }
      d[I(lx, deck, lz)] = mat;
      clearCol(lx, lz, deck + 1, deck + 4);
      if (edge) d[I(lx, deck + 1, lz)] = r.cls === 'highway' ? (B.cobblestone_wall ?? B.cobblestone) : B.oak_fence;
      // supports: stone piers every 8 (highway), log posts every 6 (road), only at the ends (rope bridges, trails)
      // supports at least every 4 blocks of span: stone piers (highways), log posts (roads, trails), down to the
      // ground or the river bed; the bridge's ends stand on its banks
      if (ui % 4 === 0 && (dd < 0.7 || edge) || prof.bridge[ui] === 2) {
        const pm = r.cls === 'highway' ? B.stone_bricks : (B.oak_log ?? B.oak_planks);
        for (let y = deck - 1; y > 0 && y >= deck - 120; y--) { const i = I(lx, y, lz), id = d[i]; if (id && !BLOCKS[id]?.liquid && !CLEAR[id] && BLOCKS[id]?.solid !== false) break; if (id && CLEAR[id] && BLOCKS[id]?.solid !== false && BLOCKS[id]?.shape === 'cube' && !/leaves|log/.test(BLOCKS[id].name)) break; d[i] = pm; }
        if (r.cls === 'trail' && edge === false && prof.bridge[ui] === 2) { d[I(lx, deck + 1, lz)] = B.oak_fence; }   // rope-bridge end posts
      }
      surf[lx + lz * 16] = deck; topId[lx + lz * 16] = mat;
      continue;
    }
    // cut and fill to the profile
    const tTop = base + 3 + (half ? 1 : 0);   // a tunnel keeps 2 clear above a half step too
    clearCol(lx, lz, base + 1, prof.tunnel[ui] ? tTop : Math.max(h, base) + 12);   // cut, and boulders or plants on the line
    if (h < base) for (let y = h + 1; y < base; y++) d[I(lx, y, lz)] = r.cls === 'highway' && y < base - 1 ? B.cobblestone : B.dirt;
    if (prof.tunnel[ui]) {   // timber frames and a lantern in the dark
      clearCol(lx, lz, base + 1, tTop);
      if (ui % 6 === 0 && we > 1.2 && dd > we - 1) for (let y = base + 1; y <= tTop; y++) d[I(lx, y, lz)] = B.oak_log ?? B.oak_planks;   // frames on wide tunnels
      if (ui % 6 === 0) d[I(lx, tTop + 1, lz)] = B.oak_planks;
      if (ui % 12 === 0 && dd < 0.8 && B.hanging_lantern !== undefined) { clearCol(lx, lz, tTop + 1, tTop + 1); d[I(lx, tTop + 1, lz)] = B.hanging_lantern; }   // hung in the roof
    }
    let top = surfaceOf(g, r, x, z, dd, we, decay, oldTop);
    // potholes (puddles held by the road) and ruts on unpaved roads, on level stretches
    const level = Math.abs(up) < 0.08;
    if (level && !half && r.cls !== 'trail' && dd < we - 1 && hash3(x >> 1, 21, z >> 1, seed) < 0.02 + decay * 0.03 && hash3(x, 22, z, seed) < 0.6) top = B.water;
    else if (level && !half && r.cls !== 'highway' && Math.abs(Math.abs(ra.sd) - we * 0.5) < 0.35 && hash3(x, 23, z, seed) < 0.7) top = B.coarse_dirt ?? B.dirt;
    d[I(lx, base, lz)] = top;
    if (top === B.water) d[I(lx, base - 1, lz)] = B.dirt;
    if (half) {
      const F = fam(decay > 0.6 ? 'trail' : r.cls), dir = stairDir(ra.q.tx, ra.q.tz, up >= 0 ? 1 : -1);
      d[I(lx, base + 1, lz)] = halfId[lx + lz * 16] = Math.abs(up) >= 0.3 ? B[F + '_stairs_' + dir] : B[F + '_slab'];
    } else if (Math.abs(up) >= 0.75 && top !== B.water) {   // a staircase: on the steepest stretches every step is a stair
      const F = fam(decay > 0.6 ? 'trail' : r.cls);
      d[I(lx, base, lz)] = B[F + '_stairs_' + stairDir(ra.q.tx, ra.q.tz, up >= 0 ? 1 : -1)]; d[I(lx, base - 1, lz)] = B.dirt;
    } else if ((dd > we - 0.9 || decay > 0.6) && hash3(x, 24, z, seed) < 0.06 + decay * 0.12 && top !== B.water) d[I(lx, base + 1, lz)] = B.tall_grass ?? 0;   // overgrowth
    surf[lx + lz * 16] = base + (half ? 0.5 : 0); topId[lx + lz * 16] = d[I(lx, base, lz)];
  }
  furniture(g, d, cx, cz, cols, surf);
  supportPass(g, d, cx, cz, surf, mask);
  return { surf, mask, topId, halfId };
}

// The invariant: no road block hangs in the air. Under every road cell (bridge decks excepted: they have their piers)
// and every verge block the grading raised, a gap down to the ground is filled (<= 6) or posted (deeper). Each
// column is its own chunk's: deterministic, chunk-local.
function supportPass(g, d, cx, cz, surf, mask) {
  const I = (lx, y, lz) => lx + (lz << 4) + (y << 8), solidAt = id => id && !BLOCKS[id]?.liquid && BLOCKS[id]?.solid !== false && BLOCKS[id]?.shape !== 'cross';
  for (let lz = 0; lz < 16; lz++) for (let lx = 0; lx < 16; lx++) {
    const k = lx + lz * 16, ra = roadAt(g, cx * 16 + lx, cz * 16 + lz);
    if (!ra || (ra.zone === 'road' && !mask[k]) || ra.prof.bridge[ra.ui]) continue;
    // the highest block the road put in this column (surface, half step, or verge fill)
    const top = Math.min(MAXH - 1, Math.floor(ra.P) + 1);
    for (let y = top; y > Math.floor(ra.P) - 8 && y > 1; y--) {
      if (!solidAt(d[I(lx, y, lz)])) continue;
      if (solidAt(d[I(lx, y - 1, lz)])) break;   // standing on something
      let gap = 0; while (y - 1 - gap > 0 && gap < 64 && !solidAt(d[I(lx, y - 1 - gap, lz)])) gap++;
      const fill = gap <= 6 ? (ra.r.cls === 'highway' ? B.cobblestone : B.dirt) : (ra.r.cls === 'highway' ? B.stone_bricks : (B.oak_log ?? B.dirt));
      for (let q = 1; q <= gap; q++) { const i = I(lx, y - q, lz); if (!BLOCKS[d[i]]?.liquid || gap <= 6) d[i] = fill; }
      break;
    }
  }
}
// after the trees: the road and one block either side cleared of trees and plants to 3 blocks of headroom
export function roadClearPass(g, d, cx, cz, R) {
  if (!R) return;
  tables();
  const I = (lx, y, lz) => lx + (lz << 4) + (y << 8);
  for (let lz = 0; lz < 16; lz++) for (let lx = 0; lx < 16; lx++) {
    let s = R.surf[lx + lz * 16];
    if (Number.isNaN(s)) { for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const n = R.surf[(lx + a) + (lz + b) * 16]; if (lx + a >= 0 && lx + a < 16 && lz + b >= 0 && lz + b < 16 && !Number.isNaN(n)) { s = n; break; } } if (Number.isNaN(s)) continue; }
    const k = lx + lz * 16, fb = Math.floor(s), treeish = id => id && /leaves|_log$|_wood$|stem|^root_|_roots$/.test(BLOCKS[id]?.name || '');
    // trees that grew into the road (prop roots, trunks) give the road back its surface and half step
    if (R.topId[k] && treeish(d[I(lx, fb, lz)])) d[I(lx, fb, lz)] = R.topId[k];
    if (R.halfId[k] && treeish(d[I(lx, fb + 1, lz)])) d[I(lx, fb + 1, lz)] = R.halfId[k];
    const y0 = fb + (s % 1 ? 2 : 1);
    for (let y = y0; y <= Math.min(MAXH, y0 + 3); y++) { const i = I(lx, y, lz), id = d[i]; if (id && /leaves|_log$|_wood$|stem|vine|bush|mushroom|tall_grass|fern|flower|sapling|crown|branch|twig|^root_|_roots$|litter_pile/.test(BLOCKS[id]?.name || '')) d[i] = 0; }
  }
}

// ---------------- life along the roads ----------------
function furniture(g, d, cx, cz, cols, surf) {
  const ox = cx * 16, oz = cz * 16, seed = g.seed, I = (lx, y, lz) => lx + (lz << 4) + (y << 8);
  const inC = (x, z) => x >= ox && x < ox + 16 && z >= oz && z < oz + 16;
  const groundAt = (lx, lz) => { for (let y = Math.min(MAXH, cols[lx + lz * 16].h + 14); y > 1; y--) { const id = d[I(lx, y, lz)]; if (id && !BLOCKS[id]?.liquid && BLOCKS[id]?.shape !== 'cross') return y; } return cols[lx + lz * 16].h; };
  const put = (x, z, ids) => { if (!inC(x, z)) return; const lx = x - ox, lz = z - oz; if (!Number.isNaN(surf[lx + lz * 16])) return; const ra = roadAt(g, x, z); if (ra && (ra.zone === 'road' || ra.dd < ra.we + 0.6)) return; const y = groundAt(lx, lz); if (y + ids.length > MAXH) return; ids.forEach((id, k) => { if (id !== undefined) d[I(lx, y + 1 + k, lz)] = id; }); };
  // roadside points along every road near the chunk, beside the road (never on it)
  for (const e of g.plan.query('routes', ox - 12, oz - 12, ox + 27, oz + 27)) {
    if (e.type === 'junction') continue;
    const r = e.params.legacy, prof = profileOf(g, r), decay = r.decay ?? 0.5;
    const nearTown = u => (r.townA && u < 110) || (r.townB && r.len - u < 110);   // the last stretch into a living town
    const step = 8;
    for (let u = step; u < r.len - step; u += step) {
      const p = pointAlong(r, u), q = pointAlong(r, u + 1), tx = q[0] - p[0], tz = q[1] - p[1], L = Math.hypot(tx, tz) || 1, nx = -tz / L, nz = tx / L;
      if (Math.abs(p[0] - (ox + 8)) > 24 || Math.abs(p[1] - (oz + 8)) > 24) continue;
      if (prof.bridge[Math.round(u)] || prof.tunnel[Math.round(u)]) continue;
      const off = r.w + 1.6, sx = Math.round(p[0] + nx * off), sz = Math.round(p[1] + nz * off), ox2 = Math.round(p[0] - nx * off), oz2 = Math.round(p[1] - nz * off);
      const hh = hash3(Math.round(u / step), r.id, 31, seed);
      if (r.cls !== 'trail' && u % 128 < step && decay < 0.8) put(sx, sz, [B.milestone]);
      else if (r.cls !== 'trail' && nearTown(u) && u % 16 < step && decay < 0.5) put(sx, sz, [B.oak_fence, B.lantern ?? B.torch]);   // lanterns on the way into town
      else if (hh < 0.012 + (r.cls === 'highway' ? 0.01 : 0)) { put(sx, sz, [B.wayside_bench]); if (r.cls !== 'trail' && hash3(r.id, Math.round(u), 33, seed) < 0.5) put(sx + Math.round(tx / L * 2), sz + Math.round(tz / L * 2), [B.water_trough]); }
      else if (hh > 0.985) { put(ox2, oz2, [B.oak_planks, hash3(u, r.id, 34, seed) < 0.5 ? (B.barrel ?? B.oak_planks) : (B.straw_bale ?? B.hay_block ?? B.oak_planks)]); put(ox2 + Math.round(tx / L), oz2 + Math.round(tz / L), [B.broken_wheel]); }   // an abandoned cart
      else if (decay > 0.5 && hh > 0.96) put(sx, sz, [B.broken_wheel]);   // what was dropped on the way
      else if (r.cls !== 'trail' && boundaryAt(g, r, u)) put(sx, sz, [B.boundary_stone]);
    }
  }
  // signposts at junctions: beside the crossing, off the road
  for (const nd of g.plan.query('routes', ox - 8, oz - 8, ox + 23, oz + 23, 'junction').map(e => e.params.node)) {
    const sp = signpostAt(g, nd);
    if (sp && inC(sp.x, sp.z)) put(sp.x, sp.z, [B.road_signpost]);
  }
}
// a signpost stands at a junction (3+ roads, or a portal on 2) on the first corner that is off the road
export function signpostAt(g, nd) {
  if (!(nd.deg >= 3 || (nd.kind === 'portal' && nd.deg >= 2))) return null;
  for (const [a, b] of [[-3, -3], [3, -3], [-3, 3], [3, 4], [-4, 0], [0, -4]]) {
    const x = nd.x + a, z = nd.z + b, ra = roadAt(g, x, z);
    if (!ra || ra.zone !== 'road') return { x, z, node: nd };
  }
  return null;
}
// the names a signpost shows: the places its roads lead to (the plan's burgs at the far ends), names only
export function signpostNames(g, nd) {
  const out = [];
  for (const e of g.plan.query('routes', nd.x - 2, nd.z - 2, nd.x + 2, nd.z + 2)) {
    if (e.type === 'junction') continue;
    const r = e.params.legacy, a = r.pts[0], b = r.pts[r.pts.length - 1];
    const far = Math.hypot(a[0] - nd.x, a[1] - nd.z) < 3 ? b : Math.hypot(b[0] - nd.x, b[1] - nd.z) < 3 ? a : null;
    if (!far) continue;
    let best = null, bd = 400;
    for (const bu of g.plan.query('burgs', far[0] - 400, far[1] - 400, far[0] + 400, far[1] + 400)) { const dd = Math.hypot(bu.geom.x - far[0], bu.geom.z - far[1]); if (dd < bd) { bd = dd; best = bu; } }
    if (!best) {   // a trail leg ends at the next junction: name the nearest place the way points to (within ~35 degrees, 1600 blocks)
      const dx = far[0] - nd.x, dz = far[1] - nd.z, L = Math.hypot(dx, dz) || 1; let bs = 1e9;
      for (const bu of g.plan.query('burgs', nd.x - 1600, nd.z - 1600, nd.x + 1600, nd.z + 1600)) {
        const ux = bu.geom.x - nd.x, uz = bu.geom.z - nd.z, d = Math.hypot(ux, uz); if (d < 1 || d > 1600) continue;
        const cos = (ux * dx + uz * dz) / (d * L); if (cos < 0.82) continue;
        const sc = d * (2 - cos); if (sc < bs) { bs = sc; best = bu; }
      }
    }
    if (best && !out.includes(best.params.name)) out.push(best.params.name);
  }
  return out.slice(0, 4);
}
// boundary stones: where a big road passes from one realm into another (checked every 32 blocks of road)
function boundaryAt(g, r, u) {
  if (u % 32 >= 8) return null;
  const k = Math.floor(u / 32), m = r._bnd || (r._bnd = new Map());
  if (m.has(k)) return m.get(k);
  let v = null;
  try {
    const p = pointAlong(r, k * 32), q = pointAlong(r, k * 32 + 32), RS = 2560;
    // the atlas only where the stretch crosses a realm grid line (states are realms; their borders lie near it)
    if (Math.floor(p[0] / RS) !== Math.floor(q[0] / RS) || Math.floor(p[1] / RS) !== Math.floor(q[1] / RS)) {
      const A = g.atlas(p[0], p[1]).state, Bs = g.atlas(q[0], q[1]).state;
      if (A.id !== Bs.id) v = { from: A.name, to: Bs.name };
    }
  } catch (e) { v = null; }
  m.set(k, v);
  return v;
}
// what loreAt shows for a road block: signpost names, boundary stone realms (null when it is not one)
export function roadLore(g, x, y, z) {
  for (const e of g.plan.query('routes', x - 6, z - 6, x + 6, z + 6, 'junction')) {
    const sp = signpostAt(g, e.params.node);
    if (sp && sp.x === x && sp.z === z) { const names = signpostNames(g, e.params.node); return { id: 'signpost:' + x + ',' + z, kind: 'signpost', title: 'Signpost', pages: [names.length ? names.join('\n') : '…'] }; }
  }
  for (const e of g.plan.query('routes', x - 4, z - 4, x + 4, z + 4)) {
    if (e.type === 'junction') continue;
    const r = e.params.legacy, q = roadDist(r, x, z);
    if (q.d > r.w + 3) continue;
    for (let u = Math.max(8, Math.floor(q.u / 8) * 8 - 8); u <= q.u + 8; u += 8) { const b = boundaryAt(g, r, u); if (b) return { id: 'boundary:' + x + ',' + z, kind: 'boundary', title: 'Boundary Stone', pages: [b.from + '\n' + b.to] }; }
  }
  return null;
}
void sstep;
// the road's actual centre at distance u (the plan line plus its wander): for tracing and tests
export function roadCentre(r, u) {
  const p = pointAlong(r, u), q = pointAlong(r, Math.min(r.len, u + 1)), L = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
  const wv = r.fine ? 0.25 : r.cls === 'trail' ? 1.1 : r.cls === 'road' ? 0.6 : 0.2, wander = (vnoise(u / 29, r.id + 3) - 0.5) * 2 * wv;
  // roadDist's side is the sign of (e x t): the offset (tz, -tx) * wander puts the centre where sd = 0
  const tx = (q[0] - p[0]) / L, tz = (q[1] - p[1]) / L;
  return [p[0] + tz * wander, p[1] - tx * wander];
}
