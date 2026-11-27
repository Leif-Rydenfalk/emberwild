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
