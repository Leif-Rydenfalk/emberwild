// Slow part of villagers-autonomy.test.mjs (npm run test:slow): the timing budget for thirty folk (timing asserts belong on an idle machine).
// Autonomous villagers (src/villagers): needs and the scheduler, where survivors settle, houses built from
// structgen plans with gathered materials (never touching player blocks), persistence, far simulation and the
// per-tick budget. Run: node --test test/villagers-autonomy.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { FakeWorld } from './fakeworld.mjs';
import { BY_NAME as B, BLOCKS } from '../src/blocks.js';
import '../src/gameplay_blocks.js';
import { freshNeeds, tickNeeds, chooseAction, scoreActions } from '../src/villagers/needs.js';
import { foldAura, localField, placeScore, rankPlaces, decideSettle, survivorChance, survivorRoll, SETTLE_MIN } from '../src/villagers/settle.js';
import { Claims, recordEdit } from '../src/villagers/claims.js';
import { planHouse, makeJob, advance, advanceFar, findSite, bill, pending, matOf } from '../src/villagers/build.js';
import { fellTree, quarry, fieldTask, doField, findTree } from '../src/villagers/work.js';
import { coarseHour, catchUp, MAX_HOURS } from '../src/villagers/sim.js';
import { prosperity, repBonus, giftFor } from '../src/villagers/trade.js';
import { astar } from '../src/villagers/path.js';
import { syncStore, totals, tendPot, putItem, storeAllowed } from '../src/villagers/store.js';
import { newPot, potTick, autoServe } from '../src/kitchen/pot.js';

const folk = (o = {}) => ({ fid: 1, seed: 7, prof: null, n: freshNeeds(7), ...o });






function fakeGame(w, bed) {
  const h = {};
  return { world: w, seed: 3, ticks: 0, time: 3000, daylight: 1, player: { pos: { x: 0, y: 61, z: 0 }, spawn: { bed } },
    events: { on: (e, f) => (h[e] ||= []).push(f), emit: (e, ...a) => (h[e] || []).forEach(f => f(...a)) }, particles: { burst() {}, spark() {} }, audio: { play() {} },
    entities: { list: [], remove() {}, dropItem() {} }, gen: { column: () => ({ biome: 'plains' }) },
    bes: new Map(), blockEntity(x, y, z, type) { const k = x + ',' + y + ',' + z; let be = this.bes.get(k); if (!be) this.bes.set(k, be = type === 'kitchen_pot' ? newPot() : { type, items: new Array(27).fill(null) }); return be; } };
}





test('perf: thirty folk think, walk and work inside the budget', async () => {
  await import('../src/systems/parity/ai/more.js');            // walking on the shared navigation, as in the game
  const THREE = await import('../vendor/three.module.js');
  const { Entities } = await import('../src/entities.js');
  const { SYSTEMS } = await import('../src/registry.js');
  const { Effects } = await import('../src/effects.js');
  const { FOLK_STATE } = await import('../src/mobs/folk.js');
  const V = await import('../src/villagers/index.js');
  FOLK_STATE.settlements = {}; V.resetVillagers();
  const Y = 100, w = new FakeWorld({ fill: (x, y) => (y > Y ? 0 : y === Y ? B.grass : y >= Y - 1 ? B.dirt : B.stone) }); w.dim = 0;
  w.set(0, Y + 1, 0, B.hearth_bell);
  for (let k = 0; k < 24; k++) w.set(-14 + (k % 10) * 3, Y + 1, k < 10 ? 8 : k < 20 ? -8 : 12, B.bed);   // six sleep without a bed: they will build
  for (let k = 0; k < 12; k++) for (let y = Y + 1; y < Y + 5; y++) w.set(-20 + k * 4, y, -18, B.oak_log);
  const h = {}; const events = { on: (e, f) => (h[e] ||= []).push(f), emit: (e, ...a) => (h[e] || []).forEach(f => f(...a)) };
  const player = { pos: new THREE.Vector3(2, Y + 1, 2), vel: new THREE.Vector3(), mode: 'survival', dead: false, hurt() { return true; }, held: () => null, addXp() {}, consumeHeld() {} };
  player.fx = new Effects(player);
  const g = { scene: { add() {} }, world: w, player, events, ticks: 0, time: 2200, daylight: 1, seed: 3, rules: { difficulty: 'normal' },
    audio: { play() {}, mob() {} }, particles: { burst() {}, spark() {} }, ui: {}, gen: { column: () => ({ biome: 'plains' }) } };
  g.schedule = () => {};
  g.entities = new Entities(g); g.entities.spawning = () => {}; g.entities.dropItem = () => {};
  w.blockListeners.push((x, y, z, old, b) => { for (const s of SYSTEMS) s.onNeighbor?.(g, x, y, z, old, b); });
  const s = V.newSettlement(g, 'ham:0,101,0', [0, Y + 1, 0], 24);
  s.vx.founded = true; s.vx.stock = { wood: 60, stone: 10, craft: 0, raw: 0 }; s.food = 60; s.vx.fields.push({ x: 10, y: Y, z: 0 }, { x: -10, y: Y, z: 0 });
  const { makeFolk } = await import('../src/mobs/folk.js');
  for (let k = 0; k < 30; k++) s.folk.push(makeFolk(1000 + k * 77, null, s.id));
  const folkSys = SYSTEMS.find(x => x.name === 'folk');
  const step = n => { for (let i = 0; i < n; i++) { g.ticks++; g.time = (g.time + 1) % 24000; g.entities.tick(); folkSys.tick(g); V.villagersSystem.tick(g); } };
  step(80);
  assert.equal(g.entities.list.filter(e => e.type === 'hearthfolk').length, 30, 'thirty folk walk');
  // four windows of 400 ticks, the quietest counts. The meter runs on this process's CPU time (cpuUsage), so other
  // busy processes on the machine do not count against the folk; the game itself uses wall time.
  V.VS.clock = () => { const u = process.cpuUsage(); return (u.user + u.system) / 1000; };
  // what reading that clock costs is taken off again (it is the test's, not the folk's)
  const clk = V.VS.clock; let t0 = performance.now(); for (let i = 0; i < 20000; i++) clk(); const perRead = (performance.now() - t0) / 20000;
  const seen = {}, means = [];
  for (let wdw = 0; wdw < 4; wdw++) {
    V.VS.perf.ms = 0; V.VS.perf.ticks = 0; V.VS.perf.worst = 0; V.VS.perf.calls = 0;
    for (let k = 0; k < 10; k++) { step(40); for (const v of s.folk) if (v.act) seen[v.act.name] = (seen[v.act.name] || 0) + 1; }
    means.push(Math.max(0, V.VS.perf.ms - V.VS.perf.calls * perRead) / V.VS.perf.ticks);
  }
  const per = Math.min(...means);
  console.log('villagers: %s ms/tick mean (windows %j), worst tick %s ms, actions %j, jobs %j', per.toFixed(3), means.map(m => +m.toFixed(3)), V.VS.perf.worst.toFixed(2), seen, s.vx.jobs.map(j => [j.kind, j.ap, j.steps.length]));
  assert.ok(per < 0.5, 'mean per tick under half a millisecond: ' + per.toFixed(3));
  assert.ok(Object.keys(seen).length >= 4, 'they do many things: ' + JSON.stringify(seen));
  assert.ok(V.VS.budget.searches > 0 || g.entities.list.some(e => e.nav?.path?.length), 'paths were searched under the budget (the shared navigation in the game)');
  assert.ok(s.vx.jobs.some(j => j.kind === 'house' && j.steps.length > 100 && !j.planning), 'a house was planned inside the budget');
});





// ---------------------------------------------------------------- dormant villages, trade, shadow, multiplayer, realm
const ruinSite = (id, Y, fate) => ({ type: 'village_ruin', kind: 'village_ruin', id, x: 0, z: 0, y: Y, r: 30, living: false, biome: 'plains', fate });
async function ruinWorld(id, fate = 'fire') {
  const V = await import('../src/villagers/index.js'); V.resetVillagers();
  const { FOLK_STATE } = await import('../src/mobs/folk.js'); FOLK_STATE.settlements = {};
  const { fakeTerrain } = await import('../src/structgen/terrain.js');
  const Y = 60, w = FakeWorld.flat(B.grass, Y), g = fakeGame(w, null);
  g.gen.st = { T: fakeTerrain({ base: Y, amp: 0 }), seed: 5 };
  g.player.pos = { x: 2, y: Y + 1, z: 2 };
  w.blockListeners.push((x, y, z, old, b) => V.villagersSystem.onNeighbor(g, x, y, z, old, b));
  const step = n => { for (let i = 0; i < n; i++) { g.ticks++; g.time = (g.time + 1) % 24000; V.villagersSystem.tick(g); } };
  const s = V.dormantSettlement(g, ruinSite(id, Y, fate));
  return { V, w, g, s, Y, step, FOLK_STATE };
}
const { hiddenCount } = await import('../src/villagers/revive.js');
const RUIN_ID = [...Array(400).keys()].map(i => i + 1).find(i => hiddenCount(i) >= 2);






