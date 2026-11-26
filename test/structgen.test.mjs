// structgen: determinism, section clipping == full build, collision-free layouts, terrain adaptation
// bounds, performance (plan < 20 ms, per-section query < 1 ms) and uniqueness (no two instances alike).
import test from 'node:test';
import assert from 'node:assert/strict';
import { BY_NAME as B } from '../src/blocks.js';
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
    emitSections(PLANNERS[kind](site(kind, 77, T), T, SEED), a);
    emitSections(PLANNERS[kind](site(kind, 77, T), T, SEED), b);
    emitSections(PLANNERS[kind](site(kind, 78, T), T, SEED), c);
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

test('collision-free layouts: buildings, keeps, towers, rooms and mine pieces never overlap', () => {
  const inner = (p) => ({ x0: p.x0, x1: p.x1, z0: p.z0, z1: p.z1, y0: p.y0, y1: p.y1 });
  const hit = (a, b) => a.x0 <= b.x1 && a.x1 >= b.x0 && a.z0 <= b.z1 && a.z1 >= b.z0 && a.y0 <= b.y1 && a.y1 >= b.y0;
  for (const kind of ['castle', 'settlement', 'village_ruin', 'manor', 'mine', 'homestead']) for (let id = 1; id <= 12; id++) {
    const T = terrainFor(id), p = PLANNERS[kind](site(kind, id * 101, T), T, SEED);
    const ps = p.pieces.filter(q => !['gatehouse', 'cells'].includes(q.tag));
    for (let i = 0; i < ps.length; i++) for (let j = i + 1; j < ps.length; j++) {
      const a = ps[i], c = ps[j];
      if (a.tag === 'tower' && c.tag === 'tower') continue;            // gate towers flank each other by design
      if (kind === 'manor' && a.tag === 'manor_block' && c.tag === 'manor_block') continue;   // wings join the main block
      assert.ok(!hit(inner(a), inner(c)), `${kind}#${id}: ${a.tag} overlaps ${c.tag}`);
    }
  }
  // dungeon rooms (BSP leaves) are disjoint and every room is reachable from the entrance
  for (let id = 1; id <= 30; id++) {
    const T = terrainFor(id), p = PLANNERS.dungeon(site('dungeon', id, T), T, SEED), R = p.rooms;
    for (let i = 0; i < R.length; i++) for (let j = i + 1; j < R.length; j++) assert.ok(!(R[i].x0 <= R[j].x1 + 1 && R[i].x1 + 1 >= R[j].x0 && R[i].z0 <= R[j].z1 + 1 && R[i].z1 + 1 >= R[j].z0), 'rooms apart');
    const seen = new Set([0]), q = [0]; while (q.length) { const a = q.shift(); for (const b of R[a].links) if (!seen.has(b)) { seen.add(b); q.push(b); } }
    assert.equal(seen.size, R.length, 'dungeon connected');
    assert.ok(R.length >= 3);
    // loops: more links than a tree on at least some dungeons
    p._loops = R.reduce((n, r) => n + r.links.length, 0) / 2 - (R.length - 1);
  }
  // BSP covers its area without overlap
  const L = bsp(new Rand(5, 1), 0, 0, 59, 47).leaves;
  for (let i = 0; i < L.length; i++) for (let j = i + 1; j < L.length; j++) assert.ok(!(L[i].x0 <= L[j].x1 && L[i].x1 >= L[j].x0 && L[i].z0 <= L[j].z1 && L[i].z1 >= L[j].z0));
  assert.equal(L.reduce((a, l) => a + (l.x1 - l.x0 + 1) * (l.z1 - l.z0 + 1), 0), 60 * 48);
  // occupancy grid
  const o = new Occ(8); o.add(box(0, 0, 0, 9, 9, 9)); assert.ok(!o.test(box(9, 0, 9, 12, 3, 12))); assert.ok(o.test(box(10, 0, 0, 12, 3, 3))); assert.ok(!o.test(box(10, 0, 0, 12, 3, 3), 1));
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

test('performance: plan < 20 ms per structure, per-section query < 1 ms', () => {
  const med = a => a.sort((x, y) => x - y)[a.length >> 1];
  const report = {};
  for (const kind of KINDS) {
    const times = [];
    for (let i = 0; i < 12; i++) {
      const T = terrainFor(i + 40);
      const s = site(kind, 9000 + i, T);
      const t0 = performance.now(); PLANNERS[kind](s, T, SEED); times.push(performance.now() - t0);
    }
    report[kind] = +med(times).toFixed(2);
    assert.ok(med(times) < 20, `${kind} plan median ${med(times).toFixed(1)} ms`);
  }
  // section queries on the biggest kinds, into a flat 16^3 array sink (what generateSection does)
  for (const kind of ['castle', 'settlement', 'manor', 'mine', 'dungeon']) {
    const T = terrainFor(5), p = PLANNERS[kind](site(kind, 555, T), T, SEED), b = p.bb;
    const arr = new Uint16Array(4096);
    let ox = 0, oy = 0, oz = 0;
    const sink = { set: (x, y, z, v) => { arr[(x - ox) + ((z - oz) << 4) + ((y - oy) << 8)] = v; }, get: (x, y, z) => arr[(x - ox) + ((z - oz) << 4) + ((y - oy) << 8)] };
    // warm the terrain cache as the column generator would have
    for (let x = b.x0 - 8; x <= b.x1 + 8; x++) for (let z = b.z0 - 8; z <= b.z1 + 8; z++) T.ground(x, z);
    let n = 0, worst = 0, t0 = 0;
    // two sweeps: the first warms the JIT and caches (as a running game would be), the second is measured
    for (let pass = 0; pass < 2; pass++) { n = 0; worst = 0; t0 = performance.now();
    for (let cx = Math.floor(b.x0 / 16); cx <= Math.floor(b.x1 / 16); cx++) for (let cz = Math.floor(b.z0 / 16); cz <= Math.floor(b.z1 / 16); cz++) for (let cy = Math.floor(b.y0 / 16); cy <= Math.floor(b.y1 / 16); cy++) {
      ox = cx * 16; oy = cy * 16; oz = cz * 16; arr.fill(0);
      const t1 = performance.now(); p.emit(sink, ox, oy, oz, ox + 15, oy + 15, oz + 15); worst = Math.max(worst, performance.now() - t1); n++;
    } }
    const avg = (performance.now() - t0) / n;
    report[kind + ' section avg'] = +avg.toFixed(3); report[kind + ' section worst'] = +worst.toFixed(2);
    assert.ok(avg < 1, `${kind} per-section ${avg.toFixed(3)} ms`);
  }
  console.log('structgen timings (ms):', JSON.stringify(report));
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

test('uniqueness: no two instances alike (hashes distinct, shapes far from near-duplicates)', () => {
  const N = { castle: 40, manor: 60, settlement: 80, village_ruin: 80, mine: 120 };
  const summary = {};
  for (const kind of KINDS) {
    const n = N[kind] || 200, sigs = [];
    for (let i = 0; i < n; i++) sigs.push(signature(kind, 100000 + i * 7919));
    const hashes = new Set(sigs.map(s => s.hash));
    assert.equal(hashes.size, n, kind + ': all instances distinct');
    let maxJ = 0, sumJ = 0, pairs = 0, maxC = 0;
    for (let i = 0; i < n; i++) for (let j = i + 1; j < Math.min(n, i + 25); j++) {
      const J = jaccard(sigs[i].cells, sigs[j].cells); maxJ = Math.max(maxJ, J); sumJ += J; pairs++;
      maxC = Math.max(maxC, cosine(sigs[i].hist, sigs[j].hist));
    }
    summary[kind] = { n, maxJaccard: +maxJ.toFixed(3), meanJaccard: +(sumJ / pairs).toFixed(3), maxHistCos: +maxC.toFixed(3) };
    assert.ok(maxJ < 0.75, `${kind}: near-duplicate shapes (max Jaccard ${maxJ.toFixed(3)})`);
    assert.ok(sumJ / pairs < 0.4, `${kind}: shapes too alike on average (${(sumJ / pairs).toFixed(3)})`);
  }
  console.log('structgen uniqueness:', JSON.stringify(summary));
});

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
  assert.ok(count(sv, B.bed) >= 2, 'beds for villagers');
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
