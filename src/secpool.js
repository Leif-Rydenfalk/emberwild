// Pooled section geometry (cubic chunks, src/world.js): one growable BufferGeometry per material part per region
// (a box of sections, world.js REG_XZ x REG_Y x REG_XZ), each 16^3 section owning a contiguous vertex range in it.
// A section's new mesh is written into its range in place (bufferSubData of just that range at render time, three
// r170 updateRanges); a freed range is zeroed (degenerate quads draw nothing) and reused first-fit. The region draws
// with one draw call per material, or one per visible run when the visibility flood hides some of its sections
// (world.js applyCull). Vertex layout = the worker's section meshes: position 3 x Int16 (1/PS blocks), uv 2f, lt 4u8n, fx 2u8, tile u16,
// ls u16 (light volume slot), born f32 (dither-in clock), wf 2u8 (water shore/depth, translucent part only).
import * as THREE from '../vendor/three.module.js';

// position is Int16 in 1/PS blocks (memory builder 2026-11-29: 12 -> 6 bytes a vertex in the CPU mirror and on the GPU):
// region-local coordinates stay within +-127 blocks, model shapes sit on the 1/16 grid (exact), anything finer moves
// < 1/512 block; world.js scales the region's meshes by 1/PS, so the shaders see the same positions
export const PS = 256;
const SPEC = { position: [3, Int16Array, false], uv: [2, Float32Array, false], lt: [4, Uint8Array, true], fx: [2, Uint8Array, false],
  tile: [1, Uint16Array, false], ls: [1, Uint16Array, false], born: [1, Float32Array, false], wf: [2, Uint8Array, false] };

export class SecPool {
  // names: the attributes this pool carries; index(quads): the shared quad index able to draw that many quads
  constructor(names, index, cap = 2048) {
    this.names = names; this.index = index; this.cap = 0; this.hi = 0; this.free = []; this.geo = null; this.meshes = [];
    this.grows = 0;
    this._make(cap);
  }
  _make(cap) {
    const g = new THREE.BufferGeometry(), old = this.geo;
    for (const n of this.names) {
      const [k, T, norm] = SPEC[n], a = new T(cap * k);
      if (old) a.set(old.attributes[n].array.subarray(0, this.hi * k));
      const at = new THREE.BufferAttribute(a, k, norm); at.setUsage(THREE.DynamicDrawUsage);
      g.setAttribute(n, at);
    }
    g.setIndex(this.index(cap / 4));
    g.setDrawRange(0, (this.hi / 4) * 6);
    if (old) {
      g.boundingSphere = old.boundingSphere;
      for (const [s, c] of old.groups.map(x => [x.start, x.count])) g.addGroup(s, c, 0);
      if (old._md) g._md = old._md;   // world.js applyCull's multi-draw runs (same offsets after a grow)
      old.index = null; old.dispose();   // detach the shared quad index first (disposing would free it on the GPU)
      this.grows++;
    }
    this.geo = g; this.cap = cap;
    for (const m of this.meshes) m.geometry = g;
  }
  // a range of n vertices (n % 4 == 0): first fit among freed ranges, else the end (growing by doubling)
  alloc(n) {
    this.t = performance.now();   // last change (world.js compacts only pools at rest)
    for (let i = 0; i < this.free.length; i++) {
      const f = this.free[i];
      if (f[1] < n) continue;
      const s = f[0];
      if (f[1] === n) this.free.splice(i, 1); else { f[0] += n; f[1] -= n; }
      return s;
    }
    if (this.hi + n > this.cap) { let c = this.cap; while (c < this.hi + n) c = Math.ceil(c * 1.5 / 256) * 256; this._make(c); }   // 1.5x: less slack than doubling (compact trims the rest)
    const s = this.hi; this.hi += n; this.geo.setDrawRange(0, (this.hi / 4) * 6);
    return s;
  }
  // give a range back: zeroed (draws nothing), merged with free neighbours, the end trimmed
  release(s, n) {
    if (!n) return;
    this.t = performance.now();
    const pos = this.geo.attributes.position;
    pos.array.fill(0, s * 3, (s + n) * 3); pos.addUpdateRange(s * 3, n * 3); pos.needsUpdate = true;
    const F = this.free; let i = 0;
    while (i < F.length && F[i][0] < s) i++;
    F.splice(i, 0, [s, n]);
    if (i + 1 < F.length && F[i][0] + F[i][1] === F[i + 1][0]) { F[i][1] += F[i + 1][1]; F.splice(i + 1, 1); }
    if (i > 0 && F[i - 1][0] + F[i - 1][1] === F[i][0]) { F[i - 1][1] += F[i][1]; F.splice(i, 1); i--; }
    const last = F[F.length - 1];
    if (last && last[0] + last[1] === this.hi) { this.hi = last[0]; F.pop(); this.geo.setDrawRange(0, (this.hi / 4) * 6); }
  }
  // write n vertices of src (worker part arrays, any subarray offset sv) at s; positions shifted by off; ls / born filled
  write(s, src, sv, n, off, ls, born) {
    const A = this.geo.attributes;
    const P = A.position.array, sp = src.pos, b = s * 3, e = b + n * 3, so = sv * 3 - b;
    for (let k = b; k < e; k += 3) { P[k] = Math.round((sp[k + so] + off[0]) * PS); P[k + 1] = Math.round((sp[k + so + 1] + off[1]) * PS); P[k + 2] = Math.round((sp[k + so + 2] + off[2]) * PS); }
    const put = (name, arr, k) => { const at = A[name]; if (!at) return; at.array.set(arr.subarray(sv * k, (sv + n) * k), s * k); at.addUpdateRange(s * k, n * k); at.needsUpdate = true; };
    A.position.addUpdateRange(b, n * 3); A.position.needsUpdate = true;
    put('uv', src.uv, 2); put('lt', src.lt, 4); put('fx', src.fx, 2);
    if (A.tile) { if (src.tile) put('tile', src.tile, 1); else this.fill('tile', s, n, 65535); }
    if (A.wf) {
      if (src.wf) put('wf', src.wf, 2);
      else { const w = A.wf.array; for (let k = s * 2; k < (s + n) * 2; k += 2) { w[k] = 200; w[k + 1] = 51; } A.wf.addUpdateRange(s * 2, n * 2); A.wf.needsUpdate = true; }   // calm, 3 deep (no shore data)
    }
    if (A.ls) this.fill('ls', s, n, ls || 0);
    this.fill('born', s, n, born || 0);
  }
  // pack the given ranges ([start, n] in buffer order) to the front of a buffer sized for used vertices (+ 12 %):
  // returns their new starts. A whole new geometry: one full upload of this pool
  compact(ranges, used) {
    const cap = Math.max(256, Math.ceil(used * 1.12 / 256) * 256), old = this.geo, starts = [];
    const g = new THREE.BufferGeometry();
    for (const n of this.names) {
      const [k, T, norm] = SPEC[n], src = old.attributes[n].array, a = new T(cap * k);
      let o = 0;
      for (const [s, c] of ranges) { a.set(src.subarray(s * k, (s + c) * k), o * k); o += c; }
      const at = new THREE.BufferAttribute(a, k, norm); at.setUsage(THREE.DynamicDrawUsage);
      g.setAttribute(n, at);
    }
    let o = 0; for (const [, c] of ranges) { starts.push(o); o += c; }
    this.hi = o; this.free = []; this.cap = cap;
    g.setIndex(this.index(cap / 4)); g.setDrawRange(0, (this.hi / 4) * 6);
    g.boundingSphere = old.boundingSphere;
    old.index = null; old.dispose();
    this.geo = g; for (const m of this.meshes) m.geometry = g;
    return starts;
  }
  fill(name, s, n, v) { const at = this.geo.attributes[name]; if (!at) return; at.array.fill(v, s, s + n); at.addUpdateRange(s, n); at.needsUpdate = true; }
  bytes() { let b = 0; for (const n of this.names) b += this.geo.attributes[n].array.byteLength; return b; }
  dispose() { for (const m of this.meshes) m.parent?.remove(m); this.geo.index = null; this.geo.dispose(); this.meshes = []; }
}
