// Far forest (src/lod/forestgen.js, flora/place.js treesFar, src/lod/farforest.js): a far tree stands where the chunk's
// own tree will (same placement decisions as treesIn), on the ground the far tile draws, never on water; a tile's trees
// are a flat array (no per-tree objects); tile generation stays cheap enough for the LOD worker.
import test from 'node:test';
import assert from 'node:assert/strict';
import { WorldGen } from '../src/worldgen.js';
import { N, T, sampler, sampleTile } from '../src/lodworker.js';
import { forestBlock, tileGround, FOREST_STRIDE } from '../src/lod/forestgen.js';

const gen = new WorldGen(7), [sx, sz] = gen._spawnXZ();

test('treesFar (exact columns) places the same trees as treesIn', () => {
  let same = 0, total = 0, real0 = 0;
  for (const [ox, oz] of [[1000, 0], [1500, 1500]]) {
    const x0 = sx + ox, z0 = sz + oz, S = 128;
    const far = gen.flora.treesFar(gen, x0, z0, x0 + S, z0 + S), real = gen.flora.treesIn(gen, x0, z0, x0 + S, z0 + S, false);
    const at = new Set(real.map(t => t.x + ',' + t.z));
    for (let i = 0; i < far.length; i += 8) { total++; if (at.has(far[i] + ',' + far[i + 2])) same++; }
    real0 += real.length;
  }
  assert.ok(total > 20, 'some trees in the test regions');
  assert.equal(same, total, `${same} of ${total} far trees stand on a real tree`);
  assert.ok(same >= real0 * 0.85, `${same} of ${real0} real trees have a far tree (thin biome strips between the 16-block lattice points can miss)`);
});

test('forestBlock: trees on the far tile ground, flat array, fast enough', () => {
  const S = 512, s = S / N, x0 = Math.floor((sx + 1500) / S) * S, z0 = Math.floor((sz + 2000) / S) * S;
  const tile = sampleTile(sampler(gen, 0), x0, z0, S, true, null), g = tileGround(tile.data, T, x0, z0, s, true);
  forestBlock(gen, x0, z0, 64, g, s * 2);   // warm the model pool
  const t0 = performance.now(); let n = 0, wet = 0;
  for (let bz = 0; bz < S; bz += 64) for (let bx = 0; bx < S; bx += 64) {
    const r = forestBlock(gen, x0 + bx, z0 + bz, 64, g, s * 2); if (!r) continue;
    assert.ok(r instanceof Float32Array && r.length % FOREST_STRIDE === 0);
    for (let i = 0; i < r.length; i += FOREST_STRIDE) {
      n++;
      assert.ok(r[i] >= x0 + bx && r[i] < x0 + bx + 64 && r[i + 2] >= z0 + bz && r[i + 2] < z0 + bz + 64, 'inside its block');
      const y = g(r[i], r[i + 2]); if (!(y === y)) wet++;
      else assert.ok(Math.abs(r[i + 1] - y) < 1e-3, 'stands on the tile ground');
      assert.ok(r[i + 3] >= 2 && r[i + 3] < 80 && Math.abs(r[i + 4]) >= 1, 'a real height and reach');
    }
  }
  const ms = performance.now() - t0;
  assert.equal(wet, 0, 'no tree on water');
  assert.ok(n > 100, `a forest (${n} trees)`);
  assert.ok(ms < 4000, `512-block tile in ${ms.toFixed(0)} ms`);
});
