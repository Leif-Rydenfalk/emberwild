// 3D modelled plants (src/plantmodels.js) and ground cover (src/groundcover.js): the classifier, the scan flag the chunk
// shader and the plant layer hand over on, the instance list, the ground families.
import { test } from 'node:test';
import assert from 'node:assert/strict';
await import('../src/gameplay_blocks.js'); await import('../src/flora.js');
const { BY_NAME, BLOCKS } = await import('../src/blocks.js');
const { classify, FAM, PARTS } = await import('../src/plantmodels.js');
const { GROUND, TIERS } = await import('../src/grassfield.js');

test('classifier: every plant kind Leif named gets a model family, the rest stay crosses', () => {
  const fam = (n) => classify(BLOCKS[BY_NAME[n]])?.fam ?? 0;
  for (const n of ['red_mushroom', 'brown_mushroom', 'glowcap', 'spotted_toadstool', 'ink_cap', 'chanterelle', 'glowshroom']) if (BY_NAME[n]) assert.equal(fam(n), FAM.mushroom, n);
  for (const n of ['red_flower', 'yellow_flower', 'bluebell', 'meadow_daisy', 'flower_azure_tulip', 'clump_crimson_daisy_plum_spirelet', 'tall_foxspire']) if (BY_NAME[n]) assert.equal(fam(n), FAM.flower, n);
  for (const n of ['fern', 'wood_fern', 'bracken', 'glowfern', 'fern_with_tan_cap']) if (BY_NAME[n]) assert.equal(fam(n), FAM.fern, n);
  for (const n of ['berry_bush', 'blossom_shrub', 'bramble_bush_2']) if (BY_NAME[n]) assert.equal(fam(n), FAM.bush, n);
  for (const n of ['wheat_3', 'carrots_1', 'potatoes_3', 'beetroots_3', 'cabbages_2', 'ember_wart_3']) if (BY_NAME[n]) assert.equal(fam(n), FAM.crop, n);
  for (const n of ['reeds', 'cattail', 'rush', 'bamboo_shoot']) if (BY_NAME[n]) assert.equal(fam(n), FAM.reed, n);
  for (const n of ['dead_bush', 'withered_shrub']) if (BY_NAME[n]) assert.equal(fam(n), FAM.dead, n);
  for (const n of ['tall_grass', 'tuft_lush_short', 'tallgrass_lush']) if (BY_NAME[n]) assert.equal(fam(n), FAM.tuft, n);
  for (const n of ['hanging_vines', 'oak_sapling', 'fire_0', 'silk_web', 'crystal_cluster', 'tall_foxspire_top', 'kelp', 'grass', 'stone']) if (BY_NAME[n]) assert.equal(fam(n), 0, n + ' stays as it is');
  const glow = classify(BLOCKS[BY_NAME.glowcap]); assert.equal(glow.glow, 1, 'glowing mushrooms are emissive');
  assert.equal(classify(BLOCKS[BY_NAME.wheat_2]).v & 3, 2, 'crop stage in the variant');
  let n = 0; for (const b of BLOCKS) if (classify(b)) n++;
  assert.ok(n > 150, `modelled plant blocks ${n}`);
  assert.ok(PARTS * 12 <= 400, 'vertex budget per plant');
});

test('ground families: every grass-block family has a type (4 bits), tiers carry model / cover radii', () => {
  assert.ok(GROUND.length <= 16);
  const typeOf = (n) => GROUND.findIndex((g) => g && g.names.includes(n));
  for (const n of ['grass', 'moss_block', 'podzol', 'snowy_grass', 'spore_turf', 'violet_turf', 'fungal_turf', 'ember_turf', 'glimmer_turf', 'withered_grass']) assert.ok(typeOf(n) > 0, n);
  assert.equal(typeOf('violet_turf'), typeOf('spore_turf'), 'variants share a family (alt palette)');
  assert.ok(TIERS.full.modelR <= TIERS.full.plantR && TIERS.some.modelR <= TIERS.some.plantR, 'models inside the plant layer');
  assert.ok((2 * TIERS.full.coverR) ** 2 * 4 < 5000, 'ground cover instance budget');
});

test('scan flags modelled stacks and the instance list picks them up', async () => {
  const THREE = await import('../vendor/three.module.js');
  const { Section } = await import('../src/chunkstore.js');
  const { GrassField } = await import('../src/grassfield.js');
  const secs = new Map(); const sec = (cy) => { if (!secs.has(cy)) secs.set(cy, new Section(0)); return secs.get(cy); };
  const put = (x, y, z, id) => sec(y >> 4).set((x & 15) + ((z & 15) << 4) + ((y & 15) << 8), id);
  for (let z = 0; z < 16; z++) for (let x = 0; x < 16; x++) put(x, 100, z, BY_NAME.grass);
  put(3, 101, 3, BY_NAME.red_mushroom); put(5, 101, 5, BY_NAME.tall_grass);
  for (let y = 101; y <= 102; y++) put(7, y, 7, BY_NAME.reeds);
  const chunks = new Map([['0,0', { secs, light: new Map() }]]);
  const u = {}; for (const k of 'time windStr windDir tintMap skyLight ambient keyDir keyRad torchLight fogColor fogNear fogFar exposure toneInline vibOn shadowK shadowTex shadowSize cmask cshadow cdrift ccover cy stormHere cphase windOff stormBias'.split(' ')) u[k] = { value: k === 'keyDir' ? new THREE.Vector3(0.3, 0.9, 0.3).normalize() : 0 };
  const world = { chunks, uniforms: u, key: (cx, cz) => cx + ',' + cz, blockListeners: [], dim: 0, get: () => 0, _light: () => 0xF0 };
  const game = { world, scene: { add() {} }, grass: null, mobile: false, playing: true, camera: { position: new THREE.Vector3(6, 102, 6), fov: 70 } };
  const gf = new GrassField(game); gf.setTier('full');
  assert.ok(gf.scanColumn(0, 0, 102));
  const flag = (x, z) => gf.plantData[((z % gf.S) * gf.S + x) * 16 + 2];
  assert.equal(flag(3, 3) & 16, 16, 'a mushroom is modelled'); assert.equal(flag(3, 3) & 15, 1);
  assert.equal(flag(5, 5) & 16, 16, 'tall grass is modelled (3D blades)'); assert.equal(flag(5, 5) & 15, 1);
  assert.equal(flag(7, 7) & 15, 2, 'the reed stack keeps its count'); assert.equal(flag(7, 7) & 16, 16);
  // the one look draws no 3D plant models (TIERS modelR 0; Leif 2026-11-29: "I love the stylized pixelated foliage ... I don't
  // like the 3D stuff"); the builder stays and is checked with an explicit radius
  gf.models.rebuild(gf); assert.equal(gf.models.R, 0); assert.equal(gf.models.n, 0, 'no 3D models in the one look');
  gf.models.setRadius(16); gf.models.rebuild(gf);
  assert.equal(gf.models.n, 3, 'three modelled plants in range');
  const fams = [gf.models.a1[0], gf.models.a1[4], gf.models.a1[8]].sort(); assert.deepEqual(fams, [FAM.mushroom, FAM.reed, FAM.tuft]);
  assert.ok(gf.cover.instances > 0 && gf.cover.instances === (2 * TIERS.full.coverR) ** 2 * 4);
  gf.setTier('off'); assert.equal(gf.cover.instances, 0); assert.equal(gf.models.R, 0);
});
