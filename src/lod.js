// Far terrain, Distant Horizons style (Leif 2026-11-29: "never a coarse heightfield: generate the chunks but at lower
// resolution far away ... render the complete world at huge scales"). A quadtree of sections around the player from
// where the 1:1 surface ring ends out to RANGE blocks; a section is 64 x 64 cell columns of 2^L blocks (2 .. 512),
// generated in the LOD worker by the real generator's surface-only path (src/lod/secgen.js: ground layers, cliffs,
// water, the real trees as voxels near, the forest canopy far, roads), downsampled level by level, and meshed there as
// voxel boxes with hidden-face removal and greedy merge (src/lod/secmesh.js). Here each section is one mesh (one draw
// call), uploaded within a per-frame budget, frustum-culled, drawn with the section shader (src/lod/shaders.js SEC_*:
// the chunk shader's light model, fog and sky). Seamless: a section replacing others dithers in while the ones it
// replaces dither out with the complementary pattern; a quad is hidden where its chunk is loaded (after the chunk's
// own fade-in) or the surface ring shows it (the chunk mask, red / green). Section data is cached in IndexedDB by the
// worker, so a revisit meshes at once. Order: coarse levels first (the horizon in seconds), then nearest to where the
// player will be in ~2 s, what the camera faces before what lies behind.
// Depth: the LOD draws right after the sky with its own near/far projection (full precision to 32 km), then depth is
// cleared and the voxel world draws over it.
import * as THREE from '../vendor/three.module.js';
import { N, TREE_C } from './lodworker.js';
import { WorldGen, SEA } from './worldgen.js';
import { importSource } from './mcimport/blend.js';
import { SEC_VERT, SEC_FRAG, SEC_FADE_FRAG, STRUCT_VERT, STRUCT_FRAG, LIGHT_VERT, LIGHT_FRAG } from './lod/shaders.js';
import { structGeometry } from './lod/geometry.js';
import { BOX_F } from './lod/structures.js';
import { farEntityBoxes, registerFarProvider } from './lod/farents.js';
export { registerFarProvider };   // other systems feed far entities (villagers, animals, raids): see src/lod/farents.js
import { blockColours, blockTintKinds } from './lod/blockcolors.js';
import { FarStructs } from './lod/farstruct.js';   // castles, towers, villages as their real blocks out to 3 km
import { FarSurface } from './lod/farsurf.js';     // the real-block surface ring beyond the chunks (terrain, trees, paths)
import { sectionSteps, setSectionColours } from './lod/secgen.js';
import { meshSection, quadIndex } from './lod/secmesh.js';

const MIN = 128;                  // smallest section edge (blocks): 64 cells of 2 blocks
const ROOT = MIN << 8;            // 32768: root section, 512 blocks per cell (levels: cells 2, 4, 8 ... 512)
let RANGE = 32768;                // view distance of far terrain (blocks; fog-limited; ?lodrange=N, phones/tablets less)
const MAX_STRUCT = 40000;         // structure boxes drawn (near sections first); the far entities (farents.js) share the buffer
const FADE_S = 0.5;               // section cross-fade (s); chunk hand-over ramps over FADE_MS
export const FADE_MS = 600;
let STRUCT_RANGE = 16384;         // structures (real silhouettes, night lights) out to this distance; phones/tablets less
// split a node while player distance < SPLIT * size: every cell size its own ring (desktop 2 blocks to ~384, 4 to 768,
// 8 to 1 km, 16 to 1.5 km, 32 to 2 km, 64 to 4 km ...; Leif 2026-11-29 "it has to be more gradual"); ?lodsplit=N
let SPLIT_N = 1.5;
const SPLIT = (s) => s <= 512 ? SPLIT_N : s <= 1024 ? Math.max(0.5, SPLIT_N * 0.667) : s <= 2048 ? Math.max(0.5, SPLIT_N * 0.5) : 0.5;
let MAX_SECS = 320;               // sections kept on the GPU (LRU; ~1-2 MB each)
let UP_BYTES = 3 << 20;           // upload budget a frame (bytes of vertex data), so the chunks never starve
const MASK = 96;                  // chunk mask texture edge (chunks): r = chunk shown (ramp), g = surface ring shown (ramp)

export class Lod {
  constructor(game) {
    this.game = game;
    if (game.mobile) { SPLIT_N = 0.75; RANGE = game.mobile.lodRange || RANGE; MAX_SECS = game.mobile.lodLayers || 140; STRUCT_RANGE = Math.min(STRUCT_RANGE, RANGE / 2); UP_BYTES = 1 << 20; }
    const qs = new URLSearchParams(location.search);
    const qr = +qs.get('lodrange'); if (qr >= 2048) RANGE = Math.min(ROOT, qr);
    const qp = +qs.get('lodsplit'); if (qp >= 0.5 && qp <= 4) SPLIT_N = qp;
    this.baseRange = RANGE;   // Options 'Far View range' scales this (setRange)
    this.enabled = !qs.has('nolod');
    this.treeC = game.mobile ? 4 : TREE_C;   // sections with cells up to this many blocks get the real-tree pass
    const wu0 = game.world.uniforms, su = game.sky.u;
    // every chunk uniform the LOD shares, with a stand-in where another builder's edit left one out (a missing
    // uniform object would throw inside the renderer and take the whole frame down)
    const need = { daylight: 1, skyLight: new THREE.Color(1, 0.97, 0.9), ambient: new THREE.Color(0.05, 0.05, 0.08), fogNear: 0, fogFar: 32768, vibrance: 1, time: 0, keyDir: new THREE.Vector3(0, 1, 0), keyRad: new THREE.Color(1.9, 1.7, 1.4),
      exposure: 0.42, toneInline: 1, hfog: 0.0025, hfogH: 35, fogK: 1, scatterK: 1, fogColor: new THREE.Color(0.6, 0.8, 1), fogSky: 1, wet: 0 };
    const wu = {}; for (const k in need) wu[k] = wu0[k] || (wu0[k] = { value: need[k] });
    this.maskData = new Uint8Array(MASK * MASK * 2);
    this.maskTex = new THREE.DataTexture(this.maskData, MASK, MASK, THREE.RGFormat, THREE.UnsignedByteType);
    this.maskTex.magFilter = this.maskTex.minFilter = THREE.NearestFilter; this.maskTex.unpackAlignment = 2; this.maskTex.needsUpdate = true;   // RG8: 0..255 -> 0..1 in the shader
    this.uniforms = {
      daylight: wu.daylight, skyLight: wu.skyLight, ambient: wu.ambient, fogNear: wu.fogNear, fogFar: wu.fogFar,
      vibrance: wu.vibrance, time: wu.time, skyTop: su.top, skyHor: su.horizon, sunDir: su.sunDir, sunCol: su.sunCol,
      keyDir: wu.keyDir, keyRad: wu.keyRad, exposure: wu.exposure, toneInline: wu.toneInline, hfog: wu.hfog, hfogH: wu.hfogH, fogK: wu.fogK, scatterK: wu.scatterK,   // HDR (world.uniforms, fed by sky.js)
      fogColor: wu.fogColor, fogSky: wu.fogSky, wet: wu.wet,   // the chunk shader's remaining fog / weather terms (shared objects: the lighting builder's changes in sky.js reach both shaders)
      evilTex: wu.evilTex, evilOrg: wu.evilOrg, evilSpan: wu.evilSpan, evilOn: wu.evilOn,   // the evil field (sky.js updateEvil, EVIL_GLSL): shared objects too
      lodProj: { value: new THREE.Matrix4() }, lodTime: { value: 0 }, pxScale: { value: 600 }, mask: { value: this.maskTex },
      maskInfo: { value: new THREE.Vector3(0, 0, MASK) }, sea: { value: SEA }, tfade: { value: 0 },
    };
    // every uniform the LOD shader sources declare (including blocks pulled in from sky.js: TONE_GLSL, EVIL_GLSL ...)
    // is bound here: the chunk's object when the world has it, else the sky's, else a typed stand-in. A declared
    // uniform with no entry throws inside the renderer on every frame (2026-11-29: EVIL_GLSL's evilTex / evilOrg)
    this.stats = { secs: 0, drawn: 0, tris: 0, calls: 0, built: 0, genMs: 0, meshMs: 0, ms: 0, pending: 0, mode: 'workers', workerErr: 0, secErr: 0, want: 0, ready: 0, cover: 0, holes: 0, tCover: null, tFull: null, cached: 0, trees: 0, upMB: 0, gpuMB: 0, quads: 0 };
    const BUILT_IN = new Set(['modelMatrix', 'modelViewMatrix', 'projectionMatrix', 'viewMatrix', 'normalMatrix', 'cameraPosition', 'isOrthographic']);
    const typed = (t) => /sampler/.test(t) ? null : t === 'vec2' ? new THREE.Vector2() : t === 'vec3' ? new THREE.Vector3() : t === 'vec4' ? new THREE.Vector4() : t === 'mat4' ? new THREE.Matrix4() : t === 'mat3' ? new THREE.Matrix3() : 0;
    const bindDeclared = (src) => {
      for (const m of src.matchAll(/uniform\s+(?:highp\s+|mediump\s+|lowp\s+)?(\w+)\s+([^;]+);/g)) for (let n of m[2].split(',')) {
        n = n.trim().split('[')[0].trim();
        if (!n || BUILT_IN.has(n) || this.uniforms[n]) continue;
        this.uniforms[n] = wu0[n] || su[n] || { value: typed(m[1]) };
        if (!wu0[n] && !su[n]) (this.stats.standIn ||= []).push(n);
      }
    };
    this.defines = Object.assign({}, game.mobile ? { MOBILE: '' } : {});
    const mat = (v, f, side, def = {}) => { bindDeclared(v); bindDeclared(f); return new THREE.ShaderMaterial({ uniforms: this.uniforms, vertexShader: v, fragmentShader: f, side, defines: Object.assign({}, this.defines, def) }); };
    this.group = new THREE.Group();
    // opaque draw order (renderOrder): sky dome -10, LOD -8, depth clear -7, world 0
    // sections: the steady material (no discard: Apple GPUs keep hidden-surface removal) shared by all; a section
    // mid cross-fade gets its own fade material (same program, its own tfade)
    this.secMat = mat(SEC_VERT, SEC_FRAG, THREE.FrontSide);
    this.fadeMat = (t) => { const m = new THREE.ShaderMaterial({ uniforms: Object.assign({}, this.uniforms, { tfade: { value: t } }), vertexShader: SEC_VERT, fragmentShader: SEC_FADE_FRAG, side: THREE.FrontSide, defines: Object.assign({}, this.defines) }); return m; };
    bindDeclared(SEC_FADE_FRAG);
    this.index = null;                // the shared quad index (grows to the largest section)
    // structures (castles, towns, walls) from the 2D world plan beyond the 1:1 far sites: one instanced draw
    this.struct = new THREE.Mesh(structGeometry(game.mobile ? 6000 : MAX_STRUCT), mat(STRUCT_VERT, STRUCT_FRAG, THREE.FrontSide));
    // distant lights of the structures: HDR points, additive, after the LOD terrain (so mountains hide them)
    const lg = new THREE.BufferGeometry(), ML = game.mobile ? 6000 : 30000;
    lg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(ML * 3), 3).setUsage(THREE.DynamicDrawUsage));
    lg.setAttribute('lv', new THREE.BufferAttribute(new Float32Array(ML), 1).setUsage(THREE.DynamicDrawUsage));
    lg.setDrawRange(0, 0); lg.userData.max = ML;
    bindDeclared(LIGHT_VERT); bindDeclared(LIGHT_FRAG);
    this.lights = new THREE.Points(lg, new THREE.ShaderMaterial({ uniforms: this.uniforms, vertexShader: LIGHT_VERT, fragmentShader: LIGHT_FRAG,
      blending: THREE.AdditiveBlending, depthWrite: false, transparent: false }));
    this.lights.frustumCulled = false; this.lights.renderOrder = -7.5; this.lights.visible = false; this.group.add(this.lights);
    this.struct.frustumCulled = false; this.struct.renderOrder = -8; this.struct.visible = false; this.group.add(this.struct);
    // the LOD pass's first object (perf.js GPU timing phase 'lod'): a degenerate triangle drawn before the sections
    const mg = new THREE.BufferGeometry(); mg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(9), 3));
    this.box = new THREE.Mesh(mg, new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, depthTest: false }));
    this.box.frustumCulled = false; this.box.renderOrder = -8.5; this.group.add(this.box);
    this.facet = null;
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(9), 3));
    this.clearer = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, depthTest: false }));
    this.clearer.frustumCulled = false; this.clearer.renderOrder = -7;
    this.clearer.onBeforeRender = (r) => { r.state.buffers.depth.setMask(true); r.clearDepth(); };
    this.group.add(this.clearer);
    game.scene.add(this.group);
    this.frustum = new THREE.Frustum(); this.pv = new THREE.Matrix4(); this.box3 = new THREE.Box3(); this._dir = new THREE.Vector3();
    this.secs = new Map();            // key -> { key, x, z, size, mesh, pass, ready, used, minY, maxY, boxes, lights, ... }
    this.picked = []; this.fadingOut = []; this.vel = [0, 0]; this.fx = { fades: 0, pops: 0, t0: performance.now() }; this.epoch = 0; this.wgen = -1; this.seed = null; this.frame = 0;
    this.inbox = []; this.fallbackQueue = []; this.upQ = [];
    this.far = new FarStructs(this);
    this.surf = new FarSurface(this);
    this.startWorkers();
  }

  // dev: src/lodworker.js next to src/lod.js; bundle: dist/lodworker.js, else ../src/lodworker.js. A worker
  // that fails to load (slow or lossy link) is retried twice per URL; if none starts, sections are generated
  // on the main thread in small time slices (last resort, stats.mode = 'main')
  startWorkers(urls = [new URL('./lodworker.js', import.meta.url), new URL('../src/lodworker.js', import.meta.url)], tries = 0) {
    for (const w of this.workers || []) w.terminate();
    this.workers = [];
    if (!urls.length) { console.warn('LOD: no worker, generating sections on the main thread'); this.stats.mode = 'main'; this.resend = true; return; }
    // LOD workers + chunk workers <= cores - 1 (an 8-core M1 with 6 chunk workers gets 1 LOD worker)
    const cw = this.game.world?.workers?.length || 4;
    const n = this.game.mobile?.lodWorkers || Math.max(1, Math.min(2, (navigator.hardwareConcurrency || 4) - 1 - cw));
    let failed = false;
    const fail = () => {
      if (failed) return; failed = true; this.stats.workerErr++;
      const again = tries < 2;
      setTimeout(() => {
        this.startWorkers(again ? urls : urls.slice(1), again ? tries + 1 : 0);
        this.pausedAll = this.pausedStruct = undefined;          // new workers: send the pause state again
        for (const nw of this.workers) nw.postMessage(this.initMsg());
        this.resend = true;
      }, again ? 1500 * (tries + 1) : 0);
    };
    this.stats.mode = 'workers';
    for (let i = 0; i < n; i++) {
      try {
        const w = new Worker(urls[0], { type: 'module' });
        w.onmessage = (e) => this.inbox.push(e.data);
        w.onerror = (e) => { e.preventDefault?.(); fail(); };
        this.workers.push(w);
      } catch { fail(); return; }
    }
  }

  reset() {
    this.epoch++;
    for (const s of this.secs.values()) this.release(s);
    for (const f of this.fadingOut) if (f.dispose) this.disposeMesh(f.mesh);
    this.fadingOut = []; this.upQ = [];
    this.secs.clear(); this.picked = []; this.inbox.length = 0; this.fallbackQueue = []; this.fallbackJob = null; this.lastSel = null;
    this.loadT = new Map(); this.maskSig0 = false;
    this.t0 = performance.now(); this.stats.tCover = this.stats.tFull = null;
    this.seed = this.game.seed; this.wgen = this.game.world.gen; this.dim = this.game.world.dim;
    for (const w of this.workers) w.postMessage(this.initMsg());
    this.fallbackGen = null;
    this.fdraw?.reset(); this.far?.reset(); this.surf?.reset();
  }
  // the worker's init: seed, epoch, imported world, block colours and tint kinds, and the block registrations and
  // atlas tile names of the chunk workers (world.js _initMsg), so the far detail it meshes has the main thread's ids
  // far detail in the chunk material's tile encoding (greedy-merged, per-block variants as the chunks): when the chunk
  // material is volume-lit (world.js lvOn); ?nofartile turns it off
  get farTiles() { let q = null; try { q = new URLSearchParams(location.search); } catch { q = null; } return !!this.game.world?.lvOn && !q?.has('nofartile'); }
  initMsg() {
    const im = this.game.world?._initMsg;
    if (!this._tk) { try { this._tk = blockTintKinds(); } catch { this._tk = null; } }
    return { t: 'init', seed: this.seed, epoch: this.epoch, imported: this.importedMeta(), colours: this.blockColours(), tintKinds: this._tk, extraBlocks: im?.extraBlocks || [], texNames: im?.texNames || null, lv: this.farTiles };
  }
  // average top / side colour of every block from the painted atlas (sent to the workers: section and structure colours)
  blockColours() {
    if (this._bc) return this._bc;
    try { const cv = this.game.atlasCanvas; if (cv?.getContext) this._bc = blockColours(cv.getContext('2d').getImageData(0, 0, cv.width, cv.height)); } catch { this._bc = null; }
    return this._bc;
  }
  // the imported world's summary (src/mcimport/blend.js importSource) so far terrain blends into it like near terrain
  importedMeta() { const m = this.game.meta?.imported; return m ? { cols: m.cols, edges: m.edges || [], coarse: m.coarse || null } : null; }
  // Options: Far View range ('max' 1, 'far' 0.5, 'medium' 0.25 of the full range); perf.js's adaptive level also
  // calls this under load. A range change never drops a section (Leif 2026-11-29: "obviously reloading and
  // flickering"): the next select() keeps every built section inside the new range and only plans the ring that
  // changed; changes under 15 % are ignored (hysteresis against the adaptive level flapping)
  setRange(mul = 1) {
    const r = Math.max(2048, Math.min(ROOT, Math.round(this.baseRange * mul)));
    if (r === RANGE || Math.abs(r - RANGE) < RANGE * 0.15) return;
    RANGE = r; this.resend = true; this.dirty = true;
  }
  disposeMesh(m) { if (!m) return; m.visible = false; this.shown?.delete(m); this.group.remove(m); m.geometry.index = null; m.geometry.dispose(); if (m.userData.fm) m.userData.fm.dispose(); }
  release(s) { if (s.mesh) { this.stats.gpuMB -= s.mesh.userData.mb || 0; this.disposeMesh(s.mesh); } s.mesh = null; s.ready = false; s.pass = 0; }

  // call every frame after main.js has set the fog uniforms; ok = not underwater / in lava / blinded
  update(ok = true) {
    const t0 = performance.now(), g = this.game, w = g.world, cam = g.camera;
    const active = this.enabled && ok && g.playing && g.seed !== undefined && w.dim === 0;
    this.group.visible = active;
    if (!active) { if (cam.far !== 1000) { cam.far = 1000; cam.updateProjectionMatrix(); } return; }
    if (w.gen !== this.wgen || g.seed !== this.seed) this.reset();
    this.frame++;
    const u = w.uniforms;
    // the working range eases toward RANGE (~1 s): fog, camera far plane and the section selection move together, so
    // a range change (options, adaptive level) slides the horizon instead of snapping it
    const nowMs = performance.now(), dtR = Math.min(0.1, (nowMs - (this.rangeT || nowMs)) / 1000); this.rangeT = nowMs;
    if (!this.range || Math.abs(this.range - RANGE) < 8) this.range = RANGE; else this.range += (RANGE - this.range) * Math.min(1, dtR * 2.5);
    const R = Math.round(this.range);
    u.fogNear.value = 0; u.fogFar.value = R;
    const far = R * 1.5;
    if (cam.far !== far) { cam.far = far; cam.updateProjectionMatrix(); }
    const P = this.uniforms.lodProj.value.copy(cam.projectionMatrix), e = P.elements, n0 = 2;
    e[10] = -(far + n0) / (far - n0); e[14] = -2 * far * n0 / (far - n0);
    const px = cam.position.x, pz = cam.position.z;
    this.uniforms.pxScale.value = (g.renderer?.domElement?.height || 720) / (2 * Math.tan(cam.fov * Math.PI / 360));
    this.updateMask(px, pz);
    const ls = this.lastSel;
    // structure work and the tree pass wait until the near world is playable and while chunk streaming is busy;
    // pass 1 of the sections never waits (the worker ignores the pause for it): the ground must always be there
    const W = this.game.world, pauseAll = !this.game.playing || !!this.game.player?.frozen, pauseStruct = pauseAll || (W?.stats?.inflight | 0) > (W?.workers?.length | 0);
    if (pauseAll !== this.pausedAll || pauseStruct !== this.pausedStruct) {
      this.pausedAll = pauseAll; this.pausedStruct = pauseStruct;
      for (const wk of this.workers) wk.postMessage({ t: 'pause', all: pauseAll, struct: pauseStruct });
      if (!pauseStruct) this.resend = true;                    // streaming calmed: queue the background jobs now
    }
    if (this.structMore && !pauseStruct && this.frame % 120 === 0) { this.structMore = false; this.resend = true; }
    if (!ls || Math.abs(px - ls[0]) > MIN / 4 || Math.abs(pz - ls[1]) > MIN / 4 || this.resend || Math.abs(R - (this.selR || 0)) > 256) { this.select(px, pz, R); this.resend = false; }
    this.receive(t0);
    const nowS = performance.now() / 1000;
    this.uniforms.lodTime.value = nowS;
    // movement for load-order prediction (blocks per second, smoothed)
    if (this.lastPos) { const dt = Math.max(1e-3, nowS - this.lastPos[2]); this.vel[0] = this.vel[0] * 0.9 + (px - this.lastPos[0]) / dt * 0.1; this.vel[1] = this.vel[1] * 0.9 + (pz - this.lastPos[1]) / dt * 0.1; }
    this.lastPos = [px, pz, nowS];
    if (this.fadingOut.some(f => nowS - f.since > FADE_S)) {
      for (const f of this.fadingOut) if (nowS - f.since > FADE_S) { if (f.dispose) this.disposeMesh(f.mesh); }
      this.fadingOut = this.fadingOut.filter(f => nowS - f.since <= FADE_S); this.structDirty = true;
    }
    if (this.dirty) { const prev = this.picked; this.picked = this.pickTiles(); this.dirty = false; this.transitions(prev, nowS); this.structDirty = true; }
    // far entities (empire patrols, camps, musters): refreshed once a second, drawn with the structure boxes
    if (nowS - (this.farT || 0) > 1) { this.farT = nowS; try { this.farBoxes = farEntityBoxes(g, px, pz, Math.min(RANGE, STRUCT_RANGE)); } catch (e) { this.farBoxes = null; this.lastErr = String(e); } this.structDirty = true; }
    if (this.oldBoxesUntil && nowS > this.oldBoxesUntil) { this.oldBoxesUntil = 0; this.structDirty = true; }   // replaced box sets have faded out: drop them from the buffer
    // 1:1 far structures: preload around the player (worker 0), mesh ~2 ms a frame on this thread
    if (this.workers.length && this.game.playing) {
      const cd = this._dir.set(0, 0, -1).applyQuaternion(cam.quaternion), cl = Math.hypot(cd.x, cd.z) || 1;
      this.far.want(px, pz, cd.x / cl, cd.z / cl, this.workers[0], this.epoch);
      this.surf.update(px, pz, cd.x / cl, cd.z / cl, this.workers[this.workers.length - 1], this.epoch);   // its own worker when there are two (worker 0 has the structures)
    }
    if (this.fdraw) { const tp = performance.now(); this.fdraw.pump(); this.stats.farPumpMs = (this.stats.farPumpMs || 0) * 0.95 + (performance.now() - tp) * 0.05; }   // far detail upload + fades, ms a frame (smoothed)
    if (this.structDirty && nowS - (this.structT || 0) > 0.2) { this.structDirty = false; this.structT = nowS; this.fillStructs(px, pz, nowS); }
    this.draw(cam);
    this.stats.ms = this.stats.ms * 0.95 + (performance.now() - t0) * 0.05;
  }

  // chunk mask: 255 where voxels are fully shown. Hand-over on one clock: the ramp starts at the column's
  // c.fadeT (performance.now() ms; the engine sets it when the column is meshed and lit and dithers the chunk in
  // over FADE_MS; c.fadeT === null = not shown yet, the LOD stays), else when it first appears ready. LOD
  // structures dither out over the ramp; LOD sections stay under the chunk until the ramp completes.
  updateMask(px, pz) {
    const w = this.game.world, cx = Math.floor(px / 16) - MASK / 2, cz = Math.floor(pz / 16) - MASK / 2, FADE = FADE_MS;
    const sig = w.chunks.size * 7 + w.stats.uploads + (this.surf?.ver || 0) * 131;
    if (sig === this.maskSig && cx === this.maskX && cz === this.maskZ && !this.ramping) return;
    this.maskSig = sig; this.maskX = cx; this.maskZ = cz;
    const d = this.maskData, now = performance.now(), seen = this.loadT || (this.loadT = new Map()), keep = new Set();
    d.fill(0); this.ramping = false;
    for (const c of w.chunks.values()) {
      const x = c.cx - cx, z = c.cz - cz;
      if (!(x >= 0 && z >= 0 && x < MASK && z < MASK && c.meshes)) continue;
      if (c.fadeT === null) { this.ramping = true; continue; }          // meshed but not shown yet (engine)
      const k = c.cx + ',' + c.cz; keep.add(k);
      let t = c.fadeT ?? seen.get(k); if (t === undefined) seen.set(k, t = this.maskSig0 ? now : now - FADE);   // the first fill (world start) is instant
      const v = Math.min(255, 1 + Math.round((now - t) / FADE * 254));
      if (v < 255) this.ramping = true;
      d[(z * MASK + x) * 2] = v;
    }
    if (this.surf?.mask(d, cx, cz, MASK)) this.ramping = true;   // green: the surface ring's patches
    this.maskSig0 = true;
    if (seen.size > keep.size * 2 + 64) for (const k of [...seen.keys()]) if (!keep.has(k)) seen.delete(k);
    this.maskTex.needsUpdate = true;
    this.uniforms.maskInfo.value.set(cx, cz, MASK);
  }
  // a section entirely under loaded voxel chunks or the surface ring is skipped (its quads would all collapse)
  covered(t) {
    if (t.size > 512) return false;
    const x0 = t.x / 16 - this.maskX, z0 = t.z / 16 - this.maskZ, n = t.size / 16;
    if (x0 < 0 || z0 < 0 || x0 + n > MASK || z0 + n > MASK) return false;
    for (let z = z0; z < z0 + n; z++) for (let x = x0; x < x0 + n; x++) { const o = (z * MASK + x) * 2; if (this.maskData[o] < 255 && this.maskData[o + 1] < 255) return false; }
    return true;
  }

  // quadtree around the player: desired leaves + their ancestors (ancestors are the fallback while leaves build)
  select(px, pz, R = RANGE) {
    this.lastSel = [px, pz]; this.selR = R; this.sel = (this.sel || 0) + 1;
    const nodes = [];
    const dist = (x, z, s) => Math.hypot(Math.max(x - px, 0, px - x - s), Math.max(z - pz, 0, pz - z - s));
    const walk = (x, z, s) => {
      const d = dist(x, z, s);
      if (d > R) return null;
      const node = { x, z, s, d, kids: null };
      nodes.push(node);
      if (s > MIN && d < s * SPLIT(s)) {
        const h = s / 2;
        node.kids = [walk(x, z, h), walk(x + h, z, h), walk(x, z + h, h), walk(x + h, z + h, h)];
      }
      return node;
    };
    const roots = [];
    for (let z = Math.floor((pz - R) / ROOT); z <= Math.floor((pz + R) / ROOT); z++)
      for (let x = Math.floor((px - R) / ROOT); x <= Math.floor((px + R) / ROOT); x++) { const r = walk(x * ROOT, z * ROOT, ROOT); if (r) roots.push(r); }
    this.roots = roots;
    // jobs: biggest on screen first (distance / size, from where the player will be in ~2 s); sections under loaded voxels last
    const qx = px + (this.vel?.[0] || 0) * 2, qz = pz + (this.vel?.[1] || 0) * 2;
    const predict = nd => Math.hypot(Math.max(nd.x - qx, 0, qx - nd.x - nd.s), Math.max(nd.z - qz, 0, qz - nd.z - nd.s));
    // view direction: what the camera faces builds first (a section straight behind counts as ~2.6x as far)
    const cam = this.game.camera, cd = cam ? this._dir.set(0, 0, -1).applyQuaternion(cam.quaternion) : null, cl = cd ? Math.hypot(cd.x, cd.z) : 0;
    const fx = cl > 0.1 ? cd.x / cl : 0, fz = cl > 0.1 ? cd.z / cl : 0;
    const ahead = nd => { const cx = nd.x + nd.s / 2 - px, cz = nd.z + nd.s / 2 - pz, d = Math.hypot(cx, cz); return d < nd.s ? 1 : 1 + 0.8 * (1 - (cx * fx + cz * fz) / d); };
    const jobs = [];
    for (const nd of nodes) {
      const k = this.key(nd.x, nd.z, nd.s);
      let t = this.secs.get(k);
      if (!t) { t = { key: k, x: nd.x, z: nd.z, size: nd.s, mesh: null, pass: 0, ready: false, used: this.sel, minY: 0, maxY: 0 }; this.secs.set(k, t); }
      t.used = this.sel;
      const trees = nd.s / N <= this.treeC && this.dim === 0;
      // pv: pass 1 first (nothing shows there yet); a near section showing pass 1 only needs the tree pass
      // urgent: nothing shows here yet (no built ancestor): the worker runs it before anything else
      let urgent = false;
      if (!t.ready) { urgent = true; for (let s2 = nd.s * 2; s2 <= ROOT; s2 *= 2) { const a = this.secs.get(this.key(Math.floor(nd.x / s2) * s2, Math.floor(nd.z / s2) * s2, s2)); if (a?.ready) { urgent = false; break; } } }
      if (!t.ready || (trees && t.pass < 2 && !t.treeFail)) jobs.push({ key: k, x: nd.x, z: nd.z, size: nd.s, dim: this.dim, epoch: this.epoch, pv: !t.ready, trees, urgent, pr: predict(nd) / nd.s * ahead(nd) + (this.covered(t) ? 4 : 0) - (nd.s >= ROOT / 2 ? 10 : 0) });   // the two coarsest levels first: the whole horizon is real terrain within seconds
    }
    jobs.sort((a, b) => a.pr - b.pr);
    this.stats.pending = jobs.filter(j => j.pv).length;
    // structures (real block silhouettes, lights) are background jobs after all terrain, nearest first, once the near
    // world is playable. While chunk streaming is busy the worker runs only their coarse pass (a plan + milliseconds
    // per site: castles still show up while flying); the block emission waits for calm (pause.struct, sent in update())
    if (this.dim === 0 && this.workers.length && this.game.playing) {
      const sj = [];
      for (const nd of nodes) {
        if (nd.d > STRUCT_RANGE || nd.s / N > 64) continue;   // coarser sections: whole regions of plans per job (minutes, 0.5 GB+)
        const t = this.secs.get(this.key(nd.x, nd.z, nd.s));
        if (t && !t.sDone && !this.covered(t)) sj.push({ key: t.key, x: nd.x, z: nd.z, size: nd.s, struct: true, dim: 0, epoch: this.epoch, pr: nd.d * ahead(nd) });   // nearest first, what the camera faces before what lies behind
      }
      sj.sort((a, b) => a.pr - b.pr);
      jobs.push(...sj);
    }
    if (this.workers.length) {
      // pass 1 round-robin over every worker; the tree pass not on the surface ring's worker (the last, when there
      // are two or more: the ring round the player is never queued behind far sections); structures to worker 0
      const per = this.workers.map(() => []);
      let r = 0, r2 = 0;
      const nx = per.length >= 2 ? per.length - 1 : per.length;
      for (const j of jobs) (j.struct ? per[0] : j.pv ? per[r++ % per.length] : per[r2++ % nx]).push(j);
      this.workers.forEach((wk, i) => wk.postMessage({ t: 'queue', epoch: this.epoch, jobs: per[i] }));
    } else this.fallbackQueue = jobs.filter(j => !j.struct);
    this.evict();
    this.dirty = true;
  }
  key(x, z, s) { return s + ':' + x + ':' + z; }

  // a section's mesh: positions (u16, half blocks or blocks: m.ps), colour + sky, info; one draw, the shared index
  makeMesh(t, m) {
    const nq = m.quads;
    if (!this.index || this.index.count < nq * 6) { const n = Math.max(nq, Math.ceil((this.index?.count || 0) / 6 * 1.5), 16384); this.index = new THREE.BufferAttribute(quadIndex(n), 1); }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(m.pos, 4));
    geo.setAttribute('col', new THREE.BufferAttribute(m.col, 4, true));
    geo.setAttribute('inf', new THREE.BufferAttribute(m.inf, 4));
    geo.setIndex(this.index); geo.setDrawRange(0, nq * 6);
    const ps = m.ps || 2;
    geo.boundingBox = new THREE.Box3(new THREE.Vector3(0, m.minY - 2, 0), new THREE.Vector3(t.size * ps, m.maxY + 2, t.size * ps));
    geo.boundingSphere = geo.boundingBox.getBoundingSphere(new THREE.Sphere());
    const mesh = new THREE.Mesh(geo, this.secMat);
    mesh.position.set(t.x, 0, t.z); mesh.scale.set(1 / ps, 1, 1 / ps);
    mesh.renderOrder = -8; mesh.matrixAutoUpdate = false; mesh.updateMatrix(); mesh.visible = false;
    mesh.userData.quads = nq; mesh.userData.mb = (m.pos.byteLength + m.col.byteLength + m.inf.byteLength) / 1048576;
    // the GPU copy is all that is needed after the upload
    for (const k of ['position', 'col', 'inf']) geo.attributes[k].onUpload(function () { this.array = null; });
    this.group.add(mesh);
    return mesh;
  }

  receive(t0) {
    // main-thread fallback: advance one section's generation for ~2 ms per frame
    if (!this.workers.length && (this.fallbackJob || this.fallbackQueue.length)) {
      if (!this.fallbackGen) { this.fallbackGen = new WorldGen(this.seed); const im = this.importedMeta(); if (im) this.fallbackGen.setImported?.(importSource(im)); setSectionColours(this.blockColours(), this._tk); }
      if (!this.fallbackJob) {
        const job = this.fallbackQueue.shift(), t = this.secs.get(job.key);
        if (t && !t.ready) this.fallbackJob = { job, it: sectionSteps(this.fallbackGen, job.x, job.z, job.size, {}) };
      }
      const fj = this.fallbackJob;
      if (fj) {
        try {
          let r;
          while (!(r = fj.it.next()).done && performance.now() - t0 < 2);
          if (r.done) { this.fallbackJob = null; const m = meshSection(r.value); this.inbox.push({ t: 'sec', key: fj.job.key, epoch: this.epoch, pass: 1, ...m, lights: r.value.lights, ms: { gen: r.value.ms, mesh: m.ms } }); }
        } catch (err) { this.fallbackJob = null; this.inbox.push({ t: 'secfail', key: fj.job.key, epoch: this.epoch, pass: 1, err: String(err) }); }
      }
    }
    let bytes = 0, seen = 0;
    while (this.inbox.length && bytes < UP_BYTES && (performance.now() - t0 < 2 || seen++ < 1)) {   // uploads spread over frames (bytes a frame); at least one message a frame
      const m = this.inbox.shift();
      if (m.epoch !== this.epoch) continue;
      if (m.t === 'site') { this.far.receive(m); bytes += 512 << 10; continue; }      // a structure's real blocks, meshed (src/lod/farstruct.js)
      if (m.t === 'surfmesh') { this.surf.receive(m); bytes += 512 << 10; continue; } // a surface ring patch (src/lod/farsurf.js)
      if (m.t === 'surfgen') { this.surf.receive(m); continue; }         // a pre-generated surface shell (cached in the worker)
      const t = this.secs.get(m.key);
      if (m.t === 'boxes') {                            // a node's structures arrived (any time after its section)
        if (t) {
          const now = performance.now() / 1000;
          // a replacement set (the exact pass over the coarse one): the boxes it replaces stay and dither out while
          // the new ones dither in (Leif: never "obviously reloading and flickering")
          if (m.err && !m.boxes) { if (!m.more) t.sDone = true; this.lastErr = m.err; continue; }   // a failed pass: whatever shows stays
          if (t.boxes && m.boxes !== t.boxes) { t.oldBoxes = t.boxes; t.oldT = now; this.oldBoxesUntil = now + FADE_S + 0.05; }
          t.boxes = m.boxes || null; t.lights = m.lights || null; t.sDone = !m.more; if (m.more) this.structMore = true; t.sT = now;
          this.stats.structMs = Math.round(m.ms || 0); if (m.err) this.lastErr = m.err; if (m.cached) this.stats.cached++; this.dirty = true;
        }
        continue;
      }
      if (!t) continue;
      if (m.t === 'secfail') { this.stats.secErr++; this.lastErr = m.err; if (m.pass === 2) t.treeFail = true; continue; }
      if (m.t !== 'sec' || (t.ready && m.pass <= t.pass)) continue;   // already as good (a late duplicate)
      const now = performance.now() / 1000, old = t.mesh;
      const mesh = this.makeMesh(t, m);
      bytes += m.pos.byteLength + m.col.byteLength + m.inf.byteLength;
      this.stats.gpuMB += mesh.userData.mb; this.stats.upMB += mesh.userData.mb;
      if (old && t.ready) {                             // the tree pass over pass 1: cross-fade the two meshes
        this.stats.gpuMB -= old.userData.mb || 0;
        this.fadingOut.push({ t, mesh: old, since: now, dispose: true });
        t.fadeIn = now;
      } else this.stats.pending = Math.max(0, this.stats.pending - 1);
      t.mesh = mesh; t.minY = m.minY; t.maxY = m.maxY; t.ready = true; t.pass = m.pass; t.secLights = m.lights || null;
      this.stats.built++; if (m.cached) this.stats.cached++; else if (m.ms) { this.stats.genMs = this.stats.genMs ? this.stats.genMs * 0.9 + m.ms.gen * 0.1 : m.ms.gen; }
      if (m.ms) this.stats.meshMs = this.stats.meshMs ? this.stats.meshMs * 0.9 + m.ms.mesh * 0.1 : m.ms.mesh;
      if (m.pass === 2) this.stats.trees += m.trees || 0;
      (this.stats.genBy ||= {})[t.size / N] = Math.round(m.ms?.gen || 0);
      this.dirty = true; if (m.lights) this.structDirty = true;
    }
  }

  // which built sections cover the view: a desired leaf if built, else its built ancestor, else its built children
  pickTiles() {
    const get = (x, z, s) => this.secs.get(this.key(x, z, s));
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
      if (self?.ready) return { list: [self], full: true };   // stands in for finer sections still on their way
      return { list, full: false };
    };
    const out = [];
    let full = 0, holes = 0;
    for (const r of this.roots || []) {
      const p = pick(r);
      out.push(...p.list);
      if (p.full) full++; else holes++;
    }
    // fill progress for perf samples: share of root squares fully built, time to cover (the horizon) / to finish
    const st = this.stats, now = performance.now() - (this.t0 || 0);
    st.cover = this.roots?.length ? +(full / this.roots.length).toFixed(2) : 0; st.holes = holes;
    if (!holes && st.tCover === null) st.tCover = Math.round(now);
    if (!holes && !st.pending && st.tFull === null) st.tFull = Math.round(now);
    let want = 0, ready = 0;
    for (const t of this.secs.values()) if (t.used === this.sel) { want++; if (t.ready) ready++; }
    st.want = want; st.ready = ready;
    return out;
  }

  // a section that newly shows dithers in over FADE_S; the shown sections it replaces stay and dither out with the
  // complementary pattern (no pop). A replaced section already evicted cannot fade: that is a 'pop' (perf sample)
  transitions(prev, now) {
    const was = new Set(prev), is = new Set(this.picked);
    for (const t of is) if (!was.has(t)) {
      t.fadeIn = now; this.fx.fades++;
      const gone = prev.some(o => !is.has(o) && !o.ready && o.x < t.x + t.size && t.x < o.x + o.size && o.z < t.z + t.size && t.z < o.z + o.size);
      if (gone) this.fx.pops++;
      this.fadingOut = this.fadingOut.filter(f => f.dispose || f.t !== t);   // shown again: no longer fading out
    }
    for (const o of was) if (!is.has(o) && o.ready && o.mesh) { o.fadeIn = 0; this.fadingOut.push({ t: o, mesh: o.mesh, since: now, dispose: false }); }
  }

  // compact LOD state for perf.js samples (saves/metrics.jsonl)
  perfSample() {
    const s = this.stats;
    return { on: this.group.visible, mode: s.mode, workers: this.workers.length, wErr: s.workerErr, sErr: s.secErr, want: s.want, ready: s.ready,
      pending: s.pending, drawn: s.drawn, calls: s.calls, cover: s.cover, holes: s.holes, tCover: s.tCover, tFull: s.tFull, built: s.built, cached: s.cached, genMs: Math.round(s.genMs), meshMs: Math.round(s.meshMs), genBy: s.genBy || null, tris: s.tris, quads: s.quads, gpuMB: +s.gpuMB.toFixed(1), range: RANGE, structs: s.structs || 0, lights: s.lights || 0, farEnts: s.farEnts || 0, trees: s.trees, far: this.far ? { ...this.far.stats, pending: this.far.pending.length } : null, surf: this.surf ? { ...this.surf.stats } : null, ...this.fxRates() };
  }
  fxRates() {
    const min = Math.max(1 / 60, (performance.now() - this.fx.t0) / 60000), r = { fadesPerMin: Math.round(this.fx.fades / min), popsPerMin: +(this.fx.pops / min).toFixed(1) };
    this.fx = { fades: 0, pops: 0, t0: performance.now() };
    return r;
  }

  // structure boxes of the picked sections into the instance buffers (on pick change only), nearest first; the GPU
  // clips what is off screen, boxes inside loaded chunks collapse in the vertex shader
  fillStructs(px, pz, now = performance.now() / 1000) {
    const g = this.struct.geometry, max = g.userData.max, A = g.attributes.sa.array, Bb = g.attributes.sb.array, C = g.attributes.sc.array;
    // boxes dither in from when their section or the boxes themselves appeared (the later); boxes of sections fading
    // out dither out with them
    const list = this.picked.filter(t => t.ready && (t.boxes || t.lights || t.secLights)).map(t => [t, Math.max(t.fadeIn || 0, t.sT || 0)]);
    for (const f of this.fadingOut) if (!f.dispose && f.t.ready && f.t.boxes) list.push([f.t, -f.since]);
    for (const [t] of list) t.d = Math.hypot(Math.max(t.x - px, 0, px - t.x - t.size), Math.max(t.z - pz, 0, pz - t.z - t.size));
    list.sort((a, b) => a[0].d - b[0].d);
    const withBoxes = list.filter(([t]) => t.boxes);
    // a section's replaced box set (coarse -> exact) dithers out over FADE_S with the complementary pattern
    for (const [t, f0] of [...withBoxes]) if (t.oldBoxes) { if (now - t.oldT > FADE_S || f0 <= 0) t.oldBoxes = null; else withBoxes.push([{ boxes: t.oldBoxes, d: t.d }, -t.oldT]); }
    let n = 0;
    const far = this.far?.grid.size ? this.far : null, surf = this.surf?.patches.size ? this.surf : null;
    for (const [t, fade0] of withBoxes) {
      const b = t.boxes, fade = fade0 > 0 && now - fade0 >= FADE_S ? 0 : fade0;
      for (let o = 0; o < b.length && n < max; o += BOX_F) {
        if (far && far.covers(b[o], b[o + 1])) continue;   // its site stands as real blocks (farstruct.js)
        if (surf && surf.covers(b[o], b[o + 1])) continue; // the surface ring has the real blocks there (farsurf.js)
        A[n * 4] = b[o]; A[n * 4 + 1] = b[o + 1]; A[n * 4 + 2] = b[o + 2]; A[n * 4 + 3] = b[o + 3];
        Bb[n * 4] = b[o + 4]; Bb[n * 4 + 1] = b[o + 5]; Bb[n * 4 + 2] = b[o + 6]; Bb[n * 4 + 3] = b[o + 7];
        C[n * 4] = b[o + 8]; C[n * 4 + 1] = b[o + 9]; C[n * 4 + 2] = fade; C[n * 4 + 3] = b[o + 10] || 0;   // glow
        n++;
      }
    }
    const fb = this.farBoxes;
    if (fb) for (let o = 0; o < fb.length && n < max; o += BOX_F, n++) {   // far entities: steady (no fade), hidden inside loaded chunks by the shader
      A[n * 4] = fb[o]; A[n * 4 + 1] = fb[o + 1]; A[n * 4 + 2] = fb[o + 2]; A[n * 4 + 3] = fb[o + 3];
      Bb[n * 4] = fb[o + 4]; Bb[n * 4 + 1] = fb[o + 5]; Bb[n * 4 + 2] = fb[o + 6]; Bb[n * 4 + 3] = fb[o + 7];
      C[n * 4] = fb[o + 8]; C[n * 4 + 1] = fb[o + 9]; C[n * 4 + 2] = 0; C[n * 4 + 3] = 0;
    }
    this.stats.farEnts = fb ? fb.length / BOX_F : 0;
    g.instanceCount = n; this.struct.visible = n > 0;
    for (const k of ['sa', 'sb', 'sc']) { const a = g.attributes[k]; a.clearUpdateRanges(); a.addUpdateRange(0, Math.max(1, n) * 4); a.needsUpdate = true; }
    this.stats.structs = n; this.stats.structTris = n * g.userData.tris;
    const lg = this.lights.geometry, P = lg.attributes.position.array, LV = lg.attributes.lv.array, ML = lg.userData.max;
    let nl = 0;
    // sites standing as real blocks show their real lamps (farstruct.js: every light block where it is); the plan
    // lights inside them are skipped
    if (this.far) for (const s of this.far.sites.values()) {
      const L = s.lights; if (!L || !s.meshes.length) continue;
      for (let o = 0; o < L.length && nl < ML; o += 4, nl++) { P[nl * 3] = L[o]; P[nl * 3 + 1] = L[o + 1]; P[nl * 3 + 2] = L[o + 2]; LV[nl] = L[o + 3]; }
    }
    // surface ring patches show their own lamps, torches, campfires and lava (farsurf.js: every emitter where it is)
    if (this.surf) for (const p of this.surf.patches.values()) {
      const L = p.lights; if (!L || !p.meshes.length) continue;
      for (let o = 0; o < L.length && nl < ML; o += 4, nl++) { P[nl * 3] = L[o]; P[nl * 3 + 1] = L[o + 1]; P[nl * 3 + 2] = L[o + 2]; LV[nl] = L[o + 3]; }
    }
    for (const [t, fade] of list) {
      if (fade < 0) continue;
      for (const L of [t.lights, t.secLights]) {          // the plan's lights, the section's glowing ground (lava, magma)
        if (!L) continue;
        for (let o = 0; o < L.length && nl < ML; o += 4) {
          if (far && far.covers(L[o], L[o + 2])) continue;
          if (surf && surf.covers(L[o], L[o + 2])) continue;   // the patch has the real ones
          P[nl * 3] = L[o]; P[nl * 3 + 1] = L[o + 1]; P[nl * 3 + 2] = L[o + 2]; LV[nl] = L[o + 3]; nl++;
        }
      }
    }
    lg.setDrawRange(0, nl); this.lights.visible = nl > 0;
    for (const a of [lg.attributes.position, lg.attributes.lv]) { a.clearUpdateRanges(); a.addUpdateRange(0, Math.max(1, nl) * a.itemSize); a.needsUpdate = true; }
    this.stats.lights = nl;
  }

  // per frame: which section meshes show (steady or mid cross-fade), culled by the frustum here; three.js sorts the
  // shown ones front to back (renderOrder -8: the GPU's hidden-surface removal does the rest)
  draw(cam) {
    this.pv.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.pv);
    const now = this.uniforms.lodTime.value, on = new Set();
    let tris = this.stats.structTris || 0, calls = this.struct.visible ? 1 : 0, drawn = 0, quads = 0;
    const show = (mesh, fade, t) => {
      if (!mesh || on.has(mesh)) return;
      on.add(mesh);
      this.box3.copy(mesh.geometry.boundingBox).applyMatrix4(mesh.matrix);
      if ((t && this.covered(t)) || !this.frustum.intersectsBox(this.box3)) { mesh.visible = false; return; }
      if (fade) { const fm = mesh.userData.fm || (mesh.userData.fm = this.fadeMat(fade)); fm.uniforms.tfade.value = fade; mesh.material = fm; }
      else mesh.material = this.secMat;
      mesh.visible = true; drawn++; calls++; quads += mesh.userData.quads; tris += mesh.userData.quads * 2;
    };
    for (const t of this.picked) show(t.mesh, t.fadeIn && now - t.fadeIn < FADE_S ? t.fadeIn : 0, t);
    for (const f of this.fadingOut) show(f.mesh, -f.since, f.dispose ? null : f.t);
    for (const m of this.shown || []) if (!on.has(m)) m.visible = false;   // no longer picked or fading
    this.shown = on;
    Object.assign(this.stats, { secs: this.secs.size, drawn, calls, tris, quads });
  }

  evict(force = false) {
    const ready = [...this.secs.values()].filter(t => t.ready);
    if (!force && ready.length < MAX_SECS && this.secs.size < MAX_SECS * 2) return;
    const old = [...this.secs.values()].filter(t => t.used !== this.sel && !this.picked.includes(t) && !this.fadingOut.some(f => f.t === t)).sort((a, b) => a.used - b.used);
    const n = Math.max(force ? 8 : 0, this.secs.size - MAX_SECS + 16);
    for (const t of old.slice(0, n)) { this.release(t); this.secs.delete(t.key); }
    this.dirty = true;
  }
}
