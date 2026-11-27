// At sea: the section settle pass must not wake an ocean; spawning and the parity systems stay cheap per tick.
import test from 'node:test';
import assert from 'node:assert/strict';
import { FakeWorld, fakeGame } from './fakeworld.mjs';
import { BY_NAME as B } from '../src/blocks.js';
import '../src/gameplay_blocks.js';
import '../src/mobs/animals.js';
import '../src/systems/parity/index.js';
import { settleSection } from '../src/systems/parity/support.js';
import { spawnTick } from '../src/spawns.js';
import { MOBS } from '../src/entities.js';
import { install as installAnimals } from '../src/animals.js';
installAnimals();

const SEA = 64;
function ocean() {
  const w = new FakeWorld({ fill: (x, y) => (y <= 30 ? B.stone : y <= SEA ? (y > 58 && (x * 7 + y) % 13 === 0 ? (B.seagrass ?? B.water) : B.water) : 0) });
  w.blockListeners = []; w.loadedAt = () => true; w.dim = 0; return w;
}
test('ocean: the settle pass schedules nothing for a sea (water beside water, plants or stone is a body)', () => {
  const w = ocean(), g = fakeGame(w); let queued = 0; g.schedule = () => { queued++; };
  for (let cx = -2; cx <= 2; cx++) for (let cz = -2; cz <= 2; cz++) for (const cy of [2, 3, 4]) settleSection(g, cx, cy, cz);
  assert.equal(queued, 0, 'fluid updates asked for by an ocean: ' + queued);
});
test('ocean: spawning at classic caps costs little per tick', () => {
  const w = ocean(), list = [];
  const E = { list, spawn(type, x, y, z) { const def = MOBS[type]; if (!def) return null; const e = { type, def, pos: { x, y, z }, ai: {}, fx: { add() {} }, health: def.health }; list.push(e); return e; } };
  E.game = { world: w, player: { pos: { x: 0, y: SEA + 1, z: 0 } }, daylight: 1, ticks: 0, seed: 3, settings: { rd: 8 }, worldSpawn: [9000, 65, 0], gen: { column: () => ({ biome: 'ocean' }), structureAt: () => null }, entities: E };
  const t0 = process.cpuUsage(); for (let t = 0; t < 2000; t++) { E.game.ticks = t; spawnTick(E); } const cu = process.cpuUsage(t0), ms = (cu.user + cu.system) / 1000 / 2000;
  console.log('ocean spawning ms per tick', ms.toFixed(3), 'mobs', list.length);
  assert.ok(ms < 0.5, 'spawning at sea: ' + ms.toFixed(3) + ' ms per tick');
});
