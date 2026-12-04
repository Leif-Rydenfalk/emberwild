// The far view's pixel-art filter (Leif 2026-11-29 201520: "render the triangles normally, then slap a pixelation filter on the
// actual already-drawn image, not pixelate the texture"). The far pass draws at full resolution; DOWN_FRAG averages each
// 2 x 2 block of the real rendered pixels (an area filter: the anti-aliasing), the temporal pass below stabilises it, and
// COMPOSE_FRAG upscales it nearest as crisp 2 x 2 blocks, 4 x 4 beyond PX4_D blocks (the farther, the more pixelated).
// Temporal averaging of the pixelated far pass (Leif 2026-11-29: "the pixelation system is a stylized version of
// anti-aliasing: render many pixels as one pixel, simulating bigger anti-aliasing, with faster rendering, better look and
// more detail"). Each frame the far pass (lod.js renderFar) is drawn with its pixel grid shifted by a sub-pixel offset
// (an 8-step Halton pattern, +-half a far pixel); this pass reprojects last frame's result to where each far pixel's
// surface was (its depth, last frame's unjittered view-projection), clamps it to the colour range of the current 3 x 3
// neighbourhood (no ghosts when something moves or appears) and blends 1/8 of the new frame in. Over a few frames every
// big pixel converges to the AVERAGE of the detail under it (texture, small structures, silhouette coverage) instead of
// one point sample that shimmers: supersampled anti-aliasing at the big-pixel grid for one extra quarter-resolution pass.
// Colour is premultiplied by coverage, so a silhouette edge against the sky becomes a partly covered pixel (the composite
// blends it over the sky) instead of a pixel that flips between land and sky every frame. ?fartaa=0: off.
import * as THREE from '../../vendor/three.module.js';

export const TAA_VERT = `
varying vec2 vUv;
void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
export const TAA_FRAG = `
uniform sampler2D curC;
uniform highp sampler2D curD;
uniform sampler2D hist;
uniform mat4 invCur, prevVP;
uniform vec2 jit;            // this frame's jitter in far pixels
uniform float histOk;
varying vec2 vUv;
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy), sz = textureSize(curC, 0);
  vec4 c = texelFetch(curC, p, 0);                      // premultiplied block average (DOWN_FRAG)
  vec4 lo = c, hi = c;
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    if (i == 0 && j == 0) continue;
    vec4 q = texelFetch(curC, clamp(p + ivec2(i, j), ivec2(0), sz - 1), 0);
    lo = min(lo, q); hi = max(hi, q);
  }
  if (histOk < 0.5) { gl_FragColor = c; return; }
  // where this pixel's surface was last frame (sky: depth 1, a direction only)
  float z = min(min(texelFetch(curD, p * 2, 0).r, texelFetch(curD, p * 2 + ivec2(1, 0), 0).r), min(texelFetch(curD, p * 2 + ivec2(0, 1), 0).r, texelFetch(curD, p * 2 + ivec2(1, 1), 0).r));   // the block's nearest surface (full-resolution depth)
  vec2 ndc = (vec2(p) + 0.5) / vec2(sz) * 2.0 - 1.0;
  vec4 w = invCur * vec4(ndc, z * 2.0 - 1.0, 1.0);
  vec4 pc = prevVP * vec4(w.xyz / w.w, 1.0);
  vec2 puv = pc.w > 0.0 ? pc.xy / pc.w * 0.5 + 0.5 : vec2(-1.0);
  if (puv.x < 0.0 || puv.y < 0.0 || puv.x > 1.0 || puv.y > 1.0) { gl_FragColor = c; return; }
  vec4 h = clamp(texture2D(hist, puv), lo, hi);
  gl_FragColor = mix(h, c, 0.125);
}`;
export const DOWN_FRAG = `
uniform sampler2D src;
void main() {
  ivec2 b = ivec2(gl_FragCoord.xy) * 2;
  vec4 acc = vec4(0.0);
  for (int j = 0; j < 2; j++) for (int i = 0; i < 2; i++) { vec4 q = texelFetch(src, b + ivec2(i, j), 0); acc += vec4(q.rgb, q.a > 1e-4 ? 1.0 : 0.0); }
  gl_FragColor = acc * 0.25;                            // premultiplied: rgb summed (covered colour or additive light), coverage
}`;
// Leif 2026-11-29 ~21:45 (214356, 214540): "Pixel art version is bad. It's sometimes sharp and sometimes not, and not enough
// pixelation"; "it shouldn't look blurry; it should look sharp and pixel art". So: one fixed screen grid, every big pixel ONE
// flat colour (the mean of the real rendered pixels inside it, DOWN_FRAG), hard edges, nearest upscale, no temporal blend.
// The far pass draws at half resolution (lod.js farScale), DOWN_FRAG averages 2 x 2 of those: a big pixel is 4 x 4 screen
// pixels; beyond PX8 blocks (decided per 8 x 8 block from the depth at its centre) 8 x 8: the exact mean of its four 4 x 4
// means (one linear tap on their shared corner), still one flat colour.
// The 2 x 2 area average is done here, in the composite, straight from the full-resolution far target (farFull 1):
// the separate DOWN pass ('farpx': its own render target, one more render pass and a store + load of its target on a
// tile GPU) is gone. Each big pixel's 4 texels are the same for all of its screen pixels, so the extra fetches hit the
// cache. The same mean as DOWN_FRAG, bit for bit (same sum, same coverage rule). farFull 0: farTex is already averaged
// (the ?fartaa=1 temporal output).
export const COMPOSE_FRAG = `
#ifndef BP
#define BP 4
#endif
uniform sampler2D farTex;
uniform highp sampler2D farDep;
uniform vec3 pxInfo;         // near, far of the far pass, PX8 distance (>= 1e8: off, no depth read)
uniform vec2 pxOff;          // the lattice origin on screen (0..BP-1 px): the far pass was drawn shifted by it (lod.js renderFar)
uniform float farFull;       // 1: farTex is the full-resolution far target (average 2 x 2 here); 0: already averaged
uniform float farPad;        // overscan margin in far-target pixels on each side (lod.js renderFar: prevents edge clamp smear)
varying vec2 vUv;
ivec2 fs, hs;
vec4 blk(ivec2 j) {          // big pixel j: the premultiplied mean of its 2 x 2 far-target pixels (DOWN_FRAG)
  if (farFull < 0.5) return texelFetch(farTex, clamp(j, ivec2(0), hs - 1), 0);
  ivec2 b = j * 2 + ivec2(farPad + 0.5); vec4 acc = vec4(0.0);
  for (int y = 0; y < 2; y++) for (int x = 0; x < 2; x++) { vec4 q = texelFetch(farTex, clamp(b + ivec2(x, y), ivec2(0), fs - 1), 0); acc += vec4(q.rgb, q.a > 1e-4 ? 1.0 : 0.0); }
  return acc * 0.25;
}
void main() {
  fs = textureSize(farTex, 0); hs = farFull > 0.5 ? max(fs / 2, ivec2(1)) : fs;
  ivec2 fc = ivec2(gl_FragCoord.xy) - ivec2(pxOff) + 2 * BP;   // BP: big pixel in buffer pixels (src/pxgrid.js; 4 at full resolution)
  ivec2 j4 = fc / BP - 2, j8 = fc / (2 * BP) - 1;   // this pixel's 4 x 4 and 8 x 8 big pixels (texel index of the averaged far pass)
  vec4 s;
  bool big = false;
  if (pxInfo.z < 1e8) {      // 8 x 8 beyond PX8 (off by default, lod.js PX4_D): the 8 x 8 block's centre decides its size
    ivec2 ds = textureSize(farDep, 0);
    float z = texelFetch(farDep, clamp(j8 * 4 + 2 + ivec2(farPad + 0.5), ivec2(0), ds - 1), 0).r * 2.0 - 1.0;
    big = 2.0 * pxInfo.x * pxInfo.y / (pxInfo.y + pxInfo.x - z * (pxInfo.y - pxInfo.x)) > pxInfo.z;
  }
  if (big) s = 0.25 * (blk(j8 * 2) + blk(j8 * 2 + ivec2(1, 0)) + blk(j8 * 2 + ivec2(0, 1)) + blk(j8 * 2 + ivec2(1, 1)));   // 8 x 8: the mean of its four 4 x 4 big pixels
  else s = blk(j4);                                     // 4 x 4: one flat colour
  gl_FragColor = s;                                     // premultiplied: rgb + sky x (1 - coverage)
}`;
const HALTON = [[0.5, 0.333], [0.25, 0.667], [0.75, 0.111], [0.125, 0.444], [0.625, 0.778], [0.375, 0.222], [0.875, 0.556], [0.0625, 0.889]];

export class FarTAA {
  constructor() {
    // off (Leif ~21:45: no blur, no smear while moving): ?fartaa=1 brings the old temporal pass back for A/B only
    this.on = /[?&]fartaa=1(&|$)/.test(globalThis.location?.search || '');
    this.frame = 0; this.ok = false;
    const mk = () => new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false, stencilBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false });
    this.h = [mk(), mk()]; this.i = 0;
    this.mat = new THREE.ShaderMaterial({ uniforms: { curC: { value: null }, curD: { value: null }, hist: { value: null }, invCur: { value: new THREE.Matrix4() }, prevVP: { value: new THREE.Matrix4() }, jit: { value: new THREE.Vector2() }, histOk: { value: 0 } },
      vertexShader: TAA_VERT, fragmentShader: TAA_FRAG, depthTest: false, depthWrite: false, blending: THREE.NoBlending });
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    this.quad = new THREE.Mesh(g, this.mat); this.quad.frustumCulled = false;
    this.scene = new THREE.Scene(); this.scene.name = 'fartaa'; this.scene.add(this.quad);
    this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.prevVP = new THREE.Matrix4(); this.vp = new THREE.Matrix4();
    this.down = mk(); this.downMat = new THREE.ShaderMaterial({ uniforms: { src: { value: null } }, vertexShader: TAA_VERT, fragmentShader: DOWN_FRAG, depthTest: false, depthWrite: false, blending: THREE.NoBlending });
    this.downQuad = new THREE.Mesh(g, this.downMat); this.downQuad.frustumCulled = false; this.downScene = new THREE.Scene(); this.downScene.name = 'farpx'; this.downScene.add(this.downQuad);
  }
  get output() { return this.h[this.i].texture; }
  reset() { this.ok = false; }
  // shift the projection (in place) by this frame's sub-pixel offset; returns [jx, jy] in far pixels
  jitter(P, w, h) {
    if (!this.on) return [0, 0];
    const [a, b] = HALTON[this.frame++ & 7], jx = a - 0.5, jy = b - 0.5, e = P.elements;
    e[8] += jx * 2 / w; e[9] += jy * 2 / h;
    return [jx, jy];
  }
  // after the far pass drew into rt (with its depthTexture): accumulate. P: the unjittered projection, V: the view matrix
  // the 2 x 2 area average of the full-resolution far pass (always), then the temporal pass on it (when on)
  pixelate(renderer, rt) {
    const w = Math.max(1, rt.width >> 1), h = Math.max(1, rt.height >> 1);
    if (this.down.width !== w || this.down.height !== h) this.down.setSize(w, h);
    this.downMat.uniforms.src.value = rt.texture;
    renderer.setRenderTarget(this.down); renderer.render(this.downScene, this.cam);
    return this.down;
  }
  resolve(renderer, rt, P, V, Pj) {
    const src0 = this.pixelate(renderer, rt), w = src0.width, h = src0.height;
    for (const t of this.h) if (t.width !== w || t.height !== h) { t.setSize(w, h); this.ok = false; }
    const src = this.h[this.i], dst = this.h[this.i ^ 1], U = this.mat.uniforms;
    U.curC.value = src0.texture; U.curD.value = rt.depthTexture; U.hist.value = src.texture; U.histOk.value = this.ok ? 1 : 0;
    U.invCur.value.multiplyMatrices(Pj, V).invert();
    U.prevVP.value.copy(this.prevVP);
    renderer.setRenderTarget(dst); renderer.render(this.scene, this.cam);
    this.i ^= 1; this.ok = true;
    this.prevVP.multiplyMatrices(P, V);
  }
}
