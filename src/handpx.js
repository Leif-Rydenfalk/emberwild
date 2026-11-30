// The hand and held item as pixel art (Leif 2026-11-29: "apply the same pixelation ... to the hand and held items"; the
// far view and the sky are already pixel art, lod.js renderFar). game.handRoot (src/fphand.js, parented to the camera) is
// drawn on its own, at HAND_SCALE of the canvas with no MSAA, into a small HDR target, and that target is composited
// over the scene with nearest upscaling as the last thing the scene pass draws: every hand pixel a crisp square block,
// before the glow and the grade (the hand keeps the world's HDR look). Its lights mirror the scene's hemisphere and sun
// (main.js sets them each frame). For the draw the hand group moves under a proxy that carries the camera's matrix, and
// goes back under the camera right after, so nothing else sees a difference. ?handpx=0: the hand drawn in the scene.
import * as THREE from '../vendor/three.module.js';

import { PXG } from './pxgrid.js';
const HAND_SCALE = () => 2 / PXG.BP;   // 2 x 2 screen pixels per hand pixel: half the buffer at full resolution, the whole buffer on the half-resolution grid (src/pxgrid.js)

export class HandPixels {
  constructor(game) {
    this.game = game;
    this.on = !/[?&]handpx=0(&|$)/.test(globalThis.location?.search || '') && !game.mobile && HAND_SCALE() < 1;   // on the half-resolution grid (src/pxgrid.js) the scene's own pixels are already the hand's 2 x 2 blocks: drawn in the scene, no extra target or composite
    if (!this.on) return;
    this.scene = new THREE.Scene(); this.scene.name = 'handpx';
    this.hemi = new THREE.HemisphereLight(); this.sun = new THREE.DirectionalLight(); this.scene.add(this.hemi, this.sun);
    this.proxy = new THREE.Group(); this.proxy.matrixAutoUpdate = false; this.scene.add(this.proxy);
    this.rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: true, stencilBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, generateMipmaps: false });
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    this.quad = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: { handTex: { value: this.rt.texture } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: 'uniform sampler2D handTex; varying vec2 vUv; void main(){ vec4 s = texture2D(handTex, vUv); if (s.a < 0.5) discard; gl_FragColor = vec4(s.rgb, 1.0); }',
      depthTest: false, depthWrite: false, transparent: true, blending: THREE.NoBlending }));
    this.quad.frustumCulled = false; this.quad.renderOrder = 100000; this.quad.name = 'handpx'; this.quad.visible = false;
    game.scene.add(this.quad);
    this._v = new THREE.Vector2(); this._c = new THREE.Color();
  }
  // before the composer: draw the hand into its target; after(): put the hand group back under the camera
  before(renderer, cam) {
    const g = this.game, hr = g.handRoot;
    if (!this.on || !hr || !hr.visible || hr.parent !== cam || !hr.children.some(c => c.visible)) { if (this.quad) this.quad.visible = false; return; }
    const db = renderer.getDrawingBufferSize(this._v), w = Math.max(1, Math.round(db.x * HAND_SCALE())), h = Math.max(1, Math.round(db.y * HAND_SCALE()));
    if (this.rt.width !== w || this.rt.height !== h) this.rt.setSize(w, h);
    this.hemi.color.copy(g.hemi.color); this.hemi.groundColor.copy(g.hemi.groundColor); this.hemi.intensity = g.hemi.intensity;
    this.sun.color.copy(g.sunLight.color); this.sun.intensity = g.sunLight.intensity; this.sun.position.copy(g.sunLight.position);
    cam.updateMatrixWorld();
    this.proxy.matrix.copy(cam.matrixWorld); this.proxy.matrixWorldNeedsUpdate = true;
    this.proxy.add(hr); this.moved = true;
    const prev = renderer.getRenderTarget(), pc = renderer.getClearColor(this._c), pa = renderer.getClearAlpha(), ac = renderer.autoClear;
    try {
      renderer.setRenderTarget(this.rt); renderer.setClearColor(0x000000, 0); renderer.autoClear = true;
      renderer.render(this.scene, cam);
    } finally { renderer.setRenderTarget(prev); renderer.setClearColor(pc, pa); renderer.autoClear = ac; }
    this.quad.visible = true;
  }
  after(cam) {
    if (!this.moved) return;
    this.moved = false;
    cam.add(this.game.handRoot);
  }
}
