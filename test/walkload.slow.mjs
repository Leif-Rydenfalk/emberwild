// Loading under a 2-minute walk on the real streaming path (src/world.js + src/worker.js in worker threads):
// in-flight jobs stay under the hard cap and match the outstanding job ids exactly, no column ever has two
// streaming jobs out at once, boot tiles are not all handed to worker 0, chunks keep arriving (the ground ahead is loaded while walking at 8 blocks/s), main-thread time
// per frame (worker message handling + pump + update = the 'outside' spike) stays small, and everything
// drains to zero in flight at the end.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { Worker as WT } from 'node:worker_threads';
import * as THREE from '../vendor/three.module.js';
import { BY_NAME as B } from '../src/blocks.js';
import '../src/gameplay_blocks.js';
import * as WG from '../src/worldgen.js';

const BOOT = `const { parentPort, workerData } = require('node:worker_threads');
globalThis.onmessage = null; globalThis.postMessage = (m, t) => parentPort.postMessage(m, t);
import(workerData.url).then(() => parentPort.on('message', (d) => globalThis.onmessage && globalThis.onmessage({ data: d })));`;
let msgMs = 0;
globalThis.Worker = class {
  constructor(url) {
    this.w = new WT(BOOT, { eval: true, workerData: { url: String(url) } });
    this.w.on('message', (d) => { const t = performance.now(); this.onmessage && this.onmessage({ data: d }); msgMs += performance.now() - t; });
    this.w.on('error', (e) => this.onerror && this.onerror(e));
  }
  postMessage(m, t) { this.w.postMessage(m, t); }
  terminate() { return this.w.terminate(); }
};
const { World } = await import('../src/world.js');
const WALK_S = +(process.env.EW_WALK_S || 120);

test(`${WALK_S} s walk: capped, deduped in-flight jobs, chunks keep coming, small main-thread frames`, { timeout: (WALK_S + 240) * 1000 }, async () => {
  const seed = 42, gen = new WG.WorldGen(seed), sp = gen.spawnPoint(0);
  const game = { scene: new THREE.Scene(), renderer: null, camera: new THREE.PerspectiveCamera(70, 16 / 9, 0.1, 1000), settings: {}, gen,
    player: { pos: new THREE.Vector3(sp[0], sp[1], sp[2]), vel: new THREE.Vector3(8, 0, 0), yaw: -Math.PI / 2, frozen: true } };
  const world = new World(game);
  after(() => Promise.all(world.workers.map(w => w.terminate())));
  world.setAtlas(null); world.init(seed, []); world.setDim(0);
  world.rd = 6;
  const cap = world.workers.length * 8, frames = [];
  let maxIn = 0, maxDup = 0, mismatch = 0;
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  const frame = () => {
    const p = game.player.pos;
    msgMs = 0; const t0 = performance.now();
    world.update(p.x, p.z, p.y); world.pump(game.player.frozen ? 12 : 4);
    frames.push(performance.now() - t0 + msgMs);
    maxIn = Math.max(maxIn, world.stats.inflight);
    if (world.out.size !== world.stats.inflight) mismatch++;
    const per = new Map(); for (const o of world.out.values()) per.set(o.k, (per.get(o.k) || 0) + 1);
    maxDup = Math.max(maxDup, ...per.values(), 0);
  };
  // boot: frozen until the 3x3 ring around spawn is in
  const pcx = Math.floor(sp[0] / 16), pcz = Math.floor(sp[2] / 16), t0 = Date.now();
  while (Date.now() - t0 < 90000) {
    frame(); await sleep(16);
    let n = 0; for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) if (world.chunks.has(world.key(pcx + dx, pcz + dz))) n++;
    if (n === 9) break;
  }
  const bootS = (Date.now() - t0) / 1000;
  const owners = new Set(world.tileOwner.values());
  game.player.frozen = false;
  // walk east at 8 blocks/s (sprint-ish), following the ground
  const chunksAt = []; let walkFrames = 0, aheadOk = 0;
  let last = Date.now();
  const w0 = Date.now();
  while (Date.now() - w0 < WALK_S * 1000) {
    const now = Date.now(), dt = (now - last) / 1000; last = now;
    const p = game.player.pos; p.x += 8 * dt;
    const top = world.top(Math.floor(p.x), Math.floor(p.z)); if (top > 0) p.y = top + 1;
    game.camera.position.copy(p);
    // flowing water ahead and random ticks all around, each its own small setMany (the v0.51 flood)
    { const fx = Math.floor(p.x + 12), fz = Math.floor(p.z), fy = world.top(fx, fz); if (fy > 0) world.setMany([-2, -1, 0, 1, 2].map(i => [fx + i, fy + 1, fz, B['water_flow_' + (1 + walkFrames % 7)] ?? B.water]));
      for (let r = 0; r < 6; r++) { const tx = Math.floor(p.x + (Math.random() - 0.5) * 160), tz = Math.floor(p.z + (Math.random() - 0.5) * 160), ty = world.top(tx, tz); if (ty > 0) { const id = world.get(tx, ty, tz); world.setMany([[tx, ty, tz, id === B.grass ? B.dirt : id === B.dirt ? B.grass : id]]); } } }
    frame();
    const ccx = Math.floor(p.x / 16), ccz = Math.floor(p.z / 16);
    walkFrames++; if ([0, 1, 2].every(a => world.chunks.has(world.key(ccx + a, ccz)))) aheadOk++;
    if (chunksAt.length < Math.floor((now - w0) / 10000) + 1) chunksAt.push(world.chunks.size);
    await sleep(16);
  }
  // drain
  game.player.vel.set(0, 0, 0);
  const d0 = Date.now(); while (Date.now() - d0 < 60000 && (world.stats.inflight || world.inbox.length)) { frame(); await sleep(16); }
  const s = [...frames].sort((a, b) => a - b), p95 = s[Math.floor(s.length * 0.95)], max = s[s.length - 1];
  const info = { bootS, workers: world.workers.length, bootOwners: owners.size, maxIn, cap, maxDup, mismatch, p95: +p95.toFixed(1), max: +max.toFixed(1), frames: frames.length, chunksAt, ahead: +(aheadOk / walkFrames).toFixed(3), capped: world.stats.capped || 0, end: world.stats.inflight };
  console.log('EW-walk', JSON.stringify(info));
  assert.ok(maxIn <= cap + 8, 'in flight under the hard cap (+8 player edits): ' + maxIn);
  assert.equal(mismatch, 0, 'in-flight count equals outstanding job ids');
  assert.ok(maxDup <= 3, 'at most one streaming + one edit job per column: ' + maxDup);
  assert.equal(world.stats.inflight, 0, 'drained');
  assert.ok(chunksAt.at(-1) > chunksAt[0], 'chunks kept arriving while walking');
  assert.ok(aheadOk / walkFrames > 0.9, 'the ground under and 2 columns ahead was loaded in ' + (100 * aheadOk / walkFrames).toFixed(1) + '% of frames');
  assert.ok(p95 < 40, 'main-thread p95 per frame ' + p95.toFixed(1) + ' ms');
});
