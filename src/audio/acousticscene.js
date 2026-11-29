// One listener cell's acoustics, computed in the acoustics worker (audio/acousticsworker.js) over the Rust kernels
// (audio/acousticcore.js, core/src/acoustics.rs). Pure apart from the core, so the tests run it in node.
//   scene(C, K, req, column)   -> { at, probe, rays, flood, mouths, portals, shelter, far, ms }
//     K: { rays (acoustics.js RAYS), dirs (caves.js DIRS), refl (per-id echo reflectivity) }
//     req: { x, y, z (the head: probe, caves, far), py (portals.js head: feet + 1.6), dim, wind, far }
//     column(x, z) -> { h } | null: the generator's heightmap past the window (echoes), or null
//   paths(C, req) -> [key, propagate() answer, ...] for the occlusion queries
import { makeSampler, farProbe } from './echorays.js';
import { propagate } from './propagation.js';

export const DEFAULT_WIND = [0.8, 0.6];       // portals.js windShelter's default
export function scene(C, K, q, column = null) {
  const t0 = performance.now(), { x, y, z } = q, dim = q.dim | 0, py = q.py ?? y;
  const out = { at: [Math.floor(x), Math.floor(y), Math.floor(z)] };
  out.probe = C.probe(x, y, z, K.rays);
  out.rays = C.caveRays(x, y, z, K.dirs);
  out.flood = C.flood(x, y, z);
  out.mouths = dim === 0 ? C.mouths(x, y, z, K.dirs) : [];
  out.portals = dim === 0 ? C.portals(x, py, z) : null;
  out.shelter = dim === 0 ? C.shelter(x, py, z, q.wind || DEFAULT_WIND) : 0;
  out.far = q.far ? farProbe(makeSampler(C.get, (id) => K.refl[id], column, dim, 96), x, y, z) : null;
  out.ms = performance.now() - t0;
  return out;
}
export function paths(C, q) {
  const res = [], L = q.L, occ = C.occ;
  for (let i = 0; i < q.list.length; i += 4) {
    let r = null;
    try { r = propagate(null, L, { x: q.list[i + 1], y: q.list[i + 2], z: q.list[i + 3] }, { portal: q.portal, wet: q.wet || 0, occ }); } catch { r = null; }
    res.push(q.list[i], r);
  }
  return res;
}
