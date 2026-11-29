// Far terrain (LOD) tile sampling: the preview pass (src/lodworker.js samplePreview) against the exact pass
// (sampleTile): same texel layout, exact where it sampled, water never below ground, far cheaper.
import test from 'node:test';
import assert from 'node:assert/strict';
import { N, T, PV, sampler, samplePreview, sampleTile } from '../src/lodworker.js';
import { WorldGen, SEA } from '../src/worldgen.js';

// a synthetic world: rolling hills with a lake below SEA, plain colours (no rock / snow / canopy)
const hills = (x, z) => { const h = SEA + 20 + 15 * Math.sin(x / 90) * Math.cos(z / 70); const wet = h < SEA + 8; return { h: Math.floor(h), r: 0.3, g: 0.6, b: 0.2, water: wet ? SEA + 8 : -1 }; };
const counting = (f) => { const s = (x, z) => { s.n++; return f(x, z); }; s.n = 0; return s; };

test('preview: same layout, exact at its sample points, ~1/16 of the samples', () => {
  const sp = counting(hills), sf = counting(hills);
  const p = samplePreview(sp, 1024, -512, 512, true), f = sampleTile(sf, 1024, -512, 512, true);
  assert.equal(p.data.length, T * T * 4); assert.equal(f.data.length, T * T * 4);
  assert.ok(sp.n <= 18 * 18, `preview samples ${sp.n}`); assert.ok(sf.n >= T * T, `full samples ${sf.n}`);
  assert.ok(sp.n * 10 < sf.n, `preview ${sp.n} vs full ${sf.n} samples`);
  // at every sampled texel the preview's height / water / colour equal the exact tile's (no lift at 8-block cells on bare hills)
  let same = 0, checked = 0;
  for (let j = 0; j < T; j += PV) for (let i = 0; i < T; i += PV) {
    const k = (j * T + i) * 4; checked++;
    if (Math.abs(p.data[k] - f.data[k]) < 0.2 && p.data[k + 1] === f.data[k + 1]) same++;
  }
  assert.ok(same >= checked * 0.95, `${same}/${checked} sampled texels agree`);
});

test('preview: ground never above its water, every texel finite, bounds hold the surface', () => {
  const p = samplePreview(hills, -3000, 7000, 4096, true);
  let lo = 1e9, hi = -1e9;
  for (let k = 0; k < T * T; k++) {
    const h = p.data[k * 4], w = p.data[k * 4 + 1];
    assert.ok(Number.isFinite(h) && Number.isFinite(w) && Number.isFinite(p.data[k * 4 + 2]));
    if (w >= 0) assert.ok(h <= w, `texel ${k}: ground ${h} above water ${w}`);
    lo = Math.min(lo, h); hi = Math.max(hi, Math.max(h, w));
  }
  assert.ok(p.minY <= lo && p.maxY >= hi, `bounds ${p.minY}..${p.maxY} vs ${lo}..${hi}`);
});

test('forests at 8-16 block cells are one canopy layer, never whole-cell crowns at tree height (no giant tree cubes)', () => {
  // flat forest: 12-block trees at 50 % cover -> canopy layer 6 blocks; the old pass made each cell a 7-13 block crown or a gap
  const forest = () => ({ h: SEA + 10, r: 0.3, g: 0.6, b: 0.2, water: -1, canopy: 6, canopyH: 12, cover: 0.5 });
  for (const size of [512, 1024]) {
    const t = sampleTile(forest, 4096, 4096, size, true);
    let lo = 1e9, hi = -1e9;
    for (let k = 0; k < T * T; k++) { lo = Math.min(lo, t.data[k * 4]); hi = Math.max(hi, t.data[k * 4]); }
    assert.ok(hi - lo < 4, `cells ${size / N}: canopy tops ${lo}..${hi} (crowns would spread ~13)`);
    assert.ok(hi < SEA + 11 + 12 * 0.9, `cells ${size / N}: canopy ${hi - SEA - 11} above ground stays under tree height`);
  }
});

test('real worldgen: a preview of a 4 km tile is many times cheaper than the exact tile', () => {
  const gen = new WorldGen(4242), s = sampler(gen, 0);
  let t = performance.now(); samplePreview(s, 4096, 0, 4096, true); const pm0 = performance.now() - t;   // the first touch of a region warms worldgen's region caches
  t = performance.now(); const p = samplePreview(s, 4096, 0, 4096, true); const pm = performance.now() - t;
  t = performance.now(); const f = sampleTile(s, 4096, 0, 4096, true); const fm = performance.now() - t;
  assert.ok(fm > pm * 4, `preview ${pm.toFixed(1)} ms vs exact ${fm.toFixed(1)} ms`);
  assert.ok(fm > pm0 * 1.5, `cold preview ${pm0.toFixed(1)} ms vs exact ${fm.toFixed(1)} ms`);
  for (let k = 0; k < T * T; k++) { const h = p.data[k * 4], w = p.data[k * 4 + 1]; assert.ok(Number.isFinite(h)); if (w >= 0) assert.ok(h <= w); }
  assert.ok(p.maxY >= f.maxY - 2, `preview maxY ${p.maxY} must hold the exact tile's peaks ${f.maxY}`);
  assert.equal(N, 64);
});

test('far entities: provider groups become soldier boxes on the ground, banner for big groups, record layout holds', async () => {
  const { farEntityBoxes, registerFarProvider } = await import('../src/lod/farents.js');
  const { BOX_F } = await import('../src/lod/structures.js');
  registerFarProvider((game, px, pz, range, out) => { out.push({ x: 1000, z: 2000, n: 9, kind: 'patrol', col: [0.5, 0.4, 0.2], colB: [1, 0.8, 0.2], dir: 0.5 }); out.push({ x: 1200, z: 2000, n: 2, kind: 'camp', col: [0.3, 0.3, 0.3], colB: [0.6, 0.1, 0.1] }); out.push({ x: 50, z: 50, n: 4, col: [0.3, 0.3, 0.3], colB: [0.6, 0.1, 0.1] }); });
  const game = { gen: { lodSample: (dim, x, z) => ({ h: x < 100 ? 90 : 130, water: x < 100 ? 120 : -1 }) }, world: { dim: 0 } };   // the group at (50, 50) stands in water: skipped
  const b = farEntityBoxes(game, 0, 0, 5000);
  assert.ok(b && b.length % BOX_F === 0, 'records');
  const n = b.length / BOX_F;
  assert.equal(n, 9 + 2 + 2, `9 soldiers + banner pole + cloth + 2 camp guards, got ${n}`);
  for (let o = 0; o < b.length; o += BOX_F) { assert.ok(b[o + 4] >= 131 && b[o + 5] > b[o + 4], `box ${o / BOX_F} stands on the ground: ${b[o + 4]}..${b[o + 5]}`); assert.ok(Math.hypot(b[o] - 1000, b[o + 1] - 2000) < 12 || Math.hypot(b[o] - 1200, b[o + 1] - 2000) < 6); }
  assert.equal(farEntityBoxes(game, 0, 0, 10), null, 'nothing in range -> null');
});

test('far structures: the coarse pass gives a castle its towers, walls and lights from the plan alone, the exact pass follows', async () => {
  const { structureSteps, coarseSteps, setBlockColours, BOX_F } = await import('../src/lod/structures.js');
  const { BLOCKS } = await import('../src/blocks.js');
  setBlockColours(new Float32Array(BLOCKS.length * 6).fill(0.6));
  const gen = new WorldGen(7), site = gen.st.find(0, 445, 937);   // seed 7: a large castle with its settlement
  assert.ok(site && (site.kind || site.type) === 'castle', 'the test castle exists');
  let it = coarseSteps(gen, site, 8), r, yields = 0; while (!(r = it.next()).done) yields++;
  const C = r.value;
  assert.ok(C && C.boxes.length % BOX_F === 0 && C.boxes.length / BOX_F > 100, `coarse boxes ${C?.boxes?.length / BOX_F}`);
  assert.ok(C.lights && C.lights.length >= 4 * 20, `coarse lights ${C.lights?.length / 4}`);
  assert.ok(yields >= 2, 'the coarse pass yields between its steps (worker slices)');
  let hi = 0; for (let o = 0; o < C.boxes.length; o += BOX_F) { assert.ok(C.boxes[o + 5] > C.boxes[o + 4], 'box has height'); hi = Math.max(hi, C.boxes[o + 5]); }
  assert.ok(hi > 250, `towers rise above the hill (top ${hi})`);   // the castle stands at ~y 233
  // the tile's first structure job: coarse boxes now, more work to come; a later job brings the exact emission
  it = structureSteps(gen, 0, 512, 512, 8, 2); while (!(r = it.next()).done);
  assert.ok(r.value.boxes && r.value.more, 'first job: coarse silhouette, exact pass pending');
  const n0 = r.value.boxes.length;
  it = structureSteps(gen, 0, 512, 512, 8, 2); while (!(r = it.next()).done);
  assert.ok(r.value.boxes.length > n0, `the exact pass has more boxes (${r.value.boxes.length / BOX_F} vs ${n0 / BOX_F})`);
});
