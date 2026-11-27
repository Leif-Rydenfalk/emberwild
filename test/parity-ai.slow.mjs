// Mob AI timing (slow suite: not part of the gated fast run). 100 mobs must think in under 2 ms a tick.
import test from 'node:test';
import assert from 'node:assert/strict';
import { FakeWorld, fakeGame } from './fakeworld.mjs';
import { BY_NAME as B, BLOCKS } from '../src/blocks.js';
import '../src/gameplay_blocks.js';
import { AI } from '../src/registry.js';
import { MOBS } from '../src/entities.js';
import '../src/mobs/hostile.js';
import '../src/systems/parity/index.js';
import { findPath, navigate, profileOf, NAV, resetBudget, BUDGET } from '../src/systems/parity/ai/nav.js';
import { installBrains, lineOfSight, BRAIN } from '../src/systems/parity/ai/brain.js';

const Y = 64, Y1 = Y + 1;
installBrains(MOBS);
function world() { const w = FakeWorld.flat(B.stone, Y); const get = w.get.bind(w), set = w.set.bind(w); w.get = (x, y, z) => get(Math.floor(x), Math.floor(y), Math.floor(z)); w.set = (x, y, z, b) => set(Math.floor(x), Math.floor(y), Math.floor(z), b); return w; }
function game(w) {
  const g = fakeGame(w); g.ticks = 0; g.daylight = 0; g.audio = { play() {} }; g.particles = { burst() {}, spark() {} };
  g.player = { pos: { x: 0.5, y: Y1, z: 0.5 }, vel: { x: 0, y: 0, z: 0 }, h: 1.8, eye: 1.62, yaw: 0, pitch: 0, dead: false, mode: 'survival', held: () => null, hurt(n) { this.hp = (this.hp ?? 20) - n; return true; }, fx: { hidden: () => false } };
  g.entities = { list: [], projectiles: [], shoot(kind, from, dir, owner) { this.projectiles.push({ kind, from, dir, owner }); }, damage() { return true; }, explode(...a) { this.boom = a; }, remove(e) { this.list.splice(this.list.indexOf(e), 1); }, teleport(e) { e.tp = (e.tp || 0) + 1; } };
  return g;
}
let nid = 1;
function mob(g, type, x, z, y = Y1) { const def = MOBS[type]; const e = { id: nid++, type, def, pos: { x, y, z }, vel: { x: 0, y: 0, z: 0 }, ai: { cd: 0, t: 0 }, h: def.h, w: def.w, onGround: true, hurt: 0, health: def.health, yaw: 0 }; g.entities.list.push(e); return e; }
const ctx = (g, e) => { const p = g.player, dx = p.pos.x - e.pos.x, dy = p.pos.y - e.pos.y, dz = p.pos.z - e.pos.z; return { dx, dy, dz, dist: Math.hypot(dx, dy, dz), target: true, game: g, face() {} }; };
// a tiny walker: apply the AI's wish as a step (no physics), to see where a brain takes a mob
function walk(g, e, n = 200, spd = 0.25) {
  for (let i = 0; i < n; i++) {
    g.ticks++; resetBudget(g.ticks); if (e.ai.cd > 0) e.ai.cd--;
    const r = AI[e.def.ai](g.entities, e, ctx(g, e)) || { mx: 0, mz: 0 }, l = Math.hypot(r.mx, r.mz);
    if (l > 1e-6) { const s = Math.min(l, spd * (e.ai.spd || 1)), nx = e.pos.x + r.mx / l * s, nz = e.pos.z + r.mz / l * s, w = g.world;
      const fy = Math.floor(e.pos.y), cell = (x, z, y) => w.get(x, y, z);
      if (cell(nx, nz, fy) === 0 && cell(nx, nz, fy + 1) === 0) { e.pos.x = nx; e.pos.z = nz; let y = fy; while (cell(e.pos.x, e.pos.z, y - 1) === 0 && y > fy - 4) y--; e.pos.y = y; }
      else if (e.vel.y > 0 && cell(nx, nz, fy + 1) === 0 && cell(nx, nz, fy + 2) === 0) { e.pos.x = nx; e.pos.z = nz; e.pos.y = fy + 1; }
    }
    e.vel.y = 0;
  }
}

test('perception and budget: walls block sight; 100 mobs think in under 2 ms a tick', () => {
  const w = world(), g = game(w);
  assert.ok(lineOfSight(g, { x: 0.5, y: Y1 + 1, z: 0.5 }, { x: 0.5, y: Y1 + 1, z: 10.5 }));
  w.set(0, Y1 + 1, 5, B.stone); assert.ok(!lineOfSight(g, { x: 0.5, y: Y1 + 1, z: 0.5 }, { x: 0.5, y: Y1 + 1, z: 10.5 }));
  const w2 = world(), g2 = game(w2); for (let z = -10; z <= 10; z++) { w2.set(10, Y1, z, B.stone); w2.set(10, Y1 + 1, z, B.stone); }
  const types = ['mirewalker', 'bone_archer', 'crawler', 'bloomer', 'woolback'];
  for (let k = 0; k < 100; k++) mob(g2, types[k % 5], 20 + (k % 10) * 2 + 0.5, (Math.floor(k / 10) - 5) * 2 + 0.5);
  for (const e of g2.entities.list) e.mem = { x: 0.5, y: Y1, z: 0.5, t: 0 };
  const step = () => { g2.ticks++; resetBudget(g2.ticks); for (const e of g2.entities.list) { if (e.ai.cd > 0) e.ai.cd--; AI[e.def.ai](g2.entities, e, ctx(g2, e)); } };
  for (let i = 0; i < 40; i++) step();   // warm up (JIT)
  const ticks = 100, t0 = performance.now(), c0 = process.cpuUsage();
  for (let i = 0; i < ticks; i++) { g2.ticks++; resetBudget(g2.ticks); for (const e of g2.entities.list) { if (e.ai.cd > 0) e.ai.cd--; AI[e.def.ai](g2.entities, e, ctx(g2, e)); } }
  const wall = (performance.now() - t0) / ticks, cu = process.cpuUsage(c0), per = (cu.user + cu.system) / 1000 / ticks;   // CPU time: not inflated by a busy box
  console.log('AI ms per tick (100 mobs): cpu', per.toFixed(2), 'wall', wall.toFixed(2));
  assert.ok(per < 2, 'ms per tick: ' + per.toFixed(2));   // the shared search budget caps the worst tick
  assert.ok(BUDGET.left >= -NAV.perSearch);
});
