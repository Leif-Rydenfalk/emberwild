// Strict 1:1 parity test + benchmark for core/src/texgen.rs (Rust/WASM procedural texture synthesis)
// vs the JS implementation across all ~3,437 atlas tiles and texture pack tiles.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { installStubs, mapThree } from './smoke.mjs';

installStubs();
mapThree();

const root = path.resolve(new URL('..', import.meta.url).pathname);
const mainSrc = fs.readFileSync(path.join(root, 'src/main.js'), 'utf8');
const specs = [...mainSrc.matchAll(/^import\s+(?:[^'";]*?\s+from\s+)?['"]([^'"]+)['"]/gm)].map(m => m[1]).filter(s => s.startsWith('.'));
for (const s of specs) await import(path.join(root, 'src', s));

const core = await import(path.join(root, 'src/core/core.js'));
const B = await import(path.join(root, 'src/blocks.js'));
const T = await import(path.join(root, 'src/textures.js'));
const R = await import(path.join(root, 'src/recipes.js'));
const O = await import(path.join(root, 'src/orient.js'));
const N = await import(path.join(root, 'src/names.js'));

N.applyNames();
R.registerLogSmelting();
R.finalizeRecipes(true);
T.registerTextureVariants();
O.registerOrientations();

function captureAtlas(mode) {
  core.setMode(mode);
  let captured = null;
  const canvas = document.createElement('canvas');
  const orig = canvas.getContext('2d');
  canvas.getContext = () => new Proxy(orig, {
    get(t, k) {
      if (k === 'putImageData') return (img, x, y) => {
        if (x === 0 && y === 0 && img.width === canvas.width) captured = img.data.slice();
      };
      return t[k];
    }
  });
  const t0 = performance.now();
  T.buildAtlas(canvas);
  const ms = performance.now() - t0;
  return { data: captured, ms, width: canvas.width, height: canvas.height };
}

test('core_bg.wasm loads with texgen exports and memoizes compileModule()', async () => {
  const m1 = core.compileModule();
  const m2 = core.compileModule();
  assert.strictEqual(m1, m2, 'compileModule() must be memoized');
  const ok = await core.ready();
  assert.equal(ok, true, 'core_bg.wasm must load');
  const X = core.rawExports();
  assert.equal(typeof X.tex_rugged_masonry, 'function');
  assert.equal(typeof X.tex_calm, 'function');
  assert.equal(typeof X.tex_bark_raw, 'function');
  assert.equal(typeof X.tex_leaf_kit, 'function');
});

test('buildAtlas WASM matches JS 1:1 across all registered tiles (max <=1 LSB)', () => {
  const jsCold = captureAtlas('js');
  const wasmCold = captureAtlas('wasm');
  const jsWarm = captureAtlas('js');
  const wasmWarm = captureAtlas('wasm');

  assert.ok(jsWarm.data && wasmWarm.data, 'both atlases must be captured');
  assert.equal(jsWarm.data.length, wasmWarm.data.length, 'atlas byte length must match');

  const COLS = T.COLS, TILE = T.TILE, stride = jsWarm.width * 4;
  let exactTiles = 0, nearTiles = 0, badTiles = 0, maxChanDiff = 0;
  const samples = [];
  for (let k = 0; k < B.TEX.names.length; k++) {
    const bx = (k % COLS) * TILE * 4, by = Math.floor(k / COLS) * TILE;
    let tileMax = 0, diffPx = 0;
    for (let y = 0; y < TILE; y++) {
      const row = (by + y) * stride + bx;
      for (let x = 0; x < TILE * 4; x++) {
        const d = Math.abs(jsWarm.data[row + x] - wasmWarm.data[row + x]);
        if (d > 0) { diffPx++; if (d > tileMax) tileMax = d; }
      }
    }
    if (tileMax > maxChanDiff) maxChanDiff = tileMax;
    if (tileMax === 0) exactTiles++;
    else if (tileMax <= 1) nearTiles++;
    else {
      badTiles++;
      if (samples.length < 15) samples.push({ name: B.TEX.names[k], max: tileMax, diffChans: diffPx });
    }
  }
  console.log(`# texgen-wasm (${B.TEX.names.length} tiles): exact=${exactTiles}, <=1LSB=${nearTiles}, >1LSB=${badTiles}, maxDiff=${maxChanDiff}`);
  console.log(`# buildAtlas JS cold=${jsCold.ms.toFixed(1)}ms warm=${jsWarm.ms.toFixed(1)}ms | WASM cold=${wasmCold.ms.toFixed(1)}ms warm=${wasmWarm.ms.toFixed(1)}ms (${(jsWarm.ms / wasmWarm.ms).toFixed(2)}x)`);
  assert.equal(badTiles, 0, `expected 0 tiles with >1 LSB diff, got ${badTiles}: ${JSON.stringify(samples)}`);
});

test('buildAtlas WASM + texture pack tiles match JS 1:1 (max <=1 LSB)', async () => {
  await T.loadTexturePack();
  const jsPack = captureAtlas('js');
  const wasmPack = captureAtlas('wasm');
  const COLS = T.COLS, TILE = T.TILE, stride = jsPack.width * 4;
  let packBad = 0, packMax = 0;
  const packSamples = [];
  for (let k = 0; k < B.TEX.names.length; k++) {
    const bx = (k % COLS) * TILE * 4, by = Math.floor(k / COLS) * TILE;
    let tileMax = 0;
    for (let y = 0; y < TILE; y++) {
      const row = (by + y) * stride + bx;
      for (let x = 0; x < TILE * 4; x++) {
        const d = Math.abs(jsPack.data[row + x] - wasmPack.data[row + x]);
        if (d > tileMax) tileMax = d;
      }
    }
    if (tileMax > packMax) packMax = tileMax;
    if (tileMax > 1) { packBad++; if (packSamples.length < 10) packSamples.push({ name: B.TEX.names[k], max: tileMax }); }
  }
  console.log(`# texgen-wasm + pack: bad(>1LSB)=${packBad}, maxDiff=${packMax}, js=${jsPack.ms.toFixed(1)}ms, wasm=${wasmPack.ms.toFixed(1)}ms (${(jsPack.ms / wasmPack.ms).toFixed(2)}x)`);
  assert.equal(packBad, 0, `expected 0 pack tiles with >1 LSB diff, got ${packBad}: ${JSON.stringify(packSamples)}`);
});
