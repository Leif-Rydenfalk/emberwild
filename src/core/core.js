// Glue for core_bg.wasm (Rust kernels in repo:emberwild/core): light flood fill, section mesher,
// simplex noise. Flat typed-array API: no JS objects cross the boundary. Works in a module
// worker, on the main thread and in node (reads the file through fs).
//
//   await core.ready()            load + instantiate once (false if wasm is unavailable)
//   core.useWasm()                true when calls go to wasm (?core=js|wasm, or core.setMode)
//   core.setTables(BLOCKS, T, COLS)   upload per-id tables (after every registerBlock)
//   core.regionInit(RX,RZ,RY,M)   allocate the padded region inside wasm memory
//   core.views()                  { region, top, sky, LR, LG, LB } typed views into wasm memory;
//                                 fill region/top in place (no copy). Re-fetch after any call.
//   core.computeLight(skyOn, emit), core.lightHash(sy) -> u32, core.mesh(base, y0, greedy)
//   core.skyLight / core.blockLight   drop-ins with light.js signatures (copy in/out)
//   core.simplex(seed)            Simplex with n2/n3/fbm2/fbm3 (+ grid2/grid3 batch) - JS or wasm
import { Simplex as JsSimplex } from '../noise.js';
import { skyLight as skyLightJS, blockLight as blockLightJS } from '../light.js';
import { blockTables, isLeaf, faceTile } from './mesh-js.js';
export { isLeaf };

let X = null;          // wasm exports
let mem = null, memBuf = null;
let loading = null;
let mode = 'wasm';

try {
  const q = globalThis.location?.search && new URLSearchParams(globalThis.location.search).get('core');
  if (q === 'js' || q === 'wasm') mode = q;
} catch (e) { /* no location */ }

export function setMode(m) { mode = m === 'js' ? 'js' : 'wasm'; }
export function getMode() { return mode; }
export const useWasm = () => mode === 'wasm' && X !== null;
export const loaded = () => X !== null;
export const rawExports = () => X;

async function wasmBytes() {
  const url = new URL('./pkg/core_bg.wasm', import.meta.url);
  if (url.protocol === 'file:') {
    const fsName = 'node:fs/promises';      // non-literal: bundlers leave it alone
    const fs = await import(/* @vite-ignore */ fsName);
    return fs.readFile(url);
  }
  const r = await fetch(url);
  if (!r.ok) throw new Error('core_bg.wasm ' + r.status);
  return r.arrayBuffer();
}

// compile the module once (main thread) and hand it to every worker: ready(module) skips the
// per-worker fetch + compile. Memoized so world, audio mixer, acoustics, synthworker and main
// thread all share a single streaming compile.
let compiled = null;
export function compileModule() {
  if (!compiled) {
    const url = new URL('./pkg/core_bg.wasm', import.meta.url);
    compiled = (url.protocol === 'file:' || !WebAssembly.compileStreaming)
      ? wasmBytes().then(b => WebAssembly.compile(b))
      : WebAssembly.compileStreaming(fetch(url)).catch(() => wasmBytes().then(b => WebAssembly.compile(b)));
    compiled.catch(() => { compiled = null; });
  }
  return compiled;
}
export function ready(module = null) {
  if (!loading) loading = (async () => {
    try {
      const mod = module instanceof WebAssembly.Module ? module : await compileModule();
      const instance = await WebAssembly.instantiate(mod, {});
      X = instance.exports; mem = X.memory;
      return true;
    } catch (e) {
      console.warn('[core] wasm unavailable, using JS:', e?.message || e);
      X = null; return false;
    }
  })();
  return loading;
}

// ---------- typed views (recreated when wasm memory grows) ----------
let V = null, R = null;
function fresh() {
  if (memBuf !== mem.buffer) { memBuf = mem.buffer; V = null; }
}
const u8 = (p, n) => new Uint8Array(mem.buffer, p, n);

// ---------- tables ----------
// byte slots, mirrored in core/src/tables.rs
const SLOTS = ['OPQ', 'SHAPE', 'CUT', 'TRANS', 'LIQ', 'DOP', 'FILT', 'FR', 'FG', 'FB', 'ER', 'EG', 'EB', 'EMIT', 'ANIM', 'ANIMC', 'LEAF', 'ROT', 'ROTS'];
const TILE_KEYS = ['top', 'bottom', 'side', 'front'];
const BLOCKED = new Set(['FILT', 'FR', 'FG', 'FB']);   // unknown ids block light
// shapes: src/shapes.js shapeTables() (neighbour-dependent box shapes), optional
export function setTables(BLOCKS, T, COLS = 32, ROWS = COLS, shapes = null) {
  if (!X) return;
  const N = X.tables_n();
  const bt = blockTables(BLOCKS, N);
  const DOP = new Uint8Array(N), ANIM = new Uint8Array(N), ANIMC = new Uint8Array(N), LEAF = new Uint8Array(N), ROT = new Uint8Array(N), ROTS = new Uint8Array(N);
  const tiles = new Uint16Array(N * 6), start = new Uint32Array(N + 1);
  const boxes = [];
  for (let id = 0; id < N; id++) {
    start[id] = boxes.length / 6;
    const d = BLOCKS[id];
    if (!d) continue;
    DOP[id] = d.opaque ? 1 : 0;
    LEAF[id] = isLeaf(d) ? 1 : 0;
    ANIM[id] = d.anim || 0;
    ANIMC[id] = d.anim || ((T.EMIT[id] || 0) >= 12 ? 6 : (T.EMIT[id] || 0) > 0 ? 7 : 0);   // 7: a dim emitter (candles, ores, crystals): only its bright texels glow (world.js)
    for (let f = 0; f < 6; f++) tiles[id * 6 + f] = faceTile(d, f);
    ROT[id] = d.frot || 0;
    if (d.frotSide) { const s = d.frotSide; ROTS[id] = (s[0] & 3) | ((s[1] & 3) << 2) | ((s[4] & 3) << 4) | ((s[5] & 3) << 6); }
    if (d.shape === 'boxes' && d.boxes) for (const b of d.boxes) boxes.push(b[0], b[1], b[2], b[3], b[4], b[5]);
  }
  start[N] = boxes.length / 6;
  const src = { ...bt, DOP, ANIM, ANIMC, LEAF, ROT, ROTS, FILT: T.FILT, FR: T.FR, FG: T.FG, FB: T.FB, ER: T.ER, EG: T.EG, EB: T.EB, EMIT: T.EMIT };
  const bp = X.tables_bytes();
  SLOTS.forEach((k, s) => { const a = src[k], dst = u8(bp + s * N, N); dst.fill(BLOCKED.has(k) ? 15 : 0); dst.set(a.subarray(0, Math.min(N, a.length))); });
  new Uint16Array(mem.buffer, X.tables_tiles(), N * 6).set(tiles);
  new Uint32Array(mem.buffer, X.tables_box_start(), N + 1).set(start);
  const p = X.tables_boxes(boxes.length / 6);
  u8(p, boxes.length).set(boxes);
  X.tables_cols(COLS);
  if (shapes && X.tables_shapes) {
    const p = X.tables_shapes(shapes.start.length - 1, shapes.boxes.length / 6);
    u8(p, shapes.boxes.length).set(shapes.boxes);
    new Uint32Array(mem.buffer, X.tables_sbox_start(), shapes.start.length).set(shapes.start);
  }
  if (X.tables_rows) X.tables_rows(ROWS);
}

// ---------- region ----------
export function regionInit(RX, RZ, RY, M) {
  X.region_init(RX, RZ, RY, M);
  R = { RX, RZ, RY, M, RA: RX * RZ, RN: RX * RZ * RY };
  V = null;
}
export function views() {
  fresh();
  if (!V) {
    const n = R.RN, b = mem.buffer;
    V = { region: new Uint16Array(b, X.region_ptr(), n), top: new Uint8Array(b, X.region_top(), R.RA), shape: X.region_shape ? new Uint16Array(b, X.region_shape(), n) : null,
      sky: new Uint8Array(b, X.region_sky(), n), LR: new Uint8Array(b, X.region_lr(), n), LG: new Uint8Array(b, X.region_lg(), n), LB: new Uint8Array(b, X.region_lb(), n) };
  }
  return V;
}
export const computeLight = (skyOn, emit) => X.compute_light(skyOn ? 1 : 0, emit ? 1 : 0);
export const lightHash = (sy = 16) => X.light_hash(sy) >>> 0;

// light.js-compatible drop-ins (copy region in and levels out; T must match setTables)
function ensure(RX, RZ, RY) { if (!R || R.RX !== RX || R.RZ !== RZ || R.RY !== RY) regionInit(RX, RZ, RY, R?.M ?? 1); }
export function skyLight(sky, region, top, T, queue, RX, RZ, RY) {
  if (!useWasm()) return skyLightJS(sky, region, top, T, queue, RX, RZ, RY);
  ensure(RX, RZ, RY);
  let v = views(); v.region.set(region.subarray(0, R.RN)); v.top.set(top.subarray(0, R.RA));
  X.sky_light();
  v = views(); sky.set(v.sky);
}
export function blockLight(LRo, LGo, LBo, region, T, queue, seeds, RX, RZ, RY) {
  if (!useWasm()) return blockLightJS(LRo, LGo, LBo, region, T, queue, seeds, RX, RZ, RY);
  ensure(RX, RZ, RY);
  let v = views(); v.region.set(region.subarray(0, R.RN));
  const any = X.block_light() !== 0;
  v = views(); LRo.set(v.LR); LGo.set(v.LG); LBo.set(v.LB);
  return any;
}

// ---------- mesh ----------
const PARTS = ['opaque', 'cutout', 'trans'];
export const meshStats = { quadsIn: 0, quadsOut: 0 };
// mesh the section at region index base (y0 = y of its bottom) from the current region + light.
// Returns { opaque, cutout, trans } (each null or { v, pos, uv, lt, fx [, tile] }) or null, like
// worker.js meshRegion. greedy: opaque buffer uses tile-local uv + per-vertex u16 `tile`.
export function mesh(base, y0 = 0, greedy = false) {
  const total = X.mesh(base, y0, greedy === 3 ? 3 : greedy === 2 ? 2 : greedy ? 1 : 0);
  if (!total) return null;
  const b = mem.buffer, out = {};
  for (let k = 0; k < 3; k++) {
    const v = X.mesh_verts(k);
    if (!v) { out[PARTS[k]] = null; continue; }
    const p = { v, pos: new Float32Array(b, X.mesh_pos(k), v * 3).slice(), uv: new Float32Array(b, X.mesh_uv(k), v * 2).slice(),
      lt: new Uint8Array(b, X.mesh_lt(k), v * 4).slice(), fx: new Uint8Array(b, X.mesh_fx(k), v * 2).slice() };
    if (greedy && (k === 0 || (greedy === 2 && k === 1))) p.tile = new Uint16Array(b, X.mesh_tile(k), v).slice();
    out[PARTS[k]] = p;
  }
  if (greedy) { meshStats.quadsIn = X.mesh_quads_in(); meshStats.quadsOut = out.opaque ? out.opaque.v / 4 : 0; }
  return out;
}

// ---------- noise ----------
class WasmSimplex {
  constructor(seed) { this.h = X.simplex_new(seed); }
  get perm() { const p = new Uint8Array(mem.buffer, X.simplex_perm(this.h), 512); return p.slice(); }
  n2(x, y) { return X.n2(this.h, x, y); }
  n3(x, y, z) { return X.n3(this.h, x, y, z); }
  fbm2(x, y, oct = 4, lac = 2, gain = 0.5) { return X.fbm2(this.h, x, y, oct, lac, gain); }
  fbm3(x, y, z, oct = 3) { return X.fbm3(this.h, x, y, z, oct); }
  // out[iz*nx+ix] = (oct ? fbm2 : n2)((x0+ix*xs)/xd, (z0+iz*zs)/zd)
  grid2(out, nx, nz, x0, xs, xd, z0, zs, zd, oct = 0, lac = 2, gain = 0.5) {
    const p = X.grid2(this.h, nx, nz, x0, xs, xd, z0, zs, zd, oct, lac, gain);
    out.set(new Float64Array(mem.buffer, p, nx * nz)); return out;
  }
  // out[(iz*nx+ix)*ny+iy] = (oct ? fbm3 : n3)((x0+ix*xs)/xd, (y0+iy*ys)/yd, (z0+iz*zs)/zd)
  grid3(out, nx, ny, nz, x0, xs, xd, y0, ys, yd, z0, zs, zd, oct = 0) {
    const p = X.grid3(this.h, nx, ny, nz, x0, xs, xd, y0, ys, yd, z0, zs, zd, oct);
    out.set(new Float64Array(mem.buffer, p, nx * ny * nz)); return out;
  }
}
// JS fallbacks for the grid calls, same loop order and arithmetic
JsSimplex.prototype.grid2 ??= function (out, nx, nz, x0, xs, xd, z0, zs, zd, oct = 0, lac = 2, gain = 0.5) {
  for (let iz = 0; iz < nz; iz++) { const z = (z0 + iz * zs) / zd; for (let ix = 0; ix < nx; ix++) { const x = (x0 + ix * xs) / xd; out[iz * nx + ix] = oct ? this.fbm2(x, z, oct, lac, gain) : this.n2(x, z); } }
  return out;
};
JsSimplex.prototype.grid3 ??= function (out, nx, ny, nz, x0, xs, xd, y0, ys, yd, z0, zs, zd, oct = 0) {
  let o = 0;
  for (let iz = 0; iz < nz; iz++) { const z = (z0 + iz * zs) / zd; for (let ix = 0; ix < nx; ix++) { const x = (x0 + ix * xs) / xd;
    for (let iy = 0; iy < ny; iy++) { const y = (y0 + iy * ys) / yd; out[o++] = oct ? this.fbm3(x, y, z, oct) : this.n3(x, y, z); } } }
  return out;
};
export function simplex(seed) { return useWasm() ? new WasmSimplex(seed) : new JsSimplex(seed); }
export { WasmSimplex, JsSimplex };

// ---------- aetherplant parametric synth (Rust/WASM DSP) ----------
export function hasSynth() { return !!(X && X.synth_render_voice); }

function copyStereo(n) {
  if (!n || !X) return null;
  const b = mem.buffer;
  return {
    left: new Float32Array(b, X.synth_out_left(), n).slice(),
    right: new Float32Array(b, X.synth_out_right(), n).slice(),
  };
}

export function synthRenderVoice(params64, sr, freq, dur, vel = 0.85, seed = 1) {
  if (!hasSynth()) return null;
  const ptr = X.synth_params_ptr();
  new Float32Array(mem.buffer, ptr, 64).set(params64.subarray ? params64.subarray(0, 64) : params64.slice(0, 64));
  const n = X.synth_render_voice(sr, freq, dur, vel, seed >>> 0);
  return copyStereo(n);
}

export function synthRenderBird(sr, baseFreq, sweepRatio, contour, trillRate, trillDepth, syllables, spacing, sylDur, brightness, breath, seed = 1) {
  if (!hasSynth()) return null;
  const n = X.synth_render_bird(sr, baseFreq, sweepRatio, contour | 0, trillRate, trillDepth, syllables | 0, spacing, sylDur, brightness, breath, seed >>> 0);
  return copyStereo(n);
}

export function synthRenderSfx(sr, kind, pitch, dur, resonance, grit, brightness, seed = 1) {
  if (!hasSynth()) return null;
  const n = X.synth_render_sfx(sr, kind | 0, pitch, dur, resonance, grit, brightness, seed >>> 0);
  return copyStereo(n);
}

// materials (16 x step/dig/break/place/land), weather beds and drums (aetherplant-dsp 9bc4989)
export function synthRenderMaterial(sr, material, action, intensity = 1, pitch = 1, seed = 1) {
  if (!hasSynth() || !X.synth_render_material) return null;
  return copyStereo(X.synth_render_material(sr, material | 0, action | 0, intensity, pitch, seed >>> 0));
}
export function synthRenderWeather(sr, kind, dur = 4.5, intensity = 0.85, brightness = 0.5, seed = 1) {
  if (!hasSynth() || !X.synth_render_weather) return null;
  return copyStereo(X.synth_render_weather(sr, kind | 0, dur, intensity, brightness, seed >>> 0));
}
export function synthRenderDrum(sr, kind, pitch = 1, dur = 0.5, punch = 0.6, seed = 1) {
  if (!hasSynth() || !X.synth_render_drum) return null;
  return copyStereo(X.synth_render_drum(sr, kind | 0, pitch, dur, punch, seed >>> 0));
}
export function synthRenderReverbIR(sr, preset, dur, damp, shimmer) {
  if (!hasSynth()) return null;
  const n = X.synth_render_reverb_ir(sr, preset | 0, dur, damp, shimmer);
  return copyStereo(n);
}
// aetherplant 86debce: the 10-minute Dread Symphony / DnB Dread track mixers (whole tracks, seconds to render: worker only)
export function synthRenderDreadTrack(sr, seed = 42, durSec = 60, darkness = 0.82, danger = 0.85) {
  if (!hasSynth() || !X.synth_render_dread_track) return null;
  return copyStereo(X.synth_render_dread_track(sr, seed >>> 0, durSec, darkness, danger));
}
export function synthRenderDnbDread(sr, seed = 42, durSec = 50, darkness = 0.88, danger = 0.94) {
  if (!hasSynth() || !X.synth_render_dnb_dread) return null;
  return copyStereo(X.synth_render_dnb_dread(sr, seed >>> 0, durSec, darkness, danger));
}
// the Long Hall FDN reverb applied in place to a stereo pair (14 s modulated Hadamard hall)
export function synthLongHall(left, right, sr, rt60 = 9.5, wet = 0.82, dampHz = 4200, modDepth = 0.75) {
  if (!hasSynth() || !X.synth_process_long_hall || !X.synth_alloc_stereo) return null;
  const n = left.length; X.synth_alloc_stereo(n);
  new Float32Array(mem.buffer, X.synth_in_left(), n).set(left); new Float32Array(mem.buffer, X.synth_in_right(), n).set(right);
  return copyStereo(X.synth_process_long_hall(n, sr, rt60, wet, dampHz, modDepth));
}
export const hasDread = () => !!(X && X.synth_render_dread_track);

// ---------- world visibility cull BFS (core/src/cull.rs) ----------
export const hasCull = () => !!(useWasm() && X.cull_flood);
export function cullPrep(n) {
  if (!hasCull()) return null;
  const p = X.cull_init(n);
  return new Uint16Array(mem.buffer, p, n);
}
export function cullFlood(D, YN, R, cby) {
  const enclosed = X.cull_flood(D, YN, R, cby) !== 0;
  const stamp = X.cull_stamp() >>> 0;
  const vis = new Uint32Array(mem.buffer, X.cull_vis_ptr(), D * D * YN);
  return { vis, stamp, enclosed };
}

// ---------- far-forest frustum + mask culling & bucket packing (core/src/cull.rs) ----------
export const hasForestCull = () => !!(useWasm() && X.forest_push);
export function forestCullBegin(planes24, maskData, maskX, maskZ, maskN, modelSlots4, camX = 0, camZ = 0, f4DistSq = 0) {
  if (!hasForestCull()) return false;
  if (planes24) {
    const pp = X.forest_planes_ptr();
    new Float32Array(mem.buffer, pp, 24).set(planes24);
  }
  const maskOn = !!(maskData && maskN > 0);
  if (maskOn) {
    const mp = X.forest_mask_ptr(maskData.length);
    new Uint8Array(mem.buffer, mp, maskData.length).set(maskData);
  }
  const nSlots = modelSlots4 ? (modelSlots4.length >> 2) : 0;
  const modP = X.forest_models_ptr(nSlots);
  if (nSlots) new Uint32Array(mem.buffer, modP, nSlots * 4).set(modelSlots4);
  if (X.forest_set_lod) X.forest_set_lod(camX, camZ, f4DistSq);
  X.forest_begin(planes24 ? 1 : 0, maskOn ? 1 : 0, maskX | 0, maskZ | 0, maskN | 0);
  return true;
}
export function forestCullPush(inst, fRes, exact, x0, z0, x1, z1, maxTotal, radius) {
  const nTrees = (inst.length / 5) | 0;
  if (!nTrees) return;
  const ip = X.forest_in_ptr(nTrees * 5);
  new Float32Array(mem.buffer, ip, nTrees * 5).set(inst.subarray(0, nTrees * 5));
  X.forest_push(nTrees, fRes | 0, exact ? 1 : 0, x0, z0, x1, z1, maxTotal >>> 0, radius);
}
export function forestCullBucket(b) {
  const k = X.forest_bucket_count(b) >>> 0;
  if (!k) return null;
  return {
    k,
    ti: new Float32Array(mem.buffer, X.forest_ti_ptr(b), k * 4),
    tm: new Float32Array(mem.buffer, X.forest_tm_ptr(b), k * 2),
  };
}
export function forestCullStats() {
  const s = new Uint32Array(mem.buffer, X.forest_stats_ptr(), 6);
  return { total: s[0], quads: s[1], culledFrust: s[2], culledMask: s[3], culledBounds: s[4], f4Lod: s[5] };
}

// ---------- LOD.runCull chunk-run frustum + backface culling (core/src/cull.rs) ----------
export const hasRunCull = () => !!(useWasm() && X.runcull_mesh);
export function runCullBegin(planes24f64, ex, ey, ez, backface) {
  if (!hasRunCull()) return false;
  const pp = X.runcull_planes_ptr();
  new Float64Array(mem.buffer, pp, 24).set(planes24f64);
  X.runcull_begin(ex, ey, ez, backface ? 1 : 0);
  return true;
}
export function runCullMesh(cand) {
  const len = cand.length, nRuns = (len / 6) | 0;
  if (!nRuns) return { n: 0, starts: null, counts: null };
  const cp = X.runcull_cand_ptr(len);
  new Float64Array(mem.buffer, cp, len).set(cand);
  const n = X.runcull_mesh(nRuns) >>> 0;
  return {
    n,
    starts: n ? new Int32Array(mem.buffer, X.runcull_starts_ptr(), n) : null,
    counts: n ? new Int32Array(mem.buffer, X.runcull_counts_ptr(), n) : null,
  };
}
export function runCullStats() {
  return { all: X.runcull_all(), kept: X.runcull_kept() };
}

// ---------- Particles.update 1:1 physics & swap-remove (core/src/particles.rs) ----------
export const hasParticlesStep = () => !!(useWasm() && X.part_step);
export function particlesStep(P, dt) {
  const n0 = P.n;
  if (!n0) return { n: 0, colN: 0, colIdx: null, colOld: null };
  X.part_ensure(n0);
  const b = mem.buffer;
  new Float32Array(b, X.part_pos_ptr(), n0 * 3).set(P.pos.subarray(0, n0 * 3));
  new Float32Array(b, X.part_vel_ptr(), n0 * 3).set(P.vel.subarray(0, n0 * 3));
  new Float32Array(b, X.part_col_ptr(), n0 * 3).set(P.col.subarray(0, n0 * 3));
  new Float32Array(b, X.part_uv_ptr(), n0 * 4).set(P.uv.subarray(0, n0 * 4));
  new Float32Array(b, X.part_lit_ptr(), n0 * 3).set(P.lit.subarray(0, n0 * 3));
  new Float32Array(b, X.part_misc_ptr(), n0 * 3).set(P.misc.subarray(0, n0 * 3));
  new Float32Array(b, X.part_org_ptr(), n0 * 2).set(P.org.subarray(0, n0 * 2));
  new Float32Array(b, X.part_life_ptr(), n0).set(P.life.subarray(0, n0));
  new Float32Array(b, X.part_life0_ptr(), n0).set(P.life0.subarray(0, n0));
  new Float32Array(b, X.part_size0_ptr(), n0).set(P.size0.subarray(0, n0));
  new Float32Array(b, X.part_grav_ptr(), n0).set(P.grav.subarray(0, n0));
  new Float32Array(b, X.part_drag_ptr(), n0).set(P.drag.subarray(0, n0));
  new Float32Array(b, X.part_spin_ptr(), n0).set(P.spin.subarray(0, n0));
  new Float32Array(b, X.part_swirl_ptr(), n0).set(P.swirl.subarray(0, n0));
  new Float32Array(b, X.part_base_ptr(), n0).set(P.base.subarray(0, n0));
  new Uint8Array(b, X.part_anim_ptr(), n0).set(P.anim.subarray(0, n0));
  new Uint8Array(b, X.part_flag_ptr(), n0).set(P.flag.subarray(0, n0));

  const K = P.nearKill, D = P.nearKillD || 2.4, W = P.wind;
  const wx = W ? W.x * W.s : 0.02, wz = W ? W.z * W.s : 0.01;
  const n = X.part_step(
    n0, dt, P.world ? 1 : 0, K ? 1 : 0,
    K ? K.x : 0, K ? K.y : 0, K ? K.z : 0, D * D,
    wx, wz,
  ) >>> 0;

  if (n > 0) {
    const b2 = mem.buffer;
    P.pos.set(new Float32Array(b2, X.part_pos_ptr(), n * 3));
    P.vel.set(new Float32Array(b2, X.part_vel_ptr(), n * 3));
    P.col.set(new Float32Array(b2, X.part_col_ptr(), n * 3));
    P.uv.set(new Float32Array(b2, X.part_uv_ptr(), n * 4));
    P.lit.set(new Float32Array(b2, X.part_lit_ptr(), n * 3));
    P.misc.set(new Float32Array(b2, X.part_misc_ptr(), n * 3));
    P.org.set(new Float32Array(b2, X.part_org_ptr(), n * 2));
    P.life.set(new Float32Array(b2, X.part_life_ptr(), n));
    P.life0.set(new Float32Array(b2, X.part_life0_ptr(), n));
    P.size0.set(new Float32Array(b2, X.part_size0_ptr(), n));
    P.grav.set(new Float32Array(b2, X.part_grav_ptr(), n));
    P.drag.set(new Float32Array(b2, X.part_drag_ptr(), n));
    P.spin.set(new Float32Array(b2, X.part_spin_ptr(), n));
    P.swirl.set(new Float32Array(b2, X.part_swirl_ptr(), n));
    P.base.set(new Float32Array(b2, X.part_base_ptr(), n));
    P.anim.set(new Uint8Array(b2, X.part_anim_ptr(), n));
    P.flag.set(new Uint8Array(b2, X.part_flag_ptr(), n));
  }
  const colN = X.part_col_n() >>> 0;
  return {
    n,
    colN,
    colIdx: colN ? new Uint32Array(mem.buffer, X.part_col_idx_ptr(), colN) : null,
    colOld: colN ? new Float32Array(mem.buffer, X.part_col_old_ptr(), colN * 3) : null,
  };
}

// ---------- voxel volume fill (core/src/fields.rs) ----------
export const hasVoxFill = () => !!(useWasm() && X.vox_fill);
export function voxSetTables(occ, alb, emi) {
  if (!hasVoxFill()) return false;
  const n = occ.length;
  X.vox_tables_init(n);
  new Uint8Array(mem.buffer, X.vox_occ_ptr(), n).set(occ);
  new Uint8Array(mem.buffer, X.vox_alb_ptr(), n * 3).set(alb.subarray(0, n * 3));
  new Uint8Array(mem.buffer, X.vox_emi_ptr(), n * 4).set(emi.subarray(0, n * 4));
  return true;
}
export function voxSecView() {
  return new Uint16Array(mem.buffer, X.vox_sec_ptr(), 4096);
}
export function voxFill(uniformId, withEmi, outBuf, outEbuf) {
  X.vox_fill(uniformId | 0, withEmi ? 1 : 0);
  outBuf.set(new Uint8Array(mem.buffer, X.vox_out_ptr(), 4096 * 4));
  if (withEmi && outEbuf) outEbuf.set(new Uint8Array(mem.buffer, X.vox_emi_out_ptr(), 4096 * 4));
}

// ---------- leaf field scanChunk (core/src/fields.rs) ----------
export const hasLeafScan = () => !!(useWasm() && X.leaf_scan);
export function leafSetTables(lf, tile, closed, logt, snow, valid) {
  if (!hasLeafScan()) return false;
  const n = lf.length;
  X.leaf_tables_init(n);
  new Uint8Array(mem.buffer, X.leaf_lf_ptr(), n).set(lf);
  new Uint16Array(mem.buffer, X.leaf_tile_ptr(), n).set(tile.subarray(0, n));
  new Uint8Array(mem.buffer, X.leaf_closed_ptr(), n).set(closed.subarray(0, n));
  new Uint16Array(mem.buffer, X.leaf_logt_ptr(), n).set(logt.subarray(0, n));
  new Uint8Array(mem.buffer, X.leaf_snow_ptr(), n).set(snow.subarray(0, n));
  new Uint8Array(mem.buffer, X.leaf_valid_ptr(), n).set(valid.subarray(0, n));
  return true;
}
export function leafViews(ny) {
  return {
    grid: new Uint16Array(mem.buffer, X.leaf_grid_ptr(), 26 * 26 * ny),
    light: new Uint16Array(mem.buffer, X.leaf_light_ptr(), 18 * 18 * (ny + 2)),
  };
}
export function leafPrep(ny) {
  X.leaf_prepare(ny);
  return leafViews(ny);
}
export function leafScan(x0, y0, z0, ny) {
  const n = X.leaf_scan(x0 | 0, y0 | 0, z0 | 0, ny | 0) >>> 0;
  const meta = new Float32Array(mem.buffer, X.leaf_meta_ptr(), 4);
  const data = n ? new Float32Array(mem.buffer, X.leaf_out_ptr(), n * 12).slice() : new Float32Array(0);
  return { data, n, branches: meta[1] | 0, ya: meta[2], yb: meta[3] };
}

// ---------- grass field active plant compaction (core/src/fields.rs) ----------
export const hasPlantPack = () => !!(useWasm() && X.plant_pack);
export function plantPack(plantData, S, camX, camZ, r) {
  if (!hasPlantPack()) return null;
  const dp = X.plant_data_ptr(plantData.length);
  new Uint8Array(mem.buffer, dp, plantData.length).set(plantData);
  const n = X.plant_pack(S | 0, camX | 0, camZ | 0, r | 0) >>> 0;
  return { n, data: n ? new Float32Array(mem.buffer, X.plant_out_ptr(), n * 3) : null };
}

// ---------- grass field column surface/canopy/plant/shade scan (core/src/fields.rs) ----------
export const hasGrassScan = () => !!(useWasm() && X.grass_scan);
export function grassSetTables(ty, leaf, sway, flags) {
  if (!hasGrassScan()) return false;
  const n = ty.length;
  X.grass_tables_init(n);
  new Uint8Array(mem.buffer, X.grass_ty_ptr(), n).set(ty);
  new Uint8Array(mem.buffer, X.grass_leaf_ptr(), n).set(leaf.subarray(0, n));
  new Uint8Array(mem.buffer, X.grass_sway_ptr(), n).set(sway.subarray(0, n));
  new Uint8Array(mem.buffer, X.grass_flags_ptr(), n).set(flags.subarray(0, n));
  return true;
}
export function grassViews(nSecs, gridNy) {
  return {
    secKind: new Uint8Array(mem.buffer, X.grass_sec_kind_ptr(), nSecs),
    secUni: new Uint16Array(mem.buffer, X.grass_sec_uni_ptr(), nSecs),
    grid: new Uint16Array(mem.buffer, X.grass_grid_ptr(), 26 * 26 * gridNy),
  };
}
export function grassPrep(nSecs, gridNy) {
  X.grass_prepare(nSecs | 0, gridNy | 0);
  return grassViews(nSecs, gridNy);
}
export function grassScan(cyLo, nSecs, gridY0, gridNy, yBot, yTop, kdx, kdy, kdz) {
  X.grass_scan(cyLo | 0, nSecs | 0, gridY0 | 0, gridNy | 0, yBot | 0, yTop | 0, kdx, kdy, kdz);
  return new Int32Array(mem.buffer, X.grass_out_ptr(), 256 * 13);
}

// ---------- villager work, expansion, pathing & coarse simulation (core/src/villagers.rs) ----------
export const hasVillagers = () => !!(useWasm() && X && X.vill_sched_run);

export function villScheduleBatch(ctx24, folkIn, n) {
  if (!hasVillagers() || !(n > 0)) return null;
  const ctxPtr = X.vill_sched_ctx();
  new Float32Array(mem.buffer, ctxPtr, 24).set(ctx24.subarray ? ctx24.subarray(0, 24) : ctx24.slice(0, 24));
  const inPtr = X.vill_sched_alloc(n | 0);
  new Float32Array(mem.buffer, inPtr, n * 16).set(folkIn.subarray ? folkIn.subarray(0, n * 16) : folkIn);
  const done = X.vill_sched_run(n | 0);
  const b = mem.buffer;
  return {
    n: done,
    needs: new Float32Array(b, X.vill_sched_needs(), done * 6).slice(),
    acts: new Uint32Array(b, X.vill_sched_acts(), done * 2).slice(),
  };
}

export function villSpatialAssign(folkPos, nFolk, taskIn, nTasks, cellShift = 3, peerR = 4.0) {
  if (!hasVillagers() || !(nFolk > 0)) return null;
  X.vill_spatial_alloc(nFolk | 0, nTasks | 0);
  new Float32Array(mem.buffer, X.vill_spatial_folk(), nFolk * 4).set(folkPos.subarray ? folkPos.subarray(0, nFolk * 4) : folkPos);
  if (nTasks > 0) new Float32Array(mem.buffer, X.vill_spatial_tasks(), nTasks * 5).set(taskIn.subarray ? taskIn.subarray(0, nTasks * 5) : taskIn);
  const assigned = X.vill_spatial_run(nFolk | 0, nTasks | 0, cellShift | 0, peerR);
  const b = mem.buffer;
  return {
    assigned,
    peers: new Int32Array(b, X.vill_spatial_peers(), nFolk * 2).slice(),
    tasks: new Int32Array(b, X.vill_spatial_assigned(), nFolk).slice(),
  };
}

export function villPathGrid(px, py, pz) {
  if (!hasVillagers()) return null;
  const ptr = X.vill_path_init(px | 0, py | 0, pz | 0);
  return new Uint8Array(mem.buffer, ptr, px * py * pz);
}

export function villPathFind(sx, sy, sz, gx, gy, gz, maxExp = 600, reach = 1) {
  if (!hasVillagers()) return null;
  const n = X.vill_path_find(sx | 0, sy | 0, sz | 0, gx | 0, gy | 0, gz | 0, maxExp | 0, reach | 0);
  const partial = X.vill_path_partial() !== 0;
  if (!n) return { waypoints: new Int32Array(0), count: 0, partial };
  return {
    waypoints: new Int32Array(mem.buffer, X.vill_path_out(), n * 3).slice(),
    count: n,
    partial,
  };
}

export function villSiteGrid(ox, oz, w, h) {
  if (!hasVillagers()) return null;
  const n = X.vill_site_init(ox | 0, oz | 0, w | 0, h | 0);
  const b = mem.buffer;
  return {
    heights: new Int16Array(b, X.vill_site_heights(), n),
    flags: new Uint8Array(b, X.vill_site_flags(), n),
    kinds: X.vill_survey_kinds ? new Uint8Array(b, X.vill_survey_kinds(), n) : null,
  };
}

export function villSurveyScan(bx, bz, maxTrees = 4, maxRocks = 2, maxClear = 4, maxDark = 2) {
  if (!hasVillagers() || !X.vill_survey_scan) return null;
  const n = X.vill_survey_scan(bx | 0, bz | 0, maxTrees | 0, maxRocks | 0, maxClear | 0, maxDark | 0);
  if (!n) return { items: new Int32Array(0), count: 0 };
  return { items: new Int32Array(mem.buffer, X.vill_survey_out(), n * 4).slice(), count: n };
}

export function villFindSite(bx, bz, foot, r0 = 8, r1 = 36, seed = 1) {
  if (!hasVillagers()) return null;
  if (!X.vill_find_site(bx | 0, bz | 0, foot | 0, r0 | 0, r1 | 0, seed >>> 0)) return null;
  const out = new Int32Array(mem.buffer, X.vill_site_out(), 4);
  return { x: out[0], y: out[1], z: out[2], door: out[3] };
}

export function villPlanStructure(kind, cx, cy, cz, dx = 1, dz = 0, p0 = 4, p1 = 4) {
  if (!hasVillagers()) return null;
  const n = X.vill_plan_structure(kind | 0, cx | 0, cy | 0, cz | 0, dx | 0, dz | 0, p0 | 0, p1 | 0);
  if (!n) return { steps: new Int32Array(0), count: 0 };
  return {
    steps: new Int32Array(mem.buffer, X.vill_plan_out(), n * 4).slice(),
    count: n,
  };
}

export function villCoarseSim(state16, folkProfs, jobMats) {
  if (!hasVillagers()) return null;
  const na = folkProfs.length, ns = jobMats.length;
  X.vill_coarse_alloc(na, ns);
  const sp = X.vill_coarse_state();
  new Float32Array(mem.buffer, sp, 16).set(state16.subarray ? state16.subarray(0, 16) : state16.slice(0, 16));
  if (na > 0) new Uint8Array(mem.buffer, X.vill_coarse_folk(), na).set(folkProfs);
  if (ns > 0) new Uint8Array(mem.buffer, X.vill_coarse_mats(), ns).set(jobMats);
  const paid = X.vill_coarse_run(na);
  return { paid, state: new Float32Array(mem.buffer, X.vill_coarse_state(), 16).slice() };
}

export const hasVillEcon = () => !!(hasVillagers() && X.vill_econ_hour && X.vill_econ_prices);
let econViews = null, econBuf = null;
export function villEconViews() {
  if (!hasVillEcon()) return null;
  const pm = X.vill_econ_meta(), ps = X.vill_econ_slots(), pk = X.vill_econ_stock(),
        pd = X.vill_econ_made(), pn = X.vill_econ_need(), pp = X.vill_econ_price(), pw = X.vill_econ_workers();
  if (econBuf !== mem.buffer || !econViews) {
    econBuf = mem.buffer;
    econViews = {
      meta: new Float64Array(econBuf, pm, 16),
      slots: new Uint32Array(econBuf, ps, 18),
      stock: new Float64Array(econBuf, pk, 22),
      made: new Float64Array(econBuf, pd, 22),
      need: new Float64Array(econBuf, pn, 22),
      price: new Float64Array(econBuf, pp, 22),
      workers: new Uint32Array(econBuf, pw, 18),
    };
  }
  return econViews;
}
export function villEconHour() {
  if (!hasVillEcon()) return -1;
  return X.vill_econ_hour();
}
export function villEconPrices() {
  if (!hasVillEcon()) return false;
  X.vill_econ_prices();
  return true;
}

export const hasVillThreat = () => !!(hasVillagers() && X.vill_threat_compute);
export function villThreatCompute(ox, oz, w, h, lights, mobs, guards) {
  if (!hasVillThreat()) return null;
  const nl = (lights.length / 3) | 0, nm = (mobs.length / 3) | 0, ng = (guards.length / 3) | 0;
  X.vill_threat_alloc(w | 0, h | 0, nl, nm, ng);
  const b0 = mem.buffer;
  if (nl > 0) new Float32Array(b0, X.vill_threat_lights(), nl * 3).set(lights.subarray ? lights.subarray(0, nl * 3) : lights);
  if (nm > 0) new Float32Array(b0, X.vill_threat_mobs(), nm * 3).set(mobs.subarray ? mobs.subarray(0, nm * 3) : mobs);
  if (ng > 0) new Float32Array(b0, X.vill_threat_guards(), ng * 3).set(guards.subarray ? guards.subarray(0, ng * 3) : guards);
  const n = X.vill_threat_compute(ox | 0, oz | 0, w | 0, h | 0, nl, nm, ng);
  return { field: new Float32Array(mem.buffer, X.vill_threat_field(), n).slice(), w, h, ox, oz };
}
export function villThreatSafest(fx, fz, maxR = 16) {
  if (!hasVillThreat()) return null;
  if (!X.vill_threat_safest(fx, fz, maxR)) return null;
  const o = new Float32Array(mem.buffer, X.vill_threat_query_out(), 4);
  return { x: o[0], z: o[1], heat: o[2] };
}
export function villThreatPatrol(bx, bz, rMin = 6, rMax = 18) {
  if (!hasVillThreat()) return null;
  if (!X.vill_threat_patrol(bx, bz, rMin, rMax)) return null;
  const o = new Float32Array(mem.buffer, X.vill_threat_query_out(), 4);
  return { x: o[0], z: o[1], heat: o[2] };
}

// ---------- Mob AI resumable A* pathfinding & path smoothing (core/src/nav.rs) ----------
export const hasNav = () => !!(X && X.nav_step_search && X.nav_smooth);

let navTablesN = -1;
const NAV_H = { lava: 1, fire: 1, soul_fire: 1, ember_fire: 1, cactus: 1, magma_rock: 1, berry_bush: 1, campfire: 1, dripstone_spike: 1, silk_web: 1, cobweb: 1 };
const navFullBox = d => d.shape !== 'boxes' || (d.boxes || []).some(b => b[0] <= 0 && b[2] <= 0 && b[3] >= 16 && b[5] >= 16);
const navIsFolkDoor = d => d.name?.startsWith('oak_door') || d.name?.includes('trapdoor');

export function navSyncTables(BLOCKS, orient = null) {
  if (!hasNav()) return false;
  if (navTablesN === BLOCKS.length) return true;
  const N = 65536;
  const bp = X.nav_base_ptr(), fp = X.nav_fl_ptr(), ep = X.nav_ex_ptr();
  const base = new Uint16Array(mem.buffer, bp, N);
  const fl = new Uint8Array(mem.buffer, fp, N);
  const ex = new Uint8Array(mem.buffer, ep, N);
  fl.fill(0); ex.fill(0);
  const of0 = orient?.ORIENT_FIRST ?? 1e9, of1 = orient?.ORIENT_LAST ?? -1, oBase = orient?.BASE;
  for (let id = 0; id < N; id++) base[id] = (id >= of0 && id <= of1 && oBase?.[id] !== undefined) ? oBase[id] : id;
  for (let id = 1; id < BLOCKS.length && id < N; id++) {
    const d = BLOCKS[id]; if (!d) continue;
    let f = 0, e = 0;
    if (NAV_H[d.name] || d.fluid === 'lava' || d.damage) f |= 1;
    if (d.liquid && (d.fluid || d.name) === 'water') f |= 2;
    if (d.solid && !d.liquid && !/fence|_wall$/.test(d.name)) f |= 4;
    if (d.climb) f |= 8;
    if (d.door) f |= 16;
    if (d.solid && d.shape === 'boxes' && (d.boxes || []).every(b => b[4] <= 2)) f |= 32;
    if (d.solid) f |= 64;
    if (d.liquid) f |= 128;
    if (d.door?.open) e |= 1;
    if (d.trapdoor) e |= 2;
    if ((d.solid && !navIsFolkDoor(d)) || d.liquid) e |= 4;
    if (d.solid && !d.liquid && navFullBox(d) && !/fence|wall/.test(d.name)) e |= 8;
    fl[id] = f; ex[id] = e;
  }
  navTablesN = BLOCKS.length;
  return true;
}

let navWorld = null, navDim = 0, navChunksVer = -1, navActiveGet = null;
const navHooked = new WeakSet();

export function navBindWorld(get, freshIfUnbound = false) {
  const w = get?._world || null;
  if (w && Array.isArray(w.blockListeners)) {
    const dim = w.dim | 0, ver = w.chunks?.ver ?? 0;
    if (w !== navWorld || dim !== navDim || ver !== navChunksVer) {
      X.nav_clear_world();
      navWorld = w; navDim = dim; navChunksVer = ver; navActiveGet = null;
    }
    if (!navHooked.has(w)) {
      navHooked.add(w);
      w.blockListeners.push((x, y, z, old, b) => {
        if (w === navWorld && X?.nav_set_cell) X.nav_set_cell(Math.floor(x), Math.floor(y), Math.floor(z), b | 0);
      });
    }
    return w;
  }
  if (freshIfUnbound || navWorld !== null || get !== navActiveGet) {
    X.nav_clear_world();
    navWorld = null; navDim = 0; navChunksVer = -1; navActiveGet = get;
  }
  return null;
}

const _secDecodeTmp = new Uint16Array(4096);
export function navFillSection(get, world, cx, cy, cz) {
  if (world?.section) {
    const sec = world.section(cx << 4, cy << 4, cz << 4);
    if (!sec) { X.nav_put_unloaded(cx, cy, cz); return; }
    if (sec.uniform) { X.nav_put_uniform(cx, cy, cz, sec.id); return; }
    sec.decode(_secDecodeTmp, 0);
    const sp = X.nav_stage_ptr();
    new Uint16Array(mem.buffer, sp, 4096).set(_secDecodeTmp);
    X.nav_put_raw(cx, cy, cz, 1);
    return;
  }
  const sp = X.nav_stage_ptr();
  const stage = new Uint16Array(mem.buffer, sp, 4096);
  const bx = cx << 4, by = cy << 4, bz = cz << 4;
  let i = 0, first = -2, same = true;
  for (let ly = 0; ly < 16; ly++) {
    const wy = by + ly;
    for (let lz = 0; lz < 16; lz++) {
      const wz = bz + lz;
      for (let lx = 0; lx < 16; lx++) {
        const id = get(bx + lx, wy, wz);
        const v = id < 0 ? 0xffff : (id & 0xffff);
        if (i === 0) first = v; else if (same && v !== first) same = false;
        stage[i++] = v;
      }
    }
  }
  if (same) {
    if (first === 0xffff) X.nav_put_unloaded(cx, cy, cz);
    else X.nav_put_uniform(cx, cy, cz, first);
  } else {
    X.nav_put_raw(cx, cy, cz, 0);
  }
}

export function navProfileFlags(prof) {
  return (prof.climb ? 1 : 0) | (prof.swim ? 2 : 0) | (prof.doors === 'open' ? 4 : 0) | (prof.doors === 'break' ? 8 : 0) | (prof.noGap ? 16 : 0) | (prof.wide ? 32 : 0);
}

export function navStartSearch(get, from, goal, prof, total, BLOCKS, orient) {
  navSyncTables(BLOCKS, orient);
  navBindWorld(get, true);
  return X.nav_start_search(from[0] | 0, from[1] | 0, from[2] | 0, goal[0] | 0, goal[1] | 0, goal[2] | 0, prof.h | 0, prof.maxFall | 0, navProfileFlags(prof), total >>> 0);
}

export function navFreeSearch(handle) { if (hasNav()) X.nav_free_search(handle >>> 0); }

export function navStepSearch(handle, get, lim) {
  const world = navBindWorld(get, false);
  let left = lim | 0, totalSpent = 0, done = false, over = false, ver = 0;
  for (let guard = 0; guard < 512 && left > 0; guard++) {
    const status = X.nav_step_search(handle >>> 0, left >>> 0);
    const mp = X.nav_meta_ptr();
    const meta = new Int32Array(mem.buffer, mp, 8);
    totalSpent += meta[1];
    left -= meta[1];
    done = meta[2] !== 0;
    over = meta[3] !== 0;
    ver = meta[4];
    if (status === 0) break;
    navFillSection(get, world, meta[5], meta[6], meta[7]);
  }
  return { spent: totalSpent, done, over, ver };
}

export function navResultPath(handle) {
  const n = X.nav_result_path(handle >>> 0);
  if (!n) return null;
  const pp = X.nav_path_buf(n * 4);
  const raw = new Int32Array(mem.buffer, pp, n * 4);
  const path = new Array(n);
  for (let i = 0; i < n; i++) {
    const o = i * 4;
    path[i] = [raw[o], raw[o + 1], raw[o + 2], raw[o + 3]];
  }
  return path;
}

export function navSmooth(get, from, path, prof, BLOCKS, orient) {
  navSyncTables(BLOCKS, orient);
  const world = navBindWorld(get, false);
  const n = path.length;
  const pp = X.nav_path_buf(n * 4);
  const buf = new Int32Array(mem.buffer, pp, n * 4);
  for (let i = 0; i < n; i++) {
    const w = path[i], o = i * 4;
    buf[o] = w[0] | 0; buf[o + 1] = w[1] | 0; buf[o + 2] = w[2] | 0; buf[o + 3] = w[3] ? 1 : 0;
  }
  const flags = navProfileFlags(prof), hw = prof.hw || 0.3;
  let outLen = n;
  for (let guard = 0; guard < 512; guard++) {
    const status = X.nav_smooth(from[0] | 0, from[1] | 0, from[2] | 0, n >>> 0, prof.h | 0, flags >>> 0, hw);
    const mp = X.nav_meta_ptr();
    const meta = new Int32Array(mem.buffer, mp, 8);
    if (status === 0) { outLen = meta[1]; break; }
    navFillSection(get, world, meta[5], meta[6], meta[7]);
  }
  const op = X.nav_path_buf(outLen * 4);
  const outRaw = new Int32Array(mem.buffer, op, outLen * 4);
  const out = new Array(outLen);
  for (let i = 0; i < outLen; i++) {
    const o = i * 4;
    out[i] = [outRaw[o], outRaw[o + 1], outRaw[o + 2], outRaw[o + 3]];
  }
  return out;
}

// ---------- Swept AABB Entity Collision & DDA Raycast (core/src/phys.rs) ----------
export const hasPhys = () => !!(X && X.phys_move && X.phys_box_free);
export const hasPhysRay = () => !!(X && X.phys_ray_start && X.phys_ray_step);

let physTablesN = -1;
const PHYS_CK = { fence: 3, wall: 4, pane: 5, balustrade: 6, stairs: 7, door: 8 };
const PHYS_PICK_CK = { fence: 3, wall: 4, pane: 5, balustrade: 6, stairs: 7, door: 8, trace: 9 };
const TRACE_TAKES_RE = /_pressure_plate$|^glimmer_block$|^target_block$|^sun_gauge$|glimmer_(side_)?torch|hush_sensor/;

export function physSyncTables(BLOCKS, orient, connectKind) {
  if (!hasPhys()) return false;
  if (physTablesN === BLOCKS.length) return true;
  const N = 65536;
  const boxes = [], pickBoxes = [];
  const start = new Uint32Array(N + 1);
  const pickStart = new Uint32Array(N + 1);
  const kind = new Uint8Array(N);
  const pickKind = new Uint8Array(N);
  const pickFl = new Uint8Array(N);
  const nb = new Uint8Array(N);
  const extra = new Uint8Array(N);
  const of0 = orient?.ORIENT_FIRST ?? 1e9, of1 = orient?.ORIENT_LAST ?? -1, oBase = orient?.BASE;

  for (let id = 1; id < BLOCKS.length && id < N; id++) {
    start[id] = boxes.length / 6;
    pickStart[id] = pickBoxes.length / 6;
    const d = BLOCKS[id]; if (!d) continue;
    const ck = connectKind(d);
    let nf = 0;
    if (d.opaque && d.solid && d.shape === 'cube') nf |= 1;
    if (d.gate) nf |= d.gate.axis === 0 ? 2 : 4;
    if (d.balPost) nf |= 8;
    if (d.lever || d.button || TRACE_TAKES_RE.test(d.name || '') || (d.circuit && /relay|gauge|watcher/.test(d.circuit))) nf |= 16;
    if (ck === 'trace') nf |= 32;
    nb[id] = nf;

    let pf = 0;
    if (d.liquid) pf |= 1;
    if (d.solid) pf |= 2;
    pickFl[id] = pf;

    // Pick boxes (for DDA raycast: applies to solid AND non-solid blocks)
    const pk = ck && d.shape === 'boxes' && PHYS_PICK_CK[ck] ? PHYS_PICK_CK[ck] : 0;
    if (pk) {
      pickKind[id] = pk;
      if (pk === 8 && d.boxes) for (const q of d.boxes) pickBoxes.push(q[0] / 16, q[1] / 16, q[2] / 16, q[3] / 16, q[4] / 16, q[5] / 16);
    } else if (d.shape === 'cross') {
      pickKind[id] = 1;
    } else if (d.shape === 'boxes' && d.boxes) {
      pickKind[id] = 2;
      for (const q of d.boxes) pickBoxes.push(q[0] / 16, q[1] / 16, q[2] / 16, q[3] / 16, q[4] / 16, q[5] / 16);
    } else {
      pickKind[id] = 0;
    }

    if (!d.solid) {
      // Non-solid doors/stairs don't exist in practice, but fill extra if needed
      continue;
    }
    const k = ck && PHYS_CK[ck] ? PHYS_CK[ck] : 0;
    if (k) {
      kind[id] = k;
      if (k === 7) {
        let dir = 0, top = 0;
        if (d.stairs) { dir = d.stairs.dir & 3; top = 0; }
        else { const m = /_stairs_(top_)?([0-3])$/.exec(d.name || ''); if (m) { dir = (+m[2]) & 3; top = m[1] ? 1 : 0; } }
        extra[id] = dir | (top << 2);
      } else if (k === 8) {
        extra[id] = (d.door.axis ? 1 : 0) | (d.door.open ? 2 : 0);
        if (d.boxes) for (const q of d.boxes) boxes.push(q[0] / 16, q[1] / 16, q[2] / 16, q[3] / 16, q[4] / 16, q[5] / 16);
      }
      continue;
    }
    const bx = d.collide || (d.shape === 'boxes' ? d.boxes : null);
    if (bx) {
      kind[id] = 2;
      for (const q of bx) boxes.push(q[0] / 16, q[1] / 16, q[2] / 16, q[3] / 16, q[4] / 16, q[5] / 16);
    } else {
      kind[id] = 1;
    }
  }
  const endBox = boxes.length / 6, endPickBox = pickBoxes.length / 6;
  for (let id = BLOCKS.length; id <= N; id++) { start[id] = endBox; pickStart[id] = endPickBox; }

  const boxPtr = X.phys_boxes_alloc(endBox);
  const pickBoxPtr = X.phys_pick_boxes_alloc ? X.phys_pick_boxes_alloc(endPickBox) : 0;
  const basePtr = X.phys_base_ptr(), kindPtr = X.phys_kind_ptr(), nbPtr = X.phys_nb_ptr(), exPtr = X.phys_extra_ptr(), stPtr = X.phys_box_start_ptr();
  const base = new Uint16Array(mem.buffer, basePtr, N);
  for (let id = 0; id < N; id++) base[id] = (id >= of0 && id <= of1 && oBase?.[id] !== undefined) ? oBase[id] : id;
  new Uint8Array(mem.buffer, kindPtr, N).set(kind);
  new Uint8Array(mem.buffer, nbPtr, N).set(nb);
  new Uint8Array(mem.buffer, exPtr, N).set(extra);
  new Uint32Array(mem.buffer, stPtr, N + 1).set(start);
  if (boxes.length) new Float64Array(mem.buffer, boxPtr, boxes.length).set(boxes);
  if (X.phys_pick_kind_ptr) {
    const pkPtr = X.phys_pick_kind_ptr(), pfPtr = X.phys_pick_fl_ptr(), psPtr = X.phys_pick_box_start_ptr();
    new Uint8Array(mem.buffer, pkPtr, N).set(pickKind);
    new Uint8Array(mem.buffer, pfPtr, N).set(pickFl);
    new Uint32Array(mem.buffer, psPtr, N + 1).set(pickStart);
    if (pickBoxes.length) new Float64Array(mem.buffer, pickBoxPtr, pickBoxes.length).set(pickBoxes);
  }
  physTablesN = BLOCKS.length;
  return true;
}

let physWorld = null, physDim = 0, physChunksVer = -1;
const physHooked = new WeakSet();

export function physBindWorld(world) {
  if (!world || !Array.isArray(world.blockListeners)) {
    X.phys_clear_world();
    physWorld = null; physDim = 0; physChunksVer = -1;
    return false;
  }
  const dim = world.dim | 0, ver = world.chunks?.ver ?? 0;
  if (world !== physWorld || dim !== physDim || ver !== physChunksVer) {
    X.phys_clear_world();
    physWorld = world; physDim = dim; physChunksVer = ver;
  }
  if (!physHooked.has(world)) {
    physHooked.add(world);
    world.blockListeners.push((x, y, z, old, b) => {
      if (world === physWorld && X?.phys_set_cell) X.phys_set_cell(Math.floor(x), Math.floor(y), Math.floor(z), b | 0);
    });
  }
  return true;
}

function physFillSection(world, cx, cy, cz) {
  if (world?.section) {
    const sec = world.section(cx << 4, cy << 4, cz << 4);
    if (!sec) { X.phys_put_unloaded(cx, cy, cz); return; }
    if (sec.uniform) { X.phys_put_uniform(cx, cy, cz, sec.id); return; }
    sec.decode(_secDecodeTmp, 0);
    const sp = X.phys_stage_ptr();
    new Uint16Array(mem.buffer, sp, 4096).set(_secDecodeTmp);
    X.phys_put_raw(cx, cy, cz);
    return;
  }
  const sp = X.phys_stage_ptr();
  const stage = new Uint16Array(mem.buffer, sp, 4096);
  const bx = cx << 4, by = cy << 4, bz = cz << 4;
  const getter = world.getRaw ? (x, y, z) => world.getRaw(x, y, z) : (x, y, z) => world.get(x, y, z);
  let i = 0, first = -2, same = true;
  for (let ly = 0; ly < 16; ly++) {
    const wy = by + ly;
    for (let lz = 0; lz < 16; lz++) {
      const wz = bz + lz;
      for (let lx = 0; lx < 16; lx++) {
        const id = getter(bx + lx, wy, wz);
        const v = id < 0 ? 0xffff : (id & 0xffff);
        if (i === 0) first = v; else if (same && v !== first) same = false;
        stage[i++] = v;
      }
    }
  }
  if (same) {
    if (first === 0xffff) X.phys_put_unloaded(cx, cy, cz);
    else X.phys_put_uniform(cx, cy, cz, first);
  } else {
    X.phys_put_raw(cx, cy, cz);
  }
}

let physViewBuf = null, physOutView = null, physRayView = null, physMetaView = null;
function physViews() {
  const b = mem.buffer;
  if (b !== physViewBuf) {
    const op = X.phys_out_f64_ptr(), rp = X.phys_ray_out_ptr(), mp = X.phys_meta_ptr();
    physViewBuf = mem.buffer;
    physOutView = new Float64Array(physViewBuf, op, 4);
    physRayView = new Float64Array(physViewBuf, rp, 13);
    physMetaView = new Int32Array(physViewBuf, mp, 4);
  }
}

export function physMove(world, e, dx, dy, dz, stepHeight, BLOCKS, orient, connectKind) {
  physSyncTables(BLOCKS, orient, connectKind);
  if (!physBindWorld(world)) return null;
  for (let guard = 0; guard < 64; guard++) {
    const status = X.phys_move(e.pos.x, e.pos.y, e.pos.z, e.w, e.h, dx, dy, dz, stepHeight, e.onGround ? 1 : 0);
    if (status === 0) {
      physViews();
      e.pos.x = physOutView[0]; e.pos.y = physOutView[1]; e.pos.z = physOutView[2];
      const fl = physOutView[3] | 0;
      return { hitX: !!(fl & 1), hitY: !!(fl & 2), hitZ: !!(fl & 4), onGround: !!(fl & 8) };
    }
    if (status === 2) return null; // unloaded cell: delegate to JS unloadedAir / PHYS.lodLeft
    physViews();
    physFillSection(world, physMetaView[1], physMetaView[2], physMetaView[3]);
  }
  return null;
}

export function physBoxFree(world, x0, y0, z0, x1, y1, z1, BLOCKS, orient, connectKind) {
  physSyncTables(BLOCKS, orient, connectKind);
  if (!physBindWorld(world)) return null;
  for (let guard = 0; guard < 64; guard++) {
    const status = X.phys_box_free(x0, y0, z0, x1, y1, z1);
    if (status === 0) {
      physViews();
      return physOutView[0] > 0.5;
    }
    if (status === 2) return null;
    physViews();
    physFillSection(world, physMetaView[1], physMetaView[2], physMetaView[3]);
  }
  return null;
}

export function physRaycast(world, o, d, maxDist, filter, BLOCKS, orient, connectKind) {
  physSyncTables(BLOCKS, orient, connectKind);
  if (!physBindWorld(world)) return undefined;
  const fmode = filter?._rayMode | 0;
  let status = X.phys_ray_cast(o.x, o.y, o.z, d.x, d.y, d.z, maxDist, fmode);
  for (let guard = 0; guard < 512; guard++) {
    if (status === 0) {
      physViews();
      if (physRayView[0] < 0.5) return null;
      const rawId = physRayView[4] | 0, id = physRayView[5] | 0;
      return {
        x: physRayView[1] | 0, y: physRayView[2] | 0, z: physRayView[3] | 0,
        id, rawId, def: BLOCKS[rawId],
        n: [physRayView[7], physRayView[8], physRayView[9]],
        t: physRayView[6],
        p: [physRayView[10], physRayView[11], physRayView[12]],
      };
    }
    physViews();
    if (status === 1) {
      physFillSection(world, physMetaView[1], physMetaView[2], physMetaView[3]);
      status = X.phys_ray_step(0);
    } else if (status === 3) {
      const raw = physMetaView[1], base = physMetaView[2];
      status = X.phys_ray_step(filter(BLOCKS[raw], base) ? 1 : 0);
    } else {
      return undefined;
    }
  }
  return undefined;
}

// ---------- Home Aura Field (core/src/aura.rs) ----------
export const hasAura = () => !!(X && X.aura_scan && X.aura_enc_run);

let auraTablesN = -1;
const AURA_MAX_ASP = 32;

export function auraSyncTables(BLOCKS, orient, emanationOf, nAsp) {
  if (!hasAura()) return false;
  if (auraTablesN === BLOCKS.length) return true;
  const N = 65536;
  const fl = new Uint8Array(N);
  const light = new Float64Array(N);
  const pow = new Float64Array(N);
  const start = new Uint32Array(N + 1);
  const idx = [], val = [];
  const of0 = orient?.ORIENT_FIRST ?? 1e9, of1 = orient?.ORIENT_LAST ?? -1, oBase = orient?.BASE;

  for (let id = 1; id < BLOCKS.length && id < N; id++) {
    start[id] = idx.length;
    const d = BLOCKS[id]; if (!d) continue;
    let f = 0;
    if (d.solid || d.door || d.name === 'glass_pane') f |= 1;
    if (d.opaque) f |= 2;
    const e = emanationOf(id);
    if (e && !e.trace) {
      f |= 4;
      light[id] = e.light || 0;
      pow[id] = e.pow || 0;
      for (const [ai, v] of e.nz) { idx.push(ai); val.push(v); }
    }
    fl[id] = f;
  }
  const endE = idx.length;
  for (let id = BLOCKS.length; id <= N; id++) start[id] = endE;

  X.aura_emit_alloc(endE, nAsp);
  const bp = X.aura_base_ptr(), fp = X.aura_fl_ptr(), lp = X.aura_light_ptr(), pp = X.aura_pow_ptr();
  const sp = X.aura_emit_start_ptr(), ip = X.aura_emit_idx_ptr(), vp = X.aura_emit_val_ptr();
  const base = new Uint16Array(mem.buffer, bp, N);
  for (let id = 0; id < N; id++) base[id] = (id >= of0 && id <= of1 && oBase?.[id] !== undefined) ? oBase[id] : id;
  new Uint8Array(mem.buffer, fp, N).set(fl);
  new Float64Array(mem.buffer, lp, N).set(light);
  new Float64Array(mem.buffer, pp, N).set(pow);
  new Uint32Array(mem.buffer, sp, N + 1).set(start);
  if (endE > 0) {
    new Uint8Array(mem.buffer, ip, endE).set(idx);
    new Float64Array(mem.buffer, vp, endE).set(val);
  }
  auraTablesN = BLOCKS.length;
  return true;
}

let auraWorld = null, auraDim = 0, auraChunksVer = -1;
const auraHooked = new WeakSet();

export function auraBindWorld(world) {
  if (!world) return false;
  if (!Array.isArray(world.blockListeners)) {
    X.aura_clear_world();
    auraWorld = null; auraDim = 0; auraChunksVer = -1;
    return false;
  }
  const dim = world.dim | 0, ver = world.chunks?.ver ?? 0;
  if (world !== auraWorld || dim !== auraDim || ver !== auraChunksVer) {
    X.aura_clear_world();
    auraWorld = world; auraDim = dim; auraChunksVer = ver;
  }
  if (!auraHooked.has(world)) {
    auraHooked.add(world);
    world.blockListeners.push((x, y, z, old, b) => {
      if (world === auraWorld && X?.aura_set_cell) X.aura_set_cell(Math.floor(x), Math.floor(y), Math.floor(z), b | 0);
    });
  }
  return true;
}

export function auraSetCell(world, x, y, z, b) {
  if (hasAura() && world === auraWorld && b !== undefined) {
    X.aura_set_cell(Math.floor(x), Math.floor(y), Math.floor(z), b | 0);
  }
}

function auraFillSection(world, cx, cy, cz) {
  if (world?.section) {
    const sec = world.section(cx << 4, cy << 4, cz << 4);
    if (!sec) { X.aura_put_unloaded(cx, cy, cz); return; }
    if (sec.uniform) { X.aura_put_uniform(cx, cy, cz, sec.id); return; }
    sec.decode(_secDecodeTmp, 0);
    const sp = X.aura_stage_ptr();
    new Uint16Array(mem.buffer, sp, 4096).set(_secDecodeTmp);
    X.aura_put_raw(cx, cy, cz, 1);
    return;
  }
  const sp = X.aura_stage_ptr();
  const stage = new Uint16Array(mem.buffer, sp, 4096);
  const bx = cx << 4, by = cy << 4, bz = cz << 4;
  let i = 0, first = -2, same = true;
  for (let ly = 0; ly < 16; ly++) {
    const wy = by + ly;
    for (let lz = 0; lz < 16; lz++) {
      const wz = bz + lz;
      for (let lx = 0; lx < 16; lx++) {
        const id = world.get(bx + lx, wy, wz);
        const v = id < 0 ? 0xffff : (id & 0xffff);
        if (i === 0) first = v; else if (same && v !== first) same = false;
        stage[i++] = v;
      }
    }
  }
  if (same) {
    if (first === 0xffff) X.aura_put_unloaded(cx, cy, cz);
    else X.aura_put_uniform(cx, cy, cz, first);
  } else {
    X.aura_put_raw(cx, cy, cz, 0);
  }
}

export function auraScan(world, cx, cy, cz, rawOut, BLOCKS, orient, emanationOf) {
  auraSyncTables(BLOCKS, orient, emanationOf, rawOut.length);
  if (!auraBindWorld(world)) return null;
  for (let guard = 0; guard < 64; guard++) {
    const status = X.aura_scan(cx | 0, cy | 0, cz | 0);
    if (status === 0) {
      const op = X.aura_out_f64_ptr();
      const out = new Float64Array(mem.buffer, op, AURA_MAX_ASP + 4);
      const n = out[AURA_MAX_ASP + 2] | 0;
      if (n > 0) for (let i = 0; i < rawOut.length; i++) rawOut[i] = out[i];
      return { n, pow: out[AURA_MAX_ASP], light: out[AURA_MAX_ASP + 1] };
    }
    const mp = X.aura_meta_ptr();
    const meta = new Int32Array(mem.buffer, mp, 4);
    auraFillSection(world, meta[1], meta[2], meta[3]);
  }
  return null;
}

export function auraEnclosure(world, qx, qy, qz, BLOCKS, orient, emanationOf, nAsp) {
  auraSyncTables(BLOCKS, orient, emanationOf, nAsp);
  if (!auraBindWorld(world)) return null;
  X.aura_enc_start(qx, qy, qz);
  for (let guard = 0; guard < 256; guard++) {
    const status = X.aura_enc_run();
    if (status === 0) {
      const op = X.aura_out_f64_ptr();
      const v = new Float64Array(mem.buffer, op, AURA_MAX_ASP + 4)[AURA_MAX_ASP + 3];
      return +v.toFixed(3);
    }
    const mp = X.aura_meta_ptr();
    const meta = new Int32Array(mem.buffer, mp, 4);
    auraFillSection(world, meta[1], meta[2], meta[3]);
  }
  return null;
}

// ---------- Fluids Simulation (core/src/fluids.rs) ----------
export const hasFluids = () => !!(X && X.fluids_tick && X.fluids_lava_contact && X.fluids_flow_vector);

let fluidsTablesN = -1;
const FLUID_OP_BUF = new Int32Array(48);

export function fluidsSyncTables(BLOCKS, B, orient, idFor) {
  if (!hasFluids()) return false;
  if (fluidsTablesN === BLOCKS.length) return true;
  const N = 65536;
  const fl = new Uint8Array(N);
  const flow = new Uint8Array(N);
  const flags = new Uint8Array(N);
  const of0 = orient?.ORIENT_FIRST ?? 1e9, of1 = orient?.ORIENT_LAST ?? -1, oBase = orient?.BASE;

  for (let id = 1; id < BLOCKS.length && id < N; id++) {
    const d = BLOCKS[id]; if (!d) continue;
    const f = d.fluid === 'water' ? 1 : d.fluid === 'lava' ? 2 : 0;
    fl[id] = f;
    flow[id] = (d.flow ?? 0) & 0xff;
    let m = 0;
    // passable(id, water) / passable(id, lava)
    if (f) {
      if (d.flow !== 0) m |= (f === 1 ? 1 : 2);
    } else {
      const rep = !!(d.replaceable || d.fire || d.shape === 'cross' || d.name === 'torch');
      if (rep) {
        m |= 2; // passable by lava
        if (!(d.aquatic || d.name === 'kelp')) m |= 1; // passable by water
      }
    }
    if (d.solid && !d.liquid) m |= 4;
    if (d.bubble === 1) m |= 8;
    else if (d.bubble === -1) m |= 16;
    flags[id] = m;
  }

  const sp = new Uint16Array(28).fill(0xffff);
  for (let l = 0; l <= 8; l++) {
    const wi = idFor('water', l); if (wi !== undefined) sp[l] = wi & 0xffff;
    const li = idFor('lava', l); if (li !== undefined) sp[9 + l] = li & 0xffff;
  }
  const setSp = (i, v) => { if (v !== undefined) sp[i] = v & 0xffff; };
  setSp(18, B.obsidian); setSp(19, B.cobblestone); setSp(20, B.stone); setSp(21, B.abyssal_basalt);
  setSp(22, B.ashsoil); setSp(23, B.packed_ice); setSp(24, B.soul_silt); setSp(25, B.magma_rock);
  setSp(26, B.bubble_rise); setSp(27, B.bubble_sink);

  const bp = X.fluids_base_ptr(), flp = X.fluids_fluid_ptr(), fwp = X.fluids_flow_ptr();
  const fgp = X.fluids_flags_ptr(), spp = X.fluids_special_ptr();
  const base = new Uint16Array(mem.buffer, bp, N);
  for (let id = 0; id < N; id++) base[id] = (id >= of0 && id <= of1 && oBase?.[id] !== undefined) ? oBase[id] : id;
  new Uint8Array(mem.buffer, flp, N).set(fl);
  new Uint8Array(mem.buffer, fwp, N).set(flow);
  new Uint8Array(mem.buffer, fgp, N).set(flags);
  new Uint16Array(mem.buffer, spp, 28).set(sp);
  fluidsTablesN = BLOCKS.length;
  return true;
}

let fluidsWorld = null, fluidsDim = 0, fluidsChunksVer = -1;
const fluidsHooked = new WeakSet();

export function fluidsBindWorld(world) {
  if (!world) return false;
  if (!Array.isArray(world.blockListeners)) {
    X.fluids_clear_world();
    fluidsWorld = null; fluidsDim = 0; fluidsChunksVer = -1;
    return false;
  }
  const dim = world.dim | 0, ver = world.chunks?.ver ?? 0;
  if (world !== fluidsWorld || dim !== fluidsDim || ver !== fluidsChunksVer) {
    X.fluids_clear_world();
    fluidsWorld = world; fluidsDim = dim; fluidsChunksVer = ver;
  }
  if (!fluidsHooked.has(world)) {
    fluidsHooked.add(world);
    world.blockListeners.push((x, y, z, old, b) => {
      if (world === fluidsWorld && X?.fluids_set_cell) X.fluids_set_cell(Math.floor(x), Math.floor(y), Math.floor(z), b | 0);
    });
  }
  return true;
}

function fluidsFillSection(world, cx, cy, cz) {
  if (world?.section) {
    const sec = world.section(cx << 4, cy << 4, cz << 4);
    if (!sec) { X.fluids_put_unloaded(cx, cy, cz); return; }
    if (sec.uniform) { X.fluids_put_uniform(cx, cy, cz, sec.id); return; }
    sec.decode(_secDecodeTmp, 0);
    const sp = X.fluids_stage_ptr();
    new Uint16Array(mem.buffer, sp, 4096).set(_secDecodeTmp);
    X.fluids_put_raw(cx, cy, cz, 1);
    return;
  }
  const sp = X.fluids_stage_ptr();
  const stage = new Uint16Array(mem.buffer, sp, 4096);
  const bx = cx << 4, by = cy << 4, bz = cz << 4;
  let i = 0, first = -2, same = true;
  for (let ly = 0; ly < 16; ly++) {
    const wy = by + ly;
    for (let lz = 0; lz < 16; lz++) {
      const wz = bz + lz;
      for (let lx = 0; lx < 16; lx++) {
        const id = world.get(bx + lx, wy, wz);
        const v = id < 0 ? 0xffff : (id & 0xffff);
        if (i === 0) first = v; else if (same && v !== first) same = false;
        stage[i++] = v;
      }
    }
  }
  if (same) {
    if (first === 0xffff) X.fluids_put_unloaded(cx, cy, cz);
    else X.fluids_put_uniform(cx, cy, cz, first);
  } else {
    X.fluids_put_raw(cx, cy, cz, 0);
  }
}

export function fluidsTick(world, x, y, z, dim, BLOCKS, B, orient, idFor) {
  fluidsSyncTables(BLOCKS, B, orient, idFor);
  if (!fluidsBindWorld(world)) return null;
  for (let guard = 0; guard < 32; guard++) {
    const status = X.fluids_tick(x | 0, y | 0, z | 0, dim | 0);
    if (status === 0) {
      const mp = X.fluids_meta_ptr(), op = X.fluids_ops_ptr();
      const nOps = new Int32Array(mem.buffer, mp, 4)[1];
      if (nOps > 0) FLUID_OP_BUF.set(new Int32Array(mem.buffer, op, nOps * 6));
      return { nOps, ops: FLUID_OP_BUF };
    }
    if (status === 2) {
      if (!world.section) X.fluids_clear_world();
      return null;
    }
    const mp = X.fluids_meta_ptr();
    const meta = new Int32Array(mem.buffer, mp, 4);
    fluidsFillSection(world, meta[1], meta[2], meta[3]);
  }
  return null;
}

export function fluidsLavaContact(world, x, y, z, BLOCKS, B, orient, idFor) {
  fluidsSyncTables(BLOCKS, B, orient, idFor);
  if (!fluidsBindWorld(world)) return null;
  for (let guard = 0; guard < 32; guard++) {
    const status = X.fluids_lava_contact(x | 0, y | 0, z | 0);
    if (status === 0) {
      const mp = X.fluids_meta_ptr(), op = X.fluids_ops_ptr();
      const nOps = new Int32Array(mem.buffer, mp, 4)[1];
      if (nOps > 0) {
        const ops = new Int32Array(mem.buffer, op, 6);
        return { hardened: true, mat: ops[4] };
      }
      return { hardened: false, mat: 0 };
    }
    if (status === 2) {
      if (!world.section) X.fluids_clear_world();
      return null;
    }
    const mp = X.fluids_meta_ptr();
    const meta = new Int32Array(mem.buffer, mp, 4);
    fluidsFillSection(world, meta[1], meta[2], meta[3]);
  }
  return null;
}

export function fluidsFlowVector(world, x, y, z, BLOCKS, B, orient, idFor) {
  fluidsSyncTables(BLOCKS, B, orient, idFor);
  if (!fluidsBindWorld(world)) return undefined;
  for (let guard = 0; guard < 32; guard++) {
    const status = X.fluids_flow_vector(x | 0, y | 0, z | 0);
    if (status === 0) {
      const fp = X.fluids_flow_out_ptr();
      const out = new Float64Array(mem.buffer, fp, 6);
      if (out[0] < 0.5) return null;
      const packed = out[5] | 0;
      return { x: out[1], z: out[2], down: out[3] > 0.5, fluid: out[4] === 1 ? 'water' : 'lava', level: packed & 0xff, id: packed >> 8 };
    }
    if (status === 2) {
      if (!world.section) X.fluids_clear_world();
      return undefined;
    }
    const mp = X.fluids_meta_ptr();
    const meta = new Int32Array(mem.buffer, mp, 4);
    fluidsFillSection(world, meta[1], meta[2], meta[3]);
  }
  return undefined;
}
