// Instant edits: the main thread re-meshes an edited section itself (src/editmesh.js), so a broken or placed
// block shows the same frame. Checks the geometry (removed faces gone, newly exposed faces present) and the
// edit-to-visible cost on real generated terrain (budget: well inside one 16 ms frame).
import test from 'node:test';
import assert from 'node:assert/strict';
import { BLOCKS, BY_NAME as B } from '../src/blocks.js';
import '../src/gameplay_blocks.js';
import { COLS, ATLAS_ROWS } from '../src/textures.js';
import * as W from '../src/worldgen.js';
import { sectionFrom } from '../src/chunkstore.js';
import { registerOrientations } from '../src/orient.js';
import { meshLocal, tablesFor } from '../src/editmesh.js';

registerOrientations();
const tb = tablesFor(BLOCKS, COLS, ATLAS_ROWS);
const quads = (m) => ['opaque', 'cutout', 'trans'].reduce((a, k) => a + (m?.[k]?.v || 0) / 4, 0);

test('breaking a block inside solid stone: its faces go, the six faces around the hole appear', () => {
  const cells = new Map(), key = (x, y, z) => x + ',' + y + ',' + z;
  const getId = (x, y, z) => cells.has(key(x, y, z)) ? cells.get(key(x, y, z)) : (y < 8 ? B.stone : 0);
  const getLight = () => 15 << 4;
  const before = meshLocal(getId, getLight, 0, 0, 0, tb);
  cells.set(key(5, 4, 5), 0);   // dig one block deep inside the stone
  const after = meshLocal(getId, getLight, 0, 0, 0, tb);
  assert.equal(quads(after) - quads(before), 6, 'six new inner faces');
  cells.set(key(5, 8, 5), B.stone);   // place one on the surface: 5 new faces, the floor face under it gone
  const placed = meshLocal(getId, getLight, 0, 0, 0, tb);
  assert.equal(quads(placed) - quads(after), 4, '+5 faces of the new block -1 top face covered');
});

test('edit-to-visible: re-meshing a real surface section on the main thread stays far below one frame', () => {
  const gen = new W.WorldGen(42), sp = gen.spawnPoint(0);
  const cx = Math.floor(sp[0] / 16), cz = Math.floor(sp[2] / 16), cy = Math.floor(sp[1] / 16);
  const secs = new Map();
  const sec = (sx, sy, sz) => { const k = sx + ',' + sy + ',' + sz; let s = secs.get(k); if (!s) secs.set(k, s = sectionFrom(gen.generateSection(0, sx, sy, sz))); return s; };
  const getId = (x, y, z) => sec(x >> 4, y >> 4, z >> 4).get((x & 15) + ((z & 15) << 4) + ((y & 15) << 8));
  const getLight = () => -1;
  meshLocal(getId, getLight, cx, cy, cz, tb);   // warm caches + JIT
  const t = [];
  for (let k = 0; k < 15; k++) { const t0 = performance.now(); meshLocal(getId, getLight, cx, cy - (k % 3), cz, tb); t.push(performance.now() - t0); }
  t.sort((a, b) => a - b);
  console.log(`# instant section mesh: median ${t[7].toFixed(2)} ms, max ${t[14].toFixed(2)} ms (3 sections per typical edit)`);
  assert.ok(t[7] < 8, 'median ' + t[7]);
});
