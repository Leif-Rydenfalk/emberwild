// The tick clock (src/ticker.js): the player gets one 50 ms step per 50 ms of real time at any frame rate,
// while the world's own ticks are still dropped under load as before.
import test from 'node:test';
import assert from 'node:assert/strict';
import { runTicks, renderAlpha, TICK } from '../src/ticker.js';

// play `sec` seconds at `fps`, each world tick costing tickMs (fake clock); count world ticks and player steps
function play(fps, tickMs, sec = 10, max = 3, budget = 8) {
  let clock = 0, world = 0, player = 0;
  const g = { acc: 0, tick() { world++; player++; clock += tickMs; }, playerStep() { player++; } };
  for (let f = 0; f < fps * sec; f++) { g.acc += Math.min(0.25, 1 / fps); runTicks(g, max, budget, () => clock); }
  return { world: world / sec, player: player / sec };
}

test('fast ticks at 60 fps: every tick runs, no extra player steps', () => {
  const r = play(60, 1);
  assert.ok(Math.abs(r.world - 20) < 0.5, `world ${r.world}`);
  assert.equal(r.player, r.world);
});
test('slow ticks at 10 fps: the world drops ticks, the player still steps 20 times a second', () => {
  const r = play(10, 20);
  assert.ok(r.world < 12, `world ${r.world}`);          // the old behaviour: about one tick per frame
  assert.ok(Math.abs(r.player - 20) < 0.5, `player ${r.player}`);
});
test('player steps match real time at 4-45 fps and any tick cost', () => {
  for (const fps of [4, 7, 11, 15, 21, 30, 45]) for (const ms of [0.5, 5, 9, 30]) {
    const r = play(fps, ms, 20);
    assert.ok(Math.abs(r.player - 20) < 0.5, `${fps} fps, ${ms} ms ticks: player ${r.player}/s`);
  }
});

// the view: the rendered player position (lerp of the last step by renderAlpha) advances at a steady pace under load,
// with no frame showing two steps' worth of motion
test('render alpha: the view moves at a constant speed at 11 fps with slow ticks', () => {
  let clock = 0, pos = 0, prev = 0;
  const step = () => { prev = pos; pos += 1; };
  const g = { acc: 0, tick() { step(); clock += 20; }, playerStep: step };
  const seen = [];
  for (let f = 0; f < 200; f++) { g.acc += 1 / 11; runTicks(g, 3, 8, () => clock); const a = renderAlpha(g); seen.push(prev + (pos - prev) * a); }
  const d = seen.slice(60).map((v, i, l) => i ? v - l[i - 1] : null).slice(1), want = 20 / 11;
  for (const x of d) assert.ok(Math.abs(x - want) < 0.02, `per frame ${x} (want ${want})`);
});
test('render alpha: at speed it is acc / tick as before', () => {
  assert.equal(renderAlpha({ acc: 0.02 }), 0.02 / TICK);
  assert.equal(renderAlpha({ acc: 0 }), 0);
});
