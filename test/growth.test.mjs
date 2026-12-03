// Growth by world time, not frame rate (Leif 2026-11-30: "Growing should depend on delta time and server, not
// client-side performance."): src/growth.js against a small fake world (sections of 4096 voxels, seeded random).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { BY_NAME as B, BLOCKS } from '../src/blocks.js';
import { RT, growthState, advance, worldTick, runRandomTicks, sweepColumn, poisson, nearEstate } from '../src/growth.js';
import { runTicks } from '../src/ticker.js';

function rng(seed = 1) { let s = seed >>> 0; return () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

// a world of R x R columns, each with one section (cy 0) full of `fill` (wheat_0 by default)
function fakeWorld(R = 9, fill = B.wheat_0, seed = 7) {
  const rnd = rng(seed), chunks = new Map();
  for (let cz = -4; cz < R - 4; cz++) for (let cx = -4; cx < R - 4; cx++) {
    const d = new Uint16Array(4096).fill(fill);
    chunks.set(cx + ',' + cz, { secs: new Map([[0, { d, get: (i) => d[i], set: (i, v) => { d[i] = v; } }]]) });
  }
  const sec = (x, y, z) => (y >> 4) === 0 ? chunks.get((x >> 4) + ',' + (z >> 4))?.secs.get(0) : null;
  const idx = (x, y, z) => (x & 15) | ((z & 15) << 4) | ((y & 15) << 8);
  return {
    dim: 0, chunks, calls: 0,
    key: (cx, cz) => cx + ',' + cz,
    get(x, y, z) { const s = sec(x, y, z); return s ? s.get(idx(x, y, z)) : 0; },
    set(x, y, z, v) { const s = sec(x, y, z); if (s) s.set(idx(x, y, z), v); },
    randomBlocks(cx, cz, n, fn) {
      const c = chunks.get(cx + ',' + cz); if (!c) return;
      this.calls++;
      for (const [cy, s] of c.secs) for (let k = 0; k < n; k++) { const i = (rnd() * 4096) | 0, id = s.get(i); if (id) fn(cx * 16 + (i & 15), cy * 16 + (i >> 8), cz * 16 + ((i >> 4) & 15), id); }
    },
  };
}
function fakeGame(world, meta = {}) { return { meta, world, player: { pos: { x: 8, y: 1, z: 8 } } }; }
// the classic crop rule (main.js randomTicks: stage + 1 at 0.12 a random tick); counts stage advances
function cropTick(g, r) {
  g.grown = 0;
  return (x, y, z, id) => { const d = BLOCKS[id]; if (d.crop !== undefined && d.crop < 3 && r() < 0.12) { g.world.set(x, y, z, id + 1); g.grown++; } };
}
// a ms clock that costs `perCol` ms for every column a call touches (the budget check reads it after each column)
const costClock = (perCol) => { let t = 0; return () => (t += perCol); };

// play `sec` world seconds at `tps` world ticks a second (the rest of the 20 dropped as lost world time), one
// randomTicks call per tick with `budget` ms; `idle` extra calls a tick (spare time) -> { rounds per column, grown, owed }
function play({ sec, tps, budget = 1e9, perCol = 0, idle = 0, seed = 3 }) {
  const w = fakeWorld(), g = fakeGame(w), r = rng(seed), tick = cropTick(g, r), now = costClock(perCol);
  let lost = 0;
  runRandomTicks(g, tick, { pcx: 0, pcz: 0, budgetMs: 1e9, now });   // first sight: every column starts fresh at clock 0
  for (let k = 0; k < sec * tps; k++) {
    lost += (20 - tps) / tps;            // the ticker's dropped world time (ticker.js lostTicks)
    const whole = Math.floor(lost); lost -= whole;
    advance(g, 1 + whole);               // main.js growthTick
    runRandomTicks(g, tick, { pcx: 0, pcz: 0, budgetMs: budget, now });
    for (let j = 0; j < idle; j++) runRandomTicks(g, tick, { pcx: 0, pcz: 0, budgetMs: budget, now });
  }
  const s = growthState(g), last = runRandomTicks(g, () => {}, { pcx: 0, pcz: 0, budgetMs: -1, now });   // owed after the run (one round paid)
  return { calls: w.calls, perCol: w.calls / 81, grown: g.grown, clock: s.now, owed: last.owed };   // (calls already counts the round that call paid)
}

test('20 ticks/s with time to spare: exactly one round per column per tick (vanilla, as before)', () => {
  const w = fakeWorld(), g = fakeGame(w), tick = cropTick(g, rng(1));
  runRandomTicks(g, tick, { pcx: 0, pcz: 0 });   // first sight: every column starts fresh
  for (let k = 0; k < 400; k++) {
    advance(g, 1);
    const before = w.calls;
    const r = runRandomTicks(g, tick, { pcx: 0, pcz: 0, budgetMs: 1e9 });
    assert.equal(w.calls - before, 81, 'one round in each of the 81 columns');
    assert.equal(r.owed, 0);
  }
  assert.equal(RT.perSection, 3);
});

test('rounds per world second are the same at 20, 10 and 5 ticks/s (dropped ticks are owed, not lost)', () => {
  for (const tps of [20, 10, 5]) {
    const r = play({ sec: 30, tps });
    assert.equal(r.clock, 600, `${tps} tps: the world clock counts world time`);
    assert.ok(Math.abs(r.perCol - 600) <= 1, `${tps} tps: ${r.perCol} rounds per column in 30 world seconds (want 600)`);
  }
});

test('budget caps: the debt carries over and nothing is dropped', () => {
  // 0.05 ms a column against a 1.5 ms budget: ~30 of 81 columns a call; at 20 tps that cannot keep up alone
  const tight = play({ sec: 20, tps: 20, budget: 1.5, perCol: 0.05 });
  assert.ok(tight.perCol < 400, 'the budget limits the work');
  assert.equal(tight.calls + tight.owed, 400 * 81, `paid ${tight.calls} + owed ${tight.owed} = every round of 20 world seconds`);
  // with spare-time calls (main.js queues game.idle 'growth' while anything is owed) it keeps up
  const caught = play({ sec: 20, tps: 5, budget: 1.5, perCol: 0.05, idle: 12 });
  assert.equal(caught.calls + caught.owed, 400 * 81);
  assert.ok(caught.owed <= 81 * 2, `owed ${caught.owed}`);
});

test('crop growth statistics per world second match at 20, 10, 5 ticks/s and under a budget (fixed seeds)', () => {
  const runs = [
    play({ sec: 40, tps: 20, seed: 11 }),
    play({ sec: 40, tps: 10, seed: 12 }),
    play({ sec: 40, tps: 5, seed: 13 }),
    play({ sec: 40, tps: 5, budget: 1.5, perCol: 0.05, idle: 12, seed: 14 }),
  ];
  // expected: 800 rounds x 81 columns x 3 voxels x 0.12 (stage 0 -> 1 mostly; a few later stages)
  const want = 800 * 81 * 3 * 0.12;
  for (const r of runs) {
    const paid = r.calls / (800 * 81);   // the budgeted run may still owe its last tick or two
    const rel = r.grown / (want * paid) - 1;
    assert.ok(Math.abs(rel) < 0.03, `grown ${r.grown} vs ${Math.round(want * paid)} (${(rel * 100).toFixed(1)}%)`);
  }
});

test('the old behaviour for contrast: a budget-capped random tick without debt grows slower on a slow machine', () => {
  // what main.randomTicks did: ~30 columns a tick at 5 ticks/s -> about 2.5% of the rounds of 20 ticks/s with time to spare
  const oldPerSec = 5 * 30 / 81, vanilla = 20;
  assert.ok(oldPerSec / vanilla < 0.1);
});

test('catch-up: a column that owes a long time pays its last RT.cap rounds for real and the rest in closed form', () => {
  const w = fakeWorld(1), g = fakeGame(w), r = rng(5), tick = cropTick(g, r);
  g.player.pos = { x: -56, y: 1, z: -56 };   // the column -4,-4 at the ring's centre
  const s = growthState(g);
  s.now = 1e6; s.cols['0:-4,-4'] = 0;
  const pc = { pcx: -4, pcz: -4, rng: r };
  runRandomTicks(g, tick, pc);                                   // just arrived: waits RT.warm ticks
  assert.equal(s.cols['0:-4,-4'], 0);
  advance(g, RT.warm); runRandomTicks(g, tick, pc);
  const st = s.cols['0:-4,-4'];
  assert.ok(s.now - st <= RT.cap && s.now - st >= RT.cap - 2, `owed ${s.now - st} after the sweep`);
  const d = w.chunks.get('-4,-4').secs.get(0).d;
  let mature = 0; for (const id of d) if (id === B.wheat_3) mature++;
  assert.ok(mature / 4096 > 0.99, `a long absence grows the field (${mature}/4096 ripe)`);
});

test('catch-up statistics: the sweep gives each crop its Poisson share of the missed ticks', () => {
  const w = fakeWorld(1), g = fakeGame(w), r = rng(9), tick = cropTick(g, r);
  const lambda = 6, rounds = Math.round(lambda * 4096 / RT.perSection);
  sweepColumn(g, -4, -4, rounds, tick, r);
  // stage after h ~ Poisson(lambda) hits at 0.12 each = min(Poisson(lambda * 0.12), 3)
  const m = lambda * 0.12; let want = 0, pk = Math.exp(-m), cdf = 0;
  for (let k = 0; k < 3; k++) { want += k * pk; cdf += pk; pk *= m / (k + 1); }
  want += 3 * (1 - cdf);
  const d = w.chunks.get('-4,-4').secs.get(0).d;
  let sum = 0; for (const id of d) sum += BLOCKS[id].crop;
  const mean = sum / 4096;
  assert.ok(Math.abs(mean - want) < 0.04, `mean stage ${mean.toFixed(3)} vs ${want.toFixed(3)}`);
});

test('a year away is capped, not stalled; spreading processes get only the real part', () => {
  const w = fakeWorld(1, B.dirt), g = fakeGame(w), r = rng(2);
  let calls = 0; const tick = () => { calls++; };
  const t0 = performance.now();
  sweepColumn(g, -4, -4, 20 * 3600 * 24 * 365, tick, r);
  assert.equal(calls, 0, 'dirt (grass spread) is not swept');
  const w2 = fakeWorld(1), g2 = fakeGame(w2);
  sweepColumn(g2, -4, -4, 20 * 3600 * 24 * 365, () => { calls++; }, r);
  assert.ok(calls <= 4096 * RT.hcap, `${calls} ticks at most hcap a block`);
  assert.ok(performance.now() - t0 < 2000);
  assert.ok(poisson(1e9, r, 64) === 64 && poisson(0, r) === 0);
});

test('estates are not counted twice: no closed-form catch-up beside a home bed', () => {
  const w = fakeWorld(1), g = fakeGame(w, { homes: [{ dim: 0, bed: [-56, 1, -56] }] }), r = rng(4), tick = cropTick(g, r);
  assert.ok(nearEstate(g, 0, -4, -4));
  assert.ok(!nearEstate(g, 0, 40, 40) && !nearEstate(g, 1, -4, -4));
  const s = growthState(g); s.now = 1e6; s.cols['0:-4,-4'] = 0;
  runRandomTicks(g, tick, { pcx: -4, pcz: -4, rng: r }); advance(g, RT.warm); runRandomTicks(g, tick, { pcx: -4, pcz: -4, rng: r });
  assert.ok(s.now - s.cols['0:-4,-4'] <= RT.cap, 'the gap is closed');
  assert.ok(g.grown < 30, `only real random ticks grew (${g.grown})`);
});

test('save round trip: the clock, the columns and the debt survive JSON', () => {
  const w = fakeWorld(), g = fakeGame(w), tick = cropTick(g, rng(6));
  runRandomTicks(g, tick, { pcx: 0, pcz: 0 });
  for (let k = 0; k < 50; k++) { advance(g, 1); runRandomTicks(g, tick, { pcx: 0, pcz: 0, budgetMs: 1, now: costClock(0.05) }); }
  const before = runRandomTicks(g, () => {}, { pcx: 0, pcz: 0, budgetMs: -1, now: () => 0 });
  const meta = JSON.parse(JSON.stringify(g.meta));
  const g2 = fakeGame(fakeWorld(), meta);
  assert.equal(growthState(g2).now, growthState(g).now);
  assert.equal(worldTick(g2), 50);
  const after = runRandomTicks(g2, () => {}, { pcx: 0, pcz: 0, budgetMs: -1, now: () => 0 });
  assert.equal(after.owed + after.rounds, before.owed, 'the same rounds are still owed after loading');
  // old saves (no growth record) start at 0 with nothing owed; no world yet never touches g.meta
  const g3 = { world: fakeWorld() }; advance(g3, 5); assert.equal(g3.meta, undefined);
});

test('the server path: two players\' rings pay each column once per world tick; the clock is the server\'s', () => {
  const w = fakeWorld(), g = fakeGame(w), tick = cropTick(g, rng(8));
  runRandomTicks(g, tick, { pcx: 0, pcz: 0 }); runRandomTicks(g, tick, { pcx: 1, pcz: 0 });
  for (let k = 0; k < 100; k++) {
    advance(g, 1);   // HeadlessGame.tick -> growthTick, once a server tick
    runRandomTicks(g, tick, { pcx: 0, pcz: 0 }); runRandomTicks(g, tick, { pcx: 1, pcz: 0 });   // overlapping rings
  }
  assert.equal(w.calls, 81 * 100, 'no column is ticked twice (the old done-set wrapper is no longer needed)');
  // load shedding (every 4th tick): the debt is paid on the ticks that run
  for (let k = 0; k < 100; k++) { advance(g, 1); if (k % 4 === 3) runRandomTicks(g, tick, { pcx: 0, pcz: 0 }); }
  assert.equal(w.calls, 81 * 200);
  const src = (p) => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');
  assert.match(src('src/net/client.js'), /\['randomTicks', 'growthTick', 'tickSchedule'/, 'multiplayer clients patch out growth and their clock');
  assert.match(src('server-mp/lib/game.js'), /this\.growthTick\(\)/, 'the server advances the clock');
});

test('the tick clock reports the world time it drops (ticker.js lostTicks)', () => {
  for (const [fps, ms] of [[10, 20], [5, 30], [60, 1]]) {
    let clock = 0, world = 0;
    const g = { acc: 0, tick() { world++; clock += ms; }, playerStep() {} };
    for (let f = 0; f < fps * 20; f++) { g.acc += Math.min(0.25, 1 / fps); runTicks(g, 3, 8, () => clock); }
    const total = world + (g.lostTicks || 0);
    assert.ok(Math.abs(total / 20 - 20) < 0.5, `${fps} fps: ${world} ticks + ${(g.lostTicks || 0).toFixed(1)} lost = ${total / 20}/s`);
  }
});
