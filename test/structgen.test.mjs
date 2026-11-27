// structgen: determinism, section clipping == full build, collision-free layouts, terrain adaptation
// bounds, performance (plan < 20 ms, per-section query < 1 ms) and uniqueness (no two instances alike).
import test from 'node:test';
import assert from 'node:assert/strict';
import { BY_NAME as B, BLOCKS, ITEMS, BED } from '../src/blocks.js';
import '../src/gameplay_blocks.js';
import { PLANNERS, planFor, placeFromScene, ELEMENTS } from '../src/structgen/index.js';
import { Plan, Occ, box } from '../src/structgen/core.js';
import { levelSite } from '../src/structgen/arch.js';
import { bsp } from '../src/structgen/dungeon.js';
import { Rand } from '../src/structgen/core.js';
import { fakeTerrain } from '../src/structgen/terrain.js';
import { VoxelSink } from '../src/structgen/sim.js';
import { storyFor } from '../src/structgen/story.js';

const SEED = 1234;
const KINDS = Object.keys(PLANNERS);
const UNDER = { mine: 26, dungeon: 18 };
function site(kind, id, T, o = {}) {
  const s = { type: kind, kind, x: o.x ?? 0, z: o.z ?? 0, id, living: !!o.living, r: { settlement: 44, village_ruin: 44, mine: 70 }[kind] || 30 };
  s.y = T.ground(s.x, s.z) - (UNDER[kind] || 0);
  return s;
}
const terrainFor = (id, hill = true) => fakeTerrain({ base: 120, amp: 4 + (id % 5), seed: id, hill: hill ? { x: (id % 7) - 3, z: (id % 5) - 2, r: 50 + (id % 30), h: 6 + (id % 12) } : null, biome: ['plains', 'forest', 'pine_taiga', 'dark_forest', 'desert', 'savanna', 'meadow'][id % 7] });
// emit a plan over its bounding box, section by section (16^3), into a sink
function emitSections(plan, sink) {
  const b = plan.bb; let n = 0;
  for (let cx = Math.floor(b.x0 / 16); cx <= Math.floor(b.x1 / 16); cx++) for (let cz = Math.floor(b.z0 / 16); cz <= Math.floor(b.z1 / 16); cz++)
    for (let cy = Math.floor(b.y0 / 16); cy <= Math.floor(b.y1 / 16); cy++) { plan.emit(sink, cx * 16, cy * 16, cz * 16, cx * 16 + 15, cy * 16 + 15, cz * 16 + 15); n++; }
  return n;
}
function digest(sink) {
  const keys = [...sink.m.keys()].sort((a, b) => a - b);
  let h = 2166136261;
  for (const k of keys) { const v = sink.m.get(k); h = Math.imul(h ^ (k % 1e9), 16777619); h = Math.imul(h ^ v, 16777619); }
  return (h >>> 0).toString(16) + ':' + keys.length;
}

test('determinism: the same site plans and builds identically; seeds and ids change it', () => {
  for (const kind of KINDS) {
    const T = terrainFor(7);
    const a = new VoxelSink(T), b = new VoxelSink(T), c = new VoxelSink(T);
    const core = (p, sink) => { for (let cx = -1; cx <= 1; cx++) for (let cz = -1; cz <= 1; cz++) p.emit(sink, cx * 16, p.bb.y0, cz * 16, cx * 16 + 15, p.bb.y1, cz * 16 + 15); };
    core(PLANNERS[kind](site(kind, 77, T), T, SEED), a);
    core(PLANNERS[kind](site(kind, 77, T), T, SEED), b);
    core(PLANNERS[kind](site(kind, 78, T), T, SEED), c);
    assert.equal(digest(a), digest(b), kind + ' deterministic');
    assert.notEqual(digest(a), digest(c), kind + ' differs by id');
  }
});

test('section clipping equals the full build (one big query vs 16^3 sections vs columns)', () => {
  for (const kind of ['castle', 'settlement', 'village_ruin', 'manor', 'mine', 'dungeon', 'tower', 'hall', 'homestead', 'battlefield', 'siege_camp', 'plague_pit']) {
    const T = terrainFor(11);
    const p = PLANNERS[kind](site(kind, 31, T), T, SEED), b = p.bb;
    const full = new VoxelSink(T), secs = new VoxelSink(T), cols = new VoxelSink(T);
    p.emit(full, b.x0, b.y0, b.z0, b.x1, b.y1, b.z1);
    emitSections(p, secs);
    for (let cx = Math.floor(b.x0 / 16); cx <= Math.floor(b.x1 / 16); cx++) for (let cz = Math.floor(b.z0 / 16); cz <= Math.floor(b.z1 / 16); cz++) p.emit(cols, cx * 16, b.y0, cz * 16, cx * 16 + 15, b.y1, cz * 16 + 15);
    assert.equal(digest(secs), digest(full), kind + ': sections == full');
    assert.equal(digest(cols), digest(full), kind + ': columns == full');
    assert.ok(full.m.size > 50, kind + ' builds something');
  }
});


test('terrain adaptation: levelled platform, foundations to the ground, bounded blend margin', () => {
  // steep synthetic slope
  const T = { ground: (x, z) => 100 + Math.floor(x * 0.6) + Math.floor(z * 0.25), water: () => -1, biome: () => 'plains' };
  const p = new Plan({ id: 1, kind: 'test', x: 0, z: 0 }, T), y = 103, m = 3;
  levelSite(p, -5, -4, 5, 4, y, { margin: m, clear: 6, top: B.grass, found: () => B.cobblestone });
  const s = new VoxelSink(T);
  p.emit(s, -40, 40, -40, 40, 200, 40);
  for (let x = -5; x <= 5; x++) for (let z = -4; z <= 4; z++) {
    const g = T.ground(x, z);
    for (let q = Math.min(g, y); q <= y; q++) assert.notEqual(s.get(x, q, z), 0, 'solid from ground to floor at ' + x + ',' + z);
    for (let q = y + 1; q <= y + 6; q++) assert.equal(s.get(x, q, z), 0, 'clear above floor');
  }
  // nothing changes outside footprint + margin; inside the margin the surface lies between floor and ground
  for (const [k, v] of s.m) {
    const yy = (k % 2048) - 1024, z = Math.floor(k / 2048) % 8192 - 4096, x = Math.floor(k / 16777216) - 4096;
    const d = Math.max(-5 - x, x - 5, -4 - z, z - 4, 0);
    assert.ok(d <= m, 'write outside margin at ' + x + ',' + z);
    void v; void yy;
  }
  for (let x = -5 - m; x <= 5 + m; x++) for (let z = -4 - m; z <= 4 + m; z++) {
    const d = Math.max(-5 - x, x - 5, -4 - z, z - 4); if (d <= 0) continue;
    let top = -1; for (let q = 160; q > 60; q--) if (s.get(x, q, z) !== 0) { top = q; break; }
    const g = T.ground(x, z);
    assert.ok(top >= Math.min(g, y) - 1 && top <= Math.max(g, y), `margin height bounded at ${x},${z}: ${top} vs g ${g} y ${y}`);
  }
  // a whole castle on a hill: every tower and wall stands on something (no floating base)
  const T2 = terrainFor(3), c = PLANNERS.castle(site('castle', 303, T2), T2, SEED), s2 = new VoxelSink(T2);
  emitSections(c, s2);
  for (const t of c.pieces.filter(q => q.tag === 'tower' || q.tag === 'keep')) {
    const cx = (t.x0 + t.x1) >> 1, cz = (t.z0 + t.z1) >> 1;
    for (const [x, z] of [[t.x0, cz], [t.x1, cz], [cx, t.z0], [cx, t.z1]]) assert.notEqual(s2.get(x, t.y0 - 1, z), 0, 'tower/keep base supported');
  }
});


// signature of an instance: its authored blocks relative to the site centre
function signature(kind, id) {
  const T = terrainFor(id), s = site(kind, id, T), p = PLANNERS[kind](s, T, SEED), sink = new VoxelSink(T, { terrain: false });
  const b = p.bb; p.emit(sink, b.x0, b.y0, b.z0, b.x1, b.y1, b.z1);
  const cells = new Set(), hist = new Map(); let h = 2166136261;
  const keys = [...sink.m.keys()].sort((a, c) => a - c);
  for (const k of keys) {
    const v = sink.m.get(k); if (!v) continue;
    const yy = (k % 2048) - 1024, z = Math.floor(k / 2048) % 8192 - 4096, x = Math.floor(k / 16777216) - 4096;
    cells.add((x - s.x) + ',' + (yy - s.y) + ',' + (z - s.z));
    hist.set(v, (hist.get(v) || 0) + 1);
    h = Math.imul(h ^ (x - s.x + 512) ^ ((z - s.z + 512) << 10) ^ ((yy - s.y + 512) << 20), 16777619); h = Math.imul(h ^ v, 16777619);
  }
  return { hash: h >>> 0, cells, hist };
}
const jaccard = (a, b) => { let i = 0; for (const k of a) if (b.has(k)) i++; return i / (a.size + b.size - i || 1); };
const cosine = (a, b) => { let d = 0, na = 0, nb = 0; for (const [k, v] of a) { d += v * (b.get(k) || 0); na += v * v; } for (const v of b.values()) nb += v * v; return d / Math.sqrt(na * nb || 1); };

test('stories: lore-driven, mostly ruined, living rare; story flags reach the build', () => {
  let living = 0, n = 0; const fates = {};
  for (let i = 0; i < 400; i++) { const st = storyFor('castle', new Rand(i, 3), { ruined: false }); n++; if (st.living) living++; fates[st.fate] = (fates[st.fate] || 0) + 1; assert.ok(st.lines.length > 0); }
  assert.ok(living / n < 0.15, 'living castles are rare: ' + living);
  assert.ok(Object.keys(fates).length >= 4, 'several fates: ' + JSON.stringify(fates));
  // a living hamlet has a hearth bell, beds and one station per house; a dead one has none of the bell
  const T = terrainFor(9);
  const sv = new VoxelSink(T); emitSections(PLANNERS.settlement(site('settlement', 4242, T, { living: true }), T, SEED), sv);
  const count = (s, id) => { let c = 0; for (const v of s.m.values()) if (v === id) c++; return c; };
  assert.equal(count(sv, B.hearth_bell), 1, 'hearth bell at the centre');
  assert.ok(BED[0].reduce((a, id) => a + count(sv, id), 0) >= 2 && BED[0].reduce((a, id) => a + count(sv, id), 0) === BED[1].reduce((a, id) => a + count(sv, id), 0), 'two-block beds for villagers');
  const sd = new VoxelSink(T); emitSections(PLANNERS.village_ruin(site('village_ruin', 4242, T), T, SEED), sd);
  assert.equal(count(sd, B.hearth_bell), 0, 'no hearth bell in a dead village');
});

test('scene elements: every kind declares a composable element and can be placed from a scene', () => {
  const T = terrainFor(2);
  for (const kind of KINDS) {
    assert.ok(ELEMENTS[kind] && ELEMENTS[kind].footprint && ELEMENTS[kind].relations, kind + ' element');
    const r = placeFromScene({ kind, x: 64, z: -32 }, { terrain: T, seed: SEED });
    assert.ok(r && r.plan.ops.length > 0, kind + ' placed');
    assert.equal(planFor(r.site, T, SEED), r.plan, 'cached');
  }
});


// ---- underground: every recorded way down reaches its deepest rooms ----
function reach(sink, from, targets, limit = 24) {
  const pass = (v) => { if (v === 0) return true; const d = BLOCKS[v]; return !!d && (!d.solid || d.shape !== 'cube' || !d.opaque || v === B.gravel || d.liquid); };
  let x0 = from[0], x1 = from[0], z0 = from[2], z1 = from[2], y0 = from[1], y1 = from[1];
  for (const t of targets) { x0 = Math.min(x0, t[0]); x1 = Math.max(x1, t[0]); z0 = Math.min(z0, t[2]); z1 = Math.max(z1, t[2]); y0 = Math.min(y0, t[1]); }
  x0 -= limit; x1 += limit; z0 -= limit; z1 += limit; y0 -= 4; y1 += 2;
  const key = (x, y, z) => ((x - x0) * (z1 - z0 + 1) + (z - z0)) * (y1 - y0 + 1) + (y - y0);
  const seen = new Uint8Array((x1 - x0 + 1) * (z1 - z0 + 1) * (y1 - y0 + 1)), q = [from];
  seen[key(...from)] = 1;
  while (q.length) {
    const [x, y, z] = q.pop();
    for (const [a, b, c] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) {
      const nx = x + a, ny = y + b, nz = z + c;
      if (nx < x0 || nx > x1 || ny < y0 || ny > y1 || nz < z0 || nz > z1) continue;
      const k = key(nx, ny, nz); if (seen[k]) continue;
      if (!pass(sink.get(nx, ny, nz))) continue;
      seen[k] = 1; q.push([nx, ny, nz]);
    }
  }
  // a target is a room centre, which may hold a cage or a table: standing next to it counts
  const near = t => { for (let a = -1; a <= 1; a++) for (let c = -1; c <= 1; c++) for (let b = 0; b <= 1; b++) { const x = t[0] + a, y = t[1] + b, z = t[2] + c; if (x >= x0 && x <= x1 && y >= y0 && y <= y1 && z >= z0 && z <= z1 && seen[key(x, y, z)]) return true; } return false; };
  return targets.filter(t => !near(t));
}






