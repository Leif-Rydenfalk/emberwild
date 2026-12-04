#!/usr/bin/env node
// Fast deterministic Rust/WASM vs JS hot-path benchmark & 1:1 parity gate for macfps kernels.
// Usage: node tools/perfbench.mjs
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three.module.js';
import * as core from '../src/core/core.js';
import { BY_NAME } from '../src/blocks.js';
import { Section } from '../src/chunkstore.js';
import { FarForest } from '../src/lod/farforest.js';
import { GrassField } from '../src/grassfield.js';
import { LeafField } from '../src/leaffield.js';
import { VoxelVolume } from '../src/render/vibrant/voxels.js';
import { Particles, SPR } from '../src/particles.js';

const ok = await core.ready();
assert.ok(ok, 'core_bg.wasm must load');

const fmt = (ms) => ms.toFixed(3).padStart(7);
const row = (name, jsMs, wMs, extra = '') => {
  const sp = wMs > 0 ? (jsMs / wMs).toFixed(2) + 'x' : 'inf';
  console.log(`${name.padEnd(28)} JS ${fmt(jsMs)} ms | WASM ${fmt(wMs)} ms | ${sp.padStart(6)} ${extra}`);
};

// 1. FarForest frustum + mask culling + f=4 distance LOD (40,000 trees)
{
  const VS = 'attribute vec2 fc;\nattribute float born; varying float vBorn;\nvoid main() {\n  vec3 p = position;\n  vec4 mv = viewMatrix * vec4(p, 1.0);\n  gl_Position = projectionMatrix * mv;\n  vBorn = born;\n}';
  const FS = 'void main() {\n  vec4 t = vec4(1.0);\n#ifndef EW_SOLID\n  // The opaque material\n#endif\n  gl_FragColor = t;\n}';
  const N = 40000, inst = new Float32Array(N * 5);
  let s = 42;
  const rnd = () => { s = (Math.imul(s, 1103515245) + 12345) >>> 0; return s / 4294967296; };
  for (let i = 0; i < N; i++) {
    inst[i * 5] = (rnd() - 0.5) * 4096;
    inst[i * 5 + 1] = 64 + rnd() * 40;
    inst[i * 5 + 2] = (rnd() - 0.5) * 4096;
    inst[i * 5 + 3] = i % 12;
    inst[i * 5 + 4] = i & 7;
  }
  const maskData = new Uint8Array(48 * 48 * 2);
  for (let z = 18; z < 30; z++) for (let x = 18; x < 30; x++) maskData[(z * 48 + x) * 2] = 255;
  const cam = new THREE.PerspectiveCamera(70, 16 / 9, 0.1, 8000);
  cam.position.set(0, 100, 0); cam.lookAt(500, 80, 500); cam.updateMatrixWorld(); cam.updateProjectionMatrix();
  const makeFF = () => {
    const lod = {
      game: { mobile: false, camera: cam, world: { mats: { opaque: { vertexShader: VS, fragmentShader: FS, uniforms: {}, defines: { EW_SOLID: '' }, side: THREE.FrontSide } } } },
      uniforms: { lodProj: { value: cam.projectionMatrix.clone() }, mask: { value: null }, maskInfo: { value: new THREE.Vector3(-24, -24, 48) } },
      maskData, maskX: -24, maskZ: -24, maskTex: { version: 1 }, surf: { ver: 1 },
      tiles: new Map(), group: new THREE.Group(), farTiles: false, PH: 319,
    };
    const ff = new FarForest(lod);
    for (let m = 0; m < 12; m++) {
      ff.slotList.push({ i: m, key: 'k' + m, f: { 2: { off: m * 400, quads: 40 + (m % 5) * 32 }, 4: { off: 6000 + m * 120, quads: 12 + (m % 5) * 8 } } });
    }
    return ff;
  };
  const tiles = [{ ready: true, ph: false, x: -2048, z: -2048, size: 4096, forest: inst, forestF: 2 }];
  const ffJ = makeFF(), ffW = makeFF();
  core.setMode('js');
  for (let r = 0; r < 5; r++) { ffJ.dirty = true; ffJ.fill(tiles); }
  let t0 = performance.now();
  for (let r = 0; r < 20; r++) { ffJ.dirty = true; ffJ.fill(tiles); }
  const jsMs = (performance.now() - t0) / 20;

  core.setMode('wasm');
  for (let r = 0; r < 5; r++) { ffW.dirty = true; ffW.fill(tiles); }
  t0 = performance.now();
  for (let r = 0; r < 20; r++) { ffW.dirty = true; ffW.fill(tiles); }
  const wMs = (performance.now() - t0) / 20;
  assert.equal(ffW.stats.trees, ffJ.stats.trees);
  assert.equal(ffW.stats.tris, ffJ.stats.tris);
  assert.equal(ffW.stats.f4Lod, ffJ.stats.f4Lod);
  row('forest_cull (40k + f4LOD)', jsMs, wMs, `kept=${ffW.stats.trees} f4=${ffW.stats.f4Lod}`);
}

// 2. LOD.runCull (48 patches x 32 runs = 1,536 runs)
{
  const cam = new THREE.PerspectiveCamera(70, 16 / 9, 0.1, 8000);
  cam.position.set(120, 95, -80); cam.lookAt(520, 70, 320); cam.updateMatrixWorld(); cam.updateProjectionMatrix();
  const pv = new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
  const fr = new THREE.Frustum().setFromProjectionMatrix(pv);
  const pl = new Float64Array(24);
  for (let i = 0; i < 6; i++) { const p = fr.planes[i]; pl.set([p.normal.x, p.normal.y, p.normal.z, p.constant], i * 4); }
  const cands = [];
  let s = 1337;
  const rnd = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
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
    cands.push(arr);
  }
  const B = new THREE.Box3(), memo = new Map(), E = [cam.position.x, cam.position.y, cam.position.z];
  const startsJ = new Int32Array(64), countsJ = new Int32Array(64);
  const runJs = () => {
    memo.clear(); let kept = 0, all = 0, outN = 0;
    for (const C of cands) {
      let n = 0, last = -1;
      for (let i = 0; i < C.length; i += 6) {
        const cx = C[i], cz = C[i + 1], k = cx * 131072 + cz;
        all += C[i + 3];
        const d = C[i + 4];
        if (d < 6) { const e = E[d >> 1], lim = C[i + 5]; if ((d & 1) ? e > lim + 0.25 : e < lim - 0.25) continue; }
        let v = memo.get(k);
        if (v === undefined) { B.min.set(cx * 16, -64, cz * 16); B.max.set(cx * 16 + 16, 448, cz * 16 + 16); v = fr.intersectsBox(B); memo.set(k, v); }
        if (!v) continue;
        kept += C[i + 3];
        const st = C[i + 2], c = C[i + 3];
        if (n && st === last) countsJ[n - 1] += c; else { startsJ[n] = st; countsJ[n] = c; n++; }
        last = st + c * 4;
      }
      outN += n;
    }
    return { all, kept, outN };
  };
  const runWasm = () => {
    core.runCullBegin(pl, E[0], E[1], E[2], true);
    let outN = 0;
    for (const C of cands) outN += core.runCullMesh(C).n;
    const st = core.runCullStats();
    return { all: st.all, kept: st.kept, outN };
  };
  core.setMode('wasm');
  runJs(); runWasm();
  let t0 = performance.now(), rJ;
  for (let i = 0; i < 50; i++) rJ = runJs();
  const jsMs = (performance.now() - t0) / 50;
  t0 = performance.now(); let rW;
  for (let i = 0; i < 50; i++) rW = runWasm();
  const wMs = (performance.now() - t0) / 50;
  assert.deepEqual(rW, rJ);
  row('lod_runCull (48x32 runs)', jsMs, wMs, `runs=${rW.outN}`);
}

// 3. Particles.update (2,000 active particles)
{
  const makeP = () => {
    const sc = new THREE.Scene(), p = new Particles(sc);
    let s = 99;
    const rnd = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
    p.nearKill = { x: 10, y: 65, z: 10 }; p.nearKillD = 2.4; p.wind = { x: 0.8, z: 0.6, s: 0.7 };
    for (let i = 0; i < 2000; i++) {
      p.emit({
        x: (rnd() - 0.5) * 40, y: 60 + rnd() * 20, z: (rnd() - 0.5) * 40,
        vx: (rnd() - 0.5) * 0.1, vy: (rnd() - 0.5) * 0.1, vz: (rnd() - 0.5) * 0.1,
        c: 0x88cc44, life: 0.05 + rnd() * 2.0, size: 0.08, grav: rnd() < 0.2 ? 0.9 : 0.1,
        drag: rnd() * 1.5, swirl: rnd() < 0.3 ? 0.5 : 0, spin: (rnd() - 0.5) * 2,
        flags: (i & 3) === 0 ? 6 : (i & 1) ? 2 : 0, grow: (i & 7) === 0, shrink: (i & 7) === 1,
        spr: SPR.SMOKE, frames: 3,
      });
    }
    return p;
  };
  const pJ = makeP(), pW = makeP();
  // Match random uv[k+3] exactly
  pW.uv.set(pJ.uv);
  core.setMode('js');
  let t0 = performance.now();
  for (let k = 0; k < 20; k++) pJ.update(0.016);
  const jsMs = (performance.now() - t0) / 20;

  core.setMode('wasm');
  t0 = performance.now();
  for (let k = 0; k < 20; k++) pW.update(0.016);
  const wMs = (performance.now() - t0) / 20;
  assert.equal(pW.n, pJ.n);
  row('particles_step (2k parts)', jsMs, wMs, `live=${pW.n}`);
}

// 4. VoxelVolume.fill (16^3 section)
{
  const sec = new Section();
  const stone = BY_NAME.stone.id, grass = BY_NAME.grass.id, torch = BY_NAME.torch.id;
  for (let i = 0; i < 4096; i++) sec.set(i, i % 97 === 0 ? torch : i % 3 === 0 ? grass : stone);
  const vv = new VoxelVolume({ world: {} });
  core.setMode('js');
  vv.fill(sec, true);
  let t0 = performance.now();
  for (let i = 0; i < 100; i++) vv.fill(sec, true);
  const jsMs = (performance.now() - t0) / 100;
  const refB = vv.buf.slice();

  core.setMode('wasm');
  vv.fill(sec, true);
  t0 = performance.now();
  for (let i = 0; i < 100; i++) vv.fill(sec, true);
  const wMs = (performance.now() - t0) / 100;
  assert.deepEqual(vv.buf, refB);
  row('vox_fill (16^3 + emi)', jsMs, wMs);
}

console.log('PERFBENCH OK');
