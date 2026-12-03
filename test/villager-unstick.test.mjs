// A villager that gets stuck on a cell the cell rules call free (a torch on a stair, a post) remembers it and paths
// round it (Leif v0.53.134: "Why did its pathfinding get stuck here for a moment")
import './dom-stub.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { BY_NAME as B } from '../src/blocks.js';
import '../src/gameplay_blocks.js';
import { steerTo, PathBudget } from '../src/villagers/path.js';

test('a hidden obstacle on the only straight line is routed round, not butted against forever', () => {
  const get = (x, y, z) => (y < 64 ? B.stone : 0);
  const blocked = (x, z) => Math.floor(x) === 3 && Math.floor(z) === 0;   // the world says free, the body cannot enter
  const g = { ticks: 0, world: { get } }, budget = new PathBudget(2, 600);
  const e = { pos: { x: 0.5, y: 64, z: 0.5 } };
  const goal = [8, 64, 0];
  let arrived = false;
  for (let t = 0; t < 900 && !arrived; t++) {
    g.ticks = t;
    const { mx, mz } = steerTo(g, e, goal, budget), d = Math.hypot(mx, mz) || 1, nx = e.pos.x + mx / d * 0.12, nz = e.pos.z + mz / d * 0.12;
    if (!blocked(nx, nz)) { e.pos.x = nx; e.pos.z = nz; }
    arrived = Math.hypot(e.pos.x - 8.5, e.pos.z - 0.5) < 1.6;
  }
  assert.ok(arrived, 'reached the goal, ended at ' + e.pos.x.toFixed(2) + ',' + e.pos.z.toFixed(2));
});

const K = (x, y, z) => ((x + 32768) * 65536 + (z + 32768)) * 512 + (y + 128);
test('an avoided cell that is the only way (a 1-wide corridor) is still crossed, not made unreachable', async () => {
  const { astar } = await import('../src/villagers/path.js');
  const get = (x, y, z) => (y < 64 ? B.stone : (z !== 0 ? B.stone : 0));   // corridor along x at z=0
  const p = astar(get, [0, 64, 0], [6, 64, 0], 600, 1.5, new Set([K(3, 64, 0), K(2, 64, 0)]));
  assert.ok(p && !p.partial, 'path found through the avoided cell');
});
