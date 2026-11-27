// Dungeons: room-and-corridor layouts. A BSP split of the dungeon's area gives rooms of varied size; the
// BSP tree connects them (always connected), then extra edges between near rooms add loops so there is
// more than one way round. Rooms get roles by graph distance from the entrance (guard room near the
// stair, cells, crypt, store, a trap corridor, a spawner cage, the treasure room farthest away), and the
// story adds the ritual chamber, the flooded hall or the collapsed passage.
import { BY_NAME as B } from '../blocks.js';
import { Plan, Rand, H, box } from './core.js';
import { makePalette, Decay } from './palette.js';
import { storyFor } from './story.js';
import { furnish } from './interior.js';
import { levelSite } from './arch.js';
import { under } from './below.js';

// BSP: split rect until leaves are small; returns { leaves, edges (tree) }
export function bsp(rng, x0, z0, x1, z1, minLeaf = 9, maxLeaf = 18) {
  const leaves = [], edges = [];
  const rec = (r) => {
    const w = r.x1 - r.x0 + 1, d = r.z1 - r.z0 + 1;
    const canX = w >= minLeaf * 2, canZ = d >= minLeaf * 2;
    if ((!canX && !canZ) || (w <= maxLeaf && d <= maxLeaf && rng.chance(0.35))) { r.id = leaves.length; leaves.push(r); return r.id; }
    const splitX = canX && (!canZ || (w > d ? rng.chance(0.8) : rng.chance(0.2)));
    let a, b;
    if (splitX) { const s = rng.int(r.x0 + minLeaf, r.x1 - minLeaf + 1); a = { x0: r.x0, z0: r.z0, x1: s - 1, z1: r.z1 }; b = { x0: s, z0: r.z0, x1: r.x1, z1: r.z1 }; }
    else { const s = rng.int(r.z0 + minLeaf, r.z1 - minLeaf + 1); a = { x0: r.x0, z0: r.z0, x1: r.x1, z1: s - 1 }; b = { x0: r.x0, z0: s, x1: r.x1, z1: r.z1 }; }
    const ia = rec(a), ib = rec(b);
    // connect a random leaf from each side (closest pair) -> tree
    edges.push([ia, ib, a, b]);
    return rng.chance(0.5) ? ia : ib;
  };
  rec({ x0, z0, x1, z1 });
  return { leaves, edges };
}

export function planDungeon(site, T, seed, o = {}) {
  const plan = o.plan || new Plan(site, T), rng = new Rand(site.id, 7401 + (o.salt || 0), seed);
  const biome = T.biome(site.x, site.z);
  const story = o.story || (plan.story = storyFor('dungeon', rng.sub(1), { biome, living: false }));
  const P = o.P || makePalette(rng.sub(2), biome, story, { stone: rng.wpick({ grey: 3, rubble: 3, dusk: 2, keeper: 1 }), age: story.age });
  const D = new Decay(P, rng, story), sev = story.severity, F = story.flags;
  const y = site.y, W = o.w || rng.int(30, 58), Dd = o.d || rng.int(28, 52);
  const x0 = site.x - (W >> 1), z0 = site.z - (Dd >> 1);
  const { leaves, edges } = bsp(rng, x0, z0, x0 + W - 1, z0 + Dd - 1, rng.int(8, 10), rng.int(14, 20));
  // rooms inside leaves
  const rooms = leaves.map((l, i) => {
    const lw = l.x1 - l.x0 + 1, ld = l.z1 - l.z0 + 1;
    const w = rng.int(Math.max(5, Math.floor(lw * 0.45)), lw - 2), d = rng.int(Math.max(5, Math.floor(ld * 0.45)), ld - 2);
    const rx0 = rng.int(l.x0 + 1, l.x1 - w), rz0 = rng.int(l.z0 + 1, l.z1 - d);
    const h = rng.int(4, w * d > 90 ? 7 : 5);
    return { i, x0: rx0, z0: rz0, x1: rx0 + w - 1, z1: rz0 + d - 1, y: y + (o.flat ? 0 : rng.pick([0, 0, 0, -1, 1])), h, cx: rx0 + (w >> 1), cz: rz0 + (d >> 1), links: [] };
  });
  // graph: BSP tree edges (pick the closest rooms across each split) + loop edges
  const links = [];
  const closest = (A, Bs) => { let best = null, bd = 1e9; for (const a of A) for (const b of Bs) { const dd = Math.abs(rooms[a].cx - rooms[b].cx) + Math.abs(rooms[a].cz - rooms[b].cz); if (dd < bd) { bd = dd; best = [a, b]; } } return best; };
  const inRect = (r, R) => rooms[r].cx >= R.x0 && rooms[r].cx <= R.x1 && rooms[r].cz >= R.z0 && rooms[r].cz <= R.z1;
  for (const [, , A, Bq] of edges) {
    const ra = rooms.map(r => r.i).filter(i => inRect(i, A)), rb = rooms.map(r => r.i).filter(i => inRect(i, Bq));
    if (ra.length && rb.length) links.push(closest(ra, rb));
  }
  const has = (a, b) => links.some(([p, q]) => (p === a && q === b) || (p === b && q === a));
  const loopP = rng.range(0.15, 0.45);
  for (const a of rooms) for (const b of rooms) if (a.i < b.i && !has(a.i, b.i) && Math.abs(a.cx - b.cx) + Math.abs(a.cz - b.cz) < 24 && rng.chance(loopP * 0.5)) links.push([a.i, b.i]);
  for (const [a, b] of links) { rooms[a].links.push(b); rooms[b].links.push(a); }
  // roles by BFS distance from the entrance room (nearest the site centre)
  let entry = 0, bd = 1e9; for (const r of rooms) { const dd = Math.abs(r.cx - site.x) + Math.abs(r.cz - site.z); if (dd < bd) { bd = dd; entry = r.i; } }
  const dist = rooms.map(() => 1e9); dist[entry] = 0; const q = [entry];
  while (q.length) { const a = q.shift(); for (const b of rooms[a].links) if (dist[b] > dist[a] + 1) { dist[b] = dist[a] + 1; q.push(b); } }
  const order = rooms.map(r => r.i).sort((a, b) => dist[b] - dist[a]);
  const roles = {};
  roles[entry] = 'guard';
  if (order.length > 1) roles[order[0]] = 'treasury';
  const THEMES = {
    dungeon: ['cell', 'crypt', 'store', 'spawner', 'spawner', 'library', 'barracks', 'cell', 'crypt', 'kitchen'],
    catacomb: ['crypt', 'crypt', 'crypt', 'store', 'spawner', 'crypt', 'cell', 'library'],
    refuge: ['barracks', 'store', 'kitchen', 'cellar', 'barracks', 'cell', 'store', 'library'],
    vault: ['treasury', 'store', 'library', 'spawner', 'crypt', 'store'],
    cells: ['cell', 'cell', 'cell', 'store', 'barracks', 'spawner', 'crypt'],
  };
  const pool = rng.shuffle((THEMES[o.roles] || THEMES.dungeon).slice());
  if (F.altar || rng.chance(0.25)) pool.unshift('ritual');
  for (const i of order) if (!roles[i]) roles[i] = pool.shift() || rng.pick(['cell', 'store', 'crypt']);
  rooms.forEach(r => { r.role = roles[r.i]; });
  plan.rooms = rooms;
  // corridors: L-shaped, 1 wide, 3 high, between room edges
  const cors = [];
  for (const [a, b] of links) {
    const A = rooms[a], Bq = rooms[b], bend = rng.chance(0.5);
    const pts = bend ? [[A.cx, A.cz], [Bq.cx, A.cz], [Bq.cx, Bq.cz]] : [[A.cx, A.cz], [A.cx, Bq.cz], [Bq.cx, Bq.cz]];
    cors.push({ a, b, pts, y: Math.min(A.y, Bq.y), trap: rng.chance(F.trap ? 0.5 : 0.18), collapsed: F.cavein && rng.chance(0.3) });
  }
  const shell = (x, yy, z) => P.stone(x, yy, z);
  // shells first (layer 0), then air (layer 1), then contents (layer 2)
  for (const r of rooms) plan.op(r.x0 - 1, r.y - 1, r.z0 - 1, r.x1 + 1, r.y + r.h + 1, r.z1 + 1, c => c.box(r.x0 - 1, r.y - 1, r.z0 - 1, r.x1 + 1, r.y + r.h + 1, r.z1 + 1, (x, yy, z) => yy === r.y - 1 ? ((x + z) % 7 === 0 ? P.trim(x, yy, z) : P.rough(x, yy, z)) : shell(x, yy, z)), 0);
  const segCells = (pts) => { const out = []; for (let k = 0; k + 1 < pts.length; k++) { const [ax, az] = pts[k], [bx, bz] = pts[k + 1]; const n = Math.max(Math.abs(bx - ax), Math.abs(bz - az)); for (let t = 0; t <= n; t++) out.push([ax + Math.sign(bx - ax) * t, az + Math.sign(bz - az) * t]); } return out; };
  for (const co of cors) {
    const cells = segCells(co.pts); co.cells = cells;
    let mx0 = 1e9, mz0 = 1e9, mx1 = -1e9, mz1 = -1e9; for (const [x, z] of cells) { mx0 = Math.min(mx0, x); mx1 = Math.max(mx1, x); mz0 = Math.min(mz0, z); mz1 = Math.max(mz1, z); }
    co.bb = box(mx0 - 1, co.y - 1, mz0 - 1, mx1 + 1, co.y + 3, mz1 + 1);
    plan.op(co.bb.x0, co.bb.y0, co.bb.z0, co.bb.x1, co.bb.y1, co.bb.z1, c => { for (const [x, z] of cells) for (let a = -1; a <= 1; a++) for (let b2 = -1; b2 <= 1; b2++) for (let k = -1; k <= 3; k++) c.set(x + a, co.y + k, z + b2, k === -1 ? P.rough(x + a, co.y + k, z + b2) : shell(x + a, co.y + k, z + b2)); }, 0);
  }
  for (const r of rooms) plan.op(r.x0, r.y, r.z0, r.x1, r.y + r.h, r.z1, c => c.box(r.x0, r.y, r.z0, r.x1, r.y + r.h, r.z1, (x, yy, z) => {
    // ruined vaults: some of the ceiling has come down (air stays air; rubble piles added below)
    return 0;
  }), 1);
  for (const co of cors) plan.op(co.bb.x0, co.bb.y0, co.bb.z0, co.bb.x1, co.bb.y1, co.bb.z1, c => {
    const n = co.cells.length;
    co.cells.forEach(([x, z], k) => {
      const inRoom = rooms.some(r => x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1);
      for (let yy = co.y; yy <= co.y + 2; yy++) c.set(x, yy, z, 0);
      if (inRoom) return;
      if (co.collapsed && Math.abs(k - (n >> 1)) <= 1) for (let yy = co.y; yy <= co.y + 2; yy++) c.set(x, yy, z, yy === co.y + 2 && H(x, yy, z, P.seed) < 0.5 ? 0 : B.gravel);   // a cave-in: loose fill, dig through
      if (k % 6 === 3 && H(x, 1, z, P.seed + 3) < 0.5) c.set(x, co.y + 2, z, F.lit ? B.old_lantern : (H(x, 2, z, P.seed) < 0.3 ? B.torch : 0));
      if (co.trap && k === (n >> 1) + 1) { c.set(x, co.y, z, B.pressure_tile); c.set(x, co.y - 1, z, B.blastkeg); c.set(x, co.y - 2, z, B.blastkeg); }
      if (F.webs && H(x, 5, z, P.seed + 4) < 0.08) c.set(x, co.y + 2, z, B.silk_web);
    });
  }, 1);
  // contents
  for (const r of rooms) {
    const doors = [];
    for (const co of cors) if (co.a === r.i || co.b === r.i) for (const [x, z] of co.cells) { const onEdge = (x === r.x0 - 1 || x === r.x1 + 1 || z === r.z0 - 1 || z === r.z1 + 1) && x >= r.x0 - 1 && x <= r.x1 + 1 && z >= r.z0 - 1 && z <= r.z1 + 1; if (onEdge) doors.push([x, z]); }
    const room = { x0: r.x0, z0: r.z0, x1: r.x1, z1: r.z1, y: r.y - 1, h: r.h + 1, doors };
    if (r.role === 'spawner') {
      plan.op(r.x0, r.y, r.z0, r.x1, r.y + r.h, r.z1, c => {
        c.set(r.cx, r.y, r.cz, B.spawner_cage);
        c.box(r.x0, r.y, r.z0, r.x1, r.y + r.h, r.z1, (x, yy, z) => (x !== r.cx || z !== r.cz) && H(x, yy, z, P.seed + 21) < 0.04 + (yy - r.y) * 0.02 ? B.silk_web : -1);
      }, 2);
      plan.mark(r.cx, r.y, r.cz, { t: 'cage', mob: rng.pick(['crawler', 'mirewalker', 'bones']) });
      furnish(plan, P, rng.sub(800 + r.i), room, 'store', story);
    } else if (r.role === 'cell') {
      // a row of barred cells along one wall
      plan.op(r.x0, r.y, r.z0, r.x1, r.y + r.h, r.z1, c => { for (let x = r.x0; x <= r.x1; x++) for (let yy = r.y; yy < r.y + 3; yy++) c.set(x, yy, r.z0 + 2, (x - r.x0) % 3 === 0 ? P.stone(x, yy, r.z0 + 2) : (H(x, yy, r.z0, P.seed + 31) < 0.12 * sev ? 0 : P.bars)); for (let x = r.x0; x <= r.x1; x++) if ((x - r.x0) % 3 === 1) { c.set(x, r.y, r.z0, H(x, 1, r.z0, P.seed) < 0.6 ? (B.bone_pile ?? 0) : (B.straw_bale ?? 0)); c.set(x, r.y + 2, r.z0 + 1, P.chain); } }, 2);
      furnish(plan, P, rng.sub(800 + r.i), Object.assign({}, room, { z0: r.z0 + 3 }), 'store', story);
    } else furnish(plan, P, rng.sub(800 + r.i), room, r.role === 'guard' ? 'barracks' : r.role, story);
    // rubble from fallen vaulting
    if (!story.living && H(r.i, 3, 3, P.seed) < 0.3 + sev * 0.4) plan.op(r.x0, r.y, r.z0, r.x1, r.y + 1, r.z1, c => { const n = 3 + Math.floor(sev * 8); for (let k = 0; k < n; k++) { const x = r.x0 + Math.floor(H(r.i, k, 1, P.seed) * (r.x1 - r.x0 + 1)), z = r.z0 + Math.floor(H(r.i, k, 2, P.seed) * (r.z1 - r.z0 + 1)); c.soft(x, r.y, z, H(k, r.i, 3, P.seed) < 0.5 ? B.gravel : P.rough(x, r.y, z)); } }, 2);
    if (F.flood && dist[r.i] >= 2) plan.op(r.x0, r.y, r.z0, r.x1, r.y + 1, r.z1, c => c.box(r.x0, r.y, r.z0, r.x1, r.y + 1, r.z1, (x, yy, z) => c.get(x, yy, z) === 0 ? B.water : -1), 2);
  }
  // corridor aisles through rooms stay open (furniture, cell bars and story debris never seal a way)
  for (const co of cors) plan.op(co.bb.x0, co.bb.y0, co.bb.z0, co.bb.x1, co.bb.y1, co.bb.z1, c => {
    for (const [x, z] of co.cells) {
      const r = rooms.find(q => x >= q.x0 && x <= q.x1 && z >= q.z0 && z <= q.z1);
      if (!r || (x === r.cx && z === r.cz)) continue;
      for (let yy = Math.max(co.y, r.y); yy <= Math.max(co.y, r.y) + 1; yy++) { const v = c.get(x, yy, z); if (v !== 0 && v !== B.water && v !== -1) c.set(x, yy, z, 0); }
    }
  }, 3);
  // treasure: chests are added by furnish('treasury'); the entrance stair to the surface
  const E = rooms[entry];
  if (!o.noEntrance) entrance(plan, E, T, P, D, story, rng.sub(900));
  if (!o.plan) plan.palette = P;
  return plan;
}

// entrance: a spiral of steps inside a small ruined stone well-house at the surface
function entrance(plan, E, T, P, D, story, rng) {
  const ex = E.x0 + 1, ez = E.z0 + 1, g = T.ground(ex + 1, ez + 1), top = g + 1;
  // a 3x3 spiral column: ring of 8 around the newel at (ex+1, ez+1)
  const ring = [[0, 0], [1, 0], [2, 0], [2, 1], [2, 2], [1, 2], [0, 2], [0, 1]];
  const dirs = [0, 0, 2, 2, 1, 1, 3, 3];
  plan.op(ex - 1, E.y - 1, ez - 1, ex + 3, top + 5, ez + 3, c => {
    for (let yy = E.y - 1; yy <= top + 3; yy++) for (let a = -1; a <= 3; a++) for (let b2 = -1; b2 <= 3; b2++) {
      const x = ex + a, z = ez + b2, wall = a === -1 || a === 3 || b2 === -1 || b2 === 3;
      if (yy > g + 3) continue;
      if (wall) { if (yy < g) { const v = c.get(x, yy, z); if (v !== 0 && v !== B.water) c.set(x, yy, z, P.stone(x, yy, z)); } else if (yy <= g + (H(x, 0, z, P.seed) < 0.5 ? 2 : 3) && D.keep(x, yy, z, g + 3, g)) c.set(x, yy, z, P.stone(x, yy, z)); else if (yy > g) c.set(x, yy, z, 0); continue; }
      if (a === 1 && b2 === 1) { c.set(x, yy, z, yy <= g ? P.trim(x, yy, z) : 0); continue; }
      c.set(x, yy, z, 0);
    }
    for (let yy = E.y; yy <= g; yy++) { const k = (yy - E.y) & 7, [a, b2] = ring[k]; c.set(ex + a, yy, ez + b2, P.S.stair + dirs[k]); }
    // doorway in the well-house
    c.set(ex + 1, g + 1, ez - 1, 0); c.set(ex + 1, g + 2, ez - 1, 0);
  });
  levelSite(plan, ex - 1, ez - 1, ex + 3, ez + 3, g, { margin: 1, clear: 4, top: null, found: (x, y, z) => P.rough(x, y, z) });
  under(plan).push({ name: 'dungeon', entry: [ex + 1, g + 1, ez - 1], targets: plan.rooms.map(r => [r.cx, r.y, r.cz]) });
  if (rng.chance(0.5)) { plan.put(ex + 3, g + 1, ez + 4, B.lore_tablet); plan.mark(ex + 3, g + 1, ez + 4, { t: 'lore', kind: 'dungeon' }); }
}
