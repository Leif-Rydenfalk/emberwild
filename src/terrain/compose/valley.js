// THE GUARDED VALLEY: one composed landscape, readable from its mouth as a single vista.
//   (1) a long valley (1-1.5 km) with steep walls carved into raised mountain shoulders (2D terrain shaping:
//       the far LOD shows it), its floor rising up the valley in terraces
//   (2) an ancient ruined defensive wall across the mouth: a gatehouse over the road, towers, gaps where it fell,
//       remnants running on along both ridgelines; graves and siege debris outside it
//   (3) the valley floor: a river in stepped reaches with weirs (a ruined mill at one), field walls, terraced
//       lower slopes, village ruins (slots), bridges, wayside shrines, the ancient road running up the valley
//   (4) the upper valley is a dark magical forest (biome 'shadow_vale': dark flora, mist, faint glow)
//   (5) huge cave mouths in the valley walls (wired into the cave system) and a timber-framed mine adit with
//       rails, carts and a tailings heap
//   (6) a pillager outpost and a war camp in the dark forest (empires builder slots, allowNearSpawn)
//   (7) a dark castle on the mountain at the valley head (structures builder slot) with a switchback path up
// Every instance is parameterised (length, width, curve, wall state, forest depth, castle side) and carries one story.
import { hash3, mulberry } from '../../noise.js';
import { BY_NAME as B } from '../../blocks.js';

const SEA = 120;
const sstep = (e0, e1, x) => { let t = (x - e0) / (e1 - e0); t = t < 0 ? 0 : t > 1 ? 1 : t; return t * t * (3 - 2 * t); };
const lerp = (a, b, t) => a + (b - a) * t;

// ---------------- the instance near spawn ----------------
export function valleyPlan(g) {
  if (g._valley !== undefined) return g._valley;
  g._valley = null;
  const r = mulberry((hash3(17, 4, 9, g.seed + 91001) * 4294967296) >>> 0);
  // choose the direction whose raw land (before shaping) is driest and longest from ~350 out to ~1800 out
  let best = null;
  for (let k = 0; k < 12; k++) {
    const a = k / 12 * Math.PI * 2 + r() * 0.2;
    let land = 0, hs = 0;
    for (let t = 300; t <= 1900; t += 100) { const b = g._baseRaw(Math.cos(a) * t, Math.sin(a) * t); if (b.h > SEA + 3 && b.land > 0.9) land++; hs += b.h; }
    const score = land * 10 - Math.abs(hs / 17 - 150) * 0.1;
    if (!best || score > best.score) best = { a, score };
  }
  const a = best.a, L = 1050 + r() * 400, bend = (r() - 0.5) * 0.9, mouthD = 330 + r() * 80;
  const M = [Math.cos(a) * mouthD, Math.sin(a) * mouthD];
  // the axis: a gentle S/C curve from the mouth to the head
  const pts = []; const n = 24;
  for (let i = 0; i <= n; i++) {
    const t = i / n, side = Math.sin(t * Math.PI) * bend * L * 0.18 + Math.sin(t * Math.PI * 2) * (r() - 0.5) * 30;
    pts.push([M[0] + Math.cos(a) * L * t - Math.sin(a) * side, M[1] + Math.sin(a) * L * t + Math.cos(a) * side]);
  }
  const cum = [0]; for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const base0 = Math.max(SEA + 6, g._baseRaw(M[0], M[1]).h);
  const V = {
    id: (hash3(3, 5, 7, g.seed + 91002) * 2147483647) | 0, pts, cum, len: cum[cum.length - 1], dir: a,
    base0, rise: 34 + r() * 22, w0: 48 + r() * 22, wallH: 70 + r() * 40, wallRun: 26 + r() * 18, terr: 18 + r() * 10, ridgeW: 40 + r() * 30, blend: 170,
    forestFrom: 0.58 + r() * 0.1, castleSide: r() < 0.5 ? 1 : -1, wallState: r(), riverSide: (r() - 0.5) * 0.5, step: 70 + r() * 30,
    story: null,
  };
  // the head mountain carries the castle
  const H = pts[pts.length - 1], ext = 90;
  V.peak = { x: H[0] + Math.cos(a) * ext, z: H[1] + Math.sin(a) * ext, top: base0 + V.rise + 95 + r() * 30, r: 210, flat: 62 };
  let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9;
  for (const p of pts) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); z0 = Math.min(z0, p[1]); z1 = Math.max(z1, p[1]); }
  const R = V.w0 * 1.4 + V.terr + V.wallRun + V.ridgeW + V.blend + 20;
  Object.assign(V, { x0: Math.min(x0, V.peak.x - V.peak.r) - R, x1: Math.max(x1, V.peak.x + V.peak.r) + R, z0: Math.min(z0, V.peak.z - V.peak.r) - R, z1: Math.max(z1, V.peak.z + V.peak.r) + R });
  g._valley = V;
  return V;
}

// nearest point on the axis: { d (unsigned), s (side), u (0 mouth .. 1 head), tx, tz }
export function valleyFrame(V, x, z) {
  // exact: the segment that wins is the first one at the least distance, as in the plain loop over all of them.
  // An inner segment (clamped to its ends) is never nearer than its bounding box, so one whose box lies beyond a
  // known reachable distance B cannot be that winner and is skipped (B: the end segments and the nearest box)
  const P = V.pts, n = P.length - 1, BB = segBoxes(V);
  const LB = FRAME_LB.length >= n ? FRAME_LB : (FRAME_LB = new Float64Array(n));
  let B = Math.min(segDist(V, 0, x, z), segDist(V, n - 1, x, z)), bk = -1, bl = 1e18;
  for (let k = 1; k < n - 1; k++) {
    const ex = Math.max(0, BB[k * 4] - x, x - BB[k * 4 + 2]), ez = Math.max(0, BB[k * 4 + 1] - z, z - BB[k * 4 + 3]), l = Math.sqrt(ex * ex + ez * ez) - 1e-6;
    LB[k] = l; if (l < bl) { bl = l; bk = k; }
  }
  if (bk > 0) B = Math.min(B, segDist(V, bk, x, z));
  let bd = 1e9, bu = 0, side = 1, tx = 1, tz = 0;
  for (let k = 0; k < n; k++) {
    if (k > 0 && k < n - 1 && LB[k] > B) continue;
    const a = P[k], b = P[k + 1], vx = b[0] - a[0], vz = b[1] - a[1], L2 = vx * vx + vz * vz;
    let t = ((x - a[0]) * vx + (z - a[1]) * vz) / L2;
    const tc = t < 0 ? (k === 0 ? t : 0) : t > 1 ? (k === n - 1 ? t : 1) : t;   // extend beyond both ends
    const px = a[0] + vx * tc, pz = a[1] + vz * tc, d = Math.hypot(x - px, z - pz);
    if (d < bd) { bd = d; const L = Math.sqrt(L2); bu = (V.cum[k] + tc * L) / V.len; tx = vx / L; tz = vz / L; side = Math.sign((x - px) * tz - (z - pz) * tx) || 1; }
  }
  return { d: bd, s: side, u: bu, tx, tz };
}
let FRAME_LB = new Float64Array(32);
// bounding box of every axis segment (x0, z0, x1, z1), once per valley
function segBoxes(V) {
  if (V._segBB) return V._segBB;
  const P = V.pts, n = P.length - 1, BB = new Float64Array(n * 4);
  for (let k = 0; k < n; k++) { const a = P[k], b = P[k + 1]; BB[k * 4] = Math.min(a[0], b[0]); BB[k * 4 + 1] = Math.min(a[1], b[1]); BB[k * 4 + 2] = Math.max(a[0], b[0]); BB[k * 4 + 3] = Math.max(a[1], b[1]); }
  return (V._segBB = BB);
}
// the distance valleyFrame computes for one segment (same arithmetic)
function segDist(V, k, x, z) {
  const P = V.pts, n = P.length - 1, a = P[k], b = P[k + 1], vx = b[0] - a[0], vz = b[1] - a[1], L2 = vx * vx + vz * vz;
  const t = ((x - a[0]) * vx + (z - a[1]) * vz) / L2, tc = t < 0 ? (k === 0 ? t : 0) : t > 1 ? (k === n - 1 ? t : 1) : t;
  return Math.hypot(x - (a[0] + vx * tc), z - (a[1] + vz * tc));
}
// true when valleyFrame(V, x, z).d is certainly > D: every inner segment's box lies beyond D (an inner segment is
// never nearer than its box) and so do the two end segments (exact, as valleyFrame computes them: they run on
// past the ends)
function valleyFar(V, x, z, D) {
  const n = V.pts.length - 1, BB = segBoxes(V), D2 = (D + 1e-6) * (D + 1e-6);
  for (let k = 1; k < n - 1; k++) {
    const ex = Math.max(0, BB[k * 4] - x, x - BB[k * 4 + 2]), ez = Math.max(0, BB[k * 4 + 1] - z, z - BB[k * 4 + 3]);
    if (ex * ex + ez * ez <= D2) return false;
  }
  return segDist(V, 0, x, z) > D && segDist(V, n - 1, x, z) > D;
}
export const halfWidth = (V, u) => V.w0 * (1.25 - 0.45 * u + 0.18 * Math.sin(u * 7.3 + V.id % 13));
// terraced floor height (reaches of ~step blocks, short risers)
export function floorY(V, u) {
  const y = V.base0 + V.rise * Math.max(0, u), q = (Math.max(0, u) * V.len) / V.step, f = Math.floor(q), fr = q - f;
  const per = V.rise * V.step / V.len;
  return Math.round(V.base0 + per * (f + sstep(0.85, 1, fr))) + 0 * y;
}
export function riverOffset(V, u) { return V.riverSide * halfWidth(V, u) + Math.sin(u * 11 + V.id % 7) * 6; }

// ---------------- 2D shaping (called from WorldGen._base) ----------------
// returns { h, water, zone } or null if (x,z) is outside the valley's influence
export function valleyShape(g, x, z, natural) {
  const V = valleyPlan(g);
  if (!V || x < V.x0 || x > V.x1 || z < V.z0 || z > V.z1) return null;
  // beyond every edge the noise can push and clear of the head mountain the blend weight below is 0: the same null,
  // without the frame or the noise. NB bounds |n2|: 3 corners x 70 x max (0.5 - r^2)^4 * sqrt(2) r = 2.73
  if (V._dOut === undefined) { const NB = 2.8; V._dOut = V.w0 * 1.43 + 0.45 * 26 * NB + V.terr + V.wallRun * (1 + 0.35 * NB) + V.ridgeW * (1 + 0.28 * NB) + V.blend * (1 + 0.35 * NB) + 2; V._pOut = (V.peak.r + 60) * (1.05 + 0.12 * NB) + 2; }
  if (Math.hypot(x - V.peak.x, z - V.peak.z) > V._pOut && valleyFar(V, x, z, V._dOut)) return null;
  const F = valleyFrame(V, x, z), u = F.u;
  // organic edges: every boundary is pushed around by noise (no straight parallel walls)
  const nE = g.nEc.n2(x / 75, z / 75) * 20 + g.nEc.n2(x / 26 + 9, z / 26) * 6, nW = g.nEc.n2(x / 140 - 5, z / 140) * 0.35;
  const hw = halfWidth(V, Math.min(1, Math.max(0, u))) + nE * 0.45;
  const fy = floorY(V, Math.min(1, u));
  const ends = sstep(-0.06, 0.04, u);                        // walls rise just inside the mouth
  const wallTop = fy + V.wallH * ends * (1 - 0.25 * sstep(0.85, 1, u));
  let d = F.d, h, zone = 'out';
  const wallRun = V.wallRun * (1 + nW), ridgeW = V.ridgeW * (1 + nW * 0.8);
  const n1 = Math.sin(x * 0.07 + z * 0.05) * 1.5 + Math.sin(x * 0.023 - z * 0.031) * 3;
  if (d < hw) { h = fy + 0.4 * Math.sin(x * 0.11) * Math.cos(z * 0.13); zone = 'floor'; }
  else if (d < hw + V.terr) { const k = (d - hw) / V.terr; h = fy + Math.floor(k * 3) * 4 + 1; zone = 'terrace'; }
  else if (d < hw + V.terr + wallRun) { const k = (d - hw - V.terr) / wallRun; h = lerp(fy + 12, wallTop + nE * 0.8, Math.pow(k, 0.7)) + n1 * k + Math.floor(k * 5) * 1.5 * (nW + 0.4); zone = 'wall'; }
  else { h = wallTop + nE * 1.2 + n1 * 2; zone = d < hw + V.terr + wallRun + ridgeW ? 'ridge' : 'shoulder'; }
  // the head mountain with its castle plateau
  const pang = Math.atan2(z - V.peak.z, x - V.peak.x), pr = V.peak.r * (0.75 + 0.3 * Math.abs(Math.sin(pang * 2.5 + V.id % 5)) + 0.12 * g.nEc.n2(pang * 3, 1.7)), pd = Math.hypot(x - V.peak.x, z - V.peak.z) * V.peak.r / pr;
  if (pd < V.peak.r) {
    const pk = pd < V.peak.flat ? V.peak.top : lerp(V.peak.top, fy + 10, Math.pow((pd - V.peak.flat) / (V.peak.r - V.peak.flat), 0.8)) + nE * 0.6 * sstep(V.peak.flat, V.peak.flat + 30, pd);
    if (pk > h) { h = pk; zone = pd < V.peak.flat ? 'castle' : 'peak'; }
  }
  // blend back to the natural land beyond the ridges and before the mouth
  const out = hw + V.terr + wallRun + ridgeW;
  let w = 1 - sstep(out, out + V.blend * (1 + nW), d);
  w *= sstep(-0.28, -0.04, u) * (1 - sstep(1.0, 1.12, u));   // closed at the head: only the castle mountain stands beyond
  if (pd < V.peak.r + 60) w = Math.max(w, 1 - sstep(V.peak.r, V.peak.r + 60, pd));
  if (w <= 0) return null;
  // the river: stepped reaches, 1 deep, held by weirs between reaches
  let water = -1;
  if (zone === 'floor' && u > 0 && u < 0.97) {
    const ro = riverOffset(V, u), dr = Math.abs(F.s * F.d - ro);
    const q = (u * V.len) / V.step, fr = q - Math.floor(q);
    if (dr < 2.2 && fr < 0.83) { water = fy; h = fy - 1.5; zone = 'river'; }
  }
  return { h: lerp(natural, h, w), water: w > 0.98 ? water : -1, zone: w > 0.5 ? zone : 'out', u, side: F.s, d: F.d, w };
}

// ---------------- the composed scene (slots for structgen / empires) ----------------
export function valleyScene(g, ELEMENTS, LORE) {
  const V = valleyPlan(g);
  if (!V) return null;
  if (V.scene) return V.scene;
  let story = null;
  try { story = LORE.storyFor ? LORE.storyFor('castle', V.id, { ruined: true, wear: 0.12 }) : null; } catch (e) { story = null; }
  const sc = { id: V.id, template: 'guarded_valley', theme: { theme: 'guarded_valley', people: 'bell_thrones', era: 'sundering' }, story, elements: [], x: V.pts[0][0], z: V.pts[0][1] };
  const at = (u, off) => { const F = pointAt(V, u); return [Math.round(F.x - F.tz * off), Math.round(F.z + F.tx * off)]; };
  const add = (name, x, z, extra = {}) => {
    const def = ELEMENTS[name]; if (!def) return null;
    const el = Object.assign({ name, def, kind: def.kind, renderer: def.renderer, x, z, y: g.col(x, z).h, r: def.r, belt: def.belt, edge: def.edge, id: (hash3(V.id, sc.elements.length, 11, g.seed) * 2147483647) | 0, scene: V.id }, extra);
    if (story && story.inscriptions.length) el.inscription = story.inscriptions[sc.elements.length % story.inscriptions.length];
    sc.elements.push(el); return el;
  };
  // (7) the dark castle on the head plateau, facing down the valley
  add('castle_ruin', Math.round(V.peak.x), Math.round(V.peak.z), { facing: V.dir + Math.PI, role: 'castle', dark: true });
  // (3) ruins along the river
  const hw1 = halfWidth(V, 0.2), hw2 = halfWidth(V, 0.4);
  { const [x, z] = at(0.2, -Math.sign(V.riverSide || 1) * hw1 * 0.5); add('burned_village', x, z, { role: 'village' }); }
  { const [x, z] = at(0.42, Math.sign(V.riverSide || 1) * hw2 * 0.55); add('hermitage', x, z, { role: 'farmstead' }); }
  // (6) the dark forest holds an outpost and a war camp (empires builder adopts them: allowNearSpawn)
  const fu = V.forestFrom;
  { const [x, z] = at(fu + 0.1, halfWidth(V, fu + 0.1) * 0.35); add('pillager_outpost', x, z, { role: 'outpost', allowNearSpawn: true }); }
  { const [x, z] = at(fu + 0.24, -halfWidth(V, fu + 0.24) * 0.4); add('war_camp', x, z, { role: 'war_camp', allowNearSpawn: true }); }
  let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9;
  for (const e of sc.elements) { const R = e.r + e.belt + 2; x0 = Math.min(x0, e.x - R); z0 = Math.min(z0, e.z - R); x1 = Math.max(x1, e.x + R); z1 = Math.max(z1, e.z + R); }
  Object.assign(sc, { x0, z0, x1, z1, valley: V });
  V.scene = sc;
  return sc;
}
export function pointAt(V, u) {
  const t = Math.max(0, Math.min(1, u)) * V.len;
  let k = 0; while (k < V.cum.length - 2 && V.cum[k + 1] < t) k++;
  const a = V.pts[k], b = V.pts[k + 1], L = V.cum[k + 1] - V.cum[k], f = (t - V.cum[k]) / L;
  return { x: a[0] + (b[0] - a[0]) * f, z: a[1] + (b[1] - a[1]) * f, tx: (b[0] - a[0]) / L, tz: (b[1] - a[1]) / L };
}

// huge cave mouths in the valley walls (fed to the cave system as mouth tunnels)
export function valleyCaveMouths(g) {
  const V = valleyPlan(g);
  if (!V) return [];
  if (V.mouths) return V.mouths;
  const r = mulberry((hash3(V.id, 9, 1, g.seed) * 4294967296) >>> 0), out = [];
  for (const [u, side] of [[0.3, 1], [0.52, -1], [0.74, 1]]) {
    const P = pointAt(V, u), hw = halfWidth(V, u), off = (hw + V.terr + 2) * side;
    const x = P.x - P.tz * off, z = P.z + P.tx * off, y = floorY(V, u) + 2;
    const inx = -P.tz * side, inz = P.tx * side, len = 140 + r() * 80;
    out.push({ ent: [x - inx * 4, y, z - inz * 4], end: [x + inx * len, y - len * 0.45, z + inz * len], r0: 9 + r() * 4, id: (hash3(V.id, Math.round(u * 100), side, g.seed) * 2147483647) | 0 });
  }
  V.mouths = out;
  return out;
}

// ---------------- drawing the valley's own builds into one base column ----------------
// walls and gatehouse, ridge remnants, field walls, weirs and a ruined mill, bridges, shrines, graves and siege
// debris at the wall, the mine adit, the road up the valley and the switchback path to the castle
export function valleyPass(g, d, cx, cz, cols) {
  const V = valleyPlan(g);
  const ox = cx * 16, oz = cz * 16;
  if (!V || ox + 15 < V.x0 || ox > V.x1 || oz + 15 < V.z0 || oz > V.z1) return;
  const I = (lx, y, lz) => lx + (lz << 4) + (y << 8);
  const put = (lx, y, lz, b) => { if (y > 0 && y < 384 && b !== undefined) d[I(lx, y, lz)] = b; };
  const seed = g.seed, broken = 0.25 + V.wallState * 0.4;   // how much of the wall has fallen
  const stone = (x, y, z) => { const h = hash3(x, y, z, seed + 92001); return h < 0.3 ? B.mossy_stone_bricks : h < 0.55 ? B.cracked_stone_bricks : h < 0.7 ? B.mossy_cobblestone : B.stone_bricks; };
  for (let lz = 0; lz < 16; lz++) for (let lx = 0; lx < 16; lx++) {
    const x = ox + lx, z = oz + lz, c = cols[lx + lz * 16], h = c.h;
    const F = valleyFrame(V, x, z), u = F.u, hw = halfWidth(V, Math.max(0, Math.min(1, u)));
    const along = u * V.len, sd = F.s * F.d;   // distance along the valley, signed distance across
    // (2) the defensive wall across the mouth: 3 thick at along 25..28, from wall to wall and on along the ridges
    const wallA = 26;
    if (Math.abs(along - wallA) < 1.6 && F.d < hw + V.terr + V.wallRun + V.ridgeW) {
      const gate = Math.abs(sd - riverOffset(V, 0.02)) > 6 && Math.abs(sd) < 5;      // gate passage over the road
      const seg = Math.floor((sd + 400) / 9), fallen = hash3(seg, 1, V.id, seed) < broken;
      const tall = fallen ? 1 + Math.floor(hash3(x, 2, z, seed) * 3) : 9 + Math.floor(hash3(seg, 3, V.id, seed) * 3);
      if (!gate) for (let k = 0; k <= tall; k++) put(lx, h + k, lz, stone(x, h + k, z));
      if (!gate && !fallen && (x + z) % 2 === 0) put(lx, h + tall + 1, lz, stone(x, h + tall + 1, z));   // crenels
      continue;
    }
    // towers along the wall (every 34 across) and the gatehouse pair
    for (const tc of [-6, 6, -40, 40, -74, 74, -108, 108]) {
      if (Math.abs(along - wallA) > 4.5) break;
      const dx = Math.abs(sd - tc), dz = Math.abs(along - wallA);
      if (dx <= 3.5 && dz <= 3.5) {
        const shell = dx > 2.5 || dz > 2.5, tidx = tc + 200, ruined = hash3(tidx, 4, V.id, seed) < broken * 0.8;
        const top = (Math.abs(tc) === 6 ? 16 : 13) - (ruined ? 6 + Math.floor(hash3(x, 5, z, seed) * 5) : 0);
        for (let k = 0; k <= top; k++) put(lx, h + k, lz, shell ? stone(x, h + k, z) : (k === 0 || k % 6 === 0 ? B.oak_planks : 0));
        if (!ruined && shell && (Math.round(dx) + Math.round(dz)) % 2 === 0) put(lx, h + top + 1, lz, stone(x, h + top + 1, z));
        if (Math.abs(tc) === 6 && !shell && dz < 1) put(lx, h + 1, lz, B.old_lantern);
      }
    }
    // outside the wall: graves and siege debris
    if (along < wallA - 4 && along > -90 && F.d < hw + 10) {
      const r = hash3(x, 21, z, seed);
      if (along > -40 && along < 8 && Math.abs(sd) > 10 && r < 0.05 && Math.floor(along) % 3 === 0) { put(lx, h + 1, lz, B.stone_slab); continue; }   // rows of graves before the wall
      if (r > 0.993) { put(lx, h + 1, lz, B.oak_fence); put(lx, h + 2, lz, B.oak_fence); continue; }   // broken pikes
      if (r > 0.988) { put(lx, h + 1, lz, B.ancient_bone_block); continue; }
      if (r > 0.983) { put(lx, h + 1, lz, B.oak_planks); continue; }   // wrecked siege engines
    }
    // ridgeline wall remnants along both ridges
    const ridgeD = hw + V.terr + V.wallRun + V.ridgeW * 0.35;
    if (u > 0.02 && u < 0.6 && Math.abs(F.d - ridgeD) < 1.3 && hash3(Math.floor(along / 11), F.s, V.id, seed) > 0.35) {
      const k0 = 1 + Math.floor(hash3(x, 6, z, seed) * 4); for (let k = 0; k <= k0; k++) put(lx, h + k, lz, stone(x, h + k, z)); continue;
    }
    if (u < 0 || u > 1.02) continue;
    // (3) the floor
    if (F.d < hw) {
      const ro = riverOffset(V, u), dr = Math.abs(sd - ro), q = along / V.step, fr = q - Math.floor(q), reach = Math.floor(q);
      // weirs between river reaches; one of them carries a ruined mill
      if (dr < 3.5 && fr >= 0.83 && fr < 0.9) { put(lx, h, lz, B.cobblestone); if (dr < 2.2) put(lx, h + 1, lz, B.mossy_cobblestone); }
      if (reach === 3 && fr > 0.83 && fr < 0.97 && sd - ro > 3 && sd - ro < 10) {
        const ex = sd - ro - 6.5, ez = (fr - 0.9) * V.step;
        if (Math.abs(ex) < 3.5 && Math.abs(ez) < 3.5) { const e = Math.abs(ex) > 2.5 || Math.abs(ez) > 2.5; const top = e ? 2 + Math.floor(hash3(x, 8, z, seed) * 4) : 0; for (let k = 1; k <= top; k++) put(lx, h + k, lz, k > 2 ? B.oak_planks : stone(x, h + k, z)); }
      }
      // the ancient road up the valley (beside the river), bridges where it crosses
      const roadO = ro + (V.riverSide > 0 ? -12 : 12) * (u < 0.5 ? 1 : -1) * (Math.abs(sd) < hw ? 1 : 0);
      const roadD = Math.abs(sd - roadO);
      if (roadD < 2.2 && c.water < 0) { const rr = hash3(x, 9, z, seed); put(lx, h, lz, rr < 0.5 ? B.cobblestone : rr < 0.75 ? B.gravel : B.mossy_cobblestone); c.road = true; c.top = d[I(lx, h, lz)]; c.fv = null; }
      if (dr < 3 && Math.abs(along - Math.round(along / 180) * 180) < 2 && along > 60) { const deck = Math.max(h, (c.water >= 0 ? c.water : h)) + 2; put(lx, deck, lz, Math.abs(along - Math.round(along / 180) * 180) > 1.3 ? (B.stone_slab) : B.stone_bricks); c.road = true; }
      // field walls in the open floor (lower valley), low and broken
      if (u < V.forestFrom - 0.04 && dr > 5 && roadD > 3) {
        const gx = ((along % 34) + 34) % 34, gz = ((sd + 400) % 26 + 26) % 26;
        if ((gx < 1 || gz < 1) && hash3(Math.floor(along / 34), Math.floor((sd + 400) / 26), V.id, seed) < 0.7 && hash3(x, 10, z, seed) < 0.8 && c.water < 0) put(lx, h + 1, lz, hash3(x, 11, z, seed) < 0.5 ? B.mossy_cobblestone : B.cobblestone);
      }
      // wayside shrines every ~220 along the road
      if (roadD > 3 && roadD < 4 && Math.abs(along % 220 - 110) < 0.6) { put(lx, h + 1, lz, B.stone_bricks); put(lx, h + 2, lz, B.mossy_stone_bricks); put(lx, h + 3, lz, B.old_lantern); }
      // faint glow and mist markers in the dark forest
      if (u > V.forestFrom && hash3(x, 12, z, seed) < 0.01 && c.water < 0) put(lx, h + 1, lz, B.pale_glowcap ?? B.glowcap);
      continue;
    }
    // (5) the mine adit in the left wall at u 0.62: a timber-framed square tunnel, rails, carts, a tailings heap
    const mineU = 0.62, mA = mineU * V.len, wallIn = hw + V.terr;
    if (F.s < 0 && Math.abs(along - mA) < 3 && F.d >= wallIn - 14 && F.d < wallIn + 45) {
      const fy = floorY(V, mineU) + 1, a = along - mA;
      if (F.d < wallIn) {   // tailings heap and a cart outside
        if (Math.abs(a) < 2.5 && F.d > wallIn - 10) { const ht = Math.round((F.d - (wallIn - 10)) / 3); for (let k = 0; k <= ht; k++) put(lx, Math.max(h, fy - 1) + k, lz, B.gravel); }
        continue;
      }
      for (let k = 0; k < 5; k++) put(lx, fy + k, lz, 0);
      const frame = Math.round(F.d) % 4 === 0;
      if (Math.abs(a) > 1.8) { for (let k = 0; k < 5; k++) put(lx, fy + k, lz, frame ? B.oak_log : 0); }
      else { put(lx, fy - 1, lz, B.oak_planks); put(lx, fy, lz, Math.abs(a) < 0.6 ? (B.mine_track ?? 0) : 0); if (frame) put(lx, fy + 4, lz, B.oak_planks); }
      if (Math.round(F.d) === Math.round(wallIn + 6) && Math.abs(a) < 0.6) put(lx, fy, lz, B.barrel ?? B.oak_planks);
      continue;
    }
    // (7) the switchback path up the head mountain to the castle gate
    const pd = Math.hypot(x - V.peak.x, z - V.peak.z);
    if (pd < V.peak.r && pd > V.peak.flat - 4) {
      const ang = Math.atan2(z - V.peak.z, x - V.peak.x), turns = 3, k = (pd - V.peak.flat) / (V.peak.r - V.peak.flat);
      const target = ((k * turns) % 1) * Math.PI * 2 + V.dir + Math.PI;            // a spiral-like switchback line
      let da = ((ang - target) % (2 * Math.PI) + 3 * Math.PI) % (2 * Math.PI) - Math.PI;
      if (Math.abs(da) * pd < 2.2) { put(lx, h, lz, hash3(x, 13, z, seed) < 0.6 ? B.cobblestone : B.gravel); c.road = true; c.top = d[I(lx, h, lz)]; c.fv = null; }
    }
  }
}
