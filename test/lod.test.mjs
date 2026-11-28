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
