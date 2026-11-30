// Far trees as pixel-art sprites (main thread; the sprites are made in the LOD worker, src/lod/treesprites.js). Leif
// 2026-11-29: "the huge LOD trees need to stop; do proper pixel-art versions of the real generated meshes"; "every
// single tree". Every tree of a near LOD tile (cells <= TREE_CELL blocks, beyond the real-block surface ring) stands at its
// true place and size as a camera-facing sprite of its real voxel model, drawn in the half-resolution far pass. Sprites
// live in one 64 x 64 x LAYERS texture array with mipmaps (prefiltered: a tree a few pixels tall shows the average of its
// blocks, never a shimmering point sample) read nearest within a level (crisp pixel art). Lit like the LOD terrain (sky +
// ambient, the key light on the side facing the camera) and fogged with the LOD's own fog (COMMON finish). Hidden where the
// chunks or the surface ring show the real tree (mask red / green). Tiles with sprites draw no canopy layer
// (lodworker.js liftK), coarser tiles keep it.
import * as THREE from '../../vendor/three.module.js';
import { COMMON_GLSL } from './shaders.js';
import { TONE_GLSL } from '../sky.js';
import { SPR } from './treesprites.js';

const LAYERS = 768, MAX = 120000;   // 768 sprites (12 MB + mips)
export const TREE_VERT = `
attribute vec4 ta;                         // x, y (base + sprite y0), z, layer
attribute vec4 tb;                         // width, height (blocks), x offset of the sprite's left edge, uv width / 64 (negative: mirrored)
varying vec3 vUvL;
flat varying float vZ;                     // the tree base's depth in the far pass (its own depth test against the far terrain)
uniform vec2 bufRes;                       // the drawing buffer (px)
${COMMON_GLSL}
void main() {
  vec3 b = ta.xyz;
  vec3 V = cameraPosition - b; vec2 r = normalize(vec2(V.z, -V.x) + 1e-6);   // camera-facing about the vertical axis
  float u = position.x, v = position.y;
  vec3 w = vec3(b.x + r.x * (tb.z + u * tb.x), b.y + v * tb.y, b.z + r.y * (tb.z + u * tb.x));
  float us = abs(tb.w);
  vUvL = vec3(tb.w < 0.0 ? (1.0 - u) * us : u * us, v * us * tb.y / tb.x, ta.w);   // the sprite's w x h texels from the layer's corner
  bool hide = maskAt(b.xz) > 0.999 || surfAt(b.xz) > 0.999;
  finish(w, hide, 0.0);
  vEmi = 0.0;
  // one sprite per object, never re-pixelated by a screen filter (Leif 2026-11-30: "trees and forests jitter like crazy
  // because of the pixel art ... render the pixel art once ... and then move it based on perspective: the 2D sprite. One per
  // object"): the whole quad moves in whole buffer pixels (its base snapped to the pixel grid), so the sprite's own texels
  // keep their pattern while you turn or walk; only its size follows the distance
  vec4 bc = lodProj * viewMatrix * vec4(b, 1.0);
  if (bc.w > 0.0 && gl_Position.w > 0.0) {
    vec2 px = (bc.xy / bc.w * 0.5 + 0.5) * bufRes, sn = floor(px) + 0.5;
    gl_Position.xy += (sn - px) / bufRes * 2.0 * gl_Position.w;
    vZ = bc.z / bc.w * 0.5 + 0.5;
  } else vZ = 0.0;
}`;
export const TREE_FRAG = `
uniform highp sampler2DArray spr;
uniform highp sampler2D farDep;            // the far pass's depth (lod.js renderFar): far terrain in front of the tree hides it
uniform vec3 farK;                         // far pixels per buffer pixel, lattice origin x, y (the far pass is drawn shifted by it)
flat varying float vZ;
uniform float daylight, vibrance;
uniform vec3 skyLight, ambient, keyDir, keyRad;
varying vec3 vWorld; varying float vFog; varying vec3 vSky;
varying vec3 vUvL;
${TONE_GLSL}
void main() {
  vec4 s = texture(spr, vUvL);
  if (s.a < 0.5) discard;
  ivec2 ds = textureSize(farDep, 0), fp = clamp(ivec2((gl_FragCoord.xy - farK.yz) * farK.x), ivec2(0), ds - 1);
  if (texelFetch(farDep, fp, 0).r < vZ - 2e-5) discard;   // the far terrain stands in front
  vec3 alb = pow(s.rgb / s.a, vec3(2.2)) * 0.75;
  vec3 V = normalize(cameraPosition - vWorld);
  vec3 n = normalize(vec3(V.x, 0.0, V.z) * 0.8 + vec3(0.0, 0.6, 0.0));
  float nightK = clamp(1.0 - daylight * 1.6, 0.0, 1.0);   // the night fill of the terrain (world.js, lod/shaders.js)
  vec3 c = alb * ((skyLight + ambient) * 0.9 + keyRad * max(dot(n, keyDir), 0.0) * 0.9 + vec3(0.035, 0.04, 0.09) * 0.8 * nightK);
  float l = dot(c, vec3(0.299, 0.587, 0.114));
  c = mix(vec3(l), c, vibrance);
  c = mix(c, vSky, vFog);
  gl_FragColor = vec4(ewOut(c), 1.0);
}`;

export class FarTrees {
  constructor(lod) {
    this.lod = lod;
    this.on = !lod.game.mobile && !/[?&]fartrees=0(&|$)/.test(globalThis.location?.search || '');
    this.meta = new Map();                  // sprite key -> { layer, w, h, x0, y0, sc }
    this.next = 0; this.dirty = false; this.stats = { sprites: 0, trees: 0, full: 0 };
    if (!this.on) return;
    const data = new Uint8Array(SPR * SPR * 4 * LAYERS);
    this.tex = new THREE.DataArrayTexture(data, SPR, SPR, LAYERS);
    this.tex.format = THREE.RGBAFormat; this.tex.type = THREE.UnsignedByteType;
    this.tex.magFilter = THREE.NearestFilter; this.tex.minFilter = THREE.NearestMipmapNearestFilter; this.tex.generateMipmaps = true; this.tex.needsUpdate = true;
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0]), 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    g.setAttribute('ta', new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('tb', new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4).setUsage(THREE.DynamicDrawUsage));
    g.instanceCount = 0;
    lod.bindDeclared?.(TREE_VERT); lod.bindDeclared?.(TREE_FRAG);
    // drawn in the main scene right after the far view is composited (renderOrder -7.9 > farQuad -8), at the buffer's own
    // pixels with nearest texels, alpha 1: outside the screen pixel-art filter's mask (post.js pxArt), so no screen-space
    // lattice ever resamples a tree. The near world draws over it; the far terrain hides it by the far pass's depth
    this.farK = new THREE.Vector3(1, 0, 0); this.bufRes = new THREE.Vector2(1, 1);
    const mat = new THREE.ShaderMaterial({ uniforms: Object.assign({}, lod.uniforms, { spr: { value: this.tex }, farDep: { value: lod.farRT?.depthTexture || null }, farK: { value: this.farK }, bufRes: { value: this.bufRes } }),
      vertexShader: TREE_VERT, fragmentShader: TREE_FRAG, side: THREE.DoubleSide, depthTest: false, depthWrite: false, blending: THREE.NoBlending });
    this.mesh = new THREE.Mesh(g, mat); this.mesh.frustumCulled = false; this.mesh.renderOrder = -7.9; this.mesh.visible = false; this.mesh.name = 'fartrees';
    this.n = 0;
    lod.game.scene.add(this.mesh);
  }
  reset() { this.meta.clear(); this.next = 0; this.n = 0; if (this.mesh) { this.mesh.geometry.instanceCount = 0; this.mesh.visible = false; } }
  // per frame after the far pass (lod.js renderFar): its depth target, scale and lattice origin; hidden with the far view
  frame(renderer, farRT, scale, ox, oy) {
    if (!this.mesh) return;
    this.mesh.visible = this.n > 0 && this.lod.group.visible;
    const u = this.mesh.material.uniforms; u.farDep.value = farRT.depthTexture;
    this.farK.set(scale, ox, oy);
    const db = renderer.getDrawingBufferSize(this._db ||= new this.bufRes.constructor()); this.bufRes.copy(db);
  }
  receive(m, t) {
    if (!this.on) return;
    for (const sp of m.sprites || []) {
      if (this.meta.has(sp.key)) continue;
      if (this.next >= LAYERS) { this.stats.full++; continue; }
      const layer = this.next++;
      this.tex.image.data.set(sp.data, layer * SPR * SPR * 4); this.tex.addLayerUpdate(layer); this.tex.needsUpdate = true;
      this.meta.set(sp.key, { layer, w: sp.w, h: sp.h, x0: sp.x0, y0: sp.y0, sc: sp.sc });
    }
    if (t) { t.trees = m.inst; this.dirty = true; }
    this.stats.sprites = this.meta.size;
  }
  // the instance buffer from the shown tiles (lod.js update, at most 5x a second like the structure boxes)
  fill(picked) {
    if (!this.on || !this.dirty) return;
    this.dirty = false;
    const g = this.mesh.geometry, A = g.attributes.ta.array, B = g.attributes.tb.array;
    let n = 0;
    for (const t of picked) {
      const L = t.ready && t.trees; if (!L) continue;
      for (let i = 0; i < L.length && n < MAX; i += 5) {
        const s = this.meta.get(L[i + 3]); if (!s) continue;
        const o = n * 4, mir = L[i + 4] > 0.5, W = s.w * s.sc, H = s.h * s.sc;
        A[o] = L[i]; A[o + 1] = L[i + 1] + s.y0; A[o + 2] = L[i + 2]; A[o + 3] = s.layer;
        B[o] = W; B[o + 1] = H; B[o + 2] = mir ? -(s.x0 + W) + 0.5 : s.x0 - 0.5; B[o + 3] = (mir ? -1 : 1) * s.w / SPR;
        n++;
      }
    }
    g.instanceCount = n; this.n = n; this.mesh.visible = n > 0 && this.lod.group.visible;
    for (const k of ['ta', 'tb']) { const at = g.attributes[k]; at.clearUpdateRanges(); at.addUpdateRange(0, n * 4); at.needsUpdate = true; }
    this.stats.trees = n;
  }
}
