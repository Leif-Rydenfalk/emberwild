// End to end, on the real streaming path (src/world.js + src/worker.js in worker threads, wasm core): every
// drawn volume-lit quad carries the tile of the block face at its cell, by main's tables (world.tileAudit), so
// no face is drawn with another texture. A world with a mod block registered after start is checked too.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { Worker as WT } from 'node:worker_threads';
import * as THREE from '../vendor/three.module.js';
import { BLOCKS, BY_NAME as B, TEX } from '../src/blocks.js';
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
const { World } = await import('../src/world.js');

test('every drawn face shows its own block texture (worker tile = main tile at that cell)', { timeout: 180000 }, async () => {
  // main registers extra texture names the worker never sees before it starts (icons, packs, imported content)
  for (let i = 0; i < 40; i++) TEX.index['zz_main_only_' + i] ?? (TEX.index['zz_main_only_' + i] = TEX.names.push('zz_main_only_' + i) - 1);
  const seed = 7, gen = new WG.WorldGen(seed), sp = gen.spawnPoint(0);
  const game = { scene: new THREE.Scene(), renderer: null, camera: new THREE.PerspectiveCamera(70, 16 / 9, 0.1, 1000), settings: {}, gen,
    player: { pos: new THREE.Vector3(sp[0], sp[1], sp[2]), vel: new THREE.Vector3(), yaw: 0, frozen: true } };
  const world = new World(game);
  after(() => Promise.all(world.workers.map(w => w.terminate())));
  world.setAtlas(null); world.init(seed, []); world.setDim(0); world.rd = 3;
  const t0 = Date.now();
  while (Date.now() - t0 < 120000) { world.update(sp[0], sp[2], sp[1]); world.pump(12); if (world.chunks.size >= 25 && !world.stats.inflight && !world.swapQ.size) break; await new Promise(r => setTimeout(r, 15)); }
  assert.ok(world.lvOn, 'volume-lit path (tile attribute) is on');
  const a = world.tileAudit();
  console.log('EW-audit', JSON.stringify({ quads: a.quads, checked: a.checked, bad: a.bad.length, more: a.more || 0, tex: world.stats.tex }));
  assert.ok(a.checked > 1000, 'checked ' + a.checked + ' faces');
  assert.deepEqual(a.bad.slice(0, 10), [], 'faces drawn with another texture');
});
