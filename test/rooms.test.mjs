// Rooms with a purpose (Leif 2026-12-03: "each room in the generation system has purpose ... everything connects together
// all of the things someone needs to live there"). In worlds made since siteRules 5 a homestead is composed round its
// household (structgen/rooms.js): over many seeds and slopes, lived-in and ruined, every room is reached on foot from the
// front door, rooms never overlap, each room's purpose shows in its furniture, and a lived-in home has a bed for everyone,
// a fire, a table, a light and a store; the same house every time; worlds from before keep their houses.
import test from 'node:test';
import assert from 'node:assert/strict';
import { TERRAINS, build } from './yard-check.mjs';
import { checkHouse } from './rooms-check.mjs';
import { ROOMS, household, programFor, layoutFloors } from '../src/structgen/rooms.js';
import { Rand } from '../src/structgen/core.js';

test('homesteads over many seeds and slopes: every room reached from the door, every need met in the house', () => {
  let houses = 0, living = 0, people = 0, beds = 0; const purposes = {};
  TERRAINS.forEach((T, t) => {
    for (let i = 0; i < 8; i++) for (const live of [true, false]) {
      const id = 9000 + t * 31 + i, { plan, sink } = build(T, id, { rules: 5, living: live, t });
      for (const d of plan.dwellings) if (d.household) {
        const r = checkHouse(d, sink, plan, `terrain ${t} id ${id} ${live ? 'lived-in' : 'ruin'}`);
        houses++; if (live) { living++; people += r.n; beds += r.beds; }
        for (const q of d.rooms) if (q.purpose) purposes[q.purpose] = (purposes[q.purpose] || 0) + 1;
      }
    }
  });
  console.log(`  ${houses} houses (${living} lived in, ${people} people, ${beds} beds); rooms: ${JSON.stringify(purposes)}`);
  assert.ok(houses >= 200, 'houses: ' + houses);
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
