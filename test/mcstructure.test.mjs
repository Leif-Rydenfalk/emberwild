// Structure files (src/mcimport/structure.js): vanilla .nbt, Sponge .schem v2 / v3, MCEdit .schematic and
// .litematic all read to the same building; rotation and mirroring turn positions and block states together.
import test from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { BY_NAME as B, BLOCKS } from '../src/blocks.js';
import '../src/gameplay_blocks.js';
import '../src/flora.js';
import { writeNBT, tag, TAG, LongArray } from '../src/mcimport/nbt.js';
import { readStructure, placeList, placedBlockEntities, structureStats, transformProps, turnedSize } from '../src/mcimport/structure.js';
import { mapState } from '../src/mcimport/blockmap.js';

// a little hut 3 wide (x), 2 high (y), 2 deep (z): cobblestone floor, an east-facing oak stair, a chest, a glass pane
const HUT = (x, y, z) => y === 0 ? 'minecraft:cobblestone' : x === 0 && z === 0 ? 'minecraft:oak_stairs[facing=east,half=bottom,shape=straight,waterlogged=false]'
  : x === 1 && z === 0 ? 'minecraft:chest[facing=north,type=single,waterlogged=false]' : x === 2 && z === 1 ? 'minecraft:glass' : 'minecraft:air';
const W = 3, H = 2, L = 2, N = W * H * L;
const order = () => { const a = []; for (let y = 0; y < H; y++) for (let z = 0; z < L; z++) for (let x = 0; x < W; x++) a.push([x, y, z]); return a; };
const split = s => { const i = s.indexOf('['); if (i < 0) return { Name: s }; const P = {}; for (const kv of s.slice(i + 1, -1).split(',')) { const [k, v] = kv.split('='); P[k] = v; } return { Name: s.slice(0, i), Properties: P }; };
const CHEST_ITEMS = tag.list(TAG.COMPOUND, [{ Slot: tag.byte(0), id: 'minecraft:diamond', count: tag.byte(3) }]);
const gz = o => new Uint8Array(zlib.gzipSync(Buffer.from(writeNBT(o))));
const varints = vals => { const b = []; for (let v of vals) { do { let x = v & 127; v >>>= 7; if (v) x |= 128; b.push(x); } while (v); } return tag.bytes(Int8Array.from(b.map(x => (x << 24) >> 24))); };
function palette() { const pal = [], at = new Map(), idx = []; for (const [x, y, z] of order()) { const s = HUT(x, y, z); if (!at.has(s)) { at.set(s, pal.length); pal.push(s); } idx.push(at.get(s)); } return { pal, idx }; }

const fixtures = {
  'hut.nbt': () => {
    const { pal, idx } = palette();
    return gz({ DataVersion: 3953, size: tag.list(TAG.INT, [W, H, L]), palette: tag.list(TAG.COMPOUND, pal.map(split)),
      blocks: tag.list(TAG.COMPOUND, order().map(([x, y, z], i) => Object.assign({ pos: tag.list(TAG.INT, [x, y, z]), state: idx[i] }, x === 1 && y === 1 && z === 0 ? { nbt: { id: 'minecraft:chest', Items: CHEST_ITEMS } } : {}))),
      entities: tag.list(TAG.COMPOUND, []) });
  },
  'hut.schem': () => {
    const { pal, idx } = palette();
    return gz({ Version: 2, DataVersion: 3953, Width: tag.short(W), Height: tag.short(H), Length: tag.short(L), PaletteMax: pal.length,
      Palette: Object.fromEntries(pal.map((s, i) => [s, tag.int(i)])), BlockData: varints(idx),
      BlockEntities: tag.list(TAG.COMPOUND, [{ Pos: tag.ints([1, 1, 0]), Id: 'minecraft:chest', Items: CHEST_ITEMS }]) });
  },
  'hut3.schem': () => {
    const { pal, idx } = palette();
    return gz({ Schematic: { Version: 3, DataVersion: 3953, Width: tag.short(W), Height: tag.short(H), Length: tag.short(L),
      Blocks: { Palette: Object.fromEntries(pal.map((s, i) => [s, tag.int(i)])), Data: varints(idx), BlockEntities: tag.list(TAG.COMPOUND, [{ Pos: tag.ints([1, 1, 0]), Id: 'minecraft:chest', Data: { Items: CHEST_ITEMS } }]) } } });
  },
  'hut.schematic': () => {
    const LEG = { 'minecraft:cobblestone': [4, 0], 'minecraft:air': [0, 0], 'minecraft:glass': [20, 0], 'minecraft:chest[facing=north,type=single,waterlogged=false]': [54, 2] };
    const STAIR_EAST = [53, 0];
    const Bk = new Int8Array(N), Dt = new Int8Array(N);
    order().forEach(([x, y, z], i) => { const s = HUT(x, y, z), [id, d] = s.includes('stairs') ? STAIR_EAST : LEG[s]; Bk[i] = id; Dt[i] = d; });
    return gz({ Width: tag.short(W), Height: tag.short(H), Length: tag.short(L), Materials: 'Alpha', Blocks: tag.bytes(Bk), Data: tag.bytes(Dt),
      TileEntities: tag.list(TAG.COMPOUND, [{ id: 'Chest', x: 1, y: 1, z: 0, Items: tag.list(TAG.COMPOUND, [{ Slot: tag.byte(0), id: 'minecraft:diamond', Count: tag.byte(3), Damage: tag.short(0) }]) }]),
      Entities: tag.list(TAG.COMPOUND, []) });
  },
  'hut.litematic': () => {
    const { pal, idx } = palette(), bits = Math.max(2, Math.ceil(Math.log2(pal.length))), words = new Array(Math.ceil(N * bits / 64)).fill(0n);
    idx.forEach((v, i) => { const bp = i * bits, li = Math.floor(bp / 64), off = BigInt(bp % 64); words[li] |= (BigInt(v) << off) & 0xffffffffffffffffn; if (bp % 64 + bits > 64) words[li + 1] |= BigInt(v) >> (64n - off); });
    // the region grows toward -x from its position (negative size), as Litematica writes when selected that way
    return gz({ MinecraftDataVersion: 3953, Version: 6, Metadata: { Name: 'Hut' }, Regions: { main: {
      Position: { x: W - 1, y: 0, z: 0 }, Size: { x: -W, y: H, z: L }, BlockStatePalette: tag.list(TAG.COMPOUND, pal.map(split)),
      BlockStates: tag.longs(LongArray.from(words.map(w => BigInt.asIntN(64, w)))), TileEntities: tag.list(TAG.COMPOUND, [{ id: 'minecraft:chest', x: 1, y: 1, z: 0, Items: CHEST_ITEMS }]), Entities: tag.list(TAG.COMPOUND, []) } } });
  },
};
const asMap = list => new Map(list.map(([x, y, z, id]) => [x + ',' + y + ',' + z, id]));

test('every structure format reads to the same hut with the same chest', () => {
  const want = asMap(placeList(readStructure(fixtures['hut.nbt'](), 'hut.nbt'), 10, 64, 20));
  assert.equal(want.get('10,65,20'), mapState('minecraft:oak_stairs', { facing: 'east', half: 'bottom', shape: 'straight', waterlogged: 'false' }).id);
  assert.equal(want.get('10,64,20'), B.cobblestone); assert.equal(want.get('12,65,21'), B.glass);
  for (const f of Object.keys(fixtures)) {
    const S = readStructure(fixtures[f](), f);
    assert.deepEqual([S.w, S.h, S.l], [W, H, L], f);
    const got = asMap(placeList(S, 10, 64, 20));
    for (const [k, id] of want) assert.equal(BLOCKS[got.get(k)]?.name, BLOCKS[id].name, `${f} at ${k}`);
    const bes = placedBlockEntities(S, 0, 10, 64, 20);
    const chest = bes.find(([k]) => k === '0:11,65,20');
    assert.ok(chest, f + ' chest'); assert.equal(chest[1].items[0].id, B.skycrystal, f); assert.equal(chest[1].items[0].n, 3, f);
    assert.equal(structureStats(S).coverage, 1, f);
  }
});

test('rotation and mirroring move blocks and turn their states', () => {
  const S = readStructure(fixtures['hut.schem'](), 'hut.schem');
  assert.deepEqual(turnedSize(S, 1), [L, H, W]);
  const r1 = asMap(placeList(S, 0, 0, 0, { rot: 1 }));
  // clockwise: source (0, z=0) -> (L-1-0, x=0) = (1, 0); the east stair now faces south
  assert.equal(r1.get('1,1,0'), mapState('minecraft:oak_stairs', { facing: 'south', half: 'bottom', shape: 'straight', waterlogged: 'false' }).id);
  const m = asMap(placeList(S, 0, 0, 0, { mirror: true }));
  assert.equal(m.get('2,1,0'), mapState('minecraft:oak_stairs', { facing: 'west', half: 'bottom', shape: 'straight', waterlogged: 'false' }).id);
  assert.deepEqual(transformProps({ rotation: '3', axis: 'x', facing: 'north' }, 1, false), { rotation: '7', axis: 'z', facing: 'east' });
  assert.equal(transformProps({ hinge: 'left', facing: 'east' }, 0, true).hinge, 'right');
  const noAir = placeList(S, 0, 0, 0, { keepAir: false });
  assert.ok(noAir.every(([, , , id]) => id !== 0) && noAir.length === 9);
});

test('structure void and unlisted positions keep what is there', () => {
  const S = readStructure(gz({ size: tag.list(TAG.INT, [2, 1, 1]), palette: tag.list(TAG.COMPOUND, [{ Name: 'minecraft:stone' }, { Name: 'minecraft:structure_void' }]),
    blocks: tag.list(TAG.COMPOUND, [{ pos: tag.list(TAG.INT, [1, 0, 0]), state: 1 }]) }), 'v.nbt');
  assert.deepEqual(placeList(S, 0, 0, 0), []);
});
