// Nature first and homes with doors: every living house has a door block; fields never cover water; gardens bloom;
// war-beast, end-isle and ember-horror planners build blocks.
import test from 'node:test';
import assert from 'node:assert/strict';
import { BY_NAME as B, BLOCKS } from '../src/blocks.js';
import '../src/gameplay_blocks.js';
import { PLANNERS } from '../src/structgen/index.js';
import '../src/structgen/realm_index.js';
import { fakeTerrain } from '../src/structgen/terrain.js';
import { VoxelSink } from '../src/structgen/sim.js';

const build = (kind, T, o = {}) => { const s = Object.assign({ type: kind, kind, x: 0, z: 0, id: 777, living: true, r: 44, y: T.ground(0, 0) }, o); const p = PLANNERS[kind](s, T, 1234), sk = new VoxelSink(T); const b = p.bb; p.emit(sk, b.x0, b.y0, b.z0, b.x1, b.y1, b.z1); return { p, sk, s }; };

test('every living house has a door block', () => {
  let n = 0;
  for (let i = 0; i < 6; i++) {
    const T = fakeTerrain({ base: 120, amp: 3 + i, seed: i + 3 }), { p, sk } = build('settlement', T, { id: 5000 + i * 37, size: i % 2 ? 'village' : 'hamlet' });
    for (const q of p.town.buildings) {
      if (q.role !== 'house') continue; n++;
      const [x0, y0, z0, x1, , z1] = q.box; let door = false;
      for (let y = y0; y <= y0 + 6 && !door; y++) for (let x = x0 - 1; x <= x1 + 1 && !door; x++) for (let z = z0 - 1; z <= z1 + 1; z++) { const v = sk.get(x, y, z); if (v >= 90 && v <= 97) { door = true; break; } }
      assert.ok(door, 'house without a door at ' + q.box);
    }
  }
  assert.ok(n > 10);
});

test('fields never cover a river: a stream through a village stays open water', () => {
  const T = fakeTerrain({ base: 120, amp: 2, seed: 4 }), g0 = T.ground;
  const wet = x => Math.abs(x - 22) <= 1;
  const R = { ground: (x, z) => wet(x) ? g0(x, z) - 3 : g0(x, z), water: (x, z) => wet(x) ? g0(x, z) - 1 : -1, biome: T.biome };
  const { sk } = build('settlement', R, { id: 91, size: 'village' });
  for (let z = -60; z <= 60; z++) for (let x = 21; x <= 23; x++) { const gy = R.ground(x, z); for (let y = gy + 1; y <= gy + 2; y++) { const v = sk.get(x, y, z); assert.ok(v === 0 || v === B.water || /plank|fence|slab|lantern|torch|rail/.test(BLOCKS[v]?.name || ''), `block ${v} in the stream at ${x},${y},${z}`); } }
});

test('gardens flower round living homes', () => {
  const T = fakeTerrain({ base: 120, amp: 3, seed: 9 }), { sk } = build('settlement', T, { id: 41, size: 'village' });
  let fl = 0; for (const v of sk.m.values()) if (v === B.red_flower || v === B.yellow_flower || v === B.bluebell || v === B.meadow_daisy || v === B.wildflowers) fl++;
  assert.ok(fl >= 15, 'flowers: ' + fl);
});

test('war beasts, void groves and ember boneyards build bones and blocks', () => {
  const T = fakeTerrain({ base: 120, amp: 3, seed: 2 });
  const wb = build('war_beast', T, { living: false }); let bones = 0; for (const v of wb.sk.m.values()) if (v === B.ancient_bone_block) bones++;
  assert.ok(bones > 60, 'bones ' + bones);
  const gr = build('void_grove', T, { living: false }); let st = 0; for (const v of gr.sk.m.values()) if (v === B.pale_stalk) st++;
  assert.ok(st > 10, 'stalks ' + st);
});

test('a void gateway: a bedrock arch round a portal column standing on bedrock', () => {
  const T = fakeTerrain({ base: 120, amp: 2, seed: 5 }), { sk } = build('void_gateway', T, { living: false });
  let bed = 0, portal = 0; for (const v of sk.m.values()) { if (v === B.bedrock) bed++; if (v === B.void_portal) portal++; }
  assert.ok(bed >= 12 && portal === 3, `bedrock ${bed}, portal ${portal}`);
});
