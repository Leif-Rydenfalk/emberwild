// Chunk eviction over a long straight flight (Leif 2026-11-29: "we still have so many chunks loaded, so when I try to load
// new ones and explore it doesn't let me"). Fake workers answer every load at once with a stub mesh (one quad per
// section, block data, light volumes), the player flies 100 columns in a straight line, and every step checks that what
// main holds stays bounded (columns, sections, light slots, region buffers, overrides, queues) and that the columns
// around the player keep arriving.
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
const game = { scene: new THREE.Scene(), renderer: null, camera: null, settings: {}, gen, player: { pos: new THREE.Vector3(8, 80, 8), vel: new THREE.Vector3(), yaw: 0 } };
const world = new World(game);
world.instantEdits = false;
world.init(42, []); world.setDim(0);
world.rd = 6;

const air = new Section(0).toMsg(null); let lossy = 0, nLoad = 0;   // lossy: every Nth load is answered with a bare skip (a reply lost or failed)
// answer every load posted so far, like worker.js postBatch: the column's sections main lacks (need; all listed with
// force), one quad each, block data and volumes for the asked ones
function answer() {
  for (const w of FakeWorker.all) {
    const msgs = w.posted.splice(0);
    for (const j of msgs) {
      if (j.t !== 'load') continue;
      if (lossy && ++nLoad % lossy === 0) { world.inbox.push({ t: 'skip', id: j.id, dim: j.dim, cx: j.cx, cz: j.cz }); continue; }
      const secs = j.force ? j.list : (j.need || []), secr = [], ranges = []; let v = 0;
      for (const cy of secs) { secr.push([j.cx, j.cz, cy, v, 4]); ranges.push([j.cx, j.cz, cy, v, 4]); v += 4; }
      const opaque = v ? { v, pos: new Float32Array(v * 3).fill(1), uv: new Float32Array(v * 2), lt: new Uint8Array(v * 4), fx: new Uint8Array(v * 2), tile: new Uint16Array(v), secr, ranges } : null;
      const vols = {}; for (const cy of j.vol || []) if (secs.includes(cy) || j.list.includes(cy)) vols[j.cx + ',' + j.cz + ',' + cy] = new Uint8Array(32000);
      const data = Object.fromEntries((j.data || []).map(cy => [cy, air]));
      const base = secs.length ? Math.min(...secs) : 0;
      world.inbox.push({ t: 'mesh', id: j.id, dim: j.dim, cx: j.cx, cz: j.cz, members: [[j.cx, j.cz]], secs, ox: j.cx * 16, oz: j.cz * 16, es: j.es, list: j.list, mesh: { opaque, cutout: null, trans: null }, data, light: {}, vols, tint: null, gen: j.gen,
        baseY: base * 16, y0: base * 16, y1: (base + 1) * 16, ms: 1 });
    }
  }
}
const slotsUsed = () => world.lv ? world.lv.next - world.lv.free.length : 0;
const meshes = () => { let n = 0; for (const g of world.groups.values()) n += g.meshes.length; return n; };

test('a long straight flight: loaded columns, sections, light slots and meshes stay flat, new columns keep arriving', () => {
  const P = game.player.pos, R = world.rd + 3, maxCols = Math.ceil(Math.PI * (R + 1) * (R + 1)) + 4 * R;
  const samples = [];
  for (let step = 0; step < 100; step++) {
    P.x += 16; game.player.vel.set(16 / 20, 0, 0);   // one column per step, flying east
    for (let k = 0; k < 6; k++) { world.update(P.x, P.z, P.y); answer(); world.pump(100); }
    const pc = world.cols.get(world.key(Math.floor(P.x / 16), Math.floor(P.z / 16)));
    if (step > 10) assert.ok(pc?.ready, `step ${step}: the player column arrived`);
    const s = { cols: world.cols.size, chunks: world.chunks.size, sections: world.stats.sections, slots: slotsUsed(), groups: world.groups.size, meshes: meshes(), swapQ: world.swapQ.size, out: world.out.size, overrides: world.overrides.size, deferred: world.deferred.size, fading: world.fading.size };
    samples.push(s);
    assert.ok(s.cols <= maxCols, `step ${step}: ${s.cols} columns held (max ${maxCols})`);
    for (const c of world.cols.values()) { const dx = c.cx - Math.floor(P.x / 16), dz = c.cz - Math.floor(P.z / 16); assert.ok(dx * dx + dz * dz <= R * R, `column ${c.cx},${c.cz} beyond rd + 3 still held`); }
    for (const [gk, g] of world.groups) { assert.ok(g.n > 0, `region ${gk} kept with no section`); for (const sk in g.secr) { const [x, z, y] = sk.split(',').map(Number), c = world.cols.get(world.key(x, z)); assert.ok(c && c.want.has(y), `region ${gk} draws ${sk}, which left`); } }
  }
  // flat: the last 40 steps hold no more than the 40 before them (+ a few for ring shape jitter)
  const mid = samples.slice(20, 60), end = samples.slice(60);
  for (const k of ['cols', 'chunks', 'sections', 'slots', 'groups', 'meshes']) {
    const a = Math.max(...mid.map(s => s[k])), b = Math.max(...end.map(s => s[k]));
    assert.ok(b <= a * 1.1 + 4, `${k} grows while flying: ${a} -> ${b}`);
  }
  // the light slots in use are exactly the drawn sections' slots (none leak with evicted columns)
  let owned = 0; for (const c of world.cols.values()) owned += c.slots.size;
  assert.equal(slotsUsed(), owned, 'every allocated light slot belongs to a held column');
});

test('a full light atlas never blocks a new column near the player (the atlas grows, far slots go back first)', () => {
  const free0 = world.lv.free.length;
  // eviction freed slots on the way: they are reused before the atlas grows
  assert.ok(free0 > 0 || world.lv.next < world.lv.cap, 'slots to reuse');
  const P = game.player.pos;
  P.z += 16 * 40;   // a sharp turn: a fresh area
  for (let k = 0; k < 12; k++) { world.update(P.x, P.z, P.y); answer(); world.pump(100); }
  const pc = world.cols.get(world.key(Math.floor(P.x / 16), Math.floor(P.z / 16)));
  assert.ok(pc?.ready, 'the new area arrives');
});

test('a column whose reply was lost (a bare skip, no geometry) is asked again: no column stays a hole', () => {
  lossy = 3;
  const P = game.player.pos;
  try {
    const st0 = world.stats.stuck || 0;
    for (let step = 0; step < 20; step++) {
      P.x += 16;
      for (let k = 0; k < 8; k++) { world.update(P.x, P.z, P.y); answer(); world.pump(100); }
    }
    lossy = 0;
    for (let k = 0; k < 8; k++) { world.update(P.x, P.z, P.y); answer(); world.pump(100); }
    const pc = world.cols.get(world.key(Math.floor(P.x / 16), Math.floor(P.z / 16)));
    assert.ok(pc?.ready, 'the player column arrives');
    let holes = 0; for (const c of world.cols.values()) if (c.sig && !c.jobs && c.sent.some(cy => !c.has.has(cy))) holes++;
    assert.ok(holes <= 2, `${holes} columns with sections shown nowhere and nothing asked`);
    assert.ok((world.stats.stuck || 0) > st0, 'the guard fired');
  } finally { lossy = 0; }
});
