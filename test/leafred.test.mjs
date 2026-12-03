// No tree crown paints red (R058, Leif: "the red is just disgusting"; his report of the day: "the red trees").
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installStubs, mapThree } from './smoke.mjs';
installStubs(); mapThree();
const { BLOCKS } = await import('../src/blocks.js'); await import('../src/flora.js');
const { painterFor, registerTextureVariants } = await import('../src/textures.js');
registerTextureVariants();   // the leaf kit and tint plan, as the atlas gets them
const { mulberry, seedFromString } = await import('../src/noise.js');

test('no leaf tile is a red mass', () => {
  const names = Object.values(BLOCKS).map((d) => d?.name).filter((n) => n && /_leaves(_\d+)?$/.test(n));
  assert.ok(names.length > 20, String(names.length));
  let seen = 0;
  for (const n of names) {
    const p = painterFor(n); if (!p) continue; seen++;
    const img = new Uint8ClampedArray(1024).fill(255); p(img, mulberry(seedFromString(n)), 0);
    let red = 0, all = 0;
    for (let i = 0; i < 1024; i += 4) {
      if (img[i + 3] < 128) continue; all++;
      const r = img[i], g = img[i + 1], b = img[i + 2];
      if (r > 90 && r > g * 1.7 && r > b * 1.5) red++;
    }
    assert.ok(red <= all * 0.1, `${n}: ${red}/${all} red texels`);
  }
  assert.ok(seen > 20, String(seen));
});
