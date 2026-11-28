// Empires and the world arc: seat generation (size, rooms, decoration, dark field, uniqueness, perf), the
// strategic simulation over days (gates, notice, camps, raids, setbacks, fall), classic raid numbers, live raids
// and rewards through the glue, corruption and cleansing, dormant village revival, MP aggregation, persistence.
import test from 'node:test';
import assert from 'node:assert/strict';
import { BY_NAME as B, BLOCKS } from '../src/blocks.js';
import '../src/gameplay_blocks.js';
import '../src/content/medieval.js';
import { PLANNERS } from '../src/structgen/index.js';
import { fakeTerrain } from '../src/structgen/terrain.js';
import { VoxelSink } from '../src/structgen/sim.js';
import { AuraField } from '../src/magic/field.js';
import { seatLore, factionOfCell, FACTION_KEYS } from '../src/empires/lore.js';
import { EmpireSim, raidPlan, raidSoldiers, threatOf, omenOf, seatBlow, outpostDestroyed, EMPIRE } from '../src/empires/sim.js';
import { WAVES } from '../src/raids.js';
import { Arc, GATES, villageNeeds, lacks } from '../src/world/arc.js';
import { corruptPatch, cleanseAround, isCorrupt } from '../src/empires/corrupt.js';
import { FakeWorld } from './fakeworld.mjs';
import { fakeGame, fakePlayer, GROUND } from './empires-world.mjs';
import { SYSTEMS } from '../src/registry.js';
import * as EMP from '../src/empires/index.js';

const SEED = 1234;
function seat(i, kind = 'empire_seat') {
  const T = fakeTerrain({ base: 120, amp: 5, seed: i });
  const s = { kind, type: kind, x: 0, z: 0, id: 1000 + i * 7919, r: 30 }; s.y = T.ground(0, 0);
  return { T, s, p: PLANNERS[kind](s, T, SEED) };
}
function build(p, T, terrain = true) { const sink = new VoxelSink(T, { terrain }), b = p.bb; p.emit(sink, b.x0, b.y0, b.z0, b.x1, b.y1, b.z1); return sink; }
const count = (sink, id) => { let n = 0; for (const v of sink.m.values()) if (v === id) n++; return n; };

test('seats: huge, multi-wing, every room, decorated with the dark, within the declared footprint', async () => {
  const { FOOT } = await import('../src/structures.js');
  const arch = {};
  for (let i = 0; i < 8; i++) {
    const { T, s, p } = seat(i), b = p.bb, E = p.empire;
    const r = Math.max(s.x - b.x0, b.x1 - s.x, s.z - b.z0, b.z1 - s.z);
    assert.ok(r >= 40 && r <= FOOT.empire_seat, `seat#${i} radius ${r}`);
    assert.ok(b.y1 - E.y >= 22, 'tall: towers and roofs');
    const rooms = new Set(E.posts.map(q => q.room));
    for (const want of ['throne', 'armoury', 'barracks', 'summoning', 'cells', 'forbidden_library', 'war_room', 'gate']) assert.ok(rooms.has(want), `seat#${i} has ${want}: ${[...rooms]}`);
    assert.ok(E.heart && E.throne && E.war && E.gate, 'heart, throne, war table, gate');
    assert.ok(p.pieces.filter(q => q.tag === 'empire_wing').length === 2 && p.pieces.some(q => q.tag === 'empire_rear'), 'wings and a rear wing round the court');
    const sink = build(p, T, false);
    assert.ok(sink.m.size > 60000, 'huge: ' + sink.m.size);
    assert.ok(count(sink, B.ash_skull) >= 40, 'skulls ' + count(sink, B.ash_skull));
    assert.ok(count(sink, B.banner_sable_x) + count(sink, B.banner_sable_z) >= 30, 'black banners');
    assert.ok(count(sink, B.spawner_cage) >= 3, 'spawner cages');
    assert.ok(count(sink, B.soul_anchor_4) + count(sink, B.soul_anchor) >= 8, 'soul fires');
    assert.ok(count(sink, B.set_elixir_death) >= 4, 'flasks of the Elixir of Death');
    assert.ok(count(sink, B.withered_shrub) + count(sink, B.withered_grass) > 200, 'a withered garden');
    arch[E.lore.archetype] = (arch[E.lore.archetype] || 0) + 1;
  }
  assert.ok(Object.keys(arch).length >= 2, 'several archetypes: ' + JSON.stringify(arch));
});

test('seats: a strongly dark place field (throne, heart, rooms) where a manor is neutral', () => {
  const out = [];
  for (let i = 0; i < 4; i++) {
    const { T, p } = seat(i), sink = build(p, T), F = new AuraField({ dim: 0, get: (x, y, z) => sink.get(x, y, z) }), E = p.empire;
    const heart = F.at(...E.heart).dark, throne = F.at(...E.throne).dark;
    const mean = E.posts.reduce((a, q) => a + F.at(q.x, q.y, q.z).dark, 0) / E.posts.length;
    out.push({ heart: +heart.toFixed(2), throne: +throne.toFixed(2), mean: +mean.toFixed(2) });
    assert.ok(heart >= 0.6, 'heart dark ' + heart);
    assert.ok(throne >= 0.45, 'throne dark ' + throne);
    assert.ok(mean >= 0.4, 'rooms dark on average ' + mean);
  }
  const T = fakeTerrain({ base: 120, amp: 5, seed: 1 }), s = { kind: 'manor', type: 'manor', x: 0, z: 0, id: 77, r: 30 }; s.y = T.ground(0, 0);
  const p = PLANNERS.manor(s, T, SEED), sink = build(p, T), F = new AuraField({ dim: 0, get: (x, y, z) => sink.get(x, y, z) }), b = p.bb;
  let sum = 0, n = 0; for (let x = b.x0; x <= b.x1; x += 4) for (let z = b.z0; z <= b.z1; z += 4) { sum += F.at(x, s.y + 2, z).dark; n++; }
  assert.ok(sum / n < 0.05, 'a manor is not an empire: ' + (sum / n));
  console.log('empire seat dark field:', JSON.stringify(out), 'manor mean', +(sum / n).toFixed(3));
});

test('seats: unique names, rulers and plans; neighbouring cells hold other factions', () => {
  const names = new Set(), rulers = new Set(), hashes = new Set();
  for (let i = 0; i < 60; i++) { const L = seatLore(5000 + i * 104729, SEED); names.add(L.name); rulers.add(L.ruler); }
  assert.ok(names.size >= 57 && rulers.size >= 50, `names ${names.size}, rulers ${rulers.size}`);
  for (let i = 0; i < 12; i++) { const { T, p } = seat(i + 30), sink = build(p, T, false); let h = 2166136261; for (const [k, v] of [...sink.m].sort((a, c) => a[0] - c[0])) h = Math.imul(h ^ k ^ v, 16777619); hashes.add(h >>> 0); }
  assert.equal(hashes.size, 12, 'no two seats alike');
  for (let gx = -4; gx <= 4; gx++) for (let gz = -4; gz <= 4; gz++) for (const [dx, dz] of [[1, 0], [0, 1], [1, 1], [1, -1]]) assert.notEqual(factionOfCell(gx, gz, SEED), factionOfCell(gx + dx, gz + dz, SEED));
  const seen = new Set(); for (let gx = 0; gx < 4; gx++) seen.add(factionOfCell(gx, 0, SEED)); assert.equal(seen.size, FACTION_KEYS.length, 'all four powers hold seats');
});

test('seats: the cells are reachable from the great hall (timings: test/empires.slow.mjs)', () => {
  const { T, p } = seat(3);
  // flood from the ladder top down to the corridor
  const full = build(p, T), u = p.under.find(q => q.name === 'empire_cells');
  const pass = v => v === 0 || (BLOCKS[v] && (!BLOCKS[v].solid || BLOCKS[v].shape !== 'cube' || !BLOCKS[v].opaque));
  const seen = new Set([u.entry.join()]), q = [u.entry]; let found = false;
  while (q.length && seen.size < 40000) { const [x, y, z] = q.pop(); if (Math.abs(x - u.targets[0][0]) <= 1 && Math.abs(z - u.targets[0][2]) <= 1 && Math.abs(y - u.targets[0][1]) <= 1) { found = true; break; }
    for (const [a, c, d] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) { const k = [x + a, y + c, z + d]; if (seen.has(k.join()) || !pass(full.get(...k)) || Math.abs(k[0] - u.entry[0]) > 40 || Math.abs(k[2] - u.entry[2]) > 40 || k[1] < u.targets[0][1] - 2 || k[1] > u.entry[1] + 1) continue; seen.add(k.join()); q.push(k); } }
  assert.ok(found, 'the cells connect to the hall');
});

test('outposts and war camps: a tower with the war standard, cages, banners; living markers', () => {
  for (const kind of ['empire_outpost', 'war_camp']) for (let i = 0; i < 6; i++) {
    const { T, p } = seat(i, kind), sink = build(p, T, false);
    assert.ok(p.empire.heart && p.empire.posts.length >= 2, kind + ' heart and posts');
    assert.ok(count(sink, B.spawner_cage) >= 1 && count(sink, B.ash_skull) >= 1, kind + ' cages and skulls');
    assert.ok(count(sink, B.banner_sable_x) + count(sink, B.banner_sable_z) >= 2, kind + ' black banners');
    assert.ok([...p.markers.values()].some(m => m.t === 'chest' && m.table === 'empire_outpost'), kind + ' chest');
  }
});

// ---------- the strategic simulation ----------
// classic: raids fall on villages, never on a lone home (Leif 2026-11-28); the strategy tests aim at a village
const homeAt = (x, z, worth = 1.4) => ({ id: 'ham:' + x, kind: 'hamlet', sid: 'v' + x, x, z, y: 70, worth, danger: 0 });
function run(sim, days, ctx) { const ev = []; const h0 = sim.hour; for (let h = h0 + 1; h <= h0 + days * 24; h++) for (const v of sim.advance(h, () => ctx(h), 1)) ev.push(Object.assign({ h }, v)); return ev; }

test('strategy: armies grow over days, the home is noticed, camps step toward it, a raid is prepared, warned, then spoils an empty home', () => {
  const sim = new EmpireSim(), e = sim.ensure({ id: 7, x: 3000, z: 0, faction: 'hexwright_conclave' });
  const armies = [];
  const ev = run(sim, 16, h => { if (h % 24 === 0) armies.push(e.army + (e.raid?.soldiers || 0)); return { diff: 'normal', gates: { wake: true, raids: true }, targets: [homeAt(80, 40)], power: 0.4, shadow: 0.1, spawn: { x: 0, z: 0 }, homes: [{ x: 80, z: 40 }] }; });
  const t = k => ev.filter(v => v.t === k);
  assert.ok(armies[5] > armies[0] && armies[10] > armies[5] - 30, 'the army grows: ' + armies.join(','));
  assert.ok(t('notice').length >= 1 && t('notice')[0].target.kind === 'hamlet');
  assert.ok(t('camp').length >= 2, 'camps');
  for (const c of e.camps) { assert.ok(Math.hypot(c.x, c.z) > EMPIRE.safeSpawn, 'no camp near spawn'); assert.ok(Math.hypot(c.x - 80, c.z - 40) > EMPIRE.safeHome, 'no camp on the home'); }
  assert.ok(e.camps.every((c, i) => i === 0 || Math.hypot(c.x - 80, c.z - 40) < Math.hypot(e.camps[i - 1].x - 80, e.camps[i - 1].z - 40)), 'each camp closer than the last');
  const order = ev.filter(v => /raid_prepare|omen|arrive|spoil/.test(v.t)).map(v => v.t);
  assert.deepEqual(order.slice(0, 4), ['raid_prepare', 'omen', 'arrive', 'spoil'], 'march, omen, arrive, then spoil when nobody defends');
  console.log('empire days:', JSON.stringify({ armyByDay: armies, firstRaidDay: +(t('raid_prepare')[0].h / 24).toFixed(1), camps: e.camps.length, raids: t('raid_prepare').length }));
});

test('strategy: gates, peaceful, spawning off and a weak new player near spawn keep the world calm', () => {
  const base = { diff: 'normal', targets: [homeAt(30, 30, 0.8)], power: 0, shadow: 0, spawn: { x: 0, z: 0 }, homes: [{ x: 30, z: 30 }] };
  for (const [why, ctx] of [['asleep', { gates: {} }], ['no raid gate', { gates: { wake: true } }], ['peaceful', { gates: { wake: true, raids: true }, diff: 'peaceful' }], ['spawning off', { gates: { wake: true, raids: true }, rules: { spawning: false } }]]) {
    const sim = new EmpireSim(); sim.ensure({ id: 3, x: 3000, z: 0, faction: 'unbelled_host' });
    const ev = run(sim, 20, () => Object.assign({}, base, ctx));
    assert.equal(ev.filter(v => v.t === 'raid_prepare').length, 0, why + ': no raid');
    if (why === 'asleep') assert.equal(sim.E.get(3).army, 0, 'a sleeping seat has no army');
  }
  // a weak player at spawn on day 1: threat stays under the raid line; time and power raise it
  const e = { woke: 0 };
  assert.ok(threatOf({ hour: 24, power: 0, shadow: 0 }, { danger: 0 }, e) < 0.4);
  assert.ok(threatOf({ hour: 24 * 20, power: 1, shadow: 0.2 }, { danger: 0 }, e) >= 0.4);
  assert.ok(threatOf({ hour: 24, power: 0, shadow: 0 }, { danger: 1 }, e) > threatOf({ hour: 24, power: 0, shadow: 0 }, { danger: 0 }, e), 'escalates with distance');
});

test('raids: classic waves per difficulty (easy 3, normal 5, hard 7, +1 with a strong omen), dark mages from wave 3, a warlord leads the last', () => {
  for (const d of ['easy', 'normal', 'hard']) {
    assert.equal(raidPlan(d, 1, 0.5, 'hexwright_conclave', () => 0.5).length, WAVES[d]);
    assert.equal(raidPlan(d, 3, 1.5, 'hexwright_conclave', () => 0.5).length, WAVES[d] + 1);
  }
  const w = raidPlan('normal', 2, 2.5, 'silt_throne', () => 0.3);
  assert.ok(w[0].includes('reaver_captain') && w[0].filter(t => t === 'reaver' || t === 'reaver_captain').length >= 4, 'classic first wave: four archers and their captain');
  assert.ok(!w[0].includes('gloom_magus') && !w[1].includes('gloom_magus') && w[2].filter(t => t === 'gloom_magus').length === 2);
  assert.ok(w[w.length - 1].includes('warlord') && w[1].includes('bog_crone'));
  assert.ok(raidSoldiers(w) > 40);
  assert.deepEqual([0, 0.5, 1, 2, 3].map(omenOf), [1, 1, 2, 3, 5]);
});

test('setbacks: outposts and the heart cost the empire; heart and ruler both lost and it falls', () => {
  const sim = new EmpireSim(), e = sim.ensure({ id: 9, x: 4000, z: 0 }); e.army = 100; e.outposts.push({ id: 5, x: 3000, z: 0 });
  assert.ok(outpostDestroyed(e, 5) && e.army === 100 - EMPIRE.setback.outpost && e.outposts.length === 0);
  assert.equal(seatBlow(e, 'heart'), false); assert.ok(e.army < 80 && !e.fallen);
  assert.equal(seatBlow(e, 'ruler'), true); assert.ok(e.fallen);
  const ev = run(sim, 5, () => ({ diff: 'normal', gates: { wake: true, raids: true }, targets: [homeAt(10, 10)], power: 1 }));
  assert.equal(ev.length, 0, 'a fallen empire does nothing');
});

test('persistence: save/load continues identically (timings: test/empires.slow.mjs)', () => {
  const mk = () => { const s = new EmpireSim(); for (let i = 0; i < 8; i++) s.ensure({ id: 100 + i, x: 3000 + i * 900, z: (i - 4) * 1500, faction: FACTION_KEYS[i & 3] }); return s; };
  const ctx = () => ({ diff: 'hard', gates: { wake: true, raids: true, campaign: true }, targets: [homeAt(50, 50, 2), { id: 'ham:a', kind: 'hamlet', x: 900, z: -400, y: 80, worth: 1.2, danger: 0.4 }], power: 1, shadow: 0.3, spawn: { x: 0, z: 0 }, homes: [{ x: 50, z: 50 }] });
  const a = mk(); run(a, 30, ctx);
  assert.ok([...a.E.values()].every(e => e.woke >= 0), 'every empire awake after a month');
  const b = mk(); run(b, 12, ctx); const saved = JSON.parse(JSON.stringify(b.save()));
  const c = new EmpireSim(); c.load(saved);
  run(b, 6, ctx); run(c, 6, ctx);
  assert.deepEqual(JSON.parse(JSON.stringify(c.save())), JSON.parse(JSON.stringify(b.save())), 'a loaded world goes on exactly as the one that kept running');
});

// ---------- the world arc ----------
test('world arc: a simulated playthrough wakes the world in step with progression; gates open in order', () => {
  const A = new Arc(), log = [];
  const at = (day, f) => { while (A.days < day) A.hour([{ id: 1, x: 3000, z: 0, awake: A.gates().wake, fallen: false }]); f && f(); log.push([day, +A.stir().toFixed(2), JSON.stringify(A.gates())]); };
  at(1); assert.ok(!A.gates().wake, 'day one is still');
  at(2, () => A.note('home')); at(4, () => A.note('iron'));
  assert.ok(A.gates().wake && A.gates().raids, 'a home and iron: the dark stirs');
  assert.ok(!A.gates().campaign);
  at(8, () => { A.note('enchant'); A.note('ember'); }); assert.ok(A.gates().campaign, 'campaigns after the Ember realm');
  assert.ok(!A.gates().war);
  at(14, () => { A.note('void'); A.note('boss'); }); assert.ok(A.gates().war, 'full war after the great boss');
  // the shadow front grows from an awake seat; cleansing and beaten outposts push it back
  const r0 = A.fronts[1].r; at(20); assert.ok(A.fronts[1].r > r0);
  const before = A.shadowAt(3000 - A.fronts[1].r * 0.5, 0); A.beatBack(1, 400); assert.ok(A.shadowAt(3000 - (A.fronts[1].r + 400) * 0.5, 0) <= before);
  const s0 = A.shadow; A.event('cleansed', 50); A.event('raidWon'); assert.ok(A.shadow < s0 && A.light > 0);
  const saved = JSON.parse(JSON.stringify(A.save())), B2 = new Arc(); B2.load(saved); assert.deepEqual(B2.save(), A.save(), 'persists');
  console.log('world arc:', JSON.stringify(log.map(([d, s]) => [d, s])), 'gates', JSON.stringify(GATES));
});

test('world arc: a dormant village wakes only when it has a bell, a bed, light, food and clean ground', () => {
  const n = { bell: [0, 101, 0], beds: 1, light: 4, food: 6, blight: 0 };
  assert.deepEqual(lacks(n), []);
  assert.deepEqual(lacks(Object.assign({}, n, { bell: null, blight: 3 })), ['bell', 'cleansed ground']);
  const w = FakeWorld.flat(B.grass, 100);
  const name = b => BLOCKS[b]?.name;
  let got = villageNeeds((x, y, z) => w.get(x, y, z), name, 0, 101, 0, 12, 3);
  assert.deepEqual(lacks(got), ['bell', 'bed', 'light', 'food']);
  w.set(0, 101, 0, B.hearth_bell); w.set(3, 101, 3, B[Object.keys(B).find(k => /^bed_head/.test(k))]);
  for (let k = 0; k < 4; k++) w.set(-3 + k, 101, -4, B.torch);
  for (let k = 0; k < 5; k++) w.set(5 + k, 100, 0, B.farmland);
  w.set(2, 100, 2, B.blighted_soil);
  got = villageNeeds((x, y, z) => w.get(x, y, z), name, 0, 101, 0, 12, 3);
  assert.deepEqual(lacks(got), ['cleansed ground']);
  w.set(2, 100, 2, B.grass);
  assert.deepEqual(lacks(villageNeeds((x, y, z) => w.get(x, y, z), name, 0, 101, 0, 12, 3)), []);
});

// ---------- corruption and cleansing ----------
test('corruption darkens the field; bone meal and light elixirs cleanse it; player builds are never touched', () => {
  const w = FakeWorld.flat(B.grass, 100);
  for (let x = -6; x <= 6; x++) w.set(x, 101, 3, B.red_flower);
  w.set(0, 100, 0, B.grass); const built = new Set(['0,100,0']);
  const top = (x, z) => w.top(x, z, 130);
  let s = 1; const rand = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const F0 = new AuraField({ dim: 0, get: (x, y, z) => w.get(x, y, z) }).at(0, 102, 0).dark;
  const list = corruptPatch((x, y, z) => w.get(x, y, z), top, 0, 0, 8, 120, rand, (x, y, z) => !built.has(x + ',' + y + ',' + z), 0.1);
  w.setMany(list);
  assert.ok(list.length > 60 && w.get(0, 100, 0) === B.grass, 'corrupted, but not the built voxel');
  assert.ok(w.count(B.withered_grass) > 40 && w.count(B.withered_shrub) >= 3);
  const F1 = new AuraField({ dim: 0, get: (x, y, z) => w.get(x, y, z) }).at(0, 102, 0);
  assert.ok(F1.dark > F0 + 0.05, `the place darkens: ${F0} -> ${F1.dark}`);
  const back = cleanseAround((x, y, z) => w.get(x, y, z), 0, 100, 0, 4); w.setMany(back);
  for (let x = -2; x <= 2; x++) for (let z = -2; z <= 2; z++) assert.ok(!isCorrupt(w.get(x, 100, z)) && !isCorrupt(w.get(x, 101, z)), 'cleansed at ' + x + ',' + z);
});

// ---------- the live glue ----------
// a real village (4 adults, 4 beds) round the bell at (x, z): the only kind of place a raid falls on
function village(g, x, z) {
  const s = { id: 'v', bell: [x, GROUND + 1, z], folk: [0, 1, 2, 3].map(i => ({ fid: i, alive: true })), beds: [[1], [2], [3], [4]], scanned: true };
  g.folk = { settlementNear: () => null, state: { settlements: { v: s } }, count: () => 4, gossip() {} };
  return s;
}
const sys = () => SYSTEMS.find(s => s.name === 'empires');
function drive(g, ticks, step = 1, each) { for (let k = 0; k < ticks; k += step) { g.ticks += step; sys().tick(g); each?.(); } }

test('live: raid waves spawn near the village (never a lone home), killing them wins (hero, elixirs, banners down) and costs the empire', () => {
  const p = fakePlayer(20, 20, { bed: [20, GROUND + 1, 20], inv: [{ id: B.iron_ingot, n: 4 }] });
  const { g, E } = fakeGame({ sites: [{ kind: 'empire_seat', x: 3000, z: 100, id: 4242 }], players: [p] });
  village(g, 20, 20);
  sys().load(undefined);
  let started = false;
  for (let t = 0; t < 24000 * 30 && !started; t += 1) { g.ticks = t; sys().tick(g); started = Object.keys(EMP.EMPIRES.live).length > 0; }
  assert.ok(started, 'a raid reached the home within 30 days');
  const e = [...EMP.EMPIRES.sim.E.values()][0], R = e.raid, waves = R.waves.length, moraleBefore = e.morale;
  assert.ok(g.events.log.some(x => x[0] === 'raid' && x[1] === 'start'));
  const types = new Set(); let maxAlive = 0;
  for (let k = 0; k < 20000 && e.raid; k++) {
    g.ticks++; sys().tick(g);
    const alive = E.list.filter(o => !o.dead && o.emp === e.id && /^emp:/.test(String(o.raid)));
    maxAlive = Math.max(maxAlive, alive.length);
    for (const o of alive) { types.add(o.type); if (Math.hypot(o.pos.x - 20, o.pos.z - 20) > 50) assert.fail('spawned far from the home'); o.dead = 1; g.events.emit('kill', o); }
  }
  assert.equal(e.raid, null, 'the raid ended');
  assert.ok(types.has('reaver_captain') || types.has('warlord'));
  assert.ok(types.has('gloom_magus') && types.has('warlord'), 'dark mages and a warlord: ' + [...types]);
  assert.ok(g.events.log.some(x => x[0] === 'raid' && x[1] === 'won'), 'won');
  assert.ok(p.fx.on.hero, 'hero of the home');
  assert.ok(E.dropped.some(d => d[0] === B.elixir_dawn), 'an Elixir of Dawn for the defenders');
  assert.ok(e.morale < moraleBefore && e.raids.lost === 1, 'the empire is set back');
  assert.ok(EMP.EMPIRES.arc.counts.raidsWon === 1 && EMP.EMPIRES.arc.light > 0);
  console.log('empire live raid:', JSON.stringify({ waves, types: [...types], maxAlive, day: +(g.ticks / 24000).toFixed(1) }));
});

test('live: a lone home (a bed, no village) never draws an empire raid in 30 days', () => {
  const p = fakePlayer(20, 20, { bed: [20, GROUND + 1, 20], inv: [{ id: B.iron_ingot, n: 4 }] });
  const { g } = fakeGame({ sites: [{ kind: 'empire_seat', x: 3000, z: 100, id: 4243 }], players: [p] });
  sys().load(undefined);
  for (let t = 0; t < 24000 * 30; t += 1) { g.ticks = t; sys().tick(g); if (Object.keys(EMP.EMPIRES.live).length) break; }
  assert.equal(Object.keys(EMP.EMPIRES.live).length, 0, 'no live raid on a lone home');
  assert.ok(![...EMP.EMPIRES.sim.E.values()].some(e => e.raid), 'no raid even planned');
});

test('live: peaceful and doMobSpawning off spawn nothing; mobGriefing off places no banners and corrupts nothing', () => {
  for (const [diff, rules] of [['peaceful', {}], ['normal', { doMobSpawning: false }], ['normal', { mobGriefing: false }]]) {
    const p = fakePlayer(20, 20, { bed: [20, GROUND + 1, 20], inv: [{ id: B.iron_ingot, n: 4 }] });
    const { g, E, world } = fakeGame({ sites: [{ kind: 'empire_seat', x: 3000, z: 100, id: 4243 }], players: [p], diff, rules });
    sys().load(undefined);
    for (let t = 0; t < 24000 * 18; t += 1) { g.ticks = t; sys().tick(g); }
    if (rules.mobGriefing === false) { assert.equal(world.count(B.banner_sable_x), 0, 'no banners'); assert.equal(world.count(B.withered_grass), 0, 'no corruption'); }
    else assert.equal(E.list.length, 0, diff + ' ' + JSON.stringify(rules) + ': nothing spawned');
  }
});

test('live: cleansing by the click hook, revival of a dormant village, MP players aggregate, save/load per world', async () => {
  const { HOOKS } = await import('../src/registry.js');
  const p1 = fakePlayer(20, 20, { bed: [20, GROUND + 1, 20], inv: [{ id: B.iron_ingot, n: 1 }] }), p2 = fakePlayer(600, -300, { bed: [600, GROUND + 1, -300] });
  const { g, world, planned } = fakeGame({ sites: [{ kind: 'empire_seat', x: 3000, z: 100, id: 4244 }, { kind: 'village_ruin', x: 600, z: -300, id: 99, r: 40 }], players: [p1, p2] });
  sys().load(undefined);
  // MP: both players count (iron from one, homes from both)
  drive(g, 1200, 1);
  assert.ok(EMP.EMPIRES.arc.has('iron') && EMP.EMPIRES.arc.by['0'].iron !== undefined && EMP.EMPIRES.arc.by['1'].home !== undefined);
  assert.equal(EMP.playersOf(g).length, 2);
  // cleansing: corrupted ground under the crosshair, bone meal in hand
  for (let x = 0; x < 3; x++) world.set(x, GROUND, 0, B.withered_grass);
  g.player = p1; p1.inv[0] = { id: B.bone_meal, n: 2 }; g._hit = { x: 1, y: GROUND, z: 0 };
  const took = HOOKS.click.some(h => h(g, 'use') === true);
  assert.ok(took && world.get(1, GROUND, 0) === B.grass && world.get(0, GROUND, 0) === B.grass && p1.inv[0].n === 1, 'bone meal cleanses');
  g._hit = { x: 50, y: GROUND, z: 50 }; assert.ok(!HOOKS.click.some(h => h(g, 'use') === true), 'healthy ground: the click is left alone');
  // revival: player 2 stands in the ruin and brings what it lacks
  planned[1].y = GROUND;
  const bx = 600, bz = -300;
  world.set(bx, GROUND + 1, bz, B.hearth_bell); world.set(bx + 3, GROUND + 1, bz + 3, B[Object.keys(B).find(k => /^bed_head/.test(k))]);
  for (let k = 0; k < 4; k++) world.set(bx - 3 + k, GROUND + 1, bz - 4, B.torch);
  for (let k = 0; k < 5; k++) world.set(bx + 5 + k, GROUND, bz, B.farmland);
  g.folk = { settlementNear: () => null, state: { settlements: {} }, count: () => 3 };
  drive(g, 400, 1);
  assert.ok(EMP.EMPIRES.arc.revived[99] !== undefined && EMP.EMPIRES.arc.counts.revived === 1, 'the village woke');
  // persistence
  const saved = JSON.parse(JSON.stringify(sys().save()));
  sys().load(undefined); assert.equal(EMP.EMPIRES.sim.E.size, 0, 'a new world starts still');
  sys().load(saved); assert.ok(EMP.EMPIRES.sim.E.size === 1 && EMP.EMPIRES.arc.revived[99] !== undefined && EMP.EMPIRES.arc.has('iron'), 'restored');
});

test('live: a seat near a player keeps a garrison with its ruler; breaking the heart and slaying the ruler makes the empire fall', () => {
  const p = fakePlayer(3000, 100, { bed: [20, GROUND + 1, 20], inv: [{ id: B.iron_ingot, n: 4 }] });
  const { g, E, world } = fakeGame({ sites: [{ kind: 'empire_seat', x: 3000, z: 100, id: 4245 }], players: [p] });
  sys().load(undefined);
  // the fake world is flat grass: paint the seat in so the heart stands where the plan put it
  const plan = g.gen.st.planOf(g.gen.st._cell('empire_seat', 0, 0)), b = plan.bb, list = [];
  plan.emit({ get: (x, y, z) => world.get(x, y, z), set: (x, y, z, v) => list.push([x, y, z, v]) }, b.x0, b.y0, b.z0, b.x1, b.y1, b.z1); world.setMany(list);
  for (let t = 0; t < 24000 * 4; t += 1) { g.ticks = t; sys().tick(g); }
  const e = EMP.EMPIRES.sim.E.get(4245), info = EMP.EMPIRES.sites[4245];
  assert.ok(e && e.woke >= 0 && e.army > 0 && e.heart, 'awake with an army, its heart whole');
  const garrison = E.list.filter(o => o.emp === 4245 && !o.dead);
  assert.ok(garrison.length >= 4, 'a garrison: ' + garrison.length);
  assert.ok(garrison.some(o => o.type === 'warlord' && o.empRuler === 4245), 'the ruler holds the seat');
  assert.ok(garrison.some(o => o.type === 'gloom_magus' || o.type === 'hexwright'), 'dark mages (evokers or gloom magi)');
  p.pos.x = info.heart[0]; p.pos.z = info.heart[2];
  world.set(...info.heart, 0);
  for (let k = 0; k < 800; k++) { g.ticks += 1; sys().tick(g); }
  assert.ok(!e.heart && !e.fallen, 'the heart is broken');
  const ruler = E.list.find(o => o.empRuler === 4245); ruler.dead = 1; g.events.emit('kill', ruler);
  assert.ok(e.fallen && EMP.EMPIRES.arc.counts.fallen === 1, 'the empire falls');
});

// ---------- the classic illager layer the empires are built on ----------
test('classic illagers: patrol spawn rules (day 5, by day, 1 in 5, not in villages, block light <= 8, never in the safe ring), sizes 1-5, 10-11 min checks', async () => {
  const { patrolCheck, nextPatrolIn } = await import('../src/raids.js');
  const { PATROL, ILLAGERS, OMEN, RAID, HERO, patrolSize } = await import('../src/balance.js');
  const ok = { ticks: 6 * 24000, day: true, diff: 'normal', biome: 'plains', inVillage: false, blockLight: 0, danger: 1 };
  const yes = () => 0.1;
  assert.ok(patrolCheck(ok, yes) > 0);
  for (const [why, o] of [['day 4', { ticks: 4 * 24000 }], ['night', { day: false }], ['in a village', { inVillage: true }], ['lit spot', { blockLight: 9 }], ['safe ring', { danger: 0 }], ['peaceful', { diff: 'peaceful' }], ['mushroom isles', { biome: 'mushroom_isles' }]])
    assert.equal(patrolCheck(Object.assign({}, ok, o), yes), 0, why);
  let s = 7, n = 0; const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 20000; i++) if (patrolCheck(ok, r)) n++;
  assert.ok(Math.abs(n / 20000 - PATROL.chance) < 0.02, 'one in five: ' + n / 20000);
  for (const d of ['easy', 'normal', 'hard']) for (const dg of [0.1, 1, 3]) { const k = patrolSize(d, dg); assert.ok(k >= 1 && k <= 5); }
  assert.ok(patrolSize('hard', 3) === 5 && patrolSize('easy', 0.1) <= 2, 'harder and further: bigger patrols');
  for (let i = 0; i < 200; i++) { const t = nextPatrolIn(); assert.ok(t >= 12000 && t < 13200); }
  // the roster: classic health and drops under our names
  const { MOBS } = await import('../src/entities.js');
  for (const [ours, c] of Object.entries(ILLAGERS)) assert.equal(MOBS[ours].health, c.health, ours + ' = ' + c.classic);
  assert.ok(MOBS.reaver.drops.some(d => d[0] === B.crossbow && d[3] === 0.085), 'a pillager drops its crossbow 8.5%');
  assert.ok(MOBS.hexwright.drops.some(d => d[0] === B.undying_knot && d[3] === 1) && MOBS.gloom_magus.drops.some(d => d[0] === B.undying_knot && d[3] === 1), 'evokers always drop the totem');
  assert.ok(MOBS.reaver_captain.captain && MOBS.reaver_captain.drops.some(d => d[0] === B.raider_pennant), 'the captain carries the banner');
  assert.deepEqual([OMEN.ticks, RAID.waves, RAID.pause, RAID.timeout, HERO.ticks], [120000, { easy: 3, normal: 5, hard: 7 }, 300, 48000, 48000]);
  const { price } = await import('../src/trades.js');
  const o = { give: { n: 20 }, demand: 0, mult: 0.05 };
  assert.equal(price(o, 0, 0) - price(o, 0, 1), HERO.cut(1, 20), 'hero discount: 30% at level one');
});

test('classic illagers: the captain gives the omen; the hero gets gifts from folk within 5 blocks; the raid bar tracks a live raid', async () => {
  const { EMPIRES, heroGifts, raidProgress } = EMP;
  // omen: the raids system's kill hook on a captain away from any raid
  const raids = SYSTEMS.find(s => s.name === 'raids');
  const p = fakePlayer(0, 0); p.fx.level = function (n) { return this.on[n]?.l || 0; };
  p.pos.distanceTo = (o) => Math.hypot(o.x - p.pos.x, o.z - p.pos.z);
  const { g, E } = fakeGame({ players: [p] }); g.daylight = 1;
  raids.tick(g);
  const cap = E.spawn('reaver_captain', 2, GROUND + 1, 2); g.events.emit('kill', cap);
  assert.equal(p.fx.level('omen'), 1, 'the omen, level one');
  g.events.emit('kill', E.spawn('reaver_captain', 2, GROUND + 1, 2)); assert.equal(p.fx.level('omen'), 2, 'stacks');
  // hero gifts: a folk entity beside the hero tosses a gift once its cooldown has run
  p.fx.add('hero', 1, 48000);
  const f = E.spawn('hearthfolk', 2, GROUND + 1, 1); f.folk = { prof: 'farmer' };
  assert.equal(heroGifts(g, () => 0.5), 0, 'the first sight starts the cooldown');
  g.ticks += 7000; assert.equal(heroGifts(g, () => 0.5), 1, 'a gift');
  assert.ok(E.dropped.length === 1 && ['bread', 'carrot', 'apple'].includes(BLOCKS[E.dropped[0][0]]?.name ?? (Object.entries(B).find(([, v]) => v === E.dropped[0][0]) || [])[0]));
  g.ticks += 100; assert.equal(heroGifts(g, () => 0.5), 0, 'not again so soon');
  const far = E.spawn('hearthfolk', 20, GROUND + 1, 20); far.folk = { prof: 'farmer' }; g.ticks += 7000; heroGifts(g, () => 0.5); assert.equal(far.heroGiftAt, undefined, 'only within 5 blocks');
  // the raid bar
  assert.equal(raidProgress(g), null);
  EMPIRES.sim.E.set(1, Object.assign(EMPIRES.sim.ensure({ id: 1, x: 3000, z: 0 }), { raid: { id: 9, state: 'live', target: { x: 0, z: 0 }, waves: [[1], [1], [1]] } }));
  EMPIRES.live['9'] = { emp: 1, wave: 2, state: 'wave', ids: [1], pending: [], total: 4 };
  const pr = raidProgress(g); assert.ok(pr && pr.f === 0.25 && pr.waves === 3);
  delete EMPIRES.live['9']; EMPIRES.sim.E.delete(1);
});

test('classic crossbow: reavers charge 25 ticks, hold the bolt loaded 20-40, loose it within 8 blocks for 3.5-5; the bolt shows while loaded', async () => {
  const { crossbowStep } = await import('../src/mobs/raiders.js');
  const { ILLAGERS } = await import('../src/balance.js');
  const { MOBS } = await import('../src/entities.js');
  const ai = {}; let t = 0, dmg = null;
  while (!ai.loaded) { assert.equal(crossbowStep(ai, true, () => 0.5), null); t++; }
  assert.equal(t, ILLAGERS.reaver.charge, 'charge time');
  let held = 0; while ((dmg = crossbowStep(ai, false, () => 0.5)) === null && held < 200) held++;
  assert.ok(held >= 199 && ai.loaded, 'out of range: it waits, loaded');
  dmg = crossbowStep(ai, true, () => 0.5);
  assert.ok(dmg >= 3.5 && dmg <= 5 && !ai.loaded, 'loosed: ' + dmg);
  const m = MOBS.reaver.model(); assert.ok(m.bolt && m.bolt.visible === false, 'a crossbow with a hidden bolt');
  assert.ok(MOBS.reaver_captain.model().bolt, 'the captain carries one too');
});

test('doors: raiders open wooden doors in a raid; a cleaver breaks one on Hard in 240 ticks; iron doors and peace hold', async () => {
  const { doorTick, DOORS } = await import('../src/mobs/empire.js');
  const { MOBS } = await import('../src/entities.js');
  const mk = (diff, type, raid = 'r') => { const w = FakeWorld.flat(B.stone, 100); w.set(1, 101, 0, 90); w.set(1, 102, 0, 91); return { w, g: { world: w, rules: { difficulty: diff }, ticks: 0 }, e: { type, def: MOBS[type], pos: { x: 0.5, y: 101, z: 0.5 }, yaw: -Math.PI / 2, ai: {}, raid, dead: 0 } }; };
  let { w, g, e } = mk('normal', 'reaver');
  assert.equal(doorTick(g, e), 'opened'); assert.ok(BLOCKS[w.get(1, 101, 0)].door.open && BLOCKS[w.get(1, 102, 0)].door.open && BLOCKS[w.get(1, 102, 0)].door.up);
  ({ w, g, e } = mk('hard', 'cleaver'));
  let n = 0, r; while ((r = doorTick(g, e)) === 'breaking') n += DOORS.every;
  assert.equal(r, 'broke'); assert.equal(n + DOORS.every, DOORS.breakTicks); assert.equal(w.get(1, 101, 0), 0);
  ({ w, g, e } = mk('hard', 'cleaver')); g.rules.mobGriefing = false; assert.equal(doorTick(g, e), 'opened', 'no griefing: it only opens');
  ({ w, g, e } = mk('normal', 'reaver', null)); assert.equal(doorTick(g, e), null, 'no raid: doors stay shut');
});

test('gleaner (allay analogue): freed from an outpost cage, given an item it gathers the like within 32 blocks and brings it back', async () => {
  const THREE = await import('../vendor/three.module.js');
  const { AI } = await import('../src/registry.js');
  const { MOBS } = await import('../src/entities.js');
  const { p: plan } = seat(2, 'empire_outpost');
  assert.deepEqual(plan.empire.caged.map(c => c[3]).sort(), ['bellward', 'gleaner'], 'the caged golem and the caged allay');
  const owner = { pos: new THREE.Vector3(0, 101, 0), inv: [{ id: B.wheat, n: 5 }], held() { return this.inv[0]; }, consumeHeld() { this.inv[0].n--; }, give(id, n) { this.got = [id, n]; } };
  const dropped = [], E = { drops: [], dropItem(id, n, x, y, z) { dropped.push([id, n, x, y, z]); } };
  const e = { def: MOBS.gleaner, pos: new THREE.Vector3(1, 102, 0), vel: new THREE.Vector3(), ai: {}, dead: 0 };
  const g = { player: owner };
  MOBS.gleaner.onInteract({ game: g, ent: e, stack: owner.held() });
  assert.equal(e.like, B.wheat); assert.equal(owner.inv[0].n, 4);
  E.drops.push({ id: B.wheat, n: 3, pos: new THREE.Vector3(14, 101, 6) }, { id: B.wheat, n: 2, pos: new THREE.Vector3(-10, 101, 9) }, { id: B.stone, n: 9, pos: new THREE.Vector3(3, 101, 3) }, { id: B.wheat, n: 4, pos: new THREE.Vector3(60, 101, 0) });
  const c = { game: g, face() {} };
  for (let k = 0; k < 3000 && !dropped.length; k++) { AI.gleaner(E, e, c); e.pos.add(e.vel); }
  assert.ok(dropped.length && dropped[0][0] === B.wheat && dropped[0][1] === 5, 'brought both near piles: ' + JSON.stringify(dropped));
  assert.equal(E.drops[2].n, 9, 'never other items'); assert.equal(E.drops[3].n, 4, 'not beyond its reach');
  MOBS.gleaner.onInteract({ game: g, ent: e, stack: null }); assert.deepEqual(owner.got, [B.wheat, 1], 'empty hand: it gives its item back');
});

test('seat planning is spread over ticks: discovery queues, one plan per step', () => {
  const p = fakePlayer(3000, 100, { bed: [20, GROUND + 1, 20] });
  const { g } = fakeGame({ sites: [{ kind: 'empire_seat', x: 3000, z: 100, id: 4301 }, { kind: 'empire_outpost', x: 2000, z: 300, id: 4302 }], players: [p] });
  sys().load(undefined);
  for (let k = 0; k < 1100 && !EMP.EMPIRES.queue.length; k++) { g.ticks++; sys().tick(g); }
  assert.ok(EMP.EMPIRES.queue.length >= 1, 'discovery queued the sites (no plan yet)');
  const t0 = performance.now(); EMP.planQueued(g, 1); const ms = performance.now() - t0;
  for (let k = 0; k < 4; k++) EMP.planQueued(g, 1);
  assert.ok(EMP.EMPIRES.sites[4301] && EMP.EMPIRES.sites[4302]?.emp === 4301, 'the outpost serves its seat');
  console.log('empire planning step ms:', +ms.toFixed(2));
});

test('gleaner: a note block calls it for 30 s and it delivers there; dancing to a jukebox, a cave crystal shard splits it (5 min apart)', async () => {
  const THREE = await import('../vendor/three.module.js');
  const { AI } = await import('../src/registry.js');
  const { MOBS } = await import('../src/entities.js');
  const { hearNote, GLEANER } = await import('../src/mobs/empire.js');
  const { DECOR } = await import('../src/decor.js');
  const owner = { pos: new THREE.Vector3(0, 101, 0), inv: [{ id: B.wheat, n: 5 }], held() { return this.inv[0]; }, consumeHeld() { this.inv[0].n--; }, give() {} };
  const dropped = [], spawned = [];
  const E = { drops: [], list: [], dropItem(id, n, x, y, z) { dropped.push([id, n, x, y, z]); }, spawn(type, x, y, z) { const t = { type, def: MOBS[type], pos: new THREE.Vector3(x, y, z), vel: new THREE.Vector3(), ai: {} }; spawned.push(t); return t; } };
  const e = { id: 1, type: 'gleaner', def: MOBS.gleaner, pos: new THREE.Vector3(1, 102, 0), vel: new THREE.Vector3(), ai: {}, dead: 0 };
  E.list.push(e);
  const g = { player: owner, ticks: 0, world: { dim: 0 }, entities: E };
  MOBS.gleaner.onInteract({ game: g, ent: e, stack: owner.held() });
  assert.equal(hearNote(E, 0, 10, 101, 8), 1, 'it hears the note block');
  E.drops.push({ id: B.wheat, n: 3, pos: new THREE.Vector3(6, 101, 6) });
  const c = { game: g, face() {} };
  for (let k = 0; k < 600 && !dropped.length; k++) { g.ticks++; AI.gleaner(E, e, c); e.pos.add(e.vel); }
  assert.ok(dropped.length && Math.hypot(dropped[0][2] - 10.5, dropped[0][4] - 8.5) < 0.1, 'delivered at the note block');
  // dancing
  DECOR.set('0:3,101,0', { kind: 'jukebox', disc: B.disc_hush }); g.ticks = 1000 - (e.id | 0); g.ticks += 20 - (g.ticks % 20); g.ticks -= 1; g.ticks++;
  for (let k = 0; k < 40; k++) { g.ticks++; AI.gleaner(E, e, c); }
  assert.ok(e.dancing, 'dancing to the jukebox');
  owner.inv[0] = { id: B.cave_crystal_shard, n: 2 };
  MOBS.gleaner.onInteract({ game: g, ent: e, stack: owner.inv[0] });
  assert.equal(spawned.length, 1, 'it splits in two'); assert.equal(owner.inv[0].n, 1);
  MOBS.gleaner.onInteract({ game: g, ent: e, stack: owner.inv[0] }); assert.equal(spawned.length, 1, 'not again within 5 minutes');
  assert.equal(GLEANER.dupCd, 6000);
  DECOR.delete('0:3,101,0');
});

test('raiders path through rooms, doors and stairs to prey out of sight', async () => {
  const THREE = await import('../vendor/three.module.js');
  const { raidSteer, lineOfSight } = await import('../src/mobs/empire.js');
  // a closed room (walls 6x6, a door on the west side); the prey is inside, the raider outside on the east
  const w = FakeWorld.flat(B.stone, 100);
  for (let x = 0; x <= 6; x++) for (let z = 0; z <= 6; z++) for (let y = 101; y <= 104; y++) if (x === 0 || x === 6 || z === 0 || z === 6 || y === 104) w.set(x, y, z, B.cobblestone);
  w.set(0, 101, 3, 90); w.set(0, 102, 3, 91);
  const prey = { pos: new THREE.Vector3(3.5, 101, 3.5), def: { folk: true }, dead: 0 };
  const e = { pos: new THREE.Vector3(10.5, 101, 3.5), def: { raider: true }, ai: {}, raid: 'r', vai: null };
  const E = { list: [prey, e] };
  const g = { world: w, ticks: 1, player: { pos: new THREE.Vector3(100, 101, 100) } };
  assert.equal(lineOfSight(w, e.pos, prey.pos), false);
  const out = raidSteer(E, e, { game: g, target: false }, { mx: -1, mz: 0 });
  assert.ok(out && Number.isFinite(out.mx), 'steered');
  // the shared nav (corner waypoints) when the parity package is loaded, else the villagers' A* (every cell)
  const P = e.nav?.path || e.vai?.path || e.path || [];
  const via = P.some(p => p[0] === 0 && p[2] === 3) || P.some((p, i) => i > 0 && p[2] === 3 && P[i - 1][2] === 3 && Math.min(p[0], P[i - 1][0]) <= 0 && Math.max(p[0], P[i - 1][0]) >= 0);
  assert.ok(via, 'its path goes through the doorway: ' + JSON.stringify(P));
  const free = raidSteer(E, Object.assign(e, { pos: new THREE.Vector3(3.5, 101, 1.5), ai: {} }), { game: g, target: false }, { mx: 0, mz: 1 });
  assert.deepEqual(free, { mx: 0, mz: 1 }, 'in sight: its own way');
});

test('composition slots: a pillager outpost and a war camp in a composed valley render via the scene renderer and keep a gentle garrison', async () => {
  const { placeFromScene, SCENE_KIND } = await import('../src/structgen/index.js');
  const { slotAllowed } = await import('../src/structgen/empire.js');
  assert.equal(SCENE_KIND.pillager_outpost, 'empire_outpost'); assert.equal(SCENE_KIND.war_camp, 'war_camp');
  assert.ok(!slotAllowed('empire_outpost', 800, 0) && slotAllowed('empire_outpost', 800, 0, true) && slotAllowed('empire_outpost', 1300, 0));
  const T = fakeTerrain({ base: 100, amp: 2, seed: 3 });
  const r = placeFromScene({ kind: 'empire_outpost', x: 800, z: 40 }, { terrain: T, seed: SEED });
  assert.ok(r && r.plan.empire.heart, 'rendered from a slot');
  const p = fakePlayer(800, 40, {});
  const { g, E, world } = fakeGame({ players: [p] });
  sys().load(undefined);
  const slot = { kind: 'empire_outpost', x: 800, z: 40, id: 777, allowNearSpawn: true };
  const plan = placeFromScene(slot, { terrain: g.gen.st.T, seed: 1234 }).plan, b = plan.bb, list = [];
  plan.emit({ get: (x, y, z) => world.get(x, y, z), set: (x, y, z, v) => list.push([x, y, z, v]) }, b.x0, b.y0, b.z0, b.x1, b.y1, b.z1); world.setMany(list);
  assert.ok(EMP.adoptSite(g, Object.assign({ id: plan.site.id }, slot)));
  for (let k = 0; k < 2400; k++) { g.ticks += 1; sys().tick(g); }
  const band = E.list.filter(o => o.emp === plan.site.id);
  assert.ok(band.length >= 1 && band.length <= 2 && band.every(o => o.type === 'reaver' || o.type === 'cleaver'), 'a small band near spawn: ' + band.map(o => o.type));
  assert.ok(E.list.some(o => o.type === 'gleaner') && E.list.some(o => o.type === 'bellward'), 'the cages hold a gleaner and a bellward');
});

test('realm seats: Ember (the Gilded Hoard, the Ash Vale ossuary) and Void (the Shuttered Court of the Isles) seats plan, hold realm troops, and act by their nature', async () => {
  const { MOBS } = await import('../src/entities.js'); await import('../src/mobs/realm.js'); await import('../src/mobs/realm_folk.js');
  for (const t of ['cinder_thane', 'lampwraith', 'greyed_haggler', 'cinder_boar']) assert.ok(MOBS[t], t + ' exists');
  for (const [faction, dim, stone] of [['gilded_hoard', 1, B.soot_bricks], ['silt_throne_vale', 1, B.ancient_bone_block], ['shuttered_court_isles', 2, B.pale_bricks]]) {
    const s = { kind: 'realm_seat', type: 'realm_seat', x: 400, z: -300, y: dim === 1 ? 60 : 130, id: 3100 + dim, dim, faction };
    const p = PLANNERS.realm_seat(s, null, SEED), sink = new VoxelSink({ ground: () => 0, water: () => -1 }, { terrain: false }), b = p.bb; p.emit(sink, b.x0, b.y0, b.z0, b.x1, b.y1, b.z1);
    assert.equal(p.empire.faction, faction); assert.equal(p.empire.realm, dim);
    assert.ok(count(sink, stone) > 300, faction + ' built in its stone');
    assert.ok(count(sink, B.spawner_cage) >= 2 && p.empire.heart, faction + ' heart');
    if (dim === 1) assert.ok(b.y0 <= s.y - 30, 'the Ember seat stands on a plinth cut into the realm');
  }
  // live: a player in the Ember realm finds the Hoard; its garrison is realm troops; it raids only in a campaign
  const { fakeGame: fg, fakePlayer: fp } = await import('./empires-world.mjs');
  const p = fp(400, -300, { bed: [20, GROUND + 1, 20], inv: [{ id: B.iron_ingot, n: 2 }] });
  const { g, world, E } = fg({ players: [p] });
  g.sessions = new Set([{ id: 0, player: p, dim: 1 }]);
  g.worlds = [world, world]; g.ents = [E, E];
  const hoard = { kind: 'realm_seat', type: 'realm_seat', x: 400, z: -300, y: GROUND, id: 3201, dim: 1, faction: 'gilded_hoard', r: 60 };
  g.gen.st.near = (dim) => (dim === 1 ? [hoard] : []);
  sys().load(undefined);
  const plan = g.gen.st.planOf(hoard), bb = plan.bb, list = [];
  plan.emit({ get: (x, y, z) => world.get(x, y, z), set: (x, y, z, v) => list.push([x, y, z, v]) }, bb.x0, bb.y0, bb.z0, bb.x1, bb.y1, bb.z1); world.setMany(list);
  for (let t = 0; t < 24000 * 3; t += 1) { g.ticks = t; sys().tick(g); }
  const e = EMP.EMPIRES.sim.E.get(3201);
  assert.ok(e && e.realm === 1 && Math.abs(e.x - 3200) < 1, 'the Hoard reaches the overworld at 1:8');
  const band = E.list.filter(o => o.emp === 3201);
  assert.ok(band.length >= 2 && band.every(o => ['ember_haggler', 'cinder_boar', 'cinder_thane', 'lampwraith'].includes(o.type)), 'realm troops: ' + [...new Set(band.map(o => o.type))]);
  const ruler = band.find(o => o.empRuler === 3201); assert.ok(ruler && ruler.type === 'cinder_thane', 'a cinder thane holds the Hoard');
  assert.equal(e.camps.length, 0, 'no overworld camps from a realm');
  const { hourTick, EmpireSim } = await import('../src/empires/sim.js');
  const sim = new EmpireSim(), isle = sim.ensure({ id: 9, x: 0, z: 0, faction: 'shuttered_court_isles', realm: 2, noRaids: true }), h2 = sim.ensure({ id: 10, x: 800, z: 0, faction: 'gilded_hoard', realm: 1 });
  isle.army = h2.army = 300;
  const tg = [{ id: 'ham:1', kind: 'hamlet', sid: 'v1', x: 100, z: 0, y: 70, worth: 2, danger: 1 }];
  let raids = { 9: 0, 10: 0 };
  for (let h = 1; h < 24 * 10; h++) for (const v of sim.advance(h, () => ({ diff: 'normal', gates: { wake: true, raids: true }, targets: tg, power: 1 }), 1)) if (v.t === 'raid_prepare') raids[v.id]++;
  assert.deepEqual(raids, { 9: 0, 10: 0 }, 'no realm raids before the Ember realm campaign');
  for (let h = 24 * 10; h < 24 * 20; h++) for (const v of sim.advance(h, () => ({ diff: 'normal', gates: { wake: true, raids: true, campaign: true }, targets: tg, power: 1 }), 1)) if (v.t === 'raid_prepare') raids[v.id]++;
  assert.ok(raids[10] >= 1 && raids[9] === 0, 'the Hoard raids in a campaign; the isles only keep: ' + JSON.stringify(raids));
  void MOBS;
});

test('squads: raid bands move as one squad (shared src/army/squad.js); a player with followers and pets counts as stronger', async () => {
  const { powerOf } = EMP;
  const p = fakePlayer(20, 20, {}); p.pid = 'p';
  const { g, E } = fakeGame({ players: [p] });
  const alone = powerOf(p, g);
  for (let k = 0; k < 4; k++) { const f = E.spawn('hearthfolk', 22 + k, GROUND + 1, 20); f.sworn = 'p'; }
  const wolf = E.spawn('hearthfolk', 25, GROUND + 1, 25); wolf.tamed = true; wolf.owner = 'p';
  assert.ok(powerOf(p, g) > alone + 0.5, `followers and pets add power: ${alone} -> ${powerOf(p, g)}`);
  // a live raid: its members carry squad intents (the leader leads, the rest take slots or go for foes)
  const q = fakePlayer(20, 20, { bed: [20, GROUND + 1, 20], inv: [{ id: B.iron_ingot, n: 4 }] });
  const W = fakeGame({ sites: [{ kind: 'empire_seat', x: 3000, z: 100, id: 4401 }], players: [q] });
  village(W.g, 20, 20);
  sys().load(undefined);
  for (let t = 0; t < 24000 * 30 && !Object.keys(EMP.EMPIRES.live).length; t += 1) { W.g.ticks = t; sys().tick(W.g); }
  let seen = 0;
  for (let k = 0; k < 1200 && !seen; k++) { W.g.ticks++; sys().tick(W.g); seen = W.E.list.filter(o => o.sqIntent && o.emp === 4401).length; }
  assert.ok(seen > 0, 'raiders follow squad intents');
  const L = Object.values(EMP.EMPIRES.live)[0]; assert.ok(L.squad && L.squad.side === 'foe' && L.squad.order === 'attack');
});

test('mirror magus (illusioner analogue): 32 hp, blindness on the player, four short-lived mirror images', async () => {
  const THREE = await import('../vendor/three.module.js');
  const { AI } = await import('../src/registry.js'); const { MOBS } = await import('../src/entities.js'); const { MIRROR } = await import('../src/mobs/empire.js');
  assert.equal(MOBS.mirror_magus.health, 32);
  const fx = { on: {}, add(n, l, t) { this.on[n] = t; } };
  const player = { pos: new THREE.Vector3(8, 101, 0), fx };
  const spawned = [];
  const E = { list: [], spawn(type, x, y, z) { const m = { type, def: MOBS[type], pos: new THREE.Vector3(x, y, z), ai: {}, health: 1 }; spawned.push(m); return m; }, shoot() {}, projectiles: [] };
  const e = { def: MOBS.mirror_magus, pos: new THREE.Vector3(0, 101, 0), ai: { cd: 1 }, fx: { add() {} } };
  const c = { game: { player, particles: null }, target: true, dist: 8, dx: 8, dy: 0, dz: 0, face() {} };
  for (let k = 0; k < 400; k++) AI.mirror_magus(E, e, c);
  assert.equal(fx.on.blindness, MIRROR.blindTicks, 'blindness');
  assert.ok(spawned.filter(m => m.type === 'mirror_image').length >= MIRROR.images, 'mirror images');
  const img = spawned[0]; let gone = false; const E2 = { damage: () => { gone = true; } };
  for (let k = 0; k < MIRROR.imageLife + 2; k++) AI.mirror_image(E2, img, { face() {} });
  assert.ok(gone, 'images fade');
});

test('squad paths: with the shared nav service (SERVICES.nav), raiders and followers plan through doors, up stairs and round walls', async () => {
  const THREE = await import('../vendor/three.module.js');
  await import('../src/systems/parity/ai/more.js');
  const { SERVICES } = await import('../src/registry.js');
  const { steer, sharedGet } = await import('../src/army/squad.js');
  const { raidSteer } = await import('../src/mobs/empire.js');
  assert.ok(SERVICES.nav?.navigate, 'nav service');
  const w = FakeWorld.flat(B.stone, 100);
  for (let x = 0; x <= 6; x++) for (let z = 0; z <= 6; z++) for (let y = 101; y <= 104; y++) if (x === 0 || x === 6 || z === 0 || z === 6 || y === 104) w.set(x, y, z, B.cobblestone);
  w.set(0, 101, 3, 90); w.set(0, 102, 3, 91);
  // a stair up to a loft inside: two steps to y 102
  w.set(3, 101, 5, B.cobblestone); w.set(4, 101, 5, B.cobblestone); w.set(4, 102, 5, B.cobblestone);
  const g = { world: w, ticks: 1, rules: { difficulty: 'normal' }, player: { pos: new THREE.Vector3(100, 101, 100) } };
  const mk = (x, z, raid) => ({ id: Math.random(), pos: new THREE.Vector3(x, 101, z), def: { raider: true, h: 1.95 }, h: 1.95, ai: {}, raid });
  const e = mk(10.5, 3.5, 'r');
  const r = steer(g, e, 3.5, 101, 3.5, { doors: 'open' });
  assert.ok(r && e.nav?.path?.length, 'a path');
  // waypoints are corners: a segment along z = 3 crossing x = 0 goes through the door
  const through = P => (P || []).some((p, i) => i > 0 && p[2] === 3 && P[i - 1][2] === 3 && Math.min(p[0], P[i - 1][0]) <= 0 && Math.max(p[0], P[i - 1][0]) >= 0);
  assert.ok(through(e.nav.path), 'through the doorway: ' + JSON.stringify(e.nav.path));
  const shut = mk(10.5, 3.5, null); steer(g, shut, 3.5, 101, 3.5, { doors: null });
  assert.ok(!through(shut.nav?.path), 'a closed door blocks a body that cannot open it');
  // a raider hunting folk out of sight uses the same service
  const prey = { pos: new THREE.Vector3(3.5, 101, 3.5), def: { folk: true }, dead: 0 };
  g.ticks = 40; const rd = mk(10.5, 3.5, 'r'); const out = raidSteer({ list: [prey, rd] }, rd, { game: g, target: false }, { mx: -1, mz: 0 });
  assert.ok(out && rd.nav?.path?.length, 'raider path via nav');
  assert.equal(typeof sharedGet(g), 'function');
});

test('occupied castles: a holding of the nearest power, garrisoned from its post markers; slaying the lieutenant frees it', () => {
  const p = fakePlayer(1500, 0, { bed: [20, GROUND + 1, 20], inv: [{ id: B.iron_ingot, n: 4 }] });
  const { g, E } = fakeGame({ sites: [{ kind: 'empire_seat', x: 3000, z: 100, id: 4501 }], players: [p] });
  const castle = { kind: 'castle', type: 'castle', x: 1500, z: 0, y: GROUND, id: 77701, r: 75, state: 'occupied' };
  g.gen.st.near = (dim) => (dim === 0 ? [castle] : []);
  const plan = g.gen.st.planOf(castle);
  assert.ok(plan.occupied && plan.occupied.posts.length, 'the castle plan carries its garrison posts');
  sys().load(undefined);
  for (let t = 0; t < 24000 * 3; t += 1) { g.ticks = t; sys().tick(g); }
  const info = EMP.EMPIRES.sites[77701], e = EMP.EMPIRES.sim.E.get(4501);
  assert.ok(info && info.kind === 'holding' && info.emp === 4501, 'held by the nearest power');
  assert.ok(e.outposts.some(o => o.id === 77701 && o.holding), 'it counts in the empire as an outpost-like holding');
  const band = E.list.filter(o => o.emp === 4501 && !o.dead && Math.hypot(o.pos.x - 1500, o.pos.z) < 120);
  const lt = E.list.find(o => o.lieutenant === 77701);
  assert.ok(band.length >= 3 && lt, 'a garrison and its lieutenant: ' + band.map(o => o.type));
  const army = e.army; lt.dead = 1; g.events.emit('kill', lt);
  assert.ok(info.freed && !e.outposts.some(o => o.id === 77701), 'freed');
  assert.ok(g.events.log.some(x => x[0] === 'empire' && x[1] === 'freed' && x[2].id === 77701), 'the realm is told');
  assert.ok(e.army <= army && EMP.EMPIRES.arc.freed[77701]);
  const before = E.list.length; for (let k = 0; k < 800; k++) { g.ticks += 1; sys().tick(g); }
  assert.ok(E.list.length <= before, 'no new garrison after it is freed');
});

test('world arc: the world starts alive; shadow stays in the seats\' regions; light rests high and comes back', async () => {
  const { LIGHT_BASE, DORMANT_SHARE, FRONT } = await import('../src/world/arc.js');
  const A = new Arc();
  assert.ok(A.light >= 0.6 && A.shadow <= 0.1, 'alive from the first day: light ' + A.light);
  assert.ok(DORMANT_SHARE >= 0.1 && DORMANT_SHARE <= 0.15, 'dormant places are a minority');
  A.note('home'); A.note('iron');
  for (let h = 0; h < 24 * 60; h++) A.hour([{ id: 1, x: 3000, z: 0, awake: true, fallen: false }, { id: 2, x: -4000, z: 2000, awake: true, fallen: false }]);
  assert.ok(A.fronts[1].r <= FRONT.max && A.shadowAt(3000 - FRONT.max - 50, 0) === 0, 'the front is the seat\'s own region');
  assert.equal(A.shadowAt(0, 0), 0, 'the heartland is untouched');
  assert.ok(A.light >= 0.5, 'two months of awake empires do not make the world dead: light ' + A.light.toFixed(2));
  A.event('raidLost', 5); const low = A.light;
  for (let h = 0; h < 24 * 20; h++) A.hour([]);
  assert.ok(A.light > low && Math.abs(A.light - LIGHT_BASE) < 0.12, 'light drifts back toward the living world');
});

test('tick budget: periodic jobs never share a tick; planning and discovery go to idle time when the game has it', () => {
  const { jobsAt, SCHEDULE } = EMP;
  for (let t = 0; t < 24000; t++) assert.ok(jobsAt(t).length <= 1, 'tick ' + t + ': ' + jobsAt(t));
  assert.ok(SCHEDULE.length >= 9);
  const p = fakePlayer(3000, 100, { bed: [20, GROUND + 1, 20], inv: [{ id: B.iron_ingot, n: 4 }] });
  const { g } = fakeGame({ sites: [{ kind: 'empire_seat', x: 3000, z: 100, id: 4601 }], players: [p] });
  const idle = new Map(); g.idle = (fn, key) => idle.set(key, fn);
  const had = globalThis.requestIdleCallback; globalThis.requestIdleCallback = () => 0;
  try {
    sys().load(undefined);
    for (let t = 0; t < 1200; t++) { g.ticks = t; sys().tick(g); }
    assert.ok([...idle.keys()].some(k => /empires\.discover/.test(String(k))), 'discovery waits for idle time');
    assert.equal(Object.keys(EMP.EMPIRES.sites).length, 0, 'nothing planned inside a tick');
    for (const fn of idle.values()) fn(g); idle.clear();
    for (let t = 1200; t < 1300; t++) { g.ticks = t; sys().tick(g); }
    assert.ok([...idle.keys()].includes('empires.plan'), 'seat planning is an idle job');
    idle.get('empires.plan')(g);
    assert.ok(EMP.EMPIRES.sites[4601], 'planned in idle time');
  } finally { if (had) globalThis.requestIdleCallback = had; else delete globalThis.requestIdleCallback; }
});
