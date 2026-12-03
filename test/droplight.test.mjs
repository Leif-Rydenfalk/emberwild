// Dropped items keep the light's hue (Leif v0.53.102/134: cobblestone, iron and everything dropped pink or purple)
import './dom-stub.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { dropLight } from '../src/entities.js';

const lum = c => c[0] * 0.299 + c[1] * 0.587 + c[2] * 0.114;
const chroma = c => [c[0] / lum(c), c[1] / lum(c), c[2] / lum(c)];

test('dim blue night light is lifted to the floor without turning purple', () => {
  const A = [0.06, 0.09, 0.2], c = dropLight(A, [0, 0, 0], 0.5);
  assert.ok(lum(c) >= 0.499, 'readable floor');
  const k = chroma(c), k0 = chroma(A);
  for (let i = 0; i < 3; i++) assert.ok(Math.abs(k[i] - k0[i]) < 1e-6, 'same hue as the light');
  assert.ok(c[2] > c[0] && c[2] > c[1], 'stays blue, not grey-lifted red');
});
test('the old per-channel floor tinted a blue night light purple (red and green lifted, blue left)', () => {
  const c = dropLight([0.02, 0.03, 0.4], [0, 0, 0], 0.5, false);
  assert.equal(c[0], 0.5); assert.equal(c[1], 0.5);
  const n = dropLight([0.02, 0.03, 0.4], [0, 0, 0], 0.5);
  assert.ok(lum(n) > lum(c) * 0.7 && n[2] > n[0] * 10, 'hue kept (red stays far under blue)');
});
test('a bright light is untouched and an unlit cell falls back to a warm-neutral floor', () => {
  assert.deepEqual(dropLight([1.5, 1.4, 1.2], [0.1, 0.1, 0.1], 0.5), [1.5, 1.4, 1.2]);
  const c = dropLight([0, 0, 0], [0, 0, 0], 0.5);
  assert.ok(c[0] === 0.5 && c[1] > c[2]);
});
