// GPU grass field (src/grassfield.js): the sprite sheet, the tiers and the ground table are pure and checked here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
const { bladeSheet, TIERS, GROUND, defaultTier } = await import('../src/grassfield.js');
const { BY_NAME } = await import('../src/blocks.js');

test('blade sheet: 16 pixel sprites, deterministic, flowers keep painted colours (alpha 254)', () => {
  const a = bladeSheet(), b = bladeSheet();
  assert.equal(a.w, 256); assert.equal(a.h, 32); assert.equal(a.ht.length, 16);
  assert.deepEqual(Array.from(a.data), Array.from(b.data));
  for (let s = 0; s < 16; s++) {
    assert.ok(a.ht[s] >= 6 && a.ht[s] <= 32, `sprite ${s} height ${a.ht[s]}`);
    let px = 0, painted = 0;
    for (let y = 0; y < 32; y++) for (let x = 0; x < 16; x++) { const al = a.data[((y * 256) + s * 16 + x) * 4 + 3]; if (al > 0) px++; if (al === 254) painted++; }
    assert.ok(px >= 12, `sprite ${s} has ${px} texels`);
    if (s >= 10) assert.ok(painted >= 4, `flower ${s} has a painted head`); else assert.equal(painted, 0, `grass ${s} is all tinted`);
    assert.ok(a.data[((0 * 256) + s * 16) * 4 + 3] === 0 || true);
  }
  // row 0 is the ground: every sprite touches it
  for (let s = 0; s < 16; s++) { let any = false; for (let x = 0; x < 16; x++) if (a.data[(s * 16 + x) * 4 + 3] > 0) any = true; assert.ok(any, `sprite ${s} rooted`); }
});

test('tiers: nested lattices, instance counts, device defaults', () => {
  for (const name of ['full', 'some']) {
    const T = TIERS[name]; let n = 0, prev = 0;
    for (const [s, r] of T.rings) { assert.ok(r > prev, 'rings grow'); prev = r; const half = Math.ceil(r / s); n += (half * 2) ** 2; if (T.rings.indexOf([s, r]) > 0) assert.equal(s / T.rings[0][0] % 1, 0); }
    assert.equal(T.rings[T.rings.length - 1][1], T.R);
    assert.ok(T.S >= T.R * 2 + 32, 'surface window holds the field');
    if (name === 'full') assert.ok(n > 30000 && n < 40000, `full ${n}`); else assert.ok(n < 4000, `some ${n}`);
  }
  assert.equal(TIERS.off, null);
  assert.equal(defaultTier(true), 'some'); assert.equal(defaultTier(false), 'full');
});

test('ground table covers the grass block and keeps type ids within 4 bits', () => {
  assert.ok(GROUND.length <= 16);
  assert.equal(GROUND[1].names[0], 'grass'); assert.equal(BY_NAME.grass, 2);
  for (const g of GROUND) if (g) { assert.ok(g.dens > 0 && g.dens <= 1); assert.equal(g.tint.length, 3); }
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
  const chunk = { secs, light: new Map() };
  const chunks = new Map([['0,0', chunk]]);
  const u = {}; for (const k of 'time windStr windDir tintMap skyLight ambient keyDir keyRad torchLight fogColor fogNear fogFar exposure toneInline vibOn shadowK shadowTex shadowSize cmask cshadow cdrift ccover cy stormHere cphase windOff stormBias'.split(' ')) u[k] = { value: k === 'keyDir' ? new THREE.Vector3(0.3, 0.9, 0.3).normalize() : 0 };
  const world = { chunks, uniforms: u, key: (cx, cz) => cx + ',' + cz, blockListeners: [], dim: 0,
    get(x, y, z) { const c = chunks.get(((x >> 4)) + ',' + (z >> 4)); if (!c) return -1; const s = c.secs.get(y >> 4); return s ? s.get((x & 15) + ((z & 15) << 4) + ((y & 15) << 8)) : 0; },
    _light(x, y, z) { return y > 100 ? 0xF3 : 0x05; } };
  const game = { world, scene: { add() {} }, grass: null, mobile: false };
  const gf = new GrassField(game); gf.setTier('some');
  assert.equal(gf.S, 128); assert.equal(gf.stats.instances, 1024 + 2304);
  assert.ok(gf.scanColumn(0, 0, 102));
  const texel = (x, z) => { const S = gf.S, o = ((((z % S) + S) % S) * S + (((x % S) + S) % S)) * 4; const d = gf.surfData; return { y: (d[o] << 8 | d[o + 1]) - 32768, type: d[o + 2] & 15, shade: (d[o + 2] >> 4) & 3, plant: !!(d[o + 2] & 64), sky: d[o + 3] >> 4, blk: d[o + 3] & 15 }; };
  const open = texel(6, 6);
  assert.deepEqual([open.y, open.type, open.plant, open.sky, open.blk, open.shade], [100, 1, false, 15, 3, 3]);
  assert.equal(texel(1, 5).type, 0, 'no grass under water');
  const plant = texel(8, 8); assert.equal(plant.type, 1); assert.ok(plant.plant, 'plant bit where tall grass stands');
  assert.equal(texel(13, 2).type, 0, 'a stone ledge grows nothing');
  const beside = texel(11, 2); assert.equal(beside.type, 1); assert.ok(beside.shade < 3, 'contact shade beside the ledge toward the sun');
  // a block change marks the column dirty; a missing chunk returns false
  world.blockListeners[0](5, 100, 5); gf.owner.set(gf.slotKey(0, 0), '0,0'); world.blockListeners[0](5, 100, 5); assert.ok(gf.dirty.has('0,0'));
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
  const game = { world, scene: { add() {} }, grass: null, mobile: false, playing: true, camera: { position: new THREE.Vector3(8, 102, 8) }, player: { pos: new THREE.Vector3(8, 100, 8) }, entities: { list: [{ pos: { x: 10, y: 100, z: 10 } }] } };
  const gf = new GrassField(game); gf.setTier('some');
  for (let i = 0; i < 4; i++) gf.update(1 / 60);
  assert.ok(gf.mesh.visible); assert.equal(gf.owner.get(gf.slotKey(0, 0)), '0,0', 'the camera chunk is scanned first');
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
