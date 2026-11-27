// Vibrant path, milestone (a): sun / moon shadows by voxel ray marching at low internal resolution.
// One composer pass ahead of the scene ('vshadow', timed by perf.js):
//   1. depth prepass of the voxel world (chunk meshes only) at k of the screen (1/2 desktop, 1/3 phones)
//   2. per low-res pixel: rebuild the world position from depth, the face normal from its derivatives, and march
//      the voxel occupancy volume (voxels.js) toward the key light with an exact DDA (Amanatides-Woo, up to 64
//      cells); leaves let light through partly. Output: R = transmittance to the sun, G/B = view distance (16 bit)
// The chunk shader reads it with a depth-aware (joint bilateral) 2x2 lookup, so block edges stay crisp while
// the shadow itself is a little chunky: pixel-shaped shadows of trees, overhangs and houses.
import * as THREE from '../../../vendor/three.module.js';
import { Pass, FullScreenQuad } from '../../../vendor/jsm/postprocessing/Pass.js';
import { VX, VY, VZ } from './voxels.js';

const FS_V = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
export const DDA_F = `
precision highp sampler3D;
uniform sampler2D depthTex; uniform highp sampler3D vox; uniform mat4 invVP; uniform vec3 camPos, keyDir, volMin; uniform float steps;
varying vec2 vUv;
const ivec3 VS = ivec3(${VX}, ${VY}, ${VZ});
float occAt(ivec3 w){ ivec3 t = ivec3(mod(vec3(w), vec3(VS))); return texelFetch(vox, t, 0).r; }
void main(){
  float z = texture2D(depthTex, vUv).r;
  if (z >= 0.99999) { gl_FragColor = vec4(1.0, 1.0, 1.0, 1.0); return; }        // sky: lit, far
  vec4 h = invVP * vec4(vUv * 2.0 - 1.0, z * 2.0 - 1.0, 1.0); vec3 P = h.xyz / h.w;
  vec3 n = normalize(cross(dFdx(P), dFdy(P))); if (dot(n, camPos - P) < 0.0) n = -n;
  float dist = length(P - camPos) / 1024.0;
  vec2 enc = vec2(floor(dist * 255.0) / 255.0, fract(dist * 255.0));
  if (dot(n, keyDir) <= 0.0) { gl_FragColor = vec4(0.0, enc, 1.0); return; }      // facing away: no direct light anyway
  vec3 ro = P + n * 0.03 + keyDir * 0.02 - volMin, rd = keyDir;
  ivec3 cell = ivec3(floor(ro)), stp = ivec3(sign(rd));
  vec3 inv = 1.0 / max(abs(rd), vec3(1e-5)), tDelta = inv;
  vec3 tMax = (vec3(cell) + max(vec3(stp), 0.0) - ro) * sign(rd) * inv;
  tMax = mix(tMax, vec3(1e9), step(abs(rd), vec3(1e-5)));
  float T = 1.0;
  for (int i = 0; i < 64; i++) {
    if (float(i) >= steps || T < 0.04) break;
    if (tMax.x < tMax.y && tMax.x < tMax.z) { cell.x += stp.x; tMax.x += tDelta.x; }
    else if (tMax.y < tMax.z) { cell.y += stp.y; tMax.y += tDelta.y; }
    else { cell.z += stp.z; tMax.z += tDelta.z; }
    if (any(lessThan(cell, ivec3(0))) || any(greaterThanEqual(cell, VS))) break;   // left the volume: open sky
    T *= 1.0 - occAt(cell + ivec3(volMin));
  }
  gl_FragColor = vec4(T, enc, 1.0);
}`;

export class VoxelShadowPass extends Pass {
  constructor(game, volume, scale = 0.5) {
    super();
    this.game = game; this.vol = volume; this.scale = scale; this.needsSwap = false; this.ewName = 'vshadow';
    const mk = (depth) => { const rt = new THREE.WebGLRenderTarget(1, 1, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: depth });
      if (depth) { rt.depthTexture = new THREE.DepthTexture(1, 1); rt.depthTexture.type = THREE.UnsignedIntType; } return rt; };
    this.depthRT = mk(true); this.shadowRT = mk(false);
    this.depthMat = new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide });
    this.u = { depthTex: { value: this.depthRT.depthTexture }, vox: { value: volume.tex }, invVP: { value: new THREE.Matrix4() }, camPos: { value: new THREE.Vector3() },
      keyDir: { value: new THREE.Vector3(0, 1, 0) }, volMin: { value: new THREE.Vector3() }, steps: { value: 64 } };
    this.quad = new FullScreenQuad(new THREE.ShaderMaterial({ uniforms: this.u, vertexShader: FS_V, fragmentShader: DDA_F, depthTest: false, depthWrite: false }));
    this._sz = new THREE.Vector2();
  }
  setSize(w, h) {
    const W = Math.max(1, Math.round(w * this.scale)), H = Math.max(1, Math.round(h * this.scale));
    this.depthRT.setSize(W, H); this.shadowRT.setSize(W, H);
    const wu = this.game.world.uniforms; wu.shadowSize?.value.set(W, H); wu.shadowK && (wu.shadowK.value = this.scale);
  }
  render(renderer) {
    const g = this.game, cam = g.camera, wu = g.world.uniforms;
    if (!this.enabled) return;
    const prev = renderer.getRenderTarget(), auto = renderer.autoClear;
    // 1. depth of the voxel world at low resolution
    renderer.setRenderTarget(this.depthRT); renderer.autoClear = true; renderer.clear();
    // (three.js honours overrideMaterial only on a Scene: the world group visits a small depth-only scene)
    const grp = g.world.group, home = grp.parent;
    this.prep ||= Object.assign(new THREE.Scene(), { overrideMaterial: this.depthMat, name: 'vshadow-depth' });
    this.prep.add(grp); renderer.render(this.prep, cam); home?.add(grp);
    // 2. the DDA toward the key light
    cam.updateMatrixWorld();
    this.u.invVP.value.multiplyMatrices(cam.matrixWorld, cam.projectionMatrixInverse);
    this.u.camPos.value.copy(cam.position); this.u.keyDir.value.copy(wu.keyDir.value); this.u.volMin.value.copy(this.vol.min);
    renderer.setRenderTarget(this.shadowRT); this.quad.render(renderer);
    renderer.setRenderTarget(prev); renderer.autoClear = auto;
  }
  dispose() { this.depthRT.dispose(); this.shadowRT.dispose(); this.quad.dispose(); }
}
