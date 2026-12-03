// The keep's outside dress (R175, R182; Leif: "bigger windows and lights outside, lanterns and balconies you can see from
// a distance", "more detailed with balconies ... more spiky ... more horrifying"): tall pointed windows are cut by keep()
// itself (windowAt here), and after the walls and rooms this adds stone balconies on corbels with a pointed doorway and
// hood, lanterns hung out from the buttresses, and spikes on the parapet (and under and out of the balconies where the
// dark holds the place).
import { BY_NAME as B } from '../blocks.js';
import { DIRS, H } from './core.js';

// a window column of a keep wall: `along` cells from the wall's corner, wall length `len`. null: plain wall; else how many
// blocks above the floor its top glass is (the middle column of a wide window rises one higher: a pointed head)
export function windowAt(along, len, bEvery, fh) {
  const mid = bEvery >> 1, m = (along % bEvery) - mid, centre = along - m, wide = bEvery >= 4 ? 1 : bEvery === 3 ? 0.5 : 0;
  if (centre < 2 || centre > len - 2 || along < 1 || along > len - 1) return null;
  const on = wide === 0.5 ? m === 0 || m === 1 : Math.abs(m) <= wide;
  if (!on) return null;
  return Math.min(fh - 1, m === 0 && wide ? 5 : 4);
}

// where the balconies go: every face but the door's, on upper floors with room for a hood
export function balconySites(k) {
  const { cx, cz, hx, hz, y, nf, fh, doorDir } = k, out = [];
  for (let d = 0; d < 4; d++) {
    if (d === doorDir) continue;
    const [nx, nz] = DIRS[d], half = nx ? hz : hx;
    if (half < 4) continue;
    for (let f = 1; f < nf; f++) {
      if ((f + d) % 2 && nf > 2) continue;               // staggered: not every floor on every face
      out.push({ d, f, fy: y + f * fh, x: cx + nx * hx, z: cz + nz * hz, nx, nz, tx: nz ? 1 : 0, tz: nx ? 1 : 0 });
    }
  }
  return out;
}

export function dressKeep(plan, k) {
  const { cx, cz, hx, hz, y, nf, fh, P, D, story, doorDir } = k, living = !!story.living, evil = !!k.evil, top = y + nf * fh;
  const x0 = cx - hx, x1 = cx + hx, z0 = cz - hz, z1 = cz + hz;
  // under a bracket it hangs on its chain; the standing lantern would float half a block below the fence (R175)
  const lamp = (evil ? B.hanging_soul_lantern : B.hanging_lantern) ?? P.lantern;
  const lit = (x, q, z) => living || (evil && H(x, q, z, P.seed + 91) < 0.6) || H(x, q, z, P.seed + 92) < 0.12;
  const rail = evil ? P.bars : P.S.wall;
  const sites = balconySites(k);
  for (const s of sites) {
    const at = (a, o) => [s.x + s.tx * a + s.nx * o, s.z + s.tz * a + s.nz * o];
    const [ax, az] = at(-3, 0), [bx, bz] = at(3, 3);
    plan.op(Math.min(ax, bx), s.fy - 3, Math.min(az, bz), Math.max(ax, bx), s.fy + 7, Math.max(az, bz), c => {
      const set = (a, o, q, b) => { const [x, z] = at(a, o); if (D.keep(x, q, z, top, y)) c.set(x, q, z, b === 'stone' ? P.stone(x, q, z) : b === 'trim' ? P.trim(x, q, z) : b); };
      for (let a = -2; a <= 2; a++) for (let o = 1; o <= 2; o++) {
        set(a, o, s.fy, 'trim');
        for (let q = s.fy + 1; q <= s.fy + 3; q++) set(a, o, q, 0);
        if (o === 2 || Math.abs(a) === 2) set(a, o, s.fy + 1, rail);
      }
      for (const a of [-2, 0, 2]) { set(a, 1, s.fy - 1, 'trim'); set(a, 1, s.fy - 2, P.S.wall); set(a, 2, s.fy - 1, P.S.wall); }
      for (const a of [-2, 2]) {                                   // corner posts, a lamp or a spike on each
        set(a, 2, s.fy + 2, rail);
        const [x, z] = at(a, 2);
        set(a, 2, s.fy + 3, evil ? P.bars : lit(x, s.fy + 3, z) ? P.lantern : 0);
      }
      // the doorway, pointed, under a hood with a finial
      const h = Math.min(3, fh - 2);
      for (let a = -1; a <= 1; a++) for (let q = s.fy + 1; q <= s.fy + h; q++) set(a, 0, q, a && q === s.fy + h ? 'trim' : 0);
      for (let a = -1; a <= 1; a++) set(a, 1, s.fy + h + 1, a ? P.S.slab : 'trim');
      set(0, 1, s.fy + h + 2, 'trim'); set(0, 1, s.fy + h + 3, P.bars);
      if (evil) for (const a of [-2, 0, 2]) set(a, 3, s.fy, P.bars);   // tines jutting from the lip
    });
  }
  // lanterns hung out from the buttresses on a bracket: rows up the keep, seen from far off at night
  const bEvery = k.bEvery;
  plan.op(x0 - 2, y + 2, z0 - 2, x1 + 2, top, z1 + 2, c => {
    for (let d = 0; d < 4; d++) {
      const [nx, nz] = DIRS[d], len = nx ? z1 - z0 : x1 - x0;
      for (let along = bEvery; along < len; along += bEvery * 2) {
        const x = nx ? (nx > 0 ? x1 : x0) + nx * 2 : x0 + along, z = nz ? (nz > 0 ? z1 : z0) + nz * 2 : z0 + along;
        for (let q = y + 3 + (d === doorDir ? fh + 2 : 0); q <= top - 4; q += fh * 2) {
          if (!lit(x, q, z) || !D.keep(x, q, z, top, y) || sites.some(s => s.d === d && q >= s.fy - 3 && q <= s.fy + 7 && Math.abs(x - s.x) + Math.abs(z - s.z) <= 5)) continue;
          c.set(x, q + 1, z, P.W.fence); c.set(x - nx, q + 1, z - nz, P.W.fence); c.set(x, q, z, lamp);
        }
      }
    }
  });
  // spikes along the parapet: needles on every fourth merlon, taller where the dark holds it
  if (k.gothic || evil) plan.op(x0 - 1, top + 2, z0 - 1, x1 + 1, top + 5, z1 + 1, c => c.cols(x0 - 1, z0 - 1, x1 + 1, z1 + 1, (x, z) => {
    const ex = x === x0 - 1 || x === x1 + 1, ez = z === z0 - 1 || z === z1 + 1;
    if ((!ex && !ez) || (ex && ez) || (ex ? z - z0 : x - x0) % 4 !== 2) return;
    if (!D.keep(x, top + 2, z, top + 2, y)) return;
    c.set(x, top + 1, z, P.stone(x, top + 1, z)); c.set(x, top + 2, z, P.stone(x, top + 2, z));
    c.set(x, top + 3, z, P.bars); if (evil || H(x, 1, z, P.seed + 93) < 0.4) c.set(x, top + 4, z, P.bars);
  }));
  plan.balconies = (plan.balconies || []).concat(sites.map(s => ({ x: s.x, y: s.fy, z: s.z, nx: s.nx, nz: s.nz })));
}
