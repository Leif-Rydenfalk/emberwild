// Classic densities: per-player caps scaled by the loaded area, chunk-generation herds kept with their chunk, bats.
import test from 'node:test';
import assert from 'node:assert/strict';
import { FakeWorld } from './fakeworld.mjs';
import { BY_NAME as B } from '../src/blocks.js';
import '../src/gameplay_blocks.js';
import { MOBS } from '../src/entities.js';
import '../src/mobs/hostile.js';
import '../src/mobs/animals.js';
import '../src/systems/parity/index.js';
import { spawnTick, SPAWNS } from '../src/spawns.js';
import { populate, restore, STASH, POP } from '../src/systems/parity/populate.js';
import * as BAL from '../src/balance.js';

function mulberry(a) { return () => { a = (a + 0x6D2B79F5) | 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function setup(biome = 'plains', far = true) {
  const w = FakeWorld.flat(B.grass, 64); w.dim = 0; w.loadedAt = () => true;
  const list = [];
  const E = { list, spawn(type, x, y, z) { const def = MOBS[type]; if (!def) return null; const e = { type, def, pos: { x, y, z }, ai: {}, fx: { add() {} }, health: def.health }; list.push(e); return e; } };
  const g = { world: w, player: { pos: { x: 0, y: 65, z: 0 } }, daylight: 0, ticks: 0, seed: 3, settings: { rd: 8 }, worldSpawn: far ? [9000, 65, 0] : [0, 65, 0], gen: { column: () => ({ biome }), structureAt: () => null }, entities: E };
  E.game = g; return { g, E, list };
}
test('classic caps: up to 70 monsters at night in the full loaded area (danger 1), fewer near spawn; caps scale with the area', () => {
  const { g, E, list } = setup('plains', true), r = mulberry(5);
  for (let t = 0; t < 4000; t++) { g.ticks = t; spawnTick(E, { rand: r }); }
  const host = list.filter(e => e.def.hostile).length; console.log('DENSITY night plains far out: monsters', host, 'animals', list.filter(e => !e.def.hostile).length);
  assert.ok(host > 40 && host <= 70 + 3, 'monsters at night far out: ' + host);
  const near = setup('plains', false), r2 = mulberry(5);
  for (let t = 0; t < 4000; t++) { near.g.ticks = t; spawnTick(near.E, { rand: r2 }); }
  assert.ok(near.list.filter(e => e.def.hostile).length <= Math.round(70 * 0.15) + 3, 'near spawn: a few at most');
  const small = setup('plains', true); small.g.settings.rd = 4; const r3 = mulberry(5);
  for (let t = 0; t < 4000; t++) { small.g.ticks = t; spawnTick(small.E, { rand: r3 }); }
  assert.ok(small.list.filter(e => e.def.hostile).length <= Math.round(70 * 81 / 289) + 3, 'a small loaded area: a scaled cap');
});
test('chunk-generation herds: about 10% of new chunks get a pack; walked away from, they wait with their chunk', () => {
  const { g, list } = setup('plains', true); g.entities = setup().E; g.entities.game = g;
  POP.clear(); STASH.clear(); const r = mulberry(9); let made = 0;
  for (let cx = 0; cx < 20; cx++) for (let cz = 0; cz < 20; cz++) made += populate(g, cx, cz, r);
  console.log('DENSITY chunk-gen animals per 400 chunks', made); assert.ok(made >= 60 && made <= 200, 'animals from 400 new chunks: ' + made);
  assert.equal(populate(g, 0, 0, r), 0, 'a chunk is populated once');
  const e = g.entities.list[0]; e.onDespawn(e); assert.ok(STASH.get(e.chunkKey).length === 1);
  const [cx, cz] = e.chunkKey.split(':')[1].split(',').map(Number), before = g.entities.list.length;
  assert.equal(restore(g, cx, cz), 1); assert.equal(g.entities.list.length, before + 1, 'back when the chunk loads');
  void list;
});
test('bats: an ambient row in caves, packs of 8, cap 15', () => {
  const row = SPAWNS.overworld.ambient?.find(e => e.type === 'duskbat'); assert.ok(row && row.n[0] === 8 && row.cave);
  assert.equal(BAL.MOB_CAPS.ambient, 15); assert.equal(BAL.MOB_CAPS.monster, 70); assert.equal(BAL.MOB_CAPS.creature, 10);
});

test('bestiary: new kinds exist with brains and spawn rows; elites are named, tougher and carry loot; the stalker hunts by sound', async () => {
  const Bs = await import('../src/systems/parity/bestiary.js'), { AI } = await import('../src/registry.js');
  for (const t of ['bog_body', 'grave_knight', 'bone_rider', 'burrower', 'glow_crawler', 'deep_stalker', 'fallow_deer', 'wild_boar', 'songbird', 'barn_owl', 'firefly', 'duskbat']) {
    assert.ok(MOBS[t]?.display && AI[MOBS[t].ai], t); assert.ok(typeof MOBS[t].model === 'function', t);
    assert.ok(Object.values(SPAWNS.overworld).some(rows => rows.some(r => r.type === t)), t + ' spawns somewhere');
  }
  const e = { def: MOBS.bog_body, health: 20, pos: { x: 0, y: 0, z: 0 } }; Bs.makeElite(e, () => 0);
  assert.equal(e.health, 60); assert.ok(e.tag.startsWith('Bog Body ')); assert.ok(e.eliteLoot.length >= 3 && e.persist);
  const { g } = setup(); g.player.vel = { x: 0, z: 0 }; g.player.hurt = () => true; g.ticks = 10;
  const st = { type: 'deep_stalker', def: MOBS.deep_stalker, pos: { x: 6, y: 65, z: 0 }, vel: { x: 0, y: 0, z: 0 }, ai: { cd: 0 }, h: 2.2, w: 0.8, onGround: true, hurt: 0 };
  const c = { dx: -6, dy: 0, dz: 0, dist: 6, target: true, game: g, face() {} };
  AI.deepstalker(null, st, c); assert.ok(!st.mem, 'a still player is not heard');
  g.player.vel = { x: 0.1, z: 0 }; AI.deepstalker(null, st, c); assert.ok(st.mem, 'footsteps are');
});

test('structure markers: carts on mine rails (chest carts with loot), pen livestock kept with their chunk, the keep boss with guards; once only', async () => {
  const Pp = await import('../src/systems/parity/populate.js'), V = await import('../src/systems/parity/vehicles.js'), Bs = await import('../src/systems/parity/bestiary.js');
  Pp.SPAWNERS.vehicles = V; Pp.SPAWNERS.makeElite = Bs.makeElite; Pp.MARKED.clear(); V.VEH.length = 0;
  const { g, E, list } = setup(); g.entities = E; g.world.blockListeners = [];
  g.world.set(3, 65, 3, B.mine_track);
  const markers = new Map([['3,65,3', { t: 'cart', cart: 'chest_cart', table: 'mine' }], ['5,65,5', { t: 'spawn', mob: 'sheep', n: 3, passive: true }], ['8,65,8', { t: 'spawn', mob: 'warlord', boss: true, n: 1 }]]);
  g.gen.lootAt = () => [{ id: B.iron_ingot, n: 3 }];
  assert.equal(await Pp.structureSpawns(g, 0, 0), null, 'not known before the worker sends the column markers');
  Pp.noteColumnMarkers(g.world.dim, 0, 0, [...markers].map(([k, m]) => [k, m, ...k.split(',').map(Number)]));   // what worker.js columnMarkers posts
  for (const m of ['../src/mobs/raiders.js', '../src/mobs/empire.js']) { try { await import(m); } catch { /* optional roster */ } }
  const n = await Pp.structureSpawns(g, 0, 0);
  assert.ok(n >= 4, 'spawned: ' + n);
  assert.equal(V.VEH.length, 1); assert.equal(V.VEH[0].sub, 'chest'); assert.equal(V.VEH[0].items[0].id, B.iron_ingot);
  const sheep = list.filter(e => e.type === 'woolback'); assert.equal(sheep.length, 3); assert.ok(sheep.every(s => s.onDespawn), 'kept with the chunk');
  if (MOBS.warlord) { const boss = list.find(e => e.type === 'warlord'); assert.ok(boss.elite && boss.boss && boss.health >= MOBS.warlord.health * 5); assert.ok(list.filter(e => e.ai?.home && e !== boss).length >= 4, 'guards'); }
  assert.equal(await Pp.structureSpawns(g, 0, 0), 0, 'only once');
  V.VEH.length = 0;
});
