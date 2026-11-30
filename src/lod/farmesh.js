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
let ready = false, TB = null, TBF = null, FLV = false;
// lv: the main thread's chunk material is volume-lit (world.js lvOn): far meshes then come in its tile encoding
// (tile id + tile-local uv per cube face, vertex light), greedy-merged (mergeQuads)
export function setFarTiles(on) { FLV = !!on; }
export function setupBlocks(extraBlocks, texNames, lv) {
  if (lv !== undefined) FLV = !!lv;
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
export function meshSource(src, f, ox, oz, water = false) {
  const it = meshSteps(src, f, ox, oz, false, water);
  let r; while (!(r = it.next()).done);
  return r.value;
}
// the same as a generator: yields after every section (the LOD worker slices it between terrain jobs)
// near (f 1 only): the chunk's own tables (leaf faces as a loaded chunk has them: the hand-over is pixel-identical)
// water: mesh the water surface too (surface ring patches only; a structure site's water - fountains, moats - stays
// with its patch: a site cut out of its terrain meshed open water into tilted sheets in mid-air)
export function* meshSteps(src0, f, ox, oz, near = false, water = false) {
  const f0 = f;
  if (WATER_ID < 0) WATER_ID = BLOCKS.find(d => d && d.name === 'water')?.id ?? -1;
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
  const parts = { opaque: [], cutout: [], water: [] };
  for (const key of todo) {
    const [X, Y, Z] = key.split(',').map(Number);
    let r = null;
    try { r = meshLocal(getC, getL, X, Y, Z, tb, 1, FLV); } catch { r = null; }
    if (!r) { yield; continue; }
    if (FLV) { if (r.opaque?.tile) r.opaque = mergeQuads(r.opaque, X * 16, Z * 16, f); if (r.cutout?.tile) r.cutout = mergeQuads(r.cutout, X * 16, Z * 16, f); }
    if (r.opaque?.v) parts.opaque.push([r.opaque, X, Y, Z]);
    if (r.cutout?.v) parts.cutout.push([r.cutout, X, Y, Z]);
    if (water && f === 1 && r.trans?.v) {
      // round 10: only the water faces that can be seen. A shallows patch had 11.6 k water quads, 7.5 k of them sides inside
      // the water (against seagrass / kelp, which stand in water) or walls on the patch's edge (against the outside, where the
      // neighbour patch or the LOD water carries on); the tops and the sides against real air (falls, ledges) stay.
      // ?ringwsides: all of them, as before
      const sx = X * 16, sy = Y * 16, sz = Z * 16;
      const seen = WSIDES ? null : (P, v0) => {
        let ax = -1;
        for (let a = 0; a < 3; a++) { const c = P[v0 * 3 + a]; if (P[v0 * 3 + 3 + a] === c && P[v0 * 3 + 6 + a] === c && P[v0 * 3 + 9 + a] === c) { ax = a; break; } }
        if (ax < 0) return true;                                   // a sloped (flowing) top
        const pl = P[v0 * 3 + ax];
        if (ax === 1 && pl !== Math.floor(pl)) return true;        // the surface (0.875 or lower)
        const c = [0, 0, 0]; for (let j = 0; j < 4; j++) for (let a = 0; a < 3; a++) c[a] += P[(v0 + j) * 3 + a] / 4;
        c[0] += sx; c[1] += sy; c[2] += sz;
        const lo = c.slice(), hi = c.slice(); lo[ax] -= 0.5; hi[ax] += 0.5;
        const l = lo.map(Math.floor), h = hi.map(Math.floor);
        const ol = inB(l[0], l[1], l[2]), oh = inB(h[0], h[1], h[2]);
        if (!ol || !oh) return false;                              // the patch's edge
        const A = src.get(l[0], l[1], l[2]), B = src.get(h[0], h[1], h[2]);
        return (A === WATER_ID ? B : A) === 0;                     // only against air
      };
      const w = waterOf(r.trans, false, seen); if (w) parts.water.push([FLV && w.tile ? mergeQuads(w, X * 16, Z * 16, 1) : w, X, Y, Z]);
    }
    yield;
  }
  // water (Leif 2026-11-29 on v0.53.48: "a river is not being rendered at all now; no water is shown"): the surface ring
  // used to leave water to the LOD water surface, which only exists where a coarse LOD cell lands on water - a river
  // narrower than the cell vanished. The ring now carries the real water surface itself: at f 1 the mesher's own water
  // faces, at coarser levels the water tops of the full-resolution source (the reduction drops water), merged.
  if (water && f > 1 && WATER_ID >= 0) {
    const bx0 = src0.bx0, by0 = src0.by0, bz0 = src0.bz0, bx1 = src0.bx1, by1 = src0.by1, bz1 = src0.bz1;
    const in0 = (x, y, z) => x >= bx0 && x <= bx1 && y >= by0 && y <= by1 && z >= bz0 && z <= bz1;
    const isW = (x, y, z) => (in0(x, y, z) ? src0.get(x, y, z) : src0.outside(x, y, z)) === WATER_ID;
    const getW = (x, y, z) => isW(x, y, z) ? WATER_ID : 0;   // water alone: its tops against air (bottoms dropped below)
    const l0 = src0.lt, s0 = src0.sky, b0 = src0.light;
    const getL0 = l0 ? (x, y, z) => 65536 | l0(x, y, z) : (x, y, z) => ((s0 ? s0(x, y, z) : 15) << 4) | (b0 && in0(x, y, z) ? b0(x, y, z) : 0);
    const tb1 = tables(true);
    for (let i = 0; i < src0.secs.length; i += 3) {
      const X = src0.secs[i], Y = src0.secs[i + 1], Z = src0.secs[i + 2];
      let any = false;   // a section without water costs one scan, no mesher run
      for (let y = Y * 16 + 15; y >= Y * 16 && !any; y--) for (let z = Z * 16; z < Z * 16 + 16 && !any; z += 1) for (let x = X * 16; x < X * 16 + 16; x++) if (isW(x, y, z)) { any = true; break; }
      if (!any) continue;
      let r = null;
      try { r = meshLocal(getW, getL0, X, Y, Z, tb1, 1, FLV); } catch { r = null; }
      const w = r?.trans?.v ? waterOf(r.trans, true) : null;
      if (w) parts.water.push([FLV && w.tile ? mergeQuads(w, X * 16, Z * 16, 1) : w, X, Y, Z, 1]);
      yield;
    }
  }
  const out = {};
  let quads = 0;
  for (const k of ['opaque', 'cutout', 'water']) {
    const list = parts[k]; if (!list.length) continue;
    // at real resolution every section lies in one chunk: sorted by chunk, each chunk's quads are one run (runs: cx, cz,
    // first quad, quads), so lod.js hideUnder draws only the runs of chunks not yet shown (the hand-over ring's patches
    // straddle the chunk edge: about half their quads stood under shown chunks, collapsed per vertex)
    const R1 = f0 === 1 && k !== 'water';
    if (R1) list.sort((a, b) => a[3] - b[3] || a[1] - b[1]);
    const runs = R1 ? [] : null;
    // opaque (front faces only): each chunk's quads (all its sections) ordered by face direction, and per run its direction
    // and the plane nearest the camera side (runx: dir 0..5 = +x -x +y -y +z -z, 6 any; lim = min plane for + faces, max
    // for -), so lod.js runCull skips runs whose faces all point away from the camera (round 9)
    const BF = R1 && k === 'opaque', runx = BF ? [] : null;
    const v = list.reduce((a, [p]) => a + p.v, 0);
    const pos = new Float32Array(v * 3), uv = new Float32Array(v * 2), lt = new Uint8Array(v * 4), fx = new Uint8Array(v * 2), fc = new Int16Array(v * 2), tile = new Uint16Array(v).fill(65535);
    let o = 0;
    if (BF) {
      for (let g0 = 0; g0 < list.length;) {
        let g1 = g0 + 1; while (g1 < list.length && list[g1][1] === list[g0][1] && list[g1][3] === list[g0][3]) g1++;   // one chunk's sections
        const secs = [];
        for (let gi = g0; gi < g1; gi++) {
          const [p, X, Y, Z] = list[gi], f = f0, P = p.pos, nq = p.v / 4;
          const bx = X * 16 * f - ox, by = Y * 16 * f, bz = Z * 16 * f - oz, dirs = new Uint8Array(nq), planes = new Float32Array(nq);
          for (let q = 0; q < nq; q++) {
            const v0 = q * 4; let ax = -1;
            for (let a = 0; a < 3; a++) { const c = P[v0 * 3 + a]; if (P[v0 * 3 + 3 + a] === c && P[v0 * 3 + 6 + a] === c && P[v0 * 3 + 9 + a] === c) { ax = a; break; } }
            let d = 6;
            if (ax >= 0) {
              const a1 = (ax + 1) % 3, a2 = (ax + 2) % 3;
              const ua = P[v0 * 3 + 3 + a1] - P[v0 * 3 + a1], ub = P[v0 * 3 + 3 + a2] - P[v0 * 3 + a2], wa = P[v0 * 3 + 6 + a1] - P[v0 * 3 + a1], wb = P[v0 * 3 + 6 + a2] - P[v0 * 3 + a2];
              const nn = ua * wb - ub * wa;   // the geometric normal on the face axis (front faces wind counter-clockwise)
              if (nn !== 0) d = ax * 2 + (nn > 0 ? 0 : 1);
              planes[q] = (ax === 0 ? bx + ox : ax === 1 ? by : bz + oz) + P[v0 * 3 + ax] * f;
            }
            dirs[q] = d;
          }
          secs.push([p, bx, by, bz, f, dirs, planes]);
        }
        const cX = list[g0][1], cZ = list[g0][3];
        for (let d = 0; d < 7; d++) for (const [p, bx, by, bz, f, dirs, planes] of secs) {
          const P = p.pos, nq = p.v / 4;
          for (let q0 = 0; q0 < nq; q0++) {
            if (dirs[q0] !== d) continue;
            const q = q0 * 4;
            const ccx = cX, ccz = cZ;   // real resolution: the section's own chunk (the block the face belongs to)
            const n = runs.length, qi = o / 4, pl = planes[q0];
            if (n && runs[n - 4] === ccx && runs[n - 3] === ccz && runs[n - 2] + runs[n - 1] === qi && runx[runx.length - 2] === d) {
              runs[n - 1]++;
              if (d < 6) { const L = runx.length - 1; runx[L] = (d & 1) ? Math.max(runx[L], pl) : Math.min(runx[L], pl); }
            } else { runs.push(ccx, ccz, qi, 1); runx.push(d, pl); }
            for (let j = 0; j < 4; j++) {
              const w = o + j, r = q + j;
              pos[w * 3] = bx + P[r * 3] * f; pos[w * 3 + 1] = by + P[r * 3 + 1] * f; pos[w * 3 + 2] = bz + P[r * 3 + 2] * f;
              fc[w * 2] = ccx; fc[w * 2 + 1] = ccz;
              uv[w * 2] = p.uv[r * 2]; uv[w * 2 + 1] = p.uv[r * 2 + 1];
              lt[w * 4] = p.lt[r * 4]; lt[w * 4 + 1] = p.lt[r * 4 + 1]; lt[w * 4 + 2] = p.lt[r * 4 + 2]; lt[w * 4 + 3] = p.lt[r * 4 + 3];
              fx[w * 2] = p.fx[r * 2]; fx[w * 2 + 1] = p.fx[r * 2 + 1]; if (p.tile) tile[w] = p.tile[r];
            }
            o += 4;
          }
        }
        g0 = g1;
      }
    }
    for (const [p, X, Y, Z] of (BF ? [] : list)) {
      const f = k === 'water' ? 1 : f0;   // water is always meshed at full resolution
      const bx = X * 16 * f - ox, by = Y * 16 * f, bz = Z * 16 * f - oz;
      for (let q = 0; q < p.v; q += 4) {
        // the quad's chunk: from its centre (a quad on a section edge belongs to the block it covers)
        let mx = 0, mz = 0;
        for (let j = q; j < q + 4; j++) { mx += p.pos[j * 3]; mz += p.pos[j * 3 + 2]; }
        // real resolution (runs): the section's own chunk, the block the face belongs to (the centre rule put a + face on the
        // section's max edge in the next chunk: hidden with that chunk, and it split the chunk's run in two); coarser: the centre
        const ccx = runs ? X : Math.floor((bx + ox + mx / 4 * f) / 16), ccz = runs ? Z : Math.floor((bz + oz + mz / 4 * f) / 16);
        if (runs) { const n = runs.length, qi = (o + q) / 4; if (n && runs[n - 4] === ccx && runs[n - 3] === ccz && runs[n - 2] + runs[n - 1] === qi) runs[n - 1]++; else runs.push(ccx, ccz, qi, 1); }
        for (let j = q; j < q + 4; j++) {
          const w = o + j;
          pos[w * 3] = bx + p.pos[j * 3] * f; pos[w * 3 + 1] = by + p.pos[j * 3 + 1] * f; pos[w * 3 + 2] = bz + p.pos[j * 3 + 2] * f;
          fc[w * 2] = ccx; fc[w * 2 + 1] = ccz;
        }
      }
      uv.set(p.uv, o * 2); lt.set(p.lt, o * 4); fx.set(p.fx, o * 2); if (p.tile) tile.set(p.tile, o);
      o += p.v;
    }
    out[k] = { v, pos, uv, lt, fx, fc, tile };
    if (runs) out[k].runs = Int32Array.from(runs);
    if (runx) out[k].runx = Float32Array.from(runx);
    quads += v / 4;
  }
  return quads ? Object.assign(out, { quads }) : null;
}

// Greedy merge (the tile encoding only): coplanar unit cube faces of one section with the same tile, uv turn, light
// on all four corners, shade x AO and animation, in one chunk, become one rectangle whose tile-local uv runs 0..w,
// 0..h (the chunk shader repeats the tile with fract and still varies it per block from the position). Faces with
// a light or AO gradient stay single (their corners differ). Positions in section-local cell units (0..16); X0, Z0
// the section's first cell, f blocks per cell (a merged face never crosses a chunk border: the LOD mask hides per
// chunk). -> a part like the input
// the water quads of a translucent part (fx anim 2): all of them, or (tops) only the faces not on a whole block line
// (the surface lies at 0.875 or lower; a water-only mesh also has bottoms on the riverbed, at whole y)
let WATER_ID = -1;
let WSIDES = false;   // ?ringwsides (page query, sent with the LOD worker's init): every water face, as before round 10
export function setWaterSides(on) { WSIDES = !!on; }
function waterOf(p, tops, seen = null) {
  if (WATER_ID < 0) WATER_ID = BLOCKS.find(d => d && d.name === 'water')?.id ?? -1;
  const n = p.v / 4, keep = [];
  for (let q = 0; q < n; q++) {
    const v0 = q * 4;
    if (p.fx[v0 * 2 + 1] !== 2) continue;
    if (seen && !seen(p.pos, v0)) continue;
    if (tops) {
      const y = p.pos[v0 * 3 + 1]; let flat = true;
      for (let j = 1; j < 4; j++) if (p.pos[(v0 + j) * 3 + 1] !== y) flat = false;
      if (!flat || y === Math.floor(y)) continue;
    }
    keep.push(q);
  }
  if (!keep.length) return null;
  const v = keep.length * 4, out = { v, pos: new Float32Array(v * 3), uv: new Float32Array(v * 2), lt: new Uint8Array(v * 4), fx: new Uint8Array(v * 2) };
  if (p.tile) out.tile = new Uint16Array(v);
  keep.forEach((q, i) => {
    const a = q * 4, b = i * 4;
    out.pos.set(p.pos.subarray(a * 3, a * 3 + 12), b * 3); out.uv.set(p.uv.subarray(a * 2, a * 2 + 8), b * 2);
    out.lt.set(p.lt.subarray(a * 4, a * 4 + 16), b * 4); out.fx.set(p.fx.subarray(a * 2, a * 2 + 8), b * 2);
    if (p.tile) out.tile.set(p.tile.subarray(a, a + 4), b);
  });
  return out;
}
const mg = new Map();
export function mergeQuads(p, X0, Z0, f) {
  const n = p.v / 4, P = p.pos, U = p.uv, L = p.lt, F = p.fx, T = p.tile, keepQ = [];
  mg.clear();
  const cpc = Math.max(1, 16 / f);   // cells per chunk
  for (let q = 0; q < n; q++) {
    const v0 = q * 4;
    if (T[v0] === 65535) { keepQ.push(q); continue; }
    let same = true;
    for (let j = 1; j < 4 && same; j++) { const a = (v0 + j) * 4, b = v0 * 4; if (L[a] !== L[b] || L[a + 1] !== L[b + 1] || L[a + 2] !== L[b + 2] || L[a + 3] !== L[b + 3] || F[(v0 + j) * 2] !== F[v0 * 2]) same = false; }
    if (!same) { keepQ.push(q); continue; }
    // the constant axis (the face normal's)
    let ax = -1;
    for (let a = 0; a < 3; a++) { const c = P[v0 * 3 + a]; if (P[(v0 + 1) * 3 + a] === c && P[(v0 + 2) * 3 + a] === c && P[(v0 + 3) * 3 + a] === c) { ax = a; break; } }
    if (ax < 0) { keepQ.push(q); continue; }
    const ia = ax === 0 ? 2 : 0, ib = ax === 1 ? 2 : 1;   // in-plane axes
    let amin = 1e9, bmin = 1e9, amax = -1e9, bmax = -1e9;
    for (let j = 0; j < 4; j++) { const a = P[(v0 + j) * 3 + ia], b = P[(v0 + j) * 3 + ib]; if (a < amin) amin = a; if (a > amax) amax = a; if (b < bmin) bmin = b; if (b > bmax) bmax = b; }
    if (amax - amin !== 1 || bmax - bmin !== 1 || amin !== Math.floor(amin) || bmin !== Math.floor(bmin)) { keepQ.push(q); continue; }
    // corner pattern: per vertex its (da, db) and (u, v) bits; the winding (normal sign) from the order
    let sig = 0;
    for (let j = 0; j < 4; j++) {
      const da = P[(v0 + j) * 3 + ia] - amin, db = P[(v0 + j) * 3 + ib] - bmin;
      sig = sig * 16 + da * 8 + db * 4 + (U[(v0 + j) * 2] > 0.5 ? 2 : 0) + (U[(v0 + j) * 2 + 1] > 0.5 ? 1 : 0);
    }
    const ca = ia === 1 ? 0 : Math.floor(amin / cpc), cb = ib === 1 ? 0 : Math.floor(bmin / cpc);
    const key = ax + '|' + P[v0 * 3 + ax] + '|' + T[v0] + '|' + sig + '|' + L[v0 * 4] + ',' + L[v0 * 4 + 1] + ',' + L[v0 * 4 + 2] + ',' + L[v0 * 4 + 3] + '|' + F[v0 * 2] + ',' + F[v0 * 2 + 1] + '|' + ca + ',' + cb;
    let g = mg.get(key);
    if (!g) { g = { q0: q, ax, ia, ib, cells: new Map() }; mg.set(key, g); }
    g.cells.set((amin + 1) * 64 + (bmin + 1), q);
  }
  // rectangles per group
  const rects = [];
  for (const g of mg.values()) {
    const left = g.cells;
    if (left.size === 1) { for (const q of left.values()) keepQ.push(q); continue; }
    const ks = [...left.keys()].sort((x, y) => (x % 64) - (y % 64) || x - y);   // b rows, then a
    for (const k of ks) {
      if (!left.has(k)) continue;
      const a0 = Math.floor(k / 64), b0 = k % 64;
      let w = 1; while (left.has((a0 + w) * 64 + b0)) w++;
      let h = 1;
      grow: for (;;) { for (let i = 0; i < w; i++) if (!left.has((a0 + i) * 64 + b0 + h)) break grow; h++; }
      if (w === 1 && h === 1) { keepQ.push(left.get(k)); left.delete(k); continue; }
      for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) left.delete((a0 + i) * 64 + b0 + j);
      rects.push(g, a0 - 1, b0 - 1, w, h);
    }
  }
  const nq = keepQ.length + rects.length / 5, v = nq * 4;
  const pos = new Float32Array(v * 3), uv = new Float32Array(v * 2), lt = new Uint8Array(v * 4), fx = new Uint8Array(v * 2), tile = new Uint16Array(v);
  let o = 0;
  for (const q of keepQ) {
    pos.set(P.subarray(q * 12, q * 12 + 12), o * 3); uv.set(U.subarray(q * 8, q * 8 + 8), o * 2); lt.set(L.subarray(q * 16, q * 16 + 16), o * 4); fx.set(F.subarray(q * 8, q * 8 + 8), o * 2); tile.set(T.subarray(q * 4, q * 4 + 4), o);
    o += 4;
  }
  for (let r = 0; r < rects.length; r += 5) {
    const g = rects[r], a0 = rects[r + 1], b0 = rects[r + 2], w = rects[r + 3], h = rects[r + 4], t = g.q0 * 4;
    // the template quad's corner pattern, stretched: a corner at da = 1 moves to w, its uv bit 1 becomes the span
    // along the axis the uv follows (a turned tile: u may follow b)
    let amin = 1e9, bmin = 1e9;
    for (let j = 0; j < 4; j++) { amin = Math.min(amin, P[(t + j) * 3 + g.ia]); bmin = Math.min(bmin, P[(t + j) * 3 + g.ib]); }
    const c = [];   // per template vertex: da, db, u, v
    for (let j = 0; j < 4; j++) c.push([P[(t + j) * 3 + g.ia] - amin, P[(t + j) * 3 + g.ib] - bmin, U[(t + j) * 2], U[(t + j) * 2 + 1]]);
    const at = (da, db) => c.find(e => e[0] === da && e[1] === db);
    const c00 = at(0, 0), c10 = at(1, 0), c01 = at(0, 1);
    for (let j = 0; j < 4; j++) {
      const [da, db] = c[j], k = (o + j);
      pos[k * 3 + g.ax] = P[t * 3 + g.ax]; pos[k * 3 + g.ia] = a0 + da * w; pos[k * 3 + g.ib] = b0 + db * h;
      uv[k * 2] = c00[2] + (c10[2] - c00[2]) * da * w + (c01[2] - c00[2]) * db * h;
      uv[k * 2 + 1] = c00[3] + (c10[3] - c00[3]) * da * w + (c01[3] - c00[3]) * db * h;
      lt.set(L.subarray(t * 4, t * 4 + 4), k * 4); fx[k * 2] = F[t * 2]; fx[k * 2 + 1] = F[t * 2 + 1]; tile[k] = T[t];
    }
    o += 4;
  }
  return { v, pos, uv, lt, fx, tile };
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
    // RGB (structures.js siteLight, Uint16 packed r g b: the chunk's light colours) or the old white levels (Uint8,
    // sites cached before); open sky over the site
    light: lit && !(lit instanceof Uint16Array) ? (x, y, z) => { const k = off(x, y, z); return k < 0 ? 0 : lit[k]; } : null,
    lt: lit instanceof Uint16Array ? (x, y, z) => { const k = off(x, y, z); return (15 << 12) | (k < 0 ? 0 : lit[k]); } : null,
    outside: () => 0,
  };
}

// Compact vertex formats for the GPU (memory builder, 2026-11-29: the 1:1 far ring held ~5 M quads at 32 B a vertex,
// ~700 MB of GPU memory on Leif's M1): position Float32 x3 -> Int16 x3 in 1/ps block units (ps a power of two, 64 down
// to 8, the finest that holds the part's extent; fardraw.js scales the mesh by 1/ps, so the shaders see the same
// positions; model shapes sit on the 1/16 grid, exact for ps >= 16), uv Float32 x2 -> half floats (atlas uvs and
// tile-local uvs 0..16 keep < 1/8 texel). 32 -> 22 B a vertex. In place on the part: p.ps, p.uvh. Pure.
const F2H = new Float32Array(1), F2HI = new Uint32Array(F2H.buffer);
function toHalf(v) {
  F2H[0] = v; const x = F2HI[0], s = (x >>> 16) & 0x8000, e = ((x >>> 23) & 0xff) - 112, m = x & 0x7fffff;
  if (e <= 0) { if (e < -10) return s; const mm = (m | 0x800000) >> (1 - e); return s | ((mm + 0x1000) >> 13); }
  if (e >= 31) return s | 0x7c00;
  return s | ((e << 10) + ((m + 0x1000) >> 13));   // round half up; a carry into the exponent is still correct
}
export function packPart(p) {
  if (!p || !p.v || p.ps || !(p.pos instanceof Float32Array)) return p;
  const P = p.pos; let mx = 0, y0 = 1e9, y1 = -1e9;
  for (let i = 0; i < P.length; i++) { const a = Math.abs(P[i]); if (a > mx) mx = a; }
  for (let i = 1; i < P.length; i += 3) { const y = P[i]; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  if (y1 >= y0) { p.y0 = y0; p.y1 = y1; }   // the part's real height range (impostors.js crops its bake to it)
  let ps = 64; while (ps > 8 && mx * ps > 32000) ps >>= 1;
  if (mx * ps <= 32000) { const q = new Int16Array(P.length); for (let i = 0; i < P.length; i++) q[i] = Math.round(P[i] * ps); p.pos = q; p.ps = ps; }
  const U = p.uv; let ok = U instanceof Float32Array;
  if (ok) for (let i = 0; i < U.length; i++) if (!(Math.abs(U[i]) < 2048)) { ok = false; break; }
  if (ok) { const h = new Uint16Array(U.length); for (let i = 0; i < U.length; i++) h[i] = toHalf(U[i]); p.uv = h; p.uvh = true; }
  return p;
}
