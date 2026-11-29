// Headless cubic-chunk streaming bench (real src/world.js + src/worker.js in worker threads, wasm core, no GPU):
// boot at spawn, fill the ring, count draw calls from the player's view, drop the player 48 blocks underground and
// time until the sections around them are drawn, dig a block and time it to visible. Prints one JSON line.
//   node bench/cubicbench.mjs [--rd 6] [--workers 3]
// Run capped: ~/dev/ce-fleet/bin/host-room demo ew-cubic --cpu 300% --mem 2G -- nice -n 19 node bench/cubicbench.mjs
import { Worker as WT } from 'node:worker_threads';
import * as THREE from '../vendor/three.module.js';
import '../src/blocks.js';
import '../src/gameplay_blocks.js';
import { BY_NAME as B } from '../src/blocks.js';
import * as WG from '../src/worldgen.js';

const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const DEEP = +arg('deep', 112), RD = +arg('rd', 6), WK = +arg('workers', 3), EXTRA = arg('q', '');
globalThis.location = { search: '?workers=' + WK + (EXTRA ? '&' + EXTRA : '') };
const BOOT = `const { parentPort, workerData } = require('node:worker_threads');
globalThis.onmessage = null; globalThis.postMessage = (m, t) => parentPort.postMessage(m, t);
import(workerData.url).then(() => parentPort.on('message', (d) => globalThis.onmessage && globalThis.onmessage({ data: d })));`;
let msgBytes = 0;
globalThis.Worker = class {
  constructor(url) {
    this.w = new WT(BOOT, { eval: true, workerData: { url: String(url) } });
    this.w.on('message', (d) => { if (globalThis.__dbgCol && d && d.t === 'mesh' && d.cx === globalThis.__dbgCol[0] && d.cz === globalThis.__dbgCol[1]) console.log('pcmsg', Math.round(performance.timeOrigin + performance.now() - globalThis.__dbgT), 'wait', Math.round(d.st - d.rt), 'work', Math.round(d.wt - d.st), 'secs', JSON.stringify(d.secs), 'partial', !!d.partial, 'gens', d.gens, 'genMs', Math.round(d.genMs), 'nsec', d.nsec); if (d && d.t === 'mesh') for (const p of ['opaque', 'cutout', 'trans']) msgBytes += (d.mesh?.[p]?.v || 0) * 28; this.onmessage && this.onmessage({ data: d }); });
    this.w.on('error', (e) => this.onerror && this.onerror(e));
  }
  postMessage(m, t) { this.w.postMessage(m, t); }
  terminate() { return this.w.terminate(); }
};
const { World } = await import('../src/world.js');

const seed = 42, gen = new WG.WorldGen(seed), sp = gen.spawnPoint(0);
const game = { scene: new THREE.Scene(), renderer: null, camera: new THREE.PerspectiveCamera(70, 16 / 9, 0.1, 1000), settings: {}, gen,
  player: { pos: new THREE.Vector3(sp[0], sp[1], sp[2]), vel: new THREE.Vector3(), yaw: -Math.PI / 2, pitch: 0, frozen: true } };
const world = new World(game);
world.setAtlas(null); world.init(seed, []); world.setDim(0); world.rd = RD;
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
let bytesUp = 0, frameMs = [];
// section-ready latency as the player sees it (same for any engine): from the first frame a section is in a column's
// shown list (c.sent) to the first frame it is drawn (cubic: its geometry is in and not held back; 2x2 groups: its column
// is ready, i.e. its group mesh is in)
const askT = new Map(); let secLat = [];
const isDrawn = (c, cy) => c.has ? c.has.has(cy) && !world.held(c, cy) : c.ready && c.secs.has(cy);
const secScan = () => {
  const now = performance.now();
  for (const c of world.cols.values()) for (const cy of c.sent) {
    const k = c.cx + ',' + c.cz + ',' + cy, t = askT.get(k);
    if (t === undefined) { if (!isDrawn(c, cy)) askT.set(k, now); else askT.set(k, -1); }
    else if (t >= 0 && isDrawn(c, cy)) { secLat.push(now - t); askT.set(k, -1); }
  }
};
const secQ = () => { const s = [...secLat].sort((a, b) => a - b), q = (f) => s.length ? Math.round(s[Math.min(s.length - 1, Math.floor(f * s.length))]) : null; return { n: s.length, p50: q(0.5), p95: q(0.95), max: q(1) }; };
const frame = () => {
  const p = game.player.pos, t0 = performance.now();
  game.camera.position.copy(p); game.camera.position.y += 1.6; game.camera.rotation.set(game.player.pitch, game.player.yaw, 0, 'YXZ'); game.camera.updateMatrixWorld(); game.camera.matrixWorldInverse.copy(game.camera.matrixWorld).invert();
  world.update(p.x, p.z, p.y); world.pump(game.player.frozen ? 12 : 4); bytesUp += world._bytes || 0; secScan();
  if (!game.player.frozen) frameMs.push(performance.now() - t0);
};
const until = async (fn, ms = 120000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { frame(); if (fn()) return (Date.now() - t0) / 1000; await sleep(16); } return null; };
const pcx = Math.floor(sp[0] / 16), pcz = Math.floor(sp[2] / 16);
const ring = (r) => { const l = []; for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) if (dx * dx + dz * dz <= r * r) l.push([pcx + dx, pcz + dz]); return l; };
const readyAll = (l) => l.every(([x, z]) => world.chunks.has(world.key(x, z)));
// draw calls three would issue from the camera: visible meshes in the frustum, one per draw group (or one)
const drawCalls = () => {
  const cam = game.camera, fr = new THREE.Frustum(), m4 = new THREE.Matrix4(), s = new THREE.Sphere();
  m4.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); fr.setFromProjectionMatrix(m4);
  game.scene.updateMatrixWorld(true);
  let calls = 0, meshes = 0, inView = 0;
  world.group.traverse((o) => {
    if (!o.isMesh || !o.visible) return; meshes++;
    const g = o.geometry; if (!g.boundingSphere) g.computeBoundingSphere();
    s.copy(g.boundingSphere).applyMatrix4(o.matrixWorld); if (!fr.intersectsSphere(s)) return;
    inView++; calls += g.groups.length ? g.groups.filter(x => x.count > 0).length : (g.drawRange.count > 0 ? 1 : 0);
  });
  return { calls, inView, meshes };
};
const t0 = Date.now();
const boot3 = await until(() => readyAll(ring(1)));
const bootRing = await until(() => readyAll(ring(RD - 1)) && !world.stats.inflight && !world.swapQ.size, 180000);
game.player.frozen = false;
await until(() => !world.stats.inflight && !world.swapQ.size, 30000);
const lat = world.readyLat(true), secBoot = secQ(); secLat = [];
const dc = drawCalls();
// turn around (what was behind is loaded): draw calls behind
game.player.yaw += Math.PI; frame(); const dcBack = drawCalls(); game.player.yaw -= Math.PI;
// underground: 48 blocks under the surface at the spawn column; until the player's section and its 26 neighbours have
// blocks (loadedAt) and the player's column is drawn there
const P = game.player.pos, surf = world.top(Math.floor(P.x), Math.floor(P.z));
P.y = surf - DEEP; bytesUp = 0;
const around = () => { for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) if (!world.loadedAt(P.x + dx * 16, P.z + dz * 16, P.y + dy * 16)) return false; return true; };
const DBG = process.argv.includes('--debug'), tU = Date.now(); if (DBG) { globalThis.__dbgCol = [Math.floor(P.x / 16), Math.floor(P.z / 16)]; globalThis.__dbgT = performance.timeOrigin + performance.now(); }
const underS = await until(() => { if (DBG && Math.random() < 0.1) { let n = 0; for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) if (world.loadedAt(P.x + dx * 16, P.z + dz * 16, P.y + dy * 16)) n++; const pc = world.cols.get(world.key(Math.floor(P.x / 16), Math.floor(P.z / 16))); console.log('under', Date.now() - tU, 'ms', n, '/27 inflight', world.stats.inflight, 'swapQ', world.swapQ.size, 'inbox', world.inbox.length, 'pc jobs', pc?.jobs, 'sent', pc?.sent.join(), 'secs', [...(pc?.secs.keys() || [])].sort((a, b) => a - b).join()); } return around(); }, 60000);
const underLat = world.readyLat(true), secUnder = secQ(); secLat = [];
const underBytes = bytesUp;
await until(() => !world.stats.inflight && !world.swapQ.size, 30000);
const dcUnder = drawCalls();
// dig at the surface again: time to the worker's re-mesh in place
P.y = surf + 1; await until(() => !world.stats.inflight && !world.swapQ.size, 30000);
const dx = Math.floor(P.x) + 2, dz = Math.floor(P.z), dy = world.top(dx, dz); let digMs = null;
if (dy > 0) { const before = world.stats.meshed, td = performance.now(); world.setMany([[dx, dy, dz, 0]], { player: true }); await until(() => world.stats.meshed > before && ![...world.out.values()].some(o => o.u), 10000); digMs = +(performance.now() - td).toFixed(1); }
const pools = { used: 0, hi: 0, cap: 0 }; for (const g of world.groups.values()) for (const part in g.pools || {}) { const pl = g.pools[part]; pools.hi += pl.hi; pools.cap += pl.cap; for (const sk in g.secr) pools.used += g.secr[sk][part]?.[1] || 0; }
const fs = [...frameMs].sort((a, b) => a - b), q = (f) => fs.length ? +fs[Math.min(fs.length - 1, Math.floor(fs.length * f))].toFixed(2) : null;
const out = { rd: RD, workers: world.workers.length, boot3S: boot3, bootRingS: bootRing, lat: { total: lat.total, wait: lat.wait, work: lat.work, main: lat.main, n: lat.n }, draw: dc, drawBack: dcBack, underS, underLat: underLat.total, underMB: +(underBytes / 1e6).toFixed(2), drawUnder: dcUnder, digMs, edit: world.stats.editTrace, secBoot, secUnder, pools,
  frame: { p50: q(0.5), p95: q(0.95), max: q(1) }, tris: world.triangles(), mem: world.memory(), wallS: (Date.now() - t0) / 1000, msgMB: +(msgBytes / 1e6).toFixed(1) };
console.log('EW-cubicbench ' + JSON.stringify(out));
await Promise.all(world.workers.map(w => w.terminate()));
process.exit(0);
