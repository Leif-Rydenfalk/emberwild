// Far terrain (LOD) tile sampling: the preview pass (src/lodworker.js samplePreview) against the exact pass
// (sampleTile): same texel layout, exact where it sampled, water never below ground, far cheaper.
import test from 'node:test';
import assert from 'node:assert/strict';
import { N, T, PV, sampler, samplePreview, sampleTile } from '../src/lodworker.js';
import { WorldGen, SEA } from '../src/worldgen.js';

// a synthetic world: rolling hills with a lake below SEA, plain colours (no rock / snow / canopy)
const hills = (x, z) => { const h = SEA + 20 + 15 * Math.sin(x / 90) * Math.cos(z / 70); const wet = h < SEA + 8; return { h: Math.floor(h), r: 0.3, g: 0.6, b: 0.2, water: wet ? SEA + 8 : -1 }; };
// the largest castle within 3 km of the origin, from the same site list the far-structure preload uses
async function aCastleList(gen) { const { siteList } = await import('../src/lod/structures.js'); return siteList(gen, -3000, -3000, 3000, 3000); }
let castles = null;
const aCastle = (gen) => castles.filter(s => (s.kind || s.type) === 'castle').sort((a, b) => (b.foot || b.r || 0) - (a.foot || a.r || 0))[0] || null;
test.before(async () => { castles = await aCastleList(new WorldGen(7)); });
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
  const gen = new WorldGen(7), site = aCastle(gen);   // the largest castle near spawn (world generation changes: found, not fixed)
  assert.ok(site && (site.kind || site.type) === 'castle', 'a test castle exists');
  let it = coarseSteps(gen, site, 8), r, yields = 0; while (!(r = it.next()).done) yields++;
  const C = r.value;
  assert.ok(C && C.boxes.length % BOX_F === 0 && C.boxes.length / BOX_F > 100, `coarse boxes ${C?.boxes?.length / BOX_F}`);
  assert.ok(C.lights && C.lights.length >= 4 * 20, `coarse lights ${C.lights?.length / 4}`);
  assert.ok(yields >= 2, 'the coarse pass yields between its steps (worker slices)');
  let hi = 0; for (let o = 0; o < C.boxes.length; o += BOX_F) { assert.ok(C.boxes[o + 5] > C.boxes[o + 4], 'box has height'); hi = Math.max(hi, C.boxes[o + 5]); }
  const g0 = gen.col(site.x, site.z).h;
  assert.ok(hi > g0 + 12, `towers rise above the hill (top ${hi}, ground ${g0})`);
  // the tile's first structure job: coarse boxes now, more work to come; a later job brings the exact emission
  const tx = Math.floor(site.x / 512) * 512, tz = Math.floor(site.z / 512) * 512;
  it = structureSteps(gen, tx, tz, 512, 8, 2); while (!(r = it.next()).done);
  assert.ok(r.value.boxes && r.value.more, 'first job: coarse silhouette, exact pass pending');
  const n0 = r.value.boxes.length;
  it = structureSteps(gen, tx, tz, 512, 8, 2); while (!(r = it.next()).done);
  assert.ok(r.value.boxes.length > n0, `the exact pass has more boxes (${r.value.boxes.length / BOX_F} vs ${n0 / BOX_F})`);
});

test('1:1 far structures: a castle comes out as its real blocks in sections, and the chunk mesher meshes them', async () => {
  const { siteSections, siteList } = await import('../src/lod/structures.js');
  const { BLOCKS } = await import('../src/blocks.js');
  const { meshLocal, tablesFor } = await import('../src/editmesh.js');
  const TX = await import('../src/textures.js');
  const gen = new WorldGen(7), site = aCastle(gen);
  assert.ok(site, 'a castle is listed for preloading');
  const t0 = performance.now();
  const it = siteSections(gen, site); let r; while (!(r = it.next()).done);
  const S = r.value, n = S.secs.length / 3, ms = performance.now() - t0;
  assert.ok(S && n > 10 && S.ids.length === n * 4096, `sections ${n}`);
  let solid = 0, kinds = new Set();
  for (const b of S.ids) if (b) { solid++; kinds.add(b); }
  assert.ok(solid > 5000 && kinds.size > 5, `${solid} blocks of ${kinds.size} kinds`);
  // mesh the section with the most blocks, as farstruct.js does (full sky light outdoors)
  const look = new Map(); for (let i = 0; i < n; i++) look.set(S.secs[i * 3] + ',' + S.secs[i * 3 + 1] + ',' + S.secs[i * 3 + 2], i * 4096);
  const getId = (x, y, z) => { const o = look.get((x >> 4) + ',' + (y >> 4) + ',' + (z >> 4)); return o === undefined ? 0 : S.ids[o + (x & 15) + ((z & 15) << 4) + ((y & 15) << 8)]; };
  let best = 0, bn = -1; for (let i = 0; i < n; i++) { let c = 0; for (let k = 0; k < 4096; k++) if (S.ids[i * 4096 + k]) c++; if (c > bn) { bn = c; best = i; } }
  const tb = tablesFor(BLOCKS, TX.COLS || 32, TX.ATLAS_ROWS || TX.COLS || 32);
  const m = meshLocal(getId, () => 240, S.secs[best * 3], S.secs[best * 3 + 1], S.secs[best * 3 + 2], tb, 0);
  assert.ok(m && m.opaque && m.opaque.v >= 4 * 50, `opaque quads ${m?.opaque?.v / 4}`);
  console.log(`  castle: ${n} sections, ${solid} blocks, emitted in ${Math.round(ms)} ms; densest section ${m.opaque.v / 4} quads`);
});

test('far detail levels: the real castle at 1, 2, 4, 8 blocks per cell, far fewer faces each step, chunk tags in its sections', async () => {
  const { siteSections } = await import('../src/lod/structures.js');
  const { setupBlocks, meshSource, siteSource } = await import('../src/lod/farmesh.js');
  const { siteLevel } = await import('../src/lodworker.js');
  setupBlocks([], null);
  const gen = new WorldGen(7), site = aCastle(gen);
  const it = siteSections(gen, site); let r; while (!(r = it.next()).done);
  const S = r.value, q = {};
  for (const f of [1, 2, 4, 8]) {
    const m = meshSource(siteSource(S), f, S.x0, S.z0);
    assert.ok(m && m.quads > 0, `level ${f} has faces`);
    q[f] = m.quads;
    const p = m.opaque;
    for (let v = 0; v < p.v; v += 97) {
      const cx = p.fc[v * 2], cz = p.fc[v * 2 + 1], x = p.pos[v * 3] + S.x0, z = p.pos[v * 3 + 2] + S.z0;
      assert.ok(Math.abs(cx * 16 + 8 - x) <= 8 + f && Math.abs(cz * 16 + 8 - z) <= 8 + f, `vertex ${v} at ${x},${z} tagged chunk ${cx},${cz}`);
    }
  }
  console.log(`  castle quads by level: ${JSON.stringify(q)}`);
  assert.ok(q[2] < q[1] * 0.4 && q[4] < q[2] * 0.4 && q[8] < q[4] * 0.5, `levels thin out: ${JSON.stringify(q)}`);
  assert.ok(q[4] * 2 < 60000, `beyond 1 km under 60 k triangles: ${q[4] * 2}`);
  // levels by distance with hysteresis
  assert.equal(siteLevel(100), 1); assert.equal(siteLevel(700), 2); assert.equal(siteLevel(1500), 4); assert.equal(siteLevel(5000), 8);
  assert.equal(siteLevel(420, 1), 1, 'just past the edge keeps its level'); assert.equal(siteLevel(470, 1), 2);
});

test('surface ring: a patch of real generated blocks (trees, ground), cached run-length coded, meshed at 1, 2, 4 blocks per cell', async () => {
  const { setupBlocks, meshSource } = await import('../src/lod/farmesh.js');
  const { patchSteps, patchSource, rle, unrle, PATCH } = await import('../src/lod/surfgen.js');
  const { BLOCKS } = await import('../src/blocks.js');
  setupBlocks([], null);
  const gen = new WorldGen(7);
  const it = patchSteps(gen, 2, 1); let r, y = 0; while (!(r = it.next()).done) y++;
  const P = r.value;
  assert.ok(P && P.H > 4 && P.grid.length === PATCH * PATCH * P.H && y >= 16, `patch ${P?.H} high, ${y} slices`);
  // what chunk generation makes is there: the ground's top block and, in this forest, logs and leaves
  const names = new Set(); for (const b of P.grid) if (b) names.add(BLOCKS[b]?.name);
  assert.ok([...names].some(n => /log/.test(n)) && [...names].some(n => /leaves/.test(n)), `trees in the patch: ${[...names].slice(0, 12)}`);
  const k = 10 * PATCH + 20, top = P.tOpq[k], col = gen.col(2 * PATCH + 20, PATCH + 10);
  assert.ok(Math.abs(top - col.h) <= 1 || col.water > col.h, `ground ${top} = terrain ${col.h}`);
  const R = rle(P.grid), back = unrle(R, P.grid.length);
  assert.ok(R.length < P.grid.length / 3, `run-length coded ${R.length * 2} B of ${P.grid.length * 2}`);
  for (let i = 0; i < back.length; i += 7) assert.equal(back[i], P.grid[i]);
  const q = {};
  for (const f of [1, 2, 4]) { const m = meshSource(patchSource(P, gen), f, 2 * PATCH, PATCH); assert.ok(m && m.quads > 100, `level ${f}`); q[f] = m.quads; }
  console.log(`  surface patch quads by level: ${JSON.stringify(q)}`);
  assert.ok(q[1] < 40000 && q[2] < q[1] * 0.4 && q[4] < q[2] * 0.45, `levels thin out: ${JSON.stringify(q)}`);
});

test('surface ring light: the chunk lighting over the patch and its neighbours (sky from above, every emitter in RGB)', async () => {
  const { setupBlocks, meshSource } = await import('../src/lod/farmesh.js');
  const { patchSteps, patchSource, patchLight, PATCH, LM } = await import('../src/lod/surfgen.js');
  const { BLOCKS } = await import('../src/blocks.js');
  setupBlocks([], null);
  const gen = new WorldGen(7);
  const it = patchSteps(gen, 2, 1); let r; while (!(r = it.next()).done);
  const P = r.value;
  // a lantern placed on the ground at the patch's west edge: its light must reach across into the neighbour margin
  const lamp = BLOCKS.find(d => d && /lantern/.test(d.name) && d.light >= 10);
  const k = 20 * PATCH + 0, y = P.tOpq[k] + 1; P.grid[(y - P.y0) * PATCH * PATCH + k] = lamp.id;
  const lit = patchLight(P, () => null, gen);
  const at = (wx, wy, wz) => lit.L[(wx - lit.ox) + (wz - lit.oz) * lit.RX + (wy - lit.y0) * lit.RX * lit.RX];
  const x = 2 * PATCH, z = PATCH + 20;
  assert.equal(at(x + 5, lit.y0 + lit.RY - 1, z) >> 12, 15, 'open sky above is 15');
  const v = at(x, y, z), vEdge = at(x - 2, y, z);
  assert.ok((v >> 8 & 15) >= 10 && (vEdge >> 8 & 15) >= 7, `lamp light ${(v >> 8) & 15}, 2 blocks over the border ${(vEdge >> 8) & 15}`);
  assert.ok(lit.lights && [...lit.lights].some((v, i) => i % 5 === 4 && v === lamp.id), 'the lamp is a light point');
  const m = meshSource(patchSource(P, gen, lit), 1, x, PATCH);
  let warm = 0; for (let i = 0; i < m.opaque.lt.length; i += 4) if (m.opaque.lt[i + 1] > m.opaque.lt[i + 3] + 2) warm++;
  assert.ok(warm > 0, `faces lit warm by the lamp: ${warm}`);
  assert.equal(LM, 15);
});

test('far tile encoding: flat-lit coplanar faces merge into one rectangle whose tile-local uv repeats the tile', async () => {
  const { mergeQuads } = await import('../src/lod/farmesh.js');
  // a 3 x 2 patch of +y faces at y 5 (tile 7, sky 15), plus one face with an AO gradient that must stay single
  const quads = [];
  for (let z = 0; z < 2; z++) for (let x = 0; x < 3; x++) quads.push([x, z, 255]);
  quads.push([5, 5, 200]);
  const n = quads.length, pos = new Float32Array(n * 12), uv = new Float32Array(n * 8), lt = new Uint8Array(n * 16).fill(0), fx = new Uint8Array(n * 8), tile = new Uint16Array(n * 4).fill(7);
  quads.forEach(([x, z, sh], q) => {
    const C = [[0, 1, 0, 0], [1, 1, 1, 0], [1, 0, 1, 1], [0, 0, 0, 1]];
    C.forEach(([dx, dz, u, v], j) => { const k = q * 4 + j; pos.set([x + dx, 5, z + dz], k * 3); uv.set([u, v], k * 2); lt[k * 4] = 255; fx[k * 2] = q === n - 1 && j === 0 ? 120 : sh; });
  });
  const m = mergeQuads({ v: n * 4, pos, uv, lt, fx, tile }, 0, 0, 1);
  assert.equal(m.v / 4, 2, 'six faces -> one rectangle, the shaded one stays');
  const xs = [], us = [];
  for (let k = 0; k < m.v; k++) if (m.fx[k * 2] === 255) { xs.push(m.pos[k * 3]); us.push(m.uv[k * 2]); }
  assert.equal(Math.max(...xs) - Math.min(...xs), 3); assert.equal(Math.max(...us) - Math.min(...us), 3, 'uv spans 3 tiles');
});
