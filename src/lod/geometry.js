// Shared LOD tile geometry: built once, drawn instanced for every tile of a style. Vertices carry only
// integer grid coordinates (stored +1 so the apron at -1 stays non-negative) and a code; the vertex
// shader (src/lod/shaders.js) pulls heights and colours from the tile's texture layer.
import * as THREE from '../../vendor/three.module.js';
import { N } from '../lodworker.js';

function instAttr(n, size) { const a = new THREE.InstancedBufferAttribute(new Float32Array(n * size), size); a.setUsage(THREE.DynamicDrawUsage); return a; }
function make(pos, idx, maxInstances) {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
  g.setIndex(new THREE.BufferAttribute(pos.length / 3 > 65535 ? new Uint32Array(idx) : new Uint16Array(idx), 1));
  g.setAttribute('tile', instAttr(maxInstances, 4));
  g.setAttribute('tfade', instAttr(maxInstances, 1));   // 0 steady, +t fading in since t, -t fading out since t (s)
  g.instanceCount = 0;
  g.userData.tris = idx.length / 3; g.userData.max = maxInstances;
  return g;
}
// a second instanced geometry over the same vertex buffers (the fading instances draw with their own material)
export function twinGeometry(g, maxInstances) {
  const t = new THREE.InstancedBufferGeometry();
  t.setAttribute('position', g.attributes.position); t.setIndex(g.index);
  t.setAttribute('tile', instAttr(maxInstances, 4)); t.setAttribute('tfade', instAttr(maxInstances, 1));
  t.instanceCount = 0; t.userData = Object.assign({}, g.userData, { max: maxInstances });
  return t;
}

// stepped columns: per cell a top quad, plus one quad per +x and +z edge (between the cell and its
// neighbour); border edges toward the -x / -z neighbour tile are the i = -1 / j = -1 edges
// smooth: for tiles wholly beyond the smooth distance (BOX_VERT sm = 1 everywhere, lod.js SMOOTH_D): there every inner
// side's top and bottom vertices compute the same corner height, so those quads have zero area and draw nothing; only
// the tops and the border sides (the skirts toward coarser neighbours) remain. Same vertices, same shader: the same
// pixels with a third of the triangles
export function boxGeometry(maxInstances, n = N, smooth = false) {     // n columns per edge (N, or N / 2 for far tiles)
  const pos = [], idx = [];
  const quad = (verts) => { const b = pos.length / 3; for (const v of verts) pos.push(...v); idx.push(b, b + 2, b + 3, b, b + 3, b + 1); };
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) quad([0, 1, 2, 3].map(c => [i + 1, j + 1, c]));
  for (let j = 0; j < n; j++) for (let i = -1; i < n; i++) if (!smooth || i === -1 || i === n - 1) quad([0, 1, 2, 3].map(c => [i + 1, j + 1, 4 + c]));
  for (let j = -1; j < n; j++) for (let i = 0; i < n; i++) if (!smooth || j === -1 || j === n - 1) quad([0, 1, 2, 3].map(c => [i + 1, j + 1, 8 + c]));
  return make(pos, idx, maxInstances);
}

// faceted heightfield (N+1)^2 vertices plus a skirt ring (both windings)
export function facetGeometry(maxInstances) {
  const pos = [], idx = [], V = (N + 1) * (N + 1);
  for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) pos.push(i + 1, j + 1, 0);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const a = j * (N + 1) + i, b = a + 1, c = a + N + 1, d = c + 1;
    if ((i + j) & 1) idx.push(a, c, b, b, c, d); else idx.push(a, c, d, a, d, b);
  }
  const ring = [];
  for (let i = 0; i < N; i++) ring.push(i);
  for (let j = 0; j < N; j++) ring.push(j * (N + 1) + N);
  for (let i = N; i > 0; i--) ring.push(N * (N + 1) + i);
  for (let j = N; j > 0; j--) ring.push(j * (N + 1));
  for (const v of ring) pos.push(pos[v * 3], pos[v * 3 + 1], 1);
  const R = ring.length;
  for (let e = 0; e < R; e++) {
    const a = ring[e], b = ring[(e + 1) % R], a2 = V + e, b2 = V + (e + 1) % R;
    idx.push(a, b, a2, b, b2, a2, a, a2, b, b, a2, b2);
  }
  return make(pos, idx, maxInstances);
}

// structure box: 4 walls + top (part 0 walls, 1 top) and a pyramid roof (part 2 eave corners, 3 apex) whose apex
// rises by the instance's roof height (0 = flat, the pyramid collapses). Instanced attributes sa, sb, sc
// (see src/lod/structures.js box record)
export function structGeometry(maxInstances) {
  const pos = [], part = [], idx = [];
  const quad = (a, b, c, d, p) => { const o = pos.length / 3; pos.push(...a, ...b, ...c, ...d); part.push(p, p, p, p); idx.push(o, o + 1, o + 2, o, o + 2, o + 3); };
  const C = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  for (let i = 0; i < 4; i++) { const [ax, az] = C[i], [bx, bz] = C[(i + 1) % 4]; quad([ax, 0, az], [bx, 0, bz], [bx, 1, bz], [ax, 1, az], 0); }
  quad([-1, 1, -1], [-1, 1, 1], [1, 1, 1], [1, 1, -1], 1);
  for (let i = 0; i < 4; i++) { const [ax, az] = C[i], [bx, bz] = C[(i + 1) % 4], o = pos.length / 3; pos.push(ax, 1, az, bx, 1, bz, 0, 1, 0); part.push(2, 2, 3); idx.push(o, o + 2, o + 1); }
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('part', new THREE.BufferAttribute(new Float32Array(part), 1));
  g.setIndex(idx);
  for (const n of ['sa', 'sb', 'sc']) { const a = new THREE.InstancedBufferAttribute(new Float32Array(maxInstances * 4), 4); a.setUsage(THREE.DynamicDrawUsage); g.setAttribute(n, a); }
  g.instanceCount = 0; g.userData.tris = idx.length / 3; g.userData.max = maxInstances;
  return g;
}
