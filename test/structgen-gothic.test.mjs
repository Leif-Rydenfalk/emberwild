// Gothic castles (src/structgen/gothic.js; Leif 2026-11-29 "sharp spire roofs and dark catholic vibe"): a crown of needle
// spires, pinnacles and lit pointed windows on a sheer crag, an arched ramp down round the crag, watch spires on rock
// needles, a dark wood of pines (dead trees round a dark castle), a chapel with a needle belfry in the estate.
import test from 'node:test';
import assert from 'node:assert/strict';
import { BY_NAME as B } from '../src/blocks.js';
import '../src/gameplay_blocks.js';
import { PLANNERS } from '../src/structgen/index.js';
import { Plan } from '../src/structgen/core.js';
import { fakeTerrain } from '../src/structgen/terrain.js';
import { VoxelSink } from '../src/structgen/sim.js';
import { spire, gothicMats, roseWindow } from '../src/structgen/gothic.js';
import { makePalette } from '../src/structgen/palette.js';
import { Rand } from '../src/structgen/core.js';

const SEED = 1234;
const castle = (id, o = {}) => {
  const T = fakeTerrain({ base: 130, amp: 5, seed: id, hill: { x: 0, z: 0, r: 60, h: 10 }, biome: o.biome || 'forest' });
  const s = Object.assign({ type: 'castle', kind: 'castle', x: 0, z: 0, id, size: 'medium', state: 'held', living: true, r: 45, y: T.ground(0, 0), estate: true }, o);
  const p = PLANNERS.castle(s, T, SEED), sk = new VoxelSink(T), b = p.bb;
  for (let cx = Math.floor(b.x0 / 16); cx <= Math.floor(b.x1 / 16); cx++) for (let cz = Math.floor(b.z0 / 16); cz <= Math.floor(b.z1 / 16); cz++) p.emit(sk, cx * 16, b.y0, cz * 16, cx * 16 + 15, b.y1, cz * 16 + 15);
  const n = {}; for (const v of sk.m.values()) n[v] = (n[v] || 0) + 1;
  return { T, s, p, sk, n, c: (id2) => n[id2] || 0 };
};

test('a gothic castle: a crown of needle spires over the wards, pinnacles, slate, lit windows where it is held', () => {
  const { s, p, c } = castle(4100);
  assert.ok(p.gothic, 'forest castles are gothic');
  const sp = p.pieces.filter(q => q.tag === 'spire');
  assert.ok(sp.length >= 5, 'spires: ' + sp.length);
  const ward = p.ramp[0][2], tip = Math.max(...sp.map(q => q.y1));
  assert.ok(tip - ward >= 40, 'the great spire rises 40+ over the ward: ' + (tip - ward));
  const towers = p.pieces.filter(q => q.tag === 'tower');
  assert.ok(towers.length >= 4);
  assert.ok(c(B.slate_tiles) > 400 && c(B.iron_bars) > 40, `slate ${c(B.slate_tiles)}, spikes ${c(B.iron_bars)}`);
  assert.ok(c(B.yellow_stained_glass) > 10 && c(B.old_lantern) > 10, `lit glass ${c(B.yellow_stained_glass)}, lanterns ${c(B.old_lantern)}`);
  assert.equal(p.palette.R.name, 'slate');
  void s;
});

test('it crowns a sheer crag, reached by an arched ramp that winds down to the land', () => {
  const { T, p, sk } = castle(4100);
  const pts = p.ramp, top = pts[0][2], end = pts[pts.length - 1];
  assert.ok(top - T.ground(0, 70) >= 10 || top - T.ground(70, 0) >= 10, 'the ward stands well over the land');
  assert.ok(end[2] <= T.ground(end[0], end[1]) + 2, 'the ramp reaches the ground: deck ' + end[2] + ' ground ' + T.ground(end[0], end[1]));
  for (let i = 1; i < pts.length; i++) assert.ok(pts[i - 1][2] - pts[i][2] <= 1, 'never more than one step down');
  // the deck is solid under every point and the ramp's piers stand on the ground
  for (const [x, z, y] of pts) assert.ok(sk.get(x, y, z) > 0, 'deck at ' + [x, y, z]);
  // a sheer face: some column on the crag's brink drops 8+ blocks within two blocks outward
  let sheer = 0;
  const b = p.bb;
  for (let x = b.x0; x <= b.x1; x += 3) {
    let z = 0; while (z > b.z0 && sk.get(x, top, z) !== 0) z--;   // walk north from the centre at ward level till the air
    if (z <= b.z0 + 2) continue;
    let d = top; while (d > top - 40 && sk.get(x, d, z - 2) === 0) d--;
    if (top - d >= 8) sheer++;
  }
  assert.ok(sheer >= 3, 'sheer cliff columns: ' + sheer);
});

test('the land round it: watch spires on rock needles, a dark pine wood; dead trees and bones round a dark castle', () => {
  let watch = 0, pines = 0;
  for (const id of [4100, 4101, 4102, 4103]) { const { p } = castle(id); pines += p.pines || 0; watch += p.pieces.filter(q => q.tag === 'spire' && Math.hypot((q.x0 + q.x1) / 2, (q.z0 + q.z1) / 2) > 40).length; }
  assert.ok(watch >= 2, 'watch spires: ' + watch);
  assert.ok(pines >= 60, 'pines: ' + pines);
  const d = castle(5203, { dark: true, state: 'occupied', living: false, biome: 'dark_forest' });
  assert.ok(d.p.gothic && d.p.palette.stoneK === 'dusk');
  assert.ok(d.c(B.duskwood_log) > 50, 'dead trees: ' + d.c(B.duskwood_log));
});

test('the estate goes gothic too: slate roofs, a chapel with a belfry needle, a graveyard', () => {
  const { p, c } = castle(4100);
  const types = p.estate.places.map(q => q.type);
  assert.ok(types.includes('chapel'), types.join(','));
  assert.ok(c(B.gravestone) >= 6, 'gravestones: ' + c(B.gravestone));
});

test('desert forts stay flat-roofed and classic; site.gothic forces either way', () => {
  const des = castle(4100, { biome: 'desert' });
  assert.ok(!des.p.gothic && des.p.palette.R.name === 'flat');
  const off = castle(4100, { gothic: false });
  assert.ok(!off.p.gothic && !off.p.ramp);
});

test('the pieces: a spire is a hollow lit shaft under a needle ending in a spike; a rose window is a disc of glass', () => {
  const T = fakeTerrain({ base: 120, amp: 0 }), plan = new Plan({ id: 1, x: 0, z: 0, kind: 'test' }, T);
  const P = makePalette(new Rand(1, 2), 'forest', { living: true, flags: {}, age: 'pristine' }, { roof: 'slate', stone: 'dusk' }), M = gothicMats(P, true);
  const tip = spire(plan, { cx: 0, cz: 0, y: 121, h: 24, r: 2, P, M, seed: 3, roofH: 16 });
  roseWindow(plan, 10, 140, 0, true, 2, P, true);
  const sk = new VoxelSink(T), b = plan.bb; plan.emit(sk, b.x0, b.y0, b.z0, b.x1, b.y1, b.z1);
  assert.equal(sk.get(0, tip, 0), B.iron_bars, 'a spike on the tip');
  assert.equal(sk.get(0, 130, 0), 0, 'hollow inside');
  assert.ok([...sk.m.values()].filter(v => v === B.yellow_stained_glass).length >= 8, 'tall lit windows');
  assert.ok(sk.get(0, 121 + 24 + 10, 0) > 0 && sk.get(3, 121 + 24 + 10, 0) === 0, 'the needle narrows');
  let glass = 0; for (let a = -2; a <= 2; a++) for (let q = -2; q <= 2; q++) { const v = sk.get(10 + a, 140 + q, 0); if (/stained_glass/.test(String(Object.keys(B).find(k => B[k] === v)))) glass++; }
  assert.ok(glass >= 8, 'rose glass ' + glass);
});
