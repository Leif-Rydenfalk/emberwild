// Active effects in the UI (src/effectsview.js + ui.js effectsHud / inventory panel).
import test from 'node:test';
import assert from 'node:assert/strict';
import { effectRows, barTints, timeText, BLINK_TICKS } from '../src/effectsview.js';

test('rows: name, level as a roman numeral, time left, blink in the last 10 s, good first then bad, the bar fills from the longest seen', () => {
  const seen = {};
  const fx = { on: { poison: { level: 2, t: 900 }, swift: { level: 1, t: 4000 }, mend: { level: 3, t: 150 } } };
  const r = effectRows(fx, seen);
  assert.deepEqual(r.map(x => x.key), ['swift', 'mend', 'poison'], 'good ones first, longest first; bad last');
  const p = r.find(x => x.key === 'poison');
  assert.equal(p.name, 'Poison'); assert.equal(p.roman, 'II'); assert.equal(p.time, '45s'); assert.equal(p.bad, true); assert.match(p.what, /health drains/);
  assert.equal(r.find(x => x.key === 'swift').time, '3:20'); assert.equal(r.find(x => x.key === 'mend').blink, true); assert.equal(r.find(x => x.key === 'mend').roman, 'III');
  fx.on.poison.t = 450; assert.equal(effectRows(fx, seen).find(x => x.key === 'poison').frac, 0.5, 'half the time left: half a bar');
  assert.equal(timeText(1e7), '∞'); assert.ok(BLINK_TICKS === 200);
});

test('bar tints: green hearts while poisoned, black while withering (it wins), green food while hungry', () => {
  assert.deepEqual(barTints({ on: { poison: { level: 1, t: 10 } } }), { hearts: 'poison', food: '' });
  assert.deepEqual(barTints({ on: { poison: { level: 1, t: 10 }, decay: { level: 1, t: 10 }, hunger: { level: 1, t: 10 } } }), { hearts: 'wither', food: 'hunger' });
  assert.deepEqual(barTints(null), { hearts: '', food: '' });
});
