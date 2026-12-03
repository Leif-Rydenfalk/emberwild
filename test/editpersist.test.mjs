// Edits are applied to the authoritative block data at once, whatever the mesh shows, and persist (Leif 2026-12-01 215156,
// v0.53.134: "the chunk didn't update so I could keep breaking the same copper 20 times and got a stack of copper from one
// ore block"). The raycast reads blocks through getRaw(), which also sees a column whose sections landed before it was ready;
// setMany() used section(), which only saw ready columns, so the break was dropped and the ore stayed breakable.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three.module.js';
import '../src/gameplay_blocks.js';
import * as WG from '../src/worldgen.js';
import { Section } from '../src/chunkstore.js';
import { raycast } from '../src/physics.js';

class FakeWorker { constructor() { this.posted = []; FakeWorker.all.push(this); } postMessage(m) { this.posted.push(m); } terminate() {} }
FakeWorker.all = [];
globalThis.Worker = FakeWorker;
const { World } = await import('../src/world.js');
const gen = new WG.WorldGen(42);
const STONE = 1;

function mkWorld() {
  FakeWorker.all.length = 0;
  const camera = new THREE.PerspectiveCamera(70, 16 / 9, 0.05, 1000);
  const game = { scene: new THREE.Scene(), renderer: null, camera, settings: {}, gen, player: { pos: new THREE.Vector3(8, 90, 8), vel: new THREE.Vector3(), yaw: 0, pitch: 0 } };
  const world = new World(game);
  world.instantEdits = false; world.init(42, []); world.setDim(0); world.rd = 3;
  camera.position.copy(game.player.pos); camera.updateMatrixWorld();
  return { world, game };
}
const loads = () => { const out = []; for (const w of FakeWorker.all) for (const m of w.posted) if (m.t === 'load') out.push(m); return out; };
// answer one job with block data for `cys` only (a batch of a job still running: the column stays not ready)
function deliver(world, j, cys, partial) {
  const secr = [], ranges = []; let v = 0;
  for (const cy of cys) { secr.push([j.cx, j.cz, cy, v, 4]); ranges.push([j.cx, j.cz, cy, v, 4]); v += 4; }
  const opaque = { v, pos: new Float32Array(v * 3).fill(1), uv: new Float32Array(v * 2), lt: new Uint8Array(v * 4), fx: new Uint8Array(v * 2), tile: new Uint16Array(v), secr, ranges };
  const data = {}; for (const cy of cys) data[cy] = new Section(STONE).toMsg(null);   // solid stone sections
  const base = Math.min(...cys);
  world.inbox.push({ t: 'mesh', id: j.id, partial: !!partial, dim: j.dim, cx: j.cx, cz: j.cz, members: [[j.cx, j.cz]], secs: cys, ox: j.cx * 16, oz: j.cz * 16, es: j.es, list: j.list, mesh: { opaque, cutout: null, trans: null }, data, light: {}, vols: {}, tint: null, gen: j.gen, baseY: base * 16, y0: base * 16, y1: (base + 1) * 16, ms: 1 });
  world.pump(100);
}

test('breaking a block in a column whose sections are landing (not ready yet) takes effect at once and persists', () => {
  const { world } = mkWorld();
  world.rdCur = world.rd; world.update(8, 8, 90);
  const j = loads().find(m => m.cx === 0 && m.cz === 0 && m.stream);
  assert.ok(j && j.need.length >= 2, 'the column under the player was asked');
  const cy = j.need.find(c => c * 16 <= 85 && 85 < c * 16 + 16) ?? j.need[0];   // a section the player can reach
  deliver(world, j, [cy], true);   // one section of the column: the column is not ready
  const c = world.cols.getN(0, 0);
  assert.ok(c && !c.ready && c.secs.has(cy), 'section held, column not ready');
  assert.equal(world.chunks.getN(0, 0), undefined, 'not among the ready chunks');
  const y = cy * 16 + 15;   // the section's top block: the section above is not held (-1), so the ray reaches it
  assert.equal(world.get(3, y, 3), STONE, 'the block reads as stone (the raycast would hit it)');
  const hit = raycast(world, new THREE.Vector3(3.5, y + 3, 3.5), new THREE.Vector3(0, -1, 0), 10, () => true);
  assert.ok(hit && hit.x === 3 && hit.y === y && hit.z === 3, 'the ray hits that block');
  world.set(3, y, 3, 0, { player: true });
  assert.equal(world.get(3, y, 3), 0, 'broken at once in the world data');
  assert.ok([...world.modified.keys()].some(k => k.startsWith(world.dim + '|')), 'recorded in modified');
  const again = raycast(world, new THREE.Vector3(3.5, y + 3, 3.5), new THREE.Vector3(0, -1, 0), 10, () => true);
  assert.ok(!again || again.y !== y, 'the ray no longer hits the broken block');
  // the worker was told
  assert.ok(FakeWorker.all.some(w => w.posted.some(m => m.t === 'set' && m.list.some(e => e[0] === 3 && e[1] === y && e[2] === 3 && e[3] === 0))), 'edit sent to the workers');
  // the rest of the column lands (the job's final batch, with the section's generator data again): the edit stays
  deliver(world, j, j.need, false);
  assert.equal(world.get(3, y, 3), 0, 'still broken after the column landed');
  // placing works the same way: a block placed into a column still landing
  const { world: w2 } = mkWorld();
  w2.rdCur = w2.rd; w2.update(8, 8, 90);
  const j2 = loads().find(m => m.cx === 0 && m.cz === 0 && m.stream);
  const cy2 = j2.need.find(c => c * 16 <= 85 && 85 < c * 16 + 16) ?? j2.need[0];
  deliver(w2, j2, [cy2], true);
  const y2 = cy2 * 16 + 15;
  w2.set(5, y2, 5, 0, { player: true }); w2.set(5, y2, 5, 7, { player: true });
  assert.equal(w2.get(5, y2, 5), 7, 'placed at once');
  deliver(w2, j2, j2.need, false);
  assert.equal(w2.get(5, y2, 5), 7, 'still placed after the column landed');
});

// round 15: an edit into a section that is not loaded at all (no data landed) is kept and re-applied when the data lands
test('an edit into a section with no data yet is kept (modified, workers) and applied when its data lands', () => {
  const { world } = mkWorld();
  world.rdCur = world.rd; world.update(8, 8, 90);
  const j = loads().find(m => m.cx === 2 && m.cz === 0 && m.stream);
  assert.ok(j && j.need.length, 'a ring column was asked');
  const cy = j.need[0], y = cy * 16 + 3;
  assert.equal(world.get(40, y, 5), -1, 'nothing loaded there yet');
  const before = world.stats.unloadedEdits || 0;
  world.set(40, y, 5, 0, { player: true });
  assert.equal(world.stats.unloadedEdits, before + 1, 'counted as an unloaded edit');
  assert.ok(world.modified.has(world.dim + '|2,' + cy + ',0'), 'recorded in modified');
  assert.ok(FakeWorker.all.some(w => w.posted.some(m => m.t === 'set' && m.list.some(e => e[0] === 40 && e[1] === y && e[2] === 5 && e[3] === 0))), 'the workers got it');
  deliver(world, j, [cy], true);   // solid stone lands: the edit goes on top
  assert.equal(world.get(40, y, 5), 0, 'the edit is in the landed data');
  assert.equal(world.get(41, y, 5), STONE, 'the rest of the section is the landed stone');
});

// round 15: the far column under the crosshair (beyond the ring) is asked for its surface band, past the cap, one at a time
test('aiming at ground far beyond the ring requests that column (surface band, p -6) and spares it from eviction', () => {
  const { world, game } = mkWorld();
  world.farAimDwell = 0;
  const tx = 8 + 300, h = gen.col(tx, 8).h;
  game.player.pos.set(8, Math.max(150, h + 60), 8); game.camera.position.copy(game.player.pos);
  game.camera.lookAt(tx + 0.5, h + 0.5, 8.5); game.camera.updateMatrixWorld();
  world.rdCur = world.rd; world.update(8, 8, game.player.pos.y);
  const beyond = (m) => m.cx * m.cx + m.cz * m.cz > world.rd * world.rd + 1;   // ring columns reach p -6 too
  const far = loads().filter(m => m.p === -6 && beyond(m));
  assert.equal(far.length, 1, 'exactly one far-aim job out beyond the ring');
  const f = far[0];
  assert.ok(f.list.length >= 2 && f.list.length <= 6, 'the surface band only: ' + f.list.length + ' sections');
  assert.ok(f.g, 'goes past the cap like the ground (bounded)');
  assert.equal(world.stats.farAimHeld, 1);
  // a second update evicts nothing of it and asks nothing more (one out at a time, the job is out)
  world.update(8, 8, game.player.pos.y);
  assert.ok(world.cols.getN(f.cx, f.cz), 'the far column is held');
  assert.equal(loads().filter(m => m.p === -6 && beyond(m)).length, 1, 'still one job');
  // ?faraim=0: off
});

// round 15: columns within one structure's reach are routed to one worker, whatever 8 x 8 tile they lie in
test('columns inside a structure\'s reach all go to the structure\'s worker and the group is never stolen', () => {
  const { world, game } = mkWorld();
  const st = game.gen.st; assert.ok(st, 'the generator has a structure index');
  st._reachC = new Map([['castle:7:200:200', 80]]);   // one castle at (200, 200) reaching 80 blocks
  game.player.pos.set(200, 120, 200);
  const ws = new Set(); const cols = [[8, 8], [12, 12], [16, 16], [9, 17], [17, 9], [7, 7]];   // columns 72-136 blocks: all inside reach + 16
  for (const [cx, cz] of cols) ws.add(world.workers.indexOf(world.jobWorker(cx, cz)));
  assert.equal(ws.size, 1, 'one worker for every column in reach (tiles ' + cols.map(([a, b]) => (a >> 3) + ',' + (b >> 3)).join(' ') + ')');
  assert.ok(world.stats.siteRouted >= cols.length, 'routed by site');
  const w0 = world.workers.indexOf(world.jobWorker(20, 20));   // outside the reach: the normal tile rule (may differ)
  assert.ok(w0 >= 0);
  const c = { cx: 8, cz: 8 }; assert.equal(world.stealGroup(c, new Map(), 9), null, 'a site-bound group is never stolen');
});
