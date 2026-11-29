// GPU leaf field (src/leaffield.js): the tiers, the per-chunk leaf block records (open faces, light, branches), the bands,
// the chunk coverage map, and the one-renderer-per-spot rule for leaves and swaying plants (leaf field / plant layer /
// grass.js blades / chunk mesh: exactly one draws each).
import { test } from 'node:test';
import assert from 'node:assert/strict';
const { LeafField, LEAF_TIERS, STRIDE, COV, CONIFER, NB } = await import('../src/leaffield.js');
const { BY_NAME, BLOCKS } = await import('../src/blocks.js');

test('tiers: densities fall with distance, each band holds the core + the density at its nearest distance, phones fewer', () => {
  for (const name of ['full', 'some']) {
    const T = LEAF_TIERS[name];
    assert.equal(T.N.length, 4); for (let i = 1; i < 4; i++) assert.ok(T.N[i] <= T.N[i - 1]);
    assert.equal(T.bands.length, NB);
    // band i starts at chunk distance bands[i-1][0] + 1, i.e. at least 16 * bands[i-1][0] blocks away
    const dens = (d) => d < T.knees[0] ? T.N[0] : d < T.knees[1] ? T.N[0] + (T.N[1] - T.N[0]) * (d - T.knees[0]) / (T.knees[1] - T.knees[0]) : d < T.R ? T.N[1] + (T.N[2] - T.N[1]) * (d - T.knees[1]) / (T.R - T.knees[1]) : T.N[2] + (T.N[3] - T.N[2]) * Math.min(1, (d - T.R) / T.R);
    assert.equal(T.bands[0][1], T.N[0] + 1, 'the core + the leaves at the feet');
    for (let i = 1; i < NB; i++) assert.ok(T.bands[i][1] >= 1 + dens(16 * T.bands[i - 1][0]) - 1e-9, `${name} band ${i} fits its density`);
  }
  assert.ok(COV >= 2 * 40 + 1, 'the coverage map holds a 40-chunk view radius');
  assert.ok(LEAF_TIERS.some.maxBlocks < LEAF_TIERS.full.maxBlocks && LEAF_TIERS.some.N[0] < LEAF_TIERS.full.N[0], 'phones: fewer leaves');
  assert.equal(LEAF_TIERS.off, null);
  assert.ok(CONIFER.test('pine_leaves') && !CONIFER.test('oak_leaves'));
});

async function fixture() {
  const { Section } = await import('../src/chunkstore.js');
  const O = BY_NAME.oak_leaves, P = BY_NAME.pine_leaves, L = BY_NAME.oak_log, G = BY_NAME.grass, TG = BY_NAME.tall_grass;
  const secs = new Map(); const sec = (cy) => { if (!secs.has(cy)) secs.set(cy, new Section(0)); return secs.get(cy); };
  const put = (x, y, z, id) => sec(y >> 4).set((x & 15) + ((z & 15) << 4) + ((y & 15) << 8), id);
  // ground: grass at y 99; an oak: log (5, 100..104, 5), a 3x3x2 crown at (4..6, 104..105, 4..6) minus the log cell, a
  // leaf arm reaching out to (8..9, 104, 5); a pine leaf alone at (12, 110, 12); tall grass at (2, 100, 12)
  for (let z = 0; z < 16; z++) for (let x = 0; x < 16; x++) put(x, 99, z, G);
  for (let y = 104; y <= 105; y++) for (let z = 4; z <= 6; z++) for (let x = 4; x <= 6; x++) put(x, y, z, O);
  for (let y = 100; y <= 104; y++) put(5, y, 5, L);
  put(7, 104, 5, O); put(8, 104, 5, O); put(9, 104, 5, O);
  put(12, 110, 12, P); put(2, 100, 12, TG);
  const chunk = { secs, light: new Map([[6, 0xF0], [7, 0xF0]]) };
  const chunks = new Map([['0,0', chunk]]);
  const u = {}; for (const k of 'time windStr windDir tintMap skyLight ambient keyDir keyRad torchLight fogColor fogNear fogFar exposure toneInline atlas tileInfo cols rows vibOn shadowK shadowTex shadowSize cmask cshadow cdrift ccover cy stormHere cphase windOff stormBias'.split(' ')) u[k] = { value: null };
  u.keyDir = { value: { x: 0.3, y: 0.9, z: 0.3 } };
  const world = { chunks, uniforms: u, key: (cx, cz) => cx + ',' + cz, blockListeners: [], dim: 0,
    get(x, y, z) { const c = chunks.get((x >> 4) + ',' + (z >> 4)); if (!c) return 0; const s = c.secs.get(y >> 4); return s ? s.get((x & 15) + ((z & 15) << 4) + ((y & 15) << 8)) : 0; },
    _light() { return 0xF0; },
    set(x, y, z, id) { put(x, y, z, id); for (const f of this.blockListeners) f(x, y, z); } };
  const camera = { position: { x: 8, y: 104, z: 8 }, fov: 70 };
  const game = { world, scene: { add() {} }, grass: null, mobile: false, playing: true, camera, player: {}, renderer: null };
  return { game, world, u, O, P, L };
}

test('chunk scan: one record per leaf block (open faces, light, leaves above, conifer, branch to the log); edits rescan the same frame', async () => {
  const { game, world, u, O, L } = await fixture();
  const lf = new LeafField(game); lf.setTier('full');
  const R = lf.scanChunk(0, 0);
  assert.equal(R.n, 17 + 3 + 1);
  const rec = (x, y, z) => { for (let i = 0; i < R.n; i++) { const o = i * STRIDE; if (R.data[o] === x && R.data[o + 1] === y && R.data[o + 2] === z) return Array.from(R.data.subarray(o, o + STRIDE)); } return null; };
  const top = rec(5, 105, 5), corner = rec(4, 105, 4), pine = rec(12, 110, 12), side = rec(4, 104, 5);
  assert.equal(top[3], BLOCKS[O].tiles.side, 'the species tile');
  assert.equal(top[5], 4, 'crown top centre: only +y open');
  assert.equal(corner[5], 2 | 4 | 32, 'a top corner: -x, +y, -z open');
  assert.equal(side[5], 2 | 8, 'west side, lower layer: -x and -y open');
  assert.equal(rec(5, 104, 6)[6], 1, 'one leaf block above');
  assert.equal(pine[5], 63); assert.equal(pine[7] & 1, 1, 'conifer flag'); assert.equal(top[7] & 1, 0);
  assert.equal(top[4], 0xF0, 'light from the open neighbour');
  // branches: only blocks >= 1.8 from the nearest log, pointing at it, with its bark tile
  let nb = 0;
  for (let i = 0; i < R.n; i++) {
    const o = i * STRIDE; if (!(R.data[o + 7] & 2)) continue; nb++;
    const [x, y, z] = [R.data[o], R.data[o + 1], R.data[o + 2]], [dx, dy, dz, bt] = [R.data[o + 8], R.data[o + 9], R.data[o + 10], R.data[o + 11]];
    assert.equal(world.get(x + dx, y + dy, z + dz), L, 'the branch root is a log'); assert.ok(dx * dx + dy * dy + dz * dz >= 3.2);
    assert.equal(bt, BLOCKS[L].tiles.side, 'bark tile');
  }
  assert.equal(nb, R.branches); assert.ok(lf.LOGT[L] > 0 && !lf.LOGT[O]);
  // the field: scanned via update, the camera chunk in the near band, coverage set; a broken leaf is gone the same frame
  lf.update(0.016); lf.update(0.2);
  assert.equal(lf.stats.blocks, 21); assert.equal(lf.bands[0].n, 21, 'the camera chunk is in the near band');
  assert.equal(lf.bands[0].mesh.geometry.instanceCount, 21 * LEAF_TIERS.full.bands[0][1]);
  assert.ok(lf.covers(3, 3)); assert.ok(!lf.covers(40, 3)); assert.equal(u.leafFR.value, 32);
  world.set(12, 110, 12, 0); lf.update(0.016);
  assert.equal(lf.stats.blocks, 20, 'the broken leaf left at once');
  world.set(12, 108, 12, O); lf.update(0.016);
  assert.equal(lf.stats.blocks, 21, 'a placed leaf shows at once');
  lf.setTier('off'); lf.update(0.016); assert.equal(u.leafFR.value, 0); assert.ok(!lf.covers(3, 3)); assert.equal(lf.bands[0].mesh.visible, false);
});

test('one renderer per foliage spot: leaves (leaf field xor cube faces), swaying plants (plant layer xor grass.js blades xor chunk planes)', async () => {
  const { game, world } = await fixture();
  const { GrassField } = await import('../src/grassfield.js');
  const { bladesYield, isBladePlant } = await import('../src/grass.js');
  const gf = new GrassField(game); game.grassField = gf; gf.setTier('full'); gf.u.plantR.value = gf.plantR; assert.ok(gf.scanColumn(0, 0, 104));
  const lf = new LeafField(game); lf.setTier('full'); lf.update(0.016); lf.update(0.2);
  const count = (x, y, z, on) => {
    const id = world.get(x, y, z), d = BLOCKS[id]; const who = [];
    if (lf.LF[id]) { if (on.leaf && lf.covers(x, z)) who.push('leaffield'); else who.push('chunk'); return who; }
    const plantLayer = on.plants && gf.sway[id] === 1 && gf.plantCovers(x, y, z);
    if (plantLayer) who.push('plants');
    const blades = isBladePlant(d) && !bladesYield(on.plants ? game : {});
    if (blades) who.push('blades');
    if (!plantLayer && !blades) who.push('chunk');   // the chunk fades its planes only where the blades (grassR) or the plant layer draw
    return who;
  };
  for (const on of [{ leaf: true, plants: true }, { leaf: false, plants: false }]) {
    if (!on.leaf) { lf.setTier('off'); gf.setTier('off'); }
    for (const [x, y, z] of [[5, 105, 5], [4, 104, 4], [9, 104, 5], [12, 110, 12], [2, 100, 12]]) {
      const who = count(x, y, z, on);
      assert.equal(who.length, 1, `${BLOCKS[world.get(x, y, z)].name} at ${x},${y},${z}: ${who.join('+')}`);
    }
  }
  game.grassField = gf; gf.setTier('full');
  assert.deepEqual(count(2, 100, 12, { leaf: true, plants: true }), ['plants'], 'tall grass: the plant layer alone');
});
