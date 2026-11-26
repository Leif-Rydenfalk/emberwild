// Far terrain: a quadtree of heightfield tiles around the player, from where the voxel chunks end
// out to RANGE blocks. Leaf cell size doubles with distance (2, 4, 8 ... 256 blocks per sample).
// Tiles are built in src/lodworker.js from WorldGen.lodSample, cached and swapped in without holes.
// Rendering: LOD draws first with its own near/far projection (full depth precision out to 16 km),
// then the depth buffer is cleared and the voxel world draws over it. LOD fragments over loaded
// voxel chunks are discarded through a per-chunk mask texture, so there is no overlap or z-fight.
import * as THREE from '../vendor/three.module.js';
import { N, buildTile, sampler } from './lodworker.js';
import { WorldGen, SEA } from './worldgen.js';

const MIN = 128;                  // smallest tile edge (blocks): N cells of 2 blocks
const ROOT = MIN << 7;            // 16384: root tile, 256 blocks per cell
const RANGE = 16384;              // view distance of far terrain (blocks)
const SPLIT = (s) => s <= 512 ? 0.75 : 0.5;   // split a node while player distance < SPLIT * size (~10-20 px cells)
const CACHE = 200;                // tiles kept (meshes) before LRU eviction
const MASK = 64;                  // chunk mask texture edge (chunks)

const VERT = `
attribute vec4 col;
uniform mat4 lodProj;
varying vec4 vCol; varying vec3 vWorld;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorld = wp.xyz; vCol = col;
  gl_Position = lodProj * viewMatrix * wp;
}`;
// depth-only re-draw of near tiles in the main camera's depth range (after the clear), so clouds,
// entities and streaming voxels behind near LOD terrain (chunk not loaded yet) are still occluded
const DVERT = `
varying vec3 vWorld;
void main() { vec4 wp = modelMatrix * vec4(position, 1.0); vWorld = wp.xyz; gl_Position = projectionMatrix * viewMatrix * wp; }`;
const DFRAG = `
uniform vec3 maskInfo; uniform sampler2D mask; varying vec3 vWorld;
void main() {
  vec2 mc = (floor(vWorld.xz / 16.0) - maskInfo.xy + 0.5) / maskInfo.z;
  if (mc.x > 0.0 && mc.y > 0.0 && mc.x < 1.0 && mc.y < 1.0 && texture2D(mask, mc).r > 0.5) discard;
  gl_FragColor = vec4(0.0);
}`;
const FRAG = `
uniform float daylight, fogNear, fogFar, vibrance, time, sea;
uniform vec3 skyLight, ambient, skyTop, skyHor, sunDir, sunCol, maskInfo;
uniform sampler2D mask;
varying vec4 vCol; varying vec3 vWorld;
vec3 skyAt(vec3 d) {
  float t = clamp(d.y * 1.4 + 0.15, 0.0, 1.0);
  return mix(skyHor, skyTop, pow(t, 0.8)) + sunCol * pow(max(dot(d, sunDir), 0.0), 6.0) * 0.35;
}
void main() {
  vec2 mc = (floor(vWorld.xz / 16.0) - maskInfo.xy + 0.5) / maskInfo.z;
  if (mc.x > 0.0 && mc.y > 0.0 && mc.x < 1.0 && mc.y < 1.0 && texture2D(mask, mc).r > 0.5) discard;
  vec3 V = vWorld - cameraPosition; float d = length(V); vec3 vd = V / max(d, 1e-3);
  vec3 lit = skyLight * (daylight + 0.04) + ambient;
  vec3 c;
  if (vCol.a > 0.75) {
    vec3 r = reflect(vd, vec3(0.0, 1.0, 0.0));
    float fres = 0.12 + 0.55 * pow(1.0 - clamp(-vd.y, 0.0, 1.0), 5.0);
    float rip = 0.5 + 0.5 * sin(vWorld.x * 0.05 + time * 0.7) * sin(vWorld.z * 0.043 - time * 0.5);
    c = vCol.rgb * lit * (0.95 + 0.1 * rip);
    c = mix(c, skyAt(r), fres * 0.55);
    c += sunCol * pow(max(dot(r, sunDir), 0.0), 120.0) * 0.6;
  } else {
    vec3 n = normalize(cross(dFdx(vWorld), dFdy(vWorld)));
    if (n.y < 0.0) n = -n;
    if (vCol.a > 0.25) n = vec3(0.0, 1.0, 0.0);              // skirt: shade like the ground it hangs from
    float sh = 0.58 + 0.42 * n.y + 0.07 * n.x - 0.04 * n.z;   // flat facets, voxel-like side shading
    c = vCol.rgb * 0.88 * lit * sh;                            // 0.88: textured voxel tops average darker than their base colour
  }
  float l = dot(c, vec3(0.299, 0.587, 0.114));
  c = mix(vec3(l), c, vibrance);
  // same fog curve as the voxel shader, plus aerial perspective that is thicker in low valleys
  float f1 = smoothstep(fogNear, fogFar, d);
  float f2 = (1.0 - exp(-d / 6500.0)) * 0.5 * mix(1.0, 0.55, clamp((vWorld.y - sea) / 220.0, 0.0, 1.0));
  c = mix(c, skyAt(vd), 1.0 - (1.0 - f1) * (1.0 - f2));
  gl_FragColor = vec4(c, 1.0);
}`;

export class Lod {
  constructor(game) {
    this.game = game;
    this.enabled = !new URLSearchParams(location.search).has('nolod');
    const wu = game.world.uniforms, su = game.sky.u;
    this.maskData = new Uint8Array(MASK * MASK);
    this.maskTex = new THREE.DataTexture(this.maskData, MASK, MASK, THREE.RedFormat, THREE.UnsignedByteType);
    this.maskTex.magFilter = this.maskTex.minFilter = THREE.NearestFilter; this.maskTex.needsUpdate = true;
    this.uniforms = {
      daylight: wu.daylight, skyLight: wu.skyLight, ambient: wu.ambient, fogNear: wu.fogNear, fogFar: wu.fogFar,
      vibrance: wu.vibrance, time: wu.time, skyTop: su.top, skyHor: su.horizon, sunDir: su.sunDir, sunCol: su.sunCol,
      lodProj: { value: new THREE.Matrix4() }, mask: { value: this.maskTex }, maskInfo: { value: new THREE.Vector3(0, 0, MASK) },
      sea: { value: SEA },
    };
    this.mat = new THREE.ShaderMaterial({ uniforms: this.uniforms, vertexShader: VERT, fragmentShader: FRAG });
    this.depthMat = new THREE.ShaderMaterial({ uniforms: { mask: this.uniforms.mask, maskInfo: this.uniforms.maskInfo }, vertexShader: DVERT, fragmentShader: DFRAG, colorWrite: false });
    // opaque draw order (mesh renderOrder): sky dome -10, LOD tiles -8, depth clear -7, near depth pass -6, world 0
    this.group = new THREE.Group(); this.cgroup = new THREE.Group(); this.dgroup = new THREE.Group();
    game.scene.add(this.group, this.cgroup, this.dgroup);
    // after the LOD pass: clear depth so voxels/entities use their own (near) depth range
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(9), 3));
    this.clearer = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, depthTest: false }));
    this.clearer.frustumCulled = false; this.clearer.renderOrder = -7;
    this.clearer.onBeforeRender = (r) => { r.state.buffers.depth.setMask(true); r.clearDepth(); };
    this.cgroup.add(this.clearer);
    this.tiles = new Map();           // key -> { key, x, z, size, mesh, ready, used }
    this.picked = []; this.shown = []; this.epoch = 0; this.wgen = -1; this.seed = null; this.frame = 0;
    this.inbox = []; this.fallbackQueue = [];
    this.stats = { tiles: 0, drawn: 0, tris: 0, built: 0, buildMs: 0, ms: 0, pending: 0 };
    this.startWorkers();
  }

  // dev: src/lodworker.js next to src/lod.js; bundle: dist/lodworker.js (needs the esbuild entry), else
  // ../src/lodworker.js; if no worker starts, tiles are built on the main thread (slow, last resort)
  startWorkers(urls = [new URL('./lodworker.js', import.meta.url), new URL('../src/lodworker.js', import.meta.url)]) {
    for (const w of this.workers || []) w.terminate();
    this.workers = [];
    if (!urls.length) { console.warn('LOD: no worker, building tiles on the main thread'); this.resend = true; return; }
    const n = Math.max(1, Math.min(3, (navigator.hardwareConcurrency || 4) - 5));
    let failed = false;
    for (let i = 0; i < n; i++) {
      try {
        const w = new Worker(urls[0], { type: 'module' });
        w.onmessage = (e) => this.inbox.push(e.data);
        w.onerror = (e) => {
          e.preventDefault?.();
          if (failed) return; failed = true;
          this.startWorkers(urls.slice(1));
          for (const nw of this.workers) nw.postMessage({ t: 'init', seed: this.seed, epoch: this.epoch });
          this.resend = true;
        };
        this.workers.push(w);
      } catch { this.workers = []; return this.startWorkers(urls.slice(1)); }
    }
  }

  reset() {
    this.epoch++;
    for (const t of this.tiles.values()) this.dispose(t);
    this.tiles.clear(); this.picked = []; this.shown = []; this.inbox.length = 0; this.fallbackQueue = []; this.lastSel = null;
    this.seed = this.game.seed; this.wgen = this.game.world.gen; this.dim = this.game.world.dim;
    for (const w of this.workers) w.postMessage({ t: 'init', seed: this.seed, epoch: this.epoch });
    this.fallbackGen = null;
  }
  dispose(t) { if (t.mesh) { this.group.remove(t.mesh); this.dgroup.remove(t.dmesh); t.mesh.geometry.dispose(); t.mesh = t.dmesh = null; } }

  // call every frame after main.js has set the fog uniforms; ok = not underwater / in lava
  update(ok = true) {
    const t0 = performance.now(), g = this.game, w = g.world, cam = g.camera;
    const active = this.enabled && ok && g.playing && g.seed !== undefined && w.dim === 0;
    this.group.visible = this.cgroup.visible = this.dgroup.visible = active;
    if (!active) { if (cam.far !== 1000) { cam.far = 1000; cam.updateProjectionMatrix(); } return; }
    if (w.gen !== this.wgen || g.seed !== this.seed) this.reset();
    this.frame++;
    const u = w.uniforms;
    u.fogNear.value = 0; u.fogFar.value = RANGE;
    if (cam.far !== RANGE * 1.5) { cam.far = RANGE * 1.5; cam.updateProjectionMatrix(); }
    const P = this.uniforms.lodProj.value.copy(cam.projectionMatrix), e = P.elements, n0 = 2, f0 = RANGE * 1.5;
    e[10] = -(f0 + n0) / (f0 - n0); e[14] = -2 * f0 * n0 / (f0 - n0);
    const px = cam.position.x, pz = cam.position.z;
    this.updateMask(px, pz);
    // reselect when the player moved a quarter of the finest tile, or periodically
    const ls = this.lastSel;
    if (!ls || Math.abs(px - ls[0]) > MIN / 4 || Math.abs(pz - ls[1]) > MIN / 4 || this.resend) { this.select(px, pz); this.resend = false; }
    this.receive(t0);
    if (this.dirty || this.maskDirtyTiles) this.show();
    this.stats.ms = this.stats.ms * 0.95 + (performance.now() - t0) * 0.05;
  }

  updateMask(px, pz) {
    const w = this.game.world, cx = Math.floor(px / 16) - MASK / 2, cz = Math.floor(pz / 16) - MASK / 2;
    const sig = w.chunks.size * 7 + w.stats.uploads;
    if (sig === this.maskSig && cx === this.maskX && cz === this.maskZ) return;
    this.maskSig = sig; this.maskX = cx; this.maskZ = cz;
    const d = this.maskData; d.fill(0);
    for (const c of w.chunks.values()) {
      const x = c.cx - cx, z = c.cz - cz;
      if (x >= 0 && z >= 0 && x < MASK && z < MASK && c.meshes) d[z * MASK + x] = 255;
    }
    this.maskTex.needsUpdate = true;
    this.uniforms.maskInfo.value.set(cx, cz, MASK);
    this.maskDirtyTiles = true;
  }
  // a tile is fully under loaded voxel chunks: skip its draw call
  covered(t) {
    if (t.size > 512) return false;
    const x0 = t.x / 16 - this.maskX, z0 = t.z / 16 - this.maskZ, n = t.size / 16;
    if (x0 < 0 || z0 < 0 || x0 + n > MASK || z0 + n > MASK) return false;
    for (let z = z0; z < z0 + n; z++) for (let x = x0; x < x0 + n; x++) if (!this.maskData[z * MASK + x]) return false;
    return true;
  }

  // quadtree around the player: desired leaves + their ancestors (ancestors are the fallback while leaves build)
  select(px, pz) {
    this.lastSel = [px, pz];
    const leaves = [], nodes = [];
    const dist = (x, z, s) => Math.hypot(Math.max(x - px, 0, px - x - s), Math.max(z - pz, 0, pz - z - s));
    const walk = (x, z, s) => {
      const d = dist(x, z, s);
      if (d > RANGE) return null;
      const node = { x, z, s, d, kids: null };
      nodes.push(node);
      if (s > MIN && d < s * SPLIT(s)) {
        const h = s / 2;
        node.kids = [walk(x, z, h), walk(x + h, z, h), walk(x, z + h, h), walk(x + h, z + h, h)];
      } else leaves.push(node);
      return node;
    };
    const roots = [];
    for (let z = Math.floor((pz - RANGE) / ROOT); z <= Math.floor((pz + RANGE) / ROOT); z++)
      for (let x = Math.floor((px - RANGE) / ROOT); x <= Math.floor((px + RANGE) / ROOT); x++) { const r = walk(x * ROOT, z * ROOT, ROOT); if (r) roots.push(r); }
    this.roots = roots;
    // jobs: biggest on screen first (distance / size); roots and near tiles lead, tiles under loaded voxels last
    const jobs = [];
    for (const nd of nodes) {
      const k = this.key(nd.x, nd.z, nd.s);
      let t = this.tiles.get(k);
      if (!t) { t = { key: k, x: nd.x, z: nd.z, size: nd.s, mesh: null, ready: false, used: this.frame }; this.tiles.set(k, t); }
      t.used = this.frame;
      if (!t.ready) jobs.push({ key: k, x: nd.x, z: nd.z, size: nd.s, dim: this.dim, epoch: this.epoch, pr: nd.d / nd.s + (this.covered(t) ? 4 : 0) });
    }
    jobs.sort((a, b) => a.pr - b.pr);
    this.stats.pending = jobs.length;
    if (this.workers.length) {
      // split jobs across workers round-robin; each worker replaces its queue
      const per = this.workers.map(() => []);
      jobs.forEach((j, i) => per[i % per.length].push(j));
      this.workers.forEach((wk, i) => wk.postMessage({ t: 'queue', epoch: this.epoch, jobs: per[i] }));
    } else this.fallbackQueue = jobs;
    this.evict();
    this.dirty = true;
  }
  key(x, z, s) { return s + ':' + x + ':' + z; }

  receive(t0) {
    // main-thread fallback: build within ~1.5 ms slices (only when the worker is unavailable)
    if (!this.workers.length && this.fallbackQueue.length) {
      this.fallbackGen ||= new WorldGen(this.seed);
      const smp = sampler(this.fallbackGen, this.dim);
      const job = this.fallbackQueue.shift();
      const t = this.tiles.get(job.key);
      if (t && !t.ready) this.inbox.push({ t: 'tile', key: job.key, epoch: this.epoch, ...buildTile(smp, job.x, job.z, job.size) });
    }
    let made = 0;
    while (this.inbox.length && made < 4 && performance.now() - t0 < 1.5) {
      const m = this.inbox.shift();
      if (m.epoch !== this.epoch) continue;
      const t = this.tiles.get(m.key);
      if (!t || t.ready) continue;
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(m.pos, 3));
      geo.setAttribute('col', new THREE.BufferAttribute(m.col, 4, true));
      geo.setIndex(new THREE.BufferAttribute(m.idx, 1));
      const hs = t.size / 2, hy = (m.maxY - m.minY) / 2;
      geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(hs, (m.maxY + m.minY) / 2, hs), Math.hypot(hs, hs, hy) + 1);
      const mesh = new THREE.Mesh(geo, this.mat);
      mesh.position.set(t.x, 0, t.z); mesh.renderOrder = -8; mesh.visible = false;
      mesh.matrixAutoUpdate = false; mesh.updateMatrix();
      mesh.userData.tris = m.idx.length / 3;
      this.group.add(mesh);
      const dm = new THREE.Mesh(geo, this.depthMat);
      dm.position.copy(mesh.position); dm.matrixAutoUpdate = false; dm.updateMatrix(); dm.visible = false; dm.renderOrder = -6;
      this.dgroup.add(dm);
      t.mesh = mesh; t.dmesh = dm; t.ready = true; made++; this.stats.pending = Math.max(0, this.stats.pending - 1);
      this.stats.built++; this.stats.buildMs = this.stats.buildMs * 0.9 + m.ms * 0.1;
      this.dirty = true;
    }
  }

  // pick which tiles draw: a desired leaf if built, else its built ancestor, else its built children
  // the pick is recomputed only when tiles/selection change; chunk loads only re-test the cheap 'covered'
  show() {
    if (this.dirty) { this.picked = this.pickTiles(); this.dirty = false; }
    this.maskDirtyTiles = false;
    for (const t of this.shown || []) if (t.mesh) t.mesh.visible = t.dmesh.visible = false;
    const [px, pz] = this.lastSel, depthNear = this.game.world.rd * 16 + 96;
    let drawn = 0, tris = 0, near = 0;
    this.shown = [];
    for (const t of this.picked) {
      if (!t.mesh || this.covered(t)) continue;
      t.mesh.visible = true; drawn++; tris += t.mesh.userData.tris; this.shown.push(t);
      if (Math.hypot(Math.max(t.x - px, 0, px - t.x - t.size), Math.max(t.z - pz, 0, pz - t.z - t.size)) < depthNear) { t.dmesh.visible = true; near++; }
    }
    Object.assign(this.stats, { tiles: this.tiles.size, drawn, near, tris });
  }
  pickTiles() {
    const T = (x, z, s) => this.tiles.get(this.key(x, z, s));
    const cover = (x, z, s, depth) => {          // built tiles covering the square, from the cache
      const t = T(x, z, s);
      if (t?.ready) return [t];
      if (depth <= 0 || s <= MIN) return null;
      const h = s / 2, out = [];
      for (const [a, b] of [[0, 0], [h, 0], [0, h], [h, h]]) { const c = cover(x + a, z + b, h, depth - 1); if (!c) return null; out.push(...c); }
      return out;
    };
    // returns { list, full }: full = the node's square is completely covered by built tiles
    const pick = (nd) => {
      if (!nd.kids) { const c = cover(nd.x, nd.z, nd.s, 2); return c ? { list: c, full: true } : { list: [], full: false }; }
      const list = [];
      let full = true;
      for (const k of nd.kids) { if (!k) continue; const c = pick(k); list.push(...c.list); if (!c.full) full = false; }
      if (full) return { list, full };
      const self = T(nd.x, nd.z, nd.s);
      return self?.ready ? { list: [self], full: true } : { list, full: false };
    };
    const out = [];
    for (const r of this.roots || []) out.push(...pick(r).list);
    return out;
  }

  evict() {
    if (this.tiles.size <= CACHE) return;
    const old = [...this.tiles.values()].filter(t => t.used !== this.frame).sort((a, b) => a.used - b.used);
    for (const t of old.slice(0, this.tiles.size - CACHE)) { this.dispose(t); this.tiles.delete(t.key); }
    this.dirty = true;
  }
}
