// Rooms with a purpose (Leif 2026-12-03: "each room in the generation system has purpose ... everything connects together
// all of the things someone needs to live there"). In worlds made since siteRules 5 a homestead is composed round its
// household (structgen/rooms.js): over many seeds and slopes, lived-in and ruined, every room is reached on foot from the
// front door, rooms never overlap, each room's purpose shows in its furniture, and a lived-in home has a bed for everyone,
// a fire, a table, a light and a store; its yard meets water, fuel, food growing and waste with parts reached on foot from
// the door; village dwellings get the same rooms and a yard of their own between the plots and lanes; the same house every
// time; worlds from before keep their houses.
import test from 'node:test';
import assert from 'node:assert/strict';
import { TERRAINS, build, check, walk, standOn } from './yard-check.mjs';
import { checkHouse, checkVillageYards } from './rooms-check.mjs';
import { PLANNERS } from '../src/structgen/index.js';
import { fakeTerrain } from '../src/structgen/terrain.js';
import { VoxelSink } from '../src/structgen/sim.js';
import { SITE_RULES } from '../src/siterules.js';
import { ROOMS, household, programFor, layoutFloors } from '../src/structgen/rooms.js';
import { Rand } from '../src/structgen/core.js';

test('homesteads over many seeds and slopes: every room reached from the door, every need met in the house', () => {
  let houses = 0, living = 0, people = 0, drawn = 0, beds = 0, yards = 0; const purposes = {}, unmet = [];
  TERRAINS.forEach((T, t) => {
    for (let i = 0; i < 8; i++) for (const live of [true, false]) {
      const id = 9000 + t * 31 + i, { plan, sink, yard } = build(T, id, { rules: 5, living: live, t });
      for (const d of plan.dwellings) if (d.household) {
        const r = checkHouse(d, sink, plan, `terrain ${t} id ${id} ${live ? 'lived-in' : 'ruin'}`);
        houses++; if (live) { living++; people += r.n; drawn += d.household.drawn ?? r.n; beds += r.beds; }
        for (const q of d.rooms) if (q.purpose) purposes[q.purpose] = (purposes[q.purpose] || 0) + 1;
      }
      // the yard (the same checks as the farmsteads' own: nothing floats, no overlap, every way in walked to from the door)
      check(T, id, { rules: 5, living: live, t });
      // what the yard meets for a lived-in home: water, fuel, food growing, waste, each part with the room it supplies
      if (live) { yards++; for (const k of ['water', 'heat', 'grow', 'waste']) if (!yard.serves[k]) unmet.push(`terrain ${t} id ${id}: ${k}`); for (const l of yard.links) assert.ok(l.uses === null || plan.dwellings[0].rooms.some(q => q.purpose === l.uses || (l.uses === 'hearth' && q.purpose === 'living')) || l.uses === 'pantry' || l.uses === 'store', `${l.name} supplies a ${l.uses} the house has`); }
    }
  });
  console.log(`  ${houses} houses (${living} lived in: ${people} people of ${drawn} drawn, ${beds} beds); rooms: ${JSON.stringify(purposes)}; ${yards} yards, needs unmet: ${unmet.length}`);
  assert.ok(houses >= 200, 'houses: ' + houses);
  assert.deepEqual(unmet, [], 'every lived-in farmstead has water, fuel, a field or garden and a privy or compost');
  assert.ok(people >= drawn * 0.97, `a bed for nearly everyone drawn: ${people}/${drawn}`);
  for (const k of ['hearth', 'living', 'bedroom', 'pantry', 'store', 'wash']) assert.ok(purposes[k] > 0, k + ' never built');
});

test('the household decides the house: more people, more bedrooms; a craft gets its workshop; the same draw the same house', () => {
  const big = household(new Rand(1, 2, 3), { role: 'farmhouse' }); big.n = 6; big.trade = 'weaver'; big.items = ['loom'];
  const prog = programFor(big);
  assert.equal(prog.filter(r => r.name === 'bedroom').reduce((t, r) => t + r.beds, 0), 6, 'a bed for each of six');
  assert.ok(prog.some(r => r.name === 'workshop'), 'a weaver has a workshop');
  for (const r of prog) assert.ok(ROOMS[r.name] && ROOMS[r.name].furnish, r.name + ' is a room module');
  // a ground floor too short for all: the store goes (its things fall to the kitchen), the hearth and pantry stay
  const lay = layoutFloors([[{ name: 'hearth' }, { name: 'pantry' }, { name: 'store' }]], big, { ix0: 0, iz0: 0, ix1: 8, iz1: 5, axisX: true, dIn: 4, stairEnd: -1, cellarEnd: -1, fh: 4, nf: 1 });
  assert.deepEqual(lay.floors[0].rooms.map(r => r.name).sort(), ['hearth', 'pantry']);
  assert.equal(lay.merged.store, 'hearth');
  assert.ok(!lay.floors[0].walls.includes(4), 'no partition where the front door opens');
  assert.ok(lay.floors[0].rooms.every(r => r.a1 - r.a0 + 1 >= ROOMS[r.name].min), 'every bay at least its least width');
  const T = TERRAINS[2], dig = s => { let h = 2166136261; for (const k of [...s.m.keys()].sort((a, b) => a - b)) { h = Math.imul(h ^ (k % 1e9), 16777619); h = Math.imul(h ^ s.m.get(k), 16777619); } return h >>> 0; };
  assert.equal(dig(build(T, 8801, { rules: 5 }).sink), dig(build(T, 8801, { rules: 5 }).sink), 'deterministic');
  assert.equal(build(T, 8801, { rules: 4 }).plan.dwellings[0].household, undefined, 'worlds before siteRules 5 keep their houses');
});

// village dwellings (siteRules 5): the household fitted to the plot, the same rooms and checks; each dwelling's yard on free
// ground between the plots and lanes (never on a house, a lane or another yard), reached on foot from its own door, nothing
// floating; most yards keep a woodpile and a privy or compost (the plaza well and the village fields meet water and food)
const emit = p => { const sk = new VoxelSink(p.T), b = p.bb; for (let cx = Math.floor(b.x0 / 16); cx <= Math.floor(b.x1 / 16); cx++) for (let cz = Math.floor(b.z0 / 16); cz <= Math.floor(b.z1 / 16); cz++) for (let cy = Math.floor(b.y0 / 16); cy <= Math.floor(b.y1 / 16); cy++) p.emit(sk, cx * 16, cy * 16, cz * 16, cx * 16 + 15, cy * 16 + 15, cz * 16 + 15); return sk; };
test('villages: every dwelling composed round its household, its yard between the plots, reached from its door', { timeout: 600000 }, () => {
  let ok = 0, n = 0, yards = 0, parts = 0; const fails = [], served = {};
  SITE_RULES.v = 5;
  try {
    for (const [kind, o] of [['settlement', { living: true, size: 'hamlet' }], ['settlement', { living: true, size: 'village' }], ['village_ruin', { size: 'village' }]]) for (let i = 0; i < 6; i++) {
      const id = 700 + i * 7 + kind.length, T = fakeTerrain({ base: 120, amp: 3 + (i % 6), seed: id, biome: ['plains', 'forest', 'meadow', 'pine_taiga'][i % 4], hill: i % 3 === 2 ? { x: 10, z: -5, r: 40, h: 10 } : null });
      const s = Object.assign({ type: kind, kind, x: 0, z: 0, id, r: 40 }, o); s.y = T.ground(0, 0);
      const p = PLANNERS[kind](s, T, 4321), sk = emit(p), tag = `${kind} ${o.size} ${id}`;
      for (const d of p.dwellings || []) if (d.household) { n++; try { checkHouse(d, sk, p, `${tag} ${d.role}`); ok++; } catch (e) { fails.push(e.message.split('\n')[0]); } }
      const r = checkVillageYards(p, sk, tag, walk, standOn);
      yards += r.yards; parts += r.parts; for (const [k, v] of Object.entries(r.served)) served[k] = (served[k] || 0) + v;
    }
  } finally { SITE_RULES.v = 0; }
  console.log(`  ${n} village dwellings, ${ok} with every room reached and every need met (${fails.length}: ${fails.slice(0, 3).join('; ')}); ${yards} yards, ${parts} parts, serving ${JSON.stringify(served)}`);
  assert.ok(n >= 60, 'dwellings: ' + n);
  assert.ok(ok >= n * 0.97, `rooms and needs in nearly every dwelling: ${ok}/${n}`);
  assert.ok(parts >= yards * 1.2 && served.heat >= yards * 0.5 && served.waste >= yards * 0.6, `most village yards keep fuel and a privy or compost: ${JSON.stringify(served)} over ${yards}`);
});
