// Generator identity gate (the shared world is never regenerated: saved chunks sit beside new ones, so any block
// difference is a seam). Sections from the plain JS generator and from the Rust/WASM kernels (src/terrain/gencore.js,
// core/src/gen_*.rs, on with ?gencore=1) must hash the same, and both must equal the golden hashes recorded from the
// live generator (v0.53.37, 2026-11-29: test/fixtures/gen-golden.json): 3 seeds, the spawn column and its neighbour,
// every section from the top down to y -48 (surface, flora, roads, structures, ores, caves, aquifers, the deep).
// Regenerate the fixture only for a deliberate new world version (GEN_VERSION bump), never to make this pass.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
globalThis.EW_GEN_WASM = true;
const GW = await import('../src/core/genwasm.js');
await import('../src/blocks.js'); await import('../src/gameplay_blocks.js');
const { WorldGen } = await import('../src/worldgen.js');
const wasmOk = await GW.genLoad();
const GOLD = JSON.parse(readFileSync(new URL('./fixtures/gen-golden.json', import.meta.url)));
const fnv = (s) => { if (!s) return 0; if (s.uniform !== undefined) return 'u' + s.uniform; let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) { h ^= s[i] & 255; h = Math.imul(h, 0x01000193); h ^= s[i] >>> 8; h = Math.imul(h, 0x01000193); } return (h >>> 0).toString(16); };
// the fixture's own order: per seed a fresh generator, columns in order of first appearance, sections top -> down
const plan = new Map();
for (const k of Object.keys(GOLD)) { const [seed, rest] = k.split(':'), [cx, cy, cz] = rest.split(',').map(Number); if (!plan.has(seed)) plan.set(seed, []); plan.get(seed).push([cx, cy, cz, k]); }
function run(seed, js) {
  const g = new WorldGen(+seed); if (js) g._genCore = false;
  const out = {};
  for (const [cx, cy, cz, k] of plan.get(seed)) out[k] = fnv(g.generateSection(0, cx, cy, cz));
  return out;
}
test('gen_bg.wasm loads (src/core/pkg/gen_bg.wasm)', () => { assert.ok(wasmOk, JSON.stringify(GW.genStats)); });
for (const seed of plan.keys()) {
  test(`seed ${seed}: JS generator = golden, WASM kernels = golden (${plan.get(seed).length} sections)`, () => {
    const js = run(seed, true);
    const jsDiff = Object.keys(js).filter(k => js[k] !== GOLD[k]);
    assert.deepEqual(jsDiff, [], 'JS path differs from the live generator');
    if (!wasmOk) return;
    const w = run(seed, false);
    const wDiff = Object.keys(w).filter(k => w[k] !== GOLD[k]);
    assert.deepEqual(wDiff, [], 'WASM path differs from the live generator');
  });
}
