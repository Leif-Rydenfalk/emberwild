// The living forest (Leif 2026-11-29: "trees and foliage and the forest need to feel so alive and breathing, with
// wildlife, and dangerous"; "all rendering needs to be pixelated and look voxel"). Cosmetic life around the player,
// no entities: every creature is a few pixel boxes (1/16 block) drawn in ONE instanced draw of unit cubes (per box a
// matrix, an albedo, the light where the creature stands and a glow), simulated on the CPU, a few dozen at most.
//   wildlife   squirrels clinging to trunks (freeze, then scurry up into the crown), rabbits hopping on grass (dart
//              off in zigzags), deer herds grazing at forest edges at dawn and dusk (heads up and watch, then the
//              herd bounds away), foxes trotting at dusk (sit and watch, slink off), owls perched on crowns at night
//              (glowing eyes, the head turns to follow you, hoots, flies off), frogs on shores (croak, plop in)
//   menace     in dark woods at night: eyes glinting between the trees that go out when you look straight at them
//              or come close; a dark shape crossing at the edge of vision, gone when you turn; footsteps in the
//              leaves behind you that stop when you stop (then a twig snaps); wolves howling far off. Rarer and
//              tamer near spawn (spawns.js dangerAt), more and redder far out and in evil places
//   light      motes drifting in the sun shafts that fall through canopy gaps (the ambient particle pool)
// Real predators (gloomwolf packs, the hollowstag) are mobs: src/mobs/forest.js, spawn rows with minDanger.
// LOD: beyond 36 blocks small boxes are dropped (glowing eyes always draw); light re-sampled every few frames.
import * as THREE from '../vendor/three.module.js';
import { BLOCKS } from './blocks.js';
import { TONE_GLSL, lightRGBAt } from './sky.js';
import { dangerAt } from './spawns.js';
import { SPR, MOTE_FRAMES } from './particles.js';

const MAXB = 1400, PX = 1 / 16, R = Math.random, rr = (a, b) => a + R() * (b - a);
const FOREST_RX = /forest|taiga|grove|rainforest|thicket|wood|mangrove|swamp/;

// ---------- models: [group, x, y, z, w, h, d, colour, glow] in pixels, facing -z, feet at y 0 ----------
// groups: 0 body, 1 head, 2 tail, 3-6 legs (FL FR BL BR), 7 wing tips. pivots per model (pixels).
const C = (r, g, b) => [r, g, b];
const M = {
  squirrel: { col: [C(0.30, 0.11, 0.04), C(0.46, 0.22, 0.09), C(0.13, 0.05, 0.02), C(0.02, 0.02, 0.02)], piv: { 1: [0, 4, -2], 2: [0, 4, 2.5] }, leg: 2,
    b: [[0, 0, 3, 0, 3, 3, 5, 0], [1, 0, 4.5, -3.5, 3, 3, 3, 0], [1, -1, 6.5, -3, 1, 1, 1, 1], [1, 1, 6.5, -3, 1, 1, 1, 1], [1, -1.55, 5, -4, 0.2, 1, 1, 3], [1, 1.55, 5, -4, 0.2, 1, 1, 3],
      [2, 0, 6, 3.5, 2, 6, 2, 1], [2, 0, 9, 2.5, 2, 2, 2, 1], [3, -1, 1, -1.5, 1, 2, 1, 2], [4, 1, 1, -1.5, 1, 2, 1, 2], [5, -1, 1, 1.8, 1, 2, 1.5, 2], [6, 1, 1, 1.8, 1, 2, 1.5, 2]] },
  rabbit: { col: [C(0.26, 0.20, 0.14), C(0.74, 0.71, 0.65), C(0.12, 0.09, 0.07), C(0.02, 0.02, 0.02)], piv: { 1: [0, 5, -2] }, leg: 2,
    b: [[0, 0, 3.5, 0.5, 4, 4, 6, 0], [1, 0, 6, -3, 3, 3, 3.5, 0], [1, -0.8, 9.5, -2.5, 1, 4, 1, 0], [1, 0.8, 9.5, -2.5, 1, 4, 1, 0], [1, -1.55, 6.5, -3.6, 0.2, 1, 1, 3], [1, 1.55, 6.5, -3.6, 0.2, 1, 1, 3],
      [2, 0, 4.5, 4, 2, 2, 1, 1], [3, -1, 1, -2, 1, 2, 1, 0], [4, 1, 1, -2, 1, 2, 1, 0], [5, -1.2, 1, 2, 1.5, 2, 3, 0], [6, 1.2, 1, 2, 1.5, 2, 3, 0]] },
  deer: { col: [C(0.34, 0.18, 0.08), C(0.68, 0.58, 0.44), C(0.05, 0.035, 0.025), C(0.48, 0.40, 0.29), C(0.02, 0.02, 0.02)], piv: { 1: [0, 17, -5], 2: [0, 16, 6.5] }, leg: 11,
    b: [[0, 0, 14, 0, 6, 6, 13, 0], [0, 0, 10.6, 0, 5, 1, 10, 1], [1, 0, 18, -6, 3, 7, 3, 0], [1, 0, 21.5, -8.5, 3, 3, 5, 0], [1, 0, 21, -11.5, 2, 2, 1, 2], [1, -2.2, 23.5, -7, 2, 1, 1, 0], [1, 2.2, 23.5, -7, 2, 1, 1, 0],
      [1, -1.55, 22.2, -9, 0.2, 1, 1, 4], [1, 1.55, 22.2, -9, 0.2, 1, 1, 4], [2, 0, 15.5, 7, 2, 3, 1, 1],
      [3, -2, 5.5, -5, 2, 11, 2, 0], [4, 2, 5.5, -5, 2, 11, 2, 0], [5, -2, 5.5, 5, 2, 11, 2, 0], [6, 2, 5.5, 5, 2, 11, 2, 0],
      [3, -2, 0.5, -5, 2.1, 1, 2.1, 2], [4, 2, 0.5, -5, 2.1, 1, 2.1, 2], [5, -2, 0.5, 5, 2.1, 1, 2.1, 2], [6, 2, 0.5, 5, 2.1, 1, 2.1, 2]] },
  fox: { col: [C(0.52, 0.16, 0.03), C(0.78, 0.76, 0.70), C(0.04, 0.025, 0.02)], piv: { 1: [0, 6, -4], 2: [0, 6, 4] }, leg: 3,
    b: [[0, 0, 5, 0, 4, 4, 9, 0], [0, 0, 3.4, -2, 3, 1, 4, 1], [1, 0, 6.5, -6, 4, 4, 4, 0], [1, 0, 5.5, -8.5, 2, 2, 2, 1], [1, 0, 6, -9.6, 1, 1, 0.4, 2], [1, -1.2, 9, -5.5, 1, 2, 1, 2], [1, 1.2, 9, -5.5, 1, 2, 1, 2],
      [1, -2.05, 7, -6.8, 0.2, 1, 1, 2], [1, 2.05, 7, -6.8, 0.2, 1, 1, 2], [2, 0, 6, 6.5, 3, 3, 5, 0], [2, 0, 6, 9.5, 2, 2, 2, 1],
      [3, -1.2, 1.5, -3, 1, 3, 1, 2], [4, 1.2, 1.5, -3, 1, 3, 1, 2], [5, -1.2, 1.5, 3, 1, 3, 1, 2], [6, 1.2, 1.5, 3, 1, 3, 1, 2]] },
  owl: { col: [C(0.20, 0.13, 0.07), C(0.48, 0.40, 0.28), C(0.07, 0.045, 0.03), C(1.0, 0.62, 0.12), C(0.33, 0.28, 0.14)], piv: { 1: [0, 6.5, 0] }, leg: 0,
    b: [[0, 0, 3.5, 0, 4, 6, 4, 0], [0, 0, 3.5, -2.1, 3, 4, 0.4, 1], [0, -2.2, 3.5, 0.3, 0.5, 5, 3, 2], [0, 2.2, 3.5, 0.3, 0.5, 5, 3, 2],
      [1, 0, 8.5, 0, 5, 4, 4.5, 0], [1, 0, 8.5, -2.3, 4, 3, 0.2, 1], [1, -1.1, 9, -2.5, 1, 1, 0.3, 3, 4], [1, 1.1, 9, -2.5, 1, 1, 0.3, 3, 4], [1, 0, 7.8, -2.5, 1, 1, 0.4, 4],
      [1, -1.8, 11, 0, 1, 1.5, 1, 2], [1, 1.8, 11, 0, 1, 1.5, 1, 2], [3, -1, 0.3, -0.5, 1, 0.6, 1, 4], [4, 1, 0.3, -0.5, 1, 0.6, 1, 4]] },
  owlfly: { col: null, piv: { 1: [0, 6.5, 0] }, leg: 0,
    b: [[0, 0, 4, 0, 4, 4, 6, 0], [1, 0, 6, -3, 4, 4, 4, 0], [1, -1.1, 6.5, -5.1, 1, 1, 0.3, 3, 4], [1, 1.1, 6.5, -5.1, 1, 1, 0.3, 3, 4],
      [0, -4.5, 5, 0, 5, 1, 5, 2], [0, 4.5, 5, 0, 5, 1, 5, 2], [7, -9.5, 5, 0.5, 5, 1, 4, 2], [7, 9.5, 5, 0.5, 5, 1, 4, 2], [0, 0, 4, 4, 3, 1, 3, 2]] },
  frog: { col: [C(0.10, 0.26, 0.05), C(0.38, 0.42, 0.18), C(0.02, 0.02, 0.015), C(0.48, 0.38, 0.09)], piv: {}, leg: 1,
    b: [[0, 0, 1.5, 0, 4, 2.5, 4.5, 0], [0, 0, 0.6, -0.2, 3, 0.4, 3.5, 1], [0, 0, 2, -2.6, 3.5, 2, 1.5, 0], [0, -1.3, 3.3, -2.2, 1, 1, 1, 3], [0, 1.3, 3.3, -2.2, 1, 1, 1, 3],
      [0, -1.3, 3.3, -2.75, 0.6, 0.6, 0.2, 2], [0, 1.3, 3.3, -2.75, 0.6, 0.6, 0.2, 2], [3, -1.3, 0.5, -1.8, 0.8, 1, 0.8, 0], [4, 1.3, 0.5, -1.8, 0.8, 1, 0.8, 0], [5, -2.3, 0.6, 1.2, 1.2, 1.2, 3, 0], [6, 2.3, 0.6, 1.2, 1.2, 1.2, 3, 0]] },
  // the thing between the trees: near-black, only its eyes catch the light (colour 1 = the individual's eye colour)
  shade: { col: [C(0.010, 0.010, 0.013), null, C(0.02, 0.018, 0.022)], piv: { 1: [0, 10, -6], 2: [0, 10, 6] }, leg: 6,
    b: [[0, 0, 9, 0, 5, 6, 12, 0], [0, 0, 12.5, -2, 6, 2, 6, 2], [1, 0, 11, -8, 5, 5, 5, 0], [1, 0, 9.5, -11.5, 3, 2, 3, 0], [1, -1.5, 14.5, -7, 1, 2, 1, 0], [1, 1.5, 14.5, -7, 1, 2, 1, 0],
      [1, -1.4, 12, -10.55, 1, 0.8, 0.3, 1, 3.5], [1, 1.4, 12, -10.55, 1, 0.8, 0.3, 1, 3.5], [2, 0, 9, 8.5, 2, 2, 6, 0],
      [3, -1.6, 3, -4, 2, 6, 2, 0], [4, 1.6, 3, -4, 2, 6, 2, 0], [5, -1.6, 3, 4, 2, 6, 2, 0], [6, 1.6, 3, 4, 2, 6, 2, 0]] },
};
M.owlfly.col = M.owl.col;
M.stag = { ...M.deer, b: [...M.deer.b, [1, -1.2, 25.5, -7.5, 1, 4, 1, 3], [1, 1.2, 25.5, -7.5, 1, 4, 1, 3], [1, -2.4, 27, -7.5, 2, 1, 1, 3], [1, 2.4, 27, -7.5, 2, 1, 1, 3], [1, -3.2, 28.5, -7, 1, 2, 1, 3], [1, 3.2, 28.5, -7, 1, 2, 1, 3], [1, -1, 28, -8.5, 1, 2, 1, 3], [1, 1, 28, -8.5, 1, 2, 1, 3]] };
const EYES = [C(1.0, 0.55, 0.10), C(1.0, 0.14, 0.05), C(0.62, 1.0, 0.30), C(0.80, 0.90, 1.0)];

const V = `
attribute vec4 ilit; attribute float ifade;
varying vec3 vCol, vN; varying vec4 vLit; varying float vD, vFade;
void main(){
  vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
  vN = normalize(mat3(instanceMatrix) * normal); vCol = instanceColor; vLit = ilit; vFade = ifade;
  vD = distance(cameraPosition, wp.xyz);
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;
const F = `
uniform float fogNear, fogFar; uniform vec3 fogColor;
varying vec3 vCol, vN; varying vec4 vLit; varying float vD, vFade;
${TONE_GLSL}
void main(){
  if (fract(sin(dot(floor(gl_FragCoord.xy), vec2(12.9898, 78.233))) * 43758.5453) > vFade) discard;   // pixel dissolve
  vec3 n = normalize(vN);
  float sh = 0.66 + 0.34 * max(n.y, 0.0) - 0.16 * max(-n.y, 0.0) + 0.08 * n.x;   // voxel face shading: tops bright, undersides dark
  vec3 c = vLit.a > 0.0 ? vCol * vLit.a : vCol * vLit.rgb * sh;                   // eyes glow (HDR), the rest takes the light where it stands
  if (vLit.a <= 0.0) c = mix(c, fogColor, smoothstep(fogNear, fogFar, vD));
  gl_FragColor = vec4(ewOut(c), 1.0);
}`;

// row-major 3x3: Ry(y) * Rx(x)
function ryx(y, x, o, k = 0) {
  const cy = Math.cos(y), sy = Math.sin(y), cx = Math.cos(x), sx = Math.sin(x);
  o[k] = cy; o[k + 1] = sy * sx; o[k + 2] = sy * cx; o[k + 3] = 0; o[k + 4] = cx; o[k + 5] = -sx; o[k + 6] = -sy; o[k + 7] = cy * sx; o[k + 8] = cy * cx; return o;
}
function mul3(a, b, o) {
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) o[i * 3 + j] = a[i * 3] * b[j] + a[i * 3 + 1] * b[3 + j] + a[i * 3 + 2] * b[6 + j];
  return o;
}
const ang = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const faceYaw = (fx, fz) => Math.atan2(-fx, -fz);   // yaw that turns the model's -z toward (fx, fz)

export class ForestLife {
  constructor(game) {
    this.game = game; this.list = []; this.t = 0; this.spawnT = 1; this.probeT = 0; this.frame = 0;
    this.canopy = 0; this.danger = 0; this.forest = 0; this.dark = 0; this.still = 0; this.pspeed = 0; this._pp = null;
    this.stalk = { t: rr(40, 90), on: 0, step: 0, pending: 0, side: 1 }; this.howlT = rr(30, 80); this.edgeT = rr(20, 45);
    const geo = new THREE.BoxGeometry(1, 1, 1);
    this.lit = new Float32Array(MAXB * 4); this.fade = new Float32Array(MAXB);
    geo.setAttribute('ilit', new THREE.InstancedBufferAttribute(this.lit, 4).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('ifade', new THREE.InstancedBufferAttribute(this.fade, 1).setUsage(THREE.DynamicDrawUsage));
    const wu = game.world.uniforms;
    const mat = new THREE.ShaderMaterial({ uniforms: { exposure: wu.exposure, toneInline: wu.toneInline, fogNear: wu.fogNear, fogFar: wu.fogFar, fogColor: wu.fogColor }, vertexShader: V, fragmentShader: F });
    this.mesh = new THREE.InstancedMesh(geo, mat, MAXB);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(MAXB * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.mesh.count = 0; this.mesh.frustumCulled = false; this.mesh.name = 'forestlife'; game.scene.add(this.mesh);
    this.ids();
    this._B = new Float32Array(9); this._G = new Float32Array(9); this._RG = new Float32Array(9); this._lc = [0, 0, 0]; this._dir = new THREE.Vector3();
  }
  ids() {
    this.leaf = new Set(); this.log = new Set(); this.grass = new Set(); this.water = new Set();
    for (const d of BLOCKS) {
      if (!d) continue;
      if (d.shape === 'cube' && d.cutout && (d.leaves === true || /leaves/.test(d.name))) this.leaf.add(d.id);
      else if (/_(log|wood|stem)$/.test(d.name) && !/stripped/.test(d.name)) this.log.add(d.id);
      else if (/^(grass|meadow_grass|lush_grass|podzol|snowy_grass|moss_block)$/.test(d.name)) this.grass.add(d.id);
      if (d.liquid && /water/.test(d.name)) this.water.add(d.id);
    }
  }
  solid(b) { return b > 0 && !!BLOCKS[b]?.solid; }
  // the walkable ground in this column near yHint (first solid non-leaf with room above), or null
  groundY(x, z, yHint, up = 2, down = 4) {
    const w = this.game.world, X = Math.floor(x), Z = Math.floor(z), y0 = Math.floor(yHint);
    for (let y = y0 + up; y >= y0 - down; y--) { const b = w.get(X, y, Z); if (this.solid(b) && !this.leaf.has(b) && !this.solid(w.get(X, y + 1, Z))) return y + 1; }
    return null;
  }
  // a column's surface: { top (highest solid), ground (walkable floor under any crown), covered, id (floor block) }
  column(x, z) {
    const w = this.game.world, X = Math.floor(x), Z = Math.floor(z), cam = this.game.camera.position;
    const top = w.top ? w.top(X, Z, Math.floor(cam.y) + 32) : -1; if (top < 0) return null;
    const tid = w.get(X, top, Z), covered = this.leaf.has(tid) || this.log.has(tid);
    let g = top;
    if (covered) { g = -1; for (let y = top - 1; y > top - 30; y--) { const b = w.get(X, y, Z); if (this.solid(b) && !this.leaf.has(b) && !this.log.has(b)) { g = y; break; } } }
    if (g < 0 || Math.abs(g - cam.y) > 24) return null;
    return { top, ground: g + 1, covered, id: w.get(X, g, Z), above: w.get(X, g + 1, Z), tid };
  }
  ring(a, b, cone) {   // a point a..b blocks out; cone: [centre yaw offset, half width] relative to the view
    const cam = this.game.camera.position, d = rr(a, b);
    let t = R() * 6.2832;
    if (cone) { const v = this._dir; this.game.camera.getWorldDirection(v); t = Math.atan2(v.z, v.x) + cone[0] + (R() * 2 - 1) * cone[1]; }
    return [cam.x + Math.cos(t) * d, cam.z + Math.sin(t) * d];
  }
  count(sp) { let n = 0; for (const c of this.list) if (c.sp === sp) n++; return n; }
  add(sp, m, x, y, z, o = {}) {
    const c = Object.assign({ sp, m, p: [x, y, z], yaw: R() * 6.2832, bp: 0, s: 1, st: 'idle', t: rr(1, 4), age: 0, life: 90, an: R() * 6.28, fade: 0, fadeTo: 1,
      gp: new Float32Array(8), gy: new Float32Array(8), gdy: new Float32Array(8), lit: [0, 0, 0], litT: 0 }, o);
    this.list.push(c); return c;
  }

  // a squirrel on the trunk under the crown at x, z (within 2 blocks), on a side that faces open air
  squirrelAt(x, z, o = {}) {
    const w = this.game.world, col = this.column(x, z); if (!col || !col.covered) return null;
    let X = Math.floor(x), Z = Math.floor(z), found = false;
    for (let a = -2; a <= 2 && !found; a++) for (let b = -2; b <= 2 && !found; b++) if (this.log.has(w.get(X + a, col.ground, Z + b))) { X += a; Z += b; found = true; }
    if (found) for (let y = col.ground; y < col.ground + 5; y++) if (this.log.has(w.get(X, y, Z))) {
      const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]].filter(([a, b]) => !this.solid(w.get(X + a, y, Z + b)));
      if (!dirs.length) return null;
      const [nx, nz] = dirs[(R() * dirs.length) | 0], hy = y + rr(0.2, 1.6);
      return this.add('squirrel', M.squirrel, X + 0.5 + nx * 0.5, hy, Z + 0.5 + nz * 0.5, { bp: Math.PI / 2, yaw: Math.atan2(nx, nz), n: [nx, nz], trunk: [X, Z], base: col.ground, life: 70, ...o });
    }
    return null;
  }
  // put one creature (or a deer herd) on the ground at x, z: devtools and screenshot specs (game.creatures.forest.place('deer', x, z))
  place(sp, x, z, o = {}) {
    const col = this.column(x, z); if (!col) return null;
    if (sp === 'deer') { const herd = { flee: 0 }; return [0, 1, 2, 3].map((i) => this.add('deer', i ? M.deer : M.stag, x + i * 1.6 - 2.4, this.groundY(x + i * 1.6 - 2.4, z + (i & 1), col.ground, 2, 3) ?? col.ground, z + (i & 1), { herd, st: 'graze', fade: 1, life: 600, yaw: rr(0, 6.28), ...o })); }
    if (sp === 'squirrel') { for (let i = 0; i < 40; i++) { const c = this.squirrelAt(x + rr(-6, 6), z + rr(-6, 6), { fade: 1, life: 600, ...o }); if (c) return c; } return null; }
    const m = sp === 'eyes' || sp === 'edge' ? M.shade : M[sp]; if (!m) return null;
    const c = this.add(sp, m, x, sp === 'owl' ? col.top + 1 : col.ground, z, { fade: 1, life: 600, eye: EYES[1], hootT: 5, croakT: 5, blinkT: 3, wet: [1, 0], ...o });
    if (sp === 'eyes') c.st = 'watch';
    return c;
  }
  update(dt, env) {
    const g = this.game, w = g.world; if (!w || !g.camera) return;
    dt = Math.min(dt, 0.1); this.t += dt; this.frame++;
    const cam = g.camera.position, pp = g.player?.pos || cam;
    if (this._pp) { const sp = Math.hypot(pp.x - this._pp[0], pp.z - this._pp[2]) / Math.max(dt, 1e-3); this.pspeed += (Math.min(sp, 20) - this.pspeed) * Math.min(1, dt * 6); }
    this._pp = [pp.x, pp.y, pp.z];
    this.still = this.pspeed < 0.6 ? this.still + dt : 0;
    if (w.dim !== 0) { this.list.length = 0; this.mesh.count = 0; return; }
    const day = env.day ?? 1, night = day < 0.35, dusk = day >= 0.12 && day < 0.75, mob = !!g.mobile;
    // the place: canopy cover around you (12 columns a second), forest biome, danger, how dark it is
    if ((this.probeT -= dt) <= 0) {
      this.probeT = 1;
      let cov = 0, n = 0;
      for (let k = 0; k < 12; k++) { const a = R() * 6.2832, d = 2 + R() * 12, X = Math.floor(cam.x + Math.cos(a) * d), Z = Math.floor(cam.z + Math.sin(a) * d), t = w.top ? w.top(X, Z, Math.floor(cam.y) + 32) : -1; if (t < 0) continue; n++; if (this.leaf.has(w.get(X, t, Z))) cov++; }
      if (n) this.canopy += (cov / n - this.canopy) * 0.35;
      const bio = String(env.biome || ''); this.forest = Math.max(FOREST_RX.test(bio) ? 0.6 : 0, Math.min(1, this.canopy * 1.6));
      try { this.danger = dangerAt(g, cam.x, cam.y, cam.z); } catch (e) { this.danger = 0.5; }
      const L = lightRGBAt(w, cam.x, cam.y + 0.5, cam.z, this._lc); this.dark = 1 - Math.min(1, (L[0] * 0.3 + L[1] * 0.59 + L[2] * 0.11) / 0.35);
      this.oldWoods = /dark_forest|old_/.test(bio);
    }
    const menace = (night ? 1 : this.oldWoods && this.canopy > 0.6 ? 0.35 : 0) * this.forest * (0.25 + Math.min(1.5, this.danger) + (env.evil || 0));
    if ((this.spawnT -= dt) <= 0) { this.spawnT = 0.6; try { this.spawn(env, day, night, dusk, mob, menace); } catch (e) { /* never break a frame */ } }
    try { this.sounds(dt, env, night, menace); } catch (e) { /* audio is optional */ }
    if (!env.cold && day > 0.55 && this.canopy > 0.25 && (env.rain || 0) < 0.2 && (this.frame & 3) === 0) this.shaftMote(env);
    this.simulate(dt);
    this.draw();
  }

  // ---------- spawning: a couple of cheap tries a tick, each kind only where it belongs ----------
  spawn(env, day, night, dusk, mob, menace) {
    const g = this.game, w = g.world, cam = g.camera.position, k = mob ? 0.5 : 1, R2 = env.R ?? 1;
    if (this.list.length > 60 * k * R2) return;
    // squirrels: by day on a trunk 8-26 blocks off
    if (day > 0.45 && this.forest > 0.3 && this.count('squirrel') < 3 * k && R() < 0.5) {
      const [x, z] = this.ring(8, 26); this.squirrelAt(x, z);
    }
    // rabbits: day and dusk on grass 10-28 off
    if (day > 0.15 && this.count('rabbit') < 3 * k && R() < 0.35) {
      const [x, z] = this.ring(10, 28), col = this.column(x, z);
      if (col && this.grass.has(col.id) && !this.solid(col.above)) this.add('rabbit', M.rabbit, x, col.ground, z, { life: 80 });
    }
    // deer: a herd at a forest edge, mostly at dawn and dusk, 28-58 off
    if (day > 0.12 && (dusk || R() < 0.25) && this.count('deer') === 0 && R() < (dusk ? 0.3 : 0.08)) {
      const [x, z] = this.ring(28, 58), col = this.column(x, z);
      if (col && !col.covered && this.grass.has(col.id)) {
        let edge = false; for (let i = 0; i < 6 && !edge; i++) { const a = R() * 6.2832, c2 = this.column(x + Math.cos(a) * 6, z + Math.sin(a) * 6); if (c2 && c2.covered) edge = true; }
        if (edge) {
          const n = 3 + ((R() * 3) | 0), herd = { flee: 0, alert: 0 }, yaw = R() * 6.2832;
          for (let i = 0; i < n; i++) {
            const hx = x + rr(-3.5, 3.5), hz = z + rr(-3.5, 3.5), gy = this.groundY(hx, hz, col.ground, 2, 3); if (gy === null) continue;
            this.add('deer', i === 0 && R() < 0.6 ? M.stag : M.deer, hx, gy, hz, { herd, yaw: yaw + rr(-0.8, 0.8), s: i === 0 ? 1.08 : rr(0.85, 1), life: 160, st: 'graze', t: rr(2, 6) });
          }
        }
      }
    }
    // foxes: dusk and night in woods 16-34 off
    if ((day < 0.6 || R() < 0.1) && this.forest > 0.3 && this.count('fox') === 0 && R() < 0.12) {
      const [x, z] = this.ring(16, 34), col = this.column(x, z);
      if (col && this.grass.has(col.id)) this.add('fox', M.fox, x, col.ground, z, { life: 90, st: 'trot', t: rr(3, 6) });
    }
    // owls: perched on a crown at night 12-34 off
    if (night && this.forest > 0.3 && this.count('owl') < 2 * k && R() < 0.2) {
      const [x, z] = this.ring(12, 34), X = Math.floor(x), Z = Math.floor(z), t = w.top ? w.top(X, Z, Math.floor(cam.y) + 32) : -1;
      if (t > 0 && this.leaf.has(w.get(X, t, Z)) && !this.solid(w.get(X, t + 1, Z)) && Math.abs(t - cam.y) < 26) this.add('owl', M.owl, X + 0.5, t + 1, Z + 0.5, { life: 120, hootT: rr(4, 14), s: 1.1 });
    }
    // frogs: on a shore next to water, any time but the cold
    if (!env.cold && this.count('frog') < 3 * k && R() < 0.3) {
      const [x, z] = this.ring(5, 20), col = this.column(x, z);
      if (col && !this.water.has(col.id) && !this.solid(col.above)) {
        const X = Math.floor(x), Z = Math.floor(z), gy = col.ground - 1;
        const wet = [[1, 0], [-1, 0], [0, 1], [0, -1]].find(([a, b]) => this.water.has(w.get(X + a, gy, Z + b)) || this.water.has(w.get(X + a, gy + 1, Z + b)));
        if (wet) this.add('frog', M.frog, X + 0.5, col.ground, Z + 0.5, { life: 60, wet, yaw: faceYaw(-wet[0], -wet[1]), croakT: rr(2, 9) });
      }
    }
    // eyes between the trees: in the dark of the woods, in front of you (you should catch them), 14-30 off
    const eyeCap = Math.min(mob ? 2 : 4, Math.floor(menace * 1.6 + (R() < menace ? 1 : 0)));
    if (menace > 0.05 && this.count('eyes') < eyeCap && R() < 0.25 + menace * 0.3) {
      const [x, z] = this.ring(14, 30, [0, 0.8]), col = this.column(x, z);
      if (col && !this.solid(col.above)) {
        const L = lightRGBAt(w, x, col.ground + 0.8, z, this._lc), lum = L[0] * 0.3 + L[1] * 0.59 + L[2] * 0.11;
        if (lum < 0.09) {
          const red = R() < Math.min(0.85, 0.15 + this.danger * 0.35 + (env.evil || 0)), eye = red ? EYES[1] : EYES[[0, 2, 3][(R() * 3) | 0]];
          const c = this.add('eyes', M.shade, x, col.ground, z, { life: rr(14, 40), eye, s: rr(0.95, 1.25), fadeTo: 1, st: 'watch', t: rr(3, 8), blinkT: rr(1, 4) });
          c.yaw = faceYaw(cam.x - x, cam.z - z);
        }
      }
    }
    // something crossing at the edge of vision (rare): 55-80 degrees off the view, 16-26 off
    if (menace > 0.15 && (this.edgeT -= 0.6) <= 0) {
      this.edgeT = rr(25, 70) / (0.5 + menace);
      const side = R() < 0.5 ? 1 : -1, [x, z] = this.ring(16, 26, [side * 1.17, 0.2]), col = this.column(x, z);
      if (col && !this.solid(col.above)) {
        const v = this._dir; g.camera.getWorldDirection(v);
        const tx = cam.x - x, tz = cam.z - z, L = Math.hypot(tx, tz) || 1;
        let vx = -tz / L, vz = tx / L; if (vx * v.x + vz * v.z < 0) { vx = -vx; vz = -vz; }   // run away from the centre of view
        const c = this.add('edge', M.shade, x, col.ground, z, { life: 3.5, s: rr(1.2, 1.6), eye: EYES[1], st: 'run', v: [vx * 6.5, vz * 6.5], fadeTo: 1 });
        c.yaw = faceYaw(vx, vz); c.fade = 1;
        this.twig(c.p, 0.12);
      }
    }
  }

  // ---------- behaviour ----------
  simulate(dt) {
    const g = this.game, cam = g.camera.position, v = this._dir; g.camera.getWorldDirection(v);
    const vl = Math.hypot(v.x, v.z) || 1, vx = v.x / vl, vz = v.z / vl;
    const moving = this.pspeed > 1.2, fast = this.pspeed > 4.5;
    this.list = this.list.filter((c) => {
      c.age += dt; c.t -= dt; c.an += dt;
      const dx = c.p[0] - cam.x, dz = c.p[2] - cam.z, d = Math.hypot(dx, dz, c.p[1] - cam.y);
      if (d > 90 || c.age > c.life + 2) return false;
      if (c.age > c.life) c.fadeTo = 0;
      c.fade += Math.sign(c.fadeTo - c.fade) * Math.min(Math.abs(c.fadeTo - c.fade), dt * (c.sp === 'eyes' ? 4 : 2));
      if (c.fadeTo === 0 && c.fade <= 0) return false;
      const away = [dx / (Math.hypot(dx, dz) || 1), dz / (Math.hypot(dx, dz) || 1)], look = (-dx * vx - dz * vz) / (Math.hypot(dx, dz) || 1);   // look: -1 straight at it
      for (let i = 0; i < 8; i++) { c.gp[i] *= 0.85; c.gdy[i] *= 0.85; }
      c.hy = (c.hy || 0) * 0.8;
      const legs = (rate, amp) => { const s = Math.sin(c.an * rate) * amp; c.gp[3] = s; c.gp[6] = s; c.gp[4] = -s; c.gp[5] = -s; };
      switch (c.sp) {
        case 'squirrel': {
          if (c.st === 'up') {   // scurry up the trunk into the crown, then gone
            c.p[1] += dt * 4.5; c.gdy[0] = Math.abs(Math.sin(c.an * 22)) * 0.5; legs(22, 0.8);
            if (!this.log.has(g.world.get(c.trunk[0], Math.floor(c.p[1] + 0.3), c.trunk[1]))) { c.fadeTo = 0; c.p[1] += dt * 2; }
          } else if (d < 6 || (d < 9 && fast)) { c.st = 'up'; this.chitter(c.p); }
          else if (d < 11) { c.gp[1] = 0.35; c.gy[1] = ang(faceYaw(-dx, -dz) - c.yaw) * 0.4; c.gp[2] = 0.2; }   // freeze: head cocked toward you
          else if (c.t <= 0) { c.t = rr(1.5, 5); c.dir = R() < 0.5 ? rr(-1, 1) : 0; if (R() < 0.15) this.chitter(c.p); }
          else if (c.dir) { const ny = c.p[1] + c.dir * dt * 1.5; if (ny > c.base + 0.1 && this.log.has(g.world.get(c.trunk[0], Math.floor(ny + 0.3), c.trunk[1]))) c.p[1] = ny; else c.dir = -c.dir; legs(20, 0.6); }
          else c.gp[2] = Math.sin(c.an * 3) * 0.25;   // tail flick
          break;
        }
        case 'rabbit': {
          if (c.st !== 'flee' && (d < 8 || (d < 13 && fast))) { c.st = 'flee'; c.t = rr(2.5, 4); c.fy = Math.atan2(-away[0], -away[1]); this.rustle(c.p, 0.07, 0.25); }
          if (c.st === 'flee') {
            if (c.t <= 0 && d > 16) c.fadeTo = 0;
            const zig = Math.sin(c.an * 3.1) * 0.7, fy = faceYaw(away[0], away[1]) + zig;
            c.yaw += ang(fy - c.yaw) * Math.min(1, dt * 10);
            this.hop(c, 6.5, 5.5, dt);
          } else if (c.t <= 0) { c.t = rr(0.8, 3.5); c.mv = R() < 0.4 ? rr(0.4, 0.9) : 0; if (c.mv) c.yaw += rr(-1.5, 1.5); }
          else if (c.mv > 0) { c.mv -= dt; this.hop(c, 2.2, 3, dt); }
          else { c.gp[1] = Math.sin(c.an * 9) > 0.6 ? 0.15 : 0; if (d < 16) { c.gp[1] = -0.2; } }   // nibble; ears up when you are near
          break;
        }
        case 'deer': {
          const h = c.herd;
          if (!h.flee && (d < 14 || (d < 24 && fast) || (d < 20 && moving && look < -0.7))) { h.flee = 1; h.fy = Math.atan2(away[0], away[1]); this.snort(c.p); this.twig(c.p, 0.1); }
          if (h.flee) {
            c.st = 'flee'; const fy = faceYaw(Math.sin(h.fy), Math.cos(h.fy)) + Math.sin(c.an * 0.7 + c.s * 9) * 0.25;
            c.yaw += ang(fy - c.yaw) * Math.min(1, dt * 4);
            this.hop(c, 8.5, 4.2, dt, 0.9); legs(9, 0.9); c.gp[1] = -0.25; c.gp[2] = -0.6;
            if (c.age > 3 && d > 50) c.fadeTo = 0;
            if ((c.stepT = (c.stepT || 0) - dt) <= 0) { c.stepT = rr(0.25, 0.4); if (d < 40) this.rustle(c.p, 0.05, 0.12); }
          } else if (d < 28) { c.st = 'watch'; c.yaw += ang(faceYaw(-dx, -dz) - c.yaw) * Math.min(1, dt * 1.5); c.gp[1] = -0.15; c.gy[1] = Math.sin(c.an * 0.6) * 0.1; c.gp[2] = -0.3; }
          else if (c.t <= 0) { c.t = rr(3, 8); c.st = R() < 0.65 ? 'graze' : 'walk'; if (c.st === 'walk') c.yaw += rr(-1, 1); }
          else if (c.st === 'graze') { c.gp[1] = 1.05 + Math.sin(c.an * 4) * 0.06; c.gp[2] = Math.sin(c.an * 7) > 0.9 ? -0.5 : 0; }
          else { this.walk(c, 0.9, dt); legs(4, 0.4); }
          break;
        }
        case 'fox': {
          if (c.st !== 'slink' && d < 9) { c.st = 'slink'; c.t = 4; this.rustle(c.p, 0.06, 0.2); }
          if (c.st === 'slink') { c.yaw += ang(faceYaw(away[0], away[1]) - c.yaw) * Math.min(1, dt * 6); this.walk(c, 5.5, dt); legs(16, 0.8); c.gp[2] = 0.3; if (c.t <= 0) c.fadeTo = 0; }
          else if (d < 16) { c.st = 'sit'; c.yaw += ang(faceYaw(-dx, -dz) - c.yaw) * Math.min(1, dt * 2); c.bp = -0.25; c.gp[1] = 0.25; c.gp[2] = Math.sin(c.an * 2) * 0.2; }
          else { c.bp = 0; if (c.t <= 0) { c.t = rr(2, 6); c.st = R() < 0.6 ? 'trot' : 'sniff'; c.yaw += rr(-1.2, 1.2); if (R() < 0.1) this.yip(c.p); } if (c.st === 'trot') { this.walk(c, 1.8, dt); legs(10, 0.6); } else c.gp[1] = 0.7; }
          break;
        }
        case 'owl': {
          if (c.st === 'fly') { c.p[0] += c.v[0] * dt; c.p[2] += c.v[1] * dt; c.p[1] += dt * 1.6; c.gdy[7] = Math.sin(c.an * 11) * 3; if (c.t <= 0) c.fadeTo = 0; break; }
          if (d < 7 || (d < 11 && fast)) { c.st = 'fly'; c.m = M.owlfly; c.t = 3; c.v = [away[0] * 6, away[1] * 6]; c.yaw = faceYaw(away[0], away[1]); this.rustle(c.p, 0.07, 0.3); break; }
          const want = ang(faceYaw(-dx, -dz) - c.yaw); c.headY = (c.headY || 0) + (Math.max(-2.4, Math.min(2.4, want)) - (c.headY || 0)) * Math.min(1, dt * 2.5);
          c.gy[1] = c.headY; c.gp[1] = Math.sin(c.an * 0.4) * 0.05;
          if ((c.hootT -= dt) <= 0) { c.hootT = rr(12, 35); this.hoot(c.p); }
          break;
        }
        case 'frog': {
          if (c.st === 'plop') { c.p[0] += c.wet[0] * dt * 2.5; c.p[2] += c.wet[1] * dt * 2.5; c.p[1] += c.vy * dt; c.vy -= 18 * dt; if (c.t <= 0) { g.particles?.burst?.(c.p[0], c.p[1] + 0.2, c.p[2], 0xb8d4f0, 6, 0.08); this.plop(c.p); return false; } break; }
          if (d < 4.5 || (d < 7 && fast)) { c.st = 'plop'; c.vy = 4.5; c.t = 0.45; break; }
          c.gdy[0] = Math.sin(c.an * 5) * 0.15;   // the throat breathes
          if ((c.croakT -= dt) <= 0 && day0(this.game) < 0.7) { c.croakT = rr(5, 16); this.croak(c.p); }
          break;
        }
        case 'eyes': {
          // they watch you; looked at straight on (or come close, or wait too long) and they are gone, sometimes with a growl
          c.yaw += ang(faceYaw(-dx, -dz) - c.yaw) * Math.min(1, dt * 2);
          c.stare = look < -0.985 ? (c.stare || 0) + dt : 0;
          if (c.fadeTo > 0 && (d < 10 || c.stare > 0.6)) { c.fadeTo = 0; if (R() < 0.4) this.growl(c.p); else this.rustle(c.p, 0.06, 0.4); }
          if ((c.blinkT -= dt) <= 0) { c.blinkT = rr(2, 6); c.blink = 0.14; }
          if (c.blink > 0) c.blink -= dt;
          // stalk: a step closer now and then when you look away
          if (look > -0.5 && d > 12 && c.t <= 0) { c.t = rr(2, 5); const s = Math.min(3, d - 11); this.walk(c, s / 0.5, 0.5, true); }
          break;
        }
        case 'edge': {
          c.p[0] += c.v[0] * dt; c.p[2] += c.v[1] * dt; legs(14, 0.9);
          const gy = this.groundY(c.p[0], c.p[2], c.p[1], 2, 3); if (gy !== null) c.p[1] += (gy - c.p[1]) * Math.min(1, dt * 12);
          if (look < -0.82 || d < 9) c.fadeTo = 0;   // turn to look and it is not there
          break;
        }
      }
      return true;
    });
  }
  // walk forward on the ground; false (and turn around) at a wall, a drop or water
  walk(c, speed, dt, jump) {
    const fx = -Math.sin(c.yaw), fz = -Math.cos(c.yaw), nx = c.p[0] + fx * speed * dt, nz = c.p[2] + fz * speed * dt;
    const gy = this.groundY(nx, nz, c.p[1], 1, 2);
    if (gy === null || this.water.has(this.game.world.get(Math.floor(nx), gy - 1, Math.floor(nz)))) { if (!jump) c.yaw += Math.PI * rr(0.6, 1.4); return false; }
    c.p[0] = nx; c.p[2] = nz; c.p[1] += (gy - c.p[1]) * (jump ? 1 : Math.min(1, dt * 10)); return true;
  }
  // bounding gait: arcs (rabbits, fleeing deer)
  hop(c, speed, rate, dt, hk = 0.45) {
    const ph = (c.an * rate) % 1;
    if (!this.walk(c, speed, dt)) return;
    c.hy = Math.sin(ph * Math.PI) * hk; c.bpHop = ph < 0.5 ? -0.25 : 0.2;
  }

  // ---------- drawing: every box of every creature into the instance buffers ----------
  draw() {
    const g = this.game, w = g.world, cam = g.camera.position, im = this.mesh.instanceMatrix.array, ic = this.mesh.instanceColor.array, lit = this.lit, fd = this.fade;
    const B = this._B, G = this._G, RG = this._RG; let n = 0;
    for (const c of this.list) {
      const d = Math.hypot(c.p[0] - cam.x, c.p[1] - cam.y, c.p[2] - cam.z), far = d > 36;
      if ((c.litT -= 1) <= 0) { c.litT = far ? 12 : 4; const L = lightRGBAt(w, c.p[0], c.p[1] + 0.4, c.p[2], this._lc); c.lit[0] = L[0]; c.lit[1] = L[1]; c.lit[2] = L[2]; }
      const m = c.m, s = c.s * PX, hy = c.hy || 0, bp = c.bp + (c.hy ? c.bpHop || 0 : 0);
      ryx(c.yaw, bp, B);
      const eyesOn = !(c.blink > 0);
      for (const b of m.b) {
        if (n >= MAXB) break;
        const glow = b[8] || 0;
        if (far && !glow && b[4] * b[5] * b[6] < 3) continue;   // LOD: small boxes drop out far away
        if (glow && !eyesOn) continue;
        const gi = b[0], pv = m.piv[gi] || (gi >= 3 && gi <= 6 ? [b[1], m.leg, b[3]] : null);
        let x = b[1], y = b[2], z = b[3];
        let R3 = B;
        if (pv && (c.gp[gi] || c.gy[gi])) {
          ryx(c.gy[gi], c.gp[gi], G);
          const ox = x - pv[0], oy = y - pv[1], oz = z - pv[2];
          x = pv[0] + G[0] * ox + G[1] * oy + G[2] * oz; y = pv[1] + G[3] * ox + G[4] * oy + G[5] * oz; z = pv[2] + G[6] * ox + G[7] * oy + G[8] * oz;
          R3 = mul3(B, G, RG);
        }
        y += c.gdy[gi] * (gi === 7 ? 1 : 0.3);
        const wx = c.p[0] + s * (B[0] * x + B[1] * y + B[2] * z), wy = c.p[1] + hy + s * (B[3] * x + B[4] * y + B[5] * z), wz = c.p[2] + s * (B[6] * x + B[7] * y + B[8] * z);
        const sw = s * b[4], sh = s * b[5], sd = s * b[6], o = n * 16;
        im[o] = R3[0] * sw; im[o + 1] = R3[3] * sw; im[o + 2] = R3[6] * sw; im[o + 3] = 0;
        im[o + 4] = R3[1] * sh; im[o + 5] = R3[4] * sh; im[o + 6] = R3[7] * sh; im[o + 7] = 0;
        im[o + 8] = R3[2] * sd; im[o + 9] = R3[5] * sd; im[o + 10] = R3[8] * sd; im[o + 11] = 0;
        im[o + 12] = wx; im[o + 13] = wy; im[o + 14] = wz; im[o + 15] = 1;
        const col = m.col[b[7]] || c.eye || EYES[0];
        ic[n * 3] = col[0]; ic[n * 3 + 1] = col[1]; ic[n * 3 + 2] = col[2];
        lit[n * 4] = c.lit[0]; lit[n * 4 + 1] = c.lit[1]; lit[n * 4 + 2] = c.lit[2]; lit[n * 4 + 3] = glow;
        fd[n] = Math.max(0, Math.min(1, c.fade)) * (d < 3 ? 0 : 1);
        n++;
      }
    }
    this.mesh.count = n;
    if (n) {
      this.mesh.instanceMatrix.clearUpdateRanges(); this.mesh.instanceMatrix.addUpdateRange(0, n * 16); this.mesh.instanceMatrix.needsUpdate = true;
      this.mesh.instanceColor.clearUpdateRanges(); this.mesh.instanceColor.addUpdateRange(0, n * 3); this.mesh.instanceColor.needsUpdate = true;
      const a = this.mesh.geometry.attributes; a.ilit.clearUpdateRanges(); a.ilit.addUpdateRange(0, n * 4); a.ilit.needsUpdate = true; a.ifade.clearUpdateRanges(); a.ifade.addUpdateRange(0, n); a.ifade.needsUpdate = true;
    }
  }

  // ---------- light: motes hanging in the sun shafts through canopy gaps ----------
  shaftMote(env) {
    const g = this.game, w = g.world, fx = g.ambientFx, cam = g.camera.position; if (!fx?.add) return;
    const X = Math.floor(cam.x + rr(-14, 14)), Z = Math.floor(cam.z + rr(-14, 14)), t = w.top ? w.top(X, Z, Math.floor(cam.y) + 32) : -1;
    if (t < 0 || this.leaf.has(w.get(X, t, Z)) || Math.abs(t - cam.y) > 12) return;   // a sunlit floor ...
    let crown = -1; for (const [a, b] of [[2, 0], [-2, 0], [0, 2], [0, -2]]) { const t2 = w.top(X + a, Z + b, Math.floor(cam.y) + 32); if (t2 > t + 3 && this.leaf.has(w.get(X + a, t2, Z + b))) { crown = t2; break; } }
    if (crown < 0) return;   // ... in a gap between crowns: a shaft
    const c = fx._c ? fx._c.setHex(0xfff0c0).multiplyScalar(1.3).clone() : new THREE.Color(0xfff0c0);
    fx.add(X + R(), rr(t + 1.5, crown), Z + R(), (R() - 0.5) * 0.004, (R() - 0.5) * 0.003, (R() - 0.5) * 0.004, c, rr(5, 9), 0.04, 0, 2, { spr: SPR.MOTE, frames: MOTE_FRAMES });
  }

  // ---------- sound (through the engine's voices: positioned, budgeted, occluded) ----------
  sounds(dt, env, night, menace) {
    const A = this.game.audio; if (!A?.ctx) return;
    const cam = this.game.camera.position, yaw = this.game.player?.yaw || 0;
    // footsteps in the leaves behind you that stop when you stop (then a twig snaps)
    const S = this.stalk;
    if (S.on > 0) {
      S.on -= dt;
      if (this.pspeed > 1.2) {
        S.pending = 1;
        if ((S.step -= dt) <= 0) { S.step = rr(0.42, 0.62); const d = rr(8, 12), a = yaw + S.side * rr(0.3, 0.7); this.rustle({ x: cam.x + Math.sin(a) * d, y: cam.y - 1, z: cam.z + Math.cos(a) * d }, 0.05 + menace * 0.02, 0.18, true); }
      } else if (S.pending && this.still > 0.5) { S.pending = 0; S.snapAt = this.t + rr(2, 4); }
      if (S.snapAt && this.t > S.snapAt && this.still > 1.5) { S.snapAt = 0; const d = rr(7, 11), a = yaw + S.side * 0.5; if (R() < 0.6) this.twig({ x: cam.x + Math.sin(a) * d, y: cam.y - 1, z: cam.z + Math.cos(a) * d }, 0.16); }
    } else if ((S.t -= dt) <= 0) {
      S.t = rr(50, 140) / (0.4 + menace);
      if (menace > 0.25 && this.canopy > 0.3) { S.on = rr(18, 40); S.side = R() < 0.5 ? 1 : -1; S.step = 1; }
    }
    // wolves howling far off at night in woods and taiga (more often further out)
    if (night && this.forest > 0.2 && (this.howlT -= dt) <= 0) {
      this.howlT = rr(50, 140) / (0.5 + Math.min(1.5, this.danger));
      const a = R() * 6.2832, d = rr(70, 110), n = R() < 0.5 ? 1 : 2 + ((R() * 2) | 0);
      for (let i = 0; i < n; i++) this.howl({ x: cam.x + Math.cos(a + i * 0.25) * d, y: cam.y + 6, z: cam.z + Math.sin(a + i * 0.25) * d }, i * rr(0.6, 1.4), rr(0.88, 1.15));
    }
  }
  v(pos, maxD, vol) { const A = this.game.audio; if (!A?.ctx) return null; try { return A.voice(0, pos ? { x: pos.x ?? pos[0], y: pos.y ?? pos[1], z: pos.z ?? pos[2] } : null, maxD, vol, 'amb'); } catch (e) { return null; } }
  rustle(p, vol = 0.06, dur = 0.25, step) {
    const A = this.game.audio, v = this.v(p, 36, vol); if (!v) return;
    A.noise(v, v.t, { type: 'bandpass', f: rr(1800, 3200), q: 0.7, dur, att: 0.04, buf: 'pink', g: 0.5, grains: step ? 3 : 5, gap: 0.035 });
    if (step) A.noise(v, v.t, { type: 'lowpass', f: 220, q: 0.7, dur: 0.12, att: 0.01, g: 0.35 });
    A.done(v);
  }
  twig(p, vol = 0.12) {
    const A = this.game.audio, v = this.v(p, 40, vol); if (!v) return;
    A.noise(v, v.t, { type: 'bandpass', f: rr(2200, 3600), q: 3, dur: 0.05, att: 0.002, g: 0.9 });
    A.noise(v, v.t + 0.03, { type: 'bandpass', f: rr(900, 1500), q: 2, dur: 0.07, att: 0.002, g: 0.5 }); A.done(v);
  }
  hoot(p) {
    const A = this.game.audio, v = this.v(p, 60, 0.26); if (!v) return; const f = rr(350, 400);
    A.seq(v, v.t, { w: 'sine', g: 0.28, notes: [[0, f, f * 0.93, 0.38, 0.8], [0.85, f * 1.02, f * 0.96, 0.18, 0.6], [1.1, f * 1.02, f * 0.96, 0.18, 0.6], [1.36, f, f * 0.9, 0.45, 0.75]] }); A.done(v);
  }
  howl(p, delay = 0, k = 1) {
    const A = this.game.audio, v = this.v(p, 160, 0.16); if (!v) return; const f = rr(380, 450) * k, t = v.t + delay;
    A.seq(v, t, { w: 'sine', g: 0.2, vib: [5, 8], notes: [[0, f * 0.7, f, 0.7, 0.6], [0.7, f, f * 1.08, 1.4, 0.8], [2.1, f * 1.08, f * 0.72, 1.3, 0.55]] });
    A.noise(v, t, { type: 'bandpass', f: f * 2, q: 4, dur: 3.2, att: 0.6, g: 0.05, hold: true }); A.done(v);
  }
  growl(p) { const A = this.game.audio, v = this.v(p, 30, 0.14); if (!v) return; A.noise(v, v.t, { type: 'lowpass', f: 260, to: 140, q: 2, dur: 1.1, att: 0.25, buf: 'pink', am: [rr(18, 26), 0.7], g: 0.8, hold: true }); A.done(v); }
  snort(p) { const A = this.game.audio, v = this.v(p, 48, 0.12); if (!v) return; A.noise(v, v.t, { type: 'bandpass', f: 700, to: 400, q: 1.2, dur: 0.22, att: 0.01, buf: 'pink', g: 0.6 }); A.done(v); }
  chitter(p) { const A = this.game.audio, v = this.v(p, 28, 0.08); if (!v) return; const f = rr(2600, 3400), notes = []; for (let k = 0; k < 6; k++) notes.push([k * 0.06, f, f * 0.8, 0.035, 0.7]); A.seq(v, v.t, { w: 'square', g: 0.06, notes }); A.done(v); }
  yip(p) { const A = this.game.audio, v = this.v(p, 50, 0.12); if (!v) return; const f = rr(900, 1200); A.seq(v, v.t, { w: 'sawtooth', g: 0.08, notes: [[0, f, f * 1.4, 0.12, 0.7], [0.25, f * 1.1, f * 1.5, 0.1, 0.6]], form: [1500, 3] }); A.done(v); }
  croak(p) { const A = this.game.audio, v = this.v(p, 30, 0.18); if (!v) return; const f = rr(110, 160), n = 2 + ((R() * 3) | 0), notes = []; for (let k = 0; k < n; k++) notes.push([k * 0.16, f, f * 0.85, 0.09, 0.8]); A.seq(v, v.t, { w: 'sawtooth', g: 0.28, notes, form: [rr(550, 800), 4] }); A.done(v); }
  plop(p) { const A = this.game.audio, v = this.v(p, 24, 0.12); if (!v) return; A.noise(v, v.t, { type: 'bandpass', f: 900, to: 300, q: 3, dur: 0.12, att: 0.005, g: 0.7 }); A.done(v); }
}
const day0 = (g) => g.daylight ?? 1;
