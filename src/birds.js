// Bird flocks: hundreds, sometimes thousands of birds (Leif 2026-11-29), simulated as boids on the GPU (src/gpuflock.js:
// tens of thousands, nothing read back) or, without float render targets, in a worker (src/flocksim.js), and drawn in one instanced draw. Owned by src/creatures.js (its mesh is a child of the
// creatures mesh, so it shows and hides with it).
//   ecology (here, every 2 s): which flocks appear where, by biome, time of day, weather and the place's mood
//     starlings   murmurations of 300-1000 (rarely 1500-3000) swirling at dusk over open land and water, a hawk
//                 sometimes hunting them; small feeding flocks by day
//     geese       V formations of 7-25 high up, crossing the map
//     crows       loose groups of 3-14 perching on trees and roofs, by day
//     songbirds   3-12 flitting between the trees near you, more at dawn
//     gulls       soaring circles over the coast        swifts  fast parties high up on warm days
//     bats        from dark openings at night, rarely a stream of hundreds at dusk
//     ravens      circling over evil places (blight, war, a dark aura)
//   the worker gets a height grid (64 x 64 cells, 4 blocks each: terrain or water surface, from worldgen columns,
//   built a few hundred cells a frame) and the perches (leaf and roof tops found with world.top) per flock
//   rain over ~0.5 sends songbirds and crows to their perches and the rest away; no new flocks but gulls
//   phone: a fifth of the birds (cap 700, murmurations ~160-400, rarely up to 700), the same look
// Draw: an 8-float instance per bird (position, species + wing phase, velocity, flock slot + perched); the vertex
// shader extrapolates position by velocity since the snapshot, shapes the species (wing length, chord, neck, tail),
// flaps / glides / folds the wings by the sim's gait and phase, rolls it into its turns, pitches a landing flare, keeps every bird at least ~2 px across so far flocks read as specks, and lights
// it with its flock's light (one lightRGBAt per flock, not per bird).
import * as THREE from '../vendor/three.module.js';
import { BLOCKS } from './blocks.js';
import { TONE_GLSL, lightRGBAt } from './sky.js';
import { startFlockSim, SP, FRAME, SLOTS } from './flocksim.js';
import { FlockSounds } from './audio/flocks.js';
import { GpuFlocks } from './gpuflock.js';

const GN = 64, GSTEP = 4;
const V = `
attribute vec4 bA;   // x, y, z, species + phase * 0.99
attribute vec4 bB;   // vx, vy, vz, slot + 32 * state
attribute float part;   // 0 body / head, 1 wing (inner box), 2 wing (outer box), 3 tail
attribute float shade;  // per face: 1 top, 0.8 sides, 0.7 ends, 0.55 belly
uniform float time, simAge, pxK, fadeA, fadeB;
uniform vec3 flockLit[${SLOTS}];
varying vec3 vCol; varying float vFade;
// per species: size (wingspan, blocks), flap Hz, flap amplitude (rad), glide share
vec4 fly(float s){
  if (s < 0.5) return vec4(0.55, 6.0, 0.75, 0.3);    // starling
  if (s < 1.5) return vec4(1.7, 2.6, 0.5, 0.0);      // goose
  if (s < 2.5) return vec4(1.0, 3.2, 0.6, 0.2);      // crow
  if (s < 3.5) return vec4(0.38, 11.0, 0.95, 0.5);   // songbird (bounding flight)
  if (s < 4.5) return vec4(1.35, 2.2, 0.35, 0.75);   // gull
  if (s < 5.5) return vec4(0.6, 9.0, 0.5, 0.55);     // swift
  if (s < 6.5) return vec4(0.5, 9.5, 0.95, 0.0);     // bat
  if (s < 7.5) return vec4(1.3, 2.4, 0.5, 0.65);     // raven
  return vec4(1.2, 3.0, 0.45, 0.8);                  // hawk
}
// per species: wing length, wing chord, body length (neck), tail (length; < 0: none)
vec4 shape(float s){
  if (s < 0.5) return vec4(0.95, 1.0, 1.0, 0.7);
  if (s < 1.5) return vec4(0.95, 0.9, 1.6, 0.6);
  if (s < 2.5) return vec4(1.0, 1.2, 1.0, 1.0);
  if (s < 3.5) return vec4(0.85, 1.1, 1.1, 1.1);
  if (s < 4.5) return vec4(1.15, 0.8, 0.9, 0.7);
  if (s < 5.5) return vec4(1.3, 0.6, 0.8, 1.3);
  if (s < 6.5) return vec4(0.95, 1.6, 0.7, -1.0);
  if (s < 7.5) return vec4(1.05, 1.15, 1.1, 1.2);
  return vec4(1.0, 1.2, 1.0, 1.0);
}
vec3 bodyCol(float s){
  if (s < 0.5) return vec3(0.07, 0.07, 0.09);
  if (s < 1.5) return vec3(0.38, 0.33, 0.27);
  if (s < 2.5) return vec3(0.04, 0.04, 0.05);
  if (s < 3.5) return vec3(0.52, 0.36, 0.22);
  if (s < 4.5) return vec3(0.9, 0.9, 0.88);
  if (s < 5.5) return vec3(0.15, 0.13, 0.12);
  if (s < 6.5) return vec3(0.1, 0.08, 0.07);
  if (s < 7.5) return vec3(0.025, 0.025, 0.03);
  return vec3(0.45, 0.31, 0.19);
}
vec3 wingCol(float s){
  if (s < 1.5 && s > 0.5) return vec3(0.3, 0.27, 0.23);
  if (s < 3.5 && s > 2.5) return vec3(0.4, 0.3, 0.2);
  if (s < 4.5 && s > 3.5) return vec3(0.6, 0.63, 0.67);
  if (s > 7.5) return vec3(0.36, 0.25, 0.16);
  return bodyCol(s);
}
void main(){
  // bB.w packs slot, perched, gait (0 flap, 1 glide, 2 wings shut, 3 landing flare), bank, effort (flocksim FRAME_W)
  float s = floor(bA.w), ph = fract(bA.w) / 0.99, slot = mod(bB.w, 32.0), perched = mod(floor(bB.w / 32.0), 2.0);
  float gait = mod(floor(bB.w / 64.0), 4.0), bank = (mod(floor(bB.w / 256.0), 64.0) / 63.0 * 2.0 - 1.0) * 1.3, eff = 0.5 + floor(bB.w / 16384.0) / 15.0;
  float flap = step(gait, 0.5), shut = step(1.5, gait) * step(gait, 2.5), flare = step(2.5, gait);
  vec4 F = fly(s), S = shape(s);
  vec3 vel = bB.xyz;
  vec3 c = bA.xyz + vel * simAge * (1.0 - perched);
  // voxels: a box body, a head box (the neck stretches it forward), a tail box, two wings of two boxes each
  vec3 P = position; float side = sign(P.x), fold = 1.0 - 0.75 * max(perched, shut);
  if (part > 0.5 && part < 2.5) { P.x = side * (0.06 + (abs(P.x) - 0.06) * S.x * fold); P.z *= S.y; }
  else if (part > 2.5) { P.z = -0.2 - (-P.z - 0.2) * max(S.w, 0.0); P *= step(0.0, S.w); }
  else if (P.z > 0.2) P.z = 0.2 + (P.z - 0.2) * S.z * 1.6;
  // wings beat through four held poses (up, level, down, level) at the bird's own phase (the sim runs it: species
  // rate x own speed x effort), carried on between snapshots; a glide holds them out (soarers in a shallow V),
  // a bounding songbird shuts them, a landing bird holds them high and back-beats; perched: folded
  float pose = floor(fract(ph + simAge * F.y * eff * flap) * 4.0);
  float a = F.z * (pose < 0.5 ? 1.0 : pose > 1.5 && pose < 2.5 ? -0.75 : 0.15);
  if (gait > 0.5 && gait < 1.5) a = s > 6.5 || (s > 3.5 && s < 4.5) ? 0.16 : s > 4.5 && s < 5.5 ? -0.04 : 0.06;
  if (shut > 0.5) a = 0.0;
  if (flare > 0.5) a = F.z * (pose < 1.5 ? 1.15 : 0.55);
  a *= 1.0 - perched;
  if (part > 0.5 && part < 2.5) {   // rigid: the inner box turns at the shoulder, the outer box a further step at the elbow
    float rm = 0.06 + 0.22 * S.x * fold;
    vec2 q = vec2(abs(P.x) - 0.06, P.y), cs = vec2(cos(a), sin(a));
    vec2 r;
    if (part < 1.5) r = vec2(q.x * cs.x - q.y * cs.y, q.x * cs.y + q.y * cs.x);
    else { float a2 = a * 1.5; vec2 c2 = vec2(cos(a2), sin(a2)), e = vec2(rm - 0.06, 0.0), qe = q - e; r = vec2(e.x * cs.x, e.x * cs.y) + vec2(qe.x * c2.x - qe.y * c2.y, qe.x * c2.y + qe.y * c2.x); }
    P = vec3(side * (0.06 + r.x), r.y, P.z);
  }
  // orientation from velocity (perched birds keep the heading they landed with)
  vec3 f = normalize(vel + vec3(0.0, 0.0, 1e-6));
  if (perched > 0.5) f = normalize(vec3(vel.x, 0.0, vel.z) + vec3(0.0, 0.0, 1e-9));
  vec3 rt = normalize(vec3(-f.z, 0.0, f.x) + vec3(1e-6, 0.0, 0.0)), up = cross(rt, f);
  // a landing flare pitches the body up; every flying bird rolls into its turn (bank from the sim)
  if (flare > 0.5) { vec3 f2 = normalize(f * 0.5 + up * 0.85); up = normalize(cross(rt, f2)); f = f2; }
  float cb = cos(bank * (1.0 - perched)), sb = sin(bank * (1.0 - perched));
  vec3 rt2 = rt * cb - up * sb; up = up * cb + rt * sb; rt = rt2;
  float dist = length(cameraPosition - c);
  float sc = max(F.x, 2.2 * pxK * dist);   // never smaller than ~2 px across
  vec3 w = c + (rt * P.x + up * P.y + f * P.z) * sc + vec3(0.0, perched * 0.12 * sc, 0.0);
  vec3 lit = flockLit[int(slot + 0.5)];
  vCol = (part > 0.5 && part < 2.5 ? wingCol(s) : bodyCol(s)) * lit * shade;   // flat steps: top, sides, ends, belly
  vFade = 1.0 - smoothstep(fadeA, fadeB, dist);
  gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
}`;
const F = `
varying vec3 vCol; varying float vFade;
${TONE_GLSL}
void main(){
  if (vFade < 0.999 && fract(sin(dot(floor(gl_FragCoord.xy), vec2(12.9898, 78.233))) * 43758.5453) > vFade) discard;
  gl_FragColor = vec4(ewOut(vCol), 1.0);
}`;

// the bird in voxels (Leif 2026-11-29: "all rendering needs to be pixelated and look voxel; the birds"): boxes with
// one flat shade per face, so a bird is a few hard-edged blocks, readable as a 2-4 px speck far off
function birdGeometry() {
  const pos = [], part = [], shade = [], index = [];   // indexed: 4 vertices a face, not 6 (a third fewer vertex runs per bird)
  const box = (x0, x1, y0, y1, z0, z1, p) => {
    const F = [   // [shade, 4 corners]
      [1, [x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]], [0.55, [x0, y0, z1], [x1, y0, z1], [x1, y0, z0], [x0, y0, z0]],
      [0.8, [x1, y0, z0], [x1, y0, z1], [x1, y1, z1], [x1, y1, z0]], [0.8, [x0, y0, z1], [x0, y0, z0], [x0, y1, z0], [x0, y1, z1]],
      [0.7, [x0, y0, z1], [x0, y1, z1], [x1, y1, z1], [x1, y0, z1]], [0.7, [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [x0, y0, z0]],
    ];
    for (const [sh, a, b, c, d] of F) { const o = pos.length / 3; for (const v of [a, b, c, d]) { pos.push(...v); part.push(p); shade.push(sh); } index.push(o, o + 1, o + 2, o, o + 2, o + 3); }
  };
  box(-0.06, 0.06, -0.05, 0.05, -0.2, 0.2, 0);      // body
  box(-0.045, 0.045, -0.03, 0.07, 0.2, 0.3, 0);     // head
  box(-0.07, 0.07, -0.02, 0.02, -0.38, -0.2, 3);    // tail
  for (const s of [1, -1]) {
    const lo = (a, b) => (s > 0 ? [a, b] : [-b, -a]);
    box(...lo(0.06, 0.28), -0.02, 0.02, -0.08, 0.1, 1);    // inner wing
    box(...lo(0.28, 0.5), -0.02, 0.02, -0.08, 0.04, 2);    // outer wing
  }
  return { pos, part, shade, index };
}

export class Birds {
  constructor(game, parent) {
    this.game = game; this.mobile = !!game.mobile;
    this.MAX = this.mobile ? 700 : 3200;
    const qs = typeof location === 'object' ? new URLSearchParams(location.search) : null;
    const g = new THREE.InstancedBufferGeometry(), b = birdGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3)); g.setAttribute('part', new THREE.Float32BufferAttribute(b.part, 1)); g.setAttribute('shade', new THREE.Float32BufferAttribute(b.shade, 1)); g.setIndex(b.index);
    this.inst = new Float32Array(this.MAX * FRAME);
    this.ib = new THREE.InstancedInterleavedBuffer(this.inst, FRAME); this.ib.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('bA', new THREE.InterleavedBufferAttribute(this.ib, 4, 0)); g.setAttribute('bB', new THREE.InterleavedBufferAttribute(this.ib, 4, 4));
    g.instanceCount = 0; this.geo = g;
    const wu = game.world.uniforms;
    this.lit = Array.from({ length: SLOTS }, () => new THREE.Vector3(1, 1, 1));
    this.u = { time: wu.time, exposure: wu.exposure, toneInline: wu.toneInline, simAge: { value: 0 }, pxK: { value: 0.001 }, fadeA: { value: 150 }, fadeB: { value: 230 }, flockLit: { value: this.lit } };
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: this.u, vertexShader: V, fragmentShader: F, side: THREE.DoubleSide }));
    this.mesh.frustumCulled = false; this.mesh.name = 'birds'; parent.add(this.mesh);
    this.flocks = []; this.spawnT = 3; this.busy = false; this.acc = 0; this.snapAt = 0; this.dim = 0;
    this.stats = { n: 0, flocks: 0, workerMs: 0, mainMs: 0, kind: '' };
    // the GPU sim (src/gpuflock.js) where float render targets exist: tens of thousands of birds, nothing read back;
    // else the worker (src/flocksim.js). ?birds=worker forces the worker.
    this.gpu = null;
    if (game.renderer && qs?.get('birds') !== 'worker' && GpuFlocks.capable(game.renderer)) {
      try {
        this.gpu = new GpuFlocks(game, parent, { max: this.mobile ? 8192 : 51200, V, F, geo: g, uniforms: { time: wu.time, exposure: wu.exposure, toneInline: wu.toneInline, pxK: this.u.pxK, fadeA: this.u.fadeA, fadeB: this.u.fadeB } });
        this.MAX = this.gpu.MAX; this.mesh.visible = false; this.stats.kind = 'gpu';
      } catch (e) { console.warn('gpu birds', e); this.gpu = null; }
    }
    if (!this.gpu) { this.spare = new ArrayBuffer(this.MAX * FRAME * 4); this.sim = startFlockSim((m) => this.onFrame(m), this.MAX); this.stats.kind = this.sim.kind; }
    this.sounds = new FlockSounds();
    this.grid = { cx: 1e9, cz: 1e9, h: null, next: null, row: 0, ox: 0, oz: 0 };
    const ids = (re) => { const s = new Set(); for (const d of BLOCKS) if (d && re.test(d.name || '')) s.add(d.id); return s; };
    this.leafIds = ids(/leaves|leaf/); this.roofIds = ids(/plank|stair|slab|thatch|roof|shingle|tile|log$|fence/); this.groundIds = ids(/^(grass|meadow_grass|lush_grass|dirt|coarse_dirt|podzol)$/);
    this._lc = [0, 0, 0];
  }
  onFrame(m) {
    if (m.t !== 'frame') return;
    const t0 = performance.now();
    const n = m.n | 0;
    if (n) this.inst.set(new Float32Array(m.buf, 0, n * FRAME));
    this.spare = m.buf; this.busy = false; this.snapAt = performance.now();
    this.geo.instanceCount = n; this.ib.clearUpdateRanges(); this.ib.addUpdateRange(0, n * FRAME); this.ib.needsUpdate = true;
    this.flocks = m.flocks; this.stats.n = n; this.stats.flocks = m.flocks.length; this.stats.workerMs = this.stats.workerMs * 0.9 + m.ms * 0.1;
    const w = this.game.world;
    for (const f of m.flocks) { const L = lightRGBAt(w, f[4], f[5], f[6], this._lc); this.lit[f[0]].set(L[0], L[1], L[2]); }
    this.stats.frameMs = (this.stats.frameMs || 0) * 0.9 + (performance.now() - t0) * 0.1;   // main-thread cost of taking a frame
  }
  count(sp) { if (this.gpu) return this.gpu.count(sp); let k = 0; for (const f of this.flocks) if (f[2] === sp) k++; return k; }
  birds() { if (this.gpu) return this.gpu.birds(); let k = 0; for (const f of this.flocks) k += f[3]; return k; }
  cap() { const s = this.game.settings?.particles; return Math.round(this.MAX * (s === 'minimal' ? 0.2 : s === 'some' ? 0.5 : 1)); }
  // the terrain (or water) surface + 1 at a column, for the height grids
  colH(x, z) {
    const gen = this.game.gen, w = this.game.world; let h = -1;
    try { const c = gen?.col?.(x, z); if (c) h = Math.max(c.h, c.water || 0); } catch (e) { /* worldgen not ready */ }
    if (h < 0 && w.top) h = w.top(x, z);
    return h < 0 ? this.game.camera.position.y - 20 : h + 1;
  }
  // the height grid: terrain (or water) surface per 4-block cell around the eye, refreshed as you travel
  gridTick(cam) {
    const G = this.grid, gen = this.game.gen, w = this.game.world;
    if (!G.next && (Math.abs(cam.x - G.cx) > 48 || Math.abs(cam.z - G.cz) > 48)) { G.next = new Float32Array(GN * GN); G.row = 0; G.nx = Math.floor(cam.x / GSTEP) * GSTEP - (GN / 2) * GSTEP; G.nz = Math.floor(cam.z / GSTEP) * GSTEP - (GN / 2) * GSTEP; G.ncx = cam.x; G.ncz = cam.z; }
    if (!G.next) return;
    const tEnd = performance.now() + 0.25, N = GN * GN;   // a time budget: worldgen columns not yet cached cost µs each
    for (let k = 0; G.row < N && (k < 2 || (k & 3) || performance.now() < tEnd) && k < 1024; k++, G.row++) {
      const i = G.row % GN, j = (G.row / GN) | 0, x = G.nx + i * GSTEP + 2, z = G.nz + j * GSTEP + 2;
      let h = -1;
      try { const c = gen?.col?.(x, z); if (c) h = Math.max(c.h, c.water || 0); } catch (e) { /* worldgen not ready */ }
      if (h < 0 && w.top) h = w.top(x, z);
      G.next[G.row] = h < 0 ? cam.y - 20 : h + 1;
    }
    if (G.row >= GN * GN) { G.h = G.next; G.next = null; G.ox = G.nx; G.oz = G.nz; G.cx = G.ncx; G.cz = G.ncz; this.sim.post({ t: 'grid', ox: G.ox, oz: G.oz, step: GSTEP, n: GN, h: G.h }); }
  }
  ground(x, z) { if (this.gpu) return this.gpu.ground(x, z) ?? this.game.camera.position.y - 10; const G = this.grid; if (!G.h) return this.game.camera.position.y - 10; const i = Math.floor((x - G.ox) / GSTEP), j = Math.floor((z - G.oz) / GSTEP); return i < 0 || j < 0 || i >= GN || j >= GN ? this.game.camera.position.y - 10 : G.h[i + j * GN]; }
  // leaf and roof tops (and for crows bare ground) within r of x, z
  perches(x, z, r, want, groundToo) {
    const w = this.game.world, cam = this.game.camera.position, out = [];
    if (!w.top) return out;
    for (let k = 0; k < want * 4 && out.length < want; k++) {
      const px = Math.floor(x + (Math.random() - 0.5) * 2 * r), pz = Math.floor(z + (Math.random() - 0.5) * 2 * r), y = w.top(px, pz, Math.floor(cam.y) + 50);
      if (y < 0) continue;
      const id = w.get(px, y, pz);
      if (this.leafIds.has(id) || this.roofIds.has(id) || (groundToo && this.groundIds.has(id))) out.push([px + 0.5, y + 1.02, pz + 0.5]);
    }
    return out;
  }
  spawnTick(env, cam) {
    const g = this.game, w = g.world, rnd = Math.random, t = g.time ?? 6000;
    const dusk = t > 10800 && t < 13800, night = t >= 13800 && t <= 22600, dawn = t > 22600 || t < 1800, day = !night;
    const rain = env.rain || 0, total = this.birds(), cap = this.cap(), room = cap - total, ph = this.mobile ? 0.2 : 1;
    if (room < 3) return;
    const ring = (a, b) => { const r = a + rnd() * (b - a), q = rnd() * 6.283; return [cam.x + Math.cos(q) * r, cam.z + Math.sin(q) * r]; };
    const colAt = (x, z) => { try { return g.gen?.column?.(Math.floor(x), Math.floor(z)) || null; } catch (e) { return null; } };
    const N = (a, b) => Math.max(1, Math.min(room, Math.round((a + rnd() * (b - a)))));
    const send = (f) => { if (f.n >= 1) { if (this.gpu) this.gpu.spawn(f); else this.sim.post({ t: 'spawn', f }); } };
    const [x, z] = ring(50, 130), c = colAt(x, z), bn = c?.biome || env.biome || '', gy = this.ground(x, z);
    const open = /plain|meadow|savanna|field|swamp|marsh|river|beach|steppe|shrub|moor|heath/.test(bn) || c?.lake || c?.river, wet = !!(c?.ocean || c?.lake || c?.river || /ocean|beach|river|swamp/.test(bn));
    const forest = /forest|taiga|jungle|rainforest|grove|wood/.test(bn), cold = env.cold, coast = c?.ocean || /ocean|beach|coast/.test(bn);
    if (rain > 0.5) { if (coast && rnd() < 0.2 && this.count(SP.gull) < 1) send({ sp: SP.gull, n: N(3, 8), x, y: gy + 14, z, mode: 'circle', swirl: 14 + rnd() * 12, life: 90 }); return; }
    // starlings: a murmuration at dusk over open land and water (rarely a huge one); small flocks by day
    if (dusk && (open || wet) && this.count(SP.starling) < (this.mobile ? 1 : 2) && rnd() < 0.45) {
      if (this.gpu) {   // GPU: murmurations of thousands, now and then 5,000-20,000 filling the sky, closer in (Leif 2026-11-29)
        const huge = rnd() < 0.22, k = this.MAX / 51200, n = N((huge ? 5000 : 800) * k, (huge ? 20000 : 4000) * k), [mx, mz] = ring(35, 90), my = this.ground(mx, mz), cb = Math.cbrt(n);
        send({ sp: SP.starling, n, x: mx, y: my + 22 + rnd() * 18 + cb * 0.6, z: mz, spread: 2.2 * cb + 6, mode: 'murmur', swirl: 18 + rnd() * 30 + cb * 0.8, life: 160 + rnd() * 180 });
        if (rnd() < 0.5 && this.count(SP.hawk) < 1) send({ sp: SP.hawk, n: 1, x: mx + 30, y: my + 45 + cb * 0.6, z: mz, mode: 'circle', swirl: 30, life: 140 });
        return;
      }
      const huge = rnd() < 0.12, n = N((huge ? 1500 : 300) * ph + (this.mobile ? 100 : 0), (huge ? 3000 : 1000) * ph + (this.mobile ? 200 : 0));
      send({ sp: SP.starling, n, x, y: gy + 22 + rnd() * 18, z, spread: 10 + n / 120, mode: 'murmur', swirl: 18 + rnd() * 30, life: 140 + rnd() * 160 });
      if (rnd() < 0.4 && this.count(SP.hawk) < 1) send({ sp: SP.hawk, n: 1, x: x + 30, y: gy + 45, z, mode: 'circle', swirl: 30, life: 120 });
      return;
    }
    if (day && !dusk && open && rnd() < 0.12 && this.count(SP.starling) < 2) { send({ sp: SP.starling, n: N(20, 80), x, y: gy + 12, z, spread: 5, mode: 'wander', life: 90 }); return; }
    // geese: a V high up, crossing over you
    if ((day || dusk) && !night && rnd() < 0.1 && this.count(SP.goose) < 2) {
      const a = rnd() * 6.283, sx = cam.x + Math.cos(a) * 150, sz = cam.z + Math.sin(a) * 150, off = (rnd() - 0.5) * 120, hd = a + Math.PI + off / 300;
      const y = Math.max(cam.y + 45, this.ground(sx, sz) + 55) + rnd() * 25;
      send({ sp: SP.goose, n: N(7, rnd() < 0.15 ? 41 : 25), x: sx, y, z: sz, hd, mode: 'cross', gx: sx + Math.cos(hd) * 700, gy: y, gz: sz + Math.sin(hd) * 700, life: 200 });
      return;
    }
    // swifts: fast parties high on warm days
    if (day && !dusk && !cold && rnd() < 0.08 && this.count(SP.swift) < 2) { send({ sp: SP.swift, n: N(6, rnd() < 0.1 ? 180 : 40), x, y: gy + 30 + rnd() * 20, z, spread: 6, mode: 'wander', life: 80 }); return; }
    // gulls over the coast
    if (day && coast && rnd() < 0.3 && this.count(SP.gull) < 2) { send({ sp: SP.gull, n: N(3, 20), x, y: Math.max(gy, 121) + 12 + rnd() * 14, z, mode: 'circle', swirl: 14 + rnd() * 18, life: 120 }); return; }
    // ravens over an evil place
    if ((env.evil || 0) > 0.25 && rnd() < 0.3 && this.count(SP.raven) < 2) { const [rx, rz] = ring(20, 50); send({ sp: SP.raven, n: N(1, 5), x: rx, y: this.ground(rx, rz) + 18 + rnd() * 10, z: rz, mode: 'circle', swirl: 10 + rnd() * 14, life: 120 }); return; }
    // crows: loose groups on trees, roofs and fields
    if (day && (forest || open || c?.settlement) && rnd() < 0.18 && this.count(SP.crow) < 3) {
      const [cx, cz] = ring(25, 70), per = this.perches(cx, cz, 14, 14, true), n = N(3, dusk && rnd() < 0.3 ? 60 : 14);
      send({ sp: SP.crow, n, x: cx, y: this.ground(cx, cz) + 10, z: cz, spread: 5, mode: per.length >= 3 ? 'flit' : 'wander', perches: per, life: 120 });
      return;
    }
    // songbirds: near you among the trees, a dawn chorus
    if (day && !dusk && rnd() < (dawn ? 0.6 : 0.25) && this.count(SP.songbird) < (this.mobile ? 2 : 4)) {
      const [sx, sz] = ring(12, 35), per = this.perches(sx, sz, 10, 12, false);
      if (per.length >= 2) send({ sp: SP.songbird, n: N(3, 12), x: per[0][0], y: per[0][1], z: per[0][2], spread: 2, mode: 'perch', perches: per, perched: rnd() < 0.6, life: 100 });
      return;
    }
    // bats: from a dark opening near you at night; at dusk now and then a stream out of the hill
    if ((night || dusk) && rnd() < 0.4 && this.count(SP.bat) < 3) {
      const [bx, bz] = ring(12, 40), by = Math.floor(cam.y + (rnd() - 0.5) * 12);
      if (w.skyExposed && !w.skyExposed(bx, by, bz) && w.get(Math.floor(bx), by, Math.floor(bz)) === 0) {
        if (dusk && rnd() < 0.15) send({ sp: SP.bat, n: N(60 * ph + 30, 300 * ph + 30), x: bx, y: by, z: bz, spread: 2, mode: 'wander', life: 60 });
        else send({ sp: SP.bat, n: N(4, 20), x: bx, y: by, z: bz, spread: 2, mode: 'bat', life: 40 });
      }
    }
  }
  // the GPU path: terrain cells, ecology, one GPU step a frame (nothing read back), light per flock, sounds
  updateGpu(dt, env, t0) {
    const g = this.game, w = g.world, cam = g.camera.position, G = this.gpu;
    const tg = performance.now(); G.heightTick(cam, (x, z) => this.colH(x, z)); this.stats.gridMs = (this.stats.gridMs || 0) * 0.95 + (performance.now() - tg) * 0.05;
    const tsp = performance.now(); if ((this.spawnT -= dt) <= 0) { this.spawnT = 2; if (G.ground(cam.x, cam.z) != null) this.spawnTick(env, cam); } this.stats.spawnMs = (this.stats.spawnMs || 0) * 0.95 + (performance.now() - tsp) * 0.05;
    const tst = performance.now(); G.step(dt, cam, env.rain || 0);
    const cm = g.camera, H = g.renderer?.domElement?.height || 900;
    this.u.pxK.value = 2 * Math.tan((cm.fov || 70) * Math.PI / 360) / H;
    const ff = w.uniforms.fogFar?.value || 128; this.u.fadeA.value = Math.max(140, ff * 1.3); this.u.fadeB.value = this.u.fadeA.value + 90; G.uDraw.cullD.value = this.u.fadeB.value;
    const tsu = performance.now(); this.flocks = G.summaries();
    for (const f of this.flocks) { const L = lightRGBAt(w, f[4], f[5], f[6], this._lc); G.lit[f[0]].set(L[0], L[1], L[2]); }
    this.stats.n = G.birds(); this.stats.flocks = this.flocks.length; this.stats.workerMs = 0;
    const tt = g.time ?? 6000, ts = performance.now();
    try { this.sounds.tick(g, this.flocks, { dawn: tt > 22600 || tt < 1800, rain: (env.rain || 0) > 0.3, biome: env.biome }); } catch (e) { /* audio not ready */ }
    this.stats.soundMs = (this.stats.soundMs || 0) * 0.95 + (performance.now() - ts) * 0.05;
    { const B = g.budget, te = performance.now(); if (B) { B.rec('fx.birds.grid', tsp - tg, true); B.rec('fx.birds.spawn', tst - tsp, true); B.rec('fx.birds.step', tsu - tst, true); B.rec('fx.birds.flocks', ts - tsu, true); B.rec('fx.birds.sound', te - ts, true); } }   // (round 4: the parts of fx.birds)
    this.stats.mainMs = this.stats.mainMs * 0.95 + (performance.now() - t0) * 0.05;
  }
  update(dt, env) {
    const t0 = performance.now(), g = this.game, w = g.world, cam = g.camera.position;
    if (w.dim !== this.dim) { this.dim = w.dim; if (this.gpu) this.gpu.clear(); else this.sim.post({ t: 'clear' }); this.flocks = []; this.geo.instanceCount = 0; }
    if (w.dim !== 0) { this.geo.instanceCount = 0; if (this.gpu) this.gpu.geo.instanceCount = 0; return; }
    if (this.gpu) return this.updateGpu(dt, env, t0);
    const tg = performance.now(); this.gridTick(cam); this.stats.gridMs = (this.stats.gridMs || 0) * 0.95 + (performance.now() - tg) * 0.05;
    const tsp = performance.now(); if ((this.spawnT -= dt) <= 0) { this.spawnT = 2; if (this.grid.h) this.spawnTick(env, cam); } this.stats.spawnMs = (this.stats.spawnMs || 0) * 0.95 + (performance.now() - tsp) * 0.05;
    this.acc += dt;
    // the sim steps at up to ~40 Hz (every other frame at 60 fps): the shader carries positions, wing phase and roll
    // on between snapshots, and each step's postMessage costs the main thread more the busier the CPU is
    if (!this.busy && this.acc >= 0.022) {
      this.busy = true; const d = this.acc; this.acc = 0;
      const tp = performance.now(); this.sim.post({ t: 'step', dt: d, cam: [cam.x, cam.y, cam.z], rain: env.rain || 0, buf: this.spare }, [this.spare]); this.stats.postMs = (this.stats.postMs || 0) * 0.95 + (performance.now() - tp) * 0.05;
    }
    this.u.simAge.value = Math.min(0.25, (performance.now() - this.snapAt) / 1000);
    const cm = g.camera, H = g.renderer?.domElement?.height || 900;
    this.u.pxK.value = 2 * Math.tan((cm.fov || 70) * Math.PI / 360) / H;
    const ff = w.uniforms.fogFar?.value || 128; this.u.fadeA.value = Math.max(140, ff * 1.3); this.u.fadeB.value = this.u.fadeA.value + 90;
    const tt = g.time ?? 6000;
    const ts = performance.now();
    try { this.sounds.tick(g, this.flocks, { dawn: tt > 22600 || tt < 1800, rain: (env.rain || 0) > 0.3, biome: env.biome }); } catch (e) { /* audio not ready */ }
    this.stats.soundMs = (this.stats.soundMs || 0) * 0.95 + (performance.now() - ts) * 0.05;
    this.stats.mainMs = this.stats.mainMs * 0.95 + (performance.now() - t0) * 0.05;
  }
}
