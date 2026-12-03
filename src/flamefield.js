// Pixel flames (R164, R299; Leif: "the fireplace rendering needs to use the foliage pixel particle grass system for the
// flames"): like the grass field, every flame is hundreds of its own tiny columns of texels, made entirely in the vertex
// shader from the instance id. The CPU only keeps the list of the nearest fires (campfires, fire blocks) as uniforms.
// Each strand rises from the embers, leans toward the middle of the flame, sways, shortens, cools from yellow to deep red
// and breaks up. One draw call; positions snap to the 1/16 texel grid so the fire reads as pixel art.
import * as THREE from '../vendor/three.module.js';
import { BLOCKS } from './blocks.js';
import { TONE_GLSL } from './sky.js';

export const MAX_FIRES = 40, STRANDS = 240, RANGE = 28, RANGE_Y = 12;
export const MAX_TORCHES = 48, TORCH_STRANDS = 26;
const SLICE = 3000;   // cells looked at per frame; a whole pass over the box takes about half a second at 60 fps

// 0 not a flame; 1 a campfire, 2 a soul / pale campfire, 3 a fire block, 4 a pale / soul fire
export function flameKind(d) {
  const n = d?.name; if (!n) return 0;
  if (n === 'campfire') return 1;
  if (n === 'soul_campfire') return 2;
  if (d.fire) return /pale|soul/.test(n) ? 4 : 3;
  return /^(pale_flame|soul_fire)/.test(n) ? 4 : 0;
}

// (R354, Leif: "the torch needs to have flames and flicker and particles") a torch burns too: a small flame of the same
// strands on its head. Where it sits, [dx, dy, dz, kind] inside the cell (kind 1 fire, 2 soul), or null: no torch.
export function torchTip(d) {
  if (!d || d.circuit || d.tex !== 'torch' || !(d.light > 0) || !d.boxes?.length) return null;
  const b = d.boxes[0];
  return [(b[0] + b[3]) / 32, (b[4] - 2) / 16, (b[2] + b[5]) / 32, /soul/.test(d.name) ? 2 : 1];
}

// one small flame in its own space: base at the origin, about 0.45 tall; p = its seed
const SMALL = `
float h(float n){ return fract(sin(n * 91.3458) * 47453.5453); }
vec3 small(float s, float time, out float t, out float heat, out float hei, out float spark){
  spark = step(0.91, h(s + 7.0));
  t = fract(time * (1.1 + h(s) * 1.1) * (1.0 - spark * 0.55) + h(s + 1.0));
  float a = h(s + 2.0) * 6.2832, r = sqrt(h(s + 3.0));
  float gust = 0.8 + 0.2 * sin(time * 11.0 + h(floor(s / 97.0)) * 6.28) + 0.12 * sin(time * 17.3 + s);
  vec2 off = vec2(cos(a), sin(a)) * r * 0.085 * (1.0 - t * 0.8);
  off.x += sin(time * 7.0 - t * 5.0 + floor(s / 97.0)) * 0.045 * t + spark * cos(a) * t * 0.16;
  off.y += spark * sin(a) * t * 0.16;
  float y = t * (0.40 - r * 0.2) * gust + spark * t * 0.55;
  hei = spark > 0.5 ? 1.0 : 1.0 + floor((1.0 - t) * (1.5 + 1.5 * h(s + 5.0)));
  heat = (1.0 - t) * (1.2 - r * 0.7) + spark * 0.35 + (h(s + 6.0) - 0.5) * 0.18;
  return vec3(off.x, y, off.y);
}
vec3 ramp(float heat, float cold){
  vec3 c = heat > 0.74 ? vec3(2.4, 1.7, 0.65) : heat > 0.50 ? vec3(2.0, 0.85, 0.12) : heat > 0.28 ? vec3(1.4, 0.32, 0.03) : vec3(0.6, 0.08, 0.015);
  return cold > 0.5 ? c.bgr * vec3(0.55, 0.9, 0.95) : c;
}`;
const TORCH_VERT = `
uniform vec4 torches[${MAX_TORCHES}]; uniform float time, wind; uniform vec2 windDir;
varying vec3 vC; varying vec2 vQ; varying float vT, vSeed;
${SMALL}
void main(){
  int fi = gl_InstanceID / ${TORCH_STRANDS}; float i = float(gl_InstanceID - fi * ${TORCH_STRANDS});
  vec4 f = torches[fi];
  float s = i + 97.0 * floor(fract(dot(f.xyz, vec3(0.137, 0.531, 0.297))) * 40.0);
  float t, heat, hei, spark;
  vec3 p = f.xyz + small(s, time, t, heat, hei, spark);
  p.xz += windDir * wind * t * t * 0.08;
  p = floor(p * 32.0 + 0.5) / 32.0;
  vec3 toCam = cameraPosition - p; vec3 side = normalize(vec3(toCam.z, 0.0, -toCam.x) + vec3(1e-4, 0.0, 0.0));
  vec3 w = p + side * position.x / 16.0 + vec3(0.0, position.y * hei / 16.0, 0.0) + normalize(toCam) * (0.075 + h(s + 8.0) * 0.015);
  vC = ramp(heat, step(1.5, f.w)); vQ = position.xy + 0.5; vT = t; vSeed = h(s + 9.0);
  gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
}`;
// the held torch: the same flame on the icon's head (item space: the icon is a unit slab), depth squeezed like the hand
const HELD_VERT = `
uniform float time, cold;
varying vec3 vC; varying vec2 vQ; varying float vT, vSeed;
${SMALL}
void main(){
  float s = float(gl_InstanceID), t, heat, hei, spark;
  vec3 o = small(s, time, t, heat, hei, spark);
  vec3 p = vec3(0.0, 0.17, 0.0) + vec3(o.x * 1.15, o.y * 1.1, o.z * 0.6);
  p.xy = floor(p.xy * 24.0 + 0.5) / 24.0;
  p += vec3(position.x / 18.0, position.y * hei / 18.0, 0.0) + vec3(0.0, 0.0, (h(s + 8.0) - 0.5) * 0.1);
  vC = ramp(heat, cold); vQ = position.xy + 0.5; vT = t; vSeed = h(s + 9.0);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  gl_Position.z = (-1.0 + 0.01 * (gl_Position.z / gl_Position.w * 0.5 + 0.5)) * gl_Position.w;
}`;
function quads(count) {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
  g.instanceCount = count; return g;
}
// put a burning flame on a held item's mesh when it is a torch (main hand: fphand.js; off hand: the same call)
export function heldFlame(mesh, def, game) {
  const tip = def && torchTip(BLOCKS[def.isBlock ? def.id : -1]); if (!mesh || !tip) return null;
  const pu = game?.particles?.u;
  const u = { time: { value: 0 }, cold: { value: tip[3] === 2 ? 1 : 0 }, exposure: pu?.exposure || { value: 0.42 }, toneInline: pu?.toneInline || { value: 0 } };
  // transparent + NoBlending: drawn in the hand's pass, after the water copy; handOwn: main.js must not clone or relight it
  const mat = new THREE.ShaderMaterial({ uniforms: u, vertexShader: HELD_VERT, fragmentShader: FRAG, side: THREE.DoubleSide, transparent: true, blending: THREE.NoBlending });
  mat.userData = { handOwn: true };
  const m = new THREE.Mesh(quads(34), mat); m.name = 'held flame'; m.frustumCulled = false; m.renderOrder = 1001;
  m.onBeforeRender = () => { u.time.value = (performance.now() / 1000) % 3600; };
  mesh.add(m); return m;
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
    this.known = new Map();   // "x,y,z" -> [x, y, z, kind, block id] (kind 0: a torch)
    this.pu = game.particles?.u;
    this.u = { fires: { value: Array.from({ length: MAX_FIRES }, () => new THREE.Vector4()) }, time: { value: 0 }, wind: { value: 0 }, windDir: { value: new THREE.Vector2(1, 0) },
      exposure: this.pu?.exposure || { value: 0.42 }, toneInline: this.pu?.toneInline || { value: 0 } };
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
    g.instanceCount = 0; this.geo = g;
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: this.u, vertexShader: VERT, fragmentShader: FRAG, side: THREE.DoubleSide }));
    this.mesh.frustumCulled = false; this.mesh.name = 'flames'; this.mesh.visible = false;
    game.scene?.add(this.mesh);
    this.tu = { torches: { value: Array.from({ length: MAX_TORCHES }, () => new THREE.Vector4()) }, time: this.u.time, wind: this.u.wind, windDir: this.u.windDir, exposure: this.u.exposure, toneInline: this.u.toneInline };
    this.tgeo = quads(0);
    this.torchMesh = new THREE.Mesh(this.tgeo, new THREE.ShaderMaterial({ uniforms: this.tu, vertexShader: TORCH_VERT, fragmentShader: FRAG, side: THREE.DoubleSide }));
    this.torchMesh.frustumCulled = false; this.torchMesh.name = 'torch flames'; this.torchMesh.visible = false;
    game.scene?.add(this.torchMesh);
    this.nearTorches = [];   // world positions of the burning torch heads, nearest first (ambientfx smokes them)
    // a fire lit or put out shows at once, without waiting for the sweep to come round
    game.world?.blockListeners?.push((x, y, z, old, b) => {
      const k = flameKind(BLOCKS[b]), lit = k || torchTip(BLOCKS[b]), key = x + ',' + y + ',' + z;
      // the half-done sweep too: a fire put out after its cell was visited must not come back when the pass ends
      if (lit) { this.known.set(key, [x, y, z, k, b]); this.found.set(key, [x, y, z, k, b]); } else { const a = this.found.delete(key); if (!this.known.delete(key) && !a) return; }
      this.pick();
    });
  }
  // the nearest fires go to the shader
  pick() {
    const c = this.game.camera?.position; if (!c) return;
    const list = [...this.known.values()].map(f => [f, (f[0] + 0.5 - c.x) ** 2 + (f[1] - c.y) ** 2 + (f[2] + 0.5 - c.z) ** 2]).sort((a, b) => a[1] - b[1]);
    let n = 0, m = 0; this.nearTorches.length = 0;
    for (const [f] of list) {
      if (f[3]) { if (n < MAX_FIRES) this.u.fires.value[n++].set(f[0] + 0.5, f[1], f[2] + 0.5, f[3]); continue; }
      const tip = m < MAX_TORCHES && torchTip(BLOCKS[f[4]]); if (!tip) continue;
      const v = this.tu.torches.value[m++]; v.set(f[0] + tip[0], f[1] + tip[1], f[2] + tip[2], tip[3]);
      if (m <= 12) this.nearTorches.push(v);
    }
    this.geo.instanceCount = n * STRANDS; this.mesh.visible = n > 0;
    this.tgeo.instanceCount = m * TORCH_STRANDS; this.torchMesh.visible = m > 0;
  }
  // an incremental sweep of the box around the player (SLICE cells a frame)
  sweep(px, py, pz) {
    const w = this.game.world, W = RANGE * 2 + 1, H = RANGE_Y * 2 + 1, total = W * W * H;
    this.kinds ||= BLOCKS.map(d => flameKind(d) || (torchTip(d) ? -1 : 0));
    if (this.i === 0) this.o = [Math.floor(px) - RANGE, Math.floor(py) - RANGE_Y, Math.floor(pz) - RANGE];
    const [ox, oy, oz] = this.o, end = Math.min(total, this.i + SLICE);
    for (; this.i < end; this.i++) {
      const dx = this.i % W, dz = ((this.i / W) | 0) % W, dy = (this.i / (W * W)) | 0;
      const id = w.get(ox + dx, oy + dy, oz + dz);
      if (id > 0 && this.kinds[id]) this.found.set((ox + dx) + ',' + (oy + dy) + ',' + (oz + dz), [ox + dx, oy + dy, oz + dz, Math.max(0, this.kinds[id]), id]);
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
