// Session soak on the real streaming path (src/world.js + src/worker.js in worker threads): a long scripted walk with
// player digs, sped up (24 blocks/s for 4 minutes = 16 minutes of walking at 6 b/s, a dig every 0.5 s). Asserts that
// nothing grows with the session (session decay: Leif's reload fixed ghosting and chunk delay):
//   - worker memory (world.perfSample().w.mb, the workers' byte-accounted caches) stays under the cap and flat
//   - jobs in flight never stick (no job older than the watchdog limit at the end, in-flight back to 0)
//   - main-side maps (columns, groups, deferred, overrides, tile owners) stay bounded
//   - edit-to-visible: every dig shows the same frame (an instant override exists right after setMany) and the
//     worker's urgent re-mesh latency does not grow from the first third to the last
//   - no drawn column without blocks (dark/solid chunk bug): every member of a drawn 2x2 group with geometry is ready
// Slow suite only: node test/run.mjs test/soak.slow.mjs  (capped: host-room demo ew-soak --cpu 300% --mem 3G)
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { Worker as WT } from 'node:worker_threads';
import * as THREE from '../vendor/three.module.js';
import '../src/blocks.js';
import '../src/gameplay_blocks.js';
import * as WG from '../src/worldgen.js';

const BOOT = `const { parentPort, workerData } = require('node:worker_threads');
globalThis.onmessage = null; globalThis.postMessage = (m, t) => parentPort.postMessage(m, t);
import(workerData.url).then(() => parentPort.on('message', (d) => globalThis.onmessage && globalThis.onmessage({ data: d })));`;
globalThis.Worker = class {
  constructor(url) { this.w = new WT(BOOT, { eval: true, workerData: { url: String(url) } }); this.w.on('message', (d) => this.onmessage && this.onmessage({ data: d })); this.w.on('error', (e) => this.onerror && this.onerror(e)); }
  postMessage(m, t) { this.w.postMessage(m, t); }
  terminate() { return this.w.terminate(); }
};
globalThis.location = { search: '?workers=3' };
const { World } = await import('../src/world.js');

const SECS = +(process.env.EW_SOAK_S || 240), SPEED = 24;
const seed = 42, gen = new WG.WorldGen(seed), sp = gen.spawnPoint(0);
const game = { scene: new THREE.Scene(), renderer: null, camera: new THREE.PerspectiveCamera(70, 16 / 9, 0.1, 1000), settings: {}, gen,
  player: { pos: new THREE.Vector3(sp[0], sp[1], sp[2]), vel: new THREE.Vector3(), yaw: -Math.PI / 2, frozen: true } };
const world = new World(game);
after(() => Promise.all(world.workers.map(w => w.terminate())));
world.setAtlas(null); world.init(seed, []); world.setDim(0); world.rd = 6;
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const frame = () => {
  const p = game.player.pos;
  game.camera.position.copy(p); game.camera.rotation.set(0, game.player.yaw, 0, 'YXZ'); game.camera.updateMatrixWorld(); game.camera.matrixWorldInverse.copy(game.camera.matrixWorld).invert();
  world.update(p.x, p.z, p.y); world.pump(game.player.frozen ? 12 : 4);
};

test('soak: a long walk with digs leaves nothing growing', { timeout: (SECS + 240) * 1000 }, async () => {
  const pcx = Math.floor(sp[0] / 16), pcz = Math.floor(sp[2] / 16), b0 = Date.now();
  while (Date.now() - b0 < 120000) { frame(); await sleep(16); if (world.chunks.has(world.key(pcx, pcz)) && world.chunks.size >= 9) break; }
  game.player.frozen = false;
  const snaps = [], edits = [], darkBad = [];
  let digs = 0, instantMiss = 0, lastDig = 0, lastSnap = Date.now(), last = Date.now();
  const w0 = Date.now();
  while (Date.now() - w0 < SECS * 1000) {
    const now = Date.now(), dt = Math.min(0.1, (now - last) / 1000), el = (now - w0) / 1000; last = now;
    const yaw = -Math.PI / 2 + Math.sin(el / 30) * 1.2, p = game.player.pos;   // a wandering walk
    game.player.yaw = yaw; const dx = -Math.sin(yaw), dz = -Math.cos(yaw);
    game.player.vel.set(dx * SPEED, 0, dz * SPEED);
    p.x += dx * SPEED * dt; p.z += dz * SPEED * dt;
    const top = world.top(Math.floor(p.x), Math.floor(p.z)); if (top > 0) p.y = top + 1;
    if (now - lastDig > 500) {
      lastDig = now;
      const x = Math.floor(p.x + dx * 3), z = Math.floor(p.z + dz * 3), y = world.top(x, z);
      if (y > 0 && world.get(x, y, z) > 0) {
        world.setMany([[x, y, z, 0]], { player: true }); digs++;
        if (!world.overrides.has((x >> 4) + ',' + (z >> 4) + ',' + (y >> 4))) instantMiss++;
        if (world.stats.editMs != null) edits.push([el, world.stats.editMs]);
      }
    }
    frame();
    if (now - lastSnap > 20000) {
      lastSnap = now;
      const s = world.perfSample(); snaps.push({ el, ...s });
      // drawn group members must have their blocks
      for (const g of world.groups.values()) if (g.meshes.length) for (const [mx, mz] of g.members) { const c = world.cols.get(world.key(mx, mz)); if (c && !c.ready && !c.jobs && c.gotData === undefined && g.secr && Object.keys(g.secr).some(k => k.startsWith(mx + ',' + mz + ','))) darkBad.push([mx, mz, el]); }
    }
    await sleep(16);
  }
  // settle
  game.player.vel.set(0, 0, 0);
  const s0 = Date.now(); while (Date.now() - s0 < 60000 && (world.stats.inflight || world.swapQ.size)) { frame(); await sleep(16); }
  const end = world.perfSample();
  const third = (a, i) => a.slice(Math.floor(a.length * i / 3), Math.floor(a.length * (i + 1) / 3));
  const med = (a) => { a = a.slice().sort((x, y) => x - y); return a.length ? a[a.length >> 1] : 0; };
  const mb = snaps.map(s => s.w.mb), cols = snaps.map(s => s.cols);
  console.log('soak', JSON.stringify({ secs: SECS, digs, instantMiss, snaps: snaps.map(s => [Math.round(s.el), s.w.mb, s.w.secs, s.out, s.cols, s.groups, s.deferred, s.overrides, s.w.jobMs, s.w.secMs]), editFirst: med(third(edits.map(e => e[1]), 0)), editLast: med(third(edits.map(e => e[1]), 2)), end: { out: end.out, outAgeMs: end.outAgeMs, expired: end.expired, respawns: end.respawns }, darkBad: darkBad.slice(0, 5) }));
  assert.ok(digs > SECS, `digs happened (${digs})`);
  assert.ok(instantMiss <= digs * 0.05, `digs show the same frame (${instantMiss} of ${digs} without an instant mesh)`);
  assert.ok(Math.max(...mb) < 3 * 160, `worker memory under the caps (${Math.max(...mb)} MB)`);
  const mb2 = med(third(mb, 1)), mb3 = med(third(mb, 2));
  assert.ok(mb3 <= Math.max(mb2 * 1.5, mb2 + 40), `worker memory flat (${mb2} -> ${mb3} MB)`);
  assert.ok(Math.max(...cols) < 400, `columns bounded (${Math.max(...cols)})`);
  assert.ok(Math.max(...snaps.map(s => s.deferred)) < 200 && Math.max(...snaps.map(s => s.overrides)) < 64, 'deferred and overrides bounded');
  assert.equal(end.out, 0, 'every job answered after settling');
  assert.equal(end.respawns, 0, 'no worker had to be replaced');
  const eF = med(third(edits.map(e => e[1]), 0)), eL = med(third(edits.map(e => e[1]), 2));
  assert.ok(eL <= Math.max(eF * 2, eF + 100), `edit-to-visible latency flat (${Math.round(eF)} -> ${Math.round(eL)} ms)`);
  assert.equal(darkBad.length, 0, `no drawn column without blocks (${JSON.stringify(darkBad.slice(0, 3))})`);
});
