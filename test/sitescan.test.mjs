// Site scans without a frame spike (src/sitescan.js): without a worker (node) a box is walked in sub-tiles within a
// time budget per step(), and the union is exactly gen.st.near of the whole box; filters; plain records; one job per key.
import test from 'node:test';
import assert from 'node:assert/strict';
import { SiteScan, tiles, match, plainSite, siteId, SUB } from '../src/sitescan.js';
import '../src/blocks.js';
import '../src/gameplay_blocks.js';
import * as WG from '../src/worldgen.js';

test('tiles cover the box exactly', () => {
  const t = tiles(-300, -100, 300, 200, 128);
  assert.equal(t.length, Math.ceil(600 / 128) * Math.ceil(300 / 128));
  let area = 0; for (const [a, b, c, d] of t) { assert.ok(c > a && d > b && c - a <= 128 && d - b <= 128); area += (c - a) * (d - b); }
  assert.equal(area, 600 * 300);
});
test('match and plainSite', () => {
  assert.ok(match({ kind: 'tomb' }, { kinds: ['tomb'] })); assert.ok(!match({ type: 'ruin' }, { kinds: ['tomb'] }));
  assert.ok(match({ type: 'castle_x' }, { re: [/castle/] })); assert.ok(match({ kind: 'any' }, null));
  const s = { kind: 'tomb', x: 1, z: 2, id: 3, plan: { big: new Array(1e5).fill(1) }, _cache: 1, fn() {}, tags: ['a'], st: { a: 1 } };
  const p = plainSite(s); assert.deepEqual(p, { kind: 'tomb', x: 1, z: 2, id: 3, tags: ['a'], st: { a: 1 } });
});
test('local scan: sliced, budgeted, equal to near() of the whole box, one job per key', () => {
  const gen = new WG.WorldGen(728256663), game = { gen, seed: 728256663 };
  const S = new SiteScan(); let got = null;
  const R = 700, x = 588, z = -1168, f = { re: [/./] };
  assert.ok(S.scan(game, 'k', 0, x - R, z - R, x + R, z + R, f, (l) => { got = l; }));
  assert.ok(!S.scan(game, 'k', 0, 0, 0, 1, 1, f, () => {}), 'a second scan under the same key waits');
  let steps = 0, worst = 0;
  while (!got && steps < 100000) { const t0 = performance.now(); S.step(1.5); worst = Math.max(worst, performance.now() - t0); steps++; }
  assert.ok(got, 'finished');
  assert.ok(steps > 1, 'spread over several steps: ' + steps);
  assert.ok(!S.busy('k'));
  const full = new Set(gen.st.near(0, x - R, z - R, x + R, z + R).map(siteId)), mine = new Set(got.map(siteId));
  assert.equal(mine.size, full.size); for (const k of full) assert.ok(mine.has(k), 'missing ' + k);
  console.log(`  ${steps} steps, worst step ${worst.toFixed(1)} ms, ${got.length} sites (sub-tile ${SUB})`);
});
