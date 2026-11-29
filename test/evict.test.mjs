// Chunk eviction over a long straight flight (Leif 2026-11-29: "we still have so many chunks loaded, so when I try to load
// new ones and explore it doesn't let me"). Fake workers answer every load at once with a stub mesh (one quad per
// section, block data, light volumes), the player flies 100 columns in a straight line, and every step checks that what
// main holds stays bounded (columns, sections, light slots, group meshes, overrides, queues) and that the columns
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

const air = new Section(0).toMsg(null), held = new Map(); let solo = false;   // solo: replies carry only their own column (a superseding message without a member)   // fake worker state: column key -> its section list
// answer every load posted so far, like worker.js: the 2x2 group of the column, its listed sections, volumes for asked ones
function answer() {
  for (const w of FakeWorker.all) {
    const msgs = w.posted.splice(0);
    for (const j of msgs) {
      if (j.t === 'unload') { for (const k of j.keys) held.delete(k); continue; }
      if (j.t !== 'load') continue;
      const c = world.cols.get(world.key(j.cx, j.cz));
      const list = j.list?.length ? j.list : [4];
      const gx = Math.floor(j.cx / 2), gz = Math.floor(j.cz / 2), secr = [], ranges = []; let v = 0;
      // like worker.js merge: the group's columns this worker holds (asked for and not unloaded since), each with its list
      held.set(j.cx + ',' + j.cz, list);
      const members = solo ? [[j.cx, j.cz]] : []; if (!solo) for (let dz = 0; dz < 2; dz++) for (let dx = 0; dx < 2; dx++) { const k = (gx * 2 + dx) + ',' + (gz * 2 + dz); if (held.has(k)) members.push([gx * 2 + dx, gz * 2 + dz]); }
      for (const [mx, mz] of members) for (const cy of held.get(mx + ',' + mz)) { secr.push([mx, mz, cy, v, 4]); ranges.push([mx, mz, cy, v, 4]); v += 4; }
      const opaque = { v, pos: new Float32Array(v * 3).fill(1), uv: new Float32Array(v * 2), lt: new Uint8Array(v * 4), fx: new Uint8Array(v * 2), tile: new Uint16Array(v), secr, ranges };
      const vols = {}; for (const cy of j.vol || []) vols[j.cx + ',' + j.cz + ',' + cy] = new Uint8Array(32000);
      const data = Object.fromEntries((j.data || []).map(cy => [cy, air]));
      world.inbox.push({ t: 'mesh', id: j.id, dim: j.dim, cx: j.cx, cz: j.cz, gx, gz, members, es: j.es, list, mesh: { opaque, cutout: null, trans: null }, data, light: {}, vols, tint: null, gen: j.gen,
        baseY: list[0] * 16, y0: list[0] * 16, y1: (list[list.length - 1] + 1) * 16, ms: 1 });
      void c;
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
    for (const [gk, g] of world.groups) { const live = g.members.some(([x, z]) => world.cols.has(world.key(x, z))); assert.ok(live, `group ${gk} drawn with no member column left`); }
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

test('a column whose blocks landed but whose mesh was superseded by a group message without it is asked again', () => {
  solo = true;
  const P = game.player.pos;
  try {
    for (let step = 0; step < 20; step++) {
      P.x += 16;
      for (let k = 0; k < 8; k++) { world.update(P.x, P.z, P.y); answer(); world.pump(100); }
    }
    const pc = world.cols.get(world.key(Math.floor(P.x / 16), Math.floor(P.z / 16)));
    assert.ok(pc?.ready, 'the player column arrives');
    let stuck = 0; for (const c of world.cols.values()) if (!c.ready && c.gotData && !c.jobs && !world.swapQ.has(Math.floor(c.cx / 2) + ',' + Math.floor(c.cz / 2))) stuck++;
    assert.ok(stuck <= 2, `${stuck} columns with blocks but no mesh and nothing asked`);
    assert.ok(world.stats.stuck > 0, 'the guard fired');
  } finally { solo = false; }
});
