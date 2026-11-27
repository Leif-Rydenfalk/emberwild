// Timing checks for the empires (kept out of the fast suite: they fail under load, not on behaviour). Run capped:
//   ~/dev/ce-fleet/bin/host-room demo emp-slow --cpu 200% --mem 2G -- node --test test/empires.slow.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import '../src/gameplay_blocks.js';
import '../src/content/medieval.js';
import { PLANNERS } from '../src/structgen/index.js';
import { fakeTerrain } from '../src/structgen/terrain.js';
import { EmpireSim } from '../src/empires/sim.js';
import { FACTION_KEYS } from '../src/empires/lore.js';

const SEED = 1234;
test('seats: plan < 20 ms (median), sections < 1 ms on average', () => {
  const times = [];
  for (let i = 0; i < 12; i++) { const T = fakeTerrain({ base: 120, amp: 5, seed: i + 60 }), s = { kind: 'empire_seat', type: 'empire_seat', x: 0, z: 0, id: 9000 + i, r: 30 }; const t0 = performance.now(); PLANNERS.empire_seat(s, T, SEED); times.push(performance.now() - t0); }
  times.sort((a, c) => a - c); const med = times[6];
  const T = fakeTerrain({ base: 120, amp: 5, seed: 3 }), s = { kind: 'empire_seat', type: 'empire_seat', x: 0, z: 0, id: 1000 + 3 * 7919, r: 30 }; s.y = T.ground(0, 0);
  const p = PLANNERS.empire_seat(s, T, SEED), b = p.bb, arr = new Uint16Array(4096);
  let ox = 0, oy = 0, oz = 0; const sink = { set: (x, y, z, v) => { arr[(x - ox) + ((z - oz) << 4) + ((y - oy) << 8)] = v; }, get: (x, y, z) => arr[(x - ox) + ((z - oz) << 4) + ((y - oy) << 8)] };
  let n = 0, t0 = 0;
  for (let pass = 0; pass < 2; pass++) { n = 0; t0 = performance.now(); for (let cx = Math.floor(b.x0 / 16); cx <= Math.floor(b.x1 / 16); cx++) for (let cz = Math.floor(b.z0 / 16); cz <= Math.floor(b.z1 / 16); cz++) for (let cy = Math.floor(b.y0 / 16); cy <= Math.floor(b.y1 / 16); cy++) { ox = cx * 16; oy = cy * 16; oz = cz * 16; arr.fill(0); p.emit(sink, ox, oy, oz, ox + 15, oy + 15, oz + 15); n++; } }
  const avg = (performance.now() - t0) / n;
  console.log('empire seat perf:', JSON.stringify({ planMedianMs: +med.toFixed(2), sectionAvgMs: +avg.toFixed(3), sections: n }));
  assert.ok(med < 20, 'plan median ' + med);
  assert.ok(avg < 1, 'section avg ' + avg);
});

test('sim: 8 empires x 30 days in under 20 ms per simulated day', () => {
  const sim = new EmpireSim(); for (let i = 0; i < 8; i++) sim.ensure({ id: 100 + i, x: 3000 + i * 900, z: (i - 4) * 1500, faction: FACTION_KEYS[i & 3] });
  const ctx = () => ({ diff: 'hard', gates: { wake: true, raids: true, campaign: true }, targets: [{ id: 'home:1', kind: 'home', x: 50, z: 50, y: 70, worth: 2, danger: 0 }], power: 1, shadow: 0.3, spawn: { x: 0, z: 0 }, homes: [{ x: 50, z: 50 }] });
  const t0 = performance.now(); for (let h = 1; h <= 30 * 24; h++) sim.advance(h, ctx, 1); const ms = performance.now() - t0;
  console.log('empire sim perf:', JSON.stringify({ msPerDay8: +(ms / 30).toFixed(3) }));
  assert.ok(ms / 30 < 20, 'per simulated day ' + (ms / 30).toFixed(2) + ' ms');
});

test('tick cost: a world with several seats, an outpost and a raid: p99.9 under 1 ms per tick, mean under 0.05 ms, heavy work in idle time', async () => {
  const { BY_NAME: B } = await import('../src/blocks.js');
  const { SYSTEMS } = await import('../src/registry.js');
  const EMP = await import('../src/empires/index.js');
  const { fakeGame, fakePlayer, GROUND } = await import('./empires-world.mjs');
  const sys = SYSTEMS.find(s => s.name === 'empires');
  const p = fakePlayer(20, 20, { bed: [20, GROUND + 1, 20], inv: [{ id: B.iron_ingot, n: 4 }] });
  const sites = [{ kind: 'empire_seat', x: 3000, z: 100, id: 4701 }, { kind: 'empire_seat', x: -2500, z: 6000, id: 4702 }, { kind: 'empire_seat', x: 7000, z: -3000, id: 4703 }, { kind: 'empire_outpost', x: 1500, z: 300, id: 4704 }];
  const { g } = fakeGame({ sites, players: [p] });
  const idle = new Map(); g.idle = (fn, key) => idle.set(key, fn); globalThis.requestIdleCallback = () => 0;
  sys.load(undefined);
  const ticks = [];
  let idleWorst = 0;
  for (let t = 0; t < 24000 * 12; t++) {
    g.ticks = t; const t0 = performance.now(); sys.tick(g); ticks.push(performance.now() - t0);
    if (idle.size && t % 50 === 0) { const [k, fn] = idle.entries().next().value; idle.delete(k); const t1 = performance.now(); fn(g); idleWorst = Math.max(idleWorst, performance.now() - t1); }
  }
  ticks.sort((a, b) => a - b);
  const worst = ticks[ticks.length - 1], p999 = ticks[Math.floor(ticks.length * 0.999)], avg = ticks.reduce((a, b) => a + b, 0) / ticks.length;
  console.log('empires tick cost:', JSON.stringify({ seats: Object.values(EMP.EMPIRES.sites).length, avgMs: +avg.toFixed(4), p999Ms: +p999.toFixed(3), worstMs: +worst.toFixed(3), idleWorstMs: +idleWorst.toFixed(2), jobs: EMP.EMPIRES.perf.jobs, raids: [...EMP.EMPIRES.sim.E.values()].reduce((a, e) => a + e.raids.won + e.raids.lost + (e.raid ? 1 : 0), 0) }));
  assert.ok(p999 < 1, 'p99.9 per tick ' + p999);
  assert.ok(avg < 0.05, 'mean per tick ' + avg);   // the worst single tick is logged: on a loaded box it is a GC pause or the scheduler, not empire work
  delete globalThis.requestIdleCallback;
});
