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

test('emitters: room probe and loops run on the stride, whatever parity probeT has', async () => {
  const { Emitters } = await import('../src/audio/emitters.js');
  for (const parity of [0, 1]) {
    const A = { ctx: {}, probeT: parity, L: { x: 0, y: 0, z: 0 }, att: () => 1, now: () => 0 };
    const em = new Emitters(A); let loops = 0;
    em.scanStep = () => {}; em.shots = () => {}; em.loops = () => { loops++; };
    em.secs.set('0,0,0', [{ x: 2.5, y: 0.5, z: 2.5, kind: 'fire', key: 'k' }]);
    const game = { player: { pos: { x: 0, y: 0, z: 0 } }, world: { get: () => 0 } };
    // the system runs on odd ticks only (stag(1,2)), so probeT moves by 2 per call: it keeps its parity
    for (let i = 0; i < 12; i++) { A.probeT += 2; em.tick(game, 0.1); }
    assert.ok(em.meta.get('k')?.wet !== undefined, 'emitter room probed (probeT parity ' + parity + ')');
    assert.ok(loops >= 3, 'loops ran: ' + loops);
  }
});
