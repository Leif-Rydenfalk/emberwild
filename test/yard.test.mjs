// Farmsteads as modules (Leif 2026-12-03: "each part of the structure its own system and module ... all of the fences and
// farms with proper rules and entrances and paths and things connected together. no floating fences"): over many seeds
// and slopes, in worlds made since siteRules 2, a homestead's yard has no floating or buried fence, nothing floating,
// no two modules overlapping, every gate and door reachable on foot from the house door, a lane out, the same build
// every time; worlds from before keep their homesteads.
import test from 'node:test';
import assert from 'node:assert/strict';
import { BY_NAME as B, BLOCKS } from '../src/blocks.js';
import '../src/gameplay_blocks.js';
import { PLANNERS } from '../src/structgen/index.js';
import { fakeTerrain } from '../src/structgen/terrain.js';
import { VoxelSink } from '../src/structgen/sim.js';
import { DIRS } from '../src/structgen/core.js';
import { MODULES } from '../src/structgen/yard.js';
import { SITE_RULES } from '../src/siterules.js';

const SEED = 4321;
const slope = (ax, az, base = 120) => ({ ground: (x, z) => base + Math.floor(x * ax + z * az), water: () => -1, biome: () => 'plains' });
const pond = () => { const T = fakeTerrain({ base: 120, amp: 3, seed: 5 }); return { ground: (x, z) => Math.hypot(x - 18, z + 4) < 7 ? 116 : T.ground(x, z), water: (x, z) => (Math.hypot(x - 18, z + 4) < 7 ? 119 : -1), biome: () => 'plains' }; };
const TERRAINS = [
  ...[0, 1, 2, 3, 4, 5, 6, 7].map(i => fakeTerrain({ base: 120, amp: 2 + i * 1.5, seed: 11 + i, hill: i & 1 ? { x: (i % 5) * 6 - 12, z: (i % 3) * 8 - 8, r: 30 + i * 4, h: 4 + i * 2 } : null, biome: ['plains', 'forest', 'meadow', 'pine_taiga'][i & 3] })),
  slope(0.2, 0.05), slope(-0.35, 0.1), slope(0.1, 0.5), slope(0, -0.7), pond(),
];
const FENCE = new Set([B.oak_fence, B.oak_fence_gate_00, B.oak_fence_gate_01, B.oak_fence_gate_10, B.oak_fence_gate_11].filter(v => v !== undefined));
const isGate = v => !!BLOCKS[v]?.gate;
const isDoor = v => /door/.test(BLOCKS[v]?.name || '');

function build(T, id, o = {}) {
  SITE_RULES.v = o.rules ?? 2;
  try {
    const s = o.site ? { ...o.site } : { type: 'wayside', kind: o.kind || 'homestead', x: 0, z: 0, id, living: o.living ?? true, r: 16, foot: 34, vacant: !!o.vacant, starter: !!o.starter };
    s.y = T.ground(s.x, s.z);
    const plan = PLANNERS[s.kind](s, T, SEED), sink = new VoxelSink(T), b = plan.bb;
    for (let cx = Math.floor(b.x0 / 16); cx <= Math.floor(b.x1 / 16); cx++) for (let cz = Math.floor(b.z0 / 16); cz <= Math.floor(b.z1 / 16); cz++)
      for (let cy = Math.floor(b.y0 / 16); cy <= Math.floor(b.y1 / 16); cy++) plan.emit(sink, cx * 16, cy * 16, cz * 16, cx * 16 + 15, cy * 16 + 15, cz * 16 + 15);
    return { plan, sink, yard: plan.yard };
  } finally { SITE_RULES.v = 0; }
}
const pass = v => v === 0 || v === -1 || isGate(v) || isDoor(v) || (BLOCKS[v] && (!BLOCKS[v].solid || BLOCKS[v].liquid));
const standOn = v => v > 0 && BLOCKS[v]?.solid && !BLOCKS[v].liquid && !FENCE.has(v) && !isDoor(v);
// a walker 2 high: steps one block up or down, opens gates and doors, never climbs a fence
function walk(sink, from, R = 40) {
  const seen = new Set(), q = [from], key = (x, y, z) => x + ',' + y + ',' + z;
  seen.add(key(...from));
  while (q.length) {
    const [x, y, z] = q.pop();
    for (const [a, b] of DIRS) {
      const nx = x + a, nz = z + b; if (Math.abs(nx - from[0]) > R || Math.abs(nz - from[2]) > R) continue;
      for (const dy of [0, 1, -1]) {
        const ny = y + dy;
        if (!pass(sink.get(nx, ny, nz)) || !pass(sink.get(nx, ny + 1, nz)) || !standOn(sink.get(nx, ny - 1, nz))) continue;
        if (dy === 1 && !pass(sink.get(x, y + 2, z))) continue;
        if (dy === -1 && !pass(sink.get(nx, y + 1, nz))) continue;
        const k = key(nx, ny, nz); if (seen.has(k)) continue;
        seen.add(k); q.push([nx, ny, nz]);
      }
    }
  }
  return seen;
}
const doorOf = h => { const [dx, dz] = DIRS[h.door]; return [dx ? (dx > 0 ? h.x1 : h.x0) : (h.x0 + h.x1) >> 1, h.y + 1, dz ? (dz > 0 ? h.z1 : h.z0) : (h.z0 + h.z1) >> 1]; };

function check(T, id, o = {}) {
  const { sink, yard } = build(T, id, o), tag = `terrain ${o.t} id ${id} ${o.kind || 'homestead'}${o.vacant ? ' vacant' : ''}${o.starter ? ' starter' : ''}`;
  assert.ok(yard, tag + ': a yard was composed');
  const h = yard.o.house, mods = yard.mods;
  // no overlap: footprints apart, and off the house's ground
  for (const m of mods) {
    assert.ok(m.x0 > h.x1 + 2 || m.x1 < h.x0 - 2 || m.z0 > h.z1 + 2 || m.z1 < h.z0 - 2, `${tag}: ${m.name} on the house`);
    for (const n of mods) if (n !== m) assert.ok(m.x0 > n.x1 || m.x1 < n.x0 || m.z0 > n.z1 || m.z1 < n.z0, `${tag}: ${m.name} overlaps ${n.name}`);
  }
  // fences and gates: on solid ground or on a fence, nothing of the land over them; everything authored in the yard rests on something
  const inHouse = (x, z) => x >= h.x0 - 3 && x <= h.x1 + 3 && z >= h.z0 - 3 && z <= h.z1 + 3;
  const S = new Map();
  for (const [x, y, z, v] of sink.authored()) if (!inHouse(x, z) && yard.inYard(x, z)) S.set(x + ',' + y + ',' + z, [x, y, z, v]);
  for (const [x, y, z, v] of S.values()) if (FENCE.has(v)) {
    const below = sink.get(x, y - 1, z), above = sink.get(x, y + 1, z);
    assert.ok(standOn(below) || FENCE.has(below), `${tag}: floating fence at ${x},${y},${z} over ${BLOCKS[below]?.name ?? below}`);
    assert.ok(![B.grass, B.dirt, B.stone].includes(above), `${tag}: buried fence at ${x},${y},${z}`);
  }
  const grounded = new Set(), stack = [];
  for (const [k, [x, y, z]] of S) { const bk = x + ',' + (y - 1) + ',' + z, below = sink.get(x, y - 1, z); if (below !== 0 && !S.has(bk)) { grounded.add(k); stack.push([x, y, z]); } }
  while (stack.length) { const [x, y, z] = stack.pop(); for (const [a, b, c] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) { const k = (x + a) + ',' + (y + b) + ',' + (z + c); if (S.has(k) && !grounded.has(k)) { const v = S.get(k)[3]; if (v === 0) continue; grounded.add(k); stack.push([x + a, y + b, z + c]); } } }
  for (const [k, [x, y, z, v]] of S) if (v !== 0 && !grounded.has(k)) assert.fail(`${tag}: ${BLOCKS[v]?.name} floats at ${k}`);
  // every cell of every path (the front step at the house included): solid underfoot, never hollow beneath
  for (const k of new Set(yard.paths.flat())) {
    if (yard.own[k] === -4 && h.entrance?.stair) continue;   // the front step is the approach's last stair: the house built it
    const x = yard.X0 + ((k / yard.N) | 0), z = yard.Z0 + k % yard.N, y = yard.Y[k], v = sink.get(x, y, z), u = sink.get(x, y - 1, z);
    assert.ok(standOn(v) && standOn(u), `${tag}: path at ${x},${y},${z} is ${BLOCKS[v]?.name ?? v} over ${BLOCKS[u]?.name ?? u}`);
  }
  // a living home's fields and pens are fenced all round (the gate included)
  if (yard.o.living) for (const m of mods) if (m.def.fenced) {
    let n = 0, ring = 0;
    for (let x = m.x0; x <= m.x1; x++) for (let z = m.z0; z <= m.z1; z++) if (x === m.x0 || x === m.x1 || z === m.z0 || z === m.z1) { ring++; if (FENCE.has(sink.get(x, m.y + 1, z))) n++; }
    assert.equal(n, ring, `${tag}: ${m.name} fenced ${n}/${ring}`);
  }
  // every gate, shed door and work side is reached on foot from the house's door, and so is the lane out
  // (an empty home's door may be barred: then the walk starts on its front step)
  const seen = walk(sink, yard.o.living ? doorOf(h) : [yard.start.x, yard.start.h + 1, yard.start.z], 48);
  const reached = (x, z, y0) => { for (let y = y0 - 2; y <= y0 + 3; y++) if (seen.has(x + ',' + y + ',' + z)) return true; return false; };
  for (const m of mods) {
    assert.ok(reached(m.gate[0], m.gate[1], m.y + 1), `${tag}: ${m.name}'s way in at ${m.gate} not reached from the door`);
    if (m.door && yard.o.living) assert.ok(reached(m.door[0], m.door[1], m.y + 1), `${tag}: the shed's door not reached`);
  }
  if (yard.exit !== undefined) { const ex = yard.X0 + ((yard.exit / yard.N) | 0), ez = yard.Z0 + yard.exit % yard.N; assert.ok(reached(ex, ez, yard.at(ex, ez) + 1), `${tag}: the lane out not reached`); }
  return { mods: mods.map(m => m.name), lane: yard.exit !== undefined };
}

test('farmsteads over many seeds and slopes: no floating or buried fence, nothing floats, no overlap, every gate reached on foot', () => {
  const count = {}; let lanes = 0, n = 0, fields = 0, gentle = 0, gentleFields = 0;
  TERRAINS.forEach((T, t) => {
    for (let i = 0; i < 6; i++) {
      const r = check(T, 9000 + t * 31 + i, { t });
      for (const m of r.mods) count[m] = (count[m] || 0) + 1;
      n++; if (r.lane) lanes++; if (r.mods.includes('field')) fields++;
      if (t < 4) { gentle++; if (r.mods.includes('field')) gentleFields++; }
    }
  });
  console.log('  modules over', n, 'farmsteads:', JSON.stringify(count), 'lanes', lanes);
  assert.ok(gentleFields >= gentle * 0.8, `fields on gentle land: ${gentleFields}/${gentle}`);
  for (const k of ['field', 'pen', 'well', 'woodpile', 'shed', 'garden', 'hay', 'lamp']) assert.ok(count[k] > 0, k + ' never placed');
  assert.ok(lanes >= n * 0.7, `a lane out of most yards: ${lanes}/${n}`);
});

test('vacant, starter and burned farmsteads keep the same rules', () => {
  for (let i = 0; i < 6; i++) {
    const T = TERRAINS[i];
    check(T, 7100 + i, { t: i, vacant: true, living: false });
    const st = check(T, 7200 + i, { t: i, starter: true });
    if (i < 3) assert.ok(st.mods.includes('field') && st.mods.includes('woodpile'), 'a starter farmstead shows a field and a woodpile');
    check(T, 7300 + i, { t: i, kind: 'burned_farmstead', living: false });
    check(T, 7400 + i, { t: i, living: false });
  }
});

test('a farmstead is the same every time; another id another yard; the field chest and the pen beasts are marked', () => {
  const T = TERRAINS[2], digest = sink => { let h = 2166136261; for (const k of [...sink.m.keys()].sort((a, b) => a - b)) { h = Math.imul(h ^ (k % 1e9), 16777619); h = Math.imul(h ^ sink.m.get(k), 16777619); } return h >>> 0; };
  const a = build(T, 8801), b = build(T, 8801), c = build(T, 8802);
  assert.equal(digest(a.sink), digest(b.sink));
  assert.notEqual(digest(a.sink), digest(c.sink));
  let chests = 0, beasts = 0;
  for (let i = 0; i < 10; i++) { const { plan } = build(TERRAINS[i % 4], 8900 + i); for (const m of plan.markers.values()) { if (m.scene === 'farm') chests++; if (m.t === 'spawn') beasts++; } }
  assert.ok(chests >= 4 && beasts >= 3, `chests ${chests}, beasts ${beasts}`);
});

test('every module declares its footprint, rules and generator; worlds before siteRules 2 keep the old homestead', () => {
  for (const [name, d] of Object.entries(MODULES)) { assert.equal(typeof d.size, 'function', name); assert.equal(typeof d.gen, 'function', name); assert.ok(d.maxRise >= 1, name); assert.ok(Array.isArray(d.band), name); }
  const old = build(TERRAINS[0], 8801, { rules: 1 });
  assert.equal(old.yard, undefined, 'old worlds: no yard composer');
});

test('on the real land of a world (seed 42): the same rules for its homesteads', { timeout: 300000 }, async () => {
  const { WorldGen } = await import('../src/worldgen.js'), { worldTerrain } = await import('../src/structgen/terrain.js');
  SITE_RULES.v = 2;
  const g = new WorldGen(42), found = [];
  try { for (let gx = -8; gx < 8 && found.length < 5; gx++) for (let gz = -8; gz < 8 && found.length < 5; gz++) { const s = g.st._cell('wayside', gx, gz); if (s && s.kind === 'homestead') found.push(s); } } finally { SITE_RULES.v = 0; }
  assert.ok(found.length >= 3);
  const T = worldTerrain(g); let mods = 0;
  for (const s of found) mods += check(T, s.id, { site: s, t: 'seed42@' + s.x + ',' + s.z, living: s.living }).mods.length;
  assert.ok(mods >= found.length * 2, 'modules on real land: ' + mods);
});
