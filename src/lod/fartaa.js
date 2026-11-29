// Temporal averaging of the half-resolution far pass (Leif 2026-11-29: "the pixelation system is a stylized version of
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
  vec4 c = texelFetch(curC, p, 0);
  c.a = c.a > 1e-4 ? 1.0 : 0.0;   // covered pixels are opaque (rgb is then premultiplied as is); sky pixels keep only additive light
  vec4 lo = c, hi = c;
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    if (i == 0 && j == 0) continue;
    vec4 q = texelFetch(curC, clamp(p + ivec2(i, j), ivec2(0), sz - 1), 0); q.a = q.a > 1e-4 ? 1.0 : 0.0;
    lo = min(lo, q); hi = max(hi, q);
  }
  if (histOk < 0.5) { gl_FragColor = c; return; }
  // where this pixel's surface was last frame (sky: depth 1, a direction only)
  float z = texelFetch(curD, p, 0).r;
  vec2 ndc = (vec2(p) + 0.5) / vec2(sz) * 2.0 - 1.0;
  vec4 w = invCur * vec4(ndc, z * 2.0 - 1.0, 1.0);
  vec4 pc = prevVP * vec4(w.xyz / w.w, 1.0);
  vec2 puv = pc.w > 0.0 ? pc.xy / pc.w * 0.5 + 0.5 : vec2(-1.0);
  if (puv.x < 0.0 || puv.y < 0.0 || puv.x > 1.0 || puv.y > 1.0) { gl_FragColor = c; return; }
  vec4 h = clamp(texture2D(hist, puv), lo, hi);
  gl_FragColor = mix(h, c, 0.125);
}`;
export const COMPOSE_FRAG = `
uniform sampler2D farTex;
varying vec2 vUv;
void main() {
  ivec2 sz = textureSize(farTex, 0);
  vec4 s = texelFetch(farTex, clamp(ivec2(vUv * vec2(sz)), ivec2(0), sz - 1), 0);   // nearest: crisp big pixels
  gl_FragColor = s;                                     // premultiplied: rgb + sky x (1 - coverage)
}`;
const HALTON = [[0.5, 0.333], [0.25, 0.667], [0.75, 0.111], [0.125, 0.444], [0.625, 0.778], [0.375, 0.222], [0.875, 0.556], [0.0625, 0.889]];

export class FarTAA {
  constructor() {
    this.on = !/[?&]fartaa=0(&|$)/.test(globalThis.location?.search || '');
    this.frame = 0; this.ok = false;
    const mk = () => new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false, stencilBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false });
    this.h = [mk(), mk()]; this.i = 0;
    this.mat = new THREE.ShaderMaterial({ uniforms: { curC: { value: null }, curD: { value: null }, hist: { value: null }, invCur: { value: new THREE.Matrix4() }, prevVP: { value: new THREE.Matrix4() }, jit: { value: new THREE.Vector2() }, histOk: { value: 0 } },
      vertexShader: TAA_VERT, fragmentShader: TAA_FRAG, depthTest: false, depthWrite: false, blending: THREE.NoBlending });
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    this.quad = new THREE.Mesh(g, this.mat); this.quad.frustumCulled = false;
    this.scene = new THREE.Scene(); this.scene.add(this.quad);
    this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.prevVP = new THREE.Matrix4(); this.vp = new THREE.Matrix4();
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
  resolve(renderer, rt, P, V, Pj) {
    const w = rt.width, h = rt.height;
    for (const t of this.h) if (t.width !== w || t.height !== h) { t.setSize(w, h); this.ok = false; }
    const src = this.h[this.i], dst = this.h[this.i ^ 1], U = this.mat.uniforms;
    U.curC.value = rt.texture; U.curD.value = rt.depthTexture; U.hist.value = src.texture; U.histOk.value = this.ok ? 1 : 0;
    U.invCur.value.multiplyMatrices(Pj, V).invert();
    U.prevVP.value.copy(this.prevVP);
    renderer.setRenderTarget(dst); renderer.render(this.scene, this.cam);
    this.i ^= 1; this.ok = true;
    this.prevVP.multiplyMatrices(P, V);
  }
}
