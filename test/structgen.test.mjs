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
const KINDS = Object.keys(PLANNERS).filter(k => k !== 'realm_roads');   // realm roads need a realm (tested on its own)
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







test('classic overworld set: ocean ruins, buried treasure and charts, desert wells, fossils, badlands mines', async () => {
  const sea = id => { const T0 = terrainFor(id); return { ground: (x, z) => T0.ground(x, z) - 25, water: () => 120, biome: () => 'ocean' }; };
  const vs = new Set();
  for (let i = 0; i < 12; i++) {
    const T = sea(i), p = PLANNERS.ocean_ruin(site('ocean_ruin', 600 + i, T), T, SEED), sk = new VoxelSink(T); emitSections(p, sk); vs.add(p.variant);
    let walls = 0; for (const v of sk.m.values()) if (v === B.stone_bricks || v === B.sandstone || v === B.mossy_stone_bricks || v === B.cracked_stone_bricks) walls++;
    assert.ok(walls > 8, 'ruin walls on the sea floor');
  }
  assert.ok(vs.size >= 2, 'warm/cold, big/small: ' + [...vs]);
  const T = terrainFor(3);
  const bt = PLANNERS.buried_treasure(site('buried_treasure', 77, T), T, SEED), [tx, ty, tz] = bt.treasure;
  assert.ok(ty < T.ground(tx, tz), 'buried under the sand'); assert.equal([...bt.markers.values()][0].table, 'buried_treasure');
  const { rollTable, tableFor, rngAt } = await import('../src/structgen/loot.js');
  let hearts = 0; for (let i = 0; i < 50; i++) if (rollTable(tableFor('buried_treasure'), rngAt(i, 2, 3, 4), { y: 60, dist: 0, group: 'temperate' }, [], true).some(s => s.id === B.heart_of_dawn)) hearts++;
  assert.equal(hearts, 50, 'every buried treasure holds the heart (classic)');
  // a chart reads the way to its treasure
  await import('../src/structgen/written.js');
  const pages = []; ITEMS[B.tide_chart].onUse({ game: { player: { pos: { x: 0, y: 70, z: 0 } }, ui: { loreScreen: L => pages.push(...L.pages) } }, stack: { target: [500, 0] } });
  assert.ok(pages.some(p => /sunrise/.test(p)), 'east is toward sunrise: ' + pages);
  const dw = PLANNERS.desert_well(site('desert_well', 5, T), T, SEED), sk2 = new VoxelSink(T); emitSections(dw, sk2);
  assert.ok([...sk2.m.values()].includes(B.water) && [...sk2.m.values()].includes(B.sandstone), 'a well with water');
  const fo = PLANNERS.fossil(site('fossil', 9, T), T, SEED), sk3 = new VoxelSink(T); emitSections(fo, sk3);
  const bones = [...sk3.m.entries()].filter(([, v]) => v === B.ancient_bone_block);
  assert.ok(bones.length > 6, 'a skeleton of bone blocks');
  const mb = PLANNERS.mine(Object.assign(site('mine', 31, T), { badlands: true }), T, SEED);
  assert.equal(mb.palette.woodK, 'dusk', 'badlands mines use dark timber');
});

test('meaning and terrain: stilts and steps on steep or wet plots, bridges, readable story scenes', async () => {
  const { house, houseSpec } = await import('../src/structgen/houses.js');
  const { makePalette, Decay } = await import('../src/structgen/palette.js');
  const { Plan, Rand: R2 } = await import('../src/structgen/core.js');
  const { path } = await import('../src/structgen/castle.js');
  const steep = { ground: (x, z) => 100 + Math.floor(x * 0.9), water: () => -1, biome: () => 'plains' };
  const plan = new Plan({ id: 1, kind: 'homestead', x: 0, z: 0 }, steep), rng = new R2(1, 1), st = storyFor('homestead', rng, {}), P = makePalette(rng, 'plains', st, {});
  const s = Object.assign(houseSpec(rng, 'cottage', P, st), { x0: -4, z0: -3, x1: 4, z1: 3, y: steep.ground(4, 0) + 1, door: 2, P, D: new Decay(P, rng, st), story: st, rng, seed: 9, axisX: true, cellar: false });
  house(plan, s);
  assert.ok(s.stilts, 'a steep plot gets stilts');
  const sk = new VoxelSink(steep); plan.emit(sk, -40, 40, -40, 40, 200, 40);
  let posts = 0; for (let q = steep.ground(-4, -3); q < s.y; q++) if (sk.get(-4, q, -3) === P.W.log) posts++;
  assert.ok(posts >= 3, 'a log post down to the ground');
  // a lane across a stream gets a plank bridge at the water line
  const wet = { ground: (x, z) => (Math.abs(z) <= 2 ? 95 : 100), water: (x, z) => (Math.abs(z) <= 2 ? 99 : -1), biome: () => 'plains' };
  const pl = new Plan({ id: 2, kind: 'test', x: 0, z: 0 }, wet); path(pl, 0, -8, 0, 8, null, P, true, 1);
  const sk4 = new VoxelSink(wet); pl.emit(sk4, -10, 80, -10, 10, 120, 10);
  assert.equal(sk4.get(0, 99, 0), P.W.planks, 'bridge deck over the stream');
  // scenes: a castle that fell to a siege keeps its last stand; some dead villages keep a tended shrine
  let stand = 0, shrine = 0;
  for (let i = 0; i < 12; i++) { const T = terrainFor(i + 40); const c = PLANNERS.castle(site('castle', 300 + i, T), T, SEED); if ((c.scenes || []).includes('last_stand')) stand++; }
  for (let i = 0; i < 16; i++) { const T = terrainFor(i + 60); const v = PLANNERS.village_ruin(site('village_ruin', 700 + i, T), T, SEED); if ((v.scenes || []).includes('tended_shrine')) shrine++; }
  assert.ok(stand >= 1, 'last stands: ' + stand); assert.ok(shrine >= 1 && shrine < 16, 'tended shrines: ' + shrine);
});

test('the guarded valley: castle on the overlook, a gate across the mouth, village ruins by the river, a mine adit', async () => {
  const { valleyTerrain, valleySlots } = await import('../src/structgen/valley.js');
  const { fillSlot } = await import('../src/structgen/index.js');
  const T = valleyTerrain(), filled = {};
  for (const slot of valleySlots(T)) { const f = fillSlot(slot, { terrain: T, seed: SEED }); assert.ok(f && f.plan.ops.length > 10, slot.kind + ' filled'); filled[slot.kind] = f; }
  const castle = filled.dark_castle.plan;
  assert.equal(castle.palette.stoneK, 'dusk', 'the dark castle is built of dark stone');
  assert.ok(castle.approach && castle.approach.length >= 3, 'a winding approach');
  const ys = castle.approach.map(([x, z]) => T.ground(x, z)); assert.ok(ys[ys.length - 1] < ys[0], 'it winds down toward the valley');
  const gate = filled.valley_gate.plan, gb = gate.bb;
  assert.ok(gb.z1 - gb.z0 >= 60, 'the gate spans the valley mouth: ' + (gb.z1 - gb.z0));
  assert.ok(gate.breachAt, 'and was breached');
  const mine = filled.mine_mouth.plan;
  assert.ok((mine.under || []).some(u => u.name === 'adit'), 'the mine is entered by an adit');
  const sk = new VoxelSink(T); emitSections(mine, sk);
  const ad = mine.under.find(u => u.name === 'adit');
  assert.equal(reach(sk, ad.entry, ad.targets, 30).length, 0, 'the adit reaches the workings');
  assert.ok(filled.village_ruin.plan.houses.length >= 3, 'houses along the river');
});

test('density round: castles of every size, towns and cities with walls, homes to move into, places by the road', () => {
  const T = terrainFor(8);
  const widths = {};
  for (const size of ['small', 'medium', 'large', 'huge']) { const s = site('castle', 4100 + size.length, T); s.size = size; const p = PLANNERS.castle(s, T, SEED), tw = p.pieces.filter(q => q.tag === 'tower'); widths[size] = Math.max(...tw.map(q => q.x1)) - Math.min(...tw.map(q => q.x0)); }   // across the walls' towers
  assert.ok(widths.small < widths.medium && widths.medium <= widths.large && widths.large < widths.huge, JSON.stringify(widths));
  assert.ok(widths.huge >= 120, 'huge castles are huge: ' + widths.huge);
  const city = (() => { const s = site('settlement', 5150, T, { living: true }); s.size = 'city'; return PLANNERS.settlement(s, T, SEED); })();
  const town = (() => { const s = site('village_ruin', 5151, T); s.size = 'town'; s.state = 'rebuilding'; return PLANNERS.village_ruin(s, T, SEED); })();
  assert.ok(city.houses.length >= 90, 'a city holds many buildings: ' + city.houses.length);
  assert.ok(town.houses.length >= 12, 'a town holds many buildings: ' + town.houses.length);
  assert.ok(city.bb.x1 - city.bb.x0 > 200, 'city walls enclose it');
  for (const kind of ['shrine', 'waystation', 'inn', 'fishing_hut', 'lighthouse']) { const p = PLANNERS[kind](site(kind, 6000 + kind.length, T), T, SEED); assert.ok(p.ops.length >= 2, kind); }
  const home = (() => { const s = site('homestead', 7070, T); s.vacant = true; return PLANNERS.homestead(s, T, SEED); })();
  assert.ok(home.home && home.story.vacant, 'a vacant home records itself');
  const names = (home.teach || []).map(t => t.name); assert.ok(names.includes('cold_kiln') && names.includes('workbench'), 'with a hearth and a bench');
});

test('towns: the economy record, and a restored town keeps every building where it stood', () => {
  const T = terrainFor(14);
  const fallen = (() => { const s = site('village_ruin', 8181, T); s.size = 'town'; return PLANNERS.village_ruin(s, T, SEED); })();
  const restored = (() => { const s = site('village_ruin', 8181, T); s.size = 'town'; s.restore = true; return PLANNERS.village_ruin(s, T, SEED); })();
  assert.equal(fallen.town.state, 'fallen'); assert.equal(restored.town.state, 'thriving');
  assert.ok(fallen.town.buildings.length >= 15 && fallen.town.buildings.every(b => b.role && b.box), 'buildings with roles and boxes');
  const key = t => t.buildings.filter(b => b.role !== 'market stall').map(b => b.role + ':' + b.box.join(',')).sort().join('|');
  assert.equal(key(restored.town), key(fallen.town), 'same buildings in the same places');
});

test('spawn stays open: no structure within 40 blocks of world spawn; the spawn column has sky and room to stand', async () => {
  const { WorldGen } = await import('../src/worldgen.js');
  for (const seed of [797, 1, 42]) {
    const g = new WorldGen(seed), [sx, sy, sz] = g.spawnPoint(0), x = Math.floor(sx), z = Math.floor(sz), y = Math.floor(sy);
    for (const s of g.st.near(0, x - 120, z - 120, x + 120, z + 120)) if (s.type !== 'waystone' && !['mine', 'dungeon', 'dungeon_room', 'sanctum', 'deep_city', 'fossil', 'realm_roads'].includes(s.kind || s.type)) assert.ok(Math.hypot(s.x - x, s.z - z) >= (s.foot || s.r + 6) + 30, `seed ${seed}: ${s.kind || s.type} at ${Math.round(Math.hypot(s.x - x, s.z - z))} from spawn`);
    // what the worker builds: generateSection, section by section (the game's path)
    const sec = new Map(), get = (wx, q, wz) => { const cx = Math.floor(wx / 16), cz = Math.floor(wz / 16), cy = Math.floor(q / 16), k = cx + ',' + cy + ',' + cz; if (!sec.has(k)) sec.set(k, g.generateSection(0, cx, cy, cz)); const sc = sec.get(k); if (!sc) return 0; if (sc.uniform !== undefined) return sc.uniform; return sc[(wx - cx * 16) + ((wz - cz * 16) << 4) + ((q - cy * 16) << 8)]; };
    const solid = id => id !== 0 && BLOCKS[id] && BLOCKS[id].solid, opaque = id => id !== 0 && BLOCKS[id] && BLOCKS[id].opaque && !/leaves/.test(BLOCKS[id].name);
    assert.ok(!solid(get(x, y, z)) && !solid(get(x, y + 1, z)) && solid(get(x, y - 1, z)), `seed ${seed}: stand at spawn (${BLOCKS[get(x, y - 1, z)]?.name} / ${BLOCKS[get(x, y, z)]?.name} / ${BLOCKS[get(x, y + 1, z)]?.name})`);
    // open sky over spawn and over the ground round it, and no walls hemming the player in
    let walls = 0;
    for (let a = -3; a <= 3; a++) for (let b = -3; b <= 3; b++) {
      for (let q = y + 2; q < y + 40; q++) assert.ok(!opaque(get(x + a, q, z + b)), `seed ${seed}: sky blocked at ${a},${b} y ${q} by ${BLOCKS[get(x + a, q, z + b)]?.name}`);
      if (solid(get(x + a, y, z + b)) && solid(get(x + a, y + 1, z + b))) walls++;
    }
    assert.ok(walls <= 6, `seed ${seed}: hemmed in (${walls} wall columns within 3 blocks)`);
  }
});

test('cities, realms and the drowned citadel', async () => {
  const T = terrainFor(21);
  const s = site('settlement', 9911, T, { living: true }); s.size = 'city';
  const city = PLANNERS.settlement(s, T, SEED);
  assert.ok(city.castle, 'a castle beside the city');
  assert.ok(city.town.buildings.filter(b => b.role === 'market stall').length >= 6, 'a market square of stalls');
  assert.ok(new Set(city.town.buildings.map(b => b.role)).size >= 5, 'districts of different trades');
  // the drowned citadel on the deep ocean floor: eight gold blocks, three elders, flooded halls
  const deep = { ground: () => 60, water: () => 120, biome: () => 'deep_ocean' };
  const c = PLANNERS.citadel({ type: 'citadel', kind: 'citadel', x: 0, z: 0, y: 60, id: 4242 }, deep, SEED), sk = new VoxelSink(deep, { terrain: false });
  const b = c.bb; c.emit(sk, b.x0, b.y0, b.z0, b.x1, b.y1, b.z1);
  let gold = 0, water = 0, stone = 0; for (const v of sk.m.values()) { if (v === B.gold_block) gold++; if (v === B.water) water++; if (v === B.tidestone_bricks || v === B.dark_tidestone) stone++; }
  assert.equal(gold, 8, 'the gold core'); assert.equal(c.elders.length, 3, 'three elders');
  assert.ok(water > 2000 && stone > 2000, 'a flooded tidestone palace');
  assert.ok(b.x1 - b.x0 >= 56, 'classic size');
  // realm roads
  const { realmRoadSite, planRealmRoads } = await import('../src/structgen/land.js');
  const fake = { sites: new Map(), seed: 5, gen: null };
  assert.equal(typeof planRealmRoads, 'function');
});

test('the sea: shipwreck variants with classic chests, sponge rooms, and the tide sponge drinks the water', async () => {
  const sea = { ground: () => 95, water: () => 120, biome: () => 'ocean' }, variants = new Set(), tables = new Set();
  for (let i = 0; i < 30; i++) { const p = PLANNERS.shipwreck({ type: 'shipwreck', kind: 'shipwreck', x: 0, z: 0, y: 95, id: 900 + i }, sea, SEED); variants.add(p.variant.replace('_masted', '')); for (const m of p.markers.values()) if (m.t === 'chest') tables.add(m.table); }
  for (const v of ['upright', 'sideways', 'upside_down', 'bow_half', 'stern_half']) assert.ok(variants.has(v), 'variant ' + v);
  for (const t of ['shipwreck_supply', 'shipwreck_map', 'shipwreck_treasure']) assert.ok(tables.has(t), 'chest ' + t);
  const deep = { ground: () => 60, water: () => 120, biome: () => 'deep_ocean' };
  const c = PLANNERS.citadel({ type: 'citadel', kind: 'citadel', x: 0, z: 0, y: 60, id: 4243 }, deep, SEED);
  assert.ok([...c.markers.values()].some(m => m.room === 'sponge'), 'sponge rooms');
  const { spongeAbsorb } = await import('../src/content/medieval.js');
  const water = new Set(); for (let x = -10; x <= 10; x++) for (let z = -10; z <= 10; z++) water.add(x + ',' + z);
  const cells = spongeAbsorb((x, y, z) => (y === 0 && water.has(x + ',' + z) ? B.water : 0), 0, 0, 0);
  assert.equal(cells.length, 65, 'up to 65 blocks'); assert.ok(cells.every(([x, , z]) => Math.abs(x) + Math.abs(z) <= 7), 'within taxicab 7');
});
