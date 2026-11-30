// Ambient creatures (Leif: "animal-animated particles, rare, meaningful, more in the distance to set the vibe"):
// tiny animated pixel sprites, simulated on the CPU (a few dozen at most), drawn as one instanced draw of
// camera-facing quads whose pixel shapes and 2-frame wing beats come from the fragment shader.
//   butterflies  by day near flowers, fluttery paths, 2-frame wings, biome colours (6-30 blocks)
//   birds, bats  boids flocks of every size, species by biome / time / weather: src/birds.js (this.birds)
//   fish         jumping out of lakes and the sea in an arc with a splash (10-45 blocks)
//   fireflies    blinking over grass and water at dusk / night (6-25 blocks)
// None spawns within MIN_D blocks of the eye; each has a source (flowers, sky, caves, water, grass).
import * as THREE from '../vendor/three.module.js';
import { BLOCKS } from './blocks.js';
import { TONE_GLSL, lightRGBAt } from './sky.js';
import { Birds } from './birds.js';
import { ForestLife } from './forestlife.js';   // the living forest: voxel wildlife and the woods' menace (one instanced draw)

export const KIND = { butterfly: 0, bird: 1, bat: 2, fish: 3, firefly: 4 };
const MAX = 160, MIN_D = 4;
const V = `
attribute vec4 cpos;   // x, y, z, size
attribute vec4 cinf;   // kind, phase, colour index, heading (radians)
attribute vec4 clit;   // the light field at the creature (rgb radiance)
uniform float time;
varying vec2 vQ; varying float vKind, vPhase, vCol, vFade; varying vec3 vLit;
void main(){
  vec3 c = cpos.xyz; vLit = clit.rgb; float sz = cpos.w;
  vec2 toCam = cameraPosition.xz - c.xz; float dist = length(cameraPosition - c);
  vec3 right = normalize(vec3(-toCam.y, 0.0, toCam.x) + 1e-5);
  vec3 w = c + right * position.x * sz + vec3(0.0, position.y * sz, 0.0);
  vQ = position.xy + 0.5; vKind = cinf.x; vPhase = cinf.y; vCol = cinf.z;
  vFade = smoothstep(${MIN_D}.0, ${MIN_D + 2}.0, dist);
  gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
}`;
const F = `
uniform float time; uniform vec3 skyLight, keyRad, keyDir, ambient;
varying vec2 vQ; varying float vKind, vPhase, vCol, vFade; varying vec3 vLit;
${TONE_GLSL}
vec3 pal(float k, float i){
  if (k < 0.5) return i < 0.5 ? vec3(0.95, 0.55, 0.12) : i < 1.5 ? vec3(0.98, 0.88, 0.3) : i < 2.5 ? vec3(0.95, 0.95, 0.9) : i < 3.5 ? vec3(0.3, 0.5, 0.95) : vec3(0.9, 0.35, 0.55);
  if (k < 1.5) return vec3(0.12, 0.12, 0.14);
  if (k < 2.5) return vec3(0.06, 0.05, 0.07);
  if (k < 3.5) return i < 0.5 ? vec3(0.75, 0.78, 0.82) : vec3(0.85, 0.5, 0.25);
  return vec3(1.6, 2.4, 0.5);
}
void main(){
  if (vFade < 0.01) discard;
  // 8 x 8 pixel sprites; wings beat in 2 frames
  vec2 p = floor(vQ * 8.0); float fr = step(0.5, fract(time * (vKind < 0.5 ? 6.0 : vKind < 1.5 ? 3.0 : 9.0) + vPhase));
  float on = 0.0;
  if (vKind < 0.5) {            // butterfly: body column, wings out (frame 0) or folded up (frame 1)
    on = (p.x == 3.0 || p.x == 4.0) && p.y >= 2.0 && p.y <= 5.0 ? 1.0 : 0.0;
    if (fr < 0.5) on = max(on, (p.y >= 2.0 && p.y <= 6.0 && (p.x <= 2.0 || p.x >= 5.0) && p.x >= 0.0 && abs(p.y - 4.0) <= 2.0 - abs(p.x - 3.5) * 0.25) ? 1.0 : 0.0);
    else on = max(on, ((p.x == 2.0 || p.x == 5.0) && p.y >= 4.0 && p.y <= 7.0) ? 1.0 : 0.0);
  } else if (vKind < 2.5) {     // bird / bat: a V that flaps (frame 0 wings up, frame 1 down)
    float y0 = fr < 0.5 ? 5.0 : 3.0;
    on = (p.y == (vKind < 1.5 ? 4.0 : 4.0) && p.x >= 3.0 && p.x <= 4.0) ? 1.0 : 0.0;
    float d = abs(p.x - 3.5) - 0.5, wy = mix(4.0, y0, clamp(d / 3.0, 0.0, 1.0));
    on = max(on, (d >= 0.0 && d <= 3.0 && abs(p.y - floor(wy + 0.5)) < 0.5) ? 1.0 : 0.0);
  } else if (vKind < 3.5) {     // fish: a little body with a tail
    on = (p.y >= 3.0 && p.y <= 4.0 && p.x >= 1.0 && p.x <= 6.0) || (p.x == 0.0 && (p.y == 2.0 || p.y == 5.0)) ? 1.0 : 0.0;
  } else {                      // firefly: a glowing pixel that blinks
    on = (p.x >= 3.0 && p.x <= 4.0 && p.y >= 3.0 && p.y <= 4.0) ? step(0.55, fract(time * 0.7 + vPhase)) : 0.0;
  }
  if (on < 0.5) discard;
  if (fract(sin(dot(floor(gl_FragCoord.xy), vec2(12.9898, 78.233))) * 43758.5453) > vFade) discard;
  vec3 c = pal(vKind, vCol);
  vec3 light = vKind > 3.5 ? vec3(1.0) : vLit;   // fireflies glow; the rest take the light where they are
  gl_FragColor = vec4(ewOut(c * light), 1.0);
}`;

export class Creatures {
  constructor(game) {
    this.game = game; this.list = []; this.t = 0; this.spawnT = 0;
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
    this.data = new Float32Array(MAX * 12); this._lc = [0, 0, 0];
    this.ib = new THREE.InstancedInterleavedBuffer(this.data, 12); this.ib.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('cpos', new THREE.InterleavedBufferAttribute(this.ib, 4, 0)); g.setAttribute('cinf', new THREE.InterleavedBufferAttribute(this.ib, 4, 4)); g.setAttribute('clit', new THREE.InterleavedBufferAttribute(this.ib, 4, 8));
    g.instanceCount = 0; this.geo = g;
    const wu = game.world.uniforms;
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: { time: wu.time, skyLight: wu.skyLight, keyRad: wu.keyRad, keyDir: wu.keyDir, ambient: wu.ambient, exposure: wu.exposure, toneInline: wu.toneInline }, vertexShader: V, fragmentShader: F, side: THREE.DoubleSide }));
    this.mesh.frustumCulled = false; this.mesh.name = 'creatures'; game.scene.add(this.mesh);
    this.flowers = new Set(); for (const d of BLOCKS) if (d && d.shape === 'cross' && /flower|daisy|bell|poppy|tulip|rose|lily|orchid|lavender|sunflower/.test(d.name)) this.flowers.add(d.id);
    this.grass = new Set(); for (const d of BLOCKS) if (d && d.shape === 'cube' && /^(grass|meadow_grass|lush_grass)$/.test(d.name)) this.grass.add(d.id);
    try { this.birds = new Birds(game, this.mesh); } catch (e) { console.warn('birds', e); this.birds = null; }
    try { this.forest = new ForestLife(game); } catch (e) { console.warn('forestlife', e); this.forest = null; }
  }
  update(dt, env) {
    const g = this.game, w = g.world, cam = g.camera.position, rnd = Math.random;
    this.t += dt;
    let tq = performance.now();
    if (this.birds) this.birds.update(dt, { ...env, rain: g.sky?.localRain ?? (g.sky?.weather?.rain || 0) });
    { const t = performance.now(); g.budget?.rec('fx.birds', t - tq, true); tq = t; }   // (sub-entries of the frame's ambient work, ambientfx.js)
    if (this.forest) try { this.forest.update(dt, { ...env, rain: g.sky?.localRain ?? (g.sky?.weather?.rain || 0) }); } catch (e) { if (!this._fErr) { this._fErr = true; console.error('forestlife', e); } }
    { const t = performance.now(); g.budget?.rec('fx.forest', t - tq, true); tq = t; }
    // spawn a little now and then, each kind only where it belongs; few, mostly far
    if ((this.spawnT -= dt) <= 0 && this.list.length < MAX * Math.min(1, env.R)) {
      this.spawnT = 0.5;
      const top = (x, z) => (w.top ? w.top(Math.floor(x), Math.floor(z), Math.floor(cam.y) + 40) : -1e9);
      const ring = (a, b) => { const r = a + rnd() * (b - a), t = rnd() * 6.283; return [cam.x + Math.cos(t) * r, cam.z + Math.sin(t) * r]; };
      if (w.dim === 0 && env.day > 0.6 && !env.cold && rnd() < 0.7) {   // butterflies: at a flower or over grass 5-30 blocks away (Leif 2026-11-28: more of them)
        const [x, z] = ring(5, 30), y = top(x, z), cap = g.mobile ? 8 : 18;
        if (y > -1e8 && this.count(0) < cap) {
          const above = w.get(Math.floor(x), y + 1, Math.floor(z)), ground = w.get(Math.floor(x), y, Math.floor(z));
          if (this.flowers.has(above) || (this.grass.has(ground) && rnd() < 0.5)) this.push(0, x, y + 1.3 + rnd() * 0.6, z, 0.3 + rnd() * 0.06, (rnd() * 5) | 0, { home: [x, y + 1.5, z], life: 25 + rnd() * 15, drift: rnd() * 6.283 });
        }
      }
      if (false) {   // birds and bats are flocks now (src/birds.js: boids in a worker); the old sprite flocks stay as a fallback   // a flock crossing the sky far off
        const [x, z] = ring(40, 90), y = Math.max(cam.y + 18, (top(x, z) > -1e8 ? top(x, z) : cam.y) + 25 + rnd() * 25), hd = rnd() * 6.283, dusk = env.day < 0.7;
        const n = dusk ? 18 + ((rnd() * 14) | 0) : 5 + ((rnd() * 5) | 0);
        for (let i = 0; i < n; i++) {
          const side = i % 2 ? 1 : -1, row = Math.ceil(i / 2);   // V formation (by day) or a loose murmuration (dusk)
          const ox = dusk ? (rnd() - 0.5) * 8 : -Math.cos(hd) * row * 1.6 - Math.sin(hd) * side * row * 1.2, oz = dusk ? (rnd() - 0.5) * 8 : -Math.sin(hd) * row * 1.6 + Math.cos(hd) * side * row * 1.2;
          this.push(1, x + ox, y + (dusk ? (rnd() - 0.5) * 4 : 0), z + oz, 0.7, 0, { vel: [Math.cos(hd) * 6, 0, Math.sin(hd) * 6], life: 40, flock: dusk });
        }
      }
      if (!this.birds && env.day < 0.4 && rnd() < 0.3 && this.count(2) < 8) {   // bats: from a dark opening (no sky above) near you
        const [x, z] = ring(12, 40), y = Math.floor(cam.y + (rnd() - 0.5) * 12);
        if (w.skyExposed && !w.skyExposed(x, y, z) && w.get(Math.floor(x), y, Math.floor(z)) === 0) this.push(2, x, y, z, 0.45, 0, { home: [x, y, z], life: 20 });
      }
      if (w.dim === 0 && rnd() < 0.12) {   // a fish jumps out of water 10-45 blocks away
        const [x, z] = ring(10, 45), y = top(x, z), id = y > -1e8 ? w.get(Math.floor(x), y, Math.floor(z)) : 0;
        if (BLOCKS[id]?.liquid && /water/.test(BLOCKS[id].name)) this.push(3, x, y + 0.9, z, 0.35, rnd() < 0.7 ? 0 : 1, { vel: [(rnd() - 0.5) * 2, 5 + rnd() * 2, (rnd() - 0.5) * 2], life: 1.2, water: y + 0.9 });
      }
      if (w.dim === 0 && env.day < 0.5 && !env.cold && rnd() < 0.6 && this.count(4) < 30) {   // fireflies over grass / water at dusk
        const [x, z] = ring(6, 25), y = top(x, z);
        if (y > -1e8) this.push(4, x, y + 1.2 + rnd() * 1.5, z, 0.12, 0, { home: [x, y + 1.6, z], life: 12 });
      }
    }
    // move
    const out = this.data; let n = 0;
    this.list = this.list.filter((c) => {
      c.age += dt; if (c.age > c.life) return false;
      const ph = c.phase * 6.283 + this.t;
      if (c.kind === 0) {   // fluttery loops round a home that itself wanders slowly over the meadow
        if (c.drift !== undefined) { c.drift += (Math.random() - 0.5) * dt * 1.5; c.home[0] += Math.cos(c.drift) * dt * 0.5; c.home[2] += Math.sin(c.drift) * dt * 0.5; }
        c.p[0] = c.home[0] + Math.sin(ph * 0.7) * 2.2 + Math.sin(ph * 2.3) * 0.4; c.p[1] = c.home[1] + Math.sin(ph * 1.9) * 0.6 + Math.abs(Math.sin(ph * 5)) * 0.2; c.p[2] = c.home[2] + Math.cos(ph * 0.6) * 2.2;
      }
      else if (c.kind === 1) { const v = c.vel; c.p[0] += v[0] * dt; c.p[2] += v[2] * dt; if (c.flock) { c.p[0] += Math.sin(ph * 0.8) * dt * 3; c.p[1] += Math.sin(ph * 1.3) * dt * 2; c.p[2] += Math.cos(ph * 0.7) * dt * 3; } }
      else if (c.kind === 2) { c.p[0] = c.home[0] + Math.sin(ph * 1.7) * 5 + Math.sin(ph * 6.1) * 0.6; c.p[1] = c.home[1] + Math.sin(ph * 2.9) * 1.5; c.p[2] = c.home[2] + Math.cos(ph * 1.3) * 5; }
      else if (c.kind === 3) { c.vel[1] -= 14 * dt; c.p[0] += c.vel[0] * dt; c.p[1] += c.vel[1] * dt; c.p[2] += c.vel[2] * dt; if (c.p[1] < c.water && c.vel[1] < 0) { g.particles?.burst?.(c.p[0], c.water, c.p[2], 0xb8d4f0, 6, 0.1); return false; } }
      else { c.p[0] = c.home[0] + Math.sin(ph * 0.4) * 1.5; c.p[1] = c.home[1] + Math.sin(ph * 0.9) * 0.5; c.p[2] = c.home[2] + Math.cos(ph * 0.5) * 1.5; }
      const dx = c.p[0] - cam.x, dy = c.p[1] - cam.y, dz = c.p[2] - cam.z;
      if (dx * dx + dy * dy + dz * dz > 120 * 120) return false;
      if (n < MAX) { const L = lightRGBAt(w, c.p[0], c.p[1], c.p[2], this._lc); out.set([c.p[0], c.p[1], c.p[2], c.size, c.kind, c.phase, c.col, 0, L[0], L[1], L[2], 0], n * 12); n++; }
      return true;
    });
    this.geo.instanceCount = n; this.ib.clearUpdateRanges(); this.ib.addUpdateRange(0, n * 12); this.ib.needsUpdate = true;
  }
  count(kind) { let n = 0; for (const c of this.list) if (c.kind === kind) n++; return n; }
  push(kind, x, y, z, size, col, o) {
    const cam = this.game.camera.position;
    if ((x - cam.x) ** 2 + (y - cam.y) ** 2 + (z - cam.z) ** 2 < MIN_D * MIN_D) return;
    this.list.push(Object.assign({ kind, p: [x, y, z], size, col, phase: Math.random(), age: 0, life: 20 }, o));
  }
}
