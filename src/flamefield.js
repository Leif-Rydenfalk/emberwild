// Pixel flames (R164, R299; Leif: "the fireplace rendering needs to use the foliage pixel particle grass system for the
// flames"): like the grass field, every flame is hundreds of its own tiny columns of texels, made entirely in the vertex
// shader from the instance id. The CPU only keeps the list of the nearest fires (campfires, fire blocks) as uniforms.
// Each strand rises from the embers, leans toward the middle of the flame, sways, shortens, cools from yellow to deep red
// and breaks up. One draw call; positions snap to the 1/16 texel grid so the fire reads as pixel art.
import * as THREE from '../vendor/three.module.js';
import { BLOCKS } from './blocks.js';
import { TONE_GLSL } from './sky.js';

export const MAX_FIRES = 40, STRANDS = 240, RANGE = 28, RANGE_Y = 12;
const SLICE = 3000;   // cells looked at per frame; a whole pass over the box takes about half a second at 60 fps

// 0 not a flame; 1 a campfire, 2 a soul / pale campfire, 3 a fire block, 4 a pale / soul fire
export function flameKind(d) {
  const n = d?.name; if (!n) return 0;
  if (n === 'campfire') return 1;
  if (n === 'soul_campfire') return 2;
  if (d.fire) return /pale|soul/.test(n) ? 4 : 3;
  return /^(pale_flame|soul_fire)/.test(n) ? 4 : 0;
}

const VERT = `
uniform vec4 fires[${MAX_FIRES}]; uniform float time, wind; uniform vec2 windDir;
varying vec3 vC; varying vec2 vQ; varying float vT, vSeed;
float h(float n){ return fract(sin(n * 91.3458) * 47453.5453); }
void main(){
  int fi = gl_InstanceID / ${STRANDS}; float i = float(gl_InstanceID - fi * ${STRANDS});
  vec4 f = fires[fi]; float kind = f.w;
  float s = i + dot(f.xyz, vec3(17.1, 5.3, 29.7));
  float spark = step(0.93, h(s + 7.0));                            // a few strands break free as sparks
  float t = fract(time * (0.75 + h(s) * 0.9) * (1.0 - spark * 0.45) + h(s + 1.0));
  float a = h(s + 2.0) * 6.2832, r = sqrt(h(s + 3.0));
  bool big = kind > 2.5;                                          // a fire block fills its cell, a campfire sits in its ring
  float R = big ? 0.42 : 0.30;
  vec3 p = f.xyz;
  vec2 off = vec2(cos(a), sin(a)) * r * R * (1.0 - t * 0.75);
  float tall = (big ? 1.05 : 1.0) * (1.1 - r * 0.7) * (0.8 + 0.3 * sin(time * 2.3 + a * 2.0));
  float y = (big ? 0.05 : 0.30) + t * tall + spark * t * t * 0.9;
  float sway = sin(time * 5.0 - y * 7.0 + a) * 0.07 * t + sin(time * 2.1 + h(s + 4.0) * 6.28) * 0.03 * t;
  off += vec2(sway, sway * 0.6) + windDir * wind * t * t * 0.14;
  off += spark * vec2(cos(a), sin(a)) * t * 0.18;
  p += vec3(off.x, y, off.y);
  p = floor(p * 16.0 + 0.5) / 16.0;
  float wid = (t < 0.55 && r < 0.7 ? 2.0 : 1.0) / 16.0;
  float hei = (1.0 + floor((1.0 - t) * (4.0 + 3.0 * h(s + 5.0)))) / 16.0;
  if (spark > 0.5) { wid = 1.0 / 16.0; hei = 1.0 / 16.0; }
  vec3 toCam = cameraPosition - p; vec3 side = normalize(vec3(toCam.z, 0.0, -toCam.x) + vec3(1e-4, 0.0, 0.0));
  vec3 w = p + side * position.x * wid + vec3(0.0, position.y * hei, 0.0) + normalize(toCam) * (h(s + 8.0) * 0.02);
  float heat = (1.0 - t) * (1.15 - r * 0.7) + spark * 0.35 + (h(s + 6.0) - 0.5) * 0.16;
  vec3 c = heat > 0.74 ? vec3(2.3, 1.55, 0.55) : heat > 0.50 ? vec3(1.9, 0.78, 0.10) : heat > 0.28 ? vec3(1.35, 0.30, 0.03) : vec3(0.55, 0.07, 0.015);
  if (kind > 3.5 || (kind > 1.5 && kind < 2.5)) c = c.bgr * vec3(0.55, 0.9, 0.95);   // soul / pale fire: the same ramp, cold
  vC = c; vQ = position.xy + 0.5; vT = t; vSeed = h(s + 9.0);
  gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
}`;
const FRAG = `
varying vec3 vC; varying vec2 vQ; varying float vT, vSeed;
${TONE_GLSL}
void main(){
  if (vT > 0.72 && fract(vSeed * 13.7 + floor(vQ.y * 4.0) * 0.37) < (vT - 0.72) * 3.2) discard;   // breaks up texel by texel
  gl_FragColor = vec4(ewOut(vC), 0.0);   // alpha 0: pixel art mask (post.js pxArt)
}`;

export class FlameField {
  constructor(game) {
    this.game = game; this.t = 0; this.i = 0; this.found = new Map(); this.kinds = null;
    this.known = new Map();   // "x,y,z" -> [x, y, z, kind]
    this.pu = game.particles?.u;
    this.u = { fires: { value: Array.from({ length: MAX_FIRES }, () => new THREE.Vector4()) }, time: { value: 0 }, wind: { value: 0 }, windDir: { value: new THREE.Vector2(1, 0) },
      exposure: this.pu?.exposure || { value: 0.42 }, toneInline: this.pu?.toneInline || { value: 0 } };
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
    g.instanceCount = 0; this.geo = g;
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: this.u, vertexShader: VERT, fragmentShader: FRAG, side: THREE.DoubleSide }));
    this.mesh.frustumCulled = false; this.mesh.name = 'flames'; this.mesh.visible = false;
    game.scene?.add(this.mesh);
    // a fire lit or put out shows at once, without waiting for the sweep to come round
    game.world?.blockListeners?.push((x, y, z, old, b) => {
      const k = flameKind(BLOCKS[b]), key = x + ',' + y + ',' + z;
      // the half-done sweep too: a fire put out after its cell was visited must not come back when the pass ends
      if (k) { this.known.set(key, [x, y, z, k]); this.found.set(key, [x, y, z, k]); } else { const a = this.found.delete(key); if (!this.known.delete(key) && !a) return; }
      this.pick();
    });
  }
  // the nearest fires go to the shader
  pick() {
    const c = this.game.camera?.position; if (!c) return;
    const list = [...this.known.values()].map(f => [f, (f[0] + 0.5 - c.x) ** 2 + (f[1] - c.y) ** 2 + (f[2] + 0.5 - c.z) ** 2]).sort((a, b) => a[1] - b[1]);
    const n = Math.min(MAX_FIRES, list.length);
    for (let i = 0; i < n; i++) { const f = list[i][0]; this.u.fires.value[i].set(f[0] + 0.5, f[1], f[2] + 0.5, f[3]); }
    this.geo.instanceCount = n * STRANDS; this.mesh.visible = n > 0;
  }
  // an incremental sweep of the box around the player (SLICE cells a frame)
  sweep(px, py, pz) {
    const w = this.game.world, W = RANGE * 2 + 1, H = RANGE_Y * 2 + 1, total = W * W * H;
    this.kinds ||= BLOCKS.map(d => flameKind(d));
    if (this.i === 0) this.o = [Math.floor(px) - RANGE, Math.floor(py) - RANGE_Y, Math.floor(pz) - RANGE];
    const [ox, oy, oz] = this.o, end = Math.min(total, this.i + SLICE);
    for (; this.i < end; this.i++) {
      const dx = this.i % W, dz = ((this.i / W) | 0) % W, dy = (this.i / (W * W)) | 0;
      const id = w.get(ox + dx, oy + dy, oz + dz);
      if (id > 0 && this.kinds[id]) this.found.set((ox + dx) + ',' + (oy + dy) + ',' + (oz + dz), [ox + dx, oy + dy, oz + dz, this.kinds[id]]);
    }
    if (this.i >= total) { this.known = this.found; this.found = new Map(); this.i = 0; this.pick(); }
  }
  update(dt) {
    const g = this.game, p = g.player; if (!p || !g.world) return;
    this.t = (this.t + dt) % 3600; this.u.time.value = this.t;
    const W = g.grass?.u; if (W) { this.u.windDir.value.set(W.windDir.value.x, W.windDir.value.y); this.u.wind.value = W.windStr.value; }
    this.sweep(p.pos.x, p.pos.y, p.pos.z);
  }
}
