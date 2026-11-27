// An imported world meeting Emberwild's generator: the importer's surface summary (src/mcimport/blend.js,
// importer heightmaps / edge columns) through worldgen's blend (src/plan2d/imported.js): no cliffs at the border.
import test from 'node:test';
import assert from 'node:assert/strict';
import { BY_NAME as B } from '../src/blocks.js';
import '../src/gameplay_blocks.js';
import { WorldGen } from '../src/worldgen.js';
import { Section } from '../src/chunkstore.js';
import { importSource, isGround, isBuilt } from '../src/mcimport/blend.js';
import { heightmap, edgeColumns, coarseSummary } from '../src/mcimport/importer.js';

// an imported 8x8-chunk area around the origin: sand up to y 133 (classic y 69, a usual surface) + a 3-high plank house
function fakeImport() {
  const cols = [[], [], []], hms = new Map();
  for (let cx = -4; cx < 4; cx++) for (let cz = -4; cz < 4; cz++) {
    const s = new Section(0), house = cx === 3 && cz === 0;
    for (let c = 0; c < 256; c++) { for (let y = 0; y < 6; y++) s.set(c + (y << 8), B.sand); if (house) for (let y = 6; y < 9; y++) s.set(c + (y << 8), B.oak_planks); }
    cols[0].push(cx, cz); hms.set('0|' + cx + ',' + cz, heightmap({ secs: [{ cy: 8, sec: s }] }));
  }
  return { cols: cols.map(a => Int32Array.from(a)), edges: edgeColumns(cols, hms), coarse: coarseSummary(cols[0], hms) };
}

test('surface summary: heights after DY, ground blocks, water, player builds', () => {
  const imp = fakeImport(), src = importSource(imp);
  assert.equal(imp.edges.length, 28, 'the ring of edge chunks of an 8x8 import');
  assert.deepEqual(src.bounds, [-4, -4, 3, 3]);
  assert.equal(src.has(0, 0, 0), true); assert.equal(src.has(0, 4, 0), false); assert.equal(src.has(1, 0, 0), false);
  const s = src.surface(-64, 5);
  assert.deepEqual(s, { h: 133, top: B.sand, water: -1, built: false });
  const h = src.surface(63, 5);
  assert.equal(h.h, 136); assert.equal(h.built, true, 'the plank house is a build');
  assert.equal(src.surface(0, 0), null, 'interior chunks are never the nearest edge: not kept');
  assert.deepEqual(src.coarse(0, 0), { h: 133, top: B.sand, water: -1 }, 'far terrain: one record per chunk everywhere');
  assert.equal(src.coarse(63, 5).h, 136, 'the house chunk: its roof is the ground there'); assert.equal(src.coarse(200, 0), null);
  assert.ok(isGround(B.stone) && !isGround(B.oak_leaves) && isBuilt(B.oak_planks) && !isBuilt(B.grass));
});

test("worldgen's blend band: generated heights run into the imported edge without a cliff", () => {
  const gen = new WorldGen(12345);
  const before = [];
  for (let x = 64; x < 64 + 64; x++) before.push(gen.lodSample(0, x, -40).h);
  gen.setImported(importSource(fakeImport()));
  let prev = null;
  for (let x = 64; x < 64 + 64; x++) {
    const h = gen.lodSample(0, x, -40).h;
    if (prev !== null) assert.ok(Math.abs(h - prev) <= 4, `step ${prev} -> ${h} at x=${x}`);
    prev = h;
  }
  assert.ok(Math.abs(gen.lodSample(0, 64, -40).h - 134) <= 4, 'meets the imported edge (y 133 + 1)');
  assert.equal(gen.importDist(200, -40), Infinity);
  assert.ok(Math.abs(gen.lodSample(0, 8, 8).h - 134) <= 2, 'far terrain over the inside of the import is the imported surface: ' + gen.lodSample(0, 8, 8).h);
  assert.ok(Math.abs(gen.lodSample(0, 64 + 60, -40).h - before[60]) <= 1, 'beyond the band the generator is its own');
});
