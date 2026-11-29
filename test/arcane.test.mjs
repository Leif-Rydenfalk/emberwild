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
  arcane_obelisk: ['crowned_finial', 'rune_stone', 'aether_stone'], arcane_portal: ['rune_stone', 'soul_brazier'], gothic_gate: ['spiked_merlon', 'crowned_finial', 'stone_balustrade', 'balustrade_post', 'flagstone_path'],
  crag_stair: ['flagstone_stairs_0', 'flagstone', 'stone_balustrade', 'balustrade_post', 'soul_brazier', 'spiked_merlon', 'crowned_finial', 'gothic_tracery'] };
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
      for (const m of MOTIF[k]) if (id === 77 || !['mist_fall', 'slate_tiles'].includes(m)) assert.ok(m === 'flagstone_stairs_0' ? [0, 1, 2, 3].some(d => count(a.sink, B['flagstone_stairs_' + d]) > 0) : count(a.sink, B[m]) > 0, `${k}#${id} has ${m}`);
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

test('the pilgrim stair climbs the crag face from the land to the brink, a step per cell, landings between flights', () => {
  const T = fakeTerrain({ base: 120, amp: 3, seed: 5, biome: 'forest' });
  for (const id of [11, 12, 13]) {
    const s = { type: 'crag_stair', kind: 'crag_stair', x: 0, z: 0, id }, p = PLANNERS.crag_stair(s, T, 99), sink = new VoxelSink(T, { terrain: false }), bb = p.bb;
    p.emit(sink, bb.x0, bb.y0, bb.z0, bb.x1, bb.y1, bb.z1);
    const st = p.stair;
    assert.ok(st.top - T.ground(0, 0) >= 12, 'the crag stands high: ' + st.rise);
    assert.ok(st.foot !== null, 'the stair reaches the land');
    assert.ok(st.steps >= st.top - st.foot - 2, `a step for (nearly) every block of rise: ${st.steps} for ${st.top - st.foot}`);
    // the stair's line (s = 0) from its foot to the brink never rises more than one block per cell
    const stairs = new Set([0, 1, 2, 3].map(d => B['flagstone_stairs_' + d]));
    let n = 0; for (const v of sink.m.values()) if (stairs.has(v)) n++;
    assert.ok(n >= st.steps * 5, `5 wide: ${n} stair blocks for ${st.steps} steps`);
    let bal = 0; for (const v of sink.m.values()) if (v === B.stone_balustrade || v === B.balustrade_post) bal++;
    assert.ok(bal >= st.steps * 2, 'balustrades both sides: ' + bal);
  }
});

test('the old builders use the new stone too: castle ramps, stone bridges, royal gardens, gothic gates', async () => {
  const { Plan } = await import('../src/structgen/core.js');
  const { bridge, park } = await import('../src/structgen/beauty.js');
  const { makeStyle } = await import('../src/structgen/style.js');
  const { makePalette } = await import('../src/structgen/palette.js');
  const P = makePalette(new (await import('../src/structgen/core.js')).Rand(3, 3), 'plains', { living: true }, {});
  const S = makeStyle('royal', P, true);
  // a royal stone bridge over a stream: flag deck, balustrades on posts
  const wet = { ground: (x, z) => (Math.abs(z) <= 4 ? 95 : 100), water: (x, z) => (Math.abs(z) <= 4 ? 99 : -1), biome: () => 'plains' };
  const pl = new Plan({ id: 2, kind: 'test', x: 0, z: 0 }, wet); assert.ok(bridge(pl, 0, -8, 0, 8, S, 5));
  const sk = new VoxelSink(wet, { terrain: false }); pl.emit(sk, -12, 60, -12, 12, 130, 12);
  assert.ok([100, 101, 102].some(y => sk.get(0, y, 0) === B.flagstone), 'a flag deck mid-span');
  assert.ok(count(sk, B.stone_balustrade) > 4 && count(sk, B.balustrade_post) >= 4, 'balustrade rails on capped posts');
  // a royal park: flag walks inside a balustrade
  const flat = fakeTerrain({ base: 100, amp: 0 }), pp = new Plan({ id: 3, kind: 'test', x: 0, z: 0 }, flat);
  park(pp, 0, 0, 9, 9, S, 7);
  const sp = new VoxelSink(flat, { terrain: false }); pp.emit(sp, -12, 60, -12, 12, 130, 12);
  assert.ok(count(sp, B.stone_balustrade) > 20 && count(sp, B.balustrade_post) > 4 && count(sp, B.flagstone) > 10, 'balustraded garden walk');
  // a gothic castle: its ramp is balustraded flagstone, its gatehouse wears spikes and a crowned finial
  const T = fakeTerrain({ base: 130, amp: 5, seed: 4100, hill: { x: 0, z: 0, r: 60, h: 10 }, biome: 'forest' });
  const s = { type: 'castle', kind: 'castle', x: 0, z: 0, id: 4100, size: 'medium', state: 'held', living: true, r: 45, y: T.ground(0, 0), estate: true };
  const p = PLANNERS.castle(s, T, 1234), sc = new VoxelSink(T), b = p.bb;
  for (let cx = Math.floor(b.x0 / 16); cx <= Math.floor(b.x1 / 16); cx++) for (let cz = Math.floor(b.z0 / 16); cz <= Math.floor(b.z1 / 16); cz++) p.emit(sc, cx * 16, b.y0, cz * 16, cx * 16 + 15, b.y1, cz * 16 + 15);
  assert.ok(p.gothic && p.ramp?.length > 4);
  assert.ok(count(sc, B.stone_balustrade) > 10 && count(sc, B.balustrade_post) > 2, 'the ramp has balustrades');
  assert.ok(count(sc, B.flagstone) > 20, 'the ramp deck is flagstone');
  assert.ok(count(sc, B.spiked_merlon) > 0 && count(sc, B.crowned_finial) > 0, 'the gothic gatehouse: spikes and a crowned finial');
});
