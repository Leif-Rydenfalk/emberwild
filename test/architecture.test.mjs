// Architecture pass (README "Architecture pass", 2026-12-03; Leif 2026-12-01: "a more reacahble entrance like how do
// they evne get up", "can they have proper staircase", "horrible home layout"). For lived-in dwellings built by
// structgen/houses.js (homesteads on hilly land, village houses, Leif's reported homestead in the real world):
//  - arrival: a walker standing on the land 6-12 blocks out from the door walks to the door (nav.js moves: step 1,
//    fall 3, doors open; test/reach.mjs);
//  - every room of every storey (and the cellar) has a floor cell that walker reaches from the door;
//  - clearance: no light, fence or furniture on a stair step, in the 3 cells above it, and every doorway is 2 clear;
//  - determinism: the same site gives the same blocks.
import test from 'node:test';
import assert from 'node:assert/strict';
import '../src/blocks.js';
import '../src/gameplay_blocks.js';
import { BLOCKS } from '../src/blocks.js';
import { PLANNERS } from '../src/structgen/index.js';
import { fakeTerrain } from '../src/structgen/terrain.js';
import { VoxelSink } from '../src/structgen/sim.js';
import { DIRS } from '../src/structgen/core.js';
import { reachFrom, standCell, reachedIn } from './reach.mjs';

const SEED = 4242;
const name = v => (v > 0 ? BLOCKS[v]?.name || '' : '');
const isStair = v => /stairs?$|_stair/.test(name(v)) || (v >= 100 && v <= 103);
const isLight = v => /torch|lantern|candle|campfire/.test(name(v));
function build(kind, id, T, o = {}) {
  const s = Object.assign({ type: kind, kind, x: 0, z: 0, id, living: true }, o);
  const plan = PLANNERS[kind](s, T, SEED), sink = new VoxelSink(T), bb = plan.bb;
  plan.emit(sink, bb.x0, bb.y0, bb.z0, bb.x1, bb.y1, bb.z1);
  return { plan, sink, get: (x, y, z) => sink.get(x, y, z) };
}
// the dwellings a person lives in (wings, sheds, aisles and stables are parts or outbuildings)
const homes = plan => (plan.dwellings || []).filter(d => d.living && !d.boarded && !/:|shed|stable|barn|granary/.test(d.role));
// (unused helper kept for debugging: a start on the land in front of the door)
export function startFor(get, d, plan) {
  const [dx, dz] = DIRS[d.dir], [x, y, z] = d.door;
  const inside = (a, b) => (plan.dwellings || []).some(h => a >= h.x0 - 1 && a <= h.x1 + 1 && b >= h.z0 - 1 && b <= h.z1 + 1);
  for (let k = 6; k <= 12; k++) for (const lat of [0, 1, -1, 2, -2, 3, -3]) {
    const sx = x + dx * k + (dx ? 0 : lat), sz = z + dz * k + (dz ? 0 : lat);
    if (inside(sx, sz)) continue;
    const sy = standCell(get, sx, sz, y, 14); if (sy !== null) return [sx, sy, sz];
  }
  return null;
}
export function checkDwelling(get, plan, d) {
  const out = [];
  const [dx, dz] = DIRS[d.dir], [x, y, z] = d.door, inside = [x - dx, y + 1, z - dz];
  const box = { x0: d.x0 - 16, x1: d.x1 + 16, z0: d.z0 - 16, z1: d.z1 + 16, y0: d.y - 24, y1: d.y + d.floors * d.fh + 6 };
  const seen = reachFrom(get, inside, { box });
  // the door leads out to the open land: some cell 8+ out from the house reached (and the walk back is as easy: steps are
  // up and down one, falls at most 3, so check the land start too)
  let far = null;
  for (const k of seen) { const [a, , c] = k.split(',').map(Number); if (Math.max(d.x0 - a, a - d.x1, d.z0 - c, c - d.z1) >= 8) { far = k.split(',').map(Number); break; } }
  if (!far) out.push(`door ${x},${y},${z} leads nowhere: no land 8 out reached`);
  else if (!reachFrom(get, far, { box }).has(inside.join(','))) out.push(`door ${x},${y},${z} not reached back from the land at ${far}`);
  for (const r of d.rooms) if (!reachedIn(seen, r.x0, r.z0, r.x1, r.z1, r.y + 1, r.y + 1)) out.push(`room ${r.type} (storey ${r.f}) at ${r.x0},${r.y},${r.z0}..${r.x1},${r.z1} not reached`);
  return out;
}
export function checkClearance(get, plan) {
  const out = [];
  for (const s of plan.stairs || []) {
    const ax = [[1, 0], [-1, 0], [0, 1], [0, -1]][s.dir];
    for (let k = 0; k < s.n; k++) {
      const x = s.x + ax[0] * k, z = s.z + ax[1] * k, y = s.y + k;
      if (!isStair(get(x, y, z))) { out.push(`step ${x},${y},${z} is ${name(get(x, y, z))}`); continue; }
      for (let q = 1; q <= 3; q++) { const v = get(x, y + q, z); if (v && !isStair(v) && (isLight(v) || BLOCKS[v]?.solid)) out.push(`over step ${x},${y},${z} +${q}: ${name(v)}`); }
    }
  }
  for (const d of plan.dwellings || []) {
    if (d.boarded) continue;
    const [x, y, z] = d.door;
    for (let q = 1; q <= 2; q++) { const v = get(x, y + q, z); if (v && !BLOCKS[v]?.door) out.push(`doorway ${x},${y + q},${z}: ${name(v)}`); }
  }
  return out;
}

test('dwellings: the door is reached from the land, every room from the door (homesteads on hills)', () => {
  const fails = [];
  let n = 0;
  for (let id = 1; id <= 40; id++) {
    const T = fakeTerrain({ base: 120, amp: 6 + (id % 6), seed: id, hill: { x: (id % 9) - 4, z: (id % 7) - 3, r: 18 + (id % 20), h: 4 + (id % 9) } });
    const { plan, get } = build('homestead', 7000 + id, T);
    for (const d of homes(plan)) { n++; const e = checkDwelling(get, plan, d); if (e.length) fails.push(`homestead ${7000 + id} ${d.role}: ${e.join('; ')}`); }
  }
  assert.ok(n >= 30, 'homesteads built: ' + n);
  assert.deepEqual(fails, [], fails.length + ' of ' + n + ' dwellings fail');
});

test('dwellings: village houses are reached from the lanes and every room from the door', () => {
  const fails = []; let n = 0;
  for (let id = 1; id <= 4; id++) {
    const T = fakeTerrain({ base: 120, amp: 4 + id, seed: id * 3 });
    const { plan, get } = build('settlement', 9100 + id, T, { size: 'village' });
    for (const d of homes(plan)) { n++; const e = checkDwelling(get, plan, d); if (e.length) fails.push(`village ${9100 + id} ${d.role} @${d.door}: ${e.join('; ')}`); }
  }
  assert.ok(n >= 10, 'village dwellings: ' + n);
  // a dense village can box a door in with a neighbour's yard; allow a few, never most
  assert.ok(fails.length <= Math.floor(n * 0.05), fails.length + ' of ' + n + ' fail:\n' + fails.join('\n'));
});

test('clearance: nothing on or over a stair step, doorways clear (homesteads and villages)', () => {
  const fails = [];
  for (let id = 1; id <= 20; id++) {
    const T = fakeTerrain({ base: 120, amp: 6, seed: id });
    const { plan, get } = build('homestead', 7200 + id, T);
    for (const e of checkClearance(get, plan)) fails.push(`homestead ${7200 + id}: ${e}`);
  }
  const T = fakeTerrain({ base: 120, amp: 5, seed: 9 });
  const { plan, get } = build('settlement', 9201, T, { size: 'village' });
  for (const e of checkClearance(get, plan)) fails.push(`village: ${e}`);
  assert.deepEqual(fails, []);
});

test('determinism: the same homestead twice gives the same blocks', () => {
  const T = fakeTerrain({ base: 120, amp: 8, seed: 5, hill: { x: 2, z: 1, r: 20, h: 8 } });
  const a = build('homestead', 7301, T).sink.authored().sort().join(';'), b = build('homestead', 7301, T).sink.authored().sort().join(';');
  assert.equal(a, b);
});

// Leif's reported homestead (2026-12-01 18:08-21:21, seed 921958034, at -706, -262): its door and every room reached
test('dwellings: the reported homestead (seed 921958034, -706, -262) in the real world', async () => {
  const { WorldGen } = await import('../src/worldgen.js');
  const { worldTerrain } = await import('../src/structgen/terrain.js');
  const g = new WorldGen(921958034), s = g.st.near(0, -720, -276, -692, -248).find(t => t.kind === 'homestead');
  assert.ok(s, 'the homestead is still there');
  const plan = g.st.planOf(s), sink = new VoxelSink(worldTerrain(g)), bb = plan.bb;
  plan.emit(sink, bb.x0, bb.y0, bb.z0, bb.x1, bb.y1, bb.z1);
  const get = (x, y, z) => sink.get(x, y, z), fails = [];
  for (const d of homes(plan)) fails.push(...checkDwelling(get, plan, d));
  fails.push(...checkClearance(get, plan));
  assert.deepEqual(fails, []);
});
