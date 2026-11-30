// Arcana (src/audio/arcana.js): the magic places' sounds. Leif 2026-11-29: the high-pitch "laser / mouse" particle
// sound near magic (the glow blocks' celesta every 2-4 s, the Glimmerwood Sprite bird) must go; magic places sound
// horrifying, mysterious, of heaven or hell by the field's character, and sparingly. Each recipe stays low and dark
// (little energy over 2 kHz), soft in its attack (the far bell excepted), one at a time with a long random hush.
import test from 'node:test';
import assert from 'node:assert/strict';
import { ARCANA_NAMES, renderArcana, arcanaGate, GAP, character, pickArcana, SETS, SR } from '../src/audio/arcana.js';
import { EMIT } from '../src/audio/emitters.js';
import { MOOD_SOUNDS } from '../src/audio/mood.js';
import { BIRD_SPECIES } from '../src/audio/aetherplant.js';

function fft(re, im) { const n = re.length; for (let i = 1, j = 0; i < n; i++) { let b = n >> 1; for (; j & b; b >>= 1) j ^= b; j ^= b; if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; } }
  for (let len = 2; len <= n; len <<= 1) { const w = -2 * Math.PI / len; for (let i = 0; i < n; i += len) for (let k = 0; k < len / 2; k++) { const c = Math.cos(w * k), s = Math.sin(w * k), j = i + k + len / 2, xr = re[j] * c - im[j] * s, xi = re[j] * s + im[j] * c; re[j] = re[i + k] - xr; im[j] = im[i + k] - xi; re[i + k] += xr; im[i + k] += xi; } } }
function hiShare(L) {          // the share of the energy over 2 kHz (Hann frames of 2048)
  const N = 2048; let hi = 0, all = 0;
  for (let o = 0; o + N <= L.length; o += N) { const re = new Float64Array(N), im = new Float64Array(N); for (let i = 0; i < N; i++) re[i] = L[o + i] * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / N)); fft(re, im);
    for (let k = 1; k < N / 2; k++) { const p = re[k] * re[k] + im[k] * im[k]; all += p; if (k * SR / N > 2000) hi += p; } }
  return hi / Math.max(1e-12, all);
}
test('every arcana sound is low, dark and soft', () => {
  for (const n of ARCANA_NAMES) {
    const o = renderArcana(n, 1); assert.ok(o && o.n > SR, n);
    assert.ok(o.L.every(Number.isFinite) && o.R.every(Number.isFinite), n + ' finite');
    assert.ok(hiShare(o.L) < 0.03, `${n}: ${(hiShare(o.L) * 100).toFixed(1)} % over 2 kHz`);
    let pk = 0, ip = 0; for (let i = 0; i < o.n; i++) { const v = Math.abs(o.L[i]); if (v > pk) { pk = v; ip = i; } }
    if (n !== 'bell') assert.ok(ip / SR > 0.12, `${n}: peaks ${(ip / SR * 1000) | 0} ms in (a soft attack)`);
  }
});
test('variants differ, renders are deterministic', () => {
  const a = renderArcana('sprite', 0), b = renderArcana('sprite', 1), c = renderArcana('sprite', 0);
  assert.notDeepEqual(a.L.slice(0, 4000), b.L.slice(0, 4000)); assert.deepEqual(a.L, c.L);
});
test('one at a time, then a long random hush', () => {
  let t = 0; const A = { now: () => t };
  assert.equal(arcanaGate(A, 5), true); t += 20; assert.equal(arcanaGate(A, 5), false, 'closed while one plays and in its hush');
  const spans = []; t = 0; delete A.arcanaUntil;
  for (let k = 0; k < 40; k++) { assert.equal(arcanaGate(A, 5), true); spans.push(A.arcanaUntil - t); t = A.arcanaUntil; }
  assert.ok(spans.every(s => s >= 5 + GAP[0] && s <= 5 + GAP[1]), 'the hush stays in 25-90 s');
  assert.ok(new Set(spans.map(s => Math.round(s))).size > 10, 'never periodic');
});
test('the field picks heaven, hell or the eerie middle', () => {
  assert.equal(character({ magic: 0.8, polarity: 0 }).side, 'eerie');
  assert.equal(character({ magic: 0.8, evil: 0.6 }).side, 'hell');
  assert.equal(character({ magic: 0.5, polarity: -9 }).side, 'hell');
  assert.equal(character({ magic: 0.5, polarity: 9 }).side, 'heaven');
  assert.ok(character({ magic: 0.9 }).strength > character({ magic: 0.4 }).strength);
  for (const side of Object.keys(SETS)) for (let k = 0; k < 50; k++) assert.ok(ARCANA_NAMES.includes(pickArcana(side)), side);
});
test('the shrill sounds are gone from magic places', () => {
  assert.equal(EMIT.magic.shot.synth, 'arcana', 'glow blocks no longer fire the celesta');
  for (const id of ['shimmer_swell', 'strange_glow', 'glass_harmonics', 'canopy_call']) assert.ok(MOOD_SOUNDS[id].parts.every(p => p.r === 'arcana'), id);
  const g = BIRD_SPECIES.glimmerbird; assert.ok(g.baseFreq * Math.max(1, g.sweep) < 1000 && g.trillRate < 6, 'the sprite is no squeak');
});
