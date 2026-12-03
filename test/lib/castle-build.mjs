// shared by test/castle-rooms.test.mjs and the render helpers: a castle plan built on synthetic land and emitted into a VoxelSink
import { BY_NAME as B } from '../../src/blocks.js';
import '../../src/gameplay_blocks.js';
import { PLANNERS } from '../../src/structgen/index.js';
import { fakeTerrain } from '../../src/structgen/terrain.js';
import { VoxelSink } from '../../src/structgen/sim.js';
export const SEED = 1234;
export function castle(id, o = {}) {
  const T = fakeTerrain({ base: 130, amp: 5, seed: id, hill: { x: 0, z: 0, r: 60, h: 10 }, biome: o.biome || 'forest' });
  const s = Object.assign({ type: 'castle', kind: 'castle', x: 0, z: 0, id, size: 'medium', state: 'held', living: true, r: 45, y: T.ground(0, 0) }, o);
  const p = PLANNERS.castle(s, T, SEED), sk = new VoxelSink(T), b = p.bb;
  p.emit(sk, b.x0, b.y0, b.z0, b.x1, b.y1, b.z1);
  return { T, s, p, sk, get: (x, y, z) => sk.get(x, y, z) };
}
