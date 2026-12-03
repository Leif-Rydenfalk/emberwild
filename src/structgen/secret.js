// Secret ways (Leif 2026-11-28: "tunnels underground, mysterious secret entrances and exits, hidden layers with loot and hidden
// armouries"). Between the cellars of a settlement run hidden tunnels: the way in is a doorway in a cellar wall hung with two
// paintings (thin blocks nobody collides with: walk through the picture), a bookshelf beside it. Midway lies the hidden armoury
// (weapon racks, chests of arms, iron bars) or a hoard room; from the far end an escape tunnel runs out under the fields to a
// ladder shaft that comes up under a trapdoor in the brush beyond the houses. Every way is recorded in plan.under (entry, targets)
// so the reach test walks it, and in plan.secrets for the report. Uses below.js (tunnel, ladderShaft) and interior.js (furnish).
import { BY_NAME as B } from '../blocks.js';
import { H, DIRS } from './core.js';
import { tunnel, ladderShaft, under, chestFor } from './below.js';
import { furnish } from './interior.js';

const PAINT = () => ['vale', 'king', 'ship', 'hunt'].map(n => [B['painting_' + n + '_x'], B['painting_' + n + '_z']]).filter(p => p[0] !== undefined);

// o: { outer (radius from (cx, cz) nothing may pass), cx, cz, max (pairs), living }
export function secretWays(plan, P, story, rng, o = {}) {
  const cellars = (plan.cellars || []).filter(c => c.x1 - c.x0 >= 2 && c.z1 - c.z0 >= 2);
  if (cellars.length < 1) return null;
  const T = plan.T, cx = o.cx ?? plan.site.x, cz = o.cz ?? plan.site.z, outer = o.outer ?? 60, secrets = [];
  const inside = (x, z, m = 4) => Math.hypot(x - cx, z - cz) <= outer - m;
  const pairs = [];
  for (let i = 0; i < cellars.length; i++) for (let j = i + 1; j < cellars.length; j++) {
    const a = cellars[i], b2 = cellars[j], d = Math.hypot((a.x0 + a.x1) / 2 - (b2.x0 + b2.x1) / 2, (a.z0 + a.z1) / 2 - (b2.z0 + b2.z1) / 2);
    if (d >= 9 && d <= 46 && Math.abs(a.cy - b2.cy) <= 6) pairs.push([a, b2, d]);
  }
  rng.shuffle(pairs);
  const used = new Set(), max = o.max ?? 2;
  for (const [a, b2] of pairs) {
    if (secrets.length >= max) break;
    if (used.has(a) || used.has(b2)) continue;
    used.add(a); used.add(b2);
    const y = Math.min(a.cy, b2.cy);
    // the doorway: the cellar's wall cell nearest the other cellar, on the side facing it
    // the doorway's inner cell never on the cellar's stair run (houses.js / below.js cellar stairs): slide along that wall off it
    const onRun = (c, x, z) => (c.runCells || []).some(([a2, b3]) => Math.abs(a2 - x) + Math.abs(b3 - z) <= 1) || (c.runCells && c.runCells.length && Math.abs(c.x1 - x) + Math.abs(c.z0 - z) <= 1);
    const door = (c, toward) => { const r = door0(c, toward); if (!onRun(c, ...r.in)) return r; const [ux, uz] = DIRS[r.d], n = ux ? c.z1 - c.z0 : c.x1 - c.x0;
      for (let k = 0; k <= n; k++) { const a2 = ux ? c.z1 - k : c.x0 + k, i2 = ux ? [r.in[0], a2] : [a2, r.in[1]]; if (!onRun(c, ...i2)) return { in: i2, wall: ux ? [r.wall[0], a2] : [a2, r.wall[1]], d: r.d }; }
      return r; };
    const door0 = (c, toward) => { const mx = (c.x0 + c.x1) >> 1, mz = (c.z0 + c.z1) >> 1, dx = toward[0] - mx, dz = toward[1] - mz; const d = Math.abs(dx) >= Math.abs(dz) ? (dx > 0 ? 0 : 1) : (dz > 0 ? 2 : 3), [ux, uz] = DIRS[d]; return { in: [ux ? (ux > 0 ? c.x1 : c.x0) : mx, uz ? (uz > 0 ? c.z1 : c.z0) : mz], wall: [ux ? (ux > 0 ? c.x1 + 1 : c.x0 - 1) : mx, uz ? (uz > 0 ? c.z1 + 1 : c.z0 - 1) : mz], d }; };
    const ca = [(a.x0 + a.x1) >> 1, (a.z0 + a.z1) >> 1], cb = [(b2.x0 + b2.x1) >> 1, (b2.z0 + b2.z1) >> 1];
    const da = door(a, cb), db = door(b2, ca);
    // the tunnel between the two walls (below.js: lined, props); a step down where one cellar lies deeper
    const pts = tunnel(plan, da.wall[0], da.wall[1], db.wall[0], db.wall[1], y, P, { xFirst: H(ca[0], 1, ca[1], P.seed) < 0.5, noProps: true });
    for (const [c, d, cy] of [[a, da, a.cy], [b2, db, b2.cy]]) {
      if (cy > y) for (let q = y; q < cy; q++) plan.op(d.wall[0], q, d.wall[1], d.wall[0], q + 3, d.wall[1], c2 => { c2.set(d.wall[0], q, d.wall[1], B.ladder); c2.box(d.wall[0], q + 1, d.wall[1], d.wall[0], q + 3, d.wall[1], 0); }, 1);
      hiddenDoor(plan, d, cy, P);
    }
    // the hidden room off the middle: an armoury (racks, chests of arms, bars) or a hoard
    const mid = pts[pts.length >> 1], side = DIRS[(pts.length > 2 && pts[(pts.length >> 1) + 1][0] !== mid[0]) ? 2 : 0];
    const rx = mid[0] + side[0] * 4, rz = mid[1] + side[1] * 4, hoard = H(rx, 2, rz, P.seed) < 0.3;
    if (inside(rx, rz, 6)) {
      tunnel(plan, mid[0] + side[0], mid[1] + side[1], rx - side[0] * 3, rz - side[1] * 3, y, P, { noProps: true });
      plan.op(rx - 3, y - 1, rz - 3, rx + 3, y + 4, rz + 3, c => c.box(rx - 3, y - 1, rz - 3, rx + 3, y + 4, rz + 3, (x, q, z) => {
        const e = Math.abs(x - rx) === 3 || Math.abs(z - rz) === 3 || q === y - 1 || q === y + 4;
        if (e && q >= y && q <= y + 2 && x === rx - side[0] * 3 && z === rz - side[1] * 3) return 0;   // the doorway
        return e ? (q === y - 1 ? P.rough(x, q, z) : P.stone(x, q, z)) : 0;
      }), 0);
      // the way in stays open whatever the furniture did (late layer)
      plan.op(Math.min(mid[0], rx), y, Math.min(mid[1], rz), Math.max(mid[0], rx), y + 2, Math.max(mid[1], rz), c => { for (let k = 0; k <= 5; k++) { const x = mid[0] + side[0] * k, z = mid[1] + side[1] * k; if (Math.abs(x - rx) > 2 && side[0] || Math.abs(z - rz) > 2 && side[1]) { for (let q = y; q <= y + 2; q++) c.set(x, q, z, 0); } else { c.set(x, y, z, 0); c.set(x, y + 1, z, 0); } } }, 3);
      const hStory = Object.assign({}, story, { flags: Object.assign({}, story.flags || {}, { bars: true }) });
      furnish(plan, P, rng.sub(3), { x0: rx - 2, z0: rz - 2, x1: rx + 2, z1: rz + 2, y: y - 1, h: 4, doors: [[rx - side[0] * 2, rz - side[1] * 2]] }, hoard ? 'treasury' : 'armoury', hStory, { noScene: true, rich: 0.8 });
      // the racks and the chests the room is for (the table decides the arms: index.js LOOT_ROOM armoury / treasury)
      plan.op(rx - 2, y, rz - 2, rx + 2, y + 2, rz + 2, c => {
        for (const [ox, oz] of [[-2, -2], [2, -2], [-2, 2], [2, 2]]) { c.soft(rx + ox, y, rz + oz, B.weapon_rack ?? P.W.planks); c.soft(rx + ox, y + 1, rz + oz, hoard ? (B.gold_block ?? P.W.planks) : (B.iron_bars ?? P.W.fence)); }
        const cb2 = chestFor(story, H(rx, 3, rz, P.seed)); c.soft(rx + 2 * side[0], y, rz + 2 * side[1], cb2);
      }, 2);
      plan.mark(rx + 2 * side[0], y, rz + 2 * side[1], { t: 'chest', table: hoard ? 'treasury' : 'armoury', kind: plan.kind, rotten: false, hidden: true });
      if (story.living && !hoard) plan.mark(rx, y, rz, { t: 'spawn', mob: 'guard', n: 1, home: true });   // a bellward keeps the armoury
    }
    // the escape: from the far cellar's tunnel mouth out under the fields to a shaft that comes up in the brush
    let exit = null;
    { const ang = Math.atan2(cb[1] - cz, cb[0] - cx) + (H(cb[0], 4, cb[1], P.seed) - 0.5) * 1.2, L = Math.min(outer - 8, Math.hypot(cb[0] - cx, cb[1] - cz) + 16 + Math.floor(H(cb[0], 5, cb[1], P.seed) * 14));
      const ex = Math.round(cx + Math.cos(ang) * L), ez = Math.round(cz + Math.sin(ang) * L);
      if (inside(ex, ez, 5) && !(T.water(ex, ez) > T.ground(ex, ez)) && T.ground(ex, ez) > y + 4) {
        const ep = tunnel(plan, db.wall[0], db.wall[1], ex, ez, y, P, { collapse: story.living ? 0 : 0.04 });
        ladderShaft(plan, ex, ez, y, T.ground(ex, ez) + 1, P, { hidden: true });
        // the shaft lines its sides in stone: the passage's last cell is opened again so the way reaches the ladder
        if (ep.length >= 2) { const [lx, lz] = ep[ep.length - 2]; plan.op(lx, y, lz, lx, y + 2, lz, c => c.box(lx, y, lz, lx, y + 2, lz, 0), 2); }
        // the brush that hides the trapdoor
        plan.op(ex - 1, T.ground(ex, ez) + 1, ez - 1, ex + 1, T.ground(ex, ez) + 2, ez + 1, c => { for (const [ox, oz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const g = c.ground(ex + ox, ez + oz); c.soft(ex + ox, g + 1, ez + oz, B.oak_leaves); } }, 2);
        exit = [ex, T.ground(ex, ez) + 1, ez];
      }
    }
    const targets = [[mid[0], y, mid[1]]]; if (inside(rx, rz, 6)) targets.push([rx - side[0] * 2, y, rz - side[1] * 2]); if (exit) targets.push([exit[0], y, exit[2]]);
    under(plan).push({ name: 'secret_way', entry: [da.in[0], a.cy, da.in[1]], targets });
    secrets.push({ from: ca, to: cb, y, armoury: inside(rx, rz, 6) ? (hoard ? 'hoard' : 'armoury') : null, exit });
  }
  plan.secrets = (plan.secrets || []).concat(secrets);
  return secrets;
}

// the doorway in a cellar wall, hung with paintings (walk through them), a bookshelf to one side; the wall cell's floor is kept
function hiddenDoor(plan, d, cy, P) {
  const [wx, wz] = d.wall, axisZ = d.d < 2, pics = PAINT(), pick = k => pics.length ? pics[Math.floor(H(wx, k, wz, P.seed) * pics.length)][axisZ ? 1 : 0] : 0;
  const [ux, uz] = DIRS[d.d], sx = uz !== 0 ? 1 : 0, sz = ux !== 0 ? 1 : 0;
  plan.op(wx - 1, cy - 1, wz - 1, wx + 1, cy + 2, wz + 1, c => {
    c.set(wx, cy - 1, wz, P.rough(wx, cy - 1, wz));
    c.set(wx, cy, wz, pick(1) || 0); c.set(wx, cy + 1, wz, pick(2) || 0); c.set(wx, cy + 2, wz, P.stone(wx, cy + 2, wz));
    // the cells either side of the picture stay open: the one inside the cellar (the tunnel's lining may have stoned it) and the first tunnel cell
    for (const [x, z] of [[wx - ux, wz - uz], [wx + ux, wz + uz]]) { c.set(x, cy, z, 0); c.set(x, cy + 1, z, 0); if (c.get(x, cy - 1, z) === 0) c.set(x, cy - 1, z, P.rough(x, cy - 1, z)); }
    c.soft(wx - ux + sx, cy, wz - uz + sz, B.bookshelf ?? P.W.planks); c.soft(wx - ux + sx, cy + 1, wz - uz + sz, B.bookshelf ?? P.W.planks);   // the shelf inside, beside the picture
  }, 3);
}
