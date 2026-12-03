// What lies under the surface structures: cellars and root cellars under houses, crypts under chapels,
// cisterns under wells, refuges and catacombs dug in the war and the plague, castle dungeon levels and
// sally ports (escape tunnels to a hillside, a river bank or a natural cave). Multi-level complexes reuse
// the dungeon generator (rooms + corridors + loops) one level per floor, joined by spiral stairwells.
//
// Each underground part records its way in and its deepest rooms in plan.under = [{ name, entry, targets }]
// so tests can walk from the surface to the bottom. Natural caves: when the terrain view offers
// chamberNear(x, y, z, r) -> {x, y, z, r} (worldgen), tunnels and refuges break into it.
import { BY_NAME as B } from '../blocks.js';
import { H, Rand } from './core.js';
import { planDungeon } from './dungeon.js';
import { furnish } from './interior.js';

const TRAPDOOR = () => B.oak_trapdoor ?? B.oak_slab;
const ring = [[0, 0], [1, 0], [2, 0], [2, 1], [2, 2], [1, 2], [0, 2], [0, 1]];
const rdir = [0, 0, 2, 2, 1, 1, 3, 3];
export function under(plan) { return plan.under || (plan.under = []); }

// a 3x3 spiral stairwell with a newel: (x, z) is its north-west corner; steps from yLow up to yHigh-1,
// opening at both ends. Walls one block round it in stone.
export function spiralShaft(plan, x, z, yLow, yHigh, P, o = {}) {
  plan.op(x - 1, yLow - 1, z - 1, x + 3, yHigh + 2, z + 3, c => {
    for (let y = yLow; y <= yHigh + 1; y++) for (let a = -1; a <= 3; a++) for (let b = -1; b <= 3; b++) {
      const wx = x + a, wz = z + b, wall = a === -1 || a === 3 || b === -1 || b === 3;
      if (wall) {
        const open = o.open && y <= yLow + 2 && ((a === 3 && o.open.includes('E') && b >= 0 && b <= 2) || (b === 3 && o.open.includes('S') && a >= 0 && a <= 2));
        if (open) { c.set(wx, y, wz, 0); continue; }
        // line the shaft only where it runs through rock: rooms and passages it meets stay open
        if (y <= yHigh - 1 && c.ground(wx, wz) > y) { const v = c.get(wx, y, wz); if (v !== 0 && v !== B.water) c.set(wx, y, wz, P.stone(wx, y, wz)); }
        continue;
      }
      if (a === 1 && b === 1) { c.set(wx, y, wz, y < yHigh ? P.trim(wx, y, wz) : 0); continue; }
      c.set(wx, y, wz, 0);
    }
    for (let y = yLow; y < yHigh; y++) { const k = (y - yLow) & 7, [a, b] = ring[k]; if (!(o.broken && H(x + a, y, z + b, P.seed + 71) < o.broken)) c.set(x + a, y, z + b, P.S.stair + rdir[k]); }
  });
}
// a ladder shaft (1x1) from yLow to yTop with a stone lining; capped with a trapdoor (or hidden under a
// block of floor when `hidden`)
export function ladderShaft(plan, x, z, yLow, yTop, P, o = {}) {
  plan.op(x - 1, yLow, z - 1, x + 1, yTop, z + 1, c => {
    for (let y = yLow; y <= yTop; y++) {
      for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (y < yTop - 1 && c.ground(x + a, z + b) >= y) c.set(x + a, y, z + b, P.rough(x + a, y, z + b));
      c.set(x, y, z, y === yTop ? (o.hidden ? TRAPDOOR() : TRAPDOOR()) : B.ladder);
    }
  });
}
// a passage 1 wide and 3 high from A to B at A's floor (L-shaped, along x first), lined with stone where it
// runs through the ground; timber props every few blocks; never writes above the terrain surface
export function tunnel(plan, ax, az, bx, bz, y, P, o = {}) {
  const pts = [];
  const xFirst = o.xFirst ?? true;
  const corner = xFirst ? [bx, az] : [ax, bz];
  for (const [[x0, z0], [x1, z1]] of [[[ax, az], corner], [corner, [bx, bz]]]) {
    const n = Math.max(Math.abs(x1 - x0), Math.abs(z1 - z0));
    for (let t = 0; t <= n; t++) pts.push([x0 + Math.sign(x1 - x0) * t, z0 + Math.sign(z1 - z0) * t]);
  }
  let mx0 = 1e9, mz0 = 1e9, mx1 = -1e9, mz1 = -1e9; for (const [x, z] of pts) { mx0 = Math.min(mx0, x); mx1 = Math.max(mx1, x); mz0 = Math.min(mz0, z); mz1 = Math.max(mz1, z); }
  const collapse = o.collapse || 0, wet = o.wet;
  // lining first (layer 0) so rooms it passes keep their air; then the passage
  plan.op(mx0 - 1, y - 1, mz0 - 1, mx1 + 1, y + 3, mz1 + 1, c => {
    for (const [x, z] of pts) for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let k = -1; k <= 3; k++) {
      const q = y + k; if (q > c.ground(x + a, z + b) - 1) continue;
      c.set(x + a, q, z + b, k === -1 ? P.rough(x + a, q, z + b) : P.stone(x + a, q, z + b));
    }
  }, 0);
  plan.op(mx0, y, mz0, mx1, y + 2, mz1, c => {
    pts.forEach(([x, z], i) => {
      const fall = collapse && H(x >> 1, y, z >> 1, P.seed + 73) < collapse;
      for (let k = 0; k <= 2; k++) c.set(x, y + k, z, fall && k < 2 ? B.gravel : wet && k === 0 ? B.water : 0);
      if (i % 5 === 2 && i > 8 && i < pts.length - 4 && !fall && c.ground(x, z) > y + 3 && !o.noProps) c.set(x, y + 2, z, P.W.log);
    });
  }, 1);
  return pts;
}

// ---- small undercrofts ----
// cellar under a rectangle (interior x0..x1, z0..z1) of a building whose floor block is at y; reached by a
// ladder through a trapdoor at (lx, lz); room types by story
export function cellar(plan, x0, z0, x1, z1, y, P, story, rng, o = {}) {
  const depth = o.depth ?? rng.int(4, 5), cy = y - depth, lx = o.lx ?? x0, lz = o.lz ?? z0;
  plan.op(x0 - 1, cy - 1, z0 - 1, x1 + 1, y - 1, z1 + 1, c => c.box(x0 - 1, cy - 1, z0 - 1, x1 + 1, y - 1, z1 + 1, (x, q, z) => {
    const e = x === x0 - 1 || x === x1 + 1 || z === z0 - 1 || z === z1 + 1 || q === cy - 1;
    return e ? (q === cy - 1 ? P.rough(x, q, z) : P.stone(x, q, z)) : 0;
  }));
  // the way down: a straight stair from the entry cell (lx, lz) along o.run [dx, dz] (Leif 2026-12-01: "can they have proper staircase"),
  // three clear over every step (the house floor is opened over the first three), else the old ladder through a trapdoor
  const keep = [];
  if (o.run) {
    const [rx, rz] = o.run, stp = o.stair ?? 100, dir = rx > 0 ? 1 : rx < 0 ? 0 : rz > 0 ? 3 : 2;   // ascends back toward the entry
    plan.op(Math.min(lx, lx + rx * depth), cy - 1, Math.min(lz, lz + rz * depth), Math.max(lx, lx + rx * depth), y + 3, Math.max(lz, lz + rz * depth), c => {
      for (let k = 1; k <= depth; k++) {
        const x = lx + rx * k, z = lz + rz * k, q = y - k;
        c.set(x, q, z, stp + dir);
        for (let a = q + 1; a <= Math.min(y, q + 3); a++) c.set(x, a, z, 0);
        for (let a = cy; a < q; a++) c.set(x, a, z, P.rough(x, a, z));
      }
    }, 2);
    for (let k = 1; k <= depth + 1; k++) keep.push([lx + rx * k, lz + rz * k]);
    under(plan).push({ name: 'cellar', entry: [lx, y + 1, lz], targets: [[(x0 + x1) >> 1, cy, (z0 + z1) >> 1]] });
  } else ladderShaft(plan, lx, lz, cy, y, P);
  const type = o.type || (story.flags.hidden || story.flags.altar ? 'ritual' : rng.wpick({ cellar: 4, store: 2, crypt: story.flags.graves ? 2 : 0.3, cell: story.flags.bars ? 1.5 : 0.2 }));
  furnish(plan, P, rng.sub(17), { x0, z0, x1, z1, y: cy - 1, h: depth - 1, doors: [[lx, lz]], keep }, type, story);
  if (story.flags.flood && !story.living) plan.op(x0, cy, z0, x1, cy, z1, c => c.box(x0, cy, z0, x1, cy, z1, (x, q, z) => c.get(x, q, z) === 0 ? B.water : -1), 2);
  if (!o.run) under(plan).push({ name: 'cellar', entry: [lx, y + 1, lz], targets: [[(x0 + x1) >> 1, cy, (z0 + z1) >> 1]] });
  return { cy, x0, z0, x1, z1, run: !!o.run, runCells: o.run ? keep.slice() : null };
}

// cistern below a well: a pillared vault half full of water, reached down the well shaft by a ladder
export function cistern(plan, wx, wz, y, P, story, rng) {
  const hw = rng.int(3, 6), hl = rng.int(3, 6), h = rng.int(4, 6), cy = y - rng.int(9, 14), lv = cy + rng.int(0, 2);
  const x0 = wx - hw, x1 = wx + hw, z0 = wz - hl, z1 = wz + hl;
  plan.op(x0 - 1, cy - 1, z0 - 1, x1 + 1, cy + h + 1, z1 + 1, c => c.box(x0 - 1, cy - 1, z0 - 1, x1 + 1, cy + h + 1, z1 + 1, (x, q, z) => {
    const e = x === x0 - 1 || x === x1 + 1 || z === z0 - 1 || z === z1 + 1 || q === cy - 1 || q === cy + h + 1;
    if (e) return P.stone(x, q, z);
    const pillar = (x - wx) % 3 === 0 && (z - wz) % 3 === 0 && !(x === wx && z === wz);
    if (pillar) return q === cy + h ? P.trim(x, q, z) : P.S.main[0];
    return q <= lv && !(story.living ? false : H(x, q, z, P.seed + 5) < 0.04) ? B.water : 0;
  }), 0);
  // the well shaft continues down to the vault; an old ladder runs the whole way
  plan.op(wx - 1, cy + h, wz - 1, wx + 1, y - 1, wz + 1, c => { for (let q = cy + h; q < y - 5; q++) for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) c.set(wx + a, q, wz + b, a || b ? P.rough(wx + a, q, wz + b) : 0); });
  plan.op(wx, lv + 1, wz, wx, y, wz, c => { for (let q = lv + 1; q < y; q++) c.set(wx, q, wz, B.ladder); }, 2);
  // a ledge round the water and a little landing under the shaft
  plan.op(x0, lv + 1, z0, x1, lv + 1, z1, c => c.box(x0, lv, z0, x1, lv, z1, (x, q, z) => (x === x0 || x === x1 || z === z0 || z === z1 || (Math.abs(x - wx) <= 1 && Math.abs(z - wz) <= 1 && !(x === wx && z === wz))) ? P.S.slab : -1), 2);
  if (rng.chance(0.5)) { const kx = x0, kz = z1, cb = chestFor(story, rng.f()); plan.op(kx, lv + 1, kz, kx, lv + 1, kz, c => c.set(kx, lv + 1, kz, cb), 2); plan.mark(kx, lv + 1, kz, { t: 'chest', table: 'store', kind: plan.kind, rotten: cb !== B.chest }); }
  under(plan).push({ name: 'cistern', entry: [wx, y + 1, wz], targets: [[wx, lv + 1, wz]] });
}

// ---- multi-level complexes (catacombs, refuges, vaults, castle dungeons) ----
// levels of rooms+corridors stacked downward from yTop, joined by spiral stairwells; returns levels
export function complex(plan, cx, cz, yTop, P, story, rng, o = {}) {
  const n = o.levels ?? rng.int(2, 3), step = o.step ?? rng.int(11, 13), levels = [];
  const base = o.role || 'catacomb';
  for (let k = 0; k < n; k++) {
    const site = { x: cx + rng.int(-4, 4), z: cz + rng.int(-4, 4), y: yTop - k * step, id: (plan.id * 31 + k * 977 + 13) | 0, kind: plan.kind };
    const w = o.w ? o.w - k * 4 : rng.int(24, 40), d = o.d ? o.d - k * 4 : rng.int(22, 36);
    const before = plan.rooms;
    planDungeon(site, plan.T, rng.int(0, 1 << 30), { plan, story, P, noEntrance: true, flat: true, w: Math.max(18, w), d: Math.max(16, d), salt: k + 1, roles: base });
    const rooms = plan.rooms; plan.rooms = before;
    levels.push({ y: site.y, rooms, site });
  }
  // stairwells: from the level's room nearest the stair down to the next level's nearest room
  for (let k = 0; k + 1 < levels.length; k++) {
    const A = levels[k], Bl = levels[k + 1];
    const b = Bl.rooms.reduce((m, r) => (!m || Math.abs(r.cx - A.site.x) + Math.abs(r.cz - A.site.z) < Math.abs(m.cx - A.site.x) + Math.abs(m.cz - A.site.z) ? r : m), null);
    const sx = b.x0, sz = b.z0;
    spiralShaft(plan, sx, sz, b.y, A.y, P, { broken: story.living ? 0 : 0.08 * story.severity, open: ['E', 'S'] });
    // on the upper level, a passage from the shaft top to the nearest room
    const a = A.rooms.reduce((m, r) => (!m || Math.abs(r.cx - sx) + Math.abs(r.cz - sz) < Math.abs(m.cx - sx) + Math.abs(m.cz - sz) ? r : m), null);
    tunnel(plan, sx + 1, sz - 1, a.cx, a.cz, A.y, P, { xFirst: rng.chance(0.5) });
    plan.op(sx + 1, A.y, sz - 1, sx + 1, A.y + 2, sz, c => { c.set(sx + 1, A.y, sz - 1, 0); c.set(sx + 1, A.y + 1, sz - 1, 0); c.set(sx + 1, A.y + 2, sz - 1, 0); }, 1);
  }
  const deep = levels[levels.length - 1];
  const far = deep.rooms.reduce((m, r) => (!m || Math.hypot(r.cx - cx, r.cz - cz) > Math.hypot(m.cx - cx, m.cz - cz) ? r : m), null);
  // a natural cave nearby? break into it from the deepest level
  const cave = plan.T.chamberNear ? plan.T.chamberNear(far.cx, deep.y, far.cz, 48) : null;
  if (cave) { tunnel(plan, far.cx, far.cz, Math.round(cave.x), Math.round(cave.z), deep.y, P, { collapse: story.living ? 0 : 0.1 }); levels.cave = cave; }
  (plan.complexes || (plan.complexes = [])).push(levels);
  return Object.assign(levels, { far, top: levels[0], deep });
}

// from a floor at (x, z, yFrom) down a spiral stairwell into the top level of a complex, then along a
// passage to its nearest room. Records the way in and the deepest room for connectivity checks.
export function connectDown(plan, x, z, yFrom, lv, P, rng, name, entry) {
  spiralShaft(plan, x, z, lv.top.y, yFrom, P, { broken: 0 });
  const a = lv.top.rooms.reduce((m, r) => (!m || Math.abs(r.cx - x) + Math.abs(r.cz - z) < Math.abs(m.cx - x) + Math.abs(m.cz - z) ? r : m), null);
  tunnel(plan, x + 1, z - 1, a.cx, a.cz, lv.top.y, P, { xFirst: rng.chance(0.5) });
  under(plan).push({ name, entry: entry || [x + 1, yFrom + 1, z + 1], targets: [[lv.far.cx, lv.deep.y, lv.far.cz]] });
}
// a sally port / escape tunnel: from (x, z) at depth y outward along dir until the land falls to the
// tunnel's level (a hillside door), or into a natural cave, or (failing both) up a ladder to a hidden exit
export function sallyPort(plan, x, z, y, dir, P, story, rng, maxLen = 140) {
  const T = plan.T, [dx, dz] = [[1, 0], [-1, 0], [0, 1], [0, -1]][dir];
  let ex = x, ez = z, how = 'ladder';
  for (let t = 6; t <= maxLen; t++) {
    const px = x + dx * t, pz = z + dz * t;
    const cave = T.chamberNear ? T.chamberNear(px, y, pz, 6) : null;
    if (cave) { ex = px; ez = pz; how = 'cave'; break; }
    if (T.ground(px, pz) <= y + 2) { ex = px; ez = pz; how = 'hillside'; break; }
    ex = px; ez = pz;
  }
  tunnel(plan, x, z, ex, ez, y, P, { collapse: story.living ? 0 : 0.06 * story.severity, wet: false });
  if (how === 'ladder') ladderShaft(plan, ex, ez, y, T.ground(ex, ez) + 1, P, { hidden: true });
  if (how === 'hillside') plan.op(ex - 1, y, ez - 1, ex + 1, y + 3, ez + 1, c => { c.set(ex, y + 2, ez, P.bars); c.set(ex, y + 1, ez, P.bars); c.set(ex, y, ez, P.bars); }, 2);
  under(plan).push({ name: 'sally_port', entry: [x, y, z], targets: [[ex - dx, y, ez - dz]], exit: how });
  return { ex, ez, how };
}

// chest block for a story: ruins hold old chests in bad state far more often than whole ones
export function chestFor(story, h) {
  if (story && story.living) return B.chest;
  const sev = story ? story.severity : 0.6;
  if (h < 0.15) return B.chest;
  if (h < 0.15 + 0.35 * (1 - sev)) return B.old_chest ?? B.chest;
  return h < 0.75 ? (B.rotten_chest ?? B.chest) : (B.broken_chest ?? B.chest);
}
export const ROTTEN = () => new Set([B.old_chest, B.rotten_chest, B.broken_chest].filter(v => v !== undefined));
void Rand;
