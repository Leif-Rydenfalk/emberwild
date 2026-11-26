// Main-thread world: streams chunks from the worker, keeps a copy of block data for physics,
// applies edits, and renders chunk meshes with the lighting shader.
import * as THREE from '../vendor/three.module.js';
import { BLOCKS, BY_NAME as B, blockOf } from './blocks.js';
import { CW, CH, idx } from './worldgen.js';

const VERT = `
attribute vec4 lt;
uniform float time;
varying vec2 vUv; varying vec4 vLt; varying float vFog; varying vec3 vWorld;
void main() {
  vec3 p = position;
  vec4 wp = modelMatrix * vec4(p, 1.0);
  if (lt.w > 0.5 && lt.w < 1.5) {
    float s = sin(time * 1.7 + wp.x * 0.6 + wp.z * 0.45) * 0.045 + sin(time * 2.9 + wp.z) * 0.02;
    wp.x += s; wp.z += s * 0.6;
  }
  if (lt.w > 1.5 && lt.w < 2.5) wp.y += sin(time * 1.3 + wp.x * 0.8 + wp.z * 0.6) * 0.03 - 0.03;
  vWorld = wp.xyz;
  vec4 mv = viewMatrix * wp;
  gl_Position = projectionMatrix * mv;
  vUv = uv; vLt = lt; vFog = length(mv.xyz);
}`;
const FRAG = `
uniform sampler2D atlas;
uniform float daylight, time, fogNear, fogFar, alphaMul, gamma, vibrance;
uniform vec3 skyLight, torchLight, fogColor, ambient;
varying vec2 vUv; varying vec4 vLt; varying float vFog; varying vec3 vWorld;
void main() {
  vec2 uv = vUv;
  float an = vLt.w;
  if (an > 2.5 && an < 3.5) uv.x += 0.0;
  vec4 t = texture2D(atlas, uv);
  if (t.a < 0.08) discard;
  float sky = pow(vLt.x, 1.5), blk = pow(vLt.y, 1.35);
  vec3 sl = skyLight * sky * daylight;
  vec3 bl = torchLight * blk * (1.0 + 0.06 * sin(time * 9.0 + vWorld.x * 3.1 + vWorld.z * 2.3));
  // bounce: sky fills the shadowed sides, torches spill warm onto everything around
  vec3 light = max(sl, bl) + 0.3 * min(sl, bl) + ambient + skyLight * 0.04 * sky;
  vec3 c = t.rgb * light * vLt.z;
  if (an > 2.5) {
    float pulse = 0.85 + 0.15 * sin(time * 2.0 + vWorld.x + vWorld.y * 1.3 + vWorld.z);
    c = t.rgb * (an > 5.5 ? 1.6 : 1.9) * pulse;
  }
  float l = dot(c, vec3(0.299, 0.587, 0.114));
  c = mix(vec3(l), c, vibrance);
  float f = smoothstep(fogNear, fogFar, vFog);
  c = mix(c, fogColor, f);
  gl_FragColor = vec4(c, t.a * alphaMul);
}`;

export class World {
  constructor(game) {
    this.game = game;
    this.scene = game.scene;
    this.dim = 0;
    this.chunks = new Map();            // key -> { data, meshes:[], cx, cz }
    this.modified = new Map();          // dim|key -> Uint16Array (dirty, saved to disk)
    this.requested = new Set();
    this.rd = 8;
    this.rdCur = 2;                     // streaming: the view distance grows ring by ring up to rd
    this.gen = 0;
    this.inbox = [];                    // finished meshes wait here and are uploaded within a per-frame budget
    this.stats = { meshed: 0, meshMs: 0, uploads: 0, inflight: 0 };
    const n = Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 4) - 1));
    this.workers = [];
    for (let i = 0; i < n; i++) {
      const w = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
      w.onmessage = (e) => this.inbox.push(e.data);
      this.workers.push(w);
    }
    // every edit/state message goes to all workers; a mesh job goes to the worker owning that 4x4-chunk tile
    this.worker = { postMessage: (m, t) => { for (const w of this.workers) w.postMessage(m); } };
    this.uniforms = {
      atlas: { value: null }, daylight: { value: 1 }, time: { value: 0 },
      skyLight: { value: new THREE.Color(1.0, 0.97, 0.9) }, torchLight: { value: new THREE.Color(1.25, 0.82, 0.45) },
      ambient: { value: new THREE.Color(0.05, 0.05, 0.08) }, fogColor: { value: new THREE.Color(0.6, 0.8, 1) },
      fogNear: { value: 80 }, fogFar: { value: 128 }, alphaMul: { value: 1 }, vibrance: { value: 1.25 },
    };
    const mk = (o) => new THREE.ShaderMaterial(Object.assign({ uniforms: this.uniforms, vertexShader: VERT, fragmentShader: FRAG }, o));
    this.mats = {
      opaque: mk({}),
      cutout: mk({ side: THREE.DoubleSide }),
      trans: mk({ transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: Object.assign({}, this.uniforms, { alphaMul: { value: 1 } }) }),
    };
    this.group = new THREE.Group();
    this.scene.add(this.group);
    this.blockListeners = [];
  }
  setAtlas(tex) { this.uniforms.atlas.value = tex; }

  init(seed, extraBlocks) {
    this.seed = seed;
    this.worker.postMessage({ t: 'init', seed, extraBlocks });
  }

  key(cx, cz) { return cx + ',' + cz; }

  setDim(dim) {
    for (const c of this.chunks.values()) this.disposeChunk(c);
    this.chunks.clear(); this.requested.clear(); this.inbox.length = 0;
    this.dim = dim; this.gen++; this.rdCur = 2; this.stats.inflight = 0;
    this.worker.postMessage({ t: 'dim', dim });
    const saved = [];
    for (const [k, data] of this.modified) {
      const [d, ck] = k.split('|');
      if (+d === dim) saved.push([ck, data.slice()]);
    }
    this.worker.postMessage({ t: 'saved', dim, chunks: saved });
  }

  disposeChunk(c) {
    for (const m of c.meshes) { this.group.remove(m); m.geometry.dispose(); }
    c.meshes = [];
  }

  jobWorker(cx, cz) { const n = this.workers.length; return this.workers[((((cx >> 2) * 7 + (cz >> 2) * 13) % n) + n) % n]; }
  load(cx, cz, p, withData) {
    this.stats.inflight++;
    this.jobWorker(cx, cz).postMessage({ t: 'load', dim: this.dim, cx, cz, p, withData, gen: this.gen });
  }
  // upload finished meshes until the frame budget is spent (keeps frames smooth while the world streams in)
  pump(budgetMs = 4) {
    const t0 = performance.now();
    while (this.inbox.length && performance.now() - t0 < budgetMs) {
      const m = this.inbox.shift();
      if (m.t === 'skip') { this.stats.inflight = Math.max(0, this.stats.inflight - 1); continue; }
      if (m.t === 'mesh') { this.stats.inflight = Math.max(0, this.stats.inflight - 1); this.stats.meshed++; this.stats.meshMs = this.stats.meshMs * 0.9 + (m.ms || 0) * 0.1; }
      this.onMsg(m);
    }
  }
  onMsg(m) {
    if (m.t !== 'mesh' || m.dim !== this.dim) return;
    this.stats.uploads++;
    const k = this.key(m.cx, m.cz);
    let c = this.chunks.get(k);
    if (!c) {
      if (!m.data) return;
      c = { cx: m.cx, cz: m.cz, data: m.data, meshes: [] };
      const mk = this.dim + '|' + k;
      if (this.modified.has(mk)) c.data = this.modified.get(mk);
      this.chunks.set(k, c);
      this.game.onChunkLoaded?.(c);
    }
    this.disposeChunk(c);
    for (const part of ['opaque', 'cutout', 'trans']) {
      const p = m.mesh[part];
      if (!p.index.length) continue;
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(p.pos, 3));
      g.setAttribute('uv', new THREE.BufferAttribute(p.uv, 2));
      g.setAttribute('lt', new THREE.BufferAttribute(p.lt, 4));
      g.setIndex(new THREE.BufferAttribute(p.index, 1));
      g.boundingSphere = new THREE.Sphere(new THREE.Vector3(8, CH / 2, 8), 70);
      const mesh = new THREE.Mesh(g, this.mats[part]);
      mesh.position.set(m.cx * CW, 0, m.cz * CW);
      mesh.matrixAutoUpdate = false; mesh.updateMatrix();
      if (part === 'trans') mesh.renderOrder = 2;
      this.group.add(mesh); c.meshes.push(mesh);
    }
  }

  update(px, pz) {
    const pcx = Math.floor(px / CW), pcz = Math.floor(pz / CW);
    if (this.rdCur > this.rd) this.rdCur = this.rd;
    const rd = this.rdCur;
    const want = [];
    for (let dz = -rd; dz <= rd; dz++) for (let dx = -rd; dx <= rd; dx++) {
      if (dx * dx + dz * dz > rd * rd + 1) continue;
      const k = this.key(pcx + dx, pcz + dz);
      if (!this.chunks.has(k) && !this.requested.has(k)) want.push([dx * dx + dz * dz, pcx + dx, pcz + dz, k]);
    }
    want.sort((a, b) => a[0] - b[0]);
    const room = Math.max(0, this.workers.length * 6 - this.stats.inflight);
    for (const [d, cx, cz, k] of want.slice(0, room)) { this.requested.add(k); this.load(cx, cz, d, true); }
    // grow the ring once the current one is (nearly) in
    if (!want.length && this.stats.inflight < this.workers.length * 2 && this.rdCur < this.rd) this.rdCur++;
    const drop = [];
    for (const [k, c] of this.chunks) {
      const dx = c.cx - pcx, dz = c.cz - pcz;
      if (dx * dx + dz * dz > (this.rd + 3) * (this.rd + 3)) {
        this.disposeChunk(c); this.chunks.delete(k); this.requested.delete(k);
        if (!this.modified.has(this.dim + '|' + k)) drop.push(k);
      }
    }
    if (drop.length) this.worker.postMessage({ t: 'unload', dim: this.dim, keys: drop });
  }

  loadedAt(x, z) { return this.chunks.has(this.key(Math.floor(x / CW), Math.floor(z / CW))); }

  get(x, y, z) {
    if (y < 0) return B.bedrock;
    if (y >= CH) return 0;
    x = Math.floor(x); y = Math.floor(y); z = Math.floor(z);
    const c = this.chunks.get(this.key(x >> 4, z >> 4));
    if (!c) return y < 1 ? B.bedrock : -1;
    return c.data[idx(x & 15, y, z & 15)];
  }
  def(x, y, z) { const b = this.get(x, y, z); return b < 0 ? BLOCKS[1] : blockOf(b); }

  // Batched edits: set many blocks, then remesh touched chunks once.
  set(x, y, z, b, opts = {}) { this.setMany([[x, y, z, b]], opts); }
  setMany(list, opts = {}) {
    const touched = new Set(), sent = [];
    for (const [x0, y0, z0, b] of list) {
      const x = Math.floor(x0), y = Math.floor(y0), z = Math.floor(z0);
      if (y < 0 || y >= CH) continue;
      const cx = x >> 4, cz = z >> 4, k = this.key(cx, cz);
      const c = this.chunks.get(k);
      if (!c) continue;
      const old = c.data[idx(x & 15, y, z & 15)];
      if (old === b) continue;
      c.data[idx(x & 15, y, z & 15)] = b;
      this.modified.set(this.dim + '|' + k, c.data);
      sent.push([x, y, z, b]);
      touched.add(k);
      const lx = x & 15, lz = z & 15;
      // light reaches 15 blocks, so neighbours always remesh, nearest first
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) touched.add(this.key(cx + dx, cz + dz));
      for (const f of this.blockListeners) f(x, y, z, old, b);
      if (lx === 0 || lx === 15 || lz === 0 || lz === 15) this.game.dirty = true;
    }
    if (!sent.length) return;
    this.worker.postMessage({ t: 'set', dim: this.dim, list: sent });
    this.game.saveDirty = true;
    const [ex, , ez] = sent[0];
    for (const k of touched) {
      if (!this.chunks.has(k)) continue;
      const [cx, cz] = k.split(',').map(Number);
      const own = cx === ex >> 4 && cz === ez >> 4;
      this.load(cx, cz, own ? -2 : -1, false);
    }
  }

  remeshAll() {
    for (const c of this.chunks.values()) {
      const dx = c.cx - Math.floor(this.game.player.pos.x / 16), dz = c.cz - Math.floor(this.game.player.pos.z / 16);
      this.load(c.cx, c.cz, dx * dx + dz * dz, false);
    }
  }

  // highest non-air block at x,z (loaded data only)
  top(x, z, from = CH - 1) {
    for (let y = from; y > 0; y--) { const b = this.get(x, y, z); if (b > 0 && blockOf(b).solid) return y; }
    return -1;
  }
  skyExposed(x, y, z) {
    for (let yy = Math.floor(y) + 1; yy < CH; yy++) { const b = this.get(x, yy, z); if (b > 0 && blockOf(b).opaque) return false; }
    return true;
  }
  lightNear(x, y, z, r = 7) {
    for (let dy = -r; dy <= r; dy++) for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
      const b = this.get(x + dx, y + dy, z + dz);
      if (b > 0 && BLOCKS[b].light >= 10 && Math.abs(dx) + Math.abs(dy) + Math.abs(dz) <= r + 3) return true;
    }
    return false;
  }
}
