// Far forest, worker side (runs in the LOD worker; the drawing is src/lod/farforest.js). The Chlorophyll idea (Toni
// Macaroni's renderer, Leif 2026-12-03: "implement our lod system like they do ... millions and millions of trees";
// "every tree too. all objects in the world as lod. but this time the lod is pixelart") on our WebGL2 far pass: every
// tree of a far tile (cells of 8 and 16 blocks, ~770 to ~1540 blocks out) is placed by the real flora decisions
// (flora/place.js treesFar: the same candidate hash, Poisson disc, density, cover, species, age and pooled model size
// as the chunk's own tree), so a far tree stands where its voxel tree will and has its height and reach. No per-tree
// objects: a tile's trees are one flat Float32Array, drawn as instances of one small voxel tree.
// The base stands on the ground the far terrain draws (the tile's own heights, bilinear), never on water or a cliff.
// -> Float32Array [x, y (base), z, top (height), reach (negative: conifer), leaves rgb (packed 8:8:8), log rgb]*
import { BIOMES } from '../worldgen.js';
export const FOREST_STRIDE = 7;
let COL = null;
export function setForestColours(c) { COL = c; }
const pack = (id, o) => {
  if (!COL || COL[id * 6 + o] === undefined) return 0x3a6a2a;
  const c = (v) => Math.max(0, Math.min(255, Math.round(v * 255)));
  return c(COL[id * 6 + o]) * 65536 + c(COL[id * 6 + o + 1]) * 256 + c(COL[id * 6 + o + 2]);
};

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

// the flora view of a lattice point from the terrain column alone (worldgen _floraView without the road plan, the
// compositions and the castle glacis: those plan whole regions on first touch, seconds of worker time far away)
const liteView = (gen) => (x, z) => {
  const c = gen._compute(x, z), bd = BIOMES[c.biome] || {};
  const magic = bd.magic ? Math.max(0.9, c.magic || 0) : Math.min(c.magic || 0, 0.5);
  return { biome: bd.magic ? 'magical_forest' : bd.name, climate: { temp: c.T, humid: c.Hm, magic, sub: c.sub, blight: c.blight || 0, war: c.war }, noTrees: !!(c.road || c.settle > 0.05 || c.imp > 0.25), surfaceY: c.h };
};
// the trees of [x0, x0 + B) x [z0, z0 + B) on a tile's ground
export function forestBlock(gen, x0, z0, B, ground, lat) {
  const f = gen?.flora?.treesFar;
  if (typeof f !== 'function') return null;
  const t = f(gen, x0, z0, x0 + B, z0 + B, { ground, lat, view: typeof gen._compute === 'function' ? liteView(gen) : null });
  const n = t.length / 8; if (!n) return null;
  const out = new Float32Array(n * FOREST_STRIDE);
  for (let i = 0; i < n; i++) {
    const a = i * 8, o = i * FOREST_STRIDE;
    out[o] = t[a]; out[o + 1] = t[a + 1]; out[o + 2] = t[a + 2]; out[o + 3] = t[a + 3];
    out[o + 4] = t[a + 7] ? -t[a + 4] : t[a + 4];
    out[o + 5] = pack(t[a + 5] | 0, 0); out[o + 6] = pack(t[a + 6] | 0, 3);
  }
  return out;
}
