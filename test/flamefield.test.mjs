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

// a fire put out in the middle of a sweep, after its cell was visited, does not come back when the pass ends
cells.clear(); const g2 = new FlameField(game);
cells.set('-28,52,-28', B.fire_0); g2.update(1 / 60);          // the first cell of the pass
assert.ok(g2.found.size === 1, 'visited');
cells.clear(); for (const l of listeners) l(-28, 52, -28, B.fire_0, 0);
for (let i = 0; i < 40; i++) g2.update(1 / 60);
assert.strictEqual(g2.known.size, 0, 'stays out');

// the fire-block tile paints no flames: only the ember bed, 3 texels high at most (R299)
const { painterFor } = await import('../src/textures.js');
const { mulberry } = await import('../src/noise.js');
for (const n of ['fire', 'pale_flame']) {
  const img = new Uint8ClampedArray(1024); painterFor(n)(img, mulberry(5), 0);
  let top = 16; for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) if (img[(y * 16 + x) * 4 + 3] > 0) top = Math.min(top, y);
  assert.ok(top >= 13, n + ' ember bed only, top row ' + top);
}

// torches burn too (R354): a placed one in the world list, a held one on its mesh; a glimmer (circuit) torch does not
const { torchTip, heldFlame, TORCH_STRANDS } = await import('../src/flamefield.js');
assert.ok(torchTip(BLOCKS[B.torch]) && torchTip(BLOCKS[B.side_torch]) && torchTip(BLOCKS[B.soul_torch])[3] === 2);
assert.strictEqual(torchTip(BLOCKS[B.glimmer_torch]), null);
const f3 = new FlameField(game);
for (const l of listeners) l(2, 64, 2, 0, B.torch);
assert.strictEqual(f3.tgeo.instanceCount, TORCH_STRANDS); assert.strictEqual(f3.geo.instanceCount, 0);
assert.strictEqual(f3.nearTorches.length, 1); assert.strictEqual(f3.nearTorches[0].y, 64.5);
for (const l of listeners) l(2, 64, 2, B.torch, 0);
assert.strictEqual(f3.torchMesh.visible, false);
const kids = [], holder = { add: (m) => kids.push(m) };
assert.ok(heldFlame(holder, BLOCKS[B.torch])); assert.strictEqual(kids.length, 1);
assert.strictEqual(heldFlame(holder, BLOCKS[B.stone]), null);
console.log('flamefield OK');
