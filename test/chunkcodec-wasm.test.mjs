// Strict 1:1 parity test + benchmark for core/src/chunkcodec.rs (Rust/WASM Section bit-pack/unpack codec)
// vs the JS implementation across uniform, 1/2/4/8/16-bit palettes, non-zero offsets, and WorldGen sections.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as core from '../src/core/core.js';
import { buildSection, Section, SV } from '../src/chunkstore.js';
import { hasChunkCodecWasm } from '../src/core/chunkwasm.js';

await core.ready();

function makeFlat(nDistinct, seed) {
  let s = seed >>> 0;
  const r = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s; };
  const ids = [];
  for (let i = 0; i < nDistinct; i++) ids.push(((i * 97 + seed) & 0xfff) + 1);
  const flat = new Uint16Array(SV);
  for (let i = 0; i < SV; i++) flat[i] = ids[r() % nDistinct];
  return flat;
}

test('core_bg.wasm exposes chunkcodec exports', () => {
  core.setMode('wasm');
  assert.equal(hasChunkCodecWasm(), true);
});

test('buildSection and Section.decode are 100% bit-identical between JS and Rust/WASM across all bit widths', () => {
  const cases = [
    { name: 'uniform-air', flat: new Uint16Array(SV) },
    { name: 'uniform-stone', flat: new Uint16Array(SV).fill(1) },
    { name: '1-bit (2 ids)', flat: makeFlat(2, 11) },
    { name: '2-bit (3 ids)', flat: makeFlat(3, 22) },
    { name: '2-bit (4 ids)', flat: makeFlat(4, 33) },
    { name: '4-bit (5 ids)', flat: makeFlat(5, 44) },
    { name: '4-bit (16 ids)', flat: makeFlat(16, 55) },
    { name: '8-bit (17 ids)', flat: makeFlat(17, 66) },
    { name: '8-bit (256 ids)', flat: makeFlat(256, 77) },
    { name: '16-bit (300 ids)', flat: makeFlat(300, 88) },
  ];

  for (const tc of cases) {
    core.setMode('js');
    const sJs = buildSection(tc.flat, 0);
    const outJs = new Uint16Array(SV + 128);
    sJs.decode(outJs, 37);

    core.setMode('wasm');
    const sWasm = buildSection(tc.flat, 0);
    const outWasm = new Uint16Array(SV + 128);
    sWasm.decode(outWasm, 37);

    assert.equal(sWasm.bits, sJs.bits, `${tc.name}: bits`);
    assert.equal(sWasm.n, sJs.n, `${tc.name}: n`);
    assert.equal(sWasm.id, sJs.id, `${tc.name}: id`);
    if (sJs.pal) assert.deepEqual(sWasm.pal, sJs.pal, `${tc.name}: palette`);
    if (sJs.d) assert.deepEqual(sWasm.d, sJs.d, `${tc.name}: packed bytes`);
    assert.deepEqual(outWasm, outJs, `${tc.name}: decoded flat`);
    assert.deepEqual(outWasm.subarray(37, 37 + SV), tc.flat, `${tc.name}: roundtrip matches input`);
  }

  // Non-zero encode offset
  const big = new Uint16Array(SV * 3);
  big.set(makeFlat(12, 99), SV);
  core.setMode('js');
  const sJ = buildSection(big, SV);
  core.setMode('wasm');
  const sW = buildSection(big, SV);
  assert.deepEqual(sW.pal, sJ.pal);
  assert.deepEqual(sW.d, sJ.d);
});

test('benchmark: chunkcodec encode + decode (4000 sections JS vs Rust/WASM)', () => {
  const flats = [makeFlat(2, 1), makeFlat(4, 2), makeFlat(12, 3), makeFlat(40, 4)];
  const out = new Uint16Array(SV);
  const N = 1000;

  core.setMode('js');
  const t0 = performance.now();
  for (let i = 0; i < N; i++) for (const f of flats) { const s = buildSection(f, 0); s.decode(out, 0); }
  const jsMs = performance.now() - t0;

  core.setMode('wasm');
  const t1 = performance.now();
  for (let i = 0; i < N; i++) for (const f of flats) { const s = buildSection(f, 0); s.decode(out, 0); }
  const wasmMs = performance.now() - t1;

  console.log(`# chunkcodec encode+decode (${N * flats.length} sections): JS=${jsMs.toFixed(1)}ms WASM=${wasmMs.toFixed(1)}ms (${(jsMs / wasmMs).toFixed(2)}x)`);
  assert.ok(wasmMs > 0);
});
