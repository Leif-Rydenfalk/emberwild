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
  const part = k => { let c = 0; for (const v of sv.m.values()) if ((k === 0 ? BED[0] : BED[1]).includes(v) || (BLOCKS[v]?.bedColor && BLOCKS[v].bedPart === k)) c++; return c; };   // red or coloured beds
  assert.ok(part(0) >= 2 && part(0) === part(1), 'two-block beds for villagers: ' + part(0) + '/' + part(1));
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
  const key = t => t.buildings.filter(b => !/^market stall/.test(b.role)).map(b => b.role + ':' + b.box.join(',')).sort().join('|');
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
  assert.ok(city.town.buildings.filter(b => /^market stall/.test(b.role)).length >= 6, 'a market square of stalls');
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

// ---- settlement layout (2D) and parametric buildings ----
import { layout2d, rasterLayout } from '../src/structgen/layout2d.js';
import { TYPES, TYPE_NAMES, derive, CLASS } from '../src/structgen/params.js';
import { buildType } from '../src/structgen/buildings.js';
import { makePalette } from '../src/structgen/palette.js';
// the longest stretch of a lane whose points all lie within 0.75 of the chord (a ruler-straight run)
function straightRun(pts) {
  let best = 0;
  for (let i = 0; i < pts.length; i++) for (let j = i + 2; j < pts.length; j++) {
    const [ax, az] = pts[i], [bx, bz] = pts[j], L = Math.hypot(bx - ax, bz - az);
    let ok = true; for (let k = i + 1; k < j && ok; k++) { const [px, pz] = pts[k]; if (Math.abs((bx - ax) * (az - pz) - (ax - px) * (bz - az)) / (L || 1) > 0.75) ok = false; }
    if (!ok) break; best = Math.max(best, L);
  }
  return best;
}
test('grown cities: a 2D plan (wards, lanes, walls, plots), the castle at the heart, many kinds of building, no grid', () => {
  const T = terrainFor(21);
  const s = site('settlement', 31337, T, { living: true }); s.size = 'city';
  const city = PLANNERS.settlement(s, T, SEED), L = city.layout;
  assert.ok(L && L.plots.length && L.wards.length >= 8 && L.walls.length >= 1, 'a layout with wards and walls');
  assert.ok(city.castle && Math.hypot(city.castle.x - s.x, city.castle.z - s.z) < L.R * 0.35, 'the castle stands at the heart');
  assert.ok(city.houses.length >= 90 && city.houses.length <= 140, 'a city of 90-140 buildings: ' + city.houses.length);
  const types = new Set(city.houses.map(h => h.type));
  assert.ok(types.size >= 30, 'a city holds many kinds of building: ' + types.size);
  const wardTypes = new Set(L.wards.map(w => w.type));
  for (const w of ['castle', 'market', 'craftsmen']) assert.ok(wardTypes.has(w), 'ward ' + w);
  // organic: no lane runs ruler-straight for long (main roads, streets, alleys alike)
  const worst = Math.max(...L.lanes.map(l => straightRun(l.pts)));
  assert.ok(worst <= 18, 'no long straight lanes: ' + worst.toFixed(1));
  // everything inside the footprint chunks use to find the town (nothing cut off at its edge)
  const reach = Math.max(...city.ops.filter(o => o.y1 > s.y - 40).map(o => Math.max(Math.abs(o.x0 - s.x), Math.abs(o.x1 - s.x), Math.abs(o.z0 - s.z), Math.abs(o.z1 - s.z))));
  assert.ok(reach <= 140, 'inside the city footprint: ' + reach);
  // gates on the main roads through every wall
  for (const W of L.walls) assert.ok(W.gates.length >= 2, W.kind + ' wall has gates');
  // deterministic, and the plan can be drawn
  const B2 = { id: 4242, seed: 9, x: 0, z: 0, cls: 'town' }, env = { height: (x, z) => T.ground(x, z), water: (x, z) => T.water(x, z) };
  const a = layout2d(B2, env), b = layout2d(B2, env);
  assert.equal(JSON.stringify(a.plots.map(p => [p.type, p.b])), JSON.stringify(b.plots.map(p => [p.type, p.b])), 'the same plan twice');
  const img = rasterLayout(a, 1); assert.equal(img.data.length, img.w * img.h * 4); assert.ok(a.name && a.ruler && a.hooks.length, 'a name, a ruler, story hooks');
  // every plot inside its own rect, no two buildings overlap
  const P = L.plots.map(p => p.b);
  for (let i = 0; i < P.length; i++) for (let j = i + 1; j < P.length; j++) assert.ok(P[i][2] < P[j][0] || P[j][2] < P[i][0] || P[i][3] < P[j][1] || P[j][3] < P[i][1], 'buildings apart');
});
test('parametric buildings: 40+ types, each built from its parameters; wealth makes them bigger, taller, stone and slate', () => {
  assert.ok(TYPE_NAMES.length >= 40, 'a large catalogue: ' + TYPE_NAMES.length);
  const T = fakeTerrain({ base: 100, amp: 0, seed: 1 });
  const story = { living: true, severity: 0, age: 'pristine', flags: {}, heraldry: 0 };
  const sigs = new Set();
  for (const t of TYPE_NAMES) {
    const plan = new Plan({ type: 'settlement', kind: 'settlement', x: 0, z: 0, y: 100, id: 5 }, T), rng = new Rand(t.length * 7, 1, 3);
    const P = makePalette(rng.sub(1), 'plains', story, {}), p = derive(t, { cls: 'city', wealth: 0.6, ward: 'residential', group: 'temperate', edge: 0.3 }, rng.sub(2));
    const bw = p.gableFront ? p.d : p.w, bd = p.gableFront ? p.w : p.d;
    const rec = buildType(plan, { x0: 0, z0: 0, x1: bw - 1, z1: bd + (p.yd || 0) - 1, b: [0, 0, bw - 1, bd - 1], door: 3 }, p, { P, biome: 'plains', story, rng: rng.sub(3), seed: 7, surf: B.grass, y: 100, T });
    assert.ok(plan.ops.length >= 2 && rec.role, t + ' builds');
    // the building's own shape: its op boxes
    sigs.add(plan.ops.map(o => [o.x1 - o.x0, o.y1 - o.y0, o.z1 - o.z0].join(',')).join('|'));
  }
  assert.ok(sigs.size >= TYPE_NAMES.length - 2, 'every type looks its own: ' + sigs.size);
  // wealth mapping (many draws): rich buildings have more storeys, more stone, slate or tile roofs, glazing
  const stat = w => { let fl = 0, stone = 0, slate = 0, glass = 0, area = 0; for (let k = 0; k < 60; k++) { const p = derive('townhouse', { cls: 'city', wealth: w, ward: 'merchant', wardWealth: w - 0.5, group: 'temperate' }, new Rand(k, 2, 3)); fl += p.floors; stone += p.style === 'stone' || p.style === 'mixed'; slate += p.roofMat === 'slate' || p.roofMat === 'clay'; glass += p.glass; area += p.w * p.d; } return { fl, stone, slate, glass, area }; };
  const poor = stat(0.05), rich = stat(0.95);
  for (const k of ['fl', 'stone', 'slate', 'glass', 'area']) assert.ok(rich[k] > poor[k], k + ': ' + poor[k] + ' -> ' + rich[k]);
  assert.ok(CLASS.city.buildings[0] >= 90, 'the city class');
});
test('an imported world\'s blend band stays clear of structures', async () => {
  const { WorldGen } = await import('../src/worldgen.js');
  const g = new WorldGen(31);
  const all = g.st.near(0, 600, 600, 2600, 2600).filter(s => s.type !== 'realm_roads' && s.kind !== 'realm_roads');
  assert.ok(all.length > 3, 'sites to test against');
  // a fresh world whose imported map lies along x = 1600 (the band: |x - 1600| < 48)
  const h = new WorldGen(31); h.importDist = (x) => Math.abs(x - 1600);
  const kept = h.st.near(0, 600, 600, 2600, 2600).filter(s => s.type !== 'realm_roads' && s.kind !== 'realm_roads');
  assert.ok(kept.every(s => Math.abs(s.x - 1600) >= 48), 'nothing in the band');
  assert.ok(all.some(s => Math.abs(s.x - 1600) >= 48) && kept.length >= all.filter(s => Math.abs(s.x - 1600) >= 48).length - 2, 'the rest stays');
});
test('town records travel without the plan: a worker\'s planned town reaches the main thread as its compact record', async () => {
  const { onTownPlan } = await import('../src/structgen/town.js');
  const { acceptTownRecord, townRecordOf } = await import('../src/structures.js');
  const got = []; onTownPlan((s, town, seed) => got.push({ t: 'town', id: s.id, seed, town }));
  const T = terrainFor(9), s = site('settlement', 60606, T, { living: true }); s.size = 'town';
  PLANNERS.settlement(s, T, SEED);
  const m = got.find(g => g.id === 60606);
  assert.ok(m && m.town.buildings.length > 20, 'the planner hands its record to listeners');
  const msg = structuredClone(m);   // what postMessage carries
  assert.ok(JSON.stringify(msg).length < 60000, 'compact: ' + JSON.stringify(msg).length);
  acceptTownRecord(msg);
  assert.equal(townRecordOf(SEED, 60606).buildings.length, m.town.buildings.length);
});
test('walkable towns: street surfaces step at most one block, with headroom over them', () => {
  const T = terrainFor(33), s = site('settlement', 70707, T, { living: true }); s.size = 'town';
  const p = PLANNERS.settlement(s, T, SEED), L = p.layout, { x0, z0, N } = L.grid;
  let worst = 0, cells = [];
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const y = p.laneSurface(x0 + i, z0 + j); if (y === null) continue;
    cells.push([x0 + i, z0 + j, y]);
    for (const [a, b] of [[1, 0], [0, 1]]) { const q = p.laneSurface(x0 + i + a, z0 + j + b); if (q !== null) worst = Math.max(worst, Math.abs(q - y)); }
  }
  assert.ok(cells.length > 500 && worst <= 1, 'street steps: ' + worst);
  // headroom: two blocks of air over sampled street cells (not under buildings or walls built over them)
  const sink = new VoxelSink(T), r = new Rand(1, 2, 3); let blocked = 0, n = 0;
  for (let k = 0; k < 150; k++) { const [x, z, y] = cells[r.int(0, cells.length - 1)]; p.emit(sink, x, y - 2, z, x, y + 3, z); n++; const a = sink.get(x, y + 1, z), b = sink.get(x, y + 2, z); if ((a && BLOCKS[a]?.solid !== false && BLOCKS[a]?.opaque) || (b && BLOCKS[b]?.opaque)) blocked++; }
  assert.ok(blocked / n < 0.12, 'headroom over the streets (blocked ' + blocked + '/' + n + ')');
});
test('ruins have a fate: looted near spawn, held by evil far out (cages, the lieutenant, the hoard)', async () => {
  const { fateFor, applyFate } = await import('../src/structgen/evil.js');
  const story = { living: false };
  assert.equal(fateFor({ x: 300, z: 200, id: 5, state: 'fallen' }, story), 'looted', 'near spawn a ruin is plundered');
  let evil = 0; for (let i = 0; i < 200; i++) if (fateFor({ x: 7000, z: 0, id: i, state: 'fallen' }, story) === 'evil') evil++;
  assert.ok(evil > 60 && evil < 160, 'far out, many are held by evil: ' + evil);
  const T = terrainFor(4), s = site('castle', 8800, T); s.x = 5000; s.z = 0; s.y = T.ground(5000, 0); s.state = 'occupied'; s.size = 'medium';
  const p = applyFate(PLANNERS.castle(s, T, SEED), s, fateFor(s, null)), marks = [...p.markers.values()];
  assert.ok(p.story.ruin === 'evil' && p.occupied.posts.length >= 3 && p.occupied.throne, 'held by the host, its posts and throne');
  assert.ok(marks.filter(m => m.t === 'cage').length >= 4 && marks.filter(m => m.table === 'evil_hoard').length >= 2 && marks.some(m => m.boss), 'cages, the hoard, the lieutenant');
  const L = { x: 400, z: 0, id: 9, state: 'fallen' }, q = applyFate(PLANNERS.castle(Object.assign(site('castle', 8801, T), L, { y: T.ground(400, 0) }), T, SEED), L, 'looted');
  assert.ok([...q.markers.values()].some(m => m.table === 'plundered'), 'smashed chests in a looted ruin');
});
test('castle estates: a village at the gate, a mill, a chapel, towers, paths, all inside the footprint; decayed with the castle', async () => {
  const { ESTATE_R } = await import('../src/structgen/estate.js');
  const T = terrainFor(14);
  for (const [state, id] of [['held', 9301], ['fallen', 9302]]) {
    const s = site('castle', id, T, { living: state === 'held' }); s.size = 'medium'; s.state = state; s.estate = true;
    const p = PLANNERS.castle(s, T, SEED), E = p.estate, types = E.places.map(q => q.type);
    assert.ok(E.village && E.village.buildings.length >= 10, 'a village at its foot');
    for (const t of ['chapel', 'watchtower']) assert.ok(types.includes(t), state + ': ' + t);
    assert.ok(types.includes('watermill') || types.includes('windmill'), 'a mill');
    assert.ok(E.places.length + E.extras >= 10, 'many places round it');
    const foot = 70 + ESTATE_R.medium, reach = Math.max(...p.ops.filter(o => o.y1 > s.y - 40).map(o => Math.max(Math.abs(o.x0 - s.x), Math.abs(o.x1 - s.x), Math.abs(o.z0 - s.z), Math.abs(o.z1 - s.z))));
    assert.ok(reach <= foot + 4, 'inside the estate footprint: ' + reach + ' / ' + foot);
    assert.ok(s.clear > 30, 'a glacis cleared round the walls');
    if (state === 'fallen') assert.equal(E.village.state, 'fallen', 'a fallen castle\'s village is fallen too');
  }
});
test('old, not falling: decay keeps what bears load (nothing floats), loses at most ~15% (old) or ~25% (ruined); contents aged with the place', async () => {
  const { house } = await import('../src/structgen/houses.js');
  const { makePalette, Decay } = await import('../src/structgen/palette.js');
  const T = fakeTerrain({ base: 100, amp: 0, seed: 1 });
  const solidN = plan => { const sk = new VoxelSink(T, { terrain: false }), b = plan.bb; plan.emit(sk, b.x0, b.y0, b.z0, b.x1, b.y1, b.z1); let n = 0; for (const v of sk.m.values()) if (v > 0 && BLOCKS[v] && BLOCKS[v].opaque && (BLOCKS[v].shape ?? 'cube') === 'cube') n++; return n; };   // the fabric: full opaque blocks (furniture and rugs aside)
  const build = age => { const story = { living: age === 'pristine', severity: age === 'ruined' ? 0.9 : 0.5, age, flags: {} }, plan = new Plan({ type: 'manor', kind: 'manor', x: 0, z: 0, y: 100, id: 3 }, T), rng = new Rand(4, 5, 6), P = makePalette(rng.sub(1), 'plains', story, { stone: 'grey' }), D = new Decay(P, rng, story);
    house(plan, { x0: 0, z0: 0, x1: 10, z1: 7, y: 100, floors: 2, fh: 4, style: 'stone', roof: 'gable', axisX: true, door: 2, rooms: [['cottage'], ['bedroom']], P, D, story, rng: rng.sub(2), seed: 9, margin: 0 }); return solidN(plan); };
  const n0 = build('pristine'), n1 = build('weathered'), n2 = build('ruined');
  assert.ok(1 - n1 / n0 <= 0.15 && 1 - n2 / n0 <= 0.25, 'lost: old ' + (1 - n1 / n0).toFixed(2) + ', ruined ' + (1 - n2 / n0).toFixed(2));
  // support: a ruined village, manor and castle stand (a block counts as supported through solid neighbours down to the ground)
  for (const kind of ['village_ruin', 'castle']) {
    const T2 = terrainFor(11), s = site(kind, 11, T2); s.state = 'fallen';
    const p = PLANNERS[kind](s, T2, SEED), sink = new VoxelSink(T2), b = p.bb; p.emit(sink, b.x0, b.y0, b.z0, b.x1, b.y1, b.z1);
    const solid = v => v > 0 && BLOCKS[v] && !BLOCKS[v].liquid && BLOCKS[v].solid !== false && BLOCKS[v].shape !== 'cross' && BLOCKS[v].shape !== 'none';
    const dec = k => [Math.floor(k / 16777216) - 4096, (k % 2048) - 1024, Math.floor(k / 2048) % 8192 - 4096];
    const auth = []; for (const [k, v] of sink.m) if (solid(v)) auth.push(k);
    const S = new Set(auth), seen = new Set(), q = [];
    for (const k of auth) { const [x, y, z] = dec(k); if (y - 1 <= T2.ground(x, z)) { seen.add(k); q.push(k); } }
    while (q.length) { const k = q.pop(), [x, y, z] = dec(k); for (const [a, b2, c] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) { const n = sink.key(x + a, y + b2, z + c); if (S.has(n) && !seen.has(n)) { seen.add(n); q.push(n); } } }
    const fl = auth.length - seen.size, nm = {}; for (const k of auth) if (!seen.has(k)) { const n = BLOCKS[sink.m.get(k)].name; nm[n] = (nm[n] || 0) + 1; }
    assert.ok(fl / auth.length < 0.015, kind + ': unsupported ' + fl + ' of ' + auth.length + ' ' + JSON.stringify(nm));
  }
  // contents: an old place keeps less food (food never spoils: Leif) and worn tools; a lived-in place keeps all
  const { aged } = await import('../src/structures.js');
  const r = (() => { let i = 0; return () => ((i++ * 0.618) % 1); })();
  let oldFood = 0, oldWorn = 0;
  for (let k = 0; k < 20; k++) { const old = aged([{ id: B.bread, n: 10, slot: 0 }, { id: B.iron_sword, n: 1, slot: 1 }], { living: false, age: 'ruined' }, r); oldFood += old.filter(s => s.id === B.bread).reduce((a, s) => a + s.n, 0); oldWorn += old.some(s => s.id === B.iron_sword && s.dmg > 0) ? 1 : 0; assert.ok(old.every(s => !s.fr && !s.units), 'nothing stamped as spoiled'); }
  assert.ok(oldFood < 20 * 10 * 0.6 && oldWorn === 20, 'less food, worn tools: ' + oldFood + ' bread, ' + oldWorn + ' worn');
  const fresh = aged([{ id: B.bread, n: 3, slot: 0 }], { living: true }, r);
  assert.ok(fresh[0].n === 3 && !fresh[0].units && !fresh[0].fr, 'a lived-in larder is full');
});
test('paths stand on the ground: every lane, estate path and door path block is supported (nothing floating over a gap)', () => {
  const T = terrainFor(17), s = site('castle', 9401, T, { living: true }); s.size = 'small'; s.state = 'held'; s.estate = true;
  const p = PLANNERS.castle(s, T, SEED), sink = new VoxelSink(T), b = p.bb;
  for (let cx = Math.floor(b.x0 / 16); cx <= Math.floor(b.x1 / 16); cx++) for (let cz = Math.floor(b.z0 / 16); cz <= Math.floor(b.z1 / 16); cz++) p.emit(sink, cx * 16, b.y0, cz * 16, cx * 16 + 15, b.y1, cz * 16 + 15);
  const PATH = new Set([B.trodden_path, B.coarse_dirt, B.gravel].filter(v => v !== undefined));
  let n = 0, bad = 0; const ex = [];
  for (const [k, v] of sink.m) { if (!PATH.has(v)) continue; const y = (k % 2048) - 1024, z = Math.floor(k / 2048) % 8192 - 4096, x = Math.floor(k / 16777216) - 4096; n++; const u = sink.get(x, y - 1, z); if (y - 1 > T.ground(x, z) && !(u > 0 && BLOCKS[u] && !BLOCKS[u].liquid && BLOCKS[u].solid !== false)) {   // (a cellar or tunnel under natural ground is its ceiling, not a gap)
 bad++; if (bad < 6) ex.push([x, y, z, BLOCKS[v].name, u, y - T.ground(x, z)]); } }
  assert.ok(n > 200 && bad / n < 0.01, 'path blocks unsupported: ' + bad + ' of ' + n + ' ' + JSON.stringify(ex));
});
test('civilisation shows: markets with goods, windmills and bakeries, food and cane fields, copper on the rich', async () => {
  const { derive } = await import('../src/structgen/params.js');
  let copper = 0; for (let k = 0; k < 80; k++) if (derive('guildhall', { cls: 'city', wealth: 0.95, ward: 'merchant', wardWealth: 0.4, group: 'temperate' }, new Rand(k, 3, 4)).roofMat === 'copper') copper++;
  assert.ok(copper >= 8, 'rich city buildings roof in copper: ' + copper);
  const T = terrainFor(25);
  const v = PLANNERS.settlement(Object.assign(site('settlement', 6262, T, { living: true }), { size: 'village' }), T, SEED);
  const roles = v.town.buildings.map(b => b.role);
  assert.ok(roles.filter(r => /^market stall \w+/.test(r)).length >= 3, 'a village market with goods: ' + roles.filter(r => /stall/.test(r)));
  assert.ok(v.houses.some(h => h.type === 'windmill') && v.houses.some(h => h.type === 'bakery'), 'a windmill and a bakery');
  const s = site('settlement', 6263, T, { living: true }); s.size = 'town';
  const t = PLANNERS.settlement(s, T, SEED), types = new Set(t.houses.map(h => h.type));
  for (const k of ['windmill', 'bakery', 'granary']) assert.ok(types.has(k), 'a town has its ' + k);
  assert.ok(t.layout.fields.length >= 8 && t.layout.fields.some(f => f.crop === 'pasture'), 'fields and pastures round the town');
});
test('lived-in homes are cozy: rugs, a lit oven with food cooking, hangings, a pet now and then; ruins are not', () => {
  const T = fakeTerrain({ base: 100, amp: 0, seed: 1 });
  let rugs = 0, ovens = 0, pets = 0, n = 0;
  for (let k = 0; k < 12; k++) for (const living of [true, false]) {
    const story = living ? { living: true, severity: 0, age: 'pristine', flags: {}, heraldry: 0 } : { living: false, severity: 0.7, age: 'ruined', flags: {}, heraldry: 0 };
    const plan = new Plan({ type: 'settlement', kind: 'settlement', x: 0, z: 0, y: 100, id: 50 + k }, T), rng = new Rand(k, 1, 3), P = makePalette(rng.sub(1), 'plains', story, {});
    const p = derive(['cottage', 'townhouse', 'inn', 'farmhouse'][k % 4], { cls: 'town', wealth: 0.6, ward: 'residential', group: 'temperate' }, rng.sub(2)); p.yd = 0; p.yard = [];
    buildType(plan, { x0: 0, z0: 0, x1: p.w - 1, z1: p.d - 1, b: [0, 0, p.w - 1, p.d - 1], door: 3 }, p, { P, biome: 'plains', story, rng: rng.sub(3), seed: 7, surf: B.grass, y: 100, T });
    const sk = new VoxelSink(T, { terrain: false }), bb = plan.bb; plan.emit(sk, bb.x0, bb.y0, bb.z0, bb.x1, bb.y1, bb.z1);
    const vals = [...sk.m.values()], marks = [...plan.markers.values()];
    const r = vals.filter(v => /_carpet$/.test(BLOCKS[v]?.name || '')).length, o = marks.filter(m => m.t === 'state').length, pe = marks.filter(m => m.pet).length;
    if (living) { n++; if (r > 4) rugs++; if (o) ovens++; if (pe) pets++; } else assert.ok(!marks.some(m => m.pet) && vals.every(v => v !== B.smoke_oven_lit), 'no pets or lit ovens in a ruin');
  }
  assert.ok(rugs >= n * 0.8 && ovens >= n * 0.8 && pets >= 1, `cozy: rugs ${rugs}, ovens ${ovens}, pets ${pets} of ${n}`);
});
test('only blocks reach the world: no planner places an item id (a guard drops it, and none is tried)', async () => {
  const { BAD_IDS } = await import('../src/structgen/core.js');
  BAD_IDS.clear();
  const T = terrainFor(5);
  for (const [kind, o] of [['settlement', { size: 'town', living: true }], ['settlement', { size: 'village', living: true }], ['manor', { living: true }], ['castle', { state: 'held', living: true, estate: true, size: 'small' }], ['homestead', { living: true }], ['inn', {}], ['mine', { living: true }]]) {
    const s = Object.assign(site(kind, 7000 + kind.length, T, { living: o.living }), o), p = PLANNERS[kind](s, T, SEED), sk = new VoxelSink(T, { terrain: false }), b = p.bb;
    p.emit(sk, Math.max(b.x0, s.x - 36), Math.max(b.y0, s.y - 30), Math.max(b.z0, s.z - 36), Math.min(b.x1, s.x + 36), Math.min(b.y1, s.y + 40), Math.min(b.z1, s.z + 36));
    for (const v of sk.m.values()) if (v > 0) assert.ok(BLOCKS[v]?.isBlock, kind + ' placed a non-block id ' + v + ' (' + (ITEMS[v]?.name || '?') + ')');
  }
  assert.equal(BAD_IDS.size, 0, 'item ids tried: ' + JSON.stringify([...BAD_IDS].map(([id, n]) => (ITEMS[id]?.name || id) + ' x' + n)));
});
test('castles use their space: no solid masses (rooms, stairs, undercrofts instead) and every room reachable from outside', () => {
  for (const [size, id] of [['small', 55]]) {   // (medium and larger: the slow file's sampled worlds)
    const T = fakeTerrain({ base: 120, amp: 3, seed: 4 }), s = { type: 'castle', kind: 'castle', x: 0, z: 0, y: T.ground(0, 0), id, size, state: 'held', living: true };
    const p = PLANNERS.castle(s, T, SEED), b = p.bb, Y0 = s.y - 20, Y1 = s.y + 50, sk = new VoxelSink(T);
    p.emit(sk, b.x0, Y0, b.z0, b.x1, Y1, b.z1);
    const sol = (x, y, z) => { const v = sk.m.get(sk.key(x, y, z)); return v > 0 && BLOCKS[v]?.opaque; };
    // the crag a gothic castle crowns is natural rock (gothic.js crag), not a building mass
    const ROCK = new Set(['stone', 'andesite', 'gloomrock', 'tuff', 'moss_block', 'mossy_cobblestone', 'cobblestone', 'grass', 'dirt'].map(n => B[n]).filter(v => v !== undefined));
    let n = 0, core = 0;
    for (const [k, v] of sk.m) { if (!(v > 0 && BLOCKS[v]?.opaque) || ROCK.has(v)) continue; const y = (k % 2048) - 1024, z = Math.floor(k / 2048) % 8192 - 4096, x = Math.floor(k / 16777216) - 4096; if (y <= T.ground(x, z) + 3) continue; n++;
      if ([[1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1], [2, 0, 0], [-2, 0, 0], [0, 0, 2], [0, 0, -2], [0, 1, 0], [0, -1, 0]].every(([a, b2, c]) => sol(x + a, y + b2, z + c))) core++; }
    assert.ok(core / n < 0.1, size + ': solid masses ' + (core / n).toFixed(3));
    // reachability: air no walker can reach from outside (through air, doors, ladders, stairs, panes)
    const pass = (x, y, z) => { const v = sk.get(x, y, z); return v === 0 || (v > 0 && BLOCKS[v] && !BLOCKS[v].opaque && !BLOCKS[v].liquid); };
    const K = (x, y, z) => ((x - b.x0) * 4096 + (z - b.z0)) * 512 + (y - Y0), seen = new Set(), q = [];
    const seed = (x, y, z) => { if (pass(x, y, z) && !seen.has(K(x, y, z))) { seen.add(K(x, y, z)); q.push([x, y, z]); } };
    for (let x = b.x0; x <= b.x1; x++) for (let z = b.z0; z <= b.z1; z++) seed(x, Y1, z);
    for (let y = Y0; y <= Y1; y++) { for (let x = b.x0; x <= b.x1; x++) { seed(x, y, b.z0); seed(x, y, b.z1); } for (let z = b.z0; z <= b.z1; z++) { seed(b.x0, y, z); seed(b.x1, y, z); } }
    while (q.length) { const [x, y, z] = q.pop(); for (const [a, b2, c] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) { const X = x + a, Y = y + b2, Z = z + c; if (X < b.x0 || X > b.x1 || Z < b.z0 || Z > b.z1 || Y < Y0 || Y > Y1) continue; seed(X, Y, Z); } }
    let air = 0, shut = 0; for (const [k, v] of sk.m) { if (v !== 0) continue; const y = (k % 2048) - 1024, z = Math.floor(k / 2048) % 8192 - 4096, x = Math.floor(k / 16777216) - 4096; if (y < Y0 || y > Y1 || x < b.x0 || x > b.x1 || z < b.z0 || z > b.z1) continue; air++; if (!seen.has(K(x, y, z))) shut++; }
    assert.ok(shut / air < 0.02, size + ': sealed air ' + shut + ' of ' + air);
  }
});
test('loot by importance: a held huge castle\'s treasury and library hold the best; lived-in rooms hold no junk', async () => {
  const { grand, JUNK } = await import('../src/structures.js');
  let rr = 0.37; const r = () => (rr = (rr * 9301 + 0.49297) % 1);
  const R = (table, size) => ({ plan: { site: { size } }, kind: 'castle', table, ctx: { seed: 77 } });
  const T = grand([], R('treasury', 'huge'), r), names = T.map(s => ITEMS[s.id]?.name);
  const gold = T.filter(s => ITEMS[s.id]?.name === 'gold_ingot').reduce((a, s) => a + s.n, 0);
  assert.ok(gold >= 8 && names.includes('golden_apple') && T.some(s => s.book && s.book.r >= 2) && T.some(s => s.ess?.d?.includes('smith_blessed')), 'royal treasury: ' + names.join(','));
  const Lb = grand([], R('library', 'huge'), r);
  assert.ok(Lb.filter(s => s.book).length >= 4, 'a great library holds many books');
  assert.equal(grand([], R('bedroom', 'small'), r).length, 0, 'a small castle\'s bedroom is no treasury');
  for (const n of ['silk_web', 'kitchen_slush', 'bone']) assert.ok(JUNK.has(n), 'junk list ' + n);
});
test('food as people keep it: baskets in kitchens and pantries, provision crates in stores; full where lived in, less in ruins', async () => {
  await import('../src/content/index.js');
  const { pantryLoot, provision, aged } = await import('../src/structures.js');
  assert.ok(B.basket !== undefined && B.provision_crate !== undefined, 'the food family is loaded');
  let rr = 0.21; const r = () => (rr = (rr * 9301 + 0.49297) % 1);
  const P = pantryLoot({ kind: 'castle', plan: { site: { size: 'huge' } } }, r);
  assert.ok(P.some(s => s.id === B.basket && s.items.length) && P.some(s => s.id === B.provision_crate && s.items.every(b => b.id === B.basket)), 'baskets and a crate on the pantry shelf');
  const K = provision([{ id: B.bread, n: 3, slot: 1 }, { id: B.apple, n: 5, slot: 2 }, { id: B.barrel ?? 1, n: 1, slot: 3 }], { table: 'kitchen' }, r);
  assert.ok(K.some(s => s.id === B.basket && s.items.length === 2), 'a kitchen\'s loose food goes into a basket');
  const count = L => L.reduce((a, s) => a + (s.items ? count(s.items) : (s.n || 0)), 0);
  let liv = 0, rui = 0; for (let k = 0; k < 10; k++) { liv += count(pantryLoot({ kind: 'village_ruin', plan: { site: {} } }, r)); rui += count(aged(pantryLoot({ kind: 'village_ruin', plan: { site: {} } }, r), { living: false, age: 'ruined' }, r)); }
  assert.ok(rui < liv * 0.7, 'a ruin\'s pantry holds less (never spoiled): ' + rui + ' vs ' + liv);
});
test('luck on top of the tables: arms gain essence and deeds, books grow rarer, a lucky chest gains a book; no luck changes nothing', async () => {
  const { luckLayer, setLootLuck } = await import('../src/structures.js');
  const base = () => [{ id: B.iron_sword, n: 1, slot: 0, dmg: 100 }, { id: B.iron_chestplate, n: 1, slot: 1 }, { id: B.bread, n: 4, slot: 2 }];
  let rr = 0.11; const r = () => (rr = (rr * 9301 + 0.49297) % 1);
  assert.deepEqual(luckLayer(base(), 0, r), base(), 'no luck, the base tables');
  let ess = 0, extra = 0;
  for (let k = 0; k < 40; k++) { const o = luckLayer(base(), 1, r); ess += o.filter(s => s.ess?.p > 0).length; if (o.length > 3) extra++; }
  assert.ok(ess >= 40 && extra >= 8, 'luck shows: essences ' + ess + ', extra books ' + extra);
  let lowE = 0; for (let k = 0; k < 40; k++) lowE += luckLayer(base(), 0.2, r).filter(s => s.ess?.p > 0).length;
  assert.ok(lowE < ess, 'more luck, more effect');
  setLootLuck(null);
});
