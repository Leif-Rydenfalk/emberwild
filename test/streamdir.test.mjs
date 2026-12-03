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
// in the order main sent them (job ids), not grouped by worker
function loads(world) { const out = []; for (const w of FakeWorker.all) for (const m of w.posted) if (m.t === 'load') out.push(m); return out.sort((a, b) => a.id - b.id); }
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

// Round 14 (Leif's v0.53.134 dumps, 2026-12-02 030902 "why is it loading and scheduling and not cancelling work OVER THERE when
// I'm over here?? we're not even trying to load the current chunk I'm in": 101-121 jobs out on 5 workers against a cap of 40,
// the whole predicted path counted as tier 0; 0 of 47 columns round him ready). The in-flight count is bounded, and while the
// ground round the player is missing nothing behind them beyond 3 columns is asked, and what was queued there is taken back.
for (const [name, yaw, [fx, fz]] of DIRS) {
  test(`flying ${name} with nothing answered: in flight stays under cap + GROUND_OUT; behind beyond 3 is not asked; released once the ground is in`, () => {
    const { world, game, aim } = mkWorld(yaw);
    const P = game.player.pos; world.rdCur = world.rd;
    game.player.vel.set(fx, 0, fz); aim();   // 20 blocks a second: a long path ahead
    for (let k = 0; k < 6; k++) world.update(P.x, P.z, P.y);
    const cap = world.capOf();
    assert.ok(world.stats.inflight <= cap + 16, `${world.stats.inflight} in flight (cap ${cap})`);
    const pcx = Math.floor(P.x / 16), pcz = Math.floor(P.z / 16);
    const L = loads(world).filter(m => m.stream).map(m => [m.cx - pcx, m.cz - pcz]);
    const behind = L.filter(([dx, dz]) => { const d = Math.hypot(dx, dz); return d > 3 && (dx * fx + dz * fz) / d < -0.3; });
    assert.equal(behind.length, 0, `asked behind while the ground is missing: ${behind.map(a => a.join(',')).join(' ')}`);
    assert.ok(world.stats.behindHeld > 0, 'behind columns were held');
    assert.ok(L.some(([dx, dz]) => dx === 0 && dz === 0), 'the column under the player was asked');
    // the ground lands (everything answered): the columns behind are asked now
    answer(world); world.pump(100);
    game.player.vel.set(0, 0, 0);
    const L2 = [];   // answer() takes the posted messages: collect each round's loads first
    for (let k = 0; k < 6; k++) { world._nhT = 0; world.update(P.x, P.z, P.y); for (const m of loads(world)) if (m.stream) L2.push([m.cx - pcx, m.cz - pcz]); answer(world); world.pump(100); }   // _nhT: nearHoles caches 250 ms
    const behind2 = L2.filter(([dx, dz]) => { const d = Math.hypot(dx, dz); return d > 3 && (dx * fx + dz * fz) / d < -0.3; });
    assert.ok(behind2.length > 0, 'behind columns asked once the ground is in');
    assert.equal(world.stats.inflight, 0, 'every job answered: nothing stays in flight');
  });
}

// Round 13 (Leif 2026-11-30, v0.53.98-107: "we don't unload any chunks behind and don't load any chunks in front", "we're not
// even trying to load because other things hundreds of chunks away are being forwarded in the queue", "not a single
// resource loading the current chunk we're in"). The cause was not a flipped sign (the tests above pin the conventions):
// every 8 x 8 tile of columns belongs to one worker, the columns ahead all queued on that worker, its 7-job cap held them
// back, and the slots went down the list to columns behind on the other workers. These pin the fix.
for (const [name, yaw, F] of DIRS) {
  const [fx, fz] = F;
  test(`facing ${name}: the column under the player goes first, then the ground ring, then ahead nearer-first; behind last`, () => {
    const { world, game } = mkWorld(yaw);
    const P = game.player.pos, pcx = Math.floor(P.x / 16), pcz = Math.floor(P.z / 16);
    world.rdCur = world.rd;
    const first = new Map();   // column -> the order it was first sent in
    for (let k = 0; k < 40; k++) {
      world.update(P.x, P.z, P.y);
      for (const m of loads(world)) { const key = (m.cx - pcx) + ',' + (m.cz - pcz); if (!first.has(key)) first.set(key, first.size); }
      answer(world); world.pump(100);
    }
    assert.equal(first.get('0,0'), 0, 'the column under the player is the first job');
    const rank = (dx, dz) => first.get(dx + ',' + dz) ?? Infinity;
    // the ground ring (3 x 3 and the 4 at distance 2) before anything else
    let ringMax = 0; for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) if (dx * dx + dz * dz <= 4.5) ringMax = Math.max(ringMax, rank(dx, dz));
    assert.ok(ringMax < 13 + 4, `ground ring sent by job ${ringMax}`);
    // every column straight ahead goes before every column behind at the same or a smaller distance
    for (let d = 3; d <= world.rd; d++) {
      const a = rank(d * fx, d * fz), b = rank(-d * fx, -d * fz);
      assert.ok(a < b, `${d} ahead (job ${a}) before ${d} behind (job ${b})`);
      for (let e = 3; e <= d; e++) assert.ok(rank(e * fx, e * fz) < rank(-d * fx, -d * fz), `${e} ahead before ${d} behind`);
    }
    // ahead nearer-first
    for (let d = 3; d < world.rd; d++) assert.ok(rank(d * fx, d * fz) < rank((d + 1) * fx, (d + 1) * fz), `${d} ahead before ${d + 1} ahead`);
    // all of the in-view columns within 4 go before any column behind at 3 or more
    const front = [], back = [];
    for (const [k, r] of first) { const [dx, dz] = k.split(',').map(Number), d = Math.hypot(dx, dz), cos = d ? (dx * fx + dz * fz) / d : 1;
      if (d <= 4 && cos > 0.7) front.push(r); if (d >= 3 && cos < -0.7) back.push(r); }
    assert.ok(Math.max(...front) < Math.min(...back), `front up to job ${Math.max(...front)}, behind from job ${Math.min(...back)}`);
  });

  test(`facing ${name}: far work queued on the workers never starves the ground under the player`, () => {
    let fx = F[0], fz = F[1];
    const { world, game, aim } = mkWorld(yaw);
    const P = game.player.pos;
    world.rdCur = world.rd;
    world.update(P.x, P.z, P.y);   // fills the workers (nothing answered: every job stays queued)
    const before = loads(world).length;
    assert.ok(world.stats.inflight >= 20, `${world.stats.inflight} out`);
    // turn round and fly 5 columns the other way: the jobs still queued now lie behind; the new ground ring must go out
    // at once, past every cap, although nothing was answered
    game.player.yaw = yaw + Math.PI; fx = -fx; fz = -fz; P.x += fx * 80; P.z += fz * 80; aim();
    world._coT = 0; world._cxT = 0;
    world.update(P.x, P.z, P.y);
    const pcx = Math.floor(P.x / 16), pcz = Math.floor(P.z / 16);
    const sent = loads(world).slice(before).map(m => [m.cx - pcx, m.cz - pcz]);
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) assert.ok(world.cols.get(world.key(pcx + dx, pcz + dz))?.jobs > 0, `ground column ${dx},${dz} asked (${sent.map(a => a.join(',')).join(' ')})`);
    assert.deepEqual(sent[0], [0, 0], `the column under the player first (${sent.slice(0, 6).map(a => a.join(',')).join(' ')})`);
    // the ones now behind (worse than what waits) are taken back from the workers
    const cancels = []; for (const w of FakeWorker.all) for (const m of w.posted) if (m.t === 'cancel') cancels.push(...m.ids);
    assert.ok(cancels.length > 0, 'queued jobs behind are cancelled for the columns that now wait');
    // never a job of a column ahead of the player
    const byId = new Map(); for (const w of FakeWorker.all) for (const m of w.posted) if (m.t === 'load') byId.set(m.id, m);
    for (const id of cancels) { const m = byId.get(id); if (!m) continue; const dx = m.cx - pcx, dz = m.cz - pcz, d = Math.hypot(dx, dz);
      assert.ok(d > 2 && (dx * fx + dz * fz) / d < 0.5, `cancelled ${dx},${dz} (ahead or under the player)`); }
  });
}
