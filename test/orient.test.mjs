// Orientable blocks: id mapping, mesher puts the front tile on the facing side (JS reference and
// wasm byte-identical), rotated boxes, and old saves (base ids) still face +z.
import test from 'node:test';
import assert from 'node:assert/strict';
import { BLOCKS, BY_NAME as B } from '../src/blocks.js';
import '../src/gameplay_blocks.js';
import { COLS, ATLAS_ROWS } from '../src/textures.js';
import { mapState } from '../src/mcimport/blockmap.js';
import { lightTables } from '../src/light.js';
import { blockTables, createMesher, faceTile } from '../src/core/mesh-js.js';
import * as core from '../src/core/core.js';
import * as O from '../src/orient.js';

const nBases = O.registerOrientations();
const N = Math.max(32768, BLOCKS.length);
const T = lightTables(BLOCKS, N), TB = { BLOCKS, T, COLS, ROWS: ATLAS_ROWS, ...blockTables(BLOCKS, N) };
const M = 14, RX = 16 + 2 * M, RZ = RX, RY = 48, RA = RX * RZ, RN = RA * RY, BASE = M + M * RX + 16 * RA;

test('mapping: deterministic ids at 4000+, base faces +z, round trips', () => {
  assert.ok(nBases >= 30, 'orientable bases: ' + nBases);
  assert.equal(O.registerOrientations(), nBases, 'idempotent');
  for (const name of ['kiln', 'kiln_lit', 'crafting_table', 'chest', 'jack_lantern', 'anvil', 'blast_kiln']) {
    const b = B[name];
    assert.ok(O.orientable(b), name + ' orientable');
    assert.equal(O.orientedId(b, 0), b, name + ' base = +z');
    for (let dir = 1; dir < 4; dir++) {
      const id = O.orientedId(b, dir);
      assert.ok(id >= O.ORIENT_FIRST && id <= O.ORIENT_LAST, `${name} dir ${dir} id ${id}`);
      assert.equal(O.baseOf(id), b); assert.equal(O.facingOf(id), dir); assert.equal(O.BASE[id], b);
      assert.equal(BLOCKS[id].name, BLOCKS[b].name, 'same name (ui, workstations by name)');
      assert.equal(BLOCKS[id].drop, BLOCKS[b].drop, 'drops the base item');
      assert.equal(O.orientedId(id, 0), b, 'any variant maps back to the base');
    }
  }
  assert.equal(O.orientedId(B.stone, 2), B.stone, 'plain blocks unchanged');
  assert.ok(O.sixWay(B.ram_block) && !O.sixWay(B.kiln));
  assert.equal(O.orientedId(B.kiln, 4), B.kiln, '4-way blocks ignore up/down');
});

test('placement facing: front looks back at the player', () => {
  assert.equal(O.facingToward(0, 0, -1), 0, 'looking -z: front +z');
  assert.equal(O.facingToward(0, 0, 1), 1);
  assert.equal(O.facingToward(1, 0, 0.2), 3, 'looking +x: front -x');
  assert.equal(O.facingToward(-1, 0, 0), 2);
  assert.equal(O.facingToward(0, -0.9, -0.3, true), 4, 'six-way looking down: front up');
  assert.equal(O.facingToward(0, -0.9, -0.3, false), 0);
});

test('rotated boxes', () => {
  assert.deepEqual(O.rotateBox([0, 0, 12, 16, 8, 16], 2), [12, 0, 0, 16, 8, 16], '+z slab edge -> +x');
  assert.deepEqual(O.rotateBox([0, 0, 12, 16, 8, 16], 3), [0, 0, 0, 4, 8, 16]);
  assert.deepEqual(O.rotateBox([0, 0, 12, 16, 8, 16], 1), [0, 0, 0, 16, 8, 4]);
  const a = O.orientedId(B.anvil, 2);
  assert.notDeepEqual(BLOCKS[a].boxes, BLOCKS[B.anvil].boxes);
});

// mesh one block in an empty, fully lit region
function meshOne(id) {
  const R = { region: new Uint16Array(RN), sky: new Uint8Array(RN).fill(15), LR: new Uint8Array(RN), LG: new Uint8Array(RN), LB: new Uint8Array(RN), RX, RZ, RY };
  R.region[BASE + 8 + 8 * RX + 8 * RA] = id;
  return { R, m: createMesher(R, TB)(BASE, 0) };
}
// atlas tile under the quad whose normal is n (from the quad's uv centre)
function tileOn(part, n) {
  for (let q = 0; q < part.v / 4; q++) {
    const P = (k) => [0, 1, 2].map(i => part.pos[q * 12 + k * 3 + i]);
    const [a, b, c] = [P(0), P(1), P(2)];
    const e1 = a.map((v, i) => b[i] - v), e2 = b.map((v, i) => c[i] - v);
    const nn = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]], l = Math.hypot(...nn);
    if (nn.every((v, i) => Math.abs(v / l - n[i]) < 1e-6)) {
      let u = 0, v = 0; for (let k = 0; k < 4; k++) { u += part.uv[q * 8 + k * 2] / 4; v += part.uv[q * 8 + k * 2 + 1] / 4; }
      return Math.floor(u * COLS) + Math.floor((1 - v) * ATLAS_ROWS) * COLS;
    }
  }
  return -1;
}

test('mesh: the front tile sits on the facing side, old base ids face +z', () => {
  const N6 = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]], FRONT = [4, 5, 0, 1];
  for (const name of ['kiln', 'crafting_table', 'jack_lantern']) {
    const base = BLOCKS[B[name]];
    for (let dir = 0; dir < 4; dir++) {
      const id = O.orientedId(B[name], dir), { m } = meshOne(id);
      assert.equal(tileOn(m.opaque, N6[FRONT[dir]]), base.tiles.front, `${name} dir ${dir} front`);
      const back = N6[FRONT[dir]].map(v => -v);
      assert.equal(tileOn(m.opaque, back), base.tiles.side, `${name} dir ${dir} back is a side`);
      assert.equal(faceTile(BLOCKS[id], 2), base.tiles.top);
    }
  }
});

test('wasm mesher matches the JS reference for every facing (incl. rotated tops and boxes)', async () => {
  const ok = await core.ready(); core.setMode('wasm');
  if (!ok) return;
  core.setTables(BLOCKS, T, COLS, ATLAS_ROWS); core.regionInit(RX, RZ, RY, M);
  const bytes = (a) => new Uint8Array(a.buffer, a.byteOffset, a.byteLength);
  for (const name of ['kiln', 'chest', 'anvil', 'ram_block', 'crafting_table']) for (let dir = 0; dir < 6; dir++) {
    const id = O.orientedId(B[name], dir), { R, m } = meshOne(id);
    const v = core.views(); v.region.set(R.region); v.top.fill(15);
    core.computeLight(true, false);
    const w = core.mesh(BASE, 0, false);
    const jl = meshOne(id); // recompute JS with the light wasm computed, for byte identity
    jl.R.sky.set(core.views().sky); const j = createMesher(jl.R, TB)(BASE, 0);
    for (const part of ['opaque', 'cutout', 'trans']) {
      assert.equal(!!j?.[part], !!w?.[part], `${name} ${dir} ${part}`);
      if (j?.[part]) for (const k of ['pos', 'uv', 'lt', 'fx']) assert.ok(Buffer.compare(bytes(j[part][k]), bytes(w[part][k])) === 0, `${name} ${dir} ${part}.${k}`);
    }
  }
});

test('world import keeps the facing of furnaces, chests and pumpkins', () => {
  for (const [name, facing, dir] of [['minecraft:furnace', 'east', 2], ['minecraft:furnace', 'north', 1], ['minecraft:chest', 'west', 3], ['minecraft:carved_pumpkin', 'south', 0]]) {
    const m = mapState(name, { facing, lit: 'false', type: 'single', waterlogged: 'false' });
    assert.ok(O.orientable(m.id), name + ' maps to an orientable block');
    assert.equal(O.facingOf(m.id), dir, `${name} facing ${facing}`);
  }
});

test('facing ids live in 20000-27999; old saved ids (4000 + base*6 + dir - 1) migrate', async () => {
  const { Section } = await import('../src/chunkstore.js');
  for (const name of ['kiln', 'chest', 'anvil']) for (let dir = 1; dir < 4; dir++) {
    const old = O.OLD_FIRST + B[name] * 6 + dir - 1;
    assert.equal(O.migrateOldId(old), O.orientedId(B[name], dir), `${name} dir ${dir}`);
  }
  assert.equal(O.migrateOldId(B.stone), B.stone);
  assert.equal(O.migrateOldId(O.OLD_FIRST + B.stone * 6), O.OLD_FIRST + B.stone * 6, 'not a facing base: left alone');
  const s = new Section(0); s.set(5, O.OLD_FIRST + B.kiln * 6 + 1); s.set(6, B.stone);
  assert.ok(O.migrateSection(s));
  assert.equal(s.get(5), O.orientedId(B.kiln, 2)); assert.equal(s.get(6), B.stone);
  const u = new Section(O.OLD_FIRST + B.chest * 6); O.migrateSection(u); assert.equal(u.id, O.orientedId(B.chest, 1));
});
