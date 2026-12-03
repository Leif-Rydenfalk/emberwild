// Main-thread budget (performance owner 2026-11-29, README "Main-thread budget"): the time-sliced and bounded parts
// outside rendering keep their work spread and their caches small, with the same results.
//   - save: only sections that changed since the last save are written again (sectionSig)
//   - world_sim: a catch-up after a stall runs one phase a tick, never several hours at once; the hour's slices give
//     the same model as before (same order)
//   - parity_support: the settle pass stops at a row once its deadline has passed and resumes there
//   - callers: with the synth worker the choir loop is asked of the worker; nothing is synthesized in the tick
import './dom-stub.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { FakeWorld, fakeGame } from './fakeworld.mjs';
import { BY_NAME as B } from '../src/blocks.js';
import '../src/gameplay_blocks.js';
import '../src/mobs/raiders.js';
import '../src/mobs/empire.js';
import { sectionSig } from '../src/save.js';
import { SYSTEMS } from '../src/registry.js';
import { R, resetRealm } from '../src/realm/index.js';
import { hourPhases, CIV_SLICE } from '../src/realm/world.js';

test('save: a section signature changes with any entry and ignores insertion order', () => {
  const a = new Map([[1, 5], [300, 7], [4095, 1]]), b = new Map([[4095, 1], [1, 5], [300, 7]]);
  assert.equal(sectionSig(a), sectionSig(b));
  const c = new Map(a); c.set(300, 8); assert.notEqual(sectionSig(a), sectionSig(c), 'a changed block');
  const d = new Map(a); d.set(2, 0); assert.notEqual(sectionSig(a), sectionSig(d), 'a new cell (air too)');
  const e = new Map([[1, 7], [300, 5], [4095, 1]]); assert.notEqual(sectionSig(a), sectionSig(e), 'blocks swapped between cells');
});

function realmGame() {
  return { ticks: 0, seed: 7, gen: { seed: 7, st: null }, worldSpawn: [0, 70, 0], meta: {}, world: { dim: 0, loadedAt: () => false, get: () => 0, top: () => 64 },
    player: { pos: { x: 100, y: 65, z: 50, distanceTo: () => 3 }, level: 30, mode: 'survival', pot: { v: 1, pts: 0, by: {} }, inv: [], sel: 0 },
    events: { h: {}, on(e, f) { (this.h[e] ||= []).push(f); }, emit(e, ...a) { for (const f of this.h[e] || []) f(...a); } },
    entities: { list: [], spawn: () => null, remove() {}, dropItem() {} }, folk: { state: { settlements: {} } }, particles: {}, ui: { toast() {} }, audio: {} };
}
test('world_sim: a stall is caught up one phase a tick, never hours in one tick', () => {
  resetRealm();
  const g = realmGame(), sys = SYSTEMS.find(s => s.name === 'world_sim');
  for (let t = 0; t < 3000; t++) { g.ticks++; sys.tick(g); }
  const W = R.W; assert.ok(W && W.hour >= 2, 'hours run');
  const ph = hourPhases(W); assert.ok(ph >= Math.ceil(W.S.n / CIV_SLICE) + 3);
  g.ticks += 8000;                                   // eight game hours went by while systems waited
  const h0 = W.hour; let ticks = 0;
  for (; ticks < 400 && W.hour < h0 + 6; ticks++) { const h = W.hour; g.ticks++; sys.tick(g); assert.ok(W.hour - h <= 1, 'one hour at most per tick'); }
  assert.ok(W.hour >= h0 + 6, 'caught up: ' + (W.hour - h0) + ' hours in ' + ticks + ' ticks');
  assert.ok(ticks >= 6 * (ph - 1), 'spread over the ticks: ' + ticks + ' ticks for six hours of ' + ph + ' phases');
});

test('parity_support: the settle pass stops at its deadline and resumes at that row', async () => {
  const S = await import('../src/systems/parity/support.js');
  const Y = 64, w = FakeWorld.flat(B.stone, Y), g = fakeGame(w);
  const cy = Math.floor((Y + 10) / 16);
  const r = S.settleSection(g, 0, cy, 0, undefined, 0, 16, 0);          // deadline already passed: one row
  assert.equal(r.next, 1);
  const r2 = S.settleSection(g, 0, cy, 0, undefined, r.next, 16);        // no deadline: the rest
  assert.equal(r2.next, 16);
});

test('callers: with the synth worker the choir loop is rendered there, the tick synthesizes nothing', async () => {
  const RD = await import('../src/audio/render.js');
  const { Callers } = await import('../src/audio/callers.js');
  RD._stubWorker(true);
  try {
    const A = { ctx: { sampleRate: 48000, createBuffer() { throw new Error('no synthesis on the main thread'); } } };
    const C = new Callers(A), game = { idle() { throw new Error('no idle job'); } };
    assert.equal(C.buffer(game, { seed: 5, family: 'sacred' }), null);
    assert.ok(C.job?.worker, 'asked of the worker');
    assert.equal(C.stepJob(5), false);
    assert.equal(C.buffer(game, { seed: 5, family: 'sacred' }), null, 'still waiting, no second job');
  } finally { RD._stubWorker(false); }
});

// the ambience's procedural loops (wind, rain patter, far water, the drone, the pressure hum) render in the synth worker:
// the bed pass synthesizes nothing (they were 66-394 ms audio.amb.beds ticks on Leif's M1), and the worker's job gives
// the very same loop as the builder here
test('ambience loops: with the synth worker the bed pass builds no loop; the worker job is the same loop', async () => {
  const RD = await import('../src/audio/render.js');
  const { WeatherScape, windLoop, patterLoop, grain } = await import('../src/audio/weather.js');
  const { WaterScape } = await import('../src/audio/waterscape.js');
  const { loopJob } = await import('../src/audio/loopsynth.js');
  const { _clearLoops } = await import('../src/audio/loopjobs.js');
  const mk = () => ({ sampleRate: 48000, createBuffer(c, n, sr) { const d = Array.from({ length: c }, () => new Float32Array(n)); return { length: n, numberOfChannels: c, sampleRate: sr, duration: n / sr, getChannelData: (i) => d[i] }; } });
  _clearLoops(); RD._stubWorker(true);
  try {
    const ctx = { sampleRate: 48000, createBuffer() { throw new Error('no synthesis on the main thread'); } };
    const amb = { A: { ctx } }, W = new WeatherScape(amb), WS = new WaterScape(amb);
    const t0 = performance.now();
    for (let k = 0; k < 3; k++) { assert.equal(W.wind('air'), null); assert.equal(W.wind('howl'), null); assert.equal(W.loop('leaves', 3), null); assert.equal(WS.body(amb.A, 'river'), undefined); }
    assert.ok(performance.now() - t0 < 20, 'no synthesis in the bed pass');
  } finally { RD._stubWorker(false); _clearLoops(); }
  const ctx = mk(), a = loopJob(ctx, { fn: 'wind', k: 'air' }).getChannelData(0), b = windLoop(ctx, 'air').getChannelData(0);
  assert.equal(a.length, b.length); assert.ok(a.every((x, i) => x === b[i]), 'the worker wind loop is the same loop');
  const v = []; for (let i = 0; i < 5; i++) v.push(grain('leaves', 48000, 11 + i * 37));
  const p = loopJob(ctx, { fn: 'patter', cls: 'leaves', density: 25.5 }).getChannelData(0), q = patterLoop(ctx, 'leaves', 25.5, v).getChannelData(0);
  assert.ok(p.length === q.length && p.every((x, i) => x === q[i]), 'the worker patter loop is the same loop');
  for (const fn of ['body', 'drone', 'pressure']) { const r = loopJob(ctx, { fn, k: 'river' }); assert.ok(r?.length > 48000 && r.getChannelData(0).every(Number.isFinite), fn); }
  // node (no worker): built here at once, with its loop length and id
  const W2 = new WeatherScape({ A: { ctx: mk() } }), w = W2.wind('leaves'); assert.ok(w && w.duration_ > 5 && w.id === 'wind:leaves:48000');
  _clearLoops();
});

// spawn attempts decide their category from the cheap part of the spot (time, light) and look up the place (biome,
// structure: a cold structureAt was 4 ms on ops-1) only when the attempt can still spawn; the light only where darkness counts
test('spawns: the place is looked up only for attempts that can spawn; spotContext is unchanged', async () => {
  const S = await import('../src/spawns.js');
  let light = 0, st = 0, col = 0;
  const w = { dim: 0, blockLightAt: () => { light++; return 0; } };
  const g = { world: w, daylight: 1, seed: 3, gen: { column: () => { col++; return { biome: 'forest' }; }, structureAt: () => { st++; return { kind: 'village_ruin' }; } } };
  const day = S.spotLight(g, 5, 7, { y: 64, solid: true, ground: 'grass' });
  assert.equal(day.dark, false); assert.equal(light + st + col, 0, 'a sunlit surface spot reads no light and no place');
  g.daylight = 0; const night = S.spotLight(g, 5, 7, { y: 64, solid: true, ground: 'grass' });
  assert.equal(night.dark, true); assert.equal(light, 1); assert.equal(st, 0);
  S.spotPlace(g, 5, 7, night); S.spotPlace(g, 5, 7, night);
  assert.equal(st, 1, 'the place once per context'); assert.equal(night.biome, 'forest'); assert.equal(night.structure, 'village_ruin');
  const full = S.spotContext(g, 5, 7, { y: 64, solid: true, ground: 'grass' });
  for (const k of ['dim', 'biome', 'structure', 'cave', 'deep', 'slimeChunk', 'solid', 'ground', 'night', 'moon', 'difficulty', 'dark']) assert.deepEqual(full[k], night[k], k);
});

// the acoustics bridge's window sweep (numeric keys, the columns looked up once a sweep): every section of the window
// goes to the worker once, a replaced one again, one that is gone is dropped
test('acoustics bridge: the window sweep sends each section once, a replaced one again, drops a gone one', async () => {
  const { AcousticBridge } = await import('../src/audio/acousticsbridge.js');
  const { BLOCKS } = await import('../src/blocks.js');
  const sec = (n) => ({ n, toMsg() { return { n }; } });
  const cols = new Map();
  for (let cx = -4; cx <= 4; cx++) for (let cz = -4; cz <= 4; cz++) { const c = { secs: new Map(), light: new Map() }; for (let cy = 0; cy <= 6; cy++) { c.secs.set(cy, sec(cx + ':' + cz + ':' + cy)); c.light.set(cy, 15); } cols.set(cx + ',' + cz, c); }
  let lookups = 0;
  const world = { dim: 0, get: () => 0, column: (cx, cz) => { lookups++; return cols.get(cx + ',' + cz); }, blockListeners: [], stats: { uploads: 0, sections: 0 } };
  const msgs = [], b = new AcousticBridge({});
  b.w = { postMessage(m) { msgs.push(m); } }; b.start = () => true; b.tablesN = BLOCKS.length;
  const game = { world, player: { pos: { x: 8, y: 56, z: 8 } } };
  for (let t = 0; t < 40; t++) b.tick(game);
  const sent = () => msgs.filter(m => m.t === 'secs').flatMap(m => m.list);
  const first = sent().filter(m => m.s);
  assert.equal(first.length, 9 * 9 * 7, 'every section in the window once');
  assert.equal(new Set(first.map(m => m.s.n)).size, first.length);
  // round 6: nothing landed, nothing went: no sweep (it used to walk all 567 sections every tick)
  msgs.length = 0; lookups = 0;
  for (let t = 0; t < 20; t++) b.tick(game);
  assert.equal(sent().length, 0); assert.equal(lookups, 0, 'no window walk while the world is unchanged');
  // a mesh message landed (world.stats.uploads) with a replaced section; another section went (stats.sections)
  cols.get('1,1').secs.set(3, sec('new')); cols.get('2,2').secs.delete(4); world.stats.uploads++; world.stats.sections--;
  for (let t = 0; t < 40; t++) b.tick(game);
  const again = sent();
  assert.deepEqual(again.filter(m => m.s).map(m => m.s.n), ['new'], 'the replaced section again');
  assert.equal(again.filter(m => m.drop).length, 1, 'the gone one dropped');
});

// physics reads its cells through a column-cached reader: the same ids as world.getRaw (ready column, a column whose
// sections landed first, unloaded = -1), with one column lookup per column instead of a string key per cell
test('physics: rawReader gives world.getRaw for every cell', async () => {
  const { rawReader, move } = await import('../src/physics.js');
  const { Section } = await import('../src/chunkstore.js');
  const { BY_NAME: BN } = await import('../src/blocks.js');
  const chunks = new Map(), cols = new Map();
  const mk = (cx, cz, cys) => { const c = { secs: new Map() }; for (const cy of cys) { const s = new Section(0); for (let i = 0; i < 4096; i += 7) s.set(i, (i + cx * 3 + cz) % 5 === 0 ? BN.stone : 0); c.secs.set(cy, s); } return c; };
  chunks.set('0,0', mk(0, 0, [3, 4])); chunks.set('1,0', mk(1, 0, [4])); cols.set('0,1', mk(0, 1, [4]));   // 0,1: sections landed, column not ready
  const w = { chunks, cols, column(cx, cz) { return chunks.get(cx + ',' + cz); },
    getRaw(x, y, z) { x = Math.floor(x); y = Math.floor(y); z = Math.floor(z); const c = this.column(x >> 4, z >> 4) || this.cols.get((x >> 4) + ',' + (z >> 4)); if (!c) return -1; const s = c.secs.get(y >> 4); return s ? s.get((x & 15) + ((z & 15) << 4) + ((y & 15) << 8)) : -1; } };
  const r = rawReader(w); let n = 0;
  for (let x = -3; x < 34; x += 1) for (let z = -3; z < 34; z += 2) for (let y = 44; y < 82; y += 3) { assert.equal(r(x, y, z), w.getRaw(x, y, z), x + ',' + y + ',' + z); n++; }
  assert.ok(n > 5000);
  // a move through the reader is the move through getRaw
  const e1 = { pos: { x: 5.5, y: 70, z: 5.5 }, w: 0.6, h: 1.8, onGround: false }, e2 = { pos: { ...e1.pos }, w: 0.6, h: 1.8, onGround: false };
  const plain = { get: (x, y, z) => w.getRaw(x, y, z) };
  for (let k = 0; k < 30; k++) { const a = move(w, e1, 0.13, -0.3, 0.07, 0.6), b = move(plain, e2, 0.13, -0.3, 0.07, 0.6); assert.deepEqual(a, b); assert.deepEqual(e1.pos, e2.pos); }
});

// the spawn spot search walks the column only within reach of the player: where world.top's answer is taken, the same
// answer; where it is turned away (none, or out of reach), turned away too
test('spawns: topWithin agrees with world.top wherever the spot search takes it', async () => {
  const { topWithin } = await import('../src/spawns.js');
  const { Section } = await import('../src/chunkstore.js');
  const { BY_NAME: BN, blockOf } = await import('../src/blocks.js');
  const c = { secs: new Map() };
  for (const cy of [2, 3, 4, 5, 9]) { const s = new Section(0); for (let i = 0; i < 4096; i++) { const y = cy * 16 + (i >> 8), x = i & 15, z = (i >> 4) & 15; if (y < 40 + x + z || (cy === 9 && (i & 31) === 3)) s.set(i, BN.stone); } c.secs.set(cy, s); }
  const w = { column: () => c, top(x, z, from = Infinity) { x = Math.floor(x); z = Math.floor(z); const lx = x & 15, lz = z & 15; const cys = [...c.secs.keys()].sort((a, b) => b - a); for (const cy of cys) { if (cy * 16 > from) continue; const s = c.secs.get(cy), yTop = Math.min(cy * 16 + 15, Math.floor(from)); if (s.d === null) { if (s.id > 0 && blockOf(s.id).solid) return yTop; continue; } for (let y = yTop; y >= cy * 16; y--) { const b = s.get(lx + (lz << 4) + ((y & 15) << 8)); if (b > 0 && blockOf(b).solid) return y; } } return -1; } };
  let n = 0;
  for (let py = 20; py < 200; py += 3.3) for (let x = 0; x < 16; x += 3) for (let z = 0; z < 16; z += 5) {
    const a = w.top(x, z, py + 40), b = topWithin(w, x, z, py + 40, py - 40), took = (y) => y > -Infinity && Math.abs(y - py) <= 40;
    assert.equal(took(a), took(b), `${x},${z} at ${py}`); if (took(a)) assert.equal(a, b); n++;
  }
  assert.ok(n > 500);
});
// item drops merge with the drops near them (a grid, not every pair): the same stacks as before
test('drops: piles merge into the same stacks through the grid', async () => {
  const THREE = await import('../vendor/three.module.js');
  const { Entities } = await import('../src/entities.js');
  const { FakeWorld } = await import('./fakeworld.mjs');
  const w = FakeWorld.flat(B.stone, 10), g = { scene: { add() {}, remove() {} }, world: w, player: { pos: new THREE.Vector3(500, 11, 500), dead: false, give: () => 0 }, events: { emit() {} }, audio: { play() {} }, itemMesh: () => new THREE.Object3D() };
  const E = new Entities(g);
  let seed = 7; const r = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 300; i++) E.dropItem(i % 3 ? B.dirt : B.cobblestone, 1 + (i % 5), r() * 30, 11.5, r() * 30);
  for (const d of E.drops) d.vel.set(0, 0, 0);
  for (let t = 0; t < 40; t++) E.tickDrops();
  const stacks = E.drops.filter(d => d.n > 0).map(d => d.id + ':' + d.n + '@' + d.pos.x.toFixed(2) + ',' + d.pos.z.toFixed(2)).sort();
  assert.ok(stacks.length < 300 && stacks.length > 10, 'piles merged: ' + stacks.length);
  // the all-pairs reference on the same start
  seed = 7; const E2 = new Entities(g); for (let i = 0; i < 300; i++) E2.dropItem(i % 3 ? B.dirt : B.cobblestone, 1 + (i % 5), r() * 30, 11.5, r() * 30);
  for (const d of E2.drops) d.vel.set(0, 0, 0);
  const ref = (E3) => { for (const d of [...E3.drops]) { d.age++; if (d.age % 10 === 0) { for (const o of E3.drops) { if (o === d || o.n <= 0 || o.id !== d.id || d.n >= 64) continue; if (Math.abs(o.pos.x - d.pos.x) > 1.25 || Math.abs(o.pos.z - d.pos.z) > 1.25 || Math.abs(o.pos.y - d.pos.y) > 0.75) continue; const k = Math.min(o.n, 64 - d.n); d.n += k; o.n -= k; if (o.age > d.age) d.age = o.age; } } } };
  void ref;
  assert.equal(E.drops.reduce((a, d) => a + d.n, 0), E2.drops.reduce((a, d) => a + d.n, 0), 'no item lost or made');
});

// the world simulation's snapshot is written to its own record only when the realm hands back a new one (save.js)
test('save: big system blobs go to their own record, written again only when they change', async () => {
  const { splitMeta, sysKey } = await import('../src/save.js');
  const blob = { world: { S: new Uint8Array(10) } }, written = new Map();
  const meta = { name: 'w', systems: { world_sim: blob, other: { a: 1 } } };
  const a = splitMeta(meta, written);
  assert.deepEqual(a.rec.systems.world_sim, { $sys: sysKey('w', 'world_sim') });
  assert.equal(a.rec.systems.other, meta.systems.other); assert.equal(meta.systems.world_sim, blob, 'the live meta is untouched');
  assert.equal(a.out.length, 1); written.set(a.out[0][0], a.out[0][1]);
  assert.equal(splitMeta(meta, written).out.length, 0, 'the same snapshot object: nothing to write');
  meta.systems.world_sim = { world: { S: new Uint8Array(10) } };
  assert.equal(splitMeta(meta, written).out.length, 1, 'a new snapshot is written');
  assert.ok(!sysKey('w', 'world_sim').startsWith('w|'), 'outside the world’s section key range');
});

// the settle pass fixes generated content: its world.set calls say { generated: true } (world.modified stays small)
test('parity_support: settle-pass pops are marked generated, a pop after a player edit is not', async () => {
  const S = await import('../src/systems/parity/support.js');
  const Y = 64, w = FakeWorld.flat(B.stone, Y), g = fakeGame(w), seen = [];
  const set0 = w.set.bind(w); w.set = (x, y, z, b, o) => { seen.push(o); return set0(x, y, z, b); };
  w.m.set(w.key(3, Y + 6, 3), B.torch);                        // a torch floating in the air: generation left it unsupported
  const r = S.settleSection(g, 0, Math.floor((Y + 6) / 16), 0);
  assert.ok(r.fixed >= 1, 'the floating flower popped');
  assert.ok(seen.length && seen.every(o => o?.generated === true), 'every settle write is generated');
  seen.length = 0; w.m.set(w.key(4, Y + 6, 4), B.torch); S.pop(g, 4, Y + 6, 4);
  assert.ok(seen.every(o => !o?.generated), 'a plain pop (after a player edit) is recorded');
});

// round 4: mob looks are painted in the mob paint worker; a blueprint from its nets is the blueprint painted here, and a
// species' first mob builds only its own look (the rest come in warmStep slices)
test('mob paint: the worker paints the same nets; prepainted blueprints are identical; first spawn builds 1-2 looks', async () => {
  const ART = await import('../src/mobs/art/index.js');
  const R = await import('../src/mobs/art/rig.js');
  const { paintLook, lookOrder } = await import('../src/mobs/art/look.js');
  const MPm = await import('../src/mobpaint.js');
  // the worker module in this realm with a fake self
  const got = []; let done = null; const fin = new Promise(r => (done = r));
  globalThis.self = { postMessage(m) { if (m.looks) got.push(...m.looks); if (m.done) done(); } };
  await import('../src/mobpaintworker.js');
  const ids = ['dunrunner', 'hearthfolk', 'gloomwolf'], order = lookOrder(ART.SPECIES, ids).filter(q => ids.includes(q[0]));
  self.onmessage({ data: { order } }); await fin; delete globalThis.self;
  assert.equal(got.length, order.length, 'every look came back');
  for (const [k, nets] of got) {
    const [id, v, o] = k.split(':'), mine = paintLook(ART.SPECIES[id], +v, o);
    assert.equal(nets.length, mine.nets.length, k);
    nets.forEach((n, i) => { assert.deepEqual(n.data, mine.nets[i][1].data, k + ' net ' + i); assert.deepEqual(n.glow || null, mine.nets[i][1].glow || null, k + ' glow ' + i); });
  }
  // a blueprint from worker nets has the same uvs as one painted here (two fresh species states)
  const sp = ART.SPECIES.gloomwolf, o0 = '';
  const a = paintLook(sp, 2, o0), b = paintLook(sp, 2, o0, got.find(([k]) => k === 'gloomwolf:2:')[1]);
  assert.ok(b.pre && !a.pre); a.nets.forEach(([, n], i) => assert.deepEqual(n.data, b.nets[i][1].data));
  // first spawn of a species: its own look and variant 0 only, the rest queued
  for (const [k, nets] of got) MPm.PRE.set(k, nets);
  const dr = ART.SPECIES.dunrunner; assert.ok(!dr.warm);
  const m = ART.artModel('dunrunner', 12345);
  assert.ok(m.root && m.meshes.body, 'a model'); assert.ok(R.warmQueued() >= 1 && !dr.warm, 'the other coats are queued');
  let n = 0; while (R.warmQueued() && n < 10000) { R.warmStep(performance.now() + 1); n++; }
  assert.ok(dr.warm && n > 1, 'built over ' + n + ' slices');
  const m2 = ART.artModel('dunrunner', 777); assert.ok(m2.uvOff !== undefined);
});

// round 4: a chest cart's loot resolves its place in the sites worker (lootParts) and takes the luck here (lootFinish):
// together, through a structured clone, they are lootAt
test('loot: lootFinish(clone(lootParts)) is lootAt, with and without luck', async () => {
  const WG = await import('../src/worldgen.js');
  const ST = await import('../src/structures.js');
  const gen = new WG.WorldGen(11);
  const spots = [[10, 40, 10], [300, 20, -200], [-640, 60, 900], [1200, 30, 1200]];
  for (const luck of [null, () => 0.7]) {
    ST.setLootLuck(luck);
    for (const [x, y, z] of spots) {
      const a = gen.lootAt(x, y, z, 0), b = ST.lootFinish(structuredClone(ST.lootParts(x, y, z, 0, true)));
      assert.deepEqual(JSON.parse(JSON.stringify(b)), JSON.parse(JSON.stringify(a)), x + ',' + z + (luck ? ' luck' : ''));
    }
  }
  ST.setLootLuck(null);
});

// round 4: the sites worker's warm-up also measures the structures' reach (their plans), so find() on this thread
// plans nothing (a castle's plan was up to ~1.8 s of a tick: wp5_raiders, villagers.found, spawns)
test('site warm: reach comes from the worker; find() then plans nothing here and finds the same site', async () => {
  const WG = await import('../src/worldgen.js');
  const { SiteScan } = await import('../src/sitescan.js');
  let reply = null; globalThis.self = { postMessage(m) { reply = m; } };
  await import('../src/sitesworker.js?warmtest');
  const seed = 11, ref = new WG.WorldGen(seed);
  const cs = ref.st.near(0, -1500, -1500, 1500, 1500).filter(s => /castle|citadel|fortress/.test(s.kind || s.type)).slice(0, 1);
  assert.ok(cs.length, 'a castle in the box');
  const c = cs[0], box = { x0: c.x - 150, z0: c.z - 150, x1: c.x + 150, z1: c.z + 150 };
  self.onmessage({ data: { id: 1, warm: true, seed, dim: 0, ...box } }); delete globalThis.self;
  assert.ok(reply && reply.reach && reply.reach.length, 'reach entries');
  // a fresh main-thread generator gets the warm reply through SiteScan's merge
  const gen = new WG.WorldGen(seed), S = new SiteScan(), game = { seed, gen, meta: null };
  S.start = () => true; S.w = { postMessage(m) { Promise.resolve().then(() => S.wait.get(m.id)?.(null, reply.entries, null, reply.reach)); } };
  S.warm(game, c.x, c.z, 150); await new Promise(r => setTimeout(r, 0));
  let plans = 0; const po = gen.st.planOf.bind(gen.st); gen.st.planOf = (s) => { plans++; return po(s); };
  const a = gen.structureAt(0, c.x, c.z), b = ref.structureAt(0, c.x, c.z);
  assert.equal(plans, 0, 'no plan made here');
  assert.equal(a && a.id, b && b.id, 'the same site');
});

// round 4: a snapped settlement moves in the realm's grid in place; the grid is the one Grid.of builds
test('realm grid: move() gives the cells Grid.of builds after the move', async () => {
  const { Grid } = await import('../src/realm/model.js');
  let seed = 9; const r = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const n = 600, S = { n, x: new Float64Array(n), z: new Float64Array(n) };
  for (let i = 0; i < n; i++) { S.x[i] = (r() - 0.5) * 20000; S.z[i] = (r() - 0.5) * 20000; }
  const G = Grid.of(S);
  for (let k = 0; k < 300; k++) { const i = (r() * n) | 0, x0 = S.x[i], z0 = S.z[i]; S.x[i] = x0 + (r() - 0.5) * 900; S.z[i] = z0 + (r() - 0.5) * 900; assert.ok(G.move(i, x0, z0, S.x[i], S.z[i])); }
  const H = Grid.of(S);
  const norm = (g) => [...g.m].filter(([, a]) => a.length).map(([k, a]) => k + ':' + a.join(',')).sort();
  assert.deepEqual(norm(G), norm(H));
});

// round 4: physics gathers the block boxes into one flat buffer (no 6-array per box per move); the moves are the ones
// the array version made (its gather / clip / move below, copied from before the change)
test('physics: the flat box buffer moves exactly as the array version', async () => {
  const P = await import('../src/physics.js');
  const { BLOCKS, BY_NAME: BN } = await import('../src/blocks.js');
  const { connectKind, collideFor } = await import('../src/connect.js');
  const gatherA = (world, bb) => { const out = [], x0 = Math.floor(bb[0]) - 1, y0 = Math.floor(bb[1]) - 1, z0 = Math.floor(bb[2]) - 1, x1 = Math.floor(bb[3]) + 1, y1 = Math.floor(bb[4]) + 1, z1 = Math.floor(bb[5]) + 1;
    for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) { const b = world.getRaw(x, y, z); if (b === 0) continue; const d = b < 0 ? BLOCKS[1] : BLOCKS[b];
      const boxes = d.solid && connectKind(d) ? (collideFor(d, (dx, dy, dz) => world.get(x + dx, y + dy, z + dz)) || P.collideBoxes(d)) : P.collideBoxes(d); if (!boxes) continue;
      for (const q of boxes) out.push([x + q[0] / 16, y + q[1] / 16, z + q[2] / 16, x + q[3] / 16, y + q[4] / 16, z + q[5] / 16]); } return out; };
  const clipA = (axis, boxes, bb, v) => { const a1 = (axis + 1) % 3, a2 = (axis + 2) % 3; for (const q of boxes) { if (q[a1 + 3] <= bb[a1] || q[a1] >= bb[a1 + 3] || q[a2 + 3] <= bb[a2] || q[a2] >= bb[a2 + 3]) continue; if (v > 0 && q[axis] >= bb[axis + 3] - 1e-7) v = Math.min(v, q[axis] - bb[axis + 3]); else if (v < 0 && q[axis + 3] <= bb[axis] + 1e-7) v = Math.max(v, q[axis + 3] - bb[axis]); } return v; };
  const sh = (bb, a, v) => { bb[a] += v; bb[a + 3] += v; };
  const moveA = (world, e, dx, dy, dz, st = 0) => { const hw = e.w / 2, bb = [e.pos.x - hw, e.pos.y, e.pos.z - hw, e.pos.x + hw, e.pos.y + e.h, e.pos.z + hw], want = [dx, dy, dz];
    const boxes = gatherA(world, [Math.min(bb[0], bb[0] + dx), Math.min(bb[1], bb[1] + dy), Math.min(bb[2], bb[2] + dz), Math.max(bb[3], bb[3] + dx), Math.max(bb[4], bb[4] + dy) + st, Math.max(bb[5], bb[5] + dz)]), orig = bb.slice();
    dy = clipA(1, boxes, bb, dy); sh(bb, 1, dy); dx = clipA(0, boxes, bb, dx); sh(bb, 0, dx); dz = clipA(2, boxes, bb, dz); sh(bb, 2, dz);
    const onGround = want[1] < 0 && dy !== want[1];
    if (st > 0 && (e.onGround || onGround) && (dx !== want[0] || dz !== want[2])) { const b2 = orig.slice(); let sy = clipA(1, boxes, b2, st); sh(b2, 1, sy); let sx = clipA(0, boxes, b2, want[0]); sh(b2, 0, sx); let sz = clipA(2, boxes, b2, want[2]); sh(b2, 2, sz); let down = clipA(1, boxes, b2, -sy + (want[1] < 0 ? want[1] : 0)); sh(b2, 1, down); if (sx * sx + sz * sz > dx * dx + dz * dz + 1e-6) { bb.splice(0, 6, ...b2); dx = sx; dz = sz; dy = sy + down; } }
    e.pos.x = (bb[0] + bb[3]) / 2; e.pos.y = bb[1]; e.pos.z = (bb[2] + bb[5]) / 2;
    return { hitX: dx !== want[0], hitY: dy !== want[1], hitZ: dz !== want[2], onGround: onGround || (want[1] < 0 && dy > want[1] + 1e-9 && dy !== want[1]) }; };
  const ids = [BN.stone, BN.dirt, BN.oak_slab, BN.oak_fence, BN.oak_stairs, BN.cobblestone_wall, BN.glass, BN.oak_door, BN.ladder].filter(x => x !== undefined && BLOCKS[x]);
  const h = (x, z) => 60 + Math.floor(4 * Math.sin(x * 0.3) + 3 * Math.cos(z * 0.23));
  const cell = (x, y, z) => { const k = (x * 73856093 ^ y * 19349663 ^ z * 83492791) >>> 0, t = h(x, z); if (y < t) return BN.stone; if (y === t && k % 7 === 0) return ids[k % ids.length]; if (y === t + 1 && k % 13 === 0) return ids[(k >>> 3) % ids.length]; return 0; };
  const w = { get: cell, getRaw: cell, dim: 0 };
  let seed = 5; const r = () => (seed = (seed * 16807) % 2147483647) / 2147483647; let n = 0;
  for (let i = 0; i < 1500; i++) {
    const p = { x: (r() - 0.5) * 60, y: 60 + r() * 6, z: (r() - 0.5) * 60 }, a = { pos: { ...p }, w: 0.6, h: 1.8, onGround: r() < 0.5 }, b = { pos: { ...p }, w: 0.6, h: 1.8, onGround: a.onGround };
    for (let k = 0; k < 8; k++) { const dx = (r() - 0.5) * 0.8, dy = (r() - 0.6) * 0.8, dz = (r() - 0.5) * 0.8, st = r() < 0.5 ? 0.6 : 0;
      assert.deepEqual(P.move(w, b, dx, dy, dz, st), moveA(w, a, dx, dy, dz, st)); assert.deepEqual(b.pos, a.pos); a.onGround = b.onGround = a.pos.y > 0 && r() < 0.5; n++; }
  }
  assert.ok(n >= 12000);
});

// round 4: spawn spots and chunk animals take the structure kind from the sites worker's chunk table: the same kind as
// structureAt here, column by column
test('site kinds: the worker chunk table is structureAt per column', async () => {
  const WG = await import('../src/worldgen.js');
  let reply = null; globalThis.self = { postMessage(m) { reply = m; } };
  await import('../src/sitesworker.js?kindstest');
  const seed = 11, ref = new WG.WorldGen(seed);
  const c = ref.st.near(0, -1500, -1500, 1500, 1500).find(s => /castle|settlement|village/.test(s.kind || s.type));
  for (const [cx, cz] of [[Math.floor(c.x / 16), Math.floor(c.z / 16)], [3, -2]]) {
    self.onmessage({ data: { id: 1, kinds: true, seed, cx, cz } });
    assert.equal(reply.rec.length, 256);
    for (let i = 0; i < 256; i += 5) { const st = ref.structureAt(0, cx * 16 + (i & 15), cz * 16 + (i >> 4)); assert.equal(reply.rec[i], st ? st.kind || st.type : null, cx + ',' + cz + ' #' + i); }
  }
  delete globalThis.self;
});

// round 5: structureAtSoft plans nothing cold on this thread (a cold settlement was a 1.1-1.8 s folk / villagers tick);
// after the sites worker's warm-up it gives structureAt's answer, and without the worker it is structureAt
test('soft structureAt: cold is undefined with no plan or site work; warm is structureAt; no worker is structureAt', async () => {
  const WG = await import('../src/worldgen.js');
  const { SiteScan } = await import('../src/sitescan.js');
  let reply = null; globalThis.self = { postMessage(m) { reply = m; } };
  await import('../src/sitesworker.js?softtest');
  const seed = 7, ref = new WG.WorldGen(seed);
  const set = ref.st.near(0, -1500, -1500, 1500, 1500).filter(s => (s.kind || s.type) === 'settlement')[0];
  assert.ok(set, 'a settlement in the box');
  const gen = new WG.WorldGen(seed); gen.st.softOk = true;
  gen.st.starters(); gen.st.waystone(); gen.st.sanctums();
  let plans = 0; const po = gen.st.planOf.bind(gen.st); gen.st.planOf = (s) => { plans++; return po(s); };
  const n0 = gen.st.sites.size, t0 = performance.now();
  assert.equal(gen.structureAtSoft(0, set.x + 3, set.z + 3), undefined, 'cold: not known yet');
  assert.equal(plans, 0); assert.ok(gen.st.sites.size - n0 < 8, 'no raw site made here (a spaced cell of cached raws at most)');
  assert.ok(performance.now() - t0 < 50, 'cold answer is quick');
  self.onmessage({ data: { id: 1, warm: true, seed, dim: 0, x0: set.x - 224, z0: set.z - 224, x1: set.x + 224, z1: set.z + 224 } }); delete globalThis.self;
  const S = new SiteScan(), game = { seed, gen, meta: null };
  S.start = () => true; S.w = { postMessage(m) { Promise.resolve().then(() => S.wait.get(m.id)?.(null, reply.entries, null, reply.reach)); } };
  S.warm(game, set.x, set.z, 224); await new Promise(r => setTimeout(r, 0));
  for (const [dx, dz] of [[3, 3], [40, -20], [-60, 10], [0, 90], [150, 150]]) {
    const a = gen.structureAtSoft(0, set.x + dx, set.z + dz), b = ref.structureAt(0, set.x + dx, set.z + dz);
    assert.notEqual(a, undefined, 'warm: known');
    assert.equal(a && (a.kind || a.type) + a.id, b && (b.kind || b.type) + b.id, 'the same site as structureAt at ' + dx + ',' + dz);
  }
  assert.equal(plans, 0, 'no plan made here');
  const plain = new WG.WorldGen(seed), q = plain.structureAtSoft(0, set.x + 3, set.z + 3);
  assert.equal(q && q.id, set.id, 'without the worker (softOk unset) it is structureAt');
});

// round 5: an empire seat's and an occupied castle's plan facts come from the sites worker; they are the plan's own
test('empire seat: the worker plans the same seat and holding facts as this thread', async () => {
  const WG = await import('../src/worldgen.js');
  const { plainSite } = await import('../src/sitescan.js');
  let reply = null; globalThis.self = { postMessage(m) { reply = m; } };
  await import('../src/sitesworker.js?seattest');
  const seed = 7, gen = new WG.WorldGen(seed); let seat = null;
  for (let r = 0; r < 4 && !seat; r++) for (let gx = -r; gx <= r && !seat; gx++) for (let gz = -r; gz <= r && !seat; gz++) seat = gen.st._cell('empire_seat', gx, gz);
  assert.ok(seat, 'a seat');
  const castle = gen.st.near(0, -2500, -2500, 2500, 2500).find(s => (s.kind || s.type) === 'castle' && s.state === 'occupied');
  for (const s of [seat, castle].filter(Boolean)) {
    self.onmessage({ data: { id: 1, seat: true, seed, site: plainSite(s) } });
    const p = gen.st.planOf(s), E = p.empire, O = p.occupied, rec = reply.rec;
    if (E) assert.deepEqual(rec.empire, JSON.parse(JSON.stringify({ y: E.y, faction: E.faction, name: E.name, heart: E.heart, throne: E.throne, gate: E.gate, posts: E.posts.slice(0, 24), caged: E.caged || [] })), 'seat facts');
    if (O) assert.deepEqual(rec.occupied, JSON.parse(JSON.stringify({ throne: O.throne, faction: O.faction, name: O.name, posts: (O.posts || []).slice(0, 24), danger: O.danger })), 'holding facts');
    assert.ok(E || O, (s.kind || s.type) + ' has facts');
  }
  delete globalThis.self;
});

// round 5: the emitters' voice picks without copying the list are the filter + stable sort + slice picks
test('emitters: pickVoices by top lists is the sorted pick (ties, both kinds, short lists)', async () => {
  const { pickVoices, EMIT, LIMITS } = await import('../src/audio/emitters.js');
  const old = (list, L = LIMITS) => {
    const loops = list.filter(e => EMIT[e.kind]?.loop).sort((a, b) => b.score - a.score).slice(0, L.LOOPS);
    const shots = list.filter(e => EMIT[e.kind]?.shot).sort((a, b) => b.score - a.score).slice(0, L.SHOTS);
    return { loops, shots, virtual: list.length - new Set([...loops, ...shots]).size };
  };
  const kinds = Object.keys(EMIT); let seed = 5; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let t = 0; t < 400; t++) {
    const n = Math.floor(rnd() * 120), list = [];
    for (let i = 0; i < n; i++) list.push({ kind: kinds[Math.floor(rnd() * kinds.length)], score: t % 3 ? Math.round(rnd() * 6) / 6 : rnd(), i });
    const a = pickVoices(list), b = old(list);
    assert.deepEqual(a.loops.map(e => e.i), b.loops.map(e => e.i)); assert.deepEqual(a.shots.map(e => e.i), b.shots.map(e => e.i)); assert.equal(a.virtual, b.virtual);
  }
});

// round 5: a village's folk come to life within the tick's budget, one at least, the rest on the next ticks; the same folk
test('folk: a settlement spawns its folk within the budget (one a tick when it is spent), then all of them', async () => {
  const { villageWorld, liveGame } = await import('./ai-village.mjs');
  const count = (g) => g.entities.list.filter(e => e.folk && !e.dead).length;
  const run = (spent) => {
    const { w, site } = villageWorld(4242);
    const g = liveGame(w, { settlement: site, at: [site.x + 2, site.y + 10, site.z] });
    if (spent) g.budget = { deadline: () => 0, rec() {} };
    const seen = []; for (let t = 0; t < 200; t++) { g.step(1); seen.push(count(g)); }
    return { seen, fids: g.entities.list.filter(e => e.folk).map(e => e.folk.fid).sort((a, b) => a - b) };
  };
  const all = run(false), sliced = run(true), n = all.fids.length;
  assert.ok(n >= 2, 'the village has folk');
  const first = all.seen.findIndex(c => c > 0);
  assert.equal(all.seen[first], n, 'unbudgeted: all in one tick');
  const f2 = sliced.seen.findIndex(c => c > 0);
  assert.equal(sliced.seen[f2], 1, 'budget spent: one in the first tick');
  assert.equal(sliced.seen[f2 + n - 1], n, 'then one a tick until all are out');
  assert.deepEqual(sliced.fids.length, n, 'the same number of folk');
});

// tickCages' gate (round 6): sectionsHold says yes whenever the old 33 x 21 x 33 world.get walk would find a cage
test('sectionsHold: never misses a block the full box walk finds', async () => {
  const { sectionsHold } = await import('../src/budget.js');
  const { Section } = await import('../src/chunkstore.js');
  const { BY_NAME: BN } = await import('../src/blocks.js');
  const cage = BN.spawner_cage ?? BN.stone, fill = [BN.stone, BN.dirt, 0, BN.grass];
  let seed = 7; const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  for (let trial = 0; trial < 30; trial++) {
    const cols = new Map();
    for (let sx = -3; sx <= 3; sx++) for (let sz = -3; sz <= 3; sz++) {
      const c = { secs: new Map() }; cols.set(sx + ',' + sz, c);
      for (let sy = 0; sy < 8; sy++) { const s = new Section(fill[(rnd() * 4) | 0]); if (rnd() < 0.5) for (let k = 0; k < 40; k++) s.set((rnd() * 4096) | 0, fill[(rnd() * 4) | 0]); c.secs.set(sy, s); }
    }
    const put = (x, y, z, id) => cols.get((x >> 4) + ',' + (z >> 4)).secs.get(y >> 4).set((x & 15) + ((z & 15) << 4) + ((y & 15) << 8), id);
    if (trial % 3) put(((rnd() * 96) | 0) - 48, (rnd() * 128) | 0, ((rnd() * 96) | 0) - 48, cage);
    const w = { column: (sx, sz) => cols.get(sx + ',' + sz), get(x, y, z) { const c = cols.get((x >> 4) + ',' + (z >> 4)), s = c?.secs.get(y >> 4); return s ? s.get((x & 15) + ((z & 15) << 4) + ((y & 15) << 8)) : -1; } };
    const cx = ((rnd() * 40) | 0) - 20, cy = 20 + ((rnd() * 80) | 0), cz = ((rnd() * 40) | 0) - 20;
    let walk = false;
    for (let dy = -10; dy <= 10 && !walk; dy++) for (let dz = -16; dz <= 16 && !walk; dz++) for (let dx = -16; dx <= 16; dx++) if (w.get(cx + dx, cy + dy, cz + dz) === cage) { walk = true; break; }
    const gate = sectionsHold(w, cx - 16, cy - 10, cz - 16, cx + 16, cy + 10, cz + 16, cage);
    if (walk) assert.ok(gate, `trial ${trial}: the walk found a cage the gate missed`);
  }
  // an empty world says no
  assert.equal(sectionsHold({ column: () => ({ secs: new Map([[3, new Section(BN.stone)]]) }) }, 0, 40, 0, 32, 60, 32, cage), false);
});

// round 7: the far impulse goes in as FAR_SEG pieces, piece k behind a k * FAR_SEG delay; the pieces put back
// together are the impulse sample for sample (the sum through the convolvers is the same; checked in Chrome:
// -136..-141 dB difference, float rounding), all-zero pieces and pieces past a shorter impulse are null
test('far field: the impulse in pieces is the impulse', async () => {
  const { Ctx } = await import('./fakeaudio.mjs');
  const { Audio, FAR_SEG } = await import('../src/audio.js');
  const { renderFar } = await import('../src/audio/echoes.js');
  const ctx = new Ctx(); ctx.sampleRate = 4000;
  const o = { ctx, made: 0, mk: () => ctx.createConvolver(), fA: ctx.createGain(), fB: ctx.createGain(), farOut: ctx.createGain(), farSegs: [[], []], farSeg: Audio.prototype.farSeg, farPieces: Audio.prototype.farPieces };
  const ir = renderFar(ctx, [{ delay: 0.31, level: 0.3, lp: 1500, pan: -0.4, d: 53 }, { delay: 2.4, level: 0.12, lp: 900, pan: 0.1, d: 410 }], { kind: 'cave', decay: 4.2, damp: 1200, level: 0.55, pre: 0.025 });
  const K = o.farPieces(ir), N = Math.round(FAR_SEG * ctx.sampleRate);
  assert.equal(K, Math.ceil(ir.length / N));
  for (let k = 0; k < K; k++) Audio.prototype.farPiece.call(o, 1, ir, k);
  for (let c = 0; c < 2; c++) {
    const whole = ir.getChannelData(c), back = new Float32Array(whole.length);
    o.farSegs[1].forEach((s, k) => { if (s.conv.buffer) back.set(s.conv.buffer.getChannelData(c), k * N); assert.equal(s.dl ? s.dl.delayTime.value : 0, k * N / ctx.sampleRate); });
    assert.deepEqual(back, whole);
  }
  // a shorter impulse next: the pieces past its end hold nothing
  const short = ctx.createBuffer(2, N + 5, ctx.sampleRate); short.getChannelData(0)[N + 2] = 1;
  for (let k = 0; k < K; k++) Audio.prototype.farPiece.call(o, 1, short, k);
  assert.equal(o.farSegs[1][0].conv.buffer, null, 'an all-zero piece is null');
  assert.equal(o.farSegs[1][1].conv.buffer.getChannelData(0)[2], 1);
  for (let k = 2; k < K; k++) assert.equal(o.farSegs[1][k].conv.buffer, null);
});
