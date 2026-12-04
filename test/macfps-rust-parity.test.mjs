// 1:1 bit-exact Rust/WASM parity & perf tests for M1 FPS optimizations:
// - core/src/cull.rs: World.cull() visibility BFS + FarForest frustum/mask culling & bucket packing
// - core/src/fields.rs: VoxelVolume.fill(), LeafField.scanChunk(), GrassField active plant compaction
// - src/metricspost.js + src/perf.js: telemetry protection under 16 KB cap & Apple Metal query guard
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three.module.js';
import * as core from '../src/core/core.js';
import { BY_NAME, BLOCKS } from '../src/blocks.js';
import { Section } from '../src/chunkstore.js';
import { LeafField, STRIDE } from '../src/leaffield.js';
import { GrassField } from '../src/grassfield.js';
import { FarForest } from '../src/lod/farforest.js';
import { VoxelVolume } from '../src/render/vibrant/voxels.js';
import { Particles, SPR } from '../src/particles.js';
import { Lod } from '../src/lod.js';
import { fitMetrics, METRICS_CAP } from '../src/metricspost.js';

const ok = await core.ready();
const bytes = (a) => new Uint8Array(a.buffer, a.byteOffset, a.byteLength);

test('core_bg.wasm exposes all new cull & fields kernels', () => {
  assert.ok(ok, 'core_bg.wasm loaded');
  core.setMode('wasm');
  assert.ok(core.hasCull(), 'hasCull');
  assert.ok(core.hasForestCull(), 'hasForestCull');
  assert.ok(core.hasVoxFill(), 'hasVoxFill');
  assert.ok(core.hasLeafScan(), 'hasLeafScan');
  assert.ok(core.hasPlantPack(), 'hasPlantPack');
  assert.ok(core.hasRunCull(), 'hasRunCull');
  assert.ok(core.hasParticlesStep(), 'hasParticlesStep');
});

// Pure JS reference of world.js cull() BFS for 1:1 comparison
const CULL_PAIR = new Int8Array(36);
{ let k = 0; for (let a = 0; a < 6; a++) for (let b = a + 1; b < 6; b++) { CULL_PAIR[a * 6 + b] = k; CULL_PAIR[b * 6 + a] = k; k++; } }
function jsCullFlood(conn, D, YN, R, cby) {
  const N = D * D * YN;
  const seen = new Uint32Array(N * 7), vis = new Uint32Array(N), q = new Int32Array(N * 7 * 2);
  const stamp = 1;
  const DX = [YN * D, -YN * D, 1, -1, YN, -YN];
  const start = ((R * D) + R) * YN + cby;
  let qh = 0, qt = 0; q[qt++] = start; q[qt++] = 6; vis[start] = stamp; seen[start * 7 + 6] = stamp;
  while (qh < qt) {
    const n = q[qh++], ef = q[qh++], bits = conn[n];
    const by = n % YN, bz = ((n - by) / YN) % D, bx = ((n - by) / YN - bz) / D;
    for (let f = 0; f < 6; f++) {
      if (ef !== 6 && (f === ef || !(bits & (1 << CULL_PAIR[ef * 6 + f])))) continue;
      if (f === 0 ? bx < R : f === 1 ? bx > R : f === 2 ? by < cby : f === 3 ? by > cby : f === 4 ? bz < R : bz > R) continue;
      if ((f === 0 && bx === D - 1) || (f === 1 && bx === 0) || (f === 2 && by === YN - 1) || (f === 3 && by === 0) || (f === 4 && bz === D - 1) || (f === 5 && bz === 0)) continue;
      const nn = n + DX[f], nf = f ^ 1, sk = nn * 7 + nf;
      if (seen[sk] === stamp) continue; seen[sk] = stamp;
      vis[nn] = stamp; q[qt++] = nn; q[qt++] = nf;
    }
  }
  for (let a = -1; a <= 1; a++) for (let b2 = -1; b2 <= 1; b2++) for (let c2 = -1; c2 <= 1; c2++) {
    const by = cby + c2; if (by < 0 || by >= YN) continue;
    vis[((R + a) * D + (R + b2)) * YN + by] = stamp;
  }
  let enclosed = true;
  for (let bx = 0; bx < D && enclosed; bx++) for (let bz = 0; bz < D; bz++) {
    const base = (bx * D + bz) * YN;
    if (vis[base + YN - 1] === stamp) { enclosed = false; break; }
    if (bx === 0 || bz === 0 || bx === D - 1 || bz === D - 1) { for (let by = 0; by < YN; by++) if (vis[base + by] === stamp) { enclosed = false; break; } if (!enclosed) break; }
  }
  return { vis, enclosed };
}

test('cull.rs: visibility BFS flood is 1:1 bit-exact with JS across open, sealed cave, and random graphs', () => {
  core.setMode('wasm');
  let seed = 0x12345678;
  const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed; };

  const cases = [
    { name: 'open world', R: 6, YN: 16, cby: 8, fill: () => 0x7fff },
    { name: 'sealed cave', R: 6, YN: 16, cby: 4, fill: (bx, bz, by, R, cby) => (Math.abs(bx - R) <= 2 && Math.abs(bz - R) <= 2 && Math.abs(by - cby) <= 2 ? 0x7fff : 0) },
    { name: 'sparse tunnels', R: 8, YN: 20, cby: 10, fill: () => (rnd() & 3) === 0 ? 0 : (rnd() & 0x7fff) },
    { name: 'dense random', R: 12, YN: 24, cby: 12, fill: () => rnd() & 0x7fff },
  ];

  for (const tc of cases) {
    const D = 2 * tc.R + 1, N = D * D * tc.YN;
    const conn = new Uint16Array(N);
    for (let bx = 0; bx < D; bx++) for (let bz = 0; bz < D; bz++) for (let by = 0; by < tc.YN; by++) {
      conn[(bx * D + bz) * tc.YN + by] = tc.fill(bx, bz, by, tc.R, tc.cby);
    }
    const tJ0 = performance.now();
    const js = jsCullFlood(conn, D, tc.YN, tc.R, tc.cby);
    const jsMs = performance.now() - tJ0;

    const tW0 = performance.now();
    const wc = core.cullPrep(N);
    wc.set(conn);
    const wr = core.cullFlood(D, tc.YN, tc.R, tc.cby);
    const wMs = performance.now() - tW0;

    assert.equal(wr.enclosed, js.enclosed, `${tc.name} enclosed`);
    for (let i = 0; i < N; i++) {
      assert.equal(wr.vis[i] === wr.stamp, js.vis[i] === 1, `${tc.name} vis[${i}]`);
    }
    if (tc.name === 'dense random') {
      console.log(`# cull_flood (${D}x${D}x${tc.YN}=${N} cells): JS ${jsMs.toFixed(2)} ms vs WASM ${wMs.toFixed(2)} ms`);
    }
  }
});

test('cull.rs: FarForest frustum + chunk/surf mask culling is 1:1 bit-exact with JS and slashes 40k trees', () => {
  const VS = 'attribute vec2 fc;\nattribute float born; varying float vBorn;\nvoid main() {\n  vec3 p = position;\n  vec4 mv = viewMatrix * vec4(p, 1.0);\n  gl_Position = projectionMatrix * mv;\n  vBorn = born;\n}';
  const FS = 'void main() {\n  vec4 t = vec4(1.0);\n#ifndef EW_SOLID\n  // The opaque material\n#endif\n  gl_FragColor = t;\n}';

  // Build 40,000 trees spread over 4096x4096 around the camera
  const N_TREES = 40000;
  const inst = new Float32Array(N_TREES * 5);
  let r = 42;
  const rnd = () => { r = (Math.imul(r, 1103515245) + 12345) >>> 0; return r / 4294967296; };
  for (let i = 0; i < N_TREES; i++) {
    inst[i * 5] = (rnd() - 0.5) * 4096;
    inst[i * 5 + 1] = 64 + rnd() * 40;
    inst[i * 5 + 2] = (rnd() - 0.5) * 4096;
    inst[i * 5 + 3] = (i % 12);
    inst[i * 5 + 4] = i & 7;
  }

  // Mask covering chunks -24..23 around origin: inner 12x12 red=255 (loaded chunks), ring green=255 (FarSurface)
  const MASK = 96;
  const maskData = new Uint8Array(MASK * MASK * 2);
  for (let cz = 0; cz < MASK; cz++) for (let cx = 0; cx < MASK; cx++) {
    const d = Math.hypot(cx - 48, cz - 48);
    const o = (cz * MASK + cx) * 2;
    if (d < 8) maskData[o] = 255;
    else if (d < 16) maskData[o + 1] = 255;
  }

  const cam = new THREE.PerspectiveCamera(70, 720 / 389, 0.1, 4000);
  cam.position.set(0, 80, 0);
  cam.rotation.order = 'YXZ';
  cam.rotation.set(-0.08, 0.6, 0);
  cam.updateMatrixWorld(true);
  cam.updateProjectionMatrix();
  const lodProj = new THREE.PerspectiveCamera(70, 720 / 389, 2, 16384).projectionMatrix.clone();

  function runWith(mode) {
    core.setMode(mode);
    const lod = {
      game: { mobile: false, camera: cam, world: { mats: { opaque: { vertexShader: VS, fragmentShader: FS, uniforms: {}, defines: { EW_SOLID: '' }, side: THREE.FrontSide } } } },
      uniforms: { lodProj: { value: lodProj }, mask: { value: null }, maskInfo: { value: new THREE.Vector3(-48, -48, MASK) } },
      maskData, maskX: -48, maskZ: -48,
      group: new THREE.Group(), tiles: new Map(), hmap: null, PH: 99, farTiles: true,
    };
    const F = new FarForest(lod);
    for (let s = 0; s < 12; s++) {
      const q2 = 16 + s * 28, q4 = 8 + s * 10;
      const slot = { i: s, key: 'm' + s, f: { 2: { off: s * 512, quads: q2 }, 4: { off: s * 512 + 256, quads: q4 } } };
      F.slots.set(slot.key, slot); F.slotList.push(slot);
    }
    const t = { x: -2048, z: -2048, size: 4096, ready: true, preview: false, layer: 0, forest: inst, forestF: 2 };
    F.dirty = true;
    const t0 = performance.now();
    F.fill([t]);
    const ms = performance.now() - t0;
    return { F, ms };
  }

  const js = runWith('js');
  const wa = runWith('wasm');

  assert.equal(wa.F.stats.trees, js.F.stats.trees, 'identical kept tree count');
  assert.equal(wa.F.stats.tris, js.F.stats.tris, 'identical kept tris');
  assert.equal(wa.F.stats.sent, js.F.stats.sent, 'identical submitted tris');
  assert.equal(wa.F.stats.culledFrust, js.F.stats.culledFrust, 'identical frustum-culled count');
  assert.equal(wa.F.stats.culledMask, js.F.stats.culledMask, 'identical mask-culled count');
  assert.ok(wa.F.stats.trees < N_TREES * 0.45, `culled >55% of trees (${wa.F.stats.trees}/${N_TREES})`);
  assert.ok(wa.F.stats.culledMask > 100, `mask culled hidden trees (${wa.F.stats.culledMask})`);
  assert.ok(wa.F.stats.culledFrust > 20000, `frustum culled offscreen trees (${wa.F.stats.culledFrust})`);

  for (let b = 0; b < Math.max(wa.F.meshes.length, js.F.meshes.length); b++) {
    const mw = wa.F.meshes[b], mj = js.F.meshes[b];
    const kw = mw ? mw.geometry.instanceCount : 0, kj = mj ? mj.geometry.instanceCount : 0;
    assert.equal(kw, kj, `bucket ${b} instanceCount`);
    if (kw > 0) {
      assert.equal(Buffer.compare(bytes(mw.geometry.attributes.ti.array.subarray(0, kw * 4)), bytes(mj.geometry.attributes.ti.array.subarray(0, kj * 4))), 0, `bucket ${b} ti bit-exact`);
      assert.equal(Buffer.compare(bytes(mw.geometry.attributes.tm.array.subarray(0, kw * 2)), bytes(mj.geometry.attributes.tm.array.subarray(0, kj * 2))), 0, `bucket ${b} tm bit-exact`);
    }
  }
  console.log(`# forest_cull (${N_TREES} trees -> ${wa.F.stats.trees} kept, frust=${wa.F.stats.culledFrust}, mask=${wa.F.stats.culledMask}): JS ${js.ms.toFixed(2)} ms vs WASM ${wa.ms.toFixed(2)} ms`);
});

test('fields.rs: VoxelVolume.fill() is 1:1 byte-exact with JS (uniform, dense, with/without emission)', () => {
  const game = { world: { blockListeners: [] } };
  const v = new VoxelVolume(game);
  const sec = new Section(0);
  const ids = [0, BY_NAME.stone, BY_NAME.grass, BY_NAME.oak_leaves, BY_NAME.torch, BY_NAME.lava, BY_NAME.water];
  for (let i = 0; i < 4096; i++) sec.set(i, ids[(i * 37 + (i >> 4) * 13) % ids.length]);

  for (const [label, s, withEmi] of [
    ['null', null, true],
    ['uniform stone', new Section(BY_NAME.stone), false],
    ['uniform lava+emi', new Section(BY_NAME.lava), true],
    ['dense no-emi', sec, false],
    ['dense with-emi', sec, true],
  ]) {
    core.setMode('js');
    v.buf.fill(0xaa); v.ebuf.fill(0x55);
    v.fill(s, withEmi);
    const jBuf = v.buf.slice(), jEmi = v.ebuf.slice();

    core.setMode('wasm');
    v.buf.fill(0xaa); v.ebuf.fill(0x55);
    v.fill(s, withEmi);
    assert.equal(Buffer.compare(v.buf, jBuf), 0, `${label} occ/alb bytes`);
    if (withEmi) assert.equal(Buffer.compare(v.ebuf, jEmi), 0, `${label} emi bytes`);
    else assert.equal(v.ebuf[0], 0x55, `${label} skipped ebuf fill`);
  }
});

test('fields.rs: LeafField.scanChunk() is 1:1 bit-exact with JS (branches, snow, conifers, neighbor logs, 0xFF light)', () => {
  const O = BY_NAME.oak_leaves, P = BY_NAME.pine_leaves, L = BY_NAME.oak_log, G = BY_NAME.grass, SN = BY_NAME.snow_layer || BY_NAME.snow;
  const chunks = new Map();
  const getChunk = (cx, cz) => {
    const k = cx + ',' + cz;
    let c = chunks.get(k);
    if (!c) { c = { secs: new Map(), light: new Map() }; chunks.set(k, c); }
    return c;
  };
  const put = (x, y, z, id) => {
    const c = getChunk(x >> 4, z >> 4), cy = y >> 4;
    let s = c.secs.get(cy); if (!s) { s = new Section(0); c.secs.set(cy, s); }
    s.set((x & 15) + ((z & 15) << 4) + ((y & 15) << 8), id);
  };
  // Ground + multiple trees including one straddling chunk border (x = -2..3, z = 4..10) + conifer + snow + max 0xFF light cell
  for (let z = -6; z < 22; z++) for (let x = -6; x < 22; x++) put(x, 99, z, G);
  // Tree 1: trunk in neighbor chunk (-2, 100..105, 6), crown spanning into chunk (0,0)
  for (let y = 100; y <= 105; y++) put(-2, y, 6, L);
  for (let y = 103; y <= 107; y++) for (let z = 3; z <= 9; z++) for (let x = -5; x <= 3; x++) {
    if (Math.hypot(x + 2, z - 6, y - 105) < 4.2 && !(x === -2 && y <= 105 && z === 6)) put(x, y, z, O);
  }
  // Tree 2: conifer inside chunk (0,0) with snow on top
  for (let y = 100; y <= 107; y++) put(10, y, 10, L);
  for (let y = 103; y <= 108; y++) for (let z = 7; z <= 13; z++) for (let x = 7; x <= 13; x++) {
    if (Math.hypot(x - 10, z - 10) <= (109 - y) * 0.65 && !(x === 10 && y <= 107 && z === 10)) put(x, y, z, P);
  }
  if (SN) put(10, 109, 10, SN);
  // Light section with mixed values including 0xFF (sky 15 + block 15)
  const l6 = new Uint8Array(4096).fill(0xF0);
  l6[10 + (10 << 4) + ((105 & 15) << 8)] = 0xFF;
  l6[11 + (10 << 4) + ((105 & 15) << 8)] = 0x8C;
  getChunk(0, 0).light.set(6, l6);
  getChunk(0, 0).light.set(7, 0xE4);

  const u = {}; for (const k of 'time windStr windDir tintMap skyLight ambient keyDir keyRad torchLight fogColor fogNear fogFar exposure toneInline atlas tileInfo cols rows vibOn shadowK shadowTex shadowSize cmask cshadow cdrift ccover cy stormHere cphase windOff stormBias'.split(' ')) u[k] = { value: null };
  const world = {
    chunks, uniforms: u, key: (cx, cz) => cx + ',' + cz, blockListeners: [], dim: 0,
    get(x, y, z) { const c = chunks.get((x >> 4) + ',' + (z >> 4)); if (!c) return 0; const s = c.secs.get(y >> 4); return s ? s.get((x & 15) + ((z & 15) << 4) + ((y & 15) << 8)) : 0; },
    _light(x, y, z) { return ((x + z) & 1) ? 0xD7 : 0xF0; },
  };
  const game = { world, scene: { add() {} }, grass: null, mobile: false, playing: true, camera: { position: { x: 8, y: 104, z: 8 }, fov: 70 }, player: {}, renderer: null };
  const lf = new LeafField(game);
  lf.setTier('full');

  core.setMode('js');
  const tJ0 = performance.now();
  const rJ = lf.scanChunk(0, 0);
  const jsMs = performance.now() - tJ0;

  core.setMode('wasm');
  const tW0 = performance.now();
  const rW = lf.scanChunk(0, 0);
  const wMs = performance.now() - tW0;

  assert.ok(rJ.n > 60, `non-trivial leaf chunk (${rJ.n} leaf blocks)`);
  assert.ok(rJ.branches > 0, `branches generated (${rJ.branches})`);
  assert.equal(rW.n, rJ.n, 'leaf block count');
  assert.equal(rW.branches, rJ.branches, 'branch count');
  assert.equal(rW.ya, rJ.ya, 'ya bound');
  assert.equal(rW.yb, rJ.yb, 'yb bound');
  assert.equal(Buffer.compare(bytes(rW.data), bytes(rJ.data)), 0, 'all 12-float records bit-exact');
  console.log(`# leaf_scan (${rW.n} leaves, ${rW.branches} branches): JS ${jsMs.toFixed(2)} ms vs WASM ${wMs.toFixed(2)} ms`);
});

test('fields.rs: GrassField active plant compaction is 1:1 bit-exact with JS and cuts empty instances >95%', () => {
  const u = {}; for (const k of 'time windStr windDir tintMap skyLight ambient keyDir keyRad torchLight fogColor fogNear fogFar exposure toneInline vibOn shadowK shadowTex shadowSize cmask cshadow cdrift ccover cy stormHere cphase windOff stormBias'.split(' ')) u[k] = { value: k === 'keyDir' ? new THREE.Vector3(0, 1, 0) : 0 };
  const world = { chunks: new Map(), uniforms: u, key: (cx, cz) => cx + ',' + cz, blockListeners: [], dim: 0, get: () => 0, _light: () => 0xF0 };
  const cam = { position: new THREE.Vector3(-12.3, 70, 5.7), fov: 70 };
  const game = { world, scene: { add() {} }, grass: null, mobile: false, playing: true, camera: cam, renderer: { domElement: { height: 778 } }, player: { pos: cam.position } };
  const gf = new GrassField(game);
  gf.setTier('full');

  // Seed 80 random standing/hanging plants across negative & positive toroidal coordinates
  const S = gf.S, D = gf.plantData;
  let r = 999;
  const rnd = () => { r = (Math.imul(r, 1103515245) + 12345) >>> 0; return r; };
  for (let i = 0; i < 80; i++) {
    const wx = -35 + (rnd() % 56), wz = -20 + (rnd() % 56);
    const o = ((((wz % S) + S) % S) * S + (((wx % S) + S) % S)) * 16;
    if (i % 3 !== 0) { D[o] = 12; D[o + 1] = 0; D[o + 2] = 1 + (rnd() % 4); }
    if (i % 5 === 0) { D[o + 8] = 19; D[o + 9] = 0; D[o + 10] = 1 + (rnd() % 6); }
  }
  gf._plantVer++;

  core.setMode('js');
  gf._plantPackVer = -1;
  gf.rebuildPlants(cam);
  const nJ = gf._plantsN;
  const dJ = gf.plantMesh.geometry.attributes.plantInst.array.slice(0, nJ * 3);

  core.setMode('wasm');
  gf._plantPackVer = -1;
  gf.rebuildPlants(cam);
  const nW = gf._plantsN;
  const dW = gf.plantMesh.geometry.attributes.plantInst.array.slice(0, nW * 3);

  assert.equal(nW, nJ, 'active plant count');
  assert.ok(nW > 50 && nW < 600, `compact active plants (${nW} vs 27648 full grid)`);
  assert.equal(Buffer.compare(bytes(dW), bytes(dJ)), 0, 'plantInst [wx,wz,lv] bit-exact');
});

test('fields.rs: GrassField.scanColumn() is 1:1 byte-exact with JS (surface, canopy, reeds, vines, cross-chunk sun shade)', () => {
  const G = BY_NAME.grass, D = BY_NAME.dirt, T = BY_NAME.tall_grass, W = BY_NAME.water, ST = BY_NAME.stone;
  const LV = BY_NAME.oak_leaves, RD = BY_NAME.reeds, VN = BY_NAME.hanging_vines, P = BY_NAME.podzol || D;
  const chunks = new Map();
  const getChunk = (cx, cz) => { const k = cx + ',' + cz; let c = chunks.get(k); if (!c) { c = { secs: new Map(), light: new Map() }; chunks.set(k, c); } return c; };
  const put = (x, y, z, id) => { const c = getChunk(x >> 4, z >> 4), cy = y >> 4; let s = c.secs.get(cy); if (!s) { s = new Section(0); c.secs.set(cy, s); } s.set((x & 15) + ((z & 15) << 4) + ((y & 15) << 8), id); };
  // Dense terrain + uniform air section above + cross-chunk stone wall at x=16..18 casting sun shadow into x=13..15
  for (let z = -4; z < 20; z++) for (let x = -4; x < 20; x++) {
    for (let y = 96; y < 100; y++) put(x, y, z, D);
    put(x, 100, z, (x + z) % 7 === 0 ? P : G);
    if (x < 3 && z < 8) put(x, 101, z, W);
    if (x >= 16 && x <= 18 && z >= 2 && z <= 14) for (let y = 101; y <= 105; y++) put(x, y, z, ST);
  }
  put(8, 101, 8, T);
  for (let y = 104; y <= 107; y++) for (let z = 8; z <= 11; z++) for (let x = 8; x <= 11; x++) put(x, y, z, LV);
  for (let y = 101; y <= 103; y++) put(6, y, 10, RD);
  put(10, 103, 10, VN); put(10, 102, 10, VN);
  // Uniform air section at cy = 7
  getChunk(0, 0).secs.set(7, new Section(0));

  const u = {}; for (const k of 'time windStr windDir tintMap skyLight ambient keyDir keyRad torchLight fogColor fogNear fogFar exposure toneInline vibOn shadowK shadowTex shadowSize cmask cshadow cdrift ccover cy stormHere cphase windOff stormBias'.split(' ')) u[k] = { value: k === 'keyDir' ? new THREE.Vector3(0.55, 0.72, 0.42).normalize() : 0 };
  const world = {
    chunks, uniforms: u, key: (cx, cz) => cx + ',' + cz, blockListeners: [], dim: 0,
    get(x, y, z) { const c = chunks.get((x >> 4) + ',' + (z >> 4)); if (!c) return 0; const s = c.secs.get(y >> 4); return s ? s.get((x & 15) + ((z & 15) << 4) + ((y & 15) << 8)) : 0; },
    _light(x, y, z) { return y > 100 ? 0xF4 : 0x25; },
  };
  const game = { world, scene: { add() {} }, grass: null, mobile: false };
  const gf = new GrassField(game); gf.setTier('some');

  core.setMode('js');
  gf.surfData.fill(0); gf.canoData.fill(0); gf.plantData.fill(0); gf.modelBlk.fill(0); gf.modelTop.fill(0);
  // warm + time JS
  for (let i = 0; i < 5; i++) gf.scanColumn(0, 0, 102);
  let t0 = performance.now();
  for (let i = 0; i < 40; i++) gf.scanColumn(0, 0, 102);
  const jsMs = (performance.now() - t0) / 40;
  const jSurf = gf.surfData.slice(), jCano = gf.canoData.slice(), jPlant = gf.plantData.slice(), jMBlk = gf.modelBlk.slice(), jMTop = gf.modelTop.slice();

  core.setMode('wasm');
  gf.surfData.fill(0); gf.canoData.fill(0); gf.plantData.fill(0); gf.modelBlk.fill(0); gf.modelTop.fill(0);
  for (let i = 0; i < 5; i++) gf.scanColumn(0, 0, 102);
  t0 = performance.now();
  for (let i = 0; i < 40; i++) gf.scanColumn(0, 0, 102);
  const wMs = (performance.now() - t0) / 40;

  assert.equal(Buffer.compare(gf.surfData, jSurf), 0, 'surfData 1:1 byte-exact');
  assert.equal(Buffer.compare(gf.canoData, jCano), 0, 'canoData 1:1 byte-exact');
  assert.equal(Buffer.compare(gf.plantData, jPlant), 0, 'plantData 1:1 byte-exact');
  assert.equal(Buffer.compare(bytes(gf.modelBlk), bytes(jMBlk)), 0, 'modelBlk 1:1 byte-exact');
  assert.equal(Buffer.compare(bytes(gf.modelTop), bytes(jMTop)), 0, 'modelTop 1:1 byte-exact');
  // Verify cross-chunk shadow actually darkened x=15 beside the x=16..18 wall
  const o15 = (6 * gf.S + 15) * 4, shade15 = (gf.surfData[o15 + 2] >> 4) & 3;
  assert.ok(shade15 < 3, `cross-chunk contact shadow captured (shade=${shade15})`);
  console.log(`# grass_scanColumn (16x16 + cross-chunk sun shade): JS ${jsMs.toFixed(3)} ms vs WASM ${wMs.toFixed(3)} ms (${(jsMs / wMs).toFixed(2)}x)`);
});

test('leaffield.js: updateTileMean builds SRGB precomputed tile-mean texture and enables tileMeanOn', () => {
  const W = 32, H = 16; // 2 tiles of 16x16
  const data = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    const o0 = (y * W + x) * 4; data[o0] = 40; data[o0 + 1] = 160; data[o0 + 2] = 60; data[o0 + 3] = 255;
    const o1 = (y * W + x + 16) * 4; data[o1] = 0; data[o1 + 1] = 0; data[o1 + 2] = 0; data[o1 + 3] = 0; // transparent
  }
  const fakeCanvas = { width: W, height: H, getContext: () => ({ getImageData: () => ({ data }) }) };
  const u = {}; for (const k of 'time windStr windDir tintMap skyLight ambient keyDir keyRad torchLight fogColor fogNear fogFar exposure toneInline atlas tileInfo cols rows vibOn shadowK shadowTex shadowSize cmask cshadow cdrift ccover cy stormHere cphase windOff stormBias'.split(' ')) u[k] = { value: null };
  const lf = new LeafField({ world: { chunks: new Map(), uniforms: u, key: (a, b) => a + ',' + b, blockListeners: [], dim: 0 }, scene: { add() {} }, atlasCanvas: fakeCanvas });
  assert.equal(lf.u.tileMeanOn.value, 1, 'tileMean enabled');
  const td = lf.u.tileMean.value.image.data;
  assert.deepEqual([td[0], td[1], td[2], td[3]], [40, 160, 60, 255], 'tile 0 exact opaque mean');
  assert.equal(td[7], 0, 'tile 1 transparent alpha=0');
});

test('metricspost.js: protects core FPS/CPU/GPU/WASM breakdowns when trimming under 16 KB', () => {
  const big = {
    t: 1, ver: 'v0.53.170', fps: 58.2, p50: 16.7, p95: 22.1,
    cpu: { tick: 3.1, render: 4.2 }, renBy: { far: 1.2, comp: 2.1 },
    fldBy: { grass: 0.4, leaf: 0.5 }, entBy: { anim: 0.5, batch: 0.3 }, voxBy: { vol: 0.2 },
    gpuBy: { far: 3.4, scene: 6.1 }, wasm: { core: true, cull: 0.12 },
    gl: { rend: 'Apple M1', apple: true },
    engine: { junk: 'x'.repeat(16000) },
    mboot: { junk: 'y'.repeat(16000) },
  };
  const body = fitMetrics(big);
  assert.ok(body.length <= METRICS_CAP - 512, `trimmed under cap (${body.length})`);
  const parsed = JSON.parse(body);
  assert.ok(parsed.trimmed.includes('engine') && parsed.trimmed.includes('mboot'), 'bulky fields trimmed first');
  for (const k of ['fps', 'p50', 'p95', 'cpu', 'renBy', 'fldBy', 'entBy', 'voxBy', 'gpuBy', 'wasm', 'gl']) {
    assert.ok(parsed[k] !== undefined, `protected key preserved: ${k}`);
  }
});

test('farforest.js: distance-adaptive f=4 LOD (>900 blocks) is 1:1 exact between JS and WASM, and compact() prevents full overflow', () => {
  const VS = 'attribute vec2 fc;\nattribute float born; varying float vBorn;\nvoid main() {\n  vec3 p = position;\n  vec4 mv = viewMatrix * vec4(p, 1.0);\n  gl_Position = projectionMatrix * mv;\n  vBorn = born;\n}';
  const FS = 'void main() {\n  vec4 t = vec4(1.0);\n#ifndef EW_SOLID\n  // The opaque material\n#endif\n  gl_FragColor = t;\n}';

  // 1) Distance f=4 LOD parity: trees near camera stay f=2, trees > 900 blocks switch to f=4
  const inst = new Float32Array([
    100, 70, 100, 0, 1,     // dist ~141 -> f=2
    400, 70, 400, 0, 2,     // dist ~565 -> f=2
    800, 70, 800, 0, 3,     // dist ~1131 > 900 -> f=4!
    1200, 70, 200, 0, 4,    // dist ~1216 > 900 -> f=4!
    1200, 70, 200, 1, 5,    // dist ~1216, slot 1 has only f=2 -> stays f=2
  ]);
  const cam = new THREE.PerspectiveCamera(70, 16 / 9, 0.1, 8000);
  cam.position.set(0, 100, 0); cam.lookAt(800, 70, 500); cam.updateMatrixWorld(); cam.updateProjectionMatrix();
  const makeFF = () => {
    const lod = {
      game: { mobile: false, camera: cam, world: { mats: { opaque: { vertexShader: VS, fragmentShader: FS, uniforms: {}, defines: { EW_SOLID: '' }, side: THREE.FrontSide } } } },
      uniforms: { lodProj: { value: cam.projectionMatrix.clone() }, mask: { value: null }, maskInfo: { value: new THREE.Vector3(-24, -24, 48) } },
      maskData: new Uint8Array(48 * 48 * 2), maskX: -24, maskZ: -24, maskTex: { version: 1 }, surf: { ver: 1 },
      tiles: new Map(), group: new THREE.Group(), farTiles: false, PH: 319, workers: [], epoch: 7,
    };
    const ff = new FarForest(lod);
    ff.slotList.push({ i: 0, key: 'oak:0', f: { 2: { off: 0, quads: 120 }, 4: { off: 480, quads: 28 } } });
    ff.slotList.push({ i: 1, key: 'birch:0', f: { 2: { off: 600, quads: 96 } } });
    return ff;
  };
  const tiles = [{ ready: true, ph: false, x: 0, z: 0, size: 2048, forest: inst, forestF: 2 }];
  const ffJ = makeFF(), ffW = makeFF();
  core.setMode('js'); ffJ.dirty = true; ffJ.fill(tiles);
  core.setMode('wasm'); ffW.dirty = true; ffW.fill(tiles);

  assert.equal(ffW.stats.trees, ffJ.stats.trees, 'trees match');
  assert.equal(ffW.stats.f4Lod, 2, '2 distant trees switched to f=4');
  assert.equal(ffW.stats.f4Lod, ffJ.stats.f4Lod, 'f4Lod count 1:1');
  assert.equal(ffW.stats.tris, ffJ.stats.tris, 'tris 1:1');
  for (let b = 0; b < 19; b++) {
    const mJ = ffJ.meshes[b], mW = ffW.meshes[b];
    const kJ = mJ ? mJ.geometry.instanceCount : 0, kW = mW ? mW.geometry.instanceCount : 0;
    assert.equal(kW, kJ, `bucket ${b} count`);
    if (kJ > 0) {
      assert.deepEqual(mW.geometry.attributes.ti.array.subarray(0, kW * 4), mJ.geometry.attributes.ti.array.subarray(0, kJ * 4), `bucket ${b} ti`);
      assert.deepEqual(mW.geometry.attributes.tm.array.subarray(0, kW * 2), mJ.geometry.attributes.tm.array.subarray(0, kJ * 2), `bucket ${b} tm`);
    }
  }

  // 2) Live-tile compaction/eviction prevents full overflow & preserves live texels bit-exact
  const evictedMsgs = [];
  const lodC = {
    game: { mobile: false, camera: cam, world: { mats: { opaque: { vertexShader: VS, fragmentShader: FS, uniforms: {}, defines: { EW_SOLID: '' }, side: THREE.FrontSide } } } },
    uniforms: { lodProj: { value: cam.projectionMatrix.clone() }, mask: { value: null }, maskInfo: { value: new THREE.Vector3(-24, -24, 48) } },
    tiles: new Map(), group: new THREE.Group(), farTiles: false, PH: 319, epoch: 3,
    workers: [{ postMessage: (msg) => evictedMsgs.push(msg) }],
  };
  const ffC = new FarForest(lodC);
  // Grow to LMAX=8 layers (2,097,152 vertices = 524,288 quads)
  const mkVerts = (quads, tag) => { const v = new Uint32Array(quads * 4 * 4); for (let i = 0; i < v.length; i++) v[i] = (tag * 100000 + i) >>> 0; return v; };
  // Upload 4 dead models (120k quads each = 480k quads) + 1 live model (40k quads) = 520k quads total (nearly full!)
  for (let i = 0; i < 4; i++) {
    const k = 'dead:' + i;
    const s = { i: ffC.slotList.length, key: k, f: {} };
    ffC.slots.set(k, s); ffC.slotList.push(s);
    s.f[2] = ffC.upload({ quads: 120000, v: mkVerts(120000, i + 1) });
  }
  const liveVerts = mkVerts(40000, 99);
  const sLive = { i: ffC.slotList.length, key: 'live:0', f: {} };
  ffC.slots.set('live:0', sLive); ffC.slotList.push(sLive);
  sLive.f[2] = ffC.upload({ quads: 40000, v: liveVerts });
  assert.equal(ffC.layers, 8, 'grown to LMAX=8');
  assert.equal(ffC.stats.full, 0);
  // Register one live tile referencing only slot 4 ('live:0')
  lodC.tiles.set('liveTile', { forest: new Float32Array([10, 70, 10, sLive.i, 0]) });

  // Uploading a new 20k-quad mesh would overflow 524,288 quads without compaction!
  const newVerts = mkVerts(20000, 77);
  const res = ffC.upload({ quads: 20000, v: newVerts });
  assert.ok(res !== null, 'upload succeeded after compaction');
  assert.equal(ffC.stats.full, 0, 'zero full overflows');
  assert.equal(ffC.stats.compacts, 1, 'compacted once');
  assert.equal(ffC.stats.evicted, 4, '4 dead meshes evicted');
  assert.equal(sLive.f[2].off, 0, 'live mesh compacted to off=0');
  assert.equal(res.off, 40000 * 4, 'new mesh placed immediately after live mesh');
  assert.equal(Buffer.compare(bytes(ffC.tex.image.data.subarray(0, 40000 * 16)), bytes(liveVerts)), 0, 'live texels bit-exact after copyWithin');
  assert.equal(Buffer.compare(bytes(ffC.tex.image.data.subarray(res.off * 4, (res.off + 20000 * 4) * 4)), bytes(newVerts)), 0, 'new texels bit-exact');
  assert.equal(evictedMsgs.length, 1, 'worker notified of evicted keys');
  assert.deepEqual(evictedMsgs[0].keys, ['dead:0|2', 'dead:1|2', 'dead:2|2', 'dead:3|2']);
});

test('cull.rs: LOD.runCull is 1:1 bit-exact with JS across 48 patches (backface + frustum + coalescing)', () => {
  const cam = new THREE.PerspectiveCamera(70, 16 / 9, 0.1, 8000);
  cam.position.set(120, 95, -80); cam.lookAt(520, 70, 320); cam.updateMatrixWorld(); cam.updateProjectionMatrix();
  const pv = new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
  const fr = new THREE.Frustum().setFromProjectionMatrix(pv);

  let s = 1337;
  const rnd = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
  const makePatches = () => {
    const patches = new Map();
    for (let p = 0; p < 48; p++) {
      const px = ((p % 8) - 4) * 4, pz = (Math.floor(p / 8) - 3) * 4;
      const arr = new Float64Array(32 * 6);
      let byteOff = 0;
      for (let r = 0; r < 32; r++) {
        const cx = px + (r & 3), cz = pz + ((r >> 2) & 3);
        const cnt = (8 + ((rnd() * 64) | 0)) * 6;
        const d = r % 7;
        const lim = d < 2 ? cx * 16 + 8 : d < 4 ? 70 + (rnd() * 40) : cz * 16 + 8;
        arr.set([cx, cz, byteOff, cnt, d, lim], r * 6);
        byteOff += cnt * 4 + (rnd() < 0.4 ? 0 : 24);
      }
      patches.set('p' + p, {
        meshes: [{ visible: true, userData: { cand: arr }, geometry: { _md: { starts: new Int32Array(32), counts: new Int32Array(32), n: 0 } } }],
      });
    }
    return patches;
  };

  for (const noBackRuns of [false, true]) {
    s = 1337;
    const patchesJ = makePatches();
    s = 1337;
    const patchesW = makePatches();
    const mkLod = (patches) => Object.assign(Object.create(Lod.prototype), {
      noRunCull: false, noBackRuns, frustum: fr, box3: new THREE.Box3(),
      game: { camera: cam }, surf: { patches }, fdraw: null, stats: {},
    });
    const lodJ = mkLod(patchesJ), lodW = mkLod(patchesW);

    core.setMode('js'); lodJ.runCull();
    core.setMode('wasm'); lodW.runCull();

    assert.equal(lodW.stats.runClip, lodJ.stats.runClip, `runClip (noBackRuns=${noBackRuns})`);
    for (const [k, pj] of patchesJ) {
      const mj = pj.meshes[0].geometry._md, mw = patchesW.get(k).meshes[0].geometry._md;
      assert.equal(mw.n, mj.n, `patch ${k} run count`);
      assert.deepEqual(mw.starts.subarray(0, mw.n), mj.starts.subarray(0, mj.n), `patch ${k} starts`);
      assert.deepEqual(mw.counts.subarray(0, mw.n), mj.counts.subarray(0, mj.n), `patch ${k} counts`);
    }
  }
});

test('particles.rs: Particles.update is 1:1 exact with JS across physics, swirl, wind, nearKill, collisions & swap-remove', () => {
  const solidFloor = {
    get: (_x, y) => (y < 60 ? 1 : 0),
    def: (_x, y) => ({ solid: y < 60 }),
  };
  const populate = (p) => {
    let s = 2026;
    const rnd = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
    p.world = solidFloor;
    p.nearKill = { x: 2, y: 65, z: -2 }; p.nearKillD = 2.4;
    p.wind = { x: 0.75, z: -0.45, s: 0.8 };
    for (let i = 0; i < 600; i++) {
      p.emit({
        x: (rnd() - 0.5) * 16, y: 59.5 + rnd() * 10, z: (rnd() - 0.5) * 16,
        vx: (rnd() - 0.5) * 0.2, vy: (rnd() - 0.5) * 0.2, vz: (rnd() - 0.5) * 0.2,
        c: 0xaabbcc, life: 0.03 + rnd() * 0.6, size: 0.06 + rnd() * 0.1,
        grav: i % 3 === 0 ? 0.9 : -0.02, drag: i % 2 === 0 ? 1.2 : 0,
        swirl: i % 5 === 0 ? 0.6 : 0, spin: (rnd() - 0.5) * 4,
        flags: (i % 4 === 0 ? 6 : i % 2 === 0 ? 2 : 0),
        grow: i % 7 === 0, shrink: i % 7 === 1, nofade: i % 11 === 0,
        spr: SPR.SMOKE, frames: i % 4 === 0 ? 3 : 0,
      });
    }
  };
  const pJ = new Particles(new THREE.Scene());
  const pW = new Particles(new THREE.Scene());
  populate(pJ); populate(pW);
  pW.uv.set(pJ.uv); // sync random uv[k+3] seeds

  for (let step = 0; step < 15; step++) {
    core.setMode('js'); pJ.update(0.033);
    core.setMode('wasm'); pW.update(0.033);
    assert.equal(pW.n, pJ.n, `step ${step} live count`);
    for (let i = 0; i < pW.n * 3; i++) {
      assert.ok(Math.abs(pW.pos[i] - pJ.pos[i]) < 1e-5, `step ${step} pos[${i}]: ${pW.pos[i]} vs ${pJ.pos[i]}`);
      assert.ok(Math.abs(pW.vel[i] - pJ.vel[i]) < 1e-5, `step ${step} vel[${i}]: ${pW.vel[i]} vs ${pJ.vel[i]}`);
      assert.ok(Math.abs(pW.misc[i] - pJ.misc[i]) < 1e-5, `step ${step} misc[${i}]: ${pW.misc[i]} vs ${pJ.misc[i]}`);
    }
    assert.deepEqual(pW.uv.subarray(0, pW.n * 4), pJ.uv.subarray(0, pJ.n * 4), `step ${step} uv`);
    assert.deepEqual(pW.flag.subarray(0, pW.n), pJ.flag.subarray(0, pJ.n), `step ${step} flag`);
  }
});
