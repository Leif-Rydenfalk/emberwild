// near 3D flowers use the species of the tile's variants: shape and colour tile differ per cell
import test from 'node:test';
import assert from 'node:assert';
import { installStubs, mapThree } from './smoke.mjs';
installStubs(); mapThree();
const { TEX } = await import('../src/blocks.js');
const { FLOWER_KINDS, variantsOf, registerTextureVariants } = await import('../src/textures.js');
const { flowerPick } = await import('../src/plantmodels.js');
registerTextureVariants();

test('flowerPick gives >=3 head shapes and distinct tiles per flower; other plants are untouched', () => {
  for (const name of Object.keys(FLOWER_KINDS)) {
    const t = TEX.index[name]; assert.ok(t != null, name);
    assert.ok(variantsOf(t).length >= 4, name + ' has variants');
    const shapes = new Set(), tiles = new Set();
    for (let s = 0; s < 200; s++) { const p = flowerPick(t, s * 977 * 128); shapes.add(p.shape); tiles.add(p.tile); }
    assert.ok(shapes.size >= 3, name + ' shapes ' + [...shapes]);
    assert.ok(tiles.size >= 4, name + ' tiles ' + tiles.size);
  }
  assert.strictEqual(flowerPick(TEX.index.stone, 5), null);
});

test('no flower repeats a species', () => {
  for (const [n, k] of Object.entries(FLOWER_KINDS)) assert.strictEqual(new Set(k).size, k.length, n);
});
