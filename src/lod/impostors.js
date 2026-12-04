// Impostors for the far 1:1 structures (Leif 2026-11-29: "render distant castles, villages ... once from their real mesh
// and textures at real size into a sprite, run the pixel-art filter, draw the sprite and swap to geometry up close;
// re-render only when something changes, like the time of day"; "render them at their correct size but as pixel art,
// not a huge version of the same block").
// A castle, tower or village farther than IMP_IN blocks (src/lod/farstruct.js sites) is not drawn as geometry every frame.
// Its real mesh (the chunk material, the real lighting and textures) is rendered once from the eye, in the eye's exact
// perspective, into an off-screen target at SS x SS (4 x 4) samples per far-pass pixel; a resolve pass averages the covered
// samples of each pixel (pixel art: the true colours of the detail averaged, a crisp silhouette, no aliasing noise) and
// stores the depth of the nearest sample. The sprite is a quad on the plane through the site's centre facing the bake
// eye: from the bake eye the quad shows exactly what the geometry showed (a plane seen from the projection centre), and
// every pixel writes its real depth (gl_FragDepth from the stored depth along its ray), so terrain in front of and behind
// the castle occludes it as the geometry would. Drawn in the half-resolution far pass (lod.js renderFar): each texel one
// crisp 2 x 2 screen block. Re-rendered only when:
// - the eye moved enough to shift any part of the site by ERR_PX far pixels (parallax: |eye - bake eye| x radius / d^2),
// - the light changed (the sun / sky / fog uniforms: time of day, weather), a new mesh arrived (level, edits), or the
//   far pass's pixel scale changed (resize);
// - a bake costs the site's triangles once and is spread over frames (BAKE_TRIS a frame).
// Turning the camera never re-renders (the image of a plane seen from its projection centre does not depend on the
// view direction). Water parts stay geometry (their screen-copy refraction belongs to the live frame).
// ?imp=0: off (every site as geometry, as before).
import * as THREE from '../../vendor/three.module.js';
// round 12 (perf builder: Math.hypot allocates on every call in V8, 24-46 MB/s of garbage in flight): sqrt in the per-frame paths
const hypR = (a, b, c = 0) => Math.sqrt(a * a + b * b + c * c);

export const IMP_IN = 380, IMP_OUT = 420;   // blocks to the site's box: impostor beyond IMP_OUT, geometry again inside IMP_IN
const SS = 2;                               // bake samples per screen pixel per axis (2 x 2, averaged by the resolve); the far pass's image filter then averages 2 x 2 of those: 4 x 4 real samples per big pixel (Leif: "render many pixels as one pixel, simulating bigger anti-aliasing")
const BAKE = 1536;                          // the bake target's edge (samples; 28 MB with its depth, made at the first bake): sprites up to 384 far pixels, bigger ones at a coarser scale
const ERR_PX = 0.75;                        // re-render when the parallax error would reach this many far pixels
const BAKE_TRIS = 120000;                   // triangles baked per frame (~5 ms on Leif's M1 at ~45 ns a triangle); at least one mesh
const BAKE_LAYER = 5;                      // the bake camera sees only the meshes being baked (enabled on this layer for the call)
const BAKE_N = 3, BAKE_MS = 2.5;            // new bakes a frame, main-thread ms a frame for bakes (v0.53.69 ran ~60-100 bakes a second on the M1)
const REFRESH_S = 30;                       // and anyway this often (cloud shadows, flicker, slow light drift)

export const IMP_RESOLVE_VERT = `
void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }`;
export const IMP_RESOLVE_FRAG = `
uniform sampler2D srcC;
uniform highp sampler2D srcD;
uniform vec3 nfz;            // bake near, far, centre depth
void main() {
  ivec2 b = ivec2(gl_FragCoord.xy) * SS_N;
  vec3 acc = vec3(0.0); float n = 0.0, zmin = 1e9;
  for (int j = 0; j < SS_N; j++) for (int i = 0; i < SS_N; i++) {
    ivec2 q = b + ivec2(i, j);
    float z = texelFetch(srcD, q, 0).r;
    if (z < 1.0) {
      acc += max(texelFetch(srcC, q, 0).rgb, vec3(0.0)); n += 1.0;
      float zn = z * 2.0 - 1.0;
      zmin = min(zmin, 2.0 * nfz.x * nfz.y / ((nfz.y + nfz.x) - zn * (nfz.y - nfz.x)));
    }
  }
  // a pixel is covered when at least half its samples are (the silhouette neither grows nor shrinks; at 1 of 4 it grew by
  // half a pixel and closed the gaps between towers); its colour is the mean of the covered samples
  gl_FragColor = n * 2.0 >= float(SS_N * SS_N) ? vec4(acc / n, zmin - nfz.z) : vec4(0.0, 0.0, 0.0, 60000.0);
}`;
export const IMP_VERT = `
uniform mat4 lodProj;
varying vec2 vUv;
varying vec3 vW;
void main() {
  vUv = uv; vW = position;
  gl_Position = lodProj * viewMatrix * vec4(position, 1.0);
}`;
export const IMP_FRAG = `
uniform sampler2D impTex;
uniform mat4 lodProj;
uniform vec3 impEye;
uniform float impZ;
varying vec2 vUv;
varying vec3 vW;
void main() {
  vec4 s = texture2D(impTex, vUv);
  if (s.a > 30000.0) discard;
  vec3 S = impEye + (vW - impEye) * ((impZ + s.a) / impZ);    // the real surface point along this texel's bake ray
  vec4 c = lodProj * viewMatrix * vec4(S, 1.0);
  gl_FragDepth = clamp(c.z / c.w * 0.5 + 0.5, 0.0, 1.0);
  gl_FragColor = vec4(s.rgb, 1.0);
}`;

const LIGHT_KEYS = ['daylight', 'skyLight', 'torchLight', 'ambient', 'fogColor', 'sunDir', 'keyDir', 'keyRad', 'skyTop', 'skyHor', 'wet', 'fogK', 'fogSky', 'scatterK', 'evilOn', 'snowK', 'fogFar'];
function lightSig(u) {
  const out = [];
  for (const k of LIGHT_KEYS) {
    const v = u[k]?.value; if (v == null) continue;
    if (typeof v === 'number') out.push(v);
    else if (v.isColor) out.push(v.r, v.g, v.b);
    else if (v.isVector3) out.push(v.x, v.y, v.z);
    else if (v.isVector2) out.push(v.x, v.y);
  }
  return out;
}
function sigDiff(a, b) {
  if (!a || !b || a.length !== b.length) return 1;
  let m = 0; for (let i = 0; i < a.length; i++) m = Math.max(m, Math.abs(a[i] - b[i]) / Math.max(0.25, Math.abs(b[i])));
  return m;
}

export class Impostors {
  constructor(lod) {
    this.lod = lod;
    this.enabled = !/[?&]imp=0(&|$)/.test(globalThis.location?.search || '');
    this.map = new Map();                   // site key -> imp
    this.inD = IMP_IN; this.outD = IMP_OUT;  // (tests move these to A/B one site)
    this.job = null;                        // the bake in progress
    this.cam = new THREE.PerspectiveCamera(); this.cam.layers.set(BAKE_LAYER);
    this.stats = { sites: 0, shown: 0, bakes: 0, bakeTris: 0, ms: 0, err: null };
    this._v = new THREE.Vector3(); this._m = new THREE.Matrix4(); this._p = new THREE.Matrix4();
  }
  init() {
    if (this.rt) return;
    this.rt = new THREE.WebGLRenderTarget(BAKE, BAKE, { type: THREE.HalfFloatType, depthBuffer: true, stencilBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, generateMipmaps: false });
    this.rt.depthTexture = new THREE.DepthTexture(BAKE, BAKE, THREE.FloatType);
    this.rt.scissorTest = true;
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    this.resolveMat = new THREE.ShaderMaterial({ uniforms: { srcC: { value: this.rt.texture }, srcD: { value: this.rt.depthTexture }, nfz: { value: new THREE.Vector3() } },
      vertexShader: IMP_RESOLVE_VERT, fragmentShader: IMP_RESOLVE_FRAG, defines: { SS_N: SS }, depthTest: false, depthWrite: false, blending: THREE.NoBlending });
    this.resolve = new THREE.Mesh(g, this.resolveMat); this.resolve.frustumCulled = false;
    this.resolveScene = new THREE.Scene(); this.resolveScene.name = 'impresolve'; this.resolveScene.add(this.resolve);
    this.ortho = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  }
  reset() {
    for (const im of this.map.values()) this.free(im);
    this.map.clear(); this.job = null;
  }
  free(im) {
    if (im.quad) { this.lod.group.remove(im.quad); im.quad.geometry.dispose(); im.quad.material.dispose(); }
    im.tex?.dispose();
    if (this.job?.im === im) this.job = null;
    if (im.site) for (const m of im.site.meshes) if (m.userData.off) { m.userData.off = false; m.visible = !m.userData.under && !m.userData.hz; }
  }
  // per frame, from lod.update (after the far uploads, before the horizon test)
  update(cam, renderer) {
    const far = this.lod.far;
    if (!this.enabled || !far?.enabled || !renderer) return;
    const t0 = performance.now(), now = t0 / 1000, P = cam.position, u = this.lod.game.world.uniforms, pxS = this.lod.uniforms.pxScale.value;
    const sig = lightSig(u);
    let shown = 0;
    const cands = [];
    for (const [k, im] of this.map) if (!far.sites.has(k) || !far.sites.get(k).meshes.length) { this.free(im); this.map.delete(k); }
    for (const s of far.sites.values()) {
      if (!s.meshes.length) continue;
      let im = this.map.get(s.key);
      const y0 = s.y0 ?? 0, y1 = s.y1 ?? 320;
      const dx = Math.max(s.x0 - P.x, 0, P.x - s.x1 - 1), dy = Math.max(y0 - P.y, 0, P.y - y1 - 1), dz = Math.max(s.z0 - P.z, 0, P.z - s.z1 - 1);
      const d = hypR(dx, dy, dz);
      if (!im) { if (d < this.outD) continue; im = { site: s, on: false, tex: null, quad: null, eye: new THREE.Vector3(), sig: null, meshes: null, t: 0, pxS: 0 }; this.map.set(s.key, im); }
      im.site = s;
      const want = im.on ? d > this.inD : d > this.outD;
      // what a bake of the current state would fix
      if (want) {
        const cx = (s.x0 + s.x1 + 1) / 2, cy = (y0 + y1 + 1) / 2, cz = (s.z0 + s.z1 + 1) / 2;
        const R = hypR(s.x1 + 1 - s.x0, y1 + 1 - y0, s.z1 + 1 - s.z0) / 2, dc = Math.max(1, hypR(cx - P.x, cy - P.y, cz - P.z));
        let pri = 0;
        if (!im.tex) pri = 1e6 - dc;
        else if (im.meshes !== s.meshes) pri = 1e5 - dc;
        else {
          const err = im.eye.distanceTo(P) * R / (dc * dc) * pxS, ls = sigDiff(sig, im.sig), sc = Math.abs(pxS / im.pxS - 1);
          // smooth biome/sky easing creeps ls by ~0.005/frame: gate moderate light shifts behind a 1 s cooldown so stationary views never re-bake continuously
          const lightDue = ls > 0.25 || (ls > 0.05 && now - im.t >= 1.0);
          if (err > ERR_PX || lightDue || sc > 0.05) pri = 1e3 * Math.min(50, err + ls * 20 + sc * 20);
          else if (now - im.t > REFRESH_S) pri = 1;
        }
        if (pri > 0 && this.job?.im !== im) cands.push([pri, im]);
      }
      const on = want && !!im.tex;
      if (on !== im.on || on) this.setOn(im, on);
      if (on) shown++;
    }
    // hand-over fades of impostor sites (a level change while far): the old meshes never draw over the sprite
    for (const f of this.lod.fdraw?.fades || []) for (const m of f.out) if (m.userData.site && this.map.get(m.userData.site.key)?.on) { m.userData.off = true; m.visible = false; }
    // bake: continue the job, else start the most urgent
    let tris = 0, started = 0;
    const tb = performance.now();
    try {
      // budgeted: triangles, at most BAKE_N new bakes and BAKE_MS of main thread a frame (the rest waits, most urgent first)
      while (tris < BAKE_TRIS && (tris === 0 || performance.now() - tb < BAKE_MS)) {
        if (!this.job) {
          if (!cands.length || started >= BAKE_N) break;
          started++;
          cands.sort((a, b) => b[0] - a[0]);
          const [, im] = cands.shift();
          if (!this.start(im, cam, sig, pxS)) continue;
        }
        tris += this.step(renderer, tris);
      }
    } catch (e) { this.stats.err = String(e.message || e); this.job = null; }
    this.stats.sites = this.map.size; this.stats.shown = shown; this.stats.bakeTris = tris;
    this.stats.ms = this.stats.ms * 0.95 + (performance.now() - t0) * 0.05;
  }
  setOn(im, on) {
    im.on = on;
    for (const m of im.site.meshes) {
      const off = on && m.userData.part !== 'water';
      if (m.userData.off !== off) { m.userData.off = off; m.visible = !off && !m.userData.under && !m.userData.hz; }
    }
    if (im.quad) { im.quad.userData.off = !on; im.quad.visible = on && !im.quad.userData.hz; }
  }
  // a new bake: the eye's perspective cropped to the site's box
  start(im, cam, sig, pxS) {
    const s = im.site, y0 = s.y0 ?? 0, y1 = s.y1 ?? 320, bc = this.cam, E = cam.position;
    const c = this._v.set((s.x0 + s.x1 + 1) / 2, (y0 + y1 + 1) / 2, (s.z0 + s.z1 + 1) / 2);
    bc.position.copy(E); bc.up.set(0, 1, 0);
    if (Math.abs(c.y - E.y) > 0.98 * c.distanceTo(E)) bc.up.set(0, 0, 1);
    bc.lookAt(c); bc.updateMatrixWorld(true);
    let txa = 1e9, txb = -1e9, tya = 1e9, tyb = -1e9, za = 1e9, zb = -1e9;
    const V = new THREE.Vector3(), inv = bc.matrixWorldInverse;
    for (let i = 0; i < 8; i++) {
      V.set(i & 1 ? s.x1 + 1 : s.x0, i & 2 ? y1 + 1 : y0, i & 4 ? s.z1 + 1 : s.z0).applyMatrix4(inv);
      const z = -V.z; if (z < 1) return false;   // the eye is at the box: geometry's job
      txa = Math.min(txa, V.x / z); txb = Math.max(txb, V.x / z); tya = Math.min(tya, V.y / z); tyb = Math.max(tyb, V.y / z); za = Math.min(za, z); zb = Math.max(zb, z);
    }
    // the far pass's pixel grid, SS samples a pixel; huge sites (bigger than the target) at a coarser scale
    let k = pxS;
    const w0 = (txb - txa) * k + 2, h0 = (tyb - tya) * k + 2, fit = Math.min(1, (BAKE / SS) / w0, (BAKE / SS) / h0);
    k *= fit;
    const w = Math.max(1, Math.ceil((txb - txa) * k) + 2), h = Math.max(1, Math.ceil((tyb - tya) * k) + 2);
    txa -= 1 / k; tya -= 1 / k; txb = txa + w / k; tyb = tya + h / k;
    const near = Math.max(0.5, za - 2), farZ = zb + 2;
    bc.projectionMatrix.makePerspective(txa * near, txb * near, tyb * near, tya * near, near, farZ);
    bc.projectionMatrixInverse.copy(bc.projectionMatrix).invert();
    const meshes = s.meshes.filter(m => m.userData.part !== 'water');
    this.job = { im, w, h, near, far: farZ, zc: (za + zb) / 2, txa, txb, tya, tyb, eye: E.clone(), q: bc.quaternion.clone(), proj: bc.projectionMatrix.clone(), view: bc.matrixWorldInverse.clone(), meshes, i: 0, sig, pxS, siteMeshes: s.meshes };
    return true;
  }
  // render the next meshes of the job into the bake target; the resolve when all are in. -> triangles drawn
  step(renderer) {
    this.init();
    const j = this.job, bc = this.cam, L = this.lod.uniforms.lodProj;
    const keepP = this._p.copy(L.value), prevRT = renderer.getRenderTarget(), ac = renderer.autoClear;
    const cc = renderer.getClearColor(this._cc ||= new THREE.Color()), ca = renderer.getClearAlpha();
    bc.position.copy(j.eye); bc.quaternion.copy(j.q); bc.updateMatrixWorld(true);
    bc.projectionMatrix.copy(j.proj); bc.projectionMatrixInverse.copy(j.proj).invert();
    this.rt.viewport.set(0, 0, j.w * SS, j.h * SS); this.rt.scissor.set(0, 0, j.w * SS, j.h * SS);
    renderer.setRenderTarget(this.rt); renderer.autoClear = false;
    if (j.i === 0) { renderer.setClearColor(0x000000, 0); renderer.clear(true, true, false); }
    L.value.copy(j.proj);
    let tris = 0;
    const batch = [];
    while (j.i < j.meshes.length && (tris === 0 || tris < BAKE_TRIS)) { const m = j.meshes[j.i++]; if (!m.parent) continue; batch.push(m); tris += (m.userData.quads || 0) * 2; }
    const keep = batch.map(m => [m.visible, m.material, m.userData.fade]);
    // the batch alone in a scene of its own: rendering the whole far scene on the bake layer walked, sorted and
    // matrix-updated its ~2,500 objects per bake (Leif's M1, v0.53.69: lod 150 ms of main thread a frame)
    const bs = this.bakeScene || (this.bakeScene = Object.assign(new THREE.Scene(), { name: 'impbake' }));
    bs.matrixWorldAutoUpdate = false;
    for (const m of batch) { m.visible = true; m.layers.enable(BAKE_LAYER); m.material = m.userData.set[m.userData.part]; m.userData.fade = 0; bs.children.push(m); }
    try { renderer.render(bs, bc); }
    finally {
      bs.children.length = 0;
      batch.forEach((m, i) => { m.layers.disable(BAKE_LAYER); [m.visible, m.material, m.userData.fade] = keep[i]; });
      L.value.copy(keepP);
    }
    if (j.i >= j.meshes.length) this.finish(renderer);
    renderer.setRenderTarget(prevRT); renderer.autoClear = ac; renderer.setClearColor(cc, ca);
    this.stats.bakes += j.i >= j.meshes.length ? 1 : 0;
    return Math.max(1, tris);
  }
  finish(renderer) {
    const j = this.job, im = j.im; this.job = null;
    // the sprite's own texture, reused while it fits
    if (!im.tex || im.tex.width < j.w || im.tex.height < j.h || im.tex.width > j.w * 2 + 64 || im.tex.height > j.h * 2 + 64) {
      im.tex?.dispose();
      im.tex = new THREE.WebGLRenderTarget(Math.ceil(j.w / 32) * 32, Math.ceil(j.h / 32) * 32, { type: THREE.HalfFloatType, depthBuffer: false, stencilBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, generateMipmaps: false });
      if (im.quad) im.quad.material.uniforms.impTex.value = im.tex.texture;
    }
    im.tex.viewport.set(0, 0, j.w, j.h); im.tex.scissor.set(0, 0, j.w, j.h); im.tex.scissorTest = true;
    this.resolveMat.uniforms.nfz.value.set(j.near, j.far, j.zc);
    renderer.setRenderTarget(im.tex);
    renderer.render(this.resolveScene, this.ortho);
    // the quad: the bake frustum's cross-section at the centre depth
    if (!im.quad) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(12), 3));
      g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(8), 2));
      g.setIndex([0, 1, 2, 0, 2, 3]);
      const mat = new THREE.ShaderMaterial({ uniforms: { impTex: { value: im.tex.texture }, lodProj: this.lod.uniforms.lodProj, impEye: { value: new THREE.Vector3() }, impZ: { value: 1 } },
        vertexShader: IMP_VERT, fragmentShader: IMP_FRAG, side: THREE.DoubleSide });
      im.quad = new THREE.Mesh(g, mat); im.quad.renderOrder = -8; im.quad.frustumCulled = true; im.quad.matrixAutoUpdate = false;
      im.quad.name = 'impostor'; im.quad.userData = { off: true, quads: 1 };
      im.quad.visible = false; this.lod.group.add(im.quad);
    }
    const g = im.quad.geometry, pa = g.attributes.position.array, ua = g.attributes.uv.array, z = j.zc;
    const corners = [[j.txa, j.tya], [j.txb, j.tya], [j.txb, j.tyb], [j.txa, j.tyb]];
    const V = new THREE.Vector3(), M = this._m.makeRotationFromQuaternion(j.q);
    corners.forEach(([tx, ty], i) => { V.set(tx * z, ty * z, -z).applyMatrix4(M).add(j.eye); pa[i * 3] = V.x; pa[i * 3 + 1] = V.y; pa[i * 3 + 2] = V.z; });
    const us = Math.max(0, (j.w - 0.01) / im.tex.width), vs = Math.max(0, (j.h - 0.01) / im.tex.height);
    ua.set([0, 0, us, 0, us, vs, 0, vs]);
    g.attributes.position.needsUpdate = true; g.attributes.uv.needsUpdate = true; g.computeBoundingSphere();
    const s = im.site;
    im.quad.userData.box = [s.x0, s.z0, s.x1 + 1, s.z1 + 1, (s.y1 ?? 320) + 1];   // horizon occlusion (lod.js horizon)
    const U = im.quad.material.uniforms; U.impEye.value.copy(j.eye); U.impZ.value = z;
    im.eye.copy(j.eye); im.sig = j.sig; im.pxS = j.pxS; im.meshes = j.siteMeshes; im.t = performance.now() / 1000;
  }
}
