// The far rays of the echoes (audio/echoes.js), pure and import-free so the acoustics worker
// (audio/acousticsworker.js) runs the very same code: the ray set, the march with its face search, the sampler.
export const SPEED = 343;              // m/s; a block is a metre
export const RANGE = 300;              // blocks a ray travels
export const ROOM = 8;                 // hits nearer than this are the room (acoustics.js), not an echo
export const AZ = 16, ELEV = [0, 0.12];
export const RAYS = ELEV.flatMap((e, j) => Array.from({ length: AZ }, (_, i) => {
  const a = (i + j * 0.5) * 2 * Math.PI / AZ, n = Math.hypot(1, e);
  return { az: a, el: e, dx: Math.cos(a) / n, dy: e / n, dz: Math.sin(a) / n, i, j };
}));
// a sampler over block ids (getId: id, -1 unloaded) and past them a heightmap (column(x, z) -> { h }, dim 0 only):
// 0 air, -1 unknown, -2 foliage, else the surface's reflectivity 0..1 (refl(id)). budget caps the heightmap reads
export function makeSampler(getId, refl, column, dim = 0, budget = 400) {
  const cols = new Map();
  const hOf = (x, z) => {
    const k = (Math.floor(x / 4) * 4) + ',' + (Math.floor(z / 4) * 4);
    let h = cols.get(k);
    if (h === undefined) { h = null; if (budget-- > 0) try { h = column(Math.floor(x), Math.floor(z))?.h ?? null; } catch { h = null; } cols.set(k, h); }
    return h;
  };
  return (x, y, z) => {
    const id = getId(x, y, z);
    if (id >= 0) return id === 0 ? 0 : refl(id);
    if (!column || dim !== 0) return -1;
    const h = hOf(x, z); if (h == null) return -1;
    return y < h ? 0.75 : 0;         // terrain past the loaded world: stone and earth
  };
}
// one ray from the head: the first big surface past the room, { d, h (0..4 how tall the face stands), r, leaf }
export function castRay(sample, x, y, z, ray, max = RANGE) {
  let t = 1, leaf = 0, tp = 0;
  while (t <= max) {
    let px = x + ray.dx * t, py = y + ray.dy * t, pz = z + ray.dz * t, s = sample(px, py, pz);
    if (s > 0 && t - tp > 1) {        // the coarse steps overshoot: find the face to within half a block
      let lo = tp, hi = t, sh = s;
      while (hi - lo > 0.5) { const m = (lo + hi) / 2, v = sample(x + ray.dx * m, y + ray.dy * m, z + ray.dz * m); if (v > 0) { hi = m; sh = v; } else lo = m; }
      t = hi; s = sh; px = x + ray.dx * t; py = y + ray.dy * t; pz = z + ray.dz * t;
    }
    if (s === -1) return { d: 0, leaf };
    if (s === -2) leaf++;
    else if (s > 0) {
      if (t < ROOM) return { d: 0, leaf, room: true };
      let h = 0; for (const up of [3, 7, 14, 28]) { const u = sample(px, py + up, pz); if (u > 0 || u === -2) h++; else break; }
      // the face's normal from the solid around the hit: an echo comes back strongest from a face square to the ray
      const st = Math.max(2, t / 24), occ = (ox, oy, oz) => (sample(px + ox, py + oy, pz + oz) > 0 ? 1 : 0);
      let nx = occ(-st, 0, 0) - occ(st, 0, 0), ny = occ(0, -st, 0) - occ(0, st, 0), nz = occ(0, 0, -st) - occ(0, 0, st);
      const nl = Math.hypot(nx, ny, nz); let cos = 0.6;
      if (nl > 0) cos = Math.max(0, -(ray.dx * nx + ray.dy * ny + ray.dz * nz) / nl);
      // and how wide: a tree trunk or a post scatters, a wall or a mountain face mirrors
      const ws = Math.max(2, t / 16), wide = (1 + occ(-ray.dz * ws, 0, ray.dx * ws) + occ(ray.dz * ws, 0, -ray.dx * ws)) / 3;
      return { d: t, h, r: s * (0.15 + 0.85 * cos * cos) * wide * wide, leaf, cos, wide };
    }
    tp = t; t += t < 16 ? 1 : t < 64 ? 2 : t < 128 ? 4 : 8;
  }
  return { d: 0, leaf };
}
// the whole far probe (or a slice of it: rays i..i+n, round robin) into `into` (an array by ray index)
export function farProbe(sample, x, y, z, into = new Array(RAYS.length).fill(null), from = 0, n = RAYS.length) {
  for (let k = 0; k < n; k++) { const i = (from + k) % RAYS.length; into[i] = castRay(sample, x, y, z, RAYS[i]); }
  return into;
}
