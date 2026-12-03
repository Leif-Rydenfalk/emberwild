// The green plants over a lawn sit with the grass block's own green, never neon (R096).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installStubs, mapThree } from './smoke.mjs';
installStubs(); mapThree();
await import('../src/blocks.js'); await import('../src/flora.js');
const { painterFor } = await import('../src/textures.js');
const { mulberry, seedFromString } = await import('../src/noise.js');

const BLOCK = [0x5e, 0xa8, 0x3c];   // textures.js TINT_PLAN grass_top
test('lush and meadow grass and ferns are no brighter or purer than the grass block', () => {
  for (const n of ['tuft_lush_short', 'tuft_lush_mid', 'tuft_lush_tall', 'tuft_meadow_short', 'tuft_meadow_mid', 'tuft_meadow_tall', 'tallgrass_lush_bottom', 'tallgrass_lush_top', 'fern']) {
    const p = painterFor(n); assert.ok(p, n);
    const img = new Uint8ClampedArray(1024).fill(255); p(img, mulberry(seedFromString(n)), 0);
    const m = [0, 0, 0]; let c = 0; for (let i = 0; i < 1024; i += 4) if (img[i + 3] > 40) { m[0] += img[i]; m[1] += img[i + 1]; m[2] += img[i + 2]; c++; }
    const [r, g, b] = m.map((v) => v / c), mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    assert.ok(g <= BLOCK[1] && g > BLOCK[1] * 0.6, `${n} green ${g.toFixed(0)} against the block's ${BLOCK[1]}`);
    assert.ok((mx - mn) / mx <= 0.65, `${n} saturation ${((mx - mn) / mx).toFixed(2)}`);
  }
});
