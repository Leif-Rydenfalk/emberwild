// Vibrant voxel GI, milestone 1: a world-space irradiance probe grid around the player that converges over frames.
// 32 x 16 x 32 probes, one every 2 blocks (64 x 32 x 64 blocks), stored toroidally in a 1024 x 16 half-float
// target (texel x = slot.x + slot.z * 32, y = slot.y), ping-ponged so each update reads last frame's probes.
// Every frame every probe casts a few rays (new directions each frame) through the voxel volume (voxels.js):
//   - a ray that leaves the volume upward sees the sky (radiance by direction), sideways the horizon
//   - a ray that hits a block returns its albedo x (direct sun at the hit, with a short shadow ray + the light of
//     the nearby emitters at the hit + last frame's probe irradiance there: bounce, multi-bounce over frames)
//   - lava-like emitters (marked in the occupancy) and solid emitters add their emission where the ray meets them
// and the probe blends its average with its history (5-10 % a frame). Small emitters (torches, lanterns) reach
// surfaces directly through the traced light pass (shadows.js LIGHT_F, crisp and shadowed); the probes carry
// their bounce. The chunk shader samples the probes trilinearly at the texel-snapped point with a normal and
// occupancy weight (no light through walls) for its ambient term instead of the classic light grid.
import * as THREE from '../../../vendor/three.module.js';
import { FullScreenQuad } from '../../../vendor/jsm/postprocessing/Pass.js';
import { VX, VY, VZ } from './voxels.js';

import { PX, PY, PZ, PS, PROBE_GLSL } from './probeglsl.js';
export { PX, PY, PZ, PS, PROBE_GLSL };
const FS_V = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
export const PROBE_F = `
precision highp sampler3D;
uniform highp sampler3D vox, emit; uniform sampler2D hist; uniform vec3 volMin, keyDir, keyRad, skyTop, skyHor, skyLight, ambient;
uniform float frame, rays, blend;
uniform vec4 pLights[32]; uniform vec4 pLightCol[32]; uniform float pLightN;
varying vec2 vUv;
${PROBE_GLSL}
const ivec3 VS = ivec3(${VX}, ${VY}, ${VZ});
vec4 vx(ivec3 w){ return texelFetch(vox, ivec3(mod(vec3(w), vec3(VS))), 0); }
vec4 em(ivec3 w){ return texelFetch(emit, ivec3(mod(vec3(w), vec3(VS))), 0); }
bool inVol(ivec3 w){ ivec3 c = w - ivec3(volMin); return all(greaterThanEqual(c, ivec3(0))) && all(lessThan(c, VS)); }
float rnd(float a, float b){ return fract(sin(a * 12.9898 + b * 78.233) * 43758.5453); }
vec3 skyRad(vec3 d){ float t = clamp(d.y * 1.6, 0.0, 1.0); return mix(skyHor, skyTop, pow(t, 0.7)); }
// sun visibility from a point (short march)
float sunVis(vec3 p){
  ivec3 c = ivec3(floor(p)), stp = ivec3(sign(keyDir)); vec3 inv = 1.0 / max(abs(keyDir), vec3(1e-5)), tM = (vec3(c) + max(vec3(stp), 0.0) - p) * sign(keyDir) * inv;
  tM = mix(tM, vec3(1e9), step(abs(keyDir), vec3(1e-5))); float T = 1.0;
  for (int i = 0; i < 10; i++) {
    if (tM.x < tM.y && tM.x < tM.z) { c.x += stp.x; tM.x += inv.x; } else if (tM.y < tM.z) { c.y += stp.y; tM.y += inv.y; } else { c.z += stp.z; tM.z += inv.z; }
    if (!inVol(c) || T < 0.05) break;
    T *= 1.0 - vx(c).r;
  }
  return T;
}
// the light of the nearby emitters at a point (no visibility: a bounce term)
vec3 emitAt(vec3 p){
  vec3 L = vec3(0.0);
  for (int i = 0; i < 32; i++) { if (float(i) >= pLightN) break; float d = distance(p, pLights[i].xyz), f = clamp(1.0 - d / (pLights[i].w * 0.75), 0.0, 1.0); L += pLightCol[i].rgb * f * f * f * 2.3; }
  return L;
}
void main(){
  ivec2 tx = ivec2(gl_FragCoord.xy); ivec3 slot = ivec3(tx.x % ${PX}, tx.y, tx.x / ${PX});
  ivec3 pm = ivec3(probeMin), w = pm + ivec3(mod(vec3(slot - pm), PD));       // this slot's probe (world probe coords)
  vec3 P = (vec3(w) + 0.5) * ${PS.toFixed(1)};
  vec4 h = texelFetch(hist, tx, 0);
  float tag = mod(float(w.x) * 7.0 + float(w.y) * 131.0 + float(w.z) * 17.0, 251.0) / 251.0;
  bool valid = abs(h.a - tag) < 0.002;
  // a probe buried in a solid block: keep it dark (the shading weights it out anyway)
  if (vx(ivec3(floor(P))).r > 0.5) { gl_FragColor = vec4(0.0, 0.0, 0.0, tag); return; }
  vec3 acc = vec3(0.0); int N = int(rays);
  for (int k = 0; k < 8; k++) {
    if (k >= N) break;
    float u = rnd(frame + float(k) * 1.618, float(tx.x) * 0.37 + float(tx.y) * 3.1) * 2.0 - 1.0, a = rnd(float(tx.y) + float(k), frame * 0.73 + float(tx.x)) * 6.2832;
    vec3 rd = vec3(sqrt(1.0 - u * u) * cos(a), u, sqrt(1.0 - u * u) * sin(a));
    ivec3 c = ivec3(floor(P)), stp = ivec3(sign(rd)); vec3 inv = 1.0 / max(abs(rd), vec3(1e-5)), tM = (vec3(c) + max(vec3(stp), 0.0) - P) * sign(rd) * inv;
    tM = mix(tM, vec3(1e9), step(abs(rd), vec3(1e-5)));
    vec3 rad = vec3(-1.0); int ax = 1;
    for (int i = 0; i < 16; i++) {
      if (tM.x < tM.y && tM.x < tM.z) { c.x += stp.x; tM.x += inv.x; ax = 0; } else if (tM.y < tM.z) { c.y += stp.y; tM.y += inv.y; ax = 1; } else { c.z += stp.z; tM.z += inv.z; ax = 2; }
      if (!inVol(c)) break;
      vec4 v = vx(c);
      if (v.r > 0.015 && v.r < 0.03) { rad = em(c).rgb * 3.0; break; }        // lava-like emitter volume (marker 6/255)
      if (v.r > 0.5) {
        vec3 n = -vec3(ax == 0 ? stp.x : 0, ax == 1 ? stp.y : 0, ax == 2 ? stp.z : 0);
        vec3 hp = vec3(c) + 0.5 + n * 0.51;
        vec3 alb = pow(v.gba, vec3(2.2));
        // bounce: the sun at the hit, the emitters near it, last frame's probe light there
        vec3 hq = hp / ${PS.toFixed(1)} - 0.5; vec3 prev = probeFetch(ivec3(floor(hq + 0.5)));
        vec3 inc = keyRad * max(dot(n, keyDir), 0.0) * sunVis(hp) + emitAt(hp) + prev * 0.85 + ambient;
        rad = alb * inc + em(c).rgb * 3.0;
        break;
      }
    }
    if (rad.x < 0.0) rad = rd.y > -0.05 ? skyRad(rd) * 0.9 : skyHor * 0.25;   // escaped: the sky
    acc += rad;
  }
  vec3 cur = acc / max(float(N), 1.0);
  gl_FragColor = vec4(valid ? mix(h.rgb, cur, blend) : cur, tag);
}`;

export class ProbeGrid {
  constructor(game, volume) {
    this.game = game; this.vol = volume; this.idx = 0; this.on = true;
    const rt = () => new THREE.WebGLRenderTarget(PX * PZ, PY, { type: THREE.HalfFloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false });
    this.rts = [rt(), rt()];
    const wu = game.world.uniforms;
    this.min = new THREE.Vector3();
    this.u = { vox: { value: volume.tex }, emit: { value: volume.etex }, hist: { value: null }, volMin: wu.volMin, keyDir: wu.keyDir, keyRad: wu.keyRad,
      skyTop: wu.skyTop, skyHor: wu.skyHor, skyLight: wu.skyLight, ambient: wu.ambient, frame: { value: 0 }, rays: { value: game.mobile ? 3 : 6 }, blend: { value: 0.08 },
      pLights: wu.pLights, pLightCol: wu.pLightCol, pLightN: wu.pLightN, probeTex: { value: null }, probeMin: { value: this.min } };
    this.quad = new FullScreenQuad(new THREE.ShaderMaterial({ uniforms: this.u, vertexShader: FS_V, fragmentShader: PROBE_F, depthTest: false, depthWrite: false }));
  }
  render(renderer) {
    if (!this.on) return;
    const p = this.game.camera.position, wu = this.game.world.uniforms;
    this.min.set(Math.floor(p.x / PS) - PX / 2, Math.floor(p.y / PS) - PY / 2, Math.floor(p.z / PS) - PZ / 2);
    const src = this.rts[this.idx], dst = this.rts[1 - this.idx];
    this.u.hist.value = src.texture; this.u.probeTex.value = src.texture; this.u.frame.value = (this.u.frame.value + 1) % 4093;
    const prev = renderer.getRenderTarget(); renderer.setRenderTarget(dst); this.quad.render(renderer); renderer.setRenderTarget(prev);
    this.idx = 1 - this.idx;
    if (wu.probeTex) { wu.probeTex.value = dst.texture; wu.probeMin.value.copy(this.min); }
  }
}
