// Structure reach: every block a structure's plan writes is built by chunk generation. Chunks find structures with
// Structures.near(0, box, reach) (structures.js reachOf: the plan's true bounding radius, cached per site), so a
// plan that spills past its declared footprint (a small wayside castle carries its outer walls and estate to 63+
// blocks on a siting foot of 45) is still emitted into every chunk it touches, exactly as the far view draws it.
// Cases: seed 426708327 castles -15083, -85676, 15915 (rendering owner 2026-11-29: ~1,500 outer-wall blocks each
// were never built), more wayside castles and every overflowing kind over several seeds; and REACH_MAX holds them.
import test from 'node:test';
import assert from 'node:assert/strict';
import '../src/blocks.js';
import '../src/gameplay_blocks.js';
import { WorldGen, WORLD_H } from '../src/worldgen.js';
import { isStructgenKind } from '../src/structgen/index.js';
import { REACH_MAX } from '../src/structures.js';

const CH = 16;
// the chunk columns a plan has ops in (its bucket index), and how many blocks it writes there
function planColumns(plan) {
  const cols = new Set();
  for (const k of plan.buckets.keys()) { const cz = ((k % 100003) + 100003 + 50001) % 100003 - 50001, cx = (k - cz) / 100003; cols.add(cx + ',' + cz); }
  return [...cols].map(c => c.split(',').map(Number));
}
const countSink = () => ({ n: 0, set() { this.n++; }, get() { return 0; } });
// run real chunk placement over every column of the site's plan and record which columns the plan was emitted into
function chunkCoverage(g, s) {
  const plan = g.st.planOf(s), seen = new Set(), emit = plan.emit;
  plan.emit = function (sink, x0, y0, z0, ...r) { seen.add(Math.floor(x0 / CH) + ',' + Math.floor(z0 / CH)); return emit.call(this, sink, x0, y0, z0, ...r); };
  const missed = []; let blocks = 0, missedBlocks = 0;
  try {
    for (const [cx, cz] of planColumns(plan)) {
      const c = countSink(); emit.call(plan, c, cx * 16, -2048, cz * 16, cx * 16 + 15, WORLD_H, cz * 16 + 15);
      if (!c.n) continue;
      blocks += c.n;
      g.st.place(new Uint16Array(16 * 16 * WORLD_H), 0, cx, cz);
      if (!seen.has(cx + ',' + cz)) { missed.push([cx, cz]); missedBlocks += c.n; }
    }
  } finally { plan.emit = emit; }
  return { blocks, missed, missedBlocks };
}

test('seed 426708327: castles -15083, -85676, 15915 are built in chunks to their last outer-wall block', () => {
  const g = new WorldGen(426708327), want = new Map([[-15083, [-136, 765]], [-85676, [-391, 631]], [15915, [80, 296]]]);
  for (const [id, [x, z]] of want) {
    const s = g.st.near(0, x - 1, z - 1, x + 1, z + 1).find(o => o.id === id);
    assert.ok(s && (s.kind || s.type) === 'castle', 'castle ' + id + ' at ' + x + ',' + z);
    const reach = g.st.reachOf(s);
    // (architecture pass 2026-12-03: castles were re-planned with real rooms and these no longer spill past their foot; the
    // coverage check below still holds them, and the next test checks whatever spills)
    const r = chunkCoverage(g, s);
    assert.ok(r.blocks > 1000, 'castle ' + id + ' writes blocks: ' + r.blocks);
    assert.deepEqual(r.missed, [], `castle ${id}: ${r.missedBlocks} of ${r.blocks} plan blocks lie in chunks that never emit it`);
    // find() (loot, lore, stations) knows the castle out at its outer wall too
    const b = g.st.planOf(s).bb, ex = b.x1 - s.x >= s.x - b.x0 ? b.x1 : b.x0;
    assert.ok(g.st.find(0, ex, s.z), `find() at the plan's edge (${ex}, ${s.z}) returns a site`);
  }
});

test('every structgen site whose plan spills past its foot is fully built in chunks; REACH_MAX holds every plan', () => {
  const LAYERS = new Set(Object.keys(REACH_MAX));
  let checked = 0, spilled = 0;
  for (const [seed, R] of [[426708327, 1200], [1234, 1000], [99, 1100], [7, 1000]]) {
    const g = new WorldGen(seed), per = {};
    for (const s of g.st.near(0, -R, -R, R, R)) {
      const k = s.kind || s.type;
      if (!isStructgenKind(k) || k === 'realm_roads') continue;
      const reach = g.st.reachOf(s);
      if (LAYERS.has(s.type)) assert.ok(reach <= REACH_MAX[s.type], `${s.type}/${k} ${s.id}: plan reach ${reach} > REACH_MAX ${REACH_MAX[s.type]}`);
      const f = LAYERS.has(s.type) ? s.foot + 4 : Math.max(s.r + 4, s.foot || 0);
      if (reach <= f) {   // not spilling: still check two of each big kind per seed is built to its last block
        if (!/^(castle|settlement|manor)$/.test(k) || (per['in:' + k] = (per['in:' + k] || 0) + 1) > 2) continue;
        const r = chunkCoverage(g, s); checked++;
        assert.deepEqual(r.missed, [], `seed ${seed} ${s.type}/${k} ${s.id} at ${s.x},${s.z}: ${r.missedBlocks} of ${r.blocks} plan blocks never built`);
        continue;
      }
      spilled++;
      if ((per[k] = (per[k] || 0) + 1) > 6) continue;   // six of a kind per seed keep the run short
      const r = chunkCoverage(g, s); checked++;
      assert.deepEqual(r.missed, [], `seed ${seed} ${s.type}/${k} ${s.id} at ${s.x},${s.z}: ${r.missedBlocks} of ${r.blocks} plan blocks never built`);
    }
  }
  assert.ok(checked >= 10, 'spilling sites checked: ' + checked);
});
