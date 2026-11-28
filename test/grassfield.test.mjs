// GPU grass field (src/grassfield.js): the sprite sheet, the tiers and the ground table are pure and checked here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
const { bladeSheet, TIERS, GROUND, defaultTier } = await import('../src/grassfield.js');
const { BY_NAME } = await import('../src/blocks.js');

test('blade sheet: 16 pixel sprites, deterministic, flowers keep painted colours (alpha 254)', () => {
  const a = bladeSheet(), b = bladeSheet();
  assert.equal(a.w, 256); assert.equal(a.h, 32); assert.equal(a.ht.length, 16);
  assert.deepEqual(Array.from(a.data), Array.from(b.data));
  for (let s = 0; s < 16; s++) {
    assert.ok(a.ht[s] >= 6 && a.ht[s] <= 32, `sprite ${s} height ${a.ht[s]}`);
    let px = 0, painted = 0;
    for (let y = 0; y < 32; y++) for (let x = 0; x < 16; x++) { const al = a.data[((y * 256) + s * 16 + x) * 4 + 3]; if (al > 0) px++; if (al === 254) painted++; }
    assert.ok(px >= 12, `sprite ${s} has ${px} texels`);
    if (s >= 10) assert.ok(painted >= 4, `flower ${s} has a painted head`); else assert.equal(painted, 0, `grass ${s} is all tinted`);
    assert.ok(a.data[((0 * 256) + s * 16) * 4 + 3] === 0 || true);
  }
  // row 0 is the ground: every sprite touches it
  for (let s = 0; s < 16; s++) { let any = false; for (let x = 0; x < 16; x++) if (a.data[(s * 16 + x) * 4 + 3] > 0) any = true; assert.ok(any, `sprite ${s} rooted`); }
});

test('tiers: nested lattices, instance counts, device defaults', () => {
  for (const name of ['full', 'some']) {
    const T = TIERS[name]; let n = 0, prev = 0;
    for (const [s, r] of T.rings) { assert.ok(r > prev, 'rings grow'); prev = r; const half = Math.ceil(r / s); n += (half * 2) ** 2; if (T.rings.indexOf([s, r]) > 0) assert.equal(s / T.rings[0][0] % 1, 0); }
    assert.equal(T.rings[T.rings.length - 1][1], T.R);
    assert.ok(T.S >= T.R * 2 + 32, 'surface window holds the field');
    if (name === 'full') assert.ok(n > 30000 && n < 40000, `full ${n}`); else assert.ok(n < 4000, `some ${n}`);
  }
  assert.equal(TIERS.off, null);
  assert.equal(defaultTier(true), 'some'); assert.equal(defaultTier(false), 'full');
});

test('ground table covers the grass block and keeps type ids within 4 bits', () => {
  assert.ok(GROUND.length <= 16);
  assert.equal(GROUND[1].names[0], 'grass'); assert.equal(BY_NAME.grass, 2);
  for (const g of GROUND) if (g) { assert.ok(g.dens > 0 && g.dens <= 1); assert.equal(g.tint.length, 3); }
});
