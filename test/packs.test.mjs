// Content packs (src/packs): PNG decoding (palette, RGBA, any size, animated strips), classic resource packs mapped to
// our tiles (tested with the openly licensed PPCE tiles we ship, CC-BY-SA-4.0), our own pack format (textures,
// sounds, structures, lore, mods), data-only safety, stacking order, switching off, and the live tile override.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { BY_NAME as B, TEX } from '../src/blocks.js';
import '../src/gameplay_blocks.js';
import '../src/worldgen.js';
import { registerOrientations } from '../src/orient.js';
import { painterFor, TILE_OVERRIDE } from '../src/textures.js';
import { decodePNG, toTile, encodePNG } from '../src/packs/png.js';
import { mcTileTargets, mcSoundTarget } from '../src/packs/mcmap.js';
import { zipStore } from '../src/packs/zipwrite.js';
import { readPack, PackHost, fnv } from '../src/packs/index.js';
import { zipEntries } from '../src/mcimport/zip.js';
import { LORE } from '../src/story.js';
import { toJSON } from '../src/editor/formats.js';

registerOrientations();
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), PPCE = path.join(ROOT, 'assets/textures/ppce');
const solid = (w, h, rgba) => { const d = new Uint8ClampedArray(w * h * 4); for (let i = 0; i < w * h; i++) d.set(rgba, i * 4); return d; };
const png = (w, h, f) => { const d = new Uint8Array(w * h * 4); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) d.set(f(x, y), (y * w + x) * 4); return encodePNG(w, h, d); };
const unzip = async (u8) => { const m = new Map(); for (const e of await zipEntries(u8)) if (!e.path.endsWith('/')) m.set(e.path, await e.read()); return m; };

test('PNG: our encoder round-trips, PPCE palette PNGs decode, big tiles box-filter to 16, strips give frame 0', () => {
  const p = png(16, 16, (x, y) => [x * 16, y * 16, 128, 255]), d = decodePNG(p);
  assert.equal(d.width, 16); assert.deepEqual([...d.data.slice(4 * 17, 4 * 17 + 4)], [16, 16, 128, 255]);
  const w = decodePNG(fs.readFileSync(path.join(PPCE, 'white_wool.png')));
  assert.equal(w.width, 16); assert.ok(w.data[0] > 150 && w.data[3] === 255, 'wool is light and opaque');
  // 64x64 of 4x4 blocks -> each tile pixel is its block
  const big = decodePNG(png(64, 64, (x, y) => [(x >> 2) * 16, (y >> 2) * 16, 0, 255])), t = toTile(big);
  assert.deepEqual([...t.slice(4 * (3 * 16 + 5), 4 * (3 * 16 + 5) + 4)], [80, 48, 0, 255]);
  // an animated 16x48 strip: frame 0 is red
  const strip = decodePNG(png(16, 48, (x, y) => (y < 16 ? [255, 0, 0, 255] : [0, 0, 255, 255])));
  assert.deepEqual([...toTile(strip).slice(0, 4)], [255, 0, 0, 255]); assert.deepEqual([...toTile(strip, { frame: 2 }).slice(0, 4)], [0, 0, 255, 255]);
  // alpha edges stay crisp
  const cut = toTile(decodePNG(png(32, 32, (x) => (x < 16 ? [0, 255, 0, 255] : [0, 0, 0, 0]))));
  assert.equal(cut[3], 255); assert.equal(cut[15 * 4 + 3], 0);
});

test('classic names map onto our tiles: baked names, same names, faces through the block map, items, sounds', () => {
  assert.deepEqual(mcTileTargets('block', 'white_terracotta'), ['white_fired_clay']);
  assert.ok(mcTileTargets('block', 'stone').includes('stone'));
  const top = mcTileTargets('block', 'oak_log_top'); assert.ok(top.length && top.every(t => t in TEX.index), 'oak_log_top -> ' + top);
  assert.deepEqual(mcTileTargets('block', 'definitely_not_a_block'), []);
  assert.equal(mcSoundTarget('assets/minecraft/sounds/dig/stone2.ogg'), 'dig_stone');
  assert.equal(mcSoundTarget('step/cloth4.ogg'), 'step_wool'); assert.equal(mcSoundTarget('random/explode1.ogg'), 'explosion'); assert.equal(mcSoundTarget('music/menu/x.ogg'), null);
});

// common vanilla (Java) block texture names: every one should reach one of our tiles through the block map
const VANILLA = `stone granite polished_granite diorite polished_diorite andesite polished_andesite deepslate deepslate_top cobbled_deepslate grass_block_top grass_block_side dirt coarse_dirt podzol_top podzol_side rooted_dirt mud cobblestone mossy_cobblestone oak_planks spruce_planks birch_planks jungle_planks acacia_planks dark_oak_planks mangrove_planks cherry_planks bamboo_planks crimson_planks warped_planks bedrock sand red_sand gravel gold_ore iron_ore coal_ore copper_ore diamond_ore emerald_ore lapis_ore redstone_ore deepslate_iron_ore oak_log oak_log_top spruce_log spruce_log_top birch_log birch_log_top jungle_log acacia_log dark_oak_log stripped_oak_log oak_leaves spruce_leaves birch_leaves jungle_leaves acacia_leaves dark_oak_leaves sponge wet_sponge glass tinted_glass lapis_block dispenser_front dropper_front sandstone sandstone_top sandstone_bottom chiseled_sandstone cut_sandstone note_block white_wool red_wool black_wool gold_block iron_block diamond_block emerald_block coal_block copper_block bricks tnt_side tnt_top tnt_bottom bookshelf obsidian crying_obsidian torch crafting_table_top crafting_table_side crafting_table_front farmland farmland_moist furnace_front furnace_side furnace_top furnace_front_on ladder rail snow ice packed_ice blue_ice cactus_side cactus_top clay jukebox_side pumpkin_side pumpkin_top carved_pumpkin jack_o_lantern netherrack soul_sand soul_soil glowstone stone_bricks mossy_stone_bricks cracked_stone_bricks chiseled_stone_bricks melon_side melon_top vine mycelium_top mycelium_side lily_pad nether_bricks end_stone end_stone_bricks quartz_block_side quartz_block_top prismarine prismarine_bricks dark_prismarine sea_lantern hay_block_side hay_block_top terracotta white_terracotta white_concrete white_concrete_powder white_glazed_terracotta red_sandstone magma bone_block_side wheat_stage7 carrots_stage3 potatoes_stage3 water_still lava_still oak_door_top oak_door_bottom oak_trapdoor iron_door_top short_grass tall_grass_top tall_grass_bottom fern dandelion poppy sugar_cane brown_mushroom red_mushroom oak_sapling dead_bush moss_block calcite tuff dripstone_block amethyst_block basalt_side blackstone smooth_stone smooth_stone_slab_side observer_front piston_top piston_side slime_block honey_block_side target_side lantern campfire_log beacon barrel_top composter_side smoker_front blast_furnace_front loom_front cartography_table_top smithing_table_top fletching_table_top stonecutter_top grindstone_side lectern_top bell_body`.split(/\s+/);
test('vanilla block texture names reach our tiles (Leif: texture packs for the block ids)', () => {
  const miss = VANILLA.filter(n => !mcTileTargets('block', n).length);
  assert.ok(miss.length / VANILLA.length < 0.03, `unmapped ${miss.length}/${VANILLA.length}: ${miss.join(' ')}`);
  for (const [mc, ours] of [['furnace_front_on', 'kiln'], ['oak_door_top', null], ['wheat_stage7', null]]) assert.ok(mcTileTargets('block', mc).length, mc + (ours ? ' -> ' + ours : ''));
});

test('a resource pack built from the PPCE tiles we ship maps onto our atlas; scripts and models are ignored', async () => {
  const files = fs.readdirSync(PPCE).filter(f => f.endsWith('.png'));
  const zip = zipStore([
    ['PPCE/pack.mcmeta', JSON.stringify({ pack: { pack_format: 15, description: { text: 'Pixel Perfection CE (fixture)' } } })],
    ['PPCE/LICENSE.txt', 'CC-BY-SA-4.0 Pixel Perfection CE contributors\n'],
    ['PPCE/assets/minecraft/models/block/stone.json', '{}'], ['PPCE/assets/minecraft/evil.js', 'throw 1'],
    ...files.map(f => [`PPCE/assets/minecraft/textures/block/${f}`, fs.readFileSync(path.join(PPCE, f))]),
  ]);
  const p = readPack(await unzip(zip), 'ppce');
  assert.equal(p.kind, 'resource'); assert.equal(p.description, 'Pixel Perfection CE (fixture)'); assert.match(p.licence, /CC-BY-SA/);
  assert.ok(p.tiles.white_wool && p.tiles.white_fired_clay && p.tiles.ladder, 'baked families map');
  const mapped = files.length - p.stats.unmapped.length;
  assert.ok(mapped / files.length > 0.6, `${mapped}/${files.length} PPCE textures mapped (unmapped: ${p.stats.unmapped.slice(0, 8)})`);
  assert.deepEqual([...p.tiles.white_wool], [...toTile(decodePNG(fs.readFileSync(path.join(PPCE, 'white_wool.png'))))]);
  assert.ok(p.stats.ignored >= 1 && ![...p.files?.keys?.() || []].some(k => k.endsWith('.js')), 'the script is never read');
  assert.ok(p.stats.coverage.covered >= 40 && p.stats.coverage.total > 500, 'coverage ' + JSON.stringify(p.stats.coverage));
  console.log('PPCE fixture: mapped', mapped, '/', files.length, 'coverage', JSON.stringify(p.stats.coverage), 'unmapped', p.stats.unmapped.join(' '));
});

test('our pack format: textures by tile name, sounds, structures, lore, mods offered switched off; stacking and switching off', async () => {
  const red = png(16, 16, () => [255, 0, 0, 255]), blue = png(32, 32, () => [0, 0, 255, 255]);
  const hut = toJSON({ w: 1, h: 2, d: 1, ox: 0, oy: 0, oz: 0, data: Int32Array.from([B.stone, B.oak_planks]) }, { name: 'hut' });
  const ours = new Map([
    ['pack.json', new TextEncoder().encode(JSON.stringify({ format: 'emberwild-pack', id: 'red', name: 'Red Stone', author: 'tester', licence: 'CC0-1.0', version: '1' }))],
    ['textures/stone.png', red], ['sounds/step_stone_0.ogg', new Uint8Array([1, 2, 3])], ['structures/hut.json', new TextEncoder().encode(JSON.stringify(hut))],
    ['lore/tablet.json', new TextEncoder().encode(JSON.stringify({ title: 'A Red Tablet', text: ['red'] }))],
    ['mods/redmod.js', new TextEncoder().encode('export default (api) => { globalThis.__redmodRan = true; }')],
  ]);
  const second = new Map([['pack.json', new TextEncoder().encode(JSON.stringify({ format: 'emberwild-pack', id: 'blue', name: 'Blue' }))], ['textures/stone.png', blue]]);
  const game = { mods: { structures: {}, local: new Map(), disabled: new Set(), optIn: new Set() }, ui: { toast() {} } };
  const H = new PackHost(game);
  const p = await H.add(ours, 'red', { persist: false });
  assert.equal(p.author, 'tester'); assert.equal(p.stats.tiles, 1); assert.equal(p.stats.sounds, 1);
  assert.equal(TILE_OVERRIDE.stone[0], 255, 'stone is red now');
  const img = new Uint8ClampedArray(1024); painterFor('stone')(img, () => 0.5, 0); assert.deepEqual([...img.slice(0, 4)], [255, 0, 0, 255], 'the atlas painter uses the pack tile');
  assert.ok(LORE.some(e => e.title === 'A Red Tablet')); assert.ok(game.mods.structures.hut);
  const c = await game.mods.structures.hut.clip(); assert.equal(c.h, 2);
  assert.ok(game.mods.local.has('local:red/redmod.js') && game.mods.disabled.has('local:red/redmod.js'), 'the mod waits switched off'); assert.ok(!globalThis.__redmodRan);
  await H.add(second, 'blue', { persist: false });
  assert.equal(TILE_OVERRIDE.stone[2], 255, 'the later pack wins'); assert.equal(TILE_OVERRIDE.stone[0], 0);
  await H.move('blue', -1); assert.equal(TILE_OVERRIDE.stone[0], 255, 'moved below: red wins again');
  await H.setEnabled('red', false); assert.equal(TILE_OVERRIDE.stone[2], 255); assert.ok(!LORE.some(e => e.title === 'A Red Tablet')); assert.ok(!game.mods.structures.hut);
  await H.remove('blue'); assert.equal(TILE_OVERRIDE.stone, undefined, 'nothing left: our own stone');
  assert.throws(() => readPack(new Map([['x.png', red]])), /not a pack/);
  assert.equal(typeof fnv(red), 'string');
});
