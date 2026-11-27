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

test('seats: plan < 20 ms, sections < 1 ms on average; the cells are reachable from the great hall', () => {
  const times = [];
  for (let i = 0; i < 12; i++) { const T = fakeTerrain({ base: 120, amp: 5, seed: i + 60 }), s = { kind: 'empire_seat', type: 'empire_seat', x: 0, z: 0, id: 9000 + i, r: 30 }; const t0 = performance.now(); PLANNERS.empire_seat(s, T, SEED); times.push(performance.now() - t0); }
  times.sort((a, c) => a - c); const med = times[6];
  const { T, p } = seat(3), b = p.bb, arr = new Uint16Array(4096);
  let ox = 0, oy = 0, oz = 0; const sink = { set: (x, y, z, v) => { arr[(x - ox) + ((z - oz) << 4) + ((y - oy) << 8)] = v; }, get: (x, y, z) => arr[(x - ox) + ((z - oz) << 4) + ((y - oy) << 8)] };
  let n = 0, t0 = 0;
  for (let pass = 0; pass < 2; pass++) { n = 0; t0 = performance.now(); for (let cx = Math.floor(b.x0 / 16); cx <= Math.floor(b.x1 / 16); cx++) for (let cz = Math.floor(b.z0 / 16); cz <= Math.floor(b.z1 / 16); cz++) for (let cy = Math.floor(b.y0 / 16); cy <= Math.floor(b.y1 / 16); cy++) { ox = cx * 16; oy = cy * 16; oz = cz * 16; arr.fill(0); p.emit(sink, ox, oy, oz, ox + 15, oy + 15, oz + 15); n++; } }
  const avg = (performance.now() - t0) / n;
  console.log('empire seat perf:', JSON.stringify({ planMedianMs: +med.toFixed(2), sectionAvgMs: +avg.toFixed(3), sections: n }));
  assert.ok(med < 20, 'plan median ' + med);
  assert.ok(avg < 1, 'section avg ' + avg);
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
const homeAt = (x, z, worth = 1.4) => ({ id: 'home:' + x, kind: 'home', x, z, y: 70, worth, danger: 0 });
function run(sim, days, ctx) { const ev = []; const h0 = sim.hour; for (let h = h0 + 1; h <= h0 + days * 24; h++) for (const v of sim.advance(h, () => ctx(h), 1)) ev.push(Object.assign({ h }, v)); return ev; }

test('strategy: armies grow over days, the home is noticed, camps step toward it, a raid is prepared, warned, then spoils an empty home', () => {
  const sim = new EmpireSim(), e = sim.ensure({ id: 7, x: 3000, z: 0, faction: 'hexwright_conclave' });
  const armies = [];
  const ev = run(sim, 16, h => { if (h % 24 === 0) armies.push(e.army + (e.raid?.soldiers || 0)); return { diff: 'normal', gates: { wake: true, raids: true }, targets: [homeAt(80, 40)], power: 0.4, shadow: 0.1, spawn: { x: 0, z: 0 }, homes: [{ x: 80, z: 40 }] }; });
  const t = k => ev.filter(v => v.t === k);
  assert.ok(armies[5] > armies[0] && armies[10] > armies[5] - 30, 'the army grows: ' + armies.join(','));
  assert.ok(t('notice').length >= 1 && t('notice')[0].target.kind === 'home');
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

test('perf and persistence: 8 empires x 30 days in a few ms per day; save/load continues identically', () => {
  const mk = () => { const s = new EmpireSim(); for (let i = 0; i < 8; i++) s.ensure({ id: 100 + i, x: 3000 + i * 900, z: (i - 4) * 1500, faction: FACTION_KEYS[i & 3] }); return s; };
  const ctx = () => ({ diff: 'hard', gates: { wake: true, raids: true, campaign: true }, targets: [homeAt(50, 50, 2), { id: 'ham:a', kind: 'hamlet', x: 900, z: -400, y: 80, worth: 1.2, danger: 0.4 }], power: 1, shadow: 0.3, spawn: { x: 0, z: 0 }, homes: [{ x: 50, z: 50 }] });
  const a = mk(), t0 = performance.now(); run(a, 30, ctx); const ms = performance.now() - t0;
  assert.ok(ms / 30 < 20, 'per simulated day ' + (ms / 30).toFixed(2) + ' ms');
  const b = mk(); run(b, 12, ctx); const saved = JSON.parse(JSON.stringify(b.save()));
  const c = new EmpireSim(); c.load(saved);
  run(b, 6, ctx); run(c, 6, ctx);
  assert.deepEqual(JSON.parse(JSON.stringify(c.save())), JSON.parse(JSON.stringify(b.save())), 'a loaded world goes on exactly as the one that kept running');
  console.log('empire sim perf:', JSON.stringify({ msPerDay8: +(ms / 30).toFixed(3) }));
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
const sys = () => SYSTEMS.find(s => s.name === 'empires');
function drive(g, ticks, step = 1, each) { for (let k = 0; k < ticks; k += step) { g.ticks += step; sys().tick(g); each?.(); } }

test('live: raid waves spawn near the home, killing them wins (hero, elixirs, banners down) and costs the empire', () => {
  const p = fakePlayer(20, 20, { bed: [20, GROUND + 1, 20], inv: [{ id: B.iron_ingot, n: 4 }] });
  const { g, E } = fakeGame({ sites: [{ kind: 'empire_seat', x: 3000, z: 100, id: 4242 }], players: [p] });
  sys().load(undefined);
  let started = false;
  for (let t = 0; t < 24000 * 30 && !started; t += 20) { g.ticks = t; sys().tick(g); started = Object.keys(EMP.EMPIRES.live).length > 0; }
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

test('live: peaceful and doMobSpawning off spawn nothing; mobGriefing off places no banners and corrupts nothing', () => {
  for (const [diff, rules] of [['peaceful', {}], ['normal', { doMobSpawning: false }], ['normal', { mobGriefing: false }]]) {
    const p = fakePlayer(20, 20, { bed: [20, GROUND + 1, 20], inv: [{ id: B.iron_ingot, n: 4 }] });
    const { g, E, world } = fakeGame({ sites: [{ kind: 'empire_seat', x: 3000, z: 100, id: 4243 }], players: [p], diff, rules });
    sys().load(undefined);
    for (let t = 0; t < 24000 * 18; t += 20) { g.ticks = t; sys().tick(g); }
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
  drive(g, 1200, 20);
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
  drive(g, 400, 20);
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
  for (let t = 0; t < 24000 * 4; t += 20) { g.ticks = t; sys().tick(g); }
  const e = EMP.EMPIRES.sim.E.get(4245), info = EMP.EMPIRES.sites[4245];
  assert.ok(e && e.woke >= 0 && e.army > 0 && e.heart, 'awake with an army, its heart whole');
  const garrison = E.list.filter(o => o.emp === 4245 && !o.dead);
  assert.ok(garrison.length >= 4, 'a garrison: ' + garrison.length);
  assert.ok(garrison.some(o => o.type === 'warlord' && o.empRuler === 4245), 'the ruler holds the seat');
  assert.ok(garrison.some(o => o.type === 'gloom_magus'), 'dark mages');
  p.pos.x = info.heart[0]; p.pos.z = info.heart[2];
  world.set(...info.heart, 0);
  for (let k = 0; k < 40; k++) { g.ticks += 20; sys().tick(g); }
  assert.ok(!e.heart && !e.fallen, 'the heart is broken');
  const ruler = E.list.find(o => o.empRuler === 4245); ruler.dead = 1; g.events.emit('kill', ruler);
  assert.ok(e.fallen && EMP.EMPIRES.arc.counts.fallen === 1, 'the empire falls');
});
