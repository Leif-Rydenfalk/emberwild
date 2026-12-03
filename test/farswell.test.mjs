// Calls from far away (idea 5): a strong place is heard from a distance, more often and louder as you walk toward it,
// not when you walk away, and says once which way it lies.
import test from 'node:test';
import assert from 'node:assert/strict';
import { FarCalls, strongSite, swellAt, wayTo, callAt, STRONG } from '../src/audio/far.js';

test('strong places are picked and swell with closeness, never when walking away', () => {
  const list = [{ x: 100, z: 0, kind: 'shrine' }, { x: 700, z: 0, kind: 'castle' }, { x: 900, z: 0, kind: 'cathedral' }];
  assert.equal(strongSite(list, 0, 0).kind, 'castle');
  const far = swellAt(700), near = swellAt(200, 700);
  assert.ok(near.gain > far.gain && near.wait < far.wait);
  assert.equal(swellAt(400, 200), null); assert.equal(swellAt(STRONG.near + 1), null); assert.equal(swellAt(30), null);
  assert.equal(wayTo(1, 0), 'east'); assert.equal(wayTo(0, -1), 'north');
});

test('walking toward a strong place: calls come sooner and louder, one toast', () => {
  const calls = [], said = []; let t = 100;
  const f = new FarCalls({ now: () => t, ctx: {}, playCatalog: (list, o) => calls.push({ t, vol: o.vol }) });
  f.scanAt = 1e12; f.next = 1e12; f.strong = { x: 700, z: 0, y: 80, kind: 'citadel' };
  const game = { player: { pos: { x: 0, y: 70, z: 0 } }, world: { dim: 0 }, ui: { toast: (s) => said.push(s) } };
  f.scanAt = t; f.next = 0;
  for (; t < 220; t++) { f.scanAt = t; game.player.pos.x = (t - 100) * 5; if (game.player.pos.x > 630) break; f.tick(game); }
  assert.ok(calls.length >= 4, 'several calls on the walk: ' + calls.length);
  assert.ok(calls.at(-1).vol > calls[0].vol * 2, 'it swells');
  assert.ok(calls[0].vol > callAt(700).vol, 'louder than an ordinary far call');
  assert.deepEqual(said, ['Something dreadful calls from the east.']);
  const n = calls.length;
  for (let i = 0; i < 60; i++, t++) { f.scanAt = t; f.next = 1e12; game.player.pos.x = 400 - i * 6; f.tick(game); }
  assert.ok(calls.length - n <= 1, 'walking away it stops swelling: ' + (calls.length - n));
});
