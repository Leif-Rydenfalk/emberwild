// The inventory moves with you (src/invsway.js): the spring swings and comes to rest, a hard stop is told from a slow one.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spring, swing, stopDetector, liquidColor } from '../src/invsway.js';

test('a push swings it, bounded, and it comes fully to rest', () => {
  const s = spring(); let max = 0;
  swing(s, -90, 1 / 60); for (let i = 0; i < 30; i++) max = Math.max(max, Math.abs(swing(s, 0, 1 / 60)));
  assert.ok(max > 3 && max <= 28);
  for (let i = 0; i < 600; i++) swing(s, 0, 1 / 60);
  assert.deepEqual([s.a, s.v], [0, 0]);
  assert.ok(Math.abs(swing(spring(), 1e6, 1)) <= 28);
});
test('a sudden stop spills once; slowing down gently or standing does not', () => {
  const d = stopDetector(), dt = 1 / 60;
  assert.equal(d(0, dt), false); assert.equal(d(0.25, dt), false);
  assert.equal(d(0.02, dt), true); assert.equal(d(0, dt), false);
  const g = stopDetector(); let hit = false;
  for (let v = 0.25; v > 0; v -= 0.002) hit ||= g(v, dt);
  assert.equal(hit, false);
});
test('which things hold a liquid', () => {
  assert.equal(liquidColor('bucket'), ''); assert.equal(liquidColor('iron_sword'), '');
  assert.equal(liquidColor('water_bucket'), '#3a7aff'); assert.equal(liquidColor('lava_bucket'), '#ff8a1a'); assert.equal(liquidColor('cod_bucket'), '#3a7aff');
});

test('through the frame loop: a blow jolts a carried thing; at rest nothing is written', async () => {
  const { startSway } = await import('../src/invsway.js');
  let frame; globalThis.requestAnimationFrame = (f) => { frame = f; };
  const img = { tagName: 'IMG', style: {} }, el = { firstElementChild: img, classList: { contains: () => false } };
  const p = { vel: { x: 0, y: 0, z: 0 }, yaw: 0, hurtTime: 0 }, ui = { game: { player: p }, cursor: null };
  startSway(ui, { querySelectorAll: () => [el] });
  let t = performance.now(); const run = (n) => { for (let i = 0; i < n; i++) frame(t += 16); };
  run(10); assert.equal(img.style.rotate, undefined);
  p.hurtTime = 10; let seen = false; for (let i = 0; i < 20; i++) { run(1); seen ||= !!img.style.rotate; }
  assert.ok(seen, 'jolted');
  run(600); assert.equal(img.style.rotate, '', 'and settles');
  delete globalThis.requestAnimationFrame;
});

// R090: against the real Player's own velocities, not made-up numbers
test('walking or sprinting then letting go spills once and swings visibly; sneaking does not spill', async () => {
  const { FakeWorld, fakeGame } = await import('./fakeworld.mjs');
  const { BY_NAME: B } = await import('../src/blocks.js');
  await import('../src/gameplay_blocks.js');
  const { Player } = await import('../src/player.js');
  const { pushOf } = await import('../src/invsway.js');
  for (const [o, spills, deg] of [[{}, 1, 4], [{ sprint: true }, 1, 6], [{ sneak: true }, 0, 0]]) {
    const g = fakeGame(FakeWorld.flat(B.stone, 10)); g.stepSound = () => {}; g.audio = { play() {} }; g.ui = { refresh() {}, hurtFlash() {}, toast() {} };
    const p = new Player(g); g.player = p; p.pos.set(0.5, 11, 0.5); p.prev.copy(p.pos); p.yaw = 0; p.onGround = true;
    const stopped = stopDetector(), s = spring(); let n = 0, peak = 0, before = 0;
    for (let i = 0; i < 80; i++) {
      p.tick({ forward: i < 40 ? 1 : 0, strafe: 0, jump: false, sneak: false, sprint: false, ...o });
      for (let f = 0; f < 3; f++) {   // 60 frames a second over 20 ticks
        const fwd = -p.vel.z, push = pushOf(0, fwd - before, 0); before = fwd;
        const a = Math.abs(swing(s, push, 1 / 60)); if (i >= 40) peak = Math.max(peak, a);
        if (stopped(Math.hypot(p.vel.x, p.vel.z), 1 / 60)) n++;
      }
    }
    assert.equal(n, spills, `spills ${JSON.stringify(o)}`); assert.ok(peak >= deg, `swing ${peak.toFixed(1)} deg ${JSON.stringify(o)}`);
  }
});
test('the drops of the carried stack have a size and the slop', async () => {
  const css = (await import('node:fs')).readFileSync(new URL('../style.css', import.meta.url), 'utf8');
  assert.match(css, /\.cursor-stack b\.drop \{[^}]*width:[^}]*animation: slop/);
});
