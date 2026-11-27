// The Pale City (classic end-city role) on the structgen plan system: the Eclipse's lampless city in the Hush
// (src/lore/saga.js PALE_CITY). Like the classic city it grows from a base house: a main tower of stacked
// segments with balcony rings, a wide crown room at the top, bridges at segment levels to smaller towers with
// their own crown rooms, and, from the city's highest bridge, a moored drift ship that always carries one pair
// of drift wings (void_ship table) beside its treasure. Pale shells sit set into the walls (shellSpots), placed
// once by src/mobs/realm_folk.js. Chests roll the classic end_city_treasure table (structgen/realm_index.js).
// Pale bricks (purpur), pale pillars, palestone (end stone bricks), void rods, purple glass, violet tiles.
import { BY_NAME as B } from '../blocks.js';
import { Plan, Rand, H, SKIP } from './core.js';
import { storyFor } from './story.js';
import { sagaLines, MURALS } from '../lore/saga.js';

const id = (n, f) => B[n] ?? (f !== undefined ? B[f] ?? f : 0);
const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];

export function planVoidCity(site, T, seed) {
  const plan = new Plan(site, T), rng = new Rand(site.id, 8601, seed);
  const cx = site.x, cz = site.z, base = site.top > 0 ? site.top + 1 : (site.y ?? 80), pid = plan.id;
  plan.story = storyFor('void_city', rng.sub(1), {});
  plan.story.lines = sagaLines('void_city', rng.sub(2).r, 3, 0.05).concat(plan.story.lines || []);
  plan.story.saga = 'void_city';
  const M = {
    wall: id('pale_bricks'), crack: id('cracked_pale_bricks', 'pale_bricks'), pillar: id('pale_pillar', 'pale_bricks'), floor: id('polished_palestone', 'palestone'),
    stone: id('palestone'), tile: id('violet_pale_tiles', 'pale_bricks'), vp: id('violet_pale_pillar', 'pale_pillar'), rod: id('void_rod', 'pale_pillar'),
    glass: id('purple_stained_glass', 'glass'), wool: id('purple_wool', 'pale_bricks'), slab: id('pale_brick_slab', 'pale_bricks'), log: id('veil_log', 'pale_pillar'),
  };
  const sev = plan.story.severity ?? 0.4;
  const wallB = (x, y, z) => { const u = H(x, y, z, pid); return u < 0.015 + sev * 0.02 ? 0 : u < 0.12 ? M.crack : M.wall; };
  const chests = [], shells = [], tablets = [];
  let bb = 0;
  const piece = (x0, y0, z0, x1, y1, z1, f) => { bb = Math.max(bb, Math.abs(x0 - cx), Math.abs(x1 - cx), Math.abs(z0 - cz), Math.abs(z1 - cz)); plan.op(x0, y0, z0, x1, y1, z1, c => c.box(x0, y0, z0, x1, y1, z1, f)); };

  // a hollow square room: half-size r, height h, floor at y; windows of glass on the faces, a door gap on `door`
  function room(x, y, z, r, h, o = {}) {
    piece(x - r, y, z - r, x + r, y + h, z + r, (X, Y, Z) => {
      const dx = X - x, dz = Z - z, ax = Math.abs(dx), az = Math.abs(dz), e = Math.max(ax, az), k = Y - y;
      if (k === 0) return o.hole && dx === r - 1 && dz === 0 ? 0 : M.floor;
      if (k === h) return o.open ? SKIP : (e === r ? M.wall : M.tile);
      if (e === r) {
        if (ax === r && az === r) return M.pillar;
        if (o.door !== undefined) { const [ddx, ddz] = DIRS[o.door]; if (Math.sign(dx) === ddx && Math.sign(dz) === ddz && Math.min(ax, az) <= 1 && k <= 3 && (ddx ? ax === r : az === r)) return 0; }
        if (o.windows && k >= 2 && k <= h - 2 && Math.min(ax, az) % 3 === 0 && Math.min(ax, az) < r - 1) return M.glass;
        return wallB(X, Y, Z);
      }
      if (o.ladder && dx === r - 1 && dz === 0 && k > 0) return SKIP;
      return 0;
    });
    if (o.ladder && B.ladder !== undefined) piece(x + r - 1, y + (o.hole ? 0 : 1), z, x + r - 1, y + h, z, () => B.ladder);
  }
  // a tower: n stacked segments (half-size 3, 4 high), a balcony ring on every other one, then a crown room
  function tower(x, y, z, n, crown, bal = true) {
    for (let i = 0; i < n; i++) {
      const sy = y + i * 4;
      room(x, sy, z, 3, 4, { windows: true, ladder: true, hole: true, open: i < n - 1 });
      if (bal && i % 2 === 1) piece(x - 5, sy, z - 5, x + 5, sy + 1, z + 5, (X, Y, Z) => {
        const ax = Math.abs(X - x), az = Math.abs(Z - z), e = Math.max(ax, az), k = Y - sy;
        if (e <= 3) return SKIP;
        if (k === 0) return e <= 4 ? M.slab : SKIP;
        return e === 4 && ax === az ? M.rod : SKIP;
      });
      if (i === 1 && rng.chance(0.7)) shells.push([x + (rng.chance(0.5) ? 3 : -3), sy + 2, z]);
    }
    const top = y + n * 4;
    if (crown) {
      room(x, top, z, 5, 6, { windows: true });
      piece(x - 6, top + 6, z - 6, x + 6, top + 8, z + 6, (X, Y, Z) => { const e = Math.max(Math.abs(X - x), Math.abs(Z - z)), k = Y - top - 6; return e === 6 && k === 0 ? M.wall : e === 6 && k === 1 && (X + Z) % 2 === 0 ? M.wall : k === 2 && Math.abs(X - x) === 6 && Math.abs(Z - z) === 6 ? M.rod : SKIP; });
      chests.push([x + 3, top + 1, z + 3], [x - 3, top + 1, z - 3]);
      shells.push([x, top + 5, z]);
      tablets.push([x - 3, top + 1, z + 3]);
    }
    return top;
  }
  // a bridge: 3-wide deck on stilts of nothing, rails of pale brick, void rods every 6
  function bridge(x, y, z, dir, len) {
    const [ddx, ddz] = DIRS[dir], x1 = x + ddx * len, z1 = z + ddz * len;
    piece(Math.min(x, x1) - (ddz ? 2 : 0), y, Math.min(z, z1) - (ddx ? 2 : 0), Math.max(x, x1) + (ddz ? 2 : 0), y + 1, Math.max(z, z1) + (ddx ? 2 : 0), (X, Y, Z) => {
      const along = ddx ? (X - x) * ddx : (Z - z) * ddz, side = ddx ? Math.abs(Z - z) : Math.abs(X - x), k = Y - y;
      if (along < 0 || along > len) return SKIP;
      if (k === 0) return side <= 1 ? (H(X, Y, Z, pid + 3) < sev * 0.04 ? SKIP : M.floor) : side === 2 ? M.wall : SKIP;
      return side === 2 ? (along % 6 === 0 ? M.rod : M.slab) : SKIP;
    });
    return [x1, z1];
  }

  // the base house and the main tower
  room(cx, base, cz, 6, 5, { windows: true, door: rng.int(0, 3), ladder: true, hole: true });
  piece(cx - 7, base - 3, cz - 7, cx + 7, base - 1, cz + 7, (X, Y, Z) => (Math.max(Math.abs(X - cx), Math.abs(Z - cz)) <= 6 ? M.stone : SKIP));   // footing in the isle
  const nMain = rng.int(3, 6), mainTop = tower(cx, base + 5, cz, nMain, true);
  // bridges from segment levels to side towers (one to three), the highest gets the ship
  const nb = rng.int(1, 3), used = new Set();
  let shipFrom = null;
  for (let b = 0; b < nb; b++) {
    let dir = rng.int(0, 3); while (used.has(dir)) dir = (dir + 1) % 4; used.add(dir);
    const lvl = rng.int(1, Math.max(1, nMain - 1)), by = base + 5 + lvl * 4, len = rng.int(12, 20);
    const [ddx, ddz] = DIRS[dir];
    const [ex, ez] = bridge(cx + ddx * 4, by, cz + ddz * 4, dir, len);
    const tx = ex + ddx * 4, tz = ez + ddz * 4, n = rng.int(2, 3);
    const top = tower(tx, by, tz, n, true, false);
    if (!shipFrom || top > shipFrom.y) shipFrom = { x: tx, z: tz, y: top, dir };
  }
  // the moored drift ship, off the highest side tower, a little above it (classic: about half the cities)
  if (shipFrom && rng.chance(0.6)) {
    const dir = shipFrom.dir, [ddx, ddz] = DIRS[dir], half = 11;
    const sx = shipFrom.x + ddx * (10 + half), sz = shipFrom.z + ddz * (10 + half), sy = shipFrom.y + 4;
    bridge(shipFrom.x + ddx * 6, shipFrom.y, shipFrom.z + ddz * 6, dir, 4);
    const lx = (a, o) => ddx ? sx + a * ddx : sx + o, lz = (a, o) => ddx ? sz + o : sz + a * ddz;
    piece(Math.min(lx(-half, -3), lx(half, 3)), sy - 1, Math.min(lz(-half, -3), lz(half, 3)), Math.max(lx(-half, -3), lx(half, 3)), sy + 14, Math.max(lz(-half, -3), lz(half, 3)), (X, Y, Z) => {
      const a = ddx ? (X - sx) * ddx : (Z - sz) * ddz, o = ddx ? Z - sz : X - sx, k = Y - sy, w = a > 8 ? 1 : a < -9 ? 2 : 3;
      if (Math.abs(a) > half) return SKIP;
      if (k === -1) return Math.abs(a) <= 6 && Math.abs(o) <= 1 ? M.wall : SKIP;
      if (k === 0) return Math.abs(o) <= w ? M.floor : SKIP;
      if (k <= 2 && Math.abs(o) === w) return M.wall;
      if (k > 2 && k <= 14 && a === 0 && o === 0) return M.log;
      if (k >= 6 && k <= 12 && a === 1 && Math.abs(o) <= 3 - ((k - 6) >> 2)) return M.wool;
      if (k === 1 && a === half && o === 0) return M.rod;                  // the prow lamp that is not a lamp
      return k <= 3 ? 0 : SKIP;
    });
    const wx = lx(-8, 0), wz = lz(-8, 0);
    plan.op(wx, sy + 1, wz, wx, sy + 1, wz, c => c.set(wx, sy + 1, wz, B.chest), 2); plan.mark(wx, sy + 1, wz, { t: 'chest', table: 'void_ship', kind: 'void_ship' });
    const ux = lx(-6, 1), uz = lz(-6, 1);
    plan.op(ux, sy + 1, uz, ux, sy + 1, uz, c => c.set(ux, sy + 1, uz, B.chest), 2); plan.mark(ux, sy + 1, uz, { t: 'chest', table: 'void_city', kind: 'void_city' });
    tablets.push([lx(-8, 1), sy + 1, lz(-8, 1)]);
    shells.push([lx(4, 0), sy + 1, lz(4, 0)]);
    plan.ship = { x: sx, y: sy, z: sz };
    bb = Math.max(bb, Math.abs(sx - cx) + half + 1, Math.abs(sz - cz) + half + 1);
  }
  // the closed-eye mural in the base house
  const mural = MURALS.closed_eye;
  for (let r = 0; r < 5; r++) for (let k = 0; k < 5; k++) { if (mural[4 - r][k] !== 'G') continue; const x = cx - 2 + k, y = base + 1 + r, z = cz - 5; plan.op(x, y, z, x, y, z, c => c.set(x, y, z, M.vp), 2); }
  for (const [x, y, z] of chests) { plan.op(x, y, z, x, y, z, c => c.set(x, y, z, B.chest), 2); plan.mark(x, y, z, { t: 'chest', table: 'void_city', kind: 'void_city' }); }
  for (const [x, y, z] of tablets) { plan.op(x, y, z, x, y, z, c => c.set(x, y, z, B.lore_tablet), 2); plan.mark(x, y, z, { t: 'lore', altar: true }); }
  plan.shellSpots = shells;
  plan.top = mainTop;
  site.r = bb + 1; plan.extent = bb;
  plan.piece({ x0: cx - bb, y0: base, z0: cz - bb, x1: cx + bb, y1: mainTop + 8, z1: cz + bb }, 'void_city');
  return plan;
}
