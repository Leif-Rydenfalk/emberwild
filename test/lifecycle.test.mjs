// Section lifecycle races on the main thread (src/world.js), reproduced deterministically with fake workers: the test
// fabricates the workers' replies (mesh / skip messages) and checks the state machine - stale replies after a world
// reload or an eviction, block data arriving after an edit, volume re-asks, the watchdog across a hidden tab, the
// fade-in material swap, override light slots across an older swap, and members of a swap whose column left the ring.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three.module.js';
import { BY_NAME as B } from '../src/blocks.js';
import '../src/gameplay_blocks.js';
import * as WG from '../src/worldgen.js';
import { Section, secKey } from '../src/chunkstore.js';
import { FADE_MS } from '../src/lod.js';

class FakeWorker { constructor() { this.posted = []; FakeWorker.all.push(this); } postMessage(m) { this.posted.push(m); } terminate() {} }
FakeWorker.all = [];
globalThis.Worker = FakeWorker;
const { World } = await import('../src/world.js');

const seed = 42, gen = new WG.WorldGen(seed), sp = gen.spawnPoint(0);
const game = { scene: new THREE.Scene(), renderer: null, camera: null, settings: {}, gen, player: { pos: new THREE.Vector3(sp[0], sp[1], sp[2]), vel: new THREE.Vector3(), yaw: 0 } };
const world = new World(game);
world.instantEdits = false;
world.init(seed, []); world.setDim(0);
const loads = () => FakeWorker.all.flatMap(w => w.posted.filter(m => m.t === 'load'));
const lastLoad = () => loads().at(-1);
const col = (cx, cz) => world.cols.get(world.key(cx, cz));
const P = () => game.player.pos;

// a worker 'mesh' reply for column c: one opaque quad per listed section of every member, like worker.js merge()
function reply(c, id, { list = c.sent, es = 0, gen = world.gen, data = null, members = [[c.cx, c.cz]], vols = null, urgent = false } = {}) {
  const gx = Math.floor(c.cx / 2), gz = Math.floor(c.cz / 2), secr = [], ranges = [];
  let v = 0;
  for (const [mx, mz] of members) for (const cy of list) { secr.push([mx, mz, cy, v, 4]); ranges.push([mx, mz, cy, v, 4]); v += 4; }
  const opaque = { v, pos: new Float32Array(v * 3).fill(1), uv: new Float32Array(v * 2), lt: new Uint8Array(v * 4), fx: new Uint8Array(v * 2), tile: new Uint16Array(v), secr, ranges };
  return { t: 'mesh', id, dim: world.dim, cx: c.cx, cz: c.cz, gx, gz, members, es, list, mesh: { opaque, cutout: null, trans: null }, data, light: {}, vols, tint: null, gen, urgent,
    baseY: list[0] * 16, y0: list[0] * 16, y1: (list[list.length - 1] + 1) * 16, ms: 1 };
}
const deliver = (m) => { world.inbox.push(m); world.pump(100); };
const stoneData = (list) => Object.fromEntries(list.map(cy => [cy, new Section(B.stone).toMsg(null)]));
const pcx = Math.floor(sp[0] / 16), pcz = Math.floor(sp[2] / 16);

test('a reply from before a world reload (gen) frees its id but draws nothing', () => {
  world.update(P().x, P().z, P().y);
  const c = col(pcx, pcz), m0 = lastLoad();
  assert.ok(c && m0 && c.jobs >= 1, 'a job went out for the player column');
  world.setDim(0);   // reload: gen advances, out cleared
  assert.equal(world.out.size, 0);
  deliver(reply({ cx: pcx, cz: pcz, sent: m0.list }, m0.id, { gen: m0.gen }));
  assert.equal(world.stats.staleGen, 1, 'counted as stale');
  assert.equal(world.groups.size, 0, 'no geometry from the old world');
  assert.equal(world.stats.inflight, 0);
});

test('a column that left the ring and came back: the old job\'s reply does not drop the new column\'s job count', () => {
  world.update(P().x, P().z, P().y);
  const c1 = col(pcx, pcz), id1 = [...world.out].find(([, o]) => o.c === c1)[0];
  world.update(P().x + 2000, P().z, P().y);   // far away: the spawn column is evicted
  assert.ok(!col(pcx, pcz), 'evicted');
  // every other job is answered (skips), only the evicted column's is still out
  for (const [id, o] of [...world.out]) if (id !== id1) deliver({ t: 'skip', id, dim: 0, cx: o.c.cx, cz: o.c.cz });
  assert.equal(world.stats.inflight, 1);
  world.update(P().x, P().z, P().y);           // back: a new column object with its own job
  const c2 = col(pcx, pcz), id2 = [...world.out].find(([, o]) => o.c === c2)?.[0];
  assert.ok(c2 && c2 !== c1 && c2.jobs === 1 && id2 !== undefined && id2 !== id1, `new column with its own job (jobs ${c2?.jobs}, id ${id2})`);
  deliver(reply(c1, id1, { list: c1.sent }));
  assert.equal(c2.jobs, 1, 'the new column still has its own job out');
  assert.equal(world.stats.staleCol, 1);
  deliver(reply(c2, id2, { data: stoneData(c2.sent) }));
  assert.ok(c2.ready, 'ready once its own data landed');
  // its count now matches the jobs really out for it (a volume-only ask for its stand-in slots may have gone out)
  assert.equal(c2.jobs, [...world.out.values()].filter(o => o.c === c2).length);
});

test('block data built before an edit never undoes the edit in main\'s copy', () => {
  const c = col(pcx, pcz);
  assert.ok(c?.ready, 'spawn column loaded (previous test)');
  const cy = c.sent[Math.floor(c.sent.length / 2)], x = pcx * 16 + 5, y = cy * 16 + 7, z = pcz * 16 + 5;
  assert.equal(world.get(x, y, z), B.stone);
  world.setMany([[x, y, z, 0]], { player: true });   // dig; the worker is asked to re-mesh
  assert.equal(world.get(x, y, z), 0);
  const id = lastLoad().id;
  // the worker answers with block data it had built before the edit reached it: solid stone everywhere
  deliver(reply(c, id, { data: stoneData([cy]) }));
  assert.equal(world.get(x, y, z), 0, 'the dug block stays dug in main');
  assert.equal(world.get(x + 1, y, z), B.stone, 'the rest of the data landed');
});

test('skips for a column owed volumes: no re-ask on a merged skip, and at most one re-ask per 2 s', () => {
  const c = col(pcx, pcz); c.needVol.add(c.sent[0]);
  for (const id of [...world.out.keys()]) if (world.out.get(id).c === c) { world.out.delete(id); world.stats.inflight--; }
  c.jobs = 0; c.volAskT = 0;
  const n0 = loads().length;
  deliver({ t: 'skip', id: 999999, merged: true, dim: 0, cx: c.cx, cz: c.cz });
  assert.equal(loads().length, n0, 'a merged skip asks nothing (the pending job carries the volumes)');
  deliver({ t: 'skip', id: 999998, dim: 0, cx: c.cx, cz: c.cz });
  assert.equal(loads().length, n0 + 1, 'a plain skip asks once');
  const id = lastLoad().id; world.out.delete(id); world.stats.inflight--; c.jobs = 0;
  deliver({ t: 'skip', id: 999997, dim: 0, cx: c.cx, cz: c.cz });
  assert.equal(loads().length, n0 + 1, 'not again within 2 s');
  c.needVol.clear(); c.volAskT = 0;
});

test('watchdog: time the frame loop was away (hidden tab) does not expire the jobs out', () => {
  const now = performance.now();
  const c = col(pcx, pcz); c.sig = 'keep';
  world.out.set(777, { k: world.key(c.cx, c.cz), c, w: world.workers[0], t: now - 59000, u: false }); world.stats.inflight++;
  world._wdT = now - 70000;   // the last watchdog ran 70 s ago: the tab was hidden
  world.watchdog(now);
  assert.ok(world.out.has(777), 'not expired: its clock moved on with the gap');
  assert.equal(c.sig, 'keep');
  world.watchdog(now + 1000);
  assert.ok(world.out.has(777), 'still fine a second later');
  world.out.get(777).t = now - 61000; world._wdT = now + 1000; world.watchdog(now + 2000);   // (_wdT pinned: a pump elsewhere may have moved it)
  assert.ok(!world.out.has(777), 'a job truly 60 s old expires');
  assert.equal(c.sig, '', 'and its column is asked again');
  world.stats.inflight = Math.max(0, world.stats.inflight - 0); c.sig = 'keep';
});

test('a group dithering in draws its opaque buffer with the fade material, then swaps back with no new geometry', () => {
  const c = col(pcx, pcz);
  c.fadeT = null; c.ready = false; world.chunks.delete(world.key(c.cx, c.cz));
  game.player.frozen = false; world.fading.clear();
  const e = { m: reply(c, undefined, {}), c, vols: {} };
  world.doSwap(e);
  const grp = world.groups.get(Math.floor(c.cx / 2) + ',' + Math.floor(c.cz / 2));
  const op = grp.meshes.find(m => m.userData.part === 'opaque');
  assert.ok(op && op.material === world.mats.opaqueFade, 'fading: the discard dither material');
  assert.equal(world.fading.size, 1);
  const geo = op.geometry;
  world.pump(4);
  assert.equal(op.material, world.mats.opaqueFade, 'still fading');
  // the group is re-swapped mid-fade (an edit, a member joining): the new buffer keeps dithering to its own deadline, never
  // cut short by an older one (a half-dithered column used to pop to solid)
  world.doSwap({ m: reply(c, undefined, {}), c, vols: {} });
  const op2 = grp.meshes.find(m => m.userData.part === 'opaque'), geo2 = op2.geometry;
  assert.equal(op2.material, world.mats.opaqueFade);
  assert.equal(world.fading.size, 1, 'one entry per group');
  assert.ok(grp.fadeUntil > performance.now(), 'deadline on the group');
  world.pump(4);
  assert.equal(op2.material, world.mats.opaqueFade, 'still fading');
  grp.fadeUntil = performance.now() - 1;
  world.pump(4);
  assert.equal(op2.material, world.mats.opaque, 'swapped to the discard-free material');
  assert.equal(op2.geometry, geo2, 'same geometry: no upload');
  assert.equal(world.fading.size, 0);
  assert.notEqual(geo, geo2);
  // a column shown while the world was loading (frozen) fades nothing: plain opaque from the start
  c.fadeT = performance.now() - FADE_MS - 1;
  world.doSwap({ m: reply(c, undefined, {}), c, vols: {} });
  assert.ok(grp.meshes.find(m => m.userData.part === 'opaque').material === world.mats.opaque);
  assert.equal(world.mats.opaque.defines.OPAQUE, '', 'the opaque material compiles without discard');
  assert.equal(world.mats.opaqueFade.defines.FADE, '');
});

test('an instant-edit override newer than an arriving mesh keeps its light slot; an older one is dropped', () => {
  const c = col(pcx, pcz), gk = Math.floor(c.cx / 2) + ',' + Math.floor(c.cz / 2);
  const cy = c.sent[0] - 3;   // a section the mesh does not draw
  const slot = world.lvAlloc(); c.slots.set(cy, slot);
  const key = c.cx + ',' + c.cz + ',' + cy;
  world.overrides.set(key, { meshes: [], seq: 10, gk, key });
  world.doSwap({ m: reply(c, undefined, { es: 9 }), c, vols: {} });   // meshed before the edit
  assert.ok(world.overrides.has(key), 'override stays on top');
  assert.equal(c.slots.get(cy), slot, 'its slot is kept');
  assert.ok(!world.lv.free.includes(slot));
  world.doSwap({ m: reply(c, undefined, { es: 10 }), c, vols: {} });   // the edit's own re-mesh
  assert.ok(!world.overrides.has(key), 'override replaced');
  assert.equal(c.slots.get(cy), undefined, 'slot freed with it');
});

test('a swap whose column left the ring re-asks the group members that have blocks but no mesh', () => {
  const gone = { cx: pcx + 40, cz: pcz + 40, sent: [4, 5] };
  const k = world.key(pcx + 41, pcz + 40);
  const mc = { cx: pcx + 41, cz: pcz + 40, fadeT: null, secs: new Map(), light: new Map(), slots: new Map(), needVol: new Set(), meshes: [], sent: [4, 5], sig: 'x', want: new Set([4, 5]), jobs: 0, ready: false, gotData: true, band: null };
  world.cols.set(k, mc);
  world.doSwap({ m: reply(gone, undefined, { members: [[gone.cx, gone.cz], [mc.cx, mc.cz]] }), c: gone, vols: {} });
  assert.equal(mc.sig, '', 'member asked again');
  world.cols.delete(k);
});

test('a queued swap puts its new light volumes up over frames before its geometry; the old mesh draws meanwhile', () => {
  const c = col(pcx, pcz), gk = Math.floor(c.cx / 2) + ',' + Math.floor(c.cz / 2);
  world.swapQ.clear();
  const ups = []; const lvUpload0 = world.lvUpload; world.lvUpload = function (slot, vol) { ups.push(slot); (this.lv.filled ||= new Set()).add(slot); };
  game.renderer = {};   // stageVols only paces with a renderer (uploads are stubbed above)
  try {
    const list = [c.sent[0] - 12, c.sent[0] - 11, c.sent[0] - 10, c.sent[0] - 9, c.sent[0] - 8, c.sent[0] - 7];   // sections with no slot yet
    for (const cy of list) { c.want.add(cy); c.slots.delete(cy); }
    const vols = Object.fromEntries(list.map(cy => [c.cx + ',' + c.cz + ',' + cy, new Uint8Array(32000)]));
    const before = world.groups.get(gk).meshes[0];
    const t0 = performance.now(), slow = () => performance.now() > t0 - 1;   // every deadline already passed: 2 uploads a call
    const e = { m: reply(c, undefined, { list }), c, vols };
    assert.equal(world.stageVols(e, t0 - 1), false, 'not all in yet');
    assert.equal(ups.length, 2, 'two volumes this frame');
    assert.equal(world.groups.get(gk).meshes[0], before, 'the old mesh still draws');
    while (!world.stageVols(e, t0 - 1)) assert.ok(slow());
    assert.equal(ups.length, list.length);
    world.doSwap(e);
    assert.equal(ups.length, list.length, 'the swap uploads none of them again');
    for (const cy of list) assert.ok(world.lv.filled.has(c.slots.get(cy)), 'every drawn section has its volume');
    assert.notEqual(world.groups.get(gk).meshes[0], before);
    // a newer reply for the same group supersedes a staging one: a section it brings a new volume for is uploaded again
    const k0 = c.cx + ',' + c.cz + ',' + list[0];
    const e1 = { m: reply(c, undefined, { list }), c, vols: { [k0]: new Uint8Array(32000) } };
    world.stageVols(e1, t0 - 1);   // nothing to stage (slots exist)
    world.volQ?.clear(); world.doSwap(e1);
    assert.ok(world.volQ.has(c.slots.get(list[0])), 'the newer volume for an existing slot goes to the paced queue');
  } finally { world.lvUpload = lvUpload0; game.renderer = null; world.volQ?.clear(); }
});
