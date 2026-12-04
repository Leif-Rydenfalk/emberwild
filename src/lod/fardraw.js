// Drawing far detail (main thread): meshes the LOD worker built from real blocks (src/lod/farmesh.js) for the 1:1 far
// structures (farstruct.js) and the surface ring (farsurf.js). Shared here:
// - materials: the chunk material patched for the LOD pass (farvert.js), steady (no dither) and fading variants
//   (dither in / out by a per-mesh farFade, drawn with a small depth bias so a fading-in mesh wins over the one it
//   replaces and over the LOD terrain under it: no z-fighting while two versions overlap)
// - upload staging: a new version's buffers go to the GPU a slice per frame (drawn with an empty range once, which
//   uploads them), so a big castle never stalls a frame; it shows only when all of it is on the GPU
// - hand-over: the old version stays until the new one is uploaded, then the two cross-fade (complementary dither)
//   over FADE_S and the old one is freed. Nothing ever disappears before its replacement is there.
import * as THREE from '../../vendor/three.module.js';
import { farVertex, farFragment, farSkyFragment } from './farvert.js';
// round 12 (perf builder: Math.hypot allocates on every call in V8, 24-46 MB/s of garbage in flight): sqrt in the per-frame paths
const hypR = (a, b, c = 0) => Math.sqrt(a * a + b * b + c * c);

export const FADE_S = 0.25;   // = lod.js FADE_MS / 1000 (the shared fadeS uniform the far materials dither by)
const SPLIT_Q = 16384;                      // quads per mesh (one uploads per frame slice: ~1.4 MB at 22 B a vertex, ~1-2 ms on the M1)
const STAGE_Q = 16384;                      // quads uploaded per frame (frame-rate builder 2026-11-29: was 48000, ~6 MB, a 5+ ms frame on the M1)
let INDEX = null;
function indexFor(quads) {
  if (!INDEX || INDEX.count < quads * 6) {
    let n = 1 << 14; while (n < quads) n <<= 1;
    const a = new Uint32Array(n * 6);
    for (let k = 0; k < n; k++) { const o = k * 4, j = k * 6; a[j] = o; a[j + 1] = o + 1; a[j + 2] = o + 2; a[j + 3] = o; a[j + 4] = o + 2; a[j + 5] = o + 3; }
    INDEX = new THREE.BufferAttribute(a, 1);
  }
  return INDEX;
}

function freeArray() { this.array = null; }

// round 12: one shared uniform, so a page can A/B it live (game.lod.fdraw FAR_LEAF.value)
export const FAR_LEAF = { value: /[?&]farleaf=1(&|$)/.test(globalThis.location?.search || '') ? 1 : 0 };   // off by default (?farleaf=1): the A/B on debian (r12/g0) showed no clear gain
export class FarDraw {
  constructor(lod) { this.lod = lod; this._mats = undefined; this.stage = []; this.fades = []; this.err = null; this.farLeaf = FAR_LEAF; }
  // { opaque, cutout } x { steady, fade } for structures (hidden under the surface ring too: under = true) and for
  // the ring itself; null when the chunk shader no longer has the lines farvert.js relies on
  mats() {
    if (this._mats !== undefined) return this._mats;
    const W = this.lod.game.world, L = this.lod.uniforms;
    try {
      const mk = (src, under, fade) => {
        const vs = farVertex(src.vertexShader);
        let fs = fade ? farFragment(src.fragmentShader) : src.fragmentShader;
        if (!vs || !fs) throw new Error('chunk shader changed');
        if (src !== W.mats.water) fs = farSkyFragment(fs);   // 1:1 castles & surface ring fog toward baked skyTex like LOD terrain
        const defines = Object.assign({}, src.defines); if (!this.lod.farTiles) delete defines.LV; delete defines.DEPTHONLY;   // LV kept: tile-encoded faces (farmesh.js), vertex-lit (vSh > 0 skips the volume)
        if (fade) { delete defines.EW_SOLID; defines.FADE = ''; }
        if (under) defines.FAR_UNDER_SURF = '';
        if (FAR_LEAF.value) defines.FARLEAF = '';   // round 12: ?farleaf=1: leaves drawn as solid crowns in the far pass (world.js FRAG; uniform farLeaf); off: the shader source is unchanged
        // round 10: pxNear 1e9 (alpha 1). The chunk shader writes alpha 0 beyond pxNear (64 blocks: the main pass's pixel-art mask,
        // post.js pxArt); in the far pass alpha 0 marks 'no far content' (lod.js renderFar clears to alpha 0 and the composite
        // keys on it), so every ring patch and far site beyond 64 blocks (all of them) composited as empty over its own depth:
        // the near-white sheets where the ring stood (the sky / haze colour), the white sea stacks, castles lost in the haze.
        // The far pass has its own pixel-art filter (lod.js renderFar).
        const m = new THREE.ShaderMaterial({ uniforms: Object.assign({}, src.uniforms, { lodProj: L.lodProj, farMask: L.mask, farMaskInfo: L.maskInfo, farFade: { value: 0 }, pxNear: { value: 1e9 }, farLeaf: FAR_LEAF, farSkyTex: L.skyTex, farSkyOn: L.skyTexOn }),
          vertexShader: vs, fragmentShader: fs, defines, side: src.side, transparent: src.transparent, depthWrite: src.depthWrite });
        if (src === W.mats.water) {
          // the ring's water (farmesh.js): the same screen copy as the chunk water (World.grabScene, once a frame), its
          // floor's depth decoded with the LOD projection (near 2) that drew it
          // round 10: no screen copy here. The far pass draws into its own target (lod.js farRT), so World.grabScene (only the
          // composer's targets) set the shared sceneOn to 0 for the frame when the far pass ran first (the chunk water lost its
          // copy) and, when it ran after, the ring water composed its floor from the main scene's copy and depth at other pixels:
          // the ring's seas, lakes and sea stacks drawn near-white (debian, 30+ patches). Its own sceneOn = 0: the ring water blends
          m.uniforms.sceneZ = { value: new THREE.Vector2() };
          m.uniforms.sceneOn = { value: 0 };
          m.uniforms.skyPr = L.skyTex; m.uniforms.skyPrOn = L.skyTexOn;
          m.onBeforeRender = () => { const e = L.lodProj.value.elements; m.uniforms.sceneZ.value.set(e[10], e[14]); };
        }
        if (fade) { m.polygonOffset = true; m.polygonOffsetFactor = -1; m.polygonOffsetUnits = -4; }
        return m;
      };
      const set = (under) => ({ opaque: mk(W.mats.opaque, under, false), cutout: mk(W.mats.cutout, under, false), opaqueF: mk(W.mats.opaqueFade || W.mats.opaque, under, true), cutoutF: mk(W.mats.cutout, under, true), water: mk(W.mats.water, under, false), waterF: mk(W.mats.water, under, true) });
      this._mats = { struct: set(true), surf: set(false) };
    } catch (e) { this._mats = null; this.err = String(e.message || e); }
    return this._mats;
  }
  // meshes (not yet in the scene) of a worker result: parts { opaque, cutout } with { v, pos, uv, lt, fx, fc }, at
  // (ox, 0, oz); bounds { x0, y0, z0, x1, y1, z1 } for culling; kind 'struct' | 'surf'
  build(parts, ox, oz, bounds, kind) {
    const M = this.mats(); if (!M || !parts) return [];
    const set = M[kind], out = [];
    const cx = (bounds.x0 + bounds.x1) / 2 - ox, cz = (bounds.z0 + bounds.z1) / 2 - oz, cy = (bounds.y0 + bounds.y1) / 2;
    const r = hypR(bounds.x1 - bounds.x0, bounds.y1 - bounds.y0, bounds.z1 - bounds.z0) / 2 + 4;
    for (const k of ['opaque', 'cutout', 'water']) {
      const p = parts[k]; if (!p || !p.v) continue;
      const quads = p.v / 4;
      for (let q0 = 0; q0 < quads; q0 += SPLIT_Q) {
        const n = Math.min(SPLIT_Q, quads - q0), v0 = q0 * 4, v1 = v0 + n * 4;
        const g = new THREE.BufferGeometry();
        // compact formats (farmesh.js packPart): Int16 positions in 1/ps blocks (the mesh scales by 1/ps), half-float uvs
        g.setAttribute('position', new THREE.BufferAttribute(p.pos.subarray(v0 * 3, v1 * 3), 3));
        g.setAttribute('uv', p.uvh ? new THREE.Float16BufferAttribute(p.uv.subarray(v0 * 2, v1 * 2), 2) : new THREE.BufferAttribute(p.uv.subarray(v0 * 2, v1 * 2), 2));
        g.setAttribute('lt', new THREE.BufferAttribute(p.lt.subarray(v0 * 4, v1 * 4), 4, true));
        g.setAttribute('fx', new THREE.BufferAttribute(p.fx.subarray(v0 * 2, v1 * 2), 2, false));
        g.setAttribute('fc', new THREE.BufferAttribute(p.fc.subarray(v0 * 2, v1 * 2), 2, false));
        if (p.tile) g.setAttribute('tile', new THREE.BufferAttribute(p.tile.subarray(v0, v1), 1, false));
        if (k === 'water') g.setAttribute('wf', new THREE.BufferAttribute(new Uint8Array((v1 - v0) * 2).map((_, i) => (i & 1 ? 51 : 200)), 2, false));   // calm, 3 deep, off shore (no shore data out here)
        for (const a of Object.values(g.attributes)) a.onUpload(freeArray);   // the GPU has it: no second copy in the JS heap
        g.setIndex(indexFor(n)); g.setDrawRange(0, 0);
        const ps = p.ps || 1;
        g.boundingSphere = new THREE.Sphere(new THREE.Vector3(cx * ps, cy * ps, cz * ps), r * ps);
        const mesh = new THREE.Mesh(g, set[k + 'F']);
        mesh.userData = { part: k, set, quads: n, fade: 0, box: [bounds.x0, bounds.z0, bounds.x1, bounds.z1, bounds.y1] };   // box: world bounds for horizon occlusion (lod.js horizon)
        if (p.runs) {   // the chunk runs inside this mesh (farmesh.js; quads local to it): lod.js hideUnder skips shown chunks
          const R = p.runs, X = p.runx, rr = [], rx = X ? [] : null;   // runx: per run its face direction and nearest plane (farmesh.js; lod.js runCull)
          for (let i = 0, j = 0; i < R.length; i += 4, j += 2) { const a0 = Math.max(R[i + 2], q0), a1 = Math.min(R[i + 2] + R[i + 3], q0 + n); if (a1 > a0) { rr.push(R[i], R[i + 1], a0 - q0, a1 - a0); if (rx) rx.push(X[j], X[j + 1]); } }
          mesh.userData.runs = rr; mesh.userData.runx = rx;
        }
        mesh.position.set(ox, 0, oz); if (ps !== 1) mesh.scale.setScalar(1 / ps); mesh.matrixAutoUpdate = false; mesh.updateMatrix();
        mesh.userData.bytes = (v1 - v0) * ((ps !== 1 ? 6 : 12) + (p.uvh ? 4 : 8) + 4 + 2 + 4 + (p.tile ? 2 : 0) + (k === 'water' ? 2 : 0));
        mesh.renderOrder = -8; mesh.frustumCulled = false;
        mesh.onBeforeRender = onFade;
        out.push(mesh);
      }
    }
    return out;
  }
  // a new version: staged (uploaded a slice per frame), then cross-faded with old (meshes it replaces, may be empty);
  // done(meshes) runs when the new version starts showing
  show(meshes, old, done) { this.stage.push({ meshes, old: old || [], done, i: 0, up: [] }); }
  // drop meshes: dithered out, then freed
  hide(meshes, now = performance.now() / 1000) {
    if (!meshes.length) return;
    for (const m of meshes) { const s = m.userData.set; m.material = s[m.userData.part + 'F']; m.userData.fade = -now; m.renderOrder = -8; }
    this.fades.push({ out: meshes, inn: [], t: now });
  }
  // per frame: upload budget, fades
  pump(now = performance.now() / 1000) {
    const group = this.lod.group;
    let budget = STAGE_Q;
    while (this.stage.length && budget > 0) {
      const s = this.stage[0];
      // meshes uploaded last frame are on the GPU now
      if (s.i >= s.meshes.length && !s.pending) {
        this.stage.shift();
        for (const m of s.meshes) { m.geometry.setDrawRange(0, m.userData.quads * 6); m.frustumCulled = true; m.userData.fade = now; m.renderOrder = -7.95; }
        for (const m of s.old) { const st = m.userData.set; m.material = st[m.userData.part + 'F']; m.userData.fade = -now; m.renderOrder = -8; }
        this.fades.push({ out: s.old, inn: s.meshes, t: now });
        s.done?.(s.meshes);
        continue;
      }
      if (s.pending) { s.pending = false; break; }                  // one frame for the upload to happen
      while (s.i < s.meshes.length && budget > 0) { const m = s.meshes[s.i++]; group.add(m); budget -= m.userData.quads; }
      s.pending = true;
      break;
    }
    if (this.fades.length) this.fades = this.fades.filter(f => {
      if (now - f.t < FADE_S) return true;
      for (const m of f.out) { group.remove(m); m.geometry.index = null; m.geometry.dispose(); }
      for (const m of f.inn) { if (!m.parent || m.userData.fade < 0) continue; m.material = m.userData.set[m.userData.part]; m.userData.fade = 0; m.renderOrder = -8; }
      return false;
    });
  }
  // a staged version that is no longer wanted (its site or patch dropped before it showed)
  cancel(meshes) {
    for (const s of this.stage) if (s.meshes === meshes) { s.meshes = []; s.old = []; s.done = null; }
    for (const m of meshes) { this.lod.group.remove(m); m.geometry.index = null; m.geometry.dispose(); }
  }
  dispose(meshes) { for (const m of meshes) { this.lod.group.remove(m); m.geometry.index = null; m.geometry.dispose(); } }
  reset() {
    for (const s of this.stage) this.cancel(s.meshes);
    for (const f of this.fades) for (const m of [...f.out, ...f.inn]) { this.lod.group.remove(m); m.geometry.index = null; m.geometry.dispose(); }
    this.stage = []; this.fades = [];
  }
}
function onFade(r, s, c, g, mat) {
  const u = mat.uniforms.farFade;
  if (u && u.value !== this.userData.fade) { u.value = this.userData.fade; mat.uniformsNeedUpdate = true; }
}
