// Strict 1:1 parity tests and speed benchmarks for Rust/WASM Mob AI A* pathfinding & path smoothing
// (core/src/nav.rs vs JS twin in src/systems/parity/ai/nav.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { FakeWorld } from './fakeworld.mjs';
import { BY_NAME as B } from '../src/blocks.js';
import '../src/gameplay_blocks.js';
import * as core from '../src/core/core.js';
import {
  cachedGet, resetBudget, BUDGET,
  startSearch, stepSearch, searchResult, freeSearch, findPath, smooth,
  startSearchJS, stepSearchJS, smoothJS,
} from '../src/systems/parity/ai/nav.js';

const ok = await core.ready();
assert.ok(ok && core.hasNav(), 'core_bg.wasm with nav kernels must load');

const Y = 64, Y1 = Y + 1;
const mkWorld = (fill) => {
  const w = new FakeWorld({ fill });
  const get = w.get.bind(w), set = w.set.bind(w);
  w.get = (x, y, z) => get(Math.floor(x), Math.floor(y), Math.floor(z));
  w.set = (x, y, z, b) => set(Math.floor(x), Math.floor(y), Math.floor(z), b);
  return w;
};

function compareFindAndSmooth(label, w, from, goal, prof, max = 600) {
  const get = cachedGet(w);
  core.setMode('js');
  resetBudget(1); BUDGET.left = 1e9;
  const rJS = findPath(get, from, goal, prof, max);
  const sJS = rJS ? smoothJS(get, from, rJS.path, prof) : null;

  core.setMode('wasm');
  resetBudget(1); BUDGET.left = 1e9;
  const rW = findPath(get, from, goal, prof, max);
  const sW = rW ? smooth(get, from, rW.path, prof) : null;

  if (rJS === null) {
    assert.equal(rW, null, `${label}: both null`);
    return;
  }
  assert.ok(rW, `${label}: wasm found path`);
  assert.equal(rW.done, rJS.done, `${label}: done`);
  assert.equal(rW.nodes, rJS.nodes, `${label}: exact nodes expanded`);
  assert.deepEqual(rW.path, rJS.path, `${label}: exact raw path`);
  assert.deepEqual(sW, sJS, `${label}: exact smoothed path`);
}

test('1:1 parity: Mob A* and smooth across walls, doors, stairs, lava, gaps, ladders, water, wide mobs and pits', () => {
  const baseProf = { h: 2, maxFall: 3, climb: false, swim: true, doors: null, noGap: false, wide: false, hw: 0.3 };

  // 1. Stone wall with detour + shut/open doors
  {
    const w = mkWorld((x, y) => (y <= Y ? B.stone : 0));
    for (let z = -6; z <= 6; z++) { w.set(3, Y1, z, B.stone); w.set(3, Y1 + 1, z, B.stone); }
    compareFindAndSmooth('wall detour', w, [0, Y1, 0], [6, Y1, 0], baseProf);

    w.setMany([[3, Y1, 0, B.oak_door_000], [3, Y1 + 1, 0, B.oak_door_001]]);
    compareFindAndSmooth('closed door blocked', w, [0, Y1, 0], [6, Y1, 0], baseProf);
    compareFindAndSmooth('closed door openable', w, [0, Y1, 0], [6, Y1, 0], { ...baseProf, doors: 'open' });
    compareFindAndSmooth('closed door breakable', w, [0, Y1, 0], [6, Y1, 0], { ...baseProf, doors: 'break' });
  }

  // 2. Stairs + drops
  {
    const w = mkWorld((x, y) => (y <= Y ? B.stone : 0));
    for (let k = 0; k < 5; k++) for (let y = 0; y <= k; y++) w.set(2 + k, Y1 + y, 0, B.stone);
    compareFindAndSmooth('up stairs', w, [0, Y1, 0], [6, Y1 + 5, 0], baseProf);
    compareFindAndSmooth('down stairs', w, [6, Y1 + 5, 0], [0, Y1, 0], baseProf);
  }

  // 3. Lava hazard + water crossing
  {
    const w = mkWorld((x, y) => (y <= Y ? B.stone : 0));
    for (let x = 2; x <= 4; x++) for (let z = -2; z <= 2; z++) w.set(x, Y, z, B.lava);
    compareFindAndSmooth('around lava', w, [0, Y1, 0], [6, Y1, 0], baseProf);

    const w2 = mkWorld((x, y) => (y <= Y ? (x >= 2 && x <= 4 ? B.water : B.stone) : 0));
    compareFindAndSmooth('water swim', w2, [0, Y1, 0], [6, Y1, 0], baseProf);
    compareFindAndSmooth('water no-swim', w2, [0, Y1, 0], [6, Y1, 0], { ...baseProf, swim: false });
  }

  // 4. 1-block gap jump (allowed vs noGap)
  {
    const w = mkWorld((x, y) => (y <= Y && x !== 3 ? B.stone : 0));
    compareFindAndSmooth('gap jump allowed', w, [0, Y1, 0], [6, Y1, 0], baseProf);
    compareFindAndSmooth('gap jump limp', w, [0, Y1, 0], [6, Y1, 0], { ...baseProf, noGap: true });
  }

  // 5. Ladder climbing + spider wall climbing
  {
    const w = mkWorld((x, y, z) => {
      if (y <= Y) return B.stone;
      if (x === 5 && z === 0 && y <= Y + 5) return B.stone;
      if (x >= 4 && x <= 6 && z >= -1 && z <= 1 && y === Y + 5) return B.stone;
      if (x === 5 && z === -1 && y > Y && y <= Y + 5) return B.ladder;
      return 0;
    });
    compareFindAndSmooth('ladder climb', w, [2, Y1, -1], [5, Y + 6, 0], baseProf, 1000);
    compareFindAndSmooth('spider climb', w, [2, Y1, 0], [5, Y + 6, 0], { ...baseProf, h: 1, climb: true }, 1000);
  }

  // 6. Wide 2x2 mob (golem / spider) through 1-wide vs 2-wide opening
  {
    const w = mkWorld((x, y, z) => {
      if (y <= Y) return B.stone;
      if (x === 4 && y <= Y + 2 && z !== 0 && !(z >= 5 && z <= 6)) return B.stone;
      return 0;
    });
    compareFindAndSmooth('wide 2x2 detour around 1-wide gap', w, [0, Y1, 0], [8, Y1, 0], { ...baseProf, wide: true, hw: 0.5 }, 1000);
  }

  // 7. Deep pit (partial/blocked)
  {
    const w = mkWorld((x, y, z) => (y <= Y && !(x >= 2 && x <= 8 && Math.abs(z) <= 8 && y >= Y - 6) ? B.stone : 0));
    compareFindAndSmooth('deep pit avoided', w, [0, Y1, 0], [5, Y - 6, 0], baseProf, 400);
  }
});

test('1:1 parity: multi-slice resumable A* and Leif 174344 ridge fixture match bit-for-bit', () => {
  const fx = JSON.parse(fs.readFileSync(new URL('./fixtures/leif-174344-ridge.json', import.meta.url), 'utf8'));
  const [ox, oy, oz] = fx.origin, [sx, sy, sz] = fx.size;
  const ids = fx.names.map(n => (n === 'air' ? 0 : (B[n] ?? B.stone)));
  const cells = new Uint16Array(sx * sy * sz);
  let idx = 0;
  for (let k = 0; k < fx.rle.length; k += 2) for (let c = 0; c < fx.rle[k + 1]; c++) cells[idx++] = ids[fx.rle[k]];
  const fill = (x, y, z) => {
    const a = x - ox, b = y - oy, c = z - oz;
    if (a < 0 || b < 0 || c < 0 || a >= sx || b >= sy || c >= sz) return b < 0 ? B.stone : 0;
    return cells[a + c * sx + b * sx * sz];
  };
  const w = mkWorld(fill);
  const get = cachedGet(w);
  const from = [Math.floor(fx.mob[0]), Math.floor(fx.mob[1]), Math.floor(fx.mob[2])];
  const goal = [Math.floor(fx.player[0]), Math.floor(fx.player[1]), Math.floor(fx.player[2])];
  const prof = { h: 3, maxFall: 3, climb: false, swim: true, doors: null, noGap: false, wide: false, hw: 0.3258 };

  core.setMode('js');
  const sJS = startSearchJS(get, from, goal, prof, 3000);
  core.setMode('wasm');
  const sW = startSearch(get, from, goal, prof, 3000);

  for (let step = 0; step < 20 && (!sJS.done && !sJS.over); step++) {
    BUDGET.left = 1e9;
    const nJS = stepSearchJS(sJS, 175);
    BUDGET.left = 1e9;
    const nW = stepSearch(sW, 175);
    assert.equal(nW, nJS, `slice ${step} spent`);
    assert.equal(sW.n, sJS.n, `slice ${step} total n`);
    assert.equal(sW.done, sJS.done, `slice ${step} done`);
    assert.equal(sW.over, sJS.over, `slice ${step} over`);
    assert.equal(sW.ver, sJS.ver, `slice ${step} ver`);
  }
  const rJS = searchResult(sJS), rW = searchResult(sW);
  freeSearch(sW);
  assert.ok(rJS && rW && rW.done);
  assert.deepEqual(rW.path, rJS.path, 'ridge raw path identical');
  core.setMode('wasm');
  assert.deepEqual(smooth(get, from, rW.path, prof), smoothJS(get, from, rJS.path, prof), 'ridge smoothed path identical');
});

test('1:1 parity: live world edits via blockListeners stay coherent in WASM section cache', () => {
  const w = mkWorld((x, y, z) => {
    if (y <= Y) return B.stone;
    if (x === 5 && Math.abs(z) <= 5 && y <= Y + 2) return B.stone;
    return 0;
  });
  const get = cachedGet(w);
  const prof = { h: 2, maxFall: 3, climb: false, swim: true, doors: 'open', noGap: false, wide: false, hw: 0.3 };

  compareFindAndSmooth('before doorway edit', w, [0, Y1, 0], [10, Y1, 0], prof, 800);
  w.setMany([[5, Y1, 0, B.oak_door_000], [5, Y1 + 1, 0, B.oak_door_001]]);
  compareFindAndSmooth('after doorway edit', w, [0, Y1, 0], [10, Y1, 0], prof, 800);

  core.setMode('wasm');
  BUDGET.left = 1e9;
  const r = findPath(get, [0, Y1, 0], [10, Y1, 0], prof, 800);
  assert.ok(r && r.done && r.path.some(([x, , z]) => x === 5 && z === 0), 'walks through newly opened doorway');

  // Seal it back up and verify WASM cache immediately reflects the stone block
  w.setMany([[5, Y1, 0, B.stone], [5, Y1 + 1, 0, B.stone]]);
  compareFindAndSmooth('after sealing doorway', w, [0, Y1, 0], [10, Y1, 0], prof, 800);
});

test('speed benchmark: Rust/WASM nav A* + smooth vs JS on 3-high U pocket (30 searches)', () => {
  const W = 12;
  const w = mkWorld((x, y, z) => {
    if (y <= Y) return B.stone;
    if (y > Y + 3) return 0;
    return (x === -W || x === W || (z === -W && x >= -W && x <= W)) && z >= -W && z <= W ? B.stone : 0;
  });
  const get = cachedGet(w);
  const prof = { h: 2, maxFall: 3, climb: false, swim: true, doors: null, noGap: false, wide: false, hw: 0.3 };

  // Warm both caches once (in real gameplay, world sections stay cached across ticks)
  core.setMode('js'); BUDGET.left = 1e9; findPath(get, [0, Y1, -3], [0, Y1, -W - 4], prof, 3000);
  core.setMode('wasm'); BUDGET.left = 1e9; findPath(get, [0, Y1, -3], [0, Y1, -W - 4], prof, 3000);

  const ITERS = 30;
  core.setMode('js');
  const t0 = performance.now();
  let nodesJS = 0;
  for (let i = 0; i < ITERS; i++) {
    BUDGET.left = 1e9;
    const r = findPath(get, [(i % 5) - 2, Y1, -3], [0, Y1, -W - 4], prof, 3000);
    if (r) { smoothJS(get, [(i % 5) - 2, Y1, -3], r.path, prof); nodesJS += r.nodes; }
  }
  const jsMs = performance.now() - t0;

  core.setMode('wasm');
  const t1 = performance.now();
  let nodesW = 0;
  for (let i = 0; i < ITERS; i++) {
    BUDGET.left = 1e9;
    const r = findPath(get, [(i % 5) - 2, Y1, -3], [0, Y1, -W - 4], prof, 3000);
    if (r) { smooth(get, [(i % 5) - 2, Y1, -3], r.path, prof); nodesW += r.nodes; }
  }
  const wasmMs = performance.now() - t1;
  assert.equal(nodesW, nodesJS, 'benchmark expanded identical node count');

  const speedupNav = jsMs / Math.max(0.01, wasmMs);
  console.log(`# nav A* + smooth (${ITERS}x, ${nodesW} nodes): JS ${jsMs.toFixed(2)} ms vs WASM ${wasmMs.toFixed(2)} ms (${speedupNav.toFixed(1)}x faster)`);
  assert.ok(wasmMs < jsMs, `WASM nav (${wasmMs.toFixed(2)} ms) must beat JS (${jsMs.toFixed(2)} ms)`);
});
