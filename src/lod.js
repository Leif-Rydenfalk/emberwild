// Far terrain: a quadtree of tiles around the player, from where the voxel chunks end out to RANGE
// blocks. Cell size doubles with distance (2, 4, 8 ... 256 blocks). Near rings (cells of 2..16 blocks)
// draw as voxel-style stepped columns that blend into the faceted far rings (src/lod/shaders.js).
// The worker (src/lodworker.js) only samples WorldGen.lodSample into a texel grid per tile; the GPU
// builds every vertex from a shared instanced mesh, so all LOD terrain is 2 draw calls.
// Depth: the LOD draws right after the sky with its own near/far projection (full precision to 16 km),
// then depth is cleared and the voxel world draws over it. Cells under loaded voxel chunks are
// collapsed in the vertex shader (a per-chunk mask texture), so there is no overlap or z-fight.
import * as THREE from '../vendor/three.module.js';
import { N, T, sampleTile, sampler } from './lodworker.js';
import { WorldGen, SEA } from './worldgen.js';
import { BOX_VERT, BOX_FRAG, FACET_VERT, FACET_FRAG } from './lod/shaders.js';
import { boxGeometry, facetGeometry } from './lod/geometry.js';

const MIN = 128;                  // smallest tile edge (blocks): N cells of 2 blocks
const ROOT = MIN << 7;            // 16384: root tile, 256 blocks per cell
const RANGE = 16384;              // view distance of far terrain (blocks)
const SPLIT = (s) => s <= 512 ? 0.75 : 0.5;   // split a node while player distance < SPLIT * size (~10-20 px cells)
const BOX_MAX_CELL = 16;          // tiles with cells up to this size draw as stepped columns
const MORPH = [650, 1000];        // columns blend into the smooth surface between these distances
const LAYERS = 192;               // texture array layers = tiles kept on the GPU (LRU)
const MASK = 64;                  // chunk mask texture edge (chunks)

export class Lod {
  constructor(game) {
    this.game = game;
    this.enabled = !new URLSearchParams(location.search).has('nolod');
    const wu = game.world.uniforms, su = game.sky.u;
    this.maskData = new Uint8Array(MASK * MASK);
    this.maskTex = new THREE.DataTexture(this.maskData, MASK, MASK, THREE.RedFormat, THREE.UnsignedByteType);
    this.maskTex.magFilter = this.maskTex.minFilter = THREE.NearestFilter; this.maskTex.needsUpdate = true;
    this.hmap = new THREE.DataArrayTexture(new Float32Array(T * T * 4 * LAYERS), T, T, LAYERS);
    this.hmap.format = THREE.RGBAFormat; this.hmap.type = THREE.FloatType;
    this.hmap.magFilter = this.hmap.minFilter = THREE.NearestFilter; this.hmap.generateMipmaps = false;
    this.hmap.needsUpdate = true;
    this.free = Array.from({ length: LAYERS }, (_, i) => LAYERS - 1 - i);
    this.uniforms = {
      daylight: wu.daylight, skyLight: wu.skyLight, ambient: wu.ambient, fogNear: wu.fogNear, fogFar: wu.fogFar,
      vibrance: wu.vibrance, skyTop: su.top, skyHor: su.horizon, sunDir: su.sunDir, sunCol: su.sunCol,
      lodProj: { value: new THREE.Matrix4() }, hmap: { value: this.hmap }, mask: { value: this.maskTex },
      maskInfo: { value: new THREE.Vector3(0, 0, MASK) }, sea: { value: SEA },
      morphNear: { value: MORPH[0] }, morphFar: { value: MORPH[1] },
    };
    const mat = (v, f, side) => new THREE.ShaderMaterial({ uniforms: this.uniforms, vertexShader: v, fragmentShader: f, side });
    this.group = new THREE.Group();
    // opaque draw order (renderOrder): sky dome -10, LOD -8, depth clear -7, world 0
    this.box = new THREE.Mesh(boxGeometry(LAYERS), mat(BOX_VERT, BOX_FRAG, THREE.DoubleSide));
    this.facet = new THREE.Mesh(facetGeometry(LAYERS), mat(FACET_VERT, FACET_FRAG, THREE.FrontSide));
    for (const m of [this.box, this.facet]) { m.frustumCulled = false; m.renderOrder = -8; m.visible = false; this.group.add(m); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(9), 3));
    this.clearer = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, depthTest: false }));
    this.clearer.frustumCulled = false; this.clearer.renderOrder = -7;
    this.clearer.onBeforeRender = (r) => { r.state.buffers.depth.setMask(true); r.clearDepth(); };
    this.group.add(this.clearer);
    game.scene.add(this.group);
    this.frustum = new THREE.Frustum(); this.pv = new THREE.Matrix4(); this.box3 = new THREE.Box3();
    this.tiles = new Map();           // key -> { key, x, z, size, box, layer, ready, used, minY, maxY }
    this.picked = []; this.epoch = 0; this.wgen = -1; this.seed = null; this.frame = 0;
    this.inbox = []; this.fallbackQueue = [];
    this.stats = { tiles: 0, drawn: 0, boxes: 0, facets: 0, tris: 0, calls: 0, built: 0, buildMs: 0, ms: 0, pending: 0 };
    this.startWorkers();
  }

  // dev: src/lodworker.js next to src/lod.js; bundle: dist/lodworker.js, else ../src/lodworker.js;
  // if no worker starts, tiles are sampled on the main thread (slow, last resort)
  startWorkers(urls = [new URL('./lodworker.js', import.meta.url), new URL('../src/lodworker.js', import.meta.url)]) {
    for (const w of this.workers || []) w.terminate();
    this.workers = [];
    if (!urls.length) { console.warn('LOD: no worker, sampling tiles on the main thread'); this.resend = true; return; }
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
    for (const t of this.tiles.values()) this.release(t);
    this.tiles.clear(); this.picked = []; this.inbox.length = 0; this.fallbackQueue = []; this.lastSel = null;
    this.seed = this.game.seed; this.wgen = this.game.world.gen; this.dim = this.game.world.dim;
    for (const w of this.workers) w.postMessage({ t: 'init', seed: this.seed, epoch: this.epoch });
    this.fallbackGen = null;
  }
  release(t) { if (t.layer >= 0) { this.free.push(t.layer); t.layer = -1; } t.ready = false; }

  // call every frame after main.js has set the fog uniforms; ok = not underwater / in lava / blinded
  update(ok = true) {
    const t0 = performance.now(), g = this.game, w = g.world, cam = g.camera;
    const active = this.enabled && ok && g.playing && g.seed !== undefined && w.dim === 0;
    this.group.visible = active;
    if (!active) { if (cam.far !== 1000) { cam.far = 1000; cam.updateProjectionMatrix(); } return; }
    if (w.gen !== this.wgen || g.seed !== this.seed) this.reset();
    this.frame++;
    const u = w.uniforms;
    u.fogNear.value = 0; u.fogFar.value = RANGE;
    const far = RANGE * 1.5;
    if (cam.far !== far) { cam.far = far; cam.updateProjectionMatrix(); }
    const P = this.uniforms.lodProj.value.copy(cam.projectionMatrix), e = P.elements, n0 = 2;
    e[10] = -(far + n0) / (far - n0); e[14] = -2 * far * n0 / (far - n0);
    const px = cam.position.x, pz = cam.position.z;
    this.updateMask(px, pz);
    const ls = this.lastSel;
    if (!ls || Math.abs(px - ls[0]) > MIN / 4 || Math.abs(pz - ls[1]) > MIN / 4 || this.resend) { this.select(px, pz); this.resend = false; }
    this.receive(t0);
    if (this.dirty) { this.picked = this.pickTiles(); this.dirty = false; }
    this.draw(cam);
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
  }
  // a tile entirely under loaded voxel chunks is skipped
  covered(t) {
    if (t.size > 512) return false;
    const x0 = t.x / 16 - this.maskX, z0 = t.z / 16 - this.maskZ, n = t.size / 16;
    if (x0 < 0 || z0 < 0 || x0 + n > MASK || z0 + n > MASK) return false;
    for (let z = z0; z < z0 + n; z++) for (let x = x0; x < x0 + n; x++) if (!this.maskData[z * MASK + x]) return false;
    return true;
  }

  // quadtree around the player: desired leaves + their ancestors (ancestors are the fallback while leaves build)
  select(px, pz) {
    this.lastSel = [px, pz]; this.sel = (this.sel || 0) + 1;
    const nodes = [];
    const dist = (x, z, s) => Math.hypot(Math.max(x - px, 0, px - x - s), Math.max(z - pz, 0, pz - z - s));
    const walk = (x, z, s) => {
      const d = dist(x, z, s);
      if (d > RANGE) return null;
      const node = { x, z, s, d, kids: null };
      nodes.push(node);
      if (s > MIN && d < s * SPLIT(s)) {
        const h = s / 2;
        node.kids = [walk(x, z, h), walk(x + h, z, h), walk(x, z + h, h), walk(x + h, z + h, h)];
      }
      return node;
    };
    const roots = [];
    for (let z = Math.floor((pz - RANGE) / ROOT); z <= Math.floor((pz + RANGE) / ROOT); z++)
      for (let x = Math.floor((px - RANGE) / ROOT); x <= Math.floor((px + RANGE) / ROOT); x++) { const r = walk(x * ROOT, z * ROOT, ROOT); if (r) roots.push(r); }
    this.roots = roots;
    // jobs: biggest on screen first (distance / size); tiles under loaded voxels last
    const jobs = [];
    for (const nd of nodes) {
      const k = this.key(nd.x, nd.z, nd.s);
      let t = this.tiles.get(k);
      if (!t) { t = { key: k, x: nd.x, z: nd.z, size: nd.s, box: nd.s / N <= BOX_MAX_CELL, layer: -1, ready: false, used: this.sel, minY: 0, maxY: 0 }; this.tiles.set(k, t); }
      t.used = this.sel;
      if (!t.ready) jobs.push({ key: k, x: nd.x, z: nd.z, size: nd.s, box: t.box, dim: this.dim, epoch: this.epoch, pr: nd.d / nd.s + (this.covered(t) ? 4 : 0) });
    }
    jobs.sort((a, b) => a.pr - b.pr);
    this.stats.pending = jobs.length;
    if (this.workers.length) {
      const per = this.workers.map(() => []);
      jobs.forEach((j, i) => per[i % per.length].push(j));
      this.workers.forEach((wk, i) => wk.postMessage({ t: 'queue', epoch: this.epoch, jobs: per[i] }));
    } else this.fallbackQueue = jobs;
    this.evict();
    this.dirty = true;
  }
  key(x, z, s) { return s + ':' + x + ':' + z; }

  receive(t0) {
    if (!this.workers.length && this.fallbackQueue.length) {
      this.fallbackGen ||= new WorldGen(this.seed);
      const job = this.fallbackQueue.shift(), t = this.tiles.get(job.key);
      if (t && !t.ready) this.inbox.push({ t: 'tile', key: job.key, epoch: this.epoch, ...sampleTile(sampler(this.fallbackGen, this.dim), job.x, job.z, job.size, job.box) });
    }
    let made = 0;
    while (this.inbox.length && made < 6 && performance.now() - t0 < 1.5) {
      const m = this.inbox.shift();
      if (m.epoch !== this.epoch) continue;
      const t = this.tiles.get(m.key);
      if (!t || t.ready) continue;
      if (!this.free.length) this.evict(true);
      if (!this.free.length) { this.inbox.unshift(m); break; }
      t.layer = this.free.pop();
      this.hmap.image.data.set(m.data, t.layer * T * T * 4);
      this.hmap.addLayerUpdate(t.layer); this.hmap.needsUpdate = true;
      t.minY = m.minY; t.maxY = m.maxY; t.ready = true; made++;
      this.stats.pending = Math.max(0, this.stats.pending - 1);
      this.stats.built++; this.stats.buildMs = this.stats.buildMs * 0.9 + m.ms * 0.1;
      this.dirty = true;
    }
  }

  // which built tiles cover the view: a desired leaf if built, else its built ancestor, else its built children
  pickTiles() {
    const get = (x, z, s) => this.tiles.get(this.key(x, z, s));
    const cover = (x, z, s, depth) => {
      const t = get(x, z, s);
      if (t?.ready) return [t];
      if (depth <= 0 || s <= MIN) return null;
      const h = s / 2, out = [];
      for (const [a, b] of [[0, 0], [h, 0], [0, h], [h, h]]) { const c = cover(x + a, z + b, h, depth - 1); if (!c) return null; out.push(...c); }
      return out;
    };
    const pick = (nd) => {
      if (!nd.kids) { const c = cover(nd.x, nd.z, nd.s, 2); return c ? { list: c, full: true } : { list: [], full: false }; }
      const list = [];
      let full = true;
      for (const k of nd.kids) { if (!k) continue; const c = pick(k); list.push(...c.list); if (!c.full) full = false; }
      if (full) return { list, full };
      const self = get(nd.x, nd.z, nd.s);
      return self?.ready ? { list: [self], full: true } : { list, full: false };
    };
    const out = [];
    for (const r of this.roots || []) out.push(...pick(r).list);
    return out;
  }

  // per frame: frustum-cull the picked tiles, order near-first, write the two instance buffers
  draw(cam) {
    this.pv.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.pv);
    const px = cam.position.x, pz = cam.position.z, vis = [];
    for (const t of this.picked) {
      if (!t.ready || this.covered(t)) continue;
      this.box3.min.set(t.x, t.minY - 8, t.z); this.box3.max.set(t.x + t.size, t.maxY + 1, t.z + t.size);
      if (!this.frustum.intersectsBox(this.box3)) continue;
      t.d = Math.hypot(Math.max(t.x - px, 0, px - t.x - t.size), Math.max(t.z - pz, 0, pz - t.z - t.size));
      vis.push(t);
    }
    vis.sort((a, b) => a.d - b.d);
    let nb = 0, nf = 0;
    const ba = this.box.geometry.attributes.tile, fa = this.facet.geometry.attributes.tile;
    for (const t of vis) {
      // column tiles entirely past the morph distance are already smooth: the cheaper facet mesh draws them
      const asBox = t.box && t.d < MORPH[1];
      const [arr, n] = asBox ? [ba.array, nb++] : [fa.array, nf++];
      arr[n * 4] = t.x; arr[n * 4 + 1] = t.z; arr[n * 4 + 2] = t.size / N; arr[n * 4 + 3] = t.box && !asBox ? -(t.layer + 1) : t.layer;
    }
    for (const [mesh, n] of [[this.box, nb], [this.facet, nf]]) {
      mesh.geometry.instanceCount = n; mesh.visible = n > 0;
      if (n) { const a = mesh.geometry.attributes.tile; a.clearUpdateRanges(); a.addUpdateRange(0, n * 4); a.needsUpdate = true; }
    }
    Object.assign(this.stats, { tiles: this.tiles.size, drawn: nb + nf, boxes: nb, facets: nf, calls: (nb ? 1 : 0) + (nf ? 1 : 0),
      tris: nb * this.box.geometry.userData.tris + nf * this.facet.geometry.userData.tris });
  }

  evict(force = false) {
    const ready = [...this.tiles.values()].filter(t => t.ready);
    if (!force && ready.length < LAYERS - 8 && this.tiles.size < LAYERS * 2) return;
    const old = [...this.tiles.values()].filter(t => t.used !== this.sel).sort((a, b) => a.used - b.used);
    const n = Math.max(force ? 8 : 0, this.tiles.size - LAYERS + 16);
    for (const t of old.slice(0, n)) { this.release(t); this.tiles.delete(t.key); }
    this.dirty = true;
  }
}
