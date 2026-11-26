// Main-thread world: streams columns from the workers, keeps the same sparse section storage the
// workers use (chunkstore.js) for physics and gameplay, applies edits and remeshes only the
// sections an edit (and its light) can reach, and renders column meshes with the lighting shader
// (sky light + RGB block light, light.js).
import * as THREE from '../vendor/three.module.js';
import { BLOCKS, BY_NAME as B, blockOf } from './blocks.js';
import * as W from './worldgen.js';
import { Column } from './chunkstore.js';
import { filterRGB, lightColor } from './light.js';

const CW = W.CW ?? 16;
export const WORLD_H = W.WORLD_H ?? W.CH;
const NS = WORLD_H >> 4;
const LIGHT_REACH = 14;

const VERT = `
attribute vec4 lt;   // sky, block r, g, b (0..1)
attribute vec2 fx;   // shade*ao (0..255), anim id
uniform float time;
varying vec2 vUv; varying vec4 vLt; varying float vFog; varying vec3 vWorld; varying float vSh; varying float vAn;
void main() {
  vec3 p = position;
  float an = fx.y;
  vec4 wp = modelMatrix * vec4(p, 1.0);
  if (an > 0.5 && an < 1.5) {
    float s = sin(time * 1.7 + wp.x * 0.6 + wp.z * 0.45) * 0.045 + sin(time * 2.9 + wp.z) * 0.02;
    wp.x += s; wp.z += s * 0.6;
  }
  if (an > 1.5 && an < 2.5) wp.y += sin(time * 1.3 + wp.x * 0.8 + wp.z * 0.6) * 0.03 - 0.03;
  vWorld = wp.xyz;
  vec4 mv = viewMatrix * wp;
  gl_Position = projectionMatrix * mv;
  vUv = uv; vLt = lt; vFog = length(mv.xyz); vSh = fx.x / 255.0; vAn = an;
}`;
const FRAG = `
uniform sampler2D atlas;
uniform float daylight, time, fogNear, fogFar, alphaMul, gamma, vibrance;
uniform vec3 skyLight, torchLight, fogColor, ambient, heldLightColor;
uniform vec4 heldLight;   // xyz = world position, w = radius in blocks (0 = off): a torch in hand, live, no remesh
varying vec2 vUv; varying vec4 vLt; varying float vFog; varying vec3 vWorld; varying float vSh; varying float vAn;
void main() {
  vec2 uv = vUv;
  float an = vAn;
  vec4 t = texture2D(atlas, uv);
  if (t.a < 0.08) discard;
  float sky = pow(vLt.x, 1.5);
  vec3 blk = pow(vLt.yzw, vec3(1.35));
  if (heldLight.w > 0.0) {
    float h = clamp(1.0 - distance(vWorld, heldLight.xyz) / heldLight.w, 0.0, 1.0);
    blk = max(blk, heldLightColor * (h * h));
  }
  vec3 sl = skyLight * sky * daylight;
  vec3 bl = torchLight * blk * (1.0 + 0.06 * sin(time * 9.0 + vWorld.x * 3.1 + vWorld.z * 2.3));
  // bounce: sky fills the shadowed sides, torches spill warm onto everything around
  vec3 light = max(sl, bl) + 0.3 * min(sl, bl) + ambient + skyLight * 0.04 * sky;
  vec3 c = t.rgb * light * vSh;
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

const lightKey = (d) => {
  if (!d) return '15';
  const f = filterRGB(d);
  return d.light ? f.join() + '|' + d.light + '|' + lightColor(d).join() : f.join();
};

export class World {
  constructor(game) {
    this.game = game;
    this.scene = game.scene;
    this.dim = 0;
    this.H = WORLD_H;                   // world height (y in [0, H))
    this.chunks = new Map();            // key -> { cx, cz, col: Column, meshes: [] }
    this.modified = new Map();          // 'dim|cx,cz' -> Map(voxelIndex -> id): player edits only (saved to disk)
    this.requested = new Set();
    this.rd = 8;
    this.rdCur = 2;                     // streaming: the view distance grows ring by ring up to rd
    this.gen = 0;
    this.inbox = [];                    // finished meshes wait here and are uploaded within a per-frame budget
    this.stats = { meshed: 0, meshMs: 0, secMs: 0, genMs: 0, colBytes: 0, uploads: 0, inflight: 0, editMs: 0 };
    this._lc = null; this._lk = '';     // last-column cache for get()
    const n = Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 4) - 1));
    this.workers = [];
    for (let i = 0; i < n; i++) {
      const w = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
      w.onmessage = (e) => { e.data.at = performance.timeOrigin + performance.now(); if (e.data.urgent) this.inbox.unshift(e.data); else this.inbox.push(e.data); };
      this.workers.push(w);
    }
    // every edit/state message goes to all workers; a mesh job goes to the worker owning that 4x4-chunk tile
    this.worker = { postMessage: (m, t) => { for (const w of this.workers) w.postMessage(m); } };
    this.uniforms = {
      atlas: { value: null }, daylight: { value: 1 }, time: { value: 0 },
      // block light arrives already coloured per channel; torchLight is a gentle overall warmth/strength
      skyLight: { value: new THREE.Color(1.0, 0.97, 0.9) }, torchLight: { value: new THREE.Color(1.3, 1.18, 1.05) },
      ambient: { value: new THREE.Color(0.05, 0.05, 0.08) }, fogColor: { value: new THREE.Color(0.6, 0.8, 1) },
      fogNear: { value: 80 }, fogFar: { value: 128 }, alphaMul: { value: 1 }, vibrance: { value: 1.25 },
      heldLight: { value: new THREE.Vector4(0, 0, 0, 0) }, heldLightColor: { value: new THREE.Color(1.0, 0.68, 0.38) },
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
    this.quadIndex = null;
  }
  setAtlas(tex) { this.uniforms.atlas.value = tex; }

  init(seed, extraBlocks) {
    this.seed = seed;
    this.worker.postMessage({ t: 'init', seed, extraBlocks });
  }

  key(cx, cz) { return cx + ',' + cz; }

  setDim(dim) {
    for (const c of this.chunks.values()) this.disposeChunk(c);
    this.chunks.clear(); this.requested.clear(); this.inbox.length = 0; this._lc = null;
    this.dim = dim; this.gen++; this.rdCur = 2; this.stats.inflight = 0;
    this.worker.postMessage({ t: 'dim', dim });
    const saved = [];
    for (const [k, m] of this.modified) {
      const [d, ck] = k.split('|');
      if (+d !== dim || !(m instanceof Map)) continue;
      saved.push([ck, Uint32Array.from(m.keys()), Uint16Array.from(m.values())]);
    }
    this.worker.postMessage({ t: 'saved', dim, chunks: saved });
  }

  disposeChunk(c) {
    for (const m of c.meshes) { this.group.remove(m); m.geometry.dispose(); }
    c.meshes = [];
  }

  jobWorker(cx, cz) { const n = this.workers.length; return this.workers[((((cx >> 2) * 7 + (cz >> 2) * 13) % n) + n) % n]; }
  // secs: null = whole column, else the section indices to remesh; geo: sections whose blocks changed
  load(cx, cz, p, withData, secs = null, geo = null) {
    this.stats.inflight++;
    this.jobWorker(cx, cz).postMessage({ t: 'load', dim: this.dim, cx, cz, p, withData, gen: this.gen, secs, geo });
  }
  // upload finished meshes until the frame budget is spent (keeps frames smooth while the world streams in)
  pump(budgetMs = 4) {
    const t0 = performance.now();
    while (this.inbox.length && performance.now() - t0 < budgetMs) {
      const m = this.inbox.shift();
      if (m.t === 'skip') { this.stats.inflight = Math.max(0, this.stats.inflight - 1); continue; }
      if (m.t === 'mesh') {
        const s = this.stats;
        s.inflight = Math.max(0, s.inflight - 1); s.meshed++;
        s.meshMs = s.meshMs * 0.9 + (m.ms || 0) * 0.1;
        if (m.nsec) s.secMs = s.secMs * 0.9 + m.secMs * 0.1;
        if (m.gens) s.genMs = s.genMs * 0.9 + (m.genMs / m.gens) * 0.1;
        if (m.bytes) s.colBytes = s.colBytes ? s.colBytes * 0.95 + m.bytes * 0.05 : m.bytes;
      }
      this.onMsg(m);
    }
  }
  indexFor(quads) {
    if (!this.quadIndex || this.quadIndex.count < quads * 6) {
      let n = 1 << 14; while (n < quads) n <<= 1;
      const index = new Uint32Array(n * 6);
      for (let k = 0; k < n; k++) { const o = k * 4, j = k * 6; index[j] = o; index[j + 1] = o + 1; index[j + 2] = o + 2; index[j + 3] = o; index[j + 4] = o + 2; index[j + 5] = o + 3; }
      this.quadIndex = new THREE.BufferAttribute(index, 1);
    }
    return this.quadIndex;
  }
  onMsg(m) {
    if (m.t !== 'mesh' || m.dim !== this.dim) return;
    this.stats.uploads++;
    const k = this.key(m.cx, m.cz);
    let c = this.chunks.get(k);
    if (!c) {
      if (!m.data) return;
      c = { cx: m.cx, cz: m.cz, col: Column.fromMsg(m.data), meshes: [] };
      this.chunks.set(k, c);
      this._lc = null;
      this.game.onChunkLoaded?.(c);
    }
    if (c.editT && m.urgent) {
      const o = performance.timeOrigin, t = performance.now();
      this.stats.editMs = t - c.editT;
      this.stats.editTrace = { toWorker: m.rt - o - c.editT, inWorker: m.wt - m.rt, toMain: m.at - m.wt, inQueue: t + o - m.at };
      c.editT = 0;
    }
    this.disposeChunk(c);
    const hy = (m.y1 - m.y0) / 2;
    for (const part of ['opaque', 'cutout', 'trans']) {
      const p = m.mesh[part];
      if (!p || !p.v) continue;
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(p.pos, 3));
      g.setAttribute('uv', new THREE.BufferAttribute(p.uv, 2));
      g.setAttribute('lt', new THREE.BufferAttribute(p.lt, 4, true));
      g.setAttribute('fx', new THREE.BufferAttribute(p.fx, 2, false));
      g.setIndex(this.indexFor(p.v / 4));
      g.setDrawRange(0, (p.v / 4) * 6);
      g.boundingSphere = new THREE.Sphere(new THREE.Vector3(8, (m.y0 + m.y1) / 2, 8), Math.sqrt(128 + hy * hy) + 1);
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
        this.disposeChunk(c); this.chunks.delete(k); this.requested.delete(k); drop.push(k);
      }
    }
    if (drop.length) { this._lc = null; this.worker.postMessage({ t: 'unload', dim: this.dim, keys: drop }); }
  }

  loadedAt(x, z) { return this.chunks.has(this.key(Math.floor(x / CW), Math.floor(z / CW))); }
  column(cx, cz) {
    const k = cx + ',' + cz;
    if (this._lc && this._lk === k) return this._lc;
    const c = this.chunks.get(k);
    if (c) { this._lc = c; this._lk = k; }
    return c;
  }

  get(x, y, z) {
    if (y < 0) return B.bedrock;
    if (y >= WORLD_H) return 0;
    x = Math.floor(x); y = Math.floor(y); z = Math.floor(z);
    const c = this.column(x >> 4, z >> 4);
    if (!c) return y < 1 ? B.bedrock : -1;
    return c.col.get(x & 15, y, z & 15);
  }
  def(x, y, z) { const b = this.get(x, y, z); return b < 0 ? BLOCKS[1] : blockOf(b); }

  // Batched edits: set many blocks, then remesh only the sections whose blocks or light changed.
  set(x, y, z, b, opts = {}) { this.setMany([[x, y, z, b]], opts); }
  setMany(list, opts = {}) {
    const sent = [], jobs = new Map();   // column key -> { cx, cz, geo:Set, lit:Set }
    const job = (cx, cz) => { const k = this.key(cx, cz); let j = jobs.get(k); if (!j) jobs.set(k, j = { cx, cz, geo: new Set(), lit: new Set() }); return j; };
    const hasSky = this.dim !== 1;
    let first = null;
    for (const [x0, y0, z0, b] of list) {
      const x = Math.floor(x0), y = Math.floor(y0), z = Math.floor(z0);
      if (y < 0 || y >= WORLD_H) continue;
      const cx = x >> 4, cz = z >> 4, k = this.key(cx, cz);
      const c = this.chunks.get(k);
      if (!c) continue;
      const lx = x & 15, lz = z & 15, i = lx + (lz << 4) + (y << 8);
      const old = c.col.getI(i);
      if (old === b) continue;
      const lightChange = lightKey(BLOCKS[old]) !== lightKey(BLOCKS[b]);
      // sky beam below this cell changes too: find where it stops (before reading the new state)
      let yLow = y;
      if (lightChange && hasSky && this.skyExposed(x, y, z)) { yLow = y - 1; while (yLow > 0) { const d = BLOCKS[this.get(x, yLow, z)]; if (d && d.opaque) break; yLow--; } }
      c.col.setI(i, b);
      const mk = this.dim + '|' + k;
      let mm = this.modified.get(mk);
      if (!(mm instanceof Map)) this.modified.set(mk, mm = new Map());
      mm.set(i, b);
      sent.push([x, y, z, b]);
      if (!first) first = [cx, cz, y >> 4];
      // geometry: the section holding the block and any section within one block of it
      const sx = new Set([(x - 1) >> 4, x >> 4, (x + 1) >> 4]), sz = new Set([(z - 1) >> 4, z >> 4, (z + 1) >> 4]);
      const sy = new Set([(y - 1) >> 4, y >> 4, (y + 1) >> 4]);
      for (const a of sx) for (const cc of sz) { const j = job(a, cc); for (const s of sy) j.geo.add(s); }
      // light: every section the light change can reach
      if (lightChange) {
        const R = LIGHT_REACH;
        const ys0 = Math.max(0, (yLow - R) >> 4), ys1 = Math.min(NS - 1, (y + R) >> 4);
        for (let a = (x - R) >> 4; a <= (x + R) >> 4; a++) for (let cc = (z - R) >> 4; cc <= (z + R) >> 4; cc++) {
          const j = job(a, cc); for (let s = ys0; s <= ys1; s++) j.lit.add(s);
        }
      }
      for (const f of this.blockListeners) f(x, y, z, old, b);
      if (lx === 0 || lx === 15 || lz === 0 || lz === 15) this.game.dirty = true;
    }
    if (!sent.length) return;
    this.worker.postMessage({ t: 'set', dim: this.dim, list: sent });
    this.game.saveDirty = true;
    const [fcx, fcz, fsy] = first;
    // the edited section goes first, on its own, so the change shows within a frame or two
    const urgent = sent.length <= 8 && this.chunks.has(this.key(fcx, fcz));
    if (urgent) {
      const c = this.chunks.get(this.key(fcx, fcz)); c.editT = performance.now(); c.editCx = fcx;
      this.load(fcx, fcz, -3, false, [fsy], [fsy]);
    }
    for (const j of jobs.values()) {
      if (!this.chunks.has(this.key(j.cx, j.cz))) continue;
      const secs = new Set([...j.geo, ...j.lit].filter(s => s >= 0 && s < NS));
      if (!secs.size) continue;
      const own = j.cx === fcx && j.cz === fcz;
      // the urgent job already rebuilt the edited section; here it only re-checks its light
      const geo = [...j.geo].filter(s => s >= 0 && s < NS && !(own && urgent && s === fsy));
      this.load(j.cx, j.cz, own ? -2 : -1, false, [...secs], geo);
    }
  }

  remeshAll() {
    for (const c of this.chunks.values()) {
      const dx = c.cx - Math.floor(this.game.player.pos.x / 16), dz = c.cz - Math.floor(this.game.player.pos.z / 16);
      this.load(c.cx, c.cz, dx * dx + dz * dz, false);
    }
  }

  // highest solid block at x,z at or below `from` (loaded data only; -1 if none or unloaded)
  top(x, z, from = WORLD_H - 1) {
    x = Math.floor(x); z = Math.floor(z);
    const c = this.column(x >> 4, z >> 4);
    if (!c) return -1;
    const y = c.col.topWhere(x & 15, z & 15, Math.min(WORLD_H - 1, Math.floor(from)), (b) => b > 0 && blockOf(b).solid);
    return y > 0 ? y : -1;
  }
  skyExposed(x, y, z) {
    x = Math.floor(x); z = Math.floor(z);
    const c = this.column(x >> 4, z >> 4);
    if (!c) return true;
    const col = c.col, lx = x & 15, lz = z & 15;
    for (let yy = Math.max(0, Math.floor(y) + 1); yy < WORLD_H;) {
      const s = col.secs[yy >> 4];
      if (s.d === null) { if (s.id > 0 && blockOf(s.id).opaque) return false; yy = (yy | 15) + 1; continue; }
      const b = s.get(lx + (lz << 4) + ((yy & 15) << 8));
      if (b > 0 && blockOf(b).opaque) return false;
      yy++;
    }
    return true;
  }
  lightNear(x, y, z, r = 7) {
    for (let dy = -r; dy <= r; dy++) for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
      const b = this.get(x + dx, y + dy, z + dz);
      if (b > 0 && BLOCKS[b].light >= 10 && Math.abs(dx) + Math.abs(dy) + Math.abs(dz) <= r + 3) return true;
    }
    return false;
  }
  // n random voxels per non-uniform section of column cx,cz; fn(x, y, z, id) for each non-air hit
  randomBlocks(cx, cz, n, fn) {
    const c = this.chunks.get(this.key(cx, cz));
    if (!c) return;
    const secs = c.col.secs, R = Math.random;
    for (let s = 0; s < secs.length; s++) {
      const sec = secs[s];
      if (sec.d === null) continue;
      for (let k = 0; k < n; k++) {
        const i = (R() * 4096) | 0, id = sec.get(i);
        if (id) fn(cx * 16 + (i & 15), s * 16 + (i >> 8), cz * 16 + ((i >> 4) & 15), id);
      }
    }
  }
  // memory actually held by loaded block data (bytes), and what flat 16-bit columns would take
  memory() {
    let b = 0; for (const c of this.chunks.values()) b += c.col.bytes();
    return { bytes: b, flat: this.chunks.size * 256 * WORLD_H * 2, columns: this.chunks.size };
  }
}
