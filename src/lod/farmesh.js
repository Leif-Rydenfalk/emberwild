// Far detail meshing (runs in the LOD worker; pure, so node tests run it too): real blocks meshed by the chunk
// mesher itself (editmesh.js meshLocal: the same faces, atlas tiles, shading and AO as a loaded chunk), at full
// resolution or at a reduced voxel resolution of f = 2, 4, 8 blocks per cell (Leif 2026-11-29: "Why do we need
// 600k triangles for something miles away? ... I meant 1:1 but still optimize it"): a cell of f^3 blocks takes the
// block most of its sky-facing blocks are, trunks survive as thin vertical runs, plants drop out, so a castle or a
// tree keeps its real shape with ~1/f^2 of the faces. Hidden faces never exist (the mesher only emits faces
// against open cells; interiors no ray from outside reaches are filled first, structures.js hideInteriors).
// One merged buffer per material part (opaque, cutout) per structure or surface patch, positions relative to an
// origin (float precision), plus fc: the chunk x, z of every quad (lod.js hides it where the real chunk shows).
//
// Source: { get(x, y, z) -> block id (world blocks inside the source), light(x, y, z) -> block light 0..15 or null,
//   outside(x, y, z) -> id for cells beyond the source's bounds (air, or terrain for surface skirts),
//   bx0, by0, bz0, bx1, by1, bz1 (world block bounds, inclusive), secs: list of world section coords holding blocks }
import { BLOCKS } from '../blocks.js';
import { meshLocal, tablesFor } from '../editmesh.js';
import { COLS, ATLAS_ROWS, registerTextureVariants } from '../textures.js';
import { registerOrientations } from '../orient.js';
import { registerShapes } from '../shapes.js';
import { registerBlock } from '../blocks.js';
import { setTileMap } from '../core/mesh-js.js';
import { TEX } from '../blocks.js';

// ---- the worker's block and tile tables, made to match the main thread's (same registration order as
// worker.js init; tile indices mapped by name to main's atlas, as worker.js mapTiles) ----
let ready = false, TB = null, TBF = null;
export function setupBlocks(extraBlocks, texNames) {
  if (ready) return;
  ready = true;
  try { for (const def of extraBlocks || []) registerBlock(def.id, def.name, def.opts); } catch { /* mods: best effort */ }
  try { registerTextureVariants?.(); } catch { /* the tile variants only change looks */ }
  try { registerOrientations(); } catch { /* idem */ }
  try { registerShapes(); } catch { /* idem */ }
  if (texNames && texNames.length) {
    const idx = new Map(texNames.map((n, i) => [n, i])), n = TEX.names.length, map = new Int32Array(n);
    let moved = 0;
    for (let i = 0; i < n; i++) { const j = idx.get(TEX.names[i]); map[i] = j === undefined ? i : j; if (map[i] !== i) moved++; }
    setTileMap(moved ? map : null);
  }
}
// tb: the mesher tables; far (f > 1): leaves count as opaque to their neighbours (one shell per crown, not the
// fancy leaf-pair faces a crown seen up close needs)
function tables(far) {
  const tb = tablesFor(BLOCKS, COLS || 32, ATLAS_ROWS || COLS || 32);
  if (tb !== TB) { TB = tb; TBF = null; }
  if (!far) return tb;
  if (!TBF) {
    const OPQ = tb.OPQ.slice(), LEAF = new Uint8Array(tb.LEAF.length);
    for (let i = 0; i < OPQ.length; i++) if (tb.LEAF[i]) OPQ[i] = 1;
    TBF = Object.assign({}, tb, { OPQ, LEAF });
  }
  return TBF;
}

// per id: 1 air-like (air, plants, water: open for the reduced cell), 2 log / trunk, 4 opaque cube
let KIND = null;
function kinds() {
  if (KIND && KIND.n === BLOCKS.length) return KIND.k;
  const k = new Uint8Array(Math.max(1024, BLOCKS.length));
  for (const d of BLOCKS) {
    if (!d) continue;
    if (d.name === 'air' || d.shape === 'none' || d.shape === 'cross' || d.liquid) k[d.id] = 1;
    else {
      if (/(_log|_wood|_stem|^log|trunk)/.test(d.name)) k[d.id] |= 2;
      if (d.opaque && d.shape === 'cube') k[d.id] |= 4;
    }
  }
  k[0] = 1;
  KIND = { n: BLOCKS.length, k };
  return k;
}
const OPEN = (K, b) => !b || (K[b] & 1) === 1;

// a reduced cell (f^3 blocks at cell X, Y, Z of a grid starting at world x0, y0, z0) -> its block id or 0.
// Filled when a quarter of it is solid (terrain rounds to the cell, a crown keeps its volume) or a trunk runs
// through it (f logs); the block is the commonest of those facing the sky (grass over dirt, the roof over the
// rafters), else the commonest solid; opaque cubes win close calls (no f-sized stairs)
const cnt = new Map(), vis = new Map();
function cellOf(get, f, x0, y0, z0, K) {
  cnt.clear(); vis.clear();
  let solid = 0, logs = 0, logId = 0, best = 0, bw = 0;
  for (let y = 0; y < f; y++) for (let z = 0; z < f; z++) for (let x = 0; x < f; x++) {
    const b = get(x0 + x, y0 + y, z0 + z);
    if (OPEN(K, b)) continue;
    solid++;
    if (K[b] & 2) { logs++; logId = b; }
    cnt.set(b, (cnt.get(b) || 0) + 1);
    if (OPEN(K, get(x0 + x, y0 + y + 1, z0 + z))) vis.set(b, (vis.get(b) || 0) + 1);
  }
  const f3 = f * f * f;
  if (logs >= f && logs * 3 >= solid) return logId;                 // a trunk (thin, never dropped)
  if (solid * 4 < f3 && !(f === 2 && solid >= 2 && vis.size)) return 0;
  const from = vis.size ? vis : cnt;
  for (const [b, n] of from) { const w = n * ((K[b] & 4) ? 1.5 : 1); if (w > bw) { bw = w; best = b; } }
  return best;
}

// one 2x reduction of a source -> a source in cell coordinates (cell X covers blocks 2X, 2X+1); chained for 4x, 8x
// (each level reads 8 cells of the one below, so a castle reduces in milliseconds). Memoised per 16^3 cell block.
export function reduce2(src) {
  const K = kinds(), memo = new Map(), lmemo = new Map();
  const inB = (x, y, z) => x >= src.bx0 && x <= src.bx1 && y >= src.by0 && y <= src.by1 && z >= src.bz0 && z <= src.bz1;
  const getP = (x, y, z) => inB(x, y, z) ? src.get(x, y, z) : src.outside(x, y, z);
  const key = (X, Y, Z) => ((X >> 4) * 65536 + (Z >> 4)) * 1024 + (Y >> 4) + 512, at = (X, Y, Z) => (X & 15) + ((Z & 15) << 4) + ((Y & 15) << 8);
  const bx0 = Math.floor(src.bx0 / 2), by0 = Math.floor(src.by0 / 2), bz0 = Math.floor(src.bz0 / 2), bx1 = Math.floor(src.bx1 / 2), by1 = Math.floor(src.by1 / 2), bz1 = Math.floor(src.bz1 / 2);
  const secs = new Set(), own = new Set();
  for (let i = 0; i < src.secs.length; i += 3) secs.add(Math.floor(src.secs[i] / 2) + ',' + Math.floor(src.secs[i + 1] / 2) + ',' + Math.floor(src.secs[i + 2] / 2));
  for (const k of secs) { const [x, y, z] = k.split(',').map(Number); own.add((x * 65536 + z) * 1024 + y + 512); }
  const out = {
    bx0, by0, bz0, bx1, by1, bz1, secs: [...secs].flatMap(k => k.split(',').map(Number)),
    hasSec: (sx, sy, sz) => own.has((sx * 65536 + sz) * 1024 + sy + 512),
    get(X, Y, Z) {
      if (src.hasSec && !src.hasSec((X * 2) >> 4, (Y * 2) >> 4, (Z * 2) >> 4)) return 0;   // nothing there below (empty air)
      const k = key(X, Y, Z); let a = memo.get(k);
      if (!a) { a = new Int32Array(4096).fill(-1); memo.set(k, a); }
      const i = at(X, Y, Z); let v = a[i];
      if (v < 0) a[i] = v = cellOf(getP, 2, X * 2, Y * 2, Z * 2, K);
      return v;
    },
    light: src.light ? (X, Y, Z) => {
      const k = key(X, Y, Z); let a = lmemo.get(k);
      if (!a) { a = new Int8Array(4096).fill(-1); lmemo.set(k, a); }
      const i = at(X, Y, Z); let v = a[i];
      if (v < 0) {
        v = 0;
        for (let y = 0; y < 2; y++) for (let z = 0; z < 2; z++) for (let x = 0; x < 2; x++) { const wx = X * 2 + x, wy = Y * 2 + y, wz = Z * 2 + z; if (inB(wx, wy, wz)) { const l = src.light(wx, wy, wz); if (l > v) v = l; } }
        a[i] = v;
      }
      return v;
    } : null,
    outside: (X, Y, Z) => { const o = src.outside(X * 2 + 1, Y * 2, Z * 2 + 1); return o > 0 && !OPEN(K, o) ? o : 0; },
    sky: src.sky ? (X, Y, Z) => src.sky(X * 2 + 1, Y * 2 + 1, Z * 2 + 1) : null,
    // packed real light (sky << 12 | r << 8 | g << 4 | b): per channel the brightest of the cell's blocks (an open
    // cell is lit like its open blocks, never by the dark inside of a solid one)
    lt: src.lt ? (X, Y, Z) => {
      let s = 0, r = 0, g = 0, b = 0;
      for (let y = 0; y < 2; y++) for (let z = 0; z < 2; z++) for (let x = 0; x < 2; x++) {
        const v = src.lt(X * 2 + x, Y * 2 + y, Z * 2 + z);
        if ((v >> 12) > s) s = v >> 12; if (((v >> 8) & 15) > r) r = (v >> 8) & 15; if (((v >> 4) & 15) > g) g = (v >> 4) & 15; if ((v & 15) > b) b = v & 15;
      }
      return (s << 12) | (r << 8) | (g << 4) | b;
    } : null,
  };
  return out;
}

// mesh a source at f (1, 2, 4, 8) blocks per cell -> { opaque, cutout, quads } with parts { v, pos, uv, lt, fx, fc }
// relative to (ox, oz), or null. src.sky(x, y, z) -> sky light 0..15 of a world cell (default 15)
export function meshSource(src, f, ox, oz) {
  const it = meshSteps(src, f, ox, oz);
  let r; while (!(r = it.next()).done);
  return r.value;
}
// the same as a generator: yields after every section (the LOD worker slices it between terrain jobs)
// near (f 1 only): the chunk's own tables (leaf faces as a loaded chunk has them: the hand-over is pixel-identical)
export function* meshSteps(src0, f, ox, oz, near = false) {
  let src = src0;
  for (let k = 1; k < f; k *= 2) src = reduce2(src);
  const tb = tables(!(near && f === 1));   // else one shell per crown
  const cx0 = src.bx0, cy0 = src.by0, cz0 = src.bz0, cx1 = src.bx1, cy1 = src.by1, cz1 = src.bz1;
  const inB = (x, y, z) => x >= cx0 && x <= cx1 && y >= cy0 && y <= cy1 && z >= cz0 && z <= cz1;
  const getC = (x, y, z) => inB(x, y, z) ? src.get(x, y, z) : src.outside(x, y, z);
  const lightW = src.light, skyW = src.sky;
  const ltW = src.lt;   // real light (packed RGB: editmesh.js meshLocal reads the 65536 flag)
  const getL = ltW ? (x, y, z) => 65536 | ltW(x, y, z) : (x, y, z) => ((skyW ? skyW(x, y, z) : 15) << 4) | (lightW && inB(x, y, z) ? lightW(x, y, z) : 0);
  // the sections to mesh: every one holding blocks (in cell coordinates)
  const todo = [];
  for (let i = 0; i < src.secs.length; i += 3) todo.push(src.secs[i] + ',' + src.secs[i + 1] + ',' + src.secs[i + 2]);
  const parts = { opaque: [], cutout: [] };
  for (const key of todo) {
    const [X, Y, Z] = key.split(',').map(Number);
    let r = null;
    try { r = meshLocal(getC, getL, X, Y, Z, tb, 1); } catch { r = null; }
    if (!r) { yield; continue; }
    if (r.opaque?.v) parts.opaque.push([r.opaque, X, Y, Z]);
    if (r.cutout?.v) parts.cutout.push([r.cutout, X, Y, Z]);
    yield;
  }
  const out = {};
  let quads = 0;
  for (const k of ['opaque', 'cutout']) {
    const list = parts[k]; if (!list.length) continue;
    const v = list.reduce((a, [p]) => a + p.v, 0);
    const pos = new Float32Array(v * 3), uv = new Float32Array(v * 2), lt = new Uint8Array(v * 4), fx = new Uint8Array(v * 2), fc = new Int16Array(v * 2);
    let o = 0;
    for (const [p, X, Y, Z] of list) {
      const bx = X * 16 * f - ox, by = Y * 16 * f, bz = Z * 16 * f - oz;
      for (let q = 0; q < p.v; q += 4) {
        // the quad's chunk: from its centre (a quad on a section edge belongs to the block it covers)
        let mx = 0, mz = 0;
        for (let j = q; j < q + 4; j++) { mx += p.pos[j * 3]; mz += p.pos[j * 3 + 2]; }
        const ccx = Math.floor((bx + ox + mx / 4 * f) / 16), ccz = Math.floor((bz + oz + mz / 4 * f) / 16);
        for (let j = q; j < q + 4; j++) {
          const w = o + j;
          pos[w * 3] = bx + p.pos[j * 3] * f; pos[w * 3 + 1] = by + p.pos[j * 3 + 1] * f; pos[w * 3 + 2] = bz + p.pos[j * 3 + 2] * f;
          fc[w * 2] = ccx; fc[w * 2 + 1] = ccz;
        }
      }
      uv.set(p.uv, o * 2); lt.set(p.lt, o * 4); fx.set(p.fx, o * 2);
      o += p.v;
    }
    out[k] = { v, pos, uv, lt, fx, fc };
    quads += v / 4;
  }
  return quads ? Object.assign(out, { quads }) : null;
}

// a structure site (structures.js siteSections: sparse 16^3 sections, its own block light) as a source; outside: air
export function siteSource(d) {
  const n = d.secs.length / 3, look = new Map();
  let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
  for (let i = 0; i < n; i++) {
    const sx = d.secs[i * 3], sy = d.secs[i * 3 + 1], sz = d.secs[i * 3 + 2];
    look.set((sx * 4096 + sz) * 64 + sy, i * 4096);
    x0 = Math.min(x0, sx * 16); x1 = Math.max(x1, sx * 16 + 15); y0 = Math.min(y0, sy * 16); y1 = Math.max(y1, sy * 16 + 15); z0 = Math.min(z0, sz * 16); z1 = Math.max(z1, sz * 16 + 15);
  }
  const off = (x, y, z) => { const o = look.get(((x >> 4) * 4096 + (z >> 4)) * 64 + (y >> 4)); return o === undefined ? -1 : o + (x & 15) + ((z & 15) << 4) + ((y & 15) << 8); };
  const ids = d.ids, lit = d.lit;
  return {
    bx0: x0, by0: y0, bz0: z0, bx1: x1, by1: y1, bz1: z1, secs: d.secs,
    hasSec: (sx, sy, sz) => look.has((sx * 4096 + sz) * 64 + sy),
    get: (x, y, z) => { const k = off(x, y, z); return k < 0 ? 0 : ids[k]; },
    light: lit ? (x, y, z) => { const k = off(x, y, z); return k < 0 ? 0 : lit[k]; } : null,
    outside: () => 0,
  };
}
