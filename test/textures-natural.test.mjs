// Natural, non-repeating nature textures (Leif 2026-12-03: "texture obviously repeats", "no one pixel snow features, maybe 2x2").
// node --test test/textures-natural.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { installStubs, mapThree } from './smoke.mjs';
installStubs(); mapThree();
const { painterFor } = await import('../src/textures.js');
const { mulberry, seedFromString } = await import('../src/noise.js');
const paint = (n, k = 0) => { const nm = k ? `${n}#${k}` : n, img = new Uint8ClampedArray(1024).fill(255); painterFor(nm)(img, mulberry(seedFromString(nm)), k); return img; };
const rgb = (img, x, y) => { const i = ((y & 15) * 16 + (x & 15)) * 4; return `${img[i]},${img[i + 1]},${img[i + 2]}`; };
const lum = (img, x, y) => { const i = ((y & 15) * 16 + (x & 15)) * 4; return img[i] * 0.3 + img[i + 1] * 0.59 + img[i + 2] * 0.11; };

test('snow has no one-pixel features: nearly every pixel belongs to a 2x2-or-larger run', () => {
  for (let k = 0; k < 4; k++) {
    const img = paint('snow_block', k); let lone = 0;
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { const c = rgb(img, x, y); if (c !== rgb(img, x + 1, y) && c !== rgb(img, x - 1, y) && c !== rgb(img, x, y + 1) && c !== rgb(img, x, y - 1)) lone++; }
    assert.ok(lone <= 12, `snow variant ${k}: ${lone} lone pixels`);
  }
});

test('dirt and sand carry no broad blobs: block means of 8x8 quadrants stay close (the repeat is invisible), grain is present', () => {
  for (const n of ['dirt', 'sand']) for (let k = 0; k < 4; k++) {
    const img = paint(n, k), q = [0, 0, 0, 0];
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) q[(y >> 3) * 2 + (x >> 3)] += lum(img, x, y) / 64;
    const spread = Math.max(...q) - Math.min(...q);
    assert.ok(spread < 14, `${n}#${k}: quadrant means differ by ${spread.toFixed(1)}`);
    const seen = new Set(); for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) seen.add(rgb(img, x, y));
    assert.ok(seen.size >= 6, `${n}#${k}: only ${seen.size} colours`);
  }
});

test('flowers: each plant tile has distinct species silhouettes, not one daisy recoloured', () => {
  for (const n of ['red_flower', 'yellow_flower', 'bluebell']) {
    const shapes = new Set();
    for (let k = 0; k < 4; k++) { const img = paint(n, k); let s = ''; for (let i = 3; i < 1024; i += 4) s += img[i] > 40 ? '1' : '0'; shapes.add(s); }
    assert.ok(shapes.size >= 4, `${n}: ${shapes.size} distinct silhouettes of 4`);
  }
});

test('ice is see-through with long fractures that wrap', () => {
  const img = paint('ice'); let bright = 0, tr = 0;
  for (let i = 0; i < 256; i++) { if (img[i * 4 + 3] < 200) tr++; if (img[i * 4] > 220 && img[i * 4 + 3] > 200) bright++; }
  assert.ok(tr > 180, `translucent body ${tr}`); assert.ok(bright >= 14, `fracture pixels ${bright}`);
});
