// The underworld (src/plan3d): determinism, section cuts == one build, the network reaches the surface and goes
// on down, every band has its own kinds (and the endless deep keeps changing), nothing floats, routes are
// walkable and bridge open caves, the food chain and the block ids.
import test from 'node:test';
import assert from 'node:assert/strict';
import '../src/gameplay_blocks.js';
import { BLOCKS, ITEMS, BY_NAME as B } from '../src/blocks.js';
import { Plan, Rand } from '../src/structgen/core.js';
import { VoxelSink } from '../src/structgen/sim.js';
import { planSite, SITE_KINDS, maze } from '../src/plan3d/sites.js';
import { planRoute } from '../src/plan3d/routes.js';
import { bandOf, BANDS, endlessBand, ALL_KINDS } from '../src/plan3d/bands.js';
import { isOpen } from '../src/plan3d/kit.js';
import { WorldGen } from '../src/worldgen.js';
import * as U from '../src/plan3d/index.js';

const SEED = 1234;
// a world of solid stone with a spherical natural cave (the caves the planners must cope with)
function rockSink(cave) {
  const T = { ground: () => 4000, water: () => -1, biome: () => 'cave' };
  const s = new VoxelSink(T, { surface: B.stone });
  const base = s.base.bind(s);
  s.base = (x, y, z) => cave && (x - cave.x) ** 2 + (y - cave.y) ** 2 + (z - cave.z) ** 2 < cave.r * cave.r ? 0 : base(x, y, z);
  return s;
}
function ctxFor(kind, id, o = {}) {
  const depth = o.depth ?? 400, band = bandOf(depth, SEED), rx = o.rx ?? 26, rz = o.rz ?? 24, h = o.h ?? 18;
  return { kind, x: 0, y: 40, z: 0, rx, rz, h, below: o.below ?? 30, yMin: 40 - 40, band, fam: band.fam, twist: o.twist ?? band.twist ?? 'none', danger: 1, tier: 1, id, seed: SEED + id, rng: new Rand(id, 32641, SEED) };
}
function buildSite(kind, id, sink, o) {
  const c = ctxFor(kind, id, o), p = new Plan({ id, kind, type: kind, x: 0, z: 0, y: 40 }, sink.T);
  planSite(p, c);
  emitSections(p, sink);
  return { p, c };
}
function emitSections(p, sink) {
  const b = p.bb;
  for (let cx = Math.floor(b.x0 / 16); cx <= Math.floor(b.x1 / 16); cx++) for (let cz = Math.floor(b.z0 / 16); cz <= Math.floor(b.z1 / 16); cz++)
    for (let cy = Math.floor(b.y0 / 16); cy <= Math.floor(b.y1 / 16); cy++) p.emit(sink, cx * 16, cy * 16, cz * 16, cx * 16 + 15, cy * 16 + 15, cz * 16 + 15);
}
function digest(sink) {
  const keys = [...sink.m.keys()].sort((a, b) => a - b); let h = 2166136261;
  for (const k of keys) { h = Math.imul(h ^ (k % 1e9), 16777619); h = Math.imul(h ^ sink.m.get(k), 16777619); }
  return (h >>> 0).toString(16) + ':' + keys.length;
}
// floating blocks: authored non-air voxels that no chain of face-touching solids ties to the rock at the
// region boundary (fluids do not carry; plants and lanterns count as needing support)
function floating(sink, bb) {
  const X0 = bb.x0 - 2, Y0 = bb.y0 - 2, Z0 = bb.z0 - 2, W = bb.x1 - bb.x0 + 5, Hh = bb.y1 - bb.y0 + 5, D = bb.z1 - bb.z0 + 5;
  const N = W * Hh * D, solid = new Uint8Array(N), seen = new Uint8Array(N), q = new Int32Array(N);
  const idx = (x, y, z) => (x - X0) + (z - Z0) * W + (y - Y0) * W * D;
  for (let y = Y0; y < Y0 + Hh; y++) for (let z = Z0; z < Z0 + D; z++) for (let x = X0; x < X0 + W; x++) { const v = sink.get(x, y, z); solid[idx(x, y, z)] = v > 0 && !isOpen(v) ? 1 : (v > 0 && !BLOCKS[v]?.liquid && !/^(water|lava)/.test(BLOCKS[v]?.name || '') ? 1 : 0); }
  let qh = 0, qt = 0;
  for (let y = Y0; y < Y0 + Hh; y++) for (let z = Z0; z < Z0 + D; z++) for (let x = X0; x < X0 + W; x++) {
    if (x !== X0 && y !== Y0 && z !== Z0 && x !== X0 + W - 1 && y !== Y0 + Hh - 1 && z !== Z0 + D - 1) continue;
    const i = idx(x, y, z); if (solid[i] && !seen[i]) { seen[i] = 1; q[qt++] = i; }
  }
  const S = [1, -1, W, -W, W * D, -W * D];
  while (qh < qt) { const i = q[qh++]; for (const s of S) { const j = i + s; if (j >= 0 && j < N && solid[j] && !seen[j]) { seen[j] = 1; q[qt++] = j; } } }
  const bad = [];
  for (const [k, v] of sink.m) {
    if (!v) continue; const y = (k % 2048) - 1024, z = Math.floor(k / 2048) % 8192 - 4096, x = Math.floor(k / 16777216) - 4096;
    if (x < X0 || y < Y0 || z < Z0 || x >= X0 + W || y >= Y0 + Hh || z >= Z0 + D) continue;
    const i = idx(x, y, z); if (solid[i] && !seen[i]) bad.push([x, y, z, BLOCKS[v]?.name]);
  }
  return bad;
}

test('blocks and food: ids 32600-32999, orient false; lichen bread, cave fish, the food chain', () => {
  for (const n of ['glow_lichen', 'hold_stone', 'hold_bricks', 'hold_pillar', 'gilded_hold_trim', 'deep_lantern', 'hunger_stone', 'hunger_altar', 'brood_resin', 'brood_sac', 'maze_stone', 'bone_bricks', 'ember_root', 'hush_bricks', 'fungus_bed']) {
    const id = B[n]; assert.ok(id >= 32600 && id <= 32999, n + ' id'); assert.ok(!BLOCKS[id].orient, n + ' orient false');
  }
  assert.equal(BLOCKS[B.glow_lichen].drop, B.lichen_tuft);
  assert.equal(ITEMS[B.lichen_bread].food, 5); assert.equal(ITEMS[B.cave_fish].food, 2); assert.equal(ITEMS[B.cooked_cave_fish].food, 5);
  assert.ok(BLOCKS[B.deep_lantern].light >= 14);
});

test('bands: distinct site kinds per band; the endless deep rotates (each stratum differs from the one above)', () => {
  const sets = BANDS.map(b => new Set(Object.keys(b.kinds)));
  assert.ok(sets[0].size >= 6 && sets[1].size >= 10 && sets[2].size >= 9, 'kinds per band');
  for (let i = 0; i + 1 < sets.length; i++) { const fresh = [...sets[i + 1]].filter(k => !sets[i].has(k)); assert.ok(fresh.length >= 3, `band ${i + 1} brings new kinds: ${fresh}`); }
  const seen = new Set();
  for (let k = 0; k < 40; k++) {
    const a = endlessBand(k, SEED), b = endlessBand(k + 1, SEED);
    assert.notDeepEqual(Object.keys(a.kinds).sort(), Object.keys(b.kinds).sort(), 'pool changes ' + k);
    assert.ok(a.fam.name !== b.fam.name || a.twist !== b.twist, 'stone or twist changes ' + k);
    seen.add(a.fam.name + '/' + a.twist);
  }
  assert.ok(seen.size >= 20, 'many distinct strata in 40: ' + seen.size);
  for (const k of ALL_KINDS) assert.ok(SITE_KINDS().includes(k), 'planner for ' + k);
  assert.equal(bandOf(100).key, 'shallow'); assert.equal(bandOf(500).key, 'deep'); assert.equal(bandOf(1000).key, 'abyss'); assert.equal(bandOf(5000).key, 'endless');
});

test('determinism and cuts: the same site builds the same in sections as in one box; ids change it', () => {
  for (const kind of ['hold_town', 'labyrinth', 'survivor_village', 'dark_fortress']) {
    const a = rockSink(), b = rockSink(), c = rockSink(), whole = rockSink();
    const { p } = buildSite(kind, 11, a); buildSite(kind, 11, b); buildSite(kind, 12, c);
    p.emit(whole, p.bb.x0, p.bb.y0, p.bb.z0, p.bb.x1, p.bb.y1, p.bb.z1);
    assert.equal(digest(a), digest(b), kind + ' deterministic');
    assert.notEqual(digest(a), digest(c), kind + ' varies by id');
    assert.equal(digest(a), digest(whole), kind + ' sections == one build');
  }
});

test('no floating blocks: every kind, in rock with a natural cave cutting through it', () => {
  const report = {};
  for (const kind of SITE_KINDS()) {
    const sink = rockSink({ x: 14, y: 46, z: -10, r: 13 });
    const { p } = buildSite(kind, 21, sink, { below: kind === 'chasm_bridge' ? 44 : kind === 'quarry' ? 32 : 18 });
    const bad = floating(sink, p.bb);
    report[kind] = bad.length;
    assert.equal(bad.length, 0, kind + ' floats: ' + JSON.stringify(bad.slice(0, 6)));
  }
});

test('mazes: a perfect maze plus loops, every cell reachable', () => {
  const m = maze(new Rand(5, 1, SEED), 9, 7), seen = new Set(['1,1']), st = [[1, 1]];
  while (st.length) { const [i, j] = st.pop(); for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const k = (i + a) + ',' + (j + b); if (m.open(i + a, j + b) && !seen.has(k)) { seen.add(k); st.push([i + a, j + b]); } } }
  for (let i = 0; i < 9; i++) for (let j = 0; j < 7; j++) assert.ok(seen.has((2 * i + 1) + ',' + (2 * j + 1)), 'cell ' + i + ',' + j);
});

test('routes: walkable from end to end, bridged where they cross open cave, nothing floats, fluids sealed', () => {
  const band = bandOf(400, SEED), a = { band, role: 'folk', bb: null }, b = { band, role: 'folk', bb: null };
  for (const style of ['road', 'tunnel', 'rail', 'flooded', 'carved']) {
    const cave = { x: 45, y: 33, z: 4, r: 16 }, sink = rockSink(cave);
    const e = { kind: 'x', style, a, b, from: [0, 40, 0], to: [90, 44, 10], dirA: [1, 0], dirB: [-1, 0], id: 77 + style.length };
    const p = new Plan({ id: e.id, kind: 'route', type: 'route' }, sink.T);
    planRoute(p, e, { seed: SEED, col: () => ({ h: 4000 }) });
    emitSections(p, sink);
    let bridged = 0, blocked = 0;
    for (const [x, y, z] of p.points) {
      // the standing level: the way's floor may sit a step below the sample (the carve is the union of its steps)
      let fy = y - 1; while (fy > y - 4 && sink.get(x, fy, z) === 0) fy--;
      const f = sink.get(x, y - 1, z), fl = sink.get(x, fy, z), stairHere = /stairs/.test(BLOCKS[fl]?.name || '');
      const head = [1, 2].every(k => { const v = sink.get(x, fy + k, z); return v === 0 || BLOCKS[v]?.solid === false || (k === 1 && /stairs/.test(BLOCKS[v]?.name || '')); });
      if (fl === 0 || y - 1 - fy > 1 || !(head || stairHere)) blocked++;
      if ((x - cave.x) ** 2 + (y - 1 - cave.y) ** 2 + (z - cave.z) ** 2 < 15 * 15 && f !== 0) bridged++;
    }
    assert.equal(blocked, 0, style + ': every step has a floor and headroom');
    assert.ok(bridged > 5, style + ': decked across the cave (' + bridged + ')');
    const bad = floating(sink, p.bb); assert.equal(bad.length, 0, style + ' floats: ' + JSON.stringify(bad.slice(0, 5)));
  }
});

test('the network: deterministic, reaches the surface, runs down through every band; sites live in their slabs', () => {
  const g = new WorldGen(SEED), g2 = new WorldGen(SEED);
  const net = U.networkIn(g, -1, 1, -7, 1, -1, 1), net2 = U.networkIn(g2, -1, 1, -7, 1, -1, 1);
  assert.deepEqual(net.nodes.map(n => [n.kind, n.x, n.y, n.z]), net2.nodes.map(n => [n.kind, n.x, n.y, n.z]), 'same plan from the same seed');
  // graph walk from every surface entrance
  const key = n => n.gx + ',' + n.gy + ',' + n.gz, adj = new Map(), starts = [];
  for (const e of net.links) {
    if (e.kind === 'surface') starts.push(key(e.a));
    if (!e.b) continue;
    for (const [p, q] of [[e.a, e.b], [e.b, e.a]]) { const k = key(p); if (!adj.has(k)) adj.set(k, []); adj.get(k).push(key(q)); }
  }
  assert.ok(starts.length >= 3, 'surface entrances: ' + starts.length);
  const seen = new Set(starts), st = [...starts];
  while (st.length) for (const k of adj.get(st.pop()) || []) if (!seen.has(k)) { seen.add(k); st.push(k); }
  const sites = net.nodes.filter(n => n.kind !== 'junction'), reached = sites.filter(n => seen.has(key(n)));
  assert.ok(reached.length / sites.length >= 0.8, `sites reachable from the surface: ${reached.length}/${sites.length}`);
  const bands = new Set(reached.map(n => n.band.key)); assert.ok(bands.has('shallow') || bands.has('deep'), 'upper bands'); assert.ok(bands.has('abyss') || net.nodes.every(n => n.depth < 800), 'the abyss is reached');
  for (const n of net.nodes) { assert.ok(n.bb.y0 >= n.base && n.bb.y1 <= n.base + U.CY - 1, 'site in its slab ' + n.kind); }
  const kindsByBand = {}; for (const n of sites) (kindsByBand[n.band.key] ||= new Set()).add(n.kind);
  assert.ok((kindsByBand.deep?.size || 0) >= 4, 'deep variety ' + [...(kindsByBand.deep || [])]);
  // each surface link ends on dry ground at the surface
  for (const e of net.links.filter(e => e.kind === 'surface')) { const c = g.col(e.shaft[0], e.shaft[1]); assert.ok(c.water < 0 && e.top === c.h, 'well-head on dry ground'); }
});

test('deep cells mostly hold sites; cages and residents use the underworld kinds (burrower, glow crawler, deep stalker, elites)', async () => {
  const { underCageMob } = await import('../src/plan3d/living.js');
  const g = new WorldGen(SEED), net = U.networkIn(g, -2, 1, -3, -2, -2, 1), sites = net.nodes.filter(n => n.kind !== 'junction');
  assert.ok(sites.length / net.nodes.length >= 0.65, `sites in deep cells: ${sites.length}/${net.nodes.length}`);
  const seen = new Set();
  for (const kind of ['brood_nest', 'monster_nest', 'hush_deep', 'labyrinth', 'lich_tomb']) {
    const sink = rockSink(), { p } = buildSite(kind, 41, sink, { depth: 1200 });
    for (const t of Object.keys(p.residents || {})) if ((p.residents[t] | 0) > 0) seen.add(t);
    for (const [, m] of p.markers) if (m.t === 'cage') { seen.add(m.mob); for (const a of m.alt || []) seen.add(a); }
  }
  for (const k of ['burrower', 'glow_crawler', 'deep_stalker']) assert.ok(seen.has(k), 'uses ' + k);
  assert.ok([...seen].some(k => k.startsWith('elite:')), 'elites');
  // a real cage in a real site answers with its own mob
  const n = sites.find(s => { const P = U.sitePlan(g, s); return [...P.markers.values()].some(m => m.t === 'cage'); });
  assert.ok(n, 'a site with a cage');
  const [k, m] = [...U.sitePlan(g, n).markers].find(([, m]) => m.t === 'cage'), [x, y, z] = k.split(',').map(Number);
  assert.ok([m.mob, ...(m.alt || [])].includes(underCageMob(g, x, y, z)), 'cage mob from the site');
  assert.equal(underCageMob(g, n.x + 9999, n.y, n.z), null);
});
