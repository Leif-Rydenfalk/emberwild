// GPU leaf field (src/leaffield.js): the tiers, the per-chunk leaf block records, the bands and the chunk coverage map.
import { test } from 'node:test';
import assert from 'node:assert/strict';
const { LeafField, LEAF_TIERS, STRIDE, COV, CONIFER } = await import('../src/leaffield.js');
const { BY_NAME, BLOCKS } = await import('../src/blocks.js');

test('tiers: densities fall with distance, the near band holds the feet density, the far band the density past 16 blocks', () => {
  for (const name of ['full', 'some']) {
    const T = LEAF_TIERS[name];
    assert.ok(T.N[0] >= T.N[1] && T.N[1] >= T.N[2]);
    assert.equal(T.near, T.N[0]); assert.ok(T.far >= T.N[1], 'a far-band block is >= 16 blocks away: its density fits');
    assert.ok(T.knees[1] <= 16 && T.knees[0] < T.knees[1] && T.R > T.knees[1]);
    assert.ok(Math.ceil((T.R + 15) / 16) * 2 + 1 <= COV, 'the coverage map holds the range');
  }
  assert.ok(LEAF_TIERS.some.R < LEAF_TIERS.full.R && LEAF_TIERS.some.near < LEAF_TIERS.full.near, 'phones: fewer leaves');
  assert.equal(LEAF_TIERS.off, null);
  assert.ok(CONIFER.test('pine_leaves') && !CONIFER.test('oak_leaves'));
});

test('chunk scan: one record per leaf block (open faces, light, leaves above, conifer flag); edits rescan the same frame', async () => {
  const { Section } = await import('../src/chunkstore.js');
  const O = BY_NAME.oak_leaves, P = BY_NAME.pine_leaves, L = BY_NAME.oak_log ?? BY_NAME.log;
  const secs = new Map(); const sec = (cy) => { if (!secs.has(cy)) secs.set(cy, new Section(0)); return secs.get(cy); };
  const put = (x, y, z, id) => sec(y >> 4).set((x & 15) + ((z & 15) << 4) + ((y & 15) << 8), id);
  // a 3x3x2 oak crown at (4..6, 104..105, 4..6) on a log at (5, 100..103, 5); a pine leaf alone at (10, 110, 10)
  for (let y = 100; y <= 103; y++) put(5, y, 5, L);
  for (let y = 104; y <= 105; y++) for (let z = 4; z <= 6; z++) for (let x = 4; x <= 6; x++) put(x, y, z, O);
  put(10, 110, 10, P);
  const chunk = { secs, light: new Map([[6, 0xF0]]) };
  const chunks = new Map([['0,0', chunk]]);
  const u = {}; for (const k of 'time windStr windDir tintMap skyLight ambient keyDir keyRad torchLight fogColor fogNear fogFar exposure toneInline atlas tileInfo cols rows'.split(' ')) u[k] = { value: null };
  const world = { chunks, uniforms: u, key: (cx, cz) => cx + ',' + cz, blockListeners: [], dim: 0,
    get(x, y, z) { const c = chunks.get((x >> 4) + ',' + (z >> 4)); if (!c) return 0; const s = c.secs.get(y >> 4); return s ? s.get((x & 15) + ((z & 15) << 4) + ((y & 15) << 8)) : 0; },
    _light() { return 0xF0; },
    set(x, y, z, id) { put(x, y, z, id); for (const f of this.blockListeners) f(x, y, z); } };
  const camera = { position: { x: 8, y: 104, z: 8 }, fov: 70 };
  const game = { world, scene: { add() {} }, grass: null, mobile: false, playing: true, camera, player: {}, renderer: null };
  const lf = new LeafField(game); lf.setTier('full');
  const R = lf.scanChunk(0, 0, 104);
  assert.equal(R.n, 19);
  const rec = (x, y, z) => { for (let i = 0; i < R.n; i++) { const o = i * STRIDE; if (R.data[o] === x && R.data[o + 1] === y && R.data[o + 2] === z) return Array.from(R.data.subarray(o, o + STRIDE)); } return null; };
  const centreTop = rec(5, 105, 5), centreBot = rec(5, 104, 5), corner = rec(4, 105, 4), pine = rec(10, 110, 10);
  assert.equal(centreTop[3], BLOCKS[O].tiles.side, 'the species tile');
  assert.equal(centreTop[5], 4, 'crown top centre: only +y open');
  assert.equal(centreBot[5], 0, 'over the log, under leaves, leaves around: closed (a third of the leaves, dark)');
  assert.equal(centreBot[6], 1, 'one leaf block above');
  assert.equal(corner[5], 2 | 4 | 32, 'a top corner: -x, +y, -z open');
  assert.equal(pine[5], 63); assert.equal(pine[7], 1, 'conifer flag'); assert.equal(centreTop[7], 0);
  assert.equal(centreTop[4], 0xF0, 'light from the open neighbour');
  // the field: scan via update, both bands assembled, coverage set; a broken leaf is gone the same frame
  lf.update(0.016); lf.update(0.2);
  assert.equal(lf.stats.blocks, 19); assert.equal(lf.bands[0].n, 19, 'the camera chunk is in the near band');
  assert.equal(lf.bands[0].mesh.geometry.instanceCount, 19 * LEAF_TIERS.full.near);
  assert.equal(lf.covData[0], 255, 'chunk 0,0 covered'); assert.equal(u.leafFR.value, 32);
  world.set(10, 110, 10, 0); lf.update(0.016);
  assert.equal(lf.stats.blocks, 18, 'the broken leaf left at once');
  lf.setTier('off'); lf.update(0.016); assert.equal(u.leafFR.value, 0); assert.equal(lf.bands[0].mesh.visible, false);
});
