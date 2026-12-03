// The 50 ms game tick clock (main.js frame()): which ticks run in a frame.
// Always one tick when due, more only while this frame has spent under budgetMs on ticks (a slow tick no longer
// makes a 2-3 tick frame). A world backlog past 3 ticks is dropped: under heavy load the world runs a little slow
// instead of stuttering to catch up.
// Frame-rate independent movement (performance round 6; QA: flight was 12-14 blocks/s instead of ~20 at 11 fps):
// for every 50 ms of real time the world's tick did not get, the player still takes its own 50 ms step
// (g.playerStep: input + player physics, about 0.1 ms), so walking, flying, swimming and riding keep the same
// speed at any frame rate. Only the world's own clock (mobs, day, systems) runs slow under load, as before.
export const TICK = 0.05, KEEP = 0.15, MAX_STEPS = 8;
export function runTicks(g, max, budgetMs, now = () => performance.now()) {
  const t0 = now();
  let n = 0;
  while (g.acc >= TICK && n < max && (n === 0 || now() - t0 < budgetMs)) { g.acc -= TICK; g.tick(); n++; }
  if (g.acc > KEEP) {
    g.lostTicks = (g.lostTicks || 0) + (g.acc - KEEP) / TICK;   // world time the world's ticks dropped: growth still owes it (src/growth.js)
    g.pAcc = (g.pAcc || 0) + g.acc - KEEP; g.acc = KEEP;
    let k = 0;
    while (g.pAcc >= TICK && k < MAX_STEPS) { g.pAcc -= TICK; g.playerStep?.(); k++; }
    if (g.pAcc > TICK) g.pAcc = TICK;
  }
  return n;
}
// The render's interpolation factor between the player's last two steps (main.js render(dt, alpha)). The time the
// player still owes (acc + pAcc) modulo one tick: at speed (acc < 50 ms) this is acc / 50 ms as before; under load,
// when acc sits at KEEP and the dropped time goes to player steps, it is pAcc / 50 ms, so the view glides at a
// constant speed instead of standing at alpha 1 and jumping one or two steps a frame (round 6).
export function renderAlpha(g) {
  const o = (g.acc || 0) + (g.pAcc || 0);
  return o < TICK ? o / TICK : (o % TICK) / TICK;
}
