// Horizon occlusion (rendering owner, 2026-11-29). Far detail behind a hill costs vertex work on every frame: the 1:1 surface
// ring alone is 2-6 M triangles on Leif's M1. The LOD worker (which owns a WorldGen) computes a horizon table around an eye
// from the exact ground heights of the generator; the main thread hides ring patches, castles and LOD tiles whose whole box
// lies under it. Pure functions (tested in test/horizon.test.mjs).
//
// Conservative by construction, for any eye within R blocks of the eye the table was made for:
// - occluders: ground only (WorldGen.col h: terrain, never trees or buildings), each 8-block cell its LOWEST corner minus a
//   margin, seen from the eye raised by R and pushed R further away: (h - ey - R) / (d + R) is the least tangent that ground
//   can have from anywhere in that ball;
// - an azimuth bin takes the LOWER of the two rays on its edges (terrain between rays of one bin is not assumed high);
// - a box is hidden only if its highest point seen from the eye lowered by R and pulled R nearer, (ytop - ey + R) / (d - R),
//   is under the horizon of every bin it spans, counting only the ground nearer than the box;
// - the main thread drops the table (shows everything) as soon as the eye leaves the ball, until a new one arrives, and never
//   uses one made with the eye under the ground (caves: sight lines run through hollow rock). Known limit: a tunnel or arch
//   right through a ridge could show a sliver of what the ridge hides.
export const AZ = 512;                     // azimuth bins
export const DIST = (() => { const a = []; for (let d = 12; d < 2400; d *= 1.06) a.push(Math.round(d)); return a; })();   // sample distances
export const K = DIST.length;
export const R_EYE = 6;                    // the table holds for any eye within this many blocks of where it was made
const CELL = 8, MARGIN = 3;

// a cached ground-height function over 8-block cells: the lowest of the cell's 4 corners (minus a margin)
export function cellHeights(colH, cap = 400000) {
  const m = new Map();
  return (x, z) => {
    const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL), k = cx * 1048576 + cz;
    let v = m.get(k);
    if (v === undefined) {
      const x0 = cx * CELL, z0 = cz * CELL;
      v = Math.min(colH(x0, z0), colH(x0 + CELL, z0), colH(x0, z0 + CELL), colH(x0 + CELL, z0 + CELL)) - MARGIN;
      if (m.size > cap) m.clear();
      m.set(k, v);
    }
    return v;
  };
}

// -> Float32Array(AZ * K): per bin the running maximum of the conservative ground tangent up to sample k
export function computeHorizon(hAt, ex, ey, ez, R = R_EYE) {
  const ray = new Float32Array(K);
  const first = new Float32Array(K), prev = new Float32Array(K), out = new Float32Array(AZ * K);
  for (let a = 0; a <= AZ; a++) {
    const t = (a % AZ) / AZ * Math.PI * 2, dx = Math.cos(t), dz = Math.sin(t);
    let mx = -1e9;
    for (let k = 0; k < K; k++) {
      const d = DIST[k], h = hAt(ex + dx * d, ez + dz * d);
      const tan = (h - ey - R) / (d + R);
      if (tan > mx) mx = tan;
      ray[k] = mx;
    }
    if (a === 0) first.set(ray);
    if (a > 0) { const b = a - 1, o = b * K; for (let k = 0; k < K; k++) out[o + k] = Math.min(prev[k], ray[k]); }
    prev.set(a === AZ ? first : ray);
  }
  return out;
}

// is the box (x0..x1, z0..z1, top ytop) under the horizon H made at (ex, ey, ez)? Boxes that contain or touch the eye's
// surroundings, or reach past the table's range, are never hidden
export function boxHidden(H, ex, ey, ez, x0, z0, x1, z1, ytop, R = R_EYE) {
  const nx = Math.max(x0 - ex, 0, ex - x1), nz = Math.max(z0 - ez, 0, ez - z1), dmin = Math.hypot(nx, nz);
  if (dmin < 24 + R) return false;
  const reach = dmin - R;                                          // ground nearer than the box (from anywhere in the ball)
  let k = -1; for (let i = K - 1; i >= 0; i--) if (DIST[i] + R <= reach) { k = i; break; }   // occluders whose whole cell lies before it
  if (k < 0) return false;
  const tanBox = (ytop - ey + R) / Math.max(dmin - R, 1);
  // the bins the box spans (its four corners' azimuths; a box never wraps more than half a turn at dmin >= 30)
  const angs = [Math.atan2(z0 - ez, x0 - ex), Math.atan2(z0 - ez, x1 - ex), Math.atan2(z1 - ez, x0 - ex), Math.atan2(z1 - ez, x1 - ex)];
  let lo = angs[0], hi = angs[0];
  for (const g of angs) { let v = g; while (v - angs[0] > Math.PI) v -= Math.PI * 2; while (angs[0] - v > Math.PI) v += Math.PI * 2; if (v < lo) lo = v; if (v > hi) hi = v; }
  const b0 = Math.floor(lo / (Math.PI * 2) * AZ), b1 = Math.floor(hi / (Math.PI * 2) * AZ);
  for (let b = b0; b <= b1; b++) {
    const bi = ((b % AZ) + AZ) % AZ;
    if (!(tanBox < H[bi * K + k])) return false;
  }
  return true;
}
