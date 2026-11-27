// Slow half of structgen.test.mjs (npm run test:slow): sweeps over many sites, seeds and a 10 km structure scan (~12 min, ~2 GB). Moved here 2026-11-27 so npm test stays under a minute.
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



test('true footprints: no build writes beyond its declared radius; surface sites keep their spacing', async () => {
  const { FOOT, SPACING } = await import('../src/structures.js');
  for (const kind of KINDS) for (let i = 0; i < 40; i++) {
    const id = 50000 + i * 7919, T = terrainFor(id), s = site(kind, id, T, { living: i % 3 === 0 }), p = PLANNERS[kind](s, T, SEED), b = p.bb;
    const r = Math.max(s.x - b.x0, b.x1 - s.x, s.z - b.z0, b.z1 - s.z), max = FOOT[kind] ?? ELEMENTS[kind].footprint[1];
    assert.ok(r <= max, `${kind}#${i} writes ${r} > declared ${max}`);
    assert.ok(ELEMENTS[kind].footprint[1] >= Math.min(r, max), kind + ' element footprint');
  }
  const { WorldGen } = await import('../src/worldgen.js');
  const g = new WorldGen(1234), UNDER = new Set(['mine', 'dungeon', 'sanctum', 'deep_city']);
  const list = g.st.near(0, -5000, -5000, 5000, 5000).filter(s => !UNDER.has(s.kind || s.type) && s.type !== 'waystone');
  for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
    const a = list[i], b = list[j], d = Math.hypot(a.x - b.x, a.z - b.z);
    assert.ok(d >= a.foot + b.foot + SPACING, `${a.kind || a.type} and ${b.kind || b.type} ${Math.round(d)} apart (need ${a.foot + b.foot + SPACING})`);
  }
  assert.ok(list.length > 20, 'surface sites found: ' + list.length);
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
test('underground: cellars, crypts, catacombs, cisterns, refuges, castle dungeons and sally ports connect to the surface', () => {
  const found = {};
  for (const kind of ['castle', 'village_ruin', 'settlement', 'manor', 'hall', 'tower', 'dungeon', 'homestead']) for (let i = 0; i < (kind === 'castle' ? 2 : 5); i++) {
    const id = 70000 + i * 104729, T = terrainFor(id), s = site(kind, id, T, { living: kind === 'settlement' }), p = PLANNERS[kind](s, T, SEED);
    if (!p.under || !p.under.length) continue;
    const sink = new VoxelSink(T); emitSections(p, sink);
    for (const u of p.under) {
      found[u.name] = (found[u.name] || 0) + 1;
      const v = sink.get(...u.entry);
      assert.ok(v === 0 || !BLOCKS[v].opaque, `${kind}#${i} ${u.name}: entry open`);
      const missed = reach(sink, u.entry, u.targets);
      assert.equal(missed.length, 0, `${kind}#${i} ${u.name}: cannot reach ${JSON.stringify(missed)} from ${JSON.stringify(u.entry)}`);
      for (const t of u.targets) assert.ok(t[1] < u.entry[1] || u.name === 'sally_port', u.name + ' goes down');
    }
  }
  for (const n of ['cellar', 'cistern', 'catacombs', 'castle_dungeon', 'sally_port', 'manor_cellar', 'dungeon']) assert.ok(found[n] > 0, 'some ' + n + ': ' + JSON.stringify(found));
  console.log('structgen underground:', JSON.stringify(found));
});

test('old chests: ruins hold mostly rotten chests with worn, story-matched loot; living places keep whole chests', async () => {
  const { rottenLoot } = await import('../src/structures.js');
  for (const n of ['old_chest', 'rotten_chest', 'broken_chest']) { const d = BLOCKS[B[n]]; assert.equal(d.ui, 'chest', n + ' opens'); assert.equal(typeof d.onBreak, 'function', n + ' spills its loot'); }
  assert.equal(BLOCKS[B.rotten_chest].drop, B.oak_planks, 'rotten chests fall apart into planks');
  let stacks = 0, relics = 0, worn = 0, slush = 0, hinted = 0;
  for (let i = 0; i < 600; i++) {
    const L = rottenLoot(i, 64, -i * 3, i % 2 ? 'kitchen' : 'armoury', [['keeper_token', 2]], 77);
    assert.deepEqual(L, rottenLoot(i, 64, -i * 3, i % 2 ? 'kitchen' : 'armoury', [['keeper_token', 2]], 77), 'deterministic');
    assert.ok(L.length <= 6, 'few stacks');
    for (const s of L) {
      stacks++;
      const d = ITEMS[s.id];
      if (d.durability) { worn++; assert.ok(s.dmg >= d.durability * 0.6 && s.dmg < d.durability, 'nearly broken'); }
      if (s.id === B.kitchen_slush) slush++;
      if (s.id === B.keeper_token) hinted++;
      if ([B.gold_ingot, B.skycrystal, B.golden_apple].includes(s.id)) relics++;
      assert.notEqual(s.id, B.bread, 'old bread has spoiled');
    }
  }
  assert.ok(worn > 50 && slush > 50 && hinted > 5, `worn ${worn}, spoiled ${slush}, hints ${hinted}`);
  assert.ok(relics / stacks < 0.1, 'treasure stays rare: ' + relics + '/' + stacks);
  // chest blocks by story: ruins vs living
  const count = (kind, living) => { let whole = 0, old = 0; for (let i = 0; i < 25; i++) { const T = terrainFor(i + 300), p = PLANNERS[kind](site(kind, 31000 + i, T, { living }), T, SEED), sk = new VoxelSink(T, { terrain: false }); const b = p.bb; p.emit(sk, b.x0, b.y0, b.z0, b.x1, b.y1, b.z1); for (const v of sk.m.values()) { if (v === B.chest) whole++; else if (v === B.old_chest || v === B.rotten_chest || v === B.broken_chest) old++; } } return { whole, old }; };
  const ruin = count('village_ruin', false), live = count('settlement', true), hall = count('hall', false);
  assert.ok(ruin.old > ruin.whole * 3, 'dead villages: ' + JSON.stringify(ruin));
  assert.ok(hall.old >= hall.whole, 'ruins: ' + JSON.stringify(hall));
  assert.equal(live.old, 0, 'living hamlets keep whole chests');
  assert.ok(live.whole > 0);
});

test('teaching scenes: a kiln holds a little ore and fuel; scene chests are marked; anvils stay rare in ruins', async () => {
  const { station } = await import('../src/structgen/teach.js');
  const T = terrainFor(4);
  // near spawn a ruined smithy offers no anvil; far out a castle sometimes does
  const near = { id: 5, kind: 'village_ruin', site: { x: 200, z: 100 } }, far = { id: 5, kind: 'castle', site: { x: 4000, z: 1000 } };
  let nA = 0, fA = 0;
  for (let i = 0; i < 400; i++) { if (station(near, 'anvil', i, 70, i) === B.anvil) nA++; if (station(far, 'anvil', i, 70, i) === B.anvil) fA++; }
  assert.equal(nA, 0, 'no anvils near spawn');
  assert.ok(fA > 40 && fA < 400, 'castles far out: some anvils ' + fA);
  // starter farmsteads: scenes with kiln state and chests
  const s = site('homestead', 777, T); s.starter = true;
  const p = PLANNERS.homestead(s, T, SEED);
  const names = (p.teach || []).map(t => t.name);
  for (const n of ['cold_kiln', 'workbench', 'farm_plot']) assert.ok(names.includes(n), 'starter shows ' + n + ': ' + names);
  const kilns = [...p.markers.values()].filter(m => m.t === 'state');
  assert.ok(kilns.length >= 1);
  for (const k of kilns) { const n = k.slots.reduce((a, v) => a + (v ? v.n : 0), 0); assert.ok(n >= 1 && n <= 6, 'a kiln holds a little'); }
  assert.ok([...p.markers.values()].some(m => m.scene === 'workbench' || m.scene === 'farm'), 'scene chests');
});


test('story-first contents: rooms hold what they were for, the story sets condition, sites stay consistent, 20-30% luck', async () => {
  const { composeChest, categoryOf } = await import('../src/structgen/contents.js');
  const { rngAt } = await import('../src/structgen/loot.js');
  const { storyFor } = await import('../src/structgen/story.js');
  const { Rand } = await import('../src/structgen/core.js');
  const mkPlan = (id, state) => {
    const st = storyFor('castle', new Rand(id, 3), {}); st.living = state === 'intact'; st.flags = state === 'burned' ? { burn: 1 } : state === 'flooded' ? { flood: true } : state === 'looted' ? { breach: true } : {}; st.state = state === 'intact' ? 'living' : 'ruined'; st.severity = 0.8;
    return { id, kind: 'castle', story: st, palette: { bannerName: ['crimson', 'azure', 'gold', 'sable'][id & 3], woodK: 'oak' }, markers: new Map(), under: [] };
  };
  const ctx = { group: 'temperate', dist: 1200, y: 70 };
  const expect = { smithy: ['metal', 'tool'], kitchen: ['food', 'container'], library: ['written'], crypt: ['burial', 'misc', 'relic'], armoury: ['weapon', 'armour'], barracks: ['weapon', 'food', 'cloth', 'written'], mine: ['metal', 'tool', 'misc'] };
  let coreN = 0, randN = 0;
  for (const [role, cats] of Object.entries(expect)) {
    let hit = 0, all = 0;
    for (let i = 0; i < 200; i++) {
      const plan = mkPlan(1000 + i, i % 2 ? 'intact' : 'abandoned'), R = composeChest(i, 64, i * 3, role, plan, ctx, rngAt(i, 64, i * 3, 5));
      coreN += R.core; randN += R.rand;
      for (const s of R.stacks) { all += s.n; if (cats.includes(categoryOf(ITEMS[s.id].name))) hit += s.n; }
    }
    assert.ok(hit / all > 0.5, `${role}: ${(100 * hit / all).toFixed(0)}% ${cats}`);
  }
  const share = randN / (coreN + randN);
  assert.ok(share >= 0.18 && share <= 0.32, 'random share ' + share.toFixed(2));
  // story state: looted and burned hold less, burned leaves no paper, flooded keeps no books
  const total = (state, role) => { let n = 0, written = 0, char = 0; for (let i = 0; i < 300; i++) { const R = composeChest(i, 70, -i, role, mkPlan(500 + i, state), ctx, rngAt(i, 70, -i, 9)); for (const s of R.stacks) { if (s.src !== 'core') continue; n += s.n; const c = categoryOf(ITEMS[s.id].name); if (c === 'written') written++; if (s.id === B.charcoal) char++; } } return { n, written, char }; };
  const intact = total('intact', 'smithy'), looted = total('looted', 'smithy');
  assert.ok(looted.n < intact.n * 0.6, `looted holds less: ${looted.n} vs ${intact.n}`);
  const burnedLib = total('burned', 'library'), floodLib = total('flooded', 'library'), lib = total('intact', 'library');
  assert.equal(burnedLib.written, 0, 'nothing written survives the fire'); assert.ok(burnedLib.char > 20, 'charcoal where the books were');
  assert.equal(floodLib.written, 0, 'the water took the paper'); assert.ok(lib.written > 100);
  // one site, one family: every family item in its chests carries the same colour
  const T = terrainFor(12), p = PLANNERS.castle(site('castle', 4321, T), T, SEED), colours = new Set();
  for (const [key] of [...p.markers].filter(([, m]) => m.t === 'chest' && !m.scene)) {
    const [x, y, z] = key.split(',').map(Number), R = composeChest(x, y, z, p.markers.get(key).table, p, ctx, rngAt(x, y, z, 1));
    for (const s of R.stacks) if (s.src === 'core' && /_dye$/.test(ITEMS[s.id].name)) colours.add(ITEMS[s.id].name);
    for (const s of R.stacks) if (s.text) { assert.ok(s.text.length >= 1 && s.text.length <= 2 && s.text.every(l => l.length <= 80), 'short worn writing'); }
  }
  assert.ok(colours.size <= 1, 'family colour shared: ' + [...colours]);
  // links: a key for the vault sits in exactly one other chest
  const withVault = []; for (let id = 1; id <= 40; id++) { const T2 = terrainFor(id), q = PLANNERS.castle(site('castle', 9000 + id, T2), T2, SEED); const ch = [...q.markers].filter(([, m]) => m.t === 'chest' && !m.scene); if (ch.some(([, m]) => m.table === 'treasury') && ch.length > 2) withVault.push([q, ch]); if (withVault.length >= 4) break; }
  for (const [q, ch] of withVault) {
    let keys = 0; for (const [key, m] of ch) { const [x, y, z] = key.split(',').map(Number); const R = composeChest(x, y, z, m.table, q, ctx, rngAt(x, y, z, 2), { state: 'intact' }); if (m.table !== 'treasury') keys += R.stacks.filter(s => s.id === B.tarnished_key).length; }
    assert.equal(keys, 1, 'one key, in another room');
  }
});

test('classic progression teachers: ruined gates, sanctum rings and thrown eyes, classic tables and spacing', async () => {
  const { WorldGen } = await import('../src/worldgen.js');
  const { tableFor, rollTable, rngAt } = await import('../src/structgen/loot.js');
  const { CLASSIC } = await import('../src/balance.js');
  const { eyeFlight } = await import('../src/structgen/eye.js');
  // ruined gate: a frame you can read, scorched ground, the classic chest; variants by setting
  const variants = new Set();
  for (let i = 0; i < 60; i++) {
    const ocean = i % 4 === 0, T0 = terrainFor(i + 900), T = ocean ? { ground: (x, z) => T0.ground(x, z) - 30, water: () => 120, biome: () => 'ocean' } : T0;
    const s = site('ruined_gate', 5000 + i, T), p = PLANNERS.ruined_gate(s, T, SEED), sink = new VoxelSink(T);
    emitSections(p, sink); variants.add(p.variant);
    let obs = 0, scorch = 0; for (const v of sink.m.values()) { if (v === B.obsidian || v === B.weeping_obsidian) obs++; if (v === B.cinderstone || v === B.magma_rock) scorch++; }
    assert.ok(obs >= 5, 'a readable frame: ' + obs); assert.ok(scorch > 5, 'ember stone round it');
    assert.ok([...p.markers.values()].some(m => m.table === 'ruined_gate'), 'the gate chest');
    if (ocean) assert.equal(p.variant, 'sunken');
  }
  assert.ok(variants.size >= 4, 'variants: ' + [...variants]);
  let gold = 0, apples = 0, N = 400;
  for (let i = 0; i < N; i++) { const L = rollTable(tableFor('ruined_gate'), rngAt(i, 1, i, 3), { group: 'temperate', y: 70, dist: 0, flags: {} }, [], true); for (const s of L) { const n = ITEMS[s.id].name; if (/gold/.test(n)) gold++; if (n === 'golden_apple') apples++; } }
  assert.ok(gold > N * 0.5 && apples < N * 0.25, `classic ruined-portal odds: gold ${gold}, apples ${apples}`);
  // mine and dungeon tables are the classic tables exactly
  for (const k of ['mine', 'dungeon']) {
    const ours = tableFor(k), cl = CLASSIC.loot[k];
    assert.equal(ours.length, cl.length, k + ' pools');
    ours.forEach((p, i) => { assert.deepEqual(p.rolls, cl[i].rolls); assert.deepEqual(p.entries.map(e => [e[0], e[1]]), cl[i].e.map(e => [e[0], e[1]])); assert.equal(p.empty, cl[i].empty || 0); });
  }
  // sanctums on the classic rings; thrown eyes fly toward the nearest
  const g = new WorldGen(31), S = g.st.sanctums();
  assert.equal(S.length, 128);
  const counts = [3, 6, 10, 15, 21, 28, 36, 9];
  counts.forEach((n, i) => { const r = S.filter(s => s.ring === i); assert.equal(r.length, n); for (const s of r) { const d = Math.hypot(s.x, s.z); assert.ok(d >= 1280 + 3072 * i - 1 && d <= 2816 + 3072 * i + 1, 'ring ' + i + ' at ' + d); } });
  const t = g.st.sanctumNear(100, -200), f = eyeFlight({ x: 100, y: 80, z: -200 }, t);
  assert.ok(Math.hypot(f.end.x - t.x, f.end.z - t.z) < Math.hypot(100 - t.x, -200 - t.z) - 10, 'the eye flies toward it');
  // classic spacing: frequencies over a 6 x 6 km sample
  const tally = {}, H2 = 3000;
  for (const s of g.st.near(0, -H2, -H2, H2, H2)) if (Math.abs(s.x) <= H2 && Math.abs(s.z) <= H2) { const k = s.kind || s.type; tally[k] = (tally[k] || 0) + 1; if (k === 'manor') assert.equal(g.biomes[g.col(s.x, s.z).biome].name, 'dark_forest'); if (k === 'deep_city') assert.ok(g.col(s.x, s.z).h >= 190, 'ancient city under mountains'); }
  const per100 = k => (tally[k] || 0) / 36 * 100;
  assert.ok(per100('ruined_gate') > 60 && per100('ruined_gate') < 300, 'ruined gates ~ classic portal density: ' + per100('ruined_gate'));
  assert.ok(per100('shipwreck') > 20 || per100('citadel') > 10 || per100('tomb') + per100('snow_dome') + per100('hermit_hut') > 10, 'classic temples and wrecks present: ' + JSON.stringify(tally));
  assert.ok(g.st.near(1, -2000, -2000, 2000, 2000).some(s => s.kind === 'ember_gate'), 'ruined gates in the Ember Realm too');
  console.log('structgen progression (per 100 km2):', JSON.stringify(Object.fromEntries(Object.entries(tally).map(([k, v]) => [k, +(v / 36 * 100).toFixed(1)]))));
});

test('uniqueness (small fixed sample; the full sweep is in structgen-stats.slow.mjs)', () => {
  for (const kind of ['homestead', 'tower', 'plague_pit', 'ruined_gate', 'dungeon', 'manor']) {
    const sigs = []; for (let i = 0; i < 12; i++) sigs.push(signature(kind, 100000 + i * 7919));
    assert.equal(new Set(sigs.map(x => x.hash)).size, sigs.length, kind + ' distinct');
    for (let i = 0; i < sigs.length; i++) for (let j = i + 1; j < sigs.length; j++) assert.ok(jaccard(sigs[i].cells, sigs[j].cells) < 0.75, kind + ' not near-duplicates');
  }
});
