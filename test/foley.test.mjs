// The physical-model foley (src/foley/mechanics.js): finite, bounded, ends silent, seeded variants, struck-body shape.
import test from 'node:test';
import assert from 'node:assert/strict';
import { FOLEY, woodBreak, crossbowLoad } from '../src/foley/mechanics.js';
const rms = (x, a, b) => Math.sqrt(x.slice(a, b).reduce((s, v) => s + v * v, 0) / (b - a));
test('every foley sound is finite, bounded, fades out and varies with the seed', () => {
  for (const [name, fn] of Object.entries(FOLEY)) for (const sr of [32000, 48000]) {
    const a = fn(sr, 1), b = fn(sr, 2), again = fn(sr, 1);
    assert.ok(a.every(Number.isFinite), `${name} finite`);
    assert.ok(Math.max(...a.map(Math.abs)) <= 0.901, `${name} bounded`);
    assert.ok(Math.abs(a[a.length - 1]) < 1e-3, `${name} ends silent`);
    assert.deepEqual(a, again, `${name} is deterministic`);
    assert.ok(a.some((v, i) => Math.abs(v - b[i]) > 0.05), `${name} varies`);
  }
});
test('wood strains quietly before the snap; the crossbow latch is its loudest moment', () => {
  const sr = 44100, w = woodBreak(sr, 3);
  assert.ok(rms(w, 0, 0.06 * sr | 0) * 2 < rms(w, 0.074 * sr | 0, 0.134 * sr | 0), 'the snap is far louder than the strain');
  const l = crossbowLoad(sr, 3), peakAt = l.reduce((m, v, i) => Math.abs(v) > Math.abs(l[m]) ? i : m, 0);
  assert.ok(peakAt > 1.2 * sr, `latch at ${(peakAt / sr).toFixed(2)} s`);
});
