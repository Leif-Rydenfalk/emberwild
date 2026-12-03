// The acoustics worker's Rust kernels (core/src/acoustics.rs via src/audio/acousticcore.js) give the same answers as
// the JS they replace on the main thread (README "Main-thread budget"): the room probe, occlusion, cave rays, the air
// flood, cave mouths, portals and wind shelter, on one world with rooms, caves, glass, leaves, doors, water and lava.
import './dom-stub.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { BLOCKS, BY_NAME as B } from '../src/blocks.js';
import '../src/gameplay_blocks.js';
import { Section } from '../src/chunkstore.js';
import { loadAcousticCore, acousticTablesNow } from '../src/audio/acousticcore.js';
import { mainTableFns, windowList, AcousticBridge } from '../src/audio/acousticsbridge.js';
import { scene, paths } from '../src/audio/acousticscene.js';
import { probe, RAYS } from '../src/audio/acoustics.js';
import { occlusionOf, propagate } from '../src/audio/propagation.js';
import { castRay, DIRS, AirFlood, findMouths } from '../src/audio/caves.js';
import { tracePortals, windShelter } from '../src/audio/portals.js';

// a 96 x 96 x 96 world (sections -3..2 sideways, 0..5 up); outside it nothing is loaded (-1)
const X0 = -48, Y0 = 0, S = 96;
const grid = new Uint16Array(S * S * S);
const at = (x, y, z) => (x - X0) + (z - X0) * S + (y - Y0) * S * S;
const inside = (x, y, z) => x >= X0 && x < X0 + S && z >= X0 && z < X0 + S && y >= Y0 && y < Y0 + S;
const h = (x, y, z) => { let v = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 2147483647); v = Math.imul(v ^ (v >>> 13), 1274126177); return ((v ^ (v >>> 16)) >>> 0) / 4294967296; };
for (let y = Y0; y < Y0 + S; y++) for (let z = X0; z < X0 + S; z++) for (let x = X0; x < X0 + S; x++) {
  let id = 0;
  if (y < 50) {
    id = B.stone;
    const cave = Math.sin(x / 7) + Math.cos(z / 9) + Math.sin(y / 5 + x / 13) > 1.3;        // winding caves
    if (cave && y > 6) id = 0;
    if (cave && y > 6 && y < 14 && x > 0) id = B.water;                                     // a flooded floor
    if (cave && y > 6 && y < 10 && x < -20) id = B.lava;
    if (y < 50 && y > 44 && h(x, y, z) < 0.02) id = B.dirt;
  } else if (y === 50) id = B.grass;
  // a plank house with a glass window and an open door at (10..20, 51..56, -6..6)
  if (x >= 10 && x <= 20 && z >= -6 && z <= 6 && y >= 51 && y <= 56) {
    const wall = x === 10 || x === 20 || z === -6 || z === 6 || y === 56;
    id = wall ? B.oak_planks : 0;
    if (wall && z === 6 && x >= 14 && x <= 16 && y >= 52 && y <= 54) id = B.glass;
    if (x === 10 && z === 0 && (y === 51 || y === 52)) id = 0;                               // the doorway
  }
  // a few trees
  for (const [tx, tz] of [[-20, 10], [-30, -25], [30, 30]]) {
    if (x === tx && z === tz && y > 50 && y < 56) id = B.oak_log;
    if (Math.abs(x - tx) <= 2 && Math.abs(z - tz) <= 2 && y >= 55 && y <= 58 && id === 0) id = B.oak_leaves;
  }
  // a cave mouth: a sloping shaft from the surface
  if (x >= -10 && x <= -6 && z >= 20 && z <= 24 && y <= 50 && y >= 50 - (x + 12) * 4) id = 0;
  grid[at(x, y, z)] = id;
}
const world = {
  dim: 0,
  get(x, y, z) { x = Math.floor(x); y = Math.floor(y); z = Math.floor(z); return inside(x, y, z) ? grid[at(x, y, z)] : -1; },
  skyExposed(x, y, z) { x = Math.floor(x); z = Math.floor(z); for (let yy = Math.floor(y) + 1; yy < Y0 + S; yy++) { const b = this.get(x, yy, z); if (b > 0 && BLOCKS[b].opaque) return false; } return true; },
};
function sectionOf(cx, cy, cz) {
  const s = new Section(0);
  for (let y = 0; y < 16; y++) for (let z = 0; z < 16; z++) for (let x = 0; x < 16; x++) s.set(x + (z << 4) + (y << 8), world.get(cx * 16 + x, cy * 16 + y, cz * 16 + z));
  return s;
}
let C = null;
async function core() {
  if (C) return C;
  C = await loadAcousticCore();
  assert.ok(C, 'the core wasm has the acoustics kernels');
  C.setTables(acousticTablesNow(BLOCKS, mainTableFns()));
  for (let cy = 0; cy < 6; cy++) for (let cz = -3; cz < 3; cz++) for (let cx = -3; cx < 3; cx++) C.put(cx, cy, cz, sectionOf(cx, cy, cz).toMsg());
  return C;
}
const close = (a, b, msg) => {
  if (typeof a === 'number' && typeof b === 'number') { assert.ok(Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a)), `${msg}: ${a} vs ${b}`); return; }
  if (a === null || b === null || typeof a !== 'object') { assert.equal(a, b, msg); return; }
  assert.deepEqual(Object.keys(a).sort(), Object.keys(b).sort(), msg + ' keys');
  for (const k of Object.keys(a)) close(a[k], b[k], msg + '.' + k);
};
// listener spots: in the open, in the house, in caves, by the water, near the lava, in the shaft, under the trees
const SPOTS = [[0.3, 52.6, 0.4], [15.5, 52.6, 0.5], [12.2, 53.1, -3.7], [-8.1, 46.6, 22.2], [-20.5, 56.1, 10.4], [30.2, 51.6, 30.9]];
for (let y = 8; y < 48; y += 3) for (let x = -44; x < 44; x += 11) for (let z = -44; z < 44; z += 13) if (world.get(x, y, z) === 0) SPOTS.push([x + 0.37, y + 0.61, z + 0.52]);

test('acoustics core: the window answers world.get, unloaded is -1', async () => {
  const C = await core();
  for (let i = 0; i < 4000; i++) { const x = (h(i, 1, 2) * 120 - 60), y = h(i, 3, 4) * 110 - 5, z = h(i, 5, 6) * 120 - 60; assert.equal(C.get(x, y, z), world.get(x, y, z), `get ${x},${y},${z}`); }
  assert.equal(C.live(), 216);
});
test('acoustics core: the room probe equals acoustics.js probe', async () => {
  const C = await core(); assert.ok(SPOTS.length > 30, 'enough spots: ' + SPOTS.length);
  for (const [x, y, z] of SPOTS) close(C.probe(x, y, z, RAYS), probe(world, x, y, z), `probe ${x},${y},${z}`);
});
test('acoustics core: occlusion equals propagation.js occlusionOf; propagate with it equals the JS', async () => {
  const C = await core();
  for (let i = 0; i < 600; i++) {
    const a = SPOTS[i % SPOTS.length], b = SPOTS[(i * 7 + 3) % SPOTS.length], j = h(i, 9, 9) * 3;
    close(C.occ(a[0], a[1], a[2], b[0] + j, b[1], b[2] - j, 4), occlusionOf(world, a[0], a[1], a[2], b[0] + j, b[1], b[2] - j, 4), 'occ ' + i);
  }
  const portal = { open: 0.6, dist: 3, dx: -1, dy: 0, dz: 0, enclosed: false }, L = { x: 15.5, y: 52.6, z: 0.5 };
  const q = { L, portal, wet: 0.3, list: [] }; SPOTS.slice(0, 20).forEach((s, i) => q.list.push('k' + i, s[0], s[1], s[2]));
  const res = paths(C, q);
  for (let i = 0; i < 20; i++) close(res[i * 2 + 1], propagate(world, L, { x: SPOTS[i][0], y: SPOTS[i][1], z: SPOTS[i][2] }, { portal, wet: 0.3 }), 'propagate ' + i);
});
test('acoustics core: cave rays, the air flood and the mouths equal caves.js', async () => {
  const C = await core();
  for (const [x, y, z] of SPOTS) {
    const rs = C.caveRays(x, y, z, DIRS);
    DIRS.forEach((d, i) => close(rs[i], castRay(world, x, y, z, d), `ray ${i} at ${x},${y},${z}`));
    const f = new AirFlood(); f.start(x, y, z); let n = 0; while (!f.step(world, 600) && n++ < 1000);
    const a = C.flood(x, y, z), b = f.result;
    for (const k of ['volume', 'open', 'far', 'way', 'water', 'lava']) close(a[k], b[k], `flood.${k} at ${x},${y},${z}`);
    assert.equal(a.farPts.length, b.farPts.length, 'farPts count');
    close(C.mouths(x, y, z, DIRS), findMouths(world, x, y, z, DIRS), `mouths at ${x},${y},${z}`);
  }
  assert.ok(SPOTS.some(([x, y, z]) => C.mouths(x, y, z, DIRS).length), 'the shaft is found as a mouth somewhere');
});
test('acoustics core: portals and wind shelter equal portals.js', async () => {
  const C = await core();
  for (const [x, y, z] of SPOTS) {
    close(C.portals(x, y, z), tracePortals(world, x, y, z), `portals at ${x},${y},${z}`);
    for (const dir of [[0.8, 0.6], [-1, 0.2], [0, -1]]) close(C.shelter(x, y, z, dir), windShelter(world, x, y, z, dir), `shelter at ${x},${y},${z}`);
  }
});
test('acoustics core: edits land in the window; drop forgets a section', async () => {
  const C = await core();
  assert.equal(C.get(15, 53, 0), 0);
  C.set(15, 53, 0, B.stone); grid[at(15, 53, 0)] = B.stone;
  assert.equal(C.get(15, 53, 0), B.stone);
  close(C.probe(15.5, 52.6, 0.5, RAYS), probe(world, 15.5, 52.6, 0.5), 'probe after the edit');
  C.set(15, 53, 0, 0); grid[at(15, 53, 0)] = 0;
  C.drop(-3, 0, -3); assert.equal(C.get(-48, 1, -48), -1); C.put(-3, 0, -3, sectionOf(-3, 0, -3).toMsg()); assert.equal(C.get(-48, 1, -48), world.get(-48, 1, -48));
});
test('acoustics scene: one cell in one call, the same parts', async () => {
  const C = await core();
  const K = { rays: RAYS, dirs: DIRS, refl: acousticTablesNow(BLOCKS, mainTableFns()).refl };
  const s = scene(C, K, { x: 15.5, y: 52.6, z: 0.5, py: 52.6, dim: 0, far: true }, null);
  close(s.probe, probe(world, 15.5, 52.6, 0.5), 'scene probe');
  close(s.portals, tracePortals(world, 15.5, 52.6, 0.5), 'scene portals');
  assert.equal(s.far.length, 32); assert.equal(s.rays.length, DIRS.length);
  assert.ok(s.ms < 50, 'a scene takes ' + s.ms.toFixed(2) + ' ms');
});
test('acoustics bridge: the window list and no worker in node', () => {
  const L = windowList(0, 3, 0); assert.equal(L.length, 9 * 7 * 9); assert.deepEqual(L[0].slice(0, 3), [0, 3, 0]);
  const b = new AcousticBridge({}); b.tick({ world, player: { pos: { x: 0, y: 60, z: 0 } } }); assert.equal(b.ready, false); assert.equal(b.dead, true);
});
// round 7: a failed worker leaves its reason, is started again after a pause, and an error reply frees its request
test('acoustics bridge: failure reason, retry, error replies and stall', () => {
  const made = [], G = globalThis, hadW = 'Worker' in G, hadWin = 'window' in G, oldW = G.Worker, oldWin = G.window;
  G.Worker = class { constructor() { this.msgs = []; made.push(this); } postMessage(m) { this.msgs.push(m); } terminate() { this.gone = true; } };
  if (!hadWin) G.window = {};
  try {
    const b = new AcousticBridge({}), game = { world: { dim: 0, get: () => 0, column: () => null, blockListeners: [], stats: {} }, player: { pos: { x: 0, y: 60, z: 0 } } };
    for (let i = 0; i < 400 && b.tablesN < 0; i++) b.tick(game);
    assert.equal(made.length, 1); assert.equal(b.ready, false, 'not ready before the worker says up');
    made[0].onmessage({ data: { t: 'up', ms: 3 } }); b.tick(game); assert.equal(b.ready, true);
    // a scene that threw in the worker: the error reply frees it, so the next one is asked
    const asked = made[0].msgs.filter(m => m.t === 'scene'); assert.ok(asked.length >= 1);
    made[0].onmessage({ data: { t: 'error', req: 'scene', key: asked[0].key, err: 'RuntimeError: unreachable' } });
    assert.equal(b.pend.has(asked[0].key), false); assert.equal(b.report().lastErr.msg, 'RuntimeError: unreachable');
    // the worker dies: the reason is kept, the main-thread path runs, a new worker comes after the pause
    made[0].onmessage({ data: { t: 'dead', err: 'CompileError: x' } });
    assert.equal(b.dead, true); assert.equal(b.ready, false); assert.equal(made[0].gone, true);
    const r = b.report(); assert.equal(r.err.kind, 'no wasm in the worker'); assert.equal(r.err.msg, 'CompileError: x'); assert.ok(r.env);
    b.tick(game); assert.equal(made.length, 1, 'no restart before the pause');
    b.retryAt = 0; b.tick(game); assert.equal(made.length, 2, 'started again'); assert.equal(b.dead, false);
    // a silent worker with requests out counts as failed
    b.lastMsg = performance.now() - 1e6; b.tick(game); assert.equal(b.dead, true); assert.match(b.err.kind, /init|stall/);
    // after the last retry it stays on the main thread
    for (let i = 0; i < 6; i++) { b.retryAt = 0; b.tick(game); if (b.w) b.fail('test'); }
    const n = made.length; b.retryAt = 0; b.tick(game); assert.equal(made.length, n); assert.equal(b.fails, 4);
  } finally { if (hadW) G.Worker = oldW; else delete G.Worker; if (!hadWin) delete G.window; else G.window = oldWin; }
});
