// Editor operations (src/editor/ops.js) and structure files (src/editor/formats.js) on the fake world:
// fill / replace / hollow / walls, copy / paste with rotate and mirror (facings follow), undo / redo with a bounded
// history, brushes, line clone, and JSON / .nbt / .schem round trips.
import test from 'node:test';
import assert from 'node:assert/strict';
import { BY_NAME as B, BLOCKS } from '../src/blocks.js';
import '../src/gameplay_blocks.js';
import { registerOrientations, orientedId, facingOf, baseOf } from '../src/orient.js';
import * as Ops from '../src/editor/ops.js';
import { toJSON, fromJSON, toStructureNBT, toSchem, fromNBT } from '../src/editor/formats.js';
import { FakeWorld } from './fakeworld.mjs';

registerOrientations();
const flat = () => FakeWorld.flat(B.stone, 0);
const apply = (w, list) => w.setMany(list);
const count = (w, b, box) => { let n = 0; for (let y = box.y0; y <= box.y1; y++) for (let z = box.z0; z <= box.z1; z++) for (let x = box.x0; x <= box.x1; x++) if (w.get(x, y, z) === b) n++; return n; };

test('fill, replace, hollow, walls, outline, clear', () => {
  const w = flat(), b = Ops.box([0, 1, 0], [4, 3, 5]);
  assert.deepEqual(Ops.sizeOf(b), [5, 3, 6]);
  apply(w, Ops.fill(w, b, B.oak_planks)); assert.equal(count(w, B.oak_planks, b), 90);
  assert.equal(Ops.fill(w, b, B.oak_planks).length, 0, 'filling with what is there changes nothing');
  apply(w, Ops.replace(w, b, B.oak_planks, B.cobblestone)); assert.equal(count(w, B.cobblestone, b), 90);
  apply(w, Ops.hollow(w, b, B.glass)); assert.equal(count(w, 0, b), 3 * 1 * 4, 'inside 3x1x4 emptied'); assert.equal(count(w, B.glass, b), 90 - 12);
  apply(w, Ops.clear(w, b)); assert.equal(count(w, 0, b), 90);
  apply(w, Ops.walls(w, b, B.stone_bricks)); assert.equal(count(w, B.stone_bricks, b), 90 - 3 * 3 * 4, 'four sides only');
  const o = Ops.box([10, 1, 10], [13, 4, 12]); apply(w, Ops.outline(w, o, B.oak_log));
  // the twelve edges of a 4x4x3 box: 4 * (4 + 4 + 3) minus the 8 corners counted three times = 28
  assert.equal(count(w, B.oak_log, o), 28);
  // unloaded blocks are never written
  const u = new FakeWorld({ fill: () => 0, loaded: (x) => x < 2 });
  assert.equal(Ops.fill(u, Ops.box([0, 0, 0], [3, 0, 0]), B.stone).length, 2);
});

test('copy / paste keeps the origin, skips air unless asked, undo and redo restore exactly', () => {
  const w = flat(), h = new Ops.History({ limit: 8 });
  const b = Ops.box([0, 1, 0], [2, 2, 1]);
  h.apply(w, Ops.fill(w, b, B.oak_planks), 'fill');
  w.set(1, 2, 1, 0);
  const clip = Ops.copy(w, b, [0, 1, 0]);
  assert.equal(clip.w, 3); assert.equal(clip.h, 2); assert.equal(clip.d, 2);
  const list = Ops.pasteList(clip, 20, 1, 20);
  assert.equal(list.length, 11, 'the air block is not pasted');
  assert.equal(Ops.pasteList(clip, 20, 1, 20, { air: true }).length, 12);
  h.apply(w, list, 'paste');
  assert.equal(w.get(20, 1, 20), B.oak_planks); assert.equal(w.get(22, 2, 21), B.oak_planks); assert.equal(w.get(21, 2, 21), 0);
  const before = w.get(20, 1, 20);
  h.undo(w); assert.equal(w.get(20, 1, 20), 0); assert.equal(w.get(22, 2, 21), 0);
  h.redo(w); assert.equal(w.get(20, 1, 20), before);
  h.undo(w); h.undo(w); assert.equal(w.get(0, 1, 0), 0, 'the fill is undone too');
  assert.equal(h.undo(w), null, 'nothing left');
  h.redo(w); assert.equal(w.get(0, 1, 0), B.oak_planks);
  // a new edit clears the redo stack
  h.apply(w, [[50, 1, 50, B.glass]]); assert.equal(h.canRedo, false);
});

test('history is bounded by entries and by blocks', () => {
  const w = flat(), h = new Ops.History({ limit: 3, maxBlocks: 1000 });
  for (let i = 0; i < 6; i++) h.apply(w, [[i, 5, 0, B.glass]]);
  assert.equal(h.undoStack.length, 3);
  h.apply(w, Ops.fill(w, Ops.box([0, 10, 0], [9, 19, 9]), B.glass));   // 1000 blocks: pushes the rest out
  assert.equal(h.undoStack.length, 1); assert.equal(h.blocks, 1000);
});

test('rotate: positions turn a quarter around +y, four turns are the identity, facings and stairs turn too', () => {
  const w = flat();
  const kiln = B.kiln, east = orientedId(kiln, 2), stair = B.oak_stairs_0;   // kiln facing +x; stairs dir 0 = +x
  w.set(0, 1, 0, east); w.set(1, 1, 0, B.oak_planks); w.set(2, 1, 0, stair); w.set(0, 1, 1, B.glass);
  const clip = Ops.copy(w, Ops.box([0, 1, 0], [2, 1, 1]), [0, 1, 0]);
  const r = Ops.rotate(clip, 1);
  assert.equal(r.w, clip.d); assert.equal(r.d, clip.w);
  // (x, z) -> (d - 1 - z, x): the kiln at (0, 0) lands at (1, 0); +x turns to +z (dir 0)
  assert.equal(baseOf(Ops.at(r, 1, 0, 0)), kiln); assert.equal(facingOf(Ops.at(r, 1, 0, 0)), 0);
  assert.equal(BLOCKS[Ops.at(r, 1, 0, 2)].name, 'oak_stairs_2', 'the stair turns from +x to +z');
  assert.equal(Ops.at(r, 0, 0, 0), B.glass);
  const r4 = Ops.rotate(Ops.rotate(Ops.rotate(r, 1), 1), 1);
  assert.deepEqual([...r4.data], [...clip.data]); assert.deepEqual([r4.w, r4.d, r4.ox, r4.oz], [clip.w, clip.d, clip.ox, clip.oz]);
  assert.deepEqual([...Ops.rotate(clip, -1).data], [...Ops.rotate(clip, 3).data]);
});

test('mirror: x flips x and east/west facings, twice is the identity', () => {
  const w = flat();
  w.set(0, 1, 0, orientedId(B.kiln, 2)); w.set(2, 1, 0, B.oak_planks);
  const clip = Ops.copy(w, Ops.box([0, 1, 0], [2, 1, 0]));
  const m = Ops.mirror(clip, 'x');
  assert.equal(Ops.at(m, 0, 0, 0), B.oak_planks); assert.equal(facingOf(Ops.at(m, 2, 0, 0)), 3, '+x becomes -x');
  assert.deepEqual([...Ops.mirror(m, 'x').data], [...clip.data]);
  assert.deepEqual([...Ops.mirror(Ops.mirror(clip, 'z'), 'z').data], [...clip.data]);
});

test('brushes: sphere, cylinder, raise / lower, smooth, paint, noise', () => {
  const w = FakeWorld.flat(B.dirt, 0);
  const s = Ops.sphere(w, [0, 10, 0], 2, B.stone); apply(w, s);
  assert.equal(w.get(0, 10, 0), B.stone); assert.equal(w.get(2, 10, 0), B.stone); assert.equal(w.get(2, 12, 0), 0, 'a corner stays out');
  const before = s.length; assert.equal(before, 81, 'sphere r2: the points within 2.5 of the centre');
  apply(w, Ops.cylinder(w, [20, 1, 0], 1, 4, B.glass)); assert.equal(w.get(20, 4, 0), B.glass); assert.equal(w.get(21, 1, 0), B.glass); assert.equal(w.get(20, 5, 0), 0);
  apply(w, Ops.raise(w, [40, 0, 0], 3, 2)); assert.equal(Ops.surfaceY(w, 40, 0, 0), 2, 'raised by 2 at the centre');
  apply(w, Ops.lower(w, [40, 0, 0], 3, 3)); assert.equal(Ops.surfaceY(w, 40, 0, 0), -1);
  w.set(60, 1, 0, B.dirt); w.set(60, 2, 0, B.dirt); w.set(60, 3, 0, B.dirt);   // a spike
  apply(w, Ops.smooth(w, [60, 0, 0], 2)); assert.ok(Ops.surfaceY(w, 60, 0, 0) < 3, 'the spike is smoothed down');
  apply(w, Ops.paint(w, [80, 0, 0], 2, B.sand)); assert.equal(w.get(80, 0, 0), B.sand); assert.equal(w.get(80, -1, 0), B.dirt);
  const n1 = Ops.noise(w, [100, 10, 0], 4, B.stone, 7), n2 = Ops.noise(w, [100, 10, 0], 4, B.stone, 7);
  assert.deepEqual(n1, n2, 'the same seed gives the same blob'); assert.ok(n1.length > 50);
});

test('line clone stacks whole copies along the main axis', () => {
  const w = flat();
  w.set(0, 1, 0, B.oak_log); w.set(1, 1, 0, B.oak_planks);
  const clip = Ops.copy(w, Ops.box([0, 1, 0], [1, 1, 0]));
  const list = Ops.lineClone(clip, [10, 1, 0], [19, 1, 0]); apply(w, list);
  for (let k = 0; k < 5; k++) { assert.equal(w.get(10 + 2 * k, 1, 0), B.oak_log); assert.equal(w.get(11 + 2 * k, 1, 0), B.oak_planks); }
  assert.equal(w.get(20, 1, 0), 0);
  assert.equal(Ops.lineClone(clip, [0, 5, 0], [0, 5, 9], { count: 3 }).length, 6);
});

test('operations past the size limit are refused', () => {
  assert.throws(() => Ops.fill(flat(), Ops.box([0, 0, 0], [200, 200, 200]), B.stone), /more than one operation/);
});

test('structure files: JSON, .nbt and .schem round trips keep blocks and facings', async () => {
  const w = flat();
  w.set(0, 1, 0, orientedId(B.kiln, 3)); w.set(1, 1, 0, B.oak_planks); w.set(1, 2, 1, B.glass); w.set(0, 2, 1, B.oak_stairs_0 + 1);
  const clip = Ops.copy(w, Ops.box([0, 1, 0], [1, 2, 1]), [1, 1, 0]);
  const j = toJSON(clip, { name: 'test' }), back = fromJSON(JSON.parse(JSON.stringify(j)));
  assert.equal(j.format, 'emberwild-structure'); assert.deepEqual([...back.data], [...clip.data]); assert.equal(back.ox, 1);
  for (const [name, writer] of [['nbt', toStructureNBT], ['schem', toSchem]]) {
    const r = await fromNBT(await writer(clip));
    assert.deepEqual([r.w, r.h, r.d], [2, 2, 2], name);
    assert.deepEqual([...r.data].map(v => (v < 0 ? 0 : v)), [...clip.data], name + ' blocks');
    assert.deepEqual(r.missing, [], name + ' nothing unknown');
    assert.equal(r.ox, 1, name + ' origin');
  }
});
