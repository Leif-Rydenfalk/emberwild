// Underworld routes: the passages that join the sites into one network and to the surface.
//   tunnel    3 wide, 4 high, rough; timber props in the shallow band, a torch now and then
//   road      5 wide, 5 high, paved, lamps on posts (between inhabited places)
//   rail      3 wide, 4 high, an old trackway down the middle (deep lines between far places)
//   flooded   3 wide, 5 high, a wading channel of water down the middle where the way runs level
//   carved    5 wide, 6 high, rough and dark (the abyss)
//   shaft     a 5x5 spiral stair (real stairs round a newel) between levels; level tunnels to both gates
//   stairway  switchback stairs, legs of 18 at 1:1
//   entrance  a shaft from the highest node up to a well-head on dry ground
// A path is a polyline rasterised into 4-connected steps; the carve is the union of square cross-sections per
// column (lo..hi), so the floor is always one block under the lowest air of the column. Where the floor (or
// the block under it) is open (a natural cave, a cavern, a chasm) it is decked: the route becomes a bridge.
// Fluids touching the carve are sealed with rock. Stairs soften every one-block step along the way.
import { BY_NAME as B } from '../blocks.js';
import { H, Rand } from '../structgen/core.js';
import { id, isOpen, isFluid } from './kit.js';

const STYLE = {
  tunnel: { hw: 1, ht: 4, floor: null, props: true, torch: 16 },
  road: { hw: 2, ht: 5, floor: 'polished_duskstone', lamp: 12 },
  rail: { hw: 1, ht: 4, floor: null, rail: true },
  flooded: { hw: 1, ht: 5, floor: 'mossy_stone_bricks', water: true },
  carved: { hw: 2, ht: 6, floor: null },
  shaft: { hw: 1, ht: 4, floor: null },
  stairway: { hw: 1, ht: 5, floor: 'stone_bricks' },
  entrance: { hw: 1, ht: 4, floor: null, torch: 12 },
};
const DIR4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const dirIndex = (dx, dz) => dx > 0 ? 0 : dx < 0 ? 1 : dz > 0 ? 2 : 3;

// 4-connected raster of a polyline of [x, y, z] points (y linear along each leg)
export function raster(pts) {
  const out = [];
  for (let i = 0; i + 1 < pts.length; i++) {
    let [x, y0, z] = pts[i].map(Math.round); const [x1, y1, z1] = pts[i + 1].map(Math.round);
    const dx = Math.abs(x1 - x), dz = Math.abs(z1 - z), sx = Math.sign(x1 - x), sz = Math.sign(z1 - z), n = dx + dz;
    let err = dx - dz, k = 0;
    if (!out.length) out.push([x, y0, z]);
    while (x !== x1 || z !== z1) {
      if (2 * err > -dz && x !== x1 && (2 * err >= dz || z === z1 || err > 0)) { err -= dz; x += sx; } else { err += dx; z += sz; }
      k++;
      out.push([x, Math.round(y0 + (y1 - y0) * (k / Math.max(1, n))), z]);
    }
    // a vertical leg (same column): step it as a ladder of samples (only for short drops)
    if (n === 0 && y1 !== y0) out.push([x, y1, z]);
  }
  return out;
}

// the footprint: column -> [lo, hi] of carved air; and the samples (for decoration)
function footprint(samples, hw, ht) {
  const F = new Map();
  for (const [x, y, z] of samples) for (let a = -hw; a <= hw; a++) for (let b = -hw; b <= hw; b++) {
    const k = (x + a) * 65536 + (z + b), f = F.get(k);
    if (!f) F.set(k, [y, y + ht - 1, x + a, z + b]); else { if (y < f[0]) f[0] = y; if (y + ht - 1 > f[1]) f[1] = y + ht - 1; }
  }
  return F;
}
const colKey = (x, z) => x * 65536 + z;

// carve + seal + deck + decorate a set of samples, in chunks of 24 (tight op boxes)
function paintPath(plan, samples, st, M, o = {}) {
  if (!samples.length) return;
  const F = footprint(samples, st.hw, st.ht), seed = o.seed || 0, centre = new Set(samples.map(([x, , z]) => colKey(x, z)));
  const side = (x, z) => !centre.has(colKey(x, z));   // posts, props and lamps never stand on the walking line
  const cols = [...F.values()];
  // chunk the columns spatially through the sample order: each sample owns its square's columns once
  const CH = 24, owned = new Set();
  for (let i0 = 0; i0 < samples.length; i0 += CH) {
    const list = [];
    for (let i = i0; i < Math.min(samples.length, i0 + CH); i++) {
      const [x, , z] = samples[i];
      for (let a = -st.hw; a <= st.hw; a++) for (let b = -st.hw; b <= st.hw; b++) { const k = colKey(x + a, z + b); if (owned.has(k)) continue; owned.add(k); list.push(F.get(k)); }
    }
    if (!list.length) continue;
    let x0 = 1e9, y0 = 1e9, z0 = 1e9, x1 = -1e9, y1 = -1e9, z1 = -1e9;
    for (const [lo, hi, x, z] of list) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); y0 = Math.min(y0, lo); y1 = Math.max(y1, hi); }
    // L0 carve the air
    plan.op(x0, y0, z0, x1, y1, z1, c => { for (const [lo, hi, x, z] of list) for (let y = Math.max(lo, c.y0); y <= Math.min(hi, c.y1); y++) c.set(x, y, z, 0); }, 0);
    // L1 floor (paved or decked where open), ceiling and walls sealed against fluids
    plan.op(x0 - 1, y0 - 2, z0 - 1, x1 + 1, y1 + 1, z1 + 1, c => {
      for (const [lo, hi, x, z] of list) {
        if (c.inside(x, lo - 1, z)) { const v = c.get(x, lo - 1, z); if (isOpen(v)) c.set(x, lo - 1, z, M.deck); else if (st.floorId) c.set(x, lo - 1, z, st.floorId); }
        if (c.inside(x, lo - 2, z) && isOpen(c.get(x, lo - 2, z))) c.set(x, lo - 2, z, M.deck);
        if (c.inside(x, hi + 1, z) && isFluid(c.get(x, hi + 1, z))) c.set(x, hi + 1, z, M.rock);
        for (const [dx, dz] of DIR4) {
          const nx = x + dx, nz = z + dz; if (F.has(colKey(nx, nz))) continue;
          for (let y = Math.max(lo - 1, c.y0); y <= Math.min(hi + 1, c.y1); y++) if (c.inside(nx, y, nz) && isFluid(c.get(nx, y, nz))) c.set(nx, y, nz, M.rock);
        }
      }
    }, 1);
  }
  // L2 decoration along the samples: stairs on single steps, props, lamps, rails, the flooded channel
  for (let i0 = 0; i0 < samples.length; i0 += CH) {
    const seg = samples.slice(Math.max(0, i0 - 1), Math.min(samples.length, i0 + CH + 1)), first = Math.max(0, i0 - 1);
    let x0 = 1e9, y0 = 1e9, z0 = 1e9, x1 = -1e9, y1 = -1e9, z1 = -1e9;
    for (const [x, y, z] of seg) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    const pad = st.hw + 1;
    plan.op(x0 - pad, y0 - 3, z0 - pad, x1 + pad, y1 + st.ht + 1, z1 + pad, c => {
      for (let j = 0; j < seg.length; j++) {
        const i = first + j; if (i < i0 || i >= i0 + CH) continue;
        const [x, y, z] = samples[i], nb = samples[i + 1] || samples[i - 1]; if (!nb) continue;
        const dx = Math.sign(nb[0] - x) * (samples[i + 1] ? 1 : -1), dz = Math.sign(nb[2] - z) * (samples[i + 1] ? 1 : -1);
        const px = dz ? 1 : 0, pz = dx ? 1 : 0;   // across the way
        const f = F.get(colKey(x, z)); if (!f) continue;
        const lo = f[0];
        // stairs: where the next column along the way is one higher (or lower), soften the step
        if (st.stairs !== false) for (let o2 = -st.hw; o2 <= st.hw; o2++) {
          const cx = x + px * o2, cz = z + pz * o2, a = F.get(colKey(cx, cz)), bq = F.get(colKey(cx + dx, cz + dz));
          if (!a || !bq) continue;
          if (bq[0] === a[0] + 1 && c.inside(cx, a[0], cz) && c.get(cx, a[0], cz) === 0 && !isOpen(c.get(cx, a[0] - 1, cz) ?? 0)) c.set(cx, a[0], cz, M.stair + dirIndex(dx, dz));
          else if (bq[0] === a[0] - 1 && c.inside(cx + dx, bq[0], cz + dz) && c.get(cx + dx, bq[0], cz + dz) === 0 && !isOpen(c.get(cx + dx, bq[0] - 1, cz + dz) ?? 0)) c.set(cx + dx, bq[0], cz + dz, M.stair + dirIndex(-dx, -dz));
        }
        const flat = (samples[i - 1]?.[1] ?? y) === y && (samples[i + 1]?.[1] ?? y) === y;
        if (st.rail && flat && i % 1 === 0 && c.inside(x, lo, z) && c.get(x, lo, z) === 0 && !isOpen(c.get(x, lo - 1, z))) c.set(x, lo, z, M.track);
        if (st.water && flat && samples[i - 1] && samples[i + 1] && samples[i - 2]?.[1] === y && samples[i + 2]?.[1] === y && c.inside(x, lo - 1, z) && c.inside(x, lo - 2, z)) {
          const v = c.get(x, lo - 1, z), u = c.get(x, lo - 2, z);
          let held = !isOpen(v) && !isOpen(u) && u !== -1 && lo === y;
          // every side of the channel block is the way's own level floor or solid rock: the water cannot run
          for (const [ex, ez] of DIR4) { if (!held) break; const q = F.get(colKey(x + ex, z + ez)); if (q) { if (q[0] !== y) held = false; } else { const w = c.inside(x + ex, lo - 1, z + ez) ? c.get(x + ex, lo - 1, z + ez) : -1; if (w === -1 || isOpen(w)) held = false; } }
          if (held) c.set(x, lo - 1, z, M.water);
        }
        if (st.props && i % 7 === 3 && flat && (dx === 0 || dz === 0)) {
          for (const s of [-st.hw, st.hw]) if (side(x + px * s, z + pz * s)) for (let q = lo; q < lo + st.ht - 1; q++) if (c.inside(x + px * s, q, z + pz * s)) c.set(x + px * s, q, z + pz * s, M.log);
          for (let s = -st.hw; s <= st.hw; s++) if (c.inside(x + px * s, lo + st.ht - 1, z + pz * s)) c.set(x + px * s, lo + st.ht - 1, z + pz * s, M.plank);
        }
        if (st.lamp && i % st.lamp === 5 && flat) { const s = (i / st.lamp) & 1 ? st.hw : -st.hw, lx = x + px * s, lz = z + pz * s; if (side(lx, lz) && c.inside(lx, lo, lz) && !isOpen(c.get(lx, lo - 1, lz))) { c.set(lx, lo, lz, M.fence); if (c.inside(lx, lo + 1, lz)) c.set(lx, lo + 1, lz, M.light); } }
        if (st.torch && o.lit && i % st.torch === 8 && flat) { const lx = x + px * st.hw, lz = z + pz * st.hw; if (side(lx, lz) && c.inside(lx, lo, lz) && c.get(lx, lo, lz) === 0 && !isOpen(c.get(lx, lo - 1, lz))) c.set(lx, lo, lz, M.torch); }
        if (o.rails && i % 4 === 0 && c.inside(x + px * (st.hw + 0), lo, z + pz * st.hw)) {
          for (const s of [-st.hw, st.hw]) { const rx = x + px * s, rz = z + pz * s; if (side(rx, rz) && c.inside(rx, lo - 2, rz) && c.get(rx, lo - 2, rz) === M.deck && c.inside(rx, lo - 3, rz) && isOpen(c.get(rx, lo - 3, rz)) && c.get(rx, lo, rz) === 0) c.set(rx, lo, rz, M.fence); }
        }
      }
    }, 2);
  }
}

// a 5x5 spiral stair (centre sx, sz) from yLow (first air of the bottom landing) to yHigh (first air of the
// top landing); openings (3 wide, 3 high) at the bottom toward dLow and at the top toward dHigh;
// walls forced (a stone column through any cave it crosses), a roof unless `open` (the well-head adds its own)
const RING = [[-1, -1], [0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0]];
const RDIR = [0, 0, 2, 2, 1, 1, 3, 3];
function spiral(plan, sx, sz, yLow, yHigh, dLow, dHigh, M, o = {}) {
  const top = yHigh + (o.wallTop ?? 3);
  plan.op(sx - 2, yLow - 1, sz - 2, sx + 2, top + 1, sz + 2, c => {
    for (let y = Math.max(c.y0, yLow - 1); y <= Math.min(c.y1, top + 1); y++) for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) {
      const x = sx + a, z = sz + b, wall = Math.abs(a) === 2 || Math.abs(b) === 2;
      if (y === top + 1) { if (!o.open) c.set(x, y, z, M.wall); continue; }
      if (y === yLow - 1 || (y === yHigh - 1 && !wall)) { c.set(x, y, z, wall ? M.wall : M.floorS); continue; }   // the landings
      if (wall) {
        const at = (d, y0) => y >= y0 && y <= y0 + 2 && ((d === 0 && a === 2 && Math.abs(b) <= 1) || (d === 1 && a === -2 && Math.abs(b) <= 1) || (d === 2 && b === 2 && Math.abs(a) <= 1) || (d === 3 && b === -2 && Math.abs(a) <= 1));
        c.set(x, y, z, at(dLow, yLow) || at(dHigh, yHigh) ? 0 : M.wall);
        continue;
      }
      if (!a && !b) { c.set(x, y, z, y < yHigh - 1 ? M.trim : 0); continue; }
      const k = RING.findIndex(([p, q]) => p === a && q === b), step = ((y - yLow) % 8 + 8) % 8;
      c.set(x, y, z, y < yHigh - 1 && k === step ? M.stair + RDIR[k] : 0);
    }
    if (o.lamp) { const lx = sx + 1, lz = sz + 1, ly = yHigh + 2; if (c.inside(lx, ly, lz)) c.set(lx, ly, lz, M.light); }
  }, 1);
  return { low: [sx + DIR4[dLow][0] * 3, yLow, sz + DIR4[dLow][1] * 3], high: [sx + DIR4[dHigh][0] * 3, yHigh, sz + DIR4[dHigh][1] * 3] };
}

// a spot for a vertical link: near `p` along dir, clear of the given boxes (xz, padded)
function clearSpot(p, dir, boxes, rng, w = 4) {
  for (let t = 0; t < 24; t++) {
    const d = 9 + t * 2 + rng.int(0, 3), side = (rng.f() - 0.5) * (8 + t * 3);
    const x = Math.round(p[0] + dir[0] * d + (dir[1] ? side : 0)), z = Math.round(p[2] + dir[1] * d + (dir[0] ? side : 0));
    if (boxes.every(b => !b || x + w < b.x0 || x - w > b.x1 || z + w < b.z0 || z - w > b.z1)) return [x, z];
  }
  return [Math.round(p[0] + dir[0] * 9), Math.round(p[2] + dir[1] * 9)];
}
const facing = (from, to) => { const dx = to[0] - from[0], dz = to[2] - from[2]; return Math.abs(dx) >= Math.abs(dz) ? (dx > 0 ? 0 : 1) : (dz > 0 ? 2 : 3); };

export function planRoute(plan, e, g) {
  const st0 = STYLE[e.style] || STYLE.tunnel, rng = new Rand(e.id, 32651, g.seed), band = e.a.band;
  const rockName = band.fam?.rock || 'stone';
  const M = {
    rock: id(rockName, 'stone'), deck: id(e.style === 'road' ? 'polished_duskstone' : e.style === 'rail' || e.style === 'tunnel' ? 'oak_planks' : 'stone_bricks'), wall: id('stone_bricks'), trim: id('polished_duskstone'),
    floorS: id('stone_bricks'), stair: id('stone_brick_stairs_0'), log: id('oak_log'), plank: id('oak_planks'), fence: id('oak_fence'), light: id('deep_lantern', 'old_lantern'),
    torch: id('torch'), track: id('mine_track'), water: id('water'),
  };
  const st = Object.assign({}, st0, { floorId: st0.floor ? id(st0.floor) : 0, props: st0.props && band.key === 'shallow' });
  const lit = band.key === 'shallow' || (band.key === 'deep' && (e.a.role === 'folk' || e.b?.role === 'folk'));
  const opts = { seed: e.id, lit, rails: true };
  const out = (p, d, k) => [p[0] + d[0] * k, p[1], p[2] + d[1] * k];
  const A = e.from, Bp = e.to;
  plan.points = [];
  if (e.kind === 'x' || e.kind === 'z' || e.kind === 'cave') {
    const a1 = out(A, e.dirA, 8), b1 = e.dirB ? out(Bp, e.dirB, 8) : Bp;
    const L = Math.hypot(b1[0] - a1[0], b1[2] - a1[2]), ux = (b1[0] - a1[0]) / (L || 1), uz = (b1[2] - a1[2]) / (L || 1), j = Math.min(24, L * 0.15);
    const w = t => { const s = (rng.f() - 0.5) * 2 * j; return [a1[0] + (b1[0] - a1[0]) * t - uz * s, a1[1] + (b1[1] - a1[1]) * t + (st.water ? 0 : Math.round((rng.f() - 0.5) * 6)), a1[2] + (b1[2] - a1[2]) * t + ux * s]; };
    let pts = [A, a1, w(1 / 3), w(2 / 3), b1, Bp];
    if (st.water) { const ym = Math.min(A[1], Bp[1]); pts = pts.map((p, i) => i === 0 || i === pts.length - 1 ? p : [p[0], i < 3 ? A[1] : Bp[1], p[2]]); void ym; }
    const S = raster(pts);
    paintPath(plan, S, st, M, opts);
    plan.points = S;
    return plan;
  }
  // vertical links: from the upper gate out to the shaft / stairway, down (or up), out to the other end
  const boxes = [e.a?.bb, e.b?.bb];
  if (e.style === 'shaft' || e.style === 'entrance' || e.kind === 'mine') {
    const [sx, sz] = e.shaft || clearSpot(A, e.dirA, boxes, rng);
    const upper = e.kind === 'down' ? A : Bp, lower = e.kind === 'down' ? Bp : A;
    const yHigh = e.style === 'entrance' ? e.top + 1 : upper[1], yLow = lower[1];
    const sp = [sx, 0, sz];
    const dHigh = e.style === 'entrance' ? bestSide(g, sx, sz, e.top) : facing(sp, upper), dLow = facing(sp, lower);
    const ends = spiral(plan, sx, sz, yLow, yHigh, dLow, dHigh, M, { open: e.style === 'entrance', wallTop: e.style === 'entrance' ? 2 : 3, lamp: lit });
    const tun = Object.assign({}, STYLE.tunnel, { floorId: 0, props: false });
    const lowPath = raster([lower, out(lower, e.kind === 'down' ? e.dirB : e.dirA, 4), [ends.low[0], yLow, ends.low[2]]]);
    paintPath(plan, lowPath, tun, M, opts);
    if (e.style !== 'entrance') { const upPath = raster([upper, e.kind === 'down' ? out(upper, e.dirA, 4) : upper, [ends.high[0], yHigh, ends.high[2]]]); paintPath(plan, upPath, tun, M, opts); plan.points = lowPath.concat(upPath); }
    else { wellHead(plan, sx, sz, e.top, dHigh, M, band); plan.points = lowPath.concat([[ends.high[0], yHigh, ends.high[2]]]); }
    plan.shaft = { x: sx, z: sz, yLow, yHigh };
    return plan;
  }
  // stairway: switchback legs of 18 at 1:1 beside the upper gate, clear of both sites
  const dir = e.dirA, u = [dir[1], dir[0]], [sx, sz] = clearSpot(A, dir, boxes, rng, 22);
  const pts = [A, out(A, dir, 4), [sx, A[1], sz]];
  let y = A[1], x = sx, z = sz, k = 0;
  while (y > Bp[1] + 1) {
    const L = Math.min(18, y - Bp[1]), s = k & 1 ? -1 : 1;
    x += u[0] * s * L; z += u[1] * s * L; y -= L; pts.push([x, y, z]);
    if (y > Bp[1] + 1) { x += dir[0] * 4; z += dir[1] * 4; pts.push([x, y, z]); }
    k++;
  }
  pts.push(out(Bp, e.dirB, 6), Bp);
  const S = raster(pts);
  paintPath(plan, S, st, M, opts);
  plan.points = S;
  return plan;
}
// the side of a well-head that opens to the lowest ground
function bestSide(g, x, z, h) { let best = 0, bh = 1e9; for (let d = 0; d < 4; d++) { const q = g.col(x + DIR4[d][0] * 4, z + DIR4[d][1] * 4).h; if (q < bh) { bh = q; best = d; } } return best; }
// a ruined well-head over the shaft: walls 2 above the ground with the doorway, a slab roof on four posts
function wellHead(plan, sx, sz, h, d, M, band) {
  const mossy = id('mossy_cobblestone', 'cobblestone'), slab = id('stone_slab'), post = id('cobblestone_wall', 'oak_fence');
  plan.op(sx - 2, h + 1, sz - 2, sx + 2, h + 5, sz + 2, c => {
    for (const [a, b] of [[-2, -2], [2, -2], [-2, 2], [2, 2]]) { for (let y = h + 3; y <= h + 4; y++) c.set(sx + a, y, sz + b, post); }
    for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) c.set(sx + a, h + 5, sz + b, slab);
    for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) if ((Math.abs(a) === 2 || Math.abs(b) === 2) && c.get(sx + a, h + 1, sz + b) !== 0 && H(sx + a, h, sz + b, 7) < 0.3) c.set(sx + a, h + 2, sz + b, mossy);
  }, 2);
  void d; void band;
}
