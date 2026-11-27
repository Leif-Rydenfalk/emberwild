// Lore & realms: the saga data, the classic realm numbers (barter, piglin/hoglin/blaze roles), and the realm
// structures (four bastion kinds, the ember fortress, fossils): deterministic, inside their footprints, classic loot.
import test from 'node:test';
import assert from 'node:assert/strict';
import { BY_NAME as B, BLOCKS, ITEMS } from '../src/blocks.js';
import '../src/gameplay_blocks.js';
import { mulberry } from '../src/noise.js';
import * as SAGA from '../src/lore/saga.js';
import { SECRETS } from '../src/lore/index.js';
import { REALM } from '../src/balance.js';
import { barterRoll } from '../src/mobs/realm.js';
import '../src/structures.js';
import { PLANNERS } from '../src/structgen/index.js';
import { REALM_FOOT } from '../src/structgen/realm_index.js';
import { tableFor, CLASSIC_KINDS } from '../src/structgen/loot.js';
import { fakeTerrain } from '../src/structgen/terrain.js';
import { REALM_FACTIONS, FACTION_KEYS } from '../src/empires/lore.js';

test('saga: every system and place is tied in; lines short; connections point at known places', () => {
  for (const k of ['kindle', 'hunger', 'binding']) assert.ok(SAGA.POWERS[k].truth);
  assert.equal(SAGA.AGES.length, 9);
  for (const k of ['aura', 'essence', 'elixirs', 'enchanting', 'villagers', 'empires_raids', 'pets', 'materials', 'caves', 'progression']) assert.ok(SAGA.SYSTEMS[k]?.lore, k);
  for (const [k, L] of Object.entries(SAGA.PLACE_LORE)) {
    for (const s of [...L.lines, ...L.letters]) assert.ok(s.length > 0 && s.length <= 80, k + ': ' + s);
    for (const m of L.murals) assert.ok(SAGA.MURALS[m], k + ' mural ' + m);
  }
  for (const m of Object.values(SAGA.MURALS)) { assert.equal(m.length, 5); for (const r of m) assert.equal(r.length, 5); }
  for (const [a, b, clue] of SAGA.CONNECTIONS) assert.ok(SAGA.PLACE_LORE[a] && clue, a + ' -> ' + b);
  assert.deepEqual(SAGA.sagaLines('bastion_treasure', 5), SAGA.sagaLines('bastion_treasure', 5));
  assert.ok(SECRETS.gilded_deep && SECRETS.gilded_deep.steps.length >= 4);
  for (const f of Object.values(REALM_FACTIONS)) assert.ok(f.name && f.wants && f.troops && f.dim);
  assert.equal(FACTION_KEYS.length, 4, 'overworld factions unchanged');
});

test('barter: the classic 459-weight table, odds within 1.5 points over 45900 rolls', () => {
  assert.equal(REALM.barter.reduce((a, b) => a + b[1], 0), 459);
  for (const [n] of REALM.barter) assert.ok(B[n] !== undefined, n);
  const r = mulberry(11), c = {}, N = 45900;
  for (let i = 0; i < N; i++) { const x = barterRoll(r); const k = ITEMS[x.id].name + (x.dmg !== undefined ? ':' + x.dmg : ''); c[k] = (c[k] || 0) + 1; }
  assert.ok(Math.abs(c.obsidian / N - 40 / 459) < 0.015);
  assert.ok(Math.abs(c.enchanted_book / N - 5 / 459) < 0.005);
  assert.ok(Math.abs(c.rift_pearl / N - 10 / 459) < 0.01);
});

test('realm mobs carry the classic numbers', async () => {
  await import('../src/mobs/realm_folk.js');
  const { MOBS } = await import('../src/entities.js');
  assert.equal(MOBS.ember_haggler.health, 16); assert.equal(MOBS.cinder_thane.health, 50); assert.equal(MOBS.cinder_thane.damage, 13);
  assert.equal(MOBS.cinder_boar.health, 40); assert.equal(MOBS.greyed_haggler.health, 20); assert.equal(MOBS.lampwraith.health, 20);
  assert.equal(MOBS.cinder_imp.health, 10); assert.equal(MOBS.cinder_skeleton.damage, 8);
  assert.ok(MOBS.lampwraith.drops.some(d => d[0] === B.ember_core && d[1] === 0 && d[2] === 1));
  const { SPECIES } = await import('../src/animals.js');
  assert.deepEqual(SPECIES.cinder_boar.breed, ['ember_fungus']);
});

function build(kind, variant, id) {
  const site = { kind, type: kind, x: 700, z: -300, y: kind === 'ember_fortress' ? 58 : 40, id, variant };
  const plan = PLANNERS[kind](site, fakeTerrain(), 99);
  const v = new Map(), sink = { set: (x, y, z, b) => v.set(x + ',' + y + ',' + z, b), get: (x, y, z) => v.get(x + ',' + y + ',' + z) ?? B.cinderstone };
  plan.emit(sink, site.x - 64, 0, site.z - 64, site.x + 64, 255, site.z + 64);
  return { site, plan, v };
}
test('realm structures: four bastion kinds, a fortress, fossils; inside footprints, section-cut identical, classic tables', () => {
  for (const [kind, variant] of [['bastion', 'housing'], ['bastion', 'stables'], ['bastion', 'treasure'], ['bastion', 'bridge'], ['ember_fortress'], ['ember_fossil']]) {
    const { site, plan, v } = build(kind, variant, 1234 + (variant || '').length);
    let far = 0, n = 0;
    for (const [k, b] of v) if (b) { const [x, , z] = k.split(',').map(Number); n++; far = Math.max(far, Math.abs(x - site.x), Math.abs(z - site.z)); }
    assert.ok(n > 40, kind + variant + ' blocks ' + n);
    assert.ok(far <= REALM_FOOT[kind], kind + ' ' + far);
    const v2 = new Map(), s2 = { set: (x, y, z, b) => v2.set(x + ',' + y + ',' + z, b), get: (x, y, z) => v2.get(x + ',' + y + ',' + z) ?? B.cinderstone };
    for (let x = site.x - 64; x < site.x + 64; x += 16) for (let z = site.z - 64; z < site.z + 64; z += 16) for (let y = 0; y < 256; y += 16) plan.emit(s2, x, y, z, x + 15, y + 15, z + 15);
    for (const [k, b] of v) assert.equal(v2.get(k), b, kind + ' ' + k);
    for (const m of plan.markers.values()) if (m.t === 'chest') { assert.ok(CLASSIC_KINDS.has(m.table), m.table); assert.ok(tableFor(m.table)); }
    if (kind !== 'ember_fossil') assert.ok(plan.story.lines.length >= 3 && plan.residents);
  }
  const { plan } = build('ember_fortress', null, 5);
  assert.ok([...plan.markers.values()].some(m => m.t === 'cage' && m.mob === 'lampwraith'));
  assert.ok(tableFor('void_ship')[0].entries[0][0] === 'drift_wings');
});

test('the Pale City: towers, crown chests, shells; a ship always carries wings; inside its footprint', () => {
  let ships = 0;
  for (let i = 0; i < 12; i++) {
    const site = { kind: 'void_city', type: 'void_city', x: 3000, z: 200, y: 90, top: 90, id: 500 + i * 37 };
    const plan = PLANNERS.void_city(site, fakeTerrain(), 7);
    assert.ok(plan.extent <= REALM_FOOT.void_city, 'extent ' + plan.extent);
    const marks = [...plan.markers.values()];
    assert.ok(marks.filter(m => m.t === 'chest' && m.table === 'void_city').length >= 4);
    assert.ok(plan.shellSpots.length >= 2);
    if (plan.ship) { ships++; assert.ok(marks.some(m => m.table === 'void_ship')); }
  }
  assert.ok(ships > 0);
});

test('realm mechanics: looting-aware shell husk, held-weapon drop, hagglers take thrown gold', async () => {
  const F = await import('../src/mobs/realm_folk.js');
  const out = [], E = { dropItem: (id, n) => out.push([id, n]), list: [], drops: [], game: { audio: null } };
  let husks = 0; for (let i = 0; i < 4000; i++) { out.length = 0; F.onKill({ lootBonus: 3, entities: E }, { type: 'pale_shell', pos: { x: 0, y: 0, z: 0 }, ai: {} }); husks += out.length; }
  assert.ok(Math.abs(husks / 4000 - (0.5 + 3 * 0.0625)) < 0.03, 'husk ' + husks / 4000);
  out.length = 0; F.onKill({ lootBonus: 0, entities: E }, { type: 'ember_haggler', pos: { x: 0, y: 0, z: 0 }, ai: { bow: true, kept: [{ id: B.gold_block, n: 1 }] } }, () => 0);
  assert.deepEqual(out.map(o => o[0]), [B.crossbow, B.gold_block]);
  const hag = { type: 'ember_haggler', dead: 0, pos: { x: 0, y: 0, z: 0 }, ai: {} }, ingot = { id: B.gold_ingot, n: 2, age: 40, pos: { x: 0.5, y: 0, z: 0.5 } };
  E.list = [hag]; E.drops = [ingot];
  F.hagglersSeekGold(E);
  assert.equal(ingot.n, 1); assert.equal(hag.ai.barter, REALM.haggler.admireTicks);
});

// ---------------------------------------------------------------- realm brains on the shared navigation
test('realm brains: hagglers path round walls, keep calm for gold, flee soul fire; boar herds and retreats; wraiths hover and volley', async () => {
  const THREE = await import('../vendor/three.module.js');
  const { FakeWorld, fakeGame } = await import('./fakeworld.mjs');
  await import('../src/systems/parity/index.js');
  const { AI, SYSTEMS } = await import('../src/registry.js');
  const { resetBudget } = await import('../src/systems/parity/ai/nav.js');
  const { MOBS } = await import('../src/entities.js');
  await import('../src/mobs/realm_folk.js');
  SYSTEMS.find(s => s.name === 'parity_ai_more')?.tick({});
  const Y = 64, Y1 = Y + 1, V = (x, y, z) => new THREE.Vector3(x, y, z);
  const world = () => { const w = FakeWorld.flat(B.soot_stone ?? B.stone, Y), get = w.get.bind(w), set = w.set.bind(w); w.dim = 1; w.get = (x, y, z) => get(Math.floor(x), Math.floor(y), Math.floor(z)); w.set = (x, y, z, b) => set(Math.floor(x), Math.floor(y), Math.floor(z), b); return w; };
  const game = w => {
    const g = fakeGame(w); g.ticks = 0; g.audio = { play() {} }; g.particles = { burst() {}, spark() {} };
    g.player = { pos: V(0.5, Y1, 0.5), vel: V(0, 0, 0), h: 1.8, dead: false, mode: 'survival', armor: [null, null, null, null], held: () => null, hurt(n) { this.hp = (this.hp ?? 20) - n; return true; }, fx: { add() {}, hidden: () => false } };
    g.entities = { game: g, list: [], drops: [], projectiles: [], shoot(kind, from, dir, owner) { this.projectiles.push({ kind, from, dir, owner }); }, damage() { return true; }, remove(e) { this.list.splice(this.list.indexOf(e), 1); }, spawn() { return null; } };
    return g;
  };
  let nid = 1;
  const mob = (g, type, x, z, y = Y1) => { const def = MOBS[type], e = { id: nid++, type, def, pos: V(x, y, z), vel: V(0, 0, 0), ai: { cd: 0, t: 0, init: 1 }, h: def.h, w: def.w, onGround: true, hurt: 0, health: def.health, yaw: 0, fx: { level: () => 0 } }; g.entities.list.push(e); return e; };
  const ctx = (g, e) => { const p = g.player, dx = p.pos.x - e.pos.x, dy = p.pos.y - e.pos.y, dz = p.pos.z - e.pos.z; return { dx, dy, dz, dist: Math.hypot(dx, dy, dz), target: !!e.def.hostile, game: g, face() {} }; };
  const step = (g, e, spd = 0.25) => {
    if (e.ai.cd > 0) e.ai.cd--; if (e.hurt > 0) e.hurt--;
    const r = AI[e.def.ai](g.entities, e, ctx(g, e)) || { mx: 0, mz: 0 }, l = Math.hypot(r.mx, r.mz), w = g.world;
    if (e.def.fly) { e.pos.add(e.vel); return; }
    if (l > 1e-6) { const s = Math.min(l, spd * (e.ai.spd || 1)), nx = e.pos.x + r.mx / l * s, nz = e.pos.z + r.mz / l * s, fy = Math.floor(e.pos.y);
      if (w.get(nx, fy, nz) === 0 && w.get(nx, fy + 1, nz) === 0) { e.pos.x = nx; e.pos.z = nz; } }
  };
  const run = (g, n, list) => { for (let i = 0; i < n; i++) { g.ticks++; resetBudget(g.ticks); for (const e of list) step(g, e); } };

  // 1. no gold on you: a haggler walks round a wall to reach you
  { const w = world(), g = game(w); for (let z = -6; z <= 6; z++) { w.set(4, Y1, z, B.stone); w.set(4, Y1 + 1, z, B.stone); w.set(4, Y1 + 2, z, B.stone); }
    g.player.pos.set(8.5, Y1, 0.5); const h = mob(g, 'ember_haggler', 0.5, 0.5); h.ai.angry = 600; let wentRound = false;   // angry: it hunts you without seeing you
    for (let i = 0; i < 300; i++) { run(g, 1, [h]); if (Math.abs(h.pos.z) > 6) wentRound = true; }
    assert.ok(wentRound && Math.hypot(h.pos.x - 8.5, h.pos.z - 0.5) < 3, 'round the wall to the player ' + h.pos.x.toFixed(1) + ',' + h.pos.z.toFixed(1)); }
  // 2. gold on you: calm; a soul lantern near it: it backs away
  { const w = world(), g = game(w); g.player.armor[0] = { id: B.golden_helmet, n: 1 }; g.player.pos.set(3.5, Y1, 0.5);
    const h = mob(g, 'ember_haggler', 0.5, 0.5); run(g, 100, [h]); assert.ok(!(g.player.hp < 20), 'gold calms it');
    const lx = Math.floor(h.pos.x) + 1, lz = Math.floor(h.pos.z); w.set(lx, Y1, lz, B.soul_lantern); let mx = 0;
    for (let i = 0; i < 80; i++) { run(g, 1, [h]); mx = Math.max(mx, Math.hypot(h.pos.x - lx - 0.5, h.pos.z - lz - 0.5)); }
    assert.ok(mx > 7.5, 'it keeps off soul fire ' + mx.toFixed(1)); }
  // 3. the herd: one boar hurt, the adults within 16 take it up; 4. outnumbered by hagglers, a boar backs off
  { const w = world(), g = game(w); g.player.pos.set(40, Y1, 40);
    const a = mob(g, 'cinder_boar', 0.5, 0.5), b = mob(g, 'cinder_boar', 6.5, 0.5), far = mob(g, 'cinder_boar', 30.5, 0.5);
    a.hurt = 10; run(g, 1, [a, b, far]); assert.ok(b.ai.angry > 0 && !(far.ai.angry > 0), 'herd alert within 16'); }
  { const w = world(), g = game(w); g.player.pos.set(60, Y1, 60); g.player.armor[0] = { id: B.golden_helmet, n: 1 };
    const boar = mob(g, 'cinder_boar', 0.5, 0.5); for (let k = 0; k < 3; k++) mob(g, 'ember_haggler', 4.5 + k, 0.5);
    run(g, 80, [boar]); assert.ok(boar.pos.x < -3, 'outnumbered, it retreats ' + boar.pos.x.toFixed(1)); }
  // 5. a lampwraith rises to hover above you and fires a volley of three after its windup
  { const w = world(), g = game(w); g.player.pos.set(10.5, Y1, 0.5);
    const wr = mob(g, 'lampwraith', 0.5, 0.5, Y1 + 1); run(g, 200, [wr]);
    assert.ok(wr.pos.y > Y1 + 1.5, 'it hovers above ' + wr.pos.y.toFixed(1));
    const shots = g.entities.projectiles.filter(p => p.kind === 'fire' && p.owner === wr).length;
    assert.ok(shots >= 3 && shots % 3 === 0, 'volleys of three ' + shots); }
});
