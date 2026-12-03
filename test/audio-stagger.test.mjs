// GA-52: staggered audio systems (src/audio.js stag): each runs at its stride, on its own phase, total work per tick bounded.
// node --test test/audio-stagger.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import './dom-stub.mjs';
import { Audio } from '../src/audio.js';

test('stag: every system runs once per stride; no tick carries all of them', () => {
  const a = Object.create(Audio.prototype), runs = { folk: 0, emit: 0, horror: 0, arc: 0 }, perTick = [];
  for (let t = 1; t <= 12; t++) {
    a.tickN = t; let n = 0;
    if (a.stag(0, 2)) { runs.folk++; n++; } if (a.stag(1, 2)) { runs.emit++; n++; }
    if (a.stag(0, 3)) { runs.horror++; n++; } if (a.stag(2, 4)) { runs.arc++; n++; }
    perTick.push(n);
  }
  assert.deepEqual(runs, { folk: 6, emit: 6, horror: 4, arc: 3 });
  assert.ok(Math.max(...perTick) <= 3, 'at most 3 of the 4 on one tick: ' + perTick);
  a.stagger = false; assert.ok(a.stag(1, 4) && a.stag(0, 4), 'stagger=false restores every-tick');
});
