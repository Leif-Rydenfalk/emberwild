// Shared LOD tile geometry: built once, drawn instanced for every tile of a style. Vertices carry only
// integer grid coordinates (stored +1 so the apron at -1 stays non-negative) and a code; the vertex
// shader (src/lod/shaders.js) pulls heights and colours from the tile's texture layer.
import * as THREE from '../../vendor/three.module.js';
import { N } from '../lodworker.js';

function make(pos, idx, maxInstances) {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
  g.setIndex(new THREE.BufferAttribute(pos.length / 3 > 65535 ? new Uint32Array(idx) : new Uint16Array(idx), 1));
  const tile = new THREE.InstancedBufferAttribute(new Float32Array(maxInstances * 4), 4);
  tile.setUsage(THREE.DynamicDrawUsage);
  g.setAttribute('tile', tile);
  g.instanceCount = 0;
  g.userData.tris = idx.length / 3;
  return g;
}

// stepped columns: per cell a top quad, plus one quad per +x and +z edge (between the cell and its
// neighbour); border edges toward the -x / -z neighbour tile are the i = -1 / j = -1 edges
export function boxGeometry(maxInstances) {
  const pos = [], idx = [];
  const quad = (verts) => { const b = pos.length / 3; for (const v of verts) pos.push(...v); idx.push(b, b + 2, b + 3, b, b + 3, b + 1); };
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) quad([0, 1, 2, 3].map(c => [i + 1, j + 1, c]));
  for (let j = 0; j < N; j++) for (let i = -1; i < N; i++) quad([0, 1, 2, 3].map(c => [i + 1, j + 1, 4 + c]));
  for (let j = -1; j < N; j++) for (let i = 0; i < N; i++) quad([0, 1, 2, 3].map(c => [i + 1, j + 1, 8 + c]));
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
