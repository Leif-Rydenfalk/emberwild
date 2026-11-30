// Streaming direction (Leif 2026-11-30, v0.53.98: "the chunk loading direction is off ... when I turn around it loads correctly,
// otherwise it doesn't. And it doesn't unload any chunks kilometres behind ... the sign is flipped"). The camera is set up
// exactly like main.js (rotation order YXZ, rotation.y = player.yaw, looking down -Z at yaw 0) and faces +X, -X, +Z, -Z in
// turn: the first jobs world.update sends must lie in front of the camera, flying makes the path ahead come first, and after
// a long flight no column behind beyond rd + 3 is held. Fake workers answer every load at once (as in evict.test.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three.module.js';
import '../src/gameplay_blocks.js';
import * as WG from '../src/worldgen.js';
import { Section } from '../src/chunkstore.js';

class FakeWorker { constructor() { this.posted = []; FakeWorker.all.push(this); } postMessage(m) { this.posted.push(m); } terminate() {} }
FakeWorker.all = [];
globalThis.Worker = FakeWorker;
const { World } = await import('../src/world.js');
const gen = new WG.WorldGen(42);
const air = new Section(0).toMsg(null);

// yaw -> where the camera looks (three.js: -Z at yaw 0)
const DIRS = [['-Z', 0, [0, -1]], ['+X', -Math.PI / 2, [1, 0]], ['+Z', Math.PI, [0, 1]], ['-X', Math.PI / 2, [-1, 0]]];

function mkWorld(yaw) {
  FakeWorker.all.length = 0;
  const camera = new THREE.PerspectiveCamera(70, 16 / 9, 0.05, 1000);
  const game = { scene: new THREE.Scene(), renderer: null, camera, settings: {}, gen, player: { pos: new THREE.Vector3(8, 90, 8), vel: new THREE.Vector3(), yaw, pitch: 0 } };
  const world = new World(game);
  world.instantEdits = false; world.init(42, []); world.setDim(0); world.rd = 6;
  const aim = () => { camera.position.copy(game.player.pos); camera.rotation.set(0, 0, 0); camera.rotation.order = 'YXZ'; camera.rotation.y = game.player.yaw; camera.rotation.x = game.player.pitch; camera.updateMatrixWorld(); };
  aim();
  return { world, game, camera, aim };
}
function loads(world) { const out = []; for (const w of FakeWorker.all) for (const m of w.posted) if (m.t === 'load') out.push(m); return out; }
function answer(world) {
  for (const w of FakeWorker.all) {
    const msgs = w.posted.splice(0);
    for (const j of msgs) {
      if (j.t !== 'load') continue;
      const secs = j.force ? j.list : (j.need || []), secr = [], ranges = []; let v = 0;
      for (const cy of secs) { secr.push([j.cx, j.cz, cy, v, 4]); ranges.push([j.cx, j.cz, cy, v, 4]); v += 4; }
      const opaque = v ? { v, pos: new Float32Array(v * 3).fill(1), uv: new Float32Array(v * 2), lt: new Uint8Array(v * 4), fx: new Uint8Array(v * 2), tile: new Uint16Array(v), secr, ranges } : null;
      const vols = {}; for (const cy of j.vol || []) if (secs.includes(cy) || j.list.includes(cy)) vols[j.cx + ',' + j.cz + ',' + cy] = new Uint8Array(32000);
      const data = Object.fromEntries((j.data || []).map(cy => [cy, air]));
      const base = secs.length ? Math.min(...secs) : 0;
      world.inbox.push({ t: 'mesh', id: j.id, dim: j.dim, cx: j.cx, cz: j.cz, members: [[j.cx, j.cz]], secs, ox: j.cx * 16, oz: j.cz * 16, es: j.es, list: j.list, mesh: { opaque, cutout: null, trans: null }, data, light: {}, vols, tint: null, gen: j.gen, baseY: base * 16, y0: base * 16, y1: (base + 1) * 16, ms: 1 });
    }
  }
}

for (const [name, yaw, [fx, fz]] of DIRS) {
  test(`camera facing ${name}: the camera's forward is (${fx}, ${fz}), the first jobs past the ground ring lie in front`, () => {
    const { world, game, camera } = mkWorld(yaw);
    const d = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
    assert.ok(Math.abs(d.x - fx) < 1e-6 && Math.abs(d.z - fz) < 1e-6, `camera looks along ${d.x.toFixed(2)},${d.z.toFixed(2)}`);
    // the forward world.js streams by (same formula as world.update) agrees with the camera
    assert.ok(Math.abs(-Math.sin(yaw) - fx) < 1e-6 && Math.abs(-Math.cos(yaw) - fz) < 1e-6);
    const P = game.player.pos, pcx = Math.floor(P.x / 16), pcz = Math.floor(P.z / 16);
    world.rdCur = world.rd;   // the whole ring wanted at once (the ring otherwise grows from 2)
    world.update(P.x, P.z, P.y);
    const L = loads(world).filter(m => m.stream);
    assert.ok(L.length >= 10, `${L.length} jobs sent`);
    // jobs leave in priority order: past the 3 x 3 ground ring, the first ones must face the camera
    const ahead = L.map(m => [m.cx - pcx, m.cz - pcz]).filter(([dx, dz]) => dx * dx + dz * dz > 4.5).slice(0, 12);
    const dots = ahead.map(([dx, dz]) => (dx * fx + dz * fz) / Math.hypot(dx, dz));
    const mean = dots.reduce((a, b) => a + b, 0) / dots.length;
    assert.ok(mean > 0.5, `first jobs facing ${name}: mean cos ${mean.toFixed(2)} (${ahead.map(a => a.join(',')).join(' ')})`);
    assert.ok(dots.every(c => c > -0.2), `a job behind the camera went first: ${ahead.map(a => a.join(',')).join(' ')}`);
    // the priority itself: a column 4 ahead beats the column 4 behind, by view and by travel
    const pA = world.viewPrio(4 * fx, 4 * fz, 16, true, fx, fz), pB = world.viewPrio(-4 * fx, -4 * fz, 16, false, fx, fz);
    assert.ok(pA < pB, `ahead ${pA} vs behind ${pB}`);
  });

  test(`flying ${name} (camera along): the path ahead comes first; columns behind past rd + 3 are dropped`, () => {
    const { world, game, aim } = mkWorld(yaw);
    const P = game.player.pos, R = world.rd + 3;
    for (let step = 0; step < 60; step++) {
      P.x += fx * 16; P.z += fz * 16; game.player.vel.set(fx * 20 / 20, 0, fz * 20 / 20); aim();   // ~20 blocks a second
      for (let k = 0; k < 4; k++) { world.update(P.x, P.z, P.y); answer(world); world.pump(100); }
    }
    const pcx = Math.floor(P.x / 16), pcz = Math.floor(P.z / 16);
    for (const c of world.cols.values()) { const dx = c.cx - pcx, dz = c.cz - pcz; assert.ok(dx * dx + dz * dz <= R * R, `column ${c.cx},${c.cz} (${dx},${dz} from the player) still held`); }
    // path priority: with the velocity along the facing, the column 3 ahead outranks the one 3 behind
    world.update(P.x, P.z, P.y);
    const pa = world.viewPrio(3 * fx, 3 * fz, 9, true, fx, fz), pb = world.viewPrio(-3 * fx, -3 * fz, 9, false, fx, fz);
    assert.ok(pa < pb, `ahead ${pa} vs behind ${pb}`);
    assert.ok(world.pathPrio(3 * fx, 3 * fz) !== null && world.pathPrio(-3 * fx, -3 * fz) === null, 'the path runs ahead, not behind');
    // the columns just ahead are in (no hole in front)
    for (let k = 1; k <= 2; k++) { const c = world.cols.get(world.key(pcx + k * fx, pcz + k * fz)); assert.ok(c?.ready, `column ${k} ahead ready`); }
  });
}
