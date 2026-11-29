// Light halos: a soft glow in the air around each traced light (render/vibrant/lights.js: the nearest light blocks),
// the way a flame looks through night air or cave dust - torches, lanterns, campfires, portals, crystals. One point
// sprite per light (<= 32, one draw), additive HDR radiance, its colour and flicker taken from the light itself
// (flicker.js), so halo, flame and pool breathe together. Occlusion without a hard cut where the sprite meets a
// wall or floor: a short voxel ray from the eye to each light on the CPU (every frame, <= 32 x 24 cells) eased over
// ~0.1 s, so the whole halo fades as its light slides behind an edge; drawn without depth test (a glare, not
// geometry). Fades in the fog, near the camera (no screen-filling blob) and in daylight. Runs in the one look
// (the Vibrant path off): the light scan (lights.js) runs for the halos whatever the path.
import * as THREE from '../../../vendor/three.module.js';
import { TONE_GLSL } from '../../sky.js';
import { MAX_LIGHTS } from './lights.js';
import { BLOCKS } from '../../blocks.js';

const OPAQUE = new Uint8Array(65536);
const fillOpaque = () => { for (const d of BLOCKS) if (d && d.opaque) OPAQUE[d.id] = 1; };

const VERT = `
attribute float idx;
uniform vec4 pL[${MAX_LIGHTS}]; uniform vec4 pC[${MAX_LIGHTS}]; uniform float pV[${MAX_LIGHTS}]; uniform float n, pxH, fogNear, fogFar, dayK, gain;
varying vec3 vC;
void main() {
  vec4 L = pL[int(idx)];
  gl_PointSize = 0.0; gl_Position = vec4(2.0, 2.0, 2.0, 1.0); vC = vec3(0.0);
  if (idx >= n) return;
  vec4 mv = viewMatrix * vec4(L.xyz, 1.0), cp = projectionMatrix * mv;
  float d = length(mv.xyz);
  if (cp.w < 0.2) return;
  float vis = pV[int(idx)];   // eased CPU visibility (LightHalos.update)
  float lv = L.w / 15.0, R = 0.55 + 1.5 * lv;                         // world radius in blocks: a candle ~0.8, a torch ~2
  float k = vis * gain * (0.35 + 0.65 * lv) * smoothstep(1.2, 3.5, d) * (1.0 - smoothstep(fogNear, fogFar, d)) * dayK;
  if (k < 0.002) return;
  vC = pC[int(idx)].rgb * k * pC[int(idx)].w;   // w: the halo weight by kind (lights.js HALO_W)
  gl_PointSize = clamp(2.0 * R * projectionMatrix[1][1] * 0.5 * pxH / cp.w, 2.0, 220.0);
  gl_Position = cp;
}`;
const FRAG = `
varying vec3 vC;
${TONE_GLSL}
void main() {
  vec2 q = gl_PointCoord - 0.5; float r2 = dot(q, q) * 4.0;
  if (r2 >= 1.0) discard;
  // a wide soft falloff (zero at the rim) plus a small brighter core: the glow of the air right at the flame
  float a = (exp(-r2 * 4.5) - 0.0111) * 0.85 + exp(-r2 * 30.0) * 0.35;
  gl_FragColor = vec4(ewOut(vC * a), 1.0);
}`;

export class LightHalos {
  constructor(game, lights) {
    fillOpaque(); this.game = game; this.lights = lights; this.vis = new Float32Array(MAX_LIGHTS); this.seen = new Map(); this.frame = 0;   // seen: eased visibility by light position (the list re-sorts every 20 frames)
    const g = new THREE.BufferGeometry(), idx = new Float32Array(MAX_LIGHTS);
    for (let i = 0; i < MAX_LIGHTS; i++) idx[i] = i;
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MAX_LIGHTS * 3), 3));
    g.setAttribute('idx', new THREE.BufferAttribute(idx, 1));
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e9);
    const wu = game.world.uniforms;
    this.u = { pL: { value: lights.pos }, pC: { value: lights.col }, pV: { value: this.vis }, n: { value: 0 }, pxH: { value: 1000 },
      fogNear: wu.fogNear, fogFar: wu.fogFar, dayK: { value: 1 }, gain: { value: 0.5 }, exposure: wu.exposure, toneInline: wu.toneInline };
    this.mat = new THREE.ShaderMaterial({ uniforms: this.u, vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending });
    this.points = new THREE.Points(g, this.mat); this.points.frustumCulled = false; this.points.renderOrder = 900; this.points.name = 'light-halos';
    game.scene.add(this.points);
    this._v = new THREE.Vector2();
  }
  // per frame, after the light scan (lights.js update)
  update(dt, on = true) {
    const g = this.game, L = this.lights, n = on ? L.n : 0;
    this.points.visible = n > 0; this.u.n.value = n;
    if (!n) return;
    const c = g.camera.position, e = Math.min(1, dt * 14);
    const S = this.seen, f = ++this.frame;
    for (let k = 0; k < n; k++) {
      const p = L.pos[k], key = p.x * 73856093 ^ p.y * 19349663 ^ p.z * 83492791;
      let r = S.get(key); if (!r) S.set(key, r = { v: 0, f });   // a light new to the list fades in
      r.v += ((this.clear(c, p) ? 1 : 0) - r.v) * e; r.f = f; this.vis[k] = r.v;
    }
    if (S.size > 256) for (const [k, r] of S) if (r.f !== f) S.delete(k);
    g.renderer.getDrawingBufferSize(this._v); this.u.pxH.value = this._v.y;
    this.u.dayK.value = 1 - 0.7 * Math.min(1, Math.max(0, g.daylight ?? 0));   // a halo is a night (and cave) thing
  }
  // voxel DDA from the eye to the light's block: any opaque block between them hides it (its own block and the
  // eye's block are skipped; beyond 24 cells counts as hidden: the fog takes it anyway)
  clear(c, p) {
    const w = this.game.world;
    let x = Math.floor(c.x), y = Math.floor(c.y), z = Math.floor(c.z);
    const tx = Math.floor(p.x), ty = Math.floor(p.y), tz = Math.floor(p.z);
    const dx = p.x - c.x, dy = p.y - c.y, dz = p.z - c.z, sx = Math.sign(dx), sy = Math.sign(dy), sz = Math.sign(dz);
    const ix = Math.abs(1 / (dx || 1e-9)), iy = Math.abs(1 / (dy || 1e-9)), iz = Math.abs(1 / (dz || 1e-9));
    let mx = (sx > 0 ? x + 1 - c.x : c.x - x) * ix, my = (sy > 0 ? y + 1 - c.y : c.y - y) * iy, mz = (sz > 0 ? z + 1 - c.z : c.z - z) * iz;
    for (let i = 0; i < 40; i++) {
      if (mx < my && mx < mz) { x += sx; mx += ix; } else if (my < mz) { y += sy; my += iy; } else { z += sz; mz += iz; }
      if (x === tx && y === ty && z === tz) return true;
      if (Math.min(mx, my, mz) > 1) return true;
      if (OPAQUE[w.get(x, y, z)]) return false;
    }
    return false;
  }
}
