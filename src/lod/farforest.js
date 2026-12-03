// Far forest: every tree of the far tiles (cells of 8 and 16 blocks, ~770 to ~1540 blocks out) as a small pixel-art
// voxel tree (main thread; the trees are placed in the LOD worker, src/lod/forestgen.js, by the real flora decisions).
// The Chlorophyll way (Toni Macaroni's renderer; Leif 2026-12-03 "millions and millions of trees", "every tree too ...
// but this time the lod is pixelart", "voxelizing them properly"): no per-tree objects, a tile's trees are one flat
// array, and all far trees are ONE instanced draw of one 15-quad voxel tree (a 1-block trunk, a wide lower crown tier
// and a narrower top tier, sized from the tree's real model height and reach; conifers taper higher). Each box draws
// only the 3 faces that face the camera (top or bottom, the x side, the z side), so a tree is 18 triangles, opaque,
// no discard and no texture (cheap on a tile-based GPU: early depth stays on). Flat face shades like the chunk's
// blocks, lit like the LOD terrain, fogged with the LOD fog (COMMON finish), drawn in the half-resolution far pass.
// Nearer tiles (cells
// of 2-4) show the real models as sprites (lod/fartrees.js), and these voxel trees until their sprites arrive; coarser
// tiles keep the canopy layer (lodworker.js). A forest tile keeps its canopy layer too until its trees arrive.
import * as THREE from '../../vendor/three.module.js';
import { COMMON_GLSL } from './shaders.js';
import { TONE_GLSL } from '../sky.js';
import { FOREST_STRIDE } from './forestgen.js';

const MAX = 200000;   // instances (36 B each: 7.2 MB)
export const FOREST_VERT = `
attribute vec4 fa;                          // x, base y, z, height (blocks)
attribute vec4 fb;                          // reach (negative: conifer), leaves rgb, log rgb (packed 8:8:8), spare
attribute vec4 vp;                          // the base tree: face (0 top / bottom, 1 x side, 2 z side), u, v, box (0 trunk, 1 lower crown, 2 top)
varying vec3 vAlb; varying vec3 vN;
${COMMON_GLSL}
vec3 unpackRGB(float p) { float r = floor(p / 65536.0), g = floor((p - r * 65536.0) / 256.0); return vec3(r, g, p - r * 65536.0 - g * 256.0) / 255.0; }
float h1(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
void main() {
  vec3 b = fa.xyz; float H = max(fa.w, 3.0), R = max(abs(fb.x), 1.0); bool con = fb.x < 0.0;
  int face = int(vp.x + 0.5), box = int(vp.w + 0.5);
  float y0, y1, hw;
  if (box == 0) { y0 = -2.0; y1 = H * (con ? 0.25 : 0.45); hw = max(0.5, R * 0.09); }
  else if (box == 1) { y0 = H * (con ? 0.18 : 0.38); y1 = H * (con ? 0.62 : 0.84); hw = R * (con ? 0.85 : 0.88); }
  else { y0 = H * (con ? 0.6 : 0.8); y1 = H; hw = R * (con ? 0.42 : 0.58); }
  hw = max(hw, 0.5);
  vec2 s = sign(cameraPosition.xz - b.xz + vec2(1e-3));
  bool above = cameraPosition.y > b.y + y1;
  vec3 p; float u = vp.y * 2.0 - 1.0, v = vp.z;
  if (face == 0) { p = vec3(b.x + u * hw, b.y + (above ? y1 : y0), b.z + (v * 2.0 - 1.0) * hw); vN = vec3(0.0, above ? 1.0 : -1.0, 0.0); }
  else if (face == 1) { p = vec3(b.x + s.x * hw, b.y + mix(y0, y1, v), b.z + u * hw); vN = vec3(s.x, 0.0, 0.0); }
  else { p = vec3(b.x + u * hw, b.y + mix(y0, y1, v), b.z + s.y * hw); vN = vec3(0.0, 0.0, s.y); }
  float tone = 0.88 + 0.24 * h1(b.xz);                                // tree-to-tree tone, like the leaves' per-tree tint
  vec3 c = box == 0 ? unpackRGB(fb.z) : unpackRGB(fb.y) * tone * (box == 1 ? 0.86 : 1.0);   // the lower crown in its own shade
  vAlb = pow(c, vec3(2.2)) * 0.75;
  bool hide = maskAt(b.xz) > 0.999 || surfAt(b.xz) > 0.999;
  finish(p, hide, 0.0);
  vEmi = 0.0;
}`;
export const FOREST_FRAG = `
uniform float daylight, vibrance;
uniform vec3 skyLight, ambient, keyDir, keyRad;
varying vec3 vWorld; varying float vFog; varying vec3 vSky;
varying vec3 vAlb; varying vec3 vN;
${TONE_GLSL}
void main() {
  vec3 n = normalize(vN);
  float shade = n.y > 0.5 ? 1.0 : n.y < -0.5 ? 0.5 : abs(n.x) > 0.5 ? 0.8 : 0.66;   // the chunk's face shades
  float nightK = clamp(1.0 - daylight * 1.6, 0.0, 1.0);
  vec3 c = vAlb * shade * ((skyLight + ambient) * 0.9 + keyRad * max(dot(n, keyDir), 0.0) * 0.9 + vec3(0.035, 0.04, 0.09) * 0.8 * nightK);
  float l = dot(c, vec3(0.299, 0.587, 0.114));
  c = mix(vec3(l), c, vibrance);
  c = mix(c, vSky, vFog);
  gl_FragColor = vec4(ewOut(c), 1.0);
}`;

// the base tree: 3 boxes x 3 faces x 1 quad (face, u, v, box)
function baseTree() {
  const vp = [], idx = [];
  for (let box = 0; box < 3; box++) for (let face = 0; face < 3; face++) {
    const o = vp.length / 4;
    for (const [u, v] of [[0, 0], [1, 0], [1, 1], [0, 1]]) vp.push(face, u, v, box);
    idx.push(o, o + 1, o + 2, o, o + 2, o + 3);
  }
  return { vp: new Float32Array(vp), idx };
}

export class FarForest {
  constructor(lod) {
    this.lod = lod;
    this.on = !lod.game.mobile && !/[?&](fartrees|forest)=0(&|$)/.test(globalThis.location?.search || '');
    this.dirty = false; this.stats = { trees: 0, tiles: 0, borrowed: 0, tris: 0 };
    if (!this.on) return;
    const g = new THREE.InstancedBufferGeometry(), bt = baseTree();
    g.setAttribute('vp', new THREE.BufferAttribute(bt.vp, 4));
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(bt.vp.length / 4 * 3), 3));   // three wants a position attribute (unused)
    g.setIndex(bt.idx);
    g.setAttribute('fa', new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('fb', new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4).setUsage(THREE.DynamicDrawUsage));
    g.instanceCount = 0;
    lod.bindDeclared?.(FOREST_VERT); lod.bindDeclared?.(FOREST_FRAG);
    const mat = new THREE.ShaderMaterial({ uniforms: lod.uniforms, vertexShader: FOREST_VERT, fragmentShader: FOREST_FRAG, side: THREE.DoubleSide });
    this.mesh = new THREE.Mesh(g, mat); this.mesh.frustumCulled = false; this.mesh.renderOrder = -8; this.mesh.visible = false; this.mesh.name = 'farforest';
    lod.group.add(this.mesh);
  }
  reset() { if (this.mesh) { this.mesh.geometry.instanceCount = 0; this.mesh.visible = false; } this.stats.trees = 0; }
  // a far tile's trees arrived (lodworker.js runForest): kept on the tile record, drawn from the next fill
  receive(m, t) {
    if (!this.on || !t) return;
    t.forest = m.inst; t.forestT = -1e6; this.dirty = true;   // the trees replace the canopy layer in the same frame (no gap, no regrow)
    // take the canopy layer off the tile's heights (the worker baked it in so the forest never went missing before now)
    const L = m.lift, lod = this.lod;
    if (L && t.ready && !t.preview && t.layer >= 0 && t.layer !== lod.PH) {
      const D = lod.hmap.image.data, o = t.layer * L.length * 4;
      for (let k = 0; k < L.length; k++) if (L[k] > 0) D[o + k * 4] -= L[k];
      lod.hmap.addLayerUpdate(t.layer); lod.hmap.needsUpdate = true;
    }
  }
  // the instance buffer from the shown tiles (lod.js update, when the picked set changes or trees arrive). A shown
  // tile whose trees are not in yet borrows the trees inside it from a coarser or finer tile that has them (the same
  // trees: placement does not depend on the tile), so a level switch never takes the forest away
  fill(picked) {
    if (!this.on || !this.dirty) return;
    this.dirty = false;
    const g = this.mesh.geometry, A = g.attributes.fa.array, Bf = g.attributes.fb.array, tiles = this.lod.tiles, key = (x, z, s) => s + ':' + x + ':' + z;
    let n = 0, nt = 0, borrowed = 0;
    const put = (L, T0, x0, z0, x1, z1) => {
      for (let i = 0; i < L.length && n < MAX; i += FOREST_STRIDE) {
        const x = L[i], z = L[i + 2];
        if (x < x0 || x >= x1 || z < z0 || z >= z1) continue;
        const o = n * 4;
        A[o] = x; A[o + 1] = L[i + 1]; A[o + 2] = z; A[o + 3] = L[i + 3];
        Bf[o] = L[i + 4]; Bf[o + 1] = L[i + 5]; Bf[o + 2] = L[i + 6]; Bf[o + 3] = T0;
        n++;
      }
    };
    for (const t of picked) {
      if (!t.ready || t.ph) continue;
      const S = t.size, x1 = t.x + S, z1 = t.z + S;
      if (t.forest) { put(t.forest, t.forestT, t.x, t.z, x1, z1); nt++; continue; }
      const cell = S / 64; if (cell > 16 || (cell <= 4 && t.trees)) continue;   // cells of 2-4 with their sprite trees in: those draw them
      // a coarser tile that has them (zooming in; also near tiles until their sprite trees arrive), else the 4 finer ones (zooming out)
      let done = false;
      for (let P = S * 2; P <= S * 8 && !done; P *= 2) {
        const p = tiles.get(key(Math.floor(t.x / P) * P, Math.floor(t.z / P) * P, P));
        if (p?.forest) { put(p.forest, -1e6, t.x, t.z, x1, z1); done = true; borrowed++; t.borrowed = true; }
      }
      if (!done && cell > 4) { const h = S / 2; for (const [a, b] of [[0, 0], [h, 0], [0, h], [h, h]]) { const c = tiles.get(key(t.x + a, t.z + b, h)); if (c?.forest) { put(c.forest, -1e6, c.x, c.z, c.x + h, c.z + h); borrowed++; t.borrowed = true; } } }
    }
    g.instanceCount = n; this.mesh.visible = n > 0;
    for (const k of ['fa', 'fb']) { const at = g.attributes[k]; at.clearUpdateRanges(); at.addUpdateRange(0, n * 4); at.needsUpdate = true; }
    this.stats.trees = n; this.stats.tiles = nt; this.stats.borrowed = borrowed; this.stats.tris = n * 18;
  }
}
