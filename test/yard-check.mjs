// The farmstead yard checks shared by test/yard.test.mjs (synthetic slopes, a few real homesteads) and
// test/yard-land.slow.mjs (many homesteads on the real land of several worlds): no floating or buried fence, nothing
// floating, every path solid underfoot, no overlap, every gate and door reached on foot from the house door, a lane out.
import assert from 'node:assert/strict';
import { BY_NAME as B, BLOCKS } from '../src/blocks.js';
import '../src/gameplay_blocks.js';
import { PLANNERS } from '../src/structgen/index.js';
import { fakeTerrain } from '../src/structgen/terrain.js';
import { VoxelSink } from '../src/structgen/sim.js';
import { DIRS } from '../src/structgen/core.js';
import { SITE_RULES } from '../src/siterules.js';

export const SEED = 4321;
export const slope = (ax, az, base = 120) => ({ ground: (x, z) => base + Math.floor(x * ax + z * az), water: () => -1, biome: () => 'plains' });
export const pond = () => { const T = fakeTerrain({ base: 120, amp: 3, seed: 5 }); return { ground: (x, z) => Math.hypot(x - 18, z + 4) < 7 ? 116 : T.ground(x, z), water: (x, z) => (Math.hypot(x - 18, z + 4) < 7 ? 119 : -1), biome: () => 'plains' }; };
export const TERRAINS = [
  ...[0, 1, 2, 3, 4, 5, 6, 7].map(i => fakeTerrain({ base: 120, amp: 2 + i * 1.5, seed: 11 + i, hill: i & 1 ? { x: (i % 5) * 6 - 12, z: (i % 3) * 8 - 8, r: 30 + i * 4, h: 4 + i * 2 } : null, biome: ['plains', 'forest', 'meadow', 'pine_taiga'][i & 3] })),
  slope(0.2, 0.05), slope(-0.35, 0.1), slope(0.1, 0.5), slope(0, -0.7), pond(),
];
export const FENCE = new Set([B.oak_fence, B.oak_fence_gate_00, B.oak_fence_gate_01, B.oak_fence_gate_10, B.oak_fence_gate_11].filter(v => v !== undefined));
export const isGate = v => !!BLOCKS[v]?.gate;
export const isDoor = v => /door/.test(BLOCKS[v]?.name || '');

export function build(T, id, o = {}) {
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
export const pass = v => v === 0 || v === -1 || isGate(v) || isDoor(v) || (BLOCKS[v] && (!BLOCKS[v].solid || BLOCKS[v].liquid));
export const standOn = v => v > 0 && BLOCKS[v]?.solid && !BLOCKS[v].liquid && !FENCE.has(v) && !isDoor(v);
// a walker 2 high: steps one block up or down, opens gates and doors, never climbs a fence
export function walk(sink, from, R = 40) {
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
export const doorOf = h => { const [dx, dz] = DIRS[h.door]; return [dx ? (dx > 0 ? h.x1 : h.x0) : (h.x0 + h.x1) >> 1, h.y + 1, dz ? (dz > 0 ? h.z1 : h.z0) : (h.z0 + h.z1) >> 1]; };

export function check(T, id, o = {}) {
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


// the homesteads (and burned farmsteads) of a world nearest its origin, as a new world (siteRules 2) would place them
export async function landHomesteads(seed, n) {
  const { WorldGen } = await import('../src/worldgen.js'), { worldTerrain } = await import('../src/structgen/terrain.js');
  SITE_RULES.v = 2; const g = new WorldGen(seed), found = [];
  try {
    for (let r = 0; r < 20 && found.length < n; r++) for (let gx = -r; gx <= r && found.length < n; gx++) for (let gz = -r; gz <= r && found.length < n; gz++) {
      if (Math.max(Math.abs(gx), Math.abs(gz)) !== r) continue;
      const s = g.st._cell('wayside', gx, gz); if (s && (s.kind === 'homestead' || s.kind === 'burned_farmstead')) found.push(s);
    }
  } finally { SITE_RULES.v = 0; }
  return { T: worldTerrain(g), sites: found };
}
