// 1:1 far structures (Leif 2026-11-29: "real 1:1 castles in the distance, not these ugly LOD castles which are
// blocky"; "preload castles and structures in the distance"). Every castle, tower, village and settlement within
// FAR_R is preloaded by the LOD worker (src/lod/structures.js siteSections: the site's real blocks from plan.emit,
// exactly what chunk generation writes, cached in IndexedDB) and meshed here, a section per slice of main-thread
// time, by the chunk mesher itself (editmesh.js meshLocal, the main thread's atlas tables), merged into one mesh per
// structure and part (opaque, cutout). They draw with the chunk material, patched to the LOD pass: the LOD projection
// (so the LOD terrain hides what stands behind a hill) and hidden section by section where the real chunk is shown.
// Since the far mesh is the same blocks with the same textures, the hand-over to the chunk is invisible.
// Their sites' coarse boxes (src/lod.js fillStructs) are skipped once the mesh is up. Desktop only (phones keep the
// boxes). Budget: MAX_QUADS over all shown structures, nearest landmarks first; farther than FAR_R they are dropped.
import * as THREE from '../../vendor/three.module.js';
import { meshLocal, tablesFor } from '../editmesh.js';
import { BLOCKS } from '../blocks.js';
import * as TX from '../textures.js';

export const FAR_R = 3072;                 // blocks: sites preloaded and shown out to here (a block is ~0.2 px there)
const MAX_QUADS = 1500000;                 // over all shown far structures (~3 M triangles)
const GRID = 64;                           // cover grid cell (blocks) for the box skip test

const FAR_DECL = `
attribute vec2 fc;                        // chunk x, z of the vertex's section
uniform mat4 lodProj;
uniform highp sampler2D farMask;
uniform vec3 farMaskInfo;
bool farHidden() {
  ivec2 c = ivec2(fc) - ivec2(farMaskInfo.xy);
  int n = int(farMaskInfo.z);
  if (c.x < 0 || c.y < 0 || c.x >= n || c.y >= n) return false;
  return texelFetch(farMask, c, 0).r > 0.999;
}
`;

export class FarStructs {
  constructor(lod) {
    this.lod = lod; this.enabled = !lod.game.mobile && !new URLSearchParams(location.search).has('nofarstruct');
    this.sites = new Map();                // key -> { key, x0, z0, x1, z1, meshes, quads, d }
    this.pending = []; this.cur = null; this.quads = 0; this.grid = new Map(); this.index = null; this._mats = undefined;
    this.stats = { got: 0, shown: 0, quads: 0, meshMs: 0, failed: 0, err: null };
  }
  reset() {
    for (const s of this.sites.values()) this.drop(s);
    this.sites.clear(); this.pending = []; this.cur = null; this.quads = 0; this.grid.clear(); this.lastWant = null;
  }
  // the chunk material, patched for the LOD pass; null when the world's shader no longer has the expected lines (the
  // coarse boxes stay then)
  mats() {
    if (this._mats !== undefined) return this._mats;
    const W = this.lod.game.world, L = this.lod.uniforms;
    try {
      const mk = (src) => {
        const A = 'gl_Position = projectionMatrix * mv;';
        let vs = src.vertexShader;
        if (!vs.includes(A) || !vs.includes('void main() {')) throw new Error('chunk shader changed');
        vs = vs.replace('void main() {', FAR_DECL + 'void main() {').replace(A, 'gl_Position = farHidden() ? vec4(2.0, 2.0, 2.0, 1.0) : lodProj * mv;');
        const defines = Object.assign({}, src.defines); delete defines.LV; delete defines.DEPTHONLY;
        return new THREE.ShaderMaterial({ uniforms: Object.assign({}, src.uniforms, { lodProj: L.lodProj, farMask: L.mask, farMaskInfo: L.maskInfo }),
          vertexShader: vs, fragmentShader: src.fragmentShader, defines, side: src.side });
      };
      this._mats = { opaque: mk(W.mats.opaque), cutout: mk(W.mats.cutout) };
    } catch (e) { this._mats = null; this.stats.err = String(e.message || e); }
    return this._mats;
  }
  // what the worker should preload: sent when the player moved a good way or turned (worker 0 does structure work)
  want(px, pz, fx, fz, worker, epoch) {
    if (!this.enabled || !worker) return;
    const w = this.lastWant;
    if (w && Math.hypot(px - w.x, pz - w.z) < 256 && fx * w.fx + fz * w.fz > 0.7) return;
    this.lastWant = { x: px, z: pz, fx, fz };
    worker.postMessage({ t: 'sites', epoch, want: { x: px, z: pz, r: FAR_R, fx, fz }, have: [...this.sites.keys()] });
    // out of range: dropped (the worker sends them again when they come back into range on a later want)
    for (const s of [...this.sites.values()]) if (Math.hypot((s.x0 + s.x1) / 2 - px, (s.z0 + s.z1) / 2 - pz) > FAR_R * 1.3) { this.drop(s); this.sites.delete(s.key); this.lod.structDirty = true; }
  }
  receive(m) {
    if (!this.enabled) return;
    if (m.err || !m.ids) { this.stats.failed++; if (m.err) this.stats.err = m.err; return; }
    this.stats.got++;
    if (!this.sites.has(m.key)) this.pending.push(m);
  }
  // mesh for up to ms of main-thread time per frame (a section is ~0.5-1.5 ms)
  pump(ms, px, pz) {
    if (!this.enabled || (!this.cur && !this.pending.length) || !this.mats()) return;
    const t0 = performance.now();
    while (performance.now() - t0 < ms) {
      if (!this.cur) {
        if (!this.pending.length) break;
        // nearest first
        let bi = 0, bd = 1e18;
        for (let i = 0; i < this.pending.length; i++) { const m = this.pending[i], d = Math.hypot((m.x0 + m.x1) / 2 - px, (m.z0 + m.z1) / 2 - pz); if (d < bd) { bd = d; bi = i; } }
        const m = this.pending.splice(bi, 1)[0];
        if (this.quads > MAX_QUADS) { this.pending.push(m); break; }
        this.cur = this.begin(m);
      }
      const c = this.cur;
      if (c.i < c.n) this.meshOne(c);
      else { this.finish(c); this.cur = null; }
    }
    this.stats.meshMs += performance.now() - t0;
  }
  begin(m) {
    const n = m.secs.length / 3, look = new Map();
    let mx = Infinity, mz = Infinity;
    for (let i = 0; i < n; i++) { const sx = m.secs[i * 3], sy = m.secs[i * 3 + 1], sz = m.secs[i * 3 + 2]; look.set((sx * 4096 + sz) * 64 + sy, i * 4096); mx = Math.min(mx, sx); mz = Math.min(mz, sz); }
    const ids = m.ids, lit = m.lit;
    const getId = (x, y, z) => { const o = look.get(((x >> 4) * 4096 + (z >> 4)) * 64 + (y >> 4)); return o === undefined ? 0 : ids[o + (x & 15) + ((z & 15) << 4) + ((y & 15) << 8)]; };
    // outdoors: full sky light; block light from the site's own lamps (structures.js siteLight)
    const getLight = lit ? (x, y, z) => { const o = look.get(((x >> 4) * 4096 + (z >> 4)) * 64 + (y >> 4)); return o === undefined ? 240 : 240 | lit[o + (x & 15) + ((z & 15) << 4) + ((y & 15) << 8)]; } : () => 240;
    return { m, n, i: 0, getId, getLight, ox: mx * 16, oz: mz * 16, parts: { opaque: [], cutout: [] } };
  }
  meshOne(c) {
    const sec = c.m.secs, i = c.i++, sx = sec[i * 3], sy = sec[i * 3 + 1], sz = sec[i * 3 + 2];
    const tb = tablesFor(BLOCKS, TX.COLS || 32, TX.ATLAS_ROWS || TX.COLS || 32);
    let r = null;
    try { r = meshLocal(c.getId, c.getLight, sx, sy, sz, tb, 0); } catch (e) { this.stats.err = String(e.message || e); }
    if (!r) return;
    for (const k of ['opaque', 'cutout']) if (r[k] && r[k].v) c.parts[k].push([r[k], sx, sy, sz]);
  }
  finish(c) {
    const mats = this.mats(), m = c.m, meshes = [];
    let quads = 0;
    for (const k of ['opaque', 'cutout']) {
      const list = c.parts[k]; if (!list.length) continue;
      const v = list.reduce((a, [p]) => a + p.v, 0), p0 = list[0][0];
      const pos = new Float32Array(v * 3), uv = new Float32Array(v * 2), lt = new p0.lt.constructor(v * 4), fx = new p0.fx.constructor(v * 2), fc = new Float32Array(v * 2);
      let o = 0;
      for (const [p, sx, sy, sz] of list) {
        const dx = sx * 16 - c.ox, dy = sy * 16, dz = sz * 16 - c.oz;
        for (let j = 0; j < p.v; j++) { pos[(o + j) * 3] = p.pos[j * 3] + dx; pos[(o + j) * 3 + 1] = p.pos[j * 3 + 1] + dy; pos[(o + j) * 3 + 2] = p.pos[j * 3 + 2] + dz; fc[(o + j) * 2] = sx; fc[(o + j) * 2 + 1] = sz; }
        uv.set(p.uv, o * 2); lt.set(p.lt, o * 4); fx.set(p.fx, o * 2);
        o += p.v;
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      g.setAttribute('lt', new THREE.BufferAttribute(lt, 4, true));
      g.setAttribute('fx', new THREE.BufferAttribute(fx, 2, false));
      g.setAttribute('fc', new THREE.BufferAttribute(fc, 2));
      g.setIndex(this.indexFor(v / 4)); g.setDrawRange(0, (v / 4) * 6);
      const cx = (m.x0 + m.x1) / 2 - c.ox, cz = (m.z0 + m.z1) / 2 - c.oz, cy = (m.y0 + m.y1) / 2;
      g.boundingSphere = new THREE.Sphere(new THREE.Vector3(cx, cy, cz), Math.hypot(m.x1 - m.x0, m.z1 - m.z0, m.y1 - m.y0) / 2 + 2);
      const mesh = new THREE.Mesh(g, mats[k]);
      mesh.position.set(c.ox, 0, c.oz); mesh.matrixAutoUpdate = false; mesh.updateMatrix();
      mesh.renderOrder = -8; mesh.frustumCulled = true;
      this.lod.group.add(mesh); meshes.push(mesh); quads += v / 4;
    }
    const s = { key: m.key, x0: m.x0, z0: m.z0, x1: m.x1, z1: m.z1, meshes, quads, lights: m.lights && m.lights.length ? m.lights : null };
    this.sites.set(m.key, s); this.quads += quads;
    if (meshes.length) { this.cover(s, true); this.lod.structDirty = true; }
    this.stats.shown = this.sites.size; this.stats.quads = this.quads;
  }
  indexFor(quads) {
    if (!this.index || this.index.count < quads * 6) {
      let n = 1 << 14; while (n < quads) n <<= 1;
      const a = new Uint32Array(n * 6);
      for (let k = 0; k < n; k++) { const o = k * 4, j = k * 6; a[j] = o; a[j + 1] = o + 1; a[j + 2] = o + 2; a[j + 3] = o; a[j + 4] = o + 2; a[j + 5] = o + 3; }
      this.index = new THREE.BufferAttribute(a, 1);
    }
    return this.index;
  }
  drop(s) {
    for (const mesh of s.meshes) { this.lod.group.remove(mesh); mesh.geometry.index = null; mesh.geometry.dispose(); }
    this.quads -= s.quads; s.meshes = []; this.cover(s, false);
    this.stats.shown = this.sites.size; this.stats.quads = this.quads;
  }
  cover(s, on) {
    for (let gz = Math.floor(s.z0 / GRID); gz <= Math.floor(s.z1 / GRID); gz++) for (let gx = Math.floor(s.x0 / GRID); gx <= Math.floor(s.x1 / GRID); gx++) {
      const k = gx * 65536 + gz; let a = this.grid.get(k);
      if (on) { if (!a) this.grid.set(k, a = []); a.push(s); } else if (a) { const i = a.indexOf(s); if (i >= 0) a.splice(i, 1); if (!a.length) this.grid.delete(k); }
    }
  }
  // a coarse structure box at (x, z) belongs to a site shown as its real mesh: skip it
  covers(x, z) {
    if (!this.grid.size) return false;
    const a = this.grid.get(Math.floor(x / GRID) * 65536 + Math.floor(z / GRID));
    if (a) for (const s of a) if (x >= s.x0 - 1 && x <= s.x1 + 1 && z >= s.z0 - 1 && z <= s.z1 + 1) return true;
    return false;
  }
}
