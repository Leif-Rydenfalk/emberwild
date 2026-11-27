// Biomes v9 slow sweeps (npm run test:slow): every biome in a 24 km square, climate checks on 150k columns,
// ocean life in each ocean kind, and order-independent decoration in four biome kinds. Each new area's first
// chunk costs ~1 s (structure and composition planning), so this file takes a few minutes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { WorldGen, BIOMES, SEA } from '../src/worldgen.js';
import { BY_NAME as B } from '../src/blocks.js';
import * as BG from '../src/terrain/biomes.js';
import { TP } from '../src/terrain/params.js';

const g = new WorldGen(42);
// one coarse sample of a 24 x 24 km square (about 150k columns), shared by the tests below
const S = new Map();
const sample = () => {
  if (S.size) return S;
  for (let z = -12288; z < 12288; z += 64) for (let x = -12288; x < 12288; x += 64) {
    const c = g._compute(x, z), n = BIOMES[c.biome].name;
    let e = S.get(n); if (!e) S.set(n, e = []);
    if (e.length < 400) e.push(c);
  }
  return S;
};

test('every overworld biome generates in a 24 km sample', () => {
  const s = sample(), missing = BIOMES.map(b => b.name).filter(n => !s.has(n) && n !== 'shadow_vale');
  assert.deepEqual(missing, []);
  assert.ok(BIOMES.length >= 58, 'classic set installed: ' + BIOMES.length);
});

test('classic climate tables pick the classic biome', () => {
  // [temperature][humidity] middle table and its weirdness variants
  assert.equal(BG.middleBiome(2, 0, false), 'flower_forest');
  assert.equal(BG.middleBiome(2, 0, true), 'sunflower_plains');
  assert.equal(BG.middleBiome(2, 3, true), 'old_birch_forest');
  assert.equal(BG.middleBiome(0, 0, true), 'frost_spires');
  assert.equal(BG.middleBiome(1, 4, true), 'old_pine_taiga');
  assert.equal(BG.middleBiome(1, 4, false), 'old_spruce_taiga');
  assert.equal(BG.middleBiome(3, 4, true), 'bamboo_thicket');
  assert.equal(BG.middleBiome(3, 3, true), 'sparse_rainforest');
  assert.equal(BG.plateauBiome(2, 1, true), 'cherry_grove');
  assert.equal(BG.plateauBiome(3, 0, false), 'savanna_plateau');
  assert.equal(BG.oceanBiome(4, false), 'warm_ocean');
  assert.equal(BG.oceanBiome(0, true), 'deep_frozen_ocean');
  const base = { isle: 0, C: 0.3, T: 0, Hm: 0, V: 0.2, E: 0, mtn: 0, rt: 99, bw: 0, dw: 0, sw: 0, pl: 0, ws: 0 };
  assert.equal(BG.classifyName({ ...base, mtn: 0.6, V: -0.3 }, 230, -1, 0, -0.1, 0), 'jagged_peaks');
  assert.equal(BG.classifyName({ ...base, mtn: 0.6, V: 0.3 }, 230, -1, 0, -0.1, 0), 'snowy_peaks');
  assert.equal(BG.classifyName({ ...base, mtn: 0.6 }, 230, -1, 0, 0.5, 0), 'stony_peaks');
  assert.equal(BG.classifyName({ ...base, bw: 0.9, Hm: -0.5, V: 0.7 }, 150, -1, 0, 0.8, 0), 'eroded_badlands');
  assert.equal(BG.classifyName({ ...base, sw: 0.9 }, 121, -1, 0, 0.4, 0), 'mangrove_swamp');
  assert.equal(BG.classifyName({ ...base, ws: 0.9, Hm: -0.5 }, 160, -1, 0, -0.3, 0), 'windswept_gravel');
  assert.equal(BG.classifyName({ ...base, C: -0.4 }, 80, SEA, 0, -0.7, 0), 'deep_frozen_ocean');
  assert.equal(BG.classifyName({ ...base, C: 0.01 }, 121, -1, 0, -0.7, 0), 'snowy_beach');
});

test('sampled biomes sit in their climate and terrain', () => {
  const s = sample(), get = n => s.get(n) || [];
  for (const n of ['frozen_ocean', 'deep_frozen_ocean', 'frozen_river', 'snowy_tundra', 'frost_spires', 'snowy_beach']) for (const c of get(n)) assert.ok(c.T < BG.T_LEVELS[0] + 1e-9, `${n} at T ${c.T}`);
  for (const n of ['warm_ocean']) for (const c of get(n)) assert.ok(c.T >= BG.T_LEVELS[3], `${n} at T ${c.T}`);
  for (const n of ['savanna', 'savanna_plateau', 'rainforest', 'bamboo_thicket', 'sparse_rainforest', 'mangrove_swamp']) for (const c of get(n)) assert.ok(c.T >= BG.T_LEVELS[2] - 0.05, `${n} at T ${c.T}`);
  for (const n of ['ocean', 'deep_ocean', 'warm_ocean', 'lukewarm_ocean', 'cold_ocean', 'frozen_ocean', 'river']) for (const c of get(n)) assert.ok(c.water > c.h, `${n} dry at ${c.x},${c.z}`);
  for (const n of ['plains', 'desert', 'forest', 'meadow', 'cherry_grove', 'jagged_peaks']) for (const c of get(n)) assert.ok(c.water <= c.h || c.lake || c.h >= SEA - 1, `${n} under the sea at ${c.x},${c.z}`);   // lakes keep the land biome
  for (const c of get('jagged_peaks').concat(get('snowy_peaks'))) assert.ok(c.h > 205, 'peaks are high');
  for (const c of get('deep_ocean').concat(get('deep_cold_ocean'))) assert.ok(c.h < SEA - 28, 'deep oceans are deep');
});

test('Ember Realm and Void Isles biomes all occur', () => {
  const em = new Set(), vo = new Set();
  for (let z = -6000; z < 6000; z += 40) for (let x = -6000; x < 6000; x += 40) { em.add(BG.emberBiome(g, x, z)); }
  for (let z = -2000; z < 2000; z += 7) for (let x = -2000; x < 2000; x += 61) vo.add(BG.voidBiome(g, x, z));
  assert.deepEqual([...em].sort(), Object.keys(BG.EMBER_BIOMES).sort());
  assert.deepEqual([...vo].sort(), Object.keys(BG.VOID_BIOMES).sort());
});

// a chunk inside a sampled patch of biome n
const chunkOf = n => { const c = sample().get(n).find(c => [[16, 0], [-16, 0], [0, 16], [0, -16]].every(([a, b]) => g.col(c.x + a, c.z + b).biome === c.biome)) || sample().get(n)[0]; return [c.x >> 4, c.z >> 4]; };
const count = (d, ids) => { const set = new Set(ids.filter(v => v !== undefined)); let k = 0; for (const v of d) if (set.has(v)) k++; return k; };

test('ocean life: reefs in warm water, kelp in cold, ice on frozen seas', () => {
  const near = (n, ids, r = 2) => { const [cx, cz] = chunkOf(n); let k = 0; for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) k += count(g.genOverworld(cx + dx, cz + dz), ids); return k; };
  assert.ok(near('warm_ocean', [B.tube_reef_block, B.brain_reef_block, B.bubble_reef_block, B.fire_reef_block, B.horn_reef_block]) > 0, 'reef blocks');
  assert.ok(near('cold_ocean', [B.kelp, B.seagrass, B.tall_seagrass]) > 0, 'kelp or seagrass');
  assert.ok(near('frozen_ocean', [B.ice, B.packed_ice], 1) > 0, 'frozen sea ice');
  assert.ok(near('frost_spires', [B.packed_ice], 1) > 0, 'frost spires');
});

test('decoration has no seams: chunk order does not matter', () => {
  const keep = TP.details; TP.details = false;   // the road net (compose/detail.js) costs ~5 s per fresh world
  for (const n of ['frost_spires', 'frozen_ocean', 'old_spruce_taiga', 'warm_ocean']) {
    const [cx, cz] = chunkOf(n);
    const a = new WorldGen(42), b = new WorldGen(42);
    const A = [[0, 0], [1, 0], [0, 1], [1, 1]].map(([x, z]) => a.genOverworld(cx + x, cz + z));
    const Bv = [[1, 1], [0, 1], [1, 0], [0, 0]].map(([x, z]) => b.genOverworld(cx + x, cz + z)).reverse();
    for (let k = 0; k < 4; k++) assert.ok(A[k].every((v, i) => v === Bv[k][i]), `${n} chunk ${k} differs by order`);
  }
  TP.details = keep;
  const e1 = new WorldGen(42), e2 = new WorldGen(42);
  const x = e1.genEmber(5, 5); e2.genEmber(6, 5); const y = e2.genEmber(5, 5); assert.ok(x.every((v, i) => v === y[i]), 'ember order');
});

test('ember forests carry their turf, stalks and lights', () => {
  let found = null;
  for (let z = 0; z < 4000 && !found; z += 48) for (let x = 0; x < 4000 && !found; x += 48) if (BG.emberBiome(g, x, z) === 'emberwood') found = [x >> 4, z >> 4];
  let turf = 0, other = 0;
  for (let dz = 0; dz < 2; dz++) for (let dx = 0; dx < 2; dx++) { const d = g.genEmber(found[0] + dx, found[1] + dz); turf += count(d, [B.ember_turf]); other += count(d, [B.ember_stalk, B.ember_wart_block, B.ember_roots, B.ember_fungus, B.ember_tendrils]); }
  assert.ok(turf > 20 && other > 5, `emberwood turf ${turf}, growth ${other}`);
});
