// Far section mesher (LOD worker; Distant Horizons style): a section's column spans (src/lod/secgen.js) as voxel boxes
// of cell width and real block height. Hidden-surface removal: a top face only where nothing sits right on it, a side
// face only for the part of the span its neighbour column does not cover (solid covers all, water covers what is
// under its surface, leaves cover leaves: a crown is one shell), bottoms only under overhangs; the section border
// faces its apron (the neighbour's real columns) with a skirt reaching down, so sections of other levels never crack.
// Greedy merge: equal faces (plane, extent, colour quantised to 6 bits a channel, sky light, kind, emission) join
// along the row, then rows of equal runs join (tops and bottoms), within one 16-block chunk while cells are smaller
// than a chunk, so the vertex shader can hide every quad by the chunk it lies in (lod.js mask). Thin trunks are
// boxes narrower than the cell, never merged.
// Sky light per face: open above 15, under leaves 12, under rock 8, sides lose a little where the neighbour or the
// column itself has a crown / overhang above (the chunk sky flood gives the same soft falloff).
// Vertex (16 bytes): position (u16 x4, section-local half blocks), col (u8 x4: rgb display colour, sky * 17), inf (u8 x4: normal | corner u
// << 3 | corner v << 4 | kind << 5, emission level, water depth, 0). One mesh per section (one draw call), all sharing one index buffer (quadIndex).
import { SN, SA, G, K_SOLID, K_LEAF, K_WATER, K_THIN } from './secgen.js';

const Q6 = (c) => (c & 0xf8f8f8) >>> 0;                   // 5 bits a channel (under 3 % a step): neighbouring tint steps merge
export function meshSection(S) {
  const t0 = performance.now();
  const { cnt, off, y0, y1, ct, cs, kd, em, c } = S;
  const grp = c >= 16 ? SN : 16 / c;                       // cells per chunk group (merges stay inside one chunk)
  const skirt = 2 * c + 4;
  const F = [];                                            // faces: [dir, p, a, b0, b1, colour, sky, kind, em, depth]
  const thin = [];                                         // thin trunk boxes: [i, j, ya, yb, top colour, side colour, sky]
  const covered = (nk, ya, yb, mine, apron) => {           // visible sub-intervals of [ya, yb] beside column nk -> list
    let segs = [[ya, yb]];
    const o = off[nk], n = cnt[nk];
    for (let s = o; s < o + n && segs.length; s++) {
      const k2 = kd[s];
      if (k2 === K_THIN) continue;
      if (k2 === K_LEAF && mine !== K_LEAF) continue;
      if (k2 === K_WATER && mine === K_WATER) continue;
      let a = y0[s], b = y1[s];
      if (apron && k2 !== K_LEAF) b -= skirt;
      if (b < a) continue;
      const nx = [];
      for (const [p, q] of segs) {
        if (b < p || a > q) { nx.push([p, q]); continue; }
        if (a > p) nx.push([p, a - 1]);
        if (b < q) nx.push([b + 1, q]);
      }
      segs = nx;
    }
    return segs;
  };
  const topOf = (k) => cnt[k] ? y1[off[k] + cnt[k] - 1] : -1e9;
  const DIRS = [[1, 0, 0], [-1, 0, 1], [0, 1, 4], [0, -1, 5]];   // dx, dz, normal index (0 +x, 1 -x, 4 +z, 5 -z)
  for (let j = SA; j < G - SA; j++) for (let i = SA; i < G - SA; i++) {
    const k = j * G + i, o = off[k], n = cnt[k], li = i - SA, lj = j - SA;
    for (let s = o; s < o + n; s++) {
      const kind = kd[s], a = y0[s], b = y1[s], above = s + 1 < o + n ? s + 1 : -1, below = s > o ? s - 1 : -1;
      if (kind === K_THIN) {
        const sk = above >= 0 && kd[above] === K_LEAF ? 11 : 14;
        thin.push([li, lj, a, b, ct[s], cs[s], sk, above >= 0 && y0[above] === b + 1 ? 0 : 1]);
        continue;
      }
      // top face (water: its surface; never a face under the water or right under a block)
      if (above < 0 || y0[above] > b + 1 || kd[above] === K_THIN) {
        const sk = above < 0 || kd[above] === K_THIN ? 15 : kd[above] === K_LEAF ? 12 : kd[above] === K_WATER ? 15 : 8;
        F.push([2, b + 1, li, lj, lj, Q6(ct[s]), sk, kind, em[s], kind === K_WATER ? (cs[s] & 255) : 0]);
      }
      if (kind === K_WATER) continue;
      // bottom face: under an overhang or a crown
      if (below >= 0 && (y1[below] < a - 1 || kd[below] === K_THIN)) F.push([3, a, li, lj, lj, Q6(cs[s]), kind === K_LEAF ? 10 : 6, kind, em[s], 0]);
      // sides
      const ownAbove = above >= 0 && kd[above] !== K_THIN;
      for (const [dx, dz, nd] of DIRS) {
        const ni = i + dx, nj = j + dz, nk = nj * G + ni;
        const apron = ni < SA || nj < SA || ni >= G - SA || nj >= G - SA;
        const segs = covered(nk, a, b, kind, apron);
        if (!segs.length) continue;
        const nbTop = topOf(nk);
        for (const [p, q] of segs) {
          const nbAbove = nbTop > q && !apron;
          const sk = 15 - (ownAbove ? 2 : 0) - (nbAbove ? 2 : 0) - (kind === K_LEAF ? 1 : 0);
          // plane: the cell boundary the face lies on; merge axis: along the boundary
          const plane = dx > 0 ? li + 1 : dx < 0 ? li : dz > 0 ? lj + 1 : lj, along = dx !== 0 ? lj : li;
          F.push([nd, plane, along, p, q, Q6(cs[s]), sk, kind, em[s], 0]);
        }
      }
    }
  }
  // greedy merge: sort so mergeable faces are neighbours, join runs along a, then (tops / bottoms) rows along b
  F.sort((A, Bf) => A[0] - Bf[0] || A[1] - Bf[1] || A[3] - Bf[3] || A[4] - Bf[4] || A[5] - Bf[5] || A[6] - Bf[6] || A[7] - Bf[7] || A[8] - Bf[8] || A[9] - Bf[9] || A[2] - Bf[2]);
  const R = [];                                            // rects: [dir, p, a0, a1, b0, b1, col, sky, kind, em, depth]
  const same = (A, Bf) => A[0] === Bf[0] && A[1] === Bf[1] && A[3] === Bf[3] && A[4] === Bf[4] && A[5] === Bf[5] && A[6] === Bf[6] && A[7] === Bf[7] && A[8] === Bf[8] && A[9] === Bf[9];
  for (let f = 0; f < F.length;) {
    const A = F[f]; let a1 = A[2], g = f + 1;
    while (g < F.length && same(A, F[g]) && F[g][2] === a1 + 1 && Math.floor(F[g][2] / grp) === Math.floor(A[2] / grp)) { a1 = F[g][2]; g++; }
    R.push([A[0], A[1], A[2], a1, A[3], A[4], A[5], A[6], A[7], A[8], A[9]]);
    f = g;
  }
  // rows: horizontal faces with the same run one row further join (b is the row there, b0 === b1)
  const open = new Map(), M = [];
  R.sort((A, Bf) => A[0] - Bf[0] || A[1] - Bf[1] || A[4] - Bf[4] || A[2] - Bf[2]);
  for (const r of R) {
    if (r[0] !== 2 && r[0] !== 3) { M.push(r); continue; }
    const key = r[0] + ':' + r[1] + ':' + r[2] + ':' + r[3] + ':' + r[6] + ':' + r[7] + ':' + r[8] + ':' + r[9] + ':' + r[10];
    const prev = open.get(key);
    if (prev && prev[5] === r[4] - 1 && Math.floor(prev[4] / grp) === Math.floor(r[4] / grp)) { prev[5] = r[4]; continue; }
    M.push(r); open.set(key, r);
  }
  // vertices: positions in half blocks (Uint16; thin trunks sit on half blocks) section-local, or whole blocks for the
  // root level (64 x 512 blocks would overflow); lod.js scales the mesh back. Each quad's corners are emitted in the
  // order that winds it counter-clockwise seen from its normal side, so every section shares one index buffer
  const quads = M.length + thin.length * 5, PS = SN * c * 2 > 65535 ? 1 : 2;
  const pos = new Uint16Array(quads * 16), col = new Uint8Array(quads * 16), inf = new Uint8Array(quads * 16);
  let v = 0, minY = 1e9, maxY = -1e9;
  const NRM = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
  const put = (p, nrm, rgb, sky, kind, emv, depth) => {
    pos[v * 4] = Math.round(p[0] * PS); pos[v * 4 + 1] = Math.max(0, Math.round(p[1])); pos[v * 4 + 2] = Math.round(p[2] * PS); pos[v * 4 + 3] = 0;
    col[v * 4] = rgb & 255; col[v * 4 + 1] = (rgb >>> 8) & 255; col[v * 4 + 2] = (rgb >>> 16) & 255; col[v * 4 + 3] = sky * 17;
    inf[v * 4] = nrm | (p[3] << 3) | (p[4] << 4) | (kind << 5); inf[v * 4 + 1] = emv; inf[v * 4 + 2] = depth; inf[v * 4 + 3] = 0;
    if (p[1] < minY) minY = p[1]; if (p[1] > maxY) maxY = p[1];
    v++;
  };
  // P: 4 corners [x, y, z, cu, cv] in u, v order (00, 10, 11, 01)
  const quad = (nrm, P, rgb, sky, kind, emv, depth) => {
    const nr = NRM[nrm], a = P[0], b = P[1], d = P[3];
    const ax = b[0] - a[0], ay = b[1] - a[1], az = b[2] - a[2], bx = d[0] - a[0], by = d[1] - a[1], bz = d[2] - a[2];
    const dot = (ay * bz - az * by) * nr[0] + (az * bx - ax * bz) * nr[1] + (ax * by - ay * bx) * nr[2];
    const order = dot >= 0 ? [0, 1, 2, 3] : [0, 3, 2, 1];
    for (const o of order) put(P[o], nrm, rgb, sky, kind, emv, depth);
  };
  for (const r of M) {
    const [d, p, a0, a1, b0, b1, rgb, sky, kind, emv, depth] = r;
    if (d === 2 || d === 3) {                              // y faces: u = x (a), v = z (b), plane y = p
      const xa = a0 * c, xb = (a1 + 1) * c, za = b0 * c, zb = (b1 + 1) * c;
      quad(d, [[xa, p, za, 0, 0], [xb, p, za, 1, 0], [xb, p, zb, 1, 1], [xa, p, zb, 0, 1]], rgb, sky, kind, emv, depth);
    } else if (d === 0 || d === 1) {                       // x faces: u = z (a), v = y, plane x = p * c
      const x = p * c, za = a0 * c, zb = (a1 + 1) * c, ya = b0, yb = b1 + 1;
      quad(d, [[x, ya, za, 0, 0], [x, ya, zb, 1, 0], [x, yb, zb, 1, 1], [x, yb, za, 0, 1]], rgb, sky, kind, emv, depth);
    } else {                                               // z faces: u = x (a), v = y, plane z = p * c
      const z = p * c, xa = a0 * c, xb = (a1 + 1) * c, ya = b0, yb = b1 + 1;
      quad(d, [[xa, ya, z, 0, 0], [xb, ya, z, 1, 0], [xb, yb, z, 1, 1], [xa, yb, z, 0, 1]], rgb, sky, kind, emv, depth);
    }
  }
  for (const [li, lj, a, b, rt, rs, sky, topOpen] of thin) {
    const w = Math.max(1, c / 4), xa = li * c + (c - w) / 2, xb = xa + w, za = lj * c + (c - w) / 2, zb = za + w, ya = a, yb = b + 1, rgbS = Q6(rs), rgbT = Q6(rt);
    quad(0, [[xb, ya, za, 0, 0], [xb, ya, zb, 1, 0], [xb, yb, zb, 1, 1], [xb, yb, za, 0, 1]], rgbS, sky, K_SOLID, 0, 0);
    quad(1, [[xa, ya, za, 0, 0], [xa, ya, zb, 1, 0], [xa, yb, zb, 1, 1], [xa, yb, za, 0, 1]], rgbS, sky, K_SOLID, 0, 0);
    quad(4, [[xa, ya, zb, 0, 0], [xb, ya, zb, 1, 0], [xb, yb, zb, 1, 1], [xa, yb, zb, 0, 1]], rgbS, sky, K_SOLID, 0, 0);
    quad(5, [[xa, ya, za, 0, 0], [xb, ya, za, 1, 0], [xb, yb, za, 1, 1], [xa, yb, za, 0, 1]], rgbS, sky, K_SOLID, 0, 0);
    if (topOpen) quad(2, [[xa, yb, za, 0, 0], [xb, yb, za, 1, 0], [xb, yb, zb, 1, 1], [xa, yb, zb, 0, 1]], rgbT, sky, K_SOLID, 0, 0);
  }
  const nq = v / 4;
  return { pos: pos.slice(0, v * 4), col: col.slice(0, v * 4), inf: inf.slice(0, v * 4), ps: PS, quads: nq, faces: F.length, minY: minY === 1e9 ? S.minY : minY, maxY: maxY === -1e9 ? S.maxY : maxY, ms: performance.now() - t0 };
}
// the shared index pattern: quad q = vertices 4q .. 4q + 3, triangles (0, 1, 2) (0, 2, 3)
export function quadIndex(nq) {
  const idx = new Uint32Array(nq * 6);
  for (let q = 0, b = 0, o = 0; q < nq; q++, b += 4, o += 6) { idx[o] = b; idx[o + 1] = b + 1; idx[o + 2] = b + 2; idx[o + 3] = b; idx[o + 4] = b + 2; idx[o + 5] = b + 3; }
  return idx;
}
export const meshBuffers = (m) => [m.pos.buffer, m.col.buffer, m.inf.buffer];
