// Tree voxel library (LOD worker; pure, node tests import it). Leif 2026-12-03 (docs/FOREST-DIRECTION.md): "it should
// be the 1:1 real tree ... less then 1 milisecond for thousands of trees in the distance ... rendered as the real
// voxels". The chunk's trees are already a library: flora/place.js poolGet builds each (species, age, shape variant,
// wind, slope, extent, wet) trunk + crown ONCE and stamps it at every anchor in one of 8 orientations (4 turns x
// mirror). A far tree is therefore (library model, x, y, z, turn, mirror): its voxels exist once, here, and are
// meshed once by the chunk mesher itself (lod/farmesh.js: the same faces, atlas tiles and shading as a loaded chunk)
// at the voxel resolutions the far tiles need (f = 1, 2, 4 blocks per cell, the farmesh majority reduction). The
// main thread draws every far tree as an instance of its model's mesh (lod/farforest.js), never per-tree geometry.
// What is not 1:1 yet: trees on uneven ground get custom roots up close (place.js customRoots: the pooled roots here),
// a tree on a slope leans with it (sb: the far tile has no exact slope), and leaves of overlapping crowns merge in the
// chunk where here each crown is closed on its own.
import { siteSource, meshSource, packPart } from './farmesh.js';

// cols: the model's compiled column lists (roots first, trunk + crown last, as the chunk stamps them: colKey(dx, dz)
// -> [y, id, force]*; dx = (ck >> 6) - 32, dz = (ck & 63) - 32, y above the base). Later lists win where forced, earlier
// blocks stay otherwise (writeAnchor). -> a farmesh source in model coordinates (base at 0, 0, 0), or null.
export function modelSource(cols, ox = 0, oy = 0, oz = 0) {   // o: an offset (multiples of the voxel size keep the reduction's cells)
  const vox = new Map();
  for (const M of cols) {
    if (!M) continue;
    for (const [ck, a] of M) {
      const dx = (ck >> 6) - 32 + ox, dz = (ck & 63) - 32 + oz;
      for (let i = 0; i < a.length; i += 3) {
        const id = a[i + 1]; if (!id) continue;
        const k = ((dx + 64) * 1024 + (a[i] + oy + 256)) * 128 + (dz + 64);
        if (a[i + 2] || !vox.has(k)) vox.set(k, id);
      }
    }
  }
  if (!vox.size) return null;
  const secs = [], idx = new Map(); let ids = [];
  for (const [k, id] of vox) {
    const dz = (k % 128) - 64, y = (Math.floor(k / 128) % 1024) - 256, dx = Math.floor(k / 131072) - 64;
    const sk = (dx >> 4) + ',' + (y >> 4) + ',' + (dz >> 4);
    let o = idx.get(sk);
    if (o === undefined) { o = secs.length / 3 * 4096; idx.set(sk, o); secs.push(dx >> 4, y >> 4, dz >> 4); ids.push(new Uint16Array(4096)); }
    ids[o / 4096][(dx & 15) + ((dz & 15) << 4) + ((y & 15) << 8)] = id;
  }
  const flat = new Uint16Array(ids.length * 4096); ids.forEach((a, i) => flat.set(a, i * 4096)); ids = null;
  return siteSource({ secs, ids: flat, lit: null });
}

// the model meshed at f blocks per cell -> { opaque, cutout, quads, y0, y1 } (parts packed: farmesh.js packPart; positions
// relative to the tree's base column corner), or null
// The model is shifted by (16, 8, 16) blocks first (multiples of every voxel size, so the reduction's cells stay put):
// a tree then lies in one or two 16^3 mesher sections instead of up to 12 round the origin (~5x less meshing)
const OX = 16, OY = 8, OZ = 16;
export function meshModel(cols, f) {
  const src = modelSource(cols, OX, OY, OZ); if (!src) return null;
  const m = meshSource(src, f, 0, 0);
  if (!m) return null;
  for (const k of ['opaque', 'cutout']) {
    const p = m[k]; if (!p?.v) continue;
    const P = p.pos; for (let i = 0; i < P.length; i += 3) { P[i] -= OX; P[i + 1] -= OY; P[i + 2] -= OZ; }
    packPart(p);
  }
  return m;
}

// a model mesh as the GPU library takes it (lod/farforest.js): opaque and cutout parts in one list (the far trees draw
// crowns solid: no discard), one RGBA32UI texel (16 bytes) a vertex:
//   r: position in half blocks (model frame): x + 512 (10 bits) | y + 1024 (12 bits) << 10 | z + 512 (10 bits) << 22
//   g: uv as two half floats (u | v << 16; packPart's halves as they are)
//   b: lt (sky, block r, g, b: 8 bits each)      a: fx (shade * ao, anim: 8 bits each) | atlas tile << 16
// -> { v: Uint32Array, quads } or null
export const VSTRIDE = 4;
const F2H = new Float32Array(1), F2HI = new Uint32Array(F2H.buffer);
function toHalf(v) {
  F2H[0] = v; const x = F2HI[0], s = (x >>> 16) & 0x8000, e = ((x >>> 23) & 0xff) - 112, m = x & 0x7fffff;
  if (e <= 0) { if (e < -10) return s; const mm = (m | 0x800000) >> (1 - e); return s | ((mm + 0x1000) >> 13); }
  if (e >= 31) return s | 0x7c00;
  return s | ((e << 10) + ((m + 0x1000) >> 13));
}
export function packMesh(m) {
  if (!m) return null;
  const parts = ['opaque', 'cutout'].map(k => m[k]).filter(p => p && p.v);
  const nv = parts.reduce((a, p) => a + p.v, 0); if (!nv) return null;
  const out = new Uint32Array(nv * VSTRIDE);
  const q = (v, o, mx) => Math.max(0, Math.min(mx, Math.round(v * 2) + o));
  let o = 0;
  for (const p of parts) {
    const ps = p.ps || 1, P = p.pos, U = p.uv, L = p.lt, X = p.fx, Tl = p.tile;
    for (let i = 0; i < p.v; i++, o += VSTRIDE) {
      out[o] = (q(P[i * 3] / ps, 512, 1023) | (q(P[i * 3 + 1] / ps, 1024, 4095) << 10) | (q(P[i * 3 + 2] / ps, 512, 1023) << 22)) >>> 0;
      out[o + 1] = ((p.uvh ? U[i * 2] : toHalf(U[i * 2])) | ((p.uvh ? U[i * 2 + 1] : toHalf(U[i * 2 + 1])) << 16)) >>> 0;
      out[o + 2] = (L[i * 4] | (L[i * 4 + 1] << 8) | (L[i * 4 + 2] << 16) | (L[i * 4 + 3] << 24)) >>> 0;
      out[o + 3] = (X[i * 2] | (X[i * 2 + 1] << 8) | ((Tl ? Tl[i] : 0) << 16)) >>> 0;
    }
  }
  return { v: out, quads: nv / 4 };
}
// unpacked position of vertex i of a packed mesh (tests)
export const vertexPos = (v, i) => [((v[i * 4] & 1023) - 512) / 2, (((v[i * 4] >>> 10) & 4095) - 1024) / 2, ((v[i * 4] >>> 22) - 512) / 2];

// The library itself (per worker): model id -> { cols, meshes: { f -> packed mesh } }. A model id is the pooled model's
// own key (place.js poolGet), so every worker and the chunk agree on it.
export class TreeLib {
  constructor() { this.ids = new Map(); this.models = []; this.ms = 0; }
  id(key, cols) {
    let i = this.ids.get(key);
    if (i === undefined) { i = this.models.length; this.ids.set(key, i); this.models.push({ key, cols, meshes: new Map() }); }
    return i;
  }
  mesh(i, f) {
    const M = this.models[i]; if (!M) return null;
    let m = M.meshes.get(f);
    if (m === undefined) { const t0 = performance.now(); try { m = packMesh(meshModel(M.cols, f)); } catch { m = null; } this.ms += performance.now() - t0; M.meshes.set(f, m); }
    return m;
  }
}
