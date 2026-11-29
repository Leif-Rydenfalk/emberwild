// Far tree sprites, worker side (runs in the LOD worker; the drawing is src/lod/fartrees.js). Leif 2026-11-29: "the huge
// LOD trees need to stop; do proper pixel-art versions of the real generated meshes"; "render them at their correct size
// but as pixel art". Every tree in a near LOD tile (cells of 2-4 blocks, out to ~770 blocks) comes from flora treesIn with
// its real voxel model (the pooled trunk + crown the chunk stamps, flora/place.js poolGet): exactly the tree that stands
// there when the chunk loads. Each distinct model is drawn once into a 64 x 64 sprite, one texel per block (two for a
// tree over 64 blocks), seen from the side: the front-most block of each texel in its average texture colour (blockcolors.js,
// tint included), its top colour where the sky is open above it, a face shade (tops 1, sides 0.82) and darker toward
// the back of the crown, so the sprite keeps the crown's volume and holes. The sprite is keyed by the tree's look (leaves, log,
// shape, size class: the same key in any worker) and sent once per worker and epoch.
// -> { inst: Float32Array [x, y, z, key, mir]* , sprites: [{ key, w, h, x0, sc, data: Uint8Array(64*64*4) }] }
export const SPR = 64;
let COL = null;
export function setTreeColours(c) { COL = c; }
function lookKey(t, list) {
  let h = 2166136261 >>> 0;
  for (const v of [t.leaves | 0, t.log | 0, t.conifer ? 1 : 0, Math.round((t.top - t.y) / 4), Math.round((t.r || 0) / 3), t.giant ? 1 : 0]) h = Math.imul(h ^ v, 16777619) >>> 0;
  void list; return (h & 0x7fffff) + 1;
}
function* entries(list) { for (const M of list) if (M) yield* M; }
function raster(list) {
  let dx0 = 99, dx1 = -99, y0 = 999, y1 = -999, dz0 = 99, dz1 = -99;
  const occ = new Set();
  for (const [ck, a] of entries(list)) {
    const dx = (ck >> 6) - 32, dz = (ck & 63) - 32;
    for (let i = 0; i < a.length; i += 3) {
      const y = a[i], id = a[i + 1]; if (!id) continue;
      if (dx < dx0) dx0 = dx; if (dx > dx1) dx1 = dx; if (y < y0) y0 = y; if (y > y1) y1 = y; if (dz < dz0) dz0 = dz; if (dz > dz1) dz1 = dz;
      occ.add(((dx + 32) * 512 + (y + 256)) * 64 + (dz + 32));
    }
  }
  if (dx1 < dx0) return null;
  const W = dx1 - dx0 + 1, H = y1 - y0 + 1, sc = Math.max(1, Math.ceil(Math.max(W, H) / SPR));
  const w = Math.ceil(W / sc), h = Math.ceil(H / sc), data = new Uint8Array(SPR * SPR * 4);
  const front = new Float32Array(SPR * SPR).fill(1e9), span = Math.max(1, dz1 - dz0);
  for (const [ck, a] of entries(list)) {
    const dx = (ck >> 6) - 32, dz = (ck & 63) - 32;
    for (let i = 0; i < a.length; i += 3) {
      const y = a[i], id = a[i + 1]; if (!id || !COL || COL[id * 6] === undefined) continue;
      const u = Math.floor((dx - dx0) / sc), v = Math.floor((y - y0) / sc), p = v * SPR + u;
      if (dz >= front[p]) continue;
      front[p] = dz;
      const top = !occ.has(((dx + 32) * 512 + (y + 1 + 256)) * 64 + (dz + 32));
      const o = top ? 0 : 3, sh = (top ? 1 : 0.82) * (1 - 0.22 * (dz - dz0) / span);
      data[p * 4] = Math.min(255, COL[id * 6 + o] * sh * 255); data[p * 4 + 1] = Math.min(255, COL[id * 6 + o + 1] * sh * 255); data[p * 4 + 2] = Math.min(255, COL[id * 6 + o + 2] * sh * 255); data[p * 4 + 3] = 255;
    }
  }
  return { w, h, x0: dx0, y0, sc, data };
}
// the trees of a tile, with the sprites this worker has not sent yet in this epoch (sent: Set of keys)
export function treeSprites(gen, x0, z0, size, sent, treesIn) {
  if (!COL || typeof treesIn !== 'function') return null;
  let trees;
  try { trees = treesIn(gen, x0, z0, x0 + size, z0 + size, true); } catch { return null; }
  if (!trees.length) return null;
  const inst = new Float32Array(trees.length * 5), sprites = [], meta = new Map();
  let n = 0;
  for (const t of trees) {
    const cols = t.m?.cols; if (!cols || !cols.length || !cols[0]) continue;
    // one sprite per look (leaves, log, conifer or broadleaf, height in 4-block and reach in 3-block steps), drawn from the first real
    // model of that look: most pooled models differ only in details under a pixel at 400+ blocks, and a sprite per model
    // filled the 512 layers with one tile
    const key = lookKey(t, cols);
    let m = meta.get(key);
    if (!m) {
      if (!sent.has(key)) { const r = raster(cols); if (!r) { meta.set(key, false); continue; } sent.add(key); sprites.push(Object.assign({ key }, r)); }
      m = true; meta.set(key, m);
    }
    if (m === false) continue;
    const o = n * 5; inst[o] = t.m.ax + 0.5; inst[o + 1] = t.m.ay; inst[o + 2] = t.m.az + 0.5; inst[o + 3] = key; inst[o + 4] = t.m.mir ? 1 : 0; n++;
  }
  return n ? { inst: inst.subarray(0, n * 5), sprites } : null;
}
