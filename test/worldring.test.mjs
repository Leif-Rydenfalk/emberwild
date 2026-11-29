// The real streaming path (src/world.js + src/worker.js in worker threads, wasm core): a 3x3 ring around spawn
// loads, block data reaches the main thread for every section the region buffers draw (world.get never -1 for
// a drawn section), walking and raycasting cross column borders, a dug block never lights up brighter than its
// surroundings, and re-meshed sections never reference an empty light volume.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { Worker as WT } from 'node:worker_threads';
import * as THREE from '../vendor/three.module.js';
import { BLOCKS, BY_NAME as B } from '../src/blocks.js';
import '../src/gameplay_blocks.js';
import * as WG from '../src/worldgen.js';
import { move, raycast } from '../src/physics.js';

// browser-style module Worker on top of worker_threads
const BOOT = `const { parentPort, workerData } = require('node:worker_threads');
globalThis.onmessage = null; globalThis.postMessage = (m, t) => parentPort.postMessage(m, t);
import(workerData.url).then(() => parentPort.on('message', (d) => globalThis.onmessage && globalThis.onmessage({ data: d })));`;
globalThis.Worker = class {
  constructor(url) { this.w = new WT(BOOT, { eval: true, workerData: { url: String(url) } }); this.w.on('message', (d) => this.onmessage && this.onmessage({ data: d })); this.w.on('error', (e) => this.onerror && this.onerror(e)); }
  postMessage(m, t) { this.w.postMessage(m, t); }
  terminate() { return this.w.terminate(); }
};
const { World } = await import('../src/world.js');

const seed = 42, gen = new WG.WorldGen(seed), sp = gen.spawnPoint(0);
const game = { scene: new THREE.Scene(), renderer: null, camera: new THREE.PerspectiveCamera(70, 16 / 9, 0.1, 1000), settings: {}, gen,
  player: { pos: new THREE.Vector3(sp[0], sp[1], sp[2]), vel: new THREE.Vector3(), yaw: 0 } };
game.camera.position.copy(game.player.pos);
const world = new World(game);
world.instantEdits = true;   // the instant-edit path is opt-in (?instant=1); these cases test it
after(() => Promise.all(world.workers.map(w => w.terminate())));
world.setAtlas(null);
world.init(seed, []);
world.setDim(0);
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const pcx = Math.floor(sp[0] / 16), pcz = Math.floor(sp[2] / 16);
const ring = [];
for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) ring.push([pcx + dx, pcz + dz]);
async function settle(ms = 120000, until = () => ring.every(([x, z]) => world.chunks.has(world.key(x, z))) && !world.swapQ.size && !world.stats.inflight) {
  const t0 = Date.now();
  // done: the predicate holds and the ring has stopped growing (between two growth steps nothing is in flight)
  while (Date.now() - t0 < ms) { world.update(game.player.pos.x, game.player.pos.z, game.player.pos.y); world.pump(4); if (until() && world.rdCur >= world.rd) return true; await sleep(15); }
  return false;
}

test('3x3 ring: every column that is drawn has its block data (no invisible walls)', async () => {
  assert.ok(await settle(), 'ring loaded');
  for (const [cx, cz] of ring) {
    const c = world.chunks.get(world.key(cx, cz));
    assert.ok(c.secs.size > 0, `column ${cx},${cz} has sections`);
    const y = world.top(cx * 16 + 8, cz * 16 + 8);
    assert.ok(y > -1, `column ${cx},${cz} surface found`);
    assert.ok(world.get(cx * 16 + 8, y, cz * 16 + 8) > 0, `world.get on column ${cx},${cz}`);
  }
  // every drawn section has its blocks on main (cubic chunks: sections land one by one)
  let drawn = 0;
  for (const g of world.groups.values()) for (const sk in g.secr) { const [x, z, y] = sk.split(',').map(Number), c = world.cols.get(world.key(x, z)); drawn++; assert.ok(c?.secs.has(y), `drawn section ${sk} has its blocks`); }
  assert.ok(drawn > 9, 'sections drawn: ' + drawn);
});

test('walking and raycasting across a column border', async () => {
  const x0 = (pcx + 1) * 16 - 4, z = pcz * 16 + 8;
  let y = -1; for (let x = x0; x < x0 + 8; x++) y = Math.max(y, world.top(x, z));
  y += 1;
  const L = [];
  for (let x = x0 - 1; x < x0 + 9; x++) { L.push([x, y, z, B.stone]); for (let k = 1; k <= 3; k++) L.push([x, y + k, z, 0]); }
  world.setMany(L);
  const e = { pos: new THREE.Vector3(x0 + 0.5, y + 1, z + 0.5), w: 0.6, h: 1.8 };
  for (let i = 0; i < 80; i++) move(world, e, 0.1, -0.08, 0, 0.6);
  assert.ok(e.pos.x > (pcx + 1) * 16 + 2, `walked across the border to x=${e.pos.x.toFixed(2)}`);
  const hit = raycast(world, new THREE.Vector3(e.pos.x - 3, y + 2.5, z + 0.5), new THREE.Vector3(1, -0.4, 0).normalize(), 12, (d) => d.solid);
  assert.ok(hit && hit.id > 0, 'ray hits a real block across the border');
});

test('digging: the instant section mesh never lights up brighter than its surroundings', async () => {
  const x = pcx * 16 + 8, z = pcz * 16 + 8, y = world.top(x, z) - 2;
  let around = 0;
  for (let dx = -3; dx <= 3; dx++) for (let dy = -3; dy <= 3; dy++) for (let dz = -3; dz <= 3; dz++) { const v = world._light(x + dx, y + dy, z + dz); if (v > 0) around = Math.max(around, v >> 4, v & 15); }
  world.setMany([[x, y, z, 0]]);
  const ov = world.overrides.get(Math.floor(x / 16) + ',' + Math.floor(z / 16) + ',' + Math.floor(y / 16));
  assert.ok(ov, 'instant override shown');
  let mx = 0;
  for (const m of ov.meshes) { const lt = m.geometry.attributes.lt.array; for (let i = 0; i < lt.length; i++) mx = Math.max(mx, lt[i]); }
  assert.ok(mx <= around * 17 + 1, `override light ${mx / 17} <= surroundings ${around}`);
});

test('re-meshed sections never reference an empty light volume', async () => {
  for (let k = 0; k < 3; k++) { world.remeshAll(); await settle(60000, () => !world.stats.inflight && !world.swapQ.size); }
  const filled = world.lv?.filled || new Set();
  let n = 0;
  for (const g of world.groups.values()) for (const part in g.pools) {
    const a = g.pools[part].geo.attributes, ls = a.ls?.array, fx = a.fx.array;
    if (!ls) continue;
    for (const sk in g.secr) { const r = g.secr[sk][part]; if (!r) continue; for (let v = r[0]; v < r[0] + r[1]; v++) if (fx[v * 2] === 0) { n++; assert.ok(filled.has(ls[v]), `volume-lit vertex of ${sk} uses slot ${ls[v]} with no volume`); } }
  }
  assert.ok(n > 0, 'volume-lit faces checked');
});

// Leif v0.44: "the whole world shifts when I remove a block" - nothing but the edited sections may move
test('digging a block moves no other geometry; the instant mesh sits where the final mesh lands', async () => {
  await settle(60000, () => !world.stats.inflight && !world.swapQ.size);
  const snap = () => {
    const out = new Map();
    for (const [gk, g] of world.groups) for (const m of g.meshes) {
      const p = m.geometry.attributes.position.array, o = m.position;
      let sx = 0, sy = 0, sz = 0, n = 0;
      for (let i = 0; i < p.length; i += 3) { if (p[i] === 0 && p[i + 1] === 0 && p[i + 2] === 0) continue; sx += p[i] + o.x; sy += p[i + 1] + o.y; sz += p[i + 2] + o.z; n++; }
      out.set(gk + '/' + (m.userData.part || 'x') + '/' + m.renderOrder,   // part + draw order: the material may be an array (cull) or swap (fade)
       [sx / n, sy / n, sz / n, n, o.x, o.y, o.z]);
    }
    return out;
  };
  const x = pcx * 16 + 3, z = pcz * 16 + 3, y = world.top(x, z);
  const gkEdit = world.regKey(Math.floor(x / 16), Math.floor(y / 16), Math.floor(z / 16));   // the edited section's region
  const before = snap();
  world.setMany([[x, y, z, 0]]);
  // instant mesh: its quads must lie inside the edited section, in world space
  const key = Math.floor(x / 16) + ',' + Math.floor(z / 16) + ',' + Math.floor(y / 16), ov = world.overrides.get(key);
  assert.ok(ov && ov.meshes.length, 'instant mesh');
  for (const m of ov.meshes) {
    const p = m.geometry.attributes.position.array, o = m.position;
    for (let i = 0; i < p.length; i += 3) {
      const wx = p[i] + o.x, wy = p[i + 1] + o.y, wz = p[i + 2] + o.z;
      assert.ok(wx >= Math.floor(x / 16) * 16 - 0.01 && wx <= Math.floor(x / 16) * 16 + 16.01 && wy >= Math.floor(y / 16) * 16 - 0.01 && wy <= Math.floor(y / 16) * 16 + 16.01 && wz >= Math.floor(z / 16) * 16 - 0.01 && wz <= Math.floor(z / 16) * 16 + 16.01, `instant vertex ${wx},${wy},${wz} outside its section`);
    }
  }
  await settle(60000, () => !world.stats.inflight && !world.swapQ.size);
  const after = snap();
  for (const [k, b] of before) {
    if (k.startsWith(gkEdit + '/')) continue;
    const a = after.get(k);
    if (!a) continue;
    for (let i = 0; i < 3; i++) assert.ok(Math.abs(a[i] - b[i]) < 1e-6, `group ${k} moved: ${b.slice(0, 4)} -> ${a.slice(0, 4)}`);
  }
  // the edited group: same origin convention, centre within a block of where it was
  for (const [k, b] of before) {
    if (!k.startsWith(gkEdit + '/')) continue;
    const a = after.get(k); if (!a) continue;
    for (let i = 0; i < 3; i++) assert.ok(Math.abs(a[i] - b[i]) < 1, `edited group ${k} jumped: ${b.slice(0, 3)} -> ${a.slice(0, 3)}`);
  }
});

test('flowing water: batched per column, worker-meshed (no flat instant mesh), shown without a gap', async () => {
  await settle(60000, () => !world.stats.inflight && !world.swapQ.size);
  const x = pcx * 16 + 6, z = pcz * 16 + 6, y = world.top(x, z) + 1;
  const ov0 = world.overrides.size, posted = [];
  const orig = world.job.bind(world); world.job = (c, p, o) => { posted.push([c.cx, c.cz, p]); return orig(c, p, o); };
  const flow = [B.water, B.water_flow_1, B.water_flow_2, B.water_flow_3].filter(v => v !== undefined);
  for (let k = 0; k < flow.length; k++) world.setMany([[x, y, z, flow[k]], [x + 1, y, z, flow[(k + 1) % flow.length]]]);
  assert.equal(world.overrides.size, ov0, 'no instant meshes for fluid flow');
  assert.equal(posted.length, 0, 'nothing sent before the frame');
  world.pump(4);
  world.job = orig;
  const cols = new Set(posted.map(([cx, cz]) => cx + ',' + cz));
  assert.equal(posted.length, cols.size, 'one job per column per frame: ' + JSON.stringify(posted));
  assert.ok(await settle(60000, () => !world.stats.inflight && !world.swapQ.size), 'flow re-mesh lands');
  assert.equal(world.get(x, y, z), flow[flow.length - 1]);
});

test('a volume slot waiting for its real volume shows the section\'s own last light, never a reused bright one', () => {
  const c = world.chunks.get(world.key(pcx, pcz)), cy = [...c.light.keys()][0];
  const g = c.light.get(cy), v = world.lvFallback(c, cy);
  let gmax = 0; if (typeof g === 'number') gmax = g; else for (const l of g) gmax = Math.max(gmax, l >> 4);
  let vmax = 0; for (let i = 0; i < v.length; i += 4) vmax = Math.max(vmax, v[i] >> 4);
  assert.ok(vmax <= (typeof g === 'number' ? g >> 4 : gmax), `fallback sky ${vmax} <= section ${gmax}`);
  const empty = world.lvFallback({ light: new Map() }, 0);
  assert.ok(empty.every(b => b === 0), 'unknown light: dark');
});

test('digging 10 blocks down: every touched section of every touched column lands in one urgent round, ahead of ticks', async () => {
  world.instantEdits = false;   // the default: the worker re-mesh is what you see
  const x = pcx * 16 + 5, z = pcz * 16 + 5;
  let y = world.top(x, z);
  // random ticks elsewhere keep the queue busy (they must not hold the dig back)
  const busy = () => { for (let i = 0; i < 6; i++) { const tx = pcx * 16 - 8 + ((Math.random() * 40) | 0), tz = pcz * 16 - 8 + ((Math.random() * 40) | 0), ty = world.top(tx, tz); if (ty > 0) world.setMany([[tx, ty, tz, world.get(tx, ty, tz)]]); } };
  for (let i = 0; i < 10; i++, y--) {
    const k = world.key(pcx, pcz), before = world.stats.meshed;
    world.setMany([[x, y, z, 0]], { player: true });
    const urgentOut = [...world.out.values()].filter(o => o.u).length;
    assert.ok(urgentOut >= 1, 'the dig went out as an urgent job');
    assert.ok(!world.chunks.get(k).defer, 'nothing of the dug column waits behind another job');
    let frames = 0;
    while (frames < 400 && [...world.out.values()].some(o => o.u)) { busy(); world.update(game.player.pos.x, game.player.pos.z, game.player.pos.y); world.pump(4); frames++; await sleep(5); }
    assert.ok(![...world.out.values()].some(o => o.u), 'urgent jobs answered');
    assert.ok(!world.chunks.get(k).defer || !world.chunks.get(k).defer.geo.size, 'no uncovered section left for a later round');
    assert.equal(world.get(x, y, z), 0);
    assert.ok(world.stats.meshed > before);
  }
  world.instantEdits = true;
});
