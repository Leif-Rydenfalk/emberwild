// GPU grass field (src/grassfield.js): the sprite sheet, the tiers and the ground table are pure and checked here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
const { TIERS, GROUND, defaultTier, ringInstances, PLANT_LEVELS } = await import('../src/grassfield.js');
const { BY_NAME, BLOCKS } = await import('../src/blocks.js');

test('tiers: nested lattices (each coarser spacing a multiple of the finest), segments per ring, instance counts, device defaults', () => {
  for (const name of ['full', 'some']) {
    const T = TIERS[name]; let prev = 0;
    for (const [s, r, K] of T.rings) { assert.ok(r > prev, 'rings grow'); prev = r; assert.equal((s / T.rings[0][0]) % 1, 0); assert.ok(K >= 1 && K <= 4); }
    assert.equal(T.rings[T.rings.length - 1][1], T.R);
    assert.ok(T.S >= T.R * 2 + 32, 'surface window holds the field');
    const n = ringInstances(T);
    if (name === 'full') assert.ok(n > 120000 && n < 200000, `full ${n}`); else assert.ok(n < 40000, `some ${n}`);
  }
  assert.equal(ringInstances(TIERS.some), 9216 + 16384);
  assert.equal(TIERS.full.D0, 16);   // 256 pixel blades per block at the feet
  assert.equal(TIERS.off, null);
  assert.equal(defaultTier(true), 'some'); assert.equal(defaultTier(false), 'full');
});

test('ground table covers the grass block and keeps type ids within 4 bits', () => {
  assert.ok(GROUND.length <= 16);
  assert.equal(GROUND[1].names[0], 'grass'); assert.equal(BY_NAME.grass, 2);
  for (const g of GROUND) if (g) { assert.ok(g.dens >= 0 && g.dens <= 1); if (g.names.includes('dirt') || g.names.includes('dirt_path')) assert.equal(g.dens, 0, 'no grass on dirt'); if (g.names.includes('grass')) assert.equal(g.dens, 1, 'grass never thinned'); assert.equal(g.tint.length, 3); }
});

test('surface scan: one chunk column into the toroidal surface map (height, type, light, plant bit)', async () => {
  const THREE = await import('../vendor/three.module.js');
  const { Section } = await import('../src/chunkstore.js');
  const { GrassField } = await import('../src/grassfield.js');
  const G = BY_NAME.grass, D = BY_NAME.dirt, T = BY_NAME.tall_grass, W = BY_NAME.water, ST = BY_NAME.stone;
  // a 16x16 column: dirt to y 99, grass at 100 (except a water pool at x < 4 on top and a tall grass plant at (8, 101, 8)), a stone ledge at y 102..104 over x 12..15 (shades column 11 toward the sun)
  const secs = new Map(); const sec = (cy) => { if (!secs.has(cy)) secs.set(cy, new Section(0)); return secs.get(cy); };
  const put = (x, y, z, id) => sec(y >> 4).set((x & 15) + ((z & 15) << 4) + ((y & 15) << 8), id);
  for (let z = 0; z < 16; z++) for (let x = 0; x < 16; x++) { for (let y = 96; y < 100; y++) put(x, y, z, D); put(x, 100, z, G); if (x < 4) put(x, 101, z, W); if (x >= 12) for (let y = 102; y <= 104; y++) put(x, y, z, ST); }
  put(8, 101, 8, T);
  // a tree crown over (9, 9): leaves at 104..106 (the ground stays grass under it; the canopy texel says 104, a 4 block fall)
  for (let y = 104; y <= 106; y++) put(9, y, 9, BY_NAME.oak_leaves);
  // plants for the particle plant layer: a reed stack of 3 at (6, 101..103, 10), vines hanging 2 under a leaf at (10, 106) -> 105, 104
  for (let y = 101; y <= 103; y++) put(6, y, 10, BY_NAME.reeds);
  put(10, 106, 10, BY_NAME.oak_leaves); put(10, 105, 10, BY_NAME.hanging_vines); put(10, 104, 10, BY_NAME.hanging_vines);
  const chunk = { secs, light: new Map() };
  const chunks = new Map([['0,0', chunk]]);
  const u = {}; for (const k of 'time windStr windDir tintMap skyLight ambient keyDir keyRad torchLight fogColor fogNear fogFar exposure toneInline vibOn shadowK shadowTex shadowSize cmask cshadow cdrift ccover cy stormHere cphase windOff stormBias'.split(' ')) u[k] = { value: k === 'keyDir' ? new THREE.Vector3(0.3, 0.9, 0.3).normalize() : 0 };
  const world = { chunks, uniforms: u, key: (cx, cz) => cx + ',' + cz, blockListeners: [], dim: 0,
    get(x, y, z) { const c = chunks.get(((x >> 4)) + ',' + (z >> 4)); if (!c) return -1; const s = c.secs.get(y >> 4); return s ? s.get((x & 15) + ((z & 15) << 4) + ((y & 15) << 8)) : 0; },
    _light(x, y, z) { return y > 100 ? 0xF3 : 0x05; } };
  const game = { world, scene: { add() {} }, grass: null, mobile: false };
  const gf = new GrassField(game); gf.setTier('some');
  assert.equal(gf.S, 128); assert.equal(gf.stats.instances, 9216 + 16384); assert.equal(gf.rings[0].K, 1); assert.equal(gf.rings[1].K, 1); assert.equal(gf.rings[2].mesh.geometry.instanceCount, 0);   // one quad per pixel blade
  assert.ok(gf.scanColumn(0, 0, 102));
  const texel = (x, z) => { const S = gf.S, o = ((((z % S) + S) % S) * S + (((x % S) + S) % S)) * 4; const d = gf.surfData; return { y: (d[o] << 8 | d[o + 1]) - 32768, type: d[o + 2] & 15, shade: (d[o + 2] >> 4) & 3, plant: !!(d[o + 2] & 64), sky: d[o + 3] >> 4, blk: d[o + 3] & 15 }; };
  const open = texel(6, 6);
  assert.deepEqual([open.y, open.type, open.plant, open.sky, open.blk, open.shade], [100, 1, false, 15, 3, 3]);
  assert.equal(texel(1, 5).type, 0, 'no grass under water');
  const plant = texel(8, 8); assert.equal(plant.type, 1); assert.ok(plant.plant, 'plant bit where tall grass stands');
  assert.equal(texel(13, 2).type, 0, 'a stone ledge grows nothing');
  const beside = texel(11, 2); assert.equal(beside.type, 1); assert.ok(beside.shade < 3, 'contact shade beside the ledge toward the sun');
  const cano = (x, z) => { const S = gf.S, o = ((((z % S) + S) % S) * S + (((x % S) + S) % S)) * 4; const d = gf.canoData; return { ly: (d[o] << 8 | d[o + 1]) - 32768, fall: d[o + 2], lit: d[o + 3] }; };
  const under = texel(9, 9); assert.equal(under.type, 1, 'grass grows under a tree'); assert.equal(under.y, 100);
  assert.deepEqual([cano(9, 9).ly, cano(9, 9).fall], [104, 4], 'the canopy texel: lowest leaf and the fall to the ground');
  assert.equal(cano(6, 6).fall, 0, 'no canopy in the open');
  assert.equal(gf.leafMesh.geometry.instanceCount, 25 * 25);
  // plant texels: [bottom tile, count, light] [top tile, base y] [hang tile, length, light] [anchor y, tip tile]
  const pl = (x, z) => { const S = gf.S, o = ((((z % S) + S) % S) * S + (((x % S) + S) % S)) * 16, d = gf.plantData; return { tb: d[o] | d[o + 1] << 8, n: d[o + 2] & 15, tt: d[o + 4] | d[o + 5] << 8, by: (d[o + 6] << 8 | d[o + 7]) - 32768, th: d[o + 8] | d[o + 9] << 8, hn: d[o + 10], hy: (d[o + 12] << 8 | d[o + 13]) - 32768 }; };
  const tileOf = (n) => BLOCKS[BY_NAME[n]].tiles.side;
  assert.deepEqual([pl(8, 8).tb, pl(8, 8).n, pl(8, 8).by], [tileOf('tall_grass'), 1, 101], 'a tall grass plant stands on the grass');
  assert.deepEqual([pl(6, 10).tb, pl(6, 10).tt, pl(6, 10).n, pl(6, 10).by], [tileOf('reeds'), tileOf('reeds'), 3, 101], 'a reed stack of 3 from its base');
  assert.deepEqual([pl(10, 10).th, pl(10, 10).hn, pl(10, 10).hy, pl(10, 10).n], [tileOf('hanging_vines'), 2, 105, 0], 'vines hang 2 from under the leaf');
  assert.equal(pl(5, 5).n + pl(5, 5).hn, 0, 'no plant in the open');
  assert.ok(gf.plantMesh.geometry.instanceCount === 24 * 24 * PLANT_LEVELS);
  // block edits rescan that column at once (the same frame): breaking the grass block leaves the dirt below (sparse), a
  // block set on the grass grows nothing, water flowing over drowns it, restoring brings the grass back; other columns untouched
  gf.owner.set(gf.slotKey(0, 0), '0,0'); gf.surf.needsUpdate = false;
  const L = world.blockListeners[0], edit = (x, y, z, id) => { put(x, y, z, id); L(x, y, z, 0, id); };
  edit(6, 100, 6, 0); assert.equal(texel(6, 6).type, 4, 'broken grass block: dirt below'); assert.equal(texel(6, 6).y, 99); assert.ok(gf.surf.version > 0 || gf.surf.needsUpdate !== false);
  edit(5, 101, 5, ST); assert.equal(texel(5, 5).type, 0, 'a block on the grass: no blades');
  edit(7, 101, 7, W); assert.equal(texel(7, 7).type, 0, 'water flowed over: no blades');
  edit(7, 101, 7, 0); assert.equal(texel(7, 7).type, 1, 'water gone: blades back');
  edit(6, 100, 6, G); assert.equal(texel(6, 6).type, 1); assert.equal(texel(6, 6).y, 100);
  assert.equal(texel(6, 7).type, 1, 'neighbours untouched');
  edit(6, 103, 10, 0); assert.equal(pl(6, 10).n, 2, 'cutting the top of the reed stack: 2 left, the same frame');
  edit(8, 101, 8, 0); assert.equal(pl(8, 8).n, 0, 'a broken plant is gone from the field at once');
  assert.equal(gf.scanColumn(3, 3, 102), false);
});

test('update: scans nearest chunks first, retries the ones still streaming in, uploads once per change', async () => {
  const THREE = await import('../vendor/three.module.js');
  const { Section } = await import('../src/chunkstore.js');
  const { GrassField } = await import('../src/grassfield.js');
  const mk = () => { const s = new Section(0); for (let i = 0; i < 256; i++) { s.set(i + (4 << 8), BY_NAME.grass); } return { secs: new Map([[6, s]]), light: new Map() }; };   // grass at y 100
  const chunks = new Map([['0,0', mk()]]);
  const u = {}; for (const k of 'time windStr windDir tintMap skyLight ambient keyDir keyRad torchLight fogColor fogNear fogFar exposure toneInline vibOn shadowK shadowTex shadowSize cmask cshadow cdrift ccover cy stormHere cphase windOff stormBias'.split(' ')) u[k] = { value: k === 'keyDir' ? new THREE.Vector3(0, 1, 0) : 0 };
  const world = { chunks, uniforms: u, key: (cx, cz) => cx + ',' + cz, blockListeners: [], dim: 0, get: () => 0, _light: () => 0xF0 };
  const game = { world, scene: { add() {} }, grass: null, mobile: false, playing: true, camera: { position: new THREE.Vector3(8, 102, 8), fov: 75 }, renderer: { domElement: { height: 1080 } }, player: { pos: new THREE.Vector3(8, 100, 8) }, entities: { list: [{ pos: { x: 10, y: 100, z: 10 } }] } };
  const gf = new GrassField(game); gf.setTier('some');
  for (let i = 0; i < 4; i++) gf.update(1 / 60);
  assert.ok(gf.mesh.visible); assert.ok(gf.u.pxW.value > 0.001 && gf.u.pxW.value < 0.002); assert.equal(gf.owner.get(gf.slotKey(0, 0)), '0,0', 'the camera chunk is scanned first');
  assert.equal(gf.u.pushN.value, 2, 'player + one mob push the blades');
  for (let i = 0; i < 60; i++) gf.update(1 / 60);
  assert.ok(gf.qi >= gf.queue.length || gf._missing !== undefined);
  // a chunk streams in later: picked up on the next pass
  chunks.set('1,0', mk());
  for (let i = 0; i < 120; i++) gf.update(1 / 60);
  assert.equal(gf.owner.get(gf.slotKey(1, 0)), '1,0', 'a late chunk is scanned on a later pass');
  // off: nothing drawn, the tufts come back (grass.js reads .active)
  gf.setTier('off'); gf.update(1 / 60); assert.equal(gf.active, false); assert.equal(gf.mesh.visible, false);
});

test('late sections: a column scanned before its ground section streamed in is rescanned when the section arrives (round 15: grass not showing)', async () => {
  const THREE = await import('../vendor/three.module.js');
  const { Section } = await import('../src/chunkstore.js');
  const { GrassField } = await import('../src/grassfield.js');
  const air = new Section(0); const chunk = { secs: new Map([[7, air]]), light: new Map() };   // only the empty section above the ground so far
  const chunks = new Map([['0,0', chunk]]);
  const u = {}; for (const k of 'time windStr windDir tintMap skyLight ambient keyDir keyRad torchLight fogColor fogNear fogFar exposure toneInline vibOn shadowK shadowTex shadowSize cmask cshadow cdrift ccover cy stormHere cphase windOff stormBias'.split(' ')) u[k] = { value: k === 'keyDir' ? new THREE.Vector3(0, 1, 0) : 0 };
  const world = { chunks, uniforms: u, key: (cx, cz) => cx + ',' + cz, blockListeners: [], dim: 0, get: () => 0, _light: () => 0xF0 };
  const game = { world, scene: { add() {} }, grass: null, mobile: false, playing: true, camera: { position: new THREE.Vector3(8, 102, 8), fov: 75 }, renderer: { domElement: { height: 1080 } }, player: { pos: new THREE.Vector3(8, 100, 8) } };
  const gf = new GrassField(game); gf.setTier('some');
  for (let i = 0; i < 6; i++) gf.update(1 / 60);
  const type = () => { const S = gf.S, o = (8 * S + 8) * 4; return gf.surfData[o + 2] & 15; };
  assert.equal(type(), 0, 'no ground yet');
  const g = new Section(0); for (let i = 0; i < 256; i++) g.set(i + (4 << 8), BY_NAME.grass);
  chunk.secs.set(6, g);   // the ground section arrives later (no block edit, no listener call)
  for (let i = 0; i < 20; i++) gf.update(1 / 60);
  assert.equal(type(), 1, 'rescanned: grass ground');
  const n = gf.stats.cols; let scans = 0; const sc = gf.scanColumn.bind(gf); gf.scanColumn = (...a) => { scans++; return sc(...a); };
  for (let i = 0; i < 30; i++) gf.update(1 / 60);
  assert.equal(scans, 0, 'stable: no endless rescans');
});

test('the shader density table matches GROUND (dirt, mud and paths bare; grass full)', async () => {
  const fs = await import('node:fs');
  const src = fs.readFileSync(new URL('../src/grassfield.js', import.meta.url), 'utf8');
  const dm = /float\[11\]\(([^)]*)\)/.exec(src)[1].split(',').map(Number);
  assert.deepEqual(dm, GROUND.map((g) => g ? g.dens : 0));
});
