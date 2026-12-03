// Bark colour (Leif: "the log has no color and looks gray in contrast to the leaves", "the red is just disgusting"):
// every natural, non-pale log paints as a coloured brown — neither grey nor fire red.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installStubs, mapThree } from './smoke.mjs';
installStubs(); mapThree();
const { BLOCKS } = await import('../src/blocks.js'); await import('../src/flora.js');
const { painterFor } = await import('../src/textures.js');
const { FAMILY_DEFS } = await import('../src/flora/materials.js');
const { mulberry, seedFromString } = await import('../src/noise.js');

function mean(name) {
  const img = new Uint8ClampedArray(1024).fill(255);
  painterFor(name)(img, mulberry(seedFromString(name)), 0);
  let r = 0, g = 0, b = 0;
  for (let i = 0; i < 1024; i += 4) { r += img[i] / 256; g += img[i + 1] / 256; b += img[i + 2] / 256; }
  return [r, g, b];
}
const hueSat = ([r, g, b]) => { const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn; let h = 0; if (d) h = mx === r ? ((g - b) / d + 6) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; return [h * 60, mx ? d / mx : 0]; };

test('no natural log is grey or fire red', () => {
  // every *_log block that is registered, not only the flora families: amberwood slipped through as taupe
  const magic = new Set(FAMILY_DEFS.filter((f) => f.magic).map((f) => f.name + '_log').concat('gloam_log', 'veil_log', 'charred_log', 'birch_log', 'frostbirch_log', 'aspen_log'));
  const names = Object.values(BLOCKS).map((d) => d?.name).filter((n) => n && /_log$/.test(n) && !magic.has(n));
  assert.ok(names.includes('amberwood_log') && names.includes('oak_log') && names.length > 18, names.join());
  for (const n of names) {
    const [h, s] = hueSat(mean(n));
    assert.ok(s >= (n === 'bottlewood_log' ? 0.3 : 0.37), `${n} is grey (sat ${s.toFixed(2)})`);
    assert.ok(h >= 14 && h <= 70 || n === 'cherry_log', `${n} hue ${h.toFixed(0)}`);
    assert.ok(!(h < 20 && s > 0.62), `${n} is fire red (hue ${h.toFixed(0)} sat ${s.toFixed(2)})`);
  }
});

test('the dark conifers and broadleaves stay tellable apart', () => {
  const names = ['fir_log', 'larch_log', 'pine_log', 'maple_log', 'mangrove_log'];
  for (let i = 0; i < names.length; i++) for (let j = i + 1; j < names.length; j++) {
    const a = mean(names[i]), b = mean(names[j]), d = Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
    assert.ok(d > 9, `${names[i]} and ${names[j]} look the same (${d.toFixed(1)})`);
  }
});
