// Torn map quarters, joining at the cartography table, tavern rumours that become marks (src/realm/maps.js).
// node --test test/realm-maps.test.mjs
import './dom-stub.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import '../src/gameplay_blocks.js';
import { BY_NAME as B } from '../src/blocks.js';
import { SYSTEMS, HOOKS } from '../src/registry.js';
import * as N from '../src/systems/parity/navigate.js';
import * as M from '../src/realm/maps.js';
import { R } from '../src/realm/state.js';
import { FLAG } from '../src/realm/model.js';
import { createWorld } from '../src/realm/world.js';

const vec = (x, y, z) => ({ x, y, z });
// a fake generator: one fallen castle per 640-cell on a few cells, so places exist; seeded
const fakeSt = () => ({ _cell(type, gx, gz) { if (type !== 'landmark') return null; const h = (gx * 31 + gz * 17) & 7; return h < 5 ? { x: gx * 640 + 300, z: gz * 640 + 300, kind: h < 3 ? 'castle' : 'manor', state: 'fallen' } : { x: gx * 640 + 300, z: gz * 640 + 300, kind: 'village', size: 'village' }; } });
function game(o = {}) {
  const g = {
    seed: 5, ticks: 1000, time: 6000, world: { dim: 0 }, gen: { seed: 5, st: fakeSt() }, folk: { state: { settlements: {} } },
    audio: { play() {} }, ui: { refresh() {} }, particles: { n: 0, burst() { this.n++; } },
    entities: { list: [], dropped: [], dropItem(id, n, x, y, z, e) { this.dropped.push({ id, n, ...e }); } },
    player: { pos: vec(0, 65, 0), inv: new Array(36).fill(null), sel: 0, held() { return this.inv[this.sel]; }, give(id, n, extra) { const i = this.inv.findIndex(s => !s); if (i < 0) return n; this.inv[i] = { id, n, ...extra }; return 0; }, mode: 'survival' },
    ...o,
  };
  return g;
}
const sysOf = () => SYSTEMS.find(s => s.name === 'realm_maps');
const chestsIn = (g, x0, z0, n) => { const out = []; for (let i = 0; i < n; i++) { const x = x0 + (i * 37) % 1900, z = z0 + (i * 53) % 1900, y = 20 + i % 30; const t = M.quarterAtChest(g, x, y, z); if (t) out.push({ x, y, z, ...t }); } return out; };

test('the torn map is one item kind and its loot hook is registered', () => {
  assert.ok(B.torn_map >= 34010 && B.torn_map <= 34019);
  assert.ok(HOOKS.loot.includes(M.lootHook));
  assert.ok(N.CARTO_OPS.length >= 1);
});

test('quarters: deterministic, rare, one place per region, spread over all four quarters', () => {
  const g = game(), a = chestsIn(g, 0, 0, 20000), b = chestsIn(game(), 0, 0, 20000);
  assert.deepEqual(a.map(t => [t.x, t.y, t.z, t.q, t.place.p]), b.map(t => [t.x, t.y, t.z, t.q, t.place.p]));
  assert.ok(a.length > 100 && a.length < 1600, 'rare: ' + a.length + ' of 20000');
  const places = new Set(a.map(t => t.place.p)); assert.equal(places.size, 1, 'all in the 1920 region share one place');
  assert.deepEqual([...new Set(a.map(t => t.q))].sort(), [1, 2, 4, 8]);
  assert.notEqual(new Set(a.slice(0, 40).map(t => t.x)).size, 1);
  // the place is resolved late (no landmark reads in the loot hook when its region is cold): resolvePlace finds it
  const t = a[0], pl = M.resolvePlace(g, t.place); assert.ok(Number.isFinite(pl.x) && Math.hypot(pl.x - t.x, pl.z - t.z) < 2700, 'the place lies within reach');
});

test('the loot hook puts a quarter in a free slot', () => {
  const g = game(); const t = chestsIn(g, 0, 0, 20000)[0];
  const be = { items: new Array(27).fill(null) }; M.lootHook(g, be, t.x, t.y, t.z);
  const st = be.items.find(Boolean); assert.ok(st); const qq = M.quarterOf(st); assert.equal(qq.q, t.q); assert.equal(qq.place.p, t.place.p); assert.equal(st.id, B.torn_map);
  const full = { items: new Array(27).fill({ id: 1, n: 1 }) }; M.lootHook(g, full, t.x, t.y, t.z); assert.ok(full.items.every(s => s.id === 1));
});

test('joining: same place only, halves, whole -> a drawn chart with an X', () => {
  const g = game(), pl = { p: 'L0,0', x: 400, z: 500, kind: 'castle' }, other = { p: 'L9,9', x: 9000, z: 9000, kind: 'manor' };
  const q = (p, k) => M.makeQuarter(p, k);
  assert.equal(N.cartography(g, q(pl, 1), q(other, 2)), null, 'different places do not join');
  assert.equal(N.cartography(g, q(pl, 1), q(pl, 1)), null, 'the same quarter twice does not');
  const h1 = N.cartography(g, q(pl, 1), q(pl, 2)); assert.equal(h1.op, 'join'); assert.equal(M.quarterOf(h1.out[0]).q, 3);
  const h2 = N.cartography(g, q(pl, 4), q(pl, 8)); assert.equal(M.quarterOf(h2.out[0]).q, 12);
  const three = N.cartography(g, h1.out[0], q(pl, 4)); assert.equal(M.quarterOf(three.out[0]).q, 7);
  assert.equal(N.cartography(g, h1.out[0], q(pl, 2)), null, 'overlap');
  const whole = N.cartography(g, h1.out[0], h2.out[0]); const c = whole.out[0];
  assert.equal(c.id, B.drawn_chart); const m = N.MAPS[c.map];
  assert.deepEqual(m.marks, [{ x: 400, z: 500, c: 'x' }]); assert.equal(m.sketch, 0); assert.equal(m.x0, 272);
  assert.equal(N.cartography(g, h2.out[0], h1.out[0]).out[0].map, c.map, 'either slot order, the same chart');
  const four = N.cartography(g, N.cartography(g, q(pl, 1), q(pl, 8)).out[0], N.cartography(g, q(pl, 4), q(pl, 2)).out[0]); assert.equal(four.out[0].map, c.map);
  assert.equal(N.cartography(g, q(pl, 1), { id: B.paper, n: 1 }), null, 'a torn map is not a chart');
});

test('the classic cartography operations are unchanged', () => {
  const g = game(); const id = N.newMap(g, 10, 10, 0), st = { id: B.drawn_chart, n: 1, map: id };
  assert.equal(N.MAPS[N.cartography(g, st, { id: B.paper, n: 1 }).out[0].map].scale, 1);
  assert.equal(N.cartography(g, st, { id: B.chart, n: 1 }).out[0].n, 2);
  assert.ok(N.MAPS[N.cartography(g, st, { id: B.glass_pane, n: 1 }).out[0].map].locked);
  assert.equal(N.cartography(g, st, { id: B.stick ?? 1, n: 1 }), null);
  assert.equal(N.cartography(g, null, null), null);
});

// ---- rumours: a fake model with a host, a caravan, a ruin and a seat
function world(g) {
  const S = { n: 2, alive: [1, 1], flags: [0, FLAG.ruined], x: [100, 600], z: [100, 100] };
  const W = {
    S, G: { near: () => [0, 1] }, lords: [{ id: 0, seat: { x: -2000, z: 0 }, risen: 5, fallen: false, banished: false }],
    A: { n: 1, alive: [1], owner: [0], x: [900], z: [0], count: [30] },
    C: { n: 1, alive: [1], id: [7], at: () => ({ x: 300, z: -300 }) }, beacons: [],
  };
  R.W = W; return W;
}
const tavernTown = (g, x = 0, z = 0) => { g.folk.state.settlements.t = { id: 't', kind: 'town', size: 'town', bell: [x, 64, z], town: { buildings: [{ role: 'tavern', box: { x0: x - 4, z0: z - 4, x1: x + 4, z1: z + 4, y0: 64 } }, { role: 'house', box: { x0: 40, z0: 40, x1: 46, z1: 46, y0: 64 } }] } }; };
const folk = (g, n = 2) => { g.entities.list = []; for (let i = 0; i < n; i++) g.entities.list.push({ folk: { alive: true }, pos: vec(1 + i, 65, 1), h: 1.8 }); };
const run = (g, secs) => { const n0 = M.rumourState.told.size; for (let i = 0; i < secs; i++) { g.ticks += 20; sysOf().tick(g); } return M.rumourState.told.size > n0; };

function resetRumours() { sysOf().load(null); }

test('a rumour becomes a mark on a drawn chart that covers the spot', () => {
  resetRumours(); const g = game(); world(g); tavernTown(g); folk(g, 2);
  const id = N.newMap(g, 0, 0, 2); N.MAPS[id].x0 = -200; N.MAPS[id].z0 = -400;   // spans x -200..312, z -400..112: the caravan at (300,-300), not the host
  g.player.inv[0] = { id: B.drawn_chart, n: 1, map: id };
  assert.equal(run(g, 5), false, 'not before the dwell');
  assert.ok(run(g, 12), 'told within 17 s');
  const m = N.MAPS[id]; assert.equal(m.marks.length, 1); assert.equal(m.marks[0].c, 'yellow', 'the caravan (300,-300) lies on the chart');
});
test('a rumour covered by the chart is marked with its banner colour', () => {
  resetRumours(); const g = game(); const W = world(g); tavernTown(g); folk(g, 3);
  W.A.x[0] = 5000; W.C.alive[0] = 0; W.lords[0].risen = -1;   // only the ruin (600, 100) remains within reach
  const id = N.newMap(g, 0, 0, 3); N.MAPS[id].x0 = -100; N.MAPS[id].z0 = -100;   // 1024 wide: covers the ruin at 600
  g.player.inv[0] = { id: B.drawn_chart, n: 1, map: id };
  assert.ok(run(g, 20)); const m = N.MAPS[id]; assert.deepEqual(m.marks, [{ x: 600, z: 100, c: 'white' }]);
  assert.ok(g.particles.n >= 3, 'folk lean together (particles)');
  assert.ok(g.entities.list.every(e => Number.isFinite(e.yaw)));
});
test('a blank chart becomes a sketched drawn chart centred on the rumour; once per subject; per-town cooldown', () => {
  resetRumours(); const g = game(); const W = world(g); tavernTown(g); folk(g, 2);
  g.player.inv[0] = { id: B.chart, n: 2 };
  assert.ok(run(g, 20));
  assert.equal(g.player.inv[0].n, 1, 'one blank chart is used'); const dc = g.player.inv[1]; assert.equal(dc.id, B.drawn_chart);
  const m = N.MAPS[dc.map]; assert.equal(m.marks.length, 1); assert.equal(m.sketch, 0);
  assert.equal(m.marks[0].c, 'yellow', 'the nearest subject first (the caravan, 424 away)');
  assert.equal(m.x0 + 128, m.marks[0].x);
  // cooldown: the same town tells nothing more at once, then again after the cooldown with another subject
  g.player.inv[0] = { id: B.drawn_chart, n: 1, map: dc.map }; m.x0 = -1000; m.z0 = -1000; m.scale = 4;   // 2048 wide: the caravan, ruin and host, not the seat at -2000
  assert.equal(run(g, 20), false, 'cooldown');
  g.ticks += M.RUMOUR.cooldown;
  assert.ok(run(g, 20)); assert.equal(m.marks.length, 2); assert.notDeepEqual(m.marks[1], m.marks[0]);
  let more = 0; for (let i = 0; i < 6; i++) { g.ticks += M.RUMOUR.cooldown; if (run(g, 20)) more++; }
  assert.equal(more, 1, 'the host is left; the seat is off the chart'); assert.equal(m.marks.length, 3);
  assert.equal(new Set(m.marks.map(k => k.c + k.x + k.z)).size, m.marks.length, 'no subject twice');
});
test('no rumour without two villagers, without a chart, or outside a tavern', () => {
  resetRumours(); const g = game(); world(g); tavernTown(g); folk(g, 1);
  g.player.inv[0] = { id: B.chart, n: 1 }; assert.equal(run(g, 30), false, 'one villager');
  folk(g, 2); g.player.inv[0] = { id: B.paper, n: 1 }; assert.equal(run(g, 30), false, 'no chart');
  g.player.inv[0] = { id: B.chart, n: 1 }; g.player.pos = vec(300, 65, 0); assert.equal(run(g, 30), false, 'far from the town');
  g.player.pos = vec(20, 65, 20); assert.equal(run(g, 30), false, 'in town by day but not in the tavern');
  g.time = 14000; g.player.pos = vec(20, 65, 20); folk(g, 2); g.entities.list.forEach(e => { e.pos.x = 21; e.pos.z = 21; });
  assert.ok(run(g, 20), 'a town in the evening does as well');
});
test('save and load: told subjects, cooldowns and a place chart survive', () => {
  resetRumours(); const g = game(); world(g); tavernTown(g); folk(g, 2);
  g.player.inv[0] = { id: B.chart, n: 1 }; run(g, 20);
  const pl = { p: 'L1,1', x: 3000, z: 3000, kind: 'ruin' }, whole = M.joinTears(g, M.makeQuarter(pl, 3), M.makeQuarter(pl, 12)).out[0];
  const saved = JSON.parse(JSON.stringify(sysOf().save())); assert.ok(saved.told.length === 1 && saved.cd.length === 1 && saved.maps.length >= 1);
  resetRumours(); assert.equal(M.rumourState.told.size, 0);
  sysOf().load(saved); assert.equal(M.rumourState.told.size, 1); assert.equal(M.rumourState.cd.size, 1);
  assert.equal(M.joinTears(g, M.makeQuarter(pl, 3), M.makeQuarter(pl, 12)).out[0].map, whole.map, 'the place keeps its one chart');
});
test('the real world model has the fields the rumours read', () => {
  const W = createWorld(11, { spawn: { x: 0, z: 0 } }); const g = game();
  for (const k of ['n', 'alive', 'x', 'z', 'owner']) assert.ok(k in W.A, 'A.' + k);
  assert.equal(typeof W.C.at, 'function'); assert.ok(W.S.flags && W.G.near && Array.isArray(W.lords));
  R.W = W; resetRumours(); g.player.inv[0] = { id: B.chart, n: 1 }; assert.doesNotThrow(() => M.rumoursNear(g));
  R.W = null;
});
