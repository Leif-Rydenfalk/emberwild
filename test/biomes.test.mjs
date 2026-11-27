// Biomes v9 (src/terrain/biomes.js), the fast part: classic climate tables, a small sample near spawn,
// Ember/Void biomes, and order-independent decoration (no seams). The 24 km sweeps are in biomes.slow.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { WorldGen, BIOMES, SEA } from '../src/worldgen.js';
import { BY_NAME as B } from '../src/blocks.js';
import * as BG from '../src/terrain/biomes.js';
import { TP } from '../src/terrain/params.js';

const g = new WorldGen(42);

test('classic climate tables pick the classic biome', () => {
  assert.ok(BIOMES.length >= 58, 'classic set installed: ' + BIOMES.length);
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
  assert.equal(BG.classifyName({ ...base, mtn: 0.5 }, 190, -1, 0, -0.3, 0), 'fir_grove');
  assert.equal(BG.classifyName({ ...base, bw: 0.9, Hm: -0.5, V: 0.7 }, 150, -1, 0, 0.8, 0), 'eroded_badlands');
  assert.equal(BG.classifyName({ ...base, sw: 0.9 }, 121, -1, 0, 0.4, 0), 'mangrove_swamp');
  assert.equal(BG.classifyName({ ...base, ws: 0.9, Hm: -0.5 }, 160, -1, 0, -0.3, 0), 'windswept_gravel');
  assert.equal(BG.classifyName({ ...base, C: -0.4 }, 80, SEA, 0, -0.7, 0), 'deep_frozen_ocean');
  assert.equal(BG.classifyName({ ...base, C: 0.01 }, 121, -1, 0, -0.7, 0), 'snowy_beach');
  assert.equal(BG.classifyName({ ...base, C: 0.01, mtn: 0.2 }, 121, -1, 0, 0.1, 0), 'stony_shore');
});

test('a small sample near spawn: many biomes, each in its climate', () => {
  const seen = new Map();
  for (let z = -3072; z < 3072; z += 96) for (let x = -3072; x < 3072; x += 96) {
    const c = g._compute(x, z), n = BIOMES[c.biome].name;
    seen.set(n, (seen.get(n) || 0) + 1);
    if (/frozen|frost_spires|snowy_tundra|snowy_beach/.test(n)) assert.ok(c.T < BG.T_LEVELS[0] + 1e-9, `${n} at T ${c.T}`);
    if (/ocean|river/.test(n)) assert.ok(c.water > c.h, `${n} dry at ${x},${z}`);
    if (/peaks/.test(n) && n !== 'stony_peaks') assert.ok(c.h > 205, `${n} low`);
  }
  assert.ok(seen.size >= 25, `only ${seen.size} biomes near spawn: ${[...seen.keys()].join(' ')}`);
});

test('Ember Realm and Void Isles biomes all occur', () => {
  const em = new Set(), vo = new Set();
  for (let z = -6000; z < 6000; z += 150) for (let x = -6000; x < 6000; x += 150) em.add(BG.emberBiome(g, x, z));
  for (let z = -2000; z < 2000; z += 23) for (let x = -2000; x < 2000; x += 97) vo.add(BG.voidBiome(g, x, z));
  assert.deepEqual([...em].sort(), Object.keys(BG.EMBER_BIOMES).sort());
  assert.deepEqual([...vo].sort(), Object.keys(BG.VOID_BIOMES).sort());
});

test('decoration has no seams: chunk order does not matter', () => {
  // the snowy taiga / grove country north-west of spawn on seed 42 (snow cover, boulders, spires all cross borders)
  let at = null;
  for (let z = -1200; z < 1200 && !at; z += 48) for (let x = -1200; x < 1200 && !at; x += 48) { const n = BIOMES[g._compute(x, z).biome].name; if (/snowy_taiga|fir_grove|frozen_ocean|old_(pine|spruce)_taiga|warm_ocean/.test(n)) at = [x >> 4, z >> 4]; }
  assert.ok(at, 'a decorated biome near spawn');
  // the detail layer (roads, compose/detail.js) plans a road net per world: ~5 s per fresh world on a busy box; off here
  const keep = TP.details; TP.details = false;
  const a = new WorldGen(42), b = new WorldGen(42), P = [[0, 0], [1, 0], [0, 1], [1, 1]];
  const A = P.map(([x, z]) => a.genOverworld(at[0] + x, at[1] + z)), Bv = P.slice().reverse().map(([x, z]) => b.genOverworld(at[0] + x, at[1] + z)).reverse();
  for (let k = 0; k < 4; k++) assert.ok(A[k].every((v, i) => v === Bv[k][i]), `chunk ${k} differs by generation order`);
  TP.details = keep;
  const e1 = new WorldGen(42), e2 = new WorldGen(42), x = e1.genEmber(5, 5); e2.genEmber(6, 5);
  const y = e2.genEmber(5, 5);
  assert.ok(x.every((v, i) => v === y[i]), 'ember order');
});

test('ember forests carry their turf, stalks and growth', () => {
  let found = null;
  for (let z = 0; z < 4000 && !found; z += 48) for (let x = 0; x < 4000 && !found; x += 48) if (BG.emberBiome(g, x, z) === 'emberwood' && BG.emberBiome(g, x + 32, z + 32) === 'emberwood') found = [x >> 4, z >> 4];
  let turf = 0, growth = 0;
  const ids = new Set([B.ember_stalk, B.ember_wart_block, B.ember_roots, B.ember_fungus, B.ember_tendrils]);
  for (let dz = 0; dz < 2; dz++) for (let dx = 0; dx < 2; dx++) for (const v of g.genEmber(found[0] + dx, found[1] + dz)) { if (v === B.ember_turf) turf++; else if (ids.has(v)) growth++; }
  assert.ok(turf > 20 && growth > 5, `emberwood turf ${turf}, growth ${growth}`);
});

test('huge fungi cross chunk borders and stand on their floors', () => {
  let cross = null, ok = 0, all = 0;
  for (let gx = 330; gx < 400 && (!cross || all < 20); gx++) for (let gz = 0; gz < 8; gz++) {
    const f = BG._fungusAt(g, gx, gz, 256);
    if (!f) continue;
    const d = g.genEmber(f.x >> 4, f.z >> 4), i = (f.x & 15) + ((f.z & 15) << 4);
    all++; if (d[i + ((f.y + 1) << 8)] === (f.em ? B.ember_stalk : B.glimmer_stalk)) ok++;
    if (!cross && ((f.x & 15) < 2 || (f.x & 15) > 13)) cross = f;
  }
  assert.ok(all > 0 && ok / all > 0.85, `stems on their planned floors: ${ok}/${all}`);
  const f = cross, side = (f.x & 15) < 2 ? -1 : 1, nb = g.genEmber((f.x >> 4) + side, f.z >> 4), top = f.y + f.hh;
  let n = 0;
  for (let dz = -3; dz <= 3; dz++) for (let dx = -3; dx <= 3; dx++) { const x = f.x + dx; if ((x >> 4) !== (f.x >> 4) + side) continue; const v = nb[(x & 15) + (((f.z + dz) & 15) << 4) + (top << 8)]; if (v === B.ember_wart_block || v === B.glimmer_wart_block || v === B.emberlight) n++; }
  assert.ok(n > 0, 'the cap continues into the neighbouring chunk');
});
