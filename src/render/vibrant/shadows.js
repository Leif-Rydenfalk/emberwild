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
uniform sampler2D depthTex, shist; uniform highp sampler3D vox; uniform mat4 invVP, prevVP; uniform vec3 camPos, keyDir, volMin, prevCam; uniform float steps, frame;
varying vec2 vUv;
const ivec3 VS = ivec3(${VX}, ${VY}, ${VZ});
float occAt(ivec3 w){ ivec3 t = ivec3(mod(vec3(w), vec3(VS))); return texelFetch(vox, t, 0).r; }
void main(){
  float z = texture2D(depthTex, vUv).r;
  if (z >= 0.99999) { gl_FragColor = vec4(1.0, 1.0, 1.0, 1.0); return; }        // sky: lit, far
  vec4 h = invVP * vec4(vUv * 2.0 - 1.0, z * 2.0 - 1.0, 1.0); vec3 P = h.xyz / h.w;
  vec3 n = normalize(cross(dFdx(P), dFdy(P))); if (dot(n, camPos - P) < 0.0) n = -n;
  vec3 an3 = abs(n), ax = step(vec3(max(an3.y, an3.z), max(an3.x, an3.z), max(an3.x, an3.y)), an3); P = mix(floor(P * 16.0 + 1e-3) / 16.0 + 1.0 / 32.0, P, ax);   // texel-snapped (crisp 1/16-block light)
  float dist = length(P - camPos) / 1024.0;
  vec2 enc = vec2(floor(dist * 255.0) / 255.0, fract(dist * 255.0));
  if (dot(n, keyDir) <= 0.0) { gl_FragColor = vec4(0.0, enc, 1.0); return; }      // facing away: no direct light anyway
  // soft shadows: the ray aims at a random point of the sun's disc each frame; frames accumulate (below)
  float ja = fract(sin(dot(gl_FragCoord.xy + frame * 3.7, vec2(12.9898, 78.233))) * 43758.5453) * 6.2832, jr = sqrt(fract(sin(dot(gl_FragCoord.yx + frame, vec2(39.3468, 11.135))) * 24634.6345)) * 0.035;
  vec3 tA = normalize(cross(keyDir, abs(keyDir.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0))), tB = cross(keyDir, tA);
  vec3 rd = normalize(keyDir + (tA * cos(ja) + tB * sin(ja)) * jr);
  vec3 ro = P + n * 0.03 + rd * 0.02 - volMin;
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
  // temporal accumulation: the same world point last frame (rejected where the depth disagrees)
  vec4 pc = prevVP * vec4(P, 1.0); vec2 puv = pc.xy / pc.w * 0.5 + 0.5; vec4 hv = texture2D(shist, puv);
  float hd = (hv.g + hv.b / 255.0) * 1024.0, expect = length(P - prevCam);
  bool ok = all(greaterThan(puv, vec2(0.0))) && all(lessThan(puv, vec2(1.0))) && abs(hd - expect) < 0.05 * expect + 0.35;
  gl_FragColor = vec4(ok ? mix(hv.r, T, 0.25) : T, enc, 1.0);
}`;

// Milestone (b): voxel AO and one-bounce colour, temporally accumulated. Per low-res pixel two cosine-weighted
// rays (new random directions every frame) march up to 6 cells through the volume: a ray that escapes sees the
// sky, a ray that hits a block brings back that block's colour. Result: rgb = ambient multiplier (AO x the
// bounced tint, ~1 in the open, darker in crevices and under trees, tinted by nearby blocks), a = view distance.
// It is blended with the previous frame (reprojected through the old view, rejected where the depth disagrees).
// The chunk shader multiplies its sky-ambient term by it, so caves stay as dark as the light grid says.
export const GI_F = `
precision highp sampler3D;
uniform sampler2D depthTex, hist; uniform highp sampler3D vox; uniform mat4 invVP, prevVP; uniform vec3 camPos, prevCam, volMin; uniform float frame;
varying vec2 vUv;
const ivec3 VS = ivec3(${VX}, ${VY}, ${VZ});
vec4 voxAt(ivec3 w){ return texelFetch(vox, ivec3(mod(vec3(w), vec3(VS))), 0); }
float rnd(vec2 p, float s){ return fract(sin(dot(p + s * 17.31, vec2(12.9898, 78.233))) * 43758.5453); }
// march up to 6 cells; returns (rgb tint of what it met, 1 = hit / 0 = escaped)
vec4 trace(vec3 ro, vec3 rd){
  ivec3 cell = ivec3(floor(ro)), stp = ivec3(sign(rd));
  vec3 inv = 1.0 / max(abs(rd), vec3(1e-5)), tDelta = inv, tMax = (vec3(cell) + max(vec3(stp), 0.0) - ro) * sign(rd) * inv;
  tMax = mix(tMax, vec3(1e9), step(abs(rd), vec3(1e-5)));
  for (int i = 0; i < 6; i++) {
    if (tMax.x < tMax.y && tMax.x < tMax.z) { cell.x += stp.x; tMax.x += tDelta.x; } else if (tMax.y < tMax.z) { cell.y += stp.y; tMax.y += tDelta.y; } else { cell.z += stp.z; tMax.z += tDelta.z; }
    if (any(lessThan(cell, ivec3(0))) || any(greaterThanEqual(cell, VS))) break;
    vec4 v = voxAt(cell + ivec3(volMin));
    if (v.r > 0.5) return vec4(pow(v.gba, vec3(2.2)), 1.0);
  }
  return vec4(1.0, 1.0, 1.0, 0.0);
}
void main(){
  float z = texture2D(depthTex, vUv).r;
  if (z >= 0.99999) { gl_FragColor = vec4(1.0, 1.0, 1.0, 65000.0); return; }
  vec4 h = invVP * vec4(vUv * 2.0 - 1.0, z * 2.0 - 1.0, 1.0); vec3 P = h.xyz / h.w;
  vec3 n = normalize(cross(dFdx(P), dFdy(P))); if (dot(n, camPos - P) < 0.0) n = -n;
  vec3 an3 = abs(n), ax = step(vec3(max(an3.y, an3.z), max(an3.x, an3.z), max(an3.x, an3.y)), an3); P = mix(floor(P * 16.0 + 1e-3) / 16.0 + 1.0 / 32.0, P, ax);   // texel-snapped (crisp 1/16-block light)
  float dist = length(P - camPos);
  vec3 ro = P + n * 0.03 - volMin;
  vec3 acc = vec3(0.0);
  for (int k = 0; k < 2; k++) {
    float a = rnd(gl_FragCoord.xy, frame + float(k) * 3.1) * 6.2832, u = rnd(gl_FragCoord.yx, frame * 1.7 + float(k)) * 2.0 - 1.0;
    vec3 rv = vec3(sqrt(1.0 - u * u) * cos(a), u, sqrt(1.0 - u * u) * sin(a));
    vec3 rd = normalize(n + rv);                                // cosine-weighted around the normal
    vec4 r = trace(ro, rd);
    acc += r.a > 0.5 ? r.rgb * 0.45 : vec3(1.0);                // a hit darkens (AO) and tints (bounce)
  }
  vec3 cur = acc * 0.5;
  // temporal accumulation: the same world point last frame
  vec4 pc = prevVP * vec4(P, 1.0); vec2 puv = pc.xy / pc.w * 0.5 + 0.5;
  vec4 hv = texture2D(hist, puv);
  float expect = length(P - prevCam);
  bool ok = all(greaterThan(puv, vec2(0.0))) && all(lessThan(puv, vec2(1.0))) && abs(hv.a - expect) < 0.05 * expect + 0.35;
  gl_FragColor = vec4(ok ? mix(hv.rgb, cur, 0.12) : cur, dist);
}`;

export class VoxelShadowPass extends Pass {
  constructor(game, volume, scale = 0.5) {
    super();
    this.game = game; this.vol = volume; this.scale = scale; this.needsSwap = false; this.ewName = 'vshadow';
    const mk = (depth) => { const rt = new THREE.WebGLRenderTarget(1, 1, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: depth });
      if (depth) { rt.depthTexture = new THREE.DepthTexture(1, 1); rt.depthTexture.type = THREE.UnsignedIntType; } return rt; };
    this.depthRT = mk(true); this.shadowRTs = [mk(false), mk(false)]; this.sIdx = 0; this.shadowRT = this.shadowRTs[0];
    this.depthMat = new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide });
    this.u = { depthTex: { value: this.depthRT.depthTexture }, vox: { value: volume.tex }, invVP: { value: new THREE.Matrix4() }, camPos: { value: new THREE.Vector3() },
      keyDir: { value: new THREE.Vector3(0, 1, 0) }, volMin: { value: new THREE.Vector3() }, steps: { value: 64 },
      shist: { value: null }, prevVP: { value: new THREE.Matrix4() }, prevCam: { value: new THREE.Vector3() }, frame: { value: 0 } };
    this.quad = new FullScreenQuad(new THREE.ShaderMaterial({ uniforms: this.u, vertexShader: FS_V, fragmentShader: DDA_F, depthTest: false, depthWrite: false }));
    // AO / bounce, ping-pong history targets (half float: rgb multiplier, a = distance)
    const gi = () => new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false });
    this.gi = [gi(), gi()]; this.gIdx = 0;
    this.gu = { depthTex: this.u.depthTex, vox: this.u.vox, invVP: this.u.invVP, camPos: this.u.camPos, volMin: this.u.volMin,
      hist: { value: null }, prevVP: { value: new THREE.Matrix4() }, prevCam: { value: new THREE.Vector3() }, frame: { value: 0 } };
    this.giQuad = new FullScreenQuad(new THREE.ShaderMaterial({ uniforms: this.gu, vertexShader: FS_V, fragmentShader: GI_F, depthTest: false, depthWrite: false }));
    this.giOn = true;
    this._sz = new THREE.Vector2();
  }
  setSize(w, h) {
    const W = Math.max(1, Math.round(w * this.scale)), H = Math.max(1, Math.round(h * this.scale));
    this.depthRT.setSize(W, H); this.shadowRTs[0].setSize(W, H); this.shadowRTs[1].setSize(W, H); this.gi[0].setSize(W, H); this.gi[1].setSize(W, H);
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
    this.prep ||= Object.assign(new THREE.Scene(), { overrideMaterial: g.world.depthMaterial?.() || this.depthMat, name: 'vshadow-depth' });   // real sway + leaf cutouts
    this.prep.add(grp); renderer.render(this.prep, cam); home?.add(grp);
    // 2. the DDA toward the key light
    cam.updateMatrixWorld();
    this.u.invVP.value.multiplyMatrices(cam.matrixWorld, cam.projectionMatrixInverse);
    this.u.camPos.value.copy(cam.position); this.u.keyDir.value.copy(wu.keyDir.value); this.u.volMin.value.copy(this.vol.min);
    { const src = this.shadowRTs[this.sIdx], dst = this.shadowRTs[1 - this.sIdx];
      this.u.shist.value = src.texture; this.u.frame.value = (this.u.frame.value + 1) % 997;
      renderer.setRenderTarget(dst); this.quad.render(renderer);
      this.sIdx = 1 - this.sIdx; this.shadowRT = dst; if (wu.shadowTex) wu.shadowTex.value = dst.texture; }
    // 3. AO / one bounce, accumulated over frames
    if (this.giOn) {
      const src = this.gi[this.gIdx], dst = this.gi[1 - this.gIdx];
      this.gu.hist.value = src.texture; this.gu.frame.value = (this.gu.frame.value + 1) % 997;
      renderer.setRenderTarget(dst); this.giQuad.render(renderer);
      this.gu.prevVP.value.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); this.gu.prevCam.value.copy(cam.position);
      this.gIdx = 1 - this.gIdx; wu.giTex && (wu.giTex.value = dst.texture);
    }
    this.u.prevVP.value.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); this.u.prevCam.value.copy(cam.position);
    renderer.setRenderTarget(prev); renderer.autoClear = auto;
  }
  dispose() { this.depthRT.dispose(); this.shadowRTs.forEach(r => r.dispose()); this.quad.dispose(); this.gi.forEach(r => r.dispose()); this.giQuad.dispose(); }
}
