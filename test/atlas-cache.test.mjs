// Unit & 1:1 parity tests for IndexedDB compiled atlas cache (src/atlas_cache.js + src/textures.js).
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
const O = await import(path.join(root, 'src/orient.js'));
const AC = await import(path.join(root, 'src/atlas_cache.js'));

await core.ready();
T.registerTextureVariants();
O.registerOrientations();

function makeCaptureCanvas() {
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
  return { canvas, getCaptured: () => captured };
}

test('atlasFingerprint is deterministic and reacts to packBaked, overrides, and tile additions', () => {
  const base1 = T.atlasFingerprint(false);
  const base2 = T.atlasFingerprint(false);
  const pack1 = T.atlasFingerprint(true);
  assert.equal(base1, base2, 'fingerprint must be deterministic');
  assert.notEqual(base1, pack1, 'base and pack fingerprints must differ');
  assert.equal(base1.length, 16, '64-bit hex fingerprint');

  // Tile override invalidates fingerprint
  T.setTileOverrides({ stone: new Uint8Array(1024) });
  const ov = T.atlasFingerprint(false);
  T.setTileOverrides({});
  assert.notEqual(ov, base1, 'tile override must invalidate fingerprint');
  assert.equal(T.atlasFingerprint(false), base1, 'clearing override restores fingerprint');
});

test('buildAtlas from cache reproduces identical pixels, ICON_STYLED, SOLID_ONLY, and skips repaintPack when packBaked', async () => {
  const store = new Map();
  AC._setAtlasCacheBackend(store);
  try {
    // 1. Cold build (base atlas)
    const c1 = makeCaptureCanvas();
    const tCold0 = performance.now();
    T.buildAtlas(c1.canvas);
    const coldMs = performance.now() - tCold0;
    const coldPixels = c1.getCaptured();
    const coldIconStyled = new Set(T.ICON_STYLED);
    const coldSolidOnly = new Set(T.alphaSealed());
    assert.equal(c1.canvas.ewFromCache, false);
    assert.ok(coldPixels && coldPixels.length === c1.canvas.width * c1.canvas.height * 4);

    // Save base atlas to cache
    const baseKey = T.atlasFingerprint(false);
    const packKey = T.atlasFingerprint(true);
    const okWrite = await AC.writeAtlasCache({
      key: baseKey,
      width: c1.canvas.width,
      height: c1.canvas.height,
      data: c1.canvas.ewAtlasData,
      packBaked: false,
      asked: c1.canvas.ewPackAsked,
    });
    assert.equal(okWrite, true);

    // 2. Warm load hitting baseKey
    const hitBase = await AC.readBestAtlasCache(packKey, baseKey);
    assert.ok(hitBase, 'must hit baseKey');
    assert.equal(hitBase.packBaked, false);

    const c2 = makeCaptureCanvas();
    const tHit0 = performance.now();
    T.buildAtlas(c2.canvas, hitBase);
    const hitMs = performance.now() - tHit0;
    const hitPixels = c2.getCaptured();
    assert.equal(c2.canvas.ewFromCache, true);
    assert.equal(c2.canvas.ewPackBaked, false);
    assert.deepEqual(hitPixels, coldPixels, 'cached base atlas must be bit-identical');
    assert.deepEqual(new Set(T.ICON_STYLED), coldIconStyled, 'ICON_STYLED must match');
    assert.deepEqual(new Set(T.alphaSealed()), coldSolidOnly, 'SOLID_ONLY must match');

    // 3. Load texture pack, repaintPack in place, verify packKey stays identical before/after loadTexturePack
    await T.loadTexturePack();
    const packKeyAfter = T.atlasFingerprint(true);
    assert.equal(packKeyAfter, packKey, 'packKey must match before and after loadTexturePack()');
    const repainted = T.repaintPack(c2.canvas);
    assert.ok(repainted > 0, 'repaintPack must redraw pack tiles on base-cached canvas');
    assert.equal(c2.canvas.ewPackBaked, true);

    // Save pack-baked atlas
    await AC.writeAtlasCache({
      key: packKey,
      width: c2.canvas.width,
      height: c2.canvas.height,
      data: c2.canvas.ewAtlasData,
      packBaked: true,
      asked: null,
    });

    // 4. Subsequent reload prefers packKey over baseKey and skips repaintPack
    const hitPack = await AC.readBestAtlasCache(packKey, baseKey);
    assert.ok(hitPack, 'must hit packKey');
    assert.equal(hitPack.packBaked, true);
    const c3 = makeCaptureCanvas();
    T.buildAtlas(c3.canvas, hitPack);
    assert.equal(c3.canvas.ewFromCache, true);
    assert.equal(c3.canvas.ewPackBaked, true);
    assert.equal(T.repaintPack(c3.canvas), 0, 'pack-baked cached canvas needs 0 repaints');
    assert.deepEqual(c3.getCaptured(), c2.canvas.ewAtlasData, 'pack-baked cache must be bit-identical');

    console.log(`# atlas-cache: cold=${coldMs.toFixed(1)}ms, cacheHit=${hitMs.toFixed(1)}ms (${(coldMs / Math.max(0.1, hitMs)).toFixed(1)}x faster), repainted=${repainted}`);
  } finally {
    AC._setAtlasCacheBackend(null);
  }
});
