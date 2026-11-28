// AI in a real environment (Leif 2026-11-28: "test them in a real village with blocks everywhere"): generated
// living villages (structgen: houses, doors, fences, slabs, stairs, ladders, roads), the real Entities physics and
// brains. Hostiles reach you, raiders too; climbers do not wedge under eaves; NPCs climb one-block steps, slabs,
// stairs and ladders; pets follow, teleport and bite; villagers open doors and get to their beds; home energy.
import test from 'node:test';
import assert from 'node:assert/strict';
import { villageWorld, flatWorld, liveGame, groundY, findBlocks, dist2, B, BLOCKS } from './ai-village.mjs';
import { AI, SERVICES, HOOKS } from '../src/registry.js';
import { homeSpawnMul, homeEnergy, evilHome, HOME } from '../src/systems/parity/ai/home.js';
import { knockback, knockFrom } from '../src/systems/parity/ai/knock.js';

// a ring of mobs round a player standing in the open; each is told where the player is (a target it has seen),
// so this measures getting there through the village, not perception
function ring(id, type, R, ticks = 900) {
  const { w } = villageWorld(id);
  let r = id; const rnd = () => ((r = (r * 16807) % 2147483647) / 2147483647);
  let PX, PZ, py;
  for (let k = 0; k < 80; k++) { PX = Math.floor((rnd() - 0.5) * 50); PZ = Math.floor((rnd() - 0.5) * 50); py = groundY(w, PX, PZ, 135); if (py != null && py < 124 && w.skyExposed(PX, py, PZ)) break; }
  const g = liveGame(w, { at: [PX + 0.5, py, PZ + 0.5], daylight: 0, time: 18000 });
  const mobs = [];
  for (let k = 0; k < 8; k++) {
    const a = k / 8 * 6.283, x = Math.round(PX + Math.cos(a) * R), z = Math.round(PZ + Math.sin(a) * R), y = groundY(w, x, z, 126);
    if (y == null || !w.skyExposed(x, y, z)) continue;   // not inside a house (a closed door keeps a zombie in, as classic)
    const e = g.entities.spawn(type, x + 0.5, y, z + 0.5); if (e) mobs.push(e);
  }
  const reached = new Set();
  g.step(ticks, () => { for (const e of mobs) { e.mem = { x: g.player.pos.x, y: g.player.pos.y, z: g.player.pos.z, t: g.ticks }; e.ai.angry = 100; if (dist2(e.pos, g.player.pos) < 2.5 && Math.abs(e.pos.y - g.player.pos.y) < 2) reached.add(e); } });
  return { n: mobs.length, ok: reached.size, hits: g.player.hits };
}

test('real village: zombies, spiders and cleavers reach a player in the open through houses, fences and roads', () => {
  const sum = {};
  for (const id of [4242, 777]) for (const [type, R] of [['mirewalker', 22], ['crawler', 22], ['cleaver', 16]]) {
    const r = ring(id, type, R); const s = sum[type] ||= { n: 0, ok: 0 }; s.n += r.n; s.ok += r.ok;
  }
  for (const [type, s] of Object.entries(sum)) assert.ok(s.n >= 8 && s.ok / s.n >= 0.85, `${type}: ${s.ok}/${s.n} got there`);
  console.log('village reach:', JSON.stringify(sum));
});

test('climbing: folk, zombies, wolves and spiders take a one-block step, a slab, stairs, a one-wide wedge and a ladder', () => {
  const drive = (w, type, goal, n = 260) => {
    const g = liveGame(w, { at: [0.5, 160, 0.5] });
    const e = g.entities.spawn(type, 0.5, 101, 0.5); delete e.folk;
    const orig = AI[e.def.ai];
    for (let i = 0; i < n; i++) { AI[e.def.ai] = (E, en, c) => (en === e ? SERVICES.nav.navigate(g, en, goal[0] + 0.5, goal[1], goal[2] + 0.5) : orig(E, en, c)); g.step(1); }
    AI[e.def.ai] = orig;
    return Math.hypot(e.pos.x - goal[0] - 0.5, e.pos.z - goal[2] - 0.5) < 1 && Math.abs(e.pos.y - goal[1]) < 0.7;
  };
  const scenes = {
    block: () => { const w = flatWorld(100); for (let z = -6; z <= 6; z++) for (let x = 4; x < 12; x++) w.set(x, 101, z, B.stone); return [w, [8, 102, 0]]; },
    slab: () => { const w = flatWorld(100); for (let z = -6; z <= 6; z++) for (let x = 4; x < 12; x++) w.set(x, 101, z, B.oak_slab); return [w, [8, 101.5, 0]]; },
    stairs: () => { const w = flatWorld(100); for (let z = -6; z <= 6; z++) { w.set(4, 101, z, B.oak_stairs); for (let x = 5; x < 12; x++) w.set(x, 101, z, B.stone); } return [w, [8, 102, 0]]; },
    wedge: () => { const w = flatWorld(100); for (let z = -6; z <= 6; z++) if (z !== 0) { w.set(4, 101, z, B.stone); w.set(4, 102, z, B.stone); } for (let x = 5; x < 12; x++) for (let z = -6; z <= 6; z++) w.set(x, 101, z, B.stone); return [w, [8, 102, 0]]; },   // a one-wide gap, then up a step
    ladder: () => { const w = flatWorld(100); for (let z = -3; z <= 3; z++) for (let y = 101; y <= 104; y++) w.set(4, y, z, B.stone); for (let y = 101; y <= 104; y++) w.set(3, y, 0, B.ladder); for (let x = 4; x < 9; x++) for (let z = -3; z <= 3; z++) w.set(x, 104, z, B.stone); return [w, [6, 105, 0]]; },
  };
  const fails = [];
  for (const type of ['hearthfolk', 'mirewalker', 'greymaw', 'crawler']) for (const [name, mk] of Object.entries(scenes)) {
    if (name === 'wedge' && type === 'crawler') continue;   // a spider is 1.4 wide: no one-wide gap for it (classic)
    if (name === 'ladder' && (type === 'greymaw' || type === 'crawler')) continue;   // wolves do not use ladders; spiders climb the wall anyway
    const [w, goal] = mk(); if (!drive(w, type, goal)) fails.push(type + ' ' + name);
  }
  assert.deepEqual(fails, [], 'stuck: ' + fails.join(', '));
});

test('pets in a real village: a tamed wolf follows its owner round the village, teleports when left behind, bites the attacker', () => {
  for (const id of [4242, 777]) {
    const { w } = villageWorld(id);
    const route = []; for (let a = 0; a <= 6.283; a += 0.02) { const x = Math.round(Math.cos(a) * 20), z = Math.round(Math.sin(a) * 20), y = groundY(w, x, z, 135); if (y != null && Math.abs(y - (route.at(-1)?.[1] ?? y)) <= 1) route.push([x + 0.5, y, z + 0.5]); }
    const g = liveGame(w, { at: route[0], daylight: 1, time: 6000 });
    const wolf = g.entities.spawn('greymaw', route[0][0] + 2, groundY(w, Math.floor(route[0][0] + 2), Math.floor(route[0][2]), 135) ?? route[0][1], route[0][2]);
    wolf.tamed = true; wolf.owner = 'player';
    let i = 0, far = 0, inBlock = 0;
    g.step(route.length * 5 + 100, k => {
      if (k % 5 === 0 && i < route.length - 1) { i++; g.player.pos.set(...route[i]); }
      if (Math.hypot(wolf.pos.x - g.player.pos.x, wolf.pos.z - g.player.pos.z) > 14) far++;
      const b = BLOCKS[w.get(Math.floor(wolf.pos.x), Math.floor(wolf.pos.y + 0.3), Math.floor(wolf.pos.z))]; if (b?.solid && !b.door && b.shape !== 'boxes') inBlock++;
    });
    assert.ok(far < 20, `village ${id}: the wolf keeps up (${far} ticks over 14 blocks behind)`);
    assert.equal(inBlock, 0, 'never teleported into a block');
    const z = g.entities.spawn('mirewalker', g.player.pos.x + 6, g.player.pos.y, g.player.pos.z), hp0 = z.health;
    g._petFoes = { player: { attacker: z, attackedAt: g.ticks } };
    let bit = false; g.step(300, () => { g._petFoes.player.attackedAt = g.ticks; if (z.health < hp0) bit = true; });
    assert.ok(bit, 'the wolf goes for whoever hurt its owner');
  }
});

test('villagers in a real village at night: they open wooden doors and get to their beds, upstairs by the ladder too', () => {
  let opens = 0, inBed = 0, folk = 0;
  for (const id of [4242, 777, 555]) {
    const { w, sink } = villageWorld(id);
    const bell = findBlocks(sink, d => d.name === 'hearth_bell')[0];
    const g = liveGame(w, { at: [bell[0] + 0.5, bell[1] + 40, bell[2] + 0.5], time: 11500, systems: ['villagers'], settlement: { type: 'settlement', kind: 'settlement', x: bell[0], y: bell[1], z: bell[2], r: 44, id, living: true } });
    g.step(3000);
    opens += g.doorOpens;
    for (const e of g.entities.list.filter(o => o.folk)) { folk++; const b = e.folk.bed; if (b && Math.hypot(b[0] + 0.5 - e.pos.x, b[2] + 0.5 - e.pos.z) < 1.6 && Math.abs(e.pos.y - b[1]) < 1) inBed++; }
  }
  assert.ok(folk >= 4, 'folk live there: ' + folk);
  assert.ok(opens >= 2, 'doors opened on the way: ' + opens);
  assert.ok(inBed >= 1, `in bed: ${inBed}/${folk}`);   // (some generated beds sit in rooms with no way up: a structgen matter)
});

test('home energy: a good home keeps monsters off (bounded); an evil home makes them the owner\'s side until struck', async () => {
  assert.equal(homeSpawnMul({ good: 0, evil: 0 }, 5), 1, 'a neutral home: classic');
  assert.ok(homeSpawnMul({ good: 1, evil: 0 }, 5) >= 1 - HOME.maxCut - 1e-9 && homeSpawnMul({ good: 1, evil: 0 }, 5) < 0.3, 'a good home: far fewer');
  assert.equal(homeSpawnMul({ good: 1, evil: 0 }, HOME.r + 1), 1, 'only near it');
  assert.ok(evilHome(homeEnergy({ good: 0.1, dark: 0.7 })) && !evilHome(homeEnergy({ good: 0.6, dark: 0.7 })));
  const w = flatWorld(100), g = liveGame(w, { at: [0.5, 101, 0.5], bed: [0, 101, 0], daylight: 0, time: 18000 });
  g.aura = { at: () => ({ good: 0, dark: 0.8 }) };
  const z = g.entities.spawn('mirewalker', 10.5, 101, 0.5);
  g.step(200, () => { z.mem = { x: 0.5, y: 101, z: 0.5, t: g.ticks }; });
  assert.equal(g.player.hits, 0, 'an evil home: the zombie leaves its owner be');
  z.playerHitAt = g.ticks;   // struck: it fights back
  g.step(30, () => { z.mem = { x: 0.5, y: 101, z: 0.5, t: g.ticks }; });
  const c = { dx: 0.5 - z.pos.x, dy: 0, dz: 0.5 - z.pos.z, dist: Math.hypot(0.5 - z.pos.x, 0.5 - z.pos.z), target: true, game: g, face() {} };
  const r = AI[z.def.ai](g.entities, z, c);
  assert.ok(!z.allied && (g.player.hits > 0 || (r.mx * c.dx + r.mz * c.dz) > 0), 'struck, it turns on its owner');
  const hook = HOOKS.spawnMul.find(f => /energyOf/.test(String(f)));   // (the place field's own hook would swap this stub aura for the real one)
  g.aura = { at: () => ({ good: 0.9, dark: 0, mag: 0 }) }; g.ticks += 400;
  assert.ok(hook && hook(g, 3, 101, 3) < 0.4, 'the spawn hook sees a good home');
});

test('raids: a lone house (a bed, no villagers) never starts one, a real village does; knockback is classic', async () => {
  const { SYSTEMS } = await import('../src/registry.js');
  await import('../src/raids.js');
  const raids = SYSTEMS.find(s => s.name === 'raids');
  const w = flatWorld(100), g = liveGame(w, { at: [0.5, 101, 0.5] });
  g.folk = { settlementNear: () => null }; raids.load(undefined); raids.tick(g);
  assert.equal(g.raids.start({ id: 'home', bell: [0, 101, 0], folk: [], beds: [[0, 101, 0]], scanned: true }, 3), null, 'a lone house: no raid');
  assert.ok(g.raids.start({ id: 'v', bell: [0, 101, 0], folk: [1, 2, 3, 4].map(() => ({ alive: true })), beds: [[1], [2], [3], [4]], scanned: true }, 1), 'a village: a raid');
  raids.load(undefined);
  // knockback: halve then push; lift only on the ground; resistance cuts it
  const v = { x: 0.2, y: -0.08, z: 0 }; knockback(v, 0.4, 1, 0, true);
  assert.ok(Math.abs(v.x - 0.5) < 1e-9 && Math.abs(v.y - 0.36) < 1e-9);
  const a = { x: 0, y: 0.1, z: 0 }; knockback(a, 0.4, 0, 1, false); assert.equal(a.y, 0.1, 'in the air the lift is kept');
  const golem = { pos: { x: 1, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 0 }, onGround: true }; knockFrom(golem, { x: 0, y: 0, z: 0 }, 0.4, 1); assert.equal(golem.vel.x, 0, 'full resistance');
});

test('danger with distance and depth: armour, size, strength and toughness grow (bounded); a good home damps it; attraction', async () => {
  const { threatOf, empower, THREAT } = await import('../src/systems/parity/ai/danger.js');
  const { attractRoll, engagementOf, ATTRACT } = await import('../src/systems/parity/ai/attract.js');
  assert.equal(threatOf(1), 0, 'classic normal danger: nothing added');
  assert.equal(threatOf(0.2), 0, 'near spawn: nothing');
  assert.ok(threatOf(3) > threatOf(2) && threatOf(3) <= THREAT.max, 'grows far out and deep, capped');
  assert.ok(threatOf(2, 0.6) > threatOf(2), 'an evil place adds');
  assert.ok(threatOf(2.5, 0, 0.9, 4) < threatOf(2.5) * 0.3, 'beside a good home it falls off');
  const mk = () => ({ type: 'mirewalker', def: { hostile: true, w: 0.6, h: 1.95 }, ind: { size: 1, stats: { damage: 1 }, taken: 1, abilities: [] }, gear: { armor: [null, null, null, null], hand: null }, fx: { add() { this.n = (this.n || 0) + 1; } } });
  const a = empower(mk(), 0, () => 0), b = empower(mk(), 2.5, () => 0);
  assert.deepEqual([a.ind.size, a.ind.stats.damage, a.ind.taken], [1, 1, 1]);
  assert.ok(b.ind.size > 1 && b.ind.size <= THREAT.sizeMax && b.ind.stats.damage > 1.4 && b.ind.taken < 0.65, 'bigger, stronger, tougher');
  assert.ok(b.gear.armor.every(Boolean) && b.ind.abilities.includes('door_breaker') && b.fx.n === 1, 'armour, an ability, magic');
  // attraction: nothing before a day lived there, more with engagement, capped per kind
  assert.equal(attractRoll(engagementOf(12000), { wolves: 0, animals: 0 }, () => 0), null, 'half a day: nothing yet');
  assert.equal(attractRoll(1, { wolves: 0, animals: 0 }, () => 0), 'wolf');
  assert.equal(attractRoll(1, { wolves: ATTRACT.wolves, animals: 0 }, () => 0), 'animal');
  assert.equal(attractRoll(1, { wolves: ATTRACT.wolves, animals: ATTRACT.animals }, () => 0), null, 'capped');
  let n = 0; for (let i = 0; i < 4000; i++) if (attractRoll(0.5, { wolves: 0, animals: 0 })) n++;
  assert.ok(Math.abs(n / 4000 - ATTRACT.chance * 0.5) < 0.03, 'gradual: ' + n / 4000);
});

test('attraction counts what you build and keep; village roads bridge water; growing villages plan more wells', async () => {
  const { engagementOf, noteBuilt, builtNear, blockWorth, ATTRACT } = await import('../src/systems/parity/ai/attract.js');
  assert.equal(engagementOf(0, 0, 0), 0);
  assert.ok(engagementOf(0, ATTRACT.builtFull) === 1 && engagementOf(0, 0, ATTRACT.keptFull) === 1, 'building alone or animals alone can fill it');
  assert.ok(engagementOf(24000 * 2, 200, 2) > engagementOf(24000 * 2), 'together sooner');
  assert.ok(blockWorth('gold_block') > blockWorth('wheat_seeds') && blockWorth('wheat_seeds') > blockWorth('cobblestone'));
  const before = builtNear(0, 5000, 5000);
  const w0 = flatWorld(100), g0 = liveGame(w0, { at: [5000.5, 101, 5000.5] });
  HOOKS.place.find(f => /noteBuilt/.test(String(f)))(g0, { x: 5001, y: 101, z: 5001, place: B.gold_block ?? B.stone });
  noteBuilt(0, 5002, 5002, 'cobblestone');
  assert.ok(builtNear(0, 5000, 5000) >= before + 2, 'placed blocks near the home count');
  // a road across a stream: planks at the surface, the water under it stays
  const { layRoad, road } = await import('../src/villagers/index.js');
  const w = flatWorld(100, B.grass); for (let z = -3; z <= 3; z++) for (let x = 8; x <= 11; x++) { w.set(x, 100, z, B.water); w.set(x, 99, z, B.water); w.set(x, 98, z, B.sand); }
  const g = liveGame(w, { at: [0.5, 101, 0.5] }), r = road([0, 101, 0], [24, 101, 0], false);
  for (let i = 0; i < 40 && !r.done; i++) layRoad(g, r);
  let deck = 0; for (let x = 8; x <= 11; x++) for (let z = -2; z <= 2; z++) if (w.get(x, 100, z) === B.oak_planks) deck++;
  assert.ok(deck >= 3 && w.get(9, 99, 0) === B.water, 'a plank bridge over the water: ' + deck);
  assert.ok(r.laid > deck, 'and the path on both banks');
});
