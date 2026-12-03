// Far forest, worker side (runs in the LOD worker; the drawing is src/lod/farforest.js). The Chlorophyll idea (Toni
// Macaroni's renderer, Leif 2026-12-03: "implement our lod system like they do ... millions and millions of trees";
// "every tree too. all objects in the world as lod. but this time the lod is pixelart") on our WebGL2 far pass: every
// tree of a far tile (cells of 8 and 16 blocks, ~770 to ~1540 blocks out) is placed by the real flora decisions
// (flora/place.js treesFar: the same candidate hash, Poisson disc, density, cover, species, age and pooled model size
// as the chunk's own tree), so a far tree stands where its voxel tree will and has its height and reach. No per-tree
// objects: a tile's trees are one flat Float32Array, drawn as instances of one small voxel tree.
// The base stands on the ground the far terrain draws (the tile's own heights, bilinear), never on water, rock faces
// or above the tree line (same rules as the tile's colours, lodworker.js).
// -> Float32Array [x, y (base), z, top (height), reach (negative: conifer), leaves rgb (packed 8:8:8), log rgb]*
export const FOREST_STRIDE = 7;
let COL = null;
export function setForestColours(c) { COL = c; }
const pack = (id, o) => {
  if (!COL || COL[id * 6 + o] === undefined) return 0x3a6a2a;
  const c = (v) => Math.max(0, Math.min(255, Math.round(v * 255)));
  return c(COL[id * 6 + o]) * 65536 + c(COL[id * 6 + o + 1]) * 256 + c(COL[id * 6 + o + 2]);
};
const hash = (x, z) => { let k = (x * 374761393 + z * 668265263) | 0; k = Math.imul(k ^ (k >>> 13), 1274126177); return ((k ^ (k >>> 16)) >>> 0) / 4294967296; };

// the ground of a tile's texel grid d (T x T texels x 4: height, water, colour, flags; texel ti is cell ti - 1), cell
// size s, box: cell centres (stepped tiles) else corners. snow: the snow line (trees stop 20-50 below it)
export function tileGround(d, T, x0, z0, s, box, snow) {
  const off = box ? 0.5 : 0;
  return (x, z) => {
    const fi = (x - x0) / s + 1 - off, fj = (z - z0) / s + 1 - off;
    const i = Math.floor(fi), j = Math.floor(fj);
    if (i < 0 || j < 0 || i >= T - 1 || j >= T - 1) return NaN;
    const a = fi - i, b = fj - j, k = j * T + i;
    const k1 = k + 1, k2 = k + T, k3 = k + T + 1;
    if (d[k * 4 + 1] >= 0 || d[k1 * 4 + 1] >= 0 || d[k2 * 4 + 1] >= 0 || d[k3 * 4 + 1] >= 0) return NaN;   // water
    const h0 = d[k * 4], h1 = d[k1 * 4], h2 = d[k2 * 4], h3 = d[k3 * 4];
    if (Math.max(Math.abs(h1 - h0), Math.abs(h2 - h0), Math.abs(h3 - h2), Math.abs(h3 - h1)) > s * 1.1) return NaN;   // a rock face (lodworker.js rock: slope over ~0.9)
    const y = (h0 * (1 - a) + h1 * a) * (1 - b) + (h2 * (1 - a) + h3 * a) * b;
    const line = Math.max(0, Math.min(1, (snow - 20 - y) / 30));
    if (line < 1 && hash(x | 0, z | 0) >= line) return NaN;   // forests thin out and stop below the snow line
    return y;
  };
}

// the trees of [x0, x0 + B) x [z0, z0 + B) on a tile's ground
export function forestBlock(gen, x0, z0, B, ground, lat) {
  const f = gen?.flora?.treesFar;
  if (typeof f !== 'function') return null;
  const t = f(gen, x0, z0, x0 + B, z0 + B, { ground, lat });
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
