// Gothic castles (Leif 2026-11-29: "dark fantasy landscape and castles, sharp towers, green leaves, the dark fantasy look of
// trees, deep colours, dark green"; "make the game look like these screenshots: sharp spire roofs and dark catholic vibe";
// docs/art/reference/01..06). The pieces castle.js builds a cathedral-gothic castle from:
//   spire        a tall narrow tower (3 or 5 wide) with tall pointed windows (warm lit glass where someone lives), string
//                courses, corner pinnacles and a needle roof of slate ending in an iron spike (a banner on the tallest)
//   pinnacle     a 1-wide stone shaft with a spike: on parapets, buttresses and roof corners (the crown of spikes)
//   flyers       flying buttresses: free piers with pinnacles beside a keep, stepped arms leaning up to its wall
//   roseWindow   a round window of stained glass in a vertical wall (the gate face of the keep, the chapel gable)
//   crag         the sheer rock the castle crowns: a jagged cliff round the wards, striated dark stone, moss on the
//                ledges, a talus flare at its foot (the ward floor sits on top; levelSite then only levels it)
//   ramp         the approach: a narrow arched causeway of worn flagstone that leaves the gate and descends round the crag
//                face between stone balustrades on capped posts (ref 07), crowned finials or lanterns on the piers
//   needleRock   a lone rock needle with a watch spire on it, out on the outlying ground
//   pines        tall dark conifers (or dead gnarled trees round a dark castle) round the crag foot
// Every piece is a pure function of position (plan ops), so chunk sections and the far 1:1 renderer see the same blocks.
import { BY_NAME as B } from '../blocks.js';
import { H, DIRS, box } from './core.js';

const b = (n, f) => (B[n] !== undefined ? B[n] : f);
// the gothic material set over a castle palette: slate roofs, dark rock, warm window glass
export function gothicMats(P, lit) {
  return {
    roof: b('slate_tiles', P.R.full), rstair: B.slate_stairs_0 ?? P.R.stair,
    glass: lit ? b('yellow_stained_glass', P.glass) : b('black_stained_glass', P.glass),
    glass2: lit ? b('orange_stained_glass', P.glass) : b('gray_stained_glass', P.glass),
    light: lit ? b('old_lantern', 0) : 0,
    spike: b('iron_bars', P.W.fence), wall: P.S.wall ?? P.W.fence,
    rock: [b('stone', 1), b('andesite', 1), b('gloomrock', 1), b('tuff', 1), b('cobblestone', 4)],
    moss: b('moss_block', B.mossy_cobblestone), mossy: B.mossy_cobblestone,
  };
}

// a 1-wide pinnacle from y (first block) up h blocks, a spike on top
export function pinnacle(c, x, y, z, h, P, M, keep = () => true) {
  for (let q = 0; q < h; q++) if (keep(x, y + q, z)) c.set(x, y + q, z, q === 0 ? P.trim(x, y + q, z) : q === h - 1 ? M.wall : P.stone(x, y + q, z));
  if (keep(x, y + h, z)) c.set(x, y + h, z, M.spike);
}

// a spire: { cx, cz, y (floor), h (body height), r (1 or 2), P, M, lit, banner, seed, roofH, broken (0..1), footing }
// returns its top (y of the spike tip)
export function spire(plan, s) {
  const { cx, cz, y, h, r, P, M } = s, top = y + h, seed = s.seed | 0;
  const rh = s.roofH || (r >= 2 ? 16 : 10), cut = s.broken ? Math.round(rh * (1 - s.broken)) : rh + 9;   // a broken needle stops at cut
  const R0 = r + 1;
  // body: a hollow square shaft, footing to the ground, string courses, tall pointed windows on each face
  plan.op(cx - R0, y - 40, cz - R0, cx + R0, top, cz + R0, c => c.cols(cx - R0, cz - R0, cx + R0, cz + R0, (x, z) => {
    const dx = x - cx, dz = z - cz, ax = Math.abs(dx), az = Math.abs(dz), m = Math.max(ax, az);
    if (m > r) {
      // a battered plinth one wider for the first two courses (r >= 2)
      if (r >= 2 && m === R0 && !(ax === R0 && az === R0)) for (let q = y; q <= y + 1; q++) c.set(x, q, z, q === y + 1 ? P.S.slab : P.rough(x, q, z));
      return;
    }
    if (s.footing !== false) { const g = c.ground(x, z), fd = s.found || P.rough; for (let q = Math.max(g - 1, y - 40); q < y; q++) c.set(x, q, z, fd(x, q, z)); }
    const wall = m === r, corner = ax === r && az === r;
    for (let q = y; q <= top; q++) {
      const k = q - y;
      if (!wall) { c.set(x, q, z, q === y ? P.trim(x, q, z) : (M.light && k % 8 === 4 && dx === 0 && dz === 0) ? M.light : 0); continue; }
      let v = (k % 8 === 0 || q === top) ? P.trim(x, q, z) : corner ? P.trim(x, q, z) : P.stone(x, q, z);
      // windows: the centre column of each face, 3 high every 8 (a 2-high slit on a 3-wide shaft), arched head above
      const face = (ax === r && dz === 0) || (az === r && dx === 0);
      const band = k % 8, winH = r >= 2 ? 3 : 2;
      if (face && k > 2 && q < top - 2 && band >= 2 && band < 2 + winH) v = band === 2 + winH - 1 && r >= 2 ? M.glass2 : M.glass;
      if (face && k > 2 && q < top - 2 && band === 2 + winH) v = P.trim(x, q, z);   // the pointed head over the light
      c.set(x, q, z, v);
    }
  }));
  // the needle: a concave pyramid (flared at the eaves, a needle at the top), slate with stair eaves at every step
  const base = top + 1, rb = r + 1;
  plan.op(cx - rb - 1, base - 1, cz - rb - 1, cx + rb + 1, base + rh + 4, cz + rb + 1, c => {
    for (let k = 0; k <= rh && k <= cut; k++) {
      const t = k / (rh + 1), q = Math.max(0, Math.round(rb * Math.pow(1 - t, 1.8))), yy = base + k;
      const nq = Math.max(0, Math.round(rb * Math.pow(1 - (k + 1) / (rh + 1), 1.8)));
      for (let dz = -q; dz <= q; dz++) for (let dx = -q; dx <= q; dx++) {
        const ax = Math.abs(dx), az = Math.abs(dz), m = Math.max(ax, az);
        if (m < q - 1 && q > 1) continue;   // hollow
        if (k === 0 && ax === rb && az === rb && rb >= 2) continue;   // eave corners: pinnacles go there
        let v = M.roof;
        if (m === q && q > nq && q > 0 && ax !== az) v = M.rstair + (ax > az ? (dx < 0 ? 0 : 1) : (dz < 0 ? 2 : 3));
        c.set(cx + dx, yy, cz + dz, v);
      }
    }
    if (cut >= rh) {
      c.set(cx, base + rh + 1, cz, M.spike); c.set(cx, base + rh + 2, cz, M.spike);
      if (s.banner) { c.set(cx, base + rh + 3, cz, M.spike); c.set(cx + 1, base + rh + 3, cz, s.banner); c.set(cx + 1, base + rh + 2, cz, s.banner); }
    }
    // corner pinnacles round the eaves
    if (r >= 1) for (const [a, d] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      const px = cx + a * rb, pz = cz + d * rb;
      if (r >= 2) pinnacle(c, px, base - 1, pz, 4, P, M);
      else { c.set(px, base - 1, pz, P.trim(px, base - 1, pz)); c.set(px, base, pz, M.spike); }
    }
  });
  // corbels carrying the eave corners of a slim shaft
  if (r >= 1) plan.op(cx - rb, top - 1, cz - rb, cx + rb, top, cz + rb, c => {
    for (const [a, d] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { const px = cx + a * rb, pz = cz + d * rb; c.set(px, top, pz, P.trim(px, top, pz)); c.set(px, top - 1, pz, P.S.wall ?? P.trim(px, top - 1, pz)); }
    for (let dx = -rb; dx <= rb; dx++) for (let dz = -rb; dz <= rb; dz++) if (Math.max(Math.abs(dx), Math.abs(dz)) === rb && (Math.abs(dx) !== rb || Math.abs(dz) !== rb)) c.set(cx + dx, top, cz + dz, P.S.slab);
  });
  plan.piece(box(cx - rb, y, cz - rb, cx + rb, base + rh + 3, cz + rb), 'spire');
  return base + rh + 2;
}

// a round window of stained glass in the wall plane x = const (axisX false) or z = const (axisX true), centre (x, y, z), radius rr
export function roseWindow(plan, x, y, z, axisX, rr, P, lit) {
  const cols = lit ? [b('red_stained_glass', 0), b('orange_stained_glass', 0), b('yellow_stained_glass', 0), b('purple_stained_glass', 0)] : [b('black_stained_glass', 0), b('gray_stained_glass', 0), b('purple_stained_glass', 0), b('black_stained_glass', 0)];
  plan.op(axisX ? x - rr - 1 : x, y - rr - 1, axisX ? z : z - rr - 1, axisX ? x + rr + 1 : x, y + rr + 1, axisX ? z : z + rr + 1, c => {
    for (let a = -rr - 1; a <= rr + 1; a++) for (let q = -rr - 1; q <= rr + 1; q++) {
      const d = Math.hypot(a, q), wx = axisX ? x + a : x, wz = axisX ? z : z + a;
      if (d > rr + 0.9) continue;
      let v;
      if (d > rr - 0.1) v = P.trim(wx, y + q, wz);                                  // the tracery ring
      else if (d < 0.6) v = cols[2];                                                // the eye
      else { const ang = Math.atan2(q, a), petal = Math.floor((ang + Math.PI) / (Math.PI / 4)) & 1; v = d < rr * 0.55 ? cols[petal ? 0 : 3] : (Math.abs(a) === 0 || Math.abs(q) === 0) ? P.trim(wx, y + q, wz) : cols[petal ? 1 : 0]; }
      if (v) c.set(wx, y + q, wz, v);
    }
  });
}

// flying buttresses along both long sides of a box (x0..x1, z0..z1) from ward floor y to wall top: free piers `off` out,
// every `every` along, each crowned by a pinnacle, an arm of stairs leaning from the pier up to the wall
export function flyers(plan, k) {
  const { x0, z0, x1, z1, y, top, P, M, alongX } = k, off = k.off ?? 4, every = k.every ?? 5;
  const piers = [];
  const a0 = alongX ? x0 : z0, a1 = alongX ? x1 : z1;
  for (let a = a0 + 2; a <= a1 - 2; a += every) for (const side of [-1, 1]) {
    const wallLine = alongX ? (side < 0 ? z0 : z1) : (side < 0 ? x0 : x1), pl = wallLine + side * off;
    if (k.skip && k.skip(alongX ? a : pl, alongX ? pl : a)) continue;   // not through a tower that stands there
    piers.push({ x: alongX ? a : pl, z: alongX ? pl : a, side, wallLine });
  }
  const ph = Math.max(6, top - y - 4);
  plan.op(Math.min(x0, x1) - off - 1, y - 40, Math.min(z0, z1) - off - 1, Math.max(x0, x1) + off + 1, top + 6, Math.max(z0, z1) + off + 1, c => {
    for (const p of piers) {
      const g = c.ground(p.x, p.z);
      for (let q = Math.max(g - 1, y - 40); q < y + ph; q++) c.set(p.x, q, p.z, q < y ? (k.found || P.rough)(p.x, q, p.z) : P.stone(p.x, q, p.z));
      pinnacle(c, p.x, y + ph, p.z, 3, P, M);
      // the arm: from the pier's head up to the wall, one up per step, stairs rising toward the wall, a stone under each
      for (let s = 1; s < off; s++) {
        const ax = alongX ? p.x : p.x - p.side * s, az = alongX ? p.z - p.side * s : p.z, q = y + ph - 2 + s;
        const dir = alongX ? (p.side > 0 ? 3 : 2) : (p.side > 0 ? 1 : 0);   // high side toward the wall
        c.set(ax, q, az, P.S.stair + dir); c.set(ax, q - 1, az, P.stone(ax, q - 1, az));
      }
    }
  });
  return piers;
}

// one voxel of crag rock: vertical streaks of grey stone, andesite, dark gloomrock, a little tuff and moss
export function cragRock(M, x, q, z, seed) {
  const s = H(x >> 1, q >> 3, z >> 1, seed + 7);
  return s < 0.42 ? M.rock[0] : s < 0.64 ? M.rock[1] : s < 0.86 ? M.rock[2] : s < 0.95 ? M.rock[3] : M.mossy;
}
// the crag: rock from the natural ground up to y under a noisy outline round the rectangle (x0..x1, z0..z1) padded `pad`,
// sheer to within a few blocks of the foot, then a talus flare. Layer 0 (terrain), before the wards are levelled.
export function crag(plan, o) {
  const { x0, z0, x1, z1, y, pad, M, seed } = o, flare = o.flare ?? 10;
  const surf = o.surf ?? B.grass;
  const R = pad + 6 + flare;
  plan.op(x0 - R, y - 90, z0 - R, x1 + R, y + 2, z1 + R, c => c.cols(x0 - R, z0 - R, x1 + R, z1 + R, (x, z) => {
    if (c.wet(x, z)) return;
    const d = Math.max(x0 - x, x - x1, z0 - z, z - z1);   // < 0 inside the ward rectangle
    const g = c.ground(x, z);
    if (g >= y) return;
    // the cliff edge: pad plus a jagged offset (coherent over ~6 blocks, with single-block teeth)
    const e = pad + Math.floor(H(x >> 2, 3, z >> 2, seed) * 4) + (H(x, 4, z, seed) < 0.25 ? 1 : 0);
    let topY;
    if (d <= e) topY = d > e - 2 && H(x, 5, z, seed) < 0.4 ? y - 1 : y;                        // the brink (a broken lip)
    else {
      // below the brink the face falls sheer: the further out, the lower it reaches (a few blocks of overhang-free stepping)
      const out = d - e, drop = out * (5 + H(x >> 1, 6, z >> 1, seed) * 6);
      topY = Math.round(y - drop);
      if (topY <= g) {
        // talus: a low flare of boulders over the foot
        const foot = Math.round((y - g) * 0.12 + 2 - (out - (y - g) / 8) * 1.2);
        if (foot <= 0 || out > flare) return;
        topY = g + Math.min(foot, 6);
      }
    }
    const lo = Math.max(g + 1, y - 90);
    for (let q = lo; q <= topY; q++) {
      // striated: vertical streaks of grey stone, andesite, dark gloomrock; mossy where the face is high and damp
      const m = q === topY && d > e ? (H(x, q, z, seed + 9) < 0.55 ? M.moss : M.mossy) : null;
      c.set(x, q, z, m ?? cragRock(M, x, q, z, seed));
    }
    if (d > -1 && d <= e && topY === y) c.set(x, y, z, H(x, 8, z, seed) < 0.7 ? surf : M.mossy);   // turf on the brink
  }), 0);
  return R;
}

// the approach ramp: from the gate (gx, gz) on the outer wall line, out to a path that runs round the rectangle (x0..x1,
// z0..z1) expanded by `off`, descending one block per two, till it meets the ground. Deck 3 wide on pointed arches, a
// parapet on the outer side, lanterns where it is lived in. Returns the deck points [[x, z, deckY], ...].
export function ramp(plan, o) {
  const { x0, z0, x1, z1, y, off, gateDir, gate, P, M, living, T, turn } = o;
  const X0 = x0 - off, X1 = x1 + off, Z0 = z0 - off, Z1 = z1 + off;
  const pts = [];
  // leg 1: straight out of the gate to the ramp line, level
  const [gdx, gdz] = DIRS[gateDir];
  let x = gateDir < 2 ? (gateDir === 0 ? x1 + 2 : x0 - 2) : gate, z = gateDir < 2 ? gate : (gateDir === 2 ? z1 + 2 : z0 - 2);
  while (x >= X0 && x <= X1 && z >= Z0 && z <= Z1) { pts.push([x, z, y]); x += gdx; z += gdz; }
  x -= gdx; z -= gdz;
  // round the rectangle: first perpendicular to the gate (the turn side), then along each edge, turning inward at corners
  const inR = (a, c2) => a >= X0 && a <= X1 && c2 >= Z0 && c2 <= Z1;
  let dir = gateDir < 2 ? (turn > 0 ? 2 : 3) : (turn > 0 ? 0 : 1), deck = y, step = 0;
  const maxN = 2 * (X1 - X0 + Z1 - Z0);
  for (let n = 0; n < maxN; n++) {
    let [dx, dz] = DIRS[dir];
    if (!inR(x + dx, z + dz)) {
      const cand = dir < 2 ? [2, 3] : [0, 1], nd = cand.find(d2 => inR(x + DIRS[d2][0], z + DIRS[d2][1]));
      if (nd === undefined) break;
      dir = nd; [dx, dz] = DIRS[dir];
    }
    x += dx; z += dz; step++;
    if (step > 3 && step % 2 === 0) deck--;
    pts.push([x, z, deck, dir]);
    if (deck <= T.ground(x, z) + 1) break;
  }
  if (pts.length < 2) return pts;
  let mx0 = 1e9, mx1 = -1e9, mz0 = 1e9, mz1 = -1e9; for (const [px, pz] of pts) { mx0 = Math.min(mx0, px); mx1 = Math.max(mx1, px); mz0 = Math.min(mz0, pz); mz1 = Math.max(mz1, pz); }
  // the deck: worn flagstone with a little of the castle's stone (ref 07); balustrades on posts along the parapet
  const flag = B.flagstone ?? B.cobblestone, lane = [flag, flag, P.S.main[0]];
  plan.op(mx0 - 2, y - 90, mz0 - 2, mx1 + 2, y + 4, mz1 + 2, c => {
    pts.forEach(([px, pz, py, dir], i) => {
      const prev = pts[i - 1], fwd = dir ?? gateDir;
      const [fx, fz] = DIRS[fwd], sx = fz !== 0 ? 1 : 0, sz = fx !== 0 ? 1 : 0;      // across the deck
      for (let w = -1; w <= 1; w++) {
        const qx = px + sx * w, qz = pz + sz * w, g = c.ground(qx, qz);
        // pointed arches between piers every 6: solid near a pier, the soffit rising to the crown
        const j = i % 6, dj = Math.min(j, 6 - j), depth = [0, 4, 2, 1][dj];
        const lo = j === 0 ? g + 1 : Math.max(g + 1, py - depth);
        for (let q = lo; q < py; q++) c.set(qx, q, qz, j === 0 ? P.rough(qx, q, qz) : P.stone(qx, q, qz));
        c.set(qx, py, qz, lane[Math.floor(H(qx, py, qz, P.seed + 61) * 3)] ?? B.cobblestone);
        for (let q = py + 1; q <= py + 3; q++) c.set(qx, q, qz, 0);
        if (prev && prev[2] > py) c.set(qx, py + 1, qz, P.S.rstair + (fwd ^ 1));    // a step up toward the gate
      }
      // parapets both sides (open at the gate end), pinnacle posts on the piers, lanterns where it is lived in
      if (i > 2) for (const w of [-2, 2]) {
        const qx = px + sx * w, qz = pz + sz * w;
        const g = c.ground(qx, qz);
        if (g >= py) continue;
        for (let q = Math.max(g + 1, py - 2); q <= py; q++) c.set(qx, q, qz, P.stone(qx, q, qz));
        c.set(qx, py + 1, qz, i % 6 === 0 ? (B.balustrade_post ?? M.wall) : (B.stone_balustrade ?? M.wall));
        if (i % 6 === 0) { c.set(qx, py + 2, qz, living ? (P.lantern ?? 0) : i % 12 === 0 ? (B.crowned_finial ?? M.spike) : M.spike); }
      }
    });
  });
  return pts;
}

// a lone rock needle with a watch spire: rock of radius rr from the ground up rh, the spire on top
export function needleRock(plan, o) {
  const { x, z, rr, rh, P, M, seed, T } = o, g = T.ground(x, z), top = g + rh;
  plan.op(x - rr - 3, g - 20, z - rr - 3, x + rr + 3, top, z + rr + 3, c => c.cols(x - rr - 3, z - rr - 3, x + rr + 3, z + rr + 3, (a, b2) => {
    const gg = c.ground(a, b2), d = Math.hypot(a - x, b2 - z), wob = H(a >> 1, 2, b2 >> 1, seed) * 1.6;
    for (let q = gg + 1; q <= top; q++) {
      const rad = rr + wob + Math.max(0, (g + 4 - q)) * 0.6 - (q > top - 2 ? 0.6 : 0);   // a flared foot
      if (d > rad) continue;
      const s = H(a >> 1, q >> 3, b2 >> 1, seed + 3);
      c.set(a, q, b2, q === top && H(a, q, b2, seed) < 0.6 ? M.moss : s < 0.5 ? M.rock[0] : s < 0.8 ? M.rock[2] : M.rock[1]);
    }
  }), 0);
  const t = spire(plan, { cx: x, cz: z, y: top + 1, h: o.h, r: 1, P, M, lit: o.lit, banner: o.banner, seed, roofH: 9, footing: true });
  return { top, tip: t };
}

// tall dark conifers (or dead gnarled trees for the dark ones) at the given points
export function pines(plan, list, o) {
  const dead = !!o.dead, log = dead ? b('duskwood_log', B.oak_log) : b('pine_log', B.oak_log), leaf = b('pine_leaves', B.oak_leaves);
  for (const [x, z, h, s] of list) {
    plan.op(x - 4, -64, z - 4, x + 4, 400, z + 4, c => {
      const g = c.ground(x, z);
      if (c.wet(x, z)) return;
      const ug = c.get(x, g + 1, z); if (ug > 0 && ug !== B.tall_grass && ug !== B.wood_fern) return;   // something is already here
      if (dead) {
        for (let q = 1; q <= h; q++) c.set(x, g + q, z, log);
        // crooked bare limbs reaching out and up
        for (let k = 0; k < 4; k++) {
          const a = H(x, k, z, s) * 6.283, L = 2 + Math.floor(H(x, k + 5, z, s) * 3), y0 = g + Math.round(h * (0.45 + 0.13 * k));
          for (let t = 1; t <= L; t++) c.soft(x + Math.round(Math.cos(a) * t), y0 + (t >> 1), z + Math.round(Math.sin(a) * t), log);
        }
        if (H(x, 9, z, s) < 0.4) c.soft(x + 1, g + 1, z, b('bone_pile', 0));
        return;
      }
      for (let q = 1; q <= h; q++) c.set(x, g + q, z, log);
      // tiers of a spruce: wide at the foot of the crown, a narrow point above the trunk top
      const crown0 = g + Math.max(2, Math.round(h * 0.25));
      for (let q = crown0; q <= g + h + 2; q++) {
        const t = (q - crown0) / (g + h + 2 - crown0), rad = (1 - t) * (h > 11 ? 3.2 : 2.4) * (((q - crown0) & 1) ? 0.75 : 1);
        const R = Math.ceil(rad);
        for (let dx = -R; dx <= R; dx++) for (let dz = -R; dz <= R; dz++) {
          if (dx === 0 && dz === 0 && q <= g + h) continue;
          if (dx * dx + dz * dz > rad * rad + 0.3) continue;
          c.soft(x + dx, q, z + dz, leaf);
        }
      }
      c.soft(x, g + h + 3, z, leaf);
    }, 2);
  }
}
