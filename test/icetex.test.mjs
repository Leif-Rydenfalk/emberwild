// Packed ice (the frost spires) is calm, close-toned glacier ice, not a white cell net (R132).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installStubs, mapThree } from './smoke.mjs';
installStubs(); mapThree();
await import('../src/blocks.js');
const { painterFor } = await import('../src/textures.js');
const { mulberry, seedFromString } = await import('../src/noise.js');

test('packed ice stays low in contrast, so a spire reads as one body', () => {
  for (let k = 0; k < 4; k++) {
    const name = k ? `packed_ice#${k}` : 'packed_ice', img = new Uint8ClampedArray(1024).fill(255), p = painterFor(name);
    assert.ok(p, name);
    p(img, mulberry(seedFromString(name)), k);
    const L = []; for (let i = 0; i < 1024; i += 4) L.push(img[i] * 0.299 + img[i + 1] * 0.587 + img[i + 2] * 0.114);
    const m = L.reduce((a, b) => a + b) / 256, sd = Math.sqrt(L.reduce((a, b) => a + (b - m) ** 2, 0) / 256);
    assert.ok(sd < 20, `${name} luminance spread ${sd.toFixed(1)}`);
    assert.ok(L.filter((v) => v > m + 30).length < 30, `${name} has a bright lattice`);
  }
});
