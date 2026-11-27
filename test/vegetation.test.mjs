// Per-instance vegetation parameters (src/flora/vegparams.js): deterministic from position, varied (no
// two alike), inside the species' ranges and the block; and dense ground cover in grassy biomes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeWorld } from './flora-world.mjs';
const V = await import('../src/flora/vegparams.js');
const F = await import('../src/flora.js');
const { BLOCKS, BY_NAME: B } = await import('../src/blocks.js');

const sd = a => { const m = a.reduce((x, y) => x + y, 0) / a.length; return Math.sqrt(a.reduce((x, y) => x + (y - m) ** 2, 0) / a.length); };

test('deterministic: same position and plant -> same instance and blades', () => {
  const id = F.PLANTS.tuft_lush_mid;
  const a = Array.from(V.vegInstance(id, 12, 70, -5)), b = Array.from(V.vegInstance(id, 12, 70, -5));
  assert.deepEqual(a, b);
  const x = [], y = []; V.vegBlades(id, 3, 64, 9, x); V.vegBlades(id, 3, 64, 9, y); assert.deepEqual(x, y);
  assert.equal(V.vegSeed(1, 2, 3), V.vegSeed(1, 2, 3)); assert.notEqual(V.vegSeed(1, 2, 3), V.vegSeed(3, 2, 1));
});

test('variety: grass instances spread over their ranges, almost no two alike', () => {
  const id = F.PLANTS.tuft_meadow_mid, s = V.vegSpec(id), H = [], blades = [], keys = new Set();
  for (let i = 0; i < 2000; i++) {
    const x = (i * 7919) % 211 - 100, z = Math.floor(i / 211) * 3 - 20, I = V.vegInstance(id, x, 64, z);
    assert.ok(I[V.I_H] >= s.h[0] && I[V.I_H] <= s.h[1]); assert.ok(I[V.I_BLADES] >= s.blades[0] && I[V.I_BLADES] <= s.blades[1]);
    H.push(I[V.I_H]); blades.push(I[V.I_BLADES]);
    keys.add([I[V.I_H], I[V.I_BLADES], I[V.I_LEAN].toFixed(2), I[V.I_DIR].toFixed(1), I[V.I_HUE].toFixed(1)].join());
  }
  assert.ok(new Set(H).size === s.h[1] - s.h[0] + 1, 'every height occurs');
  assert.ok(sd(H) > 0.8 && sd(blades) > 1, `spread h ${sd(H).toFixed(2)} blades ${sd(blades).toFixed(2)}`);
  assert.ok(keys.size > 1900, `distinct instances ${keys.size}/2000`);
});

test('flowers vary head size and petals around their DNA; tall plants reach two blocks; blades stay in the block', () => {
  const f = F.FLOWERS.find(q => !q.tall), petals = new Set(), heads = new Set();
  for (let i = 0; i < 400; i++) { const I = V.vegInstance(f.id, i, 64, i * 3); petals.add(I[V.I_PETALS]); heads.add(I[V.I_HEAD]); }
  assert.ok(petals.size >= 3 && heads.size >= 2, `petals ${[...petals]} heads ${[...heads]}`);
  const t = F.PLANTS.tallgrass_lush; let max = 0;
  for (let i = 0; i < 300; i++) max = Math.max(max, V.vegInstance(t, i, 64, 0)[V.I_H]);
  assert.ok(max > 24, 'tall grass up to 2 blocks'); assert.equal(V.vegInstance(F.PLANTS.tallgrass_lush_top, 0, 0, 0), null);
  for (const id of [F.PLANTS.tuft_lush_tall, F.PLANTS.fern, f.id, F.PLANTS.berry_bush, B.kelp, B.seagrass].filter(v => v !== undefined)) {
    const out = [], n = V.vegBlades(id, 5, 60, 5, out);
    assert.ok(n >= 1, BLOCKS[id].name);
    for (let b = 0; b < n; b++) { const o = b * V.BLADE_STRIDE; assert.ok(out[o] >= 0 && out[o] <= 16 && out[o + 1] >= 0 && out[o + 1] <= 16, 'base inside'); assert.ok(out[o + 2] >= 1 && out[o + 2] <= 32); }
    const segs = [], I = V.vegInstance(id, 5, 60, 5), k = V.bladeSegments(out, 0, I, segs);
    assert.equal(k, out[2]); assert.ok(segs[(k - 1) * 4 + 3] >= segs[3], 'wind weight grows toward the tip');
  }
});

test('every small plant has a species row; the packed table marks two-block tops', () => {
  const T = V.vegTable();
  for (const n of ['tuft_lush_short', 'tuft_frost_tall', 'fern', 'bracken', 'rush', 'cattail', 'berry_bush', 'blossom_shrub', 'dead_bush', 'tan_cap']) assert.ok(V.vegSpec(F.PLANTS[n]), n);
  for (const n of ['tall_grass', 'reeds', 'seagrass', 'kelp']) if (B[n] !== undefined) assert.ok(V.vegSpec(B[n]), n);
  for (const f of F.FLOWERS) assert.ok(V.vegSpec(f.id), f.name);
  assert.ok(T[F.PLANTS.tallgrass_lush_top * V.SPEC_STRIDE] < 0 && T[F.PLANTS.tuft_lush_short * V.SPEC_STRIDE] === V.KIND.grass);
});

test('ground cover: most open grass in grassy biomes carries a plant', () => {
  const w = makeWorld(9, () => 'plains');
  let grassTop = 0, planted = 0;
  for (let cx = 0; cx < 3; cx++) {
    const { d } = w.chunk(cx, 0);
    for (let z = 0; z < 16; z++) for (let x = 0; x < 16; x++) {
      const s = w.sample(cx * 16 + x, z); if (s.water > s.surfaceY) continue;
      const top = d[x + (z << 4) + (s.surfaceY << 8)], above = d[x + (z << 4) + ((s.surfaceY + 1) << 8)];
      if (top !== B.grass) continue;
      grassTop++; if (above && BLOCKS[above]?.shape !== 'cube') planted++;
    }
  }
  assert.ok(grassTop > 200 && planted / grassTop > 0.6, `${planted}/${grassTop}`);
});

test('sugar cane: common on banks (classic: beside water at its level), 1-4 tall, dense in wetlands', () => {
  let stalks = 0, wrong = 0, maxH = 0;
  for (const bi of ['swamp', 'plains']) {
    const w = makeWorld(4, () => bi);
    for (let cx = 0; cx < 4; cx++) for (let cz = 0; cz < 2; cz++) {
      const { d } = w.chunk(cx, cz);
      for (let z = 0; z < 16; z++) for (let x = 0; x < 16; x++) {
        const wx = cx * 16 + x, wz = cz * 16 + z, s = w.sample(wx, wz), i0 = x + (z << 4);
        let h = 0; while (d[i0 + ((s.surfaceY + 1 + h) << 8)] === B.reeds) h++;
        if (!h) continue;
        stalks++; maxH = Math.max(maxH, h);
        const bank = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([a, b]) => { const o = w.sample(wx + a, wz + b); return o.water > o.surfaceY && o.water >= s.surfaceY && o.surfaceY < s.surfaceY; });
        if (!bank || h > 4) wrong++;
      }
    }
  }
  assert.ok(stalks > 20, 'stalks ' + stalks); assert.equal(wrong, 0); assert.ok(maxH >= 2);
});
