// Far terrain: a quadtree of tiles around the player, from where the voxel chunks end out to RANGE
// blocks. Cell size doubles with distance (2, 4, 8 ... 256 blocks). Near rings (cells of 2..16 blocks)
// draw as voxel-style stepped columns that blend into the faceted far rings (src/lod/shaders.js).
// The worker (src/lodworker.js) only samples WorldGen.lodSample into a texel grid per tile; the GPU
// builds every vertex from a shared instanced mesh, so all LOD terrain is 2 draw calls.
// Instant: every tile first arrives as a cheap preview (1/16 of the samples, drawn smooth), the exact tile
// cross-fades over it; finished tiles and structures come back from IndexedDB on a revisit (worker side).
// Depth: the LOD draws right after the sky with its own near/far projection (full precision to 16 km),
// then depth is cleared and the voxel world draws over it. Cells under loaded voxel chunks are
// collapsed in the vertex shader (a per-chunk mask texture), so there is no overlap or z-fight.
import { SITE_RULES } from './siterules.js';
import * as THREE from '../vendor/three.module.js';
import * as core from './core/core.js';
import { N, T } from './lod/constants.js';
import { importSource } from './mcimport/blend.js';
import { WorldGen, SEA } from './worldgen.js';
import { BOX_VERT, BOX_FRAG, BOX_FADE_FRAG, FACET_VERT, FACET_FRAG, FACET_FADE_FRAG, STRUCT_VERT, STRUCT_FRAG, LIGHT_VERT, LIGHT_FRAG } from './lod/shaders.js';
import { boxGeometry, facetGeometry, structGeometry, twinGeometry } from './lod/geometry.js';
import { BOX_F } from './lod/structures.js';
import { farEntityBoxes, registerFarProvider } from './lod/farents.js';
export { registerFarProvider };   // other systems feed far entities (villagers, animals, raids): see src/lod/farents.js
import { blockColours } from './lod/blockcolors.js';
import { FarStructs } from './lod/farstruct.js';   // castles, towers, villages as their real blocks out to 3 km
import { FarSurface } from './lod/farsurf.js';
import { Impostors } from './lod/impostors.js';
import { FarTrees } from './lod/fartrees.js';
import { FarForest } from './lod/farforest.js';   // far tiles' trees as instanced pixel-art voxel trees (placed in the worker: lod/forestgen.js)
import { FarTAA, TAA_VERT, COMPOSE_FRAG } from './lod/fartaa.js';   // temporal averaging of the far pass (big pixels = the mean of the detail under them)   // near-LOD trees as pixel-art sprites of their real models   // far sites as pixel-art sprites baked from their real meshes
import { PXG } from './pxgrid.js';   // the internal pixel grid (big pixel size in buffer pixels)
import { boxHidden, R_EYE } from './lod/horizon.js';   // horizon occlusion: far detail behind hills is not drawn     // the real-block surface ring beyond the chunks (terrain, trees, paths)
// round 12 (perf builder: Math.hypot allocates on every call in V8, 24-46 MB/s of garbage in flight): sqrt in the per-frame paths
const hypR = (a, b, c = 0) => Math.sqrt(a * a + b * b + c * c);
const byD = (a, b) => a.d - b.d;   // round 12: one comparator, not a closure a frame

const MIN = 128;                  // smallest tile edge (blocks): N cells of 2 blocks
const ROOT = MIN << 8;            // 32768: root tile, 512 blocks per cell (levels: cells 2, 4, 8 ... 512)
let RANGE = 32768;                // view distance of far terrain (blocks; fog-limited; ?lodrange=N, phones/tablets less)
const MAX_STRUCT = 40000;         // structure boxes drawn (near tiles first); the far entities (farents.js) share the buffer
// round 12 (trees seen half-faded after a teleport; Leif: quality only ever goes up): every hand-over dithers fast, 0.25 s
// (was 0.5 s tiles, 0.6 s chunks and ring); lod/shaders.js fadeOf / SEC fade and lod/fardraw.js FADE_S follow
const FADE_S = 0.25;              // tile / structure cross-fade (s); chunk hand-over ramps over FADE_MS
export const FADE_MS = 250;
let STRUCT_RANGE = 16384;         // structures (real silhouettes, night lights) out to this distance; phones/tablets less
// split a node while player distance < SPLIT * size. Desktop (SPLIT_N 1.5): tiles <= 512 at 1.5, 1024 at 1.0, 2048
// at 0.75, then 0.5, so every cell size has its own ring (2 blocks to 384, 4 to 768, 8 to 1024, 16 to 1536, 32 to
// 2048, 64 to 4096 ...: Leif 2026-11-29 "it has to be more gradual"; the old 0.75 / 0.5 jumped from 4 to 16-block
// cells at ~400 blocks). Phones (0.75): 0.75, then 0.5. The shader's geomorph uses the same numbers (SPLIT_N
// define, src/lod/shaders.js splitOf)
let SPLIT_N = 1.5;
const SPLIT = (s) => s <= 512 ? SPLIT_N : s <= 1024 ? Math.max(0.5, SPLIT_N * 0.667) : s <= 2048 ? Math.max(0.5, SPLIT_N * 0.5) : 0.5;
let FAR_STRIDE_CELL = 64;         // tiles with cells of this many+ blocks draw one column per 2 texels (phones 16: a quarter of the far vertices)
let LAYERS = 320;                 // texture array layers = tiles kept on the GPU (LRU; ~240 selected at full range on desktop, 72 KB each)
const SMOOTH_D = 321;             // horizontal distance (blocks) beyond which BOX_VERT's smoothstep(160, 320, d) is 1 at every vertex
const PX4_D = 1e9;                // blocks: beyond this the far view's big pixels would be 8 x 8 screen pixels (lod/fartaa.js COMPOSE_FRAG). Off (round 8, Leif 000259 "very far terrain is almost too pixelated"): 4 x 4 at every distance; 900 brings the 8 x 8 back
const GAP_Q = 1024, MAX_RUNS = 3;   // hand-over ring draw runs (hideUnder): merge gaps under this many quads, at most this many draws a mesh
const MASK = 96;                  // chunk mask texture edge (chunks): r = chunk shown (ramp), g = surface ring shown (ramp)

export class Lod {
  constructor(game) {
    this.game = game;
    if (game.mobile) { SPLIT_N = 0.75; RANGE = game.mobile.lodRange || RANGE; LAYERS = game.mobile.lodLayers || 192; STRUCT_RANGE = Math.min(STRUCT_RANGE, RANGE / 2); FAR_STRIDE_CELL = 16; }
    const qr = +new URLSearchParams(location.search).get('lodrange'); if (qr >= 2048) RANGE = Math.min(ROOT, qr);   // mobile: nearer far terrain, fewer GPU tiles
    this.baseRange = RANGE;   // Options 'Far View range' scales this (setRange)
    this.enabled = !new URLSearchParams(location.search).has('nolod');
    const wu0 = game.world.uniforms, su = game.sky.u;
    // every chunk uniform the LOD shares, with a stand-in where another builder's edit left one out (a missing
    // uniform object would throw inside the renderer and take the whole frame down)
    const need = { daylight: 1, skyLight: new THREE.Color(1, 0.97, 0.9), ambient: new THREE.Color(0.05, 0.05, 0.08), fogNear: 0, fogFar: 32768, vibrance: 1, time: 0, keyDir: new THREE.Vector3(0, 1, 0), keyRad: new THREE.Color(1.9, 1.7, 1.4),
      exposure: 0.42, toneInline: 1, hfog: 0.0025, hfogH: 35, fogK: 1, scatterK: 1, fogColor: new THREE.Color(0.6, 0.8, 1), fogSky: 1, wet: 0 };
    const wu = {}; for (const k in need) wu[k] = wu0[k] || (wu0[k] = { value: need[k] });
    this.maskData = new Uint8Array(MASK * MASK * 2);
    this.maskTex = new THREE.DataTexture(this.maskData, MASK, MASK, THREE.RGFormat, THREE.UnsignedByteType);
    this.maskTex.magFilter = this.maskTex.minFilter = THREE.NearestFilter; this.maskTex.unpackAlignment = 2; this.maskTex.needsUpdate = true;   // RG8: 0..255 -> 0..1 in the shader
    this.hmap = new THREE.DataArrayTexture(new Float32Array(T * T * 4 * LAYERS), T, T, LAYERS);
    this.hmap.format = THREE.RGBAFormat; this.hmap.type = THREE.FloatType;
    this.hmap.magFilter = this.hmap.minFilter = THREE.NearestFilter; this.hmap.generateMipmaps = false;
    this.hmap.needsUpdate = true;
    // the last layer is a placeholder ground (flat, just under sea level, muted land colour): drawn under any
    // root square that is not fully built yet, so a slow fill shows hazy distant land, never sky-blue holes
    this.PH = LAYERS - 1;
    const ph = this.hmap.image.data, base = this.PH * T * T * 4, col = 107 * 65536 + 124 * 256 + 94;
    for (let i = 0; i < T * T; i++) { ph[base + i * 4] = SEA - 2; ph[base + i * 4 + 1] = -1; ph[base + i * 4 + 2] = col; ph[base + i * 4 + 3] = 0; }
    this.free = Array.from({ length: LAYERS - 1 }, (_, i) => LAYERS - 2 - i);
    this.uniforms = {
      daylight: wu.daylight, skyLight: wu.skyLight, ambient: wu.ambient, fogNear: wu.fogNear, fogFar: wu.fogFar,
      vibrance: wu.vibrance, time: wu.time, skyTop: su.top, skyHor: su.horizon, sunDir: su.sunDir, sunCol: su.sunCol,
      keyDir: wu.keyDir, keyRad: wu.keyRad, exposure: wu.exposure, toneInline: wu.toneInline, hfog: wu.hfog, hfogH: wu.hfogH, fogK: wu.fogK, scatterK: wu.scatterK,   // HDR (world.uniforms, fed by sky.js)
      fogColor: wu.fogColor, fogSky: wu.fogSky, wet: wu.wet,   // the chunk shader's remaining fog / weather terms (shared objects: the lighting builder's changes in sky.js reach both shaders)
      evilTex: wu.evilTex, evilOrg: wu.evilOrg, evilSpan: wu.evilSpan, evilOn: wu.evilOn,   // the evil field (sky.js updateEvil, EVIL_GLSL): shared objects too
      lodProj: { value: new THREE.Matrix4() }, lodGrid: { value: /[?&]lodpx=1(&|$)/.test(globalThis.location?.search || '') ? 1 : 0 }, colRay: { value: /[?&]colray=0(&|$)/.test(globalThis.location?.search || '') ? 0 : 1 }, ringWater: { value: /[?&]ringwater=1(&|$)/.test(globalThis.location?.search || '') ? 1 : 0 },   // round 10: far columns marched per fragment (lod/shaders.js COLRAY); ?colray=0 the smooth far surface (A/B)
      lodTime: { value: 0 }, phLayer: { value: LAYERS - 1 }, pxScale: { value: 600 }, hmap: { value: this.hmap }, mask: { value: this.maskTex },
      maskInfo: { value: new THREE.Vector3(0, 0, MASK) }, sea: { value: SEA },
      skyTex: su.skyTex || { value: null }, skyTexOn: { value: 0 },
    };
    // every uniform the LOD shader sources declare (including blocks pulled in from sky.js: TONE_GLSL, EVIL_GLSL ...)
    // is bound here: the chunk's object when the world has it, else the sky's, else a typed stand-in. A declared
    // uniform with no entry throws inside the renderer on every frame (2026-11-29: EVIL_GLSL's evilTex / evilOrg)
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
    this.bindDeclared = bindDeclared;   // other far drawers bind their declared uniforms too (lod/fartrees.js)

    const mat = (v, f, side, def = {}) => { bindDeclared(v); bindDeclared(f); return new THREE.ShaderMaterial({ uniforms: this.uniforms, vertexShader: v, fragmentShader: f, side, defines: Object.assign({ FAR_CELL: FAR_STRIDE_CELL + '.0', SPLIT_N: SPLIT_N.toFixed(2) }, game.mobile ? { MOBILE: '' } : {}, def) }); };
    this.group = new THREE.Group();
    // opaque draw order (renderOrder): sky dome -10, LOD -8, depth clear -7, world 0
    // cubic terrain at every distance (the look Leif asked for): stepped columns; far tiles at half the column count
    this.box = new THREE.Mesh(boxGeometry(LAYERS), mat(BOX_VERT, BOX_FRAG, THREE.DoubleSide));
    this.boxFar = new THREE.Mesh(boxGeometry(LAYERS, N / 2), mat(BOX_VERT, BOX_FRAG, THREE.DoubleSide, { STRIDE: 2 }));
    // tiles mid cross-fade (new ones dithering in, the ones they replace dithering out) draw from twins with the
    // discard variant; steady tiles keep the discard-free shader (Apple GPUs drop hidden-surface removal for discard)
    // steady tiles wholly beyond SMOOTH_D: the same material on the tops + border sides geometry (geometry.js smooth)
    this.fullGeo = new URLSearchParams(location.search).has('lodfullgeo');
    this.facetPv = new URLSearchParams(location.search).has('lodfacet');   // A/B: previews and veils as smooth facets (before round 9)   // A/B: every tile on the full geometry
    this.boxS = new THREE.Mesh(boxGeometry(LAYERS, N, true), this.box.material);
    this.boxFarS = new THREE.Mesh(boxGeometry(LAYERS, N / 2, true), this.boxFar.material);
    this.boxF = new THREE.Mesh(twinGeometry(this.box.geometry, 96), mat(BOX_VERT, BOX_FADE_FRAG, THREE.DoubleSide));
    this.boxFarF = new THREE.Mesh(twinGeometry(this.boxFar.geometry, 96), mat(BOX_VERT, BOX_FADE_FRAG, THREE.DoubleSide, { STRIDE: 2 }));
    this.facet = new THREE.Mesh(facetGeometry(LAYERS), mat(FACET_VERT, FACET_FRAG, THREE.FrontSide));
    this.facetF = new THREE.Mesh(twinGeometry(this.facet.geometry, 64), mat(FACET_VERT, FACET_FADE_FRAG, THREE.FrontSide));   // previews / veils mid cross-fade
    // structures (castles, towns, walls) from the 2D world plan: one instanced draw (src/lod/structures.js)
    this.struct = new THREE.Mesh(structGeometry(game.mobile ? 6000 : MAX_STRUCT), mat(STRUCT_VERT, STRUCT_FRAG, THREE.FrontSide));
    // distant lights of the structures: HDR points, additive, after the LOD terrain (so mountains hide them)
    const lg = new THREE.BufferGeometry(), ML = game.mobile ? 6000 : 65536;   // round 9: Leif's ring alone held 28,973 emitters of the 30,000, the far settlements' lights got the rest
    lg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(ML * 3), 3).setUsage(THREE.DynamicDrawUsage));
    lg.setAttribute('lv', new THREE.BufferAttribute(new Float32Array(ML), 1).setUsage(THREE.DynamicDrawUsage));
    lg.setDrawRange(0, 0); lg.userData.max = ML;
    bindDeclared(LIGHT_VERT); bindDeclared(LIGHT_FRAG);
    this.lights = new THREE.Points(lg, new THREE.ShaderMaterial({ uniforms: this.uniforms, vertexShader: LIGHT_VERT, fragmentShader: LIGHT_FRAG,
      blending: THREE.AdditiveBlending, depthWrite: false, transparent: false }));
    this.lights.frustumCulled = false; this.lights.renderOrder = -7.5; this.lights.visible = false; this.group.add(this.lights);
    for (const m of [this.box, this.boxFar, this.boxS, this.boxFarS, this.boxF, this.boxFarF, this.facet, this.facetF, this.struct]) { m.frustumCulled = false; m.renderOrder = -8; m.visible = false; this.group.add(m); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(9), 3));
    this.clearer = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, depthTest: false }));
    this.clearer.frustumCulled = false; this.clearer.renderOrder = -7;
    this.clearer.onBeforeRender = (r) => { r.state.buffers.depth.setMask(true); r.clearDepth(); };
    // THE FAR PASS AS PIXEL ART (Leif 2026-11-29: "instead of normal anti-aliasing we can simply render noisy details and
    // features and terrain as pixel art like the sky"; "far and noisy terrain pixelated to reduce noise and improve
    // performance while stylized"). Everything beyond the chunks (LOD terrain, the 1:1 surface ring, far castles, far lights)
    // draws in its own scene into a target at FAR_SCALE of the canvas, no MSAA, and is composited over the sky with nearest
    // upscaling (farQuad, renderOrder -8): every far pixel a crisp FAR_SCALE^-1 square block, a quarter of the fragments.
    // The voxel world then draws over it at full resolution; the far pass never wrote the main target's depth, so the old
    // depth clear between the two (a mid-pass flush on tile GPUs) is gone
    this.farScene = new THREE.Scene(); this.farScene.name = 'far'; this.farScene.add(this.group);
    this.farScale = 2 / PXG.BP;   // the far pass at half the canvas's own pixels (src/pxgrid.js: the buffer is already half the canvas on desktop, so 1 there)   // half resolution, then pixelated as an image: 4 x 4 screen-pixel big pixels, 8 x 8 far away (lod/fartaa.js); a quarter of the far fragments
    this.farRT = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: true, stencilBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, generateMipmaps: false });
    const fq = new THREE.BufferGeometry(); fq.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    this.farRT.depthTexture = new THREE.DepthTexture(1, 1, THREE.FloatType);   // the temporal pass reprojects by it (lod/fartaa.js)
    this.taa = new FarTAA();
    this.farQuad = new THREE.Mesh(fq, new THREE.ShaderMaterial({ uniforms: { farTex: { value: this.farRT.texture }, farDep: { value: this.farRT.depthTexture }, pxInfo: { value: new THREE.Vector3(2, 1000, PX4_D) }, pxOff: { value: new THREE.Vector2() }, farFull: { value: 1 }, farPad: { value: 0 } },
      vertexShader: TAA_VERT,
      // premultiplied by coverage (fartaa.js): covered pixels replace the sky, edge pixels blend over it, uncovered ones
      // keep it and take any additive far lights on top; nearest: every far pixel a crisp block
      fragmentShader: COMPOSE_FRAG, defines: { BP: PXG.BP },   // BP: the big pixel in drawing-buffer pixels (src/pxgrid.js)
      depthTest: false, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor }));   // alpha: the pixel-art mask (post.js pxArt), times (1 - coverage)
    this.farQuad.frustumCulled = false; this.farQuad.renderOrder = -8; this.farQuad.name = 'farQuad';
    game.scene.add(this.farQuad);
    this.frustum = new THREE.Frustum(); this.pv = new THREE.Matrix4(); this.box3 = new THREE.Box3(); this._dir = new THREE.Vector3();
    this.tiles = new Map();           // key -> { key, x, z, size, box, layer, ready, used, minY, maxY }
    this.picked = []; this.fadingOut = []; this.vel = [0, 0]; this.fx = { fades: 0, pops: 0, t0: performance.now() }; this.epoch = 0; this.wgen = -1; this.seed = null; this.frame = 0;
    this.inbox = []; this.fallbackQueue = [];
    this.stats = { tiles: 0, drawn: 0, boxes: 0, facets: 0, tris: 0, calls: 0, built: 0, buildMs: 0, ms: 0, pending: 0,
      mode: 'workers', workerErr: 0, tileErr: 0, want: 0, ready: 0, cover: 0, holes: 0, tCover: null, tFull: null, previews: 0, cached: 0, tPreview: null };
    this.far = new FarStructs(this);
    this.surf = new FarSurface(this);
    this.imp = new Impostors(this);
    this.trees = new FarTrees(this);
    this.forest = new FarForest(this);
    this.startWorkers();
  }

  // dev: src/lodworker.js next to src/lod.js; bundle: dist/lodworker.js, else ../src/lodworker.js. A worker
  // that fails to load (slow or lossy link) is retried twice per URL; if none starts, tiles are sampled
  // on the main thread in small time slices (last resort, stats.mode = 'main')
  startWorkers(urls = [new URL('./lodworker.js', import.meta.url), new URL('../src/lodworker.js', import.meta.url)], tries = 0) {
    for (const w of this.workers || []) w.terminate();
    this.workers = [];
    if (!urls.length) { console.warn('LOD: no worker, sampling tiles on the main thread'); this.stats.mode = 'main'; this.resend = true; return; }
    // LOD workers + chunk workers <= cores - 1 (an 8-core M1 with 6 chunk workers gets 1 LOD worker)
    const cw = this.game.world?.workers?.length || 4;
    // desktops with 8+ cores always get two: an M1 with 6 chunk workers got one, and the surface ring, the far sites and
    // the tiles queued behind each other on it (Leif's samples: ring 0 of 281 patches); the last one runs the ring
    const hc = navigator.hardwareConcurrency || 4;
    const n0 = this.game.mobile?.lodWorkers || (hc >= 8 ? 2 : Math.max(1, Math.min(2, hc - 1 - cw)));
    // ring-only workers (round 10: the ring took ~140 s to fill on Leif's M1, ~1.5 s of light + mesh a patch on one worker
    // that also had a third of the tiles): desktops with 8+ cores get one more LOD worker that only builds ring patches;
    // the ring's patches are spread over it and the last tile worker (farsurf.js pool). ?ringw=N sets the number
    let rq = null; try { rq = new URLSearchParams(location.search).get('ringw'); } catch { rq = null; }
    const nr = rq != null ? Math.max(0, Math.min(4, +rq || 0)) : (!this.game.mobile && hc >= 8 ? 1 : 0);
    this.nTile = n0;
    const n = n0 + nr;
    let failed = false;
    const fail = () => {
      if (failed) return; failed = true; this.stats.workerErr++;
      const again = tries < 2;
      setTimeout(() => {
        this.startWorkers(again ? urls : urls.slice(1), again ? tries + 1 : 0);
        this.pausedAll = this.pausedStruct = this.pausedAllow = undefined;          // new workers: send the pause state again
        for (const nw of this.workers) nw.postMessage(this.initMsg());
        this.resend = true;
      }, again ? 1500 * (tries + 1) : 0);
    };
    this.stats.mode = 'workers';
    for (let i = 0; i < n; i++) {
      try {
        const w = new Worker(urls[0], { type: 'module' });
        w.onmessage = (e) => { const d = e.data; if (d && (d.t === 'diag' || d.t === 'air' || d.t === 'evil')) this.ctl(d); else this.inbox.push(d); };   // small answers skip the tile queue
        w.onerror = (e) => { e.preventDefault?.(); fail(); };
        this.workers.push(w);
      } catch { fail(); return; }
    }
  }

  reset() {
    this.epoch++;
    for (const t of this.tiles.values()) this.release(t);
    for (const f of this.fadingOut) if (f.freeLayer !== undefined) this.free.push(f.freeLayer);
    this.fadingOut = [];
    this.tiles.clear(); this.picked = []; this.inbox.length = 0; this.fallbackQueue = []; this.fallbackJob = null; this.lastSel = null;
    this.loadT = new Map(); this.maskSig0 = false;
    this.t0 = performance.now(); this.stats.tCover = this.stats.tFull = this.stats.tPreview = null;
    this.seed = this.game.seed; this.wgen = this.game.world.gen; this.dim = this.game.world.dim;
    for (const w of this.workers) w.postMessage(this.initMsg());
    this.fallbackGen = null;
    this.fdraw?.reset(); this.far?.reset(); this.surf?.reset(); this.imp?.reset(); this.trees?.reset(); this.forest?.reset(); this.taa?.reset();
  }
  // the worker's init: seed, epoch, imported world, block colours, and the block registrations and atlas tile names
  // of the chunk workers (world.js _initMsg), so the far detail it meshes has the main thread's block ids and tiles
  // far detail in the chunk material's tile encoding (greedy-merged, per-block variants as the chunks): when the chunk
  // material is volume-lit (world.js lvOn); ?nofartile turns it off
  get farTiles() { let q = null; try { q = new URLSearchParams(location.search); } catch { q = null; } return !!this.game.world?.lvOn && !q?.has('nofartile'); }
  initMsg() {
    const im = this.game.world?._initMsg;
    return { t: 'init', siteRules: SITE_RULES.v, seed: this.seed, epoch: this.epoch, imported: this.importedMeta(), colours: this.blockColours(), extraBlocks: im?.extraBlocks || [], texNames: im?.texNames || null, lv: this.farTiles, forest: !!this.forest?.on, wsides: /[?&]ringwsides\b/.test(location.search), ringWater: /[?&]ringwater=1\b/.test(location.search), gencore: !!im?.gencore, genModule: im?.genModule || null, genHostHypot: im?.genHostHypot ?? null };
  }
  // average top / side colour of every block from the painted atlas (sent to the workers for structure cells)
  blockColours() {
    if (this._bc) return this._bc;
    try { const cv = this.game.atlasCanvas; if (cv?.getContext) this._bc = blockColours(cv.getContext('2d').getImageData(0, 0, cv.width, cv.height)); } catch { this._bc = null; }
    return this._bc;
  }
  // the imported world's summary (src/mcimport/blend.js importSource) so far terrain blends into it like near terrain
  importedMeta() { const m = this.game.meta?.imported; return m ? { cols: m.cols, edges: m.edges || [], coarse: m.coarse || null } : null; }
  // Options: Far View range ('max' 1, 'far' 0.5, 'medium' 0.25 of the full range); perf.js's adaptive level also
  // calls this under load. A range change never drops a tile (Leif 2026-11-29: "obviously reloading and flickering"):
  // the next select() keeps every built tile inside the new range and only plans the ring that changed; changes
  // under 15 % are ignored (hysteresis against the adaptive level flapping)
  setRange(mul = 1) {
    const r = Math.max(2048, Math.min(ROOT, Math.round(this.baseRange * mul)));
    if (r === RANGE || Math.abs(r - RANGE) < RANGE * 0.15) return;
    RANGE = r; this.resend = true; this.dirty = true;
  }
  release(t) { if (t.layer >= 0 && t.layer !== this.PH) this.free.push(t.layer); t.layer = -1; t.ready = false; }

  // call every frame after main.js has set the fog uniforms; ok = not underwater / in lava / blinded
  update(ok = true) {
    const t0 = performance.now(), g = this.game, w = g.world, cam = g.camera;
    const deep = cam.position.y < -1025;   // below the world floor (The Deep): no surface terrain or sky up a shaft
    if (g.sky?.dome && g.sky.dome.userData.deepHid !== deep) { g.sky.dome.userData.deepHid = deep; g.sky.dome.visible = !deep; }
    if (this.workers?.length && t0 - (this.diagT || 0) > 2000) { this.diagT = t0; this.workers.forEach((wk, i) => wk.postMessage({ t: 'diag', epoch: this.epoch, i })); }   // worker state every 2 s (lod.wk)
    if (g.sky && g.sky.evilAsync === undefined) g.sky.evilAsync = new URLSearchParams(location.search).has('noevilw') ? null : (q, cb) => this.evilAsk(q, cb);   // the evil field's generator part off the main thread (sky.js updateEvil)
    if (g.sky && g.sky.airAsync === undefined) g.sky.airAsync = new URLSearchParams(location.search).has('noairw') ? null : (x, z, cb) => this.airAsk(x, z, cb);   // biome air off the main thread (sky.js biomeAir)
    const active = this.enabled && ok && g.playing && g.seed !== undefined && w.dim === 0 && !deep;
    this.group.visible = active && !(g.world?.cullOn && g.world.vis?.enclosed);   // in a sealed cave nothing far can be seen (world.js cull: enclosed)
    if (!active) { if (cam.far !== 1000) { cam.far = 1000; cam.updateProjectionMatrix(); } return; }
    if (w.gen !== this.wgen || g.seed !== this.seed) this.reset();
    this.frame++;
    const u = w.uniforms;
    // the working range eases toward RANGE (~1 s): fog, camera far plane and the tile selection move together, so a
    // range change (options, adaptive level) slides the horizon instead of snapping it
    const nowMs = performance.now(), dtR = Math.min(0.1, (nowMs - (this.rangeT || nowMs)) / 1000); this.rangeT = nowMs;
    if (!this.range || Math.abs(this.range - RANGE) < 8) this.range = RANGE; else this.range += (RANGE - this.range) * Math.min(1, dtR * 2.5);
    const R = Math.round(this.range);
    u.fogNear.value = 0; u.fogFar.value = R;
    const far = R * 1.5;
    if (cam.far !== far) { cam.far = far; cam.updateProjectionMatrix(); }
    const P = this.uniforms.lodProj.value.copy(cam.projectionMatrix), e = P.elements, n0 = 2;
    e[10] = -(far + n0) / (far - n0); e[14] = -2 * far * n0 / (far - n0);
    const px = cam.position.x, pz = cam.position.z;
    this.uniforms.pxScale.value = (g.renderer?.domElement?.height || 720) * this.farScale / (2 * Math.tan(cam.fov * Math.PI / 360));   // the far pass's own pixels
    this.uniforms.skyTexOn.value = (w.dim === 0 && g.sky?._skyBaked) ? 1 : 0;
    const PT = this._pt || (this._pt = {}); let tq = performance.now();
    const lap = (k) => { const t = performance.now(); PT[k] = (PT[k] || 0) * 0.95 + (t - tq) * 0.05; tq = t; };   // per-part main-thread ms (smoothed), perf samples lod.parts
    this.updateMask(px, pz); lap('mask');
    { const dt = performance.now() - (this.hideT || 0); if (dt > 500 || (this.hidePend && dt > 200)) this.hideUnder(); }
    lap('hide');
    const ls = this.lastSel;
    // structure work waits until the near world is playable and while chunk streaming is busy; terrain tiles never
    // wait (the worker ignores the pause for them): the ground under an unready column must always be there
    const W = this.game.world, pauseAll = !this.game.playing, pauseStruct = pauseAll || (W?.stats?.inflight | 0) > (W?.workers?.length | 0);
    // round 14 (ground first, RENDER-SPEC rule 7; Leif's M1 v0.53.134: 3 LOD workers busy for 1-3 minutes at a stretch beside
    // 5 chunk workers on 8 cores, and a chunk section took 300-1,400 ms of worker time against 13-40 ms with the LOD workers
    // idle): while the 3 x 3 columns round a standing or walking player are not in (at most ~10 s), the LOD workers run
    // only terrain tiles; the ring, far sites, structures and tree sprites wait. OFF by default (`?lodnear=1` for A/B on
    // the M1): on debian (4 cores, one LOD worker) the same QA flight ended with 225 of 456 LOD tiles ready and coarse
    // preview cubes round the player against 301 of 349 and real terrain with it off, while the chunk streaming was as
    // good either way (scratchpad r14/stream-tree2 vs stream-tree3)
    const pauseNear = !pauseAll && !!this._pauseNear && (this.lodNearOn ??= /[?&]lodnear=1(&|$)/.test(globalThis.location?.search || ''));
    // round 15 worker budget (Leif's M1 dumps 2026-12-01/02: a chunk section took 13-40 ms of worker time while the 3 LOD
    // workers were idle and 300-5,200 ms while 2-3 of them were busy: 5 chunk + 3 LOD workers + main on 8 cores). At most
    // cores - 2 workers busy at once across chunk + LOD: the LOD workers from the end of the list (the ring worker first,
    // then the second tile worker) are HELD (no step at all, messages still answered) while that many chunk workers have
    // jobs out. Floor: one LOD worker always runs (the far view never stops), except while the 5 x 5 columns round the player
    // are missing (world.js nearHoles), at most 10 s at a stretch, when the chunk workers get every core. Re-judged twice a
    // second; a hold lasts at least 500 ms. Never on 4-core machines with 2 chunk + 1 LOD worker (allow = 1 = all).
    // `?wbudget=0` turns it off. Telemetry: lod.stats.budget, lod.wk[].pause 'H', stream.stats.busyWorkers (his reports)
    let allow = this.workers.length;
    if (!pauseAll && this.workers.length && (this.budgetOn ??= !/[?&]wbudget=0(&|$)/.test(globalThis.location?.search || '')) && !this.game.mobile) {
      const tb = performance.now();
      if (tb - (this._bT || 0) >= 500) {
        this._bT = tb;
        const cores = navigator.hardwareConcurrency || 4, max = Math.max(2, cores - 2), busy = W?.stats?.busyWorkers | 0;
        const nh = (W?._nh | 0) > 0;
        if (!nh) this._bNh = 0; else if (!this._bNh) this._bNh = tb;
        // the floor drops to 0 only on 8+ cores, where the contention was measured (his M1); on debian (4 cores, 2 chunk +
        // 1 LOD worker) round 14 measured no streaming gain from holding the LOD worker, and the first run of this budget
        // held its only LOD worker 6.3 s after a teleport (r15/own/faraim2)
        const floor = nh && cores >= 8 && tb - this._bNh < 10000 ? 0 : 1;
        this._bAllow = Math.max(floor, Math.min(this.workers.length, max - busy));
        const B = this.stats.budget || (this.stats.budget = { cores, max, busy: 0, allow: this.workers.length, holds: 0, heldMs: 0, floor0Ms: 0 });
        if (this._bAllow < B.allow) B.holds++;
        if (B.allow < this.workers.length) B.heldMs += tb - (this._bT0 || tb);
        if (B.allow === 0) B.floor0Ms += tb - (this._bT0 || tb);
        this._bT0 = tb; B.busy = busy; B.allow = this._bAllow;
      }
      allow = this._bAllow ?? this.workers.length;
    }
    if (pauseAll !== this.pausedAll || pauseStruct !== this.pausedStruct || pauseNear !== this.pausedNear || allow !== this.pausedAllow) {
      this.pausedAll = pauseAll; this.pausedStruct = pauseStruct; this.pausedNear = pauseNear; this.pausedAllow = allow;
      if (pauseNear) this.stats.nearPauses = (this.stats.nearPauses || 0) + 1;
      this.workers.forEach((wk, i) => wk.postMessage({ t: 'pause', all: pauseAll, struct: pauseStruct, near: pauseNear, hold: i >= allow }));
      if (!pauseStruct) this.resend = true;                    // streaming calmed: queue the structure jobs now
    }
    if (this.structMore && !pauseStruct && this.frame % 120 === 0) { this.structMore = false; this.resend = true; }
    if (!ls || Math.abs(px - ls[0]) > MIN / 4 || Math.abs(pz - ls[1]) > MIN / 4 || this.resend || Math.abs(R - (this.selR || 0)) > 256) { this.select(px, pz, R); this.resend = false; }
    lap('select');
    this.receive(t0); lap('receive');
    const nowS = performance.now() / 1000;
    this.uniforms.lodTime.value = nowS;
    // movement for load-order prediction (blocks per second, smoothed)
    if (this.lastPos) { const dt = Math.max(1e-3, nowS - this.lastPos[2]); this.vel[0] = this.vel[0] * 0.9 + (px - this.lastPos[0]) / dt * 0.1; this.vel[1] = this.vel[1] * 0.9 + (pz - this.lastPos[1]) / dt * 0.1; }
    this.lastPos = [px, pz, nowS];
    if (this.fadingOut.length && this.fadingOut.some(f => nowS - f.since > FADE_S)) {
      for (const f of this.fadingOut) if (nowS - f.since > FADE_S && f.freeLayer !== undefined) this.free.push(f.freeLayer);
      this.fadingOut = this.fadingOut.filter(f => nowS - f.since <= FADE_S); this.structDirty = true;
    }
    if (this.dirty) { const prev = this.picked; this.picked = this.pickTiles(); this.dirty = false; this.transitions(prev, nowS); this.structDirty = true; }
    lap('pick');
    if (this.trees) { if (this.picked !== this._treePick) { this._treePick = this.picked; this.trees.dirty = true; if (this.forest) this.forest.dirty = true; } this.trees.fill(this.picked); }
    this.forest?.fill(this.picked);
    lap('trees');
    // far entities (empire patrols, camps, musters): refreshed once a second, drawn with the structure boxes
    if (nowS - (this.farT || 0) > 1) { this.farT = nowS; try { this.farBoxes = farEntityBoxes(g, px, pz, Math.min(RANGE, STRUCT_RANGE)); } catch (e) { this.farBoxes = null; this.lastErr = String(e); } this.structDirty = true; }
    // the structure instance buffer (up to 40k boxes, ~2 MB) is refilled at most 5x a second: a box set appearing up to
    // 200 ms into its tile's 500 ms fade is invisible, a refill on every arriving tile was a stutter
    if (this.oldBoxesUntil && nowS > this.oldBoxesUntil) { this.oldBoxesUntil = 0; this.structDirty = true; }   // replaced box sets have faded out: drop them from the buffer
    // 1:1 far structures: preload around the player (worker 0), mesh ~2 ms a frame on this thread
    if (this.workers.length && this.game.playing) {
      const cd = this._dir.set(0, 0, -1).applyQuaternion(cam.quaternion), cl = hypR(cd.x, cd.z) || 1;
      this.far.want(px, pz, cd.x / cl, cd.z / cl, this.workers[0], this.epoch);
      // ground first (RENDER-SPEC rule 7: ground -> near -> castles -> terrain outward): while the player stands or walks and the
      // 3 x 3 columns round them are not in yet, the ring asks for nothing new, so its patch generation (0.6-1.7 s each on
      // Leif's M1) does not take cores from the chunk workers. Flying keeps it going: the approach view is the ring's job
      const W = g.world, sp = hypR(...(this.vel || [0, 0]));
      let ground = true; if (sp < 8 && W?.chunks) { const qx = Math.floor(px / 16), qz = Math.floor(pz / 16); for (let dz = -1; dz <= 1 && ground; dz++) for (let dx = -1; dx <= 1; dx++) if (!W.chunks.getN?.(qx + dx, qz + dz)) { ground = false; break; } }
      // held at most ~10 s of time (round 9: this counted frames, 600 = a minute at Leif's 10 fps)
      const tg = performance.now(); if (ground || !this.groundT) this.groundT = tg;
      this.stats.groundWait = Math.round(tg - this.groundT);
      this._pauseNear = !ground && sp < 8 && this.stats.groundWait <= 10000;   // sent to the workers next frame (pause.near above)
      if (ground || this.stats.groundWait > 10000) this.surf.update(px, pz, cd.x / cl, cd.z / cl, this.ringPool(), this.epoch);   // never held more than ~10 s
    }
    lap('farsurf');
    if (this.fdraw) { const tp = performance.now(); this.fdraw.pump(); this.stats.farPumpMs = (this.stats.farPumpMs || 0) * 0.95 + (performance.now() - tp) * 0.05; }   // far detail upload + fades, ms a frame (smoothed)
    lap('pump');
    if (this.imp) { try { this.imp.update(cam, g.renderer); } catch (e) { this.imp.stats.err = String(e.message || e); } }   // far sites beyond ~400 blocks: sprites baked from their real meshes
    lap('imp');
    if (this.structDirty && nowS - (this.structT || 0) > 0.2) { this.structDirty = false; this.structT = nowS; this.fillStructs(px, pz, nowS); }
    lap('structs');
    this.horizon(cam); lap('horizon');
    this.draw(cam); try { this.runCull(); } catch (e) { this.noRunCull = true; this.lastErr = 'runCull ' + (e?.message || e); } lap('draw');
    this.stats.ms = this.stats.ms * 0.95 + (performance.now() - t0) * 0.05;
  }

  // chunk mask: 255 where voxels are fully shown. Hand-over on one clock: the ramp starts at the column's
  // c.fadeT (performance.now() ms; the engine sets it when the column is meshed and lit and dithers the chunk in
  // over FADE_MS; c.fadeT === null = not shown yet, the LOD stays), else when it first appears ready. LOD
  // structures dither out over the ramp; LOD terrain stays under the chunk until the ramp completes.
  updateMask(px, pz) {
    const w = this.game.world, cx = Math.floor(px / 16) - MASK / 2, cz = Math.floor(pz / 16) - MASK / 2, FADE = FADE_MS;
    const sig = w.chunks.size * 7 + w.stats.uploads + (this.surf?.ver || 0) * 131 + (this.far?.topVer || 0) * 977;
    if (sig === this.maskSig && cx === this.maskX && cz === this.maskZ && !this.ramping) return;
    this.maskSig = sig; this.maskX = cx; this.maskZ = cz;
    const d = this.maskData, now = performance.now(), seen = this.loadT || (this.loadT = new Map()), keep = this._maskKeep || (this._maskKeep = new Set());   // round 12: numeric keys, one reused set (were a string a chunk a pass)
    keep.clear();
    d.fill(0); this.ramping = false;
    const top = this.far?.secTop?.size ? this.far.secTop : null;
    for (const c of w.chunks.values()) {
      const x = c.cx - cx, z = c.cz - cz;
      if (!(x >= 0 && z >= 0 && x < MASK && z < MASK && c.meshes)) continue;
      if (c.fadeT === null) { this.ramping = true; continue; }          // meshed but not shown yet (engine)
      const k = (c.cx + 32768) * 65536 + (c.cz + 32768); keep.add(k);
      let t = c.fadeT ?? seen.get(k); if (t === undefined) seen.set(k, t = this.maskSig0 ? now : now - FADE);   // the first fill (world start) is instant
      let v = Math.min(255, 1 + Math.round((now - t) / FADE * 254));
      if (v < 255) this.ramping = true;
      // a far structure stands in this column higher than the chunk's sections that have landed (a tower above the
      // surface band and above the streaming window): the column counts as not quite shown (254), so the far castle
      // mesh keeps drawing there (behind the real chunk, which draws over it) until the real tower top is in (Leif
      // 222905: "sometimes goes away completely and then comes back a couple seconds later")
      else if (top) { const st = top.get(c.cx + ',' + c.cz); if (st !== undefined && !c.has?.has(st)) v = 254; }
      d[(z * MASK + x) * 2] = v;
    }
    if (this.surf?.mask(d, cx, cz, MASK)) this.ramping = true;   // green: the surface ring's patches
    // round 11 (flight probe: updateMask + hideUnder 44-66 ms frames, re-run on every chunk upload and every frame of a fade
    // ramp): covered() and hideUnder() read only which cells are fully shown (255), so they re-run only when that set
    // (or the mask's origin) changed; hideUnder's 500 ms refresh (update) still catches new patch levels and staged sites
    let fh = cx * 73856093 ^ cz * 19349663;
    for (let i = 0; i < d.length; i++) if (d[i] >= 255) fh = (Math.imul(fh ^ (i + 1), 0x9E3779B1) + 0x7F4A7C15) | 0;
    this.maskSig0 = true;
    if (fh !== this.fullH || !this.coverMemo) { this.fullH = fh; this.coverMemo = new Map(); if (now - (this.hideT || 0) > 200) this.hideUnder(); else this.hidePend = true; }   // at most 5 hideUnder a second (a late hide only draws what the chunk covers)
    if (seen.size > keep.size * 2 + 64) for (const k of [...seen.keys()]) if (!keep.has(k)) seen.delete(k);
    this.maskTex.needsUpdate = true;
    this.uniforms.maskInfo.value.set(cx, cz, MASK);
  }
  // ring patches and 1:1 far sites standing wholly under shown chunks are not drawn at all (frame-rate work, 2026-11-29:
  // they were drawn and only collapsed per vertex: millions of triangles on Leif's M1 for nothing). Re-run when the
  // mask changes and twice a second (a patch's new level, a staged site that just came in)
  hideUnder() {
    if (!this.maskData || this.maskX === undefined) return;
    const d = this.maskData, under = (x0, z0, x1, z1) => {
      const a = Math.floor(x0 / 16) - this.maskX, b = Math.floor(z0 / 16) - this.maskZ, c = Math.floor(x1 / 16) - this.maskX, e = Math.floor(z1 / 16) - this.maskZ;
      if (a < 0 || b < 0 || c >= MASK || e >= MASK) return false;
      for (let z = b; z <= e; z++) for (let x = a; x <= c; x++) if (d[(z * MASK + x) * 2] < 255) return false;
      return true;
    };
    let hid = 0;
    // a mesh partly under shown chunks draws only the runs of the chunks still to come (farmesh.js runs, real-resolution
    // meshes): geometry groups over the visible runs, adjacent ones merged; none left = under
    const shown = (cx, cz) => { const x = cx - this.maskX, z = cz - this.maskZ; return x >= 0 && z >= 0 && x < MASK && z < MASK && d[(z * MASK + x) * 2] >= 255; };
    const S = this.surf;
    const MD = !!this.game.world?.multiDraw?.();
    // round 12 (flight probe: hideUnder 44-65 ms frames): a mesh whose runs' chunks show and band exactly as at its last
    // pass keeps its groups / multi-draw list; only meshes over chunks that changed are rebuilt
    const runs = (m, ring) => {
      const R = m.userData.runs; if (!R) return false;
      let sig = MD ? 7 : 3;
      for (let i = 0; i < R.length; i += 4) sig = (Math.imul(sig, 31) + (shown(R[i], R[i + 1]) ? 1 : 0) + (ring && !S.inBand(R[i], R[i + 1]) ? 2 : 0) + 1) | 0;
      if (m.userData.hsig === sig && m.userData.hgeo === m.geometry && m.userData.hmat === m.material) { hid += m.userData.hskip; return m.userData.hres; }
      const h0 = hid, r = runs0(m, ring);
      m.userData.hsig = sig; m.userData.hgeo = m.geometry; m.userData.hmat = m.material; m.userData.hskip = hid - h0; m.userData.hres = r;
      return r;
    };
    const runs0 = (m, ring) => {
      const R = m.userData.runs, g = m.geometry, base = Array.isArray(m.material) ? m.material[0] : m.material;
      if (!R) return false;
      const out = []; let skip = 0, hard = false;
      for (let i = 0; i < R.length; i += 4) {
        if (shown(R[i], R[i + 1])) { skip += R[i + 3]; continue; }
        if (ring && !S.inBand(R[i], R[i + 1])) { skip += R[i + 3]; hard = true; continue; }   // ring: only its chunks within the 1:1 band (farsurf.js inBand); never merged over (no shader collapse there)
        const s0 = R[i + 2] * 6, c = R[i + 3] * 6, l = out[out.length - 1];
        if (l && l.start + l.count === s0) l.count += c; else out.push({ start: s0, count: c, materialIndex: 0, hard });
        hard = false;
      }
      if (!out.length) return true;
      // WEBGL_multi_draw (round 9): the exact runs in one call, no gap merging (the merged gaps' quads still cost their
      // vertices, collapsed under shown chunks) and no cap on their number
      if (MD) {
        // the candidate runs per chunk (cx, cz, byte start, index count): runCull keeps those whose chunk is in the view
        // frustum each frame; until then all of them draw
        // (cx, cz, byte start, index count, face direction 0..5 or 6 any, nearest plane: farmesh.js runx)
        const C = [], X = m.userData.runx;
        for (let i = 0, j = 0; i < R.length; i += 4, j += 2) { if (shown(R[i], R[i + 1]) || (ring && !S.inBand(R[i], R[i + 1]))) continue; C.push(R[i], R[i + 1], R[i + 2] * 24, R[i + 3] * 6, X ? X[j] : 6, X ? X[j + 1] : 0); }   // Uint32 quad index: 6 indices x 4 bytes a quad
        const cand = Float64Array.from(C), nc = cand.length / 6;
        const md = g._md && g._md.starts.length >= nc ? g._md : { starts: new Int32Array(nc), counts: new Int32Array(nc), n: 0 };
        let n = 0, last = -1;
        for (let i = 0; i < cand.length; i += 6) { const st = cand[i + 2], c = cand[i + 3]; if (n && st === last) md.counts[n - 1] += c; else { md.starts[n] = st; md.counts[n] = c; n++; } last = st + c * 4; }
        md.n = n; g._md = md; m.userData.cand = cand;
        if (g.groups.length) g.clearGroups(); if (m.material !== base) m.material = base;
        hid += skip;
        return false;
      }
      // draw calls (Leif's M1 v0.53.73: 739 -> 2,311 calls a frame over a session; each run is a draw): runs closer than
      // GAP_Q quads merge (the quads between are collapsed per vertex under their shown chunk, lod/farvert.js), and a mesh
      // keeps at most MAX_RUNS draws, the smallest gaps merged first
      for (let i = out.length - 1; i > 0; i--) { const a = out[i - 1], b = out[i]; if (!b.hard && b.start - (a.start + a.count) < GAP_Q * 6) { skip -= (b.start - a.start - a.count) / 6; a.count = b.start + b.count - a.start; out.splice(i, 1); } }
      while (out.length > MAX_RUNS) {
        let bi = 0, bg = Infinity; for (let i = 1; i < out.length; i++) { if (out[i].hard) continue; const g = out[i].start - out[i - 1].start - out[i - 1].count; if (g < bg) { bg = g; bi = i; } }
        if (!bi) break;
        const a = out[bi - 1], b = out[bi]; skip -= bg / 6; a.count = b.start + b.count - a.start; out.splice(bi, 1);
      }
      if (skip < 1) skip = 0;
      if (!skip) { if (g.groups.length) g.clearGroups(); if (m.material !== base) m.material = base; return false; }
      g.groups = out; if (!Array.isArray(m.material)) m.material = [base];
      hid += skip;
      return false;
    };
    const apply = (m, u, ring) => { if (u) m.userData.hsig = undefined; if (!u) u = runs(m, ring); else if (m.userData.runs && (m.geometry.groups.length || m.geometry._md)) { delete m.geometry._md; m.userData.cand = null; m.geometry.clearGroups(); if (Array.isArray(m.material)) m.material = m.material[0]; } m.userData.under = u; m.visible = !u && !m.userData.hz && !m.userData.off; if (u) hid += m.userData.quads || 0; };
    if (this.surf) for (const p of this.surf.patches.values()) { const u = under(p.px * 64, p.pz * 64, p.px * 64 + 63, p.pz * 64 + 63); for (const m of p.meshes) apply(m, u, true); }
    if (this.far) for (const st of this.far.sites.values()) { const u = under(st.x0, st.z0, st.x1, st.z1); for (const m of st.meshes) apply(m, u); }
    this.stats.hiddenQuads = hid; this.hideT = performance.now(); this.hidePend = false;
  }
  // a tile entirely under loaded voxel chunks is skipped (memoised per mask state: it ran for every tile every frame)
  covered(t) {
    const cm = this.coverMemo; if (cm) { const v = cm.get(t.key); if (v !== undefined) return v; }
    const v = this._covered(t); if (cm && t.key) cm.set(t.key, v);
    return v;
  }
  _covered(t) {
    if (t.size > 512) return false;
    const x0 = t.x / 16 - this.maskX, z0 = t.z / 16 - this.maskZ, n = t.size / 16;
    if (x0 < 0 || z0 < 0 || x0 + n > MASK || z0 + n > MASK) return false;
    // fully shown chunks (red) or fully shown surface-ring patches (green): the vertex shader collapses every cell of such
    // a tile (loadedAt / ringAt), so submitting it only cost vertex work (~1 M triangles of the 1.2-1.4 M LOD terrain
    // triangles in view at the surface on debian, 2026-11-29)
    // round 11: a tile with water under the ring is still drawn: the ring leaves its water out (ringWater 0, round 10) and the
    // LOD water tops stand over its bed (lod/shaders.js ringAt), so skipping such a tile left the sea as a haze-coloured hole
    // (debian, 1.6 km off the castle over the sea: a pale band by day, a black one at night)
    const d = this.maskData, ringOk = !t.wet || this.uniforms.ringWater.value > 0.5;
    for (let z = z0; z < z0 + n; z++) for (let x = x0; x < x0 + n; x++) { const i = (z * MASK + x) * 2; if (d[i] < 255 && (!ringOk || d[i + 1] < 255)) return false; }
    return true;
  }

  // quadtree around the player: desired leaves + their ancestors (ancestors are the fallback while leaves build)
  select(px, pz, R = RANGE) {
    this.lastSel = [px, pz]; this.selR = R; this.sel = (this.sel || 0) + 1;
    const nodes = [];
    const dist = (x, z, s) => hypR(Math.max(x - px, 0, px - x - s), Math.max(z - pz, 0, pz - z - s));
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
    // jobs: biggest on screen first (distance / size, from where the player will be in ~2 s); tiles under loaded voxels last
    const qx = px + (this.vel?.[0] || 0) * 2, qz = pz + (this.vel?.[1] || 0) * 2;
    const predict = nd => hypR(Math.max(nd.x - qx, 0, qx - nd.x - nd.s), Math.max(nd.z - qz, 0, qz - nd.z - nd.s));
    // view direction: what the camera faces builds first (a tile straight behind counts as ~2.6x as far)
    const cam = this.game.camera, cd = cam ? this._dir.set(0, 0, -1).applyQuaternion(cam.quaternion) : null, cl = cd ? hypR(cd.x, cd.z) : 0;
    const fx = cl > 0.1 ? cd.x / cl : 0, fz = cl > 0.1 ? cd.z / cl : 0;
    const ahead = nd => { const cx = nd.x + nd.s / 2 - px, cz = nd.z + nd.s / 2 - pz, d = hypR(cx, cz); return d < nd.s ? 1 : 1 + 0.8 * (1 - (cx * fx + cz * fz) / d); };
    const jobs = [];
    for (const nd of nodes) {
      const k = this.key(nd.x, nd.z, nd.s);
      let t = this.tiles.get(k);
      if (!t) { t = { key: k, x: nd.x, z: nd.z, size: nd.s, box: true, layer: -1, ready: false, used: this.sel, minY: 0, maxY: 0 }; this.tiles.set(k, t); }
      t.used = this.sel;
      // pv: a preview first (nothing shows there yet); a tile showing its preview only needs the exact pass
      if (!t.ready || t.preview) jobs.push({ key: k, x: nd.x, z: nd.z, size: nd.s, box: t.box, dim: this.dim, epoch: this.epoch, pv: !t.ready, pr: predict(nd) / nd.s * ahead(nd) + (this.covered(t) ? 4 : 0) - (nd.s >= ROOT / 2 ? 10 : 0) });   // the two coarsest levels first: the whole horizon is real terrain within ~1 s
    }
    jobs.sort((a, b) => a.pr - b.pr);
    this.stats.pending = jobs.length;
    // no throttling: LOD workers are their own threads; a throttle starved the fine tiles and every structure job
    // on slower machines (chunk streaming always 'busy'). The order (coarse first, then nearest) is what matters.
    this.throttled = false;
    // structures (real block silhouettes, lights) are background jobs after all terrain, nearest first, once the near
    // world is playable. While chunk streaming is busy the worker runs only their coarse pass (a plan + milliseconds
    // per site: castles still show up while flying); the block emission that starved the chunk workers on an 8-core
    // laptop (Leif: 'why can't I enter another chunk') waits for calm (pause.struct, sent in update())
    if (this.dim === 0 && this.workers.length && this.game.playing) {
      const sj = [];
      for (const nd of nodes) {
        if (nd.d > STRUCT_RANGE || nd.s / N > 64) continue;   // coarser tiles: whole regions of plans per job (minutes, 0.5 GB+)
        const t = this.tiles.get(this.key(nd.x, nd.z, nd.s));
        if (t && !t.sDone && !this.covered(t)) sj.push({ key: t.key, x: nd.x, z: nd.z, size: nd.s, struct: true, dim: 0, epoch: this.epoch, pr: nd.d * ahead(nd) });   // nearest first, what the camera faces before what lies behind
      }
      sj.sort((a, b) => a.pr - b.pr);
      jobs.push(...sj);
    }
    if (this.workers.length) {
      // terrain round-robin; structure jobs all to worker 0 (one structure worker at most)
      const per = this.workers.map(() => []), nt = Math.min(this.nTile || per.length, per.length);   // ring-only workers (after nTile) take no tiles
      let r = 0;
      // the last worker runs the surface ring (farsurf.js) when there are two or more: it takes previews (the horizon
      // in a second) but no exact tiles, so the ring round the player is never queued behind the far terrain
      const nx = nt >= 2 ? nt - 1 : nt;
      for (const j of jobs) (j.struct ? per[0] : j.pv ? per[r++ % nt] : per[r++ % nx]).push(j);
      this.workers.forEach((wk, i) => wk.postMessage({ t: 'queue', epoch: this.epoch, jobs: per[i] }));
    } else this.fallbackQueue = jobs;
    this.evict();
    this.dirty = true;
  }
  key(x, z, s) { return s + ':' + x + ':' + z; }

  receive(t0) {
    // main-thread fallback (only if workers failed to start): lazy-load lodworker.js and advance one tile ~2 ms/frame
    if (!this.workers.length && (this.fallbackJob || this.fallbackQueue.length)) {
      if (!this._fallbackMod) {
        if (!this._fallbackLoading) { this._fallbackLoading = true; import('./lodworker.js').then(m => { this._fallbackMod = m; }, () => { this._fallbackLoading = false; }); }
      } else {
        if (!this.fallbackGen) { this.fallbackGen = new WorldGen(this.seed); const im = this.importedMeta(); if (im) this.fallbackGen.setImported?.(importSource(im)); }
        if (!this.fallbackJob) {
          const job = this.fallbackQueue.shift(), t = this.tiles.get(job.key);
          if (t && !t.ready) this.fallbackJob = { job, it: this._fallbackMod.sampleSteps(this._fallbackMod.sampler(this.fallbackGen, this.dim), job.x, job.z, job.size, job.box) };
        }
        const fj = this.fallbackJob;
        if (fj) {
          try {
            let r;
            while (!(r = fj.it.next()).done && performance.now() - t0 < 2);
            if (r.done) { this.fallbackJob = null; this.inbox.push({ t: 'tile', key: fj.job.key, epoch: this.epoch, ...r.value }); }
          } catch (err) { this.fallbackJob = null; this.inbox.push({ t: 'fail', key: fj.job.key, epoch: this.epoch, err: String(err) }); }
        }
      }
    }
    let made = 0;
    const T4 = T * T * 4;
    let seen = 0;
    while (this.inbox.length && made < 4 && (performance.now() - t0 < 1.2 || seen++ < 1)) {   // GPU uploads spread over frames: at most 4 tile layers (~300 KB) a frame; at least one message a frame (a slow frame never starves the inbox)
      const m = this.inbox.shift();
      if (m.epoch !== this.epoch) continue;
      if (m.t === 'horizon') { this.hz = m; this.hzOut = false; continue; }   // a horizon table (src/lod/horizon.js)
      if (m.t === 'site') { this.far.receive(m); made++; continue; }      // a structure's real blocks, meshed (src/lod/farstruct.js)
      if (m.t === 'surfmesh') { this.surf.receive(m); made++; continue; } // a surface ring patch (src/lod/farsurf.js)
      if (m.t === 'surfgen') { this.surf.receive(m); continue; }         // a pre-generated surface shell (cached in the worker)
      const t = this.tiles.get(m.key);
      if (m.t === 'trees') { this.trees?.receive(m, t); if (this.forest) this.forest.dirty = true; continue; }   // (the far forest stops lending this tile its voxel trees)
      if (m.t === 'forest') { this.forest?.receive(m, t); continue; }   // a far tile's trees as voxel instances (lod/farforest.js)   // a near tile's trees as sprite instances (lod/fartrees.js)
      if (m.t === 'boxes') {                            // a tile's structures arrived (any time after its terrain job)
        if (t) {
          const now = performance.now() / 1000;
          // a replacement set (the exact pass over the coarse one, a cached summary finished): the boxes it replaces
          // stay and dither out while the new ones dither in (Leif: never "obviously reloading and flickering")
          if (m.err && !m.boxes) { if (!m.more) t.sDone = true; this.lastErr = m.err; continue; }   // a failed pass: whatever shows stays
          if (t.boxes && m.boxes !== t.boxes) { t.oldBoxes = t.boxes; t.oldT = now; this.oldBoxesUntil = now + FADE_S + 0.05; }
          t.boxes = m.boxes || null; t.lights = m.lights || null; t.sDone = !m.more; if (m.more) this.structMore = true; t.sT = now;
          // roads tint the exact tile; before it (preview or nothing yet) they wait on the tile
          if (m.roads) { if (t.ready && !t.preview) this.applyRoads(t, m.roads); else t.roads = m.roads; }
          this.stats.structMs = Math.round(m.ms || 0); if (m.err) this.lastErr = m.err; if (m.cached) this.stats.cached++; this.dirty = true;
        }
        continue;
      }
      if (!t) continue;
      if (m.t === 'fail') {                             // sampling threw: show placeholder ground there, keep going
        if (t.ready) continue;
        this.stats.tileErr++; this.lastErr = m.err;
        t.layer = this.PH; t.minY = SEA - 2; t.maxY = SEA - 1; t.ready = true; this.dirty = true; continue;
      }
      const swap = t.ready && t.preview && !m.preview;  // the exact tile over its preview: cross-fade the layers
      if (t.ready && !swap) continue;                   // already exact (a late preview, a duplicate)
      if (!this.free.length) this.evict(true);
      let nl = this.free.length ? this.free.pop() : -1;
      if (nl < 0) { if (!swap) { this.inbox.unshift(m); break; } nl = t.layer; }   // no spare layer: write the exact tile in place
      const D = this.hmap.image.data;
      D.set(m.data, nl * T4);
      if (!m.preview && t.roads) { this.tintRoads(nl, t.roads); t.roads = null; }
      this.hmap.addLayerUpdate(nl); this.hmap.needsUpdate = true;
      const now = performance.now() / 1000;
      made++;                                           // one layer upload (72 KB) per unit of the per-frame budget, swaps included
      if (swap) {
        if (nl !== t.layer) { this.fadingOut.push({ t: Object.assign({}, t, { boxes: null }), since: now, freeLayer: t.layer }); t.fadeIn = now; }
      } else this.stats.pending = Math.max(0, this.stats.pending - 1);
      t.layer = nl; t.minY = m.minY; t.maxY = m.maxY; t.ready = true; t.preview = !!m.preview;
      t.hv = (t.hv | 0) + 1;                            // its heights changed (lod/farforest.js re-grounds what it lends)
      if (!m.preview && this.forest && t.size / N <= 4) this.forest.dirty = true;   // a near tile's own heights: the forest re-grounds the trees it lends it (lod/farforest.js)
      { let wet = false; const md = m.data; for (let i = 1; i < md.length; i += 4) if (md[i] > 0) { wet = true; break; } t.wet = wet; }   // round 11: any water cell (covered(): the ring leaves its water to the LOD)
      if (m.preview) { this.stats.previews++; if (this.stats.tPreview === null) this.stats.tPreview = Math.round(performance.now() - (this.t0 || 0)); }
      else { this.stats.built++; if (m.cached) this.stats.cached++; else this.stats.buildMs = this.stats.buildMs * 0.9 + m.ms * 0.1; }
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
      if (self?.ready) { veil.add(self); return { list: [self], full: true }; }   // stands in for finer tiles: veiled
      return { list, full: false };
    };
    const out = [], veil = new Set();
    let full = 0, holes = 0;
    for (const r of this.roots || []) {
      const p = pick(r);
      out.push(...p.list);
      if (p.full) full++;
      else { holes++; out.push({ ph: true, x: r.x, z: r.z, size: r.s, box: false, layer: this.PH, ready: true, minY: SEA - 2, maxY: SEA - 1 }); }
    }
    // fill progress for perf samples: share of root squares fully built, time to cover / to finish
    const st = this.stats, now = performance.now() - (this.t0 || 0);
    st.cover = this.roots?.length ? +(full / this.roots.length).toFixed(2) : 0; st.holes = holes;
    if (!holes && st.tCover === null) st.tCover = Math.round(now);
    if (!holes && !st.pending && st.tFull === null) st.tFull = Math.round(now);
    let want = 0, ready = 0;
    for (const t of this.tiles.values()) if (t.used === this.sel) { want++; if (t.ready) ready++; }
    st.want = want; st.ready = ready;
    for (const t of out) t.veil = veil.has(t);
    return out;
  }
  // road lines arrive after the terrain: tint a copy of the tile's layer and cross-fade from the old layer to it
  applyRoads(t, roads) {
    const T4 = T * T * 4, D = this.hmap.image.data, old = t.layer, nl = this.free.length > 8 ? this.free.pop() : old;
    if (nl !== old) D.copyWithin(nl * T4, old * T4, old * T4 + T4);
    this.tintRoads(nl, roads);
    this.hmap.addLayerUpdate(nl); this.hmap.needsUpdate = true;
    if (nl !== old) {
      const now = performance.now() / 1000;
      this.fadingOut.push({ t: Object.assign({}, t, { layer: old, boxes: null }), since: now, freeLayer: old });
      t.layer = nl; t.fadeIn = now;
    }
  }
  // (texel, strength, colour) triples into layer nl: colour -1 = a road (trodden), else a town street in its block colour
  tintRoads(nl, roads) {
    const T4 = T * T * 4, D = this.hmap.image.data;
    const c8 = v => Math.max(0, Math.min(255, Math.round(v * 255)));
    for (let i = 0; i < roads.length; i += 3) {
      const o = nl * T4 + roads[i] * 4, pc = roads[i + 2], m = roads[i + 1] * (pc < 0 ? 0.6 : 0.85);
      if (D[o + 1] >= 0) continue;                       // wet: no road
      const p = D[o + 2], r = Math.floor(p / 65536) / 255, g = Math.floor(p / 256) % 256 / 255, b = (p % 256) / 255;
      const [tr, tg, tb] = pc < 0 ? [0.55, 0.48, 0.38] : [Math.floor(pc / 65536) / 255, Math.floor(pc / 256) % 256 / 255, (pc % 256) / 255];
      D[o + 2] = c8(r + (tr - r) * m) * 65536 + c8(g + (tg - g) * m) * 256 + c8(b + (tb - b) * m);
    }
  }

  // a tile that newly shows dithers in over FADE_S; the shown tiles it replaces stay and dither out with the
  // complementary pattern (no pop). A replaced tile already evicted cannot fade: that is a 'pop' (perf sample)
  transitions(prev, now) {
    const was = new Set(prev.filter(t => !t.ph)), is = new Set(this.picked.filter(t => !t.ph));
    for (const t of is) if (!was.has(t)) {
      t.fadeIn = now; this.fx.fades++;
      const gone = prev.some(o => !o.ph && !is.has(o) && !o.ready && o.x < t.x + t.size && t.x < o.x + o.size && o.z < t.z + t.size && t.z < o.z + o.size);
      if (gone) this.fx.pops++;
    }
    for (const o of was) if (!is.has(o) && o.ready) { o.fadeIn = 0; this.fadingOut.push({ t: o, since: now }); }
    this.fadingOut = this.fadingOut.filter(f => {
      const keep = f.freeLayer !== undefined || (!is.has(f.t) && f.t.ready && now - f.since <= FADE_S);
      return keep;
    });
  }

  // the workers that build ring patches (farsurf.js), each with a share: the last tile worker (worker 0 too when it is the
  // only one) and the ring-only workers. Worker 0 also has the far sites, the evil field and biome air: with no ring-only
  // worker it takes a half share
  ringPool() {
    const W = this.workers, nt = Math.min(this.nTile || W.length, W.length);
    if (!W.length) return null;
    const P = this._rp; if (P && P.W === W && P.n === W.length) return P.list;
    const list = [];
    if (nt >= 2) list.push({ w: W[nt - 1], share: 1 });
    for (let i = nt; i < W.length; i++) list.push({ w: W[i], share: 1 });
    if (nt < 2 || list.length < 2) list.push({ w: W[0], share: list.length ? 0.5 : 1 });
    this._rp = { W, n: W.length, list };
    return list;
  }
  // control answers from the workers, handled as they arrive (not behind the tile uploads in the inbox)
  ctl(m) {
    if (m.epoch !== this.epoch) return;
    if (m.t === 'diag') { (this.wdiag ||= [])[m.i] = m.d; return; }   // worker state (perf samples lod.wk)
    if (m.t === 'air' || m.t === 'evil') { const cb = this.airCb?.get(m.id); if (cb) { this.airCb.delete(m.id); try { cb(m.t === 'air' ? m.a : m); } catch { /* sky only */ } } }   // sky.js biomeAir (airAsync), updateEvil (evilAsync)
  }
  // the overworld biome air at (x, z) from LOD worker 0 (its generator; answered between its job slices); false = no worker
  airAsk(x, z, cb) {
    if (!this.workers?.length || !this.enabled) return false;
    const M = this.airCb || (this.airCb = new Map());
    if (M.size > 16) M.clear();   // answers lost while the far view was off: the sky asks again
    const id = (this.airId = (this.airId || 0) + 1);
    M.set(id, cb);
    this.workers[0].postMessage({ t: 'air', epoch: this.epoch, id, x, z });
    return true;
  }
  // the generator's part of the evil field for a batch of cells (sky.js updateEvil), from LOD worker 0; false = no worker
  evilAsk(q, cb) {
    if (!this.workers?.length || !this.enabled) return false;
    const M = this.airCb || (this.airCb = new Map());
    if (M.size > 16) M.clear();
    const id = (this.airId = (this.airId || 0) + 1);
    M.set(id, cb);
    this.workers[0].postMessage(Object.assign({ t: 'evil', epoch: this.epoch, id }, q));
    return true;
  }
  // compact LOD state for perf.js samples (saves/metrics.jsonl)
  perfSample() {
    const s = this.stats;
    return { on: this.group.visible, mode: s.mode, workers: this.workers.length, wErr: s.workerErr, tErr: s.tileErr, want: s.want, ready: s.ready,
      pending: s.pending, drawn: s.drawn, cover: s.cover, holes: s.holes, tPreview: s.tPreview, tCover: s.tCover, tFull: s.tFull, previews: s.previews, cached: s.cached, tileMs: Math.round(s.buildMs), tris: s.tris, range: RANGE, structs: s.structs || 0, lights: s.lights || 0, farEnts: s.farEnts || 0, throttled: !!this.throttled, cpuMs: +(s.ms || 0).toFixed(2), pumpMs: +(s.farPumpMs || 0).toFixed(2), hidQ: s.hiddenQuads || 0, runClip: s.runClip || 0, wk: this.wdiag || null, hz: { ok: !!this.hzOk, quads: s.hzQuads || 0, tiles: s.hzTiles || 0 }, far: this.far ? { ...this.far.stats, pending: this.far.pending.length } : null, imp: this.imp ? { ...this.imp.stats } : null, parts: this._pt ? Object.fromEntries(Object.entries(this._pt).map(([k, v]) => [k, +v.toFixed(2)])) : null, trees: this.trees ? { ...this.trees.stats } : null, forest: this.forest ? { ...this.forest.stats } : null, surf: this.surf ? { ...this.surf.stats } : null, ...this.fxRates() };
  }
  fxRates() {
    const min = Math.max(1 / 60, (performance.now() - this.fx.t0) / 60000), r = { fadesPerMin: Math.round(this.fx.fades / min), popsPerMin: +(this.fx.pops / min).toFixed(1) };
    this.fx = { fades: 0, pops: 0, t0: performance.now() };
    return r;
  }

  // structure boxes of the picked tiles into the instance buffers (on pick change only), nearest tiles first;
  // the GPU clips what is off screen, boxes inside loaded chunks collapse in the vertex shader
  fillStructs(px, pz, now = performance.now() / 1000) {
    const g = this.struct.geometry, max = g.userData.max, A = g.attributes.sa.array, Bb = g.attributes.sb.array, C = g.attributes.sc.array;
    // boxes dither in from when their tile or the boxes themselves appeared (the later); boxes of tiles fading
    // out dither out with them
    const list = this.picked.filter(t => t.ready && (t.boxes || t.lights)).map(t => [t, Math.max(t.fadeIn || 0, t.sT || 0)]);
    for (const f of this.fadingOut) if (f.t.ready && f.t.boxes) list.push([f.t, -f.since]);
    for (const [t] of list) t.d = hypR(Math.max(t.x - px, 0, px - t.x - t.size), Math.max(t.z - pz, 0, pz - t.z - t.size));
    list.sort((a, b) => a[0].d - b[0].d);
    const withBoxes = list.filter(([t]) => t.boxes);
    // a tile's replaced box set (coarse -> exact) dithers out over FADE_S with the complementary pattern
    for (const [t, f0] of [...withBoxes]) if (t.oldBoxes) { if (now - t.oldT > FADE_S || f0 <= 0) t.oldBoxes = null; else withBoxes.push([{ boxes: t.oldBoxes, d: t.d }, -t.oldT]); }
    let n = 0;
    const far = this.far?.grid.size ? this.far : null;
    // round 11 (flight probe: fillStructs 60-290 ms frames, most of it surf.covers' string keys per box): the ring's cover
    // test reads the chunk mask's green channel (255 = a shown, faded-in patch chunk within the 1:1 band: the same test,
    // farsurf.js mask) instead of a patch lookup per box
    const MD = this.maskData, mX = this.maskX, mZ = this.maskZ;
    const surf = this.surf?.patches.size && MD && mX !== undefined ? { covers: (x, z) => { const a = Math.floor(x / 16) - mX, b = Math.floor(z / 16) - mZ; return a >= 0 && b >= 0 && a < MASK && b < MASK && MD[(b * MASK + a) * 2 + 1] >= 255; } } : null;
    // round 13 (flight probe: fillStructs up to 97 ms a frame, far.covers called ~31 k times in it): the sites standing as
    // real blocks are gathered once, and a tile tests its boxes only against the few whose box overlaps it (most tiles:
    // none, no per-box test at all). The same answer as far.covers (a box within a site's x0-1..x1+1, z0-1..z1+1)
    let covS = null;
    if (far) { covS = new Set(); for (const a of far.grid.values()) for (const st of a) covS.add(st); covS = [...covS]; }
    for (const [t, fade0] of withBoxes) {
      const b = t.boxes, fade = fade0 > 0 && now - fade0 >= FADE_S ? 0 : fade0;
      // the per-box checks only where a ring patch / far site can be (they cost a lookup per box, 40 k boxes a refill)
      let fs = null;
      if (covS && covS.length && !(t.d > 3400)) {
        const M = 64, tx0 = t.x != null ? t.x - M : -Infinity, tz0 = t.z != null ? t.z - M : -Infinity, tx1 = t.size != null ? t.x + t.size + M : Infinity, tz1 = t.size != null ? t.z + t.size + M : Infinity;   // M: a box may stand past its tile edge
        for (const st of covS) if (st.x1 + 1 >= tx0 && st.x0 - 1 <= tx1 && st.z1 + 1 >= tz0 && st.z0 - 1 <= tz1) (fs ||= []).push(st);
      }
      const su = surf && !(t.d > 600) ? surf : null;
      for (let o = 0; o < b.length && n < max; o += BOX_F) {
        if (fs) { const x = b[o], z = b[o + 1]; let hit = false; for (let i = 0; i < fs.length; i++) { const st = fs[i]; if (x >= st.x0 - 1 && x <= st.x1 + 1 && z >= st.z0 - 1 && z <= st.z1 + 1) { hit = true; break; } } if (hit) continue; }   // its site stands as real blocks (farstruct.js)
        if (su && su.covers(b[o], b[o + 1])) continue; // the surface ring has the real blocks there (farsurf.js)
        A[n * 4] = b[o]; A[n * 4 + 1] = b[o + 1]; A[n * 4 + 2] = b[o + 2]; A[n * 4 + 3] = b[o + 3];
        Bb[n * 4] = b[o + 4]; Bb[n * 4 + 1] = b[o + 5]; Bb[n * 4 + 2] = b[o + 6]; Bb[n * 4 + 3] = b[o + 7];
        C[n * 4] = b[o + 8]; C[n * 4 + 1] = b[o + 9]; C[n * 4 + 2] = fade; C[n * 4 + 3] = b[o + 10] || 0;   // glow
        n++;
      }
    }
    const fb = this.farBoxes;
    if (fb) for (let o = 0; o < fb.length && n < max; o += BOX_F, n++) {   // far entities: steady (no tile fade), hidden inside loaded chunks by the shader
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
    // sites standing as real blocks show their real lamps (farstruct.js: every light block where it is); the tile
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
      if (fade < 0 || !t.lights) continue;
      const L = t.lights;
      for (let o = 0; o < L.length && nl < ML; o += 4) {
        if (far && far.covers(L[o], L[o + 2])) continue;
        if (surf && surf.covers(L[o], L[o + 2])) continue;   // the patch has the real ones
        P[nl * 3] = L[o]; P[nl * 3 + 1] = L[o + 1]; P[nl * 3 + 2] = L[o + 2]; LV[nl] = L[o + 3]; nl++;
      }
    }
    lg.setDrawRange(0, nl); this.lights.visible = nl > 0;
    for (const a of [lg.attributes.position, lg.attributes.lv]) { a.clearUpdateRanges(); a.addUpdateRange(0, Math.max(1, nl) * a.itemSize); a.needsUpdate = true; }
    this.stats.lights = nl;
  }


  // per frame: frustum-cull the picked tiles, order near-first, write the two instance buffers
  // Horizon occlusion (src/lod/horizon.js): worker 0 makes a table of the ground's horizon round the eye from the generator's
  // exact heights; ring patches, 1:1 far sites and LOD tiles whose whole box is under it are not drawn. The table holds for
  // any eye within R_EYE blocks of where it was made (conservative by construction); outside that, nothing is hidden until
  // the next table lands. A new one is asked when the eye has moved 3 blocks (one in flight, at most 2 a second; ~140 ms of worker 0). ?horizon=0: off
  // the far pass (see the constructor): called by main.js right before the composer renders the frame
  renderFar(renderer, cam) {
    this.farQuad.visible = this.group.visible;
    const su = this.game.sky?.u;
    if (!this.group.visible) {
      if (su?.farDepInfo) su.farDepInfo.value.z = 0;
      this.taa?.reset(); return;
    }   // stale history never comes back after a cave or a menu
    const tNow = performance.now(); if (tNow - (this._farT || 0) > 250) this.taa?.reset(); this._farT = tNow;   // a menu, a hidden tab or a stall: start the history fresh (Leif 203542: "it flickers a lot when you open menus or switch tabs")
    const db = renderer.getDrawingBufferSize(this._dbs ||= new THREE.Vector2());
    const w0 = Math.max(1, Math.round(db.x * this.farScale)), h0 = Math.max(1, Math.round(db.y * this.farScale));
    // Overscan farRT by PAD far-target pixels on each side when TAA is off so the pxOff lattice shift never clips
    // off the bottom/left edge and COMPOSE_FRAG never clamps border pixels into vertical/horizontal smear strips.
    const PAD = this.taa.on ? 0 : 4;
    const w = w0 + 2 * PAD, h = h0 + 2 * PAD;
    if (this.farRT.width !== w || this.farRT.height !== h) this.farRT.setSize(w, h);
    const prev = renderer.getRenderTarget(), pc = renderer.getClearColor(this._cc ||= new THREE.Color()), pa = renderer.getClearAlpha(), ac = renderer.autoClear;
    renderer.setRenderTarget(this.farRT); renderer.setClearColor(0x000000, 0); renderer.autoClear = true;
    const LP = this.uniforms.lodProj.value, P0 = (this._p0 ||= new THREE.Matrix4()).copy(LP);
    let ox = 0, oy = 0;
    if (this.taa.on) this.taa.jitter(LP, w / 2, h / 2);   // this frame's sub-pixel offset of the big-pixel grid (in big pixels)
    else {
      // the big-pixel lattice anchored to the view direction (Leif ~22:00: "why is the pixelated sprite render wobbling so
      // much?"): turning moves far content across the screen by f px a radian, so the lattice origin moves with the yaw and
      // pitch, and the far pass is drawn shifted back by the same amount: a far object keeps its big pixels
      // while you look around (the sky's cube grid does the same). post.js pxArt uses the same origin
      const f = db.y / (2 * Math.tan(cam.fov * Math.PI / 360)), q = cam.quaternion, fw = this._fw ||= new THREE.Vector3();
      fw.set(0, 0, -1).applyQuaternion(q);
      const yaw = Math.atan2(fw.x, -fw.z), pitch = Math.asin(Math.max(-1, Math.min(1, fw.y)));
      const L2 = PX4_D < 1e8 ? 2 * PXG.BP : PXG.BP;
      ox = (((Math.round(-yaw * f) % L2) + L2) % L2); oy = (((Math.round(-pitch * f) % L2) + L2) % L2);   // buffer pixels (src/pxgrid.js)
      const e = LP.elements, sx = w0 / w, sy = h0 / h;
      e[0] *= sx; e[5] *= sy;
      e[8] = e[8] * sx + 2 * ox * this.farScale / w;
      e[9] = e[9] * sy + 2 * oy * this.farScale / h;
      this.farQuad.material.uniforms.pxOff.value.set(ox, oy);
      const pu = this.game.post?.u; if (pu?.pxOff) pu.pxOff.value.set(ox, oy);
    }
    try { renderer.render(this.farScene, cam); }
    finally { if (!this.taa.on) LP.copy(P0); if (this.taa.on) { const Pj = (this._pj ||= new THREE.Matrix4()).copy(LP); LP.copy(P0); this.taa.resolve(renderer, this.farRT, P0, cam.matrixWorldInverse, Pj); } }
    const FU = this.farQuad.material.uniforms;
    FU.farTex.value = this.taa.on ? this.taa.output : this.farRT.texture; FU.farFull.value = this.taa.on ? 0 : 1;   // no separate 2 x 2 pass (round 2): the composite averages the full-resolution target itself (fartaa.js COMPOSE_FRAG)
    FU.farDep.value = this.farRT.depthTexture; FU.pxInfo.value.set(2, cam.far, PX4_D); FU.farPad.value = PAD;
    if (su?.farDep) {
      su.farDep.value = this.farRT.depthTexture;
      su.farDepInfo.value.set(2, cam.far, 1, this.farScale);
      su.farPadOff.value.set(PAD - ox * this.farScale, PAD - oy * this.farScale);
    }
    renderer.setRenderTarget(prev); renderer.setClearColor(pc, pa); renderer.autoClear = ac;
  }
  horizon(cam) {
    const p = cam.position, hz = this.hz, now = performance.now();
    const off = this.noHorizon ??= /[?&]horizon=0(&|$)/.test(globalThis.location?.search || '');
    const dz = hz ? hypR(p.x - hz.x, p.y - hz.y, p.z - hz.z) : 1e9;
    if (this.hzOut && now - this.hzT > 3000) this.hzOut = false;   // a lost reply never blocks the next ask
    if (!off && dz > 3 && !this.hzOut && now - (this.hzT || 0) > 500 && this.workers.length && this.game.playing) {
      this.hzOut = true; this.hzT = now; this.workers[0].postMessage({ t: 'horizon', epoch: this.epoch, x: p.x, y: p.y, z: p.z });
    }
    // under the ground (a cave, a cellar): sight lines run through hollow rock, the ground-is-solid assumption does not hold
    const ok = !off && !!hz && hz.epoch === this.epoch && !hz.under && dz <= R_EYE - 0.5;
    this.stats.hzTiles = 0;
    if (ok === this.hzOk && hz === this._hzLast && this.frame % 6 !== 0) return;   // re-test meshes when the table or validity changes, else every 6th frame (new meshes)
    this.hzOk = ok; this._hzLast = hz;
    let hid = 0;
    for (const m of this.group.children) {
      const b = m.userData && m.userData.box; if (!b) continue;
      const h = ok && boxHidden(hz.H, hz.x, hz.y, hz.z, b[0], b[1], b[2], b[3], b[4]);
      m.userData.hz = h; m.visible = !h && !m.userData.under && !m.userData.off;   // off: drawn as an impostor (lod/impostors.js), or an impostor not in use
      if (h) hid += m.userData.quads || 0;
    }
    this.stats.hzQuads = hid;
  }
  // per frame, after draw() set this.frustum (round 9): a ring patch mesh draws only the runs of its chunks
  // that are in the view (each run's whole chunk column, -64 .. 448 high, so nothing at the frustum's edge is cut);
  // three culls whole meshes, and a 64-block patch at the side of the view drew all 16 of its chunks. ?norunclip: off
  runCull() {
    if (this.noRunCull === undefined) { const q = new URLSearchParams(location.search); this.noRunCull = q.has('norunclip'); this.noBackRuns = q.has('nobackruns'); }
    if (this.noRunCull) return;
    const fr = this.frustum, cp = this.game.camera.position, bf = !this.noBackRuns;
    if (core.hasRunCull()) {
      const t0 = performance.now();
      const pl = this._rcPl || (this._rcPl = new Float64Array(24));
      for (let i = 0; i < 6; i++) {
        const p = fr.planes[i], o = i * 4;
        pl[o] = p.normal.x; pl[o + 1] = p.normal.y; pl[o + 2] = p.normal.z; pl[o + 3] = p.constant;
      }
      core.runCullBegin(pl, cp.x, cp.y, cp.z, bf);
      const oneW = (m) => {
        const C = m.userData.cand, md = m.geometry._md; if (!C || !md || !m.visible) return;
        const r = core.runCullMesh(C);
        if (r.n > 0) { md.starts.set(r.starts); md.counts.set(r.counts); }
        md.n = r.n;
      };
      if (this.surf) for (const p of this.surf.patches.values()) for (const m of p.meshes) oneW(m);
      for (const f of this.fdraw?.fades || []) for (const m of f.out) if (m.userData.set === this.fdraw.mats?.()?.surf) oneW(m);
      const st = core.runCullStats();
      this.stats.runClip = st.all ? +(1 - st.kept / st.all).toFixed(3) : 0;
      this.stats.runCullWasmMs = performance.now() - t0;
      return;
    }
    const B = this.box3, memo = this._rcMemo || (this._rcMemo = new Map());
    memo.clear();
    const E = this._rcE || (this._rcE = [0, 0, 0]); E[0] = cp.x; E[1] = cp.y; E[2] = cp.z;
    let kept = 0, all = 0;
    const one = (m) => {
      const C = m.userData.cand, md = m.geometry._md; if (!C || !md || !m.visible) return;
      let n = 0, last = -1;
      for (let i = 0; i < C.length; i += 6) {
        const cx = C[i], cz = C[i + 1], k = cx * 131072 + cz;
        all += C[i + 3];
        // every face of the run points away from the eye (the eye on the far side of its nearest plane): none can show
        const d = C[i + 4];
        if (bf && d < 6) { const e = E[d >> 1], lim = C[i + 5]; if ((d & 1) ? e > lim + 0.25 : e < lim - 0.25) continue; }
        let v = memo.get(k);
        if (v === undefined) { B.min.set(cx * 16, -64, cz * 16); B.max.set(cx * 16 + 16, 448, cz * 16 + 16); v = fr.intersectsBox(B); memo.set(k, v); }
        if (!v) continue;
        kept += C[i + 3];
        const st = C[i + 2], c = C[i + 3];
        if (n && st === last) md.counts[n - 1] += c; else { md.starts[n] = st; md.counts[n] = c; n++; }
        last = st + c * 4;
      }
      md.n = n;
    };
    if (this.surf) for (const p of this.surf.patches.values()) for (const m of p.meshes) one(m);   // not the 1:1 sites: impostors.js bakes their meshes from its own camera
    for (const f of this.fdraw?.fades || []) for (const m of f.out) if (m.userData.set === this.fdraw.mats?.()?.surf) one(m);   // patch versions dithering out
    this.stats.runClip = all ? +(1 - kept / all).toFixed(3) : 0;   // share of candidate quads outside the view
    this.stats.runCullWasmMs = 0;
  }
  draw(cam) {
    this.pv.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.pv);
    // round 12 (perf builder: 24-46 MB/s of garbage in flight, two thirds from the render path): the visible list, the per-mesh
    // counts and the mesh list are reused every frame (were a [tile, fade] pair per tile, a Map and arrays a frame)
    const px = cam.position.x, pz = cam.position.z, now = this.uniforms.lodTime.value, vis = this._vis || (this._vis = []);
    vis.length = 0;
    const MS = this._drawMeshes || (this._drawMeshes = [this.box, this.boxFar, this.boxS, this.boxFarS, this.boxF, this.boxFarF, this.facet, this.facetF]);
    for (let i = 0; i < MS.length; i++) MS[i].userData.dn = 0;
    const consider = (t, fade) => {
      if (!t.ready || this.covered(t)) return;
      this.box3.min.set(t.x, t.minY - 8, t.z); this.box3.max.set(t.x + t.size, t.maxY + 1, t.z + t.size);
      if (!this.frustum.intersectsBox(this.box3)) return;
      if (this.hzOk && boxHidden(this.hz.H, this.hz.x, this.hz.y, this.hz.z, t.x, t.z, t.x + t.size, t.z + t.size, t.maxY + 1)) { this.stats.hzTiles = (this.stats.hzTiles || 0) + 1; return; }
      t.d = t.ph ? 1e9 : hypR(Math.max(t.x - px, 0, px - t.x - t.size), Math.max(t.z - pz, 0, pz - t.z - t.size));   // placeholders last
      t.vf = fade; vis.push(t);
    };
    for (const t of this.picked) consider(t, !t.ph && t.fadeIn && now - t.fadeIn < FADE_S ? t.fadeIn : 0);
    for (const f of this.fadingOut) consider(f.t, -f.since);
    vis.sort(byD);
    const put = (mesh, t, fade) => {
      const n = mesh.userData.dn, g = mesh.geometry;
      if (n >= g.userData.max) return;
      const a = g.attributes.tile.array, f = g.attributes.tfade.array;
      a[n * 4] = t.x; a[n * 4 + 1] = t.z; a[n * 4 + 2] = t.veil ? -t.size / N : t.size / N; a[n * 4 + 3] = t.layer; f[n] = fade;   // negative cell size: loading veil
      mesh.userData.dn = n + 1;
    };
    for (let vi = 0; vi < vis.length; vi++) {
      const t = vis[vi], fade = t.vf;
      // placeholder ground on the flat facet mesh; terrain as columns (far tiles on the half-resolution mesh)
      if (t.ph) { put(this.facet, t, 0); continue; }
      // a stand-in for finer tiles still on their way draws smooth (facet) under the veil: coarse cubes beside
      // the player read as broken terrain, a soft hazy surface reads as 'still loading'
      // a preview (bilinear between its samples) draws smooth too, fading or steady: soft distant land, the cubes
      // come with the exact tile
      // round 9 (spec rule 3: no smooth triangle terrain anywhere; debian shots after a teleport showed the whole view as
      // smooth facets for seconds, the exact tiles still on their way): previews and veils draw as block columns too (the
      // preview's bilinear heights floored per column, a veil keeps its light haze), so loading only ever sharpens the
      // columns, never swaps smooth for blocky. ?lodfacet: the old smooth previews, for A/B
      if ((t.veil || t.preview) && this.facetPv) { const mesh = fade ? this.facetF : this.facet, n = mesh.userData.dn; put(mesh, t, fade); mesh.geometry.attributes.tile.array[n * 4 + 3] = -(t.layer + 1); continue; }
      // round 15 (Leif 2026-12-01 143702 "square blocks instead of mountains": a coarse preview or veil standing in for finer
      // tiles still on their way drew its 32-128-block cells as giant slabs on the horizon): a preview or veil whose cells are
      // over 16 blocks within 3 km draws as the haze placeholder instead, the way an unarrived root square does; the exact
      // tile (within ~1 s for the coarse levels) is the first terrain shown there, so quality only goes up. ?pvbox=1: the old
      // block columns, for A/B
      if ((t.veil || t.preview) && t.size / N > 16 && t.d < 3000 && !(this.pvBox ??= /[?&]pvbox=1(&|$)/.test(globalThis.location?.search || ''))) { put(this.facet, t, 0); this.stats.pvHaze = (this.stats.pvHaze || 0) + 1; continue; }
      const far = t.size / N >= FAR_STRIDE_CELL;
      put(fade ? (far ? this.boxFarF : this.boxF) : t.d >= SMOOTH_D && !this.fullGeo ? (far ? this.boxFarS : this.boxS) : (far ? this.boxFar : this.box), t, fade);
    }
    let tris = this.stats.structTris || 0, calls = this.struct.visible ? 1 : 0;
    for (let i = 0; i < MS.length; i++) {
      const mesh = MS[i], n = mesh.userData.dn, g = mesh.geometry;
      g.instanceCount = n; mesh.visible = n > 0;
      if (n) { for (let k = 0; k < 2; k++) { const at = g.attributes[k ? 'tfade' : 'tile']; at.clearUpdateRanges(); at.addUpdateRange(0, n * at.itemSize); at.needsUpdate = true; } calls++; tris += n * g.userData.tris; }
    }
    const S = this.stats, D = (m) => m.userData.dn;
    S.tiles = this.tiles.size; S.drawn = vis.length; S.boxes = D(this.box) + D(this.boxF) + D(this.boxS); S.far = D(this.boxFar) + D(this.boxFarF) + D(this.boxFarS); S.smooth = D(this.boxS) + D(this.boxFarS);
    S.facets = D(this.facet) + D(this.facetF); S.fading = D(this.boxF) + D(this.boxFarF) + D(this.facetF); S.calls = calls; S.tris = tris;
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
