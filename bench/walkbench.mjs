// Headless streaming bench (real src/world.js + src/worker.js in worker threads, wasm core, no GPU):
// a scripted walk + turn + dig, per device class. Reports frame time of the main-thread streaming work
// (world.update + world.pump + worker message handling = the 'outside' part of a frame) as p50/p95/p99/max,
// the in-flight maximum against the cap, and how often the ground ahead was loaded.
//   node bench/walkbench.mjs [--class desktop|phone] [--seconds 120] [--json]
// Run capped: ~/dev/ce-fleet/bin/host-room demo ew-bench-$RANDOM --cpu 400% --mem 4G -- node bench/walkbench.mjs
import { Worker as WT } from 'node:worker_threads';
import * as THREE from '../vendor/three.module.js';
import '../src/blocks.js';
import '../src/gameplay_blocks.js';
import { BY_NAME as B } from '../src/blocks.js';
import * as WG from '../src/worldgen.js';

const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const TICKS = !process.argv.includes('--no-ticks');
const OLDPRIO = process.argv.includes('--old-prio');
const CLASS = arg('class', 'desktop'), SECS = +arg('seconds', 120), JSON_OUT = process.argv.includes('--json');
// --speed B: blocks/s (6 walk, 5.6 sprint-ish 7, creative fly 11, elytra 30-40); --straight: no turning (a flight line)
const SPEED = +arg('speed', 6), STRAIGHT = process.argv.includes('--straight');
const PROFILES = { desktop: null, phone: { kind: 'phone', workers: 2, lodWorkers: 1, maxSecs: 2500 } };
const RD = { desktop: 8, m1: 8, phone: 4 }[CLASS] ?? 8;
// m1: the 8-core rule of src/world.js (4 chunk workers); --workers N overrides any class
const WK = +arg('workers', CLASS === 'm1' ? 4 : 0); const TILE = arg('tile', ''); globalThis.location = { search: '?' + (WK ? 'workers=' + WK + '&' : '') + (TILE ? 'tile=' + TILE + '&' : '') + (OLDPRIO ? 'viewfirst=0' : '') + (process.argv.includes('--pregen') ? '&pregen=1' : '') + (process.argv.includes('--no-prewarm') ? '&prewarm=0' : '') };

const BOOT = `const { parentPort, workerData } = require('node:worker_threads');
globalThis.onmessage = null; globalThis.postMessage = (m, t) => parentPort.postMessage(m, t);
import(workerData.url).then(() => parentPort.on('message', (d) => globalThis.onmessage && globalThis.onmessage({ data: d })));`;
let msgMs = 0, msgMax = 0, gens = 0, secs = 0, upMs = 0, pumpMs = 0, splitN = 0;   // world.update / world.pump ms over the walk (FPS builder)
globalThis.Worker = class {
  constructor(url) {
    this.w = new WT(BOOT, { eval: true, workerData: { url: String(url) } });
    this.w.on('message', (d) => { if (d && d.t === 'mesh') { gens += d.gens || 0; secs += d.nsec || 0; } const t = performance.now(); this.onmessage && this.onmessage({ data: d }); const e = performance.now() - t; msgMs += e; msgMax = Math.max(msgMax, e); });
    this.w.on('error', (e) => this.onerror && this.onerror(e));
  }
  postMessage(m, t) { this.w.postMessage(m, t); }
  terminate() { return this.w.terminate(); }
};
const { World } = await import('../src/world.js');

export async function bench({ cls = CLASS, seconds = SECS, rd = RD } = {}) {
  const seed = 42, gen = new WG.WorldGen(seed), sp = gen.spawnPoint(0);
  const game = { scene: new THREE.Scene(), renderer: null, camera: new THREE.PerspectiveCamera(70, 16 / 9, 0.1, 1000), settings: {}, gen, mobile: PROFILES[cls] || null,
    player: { pos: new THREE.Vector3(sp[0], sp[1], sp[2]), vel: new THREE.Vector3(6, 0, 0), yaw: -Math.PI / 2, frozen: true } };
  const world = new World(game);
  world.setAtlas(null); world.init(seed, []); world.setDim(0); world.rd = rd;
  const cap = world.workers.length * (game.mobile ? 6 : 8);
  const frames = [], sleep = (ms) => new Promise(r => setTimeout(r, ms));
  let lastHole = 0, holeN = 0, holeSec = 0;
  const aheadCols = [];
  let maxIn = 0, walkFrames = 0, aheadOk = 0, digs = 0, fluids = 0, ticks = 0;
  const frame = () => {
    const p = game.player.pos; msgMs = 0; const t0 = performance.now();
    game.camera.position.copy(p); game.camera.rotation.set(0, game.player.yaw, 0, 'YXZ'); game.camera.updateMatrixWorld(); game.camera.matrixWorldInverse.copy(game.camera.matrixWorld).invert();
    world.update(p.x, p.z, p.y); const t1 = performance.now(); world.pump(game.player.frozen ? 12 : 4);
    if (!game.player.frozen) { upMs += t1 - t0; pumpMs += performance.now() - t1; splitN++; }
    const ms = performance.now() - t0 + msgMs; maxIn = Math.max(maxIn, world.stats.inflight);
    return ms;
  };
  const pcx = Math.floor(sp[0] / 16), pcz = Math.floor(sp[2] / 16), b0 = Date.now();
  while (Date.now() - b0 < 120000) {
    frame(); await sleep(16);
    let n = 0; for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) if (world.chunks.has(world.key(pcx + dx, pcz + dz))) n++;
    if (n === 9) break;
  }
  const bootS = (Date.now() - b0) / 1000, g0 = gens, s0 = secs, wT0 = Date.now();
  game.player.frozen = false;
  // script: walk 6 b/s, turn a full circle every 20 s (walk direction follows), dig the block ahead every 2 s
  let last = Date.now(), lastDig = 0; const w0 = Date.now();
  while (Date.now() - w0 < seconds * 1000) {
    const now = Date.now(), dt = (now - last) / 1000, el = (now - w0) / 1000; last = now;
    const yaw = STRAIGHT ? -Math.PI / 2 : -Math.PI / 2 + (el / 20) * Math.PI * 2 * 0.25, p = game.player.pos;   // a slow quarter turn per 20 s
    game.player.yaw = yaw; const dx = -Math.sin(yaw), dz = -Math.cos(yaw);
    game.player.vel.set(dx * SPEED / 20, 0, dz * SPEED / 20);   // the game's vel is blocks per tick
    p.x += dx * SPEED * dt; p.z += dz * SPEED * dt;
    // columns ready straight ahead (consecutive from the player): how far streaming is ahead of you
    { let n = 0; for (let k = 1; k <= rd; k++) { if (!world.chunks.has(world.key(Math.floor((p.x + dx * 16 * k) / 16), Math.floor((p.z + dz * 16 * k) / 16)))) break; n++; } aheadCols.push(n); }
    const top = world.top(Math.floor(p.x), Math.floor(p.z)); if (top > 0) p.y = top + 1;
    if (now - lastDig > 2000) { lastDig = now; const x = Math.floor(p.x + dx * 2), z = Math.floor(p.z + dz * 2), y = world.top(x, z); if (y > 0) { world.setMany([[x, y, z, 0]]); digs++; } }
    if (TICKS) {
      // flowing water ahead (fluid path) and random ticks (grass/dirt, crops) all around: each its own small setMany,
      // like the game's fluid and random-tick systems
      const fx = Math.floor(p.x + dx * 12), fz = Math.floor(p.z + dz * 12), fy = world.top(fx, fz);
      if (fy > 0) { const k = 1 + (frames.length % 7), list = []; for (let i = -2; i <= 2; i++) list.push([fx + i, fy + 1, fz, B['water_flow_' + k] ?? B.water]); world.setMany(list); fluids++; }
      for (let r = 0; r < 6; r++) {
        const tx = Math.floor(p.x + (Math.random() - 0.5) * 16 * rd), tz = Math.floor(p.z + (Math.random() - 0.5) * 16 * rd), ty = world.top(tx, tz);
        if (ty > 0) { const id = world.get(tx, ty, tz); world.setMany([[tx, ty, tz, id === B.grass ? B.dirt : id === B.dirt ? B.grass : id]]); ticks++; }
      }
    }
    frames.push(frame());
    if (now - lastHole >= 1000) { lastHole = now; holeN++; const h = world.holes(); if (h) holeSec++; }
    const ccx = Math.floor(p.x / 16), ccz = Math.floor(p.z / 16);
    walkFrames++; if (world.chunks.has(world.key(ccx, ccz)) && world.chunks.has(world.key(Math.floor((p.x + dx * 24) / 16), Math.floor((p.z + dz * 24) / 16)))) aheadOk++;
    await sleep(16);
  }
  const walkS = (Date.now() - wT0) / 1000, genPerS = +((gens - g0) / walkS).toFixed(1), secPerS = +((secs - s0) / walkS).toFixed(1);
  // arrive somewhere new (1500 blocks on) and look around: time until no voxel column in view is missing, first
  // facing ahead, then after turning 180° (what was behind was never loaded)
  game.player.vel.set(0, 0, 0); { const p = game.player.pos; p.x += 1500; const t = world.top(Math.floor(p.x), Math.floor(p.z)); p.y = t > 0 ? t + 1 : gen.surfaceY?.(Math.floor(p.x), Math.floor(p.z)) ?? p.y; }
  const fillTime = async () => { const r0 = Date.now(); while (Date.now() - r0 < 60000) { frame(); await sleep(16); if (!world.holes()) return (Date.now() - r0) / 1000; } return null; };
  const arriveS = await fillTime();
  game.player.yaw += Math.PI;
  const fillS = await fillTime();
  const d0 = Date.now(); while (Date.now() - d0 < 30000 && world.stats.inflight) { frame(); await sleep(16); }
  // steady world.update: the settled ring, 400 calls in a row standing still (no messages handled between): the per-frame
  // scan of every column (the fastest of 12 runs of 50, ms a call: the machine's load only adds)
  const upRuns = []; { const p = game.player.pos; for (let r = 0; r < 12; r++) { const t = performance.now(); for (let i = 0; i < 50; i++) world.update(p.x, p.z, p.y); upRuns.push((performance.now() - t) / 50); } }
  const steadyUp = +Math.min(...upRuns).toFixed(3);
  let pinBytes = 0; for (const m of world.pinned.values()) pinBytes += typeof m === 'number' ? 8 : (m.d?.byteLength || 0) + (m.pal?.byteLength || 0);
  const s = [...frames].sort((a, b) => a - b), q = (f) => +s[Math.min(s.length - 1, Math.floor(s.length * f))].toFixed(2);
  const out = { class: cls, workers: world.workers.length, rd, seconds, bootS, frames: frames.length, p50: q(0.5), p95: q(0.95), p99: q(0.99), max: q(1),
    speed: SPEED, aheadColsP10: [...aheadCols].sort((a, b) => a - b)[Math.floor(aheadCols.length * 0.1)] ?? null, aheadColsMed: [...aheadCols].sort((a, b) => a - b)[aheadCols.length >> 1] ?? null, aheadCols0: +(aheadCols.filter(n => n === 0).length / Math.max(1, aheadCols.length)).toFixed(3),
    msgMax: +msgMax.toFixed(2), inflightMax: maxIn, cap, capped: world.stats.capped || 0, ahead: +(aheadOk / walkFrames).toFixed(3), digs, arriveFillS: arriveS, holesPerMin: +(holeSec * 60 / Math.max(1, holeN)).toFixed(1), turnFillS: fillS, fluids, ticks, deferred: world.stats.deferred || 0, genPerS, secPerS, gensTotal: gens, pinned: world.pinned.size, pinWant: world.pinWant.size, pinMB: +(pinBytes / 1e6).toFixed(2), heapMB: Math.round(process.memoryUsage().heapUsed / 1e6), updateMs: +(upMs / Math.max(1, splitN)).toFixed(3), pumpMs: +(pumpMs / Math.max(1, splitN)).toFixed(3), steadyUp, end: world.stats.inflight };
  await Promise.all(world.workers.map(w => w.terminate()));
  return out;
}

if (import.meta.url === 'file://' + process.argv[1]) {
  const r = await bench();
  console.log(JSON_OUT ? JSON.stringify(r) : `EW-bench ${r.class}: frame p50 ${r.p50} p95 ${r.p95} p99 ${r.p99} max ${r.max} ms; message max ${r.msgMax} ms; in flight max ${r.inflightMax}/${r.cap}; ground ahead ${(r.ahead * 100).toFixed(1)}%; at ${r.speed} b/s ready ahead median ${r.aheadColsMed} cols, p10 ${r.aheadColsP10}, at the edge ${(r.aheadCols0 * 100).toFixed(1)}%; boot ${r.bootS} s; holes/min ${r.holesPerMin}, new place: view filled in ${r.arriveFillS} s, ${r.turnFillS} s after a 180° turn; ${r.digs} digs, ${r.fluids} water flows, ${r.ticks} random ticks (${r.deferred} re-meshes merged); ${r.pinned} pinned sections ${r.pinMB} MB (${r.pinWant} wanted); main heap ${r.heapMB} MB; per frame world.update ${r.updateMs} ms, pump ${r.pumpMs} ms (messages apart); steady world.update ${r.steadyUp} ms; walking: ${r.genPerS} sections generated/s, ${r.secPerS} meshed/s (${r.gensTotal} generated in all)`);
  process.exit(0);
}
