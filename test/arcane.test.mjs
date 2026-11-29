// Magical architecture: the blocks (balustrades connect like walls with posts and caps, flagstones, gothic wall pieces,
// runes, soul braziers) and the places (flying castles, levitating rings, obelisks, portals, gothic march gates):
// deterministic, inside their radius, carrying their motifs, sited, and the flying castle really floats.
import test from 'node:test';
import assert from 'node:assert/strict';
import { BY_NAME as B, BLOCKS } from '../src/blocks.js';
import '../src/gameplay_blocks.js';
import { ARCANE_BLOCKS } from '../src/content/arcane.js';
import { ARCANE_KINDS, ARCANE_R, ARCANE_PLANNERS, archOpen, balRail } from '../src/structgen/arcane.js';
import { PLANNERS, ELEMENTS, isStructgenKind } from '../src/structgen/index.js';
import { fakeTerrain } from '../src/structgen/terrain.js';
import { VoxelSink } from '../src/structgen/sim.js';
import { connectKind, shapeBoxes, collideFor } from '../src/connect.js';
import { registerShapes, resolveShape } from '../src/shapes.js';
import { BAD_IDS } from '../src/structgen/core.js';

test('arcane blocks are registered in 33400-33429 with their art', async () => {
  for (const n of ARCANE_BLOCKS) { const id = B[n]; assert.ok(id >= 33400 && id <= 33429, n + ' ' + id); assert.ok(BLOCKS[id].display, n); }
  assert.ok(BLOCKS[B.soul_brazier].light >= 14 && BLOCKS[B.rune_stone].light >= 8, 'braziers and runes give light');
  const { ruggedFor, RUGGED_VARIANT } = await import('../src/rugged_set.js');
  for (const t of ['balustrade_stone', 'flagstone', 'aether_stone', 'rune_stone']) {
    assert.ok(RUGGED_VARIANT(t), t + ' has 8 rugged variants');
    const img = new Uint8ClampedArray(1024); ruggedFor(t)(img, () => 0.37, 3);
    let lit = 0; for (let i = 0; i < 256; i++) if (img[i * 4 + 3] > 0) lit++;
    assert.ok(lit > 200, t + ' paints a full tile');
  }
});

test('balustrades connect like walls: turned balusters on a run, a capped post at ends and corners, 1.5 high to collide', () => {
  registerShapes();
  const bal = BLOCKS[B.stone_balustrade];
  assert.equal(connectKind(bal), 'balustrade');
  const nbX = (dx, dy, dz) => (dy === 0 && dz === 0 && dx !== 0 ? B.stone_balustrade : 0);
  const run = shapeBoxes(bal, nbX);
  assert.ok(run.length >= 10, 'plinth, rail and two turned balusters (4 boxes each)');
  assert.ok(run.every(bx => bx[0] >= 0 && bx[3] <= 16 && bx[5] <= 16), 'inside the cell');
  assert.ok(resolveShape(B.stone_balustrade, nbX) > 0, 'the meshers have a shape index for the run');
  const corner = shapeBoxes(bal, (dx, dy, dz) => ((dx === 1 && dz === 0) || (dz === 1 && dx === 0)) && !dy ? B.stone_balustrade : 0);
  assert.ok(corner.some(bx => bx[0] === 3 && bx[4] === 13), 'a corner stands a post');
  assert.ok(corner.some(bx => bx[1] === 13 && bx[4] === 16 && bx[0] === 2), 'the post has its cap');
  const toPost = shapeBoxes(bal, (dx, dy, dz) => (!dy && !dz && dx === 1 ? B.balustrade_post : !dy && !dz && dx === -1 ? B.stone_balustrade : 0));
  assert.deepEqual(toPost, run, 'a balustrade runs straight into a post');
  assert.ok(collideFor(bal, nbX).every(bx => bx[4] === 24), 'collides 1.5 high');
  const post = BLOCKS[B.balustrade_post];
  assert.ok(post.balPost && post.boxes.some(bx => bx[4] === 16 && bx[3] - bx[0] <= 4), 'the post carries a ball finial');
  assert.equal(balRail(0, 9), B.balustrade_post); assert.equal(balRail(1, 9), B.stone_balustrade); assert.equal(balRail(8, 9), B.balustrade_post);
  // a pointed arch: the jambs open below h, the head closes to a point
  assert.ok(archOpen(1, 3, 1, 4) && archOpen(0, 4, 1, 4) && !archOpen(1, 4, 1, 4) && !archOpen(0, 5, 1, 4));
});

const MOTIF = { sky_castle: ['hanging_roots', 'rune_stone', 'soul_brazier', 'stone_balustrade', 'mist_fall', 'slate_tiles'], levitating_rings: ['aether_stone', 'rune_stone'],
  arcane_obelisk: ['crowned_finial', 'rune_stone', 'aether_stone'], arcane_portal: ['rune_stone', 'soul_brazier'], gothic_gate: ['spiked_merlon', 'crowned_finial', 'stone_balustrade', 'balustrade_post', 'flagstone_path'] };
const count = (sink, id) => { let c = 0; for (const v of sink.m.values()) if (v === id) c++; return c; };
test('arcane places: deterministic, inside their radius, carrying their motifs, sited', async () => {
  const T = fakeTerrain({ base: 120, amp: 5, seed: 3, biome: 'plains' });
  const { ARCANE_SITES } = await import('../src/structures.js');
  for (const k of ARCANE_KINDS) {
    assert.equal(PLANNERS[k], ARCANE_PLANNERS[k], k + ' planner'); assert.ok(ELEMENTS[k] && isStructgenKind(k), k + ' element');
    assert.ok(ARCANE_SITES[k] && ARCANE_SITES[k].r === ARCANE_R[k], k + ' sited');
    for (const id of [77, 78, 91]) {
      const build = () => { const s = { type: k, kind: k, x: 0, z: 0, id }; const p = PLANNERS[k](s, T, 1234), sink = new VoxelSink(T, { terrain: false }), bb = p.bb; p.emit(sink, bb.x0, bb.y0, bb.z0, bb.x1, bb.y1, bb.z1); return { p, sink }; };
      const a = build(), a2 = build();
      assert.equal(a.sink.m.size, a2.sink.m.size, k + ' deterministic');
      const bb = a.p.bb, r = Math.max(-bb.x0, bb.x1, -bb.z0, bb.z1);
      assert.ok(r <= ARCANE_R[k], `${k} radius ${r} <= ${ARCANE_R[k]}`);
      assert.ok(bb.y1 < 384, k + ' under the world top');
      for (const m of MOTIF[k]) if (id === 77 || !['mist_fall', 'slate_tiles'].includes(m)) assert.ok(count(a.sink, B[m]) > 0, `${k}#${id} has ${m}`);
      assert.ok(a.p.story.lines.length > 0, k + ' story');
      if (k === 'sky_castle') {
        const sky = a.p.sky, g = T.ground(0, 0);
        assert.ok(sky.top - g >= 45, 'it floats high: ' + (sky.top - g));
        // the island floats: under its tip, open air down to the ground
        let solidUnder = 0; for (let y = g + 1; y < sky.top - sky.R * 2; y++) { const v = a.sink.m.get(a.sink.key(0, y, 0)); if (v && BLOCKS[v]?.solid) solidUnder++; }
        assert.equal(solidUnder, 0, "open air under the island"); assert.ok(BLOCKS[a.sink.m.get(a.sink.key(0, sky.top, 0))]?.solid, "the island top is solid");
        assert.ok(sky.landed, 'the levitating stair reaches the ground');
      }
    }
  }
  assert.equal(BAD_IDS.size, 0, 'only block ids placed: ' + [...BAD_IDS.keys()]);
});
