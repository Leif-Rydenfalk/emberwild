// Far forest (main thread): every tree of the far tiles as an instance of its REAL voxel model (Leif 2026-12-03,
// docs/FOREST-DIRECTION.md: "it should be the 1:1 real tree ... rendered as the real voxels"; "since we are making a
// voxel game why not take this all the way"). The LOD worker places the trees by the chunk's own flora decisions and
// names each tree's pooled model (lod/forestgen.js, flora/place.js treesFar); the models are a library (lod/treelib.js):
// the chunk's trunk + crown voxels, meshed once by the chunk mesher at 2 or 4 blocks per voxel. Here the library lives
// in one integer texture (array layers of 512 x 512 texels, one 16-byte texel a vertex) and every far tree is a few numbers
// (x, y, z, turn + mirror, model's first vertex, quads): vertex pulling, so ALL far trees are one instanced draw per
// size bucket (models grouped by quad count, ~8 draws), no per-tree objects, no per-tree geometry.
// Drawn with the chunk material itself (lod/farvert.js patch, as the far structures and the surface ring: the real
// atlas tiles, face shading, the LOD projection and fog), crowns solid (the opaque material: no discard, so a tile GPU
// keeps early depth; leaf texture holes take the dark inner-leaf tone the far pass uses elsewhere). Per instance the
// vertex shader drops trees outside the view (one clip test before any fetch) and trees whose chunk is shown (the LOD
// chunk mask: the real tree is there). Hidden where the real-block surface ring shows the same ground.
// Tiles with cells of 8 blocks draw the 2-block voxel model, cells of 16 the 4-block one (a voxel ~1-2 far pixels).
import * as THREE from '../../vendor/three.module.js';
import * as core from '../core/core.js';
import { farVertex } from './farvert.js';
import { FOREST_STRIDE, tileGround } from './forestgen.js';
import { VSTRIDE } from './treelib.js';

const TW = 512, VPL = TW * TW, L0 = 2, LMAX = 8;   // library texture: layers of 262144 vertices (4 MB), 2 at first, doubled when full, up to 8
const B0 = 3, B1 = 12;                           // size buckets: models of up to 2^b quads, b = 3 .. 12
// two buckets an octave (round 2 of the rendering work): capacities 2^b and 1.5 x 2^b, so a model is padded by at most a
// third (on average ~15 %) instead of up to half (~30 % measured: vista 364k drawn for 256k real tree triangles, far
// 553k for 380k). The padding's vertices exit early but are still vertex invocations and triangles for the tiler
const NB = 2 * (B1 - B0) + 1, CAP = Array.from({ length: NB }, (_, i) => (i & 1 ? 3 : 2) << (B0 + (i >> 1) - 1));
const bucketOf = (q) => { let i = 0; while (i < NB - 1 && CAP[i] < q) i++; return i; };
const MAXI = 400000;                             // instances over all buckets
const BORROW_SCAN = 60000;                       // parent trees scanned per refill for near tiles' borrowed lists
const FAR_F4_DIST = 900;                         // horizontal distance (blocks) past which non-exact f=2 trees switch to f=4 when available
const FAR_F4_DIST_SQ = FAR_F4_DIST * FAR_F4_DIST;

// the trees of a forest list inside [x0, x1) x [z0, z1), each re-grounded by gr (NaN: water or a cliff there: dropped)
export function borrowList(L, x0, z0, x1, z1, gr) {
  let n = 0;
  for (let i = 0; i < L.length; i += FOREST_STRIDE) if (L[i] >= x0 && L[i] < x1 && L[i + 2] >= z0 && L[i + 2] < z1) n++;
  const out = new Float32Array(n * FOREST_STRIDE); let o = 0;
  for (let i = 0; i < L.length && o < out.length; i += FOREST_STRIDE) {
    const x = L[i], z = L[i + 2]; if (x < x0 || x >= x1 || z < z0 || z >= z1) continue;
    const y = gr(x, z); if (!(y === y)) continue;
    for (let k = 0; k < FOREST_STRIDE; k++) out[o + k] = L[i + k];
    out[o + 1] = y; o += FOREST_STRIDE;
  }
  return o < out.length ? out.slice(0, o) : out;
}

export const TREE_DECL = `
uniform highp usampler2DArray treeVox;
attribute vec4 ti;   // instance: x, y (base), z (the anchor column's centre), turn + 4 * mirror
attribute vec2 tm;   // instance: the model mesh's first vertex in treeVox, its quads
bool tDead;
`;
export const TREE_PULL = `
  int tq = gl_VertexID / 6, tc = gl_VertexID - tq * 6;
  bool tMir = ti.w > 3.5; int tRot = int(ti.w - (tMir ? 4.0 : 0.0) + 0.5);
  int tk = tMir ? (tc == 1 ? 2 : tc == 2 ? 1 : tc == 4 ? 3 : tc == 5 ? 2 : 0) : (tc == 3 ? 0 : tc == 4 ? 2 : tc == 5 ? 3 : tc);   // mirrored: reversed winding
  // a bucket's spare vertices (models are padded to the bucket's power of two: up to half the invocations) stop before
  // any matrix work; the rest take the chunk/surface mask check and per-tree view test BEFORE texelFetch(treeVox)
  tDead = float(tq) >= tm.y;
  fc = floor(ti.xz / 16.0);
  if (!tDead && farHidden()) tDead = true;
  if (!tDead) {
    vec4 tcp = lodProj * (viewMatrix * vec4(ti.xyz + vec3(0.0, 8.0, 0.0), 1.0));
    float tmg = 22.0 * max(abs(lodProj[0][0]), abs(lodProj[1][1]));
    tDead = tcp.w < -22.0 || abs(tcp.x) > tcp.w + tmg || abs(tcp.y) > tcp.w + tmg;
  }
  if (tDead) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }   // a culled/hidden tree or a bucket's spare vertices: no fetch, no chunk vertex work
  int tv = int(tm.x + 0.5) + tq * 4 + tk;
  uvec4 td = texelFetch(treeVox, ivec3(tv & 511, (tv >> 9) & 511, tv >> 18), 0);
  vec3 tp = vec3(float(td.r & 1023u) - 512.0, float((td.r >> 10) & 4095u) - 1024.0, float(td.r >> 22) - 512.0) * 0.5 - vec3(0.5, 0.0, 0.5);
  if (tMir) tp.z = -tp.z;
  vec2 tr = tRot == 0 ? tp.xz : tRot == 1 ? vec2(-tp.z, tp.x) : tRot == 2 ? -tp.xz : vec2(tp.z, -tp.x);
  vec3 position = vec3(ti.x + tr.x, ti.y + tp.y, ti.z + tr.y);
  vec2 uv = unpackHalf2x16(td.g);
  vec4 lt = vec4(float(td.b & 255u), float((td.b >> 8) & 255u), float((td.b >> 16) & 255u), float(td.b >> 24)) / 255.0;
  vec2 fx = vec2(float(td.a & 255u), float((td.a >> 8) & 255u));
  float tile = float(td.a >> 16);
`;
const GP = 'gl_Position = farHidden() ? vec4(2.0, 2.0, 2.0, 1.0) : lodProj * mv;';
const HOLE = '#ifndef EW_SOLID\n  // The opaque material';
// the chunk vertex shader as the far tree shader -> source or null (the chunk shader lost a line this relies on)
export function treeVertex(vs) {
  const v = farVertex(vs);
  if (!v || !v.includes('attribute vec2 fc;') || !v.includes(GP) || !v.includes('vec3 p = position;')) return null;
  return v.replace('attribute vec2 fc;', 'vec2 fc;').replace('void main() {', TREE_DECL + 'void main() {' + TREE_PULL)
    .replace(GP, 'gl_Position = (tDead || farHidden()) ? vec4(2.0, 2.0, 2.0, 1.0) : lodProj * mv;');
}
// the opaque chunk fragment shader with leaf holes filled (a solid crown, no discard)
export function treeFragment(fs) {
  if (!fs.includes(HOLE)) return null;
  return fs.replace(HOLE, '  if (t.a < 0.5) t = vec4(0.16, 0.2, 0.1, 1.0);   // far trees: a leaf hole takes the dark inner-leaf tone (no discard)\n' + HOLE);
}

// Extract 6 normalized frustum planes [nx, ny, nz, d]*6 from a projection*view Matrix4 (exact Three.js Frustum equations)
const _fvp = new THREE.Matrix4(), _fpl = new Float32Array(24);
function extractPlanes(proj, viewInv, out) {
  _fvp.multiplyMatrices(proj, viewInv);
  const m = _fvp.elements;
  const setP = (i, a, b, c, d) => {
    const l = Math.hypot(a, b, c); const inv = l > 1e-12 ? 1 / l : 0;
    out[i] = a * inv; out[i + 1] = b * inv; out[i + 2] = c * inv; out[i + 3] = d * inv;
  };
  setP(0, m[3] - m[0], m[7] - m[4], m[11] - m[8], m[15] - m[12]);   // right
  setP(4, m[3] + m[0], m[7] + m[4], m[11] + m[8], m[15] + m[12]);   // left
  setP(8, m[3] + m[1], m[7] + m[5], m[11] + m[9], m[15] + m[13]);   // bottom
  setP(12, m[3] - m[1], m[7] - m[5], m[11] - m[9], m[15] - m[13]);  // top
  setP(16, m[3] - m[2], m[7] - m[6], m[11] - m[10], m[15] - m[14]); // far
  setP(20, m[3] + m[2], m[7] + m[6], m[11] + m[10], m[15] + m[14]); // near
  return out;
}

export class FarForest {
  constructor(lod) {
    this.lod = lod;
    this.on = !lod.game.mobile && !/[?&](fartrees|forest)=0(&|$)/.test(globalThis.location?.search || '');
    this.dirty = false; this.stats = { trees: 0, tiles: 0, borrowed: 0, tris: 0, models: 0, libQuads: 0, libPct: 0, draws: 0, full: 0, compacts: 0, evicted: 0, f4Lod: 0, err: null };
    this.slots = new Map(); this.slotList = []; this.libV = 0; this.mat = undefined; this.meshes = [];
    if (!this.on) return;
    this.tex = this.makeTex(L0);
  }
  makeTex(layers, old) {
    const d = new Uint32Array(TW * TW * 4 * layers); if (old) d.set(old.image.data);
    const t = new THREE.DataArrayTexture(d, TW, TW, layers);
    t.format = THREE.RGBAIntegerFormat; t.type = THREE.UnsignedIntType; t.internalFormat = 'RGBA32UI';
    t.minFilter = t.magFilter = THREE.NearestFilter; t.generateMipmaps = false; t.needsUpdate = true;
    if (old) { old.dispose(); if (this.mat) this.mat.uniforms.treeVox.value = t; }
    this.layers = layers;
    return t;
  }
  material() {
    if (this.mat !== undefined) return this.mat;
    const W = this.lod.game.world, L = this.lod.uniforms;
    try {
      const src = W.mats.opaque, vs = treeVertex(src.vertexShader), fs = treeFragment(src.fragmentShader);
      if (!vs || !fs) throw new Error('chunk shader changed');
      const defines = Object.assign({}, src.defines); if (!this.lod.farTiles) delete defines.LV; delete defines.DEPTHONLY; delete defines.FADE;
      defines.FAR_UNDER_SURF = '';
      this.mat = new THREE.ShaderMaterial({ uniforms: Object.assign({}, src.uniforms, { lodProj: L.lodProj, farMask: L.mask, farMaskInfo: L.maskInfo, farFade: { value: 0 }, pxNear: { value: 1e9 }, treeVox: { value: this.tex } }),
        vertexShader: vs, fragmentShader: fs, defines, side: src.side });
    } catch (e) { this.mat = null; this.stats.err = String(e.message || e); }
    return this.mat;
  }
  reset() {
    for (const m of this.meshes) if (m) { m.geometry.instanceCount = 0; m.visible = false; }
    this.slots.clear(); this.slotList = []; this.libV = 0;
    this.stats.trees = 0; this.stats.models = 0; this.stats.libQuads = 0; this.stats.libPct = 0; this.stats.full = 0; this.stats.compacts = 0; this.stats.evicted = 0; this.stats.f4Lod = 0;
  }
  // Evict tree-library meshes no longer referenced by any live LOD tile (or current incoming batch) and compact the
  // surviving meshes in-place from off=0. Prevents `treeVox` (32 MB, 524k quads) saturation (`full=3802` on M1).
  compact(keepSlots = null) {
    if (!this.on || !this.tex) return 0;
    const live = new Set();
    if (keepSlots) for (const si of keepSlots) live.add(si);
    const tiles = this.lod?.tiles;
    if (tiles) {
      for (const t of tiles.values()) {
        const L = t.forest;
        if (L) for (let i = 3; i < L.length; i += FOREST_STRIDE) { const si = L[i]; if (si >= 0) live.add(si); }
        const B = t.forestBorrow?.L;
        if (B) for (let i = 3; i < B.length; i += FOREST_STRIDE) { const si = B[i]; if (si >= 0) live.add(si); }
      }
    }
    const keep = [], evictedKeys = [];
    for (let i = 0; i < this.slotList.length; i++) {
      const s = this.slotList[i];
      if (!s) continue;
      const isLive = live.has(i);
      for (const fk of ['2', '4']) {
        const r = s.f[fk];
        if (!r) continue;
        if (isLive) keep.push({ r, off: r.off, quads: r.quads });
        else { delete s.f[fk]; evictedKeys.push(s.key + '|' + fk); }
      }
    }
    if (!evictedKeys.length) return 0;
    // Ascending old offset guarantees newOff <= oldOff so copyWithin is 100% overlap-safe with zero extra allocation
    keep.sort((a, b) => a.off - b.off);
    const D = this.tex.image.data;
    let newV = 0, newQ = 0, maxChangedLayer = -1;
    for (let i = 0; i < keep.length; i++) {
      const e = keep[i], nv = e.quads * 4;
      if (e.off !== newV) {
        D.copyWithin(newV * 4, e.off * 4, (e.off + nv) * 4);
        e.r.off = newV;
        const lEnd = Math.floor((newV + nv - 1) / VPL);
        if (lEnd > maxChangedLayer) maxChangedLayer = lEnd;
      }
      newV += nv;
      newQ += e.quads;
    }
    const freedV = this.libV - newV;
    this.libV = newV;
    this.stats.libQuads = newQ;
    this.stats.libPct = Math.round((this.libV / (VPL * LMAX)) * 100);
    this.stats.compacts = (this.stats.compacts || 0) + 1;
    this.stats.evicted = (this.stats.evicted || 0) + evictedKeys.length;
    if (maxChangedLayer >= 0) {
      for (let l = 0; l <= maxChangedLayer; l++) this.tex.addLayerUpdate(l);
      this.tex.needsUpdate = true;
    }
    this.dirty = true;
    // Inform LOD workers so if the player flies back to an evicted model, the worker re-sends it cleanly
    const wks = this.lod?.workers;
    if (wks?.length) {
      const msg = { t: 'forestEvict', epoch: this.lod.epoch, keys: evictedKeys };
      for (let i = 0; i < wks.length; i++) wks[i].postMessage(msg);
    }
    return freedV;
  }
  // a library mesh (worker: lod/treelib.js packMesh) into the texture -> { off (first vertex), quads } or null when full
  upload(m, keepSlots = null) {
    const nv = m.quads * 4;
    if (this.libV + nv > VPL * this.layers) {
      if (this.layers < LMAX) {
        this.tex = this.makeTex(Math.min(LMAX, this.layers * 2), this.tex);   // grown: one full upload
      } else {
        this.compact(keepSlots);
        if (this.libV + nv > VPL * this.layers) { this.stats.full++; return null; }
      }
    }
    const off = this.libV;
    this.tex.image.data.set(m.v.subarray(0, nv * VSTRIDE), off * 4);
    for (let l = Math.floor(off / VPL); l <= Math.floor((off + nv - 1) / VPL); l++) this.tex.addLayerUpdate(l);
    this.tex.needsUpdate = true;
    this.libV += nv; this.stats.libQuads += m.quads;
    this.stats.libPct = Math.round((this.libV / (VPL * LMAX)) * 100);
    return { off, quads: m.quads };
  }
  // a far tile's trees arrived (lodworker.js runForest): the new library meshes go to the texture, the tile keeps its
  // trees as (slot, orientation) records; drawn from the next fill
  receive(m, t) {
    if (!this.on) return;
    this.stats.msgs = (this.stats.msgs || 0) + 1; this.stats.got = (this.stats.got || 0) + (m.inst?.length || 0) / FOREST_STRIDE;
    const slotOf = (key) => { let s = this.slots.get(key); if (!s) { s = { i: this.slotList.length, key, f: {} }; this.slots.set(key, s); this.slotList.push(s); this.stats.models = this.slotList.length; } return s; };
    const keepSlots = new Set();
    const map = {};
    for (const id in m.keys) { const si = slotOf(m.keys[id]).i; map[id] = si; keepSlots.add(si); }
    for (const me of m.meshes || []) { const s = slotOf(m.keys[me.id]); if (!s.f[me.f]) { const r = this.upload(me, keepSlots); if (r) s.f[me.f] = r; } }
    if (!t) return;
    const inst = m.inst;
    for (let i = 3; i < inst.length; i += FOREST_STRIDE) inst[i] = map[inst[i]] ?? -1;
    t.forest = inst; t.forestF = m.f; this.dirty = true;
    // take the canopy layer off the tile's heights (the worker baked it in so the forest never went missing before
    // now), once per uploaded layer: a duplicate message never sinks the ground
    const L = m.lift, lod = this.lod;
    if (L && t.ready && !t.preview && t.layer >= 0 && t.layer !== lod.PH && t.liftLayer !== t.layer) {
      const D = lod.hmap.image.data, o = t.layer * L.length * 4;
      for (let k = 0; k < L.length; k++) if (L[k] > 0) D[o + k * 4] -= L[k];
      lod.hmap.addLayerUpdate(t.layer); lod.hmap.needsUpdate = true;
      t.liftLayer = t.layer;
    }
  }
  bucketMesh(b) {
    let me = this.meshes[b];
    if (me) return me;
    const mat = this.material(); if (!mat) return null;
    const q = CAP[b], g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(q * 6 * 3), 3));   // count only (vertex pulling)
    g.setAttribute('ti', new THREE.InstancedBufferAttribute(new Float32Array(1024 * 4), 4).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('tm', new THREE.InstancedBufferAttribute(new Float32Array(1024 * 2), 2).setUsage(THREE.DynamicDrawUsage));
    g.instanceCount = 0;
    me = this.meshes[b] = new THREE.Mesh(g, mat);
    me.frustumCulled = false; me.renderOrder = -8; me.visible = false; me.name = 'farforest' + b; me.matrixAutoUpdate = false;
    this.lod.group.add(me);
    return me;
  }
  // the instance buffers from the shown tiles (lod.js update, when the picked set changes or trees arrive). A shown far
  // tile whose trees are not in yet borrows the trees inside it from a coarser or finer tile that has them (the same
  // trees: placement does not depend on the tile), so a level switch never takes the forest away. Near tiles (cells of
  // 2-4) draw their sprite trees (lod/fartrees.js); until those arrive they borrow the voxel trees too, each set on the
  // near tile's own ground (its height layer), so a tree never vanishes on approach when the tile turns finer.
  fill(picked) {
    if (!this.on) return;
    // the view: tiles outside the view cone are skipped, and every surviving tile's trees are per-tree frustum +
    // chunk/surface-mask culled (Rust/WASM core/src/cull.rs, < 0.2 ms for 40k trees, exact match to farHidden() & TREE_PULL)
    const cam = this.lod.game.camera, V = this._view || (this._view = { x: 0, y: 0, z: 0, a: 0, p: 0, half: Math.PI, mv: -1 });
    const maskVer = (this.lod.surf?.ver || 0) + (this.lod.maskTex?.version || 0);
    if (cam) {
      const e = cam.matrixWorld.elements, fx = -e[8], fy = -e[9], fz = -e[10], a = Math.atan2(fz, fx), pt = Math.asin(Math.max(-1, Math.min(1, fy))), cp = cam.position;
      const half = Math.min(Math.PI, Math.atan(Math.tan((cam.fov || 70) * Math.PI / 360) * (cam.aspect || 1.8)) + 0.35);
      let da = Math.abs(a - V.a); if (da > Math.PI) da = 2 * Math.PI - da;
      const dp = Math.abs(pt - V.p);
      if (da > 0.08 || dp > 0.08 || Math.hypot(cp.x - V.x, cp.z - V.z) > 16 || Math.abs(cp.y - V.y) > 16 || Math.abs(half - V.half) > 0.05 || (fx * fx + fz * fz < 0.04) !== V.down || maskVer !== V.mv) {
        V.x = cp.x; V.y = cp.y; V.z = cp.z; V.a = a; V.p = pt; V.half = half; V.down = fx * fx + fz * fz < 0.04; V.mv = maskVer; this.dirty = true;
      }
    }
    if (!this.dirty) return;
    if (!this.material()) { this.dirty = false; return; }
    this.dirty = false;
    const tFill0 = performance.now();
    const tiles = this.lod.tiles, key = (x, z, s) => s + ':' + x + ':' + z, SL = this.slotList;
    // Frustum planes (lodProj * viewInv) + chunk/surface mask (exact match to farvert.js farHidden() under FAR_UNDER_SURF)
    const lp = this.lod.uniforms?.lodProj?.value;
    const planes = cam && lp && cam.matrixWorldInverse ? extractPlanes(lp, cam.matrixWorldInverse, _fpl) : null;
    const MD = this.lod.maskData, mInfo = this.lod.uniforms?.maskInfo?.value || this.lod.uniforms?.farMaskInfo?.value;
    const mOn = !!(MD && mInfo && mInfo.z > 0 && this.lod.maskX !== undefined);
    const mX = mOn ? this.lod.maskX : 0, mZ = mOn ? this.lod.maskZ : 0, mN = mOn ? (mInfo.z | 0) : 0;
    // Conservative sphere radius: 22 blocks (TREE_PULL reach) + 16 blocks motion/turn hysteresis
    const RAD = 38.0;
    const camX = cam ? cam.position.x : 0, camZ = cam ? cam.position.z : 0;
    const f4DistSq = cam ? FAR_F4_DIST_SQ : 0;
    const useWasm = core.hasForestCull();
    if (useWasm) {
      let mt = this._modTbl;
      if (!mt || mt.length < SL.length * 4) mt = this._modTbl = new Uint32Array(Math.max(256, SL.length * 2) * 4);
      for (let i = 0; i < SL.length; i++) {
        const s = SL[i], o = i * 4, f2 = s?.f?.[2], f4 = s?.f?.[4];
        mt[o] = f2 ? f2.off : 0; mt[o + 1] = f2 ? f2.quads : 0;
        mt[o + 2] = f4 ? f4.off : 0; mt[o + 3] = f4 ? f4.quads : 0;
      }
      core.forestCullBegin(planes, mOn ? MD : null, mX, mZ, mN, mt.subarray(0, SL.length * 4), camX, camZ, f4DistSq);
    }
    const n = new Int32Array(NB), TI = this._ti || (this._ti = []), TM = this._tm || (this._tm = []);
    let total = 0, nt = 0, borrowed = 0, quads = 0, cFrust = 0, cMask = 0, f4Lod = 0;
    const put = (L, f, x0, z0, x1, z1, exact = false) => {
      if (useWasm) { core.forestCullPush(L, f, exact, x0, z0, x1, z1, MAXI, RAD); return; }
      const negR = -RAD, useF4Lod = f === 2 && !exact && f4DistSq > 0;
      for (let i = 0; i < L.length && total < MAXI; i += FOREST_STRIDE) {
        const x = L[i], z = L[i + 2]; if (x < x0 || x >= x1 || z < z0 || z >= z1) continue;
        const y = L[i + 1];
        if (mOn) {
          const cx = Math.floor(x / 16) - mX, cz = Math.floor(z / 16) - mZ;
          if (cx >= 0 && cz >= 0 && cx < mN && cz < mN) { const mi = (cz * mN + cx) * 2; if (MD[mi] >= 255 || MD[mi + 1] >= 255) { cMask++; continue; } }
        }
        if (planes) {
          const cy = y + 8;
          if (planes[0] * x + planes[1] * cy + planes[2] * z + planes[3] < negR ||
              planes[4] * x + planes[5] * cy + planes[6] * z + planes[7] < negR ||
              planes[8] * x + planes[9] * cy + planes[10] * z + planes[11] < negR ||
              planes[12] * x + planes[13] * cy + planes[14] * z + planes[15] < negR ||
              planes[16] * x + planes[17] * cy + planes[18] * z + planes[19] < negR ||
              planes[20] * x + planes[21] * cy + planes[22] * z + planes[23] < negR) { cFrust++; continue; }
        }
        const s = SL[L[i + 3]]; if (!s) continue;
        let r;
        if (useF4Lod && s.f[4] && (x - camX) * (x - camX) + (z - camZ) * (z - camZ) > f4DistSq) { r = s.f[4]; f4Lod++; }
        else r = exact ? s.f[f] : s.f[f] || s.f[f === 2 ? 4 : 2];
        if (!r) continue;   // exact (a near tile): never the coarse 4-block model up close
        if (r.quads > 1 << B1) continue;
        const b = bucketOf(r.quads);
        let A = TI[b], M = TM[b], k = n[b];
        if (!A || A.length < (k + 1) * 4) { const a2 = new Float32Array(Math.max(1024, (k + 1) * 2) * 4), m2 = new Float32Array(a2.length / 2); if (A) { a2.set(A); m2.set(M); } TI[b] = A = a2; TM[b] = M = m2; }
        A[k * 4] = x; A[k * 4 + 1] = y; A[k * 4 + 2] = z; A[k * 4 + 3] = L[i + 4];
        M[k * 2] = r.off; M[k * 2 + 1] = r.quads;
        n[b] = k + 1; total++; quads += r.quads;
      }
    };
    const seen = (t) => {   // the tile's square within the view cone (looking down: all)
      if (!V || V.down || V.half >= Math.PI) return true;
      const cx = t.x + t.size / 2 - V.x, cz = t.z + t.size / 2 - V.z, d = Math.hypot(cx, cz), r = t.size * 0.75 + 32;
      if (d <= r) return true;
      let da = Math.abs(Math.atan2(cz, cx) - V.a); if (da > Math.PI) da = 2 * Math.PI - da;
      return da <= V.half + Math.asin(Math.min(1, r / d));
    };
    let culled = 0, budget = BORROW_SCAN;
    for (const t of picked) {
      if (!t.ready || t.ph) continue;
      if (!seen(t)) { culled++; continue; }
      const S = t.size, x1 = t.x + S, z1 = t.z + S, cell = S / 64, f = cell >= 16 ? 4 : 2;
      if (t.forest) { put(t.forest, t.forestF || f, t.x, t.z, x1, z1); nt++; continue; }
      if (cell <= 4) {   // a near tile: sprites once they are in, until then the forest's trees on this tile's ground
        if (t.trees || t.preview || !(t.layer >= 0) || t.layer === this.lod.PH) { t.forestBorrow = null; continue; }
        let p = null;
        for (let P = S * 2; P <= S * 8 && !p; P *= 2) { const q = tiles.get(key(Math.floor(t.x / P) * P, Math.floor(t.z / P) * P, P)); if (q?.forest) p = q; }
        if (!p) continue;
        let B = t.forestBorrow;
        if (!B || B.src !== p.forest || B.layer !== t.layer || B.hv !== t.hv) {
          if (budget <= 0) { this.dirty = true; continue; }
          budget -= p.forest.length / FOREST_STRIDE;
          const H = this.lod.hmap?.image, T = H?.width; if (!T) continue;
          B = t.forestBorrow = { src: p.forest, layer: t.layer, hv: t.hv, L: borrowList(p.forest, t.x, t.z, x1, z1, tileGround(H.data.subarray(t.layer * T * T * 4, (t.layer + 1) * T * T * 4), T, t.x, t.z, cell, t.box !== false, 4)) };
        }
        put(B.L, 2, t.x, t.z, x1, z1, true); borrowed++;
        continue;
      }
      if (cell > 16) continue;
      let done = false;
      for (let P = S * 2; P <= S * 8 && !done; P *= 2) {
        const p = tiles.get(key(Math.floor(t.x / P) * P, Math.floor(t.z / P) * P, P));
        if (p?.forest) { put(p.forest, f, t.x, t.z, x1, z1); done = true; borrowed++; }
      }
      if (!done) { const h = S / 2; for (const [a, b] of [[0, 0], [h, 0], [0, h], [h, h]]) { const c = tiles.get(key(t.x + a, t.z + b, h)); if (c?.forest) { put(c.forest, f, c.x, c.z, c.x + h, c.z + h); borrowed++; } } }
    }
    if (useWasm) {
      const ws = core.forestCullStats();
      total = ws.total; quads = ws.quads; cFrust = ws.culledFrust; cMask = ws.culledMask; f4Lod = ws.f4Lod || 0;
    }
    let draws = 0, sent = 0;
    for (let b = 0; b < NB; b++) {
      const wb = useWasm ? core.forestCullBucket(b) : null;
      const k = useWasm ? (wb ? wb.k : 0) : n[b];
      sent += k * CAP[b] * 2;
      const me = k ? this.bucketMesh(b) : this.meshes[b];
      if (!me) continue;
      const g = me.geometry;
      if (k) {
        const srcTI = useWasm ? wb.ti : TI[b], srcTM = useWasm ? wb.tm : TM[b];
        for (const [nm, src, w] of [['ti', srcTI, 4], ['tm', srcTM, 2]]) {
          let at = g.attributes[nm];
          if (at.array.length < k * w) { at = new THREE.InstancedBufferAttribute(new Float32Array(Math.ceil(k * 1.5) * w), w).setUsage(THREE.DynamicDrawUsage); g.setAttribute(nm, at); }
          at.array.set(src.subarray(0, k * w)); at.clearUpdateRanges(); at.addUpdateRange(0, k * w); at.needsUpdate = true;
        }
        draws++;
      }
      g.instanceCount = k; me.visible = k > 0;
    }
    const fillMs = performance.now() - tFill0;
    Object.assign(this.stats, { trees: total, tiles: nt, borrowed, tris: quads * 2, sent, draws, culledTiles: culled, culledFrust: cFrust, culledMask: cMask, f4Lod, wasmMs: useWasm ? fillMs : 0 });   // sent: triangles submitted, the buckets' padding included
  }
}
