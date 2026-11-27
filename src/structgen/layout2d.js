// Settlement layout in 2D (top-down): a pure planner from a burg's parameters (class, population, wealth,
// age, culture, entry roads, water, a castle at the heart) and a height/water sample to a plan of wards,
// lanes, squares, walls with gates, plots (each with a building type and its parameter set), fields and
// story hooks. No voxels: structgen/town.js turns the plan into blocks; rasterLayout draws it as an image
// (bench/structgen-layout.mjs writes PNGs). Deterministic per seed.
//
// How it grows (ideas from Watabou's city generator, Azgaar's burgs and donjon's tables; README Structures):
//   1. wards: warped Voronoi cells round the castle (seeds relaxed, boundaries bent by noise), typed by
//      position, height and water: castle, market, merchant, patriciate, administration, temple,
//      craftsmen, residential, military, dock, slum (outside the wall), farm, park; each with its own
//      building mix, density and wealth
//   2. main roads: walkers from the square before the castle gate out to the entry roads (the route
//      network's crossings), turning with the land, never straight for long
//   3. streets: the ward boundaries; alleys: walkers branching into big wards, dead ends, junctions
//   4. squares: the market before the gate, small squares where three wards meet
//   5. walls: the old core's wall round the inner wards, an outer wall round the rest, gates on main roads
//   6. plots: every lane frontage, filled from the centre outward (the old town first), each plot's
//      building type from its ward's mix (civic buildings placed first) and its parameters from the
//      settlement's wealth and the ward (params.js derive)
//   7. fields round the edge, story hooks (ruler, an event, a rumour) tied to plots the 3D pass expresses
import { Rand, H } from './core.js';
import { CLASS, WARDS, TYPES, CIVIC, CIVIC_WARD, derive, plotSize, pickType } from './params.js';
import { placeOf, fullNameOf, titleOf } from '../lore/fragments.js';

// mask values on the 1-block grid
export const M = { free: 0, alley: 1, street: 2, main: 3, square: 4, castle: 5, wall: 6, plot: 7, field: 8, water: 9, building: 10, yard: 11, gate: 12, bridge: 13 };
const CULTURE = { temperate: 'hearth', birch: 'hearth', north: 'reaver', dark: 'hush', desert: 'dune', savanna: 'dune', jungle: 'root', wet: 'mire' };
// smooth value noise from the hash (for bending ward boundaries)
function vnoise(x, z, s) {
  const xi = Math.floor(x), zi = Math.floor(z), fx = x - xi, fz = z - zi, u = fx * fx * (3 - 2 * fx), v = fz * fz * (3 - 2 * fz);
  const a = H(xi, 0, zi, s), b = H(xi + 1, 0, zi, s), c = H(xi, 0, zi + 1, s), d = H(xi + 1, 0, zi + 1, s);
  return (a + (b - a) * u) + ((c + (d - c) * u) - (a + (b - a) * u)) * v - 0.5;
}

// the burg contract (what the world plan hands a settlement; burgFromSite in town.js builds one from a site):
// { id, seed, x, z, cls: hamlet|village|town|city, r?, population?, wealth? (0-1), age? (years), culture?,
//   group? (biome group), entries?: [angle | {x, z}] (route crossings), river?: [[x,z],[x,z]],
//   castle?: { x, z, r, gate: [x, z], facing } (the castle's footprint, planned first), walls?: { core, outer } }
// env: { height(x, z), water(x, z) }  (water above height = wet)
export function layout2d(B, env) {
  const rng = new Rand(B.id | 0, 9301, B.seed | 0), C = CLASS[B.cls] || CLASS.village;
  const R0 = B.r || rng.int(C.R[0], C.R[1]) + Math.max(0, Math.round(((B.castle && B.castle.r) || 0) - 24)), maxR = B.maxR || R0 + 40, R = Math.min(R0, maxR - 22), cx = Math.round(B.x), cz = Math.round(B.z);
  const pop = B.population || rng.int(C.pop[0], C.pop[1]);
  const wealth = B.wealth ?? rng.range(C.wealth[0], C.wealth[1]);
  const group = B.group || 'temperate', culture = B.culture || CULTURE[group] || 'hearth';
  const nr = new Rand(B.id | 0, 9302, B.seed | 0);
  const name = placeOf(culture, () => nr.f()), ruler = fullNameOf(culture, () => nr.f());
  // ---- the grid: 1 block cells over the burg and a margin for walls and fields ----
  const E = R + 28, N = 2 * E + 1, x0 = cx - E, z0 = cz - E;
  const mask = new Uint8Array(N * N), ward = new Int16Array(N * N).fill(-1), hgt = new Float32Array(N * N);
  const idx = (x, z) => { const i = x - x0, j = z - z0; return i < 0 || j < 0 || i >= N || j >= N ? -1 : j * N + i; };
  const at = (x, z) => { const k = idx(x, z); return k < 0 ? 255 : mask[k]; };
  const set = (x, z, v) => { const k = idx(x, z); if (k >= 0) mask[k] = v; };
  // the land sampled every 4 blocks, bilinear in between (the planner's main cost on real terrain is the samples);
  // water where a sample is wet, refined at 1 block along wet/dry edges
  const ST = 4, NS = Math.ceil(N / ST) + 1, hs = new Float32Array(NS * NS), ws2 = new Uint8Array(NS * NS);
  for (let j = 0; j < NS; j++) for (let i = 0; i < NS; i++) { const x = x0 + i * ST, z = z0 + j * ST, g = env.height(x, z), w = env.water ? env.water(x, z) : -1e9; hs[j * NS + i] = g; ws2[j * NS + i] = w > g ? 1 : 0; }
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const fi = i / ST, fj = j / ST, a0 = Math.floor(fi), b0 = Math.floor(fj), u = fi - a0, v = fj - b0, a1 = Math.min(NS - 1, a0 + 1), b1 = Math.min(NS - 1, b0 + 1);
    const k = j * N + i;
    hgt[k] = (hs[b0 * NS + a0] * (1 - u) + hs[b0 * NS + a1] * u) * (1 - v) + (hs[b1 * NS + a0] * (1 - u) + hs[b1 * NS + a1] * u) * v;
    const wsum = ws2[b0 * NS + a0] + ws2[b0 * NS + a1] + ws2[b1 * NS + a0] + ws2[b1 * NS + a1];
    if (wsum === 4) mask[k] = M.water;
    else if (wsum > 0 && env.water) { const x = x0 + i, z = z0 + j; if (env.water(x, z) > env.height(x, z)) mask[k] = M.water; }
  }
  const hAt = (x, z) => { const k = idx(Math.round(x), Math.round(z)); return k < 0 ? env.height(x, z) : hgt[k]; };
  const wet = (x, z) => at(Math.round(x), Math.round(z)) === M.water;
  const y0 = hAt(cx, cz);
  // ---- the castle at the heart (planned beforehand: its footprint) and the square before its gate ----
  const castle = B.castle || null;
  // (a square castle reserves its square, half = its half-width with the moat; otherwise a disc of radius r)
  if (castle) for (let z = castle.z - castle.r; z <= castle.z + castle.r; z++) for (let x = castle.x - castle.r; x <= castle.x + castle.r; x++) {
    const inside = castle.half ? Math.max(Math.abs(x - castle.x), Math.abs(z - castle.z)) <= castle.half : Math.hypot(x - castle.x, z - castle.z) <= castle.r + 0.5;
    if (inside && at(x, z) !== M.water) set(x, z, M.castle);
  }
  const sqR = C.square + rng.int(-1, 1);
  let sq;
  if (castle) { const a = Math.atan2(castle.gate[1] - castle.z, castle.gate[0] - castle.x); sq = { x: Math.round(castle.gate[0] + Math.cos(a) * (sqR + 4)), z: Math.round(castle.gate[1] + Math.sin(a) * (sqR + 4)), r: sqR, kind: 'market' }; }
  else sq = { x: cx, z: cz, r: sqR, kind: 'market' };
  const squares = [sq];
  const disc = (x, z, r, v, over = [M.free, M.field]) => { for (let b = -Math.ceil(r); b <= r; b++) for (let a = -Math.ceil(r); a <= r; a++) if (a * a + b * b <= r * r + 0.5 && over.includes(at(x + a, z + b))) set(x + a, z + b, v); };
  // ---- wards: warped Voronoi round the heart ----
  const nW = rng.int(C.wards[0], C.wards[1]), seeds = [];
  const heart = castle ? [castle.x, castle.z] : [cx, cz];
  if (castle) seeds.push([castle.x, castle.z]);
  seeds.push([sq.x, sq.z]);
  for (let t = 0; seeds.length < nW && t < 400; t++) {
    const a = rng.f() * 6.283, r = Math.sqrt(rng.f()) * R * 0.95, x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r;
    const md = R * 1.35 / Math.sqrt(nW);
    if (seeds.every(([p, q]) => Math.hypot(p - x, q - z) > md)) seeds.push([x, z]);
  }
  const warp = R * 0.11, ws = (B.seed | 0) * 7 + (B.id | 0), lam = 16;
  const wardOf = (x, z) => {
    const wx = x + vnoise(x / lam, z / lam, ws) * warp * 2, wz = z + vnoise(x / lam + 31, z / lam + 17, ws) * warp * 2;
    let best = 0, bd = 1e18; for (let k = 0; k < seeds.length; k++) { const dx = seeds[k][0] - wx, dz = seeds[k][1] - wz, d = dx * dx + dz * dz; if (d < bd) { bd = d; best = k; } } return best;
  };
  // Lloyd relaxation, two rounds (castle and square seeds stay)
  for (let it = 0; it < 2; it++) {
    const acc = seeds.map(() => [0, 0, 0]);
    for (let z = cz - R; z <= cz + R; z += 3) for (let x = cx - R; x <= cx + R; x += 3) if (Math.hypot(x - cx, z - cz) <= R) { const k = wardOf(x, z); acc[k][0] += x; acc[k][1] += z; acc[k][2]++; }
    for (let k = castle ? 2 : 1; k < seeds.length; k++) if (acc[k][2]) seeds[k] = [acc[k][0] / acc[k][2], acc[k][1] / acc[k][2]];
  }
  const inR = (x, z) => Math.hypot(x - cx, z - cz) <= R;
  for (let z = z0; z < z0 + N; z++) for (let x = x0; x < x0 + N; x++) if (inR(x, z)) ward[idx(x, z)] = wardOf(x, z);
  // ---- ward types: by position, height, water ----
  const W = seeds.map(([x, z], k) => ({ id: k, x: Math.round(x), z: Math.round(z), d: Math.hypot(x - heart[0], z - heart[1]) / R, type: null, cells: 0, hsum: 0, wet: 0 }));
  for (let z = z0; z < z0 + N; z++) for (let x = x0; x < x0 + N; x++) { const k = idx(x, z), w = ward[k]; if (w < 0) continue; W[w].cells++; W[w].hsum += hgt[k]; if (mask[k] === M.water) W[w].wet++; }
  for (const w of W) { w.h = w.cells ? w.hsum / w.cells - y0 : 0; w.wetF = w.cells ? w.wet / w.cells : 0; }
  // near water: any wet cell within 6 blocks of the ward's cells (sampled)
  const big = C.idx >= 2, coreF = C.idx >= 3 ? 0.58 : 0.6;
  if (castle) W[0].type = 'castle';
  W[castle ? 1 : 0].type = C.idx <= 1 ? 'green' : 'market';
  const free = () => W.filter(w => !w.type).sort((a, b) => a.d - b.d);
  const take = (type, f, n = 1) => { for (const w of free().filter(f).slice(0, n)) w.type = type; };
  if (big) {
    take('dock', w => w.wetF > 0.04 && w.wetF < 0.6, C.idx >= 3 ? 2 : 1);
    const rise = free().filter(w => w.d < 0.75).sort((a, b) => b.h - a.h)[0]; if (rise) rise.type = 'temple';
    if (C.idx >= 3) take('administration', w => w.d < 0.45);
    take('patriciate', w => w.d < coreF && w.h >= 0, C.idx >= 3 ? 2 : 1);
    take('merchant', w => w.d < coreF, C.idx >= 3 ? 2 : 1);
    take('military', w => w.d > 0.55 && w.d < 0.85);
    take('craftsmen', w => w.d < 0.8, C.idx >= 3 ? 3 : 2);
    take('slum', w => w.d > 0.8, C.idx >= 3 ? 2 : 1);
    take('farm', w => w.d > 0.85 && w.wetF < 0.05, 2);
    if (rng.chance(0.5)) take('park', w => w.d > 0.4 && w.d < 0.8);
    for (const w of free()) w.type = w.d > 0.86 ? (rng.chance(0.5) ? 'farm' : 'slum') : w.d < 0.5 ? rng.pick(['craftsmen', 'residential', 'merchant']) : rng.pick(['residential', 'residential', 'craftsmen']);
  } else {
    take('dock', w => w.wetF > 0.05 && w.wetF < 0.6);
    for (const w of free()) w.type = w.d > 0.7 ? 'farm' : rng.chance(0.25) ? 'craftsmen' : 'green';
  }
  const inner = new Set(W.filter(w => w.type === 'castle' || w.type === 'market' || (w.d < coreF && w.type !== 'farm' && w.type !== 'slum')).map(w => w.id));
  // names: per culture, per ward type
  const WNAME = { castle: 'Castle', market: 'Market', merchant: 'Merchants\' Quarter', patriciate: 'High Town', administration: 'Hall Ward', temple: 'Temple Hill', craftsmen: 'Craft Row', residential: 'End', military: 'Garrison', slum: 'Low Town', dock: 'Waterside', farm: 'Fields', park: 'Green', green: 'Green' };
  for (const w of W) w.name = (w.type === 'residential' || w.type === 'craftsmen' ? placeOf(culture, () => nr.f()) + ' ' : '') + WNAME[w.type];
  // ---- lanes ----
  const lanes = [];
  const stamp = (x, z, r, v) => disc(Math.round(x), Math.round(z), r, v, [M.free, M.field, M.alley, M.street].filter(m => m < v || m === M.field));
  // bridges where any lane crosses a short stretch of water (a run of wet points no longer than ~15 blocks)
  const bridgeOK = L => { const w = L.pts.map(([x, z]) => wet(x, z)), ok = new Array(w.length).fill(false); for (let i = 0; i < w.length; ) { if (!w[i]) { i++; continue; } let j = i; while (j < w.length && w[j]) j++; const span = j - i; if (span <= 5 && i > 0 && j < w.length) for (let k = i - 1; k <= j; k++) ok[Math.max(0, Math.min(w.length - 1, k))] = true; i = j; } return ok; };
  const paint = L => { for (let i = 0; i < L.pts.length; i++) { const [x, z] = L.pts[i], [px, pz] = L.pts[Math.max(0, i - 1)]; for (let t = 0; t <= 1; t += 0.25) { const sx = px + (x - px) * t, sz = pz + (z - pz) * t; stamp(sx, sz, L.w / 2, L.lvl === 0 ? M.main : L.lvl === 1 ? M.street : M.alley); if (L.lvl === 0 || (L.bok || (L.bok = bridgeOK(L)))[i]) disc(Math.round(sx), Math.round(sz), L.w / 2, M.bridge, [M.water]); } } };   // lanes bridge the water they cross
  // a walker: from (x, z) toward a target heading, following the contour, a bend at least every 4 steps
  const walk = (x, z, a, o) => {
    const pts = [[Math.round(x), Math.round(z)]]; let straight = 0, wetRun = 0;
    for (let s = 0; s < o.max; s++) {
      // meander: a slow swing of the wanted heading (lanes wander round plots and stones; never a ruler line)
      const sway = vnoise(s * 3 / 17, (o.salt || 0) * 1.7, ws + 13) * 1.3;
      const want = (o.to ? Math.atan2(o.to[1] - z, o.to[0] - x) : a) + (o.to ? sway : 0);
      let da = Math.atan2(Math.sin(want - a), Math.cos(want - a)); da = Math.max(-0.4, Math.min(0.4, da)) * (o.pull ?? 0.6);
      const g0 = hAt(x, z), cand = [-0.3, -0.12, 0, 0.12, 0.3].map(dd => {
        const na = a + da + dd, nx = x + Math.cos(na) * 3, nz = z + Math.sin(na) * 3;
        let cost = Math.abs(hAt(nx, nz) - g0) * 1.2 + Math.abs(dd) * 0.6 + (Math.abs(dd + da) < 0.2 && straight >= 3 ? 9 : 0) + (wet(nx, nz) ? (o.bridge ? 6 : 20) : 0) + (at(Math.round(nx), Math.round(nz)) === M.castle ? 50 : 0);
        cost += H(Math.round(nx), s, Math.round(nz), ws + 5) * 0.5;
        return [cost, na, nx, nz];
      }).sort((p, q) => p[0] - q[0]);
      const [cost, na, nx, nz] = cand[0];
      if (cost >= 20) break;
      wetRun = wet(nx, nz) ? wetRun + 1 : 0; if (wetRun > 4) break;   // a bridge spans a stream or a river, not a lake
      straight = Math.abs(na - a) < 0.2 ? straight + 1 : 0; a = na; x = nx; z = nz;
      pts.push([Math.round(x), Math.round(z)]);
      if (o.to && Math.hypot(o.to[0] - x, o.to[1] - z) < 3) break;
      if (o.stop && o.stop(Math.round(x), Math.round(z), s)) break;
    }
    return pts;
  };
  // sway: a lane's points pushed sideways by a smooth noise of the distance along it (both ends held), so no
  // stretch runs ruler-straight for more than ~10 blocks; it is the plan's own rule (tests measure it)
  const sway = (pts, salt, amp) => {
    if (pts.length < 3) return pts;
    const S = [0]; for (let i = 1; i < pts.length; i++) S.push(S[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    const tot = S[S.length - 1];
    return pts.map((p, i) => {
      if (i === 0 || i === pts.length - 1) return p;
      const [ax, az] = pts[i - 1], [bx, bz] = pts[i + 1], tl = Math.hypot(bx - ax, bz - az) || 1, nx = -(bz - az) / tl, nz = (bx - ax) / tl;
      const lam = Math.min(13 + H(salt, 1, 2, ws) * 7, Math.max(8, tot * 0.9)), ph = H(salt, 3, 4, ws) * 6.283;
      const taper = Math.min(1, S[i] / 3, (tot - S[i]) / 3), off = (Math.sin(S[i] / lam * 6.283 + ph) * (0.75 + vnoise(S[i] / 9, salt, ws + 21) * 0.5) + vnoise(S[i] / 4, salt * 5.3, ws + 23) * 0.5) * amp * taper;
      const q = [Math.round(p[0] + nx * off), Math.round(p[1] + nz * off)];
      return at(q[0], q[1]) === M.castle || wet(q[0], q[1]) ? p : q;
    });
  };
  // entries: the route crossings (or spread angles) at the burg's rim
  let entries = (B.entries || []).map(e => typeof e === 'number' ? e : Math.atan2(e.z - cz, e.x - cx));
  if (!entries.length) { const n = rng.int(C.entries[0], C.entries[1]), a0 = rng.f() * 6.283; for (let k = 0; k < n; k++) entries.push(a0 + k * 6.283 / n + rng.range(-0.35, 0.35)); }
  const sqEdge = a => [sq.x + Math.cos(a) * (sq.r + 1), sq.z + Math.sin(a) * (sq.r + 1)];
  for (const ea of entries) {
    const RE = Math.min(R + 24, maxR - 3), to = [cx + Math.cos(ea) * RE, cz + Math.sin(ea) * RE], a = Math.atan2(to[1] - sq.z, to[0] - sq.x), [sx, sz] = sqEdge(a);
    const pts = sway(walk(sx, sz, a, { to, max: Math.round((R + 40) / 2.4), pull: 0.55, salt: lanes.length + 1, bridge: true }), lanes.length + 1, 2.6);
    lanes.push({ pts, w: C.mainW, lvl: 0, a: ea, main: true });
  }
  // the castle approach: square to gate
  if (castle) lanes.push({ pts: walk(sq.x, sq.z, Math.atan2(castle.gate[1] - sq.z, castle.gate[0] - sq.x), { to: castle.gate, max: 20, pull: 1 }).concat([castle.gate.slice()]), w: C.mainW, lvl: 0, approach: true });
  // a lane along a river bank (a few paces up from the water)
  if (B.river && B.river.length >= 2) {
    const [[ax, az], [bx, bz]] = B.river, L = Math.hypot(bx - ax, bz - az) || 1, nx = -(bz - az) / L, nz = (bx - ax) / L, sd = Math.sign((cx - ax) * nx + (cz - az) * nz) || 1, pts = [];
    for (let t = 0; t <= L; t += 3) { const x = Math.round(ax + (bx - ax) * t / L + nx * sd * 7 + vnoise(t / 9, 3, ws) * 3), z = Math.round(az + (bz - az) * t / L + nz * sd * 7 + vnoise(t / 9, 7, ws) * 3); if (inR(x, z) && !wet(x, z)) pts.push([x, z]); }
    if (pts.length > 3) lanes.push({ pts, w: C.streetW, lvl: 1, river: true });
  }
  for (const L of lanes) paint(L);
  // streets: ward boundaries (each pair's shared edge, ordered along it)
  const pairs = new Map();
  for (let z = z0 + 1; z < z0 + N - 1; z++) for (let x = x0 + 1; x < x0 + N - 1; x++) {
    const k = idx(x, z), a = ward[k]; if (a < 0) continue;
    const b1 = ward[k + 1], b2 = ward[k + N];
    for (const b of [b1, b2]) if (b >= 0 && b !== a) { if (W[a].type === 'castle' || W[b].type === 'castle') continue; if (mask[k] === M.castle) continue; const key = Math.min(a, b) * 1000 + Math.max(a, b); if (!pairs.has(key)) pairs.set(key, []); pairs.get(key).push([x, z]); }
  }
  for (const [key, cells] of pairs) {
    if (cells.length < 8) continue;
    const a = Math.floor(key / 1000), b = key % 1000, dx = W[b].x - W[a].x, dz = W[b].z - W[a].z, L = Math.hypot(dx, dz) || 1, ux = -dz / L, uz = dx / L;
    cells.sort((p, q) => (p[0] * ux + p[1] * uz) - (q[0] * ux + q[1] * uz));
    let cur = [];
    const flush = () => { if (cur.length >= 3) { const farm = W[a].type === 'farm' && W[b].type === 'farm'; if (!farm) lanes.push({ pts: sway(cur, key % 977, 2.2), w: (W[a].d + W[b].d) / 2 < 0.6 ? C.streetW : Math.max(2, C.streetW - 1), lvl: 1, wards: [a, b] }); } cur = []; };
    let last = null, accx = 0, accz = 0, n = 0, t0 = null;
    for (const c of cells) {
      const t = c[0] * ux + c[1] * uz;
      if (t0 === null) t0 = t;
      if (last && Math.hypot(c[0] - last[0], c[1] - last[1]) > 5) { if (n) cur.push([Math.round(accx / n), Math.round(accz / n)]); accx = accz = n = 0; flush(); t0 = t; }
      accx += c[0]; accz += c[1]; n++; last = c;
      if (t - t0 >= 3) { cur.push([Math.round(accx / n), Math.round(accz / n)]); accx = accz = n = 0; t0 = t; }
    }
    if (n) cur.push([Math.round(accx / n), Math.round(accz / n)]);
    flush();
  }
  for (const L of lanes) if (L.lvl === 1) paint(L);
  // ---- squares: the market, and little ones where three wards meet ----
  disc(sq.x, sq.z, sq.r, M.square, [M.free, M.field, M.alley, M.street, M.main]);
  const nSq = rng.int(C.squares[0], C.squares[1]), cand = [];
  for (let z = cz - R; z <= cz + R; z += 2) for (let x = cx - R; x <= cx + R; x += 2) {
    const k = idx(x, z); if (k < 0 || ward[k] < 0) continue;
    const s = new Set([ward[k], ward[idx(x + 3, z)], ward[idx(x, z + 3)], ward[idx(x - 3, z)], ward[idx(x, z - 3)]].filter(v => v >= 0));
    if (s.size >= 3 && ![...s].some(w => W[w].type === 'castle' || W[w].type === 'farm') && !wet(x, z)) cand.push([x, z]);
  }
  rng.shuffle(cand);
  for (const [x, z] of cand) { if (squares.length > nSq) break; if (squares.every(s => Math.hypot(s.x - x, s.z - z) > s.r + 14)) { const r = rng.int(3, 4) + (C.idx >= 3 ? 1 : 0); squares.push({ x, z, r, kind: 'small' }); disc(x, z, r, M.square, [M.free, M.field, M.alley, M.street, M.main]); } }
  // ---- walls: round the old core (the inner wards), and an outer ring round the rest ----
  const walls = [];
  const ring = (inside, pad, kind) => {
    const n = 96, rad = [];
    for (let k = 0; k < n; k++) {
      const a = k / n * 6.283; let r = 0;
      for (let t = 2; t < R + 10; t += 1.5) { const x = Math.round(heart[0] + Math.cos(a) * t), z = Math.round(heart[1] + Math.sin(a) * t), w = ward[idx(x, z)]; if (w >= 0 && inside(w)) r = t; }
      rad.push(r + pad);
    }
    // smooth (a wall bends, it does not zigzag)
    for (let it = 0; it < 3; it++) for (let k = 0; k < n; k++) rad[k] = (rad[(k + n - 1) % n] + 2 * rad[k] + rad[(k + 1) % n]) / 4;
    const pts = rad.map((r, k) => [Math.round(heart[0] + Math.cos(k / n * 6.283) * r), Math.round(heart[1] + Math.sin(k / n * 6.283) * r)]);
    // gates where main roads cross (first lane point beyond the ring)
    const gates = [];
    for (const L of lanes) if (L.lvl === 0 && !L.approach) for (const [x, z] of L.pts) {
      const a = Math.atan2(z - heart[1], x - heart[0]), kk = Math.round(((a / 6.283) * n % n + n) % n), r = rad[kk];
      if (Math.hypot(x - heart[0], z - heart[1]) >= r) { gates.push({ x, z, a, k: kk }); break; }
    }
    const W2 = { kind, pts, gates, rad, cx: heart[0], cz: heart[1] };
    // reserve the wall band (gates stay open)
    for (let k = 0; k < n; k++) { const [ax, az] = pts[k], [bx, bz] = pts[(k + 1) % n]; for (let t = 0; t <= 1; t += 0.2) { const x = Math.round(ax + (bx - ax) * t), z = Math.round(az + (bz - az) * t); if (gates.some(g => Math.hypot(g.x - x, g.z - z) < 4)) { disc(x, z, 2, M.gate, [M.free, M.field, M.alley, M.street, M.main, M.square]); continue; } disc(x, z, 2, M.wall, [M.free, M.field, M.alley, M.street]); } }
    walls.push(W2); return W2;
  };
  const wantCore = B.walls?.core ?? rng.chance(C.coreWall), wantOuter = B.walls?.outer ?? rng.chance(C.outerWall * (0.6 + wealth * 0.6));
  if (wantCore && inner.size > 1) ring(w => inner.has(w), 2, 'core');
  if (wantOuter) ring(w => W[w].type !== 'farm', 3, 'outer');
  // ---- plots: every lane frontage, the old town first ----
  const target = Math.max(C.buildings[0], Math.min(C.buildings[1], Math.round(pop / C.perHouse)));
  const plots = [], counts = {};
  const slotsOf = list => { const slots = []; for (const L of list) for (let i = 0; i < L.pts.length - 1; i++) for (const side of [1, -1]) {
    const [px, pz] = L.pts[i], [qx, qz] = L.pts[i + 1], dist = Math.hypot(px - heart[0], pz - heart[1]);
    for (const f of [0, 0.5]) { const ax = Math.round(px + (qx - px) * f), az = Math.round(pz + (qz - pz) * f); slots.push({ L, i, side, px: ax, pz: az, qx: ax + qx - px, qz: az + qz - pz, d: dist + H(px, i, pz, ws + 9) * 10 + L.lvl * 3 + f }); }
  } return slots.sort((a, b) => a.d - b.d); };
  const civic = (CIVIC[B.cls] || []).filter(t => C.idx >= (TYPES[t].min || 0)), civicLeft = civic.slice();
  const tryPlot = (s, type, pr) => {
    const p = derive(type, pr.ctx, pr.r);
    const ps = plotSize(p, B.cls);
    let tx = s.qx - s.px, tz = s.qz - s.pz; const tl = Math.hypot(tx, tz) || 1; tx /= tl; tz /= tl;
    let nx = -tz * s.side, nz = tx * s.side;
    // snap the plot to the axis nearest the lane's normal (voxel buildings stand square)
    const ax = Math.abs(nx) > Math.abs(nz), door = ax ? (nx > 0 ? 1 : 0) : (nz > 0 ? 3 : 2);
    const front = ps.front;
    for (const push of [0, 2, 4]) for (const deep of p.yd > 0 ? [ps.deep, ps.deep - p.yd] : [ps.deep]) {
    const off = s.L.w / 2 + C.setback[0] + (pr.edge > 0.6 ? 1 : 0) + push;
    // plot rect: front edge `off` from the lane centre, extending `deep` away from it
    const fx = s.px + (ax ? Math.sign(nx) * off : 0), fz = s.pz + (ax ? 0 : Math.sign(nz) * off);
    let rx0, rz0, rx1, rz1;
    if (ax) { const sx = Math.sign(nx); rx0 = Math.round(sx > 0 ? fx : fx - deep + 1); rx1 = rx0 + deep - 1; rz0 = Math.round(fz - front / 2); rz1 = rz0 + front - 1; }
    else { const sz = Math.sign(nz); rz0 = Math.round(sz > 0 ? fz : fz - deep + 1); rz1 = rz0 + deep - 1; rx0 = Math.round(fx - front / 2); rx1 = rx0 + front - 1; }
    const g = pr.gap;
    let bad = [[rx0, rz0], [rx1, rz0], [rx0, rz1], [rx1, rz1]].some(([a, b2]) => Math.hypot(a - cx, b2 - cz) > maxR - 3);   // inside the burg's footprint
    for (let z = rz0 - g; z <= rz1 + g && !bad; z++) for (let x = rx0 - g; x <= rx1 + g; x++) { const v = at(x, z), inPlot = x >= rx0 && x <= rx1 && z >= rz0 && z <= rz1; if (inPlot ? (v !== M.free && v !== M.field) : (v === M.plot || v === M.building || v === M.yard || v === M.castle || v === M.wall)) { bad = true; break; } }
    // too steep for one floor: the land across the plot may differ by 6 at most
    const hs = [hAt(rx0, rz0), hAt(rx1, rz0), hAt(rx0, rz1), hAt(rx1, rz1)];
    if (bad || Math.max(...hs) - Math.min(...hs) > 6) continue;
    if (deep < ps.deep) p.yd = 0, p.yard = [];
    // the building at the front of the plot, the yard behind
    const bw = p.gableFront ? p.d : p.w, bd = p.gableFront ? p.w : p.d;
    let bx0, bz0, bx1, bz1;
    if (ax) { const sx = Math.sign(nx); bx0 = sx > 0 ? rx0 : rx1 - bd + 1; bx1 = bx0 + bd - 1; bz0 = rz0 + ((front - bw) >> 1); bz1 = bz0 + bw - 1; }
    else { const sz = Math.sign(nz); bz0 = sz > 0 ? rz0 : rz1 - bd + 1; bz1 = bz0 + bd - 1; bx0 = rx0 + ((front - bw) >> 1); bx1 = bx0 + bw - 1; }
    for (let z = rz0; z <= rz1; z++) for (let x = rx0; x <= rx1; x++) set(x, z, x >= bx0 && x <= bx1 && z >= bz0 && z <= bz1 ? M.building : M.yard);
    return { x0: rx0, z0: rz0, x1: rx1, z1: rz1, b: [bx0, bz0, bx1, bz1], door, type, role: p.role, params: p };
    }
    return null;
  };
  const fill = slots => { for (const s of slots) {
    if (plots.length >= target) break;
    const k = idx(s.px, s.pz); if (k < 0) continue;
    const wi = ward[k] >= 0 ? ward[k] : null, wT0 = wi === null ? 'farm' : W[wi].type;
    const wT = wT0 === 'castle' ? (C.idx >= 3 ? 'administration' : 'military') : wT0;   // the castle's own ward: its garrison and household outside the walls
    const dens = (WARDS[wT] || WARDS.residential).density, pr = new Rand((B.id | 0) * 977 + s.i * 31 + (s.side > 0 ? 7 : 3) + s.px * 13 + s.pz * 17, 9303, B.seed | 0);
    if (pr.f() > dens) continue;
    const edge = Math.min(1, Math.hypot(s.px - heart[0], s.pz - heart[1]) / R), core = wi !== null && inner.has(wi);
    // a civic building this ward suits, while any is waiting; else the ward's own mix
    let type = null;
    for (let c = 0; c < civicLeft.length && !type; c++) { const t = civicLeft[c], pref = CIVIC_WARD[t]; if (!pref || pref.includes(wT) || (c > 6 && pr.chance(0.25))) type = t; }
    if (!type) type = pickType(pr, wT, B.cls, counts);
    const gap = Math.max(0, pr.int(C.gap[0], C.gap[1]) - (core ? 1 : 0));
    const pctx = { ctx: { cls: B.cls, wealth, ward: wT, wardWealth: (WARDS[wT] || {}).wealth || 0, core, group, edge }, r: pr, gap, edge };
    // the wanted type; if it does not fit, a smaller one of the ward's mix, then a cottage or a hut
    let res = tryPlot(s, type, pctx);
    if (!res) res = tryPlot(s, type = pickType(pr, wT, B.cls, counts, { noOpen: true }), pctx);
    if (!res) res = tryPlot(s, type = edge > 0.7 || wT === 'slum' ? 'hut' : 'cottage', pctx);
    if (!res) continue;
    res.ward = wi; res.wardType = wT; res.lane = lanes.indexOf(s.L); res.index = plots.length;
    plots.push(res); counts[type] = (counts[type] || 0) + 1;
    const ci = civicLeft.indexOf(type); if (ci >= 0) civicLeft.splice(ci, 1);
  } };
  // growth: frontage on the roads and streets first; then, round by round, alleys push into the land left
  // behind the frontage (starting only where there is room ahead, ending blind short of other buildings or
  // joining another lane), and their frontage fills in turn
  fill(slotsOf(lanes));
  const room = (x, z, r) => { for (let b = -r; b <= r; b++) for (let a = -r; a <= r; a++) { const v = at(x + a, z + b); if (v !== M.free && v !== M.field) return false; } return true; };
  for (let round = 0; round < 9 && plots.length < target; round++) {
    const fresh = [], hosts = lanes.slice();
    const n = Math.round(W.length * C.alleys * 5);
    for (let k = 0; k < n * 3 && fresh.length < n; k++) {
      const host = hosts[rng.int(0, hosts.length - 1)]; if (!host || host.pts.length < 3) continue;
      const i = rng.int(0, host.pts.length - 2), [px, pz] = host.pts[i], [qx, qz] = host.pts[i + 1];
      const wk = idx(px, pz), wd = wk < 0 ? -1 : ward[wk]; if (wd < 0 || ['castle', 'farm', 'park'].includes(W[wd].type)) continue;
      const a = Math.atan2(qz - pz, qx - px) + rng.pick([-1, 1]) * rng.range(1.25, 1.85);
      const sx = px + Math.cos(a) * (host.w / 2 + 2), sz = pz + Math.sin(a) * (host.w / 2 + 2);
      if (!room(Math.round(sx + Math.cos(a) * 5), Math.round(sz + Math.sin(a) * 5), 3)) continue;
      const pts = walk(sx, sz, a, { max: rng.int(3, 9), pull: 0, stop: (x, z, s) => Math.hypot(x - cx, z - cz) > Math.min(R + round * 3, maxR - 12) || !room(Math.round(x + Math.cos(a) * 3), Math.round(z + Math.sin(a) * 3), 1) });
      if (pts.length < 3) continue;
      pts.unshift([px, pz]);
      const L = { pts: sway(pts, lanes.length + 50, 1.5), w: C.alleyW, lvl: 2, round }; lanes.push(L); fresh.push(L); paint(L);
    }
    if (!fresh.length) break;
    fill(slotsOf(fresh));
  }
  // ---- fields: strips round the edge and in farm wards, along the nearest road ----
  const fields = [];
  if (C.fields > 0) {
    const fr = new Rand(B.id | 0, 9304, B.seed | 0), nf = Math.round((C.idx >= 2 ? 22 : 14) * Math.max(0.6, C.fields) * (0.7 + fr.f() * 0.6));   // the food in its chests grows here
    for (let t = 0, made = 0; t < nf * 8 && made < nf; t++) {
      const a = fr.f() * 6.283, r = R * fr.range(0.7, 1.25), x = Math.round(cx + Math.cos(a) * r), z = Math.round(cz + Math.sin(a) * r);
      const wi = ward[idx(x, z)]; if (wi >= 0 && W[wi].type !== 'farm') continue;
      if (Math.hypot(x - cx, z - cz) > maxR - 22) continue;
      const long = fr.int(10, 18), short = fr.int(4, 7), alongX = Math.abs(Math.cos(a)) < 0.7 ? fr.chance(0.7) : fr.chance(0.3);
      const fx0 = alongX ? x - (long >> 1) : x - (short >> 1), fz0 = alongX ? z - (short >> 1) : z - (long >> 1), fx1 = fx0 + (alongX ? long : short) - 1, fz1 = fz0 + (alongX ? short : long) - 1;
      let ok = true; for (let zz = fz0 - 1; zz <= fz1 + 1 && ok; zz++) for (let xx = fx0 - 1; xx <= fx1 + 1 && ok; xx++) if (at(xx, zz) !== M.free) ok = false;
      if (!ok) continue;
      const hs = [hAt(fx0, fz0), hAt(fx1, fz0), hAt(fx0, fz1), hAt(fx1, fz1)]; if (Math.max(...hs) - Math.min(...hs) > 3) continue;
      for (let zz = fz0; zz <= fz1; zz++) for (let xx = fx0; xx <= fx1; xx++) set(xx, zz, M.field);
      const byWater = [[-6, 0], [6, 0], [0, -6], [0, 6]].some(([a2, b2]) => wet(x + a2, z + b2)), crop = fr.pick(['wheat', 'wheat', 'wheat', 'carrot', 'potato', 'beetroot', 'pumpkin', 'pasture', 'pasture']);
      fields.push({ x0: fx0, z0: fz0, x1: fx1, z1: fz1, alongX, crop: byWater && fr.chance(0.7) ? 'cane' : crop }); made++;   // cane by the water (the paper makers' stock)
    }
  }
  // ---- story hooks (donjon-style tables): who rules, what happened, a rumour; each tied to a plot ----
  const hr = new Rand(B.id | 0, 9305, B.seed | 0), hooks = [];
  const HOOKS = [
    ['vault', 'guildhall', 'The guild\'s strongroom was sealed the night the masters fled; no one has opened it since.'],
    ['cellar', 'tannery', 'The tanner\'s cellar breaks into older tunnels; the vats still smell of something else.'],
    ['cellar', 'tavern', 'Below the tavern a door was bricked up, and the bricks are newer than the house.'],
    ['grave', 'graveyard', 'One grave in the yard has no name, only the town\'s first banner carved on it.'],
    ['lore', 'library', 'A ledger in the library lists a debt the whole town owed to someone called the Lender.'],
    ['ruin', 'ruin', 'The burned house by the lane was the first to go; the others say it was no accident.'],
    ['boarded', 'cottage', 'One house was nailed shut from the outside, and it was not plague.'],
    ['vault', 'town_hall', 'The town seal is kept under the hall; whoever holds it holds the gates.'],
    ['lore', 'temple', 'The temple bell rang by itself the week before the fall.'],
    ['cellar', 'merchant_house', 'A merchant here traded with the dead city across the water, and kept his books below.'],
  ];
  for (const [express, type, text] of hr.shuffle(HOOKS.slice())) {
    if (hooks.length >= (C.idx >= 2 ? 4 : 2)) break;
    const p = plots.find(q => q.type === type && !q.hook) || (type === 'cottage' ? plots.find(q => /cottage|hut|townhouse/.test(q.type) && !q.hook) : null);
    if (p) { p.hook = { express, text }; hooks.push({ plot: p.index, express, text }); }
  }
  return { id: B.id, cls: B.cls, cx, cz, R, y0, pop, wealth, culture, group, name, ruler, title: titleOf(culture, () => nr.f()), castle, square: sq, squares, wards: W.map(w => ({ id: w.id, type: w.type, x: w.x, z: w.z, name: w.name, cells: w.cells, h: Math.round(w.h), inner: inner.has(w.id) })),
    lanes, walls, plots, fields, hooks, entries, maxR, grid: { x0, z0, N, mask, ward, h: hgt } };
}

// ---------- an image of the plan (RGBA), s pixels per block ----------
const WARD_TINT = { castle: [120, 40, 40], market: [200, 180, 120], merchant: [190, 160, 110], patriciate: [170, 150, 190], administration: [160, 150, 160], temple: [220, 220, 200], craftsmen: [170, 130, 90], residential: [150, 160, 110], military: [150, 100, 100], slum: [120, 110, 90], dock: [110, 140, 170], farm: [150, 170, 90], park: [100, 170, 100], green: [140, 170, 110] };
const CAT = t => /chapel|temple|cathedral|monastery|graveyard|bell_tower|almshouse/.test(t) ? [245, 245, 235] : /hall|guild|library|prison|barracks|watchtower|bathhouse/.test(t) ? [150, 80, 170] : /smithy|armourer|fletcher|tannery|dyer|weaver|carpenter|mason|cooper|potter|brewery|glass|workshop/.test(t) ? [215, 120, 40] : /merchant|inn|tavern|bakery|butcher|jeweller|apothecary|alchemist|herbalist|fishmonger|cartographer|market|warehouse|dock/.test(t) ? [230, 200, 60] : /farm|barn|granary|stable|mill|garden|orchard/.test(t) ? [90, 150, 60] : /ruin/.test(t) ? [90, 80, 70] : /well|fountain/.test(t) ? [80, 150, 230] : [150, 95, 60];
export function rasterLayout(L, s = 2) {
  const { x0, z0, N, mask, ward } = L.grid, w = N * s, img = new Uint8ClampedArray(w * w * 4);
  const col = (k) => {
    const v = mask[k], wi = ward[k], wt = wi >= 0 ? WARD_TINT[L.wards[wi].type] : [110, 140, 90];
    switch (v) {
      case M.water: return [50, 90, 150]; case M.main: return [120, 95, 70]; case M.street: return [140, 115, 85]; case M.alley: return [160, 135, 100];
      case M.square: return [200, 190, 160]; case M.bridge: return [110, 80, 50]; case M.castle: return [100, 30, 30]; case M.wall: return [60, 60, 66]; case M.gate: return [200, 40, 40];
      case M.field: return [200, 190, 90]; case M.yard: return [wt[0] * 0.7 + 50, wt[1] * 0.7 + 60, wt[2] * 0.7 + 30];
      default: return [wt[0] * 0.55 + 40, wt[1] * 0.55 + 50, wt[2] * 0.55 + 30];
    }
  };
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const c = col(j * N + i); for (let b = 0; b < s; b++) for (let a = 0; a < s; a++) { const p = ((j * s + b) * w + i * s + a) * 4; img[p] = c[0]; img[p + 1] = c[1]; img[p + 2] = c[2]; img[p + 3] = 255; } }
  // buildings by category, with a dark outline and a door tick
  for (const p of L.plots) {
    const [bx0, bz0, bx1, bz1] = p.b, c = CAT(p.type);
    for (let z = bz0; z <= bz1; z++) for (let x = bx0; x <= bx1; x++) {
      const edge = x === bx0 || x === bx1 || z === bz0 || z === bz1;
      for (let b = 0; b < s; b++) for (let a = 0; a < s; a++) { const q = (((z - z0) * s + b) * w + (x - x0) * s + a) * 4; if (q < 0 || q >= img.length) continue; const k = edge ? 0.55 : 1; img[q] = c[0] * k; img[q + 1] = c[1] * k; img[q + 2] = c[2] * k; }
    }
  }
  return { w, h: w, data: img };
}
