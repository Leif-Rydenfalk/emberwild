// Main-thread budget (performance owner 2026-11-29, README "Main-thread budget"): the time-sliced and bounded parts
// outside rendering keep their work spread and their caches small, with the same results.
//   - save: only sections that changed since the last save are written again (sectionSig)
//   - world_sim: a catch-up after a stall runs one phase a tick, never several hours at once; the hour's slices give
//     the same model as before (same order)
//   - parity_support: the settle pass stops at a row once its deadline has passed and resumes there
//   - callers: with the synth worker the choir loop is asked of the worker; nothing is synthesized in the tick
import './dom-stub.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { FakeWorld, fakeGame } from './fakeworld.mjs';
import { BY_NAME as B } from '../src/blocks.js';
import '../src/gameplay_blocks.js';
import '../src/mobs/raiders.js';
import '../src/mobs/empire.js';
import { sectionSig } from '../src/save.js';
import { SYSTEMS } from '../src/registry.js';
import { R, resetRealm } from '../src/realm/index.js';
import { hourPhases, CIV_SLICE } from '../src/realm/world.js';

test('save: a section signature changes with any entry and ignores insertion order', () => {
  const a = new Map([[1, 5], [300, 7], [4095, 1]]), b = new Map([[4095, 1], [1, 5], [300, 7]]);
  assert.equal(sectionSig(a), sectionSig(b));
  const c = new Map(a); c.set(300, 8); assert.notEqual(sectionSig(a), sectionSig(c), 'a changed block');
  const d = new Map(a); d.set(2, 0); assert.notEqual(sectionSig(a), sectionSig(d), 'a new cell (air too)');
  const e = new Map([[1, 7], [300, 5], [4095, 1]]); assert.notEqual(sectionSig(a), sectionSig(e), 'blocks swapped between cells');
});

function realmGame() {
  return { ticks: 0, seed: 7, gen: { seed: 7, st: null }, worldSpawn: [0, 70, 0], meta: {}, world: { dim: 0, loadedAt: () => false, get: () => 0, top: () => 64 },
    player: { pos: { x: 100, y: 65, z: 50, distanceTo: () => 3 }, level: 30, mode: 'survival', pot: { v: 1, pts: 0, by: {} }, inv: [], sel: 0 },
    events: { h: {}, on(e, f) { (this.h[e] ||= []).push(f); }, emit(e, ...a) { for (const f of this.h[e] || []) f(...a); } },
    entities: { list: [], spawn: () => null, remove() {}, dropItem() {} }, folk: { state: { settlements: {} } }, particles: {}, ui: { toast() {} }, audio: {} };
}
test('world_sim: a stall is caught up one phase a tick, never hours in one tick', () => {
  resetRealm();
  const g = realmGame(), sys = SYSTEMS.find(s => s.name === 'world_sim');
  for (let t = 0; t < 3000; t++) { g.ticks++; sys.tick(g); }
  const W = R.W; assert.ok(W && W.hour >= 2, 'hours run');
  const ph = hourPhases(W); assert.ok(ph >= Math.ceil(W.S.n / CIV_SLICE) + 3);
  g.ticks += 8000;                                   // eight game hours went by while systems waited
  const h0 = W.hour; let ticks = 0;
  for (; ticks < 400 && W.hour < h0 + 6; ticks++) { const h = W.hour; g.ticks++; sys.tick(g); assert.ok(W.hour - h <= 1, 'one hour at most per tick'); }
  assert.ok(W.hour >= h0 + 6, 'caught up: ' + (W.hour - h0) + ' hours in ' + ticks + ' ticks');
  assert.ok(ticks >= 6 * (ph - 1), 'spread over the ticks: ' + ticks + ' ticks for six hours of ' + ph + ' phases');
});

test('parity_support: the settle pass stops at its deadline and resumes at that row', async () => {
  const S = await import('../src/systems/parity/support.js');
  const Y = 64, w = FakeWorld.flat(B.stone, Y), g = fakeGame(w);
  const cy = Math.floor((Y + 10) / 16);
  const r = S.settleSection(g, 0, cy, 0, undefined, 0, 16, 0);          // deadline already passed: one row
  assert.equal(r.next, 1);
  const r2 = S.settleSection(g, 0, cy, 0, undefined, r.next, 16);        // no deadline: the rest
  assert.equal(r2.next, 16);
});

test('callers: with the synth worker the choir loop is rendered there, the tick synthesizes nothing', async () => {
  const RD = await import('../src/audio/render.js');
  const { Callers } = await import('../src/audio/callers.js');
  RD._stubWorker(true);
  try {
    const A = { ctx: { sampleRate: 48000, createBuffer() { throw new Error('no synthesis on the main thread'); } } };
    const C = new Callers(A), game = { idle() { throw new Error('no idle job'); } };
    assert.equal(C.buffer(game, { seed: 5, family: 'sacred' }), null);
    assert.ok(C.job?.worker, 'asked of the worker');
    assert.equal(C.stepJob(5), false);
    assert.equal(C.buffer(game, { seed: 5, family: 'sacred' }), null, 'still waiting, no second job');
  } finally { RD._stubWorker(false); }
});

// the world simulation's snapshot is written to its own record only when the realm hands back a new one (save.js)
test('save: big system blobs go to their own record, written again only when they change', async () => {
  const { splitMeta, sysKey } = await import('../src/save.js');
  const blob = { world: { S: new Uint8Array(10) } }, written = new Map();
  const meta = { name: 'w', systems: { world_sim: blob, other: { a: 1 } } };
  const a = splitMeta(meta, written);
  assert.deepEqual(a.rec.systems.world_sim, { $sys: sysKey('w', 'world_sim') });
  assert.equal(a.rec.systems.other, meta.systems.other); assert.equal(meta.systems.world_sim, blob, 'the live meta is untouched');
  assert.equal(a.out.length, 1); written.set(a.out[0][0], a.out[0][1]);
  assert.equal(splitMeta(meta, written).out.length, 0, 'the same snapshot object: nothing to write');
  meta.systems.world_sim = { world: { S: new Uint8Array(10) } };
  assert.equal(splitMeta(meta, written).out.length, 1, 'a new snapshot is written');
  assert.ok(!sysKey('w', 'world_sim').startsWith('w|'), 'outside the world’s section key range');
});
