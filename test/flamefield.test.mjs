// R164 / R299: campfires are a stone ring with crossed logs, and their flames are the pixel strand field.
import assert from 'node:assert';
import '../src/content/index.js';
import { BLOCKS, BY_NAME as B } from '../src/blocks.js';
import { flameKind, FlameField, STRANDS, MAX_FIRES } from '../src/flamefield.js';

for (const n of ['campfire', 'campfire_out', 'soul_campfire']) {
  const d = BLOCKS[B[n]];
  assert.ok(d.boxes.length >= 12, n + ' has stones and logs');
  assert.strictEqual(Math.max(...d.boxes.map(b => b[4])), 7, n + ' keeps its height');
  assert.strictEqual(d.opaque, false, n + ' lets the ground round it draw');
}
assert.strictEqual(flameKind(BLOCKS[B.campfire]), 1);
assert.strictEqual(flameKind(BLOCKS[B.soul_campfire]), 2);
assert.strictEqual(flameKind(BLOCKS[B.campfire_out]), 0);
assert.strictEqual(flameKind(BLOCKS[B.torch]), 0);
assert.ok(flameKind(BLOCKS[B.fire_0]) >= 3);

// the field finds a lit campfire near the player, lights up at once on a change, and goes dark when it is put out
const listeners = [], cells = new Map([['3,64,2', B.campfire]]);
const game = { player: { pos: { x: 0, y: 64, z: 0 } }, camera: { position: { x: 0, y: 65, z: 0 } },
  world: { get: (x, y, z) => cells.get(x + ',' + y + ',' + z) || 0, blockListeners: listeners } };
const f = new FlameField(game);
for (let i = 0; i < 40; i++) f.update(1 / 60);
assert.strictEqual(f.geo.instanceCount, STRANDS);
assert.strictEqual(f.mesh.visible, true);
cells.delete('3,64,2');
for (const l of listeners) l(3, 64, 2, B.campfire, B.campfire_out);
assert.strictEqual(f.geo.instanceCount, 0);
for (let i = 0; i < MAX_FIRES + 10; i++) for (const l of listeners) l(i, 64, 5, 0, B.campfire);
assert.strictEqual(f.geo.instanceCount, MAX_FIRES * STRANDS, 'capped');
console.log('flamefield OK');
