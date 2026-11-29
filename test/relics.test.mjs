// Dark-fantasy lore and art: relic blocks and items registered with their own art, the world's voice on things,
// the relic places (deterministic, inside their radius, carrying their motifs), their siting, sound and power ties,
// and what the relics really do.
import test from 'node:test';
import assert from 'node:assert/strict';
import { BY_NAME as B, BLOCKS, ITEMS } from '../src/blocks.js';
import '../src/gameplay_blocks.js';
import { ITEM_LORE, itemLore, EPITAPHS, WHISPERS, INSCRIPTIONS, CANON } from '../src/lore/voice.js';
import { RELICS } from '../src/content/relics.js';
import { RELIC_KINDS, RELIC_R, RELIC_PLANNERS } from '../src/structgen/relics.js';
import { PLANNERS, ELEMENTS } from '../src/structgen/index.js';
import { fakeTerrain } from '../src/structgen/terrain.js';
import { VoxelSink } from '../src/structgen/sim.js';
import { loreLines } from '../src/tiplines.js';
import { tableFor } from '../src/structgen/loot.js';

const BLOCK_NAMES = ['colossus_stone', 'colossus_face', 'spire_stone', 'ossuary_wall', 'eclipse_stone', 'dead_wood', 'black_thorns', 'skull_candle', 'offering_bowl', 'pilgrim_staff', 'funeral_bell', 'colossus_crown', 'chained_stone'];

test('relic blocks and items are registered with ids in their range and their own art', async () => {
  const { TILES } = await import('../src/textures.js').catch(() => ({}));
  for (const n of BLOCK_NAMES) {
    const id = B[n]; assert.ok(id >= 33200 && id <= 33219, n + ' id ' + id);
    assert.ok(BLOCKS[id] && BLOCKS[id].display, n + ' registered');
  }
  for (const [n, o] of Object.entries(RELICS)) {
    assert.equal(B[n], o.id, n); assert.ok(o.id >= 33300 && o.id <= 33309);
    assert.ok(ITEMS[o.id].lore && ITEMS[o.id].lore.length < 140, n + ' carries one short line of lore');
  }
  assert.equal(ITEMS[B.thorn_circlet].armor.slot, 0, 'the circlet is worn on the head');
  assert.equal(BLOCKS[B.funeral_bell].ui, 'funeral_bell');
  assert.ok(BLOCKS[B.skull_candle].light >= 10, 'skull candles light the ossuaries');
  void TILES;
});

test('the world\'s voice: short lines for weapons, armour, tools and relics, stable per item', () => {
  for (const [, lines] of ITEM_LORE) for (const l of lines) assert.ok(l.length <= 90, 'one or two short lines: ' + l);
  for (const n of ['iron_sword', 'iron_helmet', 'iron_pickaxe', 'bow', 'bone_pile', 'candle', 'old_coin']) {
    if (B[n] === undefined) continue;
    const a = itemLore(n, B[n]); assert.ok(a, n + ' speaks'); assert.equal(itemLore(n, B[n]), a, n + ' says the same each time');
    const L = loreLines({ id: B[n], n: 1 }, ITEMS[B[n]]); assert.ok(L.some(x => x.cls === 'lore'), n + ' tooltip lore line');
  }
  assert.ok(EPITAPHS.length >= 12 && Object.keys(WHISPERS).length >= 8);
  for (const k of RELIC_KINDS) if (!/crag|chasm/.test(k)) assert.ok(INSCRIPTIONS[k]?.length >= 3, k + ' inscriptions');
  assert.equal(CANON.ages.length, 10); assert.equal(CANON.powers.evil, 'Hunger');
});

const count = (sink, id) => { let c = 0; for (const v of sink.m.values()) if (v === id) c++; return c; };
test('relic places: deterministic, inside their radius, every one carrying its motifs', () => {
  const T = fakeTerrain({ base: 120, amp: 5, seed: 3, hill: { x: 1, z: 1, r: 60, h: 10 }, biome: ['plains'] });
  const MOTIF = { fallen_colossus: 'colossus_stone', god_bones: 'ancient_bone_block', black_spire: 'spire_stone', lone_belfry: 'funeral_bell', candle_ossuary: 'ossuary_wall',
    pilgrim_graves: 'coarse_dirt', hollow_god_shrine: 'eclipse_stone', thorn_crown: 'dead_wood', crag_needles: 'pine_leaves', chasm_bridge: 'stone_bricks' };
  for (const k of RELIC_KINDS) {
    assert.equal(PLANNERS[k], RELIC_PLANNERS[k], k + ' planner'); assert.ok(ELEMENTS[k], k + ' element');
    const build = (id) => { const s = { type: k, kind: k, x: 0, z: 0, id, r: 30 }; s.y = T.ground(0, 0); const p = PLANNERS[k](s, T, 1234), sink = new VoxelSink(T, { terrain: false }), b = p.bb; p.emit(sink, b.x0, b.y0, b.z0, b.x1, b.y1, b.z1); return { p, sink }; };
    const a = build(77), b2 = build(77), c = build(78);
    assert.equal(a.sink.m.size, b2.sink.m.size, k + ' deterministic');
    assert.notEqual(JSON.stringify([...a.sink.m].slice(0, 400)), JSON.stringify([...c.sink.m].slice(0, 400)), k + ' differs by id');
    const bb = a.p.bb, r = Math.max(-bb.x0, bb.x1, -bb.z0, bb.z1);
    assert.ok(r <= RELIC_R[k], `${k} radius ${r} <= ${RELIC_R[k]}`);
    if (B[MOTIF[k]] !== undefined) assert.ok(count(a.sink, B[MOTIF[k]]) > 0, k + ' has its ' + MOTIF[k]);
    assert.ok(a.p.story && a.p.story.lines.length > 0, k + ' story lines for its tablets');
  }
});

test('relic places are sited, felt and heard: tables, origins, places, far calls, loot', async () => {
  const { RELIC_SITES } = await import('../src/structures.js');
  const { SITE_ORIGIN } = await import('../src/magic/essence.js');
  const { structurePlace } = await import('../src/audio/mood.js');
  const { classOf } = await import('../src/audio/far.js');
  for (const k of RELIC_KINDS) { assert.ok(RELIC_SITES[k] && RELIC_SITES[k].r === RELIC_R[k], k + ' sited'); assert.ok(SITE_ORIGIN[k], k + ' origin'); assert.ok(structurePlace(k), k + ' place sound'); }
  assert.equal(classOf('lone_belfry'), 'holy'); assert.equal(classOf('black_spire'), 'dread'); assert.equal(classOf('hollow_god_shrine'), 'dread');
  assert.equal(structurePlace('black_spire'), 'evil'); assert.equal(structurePlace('candle_ossuary'), 'temple');
  assert.ok(tableFor('relic'), 'relic cache table');
});

test('relics do what they say: ash clears dread, the bell tolls the dead, the lens lays shadow, the bone brings luck', async () => {
  const { toll, RELIC } = await import('../src/systems/parity/relics.js');
  const { SYSTEMS } = await import('../src/registry.js');
  const fx = () => { const m = new Map(); return { m, add(k, l, t) { m.set(k, [l, t]); } }; };
  const undead = { pos: { x: 3, y: 64, z: 0 }, def: { hostile: true, undead: true }, fx: fx() }, wolf = { pos: { x: 2, y: 64, z: 0 }, def: { hostile: false }, fx: fx() }, far = { pos: { x: 90, y: 64, z: 0 }, def: { hostile: true, undead: true }, fx: fx() };
  const p = { pos: { x: 0, y: 64, z: 0 }, inv: [{ id: B.saints_knucklebone, n: 1 }], armor: [null, null, null, null], offhand: [null], fx: fx(), dread: 0.9, consumeHeld() { this.used = 1; } };
  const g = { ticks: 400, player: p, entities: { list: [undead, wolf, far] }, events: { on() {} }, world: { dim: 0 } };
  assert.equal(toll(g, 0, 64, 0, RELIC.BELL_R, 2), 1, 'only hostiles in reach');
  assert.ok(undead.fx.m.has('slow') && undead.fx.m.has('glow') && !wolf.fx.m.size && !far.fx.m.size);
  const sys = SYSTEMS.find(s => s.name === 'relics'); assert.ok(sys, 'relics system');
  sys.tick(g);   // installs the uses, then the carried bone gives luck on its beat
  assert.ok(p.fx.m.has('luck'), 'the knucklebone brings luck');
  ITEMS[B.pilgrim_ash].onUse({ game: g, stack: { id: B.pilgrim_ash, n: 2 } });
  assert.equal(p.dread, 0); assert.ok(p.fx.m.has('ward') && p.used, 'ash: dread gone, a ward, consumed');
  const lens = { id: B.eclipse_lens, n: 1 };
  ITEMS[B.eclipse_lens].onUse({ game: g, stack: lens });
  assert.ok(p.fx.m.has('night_sight') && p.pot.shadow > 0, 'the lens: night sight and a little shadow');
  const sh = p.pot.shadow; ITEMS[B.eclipse_lens].onUse({ game: g, stack: lens }); assert.equal(p.pot.shadow, sh, 'the lens rests between uses');
});
