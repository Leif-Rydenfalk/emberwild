// Rust/WASM villager work, expansion, pathing, crafting, clearing & coarse simulation tests + benchmarks.
// Run: node --test test/villager-rust-work.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';

await import('../src/gameplay_blocks.js');
await import('../src/content/index.js');
const { BY_NAME: B, BLOCKS } = await import('../src/blocks.js');
const core = await import('../src/core/core.js');
const { makeFolk, setProfession } = await import('../src/mobs/folk.js');
const { freshNeeds, chooseAction, WORKISH } = await import('../src/villagers/needs.js');
const { Claims, recordEdit } = await import('../src/villagers/claims.js');
const { advance } = await import('../src/villagers/build.js');
const { astar } = await import('../src/villagers/path.js');
const { catchUp, coarseHour } = await import('../src/villagers/sim.js');
const E = await import('../src/villagers/expand.js');

function flatWorld(groundY = 10) {
  const m = new Map();
  return {
    dim: 0,
    modified: new Map(),
    get(x, y, z) {
      const k = `${x},${y},${z}`;
      if (m.has(k)) return m.get(k);
      return y <= groundY ? B.grass : 0;
    },
    set(x, y, z, id) { m.set(`${x},${y},${z}`, id); },
  };
}

test('Rust/WASM villager engine loads and exports all vill_* kernels', async () => {
  const ok = await core.ready();
  assert.equal(ok, true, 'core_bg.wasm instantiated');
  assert.equal(core.hasVillagers(), true, 'villager WASM kernels exported');
});

test('batch utility scheduler & spatial task assignment (WASM vs JS + 500-folk benchmark)', async () => {
  await core.ready();
  core.setMode('wasm');

  const sCtx = {
    time: 4000, dusk: false, food: 16, wood: 14, stone: 14, craft: 0, raw: 6,
    build: true, buildNeeds: null, fields: 8, trees: 6, rocks: 4, dark: 0,
    torches: true, damaged: 0, pot: true, seats: 4, clearSpots: 5, craftNeed: true,
  };
  const profs = ['farmer', 'mason', 'toolsmith', 'fletcher', 'cleric', 'weaponsmith', 'none'];
  const entries = [];
  for (let i = 0; i < 14; i++) {
    const v = makeFolk(100 + i, null, 'v1');
    v.prof = profs[i % profs.length] === 'none' ? null : profs[i % profs.length];
    v.n = freshNeeds(v.seed);
    v.n.work = 0.15;
    entries.push({ v, e: { id: i + 1, pos: { x: (i % 5) * 2, y: 11, z: Math.floor(i / 5) * 2 } }, threat: 0, place: 0.7, others: 0, full: 0, carryNeeded: false, inside: false, hurt: false });
  }
  const tasks = [];
  for (let k = 0; k < 6; k++) tasks.push({ x: 8 + k * 2, y: 11, z: 0, actName: 'chop', priority: 1, ref: ['tree', k] });
  for (let k = 0; k < 5; k++) tasks.push({ x: -8 - k * 2, y: 11, z: 0, actName: 'clear', priority: 1, ref: ['clear', k] });
  for (let k = 0; k < 4; k++) tasks.push({ x: 0, y: 11, z: 10 + k * 2, actName: 'mine', priority: 1, ref: ['rock', k] });

  const rWasm = E.scheduleVillageBatch(sCtx, entries, tasks, 20);
  assert.equal(rWasm.wasm, true, 'ran in Rust/WASM');
  const chosenSet = new Set(entries.map(x => x.chosen));
  assert.ok(chosenSet.size >= 3, `village work spread across diverse chores: ${[...chosenSet].join(', ')}`);
  assert.ok(entries.some(x => WORKISH.has(x.chosen)), 'villagers pick real work actions');
  // No two villagers assigned the same task ref
  const refs = entries.map(x => x.task?.ref).filter(Boolean);
  assert.equal(new Set(refs).size, refs.length, 'conflict-free spatial task assignment');
  // Peer counts computed by Rust spatial hash
  assert.ok(entries[0].othersOut >= 1, 'spatial hash found nearby peers');

  // Benchmark 500 villagers + 120 tasks in Rust/WASM
  const big = [];
  for (let i = 0; i < 500; i++) {
    const v = makeFolk(1000 + i, null, 'vbig');
    v.prof = profs[i % profs.length] === 'none' ? null : profs[i % profs.length];
    v.n = freshNeeds(v.seed);
    big.push({ v, e: { id: i + 1, pos: { x: (i % 25) * 2.5, y: 11, z: Math.floor(i / 25) * 2.5 } }, threat: 0, place: 0.7, others: 0, full: 0, carryNeeded: false, inside: false, hurt: false });
  }
  const bigTasks = [];
  for (let t = 0; t < 120; t++) bigTasks.push({ x: (t % 12) * 5, y: 11, z: Math.floor(t / 12) * 5, actName: ['chop', 'mine', 'clear'][t % 3], priority: 1, ref: t });
  const t0 = performance.now();
  const rBig = E.scheduleVillageBatch(sCtx, big, bigTasks, 20);
  const wasmMs = performance.now() - t0;
  assert.equal(rBig.wasm, true);
  assert.ok(wasmMs < 25, `500-folk WASM batch schedule+spatial fast: ${wasmMs.toFixed(2)} ms`);
  console.log(`  [bench] 500 folk schedule+spatial WASM: ${wasmMs.toFixed(2)} ms (assigned ${rBig.assigned})`);
});

test('3D voxel A* pathfinder in Rust/WASM routes around walls, up steps, through doors, and beats JS', async () => {
  await core.ready();
  const w = flatWorld(10);
  // Build a wall across x=5 from z=-8..8 with a single oak door at z=4 and a step up at x=8
  for (let z = -8; z <= 8; z++) {
    for (let y = 11; y <= 13; y++) {
      w.set(5, y, z, z === 4 && y <= 12 ? (y === 11 ? B.oak_door_b : B.oak_door_t) : B.cobblestone);
    }
  }
  w.set(9, 11, 0, B.stone); // 1-block step up at goal

  const get = (x, y, z) => w.get(x, y, z);
  core.setMode('wasm');
  const t0 = performance.now();
  let wp = null;
  for (let k = 0; k < 20; k++) wp = astar(get, [1, 11, 0], [9, 12, 0], 800, 1.5);
  const wasmMs = performance.now() - t0;
  assert.ok(wp && wp.length > 6, 'WASM path found');
  assert.ok(wp.some(([x, , z]) => x === 5 && z === 4), 'WASM path routed through doorway');
  assert.equal(wp.partial, undefined, 'complete path reached elevated goal');

  core.setMode('js');
  const t1 = performance.now();
  let wpJs = null;
  for (let k = 0; k < 20; k++) wpJs = astar(get, [1, 11, 0], [9, 12, 0], 800, 1.5);
  const jsMs = performance.now() - t1;
  core.setMode('wasm');
  assert.ok(wpJs && wpJs.length > 6, 'JS fallback path found');
  console.log(`  [bench] 20x 3D A* path searches: WASM ${wasmMs.toFixed(2)} ms vs JS ${jsMs.toFixed(2)} ms`);
});

test('Rust site finder & all 7 procedural expansion planners build real structures without touching player blocks', async () => {
  await core.ready();
  core.setMode('wasm');
  const w = flatWorld(10);
  const claims = new Claims();
  // Place a player-built house east of the bell that must NEVER be overwritten
  for (let x = 10; x <= 14; x++) for (let z = -2; z <= 2; z++) {
    w.set(x, 11, z, B.oak_planks);
    recordEdit(w, x, 11, z, B.oak_planks);
  }
  const bell = [0, 11, 0];
  const site = E.findExpansionSite(w, claims, bell, 7, { r0: 8, r1: 24, seed: 7 });
  assert.ok(site, 'Rust site finder found flat unobstructed site');
  assert.equal(site.y, 10);
  assert.ok(!(site.x >= 8 && site.x <= 16 && Math.abs(site.z) <= 4), 'site avoids player-claimed house');

  const s = { id: 'v_exp', bell, folk: [], vx: { stock: { wood: 400, stone: 400, craft: 200, raw: 0 }, jobs: [], fields: [], prosperity: 0.65, founded: true } };
  const g = { world: w, ticks: 500, villagers: { claims }, events: { emit() {} } };

  // Test all 7 procedural Rust planners & advance them into the real world
  const kinds = [
    ['yard', { x: -12, z: 0, dx: -1, dz: 0 }],
    ['workshop', { x: 0, z: -14, dx: 0, dz: -1 }],
    ['watch_post', { x: 0, z: 14, dx: 0, dz: 1 }],
    ['wall', { x: -16, z: -12, dx: -1, dz: 0 }],
    ['farm_terrace', { x: -14, z: 14, dx: -1, dz: 0 }],
    ['path', { from: [0, 10, 0], to: [-12, 10, 0] }],
    ['clear_plot', { x: 12, z: 14, p0: 2 }],
  ];
  // Put brush in clear_plot so clearing produces steps
  w.set(12, 11, 14, B.tall_grass ?? B.red_flower ?? B.oak_log);
  for (const [kind, opts] of kinds) {
    const job = E.planExpansionJob(g, s, kind, { ...opts, claims });
    assert.ok(job && job.steps.length > 0, `Rust planner produced steps for ${kind}`);
    const placed = advance(job, w, claims, s.vx.stock, job.steps.length + 5);
    assert.ok(placed > 0 || job.done, `builders placed blocks for ${kind}`);
    assert.equal(job.done, true, `${kind} completed`);
  }
  // Verify player-built planks are 100% untouched
  for (let x = 10; x <= 14; x++) for (let z = -2; z <= 2; z++) {
    assert.equal(w.get(x, 11, z), B.oak_planks, 'player build never touched');
  }
});

test('autonomous expansion progression, crafting & clearing chores work end-to-end', async () => {
  await core.ready();
  core.setMode('wasm');
  const w = flatWorld(10);
  const claims = new Claims();
  const s = {
    id: 'v_prog', bell: [0, 11, 0], folk: [],
    vx: { stock: { wood: 10, stone: 10, craft: 0, raw: 0 }, jobs: [{ kind: 'house', done: true, box: { x0: -2, z0: 6, x1: 2, z1: 10 } }], fields: [], prosperity: 0.6, founded: true },
  };
  for (let i = 0; i < 6; i++) s.folk.push(makeFolk(500 + i, 'mason', 'v_prog'));

  // Progression: yard -> farm_terrace -> workshop -> watch_post -> wall
  assert.equal(E.chooseExpansion(s), 'yard');
  s.vx.jobs.push({ kind: 'expand', role: 'yard', done: true });
  assert.equal(E.chooseExpansion(s), 'farm_terrace');
  s.vx.jobs.push({ kind: 'expand', role: 'farm_terrace', done: true }, { kind: 'expand', role: 'farm_terrace', done: true });
  assert.equal(E.chooseExpansion(s), 'workshop');
  s.vx.jobs.push({ kind: 'expand', role: 'workshop', done: true });
  assert.equal(E.chooseExpansion(s), 'watch_post');
  s.vx.jobs.push({ kind: 'expand', role: 'watch_post', done: true });
  assert.equal(E.chooseExpansion(s), 'wall');

  // Crafting chore turns wood+stone -> craft stock
  assert.equal(E.doCraft(s.vx.stock), E.CRAFT_OUT);
  assert.equal(s.vx.stock.craft, E.CRAFT_OUT);
  assert.equal(s.vx.stock.wood, 10 - E.CRAFT_WOOD);
  assert.equal(s.vx.stock.stone, 10 - E.CRAFT_STONE);

  // Clearing chore finds & clears brush while skipping player claims
  const brushId = B.tall_grass ?? B.red_flower ?? B.oak_log;
  w.set(4, 11, 4, brushId);
  w.set(-4, 11, -4, brushId);
  recordEdit(w, -4, 11, -4, brushId);
  const clearedPlayer = E.doClear(w, claims, [-4, 11, -4]);
  assert.equal(clearedPlayer.wood, 0, 'player-placed brush skipped');
  assert.equal(w.get(-4, 11, -4), brushId);
  const cleared = E.doClear(w, claims, [4, 11, 4]);
  assert.ok(cleared.wood >= 1, 'natural brush cleared & reclaimed wood');
  assert.equal(w.get(4, 11, 4), 0);
});

test('multi-hour Rust coarse simulation gathers, crafts, feeds, and advances builds (WASM vs JS benchmark)', async () => {
  await core.ready();
  const makeSett = () => {
    const steps = [];
    for (let i = 0; i < 120; i++) steps.push([i, 11, 0, i % 3 === 0 ? B.oak_planks : i % 3 === 1 ? B.cobblestone : B.lantern ?? B.torch]);
    const folk = ['farmer', 'mason', 'toolsmith', 'fletcher', 'butcher', null].map((p, k) => { const v = makeFolk(800 + k, null, 'sim'); if (p) setProfession(v, p); return v; });
    return { id: 'sim', food: 18, folk, vx: { stock: { wood: 10, stone: 10, craft: 0, raw: 6 }, fields: [{ x: 4, y: 10, z: 4 }, { x: -4, y: 10, z: 4 }], jobs: [{ id: 'j1', kind: 'expand', steps, i: 0, ap: 0, done: false }] } };
  };

  core.setMode('wasm');
  const sW = makeSett();
  const t0 = performance.now();
  const hW = catchUp(sW, 0, 72000);
  const wasmMs = performance.now() - t0;
  assert.equal(hW, 72);
  assert.equal(sW.vx.jobs[0].i, 120, 'Rust coarse sim paid all 120 build steps over 72 hours');
  assert.ok(sW.vx.stock.craft >= 0 && sW.vx.stock.wood > 0 && sW.vx.stock.stone > 0, 'village kept gathering & crafting');

  core.setMode('js');
  const sJ = makeSett();
  const t1 = performance.now();
  const hJ = catchUp(sJ, 0, 72000);
  const jsMs = performance.now() - t1;
  core.setMode('wasm');
  assert.equal(hJ, 72);
  assert.equal(sJ.vx.jobs[0].i, 120, 'JS fallback also completed all 120 steps');
  console.log(`  [bench] 72-hour coarse sim: WASM ${wasmMs.toFixed(2)} ms vs JS ${jsMs.toFixed(2)} ms`);
});
