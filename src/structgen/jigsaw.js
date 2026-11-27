// Piece grammar ("jigsaw"): pieces are defined in a local frame (entry at the origin, heading +z), carry
// exit connectors, and are placed by rotation (4 headings) and mirroring so a connector meets the parent's
// exit. Collision against an occupancy grid, size limits (a bounding box), depth and count limits,
// weighted choice with per-piece maxima; exits that find no fitting piece get a cap.
import { DIRS, box } from './core.js';

const HEAD = (dx, dz) => dx > 0 ? 0 : dx < 0 ? 1 : dz > 0 ? 2 : 3;
// transform for a piece placed at world (x,y,z) with heading h and mirror m
export function frame(x, y, z, h, m) {
  const [fx, fz] = DIRS[h], rx = -fz * (m ? -1 : 1), rz = fx * (m ? -1 : 1);
  const w = (lx, ly, lz) => [x + fx * lz + rx * lx, y + ly, z + fz * lz + rz * lx];
  const dir = (d) => d === 'f' ? h : d === 'b' ? HEAD(-fx, -fz) : d === 'r' ? HEAD(rx, rz) : HEAD(-rx, -rz);
  // world box of a local box
  const wbox = (b) => { const a = w(b[0], b[1], b[2]), c = w(b[3], b[4], b[5]); return box(a[0], a[1], a[2], c[0], c[1], c[2]); };
  return { x, y, z, h, m, w, dir, wbox, fx, fz, rx, rz,
    // local stair dir: high side toward local forward / right
    sdir: (d) => dir(d) };
}

// gen: { pieces: {name: {box: [lx0,ly0,lz0,lx1,ly1,lz1], exits: [{at:[lx,ly,lz], d:'f'|'l'|'r', tag}], tag, weight, max, minDepth, build(plan, F, ctx)}},
//        cap(plan, F, ctx), maxDepth, maxPieces, bounds, occ, rng, pad }
export function jigsaw(plan, gen, start) {
  const { pieces, rng, occ } = gen, count = {}, placed = [];
  const names = Object.keys(pieces);
  const queue = [{ x: start.x, y: start.y, z: start.z, h: start.h, depth: 0, tag: start.tag || 'any', piece: start.piece }];
  const inBounds = (b) => !gen.bounds || (b.x0 >= gen.bounds.x0 && b.x1 <= gen.bounds.x1 && b.z0 >= gen.bounds.z0 && b.z1 <= gen.bounds.z1 && b.y0 >= gen.bounds.y0 && b.y1 <= gen.bounds.y1);
  while (queue.length && placed.length < (gen.maxPieces || 60)) {
    const q = queue.shift();
    let ok = null;
    const cands = q.piece ? [q.piece] : names.filter(n => { const p = pieces[n]; return (!p.max || (count[n] || 0) < p.max) && (p.minDepth || 0) <= q.depth && (!p.accepts || p.accepts.includes(q.tag)) && (!(q.depth >= (gen.maxDepth || 8)) || p.terminal); });
    // weighted order without replacement
    const pool = cands.map(n => [n, pieces[n].weight || 1]);
    while (pool.length && !ok) {
      let t = 0; for (const [, w] of pool) t += w;
      let u = rng.f() * t, k = 0; for (; k < pool.length - 1; k++) { u -= pool[k][1]; if (u <= 0) break; }
      const [n] = pool.splice(k, 1)[0], p = pieces[n];
      const params = p.params ? p.params(rng) : {};
      const lb = typeof p.box === 'function' ? p.box(params) : p.box;
      for (const m of rng.chance(0.5) ? [0, 1] : [1, 0]) {
        const F = frame(q.x, q.y, q.z, q.h, m), wb = F.wbox(lb);
        if (!inBounds(wb) || !occ.test(wb, gen.pad ?? 0) || (gen.fits && !gen.fits(wb))) continue;
        ok = { n, p, F, wb, params };
        break;
      }
    }
    if (!ok) { if (gen.cap && q.depth > 0) gen.cap(plan, frame(q.x, q.y, q.z, q.h, 0), q); continue; }
    occ.add(ok.wb, ok.n);
    plan.piece(ok.wb, ok.n);
    count[ok.n] = (count[ok.n] || 0) + 1;
    placed.push({ name: ok.n, F: ok.F, box: ok.wb, depth: q.depth, params: ok.params });
    ok.p.build(plan, ok.F, ok.params, q);
    const exits = typeof ok.p.exits === 'function' ? ok.p.exits(ok.params) : ok.p.exits || [];
    for (const e of exits) {
      if (e.p !== undefined && rng.f() > e.p) { if (gen.cap) { const [ex, ey, ez] = ok.F.w(...e.at); gen.cap(plan, frame(ex, ey, ez, ok.F.dir(e.d), 0), q); } continue; }
      const [ex, ey, ez] = ok.F.w(...e.at);
      queue.push({ x: ex, y: ey, z: ez, h: ok.F.dir(e.d), depth: q.depth + 1, tag: e.tag || 'any' });
    }
  }
  return placed;
}
