// World import (src/mcimport/): NBT, region files, chunk layouts 1.12-1.21, block-state and item
// mapping, block entities, player, zip, the imported section source and the new block registry.
import test from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { BY_NAME as B, BLOCKS, ITEMS } from '../src/blocks.js';
import '../src/gameplay_blocks.js';
import '../src/worldgen.js';
import { IMPORTED, FAMILY, COLOR_IDS, NAMED, REUSED } from '../src/content/imported.js';
import { readNBT, writeNBT, tag, TAG, LongArray } from '../src/mcimport/nbt.js';
import { inflateZlib, gunzip, lz4Java } from '../src/mcimport/inflate.js';
import { regionIndex, chunkBytes } from '../src/mcimport/anvil.js';
import { decodeChunk, unpackIndices } from '../src/mcimport/chunk.js';
import { mapState, mapItem } from '../src/mcimport/blockmap.js';
import { convertStack, convertPlayer, mergeInventories, readLevel } from '../src/mcimport/level.js';
import { importWorld } from '../src/mcimport/importer.js';
import { zipEntries } from '../src/mcimport/zip.js';
import { ImportedSource, columnRecord, colKey } from '../src/mcimport/store.js';
import { cuts } from '../src/stonecut.js';
import { hardnessFor } from '../src/balance.js';
import { packIndices, chunkNBT, legacyChunkNBT, regionFile, gz, file, zipFile, lz4JavaLiteral } from './mcfixture.mjs';

test('NBT: every tag type round-trips (big-endian), modified UTF-8 strings', () => {
  const v = {
    b: tag.byte(-5), s: tag.short(-300), i: 123456, l: tag.long(-(2n ** 40n)), f: tag.float(1.5), d: 2.25, str: 'Umeå ✓', ba: tag.bytes([1, -2, 3]),
    li: tag.list(TAG.INT, [tag.int(1), tag.int(2)]), comp: { inner: { deep: 'x' } }, ia: tag.ints([7, -8]), la: tag.longs([1n, -1n, 2n ** 62n]), empty: tag.list(TAG.END, []),
  };
  const r = readNBT(writeNBT(v, 'root'));
  assert.equal(r.name, 'root');
  const o = r.value;
  assert.equal(o.b, -5); assert.equal(o.s, -300); assert.equal(o.i, 123456); assert.equal(o.l, -(2n ** 40n)); assert.equal(o.f, 1.5); assert.equal(o.d, 2.25);
  assert.equal(o.str, 'Umeå ✓'); assert.deepEqual([...o.ba], [1, -2, 3]); assert.deepEqual(o.li, [1, 2]); assert.equal(o.comp.inner.deep, 'x');
  assert.deepEqual([...o.ia], [7, -8]); assert.ok(o.la instanceof LongArray); assert.deepEqual([0, 1, 2].map(i => o.la.get(i)), [1n, -1n, 2n ** 62n]); assert.deepEqual(o.empty, []);
  assert.throws(() => readNBT(writeNBT(v).subarray(0, 20)), /truncated/);
});

test('inflate: zlib, gzip, LZ4 (lz4-java framing) match node', () => {
  const a = Buffer.alloc(200000); for (let i = 0; i < a.length; i++) a[i] = (i * 31) % 251 ^ (i >> 9);
  assert.ok(Buffer.from(inflateZlib(new Uint8Array(zlib.deflateSync(a)))).equals(a));
  assert.ok(Buffer.from(gunzip(new Uint8Array(zlib.gzipSync(a, { level: 1 })))).equals(a));
  assert.ok(Buffer.from(lz4Java(new Uint8Array(lz4JavaLiteral(a)))).equals(a));
});

test('palette packing: 1.13-1.15 spanning and 1.16+ aligned longs, 4 to 12 bits', () => {
  for (const spanning of [true, false]) for (const bits of [4, 5, 6, 7, 9, 11, 12]) {
    const n = 4096, pal = Math.min(1 << bits, 2 ** (bits - 1) + 3), idx = Array.from({ length: n }, (_, i) => (i * 2654435761 >>> 7) % pal);
    const out = unpackIndices(packIndices(idx, bits, spanning), n, spanning, new Uint16Array(n), pal);
    assert.deepEqual([...out], idx, `bits ${bits} spanning ${spanning}`);
  }
});

const STATES = (x, y, z) => y === 0 ? 'bedrock' : y < 4 ? 'stone' : y === 4 ? (x === 0 ? ['oak_stairs', { facing: 'east', half: 'top', shape: 'straight', waterlogged: 'true' }] : x === 1 ? ['spruce_slab', { type: 'top', waterlogged: 'false' }] : x === 2 ? ['red_concrete', {}] : x === 3 ? 'cyan_terracotta' : x === 4 ? ['granite', {}] : x === 5 ? ['oak_door', { facing: 'north', half: 'upper', open: 'true', hinge: 'left', powered: 'false' }] : 'grass_block') : 'air';
test('chunk layouts: 1.18+ (y from -64), 1.16-1.17 and 1.13-1.15 decode to the same Emberwild blocks', () => {
  const want = { stairs: FAMILY.oak.stairs[4], slab: FAMILY.pine.slab[1], conc: COLOR_IDS.plaster.red, terr: COLOR_IDS.fired_clay.cyan, door: 90 + 0 * 4 + 2 + 1 };
  for (const format of ['modern', 'flat116', 'span113']) {
    const y0 = format === 'modern' ? -4 : 0;
    const nbt = chunkNBT({ cx: 3, cz: -2, format, sections: [{ y: y0, fill: STATES }, { y: y0 + 1, fill: () => 'air' }] });
    const dec = decodeChunk(readNBT(writeNBT(nbt)).value, { dy: format === 'modern' ? 64 : 0 });
    assert.equal(dec.cx, 3); assert.equal(dec.cz, -2);
    const s = dec.secs.find(q => q.cy === 0);
    assert.ok(s, format + ': section at cy 0');
    const at = (x, y, z) => s.sec.get(x + (z << 4) + (y << 8));
    assert.equal(at(5, 0, 5), B.bedrock); assert.equal(at(2, 2, 9), B.stone);
    assert.equal(at(0, 4, 0), want.stairs, format + ' upside-down stairs facing east');
    assert.equal(at(1, 4, 0), want.slab); assert.equal(at(2, 4, 0), want.conc); assert.equal(at(3, 4, 0), want.terr); assert.equal(at(4, 4, 0), NAMED.granite);
    assert.equal(at(5, 4, 0), want.door); assert.equal(at(9, 4, 9), B.grass); assert.equal(at(9, 9, 9), 0);
    assert.equal(dec.wl.length, 16, 'one waterlogged stair per z');
    assert.equal(dec.foreign, 0);
  }
});

test('1.12 numeric ids: wool colours, logs, stairs, slabs, legacy data', () => {
  const nbt = legacyChunkNBT({ cx: 0, cz: 0, sections: [{ y: 0, fill: (x, y) => y === 0 ? [7] : y === 1 ? [35, 14] : y === 2 ? [17, 4 | 1] : y === 3 ? [53, 4] : y === 4 ? [44, 8 | 3] : y === 5 ? [1, 1] : [0] }] });
  const dec = decodeChunk(readNBT(writeNBT(nbt)).value, { dy: 64 });
  const s = dec.secs[0]; assert.equal(s.cy, 4);
  const at = y => s.sec.get(y << 8);
  assert.equal(at(0), B.bedrock); assert.equal(at(1), B.red_wool); assert.equal(at(2), FAMILY.pine && mapState('spruce_log', { axis: 'x' }).id);
  assert.equal(at(3), FAMILY.oak.stairs[4]); assert.equal(at(4), FAMILY.cobblestone.slab[1]); assert.equal(at(5), NAMED.granite);
});

test('block states: shapes, fluids, crops, snow, realms, colours, unknown -> foreign_block', () => {
  const m = (n, p) => mapState('minecraft:' + n, p).id;
  assert.equal(m('water', { level: '0' }), B.water); assert.equal(m('water', { level: '3' }), B.water_flow_3); assert.equal(m('water', { level: '9' }), B.water_fall);
  assert.equal(m('snow', { layers: '3' }), B.snow_layer_3); assert.equal(m('snow', { layers: '8' }), B.snow_block);
  assert.equal(m('wheat', { age: '7' }), B.wheat_3); assert.equal(m('carrots', { age: '2' }), B.carrots_1);
  assert.equal(m('oak_slab', { type: 'double' }), B.oak_planks); assert.equal(m('cherry_slab', { type: 'double' }), B.cherry_planks);
  assert.equal(m('stone_brick_slab', { type: 'bottom' }), B.stone_slab); assert.equal(m('stone_slab', { type: 'bottom' }), FAMILY.stone.slab[0]);
  assert.equal(m('dark_oak_trapdoor', { facing: 'north', open: 'true', half: 'bottom' }), FAMILY.duskwood.trapdoor[1 + 2]);
  assert.equal(m('oak_trapdoor', { facing: 'north', open: 'false', half: 'top' }), FAMILY.oak.trapdoor[5]);
  assert.equal(m('oak_fence_gate', { facing: 'east', open: 'true' }), B.oak_fence_gate_00 + 3);
  assert.equal(m('spruce_log', { axis: 'y' }), B.pine_log); assert.notEqual(m('spruce_log', { axis: 'x' }), B.pine_log);
  assert.equal(m('netherrack'), B.cinderstone); assert.equal(m('end_stone'), B.palestone); assert.equal(m('deepslate_diamond_ore'), B.dusk_skycrystal_ore);
  assert.equal(m('glowstone'), B.sunshard); assert.equal(m('nether_portal', { axis: 'x' }), B.ember_portal); assert.equal(m('end_portal_frame', { eye: 'true', facing: 'north' }), B.rift_frame_eyed);
  for (const c of ['white', 'light_gray', 'black', 'pink']) { assert.equal(m(c + '_carpet'), B[c + '_carpet']); assert.equal(m(c + '_wool'), B[c + '_wool']); assert.equal(m(c + '_glazed_terracotta', { facing: 'north' }), COLOR_IDS.glazed_tiles[c]); }
  assert.equal(m('waxed_exposed_cut_copper_stairs', { facing: 'west', half: 'bottom' }), FAMILY.waxed_exposed_cut_copper.stairs[1]);
  assert.equal(m('exposed_cut_copper_stairs', { facing: 'west', half: 'bottom' }), FAMILY.exposed_cut_copper.stairs[1]);
  assert.equal(m('polished_blackstone_brick_wall', {}), FAMILY.polished_blackstone_brick.wall);
  assert.equal(m('redstone_wire', { power: '15' }), NAMED.glimmerTrace);
  // chiselled / finished stone forms are blocks of their own with classic hardness
  const forms = { chiseled_tuff: ['chiseled_tuff', 1.5], chiseled_polished_blackstone: ['chiseled_soot_stone', 1.5], gilded_blackstone: ['gilded_soot_stone', 1.5],
    smooth_basalt: ['smooth_basalt', 1.25], cracked_deepslate_tiles: ['cracked_dusk_tiles', 3.5], chiseled_deepslate: ['chiseled_duskstone', 3.5],
    chiseled_red_sandstone: ['chiseled_red_sandstone', 0.8], chiseled_quartz_block: ['chiseled_quartz', 0.8], chiseled_nether_bricks: ['chiseled_ember_bricks', 2] };
  for (const [mc, [ours, h]] of Object.entries(forms)) { const id = m(mc); assert.equal(BLOCKS[id].name, ours, mc); assert.equal(BLOCKS[id].hardness, h, ours); assert.ok(id >= 2100, ours); }
  const sign = mapState('minecraft:oak_wall_sign', { facing: 'south' });
  assert.equal(sign.id, B.decor_anchor_2); assert.equal(sign.decor.kind, 'sign');
  const u = mapState('minecraft:some_mod_block', {});
  assert.ok(u.foreign); assert.equal(u.id, NAMED.foreign);
  assert.ok(mapState('minecraft:oak_stairs', { facing: 'south', half: 'bottom', waterlogged: 'true', shape: 'straight' }).wl);
});

test('items: tools, armour tiers, enchantments, block items, legacy damage, curios keep their name', () => {
  assert.equal(mapItem('minecraft:diamond_pickaxe').id, B.skycrystal_pickaxe);
  assert.equal(mapItem('minecraft:netherite_sword').id, B.embersteel_sword);
  assert.equal(mapItem('minecraft:diamond').id, B.skycrystal);
  assert.equal(mapItem('minecraft:elytra').id, B.drift_wings);
  assert.equal(mapItem('minecraft:oak_stairs').id, 100);
  assert.equal(mapItem('minecraft:spruce_door').id, FAMILY.pine.doorItem);
  assert.equal(mapItem('minecraft:charcoal').id, B.charcoal);
  const st = convertStack({ id: 'minecraft:diamond_pickaxe', count: 1, components: { 'minecraft:damage': 40, 'minecraft:enchantments': { levels: { 'minecraft:efficiency': 5, 'minecraft:mending': 1 } } } });
  assert.deepEqual(st.ench, { swiftdig: 5, rekindle: 1 }); assert.equal(st.dmg, 40);
  const old = convertStack({ id: 'minecraft:wool', Count: 3, Damage: 14 });
  assert.equal(old.id, B.red_wool); assert.equal(old.n, 3);
  const pre = convertStack({ id: 'minecraft:iron_sword', Count: 1, tag: { Damage: 12, Enchantments: [{ id: 'minecraft:sharpness', lvl: 3 }] } });
  assert.equal(pre.id, B.iron_sword); assert.deepEqual(pre.ench, { keen: 3 });
  const cur = convertStack({ id: 'othermod:widget', count: 2 });
  assert.equal(ITEMS[cur.id].name, 'foreign_curio'); assert.equal(cur.mc, 'othermod:widget');
});

function world({ withZip = false } = {}) {
  const chest = { id: 'minecraft:chest', x: 2, y: -60, z: 3, Items: tag.list(TAG.COMPOUND, [{ Slot: tag.byte(0), id: 'minecraft:diamond', count: 5 }, { Slot: tag.byte(26), id: 'minecraft:bread', count: 10 }]) };
  const sign = { id: 'minecraft:sign', x: 4, y: -60, z: 3, front_text: { messages: tag.list(TAG.STRING, ['"Umea"', '{"text":"home"}', '""', '""']) } };
  const fill = (x, y, z) => y === 0 ? 'bedrock' : y < 3 ? 'stone' : y === 3 ? 'grass_block' : y === 4 && x === 2 && z === 3 ? ['chest', { facing: 'north', type: 'single' }] : y === 4 && x === 4 && z === 3 ? ['oak_sign', { rotation: '4' }] : 'air';
  const ow = [];
  for (let lx = 0; lx < 4; lx++) for (let lz = 0; lz < 4; lz++) ow.push({ lx, lz, comp: [1, 2, 3, 4][(lx + lz) & 3], nbt: chunkNBT({ cx: lx, cz: lz, sections: [{ y: -4, fill }], blockEntities: lx + lz === 0 ? [chest, sign] : [] }) });
  ow.push({ lx: 5, lz: 5, nbt: chunkNBT({ cx: 5, cz: 5, sections: [{ y: -4, fill }], status: 'minecraft:carvers' }) });
  const neth = [{ lx: 31, lz: 31, nbt: chunkNBT({ cx: -1, cz: -1, sections: [{ y: 0, fill: (x, y) => y < 5 ? 'netherrack' : y === 5 ? 'glowstone' : 'air' }] }) }];
  const end = [{ lx: 0, lz: 0, nbt: chunkNBT({ cx: 0, cz: 0, sections: [{ y: 3, fill: (x, y) => y < 2 ? 'end_stone' : 'air' }] }) }];
  const player = {
    Pos: tag.list(TAG.DOUBLE, [1.5, -59, 1.5]), Rotation: tag.list(TAG.FLOAT, [tag.float(90), tag.float(10)]), Dimension: 'minecraft:overworld', playerGameType: 1, XpLevel: 12, XpP: tag.float(0.5),
    SelectedItemSlot: 2, Health: tag.float(18), foodLevel: 17,
    Inventory: tag.list(TAG.COMPOUND, [{ Slot: tag.byte(0), id: 'minecraft:diamond_sword', count: 1 }, { Slot: tag.byte(9), id: 'minecraft:oak_planks', count: 64 }, { Slot: tag.byte(103), id: 'minecraft:iron_helmet', count: 1 }, { Slot: tag.byte(100), id: 'minecraft:leather_boots', count: 1 }, { Slot: tag.byte(-106), id: 'minecraft:torch', count: 32 }]),
    EnderItems: tag.list(TAG.COMPOUND, [{ Slot: tag.byte(0), id: 'minecraft:emerald', count: 9 }]),
  };
  const level = gz({ Data: { DataVersion: 3953, Version: { Name: '1.21' }, LevelName: 'Leifs Valley', DayTime: tag.long(30000), Time: tag.long(123456), GameType: 0, WorldGenSettings: { seed: tag.long(-4172144997902289642n) }, SpawnX: 8, SpawnY: -59, SpawnZ: 8, Player: player } });
  const entries = { 'Leifs Valley/level.dat': level, 'Leifs Valley/region/r.0.0.mca': regionFile(ow), 'Leifs Valley/DIM-1/region/r.-1.-1.mca': regionFile(neth), 'Leifs Valley/DIM1/region/r.0.0.mca': regionFile(end) };
  if (withZip) return zipFile(entries);
  return Object.entries(entries).map(([p, u]) => file(p, u));
}

test('import: a small 1.21 world with three realms, a chest, a sign and the player', async () => {
  const rows = [];
  const r = await importWorld(world(), { sink: async (b) => rows.push(...b) });
  assert.equal(r.level.name, 'Leifs Valley'); assert.equal(r.level.seed, '-4172144997902289642'); assert.equal(r.level.time, 6000);
  assert.equal(r.stats.chunks, 18); assert.equal(r.stats.skipped, 1, 'unfinished chunk left to our generator'); assert.equal(r.stats.errors, 0, r.stats.firstError);
  assert.equal(r.stats.coverage, 1); assert.deepEqual(r.stats.unmappedStates, []);
  assert.equal(r.cols[0].length, 32); assert.deepEqual([...r.cols[1]], [-1, -1]); assert.deepEqual([...r.cols[2]], [0, 0]);
  const chest = r.be['0:2,4,3'];
  assert.equal(chest.type, 'chest'); assert.equal(chest.items[0].id, B.skycrystal); assert.equal(chest.items[0].n, 5); assert.equal(chest.items[26].id, B.bread);
  const sign = r.decor.find(([k]) => k === '0:4,4,3')[1];
  assert.equal(sign.kind, 'sign'); assert.deepEqual(sign.text, ['Umea', 'home', '', '']); assert.equal(sign.a, 4);
  const p = r.imported.player;
  assert.deepEqual(p.pos, [1.5, 5, 1.5]); assert.equal(p.mode, 'creative'); assert.equal(p.level, 12); assert.equal(p.sel, 2);
  assert.equal(p.inv[0].id, B.skycrystal_sword); assert.equal(p.inv[9].id, B.oak_planks); assert.equal(p.armor[0].id, B.iron_helmet); assert.equal(p.armor[3].id, B.leather_boots);
  assert.equal(p.offhand[0].id, B.torch); assert.equal(r.imported.ender[0].id, ITEMS[r.imported.ender[0].id].id);
  assert.ok(Math.abs(p.yaw - Math.PI / 2) < 1e-9, 'classic yaw 90 (looking -x) is our yaw pi/2');
  // stored columns: full sections at shifted y; the nether keeps its y
  const ow = rows.find(([d, x, z]) => d === 0 && x === 0 && z === 0)[3];
  assert.equal(ow.lo, 0); const s0 = ow.secs.find(([cy]) => cy === 0);
  const src = new ImportedSource('W', r.cols, { fetch: async (w, list) => new Map(list.map(([d, x, z]) => [colKey(w, d, x, z), rows.find(q => q[0] === d && q[1] === x && q[2] === z)?.[3]]).filter(e => e[1])) });
  assert.ok(s0);
  assert.equal(src.section(0, 0, 0, 0), undefined, 'not prefetched yet');
  await src.prefetch(0, 0, 0);
  assert.ok(src.ready(0, 0, 0));
  assert.equal(src.section(0, 0, 0, 0).get(3 << 8), B.grass);
  assert.equal(src.section(0, 0, 5, 0).get(0), 0, 'above the classic data: air');
  assert.equal(src.section(0, 0, -1, 0), undefined, 'below it: our generator');
  assert.equal(src.section(0, 9, 0, 9), undefined, 'outside the import: our generator');
  assert.equal(src.top(0, 0, 0), 0);
  await src.prefetch(1, -1, -1);
  assert.equal(src.section(1, -1, 0, -1).get(5 << 8), B.sunshard);
});

test('import from a .zip gives the same world', async () => {
  const entries = await zipEntries(world({ withZip: true }));
  assert.equal(entries.length, 4);
  const r = await importWorld(entries, { sink: async () => {} });
  assert.equal(r.stats.chunks, 18); assert.equal(r.be['0:2,4,3'].items[0].n, 5);
});

test('inventories: both kept; what does not fit goes to the spawn chest list', () => {
  const imported = convertPlayer({ Inventory: [{ Slot: 0, id: 'minecraft:stone', count: 3 }, { Slot: 1, id: 'minecraft:dirt', count: 1 }, { Slot: 103, id: 'minecraft:diamond_helmet', count: 1 }], EnderItems: [{ Slot: 0, id: 'minecraft:apple', count: 2 }] });
  const cur = { inv: new Array(36).fill(null).map((_, i) => i === 0 ? null : { id: B.torch, n: 1 }), armor: [{ id: B.iron_helmet, n: 1 }, null, null, null], offhand: [null], level: 30, xp: 3 };
  const { player, overflow } = mergeInventories(cur, imported);
  assert.equal(player.inv[0].id, B.stone, 'own slot when free');
  assert.equal(player.armor[0].id, B.iron_helmet, 'Emberwild armour stays on');
  assert.deepEqual(overflow.map(s => s.id).sort(), [B.dirt, B.skycrystal_helmet, B.apple].sort());
  assert.equal(player.level, 30);
  assert.equal(mergeInventories(null, imported).player.inv[1].id, B.dirt);
});

test('registry: imported blocks 2100-3999, items count down from 3999, no name taken from another package', () => {
  const [a, b] = IMPORTED.blockRange, [c, d] = IMPORTED.itemRange;
  assert.ok(a === 2100 && b < c && d === 3999 && b < 4096);
  assert.deepEqual(REUSED, []);
  for (const id of [...IMPORTED.blocks, ...IMPORTED.items]) assert.equal(B[ITEMS[id].name], id, ITEMS[id].name + ' is ours');
  for (const id of IMPORTED.blocks) { const t = BLOCKS[id]; assert.ok(t && t.tiles, 'block ' + id); }
  assert.ok(IMPORTED.blocks.length > 900);
});

test('readLevel: pre-1.16 RandomSeed and 1.21.5 spawn compound', () => {
  assert.equal(readLevel({ Data: { RandomSeed: 42n, LevelName: 'Old' } }).seed, '42');
  assert.deepEqual(readLevel({ Data: { spawn: { pos: [1, 70, 2] } } }).spawn, [1, 70, 2]);
});

test('stone forms for the deep strata, realm stones and calcite: registered, cut by the stonecutter, stone hardness', () => {
  const outs = id => new Set(cuts(id).map(c => c.out));
  const fams = [['gloomrock', 'polished_gloomrock', 'gloomrock_bricks'], ['umbral_stone', 'polished_umbral_stone', 'umbral_bricks'],
    ['abyssal_basalt', 'polished_abyssal_basalt', 'abyssal_basalt_bricks'], ['primeval_stone', 'polished_primeval_stone', 'primeval_bricks'],
    ['cloudstone', 'polished_cloudstone', 'cloudstone_bricks'], ['cinderstone', 'polished_cinderstone', 'cinderstone_bricks'], ['calcite', 'polished_calcite', 'calcite_bricks']];
  for (const fam of fams) {
    const o = outs(B[fam[0]]);
    for (const m of fam) {
      const st = m.replace(/_bricks$/, '_brick');
      for (const n of [m, st + '_slab', st + '_stairs_0', st + '_wall']) {
        if (n !== fam[0]) assert.ok(B[n] >= 2100, n + ' registered in the import range');
        if (n !== fam[0]) assert.ok(o.has(B[n]), fam[0] + ' cuts into ' + n);
      }
      assert.ok(BLOCKS[B[st + '_stairs_top_2']]?.hidden, st + ' upside-down stairs');
    }
    assert.equal(BLOCKS[B[fam[0] + '_wall']].hardness, BLOCKS[B[fam[0]]].hardness, fam[0] + ' wall hardness');
  }
  assert.equal(hardnessFor('cinderstone_brick_stairs_0'), 2);
  assert.ok(outs(B.palestone).has(B.polished_palestone));
  assert.ok(outs(B.dark_tidestone).has(B.dark_tidestone_wall));
  for (const n of ['duskstone_slab', 'duskstone_stairs_0', 'duskstone_wall']) assert.ok(outs(B.duskstone).has(B[n]), n);
  assert.ok(outs(B.stone).has(B.stone_stairs_0) && outs(B.stone).has(B.carved_stone_bricks));
  for (const [n, from] of [['cracked_gloomrock_bricks', 'gloomrock'], ['cracked_umbral_bricks', 'umbral_stone'], ['cracked_primeval_bricks', 'primeval_stone']]) {
    assert.ok(B[n] >= 2100, n); assert.ok(outs(B[from]).has(B[n]), from + ' cuts into ' + n); assert.equal(BLOCKS[B[n]].hardness, BLOCKS[B[from]].hardness, n);
  }
  for (const n of ['chiseled_tuff_bricks', 'cracked_tuff_bricks']) { assert.ok(B[n] >= 2100, n); assert.equal(BLOCKS[B[n]].hardness, 1.5, n); }
  assert.ok(B.pale_brick_stairs_0 >= 2100 && outs(B.pale_bricks).has(B.pale_brick_stairs_0));
  for (const [mc, ours] of [['chiseled_quartz_block', 'chiseled_quartz'], ['carved_red_sandstone', 'chiseled_red_sandstone'], ['chiseled_polished_blackstone', 'chiseled_soot_stone'], ['chiseled_tuff_bricks', 'chiseled_tuff_bricks']])
    assert.equal(mapState('minecraft:' + mc, {}).id, B[ours], mc);
  assert.equal(mapState('minecraft:stone_stairs', { facing: 'east', half: 'bottom' }).id, B.stone_stairs_0);
});

test('classic building blocks: door art, scaffold, lanterns, blue ice, chiseled bookshelf, per-wood signs, coloured beds, lying logs', async () => {
  const { LANTERNS, BLUE_ICE, SHELF, SIGNS, stripTarget, CLASHES } = await import('../src/content/imported.js');
  const { orientedId } = await import('../src/orient.js');
  const { TEX, BED } = await import('../src/blocks.js');
  const tn = (n, f = 'side') => TEX.names[BLOCKS[B[n]].tiles[f]];
  assert.deepEqual(CLASHES, []);
  assert.equal(tn('pine_door_001'), 'pine_door_top'); assert.equal(tn('pine_door_000'), 'pine_door_bottom'); assert.equal(tn('glimmerwood_trapdoor'), 'glimmerwood_trapdoor');
  assert.equal(tn('cherry_door_001'), 'cherry_planks', 'no door art yet: planks');
  assert.equal(tn('scaffold'), 'scaffold_side'); assert.equal(tn('scaffold', 'top'), 'scaffold_top');
  const m = (n, p) => mapState('minecraft:' + n, p).id;
  assert.equal(m('lantern', { hanging: 'true' }), LANTERNS.hanging); assert.equal(m('lantern', { hanging: 'false' }), LANTERNS.lantern);
  assert.equal(m('soul_lantern', { hanging: 'true' }), LANTERNS.soulHanging); assert.equal(BLOCKS[LANTERNS.soul].light, 10);
  assert.equal(m('blue_ice'), BLUE_ICE); assert.equal(BLOCKS[BLUE_ICE].slip, 0.989);
  const shelf = m('chiseled_bookshelf', { facing: 'south', slot_0_occupied: 'true', slot_3_occupied: 'true', slot_1_occupied: 'false' });
  assert.equal(shelf, SHELF[2]);
  assert.equal(m('chiseled_bookshelf', { facing: 'east', slot_0_occupied: 'true' }), orientedId(SHELF[1], 2));
  assert.equal(m('red_bed', { facing: 'east', part: 'head' }), BED[1][2]);
  assert.equal(m('white_bed', { facing: 'north', part: 'foot' }), orientedId(B.white_cot, 0), 'foot faces away from the head');
  assert.equal(m('white_bed', { facing: 'north', part: 'head' }), orientedId(B.white_cot_head, 1));
  assert.equal(m('oak_log', { axis: 'x' }), orientedId(B.oak_log, 2)); assert.equal(m('oak_log', { axis: 'z' }), orientedId(B.oak_log, 1)); assert.equal(m('oak_log', { axis: 'y' }), B.oak_log);
  assert.equal(m('stripped_spruce_log', { axis: 'x' }), orientedId(B.hewn_pine_log, 2));
  assert.equal(mapItem('minecraft:spruce_sign').id, SIGNS.spruce); assert.equal(ITEMS[SIGNS.spruce].decor, 'sign');
  assert.equal(mapState('minecraft:birch_wall_sign', { facing: 'east' }).decor.item, SIGNS.birch);
  // axe stripping keeps a lying log lying
  assert.equal(stripTarget(B.pine_log), B.hewn_pine_log); assert.equal(stripTarget(orientedId(B.oak_log, 2)), orientedId(B.hewn_oak_log, 2));
  assert.equal(stripTarget(B.stone), undefined);
});

test('chiseled bookshelf: books go in one by one (up to 6, block shows the count), come back out, facing kept', async () => {
  const { SHELF } = await import('../src/content/imported.js');
  const { orientedId } = await import('../src/orient.js');
  const cells = new Map(), bes = new Map(); let held = { id: B.book, n: 3 };
  const pos = [1, 2, 3]; cells.set(pos.join(), orientedId(SHELF[0], 3));
  const game = {
    world: { get: (x, y, z) => cells.get([x, y, z].join()) ?? 0, set: (x, y, z, b) => cells.set([x, y, z].join(), b) },
    blockEntity: (x, y, z, t) => { const k = [x, y, z].join(); if (!bes.has(k)) bes.set(k, { type: t, items: [] }); return bes.get(k); },
    player: { consumeHeld() { if (--held.n <= 0) held = null; }, give: () => 0 }, entities: { dropItem() {} },
  };
  const use = () => BLOCKS[cells.get(pos.join())].onUse({ x: 1, y: 2, z: 3, game, stack: held });
  assert.ok(use()); assert.ok(use());
  assert.equal(cells.get(pos.join()), orientedId(SHELF[2], 3)); assert.equal(bes.get(pos.join()).items.length, 2);
  held = null; assert.ok(use()); assert.equal(cells.get(pos.join()), orientedId(SHELF[1], 3));
  held = { id: B.stone, n: 1 }; assert.equal(use(), false);
});

test('item frames and paintings: 1.17+ entity regions become decor anchors with their records', async () => {
  const frame = { id: 'minecraft:item_frame', TileX: 2, TileY: -59, TileZ: 5, Facing: tag.byte(5), Item: { id: 'minecraft:diamond_sword', count: 1 }, ItemRotation: tag.byte(2) };
  const painting = { id: 'minecraft:painting', TileX: 4, TileY: -58, TileZ: 0, facing: tag.byte(2), variant: 'minecraft:kebab' };
  const ents = regionFile([{ lx: 0, lz: 0, nbt: { DataVersion: 3953, Position: tag.ints([0, 0]), Entities: tag.list(TAG.COMPOUND, [frame, painting]) } }]);
  const files = world().concat([file('Leifs Valley/entities/r.0.0.mca', ents)]);
  const r = await importWorld(files, { sink: async () => {} });
  assert.equal(r.stats.frames, 2);
  assert.deepEqual(r.anchors.map(a => a.join()).sort(), ['0,2,5,5,0', '0,4,6,0,3'].sort());
  const f = r.decor.find(([k]) => k === '0:2,5,5')[1];
  assert.equal(f.kind, 'frame'); assert.equal(f.held.id, B.skycrystal_sword); assert.equal(f.rot, 2); assert.equal(f.a, 0);
  assert.equal(r.decor.find(([k]) => k === '0:4,6,0')[1].kind, 'painting');
});

test('recipes for the new classic blocks; wood doors and trapdoors through the family rule', async () => {
  const { IMPORT_RECIPES } = await import('../src/mcimport/recipes.js');
  const { SIGNS, LANTERNS, BLUE_ICE, SHELF } = await import('../src/content/imported.js');
  const outs = new Set(IMPORT_RECIPES.map(r => r.out));
  for (const id of [SIGNS.spruce, SIGNS.bamboo, LANTERNS.lantern, LANTERNS.soul, BLUE_ICE, SHELF[0], B.scaffold]) assert.ok(outs.has(id), ITEMS[id].name);
  const { familyOutput } = await import('../src/materials.js');
  assert.equal(familyOutput(B.oak_door, [B.pine_planks, B.pine_planks]), B.pine_door);
  assert.equal(familyOutput(B.oak_trapdoor, [B.acacia_planks]), B.acacia_trapdoor);
});

test('import area and resume: only chunks around the player; an interrupted import picks up its finished regions', async () => {
  const full = await importWorld(world(), { sink: async () => {} });
  const near = await importWorld(world(), { sink: async () => {}, radius: 20 });
  assert.ok(near.stats.chunks < full.stats.chunks && near.stats.chunks >= 4, `${near.stats.chunks} of ${full.stats.chunks}`);
  assert.ok(near.be['0:2,4,3'], 'the chest by the player came along');
  // interrupted after the first region (the overworld), then resumed with that part
  const parts = [];
  await assert.rejects(importWorld(world(), { sink: async () => {}, onRegion: async (k, p) => { parts.push([k, structuredClone(p)]); throw new Error('power cut'); } }), /power cut/);
  assert.equal(parts.length, 1);
  let readAgain = 0;
  const rows = [];
  const res = await importWorld(world(), { sink: async (b) => { rows.push(...b); readAgain += b.length; }, resume: parts });
  assert.equal(res.stats.chunks, full.stats.chunks); assert.deepEqual(Object.keys(res.be).sort(), Object.keys(full.be).sort());
  assert.deepEqual([...res.cols[0]].sort(), [...full.cols[0]].sort());
  assert.equal(readAgain, full.stats.chunks - parts[0][1].st.chunks, 'finished regions are not written again');
  assert.ok(res.edges.length > 0 && res.edges.every(e => e.h.length === 256));
});
