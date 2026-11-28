// Steady frame cap (perf.js FramePacer) and the effects tier of the adaptive optimizer (perf.js Adaptive / LEVELS).
import test from 'node:test';
import assert from 'node:assert/strict';
import { FramePacer, Adaptive, LEVELS, PERF_LEVELS } from '../src/perf.js';

// drive a pacer with vsync timestamps (optional jitter); returns the rendered timestamps
const pace = (p, hz, sec, jitter = 0) => {
  const out = []; let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 2;
  for (let i = 0; i < hz * sec; i++) { const t = 1000 + i * 1000 / hz + (i ? rnd() * jitter : 0); if (p.tick(t)) out.push(t); }
  return out;
};
const gaps = (ts) => ts.slice(1).map((t, i) => t - ts[i]);

test('45 fps cap on a 60 Hz display: exactly 45 a second, no drift, even 3-of-4 cadence', () => {
  const r = pace(new FramePacer(45), 60, 60);
  assert.ok(Math.abs(r.length - 45 * 60) <= 1, `rendered ${r.length}`);
  const g = gaps(r); assert.ok(g.every(x => x > 16 && x < 34));
  // every 4 vsyncs hold exactly 3 rendered frames
  for (let w = 0; w + 4 <= 60 * 60; w += 4) { const n = r.filter(t => t >= 1000 + w * 1000 / 60 - 0.1 && t < 1000 + (w + 4) * 1000 / 60 - 0.1).length; if (w) assert.equal(n, 3); }
});
test('cap holds with rAF jitter and on 120/144 Hz panels', () => {
  for (const [hz, cap] of [[60, 45], [60, 30], [60, 60], [120, 45], [120, 60], [144, 60], [144, 45]]) {
    const r = pace(new FramePacer(cap), hz, 30, 1.2);
    assert.ok(Math.abs(r.length / 30 - Math.min(cap, hz)) < 0.2, `${hz} Hz cap ${cap}: ${r.length / 30} fps`);
    const g = gaps(r), even = 1000 / hz; assert.ok(g.every(x => x < 1000 / cap + even + 3), `${hz}/${cap} max gap ${Math.max(...g)}`);
  }
});
test('cap 0 renders every vsync; a slow GPU never earns a catch-up burst', () => {
  assert.equal(pace(new FramePacer(0), 60, 10).length, 600);
  const p = new FramePacer(45); let t = 0, back2back = 0, prev = -1;
  // 33 ms frames (GPU cannot hold 45), then the GPU recovers: no run of extra frames above the cap
  for (let i = 0; i < 90; i++) { t += 33.3; p.tick(t); }
  const r = []; for (let i = 0; i < 600; i++) { t += 1000 / 60; if (p.tick(t)) { if (prev === i - 1) back2back++; r.push(t); prev = i; } }
  assert.ok(Math.abs(r.length - 450) <= 2, `after recovery ${r.length}`);
  assert.ok(back2back <= 450 * 0.67 + 2);
});
test('tab switch gaps and cap changes restart cleanly', () => {
  const p = new FramePacer(45); pace(p, 60, 2);
  assert.equal(p.tick(1e6), true);                          // first frame back from a hidden tab renders
  p.setCap(30); let n = 0; for (let i = 1; i <= 600; i++) if (p.tick(1e6 + i * 1000 / 60)) n++;
  assert.ok(Math.abs(n - 300) <= 1, `30 cap ${n}`);
});

// Adaptive under a cap: frames are fed as the pacer would deliver them
const feed = (a, ms, frames, workMs = 5) => { let changed = 0, t = 0; while (t < ms) for (const f of frames) { t += f; if (a.push(f, workMs)) changed++; } return changed; };
const AT_45 = [33.33, 16.67, 16.67];              // a GPU that holds 45 on a 60 Hz display
const AT_30 = [33.33];                             // a hot M1: 30 fps under a 45 cap

test('quality ladder: render scale and effects tier step down together, rays then bloom, floor 0.5', () => {
  // HDR round (2026-11-27): the effects tier (contact shadows / smooth light) is as costly as pixels, so it
  // steps down alongside the render scale instead of only after its floor; the scale floor is 0.5
  const firstFx = LEVELS.findIndex(l => l.fx > 0);
  assert.ok(firstFx > 0);
  // the traced Vibrant effects step down first, before any pixels are given up
  assert.deepEqual(LEVELS.map(l => l.vib), [...LEVELS.map(l => l.vib)].sort((a, b) => b - a));
  assert.ok(LEVELS.findIndex(l => l.scaleMul < 1) > LEVELS.findIndex(l => l.vib < 3));
  assert.deepEqual(LEVELS.map(l => l.scaleMul), [...LEVELS.map(l => l.scaleMul)].sort((a, b) => b - a));
  assert.ok(LEVELS.every(l => l.scaleMul >= 0.5) && LEVELS.at(-1).scaleMul === 0.5);
  assert.deepEqual(LEVELS.map(l => l.fx), [...LEVELS.map(l => l.fx)].sort((a, b) => a - b));
  const t1 = LEVELS.find(l => l.fx === 1), t2 = LEVELS.at(-1);
  assert.equal(t1.rays, 6); assert.equal(t1.bloom, true); assert.equal(t2.rays, 6); assert.equal(t2.bloom, false);
  assert.equal(LEVELS[0].rays, 12); assert.equal(LEVELS[0].bloom, true);
});
test('a GPU holding the 45 cap stays at full quality (uneven 60 Hz cadence is not slowness)', () => {
  const a = new Adaptive(); a.setBudget(1000 / 45); feed(a, 60000, AT_45); assert.equal(a.level, 0); assert.equal(a.fx, 0);
});
test('a throttled GPU under the 45 cap steps down to the effects tier, with >= 2.5 s between effect steps', () => {
  const a = new Adaptive(); a.setBudget(1000 / 45);
  let t = 0; const at = [];
  while (t < 90000) { t += 33.33; if (a.push(33.33, 5)) at.push([t, a.level, a.fx]); }
  assert.equal(a.level, LEVELS.length - 1); assert.equal(a.fx, 2);
  const fxSteps = at.filter(([, l]) => LEVELS[l].fx !== LEVELS[l - 1].fx);
  assert.equal(fxSteps.length, 2);
  assert.ok(fxSteps[1][0] - fxSteps[0][0] >= 2500, 'effect steps too close');
});
test('CPU hitches under a cap do not lower quality', () => {
  const a = new Adaptive(); a.setBudget(1000 / 45);
  feed(a, 30000, [33.33, 16.67, 16.67, 33.33, 16.67, 16.67, 120], 0);   // > 3 budgets: a hitch, left out of the mean
  assert.equal(a.level, 0);
  const b = new Adaptive(); b.setBudget(1000 / 45);
  let t = 0; while (t < 30000) { for (const f of AT_45) { t += f; b.push(f, 5); } t += 90; b.push(90, 80); }
  assert.equal(b.level, 0);
});
test('climbs back from the effects tier with hysteresis, and backs off when the climb fails', () => {
  const a = new Adaptive({ level: LEVELS.length - 1 }); a.setBudget(1000 / 45);
  const changes = []; let t = 0;
  // headroom again: smooth until the first climb
  while (!changes.length && t < 60000) for (const f of AT_45) { t += f; if (a.push(f, 5)) changes.push(t); }
  assert.equal(a.level, LEVELS.length - 2);                // one step (bloom back on), not a jump
  assert.ok(changes[0] >= 8000, 'climbed too soon');
  // and the next climb is at least the effects hold plus the retry away
  const b = new Adaptive({ level: LEVELS.length - 1 }); b.setBudget(1000 / 45); const bc = []; let tb = 0;
  while (bc.length < 2 && tb < 60000) for (const f of AT_45) { tb += f; if (b.push(f, 5)) bc.push(tb); }
  assert.ok(bc[1] - bc[0] >= 9000, `second climb after ${bc[1] - bc[0]} ms`);   // effects hold 2.5 s (was 4) + retry
  // bloom on does not hold: drop back, and the next try waits twice as long
  feed(a, 6000, AT_30); assert.equal(a.level, LEVELS.length - 1); assert.equal(a.failedUp, 1); assert.equal(a.retry, 16000);
  const before = a.changes; feed(a, 15000, AT_45); assert.equal(a.changes, before, 'oscillated');
});
test('changing the budget restarts the judging window', () => {
  const a = new Adaptive(); feed(a, 1400, [16.7]); a.setBudget(1000 / 30); assert.equal(a.winMs, 0); assert.equal(a.budget, 1000 / 30);
  a.setBudget(0); assert.equal(a.budget, 1000 / 60);
});

// Performance mode (Leif 2026-11-27 "the aliasing is extreme" at scale 0.5): render scale last, never below 0.85
test('Performance ladder keeps full render scale until its last two levels and never goes below 0.85', () => {
  assert.equal(PERF_LEVELS.length, 8);
  assert.ok(PERF_LEVELS.slice(0, 6).every(l => l.scaleMul === 1));
  assert.ok(PERF_LEVELS.every(l => l.scaleMul >= 0.85) && PERF_LEVELS.at(-1).scaleMul === 0.85);
  assert.deepEqual(PERF_LEVELS.map(l => l.scaleMul), [...PERF_LEVELS.map(l => l.scaleMul)].sort((a, b) => b - a));
  assert.ok(PERF_LEVELS.every(l => l.vib === 0));
  // Classic+ (v0.54): the emissive glow stays through the first three levels and goes before render distance does
  assert.deepEqual(PERF_LEVELS.map(l => l.bloom), [true, true, true, false, false, false, false, false]);
});
test('a GPU that cannot hold vsync in Performance mode settles at 0.85, with >= 4 s between steps (chunk reloads)', () => {
  const a = new Adaptive({ levels: PERF_LEVELS });
  let t = 0; const at = [];
  while (t < 120000) { t += 20; if (a.push(20, 5)) at.push(t); }    // 50 fps against a 60 Hz budget
  assert.equal(a.level, PERF_LEVELS.length - 1); assert.equal(PERF_LEVELS[a.level].scaleMul, 0.85);
  for (let i = 1; i < at.length; i++) assert.ok(at[i] - at[i - 1] >= 4000, `steps ${at[i - 1]} -> ${at[i]}`);
});
test('switching Looks <-> Performance starts at the top of the new ladder', () => {
  const a = new Adaptive({ level: LEVELS.length - 1 });
  assert.equal(a.setLevels(PERF_LEVELS), true); assert.equal(a.level, 0); assert.equal(a.max, PERF_LEVELS.length - 1);
  assert.equal(a.setLevels(PERF_LEVELS), false);
  const b = new Adaptive({ levels: PERF_LEVELS, level: 99 }); assert.equal(b.level, PERF_LEVELS.length - 1);
});
