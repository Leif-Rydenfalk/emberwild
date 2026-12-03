// Far forest, worker side (runs in the LOD worker; the drawing is src/lod/farforest.js). Leif 2026-12-03
// (docs/FOREST-DIRECTION.md): a far tree is the real tree, as its real voxels. Every tree of a far tile (cells of 8 and
// 16 blocks) is placed by the chunk's own flora decisions (flora/place.js treesFar: the candidate hash, Poisson disc,
// density, cover, species, age, shape variant, wind, slope lean, turn and mirror) and names its pooled model: the same
// trunk + crown voxels the chunk stamps there. The models are a library (lod/treelib.js), meshed once by the chunk
// mesher; a tile's trees are one flat Float32Array of (position, model, orientation), never per-tree geometry.
// The base stands on the ground the far terrain draws (the tile's own heights, bilinear), never on water or a cliff.
import { BIOMES } from '../worldgen.js';
export const FOREST_STRIDE = 5;
export function setForestColours() { /* kept for the worker's init call: the library meshes carry the real atlas tiles */ }

// the ground of a tile's texel grid d (T x T texels x 4: height, water, colour, flags; texel ti is cell ti - 1), cell
// size s, box: cell centres (stepped tiles) else corners: bilinear over the dry texels round (x, z); NaN where the
// nearest texel is water or the ground is a cliff. No tree line: the flora decides where trees grow, as up close.
export function tileGround(d, T, x0, z0, s, box, W = 4) {   // W: floats per texel (height, water first)
  const off = box ? 0.5 : 0;
  return (x, z) => {
    const fi = (x - x0) / s + 1 - off, fj = (z - z0) / s + 1 - off;
    const i = Math.floor(fi), j = Math.floor(fj);
    if (i < 0 || j < 0 || i >= T - 1 || j >= T - 1) return NaN;
    const a = fi - i, b = fj - j, k = j * T + i, kn = k + (a >= 0.5 ? 1 : 0) + (b >= 0.5 ? T : 0);
    if (d[kn * W + 1] >= 0) return NaN;   // water
    const hn = d[kn * W], H = (q) => d[q * W + 1] >= 0 ? hn : d[q * W];
    const h0 = H(k), h1 = H(k + 1), h2 = H(k + T), h3 = H(k + T + 1);
    if (Math.max(Math.abs(h1 - h0), Math.abs(h2 - h0), Math.abs(h3 - h2), Math.abs(h3 - h1)) > s * 2.5) return NaN;   // a cliff (the real trees grow on steep forest slopes: only faces past ~68 degrees stay bare)
    return (h0 * (1 - a) + h1 * a) * (1 - b) + (h2 * (1 - a) + h3 * a) * b;
  };
}

// the flora view at (x, z) from a far tile's own texels (lodworker.js sampleSteps fv: biome, climate, roads and
// settlements, surface block of each texel's sample column): the nearest texel, no terrain evaluated
export function texelView(fv, T, x0, z0, s, box) {
  const off = box ? 0.5 : 0;
  return (x, z) => {
    const i = Math.max(0, Math.min(T - 1, Math.round((x - x0) / s + 1 - off))), j = Math.max(0, Math.min(T - 1, Math.round((z - z0) / s + 1 - off)));
    return fv[j * T + i] || fv[Math.floor(T * T / 2)];
  };
}
// the flora view of a lattice point from the terrain column alone (worldgen _floraView without the road plan, the
// compositions and the castle glacis: those plan whole regions on first touch, seconds of worker time far away)
const liteView = (gen) => (x, z) => {
  const c = gen._compute(x, z), bd = BIOMES[c.biome] || {};
  const magic = bd.magic ? Math.max(0.9, c.magic || 0) : Math.min(c.magic || 0, 0.5);
  return { biome: bd.magic ? 'magical_forest' : bd.name, climate: { temp: c.T, humid: c.Hm, magic, sub: c.sub, blight: c.blight || 0, war: c.war }, noTrees: !!(c.road || c.settle > 0.05 || c.imp > 0.25), surfaceY: c.h };
};
// the trees of [x0, x0 + B) x [z0, z0 + B) on a tile's ground, each as (library model, orientation): lib is the worker's
// tree library (lod/treelib.js TreeLib); its model ids are local to the worker (the message carries their keys)
// -> Float32Array [x, y (base), z (the anchor column's centre), model, rot + 4 * mirror]* or null
// view: the flora view at a lattice point (default: the terrain column alone, liteView); texelView: the far tile's own
export function forestBlock(gen, x0, z0, B, ground, lat, lib, view = null) {
  const f = gen?.flora?.treesFar;
  if (typeof f !== 'function') return null;
  const S = 10;   // place.js FAR_STRIDE
  const t = f(gen, x0, z0, x0 + B, z0 + B, { ground, lat, cells: !!view, view: view || (typeof gen._compute === 'function' ? liteView(gen) : null), lib: lib ? (k, cols) => lib.id(k, cols) : null });
  const n = t.length / S; if (!n) return null;
  const out = new Float32Array(n * FOREST_STRIDE);
  let m = 0;
  for (let i = 0; i < n; i++) {
    const a = i * S; if (t[a + 8] < 0) continue;
    const o = m++ * FOREST_STRIDE;
    out[o] = t[a]; out[o + 1] = t[a + 1]; out[o + 2] = t[a + 2]; out[o + 3] = t[a + 8]; out[o + 4] = t[a + 9];
  }
  return m ? out.subarray(0, m * FOREST_STRIDE) : null;
}
