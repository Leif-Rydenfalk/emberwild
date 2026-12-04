// Strict 1:1 parity tests and speed benchmarks for Rust/WASM swept AABB collision & connect shapes
// (core/src/phys.rs vs JS twins moveJS / boxFreeJS in src/physics.js + src/connect.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { FakeWorld } from './fakeworld.mjs';
import { BY_NAME as B } from '../src/blocks.js';
import '../src/gameplay_blocks.js';
import '../src/content/index.js';
import * as core from '../src/core/core.js';
import { move, moveJS, boxFree, boxFreeJS, raycast, raycastJS, RAY_NON_LIQUID, RAY_LIQUID_OR_SOLID } from '../src/physics.js';

const ok = await core.ready();
assert.ok(ok && core.hasPhys() && core.hasPhysRay(), 'core_bg.wasm with phys + raycast kernels must load');

const Y = 64, Y1 = Y + 1;
function mkWorld(fill) {
  const w = new FakeWorld({ fill });
  const get = w.get.bind(w), set = w.set.bind(w);
  w.get = (x, y, z) => get(Math.floor(x), Math.floor(y), Math.floor(z));
  w.set = (x, y, z, b) => set(Math.floor(x), Math.floor(y), Math.floor(z), b);
  w.getRaw = w.get;
  return w;
}

function makeRichWorld() {
  const w = mkWorld((x, y) => (y <= Y ? B.stone : 0));
  // slabs, steps, fences (1.5 high!), stone walls, panes, stairs (straight + inner/outer corners), open/closed doors
  const slab = B.oak_slab ?? B.stone_slab;
  const fence = B.oak_fence;
  const wall = B.cobblestone_wall ?? B.stone_brick_wall;
  const pane = B.glass_pane ?? B.iron_bars;
  const st0 = B.oak_stairs_0 ?? B.stone_brick_stairs_0;
  const st2 = B.oak_stairs_2 ?? B.stone_brick_stairs_2;
  const doorC = B.oak_door_000, doorO = B.oak_door_010 ?? B.oak_door_000;

  if (slab) w.set(2, Y1, 0, slab);
  if (fence) { w.set(4, Y1, -1, fence); w.set(4, Y1, 0, fence); w.set(4, Y1, 1, fence); w.set(5, Y1, 0, B.stone); }
  if (wall) { w.set(-3, Y1, -1, wall); w.set(-3, Y1, 0, wall); w.set(-3, Y1, 1, wall); w.set(-3, Y1 + 1, 0, B.stone); }
  if (pane) { w.set(0, Y1, 4, pane); w.set(1, Y1, 4, pane); w.set(2, Y1, 4, B.stone); }
  if (st0 && st2) {
    w.set(-1, Y1, -3, st0); w.set(0, Y1, -3, st2); // corner stair
    w.set(1, Y1, -3, st0);
  }
  if (doorC) { w.set(7, Y1, 0, doorC); w.set(7, Y1 + 1, 0, B.oak_door_001 ?? doorC); }
  if (doorO) { w.set(7, Y1, 2, doorO); w.set(7, Y1, 3, doorO); } // double door
  // overhanging ceiling block
  w.set(1, Y1 + 2, 1, B.stone);
  return w;
}

function lcg(seed) {
  let s = seed >>> 0;
  return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
}

test('1:1 parity: 2000 swept AABB moves & boxFree checks across cubes, slabs, fences, walls, panes, stairs, doors', () => {
  const w = makeRichWorld();
  const rnd = lcg(20261205);
  for (let i = 0; i < 2000; i++) {
    const px = -5 + rnd() * 14, py = Y + 0.5 + rnd() * 3.5, pz = -5 + rnd() * 11;
    const ew = rnd() < 0.3 ? 1.4 : 0.6, eh = rnd() < 0.3 ? 0.9 : 1.8;
    const dx = (rnd() - 0.5) * 1.4, dy = (rnd() - 0.5) * 1.2, dz = (rnd() - 0.5) * 1.4;
    const step = rnd() < 0.6 ? 0.6 : 0, onG = rnd() < 0.5;

    const eJS = { pos: { x: px, y: py, z: pz }, w: ew, h: eh, onGround: onG };
    const eW = { pos: { x: px, y: py, z: pz }, w: ew, h: eh, onGround: onG };

    core.setMode('js');
    const rJS = moveJS(w, eJS, dx, dy, dz, step);
    core.setMode('wasm');
    const rW = move(w, eW, dx, dy, dz, step);

    assert.deepEqual(rW, rJS, `flags mismatch at iter ${i}`);
    assert.ok(Math.abs(eW.pos.x - eJS.pos.x) <= 1e-12, `x mismatch at ${i}: ${eW.pos.x} vs ${eJS.pos.x}`);
    assert.ok(Math.abs(eW.pos.y - eJS.pos.y) <= 1e-12, `y mismatch at ${i}: ${eW.pos.y} vs ${eJS.pos.y}`);
    assert.ok(Math.abs(eW.pos.z - eJS.pos.z) <= 1e-12, `z mismatch at ${i}: ${eW.pos.z} vs ${eJS.pos.z}`);

    const hw = ew / 2;
    const fJS = boxFreeJS(w, px - hw, py, pz - hw, px + hw, py + eh, pz + hw);
    const fW = boxFree(w, px - hw, py, pz - hw, px + hw, py + eh, pz + hw);
    assert.equal(fW, fJS, `boxFree mismatch at iter ${i}`);
  }
});

test('1:1 parity: live block edits via blockListeners stay coherent in WASM physics cache', () => {
  const w = mkWorld((x, y) => (y <= Y ? B.stone : 0));
  const run = (pos) => {
    const eJS = { pos: { ...pos }, w: 0.6, h: 1.8, onGround: true };
    const eW = { pos: { ...pos }, w: 0.6, h: 1.8, onGround: true };
    core.setMode('js'); const rJS = moveJS(w, eJS, 1.2, -0.08, 0, 0.6);
    core.setMode('wasm'); const rW = move(w, eW, 1.2, -0.08, 0, 0.6);
    assert.deepEqual(rW, rJS);
    assert.deepEqual(eW.pos, eJS.pos);
    return rW;
  };
  assert.equal(run({ x: 0.5, y: Y1, z: 0.5 }).hitX, false);
  w.set(1, Y1, 0, B.oak_fence);
  assert.equal(run({ x: 0.5, y: Y1, z: 0.5 }).hitX, true, 'fence blocks immediately after edit');
  w.set(1, Y1, 0, 0);
  assert.equal(run({ x: 0.5, y: Y1, z: 0.5 }).hitX, false, 'clear immediately after breaking fence');
});

test('speed benchmark: Rust/WASM move + boxFree vs JS (10000 moves + 10000 boxFree)', () => {
  const w = makeRichWorld();
  const rnd = lcg(424242);
  const N = 10000;
  const cases = Array.from({ length: N }, () => ({
    x: -4 + rnd() * 12, y: Y1 + rnd() * 1.5, z: -4 + rnd() * 9,
    dx: (rnd() - 0.5) * 0.5, dy: -0.08, dz: (rnd() - 0.5) * 0.5,
  }));
  // warm cache once
  core.setMode('wasm');
  for (let i = 0; i < 100; i++) { const c = cases[i]; move(w, { pos: { x: c.x, y: c.y, z: c.z }, w: 0.6, h: 1.8, onGround: true }, c.dx, c.dy, c.dz, 0.6); }

  core.setMode('js');
  const t0 = performance.now();
  let hitsJS = 0;
  for (let i = 0; i < N; i++) {
    const c = cases[i];
    const r = moveJS(w, { pos: { x: c.x, y: c.y, z: c.z }, w: 0.6, h: 1.8, onGround: true }, c.dx, c.dy, c.dz, 0.6);
    if (r.hitX || r.hitZ) hitsJS++;
    if (boxFreeJS(w, c.x - 0.3, c.y, c.z - 0.3, c.x + 0.3, c.y + 1.8, c.z + 0.3)) hitsJS++;
  }
  const jsMs = performance.now() - t0;

  core.setMode('wasm');
  const t1 = performance.now();
  let hitsW = 0;
  for (let i = 0; i < N; i++) {
    const c = cases[i];
    const r = move(w, { pos: { x: c.x, y: c.y, z: c.z }, w: 0.6, h: 1.8, onGround: true }, c.dx, c.dy, c.dz, 0.6);
    if (r.hitX || r.hitZ) hitsW++;
    if (boxFree(w, c.x - 0.3, c.y, c.z - 0.3, c.x + 0.3, c.y + 1.8, c.z + 0.3)) hitsW++;
  }
  const wasmMs = performance.now() - t1;

  assert.equal(hitsW, hitsJS, 'identical hit + free counts');
  const speedup = jsMs / Math.max(0.01, wasmMs);
  console.log(`# physics move+boxFree (${N}x each): JS ${jsMs.toFixed(2)} ms vs WASM ${wasmMs.toFixed(2)} ms (${speedup.toFixed(1)}x faster)`);
  assert.ok(wasmMs < jsMs, `WASM physics (${wasmMs.toFixed(2)} ms) must beat JS (${jsMs.toFixed(2)} ms)`);
});

test('1:1 parity: 2000 chaotic DDA raycasts (full, cross, water, fences, walls, panes, balustrades, stair corners, doors, axis-aligned)', () => {
  const w = makeRichWorld();
  // Add non-solid pickable blocks: water pool, flowers (cross), torches, glimmer trace
  if (B.water) { w.set(0, Y1, 2, B.water); w.set(1, Y1, 2, B.water); w.set(2, Y1, 2, B.water); }
  if (B.red_flower) { w.set(0, Y1, -2, B.red_flower); w.set(1, Y1, -2, B.red_flower); }
  if (B.torch) w.set(2, Y1, -2, B.torch);
  const traceId = Object.entries(B).find(([n]) => /glimmer_dust|redstone_wire|glimmer_trace/.test(n))?.[1];
  if (traceId) { w.set(3, Y1, -2, traceId); w.set(4, Y1, -2, traceId); }

  const filters = [
    RAY_NON_LIQUID,
    RAY_LIQUID_OR_SOLID,
    d => !d.liquid,
    (d, id) => id !== B.stone && !d.liquid,
  ];
  const rnd = lcg(777888);
  const eps = 1e-12;
  let hits = 0;

  for (let i = 0; i < 2000; i++) {
    const o = { x: -5 + rnd() * 14, y: Y1 + rnd() * 3.5, z: -5 + rnd() * 12 };
    let dx = rnd() - 0.5, dy = rnd() - 0.5, dz = rnd() - 0.5;
    // Include pure axis-aligned rays (zero components) and integer-aligned origins
    if (i % 25 === 0) { dx = 0; dy = 0; dz = rnd() < 0.5 ? 1 : -1; o.x = Math.floor(o.x); }
    else if (i % 25 === 1) { dy = 0; o.y = Math.floor(o.y); }
    const l = Math.hypot(dx, dy, dz) || 1;
    const d = { x: dx / l, y: dy / l, z: dz / l };
    const maxDist = 4 + rnd() * 24;
    const filter = filters[i % filters.length];

    core.setMode('js');
    const rJS = raycastJS(w, o, d, maxDist, filter);
    core.setMode('wasm');
    const rW = raycast(w, o, d, maxDist, filter);

    if (rJS === null) {
      assert.equal(rW, null, `ray ${i}: expected null, got ${JSON.stringify(rW)}`);
    } else {
      assert.ok(rW !== null, `ray ${i}: expected hit at ${rJS.x},${rJS.y},${rJS.z}, got null`);
      assert.equal(rW.x, rJS.x, `ray ${i} x`);
      assert.equal(rW.y, rJS.y, `ray ${i} y`);
      assert.equal(rW.z, rJS.z, `ray ${i} z`);
      assert.equal(rW.id, rJS.id, `ray ${i} id`);
      assert.equal(rW.rawId, rJS.rawId, `ray ${i} rawId`);
      assert.equal(rW.def, rJS.def, `ray ${i} def`);
      assert.deepEqual(rW.n, rJS.n, `ray ${i} normal`);
      assert.ok(Math.abs(rW.t - rJS.t) <= eps, `ray ${i} t: ${rW.t} vs ${rJS.t}`);
      for (let a = 0; a < 3; a++) assert.ok(Math.abs(rW.p[a] - rJS.p[a]) <= eps, `ray ${i} p[${a}]`);
      hits++;
    }
  }
  assert.ok(hits > 500, `expected many ray hits (${hits})`);
});

test('speed benchmark: Rust/WASM DDA raycast vs JS (10000 long rays up to 32 blocks)', () => {
  const w = makeRichWorld();
  if (B.water) for (let x = -2; x <= 6; x++) w.set(x, Y1, 2, B.water);
  const rnd = lcg(999111);
  const N = 10000;
  const rays = Array.from({ length: N }, () => {
    const o = { x: -8 + rnd() * 20, y: Y1 + 0.5 + rnd() * 4, z: -8 + rnd() * 18 };
    const dx = rnd() - 0.5, dy = -0.35 + rnd() * 0.5, dz = rnd() - 0.5;
    const l = Math.hypot(dx, dy, dz) || 1;
    return { o, d: { x: dx / l, y: dy / l, z: dz / l } };
  });
  const filter = RAY_NON_LIQUID;

  // Warm section cache (matches steady-state gameplay where sections around player are warm)
  core.setMode('wasm');
  for (let i = 0; i < N; i++) raycast(w, rays[i].o, rays[i].d, 32, filter);
  core.setMode('js');
  for (let i = 0; i < 1000; i++) raycastJS(w, rays[i].o, rays[i].d, 32, filter);

  core.setMode('js');
  const t0 = performance.now();
  let sumJS = 0;
  for (let i = 0; i < N; i++) {
    const h = raycastJS(w, rays[i].o, rays[i].d, 32, filter);
    if (h) sumJS += h.id + h.x + h.z;
  }
  const jsMs = performance.now() - t0;

  core.setMode('wasm');
  const t1 = performance.now();
  let sumW = 0;
  for (let i = 0; i < N; i++) {
    const h = raycast(w, rays[i].o, rays[i].d, 32, filter);
    if (h) sumW += h.id + h.x + h.z;
  }
  const wasmMs = performance.now() - t1;

  assert.equal(sumW, sumJS, 'identical raycast checksum');
  const speedup = jsMs / Math.max(0.01, wasmMs);
  console.log(`# physics DDA raycast (${N}x rays): JS ${jsMs.toFixed(2)} ms vs WASM ${wasmMs.toFixed(2)} ms (${speedup.toFixed(1)}x faster)`);
  assert.ok(wasmMs < jsMs, `WASM raycast (${wasmMs.toFixed(2)} ms) must beat JS (${jsMs.toFixed(2)} ms)`);
});
