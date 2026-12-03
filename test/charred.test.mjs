// Charred wood is cold charcoal (R101: his "burning" block was red dots that neither moved nor lit anything).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installStubs, mapThree } from './smoke.mjs';
installStubs(); mapThree();
const { BLOCKS, BY_NAME } = await import('../src/blocks.js'); await import('../src/flora.js');
const { painterFor } = await import('../src/textures.js');
const { mulberry, seedFromString } = await import('../src/noise.js');

test('charred wood shows no ember colour, since it gives no light', () => {
  assert.equal(BLOCKS[BY_NAME.charred_log].light || 0, 0);
  for (const n of ['charred_log', 'charred_log_top']) for (let k = 0; k < 4; k++) {
    const img = new Uint8ClampedArray(1024).fill(255), name = k ? `${n}#${k}` : n, p = painterFor(name);
    if (!p) continue;
    p(img, mulberry(seedFromString(name)), k);
    for (let i = 0; i < 1024; i += 4) assert.ok(img[i] - img[i + 2] < 24, `${name} texel ${i / 4} is warm/ember: ${img[i]},${img[i + 1]},${img[i + 2]}`);
  }
});
