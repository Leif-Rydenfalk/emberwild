// The Deep (src/deep): determinism, sections independent of order and cache (seamless), the bedrock floor of the
// world, an entrance from the surface walkable down past y -3000, the maze is one big web, cities have their
// roads and shafts, the civilization model gets evil deep settlements, and the time per section stays in budget.
import test from 'node:test';
import assert from 'node:assert/strict';
import '../src/gameplay_blocks.js';
import { BLOCKS, BY_NAME as B } from '../src/blocks.js';
import { WorldGen } from '../src/worldgen.js';
import * as D from '../src/deep/index.js';
import { deepCitySites, registerDeepCities, deepLootAt } from '../src/deep/living.js';
import { nodeAt } from '../src/plan3d/index.js';

const SEED = 7;
const sec = (g, cx, cy, cz) => { const s = g.generateSection(0, cx, cy, cz); return s === null ? new Uint16Array(4096) : s.uniform !== undefined ? new Uint16Array(4096).fill(s.uniform) : s; };
function world(g) {
  const m = new Map();
  return (x, y, z) => {
    const cx = Math.floor(x / 16), cy = Math.floor(y / 16), cz = Math.floor(z / 16), k = cx + ',' + cy + ',' + cz;
    let s = m.get(k); if (!s) { s = sec(g, cx, cy, cz); m.set(k, s); if (m.size > 4000) m.delete(m.keys().next().value); }
    return s[(x - cx * 16) + ((z - cz * 16) << 4) + ((y - cy * 16) << 8)];
  };
}
const solid = id => id > 0 && BLOCKS[id]?.solid !== false && !BLOCKS[id]?.liquid;
const free = id => id === 0 || BLOCKS[id]?.solid === false && !BLOCKS[id]?.liquid;

test('blocks: ids 33500-33506, cursed lights', () => {
  for (const n of ['dread_bricks', 'dread_tiles', 'dread_pillar', 'cursed_lantern', 'blood_lantern', 'deep_rock', 'dread_gilt']) assert.ok(B[n] >= 33500 && B[n] <= 33519, n);
  assert.ok(BLOCKS[B.cursed_lantern].light > 0 && BLOCKS[B.blood_lantern].light > 0);
});

test('determinism and seams: the same section from two generators, in any order, with any cache', () => {
  const a = new WorldGen(SEED), b = new WorldGen(SEED);
  const c = D.cityAt(a, 0, 0, 0) || D.cityAt(a, 1, 0, 0) || D.cityAt(a, 0, 0, 1);
  assert.ok(c, 'a city near the origin');
  const picks = [[0, -66, 0], [3, -70, -5], [Math.floor(c.x / 16), Math.floor((c.fy + 20) / 16), Math.floor(c.z / 16)], [Math.floor((c.x + c.R - 3) / 16), Math.floor(c.fy / 16), Math.floor(c.z / 16)], [-40, -200, 77], [5, -65, 5]];
  for (const p of picks) for (let dx = -1; dx <= 1; dx++) sec(b, p[0] + dx, p[1] - 1, p[2]);   // b has neighbours cached first
  for (const p of picks) assert.deepEqual(sec(a, ...p), sec(b, ...p), 'section ' + p);
  // a section never depends on which sections came before: a fresh generator per section gives the same voxels
  for (const p of picks.slice(0, 3)) assert.deepEqual(sec(new WorldGen(SEED), ...p), sec(a, ...p), 'fresh ' + p);
  // seams: a room or corridor running across a section border has its floor and air on both sides
  const get = world(a); let across = 0, match = 0;
  for (let z = 0; z < 256; z++) for (const x of [15, 31, 47, 63]) {
    const y = D.levelFloor(1) + 1;
    if (free(get(x, y, z)) && free(get(x + 1, y, z)) && free(get(x - 1, y, z))) { across++; if (solid(get(x, y - 1, z)) === solid(get(x + 1, y - 1, z))) match++; }
  }
  assert.ok(across > 30 && match / across > 0.95, `floors match across section borders: ${match}/${across}`);
});

test('the bedrock floor of the world: solid below y -1029, ragged above, nothing of the plan3d underworld below it', () => {
  const g = new WorldGen(SEED), get = world(g);
  let holes = 0, rag = 0;
  for (let x = 100; x < 132; x++) for (let z = 100; z < 132; z++) { for (let y = D.SEAL_BOT; y <= D.SEAL_SOLID; y++) if (get(x, y, z) !== B.bedrock) holes++; if (get(x, D.SEAL_TOP, z) === B.bedrock) rag++; }
  assert.equal(holes, 0, 'solid bedrock');
  assert.ok(rag > 50 && rag < 600, 'a ragged top: ' + rag);
  assert.equal(nodeAt(g, 0, -9, 0), null); assert.equal(nodeAt(g, 3, -12, -2), null);
});

test('the maze: every level is a big web of rooms and corridors, with stair wells down and many themes', () => {
  const g = new WorldGen(SEED), N = 48, themes = new Set();
  for (const k of [0, 37, 180]) {
    let openCells = 0, stairs = 0; const seen = new Set(), st = [];
    for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) { const c = D.cellAt(g, k, i, j); if (!c.solid) openCells++; themes.add(c.theme); if (D.stairAt(g, k, i, j)) stairs++; }
    // the largest web over open edges (flood from every unseen open cell)
    let best = 0;
    for (let i0 = 0; i0 < N; i0++) for (let j0 = 0; j0 < N; j0++) {
      if (seen.has(i0 + ',' + j0) || D.cellAt(g, k, i0, j0).solid) continue;
      let n = 1; seen.add(i0 + ',' + j0); st.push([i0, j0]);
      while (st.length) {
        const [i, j] = st.pop(), c = D.cellAt(g, k, i, j);
        for (const [m, di, dj] of [[1, 1, 0], [2, -1, 0], [4, 0, 1], [8, 0, -1]]) { const a = i + di, b = j + dj; if (!(c.e & m) || a < 0 || b < 0 || a >= N || b >= N || seen.has(a + ',' + b)) continue; seen.add(a + ',' + b); st.push([a, b]); n++; }
      }
      best = Math.max(best, n);
    }
    assert.ok(openCells / (N * N) > 0.9, 'open cells ' + openCells);
    assert.ok(best / openCells > 0.6, `one web: ${best}/${openCells} cells joined at level ${k}`);
    assert.ok(stairs > 40, 'stair wells ' + stairs);
  }
  assert.ok(themes.size >= 8, 'themes ' + [...themes]);
});

test('an entrance from the surface: a hidden stair walkable from the ground to below y -3000, a door at every level', () => {
  const g = new WorldGen(SEED), es = D.entrancesAround(g, 0, 0, 2500);
  assert.ok(es.length >= 2, 'entrances within 2500: ' + es.length);
  const e = es[0], get = world(g);
  assert.ok(['shrine', 'castle', 'hall', 'tower', 'manor'].includes(e.host) || e.hostType === 'ruin', 'host ' + e.host);
  assert.ok(e.yBot <= -3000, 'reaches ' + e.yBot);
  // the mouth: open to the sky at the ground, a step down inside it
  const c = g.col(e.x, e.z); assert.equal(e.yTop, c.h);
  let top = 0; for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) if (free(get(e.x + dx, e.yTop + 1, e.z + dz)) && free(get(e.x + dx, e.yTop + 2, e.z + dz))) top++;
  assert.ok(top >= 20, 'open mouth ' + top);
  // walk the helix: for every y from the top down to -3000, the outer-ring step of that turn is solid with two free above
  let bad = 0, n = 0, doors = 0;
  for (let y = e.yTop - 1; y >= -3010; y--) {
    let ok = false;
    for (let dz = -2; dz <= 2 && !ok; dz++) for (let dx = -2; dx <= 2 && !ok; dx++) {
      if (Math.max(Math.abs(dx), Math.abs(dz)) !== 2 || !D.isStep(dx, dz, y, e.ph)) continue;
      ok = solid(get(e.x + dx, y, e.z + dz)) && free(get(e.x + dx, y + 1, e.z + dz)) && free(get(e.x + dx, y + 2, e.z + dz));
    }
    n++; if (!ok) bad++;
    if (D.isDeepY(y) && y === D.levelFloor(D.levelOfY(y)) && free(get(e.x + 3, y + 1, e.z)) && free(get(e.x + 3, y + 2, e.z)) && free(get(e.x + 4, y + 1, e.z))) doors++;
  }
  assert.equal(bad, 0, `steps without footing or headroom: ${bad}/${n}`);
  assert.ok(doors >= 120, 'doors into the levels: ' + doors);
  // through the bedrock floor of the world
  assert.ok(free(get(e.x + 1, D.SEAL_SOLID, e.z + 1)) || solid(get(e.x + 1, D.SEAL_SOLID, e.z + 1)) && get(e.x + 1, D.SEAL_SOLID, e.z + 1) !== B.bedrock, 'the shaft pierces the bedrock');
});

test('cities: a domed city with towers, a lit market, roads to its neighbours, a shaft to the city below; in the civilization model', () => {
  const g = new WorldGen(SEED); let cities = 0, roads = 0, below = 0;
  for (let gx = -3; gx <= 3; gx++) for (let gz = -3; gz <= 3; gz++) { const c = D.cityAt(g, gx, 0, gz); if (!c) continue; cities++; const L = D.cityLinks(g, c); roads += L.roads.length; if (L.shaft.yBot < c.fy - 300) below++; }
  assert.ok(cities >= 15 && roads >= cities, `cities ${cities}, roads ${roads}`);
  assert.ok(below >= 3, 'shafts down to the city below ' + below);
  const c = D.cityAt(g, 0, 0, 1) || D.cityAt(g, 1, 0, 1), get = world(g);
  let tower = 0, lights = 0, air = 0;
  for (let x = c.x - 40; x <= c.x + 40; x += 1) for (let z = c.z - 40; z <= c.z + 40; z += 4) for (let y = c.fy + 1; y < c.fy + 40; y += 2) { const v = get(x, y, z); if (v === B.dread_bricks || v === B.dread_pillar) tower++; if (v === B.cursed_lantern || v === B.soul_brazier) lights++; if (v === 0) air++; }
  assert.ok(tower > 300 && air > 5000 && lights > 3, `towers ${tower}, air ${air}, lights ${lights}`);
  const { sites, roads: edges } = deepCitySites(g, -2000, -2000, 2000, 2000, 2);
  assert.ok(sites.length >= 10 && sites.every(s => (s.flags & 32) && (s.flags & 64) && s.y < -1000), 'evil deep settlements');
  assert.ok(edges.length >= sites.length * 0.5, 'tunnels as roads ' + edges.length);
  const S = { n: 0, rows: [], add(o) { this.rows.push(o); return this.n++; } }, R = { e: [], add(a, b) { this.e.push([a, b]); } };
  registerDeepCities(S, R, g, { x0: -1500, z0: -1500, x1: 1500, z1: 1500, levels: 1 });
  assert.ok(S.n > 3 && R.e.length > 0 && S.rows.every(r => r.flags === 96 && r.y < -1000));
  const loot = deepLootAt(g, c.x + 3, c.fy + 1, c.z + 3); assert.ok(loot && loot.table === 'deep_city' && loot.ctx.tier >= 2);
});

test('variety: caverns, abysses with lava floors and bridges, great shafts; deeper is the same endless world', () => {
  const g = new WorldGen(SEED);
  const F = D.featuresNear(g, -1500, D.levelFloor(200), -1500, 1500, D.LEVEL0_Y, 1500);
  assert.ok(F.caverns.length >= 10, 'caverns ' + F.caverns.length);
  assert.ok(F.abysses.length >= 1, 'abysses ' + F.abysses.length);
  assert.ok(F.shafts.filter(s => s.kind === 'great_shaft').length >= 10, 'great shafts');
  const far = D.featuresNear(g, 50000, -60000, 50000, 52000, -58000, 52000);
  assert.ok(far.caverns.length && far.cities.length + far.roads.length > 0, 'the deep goes on far below and far out');
});

test('performance: a deep section in budget, the seal and the levels cheap', () => {
  const g = new WorldGen(SEED);
  for (let i = 0; i < 20; i++) sec(g, i, -70, 3);   // warm up
  const t0 = performance.now(); let n = 0;
  for (const cy of [-66, -67, -90, -160, -230, -400]) for (let cx = 10; cx < 18; cx++) for (let cz = -4; cz < 4; cz++) { sec(g, cx, cy, cz); n++; }
  const ms = (performance.now() - t0) / n;
  assert.ok(ms < 4, `ms per deep section ${ms.toFixed(2)}`);
});
