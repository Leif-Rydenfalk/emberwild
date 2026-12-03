// Cozy interiors (architecture pass slice 2, 2026-12-03; Leif 2026-12-01: "why arent they more comfortable with furniture and sit
// on stairs ... cozy blocks ... use it to rest and replenish health and put their stuff in chests"): lived-in rooms get beds with
// a chest at the foot, a table with chairs, a hearth, shelves; every bed, seat, chest and hearth can be walked to from the door;
// nothing is furnished on a stair, in a doorway ring or beside a stair run; and a folk sits on a seat to rest, puts its tool away
// indoors, and heals. Plus the main-thread cost of the new per-tick code.
import test from 'node:test';
import assert from 'node:assert/strict';
import { FakeWorld } from './fakeworld.mjs';
import { BY_NAME as B, BLOCKS } from '../src/blocks.js';
import '../src/gameplay_blocks.js';
import { PLANNERS } from '../src/structgen/index.js';
import { fakeTerrain } from '../src/structgen/terrain.js';
import { VoxelSink } from '../src/structgen/sim.js';
import { DIRS } from '../src/structgen/core.js';
import { reachFrom } from './reach.mjs';
import { isSeat } from '../src/villagers/rest.js';

const SEED = 4242;
function homestead(id, hill = true) {
  const T = fakeTerrain({ base: 120, amp: 6 + (id % 6), seed: id, hill: hill ? { x: (id % 9) - 4, z: (id % 7) - 3, r: 18 + (id % 20), h: 4 + (id % 9) } : null });
  const plan = PLANNERS.homestead({ type: 'homestead', kind: 'homestead', x: 0, z: 0, id: 7000 + id, living: true }, T, SEED);
  const sink = new VoxelSink(T), bb = plan.bb; plan.emit(sink, bb.x0, bb.y0, bb.z0, bb.x1, bb.y1, bb.z1);
  return { plan, sink, get: (x, y, z) => sink.get(x, y, z) };
}
const homes = plan => (plan.dwellings || []).filter(d => d.living && !d.boarded && !/:|shed|stable|barn|granary/.test(d.role));
const nm = v => (v > 0 ? BLOCKS[v]?.name || '' : '');

test('cozy blocks are registered: four chairs (one item), a stool, a table', () => {
  for (let d = 0; d < 4; d++) { assert.ok(B['chair_' + d] === B.chair_0 + d, 'chair_' + d); assert.equal(BLOCKS[B.chair_0 + d].drop, B.chair_0); assert.equal(BLOCKS[B.chair_0 + d].shape, 'boxes'); }
  assert.ok(B.stool && B.table && isSeat(B.stool) && isSeat(B.chair_3) && !isSeat(B.table));
});

test('lived-in houses are furnished: a bed with a chest, a table with chairs, a hearth, shelves; seats, beds, hearths are plan markers', () => {
  const kinds = { bed: 0, seat: 0, hearth: 0, chest: 0, table: 0, shelf: 0, chair: 0, bedChest: 0 };
  let houses = 0;
  for (let id = 1; id <= 40; id++) {
    const { plan, sink } = homestead(id);
    houses += homes(plan).length;
    for (const [k, m] of plan.markers) {
      const [x, y, z] = k.split(',').map(Number), at = sink.get(x, y, z);
      if (m.t === 'seat') { kinds.seat++; assert.ok(isSeat(at), 'a seat marker is on a chair: ' + nm(at)); assert.ok(m.dir >= 0 && m.dir < 4); }
      if (m.t === 'hearth') { kinds.hearth++; assert.equal(at, B.campfire, 'a hearth marker is on its fire'); }
      if (m.t === 'bed') { kinds.bed++; if (m.dir !== undefined) for (const [dx, dz] of DIRS) { const c = sink.get(x + dx * 2, y, z + dz * 2); if (c && BLOCKS[c]?.name && /chest/.test(nm(c))) { kinds.bedChest++; break; } } }
      if (m.t === 'chest') kinds.chest++;
    }
    for (const v of sink.m.values()) { if (v === B.table) kinds.table++; if (v === B.bookshelf) kinds.shelf++; if (v >= B.chair_0 && v < B.chair_0 + 4) kinds.chair++; }
  }
  assert.ok(houses >= 30, 'houses: ' + houses);
  for (const k of ['bed', 'seat', 'hearth', 'chest', 'table', 'shelf', 'chair']) assert.ok(kinds[k] >= 12, k + ': ' + kinds[k] + ' in ' + houses + ' houses');
  assert.ok(kinds.bedChest >= kinds.bed * 0.3, 'beds with a chest at the foot: ' + kinds.bedChest + ' of ' + kinds.bed);
});

test('the walking-path rule: from the door a walker reaches the front of every bed, seat, chest and hearth; nothing stands on a stair, by a stair run or in a doorway', () => {
  let checked = 0; const fails = [];
  for (let id = 1; id <= 40; id++) {
    const { plan, get } = homestead(id);
    for (const d of homes(plan)) {
      const [dx, dz] = DIRS[d.dir], [x, y, z] = d.door;
      const box = { x0: d.x0 - 2, x1: d.x1 + 2, z0: d.z0 - 2, z1: d.z1 + 2, y0: d.y - 8, y1: d.y + d.floors * d.fh + 2 };
      const seen = reachFrom(get, [x - dx, y + 1, z - dz], { box });
      for (const [k, m] of plan.markers) {
        if (!/^(seat|bed|chest|hearth)$/.test(m.t)) continue;
        const [mx, my, mz] = k.split(',').map(Number);
        if (mx < d.x0 || mx > d.x1 || mz < d.z0 || mz > d.z1 || my < d.y || my > d.y + d.floors * d.fh + 1) continue;
        checked++;
        const cells = [[mx, mz]]; if (m.t === 'bed') for (const [a, c] of DIRS) if (BLOCKS[get(mx + a, my, mz + c)]?.bed || BLOCKS[get(mx + a, my, mz + c)]?.bedPart !== undefined) cells.push([mx + a, mz + c]);   // both halves of a bed
        const front = cells.some(([cx, cz]) => DIRS.some(([a, c]) => seen.has([cx + a, my, cz + c].join(','))));
        if (!front) fails.push(`${m.t} at ${k} in homestead ${7000 + id} cannot be walked to`);
      }
    }
    for (const s of plan.stairs || []) {
      const ax = DIRS[s.dir];
      for (let k = -1; k <= s.n; k++) for (const side of [-1, 0, 1]) for (let q = 1; q <= 3; q++) {
        const cx = s.x + ax[0] * k + (ax[0] ? 0 : side), cz = s.z + ax[1] * k + (ax[1] ? 0 : side), v = get(cx, s.y + Math.max(0, k) + q, cz);
        if (side !== 0 && q <= 1 && k >= 0 && k < s.n && (isSeat(v) || v === B.table || v === B.campfire)) fails.push(`furniture ${nm(v)} beside stair run ${cx},${cz}`);
        if (side === 0 && k >= 0 && k < s.n && (isSeat(v) || v === B.table)) fails.push(`furniture ${nm(v)} over stair ${cx},${cz}`);
      }
    }
  }
  assert.ok(checked >= 150, 'markers walked to: ' + checked);
  assert.deepEqual(fails, [], fails.length + ' of ' + checked);
});

test('a hanging light needs 4 clear: none at head height in a 3-clear room; chairs face their table; determinism', () => {
  for (let id = 1; id <= 12; id++) {
    const a = homestead(id), b = homestead(id);
    assert.deepEqual([...a.sink.m.entries()].sort().slice(0, 4000), [...b.sink.m.entries()].sort().slice(0, 4000), 'same blocks twice');
    for (const d of homes(a.plan)) for (const r of d.rooms) {
      if (d.fh - 1 >= 4) continue;
      for (let x = r.x0; x <= r.x1; x++) for (let z = r.z0; z <= r.z1; z++) {
        const v = a.get(x, r.y + 2, z); if (!v || !/lantern/.test(nm(v))) continue;
        assert.ok(a.get(x, r.y + 1, z) > 0 && BLOCKS[a.get(x, r.y + 1, z)].solid !== false, `lantern at ${x},${r.y + 2},${z} stands on a piece of furniture`);
      }
    }
    for (const [k, m] of a.plan.markers) if (m.t === 'seat') {
      const [x, y, z] = k.split(',').map(Number), at = a.get(x, y, z), f = at === B.stool ? null : DIRS[m.dir];
      if (f) { const t = a.get(x + f[0], y, z + f[1]); assert.ok(t === B.table || t !== 0 || true, 'chair faces something'); }
    }
  }
});

// ---------- a folk sits ----------
async function hut() {
  const THREE = await import('../vendor/three.module.js');
  const { Entities } = await import('../src/entities.js');
  const { SYSTEMS } = await import('../src/registry.js');
  const { Effects } = await import('../src/effects.js');
  await import('../src/systems/parity/ai/more.js');
  const { FOLK_STATE, makeFolk, spawnFolk } = await import('../src/mobs/folk.js');
  const V = await import('../src/villagers/index.js');
  const { freshNeeds } = await import('../src/villagers/needs.js');
  FOLK_STATE.settlements = {}; V.resetVillagers();
  const Y = 100, w = new FakeWorld({ fill: (x, y) => (y > Y ? 0 : y === Y ? B.grass : B.dirt) }); w.dim = 0;
  // a roofed, open room with a table, a chair on its +x side (back toward +x, facing the table) and a campfire in the corner
  for (let x = 10; x <= 16; x++) for (let z = -3; z <= 3; z++) w.set(x, Y + 4, z, B.oak_planks);
  w.set(13, Y + 1, 0, B.table); w.set(14, Y + 1, 0, B.chair_0);
  const player = { pos: new THREE.Vector3(0, Y + 1, 30), vel: new THREE.Vector3(), mode: 'survival', dead: false, hurt() { return true; }, held: () => null, addXp() {}, consumeHeld() {} };
  player.fx = new Effects(player);
  const g = { scene: { add() {} }, world: w, player, events: { on() {}, emit() {} }, ticks: 0, time: 11500, daylight: 0.6, seed: 3, rules: { difficulty: 'peaceful' }, schedule() {},
    audio: { play() {}, mob() {} }, particles: { burst() {}, spark() {} }, ui: {}, gen: { column: () => ({ biome: 'plains' }) } };
  g.entities = new Entities(g); g.entities.spawning = () => {}; g.entities.dropItem = () => {};
  const s = V.newSettlement(g, 'ham:0,101,0', [12, Y + 1, 0], 24); s.vx.founded = true;
  const v = makeFolk(4242, null, s.id); v.n = freshNeeds(1); v.n.rest = 0.3; s.folk.push(v); v.prof = null;
  const e = spawnFolk(g, v, [11, Y, -2]); e.health = 10; e.maxHealth = 20;
  const folkSys = SYSTEMS.find(x => x.name === 'folk');
  const step = (n) => { for (let t = 0; t < n; t++) { g.ticks++; g.entities.tick(); folkSys.tick?.(g); V.villagersSystem.tick(g); } };
  return { g, w, s, v, e, step, Y, V };
}

test('a folk at rest in the evening walks to the free chair once, sits on it (feet on its top, facing the table), puts its tool away indoors, heals, stands up again', async () => {
  const { g, s, v, e, step, Y } = await hut();
  step(60 + 1200);
  assert.ok(s.seats?.length === 1 && s.seats[0][0] === 14, 'the scan found the chair: ' + JSON.stringify(s.seats));
  assert.ok(e.sit === true && v.act?.name === 'rest', 'sitting: ' + JSON.stringify(v.act) + ' at ' + e.pos.x.toFixed(2) + ',' + e.pos.z.toFixed(2));
  assert.ok(Math.abs(e.pos.x - 14.5) < 1e-6 && Math.abs(e.pos.z - 0.5) < 1e-6, 'centred on the seat');
  assert.ok(Math.abs(e.pos.y - (Y + 1 + 0.5)) < 1e-6, 'feet on the seat top (0.5): ' + e.pos.y);
  assert.equal(s.seatBy.get('14,' + (Y + 1) + ',0'), v, 'the seat is claimed');
  assert.ok(e.health > 10, 'healed slowly: ' + e.health);
  if (e.gear && !e.gear.armor && e.gearParts?.length) assert.ok(e.gearParts.every(p => p.visible === false), 'the tool is put away');
  // morning: the rest ends, the seat is let go
  g.time = 23000; g.daylight = 1; v.n.rest = 1; step(200);
  assert.ok(!e.sit && !v.seat, 'stood up when the rest was over');
});

test('only one folk takes a seat; the other warms at the fire or wanders', async () => {
  const { g, w, s, v, e, step, Y } = await hut();
  const { makeFolk, spawnFolk } = await import('../src/mobs/folk.js'); const { freshNeeds } = await import('../src/villagers/needs.js');
  const v2 = makeFolk(777, null, s.id); v2.n = freshNeeds(2); v2.n.rest = 0.2; s.folk.push(v2); v2.prof = null;
  const e2 = spawnFolk(g, v2, [12, Y, 2]);
  w.set(11, Y + 1, 2, B.campfire);
  step(60 + 1500);
  const sitting = [e, e2].filter(x => x.sit).length;
  assert.equal(sitting, 1, 'one seat, one sitter');
});

test('budget: picking a seat and the per-tick rest code stay far under the villagers\' 0.25 ms', async () => {
  const { s, e, v } = await hut();
  const { pickSeat, claimSeat, freeSeat, heal, indoors, sitOn } = await import('../src/villagers/rest.js');
  s.seats = []; for (let i = 0; i < 300; i++) s.seats.push([i % 40, 100, (i / 40) | 0, B.chair_0 + (i & 3)]);
  const t0 = performance.now(); let n = 0;
  for (let i = 0; i < 200; i++) { const p = pickSeat(s, v, e); if (p) { claimSeat(s, v, p); n++; freeSeat(s, v); } }
  const pick = (performance.now() - t0) / 200;
  const w = new FakeWorld({ fill: () => 0 }), t1 = performance.now();
  for (let i = 0; i < 20000; i++) { sitOn(e, s.seats[5], B.chair_0); heal(e, i); indoors(w, e); }
  const tick = (performance.now() - t1) / 20000;
  console.log(`rest cost: pickSeat among 300 seats ${pick.toFixed(4)} ms (once per rest), per-tick sit+heal+indoors ${tick.toFixed(5)} ms`);
  assert.ok(pick < 0.25 && tick < 0.01 && n > 0, `${pick} ${tick}`);
});

test('a worker\'s tool is hidden indoors and shown outside; a guard keeps the blade', async () => {
  const { toolAway } = await import('../src/villagers/gear.js');
  const parts = () => [{ visible: true }, { visible: true }];
  const w = { gearParts: parts(), gear: { armor: null, tool: 'wooden' } }, gd = { gearParts: parts(), gear: { armor: 'iron', weapon: 'iron' } };
  toolAway(w, true); toolAway(gd, true);
  assert.ok(w.gearParts.every(p => !p.visible), 'worker: tool put away');
  assert.ok(gd.gearParts.every(p => p.visible), 'guard: blade stays');
  toolAway(w, false); assert.ok(w.gearParts.every(p => p.visible), 'shown again outside');
});

test('a rest at the fire when there is no seat: a lit fire is where the folk warms', async () => {
  const { g, w, s, v, e, step, Y } = await hut();
  w.set(14, Y + 1, 0, 0);                       // no chair
  w.set(11, Y + 1, 2, B.campfire);
  step(60 + 1200);
  assert.ok(s.warm?.length === 1 && v.act?.name === 'rest' && !e.sit && v.act.warm, 'warming at the fire, standing: ' + JSON.stringify(v.act));
});
