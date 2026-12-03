// Castle rooms (architecture pass slice 3, src/structgen/castle_rooms.js; Leif 2026-11-30: "lots of fake rooms with nothing"):
// every planned room has its furniture, every room is reachable on foot from outside the gate (test/reach.mjs), no light or
// furniture on a stair step, in the 3 cells above it, at its foot or its landing (rule 3), same seed -> same blocks.
import test from 'node:test';
import assert from 'node:assert/strict';
import { BY_NAME as B, BLOCKS } from '../src/blocks.js';
import '../src/gameplay_blocks.js';
import { castle } from './lib/castle-build.mjs';
import { reachFrom, standCell, reachedIn } from './reach.mjs';

const FURNITURE = /chest|barrel|straw_bale|bookshelf|^table$|^chair_|^stool$|cot|^bed|weapon_rack|anvil|grindstone|smithing|lectern|altar|oven|cauldron|cooking_pot|pantry_shelf|loom|cartography|campfire|bone|carpet|gold_block|pressure|spike/;
const LIGHT = /torch|lantern|candle|chandelier|campfire|glow_lamp/;
const isStair = v => !!BLOCKS[v]?.stairs;

const CASES = [
  { id: 4101, size: 'small', state: 'held' }, { id: 4102, size: 'medium', state: 'held' }, { id: 4103, size: 'large', state: 'held' },
  { id: 4104, size: 'huge', state: 'held' }, { id: 4105, size: 'medium', state: 'occupied', biome: 'forest' }, { id: 4106, size: 'large', state: 'rebuilding' },
  { id: 4107, size: 'medium', state: 'held', gothic: false, biome: 'plains' }, { id: 4108, size: 'small', state: 'held', gothic: false, biome: 'plains' },
];
const built = new Map();
const get = (c) => { const k = c.id + c.size + c.state; if (!built.has(k)) built.set(k, castle(c.id, c)); return built.get(k); };

test('every planned room has furniture for its purpose and a loot or seat marker where fitting', () => {
  for (const c of CASES) {
    const { p, get: g } = get(c);
    assert.ok(p.rooms.length >= 4, `${c.id} ${c.size}: rooms ${p.rooms.length}`);
    let bare = 0;
    for (const r of p.rooms) {
      let n = 0; const b = r.box;
      for (let x = b.x0; x <= b.x1; x++) for (let z = b.z0; z <= b.z1; z++) for (let y = b.y0; y <= b.y1; y++) { const v = g(x, y, z); if (v && FURNITURE.test(BLOCKS[v]?.name || '')) n++; }
      const need = r.kind === 'tower' ? 1 : 2;
      if (!((r.kind === 'bailey' || r.furn >= need) && n >= need)) { bare++; if (c.state === 'held' || c.state === 'occupied') assert.fail(`${c.id} ${c.size} ${c.state}: room ${r.role} (${r.kind} floor ${r.floor}) has ${r.furn} planned, ${n} built`); }
    }
    assert.ok(bare <= p.rooms.length * 0.2, `${c.id} ${c.state}: ${bare} of ${p.rooms.length} rooms lost their furniture (a collapse may take a few)`);
  }
});

test('every room is reachable on foot from the land outside the gate', () => {
  for (const c of CASES) {
    const { p, T, get: g } = get(c);
    const bb = p.bb, box = { x0: bb.x0, x1: bb.x1, z0: bb.z0, z1: bb.z1, y0: bb.y0, y1: bb.y1 };
    // a walker standing on the land outside: the end of the gate's approach, then ring points round the castle (a market stall can close one)
    const starts = [p.gateStart]; for (let a = 0; a < 16; a++) starts.push([Math.round(Math.cos(a * 0.3927) * (p.site.r + 6)), Math.round(Math.sin(a * 0.3927) * (p.site.r + 6))]);
    const seen = new Set(); let n0 = 0;
    for (const [sx, sz] of starts) { const sy = standCell(g, sx, sz, T.ground(sx, sz)); if (sy === null || seen.has(sx + ',' + sy + ',' + sz)) continue; n0++; for (const k of reachFrom(g, [sx, sy, sz], { box, max: 900000 })) seen.add(k); }
    assert.ok(n0 >= 1, `${c.id}: a walker can stand outside`);
    const lost = p.rooms.filter(r => !reachedIn(seen, r.box.x0, r.box.z0, r.box.x1, r.box.z1, r.box.y0, r.box.y1));
    assert.equal(lost.length, 0, `${c.id} ${c.size}: unreachable rooms ${lost.map(r => r.role + '@' + r.kind + r.floor).join(', ')} of ${p.rooms.length}`);
  }
});

test('no light or furniture on a stair, in the 3 cells above it, at its foot or its landing', () => {
  for (const c of CASES) {
    const { p, get: g } = get(c);
    assert.ok(p.stairRuns.length >= 3, `${c.id}: stair runs ${p.stairRuns.length}`);
    for (const run of p.stairRuns) {
      const cells = run.cells.slice();
      for (const [x, z, y] of cells) {
        for (let k = 1; k <= 3; k++) { const v = g(x, y + k, z); assert.ok(!v || !(LIGHT.test(BLOCKS[v]?.name) || FURNITURE.test(BLOCKS[v]?.name)), `${c.id} ${run.kind}: ${BLOCKS[v]?.name} ${k} above the step ${x},${y},${z}`); }
        if (run.kind === 'keep') for (let k = 1; k <= 3; k++) assert.ok(!g(x, y + k, z), `${c.id} ${run.kind}: step ${x},${y},${z} has ${BLOCKS[g(x, y + k, z)]?.name} ${k} above`);
      }
      for (const cell of [run.foot, run.landing]) if (cell) { const [x, z, y] = cell; const v = g(x, y, z); assert.ok(!v || !(LIGHT.test(BLOCKS[v]?.name) || FURNITURE.test(BLOCKS[v]?.name)), `${c.id} ${run.kind}: ${BLOCKS[v]?.name} on the foot/landing ${x},${y},${z}`); }
    }
  }
});

test('the same seed builds the same castle', () => {
  const a = castle(4102, { size: 'medium', state: 'held' }), b = castle(4102, { size: 'medium', state: 'held' });
  assert.equal(a.p.rooms.length, b.p.rooms.length);
  const A = [...a.sk.m.entries()], Bm = b.sk.m;
  assert.equal(A.length, Bm.size);
  for (const [k, v] of A) if (Bm.get(k) !== v) assert.fail('block differs at key ' + k);
});

test('a castle the dark holds has its torture room, altar room and trap room (pressure tile over a keg, a pit of spikes), and stays walkable', () => {
  for (const [id, size] of [[4120, 'large'], [4121, 'huge']]) {
    const c = castle(id, { size, state: 'occupied', biome: 'forest' }), roles = new Set(c.p.rooms.map(r => r.role));
    for (const want of ['torture', 'altar', 'trap', 'throne', 'great_hall']) assert.ok(roles.has(want), `${id} ${size}: ${want} among ${[...roles].join(',')}`);
    const trap = c.p.rooms.find(r => r.role === 'trap'), b = trap.box; let tile = 0, kegs = 0, spikes = 0;
    for (let x = b.x0; x <= b.x1; x++) for (let z = b.z0; z <= b.z1; z++) for (let y = b.y0 - 3; y <= b.y1; y++) { const n = BLOCKS[c.get(x, y, z)]?.name; if (n === 'pressure_tile') tile++; if (n === 'blastkeg') kegs++; if (n === 'dripstone_spike') spikes++; }
    assert.ok(tile >= 1 && kegs >= 1 && spikes >= 1, `${id}: tile ${tile} keg ${kegs} spikes ${spikes}`);
  }
});

test('a lived-in castle: great hall with long tables and a hearth, a throne room, kitchen, armoury and library by need; lit', () => {
  const c = castle(4121, { size: 'huge', state: 'held', biome: 'forest' }), roles = new Set(c.p.rooms.map(r => r.role));
  for (const want of ['great_hall', 'throne', 'kitchen', 'armoury', 'library', 'chapel', 'barracks', 'treasury', 'lord', 'store']) assert.ok(roles.has(want), `${want} among ${[...roles].join(',')}`);
  const hall = c.p.rooms.find(r => r.role === 'great_hall'), b = hall.box; const n = {};
  for (let x = b.x0; x <= b.x1; x++) for (let z = b.z0; z <= b.z1; z++) for (let y = b.y0; y <= b.y1 + 1; y++) { const nm = BLOCKS[c.get(x, y, z)]?.name; if (nm) n[nm] = (n[nm] || 0) + 1; }
  assert.ok(n.table >= 6 && (n.stool >= 6 || n.chair_0 + n.chair_1 + n.chair_2 + n.chair_3 >= 6), 'long tables with benches: ' + JSON.stringify(n));
  assert.ok(n.campfire >= 1 || n.smoke_oven_lit >= 1, 'a hearth');
  assert.ok((n.old_lantern || 0) + (n.chandelier || 0) + (n.candle || 0) >= 2, 'lit');
  const lit = []; for (const r of c.p.rooms.filter(q => q.kind === 'keep')) { let l = 0; const q = r.box; for (let x = q.x0; x <= q.x1; x++) for (let z = q.z0; z <= q.z1; z++) for (let y = q.y0; y <= q.y1 + 1; y++) if (LIGHT.test(BLOCKS[c.get(x, y, z)]?.name || '')) l++; if (l) lit.push(r.role); }
  assert.ok(lit.length >= c.p.rooms.filter(q => q.kind === 'keep').length * 0.8, 'lantern or candle in most keep rooms: ' + lit.length);
});
