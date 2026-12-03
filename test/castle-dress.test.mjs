// R175 / R182: the keep has tall pointed windows, balconies with doorways, lanterns hung outside and parapet spikes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { BY_NAME as B } from '../src/blocks.js';
import '../src/gameplay_blocks.js';
import { PLANNERS } from '../src/structgen/index.js';
import { fakeTerrain } from '../src/structgen/terrain.js';
import { VoxelSink } from '../src/structgen/sim.js';
import { windowAt, balconySites } from '../src/structgen/castle_dress.js';

test('wide windows stay clear of the corners and the buttresses, the middle column rising higher', () => {
  for (const bEvery of [3, 4, 5]) {
    const len = 16, cols = [];
    for (let a = 0; a <= len; a++) if (windowAt(a, len, bEvery, 6) !== null) cols.push(a);
    assert.ok(cols.length >= 4, bEvery + ': ' + cols);
    for (const a of cols) assert.ok(a > 0 && a < len && a % bEvery !== 0, bEvery + ': column ' + a);
  }
  assert.equal(windowAt(6, 16, 4, 8), 5);
  assert.equal(windowAt(5, 16, 4, 8), 4);
});

test('no balcony on the door face', () => {
  const s = balconySites({ cx: 0, cz: 0, hx: 6, hz: 6, y: 64, nf: 4, fh: 6, doorDir: 2 });
  assert.ok(s.length >= 3 && s.every(q => q.d !== 2 && q.fy > 64));
});

test('planned castles carry balconies: floor, rail, an open doorway', () => {
  let seen = 0, lamps = 0, hung = 0;
  for (const id of [4100, 4101, 4102, 4103, 4104, 4105]) {
    const T = fakeTerrain({ base: 130, amp: 5, seed: id, hill: { x: 0, z: 0, r: 60, h: 10 }, biome: 'forest' });
    const p = PLANNERS.castle({ type: 'castle', kind: 'castle', x: 0, z: 0, id, size: 'medium', state: 'held', living: true, r: 45, y: T.ground(0, 0) }, T, 1234);
    if (!p.balconies) continue;                       // a round shell keep
    const sk = new VoxelSink(T), b = p.bb;
    for (let cx = Math.floor(b.x0 / 16); cx <= Math.floor(b.x1 / 16); cx++) for (let cz = Math.floor(b.z0 / 16); cz <= Math.floor(b.z1 / 16); cz++) p.emit(sk, cx * 16, b.y0, cz * 16, cx * 16 + 15, b.y1, cz * 16 + 15);
    for (const q of p.balconies) {
      seen++;
      const x = q.x + q.nx * 2, z = q.z + q.nz * 2;
      assert.ok(sk.get(x, q.y, z) > 0, 'floor ' + [x, q.y, z]);
      assert.ok(sk.get(x, q.y + 1, z) > 0, 'rail ' + [x, q.y + 1, z]);
      assert.equal(sk.get(q.x, q.y + 1, q.z) || 0, 0, 'doorway open ' + [q.x, q.y + 1, q.z]);
      assert.equal(sk.get(q.x + q.nx, q.y + 2, q.z + q.nz) || 0, 0, 'head room outside the door');
    }
    for (const v of sk.m.values()) if (v === B.old_lantern || v === B.hanging_lantern) lamps++;
    // the lanterns under brackets are the hanging ones: their chain reaches the fence above (no half-block gap)
    for (let x = b.x0; x <= b.x1; x++) for (let z = b.z0; z <= b.z1; z++) for (let y = b.y0; y <= b.y1; y++) if (sk.get(x, y, z) === B.hanging_lantern) { hung++; assert.ok(sk.get(x, y + 1, z) > 0, 'something to hang from ' + [x, y + 1, z]); }
  }
  assert.ok(seen >= 6, 'balconies: ' + seen);
  assert.ok(lamps > 40, 'lanterns: ' + lamps);
  assert.ok(hung > 10, 'hanging lanterns: ' + hung);
});
