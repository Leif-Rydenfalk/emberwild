// Tree generation on the real WorldGen (slow: full chunk columns): chunks agree across borders in any
// generation order, and the flora pass stays inside its time budget (shared box: generous bound).
import test from 'node:test';
import assert from 'node:assert';
import crypto from 'node:crypto';
await import('../src/gameplay_blocks.js');
const F = await import('../src/flora.js');
const { registerOrientations } = await import('../src/orient.js');
registerOrientations();
const { WorldGen } = await import('../src/worldgen.js');

test('real worldgen: chunks agree across borders in any generation order', async () => {
  const h = d => crypto.createHash('md5').update(d).digest('hex');
  const X = 94, Z = -164;   // seed 42 forest
  const A = new WorldGen(42);
  const lone = h(A.generateColumn(0, X + 1, Z));
  (await import('../src/flora/place.js')).resetFloraCaches();
  const B = new WorldGen(42);
  for (const [a, b] of [[X, Z], [X + 2, Z], [X + 1, Z + 1], [X + 1, Z - 1]]) B.generateColumn(0, a, b);
  assert.equal(h(B.generateColumn(0, X + 1, Z)), lone);
});

test('flora pass budget: under 40 ms per 16x16 column in forests (cold caches; old system ~15-23 on the same box)', () => {
  const g = new WorldGen(42); let fl = 0, n = 0;
  const orig = g._floraPass.bind(g); g._floraPass = (...a) => { const t = performance.now(); orig(...a); fl += performance.now() - t; };
  for (const [X, Z] of [[94, -164], [112, -200], [-200, -200], [136, -194]]) for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) { g.generateColumn(0, X + a, Z + b); n++; }
  console.log(`flora ${(fl / n).toFixed(2)} ms per chunk column`);
  assert.ok(fl / n < 40, `${(fl / n).toFixed(1)} ms`);
});
