// Neighbour-dependent shapes through the wasm mesher: src/shapes.js indices per cell, boxes from
// src/connect.js; JS reference and wasm byte-identical. Lying logs: side-face turns (frotSide) in wasm.
import test from 'node:test';
import assert from 'node:assert/strict';
import { BLOCKS, BY_NAME as B } from '../src/blocks.js';
import '../src/gameplay_blocks.js';
import { COLS, ATLAS_ROWS } from '../src/textures.js';
import { lightTables } from '../src/light.js';
import { blockTables, createMesher } from '../src/core/mesh-js.js';
import * as core from '../src/core/core.js';
import * as O from '../src/orient.js';
import { connectKind, shapeBoxes } from '../src/connect.js';
import { registerShapes, resolveShape, shapeTables, SHAPES } from '../src/shapes.js';

O.registerOrientations();
const nShapes = registerShapes();
const N = Math.max(32768, BLOCKS.length);
const T = lightTables(BLOCKS, N), TB = { BLOCKS, T, COLS, ROWS: ATLAS_ROWS, SHAPES, ...blockTables(BLOCKS, N) };
const M = 14, RX = 16 + 2 * M, RZ = RX, RY = 48, RA = RX * RZ, RN = RA * RY, BASE = M + M * RX + 16 * RA;
const C = BASE + 8 + 8 * RX + 8 * RA;
const pick = (kind) => BLOCKS.find(d => d && connectKind(d) === kind && d.shape === 'boxes');

test('shape indices: few, shared by all blocks of a kind, resolve like connect.js', () => {
  assert.ok(nShapes > 20 && nShapes < 400, 'shape count ' + nShapes);
  assert.equal(registerShapes(), nShapes, 'idempotent');
  const f = pick('fence');
  const nb = (dx, dy, dz) => (dx === 1 && !dy && !dz ? B.stone : 0);
  const i = resolveShape(f.id, nb);
  assert.ok(i > 0); assert.deepEqual(SHAPES[i], shapeBoxes(f, nb));
  assert.equal(resolveShape(B.stone, nb), 0, 'plain blocks: 0');
});

function region(cells) {
  const R = { region: new Uint16Array(RN), shape: new Uint16Array(RN), sky: new Uint8Array(RN).fill(15), LR: new Uint8Array(RN), LG: new Uint8Array(RN), LB: new Uint8Array(RN), RX, RZ, RY };
  for (const [dx, dy, dz, id] of cells) R.region[C + dx + dz * RX + dy * RA] = id;
  for (let i = 0; i < RN; i++) { const id = R.region[i]; if (id) R.shape[i] = resolveShape(id, (dx, dy, dz) => R.region[i + dx + dz * RX + dy * RA]); }
  return R;
}
const bytes = (a) => new Uint8Array(a.buffer, a.byteOffset, a.byteLength);

test('wasm draws connected fences, walls, panes, stair corners and lying logs exactly like the JS reference', async () => {
  const ok = await core.ready(); core.setMode('wasm');
  if (!ok) return;
  core.setTables(BLOCKS, T, COLS, ATLAS_ROWS, shapeTables()); core.regionInit(RX, RZ, RY, M);
  const fence = pick('fence'), wall = pick('wall'), pane = pick('pane'), st = pick('stairs');
  const scenes = {
    fenceLine: [[0, 0, 0, fence.id], [1, 0, 0, fence.id], [-1, 0, 0, B.stone], [0, 0, 1, fence.id]],
    wallPost: [[0, 0, 0, wall.id], [1, 0, 0, wall.id], [0, 1, 0, B.stone]],
    pane: [[0, 0, 0, pane.id], [0, 0, 1, pane.id], [0, 0, -1, B.stone]],
    stairs: [[0, 0, 0, st.id], [1, 0, 0, st.id], [0, 0, 1, st.id], [-1, 0, 0, st.id]],
    logs: [[0, 0, 0, O.orientedId(B.oak_log, 1)], [2, 0, 0, O.orientedId(B.oak_log, 2)]],
  };
  for (const [name, cells] of Object.entries(scenes)) {
    const R = region(cells);
    const v = core.views(); v.region.set(R.region); v.top.fill(15); v.shape.set(R.shape);
    core.computeLight(true, false);
    const w = core.mesh(BASE, 0, false);
    R.sky.set(core.views().sky);
    const j = createMesher(R, TB)(BASE, 0);
    for (const part of ['opaque', 'cutout', 'trans']) {
      assert.equal(!!j?.[part], !!w?.[part], `${name} ${part}`);
      if (j?.[part]) { assert.equal(j[part].v, w[part].v, `${name} ${part} verts`); for (const k of ['pos', 'uv', 'lt', 'fx']) assert.ok(Buffer.compare(bytes(j[part][k]), bytes(w[part][k])) === 0, `${name} ${part}.${k}`); }
    }
    if (name === 'fenceLine') {
      // without shape indices the fence would be a bare post: the connected mesh has more vertices
      const R0 = region(cells); R0.shape.fill(0); R0.sky.set(R.sky);
      const bare = createMesher(R0, TB)(BASE, 0);
      const cnt = (m) => (m?.opaque?.v || 0) + (m?.cutout?.v || 0);
      assert.ok(cnt(j) > cnt(bare), 'arms drawn');
    }
  }
});
